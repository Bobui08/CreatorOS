/**
 * The ONE place where job and publish-intent state transitions are defined.
 * Storage and core must call `assertJobTransition` / `assertIntentTransition`; no arbitrary status assignment.
 */
export const JOB_STATES = [
  'QUEUED',
  'RUNNING',
  'RETRYABLE',
  'SUCCEEDED',
  'WAITING_AGENT',
  'WAITING_HUMAN',
  'BLOCKED',
  'RECONCILE_REQUIRED',
  'MANUAL_REQUIRED',
  'PAUSED',
  'FAILED_FINAL',
  'CANCELLED',
] as const;
export type JobState = (typeof JOB_STATES)[number];

export const TERMINAL_JOB_STATES: ReadonlySet<JobState> = new Set(['SUCCEEDED', 'FAILED_FINAL', 'CANCELLED']);
export const CLAIMABLE_JOB_STATES: readonly JobState[] = ['QUEUED', 'RETRYABLE'];

const T: Record<JobState, readonly JobState[]> = {
  QUEUED: ['RUNNING', 'PAUSED', 'CANCELLED', 'BLOCKED'],
  RUNNING: ['SUCCEEDED', 'RETRYABLE', 'WAITING_AGENT', 'WAITING_HUMAN', 'BLOCKED', 'RECONCILE_REQUIRED', 'MANUAL_REQUIRED', 'FAILED_FINAL', 'CANCELLED'],
  RETRYABLE: ['RUNNING', 'PAUSED', 'CANCELLED', 'FAILED_FINAL'],
  WAITING_AGENT: ['QUEUED', 'CANCELLED'],
  // WAITING_HUMAN -> QUEUED is only legal for PERMISSION_DENIED with an owner resolution (enforced in core).
  WAITING_HUMAN: ['QUEUED', 'CANCELLED'],
  BLOCKED: ['QUEUED', 'CANCELLED'],
  RECONCILE_REQUIRED: ['SUCCEEDED', 'RETRYABLE', 'BLOCKED', 'MANUAL_REQUIRED', 'CANCELLED'],
  MANUAL_REQUIRED: ['SUCCEEDED', 'CANCELLED'],
  PAUSED: ['QUEUED', 'CANCELLED'],
  FAILED_FINAL: ['QUEUED'], // owner-granted retry only (adds attempt budget, audited)
  SUCCEEDED: [],
  CANCELLED: [],
};

export function isLegalJobTransition(from: JobState, to: JobState): boolean {
  return T[from].includes(to);
}
export function jobTransitions(): Readonly<Record<JobState, readonly JobState[]>> {
  return T;
}

/** Per-destination publish state (spec §5). SIMULATED in A1: no real platform is ever called. */
export const INTENT_STATES = [
  'LOCAL_QUEUED',
  'UPLOAD_STARTED',
  'UPLOAD_ACCEPTED',
  'PROCESSING',
  'REMOTE_SCHEDULED',
  'PUBLISHED',
  'RECONCILE_REQUIRED',
  'MANUAL_REQUIRED',
  'MANUAL_DONE',
  'BLOCKED',
  'MISSED_SCHEDULE',
  'CANCELLED',
] as const;
export type IntentState = (typeof INTENT_STATES)[number];

const I: Record<IntentState, readonly IntentState[]> = {
  LOCAL_QUEUED: ['UPLOAD_STARTED', 'MANUAL_REQUIRED', 'BLOCKED', 'MISSED_SCHEDULE', 'CANCELLED'],
  UPLOAD_STARTED: ['UPLOAD_ACCEPTED', 'RECONCILE_REQUIRED', 'LOCAL_QUEUED' /* definite pre-call failure only */, 'BLOCKED'],
  UPLOAD_ACCEPTED: ['PROCESSING', 'REMOTE_SCHEDULED', 'PUBLISHED', 'RECONCILE_REQUIRED', 'BLOCKED'],
  PROCESSING: ['REMOTE_SCHEDULED', 'PUBLISHED', 'RECONCILE_REQUIRED', 'BLOCKED'],
  RECONCILE_REQUIRED: ['UPLOAD_ACCEPTED', 'PROCESSING' /* A5: readback shows remote processing */, 'REMOTE_SCHEDULED', 'PUBLISHED', 'LOCAL_QUEUED', 'BLOCKED'],
  REMOTE_SCHEDULED: ['PUBLISHED', 'RECONCILE_REQUIRED'],
  PUBLISHED: [],
  MANUAL_REQUIRED: ['MANUAL_DONE', 'CANCELLED'],
  MANUAL_DONE: [],
  BLOCKED: ['LOCAL_QUEUED', 'CANCELLED'],
  MISSED_SCHEDULE: ['CANCELLED', 'LOCAL_QUEUED'],
  CANCELLED: [],
};
export function isLegalIntentTransition(from: IntentState, to: IntentState): boolean {
  return I[from].includes(to);
}
export function intentTransitions(): Readonly<Record<IntentState, readonly IntentState[]>> {
  return I;
}
/** Destinations in these states are verified and must never be replayed. */
export const VERIFIED_INTENT_STATES: ReadonlySet<IntentState> = new Set(['REMOTE_SCHEDULED', 'PUBLISHED', 'MANUAL_DONE']);
