/**
 * A6 S2-S3: agent-side store for REAL YouTube analytics, in its own SQLite file (`<dataDir>/analytics.db`, own schema
 * version via PRAGMA user_version). Kept apart from the app DB on purpose: no app-schema bump (the publisher's DB and
 * the legacy owner DB v3 are never migrated by A6, and a release rollback keeps working).
 *
 * Rules:
 * - values are RAW numbers from the source (YouTube Analytics API, or a YouTube Studio CSV the owner exported); nothing
 *   is derived or aggregated here (Developer Policies III.E.4.h). Missing data is a status with a reason, never 0.
 * - one YouTube channel per (workspace, channel) scope; data of different channels are never mixed (III.E.2).
 * - a revocation deletes all API-sourced rows of that channel (III.D.2) and blocks importing older syncs.
 * - `views` and `engagedViews` keep their own names and definitions.
 */
import { AppError, YT_ANALYTICS_SETTLE_DAYS, YT_AUTHORIZATION_RECHECK, YT_METRIC_DEFINITIONS, YT_REPORTS, YtAnalyticsRevocationSchema, YtAnalyticsSyncSchema, digest, type YtAnalyticsRevocation, type YtAnalyticsSync } from '@wr/contracts';
import { openDb, type Db, type Scope } from '@wr/storage';

const STORE_VERSION = 1;
const DAYMS = 86_400_000;
const STORE_VERSION_SQL = 'PRAGMA user_version = 1'; // keep in step with STORE_VERSION (PRAGMA takes no bound parameter)
const SCHEMA = `
CREATE TABLE IF NOT EXISTS yt_values (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, yt_channel TEXT NOT NULL,
  report TEXT NOT NULL, metric TEXT NOT NULL, dim TEXT NOT NULL, dim_value TEXT NOT NULL,
  period_start TEXT NOT NULL, period_end TEXT NOT NULL,
  value REAL NOT NULL, source TEXT NOT NULL CHECK (source IN ('API','MANUAL_IMPORT')),
  sync_id TEXT NOT NULL, retrieved_at TEXT NOT NULL, revisions INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, channel_id, yt_channel, source, report, metric, dim_value, period_start, period_end)
) STRICT;
CREATE TABLE IF NOT EXISTS yt_sync_runs (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, id TEXT NOT NULL, yt_channel TEXT NOT NULL, source TEXT NOT NULL,
  synced_at TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL, authorization_checked_at TEXT,
  requests INTEGER NOT NULL, stopped_early TEXT, reports_json TEXT NOT NULL, imported_at TEXT NOT NULL,
  inserted INTEGER NOT NULL, unchanged INTEGER NOT NULL, revised INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, id)
) STRICT;
CREATE TABLE IF NOT EXISTS yt_revocations (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, yt_channel TEXT NOT NULL, revoked_at TEXT NOT NULL,
  purged_at TEXT NOT NULL, rows_deleted INTEGER NOT NULL, runs_deleted INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, yt_channel, revoked_at)
) STRICT;
CREATE TABLE IF NOT EXISTS yt_retention_purges (
  workspace_id TEXT NOT NULL, channel_id TEXT NOT NULL, yt_channel TEXT NOT NULL, authorization_checked_at TEXT NOT NULL,
  purged_at TEXT NOT NULL, rows_deleted INTEGER NOT NULL, runs_deleted INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, channel_id, yt_channel, authorization_checked_at)
) STRICT;
`;

export function openAnalyticsStore(file: string): Db {
  const db = openDb(file);
  const v = Number(db.get<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0);
  if (v > STORE_VERSION) {
    db.close();
    throw new AppError('SCHEMA_TOO_NEW', `analytics store v${v} is newer than this build (v${STORE_VERSION})`);
  }
  db.exec(SCHEMA);
  if (v < STORE_VERSION) db.exec(STORE_VERSION_SQL);
  return db;
}

function boundChannel(db: Db, s: Scope): string | null {
  const r = db.get<{ y: string }>('SELECT yt_channel AS y FROM yt_sync_runs WHERE workspace_id = ? AND channel_id = ? ORDER BY imported_at LIMIT 1', [s.ws, s.ch]);
  return r?.y ?? null;
}
function lastRevocation(db: Db, s: Scope, yc: string): string | null {
  return db.get<{ r: string }>('SELECT MAX(revoked_at) AS r FROM yt_revocations WHERE workspace_id = ? AND channel_id = ? AND yt_channel = ?', [s.ws, s.ch, yc])?.r ?? null;
}

interface Row { report: string; metric: string; dim: string; dimValue: string; ps: string; pe: string; value: number }
function upsert(db: Db, s: Scope, yc: string, source: 'API' | 'MANUAL_IMPORT', syncId: string, at: string, rows: Row[]) {
  let inserted = 0, unchanged = 0, revised = 0;
  for (const r of rows) {
    const key = [s.ws, s.ch, yc, source, r.report, r.metric, r.dimValue, r.ps, r.pe];
    const cur = db.get<{ value: number }>('SELECT value FROM yt_values WHERE workspace_id=? AND channel_id=? AND yt_channel=? AND source=? AND report=? AND metric=? AND dim_value=? AND period_start=? AND period_end=?', key);
    if (!cur) {
      db.run('INSERT INTO yt_values(workspace_id, channel_id, yt_channel, source, report, metric, dim_value, period_start, period_end, dim, value, sync_id, retrieved_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)', [...key, r.dim, r.value, syncId, at]);
      inserted++;
    } else if (cur.value === r.value) unchanged++;
    else {
      // the source revised a settled number: keep the source's latest value, count the revision (never silently)
      db.run('UPDATE yt_values SET value = ?, sync_id = ?, retrieved_at = ?, revisions = revisions + 1 WHERE workspace_id=? AND channel_id=? AND yt_channel=? AND source=? AND report=? AND metric=? AND dim_value=? AND period_start=? AND period_end=?', [r.value, syncId, at, ...key]);
      revised++;
    }
  }
  return { inserted, unchanged, revised };
}

/** Rows of one sync document, mapped report by report (dimension columns first, then metric columns as returned). */
export function syncRows(doc: YtAnalyticsSync): Row[] {
  const out: Row[] = [];
  for (const rep of doc.reports) {
    if (rep.status !== 'OK') continue;
    const spec = YT_REPORTS.find((x) => x.id === rep.id)!;
    const nd = spec.dimensions.split(',').length;
    for (const row of rep.rows) {
      const dims = row.slice(0, nd).map(String);
      let dimValue: string, ps = doc.startDate, pe = doc.endDate;
      if (rep.id === 'day') { dimValue = dims[0]!; ps = pe = dims[0]!; }
      else if (rep.id === 'ageGender') dimValue = `${dims[0]}/${dims[1]}`;
      else if (rep.id === 'retention') dimValue = `${rep.videoId}@${Number(dims[0]).toFixed(2)}`;
      else dimValue = dims[0]!;
      rep.columns.slice(nd).forEach((metric, i) => {
        const v = row[nd + i];
        if (typeof v === 'number' && Number.isFinite(v)) out.push({ report: rep.id, metric, dim: spec.dimension, dimValue, ps, pe, value: v });
      });
    }
  }
  return out;
}

export interface ImportResult { runId: string; ytChannel: string; inserted: number; unchanged: number; revised: number; duplicateRun: boolean }

export function importYoutubeSync(db: Db, s: Scope, raw: unknown, nowIso: string): ImportResult {
  const doc = YtAnalyticsSyncSchema.parse(raw);
  const runId = `yts-${digest([doc.channelId, doc.syncedAt, doc.startDate, doc.endDate]).slice(0, 16)}`;
  return db.tx(() => {
    const bound = boundChannel(db, s);
    if (bound && bound !== doc.channelId) throw new AppError('SCOPE_VIOLATION', `this scope holds YouTube channel ${bound}; refusing data of ${doc.channelId} (no cross-channel mixing)`);
    const authAge = Date.parse(nowIso) - Date.parse(doc.authorizationCheckedAt);
    if (authAge >= YT_AUTHORIZATION_RECHECK.maxDays * DAYMS) throw new AppError('CONFLICT', `authorization of this sync was last checked ${doc.authorizationCheckedAt}, ${YT_AUTHORIZATION_RECHECK.maxDays}+ days ago (III.E.4.b); not imported. Owner: yt-analytics-sync again`);
    const rv = lastRevocation(db, s, doc.channelId);
    if (rv && doc.syncedAt <= rv) throw new AppError('CONFLICT', `sync from ${doc.syncedAt} predates the revocation at ${rv}; not imported`);
    if (db.get('SELECT 1 AS x FROM yt_sync_runs WHERE workspace_id=? AND channel_id=? AND id=?', [s.ws, s.ch, runId])) {
      return { runId, ytChannel: doc.channelId, inserted: 0, unchanged: 0, revised: 0, duplicateRun: true };
    }
    const c = upsert(db, s, doc.channelId, 'API', runId, doc.syncedAt, syncRows(doc));
    const reports = doc.reports.map((r) => ({ id: r.id, videoId: r.videoId, status: r.status, rows: r.rows.length, reason: r.reason, ...(r.pages === undefined ? {} : { pages: r.pages, truncated: r.truncated ?? false }) }));
    db.run('INSERT INTO yt_sync_runs(workspace_id, channel_id, id, yt_channel, source, synced_at, start_date, end_date, authorization_checked_at, requests, stopped_early, reports_json, imported_at, inserted, unchanged, revised) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [s.ws, s.ch, runId, doc.channelId, 'API', doc.syncedAt, doc.startDate, doc.endDate, doc.authorizationCheckedAt, doc.requests, doc.stoppedEarly, JSON.stringify(reports), nowIso, c.inserted, c.unchanged, c.revised]);
    return { runId, ytChannel: doc.channelId, ...c, duplicateRun: false };
  });
}

/** III.D.2: deletes every API-sourced value and run of that YouTube channel in this scope and records the purge. */
export function applyYoutubeRevocation(db: Db, s: Scope, raw: unknown, nowIso: string): { rowsDeleted: number; runsDeleted: number } {
  const r: YtAnalyticsRevocation = YtAnalyticsRevocationSchema.parse(raw);
  if ((r.workspaceId !== undefined && r.workspaceId !== s.ws) || (r.scopeChannelId !== undefined && r.scopeChannelId !== s.ch)) throw new AppError('SCOPE_VIOLATION', `revocation written for ${r.workspaceId}/${r.scopeChannelId}, not this scope`);
  return db.tx(() => {
    const prev = db.get('SELECT 1 AS x FROM yt_revocations WHERE workspace_id=? AND channel_id=? AND yt_channel=? AND revoked_at=?', [s.ws, s.ch, r.channelId, r.revokedAt]);
    if (prev) return { rowsDeleted: 0, runsDeleted: 0 };
    const rowsDeleted = db.run(`DELETE FROM yt_values WHERE workspace_id=? AND channel_id=? AND yt_channel=? AND source='API'`, [s.ws, s.ch, r.channelId]).changes;
    const runsDeleted = db.run(`DELETE FROM yt_sync_runs WHERE workspace_id=? AND channel_id=? AND yt_channel=? AND source='API'`, [s.ws, s.ch, r.channelId]).changes;
    db.run('INSERT INTO yt_revocations(workspace_id, channel_id, yt_channel, revoked_at, purged_at, rows_deleted, runs_deleted) VALUES (?,?,?,?,?,?,?)', [s.ws, s.ch, r.channelId, r.revokedAt, nowIso, rowsDeleted, runsDeleted]);
    return { rowsDeleted, runsDeleted };
  });
}

/**
 * III.E.4.b retention: API-sourced values may be kept only while the authorization is re-checked at least every 30
 * days. When the newest re-check of a YouTube channel is 30+ days old, every API value and run of that channel in this
 * scope is deleted and the purge is recorded. Idempotent; owner CSV imports are kept. This also bounds a revocation made
 * in Google's own settings (III.D.2, 30 days), which the publisher sees only as a failed refresh.
 */
export function enforceYoutubeRetention(db: Db, s: Scope, nowIso: string): Array<{ ytChannel: string; authorizationCheckedAt: string; rowsDeleted: number; runsDeleted: number }> {
  const chans = db.all<{ yt_channel: string; auth: string | null }>(`SELECT yt_channel, MAX(authorization_checked_at) AS auth FROM yt_sync_runs WHERE workspace_id=? AND channel_id=? AND source='API' GROUP BY yt_channel`, [s.ws, s.ch]);
  const out: Array<{ ytChannel: string; authorizationCheckedAt: string; rowsDeleted: number; runsDeleted: number }> = [];
  for (const c of chans) {
    const auth = c.auth ?? '1970-01-01T00:00:00.000Z';
    if (Date.parse(nowIso) - Date.parse(auth) < YT_AUTHORIZATION_RECHECK.maxDays * DAYMS) continue;
    out.push(db.tx(() => {
      const rowsDeleted = db.run(`DELETE FROM yt_values WHERE workspace_id=? AND channel_id=? AND yt_channel=? AND source='API'`, [s.ws, s.ch, c.yt_channel]).changes;
      const runsDeleted = db.run(`DELETE FROM yt_sync_runs WHERE workspace_id=? AND channel_id=? AND yt_channel=? AND source='API'`, [s.ws, s.ch, c.yt_channel]).changes;
      db.run('INSERT OR IGNORE INTO yt_retention_purges(workspace_id, channel_id, yt_channel, authorization_checked_at, purged_at, rows_deleted, runs_deleted) VALUES (?,?,?,?,?,?,?)', [s.ws, s.ch, c.yt_channel, auth, nowIso, rowsDeleted, runsDeleted]);
      return { ytChannel: c.yt_channel, authorizationCheckedAt: auth, rowsDeleted, runsDeleted };
    }));
  }
  return out;
}

// ---------- owner CSV import (YouTube Studio "Table data.csv", date rows) ----------
const STUDIO_COLS: Record<string, string> = {
  views: 'views', 'engaged views': 'engagedViews', 'watch time (hours)': 'watchTimeHours', 'average view duration': 'averageViewDuration',
  'average percentage viewed (%)': 'averageViewPercentage', subscribers: 'subscribersNet', likes: 'likes', comments: 'comments', shares: 'shares',
  impressions: 'impressions', 'impressions click-through rate (%)': 'impressionsCtrPercent',
};
function csvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}
function studioNumber(metric: string, v: string): number | null {
  if (v === '') return null;
  if (metric === 'averageViewDuration' && /^\d{1,2}:\d{2}(:\d{2})?$/.test(v)) return v.split(':').map(Number).reduce((a, b) => a * 60 + b, 0);
  const n = Number(v.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Imports date rows (`Date` column, YYYY-MM-DD) of a Studio export. The Total row and unknown columns are reported, not stored. */
export function importStudioCsv(db: Db, s: Scope, o: { ytChannel: string; csv: string; nowIso: string }): ImportResult & { ignoredColumns: string[]; skippedRows: number } {
  if (!/^UC[A-Za-z0-9_-]{22}$/.test(o.ytChannel)) throw new AppError('VALIDATION_FAILED', 'ytChannel must be a UC… channel id');
  if (o.csv.length > 2_000_000) throw new AppError('VALIDATION_FAILED', 'CSV larger than 2 MB');
  const lines = o.csv.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const head = csvLine(lines[0] ?? '').map((h) => h.toLowerCase());
  const di = head.indexOf('date');
  if (di < 0) throw new AppError('VALIDATION_FAILED', 'CSV has no Date column (export the "Date" table in YouTube Studio)');
  const cols = head.map((h, i) => ({ i, metric: STUDIO_COLS[h] ?? null, h }));
  const rows: Row[] = [];
  let skipped = 0;
  for (const l of lines.slice(1)) {
    const c = csvLine(l);
    const d = c[di] ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { skipped++; continue; }
    for (const col of cols) {
      if (!col.metric) continue;
      const v = studioNumber(col.metric, c[col.i] ?? '');
      if (v !== null) rows.push({ report: 'studio-day', metric: col.metric, dim: 'day', dimValue: d, ps: d, pe: d, value: v });
    }
  }
  const runId = `ytcsv-${digest([o.ytChannel, o.csv]).slice(0, 16)}`;
  return db.tx(() => {
    const bound = boundChannel(db, s);
    if (bound && bound !== o.ytChannel) throw new AppError('SCOPE_VIOLATION', `this scope holds YouTube channel ${bound}`);
    if (db.get('SELECT 1 AS x FROM yt_sync_runs WHERE workspace_id=? AND channel_id=? AND id=?', [s.ws, s.ch, runId])) {
      return { runId, ytChannel: o.ytChannel, inserted: 0, unchanged: 0, revised: 0, duplicateRun: true, ignoredColumns: [], skippedRows: skipped };
    }
    const c = upsert(db, s, o.ytChannel, 'MANUAL_IMPORT', runId, o.nowIso, rows);
    const days = [...new Set(rows.map((r) => r.ps))].sort();
    db.run('INSERT INTO yt_sync_runs(workspace_id, channel_id, id, yt_channel, source, synced_at, start_date, end_date, authorization_checked_at, requests, stopped_early, reports_json, imported_at, inserted, unchanged, revised) VALUES (?,?,?,?,?,?,?,?,NULL,0,NULL,?,?,?,?,?)',
      [s.ws, s.ch, runId, o.ytChannel, 'MANUAL_IMPORT', o.nowIso, days[0] ?? '', days.at(-1) ?? '', JSON.stringify([{ id: 'studio-day', status: rows.length ? 'OK' : 'EMPTY', rows: rows.length }]), o.nowIso, c.inserted, c.unchanged, c.revised]);
    return { runId, ytChannel: o.ytChannel, ...c, duplicateRun: false, ignoredColumns: cols.filter((x) => !x.metric && x.i !== di).map((x) => x.h).slice(0, 20), skippedRows: skipped };
  });
}

// ---------- read-only status (dashboard / CLI / MCP) ----------
const allForbidden = (r: Record<string, unknown>) => {
  const reps = JSON.parse(String(r.reports_json)) as Array<{ status: string }>;
  return reps.length > 0 && reps.every((x) => x.status === 'FORBIDDEN');
};
export type YoutubeAnalyticsState = 'NOT_CONNECTED' | 'REVOKED' | 'AUTHORIZATION_EXPIRED' | 'ACCESS_BLOCKED' | 'INSUFFICIENT_DATA' | 'STALE' | 'OK';
/** Whether the live API path has answered (independent of whether there is enough data to learn from). */
export type YoutubeAnalyticsLive = 'VERIFIED' | 'ACCESS_BLOCKED' | 'NOT_VERIFIED' | 'REVOKED' | 'AUTHORIZATION_EXPIRED' | 'NOT_CONNECTED';
export type YoutubeAnalyticsDataStatus = 'AVAILABLE' | 'INSUFFICIENT_DATA' | 'NO_DATA';

export function youtubeAnalyticsStatus(db: Db, s: Scope, nowIso: string) {
  const runs = db.all<Record<string, string | number | null>>('SELECT * FROM yt_sync_runs WHERE workspace_id=? AND channel_id=? ORDER BY synced_at DESC LIMIT 20', [s.ws, s.ch]);
  const rev = db.get<{ yt_channel: string; revoked_at: string; purged_at: string; rows_deleted: number }>('SELECT * FROM yt_revocations WHERE workspace_id=? AND channel_id=? ORDER BY revoked_at DESC LIMIT 1', [s.ws, s.ch]) ?? null;
  const api = runs.filter((r) => r.source === 'API');
  const last = api[0] ?? null;
  const ok = (r: Record<string, unknown>) => (JSON.parse(String(r.reports_json)) as Array<{ status: string }>).some((x) => x.status === 'OK');
  const purge = db.get<{ yt_channel: string; authorization_checked_at: string; purged_at: string; rows_deleted: number }>('SELECT * FROM yt_retention_purges WHERE workspace_id=? AND channel_id=? ORDER BY purged_at DESC LIMIT 1', [s.ws, s.ch]) ?? null;
  const authAtLast = last?.authorization_checked_at ? String(last.authorization_checked_at) : null;
  const authAge = authAtLast ? (Date.parse(nowIso) - Date.parse(authAtLast)) / DAYMS : null;
  let state: YoutubeAnalyticsState;
  let reason: string;
  if (!last && purge && (!rev || purge.purged_at > rev.purged_at)) { state = 'AUTHORIZATION_EXPIRED'; reason = `authorization not re-checked since ${purge.authorization_checked_at} (${YT_AUTHORIZATION_RECHECK.maxDays}-day rule, III.E.4.b); API data deleted ${purge.purged_at} (${purge.rows_deleted} values). Owner: yt-analytics-sync`; }
  else if (last && authAge !== null && authAge >= YT_AUTHORIZATION_RECHECK.maxDays) { state = 'AUTHORIZATION_EXPIRED'; reason = `authorization last checked ${authAtLast}, ${YT_AUTHORIZATION_RECHECK.maxDays}+ days ago; stored API data is deleted on the next retention check. Owner: yt-analytics-sync`; }
  else if (!last && rev) { state = 'REVOKED'; reason = `analytics access revoked ${rev.revoked_at}; API data deleted ${rev.purged_at} (${rev.rows_deleted} values)`; }
  else if (!last) { state = 'NOT_CONNECTED'; reason = 'no analytics sync imported yet (owner: yt-analytics-connect, then yt-analytics-sync)'; }
  else if (allForbidden(last)) {
    // Google refused every report of the latest sync: that is an access problem, not missing data, and is shown as such
    const why = [...new Set((JSON.parse(String(last.reports_json)) as Array<{ reason?: string | null }>).map((x) => x.reason ?? 'HTTP_403'))].join(', ');
    state = 'ACCESS_BLOCKED';
    reason = `every report of the latest sync was refused (${why})${/accessNotConfigured/.test(why) ? '; owner: enable the YouTube Analytics API in the OAuth client\'s Google Cloud project, then run yt-analytics-sync again' : ''}`;
  }
  else if (!api.some(ok)) { state = 'INSUFFICIENT_DATA'; reason = `no report returned rows yet (data settle ${YT_ANALYTICS_SETTLE_DAYS} days; new channels and Shorts may stay below YouTube privacy thresholds)`; }
  else if (Date.parse(nowIso) - Date.parse(String(last.synced_at)) > 7 * DAYMS) { state = 'STALE'; reason = `last sync ${last.synced_at} is older than 7 days`; }
  else { state = 'OK'; reason = 'raw YouTube Analytics values; no derived metrics'; }
  const authAt = authAtLast;
  const authAgeDays = authAge === null ? null : Math.floor(authAge);
  const authState = authAge === null ? null : authAge >= YT_AUTHORIZATION_RECHECK.maxDays ? 'EXPIRED' : authAge >= YT_AUTHORIZATION_RECHECK.warnDays ? 'RECHECK_DUE' : 'OK';
  const answered = api.some((r) => (JSON.parse(String(r.reports_json)) as Array<{ status: string }>).some((x) => x.status === 'OK' || x.status === 'EMPTY'));
  const analyticsLive: YoutubeAnalyticsLive = state === 'AUTHORIZATION_EXPIRED' ? 'AUTHORIZATION_EXPIRED' : answered ? 'VERIFIED' : last ? (allForbidden(last) ? 'ACCESS_BLOCKED' : 'NOT_VERIFIED') : rev ? 'REVOKED' : 'NOT_CONNECTED';
  const syncAgeDays = last ? (Date.parse(nowIso) - Date.parse(String(last.synced_at))) / DAYMS : null;
  const yc = last ? String(last.yt_channel) : null;
  const perVideo = yc
    ? db.all<{ dim_value: string; metric: string; value: number; period_start: string; period_end: string }>(`SELECT dim_value, metric, value, period_start, period_end FROM yt_values WHERE workspace_id=? AND channel_id=? AND yt_channel=? AND source='API' AND report='video' AND period_end = (SELECT MAX(period_end) FROM yt_values WHERE workspace_id=? AND channel_id=? AND yt_channel=? AND report='video') ORDER BY dim_value, metric`, [s.ws, s.ch, yc, s.ws, s.ch, yc])
    : [];
  const videos: Record<string, Record<string, number>> = {};
  for (const r of perVideo) (videos[r.dim_value] ??= {})[r.metric] = r.value;
  const counts = yc ? db.all<{ report: string; n: number; latest: string }>(`SELECT report, COUNT(*) AS n, MAX(period_end) AS latest FROM yt_values WHERE workspace_id=? AND channel_id=? AND yt_channel=? GROUP BY report ORDER BY report`, [s.ws, s.ch, yc]) : [];
  const dataStatus: YoutubeAnalyticsDataStatus = Object.keys(videos).length ? 'AVAILABLE' : last ? 'INSUFFICIENT_DATA' : 'NO_DATA';
  return {
    state,
    reason,
    /** A6: the live API path and the data are reported separately (a working API with no per-video rows is VERIFIED + INSUFFICIENT_DATA) */
    analyticsLive,
    dataStatus,
    dataReason: dataStatus === 'AVAILABLE' ? 'per-video raw values present' : dataStatus === 'INSUFFICIENT_DATA' ? `no per-video rows yet (data settle ${YT_ANALYTICS_SETTLE_DAYS} days; private, new or below-threshold videos return none); channel totals are not per-video evidence` : 'no API data stored',
    freshness: { state: syncAgeDays === null ? null : syncAgeDays > 7 ? 'STALE' : 'FRESH', lastSyncAgeDays: syncAgeDays === null ? null : Math.floor(syncAgeDays), staleAfterDays: 7 },
    youtubeChannelId: yc,
    lastSync: last ? { at: last.synced_at, window: `${last.start_date}..${last.end_date}`, requests: last.requests, stoppedEarly: last.stopped_early, reports: JSON.parse(String(last.reports_json)) } : null,
    authorization: { checkedAt: authAt, ageDays: authAgeDays, state: authState, recheckDue: authState === null ? null : authState !== 'OK', warnDays: YT_AUTHORIZATION_RECHECK.warnDays, maxDays: YT_AUTHORIZATION_RECHECK.maxDays },
    videos: { window: perVideo[0] ? `${perVideo[0].period_start}..${perVideo[0].period_end}` : null, byVideo: videos },
    stored: counts,
    manualImports: runs.filter((r) => r.source === 'MANUAL_IMPORT').map((r) => ({ id: r.id, days: `${r.start_date}..${r.end_date}`, values: r.inserted })),
    revenue: { state: 'NOT_AVAILABLE', reason: 'monetary analytics scope not requested; no YouTube Partner Program evidence; never estimated' },
    definitions: { views: YT_METRIC_DEFINITIONS['views'], engagedViews: YT_METRIC_DEFINITIONS['engagedViews'] },
    revocation: rev,
    retentionPurge: purge,
  };
}
