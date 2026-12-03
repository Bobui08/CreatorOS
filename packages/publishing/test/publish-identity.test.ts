import { describe, it, expect, afterEach } from 'vitest';
import { AppError } from '@wr/contracts';
import { agentPrincipal, claimNext, mcpPrincipal, OwnerAuthority, type Principal } from '@wr/core';
import { AppService, executeJob } from '@wr/service';
import { rmDir } from '@wr/testing';
import { scope } from '@wr/storage';
import { executePublish, getIntent, listIntents, reconcileIntent, regateIntent, SimPlatform, upsertIntent } from '../src/index.ts';
import { expireLease, publishHarness, simCallCount, remoteObjectCount, intentRowCount, CH, SLOT, CONTENT, SLOT_UTC, HASH_V1, HASH_V2, type Harness } from './harness.ts';
import { newService, seedTwoChannels, drain, WS } from '../../../tests/integration/helpers.ts';

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});
function h(): Harness {
  const x = publishHarness();
  cleanups.push(x.cleanup);
  return x;
}
function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return e instanceof AppError ? e.code : `non-AppError: ${(e as Error).message}`;
  }
  return 'NO_THROW';
}
const forgedOwner = { kind: 'owner', id: 'owner' } as Principal;
const KEY = { contentId: CONTENT, destination: 'youtube' as const, accountId: 'wr-yt', slotId: SLOT };

describe('A1-T12 publish identity, idempotency guard and reconcile (SIMULATED platform)', () => {
  it('A1-T12-01 same logical key + exact same version returns the existing intent (no new row)', () => {
    const x = h();
    expect(intentRowCount(x.db)).toBe(1);
    const again = upsertIntent(x.db, x.clock, x.s, KEY, HASH_V1);
    expect(again.id).toBe(x.intentId);
    expect(again.versionRev).toBe(1);
    expect(again.state).toBe('LOCAL_QUEUED');
    expect(intentRowCount(x.db)).toBe(1);
    // A different slot is a different logical identity -> a new row (proves the guard is keyed, not global).
    const other = upsertIntent(x.db, x.clock, x.s, { ...KEY, slotId: 's-20261209' }, HASH_V1);
    expect(other.id).not.toBe(x.intentId);
    expect(intentRowCount(x.db)).toBe(2);
  });

  it('A1-T12-02 same key + different version -> VERSION_MISMATCH; the stored version is untouched', () => {
    const x = h();
    let err: unknown;
    try {
      upsertIntent(x.db, x.clock, x.s, KEY, HASH_V2);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('VERSION_MISMATCH');
    expect((err as AppError).state).toBe('LOCAL_QUEUED');
    const cur = getIntent(x.db, x.s, x.intentId);
    expect(cur.versionHash).toBe(HASH_V1);
    expect(cur.versionRev).toBe(1);
    expect(intentRowCount(x.db)).toBe(1);
  });

  it('A1-T12-03 continuing with a new version requires an explicit owner re-gate; non-owners and forged owners are rejected', () => {
    const x = h();
    const owner = x.svc.ownerPrincipal();
    for (const p of [agentPrincipal(), mcpPrincipal(), forgedOwner]) {
      expect(codeOf(() => regateIntent(x.db, x.clock, p, x.s, x.intentId, HASH_V2))).toBe('FORBIDDEN');
      expect(codeOf(() => x.svc.regate(p, WS, CH, x.intentId, HASH_V2))).toBe('FORBIDDEN');
    }
    expect(getIntent(x.db, x.s, x.intentId).versionHash).toBe(HASH_V1);
    // A direct SQL version change without the re-gate rule (rev + 1) is refused by the DB trigger.
    expect(() => x.db.run('UPDATE publish_intents SET version_hash = ? WHERE id = ?', [HASH_V2, x.intentId])).toThrow(/explicit re-gate/);

    const r = x.svc.regate(owner, WS, CH, x.intentId, HASH_V2);
    expect(r).toMatchObject({ id: x.intentId, versionHash: HASH_V2, versionRev: 2, state: 'LOCAL_QUEUED', reason: 're-gated by owner' });
    // After the re-gate the new version is the identity's version; the old one is now the mismatch.
    expect(upsertIntent(x.db, x.clock, x.s, KEY, HASH_V2).id).toBe(x.intentId);
    expect(codeOf(() => upsertIntent(x.db, x.clock, x.s, KEY, HASH_V1))).toBe('VERSION_MISMATCH');
    expect(x.svc.auditLog(owner).some((a) => (a as { action: string }).action === 'publish.regate')).toBe(true);
    // An OwnerAuthority from a different key still mints a genuine owner principal (WeakSet membership), unlike the forged object.
    expect(codeOf(() => regateIntent(x.db, x.clock, OwnerAuthority.forTest('other').mintOwner(), x.s, x.intentId, 'c'.repeat(64)))).toBe('NO_THROW');
  });

  it('A1-T12-04 re-gate is refused once a remote effect exists', () => {
    const x = h();
    const out = executePublish(x.db, x.clock, x.sim(), x.s, x.intentId, x.job, SLOT_UTC);
    expect(out.kind).toBe('VERIFIED');
    expect(codeOf(() => regateIntent(x.db, x.clock, x.svc.ownerPrincipal(), x.s, x.intentId, HASH_V2))).toBe('CONFLICT');
    expect(getIntent(x.db, x.s, x.intentId).versionHash).toBe(HASH_V1);
  });

  it('A1-T12-05 the SimPlatform is NOT idempotent: two blind create calls for one marker make two remote objects', () => {
    const x = h();
    const sim = x.sim();
    const a = sim.upload('youtube', x.s, 'wr-yt', 'wr-blind-marker', SLOT_UTC);
    const b = sim.upload('youtube', x.s, 'wr-yt', 'wr-blind-marker', SLOT_UTC);
    expect(a.remoteId).not.toBe(b.remoteId);
    expect(sim.countObjects('youtube', 'wr-blind-marker')).toBe(2);
    expect(sim.searchByMarker('youtube', x.s, 'wr-yt', 'wr-blind-marker').map((o) => o.remoteId).sort()).toEqual([a.remoteId, b.remoteId].sort());
    expect(x.db.get<{ calls: number }>('SELECT calls FROM sim_calls WHERE platform = ? AND marker = ?', ['youtube', 'wr-blind-marker'])!.calls).toBe(2);
  });

  it('A1-T12-19 pre-call fence: a worker holding a stale fence cannot start an upload; no call, intent untouched (A1-T22 gap)', () => {
    const x = h();
    const sim = x.sim();
    const stale = { ...x.job, fence: x.job.fence - 1 };
    expect(codeOf(() => executePublish(x.db, x.clock, sim, x.s, x.intentId, stale, SLOT_UTC))).toBe('STALE_FENCE');
    expect(simCallCount(x.db)).toBe(0);
    expect(remoteObjectCount(x.db)).toBe(0);
    expect(getIntent(x.db, x.s, x.intentId)).toMatchObject({ state: 'LOCAL_QUEUED', marker: null });
  });

  it('A1-T12-20 pre-call emergency stop: a stop raised after the job was claimed prevents the upload call (A1-T22 gap)', () => {
    const x = h();
    const sim = x.sim();
    x.svc.emergencyStop(x.svc.ownerPrincipal(), true, 'stop between claim and call');
    expect(codeOf(() => executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC))).toBe('non-AppError: EMERGENCY_STOP');
    expect(simCallCount(x.db)).toBe(0);
    expect(remoteObjectCount(x.db)).toBe(0);
    expect(getIntent(x.db, x.s, x.intentId)).toMatchObject({ state: 'LOCAL_QUEUED', marker: null });
  });

  it('A1-T12-06 ambiguous outcome is held as RECONCILE_REQUIRED; a second execute makes no second call', () => {
    const x = h();
    const sim = x.sim({ youtube: ['ambiguous-after-create', 'ok'] });
    const out = executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC);
    expect(out).toEqual({ kind: 'RECONCILE_REQUIRED', reason: 'AMBIGUOUS_TIMEOUT_AFTER_SEND' });
    const i = getIntent(x.db, x.s, x.intentId);
    expect(i.state).toBe('RECONCILE_REQUIRED');
    expect(i.marker).toBe(`wr-${x.intentId}-r1`);
    expect(i.remoteId).toBeNull();
    expect(sim.countObjects('youtube', i.marker!)).toBe(1); // the object really exists remotely
    expect(simCallCount(x.db)).toBe(1);
    // The guard: a retry of the job does not re-send (the next fault would have been 'ok' -> a duplicate).
    const again = executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC);
    expect(again.kind).toBe('RECONCILE_REQUIRED');
    expect(simCallCount(x.db)).toBe(1);
    expect(sim.countObjects('youtube', i.marker!)).toBe(1);
  });

  it('A1-T12-07 reconcile with exactly one marker match adopts it (REMOTE_SCHEDULED) without a second create', () => {
    const x = h();
    const sim = x.sim({ youtube: ['ambiguous-after-create'] });
    executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC);
    const marker = getIntent(x.db, x.s, x.intentId).marker!;
    const [only] = sim.searchByMarker('youtube', x.s, 'wr-yt', marker);
    const r = reconcileIntent(x.db, x.clock, sim, x.s, x.intentId, SLOT_UTC);
    expect(r).toEqual({ kind: 'VERIFIED', state: 'REMOTE_SCHEDULED', remoteId: only!.remoteId, replayed: false });
    const i = getIntent(x.db, x.s, x.intentId);
    expect(i).toMatchObject({ state: 'REMOTE_SCHEDULED', remoteId: only!.remoteId, remoteScheduledFor: SLOT_UTC });
    expect(simCallCount(x.db)).toBe(1);
    expect(remoteObjectCount(x.db)).toBe(1);
    expect(x.db.get<{ kind: string }>('SELECT kind FROM receipts WHERE intent_id = ?', [x.intentId])!.kind).toBe('RECONCILED');
    // Reconciling again is a no-op on a verified destination.
    expect(reconcileIntent(x.db, x.clock, sim, x.s, x.intentId, SLOT_UTC).kind).toBe('ALREADY_VERIFIED');
  });

  it('A1-T12-08 reconcile with more than one marker match -> BLOCKED duplicate; nothing deleted', () => {
    const x = h();
    const sim = x.sim({ youtube: ['ambiguous-after-create', 'ok'] });
    executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC);
    const marker = getIntent(x.db, x.s, x.intentId).marker!;
    // What an unguarded blind retry would have done:
    sim.upload('youtube', x.s, 'wr-yt', marker, SLOT_UTC);
    expect(sim.countObjects('youtube', marker)).toBe(2);
    const r = reconcileIntent(x.db, x.clock, sim, x.s, x.intentId, SLOT_UTC);
    expect(r).toEqual({ kind: 'BLOCKED', reason: 'DUPLICATE_REMOTE_OBJECTS' });
    const i = getIntent(x.db, x.s, x.intentId);
    expect(i.state).toBe('BLOCKED');
    expect(i.reason).toMatch(/^DUPLICATE_REMOTE_OBJECTS \(2\)/);
    expect(i.remoteId).toBeNull();
    expect(sim.countObjects('youtube', marker)).toBe(2);
  });

  it('A1-T12-09 reconcile with zero visible matches is HELD until the visibility window passes, then a safe retry', () => {
    const x = h();
    const delay = 120_000;
    const sim = x.sim({ youtube: ['ok'] }, delay);
    // Crash after the intent is persisted, before the call: UPLOAD_STARTED + marker, nothing remote.
    expect(() => executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC, { afterIntent: () => { throw new Error('CRASH_AFTER_INTENT'); } })).toThrow('CRASH_AFTER_INTENT');
    expect(getIntent(x.db, x.s, x.intentId).state).toBe('UPLOAD_STARTED');
    expect(simCallCount(x.db)).toBe(0);
    const window = delay + 60_000;
    expect(reconcileIntent(x.db, x.clock, sim, x.s, x.intentId, SLOT_UTC).kind).toBe('HELD');
    x.clock.advance(window - 1);
    const held = reconcileIntent(x.db, x.clock, sim, x.s, x.intentId, SLOT_UTC);
    expect(held.kind).toBe('HELD');
    expect(getIntent(x.db, x.s, x.intentId).state).toBe('RECONCILE_REQUIRED');
    x.clock.advance(1);
    expect(reconcileIntent(x.db, x.clock, sim, x.s, x.intentId, SLOT_UTC)).toEqual({ kind: 'SAFE_TO_RETRY', reason: 'NO_REMOTE_OBJECT_AFTER_WINDOW' });
    expect(getIntent(x.db, x.s, x.intentId).state).toBe('LOCAL_QUEUED');
    expect(simCallCount(x.db)).toBe(0); // reconcile never uploads
    const out = executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC);
    expect(out.kind).toBe('VERIFIED');
    expect(sim.countObjects('youtube', `wr-${x.intentId}-r1`)).toBe(1);
  });

  it('A1-T12-10 an existing but not-yet-visible object keeps the intent HELD (no duplicate), then is adopted once visible', () => {
    const x = h();
    const delay = 120_000;
    const sim = x.sim({ youtube: ['ambiguous-after-create'] }, delay);
    executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC);
    expect(reconcileIntent(x.db, x.clock, sim, x.s, x.intentId, SLOT_UTC).kind).toBe('HELD');
    x.clock.advance(delay);
    const r = reconcileIntent(x.db, x.clock, sim, x.s, x.intentId, SLOT_UTC);
    expect(r).toMatchObject({ kind: 'VERIFIED', state: 'REMOTE_SCHEDULED' });
    expect(remoteObjectCount(x.db)).toBe(1);
    expect(simCallCount(x.db)).toBe(1);
  });

  it('A1-T12-11 schedule mismatch on readback (wrong-schedule) is held, never verified', () => {
    const x = h();
    const sim = x.sim({ youtube: ['wrong-schedule'] });
    const out = executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC);
    expect(out).toEqual({ kind: 'RECONCILE_REQUIRED', reason: 'SCHEDULE_MISMATCH' });
    const i = getIntent(x.db, x.s, x.intentId);
    expect(i.state).toBe('RECONCILE_REQUIRED');
    expect(i.remoteId).not.toBeNull();
    expect(sim.getById('youtube', i.remoteId!)!.scheduledFor).toBe('2026-12-09T00:00:00.000Z');
    expect(x.db.get('SELECT 1 AS x FROM receipts WHERE intent_id = ?', [x.intentId])).toBeUndefined();
    // Reconcile does not paper over it either: still not verified -> BLOCKED for the owner.
    const r = reconcileIntent(x.db, x.clock, sim, x.s, x.intentId, SLOT_UTC);
    expect(r).toEqual({ kind: 'BLOCKED', reason: 'SCHEDULE_MISMATCH' });
    expect(getIntent(x.db, x.s, x.intentId).state).toBe('BLOCKED');
    expect(simCallCount(x.db)).toBe(1);
  });

  it('A1-T12-12 a verified destination is never replayed: executePublish again makes 0 calls', () => {
    const x = h();
    const sim = x.sim({ youtube: ['ok'] });
    const first = executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC);
    expect(first).toMatchObject({ kind: 'VERIFIED', state: 'REMOTE_SCHEDULED', replayed: false });
    expect(x.db.get<{ kind: string }>('SELECT kind FROM receipts WHERE intent_id = ?', [x.intentId])!.kind).toBe('PUBLISH_VERIFIED');
    const calls = simCallCount(x.db);
    expect(calls).toBe(1);
    for (let k = 0; k < 3; k++) {
      const again = executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC);
      expect(again).toEqual({ kind: 'ALREADY_VERIFIED', state: 'REMOTE_SCHEDULED', remoteId: (first as { remoteId: string }).remoteId });
    }
    expect(simCallCount(x.db)).toBe(calls);
    expect(remoteObjectCount(x.db)).toBe(1);
  });

  it('A1-T12-13 crash after intent persist (afterIntent) leaves UPLOAD_STARTED + marker; recovered by reconcile after restart, never by blind re-send', () => {
    const x = h();
    const sim = x.sim({ youtube: ['ok'] });
    expect(() =>
      executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC, {
        afterIntent: () => {
          x.svc.close(); // simulate the process dying: nothing after this point can be written
          throw new Error('CRASH_AFTER_INTENT');
        },
      }),
    ).toThrow('CRASH_AFTER_INTENT');
    const svc2 = new AppService({ dataDir: x.dataDir, clock: x.clock, withOwnerAuthority: true });
    cleanups.push(() => svc2.close());
    const i = getIntent(svc2.db, x.s, x.intentId);
    expect(i.state).toBe('UPLOAD_STARTED');
    expect(i.marker).toBe(`wr-${x.intentId}-r1`);
    expect(i.remoteScheduledFor).toBe(SLOT_UTC);
    expect(simCallCount(svc2.db)).toBe(0);
    // Restarted worker retrying the publish: refused (possible remote effect) and no call is made.
    const sim2 = new SimPlatform(svc2.db, x.clock, { faults: { youtube: ['ok'] } });
    expect(executePublish(svc2.db, x.clock, sim2, x.s, x.intentId, x.job, SLOT_UTC).kind).toBe('RECONCILE_REQUIRED');
    expect(simCallCount(svc2.db)).toBe(0);
    const owner = svc2.ownerPrincipal();
    // R-08: the crashed worker's lease is still live in the DB, so reconcile is held until it expires.
    expect(svc2.reconcile(owner, WS, CH, x.intentId).outcome).toMatchObject({ kind: 'HELD', reason: expect.stringMatching(/^LIVE_LEASE/) });
    expireLease(svc2.db, x.clock, x.job.id);
    expect(svc2.jobDetail(owner, WS, CH, x.job.id).job.state).toBe('RECONCILE_REQUIRED');
    expect(svc2.reconcile(owner, WS, CH, x.intentId).outcome.kind).toBe('HELD');
    x.clock.advance(60_000);
    expect(svc2.reconcile(owner, WS, CH, x.intentId).outcome.kind).toBe('SAFE_TO_RETRY');
    expect(simCallCount(svc2.db)).toBe(0);
    const c2 = claimNext(svc2.db, x.clock, { worker: 'w2', leaseMs: 3_600_000, kinds: ['publish'] })!;
    expect(c2.id).toBe(x.job.id);
    expect(executePublish(svc2.db, x.clock, sim2, x.s, x.intentId, { id: c2.id, fence: c2.fence, worker: 'w2' }, SLOT_UTC).kind).toBe('VERIFIED');
    expect(sim2.countObjects('youtube', i.marker!)).toBe(1);
  });

  it('A1-T12-14 crash after the call, before the remote id is stored (afterCall) -> recovered by marker reconcile with exactly one object', () => {
    const x = h();
    const sim = x.sim({ youtube: ['ok'] });
    expect(() =>
      executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC, {
        afterCall: () => {
          x.svc.close();
          throw new Error('CRASH_AFTER_CALL');
        },
      }),
    ).toThrow(); // the catch block cannot record anything: the DB is gone (process died)
    const svc2 = new AppService({ dataDir: x.dataDir, clock: x.clock, withOwnerAuthority: true });
    cleanups.push(() => svc2.close());
    const i = getIntent(svc2.db, x.s, x.intentId);
    expect(i.state).toBe('UPLOAD_STARTED');
    expect(i.remoteId).toBeNull();
    expect(i.marker).toBe(`wr-${x.intentId}-r1`);
    expect(simCallCount(svc2.db)).toBe(1);
    expect(remoteObjectCount(svc2.db)).toBe(1);
    const sim2 = new SimPlatform(svc2.db, x.clock, { faults: { youtube: ['ok'] } });
    expect(executePublish(svc2.db, x.clock, sim2, x.s, x.intentId, x.job, SLOT_UTC).kind).toBe('RECONCILE_REQUIRED');
    expect(simCallCount(svc2.db)).toBe(1);
    expect(svc2.reconcile(svc2.ownerPrincipal(), WS, CH, x.intentId).outcome.kind).toBe('HELD'); // R-08: live lease
    expireLease(svc2.db, x.clock, x.job.id);
    const r = svc2.reconcile(svc2.ownerPrincipal(), WS, CH, x.intentId);
    expect(r.outcome).toMatchObject({ kind: 'VERIFIED', state: 'REMOTE_SCHEDULED' });
    expect(r.intent.remoteId).toBe(sim2.searchByMarker('youtube', x.s, 'wr-yt', i.marker!)[0]!.remoteId);
    expect(remoteObjectCount(svc2.db)).toBe(1);
    expect(simCallCount(svc2.db)).toBe(1);
  });

  it('A1-T12-15 an in-process afterCall exception (no crash) is classified UNKNOWN_CALL_FAILURE -> RECONCILE_REQUIRED, not retried', () => {
    const x = h();
    const sim = x.sim({ youtube: ['ok'] });
    const out = executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC, { afterCall: () => { throw new Error('boom'); } });
    expect(out).toEqual({ kind: 'RECONCILE_REQUIRED', reason: 'UNKNOWN_CALL_FAILURE' });
    expect(getIntent(x.db, x.s, x.intentId)).toMatchObject({ state: 'RECONCILE_REQUIRED', remoteId: null, marker: `wr-${x.intentId}-r1` });
    expect(remoteObjectCount(x.db)).toBe(1);
  });

  it('A1-T12-16 service: re-running the publish job after success makes 0 additional SimPlatform calls', async () => {
    const { svc, clock, dataDir } = newService();
    cleanups.push(() => {
      svc.close();
      rmDir(dataDir);
    });
    const owner = svc.ownerPrincipal();
    const { pa } = seedTwoChannels(svc, owner);
    svc.approvePlan(owner, WS, CH, 'plan-dec', pa.version);
    const run = svc.startRun(owner, WS, CH, { planId: 'plan-dec', scenario: { providers: { claude: ['success'] }, faults: { youtube: ['ok'], facebook: ['ok'], tiktok: ['ok'] } } });
    const claims: Array<Awaited<ReturnType<typeof svc.claim>>> = [];
    // Drain manually so the Claimed objects of the publish jobs can be re-executed afterwards.
    for (let n = 0; n < 50; n++) {
      const c = svc.claim('w-test', 60_000);
      if (!c) break;
      claims.push(c);
      await svc.execute(c, 'w-test');
    }
    const st = Object.fromEntries(svc.listJobs(owner, WS, CH, { runId: run.runId }).map((j) => [j.id.replace(`${run.runId}-`, ''), j.state]));
    expect(st).toMatchObject({ 'publish-youtube': 'SUCCEEDED', 'publish-facebook': 'SUCCEEDED', 'publish-tiktok': 'SUCCEEDED', analytics: 'SUCCEEDED' });
    const intents = Object.fromEntries(listIntents(svc.db, scope(WS, CH)).map((i) => [i.destination, i.state]));
    expect(intents).toEqual({ youtube: 'REMOTE_SCHEDULED', facebook: 'REMOTE_SCHEDULED', tiktok: 'MANUAL_REQUIRED' });
    const callsBefore = simCallCount(svc.db);
    expect(callsBefore).toBe(2);
    const objsBefore = remoteObjectCount(svc.db);
    for (const c of claims.filter((c) => c!.kind === 'publish')) {
      const out = await executeJob({ db: svc.db, clock, store: svc.store, authority: null }, c!, 'w-test');
      expect(out.to).toBe('SUCCEEDED');
      expect(out.reason).toMatch(/never replayed/);
    }
    expect(simCallCount(svc.db)).toBe(callsBefore);
    expect(remoteObjectCount(svc.db)).toBe(objsBefore);
    // Draining again finds nothing to do and calls nothing.
    await drain(svc, clock);
    expect(simCallCount(svc.db)).toBe(callsBefore);
  }, 60_000);
});

