import fs from 'node:fs';
import path from 'node:path';
import { AppError, canonicalJson, sha256Hex } from '@wr/contracts';
import { csvCell } from './csv.ts';
import { fetchJsonWithRetry, type FetchLimits, type Transport } from './fetch.ts';
import { inertText } from './text.ts';

/**
 * A2.R1 YouTube Data API v3 read-only adapter. DISABLED BY DEFAULT: it refuses (BLOCKED, zero requests) unless public
 * read is enabled AND an owner API key is present in the environment AND the owner passed an explicit flag.
 *  - endpoints: channels.list, playlistItems.list (uploads playlist), videos.list only; never search.list (not allowlisted);
 *  - the key comes only from `WR_YOUTUBE_API_KEY`, is sent only in the `x-goog-api-key` header through the guarded
 *    transport, and is never stored, logged, cached, put in URLs, errors or receipts (messages are redacted);
 *  - caps: <= 5 channels, <= 100 video rows, concurrency <= 2, per-run quota estimate + hard cap (1 unit per request,
 *    retries included), request cache with TTL (keyed by the key-less request URL);
 *  - output: CSV in the existing `wr.youtube-channels/1` / `wr.youtube-videos/1` schemas, so data enters through the
 *    normal staged preview -> owner commit flow. observed_at = when the response was fetched (a cache hit keeps the
 *    original fetch time). No Shorts/view-history/demographics are invented: format = explicit owner input, else
 *    `long` only when duration > 180 s (a Short is at most 180 s), else `unknown`.
 */
export const YT_API_KEY_ENV = 'WR_YOUTUBE_API_KEY';
export const YT_CAPS = { maxChannels: 5, maxVideos: 100, maxConcurrency: 2, maxIdsPerCall: 50, quotaHardCap: 30, maxCacheTtlMs: 24 * 3_600_000 } as const;
/** Quota units per call (official quota calculator, read 2026-12-03); default project quota 10 000 units/day. */
export const YT_UNIT_COST = { channels: 1, playlistItems: 1, videos: 1 } as const;
export const YT_DEFAULT_DAILY_QUOTA = 10_000;
const API = 'https://www.googleapis.com/youtube/v3';
const SHORTS_MAX_S = 180;
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const COMP_ID = /^[A-Za-z0-9_-]{3,40}$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;
const KEY_RE = /^[A-Za-z0-9_-]{30,60}$/;

export interface YtChannelInput { channelId: string; competitorId?: string; relevance: number; relevanceReason: string }
export interface YtFormatOverride { format: 'short' | 'long'; evidence: string }
export interface YtCacheEntry { fetchedAt: string; json: unknown }
export interface YtCache { get(key: string): YtCacheEntry | null; set(key: string, e: YtCacheEntry): void }
export interface YtRunOptions {
  publicReadEnabled: boolean;
  ownerConfirmed: boolean;
  env: Readonly<Record<string, string | undefined>>;
  channels: YtChannelInput[];
  maxVideosPerChannel?: number;
  formatOverrides?: Record<string, YtFormatOverride>;
  quotaCap?: number;
  concurrency?: number;
  transport?: Transport;
  limits?: Partial<FetchLimits>;
  cache?: YtCache;
  cacheTtlMs?: number;
  now: () => string;
  sleep?: (ms: number) => Promise<void>;
}
export interface YtRequestLog { endpoint: 'channels' | 'playlistItems' | 'videos'; query: string; cache: 'HIT' | 'MISS'; fetchedAt: string; attempts: number }
export interface YtReceipt {
  source: 'youtube-data-api-v3'; credential: string; startedAt: string; quotaEstimate: number; quotaCap: number; quotaUsed: number; cacheHits: number;
  channelsRequested: number; channelsReturned: number; missingChannels: string[]; videoRows: number; truncated: boolean; skipped: string[];
  requests: YtRequestLog[]; formatPolicy: string; retention: string;
}
export type YtRunResult = { status: 'BLOCKED'; reasons: string[] } | { status: 'OK'; channelsCsv: string; videosCsv: string; receipt: YtReceipt };

/** In-memory request cache (per process). */
export function memoryYtCache(): YtCache {
  const m = new Map<string, YtCacheEntry>();
  return { get: (k) => m.get(k) ?? null, set: (k, e) => void m.set(k, e) };
}
/** File request cache: one JSON file per request under `dir` (e.g. <dataDir>/research-cache/youtube). Never holds the key. */
export function fileYtCache(dir: string): YtCache {
  const f = (k: string) => path.join(dir, `${k}.json`);
  return {
    get(k) {
      if (!/^[0-9a-f]{64}$/.test(k)) return null;
      try {
        const e = JSON.parse(fs.readFileSync(f(k), 'utf8')) as YtCacheEntry;
        return typeof e.fetchedAt === 'string' ? e : null;
      } catch {
        return null;
      }
    },
    set(k, e) {
      if (!/^[0-9a-f]{64}$/.test(k)) return;
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${f(k)}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(e));
      fs.renameSync(tmp, f(k));
    },
  };
}

/** Replace every occurrence of the key (and any `key=` query value) in a message. */
export function redactKey(msg: string, key: string | undefined): string {
  let s = msg;
  if (key) s = s.split(key).join('[REDACTED]');
  return s.replace(/([?&]key=)[^&\s]+/gi, '$1[REDACTED]').replace(/AIza[A-Za-z0-9_-]{20,}/g, '[REDACTED]');
}

/** ISO-8601 duration (PT#H#M#S, P#DT…) -> seconds; null when absent, unparseable or zero (live/upcoming). */
export function isoDurationSeconds(d: unknown): number | null {
  if (typeof d !== 'string') return null;
  const m = /^P(?:(\d{1,4})D)?(?:T(?:(\d{1,4})H)?(?:(\d{1,4})M)?(?:(\d{1,6})S)?)?$/.exec(d);
  if (!m || d === 'P' || d.endsWith('T')) return null;
  const s = Number(m[1] ?? 0) * 86_400 + Number(m[2] ?? 0) * 3_600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
  return s > 0 ? s : null;
}

/** Upper bound of billable requests for a run (used for the up-front hard cap check). */
export function estimateQuota(channels: number, perChannel: number): number {
  const total = Math.min(channels * perChannel, YT_CAPS.maxVideos);
  return Math.ceil(channels / YT_CAPS.maxIdsPerCall) * YT_UNIT_COST.channels + channels * Math.ceil(perChannel / 50) * YT_UNIT_COST.playlistItems + Math.ceil(total / YT_CAPS.maxIdsPerCall) * YT_UNIT_COST.videos;
}

function validate(o: YtRunOptions) {
  if (o.channels.length < 1 || o.channels.length > YT_CAPS.maxChannels) throw new AppError('VALIDATION_FAILED', `1..${YT_CAPS.maxChannels} channels per run`);
  const seen = new Set<string>();
  for (const c of o.channels) {
    if (!CHANNEL_ID.test(c.channelId)) throw new AppError('VALIDATION_FAILED', 'channelId must be a UC… channel id (handles/search are not resolved)');
    if (seen.has(c.channelId)) throw new AppError('VALIDATION_FAILED', 'duplicate channelId');
    seen.add(c.channelId);
    if (c.competitorId !== undefined && !COMP_ID.test(c.competitorId)) throw new AppError('VALIDATION_FAILED', 'competitorId must match [A-Za-z0-9_-]{3,40}');
    if (!Number.isInteger(c.relevance) || c.relevance < 1 || c.relevance > 5) throw new AppError('VALIDATION_FAILED', 'relevance (owner judgment) must be 1..5');
    if (!c.relevanceReason || c.relevanceReason.length > 300) throw new AppError('VALIDATION_FAILED', 'relevanceReason (owner) is required, <= 300 chars');
  }
  for (const [vid, f] of Object.entries(o.formatOverrides ?? {})) {
    if (!VIDEO_ID.test(vid) || (f.format !== 'short' && f.format !== 'long') || !f.evidence || f.evidence.length > 200) throw new AppError('VALIDATION_FAILED', `bad format override for ${inertText(vid, 20)}`);
  }
}

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

/** Run one capped, read-only collection. Returns BLOCKED (zero requests) unless every gate is open. */
export async function runYouTubeApi(o: YtRunOptions): Promise<YtRunResult> {
  validate(o);
  const key = o.env[YT_API_KEY_ENV];
  const reasons: string[] = [];
  if (!o.publicReadEnabled) reasons.push('PUBLIC_READ_OFF: the owner has not enabled public read');
  if (!o.ownerConfirmed) reasons.push('OWNER_FLAG_MISSING: explicit owner flag (--owner-confirm) not passed');
  if (!key) reasons.push(`API_KEY_MISSING: ${YT_API_KEY_ENV} is not set`);
  else if (!KEY_RE.test(key)) reasons.push(`API_KEY_MALFORMED: ${YT_API_KEY_ENV} does not look like an API key`);
  const perChannel = Math.min(Math.max(1, Math.floor(o.maxVideosPerChannel ?? 20)), YT_CAPS.maxVideos);
  const cap = Math.min(o.quotaCap ?? YT_CAPS.quotaHardCap, YT_CAPS.quotaHardCap);
  const estimate = estimateQuota(o.channels.length, perChannel);
  if (estimate > cap) reasons.push(`QUOTA_ESTIMATE_OVER_CAP: estimate ${estimate} units > cap ${cap}`);
  if (reasons.length) return { status: 'BLOCKED', reasons };

  const ttl = Math.min(Math.max(0, o.cacheTtlMs ?? 6 * 3_600_000), YT_CAPS.maxCacheTtlMs);
  const startedAt = o.now();
  let used = 0;
  const requests: YtRequestLog[] = [];
  const base = o.transport;
  // Every transport call is one billable request (invalid requests and retries cost a unit too): enforce the cap here.
  const counted: Transport = async (url, limits, extra) => {
    if (used + 1 > cap) throw new AppError('RATE_LIMITED', `per-run quota cap of ${cap} units reached`);
    used++;
    if (!base) throw new AppError('NETWORK_BLOCKED', 'no transport configured');
    return base(url, limits, extra);
  };
  const get = async (endpoint: YtRequestLog['endpoint'], params: [string, string][]): Promise<{ json: J; fetchedAt: string }> => {
    const q = new URLSearchParams(params).toString();
    const url = `${API}/${endpoint}?${q}`;
    const ck = sha256Hex(canonicalJson({ v: 1, url }));
    const now = o.now();
    const hit = o.cache?.get(ck);
    const age = hit ? Date.parse(now) - Date.parse(hit.fetchedAt) : NaN;
    if (hit && age >= 0 && age <= ttl) {
      requests.push({ endpoint, query: q, cache: 'HIT', fetchedAt: hit.fetchedAt, attempts: 0 });
      return { json: obj(hit.json), fetchedAt: hit.fetchedAt };
    }
    try {
      const r = await fetchJsonWithRetry(url, { transport: counted, limits: o.limits, apiKey: key, attempts: 2, sleep: o.sleep });
      const fetchedAt = o.now();
      o.cache?.set(ck, { fetchedAt, json: r.json });
      requests.push({ endpoint, query: q, cache: 'MISS', fetchedAt, attempts: r.attempts });
      return { json: obj(r.json), fetchedAt };
    } catch (e) {
      const ae = e instanceof AppError ? e : new AppError('SOURCE_UNAVAILABLE', 'request failed');
      throw new AppError(ae.code, redactKey(`youtube ${endpoint}: ${ae.message}`, key), { retryable: false, details: ae.details?.map((d) => redactKey(d, key)) });
    }
  };
  const pool = async <T, U>(items: T[], fn: (t: T) => Promise<U>): Promise<U[]> => {
    const out: U[] = new Array(items.length);
    let i = 0;
    const width = Math.min(Math.max(1, o.concurrency ?? YT_CAPS.maxConcurrency), YT_CAPS.maxConcurrency);
    await Promise.all(Array.from({ length: Math.min(width, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]!);
      }
    }));
    return out;
  };

  // 1) channels.list (all ids in one call)
  const byId = new Map(o.channels.map((c) => [c.channelId, c]));
  const ch = await get('channels', [['part', 'snippet,contentDetails,statistics'], ['id', o.channels.map((c) => c.channelId).join(',')], ['maxResults', '50']]);
  const channelRows: string[][] = [];
  const uploads: { channelId: string; competitorId: string; playlistId: string }[] = [];
  const skipped: string[] = [];
  const returned = new Set<string>();
  for (const it of arr(ch.json.items)) {
    const id = str(obj(it).id);
    const inp = id ? byId.get(id) : undefined;
    if (!id || !inp || returned.has(id)) continue;
    returned.add(id);
    const sn = obj(obj(it).snippet);
    const st = obj(obj(it).statistics);
    const competitorId = inp.competitorId ?? id;
    const hidden = st.hiddenSubscriberCount === true;
    const subs = str(st.subscriberCount);
    const subsOk = !hidden && subs !== null && /^\d{1,15}$/.test(subs);
    const handle = str(sn.customUrl);
    channelRows.push([
      competitorId, handle && /^@?[A-Za-z0-9._-]{1,63}$/.test(handle) ? handle : '', csvCell(inertText(str(sn.title) ?? id, 200)), `https://www.youtube.com/channel/${id}`,
      subsOk ? subs! : '', hidden ? 'HIDDEN' : subsOk ? 'ROUNDED' : 'UNKNOWN', ch.fetchedAt, String(inp.relevance), csvCell(inertText(inp.relevanceReason, 300)),
      'owner-listed channel id; YouTube Data API v3 channels.list',
    ]);
    const pl = str(obj(obj(obj(it).contentDetails).relatedPlaylists).uploads);
    if (pl && /^[A-Za-z0-9_-]{2,64}$/.test(pl)) uploads.push({ channelId: id, competitorId, playlistId: pl });
    else skipped.push(`${id}: no uploads playlist`);
  }
  const missingChannels = o.channels.map((c) => c.channelId).filter((c) => !returned.has(c));

  // 2) playlistItems.list on each uploads playlist (paginated, <= perChannel ids), concurrency <= 2
  const lists = await pool(uploads, async (u) => {
    const ids: string[] = [];
    let token: string | null = null;
    for (let page = 0; page < Math.ceil(perChannel / 50) && ids.length < perChannel; page++) {
      const params: [string, string][] = [['part', 'contentDetails'], ['playlistId', u.playlistId], ['maxResults', String(Math.min(50, perChannel - ids.length))]];
      if (token) params.push(['pageToken', token]);
      const r = await get('playlistItems', params);
      for (const it of arr(r.json.items)) {
        const v = str(obj(obj(it).contentDetails).videoId);
        if (v && VIDEO_ID.test(v) && !ids.includes(v) && ids.length < perChannel) ids.push(v);
      }
      const next = str(r.json.nextPageToken);
      token = next && /^[A-Za-z0-9_-]{1,200}$/.test(next) ? next : null;
      if (!token) break;
    }
    return ids.map((videoId) => ({ videoId, competitorId: u.competitorId }));
  });
  const all = lists.flat();
  const truncated = all.length > YT_CAPS.maxVideos;
  const wanted = all.slice(0, YT_CAPS.maxVideos);
  const owner = new Map(wanted.map((w) => [w.videoId, w.competitorId]));

  // 3) videos.list in chunks of <= 50 ids
  const chunks: string[][] = [];
  for (let i = 0; i < wanted.length; i += YT_CAPS.maxIdsPerCall) chunks.push(wanted.slice(i, i + YT_CAPS.maxIdsPerCall).map((w) => w.videoId));
  const vres = await pool(chunks, (ids) => get('videos', [['part', 'snippet,contentDetails,statistics'], ['id', ids.join(',')], ['maxResults', '50']]));
  const videoRows: string[][] = [];
  vres.forEach((r) => {
    for (const it of arr(r.json.items)) {
      const id = str(obj(it).id);
      if (!id || !owner.has(id)) continue;
      const sn = obj(obj(it).snippet);
      const title = str(sn.title);
      const pub = str(sn.publishedAt);
      if (!title || !pub || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(pub) || Date.parse(pub) > Date.parse(r.fetchedAt)) {
        skipped.push(`${id}: missing/invalid title or publishedAt`);
        continue;
      }
      const dur = isoDurationSeconds(obj(obj(it).contentDetails).duration);
      const ov = o.formatOverrides?.[id];
      const [format, evidence] = ov ? [ov.format, `owner:${ov.evidence}`] : dur !== null && dur > SHORTS_MAX_S ? ['long', `api:duration_s=${dur}>${SHORTS_MAX_S}`] : ['unknown', ''];
      const vc = str(obj(obj(it).statistics).viewCount);
      const viewsOk = vc !== null && /^\d{1,15}$/.test(vc);
      videoRows.push([
        id, owner.get(id)!, csvCell(inertText(title, 300)), format, csvCell(inertText(evidence, 200)), pub.replace(/\.\d{1,3}Z$/, 'Z'), r.fetchedAt,
        viewsOk ? vc! : '', viewsOk ? 'VISIBLE' : 'UNKNOWN', viewsOk ? '' : 'viewCount not returned by the API', dur === null ? '' : String(dur), `https://www.youtube.com/watch?v=${id}`,
      ]);
    }
  });
  const line = (cells: string[]) => cells.join(',');
  const channelsCsv = ['competitor_id,handle,title,url,subscribers,subscribers_status,observed_at,relevance,relevance_reason,discovery', ...channelRows.map(line)].join('\r\n') + '\r\n';
  const videosCsv = ['video_id,competitor_id,title,format,format_evidence,published_at,observed_at,views,views_status,views_reason,duration_s,source_url', ...videoRows.map(line)].join('\r\n') + '\r\n';
  return {
    status: 'OK', channelsCsv, videosCsv,
    receipt: {
      source: 'youtube-data-api-v3', credential: `env:${YT_API_KEY_ENV} (present; value never stored or logged)`, startedAt, quotaEstimate: estimate, quotaCap: cap, quotaUsed: used,
      cacheHits: requests.filter((r) => r.cache === 'HIT').length, channelsRequested: o.channels.length, channelsReturned: channelRows.length, missingChannels, videoRows: videoRows.length,
      truncated, skipped: skipped.slice(0, 50), requests,
      formatPolicy: `owner override, else long only if duration > ${SHORTS_MAX_S}s, else unknown (no Shorts inference)`,
      retention: 'YouTube API Services Developer Policies III.E.4: non-authorized API data (incl. statistics) must not be stored > 30 days without refresh; see docs/wr-01/a2-r1/A2_R1_SOURCE_STATUS.md',
    },
  };
}
