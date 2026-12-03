import https from 'node:https';
import type http from 'node:http';
import dns from 'node:dns';
import net from 'node:net';
import { AppError } from '@wr/contracts';

/**
 * SSRF-safe public read for the few approved, terms-compatible JSON APIs (A2 S1). Restricted adapter, never a
 * capability delegated to model/source text:
 *  - https only, exact host allowlist + per-host path allowlist, no userinfo, default port only;
 *  - DNS answers checked in the socket `lookup` hook (the address actually connected to), so DNS rebinding to a
 *    private/loopback/link-local/metadata IPv4/IPv6 address is refused;
 *  - redirects are never followed (3xx = error), no cookies/Authorization forwarded; the only credential ever sent is
 *    an owner API key in the route's own `credentialHeader` (YouTube Data API: `x-goog-api-key`, never in the URL);
 *  - bounded connect/total time and response size; JSON content only; bounded retries (fetchJsonWithRetry).
 */
export interface Route { host: string; path: RegExp; purpose: string; credentialHeader?: 'x-goog-api-key' }
export const PUBLIC_READ_ROUTES: readonly Route[] = [
  { host: 'api.github.com', path: /^\/repos\/[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}(\/releases\/latest)?$/, purpose: 'GitHub public repo metadata / latest release (unauthenticated, 60 req/h)' },
  { host: 'hn.algolia.com', path: /^\/api\/v1\/(search|search_by_date)$/, purpose: 'Hacker News search (Algolia HN API)' },
  { host: 'hacker-news.firebaseio.com', path: /^\/v0\/item\/\d{1,10}\.json$/, purpose: 'Hacker News official item API' },
  // A2.R1: read-only list calls only (1 quota unit each). search.list (separate 100/day bucket) is deliberately NOT allowlisted.
  { host: 'www.googleapis.com', path: /^\/youtube\/v3\/(channels|playlistItems|videos)$/, purpose: 'YouTube Data API v3 read-only list calls (owner API key)', credentialHeader: 'x-goog-api-key' },
];

function v4ToInt(ip: string): number {
  return ip.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
}
const V4_BLOCK: [string, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], // wr-lint-allow: no-public-listener (CIDR blocklist, not a bind address)
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4], // wr-lint-allow: no-public-listener
];
/** Expand an IPv6 literal (with optional trailing dotted IPv4) to 8 hextets; null if malformed. */
export function expandV6(s: string): number[] | null {
  let str = s;
  const m4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(str);
  if (m4) {
    if (net.isIP(m4[1]!) !== 4) return null;
    const x = v4ToInt(m4[1]!);
    str = `${str.slice(0, -m4[1]!.length)}${((x >>> 16) & 0xffff).toString(16)}:${(x & 0xffff).toString(16)}`;
  }
  const parts = str.split('::');
  if (parts.length > 2) return null;
  const head = parts[0] ? parts[0].split(':') : [];
  const tail = parts.length === 2 && parts[1] ? parts[1].split(':') : [];
  const fill = 8 - head.length - tail.length;
  if (parts.length === 1 ? fill !== 0 : fill < 1) return null;
  const hex = [...head, ...Array<string>(parts.length === 2 ? fill : 0).fill('0'), ...tail];
  if (hex.length !== 8 || hex.some((h) => !/^[0-9a-f]{1,4}$/.test(h))) return null;
  return hex.map((h) => parseInt(h, 16));
}
/** True for any address a public-read request must never reach (private, loopback, link-local, metadata, reserved). */
export function isBlockedIp(ip: string): boolean {
  const fam = net.isIP(ip);
  if (fam === 4) {
    const x = v4ToInt(ip);
    return V4_BLOCK.some(([base, bits]) => (x >>> (32 - bits)) === (v4ToInt(base) >>> (32 - bits)));
  }
  if (fam === 6) {
    const g = expandV6(ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0]!);
    if (!g) return true; // unparseable -> refuse
    const v4 = (hi: number, lo: number) => `${hi >>> 8}.${hi & 0xff}.${lo >>> 8}.${lo & 0xff}`;
    const zero = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);
    if (zero(0, 6)) return true; // ::, ::1 and deprecated IPv4-compatible ::a.b.c.d
    if (zero(0, 5) && g[5] === 0xffff) return isBlockedIp(v4(g[6]!, g[7]!)); // ::ffff:0:0/96 IPv4-mapped (dotted or hex)
    if (zero(0, 4) && g[4] === 0xffff && g[5] === 0) return true; // ::ffff:0:0:0/96 SIIT translated
    if (g[0] === 0x64 && g[1] === 0xff9b && zero(2, 6)) return isBlockedIp(v4(g[6]!, g[7]!)); // 64:ff9b::/96 NAT64 well-known
    if (g[0] === 0x64 && g[1] === 0xff9b && g[2] === 1) return true; // 64:ff9b:1::/48 local-use NAT64
    if (g[0] === 0x2002) return true; // 2002::/16 6to4 (embeds an IPv4 relay target): refuse
    if (g[0] === 0x2001 && g[1] === 0) return true; // 2001::/32 Teredo: refuse
    if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
    if (g[0] === 0x100 && zero(1, 4)) return true; // 100::/64 discard
    const first = g[0]!;
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((first & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (deprecated)
    if ((first & 0xff00) === 0xff00) return true; // multicast
    return false;
  }
  return true; // not an IP literal -> refuse
}

/** Validate a URL against the allowlist without any network I/O. Throws SOURCE_BLOCKED / NETWORK_BLOCKED. */
export function checkPublicReadUrl(raw: string): { url: URL; route: Route } {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new AppError('NETWORK_BLOCKED', 'not an absolute URL');
  }
  if (u.protocol !== 'https:') throw new AppError('NETWORK_BLOCKED', `scheme ${u.protocol} not allowed (https only)`);
  if (u.username || u.password) throw new AppError('NETWORK_BLOCKED', 'credentials in URL not allowed');
  if (u.port && u.port !== '443') throw new AppError('NETWORK_BLOCKED', 'non-default port not allowed');
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, ''))) throw new AppError('NETWORK_BLOCKED', 'IP-literal hosts are not allowed');
  const route = PUBLIC_READ_ROUTES.find((r) => r.host === u.hostname.toLowerCase() && r.path.test(u.pathname));
  if (!route) throw new AppError('SOURCE_BLOCKED', `host/path not on the public-read allowlist: ${u.hostname}${u.pathname.slice(0, 80)}`);
  return { url: u, route };
}

export interface FetchLimits { timeoutMs: number; maxBytes: number }
export const DEFAULT_FETCH_LIMITS: FetchLimits = { timeoutMs: 10_000, maxBytes: 1_000_000 };
export interface FetchResult { status: number; json: unknown; bytes: number; url: string; rateLimitRemaining: string | null; rateLimitReset: string | null }
/** `extraHeaders` may only carry a route's credential header (see ALLOWED_EXTRA_HEADERS); anything else is refused. */
export type Transport = (url: URL, limits: FetchLimits, extraHeaders?: Readonly<Record<string, string>>) => Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }>;
export const ALLOWED_EXTRA_HEADERS: ReadonlySet<string> = new Set(['x-goog-api-key']);

type LookupCb = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;
export type DnsResolveAll = (hostname: string, options: dns.LookupAllOptions, cb: (err: NodeJS.ErrnoException | null, addrs: dns.LookupAddress[]) => void) => void;
/**
 * Socket lookup hook factory: resolve, then refuse if ANY answer is a blocked address (prevents mixed-answer
 * rebinding) or if there is no answer at all. It runs for every connection, so an answer that changes between
 * lookups (rebinding) is re-checked on the address actually connected to. `resolve` is injectable for tests only.
 */
export function makeGuardedLookup(resolve: DnsResolveAll) {
  return function guarded(hostname: string, options: dns.LookupOptions, cb: LookupCb): void {
    resolve(hostname, { ...options, all: true }, (err, addrs) => {
      if (err) return cb(err, '', 0);
      const list = Array.isArray(addrs) ? addrs : [];
      const bad = list.find((a) => isBlockedIp(a.address));
      if (bad || list.length === 0) return cb(Object.assign(new Error(`blocked or empty DNS answer for ${hostname}`), { code: 'EBLOCKEDADDR' }), '', 0);
      if (options.all) return cb(null, list);
      cb(null, list[0]!.address, list[0]!.family);
    });
  };
}
export const guardedLookup = makeGuardedLookup(dns.lookup as unknown as DnsResolveAll);

export type HttpsRequestFn = (options: https.RequestOptions, cb: (res: http.IncomingMessage) => void) => http.ClientRequest;
/**
 * The real HTTPS transport. `request` is injectable for tests only (CR-A2-03): the options it receives prove the
 * guarded DNS hook and a fresh, non-keep-alive socket (`agent: false`) are what the socket actually uses.
 */
export function makeHttpsTransport(request: HttpsRequestFn = https.request): Transport {
  return (url, limits, extraHeaders = {}) =>
    new Promise((resolve, reject) => {
      if (url.protocol !== 'https:' || (url.port && url.port !== '443')) return reject(new AppError('NETWORK_BLOCKED', 'transport: https on the default port only'));
      for (const k of Object.keys(extraHeaders)) if (!ALLOWED_EXTRA_HEADERS.has(k)) return reject(new AppError('NETWORK_BLOCKED', `transport: header ${k.slice(0, 40)} not allowed`));
      const req = request(
        { protocol: 'https:', hostname: url.hostname, port: 443, path: `${url.pathname}${url.search}`, method: 'GET', lookup: guardedLookup as never, agent: false, timeout: limits.timeoutMs,
          headers: { ...extraHeaders, accept: 'application/json', 'user-agent': 'wr-studio-research/0.2 (read-only)' } },
        (res) => {
          const chunks: Buffer[] = [];
          let n = 0;
          res.on('data', (c: Buffer) => {
            n += c.length;
            if (n > limits.maxBytes) {
              req.destroy(new AppError('NETWORK_BLOCKED', `response larger than ${limits.maxBytes} bytes`));
              return;
            }
            chunks.push(c);
          });
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
          res.on('error', reject);
        },
      );
      const total = setTimeout(() => req.destroy(new AppError('NETWORK_BLOCKED', 'request deadline exceeded')), limits.timeoutMs);
      req.on('close', () => clearTimeout(total));
      req.on('timeout', () => req.destroy(new AppError('NETWORK_BLOCKED', 'socket timeout')));
      req.on('error', reject);
      req.end();
    });
}
export const httpsTransport: Transport = makeHttpsTransport();

/** One approved public read. Never follows redirects; 429/403-rate-limit -> RATE_LIMITED; non-JSON -> error. */
export async function safeFetchJson(raw: string, opts: { transport?: Transport; limits?: Partial<FetchLimits>; apiKey?: string } = {}): Promise<FetchResult> {
  const { url, route } = checkPublicReadUrl(raw);
  if (url.searchParams.has('key')) throw new AppError('NETWORK_BLOCKED', 'API keys are never sent in the URL (credential header only)');
  if (opts.apiKey !== undefined && !route.credentialHeader) throw new AppError('NETWORK_BLOCKED', `no credential may be sent to ${url.hostname}`);
  const limits = { ...DEFAULT_FETCH_LIMITS, ...opts.limits };
  const extra = opts.apiKey !== undefined && route.credentialHeader ? { [route.credentialHeader]: opts.apiKey } : undefined;
  const res = await (opts.transport ?? httpsTransport)(url, limits, extra);
  const h = (k: string) => {
    const v = res.headers[k];
    return Array.isArray(v) ? v[0] ?? null : v ?? null;
  };
  if (res.body.length > limits.maxBytes) throw new AppError('NETWORK_BLOCKED', `response larger than ${limits.maxBytes} bytes`);
  if (res.status >= 300 && res.status < 400) throw new AppError('NETWORK_BLOCKED', `redirect (${res.status}) refused; redirects are never followed`);
  if (res.status === 429 || (res.status === 403 && h('x-ratelimit-remaining') === '0')) throw new AppError('RATE_LIMITED', `rate limited by ${url.hostname}`, { details: [`reset=${h('x-ratelimit-reset') ?? 'unknown'}`] });
  if (res.status === 403) {
    const reason = googleErrorReason(res.body);
    if (reason && QUOTA_REASONS.has(reason)) throw new AppError('RATE_LIMITED', `quota/rate limit reached at ${url.hostname} (${reason})`, { details: [`reason=${reason}`] });
  }
  if (res.status !== 200) throw new AppError('SOURCE_UNAVAILABLE', `${url.hostname} returned ${res.status}`, { retryable: res.status >= 500 });
  const ct = h('content-type') ?? '';
  if (!/^application\/json\b/i.test(ct)) throw new AppError('VALIDATION_FAILED', 'response is not application/json');
  let json: unknown;
  try {
    json = JSON.parse(res.body.toString('utf8'));
  } catch {
    throw new AppError('VALIDATION_FAILED', 'response is not valid JSON');
  }
  return { status: res.status, json, bytes: res.body.length, url: url.toString(), rateLimitRemaining: h('x-ratelimit-remaining'), rateLimitReset: h('x-ratelimit-reset') };
}

const QUOTA_REASONS = new Set(['quotaExceeded', 'rateLimitExceeded', 'userRateLimitExceeded', 'dailyLimitExceeded']);
/** Google API error reason (e.g. quotaExceeded) from a JSON error body; only a short identifier, never free text. */
function googleErrorReason(body: Buffer): string | null {
  try {
    const j = JSON.parse(body.toString('utf8')) as { error?: { errors?: { reason?: unknown }[] } };
    const r = j.error?.errors?.[0]?.reason;
    return typeof r === 'string' && /^[A-Za-z]{1,40}$/.test(r) ? r : null;
  } catch {
    return null;
  }
}

export const MAX_FETCH_ATTEMPTS = 3;
const TRANSIENT_NET = new Set(['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN']);
/**
 * safeFetchJson with bounded retries (<= MAX_FETCH_ATTEMPTS). Retries only transient failures (5xx, connection reset,
 * DNS timeout). Never retries NETWORK_BLOCKED/SOURCE_BLOCKED (policy) or RATE_LIMITED (stop and report the reset).
 */
export async function fetchJsonWithRetry(
  raw: string,
  opts: { transport?: Transport; limits?: Partial<FetchLimits>; apiKey?: string; attempts?: number; backoffMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<FetchResult & { attempts: number }> {
  const max = Math.min(Math.max(1, opts.attempts ?? 2), MAX_FETCH_ATTEMPTS);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 1; ; i++) {
    try {
      return { ...(await safeFetchJson(raw, opts)), attempts: i };
    } catch (e) {
      const code = (e as { code?: unknown }).code;
      const retryable = e instanceof AppError ? e.code === 'SOURCE_UNAVAILABLE' && e.retryable : typeof code === 'string' && TRANSIENT_NET.has(code);
      if (!retryable || i >= max) throw e;
      await sleep(Math.min(opts.backoffMs ?? 500 * i, 5_000));
    }
  }
}
