// Safe subprocess runner: argument arrays only (no shell), bounded stdout, timeout with process-TREE kill.
import { spawn, spawnSync } from 'node:child_process';

export interface ProcResult { exitCode: number | null; stdout: string; stderr: string; timedOut: boolean; pid: number | undefined }

const MAX_OUT = 256 * 1024;

export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    // taskkill /T walks the child tree; /F forces. Arg array, no shell.
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  } else {
    try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ } }
  }
}

export function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

export function runProcess(cmd: string, args: string[], { timeoutMs, cwd, env }: { timeoutMs: number; cwd?: string; env?: NodeJS.ProcessEnv }): Promise<ProcResult> {
  if (args.some((x) => typeof x !== 'string')) throw new TypeError('args must be strings');
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd, env, shell: false, windowsHide: true,
      detached: process.platform !== 'win32', // own process group on POSIX so -pid kills the tree
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '', timedOut = false;
    child.stdout.on('data', (d) => { if (stdout.length < MAX_OUT) stdout += d; });
    child.stderr.on('data', (d) => { if (stderr.length < MAX_OUT) stderr += d; });
    const timer = setTimeout(() => { timedOut = true; if (child.pid) killTree(child.pid); }, timeoutMs);
    child.on('close', (code) => { clearTimeout(timer); resolve({ exitCode: code, stdout, stderr, timedOut, pid: child.pid }); });
    child.on('error', (err) => { clearTimeout(timer); resolve({ exitCode: null, stdout, stderr: stderr + String(err), timedOut, pid: child.pid }); });
  });
}
