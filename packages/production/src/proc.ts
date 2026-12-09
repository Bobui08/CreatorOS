/**
 * WR-01.A4 subprocess helpers for engine adapters: argument arrays only (no shell), controlled cwd, a minimal environment
 * allowlist (no API keys/tokens ever reach an engine), and an OWNED process tree that is killed on cancel or timeout.
 */
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';

/** Variables an engine may receive. Anything else (keys, tokens, proxies, user profile secrets) is dropped. */
export const ENGINE_ENV_ALLOWLIST = [
  'PATH', 'Path', 'PATHEXT', 'SYSTEMROOT', 'SystemRoot', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA',
  'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'LANG', 'LC_ALL', 'TZ',
  'LUMREELS_PYTHON', 'LUMREELS_SKIP_UPDATE', 'HF_HUB_OFFLINE', 'TRANSFORMERS_OFFLINE', 'HYPERFRAMES_CACHE',
] as const;
const SECRETISH = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|COOKIE|SESSION|AUTH)/i;

/**
 * Build the env for an engine subprocess: only allowlisted names (case-insensitive on Windows), never a secret-looking
 * name even if allowlisted, plus explicit `extra` values (also filtered).
 */
export function minimalEnv(src: NodeJS.ProcessEnv = process.env, extra: Record<string, string> = {}, allow: readonly string[] = ENGINE_ENV_ALLOWLIST): Record<string, string> {
  const allowed = new Set(allow.map((k) => k.toUpperCase()));
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(src)) {
    if (v === undefined || !allowed.has(k.toUpperCase()) || SECRETISH.test(k)) continue;
    out[k] = v;
  }
  for (const [k, v] of Object.entries(extra)) if (allowed.has(k.toUpperCase()) && !SECRETISH.test(k)) out[k] = v;
  return out;
}

/** Kill a process and all its descendants. Windows: taskkill /T /F; POSIX: the process group (spawned detached). */
export function killTree(pid: number): void {
  if (!pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export interface OwnedRun {
  pid: number | undefined;
  done: Promise<{ exitCode: number | null; timedOut: boolean; cancelled: boolean; stdout: string; stderr: string; wallMs: number }>;
  cancel(): void;
}

/**
 * Spawn `cmd args` with a controlled cwd and env (default: minimalEnv()). The child is OWNED: on `signal` abort,
 * `cancel()` or timeout its whole process tree is killed. stdout/stderr are tail-bounded.
 */
export function runOwned(cmd: string, args: readonly string[], o: { cwd: string; env?: Record<string, string>; timeoutMs: number; signal?: AbortSignal; maxTail?: number; stdin?: string }): OwnedRun {
  const t0 = Date.now();
  const child = spawn(cmd, [...args], { cwd: o.cwd, env: o.env ?? minimalEnv(), shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: [o.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
  if (o.stdin !== undefined) {
    // the prompt goes in on stdin (never argv); a child that exits early must not crash this process with EPIPE
    child.stdin!.on('error', () => {});
    child.stdin!.end(o.stdin, 'utf8');
  }
  const max = o.maxTail ?? 16_000;
  let stdout = '';
  let stderr = '';
  let timedOut = false;
  let cancelled = false;
  child.stdout!.on('data', (d) => (stdout = (stdout + d).slice(-max)));
  child.stderr!.on('data', (d) => (stderr = (stderr + d).slice(-max)));
  const kill = () => child.pid && killTree(child.pid);
  const timer = setTimeout(() => {
    timedOut = true;
    kill();
  }, o.timeoutMs);
  const onAbort = () => {
    cancelled = true;
    kill();
  };
  if (o.signal?.aborted) onAbort();
  o.signal?.addEventListener('abort', onAbort, { once: true });
  const done = new Promise<{ exitCode: number | null; timedOut: boolean; cancelled: boolean; stdout: string; stderr: string; wallMs: number }>((resolve) => {
    const fin = (code: number | null) => {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      resolve({ exitCode: code, timedOut, cancelled, stdout, stderr, wallMs: Date.now() - t0 });
    };
    child.on('error', () => fin(null));
    child.on('close', (code) => fin(code));
  });
  return { pid: child.pid, done, cancel: onAbort };
}

/** Redact local absolute paths and secret-looking tokens from a log tail before it is stored or shown. */
export function redactLogTail(s: string, maxLines = 40): string {
  return s
    .split(/\r?\n/)
    .slice(-maxLines)
    .join('\n')
    .replace(/[A-Za-z]:\\[^\s"'<>|]*/g, '<path>')
    .replace(/\/(?:Users|home|tmp|var|private)\/[^\s"'<>|]*/g, '<path>')
    .replace(/(sk-[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{8,}|[A-Za-z0-9_-]{32,})/g, '<redacted>');
}

/**
 * R1 CR-A4-05: OS start time of a live process (opaque string), used with the pid as a process IDENTITY so a recycled pid
 * is never mistaken for an owned render. Windows: Get-Process StartTime (UTC ticks); Linux: /proc/<pid>/stat field 22;
 * macOS: `ps -o lstart=`. null = not running or not verifiable (callers must then refuse to kill).
 */
export function processStartTime(pid: number): string | null {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  try {
    if (process.platform === 'win32') {
      const r = spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().Ticks`], { encoding: 'utf8', windowsHide: true, timeout: 20_000 });
      const v = r.status === 0 ? r.stdout.trim() : '';
      return /^\d{10,}$/.test(v) ? `win-ticks:${v}` : null;
    }
    if (process.platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
      const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      return f[19] ? `linux-ticks:${f[19]}` : null;
    }
    const r = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 20_000 });
    const v = r.status === 0 ? r.stdout.trim() : '';
    return v ? `ps-lstart:${v}` : null;
  } catch {
    return null;
  }
}
