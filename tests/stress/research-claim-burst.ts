/** Stress helper (A2): wait at a barrier, then claim research jobs (never execute) until none is claimable. */
import fs from 'node:fs';
import { openDb } from '@wr/storage';
import { systemClock } from '@wr/core';
import { claimResearch } from '@wr/service';

const [dataDbFile, barrier, worker] = process.argv.slice(2) as [string, string, string];
const db = openDb(dataDbFile, { busyTimeoutMs: 20_000 });
const sab = new Int32Array(new SharedArrayBuffer(4));
while (!fs.existsSync(barrier)) Atomics.wait(sab, 0, 0, 1);
const claimed: Array<{ id: string; ch: string; fence: number }> = [];
let busy = 0;
for (;;) {
  let c;
  try {
    c = claimResearch(db, systemClock, { worker, leaseMs: 600_000 });
  } catch (e) {
    if (++busy > 50) throw e;
    continue;
  }
  if (!c) break;
  claimed.push({ id: c.id, ch: c.s.ch, fence: c.fence });
  Atomics.wait(sab, 0, 0, 2); // release the write lock so contenders get a turn (see claim-burst.ts)
}
db.close();
process.stdout.write(JSON.stringify({ worker, claimed, busy }) + '\n');
