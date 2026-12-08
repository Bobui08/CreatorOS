import { systemPrincipal } from '@wr/core';
import type { Scope } from '@wr/storage';
import type { AppService } from './service.ts';

export interface WorkerOpts {
  workerId: string;
  leaseMs?: number;
  pollMs?: number;
  maxJobs?: number;
  idleExitMs?: number;
  /** Interval of the periodic reconcile pass (R-09). Default 60 s. */
  reconcileEveryMs?: number;
  /** A7 S6: interval of the Analytics retention/revocation maintenance pass (also run at startup). Default 6 h. */
  analyticsMaintenanceEveryMs?: number;
  only?: Scope;
  signal?: AbortSignal;
  log?: (m: string) => void;
  /** R1 CR-A4-10: injectable monotonic clock and idle sleep (default Date.now / setTimeout) for deterministic tests. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Durable worker loop. Reconciles held destinations first (spec §6: reconcile before the local due queue), then claims
 * one job at a time with a heartbeat. Bounded: no busy loop (poll sleep), optional max jobs / idle exit.
 */
export async function runWorker(svc: AppService, o: WorkerOpts): Promise<{ executed: number; stale: number }> {
  const leaseMs = o.leaseMs ?? 30_000;
  const pollMs = o.pollMs ?? 500;
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let executed = 0;
  let stale = 0;
  let idleSince = now();
  try {
    svc.reconcilePending(systemPrincipal('worker-startup'));
  } catch (e) {
    o.log?.(`reconcile at startup failed: ${(e as Error).message}`);
  }
  // R1 CR-A4-05: before any retry, resolve a render orphaned by a dead worker (verified pid + start time only).
  if (svc.production.engineConfigured) {
    try {
      const r = svc.production.reconcileOrphanRenders();
      if (r.action !== 'NONE') o.log?.(`render ownership at startup: ${r.action} ${r.detail}`);
    } catch (e) {
      o.log?.(`render ownership reconcile failed: ${(e as Error).message}`);
    }
  }
  // A7 S6 (CR-A7-06): Analytics retention/revocation is enforced at startup and on a bounded cadence, not only on reads
  const maintain = (who: string) => {
    try {
      const r = svc.maintainAllYoutubeAnalytics(systemPrincipal(who));
      const purged = r.reduce((a, x) => a + x.purged, 0);
      const problems = r.flatMap((x) => x.problems.map((m) => `${x.ws}/${x.ch}: ${m}`));
      if (purged || problems.length) o.log?.(`analytics maintenance: purged ${purged}${problems.length ? `; problems: ${problems.slice(0, 3).join(' | ')}` : ''}`);
    } catch (e) {
      o.log?.(`analytics maintenance failed: ${(e as Error).message}`);
    }
  };
  maintain('worker-startup');
  const maintainEveryMs = o.analyticsMaintenanceEveryMs ?? 6 * 3_600_000;
  let lastMaintain = now();
  // R-09: held destinations are re-checked periodically, not only at startup (e.g. a HELD readback window that passes
  // while this worker is running, or a lease that expired on another worker).
  const reconcileEveryMs = o.reconcileEveryMs ?? 60_000;
  let lastReconcile = now();
  while (!o.signal?.aborted) {
    if (o.maxJobs !== undefined && executed >= o.maxJobs) break;
    if (now() - lastReconcile >= reconcileEveryMs) {
      lastReconcile = now();
      try {
        svc.reconcilePending(systemPrincipal('worker-periodic'));
      } catch (e) {
        o.log?.(`periodic reconcile failed: ${(e as Error).message}`);
      }
    }
    if (now() - lastMaintain >= maintainEveryMs) {
      lastMaintain = now();
      maintain('worker-periodic');
    }
    const c = svc.claim(o.workerId, leaseMs, o.only);
    if (!c) {
      // A4: production stage jobs (own claim on the shared queue, only when this process has a production engine).
      const pc = svc.production.engineConfigured ? svc.production.claim(o.workerId, leaseMs, o.only) : null;
      if (pc) {
        idleSince = now();
        const phb = setInterval(() => {
          try {
            svc.production.heartbeat(pc, o.workerId, leaseMs);
          } catch {
            /* DB busy: next beat */
          }
        }, Math.max(200, Math.floor(leaseMs / 3)));
        try {
          const r = await svc.production.execute(pc, o.workerId);
          if (r === 'STALE') stale++;
          o.log?.(`production ${pc.s.ch}/${pc.id} -> ${r}`);
        } finally {
          clearInterval(phb);
        }
        executed++;
        continue;
      }
      // A2: research jobs (own queue, no external side effects except allowlisted public reads) when no A1 job is due.
      const rc = svc.research.claim(o.workerId, leaseMs, o.only);
      if (rc) {
        idleSince = now();
        const rhb = setInterval(() => {
          try {
            svc.research.heartbeat(rc, o.workerId, leaseMs);
          } catch {
            /* DB busy: next beat */
          }
        }, Math.max(200, Math.floor(leaseMs / 3)));
        try {
          const r = await svc.research.execute(rc, o.workerId);
          if (r === 'STALE') stale++;
          o.log?.(`research ${rc.s.ch}/${rc.id} ${rc.kind} -> ${r}`);
        } finally {
          clearInterval(rhb);
        }
        executed++;
        continue;
      }
      if (o.idleExitMs !== undefined && now() - idleSince > o.idleExitMs) break;
      await sleep(pollMs);
      continue;
    }
    idleSince = now();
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
