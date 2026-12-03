import { systemPrincipal } from '@wr/core';
import type { Scope } from '@wr/storage';
import type { AppService } from './service.ts';

export interface WorkerOpts {
  workerId: string;
  leaseMs?: number;
  pollMs?: number;
  maxJobs?: number;
  idleExitMs?: number;
  only?: Scope;
  signal?: AbortSignal;
  log?: (m: string) => void;
}

/**
 * Durable worker loop. Reconciles held destinations first (spec §6: reconcile before the local due queue), then claims
 * one job at a time with a heartbeat. Bounded: no busy loop (poll sleep), optional max jobs / idle exit.
 */
export async function runWorker(svc: AppService, o: WorkerOpts): Promise<{ executed: number; stale: number }> {
  const leaseMs = o.leaseMs ?? 30_000;
  const pollMs = o.pollMs ?? 500;
  let executed = 0;
  let stale = 0;
  let idleSince = Date.now();
  try {
    svc.reconcilePending(systemPrincipal('worker-startup'));
  } catch (e) {
    o.log?.(`reconcile at startup failed: ${(e as Error).message}`);
  }
  while (!o.signal?.aborted) {
    if (o.maxJobs !== undefined && executed >= o.maxJobs) break;
    const c = svc.claim(o.workerId, leaseMs, o.only);
    if (!c) {
      if (o.idleExitMs !== undefined && Date.now() - idleSince > o.idleExitMs) break;
      await new Promise((r) => setTimeout(r, pollMs));
      continue;
    }
    idleSince = Date.now();
    const hb = setInterval(() => {
      try {
        svc.heartbeat(c, o.workerId, leaseMs);
      } catch {
        /* DB busy: next beat */
      }
    }, Math.max(200, Math.floor(leaseMs / 3)));
    try {
      const r = await svc.execute(c, o.workerId);
      if (r === 'STALE') stale++;
      o.log?.(`${c.s.ch}/${c.id} -> ${r}`);
    } finally {
      clearInterval(hb);
    }
    executed++;
  }
  return { executed, stale };
}
