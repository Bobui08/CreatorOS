import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildAuthRequest, executeLive, GOOGLE_TOKEN_ENDPOINT, LIVE_LIMITS, refreshBody, scopeProblems, tokenExchangeBody, urlProblems, YOUTUBE_ANALYTICS_SCOPES, YOUTUBE_CANARY_SCOPES, type AuthRequest, type FetchLike, parseLoopbackCallback } from './youtube-live.ts';

/**
 * WR-01.A5 CP-D: installed-app OAuth for ONE YouTube channel, run only inside the publisher process (wr-publisher).
 * Read-only: token exchange, refresh, channels.list mine=true and revoke. Nothing here uploads. Every network call goes
 * through the same HTTPS allowlist as the live transport (urlProblems); no token ever reaches a result, error or log.
 */
export const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
export const CONSENT_TIMEOUT_MS = 10 * 60_000;

export interface YoutubeConnection {
  v: 1;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  channelId: string;
  channelTitle: string;
  scopes: string[];
  connectedAt: string;
}
/** Public, non-secret view (outbox, CLI output). */
export const connectionSummary = (c: YoutubeConnection) => ({ channelId: c.channelId, channelTitle: c.channelTitle, scopes: c.scopes, connectedAt: c.connectedAt, googleProjectNumber: c.clientId.split('-')[0] });

export function parseConnection(raw: string): YoutubeConnection {
  const o = JSON.parse(raw) as Partial<YoutubeConnection>;
  const str = (v: unknown) => typeof v === 'string' && v.length > 0;
  if (o.v !== 1 || !str(o.clientId) || !str(o.clientSecret) || !str(o.refreshToken) || !str(o.channelId) || typeof o.channelTitle !== 'string' || !Array.isArray(o.scopes) || !str(o.connectedAt)) throw new Error('CONNECTION_RECORD_INVALID');
  return o as YoutubeConnection;
}

export const CLIENT_ID_RE = /^[0-9]{6,20}-[a-z0-9]{10,64}\.apps\.googleusercontent\.com$/;
export const CLIENT_SECRET_RE = /^[A-Za-z0-9_-]{16,80}$/;
export const CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{22}$/;

/** Only Google's short error code is kept (e.g. invalid_grant); error_description and anything else is dropped. */
const errCode = (body: unknown) => {
  const e = (body as { error?: unknown } | null)?.error;
  const s = typeof e === 'string' ? e : typeof (e as { status?: unknown })?.status === 'string' ? String((e as { status: string }).status) : '';
  return /^[A-Za-z_]{1,40}$/.test(s) ? s : 'unknown';
};

/** POST application/x-www-form-urlencoded to the allowlisted OAuth endpoints. No bearer, no redirect, bounded body. */
export async function postForm(fetch: FetchLike, url: string, body: string, timeoutMs: number = LIVE_LIMITS.readTimeoutMs): Promise<{ status: number; body: unknown }> {
  const bad = urlProblems(url);
  if (bad.length) throw new Error(`URL_REFUSED:${bad.join(',')}`);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body, redirect: 'manual', signal: ctl.signal });
    } catch (e) {
      throw new Error(`FETCH_ERROR:${(e as Error).name}`);
    }
    if (res.status >= 300 && res.status < 400) throw new Error(`REDIRECT_REFUSED_${res.status}`);
    const parts: Uint8Array[] = [];
    let n = 0;
    if (res.body) for await (const c of res.body) {
      n += c.byteLength;
      if (n > LIVE_LIMITS.maxResponseBytes) throw new Error('RESPONSE_TOO_LARGE');
      parts.push(c);
    }
    const text = Buffer.concat(parts).toString('utf8');
    let parsed: unknown = null;
    if (text.length) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }
    return { status: res.status, body: parsed };
  } finally {
    clearTimeout(timer);
  }
}

export interface TokenSet {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  scopes: string[];
}
function readTokens(r: { status: number; body: unknown }, what: 'EXCHANGE' | 'REFRESH', wanted: readonly string[] = YOUTUBE_CANARY_SCOPES): TokenSet {
  if (r.status !== 200) {
    const code = errCode(r.body);
    if (what === 'REFRESH' && code === 'invalid_grant') throw new Error('REFRESH_REVOKED_OR_EXPIRED');
    throw new Error(`TOKEN_${what}_FAILED:${r.status}:${code}`);
  }
  const b = (r.body ?? {}) as Record<string, unknown>;
  const at = b['access_token'];
  if (typeof at !== 'string' || !/^[\x21-\x7e]{10,4096}$/.test(at)) throw new Error(`TOKEN_${what}_MALFORMED`);
  if (b['token_type'] !== undefined && String(b['token_type']).toLowerCase() !== 'bearer') throw new Error(`TOKEN_${what}_NOT_BEARER`);
  const rt = b['refresh_token'];
  const scopes = typeof b['scope'] === 'string' ? b['scope'].split(' ').filter(Boolean) : [];
  const sp = scopeProblems(scopes, wanted);
  if (sp.length) throw new Error(`GRANTED_SCOPES_WRONG:${sp.join(',')}`.slice(0, 200));
  return { accessToken: at, refreshToken: typeof rt === 'string' && /^[\x21-\x7e]{10,4096}$/.test(rt) ? rt : null, expiresIn: Number(b['expires_in'] ?? 0), scopes };
}
export async function exchangeCode(fetch: FetchLike, o: { clientId: string; clientSecret: string; code: string; codeVerifier: string; redirectUri: string }, wanted: readonly string[] = YOUTUBE_CANARY_SCOPES): Promise<TokenSet & { refreshToken: string }> {
  const t = readTokens(await postForm(fetch, GOOGLE_TOKEN_ENDPOINT, tokenExchangeBody(o)), 'EXCHANGE', wanted);
  // prompt=consent is always sent, so Google returns a refresh token; without one the connection could not survive
  if (!t.refreshToken) throw new Error('REFRESH_TOKEN_MISSING');
  return { ...t, refreshToken: t.refreshToken };
}
export async function refreshAccess(fetch: FetchLike, c: Pick<YoutubeConnection, 'clientId' | 'clientSecret' | 'refreshToken'>, wanted: readonly string[] = YOUTUBE_CANARY_SCOPES): Promise<TokenSet> {
  return readTokens(await postForm(fetch, GOOGLE_TOKEN_ENDPOINT, refreshBody(c)), 'REFRESH', wanted);
}
/** Best effort: Google answers 200 when revoked, 400 invalid_token when it already was. Returns a short outcome. */
export async function revokeToken(fetch: FetchLike, token: string): Promise<'REVOKED' | 'ALREADY_INVALID' | `FAILED:${string}`> {
  try {
    const r = await postForm(fetch, GOOGLE_REVOKE_ENDPOINT, new URLSearchParams({ token }).toString());
    if (r.status === 200) return 'REVOKED';
    if (r.status === 400 && errCode(r.body) === 'invalid_token') return 'ALREADY_INVALID';
    return `FAILED:${r.status}`;
  } catch (e) {
    return `FAILED:${(e as Error).message.slice(0, 60)}`;
  }
}

/** channels.list mine=true: the channel the consent was given for. Exactly one channel, or an error. */
export async function readMyChannel(fetch: FetchLike, accessToken: string): Promise<{ channelId: string; title: string; customUrl: string | null }> {
  const r = await executeLive({ method: 'GET', op: 'youtube.channels.list', url: 'https://www.googleapis.com/youtube/v3/channels', query: { part: 'id,snippet', mine: 'true', maxResults: '5' } }, { fetch, accessToken });
  if (r.kind !== 'RESPONSE') throw new Error(`CHANNEL_READ_FAILED:${r.reason}`.slice(0, 120));
  if (r.status !== 200) throw new Error(`CHANNEL_READ_FAILED:${r.status}:${errCode(r.body)}`);
  const items = ((r.body as { items?: unknown } | null)?.items ?? []) as Array<{ id?: unknown; snippet?: { title?: unknown; customUrl?: unknown } }>;
  if (!Array.isArray(items) || items.length === 0) throw new Error('NO_YOUTUBE_CHANNEL_ON_ACCOUNT');
  if (items.length > 1) throw new Error('MULTIPLE_CHANNELS_RETURNED');
  const it = items[0]!;
  if (typeof it.id !== 'string' || !CHANNEL_ID_RE.test(it.id)) throw new Error('CHANNEL_ID_INVALID');
  const title = typeof it.snippet?.title === 'string' ? it.snippet.title.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 100) : '';
  const customUrl = typeof it.snippet?.customUrl === 'string' ? it.snippet.customUrl.replace(/[^A-Za-z0-9@._-]/g, '').slice(0, 100) : null;
  return { channelId: it.id, title, customUrl };
}

/**
 * Starts the loopback listener on 127.0.0.1 (ephemeral port) and builds the consent URL for it. `code` resolves on the
 * first callback with the right state (or a consent error from Google); callbacks with a wrong origin/state get 400 and
 * are ignored, so a stray or forged request can neither finish nor block the flow. Always call close().
 */
export async function startLoopbackConsent(o: { clientId: string; timeoutMs?: number; rand?: (n: number) => Buffer; scopes?: readonly string[] }): Promise<{ request: AuthRequest; url: string; code: Promise<{ code: string } | { error: string }>; close(): void }> {
  const server = http.createServer();
  await new Promise<void>((res, rej) => {
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => res());
  });
  const port = (server.address() as AddressInfo).port;
  let request: AuthRequest;
  try {
    request = buildAuthRequest({ clientId: o.clientId, port, ...(o.rand ? { rand: o.rand } : {}), ...(o.scopes ? { scopes: o.scopes } : {}) });
  } catch (e) {
    server.close();
    throw e;
  }
  const u = new URL(request.url);
  u.searchParams.set('prompt', 'consent');
  const url = u.toString();
  let timer: NodeJS.Timeout | undefined;
  const code = new Promise<{ code: string } | { error: string }>((resolve) => {
    timer = setTimeout(() => resolve({ error: 'CONSENT_TIMEOUT' }), o.timeoutMs ?? CONSENT_TIMEOUT_MS);
    server.on('request', (req, res) => {
      const done = (status: number, text: string) => {
        res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', connection: 'close' });
        res.end(text);
      };
      if (req.method !== 'GET' || (req.url ?? '').length > 4096) return done(400, 'Bad request.');
      const r = parseLoopbackCallback(req.url ?? '/', request, o.scopes ?? YOUTUBE_CANARY_SCOPES);
      if ('code' in r) {
        done(200, 'WR publisher: consent received. You can close this tab and go back to the admin window.');
        resolve(r);
      } else if (r.error.startsWith('CONSENT_ERROR:') || r.error.startsWith('GRANTED_SCOPES_WRONG')) {
        // a genuine answer from Google (state already checked) that ends the flow: denied consent or unticked scopes
        const states = new URL(req.url ?? '/', request.redirectUri).searchParams.getAll('state');
        if (states.length === 1 && states[0] === request.state) {
          done(200, `WR publisher: consent not completed (${r.error.split(':')[0]}). Go back to the admin window.`);
          resolve(r);
        } else done(400, 'Bad request.');
      } else done(400, 'Bad request.');
    });
  });
  return {
    request,
    url,
    code,
    close() {
      if (timer) clearTimeout(timer);
      server.close();
      server.closeAllConnections?.();
    },
  };
}

// ---------- owner commands (run by publisher-cli as wr-publisher; io injected so the flow is fixture-tested) ----------
export interface SecretVault {
  get(ref: string): string | null;
  set(ref: string, value: string): void;
  delete(ref: string): void;
}
export interface OauthIo {
  out(o: unknown): void;
  /** One line from the owner's trusted window; `secret` makes the launcher read it without echo. */
  ask(name: string, secret: boolean): Promise<string>;
  readLine(): Promise<string>;
  fetch: FetchLike;
  vault: SecretVault;
  nowIso(): string;
  nonce(): string;
  consentTimeoutMs?: number;
}
export const connectionRef = (ws: string, ch: string) => `wr/${ws}/${ch}/youtube/oauth`;
/** A6: the analytics grant is a SEPARATE sealed record (own refresh token, read-only scopes). */
export const analyticsConnectionRef = (ws: string, ch: string) => `wr/${ws}/${ch}/youtube/analytics`;
export interface OauthProfile { kind: 'upload' | 'analytics'; scopes: readonly string[]; ref(ws: string, ch: string): string; cmd: { connect: string; verify: string; disconnect: string } }
export const UPLOAD_PROFILE: OauthProfile = { kind: 'upload', scopes: YOUTUBE_CANARY_SCOPES, ref: connectionRef, cmd: { connect: 'yt-connect', verify: 'yt-verify', disconnect: 'yt-disconnect' } };
export const ANALYTICS_PROFILE: OauthProfile = { kind: 'analytics', scopes: YOUTUBE_ANALYTICS_SCOPES, ref: analyticsConnectionRef, cmd: { connect: 'yt-analytics-connect', verify: 'yt-analytics-verify', disconnect: 'yt-analytics-disconnect' } };
const fail = (io: OauthIo, step: string, reason: string, extra: Record<string, unknown> = {}) => {
  io.out({ ok: false, step, reason: reason.slice(0, 200), ...extra });
  return 1;
};
function loadConnection(io: OauthIo, ws: string, ch: string, p: OauthProfile = UPLOAD_PROFILE): YoutubeConnection | null {
  const raw = io.vault.get(p.ref(ws, ch));
  return raw === null ? null : parseConnection(raw);
}

/**
 * yt-connect: client id/secret typed in the trusted window, consent in the owner's browser (loopback), then the channel
 * the token belongs to is read back and shown; only after the owner types CONNECT <channelId> <nonce> is anything stored.
 * On any failure after the token exchange the refresh token is revoked, so no orphan grant is left behind.
 *
 * A6 `renew` (weekly re-consent in Testing mode): an EXISTING connection is replaced in place by a fresh consent of the
 * SAME channel with the same OAuth client, confirmed with RENEW <channelId> <nonce>. Nothing is revoked (a Google revoke
 * can end the whole grant, including the new token) and no revocation file is written, so stored analytics survive.
 */
export async function ytConnect(io: OauthIo, ws: string, ch: string, p: OauthProfile = UPLOAD_PROFILE, o: { renew?: boolean } = {}): Promise<number> {
  const S = o.renew ? `${p.cmd.connect} --renew` : p.cmd.connect;
  let existing: YoutubeConnection | null;
  try {
    existing = loadConnection(io, ws, ch, p);
  } catch (e) {
    return fail(io, S, (e as Error).message);
  }
  if (existing && !o.renew) return fail(io, S, 'ALREADY_CONNECTED', { ...connectionSummary(existing), fix: `${p.cmd.disconnect} ${ws} ${ch}`, renew: `${p.cmd.connect} ${ws} ${ch} --renew (re-consent in place; keeps stored data)` });
  if (!existing && o.renew) return fail(io, S, 'NOT_CONNECTED', { fix: `${p.cmd.connect} ${ws} ${ch}` });
  // A6: the analytics grant reuses the upload connection's OAuth client (same Google project) and must be for the SAME
  // channel; without an upload connection the owner types the client id/secret as for yt-connect.
  let bound: YoutubeConnection | null = null;
  if (p.kind === 'analytics') {
    try {
      bound = loadConnection(io, ws, ch, UPLOAD_PROFILE);
    } catch (e) {
      return fail(io, S, (e as Error).message);
    }
  }
  if (existing && bound && existing.channelId !== bound.channelId) return fail(io, S, 'CHANNEL_MISMATCH_WITH_UPLOAD_CONNECTION', { bound: bound.channelId, analytics: existing.channelId });
  const clientId = existing ? existing.clientId : bound ? bound.clientId : (await io.ask('GOOGLE_CLIENT_ID', false)).trim();
  if (!CLIENT_ID_RE.test(clientId)) return fail(io, S, 'CLIENT_ID_INVALID', { expected: '<digits>-<id>.apps.googleusercontent.com' });
  const clientSecret = existing ? existing.clientSecret : bound ? bound.clientSecret : (await io.ask('GOOGLE_CLIENT_SECRET', true)).trim();
  if (!CLIENT_SECRET_RE.test(clientSecret)) return fail(io, S, 'CLIENT_SECRET_INVALID');
  let consent;
  try {
    consent = await startLoopbackConsent({ clientId, scopes: p.scopes, ...(io.consentTimeoutMs ? { timeoutMs: io.consentTimeoutMs } : {}) });
  } catch (e) {
    return fail(io, S, `LOOPBACK_FAILED:${(e as Error).message}`);
  }
  let got: { code: string } | { error: string };
  try {
    io.out({ step: 'consent', openUrl: consent.url, minutes: Math.round((io.consentTimeoutMs ?? CONSENT_TIMEOUT_MS) / 60_000), scopes: p.scopes });
    got = await consent.code;
  } finally {
    consent.close();
  }
  if ('error' in got) return fail(io, S, got.error);
  let tokens: TokenSet & { refreshToken: string };
  try {
    tokens = await exchangeCode(io.fetch, { clientId, clientSecret, code: got.code, codeVerifier: consent.request.codeVerifier, redirectUri: consent.request.redirectUri }, p.scopes);
  } catch (e) {
    return fail(io, S, (e as Error).message);
  }
  const abandon = async (reason: string, extra: Record<string, unknown> = {}) => fail(io, S, reason, { ...extra, revoke: existing ? 'SKIPPED (renew: the existing grant stays in use)' : await revokeToken(io.fetch, tokens.refreshToken) });
  let me;
  try {
    me = await readMyChannel(io.fetch, tokens.accessToken);
  } catch (e) {
    return abandon((e as Error).message);
  }
  if (bound && me.channelId !== bound.channelId) return abandon('CHANNEL_MISMATCH', { bound: bound.channelId, tokenChannel: me.channelId });
  if (existing && me.channelId !== existing.channelId) return abandon('CHANNEL_MISMATCH', { bound: existing.channelId, tokenChannel: me.channelId });
  const phrase = `${existing ? 'RENEW' : 'CONNECT'} ${me.channelId} ${io.nonce()}`;
  io.out({ step: 'channel', channelId: me.channelId, channelTitle: me.title, customUrl: me.customUrl, scopes: tokens.scopes, typeExactly: phrase, check: 'the channel id and name must be YOUR test channel; anything else: type anything to cancel' });
  if ((await io.readLine()).trim() !== phrase) return abandon('OWNER_CONFIRMATION_MISMATCH');
  const rec: YoutubeConnection = { v: 1, clientId, clientSecret, refreshToken: tokens.refreshToken, channelId: me.channelId, channelTitle: me.title, scopes: tokens.scopes, connectedAt: io.nowIso() };
  io.vault.set(p.ref(ws, ch), JSON.stringify(rec));
  io.out({ ok: true, step: S, workspaceId: ws, channelId: ch, youtube: connectionSummary(rec), ...(existing ? { previousGrant: 'REPLACED_NOT_REVOKED', previousConnectedAt: existing.connectedAt } : {}), uploads: p.kind === 'analytics' ? 'IMPOSSIBLE (read-only analytics grant)' : 'NOT_AUTHORIZED (CP-E needs its own approval)' });
  return 0;
}

/** yt-verify: read-only. Refreshes an access token and checks the token still belongs to the bound channel. */
export async function ytVerify(io: OauthIo, ws: string, ch: string, p: OauthProfile = UPLOAD_PROFILE): Promise<number> {
  const S = p.cmd.verify;
  let rec: YoutubeConnection | null;
  try {
    rec = loadConnection(io, ws, ch, p);
  } catch (e) {
    return fail(io, S, (e as Error).message);
  }
  if (!rec) return fail(io, S, 'NOT_CONNECTED', { fix: `${p.cmd.connect} ${ws} ${ch}` });
  let t: TokenSet;
  try {
    t = await refreshAccess(io.fetch, rec, p.scopes);
  } catch (e) {
    const m = (e as Error).message;
    return fail(io, S, m, m === 'REFRESH_REVOKED_OR_EXPIRED' ? { fix: `${p.cmd.connect} ${ws} ${ch} --renew (re-consent in place; an app in Testing status gets 7-day refresh tokens)` } : {});
  }
  if (t.refreshToken && t.refreshToken !== rec.refreshToken) {
    rec = { ...rec, refreshToken: t.refreshToken };
    io.vault.set(p.ref(ws, ch), JSON.stringify(rec));
  }
  let me;
  try {
    me = await readMyChannel(io.fetch, t.accessToken);
  } catch (e) {
    return fail(io, S, (e as Error).message);
  }
  if (me.channelId !== rec.channelId) return fail(io, S, 'CHANNEL_MISMATCH', { bound: rec.channelId, tokenChannel: me.channelId });
  const ageDays = Math.floor((Date.parse(io.nowIso()) - Date.parse(rec.connectedAt)) / 86_400_000);
  io.out({ ok: true, step: S, workspaceId: ws, channelId: ch, youtube: { ...connectionSummary(rec), currentTitle: me.title }, accessTokenExpiresIn: t.expiresIn, connectedDaysAgo: ageDays, lifecycle: oauthLifecycle(rec.connectedAt, io.nowIso()) });
  return 0;
}

/**
 * A6 S9: reconnect planning. A Google app in Testing publishing status issues refresh tokens that expire 7 days after the
 * grant (and on revocation or password change, which only a refresh failure reveals). The estimate is never a guarantee:
 * yt-verify's live refresh is the truth; this only says when to reconnect before a planned upload or sync.
 */
export const TESTING_REFRESH_DAYS = 7;
export const RECONNECT_WARN_DAYS = 2;
export function oauthLifecycle(connectedAt: string, nowIso: string, publishingStatus: 'TESTING' | 'IN_PRODUCTION' = 'TESTING'): { publishingStatus: string; estimatedRefreshExpiry: string | null; state: 'OK' | 'RECONNECT_SOON' | 'RECONNECT_REQUIRED' | 'UNKNOWN'; reason: string } {
  const c = Date.parse(connectedAt);
  const now = Date.parse(nowIso);
  if (!Number.isFinite(c) || !Number.isFinite(now)) return { publishingStatus, estimatedRefreshExpiry: null, state: 'UNKNOWN', reason: 'connectedAt or clock unreadable' };
  if (publishingStatus !== 'TESTING') return { publishingStatus, estimatedRefreshExpiry: null, state: 'OK', reason: 'no fixed refresh-token expiry outside Testing status (revocation still possible)' };
  const exp = c + TESTING_REFRESH_DAYS * 86_400_000;
  const iso = new Date(exp).toISOString();
  if (now >= exp) return { publishingStatus, estimatedRefreshExpiry: iso, state: 'RECONNECT_REQUIRED', reason: `Testing-status refresh token expired about ${iso}; disconnect and connect again` };
  if (exp - now <= RECONNECT_WARN_DAYS * 86_400_000) return { publishingStatus, estimatedRefreshExpiry: iso, state: 'RECONNECT_SOON', reason: `Testing-status refresh token expires about ${iso}; reconnect before a planned upload or sync` };
  return { publishingStatus, estimatedRefreshExpiry: iso, state: 'OK', reason: `Testing-status refresh token valid until about ${iso}` };
}

/** yt-disconnect: revokes the grant at Google (best effort, reported) and deletes the sealed record. */
export async function ytDisconnect(io: OauthIo, ws: string, ch: string, p: OauthProfile = UPLOAD_PROFILE): Promise<number> {
  const S = p.cmd.disconnect;
  let rec: YoutubeConnection | null = null;
  let unreadable = false;
  try {
    rec = loadConnection(io, ws, ch, p);
  } catch {
    unreadable = true;
  }
  if (!rec && !unreadable) {
    io.out({ ok: true, step: S, workspaceId: ws, channelId: ch, state: 'NOT_CONNECTED' });
    return 0;
  }
  const revoke = rec ? await revokeToken(io.fetch, rec.refreshToken) : 'SKIPPED_RECORD_UNREADABLE';
  io.vault.delete(p.ref(ws, ch));
  io.out({ ok: true, step: S, workspaceId: ws, channelId: ch, state: 'DISCONNECTED', revoke, ...(rec ? { youtubeChannelId: rec.channelId } : {}) });
  return 0;
}

/** Node's global fetch as a FetchLike (response bodies are async-iterable web streams in Node 24). */
export const nodeFetch: FetchLike = async (url, init) => {
  const r = await fetch(url, init as RequestInit);
  return { status: r.status, headers: r.headers, body: (r.body as unknown as AsyncIterable<Uint8Array> | null) ?? null };
};

