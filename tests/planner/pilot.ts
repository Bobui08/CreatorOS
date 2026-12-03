/**
 * WR-01.A3 planner evidence generator (deterministic Node; zero model calls; no network).
 *
 *   node tests/planner/pilot.ts --fixture [--out <dir>]
 *       Temp data dir + FakeClock 2026-12-02: FIXTURE profile/evidence/candidates -> export -> pinned snapshot ->
 *       30-day plan 2026-12-07..2027-01-05 (capacity known) -> plan JSON, human calendar, snapshot receipt, status.
 *   node tests/planner/pilot.ts --real [--data .wr-data] [--out <dir>]
 *       REAL pilot on a TEMP COPY of the owner's data dir (the original is never opened for writing): pins the latest
 *       REAL export, proposes 2026-12-07..2027-01-05 with capacity UNKNOWN (the owner has not provided it). Expected
 *       outcome when every candidate is HOLD: an EXPLORATORY DRAFT with zero content slots (no fabricated topics).
 *
 * Default output is an isolated .tmp/runs/<kind>-... dir (CR-A2-05); accepted evidence only via explicit --out.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FakeClock } from '@wr/core';
import { renderPlanCalendar } from '@wr/planner';
import { AppService } from '@wr/service';
import { FX_EVIDENCE_CSV, FX_PROFILE_A, fxCandidate, WORK_REWIRED } from '@wr/testing';
import { REPO_ROOT, resolveOutDir } from '../run-dir.ts';

const argv = process.argv.slice(2);
const REAL = argv.includes('--real');
const flag = (k: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
const OUT = resolveOutDir(REAL ? 'planner-real-pilot' : 'planner-fixture', argv);
const CH = 'work-rewired';
const WINDOW = { startDate: '2026-12-07', days: 30 };
const write = (f: string, v: unknown) => fs.writeFileSync(path.join(OUT, f), typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n');

async function drain(svc: AppService, clock?: FakeClock) {
  for (let i = 0, idle = 0; i < 80 && idle < 3; i++) {
    const c = svc.research.claim('pilot', 60_000);
    if (!c) {
      idle++;
      clock?.advance(70_000);
      continue;
    }
    idle = 0;
    await svc.research.execute(c, 'pilot');
  }
}

async function fixture() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-a3-fixture-'));
  const clock = new FakeClock('2026-12-02T12:00:00.000Z');
  const svc = new AppService({ dataDir, clock, withOwnerAuthority: true });
  try {
    const owner = svc.ownerPrincipal();
    svc.createChannel(owner, svc.workspaceId, WORK_REWIRED.channel, WORK_REWIRED.brand, [
      { id: 'wr-yt', platform: 'youtube', displayName: '@WorkRewiredMedia (UNVERIFIED)' },
      { id: 'wr-fb', platform: 'facebook', displayName: 'Work Rewired Page (UNVERIFIED)' },
      { id: 'wr-tt', platform: 'tiktok', displayName: 'Work Rewired TikTok (UNVERIFIED)' },
    ]);
    svc.research.setProfile(owner, svc.workspaceId, CH, { body: FX_PROFILE_A, dataClass: 'FIXTURE' });
    const pv = svc.research.previewImport(owner, svc.workspaceId, CH, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: FX_EVIDENCE_CSV, partialPolicy: 'VALID_ROWS_ONLY' });
    svc.research.commitImport(owner, svc.workspaceId, CH, pv.receipt.importId);
    await drain(svc, clock);
    const ev = svc.research.evidence(owner, svc.workspaceId, CH).items.filter((e) => e.freshness.status === 'FRESH' && e.kind === 'pain-point').map((e) => e.evidenceId);
    const titles = ['Run a local model on an old laptop', 'Automate invoices with free tools', 'Five free AI tools compared', 'Offline transcription in practice', 'Private AI notes app setup'];
    for (const [k, t] of titles.entries()) svc.research.proposeCandidate(owner, svc.workspaceId, CH, { candidateId: `fx-c${k + 1}`, body: { ...fxCandidate({ evidenceIds: ev }), format: 'short', title: `FIXTURE: ${t}` } });
    // One held candidate: it must appear under "Not scheduled", never in a slot.
    svc.research.proposeCandidate(owner, svc.workspaceId, CH, { candidateId: 'fx-held', body: { ...fxCandidate({ evidenceIds: ev, demand: null }), format: 'short', title: 'FIXTURE: Held topic without demand evidence' } });
    const r = svc.research.requestRun(owner, svc.workspaceId, CH, { kind: 'EXPORT' });
    await drain(svc, clock);
    const runId = (svc.research.job(owner, svc.workspaceId, CH, r.job.id).job.result as { runId: string }).runId;
    const snap = svc.planner.createSnapshot(owner, svc.workspaceId, CH, runId);
    const capacity = {
      ownerMinutesPerWeek: 600, minutesPerItem: { short: { value: 90, basis: 'ESTIMATED' }, long: { value: null, basis: 'UNKNOWN' } },
      maxPostsPerWeek: 3, maxPerDay: 1, maxConcurrentRender: 1, renderMinutesPerDay: 120, safetyMargin: 0.2, bufferDays: 3, demoAvailable: {}, rightsCleared: true,
    };
    const res = await svc.planner.proposeMonthlyPlan(owner, svc.workspaceId, CH, { planId: 'fixture-month', snapshotId: snap.snapshotId, ...WINDOW, publishTime: '18:00', platforms: ['youtube', 'facebook', 'tiktok'], formats: ['short'], capacity });
    write('SNAPSHOT_RECEIPT_EXAMPLE.json', snap);
    write('PLAN_30D_FIXTURE.json', { generatedBy: 'node tests/planner/pilot.ts --fixture', clock: '2026-12-02T12:00:00.000Z (FakeClock)', planId: res.plan.planId, version: res.plan.version, digest: res.plan.digest, summary: res.summary, strategy: res.strategy, body: res.plan.body });
    write('CALENDAR_30D_FIXTURE.md', renderPlanCalendar(res.plan.body, { planId: res.plan.planId, version: res.plan.version }));
    write('PLAN_30D_FIXTURE.status.json', svc.planStatus(owner, svc.workspaceId, CH, 'fixture-month'));
    console.log(JSON.stringify({ out: path.relative(REPO_ROOT, OUT), readiness: res.plan.body.a3!.readiness, summary: res.summary }, null, 2));
  } finally {
    svc.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function real() {
  const src = path.resolve(REPO_ROOT, flag('--data') ?? '.wr-data');
  if (!fs.existsSync(path.join(src, 'wr.db'))) throw new Error(`no data dir at ${src}`);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-a3-realpilot-'));
  fs.cpSync(src, dataDir, { recursive: true }); // the owner's original data dir is only read
  const svc = new AppService({ dataDir, withOwnerAuthority: true });
  try {
    const owner = svc.ownerPrincipal();
    const ws = svc.workspaceId;
    const exp = svc.research.latestRun(owner, ws, CH, 'EXPORT');
    if (!exp) throw new Error('no EXPORT run in the real data dir');
    const snap = svc.planner.createSnapshot(owner, ws, CH, exp.id);
    const top = svc.planner.getSnapshot(owner, ws, CH, snap.snapshotId).export.candidates
      .slice()
      .sort((a, b) => (b.score.conservativeScore ?? -1) - (a.score.conservativeScore ?? -1))
      .slice(0, 3)
      .map((x) => ({ candidateId: x.candidate.candidateId, title: x.candidate.body.title, priority: x.score.priority, conservativeScore: x.score.conservativeScore, coverage: x.score.coverage, holdReasons: x.score.holdReasons }));
    const unknown = { value: null, basis: 'UNKNOWN' };
    const capacity = { ownerMinutesPerWeek: null, minutesPerItem: { short: unknown, long: unknown }, maxPostsPerWeek: 3, maxPerDay: 1, maxConcurrentRender: 1, renderMinutesPerDay: null, safetyMargin: 0.2, bufferDays: 3, demoAvailable: {}, rightsCleared: null };
    const res = await svc.planner.proposeMonthlyPlan(owner, ws, CH, { planId: 'real-pilot-month', snapshotId: snap.snapshotId, ...WINDOW, publishTime: '18:00', platforms: ['youtube'], formats: ['short', 'long'], capacity });
    write('REAL_PILOT_SNAPSHOT_RECEIPT.json', snap);
    write('REAL_PILOT_PLAN.json', { generatedBy: 'node tests/planner/pilot.ts --real (temp copy of .wr-data; original untouched)', planId: res.plan.planId, version: res.plan.version, digest: res.plan.digest, summary: res.summary, strategy: res.strategy, top3ByConservativeScore: top, body: res.plan.body });
    write('REAL_PILOT_CALENDAR.md', renderPlanCalendar(res.plan.body, { planId: res.plan.planId, version: res.plan.version }));
    console.log(JSON.stringify({ out: path.relative(REPO_ROOT, OUT), exportRunId: exp.id, readiness: res.plan.body.a3!.readiness, summary: res.summary, top3: top.map((t) => `${t.candidateId} ${t.priority}`) }, null, 2));
  } finally {
    svc.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

await (REAL ? real() : fixture());
