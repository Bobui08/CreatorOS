import { AppError, isLegalIntentTransition, VERIFIED_INTENT_STATES, type IntentState, type Platform, type PublishIntent } from '@wr/contracts';
import { newId, requireOwner, type Clock, type Principal } from '@wr/core';
import type { Db, Scope } from '@wr/storage';

type R = Record<string, string | number | null>;

function rowToIntent(r: R): PublishIntent {
  return {
    workspaceId: String(r.workspace_id),
    channelId: String(r.channel_id),
    id: String(r.id),
    contentId: String(r.content_id),
    destination: r.destination as Platform,
    accountId: String(r.account_id),
    slotId: String(r.slot_id),
    versionHash: String(r.version_hash),
    versionRev: Number(r.version_rev),
    state: r.state as IntentState,
    marker: (r.marker as string) ?? null,
    remoteId: (r.remote_id as string) ?? null,
    remoteScheduledFor: (r.remote_scheduled_for as string) ?? null,
    simulated: true,
    reason: (r.reason as string) ?? null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}
export function getIntent(db: Db, s: Scope, id: string): PublishIntent {
  const r = db.get<R>('SELECT * FROM publish_intents WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id]);
  if (!r) throw new AppError('NOT_FOUND', 'publish intent not found in this channel');
  return rowToIntent(r);
}
export function listIntents(db: Db, s: Scope, contentId?: string): PublishIntent[] {
  return db.all<R>('SELECT * FROM publish_intents WHERE workspace_id = ? AND channel_id = ? AND (? IS NULL OR content_id = ?) ORDER BY created_at, destination', [s.ws, s.ch, contentId ?? null, contentId ?? null]).map(rowToIntent);
}

export interface IntentKey {
  contentId: string;
  destination: Platform;
  accountId: string;
  slotId: string;
}
/**
 * Persist the logical publish identity (workspace, channel, destination, account, content, slot). Same identity and same
 * version hash -> the existing intent (local idempotency). Different version hash -> VERSION_MISMATCH (F-11): the caller
 * must explicitly re-gate; a stale or new version is never silently used.
 */
export function upsertIntent(db: Db, clock: Clock, s: Scope, k: IntentKey, versionHash: string): PublishIntent {
  return db.tx(() => {
    const cur = db.get<R>('SELECT * FROM publish_intents WHERE workspace_id = ? AND channel_id = ? AND destination = ? AND account_id = ? AND content_id = ? AND slot_id = ?', [s.ws, s.ch, k.destination, k.accountId, k.contentId, k.slotId]);
    if (cur) {
      if (cur.version_hash !== versionHash) throw new AppError('VERSION_MISMATCH', 'a different version is already bound to this publish identity; explicit re-gate required', { state: String(cur.state) });
      return rowToIntent(cur);
    }
    const now = clock.nowIso();
    const id = newId('pi');
    db.run(
      `INSERT INTO publish_intents(workspace_id, channel_id, id, content_id, destination, account_id, slot_id, version_hash, version_rev, state, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,1,'LOCAL_QUEUED',?,?)`,
      [s.ws, s.ch, id, k.contentId, k.destination, k.accountId, k.slotId, versionHash, now, now],
    );
    return getIntent(db, s, id);
  });
}

/** Explicit owner re-gate to a new version (only before any remote effect; DB trigger enforces the same rule). */
export function regateIntent(db: Db, clock: Clock, principal: Principal, s: Scope, id: string, newVersionHash: string): PublishIntent {
  requireOwner(principal, 'publish re-gate');
  const i = getIntent(db, s, id);
  if (VERIFIED_INTENT_STATES.has(i.state) || i.remoteId) throw new AppError('CONFLICT', 'destination already has a remote effect; republishing needs a new slot and approval');
  // R-10: outside LOCAL_QUEUED a marker means a call was made (auth refusal, duplicates, ...); only reconcile or an owner
  // decision on the remote side may resolve that. LOCAL_QUEUED with a marker is the reconcile-proven "no remote object" case.
  // Exception (re-review N-2): BLOCKED AUTH_REQUIRED is a definite platform refusal (nothing created remotely), so the
  // owner can re-gate it after reconnecting the account.
  if (i.marker && i.state !== 'LOCAL_QUEUED' && !(i.state === 'BLOCKED' && i.reason === 'AUTH_REQUIRED')) throw new AppError('RECONCILE_REQUIRED', 'destination has a publish marker (a call may have been made); reconcile instead of re-gating');
  db.run('UPDATE publish_intents SET version_hash = ?, version_rev = version_rev + 1, state = ?, reason = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?', [
    newVersionHash, 'LOCAL_QUEUED', 're-gated by owner', clock.nowIso(), s.ws, s.ch, id,
  ]);
  return getIntent(db, s, id);
}

/** Single guarded state change (compare-and-set on the current state). */
export function setIntentState(db: Db, clock: Clock, s: Scope, id: string, from: IntentState, to: IntentState, patch: { marker?: string; remoteId?: string; remoteScheduledFor?: string | null; attemptFence?: number; reason?: string | null } = {}): void {
  if (!isLegalIntentTransition(from, to)) throw new AppError('ILLEGAL_TRANSITION', `intent ${from} -> ${to}`);
  const r = db.run(
    `UPDATE publish_intents SET state = ?, marker = COALESCE(?, marker), remote_id = COALESCE(?, remote_id), remote_scheduled_for = CASE WHEN ? = 1 THEN ? ELSE remote_scheduled_for END,
       attempt_fence = COALESCE(?, attempt_fence), reason = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND state = ?`,
    [to, patch.marker ?? null, patch.remoteId ?? null, patch.remoteScheduledFor !== undefined ? 1 : 0, patch.remoteScheduledFor ?? null, patch.attemptFence ?? null, patch.reason ?? null, clock.nowIso(), s.ws, s.ch, id, from],
  );
  if (r.changes !== 1) throw new AppError('CONFLICT', `intent state changed concurrently (expected ${from})`);
}
