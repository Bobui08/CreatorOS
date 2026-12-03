import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ZodError } from 'zod';
import { AppError, type MetricSnapshot } from '@wr/contracts';
import { addAccount, createChannel, createWorkspace, FakeClock } from '@wr/core';
import { migrate, openDb, scope, type Db } from '@wr/storage';
import { WORK_REWIRED, FIXTURE_CHANNEL_B } from '@wr/testing';
import { importSnapshot, listSnapshots, mockSnapshots, snapshotIdentity } from '../src/index.ts';

const WS = 'ws-main';
const A = scope(WS, 'work-rewired');
const B = scope(WS, 'bep-nha-fixture');
let db: Db;

beforeEach(() => {
  db = openDb(':memory:');
  migrate(db);
  const clock = new FakeClock();
  createWorkspace(db, clock, WS, 'Main');
  createChannel(db, clock, WS, WORK_REWIRED.channel, WORK_REWIRED.brand);
  createChannel(db, clock, WS, FIXTURE_CHANNEL_B.channel, FIXTURE_CHANNEL_B.brand);
  addAccount(db, clock, A, { id: 'wr-yt', platform: 'youtube', displayName: 'WR YT', externalId: null, verification: 'FIXTURE' });
  addAccount(db, clock, A, { id: 'wr-fb', platform: 'facebook', displayName: 'WR FB', externalId: null, verification: 'FIXTURE' });
  addAccount(db, clock, B, { id: 'b-yt', platform: 'youtube', displayName: 'B YT', externalId: null, verification: 'FIXTURE' });
});
afterEach(() => db.close());

function snap(over: Partial<MetricSnapshot> = {}): MetricSnapshot {
  return {
    workspaceId: WS,
    channelId: 'work-rewired',
    id: 'm-1',
    platform: 'youtube',
    accountId: 'wr-yt',
    contentId: 'c-s-20261208',
    metric: 'views',
    definition: 'YouTube views (MOCK)',
    value: 120,
    reason: null,
    dimension: 'total',
    dimensionValue: null,
    periodStart: '2026-12-08T00:00:00.000Z',
    periodEnd: '2026-12-09T00:00:00.000Z',
    source: 'MOCK',
    retrievedAt: '2026-12-09T01:00:00.000Z',
    ...over,
  };
}
const rows = (s = A) => Number(db.get<{ n: number }>('SELECT count(*) AS n FROM metric_snapshots WHERE workspace_id = ? AND channel_id = ?', [s.ws, s.ch])!.n);
function errOf(fn: () => unknown): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  return undefined;
}

describe('A1-T19 analytics snapshots', () => {
  it('A1-T19-01 value XOR reason: null+reason and 0 are distinct and both valid', () => {
    expect(importSnapshot(db, A, snap({ id: 'm-zero', metric: 'likes', value: 0, reason: null }))).toEqual({ inserted: true });
    expect(importSnapshot(db, A, snap({ id: 'm-null', metric: 'estimated_revenue_usd', value: null, reason: 'NOT_AVAILABLE' }))).toEqual({ inserted: true });
    const got = Object.fromEntries(listSnapshots(db, A).map((m) => [m.metric, { value: m.value, reason: m.reason }]));
    expect(got.likes).toEqual({ value: 0, reason: null });
    expect(got.estimated_revenue_usd).toEqual({ value: null, reason: 'NOT_AVAILABLE' });
    expect(got.likes!.value).not.toBeNull(); // 0 is a real measured value, not "unknown"
  });

  it('A1-T19-02 value null without reason, and value plus reason, are rejected (schema and DB CHECK)', () => {
    expect(errOf(() => importSnapshot(db, A, snap({ value: null, reason: null })))).toBeInstanceOf(ZodError);
    expect(errOf(() => importSnapshot(db, A, snap({ value: 5, reason: 'also a reason' })))).toBeInstanceOf(ZodError);
    expect(rows()).toBe(0);
    // Defence in depth: even a direct INSERT cannot store null without a reason.
    expect(() =>
      db.run(
        `INSERT INTO metric_snapshots(workspace_id, channel_id, id, identity_key, platform, account_id, content_id, metric, definition, value, reason, dimension, dimension_value, period_start, period_end, source, retrieved_at)
         VALUES ('ws-main','work-rewired','m-raw','k','youtube','wr-yt',NULL,'views','d',NULL,NULL,'total',NULL,'2026-12-08T00:00:00.000Z','2026-12-09T00:00:00.000Z','MOCK','2026-12-09T00:00:00.000Z')`,
      ),
    ).toThrow(/CHECK constraint failed/);
    expect(rows()).toBe(0);
  });

  it('A1-T19-03 wrong channel / account / platform is rejected by the scope check', () => {
    // Snapshot claims channel B but is imported into channel A's scope.
    const e1 = errOf(() => importSnapshot(db, A, snap({ channelId: 'bep-nha-fixture', accountId: 'b-yt' })));
    expect(e1).toBeInstanceOf(AppError);
    expect((e1 as AppError).code).toBe('SCOPE_VIOLATION');
    expect((e1 as AppError).message).toBe('snapshot belongs to another channel');
    // Correct channel id, but the account belongs to channel B.
    const e2 = errOf(() => importSnapshot(db, A, snap({ accountId: 'b-yt' })));
    expect((e2 as AppError).code).toBe('SCOPE_VIOLATION');
    expect((e2 as AppError).message).toBe('account is not a member of this channel/platform');
    // Account of this channel, wrong platform.
    const e3 = errOf(() => importSnapshot(db, A, snap({ accountId: 'wr-fb', platform: 'youtube' })));
    expect((e3 as AppError).code).toBe('SCOPE_VIOLATION');
    // Other workspace.
    expect((errOf(() => importSnapshot(db, A, snap({ workspaceId: 'ws-other' }))) as AppError).code).toBe('SCOPE_VIOLATION');
    expect(rows(A)).toBe(0);
    expect(rows(B)).toBe(0);
    // The same snapshot is accepted in its own scope, and stays invisible from the other channel.
    expect(importSnapshot(db, B, snap({ channelId: 'bep-nha-fixture', accountId: 'b-yt' })).inserted).toBe(true);
    expect(listSnapshots(db, A)).toEqual([]);
    expect(listSnapshots(db, B).map((m) => m.accountId)).toEqual(['b-yt']);
  });

  it('A1-T19-04 duplicate identical import is idempotent; same identity with a different value -> CONFLICT', () => {
    expect(importSnapshot(db, A, snap())).toEqual({ inserted: true });
    expect(importSnapshot(db, A, snap())).toEqual({ inserted: false });
    // Different row id / retrieval time / definition text but the same identity and value: still the same snapshot.
    expect(importSnapshot(db, A, snap({ id: 'm-2', retrievedAt: '2026-12-10T00:00:00.000Z', definition: 'reworded' }))).toEqual({ inserted: false });
    expect(rows()).toBe(1);
    const e = errOf(() => importSnapshot(db, A, snap({ value: 121 })));
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).code).toBe('CONFLICT');
    // 0 vs null+reason on the same identity also conflict (never silently overwritten either way).
    expect((errOf(() => importSnapshot(db, A, snap({ value: null, reason: 'NOT_AVAILABLE' }))) as AppError).code).toBe('CONFLICT');
    expect(listSnapshots(db, A).map((m) => m.value)).toEqual([120]);
    // A different period is a different identity.
    expect(importSnapshot(db, A, snap({ id: 'm-3', periodStart: '2026-12-09T00:00:00.000Z', periodEnd: '2026-12-10T00:00:00.000Z', value: 7 }))).toEqual({ inserted: true });
    expect(rows()).toBe(2);
  });

  it('A1-T19-05 country and age-group reports are stored and queried separately, never merged', () => {
    const country = snap({ id: 'm-c-us', metric: 'viewer_share', value: 0.6, dimension: 'country', dimensionValue: 'US' });
    const countryVn = snap({ id: 'm-c-vn', metric: 'viewer_share', value: 0.1, dimension: 'country', dimensionValue: 'VN' });
    const age = snap({ id: 'm-a-2534', metric: 'viewer_share', value: 0.3, dimension: 'ageGender', dimensionValue: 'age25-34' });
    for (const m of [country, countryVn, age]) expect(importSnapshot(db, A, m).inserted).toBe(true);
    expect(new Set([country, countryVn, age].map((m) => snapshotIdentity(m))).size).toBe(3);
    const all = listSnapshots(db, A);
    expect(all).toHaveLength(3);
    const byDim = (d: string) => all.filter((m) => m.dimension === d).map((m) => [m.dimensionValue, m.value]);
    expect(byDim('country')).toEqual([['US', 0.6], ['VN', 0.1]]);
    expect(byDim('ageGender')).toEqual([['age25-34', 0.3]]);
    expect(byDim('total')).toEqual([]);
    // No cross-dimension row such as "US 25-34" exists, and the DB refuses a combined dimension kind.
    expect(all.some((m) => /US.*25|25.*US/.test(m.dimensionValue ?? ''))).toBe(false);
    expect(errOf(() => importSnapshot(db, A, snap({ id: 'm-x', dimension: 'countryAge' as never, dimensionValue: 'US|25-34' })))).toBeInstanceOf(ZodError);
    // Same value under the other dimension is a separate row, not a conflict.
    expect(importSnapshot(db, A, snap({ id: 'm-a-us', metric: 'viewer_share', value: 0.6, dimension: 'ageGender', dimensionValue: 'US' })).inserted).toBe(true);
    expect(rows()).toBe(4);
  });

  it('A1-T19-06 mock analytics keep country and age/gender separate and never invent revenue', () => {
    const ms = mockSnapshots(A, { platform: 'youtube', accountId: 'wr-yt', contentId: 'c-s-20261208', periodStart: '2026-12-08T00:00:00.000Z', periodEnd: '2026-12-09T00:00:00.000Z', nowIso: '2026-12-09T00:00:00.000Z', seed: 'seed-1' });
    for (const m of ms) importSnapshot(db, A, m);
    for (const m of ms) expect(importSnapshot(db, A, m)).toEqual({ inserted: false }); // re-import idempotent
    const got = listSnapshots(db, A);
    expect(got).toHaveLength(4);
    expect(got.find((m) => m.metric === 'estimated_revenue_usd')).toMatchObject({ value: null, reason: expect.stringMatching(/^NOT_AVAILABLE/) });
    expect(got.filter((m) => m.metric === 'viewer_share').map((m) => m.dimension).sort()).toEqual(['ageGender', 'country']);
  });
});

describe('A1-BUG-05 analytics re-measurement (shared logical job)', () => {
  it('mock snapshots of the same intent over two periods import side by side (distinct ids), re-import is idempotent', () => {
    const args = { platform: 'youtube' as const, accountId: 'wr-yt', contentId: 'c-s-20261208', seed: 'pi-1' };
    const p1 = mockSnapshots(A, { ...args, periodStart: '2026-12-08T00:00:00.000Z', periodEnd: '2026-12-08T00:00:00.000Z', nowIso: '2026-12-08T00:00:00.000Z' });
    const p2 = mockSnapshots(A, { ...args, periodStart: '2026-12-09T00:00:00.000Z', periodEnd: '2026-12-09T00:00:00.000Z', nowIso: '2026-12-09T00:00:00.000Z' });
    expect(new Set([...p1, ...p2].map((m) => m.id)).size).toBe(p1.length + p2.length);
    for (const m of [...p1, ...p2]) expect(importSnapshot(db, A, m).inserted).toBe(true);
    for (const m of p1) expect(importSnapshot(db, A, m).inserted).toBe(false);
  });
  it('an id reused by a different snapshot identity is refused with CONFLICT (not a raw constraint error)', () => {
    importSnapshot(db, A, snap());
    let err: unknown;
    try {
      importSnapshot(db, A, snap({ periodStart: '2026-12-10T00:00:00.000Z', periodEnd: '2026-12-10T00:00:00.000Z' }));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('CONFLICT');
  });
});
