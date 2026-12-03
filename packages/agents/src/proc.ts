import { spawn, spawnSync } from 'node:child_process';
import { CHILD_ENV_ALLOWLIST, METERED_OR_SECRET_ENV } from '@wr/contracts';

export interface ProcResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  timedOut: boolean;
  /** The process exited/was killed but its pipes stayed open (escaped descendant) and the hard deadline fired. */
  hardDeadline: boolean;
  pid: number | undefined;
  durationMs: number;
}

const MAX_OUT = 256 * 1024;

/** Kill exactly the owned PID and its process tree (Windows: taskkill /T on that PID only; POSIX: its process group). */
export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        /* gone */
      }
    }
  }
}
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Minimal child environment (N-02 / CR-05): allowlisted keys only, and anything credential/endpoint-like removed. */
export function childEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const k of CHILD_ENV_ALLOWLIST) if (process.env[k] !== undefined && !METERED_OR_SECRET_ENV.test(k)) env[k] = process.env[k];
  for (const [k, v] of Object.entries(extra)) if (!METERED_OR_SECRET_ENV.test(k)) env[k] = v;
  return env;
}

/**
 * Safe subprocess runner: argument array (shell:false), controlled cwd/env, bounded output, and a two-stage timeout
 * (F-16): stage 1 kills the process tree at `timeoutMs`; stage 2 (`hardDeadlineMs` later, or `pipeGraceMs` after exit)
 * destroys the pipes and resolves even if an escaped descendant still holds them. Never hangs the caller.
 */
export function runProcess(cmd: string, args: string[], o: { timeoutMs: number; cwd: string; env?: NodeJS.ProcessEnv; hardDeadlineMs?: number; pipeGraceMs?: number }): Promise<ProcResult> {
  if (!Array.isArray(args) || args.some((x) => typeof x !== 'string')) throw new TypeError('args must be an array of strings');
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd: o.cwd,
      env: o.env ?? childEnv(),
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let truncated = false;
    let timedOut = false;
    let done = false;
    let exitCode: number | null = null;
    const take = (cur: string, d: Buffer) => {
      if (cur.length >= MAX_OUT) {
        truncated = true;
        return cur;
      }
      const s = cur + d.toString('utf8');
      if (s.length > MAX_OUT) truncated = true;
      return s.slice(0, MAX_OUT);
    };
    child.stdout!.on('data', (d: Buffer) => (stdout = take(stdout, d)));
    child.stderr!.on('data', (d: Buffer) => (stderr = take(stderr, d)));
    const finish = (hardDeadline: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      if (hardDeadline) {
        child.stdout!.destroy();
        child.stderr!.destroy();
        child.unref();
      }
      resolve({ exitCode, stdout, stderr, truncated, timedOut, hardDeadline, pid: child.pid, durationMs: Date.now() - started });
    };
    const t1 = setTimeout(() => {
      timedOut = true;
      if (child.pid) killTree(child.pid);
    }, o.timeoutMs);
    const t2 = setTimeout(() => finish(true), o.timeoutMs + (o.hardDeadlineMs ?? 3000));
    let t3: NodeJS.Timeout | undefined;
    child.on('exit', (code) => {
      exitCode = code;
      t3 = setTimeout(() => finish(true), o.pipeGraceMs ?? 1500);
    });
    child.on('close', (code) => {
      exitCode = code ?? exitCode;
      finish(false);
    });
    child.on('error', (err) => {
      stderr += String(err);
      finish(false);
    });
  });
}
