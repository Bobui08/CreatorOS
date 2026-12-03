// D3 simulated end-to-end fixture. Evidence class: FIXTURE_VERIFIED (+ one NATIVE_LOCAL_VERIFIED render hash on Windows).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AgentRouter, CheckpointStore, fakeProvider } from '../router/router.ts';
import { TASK_SCHEMA, type TaskEnvelope } from '../router/contracts.ts';
import { digest, sha256, sha256File, tmpDir, writeAtomic } from '../lib/util.ts';
import { sealAuthorization, gate, FakePlatform, Publisher, mockSnapshot, type Release, type Platform } from './domain.ts';
import { zonedToUtc, wall, tick, validPublishAt, type Slot } from './time.ts';

const NY = 'America/New_York', HCM = 'Asia/Ho_Chi_Minh';
const NOW = Date.parse('2026-12-05T03:00:00Z'); // fake clock
const RENDER = path.join(import.meta.dirname, '..', 'render-probe', 'out-9x16.mp4');
// Review F-14: tests write traces to spikes/.tmp; evidence is written only when WR_WRITE_EVIDENCE=1 (deliberate capture).
const EVIDENCE = process.env.WR_WRITE_EVIDENCE === '1'
  ? path.join(import.meta.dirname, '..', '..', 'docs', 'wr-01', 'a0', 'evidence', 'e2e_fixture_run.json')
  : path.join(import.meta.dirname, '..', '.tmp', 'e2e_fixture_run.json');

function baseAuth(over = {}) {
  return sealAuthorization({
    approvalId: 'apr-2026-12-r1', actor: 'owner-cli', workspaceId: 'ws-1', channelId: 'work-rewired',
    accounts: { youtube: 'UC_FAKE_WR', facebook: 'PAGE_FAKE_WR', tiktok: 'TT_FAKE_WR' },
    planRevision: 1, planDigest: digest({ plan: 'pilot-2026-12-07..2027-01-05', rev: 1 }),
    windowStartUtc: Date.parse('2026-12-07T05:00:00Z'), windowEndUtc: Date.parse('2027-01-06T05:00:00Z'),
    platforms: ['youtube', 'facebook', 'tiktok'] as Platform[], formats: ['short-9x16'], maxPostsPerDay: 1,
    claimTypes: ['tool-demo-with-recording', 'opinion'], monetization: ['none'], policyVersion: 'wr-policy/0.1', budgetUsd: 0 as const, ...over,
  });
}

test('D3 full fixture flow: topic -> router fallback -> real render hash -> QA -> 3 variants -> fake publish -> retry -> reconcile -> analytics', async () => {
  const trace: Record<string, unknown> = { clockUtc: new Date(NOW).toISOString(), evidenceClass: 'FIXTURE_VERIFIED' };
  // 1. mock research evidence
  const evidence = [{ url: 'https://example.invalid/fixture-source', retrievedAt: '2026-12-05T02:00:00Z', region: 'US', metric: { name: 'fixture_interest', value: null, reason: 'FIXTURE_NO_LIVE_SOURCE' } }];
  trace.research = { topic: 'Free local AI voice-over for creators', evidence, evidenceClass: 'FIXTURE' };

  // 2. neutral agent contract + failover (Claude quota -> Antigravity)
  const root = tmpDir('e2e');
  const router = new AgentRouter(new Map([['claude', fakeProvider('claude', ['quota'])], ['antigravity', fakeProvider('antigravity', ['success'])], ['codex', fakeProvider('codex', ['success'])]]), new CheckpointStore(path.join(root, 'cp')), path.join(root, 'runs'));
  const task: TaskEnvelope = { schemaVersion: TASK_SCHEMA, workspaceId: 'ws-1', channelId: 'work-rewired', runId: 'run-e2e', taskId: 'script-c001', stage: 'script', role: 'script_director', inputs: [{ path: 'research.json', sha256: digest(evidence) }], expectedOutput: { schemaId: 'wr.script/0.1', file: 'script.json' }, permittedTools: ['Read'], network: 'none', providerPreferences: ['claude', 'antigravity', 'codex'], deadlineMs: 15000, maxAttempts: 6, budget: { maxIncrementalUsd: 0 }, dependencies: [] };
  const sr = await router.route(task);
  assert.equal(sr.status, 'SUCCEEDED'); assert.equal(sr.provider, 'antigravity');
  trace.agent = { status: sr.status, provider: sr.provider, attempts: sr.attempts.map((a) => `${a.provider}:${a.errorClass ?? 'OK'}`), output: sr.outputs[0].sha256 };

  // 3. render: real local LumReels synthetic render if present (Windows evidence), else fixture hash
  const assetSha = fs.existsSync(RENDER) ? sha256File(RENDER) : sha256('fixture-asset');
  trace.qa = { technical: 'FIXTURE_PASS (ffprobe of probe ok; HyperFrames lint reported 1 error, see QA_REPORT)', semantic: 'FIXTURE_PASS (no real reviewer)' };
  trace.render = { file: fs.existsSync(RENDER) ? 'spikes/render-probe/out-9x16.mp4' : null, sha256: assetSha, evidenceClass: fs.existsSync(RENDER) ? 'NATIVE_LOCAL_VERIFIED(windows)' : 'FIXTURE' };

  // 4. QA (technical from ffprobe evidence; semantic = fixture reviewer) and 3 platform variants
  const variants = {
    youtube: { title: 'I replaced paid voice-over with a free local AI', description: 'Real test on my laptop. #Shorts', tags: ['ai tools', 'creator workflow'], containsSyntheticMedia: true, madeForKids: false, privacy: 'private' },
    facebook: { caption: 'Free local AI voice-over — real test, no paid API.', aiLabel: true },
    tiktok: { caption: 'Free local AI voice-over test #aitools', aigc: true, commercialContent: false, privacy: 'SELF_ONLY' },
  };
  const metadataSha256 = Object.fromEntries(Object.entries(variants).map(([k, v]) => [k, digest(v)])) as Release['metadataSha256'];
  const auth = baseAuth();
  const release: Release = { workspaceId: 'ws-1', channelId: 'work-rewired', logicalContentId: 'c-001', slot: '2026-12-07', planRevision: 1, planDigest: auth.planDigest, format: 'short-9x16', claimType: 'tool-demo-with-recording', assetSha256: assetSha, metadataSha256, qaTechnical: 'PASS', qaSemantic: 'PASS', rights: 'CLEAR', authDigest: auth.digest };
  trace.releaseManifestDigest = digest(release);

  // 5. publish: YouTube native schedule OK, Facebook transient then OK, TikTok manual
  const slotNY = zonedToUtc('2026-12-07T09:00', NY);
  assert.equal(slotNY.status, 'OK');
  const at = slotNY.utcMs!;
  assert.ok(validPublishAt(at, NOW));
  const yt = new FakePlatform('youtube', { upload: true, nativeSchedule: true }, ['ok']);
  const fb = new FakePlatform('facebook', { upload: true, nativeSchedule: true }, ['transient', 'ok']);
  const tt = new FakePlatform('tiktok', { upload: false, nativeSchedule: false }, ['ok']);
  const pub = new Publisher(new Map([['youtube', yt], ['facebook', fb], ['tiktok', tt]] as const));
  const r1 = (['youtube', 'facebook', 'tiktok'] as Platform[]).map((p) => pub.publish(release, auth, { platform: p, accountId: auth.accounts[p]!, publishAtUtc: at }, NOW));
  assert.deepEqual(r1.map((p) => p.state), ['REMOTE_SCHEDULED', 'FAILED_RETRYABLE', 'MANUAL_REQUIRED']);
  // retry everything: only facebook actually calls the platform again
  const r2 = (['youtube', 'facebook', 'tiktok'] as Platform[]).map((p) => pub.publish(release, auth, { platform: p, accountId: auth.accounts[p]!, publishAtUtc: at }, NOW));
  assert.deepEqual(r2.map((p) => p.state), ['REMOTE_SCHEDULED', 'REMOTE_SCHEDULED', 'MANUAL_REQUIRED']);
  assert.equal(yt.calls, 1); assert.equal(fb.calls, 2); assert.equal(tt.calls, 0);
  trace.publish = r2.map((p) => ({ platform: p.target.platform, state: p.state, remoteId: p.remoteId ?? null, receipts: p.receipts }));
  trace.schedule = { slotLocalNY: '2026-12-07T09:00', utc: new Date(at).toISOString(), displayHCM: wall(at, HCM) };

  // 6. mock analytics with null+reason
  const snap = mockSnapshot('youtube', r2[0].remoteId!, '24h');
  assert.equal(snap.metrics.countryUS_share.value, null);
  trace.analytics = snap;
  writeAtomic(EVIDENCE, JSON.stringify(trace, null, 2));
});

test('D3-B gates: wrong account, expired approval, failed/unknown QA, plan revision change, agent-minted approval, tamper, rights, frequency', () => {
  const auth = baseAuth();
  const r: Release = { workspaceId: 'ws-1', channelId: 'work-rewired', logicalContentId: 'c-002', slot: 's', planRevision: 1, planDigest: auth.planDigest, format: 'short-9x16', claimType: 'opinion', assetSha256: 'a', metadataSha256: { youtube: 'm' }, qaTechnical: 'PASS', qaSemantic: 'PASS', rights: 'CLEAR', authDigest: auth.digest };
  const t = { platform: 'youtube' as Platform, accountId: 'UC_FAKE_WR', publishAtUtc: Date.parse('2026-12-08T14:00:00Z') };
  assert.deepEqual(gate(r, auth, t, NOW, 0), []);
  assert.ok(gate(r, auth, { ...t, accountId: 'UC_SOMEONE_ELSE' }, NOW, 0).includes('WRONG_ACCOUNT'));
  assert.ok(gate(r, auth, t, Date.parse('2027-02-01T00:00:00Z'), 0).includes('OUTSIDE_APPROVED_WINDOW'));
  assert.ok(gate({ ...r, qaSemantic: 'FAIL' }, auth, t, NOW, 0).includes('QA_NOT_PASSED'));
  assert.ok(gate({ ...r, qaTechnical: 'UNKNOWN' }, auth, t, NOW, 0).includes('QA_NOT_PASSED'));
  assert.ok(gate({ ...r, planRevision: 2 }, auth, t, NOW, 0).includes('PLAN_REVISION_CHANGED'));
  const agentAuth = baseAuth({ actor: 'agent' });
  assert.ok(gate({ ...r, authDigest: agentAuth.digest }, agentAuth, t, NOW, 0).includes('APPROVAL_NOT_FROM_OWNER'));
  const tampered = Object.freeze({ ...auth, maxPostsPerDay: 99 });
  assert.ok(gate(r, tampered, t, NOW, 0).includes('APPROVAL_TAMPERED'));
  const rev2 = baseAuth({ planRevision: 2, planDigest: digest({ rev: 2 }) });
  assert.ok(gate(r, rev2, t, NOW, 0).includes('RELEASE_NOT_BOUND_TO_THIS_APPROVAL'), 'plan edit revokes old authorization binding');
  assert.ok(gate({ ...r, rights: 'UNCLEAR' }, auth, t, NOW, 0).includes('RIGHTS_UNCLEAR'));
  assert.ok(gate(r, auth, t, NOW, 1).includes('FREQUENCY_LIMIT'));
  assert.ok(gate({ ...r, claimType: 'income-claim' }, auth, t, NOW, 0).includes('CLAIM_TYPE_NOT_APPROVED'));
  assert.ok(gate({ ...r, channelId: 'test-channel' }, auth, t, NOW, 0).includes('WRONG_CHANNEL'));
});

test('D3-C crash/timeout after remote accepted upload -> RECONCILE_REQUIRED, no duplicate, reconcile adopts remote id', () => {
  const auth = baseAuth();
  const r: Release = { workspaceId: 'ws-1', channelId: 'work-rewired', logicalContentId: 'c-003', slot: 's3', planRevision: 1, planDigest: auth.planDigest, format: 'short-9x16', claimType: 'opinion', assetSha256: 'a', metadataSha256: { youtube: 'm' }, qaTechnical: 'PASS', qaSemantic: 'PASS', rights: 'CLEAR', authDigest: auth.digest };
  const yt = new FakePlatform('youtube', { upload: true, nativeSchedule: true }, ['ambiguous-timeout', 'ok']);
  const pub = new Publisher(new Map([['youtube', yt]] as const));
  const t = { platform: 'youtube' as Platform, accountId: 'UC_FAKE_WR', publishAtUtc: Date.parse('2026-12-09T14:00:00Z') };
  assert.equal(pub.publish(r, auth, t, NOW).state, 'RECONCILE_REQUIRED');
  assert.equal(pub.publish(r, auth, t, NOW).state, 'RECONCILE_REQUIRED', 'held, not blindly retried');
  assert.equal(yt.calls, 1);
  const changed = pub.reconcile();
  assert.equal(changed[0].state, 'REMOTE_SCHEDULED'); assert.equal(yt.uploadsFor(changed[0].marker), 1, 'exactly one remote object (fake CAN duplicate)');
  // control: the fake really duplicates on a blind second upload, so the assertion above is discriminating
  yt.upload(changed[0].marker, 'UC_FAKE_WR', null); assert.equal(yt.uploadsFor(changed[0].marker), 2);
});

test('D3-D auth failure -> AUTH_REQUIRED; emergency stop blocks new writes but lists remote schedules that still go live', () => {
  const auth = baseAuth();
  const mk = (id: string): Release => ({ workspaceId: 'ws-1', channelId: 'work-rewired', logicalContentId: id, slot: id, planRevision: 1, planDigest: auth.planDigest, format: 'short-9x16', claimType: 'opinion', assetSha256: 'a', metadataSha256: { youtube: 'm', facebook: 'm' }, qaTechnical: 'PASS', qaSemantic: 'PASS', rights: 'CLEAR', authDigest: auth.digest });
  const yt = new FakePlatform('youtube', { upload: true, nativeSchedule: true }, ['ok']);
  const fb = new FakePlatform('facebook', { upload: true, nativeSchedule: true }, ['auth']);
  const pub = new Publisher(new Map([['youtube', yt], ['facebook', fb]] as const));
  const at = Date.parse('2026-12-10T14:00:00Z');
  assert.equal(pub.publish(mk('c-10'), auth, { platform: 'facebook', accountId: 'PAGE_FAKE_WR', publishAtUtc: at }, NOW).state, 'AUTH_REQUIRED');
  assert.equal(pub.publish(mk('c-11'), auth, { platform: 'youtube', accountId: 'UC_FAKE_WR', publishAtUtc: at }, NOW).state, 'REMOTE_SCHEDULED');
  const outstanding = pub.stop();
  assert.equal(outstanding.length, 1); assert.match(outstanding[0].warning, /STILL GO LIVE/);
  assert.equal(pub.publish(mk('c-12'), auth, { platform: 'youtube', accountId: 'UC_FAKE_WR', publishAtUtc: at }, NOW).state, 'BLOCKED');
  assert.equal(yt.calls, 1);
});

test('D3-E unsupported native schedule is BLOCKED, not silently posted now', () => {
  const auth = baseAuth();
  const r: Release = { workspaceId: 'ws-1', channelId: 'work-rewired', logicalContentId: 'c-20', slot: 's', planRevision: 1, planDigest: auth.planDigest, format: 'short-9x16', claimType: 'opinion', assetSha256: 'a', metadataSha256: { facebook: 'm' }, qaTechnical: 'PASS', qaSemantic: 'PASS', rights: 'CLEAR', authDigest: auth.digest };
  const fb = new FakePlatform('facebook', { upload: true, nativeSchedule: false }, ['ok']);
  const p = new Publisher(new Map([['facebook', fb]] as const)).publish(r, auth, { platform: 'facebook', accountId: 'PAGE_FAKE_WR', publishAtUtc: Date.parse('2026-12-10T14:00:00Z') }, NOW);
  assert.deepEqual(p.blockers, ['NATIVE_SCHEDULE_UNSUPPORTED']); assert.equal(fb.calls, 0);
});

test('T-01 timezone: NY DST gap/overlap, UTC and Asia/Ho_Chi_Minh display', () => {
  const winter = zonedToUtc('2026-12-07T09:00', NY);
  assert.equal(new Date(winter.utcMs!).toISOString(), '2026-12-07T14:00:00.000Z');
  assert.equal(wall(winter.utcMs!, HCM), '2026-12-07T21:00');
  const summer = zonedToUtc('2027-06-07T09:00', NY);
  assert.equal(new Date(summer.utcMs!).toISOString(), '2027-06-07T13:00:00.000Z');
  assert.equal(zonedToUtc('2027-03-14T02:30', NY).status, 'NONEXISTENT', 'spring-forward gap must not be scheduled');
  const fall = zonedToUtc('2027-11-07T01:30', NY);
  assert.equal(fall.status, 'AMBIGUOUS'); assert.equal(fall.candidates.length, 2);
  assert.equal(new Date(fall.utcMs!).toISOString(), '2027-11-07T05:30:00.000Z', 'earliest (EDT) chosen, flagged');
  // month/year boundary across zones
  assert.equal(wall(Date.parse('2026-12-31T23:30:00Z'), HCM), '2027-01-01T06:30');
});

test('T-02 offline restart: missed beyond grace -> MISSED_SCHEDULE, no catch-up flood, remote schedules unaffected; pause runs nothing', () => {
  const now = Date.parse('2026-12-10T15:00:00Z');
  const slots: Slot[] = [
    { id: 'old1', utcMs: now - 5 * 3600_000, mode: 'LOCAL_QUEUED', state: 'LOCAL_QUEUED' },
    { id: 'old2', utcMs: now - 2 * 3600_000, mode: 'LOCAL_QUEUED', state: 'LOCAL_QUEUED' },
    { id: 'recentA', utcMs: now - 10 * 60_000, mode: 'LOCAL_QUEUED', state: 'LOCAL_QUEUED' },
    { id: 'recentB', utcMs: now - 5 * 60_000, mode: 'LOCAL_QUEUED', state: 'LOCAL_QUEUED' },
    { id: 'remote', utcMs: now + 3600_000, mode: 'REMOTE_SCHEDULED', state: 'REMOTE_SCHEDULED' },
  ];
  const paused = tick(structuredClone(slots), now, { paused: true });
  assert.deepEqual(paused.run, []);
  const r = tick(slots, now, { graceMs: 30 * 60_000, maxPerTick: 1 });
  assert.deepEqual(r.missed, ['old1', 'old2']); assert.deepEqual(r.run, ['recentA']); assert.deepEqual(r.remoteWillGoLive, ['remote']);
  assert.equal(validPublishAt(now - 1000, now), false, 'never a past publishAt');
});
