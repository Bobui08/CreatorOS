/**
 * Real-backend harness for the dashboard E2E suite: starts/stops the actual WR Studio server through the owner CLI
 * (`wr start` / `wr stop`) on a fresh temp data dir and a free loopback port. No mocks, no in-memory UI.
 * Every started server pid is recorded in a registry so globalTeardown can kill leftovers even after a crash.
 */
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CLI = path.join(ROOT, 'apps', 'cli', 'src', 'main.ts');
/** Scratch area for data dirs + pid registry (outside the repo). */
export const E2E_TMP = path.join(os.tmpdir(), 'wr-studio-e2e');
const REGISTRY = path.join(E2E_TMP, 'pids.txt');
/** E2E output goes to an untracked dir by default; committed phase evidence only via explicit WR_E2E_EVIDENCE_DIR (A2-F01: A1 evidence is immutable). */
export const EVIDENCE_DIR = process.env.WR_E2E_EVIDENCE_DIR ? path.resolve(process.env.WR_E2E_EVIDENCE_DIR) : path.join(ROOT, '.tmp', 'e2e');

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      const port = typeof a === 'object' && a ? a.port : 0;
      s.close(() => resolve(port));
    });
  });
}

export function newDataDir(tag: string): string {
  fs.mkdirSync(E2E_TMP, { recursive: true });
  return fs.mkdtempSync(path.join(E2E_TMP, `${tag}-`));
}

/** Run the owner CLI synchronously against a data dir (used only for setup the contract allows via CLI). */
export function cli(dataDir: string, args: string[], timeoutMs = 60_000): { code: number; out: string; err: string } {
  const r = spawnSync(process.execPath, [CLI, ...args, '--data', dataDir], { cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, env: { ...process.env, WR_DATA_DIR: '' } });
  return { code: r.status ?? -1, out: r.stdout ?? '', err: r.stderr ?? '' };
}

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function killTree(pid: number) {
  if (!alive(pid)) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
}

export function registeredPids(): number[] {
  try {
    return fs.readFileSync(REGISTRY, 'utf8').split(/\s+/).filter(Boolean).map(Number);
  } catch {
    return [];
  }
}

export interface RunningServer {
  pid: number;
  port: number;
  url: string;
  dataDir: string;
  loginToken: string;
}

export async function startServer(dataDir: string, port: number): Promise<RunningServer> {
  const r = cli(dataDir, ['start', '--port', String(port)], 30_000);
  const info = (() => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dataDir, 'run', 'server.json'), 'utf8')) as { pid: number; port: number };
    } catch {
      return null;
    }
  })();
  if (info) fs.appendFileSync(REGISTRY, `${info.pid}\n`);
  if (r.code !== 0 || !info) {
    let log = '';
    try {
      log = fs.readFileSync(path.join(dataDir, 'run', 'server.log'), 'utf8').slice(-2000);
    } catch {
      /* none */
    }
    throw new Error(`wr start failed (exit ${r.code}): ${r.out}\n${r.err}\nserver.log tail:\n${log}`);
  }
  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      const h = await fetch(`${url}/api/health`);
      if (h.ok) break;
    } catch {
      /* not yet */
    }
    if (Date.now() > deadline) throw new Error(`server on ${url} did not become healthy`);
    await new Promise((res) => setTimeout(res, 200));
  }
  const loginToken = fs.readFileSync(path.join(dataDir, 'run', 'login.token'), 'utf8').trim();
  return { pid: info.pid, port, url, dataDir, loginToken };
}

/** Graceful `wr stop` (control-token shutdown); hard-kills the tree if it is still alive afterwards. */
export async function stopServer(s: RunningServer | null): Promise<void> {
  if (!s) return;
  if (alive(s.pid)) cli(s.dataDir, ['stop'], 30_000);
  const deadline = Date.now() + 15_000;
  while (alive(s.pid) && Date.now() < deadline) await new Promise((res) => setTimeout(res, 100));
  killTree(s.pid);
}
