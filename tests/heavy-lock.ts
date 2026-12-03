/**
 * CR-A1-02 single heavy-suite lease (mutation, stress, E2E): only one heavy suite runs at a time on this checkout.
 *
 * Lock file: <repo>/.tmp/heavy-suite.lock = {suite, runId, pid, startedAt}. Created with O_EXCL (atomic). If it exists:
 *  - holder pid alive  -> refuse (HeavySuiteBusy) — never kill the holder, it may be someone else's run;
 *  - holder pid gone   -> stale: recovered EXPLICITLY (logged with the old holder) and re-acquired.
 * Release only removes the lock if this process still owns it (runId match). Released on normal exit and on SIGINT/
 * SIGTERM. Set WR_HEAVY_LOCK=off only for a documented manual override (recorded in the returned receipt).
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HEAVY_LOCK = path.join(ROOT, '.tmp', 'heavy-suite.lock');

export interface HeavyLease { suite: string; runId: string; pid: number; startedAt: string; recoveredStale: unknown | null; override: boolean; release: () => void }

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export class HeavySuiteBusy extends Error {
  holder: unknown;
  constructor(holder: unknown) {
    super(`another heavy suite holds ${HEAVY_LOCK}: ${JSON.stringify(holder)} — wait for it to finish (it is not killed)`);
    this.holder = holder;
  }
}

export function acquireHeavyLock(suite: string, lockFile = HEAVY_LOCK): HeavyLease {
  const me = { suite, runId: randomUUID(), pid: process.pid, startedAt: new Date().toISOString() };
  if (process.env.WR_HEAVY_LOCK === 'off') return { ...me, recoveredStale: null, override: true, release: () => {} };
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  let recoveredStale: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lockFile, JSON.stringify(me), { flag: 'wx' });
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        try {
          const cur = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as { runId?: string };
          if (cur.runId === me.runId) fs.rmSync(lockFile, { force: true });
        } catch {
          /* already gone */
        }
      };
      process.once('exit', release);
      for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => (release(), process.exit(130)));
      return { ...me, recoveredStale, override: false, release };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      let holder: { pid?: number } | null = null;
      try {
        holder = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
      } catch {
        holder = null; // unreadable / half-written: treat as stale only if older than 60 s
        if (Date.now() - fs.statSync(lockFile).mtimeMs < 60_000) throw new HeavySuiteBusy({ unreadable: true });
      }
      if (holder?.pid && alive(holder.pid)) throw new HeavySuiteBusy(holder);
      recoveredStale = holder ?? { unreadable: true };
      process.stderr.write(`[heavy-lock] recovering stale lock ${JSON.stringify(recoveredStale)} (holder process is gone)\n`);
      fs.rmSync(lockFile, { force: true });
    }
  }
  throw new HeavySuiteBusy({ race: true });
}

/** For split setup/teardown hooks running in one process (Playwright globalSetup/globalTeardown). */
export function releaseHeavyLockIfMine(lockFile = HEAVY_LOCK): boolean {
  try {
    const cur = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as { pid?: number };
    if (cur.pid !== process.pid) return false;
    fs.rmSync(lockFile, { force: true });
    return true;
  } catch {
    return false;
  }
}

// CLI holder for tests: `node tests/heavy-lock.ts hold <lockFile> <ms>` acquires, prints "held", sleeps, releases.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === 'hold') {
  acquireHeavyLock('test-holder', process.argv[3]);
  process.stdout.write('held\n');
  setTimeout(() => process.exit(0), Number(process.argv[4] ?? 30_000));
}
