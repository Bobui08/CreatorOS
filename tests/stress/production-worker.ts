/**
 * Stress helper (A4): a worker PROCESS that executes production stage jobs with the FIXTURE FakeEngine (no real render)
 * and FIXTURE creative agents (first agent scripted QUOTA, second OK). With --transient its first render fails TRANSIENT.
 *   node tests/stress/production-worker.ts --data <dir> --id <worker> [--render-ms N] [--idle-exit-ms N] [--lease-ms N] [--transient]
 */
import { AppService, runWorker } from '@wr/service';
import { FakeEngine, FixtureCreativeAgent } from '@wr/production';
import { fxBundle } from '../integration/production-fixtures.ts';

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const bundle = JSON.stringify(fxBundle());
const svc = new AppService({
  dataDir: arg('--data', ''),
  withOwnerAuthority: false,
  productionEngine: async () => new FakeEngine({ renderDelayMs: Number(arg('--render-ms', '400')), renderFailures: argv.includes('--transient') ? ['TRANSIENT'] : [] }),
  creativeAgents: [new FixtureCreativeAgent('fx-quota', () => bundle, { script: ['QUOTA'] }), new FixtureCreativeAgent('fx-ok', () => bundle)],
});
const ac = new AbortController();
process.on('SIGTERM', () => ac.abort());
const r = await runWorker(svc, {
  workerId: arg('--id', `pw-${process.pid}`),
  leaseMs: Number(arg('--lease-ms', '4000')),
  pollMs: 50,
  idleExitMs: Number(arg('--idle-exit-ms', '4000')),
  signal: ac.signal,
});
svc.close();
process.stdout.write(`${JSON.stringify(r)}\n`);
