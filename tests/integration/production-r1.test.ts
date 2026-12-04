/**
 * WR-01.A4.R1 Track A production hardening (FakeEngine FIXTURE data; no network, no model, no real render).
 * IDs R1-Axx: A02 offline TTS guard (service gate), A03 sealed scene snapshot + master hash binding, A04 rights
 * revocation/supersession/expiry, A05 render ownership + orphan reconcile (one LIVE child/grandchild test, rest fixtures).
 * The native guard test with the real .venv-tts Python lives in packages/production/test/pyguard.test.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, afterEach } from 'vitest';
import type { AppError } from '@wr/contracts';
import { sha256Hex } from '@wr/contracts';
import { agentPrincipal, FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { FakeEngine, pidAlive, type FakeEngineOptions, type OfflineGuardReport } from '@wr/production';
import { scope } from '@wr/storage';
import { tmpDir } from '@wr/testing';
import { WS } from './helpers.ts';
import { PILOT, drainProduction, fxBundle, fxPilotRequest, seedPilot } from './production-fixtures.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) {
    try {
      cleanups.pop()!();
    } catch {
      /* best effort */
    }
  }
});
const code = async (fn: () => unknown) => {
  try {
    await fn();
  } catch (e) {
    return (e as AppError).code ?? (e as Error).name;
  }
  return 'NO_ERROR';
};

const HTML = '<!doctype html><html><body><div id="root" data-composition-id="main" data-duration="36"></div></body></html>\n';
const FOOTAGE = 'FIXTURE-FOOTAGE-BYTES-v1';
const FONT = 'FIXTURE-FONT-BYTES-v1';
const sceneFiles = () => [
  { path: 'index.html', content: HTML },
  { path: 'audio.json', content: JSON.stringify({ voice: { speaker: 'am_michael', lines: [{ t: 0, text: 'hi' }] } }) },
  { path: 'assets/clip.mp4', content: FOOTAGE },
  { path: 'assets/font.woff2', content: FONT },
];
const bundle = () => {
  const b = fxBundle();
  b.assets = [...b.assets, { id: 'font-1', kind: 'FONT', description: 'licensed font file', receiptId: 'rc-font' }, { id: 'clip-1', kind: 'FOOTAGE', description: 'own footage', receiptId: 'rc-footage' }];
  return b;
};
const rcpt = (id: string, kind: 'VOICE' | 'MUSIC' | 'FONT' | 'FOOTAGE', fileSha256: string | null = null, status: 'CLEARED' | 'UNKNOWN' = 'CLEARED') => ({
  receiptId: id, kind, source: 'FIXTURE', license: 'FIXTURE-LICENSE', licenseUrl: null, attribution: '', restrictions: '', fileSha256, verifiedBy: 'OWNER_ATTESTATION' as const, status,
});

function setup(o: { engine?: FakeEngineOptions; footageSha?: string | null } = {}) {
  const clock = new FakeClock('2026-12-07T12:00:00.000Z');
  const dataDir = tmpDir('wr-r1a-');
  const engine = new FakeEngine(o.engine ?? {});
  const svc = new AppService({ dataDir, clock, withOwnerAuthority: true, productionEngine: async () => engine });
  cleanups.push(() => svc.close());
  const owner = svc.ownerPrincipal();
  seedPilot(svc, owner);
  svc.production.addAssetReceipt(owner, WS, PILOT, rcpt('rc-font', 'FONT', sha256Hex(Buffer.from(FONT))));
  svc.production.addAssetReceipt(owner, WS, PILOT, rcpt('rc-footage', 'FOOTAGE', o.footageSha === undefined ? sha256Hex(Buffer.from(FOOTAGE)) : o.footageSha));
  return { svc, clock, owner, engine, dataDir };
}
type X = ReturnType<typeof setup>;
function request(x: X, id = 'r1', over: Record<string, unknown> = {}) {
  x.svc.production.createRequest(x.owner, WS, PILOT, fxPilotRequest(id, { receipts: { rights: ['rc-music', 'rc-voice', 'rc-font', 'rc-footage'] }, creative: { source: 'FIXTURE', bundle: bundle(), scene: sceneFiles() }, ...over }));
  x.svc.production.start(x.owner, WS, PILOT, id);
}
const stage = (x: X, st: string, id = 'r1') => x.svc.production.status(x.owner, WS, PILOT, id).stages.find((s) => s.stage === st)!;
const release = (x: X, id = 'r1') => x.svc.production.status(x.owner, WS, PILOT, id).release;
const acceptedCount = (x: X, st: string, id = 'r1') => x.svc.db.get<{ n: number }>('SELECT count(*) AS n FROM production_stage_receipts WHERE request_id = ? AND stage = ? AND accepted = 1', [id, st])!.n;
/** claim/execute one stage at a time until `until()` holds (so a test can tamper between stages). */
async function stepUntil(x: X, until: () => boolean, max = 60) {
  for (let i = 0; i < max && !until(); i++) {
    const c = x.svc.production.claim('pw', 60_000);
    if (!c) {
      x.clock.advance(5_000);
      continue;
    }
    await x.svc.production.execute(c, 'pw');
  }
}
const done = (x: X, st: string) => () => stage(x, st).job?.state === 'SUCCEEDED';
const attemptOf = (x: X, st: string, file: string) => {
  const a = stage(x, st).accepted!;
  const ref = x.svc.production.artifacts(x.owner, WS, PILOT, 'r1').find((r) => a.artifactIds.includes(r.artifactId) && r.file.endsWith(file))!;
  return path.join(x.svc.production.mediaBase(scope(WS, PILOT)), '_production', ...ref.file.split('/'));
};
const rights = (x: X, eventId: string, targetReceiptId: string, action: string, effectiveAt: string, replacementReceiptId?: string) =>
  x.svc.production.recordRightsEvent(x.owner, WS, PILOT, { eventId, targetReceiptId, action, effectiveAt, reason: 'FIXTURE rights change', ...(replacementReceiptId ? { replacementReceiptId } : {}) });

// ------------------------------------------------------------------------------------------------------------------
describe('R1-A02 offline TTS guard (service gate; native guard proof in pyguard.test.ts)', () => {
  const pin = { name: 'lumreels-sim', head: 'fixture', version: '0.0.0-fixture' };
  const blocked = (denials: OfflineGuardReport['denials'], reason: string): OfflineGuardReport => ({ status: 'BLOCKED', guardSha256: 'a'.repeat(64), selfTest: 'PASS', loadedProcs: 2, denials, reason });
  it('R1-A02a a denied network/edge-tts attempt is RETRYABLE (never a master); no guard report or guard not loaded is BLOCKED', async () => {
    const cases: Array<[OfflineGuardReport | null, RegExp, string[]]> = [
      [blocked([{ event: 'import', target: 'edge_tts' }], 'NETWORK_TTS_ATTEMPT_DENIED (1)'), /OFFLINE_TTS_GUARD: NETWORK_TTS_ATTEMPT_DENIED/, ['RETRYABLE', 'FAILED_FINAL']],
      [null, /^OFFLINE_TTS_GUARD: not enforced/, ['BLOCKED']],
      [blocked([], 'GUARD_NOT_LOADED'), /^OFFLINE_TTS_GUARD: GUARD_NOT_LOADED/, ['BLOCKED']],
    ];
    for (const [g, reason, states] of cases) {
      const x = setup({ engine: { pinName: 'lumreels-sim', voiceEngine: 'kokoro', offlineGuard: g } });
      request(x, 'r1', { enginePin: pin });
      await drainProduction(x.svc, x.clock);
      const r = stage(x, 'RENDER');
      expect(states).toContain(r.job!.state);
      expect(r.job!.reason).toMatch(reason);
      expect(r.accepted).toBeFalsy();
      expect(x.svc.production.status(x.owner, WS, PILOT, 'r1').master).toBeNull();
    }
  });
  it('R1-A02b an ENFORCED guard renders; a FIXTURE engine (labelled FIXTURE) is exempt', async () => {
    const x = setup({ engine: { pinName: 'lumreels-sim', voiceEngine: 'kokoro' } });
    request(x, 'r1', { enginePin: pin });
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'RENDER').accepted!.detail.offlineGuard).toBe('ENFORCED');
    const y = setup({ engine: { offlineGuard: blocked([{ event: 'import', target: 'edge_tts' }], 'x') } });
    request(y);
    await drainProduction(y.svc, y.clock);
    expect(stage(y, 'RENDER').job!.state).toBe('SUCCEEDED');
  });
});

// ------------------------------------------------------------------------------------------------------------------
describe('R1-A03 sealed scene snapshot, master hash binding', () => {
  it('R1-A03e a scene changed after STORYBOARD acceptance is refused at VALIDATE (nothing validated or rendered)', async () => {
    const x = setup();
    request(x);
    await stepUntil(x, done(x, 'ASSETS'));
    fs.writeFileSync(path.join(path.dirname(attemptOf(x, 'STORYBOARD', 'storyboard.json')), 'scene', 'index.html'), HTML.replace('36', '38'));
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'VALIDATE').job!.state).toBe('BLOCKED');
    expect(stage(x, 'VALIDATE').job!.reason).toMatch(/^SCENE_INTEGRITY: changed:index\.html/);
    expect([x.engine.calls.validate, x.engine.calls.render]).toEqual([0, 0]);
  });
  it('R1-A03a scene changed / added / missing after VALIDATE => RENDER BLOCKED SCENE_INTEGRITY before the engine runs', async () => {
    const muts: Array<[string, (d: string) => void, RegExp]> = [
      ['changed', (d) => fs.writeFileSync(path.join(d, 'index.html'), HTML.replace('36', '37')), /SCENE_INTEGRITY: .*changed:index\.html/],
      ['added', (d) => fs.writeFileSync(path.join(d, 'assets', 'extra.png'), 'x'), /SCENE_INTEGRITY: .*added:assets\/extra\.png/],
      ['missing', (d) => fs.rmSync(path.join(d, 'audio.json')), /SCENE_INTEGRITY: .*missing:audio\.json/],
    ];
    for (const [, mut, re] of muts) {
      const x = setup();
      request(x);
      await stepUntil(x, done(x, 'VALIDATE'));
      mut(path.join(path.dirname(attemptOf(x, 'STORYBOARD', 'storyboard.json')), 'scene'));
      await drainProduction(x.svc, x.clock);
      expect(stage(x, 'RENDER').job).toMatchObject({ state: 'BLOCKED' });
      expect(stage(x, 'RENDER').job!.reason).toMatch(re);
      expect(x.engine.calls.render).toBe(0);
    }
  });
  it('R1-A03b a junction planted in the accepted scene and a tampered VALIDATE manifest are refused (BLOCKED)', async () => {
    const x = setup();
    request(x);
    await stepUntil(x, done(x, 'VALIDATE'));
    const outside = tmpDir('wr-r1a-out-');
    fs.symlinkSync(outside, path.join(path.dirname(attemptOf(x, 'STORYBOARD', 'storyboard.json')), 'scene', 'assets', 'evil'), 'junction');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'RENDER').job!.state).toBe('BLOCKED');
    expect(stage(x, 'RENDER').job!.reason).toMatch(/PATH_ESCAPE|SCENE_INTEGRITY/);
    expect(x.engine.calls.render).toBe(0);
    const y = setup();
    request(y);
    await stepUntil(y, done(y, 'VALIDATE'));
    const mf = attemptOf(y, 'VALIDATE', 'scene-manifest.json');
    fs.writeFileSync(mf, fs.readFileSync(mf, 'utf8').replace('"index.html"', '"index2.html"'));
    await drainProduction(y.svc, y.clock);
    expect(stage(y, 'RENDER').job).toMatchObject({ state: 'BLOCKED' });
    expect(stage(y, 'RENDER').job!.reason).toMatch(/^SCENE_INTEGRITY/);
    expect(y.engine.calls.render).toBe(0);
  });
  it('R1-A03c render reads only the sealed copy; an authored file changed DURING the render is refused; engine-managed lib/ and cache are allowed', async () => {
    const x = setup({ engine: { duringRender: (d) => fs.writeFileSync(path.join(d, 'index.html'), 'tampered during render') } });
    request(x);
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'RENDER').job!.state).toBe('BLOCKED');
    expect(stage(x, 'RENDER').job!.reason).toMatch(/^SCENE_INTEGRITY_AFTER_RENDER: changed:index\.html/);
    const y = setup({ engine: { duringRender: (d) => { fs.mkdirSync(path.join(d, 'lib', 'runtime'), { recursive: true }); fs.writeFileSync(path.join(d, 'lib', 'runtime', 'scene.js'), '//'); fs.mkdirSync(path.join(d, '.hyperframes')); fs.writeFileSync(path.join(d, '.hyperframes', 'c'), '1'); } } });
    request(y);
    await drainProduction(y.svc, y.clock);
    const r = stage(y, 'RENDER').accepted!;
    expect(r.detail.sceneManifestDigest).toBe(stage(y, 'VALIDATE').accepted!.detail.sceneManifestDigest);
    // the FIXTURE master is a hash of the index.html it rendered: the sealed copy == the STORYBOARD-registered bytes
    const master = y.svc.production.status(y.owner, WS, PILOT, 'r1').master!;
    const bytes = fs.readFileSync(attemptOf(y, 'RENDER', 'master.mp4'));
    expect(bytes.subarray(bytes.length - 32).toString('hex')).toBe(sha256Hex(Buffer.from(HTML)));
    expect(master.sha256).toBe(sha256Hex(bytes));
  });
  it('R1-A03d master bytes must equal the TECH_QA-probed hash: tamper before TECH_QA or before REVIEW_READY => BLOCKED MASTER_HASH_MISMATCH', async () => {
    const x = setup();
    request(x);
    await stepUntil(x, done(x, 'RENDER'));
    fs.appendFileSync(attemptOf(x, 'RENDER', 'master.mp4'), 'x');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'TECH_QA').job!.state).toBe('BLOCKED');
    expect(stage(x, 'TECH_QA').job!.reason).toMatch(/^MASTER_HASH_MISMATCH/);
    const y = setup();
    request(y);
    await stepUntil(y, done(y, 'TECH_QA'));
    const tq = stage(y, 'TECH_QA').accepted!;
    expect(tq.detail.masterSha256).toBe(y.svc.production.status(y.owner, WS, PILOT, 'r1').master!.sha256);
    fs.appendFileSync(attemptOf(y, 'RENDER', 'master.mp4'), 'x');
    await drainProduction(y.svc, y.clock);
    expect(stage(y, 'REVIEW_READY').job!.state).toBe('BLOCKED');
    expect(stage(y, 'REVIEW_READY').job!.reason).toMatch(/^MASTER_HASH_MISMATCH/);
    expect(stage(y, 'REVIEW_READY').accepted).toBeFalsy();
  });
});

// ------------------------------------------------------------------------------------------------------------------
describe('R1-A04 rights revocation / supersession / expiry (append-only, owner-only)', () => {
  it('R1-A04a revoked voice, music, font and footage each block RENDER (no master); the receipt history is kept', async () => {
    for (const id of ['rc-voice', 'rc-music', 'rc-font', 'rc-footage']) {
      const x = setup();
      rights(x, `ev-${id}`, id, 'REVOKE', x.clock.nowIso());
      request(x);
      await drainProduction(x.svc, x.clock);
      expect(stage(x, 'RENDER').job!.state).toBe('BLOCKED');
      expect(stage(x, 'RENDER').job!.reason).toContain(`RECEIPT_${id}_REVOKED`);
      expect(x.svc.production.status(x.owner, WS, PILOT, 'r1').master).toBeNull();
      expect(release(x).rightsPending).toContain(`RECEIPT_${id}_REVOKED`);
      expect(x.svc.production.listAssetReceipts(x.owner, WS, PILOT).find((r) => r.receiptId === id)!.status).toBe('CLEARED'); // original row untouched
      expect(x.svc.production.listRightsEvents(x.owner, WS, PILOT)).toHaveLength(1);
    }
  });
  it('R1-A04b revocation after RELEASE_READY invalidates eligibility and the approval (stale), without deleting history; a restart re-runs ASSETS and blocks RENDER', async () => {
    const x = setup();
    request(x);
    await drainProduction(x.svc, x.clock);
    const m = x.svc.production.status(x.owner, WS, PILOT, 'r1').master!;
    x.svc.production.recordHumanReview(x.owner, WS, PILOT, 'r1', { artifactId: m.id, verdict: 'PASS', notes: 'FIXTURE' });
    expect(release(x).state).toBe('RELEASE_READY');
    x.clock.advance(60_000);
    rights(x, 'ev1', 'rc-music', 'REVOKE', x.clock.nowIso());
    const rel = release(x);
    expect(rel.state).not.toBe('RELEASE_READY');
    expect(rel.flags.RELEASE_READY).toBe(false);
    expect(rel.rightsPending).toContain('RECEIPT_rc-music_REVOKED');
    expect(rel.staleApproval).toContain('STALE_APPROVAL_RIGHTS_CHANGED');
    expect(x.svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM receipts WHERE kind = 'HUMAN_PLAYBACK_REVIEW'`)!.n).toBe(1);
    expect(acceptedCount(x, 'REVIEW_READY')).toBe(1); // history kept until a restart re-evaluates
    expect(await code(() => x.svc.db.run(`UPDATE receipts SET body_json = '{}' WHERE kind = 'ASSET_RIGHTS_EVENT'`))).not.toBe('NO_ERROR');
    expect(await code(() => x.svc.db.run(`DELETE FROM receipts WHERE kind = 'ASSET_RIGHTS_EVENT'`))).not.toBe('NO_ERROR');
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'RENDER').job!.reason).toMatch(/^RIGHTS_INVALID: .*RECEIPT_rc-music_REVOKED/);
    const rr = x.svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts WHERE request_id = 'r1' AND stage = 'REVIEW_READY' AND invalidated_reason LIKE 'UPSTREAM_CHANGED:%'`)!.n;
    expect(rr).toBe(1); // invalidated, not deleted
    expect(x.svc.db.get<{ n: number }>('SELECT count(*) AS n FROM publish_intents')!.n).toBe(0);
  });
  it('R1-A04d a rights event recorded after the human review but backdated before it still makes the approval stale', async () => {
    const x = setup();
    request(x);
    await drainProduction(x.svc, x.clock);
    const backdated = new Date(x.clock.nowMs() - 60_000).toISOString();
    x.clock.advance(60_000);
    const m = x.svc.production.status(x.owner, WS, PILOT, 'r1').master!;
    x.svc.production.recordHumanReview(x.owner, WS, PILOT, 'r1', { artifactId: m.id, verdict: 'PASS', notes: 'FIXTURE' });
    expect(release(x).state).toBe('RELEASE_READY');
    x.clock.advance(60_000);
    rights(x, 'ev-back', 'rc-music', 'REVOKE', backdated);
    expect(release(x).staleApproval).toContain('STALE_APPROVAL_RIGHTS_CHANGED');
  });
  it('R1-A04c expired rights: an EXPIRE effective in the future applies only from its timestamp; expiry before RENDER blocks it', async () => {
    const x = setup();
    rights(x, 'ev-exp', 'rc-voice', 'EXPIRE', new Date(x.clock.nowMs() + 3_600_000).toISOString());
    request(x);
    await drainProduction(x.svc, x.clock);
    const m = x.svc.production.status(x.owner, WS, PILOT, 'r1').master;
    expect(m, 'a future EXPIRE must not block the render before its effective time').not.toBeNull();
    x.svc.production.recordHumanReview(x.owner, WS, PILOT, 'r1', { artifactId: m!.id, verdict: 'PASS', notes: 'FIXTURE' });
    expect(release(x).state).toBe('RELEASE_READY');
    x.clock.advance(2 * 3_600_000);
    expect(release(x).rightsPending).toContain('RECEIPT_rc-voice_EXPIRED');
    expect(release(x).staleApproval).toContain('STALE_APPROVAL_RIGHTS_CHANGED');
    const y = setup();
    rights(y, 'ev-exp', 'rc-voice', 'EXPIRE', new Date(y.clock.nowMs() + 1_000).toISOString());
    request(y);
    await stepUntil(y, done(y, 'VALIDATE'));
    y.clock.advance(5_000);
    await drainProduction(y.svc, y.clock);
    expect(stage(y, 'RENDER').job!.reason).toContain('RECEIPT_rc-voice_EXPIRED');
  });
  it('R1-A04d changed asset hash: a receipt bound to other bytes than the sealed scene file blocks RENDER; a supersession to other bytes makes the release stale; same-bytes supersession keeps it', async () => {
    const x = setup({ footageSha: sha256Hex(Buffer.from('OTHER-BYTES')) });
    request(x);
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'RENDER').job!.reason).toMatch(/^RIGHTS_INVALID: .*RECEIPT_rc-footage_ASSET_HASH_CHANGED/);
    const y = setup();
    request(y);
    await drainProduction(y.svc, y.clock);
    const m = y.svc.production.status(y.owner, WS, PILOT, 'r1').master!;
    y.svc.production.recordHumanReview(y.owner, WS, PILOT, 'r1', { artifactId: m.id, verdict: 'PASS', notes: 'FIXTURE' });
    y.svc.production.addAssetReceipt(y.owner, WS, PILOT, rcpt('rc-footage-same', 'FOOTAGE', sha256Hex(Buffer.from(FOOTAGE))));
    y.svc.production.addAssetReceipt(y.owner, WS, PILOT, rcpt('rc-footage-new', 'FOOTAGE', sha256Hex(Buffer.from('NEW-FOOTAGE'))));
    expect(await code(() => rights(y, 'ev-bad', 'rc-footage', 'SUPERSEDE', y.clock.nowIso(), 'rc-music'))).toBe('VALIDATION_FAILED'); // other kind
    rights(y, 'ev-s1', 'rc-footage', 'SUPERSEDE', '2026-01-01T00:00:00.000Z', 'rc-footage-same'); // effective before the review
    expect(release(y).state).toBe('RELEASE_READY');
    y.clock.advance(1_000);
    rights(y, 'ev-s2', 'rc-footage-same', 'SUPERSEDE', y.clock.nowIso(), 'rc-footage-new');
    expect(release(y).rightsPending).toContain('RECEIPT_rc-footage_ASSET_HASH_CHANGED');
    expect(release(y).flags.RELEASE_READY).toBe(false);
  });
  it('R1-A04e render success is not publish authorization; rights events are owner-only, validated and append-only', async () => {
    const x = setup();
    request(x);
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'RENDER').job!.state).toBe('SUCCEEDED');
    expect(stage(x, 'REVIEW_READY').job!.state).toBe('SUCCEEDED');
    const rel = release(x);
    expect(rel.state).toBe('HUMAN_PLAYBACK_PENDING');
    expect(rel.flags.RELEASE_READY).toBe(false);
    expect(rel.publishing).toMatch(/^NONE/);
    expect(x.svc.db.get<{ n: number }>('SELECT count(*) AS n FROM publish_intents')!.n).toBe(0);
    expect(x.svc.db.get<{ n: number }>('SELECT count(*) AS n FROM runs WHERE include_publish = 1')!.n).toBe(0);
    const ev = { eventId: 'ev-a', targetReceiptId: 'rc-voice', action: 'REVOKE', effectiveAt: x.clock.nowIso(), reason: 'agent attempt' };
    expect(await code(() => x.svc.production.recordRightsEvent(agentPrincipal(), WS, PILOT, ev))).not.toBe('NO_ERROR');
    expect(await code(() => x.svc.production.recordRightsEvent(x.owner, WS, PILOT, { ...ev, action: 'DELETE' }))).toBe('VALIDATION_FAILED');
    expect(await code(() => x.svc.production.recordRightsEvent(x.owner, WS, PILOT, { ...ev, effectiveAt: 'tomorrow' }))).toBe('VALIDATION_FAILED');
    expect(await code(() => x.svc.production.recordRightsEvent(x.owner, WS, PILOT, { ...ev, targetReceiptId: 'nope' }))).toBe('NOT_FOUND');
    x.svc.production.recordRightsEvent(x.owner, WS, PILOT, ev);
    expect(await code(() => x.svc.production.recordRightsEvent(x.owner, WS, PILOT, ev))).toBe('CONFLICT');
    expect(x.svc.production.listRightsEvents(x.owner, WS, PILOT)).toHaveLength(1);
  });
});

// ------------------------------------------------------------------------------------------------------------------
type Lock = { holder: string; expiresAt: string; job?: { ws: string; ch: string; jobId: string; fence: number }; owner?: Record<string, unknown> } | null;
const writeLock = (x: X, v: Lock) =>
  x.svc.db.run('INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES (?,?,?,?) ON CONFLICT(workspace_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at', [WS, 'production.render_lock', JSON.stringify(v), x.clock.nowIso()]);
const lockOf = (x: X) => x.svc.production.renderLock() as Lock;
const sleeper = (): ChildProcess => {
  const p = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true });
  cleanups.push(() => p.kill());
  return p;
};
const waitFor = async (cond: () => boolean, ms: number) => {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  return cond();
};
const orphanLock = (x: X, owner: Record<string, unknown>): Lock => ({
  holder: 'ws-main/a4-pilot/gone#1', expiresAt: new Date(x.clock.nowMs() + 600_000).toISOString(), job: { ws: WS, ch: PILOT, jobId: 'job-that-is-not-running', fence: 1 },
  owner: { attemptId: 'r0/attempt-1', host: os.hostname(), workerPid: 999_999, fence: 1, state: 'RUNNING', proc: null, since: x.clock.nowIso(), ...owner },
});

describe('R1-A05 render ownership, orphan reconcile, fencing', () => {
  it('R1-A05a LIVE: worker process hard-killed mid-render leaves child+grandchild; reconcile kills ONLY that verified tree; the retry renders once', async () => {
    const x = setup();
    request(x);
    await stepUntil(x, done(x, 'VALIDATE'));
    const w = spawn(process.execPath, [path.join(REPO, 'tests', 'integration', 'fixtures', 'prod-render-worker.ts'), '--data', x.dataDir, '--now', x.clock.nowIso(), '--worker', 'w-crash'], { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    cleanups.push(() => w.kill());
    let err = '';
    w.stderr!.on('data', (d) => (err += d));
    const ok = await waitFor(() => !!(lockOf(x)?.owner as { proc?: { startTime?: string } } | undefined)?.proc?.startTime, 45_000);
    expect(ok, `worker never recorded its render process: ${err.slice(-400)}`).toBe(true);
    const own = lockOf(x)!.owner as { proc: { pid: number }; attemptId: string; host: string };
    expect(own.host).toBe(os.hostname());
    const [rid, att] = own.attemptId.split('/') as [string, string];
    const pidsFile = path.join(x.svc.production.mediaRoot, WS, PILOT, '_production', rid, 'render', att, 'out', 'master.mp4.pids');
    expect(await waitFor(() => fs.existsSync(pidsFile), 10_000)).toBe(true);
    const [child, grand] = fs.readFileSync(pidsFile, 'utf8').split(' ').map(Number) as [number, number];
    expect(child).toBe(own.proc.pid);
    cleanups.push(() => { for (const p of [child, grand]) try { process.kill(p); } catch { /* gone */ } });
    // holder live: nothing is killed, the lock is busy (no duplicate heavy render)
    expect(x.svc.production.reconcileOrphanRenders().action).toBe('HOLDER_LIVE');
    expect([pidAlive(child), pidAlive(grand)]).toEqual([true, true]);
    // hard worker death: the engine tree survives as orphans
    w.kill('SIGKILL');
    await new Promise((r) => w.once('exit', r));
    expect([pidAlive(child), pidAlive(grand)]).toEqual([true, true]);
    x.clock.advance(120_000); // lease expired
    const r = x.svc.production.reconcileOrphanRenders();
    expect(r).toMatchObject({ action: 'KILLED_VERIFIED', refused: false });
    expect(await waitFor(() => !pidAlive(child) && !pidAlive(grand), 10_000)).toBe(true);
    expect(lockOf(x)).toBeNull();
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'RENDER').job!.state).toBe('SUCCEEDED');
    expect(acceptedCount(x, 'RENDER')).toBe(1);
    expect(x.svc.production.status(x.owner, WS, PILOT, 'r1').master!.version).toBe(1);
    expect(x.svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM audit_events WHERE action = 'production.render.orphan_reconcile'`)!.n).toBeGreaterThanOrEqual(1);
  }, 120_000);
  it('R1-A05b FIXTURE: a live pid whose start time differs (pid reuse) is never killed; the lock is released', async () => {
    const x = setup();
    const p = sleeper();
    expect(await waitFor(() => !!p.pid && pidAlive(p.pid), 5_000)).toBe(true);
    writeLock(x, orphanLock(x, { proc: { pid: p.pid, startTime: 'win-ticks:1' } }));
    expect(x.svc.production.reconcileOrphanRenders()).toMatchObject({ action: 'PID_REUSED', refused: false });
    expect(pidAlive(p.pid!)).toBe(true);
    expect(lockOf(x)).toBeNull();
  });
  it('R1-A05c FIXTURE: unknown ownership (other host / unrecorded start time) is refused: no kill, RENDER BLOCKED until the owner clears it', async () => {
    const x = setup();
    const p = sleeper();
    expect(await waitFor(() => !!p.pid && pidAlive(p.pid), 5_000)).toBe(true);
    writeLock(x, orphanLock(x, { proc: { pid: p.pid, startTime: null } }));
    expect(x.svc.production.reconcileOrphanRenders()).toMatchObject({ action: 'UNKNOWN_OWNERSHIP', refused: true });
    writeLock(x, orphanLock(x, { host: 'another-host', proc: { pid: p.pid, startTime: 'win-ticks:1' } }));
    expect(x.svc.production.reconcileOrphanRenders()).toMatchObject({ action: 'UNKNOWN_OWNERSHIP', refused: true });
    expect(pidAlive(p.pid!)).toBe(true);
    request(x);
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'RENDER').job!.state).toBe('BLOCKED');
    expect(stage(x, 'RENDER').job!.reason).toMatch(/^RENDER_OWNERSHIP_UNKNOWN/);
    expect(x.engine.calls.render).toBe(0);
    expect(await code(() => x.svc.production.clearRenderOwnership(agentPrincipal(), { confirm: true, note: 'x' }))).not.toBe('NO_ERROR');
    expect(await code(() => x.svc.production.clearRenderOwnership(x.owner, { confirm: false, note: 'x' }))).toBe('VALIDATION_FAILED');
    x.svc.production.clearRenderOwnership(x.owner, { confirm: true, note: 'verified by hand: no render running' });
    x.svc.production.retry(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'RENDER').job!.state).toBe('SUCCEEDED');
    expect(acceptedCount(x, 'RENDER')).toBe(1);
  });
  it('R1-A05d FIXTURE: owner worker died before spawning (no process recorded) => GONE; a dead recorded pid => GONE; neither kills anything', async () => {
    const x = setup();
    writeLock(x, orphanLock(x, { state: 'SPAWNING', proc: null, workerPid: 999_999 }));
    expect(x.svc.production.reconcileOrphanRenders().action).toBe('GONE');
    writeLock(x, orphanLock(x, { proc: { pid: 999_999, startTime: 'win-ticks:1' } }));
    expect(x.svc.production.reconcileOrphanRenders().action).toBe('GONE');
    expect(lockOf(x)).toBeNull();
    expect(x.svc.production.reconcileOrphanRenders().action).toBe('NONE');
  });
});
