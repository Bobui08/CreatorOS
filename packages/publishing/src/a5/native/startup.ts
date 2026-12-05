import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { Module } from 'node:module';
import path from 'node:path';

/**
 * WR-01.A5.R1.CP-C S1 + S5: publisher startup invariants. Every check is evaluated; any problem means the publisher
 * refuses to start or runs with publishing DISABLED (only `status` and the owner key/binding commands, which re-check
 * their own preconditions). Nothing here trusts the environment: probes are injected so tests can drive every branch,
 * and the Windows probes call System32 binaries by absolute path with a fixed script.
 */
export const BA = 'S-1-5-32-544';
export const SY = 'S-1-5-18';
const ALLOWED_ENV = new Set(['systemroot', 'path', 'temp', 'tmp']);

export interface Identity {
  sid: string;
  /** High or System mandatory label present. */
  elevated: boolean;
  /** BUILTIN\Administrators present and enabled in the token. */
  adminEnabled: boolean;
}
export interface Sd {
  owner: string;
  protectedDacl: boolean;
  aces: { type: 'A' | 'D' | string; flags: string; rights: string; sid: string }[];
}
export interface StartupProbes {
  identity(): Identity;
  /** Security descriptor per path (null = missing/unreadable). */
  sd(paths: string[]): Record<string, Sd | null>;
  releaseDigest(root: string): string;
  isLink(p: string): boolean | null;
  exists(p: string): boolean;
  isEmptyDir(p: string): boolean | null;
}
export interface StartupInput {
  root: string;
  record: { pubSid: string; agentSid: string; digest: string };
  env: Record<string, string | undefined>;
  execPath: string;
  cwd: string;
  globalPaths: readonly string[];
  keyState: { state: string; legacyTestOnlyKeyPresent: boolean };
}
export interface StartupReport {
  publishing: 'ENABLED' | 'DISABLED';
  problems: string[];
}
const eq = (a: string, b: string) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const inside = (p: string, root: string) => {
  const r = path.relative(path.resolve(root).toLowerCase(), path.resolve(p).toLowerCase());
  return r !== '' && !r.startsWith('..') && !path.isAbsolute(r);
};

// ---------- SDDL ----------
/** Minimal SDDL parser for O:/D: with plain ACE strings (what .NET GetSecurityDescriptorSddlForm('Owner, Access') emits). */
export function parseSddl(s: string): Sd | null {
  const o = /O:([A-Z]{2}|S-1-[0-9-]+)/.exec(s);
  const d = /D:([A-Z]*)((?:\([^)]*\))*)/.exec(s);
  if (!o || !d) return null;
  const alias: Record<string, string> = { BA, SY, AU: 'S-1-5-11', WD: 'S-1-1-0', BU: 'S-1-5-32-545', OW: 'S-1-3-4', CO: 'S-1-3-0' };
  const sid = (x: string) => alias[x] ?? x;
  const aces = [...d[2]!.matchAll(/\(([^)]*)\)/g)].map((m) => {
    const [type = '', flags = '', rights = '', , , who = ''] = m[1]!.split(';');
    return { type, flags, rights, sid: sid(who) };
  });
  return { owner: sid(o[1]!), protectedDacl: d[1]!.includes('P'), aces };
}
/** Rights that only read/list/traverse. Anything else (or anything unparseable) counts as write: fail closed. */
const READ_ALIASES = new Set(['FR', 'FX', 'GR', 'GX', 'RC']);
const WRITE_BITS = 0x2 | 0x4 | 0x10 | 0x40 | 0x100 | 0x10000 | 0x40000 | 0x80000 | 0x10000000 | 0x40000000;
export function aceGrantsWrite(rights: string): boolean {
  if (/^0x[0-9a-f]+$/i.test(rights)) return (parseInt(rights, 16) & WRITE_BITS) !== 0;
  const parts = rights.match(/[A-Z]{2}/g) ?? [];
  if (parts.join('') !== rights || !parts.length) return true;
  // LC (0x4 = append data / add subdirectory) and RP (0x10 = write extended attributes) are WRITE on files and
  // directories (review P2-1); only CC (read data/list), SW (read EA), WP (execute/traverse), LO (read attributes) and RC are read.
  return parts.some((p) => !READ_ALIASES.has(p) && !['CC', 'SW', 'WP', 'LO'].includes(p));
}
/** Admin-owned, protected DACL, and no write-capable allow ACE for anyone but SYSTEM/Administrators. */
export function protectedSdProblems(name: string, sd: Sd | null, opts: { forbidSids?: string[] } = {}): string[] {
  if (!sd) return [`${name}:SD_UNREADABLE`];
  const out: string[] = [];
  if (sd.owner !== BA && sd.owner !== SY) out.push(`${name}:OWNER_NOT_ADMIN`);
  for (const a of sd.aces) {
    if (a.type !== 'A') continue;
    if (a.sid !== BA && a.sid !== SY && aceGrantsWrite(a.rights)) out.push(`${name}:WRITE_ACE:${a.sid === (opts.forbidSids?.[0] ?? '') ? 'AGENT' : a.sid.startsWith('S-1-5-21-') ? 'LOCAL_USER' : a.sid}`);
    if (opts.forbidSids?.includes(a.sid)) out.push(`${name}:AGENT_HAS_ACE`);
  }
  return [...new Set(out)];
}

// ---------- checks ----------
export function envProblems(env: Record<string, string | undefined>, root: string): string[] {
  const out: string[] = [];
  for (const k of Object.keys(env)) if (env[k] !== undefined && !ALLOWED_ENV.has(k.toLowerCase())) out.push(`ENV_NOT_ALLOWED:${k.slice(0, 40)}`);
  const get = (k: string) => Object.entries(env).find(([n]) => n.toLowerCase() === k)?.[1];
  const sysRoot = get('systemroot');
  if (!sysRoot || !/^[A-Za-z]:\\Windows$/i.test(sysRoot)) out.push('ENV_SYSTEMROOT_INVALID');
  else if (!eq(get('path') ?? '', path.join(sysRoot, 'System32'))) out.push('ENV_PATH_NOT_SYSTEM32');
  for (const t of ['temp', 'tmp']) if (!eq(get(t) ?? '', path.join(root, 'data', 'tmp'))) out.push(`ENV_${t.toUpperCase()}_NOT_DATA_TMP`);
  return out;
}
/** Every directory a bare specifier could resolve from, outside the sealed app: ancestors of the root, plus globals. */
export function n8Candidates(root: string, globalPaths: readonly string[]): string[] {
  const out: string[] = [];
  let d = path.dirname(path.resolve(root));
  for (;;) {
    out.push(path.join(d, 'node_modules'));
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return [...out, ...globalPaths];
}
export function n8Problems(i: StartupInput, p: StartupProbes): string[] {
  const out: string[] = [];
  const cands = n8Candidates(i.root, i.globalPaths);
  const sds = p.sd(cands.filter((c) => p.exists(c)));
  for (const c of cands) {
    const isAncestorNm = !i.globalPaths.includes(c);
    if (!p.exists(c)) {
      // An absent ancestor node_modules can be created by the agent at any moment: only a protected placeholder closes it.
      if (isAncestorNm) out.push(`N8_PLACEHOLDER_MISSING:${c}`);
      continue;
    }
    if (inside(c, i.root)) continue;
    if (p.isLink(c) !== false) out.push(`N8_LINK:${c}`);
    out.push(...protectedSdProblems(`N8:${c}`, sds[c] ?? null, { forbidSids: [i.record.agentSid] }));
    if (sds[c] && !sds[c]!.protectedDacl) out.push(`N8:${c}:DACL_INHERITS`);
    if (p.isEmptyDir(c) !== true) out.push(`N8_NOT_EMPTY:${c}`);
  }
  return out;
}
export function startupProblems(i: StartupInput, p: StartupProbes): StartupReport {
  const out: string[] = [];
  const root = path.resolve(i.root);
  let id: Identity | null = null;
  try {
    id = p.identity();
  } catch {
    out.push('IDENTITY_UNKNOWN');
  }
  if (id) {
    if (id.sid !== i.record.pubSid) out.push('WRONG_WINDOWS_IDENTITY');
    if (id.sid === i.record.agentSid) out.push('RUNNING_AS_AGENT');
    if (id.elevated) out.push('ELEVATED_TOKEN');
    if (id.adminEnabled) out.push('ADMIN_GROUP_ENABLED');
  }
  if (!eq(i.execPath, path.join(root, 'runtime', 'node', 'node.exe'))) out.push('UNTRUSTED_RUNTIME_PATH');
  if (!(eq(i.cwd, path.join(root, 'app')) || inside(i.cwd, path.join(root, 'app')))) out.push('CWD_NOT_APP');
  out.push(...envProblems(i.env, root));
  for (const d of [root, path.join(root, 'app'), path.join(root, 'runtime'), path.join(root, 'data'), path.join(root, 'vault'), path.join(root, 'deploy-record.json')]) if (p.isLink(d) !== false) out.push(`LINK_OR_MISSING:${path.basename(d)}`);
  const sds = p.sd([root, path.join(root, 'app'), path.join(root, 'runtime'), path.join(root, 'deploy-record.json'), path.join(root, 'data'), path.join(root, 'vault')]);
  for (const n of ['', 'app', 'runtime', 'deploy-record.json']) out.push(...protectedSdProblems(n || 'root', sds[path.join(root, n)] ?? null, { forbidSids: [i.record.agentSid] }));
  // the root is the inheritance source of data\ and vault\, so it must not inherit from E:\ (review P1-2)
  const rootSd = sds[root] ?? null;
  if (rootSd && !rootSd.protectedDacl) out.push('root:DACL_INHERITS');
  for (const n of ['data', 'vault']) {
    const sd = sds[path.join(root, n)] ?? null;
    if (!sd) {
      out.push(`${n}:SD_UNREADABLE`);
      continue;
    }
    if (sd.owner !== BA && sd.owner !== SY) out.push(`${n}:OWNER_NOT_ADMIN`);
    if (sd.aces.some((a) => a.sid === i.record.agentSid)) out.push(`${n}:AGENT_HAS_ACE`);
    // only SYSTEM, Administrators and wr-publisher may hold ANY allow ACE: a group grant (AU/BU/WD/IU...), inherited or
    // explicit, would let the agent edit publisher.db (e.g. delete a revocation row) or the spool (review P1-2)
    for (const a of sd.aces) if (a.type !== 'D' && a.sid !== BA && a.sid !== SY && a.sid !== i.record.pubSid) out.push(`${n}:UNEXPECTED_ACE:${a.sid.startsWith('S-1-5-21-') ? 'LOCAL_USER' : a.sid}`);
  }
  try {
    if (p.releaseDigest(root) !== i.record.digest) out.push('RELEASE_DIGEST_MISMATCH');
  } catch {
    out.push('RELEASE_DIGEST_UNVERIFIABLE');
  }
  out.push(...n8Problems(i, p));
  if (i.keyState.state !== 'PRESENT') out.push(`TRUSTED_KEY_${i.keyState.state}`);
  if (i.keyState.legacyTestOnlyKeyPresent) out.push('LEGACY_TEST_ONLY_KEY_PRESENT');
  const problems = [...new Set(out)];
  return { publishing: problems.length ? 'DISABLED' : 'ENABLED', problems };
}
/** Problems that forbid even the owner key/binding commands (everything except the key state itself). */
export const hardProblems = (r: StartupReport) => r.problems.filter((x) => !x.startsWith('TRUSTED_KEY_') && x !== 'LEGACY_TEST_ONLY_KEY_PRESENT');

// ---------- release digest (same algorithm as Stage 1 manifest / launch §5) ----------
export function computeReleaseDigest(root: string): string {
  const rows: string[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isSymbolicLink()) throw new Error('LINK_IN_RELEASE');
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) {
        const h = createHash('sha256');
        const fd = fs.openSync(full, 'r');
        const buf = Buffer.allocUnsafe(1 << 20);
        let n = 0;
        let size = 0;
        try {
          while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
            h.update(buf.subarray(0, n));
            size += n;
          }
        } finally {
          fs.closeSync(fd);
        }
        rows.push(`${full.slice(root.length + 1).replace(/\\/g, '/')}\t${size}\t${h.digest('hex')}`);
      } else throw new Error('SPECIAL_FILE_IN_RELEASE');
    }
  };
  walk(path.join(root, 'app'));
  walk(path.join(root, 'runtime'));
  rows.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return createHash('sha256').update(rows.join('\n') + '\n', 'utf8').digest('hex');
}

// ---------- Windows probes ----------
export function parseWhoami(userCsv: string, groupsCsv: string): Identity {
  const sid = /"[^"]*","(S-1-5-[0-9-]+)"/.exec(userCsv)?.[1];
  if (!sid) throw new Error('WHOAMI_PARSE');
  const lines = groupsCsv.split(/\r?\n/);
  const elevated = lines.some((l) => /"S-1-16-(12288|16384)"/.test(l));
  // fail closed on localized Windows (review P3-4): any Administrators membership counts as enabled unless whoami
  // states it is deny-only. wr-publisher (a standard user) has no Administrators line at all.
  const adminEnabled = lines.some((l) => l.includes(`"${BA}"`) && !/Group used for deny only/i.test(l));
  return { sid, elevated, adminEnabled };
}
const SD_SCRIPT = [
  '$ErrorActionPreference="Stop"',
  'foreach ($p in ([Console]::In.ReadToEnd() -split "`n")) { $p=$p.Trim(); if (-not $p) { continue }',
  ' try { if ([IO.Directory]::Exists($p)) { $s=[IO.Directory]::GetAccessControl($p) } else { $s=[IO.File]::GetAccessControl($p) }',
  '  [Console]::Out.WriteLine($p + "`t" + $s.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]"Owner,Access")) }',
  ' catch { [Console]::Out.WriteLine($p + "`t-") } }',
].join('\n');
/** `systemRoot` comes from the launch environment, already validated by envProblems (no env read in this package). */
export function windowsProbes(systemRoot: string): StartupProbes {
  if (!/^[A-Za-z]:\\Windows$/i.test(systemRoot)) throw new Error('SYSTEMROOT_INVALID');
  const sys32 = () => path.join(systemRoot, 'System32');
  const run = (exe: string, args: string[], input?: string) => {
    const r = spawnSync(path.join(sys32(), exe), args, { input, encoding: 'utf8', windowsHide: true, timeout: 60_000, env: { SystemRoot: path.dirname(sys32()), PATH: sys32() } });
    if (r.error || r.status !== 0) throw new Error(`${exe} failed`);
    return r.stdout;
  };
  return {
    identity: () => parseWhoami(run('whoami.exe', ['/user', '/fo', 'csv', '/nh']), run('whoami.exe', ['/groups', '/fo', 'csv', '/nh'])),
    sd: (paths) => {
      const out: Record<string, Sd | null> = {};
      if (!paths.length) return out;
      const txt = run(path.join('WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', SD_SCRIPT], paths.join('\n'));
      for (const l of txt.split(/\r?\n/)) {
        const [p, s] = l.split('\t');
        if (p && s !== undefined) out[p] = s === '-' ? null : parseSddl(s);
      }
      return out;
    },
    releaseDigest: computeReleaseDigest,
    isLink: (p) => {
      try {
        return fs.lstatSync(p).isSymbolicLink() || fs.realpathSync.native(p).toLowerCase() !== path.resolve(p).toLowerCase();
      } catch {
        return null;
      }
    },
    exists: (p) => fs.existsSync(p),
    isEmptyDir: (p) => {
      try {
        return fs.readdirSync(p).length === 0;
      } catch {
        return null;
      }
    },
  };
}
/** Module.globalPaths (HOME/.node_modules etc.): also resolution candidates that must not be agent-writable. */
export const nodeGlobalPaths = (): readonly string[] => ((Module as unknown as { globalPaths?: string[] }).globalPaths ?? []).slice();
