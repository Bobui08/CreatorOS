// A6 S1: the separate read-only analytics grant and the analytics sync, against a fake Google (injected fetch). The
// loopback callback is a real local request to 127.0.0.1; nothing leaves the machine.
import { describe, expect, it } from 'vitest';
import { ANALYTICS_PROFILE, analyticsConnectionRef, analyticsWindow, connectionRef, parseConnection, runAnalyticsSync, urlProblems, ytConnect, ytDisconnect, ytVerify, YOUTUBE_ANALYTICS_SCOPES, YOUTUBE_CANARY_SCOPES, type FetchLike, type OauthIo, type SecretVault } from '../src/index.ts';

const CLIENT_ID = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com';
const CLIENT_SECRET = 'GOCSPX-fixtureFixtureFixture1234';
const ACCESS = 'ya29.FIXTURE-ANALYTICS-ACCESS-0123456789';
const REFRESH = '1//FIXTURE-ANALYTICS-REFRESH-0123456789';
const CHANNEL = 'UCabcdefghijklmnopqrstuv';
const OTHER = 'UCzzzzzzzzzzzzzzzzzzzzzz';
const A_SCOPES = YOUTUBE_ANALYTICS_SCOPES.join(' ');
const NOW = '2026-12-07T10:00:00.000Z';
type Reply = { status: number; body?: unknown };

function fake(o: { channel?: string; scope?: string; reports?: (q: URLSearchParams) => Reply } = {}) {
  const calls: Array<{ url: string; auth?: string; form?: URLSearchParams }> = [];
  const fetch: FetchLike = async (url, init) => {
    const u = new URL(url);
    const form = typeof init.body === 'string' ? new URLSearchParams(init.body) : undefined;
    calls.push({ url, ...(init.headers['authorization'] ? { auth: init.headers['authorization'] } : {}), ...(form ? { form } : {}) });
    let r: Reply = { status: 404, body: {} };
    if (u.pathname === '/token') r = { status: 200, body: { access_token: ACCESS, refresh_token: REFRESH, expires_in: 3599, scope: o.scope ?? A_SCOPES, token_type: 'Bearer' } };
    else if (u.pathname === '/revoke') r = { status: 200, body: {} };
    else if (u.pathname === '/youtube/v3/channels') r = { status: 200, body: { items: [{ id: o.channel ?? CHANNEL, snippet: { title: 'WR Canary' } }] } };
    else if (u.host === 'youtubeanalytics.googleapis.com') r = (o.reports ?? (() => ({ status: 200, body: { columnHeaders: [], rows: [] } })))(u.searchParams);
    const text = r.body === undefined ? '' : JSON.stringify(r.body);
    return { status: r.status, headers: { get: () => null, forEach: () => {} }, body: (async function* () { yield Buffer.from(text); })() };
  };
  return { fetch, calls };
}
const memVault = (): SecretVault & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, get: (r) => m.get(r) ?? null, set: (r, v) => void m.set(r, v), delete: (r) => void m.delete(r) };
};
const uploadRec = (channelId = CHANNEL) => JSON.stringify({ v: 1, clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, refreshToken: '1//UPLOAD-REFRESH-0123456789', channelId, channelTitle: 'WR Canary', scopes: [...YOUTUBE_CANARY_SCOPES], connectedAt: '2026-12-02T00:00:00.000Z' });

function harness(fetch: FetchLike, vault = memVault(), scopeInCallback = A_SCOPES) {
  const lines: Record<string, unknown>[] = [];
  const asked: string[] = [];
  let phrase = '';
  const io: OauthIo = {
    out: (x) => {
      const l = x as Record<string, unknown>;
      lines.push(l);
      if (typeof l['openUrl'] === 'string') {
        const c = new URL(l['openUrl']);
        const q = new URLSearchParams({ state: c.searchParams.get('state')!, code: 'fixture-code', scope: scopeInCallback });
        void globalThis.fetch(`${c.searchParams.get('redirect_uri')}/?${q}`).then((r) => r.text());
      }
      if (typeof l['typeExactly'] === 'string') phrase = l['typeExactly'];
    },
    ask: async (n) => { asked.push(n); return n === 'GOOGLE_CLIENT_ID' ? CLIENT_ID : CLIENT_SECRET; },
    readLine: async () => phrase,
    fetch,
    vault,
    nowIso: () => NOW,
    nonce: () => 'n0nce123',
  };
  return { io, lines, vault, asked };
}
const leaks = (x: unknown) => JSON.stringify(x).match(/FIXTURE-ANALYTICS|UPLOAD-REFRESH|GOCSPX/g) ?? [];

describe('A6 analytics grant (separate, read-only)', () => {
  it('reuses the upload OAuth client, asks only for yt-analytics.readonly + youtube.readonly, stores a separate record', async () => {
    const g = fake();
    const v = memVault();
    v.m.set(connectionRef('wr01', 'yt'), uploadRec());
    const h = harness(g.fetch, v);
    expect(await ytConnect(h.io, 'wr01', 'yt', ANALYTICS_PROFILE)).toBe(0);
    expect(h.asked).toEqual([]); // no client id/secret typed again
    const consent = new URL(h.lines.find((l) => l['openUrl'])!['openUrl'] as string);
    expect(consent.searchParams.get('scope')!.split(' ').sort()).toEqual([...YOUTUBE_ANALYTICS_SCOPES].sort());
    expect(consent.searchParams.get('scope')).not.toContain('youtube.upload');
    const rec = parseConnection(v.m.get(analyticsConnectionRef('wr01', 'yt'))!);
    expect(rec).toMatchObject({ channelId: CHANNEL, refreshToken: REFRESH });
    expect(JSON.parse(v.m.get(connectionRef('wr01', 'yt'))!).refreshToken).toBe('1//UPLOAD-REFRESH-0123456789'); // upload grant untouched
    expect(h.lines.at(-1)).toMatchObject({ ok: true, step: 'yt-analytics-connect', uploads: 'IMPOSSIBLE (read-only analytics grant)' });
    expect(leaks(h.lines)).toEqual([]);
  });

  it('refuses (and revokes) a grant for a different channel than the upload connection', async () => {
    const g = fake({ channel: OTHER });
    const v = memVault();
    v.m.set(connectionRef('wr01', 'yt'), uploadRec());
    const h = harness(g.fetch, v);
    expect(await ytConnect(h.io, 'wr01', 'yt', ANALYTICS_PROFILE)).toBe(1);
    expect(h.lines.at(-1)).toMatchObject({ ok: false, reason: 'CHANNEL_MISMATCH', revoke: 'REVOKED' });
    expect(v.m.has(analyticsConnectionRef('wr01', 'yt'))).toBe(false);
  });

  it('refuses a token that carries the upload scope (scope set must be exact)', async () => {
    const g = fake({ scope: [...YOUTUBE_ANALYTICS_SCOPES, YOUTUBE_CANARY_SCOPES[0]].join(' ') });
    const v = memVault();
    v.m.set(connectionRef('wr01', 'yt'), uploadRec());
    const h = harness(g.fetch, v, A_SCOPES);
    expect(await ytConnect(h.io, 'wr01', 'yt', ANALYTICS_PROFILE)).toBe(1);
    expect(String(h.lines.at(-1)!['reason'])).toMatch(/^GRANTED_SCOPES_WRONG/);
    expect(v.m.has(analyticsConnectionRef('wr01', 'yt'))).toBe(false);
  });

  it('verify and disconnect act on the analytics record only', async () => {
    const g = fake();
    const v = memVault();
    v.m.set(connectionRef('wr01', 'yt'), uploadRec());
    v.m.set(analyticsConnectionRef('wr01', 'yt'), JSON.stringify({ ...JSON.parse(uploadRec()), refreshToken: REFRESH, scopes: [...YOUTUBE_ANALYTICS_SCOPES] }));
    const h = harness(g.fetch, v);
    expect(await ytVerify(h.io, 'wr01', 'yt', ANALYTICS_PROFILE)).toBe(0);
    expect(await ytDisconnect(h.io, 'wr01', 'yt', ANALYTICS_PROFILE)).toBe(0);
    expect(v.m.has(analyticsConnectionRef('wr01', 'yt'))).toBe(false);
    expect(v.m.has(connectionRef('wr01', 'yt'))).toBe(true);
    expect(g.calls.find((c) => c.url.endsWith('/revoke'))!.form!.get('token')).toBe(REFRESH);
  });
});

const DAY_BODY = { columnHeaders: [{ name: 'day' }, { name: 'views' }, { name: 'engagedViews' }], rows: [['2026-12-04', 3, 2], ['2026-12-05', 1, 1], ['not-a-day', 9, 9], ['2026-12-06', 'x', 1]] };

describe('A6 analytics sync', () => {
  it('settled window: ends SETTLE_DAYS before today; empty before the first settled day', () => {
    expect(analyticsWindow(NOW, { days: 28 })).toEqual({ startDate: '2026-11-07', endDate: '2026-12-04', empty: false });
    expect(analyticsWindow(NOW, { days: 28, since: '2026-12-05' }).empty).toBe(true);
  });

  it('reads the documented reports read-only, keeps raw valid rows, drops invalid ones, never leaks the token', async () => {
    const g = fake({ reports: (q) => (q.get('dimensions') === 'day' ? { status: 200, body: DAY_BODY } : { status: 200, body: { columnHeaders: [{ name: q.get('dimensions')!.split(',')[0] }, { name: 'views' }], rows: [] } }) });
    const doc = await runAnalyticsSync({ fetch: g.fetch, accessToken: ACCESS, channelId: CHANNEL, nowIso: NOW, videoIds: ['lX3_A7Sisuw', 'bad id!'], authorizationCheckedAt: NOW });
    const day = doc.reports.find((r) => r.id === 'day')!;
    expect(day).toMatchObject({ status: 'OK', columns: ['day', 'views', 'engagedViews'], rows: [['2026-12-04', 3, 2], ['2026-12-05', 1, 1]] });
    expect(day.reason).toMatch(/2 invalid rows dropped/);
    expect(doc.reports.filter((r) => r.id === 'retention').map((r) => r.videoId)).toEqual(['lX3_A7Sisuw']);
    expect(doc.reports.find((r) => r.id === 'country')!.status).toBe('EMPTY');
    const api = g.calls.filter((c) => c.url.includes('youtubeanalytics'));
    expect(api.length).toBe(doc.requests);
    expect(api.every((c) => new URL(c.url).searchParams.get('ids') === 'channel==MINE')).toBe(true);
    expect(api.every((c) => urlProblems(c.url).length === 0)).toBe(true);
    expect(new URL(api.find((c) => c.url.includes('elapsedVideoTimeRatio'))!.url).searchParams.get('filters')).toBe('video==lX3_A7Sisuw');
    expect(leaks(doc)).toEqual([]);
  });

  it('a 429 / quota error stops the whole sync (no retry, remaining reports NOT_RUN); 403 is FORBIDDEN', async () => {
    let n = 0;
    const g = fake({ reports: () => { n++; return n === 1 ? { status: 403, body: { error: { errors: [{ reason: 'forbidden' }] } } } : { status: 429, body: { error: { errors: [{ reason: 'rateLimitExceeded' }] } } }; } });
    const doc = await runAnalyticsSync({ fetch: g.fetch, accessToken: ACCESS, channelId: CHANNEL, nowIso: NOW, videoIds: [], authorizationCheckedAt: NOW });
    expect(doc.reports[0]).toMatchObject({ id: 'day', status: 'FORBIDDEN' });
    expect(doc.reports[1]).toMatchObject({ id: 'video', status: 'RATE_LIMITED' });
    expect(doc.reports.slice(2).every((r) => r.status === 'SKIPPED' && /^NOT_RUN/.test(r.reason!))).toBe(true);
    expect(n).toBe(2);
    expect(doc.stoppedEarly).toMatch(/^RATE_LIMITED:429/);
  });

  it('no settled day yet: nothing is requested and every report says INSUFFICIENT_DATA', async () => {
    const g = fake();
    const doc = await runAnalyticsSync({ fetch: g.fetch, accessToken: ACCESS, channelId: CHANNEL, nowIso: NOW, videoIds: [], since: '2026-12-06', authorizationCheckedAt: NOW });
    expect(doc.requests).toBe(0);
    expect(doc.reports.every((r) => r.status === 'SKIPPED' && r.reason!.startsWith('INSUFFICIENT_DATA'))).toBe(true);
  });

  it('the analytics host is allowlisted for reports only', () => {
    expect(urlProblems('https://youtubeanalytics.googleapis.com/v2/reports')).toEqual([]);
    expect(urlProblems('https://youtubeanalytics.googleapis.com/v2/groups')).toEqual(['PATH_NOT_ALLOWED']);
  });
});
