// A6 S1: the separate read-only analytics grant and the analytics sync, against a fake Google (injected fetch). The
// loopback callback is a real local request to 127.0.0.1; nothing leaves the machine.
import { describe, expect, it } from 'vitest';
import { YT_ANALYTICS_LIMITS, YT_REPORTS } from '@wr/contracts';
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

describe('A6 analytics depth: paging and documented report combinations', () => {
  const videoRows = (n: number, from: number) => Array.from({ length: n }, (_, i) => [`v${String(from + i).padStart(10, '0')}`, ...Array(10).fill(1)]);
  const head = (q: URLSearchParams) => [q.get('dimensions')!.split(',')[0], ...q.get('metrics')!.split(',')].map((name) => ({ name }));

  it('follows startIndex while the top-videos page is full, bounded by maxRowsPerReport; marks truncated', async () => {
    const seen: string[] = [];
    const g = fake({ reports: (q) => {
      if (q.get('dimensions') !== 'video') return { status: 200, body: { columnHeaders: head(q), rows: [] } };
      seen.push(q.get('startIndex') ?? '-');
      const start = Number(q.get('startIndex') ?? '1');
      return { status: 200, body: { columnHeaders: head(q), rows: videoRows(200, start) } };
    } });
    const doc = await runAnalyticsSync({ fetch: g.fetch, accessToken: ACCESS, channelId: CHANNEL, nowIso: NOW, videoIds: [], authorizationCheckedAt: NOW });
    const v = doc.reports.find((r) => r.id === 'video')!;
    expect(seen).toEqual(['-', '201', '401']);
    expect(v).toMatchObject({ status: 'OK', pages: 3, truncated: true });
    expect(v.rows.length).toBe(YT_ANALYTICS_LIMITS.maxRowsPerReport);
    expect(v.reason).toMatch(/truncated at 500 rows/);
    expect(doc.requests).toBe(g.calls.filter((c) => c.url.includes('youtubeanalytics')).length);
  });

  it('a short page ends paging (not truncated); a failed later page keeps page 1 and says why; non-paged reports carry no paging fields', async () => {
    let n = 0;
    const g = fake({ reports: (q) => {
      if (q.get('dimensions') !== 'video') return { status: 200, body: { columnHeaders: head(q), rows: [] } };
      n++;
      return n === 1 ? { status: 200, body: { columnHeaders: head(q), rows: videoRows(200, 1) } } : { status: 500, body: { error: { errors: [{ reason: 'backendError' }] } } };
    } });
    const doc = await runAnalyticsSync({ fetch: g.fetch, accessToken: ACCESS, channelId: CHANNEL, nowIso: NOW, videoIds: [], authorizationCheckedAt: NOW });
    const v = doc.reports.find((r) => r.id === 'video')!;
    expect(v).toMatchObject({ status: 'OK', pages: 1, truncated: true });
    expect(v.rows.length).toBe(200);
    expect(v.reason).toMatch(/page 2 not read \(HTTP_500:backendError\)/);
    expect(n).toBe(2); // no retry
    expect(doc.reports.find((r) => r.id === 'day')).not.toHaveProperty('pages');
    const g2 = fake({ reports: (q) => ({ status: 200, body: { columnHeaders: head(q), rows: q.get('dimensions') === 'video' ? videoRows(3, 1) : [] } }) });
    const d2 = await runAnalyticsSync({ fetch: g2.fetch, accessToken: ACCESS, channelId: CHANNEL, nowIso: NOW, videoIds: [], authorizationCheckedAt: NOW });
    expect(d2.reports.find((r) => r.id === 'video')).toMatchObject({ pages: 1, truncated: false });
  });

  it('a rate limit on a later page stops the sync but keeps the rows already read', async () => {
    let n = 0;
    const g = fake({ reports: (q) => {
      if (q.get('dimensions') !== 'video') return { status: 200, body: { columnHeaders: head(q), rows: [] } };
      n++;
      return n === 1 ? { status: 200, body: { columnHeaders: head(q), rows: videoRows(200, 1) } } : { status: 429, body: { error: { errors: [{ reason: 'quotaExceeded' }] } } };
    } });
    const doc = await runAnalyticsSync({ fetch: g.fetch, accessToken: ACCESS, channelId: CHANNEL, nowIso: NOW, videoIds: [], authorizationCheckedAt: NOW });
    expect(doc.reports.find((r) => r.id === 'video')).toMatchObject({ status: 'OK', truncated: true });
    expect(doc.stoppedEarly).toMatch(/^RATE_LIMITED:429/);
    expect(doc.reports.filter((r) => r.id === 'country' || r.id === 'device').every((r) => r.status === 'SKIPPED')).toBe(true);
  });

  /**
   * Checked against https://developers.google.com/youtube/analytics/channel_reports, /dimsmets/dims and /metrics on
   * 2026-12-07 (page section names). The `day` sort and the country sort/maxResults are not listed for those reports
   * but were accepted live (round 4, HTTP 200); they are marked `undocumented`, not claimed as documented.
   */
  const DOCUMENTED: Record<string, { report: string; dims: string; metrics: string[]; maxResults?: number; sortRequired?: boolean; videoFilterRequired?: boolean; undocumented?: string[] }> = {
    day: { report: 'Time-based (day)', dims: 'day', metrics: ['views', 'engagedViews', 'estimatedMinutesWatched', 'averageViewDuration', 'averageViewPercentage', 'likes', 'comments', 'shares', 'subscribersGained', 'subscribersLost'], undocumented: ['sort'] },
    video: { report: 'Top videos', dims: 'video', metrics: ['views', 'engagedViews', 'estimatedMinutesWatched', 'averageViewDuration', 'averageViewPercentage', 'likes', 'comments', 'shares', 'subscribersGained', 'subscribersLost'], maxResults: 200, sortRequired: true },
    country: { report: 'User geography (country)', dims: 'country', metrics: ['views', 'engagedViews', 'estimatedMinutesWatched', 'averageViewDuration'], undocumented: ['sort', 'maxResults'] },
    ageGender: { report: 'Viewer demographics', dims: 'ageGroup,gender', metrics: ['viewerPercentage'] },
    trafficSource: { report: 'Traffic sources', dims: 'insightTrafficSourceType', metrics: ['views', 'engagedViews', 'estimatedMinutesWatched'] },
    device: { report: 'Device type', dims: 'deviceType', metrics: ['views', 'engagedViews', 'estimatedMinutesWatched'] },
    retention: { report: 'Audience retention', dims: 'elapsedVideoTimeRatio', metrics: ['audienceWatchRatio'], videoFilterRequired: true },
  };
  it('every report spec is a documented channel-report combination (metrics, sort, maxResults, filters)', () => {
    expect(YT_REPORTS.map((r) => r.id).sort()).toEqual(Object.keys(DOCUMENTED).sort());
    for (const r of YT_REPORTS) {
      const d = DOCUMENTED[r.id]!;
      expect(r.dimensions, r.id).toBe(d.dims);
      expect(r.metrics.filter((m) => !d.metrics.includes(m)), r.id).toEqual([]);
      if (d.maxResults) expect(r.maxResults!, r.id).toBeLessThanOrEqual(d.maxResults);
      if (d.sortRequired) expect(r.sort, r.id).toBeTruthy();
      if (r.sort && !(d.undocumented ?? []).includes('sort')) expect(d.sortRequired, `${r.id}: sort only where documented`).toBe(true);
      if (r.maxResults && !(d.undocumented ?? []).includes('maxResults')) expect(d.maxResults, `${r.id}: maxResults only where documented`).toBeDefined();
      expect(Boolean(r.perVideo), r.id).toBe(Boolean(d.videoFilterRequired));
      if (r.paged) expect(r.maxResults, `${r.id}: paging needs a page size`).toBeDefined();
    }
  });
});

describe('A6 weekly re-consent in place (--renew) keeps stored analytics', () => {
  it('without --renew an existing grant is refused and the renew command is offered; --renew replaces it for the same channel, revokes nothing', async () => {
    const g = fake();
    const v = memVault();
    v.m.set(connectionRef('wr01', 'yt'), uploadRec());
    expect(await ytConnect(harness(g.fetch, v).io, 'wr01', 'yt', ANALYTICS_PROFILE)).toBe(0);
    const before = v.m.get(analyticsConnectionRef('wr01', 'yt'))!;
    const again = harness(g.fetch, v);
    expect(await ytConnect(again.io, 'wr01', 'yt', ANALYTICS_PROFILE)).toBe(1);
    expect(again.lines.at(-1)).toMatchObject({ reason: 'ALREADY_CONNECTED', renew: expect.stringMatching(/^yt-analytics-connect wr01 yt --renew/) });
    const r = harness(g.fetch, v);
    const revokesBefore = g.calls.filter((c) => c.url.endsWith('/revoke')).length;
    expect(await ytConnect(r.io, 'wr01', 'yt', ANALYTICS_PROFILE, { renew: true })).toBe(0);
    expect(r.asked).toEqual([]);
    expect(r.lines.find((l) => l['typeExactly'])!['typeExactly']).toBe(`RENEW ${CHANNEL} n0nce123`);
    expect(r.lines.at(-1)).toMatchObject({ ok: true, step: 'yt-analytics-connect --renew', previousGrant: 'REPLACED_NOT_REVOKED' });
    expect(g.calls.filter((c) => c.url.endsWith('/revoke')).length).toBe(revokesBefore);
    expect(parseConnection(v.m.get(analyticsConnectionRef('wr01', 'yt'))!)).toMatchObject({ channelId: CHANNEL, clientId: parseConnection(before).clientId });
    expect(leaks(r.lines)).toEqual([]);
  });

  it('--renew needs an existing grant, refuses another channel without revoking, and keeps the old record', async () => {
    const g = fake();
    const v = memVault();
    v.m.set(connectionRef('wr01', 'yt'), uploadRec());
    const none = harness(g.fetch, v);
    expect(await ytConnect(none.io, 'wr01', 'yt', ANALYTICS_PROFILE, { renew: true })).toBe(1);
    expect(none.lines.at(-1)).toMatchObject({ reason: 'NOT_CONNECTED' });
    expect(await ytConnect(harness(g.fetch, v).io, 'wr01', 'yt', ANALYTICS_PROFILE)).toBe(0);
    const before = v.m.get(analyticsConnectionRef('wr01', 'yt'));
    const other = fake({ channel: OTHER });
    const h = harness(other.fetch, v);
    expect(await ytConnect(h.io, 'wr01', 'yt', ANALYTICS_PROFILE, { renew: true })).toBe(1);
    expect(h.lines.at(-1)).toMatchObject({ reason: 'CHANNEL_MISMATCH', revoke: expect.stringMatching(/^SKIPPED/) });
    expect(other.calls.some((c) => c.url.endsWith('/revoke'))).toBe(false);
    expect(v.m.get(analyticsConnectionRef('wr01', 'yt'))).toBe(before);
  });
});
