import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OwnerAuthority } from '@wr/core';
import { AppService, runWorker } from '@wr/service';
import { buildHttp } from './http.ts';

/**
 * Foreground server process: loopback HTTP + embedded worker on the same durable state. Started manually by the owner
 * (`wr start`); never installed as an OS service or scheduled task.
 */
export async function serve(o: { dataDir: string; port: number; worker: boolean }) {
  const runDir = path.join(o.dataDir, 'run');
  fs.mkdirSync(runDir, { recursive: true });
  const svc = new AppService({ dataDir: o.dataDir, withOwnerAuthority: true });
  const loginToken = OwnerAuthority.token(24);
  const controlToken = OwnerAuthority.token(24);
  fs.writeFileSync(path.join(runDir, 'login.token'), loginToken, { mode: 0o600 });
  fs.writeFileSync(path.join(runDir, 'control.token'), controlToken, { mode: 0o600 });
  const abort = new AbortController();
  let worker: Promise<unknown> = Promise.resolve();
  const here = path.dirname(fileURLToPath(import.meta.url));
  const dashboardDir = path.resolve(here, '..', '..', 'dashboard', 'dist');
  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    abort.abort();
    await Promise.race([worker, new Promise((r) => setTimeout(r, 15_000))]);
    await app.close();
    svc.close();
    for (const f of ['server.pid', 'login.token', 'control.token', 'server.json']) fs.rmSync(path.join(runDir, f), { force: true });
    process.exit(0);
  };
  const app = await buildHttp(svc, { port: o.port, loginToken, controlToken, dashboardDir, onShutdown: () => void shutdown() });
  await app.listen({ host: '127.0.0.1', port: o.port });
  fs.writeFileSync(path.join(runDir, 'server.pid'), String(process.pid));
  fs.writeFileSync(path.join(runDir, 'server.json'), JSON.stringify({ pid: process.pid, port: o.port, startedAt: new Date().toISOString(), mode: 'SIMULATION' }));
  if (o.worker) worker = runWorker(svc, { workerId: `srv-${process.pid}`, signal: abort.signal, leaseMs: 30_000, pollMs: 500, log: (m) => process.stdout.write(`[worker] ${m}\n`) });
  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
  process.stdout.write(`WR Studio (SIMULATION MODE) listening on http://127.0.0.1:${o.port}\n`);
  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k: string, d: string) => {
    const i = process.argv.indexOf(k);
    return i > 0 ? process.argv[i + 1]! : d;
  };
  await serve({ dataDir: path.resolve(arg('--data', '.wr-data')), port: Number(arg('--port', '4410')), worker: !process.argv.includes('--no-worker') });
}
