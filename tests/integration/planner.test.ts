/**
 * WR-01.A3 planner: immutable research snapshots, deterministic 30-day plans, approval/readiness gates, bounded strategy
 * advice. FIXTURE data only, no network, no model. IDs map to the A3 acceptance list (docs/wr-01/a3/TRACEABILITY.md).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { canonicalJson, sha256Hex, type A3ResearchExport, type AppError } from '@wr/contracts';
import { agentPrincipal, mcpPrincipal, FakeClock, slotToUtc } from '@wr/core';
import { planMonth } from '@wr/planner';
import { AppService, FixtureStrategyProvider, type StrategyProvider } from '@wr/service';
import { FX_EVIDENCE_CSV, FX_PROFILE_A, FX_PROFILE_B, fxCandidate } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const A = 'work-rewired';
const B = 'bep-nha-fixture';
const code = async (fn: () => unknown) => {
  try {
    await fn();
  } catch (e) {
    return (e as AppError).code ?? (e as Error).name;
  }
  return 'NO_ERROR';
};
async function drain(svc: AppService, clock: FakeClock) {
  for (let i = 0, idle = 0; i < 60 && idle < 3; i++) {
    const c = svc.research.claim('pl', 60_000);
    if (!c) {
      idle++;
      clock.advance(70_000);
      continue;
    }
    idle = 0;
    await svc.research.execute(c, 'pl');
  }
}
const CAP = {
  ownerMinutesPerWeek: 600, minutesPerItem: { short: { value: 90, basis: 'ESTIMATED' as const }, long: { value: 300, basis: 'ESTIMATED' as const } },
  maxPostsPerWeek: 3, maxPerDay: 1, maxConcurrentRender: 1, renderMinutesPerDay: 120, safetyMargin: 0.2, bufferDays: 3, demoAvailable: {}, rightsCleared: true,
};
const UNKNOWN_CAP = { ...CAP, ownerMinutesPerWeek: null, minutesPerItem: { short: { value: null, basis: 'UNKNOWN' as const }, long: { value: null, basis: 'UNKNOWN' as const } }, rightsCleared: null };

async function setup(o: { providers?: StrategyProvider[]; dataDir?: string } = {}) {
  const clock = new FakeClock('2026-12-02T12:00:00.000Z');
  const { svc, dataDir } = o.providers ? (() => { const n = newService({ clock }); n.svc.close(); return { svc: new AppService({ dataDir: n.dataDir, clock, withOwnerAuthority: true, strategyProviders: o.providers }), dataDir: n.dataDir }; })() : newService({ clock });
  const owner = svc.ownerPrincipal();
  seedTwoChannels(svc, owner);
  svc.research.setProfile(owner, WS, A, { body: FX_PROFILE_A, dataClass: 'FIXTURE' });
  svc.research.setProfile(owner, WS, B, { body: FX_PROFILE_B, dataClass: 'FIXTURE' });
  const p = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: FX_EVIDENCE_CSV, partialPolicy: 'VALID_ROWS_ONLY' });
  svc.research.commitImport(owner, WS, A, p.receipt.importId);
  await drain(svc, clock);
  const ev = svc.research.evidence(owner, WS, A).items.filter((e) => e.freshness.status === 'FRESH' && e.kind === 'pain-point').map((e) => e.evidenceId);
  const titles = ['Run a local model on an old laptop', 'Automate invoices with free tools', 'Five free AI tools compared', 'Local voice cloning test', 'Offline transcription in practice', 'Private AI notes app setup'];
  for (const [k, t] of titles.entries()) svc.research.proposeCandidate(owner, WS, A, { candidateId: `c${k + 1}`, body: { ...fxCandidate({ evidenceIds: ev.slice(0, 2) }), format: 'short', title: `FIXTURE: ${t}` } });
  return { svc, clock, owner, dataDir, ev };
}
async function exportSnapshot(svc: AppService, clock: FakeClock, owner: ReturnType<AppService['ownerPrincipal']>, ch = A, cutoff?: string, rebuild?: boolean) {
  const r = svc.research.requestRun(owner, WS, ch, { kind: 'EXPORT', ...(cutoff ? { cutoff } : {}), ...(rebuild ? { rebuild } : {}) });
  await drain(svc, clock);
  const runId = (svc.research.job(owner, WS, ch, r.job.id).job.result as { runId: string }).runId;
  return svc.planner.createSnapshot(owner, WS, ch, runId);
}
const req = (snapshotId: string, over: Record<string, unknown> = {}) => ({ planId: 'month-1', snapshotId, startDate: '2026-12-07', days: 30, publishTime: '18:00', platforms: ['youtube', 'facebook', 'tiktok'], formats: ['short'], capacity: CAP, ...over });

describe('WR-01.A3 snapshots and planner', () => {
  it('A3-T03 snapshot pins exact export bytes; idempotent; tamper/missing fail closed; same-cutoff re-export after a review change -> new digest', async () => {
    const { svc, clock, owner, dataDir } = await setup();
    const cutoff = clock.nowIso();
    const s1 = await exportSnapshot(svc, clock, owner, A, cutoff);
    expect(s1.contentSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(svc.planner.createSnapshot(owner, WS, A, s1.exportRunId).snapshotId).toBe(s1.snapshotId); // same bytes, same snapshot
    expect(svc.planner.getSnapshot(owner, WS, A, s1.snapshotId).export.digest).toBe(s1.exportDigest);
    expect(await code(() => svc.planner.getSnapshot(owner, WS, A, 'rs-missing'))).toBe('NOT_FOUND');
    expect(await code(() => svc.planner.getSnapshot(owner, WS, B, s1.snapshotId))).toBe('NOT_FOUND'); // other channel
    svc.research.reviewCandidate(owner, WS, A, { candidateId: 'c1', revision: 1, status: 'OWNER_LIKED' });
    expect((await exportSnapshot(svc, clock, owner, A, cutoff)).snapshotId).toBe(s1.snapshotId); // identical request is idempotent
    const s2 = await exportSnapshot(svc, clock, owner, A, cutoff, true); // same cutoff, later review -> different body
    expect(s2.asOf).toBe(s1.asOf);
    expect(s2.snapshotId).not.toBe(s1.snapshotId);
    expect(s2.exportDigest).not.toBe(s1.exportDigest);
    // Two READY plans pinned to s1 (non-overlapping windows): one approved before the corruption, one not yet approved.
    const pinnedA = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(s1.snapshotId, { planId: 'pin-a' }));
    const pinnedB = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(s1.snapshotId, { planId: 'pin-b', startDate: '2027-01-10' }));
    expect([pinnedA.plan.body.a3!.readiness, pinnedB.plan.body.a3!.readiness]).toEqual(['READY', 'READY']);
    svc.approvePlan(owner, WS, A, 'pin-a', 1);
    // tamper: the table is append-only; simulate disk corruption by bypassing the trigger
    svc.db.exec('DROP TRIGGER research_snapshots_no_update');
    svc.db.run(`UPDATE research_snapshots SET content = CAST(replace(CAST(content AS TEXT), 'FIXTURE: Run', 'FIXTURE: Ran') AS BLOB) WHERE id = ?`, [s1.snapshotId]);
    expect(await code(() => svc.planner.getSnapshot(owner, WS, A, s1.snapshotId))).toBe('VALIDATION_FAILED');
    expect(await code(() => svc.planner.proposeMonthlyPlan(owner, WS, A, req(s1.snapshotId)))).toBe('VALIDATION_FAILED');
    expect(await code(() => svc.approvePlan(owner, WS, A, 'pin-b', 1))).toBe('VALIDATION_FAILED'); // approval refused on a corrupt pin
    expect(svc.planStatus(owner, WS, A, 'pin-a').versions[0]!.approvals[0]!.problems).toContain('SNAPSHOT_CONTENT_HASH_MISMATCH'); // existing approval invalidated
    expect(await code(() => svc.startRun(owner, WS, A, { planId: 'pin-a', slotId: pinnedA.plan.body.slots[0]!.slotId }))).not.toBe('NO_ERROR');
    // A corrupt export FILE (valid JSON, edited after the run) is refused when pinning.
    const r3 = svc.research.requestRun(owner, WS, A, { kind: 'EXPORT', rebuild: true });
    await drain(svc, clock);
    const run3 = (svc.research.job(owner, WS, A, r3.job.id).job.result as { runId: string }).runId;
    const found = (fs.readdirSync(dataDir, { recursive: true }) as string[]).find((f) => f.split(path.sep).join('/').endsWith(`exports/${run3}/export.json`))!;
    const abs = path.join(dataDir, found);
    // Re-sealed edit: the file's own digest recomputes, but it no longer matches the run record -> refused.
    const { digest: _d, ...edited } = JSON.parse(fs.readFileSync(abs, 'utf8').replace('FIXTURE: Five', 'FIXTURE: Six')) as Record<string, unknown>;
    fs.writeFileSync(abs, JSON.stringify({ ...edited, digest: sha256Hex(canonicalJson(edited)) }, null, 2));
    expect(await code(() => svc.planner.createSnapshot(owner, WS, A, run3))).toBe('VALIDATION_FAILED');
    svc.close();
  });

  it('A3-T10/T15 30-day plan: production buffer, zero-post days, capacity arithmetic, one render per slot to N destinations', async () => {
    const { svc, clock, owner } = await setup();
    const snap = await exportSnapshot(svc, clock, owner);
    const r = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId));
    const b = r.plan.body;
    expect(b.schemaVersion).toBe('wr.plan/1.1');
    expect(b.window).toEqual({ start: '2026-12-07', end: '2027-01-05' });
    const m = b.a3!.capacityMath as Record<string, number | boolean>;
    // 600 min/week * (1 - 0.2) = 480; 480 / 90 = 5 items/week by capacity; capped by maxPostsPerWeek 3 -> floor(3*30/7) = 12
    expect([m.budgetMinutesPerWeek, m.capacityPostsPerWeek, m.postsPerWeek, m.targetPostsInHorizon]).toEqual([480, 5, 3, 12]);
    expect(b.a3!.days.slice(0, 3).every((d) => d.kind === 'BUFFER')).toBe(true);
    expect(b.slots.every((s) => s.localDate >= '2026-12-10')).toBe(true);
    expect(b.a3!.days.filter((d) => d.kind === 'REST').length).toBeGreaterThan(0); // zero-post days exist
    expect(r.summary.contentSlots).toBeLessThanOrEqual(12);
    expect(r.summary.renders).toBe(r.summary.contentSlots);
    expect(r.summary.destinations).toBe(r.summary.contentSlots * 3);
    expect(new Set(b.slots.map((s) => s.masterAssetKey)).size).toBe(b.slots.length);
    expect(r.strategy.calls).toBe(0); // AI OFF by default: no model call at all
    svc.close();
  });

  it('A3-T11 timezone: DST gap moved and reported, year rollover, no past start', () => {
    const base = { candidate: { workspaceId: WS, channelId: A, candidateId: 'x', revision: 1, profileRevision: 1, body: { ...fxCandidate({ evidenceIds: ['e1'] }), format: 'short' }, digest: 'a'.repeat(64), dataClass: 'FIXTURE', createdBy: 'owner', createdAt: '2026-12-01T00:00:00.000Z', reviewStatus: 'UNREVIEWED' }, score: { candidateId: 'x', revision: 1, priority: 'HIGH_PRIORITY', conservativeScore: 90, observedScore: 90, coverage: 1, holdReasons: [] as string[] } };
    const cands = Array.from({ length: 40 }, (_, k) => ({ candidate: { ...base.candidate, candidateId: `x${k}`, body: { ...base.candidate.body, title: `Topic number ${k}` } }, score: { ...base.score, candidateId: `x${k}` } }));
    cands.unshift({ candidate: { ...base.candidate, candidateId: 'held', body: { ...base.candidate.body, title: 'Held topic' } }, score: { ...base.score, candidateId: 'held', priority: 'HOLD', conservativeScore: 99, holdReasons: ['DEMAND_EVIDENCE_MISSING'] } });
    const exp = { dataClass: 'FIXTURE', profileRevision: 1, candidates: cands, unresolved: [] } as unknown as A3ResearchExport;
    const snapshot = { snapshotId: 'rs-x', contentSha256: 'b'.repeat(64), exportDigest: 'c'.repeat(64), asOf: '2027-03-01T00:00:00.000Z', cutoffSemantics: 'test', exportJson: exp };
    const tz = 'America/New_York';
    const toUtc = (d: string, t: string, pol?: 'earlier' | 'later') => {
      const r = slotToUtc(d, t, tz, pol);
      return r.ok ? { ok: true as const, ambiguous: r.ambiguous } : r.reason === 'AMBIGUOUS_NEEDS_POLICY' ? { ok: true as const, ambiguous: true } : { ok: false as const, reason: r.reason };
    };
    const cap = { ...CAP, ownerMinutesPerWeek: 5000, maxPostsPerWeek: 7 };
    const mk = (startDate: string, publishTime: string) => planMonth({ request: { planId: 'p', snapshotId: 'rs-x', startDate, days: 30, publishTime, platforms: ['youtube'], formats: ['short'], capacity: cap, strategy: 'OFF', experimentVariable: 'topic' }, timezone: tz, todayLocal: '2026-12-02', snapshot, alreadyPlanned: new Set(), toUtc });
    const dst = mk('2027-03-01', '02:30'); // 2027-03-14 02:30 does not exist in New York
    expect(dst.body.slots.some((s) => s.candidateRef!.candidateId === 'held')).toBe(false); // HOLD never scheduled, whatever its score
    expect(dst.body.a3!.rejected.find((x) => x.ref.startsWith('held'))!.reason).toMatch(/^HOLD: DEMAND_EVIDENCE_MISSING/);
    const gapSlot = dst.body.slots.find((s) => s.localDate === '2027-03-14');
    expect(gapSlot?.localTime).toBe('03:30');
    expect(dst.body.a3!.rejected.some((x) => x.reason.startsWith('DST_GAP'))).toBe(true);
    const fall = mk('2027-11-01', '01:30'); // 2027-11-07 01:30 is ambiguous -> explicit 'earlier'
    expect(fall.body.slots.find((s) => s.localDate === '2027-11-07')?.offsetPolicy).toBe('earlier');
    const roll = mk('2026-12-20', '18:00');
    expect(roll.body.window).toEqual({ start: '2026-12-20', end: '2027-01-18' });
    expect(() => mk('2026-12-01', '18:00')).toThrow(/PAST_START/);
    // Candidates whose recheckAt (2027-01-01 in the fixture) passed before the planning date stay DRAFT (RECHECK_DUE).
    const late = planMonth({ request: { planId: 'p', snapshotId: 'rs-x', startDate: '2027-02-01', days: 30, publishTime: '18:00', platforms: ['youtube'], formats: ['short'], capacity: cap, strategy: 'OFF', experimentVariable: 'topic' }, timezone: tz, todayLocal: '2027-02-01', snapshot, alreadyPlanned: new Set(), toUtc });
    expect(late.body.slots.length).toBeGreaterThan(0);
    expect(late.body.slots.every((s) => s.readiness === 'DRAFT' && s.readinessReasons!.some((r) => r.startsWith('RECHECK_DUE')))).toBe(true);
    expect(late.body.a3!.readiness).toBe('NOT_READY');
    // re-review P3-e: a gap at 23:xx with no later valid time that date never wraps to 00:xx; the candidate is not placed
    const gap23 = (d: string, t: string, pol?: 'earlier' | 'later') => (d === '2027-03-14' && t.startsWith('23:') ? { ok: false as const, reason: 'NONEXISTENT_LOCAL_TIME' } : toUtc(d, t, pol));
    const g = planMonth({ request: { planId: 'p', snapshotId: 'rs-x', startDate: '2027-03-01', days: 30, publishTime: '23:30', platforms: ['youtube'], formats: ['short'], capacity: cap, strategy: 'OFF', experimentVariable: 'topic' }, timezone: tz, todayLocal: '2026-12-02', snapshot, alreadyPlanned: new Set(), toUtc: gap23 as never });
    expect(g.body.slots.some((s) => s.localDate === '2027-03-14')).toBe(false);
    expect(g.body.slots.every((s) => s.localTime === '23:30')).toBe(true);
    expect(g.body.a3!.rejected.some((x) => x.reason.startsWith('DST_GAP_UNRESOLVED'))).toBe(true);
  });

  it('A3-T12/T16 unknown capacity keeps every slot DRAFT and the plan unapprovable; READY plan: owner approve, agent cannot; reject; revoke', async () => {
    const { svc, clock, owner } = await setup();
    const snap = await exportSnapshot(svc, clock, owner);
    const draft = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId, { planId: 'draft-1', capacity: UNKNOWN_CAP }));
    expect(draft.plan.body.a3!.readiness).toBe('NOT_READY');
    expect(draft.plan.body.slots.every((s) => s.readiness === 'DRAFT' && s.readinessReasons!.includes('CAPACITY_UNKNOWN'))).toBe(true);
    expect(await code(() => svc.approvePlan(owner, WS, A, 'draft-1', 1))).toBe('CONFLICT');
    expect(await code(() => svc.startRun(agentPrincipal('a'), WS, A, { planId: 'draft-1', includePublish: false }))).toBe('CONFLICT'); // SLOT_NOT_READY
    expect(await code(() => svc.planner.rejectPlan(agentPrincipal('a'), WS, A, 'draft-1', 1, 'no'))).toBe('FORBIDDEN');
    svc.planner.rejectPlan(owner, WS, A, 'draft-1', 1, 'capacity unknown'); // frees its candidates for the next plan
    expect(await code(() => svc.approvePlan(owner, WS, A, 'draft-1', 1))).toBe('CONFLICT');
    const ready = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId));
    expect(ready.plan.body.a3!.readiness).toBe('READY');
    expect(await code(() => svc.approvePlan(agentPrincipal('a'), WS, A, 'month-1', 1))).toBe('FORBIDDEN');
    const other = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId, { planId: 'later', startDate: '2027-02-01' }));
    expect(other.plan.body.a3!.readiness).toBe('READY');
    svc.planner.rejectPlan(owner, WS, A, 'later', 1, 'not this one');
    expect(await code(() => svc.approvePlan(owner, WS, A, 'later', 1))).toBe('CONFLICT'); // rejected READY version stays unapprovable
    // re-review P1-1: no production-only run from a rejected or never-approved version, for agents or the owner
    expect(await code(() => svc.startRun(mcpPrincipal(), WS, A, { planId: 'later', includePublish: false }))).toBe('APPROVAL_REQUIRED');
    expect(await code(() => svc.startRun(owner, WS, A, { planId: 'month-1', includePublish: false }))).toBe('APPROVAL_REQUIRED');
    // re-review P2-1: pinning a snapshot is owner-only in the service, not just absent from MCP
    expect(await code(() => svc.planner.createSnapshot(agentPrincipal('a'), WS, A, snap.exportRunId))).toBe('FORBIDDEN');
    const auth = svc.approvePlan(owner, WS, A, 'month-1', 1);
    let st = svc.planner.planStatus(owner, WS, A, 'month-1', null);
    expect(st.versions[0]!.approvals[0]!.status).toBe('APPROVED');
    svc.revoke(owner, WS, A, auth.id);
    st = svc.planner.planStatus(owner, WS, A, 'month-1', null);
    expect(st.versions[0]!.approvals[0]!.problems).toContain('AUTHORIZATION_REVOKED');
    expect(svc.planner.planStatus(owner, WS, A, 'draft-1', null).versions[0]!.rejection?.reason).toBe('capacity unknown');
    svc.close();
  });

  it('A3-T13 novelty: a candidate already planned by another live plan and duplicate titles are not scheduled again', async () => {
    const { svc, clock, owner, ev } = await setup();
    svc.research.proposeCandidate(owner, WS, A, { candidateId: 'c9', body: { ...fxCandidate({ evidenceIds: ev.slice(0, 2) }), format: 'short', title: 'Fixture: run a LOCAL model on an old laptop!' } });
    const snap = await exportSnapshot(svc, clock, owner);
    const one = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId));
    expect(one.plan.body.a3!.rejected.some((x) => x.reason.startsWith('DUPLICATE_TOPIC'))).toBe(true);
    const placed = new Set(one.plan.body.slots.map((s) => s.candidateRef!.candidateId));
    const two = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId, { planId: 'month-2' }));
    expect(two.plan.body.slots.some((s) => placed.has(s.candidateRef!.candidateId))).toBe(false);
    expect(two.plan.body.a3!.rejected.filter((x) => x.reason.startsWith('ALREADY_PLANNED')).length).toBe(placed.size);
    svc.close();
  });

  it('A3-T14 two channels: snapshots and plans are channel-scoped; each plan uses its own timezone', async () => {
    const { svc, clock, owner } = await setup();
    const sa = await exportSnapshot(svc, clock, owner, A);
    expect(await code(() => svc.planner.proposeMonthlyPlan(owner, WS, B, req(sa.snapshotId)))).toBe('NOT_FOUND');
    const sb = await exportSnapshot(svc, clock, owner, B);
    const pb = await svc.planner.proposeMonthlyPlan(owner, WS, B, req(sb.snapshotId, { planId: 'b-month', platforms: ['youtube', 'facebook'] }));
    expect(pb.plan.body.timezone).toBe('Asia/Ho_Chi_Minh');
    expect(pb.plan.body.slots.length).toBe(0); // channel B has no candidates: no manufactured content
    expect(pb.plan.body.a3!.days.every((d) => d.kind === 'BUFFER' || d.kind === 'RESEARCH')).toBe(true);
    expect(svc.planner.listSnapshots(owner, WS, B).every((x) => x.snapshotId !== sa.snapshotId)).toBe(true);
    svc.close();
  });

  it('A3-T04/T17/T18/T19 pinned plan ignores later research; agent/MCP cannot supersede an approved plan; material revision invalidates the old approval', async () => {
    const { svc, clock, owner } = await setup();
    const snap = await exportSnapshot(svc, clock, owner);
    const v1 = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId));
    // A plan in a non-overlapping window may reuse the same candidates (on other dates) until one of them runs.
    const twin = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId, { planId: 'twin', startDate: '2027-02-01' }));
    svc.approvePlan(owner, WS, A, 'month-1', 1);
    svc.approvePlan(owner, WS, A, 'twin', 1);
    const slot0 = v1.plan.body.slots[0]!.slotId;
    const cand0 = v1.plan.body.slots[0]!.candidateRef!.candidateId;
    // render first (production-only, even twice), then publish once: production-only runs never block the publish run
    svc.startRun(owner, WS, A, { planId: 'month-1', version: 1, slotId: slot0, includePublish: false });
    expect(await code(() => svc.startRun(agentPrincipal('a'), WS, A, { planId: 'month-1', version: 1, slotId: slot0, includePublish: false }))).toBe('NO_ERROR');
    expect(await code(() => svc.startRun(owner, WS, A, { planId: 'month-1', version: 1, slotId: slot0, includePublish: true }))).toBe('NO_ERROR'); // v1 publishes slot0 once
    expect(await code(() => svc.startRun(owner, WS, A, { planId: 'month-1', version: 1, slotId: slot0, includePublish: true }))).toBe('CONFLICT');
    // re-review P2-3: the same candidate (master asset) on another date or plan is not executed again
    const twinSlot = twin.plan.body.slots.find((x) => x.candidateRef?.candidateId === cand0)!;
    expect(twinSlot.slotId).not.toBe(slot0);
    expect(await code(() => svc.startRun(owner, WS, A, { planId: 'twin', slotId: twinSlot.slotId, includePublish: false }))).toBe('CONFLICT');
    const twinOther = twin.plan.body.slots.find((x) => x.candidateRef?.candidateId !== cand0)!;
    // later research changes (review + config + new export) do not touch the pinned plan
    svc.research.reviewCandidate(owner, WS, A, { candidateId: 'c2', revision: 1, status: 'OWNER_REJECTED' });
    const later = await exportSnapshot(svc, clock, owner);
    expect(svc.planner.planStatus(owner, WS, A, 'month-1', null).versions[0]!.snapshot!.snapshotId).toBe(snap.snapshotId);
    expect(svc.planner.planStatus(owner, WS, A, 'month-1', null).versions[0]!.digest).toBe(v1.plan.digest);
    // agent / MCP proposals cannot replace the approved version (A1 R-04 rule reused)
    expect(await code(() => svc.planner.proposeMonthlyPlan(agentPrincipal('a'), WS, A, req(later.snapshotId)))).toBe('FORBIDDEN');
    expect(await code(() => svc.planner.proposeMonthlyPlan(mcpPrincipal(), WS, A, req(later.snapshotId)))).toBe('FORBIDDEN');
    // a changed trend/export becomes a NEW draft version only when the owner proposes it; the old approval is then stale
    const v2 = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(later.snapshotId));
    expect(v2.plan.version).toBe(2);
    const d = svc.planner.diff(owner, WS, A, 'month-1', 1, 2);
    expect(d.material && d.snapshotChanged).toBe(true);
    const st = svc.planStatus(owner, WS, A, 'month-1');
    expect(st.versions[0]!.approvals[0]!.problems).toContain('PLAN_SUPERSEDED_REAPPROVAL_REQUIRED');
    expect(await code(() => svc.startRun(owner, WS, A, { planId: 'month-1', version: 1, slotId: v1.plan.body.slots[0]!.slotId }))).toBe('APPROVAL_REQUIRED');
    // v3 from the original snapshot: the candidate already executed under v1 is never planned again.
    const v3 = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId));
    expect(v3.plan.body.slots.some((x) => x.candidateRef?.candidateId === cand0)).toBe(false);
    expect(v3.plan.body.a3!.rejected.some((x) => x.ref.startsWith(`${cand0}@`) && x.reason.startsWith('ALREADY_PLANNED'))).toBe(true);
    expect(v3.plan.body.a3!.readiness).toBe('READY');
    // A research profile change after the snapshot: a new proposal from the old snapshot is never READY.
    svc.research.setProfile(owner, WS, A, { body: { ...FX_PROFILE_A, pillars: [...FX_PROFILE_A.pillars, 'new-pillar'] }, dataClass: 'FIXTURE' });
    // re-review P1-2: freshness is re-checked at approval and on existing approvals, not only at proposal
    expect(await code(() => svc.approvePlan(owner, WS, A, 'month-1', 3))).toBe('CONFLICT');
    expect(svc.planStatus(owner, WS, A, 'twin').versions[0]!.approvals[0]!.problems).toContain('PROFILE_CHANGED');
    expect(await code(() => svc.startRun(owner, WS, A, { planId: 'twin', slotId: twinOther.slotId, includePublish: false }))).toBe('APPROVAL_REQUIRED');
    // (window after the 'twin' plan, so candidates are free and PROFILE_CHANGED is the only plan-level blocker)
    const stale = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId, { planId: 'stale-profile', startDate: '2027-04-01' }));
    expect(stale.plan.body.slots.length).toBeGreaterThan(0);
    expect(stale.plan.body.slots.every((x) => x.readiness === 'READY')).toBe(true);
    expect(stale.plan.body.a3!.readiness).toBe('NOT_READY');
    expect(stale.plan.body.a3!.readinessReasons.some((r) => r.startsWith('PROFILE_CHANGED'))).toBe(true);
    svc.close();
  });

  it('A3-T20 AI strategy: OFF = 0 calls; FIXTURE 1 call then cache hit; repair at most once; refusal sticky; quota fails over; LIVE refused; payload capped', async () => {
    const ok = new FixtureStrategyProvider('fx-ok', 'ok');
    let liveCalls = 0;
    const live: StrategyProvider = { id: 'live-x', label: 'LIVE', invoke: async () => (liveCalls++, { outcome: 'OK', text: '{}', tokensIn: null, tokensOut: null }) };
    const { svc, clock, owner } = await setup({ providers: [live, ok] });
    const snap = await exportSnapshot(svc, clock, owner);
    const r1 = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId, { strategy: 'FIXTURE' }));
    expect(r1.strategy).toMatchObject({ status: 'OK', calls: 1, cacheHit: false });
    expect(r1.plan.body.a3!.strategy.applied).toBe(true);
    expect(r1.plan.body.slots[0]!.experiment!.variable).toBe('hook');
    const r2 = await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId, { planId: 'month-2', strategy: 'FIXTURE' }));
    expect(r2.strategy).toMatchObject({ status: 'CACHE_HIT', calls: 0, cacheHit: true });
    expect(ok.calls).toBe(1); // no per-slot calls, no second call for the unchanged digest
    expect(liveCalls).toBe(0); // a LIVE provider is never invoked in A3
    const usage = svc.planner.strategyUsage(owner, WS, A);
    expect(usage.rows.find((x) => x.provider === 'live-x')!.outcome).toBe('BLOCKED');
    expect(usage.rows.find((x) => x.provider === 'live-x')).toMatchObject({ tokensBasis: 'UNKNOWN', tokensIn: null }); // UNKNOWN is never shown as 0
    const input = svc.planner.compactStrategyInput(svc.planner.getSnapshot(owner, WS, A, snap.snapshotId), { ...req(snap.snapshotId), strategy: 'FIXTURE', experimentVariable: 'topic' } as never)!;
    expect(input.text.length).toBeLessThanOrEqual(24_000);
    expect(JSON.parse(input.text).candidates.length).toBeLessThanOrEqual(20);
    expect(input.text).not.toMatch(/https?:\/\//); // no raw evidence URLs in model input
    // re-review P3: links injected into candidate text are masked before any model sees them
    const tainted = svc.planner.getSnapshot(owner, WS, A, snap.snapshotId);
    for (const c of tainted.export.candidates) c.candidate.body.title = `${c.candidate.body.title} https://evil.example/p?q=1 www.evil.example`;
    const ti = svc.planner.compactStrategyInput(tainted, { ...req(snap.snapshotId), strategy: 'FIXTURE', experimentVariable: 'topic' } as never)!;
    expect(ti.text).not.toMatch(/https?:\/\/|www\./);
    expect(ti.text).toContain('[url]');
    expect(() => JSON.parse(ti.text)).not.toThrow();
    svc.close();

    const rep = new FixtureStrategyProvider('fx-rep', 'invalid-then-ok');
    const s2 = await setup({ providers: [rep] });
    const sn2 = await exportSnapshot(s2.svc, s2.clock, s2.owner);
    expect((await s2.svc.planner.proposeMonthlyPlan(s2.owner, WS, A, req(sn2.snapshotId, { strategy: 'FIXTURE' }))).strategy).toMatchObject({ status: 'OK', calls: 2 });
    s2.svc.close();

    const bad = new FixtureStrategyProvider('fx-bad', 'invalid');
    const s3 = await setup({ providers: [bad] });
    const sn3 = await exportSnapshot(s3.svc, s3.clock, s3.owner);
    const b1 = await s3.svc.planner.proposeMonthlyPlan(s3.owner, WS, A, req(sn3.snapshotId, { strategy: 'FIXTURE' }));
    expect(b1.strategy).toMatchObject({ status: 'NO_VALID_ADVICE', calls: 2 });
    expect(b1.plan.body.a3!.strategy.applied).toBe(false); // deterministic plan still produced
    await s3.svc.planner.proposeMonthlyPlan(s3.owner, WS, A, req(sn3.snapshotId, { planId: 'month-2', strategy: 'FIXTURE' }));
    expect(bad.calls).toBe(2); // budget for this digest exhausted: no further calls
    s3.svc.close();

    const refuse = new FixtureStrategyProvider('fx-ref', 'refuse');
    const after = new FixtureStrategyProvider('fx-after', 'ok');
    const s4 = await setup({ providers: [refuse, after] });
    const sn4 = await exportSnapshot(s4.svc, s4.clock, s4.owner);
    expect((await s4.svc.planner.proposeMonthlyPlan(s4.owner, WS, A, req(sn4.snapshotId, { strategy: 'FIXTURE' }))).strategy.status).toBe('POLICY_REFUSAL');
    expect((await s4.svc.planner.proposeMonthlyPlan(s4.owner, WS, A, req(sn4.snapshotId, { planId: 'month-2', strategy: 'FIXTURE' }))).strategy.status).toBe('POLICY_REFUSAL_STICKY');
    expect([refuse.calls, after.calls]).toEqual([1, 0]); // never retried, never shopped to another provider
    s4.svc.close();

    const quota = new FixtureStrategyProvider('fx-quota', 'quota');
    const backup = new FixtureStrategyProvider('fx-backup', 'ok');
    const s5 = await setup({ providers: [quota, backup] });
    const sn5 = await exportSnapshot(s5.svc, s5.clock, s5.owner);
    expect((await s5.svc.planner.proposeMonthlyPlan(s5.owner, WS, A, req(sn5.snapshotId, { strategy: 'FIXTURE' }))).strategy).toMatchObject({ status: 'OK', calls: 2 });
    expect([quota.calls, backup.calls]).toEqual([1, 1]);
    // second proposal: cache hit from the backup; the quota provider is not called again for this digest
    expect((await s5.svc.planner.proposeMonthlyPlan(s5.owner, WS, A, req(sn5.snapshotId, { planId: 'month-2', strategy: 'FIXTURE' }))).strategy.status).toBe('CACHE_HIT');
    expect([quota.calls, backup.calls]).toEqual([1, 1]);
    s5.svc.close();

    // re-review P2-2: invalid output never fails over; the call + repair budget is per digest across providers
    const inv = new FixtureStrategyProvider('fx-inv', 'invalid');
    const next = new FixtureStrategyProvider('fx-next', 'ok');
    const s6 = await setup({ providers: [inv, next] });
    const sn6 = await exportSnapshot(s6.svc, s6.clock, s6.owner);
    expect((await s6.svc.planner.proposeMonthlyPlan(s6.owner, WS, A, req(sn6.snapshotId, { strategy: 'FIXTURE' }))).strategy).toMatchObject({ status: 'NO_VALID_ADVICE', calls: 2 });
    await s6.svc.planner.proposeMonthlyPlan(s6.owner, WS, A, req(sn6.snapshotId, { planId: 'month-2', strategy: 'FIXTURE' }));
    expect([inv.calls, next.calls]).toEqual([2, 0]);
    s6.svc.close();

    // a refusal by any provider is sticky for the digest, even after another provider's quota failure
    const q2 = new FixtureStrategyProvider('fx-q2', 'quota');
    const ref2 = new FixtureStrategyProvider('fx-ref2', 'refuse');
    const s7 = await setup({ providers: [q2, ref2] });
    const sn7 = await exportSnapshot(s7.svc, s7.clock, s7.owner);
    expect((await s7.svc.planner.proposeMonthlyPlan(s7.owner, WS, A, req(sn7.snapshotId, { strategy: 'FIXTURE' }))).strategy.status).toBe('POLICY_REFUSAL');
    expect((await s7.svc.planner.proposeMonthlyPlan(s7.owner, WS, A, req(sn7.snapshotId, { planId: 'month-2', strategy: 'FIXTURE' }))).strategy.status).toBe('POLICY_REFUSAL_STICKY');
    expect([q2.calls, ref2.calls]).toEqual([1, 1]);
    s7.svc.close();
  });

  it('A3-T21 restart: snapshot, plan and approval survive a process restart and re-verify', async () => {
    const { svc, clock, owner, dataDir } = await setup();
    const snap = await exportSnapshot(svc, clock, owner);
    await svc.planner.proposeMonthlyPlan(owner, WS, A, req(snap.snapshotId));
    svc.approvePlan(owner, WS, A, 'month-1', 1);
    svc.close();
    const again = new AppService({ dataDir, clock, withOwnerAuthority: true });
    const o2 = again.ownerPrincipal();
    expect(again.planner.getSnapshot(o2, WS, A, snap.snapshotId).meta.contentSha256).toBe(snap.contentSha256);
    const st = again.planStatus(o2, WS, A, 'month-1');
    expect(st.versions[0]!.approvals[0]!.problems).toEqual([]);
    // re-review P1-2: once the candidates' recheckAt (2027-01-01 in the fixture) passes, the approval stops being valid
    clock.advance(Date.parse('2027-01-03T00:00:00Z') - clock.nowMs());
    expect(again.planStatus(o2, WS, A, 'month-1').versions[0]!.approvals[0]!.problems).toContain('RECHECK_DUE');
    again.close();
  });
});
