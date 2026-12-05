import { randomBytes } from 'node:crypto';
import { AppError, canonicalJson, digest, sha256Hex, type A5DestinationMeta, type MetadataManifest } from '@wr/contracts';
import { requireOwner, type Clock, type OwnerAuthority, type Principal } from '@wr/core';
import type { Db, Scope } from '@wr/storage';

/**
 * WR-01.A5.R1.CP-C S4 (CR-CPB-01..04): trusted binding of the CP-B owner playback receipt.
 *
 * The CP-B receipt is UNTRUSTED input (it was written in agent-writable storage). Nothing here signs it because it
 * exists: `prepareCanaryBinding` re-derives the subject, checks it against the fixed expected values and independent
 * facts (the master bytes verified in the publisher spool, the asset-rights document re-hashed), and returns a subject
 * plus a one-time nonce. Only `sealCanaryBinding` with the owner's typed confirmation (shown and typed in the elevated
 * owner window, piped to the publisher's stdin) seals it with the TRUSTED publisher key.
 *
 * The binding never authorizes an upload by itself (`authorizesUpload: false`): dispatch still needs the separate
 * CP-E release approval, and `canaryBindingProblems` is re-evaluated at the final pre-network gate (CR-CPB-03).
 */
export const CANARY_SCOPE = 'YOUTUBE_PRIVATE_CANARY_ONLY' as const;
export const CANARY_DISCLOSURE = Object.freeze({ containsSyntheticMedia: false, selfDeclaredMadeForKids: false, hasPaidProductPlacement: false });
export const BINDING_VALIDITY_DAYS = 14;
const HEX = /^[a-f0-9]{64}$/;

export interface CanarySubject {
  kind: 'wr.canary-binding/1';
  approvalVersion: 1;
  approvalId: string;
  artifactSha256: string;
  artifactBytes: number;
  assetRightsDigest: string;
  receiptSha256: string;
  scope: typeof CANARY_SCOPE;
  disclosure: typeof CANARY_DISCLOSURE;
  technicalQa: 'PASS';
  contentQa: 'PASS';
  humanPlayback: 'PASS';
  rightsStatus: 'CLEARED';
  purpose: 'CANARY_VIDEO_BINDING';
  authorizesUpload: false;
  owner: { kind: 'OWNER_CONFIRMED_IN_ELEVATED_WINDOW'; workspaceId: string; channelId: string };
}
export interface CanaryBinding extends CanarySubject {
  boundAt: string;
  validUntil: string;
  keyId: string;
  seal: string;
}
const o = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Every way the submitted receipt can differ from what CP-B approved. Empty = the receipt says what was approved. */
export function receiptProblems(receipt: unknown): string[] {
  const r = o(receipt);
  const a = o(r['artifact']);
  const d = o(r['disclosure']);
  const out: string[] = [];
  if (r['schema'] !== 'wr.cp-b.owner-playback-receipt/1') out.push('RECEIPT_SCHEMA');
  if (typeof r['approvalId'] !== 'string' || !/^wr01-a5r1-cpb-[a-f0-9]{16}$/.test(r['approvalId'])) out.push('APPROVAL_ID_INVALID');
  if (typeof a['artifactSha256'] !== 'string' || !HEX.test(a['artifactSha256'])) out.push('ARTIFACT_SHA_INVALID');
  if (!Number.isSafeInteger(a['sizeBytes']) || (a['sizeBytes'] as number) <= 0) out.push('ARTIFACT_BYTES_INVALID');
  if (typeof r['assetRightsDigest'] !== 'string' || !HEX.test(r['assetRightsDigest'])) out.push('RIGHTS_DIGEST_INVALID');
  if (r['scope'] !== CANARY_SCOPE) out.push('SCOPE_NOT_CANARY');
  for (const [k, v] of Object.entries(CANARY_DISCLOSURE)) if (d[k] !== v) out.push(`DISCLOSURE_${k}`);
  if (Object.keys(d).some((k) => !(k in CANARY_DISCLOSURE) && k !== 'privacyStatus' && k !== 'publishAt')) out.push('DISCLOSURE_EXTRA_FIELD');
  if (d['privacyStatus'] !== 'private' || d['publishAt'] !== null) out.push('DISCLOSURE_NOT_PRIVATE_UNSCHEDULED');
  if (r['technicalQa'] !== 'PASS') out.push('TECHNICAL_QA');
  if (r['contentQa'] !== 'PASS') out.push('CONTENT_QA');
  if (r['humanPlayback'] !== 'PASS') out.push('HUMAN_PLAYBACK');
  if (o(r['rights'])['status'] !== 'CLEARED') out.push('RIGHTS_NOT_CLEARED');
  if (r['binding'] !== 'PENDING_TRUSTED_BINDING') out.push('BINDING_STATE');
  if (r['revocation'] !== 'ACTIVE') out.push('REVOKED');
  return out;
}

export interface PrepareFacts {
  /** sha256/bytes of the copy verified in the publisher spool (not the receipt's word). */
  spoolMaster: { sha256: string; bytes: number } | null;
  /** The asset-rights document as submitted; re-hashed here. */
  assetRights: unknown;
  /** The ids the owner expects, typed by the owner (GO text), compared in full. */
  expectedApprovalId: string;
  expectedArtifactSha256: string;
  /** The asset-rights digest the owner expects (CP-B GO text), typed by the owner: the agent-supplied document must hash
   *  to it, so the rights the owner confirms are not the agent's word alone (review P2-3). */
  expectedAssetRightsDigest: string;
}
export function prepareCanaryBinding(s: Scope, receipt: unknown, f: PrepareFacts): { subject: CanarySubject; nonce: string; phrase: string } {
  const p = receiptProblems(receipt);
  const r = o(receipt);
  const a = o(r['artifact']);
  if (!p.length) {
    if (r['approvalId'] !== f.expectedApprovalId) p.push('APPROVAL_ID_NOT_EXPECTED');
    if (a['artifactSha256'] !== f.expectedArtifactSha256) p.push('ARTIFACT_NOT_EXPECTED');
    if (!f.spoolMaster || f.spoolMaster.sha256 !== a['artifactSha256'] || f.spoolMaster.bytes !== a['sizeBytes']) p.push('ARTIFACT_NOT_IN_SPOOL');
    let rd = '';
    try {
      rd = digest(f.assetRights);
    } catch {
      p.push('RIGHTS_DOCUMENT_INVALID');
    }
    if (rd && rd !== r['assetRightsDigest']) p.push('RIGHTS_DIGEST_MISMATCH');
    if (r['assetRightsDigest'] !== f.expectedAssetRightsDigest) p.push('RIGHTS_DIGEST_NOT_EXPECTED');
  }
  if (p.length) throw new AppError('VALIDATION_FAILED', `BINDING_REFUSED:${p.join(',')}`.slice(0, 300));
  const subject: CanarySubject = {
    kind: 'wr.canary-binding/1', approvalVersion: 1, approvalId: r['approvalId'] as string, artifactSha256: a['artifactSha256'] as string, artifactBytes: a['sizeBytes'] as number,
    assetRightsDigest: r['assetRightsDigest'] as string, receiptSha256: sha256Hex(canonicalJson(receipt)), scope: CANARY_SCOPE, disclosure: { ...CANARY_DISCLOSURE },
    technicalQa: 'PASS', contentQa: 'PASS', humanPlayback: 'PASS', rightsStatus: 'CLEARED', purpose: 'CANARY_VIDEO_BINDING', authorizesUpload: false,
    owner: { kind: 'OWNER_CONFIRMED_IN_ELEVATED_WINDOW', workspaceId: s.ws, channelId: s.ch },
  };
  const nonce = randomBytes(4).toString('hex');
  return { subject, nonce, phrase: `BIND ${subject.approvalId} ${subject.artifactSha256.slice(0, 16)} ${subject.assetRightsDigest.slice(0, 16)} ${nonce}` };
}

const sealInput = (b: Omit<CanaryBinding, 'seal'>) => ({ ...b });
// per key id: after an approved key rotation the approval can be bound again under the new key without a revocation
// (review P2-7); a revocation stays per approval id and is final
const effectKey = (s: Scope, approvalId: string, keyId: string) => `canarybind:${s.ws}:${s.ch}:${approvalId}:${keyId}`;
const revokeKey = (s: Scope, approvalId: string) => `canarybindrevoke:${s.ws}:${s.ch}:${approvalId}`;

/** Seals the subject with the TRUSTED key after the owner typed the exact phrase. Refuses legacy/ephemeral authorities. */
export function sealCanaryBinding(db: Db, clock: Clock, authority: OwnerAuthority, principal: Principal, s: Scope, prep: { subject: CanarySubject; phrase: string }, typed: string): CanaryBinding {
  requireOwner(principal, 'trusted canary binding');
  if (!authority.keyId) throw new AppError('APPROVAL_REQUIRED', 'TRUSTED_KEY_REQUIRED (the CP-A test key cannot bind)');
  if (!authority.owns(principal)) throw new AppError('FORBIDDEN', 'owner session was not opened with the trusted key');
  if (typed.trim() !== prep.phrase) throw new AppError('VALIDATION_FAILED', 'OWNER_CONFIRMATION_MISMATCH');
  const boundAt = clock.nowIso();
  const validUntil = new Date(clock.nowMs() + BINDING_VALIDITY_DAYS * 86_400_000).toISOString();
  const body = { ...prep.subject, boundAt, validUntil, keyId: authority.keyId };
  const b: CanaryBinding = { ...body, seal: authority.seal(sealInput(body)) };
  try {
    db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,NULL,?,?)', [s.ws, s.ch, `cb-${randomBytes(8).toString('hex')}`, effectKey(s, b.approvalId, b.keyId), 'CANARY_BINDING', JSON.stringify(b), boundAt]);
  } catch (e) {
    if (/UNIQUE/i.test(String((e as Error).message))) throw new AppError('CONFLICT', 'BINDING_ALREADY_EXISTS (revoke first; never overwritten)');
    throw e;
  }
  return b;
}
export function getCanaryBinding(db: Db, s: Scope, approvalId: string, keyId: string): CanaryBinding | null {
  const r = db.get<{ b: string }>(`SELECT body_json AS b FROM receipts WHERE workspace_id = ? AND channel_id = ? AND effect_key = ? AND kind = 'CANARY_BINDING'`, [s.ws, s.ch, effectKey(s, approvalId, keyId)]);
  return r ? (JSON.parse(r.b) as CanaryBinding) : null;
}
export function revokeCanaryBinding(db: Db, clock: Clock, principal: Principal, s: Scope, approvalId: string, reason: string): void {
  requireOwner(principal, 'revoke canary binding');
  // Revocation only ever blocks, so any authenticated owner session may revoke (fail-safe direction).
  try {
    db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,NULL,?,?)', [s.ws, s.ch, `cbr-${randomBytes(8).toString('hex')}`, revokeKey(s, approvalId), 'CANARY_BINDING_REVOKED', JSON.stringify({ approvalId, reason: reason.slice(0, 300) }), clock.nowIso()]);
  } catch (e) {
    if (!/UNIQUE/i.test(String((e as Error).message))) throw e;
  }
}

export interface DispatchFacts {
  approvalId: string;
  masterSha256: string;
  masterBytes: number;
  rightsDigest: string;
  rightsStatus: string;
  manifest: MetadataManifest;
}
/**
 * CR-CPB-03: evaluated in the dispatch gate and again at the final pre-network boundary. Any change of artifact,
 * rights, disclosure, scope, key, validity or revocation blocks the dispatch.
 */
export function canaryBindingProblems(db: Db, authority: OwnerAuthority | null, clock: Clock, s: Scope, f: DispatchFacts): string[] {
  if (!authority?.keyId) return ['CANARY_BINDING_SEAL_INVALID'];
  const b = getCanaryBinding(db, s, f.approvalId, authority.keyId);
  if (!b) return ['CANARY_BINDING_MISSING'];
  const out: string[] = [];
  const { seal, ...body } = b;
  if (!authority?.keyId || authority.keyId !== b.keyId || !authority.verify(sealInput(body), seal)) out.push('CANARY_BINDING_SEAL_INVALID');
  if (b.kind !== 'wr.canary-binding/1' || b.purpose !== 'CANARY_VIDEO_BINDING' || b.authorizesUpload !== false) out.push('CANARY_BINDING_KIND');
  if (b.scope !== CANARY_SCOPE) out.push('CANARY_SCOPE_CHANGED');
  if (digest(b.disclosure) !== digest(CANARY_DISCLOSURE)) out.push('CANARY_DISCLOSURE_CHANGED');
  if (Date.parse(b.validUntil) <= clock.nowMs()) out.push('CANARY_BINDING_EXPIRED');
  if (db.get('SELECT 1 AS x FROM receipts WHERE workspace_id = ? AND channel_id = ? AND effect_key = ?', [s.ws, s.ch, revokeKey(s, f.approvalId)])) out.push('CANARY_BINDING_REVOKED');
  if (b.artifactSha256 !== f.masterSha256 || b.artifactBytes !== f.masterBytes) out.push('CANARY_ARTIFACT_CHANGED');
  if (b.assetRightsDigest !== f.rightsDigest) out.push('CANARY_RIGHTS_CHANGED');
  if (f.rightsStatus !== 'CLEARED') out.push('CANARY_RIGHTS_NOT_CLEARED');
  const yt = f.manifest.destinations.find((d) => d.meta.platform === 'youtube')?.meta as Extract<A5DestinationMeta, { platform: 'youtube' }> | undefined;
  if (!yt) out.push('CANARY_NO_YOUTUBE_METADATA');
  else {
    if (yt.privacyStatus !== 'private' || yt.publishAtUtc !== null) out.push('CANARY_NOT_PRIVATE_UNSCHEDULED');
    if (yt.containsSyntheticMedia !== CANARY_DISCLOSURE.containsSyntheticMedia || yt.selfDeclaredMadeForKids !== CANARY_DISCLOSURE.selfDeclaredMadeForKids) out.push('CANARY_METADATA_DISCLOSURE_CHANGED');
    if (f.manifest.disclosure.paidPromotion !== CANARY_DISCLOSURE.hasPaidProductPlacement) out.push('CANARY_PAID_PLACEMENT_CHANGED');
  }
  if (f.manifest.destinations.some((d) => d.meta.platform !== 'youtube')) out.push('CANARY_SCOPE_EXPANDED');
  return out;
}
