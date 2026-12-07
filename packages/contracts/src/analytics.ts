/**
 * A6 S1-S3: YouTube Analytics contract shared by the publisher (which holds the read-only analytics grant and calls the
 * API) and the agent side (which imports the sanitized result). Only RAW API values cross the boundary: no derived
 * metrics (Developer Policies III.E.4.h), no tokens, no free text from the API except validated ids/codes.
 *
 * Definitions (YouTube Analytics revision history): since 2025-03-31 a Shorts `views` counts every start or replay;
 * `engagedViews` keeps the older definition. The two are always stored and shown with their own names.
 */
import { z } from 'zod';
import { IsoInstant } from './schemas.ts';

export const YT_ANALYTICS_SYNC_SCHEMA = 'wr.yt-analytics-sync/1' as const;
/** Data are "typically 48 to 72 hours" late; a sync only asks for days that should be settled. */
export const YT_ANALYTICS_SETTLE_DAYS = 3;
export const YT_ANALYTICS_LIMITS = { maxDays: 90, maxRowsPerReport: 500, maxRetentionVideos: 10, maxRequestsPerSync: 20, maxPagesPerReport: 3 } as const;
/**
 * Developer Policies III.E.4.b: authorized analytics may be kept longer than 30 days only while the client re-checks the
 * authorization at least every 30 days. `warnDays` shows RECHECK_DUE early; at `maxDays` the agent side deletes the
 * API-sourced values (AUTHORIZATION_EXPIRED). The same 30 days also covers a revocation made in Google's own settings
 * (III.D.2), which the publisher cannot tell apart from an expired refresh token.
 */
export const YT_AUTHORIZATION_RECHECK = { warnDays: 25, maxDays: 30 } as const;

const CORE = ['views', 'engagedViews', 'estimatedMinutesWatched', 'averageViewDuration', 'averageViewPercentage', 'likes', 'comments', 'shares', 'subscribersGained', 'subscribersLost'] as const;
export type YtReportId = 'day' | 'video' | 'country' | 'ageGender' | 'trafficSource' | 'device' | 'retention';
export interface YtReportSpec {
  id: YtReportId;
  /** reports.query `dimensions` */
  dimensions: string;
  metrics: readonly string[];
  sort?: string;
  maxResults?: number;
  /** one query per video id with filters=video==<id> */
  perVideo?: boolean;
  /** follow startIndex pages while a page is full (bounded by maxPagesPerReport, maxRowsPerReport and the request cap) */
  paged?: boolean;
  /** the metric_snapshots dimension the rows land in */
  dimension: 'day' | 'video' | 'country' | 'ageGender' | 'trafficSource' | 'device' | 'elapsedRatio';
}
export const YT_REPORTS: readonly YtReportSpec[] = [
  { id: 'day', dimensions: 'day', metrics: CORE, sort: 'day', dimension: 'day' },
  { id: 'video', dimensions: 'video', metrics: CORE, sort: '-views', maxResults: 200, paged: true, dimension: 'video' },
  { id: 'country', dimensions: 'country', metrics: ['views', 'engagedViews', 'estimatedMinutesWatched', 'averageViewDuration'], sort: '-views', maxResults: 250, dimension: 'country' },
  { id: 'ageGender', dimensions: 'ageGroup,gender', metrics: ['viewerPercentage'], dimension: 'ageGender' },
  { id: 'trafficSource', dimensions: 'insightTrafficSourceType', metrics: ['views', 'engagedViews', 'estimatedMinutesWatched'], dimension: 'trafficSource' },
  { id: 'device', dimensions: 'deviceType', metrics: ['views', 'engagedViews', 'estimatedMinutesWatched'], dimension: 'device' },
  { id: 'retention', dimensions: 'elapsedVideoTimeRatio', metrics: ['audienceWatchRatio'], perVideo: true, dimension: 'elapsedRatio' },
];
export const YT_METRIC_DEFINITIONS: Record<string, string> = {
  views: 'YouTube Analytics `views`: since 2025-03-31 every Shorts start or replay counts (not comparable with engagedViews)',
  engagedViews: 'YouTube Analytics `engagedViews`: the older view definition (kept for Shorts comparisons)',
  estimatedMinutesWatched: 'YouTube Analytics `estimatedMinutesWatched` (minutes)',
  averageViewDuration: 'YouTube Analytics `averageViewDuration` (seconds)',
  averageViewPercentage: 'YouTube Analytics `averageViewPercentage` (percent of video length)',
  likes: 'YouTube Analytics `likes`',
  comments: 'YouTube Analytics `comments`',
  shares: 'YouTube Analytics `shares`',
  subscribersGained: 'YouTube Analytics `subscribersGained`',
  subscribersLost: 'YouTube Analytics `subscribersLost`',
  viewerPercentage: 'YouTube Analytics `viewerPercentage` (share of logged-in viewers in this ageGroup x gender, percent)',
  audienceWatchRatio: 'YouTube Analytics `audienceWatchRatio` at this elapsedVideoTimeRatio (relative retention, not a percentage)',
};

const Cell = z.union([z.number().finite(), z.string().max(40)]);
export const YtReportResultSchema = z
  .object({
    id: z.enum(['day', 'video', 'country', 'ageGender', 'trafficSource', 'device', 'retention']),
    videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/).nullable(),
    status: z.enum(['OK', 'EMPTY', 'FORBIDDEN', 'RATE_LIMITED', 'ERROR', 'SKIPPED']),
    /** column names exactly as the API returned them (dimensions first) */
    columns: z.array(z.string().regex(/^[A-Za-z]{1,40}$/)).max(16),
    rows: z.array(z.array(Cell).max(16)).max(YT_ANALYTICS_LIMITS.maxRowsPerReport),
    reason: z.string().max(160).nullable(),
    /** A6 additive: pages fetched (startIndex paging) and whether more rows may exist than were kept */
    pages: z.number().int().min(0).max(YT_ANALYTICS_LIMITS.maxPagesPerReport).optional(),
    truncated: z.boolean().optional(),
  })
  .strict();
export type YtReportResult = z.infer<typeof YtReportResultSchema>;

export const YtAnalyticsSyncSchema = z
  .object({
    schemaVersion: z.literal(YT_ANALYTICS_SYNC_SCHEMA),
    channelId: z.string().regex(/^UC[A-Za-z0-9_-]{22}$/),
    syncedAt: IsoInstant,
    /** inclusive YYYY-MM-DD dates (UTC) of the requested window */
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** when the publisher last proved the grant still works (Developer Policies III.E.4: re-check at least every 30 days) */
    authorizationCheckedAt: IsoInstant,
    requests: z.number().int().min(0).max(YT_ANALYTICS_LIMITS.maxRequestsPerSync),
    stoppedEarly: z.string().max(160).nullable(),
    reports: z.array(YtReportResultSchema).max(YT_REPORTS.length - 1 + YT_ANALYTICS_LIMITS.maxRetentionVideos),
  })
  .strict();
export type YtAnalyticsSync = z.infer<typeof YtAnalyticsSyncSchema>;

/** Written by the publisher on analytics disconnect: the agent side must delete API-sourced data (III.D.2, 7 days). */
export const YtAnalyticsRevocationSchema = z
  .object({
    schemaVersion: z.literal('wr.yt-analytics-revocation/1'), channelId: z.string().regex(/^UC[A-Za-z0-9_-]{22}$/), revokedAt: IsoInstant, revoke: z.string().max(60),
    /** A6 additive (review finding 5): the WR scope it was written for; file names alone are ambiguous when ids contain '-' */
    workspaceId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/).optional(),
    scopeChannelId: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/).optional(),
  })
  .strict();
export type YtAnalyticsRevocation = z.infer<typeof YtAnalyticsRevocationSchema>;
