/**
 * A6 S1: YouTube Analytics sync, run by the publisher with the SEPARATE read-only analytics grant
 * (yt-analytics.readonly + youtube.readonly; see ANALYTICS_PROFILE). Read-only GETs through the same allowlisted
 * executor as the upload path (executeLive: HTTPS allowlist, no redirects, bounded bodies, token never logged).
 *
 * Rules: one attempt per report, no retry; a 429 or quota error stops the whole sync (we never push on a quota wall);
 * a 401/403 marks the report FORBIDDEN; at most YT_ANALYTICS_LIMITS.maxRequestsPerSync requests (1 quota unit each).
 * Output carries only validated raw values (numbers, ISO dates, country/enum codes, video ids). Nothing is derived.
 */
import { YT_ANALYTICS_LIMITS, YT_ANALYTICS_SETTLE_DAYS, YT_ANALYTICS_SYNC_SCHEMA, YT_REPORTS, YtAnalyticsSyncSchema, type YtAnalyticsSync, type YtReportResult, type YtReportSpec } from '@wr/contracts';
import { executeLive, type FetchLike } from './youtube-live.ts';

export const YT_ANALYTICS_ENDPOINT = 'https://youtubeanalytics.googleapis.com/v2/reports';
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const DAY = 86_400_000;
const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Settled window: endDate = today - SETTLE_DAYS (UTC), at most `days` long, never before `since` (YYYY-MM-DD). */
export function analyticsWindow(nowIso: string, o: { days?: number; since?: string | null } = {}): { startDate: string; endDate: string; empty: boolean } {
  const end = Date.parse(nowIso.slice(0, 10) + 'T00:00:00Z') - YT_ANALYTICS_SETTLE_DAYS * DAY;
  const days = Math.max(1, Math.min(YT_ANALYTICS_LIMITS.maxDays, o.days ?? 28));
  let start = end - (days - 1) * DAY;
  if (o.since && /^\d{4}-\d{2}-\d{2}$/.test(o.since)) start = Math.max(start, Date.parse(o.since + 'T00:00:00Z'));
  return { startDate: ymd(start), endDate: ymd(end), empty: start > end };
}

/** Cell validation by column: dimension columns must look like what the API documents; metrics must be finite numbers. */
function cell(col: string, v: unknown): number | string | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  switch (col) {
    case 'day':
      return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
    case 'video':
      return VIDEO_ID.test(v) ? v : null;
    case 'country':
      return /^[A-Z]{2}$|^ZZ$/.test(v) ? v : null;
    case 'ageGroup':
      return /^age(?:\d{2}-\d{2}|65-)$/.test(v) ? v : null;
    case 'gender':
      return /^(?:female|male|user_specified)$/.test(v) ? v : null;
    case 'insightTrafficSourceType':
    case 'deviceType':
      return /^[A-Z_]{2,40}$/.test(v) ? v : null;
    default:
      return null;
  }
}

function errReason(body: unknown): string {
  const e = (body as { error?: { errors?: Array<{ reason?: unknown }>; status?: unknown } } | null)?.error;
  const r = e?.errors?.[0]?.reason ?? e?.status ?? '';
  return String(r).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 60);
}

export interface AnalyticsSyncInput {
  fetch: FetchLike;
  accessToken: string;
  /** the bound channel (proved by channels.list mine=true before the sync) */
  channelId: string;
  nowIso: string;
  /** our own uploads to read retention for (at most maxRetentionVideos are used) */
  videoIds: readonly string[];
  days?: number;
  since?: string | null;
  authorizationCheckedAt: string;
}

function parseReport(spec: YtReportSpec, videoId: string | null, status: number, body: unknown): YtReportResult {
  const base = { id: spec.id, videoId, columns: [] as string[], rows: [] as Array<Array<number | string>>, reason: null as string | null };
  if (status === 401 || status === 403) return { ...base, status: 'FORBIDDEN', reason: `HTTP_${status}:${errReason(body)}` };
  if (status !== 200) return { ...base, status: 'ERROR', reason: `HTTP_${status}:${errReason(body)}` };
  const b = (body ?? {}) as { columnHeaders?: Array<{ name?: unknown }>; rows?: unknown };
  const cols = (b.columnHeaders ?? []).map((h) => String(h?.name ?? ''));
  if (!cols.length || cols.some((c) => !/^[A-Za-z]{1,40}$/.test(c)) || cols.length > 16) return { ...base, status: 'ERROR', reason: 'COLUMN_HEADERS_INVALID' };
  const raw = Array.isArray(b.rows) ? b.rows : [];
  const rows: Array<Array<number | string>> = [];
  let dropped = 0;
  for (const r of raw.slice(0, YT_ANALYTICS_LIMITS.maxRowsPerReport)) {
    if (!Array.isArray(r) || r.length !== cols.length) { dropped++; continue; }
    const cells = r.map((v, i) => cell(cols[i]!, v));
    if (cells.some((c) => c === null)) { dropped++; continue; }
    rows.push(cells as Array<number | string>);
  }
  const truncated = raw.length > YT_ANALYTICS_LIMITS.maxRowsPerReport;
  const note = [dropped ? `${dropped} invalid rows dropped` : '', truncated ? `truncated at ${YT_ANALYTICS_LIMITS.maxRowsPerReport}` : ''].filter(Boolean).join('; ') || null;
  return { ...base, columns: cols, rows, status: rows.length ? 'OK' : 'EMPTY', reason: rows.length ? note : (note ?? 'NO_ROWS (no data yet, or below YouTube privacy thresholds)') };
}

export async function runAnalyticsSync(x: AnalyticsSyncInput): Promise<YtAnalyticsSync> {
  const w = analyticsWindow(x.nowIso, { days: x.days ?? 28, since: x.since ?? null });
  const vids = [...new Set(x.videoIds.filter((v) => VIDEO_ID.test(v)))].slice(0, YT_ANALYTICS_LIMITS.maxRetentionVideos);
  const jobs: Array<{ spec: YtReportSpec; videoId: string | null }> = [];
  for (const spec of YT_REPORTS) {
    if (spec.perVideo) for (const v of vids) jobs.push({ spec, videoId: v });
    else jobs.push({ spec, videoId: null });
  }
  const reports: YtReportResult[] = [];
  let requests = 0;
  let stoppedEarly: string | null = null;
  const skip = (j: { spec: YtReportSpec; videoId: string | null }, reason: string): YtReportResult => ({ id: j.spec.id, videoId: j.videoId, status: 'SKIPPED', columns: [], rows: [], reason });
  for (const j of jobs) {
    if (w.empty) { reports.push(skip(j, `INSUFFICIENT_DATA: no settled day yet (data settle ${YT_ANALYTICS_SETTLE_DAYS} days)`)); continue; }
    if (stoppedEarly) { reports.push(skip(j, `NOT_RUN: ${stoppedEarly}`)); continue; }
    if (requests >= YT_ANALYTICS_LIMITS.maxRequestsPerSync) { reports.push(skip(j, 'NOT_RUN: request cap')); continue; }
    const query: Record<string, string> = { ids: 'channel==MINE', startDate: w.startDate, endDate: w.endDate, metrics: j.spec.metrics.join(','), dimensions: j.spec.dimensions };
    if (j.spec.sort) query['sort'] = j.spec.sort;
    if (j.spec.maxResults) query['maxResults'] = String(j.spec.maxResults);
    if (j.videoId) query['filters'] = `video==${j.videoId}`;
    requests++;
    const r = await executeLive({ method: 'GET', op: 'youtubeAnalytics.reports.query', url: YT_ANALYTICS_ENDPOINT, query }, { fetch: x.fetch, accessToken: x.accessToken });
    if (r.kind !== 'RESPONSE') { reports.push({ ...skip(j, r.reason.slice(0, 160)), status: 'ERROR' }); continue; }
    const reason = errReason(r.body);
    if (r.status === 429 || /quota|rateLimit/i.test(reason)) {
      stoppedEarly = `RATE_LIMITED:${r.status}:${reason}`.slice(0, 160);
      reports.push({ ...skip(j, stoppedEarly), status: 'RATE_LIMITED' });
      continue;
    }
    reports.push(parseReport(j.spec, j.videoId, r.status, r.body));
  }
  return YtAnalyticsSyncSchema.parse({
    schemaVersion: YT_ANALYTICS_SYNC_SCHEMA,
    channelId: x.channelId,
    syncedAt: x.nowIso,
    startDate: w.startDate,
    endDate: w.endDate,
    authorizationCheckedAt: x.authorizationCheckedAt,
    requests,
    stoppedEarly,
    reports,
  });
}
