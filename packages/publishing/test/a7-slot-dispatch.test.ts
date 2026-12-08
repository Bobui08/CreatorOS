// WR-01.A7 S5: protected plan-slot dispatcher. imported plan -> slot binding -> per-upload phrase (or bounded batch) ->
// general dispatcher (runA5PublishJob) -> private upload readback. FIXTURE remote only: in-process FixtureRemote behind the
// live executor, publisher DB in a temp dir, no network, no real account.
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { canonicalJson, digest, sha256Hex, type A5DestinationMeta, type MetadataManifest } from '@wr/contracts';
import { FakeClock, FakeKeychain, OwnerAuthority, revokeAuthorization } from '@wr/core';
import { fixturePlan } from '@wr/planner';
import { migrate, openDb, scope, type Db } from '@wr/storage';
import { tmpDir } from '@wr/testing';
import {
  anchorPublisherScope, buildPlanImportSubmission, InboxLedger, scanInbox, FixtureRemote, FixtureTransport, fixtureViaLiveExecutor, getActiveSlotBinding, getIntent, LIVE_PUBLISHING_ENABLED, preparePlanImport,
  preparePublisherCanaryDb, prepareSlotBatch, prepareSlotBinding, PublisherSpool, recordHumanPlayback, revokeSlotBatch, revokeSlotBinding, runSlotStatus, runSlotUpload, sealPlanImport,
  sealSlotBatch, sealSlotBinding, slotBatchProblems, slotBindingProblems, slotCredentialRef, writeSlotReleaseRequest, type SlotBindingFacts, type SlotUploadDeps,
} from '../src/index.ts';
import { newService, seedTwoChannels, WS } from '../../../tests/integration/helpers.ts';

const CH = 'work-rewired';
const s = scope(WS, CH);
const YT = 'UCfixtureWorkRewired0001';

describe('A7 S5 plan-slot dispatcher (publisher DB, fixture remote)', () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => {
    while (cleanups.length) cleanups.pop()!();
  });

  function masterFile(dir: string, seed: number) {
    const bytes = Buffer.alloc(150_000 + seed);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + seed) & 0xff;
    const p = path.join(dir, `master-${seed}.mp4`);
    fs.writeFileSync(p, bytes);
    return { path: p, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
  }
  function manifestFor(m: { sha256: string; bytes: number }, contentId: string, o: Partial<Extract<A5DestinationMeta, { platform: 'youtube' }>> = {}, ch = CH): MetadataManifest {
    const meta: A5DestinationMeta = {
      platform: 'youtube', title: 'This animation was built with code', description: 'Rendered locally from code.\n\nThis video contains AI-generated (synthetic) media.',
      tags: ['motion graphics', 'code'], categoryId: '28', defaultLanguage: 'en', containsSyntheticMedia: true, selfDeclaredMadeForKids: false, privacyStatus: 'private', publishAtUtc: null, ...o,
    } as A5DestinationMeta;
    return {
      schemaVersion: 'wr.metadata-manifest/1', workspaceId: WS, channelId: ch, locale: 'en-US', timezone: 'America/New_York',
      master: { contentId, revision: 1, sha256: m.sha256, bytes: m.bytes, durationSec: 42, width: 1080, height: 1920, label: 'REAL_RENDER' },
      disclosure: { syntheticMedia: true, affiliate: false, paidPromotion: false },
      destinations: [{ meta, metaDigest: digest(meta) }],
      creativeSource: { kind: 'OWNER_EDIT', key: 'c'.repeat(64) },
    };
  }

  function world(o: { holdSlot?: number } = {}) {
    const { svc } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    const body = fixturePlan({ timezone: 'America/New_York', start: '2026-12-10', days: 3, platforms: ['youtube'], pillar: 'ai-tools', topicPrefix: 'Slot' });
    if (o.holdSlot !== undefined) (body.slots[o.holdSlot] as { readiness?: string }).readiness = 'HOLD';
    const p = svc.proposePlan(owner, WS, CH, 'plan-yt', body);
    const studioAuth = svc.approvePlan(owner, WS, CH, 'plan-yt', p.version);
    const sub = buildPlanImportSubmission(svc.db, s, studioAuth.id);
    const root = tmpDir('wr-pub7-');
    const pub: Db = openDb(path.join(root, 'publisher.db'));
    migrate(pub);
    const clock = new FakeClock('2026-12-08T12:00:00.000Z');
    preparePublisherCanaryDb(pub, clock);
    anchorPublisherScope(pub, clock.nowIso(), s);
    const trusted = OwnerAuthority.fromTrustedKey(randomBytes(32), 'pk-0123456789abcdef');
    const pubOwner = trusted.mintOwner('owner-console');
    const prep = preparePlanImport(pub, s, sub, { planDigest: sub.plan.digest }, clock.nowMs());
    if (prep.state !== 'READY') throw new Error('not READY');
    const auth = sealPlanImport(pub, clock, trusted, pubOwner, s, prep, prep.phrase);
    const slots = (sub.plan.body as { slots: Array<{ slotId: string; localDate: string }> }).slots;
    const spool = new PublisherSpool(path.join(root, 'spool'));
    const media = tmpDir('wr-pub7-media-');
    const keychain = new FakeKeychain();
    keychain.set(slotCredentialRef(s, 'wr-yt'), 'ya29.FIXTURE-never-log');
    const remote = new FixtureRemote({ seed: 'a7', startMs: clock.nowMs(), youtubeChannelId: YT });
    const inner = new FixtureTransport({ remote });
    const transport = fixtureViaLiveExecutor(inner, (ref) => keychain.get(ref));
    const lines: string[] = [];
    const outs: Array<Record<string, any>> = [];
    const deps = (o: Partial<SlotUploadDeps> = {}): SlotUploadDeps => ({
      db: pub, clock, authority: trusted, spool, transport, keychain, connectedChannelId: YT, nonce: () => 'n0n0n0n0',
      out: (x) => outs.push(x as Record<string, any>), readLine: async () => lines.shift() ?? '', ...o,
    });
    cleanups.push(() => {
      pub.close();
      svc.close();
    });
    const facts = (sha: string, slotId: string, bytes: number, o: Partial<SlotBindingFacts> = {}): SlotBindingFacts => ({ expected: { planId: 'plan-yt', slotId, artifactSha256: sha }, spoolMaster: { sha256: sha, bytes }, connectedChannelId: YT, ...o });
    /** a complete, valid submission for slot i with its own master in the spool and the owner's playback recorded */
    const submission = (i: number, o: { playback?: boolean; meta?: Partial<Extract<A5DestinationMeta, { platform: 'youtube' }>>; rightsStatus?: string } = {}) => {
      const m = masterFile(media, i + 1);
      spool.ingest(m.path, m, [media]);
      const slotId = slots[i]!.slotId;
      const contentId = `c-${slotId}`;
      const manifest = manifestFor(m, contentId, o.meta);
      if (o.playback !== false) recordHumanPlayback(pub, clock, trusted, pubOwner, s, m.sha256, `owner watched ${m.sha256}`);
      const raw = {
        schema: 'wr.slot-release/1', workspaceId: WS, channelId: CH, authorizationId: auth.id, planId: 'plan-yt', planVersion: 1, planDigest: sub.plan.digest,
        slotId, contentId, contentRevision: 1, manifest,
        rights: { contentId, masterSha256: m.sha256, receipts: [{ receiptId: 'r-music', kind: 'MUSIC', status: o.rightsStatus ?? 'CLEARED', fileSha256: 'b'.repeat(64) }], pending: [] },
      };
      return { m, slotId, contentId, manifest, raw };
    };
    const bind = (x: ReturnType<typeof submission>) => {
      const f = facts(x.m.sha256, x.slotId, x.m.bytes);
      const pr = prepareSlotBinding(pub, trusted, clock, s, x.raw, f, 'bindnonc');
      return sealSlotBinding(pub, clock, trusted, pubOwner, s, pr, pr.phrase, f);
    };
    return { svc, pub, clock, trusted, pubOwner, auth, sub, slots, spool, keychain, remote, inner, transport, deps, lines, outs, facts, submission, bind };
  }

  it('bound slot -> owner phrase -> ONE private upload via the general dispatcher, read back; never twice; global flag stays false', async () => {
    const w = world();
    const x = w.submission(0);
    const b = w.bind(x);
    expect(b).toMatchObject({ kind: 'wr.slot-binding/1', authorizesUpload: false, privateUnscheduledOnly: true, destination: { accountId: 'wr-yt', channelId: YT } });
    expect(slotBindingProblems(w.pub, w.trusted, w.clock, s, b)).toEqual([]);
    // a wrong phrase sends nothing and consumes nothing
    w.lines.push('UPLOAD-SLOT wrong');
    expect(await runSlotUpload(w.deps(), s, 'plan-yt', x.slotId)).toBe(1);
    expect(w.outs.at(-1)).toMatchObject({ ok: false, reason: 'OWNER_CONFIRMATION_MISMATCH', consumed: false });
    expect(w.inner.calls().filter((c) => c.op === 'youtube.videos.insert').length).toBe(0);
    const phrase = `UPLOAD-SLOT plan-yt ${x.slotId} ${x.m.sha256.slice(0, 16)} ${YT} ${b.metadataDigest.slice(0, 12)} n0n0n0n0`;
    w.lines.push(phrase);
    expect(await runSlotUpload(w.deps(), s, 'plan-yt', x.slotId)).toBe(0);
    const res = w.outs.at(-1)!;
    expect(res).toMatchObject({ ok: true, intentState: 'PUBLISHED', outcome: { kind: 'VERIFIED' } });
    expect(LIVE_PUBLISHING_ENABLED).toBe(false);
    const insert = w.inner.calls().find((c) => c.op === 'youtube.videos.insert')!.body as Record<string, any>;
    expect(insert.status.privacyStatus).toBe('private');
    expect(insert.status.publishAt).toBeUndefined();
    expect(w.remote.objectCount('youtube')).toBe(1);
    // the intent is bound to the slot; the job went through the durable queue; the approval is single-use
    const intent = getIntent(w.pub, s, res.intentId);
    expect(intent).toMatchObject({ slotId: x.slotId, contentId: x.contentId, destination: 'youtube', accountId: 'wr-yt', state: 'PUBLISHED' });
    expect(w.pub.get<{ n: number }>("SELECT count(*) AS n FROM jobs WHERE kind = 'publish_a5' AND state = 'SUCCEEDED'")!.n).toBe(1);
    // a second run refuses before any phrase and sends nothing
    w.lines.push(phrase);
    expect(await runSlotUpload(w.deps(), s, 'plan-yt', x.slotId)).toBe(1);
    expect(w.outs.at(-1)).toMatchObject({ reason: 'GATE_BLOCKED', problems: expect.arrayContaining([expect.stringMatching(/^INTENT_ALREADY_PUBLISHED/)]) });
    expect(w.remote.objectCount('youtube')).toBe(1);
    expect(runSlotStatus(w.deps(), s, 'plan-yt', x.slotId)).toBe(0);
    expect(w.outs.at(-1)).toMatchObject({ ok: true, state: 'PUBLISHED' });
  });

  it('refuses agent-minted authority and every tampered, replayed or out-of-scope submission', () => {
    const w = world();
    const x = w.submission(0);
    const f = w.facts(x.m.sha256, x.slotId, x.m.bytes);
    const go = (raw: unknown, ff: SlotBindingFacts = f) => () => prepareSlotBinding(w.pub, w.trusted, w.clock, s, raw, ff);
    expect(go({ ...x.raw, seal: 'f'.repeat(64) })).toThrow(/SUBMISSION_INVALID/);
    expect(go({ ...x.raw, keyId: 'pk-0123456789abcdef' })).toThrow(/SUBMISSION_INVALID/);
    expect(go({ ...x.raw, authorizationId: w.sub.authorization.id })).toThrow(/AUTHORIZATION_NOT_FOUND/); // a studio authorization id is not authority here
    expect(go(x.raw, w.facts(x.m.sha256, w.slots[1]!.slotId, x.m.bytes))).toThrow(/NOT_THE_OWNER_TYPED_SLOT/);
    expect(go(x.raw, w.facts('e'.repeat(64), x.slotId, x.m.bytes))).toThrow(/ARTIFACT_NOT_EXPECTED/);
    expect(go(x.raw, { ...f, spoolMaster: null })).toThrow(/ARTIFACT_NOT_IN_SPOOL/);
    expect(go(x.raw, { ...f, spoolMaster: { sha256: x.m.sha256, bytes: x.m.bytes + 1 } })).toThrow(/ARTIFACT_NOT_IN_SPOOL/);
    expect(go({ ...x.raw, slotId: 'not-a-slot' }, w.facts(x.m.sha256, 'not-a-slot', x.m.bytes))).toThrow(/SLOT_NOT_IN_PLAN/);
    expect(go({ ...x.raw, planDigest: 'a'.repeat(64) })).toThrow(/AUTHORIZATION_NOT_FOR_THIS_PLAN/);
    expect(go({ ...x.raw, workspaceId: 'other-ws' })).toThrow(/WRONG_SCOPE/);
    // metadata: public / scheduled / edited without digest / another channel's manifest
    const pubMeta = w.submission(1, { meta: { privacyStatus: 'public' } as never });
    expect(go(pubMeta.raw, w.facts(pubMeta.m.sha256, pubMeta.slotId, pubMeta.m.bytes))).toThrow(/MANIFEST_INVALID|METADATA_NOT_PRIVATE_UNSCHEDULED/);
    const sched = w.submission(2, { meta: { publishAtUtc: '2026-12-12T15:00:00Z' } });
    expect(go(sched.raw, w.facts(sched.m.sha256, sched.slotId, sched.m.bytes))).toThrow(/METADATA_NOT_PRIVATE_UNSCHEDULED/);
    const edited = structuredClone(x.raw) as typeof x.raw;
    (edited.manifest.destinations[0]!.meta as { title: string }).title = 'Edited after review';
    expect(go(edited)).toThrow(/METADATA_DIGEST_MISMATCH/);
    expect(go({ ...x.raw, manifest: manifestFor(x.m, x.contentId, {}, 'bep-nha-fixture') })).toThrow(/MANIFEST_WRONG_CHANNEL/);
    // a different connected channel, rights not cleared, rights for another master
    expect(go(x.raw, { ...f, connectedChannelId: 'not-a-channel' })).toThrow(/YOUTUBE_NOT_CONNECTED/);
    expect(go({ ...x.raw, rights: { ...x.raw.rights, receipts: [{ ...x.raw.rights.receipts[0]!, status: 'PENDING' }] } })).toThrow(/RIGHTS_UNKNOWN/);
    expect(go({ ...x.raw, rights: { ...x.raw.rights, masterSha256: 'd'.repeat(64) } })).toThrow(/RIGHTS_NOT_FOR_THIS_MASTER/);
    // a fixture-labelled master is never released
    expect(go({ ...x.raw, manifest: { ...x.manifest, master: { ...x.manifest.master, label: 'FIXTURE' } } })).toThrow(/MASTER_NOT_A_REAL_RENDER/);
  });

  it('human playback is required first; the binding phrase is exact; a slot binds once and an artifact never moves to another slot', () => {
    const w = world();
    const x = w.submission(0, { playback: false });
    const f = w.facts(x.m.sha256, x.slotId, x.m.bytes);
    let details: string[] = [];
    try {
      prepareSlotBinding(w.pub, w.trusted, w.clock, s, x.raw, f);
    } catch (e) {
      details = (e as { details: string[] }).details;
    }
    expect(details).toEqual(['HUMAN_PLAYBACK_PENDING_OWNER']);
    recordHumanPlayback(w.pub, w.clock, w.trusted, w.pubOwner, s, x.m.sha256, 'owner watched');
    const pr = prepareSlotBinding(w.pub, w.trusted, w.clock, s, x.raw, f, 'abcd1234');
    expect(pr.phrase).toBe(`BIND-SLOT plan-yt v1 ${x.slotId} ${x.m.sha256.slice(0, 16)} ${pr.subject.metadataDigest.slice(0, 12)} abcd1234`);
    expect(() => sealSlotBinding(w.pub, w.clock, w.trusted, w.pubOwner, s, pr, 'BIND-SLOT wrong', f)).toThrow(/OWNER_CONFIRMATION_MISMATCH/);
    // an agent principal or another key cannot seal
    const other = OwnerAuthority.fromTrustedKey(randomBytes(32), 'pk-fedcba9876543210');
    expect(() => sealSlotBinding(w.pub, w.clock, w.trusted, other.mintOwner('x'), s, pr, pr.phrase, f)).toThrow(/owner session was not opened with the trusted key/);
    sealSlotBinding(w.pub, w.clock, w.trusted, w.pubOwner, s, pr, pr.phrase, f);
    expect(() => prepareSlotBinding(w.pub, w.trusted, w.clock, s, x.raw, f)).toThrow(/SLOT_ALREADY_BOUND/);
    // the same master submitted for the next slot is a replay under a new id
    const replay = { ...x.raw, slotId: w.slots[1]!.slotId };
    expect(() => prepareSlotBinding(w.pub, w.trusted, w.clock, s, replay, w.facts(x.m.sha256, w.slots[1]!.slotId, x.m.bytes))).toThrow(/ARTIFACT_ALREADY_BOUND_TO_OTHER_SLOT/);
    // a canary master can never become a slot release
    const y = w.submission(1);
    w.pub.run("INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,NULL,?,?)", [WS, CH, 'cb-x', 'canarybind:x', 'CANARY_BINDING', JSON.stringify({ artifactSha256: y.m.sha256 }), w.clock.nowIso()]);
    expect(() => prepareSlotBinding(w.pub, w.trusted, w.clock, s, y.raw, w.facts(y.m.sha256, y.slotId, y.m.bytes))).toThrow(/ARTIFACT_IS_A_CANARY/);
  });

  it('pause, revoke (binding or plan), newer plan version, missed slot, expiry and a forged binding row all block before the network', async () => {
    const w = world();
    const x = w.submission(0);
    const b = w.bind(x);
    const phrase = `UPLOAD-SLOT plan-yt ${x.slotId} ${x.m.sha256.slice(0, 16)} ${YT} ${b.metadataDigest.slice(0, 12)} n0n0n0n0`;
    const attempt = async () => {
      w.lines.push(phrase);
      const code = await runSlotUpload(w.deps(), s, 'plan-yt', x.slotId);
      return { code, last: w.outs.at(-1)! };
    };
    w.pub.run('UPDATE host_state SET global_pause = ? WHERE id = 1', [1]);
    expect((await attempt()).last.problems).toContain('PAUSED');
    w.pub.run('UPDATE host_state SET global_pause = ? WHERE id = 1', [0]);
    // pause flipped on AFTER the phrase (between the two gates): refused, nothing consumed
    const pausing = w.deps({ readLine: async () => { w.pub.run('UPDATE host_state SET global_pause = ? WHERE id = 1', [1]); return phrase; } });
    expect(await runSlotUpload(pausing, s, 'plan-yt', x.slotId)).toBe(1);
    expect(w.outs.at(-1)).toMatchObject({ reason: 'GATE_BLOCKED_AFTER_CONFIRMATION', consumed: false });
    w.pub.run('UPDATE host_state SET global_pause = ? WHERE id = 1', [0]);
    // a forged binding row (no valid seal) never passes
    const forged = { ...b, metadataDigest: 'a'.repeat(64) };
    expect(slotBindingProblems(w.pub, w.trusted, w.clock, s, forged)).toContain('SLOT_BINDING_SEAL_INVALID');
    // the plan authorization revoked in the publisher
    revokeAuthorization(w.pub, w.clock, w.pubOwner, s, w.auth.id);
    expect((await attempt()).last.problems).toContain('AUTHORIZATION:AUTHORIZATION_REVOKED');
    expect(w.inner.calls().filter((c) => c.op === 'youtube.videos.insert').length).toBe(0);
    // binding revoked
    expect(revokeSlotBinding(w.pub, w.clock, w.pubOwner, s, 'plan-yt', x.slotId, 'test')).toBe(true);
    expect(slotBindingProblems(w.pub, w.trusted, w.clock, s, b)).toContain('SLOT_BINDING_REVOKED');
    expect(getActiveSlotBinding(w.pub, s, 'plan-yt', x.slotId)).toBeNull();
    expect((await attempt()).last.reason).toBe('SLOT_NOT_BOUND');
    expect(w.remote.objectCount('youtube')).toBe(0);
  });

  it('a missed slot is HELD (never published late) and the binding expires with the slot day', async () => {
    const w = world();
    const x = w.submission(0);
    const b = w.bind(x);
    w.clock.set(new Date(Date.parse(b.slotDeadlineUtc) + 1000).toISOString());
    const p = slotBindingProblems(w.pub, w.trusted, w.clock, s, b);
    expect(p).toEqual(expect.arrayContaining(['SLOT_MISSED_HOLD', 'SLOT_BINDING_EXPIRED']));
    w.lines.push('anything');
    expect(await runSlotUpload(w.deps(), s, 'plan-yt', x.slotId)).toBe(1);
    expect(w.remote.objectCount('youtube')).toBe(0);
  });

  it('the connected channel must be the bound one; another channel scope never sees the binding', async () => {
    const w = world();
    const x = w.submission(0);
    w.bind(x);
    w.lines.push('x');
    expect(await runSlotUpload(w.deps({ connectedChannelId: 'UCsomeoneElse00000000000' }), s, 'plan-yt', x.slotId)).toBe(1);
    expect(w.outs.at(-1)!.problems).toContain('CONNECTED_CHANNEL_NOT_THE_BOUND_ONE');
    const other = scope(WS, 'bep-nha-fixture');
    expect(getActiveSlotBinding(w.pub, other, 'plan-yt', x.slotId)).toBeNull();
    expect(await runSlotUpload(w.deps(), other, 'plan-yt', x.slotId)).toBe(1);
    expect(w.outs.at(-1)).toMatchObject({ reason: 'SLOT_NOT_BOUND' });
  });

  it('bounded batch contract: only listed bound slots, at most maxUploads, revocable; never unknown content', async () => {
    const w = world();
    const x0 = w.submission(0);
    const x1 = w.submission(1);
    w.bind(x0);
    w.bind(x1);
    expect(() => prepareSlotBatch(w.pub, w.trusted, w.clock, s, { authorizationId: w.auth.id, slotIds: [x0.slotId, x1.slotId], maxUploads: 3, days: 7 })).toThrow(/MAX_UPLOADS_INVALID/);
    expect(() => prepareSlotBatch(w.pub, w.trusted, w.clock, s, { authorizationId: w.auth.id, slotIds: ['nope'], maxUploads: 1, days: 7 })).toThrow(/SLOT_NOT_IN_PLAN/);
    expect(() => prepareSlotBatch(w.pub, w.trusted, w.clock, s, { authorizationId: w.auth.id, slotIds: [x0.slotId], maxUploads: 1, days: 40 })).toThrow(/DAYS_INVALID/);
    const pr = prepareSlotBatch(w.pub, w.trusted, w.clock, s, { authorizationId: w.auth.id, slotIds: [x0.slotId], maxUploads: 1, days: 7 });
    expect(pr.subject).toMatchObject({ authorizesUnknownContent: false, requiresBoundSlot: true, requiresHumanPlayback: true, privacy: 'private', publishAt: null });
    expect(() => sealSlotBatch(w.pub, w.clock, w.trusted, w.pubOwner, s, pr, 'BATCH wrong')).toThrow(/OWNER_CONFIRMATION_MISMATCH/);
    const batch = sealSlotBatch(w.pub, w.clock, w.trusted, w.pubOwner, s, pr, pr.phrase);
    // slot 1 is bound but not in the batch: refused without a phrase
    expect(await runSlotUpload(w.deps(), s, 'plan-yt', x1.slotId, { batchId: batch.batchId })).toBe(1);
    expect(w.outs.at(-1)!.problems).toContain('SLOT_NOT_IN_BATCH');
    // slot 0 uploads under the batch without a per-upload phrase
    expect(await runSlotUpload(w.deps({ readLine: async () => { throw new Error('no phrase expected in batch mode'); } }), s, 'plan-yt', x0.slotId, { batchId: batch.batchId })).toBe(0);
    expect(w.remote.objectCount('youtube')).toBe(1);
    expect(slotBatchProblems(w.pub, w.trusted, w.clock, s, batch.batchId, getActiveSlotBinding(w.pub, s, 'plan-yt', x0.slotId)!)).toContain('BATCH_EXHAUSTED');
    // exhausted, then revoked
    const pr2 = prepareSlotBatch(w.pub, w.trusted, w.clock, s, { authorizationId: w.auth.id, slotIds: [x1.slotId], maxUploads: 1, days: 7 });
    const batch2 = sealSlotBatch(w.pub, w.clock, w.trusted, w.pubOwner, s, pr2, pr2.phrase);
    revokeSlotBatch(w.pub, w.clock, w.pubOwner, s, batch2.batchId, 'test');
    expect(await runSlotUpload(w.deps(), s, 'plan-yt', x1.slotId, { batchId: batch2.batchId })).toBe(1);
    expect(w.outs.at(-1)!.problems).toContain('BATCH_REVOKED');
    expect(w.remote.objectCount('youtube')).toBe(1);
  });

  it('inbox SLOT_RELEASE: a realistic submission fits the inbox limits, its master is ingested and verified; a tampered digest is rejected', () => {
    const w = world();
    const x = w.submission(0);
    const root = tmpDir('wr-pub7-inbox-');
    const inbox = path.join(root, 'inbox');
    fs.mkdirSync(inbox);
    fs.copyFileSync(x.m.path, path.join(inbox, 'slot-master.mp4'));
    const ledger = new InboxLedger(path.join(root, 'inbox-state'));
    const spool = new PublisherSpool(path.join(root, 'spool'));
    const req = (requestId: string, sha = sha256Hex(canonicalJson(x.raw))) => ({
      schema: 'wr.inbox.request/1', requestId, kind: 'SLOT_RELEASE', workspaceId: WS, channelId: CH, createdAt: '2026-12-08T11:00:00.000Z',
      payload: { submission: x.raw, submissionSha256: sha, media: { file: 'slot-master.mp4', sha256: x.m.sha256, bytes: x.m.bytes } },
    });
    fs.writeFileSync(path.join(inbox, 'a-good.request.json'), JSON.stringify(req('slot-req-0001')));
    fs.writeFileSync(path.join(inbox, 'b-bad.request.json'), JSON.stringify(req('slot-req-0002', 'f'.repeat(64))));
    const rep = scanInbox({ inboxDir: inbox, ledger, spool, nowIso: '2026-12-08T12:00:00.000Z' });
    expect(rep.rejected).toEqual([{ name: 'b-bad.request.json', reason: 'SUBMISSION_DIGEST_MISMATCH' }]);
    expect(rep.accepted).toHaveLength(1);
    const acc = rep.accepted[0]!;
    expect(acc.kind).toBe('SLOT_RELEASE');
    if (acc.kind !== 'SLOT_RELEASE') return;
    expect(acc.media).toMatchObject({ sha256: x.m.sha256, bytes: x.m.bytes });
    expect(() => spool.refFor(x.m.sha256, x.m.bytes)).not.toThrow();
    // the accepted (still untrusted) submission binds exactly like the direct path
    const pr = prepareSlotBinding(w.pub, w.trusted, w.clock, s, acc.payload.submission, w.facts(x.m.sha256, x.slotId, x.m.bytes));
    expect(pr.subject.artifact.sha256).toBe(x.m.sha256);
  });

  it('a HOLD slot of an approved plan without an A3 block is never bindable, nor listable in a batch', () => {
    const w = world({ holdSlot: 1 });
    const x = w.submission(1);
    expect(() => prepareSlotBinding(w.pub, w.trusted, w.clock, s, x.raw, w.facts(x.m.sha256, x.slotId, x.m.bytes))).toThrow(/SLOT_NOT_READY/);
    expect(() => prepareSlotBatch(w.pub, w.trusted, w.clock, s, { authorizationId: w.auth.id, slotIds: [x.slotId], maxUploads: 1, days: 3 })).toThrow(/SLOT_NOT_ELIGIBLE/);
    const ok = w.submission(0); // the READY slots of the same plan still bind
    expect(w.bind(ok).slotId).toBe(ok.slotId);
  });

  it('studio builder writeSlotReleaseRequest: the publisher accepts what it writes; a wrong master or channel is refused before anything is written', () => {
    const w = world();
    const x = w.submission(0);
    const root = tmpDir('wr-pub7-builder-');
    const inbox = path.join(root, 'inbox');
    fs.mkdirSync(inbox);
    const input = { workspaceId: WS, channelId: CH, authorizationId: w.auth.id, planId: 'plan-yt', planVersion: 1, planDigest: w.sub.plan.digest, slotId: x.slotId, manifest: x.manifest, rights: x.raw.rights };
    const other = path.join(root, 'other.mp4');
    fs.writeFileSync(other, Buffer.from('not the master'));
    expect(() => writeSlotReleaseRequest(inbox, input, other, '2026-12-08T11:00:00.000Z')).toThrow(/does not match the manifest/);
    expect(() => writeSlotReleaseRequest(inbox, { ...input, channelId: 'other-ch' }, x.m.path, '2026-12-08T11:00:00.000Z')).toThrow(/another channel/);
    expect(() => writeSlotReleaseRequest(inbox, { ...input, rights: { ...input.rights, masterSha256: 'e'.repeat(64) } }, x.m.path, '2026-12-08T11:00:00.000Z')).toThrow(/rights snapshot/);
    expect(fs.readdirSync(inbox)).toEqual([]);
    const r = writeSlotReleaseRequest(inbox, input, x.m.path, '2026-12-08T11:00:00.000Z');
    expect(r).toMatchObject({ masterSha256: x.m.sha256, authorizesUpload: false });
    expect(fs.readdirSync(inbox).sort()).toEqual([r.media, r.request].sort());
    const rep = scanInbox({ inboxDir: inbox, ledger: new InboxLedger(path.join(root, 'inbox-state')), spool: new PublisherSpool(path.join(root, 'spool')), nowIso: '2026-12-08T12:00:00.000Z' });
    expect(rep.rejected).toEqual([]);
    const acc = rep.accepted[0]!;
    if (acc.kind !== 'SLOT_RELEASE') throw new Error('kind');
    const pr = prepareSlotBinding(w.pub, w.trusted, w.clock, s, acc.payload.submission, w.facts(x.m.sha256, x.slotId, x.m.bytes));
    expect(pr.subject).toMatchObject({ planId: 'plan-yt', authorizesUpload: false, privateUnscheduledOnly: true });
  });
});
