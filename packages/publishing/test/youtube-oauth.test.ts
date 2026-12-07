// CP-D YouTube OAuth: the whole owner flow against a fake Google (injected fetch). The loopback callback is a real local
// HTTP request to 127.0.0.1; nothing leaves the machine.
import { describe, expect, it } from 'vitest';
import { connectionRef, parseConnection, urlProblems, ytConnect, ytDisconnect, ytVerify, YOUTUBE_CANARY_SCOPES, type FetchLike, type OauthIo, type SecretVault } from '../src/index.ts';

const CLIENT_ID = '123456789012-abcdefghijklmnopqrstuvwxyz012345.apps.googleusercontent.com';
const CLIENT_SECRET = 'GOCSPX-fixtureFixtureFixture1234';
const ACCESS = 'ya29.FIXTURE-ACCESS-TOKEN-0123456789';
const REFRESH = '1//FIXTURE-REFRESH-TOKEN-0123456789';
const CHANNEL = 'UCabcdefghijklmnopqrstuv';
const OTHER_CHANNEL = 'UCzzzzzzzzzzzzzzzzzzzzzz';
const SCOPE_STR = YOUTUBE_CANARY_SCOPES.join(' ');
const NOW = '2026-12-06T10:00:00.000Z';

type Reply = { status: number; body?: unknown };
interface Google {
  token?: (form: URLSearchParams) => Reply;
  channels?: (auth: string | undefined) => Reply;
  revoke?: (form: URLSearchParams) => Reply;
}
function fakeGoogle(g: Google) {
  const calls: { url: string; method: string; form?: URLSearchParams; auth?: string }[] = [];
  const fetch: FetchLike = async (url, init) => {
    const u = new URL(url);
    const form = typeof init.body === 'string' && init.headers['content-type']?.startsWith('application/x-www-form-urlencoded') ? new URLSearchParams(init.body) : undefined;
    calls.push({ url, method: init.method, ...(form ? { form } : {}), ...(init.headers['authorization'] ? { auth: init.headers['authorization'] } : {}) });
    let r: Reply = { status: 404, body: { error: 'not_found' } };
    if (u.host === 'oauth2.googleapis.com' && u.pathname === '/token') r = (g.token ?? (() => ({ status: 200, body: { access_token: ACCESS, refresh_token: REFRESH, expires_in: 3599, scope: SCOPE_STR, token_type: 'Bearer' } })))(form!);
    else if (u.host === 'oauth2.googleapis.com' && u.pathname === '/revoke') r = (g.revoke ?? (() => ({ status: 200, body: {} })))(form!);
    else if (u.pathname === '/youtube/v3/channels') r = (g.channels ?? (() => ({ status: 200, body: { items: [{ id: CHANNEL, snippet: { title: 'WR Canary', customUrl: '@wrcanary' } }] } })))(init.headers['authorization']);
    const text = r.body === undefined ? '' : JSON.stringify(r.body);
    return {
      status: r.status,
      headers: { get: () => null, forEach: () => {} },
      body: (async function* () {
        yield Buffer.from(text);
      })(),
    };
  };
  return { fetch, calls };
}
const memVault = (): SecretVault & { m: Map<string, string> } => {
  const m = new Map<string, string>();
  return { m, get: (r) => m.get(r) ?? null, set: (r, v) => void m.set(r, v), delete: (r) => void m.delete(r) };
};

/** Answers the trusted-window prompts; `browser` plays the owner's browser once the consent URL is printed. */
function harness(o: { fetch: FetchLike; vault?: SecretVault & { m: Map<string, string> }; clientId?: string; typed?: (phrase: string) => string; browser?: (url: URL) => Promise<void>; timeoutMs?: number }) {
  const lines: Record<string, unknown>[] = [];
  const vault = o.vault ?? memVault();
  let pendingPhrase = '';
  const io: OauthIo = {
    out: (x) => {
      const l = x as Record<string, unknown>;
      lines.push(l);
      if (typeof l['openUrl'] === 'string') {
        const u = new URL(l['openUrl']);
        void (o.browser ?? (async (url) => void (await callback(url, { code: 'fixture-code', scope: SCOPE_STR }))))(u);
      }
      if (typeof l['typeExactly'] === 'string') pendingPhrase = l['typeExactly'];
    },
    ask: async (name) => (name === 'GOOGLE_CLIENT_ID' ? (o.clientId ?? CLIENT_ID) : CLIENT_SECRET),
    readLine: async () => (o.typed ?? ((p) => p))(pendingPhrase),
    fetch: o.fetch,
    vault,
    nowIso: () => NOW,
    nonce: () => 'n0nce123',
    ...(o.timeoutMs ? { consentTimeoutMs: o.timeoutMs } : {}),
  };
  return { io, lines, vault };
}
/** The browser following Google's redirect to the loopback listener. */
async function callback(consentUrl: URL, params: Record<string, string>, stateOverride?: string): Promise<number> {
  const redirect = consentUrl.searchParams.get('redirect_uri')!;
  const q = new URLSearchParams({ state: stateOverride ?? consentUrl.searchParams.get('state')!, ...params });
  const r = await fetch(`${redirect}/?${q.toString()}`);
  await r.text();
  return r.status;
}
const leaks = (lines: unknown[]) => JSON.stringify(lines).match(/FIXTURE-ACCESS|FIXTURE-REFRESH|GOCSPX/g) ?? [];

describe('CP-D yt-connect', () => {
  it('connects after consent + owner phrase: tokens only in the vault, exact consent URL, channel read back', async () => {
    const g = fakeGoogle({});
    const h = harness({ fetch: g.fetch });
    expect(await ytConnect(h.io, 'wr01', 'yt-canary')).toBe(0);
    const consent = new URL(h.lines.find((l) => l['openUrl'])!['openUrl'] as string);
    expect(consent.origin + consent.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(consent.searchParams.get('scope')!.split(' ').sort()).toEqual([...YOUTUBE_CANARY_SCOPES].sort());
    expect(consent.searchParams.get('code_challenge_method')).toBe('S256');
    expect(consent.searchParams.get('prompt')).toBe('consent');
    expect(consent.searchParams.get('access_type')).toBe('offline');
    expect(consent.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(consent.searchParams.get('client_secret')).toBeNull();
    // token exchange carries the PKCE verifier that matches the challenge, and the same redirect_uri
    const ex = g.calls.find((c) => c.url.endsWith('/token'))!.form!;
    expect(ex.get('grant_type')).toBe('authorization_code');
    expect(ex.get('code')).toBe('fixture-code');
    expect(ex.get('redirect_uri')).toBe(consent.searchParams.get('redirect_uri'));
    const { pkceChallenge } = await import('../src/index.ts');
    expect(pkceChallenge(ex.get('code_verifier')!)).toBe(consent.searchParams.get('code_challenge'));
    // the channel list used the fresh access token; the confirmation showed the real channel id
    expect(g.calls.find((c) => c.url.includes('/channels'))!.auth).toBe(`Bearer ${ACCESS}`);
    expect(h.lines.find((l) => l['step'] === 'channel')).toMatchObject({ channelId: CHANNEL, channelTitle: 'WR Canary', typeExactly: `CONNECT ${CHANNEL} n0nce123` });
    const rec = parseConnection(h.vault.m.get(connectionRef('wr01', 'yt-canary'))!);
    expect(rec).toMatchObject({ refreshToken: REFRESH, clientSecret: CLIENT_SECRET, channelId: CHANNEL, connectedAt: NOW });
    expect(leaks(h.lines)).toEqual([]);
    expect(g.calls.some((c) => c.url.endsWith('/revoke'))).toBe(false);
  });

  it('a forged callback (wrong state) gets 400 and does not end the flow; the real one does', async () => {
    const g = fakeGoogle({});
    let forged = 0;
    const h = harness({
      fetch: g.fetch,
      browser: async (u) => {
        forged = await callback(u, { code: 'attacker-code', scope: SCOPE_STR }, 'forged-state');
        await callback(u, { error: 'access_denied' }, 'forged-state');
        await callback(u, { code: 'fixture-code', scope: SCOPE_STR });
      },
    });
    expect(await ytConnect(h.io, 'wr01', 'yt-canary')).toBe(0);
    expect(forged).toBe(400);
    expect(g.calls.filter((c) => c.url.endsWith('/token')).map((c) => c.form!.get('code'))).toEqual(['fixture-code']);
  });

  it('owner denies consent or unticks a scope: nothing exchanged, nothing stored', async () => {
    const denied: Record<string, string>[] = [{ error: 'access_denied' }, { code: 'c', scope: YOUTUBE_CANARY_SCOPES[0]! }];
    for (const params of denied) {
      const g = fakeGoogle({});
      const h = harness({ fetch: g.fetch, browser: async (u) => void (await callback(u, params)) });
      expect(await ytConnect(h.io, 'wr01', 'yt-canary')).toBe(1);
      expect(String(h.lines.at(-1)!['reason'])).toMatch(/^(CONSENT_ERROR:access_denied|GRANTED_SCOPES_WRONG)/);
      expect(g.calls).toEqual([]);
      expect(h.vault.m.size).toBe(0);
    }
  });

  it('token response with a missing scope or no refresh token is refused; Google error text is never echoed', async () => {
    const cases: Array<[Google['token'], RegExp]> = [
      [() => ({ status: 200, body: { access_token: ACCESS, refresh_token: REFRESH, scope: YOUTUBE_CANARY_SCOPES[0], token_type: 'Bearer' } }), /^GRANTED_SCOPES_WRONG:SCOPE_MISSING/],
      [() => ({ status: 200, body: { access_token: ACCESS, scope: SCOPE_STR, token_type: 'Bearer' } }), /^REFRESH_TOKEN_MISSING$/],
      [() => ({ status: 400, body: { error: 'invalid_client', error_description: `secret ${CLIENT_SECRET} is wrong` } }), /^TOKEN_EXCHANGE_FAILED:400:invalid_client$/],
    ];
    for (const [token, want] of cases) {
      const g = fakeGoogle({ token });
      const h = harness({ fetch: g.fetch });
      expect(await ytConnect(h.io, 'wr01', 'yt-canary')).toBe(1);
      expect(String(h.lines.at(-1)!['reason'])).toMatch(want);
      expect(h.vault.m.size).toBe(0);
      expect(leaks(h.lines)).toEqual([]);
    }
  });

  it('wrong owner phrase or an account without a channel: the grant is revoked and nothing is stored', async () => {
    const g1 = fakeGoogle({});
    const h1 = harness({ fetch: g1.fetch, typed: () => 'CONNECT something-else' });
    expect(await ytConnect(h1.io, 'wr01', 'yt-canary')).toBe(1);
    expect(h1.lines.at(-1)).toMatchObject({ reason: 'OWNER_CONFIRMATION_MISMATCH', revoke: 'REVOKED' });
    expect(g1.calls.find((c) => c.url.endsWith('/revoke'))!.form!.get('token')).toBe(REFRESH);
    expect(h1.vault.m.size).toBe(0);
    const g2 = fakeGoogle({ channels: () => ({ status: 200, body: { items: [] } }) });
    const h2 = harness({ fetch: g2.fetch });
    expect(await ytConnect(h2.io, 'wr01', 'yt-canary')).toBe(1);
    expect(h2.lines.at(-1)).toMatchObject({ reason: 'NO_YOUTUBE_CHANNEL_ON_ACCOUNT', revoke: 'REVOKED' });
    expect(h2.vault.m.size).toBe(0);
  });

  it('bad client id is refused before any listener; an existing connection is never overwritten; consent times out', async () => {
    const g = fakeGoogle({});
    const h = harness({ fetch: g.fetch, clientId: 'not-a-client-id' });
    expect(await ytConnect(h.io, 'wr01', 'yt-canary')).toBe(1);
    expect(h.lines.some((l) => l['openUrl'])).toBe(false);
    expect(h.lines.at(-1)).toMatchObject({ reason: 'CLIENT_ID_INVALID' });
    const v = memVault();
    expect(await ytConnect(harness({ fetch: g.fetch, vault: v }).io, 'wr01', 'yt-canary')).toBe(0);
    const again = harness({ fetch: g.fetch, vault: v });
    expect(await ytConnect(again.io, 'wr01', 'yt-canary')).toBe(1);
    expect(again.lines.at(-1)).toMatchObject({ reason: 'ALREADY_CONNECTED', channelId: CHANNEL, fix: 'yt-disconnect wr01 yt-canary' });
    const slow = harness({ fetch: g.fetch, browser: async () => {}, timeoutMs: 150 });
    expect(await ytConnect(slow.io, 'wr01', 'yt-canary')).toBe(1);
    expect(slow.lines.at(-1)).toMatchObject({ reason: 'CONSENT_TIMEOUT' });
  });
});

describe('CP-D yt-verify / yt-disconnect', () => {
  const connected = async (g: ReturnType<typeof fakeGoogle>) => {
    const v = memVault();
    expect(await ytConnect(harness({ fetch: g.fetch, vault: v }).io, 'wr01', 'yt-canary')).toBe(0);
    return v;
  };
  it('verify refreshes, reads back the same channel and reports no token', async () => {
    const g = fakeGoogle({});
    const v = await connected(g);
    const h = harness({ fetch: g.fetch, vault: v });
    expect(await ytVerify(h.io, 'wr01', 'yt-canary')).toBe(0);
    expect(h.lines.at(-1)).toMatchObject({ ok: true, youtube: { channelId: CHANNEL }, accessTokenExpiresIn: 3599 });
    const rf = g.calls.filter((c) => c.url.endsWith('/token')).at(-1)!.form!;
    expect(rf.get('grant_type')).toBe('refresh_token');
    expect(rf.get('refresh_token')).toBe(REFRESH);
    expect(leaks(h.lines)).toEqual([]);
  });
  it('token now belongs to another channel: CHANNEL_MISMATCH; revoked/expired refresh: clear fix', async () => {
    const g = fakeGoogle({});
    const v = await connected(g);
    const wrong = fakeGoogle({ channels: () => ({ status: 200, body: { items: [{ id: OTHER_CHANNEL, snippet: { title: 'Someone else' } }] } }) });
    const h1 = harness({ fetch: wrong.fetch, vault: v });
    expect(await ytVerify(h1.io, 'wr01', 'yt-canary')).toBe(1);
    expect(h1.lines.at(-1)).toMatchObject({ reason: 'CHANNEL_MISMATCH', bound: CHANNEL, tokenChannel: OTHER_CHANNEL });
    const expired = fakeGoogle({ token: () => ({ status: 400, body: { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' } }) });
    const h2 = harness({ fetch: expired.fetch, vault: v });
    expect(await ytVerify(h2.io, 'wr01', 'yt-canary')).toBe(1);
    expect(h2.lines.at(-1)).toMatchObject({ reason: 'REFRESH_REVOKED_OR_EXPIRED' });
    expect(String(h2.lines.at(-1)!['fix'])).toContain('yt-connect wr01 yt-canary');
    const missing = fakeGoogle({ token: () => ({ status: 200, body: { access_token: ACCESS, scope: YOUTUBE_CANARY_SCOPES[1], token_type: 'Bearer' } }) });
    const h3 = harness({ fetch: missing.fetch, vault: v });
    expect(await ytVerify(h3.io, 'wr01', 'yt-canary')).toBe(1);
    expect(String(h3.lines.at(-1)!['reason'])).toMatch(/^GRANTED_SCOPES_WRONG:SCOPE_MISSING/);
  });
  it('verify without a connection says how to connect; disconnect revokes then deletes, and is idempotent', async () => {
    const g = fakeGoogle({});
    const none = harness({ fetch: g.fetch });
    expect(await ytVerify(none.io, 'wr01', 'yt-canary')).toBe(1);
    expect(none.lines.at(-1)).toMatchObject({ reason: 'NOT_CONNECTED', fix: 'yt-connect wr01 yt-canary' });
    const v = await connected(g);
    const h = harness({ fetch: g.fetch, vault: v });
    expect(await ytDisconnect(h.io, 'wr01', 'yt-canary')).toBe(0);
    expect(h.lines.at(-1)).toMatchObject({ state: 'DISCONNECTED', revoke: 'REVOKED', youtubeChannelId: CHANNEL });
    expect(v.m.size).toBe(0);
    expect(await ytDisconnect(harness({ fetch: g.fetch, vault: v }).io, 'wr01', 'yt-canary')).toBe(0);
    const offline: FetchLike = async () => {
      throw new TypeError('fetch failed');
    };
    const v2 = await connected(g);
    const h2 = harness({ fetch: offline, vault: v2 });
    expect(await ytDisconnect(h2.io, 'wr01', 'yt-canary')).toBe(0);
    expect(String(h2.lines.at(-1)!['revoke'])).toMatch(/^FAILED:FETCH_ERROR/);
    expect(v2.m.size).toBe(0);
  });
  it('allowlist: revoke endpoint allowed, everything else on oauth2 still refused', () => {
    expect(urlProblems('https://oauth2.googleapis.com/revoke')).toEqual([]);
    expect(urlProblems('https://oauth2.googleapis.com/tokeninfo')).toContain('PATH_NOT_ALLOWED');
    expect(urlProblems('https://accounts.google.com/o/oauth2/revoke')).toContain('HOST_NOT_ALLOWED');
  });
});

describe('A6 S9 OAuth lifecycle estimate (Testing status, 7-day refresh tokens)', () => {
  it('OK, then RECONNECT_SOON within 2 days, then RECONNECT_REQUIRED; production status has no fixed expiry', async () => {
    const { oauthLifecycle } = await import('../src/index.ts');
    const at = '2026-12-06T10:00:00.000Z';
    expect(oauthLifecycle(at, '2026-12-08T10:00:00.000Z')).toMatchObject({ state: 'OK', estimatedRefreshExpiry: '2026-12-13T10:00:00.000Z' });
    expect(oauthLifecycle(at, '2026-12-11T10:00:01.000Z').state).toBe('RECONNECT_SOON');
    expect(oauthLifecycle(at, '2026-12-13T10:00:00.000Z').state).toBe('RECONNECT_REQUIRED');
    expect(oauthLifecycle(at, '2026-12-20T00:00:00.000Z', 'IN_PRODUCTION')).toMatchObject({ state: 'OK', estimatedRefreshExpiry: null });
    expect(oauthLifecycle('garbage', '2026-12-08T00:00:00.000Z').state).toBe('UNKNOWN');
  });
});
