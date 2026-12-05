import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '@wr/contracts';
import { renameRetry } from './fs-atomic.ts';
import type { SealedFs, SecretCodec } from './keychain.ts';

/**
 * WR-01.A5.R1.CP-C S3: Windows DPAPI (CurrentUser) codec for the publisher vault.
 *
 * Node has no DPAPI binding and the release carries no native addons (N8), so each call runs the in-box Windows
 * PowerShell 5.1 by absolute System32 path with -NoProfile, a constant script and a minimal environment built from
 * [SystemRoot] only (never inherited). Plaintext and ciphertext travel through stdin/stdout as base64, never through the
 * command line. The script uses only .NET types (no cmdlets, so no module autoload from a user-writable path).
 *
 * Scope is CurrentUser: a blob made by wr-publisher cannot be unprotected by the agent account even if copied (native
 * probe C07). It is NOT a boundary on its own: anything running as wr-publisher can unprotect, so it relies on the
 * CP-A ACL boundary (agent has no access to vault\) and on trusted runtime integrity (release digest, N8 guard).
 * There is NO plaintext fallback: on a non-Windows host or any failure the codec throws.
 */
export const DPAPI_ENTROPY_PREFIX = 'wr-publisher-dpapi/1:';
const MAX_PLAIN = 64 * 1024;

const SCRIPT = [
  '$ErrorActionPreference="Stop"',
  'try {',
  '[void][Reflection.Assembly]::Load("System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a")',
  '$in=[Console]::In.ReadToEnd().Trim().Split(" ")',
  '$mode=$in[0]; $ent=[Convert]::FromBase64String($in[1]); $data=[Convert]::FromBase64String($in[2])',
  '$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser',
  'if ($mode -eq "P") { $o=[Security.Cryptography.ProtectedData]::Protect($data,$ent,$scope) }',
  'elseif ($mode -eq "U") { $o=[Security.Cryptography.ProtectedData]::Unprotect($data,$ent,$scope) }',
  'else { exit 3 }',
  '[Console]::Out.Write([Convert]::ToBase64String($o)); exit 0',
  '} catch { exit 2 }',
].join('\n');

export interface DpapiRunner {
  (mode: 'P' | 'U', entropy: Buffer, data: Buffer): Buffer;
}

/** The real runner: absolute System32 PowerShell, clean environment, fixed script, data on stdin only. */
export function windowsDpapiRunner(): DpapiRunner {
  if (process.platform !== 'win32') throw new AppError('LIVE_DISABLED', 'DPAPI is Windows-only (no plaintext fallback)');
  const sysRoot = process.env['SystemRoot'] ?? process.env['SYSTEMROOT'] ?? 'C:\\Windows';
  if (!/^[A-Za-z]:\\[A-Za-z0-9 _.\\-]+$/.test(sysRoot)) throw new AppError('VALIDATION_FAILED', 'SystemRoot is not a plain path');
  const exe = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const env = { SystemRoot: sysRoot, PATH: path.join(sysRoot, 'System32'), PSModulePath: path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'Modules') };
  return (mode, entropy, data) => {
    const r = spawnSync(exe, ['-NoProfile', '-NonInteractive', '-NoLogo', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT], {
      input: `${mode} ${entropy.toString('base64')} ${data.toString('base64')}`,
      env,
      windowsHide: true,
      timeout: 30_000,
      maxBuffer: 1 << 20,
      encoding: 'utf8',
    });
    // Never include stdout/stderr in errors: on failure they could hold partial data.
    if (r.error || r.status !== 0 || typeof r.stdout !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(r.stdout.trim())) throw new AppError('VALIDATION_FAILED', `DPAPI_${mode === 'P' ? 'PROTECT' : 'UNPROTECT'}_FAILED`);
    return Buffer.from(r.stdout.trim(), 'base64');
  };
}

/** SecretCodec bound to a purpose string (DPAPI optional entropy): a blob for one purpose does not open under another. */
export class DpapiCodec implements SecretCodec {
  readonly kind = 'dpapi-current-user' as const;
  private readonly entropy: Buffer;
  private readonly run: DpapiRunner;
  constructor(purpose: string, run: DpapiRunner = windowsDpapiRunner()) {
    if (!/^[a-z0-9./-]{3,64}$/.test(purpose)) throw new AppError('VALIDATION_FAILED', 'dpapi purpose');
    this.entropy = Buffer.from(DPAPI_ENTROPY_PREFIX + purpose, 'utf8');
    this.run = run;
  }
  protect(plain: Buffer): Buffer {
    if (plain.length === 0 || plain.length > MAX_PLAIN) throw new AppError('VALIDATION_FAILED', 'secret length out of bounds');
    return this.run('P', this.entropy, plain);
  }
  unprotect(sealed: Buffer): Buffer {
    if (sealed.length === 0 || sealed.length > MAX_PLAIN * 2) throw new AppError('VALIDATION_FAILED', 'DPAPI_UNPROTECT_FAILED');
    return this.run('U', this.entropy, sealed);
  }
}

/**
 * SealedFs over a real directory: refuses links, writes atomically (exclusive temp file in the same directory, fsync,
 * rename over), so a crash leaves either the old or the new sealed blob, never a torn one. Deletion overwrites nothing
 * (the blob is ciphertext) and removes the file; a missing file is not an error (idempotent revoke).
 */
export class AtomicSealedFs implements SealedFs {
  private assertNoLink(p: string) {
    let st: fs.Stats | null = null;
    try {
      st = fs.lstatSync(p);
    } catch {
      return;
    }
    if (st.isSymbolicLink()) throw new AppError('PATH_ESCAPE', 'vault path is a link (refused)');
  }
  mkdir(d: string) {
    this.assertNoLink(d);
    fs.mkdirSync(d, { recursive: true });
    if (fs.realpathSync.native(d).toLowerCase() !== path.resolve(d).toLowerCase()) throw new AppError('PATH_ESCAPE', 'vault dir goes through a link');
  }
  write(p: string, b: Buffer) {
    this.assertNoLink(p);
    const tmp = `${p}.${randomBytes(6).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      fs.writeSync(fd, b);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    try {
      renameRetry(tmp, p);
    } catch (e) {
      fs.rmSync(tmp, { force: true });
      throw e;
    }
  }
  read(p: string): Buffer | null {
    this.assertNoLink(p);
    try {
      return fs.readFileSync(p);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw new AppError('VALIDATION_FAILED', 'VAULT_READ_FAILED');
    }
  }
  remove(p: string) {
    this.assertNoLink(p);
    fs.rmSync(p, { force: true });
  }
  list(d: string): string[] {
    this.assertNoLink(d);
    return fs.readdirSync(d);
  }
}
