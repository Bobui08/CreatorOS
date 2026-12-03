/**
 * WR-01.A3 contracts: immutable research snapshots and planner input. Frozen at A3 S0 (versioned, additive only).
 */
import { z } from 'zod';
import { Id, IsoInstant, LocalDate, LocalTime, Sha256 } from './schemas.ts';

export const SNAPSHOT_SCHEMA_VERSION = 'wr.research-snapshot/1' as const;
/**
 * What a snapshot's cutoff means (CR-A2-02). Only candidate revisions and evidence are filtered by the cutoff; review
 * status, profile/config, source status and the latest OUTLIERS run were read when the export was built. A later export
 * at the same cutoff can therefore differ and gets a new snapshot id and digest; the planner never re-reads "latest".
 */
export const SNAPSHOT_CUTOFF_SEMANTICS =
  'evidence and candidate revisions as of asOf; review status, profile/config, source status and outlier run as of export build time (createdAt of the export run)';

export const ResearchSnapshotSchema = z
  .object({
    schemaVersion: z.literal(SNAPSHOT_SCHEMA_VERSION),
    workspaceId: Id,
    channelId: Id,
    snapshotId: Id,
    exportRunId: Id,
    /** Canonical digest stored inside the A3 export (recomputed on every read). */
    exportDigest: Sha256,
    /** SHA-256 of the exact persisted export bytes (recomputed on every read). */
    contentSha256: Sha256,
    bytes: z.number().int().positive(),
    asOf: IsoInstant,
    exportBuiltAt: IsoInstant,
    cutoffSemantics: z.string().max(300),
    profileRevision: z.number().int().positive(),
    profileDigest: Sha256,
    dataClass: z.enum(['FIXTURE', 'REAL', 'MIXED']),
    createdBy: z.enum(['owner', 'agent', 'mcp', 'system']),
    createdAt: IsoInstant,
  })
  .strict();
export type ResearchSnapshot = z.infer<typeof ResearchSnapshotSchema>;

const Minutes = z.object({ value: z.number().positive().max(10_000).nullable(), basis: z.enum(['MEASURED', 'ESTIMATED', 'UNKNOWN']) }).strict();

/** Owner capacity. `null` / UNKNOWN values are allowed and keep every slot out of READY (A3-T12). */
export const PlannerCapacitySchema = z
  .object({
    ownerMinutesPerWeek: z.number().int().min(0).max(10_080).nullable(),
    minutesPerItem: z.object({ short: Minutes, long: Minutes }).strict(),
    maxPostsPerWeek: z.number().int().min(0).max(42),
    maxPerDay: z.number().int().min(0).max(6),
    maxConcurrentRender: z.number().int().min(1).max(4),
    renderMinutesPerDay: z.number().int().min(0).max(1440).nullable(),
    safetyMargin: z.number().min(0).max(0.9),
    bufferDays: z.number().int().min(3).max(7),
    /** Per candidate: can the owner record the required demo? Missing = UNKNOWN. */
    demoAvailable: z.record(Id, z.enum(['YES', 'NO', 'UNKNOWN'])).default({}),
    rightsCleared: z.boolean().nullable(),
  })
  .strict();
export type PlannerCapacity = z.infer<typeof PlannerCapacitySchema>;

export const STRATEGY_LIMITS = { maxCandidates: 20, maxInputChars: 24_000, maxOutputChars: 12_000, maxCallsPerDigest: 1, maxRepairs: 1 } as const;

/** Optional, bounded AI strategy advice. Deterministic code validates it; it can never add a candidate or bypass a gate. */
export const StrategyAdviceSchema = z
  .object({
    postsPerWeek: z.number().int().min(0).max(42),
    formatMix: z.object({ short: z.number().min(0).max(1), long: z.number().min(0).max(1) }).strict(),
    candidateOrder: z.array(Id).max(STRATEGY_LIMITS.maxCandidates),
    experimentVariable: z.enum(['topic', 'hook', 'format', 'time', 'none']),
    rationale: z.string().max(2000),
  })
  .strict();
export type StrategyAdvice = z.infer<typeof StrategyAdviceSchema>;

export const PlannerRequestSchema = z
  .object({
    planId: Id,
    snapshotId: Id,
    /** First local day of the horizon in the channel timezone; must not be in the past. */
    startDate: LocalDate,
    days: z.number().int().min(1).max(31).default(30),
    publishTime: LocalTime.default('18:00'),
    platforms: z.array(z.enum(['youtube', 'tiktok', 'facebook'])).min(1).max(3),
    formats: z.array(z.enum(['short', 'long'])).min(1).max(2),
    capacity: PlannerCapacitySchema,
    strategy: z.enum(['OFF', 'FIXTURE']).default('OFF'),
    experimentVariable: z.enum(['topic', 'hook', 'format', 'time', 'none']).default('topic'),
  })
  .strict();
export type PlannerRequest = z.infer<typeof PlannerRequestSchema>;
