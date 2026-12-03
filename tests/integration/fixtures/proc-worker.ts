/**
 * Test-only worker process. Real OS process used by queue-concurrency and crash-recovery tests.
 *   --data <dir> --now <iso> --worker <id> [--barrier <file>] [--claim-only] [--kinds a,b] [--crash <point>] [--lease-ms N]
 * Prints one JSON line with what happened. With --crash, WR_FAULT_INJECTION=1 makes the service exit(137) at that point.
 */
import fs from 'node:fs';
import { FakeClock, claimNext } from '@wr/core';
import { AppService } from '@wr/service';

const argv = process.argv.slice(2);
const arg = (k: string) => {
  const i = argv.indexOf(k);
  return i >= 0 ? argv[i + 1] : undefined;
};
const clock = new FakeClock(arg('--now')!);
const svc = new AppService({ dataDir: arg('--data')!, clock, withOwnerAuthority: true });
const worker = arg('--worker')!;
const leaseMs = Number(arg('--lease-ms') ?? 60_000);
const barrier = arg('--barrier');
if (barrier) {
  const sab = new Int32Array(new SharedArrayBuffer(4));
  const deadline = Date.now() + 20_000;
  while (!fs.existsSync(barrier)) {
    if (Date.now() > deadline) throw new Error('barrier timeout');
    Atomics.wait(sab, 0, 0, 2);
  }
}
const crash = arg('--crash');
if (crash) {
  process.env.WR_FAULT_INJECTION = '1';
  svc.crashAt = crash;
}
const kinds = arg('--kinds')?.split(',') as Parameters<typeof claimNext>[2]['kinds'];
const c = claimNext(svc.db, clock, { worker, leaseMs, kinds });
if (!c) {
  process.stdout.write(JSON.stringify({ worker, claimed: null }) + '\n');
} else if (argv.includes('--claim-only')) {
  process.stdout.write(JSON.stringify({ worker, claimed: c.id, fence: c.fence, ch: c.s.ch }) + '\n');
} else {
  const r = await svc.execute(c, worker);
  process.stdout.write(JSON.stringify({ worker, claimed: c.id, fence: c.fence, result: r }) + '\n');
}
svc.close();
