/**
 * WR-01.A5 publishing stress (local, FIXTURE only: fixture adapters + in-memory FixtureRemote, fake keychain, no network).
 * For each seed, 2 channels x 25 contents: work-rewired has YouTube+Facebook+TikTok, bep-nha has YouTube+Facebook, so
 * there are 125 publish jobs (>= 120), each with its own owner approval bound to an exact manifest/master.
 *  - Phase A burst: the 125 publish jobs are claimed by 10 OS processes x 3 claimer identities (30 competing claimers,
 *    each with its own SQLite connection), released by a file barrier. Claim only.
 *  - Phase B dispatch: seeded faults per destination:
 *    - YouTube: ok / NOT_SENT at init / ambiguous after the bytes were accepted / quotaExceeded;
 *    - Facebook: ok / NOT_SENT at start / ambiguous after finish was applied;
 *    - TikTok: manual.
 *    A competing worker re-dispatches with a stale fence after every 4th job. The service is closed and reopened mid-run
 *    (restart). Then retry RETRYABLE, reconcile UNKNOWN_REMOTE_STATE and re-dispatch everything once more.
 * Invariants:
 *  - remote objects per channel/platform == verified destinations (no duplicate post, nothing lost);
 *  - every ambiguous destination reconciled without a re-upload;
 *  - quota refusals BLOCKED (never retried);
 *  - TikTok never automated;
 *  - one approval consumption per dispatched intent;
 *  - stale fences never upload;
 *  - no fixture token in DB rows or recorded requests.
 * Writes publishing_a5_stress_<seed>.json (+ summary) to .tmp/runs/a5-publishing-stress-<id>/ (or --out). Exit 1 on violation.
 *   node tests/stress/publishing-a5-stress.ts [--seeds 11,23,37]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { acquireHeavyLock } from '../heavy-lock.ts';
import { digest, type Authorization, type MasterRef, type MetadataManifest, type Platform } from '@wr/contracts';
import { claimNext, createRun, enqueueJob, FakeClock, FakeKeychain, newId, OwnerAuthority } from '@wr/core';
import { AppService } from '@wr/service';
import { scope } from '@wr/storage';
import {
  ambiguous, approveRelease, buildManifest, dispatchA5, ENDPOINTS, FacebookAdapter, FixtureRemote, FixtureTransport, getIntent, humanPlaybackDigest, notSent, PublisherSpool, reconcileA5,
  recordHumanPlayback, TikTokAdapter, upsertIntent, YouTubeAdapter, ytError, type A5DispatchInput, type ChannelPolicy,
} from '@wr/publishing';
import { WORK_REWIRED, FIXTURE_CHANNEL_B } from '@wr/testing';
import { fixturePlan } from '@wr/planner';
import { resolveOutDir } from '../run-dir.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BURST = path.join(ROOT, 'tests', 'stress', 'production-claim-burst.ts');
const OUT = resolveOutDir('a5-publishing-stress');
const argv = process.argv.slice(2);
const SEEDS = (argv.includes('--seeds') ? argv[argv.indexOf('--seeds') + 1]! : '11,23,37').split(',').map(Number);
const WS = 'ws-main';
const N = 25;
const SCHED = '2026-12-20T23:00:00Z';
const CH = [
  { ch: 'work-rewired', dests: ['youtube', 'facebook', 'tiktok'] as Platform[], acct: { youtube: 'wr-yt', facebook: 'wr-fb', tiktok: 'wr-tt' } as Record<Platform, string>, yt: 'UCfixtureWorkRewired00001', fb: '100000000000001' },
  { ch: 'bep-nha-fixture', dests: ['youtube', 'facebook'] as Platform[], acct: { youtube: 'b-yt', facebook: 'b-fb', tiktok: '' } as Record<Platform, string>, yt: 'UCfixtureBepNha0000000001', fb: '100000000000002' },
];
const rng = (seed: number) => {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const run = (args: string[]) =>
  new Promise<{ code: number | null; out: string; err: string }>((res) => {
    const c = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    c.stdout!.on('data', (d) => (out += d));
    c.stderr!.on('data', (d) => (err += d));
    c.on('close', (code) => res({ code, out, err: err.slice(-1500) }));
  });
const policy = (c: (typeof CH)[number]): ChannelPolicy => ({
  workspaceId: WS, channelId: c.ch, locale: 'en-US', timezone: 'America/New_York', youtube: { categoryId: '28', defaultTags: ['fixture'] }, facebook: { pageId: c.fb }, tiktok: { defaultHashtags: ['#fixture'] },
  allowedUrlHosts: [], affiliateDisclosureText: 'As an affiliate I may earn from qualifying purchases.', syntheticDisclosureText: 'This video contains AI-generated media.', paidPromotionDisclosureText: 'Includes paid promotion.',
});

async function once(seed: number) {
  const rand = rng(seed);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wr-a5stress-${seed}-`));
  const media = path.join(dir, 'media');
  fs.mkdirSync(media);
  const clock = new FakeClock(new Date(Date.now() - 60_000).toISOString()); // the claim-burst processes use the system clock
  let svc = new AppService({ dataDir: dir, clock, withOwnerAuthority: true });
  const authority = OwnerAuthority.loadOrCreate(dir);
  const owner = authority.mintOwner('stress-owner');
  const o0 = svc.ownerPrincipal();
  svc.createChannel(o0, WS, WORK_REWIRED.channel, WORK_REWIRED.brand, [{ id: 'wr-yt', platform: 'youtube', displayName: 'YT' }, { id: 'wr-fb', platform: 'facebook', displayName: 'FB' }, { id: 'wr-tt', platform: 'tiktok', displayName: 'TT' }]);
  svc.createChannel(o0, WS, FIXTURE_CHANNEL_B.channel, FIXTURE_CHANNEL_B.brand, [{ id: 'b-yt', platform: 'youtube', displayName: 'YT' }, { id: 'b-fb', platform: 'facebook', displayName: 'FB' }]);
  const planAuth: Record<string, Authorization> = {};
  for (const c of CH) {
    const pl = svc.proposePlan(o0, WS, c.ch, 'plan-s', fixturePlan({ timezone: c.ch === 'work-rewired' ? 'America/New_York' : 'Asia/Ho_Chi_Minh', start: '2026-12-20', days: 1, platforms: c.dests, pillar: 'stress', topicPrefix: 'Stress' }));
    planAuth[c.ch] = svc.approvePlan(o0, WS, c.ch, 'plan-s', pl.version) as Authorization;
  }
  const spool = new PublisherSpool(path.join(dir, 'publisher-spool'));
  const keychain = new FakeKeychain();
  const remotes: Record<string, FixtureRemote> = {};
  const transports: Record<string, FixtureTransport> = {};
  const adapters = { youtube: new YouTubeAdapter(), facebook: new FacebookAdapter(), tiktok: new TikTokAdapter() };
  const work: Array<{ ch: string; d: Platform; input: A5DispatchInput; job: string }> = [];
  for (const [k, c] of CH.entries()) {
    const s = scope(WS, c.ch);
    remotes[c.ch] = new FixtureRemote({ seed: `s${seed}-${k}`, startMs: clock.nowMs(), youtubeChannelId: c.yt, facebookPageId: c.fb });
    transports[c.ch] = new FixtureTransport({ remote: remotes[c.ch] });
    for (const d of c.dests) keychain.set(`wr/${WS}/${c.ch}/${d}/${c.acct[d]}`, `fixture-token-${seed}-${c.ch}-${d}`);
    for (let i = 0; i < N; i++) {
      const content = `c-${k}-${i}`;
      const bytes = Buffer.from(`stress master ${seed} ${c.ch} ${i} `.repeat(50));
      const mp = path.join(media, `${content}.mp4`);
      fs.writeFileSync(mp, bytes);
      const sha = createHash('sha256').update(bytes).digest('hex');
      spool.ingest(mp, { sha256: sha, bytes: bytes.length }, [media]);
      const master: MasterRef = { contentId: content, revision: 1, sha256: sha, bytes: bytes.length, durationSec: 40, width: 1080, height: 1920, label: 'FIXTURE' };
      const b = buildManifest(master, policy(c), { kind: 'FIXTURE', title: `Stress topic ${i}`, hook: `Stress topic ${i}`, beats: ['A step.'], cta: 'Follow.', claims: [{ text: 'Fixture claim', sourceIds: ['s1'] }], affiliate: null, paidPromotion: false, syntheticMedia: true, madeForKids: false },
        Object.fromEntries(c.dests.map((d) => [d, { scheduleUtc: SCHED }])));
      if (b.problems.length) throw new Error(`manifest problems: ${b.problems.join(',')}`);
      const m = b.manifest as MetadataManifest;
      const pb = recordHumanPlayback(svc.db, clock, authority, owner, s, sha, 'FIXTURE stress playback record');
      const runId = newId('run');
      createRun(svc.db, clock, s, { id: runId, planId: 'plan-s', planVersion: planAuth[c.ch]!.scope.planVersion, authorizationId: planAuth[c.ch]!.id, slotId: 'slot-s', scenario: {}, includePublish: true, createdBy: 'owner' });
      for (const d of c.dests) {
        const jobId = `${runId}-publish-${d}`;
        enqueueJob(svc.db, clock, s, { id: jobId, runId, kind: 'publish', destination: d, sideEffect: true, maxAttempts: 6 });
        const dm = m.destinations.find((x) => x.meta.platform === d)!;
        const intent = upsertIntent(svc.db, clock, s, { contentId: content, destination: d, accountId: c.acct[d], slotId: `slot-${i}` }, dm.metaDigest);
        const ext = d === 'youtube' ? c.yt : d === 'facebook' ? c.fb : 'tiktok-manual';
        const approval = approveRelease(svc.db, clock, authority, owner, s, {
          workspaceId: WS, channelId: c.ch, contentId: content, contentRevision: 1, destination: d, accountId: c.acct[d], destinationExternalId: ext, masterSha256: sha, masterBytes: bytes.length, metadataDigest: dm.metaDigest,
          manifestDigest: digest(m), rightsDigest: 'd'.repeat(64), disclosure: m.disclosure, scheduleUtc: SCHED, timezone: 'America/New_York', planAuthorizationId: planAuth[c.ch]!.id, humanPlaybackDigest: humanPlaybackDigest(pb), approvalScope: 'SINGLE_POST', mode: 'FIXTURE',
        });
        work.push({ ch: c.ch, d, job: jobId, input: { intentId: intent.id, approval, manifest: m, rights: { digest: 'd'.repeat(64), status: 'CLEARED' }, account: { id: c.acct[d], platform: d, externalId: ext, credentialRef: `wr/${WS}/${c.ch}/${d}/${c.acct[d]}` }, planAuthorization: planAuth[c.ch]! } });
      }
    }
  }
  svc.close();
  // ---------- Phase A: 30 competing claimers in 10 processes ----------
  const barrier = path.join(dir, 'go');
  const ps = Array.from({ length: 10 }, (_, i) => run([BURST, path.join(dir, 'wr.db'), barrier, `p${i}`, '3', 'publish']));
  await sleep(2500);
  fs.writeFileSync(barrier, 'go');
  const res = await Promise.all(ps);
  const per = res.map((r) => (r.code === 0 ? JSON.parse(r.out.trim().split('\n').pop()!) : { prefix: '?', claimers: 0, claimed: [], busy: -1 }));
  const claims = per.flatMap((p) => p.claimed as Array<{ id: string; ch: string; fence: number; worker: string }>);
  const owners = new Map(claims.map((c) => [`${c.ch}/${c.id}`, c]));
  const violations: string[] = [];
  if (work.length < 120) violations.push(`only ${work.length} publish jobs`);
  if (claims.length !== work.length) violations.push(`burst: ${claims.length} claims != ${work.length} jobs`);
  if (owners.size !== claims.length) violations.push('burst: duplicate claims');
  if (per.reduce((n, p) => n + Number(p.claimers), 0) < 30) violations.push('burst: fewer than 30 claimers');
  if (res.some((x) => x.code !== 0)) violations.push(`burst: claimer failed ${res.map((x) => x.err).join(' | ').slice(0, 300)}`);
  // ---------- Phase B: dispatch with faults, stale-fence competitors, restart ----------
  svc = new AppService({ dataDir: dir, clock, withOwnerAuthority: true });
  const deps = (ch: string) => ({ db: svc.db, clock, authority, spool, keychain, transport: transports[ch]!, adapters });
  const plan: Record<string, string> = {};
  const outcomes: Record<string, number> = {};
  const bump = (k: string) => (outcomes[k] = (outcomes[k] ?? 0) + 1);
  let staleRefused = 0;
  for (const [n, w] of work.entries()) {
    if (n === Math.floor(work.length / 2)) {
      svc.close(); // restart mid-run: the remote keeps its state, the local DB is reopened
      svc = new AppService({ dataDir: dir, clock, withOwnerAuthority: true });
    }
    const own = owners.get(`${w.ch}/${w.job}`);
    if (!own) continue;
    const t = transports[w.ch]!;
    const r = rand();
    let fault = 'ok';
    if (w.d === 'youtube') {
      if (r < 0.15) (fault = 'not-sent'), t.script(ENDPOINTS.youtube.insert.op, notSent());
      else if (r < 0.35) (fault = 'ambiguous-after-upload'), t.script(ENDPOINTS.youtube.upload.op, { effect: 'REMOTE', respond: ambiguous('timeout after bytes accepted') });
      else if (r < 0.43) (fault = 'quota'), t.script(ENDPOINTS.youtube.insert.op, ytError(403, 'quotaExceeded'));
    } else if (w.d === 'facebook') {
      if (r < 0.15) (fault = 'not-sent'), t.script(ENDPOINTS.facebook.start.op, notSent());
      else if (r < 0.4) (fault = 'ambiguous-after-finish'), t.script(ENDPOINTS.facebook.finish.op, { effect: 'REMOTE', respond: ambiguous('timeout after finish') });
    }
    plan[w.input.intentId] = fault;
    const out = dispatchA5(deps(w.ch), scope(WS, w.ch), w.input, { id: w.job, fence: own.fence, worker: own.worker });
    bump(`${w.d}:${fault}->${out.kind}`);
    if (n % 4 === 0) {
      // competing worker with a stale fence (the claim it holds is not the live one)
      try {
        const o2 = dispatchA5(deps(w.ch), scope(WS, w.ch), w.input, { id: w.job, fence: own.fence + 7, worker: 'ghost' });
        if (o2.kind === 'VERIFIED') violations.push(`stale fence uploaded ${w.input.intentId}`);
        if (['ALREADY_VERIFIED', 'RECONCILE_REQUIRED', 'MANUAL_REQUIRED', 'BLOCKED', 'GATE_BLOCKED'].includes(o2.kind)) staleRefused++;
      } catch {
        staleRefused++;
      }
    }
  }
  // retry definite pre-send failures; reconcile ambiguous ones; then re-dispatch everything once more (must be no-ops)
  for (const w of work) {
    const i = getIntent(svc.db, scope(WS, w.ch), w.input.intentId);
    const own = owners.get(`${w.ch}/${w.job}`);
    if (!own) continue;
    if (i.state === 'LOCAL_QUEUED' && w.d !== 'tiktok') bump(`retry:${dispatchA5(deps(w.ch), scope(WS, w.ch), w.input, { id: w.job, fence: own.fence, worker: own.worker }).kind}`);
    else if (i.state === 'RECONCILE_REQUIRED') bump(`reconcile:${reconcileA5(deps(w.ch), scope(WS, w.ch), w.input).kind}`);
  }
  const before = Object.fromEntries(CH.map((c) => [c.ch, { youtube: remotes[c.ch]!.objectCount('youtube'), facebook: remotes[c.ch]!.objectCount('facebook') }]));
  for (const w of work) {
    const own = owners.get(`${w.ch}/${w.job}`);
    if (!own) continue;
    bump(`final-redispatch:${dispatchA5(deps(w.ch), scope(WS, w.ch), w.input, { id: w.job, fence: own.fence, worker: own.worker }).kind}`);
  }
  const after = Object.fromEntries(CH.map((c) => [c.ch, { youtube: remotes[c.ch]!.objectCount('youtube'), facebook: remotes[c.ch]!.objectCount('facebook') }]));
  if (JSON.stringify(before) !== JSON.stringify(after)) violations.push(`final re-dispatch created remote objects ${JSON.stringify({ before, after })}`);
  const states: Record<string, number> = {};
  for (const c of CH) {
    const rows = svc.db.all<{ destination: string; state: string; id: string }>('SELECT destination, state, id FROM publish_intents WHERE workspace_id = ? AND channel_id = ?', [WS, c.ch]);
    for (const r of rows) states[`${c.ch}/${r.destination}/${r.state}`] = (states[`${c.ch}/${r.destination}/${r.state}`] ?? 0) + 1;
    for (const d of ['youtube', 'facebook'] as const) {
      const verified = rows.filter((r) => r.destination === d && ['REMOTE_SCHEDULED', 'PUBLISHED'].includes(r.state)).length;
      if (after[c.ch]![d] !== verified) violations.push(`${c.ch}/${d}: ${after[c.ch]![d]} remote objects != ${verified} verified destinations`);
      const quota = rows.filter((r) => r.destination === d && plan[r.id] === 'quota');
      for (const q of quota) if (q.state !== 'BLOCKED') violations.push(`quota-refused ${q.id} ended ${q.state} (must stay BLOCKED)`);
      for (const r of rows.filter((x) => x.destination === d && plan[x.id] !== 'quota')) if (!['REMOTE_SCHEDULED', 'PUBLISHED'].includes(r.state)) violations.push(`${c.ch}/${d} ${r.id} (${plan[r.id]}) ended ${r.state}`);
    }
    if (rows.some((r) => r.destination === 'tiktok' && r.state !== 'LOCAL_QUEUED')) violations.push('tiktok intent changed state automatically');
  }
  const consumed = svc.db.all<{ intent_id: string }>(`SELECT intent_id FROM receipts WHERE kind = 'RELEASE_APPROVAL_USED'`).map((r) => r.intent_id);
  if (consumed.length !== new Set(consumed).size) violations.push('an approval was consumed twice');
  if (consumed.length !== work.filter((w) => w.d !== 'tiktok').length) violations.push(`consumed approvals ${consumed.length} != automated destinations`);
  const dump = JSON.stringify(svc.db.all('SELECT * FROM receipts')) + JSON.stringify(svc.db.all('SELECT * FROM publish_intents')) + JSON.stringify(Object.values(transports).map((t) => t.recorded));
  if (/fixture-token-/.test(dump)) violations.push('fixture token leaked into DB/requests');
  svc.close();
  for (const f of fs.readdirSync(path.join(dir, 'publisher-spool'))) fs.chmodSync(path.join(dir, 'publisher-spool', f), 0o666);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const r = { seed, publishJobs: work.length, burst: { processes: 10, competingClaimers: per.reduce((n, p) => n + Number(p.claimers), 0), claims: claims.length, duplicateClaims: claims.length - owners.size, exitCodes: res.map((x) => x.code) }, outcomes, staleFenceAttemptsRefused: staleRefused, remoteObjects: after, finalStates: states, consumedApprovals: consumed.length, violations };
  fs.writeFileSync(path.join(OUT, `publishing_a5_stress_${seed}.json`), JSON.stringify(r, null, 2));
  return r;
}

const lock = acquireHeavyLock('a5-publishing-stress');
try {
  const all = [];
  for (const s of SEEDS) {
    const r = await once(s);
    all.push({ seed: s, jobs: r.publishJobs, claims: r.burst.claims, claimers: r.burst.competingClaimers, staleRefused: r.staleFenceAttemptsRefused, remoteObjects: r.remoteObjects, violations: r.violations });
    console.log(`[a5-stress] seed ${s}: ${r.publishJobs} jobs, ${r.burst.claims} claims by ${r.burst.competingClaimers} claimers, violations ${r.violations.length}`);
  }
  fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(all, null, 2));
  const bad = all.filter((a) => a.violations.length);
  if (bad.length) {
    console.error(JSON.stringify(bad, null, 2));
    process.exitCode = 1;
  } else console.log(`[a5-stress] PASS ${all.length}/${all.length} seeds -> ${path.relative(ROOT, OUT)}`);
} finally {
  lock.release();
}
