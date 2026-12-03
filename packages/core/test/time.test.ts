import { describe, it, expect, afterEach } from 'vitest';
import { AppError } from '@wr/contracts';
import { assertCanStartWork, displayTimes, FakeClock, resolveLocal, slotToUtc, tickDue, validatePlanBody, validPublishAt, wall, type DueSlot, type Principal } from '@wr/core';
import { scope } from '@wr/storage';
import { listIntents } from '@wr/publishing';
import { AppService } from '@wr/service';
import { fixturePlan } from '@wr/planner';
import { rmDir } from '@wr/testing';
import { newService, seedTwoChannels, drain, WS } from '../../../tests/integration/helpers.ts';

const NY = 'America/New_York';
const VN = 'Asia/Ho_Chi_Minh';
const iso = (ms: number) => new Date(ms).toISOString();
const okMs = (t: ReturnType<typeof slotToUtc>) => {
  if (!t.ok) throw new Error(`expected ok, got ${t.reason}`);
  return t.utcMs;
};
function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return e instanceof AppError ? e.code : `non-AppError: ${(e as Error).message}`;
  }
  return 'NO_THROW';
}

describe('A1-T13 schedule: IANA zones, DST, display', () => {
  it('A1-T13-01 DST spring-forward gap (New York 2027-03-14 02:30) is rejected; the neighbours resolve', () => {
    expect(resolveLocal('2027-03-14T02:30', NY)).toEqual({ status: 'NONEXISTENT', candidates: [] });
    expect(slotToUtc('2027-03-14', '02:30', NY)).toEqual({ ok: false, reason: 'NONEXISTENT_LOCAL_TIME' });
    // A policy does not make a nonexistent time valid.
    expect(slotToUtc('2027-03-14', '02:30', NY, 'earlier')).toEqual({ ok: false, reason: 'NONEXISTENT_LOCAL_TIME' });
    expect(iso(okMs(slotToUtc('2027-03-14', '01:59', NY)))).toBe('2027-03-14T06:59:00.000Z'); // EST -5
    expect(iso(okMs(slotToUtc('2027-03-14', '03:00', NY)))).toBe('2027-03-14T07:00:00.000Z'); // EDT -4
    const body = { ...fixturePlan({ timezone: NY, start: '2027-03-14', days: 1, platforms: ['youtube'], pillar: 'p', topicPrefix: 't' }) };
    body.slots[0]!.localTime = '02:30';
    expect(validatePlanBody(body)).toEqual([`slot ${body.slots[0]!.slotId}: NONEXISTENT_LOCAL_TIME`]);
  });

  it('A1-T13-02 fall-back overlap (2026-11-01 01:30) requires an explicit offsetPolicy; earlier/later are different instants', () => {
    const r = resolveLocal('2026-11-01T01:30', NY);
    expect(r.status).toBe('AMBIGUOUS');
    expect(r.candidates.map(iso)).toEqual(['2026-11-01T05:30:00.000Z', '2026-11-01T06:30:00.000Z']);
    expect(slotToUtc('2026-11-01', '01:30', NY)).toEqual({ ok: false, reason: 'AMBIGUOUS_NEEDS_POLICY' });
    const earlier = slotToUtc('2026-11-01', '01:30', NY, 'earlier');
    const later = slotToUtc('2026-11-01', '01:30', NY, 'later');
    expect(earlier).toEqual({ ok: true, utcMs: Date.parse('2026-11-01T05:30:00.000Z'), ambiguous: true, policy: 'earlier' });
    expect(later).toEqual({ ok: true, utcMs: Date.parse('2026-11-01T06:30:00.000Z'), ambiguous: true, policy: 'later' });
    expect(okMs(later) - okMs(earlier)).toBe(3_600_000);
    // Both instants still display as the same local wall time.
    expect(wall(okMs(earlier), NY)).toBe('2026-11-01T01:30');
    expect(wall(okMs(later), NY)).toBe('2026-11-01T01:30');
    // Plan validation: missing policy rejected, explicit policy accepted.
    const body = fixturePlan({ timezone: NY, start: '2026-11-01', days: 1, platforms: ['youtube'], pillar: 'p', topicPrefix: 't', time: '01:30' });
    expect(validatePlanBody(body)).toEqual([`slot ${body.slots[0]!.slotId}: AMBIGUOUS_NEEDS_POLICY`]);
    body.slots[0]!.offsetPolicy = 'later';
    expect(validatePlanBody(body)).toEqual([]);
  });

  it('A1-T13-03 US / VN / UTC conversions; Asia/Ho_Chi_Minh has no DST', () => {
    expect(iso(okMs(slotToUtc('2026-12-08', '18:00', NY)))).toBe('2026-12-08T23:00:00.000Z'); // EST
    expect(iso(okMs(slotToUtc('2026-07-08', '18:00', NY)))).toBe('2026-07-08T22:00:00.000Z'); // EDT
    expect(iso(okMs(slotToUtc('2026-12-08', '19:30', VN)))).toBe('2026-12-08T12:30:00.000Z');
    expect(iso(okMs(slotToUtc('2026-12-08', '18:00', 'UTC')))).toBe('2026-12-08T18:00:00.000Z');
    // VN: the same local time maps to the same UTC clock time in every month (constant +07:00), unlike New York.
    const vnHours = new Set<string>();
    const nyHours = new Set<string>();
    for (let m = 1; m <= 12; m++) {
      const d = `2026-${String(m).padStart(2, '0')}-15`;
      const v = resolveLocal(`${d}T12:00`, VN);
      expect(v.status).toBe('OK');
      vnHours.add(iso(v.candidates[0]!).slice(11, 16));
      nyHours.add(iso(okMs(slotToUtc(d, '12:00', NY))).slice(11, 16));
    }
    expect([...vnHours]).toEqual(['05:00']);
    expect([...nyHours].sort()).toEqual(['16:00', '17:00']);
    // No gap and no overlap for VN on the US transition days.
    expect(resolveLocal('2027-03-14T02:30', VN).status).toBe('OK');
    expect(resolveLocal('2026-11-01T01:30', VN).status).toBe('OK');
  });

  it('A1-T13-04 year boundary: 2026-12-31 23:30 New York is 2027-01-01 04:30 UTC (and 11:30 in VN)', () => {
    const ms = okMs(slotToUtc('2026-12-31', '23:30', NY));
    expect(iso(ms)).toBe('2027-01-01T04:30:00.000Z');
    expect(displayTimes(ms, [NY, VN])).toEqual({ UTC: '2027-01-01 04:30', [NY]: '2026-12-31 23:30', [VN]: '2027-01-01 11:30' });
  });

  it('A1-T13-05 displayTimes renders the UTC instant plus each display zone', () => {
    const ms = Date.parse('2026-12-08T23:00:00.000Z');
    expect(displayTimes(ms, [VN, 'UTC'])).toEqual({ UTC: '2026-12-08 23:00', [VN]: '2026-12-09 06:00' });
    expect(displayTimes(ms, [])).toEqual({ UTC: '2026-12-08 23:00' });
    const summer = Date.parse('2026-07-08T22:00:00.000Z');
    expect(displayTimes(summer, [NY])[NY]).toBe('2026-07-08 18:00');
  });

  it('A1-T13-06 tickDue: past-grace local slots are MISSED (never run), at most maxPerTick run, remote schedules untouched, pause runs none', () => {
    const now = Date.parse('2026-12-10T12:00:00.000Z');
    const slots: DueSlot[] = [
      { id: 'old-1', utcMs: now - 31 * 60_000, mode: 'LOCAL_QUEUED', state: 'LOCAL_QUEUED' },
      { id: 'old-2', utcMs: now - 2 * 86_400_000, mode: 'LOCAL_QUEUED', state: 'LOCAL_QUEUED' },
      { id: 'edge', utcMs: now - 30 * 60_000, mode: 'LOCAL_QUEUED', state: 'LOCAL_QUEUED' },
      { id: 'fresh', utcMs: now - 60_000, mode: 'LOCAL_QUEUED', state: 'LOCAL_QUEUED' },
      { id: 'future', utcMs: now + 60_000, mode: 'LOCAL_QUEUED', state: 'LOCAL_QUEUED' },
      { id: 'remote', utcMs: now + 3_600_000, mode: 'REMOTE_SCHEDULED', state: 'REMOTE_SCHEDULED' },
    ];
    const t = tickDue(slots, now);
    expect(t.missed).toEqual(['old-1', 'old-2']);
    expect(t.run).toEqual(['edge']); // exactly 30 min late is still within grace; maxPerTick = 1 (no flood)
    expect(t.remoteWillGoLive).toEqual(['remote']);
    expect(tickDue(slots, now, { maxPerTick: 5 }).run).toEqual(['edge', 'fresh']);
    const paused = tickDue(slots, now, { paused: true, maxPerTick: 5 });
    expect(paused.run).toEqual([]);
    expect(paused.missed).toEqual(['old-1', 'old-2']);
  });

  it('A1-T13-07 validPublishAt: native publishAt must be >= 15 min in the future', () => {
    const now = Date.parse('2026-12-07T12:00:00.000Z');
    expect(validPublishAt(now + 15 * 60_000, now)).toBe(true);
    expect(validPublishAt(now + 15 * 60_000 - 1, now)).toBe(false);
    expect(validPublishAt(now - 1, now)).toBe(false);
  });
});

// ---------------- service-level schedule behaviour (full SIMULATED pipeline, FakeClock) ----------------
const CH = 'work-rewired';
const SLOT_UTC = '2026-12-08T23:00:00.000Z'; // s-20261208 = 2026-12-08 18:00 America/New_York
const OK_FAULTS = { youtube: ['ok'], facebook: ['ok'], tiktok: ['ok'] } as const;
const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

function approved(startIso = '2026-12-07T12:00:00.000Z') {
  const { svc, clock, dataDir } = newService({ clock: new FakeClock(startIso) });
  let open = svc;
  cleanups.push(() => {
    try {
      open.close();
    } catch {
      /* closed */
    }
    rmDir(dataDir);
  });
  const owner = svc.ownerPrincipal();
  const { pa } = seedTwoChannels(svc, owner);
  svc.approvePlan(owner, WS, CH, 'plan-dec', pa.version);
  return { svc, clock, dataDir, owner, reopen: (s: AppService) => (open = s) };
}
function start(svc: AppService, owner: Principal, faults: Record<string, readonly string[]> = OK_FAULTS) {
  return svc.startRun(owner, WS, CH, { planId: 'plan-dec', scenario: { providers: { claude: ['success'] }, faults: faults as never } });
}
const sA = scope(WS, CH);
const jobStates = (svc: AppService, owner: Principal, runId: string) =>
  Object.fromEntries(svc.listJobs(owner, WS, CH, { runId }).map((j) => [j.id.replace(`${runId}-`, ''), { state: j.state, reason: j.reason }]));
const simCalls = (svc: AppService) => Number(svc.db.get<{ n: number | null }>('SELECT sum(calls) AS n FROM sim_calls')!.n ?? 0);
const objects = (svc: AppService) => Number(svc.db.get<{ n: number }>('SELECT count(*) AS n FROM sim_remote_objects')!.n);

describe('A1-T13 schedule enforcement in the service', () => {
  it('A1-T13-08 job running > 30 min after the slot -> MISSED_SCHEDULE, no catch-up post', async () => {
    const { svc, clock, owner } = approved();
    const run = start(svc, owner);
    clock.set('2026-12-08T23:31:00.000Z'); // 31 min after the slot
    await drain(svc, clock);
    const st = jobStates(svc, owner, run.runId);
    for (const p of ['youtube', 'facebook', 'tiktok']) {
      expect(st[`publish-${p}`]!.state).toBe('BLOCKED');
      expect(st[`publish-${p}`]!.reason).toMatch(/^MISSED_SCHEDULE/);
    }
    expect(st.analytics!.state).toBe('QUEUED'); // never ran: its dependencies did not succeed
    const intents = listIntents(svc.db, sA);
    expect(intents.map((i) => i.state).sort()).toEqual(['MISSED_SCHEDULE', 'MISSED_SCHEDULE', 'MISSED_SCHEDULE']);
    expect(intents.every((i) => i.marker === null && i.remoteId === null)).toBe(true);
    expect(simCalls(svc)).toBe(0);
    expect(objects(svc)).toBe(0);
  }, 60_000);

  it('A1-T13-09 job running within the 30 min grace proceeds (slot already past -> immediate SIMULATED publish, not a schedule)', async () => {
    const { svc, clock, owner } = approved();
    const run = start(svc, owner);
    clock.set('2026-12-08T23:20:00.000Z');
    await drain(svc, clock);
    const st = jobStates(svc, owner, run.runId);
    expect(st['publish-youtube']!.state).toBe('SUCCEEDED');
    expect(st['publish-facebook']!.state).toBe('SUCCEEDED');
    const intents = Object.fromEntries(listIntents(svc.db, sA).map((i) => [i.destination, i]));
    expect(intents.youtube!.state).toBe('PUBLISHED');
    expect(intents.youtube!.remoteScheduledFor).toBeNull();
    expect(intents.facebook!.state).toBe('PUBLISHED');
    expect(intents.tiktok!.state).toBe('MANUAL_REQUIRED');
    expect(simCalls(svc)).toBe(2);
    expect(objects(svc)).toBe(2);
  }, 60_000);

  it('A1-T13-10 REMOTE_SCHEDULED only after fixture readback; a wrong readback schedule is held instead', async () => {
    const { svc, clock, owner } = approved();
    const run = start(svc, owner, { youtube: ['wrong-schedule'], facebook: ['ok'], tiktok: ['ok'] });
    await drain(svc, clock);
    const st = jobStates(svc, owner, run.runId);
    expect(st['publish-facebook']!.state).toBe('SUCCEEDED');
    expect(st['publish-youtube']!.state).toBe('RECONCILE_REQUIRED');
    expect(st['publish-youtube']!.reason).toBe('SCHEDULE_MISMATCH');
    const intents = Object.fromEntries(listIntents(svc.db, sA).map((i) => [i.destination, i]));
    const fb = intents.facebook!;
    expect(fb.state).toBe('REMOTE_SCHEDULED');
    expect(fb.remoteScheduledFor).toBe(SLOT_UTC);
    const remote = svc.db.get<{ scheduled_for: string; status: string }>('SELECT scheduled_for, status FROM sim_remote_objects WHERE remote_id = ?', [fb.remoteId!])!;
    expect(remote).toEqual({ scheduled_for: SLOT_UTC, status: 'SCHEDULED' });
    expect(svc.db.get<{ kind: string }>('SELECT kind FROM receipts WHERE intent_id = ?', [fb.id])!.kind).toBe('PUBLISH_VERIFIED');
    expect(intents.youtube!.state).toBe('RECONCILE_REQUIRED');
    expect(svc.remoteSchedules(WS).map((r) => r.destination)).toEqual(['facebook']);
  }, 60_000);

  it('A1-T13-11 global pause and emergency stop block claims (and new runs); resume restores claiming', async () => {
    const { svc, owner } = approved();
    const run = start(svc, owner);
    expect(svc.listJobs(owner, WS, CH, { runId: run.runId, state: 'QUEUED' }).length).toBe(9);
    // Non-owner / forged owner cannot flip the switches.
    expect(codeOf(() => svc.setPaused({ kind: 'owner', id: 'owner' } as Principal, true))).toBe('FORBIDDEN');
    expect(codeOf(() => svc.emergencyStop({ kind: 'owner', id: 'owner' } as Principal, true))).toBe('FORBIDDEN');

    svc.setPaused(owner, true);
    expect(svc.claim('w', 60_000)).toBeNull();
    expect(codeOf(() => assertCanStartWork(svc.db, { sideEffect: false }))).toBe('PAUSED');
    expect(codeOf(() => start(svc, owner))).toBe('PAUSED');
    svc.setPaused(owner, false);

    svc.emergencyStop(owner, true, 'test stop');
    expect(svc.claim('w', 60_000)).toBeNull();
    expect(codeOf(() => assertCanStartWork(svc.db, { sideEffect: false }))).toBe('EMERGENCY_STOP');
    expect(codeOf(() => start(svc, owner))).toBe('EMERGENCY_STOP');
    expect(svc.listJobs(owner, WS, CH, { runId: run.runId, state: 'RUNNING' }).length).toBe(0);
    svc.emergencyStop(owner, false);

    const c = svc.claim('w', 60_000);
    expect(c).not.toBeNull();
    expect(c!.id).toBe(`${run.runId}-research`);
  });

  it('A1-T13-12 restart after being offline past the slot does not flood catch-up posts', async () => {
    const { svc, clock, dataDir, owner, reopen } = approved();
    const runs = [start(svc, owner), svc.startRun(owner, WS, CH, { planId: 'plan-dec', slotId: 's-20261209', scenario: { providers: { claude: ['success'] }, faults: OK_FAULTS as never } })];
    await drain(svc, clock, { maxSteps: 2 }); // some work done, then the host goes down
    svc.close();
    clock.set('2026-12-10T12:00:00.000Z'); // both slots (12-08 23:00Z, 12-09 23:00Z) are > 30 min in the past
    const svc2 = new AppService({ dataDir, clock, withOwnerAuthority: true });
    reopen(svc2);
    const owner2 = svc2.ownerPrincipal();
    svc2.reconcilePending(owner2);
    await drain(svc2, clock);
    for (const r of runs) {
      const st = jobStates(svc2, owner2, r.runId);
      expect(st['publish-youtube']!.reason).toMatch(/^MISSED_SCHEDULE/);
      expect(st['publish-facebook']!.reason).toMatch(/^MISSED_SCHEDULE/);
    }
    expect(listIntents(svc2.db, sA).filter((i) => i.state === 'MISSED_SCHEDULE').length).toBe(6);
    expect(simCalls(svc2)).toBe(0);
    expect(objects(svc2)).toBe(0);
  }, 90_000);

  it('A1-T13-13 emergencyStop(owner, true) lists the existing remote (SIMULATED) schedules that can still go live', async () => {
    const { svc, clock, owner } = approved();
    start(svc, owner);
    await drain(svc, clock);
    const scheduled = listIntents(svc.db, sA).filter((i) => i.state === 'REMOTE_SCHEDULED');
    expect(scheduled.map((i) => i.destination).sort()).toEqual(['facebook', 'youtube']);
    const r = svc.emergencyStop(owner, true, 'kill switch drill');
    expect(r.host.emergencyStop).toBe(true);
    expect(r.host.emergencyReason).toBe('kill switch drill');
    expect(r.remoteSchedulesStillLive.map((x) => x.id).sort()).toEqual(scheduled.map((i) => i.id).sort());
    for (const x of r.remoteSchedulesStillLive) {
      expect(x.simulated).toBe(true);
      expect(x.channel_id).toBe(CH);
      expect(x.remote_scheduled_for).toBe(SLOT_UTC);
      expect(x.remote_id).toBe(scheduled.find((i) => i.id === x.id)!.remoteId);
    }
    expect(r.note).toMatch(/SIMULATED/);
    expect(svc.claim('w', 60_000)).toBeNull();
  }, 60_000);
});
