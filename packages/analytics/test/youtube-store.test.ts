import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scope } from '@wr/storage';
import { applyYoutubeRevocation, enforceYoutubeRetention, importStudioCsv, importYoutubeSync, openAnalyticsStore, youtubeAnalyticsStatus } from '../src/index.ts';

const CH = 'UCabcdefghijklmnopqrstuv';
const OTHER = 'UCzzzzzzzzzzzzzzzzzzzzzz';
const S = scope('wr01', 'yt');
const NOW = '2026-12-07T10:00:00.000Z';

function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-ytstore-'));
  const db = openAnalyticsStore(path.join(dir, 'analytics.db'));
  return { db, done: () => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const skipped = (id: string) => ({ id, videoId: null, status: 'SKIPPED', columns: [], rows: [], reason: 'NOT_RUN: x' });
function doc(o: { syncedAt?: string; channelId?: string; dayRows?: Array<[string, number, number]>; video?: Array<[string, number]> } = {}) {
  return {
    schemaVersion: 'wr.yt-analytics-sync/1', channelId: o.channelId ?? CH, syncedAt: o.syncedAt ?? NOW, startDate: '2026-11-07', endDate: '2026-12-04', authorizationCheckedAt: o.syncedAt ?? NOW, requests: 2, stoppedEarly: null,
    reports: [
      o.dayRows ? { id: 'day', videoId: null, status: 'OK', columns: ['day', 'views', 'engagedViews'], rows: o.dayRows, reason: null } : { id: 'day', videoId: null, status: 'EMPTY', columns: ['day', 'views', 'engagedViews'], rows: [], reason: 'NO_ROWS' },
      o.video ? { id: 'video', videoId: null, status: 'OK', columns: ['video', 'views'], rows: o.video, reason: null } : skipped('video'),
      { id: 'ageGender', videoId: null, status: 'OK', columns: ['ageGroup', 'gender', 'viewerPercentage'], rows: [['age25-34', 'male', 60.5]], reason: null },
      { id: 'retention', videoId: 'lX3_A7Sisuw', status: 'OK', columns: ['elapsedVideoTimeRatio', 'audienceWatchRatio'], rows: [[0.01, 1.2], [0.5, 0.4]], reason: null },
    ],
  };
}

describe('A6 YouTube analytics store', () => {
  it('no data: NOT_CONNECTED; empty sync: INSUFFICIENT_DATA with a reason (never zero); revenue NOT_AVAILABLE', () => {
    const { db, done } = store();
    try {
      expect(youtubeAnalyticsStatus(db, S, NOW)).toMatchObject({ state: 'NOT_CONNECTED', revenue: { state: 'NOT_AVAILABLE' } });
      const empty = { ...doc(), reports: [doc().reports[0]] };
      importYoutubeSync(db, S, empty, NOW);
      const st = youtubeAnalyticsStatus(db, S, NOW);
      expect(st.state).toBe('INSUFFICIENT_DATA');
      expect(st.reason).toMatch(/settle/);
      expect(st.videos.byVideo).toEqual({});
    } finally { done(); }
  });

  it('every report refused (403 accessNotConfigured): ACCESS_BLOCKED with the reason and the owner fix, not INSUFFICIENT_DATA; a later good sync is OK', () => {
    const { db, done } = store();
    try {
      const refused = (id: string) => ({ id, videoId: null, status: 'FORBIDDEN', columns: [], rows: [], reason: 'HTTP_403:accessNotConfigured' });
      importYoutubeSync(db, S, { ...doc({ syncedAt: '2026-12-07T08:00:00.000Z' }), reports: [refused('day'), refused('video')] }, NOW);
      const st = youtubeAnalyticsStatus(db, S, NOW);
      expect(st.state).toBe('ACCESS_BLOCKED');
      expect(st.reason).toMatch(/accessNotConfigured.*enable the YouTube Analytics API/);
      expect(st.videos.byVideo).toEqual({});
      importYoutubeSync(db, S, doc({ dayRows: [['2026-12-04', 3, 2]] }), NOW);
      expect(youtubeAnalyticsStatus(db, S, NOW).state).toBe('OK');
    } finally { done(); }
  });

  it('imports raw rows per report; re-import is a no-op; a revised number is updated and counted', () => {
    const { db, done } = store();
    try {
      const r1 = importYoutubeSync(db, S, doc({ dayRows: [['2026-12-04', 3, 2]], video: [['lX3_A7Sisuw', 3]] }), NOW);
      expect(r1).toMatchObject({ inserted: 6, duplicateRun: false });
      expect(importYoutubeSync(db, S, doc({ dayRows: [['2026-12-04', 3, 2]], video: [['lX3_A7Sisuw', 3]] }), NOW).duplicateRun).toBe(true);
      const r2 = importYoutubeSync(db, S, doc({ syncedAt: '2026-12-08T10:00:00.000Z', dayRows: [['2026-12-04', 4, 2]], video: [['lX3_A7Sisuw', 4]] }), NOW);
      expect(r2).toMatchObject({ revised: 2, unchanged: 4, inserted: 0 });
      const st = youtubeAnalyticsStatus(db, S, '2026-12-08T11:00:00.000Z');
      expect(st.state).toBe('OK');
      expect(st.videos.byVideo).toEqual({ lX3_A7Sisuw: { views: 4 } });
      expect(st.definitions.views).toMatch(/Shorts/);
      const ag = db.get<{ dim_value: string; value: number }>(`SELECT dim_value, value FROM yt_values WHERE report='ageGender'`)!;
      expect(ag).toEqual({ dim_value: 'age25-34/male', value: 60.5 });
      expect(db.all<{ dim_value: string }>(`SELECT dim_value FROM yt_values WHERE report='retention' ORDER BY dim_value`).map((r) => r.dim_value)).toEqual(['lX3_A7Sisuw@0.01', 'lX3_A7Sisuw@0.50']);
    } finally { done(); }
  });

  it('refuses data of another YouTube channel in the same scope (no cross-channel mixing)', () => {
    const { db, done } = store();
    try {
      importYoutubeSync(db, S, doc({ dayRows: [['2026-12-04', 3, 2]] }), NOW);
      expect(() => importYoutubeSync(db, S, doc({ channelId: OTHER, syncedAt: '2026-12-08T00:00:00.000Z' }), NOW)).toThrow(/cross-channel/);
      expect(() => importStudioCsv(db, S, { ytChannel: OTHER, csv: 'Date,Views\n2026-12-04,1\n', nowIso: NOW })).toThrow(/holds YouTube channel/);
    } finally { done(); }
  });

  it('revocation deletes API data, keeps owner CSV imports, and blocks older syncs', () => {
    const { db, done } = store();
    try {
      importYoutubeSync(db, S, doc({ dayRows: [['2026-12-04', 3, 2]] }), NOW);
      importStudioCsv(db, S, { ytChannel: CH, csv: 'Date,Views,Watch time (hours),Average view duration\nTotal,9,1,0:10\n2026-12-04,3,0.1,0:09\n', nowIso: NOW });
      const r = applyYoutubeRevocation(db, S, { schemaVersion: 'wr.yt-analytics-revocation/1', channelId: CH, revokedAt: '2026-12-07T12:00:00.000Z', revoke: 'OWNER_DISCONNECT' }, '2026-12-07T12:01:00.000Z');
      expect(r.rowsDeleted).toBeGreaterThan(0);
      expect(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM yt_values WHERE source='API'`)!.n).toBe(0);
      expect(db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM yt_values WHERE source='MANUAL_IMPORT'`)!.n).toBe(3);
      expect(() => importYoutubeSync(db, S, doc({ dayRows: [['2026-12-04', 3, 2]] }), NOW)).toThrow(/predates the revocation/);
      expect(youtubeAnalyticsStatus(db, S, NOW).state).toBe('REVOKED');
    } finally { done(); }
  });

  it('Studio CSV: date rows only, h:mm:ss parsed, unknown columns reported, Total row skipped', () => {
    const { db, done } = store();
    try {
      const r = importStudioCsv(db, S, { ytChannel: CH, csv: '﻿Date,Views,Average view duration,Mystery\nTotal,5,0:20,1\n2026-12-04,"1,234",1:02:03,1\n', nowIso: NOW });
      expect(r).toMatchObject({ inserted: 2, skippedRows: 1, ignoredColumns: ['mystery'] });
      const v = db.all<{ metric: string; value: number }>(`SELECT metric, value FROM yt_values ORDER BY metric`);
      expect(v).toEqual([{ metric: 'averageViewDuration', value: 3723 }, { metric: 'views', value: 1234 }]);
      expect(() => importStudioCsv(db, S, { ytChannel: CH, csv: 'Views\n1\n', nowIso: NOW })).toThrow(/no Date column/);
    } finally { done(); }
  });
});

describe('A6 analytics status split and 30-day authorization retention', () => {
  const at = (days: number) => new Date(Date.parse(NOW) + days * 86_400_000).toISOString();
  it('a working API with only channel totals is VERIFIED + INSUFFICIENT_DATA; per-video rows make the data AVAILABLE', () => {
    const { db, done } = store();
    try {
      importYoutubeSync(db, S, doc({ dayRows: [['2026-12-04', 0, 0]] }), NOW);
      const a = youtubeAnalyticsStatus(db, S, NOW);
      expect(a).toMatchObject({ analyticsLive: 'VERIFIED', dataStatus: 'INSUFFICIENT_DATA', freshness: { state: 'FRESH', lastSyncAgeDays: 0 }, authorization: { state: 'OK', recheckDue: false } });
      expect(a.dataReason).toMatch(/channel totals are not per-video evidence/);
      importYoutubeSync(db, S, doc({ syncedAt: at(1), video: [['lX3_A7Sisuw', 5]] }), at(1));
      expect(youtubeAnalyticsStatus(db, S, at(1))).toMatchObject({ analyticsLive: 'VERIFIED', dataStatus: 'AVAILABLE' });
      expect(youtubeAnalyticsStatus(db, S, at(9)).freshness.state).toBe('STALE');
      expect(youtubeAnalyticsStatus(db, S, at(27)).authorization).toMatchObject({ state: 'RECHECK_DUE', recheckDue: true });
    } finally { done(); }
  });

  it('30 days without an authorization re-check: AUTHORIZATION_EXPIRED, API values deleted once (CSV kept), stale syncs refused, a fresh sync restores', () => {
    const { db, done } = store();
    try {
      importYoutubeSync(db, S, doc({ video: [['lX3_A7Sisuw', 5]] }), NOW);
      importStudioCsv(db, S, { ytChannel: CH, csv: 'Date,Views\n2026-12-01,4\n', nowIso: NOW });
      expect(enforceYoutubeRetention(db, S, at(29))).toEqual([]);
      expect(youtubeAnalyticsStatus(db, S, at(30))).toMatchObject({ state: 'AUTHORIZATION_EXPIRED', analyticsLive: 'AUTHORIZATION_EXPIRED', authorization: { state: 'EXPIRED' } });
      const p = enforceYoutubeRetention(db, S, at(30));
      expect(p).toHaveLength(1);
      expect(p[0]!.rowsDeleted).toBeGreaterThan(0);
      expect(enforceYoutubeRetention(db, S, at(31))).toEqual([]); // idempotent
      const st = youtubeAnalyticsStatus(db, S, at(30));
      expect(st.state).toBe('AUTHORIZATION_EXPIRED');
      expect(st.reason).toMatch(/III\.E\.4\.b/);
      expect(st.manualImports).toHaveLength(1);
      expect(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM yt_values WHERE source='API'")!.n).toBe(0);
      expect(() => importYoutubeSync(db, S, doc({ syncedAt: NOW, video: [['lX3_A7Sisuw', 9]] }), at(30))).toThrow(/30\+ days ago/);
      importYoutubeSync(db, S, doc({ syncedAt: at(30), video: [['lX3_A7Sisuw', 9]] }), at(30));
      expect(youtubeAnalyticsStatus(db, S, at(30))).toMatchObject({ state: 'OK', dataStatus: 'AVAILABLE', authorization: { state: 'OK' } });
    } finally { done(); }
  });
});
