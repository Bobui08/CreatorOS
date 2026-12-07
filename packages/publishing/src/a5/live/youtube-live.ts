import { createHash, randomBytes } from 'node:crypto';
import type { TransportRequest, TransportResult, VerifiedUpload } from '@wr/contracts';

/**
 * WR-01.A5.R1 YouTube live-transport preparation (CR-A5-11, CR-A5-16). NOT WIRED: the A5 live gate (LIVE_PUBLISHING_ENABLED
 * = false, fixture-only pinned transport) refuses every live path, and nothing here is called by the dispatcher. This
 * module is pure planning/validation plus one async executor over an INJECTED fetch, so it is fully fixture-tested with
 * no network, no credential and no OAuth consent.
 *
 * Sources (official docs, read 2026-12-04; see docs/wr-01/a5-r1/YOUTUBE_LIVE_PREP_AND_CANARY_PLAN.md §2):
 *  - videos.insert accepts youtube.upload; channels.list and videos.list accept youtube.readonly (each method page,
 *    "Requires one of the following OAuth scopes"). youtube.upload alone is NOT listed for channels.list/videos.list.
 *  - final resumable PUT succeeds with 201 Created (guides/using_resumable_upload_protocol).
 *  - since 2026-11-16 an omitted paidProductPlacementDetails.hasPaidProductPlacement is "unset", not false.
 *  - installed apps: loopback http://127.0.0.1:<port>, PKCE S256, CSRF protection (state), token endpoint
 *    https://oauth2.googleapis.com/token; desktop apps are public clients (client secret not confidential).
 *  - refresh tokens of an app in "Testing" publishing status expire after 7 days.
 */
export const DOCS_ACCESSED = '2026-12-04';

// ---------- CR-A5-11: least-privilege scopes and installed-app OAuth ----------
export const YOUTUBE_SCOPES = {
  /** videos.insert (resumable upload). */
  upload: 'https://www.googleapis.com/auth/youtube.upload',
  /** channels.list mine=true (identity) and videos.list of our own private video (readback). Read-only. */
  readonly: 'https://www.googleapis.com/auth/youtube.readonly',
  /** A6: YouTube Analytics API reports.query (non-monetary). Read-only; requested ONLY by the separate analytics grant. */
  analytics: 'https://www.googleapis.com/auth/yt-analytics.readonly',
} as const;
/** The exact scope set the canary may request. Broader scopes (youtube, youtube.force-ssl, youtubepartner) are refused. */
export const YOUTUBE_CANARY_SCOPES: readonly string[] = [YOUTUBE_SCOPES.upload, YOUTUBE_SCOPES.readonly];
/** A6: the separate analytics grant (no upload scope: an analytics token can never publish). */
export const YOUTUBE_ANALYTICS_SCOPES: readonly string[] = [YOUTUBE_SCOPES.analytics, YOUTUBE_SCOPES.readonly];
export const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function pkceChallenge(verifier: string): string {
  return b64url(createHash('sha256').update(verifier, 'ascii').digest());
}
export function scopeProblems(scopes: readonly string[], wanted: readonly string[] = YOUTUBE_CANARY_SCOPES): string[] {
  const want = new Set(wanted);
  const out: string[] = [];
  for (const s of scopes) if (!want.has(s)) out.push(`SCOPE_NOT_ALLOWED:${s}`);
  for (const s of want) if (!scopes.includes(s)) out.push(`SCOPE_MISSING:${s}`);
  return out;
}
export interface AuthRequest {
  url: string;
  state: string;
  codeVerifier: string;
  redirectUri: string;
}
/** Builds the consent URL. The verifier/state stay in memory of the publisher process; nothing is persisted or logged. */
export function buildAuthRequest(o: { clientId: string; port: number; rand?: (n: number) => Buffer; scopes?: readonly string[] }): AuthRequest {
  if (!/^[A-Za-z0-9._-]{8,200}$/.test(o.clientId)) throw new Error('CLIENT_ID_INVALID');
  if (!Number.isInteger(o.port) || o.port < 1024 || o.port > 65535) throw new Error('LOOPBACK_PORT_INVALID');
  const rand = o.rand ?? randomBytes;
  const codeVerifier = b64url(rand(48)); // 64 chars, RFC 7636 43..128
  const state = b64url(rand(24));
  const redirectUri = `http://127.0.0.1:${o.port}`;
  const q = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: (o.scopes ?? YOUTUBE_CANARY_SCOPES).join(' '),
    code_challenge: pkceChallenge(codeVerifier),
    code_challenge_method: 'S256',
    state,
    access_type: 'offline',
    include_granted_scopes: 'false',
  });
  return { url: `${GOOGLE_AUTH_ENDPOINT}?${q.toString()}`, state, codeVerifier, redirectUri };
}
/** Validates the loopback callback: exact host/port, state equality (CSRF), no error, one code. */
export function parseLoopbackCallback(rawUrl: string, req: Pick<AuthRequest, 'state' | 'redirectUri'>, wanted: readonly string[] = YOUTUBE_CANARY_SCOPES): { code: string } | { error: string } {
  let u: URL;
  try {
    u = new URL(rawUrl, req.redirectUri);
  } catch {
    return { error: 'CALLBACK_URL_INVALID' };
  }
  if (`${u.protocol}//${u.host}` !== req.redirectUri) return { error: 'CALLBACK_WRONG_ORIGIN' };
  const err = u.searchParams.get('error');
  if (err) return { error: `CONSENT_ERROR:${err.slice(0, 60)}` };
  const states = u.searchParams.getAll('state');
  if (states.length !== 1 || states[0] !== req.state) return { error: 'STATE_MISMATCH' };
  const codes = u.searchParams.getAll('code');
  if (codes.length !== 1 || !codes[0] || codes[0].length > 2048) return { error: 'CODE_INVALID' };
  const scope = u.searchParams.get('scope');
  if (scope !== null) {
    const p = scopeProblems(scope.split(' ').filter(Boolean), wanted);
    if (p.length) return { error: `GRANTED_SCOPES_WRONG:${p.join(',')}`.slice(0, 200) };
  }
  return { code: codes[0] };
}
/** Form body for the token exchange (sent only to GOOGLE_TOKEN_ENDPOINT by the executor). */
/**
 * Google's installed-app flow documents a `client_secret` for Desktop clients even though such a client cannot keep it
 * confidential (it ships with the app). It is optional here and, when used, comes from the sealed store like a token.
 */
export function tokenExchangeBody(o: { clientId: string; code: string; codeVerifier: string; redirectUri: string; clientSecret?: string }): string {
  return new URLSearchParams({ client_id: o.clientId, ...(o.clientSecret ? { client_secret: o.clientSecret } : {}), code: o.code, code_verifier: o.codeVerifier, grant_type: 'authorization_code', redirect_uri: o.redirectUri }).toString();
}
export function refreshBody(o: { clientId: string; refreshToken: string; clientSecret?: string }): string {
  return new URLSearchParams({ client_id: o.clientId, ...(o.clientSecret ? { client_secret: o.clientSecret } : {}), refresh_token: o.refreshToken, grant_type: 'refresh_token' }).toString();
}

// ---------- CR-A5-16: strict HTTPS allowlist, no redirects, timeouts, bounded parsing, no token forwarding ----------
const ALLOW: ReadonlyArray<{ host: string; paths: RegExp }> = [
  { host: 'www.googleapis.com', paths: /^\/(?:youtube\/v3\/(?:channels|videos|playlistItems)|upload\/youtube\/v3\/videos)$/ },
  { host: 'youtube.googleapis.com', paths: /^\/(?:youtube\/v3\/(?:channels|videos|playlistItems)|upload\/youtube\/v3\/videos)$/ },
  // /revoke: CP-D disconnect (token revocation); no bearer is ever sent to it
  { host: 'oauth2.googleapis.com', paths: /^\/(?:token|revoke)$/ },
  // A6: YouTube Analytics API v2 reports.query only (GET, read-only)
  { host: 'youtubeanalytics.googleapis.com', paths: /^\/v2\/reports$/ },
];
export function urlProblems(raw: string): string[] {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return ['URL_INVALID'];
  }
  const out: string[] = [];
  if (u.protocol !== 'https:') out.push('NOT_HTTPS');
  if (u.username || u.password) out.push('USERINFO_NOT_ALLOWED');
  if (u.port !== '' && u.port !== '443') out.push('PORT_NOT_ALLOWED');
  if (u.hash) out.push('FRAGMENT_NOT_ALLOWED');
  const rule = ALLOW.find((a) => a.host === u.hostname);
  if (!rule) out.push('HOST_NOT_ALLOWED');
  else if (!rule.paths.test(u.pathname)) out.push('PATH_NOT_ALLOWED');
  return out;
}
/** One overall deadline per request (fetch has no separate connect timeout); reads 60 s, the upload PUT 30 min. */
export const LIVE_LIMITS = { readTimeoutMs: 60_000, uploadTimeoutMs: 30 * 60_000, maxResponseBytes: 1 << 20 } as const;

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string | AsyncIterable<Uint8Array> | Uint8Array; redirect: 'manual'; signal: AbortSignal; duplex?: 'half' }) => Promise<{
  status: number;
  headers: { get(name: string): string | null; forEach(cb: (v: string, k: string) => void): void };
  body: AsyncIterable<Uint8Array> | null;
}>;

/** Reads at most `max` bytes; more is an error (the response is then treated as a failed/ambiguous call). */
async function boundedText(body: AsyncIterable<Uint8Array> | null, max: number): Promise<string> {
  if (!body) return '';
  const parts: Uint8Array[] = [];
  let n = 0;
  for await (const c of body) {
    n += c.byteLength;
    if (n > max) throw new Error('RESPONSE_TOO_LARGE');
    parts.push(c);
  }
  return Buffer.concat(parts).toString('utf8');
}
async function* streamUpload(u: VerifiedUpload): AsyncIterable<Uint8Array> {
  for (const c of u.chunks()) yield c;
}
const isWrite = (r: TransportRequest) => r.method !== 'GET';

/**
 * Executes ONE request against the allowlist with an injected fetch. Pre-send refusals are NOT_SENT; once a write may
 * have reached the server, every failure (timeout, reset, redirect, oversize, unparseable body, hash mismatch) is
 * AMBIGUOUS. Reads are idempotent and may be NOT_SENT/RETRYABLE upstream. The bearer token is attached only after the
 * URL passed the allowlist and is never copied into results, errors or logs.
 */
export async function executeLive(req: TransportRequest, o: { fetch: FetchLike; accessToken: string; upload?: VerifiedUpload; timeoutMs?: number }): Promise<TransportResult> {
  let url: string;
  try {
    // merge the query into any query the URL already carries (a resumable session URI has its own upload_id)
    const u = new URL(req.url);
    for (const [k, v] of Object.entries(req.query ?? {})) u.searchParams.set(k, String(v));
    url = u.toString();
  } catch {
    return { kind: 'NOT_SENT', reason: 'URL_REFUSED:URL_INVALID' };
  }
  const bad = urlProblems(url);
  if (bad.length) return { kind: 'NOT_SENT', reason: `URL_REFUSED:${bad.join(',')}` };
  if (req.file && (!o.upload || o.upload.sha256 !== req.file.sha256 || o.upload.bytes !== req.file.bytes)) return { kind: 'NOT_SENT', reason: 'UPLOAD_HANDLE_MISSING_OR_MISMATCHED' };
  if (!/^[\x21-\x7e]{10,4096}$/.test(o.accessToken)) return { kind: 'NOT_SENT', reason: 'ACCESS_TOKEN_MALFORMED' };
  const headers: Record<string, string> = { authorization: `Bearer ${o.accessToken}`, accept: 'application/json' };
  let body: string | AsyncIterable<Uint8Array> | undefined;
  if (req.file && o.upload) {
    headers['content-type'] = 'video/*';
    headers['content-length'] = String(req.file.bytes);
    body = streamUpload(o.upload);
  } else if (req.body !== undefined) {
    headers['content-type'] = 'application/json; charset=UTF-8';
    body = JSON.stringify(req.body);
    if (req.op === 'youtube.videos.insert') headers['x-upload-content-type'] = 'video/*';
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? (req.file ? LIVE_LIMITS.uploadTimeoutMs : LIVE_LIMITS.readTimeoutMs));
  const fail = (reason: string): TransportResult => (isWrite(req) ? { kind: 'AMBIGUOUS', reason } : { kind: 'NOT_SENT', reason: `READ_FAILED:${reason}` });
  try {
    let res;
    try {
      res = await o.fetch(url, { method: req.method, headers, ...(body !== undefined ? { body } : {}), redirect: 'manual', signal: ctl.signal, ...(req.file ? { duplex: 'half' as const } : {}) });
    } catch (e) {
      return fail(`FETCH_ERROR:${(e as Error).name}`);
    }
    // The hash is only meaningful when the server says it took the whole body (2xx). A 4xx/5xx may stop reading early;
    // that response is classified on its own status, not reported as a byte mismatch.
    if (req.file && o.upload && res.status >= 200 && res.status < 300) {
      const got = o.upload.result();
      if (got.sha256 !== req.file.sha256 || got.bytes !== req.file.bytes) return { kind: 'AMBIGUOUS', reason: 'POST_SEND_HASH_MISMATCH' };
    }
    // 308 without Location is the resumable protocol's "Resume Incomplete" (status query), not a redirect.
    const resumeIncomplete = res.status === 308 && !res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && !resumeIncomplete) return fail(`REDIRECT_REFUSED_${res.status}`);
    let text: string;
    try {
      text = await boundedText(res.body, LIVE_LIMITS.maxResponseBytes);
    } catch (e) {
      return fail((e as Error).message === 'RESPONSE_TOO_LARGE' ? 'RESPONSE_TOO_LARGE' : 'RESPONSE_READ_FAILED');
    }
    let parsed: unknown = null;
    if (text.length) {
      try {
        parsed = JSON.parse(text);
      } catch {
        return fail('RESPONSE_NOT_JSON');
      }
    }
    const h: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      const kk = k.toLowerCase();
      if (kk === 'location' || kk === 'retry-after' || kk === 'range' || kk === 'content-type') h[kk] = v;
    });
    if (h['location'] && urlProblems(h['location']).length) h['location'] = 'REFUSED_UNTRUSTED_LOCATION';
    return { kind: 'RESPONSE', status: res.status, headers: h, body: parsed };
  } finally {
    clearTimeout(timer);
  }
}

// ---------- CR-A5-16: preconditions before the live transport may ever be enabled ----------
export interface LivePreconditionInput {
  insertBody: unknown;
  grantedScopes: readonly string[];
  /** Owner attestations, each with the doc/policy URL the owner reviewed and the date. */
  attestations: { youtubeTermsAndPolicies: boolean; channelMonetizationAndSyntheticPolicy: boolean; auditOrUnverifiedPrivateUnderstood: boolean };
}
export function livePreconditionProblems(x: LivePreconditionInput): string[] {
  const out: string[] = [...scopeProblems(x.grantedScopes)];
  const b = (x.insertBody ?? {}) as Record<string, Record<string, unknown> | undefined>;
  const st = b['status'] ?? {};
  if (st['privacyStatus'] !== 'private') out.push('PRIVACY_NOT_PRIVATE');
  if (typeof st['selfDeclaredMadeForKids'] !== 'boolean') out.push('MADE_FOR_KIDS_NOT_EXPLICIT');
  if (typeof st['containsSyntheticMedia'] !== 'boolean') out.push('SYNTHETIC_MEDIA_NOT_EXPLICIT');
  const pp = b['paidProductPlacementDetails'] ?? {};
  if (pp['hasPaidProductPlacement'] !== false) out.push('PAID_PLACEMENT_NOT_EXPLICIT_FALSE');
  if (!x.attestations.youtubeTermsAndPolicies) out.push('OWNER_ATTESTATION_MISSING:terms');
  if (!x.attestations.channelMonetizationAndSyntheticPolicy) out.push('OWNER_ATTESTATION_MISSING:synthetic-policy');
  if (!x.attestations.auditOrUnverifiedPrivateUnderstood) out.push('OWNER_ATTESTATION_MISSING:api-audit');
  return out;
}
