/** Stress helper: wait at a barrier, then claim (never execute) until the queue is empty. Prints claimed ids. */
import fs from 'node:fs';
import { openDb } from '@wr/storage';
import { claimNext, systemClock } from '@wr/core';

const [dataDbFile, barrier, worker] = process.argv.slice(2) as [string, string, string];
const db = openDb(dataDbFile, { busyTimeoutMs: 20_000 });
const sab = new Int32Array(new SharedArrayBuffer(4));
while (!fs.existsSync(barrier)) Atomics.wait(sab, 0, 0, 1);
const claimed: Array<{ id: string; ch: string; fence: number; at: number }> = [];
let busy = 0;
for (;;) {
  let c;
  try {
    c = claimNext(db, systemClock, { worker, leaseMs: 600_000 });
  } catch (e) {
    busy++;
    if (busy > 50) throw e;
    continue;
  }
  if (!c) break;
  claimed.push({ id: c.id, ch: c.s.ch, fence: c.fence, at: performance.now() });
  // A real worker does work between claims; a 2 ms pause releases the write lock so SQLite's busy handler can hand it
  // to a contender (without it, one process re-acquires the lock back-to-back and the burst tests nothing).
  Atomics.wait(sab, 0, 0, 2);
}
db.close();
process.stdout.write(JSON.stringify({ worker, claimed, busy }) + '\n');
