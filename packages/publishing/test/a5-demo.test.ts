// WR-01.A5 fixture demonstration (T17/T18/T19/T20/T24): two channels, one master each, distinct metadata, three
// independent destination intents; YouTube fixture succeeds, Facebook fixture is ambiguous then reconciles, TikTok is
// MANUAL_REQUIRED; a restart (service reopened on the same data dir) re-runs every dispatch without any duplicate.
// FIXTURE ONLY: no network, fake keychain, in-memory FixtureRemote. Set WR_A5_DEMO_OUT=<dir> to write the evidence JSON.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { digest, type Authorization, type MasterRef, type MetadataManifest, type Platform } from '@wr/contracts';
import { claimNext, createRun, enqueueJob, FakeClock, FakeKeychain, newId, OwnerAuthority } from '@wr/core';
import { AppService } from '@wr/service';
import { scope, type Scope } from '@wr/storage';
import { rmDir, tmpDir } from '@wr/testing';
import {
  ambiguous, approveRelease, buildManifest, buildTikTokManualPackage, dispatchA5, ENDPOINTS, FacebookAdapter, FixtureRemote, FixtureTransport, getIntent, humanPlaybackDigest,
  listIntents, projectA5, PublisherSpool, reconcileA5, recordHumanPlayback, setIntentState, TikTokAdapter, upsertIntent, YouTubeAdapter, type A5DispatchDeps, type A5DispatchInput, type ChannelPolicy,
} from '../src/index.ts';
import { seedTwoChannels, WS } from '../../../tests/integration/helpers.ts';

const SCHED = '2026-12-08T23:00:00Z';
const SCHED_B = '2026-12-08T12:30:00Z';
interface Chan { ch: string; slot: string; content: string; dests: Platform[]; ytChannel: string; fbPage: string; sched: string; title: string }
const CHANS: Chan[] = [
  { ch: 'work-rewired', slot: 's-20261208', content: 'c-wr-20261208', dests: ['youtube', 'facebook', 'tiktok'], ytChannel: 'UCfixtureWorkRewired00001', fbPage: '100000000000001', sched: SCHED, title: 'Summarize a PDF offline with a free local AI' },
  { ch: 'bep-nha-fixture', slot: 's-20261208', content: 'c-bn-20261208', dests: ['youtube', 'facebook'], ytChannel: 'UCfixtureBepNha0000000001', fbPage: '100000000000002', sched: SCHED_B, title: 'Ten-minute garlic noodles for busy weeknights' },
];
const ACCT: Record<string, Record<Platform, string>> = { 'work-rewired': { youtube: 'wr-yt', facebook: 'wr-fb', tiktok: 'wr-tt' }, 'bep-nha-fixture': { youtube: 'b-yt', facebook: 'b-fb', tiktok: 'none' } };

function policy(c: Chan): ChannelPolicy {
  return {
    workspaceId: WS, channelId: c.ch, locale: 'en-US', timezone: c.ch === 'work-rewired' ? 'America/New_York' : 'Asia/Ho_Chi_Minh',
    youtube: { categoryId: c.ch === 'work-rewired' ? '28' : '26', defaultTags: c.ch === 'work-rewired' ? ['local ai'] : ['quick recipe'] }, facebook: { pageId: c.fbPage }, tiktok: { defaultHashtags: ['#localai'] },
    allowedUrlHosts: [], affiliateDisclosureText: 'As an affiliate I may earn from qualifying purchases.', syntheticDisclosureText: 'This video contains AI-generated media.', paidPromotionDisclosureText: 'Includes paid promotion.',
  };
}

interface World { svc: AppService; clock: FakeClock; authority: OwnerAuthority; dataDir: string }
function open(dataDir: string, clock?: FakeClock): World {
  const ck = clock ?? new FakeClock('2026-12-07T12:00:00.000Z');
  const svc = new AppService({ dataDir, clock: ck, withOwnerAuthority: true });
  return { svc, clock: ck, authority: OwnerAuthority.loadOrCreate(dataDir), dataDir };
}

describe('A5 fixture demo: 2 channels x (YouTube ok, Facebook ambiguous->reconciled, TikTok manual) + restart', () => {
  it('runs end to end with independent destination states and no duplicate remote objects', () => {
    const dataDir = tmpDir('wr-a5-demo-');
    const media = tmpDir('wr-a5-demo-media-');
    const evidence: Record<string, unknown> = { mode: 'FIXTURE', network: 'none', credentials: 'FakeKeychain (fixture refs only)' };
    let w = open(dataDir);
    try {
      const owner = w.authority.mintOwner('demo-owner');
      const owner0 = w.svc.ownerPrincipal();
      const { pa, pb } = seedTwoChannels(w.svc, owner0);
      const planAuth: Record<string, Authorization> = {
        'work-rewired': w.svc.approvePlan(owner0, WS, 'work-rewired', 'plan-dec', pa.version) as Authorization,
        'bep-nha-fixture': w.svc.approvePlan(owner0, WS, 'bep-nha-fixture', 'plan-dec', pb.version) as Authorization,
      };
      const spool = new PublisherSpool(path.join(dataDir, 'publisher-spool'));
      const keychain = new FakeKeychain();
      const remotes: Record<string, FixtureRemote> = {};
      const transports: Record<string, FixtureTransport> = {};
      const adapters = { youtube: new YouTubeAdapter(), facebook: new FacebookAdapter(), tiktok: new TikTokAdapter() };
      const per: Array<{ c: Chan; s: Scope; manifest: MetadataManifest; master: MasterRef; inputs: Partial<Record<Platform, A5DispatchInput>>; jobs: Partial<Record<Platform, { id: string; fence: number; worker: string }>> }> = [];
      for (const [k, c] of CHANS.entries()) {
        const s = scope(WS, c.ch);
        const bytes = Buffer.from(`fixture master ${c.ch} `.repeat(4000));
        const mp = path.join(media, `${c.ch}.mp4`);
        fs.writeFileSync(mp, bytes);
        const sha = createHash('sha256').update(bytes).digest('hex');
        spool.ingest(mp, { sha256: sha, bytes: bytes.length }, [media]);
        const master: MasterRef = { contentId: c.content, revision: 1, sha256: sha, bytes: bytes.length, durationSec: 45, width: 1080, height: 1920, label: 'FIXTURE' };
        const dest = Object.fromEntries(c.dests.map((d) => [d, { scheduleUtc: c.sched }])) as Partial<Record<Platform, { scheduleUtc: string | null }>>;
        const built = buildManifest(master, policy(c), {
          kind: 'FIXTURE', title: c.title, hook: c.title, beats: ['Step one, shown on screen.', 'Step two, shown on screen.'], cta: 'Follow for the next one.',
          claims: [{ text: 'Works offline on a laptop', sourceIds: ['src-1'] }], affiliate: null, paidPromotion: false, syntheticMedia: true, madeForKids: false,
        }, dest);
        expect(built.problems).toEqual([]);
        const manifest = built.manifest!;
        remotes[c.ch] = new FixtureRemote({ seed: `demo-${k}`, startMs: w.clock.nowMs(), youtubeChannelId: c.ytChannel, facebookPageId: c.fbPage });
        transports[c.ch] = new FixtureTransport({ remote: remotes[c.ch] });
        const pbk = recordHumanPlayback(w.svc.db, w.clock, w.authority, owner, s, sha, `FIXTURE playback record for ${c.ch} (demo only)`);
        const runId = newId('run');
        createRun(w.svc.db, w.clock, s, { id: runId, planId: 'plan-dec', planVersion: planAuth[c.ch]!.scope.planVersion, authorizationId: planAuth[c.ch]!.id, slotId: c.slot, scenario: {}, includePublish: true, createdBy: 'owner' });
        const inputs: Partial<Record<Platform, A5DispatchInput>> = {};
        for (const d of c.dests) {
          enqueueJob(w.svc.db, w.clock, s, { id: `${runId}-publish-${d}`, runId, kind: 'publish', destination: d, sideEffect: true, maxAttempts: 6 });
          const dm = manifest.destinations.find((x) => x.meta.platform === d)!;
          const intent = upsertIntent(w.svc.db, w.clock, s, { contentId: c.content, destination: d, accountId: ACCT[c.ch]![d], slotId: c.slot }, dm.metaDigest);
          const ref = `wr/${WS}/${c.ch}/${d}/${ACCT[c.ch]![d]}`;
          keychain.set(ref, `fixture-token-${c.ch}-${d}`);
          const ext = d === 'youtube' ? c.ytChannel : d === 'facebook' ? c.fbPage : 'tiktok-manual';
          const approval = approveRelease(w.svc.db, w.clock, w.authority, owner, s, {
            workspaceId: WS, channelId: c.ch, contentId: c.content, contentRevision: 1, destination: d, accountId: ACCT[c.ch]![d], destinationExternalId: ext,
            masterSha256: sha, masterBytes: bytes.length, metadataDigest: dm.metaDigest, manifestDigest: digest(manifest), rightsDigest: 'd'.repeat(64), disclosure: manifest.disclosure,
            scheduleUtc: c.sched, timezone: manifest.timezone, planAuthorizationId: planAuth[c.ch]!.id, humanPlaybackDigest: humanPlaybackDigest(pbk), approvalScope: 'SINGLE_POST', mode: 'FIXTURE',
          });
          inputs[d] = { intentId: intent.id, approval, manifest, rights: { digest: 'd'.repeat(64), status: 'CLEARED' }, account: { id: ACCT[c.ch]![d], platform: d, externalId: ext, credentialRef: ref }, planAuthorization: planAuth[c.ch]! };
        }
        per.push({ c, s, manifest, master, inputs, jobs: {} });
      }
      const claimAll = () => {
        for (;;) {
          const cl = claimNext(w.svc.db, w.clock, { worker: 'w-demo', leaseMs: 3_600_000, kinds: ['publish'] });
          if (!cl) break;
          per.find((p) => p.c.ch === cl.s.ch)!.jobs[cl.destination as Platform] = { id: cl.id, fence: cl.fence, worker: 'w-demo' };
        }
      };
      claimAll();
      const deps = (ch: string): A5DispatchDeps => ({ db: w.svc.db, clock: w.clock, authority: w.authority, spool, keychain, transport: transports[ch]!, adapters });
      // Facebook on channel A: the finish phase reaches the remote, then the client times out (ambiguous after send).
      transports['work-rewired']!.script(ENDPOINTS.facebook.finish.op, { effect: 'REMOTE', respond: ambiguous('timeout after finish was sent') });
      const run1: Record<string, unknown> = {};
      for (const p of per) for (const d of p.c.dests) run1[`${p.c.ch}/${d}`] = dispatchA5(deps(p.c.ch), p.s, p.inputs[d]!, p.jobs[d]!);
      expect(run1['work-rewired/youtube']).toMatchObject({ kind: 'VERIFIED', state: 'REMOTE_SCHEDULED' });
      expect(run1['work-rewired/facebook']).toMatchObject({ kind: 'RECONCILE_REQUIRED', reason: 'AMBIGUOUS_TIMEOUT_AFTER_SEND' });
      expect(run1['work-rewired/tiktok']).toMatchObject({ kind: 'MANUAL_REQUIRED' });
      expect(run1['bep-nha-fixture/youtube']).toMatchObject({ kind: 'VERIFIED', state: 'REMOTE_SCHEDULED' });
      expect(run1['bep-nha-fixture/facebook']).toMatchObject({ kind: 'VERIFIED', state: 'REMOTE_SCHEDULED' });
      // TikTok: owner-facing manual package; the intent records MANUAL_REQUIRED (never "published").
      const A = per[0]!;
      const tt = A.inputs.tiktok!;
      setIntentState(w.svc.db, w.clock, A.s, tt.intentId, 'LOCAL_QUEUED', 'MANUAL_REQUIRED', { reason: 'manual package ready (TikTok has no compliant automated path)' });
      const pkg = buildTikTokManualPackage(A.manifest, A.master, { outDir: path.join(dataDir, 'manual'), spoolRelPath: `publisher-spool/${A.master.sha256}.mp4`, displayZones: ['America/New_York', 'Asia/Ho_Chi_Minh'] });
      expect(pkg.files.length).toBeGreaterThanOrEqual(3);
      // Facebook remote id was persisted from the start phase, before the ambiguity.
      const fbIntent = getIntent(w.svc.db, A.s, A.inputs.facebook!.intentId);
      expect(fbIntent.state).toBe('RECONCILE_REQUIRED');
      expect(fbIntent.remoteId).toBeTruthy();
      const countsBefore = Object.fromEntries(Object.entries(remotes).map(([k, r]) => [k, { youtube: r.objectCount('youtube'), facebook: r.objectCount('facebook') }]));
      // A retry of the ambiguous destination is NOT an upload: dispatch says reconcile first.
      expect(dispatchA5(deps('work-rewired'), A.s, A.inputs.facebook!, A.jobs.facebook!)).toMatchObject({ kind: 'RECONCILE_REQUIRED' });
      const rec = reconcileA5(deps('work-rewired'), A.s, A.inputs.facebook!);
      expect(rec).toMatchObject({ kind: 'VERIFIED', state: 'REMOTE_SCHEDULED' });
      // ---- restart: close and reopen the service on the same data dir; re-dispatch everything ----
      w.svc.close();
      w = open(dataDir, w.clock);
      const run2: Record<string, unknown> = {};
      for (const p of per) for (const d of p.c.dests) run2[`${p.c.ch}/${d}`] = dispatchA5(deps(p.c.ch), p.s, p.inputs[d]!, p.jobs[d]!);
      for (const p of per) for (const d of p.c.dests.filter((x) => x !== 'tiktok')) expect((run2[`${p.c.ch}/${d}`] as { kind: string }).kind).toBe('ALREADY_VERIFIED');
      const countsAfter = Object.fromEntries(Object.entries(remotes).map(([k, r]) => [k, { youtube: r.objectCount('youtube'), facebook: r.objectCount('facebook') }]));
      expect(countsAfter).toEqual(countsBefore);
      expect(countsAfter).toEqual({ 'work-rewired': { youtube: 1, facebook: 1 }, 'bep-nha-fixture': { youtube: 1, facebook: 1 } });
      const uploads = Object.values(transports).flatMap((t) => t.recorded).filter((r) => r.op === ENDPOINTS.youtube.upload.op || r.op === ENDPOINTS.facebook.start.op).length;
      expect(uploads).toBe(4);
      // channel isolation: each channel sees only its own intents, distinct metadata digests
      const states = per.map((p) => ({ ch: p.c.ch, intents: listIntents(w.svc.db, p.s).map((i) => ({ destination: i.destination, account: i.accountId, stored: i.state, a5: projectA5(i, { metadataValid: true, approved: true, gateOk: true, cancelRequested: false, fixture: true }), remoteId: i.remoteId ? 'present' : null })) }));
      for (const st of states) for (const i of st.intents) expect(i.account.startsWith(st.ch === 'work-rewired' ? 'wr-' : 'b-')).toBe(true);
      expect(per[0]!.manifest.destinations[0]!.metaDigest).not.toBe(per[1]!.manifest.destinations[0]!.metaDigest);
      const dump = JSON.stringify(w.svc.db.all('SELECT * FROM receipts')) + JSON.stringify(w.svc.db.all('SELECT * FROM publish_intents')) + JSON.stringify(Object.values(transports).map((t) => t.recorded));
      expect(dump).not.toMatch(/fixture-token-/);
      Object.assign(evidence, {
        channels: per.map((p) => ({ ch: p.c.ch, masterSha256: p.master.sha256, manifestDigest: digest(p.manifest), destinations: p.manifest.destinations.map((d) => ({ platform: d.meta.platform, metaDigest: d.metaDigest, meta: d.meta })) })),
        run1, facebookReconcile: rec, run2, remoteObjectsBeforeRestart: countsBefore, remoteObjectsAfterRestart: countsAfter, uploadCalls: uploads,
        tiktokManualPackage: { files: pkg.files.map((f) => path.basename(f)), digest: pkg.digest }, finalStates: states,
      });
      if (process.env.WR_A5_DEMO_OUT) {
        fs.mkdirSync(process.env.WR_A5_DEMO_OUT, { recursive: true });
        fs.writeFileSync(path.join(process.env.WR_A5_DEMO_OUT, 'a5_fixture_demo.json'), JSON.stringify(evidence, null, 2));
      }
    } finally {
      try {
        w.svc.close();
      } catch {
        /* closed */
      }
      const sp = path.join(dataDir, 'publisher-spool');
      if (fs.existsSync(sp)) for (const f of fs.readdirSync(sp)) fs.chmodSync(path.join(sp, f), 0o666);
      rmDir(dataDir);
      rmDir(media);
    }
  });
});
