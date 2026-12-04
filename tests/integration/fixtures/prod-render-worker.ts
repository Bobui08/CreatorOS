/**
 * R1 CR-A4-05 test-only worker PROCESS: claims the next production stage (the RENDER of a prepared request) and executes it
 * with the FIXTURE FakeEngine in live-tree mode (a real child + grandchild that run until killed). The test hard-kills THIS
 * process mid-render to create a genuine orphaned render tree.
 *   node tests/integration/fixtures/prod-render-worker.ts --data <dir> --now <iso> --worker <id>
 */
import { FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { FakeEngine } from '@wr/production';

const argv = process.argv.slice(2);
const arg = (k: string) => argv[argv.indexOf(k) + 1]!;
const clock = new FakeClock(arg('--now'));
const engine = new FakeEngine({ liveTree: true, renderDelayMs: 600_000 });
const svc = new AppService({ dataDir: arg('--data'), clock, withOwnerAuthority: true, productionEngine: async () => engine });
const c = svc.production.claim(arg('--worker'), 60_000);
process.stdout.write(JSON.stringify({ claimed: c ? `${String(c.payload.stage)}#${c.fence}` : null, pid: process.pid }) + '\n');
if (c) await svc.production.execute(c, arg('--worker'));
svc.close();
