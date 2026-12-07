// WR-01.A5 S4-S6: adapters over the FIXTURE transport (Track P). No network: a static test proves it.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalJson, digest, type A5DestinationMeta, type MasterRef, type PreparedPublish, type PublishContext } from '@wr/contracts';
import {
  ambiguous,
  buildManifest,
  ENDPOINTS,
  FacebookAdapter,
  fbError,
  fbStatus,
  FixtureRemote,
  FixtureTransport,
  httpError,
  notSent,
  ok,
  TikTokAdapter,
  YouTubeAdapter,
  youtubeMarkerTag,
  ytError,
  ytList,
  ytVideo,
  type ChannelPolicy,
  type CreativeInput,
} from '../src/a5/index.ts';

const MASTER: MasterRef = { contentId: 'c1', revision: 2, sha256: 'a'.repeat(64), bytes: 1_234_567, durationSec: 45, width: 1080, height: 1920, label: 'FIXTURE' };
const POLICY: ChannelPolicy = {
  workspaceId: 'ws1',
  channelId: 'ch1',
  locale: 'en-US',
  timezone: 'America/New_York',
  youtube: { categoryId: '28', defaultTags: ['ai tools', 'automation'] },
  facebook: { pageId: '100000000000001' },
  tiktok: { defaultHashtags: ['#aitools'] },
  allowedUrlHosts: ['example.com'],
  affiliateDisclosureText: 'Disclosure: I may earn a commission from links in this post.',
  syntheticDisclosureText: 'This video contains AI-generated media.',
  paidPromotionDisclosureText: 'Paid partnership.',
};
const CREATIVE: CreativeInput = {
  kind: 'FIXTURE',
  title: 'Three automation habits for busy teams',
  hook: 'Your inbox does not need you every minute.',
  beats: ['Batch replies twice a day.'],
  cta: 'Try one this week.',
  claims: [],
  affiliate: null,
  paidPromotion: false,
  syntheticMedia: true, madeForKids: false,
};
const AT = '2026-12-10T15:00:00Z';
const manifest = buildManifest(MASTER, POLICY, CREATIVE, { youtube: { scheduleUtc: AT }, facebook: { scheduleUtc: AT }, tiktok: { scheduleUtc: AT } }).manifest!;
const meta = (p: string) => manifest.destinations.find((d) => d.meta.platform === p)!.meta as A5DestinationMeta;
const CH = 'UCfixture00000000000000';
const PAGE = '100000000000001';
const ctx = (over: Partial<PublishContext> = {}): PublishContext => ({
  accountId: 'acc1',
  destinationExternalId: CH,
  credentialRef: 'cred:main',
  marker: 'wr-intent1-r1',
  spool: { path: 'spool/c1-r2.mp4', sha256: MASTER.sha256, bytes: MASTER.bytes },
  // unit tests: a stand-in for the verified spool handle (the real one is PublisherSpool.openForSend)
  upload: { sha256: MASTER.sha256, bytes: MASTER.bytes, chunks: () => [], result: () => ({ sha256: MASTER.sha256, bytes: MASTER.bytes }) },
  ...over,
});
const fbCtx = (over: Partial<PublishContext> = {}) => ctx({ destinationExternalId: PAGE, ...over });

const yt = new YouTubeAdapter();
const fb = new FacebookAdapter();
const tt = new TikTokAdapter();
const prepYt = (c = ctx()) => yt.prepare(meta('youtube'), c) as PreparedPublish;
const prepFb = (c = fbCtx()) => fb.prepare(meta('facebook'), c) as PreparedPublish;
const LOC = { location: 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=s1' };

describe('A5 YouTube adapter', () => {
  it('prepare is deterministic, credential-free, private, and embeds the marker tag', () => {
    const a = prepYt();
    const b = prepYt();
    expect(a.requestDigest).toBe(b.requestDigest);
    expect(a.requestDigest).toBe(digest(a.requests));
    expect(canonicalJson(a.requests)).not.toContain('cred:');
    const body = a.requests[0]!.body as { snippet: { tags: string[] }; status: Record<string, unknown> };
    expect(body.snippet.tags).toContain(youtubeMarkerTag('wr-intent1-r1'));
    expect(youtubeMarkerTag('wr-intent1-r1')).toMatch(/^wrm-[a-f0-9]{12}$/);
    expect(body.status).toEqual({ privacyStatus: 'private', selfDeclaredMadeForKids: false, containsSyntheticMedia: true, publishAt: AT });
    expect(a.requests[1]).toMatchObject({ method: 'PUT', file: { spoolPath: 'spool/c1-r2.mp4', sha256: MASTER.sha256, bytes: MASTER.bytes } });
    expect(a.requests[1]!.body).toBeUndefined();
  });

  // A6 S0: since 2026-11-02 the videos.insert default for unverified projects is PUBLIC (v3 revision history), so an
  // omitted privacyStatus would publish. The adapter must send 'private' explicitly whatever the metadata says.
  it('A6 guard: privacyStatus is always sent explicitly as private, even if metadata asks for public/unlisted', () => {
    for (const p of ['public', 'unlisted', undefined]) {
      const m = { ...meta('youtube'), privacyStatus: p } as unknown as Parameters<typeof yt.prepare>[0];
      const r = yt.prepare(m, ctx());
      if ('kind' in r && r.kind === 'BLOCKED') continue; // refusing is also safe
      const status = ((r as PreparedPublish).requests[0]!.body as { status: Record<string, unknown> }).status;
      expect(Object.prototype.hasOwnProperty.call(status, 'privacyStatus')).toBe(true);
      expect(status.privacyStatus).toBe('private');
    }
  });

  it('happy path with the fixture remote: ACCEPTED then SCHEDULED readback', () => {
    const remote = new FixtureRemote();
    const t = new FixtureTransport({ remote });
    const r = yt.initiate(t, prepYt(), ctx());
    expect(r.kind).toBe('ACCEPTED');
    const id = (r as { remoteId: string }).remoteId;
    expect(yt.status(t, id, ctx())).toEqual({ kind: 'REMOTE', remoteId: id, status: 'SCHEDULED', scheduledForUtc: AT, privacy: 'private', marker: 'wr-intent1-r1' });
    expect(t.calls().map((c) => c.op)).toEqual(['youtube.videos.insert', 'youtube.videos.upload', 'youtube.videos.list']);
    expect(t.calls().every((c) => c.credentialRef === 'cred:main')).toBe(true);
  });

  it('status mapping: ms publishAt normalized; processing/private/public/failed/not found', () => {
    const s = (item: Record<string, unknown> | null) => {
      const t = new FixtureTransport().script('youtube.videos.list', ytList(item ? [item] : []));
      return yt.status(t, 'v1', ctx());
    };
    expect(s(ytVideo({ id: 'v1', publishAt: '2026-12-10T15:00:00.000Z' }))).toMatchObject({ status: 'SCHEDULED', scheduledForUtc: AT });
    expect(s(ytVideo({ id: 'v1', uploadStatus: 'uploaded', processingStatus: 'processing' }))).toMatchObject({ status: 'PROCESSING' });
    expect(s(ytVideo({ id: 'v1' }))).toMatchObject({ status: 'PRIVATE', scheduledForUtc: null });
    expect(s(ytVideo({ id: 'v1', privacyStatus: 'public' }))).toMatchObject({ status: 'PUBLISHED', privacy: 'public' });
    expect(s(ytVideo({ id: 'v1', uploadStatus: 'rejected', failureReason: 'duplicate' }))).toMatchObject({ status: 'FAILED' });
    expect(s(null)).toEqual({ kind: 'REMOTE', remoteId: 'v1', status: 'NOT_FOUND', scheduledForUtc: null, privacy: null, marker: null });
  });

  it('init NOT_SENT -> RETRYABLE (no PUT); init AMBIGUOUS -> AMBIGUOUS', () => {
    const t = new FixtureTransport().script('youtube.videos.insert', notSent());
    expect(yt.initiate(t, prepYt(), ctx())).toMatchObject({ kind: 'RETRYABLE', retryAfterMs: null });
    expect(t.calls('youtube.videos.upload')).toHaveLength(0);
    const t2 = new FixtureTransport().script('youtube.videos.insert', ambiguous());
    expect(yt.initiate(t2, prepYt(), ctx()).kind).toBe('AMBIGUOUS');
  });

  it('review P2-5: a session URI on any other host never receives the bytes or the credential', () => {
    for (const bad of ['https://evil.example/upload/youtube/v3/videos?upload_id=1', 'http://www.googleapis.com/upload/youtube/v3/videos?upload_id=1', 'https://www.googleapis.com.evil.example/upload/youtube/v3/videos?upload_id=1', 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable']) {
      const t = new FixtureTransport().script('youtube.videos.insert', ok(null, { location: bad })).script('youtube.videos.upload', ok({ id: 'x' }));
      expect(yt.initiate(t, prepYt(), ctx())).toMatchObject({ kind: 'AMBIGUOUS', reason: 'INIT_SESSION_URI_UNTRUSTED_HOST' });
      expect(t.calls('youtube.videos.upload')).toHaveLength(0);
    }
  });

  it('after a session exists, PUT NOT_SENT or AMBIGUOUS is AMBIGUOUS without a remote id', () => {
    const t = new FixtureTransport().script('youtube.videos.insert', ok(null, LOC)).script('youtube.videos.upload', notSent());
    const r = yt.initiate(t, prepYt(), ctx());
    expect(r.kind).toBe('AMBIGUOUS');
    expect('remoteId' in r).toBe(false);
    expect(t.calls('youtube.videos.upload')[0]!.url).toBe(LOC.location);
    const t2 = new FixtureTransport().script('youtube.videos.insert', ok(null, LOC)).script('youtube.videos.upload', ambiguous());
    expect(yt.initiate(t2, prepYt(), ctx()).kind).toBe('AMBIGUOUS');
    const t3 = new FixtureTransport().script('youtube.videos.insert', ok(null, LOC)).script('youtube.videos.upload', httpError(503));
    expect(yt.initiate(t3, prepYt(), ctx()).kind).toBe('AMBIGUOUS');
  });

  it.each([
    ['401', ytError(401, 'authError'), { kind: 'AUTH_REQUIRED' }],
    ['403 forbidden', ytError(403, 'forbidden'), { kind: 'AUTH_REQUIRED' }],
    ['403 quotaExceeded', ytError(403, 'quotaExceeded'), { kind: 'BLOCKED', reason: 'QUOTA_EXCEEDED' }],
    ['429 Retry-After', ytError(429, 'rateLimitExceeded', { 'Retry-After': '30' }), { kind: 'RETRYABLE', retryAfterMs: 30_000 }],
    ['503', ytError(503, 'backendError'), { kind: 'RETRYABLE', retryAfterMs: null }],
    ['400', ytError(400, 'invalidTitle'), { kind: 'BLOCKED', reason: 'HTTP_400:invalidTitle' }],
  ])('init %s is mapped before any create', (_n, res, want) => {
    const t = new FixtureTransport().script('youtube.videos.insert', res);
    expect(yt.initiate(t, prepYt(), ctx())).toMatchObject(want);
    expect(t.calls('youtube.videos.upload')).toHaveLength(0);
  });

  it('ambiguous-after-create is reconcilable by marker; restart does not duplicate', () => {
    const remote = new FixtureRemote();
    const t = new FixtureTransport({ remote }).script('youtube.videos.upload', { effect: 'REMOTE', respond: ambiguous('reset after send') });
    expect(yt.initiate(t, prepYt(), ctx()).kind).toBe('AMBIGUOUS');
    expect(remote.objectCount('youtube')).toBe(1);
    // "restart": a fresh adapter + transport over the same remote finds the object instead of uploading again
    const found = new YouTubeAdapter().findByMarker(new FixtureTransport({ remote }), ctx()) as Array<{ kind: string; marker: string }>;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'REMOTE', status: 'SCHEDULED', marker: 'wr-intent1-r1' });
    expect(remote.objectCount('youtube')).toBe(1);
  });

  it('findByMarker honours delayed visibility and ignores other markers', () => {
    const remote = new FixtureRemote({ visibilityDelayMs: 60_000 });
    const t = new FixtureTransport({ remote });
    yt.initiate(t, prepYt(ctx({ marker: 'other-marker' })), ctx({ marker: 'other-marker' }));
    expect(yt.initiate(t, prepYt(), ctx()).kind).toBe('ACCEPTED');
    expect(yt.findByMarker(t, ctx())).toEqual([]);
    remote.advance(60_000);
    const found = yt.findByMarker(t, ctx()) as unknown[];
    expect(found).toHaveLength(1);
    expect(t.calls('youtube.playlistItems.list').at(-1)!.query).toMatchObject({ playlistId: 'UUfixture00000000000000' });
  });

  it('identity: channel id readback, mismatch data, auth errors', () => {
    const t = new FixtureTransport({ remote: new FixtureRemote() });
    expect(yt.identity(t, ctx())).toEqual({ kind: 'IDENTITY', externalId: CH });
    const other = new FixtureTransport({ remote: new FixtureRemote({ youtubeChannelId: 'UCsomeoneelse000000000' }) });
    const id = yt.identity(other, ctx()) as { externalId: string };
    expect(id.externalId).not.toBe(ctx().destinationExternalId);
    expect(yt.identity(new FixtureTransport().script('youtube.channels.mine', ytError(401, 'authError')), ctx()).kind).toBe('AUTH_REQUIRED');
    expect(yt.identity(new FixtureTransport().script('youtube.channels.mine', ytError(403, 'forbidden')), ctx()).kind).toBe('AUTH_REQUIRED');
    expect(yt.identity(new FixtureTransport().script('youtube.channels.mine', ytList([])), ctx())).toEqual({ kind: 'BLOCKED', reason: 'NO_CHANNEL' });
  });

  it('refuses a tampered prepared publish without sending anything', () => {
    const p = prepYt();
    const tampered = { ...p, requests: [{ ...p.requests[0]!, body: { snippet: { title: 'x' } } }, p.requests[1]!] };
    const t = new FixtureTransport();
    expect(yt.initiate(t, tampered, ctx())).toEqual({ kind: 'BLOCKED', reason: 'PREPARED_DIGEST_MISMATCH' });
    expect(yt.initiate(t, p, ctx({ marker: 'different' }))).toEqual({ kind: 'BLOCKED', reason: 'MARKER_MISMATCH' });
    expect(t.calls()).toHaveLength(0);
  });

  it('validate: duration and aspect from capabilities', () => {
    expect(yt.validate(meta('youtube'), MASTER)).toEqual([]);
    expect(yt.validate(meta('youtube'), { ...MASTER, durationSec: 200 })).toContain('DURATION_TOO_LONG:youtube');
    expect(yt.validate(meta('youtube'), { ...MASTER, width: 1920, height: 1080 })).toContain('ASPECT_NOT_VERTICAL:youtube');
    expect(yt.validate(meta('facebook'), MASTER)).toEqual(['WRONG_PLATFORM']);
  });
});

describe('A5 Facebook adapter', () => {
  it('prepare: start/upload/finish, SCHEDULED with unix time, page must match identity', () => {
    const p = prepFb();
    expect(p.requests.map((r) => r.op)).toEqual(['facebook.reels.start', 'facebook.reels.upload', 'facebook.reels.finish']);
    expect(p.requests[0]!.url).toBe(`https://graph.facebook.com/v27.0/${PAGE}/video_reels`);
    expect(p.requests[2]!.body).toMatchObject({ upload_phase: 'finish', video_state: 'SCHEDULED', scheduled_publish_time: String(Date.parse(AT) / 1000) });
    expect(String((p.requests[2]!.body as { description: string }).description)).toContain(POLICY.syntheticDisclosureText);
    expect(p.marker).toBe('wr-intent1-r1');
    expect(fb.prepare(meta('facebook'), fbCtx({ destinationExternalId: '999999999' }))).toEqual({ kind: 'BLOCKED', reason: 'PAGE_ID_MISMATCH' });
  });

  it('happy path: ACCEPTED with early id; PROCESSING then SCHEDULED readback', () => {
    const remote = new FixtureRemote({ processingDelayMs: 120_000 });
    const t = new FixtureTransport({ remote });
    const r = fb.initiate(t, prepFb(), fbCtx());
    expect(r.kind).toBe('ACCEPTED');
    const id = (r as { remoteId: string }).remoteId;
    expect(id).toMatch(/^\d{16}$/);
    expect(t.calls('facebook.reels.upload')[0]!.url).toBe(`https://rupload.facebook.com/video-upload/fixture/${id}`);
    expect(t.calls('facebook.reels.finish')[0]!.body).toMatchObject({ video_id: id });
    expect(fb.status(t, id, fbCtx())).toMatchObject({ kind: 'REMOTE', status: 'PROCESSING' });
    remote.advance(120_000);
    expect(fb.status(t, id, fbCtx())).toMatchObject({ kind: 'REMOTE', status: 'SCHEDULED', scheduledForUtc: AT, marker: null });
  });

  it('start NOT_SENT -> RETRYABLE; start AMBIGUOUS -> AMBIGUOUS without id', () => {
    expect(fb.initiate(new FixtureTransport().script('facebook.reels.start', notSent()), prepFb(), fbCtx()).kind).toBe('RETRYABLE');
    const r = fb.initiate(new FixtureTransport().script('facebook.reels.start', ambiguous()), prepFb(), fbCtx());
    expect(r.kind).toBe('AMBIGUOUS');
    expect('remoteId' in r).toBe(false);
  });

  it('any failure after start is AMBIGUOUS carrying the early video_id; reconcile by status', () => {
    const start = ok({ video_id: '1234567890123456', upload_url: 'https://rupload.facebook.com/video-upload/v27.0/1234567890123456' });
    for (const up of [notSent(), ambiguous(), httpError(500)]) {
      const t = new FixtureTransport().script('facebook.reels.start', start).script('facebook.reels.upload', up);
      expect(fb.initiate(t, prepFb(), fbCtx())).toMatchObject({ kind: 'AMBIGUOUS', remoteId: '1234567890123456' });
    }
    const t = new FixtureTransport().script('facebook.reels.start', start).script('facebook.reels.upload', ok({ success: true })).script('facebook.reels.finish', httpError(500));
    expect(fb.initiate(t, prepFb(), fbCtx())).toMatchObject({ kind: 'AMBIGUOUS', remoteId: '1234567890123456' });
    // Stateful: finish actually applied remotely but the caller saw a timeout -> status readback proves SCHEDULED.
    const remote = new FixtureRemote();
    const t2 = new FixtureTransport({ remote }).script('facebook.reels.finish', { effect: 'REMOTE', respond: ambiguous() });
    const r = fb.initiate(t2, prepFb(), fbCtx()) as { kind: string; remoteId: string };
    expect(r.kind).toBe('AMBIGUOUS');
    expect(fb.status(t2, r.remoteId, fbCtx())).toMatchObject({ status: 'SCHEDULED', scheduledForUtc: AT });
    expect(remote.objectCount('facebook')).toBe(1);
  });

  it.each([
    ['401 / code 190', fbError(401, 190), 'AUTH_REQUIRED'],
    ['403 permission', fbError(403, 200, 'OAuthException'), 'AUTH_REQUIRED'],
    ['rate limit code 4', fbError(400, 4, 'OAuthException', { 'retry-after': '60' }), 'RETRYABLE'],
    ['500', httpError(500), 'RETRYABLE'],
  ])('start %s is mapped (nothing created)', (_n, res, kind) => {
    const r = fb.initiate(new FixtureTransport().script('facebook.reels.start', res), prepFb(), fbCtx());
    expect(r.kind).toBe(kind);
    if (kind === 'RETRYABLE' && _n.startsWith('rate')) expect(r).toMatchObject({ retryAfterMs: 60_000 });
  });

  it('identity and status mapping', () => {
    expect(fb.identity(new FixtureTransport({ remote: new FixtureRemote() }), fbCtx())).toEqual({ kind: 'IDENTITY', externalId: PAGE });
    expect(fb.identity(new FixtureTransport().script('facebook.page.identity', fbError(403, 10)), fbCtx()).kind).toBe('AUTH_REQUIRED');
    const s = (body: unknown) => fb.status(new FixtureTransport().script('facebook.video.status', ok(body)), '1', fbCtx());
    expect(s(fbStatus({ id: '1', videoStatus: 'ready', publishing: 'complete', publishStatus: 'published' }))).toMatchObject({ status: 'PUBLISHED', privacy: 'public' });
    expect(s(fbStatus({ id: '1', videoStatus: 'error' }))).toMatchObject({ status: 'FAILED' });
    expect(s(fbStatus({ id: '1', videoStatus: 'processing', processing: 'in_progress' }))).toMatchObject({ status: 'PROCESSING' });
    expect(fb.status(new FixtureTransport().script('facebook.video.status', fbError(400, 100, 'GraphMethodException')), '1', fbCtx())).toMatchObject({ status: 'NOT_FOUND' });
    expect(fb.status(new FixtureTransport().script('facebook.video.status', notSent()), '1', fbCtx()).kind).toBe('RETRYABLE');
  });

  it('findByMarker UNSUPPORTED; validate reels limits', () => {
    expect(fb.findByMarker(new FixtureTransport(), fbCtx()).kind).toBe('UNSUPPORTED');
    expect(fb.validate(meta('facebook'), MASTER)).toEqual([]);
    expect(fb.validate(meta('facebook'), { ...MASTER, durationSec: 2 })).toContain('DURATION_TOO_SHORT:facebook');
    expect(fb.validate(meta('facebook'), { ...MASTER, durationSec: 95 })).toContain('DURATION_TOO_LONG:facebook');
    expect(fb.validate(meta('facebook'), { ...MASTER, width: 1080, height: 1080 })).toContain('ASPECT_NOT_9_16:facebook');
  });
});

describe('A5 TikTok adapter and shared rules', () => {
  it('TikTok is MANUAL_REQUIRED and never touches the transport', () => {
    const t = new FixtureTransport();
    expect(tt.prepare(meta('tiktok'), ctx())).toMatchObject({ kind: 'MANUAL_REQUIRED' });
    expect(tt.identity(t, ctx()).kind).toBe('MANUAL_REQUIRED');
    expect(tt.initiate(t, { platform: 'tiktok', requests: [], requestDigest: digest([]), marker: 'm' }, ctx()).kind).toBe('MANUAL_REQUIRED');
    expect(tt.status(t, 'x', ctx()).kind).toBe('UNSUPPORTED');
    expect(tt.findByMarker(t, ctx()).kind).toBe('UNSUPPORTED');
    expect(t.calls()).toHaveLength(0);
    expect(tt.validate(meta('tiktok'), MASTER)).toEqual([]);
  });

  it('cancel is UNSUPPORTED on every adapter and sends nothing', () => {
    const t = new FixtureTransport();
    for (const a of [yt, fb, tt]) expect(a.cancel(t, 'x', ctx())).toMatchObject({ kind: 'UNSUPPORTED', reason: expect.stringContaining('owner-only') });
    expect(t.calls()).toHaveLength(0);
  });

  it('fixture transport: FIXTURE_NO_SCRIPT, secret-like refs rejected, deep-copied records', () => {
    const t = new FixtureTransport();
    expect(() => t.send({ method: 'GET', op: 'x.y', url: 'u' }, { credentialRef: 'cred:a' })).toThrow('FIXTURE_NO_SCRIPT');
    expect(() => t.send({ method: 'GET', op: 'x.y', url: 'u' }, { credentialRef: 'Bearer abc' })).toThrow('FIXTURE_SECRET_REJECTED');
    const body = { a: { b: 1 } };
    t.script('x.z', ok({ fine: true }));
    t.send({ method: 'POST', op: 'x.z', url: 'u', body }, { credentialRef: 'cred:a' });
    body.a.b = 2;
    expect(t.calls('x.z')[0]).toMatchObject({ body: { a: { b: 1 } }, credentialRef: 'cred:a' });
    expect(ENDPOINTS.youtube.insert.query).toEqual({ uploadType: 'resumable', part: 'snippet,status,paidProductPlacementDetails' }); // every body part must be in part (videos.insert docs, 2026-12-06)
  });

  it('fixture remote ids are deterministic for the same seed', () => {
    const run = () => {
      const t = new FixtureTransport({ remote: new FixtureRemote({ seed: 's1' }) });
      return [(yt.initiate(t, prepYt(), ctx()) as { remoteId: string }).remoteId, (fb.initiate(t, prepFb(), fbCtx()) as { remoteId: string }).remoteId];
    };
    expect(run()).toEqual(run());
  });

  it('static: no file under src/a5 imports node:http|https|net|tls|dns or calls fetch(', () => {
    const dir = join(import.meta.dirname, '..', 'src', 'a5');
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const f of files) {
      const src = readFileSync(join(dir, f), 'utf8');
      expect(src, f).not.toMatch(/['"](?:node:)?(?:http|https|net|tls|dns|http2|undici)['"]/);
      expect(src, f).not.toMatch(/\bfetch\s*\(/);
      expect(src, f).not.toMatch(/\bXMLHttpRequest\b|\bWebSocket\b/);
    }
  });
});
