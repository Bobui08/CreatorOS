/**
 * Response shapes of the WR-01.A2 market research API (mirrors packages/service/src/research-service.ts,
 * packages/contracts/src/research.ts and packages/research/src/*). Kept local to avoid runtime deps.
 * Unknown values are `null` + a reason on the server; the UI must never render them as 0.
 */

export const RESEARCH_SOURCE_IDS = ['google-trends', 'youtube', 'official-docs', 'github', 'hackernews', 'reddit', 'creator-tools', 'audience-research', 'manual'] as const;
export type ResearchSourceId = (typeof RESEARCH_SOURCE_IDS)[number];

export const IMPORT_SCHEMAS = ['wr.trends-csv/1', 'wr.youtube-videos/1', 'wr.youtube-channels/1', 'wr.evidence/1'] as const;
export type ImportSchemaId = (typeof IMPORT_SCHEMAS)[number];
export const TREND_PROPERTIES = ['web', 'youtube', 'news', 'images', 'shopping'] as const;

export type ResearchDataClass = 'FIXTURE' | 'REAL';
export type RunKind = 'OUTLIERS' | 'TRENDS' | 'SCORE' | 'EXPORT';

export interface RunRow {
  id: string;
  kind: string;
  cutoff: string;
  input_digest: string;
  output_digest: string;
  data_class: string;
  job_id: string | null;
  created_at: string;
}

export interface ResearchStatus {
  channelId: string;
  profileRevision: number | null;
  dataClass: ResearchDataClass | null;
  asOf: string;
  publicReadEnabled: boolean;
  mode: { publishing: string; sources: string };
  counts: {
    evidence: number;
    evidenceStale: number;
    evidenceUnknownFreshness: number;
    claimConflicts: number;
    competitors: number;
    videos: number;
    videosWithViews: number;
    trendImports: number;
    candidates: number;
    imports: number;
  };
  jobs: Record<string, number>;
  latestRuns: Record<RunKind, RunRow | null>;
  sources: { sourceId: string; status: string; statusReason: string; evidenceCount: number }[];
}

export interface SourceCapability {
  sourceId: ResearchSourceId;
  method: 'MANUAL_URL' | 'CSV_IMPORT' | 'PUBLIC_READ' | 'OFFICIAL_API';
  label: string;
  status: string;
  statusReason: string;
  markets: string[];
  metrics: string[];
  cost: 'FREE' | 'FREE_WITH_LIMITS' | 'PAID' | 'UNKNOWN';
  requiresCredential: boolean;
  automated: boolean;
  requestLimit: string | null;
  termsRef: string | null;
  checkedAt: string | null;
  lastCheck: { status: string; reason: string; checked_at: string } | null;
  evidenceCount: number;
}
export interface SourcesResponse {
  publicReadEnabled: boolean;
  sources: SourceCapability[];
}

export interface ImportRowError {
  row: number;
  column: string | null;
  code: string;
  message: string;
}
export interface ImportReceipt {
  workspaceId: string;
  channelId: string;
  importId: string;
  schemaId: string;
  sourceId: string;
  evidenceClass: string;
  contentSha256: string;
  bytes: number;
  rowsTotal: number;
  rowsValid: number;
  rowsRejected: number;
  errors: ImportRowError[];
  status: 'PREVIEWED' | 'COMMIT_QUEUED' | 'COMMITTED' | 'REJECTED' | string;
  partialPolicy: string;
  meta: Record<string, string>;
  createdAt: string;
  committedAt: string | null;
  observationsAdded: number | null;
  duplicateOf: string | null;
  reason: string | null;
}
export interface ImportPreviewResponse {
  receipt: ImportReceipt;
  sample: unknown[];
  trends: Record<string, unknown> | null;
}

export interface ResearchJob {
  id: string;
  kind: string;
  state: string;
  reason: string | null;
  attempts: number;
  maxAttempts: number;
  cancelRequested: boolean;
  result: unknown;
  createdAt: string;
  updatedAt: string;
}
export interface CommitResponse {
  receipt: ImportReceipt;
  job: ResearchJob | null;
  note: string;
}
export interface EnqueueResponse {
  job: ResearchJob;
  created: boolean;
}

export type FreshnessStatus = 'FRESH' | 'STALE' | 'UNKNOWN';
export interface EvidenceItem {
  evidenceId: string;
  sourceId: string;
  evidenceClass: string;
  url: string | null;
  importId: string | null;
  publishedAt: string | null;
  publishedReason: string | null;
  retrievedAt: string;
  observedAt: string;
  region: string;
  regionMeaning: 'TARGET' | 'MEASURED' | 'UNKNOWN';
  locale: string | null;
  kind: string;
  claimKey: string | null;
  claimValue: string | null;
  metricName: string | null;
  metricUnit: string | null;
  metricDefinition: string | null;
  value: number | null;
  valueReason: string | null;
  excerpt: string;
  reliability: string;
  linkText: string | null;
  freshness: { status: FreshnessStatus; ageDays: number | null; limitDays: number; basis: string };
  conflicted: boolean;
  visibleAtAsOf: boolean;
}
export interface ClaimAssessment {
  claimKey: string;
  status: 'SUPPORTED' | 'CONFLICT' | 'CHANGED_OVER_TIME' | 'SINGLE_SOURCE';
  currentValue: string | null;
  currentEvidenceIds: string[];
  conflictingEvidenceIds: string[];
  olderEvidenceIds: string[];
  independentSources: number;
  explanation: string;
}
export interface EvidenceResponse {
  asOf: string;
  items: EvidenceItem[];
  claims: ClaimAssessment[];
}

export interface Competitor {
  competitorId: string;
  handle: string | null;
  title: string;
  url: string | null;
  subscribers: number | null;
  subscribersStatus: 'EXACT' | 'ROUNDED' | 'HIDDEN' | 'UNKNOWN';
  observedAt: string;
  relevance: number;
  relevanceReason: string;
  discovery: string;
  obsId: string;
  importId: string;
  evidenceClass: string;
  snapshots: number;
  videosByFormat: { format: string; n: number; withViews: number }[];
}

export interface TrendSeriesRow {
  import_id: string;
  series_key: string;
  term: string;
  geo: string;
  property: string;
  category: string;
  granularity: string;
  points: number;
  start: string;
  end: string;
  missing: number;
  lt1: number;
  meta: Record<string, string>;
  scale: 'RELATIVE_WITHIN_IMPORT';
}

export interface RunDetail<O = unknown> {
  id: string;
  kind: string;
  cutoff: string;
  config: unknown;
  inputDigest: string;
  outputDigest: string;
  dataClass: string;
  jobId: string | null;
  createdAt: string;
  output: O;
}

// ---------- outliers ----------
export type OutlierConfidence = 'HIGH' | 'EXPLORATORY' | 'INSUFFICIENT';
export interface Exclusion {
  videoId: string;
  obsId: string | null;
  reason: string;
}
export interface OutlierResult {
  videoId: string;
  competitorId: string;
  format: 'short' | 'long' | 'unknown';
  obsId: string | null;
  ageDays: number | null;
  ageBand: string | null;
  views: number | null;
  velocity: number | null;
  baselineMedian: number | null;
  ratio: number | null;
  ratioNullReason: string | null;
  peerCount: number;
  peerVideoIds: string[];
  excludedPeers: Exclusion[];
  confidence: OutlierConfidence;
  isCandidateOutlier: boolean;
  roundedInputs: boolean;
}
export interface OutlierConfig {
  version: string;
  ageBands: [number, number | null][];
  minAgeDays: number;
  minPeers: number;
  highConfidencePeers: number;
  outlierRatio: number;
}
export interface OutlierOutput {
  algorithm: string;
  config: OutlierConfig;
  cutoff: string;
  inputDigest: string;
  results: OutlierResult[];
  excluded: Exclusion[];
  counts: { videos: number; scored: number; candidateOutliers: number; insufficient: number; excluded: number };
  sensitivity?: { name: string; candidateOutliers: string[]; scored: number }[];
}

// ---------- trends ----------
export interface TermTrend {
  importId: string;
  seriesKey: string;
  term: string;
  geo: string;
  property: string;
  category: string;
  granularity: string;
  periods: number;
  recentMean: number | null;
  priorMean: number | null;
  growth: number | null;
  direction: 'UP' | 'DOWN' | 'FLAT' | null;
  nullReason: string | null;
  coverage: number;
  lt1Periods: number;
  missingPeriods: number;
  stale: boolean;
  retrievedAt: string;
  scale: 'RELATIVE_WITHIN_IMPORT';
}
export interface TrendsOutput {
  trends: TermTrend[];
}

// ---------- candidates ----------
export const SCORE_COMPONENTS = ['demand', 'competitorEvidence', 'hook', 'monetization', 'visualFeasibility', 'originality', 'freshness'] as const;
export type ScoreComponent = (typeof SCORE_COMPONENTS)[number];
export const PRIORITIES = ['HIGH_PRIORITY', 'RESEARCH_MORE', 'LOW_PRIORITY', 'HOLD', 'NO_SCORE'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const REVIEW_STATUSES = ['UNREVIEWED', 'OWNER_LIKED', 'OWNER_REJECTED', 'OWNER_HOLD'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export interface ComponentInput {
  score: number | null;
  reason: string;
  evidenceIds: string[];
  basis: 'MEASURED' | 'EDITORIAL_JUDGMENT' | 'DERIVED' | 'UNKNOWN';
}
export interface ClaimRef {
  text: string;
  status: 'EVIDENCED' | 'INFERENCE' | 'HYPOTHESIS';
  evidenceIds: string[];
  essential: boolean;
}
export interface CandidateBody {
  title: string;
  angle: string;
  language: string;
  painPoint: string;
  benefit: string;
  pillar: string;
  format: 'short' | 'long';
  classification: string;
  classificationIsHypothesis: true;
  hookConcept: string;
  distinctness: string;
  claims: ClaimRef[];
  counterevidence: string[];
  unknowns: string[];
  requiredDemo: { needed: boolean; description: string; available: 'YES' | 'NO' | 'UNKNOWN' };
  rightsNotes: string;
  disclosures: string[];
  lumreelsFeasibility: { estimate: string; basis: string; verifiedRender: false };
  resourceEstimate: { minutes: number | null; basis: string };
  monetization: { route: string; status: string; notes: string };
  components: Record<ScoreComponent, ComponentInput>;
  blockers: string[];
  recheckAt: string;
}
export interface Candidate {
  workspaceId: string;
  channelId: string;
  candidateId: string;
  revision: number;
  profileRevision: number;
  body: CandidateBody;
  digest: string;
  dataClass: ResearchDataClass;
  reviewStatus: ReviewStatus;
  createdBy: string;
  createdAt: string;
}
export interface ScoreResult {
  candidateId: string;
  revision: number;
  configVersion: string;
  observedScore: number | null;
  conservativeScore: number | null;
  coverage: number;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';
  priority: Priority;
  holdReasons: string[];
  components: { key: ScoreComponent; weight: number; score: number | null; basis: string; contribution: number | null }[];
  nearDuplicates: { candidateId: string; similarity: number }[];
  staleEvidence: string[];
  conflictedEvidence: string[];
  explanation: string;
}
export interface CandidateList {
  scoreRunId: string | null;
  scoredAt: string | null;
  cutoff: string | null;
  items: { candidate: Candidate; score: ScoreResult | null }[];
}
export interface CandidateDetail {
  candidate: Candidate;
  revisions: { revision: number; digest: string; profile_revision: number; created_by: string; created_at: string }[];
}

// ---------- export ----------
export interface A3ResearchExport {
  schemaVersion: string;
  workspaceId: string;
  channelId: string;
  profileRevision: number;
  profileDigest: string;
  asOf: string;
  researchRunId: string;
  dataClass: 'FIXTURE' | 'REAL' | 'MIXED';
  sources: { sourceId: string; status: string; statusReason: string; evidenceCount: number }[];
  evidence: unknown[];
  candidates: { candidate: Candidate; score: ScoreResult }[];
  mixScenarios: { name: string; description: string; basis: string; isCalendar: false }[];
  measurementPlan: string[];
  unresolved: string[];
  notACalendar: true;
  digest: string;
}
export interface ExportResponse {
  runId: string;
  json: A3ResearchExport;
  csv: string;
  markdown: string;
}
