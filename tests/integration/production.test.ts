/**
 * WR-01.A4 production core (FakeEngine; FIXTURE data; no network, no model, no real render). IDs A4-Pxx.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import type { AppError } from '@wr/contracts';
import { artefactTier, CreativeBundleSchema, ProductionRequestSchema } from '@wr/contracts';
import { agentPrincipal, executedCandidates, FakeClock, mcpPrincipal } from '@wr/core';
import { scope } from '@wr/storage';
import { AppService } from '@wr/service';
import { ClaudeCliCreativeAgent, FakeEngine, FixtureCreativeAgent, minimalEnv, type ClaudeCliConfig, pidAlive, runOwned, audioQa, techQa, type CreativeAgent, type FakeEngineOptions } from '@wr/production';
import { tmpDir } from '@wr/testing';
import { buildHttp } from '@wr/server';
import { seedTwoChannels, WS } from './helpers.ts';
import { drainProduction, fxBundle, fxPilotRequest, fxPlannerRequest, fxReceipt, fxShotBundle, PILOT, seedPilot } from './production-fixtures.ts';

const code = async (fn: () => unknown) => {
  try {
    await fn();
  } catch (e) {
    return (e as AppError).code ?? (e as Error).name;
  }
  return 'NO_ERROR';
};

function setup(o: { engine?: FakeEngineOptions; agents?: CreativeAgent[]; dataDir?: string; mediaRoot?: string } = {}) {
  const clock = new FakeClock('2026-12-07T12:00:00.000Z');
  const dataDir = o.dataDir ?? tmpDir('wr-a4-');
  const engine = new FakeEngine(o.engine ?? {});
  const svc = new AppService({ dataDir, clock, withOwnerAuthority: true, productionEngine: async () => engine, creativeAgents: o.agents ?? [], productionMediaRoot: o.mediaRoot });
  const owner = svc.ownerPrincipal();
  return { svc, clock, owner, engine, dataDir };
}
function pilotSetup(o: Parameters<typeof setup>[0] = {}) {
  const x = setup(o);
  seedPilot(x.svc, x.owner);
  return x;
}
const S = (ch = PILOT) => scope(WS, ch);
const states = (svc: AppService, owner: ReturnType<AppService['ownerPrincipal']>, id: string, ch = PILOT) => svc.production.status(owner, WS, ch, id).stages.map((x) => `${x.stage}:${x.job?.state ?? '-'}`);
const acceptedCount = (svc: AppService, id: string) => svc.db.get<{ n: number }>('SELECT count(*) AS n FROM production_stage_receipts WHERE request_id = ? AND accepted = 1', [id])!.n;

describe('WR-01.A4 production contracts', () => {
  it('A4-P00 creative bundle: contiguous beats, 30-60 s, sources for essential claims, known asset ids; request mode rules', () => {
    expect(CreativeBundleSchema.safeParse(fxBundle()).success).toBe(true);
    const gap = fxBundle();
    gap.beats[1]!.startSec = 9.5;
    expect(CreativeBundleSchema.safeParse(gap).error!.issues.map((i) => i.message).join()).toMatch(/gap before beat b2/);
    const overlap = fxBundle();
    overlap.beats[2]!.startSec = 17;
    expect(CreativeBundleSchema.safeParse(overlap).error!.issues.map((i) => i.message).join()).toMatch(/overlaps/);
    const short = fxBundle({ beats: fxBundle().beats.slice(0, 2) });
    expect(CreativeBundleSchema.safeParse(short).error!.issues.map((i) => i.message).join()).toMatch(/outside 30-60s/);
    const nosrc = fxBundle({ claims: [{ id: 'c1', text: 'x', sourceIds: [], kind: 'ESSENTIAL' }] });
    expect(CreativeBundleSchema.safeParse(nosrc).error!.issues.map((i) => i.message).join()).toMatch(/essential claim c1 has no sourceIds/);
    const unk = fxBundle();
    unk.beats[0]!.assets = ['nope'];
    expect(CreativeBundleSchema.safeParse(unk).error!.issues.map((i) => i.message).join()).toMatch(/unknown asset id nope/);
    expect(ProductionRequestSchema.safeParse({ ...fxPilotRequest('r1'), planRef: { planId: 'p', version: 1, slotId: 's', authorizationId: 'a' } }).success).toBe(false); // pilot cannot reference a plan
    // RCV-05: a request caps its LIVE model sessions (0..4); each still needs its own owner approval
    expect(ProductionRequestSchema.safeParse({ ...fxPilotRequest('r1'), budget: { maxModelCalls: 5, maxRenderMin: 5, maxDiskMB: 10 } }).success).toBe(false);
    expect(ProductionRequestSchema.safeParse({ ...fxPilotRequest('r1'), budget: { maxModelCalls: 2, maxRenderMin: 5, maxDiskMB: 10 } }).success).toBe(true);
    expect(ProductionRequestSchema.safeParse({ ...fxPilotRequest('r1'), contentKey: 'work-rewired:c1' }).success).toBe(false);
    // A7 CR-03 evidence tiers: required proof is audience-facing; INTERNAL / SUPPORTING proof cannot be required
    const art = (o: Record<string, unknown>) => ({ ...fxPilotRequest('r1'), brief: { topic: 't', facts: [{ id: 'c1', text: 'x', source: 'https://example.com/a', retrievedAt: '2026-12-08' }], forbidden: [], artefacts: [{ id: 'a1', kind: 'DEMO_CAPTURE', description: 'd', source: 's', ...o }] } });
    expect(ProductionRequestSchema.safeParse(art({ required: true, tier: 'AUDIENCE_PROOF' })).success).toBe(true);
    expect(ProductionRequestSchema.safeParse(art({ tier: 'INTERNAL' })).success).toBe(true);
    expect(ProductionRequestSchema.safeParse(art({ required: true, tier: 'INTERNAL' })).error!.issues.map((i) => i.message).join()).toMatch(/required proof must be tier AUDIENCE_PROOF, not INTERNAL/);
    expect([artefactTier({ required: true }), artefactTier({}), artefactTier({ tier: 'INTERNAL' })]).toEqual(['AUDIENCE_PROOF', 'SUPPORTING', 'INTERNAL']);
  });
});

describe('WR-01.A4 production workflow (FakeEngine)', () => {
  it('A4-P01 isolated pilot: 9 stage jobs on the existing queue, all receipts accepted, FIXTURE master, no publish run/intent; release waits for human playback', async () => {
    const { svc, clock, owner, engine } = pilotSetup();
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1'));
    const st = svc.production.start(owner, WS, PILOT, 'r1');
    expect(st.started).toBe(true);
    const run = svc.db.get<{ include_publish: number; plan_id: string }>('SELECT include_publish, plan_id FROM runs WHERE id = ?', [st.runId!])!;
    expect(run).toEqual({ include_publish: 0, plan_id: 'a4-pilot-carrier' });
    expect(svc.claim('a1-worker', 60_000)).toBeNull(); // the A1 workflow never claims production stages
    await drainProduction(svc, clock);
    expect(states(svc, owner, 'r1').every((x) => x.endsWith(':SUCCEEDED'))).toBe(true);
    expect(acceptedCount(svc, 'r1')).toBe(9);
    const s = svc.production.status(owner, WS, PILOT, 'r1');
    expect(s.master).toMatchObject({ kind: 'render', label: 'FIXTURE', version: 1 });
    expect(s.release.state).toBe('HUMAN_PLAYBACK_PENDING');
    expect(s.stages.find((x) => x.stage === 'CONTENT_QA')!.accepted!.detail.verdict).toBe('HUMAN_PLAYBACK_REQUIRED');
    expect(svc.db.get<{ n: number }>('SELECT count(*) AS n FROM publish_intents')!.n).toBe(0);
    expect(engine.calls.render).toBe(1);
    // attempt dir layout <media>/<ws>/<ch>/_production/<requestId>/<stage>/attempt-<fence>/
    expect(svc.production.artifacts(owner, WS, PILOT, 'r1').some((a) => a.file.startsWith('r1/render/attempt-1-prun-') && a.file.endsWith('/out/master.mp4'))).toBe(true);
    svc.close();
  });

  it('A4-P02 restart: stages whose accepted input digest is unchanged are skipped (no new receipt, no second render)', async () => {
    const { svc, clock, owner, engine } = pilotSetup();
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1'));
    svc.production.start(owner, WS, PILOT, 'r1');
    await drainProduction(svc, clock);
    const before = svc.production.receipts(owner, WS, PILOT, 'r1').stage.map((r) => r.receiptId);
    svc.production.start(owner, WS, PILOT, 'r1');
    const log = await drainProduction(svc, clock);
    expect(log).toHaveLength(9);
    expect(svc.production.receipts(owner, WS, PILOT, 'r1').stage.map((r) => r.receiptId)).toEqual(before);
    expect(engine.calls.render).toBe(1);
    expect(svc.production.status(owner, WS, PILOT, 'r1').stages.every((x) => x.job!.reason!.startsWith('SKIPPED'))).toBe(true);
    svc.close();
  });

  it('A4-P03 changed upstream digest invalidates ONLY downstream stages; a re-render is a NEW master revision (CR-A3-06)', async () => {
    const { svc, clock, owner, engine } = pilotSetup();
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1'));
    svc.production.start(owner, WS, PILOT, 'r1');
    await drainProduction(svc, clock);
    const acc1 = Object.fromEntries(svc.production.status(owner, WS, PILOT, 'r1').stages.map((x) => [x.stage, x.accepted!.receiptId]));
    svc.production.redo(owner, WS, PILOT, 'r1', 'RENDER');
    svc.production.start(owner, WS, PILOT, 'r1');
    await drainProduction(svc, clock);
    const acc2 = Object.fromEntries(svc.production.status(owner, WS, PILOT, 'r1').stages.map((x) => [x.stage, x.accepted!.receiptId]));
    for (const st of ['PREPARE', 'SCRIPT', 'STORYBOARD', 'ASSETS', 'VALIDATE']) expect(acc2[st]).toBe(acc1[st]); // upstream untouched
    for (const st of ['RENDER', 'TECH_QA', 'CONTENT_QA', 'REVIEW_READY']) expect(acc2[st]).not.toBe(acc1[st]); // re-ran
    const old = svc.production.receipts(owner, WS, PILOT, 'r1').stage.filter((r) => !r.accepted);
    expect(old.find((r) => r.receiptId === acc1.RENDER)!.invalidatedReason).toMatch(/^SUPERSEDED_BY:/);
    expect(old.find((r) => r.receiptId === acc1.TECH_QA)!.invalidatedReason).toBe('UPSTREAM_CHANGED:RENDER');
    expect(engine.calls.render).toBe(2);
    const masters = svc.production.artifacts(owner, WS, PILOT, 'r1').filter((a) => a.kind === 'render');
    expect(masters.map((m) => m.version)).toEqual([1, 2]);
    expect(new Set(masters.map((m) => m.contentId)).size).toBe(1); // same masterAssetKey, revisions r1, r2
    expect(executedCandidates(svc.db, S()).size).toBe(0); // production runs never count as "published once"
    svc.close();
  });

  it('A4-P04 fencing: a stale worker cannot promote (STALE_REFUSED receipt, accepted stays unique); late agent result after fence change is rejected and never re-called', async () => {
    const slow = new FixtureCreativeAgent('fx-slow', () => JSON.stringify(fxShotBundle()), { delayMs: 30 });
    const { svc, clock, owner } = pilotSetup({ agents: [slow] });
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1', { creative: undefined }));
    svc.production.start(owner, WS, PILOT, 'r1');
    const a = svc.production.claim('wa', 1_000)!; // PREPARE
    expect(await svc.production.execute(a, 'wa')).toBe('SUCCEEDED');
    const s1 = svc.production.claim('wa', 1_000)!; // SCRIPT, fence 1
    const late = svc.production.execute(s1, 'wa'); // suspended inside the agent call
    clock.advance(5_000); // lease of wa expires
    let s2 = svc.production.claim('wb', 60_000); // lease recovered -> RETRYABLE with backoff
    if (!s2) {
      clock.advance(5_000);
      s2 = svc.production.claim('wb', 60_000)!;
    }
    expect([s2!.payload.stage, s2!.fence]).toEqual(['SCRIPT', 2]);
    expect(await late).toBe('STALE');
    expect(slow.calls).toBe(1);
    expect(await svc.production.execute(s2!, 'wb')).toBe('SUCCEEDED'); // cache hit: no second agent call for the same digest
    expect(slow.calls).toBe(1);
    const rs = svc.production.receipts(owner, WS, PILOT, 'r1').stage.filter((r) => r.stage === 'SCRIPT').sort((x, y) => x.attemptFence - y.attemptFence);
    expect(rs.map((r) => [r.attemptFence, r.outcome, r.accepted])).toEqual([[1, 'STALE_REFUSED', false], [2, 'ACCEPTED', true]]);
    expect(svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts WHERE stage = 'SCRIPT' AND accepted = 1`)!.n).toBe(1);
    expect(() => svc.db.run(`INSERT INTO production_stage_receipts(workspace_id, channel_id, id, request_id, stage, job_id, attempt_fence, input_digest, output_digest, artifact_ids_json, engine_version, detail_json, outcome, accepted, started_at, ended_at) SELECT workspace_id, channel_id, 'dup', request_id, stage, job_id, 9, input_digest, output_digest, '[]', engine_version, '{}', 'ACCEPTED', 1, started_at, ended_at FROM production_stage_receipts WHERE stage = 'SCRIPT' AND accepted = 1`)).toThrow(/UNIQUE/);
    await drainProduction(svc, clock);
    expect(states(svc, owner, 'r1').every((x) => x.endsWith(':SUCCEEDED'))).toBe(true);
    svc.close();
  });

  it('A4-P05 owner cancel during RENDER aborts the engine; the job ends CANCELLED and nothing is accepted', async () => {
    const { svc, clock, owner } = pilotSetup({ engine: { renderDelayMs: 5_000 } });
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1'));
    svc.production.start(owner, WS, PILOT, 'r1');
    for (let i = 0; i < 5; i++) await svc.production.execute(svc.production.claim('w', 60_000)!, 'w');
    const c = svc.production.claim('w', 60_000)!;
    expect(c.payload.stage).toBe('RENDER');
    const p = svc.production.execute(c, 'w');
    await new Promise((r) => setTimeout(r, 50));
    svc.production.cancel(owner, WS, PILOT, 'r1');
    expect(await p).toBe('CANCELLED');
    expect(svc.production.status(owner, WS, PILOT, 'r1').stages.slice(5).map((x) => x.job!.state)).toEqual(['CANCELLED', 'CANCELLED', 'CANCELLED', 'CANCELLED']);
    expect(svc.production.status(owner, WS, PILOT, 'r1').stages.find((x) => x.stage === 'RENDER')!.accepted).toBeNull();
    expect(svc.production.renderLock()).toBeNull(); // released
    void clock;
    svc.close();
  });

  it('A4-P05b cancel while RUNNING and the worker dies: lease recovery ends the job CANCELLED (never a stuck unclaimable RETRYABLE)', async () => {
    const { svc, clock, owner } = pilotSetup();
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1'));
    svc.production.start(owner, WS, PILOT, 'r1');
    const ghost = svc.production.claim('ghost', 3_000)!; // claims PREPARE, then "dies"
    expect(ghost.payload.stage).toBe('PREPARE');
    svc.production.cancel(owner, WS, PILOT, 'r1');
    clock.advance(10_000);
    expect(svc.production.claim('w', 60_000)).toBeNull(); // recovery runs inside claim
    expect(states(svc, owner, 'r1').every((x) => x.endsWith(':CANCELLED'))).toBe(true);
    expect(await svc.production.execute(ghost, 'ghost')).not.toBe('SUCCEEDED');
    expect(acceptedCount(svc, 'r1')).toBe(0);
    svc.close();
  });

  it('A4-P06 path containment: output outside the attempt dir and a planted junction are refused (BLOCKED, not adopted)', async () => {
    const outside = tmpDir('wr-a4-outside-');
    const a = pilotSetup({ engine: { writeOutsideTo: path.join(outside, 'master.mp4') } });
    a.svc.production.createRequest(a.owner, WS, PILOT, fxPilotRequest('r1'));
    a.svc.production.start(a.owner, WS, PILOT, 'r1');
    await drainProduction(a.svc, a.clock);
    const r = a.svc.production.status(a.owner, WS, PILOT, 'r1').stages.find((x) => x.stage === 'RENDER')!;
    expect([r.job!.state, r.job!.reason]).toEqual(['BLOCKED', expect.stringMatching(/^PATH_ESCAPE/)]);
    expect(r.accepted).toBeNull();
    a.svc.close();

    const b = pilotSetup({ engine: { plantLinkTo: outside } });
    b.svc.production.createRequest(b.owner, WS, PILOT, fxPilotRequest('r1'));
    b.svc.production.start(b.owner, WS, PILOT, 'r1');
    await drainProduction(b.svc, b.clock);
    const rb = b.svc.production.status(b.owner, WS, PILOT, 'r1').stages.find((x) => x.stage === 'RENDER')!;
    const linkMade = fs.readdirSync(path.join(b.svc.production.mediaBase(S()), '_production', 'r1', 'render')).some((d) => fs.existsSync(path.join(b.svc.production.mediaBase(S()), '_production', 'r1', 'render', d, 'out', 'escape')));
    if (!linkMade) console.warn('A4-P06: the OS refused to create a junction; symlink-escape half not exercised');
    else expect([rb.job!.state, rb.job!.reason]).toEqual(['BLOCKED', expect.stringMatching(/^PATH_ESCAPE: .*symlink\/junction/)]);
    b.svc.close();

    // a junction planted where a stage attempt dir would go is never traversed
    const c = pilotSetup();
    c.svc.production.createRequest(c.owner, WS, PILOT, fxPilotRequest('r1'));
    const reqDir = path.join(c.svc.production.mediaBase(S()), '_production', 'r1');
    fs.mkdirSync(reqDir, { recursive: true });
    let planted = true;
    try {
      fs.symlinkSync(outside, path.join(reqDir, 'prepare'), 'junction');
    } catch {
      planted = false;
    }
    c.svc.production.start(c.owner, WS, PILOT, 'r1');
    await drainProduction(c.svc, c.clock);
    if (planted) {
      const pr = c.svc.production.status(c.owner, WS, PILOT, 'r1').stages[0]!;
      expect([pr.job!.state, pr.job!.reason]).toEqual(['BLOCKED', expect.stringMatching(/^PATH_ESCAPE/)]);
      expect(fs.readdirSync(outside).filter((f) => f.startsWith('attempt-'))).toEqual([]);
    } else console.warn('A4-P06: junction refused by the OS; planted-dir half not exercised');
    c.svc.close();
  });

  it('A4-P07 multi-channel isolation: requests, receipts, artifacts and media are channel-scoped', async () => {
    const { svc, clock, owner } = pilotSetup();
    seedPilot(svc, owner, 'a4-pilot-b');
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1'));
    svc.production.createRequest(owner, WS, 'a4-pilot-b', { ...fxPilotRequest('r1'), channelId: 'a4-pilot-b' }); // same id, other channel
    svc.production.start(owner, WS, PILOT, 'r1');
    svc.production.start(owner, WS, 'a4-pilot-b', 'r1');
    await drainProduction(svc, clock);
    const ma = svc.production.status(owner, WS, PILOT, 'r1').master!;
    expect(await code(() => svc.production.mediaFile(owner, WS, 'a4-pilot-b', ma.id))).toBe('NOT_FOUND');
    expect(svc.production.mediaFile(owner, WS, PILOT, ma.id).abs).toContain(path.join('ws-main', PILOT, '_production'));
    expect(svc.production.artifacts(owner, WS, 'a4-pilot-b').every((a) => a.artifactId !== ma.id)).toBe(true);
    expect(await code(() => svc.production.createRequest(owner, WS, 'a4-pilot-b', fxPilotRequest('r2')))).toBe('SCOPE_VIOLATION'); // body channel != route channel
    const rows = svc.db.all<{ channel_id: string; request_id: string }>('SELECT DISTINCT channel_id, request_id FROM production_stage_receipts');
    expect(rows.length).toBe(2);
    svc.close();
  });

  it('A4-P08 PLANNER mode: valid owner approval required at entry; approval revoked between stages => RENDER HELD with reasons (never auto-unheld)', async () => {
    const { svc, clock, owner } = setup();
    const { pa } = seedTwoChannels(svc, owner);
    const A = 'work-rewired';
    const auth = svc.approvePlan(owner, WS, A, 'plan-dec', pa.version);
    const slotId = pa.body.slots[0]!.slotId;
    svc.production.addAssetReceipt(owner, WS, A, fxReceipt('rc-music', 'MUSIC'));
    svc.production.addAssetReceipt(owner, WS, A, fxReceipt('rc-voice', 'VOICE'));
    const ref = { planId: 'plan-dec', version: pa.version, slotId, authorizationId: auth.id };
    expect(svc.production.createRequest(owner, WS, A, fxPlannerRequest('p1', A, ref, { contentKey: `${A}:wrong` })).heldReasons).toContain('CONTENT_KEY_MISMATCH');
    const created = svc.production.createRequest(owner, WS, A, fxPlannerRequest('p2', A, ref));
    expect([created.status, created.heldReasons]).toEqual(['CREATED', []]);
    svc.production.start(owner, WS, A, 'p2');
    for (let i = 0; i < 5; i++) expect(await svc.production.execute(svc.production.claim('w', 60_000)!, 'w')).toBe('SUCCEEDED');
    svc.revoke(owner, WS, A, auth.id);
    await drainProduction(svc, clock);
    const st = svc.production.status(owner, WS, A, 'p2');
    const render = st.stages.find((x) => x.stage === 'RENDER')!;
    expect(render.job!.state).toBe('BLOCKED');
    expect(render.job!.reason).toMatch(/^HELD: .*AUTHORIZATION_REVOKED/);
    expect(render.accepted).toBeNull();
    expect(st.status).toBe('HELD');
    expect(svc.production.retry(owner, WS, A, 'p2').status).toBe('HELD'); // retry re-checks and stays held
    // entry with a revoked approval is held, and start refuses to enqueue
    const held = svc.production.createRequest(owner, WS, A, fxPlannerRequest('p3', A, ref));
    expect(held.heldReasons).toContain('AUTHORIZATION_REVOKED');
    expect(svc.production.start(owner, WS, A, 'p3').started).toBe(false);
    // a PLANNER request can never run in a pilot channel, and a pilot request never in a planner channel
    expect(await code(() => svc.production.createRequest(owner, WS, A, { ...fxPilotRequest('x1'), channelId: A }))).toBe('FORBIDDEN');
    svc.close();
  });

  it('A4-P09 isolated pilot can never create publish runs/intents or publishing accounts', async () => {
    const { svc, owner } = pilotSetup();
    expect(await code(() => svc.addAccount(owner, WS, PILOT, { id: 'pa-yt', platform: 'youtube', displayName: 'x' }))).toBe('FORBIDDEN');
    expect(await code(() => svc.startRun(owner, WS, PILOT, { planId: 'a4-pilot-carrier', includePublish: true }))).toBe('FORBIDDEN');
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1'));
    svc.production.start(owner, WS, PILOT, 'r1');
    expect(await code(() => svc.startRun(owner, WS, PILOT, { planId: 'a4-pilot-carrier', includePublish: true }))).toBe('FORBIDDEN');
    expect(svc.db.get<{ n: number }>('SELECT count(*) AS n FROM runs WHERE include_publish = 1')!.n).toBe(0);
    expect(svc.db.get<{ n: number }>('SELECT count(*) AS n FROM publish_intents')!.n).toBe(0);
    // a channel with accounts cannot be flagged as an isolated pilot
    const { svc: s2, owner: o2 } = setup();
    seedTwoChannels(s2, o2);
    expect(await code(() => s2.production.setPilotChannel(o2, WS, 'work-rewired', true))).toBe('CONFLICT');
    svc.close();
    s2.close();
  });

  it('A4-P10 owner-only: agent/MCP principals cannot create, start, cancel, retry, redo, review, flag or record receipts', async () => {
    const { svc, owner } = pilotSetup();
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1'));
    for (const p of [agentPrincipal(), mcpPrincipal(), { kind: 'owner' as const, id: 'forged' }]) {
      expect(await code(() => svc.production.createRequest(p, WS, PILOT, fxPilotRequest('r9')))).toBe('FORBIDDEN');
      expect(await code(() => svc.production.start(p, WS, PILOT, 'r1'))).toBe('FORBIDDEN');
      expect(await code(() => svc.production.cancel(p, WS, PILOT, 'r1'))).toBe('FORBIDDEN');
      expect(await code(() => svc.production.retry(p, WS, PILOT, 'r1'))).toBe('FORBIDDEN');
      expect(await code(() => svc.production.redo(p, WS, PILOT, 'r1', 'RENDER'))).toBe('FORBIDDEN');
      expect(await code(() => svc.production.recordHumanReview(p, WS, PILOT, 'r1', { artifactId: 'art-x', verdict: 'PASS', notes: '' }))).toBe('FORBIDDEN');
      expect(await code(() => svc.production.setPilotChannel(p, WS, PILOT, false))).toBe('FORBIDDEN');
      expect(await code(() => svc.production.addAssetReceipt(p, WS, PILOT, fxReceipt('rc-z', 'MUSIC')))).toBe('FORBIDDEN');
    }
    expect(svc.db.get<{ n: number }>('SELECT count(*) AS n FROM runs')!.n).toBe(0);
    svc.close();
  });

  it('A4-P11 release status from receipts: UNKNOWN rights => RELEASE_RIGHTS_PENDING; demo claim needs a DEMO_CAPTURE receipt; all CLEARED + human PASS => RELEASE_READY', async () => {
    const { svc, clock, owner } = pilotSetup();
    svc.production.addAssetReceipt(owner, WS, PILOT, fxReceipt('rc-unknown', 'MUSIC', 'UNKNOWN'));
    const b = fxBundle();
    b.assets[0]!.receiptId = 'rc-unknown';
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1', { creative: { source: 'FIXTURE', bundle: b } }));
    svc.production.start(owner, WS, PILOT, 'r1');
    await drainProduction(svc, clock);
    const m = svc.production.status(owner, WS, PILOT, 'r1').master!;
    svc.production.recordHumanReview(owner, WS, PILOT, 'r1', { artifactId: m.id, verdict: 'PASS', notes: 'watched full playback (FIXTURE)' });
    const rel = svc.production.status(owner, WS, PILOT, 'r1').release;
    expect(rel.state).toBe('RELEASE_RIGHTS_PENDING');
    expect(rel.rightsPending).toContain('RECEIPT_rc-unknown_UNKNOWN');
    expect(rel.flags).toMatchObject({ TECH_QA_PASS: true, CONTENT_QA_PASS: true, RELEASE_RIGHTS_PENDING: true, RELEASE_READY: false });

    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r2', { creative: { source: 'FIXTURE', bundle: fxBundle({ claimsDemonstration: true }) } }));
    svc.production.start(owner, WS, PILOT, 'r2');
    await drainProduction(svc, clock);
    svc.production.recordHumanReview(owner, WS, PILOT, 'r2', { artifactId: svc.production.status(owner, WS, PILOT, 'r2').master!.id, verdict: 'PASS', notes: '' });
    expect(svc.production.status(owner, WS, PILOT, 'r2').release.rightsPending).toEqual(['DEMO_RECEIPT_REQUIRED']);

    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r3'));
    svc.production.start(owner, WS, PILOT, 'r3');
    await drainProduction(svc, clock);
    expect(svc.production.status(owner, WS, PILOT, 'r3').release.state).toBe('HUMAN_PLAYBACK_PENDING');
    svc.production.recordHumanReview(owner, WS, PILOT, 'r3', { artifactId: svc.production.status(owner, WS, PILOT, 'r3').master!.id, verdict: 'PASS', notes: '' });
    expect(svc.production.status(owner, WS, PILOT, 'r3').release.state).toBe('RELEASE_READY');
    // CONTENT_QA re-runs on restart because the human review changed its input digest
    svc.production.start(owner, WS, PILOT, 'r3');
    await drainProduction(svc, clock);
    expect(svc.production.status(owner, WS, PILOT, 'r3').stages.find((x) => x.stage === 'CONTENT_QA')!.accepted!.detail.verdict).toBe('PASS');
    expect(svc.db.get<{ n: number }>('SELECT count(*) AS n FROM publish_intents')!.n).toBe(0);
    svc.close();
  });

  it('A4-P12 TECH_QA thresholds over MediaProbe; failure blocks REVIEW_READY', async () => {
    const base = await new FakeEngine().inspect('x');
    expect(techQa(base, 36).verdict).toBe('PASS');
    expect(techQa({ ...base, durationSec: 36 + 1 / 30 }, 36).verdict).toBe('PASS'); // within one frame
    expect(techQa({ ...base, durationSec: 36.2 }, 36).findings.map((f) => f.code)).toEqual(['DURATION']);
    expect(techQa({ ...base, integratedLufs: -20, truePeakDbtp: -0.5 }, 36).findings.map((f) => f.code)).toEqual(['LOUDNESS', 'TRUE_PEAK']);
    expect(techQa({ ...base, integratedLufs: null }, 36).findings.map((f) => f.code)).toEqual(['LOUDNESS_UNKNOWN']);
    expect(techQa({ ...base, blackSegments: [{ start: 3, end: 4.5 }] }, 36).findings.map((f) => f.code)).toEqual(['BLACK_SEGMENT']);
    expect(techQa({ ...base, freezeSegments: [{ start: 3, end: 3.5 }], decodeErrors: 0 }, 36).verdict).toBe('PASS');
    // A7 CR-06: dead air is an audio tech failure; the perceptual half is never decided by metrics
    expect(techQa({ ...base, silenceSegments: [{ start: 10, end: 11 }] }, 36).verdict).toBe('PASS');
    expect(techQa({ ...base, silenceSegments: [{ start: 34, end: Number.NaN }] }, 36).findings.map((f) => f.code)).toEqual(['SILENCE']);
    const all = { silence: true, voiceTiming: true };
    expect(audioQa(techQa({ ...base, truePeakDbtp: -0.2, durationSec: 36.2 }, 36).findings, all)).toEqual({ tech: { status: 'FAIL', findings: ['TRUE_PEAK'], notMeasured: [] }, perceptual: { status: 'NOT_RUN', gate: 'OWNER_LISTENING', reason: expect.stringMatching(/no audio-understanding capability/) } });
    expect(audioQa(techQa(base, 36).findings, all)).toMatchObject({ tech: { status: 'PASS' }, perceptual: { status: 'NOT_RUN' } });
    // RCV-03: a mandatory measurement that did not run is NOT_MEASURED, never PASS (a failure still wins)
    expect(audioQa(techQa(base, 36).findings, { silence: false, voiceTiming: true }).tech).toEqual({ status: 'NOT_MEASURED', findings: [], notMeasured: ['SILENCE (no silencedetect result)'] });
    expect(audioQa(techQa(base, 36).findings, { silence: true, voiceTiming: false }).tech.status).toBe('NOT_MEASURED');
    expect(audioQa(techQa({ ...base, truePeakDbtp: -0.2 }, 36).findings, { silence: false, voiceTiming: false }).tech.status).toBe('FAIL');
    expect(techQa({ ...base, video: { ...base.video!, width: 1920, height: 1080, fps: 25 }, audio: { ...base.audio!, codec: 'opus' }, decodeErrors: 2 }, 36).findings.map((f) => f.code)).toEqual(['RESOLUTION', 'FPS', 'AUDIO_CODEC', 'DECODE_ERRORS']);
    const { svc, clock, owner } = pilotSetup({ engine: { probe: { video: { codec: 'h264', width: 1080, height: 1920, fps: 25, frames: 900, pixFmt: 'yuv420p' } } } });
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1'));
    svc.production.start(owner, WS, PILOT, 'r1');
    await drainProduction(svc, clock);
    const st = svc.production.status(owner, WS, PILOT, 'r1');
    expect(st.stages.find((x) => x.stage === 'TECH_QA')!.accepted!.detail.verdict).toBe('FAIL');
    expect(st.stages.find((x) => x.stage === 'REVIEW_READY')!.job!.state).toBe('BLOCKED');
    expect(st.release.state).toBe('TECH_QA_FAIL');
    svc.close();
  });

  it('A4-P13 agent ledger per input digest across providers (CR-A3-02): repair budget shared, sticky refusal, quota failover, WAITING_AGENT, LIVE refused, completed SCRIPT never redone', async () => {
    const good = () => JSON.stringify(fxShotBundle());
    const reqNoBundle = (id: string) => fxPilotRequest(id, { creative: undefined });
    // invalid twice on provider A spends the per-digest budget: provider B is never called
    const bad = new FixtureCreativeAgent('fx-bad', good, { script: ['INVALID', 'INVALID'] });
    const other = new FixtureCreativeAgent('fx-other', good);
    const x1 = pilotSetup({ agents: [bad, other] });
    x1.svc.production.createRequest(x1.owner, WS, PILOT, reqNoBundle('r1'));
    x1.svc.production.start(x1.owner, WS, PILOT, 'r1');
    await drainProduction(x1.svc, x1.clock);
    expect([bad.calls, other.calls]).toEqual([2, 0]);
    expect(x1.svc.production.status(x1.owner, WS, PILOT, 'r1').stages[1]!.job).toMatchObject({ state: 'BLOCKED', reason: 'AGENT_NO_VALID_OUTPUT' });
    // the budget is durable (ledger), not per execution: an owner retry does not buy new calls for the same digest
    x1.svc.production.retry(x1.owner, WS, PILOT, 'r1');
    await drainProduction(x1.svc, x1.clock);
    expect([bad.calls, other.calls]).toEqual([2, 0]);
    x1.svc.close();
    // sticky refusal: never retried, never shopped to another provider
    const refuse = new FixtureCreativeAgent('fx-refuse', good, { script: ['POLICY_REFUSAL'] });
    const after = new FixtureCreativeAgent('fx-after', good);
    const x2 = pilotSetup({ agents: [refuse, after] });
    x2.svc.production.createRequest(x2.owner, WS, PILOT, reqNoBundle('r1'));
    x2.svc.production.start(x2.owner, WS, PILOT, 'r1');
    await drainProduction(x2.svc, x2.clock);
    x2.svc.production.retry(x2.owner, WS, PILOT, 'r1');
    await drainProduction(x2.svc, x2.clock);
    expect([refuse.calls, after.calls]).toEqual([1, 0]);
    expect(x2.svc.production.status(x2.owner, WS, PILOT, 'r1').stages[1]!.job!.reason).toBe('AGENT_POLICY_REFUSAL_STICKY');
    x2.svc.close();
    // quota fails over once; completed SCRIPT is never redone on restart; LIVE adapter never invoked
    let liveCalls = 0;
    const live: CreativeAgent = { id: 'live-x', label: 'LIVE', capability: () => ({ stages: ['SCRIPT'], maxInputChars: 1, maxOutputChars: 1 }), health: async () => ({ available: true, reason: null }), invoke: async () => (liveCalls++, { outcome: 'OK', text: good(), tokensIn: null, tokensOut: null }) };
    const quota = new FixtureCreativeAgent('fx-quota', good, { script: ['QUOTA'] });
    const backup = new FixtureCreativeAgent('fx-backup', good);
    const x3 = pilotSetup({ agents: [live, quota, backup] });
    x3.svc.production.createRequest(x3.owner, WS, PILOT, reqNoBundle('r1'));
    x3.svc.production.start(x3.owner, WS, PILOT, 'r1');
    await drainProduction(x3.svc, x3.clock);
    expect([liveCalls, quota.calls, backup.calls]).toEqual([0, 1, 1]);
    x3.svc.production.start(x3.owner, WS, PILOT, 'r1');
    await drainProduction(x3.svc, x3.clock);
    expect([quota.calls, backup.calls]).toEqual([1, 1]);
    expect(x3.svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM planner_strategy_calls WHERE provider = 'live-x' AND outcome = 'BLOCKED'`)!.n).toBeGreaterThan(0);
    x3.svc.close();
    // nothing available => WAITING_AGENT (no LIVE fallback)
    const down = new FixtureCreativeAgent('fx-down', good, { available: false });
    const x4 = pilotSetup({ agents: [down] });
    x4.svc.production.createRequest(x4.owner, WS, PILOT, reqNoBundle('r1'));
    x4.svc.production.start(x4.owner, WS, PILOT, 'r1');
    await drainProduction(x4.svc, x4.clock);
    expect(x4.svc.production.status(x4.owner, WS, PILOT, 'r1').stages[1]!.job!.state).toBe('WAITING_AGENT');
    expect(down.calls).toBe(0);
    x4.svc.close();
  });

  it('R1-T10/T11 LIVE Claude CLI adapter through the shared ledger: no approval -> BLOCKED; approved -> exactly one call, no automatic repair, FIXTURE fallback on the same digest; sticky refusal not shopped', async () => {
    const good = () => JSON.stringify(fxShotBundle());
    const dir = tmpDir('wr-r1-live-');
    const log = path.join(dir, 'calls.log');
    const fake = path.join(dir, 'fake-claude.mjs');
    fs.writeFileSync(fake, `import fs from 'node:fs'; fs.appendFileSync(${JSON.stringify(log)}, 'x\\n'); const mode = fs.existsSync(${JSON.stringify(path.join(dir, 'REFUSE'))}) ? 'refuse' : 'ok';
console.log(JSON.stringify(mode === 'refuse' ? { type: 'result', stop_reason: 'refusal', is_error: false } : { type: 'result', is_error: false, structured_output: { not: 'a bundle' }, modelUsage: { m: { inputTokens: 10, outputTokens: 5 } } }));`);
    const n = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).length : 0);
    const cfg: ClaudeCliConfig = { exe: process.execPath, exeArgs: [fake], model: 'claude-haiku-5-5', systemPrompt: 'JSON only.', jsonSchema: '{"type":"object"}', timeoutMs: 20_000, maxBudgetUsd: 0.1, scratchRoot: path.join(dir, 'scratch'), consumedDir: path.join(dir, 'consumed') };
    const SUB = () => ({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'team' });
    const env = { PATH: process.env.PATH ?? '', SystemRoot: process.env.SystemRoot ?? '' };
    const reqNoBundle = (id: string) => fxPilotRequest(id, { creative: undefined });
    // 1) no approval: never spawned, BLOCKED in the ledger, the FIXTURE provider serves the digest
    const fx1 = new FixtureCreativeAgent('fx-1', good);
    const x1 = pilotSetup({ agents: [new ClaudeCliCreativeAgent(cfg, null, { authProbe: SUB, env }), fx1] });
    x1.svc.production.createRequest(x1.owner, WS, PILOT, reqNoBundle('r1'));
    x1.svc.production.start(x1.owner, WS, PILOT, 'r1');
    await drainProduction(x1.svc, x1.clock);
    expect([n(), fx1.calls]).toEqual([0, 1]);
    x1.svc.close();
    // 2) an approval for a different command: refused by the adapter gate before dispatch; the receipt shows the exact digest
    const probe = new ClaudeCliCreativeAgent(cfg, { digest: 'f'.repeat(64), approvedBy: 'owner', approvedAt: '2026-12-04T00:00:00Z', note: 'wrong' }, { authProbe: SUB, env });
    const fx2 = new FixtureCreativeAgent('fx-2', good);
    const x2 = pilotSetup({ agents: [probe, fx2] });
    x2.svc.production.createRequest(x2.owner, WS, PILOT, reqNoBundle('r1'));
    x2.svc.production.start(x2.owner, WS, PILOT, 'r1');
    await drainProduction(x2.svc, x2.clock);
    expect(n()).toBe(0);
    expect(probe.receipts[0]!.outcome).toBe('BLOCKED');
    const exactDigest = probe.receipts[0]!.digest;
    x2.svc.close();
    // 2b) RCV-05: the same approval on a request whose own cap is 0 LIVE sessions: never dispatched, BLOCKED in the ledger
    const capped = new ClaudeCliCreativeAgent({ ...cfg, consumedDir: path.join(dir, 'consumed-cap0') }, { digest: exactDigest, approvedBy: 'owner', approvedAt: '2026-12-04T00:00:00Z', note: 'test approval' }, { authProbe: SUB, env });
    const fxc = new FixtureCreativeAgent('fx-c', good);
    const xc = pilotSetup({ agents: [capped, fxc] });
    xc.svc.production.createRequest(xc.owner, WS, PILOT, fxPilotRequest('r1', { creative: undefined, budget: { maxModelCalls: 0, maxRenderMin: 5, maxDiskMB: 50 } }));
    xc.svc.production.start(xc.owner, WS, PILOT, 'r1');
    await drainProduction(xc.svc, xc.clock);
    expect([n(), capped.calls, fxc.calls]).toEqual([0, 0, 1]);
    expect(xc.svc.db.all<{ outcome: string; mode: string }>(`SELECT outcome, mode FROM planner_strategy_calls WHERE mode = 'LIVE'`)).toEqual([{ outcome: 'BLOCKED', mode: 'LIVE' }]);
    xc.svc.close();
    // 3) owner approves that exact digest: one LIVE call (invalid output), NO automatic LIVE repair; the remaining shared
    //    per-digest budget lets the FIXTURE provider finish the same digest
    const approved = new ClaudeCliCreativeAgent(cfg, { digest: exactDigest, approvedBy: 'owner', approvedAt: '2026-12-04T00:00:00Z', note: 'test approval' }, { authProbe: SUB, env });
    const fx3 = new FixtureCreativeAgent('fx-3', good);
    const x3 = pilotSetup({ agents: [approved, fx3] });
    x3.svc.production.createRequest(x3.owner, WS, PILOT, reqNoBundle('r1'));
    x3.svc.production.start(x3.owner, WS, PILOT, 'r1');
    await drainProduction(x3.svc, x3.clock);
    expect([n(), approved.calls, fx3.calls]).toEqual([1, 1, 1]);
    const rows = x3.svc.db.all<{ provider: string; outcome: string; mode: string }>(`SELECT provider, outcome, mode FROM planner_strategy_calls ORDER BY created_at, id`);
    expect(rows.map((r) => `${r.provider}:${r.mode}:${r.outcome}`).sort()).toEqual(['claude-code-cli:LIVE:INVALID_OUTPUT', 'fx-3:FIXTURE:OK']); // same FakeClock instant: order by id is random
    x3.svc.close();
    // 3b) the same approval in a NEW process (fresh instance) is refused: the single-use marker is persistent
    const reuse = new ClaudeCliCreativeAgent(cfg, { digest: exactDigest, approvedBy: 'owner', approvedAt: '2026-12-04T00:00:00Z', note: 'test approval' }, { authProbe: SUB, env });
    expect(reuse.liveApproved()).toBe(false);
    // 3c) even with the marker lost (another consumedDir), a retried run never makes a second LIVE call for the digest
    const lost = { ...cfg, consumedDir: path.join(dir, 'consumed-lost') };
    const agents5: ClaudeCliCreativeAgent[] = [new ClaudeCliCreativeAgent(lost, { digest: exactDigest, approvedBy: 'owner', approvedAt: '2026-12-04T00:00:00Z', note: 'test approval' }, { authProbe: SUB, env })];
    const x5 = pilotSetup({ agents: agents5 });
    x5.svc.production.createRequest(x5.owner, WS, PILOT, reqNoBundle('r1'));
    x5.svc.production.start(x5.owner, WS, PILOT, 'r1');
    await drainProduction(x5.svc, x5.clock);
    expect(n()).toBe(2); // the one LIVE call of this ledger (INVALID output), no LIVE repair
    agents5[0] = new ClaudeCliCreativeAgent({ ...lost, consumedDir: path.join(dir, 'consumed-lost-2') }, { digest: exactDigest, approvedBy: 'owner', approvedAt: '2026-12-04T00:00:00Z', note: 'test approval' }, { authProbe: SUB, env });
    x5.svc.production.retry(x5.owner, WS, PILOT, 'r1');
    await drainProduction(x5.svc, x5.clock);
    expect(n()).toBe(2);
    expect(x5.svc.db.all<{ outcome: string }>(`SELECT outcome FROM planner_strategy_calls WHERE mode = 'LIVE' AND outcome <> 'BLOCKED'`).length).toBe(1);
    x5.svc.close();
    // 4) a LIVE refusal is sticky: the FIXTURE provider is not asked for the same digest (new approval: other model)
    fs.writeFileSync(path.join(dir, 'REFUSE'), '');
    const cfg4 = { ...cfg, model: 'claude-sonnet-5-5' };
    const probe4 = new ClaudeCliCreativeAgent(cfg4, { digest: 'e'.repeat(64), approvedBy: 'owner', approvedAt: '2026-12-04T00:00:00Z', note: 'wrong' }, { authProbe: SUB, env });
    const x6 = pilotSetup({ agents: [probe4] });
    x6.svc.production.createRequest(x6.owner, WS, PILOT, reqNoBundle('r1'));
    x6.svc.production.start(x6.owner, WS, PILOT, 'r1');
    await drainProduction(x6.svc, x6.clock);
    const digest4 = probe4.receipts[0]!.digest;
    x6.svc.close();
    const refuser = new ClaudeCliCreativeAgent(cfg4, { digest: digest4, approvedBy: 'owner', approvedAt: '2026-12-04T00:00:00Z', note: 'test approval' }, { authProbe: SUB, env });
    const fx4 = new FixtureCreativeAgent('fx-4', good);
    const x4 = pilotSetup({ agents: [refuser, fx4] });
    x4.svc.production.createRequest(x4.owner, WS, PILOT, reqNoBundle('r1'));
    x4.svc.production.start(x4.owner, WS, PILOT, 'r1');
    await drainProduction(x4.svc, x4.clock);
    expect([n(), fx4.calls]).toEqual([3, 0]);
    expect(x4.svc.production.status(x4.owner, WS, PILOT, 'r1').stages[1]!.job!.reason).toMatch(/POLICY_REFUSAL/);
    x4.svc.close();
  });

  it('A4-P14 disk quota and the global one-heavy-render lock (lock wait does not consume attempts)', async () => {
    const big = path.join(tmpDir('wr-a4-big-'), 'big.mp4');
    fs.writeFileSync(big, Buffer.alloc(2 * 1024 * 1024, 7));
    const a = pilotSetup({ engine: { mp4Source: big } });
    a.svc.production.createRequest(a.owner, WS, PILOT, fxPilotRequest('r1', { budget: { maxModelCalls: 0, maxRenderMin: 5, maxDiskMB: 1 } }));
    a.svc.production.start(a.owner, WS, PILOT, 'r1');
    await drainProduction(a.svc, a.clock);
    const r = a.svc.production.status(a.owner, WS, PILOT, 'r1').stages.find((x) => x.stage === 'RENDER')!;
    expect([r.job!.state, r.job!.reason]).toEqual(['BLOCKED', expect.stringMatching(/^DISK_QUOTA_EXCEEDED/)]);
    a.svc.close();

    const b = pilotSetup();
    b.svc.production.createRequest(b.owner, WS, PILOT, fxPilotRequest('r1'));
    b.svc.production.start(b.owner, WS, PILOT, 'r1');
    for (let i = 0; i < 5; i++) await b.svc.production.execute(b.svc.production.claim('w', 60_000)!, 'w');
    b.svc.db.run(`INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES ('ws-main', 'production.render_lock', ?, '2026-12-07T12:00:00.000Z')`, [JSON.stringify({ holder: 'other-host-job#1', expiresAt: '2026-12-07T13:00:00.000Z' })]);
    const c = b.svc.production.claim('w', 60_000)!;
    expect(await b.svc.production.execute(c, 'w')).toBe('RETRYABLE');
    const j = b.svc.production.status(b.owner, WS, PILOT, 'r1').stages.find((x) => x.stage === 'RENDER')!.job!;
    expect([j.reason, j.attempts]).toEqual([expect.stringMatching(/^RENDER_LOCK_BUSY/), 0]);
    for (let i = 0; i < 4; i++) {
      // more lock waits than maxAttempts: never FAILED_FINAL (refund happens before the budget check)
      b.clock.advance(3_000);
      expect(await b.svc.production.execute(b.svc.production.claim('w', 60_000)!, 'w')).toBe('RETRYABLE');
    }
    b.clock.advance(3_600_000); // the other holder's lease expires
    await drainProduction(b.svc, b.clock);
    expect(states(b.svc, b.owner, 'r1').every((x) => x.endsWith(':SUCCEEDED'))).toBe(true);
    b.svc.close();

    // A lock whose holder attempt is no longer live (worker crashed, lease recovered / fence moved on) does not block
    // renders until its TTL: the next RENDER takes it over immediately.
    const d = pilotSetup();
    d.svc.production.createRequest(d.owner, WS, PILOT, fxPilotRequest('r1'));
    const runId = d.svc.production.start(d.owner, WS, PILOT, 'r1').runId!;
    for (let i = 0; i < 5; i++) await d.svc.production.execute(d.svc.production.claim('w', 60_000)!, 'w');
    d.svc.db.run(`INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES ('ws-main', 'production.render_lock', ?, '2026-12-07T12:00:00.000Z')`, [
      JSON.stringify({ holder: 'crashed#1', expiresAt: '2099-01-01T00:00:00.000Z', job: { ws: WS, ch: PILOT, jobId: `${runId}-prepare`, fence: 1 } }),
    ]); // holder job PREPARE is SUCCEEDED, not RUNNING: the holder is dead
    expect(await d.svc.production.execute(d.svc.production.claim('w', 60_000)!, 'w')).toBe('SUCCEEDED');
    expect(d.svc.production.renderLock()).toBeNull();
    d.svc.close();
  });

  it('A4-P15 media route: session, channel-scoped id lookup, realpath containment, sha256 re-verified, mp4 only, Range', async () => {
    const { svc, clock, owner } = pilotSetup();
    seedPilot(svc, owner, 'a4-pilot-b');
    svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1'));
    svc.production.start(owner, WS, PILOT, 'r1');
    await drainProduction(svc, clock);
    const PORT = 4496;
    const H = { host: `127.0.0.1:${PORT}` };
    const O = { ...H, origin: `http://127.0.0.1:${PORT}` };
    const app = await buildHttp(svc, { port: PORT, loginToken: 'login-token-for-tests-0123456789', controlToken: 'control-token-0123456789', dashboardDir: null });
    const ses = await app.inject({ method: 'POST', url: '/api/session', headers: O, payload: { loginToken: 'login-token-for-tests-0123456789' } });
    const cookie = String(ses.headers['set-cookie']).split(';')[0]!;
    const m = svc.production.status(owner, WS, PILOT, 'r1').master!;
    const url = `/api/channels/${PILOT}/production/artifacts/${m.id}/media`;
    expect((await app.inject({ method: 'GET', url, headers: H })).statusCode).toBe(401);
    const ok = await app.inject({ method: 'GET', url, headers: { ...H, cookie } });
    expect([ok.statusCode, ok.headers['content-type'], ok.headers['x-content-sha256']]).toEqual([200, 'video/mp4', m.sha256]);
    expect(ok.rawPayload.equals(svc.production.mediaFile(owner, WS, PILOT, m.id).buf)).toBe(true); // served bytes == hashed bytes (review M1)
    const part = await app.inject({ method: 'GET', url, headers: { ...H, cookie, range: 'bytes=0-3' } });
    expect([part.statusCode, part.rawPayload.length]).toEqual([206, 4]);
    expect((await app.inject({ method: 'GET', url: `/api/channels/a4-pilot-b/production/artifacts/${m.id}/media`, headers: { ...H, cookie } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'GET', url: `/api/channels/${PILOT}/production/artifacts/..%2F..%2Fwr.db/media`, headers: { ...H, cookie } })).statusCode).toBe(400);
    const json = svc.production.artifacts(owner, WS, PILOT, 'r1').find((a) => a.file.endsWith('render.json'))!;
    expect((await app.inject({ method: 'GET', url: `/api/channels/${PILOT}/production/artifacts/${json.artifactId}/media`, headers: { ...H, cookie } })).statusCode).toBe(403);
    // review M1: an mp4 artifact that no accepted RENDER receipt names as master is never served, even with a valid hash
    const mAbs = svc.production.mediaFile(owner, WS, PILOT, m.id).abs;
    fs.copyFileSync(mAbs, path.join(path.dirname(mAbs), 'stray.mp4'));
    svc.db.run(`INSERT INTO artifacts(workspace_id, channel_id, id, content_id, version, kind, rel_path, sha256, bytes, label, created_at) SELECT workspace_id, channel_id, 'art-stray-mp4', 'stray', 1, kind, replace(rel_path, 'master.mp4', 'stray.mp4'), sha256, bytes, label, created_at FROM artifacts WHERE id = ?`, [m.id]);
    expect((await app.inject({ method: 'GET', url: `/api/channels/${PILOT}/production/artifacts/art-stray-mp4/media`, headers: { ...H, cookie } })).statusCode).toBe(403);
    const abs = svc.production.mediaFile(owner, WS, PILOT, m.id).abs;
    const original = fs.readFileSync(abs);
    fs.appendFileSync(abs, 'tamper');
    expect((await app.inject({ method: 'GET', url, headers: { ...H, cookie } })).statusCode).toBe(400);
    // a master swapped for a junction pointing outside the media root is refused
    fs.rmSync(abs);
    const out = tmpDir('wr-a4-swap-');
    fs.writeFileSync(path.join(out, 'master.mp4'), original); // same bytes and hash: only the containment check can refuse it
    let linked = true;
    try {
      fs.symlinkSync(out, path.join(path.dirname(abs), 'swap'), 'junction');
      fs.renameSync(path.join(path.dirname(abs)), path.join(path.dirname(path.dirname(abs)), 'out-old'));
      fs.symlinkSync(out, path.dirname(abs), 'junction');
    } catch {
      linked = false;
    }
    if (linked) {
      const esc = await app.inject({ method: 'GET', url, headers: { ...H, cookie } });
      expect([esc.statusCode, JSON.parse(esc.body).error.code]).toEqual([400, 'PATH_ESCAPE']);
    }
    else console.warn('A4-P15: junction refused by the OS; swap half not exercised');
    // production mutations need CSRF + Origin
    expect((await app.inject({ method: 'POST', url: `/api/channels/${PILOT}/production/requests/r1/start`, headers: { ...O, cookie } })).statusCode).toBe(403);
    await app.close();
    svc.close();
  });

  it('A4-P16 subprocess env allowlist and owned process-tree cancellation on this host', async () => {
    const env = minimalEnv({ PATH: '/bin', SystemRoot: 'C:\\Windows', ANTHROPIC_API_KEY: 'sk-x', GITHUB_TOKEN: 'g', LUMREELS_PYTHON: 'py', HOME: '/h', AWS_SECRET_ACCESS_KEY: 's', OPENAI_API_KEY: 'o' }, { HF_HUB_OFFLINE: '1', SOME_TOKEN: 'x' });
    expect(Object.keys(env).sort()).toEqual(['HF_HUB_OFFLINE', 'HOME', 'LUMREELS_PYTHON', 'PATH', 'SystemRoot']);
    const dir = tmpDir('wr-a4-proc-');
    const script = path.join(dir, 'parent.cjs');
    fs.writeFileSync(script, `const { spawn } = require('node:child_process');
const fs = require('node:fs');
const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore' });
fs.writeFileSync('gpid', String(g.pid));
setTimeout(() => {}, 600000);
`);
    const ac = new AbortController();
    const run = runOwned(process.execPath, [script], { cwd: dir, timeoutMs: 60_000, signal: ac.signal });
    for (let i = 0; i < 200 && !fs.existsSync(path.join(dir, 'gpid')); i++) await new Promise((r) => setTimeout(r, 25));
    const grand = Number(fs.readFileSync(path.join(dir, 'gpid'), 'utf8'));
    const parentPid = run.pid!;
    expect([pidAlive(parentPid), pidAlive(grand), grand > 0]).toEqual([true, true, true]);
    ac.abort();
    const done = await run.done;
    expect(done.cancelled).toBe(true);
    for (let i = 0; i < 40 && (pidAlive(parentPid) || pidAlive(grand)); i++) await new Promise((r) => setTimeout(r, 50));
    expect([pidAlive(parentPid), pidAlive(grand)]).toEqual([false, false]);
  });
});

describe('WR-01.A4 voice provenance (lead integration)', () => {
  it('A4-P19 a native render whose voice is not the local Kokoro model (edge-tts fallback / unknown cache) is BLOCKED at RENDER, nothing downstream runs', async () => {
    const pin = { name: 'lumreels-sim', head: 'fixture', version: '0.0.0-fixture' };
    for (const [voiceEngine, expectRender] of [['other', 'BLOCKED'], ['kokoro', 'SUCCEEDED']] as const) {
      const { svc, clock, owner } = pilotSetup({ engine: { pinName: 'lumreels-sim', voiceEngine } });
      svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1', { enginePin: pin }));
      svc.production.start(owner, WS, PILOT, 'r1');
      await drainProduction(svc, clock);
      const st = svc.production.status(owner, WS, PILOT, 'r1').stages;
      const render = st.find((x) => x.stage === 'RENDER')!;
      expect(render.job!.state).toBe(expectRender);
      if (voiceEngine === 'other') {
        expect(render.job!.reason).toMatch(/^VOICE_PROVENANCE/);
        expect(render.accepted).toBeFalsy();
        expect(st.find((x) => x.stage === 'TECH_QA')!.accepted).toBeFalsy();
      }
      svc.close();
    }
  });
});
