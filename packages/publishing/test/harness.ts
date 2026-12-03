// Shared SIMULATED publish harness for the A1-T12 tests (not a test file itself).
import { claimNext, createRun, enqueueJob, newId, recoverExpired, type Clock, type Claimed, type FakeClock } from '@wr/core';
import { scope, type Db, type Scope } from '@wr/storage';
import type { AppService } from '@wr/service';
import { rmDir } from '@wr/testing';
import { SimPlatform, upsertIntent, type Fault } from '../src/index.ts';
import { newService, seedTwoChannels, WS } from '../../../tests/integration/helpers.ts';

export const CH = 'work-rewired';
export const SLOT = 's-20261208';
export const CONTENT = 'c-s-20261208';
/** 2026-12-08 18:00 America/New_York, i.e. the approved slot of the fixture plan (future relative to the FakeClock start). */
export const SLOT_UTC = '2026-12-08T23:00:00.000Z';
export const HASH_V1 = 'a'.repeat(64);
export const HASH_V2 = 'b'.repeat(64);

export interface Harness {
  svc: AppService;
  db: Db;
  clock: FakeClock;
  dataDir: string;
  s: Scope;
  job: { id: string; fence: number; worker: string };
  claimed: Claimed;
  intentId: string;
  sim: (faults?: Partial<Record<'youtube' | 'facebook' | 'tiktok', Fault[]>>, visibilityDelayMs?: number) => SimPlatform;
  cleanup: () => void;
}

/**
 * A real service DB (migrated schema, two channels, a proposed plan), one RUNNING side-effect publish job owned by
 * worker `w1` (so the fenced pre-call ownership check passes), and one LOCAL_QUEUED YouTube intent.
 */
export function publishHarness(): Harness {
  const { svc, clock, dataDir } = newService();
  const owner = svc.ownerPrincipal();
  const { pa } = seedTwoChannels(svc, owner);
  const s = scope(WS, CH);
  const runId = newId('run');
  createRun(svc.db, clock, s, { id: runId, planId: 'plan-dec', planVersion: pa.version, authorizationId: null, slotId: SLOT, scenario: {}, includePublish: true, createdBy: 'owner' });
  enqueueJob(svc.db, clock, s, { id: `${runId}-publish-youtube`, runId, kind: 'publish', destination: 'youtube', sideEffect: true, maxAttempts: 6 });
  const claimed = claimNext(svc.db, clock, { worker: 'w1', leaseMs: 3_600_000, kinds: ['publish'] });
  if (!claimed) throw new Error('harness: publish job was not claimable');
  const intent = upsertIntent(svc.db, clock, s, { contentId: CONTENT, destination: 'youtube', accountId: 'wr-yt', slotId: SLOT }, HASH_V1);
  let closed = false;
  return {
    svc,
    db: svc.db,
    clock,
    dataDir,
    s,
    claimed,
    job: { id: claimed.id, fence: claimed.fence, worker: 'w1' },
    intentId: intent.id,
    sim: (faults = {}, visibilityDelayMs = 0) => new SimPlatform(svc.db, clock, { faults, visibilityDelayMs }),
    cleanup: () => {
      if (!closed) {
        closed = true;
        try {
          svc.close();
        } catch {
          /* already closed by a simulated crash */
        }
      }
      rmDir(dataDir);
    },
  };
}

/** Total number of simulated upload calls that reached the fake platform (durable counter). */
export function simCallCount(db: Db): number {
  return Number(db.get<{ n: number | null }>('SELECT sum(calls) AS n FROM sim_calls')!.n ?? 0);
}
export function remoteObjectCount(db: Db): number {
  return Number(db.get<{ n: number }>('SELECT count(*) AS n FROM sim_remote_objects')!.n);
}
export function intentRowCount(db: Db): number {
  return Number(db.get<{ n: number }>('SELECT count(*) AS n FROM publish_intents')!.n);
}

/**
 * Simulates the dead worker's lease running out (R-08 tests): the lease of a crashed process stays live in the DB until
 * it expires, and only then does recovery hold the side-effect job for reconcile.
 */
export function expireLease(db: Db, clock: Clock, jobId: string): void {
  db.run('UPDATE jobs SET lease_expires_at = ? WHERE id = ?', [new Date(clock.nowMs() - 1).toISOString(), jobId]);
  recoverExpired(db, clock);
}
