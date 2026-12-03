import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppService, runWorker } from '@wr/service';

/**
 * Standalone worker process (spec §12.1 apps/worker). It loads the owner key only to VERIFY approval seals in the
 * publish gate; it never mints an owner principal (it acts as a worker principal). With --no-owner-key the gate fails
 * closed (NO_OWNER_AUTHORITY_IN_PROCESS) and publish jobs are blocked rather than executed.
 */
export async function main(argv: string[]) {
  const arg = (k: string) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const dataDir = path.resolve(arg('--data') ?? process.env.WR_DATA_DIR ?? '.wr-data');
  const svc = new AppService({ dataDir, withOwnerAuthority: !argv.includes('--no-owner-key') });
  const ac = new AbortController();
  process.on('SIGINT', () => ac.abort());
  process.on('SIGTERM', () => ac.abort());
  const r = await runWorker(svc, {
    workerId: arg('--id') ?? `w-${process.pid}`,
    leaseMs: Number(arg('--lease-ms') ?? 30_000),
    pollMs: Number(arg('--poll-ms') ?? 500),
    maxJobs: arg('--max-jobs') ? Number(arg('--max-jobs')) : undefined,
    idleExitMs: arg('--idle-exit-ms') ? Number(arg('--idle-exit-ms')) : undefined,
    signal: ac.signal,
    log: argv.includes('--quiet') ? undefined : (m) => process.stdout.write(`${m}\n`),
  });
  svc.close();
  process.stdout.write(`${JSON.stringify(r)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
