import { AppError, digest, MetricSnapshotSchema, type MetricSnapshot, type Platform } from '@wr/contracts';
import type { Db, Scope } from '@wr/storage';

type R = Record<string, string | number | null>;

/** Identity of a snapshot (used to detect duplicate imports). */
export function snapshotIdentity(m: Omit<MetricSnapshot, 'id' | 'value' | 'reason' | 'retrievedAt' | 'definition'>): string {
  return digest({ ws: m.workspaceId, ch: m.channelId, p: m.platform, a: m.accountId, c: m.contentId, metric: m.metric, dim: m.dimension, dv: m.dimensionValue, ps: m.periodStart, pe: m.periodEnd, src: m.source });
}

/**
 * Store a snapshot. Channel/account scope is enforced (composite FK + explicit check). Same identity + same value ->
 * idempotent; same identity + different value -> CONFLICT (no silent overwrite). null + reason, never fake zero.
 */
export function importSnapshot(db: Db, s: Scope, raw: MetricSnapshot): { inserted: boolean } {
  const m = MetricSnapshotSchema.parse(raw);
  if (m.workspaceId !== s.ws || m.channelId !== s.ch) throw new AppError('SCOPE_VIOLATION', 'snapshot belongs to another channel');
  const acc = db.get('SELECT 1 AS x FROM accounts WHERE workspace_id = ? AND channel_id = ? AND id = ? AND platform = ?', [s.ws, s.ch, m.accountId, m.platform]);
  if (!acc) throw new AppError('SCOPE_VIOLATION', 'account is not a member of this channel/platform');
  const key = snapshotIdentity(m);
  return db.tx(() => {
    const cur = db.get<R>('SELECT value, reason FROM metric_snapshots WHERE workspace_id = ? AND channel_id = ? AND identity_key = ?', [s.ws, s.ch, key]);
    if (cur) {
      if (cur.value === m.value && cur.reason === m.reason) return { inserted: false };
      throw new AppError('CONFLICT', 'a different value already exists for this snapshot identity');
    }
    // Same id, different identity: refuse explicitly (A1-BUG-05) instead of surfacing a raw constraint error.
    if (db.get('SELECT 1 AS x FROM metric_snapshots WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, m.id])) {
      throw new AppError('CONFLICT', 'snapshot id already used by a different snapshot identity');
    }
    db.run(
      `INSERT INTO metric_snapshots(workspace_id, channel_id, id, identity_key, platform, account_id, content_id, metric, definition, value, reason, dimension, dimension_value, period_start, period_end, source, retrieved_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [s.ws, s.ch, m.id, key, m.platform, m.accountId, m.contentId, m.metric, m.definition, m.value, m.reason, m.dimension, m.dimensionValue, m.periodStart, m.periodEnd, m.source, m.retrievedAt],
    );
    return { inserted: true };
  });
}

export function listSnapshots(db: Db, s: Scope, contentId?: string): MetricSnapshot[] {
  return db
    .all<R>('SELECT * FROM metric_snapshots WHERE workspace_id = ? AND channel_id = ? AND (? IS NULL OR content_id = ?) ORDER BY platform, metric, dimension, dimension_value', [s.ws, s.ch, contentId ?? null, contentId ?? null])
    .map((r) => ({
      workspaceId: String(r.workspace_id), channelId: String(r.channel_id), id: String(r.id), platform: r.platform as Platform, accountId: String(r.account_id), contentId: (r.content_id as string) ?? null,
      metric: String(r.metric), definition: String(r.definition), value: r.value === null ? null : Number(r.value), reason: (r.reason as string) ?? null, dimension: r.dimension as MetricSnapshot['dimension'],
      dimensionValue: (r.dimension_value as string) ?? null, periodStart: String(r.period_start), periodEnd: String(r.period_end), source: r.source as MetricSnapshot['source'], retrievedAt: String(r.retrieved_at),
    }));
}

/**
 * MOCK analytics (A6 does the real thing). Platform-native metric names with definitions; country and age/gender are
 * SEPARATE distributions (never joined into "US 25-44"); revenue is null + reason, never invented.
 */
export function mockSnapshots(s: Scope, args: { platform: Platform; accountId: string; contentId: string; periodStart: string; periodEnd: string; nowIso: string; seed: string }): MetricSnapshot[] {
  const n = parseInt(digest(args.seed).slice(0, 4), 16) % 900 + 100;
  const base = { workspaceId: s.ws, channelId: s.ch, platform: args.platform, accountId: args.accountId, contentId: args.contentId, periodStart: args.periodStart, periodEnd: args.periodEnd, source: 'MOCK' as const, retrievedAt: args.nowIso };
  const mk = (i: number, metric: string, definition: string, value: number | null, reason: string | null, dimension: MetricSnapshot['dimension'] = 'total', dimensionValue: string | null = null): MetricSnapshot => ({ ...base, id: `m-${digest([args.seed, i, args.periodStart, args.periodEnd]).slice(0, 16)}`, metric, definition, value, reason, dimension, dimensionValue });
  const views = args.platform === 'youtube' ? 'views' : args.platform === 'facebook' ? 'reel_plays' : 'video_views';
  return [
    mk(1, views, `MOCK platform-native ${views} (definition differs per platform)`, n, null),
    mk(2, 'estimated_revenue_usd', 'MOCK revenue', null, 'NOT_AVAILABLE: mock analytics never invents revenue (A6)'),
    mk(3, 'viewer_share', 'MOCK share of views by country', 0.6, null, 'country', 'US'),
    mk(4, 'viewer_share', 'MOCK share of views by age/gender (separate report, not joinable with country)', null, 'NOT_AVAILABLE_IN_FIXTURE', 'ageGender', 'age25-34'),
  ];
}
export * from './youtube-store.ts';
export * from './learning.ts';
