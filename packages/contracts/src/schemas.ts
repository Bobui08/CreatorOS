import { z } from 'zod';
import { JOB_STATES, INTENT_STATES } from './states.ts';

// ---------- primitives ----------
export const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const Id = z.string().regex(ID_RE, 'id must match ^[a-z0-9][a-z0-9_-]{0,63}$');
export const Sha256 = z.string().regex(/^[a-f0-9]{64}$/, 'sha256 hex');
export const IsoInstant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/, 'UTC ISO instant');
export const LocalDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const LocalTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const IanaZone = z.string().min(3).max(64).refine((z_) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z_ });
    return true;
  } catch {
    return false;
  }
}, 'unknown IANA time zone');
/** A relative, forward-slash path with no traversal, no drive letter, no UNC, no NUL. */
export const RelPath = z
  .string()
  .min(1)
  .max(240)
  .refine((p) => !p.includes('\0') && !p.includes('\\') && !p.startsWith('/') && !/^[A-Za-z]:/.test(p) && !p.split('/').some((s) => s === '..' || s === '.' || s === ''), 'unsafe relative path');
const Text = (max: number) => z.string().max(max);

export const PLATFORMS = ['youtube', 'facebook', 'tiktok'] as const;
export const Platform = z.enum(PLATFORMS);
export type Platform = z.infer<typeof Platform>;
export const PROVIDERS = ['claude', 'antigravity', 'codex'] as const;
export const ProviderId = z.enum(PROVIDERS);
export type ProviderId = z.infer<typeof ProviderId>;

// ---------- workspace / channel / account / brand ----------
export const WorkspaceSchema = z.object({ id: Id, name: Text(120).min(1), createdAt: IsoInstant }).strict();
export type Workspace = z.infer<typeof WorkspaceSchema>;

export const ChannelInputSchema = z
  .object({
    id: Id,
    name: Text(120).min(1),
    handle: Text(64).nullable(),
    locale: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
    targetGeo: Text(32),
    targetAge: Text(32).nullable(),
    niche: Text(200).min(1),
    timezone: IanaZone,
    displayZones: z.array(IanaZone).max(4),
  })
  .strict();
export type ChannelInput = z.infer<typeof ChannelInputSchema>;
export const ChannelSchema = ChannelInputSchema.extend({
  workspaceId: Id,
  status: z.enum(['ACTIVE', 'ARCHIVED']),
  brandRevision: z.number().int().nonnegative(),
  createdAt: IsoInstant,
  updatedAt: IsoInstant,
}).strict();
export type Channel = z.infer<typeof ChannelSchema>;
export const ChannelEditSchema = ChannelInputSchema.omit({ id: true }).partial().strict();

export const AccountSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    id: Id,
    platform: Platform,
    displayName: Text(120),
    externalId: Text(128).nullable(),
    /** No real binding exists in A1. UNVERIFIED = owner-declared, FIXTURE = test data. */
    verification: z.enum(['UNVERIFIED', 'FIXTURE']),
    createdAt: IsoInstant,
  })
  .strict();
export type Account = z.infer<typeof AccountSchema>;

export const BrandProfileSchema = z
  .object({
    voice: Text(500),
    palette: z.array(z.string().regex(/^#[0-9a-fA-F]{6}$/)).max(8),
    pillars: z.array(Text(80)).min(1).max(12),
    rightsPolicy: Text(500),
    disclosurePolicy: Text(500),
    bannedClaims: z.array(Text(120)).max(50),
  })
  .strict();
export type BrandProfile = z.infer<typeof BrandProfileSchema>;
export const BrandRevisionSchema = z
  .object({ workspaceId: Id, channelId: Id, revision: z.number().int().positive(), profile: BrandProfileSchema, digest: Sha256, createdAt: IsoInstant })
  .strict();
export type BrandRevision = z.infer<typeof BrandRevisionSchema>;

// ---------- plan / authorization / release ----------
export const FORMATS = ['short', 'long'] as const;
export const CLAIM_TYPES = ['educational', 'experiment', 'comparison', 'news'] as const;
export const MONETIZATION = ['none', 'ads', 'affiliate', 'own-product'] as const;

export const PlanSlotSchema = z
  .object({
    slotId: Id,
    localDate: LocalDate,
    localTime: LocalTime,
    /** Required only when the local time is ambiguous (DST fall-back); stores the owner's explicit choice. */
    offsetPolicy: z.enum(['earlier', 'later']).optional(),
    topic: Text(200).min(1),
    pillar: Text(80),
    format: z.enum(FORMATS),
    platforms: z.array(Platform).min(1).max(3),
    claimType: z.enum(CLAIM_TYPES),
    monetization: z.enum(MONETIZATION),
    evidenceRefs: z.array(Text(300)).max(20),
    // ---- A3 (wr.plan/1.1) optional fields; absent in wr.plan/1.0 bodies, so A1 digests are unchanged ----
    /** Research candidate this slot executes (exact immutable revision from the pinned research snapshot). */
    candidateRef: z.object({ candidateId: Id, revision: z.number().int().positive() }).strict().optional(),
    /** READY only when evidence, capacity, demo and rights gates pass; DRAFT/HOLD slots can never start a run. */
    readiness: z.enum(['READY', 'DRAFT', 'HOLD']).optional(),
    readinessReasons: z.array(Text(200)).max(12).optional(),
    title: Text(200).optional(),
    hookConcept: Text(300).optional(),
    durationSec: z.number().int().positive().max(7200).nullable().optional(),
    disclosures: z.array(Text(40)).max(8).optional(),
    /** One master asset per slot: one render, `platforms` are separate publication destinations (A3-T15). */
    masterAssetKey: Text(120).optional(),
    experiment: z.object({ variable: z.enum(['topic', 'hook', 'format', 'time', 'none']), hypothesis: Text(300), windows: z.array(z.enum(['24h', '72h', '7d', '28d'])).max(4) }).strict().optional(),
  })
  .strict();
export type PlanSlot = z.infer<typeof PlanSlotSchema>;

/** A3 planner metadata pinned inside a wr.plan/1.1 body (covered by the plan digest, hence by the owner approval). */
export const PlanA3Schema = z
  .object({
    plannerVersion: Text(40),
    researchSnapshot: z.object({ snapshotId: Id, contentSha256: Sha256, exportDigest: Sha256, asOf: IsoInstant, cutoffSemantics: Text(300) }).strict(),
    profileRevision: z.number().int().positive(),
    dataClass: z.enum(['FIXTURE', 'REAL', 'MIXED']),
    readiness: z.enum(['READY', 'NOT_READY']),
    readinessReasons: z.array(Text(300)).max(30),
    capacity: z.record(z.string().max(40), z.unknown()),
    capacityMath: z.record(z.string().max(40), z.unknown()),
    days: z.array(z.object({ localDate: LocalDate, kind: z.enum(['CONTENT', 'REST', 'RESEARCH', 'PRODUCTION', 'BUFFER']), slotIds: z.array(Id).max(6), note: Text(200) }).strict()).max(31),
    rejected: z.array(z.object({ ref: Text(120), reason: Text(300) }).strict()).max(60),
    strategy: z.object({ mode: z.enum(['OFF', 'FIXTURE', 'LIVE']), callId: Id.nullable(), cacheHit: z.boolean(), applied: z.boolean(), notes: Text(500) }).strict(),
    labels: z.array(Text(120)).max(10),
  })
  .strict();
export type PlanA3 = z.infer<typeof PlanA3Schema>;

export const PlanBodySchema = z
  .object({
    schemaVersion: z.enum(['wr.plan/1.0', 'wr.plan/1.1']),
    title: Text(200).min(1),
    timezone: IanaZone,
    window: z.object({ start: LocalDate, end: LocalDate }).strict(),
    maxPerDay: z.number().int().min(0).max(6),
    slots: z.array(PlanSlotSchema).max(200),
    notes: Text(2000),
    a3: PlanA3Schema.optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    if (b.schemaVersion === 'wr.plan/1.1' && !b.a3) ctx.addIssue({ code: 'custom', message: 'wr.plan/1.1 requires the a3 block (pinned research snapshot)' });
    if (b.schemaVersion === 'wr.plan/1.0' && b.a3) ctx.addIssue({ code: 'custom', message: 'the a3 block requires schemaVersion wr.plan/1.1' });
  });
export type PlanBody = z.infer<typeof PlanBodySchema>;

export const PlanSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    planId: Id,
    version: z.number().int().positive(),
    body: PlanBodySchema,
    digest: Sha256,
    proposedBy: z.enum(['owner', 'agent', 'mcp', 'system']),
    status: z.enum(['PROPOSED', 'SUPERSEDED']),
    createdAt: IsoInstant,
  })
  .strict();
export type Plan = z.infer<typeof PlanSchema>;

export const AuthorizationScopeSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    planId: Id,
    planVersion: z.number().int().positive(),
    planDigest: Sha256,
    accountIds: z.partialRecord(Platform, Id),
    platforms: z.array(Platform).min(1),
    formats: z.array(z.enum(FORMATS)).min(1),
    pillars: z.array(Text(80)).min(1),
    claimTypes: z.array(z.enum(CLAIM_TYPES)).min(1),
    monetization: z.array(z.enum(MONETIZATION)).min(1),
    windowStartUtc: IsoInstant,
    windowEndUtc: IsoInstant,
    maxPerDay: z.number().int().min(0).max(6),
    brandRevision: z.number().int().positive(),
    rightsPolicyRev: Text(64),
    disclosurePolicyRev: Text(64),
    budgetUsd: z.literal(0),
    qaRequired: z.literal(true),
    perPostConsentRequired: z.array(Platform),
  })
  .strict();
export type AuthorizationScope = z.infer<typeof AuthorizationScopeSchema>;

export const AuthorizationSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    id: Id,
    scope: AuthorizationScopeSchema,
    scopeDigest: Sha256,
    /** HMAC-SHA256(ownerKey, canonical seal input). Proves the owner key holder created it. */
    seal: Sha256,
    actor: z.literal('owner'),
    status: z.enum(['APPROVED', 'REVOKED']),
    expiresAt: IsoInstant,
    createdAt: IsoInstant,
    revokedAt: IsoInstant.nullable(),
  })
  .strict();
export type Authorization = z.infer<typeof AuthorizationSchema>;

export const QaVerdictSchema = z
  .object({
    verdict: z.enum(['PASS', 'FAIL', 'UNKNOWN']),
    /** FIXTURE_ONLY verdicts can never authorize a real release (A1 has no real path). */
    scope: z.enum(['FIXTURE_ONLY', 'REAL']),
    evidenceRef: Text(300),
    checkedBy: z.enum(['deterministic-fixture', 'independent-reviewer']),
  })
  .strict();

// ---------- platform variants (capability-dependent; A1 = schema only, no platform promise) ----------
export const YouTubeVariantSchema = z
  .object({
    platform: z.literal('youtube'),
    title: Text(100).min(1),
    description: Text(5000),
    tags: z.array(Text(100)).max(30).refine((t) => t.join(',').length <= 500, 'tags total > 500 chars'),
    categoryId: z.string().regex(/^\d{1,3}$/),
    defaultLanguage: z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/),
    containsSyntheticMedia: z.boolean(),
    selfDeclaredMadeForKids: z.literal(false),
    privacyStatus: z.literal('private'),
    publishAtUtc: IsoInstant.nullable(),
  })
  .strict();
export const FacebookVariantSchema = z
  .object({
    platform: z.literal('facebook'),
    caption: Text(2200).min(1),
    aiDisclosure: z.boolean(),
    scheduledPublishTimeUtc: IsoInstant.nullable(),
  })
  .strict();
export const TikTokVariantSchema = z
  .object({
    platform: z.literal('tiktok'),
    caption: Text(2200).min(1),
    coverTimestampMs: z.number().int().nonnegative(),
    disclosure: z.object({ aiGenerated: z.boolean(), brandedContent: z.boolean() }).strict(),
    consentChecklist: z.array(Text(200)).min(1),
    manualScheduleNote: Text(300),
  })
  .strict();
export const PlatformVariantSchema = z.discriminatedUnion('platform', [YouTubeVariantSchema, FacebookVariantSchema, TikTokVariantSchema]);
export type PlatformVariant = z.infer<typeof PlatformVariantSchema>;

export const ReleaseSchema = z
  .object({
    schemaVersion: z.literal('wr.release/1.0'),
    workspaceId: Id,
    channelId: Id,
    contentId: Id,
    version: z.number().int().positive(),
    slotId: Id,
    master: z.object({ artifactId: Id, sha256: Sha256, label: z.enum(['SIMULATED_RENDER', 'REAL_RENDER']) }).strict(),
    variants: z.array(z.object({ platform: Platform, metadataHash: Sha256 }).strict()).min(1).max(3),
    qa: QaVerdictSchema,
    rights: z.enum(['CLEARED', 'UNKNOWN']),
    authorizationId: Id,
    authorizationScopeDigest: Sha256,
    createdAt: IsoInstant,
  })
  .strict();
export type Release = z.infer<typeof ReleaseSchema>;

// ---------- agent contracts (master §4) ----------
export const ERROR_CLASSES = [
  'QUOTA_EXHAUSTED',
  'RATE_LIMIT',
  'AUTH_REQUIRED',
  'UNSUPPORTED_CAPABILITY',
  'TRANSIENT_NETWORK',
  'TIMEOUT',
  'INVALID_OUTPUT',
  'POLICY_REFUSAL',
  'PERMISSION_DENIED',
  'CONTEXT_LENGTH',
  'BILLING_NOT_AUTHORIZED',
  'UNKNOWN',
] as const;
export const ErrorClass = z.enum(ERROR_CLASSES);
export type ErrorClass = z.infer<typeof ErrorClass>;

export const AGENT_ROLES = ['research', 'script', 'scene', 'review', 'metadata'] as const;
export const AgentRole = z.enum(AGENT_ROLES);
export type AgentRole = z.infer<typeof AgentRole>;

export const InputRefSchema = z.object({ ref: RelPath, sha256: Sha256, bytes: z.number().int().nonnegative().max(5_000_000) }).strict();
export type InputRef = z.infer<typeof InputRefSchema>;

export const TASK_SCHEMA_VERSION = 'wr.agent-task/1.0' as const;
export const RESULT_SCHEMA_VERSION = 'wr.agent-result/1.0' as const;

export const TaskEnvelopeSchema = z
  .object({
    schemaVersion: z.literal(TASK_SCHEMA_VERSION),
    workspaceId: Id,
    channelId: Id,
    runId: Id,
    taskId: Id,
    stage: Id,
    role: AgentRole,
    instructions: Text(20_000).min(1),
    inputs: z.array(InputRefSchema).max(32),
    expectedOutput: z.object({ schemaId: z.enum(['wr.research-notes/1', 'wr.script/1', 'wr.review/1', 'wr.metadata/1']), file: RelPath, maxBytes: z.number().int().positive().max(2_000_000) }).strict(),
    permittedPaths: z.object({ read: z.array(RelPath).max(8), write: z.array(RelPath).min(1).max(4) }).strict(),
    permittedTools: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/)).max(16),
    networkPolicy: z.enum(['none', 'vendor-model-only']),
    providerPreferences: z.array(ProviderId).min(1).max(3),
    deadlineMs: z.number().int().min(100).max(3_600_000),
    maxAttempts: z.number().int().min(1).max(12),
    budget: z.object({ reservationId: Id, maxUsd: z.literal(0) }).strict(),
    checkpointRef: Text(200).nullable(),
    dependencies: z.array(Id).max(32),
  })
  .strict();
export type TaskEnvelope = z.infer<typeof TaskEnvelopeSchema>;

export const OutputRefSchema = z.object({ ref: RelPath, sha256: Sha256, bytes: z.number().int().nonnegative() }).strict();
export const UsageSchema = z
  .object({ status: z.enum(['REPORTED', 'UNKNOWN']), costUsd: z.number().nonnegative().nullable(), tokens: z.number().int().nonnegative().nullable(), reason: Text(300).nullable() })
  .strict()
  .refine((u) => (u.status === 'UNKNOWN' ? u.costUsd === null && u.reason !== null : true), 'UNKNOWN usage needs reason and null cost');
export type Usage = z.infer<typeof UsageSchema>;

const ResultBase = {
  schemaVersion: z.literal(RESULT_SCHEMA_VERSION),
  workspaceId: Id,
  channelId: Id,
  runId: Id,
  taskId: Id,
  provider: ProviderId.nullable(),
  sessionId: Text(128).nullable(),
  attemptId: Text(128),
  fence: z.number().int().nonnegative(),
  exitCode: z.number().int().nullable(),
  startedAt: IsoInstant,
  endedAt: IsoInstant,
  usage: UsageSchema,
  evidenceRefs: z.array(Text(300)).max(32),
};
export const AgentErrorSchema = z.object({ errorClass: ErrorClass, message: Text(1000), retryable: z.boolean() }).strict();
export const ResultEnvelopeSchema = z.discriminatedUnion('status', [
  z.object({ ...ResultBase, status: z.literal('SUCCEEDED'), outputs: z.array(OutputRefSchema).min(1).max(8), error: z.null() }).strict(),
  z
    .object({
      ...ResultBase,
      status: z.enum(['WAITING_AGENT', 'WAITING_HUMAN', 'BLOCKED', 'FAILED']),
      outputs: z.array(OutputRefSchema).max(0),
      error: AgentErrorSchema,
    })
    .strict(),
]);
export type ResultEnvelope = z.infer<typeof ResultEnvelopeSchema>;

/** Output schemas the service validates. Unknown keys (e.g. an agent self-claim "qa":"PASS") are STRIPPED before adoption, so they can never influence state. */
export const ResearchNotesSchema = z
  .object({ schemaId: z.literal('wr.research-notes/1'), taskId: Id, channelId: Id, topic: Text(200), points: z.array(Text(500)).min(1).max(20), sources: z.array(z.object({ url: Text(500), retrievedAt: IsoInstant.nullable(), note: Text(300) }).strict()).max(20) })
  .strip();
export const ScriptSchema = z
  .object({ schemaId: z.literal('wr.script/1'), taskId: Id, channelId: Id, title: Text(200), hook: Text(300), beats: z.array(Text(500)).min(1).max(30), cta: Text(200) })
  .strip();
export const OUTPUT_SCHEMAS = { 'wr.research-notes/1': ResearchNotesSchema, 'wr.script/1': ScriptSchema } as const;

// ---------- jobs / attempts / checkpoints / artifacts ----------
export const JobStateSchema = z.enum(JOB_STATES);
/** 'production' (A4): one job per production stage; payload {requestId, stage}; claimed only by the production worker.
 *  'publish_a5' (A5.R1 CR-A5-09): one A5 destination dispatch; payload {intentId, approvalId}; claimed only by the A5 worker. */
export const JOB_KINDS = ['research', 'script', 'render', 'qa', 'metadata', 'publish', 'analytics', 'production', 'publish_a5'] as const;
export const JobKind = z.enum(JOB_KINDS);
export type JobKind = z.infer<typeof JobKind>;

export const JobSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    id: Id,
    runId: Id,
    kind: JobKind,
    destination: Platform.nullable(),
    state: JobStateSchema,
    reason: Text(300).nullable(),
    attempts: z.number().int().nonnegative(),
    maxAttempts: z.number().int().positive(),
    fence: z.number().int().nonnegative(),
    leaseOwner: Text(128).nullable(),
    leaseExpiresAt: IsoInstant.nullable(),
    nextRunAt: IsoInstant,
    dependsOn: z.array(Id),
    createdAt: IsoInstant,
    updatedAt: IsoInstant,
  })
  .strict();
export type Job = z.infer<typeof JobSchema>;

export const AttemptSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    jobId: Id,
    fence: z.number().int().positive(),
    worker: Text(128),
    startedAt: IsoInstant,
    endedAt: IsoInstant.nullable(),
    outcome: Text(64).nullable(),
    detail: Text(1000).nullable(),
  })
  .strict();
export type Attempt = z.infer<typeof AttemptSchema>;

export const CheckpointSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    taskId: Id,
    taskDigest: Sha256,
    phase: z.enum(['DISPATCHED', 'ADOPTED', 'TERMINAL']),
    terminalStatus: z.enum(['WAITING_HUMAN', 'BLOCKED']).nullable(),
    adopted: z.object({ ref: RelPath, sha256: Sha256, bytes: z.number().int() }).strict().nullable(),
    updatedAt: IsoInstant,
  })
  .strict();
export type Checkpoint = z.infer<typeof CheckpointSchema>;

export const ArtifactRefSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    id: Id,
    contentId: Id,
    version: z.number().int().positive(),
    kind: z.enum(['research', 'script', 'render', 'qa', 'metadata', 'manual-package', 'release']),
    relPath: RelPath,
    sha256: Sha256,
    bytes: z.number().int().nonnegative(),
    label: z.enum(['SIMULATED', 'FIXTURE', 'REAL']),
    createdAt: IsoInstant,
  })
  .strict();
export type ArtifactRef = z.infer<typeof ArtifactRefSchema>;

// ---------- publishing ----------
export const IntentStateSchema = z.enum(INTENT_STATES);
export const PublishIntentSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    id: Id,
    contentId: Id,
    destination: Platform,
    accountId: Id,
    slotId: Id,
    versionHash: Sha256,
    versionRev: z.number().int().positive(),
    state: IntentStateSchema,
    marker: Text(64).nullable(),
    remoteId: Text(128).nullable(),
    remoteScheduledFor: IsoInstant.nullable(),
    simulated: z.literal(true),
    reason: Text(300).nullable(),
    createdAt: IsoInstant,
    updatedAt: IsoInstant,
  })
  .strict();
export type PublishIntent = z.infer<typeof PublishIntentSchema>;

export const ReceiptSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    id: Id,
    effectKey: Text(300),
    kind: z.enum(['JOB_DONE', 'PUBLISH_VERIFIED', 'MANUAL_PACKAGE', 'RECONCILED', 'METRIC_IMPORT']),
    jobId: Id.nullable(),
    intentId: Id.nullable(),
    body: z.record(z.string(), z.unknown()),
    createdAt: IsoInstant,
  })
  .strict();
export type Receipt = z.infer<typeof ReceiptSchema>;

// ---------- analytics / capability ----------
export const MetricSnapshotSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    id: Id,
    platform: Platform,
    accountId: Id,
    contentId: Id.nullable(),
    metric: Text(64),
    definition: Text(300),
    value: z.number().nullable(),
    reason: Text(300).nullable(),
    dimension: z.enum(['total', 'country', 'ageGender']),
    dimensionValue: Text(32).nullable(),
    periodStart: IsoInstant,
    periodEnd: IsoInstant,
    source: z.enum(['MOCK', 'MANUAL_IMPORT', 'API']),
    retrievedAt: IsoInstant,
  })
  .strict()
  .refine((m) => (m.value === null) !== (m.reason === null), 'exactly one of value / reason must be set (null + reason, never fake zero)');
export type MetricSnapshot = z.infer<typeof MetricSnapshotSchema>;

export const CapabilitySnapshotSchema = z
  .object({
    provider: ProviderId,
    installed: z.enum(['INSTALLED', 'NOT_INSTALLED', 'UNKNOWN']),
    version: Text(64).nullable(),
    path: Text(300).nullable(),
    roles: z.array(AgentRole),
    structuredOutput: z.enum(['SUPPORTED', 'UNKNOWN', 'UNSUPPORTED']),
    authStatus: z.enum(['UNKNOWN', 'NOT_CHECKED', 'AUTHENTICATED', 'UNAUTHENTICATED']),
    billingEligibility: z.enum(['ELIGIBLE_SUBSCRIPTION', 'METERED', 'UNKNOWN']),
    circuit: z.enum(['CLOSED', 'OPEN']),
    smoke: z.enum(['NOT_RUN', 'PASS', 'FAIL']),
    liveAdapter: z.literal('DISABLED'),
    os: Text(32),
    evidenceAt: IsoInstant,
    evidence: Text(300),
  })
  .strict();
export type CapabilitySnapshot = z.infer<typeof CapabilitySnapshotSchema>;

// ---------- audit / budget / transfer ----------
export const AuditEventSchema = z
  .object({
    seq: z.number().int().positive(),
    workspaceId: Id,
    channelId: Id.nullable(),
    actor: z.enum(['owner', 'agent', 'mcp', 'worker', 'system']),
    action: Text(64),
    target: Text(200),
    detail: z.record(z.string(), z.unknown()),
    correlationId: Text(64),
    createdAt: IsoInstant,
  })
  .strict();
export type AuditEvent = z.infer<typeof AuditEventSchema>;

export const BudgetEntrySchema = z
  .object({
    workspaceId: Id,
    id: Id,
    provider: ProviderId,
    kind: z.enum(['RESERVATION', 'REPORTED', 'VIOLATION']),
    usageStatus: z.enum(['REPORTED', 'UNKNOWN']),
    amountUsd: z.number().nonnegative().nullable(),
    taskId: Id.nullable(),
    note: Text(300),
    createdAt: IsoInstant,
  })
  .strict();
export type BudgetEntry = z.infer<typeof BudgetEntrySchema>;

export const TransferManifestSchema = z
  .object({
    schemaVersion: z.literal('wr.transfer/1.0'),
    dbSchemaVersion: z.number().int().positive(),
    workspaceId: Id,
    sourceHostId: Text(64),
    createdAt: IsoInstant,
    sourceDeactivated: z.boolean(),
    sourceDeactivatedAt: IsoInstant.nullable(),
    db: z.object({ file: RelPath, sha256: Sha256, bytes: z.number().int() }).strict(),
    logicalDigest: Sha256,
    artifacts: z.array(z.object({ file: RelPath, sha256: Sha256, bytes: z.number().int() }).strict()).max(100_000),
    unresolvedIntents: z.array(z.object({ channelId: Id, intentId: Id, state: IntentStateSchema }).strict()),
    remoteSchedules: z.array(z.object({ channelId: Id, intentId: Id, destination: Platform, scheduledFor: IsoInstant.nullable() }).strict()),
    secretsIncluded: z.literal(false),
  })
  .strict();
export type TransferManifest = z.infer<typeof TransferManifestSchema>;
