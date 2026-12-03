/** A2.R1 research-source hardening: FRR N-6 (geo), FRR N-4 (channel corrections), CR-A2-03 (transport wiring), YouTube Data API adapter. */
import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type https from 'node:https';
import type dns from 'node:dns';
import { AppError } from '@wr/contracts';
import { FakeClock } from '@wr/core';
import {
  fetchJsonWithRetry, guardedLookup, isoDurationSeconds, makeGuardedLookup, makeHttpsTransport, memoryYtCache, previewImport, runYouTubeApi, safeFetchJson,
  YT_API_KEY_ENV, type DnsResolveAll, type HttpsRequestFn, type Transport, type YtRunOptions,
} from '@wr/research';
import { AppService } from '@wr/service';
import { FX_CHANNELS_CSV, FX_PROFILE_A, fxTrendsCsv } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const A = 'work-rewired';
const enc = new TextEncoder();
const code = async (fn: () => unknown) => {
  try {
    await fn();
  } catch (e) {
    return (e as AppError).code ?? (e as Error).name;
  }
  return 'NO_ERROR';
};
async function drain(svc: AppService, clock: FakeClock) {
  for (let i = 0, idle = 0; i < 40 && idle < 3; i++) {
    const c = svc.research.claim('r1', 60_000);
    if (!c) {
      idle++;
      clock.advance(70_000);
      continue;
    }
    idle = 0;
    await svc.research.execute(c, 'r1');
  }
}
async function setup() {
  const clock = new FakeClock('2026-12-02T12:00:00.000Z');
  const { svc } = newService({ clock });
  const owner = svc.ownerPrincipal();
  seedTwoChannels(svc, owner);
  svc.research.setProfile(owner, WS, A, { body: FX_PROFILE_A, dataClass: 'FIXTURE' });
  return { svc, clock, owner };
}

describe('FRR N-6 Trends geo cross-check', () => {
  const now = '2026-12-02T12:00:00Z';
  const csv = (label: string) => fxTrendsCsv().replaceAll('(United States)', `(${label})`);
  it('an unknown meta geo is refused at file level, so it can never feed a country demand series', async () => {
    const de = previewImport('wr.trends-csv/1', enc.encode(csv('Germany')), { now, meta: { geo: 'DE', property: 'web', retrievedAt: '2026-12-01T08:00:00Z' } });
    expect(de.errors.filter((e) => e.row === 0).map((e) => e.code)).toContain('GEO_UNKNOWN');
    expect(de.rowsValid).toBe(0);
    const sub = previewImport('wr.trends-csv/1', enc.encode(csv('California')), { now, meta: { geo: 'US-CA', property: 'web', retrievedAt: '2026-12-01T08:00:00Z' } });
    expect(sub.errors.map((e) => e.code)).toContain('GEO_UNKNOWN');
    // header geography that does not match a known meta geo
    expect(previewImport('wr.trends-csv/1', enc.encode(csv('Canada')), { now, meta: { geo: 'US', property: 'web', retrievedAt: '2026-12-01T08:00:00Z' } }).errors.map((e) => e.code)).toContain('GEO_MISMATCH');
    expect(previewImport('wr.trends-csv/1', enc.encode(csv('Worldwide')), { now, meta: { geo: 'US', property: 'web', retrievedAt: '2026-12-01T08:00:00Z' } }).errors.map((e) => e.code)).toContain('GEO_MISMATCH');
    expect(previewImport('wr.trends-csv/1', enc.encode(fxTrendsCsv()), { now, meta: { geo: 'US', property: 'web', retrievedAt: '2026-12-01T08:00:00Z' } }).errors).toEqual([]);
    // through the service: even VALID_ROWS_ONLY cannot commit it
    const { svc, owner } = await setup();
    const p = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.trends-csv/1', sourceId: 'google-trends', content: csv('Germany'), partialPolicy: 'VALID_ROWS_ONLY', meta: { geo: 'DE', property: 'web', retrievedAt: '2026-12-01T08:00:00Z' } });
    const c = svc.research.commitImport(owner, WS, A, p.receipt.importId);
    expect(c.receipt.status).toBe('REJECTED');
    expect(svc.research.trendSeries(owner, WS, A)).toEqual([]);
    svc.close();
  });
});

describe('FRR N-4 channel snapshot corrections', () => {
  it('a corrected channel snapshot (same competitor + observed_at, different values) is reported; the original stays', async () => {
    const { svc, clock, owner } = await setup();
    const p0 = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.youtube-channels/1', sourceId: 'youtube', content: FX_CHANNELS_CSV, partialPolicy: 'VALID_ROWS_ONLY' });
    svc.research.commitImport(owner, WS, A, p0.receipt.importId);
    await drain(svc, clock);
    const fixed = FX_CHANNELS_CSV.replace(',120000,ROUNDED,', ',130000,ROUNDED,');
    expect(fixed).not.toBe(FX_CHANNELS_CSV);
    const p = svc.research.previewImport(owner, WS, A, { schemaId: 'wr.youtube-channels/1', sourceId: 'youtube', content: fixed, partialPolicy: 'VALID_ROWS_ONLY' });
    svc.research.commitImport(owner, WS, A, p.receipt.importId);
    await drain(svc, clock);
    const r = svc.research.getImport(owner, WS, A, p.receipt.importId);
    expect(r.status).toBe('COMMITTED');
    expect(r.observationsAdded).toBe(0);
    expect(r.reason ?? '').toMatch(/CONFLICTING_SNAPSHOT.*channel:fx-alpha@/);
    expect(r.reason ?? '').not.toMatch(/fx-beta/);
    const alpha = svc.research.competitors(owner, WS, A).filter((c) => c.competitorId === 'fx-alpha');
    expect(alpha.map((c) => c.subscribers)).toEqual([120000]);
    svc.close();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// CR-A2-03: the real transport, with an injected request function (no sockets, no DNS, no network)
type FakeReq = EventEmitter & { destroy: (e?: Error) => FakeReq; end: () => FakeReq };
function mockRequest(behave: 'ok' | 'big' | 'hang', body = '{"ok":true}') {
  const seen: https.RequestOptions[] = [];
  const fn: HttpsRequestFn = (opts, cb) => {
    seen.push(opts);
    const req = new EventEmitter() as FakeReq;
    let dead = false;
    let res: PassThrough | null = null;
    req.destroy = (e) => {
      if (!dead) {
        dead = true;
        res?.destroy();
        process.nextTick(() => {
          if (e) req.emit('error', e);
          req.emit('close');
        });
      }
      return req;
    };
    req.end = () => {
      if (behave === 'hang') return req;
      setImmediate(() => {
        const r = Object.assign(new PassThrough(), { statusCode: 200, headers: { 'content-type': 'application/json' } });
        res = r;
        cb(r as never);
        if (behave === 'big') for (let i = 0; i < 10 && !dead; i++) r.write(Buffer.alloc(100, 0x20));
        else r.write(body);
        if (!dead) r.end();
      });
      return req;
    };
    return req as never;
  };
  return { fn, seen };
}
const LIM = { timeoutMs: 2_000, maxBytes: 250 };

describe('CR-A2-03 guarded DNS is wired into the HTTPS transport', () => {
  it('request options: guarded lookup, no shared keep-alive agent, port 443, only allowlisted extra headers', async () => {
    const m = mockRequest('ok');
    const t = makeHttpsTransport(m.fn);
    const r = await t(new URL('https://api.github.com/repos/a/b'), LIM);
    expect(r.status).toBe(200);
    expect(m.seen).toHaveLength(1);
    expect(m.seen[0]!.lookup).toBe(guardedLookup);
    expect(m.seen[0]!.agent).toBe(false);
    expect(m.seen[0]!.port).toBe(443);
    expect(m.seen[0]!.method).toBe('GET');
    const hdr = Object.keys(m.seen[0]!.headers as Record<string, string>).map((k) => k.toLowerCase());
    expect(hdr.filter((k) => ['authorization', 'cookie', 'x-goog-api-key'].includes(k))).toEqual([]);
    await t(new URL('https://www.googleapis.com/youtube/v3/videos?id=x'), LIM, { 'x-goog-api-key': 'k' });
    expect((m.seen[1]!.headers as Record<string, string>)['x-goog-api-key']).toBe('k');
    expect(await code(() => t(new URL('https://api.github.com/repos/a/b'), LIM, { authorization: 'Bearer x' }))).toBe('NETWORK_BLOCKED');
    expect(await code(() => t(new URL('http://api.github.com/repos/a/b'), LIM))).toBe('NETWORK_BLOCKED');
    expect(await code(() => t(new URL('https://api.github.com:8443/repos/a/b'), LIM))).toBe('NETWORK_BLOCKED');
    expect(m.seen).toHaveLength(2);
  });

  it('response size and time limits are enforced inside the transport', async () => {
    const big = mockRequest('big');
    const e1 = await makeHttpsTransport(big.fn)(new URL('https://api.github.com/repos/a/b'), LIM).catch((e: AppError) => e);
    expect((e1 as AppError).code).toBe('NETWORK_BLOCKED');
    expect((e1 as AppError).message).toMatch(/larger than 250/);
    const hang = mockRequest('hang');
    const e2 = await makeHttpsTransport(hang.fn)(new URL('https://api.github.com/repos/a/b'), { timeoutMs: 30, maxBytes: 1000 }).catch((e: AppError) => e);
    expect((e2 as AppError).code).toBe('NETWORK_BLOCKED');
    expect((e2 as AppError).message).toMatch(/deadline/);
  });

  it('guarded lookup: empty answers, mixed public/private answers and rebinding are refused', async () => {
    const answers: dns.LookupAddress[][] = [];
    const resolve: DnsResolveAll = (_h, _o, cb) => cb(null, answers.shift() ?? []);
    const look = makeGuardedLookup(resolve);
    const run = (all: boolean) => new Promise<{ err: NodeJS.ErrnoException | null; addr: unknown }>((res) => look('x.example', { all }, (err, addr) => res({ err, addr })));
    answers.push([]);
    expect((await run(true)).err?.code).toBe('EBLOCKEDADDR');
    answers.push([]);
    expect((await run(false)).err?.code).toBe('EBLOCKEDADDR');
    answers.push([{ address: '8.8.8.8', family: 4 }, { address: '10.0.0.7', family: 4 }]);
    expect((await run(false)).err?.code).toBe('EBLOCKEDADDR');
    answers.push([{ address: '2606:4700:4700::1111', family: 6 }, { address: '::ffff:127.0.0.1', family: 6 }]);
    expect((await run(true)).err?.code).toBe('EBLOCKEDADDR');
    // rebinding: first answer public, the next lookup (new connection) answers loopback -> refused at connect time
    answers.push([{ address: '8.8.8.8', family: 4 }], [{ address: '127.0.0.1', family: 4 }]);
    const first = await run(false);
    expect(first.err).toBeNull();
    expect(first.addr).toBe('8.8.8.8');
    expect((await run(false)).err?.code).toBe('EBLOCKEDADDR');
    const dnsErr: DnsResolveAll = (_h, _o, cb) => cb(Object.assign(new Error('nx'), { code: 'ENOTFOUND' }), []);
    expect(await new Promise((res) => makeGuardedLookup(dnsErr)('x', {}, (e) => res(e?.code)))).toBe('ENOTFOUND');
  });

  it('URL policy, redirects, size, rate limits and bounded retries (mock transport)', async () => {
    let calls = 0;
    const reply = (status: number, body: unknown, headers: Record<string, string> = {}): Transport => async () => {
      calls++;
      return { status, headers: { 'content-type': 'application/json', ...headers }, body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) };
    };
    for (const u of ['http://api.github.com/repos/a/b', 'https://api.github.com:444/repos/a/b', 'https://evil.example/repos/a/b', 'https://127.0.0.1/repos/a/b', 'https://www.googleapis.com/youtube/v3/search?q=x', 'ftp://api.github.com/x']) {
      expect(await code(() => safeFetchJson(u, { transport: reply(200, {}) })), u).toMatch(/NETWORK_BLOCKED|SOURCE_BLOCKED/);
    }
    expect(await code(() => safeFetchJson('https://www.googleapis.com/youtube/v3/videos?id=a&key=SECRET', { transport: reply(200, {}) }))).toBe('NETWORK_BLOCKED');
    expect(await code(() => safeFetchJson('https://api.github.com/repos/a/b', { transport: reply(200, {}), apiKey: 'k' }))).toBe('NETWORK_BLOCKED');
    expect(calls).toBe(0);
    // redirect to a private / non-allowlisted host is refused, never followed (one transport call)
    expect(await code(() => safeFetchJson('https://api.github.com/repos/a/b', { transport: reply(302, '', { location: 'https://169.254.169.254/latest/meta-data' }) }))).toBe('NETWORK_BLOCKED');
    expect(calls).toBe(1);
    expect(await code(() => safeFetchJson('https://api.github.com/repos/a/b', { transport: reply(200, 'x'.repeat(300)), limits: { maxBytes: 100 } }))).toBe('NETWORK_BLOCKED');
    expect(await code(() => safeFetchJson('https://api.github.com/repos/a/b', { transport: reply(429, {}) }))).toBe('RATE_LIMITED');
    // 403 quotaExceeded: RATE_LIMITED and NOT retried
    calls = 0;
    const q = await fetchJsonWithRetry('https://www.googleapis.com/youtube/v3/videos?id=a', { transport: reply(403, { error: { errors: [{ reason: 'quotaExceeded' }] } }), apiKey: 'k', attempts: 3, sleep: async () => {} }).catch((e: AppError) => e);
    expect((q as AppError).code).toBe('RATE_LIMITED');
    expect(calls).toBe(1);
    // 5xx retried, bounded at 3 attempts even if more are asked for
    calls = 0;
    expect(await code(() => fetchJsonWithRetry('https://api.github.com/repos/a/b', { transport: reply(503, {}), attempts: 10, sleep: async () => {} }))).toBe('SOURCE_UNAVAILABLE');
    expect(calls).toBe(3);
    // transient connection reset then success
    let n = 0;
    const flaky: Transport = async () => {
      if (n++ === 0) throw Object.assign(new Error('reset'), { code: 'ECONNRESET' });
      return { status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from('{"a":1}') };
    };
    expect((await fetchJsonWithRetry('https://api.github.com/repos/a/b', { transport: flaky, attempts: 3, sleep: async () => {} })).attempts).toBe(2);
    // a blocked DNS answer is policy, never retried
    let b = 0;
    const blocked: Transport = async () => {
      b++;
      throw Object.assign(new Error('blocked'), { code: 'EBLOCKEDADDR' });
    };
    expect(await code(() => fetchJsonWithRetry('https://api.github.com/repos/a/b', { transport: blocked, attempts: 3, sleep: async () => {} }))).toBe('EBLOCKEDADDR');
    expect(b).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// YouTube Data API v3 adapter (mock transport only)
const KEY = 'AIzaFAKEfakeFAKEfakeFAKEfakeFAKEfake123';
const CH1 = `UC${'a'.repeat(22)}`;
const CH2 = `UC${'b'.repeat(22)}`;
const vid = (c: string, i: number) => `v${c}${String(i).padStart(4, '0')}xyz`;
function ytWorld(opts: { counts?: Record<string, number> } = {}) {
  const counts = opts.counts ?? { [CH1]: 60, [CH2]: 5 };
  const log: { path: string; params: Record<string, string>; key: string | undefined; url: string }[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const transport: Transport = async (url, _l, extra) => {
    log.push({ path: url.pathname, params: Object.fromEntries(url.searchParams), key: extra?.['x-goog-api-key'], url: url.toString() });
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setImmediate(r));
    inFlight--;
    const p = Object.fromEntries(url.searchParams);
    let json: unknown = {};
    if (url.pathname.endsWith('/channels')) {
      json = { items: p.id!.split(',').filter((id) => counts[id] !== undefined).map((id) => ({
        id, snippet: { title: id === CH1 ? 'Alpha =cmd' : 'Beta', customUrl: id === CH1 ? '@alpha' : '@beta' }, contentDetails: { relatedPlaylists: { uploads: `UU${id.slice(2)}` } },
        statistics: id === CH1 ? { subscriberCount: '1230000', hiddenSubscriberCount: false } : { hiddenSubscriberCount: true },
      })) };
    } else if (url.pathname.endsWith('/playlistItems')) {
      const ch = `UC${p.playlistId!.slice(2)}`;
      const start = p.pageToken ? Number(p.pageToken.slice(1)) : 0;
      const end = Math.min(counts[ch]!, start + Number(p.maxResults));
      json = { items: Array.from({ length: end - start }, (_, k) => ({ contentDetails: { videoId: vid(ch.slice(2, 3), start + k) } })), ...(end < counts[ch]! ? { nextPageToken: `p${end}` } : {}) };
    } else if (url.pathname.endsWith('/videos')) {
      json = { items: p.id!.split(',').map((id, k) => ({
        id, snippet: { title: `Video ${id}`, publishedAt: '2026-11-20T10:00:00Z' },
        contentDetails: { duration: k % 3 === 0 ? 'PT45S' : 'PT12M3S' }, statistics: k % 5 === 4 ? {} : { viewCount: String(1000 + k) },
      })) };
    }
    return { status: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(json)) };
  };
  return { transport, log, maxInFlight: () => maxInFlight };
}
const base = (w: { transport: Transport }, over: Partial<YtRunOptions> = {}): YtRunOptions => ({
  publicReadEnabled: true, ownerConfirmed: true, env: { [YT_API_KEY_ENV]: KEY },
  channels: [{ channelId: CH1, competitorId: 'comp-alpha', relevance: 5, relevanceReason: 'Same niche' }, { channelId: CH2, relevance: 3, relevanceReason: 'Adjacent' }],
  maxVideosPerChannel: 60, transport: w.transport, now: () => '2026-12-02T11:00:00.000Z', sleep: async () => {}, ...over,
});

describe('A2.R1 YouTube Data API v3 adapter (disabled by default, mock transport)', () => {
  it('BLOCKED by default and whenever one gate is closed; zero transport calls', async () => {
    const w = ytWorld();
    const d = await runYouTubeApi({ ...base(w), publicReadEnabled: false, ownerConfirmed: false, env: {} });
    expect(d.status).toBe('BLOCKED');
    expect(d.status === 'BLOCKED' && d.reasons.map((r) => r.split(':')[0])).toEqual(['PUBLIC_READ_OFF', 'OWNER_FLAG_MISSING', 'API_KEY_MISSING']);
    for (const over of [{ publicReadEnabled: false }, { ownerConfirmed: false }, { env: {} }, { env: { [YT_API_KEY_ENV]: 'short' } }, { quotaCap: 3 }] as Partial<YtRunOptions>[]) {
      const r = await runYouTubeApi(base(w, over));
      expect(r.status, JSON.stringify(over)).toBe('BLOCKED');
      expect(JSON.stringify(r)).not.toContain(KEY);
    }
    expect(w.log).toHaveLength(0);
    expect(await code(() => runYouTubeApi(base(w, { channels: Array.from({ length: 6 }, (_, i) => ({ channelId: `UC${String(i).repeat(22)}`, relevance: 1, relevanceReason: 'x' })) })))).toBe('VALIDATION_FAILED');
    expect(await code(() => runYouTubeApi(base(w, { channels: [{ channelId: '@handle', relevance: 1, relevanceReason: 'x' }] })))).toBe('VALIDATION_FAILED');
  });

  it('pagination, chunking, caps, concurrency <= 2, key only in the header, rows in the existing CSV schemas', async () => {
    const w = ytWorld();
    const r = await runYouTubeApi(base(w, { formatOverrides: { [vid('a', 3)]: { format: 'short', evidence: 'url:/shorts/ seen by owner' } } }));
    if (r.status !== 'OK') throw new Error(JSON.stringify(r));
    const byPath = (p: string) => w.log.filter((l) => l.path.endsWith(p));
    expect(byPath('/search')).toHaveLength(0);
    expect(byPath('/channels')).toHaveLength(1);
    expect(byPath('/playlistItems').map((l) => `${l.params.playlistId!.slice(0, 3)}:${l.params.maxResults}:${l.params.pageToken ?? '-'}`).sort()).toEqual(['UUa:10:p50', 'UUa:50:-', 'UUb:50:-'].sort());
    expect(byPath('/videos').map((l) => l.params.id!.split(',').length)).toEqual([50, 15]);
    expect(w.maxInFlight()).toBeLessThanOrEqual(2);
    for (const l of w.log) {
      expect(l.key).toBe(KEY);
      expect(l.url).not.toContain(KEY);
      expect(l.params.key).toBeUndefined();
    }
    expect(r.receipt.quotaUsed).toBe(w.log.length);
    expect(r.receipt.quotaUsed).toBeLessThanOrEqual(r.receipt.quotaEstimate);
    expect(r.receipt.videoRows).toBe(65);
    expect(JSON.stringify(r)).not.toContain(KEY);
    // the output enters through the existing importers with zero errors
    const now = '2026-12-02T12:00:00Z';
    const chPv = previewImport('wr.youtube-channels/1', enc.encode(r.channelsCsv), { now });
    expect(chPv.errors).toEqual([]);
    const rows = chPv.parsed.schemaId === 'wr.youtube-channels/1' ? chPv.parsed.rows : [];
    expect(rows.map((x) => [x.competitorId, x.subscribers, x.subscribersStatus, x.observedAt])).toEqual([
      ['comp-alpha', 1230000, 'ROUNDED', '2026-12-02T11:00:00.000Z'], [CH2, null, 'HIDDEN', '2026-12-02T11:00:00.000Z'],
    ]);
    const vPv = previewImport('wr.youtube-videos/1', enc.encode(r.videosCsv), { now });
    expect(vPv.errors).toEqual([]);
    const vs = vPv.parsed.schemaId === 'wr.youtube-videos/1' ? vPv.parsed.rows : [];
    expect(vs).toHaveLength(65);
    const short45 = vs.filter((v) => v.durationS === 45);
    expect(short45.length).toBeGreaterThan(0);
    // no Shorts inference from duration: <= 180 s stays unknown unless the owner says otherwise
    expect(short45.filter((v) => v.videoId !== vid('a', 3)).every((v) => v.format === 'unknown' && v.formatEvidence === null)).toBe(true);
    expect(vs.find((v) => v.videoId === vid('a', 3))).toMatchObject({ format: 'short', formatEvidence: 'owner:url:/shorts/ seen by owner' });
    expect(vs.filter((v) => v.durationS === 723).every((v) => v.format === 'long')).toBe(true);
    expect(vs.filter((v) => v.views === null).every((v) => v.viewsStatus === 'UNKNOWN' && !!v.viewsReason)).toBe(true);
    expect(vs.every((v) => v.sourceUrl?.startsWith('https://www.youtube.com/watch?v='))).toBe(true);
    // total cap: 3 channels x 50 -> <= 100 rows
    const w2 = ytWorld({ counts: { [CH1]: 60, [CH2]: 60, [`UC${'c'.repeat(22)}`]: 60 } });
    const r2 = await runYouTubeApi(base(w2, { maxVideosPerChannel: 50, channels: [CH1, CH2, `UC${'c'.repeat(22)}`].map((channelId) => ({ channelId, relevance: 2, relevanceReason: 'x' })) }));
    expect(r2.status === 'OK' && [r2.receipt.videoRows, r2.receipt.truncated]).toEqual([100, true]);
  });

  it('cache hit = zero transport calls and keeps the original observed_at; TTL expiry refetches; cache never holds the key', async () => {
    const w = ytWorld();
    const cache = memoryYtCache();
    const store: string[] = [];
    const spy = { get: cache.get, set: (k: string, e: Parameters<typeof cache.set>[1]) => (store.push(JSON.stringify(e)), cache.set(k, e)) };
    let t = '2026-12-02T11:00:00.000Z';
    const r1 = await runYouTubeApi(base(w, { cache: spy, now: () => t }));
    const n1 = w.log.length;
    expect(n1).toBeGreaterThan(0);
    t = '2026-12-02T11:30:00.000Z';
    const r2 = await runYouTubeApi(base(w, { cache: spy, now: () => t }));
    expect(w.log.length).toBe(n1);
    if (r1.status !== 'OK' || r2.status !== 'OK') throw new Error('not OK');
    expect(r2.receipt.quotaUsed).toBe(0);
    expect(r2.receipt.cacheHits).toBe(r2.receipt.requests.length);
    expect(r2.videosCsv).toBe(r1.videosCsv);
    expect(r2.channelsCsv).toContain('2026-12-02T11:00:00.000Z');
    t = '2026-12-02T18:00:01.000Z';
    await runYouTubeApi(base(w, { cache: spy, now: () => t }));
    expect(w.log.length).toBe(2 * n1);
    expect(store.join('\n')).not.toContain(KEY);
  });

  it('per-run quota hard cap counts retries; errors are redacted', async () => {
    let calls = 0;
    const flaky: Transport = async (url) => {
      calls++;
      if (calls === 1) return { status: 503, headers: { 'content-type': 'application/json' }, body: Buffer.from('{}') };
      return ytWorld({ counts: { [CH1]: 5 } }).transport(url, { timeoutMs: 1, maxBytes: 1 });
    };
    const w = { transport: flaky };
    const e = await runYouTubeApi(base(w, { channels: [{ channelId: CH1, relevance: 4, relevanceReason: 'x' }], maxVideosPerChannel: 5, quotaCap: 3 })).catch((x: AppError) => x);
    expect((e as AppError).code).toBe('RATE_LIMITED');
    expect((e as AppError).message).toMatch(/quota cap of 3/);
    expect(calls).toBe(3);
    const leaky: Transport = async () => {
      throw new AppError('SOURCE_UNAVAILABLE', `boom key=${KEY} again ${KEY}`, { retryable: false, details: [`k=${KEY}`] });
    };
    const e2 = await runYouTubeApi(base({ transport: leaky })).catch((x: AppError) => x);
    expect((e2 as AppError).code).toBe('SOURCE_UNAVAILABLE');
    expect(`${(e2 as AppError).message} ${JSON.stringify((e2 as AppError).details)}`).not.toContain(KEY);
    expect((e2 as AppError).message).toContain('[REDACTED]');
  });

  it('adapter output goes through the staged preview -> owner commit flow', async () => {
    const { svc, clock, owner } = await setup();
    const r = await runYouTubeApi(base(ytWorld({ counts: { [CH1]: 7 } }), { channels: [{ channelId: CH1, competitorId: 'comp-alpha', relevance: 5, relevanceReason: 'Same niche' }], maxVideosPerChannel: 7 }));
    if (r.status !== 'OK') throw new Error('not OK');
    for (const [schemaId, content] of [['wr.youtube-channels/1', r.channelsCsv], ['wr.youtube-videos/1', r.videosCsv]] as const) {
      const p = svc.research.previewImport(owner, WS, A, { schemaId, sourceId: 'youtube', content, evidenceClass: 'PUBLIC_READ_VERIFIED' });
      expect(p.receipt.status).toBe('PREVIEWED');
      expect(p.receipt.errors).toEqual([]);
      svc.research.commitImport(owner, WS, A, p.receipt.importId);
      await drain(svc, clock);
      expect(svc.research.getImport(owner, WS, A, p.receipt.importId).status).toBe('COMMITTED');
    }
    expect(svc.research.videos(owner, WS, A, 'comp-alpha')).toHaveLength(7);
    expect(isoDurationSeconds('PT1H2M3S')).toBe(3723);
    expect(isoDurationSeconds('P0D')).toBeNull();
    svc.close();
  });
});
