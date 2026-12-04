/**
 * Stress helper (A4): wait at a barrier, then run K claimer identities in this process (each with its OWN connection)
 * that claim production stage jobs round-robin (never execute) until none is claimable. Prints claimed ids.
 *   node tests/stress/production-claim-burst.ts <wr.db> <barrier> <prefix> <K> [kinds=production]   (A5 reuses it with 'publish')
 */
import fs from 'node:fs';
import { openDb } from '@wr/storage';
import { claimNext, systemClock } from '@wr/core';
import { JobKind } from '@wr/contracts';

const [dbFile, barrier, prefix, k, kindsArg] = process.argv.slice(2) as [string, string, string, string, string | undefined];
const kinds = (kindsArg ?? 'production').split(',').map((x) => JobKind.parse(x));
const claimers = Array.from({ length: Number(k) }, (_, i) => ({ worker: `${prefix}-${i}`, db: openDb(dbFile, { busyTimeoutMs: 20_000 }), done: false }));
const sab = new Int32Array(new SharedArrayBuffer(4));
while (!fs.existsSync(barrier)) Atomics.wait(sab, 0, 0, 1);
const claimed: Array<{ id: string; ch: string; fence: number; worker: string }> = [];
let busy = 0;
while (claimers.some((c) => !c.done)) {
  for (const c of claimers) {
    if (c.done) continue;
    let r;
    try {
      r = claimNext(c.db, systemClock, { worker: c.worker, leaseMs: 600_000, kinds });
    } catch (e) {
      if (++busy > 200) throw e;
      continue;
    }
    if (!r) {
      c.done = true;
      continue;
    }
    claimed.push({ id: r.id, ch: r.s.ch, fence: r.fence, worker: c.worker });
    Atomics.wait(sab, 0, 0, 2); // release the write lock so other processes get a turn (see claim-burst.ts)
  }
}
for (const c of claimers) c.db.close();
process.stdout.write(JSON.stringify({ prefix, claimers: claimers.length, claimed, busy }) + '\n');
