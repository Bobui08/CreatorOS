// WR-01.A5.R1 (CR-A5-07..13, 15, 16) focused security tests. FIXTURE only: no network, fake keychain, sentinel secrets.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { digest, type PublishTransport, type TransportCtx, type TransportRequest, type TransportResult } from '@wr/contracts';
import { claimNext, enqueueJob, SealedFileKeychain, type SecretCodec } from '@wr/core';
import {
  dispatchA5ById, FixtureRemote, FixtureTransport, getIntent, isFixtureTransport, listSendJournal, LiveTransportDisabled, reconcileA5ById, resolveHeldA5, rightsAttestation, runA5PublishJob, YouTubeAdapter,
  type A5DispatchDeps, type A5RightsProvider, type A5RightsSnapshot,
} from '../src/index.ts';
import { buildAuthRequest, executeLive, livePreconditionProblems, parseLoopbackCallback, pkceChallenge, scopeProblems, urlProblems, YOUTUBE_CANARY_SCOPES, type FetchLike } from '../src/a5/live/youtube-live.ts';
import { a5Harness, CONTENT, fixtureManifest, SECRET, YT_CHANNEL, type A5H } from './a5-harness.ts';

let hs: A5H[] = [];
afterEach(() => {
  for (const x of hs) x.cleanup();
  hs = [];
});

const snap = (x: A5H, over: Partial<A5RightsSnapshot> = {}): A5RightsSnapshot => ({
  contentId: CONTENT,
  masterSha256: x.master.sha256,
  receipts: [{ receiptId: 'ar-voice', kind: 'VOICE', status: 'CLEARED', fileSha256: null }, { receiptId: 'ar-code', kind: 'CODE_ENGINE', status: 'CLEARED', fileSha256: null }],
  pending: [],
  ...over,
});
/** Harness + stored manifest receipt + account external id + rights bound into the approval (the trusted-store path). */
function r1(o: { realYouTube?: boolean } = {}) {
  const x = a5Harness();
  hs.push(x);
  x.db.run('UPDATE accounts SET external_id = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?', [YT_CHANNEL, x.s.ws, x.s.ch, 'wr-yt']);
  const d = digest(x.manifest);
  x.db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,NULL,?,?)', [
    x.s.ws, x.s.ch, 'rc-manifest-r1', `manifest:${x.s.ws}:${x.s.ch}:${d}`, 'A5_METADATA_MANIFEST', JSON.stringify({ manifest: x.manifest, digest: d, proposedBy: 'owner', problems: [] }), x.clock.nowIso(),
  ]);
  let current = snap(x);
  const calls = { n: 0 };
  const rights: A5RightsProvider = (cid) => {
    calls.n++;
    return cid === CONTENT ? current : null;
  };
  const sc0 = x.scopeFor();
  const att = rightsAttestation(current, { contentId: CONTENT, masterSha256: sc0.masterSha256, humanPlaybackDigest: sc0.humanPlaybackDigest });
  const a = x.approve(undefined, { rightsDigest: att.digest });
  const remote = new FixtureRemote({ youtubeChannelId: YT_CHANNEL, startMs: x.clock.nowMs() });
  const transport = new FixtureTransport({ remote });
  const deps = (t: PublishTransport = transport): A5DispatchDeps => ({ ...x.deps(), transport: t, ...(o.realYouTube ? { adapters: { youtube: new YouTubeAdapter() } } : {}) });
  return { x, a, ids: { intentId: x.intentId, approvalId: a.id }, rights, setRights: (s: A5RightsSnapshot) => (current = s), calls, remote, transport, deps };
}

describe('CR-A5-07 trusted storage by id', () => {
  it('dispatches from ids only: manifest, account, plan, approval and rights come from the store', () => {
    const t = r1();
    const r = dispatchA5ById(t.deps(), t.x.s, t.ids, t.rights, t.x.job);
    expect(r).toMatchObject({ kind: 'VERIFIED' });
  });
  it('a manifest that is not in the store, or an account whose stored identity differs, blocks before any call', () => {
    const t = r1();
    t.x.db.run('UPDATE accounts SET external_id = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?', ['UCattacker0000000000000', t.x.s.ws, t.x.s.ch, 'wr-yt']);
    const r = dispatchA5ById(t.deps(), t.x.s, t.ids, t.rights, t.x.job);
    expect(r).toMatchObject({ kind: 'GATE_BLOCKED' });
    expect((r as { reasons: string[] }).reasons).toContain('WRONG_DESTINATION_EXTERNAL_ID');
    // an approval whose manifest digest was never stored by the publisher (caller-held manifest) cannot be dispatched
    const u = r1();
    const other = fixtureManifest(u.x.master, { title: 'A manifest only the caller holds' });
    const a2 = u.x.approve(other, { rightsDigest: u.a.scope.rightsDigest });
    const r2 = dispatchA5ById(u.deps(), u.x.s, { ...u.ids, approvalId: a2.id }, u.rights, u.x.job);
    expect(r2).toMatchObject({ kind: 'GATE_BLOCKED', reasons: [expect.stringMatching(/^LOAD_FAILED:approved manifest is not in the publisher store/)] });
    expect(dispatchA5ById(u.deps(), u.x.s, { ...u.ids, approvalId: 'ra-missing' }, u.rights, u.x.job)).toMatchObject({ kind: 'GATE_BLOCKED' });
    expect(u.x.adapter.calls.filter((c) => c.startsWith('initiate'))).toHaveLength(0);
  });
});

describe('CR-A5-08 verified handle, hash-while-send', () => {
  it('streams the verified spool bytes once; the transport sees a matching hash', () => {
    const t = r1({ realYouTube: true });
    const r = dispatchA5ById(t.deps(), t.x.s, t.ids, t.rights, t.x.job);
    expect(r).toMatchObject({ kind: 'VERIFIED' });
    const up = t.transport.calls('youtube.videos.upload');
    expect(up).toHaveLength(1);
    expect(up[0]!.streamed).toEqual({ sha256: t.x.master.sha256, bytes: t.x.master.bytes, hashMatches: true });
  });
  it('bytes changed after verification are AMBIGUOUS (never retried), not a definite failure', () => {
    const t = r1({ realYouTube: true });
    const spoolFile = path.join(t.x.spool.root, `${t.x.master.sha256}.mp4`);
    class TamperingTransport extends FixtureTransport {
      override send(req: TransportRequest, ctx: TransportCtx): TransportResult {
        if (req.op === 'youtube.videos.upload') {
          fs.chmodSync(spoolFile, 0o644);
          const fd = fs.openSync(spoolFile, 'r+');
          fs.writeSync(fd, Buffer.from([0x42]), 0, 1, 10);
          fs.closeSync(fd);
        }
        return super.send(req, ctx);
      }
    }
    const tt = new TamperingTransport({ remote: t.remote });
    expect(isFixtureTransport(tt)).toBe(true);
    const r = dispatchA5ById(t.deps(tt), t.x.s, t.ids, t.rights, t.x.job);
    expect(r).toMatchObject({ kind: 'RECONCILE_REQUIRED' });
    expect(tt.calls('youtube.videos.upload')[0]!.streamed?.hashMatches).toBe(false);
    expect(getIntent(t.x.db, t.x.s, t.x.intentId).state).toBe('RECONCILE_REQUIRED');
  });
  it('openForSend refuses a spool file whose bytes no longer match', () => {
    const t = r1();
    const f = path.join(t.x.spool.root, `${t.x.master.sha256}.mp4`);
    fs.chmodSync(f, 0o644);
    fs.appendFileSync(f, Buffer.from([1]));
    expect(() => t.x.spool.openForSend({ path: f, sha256: t.x.master.sha256, bytes: t.x.master.bytes })).toThrow(/SPOOL_SIZE_MISMATCH/);
  });
  it('openForSend refuses a same-size swap before any byte is streamed (pre-hash on the send descriptor)', () => {
    const t = r1();
    const f = path.join(t.x.spool.root, `${t.x.master.sha256}.mp4`);
    fs.chmodSync(f, 0o644);
    const fd = fs.openSync(f, 'r+');
    fs.writeSync(fd, Buffer.from([0x5a]), 0, 1, 0);
    fs.closeSync(fd);
    expect(fs.statSync(f).size).toBe(t.x.master.bytes);
    expect(() => t.x.spool.openForSend({ path: f, sha256: t.x.master.sha256, bytes: t.x.master.bytes })).toThrow(/SPOOL_HASH_MISMATCH/);
  });
});

describe('CR-A5-09 dedicated job kind and worker', () => {
  const a5Job = (t: ReturnType<typeof r1>, payload: Record<string, unknown>) => {
    enqueueJob(t.x.db, t.x.clock, t.x.s, { id: `a5-${Math.random().toString(36).slice(2, 8)}`, runId: t.x.job.id.replace(/-publish-youtube$/, ''), kind: 'publish_a5', destination: 'youtube', payload, sideEffect: true, maxAttempts: 1 });
    const c = claimNext(t.x.db, t.x.clock, { worker: 'a5w', leaseMs: 3_600_000, kinds: ['publish_a5'] })!;
    return { id: c.id, fence: c.fence, worker: 'a5w' };
  };
  it('refuses a non-publish_a5 job and a payload with extra fields', () => {
    const t = r1();
    expect(runA5PublishJob(t.deps(), t.x.s, t.x.job, t.rights)).toEqual({ kind: 'REFUSED', reason: 'WRONG_JOB_KIND:publish' });
    const j = a5Job(t, { ...t.ids, manifest: { evil: true } });
    expect(runA5PublishJob(t.deps(), t.x.s, j, t.rights)).toEqual({ kind: 'REFUSED', reason: 'PAYLOAD_INVALID' });
  });
  it('dispatches a publish_a5 job once and never retries; the A1 worker never claims it', () => {
    const t = r1();
    // A queued (unclaimed) publish_a5 job: the A1 workflow worker must never claim it.
    const queuedId = `a5q-${Math.random().toString(36).slice(2, 8)}`;
    enqueueJob(t.x.db, t.x.clock, t.x.s, { id: queuedId, runId: t.x.job.id.replace(/-publish-youtube$/, ''), kind: 'publish_a5', destination: 'youtube', payload: t.ids, sideEffect: true, maxAttempts: 1 });
    const a1Claimed: string[] = [];
    for (let i = 0; i < 50; i++) {
      const c = t.x.svc.claim('a1w', 60_000);
      if (!c) break;
      a1Claimed.push(c.kind);
    }
    expect(a1Claimed).not.toContain('publish_a5');
    expect(t.x.db.get<{ state: string }>('SELECT state FROM jobs WHERE id = ?', [queuedId])?.state).toBe('QUEUED');
    const j = a5Job(t, t.ids);
    t.x.adapter.next = { kind: 'RETRYABLE', reason: 'rate limited', retryAfterMs: 1000 };
    const r = runA5PublishJob(t.deps(), t.x.s, j, t.rights);
    expect(r.kind).toBe('RETRYABLE'); // reported to the owner; the worker itself does not loop
    expect(t.x.adapter.calls.filter((c) => c.startsWith('initiate'))).toHaveLength(1);
  });
  it('no environment variable or self-declared transport enables a live path', () => {
    const t = r1();
    const j = a5Job(t, t.ids);
    const keep = { ...process.env };
    process.env['WR_LIVE_PUBLISHING'] = '1';
    process.env['LIVE_PUBLISHING_ENABLED'] = 'true';
    process.env['WR_A5_TRANSPORT'] = 'live';
    try {
      const fake = { kind: 'fixture' as const, send: () => ({ kind: 'RESPONSE' as const, status: 200, headers: {}, body: {} }) };
      expect(runA5PublishJob(t.deps(fake), t.x.s, j, t.rights)).toEqual({ kind: 'REFUSED', reason: 'TRANSPORT_NOT_PINNED' });
      expect(runA5PublishJob(t.deps(new LiveTransportDisabled()), t.x.s, j, t.rights)).toEqual({ kind: 'REFUSED', reason: 'TRANSPORT_NOT_PINNED' });
    } finally {
      process.env = keep;
    }
    const src = path.resolve(__dirname, '../src');
    const offenders = fs.readdirSync(src, { recursive: true }).map(String).filter((f) => f.endsWith('.ts')).filter((f) => /process\.env/.test(fs.readFileSync(path.join(src, f), 'utf8')));
    expect(offenders).toEqual([]);
  });
});

describe('CR-A5-10 atomic re-check at the send-intent tx and the final pre-network boundary', () => {
  it('rights revoked between the gate and the send-intent transaction: BLOCKED, intent stays LOCAL_QUEUED, nothing sent', () => {
    const t = r1();
    const base = t.rights;
    let n = 0;
    const flip: A5RightsProvider = (c) => (++n >= 2 ? { ...snap(t.x), receipts: [{ receiptId: 'ar-voice', kind: 'VOICE', status: 'REVOKED', fileSha256: null }] } : base(c));
    const r = dispatchA5ById(t.deps(), t.x.s, t.ids, flip, t.x.job);
    expect(r).toMatchObject({ kind: 'BLOCKED' });
    expect((r as { reason: string }).reason).toMatch(/^PRE_CALL_GATE: .*RIGHTS_REVOKED/);
    expect(getIntent(t.x.db, t.x.s, t.x.intentId).state).toBe('LOCAL_QUEUED');
    expect(t.x.adapter.calls.filter((c) => c.startsWith('initiate'))).toHaveLength(0);
  });
  it('approval revoked or lease lost right before the network: definite BLOCKED, no initiate', () => {
    const t = r1();
    const base = t.rights;
    let n = 0;
    const late: A5RightsProvider = (c) => {
      if (++n === 3) t.x.db.run('UPDATE jobs SET lease_expires_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?', ['2000-01-01T00:00:00.000Z', t.x.s.ws, t.x.s.ch, t.x.job.id]);
      return base(c);
    };
    const r = dispatchA5ById(t.deps(), t.x.s, t.ids, late, t.x.job);
    expect(r).toMatchObject({ kind: 'BLOCKED' });
    expect((r as { reason: string }).reason).toMatch(/FINAL_GATE: .*LEASE_LOST/);
    expect(t.x.adapter.calls.filter((c) => c.startsWith('initiate'))).toHaveLength(0);
    expect(getIntent(t.x.db, t.x.s, t.x.intentId).state).toBe('BLOCKED');
  });
});

describe('CR-A5-11 least-privilege installed-app OAuth (no consent, no network)', () => {
  it('requests exactly youtube.upload + youtube.readonly with PKCE S256, state and a 127.0.0.1 loopback', () => {
    expect(pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'); // RFC 7636 App. B
    const a = buildAuthRequest({ clientId: 'fixture-client.apps.example', port: 49152 });
    const u = new URL(a.url);
    expect(u.searchParams.get('scope')!.split(' ').sort()).toEqual([...YOUTUBE_CANARY_SCOPES].sort());
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('redirect_uri')).toBe('http://127.0.0.1:49152');
    expect(u.searchParams.get('client_secret')).toBeNull();
    expect(scopeProblems(['https://www.googleapis.com/auth/youtube', ...YOUTUBE_CANARY_SCOPES])).toEqual(['SCOPE_NOT_ALLOWED:https://www.googleapis.com/auth/youtube']);
    expect(parseLoopbackCallback(`http://127.0.0.1:49152/?code=abc&state=${a.state}`, a)).toEqual({ code: 'abc' });
    expect(parseLoopbackCallback('http://127.0.0.1:49152/?code=abc&state=forged', a)).toEqual({ error: 'STATE_MISMATCH' });
    expect(parseLoopbackCallback(`http://127.0.0.1:50000/?code=abc&state=${a.state}`, a)).toEqual({ error: 'CALLBACK_WRONG_ORIGIN' });
    expect(parseLoopbackCallback(`http://127.0.0.1:49152/?code=abc&state=${a.state}&scope=https://www.googleapis.com/auth/youtube`, a)).toMatchObject({ error: expect.stringMatching(/^GRANTED_SCOPES_WRONG/) });
  });
  it('sealed secret store: only codec output reaches disk; a file swapped onto another ref is refused', () => {
    const files = new Map<string, Buffer>();
    const codec: SecretCodec = { kind: 'test-sentinel', protect: (b) => Buffer.from(b.map((v) => v ^ 0x5a)), unprotect: (b) => Buffer.from(b.map((v) => v ^ 0x5a)) };
    const fsx = { mkdir: () => {}, write: (p: string, b: Buffer) => void files.set(p, b), read: (p: string) => files.get(p) ?? null, remove: (p: string) => void files.delete(p), list: () => [...files.keys()] };
    const k = new SealedFileKeychain('vault', codec, fsx);
    const ra = 'wr/ws-main/work-rewired/youtube/wr-yt';
    const rb = 'wr/ws-main/work-rewired/youtube/other';
    k.set(ra, SECRET);
    expect([...files.values()].some((b) => b.toString('utf8').includes(SECRET))).toBe(false);
    expect(k.get(ra)).toBe(SECRET);
    k.set(rb, 'sentinel-b');
    const [fa, fb] = [...files.keys()];
    files.set(fb!, files.get(fa!)!);
    expect(() => k.get(rb)).toThrow(/bound to another ref/);
    expect(JSON.stringify(k)).not.toContain(SECRET);
    // a test codec never presents itself as an OS store; refs are listed only as sealed ids
    expect(k.kind).toBe('fake');
    expect(k.listRefs()).toHaveLength(2);
    expect(k.listRefs().every((r) => /^sealed:[0-9a-f]{64}$/.test(r))).toBe(true);
  });
});

describe('CR-A5-12 owner-only HELD resolution', () => {
  const held = () => {
    const t = r1();
    t.x.adapter.next = { kind: 'AMBIGUOUS', reason: 'timeout after send' };
    expect(dispatchA5ById(t.deps(), t.x.s, t.ids, t.rights, t.x.job)).toMatchObject({ kind: 'RECONCILE_REQUIRED' });
    return t;
  };
  it('agents cannot resolve; ABANDON blocks for good and never re-uploads', () => {
    const t = held();
    const agent = { kind: 'agent', id: 'claude' } as unknown as Parameters<typeof resolveHeldA5>[1];
    expect(() => resolveHeldA5(t.deps(), agent, t.x.s, t.ids, t.rights, { kind: 'ABANDON', note: 'x' })).toThrow();
    expect(resolveHeldA5(t.deps(), t.x.owner, t.x.s, t.ids, t.rights, { kind: 'KEEP_HELD', note: 'checking studio' })).toEqual({ kind: 'KEPT_HELD' });
    expect(getIntent(t.x.db, t.x.s, t.x.intentId).state).toBe('RECONCILE_REQUIRED');
    expect(resolveHeldA5(t.deps(), t.x.owner, t.x.s, t.ids, t.rights, { kind: 'ABANDON', note: 'owner deleted it in Studio' })).toEqual({ kind: 'ABANDONED' });
    expect(getIntent(t.x.db, t.x.s, t.x.intentId).state).toBe('BLOCKED');
    expect(dispatchA5ById(t.deps(), t.x.s, t.ids, t.rights, t.x.job).kind).not.toBe('VERIFIED');
    expect(t.x.adapter.calls.filter((c) => c.startsWith('initiate'))).toHaveLength(1);
  });
  it('only the approval this intent consumed can resolve it; KEEP/ABANDON do not need the dispatch loader', () => {
    const t = held();
    const other = t.x.approve(fixtureManifest(t.x.master, { title: 'Another approval, never consumed' }), { rightsDigest: t.a.scope.rightsDigest });
    expect(resolveHeldA5(t.deps(), t.x.owner, t.x.s, { ...t.ids, approvalId: other.id }, t.rights, { kind: 'ABANDON', note: 'x' })).toEqual({ kind: 'REFUSED', reason: 'APPROVAL_NOT_CONSUMED_BY_THIS_INTENT' });
    const offline = () => {
      throw new Error('A4 store offline');
    };
    expect(resolveHeldA5(t.deps(), t.x.owner, t.x.s, t.ids, offline, { kind: 'ADOPT', remoteId: 'yt-mine' })).toMatchObject({ kind: 'REFUSED', reason: expect.stringMatching(/^LOAD_FAILED/) });
    expect(resolveHeldA5(t.deps(), t.x.owner, t.x.s, t.ids, offline, { kind: 'KEEP_HELD', note: 'checking studio' })).toEqual({ kind: 'KEPT_HELD' });
    expect(getIntent(t.x.db, t.x.s, t.x.intentId).state).toBe('RECONCILE_REQUIRED');
  });
  it('ADOPT requires a readable object carrying this intent marker', () => {
    const t = held();
    const marker = getIntent(t.x.db, t.x.s, t.x.intentId).marker!;
    t.x.adapter.readback = { kind: 'REMOTE', remoteId: 'yt-other', status: 'SCHEDULED', scheduledForUtc: '2026-12-08T23:00:00Z', privacy: 'private', marker: 'wr-someone-else-r1' };
    expect(resolveHeldA5(t.deps(), t.x.owner, t.x.s, t.ids, t.rights, { kind: 'ADOPT', remoteId: 'yt-other' })).toMatchObject({ kind: 'REFUSED', reason: expect.stringMatching(/^MARKER_MISMATCH/) });
    t.x.adapter.readback = { kind: 'REMOTE', remoteId: 'yt-mine', status: 'SCHEDULED', scheduledForUtc: '2026-12-08T23:00:00Z', privacy: 'private', marker };
    expect(resolveHeldA5(t.deps(), t.x.owner, t.x.s, t.ids, t.rights, { kind: 'ADOPT', remoteId: 'yt-mine' })).toMatchObject({ kind: 'ADOPTED', outcome: { kind: 'VERIFIED' } });
    expect(getIntent(t.x.db, t.x.s, t.x.intentId)).toMatchObject({ state: 'REMOTE_SCHEDULED', remoteId: 'yt-mine' });
  });
});

describe('CR-A5-13 rights bound to the A4 receipts, master and playback', () => {
  it('pending code/GSAP receipt -> UNKNOWN; revoked -> REVOKED; other master -> problem', () => {
    const t = r1();
    const b = { contentId: CONTENT, masterSha256: t.x.master.sha256, humanPlaybackDigest: 'p'.repeat(64) };
    expect(rightsAttestation(snap(t.x), b).status).toBe('CLEARED');
    expect(rightsAttestation(snap(t.x, { receipts: [{ receiptId: 'ar-gsap', kind: 'CODE_ENGINE', status: 'PENDING', fileSha256: null }] }), b)).toMatchObject({ status: 'UNKNOWN', problems: ['RECEIPT_ar-gsap_PENDING'] });
    expect(rightsAttestation(snap(t.x, { receipts: [{ receiptId: 'ar-voice', kind: 'VOICE', status: 'REVOKED', fileSha256: null }] }), b).status).toBe('REVOKED');
    expect(rightsAttestation(snap(t.x, { masterSha256: 'f'.repeat(64) }), b).problems).toContain('RIGHTS_NOT_FOR_THIS_MASTER');
    // the binding reports the snapshot's master (not an echo of the request), so the dispatch gate can compare it
    expect(rightsAttestation(snap(t.x, { masterSha256: 'f'.repeat(64) }), b).binding.masterSha256).toBe('f'.repeat(64));
    expect(rightsAttestation(null, b)).toMatchObject({ status: 'UNKNOWN', problems: ['RIGHTS_SNAPSHOT_MISSING'] });
    expect(rightsAttestation(snap(t.x), { ...b, humanPlaybackDigest: 'q'.repeat(64) }).digest).not.toBe(rightsAttestation(snap(t.x), b).digest);
  });
  it('a receipt revoked after approval blocks the dispatch', () => {
    const t = r1();
    t.setRights(snap(t.x, { receipts: [{ receiptId: 'ar-voice', kind: 'VOICE', status: 'REVOKED', fileSha256: null }] }));
    const r = dispatchA5ById(t.deps(), t.x.s, t.ids, t.rights, t.x.job);
    expect((r as { reasons: string[] }).reasons).toEqual(expect.arrayContaining(['RIGHTS_REVOKED', 'RIGHTS_CHANGED_SINCE_APPROVAL']));
  });
  it('the service attests from the A4 store; an unknown production is UNKNOWN', () => {
    const t = r1();
    const att = t.x.svc.publishingA5.rightsAttestation(t.x.owner, t.x.s.ws, t.x.s.ch, { contentId: 'no-such-production', masterSha256: t.x.master.sha256, humanPlaybackDigest: 'p'.repeat(64) });
    expect(att).toMatchObject({ status: 'UNKNOWN', problems: ['RIGHTS_SNAPSHOT_MISSING'] });
  });
});

describe('CR-A5-15 no retry from marker absence; durable send journal', () => {
  it('ambiguous before an id, marker not found after the window: HELD (owner), never SAFE_TO_RETRY', () => {
    const t = r1({ realYouTube: true });
    t.transport.script('youtube.videos.upload', { kind: 'AMBIGUOUS', reason: 'reset before the server read the body' }); // no remote effect
    expect(dispatchA5ById(t.deps(), t.x.s, t.ids, t.rights, t.x.job)).toMatchObject({ kind: 'RECONCILE_REQUIRED' });
    t.x.clock.advance(6 * 3600_000);
    t.remote.advance(6 * 3600_000);
    const r = reconcileA5ById(t.deps(), t.x.s, t.ids, t.rights, { visibilityWindowMs: 0 });
    expect(r).toMatchObject({ kind: 'HELD', reason: expect.stringMatching(/^MARKER_NOT_FOUND_IS_NOT_PROOF/) });
    expect(getIntent(t.x.db, t.x.s, t.x.intentId).state).toBe('RECONCILE_REQUIRED');
    dispatchA5ById(t.deps(), t.x.s, t.ids, t.rights, t.x.job);
    expect(t.transport.calls('youtube.videos.insert')).toHaveLength(1); // exactly one insert initiation
    const j = listSendJournal(t.x.db, t.x.s, t.x.intentId);
    expect(j.map((e) => e.kind)).toEqual(['INIT_SENT', 'SESSION_OPENED']);
    const sess = j[1] as { sessionRedacted: string };
    expect(sess.sessionRedacted).toContain('upload_id=<redacted>');
    expect(JSON.stringify(j)).not.toMatch(/upload_id=fx-/);
  });
  it('a 404 for a known id stays HELD', () => {
    const t = r1();
    t.x.adapter.next = { kind: 'AMBIGUOUS', reason: 'timeout', remoteId: 'yt-early' };
    dispatchA5ById(t.deps(), t.x.s, t.ids, t.rights, t.x.job);
    t.x.adapter.readback = { kind: 'REMOTE', remoteId: 'yt-early', status: 'NOT_FOUND', scheduledForUtc: null, privacy: null, marker: null };
    t.x.clock.advance(6 * 3600_000);
    expect(reconcileA5ById(t.deps(), t.x.s, t.ids, t.rights, { visibilityWindowMs: 0 })).toMatchObject({ kind: 'HELD', reason: expect.stringMatching(/^REMOTE_ID_KNOWN_BUT_NOT_READABLE/) });
  });
});

describe('CR-A5-16 request policy and the strict live executor (injected fetch, no network)', () => {
  it('insert body: private, explicit paid-placement false, made-for-kids from the content', () => {
    const t = r1({ realYouTube: true });
    dispatchA5ById(t.deps(), t.x.s, t.ids, t.rights, t.x.job);
    const body = t.transport.calls('youtube.videos.insert')[0]!.body as Record<string, Record<string, unknown>>;
    expect(body['paidProductPlacementDetails']).toEqual({ hasPaidProductPlacement: false });
    expect(body['status']!['selfDeclaredMadeForKids']).toBe(false);
    expect(livePreconditionProblems({ insertBody: body, grantedScopes: YOUTUBE_CANARY_SCOPES, attestations: { youtubeTermsAndPolicies: true, channelMonetizationAndSyntheticPolicy: true, auditOrUnverifiedPrivateUnderstood: true } })).toEqual([]);
    expect(livePreconditionProblems({ insertBody: { status: { privacyStatus: 'private' } }, grantedScopes: [], attestations: { youtubeTermsAndPolicies: false, channelMonetizationAndSyntheticPolicy: true, auditOrUnverifiedPrivateUnderstood: true } })).toEqual(
      expect.arrayContaining(['MADE_FOR_KIDS_NOT_EXPLICIT', 'PAID_PLACEMENT_NOT_EXPLICIT_FALSE', 'OWNER_ATTESTATION_MISSING:terms', `SCOPE_MISSING:${YOUTUBE_CANARY_SCOPES[0]}`]),
    );
    const kids = new YouTubeAdapter().prepare({ ...(t.x.manifest.destinations[0]!.meta as Extract<typeof t.x.manifest.destinations[0]['meta'], { platform: 'youtube' }>), selfDeclaredMadeForKids: true }, { accountId: 'wr-yt', destinationExternalId: YT_CHANNEL, credentialRef: 'r', marker: 'm', spool: { path: 'p', sha256: t.x.master.sha256, bytes: 1 } });
    expect(((kids as { requests: Array<{ body: Record<string, Record<string, unknown>> }> }).requests[0]!.body['status']!['selfDeclaredMadeForKids'])).toBe(true);
  });
  it('allowlist: https, exact hosts/paths, default port, no userinfo or fragment', () => {
    expect(urlProblems('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=x')).toEqual([]);
    expect(urlProblems('https://oauth2.googleapis.com/token')).toEqual([]);
    expect(urlProblems('http://www.googleapis.com/youtube/v3/videos')).toContain('NOT_HTTPS');
    expect(urlProblems('https://www.googleapis.com.evil.test/youtube/v3/videos')).toContain('HOST_NOT_ALLOWED');
    expect(urlProblems('https://www.googleapis.com:8443/youtube/v3/videos')).toContain('PORT_NOT_ALLOWED');
    expect(urlProblems('https://u:p@www.googleapis.com/youtube/v3/videos')).toContain('USERINFO_NOT_ALLOWED');
    expect(urlProblems('https://www.googleapis.com/drive/v3/files')).toContain('PATH_NOT_ALLOWED');
  });
  it('executor: refused URLs are never fetched; redirects/oversize after a write are AMBIGUOUS; the token never leaks', async () => {
    const TOKEN = 'ya29.SENTINEL-not-a-real-token-0001';
    const seen: string[] = [];
    const fetchOf = (status: number, body: string, headers: Record<string, string> = {}): FetchLike => async (url, init) => {
      seen.push(`${init.method} ${url} redirect=${init.redirect}`);
      const h = new Map(Object.entries(headers));
      return { status, headers: { get: (k) => h.get(k) ?? null, forEach: (cb) => h.forEach((v, k) => cb(v, k)) }, body: (async function* () { yield Buffer.from(body); })() };
    };
    const ins: TransportRequest = { method: 'POST', op: 'youtube.videos.insert', url: 'https://www.googleapis.com/upload/youtube/v3/videos', query: { uploadType: 'resumable', part: 'snippet,status' }, body: { a: 1 } };
    expect(await executeLive({ ...ins, url: 'https://evil.test/upload/youtube/v3/videos' }, { fetch: fetchOf(200, '{}'), accessToken: TOKEN })).toMatchObject({ kind: 'NOT_SENT' });
    expect(seen).toHaveLength(0);
    const red = await executeLive(ins, { fetch: fetchOf(302, '', { location: 'https://evil.test/x' }), accessToken: TOKEN });
    expect(red).toEqual({ kind: 'AMBIGUOUS', reason: 'REDIRECT_REFUSED_302' });
    expect(seen[0]).toContain('redirect=manual');
    const big = await executeLive(ins, { fetch: fetchOf(200, 'x'.repeat((1 << 20) + 1)), accessToken: TOKEN });
    expect(big).toEqual({ kind: 'AMBIGUOUS', reason: 'RESPONSE_TOO_LARGE' });
    const ok = await executeLive(ins, { fetch: fetchOf(200, '', { location: 'https://evil.test/session' }), accessToken: TOKEN });
    expect(ok).toMatchObject({ kind: 'RESPONSE', status: 200, headers: { location: 'REFUSED_UNTRUSTED_LOCATION' } });
    const read = await executeLive({ method: 'GET', op: 'youtube.channels.mine', url: 'https://www.googleapis.com/youtube/v3/channels', query: { part: 'id', mine: 'true' } }, { fetch: async () => { throw new Error('boom ' + TOKEN); }, accessToken: TOKEN });
    expect(read.kind).toBe('NOT_SENT');
    for (const r of [red, big, ok, read]) expect(JSON.stringify(r)).not.toContain(TOKEN);
    // 308 without Location is "Resume Incomplete" (status query), not a redirect; with a Location it is refused
    const st: TransportRequest = { method: 'PUT', op: 'youtube.videos.upload.status', url: 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=fx-1', query: {} };
    expect(await executeLive(st, { fetch: fetchOf(308, '', { range: 'bytes=0-99' }), accessToken: TOKEN })).toMatchObject({ kind: 'RESPONSE', status: 308, headers: { range: 'bytes=0-99' } });
    expect(await executeLive(st, { fetch: fetchOf(308, '', { location: 'https://www.googleapis.com/upload/youtube/v3/videos' }), accessToken: TOKEN })).toEqual({ kind: 'AMBIGUOUS', reason: 'REDIRECT_REFUSED_308' });
    // a query is merged into the URL's own query (the session upload_id is kept, not duplicated with a second '?')
    seen.length = 0;
    await executeLive({ ...st, query: { part: 'id' } }, { fetch: fetchOf(200, '{}'), accessToken: TOKEN });
    expect(seen[0]).toMatch(/\?uploadType=resumable&upload_id=fx-1&part=id /);
    // a 4xx on the upload PUT is classified by its status, not reported as a byte mismatch
    const sha = 'b'.repeat(64);
    const up = { sha256: sha, bytes: 5, chunks: () => [], result: () => ({ sha256: 'c'.repeat(64), bytes: 0 }) };
    const put: TransportRequest = { method: 'PUT', op: 'youtube.videos.upload', url: st.url, file: { spoolPath: 'p', sha256: sha, bytes: 5 } };
    expect(await executeLive(put, { fetch: fetchOf(400, '{"error":{}}'), accessToken: TOKEN, upload: up })).toMatchObject({ kind: 'RESPONSE', status: 400 });
    expect(await executeLive(put, { fetch: fetchOf(201, '{"id":"vid_000001"}'), accessToken: TOKEN, upload: up })).toEqual({ kind: 'AMBIGUOUS', reason: 'POST_SEND_HASH_MISMATCH' });
  });
  it('no upload handle: refused before the insert is initiated (no orphan session)', () => {
    const t = new FixtureTransport().script('youtube.videos.insert', { kind: 'RESPONSE', status: 200, headers: { location: 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=fx-1' }, body: null });
    const yt = new YouTubeAdapter();
    const meta = { platform: 'youtube' as const, title: 't', description: 'd', tags: [], categoryId: '28', defaultLanguage: 'en', containsSyntheticMedia: true, selfDeclaredMadeForKids: false, privacyStatus: 'private' as const, publishAtUtc: null };
    const c = { accountId: 'wr-yt', destinationExternalId: YT_CHANNEL, credentialRef: 'r', marker: 'm', spool: { path: 'p', sha256: 'a'.repeat(64), bytes: 1 } };
    const p = yt.prepare(meta, c);
    expect(yt.initiate(t, p as Exclude<typeof p, { kind: string }>, c)).toEqual({ kind: 'BLOCKED', reason: 'UPLOAD_HANDLE_MISSING' });
    expect(t.calls('youtube.videos.insert')).toHaveLength(0);
  });
});

describe('CR-A5-16 upload completion status', () => {
  it('only 201 Created is a verified create; 200 with an id is kept as an early id (AMBIGUOUS, reconciled by id)', () => {
    const LOC = { location: 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=fx-1' };
    const sha = 'a'.repeat(64);
    const c = { accountId: 'wr-yt', destinationExternalId: YT_CHANNEL, credentialRef: 'wr/ws-main/work-rewired/youtube/wr-yt', marker: 'wr-pi-1-r1', spool: { path: 'p', sha256: sha, bytes: 1 }, upload: { sha256: sha, bytes: 1, chunks: () => [], result: () => ({ sha256: sha, bytes: 1 }) } };
    const yt = new YouTubeAdapter();
    const meta = { platform: 'youtube' as const, title: 't', description: 'd', tags: [], categoryId: '28', defaultLanguage: 'en', containsSyntheticMedia: true, selfDeclaredMadeForKids: false, privacyStatus: 'private' as const, publishAtUtc: null };
    const run = (status: number) => {
      const t = new FixtureTransport().script('youtube.videos.insert', { kind: 'RESPONSE', status: 200, headers: LOC, body: null }).script('youtube.videos.upload', { kind: 'RESPONSE', status, headers: {}, body: { id: 'vid_000001' } });
      const p = yt.prepare(meta, c);
      return yt.initiate(t, p as Exclude<typeof p, { kind: string }>, c);
    };
    expect(run(201)).toEqual({ kind: 'ACCEPTED', remoteId: 'vid_000001' });
    expect(run(200)).toEqual({ kind: 'AMBIGUOUS', reason: 'UPLOAD_UNEXPECTED_200', remoteId: 'vid_000001' });
  });
});
