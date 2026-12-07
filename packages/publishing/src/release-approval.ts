import { AppError, digest, HumanPlaybackSchema, ReleaseApprovalSchema, ReleaseApprovalScopeSchema, type HumanPlayback, type ReleaseApproval, type ReleaseApprovalScope } from '@wr/contracts';
import { newId, requireOwner, type Clock, type OwnerAuthority, type Principal } from '@wr/core';
import type { Db, Scope } from '@wr/storage';

/**
 * WR-01.A5 owner release approvals (S1). Stored as append-only `receipts` rows (no migration; schema stays v5):
 *   HUMAN_PLAYBACK          playback:<ws>:<ch>:<masterSha>   owner watched/listened to this exact master
 *   RELEASE_APPROVAL        relapproval:<id>                 sealed scope bound to the exact manifest
 *   RELEASE_APPROVAL_REVOKED relrevoke:<id>                   revocation (approvals themselves never change)
 *   RELEASE_APPROVAL_USED   relconsume:<id>                  first dispatch binds the approval to ONE intent (replay guard)
 * Only an owner principal minted by OwnerAuthority can create them; agents/MCP/worker principals are refused. Seals are
 * HMAC(owner key): a row inserted directly into SQLite without the key fails verification at dispatch.
 * LIMITATION: the owner key and DB are readable by the same OS user (same-user trust, CR-R1-03), see the security matrix.
 */
type Row = { body_json: string; created_at: string; intent_id: string | null };
const MAX_TTL_H = 7 * 24;

const sealInput = (a: { id: string; scopeDigest: string; approvedAt: string; expiresAt: string }) => ({ kind: 'wr.release-approval/1', id: a.id, scopeDigest: a.scopeDigest, approvedAt: a.approvedAt, expiresAt: a.expiresAt });
const playbackSealInput = (p: { masterSha256: string; statement: string; recordedAt: string }, s: Scope) => ({ kind: 'wr.human-playback/1', ws: s.ws, ch: s.ch, ...p });

function insertReceipt(db: Db, clock: Clock, s: Scope, kind: string, effectKey: string, body: unknown, intentId: string | null = null): void {
  db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,?,?,?)', [
    s.ws, s.ch, newId('rc'), effectKey, kind, intentId, JSON.stringify(body), clock.nowIso(),
  ]);
}
const isUnique = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as Error)?.message ?? e));

/**
 * Effect key of the playback record. Records sealed by a TRUSTED publisher key (CP-C) are kept per key id, so after an
 * owner-approved key rotation a fresh record can be made under the new key (CP-C re-review P2-a); legacy keyless
 * authorities keep the A4 key unchanged.
 */
const playbackKey = (s: Scope, masterSha256: string, keyId: string | null) => `playback:${s.ws}:${s.ch}:${masterSha256}${keyId ? `:${keyId}` : ''}`;
/** Owner records that they reviewed THIS exact master (sha256). Never transferable to another file. */
export function recordHumanPlayback(db: Db, clock: Clock, authority: OwnerAuthority, principal: Principal, s: Scope, masterSha256: string, statement: string): HumanPlayback {
  requireOwner(principal, 'recording human playback approval');
  const recordedAt = clock.nowIso();
  const base = { masterSha256, statement, recordedAt };
  const rec = HumanPlaybackSchema.parse({ ...base, seal: authority.seal(playbackSealInput(base, s)) });
  try {
    insertReceipt(db, clock, s, 'HUMAN_PLAYBACK', playbackKey(s, masterSha256, authority.keyId), rec);
  } catch (e) {
    if (isUnique(e)) return getHumanPlayback(db, s, masterSha256, authority.keyId)!;
    throw e;
  }
  return rec;
}
export function getHumanPlayback(db: Db, s: Scope, masterSha256: string, keyId: string | null = null): HumanPlayback | null {
  const r = db.get<Row>(`SELECT body_json, created_at, intent_id FROM receipts WHERE workspace_id = ? AND channel_id = ? AND effect_key = ?`, [s.ws, s.ch, playbackKey(s, masterSha256, keyId)]);
  return r ? HumanPlaybackSchema.parse(JSON.parse(r.body_json)) : null;
}
export function humanPlaybackProblems(authority: OwnerAuthority | null, s: Scope, p: HumanPlayback | null, masterSha256: string): string[] {
  if (!p) return ['HUMAN_PLAYBACK_PENDING_OWNER'];
  if (p.masterSha256 !== masterSha256) return ['HUMAN_PLAYBACK_WRONG_MASTER'];
  if (!authority || !authority.verify(playbackSealInput({ masterSha256: p.masterSha256, statement: p.statement, recordedAt: p.recordedAt }, s), p.seal)) return ['HUMAN_PLAYBACK_SEAL_INVALID'];
  return [];
}
export const humanPlaybackDigest = (p: HumanPlayback) => digest(p);

/** Owner approves ONE destination post bound to the exact manifest/master/metadata/rights/schedule. */
export function approveRelease(db: Db, clock: Clock, authority: OwnerAuthority, principal: Principal, s: Scope, rawScope: ReleaseApprovalScope, opts: { ttlHours?: number; privateLive?: boolean } = {}): ReleaseApproval {
  requireOwner(principal, 'release approval');
  const scope = ReleaseApprovalScopeSchema.parse(rawScope);
  if (scope.workspaceId !== s.ws || scope.channelId !== s.ch) throw new AppError('SCOPE_VIOLATION', 'approval scope is for another channel');
  // A6 S7: a LIVE approval exists only as an explicit private-live approval (YouTube, unscheduled, trusted authority, short
  // TTL). It authorizes nothing alone: dispatch also needs a PrivateLiveCapability minted for this exact approval.
  if (scope.mode !== 'FIXTURE') {
    if (!opts.privateLive) throw new AppError('LIVE_DISABLED', 'LIVE approval needs the explicit private-live path (LIVE_PUBLISHING_ENABLED stays false)');
    if (!authority.keyId) throw new AppError('FORBIDDEN', 'private-live approval needs the trusted publisher authority');
    if (scope.destination !== 'youtube') throw new AppError('LIVE_DISABLED', 'private-live approval is YouTube-only');
    if (scope.scheduleUtc !== null) throw new AppError('LIVE_DISABLED', 'private-live approval cannot carry a schedule');
    if ((opts.ttlHours ?? 0) <= 0 || (opts.ttlHours ?? 0) > 2) throw new AppError('VALIDATION_FAILED', 'private-live approval needs ttlHours in (0, 2]');
  }
  const pb = getHumanPlayback(db, s, scope.masterSha256, authority.keyId);
  const pbp = humanPlaybackProblems(authority, s, pb, scope.masterSha256);
  if (pbp.length) throw new AppError('APPROVAL_REQUIRED', pbp.join(','));
  if (humanPlaybackDigest(pb!) !== scope.humanPlaybackDigest) throw new AppError('VALIDATION_FAILED', 'HUMAN_PLAYBACK_DIGEST_MISMATCH');
  if (scope.scheduleUtc && Date.parse(scope.scheduleUtc) <= clock.nowMs()) throw new AppError('VALIDATION_FAILED', 'SCHEDULE_IN_PAST');
  const ttl = opts.ttlHours ?? 48;
  if (!(ttl > 0 && ttl <= MAX_TTL_H)) throw new AppError('VALIDATION_FAILED', `ttlHours must be in (0, ${MAX_TTL_H}]`);
  const approvedAt = clock.nowIso();
  const expiresAt = new Date(clock.nowMs() + ttl * 3600_000).toISOString();
  const id = newId('ra');
  const scopeDigest = digest(scope);
  const a = ReleaseApprovalSchema.parse({ id, scope, scopeDigest, seal: authority.seal(sealInput({ id, scopeDigest, approvedAt, expiresAt })), actor: 'owner', approvedAt, expiresAt });
  insertReceipt(db, clock, s, 'RELEASE_APPROVAL', `relapproval:${id}`, a);
  return a;
}
export function getReleaseApproval(db: Db, s: Scope, id: string): ReleaseApproval {
  const r = db.get<Row>(`SELECT body_json, created_at, intent_id FROM receipts WHERE workspace_id = ? AND channel_id = ? AND effect_key = ? AND kind = 'RELEASE_APPROVAL'`, [s.ws, s.ch, `relapproval:${id}`]);
  if (!r) throw new AppError('NOT_FOUND', 'release approval not found in this channel');
  return ReleaseApprovalSchema.parse(JSON.parse(r.body_json));
}
export function listReleaseApprovals(db: Db, s: Scope): Array<ReleaseApproval & { revoked: boolean; usedBy: string | null }> {
  return db
    .all<Row>(`SELECT body_json, created_at, intent_id FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'RELEASE_APPROVAL' ORDER BY created_at`, [s.ws, s.ch])
    .map((r) => ReleaseApprovalSchema.parse(JSON.parse(r.body_json)))
    .map((a) => ({ ...a, revoked: isRevoked(db, s, a.id), usedBy: usedBy(db, s, a.id) }));
}
export function revokeReleaseApproval(db: Db, clock: Clock, principal: Principal, s: Scope, id: string, reason: string): void {
  requireOwner(principal, 'release approval revoke');
  getReleaseApproval(db, s, id);
  try {
    insertReceipt(db, clock, s, 'RELEASE_APPROVAL_REVOKED', `relrevoke:${id}`, { id, reason: reason.slice(0, 300) });
  } catch (e) {
    if (!isUnique(e)) throw e;
  }
}
function isRevoked(db: Db, s: Scope, id: string): boolean {
  return !!db.get('SELECT 1 AS x FROM receipts WHERE workspace_id = ? AND channel_id = ? AND effect_key = ?', [s.ws, s.ch, `relrevoke:${id}`]);
}
/** Which intent consumed this approval (the `relconsume:<id>` receipt), or null. */
export function releaseApprovalUsedBy(db: Db, s: Scope, id: string): string | null {
  return usedBy(db, s, id);
}
function usedBy(db: Db, s: Scope, id: string): string | null {
  return db.get<Row>('SELECT body_json, created_at, intent_id FROM receipts WHERE workspace_id = ? AND channel_id = ? AND effect_key = ?', [s.ws, s.ch, `relconsume:${id}`])?.intent_id ?? null;
}

/**
 * True when an A5 release approval was consumed by this intent: the intent belongs to the A5 publisher and must only be
 * dispatched/reconciled through its adapter (dispatchA5/reconcileA5), never by the A1 simulator (review P1-2).
 */
export function isA5Intent(db: Db, s: Scope, intentId: string): boolean {
  return !!db.get(`SELECT 1 AS x FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'RELEASE_APPROVAL_USED' AND intent_id = ? LIMIT 1`, [s.ws, s.ch, intentId]);
}
/** Problems with the approval itself (seal, digest, expiry, revocation, replay onto another intent). Empty = usable. */
export function releaseApprovalProblems(db: Db, authority: OwnerAuthority | null, clock: Clock, s: Scope, a: ReleaseApproval, intentId: string): string[] {
  const out: string[] = [];
  if (!authority || !authority.verify(sealInput(a), a.seal)) out.push('RELEASE_APPROVAL_SEAL_INVALID');
  if (digest(a.scope) !== a.scopeDigest) out.push('RELEASE_APPROVAL_SCOPE_DIGEST_MISMATCH');
  if (a.scope.workspaceId !== s.ws || a.scope.channelId !== s.ch) out.push('WRONG_CHANNEL');
  if (Date.parse(a.expiresAt) <= clock.nowMs()) out.push('RELEASE_APPROVAL_EXPIRED');
  if (isRevoked(db, s, a.id)) out.push('RELEASE_APPROVAL_REVOKED');
  const u = usedBy(db, s, a.id);
  if (u && u !== intentId) out.push('RELEASE_APPROVAL_ALREADY_USED');
  return out;
}
/** Bind the approval to this intent (first dispatch). A different intent can never reuse it (UNIQUE effect key). */
export function consumeReleaseApproval(db: Db, clock: Clock, s: Scope, a: ReleaseApproval, intentId: string): void {
  try {
    insertReceipt(db, clock, s, 'RELEASE_APPROVAL_USED', `relconsume:${a.id}`, { id: a.id, intentId }, intentId);
  } catch (e) {
    if (!isUnique(e)) throw e;
    if (usedBy(db, s, a.id) !== intentId) throw new AppError('CONFLICT', 'RELEASE_APPROVAL_ALREADY_USED');
  }
}
