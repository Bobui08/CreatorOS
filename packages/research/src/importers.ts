import { AppError, canonicalJson, sha256Hex, EVIDENCE_CLASSES, SOURCE_IDS, type ImportRowError, type ImportSchemaId, type SourceId, type EvidenceClass } from '@wr/contracts';
import { parseCsv, CSV_LIMITS } from './csv.ts';
import { canonicalUrl } from './urls.ts';
import { inertText } from './text.ts';

/** Normalized import rows (scope, ids and import references are attached at commit time). */
export interface ChannelRow {
  competitorId: string; handle: string | null; title: string; url: string | null; subscribers: number | null;
  subscribersStatus: 'EXACT' | 'ROUNDED' | 'HIDDEN' | 'UNKNOWN'; observedAt: string; relevance: number; relevanceReason: string; discovery: string;
}
export interface VideoRow {
  videoId: string; competitorId: string; title: string; format: 'short' | 'long' | 'unknown'; formatEvidence: string | null; publishedAt: string; observedAt: string;
  views: number | null; viewsStatus: 'VISIBLE' | 'ROUNDED' | 'HIDDEN' | 'UNKNOWN'; viewsReason: string | null; durationS: number | null; sourceUrl: string | null;
}
export interface EvidenceRow {
  sourceId: SourceId; evidenceClass: EvidenceClass; url: string | null; publishedAt: string | null; publishedReason: string | null; retrievedAt: string; observedAt: string;
  region: string; regionMeaning: 'TARGET' | 'MEASURED' | 'UNKNOWN'; locale: string | null; kind: string; claimKey: string | null; claimValue: string | null;
  metricName: string | null; metricUnit: string | null; metricDefinition: string | null; value: number | null; valueReason: string | null; excerpt: string;
  reliability: 'PRIMARY' | 'SECONDARY' | 'COMMUNITY' | 'UNKNOWN'; syndicationOf: string | null; rights: 'LINK_AND_SHORT_EXCERPT' | 'PARAPHRASE_ONLY'; supersedes: string | null;
}
export interface TrendRow { term: string; periodStart: string; value: number | null; flag: 'VALUE' | 'LT1' | 'MISSING' }
export interface TrendsMeta { geo: string; property: 'web' | 'youtube' | 'news' | 'images' | 'shopping'; category: string; retrievedAt: string; granularity: 'day' | 'week' | 'month'; terms: string[]; seriesKey: string; start: string; end: string }

export type ParsedRows =
  | { schemaId: 'wr.youtube-channels/1'; rows: ChannelRow[] }
  | { schemaId: 'wr.youtube-videos/1'; rows: VideoRow[] }
  | { schemaId: 'wr.evidence/1'; rows: EvidenceRow[] }
  | { schemaId: 'wr.trends-csv/1'; rows: TrendRow[]; trends: TrendsMeta };

export interface ImportPreview {
  schemaId: ImportSchemaId;
  contentSha256: string;
  bytes: number;
  rowsTotal: number;
  rowsValid: number;
  errors: ImportRowError[];
  parsed: ParsedRows;
}

const MAX_ERRORS = 200;
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
/** ISO-8601 instant with explicit zone -> canonical UTC `…Z`. Date-only or zone-less values are rejected. */
export function toUtcInstant(s: string): string | null {
  if (!INSTANT_RE.test(s)) return null;
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) return null;
  const iso = new Date(ms).toISOString();
  // Reject calendar-invalid dates that Date.parse rolled over (e.g. 2026-02-30).
  // Checked on the literal Y-M-D, so offset instants (e.g. 2026-02-30T00:00:00+07:00) are validated too (R2-09).
  const [y, m, d] = s.slice(0, 10).split('-').map(Number) as [number, number, number];
  const cal = new Date(Date.UTC(y, m - 1, d));
  if (cal.getUTCFullYear() !== y || cal.getUTCMonth() !== m - 1 || cal.getUTCDate() !== d) return null;
  return iso;
}
const INT_RE = /^\d{1,15}$/;

class RowCtx {
  errors: ImportRowError[] = [];
  readonly row: number;
  constructor(row: number) {
    this.row = row;
  }
  err(column: string | null, code: string, message: string) {
    this.errors.push({ row: this.row, column, code, message: message.slice(0, 300) });
  }
}

type Rec = Record<string, string>;
function table(bytes: Uint8Array, allowed: readonly string[], required: readonly string[]) {
  const t = parseCsv(bytes);
  const header = t.header;
  const errs: ImportRowError[] = [];
  const seen = new Set<string>();
  for (const h of header) {
    if (!allowed.includes(h)) errs.push({ row: 0, column: h.slice(0, 64), code: 'UNKNOWN_COLUMN', message: `unknown column "${inertText(h, 60)}"` });
    if (seen.has(h)) errs.push({ row: 0, column: h.slice(0, 64), code: 'DUPLICATE_COLUMN', message: 'column appears twice' });
    seen.add(h);
  }
  for (const r of required) if (!header.includes(r)) errs.push({ row: 0, column: r, code: 'MISSING_COLUMN', message: `required column "${r}" missing` });
  const recs: { rec: Rec; line: number; width: boolean }[] = t.rows.map((cells, i) => {
    const rec: Rec = {};
    header.forEach((h, j) => (rec[h] = (cells[j] ?? '').trim()));
    return { rec, line: t.lines[i]!, width: cells.length === header.length };
  });
  return { header, recs, headerErrors: errs };
}

function req(c: RowCtx, r: Rec, k: string): string | null {
  const v = r[k] ?? '';
  if (v === '') {
    c.err(k, 'REQUIRED', `${k} is required`);
    return null;
  }
  return v;
}
function opt(r: Rec, k: string): string | null {
  const v = r[k] ?? '';
  return v === '' ? null : v;
}
function instant(c: RowCtx, r: Rec, k: string, required: boolean): string | null {
  const v = required ? req(c, r, k) : opt(r, k);
  if (v === null) return null;
  const u = toUtcInstant(v);
  if (!u) c.err(k, 'BAD_INSTANT', `${k} must be an ISO-8601 instant with zone (got "${inertText(v, 40)}")`);
  return u;
}
function int(c: RowCtx, r: Rec, k: string): number | null {
  const v = opt(r, k);
  if (v === null) return null;
  if (!INT_RE.test(v)) {
    c.err(k, 'BAD_NUMBER', `${k} must be a non-negative integer without separators/suffixes (got "${inertText(v, 40)}")`);
    return null;
  }
  return Number(v);
}
function oneOf<T extends string>(c: RowCtx, r: Rec, k: string, allowed: readonly T[], required = true): T | null {
  const v = required ? req(c, r, k) : opt(r, k);
  if (v === null) return null;
  if (!(allowed as readonly string[]).includes(v)) {
    c.err(k, 'BAD_ENUM', `${k} must be one of ${allowed.join('|')}`);
    return null;
  }
  return v as T;
}
function url(c: RowCtx, r: Rec, k: string, required = false): string | null {
  const v = required ? req(c, r, k) : opt(r, k);
  if (v === null) return null;
  try {
    return canonicalUrl(v);
  } catch (e) {
    c.err(k, 'BAD_URL', (e as Error).message);
    return null;
  }
}
function text(c: RowCtx, r: Rec, k: string, max: number, required: boolean): string | null {
  const v = required ? req(c, r, k) : opt(r, k);
  if (v === null) return null;
  if (v.length > max) c.err(k, 'TOO_LONG', `${k} longer than ${max} chars`);
  return inertText(v, max);
}

const COMP_ID = /^[A-Za-z0-9_-]{3,40}$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;

function parseChannels(bytes: Uint8Array, now: string) {
  const cols = ['competitor_id', 'handle', 'title', 'url', 'subscribers', 'subscribers_status', 'observed_at', 'relevance', 'relevance_reason', 'discovery'];
  const t = table(bytes, cols, ['competitor_id', 'title', 'subscribers_status', 'observed_at', 'relevance', 'relevance_reason', 'discovery']);
  const rows: ChannelRow[] = [];
  const errors = [...t.headerErrors];
  const keys = new Set<string>();
  for (const { rec, line, width } of t.recs) {
    const c = new RowCtx(line);
    if (!width) c.err(null, 'ROW_WIDTH', 'row has a different number of cells than the header');
    const competitorId = req(c, rec, 'competitor_id');
    if (competitorId && !COMP_ID.test(competitorId)) c.err('competitor_id', 'BAD_ID', 'competitor_id must match [A-Za-z0-9_-]{3,40}');
    const subscribers = int(c, rec, 'subscribers');
    const subscribersStatus = oneOf(c, rec, 'subscribers_status', ['EXACT', 'ROUNDED', 'HIDDEN', 'UNKNOWN'] as const);
    if (subscribersStatus && !c.errors.some((e) => e.column === 'subscribers') && (subscribers === null) !== (subscribersStatus === 'HIDDEN' || subscribersStatus === 'UNKNOWN')) c.err('subscribers', 'STATUS_MISMATCH', 'empty subscribers requires HIDDEN/UNKNOWN and a value requires EXACT/ROUNDED');
    const observedAt = instant(c, rec, 'observed_at', true);
    if (observedAt && observedAt > now) c.err('observed_at', 'FUTURE_OBSERVATION', 'observed_at is in the future');
    const relRaw = req(c, rec, 'relevance');
    const relevance = relRaw !== null && /^[1-5]$/.test(relRaw) ? Number(relRaw) : null;
    if (relRaw !== null && relevance === null) c.err('relevance', 'BAD_NUMBER', 'relevance must be 1..5');
    const row = {
      competitorId: competitorId ?? '', handle: text(c, rec, 'handle', 64, false), title: text(c, rec, 'title', 200, true) ?? '', url: url(c, rec, 'url'),
      subscribers, subscribersStatus: subscribersStatus ?? 'UNKNOWN', observedAt: observedAt ?? '', relevance: relevance ?? 1,
      relevanceReason: text(c, rec, 'relevance_reason', 300, true) ?? '', discovery: text(c, rec, 'discovery', 300, true) ?? '',
    } satisfies ChannelRow;
    const k = `${row.competitorId}|${row.observedAt}`;
    if (c.errors.length === 0 && keys.has(k)) c.err('competitor_id', 'DUPLICATE_ROW', 'same competitor_id + observed_at appears twice in this file');
    keys.add(k);
    if (c.errors.length) errors.push(...c.errors);
    else rows.push(row);
  }
  return { rows, errors, total: t.recs.length };
}

function parseVideos(bytes: Uint8Array, now: string) {
  const cols = ['video_id', 'competitor_id', 'title', 'format', 'format_evidence', 'published_at', 'observed_at', 'views', 'views_status', 'views_reason', 'duration_s', 'source_url'];
  const t = table(bytes, cols, ['video_id', 'competitor_id', 'title', 'format', 'published_at', 'observed_at', 'views_status']);
  const rows: VideoRow[] = [];
  const errors = [...t.headerErrors];
  const keys = new Set<string>();
  for (const { rec, line, width } of t.recs) {
    const c = new RowCtx(line);
    if (!width) c.err(null, 'ROW_WIDTH', 'row has a different number of cells than the header');
    const videoId = req(c, rec, 'video_id');
    if (videoId && !VIDEO_ID.test(videoId)) c.err('video_id', 'BAD_ID', 'video_id must match [A-Za-z0-9_-]{6,20}');
    const competitorId = req(c, rec, 'competitor_id');
    if (competitorId && !COMP_ID.test(competitorId)) c.err('competitor_id', 'BAD_ID', 'competitor_id must match [A-Za-z0-9_-]{3,40}');
    const format = oneOf(c, rec, 'format', ['short', 'long', 'unknown'] as const);
    const formatEvidence = text(c, rec, 'format_evidence', 200, false);
    if (format === 'short' && !formatEvidence) c.err('format_evidence', 'FORMAT_EVIDENCE_REQUIRED', 'format=short needs evidence (e.g. url:/shorts/); duration alone does not make a Short');
    const publishedAt = instant(c, rec, 'published_at', true);
    const observedAt = instant(c, rec, 'observed_at', true);
    if (observedAt && observedAt > now) c.err('observed_at', 'FUTURE_OBSERVATION', 'observed_at is in the future');
    if (publishedAt && observedAt && publishedAt > observedAt) c.err('published_at', 'PUBLISHED_AFTER_OBSERVED', 'published_at is after observed_at');
    const views = int(c, rec, 'views');
    const viewsStatus = oneOf(c, rec, 'views_status', ['VISIBLE', 'ROUNDED', 'HIDDEN', 'UNKNOWN'] as const);
    const viewsReason = text(c, rec, 'views_reason', 200, false);
    if (viewsStatus && !c.errors.some((e) => e.column === 'views') && (views === null) !== (viewsStatus === 'HIDDEN' || viewsStatus === 'UNKNOWN')) c.err('views', 'STATUS_MISMATCH', 'empty views requires HIDDEN/UNKNOWN and a value requires VISIBLE/ROUNDED');
    if (views === null && !viewsReason && !c.errors.some((e) => e.column === 'views')) c.err('views_reason', 'REASON_REQUIRED', 'views is empty: views_reason is required (unknown is never 0)');
    const durationS = int(c, rec, 'duration_s');
    if (durationS === 0) c.err('duration_s', 'BAD_NUMBER', 'duration_s must be positive');
    const row = {
      videoId: videoId ?? '', competitorId: competitorId ?? '', title: text(c, rec, 'title', 300, true) ?? '', format: format ?? 'unknown', formatEvidence,
      publishedAt: publishedAt ?? '', observedAt: observedAt ?? '', views, viewsStatus: viewsStatus ?? 'UNKNOWN', viewsReason, durationS, sourceUrl: url(c, rec, 'source_url'),
    } satisfies VideoRow;
    const k = `${row.videoId}|${row.observedAt}`;
    if (c.errors.length === 0 && keys.has(k)) c.err('video_id', 'DUPLICATE_ROW', 'same video_id + observed_at appears twice in this file');
    keys.add(k);
    if (c.errors.length) errors.push(...c.errors);
    else rows.push(row);
  }
  return { rows, errors, total: t.recs.length };
}

const EV_KINDS = ['pain-point', 'claim', 'pricing', 'availability', 'release', 'popularity', 'demographic', 'discussion', 'competitor', 'affiliate-terms', 'other'] as const;
function parseEvidence(bytes: Uint8Array, now: string, defaultClass: EvidenceClass) {
  const cols = ['source_id', 'evidence_class', 'url', 'published_at', 'published_reason', 'retrieved_at', 'observed_at', 'region', 'region_meaning', 'locale', 'kind', 'claim_key', 'claim_value', 'metric_name', 'metric_unit', 'metric_definition', 'value', 'value_reason', 'excerpt', 'reliability', 'syndication_of', 'rights', 'supersedes'];
  const t = table(bytes, cols, ['source_id', 'retrieved_at', 'observed_at', 'region', 'region_meaning', 'kind', 'excerpt', 'reliability', 'rights']);
  const rows: EvidenceRow[] = [];
  const errors = [...t.headerErrors];
  for (const { rec, line, width } of t.recs) {
    const c = new RowCtx(line);
    if (!width) c.err(null, 'ROW_WIDTH', 'row has a different number of cells than the header');
    const sourceId = oneOf(c, rec, 'source_id', SOURCE_IDS);
    const evidenceClass = (opt(rec, 'evidence_class') === null ? defaultClass : oneOf(c, rec, 'evidence_class', EVIDENCE_CLASSES.filter((x) => x !== 'FIXTURE'))) ?? 'UNKNOWN';
    const u = url(c, rec, 'url');
    const kind = oneOf(c, rec, 'kind', EV_KINDS);
    if (u === null && kind !== 'other' && !c.errors.some((e) => e.column === 'url')) c.err('url', 'REQUIRED', 'url is required unless kind=other');
    const publishedAt = instant(c, rec, 'published_at', false);
    const publishedReason = text(c, rec, 'published_reason', 200, false);
    if (publishedAt === null && publishedReason === null && !c.errors.some((e) => e.column === 'published_at')) c.err('published_reason', 'REASON_REQUIRED', 'no published_at: published_reason is required (retrieval date is never a publication date)');
    const retrievedAt = instant(c, rec, 'retrieved_at', true);
    const observedAt = instant(c, rec, 'observed_at', true);
    if (retrievedAt && retrievedAt > now) c.err('retrieved_at', 'FUTURE_OBSERVATION', 'retrieved_at is in the future');
    if (observedAt && observedAt > now) c.err('observed_at', 'FUTURE_OBSERVATION', 'observed_at is in the future');
    if (publishedAt && retrievedAt && publishedAt > retrievedAt) c.err('published_at', 'PUBLISHED_AFTER_RETRIEVED', 'published_at is after retrieved_at');
    const region = req(c, rec, 'region');
    if (region && !/^([A-Z]{2}|GLOBAL|UNKNOWN)$/.test(region)) c.err('region', 'BAD_ENUM', 'region must be an ISO country code, GLOBAL or UNKNOWN');
    const regionMeaning = oneOf(c, rec, 'region_meaning', ['TARGET', 'MEASURED', 'UNKNOWN'] as const);
    const claimKey = opt(rec, 'claim_key');
    if (claimKey && !/^[a-z0-9][a-z0-9:._-]{0,119}$/.test(claimKey)) c.err('claim_key', 'BAD_ID', 'claim_key must match ^[a-z0-9][a-z0-9:._-]{0,119}$');
    const metricName = text(c, rec, 'metric_name', 64, false);
    const valueRaw = opt(rec, 'value');
    let value: number | null = null;
    if (valueRaw !== null) {
      if (!/^-?\d{1,15}(\.\d{1,6})?$/.test(valueRaw)) c.err('value', 'BAD_NUMBER', 'value must be a plain decimal number');
      else value = Number(valueRaw);
    }
    const valueReason = text(c, rec, 'value_reason', 200, false);
    if (metricName && value === null && !valueReason && valueRaw === null) c.err('value_reason', 'REASON_REQUIRED', 'metric without value needs value_reason');
    const excerpt = text(c, rec, 'excerpt', 600, true);
    const reliability = oneOf(c, rec, 'reliability', ['PRIMARY', 'SECONDARY', 'COMMUNITY', 'UNKNOWN'] as const);
    const rights = oneOf(c, rec, 'rights', ['LINK_AND_SHORT_EXCERPT', 'PARAPHRASE_ONLY'] as const);
    const idOpt = (k: string) => {
      const v = opt(rec, k);
      if (v && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(v)) c.err(k, 'BAD_ID', `${k} must be an evidence id`);
      return v;
    };
    const row = {
      sourceId: sourceId ?? 'manual', evidenceClass, url: u, publishedAt, publishedReason, retrievedAt: retrievedAt ?? '', observedAt: observedAt ?? '',
      region: region ?? 'UNKNOWN', regionMeaning: regionMeaning ?? 'UNKNOWN', locale: text(c, rec, 'locale', 16, false), kind: kind ?? 'other', claimKey,
      claimValue: text(c, rec, 'claim_value', 200, false), metricName, metricUnit: text(c, rec, 'metric_unit', 32, false), metricDefinition: text(c, rec, 'metric_definition', 300, false),
      value, valueReason, excerpt: excerpt ?? '', reliability: reliability ?? 'UNKNOWN', syndicationOf: idOpt('syndication_of'), rights: rights ?? 'PARAPHRASE_ONLY', supersedes: idOpt('supersedes'),
    } satisfies EvidenceRow;
    if (c.errors.length) errors.push(...c.errors);
    else rows.push(row);
  }
  return { rows, errors, total: t.recs.length };
}

const GEO_LABEL: Record<string, string> = { WORLD: 'Worldwide', US: 'United States', GB: 'United Kingdom', CA: 'Canada', AU: 'Australia', VN: 'Vietnam' };
function parseTrends(bytes: Uint8Array, now: string, meta: Record<string, string>) {
  const errors: ImportRowError[] = [];
  const c0 = new RowCtx(0);
  const geo = meta.geo ?? '';
  if (!/^(WORLD|[A-Z]{2}(-[A-Z0-9]{1,3})?)$/.test(geo)) c0.err('meta.geo', 'META_REQUIRED', 'meta geo (e.g. US) is required and is never guessed');
  const property = meta.property ?? '';
  if (!['web', 'youtube', 'news', 'images', 'shopping'].includes(property)) c0.err('meta.property', 'META_REQUIRED', 'meta property must be web|youtube|news|images|shopping');
  const retrievedAt = meta.retrievedAt ? toUtcInstant(meta.retrievedAt) : null;
  if (!retrievedAt) c0.err('meta.retrievedAt', 'META_REQUIRED', 'meta retrievedAt (ISO instant with zone) is required');
  else if (retrievedAt > now) c0.err('meta.retrievedAt', 'FUTURE_OBSERVATION', 'retrievedAt is in the future');
  const t = parseCsv(bytes);
  // Native export: optional "Category: X" line, blank line, then the real header.
  let header = t.header;
  let rows = t.rows;
  let lines = t.lines;
  let category = meta.category ?? '';
  if (header.length === 1 && /^Category:/i.test(header[0]!)) {
    category ||= header[0]!.replace(/^Category:\s*/i, '');
    header = (rows[0] ?? []).map((h) => h.trim());
    rows = rows.slice(1);
    lines = lines.slice(1);
  }
  if (!category) c0.err('meta.category', 'META_REQUIRED', 'category missing (file has no Category line and none given)');
  const first = header[0] ?? '';
  const gran = ({ Week: 'week', Day: 'day', Month: 'month' } as const)[first as 'Week' | 'Day' | 'Month'];
  if (!gran) c0.err(first.slice(0, 64), 'UNSUPPORTED_LAYOUT', 'first column must be Week, Day or Month (Interest over time export)');
  const terms: string[] = [];
  // FRR N-6: a meta geo without a known export label cannot be cross-checked against the header, so it is refused
  // (file-level) instead of being trusted: a mislabelled export can never feed a US (or any country) demand series.
  const label = GEO_LABEL[geo];
  if (geo && !label && !c0.errors.some((e) => e.column === 'meta.geo')) c0.err('meta.geo', 'GEO_UNKNOWN', `meta geo ${inertText(geo, 12)} has no known export label (${Object.keys(GEO_LABEL).join('|')}); it cannot be cross-checked and is refused`);
  header.slice(1).forEach((h) => {
    const m = /^(.+?): \((.+)\)$/.exec(h);
    if (!m) {
      c0.err(h.slice(0, 64), 'BAD_HEADER', 'term header must look like "<term>: (<Geo>)"');
      return;
    }
    if (label && m[2] !== label) c0.err(h.slice(0, 64), 'GEO_MISMATCH', `header geo "${inertText(m[2]!, 40)}" does not match meta geo ${geo}`);
    if (m[2] === 'Worldwide' && geo !== 'WORLD') c0.err(h.slice(0, 64), 'GEO_MISMATCH', 'export is Worldwide; it cannot be recorded as a country series');
    terms.push(inertText(m[1]!.trim(), 120));
  });
  if (terms.length === 0) c0.err(null, 'NO_TERMS', 'no term columns');
  if (new Set(terms).size !== terms.length) c0.err(null, 'DUPLICATE_COLUMN', 'duplicate term columns');
  errors.push(...c0.errors);
  const out: TrendRow[] = [];
  const dateRe = gran === 'month' ? /^\d{4}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}$/;
  const periods = new Set<string>();
  rows.forEach((cells, i) => {
    const c = new RowCtx(lines[i]!);
    const p = (cells[0] ?? '').trim();
    if (!dateRe.test(p)) c.err(first, 'BAD_DATE', `period "${inertText(p, 30)}" does not match the ${gran ?? '?'} layout`);
    const periodStart = gran === 'month' ? `${p}-01` : p;
    if (periods.has(periodStart)) c.err(first, 'DUPLICATE_ROW', 'period appears twice');
    periods.add(periodStart);
    if (cells.length !== header.length) c.err(null, 'ROW_WIDTH', 'row has a different number of cells than the header');
    const pts: TrendRow[] = [];
    terms.forEach((term, j) => {
      const v = (cells[j + 1] ?? '').trim();
      if (v === '') pts.push({ term, periodStart, value: null, flag: 'MISSING' });
      else if (v === '<1') pts.push({ term, periodStart, value: null, flag: 'LT1' });
      else if (/^\d{1,3}$/.test(v) && Number(v) <= 100) pts.push({ term, periodStart, value: Number(v), flag: 'VALUE' });
      else c.err(term.slice(0, 64), 'BAD_VALUE', `value "${inertText(v, 20)}" is not 0..100 or <1`);
    });
    if (c.errors.length) errors.push(...c.errors);
    else out.push(...pts);
  });
  const sorted = [...periods].sort();
  const start = sorted[0] ?? '';
  const end = sorted[sorted.length - 1] ?? '';
  const seriesKey = sha256Hex(canonicalJson({ geo, property, category, terms: [...terms].sort(), granularity: gran ?? null, start, end })).slice(0, 32);
  return {
    rows: out, errors, total: rows.length,
    trends: { geo, property: property as TrendsMeta['property'], category, retrievedAt: retrievedAt ?? '', granularity: gran ?? 'week', terms, seriesKey, start, end } satisfies TrendsMeta,
  };
}

/**
 * Pure preview: hash, parse and validate. Never writes. `now` bounds "future observation" checks (no look-ahead).
 * File-level problems (size, encoding, layout) throw VALIDATION; row problems are returned as receipts.
 */
export function previewImport(schemaId: ImportSchemaId, bytes: Uint8Array, opts: { now: string; meta?: Record<string, string>; defaultEvidenceClass?: EvidenceClass }): ImportPreview {
  if (bytes.byteLength > CSV_LIMITS.maxBytes) throw new AppError('VALIDATION_FAILED', `import exceeds ${CSV_LIMITS.maxBytes} bytes`);
  const contentSha256 = sha256Hex(bytes);
  let parsed: ParsedRows;
  let errors: ImportRowError[];
  let total: number;
  switch (schemaId) {
    case 'wr.youtube-channels/1': {
      const r = parseChannels(bytes, opts.now);
      parsed = { schemaId, rows: r.rows };
      errors = r.errors;
      total = r.total;
      break;
    }
    case 'wr.youtube-videos/1': {
      const r = parseVideos(bytes, opts.now);
      parsed = { schemaId, rows: r.rows };
      errors = r.errors;
      total = r.total;
      break;
    }
    case 'wr.evidence/1': {
      const r = parseEvidence(bytes, opts.now, opts.defaultEvidenceClass ?? 'OWNER_IMPORT');
      parsed = { schemaId, rows: r.rows };
      errors = r.errors;
      total = r.total;
      break;
    }
    case 'wr.trends-csv/1': {
      const r = parseTrends(bytes, opts.now, opts.meta ?? {});
      parsed = { schemaId, rows: r.rows, trends: r.trends };
      errors = r.errors;
      total = r.total;
      break;
    }
    default:
      throw new AppError('VALIDATION_FAILED', 'unknown import schema');
  }
  const headerBroken = errors.some((e) => e.row === 0);
  const rowsValid = headerBroken ? 0 : parsed.schemaId === 'wr.trends-csv/1' ? total - new Set(errors.filter((e) => e.row > 0).map((e) => e.row)).size : parsed.rows.length;
  return { schemaId, contentSha256, bytes: bytes.byteLength, rowsTotal: total, rowsValid: Math.max(0, rowsValid), errors: errors.slice(0, MAX_ERRORS), parsed };
}
