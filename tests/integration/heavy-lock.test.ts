import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { acquireHeavyLock, HeavySuiteBusy } from '../heavy-lock.ts';
import { tmpDir } from '@wr/testing';

const HOLDER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'heavy-lock.ts');

describe('A2-T16 / CR-A1-02 single heavy-suite lease', () => {
  it('a live holder blocks a second suite (holder is not killed); a dead holder is recovered explicitly; release is owner-only', async () => {
    const lock = path.join(tmpDir('wr-hlock-'), 'heavy.lock');
    const child = spawn(process.execPath, [HOLDER, 'hold', lock, '60000'], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    await new Promise<void>((res, rej) => {
      child.stdout!.on('data', (d) => String(d).includes('held') && res());
      child.on('exit', (c) => rej(new Error(`holder exited ${c}`)));
    });
    expect(() => acquireHeavyLock('mutation', lock)).toThrow(HeavySuiteBusy);
    expect(child.exitCode).toBeNull(); // contender did not kill the holder
    const before = fs.readFileSync(lock, 'utf8');
    child.kill('SIGKILL');
    await new Promise((r) => child.once('exit', r));
    expect(fs.readFileSync(lock, 'utf8')).toBe(before); // killed holder leaves a stale lock behind
    const lease = acquireHeavyLock('e2e', lock);
    expect((lease.recoveredStale as { pid: number }).pid).toBe(child.pid);
    expect(JSON.parse(fs.readFileSync(lock, 'utf8')).runId).toBe(lease.runId);
    // Someone else's lock is never removed by our release.
    fs.writeFileSync(lock, JSON.stringify({ suite: 'other', runId: 'other', pid: process.pid }));
    lease.release();
    expect(fs.existsSync(lock)).toBe(true);
    fs.rmSync(lock);
    const l2 = acquireHeavyLock('stress', lock);
    l2.release();
    expect(fs.existsSync(lock)).toBe(false);
  });
});
