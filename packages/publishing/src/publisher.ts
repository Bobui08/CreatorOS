import { VERIFIED_INTENT_STATES, type Platform, type PublishIntent } from '@wr/contracts';
import { assertOwnership, getHostState, type Clock } from '@wr/core';
import type { Db, Scope } from '@wr/storage';
import { getIntent, setIntentState } from './intents.ts';
import { AmbiguousOutcome, DefiniteRefusal, SimAuthError, TransientBeforeSend, type PublishPlatform, type RemoteObject } from './sim-platform.ts';

export type PublishOutcome =
  | { kind: 'VERIFIED'; state: 'REMOTE_SCHEDULED' | 'PUBLISHED'; remoteId: string; replayed: false }
  | { kind: 'ALREADY_VERIFIED'; state: string; remoteId: string | null }
  | { kind: 'RETRYABLE'; reason: string }
  | { kind: 'RECONCILE_REQUIRED'; reason: string }
  | { kind: 'PROCESSING'; remoteId: string }
  | { kind: 'BLOCKED'; reason: string };

export interface JobOwner {
  id: string;
  fence: number;
  worker: string;
}

const marker = (i: PublishIntent) => `wr-${i.id}-r${i.versionRev}`;

function writeReceipt(db: Db, clock: Clock, s: Scope, i: PublishIntent, kind: 'PUBLISH_VERIFIED' | 'RECONCILED', body: Record<string, unknown>) {
  db.run(`INSERT OR IGNORE INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,?,?,?)`, [
    s.ws, s.ch, `rcpt-${i.id}`, `publish:${s.ws}:${s.ch}:${i.id}`, kind, i.id, JSON.stringify({ ...body, simulated: true }), clock.nowIso(),
  ]);
}

/** Verify a readback against the intent: schedule must match exactly; otherwise hold (N-04). */
function verifyReadback(db: Db, clock: Clock, s: Scope, i: PublishIntent, obj: RemoteObject, expectedSchedule: string | null, from: 'UPLOAD_ACCEPTED' | 'RECONCILE_REQUIRED'): PublishOutcome {
  if (obj.mismatch) {
    setIntentState(db, clock, s, i.id, from, from === 'UPLOAD_ACCEPTED' ? 'RECONCILE_REQUIRED' : 'BLOCKED', { remoteId: obj.remoteId, reason: `READBACK_MISMATCH: ${obj.mismatch}` });
    return from === 'UPLOAD_ACCEPTED' ? { kind: 'RECONCILE_REQUIRED', reason: 'READBACK_MISMATCH' } : { kind: 'BLOCKED', reason: 'READBACK_MISMATCH' };
  }
  if (obj.status === 'PROCESSING') {
    // A5: a remote object exists but is still processing: not verified yet (never reported as published).
    setIntentState(db, clock, s, i.id, from, 'PROCESSING', { remoteId: obj.remoteId, reason: 'remote processing; readback later' });
    return { kind: 'PROCESSING', remoteId: obj.remoteId };
  }
  if (expectedSchedule && (obj.scheduledFor === null || Date.parse(obj.scheduledFor) !== Date.parse(expectedSchedule))) {
    setIntentState(db, clock, s, i.id, from, from === 'UPLOAD_ACCEPTED' ? 'RECONCILE_REQUIRED' : 'BLOCKED', { remoteId: obj.remoteId, reason: 'SCHEDULE_MISMATCH: remote time differs from approved slot' });
    return from === 'UPLOAD_ACCEPTED' ? { kind: 'RECONCILE_REQUIRED', reason: 'SCHEDULE_MISMATCH' } : { kind: 'BLOCKED', reason: 'SCHEDULE_MISMATCH' };
  }
  const to = obj.status === 'SCHEDULED' ? 'REMOTE_SCHEDULED' : 'PUBLISHED';
  setIntentState(db, clock, s, i.id, from, to, { remoteId: obj.remoteId, remoteScheduledFor: obj.scheduledFor, reason: 'SIMULATED readback verified' });
  writeReceipt(db, clock, s, i, from === 'UPLOAD_ACCEPTED' ? 'PUBLISH_VERIFIED' : 'RECONCILED', { remoteId: obj.remoteId, state: to, scheduledFor: obj.scheduledFor });
  return { kind: 'VERIFIED', state: to, remoteId: obj.remoteId, replayed: false };
}

/**
 * One simulated publish step for one destination (CR-07 / F-05):
 *  1. verified destinations are never replayed; in-flight/ambiguous ones go to reconcile (no blind retry);
 *  2. intent is persisted as UPLOAD_STARTED (with a stable marker) inside a fenced tx immediately before the call;
 *  3. the remote id is persisted as soon as it is returned; 4. readback verifies schedule/visibility.
 * Local receipts are unique; that is NOT exactly-once delivery to a real API.
 */
export function executePublish(db: Db, clock: Clock, platform: PublishPlatform, s: Scope, intentId: string, job: JobOwner, scheduledFor: string | null, hooks: { afterIntent?: () => void; afterCall?: () => void; preCallGate?: () => string[] } = {}): PublishOutcome {
  let i = getIntent(db, s, intentId);
  if (VERIFIED_INTENT_STATES.has(i.state)) return { kind: 'ALREADY_VERIFIED', state: i.state, remoteId: i.remoteId };
  if (['UPLOAD_STARTED', 'UPLOAD_ACCEPTED', 'PROCESSING', 'RECONCILE_REQUIRED'].includes(i.state)) return { kind: 'RECONCILE_REQUIRED', reason: `intent in ${i.state}: possible remote effect, reconcile first` };
  if (i.state !== 'LOCAL_QUEUED') return { kind: 'BLOCKED', reason: `intent in ${i.state}` };
  const m = marker(i);
  let gate: string[] = [];
  db.tx(() => {
    assertOwnership(db, clock, s, job.id, job.fence, job.worker); // heartbeat/ownership check immediately pre-call
    const h = getHostState(db);
    if (h.emergencyStop) throw Object.assign(new Error('EMERGENCY_STOP'), { stop: true });
    // A5.R1 CR-A5-10: the caller's full gate (pause/revoke/kill/rights/expiry/digest) is re-evaluated in the SAME
    // transaction that persists the send intent; any problem leaves the intent LOCAL_QUEUED (nothing was sent).
    gate = hooks.preCallGate?.() ?? [];
    if (gate.length) return;
    setIntentState(db, clock, s, i.id, 'LOCAL_QUEUED', 'UPLOAD_STARTED', { marker: m, attemptFence: job.fence, remoteScheduledFor: scheduledFor, reason: 'intent persisted before simulated call' });
  });
  if (gate.length) return { kind: 'BLOCKED', reason: `PRE_CALL_GATE: ${gate.join(',')}`.slice(0, 300) };
  hooks.afterIntent?.();
  let remoteId: string;
  try {
    remoteId = platform.upload(i.destination, s, i.accountId, m, scheduledFor).remoteId;
    hooks.afterCall?.();
  } catch (e) {
    if (e instanceof TransientBeforeSend) {
      setIntentState(db, clock, s, i.id, 'UPLOAD_STARTED', 'LOCAL_QUEUED', { reason: 'definite pre-send failure (no remote object)' });
      return { kind: 'RETRYABLE', reason: 'TRANSIENT_BEFORE_SEND' };
    }
    if (e instanceof SimAuthError) {
      setIntentState(db, clock, s, i.id, 'UPLOAD_STARTED', 'BLOCKED', { reason: 'AUTH_REQUIRED' });
      return { kind: 'BLOCKED', reason: 'AUTH_REQUIRED' };
    }
    if (e instanceof DefiniteRefusal) {
      setIntentState(db, clock, s, i.id, 'UPLOAD_STARTED', 'BLOCKED', { reason: `REFUSED: ${e.message}`.slice(0, 300) });
      return { kind: 'BLOCKED', reason: e.message };
    }
    const why = e instanceof AmbiguousOutcome ? 'AMBIGUOUS_TIMEOUT_AFTER_SEND' : 'UNKNOWN_CALL_FAILURE';
    // A5: persist an early remote id (if the platform gave one before the ambiguity) so reconcile reads it back by id.
    const early = e instanceof AmbiguousOutcome && e.remoteId ? { remoteId: e.remoteId } : {};
    setIntentState(db, clock, s, i.id, 'UPLOAD_STARTED', 'RECONCILE_REQUIRED', { ...early, reason: why });
    return { kind: 'RECONCILE_REQUIRED', reason: why };
  }
  // Persist the remote id immediately, even if this worker has meanwhile lost its lease: the effect exists.
  setIntentState(db, clock, s, i.id, 'UPLOAD_STARTED', 'UPLOAD_ACCEPTED', { remoteId, reason: 'upload accepted (not yet verified)' });
  i = getIntent(db, s, intentId);
  const obj = platform.getById(i.destination, remoteId);
  if (!obj) {
    setIntentState(db, clock, s, i.id, 'UPLOAD_ACCEPTED', 'RECONCILE_REQUIRED', { reason: 'READBACK_MISSING' });
    return { kind: 'RECONCILE_REQUIRED', reason: 'READBACK_MISSING' };
  }
  return db.tx(() => verifyReadback(db, clock, s, i, obj, scheduledFor, 'UPLOAD_ACCEPTED'));
}

/**
 * A5.R1 CR-A5-12: owner adopts ONE verified remote object for a held intent. The caller has read `obj` back by id and
 * checked its marker; this only records it through the same readback verification (schedule/privacy/processing).
 */
export function adoptVerifiedRemote(db: Db, clock: Clock, s: Scope, intentId: string, obj: RemoteObject, expectedSchedule: string | null): PublishOutcome {
  const i = getIntent(db, s, intentId);
  if (i.state !== 'RECONCILE_REQUIRED') return { kind: 'BLOCKED', reason: `nothing to adopt in ${i.state}` };
  if (i.remoteId && i.remoteId !== obj.remoteId) return { kind: 'BLOCKED', reason: 'ADOPT_REMOTE_ID_CONFLICT: intent already has another remote id' };
  return db.tx(() => verifyReadback(db, clock, s, i, obj, expectedSchedule, 'RECONCILE_REQUIRED'));
}

export type ReconcileOutcome = PublishOutcome | { kind: 'HELD'; reason: string } | { kind: 'SAFE_TO_RETRY'; reason: string };

/**
 * Reconcile an ambiguous destination. Never deletes or re-uploads. 1 match -> adopt + verify; >1 -> BLOCKED duplicate
 * (owner decides); 0 -> HELD until the visibility window has passed, then LOCAL_QUEUED (safe retry).
 * Marker search is a SIMULATION of a hypothesis that must be proven per real platform in A5.
 */
export function reconcileIntent(db: Db, clock: Clock, platform: PublishPlatform, s: Scope, intentId: string, expectedSchedule: string | null, opts: { visibilityWindowMs?: number } = {}): ReconcileOutcome {
  const i = getIntent(db, s, intentId);
  if (VERIFIED_INTENT_STATES.has(i.state)) return { kind: 'ALREADY_VERIFIED', state: i.state, remoteId: i.remoteId };
  if (i.state === 'UPLOAD_STARTED' || i.state === 'UPLOAD_ACCEPTED' || i.state === 'PROCESSING') setIntentState(db, clock, s, i.id, i.state, 'RECONCILE_REQUIRED', { reason: 'reconcile started' });
  else if (i.state !== 'RECONCILE_REQUIRED') return { kind: 'BLOCKED', reason: `nothing to reconcile in ${i.state}` };
  const cur = getIntent(db, s, intentId);
  if (cur.remoteId) {
    const obj = platform.getById(cur.destination, cur.remoteId);
    if (obj) return db.tx(() => verifyReadback(db, clock, s, cur, obj, expectedSchedule, 'RECONCILE_REQUIRED'));
    // A5 review P1-1: a remote id is proof that a remote object was created. Not being able to read it back (eventual
    // consistency, deleted, wrong token) never proves absence: hold for the owner, never SAFE_TO_RETRY (no duplicate).
    return { kind: 'HELD', reason: 'REMOTE_ID_KNOWN_BUT_NOT_READABLE: a remote object was created; owner must check the account (no re-upload)' };
  }
  if (!cur.marker) {
    // No call was ever attempted with a marker: the crash happened before the intent was persisted as started.
    setIntentState(db, clock, s, cur.id, 'RECONCILE_REQUIRED', 'LOCAL_QUEUED', { reason: 'no call was made (no marker)' });
    return { kind: 'SAFE_TO_RETRY', reason: 'NO_CALL_MADE' };
  }
  if (platform.canSearchByMarker !== true) {
    // A5: absence cannot be proven on this platform; never conclude SAFE_TO_RETRY (no blind retry). Owner checks the account.
    return { kind: 'HELD', reason: 'MARKER_SEARCH_UNSUPPORTED: possible remote object without an id; owner must check the account (UNKNOWN_REMOTE_STATE)' };
  }
  const found = platform.searchByMarker(cur.destination as Platform, s, cur.accountId, cur.marker);
  if (found.length > 1) {
    setIntentState(db, clock, s, cur.id, 'RECONCILE_REQUIRED', 'BLOCKED', { reason: `DUPLICATE_REMOTE_OBJECTS (${found.length}); owner must decide, nothing deleted automatically` });
    return { kind: 'BLOCKED', reason: 'DUPLICATE_REMOTE_OBJECTS' };
  }
  if (found.length === 1) return db.tx(() => verifyReadback(db, clock, s, cur, found[0]!, expectedSchedule, 'RECONCILE_REQUIRED'));
  if (platform.absenceProvesNoEffect !== true) {
    // A5.R1 CR-A5-15: a call was made (marker persisted) and the marker is not found. On a real platform that is not
    // proof of "no effect" (indexing lag, missing tags, partial session): owner decides, never SAFE_TO_RETRY.
    return { kind: 'HELD', reason: 'MARKER_NOT_FOUND_IS_NOT_PROOF: a call was made; owner must check the account (no automatic re-upload)' };
  }
  const age = clock.nowMs() - Date.parse(cur.updatedAt);
  const window = opts.visibilityWindowMs ?? platform.visibilityDelayMs + 60_000;
  if (age < window) return { kind: 'HELD', reason: `no object visible yet; holding until the readback window (${window} ms) passes` };
  setIntentState(db, clock, s, cur.id, 'RECONCILE_REQUIRED', 'LOCAL_QUEUED', { reason: 'no remote object after readback window; safe to retry' });
  return { kind: 'SAFE_TO_RETRY', reason: 'NO_REMOTE_OBJECT_AFTER_WINDOW' };
}
