// CP-E private canary upload: the narrow owner command over the reviewed YouTube adapter and the live executor in
// fixture mode (FixtureRemote). No network. The general dispatcher and LIVE_PUBLISHING_ENABLED are untouched.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { digest, type PublishTransport } from '@wr/contracts';
import { DpapiCodec, getHostState, initPublisherKey, loadPublisherAuthority } from '@wr/core';
import { openDb, type Db } from '@wr/storage';
import {
  CANARY_TITLE, canaryAttempts, canaryMetaDigest, FixtureRemote, FixtureTransport, fixtureViaLiveExecutor, LIVE_PUBLISHING_ENABLED, prepareCanaryBinding, recordHumanPlayback, revokeCanaryBinding,
  anchorPublisherScope, canaryUploadProblems, preparePublisherCanaryDb, runCanaryStatus, runCanaryUpload, sealCanaryBinding, type CanaryDeps,
} from '../src/index.ts';
import { a5Harness, SECRET, type A5H } from './a5-harness.ts';

const NOW = '2026-12-06T10:00:00.000Z';
const APPROVAL = 'wr01-a5r1-cpb-430e23316039e3b0';
const CHANNEL = 'UCfixtureCanary000000001';
const RIGHTS_DOC = { schema: 'wr.cp-b.asset-rights/1', assets: [{ id: 'voice', status: 'CLEARED' }] };
const dirs: string[] = [];
const dbs: Db[] = [];
let h: A5H | null = null;
afterEach(() => {
  for (const d of dbs.splice(0)) d.close();
  h?.cleanup();
  h = null;
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function world(o: { remoteChannel?: string; connected?: string; publisherDb?: boolean } = {}) {
  h = a5Harness();
  const H = h;
  const keyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-canary-key-'));
  dirs.push(keyDir);
  // publisherDb: a database built exactly as the publisher CLI builds it (no AppService), see preparePublisherCanaryDb
  let db: Db = H.db;
  if (o.publisherDb) {
    db = openDb(path.join(keyDir, 'publisher.db'));
    dbs.push(db);
    preparePublisherCanaryDb(db, H.clock);
    anchorPublisherScope(db, H.clock.nowIso(), H.s);
  }
  initPublisherKey(keyDir, new DpapiCodec('owner-key/2'), NOW);
  const authority = loadPublisherAuthority(keyDir, new DpapiCodec('owner-key/2'));
  const owner = authority.mintOwner('canary-owner');
  const receipt = {
    schema: 'wr.cp-b.owner-playback-receipt/1', approvalId: APPROVAL, artifact: { artifactSha256: H.master.sha256, sizeBytes: H.master.bytes }, assetRightsDigest: digest(RIGHTS_DOC),
    technicalQa: 'PASS', contentQa: 'PASS', humanPlayback: 'PASS', rights: { status: 'CLEARED' }, disclosure: { containsSyntheticMedia: false, selfDeclaredMadeForKids: false, hasPaidProductPlacement: false, privacyStatus: 'private', publishAt: null },
    scope: 'YOUTUBE_PRIVATE_CANARY_ONLY', binding: 'PENDING_TRUSTED_BINDING', revocation: 'ACTIVE', ownerDecision: { verdict: 'APPROVE' },
  };
  const prep = prepareCanaryBinding(H.s, receipt, { spoolMaster: { sha256: H.master.sha256, bytes: H.master.bytes }, assetRights: RIGHTS_DOC, expectedApprovalId: APPROVAL, expectedArtifactSha256: H.master.sha256, expectedAssetRightsDigest: digest(RIGHTS_DOC) });
  sealCanaryBinding(db, H.clock, authority, owner, H.s, prep, prep.phrase);
  recordHumanPlayback(db, H.clock, authority, owner, H.s, H.master.sha256, 'owner watched the whole master');
  const credentialRef = `wr/${H.s.ws}/${H.s.ch}/youtube/oauth`;
  H.keychain.set(credentialRef, SECRET);
  const remote = new FixtureRemote({ seed: 'canary', startMs: H.clock.nowMs(), youtubeChannelId: o.remoteChannel ?? CHANNEL });
  const inner = new FixtureTransport({ remote });
  const transport = fixtureViaLiveExecutor(inner, (ref) => H.keychain.get(ref));
  const lines: Record<string, unknown>[] = [];
  let phrase = '';
  const deps = (typed: (p: string) => string = (p) => p): CanaryDeps => ({
    db, clock: H.clock, authority, spool: H.spool, transport, connectedChannelId: o.connected ?? CHANNEL, credentialRef,
    out: (x) => {
      const l = x as Record<string, unknown>;
      lines.push(l);
      if (typeof l['typeExactly'] === 'string') phrase = l['typeExactly'];
    },
    readLine: async () => typed(phrase),
    nonce: () => 'abcd1234',
  });
  const puts = () => inner.calls().filter((c) => c.method === 'PUT').length;
  return { H, db, authority, owner, remote, inner, transport, lines, deps, puts };
}

describe('CP-E private canary upload', () => {
  it('uploads ONCE as private, unscheduled, pinned metadata; readback private; tokens never stored; a second run is refused', async () => {
    const w = world();
    expect(LIVE_PUBLISHING_ENABLED).toBe(false);
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(0);
    const auth = w.lines.find((l) => l['step'] === 'authorize')!;
    expect(auth['typeExactly']).toBe(`UPLOAD ${APPROVAL} ${w.H.master.sha256.slice(0, 16)} ${CHANNEL} ${canaryMetaDigest().slice(0, 12)} a1 abcd1234`);
    expect(auth['subject']).toMatchObject({ channelId: CHANNEL, maxUploads: 1, costUsd: 0, metadata: { title: CANARY_TITLE, privacyStatus: 'private', publishAt: null } });
    const insert = w.inner.calls().find((c) => c.op === 'youtube.videos.insert')!.body as Record<string, any>;
    expect(insert.snippet.title).toBe(CANARY_TITLE);
    expect(insert.status).toMatchObject({ privacyStatus: 'private', selfDeclaredMadeForKids: false, containsSyntheticMedia: false });
    expect(insert.status.publishAt).toBeUndefined();
    expect(insert.paidProductPlacementDetails).toEqual({ hasPaidProductPlacement: false });
    // videos.insert: every part in the body must be listed in part (docs read 2026-12-06), or the declaration is lost
    const initQuery = w.inner.calls().find((c) => c.op === 'youtube.videos.insert')!.query as Record<string, string>;
    expect(initQuery['part']!.split(',').sort()).toEqual(['paidProductPlacementDetails', 'snippet', 'status']);
    expect(Object.keys(insert).sort()).toEqual(['paidProductPlacementDetails', 'snippet', 'status']);
    expect(w.puts()).toBe(1);
    expect(w.inner.calls().find((c) => c.method === 'PUT')!.file!.sha256).toBe(w.H.master.sha256);
    expect(w.remote.objectCount('youtube')).toBe(1);
    expect(w.lines.at(-1)).toMatchObject({ ok: true, outcome: 'UPLOADED', readback: { privacy: 'private' } });
    expect(w.transport.exchanges.every((x) => x.tokenMatches && /^https:\/\/(www|youtube)\.googleapis\.com\//.test(x.url))).toBe(true);
    expect(JSON.stringify(w.H.db.all('SELECT body_json FROM receipts')) + JSON.stringify(w.lines)).not.toContain(SECRET);
    // single use
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(String(w.lines.at(-1)!['reason'])).toMatch(/^ALREADY_UPLOADED:/);
    expect(w.puts()).toBe(1);
    // read-only status
    expect(runCanaryStatus(w.deps(), w.H.s, APPROVAL)).toBe(0);
    expect(w.lines.at(-1)).toMatchObject({ ok: true, privacy: 'private', markerMatches: true });
    expect(w.puts()).toBe(1);
  });

  it('wrong owner phrase: nothing consumed, nothing sent, a later correct phrase still works', async () => {
    const w = world();
    expect(await runCanaryUpload(w.deps(() => 'UPLOAD nope'), w.H.s, APPROVAL)).toBe(1);
    expect(w.lines.at(-1)).toMatchObject({ reason: 'OWNER_CONFIRMATION_MISMATCH', consumed: false });
    expect(w.puts()).toBe(0);
    expect(w.inner.calls().some((c) => c.op === 'youtube.videos.insert')).toBe(false);
    expect(canaryAttempts(w.H.db, w.H.s, APPROVAL)).toEqual([]);
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(0);
  });

  it('token now belongs to another channel: refused before the owner is asked, nothing written', async () => {
    const w = world({ remoteChannel: 'UCsomeoneElse00000000001' });
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(w.lines.at(-1)).toMatchObject({ reason: 'WRONG_ACCOUNT_IDENTITY', tokenChannel: 'UCsomeoneElse00000000001' });
    expect(w.lines.some((l) => l['typeExactly'])).toBe(false);
    expect(w.inner.calls().filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('revoked binding, missing playback key or pause: gate blocks with zero exchanges', async () => {
    const w = world();
    revokeCanaryBinding(w.H.db, w.H.clock, w.owner, w.H.s, APPROVAL, 'test');
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(w.lines.at(-1)).toMatchObject({ reason: 'GATE_BLOCKED', problems: expect.arrayContaining(['CANARY_BINDING_REVOKED']) });
    expect(w.transport.exchanges.length).toBe(0);
    const w2 = world();
    w2.H.db.run('UPDATE host_state SET global_pause = 1');
    expect(await runCanaryUpload(w2.deps(), w2.H.s, APPROVAL)).toBe(1);
    expect(w2.lines.at(-1)).toMatchObject({ problems: expect.arrayContaining(['PAUSED']) });
    expect(w2.transport.exchanges.length).toBe(0);
  });

  it('ambiguous upload: HELD, never retried; status reconciles by marker; no further attempt allowed', async () => {
    const w = world();
    w.inner.script('youtube.videos.upload', { effect: 'REMOTE', respond: { kind: 'AMBIGUOUS', reason: 'reset after send' } });
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(w.lines.at(-1)).toMatchObject({ ok: false, outcome: 'HELD' });
    const n = w.puts();
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(String(w.lines.at(-1)!['reason'])).toMatch(/^ATTEMPT_1_HELD/);
    expect(w.puts()).toBe(n);
    expect(runCanaryStatus(w.deps(), w.H.s, APPROVAL)).toBe(0);
    expect(w.lines.at(-1)).toMatchObject({ ok: true, privacy: 'private', markerMatches: true });
    expect(canaryAttempts(w.H.db, w.H.s, APPROVAL)[0]!.reconciled).not.toBeNull();
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(String(w.lines.at(-1)!['reason'])).toMatch(/^ALREADY_UPLOADED:/);
    expect(w.remote.objectCount('youtube')).toBe(1);
  });

  it('definite refusal before any session (quota): NOT_UPLOADED; the next attempt needs a new phrase with a2', async () => {
    const w = world();
    w.inner.script('youtube.videos.insert', { kind: 'RESPONSE', status: 403, headers: {}, body: { error: { errors: [{ reason: 'quotaExceeded' }] } } });
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(w.lines.at(-1)).toMatchObject({ outcome: 'NOT_UPLOADED', reason: 'BLOCKED:QUOTA_EXCEEDED' });
    expect(w.puts()).toBe(0);
    expect(w.remote.objectCount('youtube')).toBe(0);
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(0);
    expect(String(w.lines.find((l) => l['typeExactly'] && String(l['typeExactly']).includes(' a2 '))!['typeExactly'])).toContain(' a2 ');
    expect(w.remote.objectCount('youtube')).toBe(1);
  });

  it('review gaps: START exists when the init is sent; 401 on the PUT after the session is HELD (never a 2nd attempt)', async () => {
    const w = world();
    let startAtInit: boolean | null = null;
    const base = w.deps();
    const spy = { kind: w.transport.kind, send: (req: Parameters<typeof w.transport.send>[0], ctx: Parameters<typeof w.transport.send>[1]) => {
      if (req.op === 'youtube.videos.insert') startAtInit = canaryAttempts(w.H.db, w.H.s, APPROVAL).length === 1;
      return w.transport.send(req, ctx);
    } };
    w.inner.script('youtube.videos.upload', { kind: 'RESPONSE', status: 401, headers: {}, body: { error: { errors: [{ reason: 'authError' }] } } });
    expect(await runCanaryUpload({ ...base, transport: spy }, w.H.s, APPROVAL)).toBe(1);
    expect(startAtInit).toBe(true);
    expect(w.lines.at(-1)).toMatchObject({ outcome: 'HELD' });
    expect(String(w.lines.at(-1)!['reason'])).toMatch(/^AFTER_SESSION:AUTH_REQUIRED/);
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(String(w.lines.at(-1)!['reason'])).toMatch(/^ATTEMPT_1_HELD/);
    // the video was never created remotely: status keeps it HELD (owner decides), it never re-uploads
    expect(runCanaryStatus(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(String(w.lines.at(-1)!['reason'])).toMatch(/^NOT_FOUND_YET/);
    expect(w.remote.objectCount('youtube')).toBe(0);
  });

  it('review gaps: state changed while the owner typed (pause) or token refresh failed: nothing consumed, nothing written', async () => {
    const w = world();
    const d = w.deps();
    const typed = { ...d, readLine: async () => {
      w.H.db.run('UPDATE host_state SET global_pause = 1');
      return d.readLine();
    } };
    expect(await runCanaryUpload(typed, w.H.s, APPROVAL)).toBe(1);
    expect(w.lines.at(-1)).toMatchObject({ reason: 'GATE_BLOCKED_AFTER_CONFIRMATION', consumed: false, problems: expect.arrayContaining(['PAUSED']) });
    expect(canaryAttempts(w.H.db, w.H.s, APPROVAL)).toEqual([]);
    expect(w.inner.calls().filter((c) => c.method !== 'GET')).toEqual([]);
    w.H.db.run('UPDATE host_state SET global_pause = 0');
    expect(await runCanaryUpload({ ...w.deps(), freshenToken: async () => 'REFRESH_REVOKED_OR_EXPIRED' }, w.H.s, APPROVAL)).toBe(1);
    expect(w.lines.at(-1)).toMatchObject({ reason: 'TOKEN_REFRESH_FAILED:REFRESH_REVOKED_OR_EXPIRED', consumed: false });
    expect(canaryAttempts(w.H.db, w.H.s, APPROVAL)).toEqual([]);
    let refreshed = 0;
    expect(await runCanaryUpload({ ...w.deps(), freshenToken: async () => (refreshed++, null) }, w.H.s, APPROVAL)).toBe(0);
    expect(refreshed).toBe(1);
  });

  it('publisher-built database (no AppService): host_state is created once, the upload passes, and a missing row still fails closed', async () => {
    const w = world({ publisherDb: true });
    expect(getHostState(w.db)).toMatchObject({ emergencyStop: false, globalPause: false });
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(0);
    expect(w.puts()).toBe(1);
    // fail-closed stays: without the row the gate refuses (owner run 1 of S10 hit exactly this)
    w.db.run('DELETE FROM host_state');
    expect(canaryUploadProblems(w.deps(), w.H.s, APPROVAL)).toContain('HOST_STATE_UNAVAILABLE');
  });

  it('preparePublisherCanaryDb never clears an existing stop or pause', () => {
    const w = world({ publisherDb: true });
    w.db.run('UPDATE host_state SET global_pause = 1, emergency_stop = 1 WHERE id = 1');
    preparePublisherCanaryDb(w.db, w.H.clock);
    expect(getHostState(w.db)).toMatchObject({ emergencyStop: true, globalPause: true });
    expect(canaryUploadProblems(w.deps(), w.H.s, APPROVAL)).toEqual(expect.arrayContaining(['EMERGENCY_STOP', 'PAUSED']));
  });

  // CP-E owner run 2 (2026-12-06): the real YouTube completed the PUT with 200 + id, not the documented 201
  const as200 = (t: PublishTransport): PublishTransport => ({
    kind: t.kind,
    send: (req, c) => {
      const r = t.send(req, c);
      return req.op === 'youtube.videos.upload' && r.kind === 'RESPONSE' && r.status === 201 ? { ...r, status: 200 } : r;
    },
  });

  it('PUT completes with 200 + id: the readback (our marker, private) verifies it; UPLOADED, one PUT, then refused', async () => {
    const w = world();
    expect(await runCanaryUpload({ ...w.deps(), transport: as200(w.transport) }, w.H.s, APPROVAL)).toBe(0);
    expect(w.lines.at(-1)).toMatchObject({ ok: true, outcome: 'UPLOADED', verifiedBy: 'readback', adapterReason: 'UPLOAD_UNEXPECTED_200', readback: { privacy: 'private', status: 'PRIVATE' } });
    expect(w.puts()).toBe(1);
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(String(w.lines.at(-1)!['reason'])).toMatch(/^ALREADY_UPLOADED:/);
    expect(w.remote.objectCount('youtube')).toBe(1);
  });

  it('200 + id but not readable yet: stays HELD; status later reads it back by id and closes it with a RECONCILED receipt once', async () => {
    const w = world();
    w.inner.script('youtube.videos.list', { kind: 'RESPONSE', status: 200, headers: {}, body: { items: [] } });
    expect(await runCanaryUpload({ ...w.deps(), transport: as200(w.transport) }, w.H.s, APPROVAL)).toBe(1);
    expect(w.lines.at(-1)).toMatchObject({ ok: false, outcome: 'HELD', reason: 'UPLOAD_UNEXPECTED_200' });
    expect(canaryAttempts(w.db, w.H.s, APPROVAL)[0]!.reconciled).toBeNull();
    expect(runCanaryStatus(w.deps(), w.H.s, APPROVAL)).toBe(0);
    expect(w.lines.at(-1)).toMatchObject({ ok: true, privacy: 'private', markerMatches: true, reconciled: 'HELD attempt closed by id readback' });
    expect(canaryAttempts(w.db, w.H.s, APPROVAL)[0]!.reconciled).toMatchObject({ by: 'id-readback', heldReason: 'UPLOAD_UNEXPECTED_200' });
    expect(runCanaryStatus(w.deps(), w.H.s, APPROVAL)).toBe(0);
    expect(w.lines.at(-1)!['reconciled']).toBeUndefined();
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(String(w.lines.at(-1)!['reason'])).toMatch(/^ALREADY_UPLOADED:/);
    expect(w.puts()).toBe(1);
  });

  it('200 + id whose readback lacks our marker stays HELD (never claimed as ours)', async () => {
    const w = world();
    const strip: PublishTransport = {
      kind: w.transport.kind,
      send: (req, c) => {
        const r = as200(w.transport).send(req, c);
        if (req.op !== 'youtube.videos.list' || r.kind !== 'RESPONSE') return r;
        const b = JSON.parse(JSON.stringify(r.body)) as { items?: { snippet?: { tags?: string[] } }[] };
        for (const it of b.items ?? []) if (it.snippet) it.snippet.tags = [];
        return { ...r, body: b };
      },
    };
    expect(await runCanaryUpload({ ...w.deps(), transport: strip }, w.H.s, APPROVAL)).toBe(1);
    expect(w.lines.at(-1)).toMatchObject({ ok: false, outcome: 'HELD' });
    // status still reports the video by id (it is private), but shows the marker mismatch and does not close the attempt
    runCanaryStatus({ ...w.deps(), transport: strip }, w.H.s, APPROVAL);
    expect(w.lines.at(-1)).toMatchObject({ markerMatches: false });
    expect(w.lines.at(-1)!['reconciled']).toBeUndefined();
    expect(canaryAttempts(w.db, w.H.s, APPROVAL)[0]!.reconciled).toBeNull();
    expect(await runCanaryUpload(w.deps(), w.H.s, APPROVAL)).toBe(1);
    expect(String(w.lines.at(-1)!['reason'])).toMatch(/^ATTEMPT_1_HELD/);
  });
});
