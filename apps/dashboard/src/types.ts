/** Response shapes of the WR Studio API (mirrors packages/service/src/service.ts; kept local to avoid runtime deps). */

export type Platform = 'youtube' | 'facebook' | 'tiktok';
export const PLATFORMS: readonly Platform[] = ['youtube', 'facebook', 'tiktok'];

export const JOB_STATES = [
  'QUEUED', 'RUNNING', 'RETRYABLE', 'SUCCEEDED', 'WAITING_AGENT', 'WAITING_HUMAN', 'BLOCKED', 'RECONCILE_REQUIRED', 'MANUAL_REQUIRED', 'PAUSED', 'FAILED_FINAL', 'CANCELLED',
] as const;
export type JobState = (typeof JOB_STATES)[number];
/** States that hold progress and need the owner's attention. */
export const HELD_STATES: ReadonlySet<string> = new Set(['BLOCKED', 'WAITING_HUMAN', 'RECONCILE_REQUIRED', 'MANUAL_REQUIRED', 'FAILED_FINAL']);

export interface Session {
  authenticated: boolean;
  csrfToken?: string;
}

export interface HostState {
  hostId: string;
  activationState: string;
  deactivatedAt: string | null;
  deactivationEvidence: string | null;
  emergencyStop: boolean;
  emergencyReason: string | null;
  globalPause: boolean;
  livePublishing: false;
  updatedAt: string;
}

export interface Health {
  ok: boolean;
  mode: 'SIMULATION';
  livePublishing: false;
  liveAgents: false;
  workspaceId: string;
  host: { activationState: string; emergencyStop: boolean; globalPause: boolean; hostId: string };
  time: string;
}

export interface RemoteSchedule {
  channel_id: string;
  id: string;
  destination: string;
  remote_id: string;
  remote_scheduled_for: string;
  simulated: true;
}

export interface BudgetSummary {
  budgetUsd: number;
  dispatchHalted: boolean;
  entries: Array<{ kind: string; usageStatus: string; count: number; reportedUsd: number | null }>;
}

export interface Overview {
  mode: string;
  livePublishing: boolean;
  host: HostState;
  jobs: Record<string, number>;
  channels: Array<{ id: string; name: string; jobs: Record<string, number>; paused: boolean }>;
  alerts: Array<{ id: string; kind: string; message: string; created_at: string }>;
  budget: BudgetSummary;
  remoteSchedules: RemoteSchedule[];
}

export interface ChannelInput {
  id: string;
  name: string;
  handle: string | null;
  locale: string;
  targetGeo: string;
  targetAge: string | null;
  niche: string;
  timezone: string;
  displayZones: string[];
}
export interface BrandProfile {
  voice: string;
  palette: string[];
  pillars: string[];
  rightsPolicy: string;
  disclosurePolicy: string;
  bannedClaims: string[];
}
export interface Account {
  id: string;
  platform: Platform;
  displayName: string;
  externalId: string | null;
  verification: 'UNVERIFIED' | 'FIXTURE';
  createdAt: string;
}
export interface Channel extends ChannelInput {
  workspaceId: string;
  status: 'ACTIVE' | 'ARCHIVED';
  brandRevision: number;
  createdAt: string;
  updatedAt: string;
  paused: boolean;
  accounts: Account[];
  brand: { revision: number; profile: BrandProfile; digest: string; createdAt: string };
}

export interface CalendarSlot {
  planId: string;
  planVersion: number;
  slotId: string;
  topic: string;
  platforms: Platform[];
  format: string;
  local: string;
  timezone: string;
  utc: string | null;
  display: Record<string, string> | null;
  status: 'APPROVED' | 'DRAFT' | 'REAPPROVAL_REQUIRED';
  approvalProblems?: string[];
  authorizationId: string | null;
  intents: Array<{ destination: string; state: string; simulated: true }>;
}

export interface PlanSlot {
  slotId: string;
  localDate: string;
  localTime: string;
  topic: string;
  pillar: string;
  format: string;
  platforms: Platform[];
  claimType: string;
  monetization: string;
}
export interface Plan {
  planId: string;
  version: number;
  digest: string;
  proposedBy: string;
  status: 'PROPOSED' | 'SUPERSEDED';
  createdAt: string;
  body: { title: string; timezone: string; window: { start: string; end: string }; maxPerDay: number; slots: PlanSlot[]; notes: string };
}

export interface Authorization {
  id: string;
  status: 'APPROVED' | 'REVOKED';
  scope: { planId: string; planVersion: number; platforms: string[]; windowStartUtc: string; windowEndUtc: string; budgetUsd: number; perPostConsentRequired: string[] };
  scopeDigest: string;
  seal: string;
  expiresAt: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface Job {
  id: string;
  runId: string;
  kind: string;
  destination: Platform | null;
  state: JobState;
  reason: string | null;
  attempts: number;
  maxAttempts: number;
  fence: number;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  nextRunAt: string;
  dependsOn: string[];
  createdAt: string;
  updatedAt: string;
}

export interface JobDetail {
  job: Job;
  attempts: Array<{ fence: number; worker: string; started_at: string; ended_at: string | null; outcome: string | null; detail: string | null }>;
  agentAttempts: Array<{ seq: number; provider: string; job_fence: number; error_class: string | null; outcome: string | null; usage_json: string | null; exit_code: number | null; started_at: string; ended_at: string | null }>;
  checkpoint: { task_id: string; task_digest: string; phase: string; terminal_status: string | null; terminal_reason: string | null; job_fence: number; updated_at: string } | null;
}

export interface Intent {
  id: string;
  contentId: string;
  destination: Platform;
  accountId: string;
  slotId: string;
  versionRev: number;
  state: string;
  marker: string | null;
  remoteId: string | null;
  remoteScheduledFor: string | null;
  simulated: true;
  reason: string | null;
  updatedAt: string;
}

export interface StartRunResult {
  runId: string;
  slotId: string;
  includePublish: boolean;
  jobs: Job[];
}

export interface AgentStatus {
  liveAdapters: string;
  fixtureOrder: string[];
  providers: Array<{
    id: string;
    label: string;
    circuit: { open: boolean; reason: string | null };
    capability: null | { provider: string; installed: string; version: string | null; path: string | null; liveAdapter: string; authStatus: string; billingEligibility: string; smoke: string; evidence: string; evidenceAt: string };
  }>;
  dispatchHalted: boolean;
}

export interface Settings {
  mode: string;
  livePublishing: boolean;
  liveAgents: boolean;
  budgetUsd: number;
  dataDir: string;
  workspaceId: string;
  port: number;
  manualStartOnly: boolean;
  osScheduler: string;
  host: Health['host'];
}

export interface AuditEvent {
  seq: number;
  channel_id: string | null;
  actor: string;
  action: string;
  target: string;
  detail_json: string;
  correlation_id: string;
  created_at: string;
}

export interface EmergencyStopResult {
  host: HostState;
  remoteSchedulesStillLive: RemoteSchedule[];
  note: string;
}
