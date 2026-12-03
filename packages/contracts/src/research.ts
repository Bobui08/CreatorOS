import { z } from 'zod';
import { Id, IsoInstant, LocalDate, Sha256, IanaZone } from './schemas.ts';

/**
 * WR-01.A2 research contracts (Market Intelligence Engine). Channel-scoped, versioned, provider-neutral.
 * Unknown values are `null` + a reason; they are never stored as 0. Source text is untrusted data.
 */
const Text = (max: number) => z.string().max(max);
const Reason = Text(300).min(1);

// ---------- evidence classes & sources ----------
/** Provenance class of a research record (A2). Mapping to spec §12.5 capability classes is in DATA_AND_STATE_CONTRACTS.md. */
export const EVIDENCE_CLASSES = ['FIXTURE', 'OWNER_IMPORT', 'PUBLIC_READ_VERIFIED', 'DOC_ONLY', 'SEARCH_ONLY', 'UNKNOWN'] as const;
export const EvidenceClass = z.enum(EVIDENCE_CLASSES);
export type EvidenceClass = z.infer<typeof EvidenceClass>;

export const SOURCE_METHODS = ['MANUAL_URL', 'CSV_IMPORT', 'PUBLIC_READ', 'OFFICIAL_API'] as const;
export const SOURCE_STATUSES = ['AVAILABLE', 'PARTIAL', 'RATE_LIMITED', 'AUTH_REQUIRED', 'POLICY_BLOCKED', 'UNAVAILABLE', 'NOT_RUN'] as const;
export const SourceStatus = z.enum(SOURCE_STATUSES);
export type SourceStatus = z.infer<typeof SourceStatus>;
export const SOURCE_IDS = ['google-trends', 'youtube', 'official-docs', 'github', 'hackernews', 'reddit', 'creator-tools', 'audience-research', 'manual'] as const;
export const SourceId = z.enum(SOURCE_IDS);
export type SourceId = z.infer<typeof SourceId>;

export const SourceCapabilitySchema = z
  .object({
    sourceId: SourceId,
    method: z.enum(SOURCE_METHODS),
    label: Text(120),
    status: SourceStatus,
    statusReason: Reason,
    markets: z.array(Text(16)).max(20),
    metrics: z.array(Text(64)).max(30),
    cost: z.enum(['FREE', 'FREE_WITH_LIMITS', 'PAID', 'UNKNOWN']),
    requiresCredential: z.boolean(),
    automated: z.boolean(),
    requestLimit: Text(200).nullable(),
    termsRef: Text(500).nullable(),
    checkedAt: IsoInstant.nullable(),
  })
  .strict();
export type SourceCapability = z.infer<typeof SourceCapabilitySchema>;

// ---------- research profile ----------
export const ResearchProfileBodySchema = z
  .object({
    targetMarkets: z.array(z.string().regex(/^[A-Z]{2}$/)).min(1).max(10),
    locale: z.string().regex(/^[a-z]{2}-[A-Z]{2}$/),
    language: z.string().regex(/^[a-z]{2}$/),
    ageBands: z.array(z.string().regex(/^\d{2}-\d{2}$/)).max(6),
    ageBandsAre: z.literal('HYPOTHESIS'),
    niche: Text(200).min(1),
    subniches: z.array(Text(120)).max(12),
    audienceJobs: z.array(Text(200)).max(12),
    pillars: z.array(Id).min(1).max(12),
    monetizationGoals: z.array(z.enum(['ads', 'affiliate', 'digital-product', 'sponsorship', 'none'])).min(1).max(5),
    excludedTopics: z.array(Text(120)).max(30),
    formats: z.array(z.enum(['short', 'long'])).min(1),
    formatNotes: Text(300).nullable(),
    constraints: z.array(Text(200)).max(12),
    sourcePreferences: z.array(SourceId).max(SOURCE_IDS.length),
    windowDays: z.number().int().min(7).max(730),
    timezone: IanaZone,
  })
  .strict();
export type ResearchProfileBody = z.infer<typeof ResearchProfileBodySchema>;
export const ResearchProfileSchema = z
  .object({ workspaceId: Id, channelId: Id, revision: z.number().int().positive(), body: ResearchProfileBodySchema, digest: Sha256, createdBy: z.string().max(32), createdAt: IsoInstant })
  .strict();
export type ResearchProfile = z.infer<typeof ResearchProfileSchema>;

// ---------- imports ----------
export const IMPORT_SCHEMAS = ['wr.trends-csv/1', 'wr.youtube-videos/1', 'wr.youtube-channels/1', 'wr.evidence/1'] as const;
export const ImportSchemaId = z.enum(IMPORT_SCHEMAS);
export type ImportSchemaId = z.infer<typeof ImportSchemaId>;
export const ImportRowErrorSchema = z.object({ row: z.number().int().nonnegative(), column: Text(64).nullable(), code: Text(48), message: Text(300) }).strict();
export type ImportRowError = z.infer<typeof ImportRowErrorSchema>;
export const ImportReceiptSchema = z
  .object({
    workspaceId: Id, channelId: Id, importId: Id, schemaId: ImportSchemaId, sourceId: SourceId, evidenceClass: EvidenceClass, contentSha256: Sha256, bytes: z.number().int().nonnegative(),
    rowsTotal: z.number().int().nonnegative(), rowsValid: z.number().int().nonnegative(), rowsRejected: z.number().int().nonnegative(), errors: z.array(ImportRowErrorSchema).max(200),
    status: z.enum(['PREVIEWED', 'COMMIT_QUEUED', 'COMMITTED', 'REJECTED']), partialPolicy: z.enum(['REJECT_BATCH', 'VALID_ROWS_ONLY']), meta: z.record(z.string(), z.string().max(300)),
    createdAt: IsoInstant, committedAt: IsoInstant.nullable(), observationsAdded: z.number().int().nonnegative().nullable(), duplicateOf: Id.nullable(),
  })
  .strict();
export type ImportReceipt = z.infer<typeof ImportReceiptSchema>;

// ---------- evidence ----------
export const EvidenceSchema = z
  .object({
    workspaceId: Id, channelId: Id, evidenceId: Id, sourceId: SourceId, evidenceClass: EvidenceClass,
    url: Text(600).nullable(), importId: Id.nullable(), contentHash: Sha256,
    publishedAt: IsoInstant.nullable(), publishedReason: Text(200).nullable(),
    retrievedAt: IsoInstant, observedAt: IsoInstant,
    region: z.string().regex(/^([A-Z]{2}|GLOBAL|UNKNOWN)$/), regionMeaning: z.enum(['TARGET', 'MEASURED', 'UNKNOWN']),
    locale: Text(16).nullable(), kind: z.enum(['pain-point', 'claim', 'pricing', 'availability', 'release', 'popularity', 'demographic', 'discussion', 'competitor', 'affiliate-terms', 'other']),
    claimKey: z.string().regex(/^[a-z0-9][a-z0-9:._-]{0,119}$/).nullable(), claimValue: Text(200).nullable(),
    metricName: Text(64).nullable(), metricUnit: Text(32).nullable(), metricDefinition: Text(300).nullable(), value: z.number().finite().nullable(), valueReason: Text(200).nullable(),
    excerpt: Text(600), reliability: z.enum(['PRIMARY', 'SECONDARY', 'COMMUNITY', 'UNKNOWN']), syndicationOf: Id.nullable(),
    collector: Text(64), rights: z.enum(['LINK_AND_SHORT_EXCERPT', 'PARAPHRASE_ONLY', 'FIXTURE']), supersedes: Id.nullable(), createdAt: IsoInstant,
  })
  .strict()
  .refine((e) => e.publishedAt !== null || e.publishedReason !== null, 'unknown publication date needs a reason')
  .refine((e) => e.value !== null || e.metricName === null || e.valueReason !== null, 'null metric value needs a reason');
export type Evidence = z.infer<typeof EvidenceSchema>;

// ---------- observations ----------
export const VIDEO_FORMATS = ['short', 'long', 'unknown'] as const;
export const VideoFormat = z.enum(VIDEO_FORMATS);
export const VideoObservationSchema = z
  .object({
    workspaceId: Id, channelId: Id, obsId: Id, platform: z.literal('youtube'), videoId: z.string().regex(/^[A-Za-z0-9_-]{6,20}$/), competitorId: z.string().regex(/^[A-Za-z0-9_-]{3,40}$/),
    title: Text(300), format: VideoFormat, formatEvidence: Text(200).nullable(), publishedAt: IsoInstant, observedAt: IsoInstant,
    views: z.number().int().nonnegative().nullable(), viewsStatus: z.enum(['VISIBLE', 'ROUNDED', 'HIDDEN', 'UNKNOWN']), viewsReason: Text(200).nullable(),
    durationS: z.number().int().positive().nullable(), importId: Id, evidenceClass: EvidenceClass, sourceUrl: Text(600).nullable(), supersedes: Id.nullable(),
  })
  .strict();
export type VideoObservation = z.infer<typeof VideoObservationSchema>;
export const CompetitorObservationSchema = z
  .object({
    workspaceId: Id, channelId: Id, obsId: Id, platform: z.literal('youtube'), competitorId: z.string().regex(/^[A-Za-z0-9_-]{3,40}$/), handle: Text(64).nullable(), title: Text(200),
    url: Text(600).nullable(), subscribers: z.number().int().nonnegative().nullable(), subscribersStatus: z.enum(['EXACT', 'ROUNDED', 'HIDDEN', 'UNKNOWN']), observedAt: IsoInstant,
    relevance: z.number().int().min(1).max(5), relevanceReason: Text(300), discovery: Text(120), importId: Id, evidenceClass: EvidenceClass,
  })
  .strict();
export type CompetitorObservation = z.infer<typeof CompetitorObservationSchema>;
export const TrendPointSchema = z
  .object({
    workspaceId: Id, channelId: Id, batchId: Id, seriesKey: Text(160), geo: Text(16), property: z.enum(['web', 'youtube', 'news', 'images', 'shopping']), category: Text(120),
    periodStart: LocalDate, granularity: z.enum(['day', 'week', 'month']), value: z.number().int().min(0).max(100).nullable(), flag: z.enum(['VALUE', 'LT1', 'MISSING']),
  })
  .strict();
export type TrendPoint = z.infer<typeof TrendPointSchema>;

// ---------- algorithms ----------
export const OutlierConfigSchema = z
  .object({
    version: z.literal('outlier/1'),
    ageBands: z.array(z.tuple([z.number().nonnegative(), z.number().positive().nullable()])).min(1).max(8),
    minAgeDays: z.number().nonnegative(),
    minPeers: z.number().int().min(2),
    highConfidencePeers: z.number().int().min(2),
    outlierRatio: z.number().positive(),
  })
  .strict();
export type OutlierConfig = z.infer<typeof OutlierConfigSchema>;
export const DEFAULT_OUTLIER_CONFIG: OutlierConfig = { version: 'outlier/1', ageBands: [[1, 7], [7, 30], [30, 90], [90, null]], minAgeDays: 1, minPeers: 5, highConfidencePeers: 10, outlierRatio: 3 };

export const SCORE_COMPONENTS = ['demand', 'competitorEvidence', 'hook', 'monetization', 'visualFeasibility', 'originality', 'freshness'] as const;
export const ScoreComponent = z.enum(SCORE_COMPONENTS);
export type ScoreComponent = z.infer<typeof ScoreComponent>;
export const ScoreConfigSchema = z
  .object({
    version: z.string().regex(/^score\/\d+(\.\d+)?$/),
    weights: z.object(Object.fromEntries(SCORE_COMPONENTS.map((k) => [k, z.number().min(0).max(100)])) as Record<ScoreComponent, z.ZodNumber>).strict(),
    highPriority: z.object({ conservativeMin: z.number().min(0).max(100), coverageMin: z.number().min(0).max(1) }).strict(),
    researchMoreMin: z.number().min(0).max(100),
    staleDays: z.object({ trend: z.number().int().positive(), competitor: z.number().int().positive(), pricing: z.number().int().positive(), evergreen: z.number().int().positive() }).strict(),
    similarityThreshold: z.number().min(0).max(1),
  })
  .strict()
  .refine((c) => Math.abs(Object.values(c.weights).reduce((a, b) => a + b, 0) - 100) < 1e-9, 'weights must sum to 100');
export type ScoreConfig = z.infer<typeof ScoreConfigSchema>;
export const DEFAULT_SCORE_CONFIG: ScoreConfig = {
  version: 'score/1',
  weights: { demand: 25, competitorEvidence: 20, hook: 15, monetization: 15, visualFeasibility: 10, originality: 10, freshness: 5 },
  highPriority: { conservativeMin: 80, coverageMin: 0.8 },
  researchMoreMin: 65,
  staleDays: { trend: 7, competitor: 14, pricing: 30, evergreen: 180 },
  similarityThreshold: 0.6,
};

// ---------- candidates ----------
export const ComponentInputSchema = z
  .object({ score: z.number().min(0).max(100).nullable(), reason: Text(400).min(1), evidenceIds: z.array(Id).max(20), basis: z.enum(['MEASURED', 'EDITORIAL_JUDGMENT', 'DERIVED', 'UNKNOWN']) })
  .strict()
  .refine((c) => c.score !== null || c.basis === 'UNKNOWN', 'null score must have basis UNKNOWN');
export const ClaimRefSchema = z.object({ text: Text(300).min(1), status: z.enum(['EVIDENCED', 'INFERENCE', 'HYPOTHESIS']), evidenceIds: z.array(Id).max(20), essential: z.boolean() }).strict();
export const CandidateBodySchema = z
  .object({
    title: Text(120).min(1), angle: Text(400).min(1), language: z.string().regex(/^[a-z]{2}-[A-Z]{2}$/), painPoint: Text(300), benefit: Text(300), pillar: Id, format: z.enum(['short', 'long']),
    classification: z.enum(['EVERGREEN', 'TRENDING', 'SEASONAL']), classificationIsHypothesis: z.literal(true), hookConcept: Text(300), distinctness: Text(400),
    claims: z.array(ClaimRefSchema).min(1).max(20), counterevidence: z.array(Text(300)).max(10), unknowns: z.array(Text(200)).max(20),
    requiredDemo: z.object({ needed: z.boolean(), description: Text(300), available: z.enum(['YES', 'NO', 'UNKNOWN']) }).strict(),
    rightsNotes: Text(300), disclosures: z.array(z.enum(['AI_ASSISTANCE', 'AFFILIATE', 'SPONSORED', 'NONE'])).min(1),
    lumreelsFeasibility: z.object({ estimate: z.enum(['LIKELY', 'UNCERTAIN', 'UNLIKELY']), basis: Text(200), verifiedRender: z.literal(false) }).strict(),
    resourceEstimate: z.object({ minutes: z.number().int().positive().nullable(), basis: Text(200) }).strict(),
    monetization: z.object({ route: z.enum(['ads', 'affiliate', 'digital-product', 'none']), status: z.enum(['POTENTIAL_UNVERIFIED', 'TERMS_VERIFIED', 'NOT_APPLICABLE']), notes: Text(300) }).strict(),
    components: z.object(Object.fromEntries(SCORE_COMPONENTS.map((k) => [k, ComponentInputSchema])) as Record<ScoreComponent, typeof ComponentInputSchema>).strict(),
    blockers: z.array(Text(200)).max(20),
    recheckAt: IsoInstant,
  })
  .strict();
export type CandidateBody = z.infer<typeof CandidateBodySchema>;
export const CandidateSchema = z
  .object({
    workspaceId: Id, channelId: Id, candidateId: Id, revision: z.number().int().positive(), profileRevision: z.number().int().positive(), body: CandidateBodySchema, digest: Sha256,
    dataClass: z.enum(['FIXTURE', 'REAL']), reviewStatus: z.enum(['UNREVIEWED', 'OWNER_LIKED', 'OWNER_REJECTED', 'OWNER_HOLD']), createdBy: z.string().max(32), createdAt: IsoInstant,
  })
  .strict();
export type Candidate = z.infer<typeof CandidateSchema>;

export const ScoreResultSchema = z
  .object({
    candidateId: Id, revision: z.number().int().positive(), configVersion: Text(32), observedScore: z.number().min(0).max(100).nullable(), conservativeScore: z.number().min(0).max(100).nullable(),
    coverage: z.number().min(0).max(1), confidence: z.enum(['HIGH', 'MEDIUM', 'LOW', 'NONE']), priority: z.enum(['HIGH_PRIORITY', 'RESEARCH_MORE', 'LOW_PRIORITY', 'HOLD', 'NO_SCORE']),
    holdReasons: z.array(Text(200)), components: z.array(z.object({ key: ScoreComponent, weight: z.number(), score: z.number().nullable(), basis: Text(32), contribution: z.number().nullable() }).strict()),
    nearDuplicates: z.array(z.object({ candidateId: Id, similarity: z.number() }).strict()), staleEvidence: z.array(Id), conflictedEvidence: z.array(Id), explanation: Text(2000),
  })
  .strict();
export type ScoreResult = z.infer<typeof ScoreResultSchema>;

export const A3_EXPORT_SCHEMA_VERSION = 'wr.a3-research-export/1' as const;
export const A3ResearchExportSchema = z
  .object({
    schemaVersion: z.literal(A3_EXPORT_SCHEMA_VERSION), workspaceId: Id, channelId: Id, profileRevision: z.number().int().positive(), profileDigest: Sha256,
    asOf: IsoInstant, researchRunId: Id, dataClass: z.enum(['FIXTURE', 'REAL', 'MIXED']),
    sources: z.array(z.object({ sourceId: SourceId, status: SourceStatus, statusReason: Text(300), evidenceCount: z.number().int().nonnegative() }).strict()),
    evidence: z.array(z.object({ evidenceId: Id, sourceId: SourceId, evidenceClass: EvidenceClass, url: Text(600).nullable(), contentHash: Sha256, observedAt: IsoInstant, stale: z.boolean(), conflicted: z.boolean() }).strict()),
    candidates: z.array(z.object({ candidate: CandidateSchema, score: ScoreResultSchema }).strict()),
    mixScenarios: z.array(z.object({ name: Text(80), description: Text(500), basis: Text(300), isCalendar: z.literal(false) }).strict()).max(6),
    measurementPlan: z.array(Text(300)).max(20),
    unresolved: z.array(Text(300)).max(40),
    notACalendar: z.literal(true),
    digest: Sha256,
  })
  .strict();
export type A3ResearchExport = z.infer<typeof A3ResearchExportSchema>;
