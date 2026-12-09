import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { AppError, canonicalJson, digest, Id, MetadataManifestSchema, Sha256, type A5DestinationMeta, type Authorization, type MetadataManifest, type PlanBody, type PublishContext, type PublishTransport, type ReleaseApprovalScope } from '@wr/contracts';
import { authorizationProblems, claimNext, completeJob, createRun, enqueueJob, getAuthorization, getHostState, getPlan, readRegularFileBounded, renameRetry, requireOwner, resolveLocal, slotToUtc, type Clock, type Keychain, type OwnerAuthority, type Principal } from '@wr/core';
import type { Db, Scope } from '@wr/storage';
import { getIntent, upsertIntent } from '../../intents.ts';
import { approveRelease, getHumanPlayback, humanPlaybackDigest, humanPlaybackProblems } from '../../release-approval.ts';
import { mintPrivateLiveCapability, reconcileA5ById, runA5PublishJob, type A5DispatchDeps, type A5DispatchInput } from '../../dispatch.ts';
import type { PublisherSpool } from '../../spool.ts';
import { rightsAttestation, type A5RightsSnapshot } from '../rights.ts';
import { YouTubeAdapter } from '../youtube.ts';

/**
 * WR-01.A7 S5 (CR-A7-01/07): the protected plan-slot dispatcher of the native publisher.
 *
 *   imported plan authorization (plan-import.ts, sealed by the trusted publisher key)
 *     -> slot binding   (slot-bind: owner phrase; binds ONE slot of that plan to ONE exact master, manifest, rights and
 *                        destination; needs the owner's human-playback record for that master; authorizes no upload)
 *     -> slot upload    (slot-upload: owner phrase per upload, or a sealed bounded batch contract; mints a SINGLE_POST
 *                        private-live release approval, the publish intent and a `publish_a5` job, then runs the GENERAL
 *                        dispatcher `runA5PublishJob` with this module's gate as the native extra gate)
 *     -> slot status    (read-only reconcile through the general `reconcileA5ById`; never a retry)
 *
 * Nothing the studio (agent-writable) submits is authority: the submission is re-derived against the publisher's own
 * store (imported plan, its slot, the spool copy of the master, the human-playback record, the connected channel). A plan
 * alone never mints an upload; a binding alone never uploads; every upload is private, unscheduled and single-use, and
 * the full gate is re-evaluated at the final pre-network boundary (pause, revoke, expiry, newer plan, changed slot).
 */
export const SLOT_RELEASE_SCHEMA = 'wr.slot-release/1' as const;
export const SLOT_BATCH_MAX_DAYS = 31;
const MAX_RIGHTS_RECEIPTS = 200;

const RightsSnapshotSchema = z
  .object({
    contentId: Id,
    masterSha256: Sha256,
    receipts: z.array(z.object({ receiptId: z.string().min(1).max(120), kind: z.string().min(1).max(60), status: z.string().min(1).max(40), fileSha256: Sha256.nullable() }).strict()).max(MAX_RIGHTS_RECEIPTS),
    pending: z.array(z.string().min(1).max(160)).max(50),
  })
  .strict();

/** What the studio hands over (UNTRUSTED). Strict: a seal, key id or any extra field is refused. */
export const SlotReleaseSubmissionSchema = z
  .object({
    schema: z.literal(SLOT_RELEASE_SCHEMA),
    workspaceId: Id,
    channelId: Id,
    /** the publisher-side authorization id written by `import-plan` (never a studio authorization id) */
    authorizationId: Id,
    planId: Id,
    planVersion: z.number().int().positive(),
    planDigest: Sha256,
    slotId: Id,
    contentId: Id,
    contentRevision: z.number().int().positive(),
    manifest: z.unknown(),
    rights: RightsSnapshotSchema,
  })
  .strict();
export type SlotReleaseSubmission = z.infer<typeof SlotReleaseSubmissionSchema>;

export interface SlotBindingSubject {
  kind: 'wr.slot-binding/1';
  workspaceId: string;
  channelId: string;
  authorizationId: string;
  planId: string;
  planVersion: number;
  planDigest: string;
  slotId: string;
  /** digest of the slot object in the plan body: a changed slot (new plan version) is a different slot */
  slotDigest: string;
  slot: { localDate: string; localTime: string; timezone: string; topic: string; pillar: string; format: string };
  slotDeadlineUtc: string;
  contentId: string;
  contentRevision: number;
  artifact: { sha256: string; bytes: number; durationSec: number; width: number; height: number };
  manifestDigest: string;
  metadataDigest: string;
  metadata: { title: string; description: string; tags: string[]; categoryId: string; privacyStatus: 'private'; publishAt: null; containsSyntheticMedia: boolean; selfDeclaredMadeForKids: boolean };
  disclosure: MetadataManifest['disclosure'];
  rights: A5RightsSnapshot;
  rightsDigest: string;
  rightsStatus: 'CLEARED';
  humanPlaybackDigest: string;
  destination: { platform: 'youtube'; accountId: string; channelId: string };
  validUntil: string;
  privateUnscheduledOnly: true;
  authorizesUpload: false;
}
export interface SlotBinding extends SlotBindingSubject {
  boundAt: string;
  keyId: string;
  seal: string;
}
export interface SlotBindingFacts {
  /** what the owner typed on the command line (compared in full) */
  expected: { planId: string; slotId: string; artifactSha256: string };
  /** the copy verified in the publisher spool (never the submission's word) */
  spoolMaster: { sha256: string; bytes: number } | null;
  /** the channel the stored upload grant is bound to (CP-D connection) */
  connectedChannelId: string;
}
export type SlotBindingPrep = { subject: SlotBindingSubject; phrase: string; submission: SlotReleaseSubmission; manifest: MetadataManifest };

const bindKey = (s: Scope, planId: string, slotId: string, sha: string) => `slotbind:${s.ws}:${s.ch}:${planId}:${slotId}:${sha}`;
const bindRevokeKey = (s: Scope, planId: string, slotId: string, sha: string) => `slotbindrevoke:${s.ws}:${s.ch}:${planId}:${slotId}:${sha}`;
const batchKey = (s: Scope, id: string) => `slotbatch:${s.ws}:${s.ch}:${id}`;
const batchRevokeKey = (s: Scope, id: string) => `slotbatchrevoke:${s.ws}:${s.ch}:${id}`;
const sealInput = (b: Omit<SlotBinding, 'seal'>) => ({ ...b });
const YT_CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;

function receipt(db: Db, clock: Clock, s: Scope, kind: string, effectKey: string, body: unknown, intentId: string | null = null): void {
  db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,?,?,?)', [
    s.ws, s.ch, `sr-${randomBytes(8).toString('hex')}`, effectKey, kind, intentId, JSON.stringify(body), clock.nowIso(),
  ]);
}
const has = (db: Db, s: Scope, key: string) => !!db.get('SELECT 1 AS x FROM receipts WHERE workspace_id = ? AND channel_id = ? AND effect_key = ?', [s.ws, s.ch, key]);

/** End of the slot's local day in the plan zone: after it the slot is missed and HELD (never burst-published late). */
export function slotDeadlineMs(body: PlanBody, localDate: string): number {
  const next = new Date(Date.parse(`${localDate}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const r = resolveLocal(`${next}T00:00`, body.timezone);
  const c = r.candidates[0];
  if (c === undefined) throw new AppError('VALIDATION_FAILED', 'slot day boundary is not a valid local time');
  return c;
}

/** All slot bindings of this scope (any plan), newest first. */
export function listSlotBindings(db: Db, s: Scope): Array<SlotBinding & { revoked: boolean }> {
  return db
    .all<{ b: string }>(`SELECT body_json AS b FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'SLOT_BINDING' ORDER BY created_at DESC, rowid DESC`, [s.ws, s.ch])
    .map((r) => JSON.parse(r.b) as SlotBinding)
    .map((b) => ({ ...b, revoked: has(db, s, bindRevokeKey(s, b.planId, b.slotId, b.artifact.sha256)) }));
}
/** The active (not revoked) binding of one slot, or null. */
export function getActiveSlotBinding(db: Db, s: Scope, planId: string, slotId: string): SlotBinding | null {
  const b = listSlotBindings(db, s).find((x) => x.planId === planId && x.slotId === slotId && !x.revoked);
  if (!b) return null;
  const { revoked: _r, ...rest } = b;
  return rest;
}

const fail = (problems: string[]): never => {
  throw new AppError('VALIDATION_FAILED', `slot binding refused: ${[...new Set(problems)].join(', ')}`.slice(0, 500), { details: [...new Set(problems)] });
};

/**
 * Every reason the submission must not be bound. Re-derives everything from the publisher's own store. Throws
 * VALIDATION_FAILED with the problem list; HUMAN_PLAYBACK_PENDING_OWNER alone means "ask the owner for playback first".
 */
export function prepareSlotBinding(db: Db, authority: OwnerAuthority, clock: Clock, s: Scope, raw: unknown, f: SlotBindingFacts, nonce = randomBytes(4).toString('hex')): SlotBindingPrep {
  const parsed = SlotReleaseSubmissionSchema.safeParse(raw);
  if (!parsed.success) return fail([`SUBMISSION_INVALID:${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}:${i.code}`).join(';')}`]);
  const x = parsed.data;
  const p: string[] = [];
  const nowMs = clock.nowMs();
  if (!authority.keyId) p.push('TRUSTED_KEY_REQUIRED');
  if (x.workspaceId !== s.ws || x.channelId !== s.ch) p.push('WRONG_SCOPE');
  if (x.planId !== f.expected.planId) p.push('NOT_THE_OWNER_TYPED_PLAN');
  if (x.slotId !== f.expected.slotId) p.push('NOT_THE_OWNER_TYPED_SLOT');
  // the authorization: written by THIS publisher's import-plan, sealed by the trusted key, live, for this exact plan
  let auth: Authorization | null = null;
  try {
    auth = getAuthorization(db, s, x.authorizationId);
  } catch {
    p.push('AUTHORIZATION_NOT_FOUND');
  }
  if (auth) {
    if (!db.get(`SELECT 1 AS x FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'PLAN_IMPORT' AND effect_key = ?`, [s.ws, s.ch, `plan-import:${s.ws}:${s.ch}:${auth.scope.planId}:${auth.scope.planVersion}:${auth.id}`])) p.push('AUTHORIZATION_NOT_IMPORTED_BY_PUBLISHER');
    p.push(...authorizationProblems(db, authority, clock, s, auth).map((e) => `AUTHORIZATION:${e}`));
    if (auth.scope.planId !== x.planId || auth.scope.planVersion !== x.planVersion || auth.scope.planDigest !== x.planDigest) p.push('AUTHORIZATION_NOT_FOR_THIS_PLAN');
    if (canonicalJson(auth.scope.platforms) !== '["youtube"]' || !auth.scope.accountIds.youtube) p.push('AUTHORIZATION_NOT_YOUTUBE_ONLY');
  }
  if (p.length) return fail(p);
  const a = auth!;
  let body: PlanBody;
  try {
    const plan = getPlan(db, s, x.planId, x.planVersion);
    if (plan.digest !== x.planDigest) return fail(['PLAN_DIGEST_MISMATCH']);
    body = plan.body;
  } catch {
    return fail(['PLAN_MISSING']);
  }
  const slot = body.slots.find((sl) => sl.slotId === x.slotId);
  if (!slot) return fail(['SLOT_NOT_IN_PLAN']);
  if (slot.platforms.length !== 1 || slot.platforms[0] !== 'youtube') p.push('SLOT_NOT_YOUTUBE_ONLY');
  // A7 review: a HOLD/DRAFT slot is never bindable, with or without an A3 block (A3 plans also need an explicit READY)
  if (slot.readiness !== undefined ? slot.readiness !== 'READY' : !!body.a3) p.push('SLOT_NOT_READY');
  const st = slotToUtc(slot.localDate, slot.localTime, body.timezone, slot.offsetPolicy);
  if (!st.ok) p.push(`SLOT_TIME_${st.reason}`);
  let deadline = 0;
  try {
    deadline = slotDeadlineMs(body, slot.localDate);
    if (deadline <= nowMs) p.push('SLOT_MISSED_HOLD');
  } catch {
    p.push('SLOT_DAY_INVALID');
  }
  // the master: exactly the owner-typed file, present and verified in the publisher spool
  const mp = MetadataManifestSchema.safeParse(x.manifest);
  if (!mp.success) return fail([...p, 'MANIFEST_INVALID']);
  const m = mp.data;
  if (m.workspaceId !== s.ws || m.channelId !== s.ch) p.push('MANIFEST_WRONG_CHANNEL');
  if (m.master.contentId !== x.contentId || m.master.revision !== x.contentRevision) p.push('MANIFEST_NOT_FOR_THIS_CONTENT');
  if (m.master.sha256 !== f.expected.artifactSha256) p.push('ARTIFACT_NOT_EXPECTED');
  if (m.master.label !== 'REAL_RENDER') p.push('MASTER_NOT_A_REAL_RENDER');
  if (!f.spoolMaster || f.spoolMaster.sha256 !== m.master.sha256 || f.spoolMaster.bytes !== m.master.bytes) p.push('ARTIFACT_NOT_IN_SPOOL');
  // destination: YouTube only, private, no publishAt, valid for the adapter, disclosure consistent with the manifest
  if (m.destinations.length !== 1 || m.destinations[0]!.meta.platform !== 'youtube') p.push('MANIFEST_NOT_YOUTUBE_ONLY');
  const dm = m.destinations[0];
  const yt = dm?.meta.platform === 'youtube' ? (dm.meta as Extract<A5DestinationMeta, { platform: 'youtube' }>) : null;
  if (dm && digest(dm.meta) !== dm.metaDigest) p.push('METADATA_DIGEST_MISMATCH');
  if (yt) {
    if (yt.privacyStatus !== 'private' || yt.publishAtUtc !== null) p.push('METADATA_NOT_PRIVATE_UNSCHEDULED');
    if (yt.containsSyntheticMedia !== m.disclosure.syntheticMedia) p.push('SYNTHETIC_MEDIA_DISCLOSURE_INCONSISTENT');
    p.push(...new YouTubeAdapter().validate(yt, m.master).map((e) => `INVALID_METADATA:${e}`));
  }
  if (m.disclosure.paidPromotion) p.push('PAID_PROMOTION_NEEDS_SEPARATE_REVIEW');
  // the connected channel and the plan's account: the account row may only ever point at that one channel
  if (!YT_CHANNEL.test(f.connectedChannelId)) p.push('YOUTUBE_NOT_CONNECTED');
  const accountId = a.scope.accountIds.youtube!;
  if (!/^[a-z0-9_-]{1,64}$/.test(accountId)) p.push('ACCOUNT_ID_INVALID');
  const acct = db.get<{ platform: string; external_id: string | null }>('SELECT platform, external_id FROM accounts WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, accountId]);
  if (acct && (acct.platform !== 'youtube' || (acct.external_id !== null && acct.external_id !== f.connectedChannelId))) p.push('ACCOUNT_BOUND_TO_OTHER_CHANNEL');
  // replay / reuse: one active binding per slot, one slot per artifact (ever), never a canary master
  const all = listSlotBindings(db, s);
  if (all.some((b) => b.planId === x.planId && b.slotId === x.slotId && !b.revoked)) p.push('SLOT_ALREADY_BOUND');
  if (all.some((b) => b.artifact.sha256 === m.master.sha256 && !(b.planId === x.planId && b.slotId === x.slotId))) p.push('ARTIFACT_ALREADY_BOUND_TO_OTHER_SLOT');
  if (all.some((b) => b.artifact.sha256 === m.master.sha256 && b.planId === x.planId && b.slotId === x.slotId && b.revoked)) p.push('ARTIFACT_BINDING_WAS_REVOKED');
  if (db.get(`SELECT 1 AS x FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'CANARY_BINDING' AND json_extract(body_json, '$.artifactSha256') = ? LIMIT 1`, [s.ws, s.ch, m.master.sha256])) p.push('ARTIFACT_IS_A_CANARY');
  // daily limit of the plan: active bindings on the same local date
  const sameDay = all.filter((b) => b.planId === x.planId && !b.revoked && b.slot.localDate === slot.localDate && b.slotId !== x.slotId).length;
  if (sameDay >= body.maxPerDay) p.push('DAILY_LIMIT_REACHED');
  // human playback of THIS master under the current key, and rights CLEARED for it
  const pb = getHumanPlayback(db, s, m.master.sha256, authority.keyId);
  const pbp = humanPlaybackProblems(authority, s, pb, m.master.sha256);
  p.push(...pbp);
  const att = rightsAttestation(x.rights, { contentId: x.contentId, masterSha256: m.master.sha256, humanPlaybackDigest: pb ? humanPlaybackDigest(pb) : '' });
  if (att.status !== 'CLEARED') p.push(`RIGHTS_${att.status}`, ...att.problems.slice(0, 5).map((e) => `RIGHTS:${e}`));
  if (p.length) return fail(p);
  const validUntil = new Date(Math.min(Date.parse(a.expiresAt), deadline)).toISOString();
  const subject: SlotBindingSubject = {
    kind: 'wr.slot-binding/1', workspaceId: s.ws, channelId: s.ch, authorizationId: a.id, planId: x.planId, planVersion: x.planVersion, planDigest: x.planDigest,
    slotId: x.slotId, slotDigest: digest(slot),
    slot: { localDate: slot.localDate, localTime: slot.localTime, timezone: body.timezone, topic: slot.topic, pillar: slot.pillar, format: slot.format },
    slotDeadlineUtc: new Date(deadline).toISOString(), contentId: x.contentId, contentRevision: x.contentRevision,
    artifact: { sha256: m.master.sha256, bytes: m.master.bytes, durationSec: m.master.durationSec, width: m.master.width, height: m.master.height },
    manifestDigest: digest(m), metadataDigest: dm!.metaDigest,
    metadata: { title: yt!.title, description: yt!.description, tags: [...yt!.tags], categoryId: yt!.categoryId, privacyStatus: 'private', publishAt: null, containsSyntheticMedia: yt!.containsSyntheticMedia, selfDeclaredMadeForKids: yt!.selfDeclaredMadeForKids },
    disclosure: { ...m.disclosure }, rights: x.rights, rightsDigest: att.digest, rightsStatus: 'CLEARED', humanPlaybackDigest: humanPlaybackDigest(pb!),
    destination: { platform: 'youtube', accountId, channelId: f.connectedChannelId }, validUntil, privateUnscheduledOnly: true, authorizesUpload: false,
  };
  return { subject, phrase: `BIND-SLOT ${x.planId} v${x.planVersion} ${x.slotId} ${m.master.sha256.slice(0, 16)} ${dm!.metaDigest.slice(0, 12)} ${nonce}`, submission: x, manifest: m };
}

/** Seals the binding with the TRUSTED key after the owner typed the exact phrase. Re-checks inside the transaction. */
export function sealSlotBinding(db: Db, clock: Clock, authority: OwnerAuthority, principal: Principal, s: Scope, prep: SlotBindingPrep, typed: string, facts: SlotBindingFacts): SlotBinding {
  requireOwner(principal, 'slot binding');
  if (!authority.keyId) throw new AppError('APPROVAL_REQUIRED', 'TRUSTED_KEY_REQUIRED');
  if (!authority.owns(principal)) throw new AppError('FORBIDDEN', 'owner session was not opened with the trusted key');
  if (typed.trim() !== prep.phrase) throw new AppError('VALIDATION_FAILED', 'OWNER_CONFIRMATION_MISMATCH');
  return db.tx(() => {
    const again = prepareSlotBinding(db, authority, clock, s, prep.submission, facts, 'recheck');
    if (digest({ ...again.subject, validUntil: '' }) !== digest({ ...prep.subject, validUntil: '' }) || Date.parse(prep.subject.validUntil) <= clock.nowMs()) throw new AppError('CONFLICT', 'publisher state changed since the subject was shown; run slot-bind again');
    const boundAt = clock.nowIso();
    const body = { ...prep.subject, boundAt, keyId: authority.keyId! };
    const b: SlotBinding = { ...body, seal: authority.seal(sealInput(body)) };
    const mKey = `manifest:${s.ws}:${s.ch}:${b.manifestDigest}`;
    if (!has(db, s, mKey)) receipt(db, clock, s, 'A5_METADATA_MANIFEST', mKey, { manifest: prep.manifest, digest: b.manifestDigest });
    const acct = db.get<{ external_id: string | null }>('SELECT external_id FROM accounts WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, b.destination.accountId]);
    if (!acct) db.run(`INSERT INTO accounts(workspace_id, channel_id, id, platform, display_name, external_id, verification, created_at) VALUES (?,?,?,?,?,?,?,?)`, [s.ws, s.ch, b.destination.accountId, 'youtube', 'YouTube (publisher upload grant)', b.destination.channelId, 'UNVERIFIED', boundAt]);
    else if (acct.external_id === null) db.run('UPDATE accounts SET external_id = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND external_id IS NULL', [b.destination.channelId, s.ws, s.ch, b.destination.accountId]);
    try {
      receipt(db, clock, s, 'SLOT_BINDING', bindKey(s, b.planId, b.slotId, b.artifact.sha256), b);
    } catch (e) {
      if (/UNIQUE/i.test(String((e as Error).message))) throw new AppError('CONFLICT', 'SLOT_BINDING_ALREADY_EXISTS (never overwritten)');
      throw e;
    }
    return b;
  });
}

/** Revocation only ever blocks (fail-safe), so any owner session may revoke. Final for that slot+artifact pair. */
export function revokeSlotBinding(db: Db, clock: Clock, principal: Principal, s: Scope, planId: string, slotId: string, reason: string): boolean {
  requireOwner(principal, 'revoke slot binding');
  const b = getActiveSlotBinding(db, s, planId, slotId);
  if (!b) return false;
  try {
    receipt(db, clock, s, 'SLOT_BINDING_REVOKED', bindRevokeKey(s, planId, slotId, b.artifact.sha256), { planId, slotId, artifactSha256: b.artifact.sha256, reason: reason.slice(0, 300) });
  } catch (e) {
    if (!/UNIQUE/i.test(String((e as Error).message))) throw e;
  }
  return true;
}

/**
 * The native extra gate for one slot binding. Evaluated before the owner phrase, again after it, inside the dispatcher's
 * send-intent transaction and at its final pre-network boundary (via A5DispatchDeps.extraGate). Can only add refusals.
 */
export function slotBindingProblems(db: Db, authority: OwnerAuthority | null, clock: Clock, s: Scope, b: SlotBinding, x?: A5DispatchInput): string[] {
  const out: string[] = [];
  const nowMs = clock.nowMs();
  const { seal, ...body } = b;
  if (!authority?.keyId || authority.keyId !== b.keyId || !authority.verify(sealInput(body), seal)) out.push('SLOT_BINDING_SEAL_INVALID');
  if (b.kind !== 'wr.slot-binding/1' || b.authorizesUpload !== false || b.privateUnscheduledOnly !== true) out.push('SLOT_BINDING_KIND');
  if (b.workspaceId !== s.ws || b.channelId !== s.ch) out.push('SLOT_BINDING_WRONG_SCOPE');
  if (has(db, s, bindRevokeKey(s, b.planId, b.slotId, b.artifact.sha256))) out.push('SLOT_BINDING_REVOKED');
  if (Date.parse(b.validUntil) <= nowMs) out.push('SLOT_BINDING_EXPIRED');
  if (Date.parse(b.slotDeadlineUtc) <= nowMs) out.push('SLOT_MISSED_HOLD');
  let auth: Authorization | null = null;
  try {
    auth = getAuthorization(db, s, b.authorizationId);
  } catch {
    out.push('AUTHORIZATION_NOT_FOUND');
  }
  if (auth) {
    out.push(...authorizationProblems(db, authority, clock, s, auth).map((e) => `AUTHORIZATION:${e}`));
    if (auth.scope.planId !== b.planId || auth.scope.planVersion !== b.planVersion || auth.scope.planDigest !== b.planDigest) out.push('AUTHORIZATION_NOT_FOR_THIS_PLAN');
    if (auth.scope.accountIds.youtube !== b.destination.accountId) out.push('ACCOUNT_NOT_IN_PLAN_AUTHORIZATION');
  }
  const newer = db.get<{ v: number | null }>('SELECT max(version) AS v FROM plans WHERE workspace_id = ? AND channel_id = ? AND plan_id = ?', [s.ws, s.ch, b.planId]);
  if (newer?.v != null && newer.v > b.planVersion) out.push('NEWER_PLAN_VERSION_EXISTS');
  try {
    const plan = getPlan(db, s, b.planId, b.planVersion);
    const slot = plan.body.slots.find((sl) => sl.slotId === b.slotId);
    if (!slot || digest(slot) !== b.slotDigest) out.push('SLOT_CHANGED');
  } catch {
    out.push('PLAN_MISSING');
  }
  try {
    const h = getHostState(db);
    if (h.emergencyStop) out.push('EMERGENCY_STOP');
    if (h.globalPause) out.push('PAUSED');
  } catch {
    out.push('HOST_STATE_UNAVAILABLE');
  }
  const rights = rightsAttestation(b.rights, { contentId: b.contentId, masterSha256: b.artifact.sha256, humanPlaybackDigest: b.humanPlaybackDigest });
  if (rights.status !== 'CLEARED' || rights.digest !== b.rightsDigest) out.push('SLOT_RIGHTS_CHANGED');
  const pb = getHumanPlayback(db, s, b.artifact.sha256, authority?.keyId ?? null);
  out.push(...humanPlaybackProblems(authority, s, pb, b.artifact.sha256));
  if (pb && humanPlaybackDigest(pb) !== b.humanPlaybackDigest) out.push('HUMAN_PLAYBACK_DIGEST_MISMATCH');
  if (x) {
    const sc = x.approval.scope;
    if (sc.planAuthorizationId !== b.authorizationId) out.push('APPROVAL_NOT_FROM_SLOT_AUTHORIZATION');
    if (sc.contentId !== b.contentId || sc.contentRevision !== b.contentRevision) out.push('APPROVAL_WRONG_CONTENT');
    if (sc.masterSha256 !== b.artifact.sha256 || sc.masterBytes !== b.artifact.bytes) out.push('APPROVAL_WRONG_MASTER');
    if (sc.manifestDigest !== b.manifestDigest || digest(x.manifest) !== b.manifestDigest) out.push('MANIFEST_NOT_THE_BOUND_ONE');
    if (sc.metadataDigest !== b.metadataDigest) out.push('METADATA_NOT_THE_BOUND_ONE');
    if (sc.rightsDigest !== b.rightsDigest) out.push('RIGHTS_NOT_THE_BOUND_ONE');
    if (sc.destination !== 'youtube' || sc.destinationExternalId !== b.destination.channelId || sc.accountId !== b.destination.accountId) out.push('DESTINATION_NOT_THE_BOUND_ONE');
    if (sc.scheduleUtc !== null || sc.mode !== 'LIVE') out.push('APPROVAL_NOT_PRIVATE_LIVE_UNSCHEDULED');
    try {
      const i = getIntent(db, s, x.intentId);
      if (i.slotId !== b.slotId || i.contentId !== b.contentId || i.destination !== 'youtube' || i.accountId !== b.destination.accountId) out.push('INTENT_NOT_FOR_THIS_SLOT');
    } catch {
      out.push('INTENT_NOT_FOUND');
    }
  }
  return [...new Set(out)];
}

// ---------- bounded batch authorization (A7-31): never blanket authority ----------
/**
 * A sealed owner contract that lets the protected publisher run `slot-upload` for listed slots WITHOUT a per-upload
 * phrase. It covers only slots of one imported plan version, at most `maxUploads` uploads, private and unscheduled,
 * until `validUntil`. It never authorizes unknown content: each slot still needs its own owner-sealed binding (exact
 * master, metadata, rights, human playback). Revocable at any time; re-checked at every dispatch.
 */
export interface SlotBatchSubject {
  kind: 'wr.slot-batch/1';
  workspaceId: string;
  channelId: string;
  batchId: string;
  authorizationId: string;
  planId: string;
  planVersion: number;
  planDigest: string;
  slotIds: string[];
  maxUploads: number;
  privacy: 'private';
  publishAt: null;
  requiresBoundSlot: true;
  requiresHumanPlayback: true;
  authorizesUnknownContent: false;
  validUntil: string;
}
export interface SlotBatch extends SlotBatchSubject {
  sealedAt: string;
  keyId: string;
  seal: string;
}
export function prepareSlotBatch(db: Db, authority: OwnerAuthority, clock: Clock, s: Scope, req: { authorizationId: string; slotIds: string[]; maxUploads: number; days: number }, nonce = randomBytes(4).toString('hex')): { subject: SlotBatchSubject; phrase: string } {
  const p: string[] = [];
  if (!authority.keyId) p.push('TRUSTED_KEY_REQUIRED');
  let auth: Authorization | null = null;
  try {
    auth = getAuthorization(db, s, req.authorizationId);
  } catch {
    return fail(['AUTHORIZATION_NOT_FOUND']);
  }
  p.push(...authorizationProblems(db, authority, clock, s, auth).map((e) => `AUTHORIZATION:${e}`));
  if (!db.get(`SELECT 1 AS x FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'PLAN_IMPORT' AND effect_key = ?`, [s.ws, s.ch, `plan-import:${s.ws}:${s.ch}:${auth.scope.planId}:${auth.scope.planVersion}:${auth.id}`])) p.push('AUTHORIZATION_NOT_IMPORTED_BY_PUBLISHER');
  const ids = [...new Set(req.slotIds)].sort();
  if (!ids.length || ids.length !== req.slotIds.length || ids.length > 31) p.push('SLOT_LIST_INVALID');
  if (!Number.isInteger(req.maxUploads) || req.maxUploads < 1 || req.maxUploads > ids.length) p.push('MAX_UPLOADS_INVALID');
  if (!Number.isInteger(req.days) || req.days < 1 || req.days > SLOT_BATCH_MAX_DAYS) p.push('DAYS_INVALID');
  let body: PlanBody | null = null;
  try {
    body = getPlan(db, s, auth.scope.planId, auth.scope.planVersion).body;
  } catch {
    p.push('PLAN_MISSING');
  }
  if (body) for (const id of ids) {
    const sl = body.slots.find((x) => x.slotId === id);
    if (!sl) p.push(`SLOT_NOT_IN_PLAN:${id}`.slice(0, 80));
    else if ((sl.readiness !== undefined ? sl.readiness !== 'READY' : !!body.a3) || sl.platforms.join(',') !== 'youtube') p.push(`SLOT_NOT_ELIGIBLE:${id}`.slice(0, 80));
  }
  if (p.length) return fail(p);
  const validUntil = new Date(Math.min(Date.parse(auth.expiresAt), clock.nowMs() + req.days * 86_400_000)).toISOString();
  const batchId = `sb-${randomBytes(6).toString('hex')}`;
  const subject: SlotBatchSubject = {
    kind: 'wr.slot-batch/1', workspaceId: s.ws, channelId: s.ch, batchId, authorizationId: auth.id, planId: auth.scope.planId, planVersion: auth.scope.planVersion, planDigest: auth.scope.planDigest,
    slotIds: ids, maxUploads: req.maxUploads, privacy: 'private', publishAt: null, requiresBoundSlot: true, requiresHumanPlayback: true, authorizesUnknownContent: false, validUntil,
  };
  return { subject, phrase: `BATCH ${subject.planId} v${subject.planVersion} ${ids.length}slots max${req.maxUploads} ${batchId} ${nonce}` };
}
export function sealSlotBatch(db: Db, clock: Clock, authority: OwnerAuthority, principal: Principal, s: Scope, prep: { subject: SlotBatchSubject; phrase: string }, typed: string): SlotBatch {
  requireOwner(principal, 'slot batch authorization');
  if (!authority.keyId || !authority.owns(principal)) throw new AppError('FORBIDDEN', 'slot batch needs the trusted owner session');
  if (typed.trim() !== prep.phrase) throw new AppError('VALIDATION_FAILED', 'OWNER_CONFIRMATION_MISMATCH');
  if (Date.parse(prep.subject.validUntil) <= clock.nowMs()) throw new AppError('CONFLICT', 'batch subject expired');
  const body = { ...prep.subject, sealedAt: clock.nowIso(), keyId: authority.keyId };
  const b: SlotBatch = { ...body, seal: authority.seal({ ...body }) };
  receipt(db, clock, s, 'SLOT_BATCH', batchKey(s, b.batchId), b);
  return b;
}
export function getSlotBatch(db: Db, s: Scope, batchId: string): SlotBatch | null {
  const r = db.get<{ b: string }>(`SELECT body_json AS b FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'SLOT_BATCH' AND effect_key = ?`, [s.ws, s.ch, batchKey(s, batchId)]);
  return r ? (JSON.parse(r.b) as SlotBatch) : null;
}
export function revokeSlotBatch(db: Db, clock: Clock, principal: Principal, s: Scope, batchId: string, reason: string): void {
  requireOwner(principal, 'revoke slot batch');
  try {
    receipt(db, clock, s, 'SLOT_BATCH_REVOKED', batchRevokeKey(s, batchId), { batchId, reason: reason.slice(0, 300) });
  } catch (e) {
    if (!/UNIQUE/i.test(String((e as Error).message))) throw e;
  }
}
const batchUses = (db: Db, s: Scope, batchId: string) =>
  db.get<{ n: number }>(`SELECT count(*) AS n FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'SLOT_UPLOAD_ATTEMPT' AND json_extract(body_json, '$.batchId') = ?`, [s.ws, s.ch, batchId])?.n ?? 0;
export function slotBatchProblems(db: Db, authority: OwnerAuthority | null, clock: Clock, s: Scope, batchId: string, b: SlotBinding): string[] {
  const x = getSlotBatch(db, s, batchId);
  if (!x) return ['BATCH_NOT_FOUND'];
  const out: string[] = [];
  const { seal, ...body } = x;
  if (!authority?.keyId || authority.keyId !== x.keyId || !authority.verify({ ...body }, seal)) out.push('BATCH_SEAL_INVALID');
  if (x.kind !== 'wr.slot-batch/1' || x.authorizesUnknownContent !== false || x.privacy !== 'private' || x.publishAt !== null) out.push('BATCH_KIND');
  if (x.workspaceId !== s.ws || x.channelId !== s.ch) out.push('BATCH_WRONG_SCOPE');
  if (has(db, s, batchRevokeKey(s, batchId))) out.push('BATCH_REVOKED');
  if (Date.parse(x.validUntil) <= clock.nowMs()) out.push('BATCH_EXPIRED');
  if (x.authorizationId !== b.authorizationId || x.planId !== b.planId || x.planVersion !== b.planVersion || x.planDigest !== b.planDigest) out.push('BATCH_NOT_FOR_THIS_PLAN');
  if (!x.slotIds.includes(b.slotId)) out.push('SLOT_NOT_IN_BATCH');
  if (batchUses(db, s, batchId) >= x.maxUploads) out.push('BATCH_EXHAUSTED');
  return out;
}

// ---------- slot upload through the GENERAL dispatcher ----------
export interface SlotUploadDeps {
  db: Db;
  clock: Clock;
  authority: OwnerAuthority;
  spool: PublisherSpool;
  /** pinned live transport (SyncLiveTransport) in the publisher; FixtureTransport/fixtureViaLiveExecutor in tests */
  transport: PublishTransport;
  /** maps the plan account's credential ref onto the vault connection (non-null = connected) */
  keychain: Keychain;
  connectedChannelId: string;
  out(o: unknown): void;
  readLine(): Promise<string>;
  nonce?: () => string;
  freshenToken?: () => Promise<string | null>;
  worker?: string;
}
export const slotCredentialRef = (s: Scope, accountId: string) => `wr/${s.ws}/${s.ch}/youtube/${accountId}`;

function releaseScope(s: Scope, b: SlotBinding, manifest: MetadataManifest): ReleaseApprovalScope {
  return {
    workspaceId: s.ws, channelId: s.ch, contentId: b.contentId, contentRevision: b.contentRevision, destination: 'youtube', accountId: b.destination.accountId,
    destinationExternalId: b.destination.channelId, masterSha256: b.artifact.sha256, masterBytes: b.artifact.bytes, metadataDigest: b.metadataDigest, manifestDigest: b.manifestDigest,
    rightsDigest: b.rightsDigest, disclosure: manifest.disclosure, scheduleUtc: null, timezone: b.slot.timezone, planAuthorizationId: b.authorizationId,
    humanPlaybackDigest: b.humanPlaybackDigest, approvalScope: 'SINGLE_POST', mode: 'LIVE',
  };
}
function loadManifest(db: Db, s: Scope, manifestDigest: string): MetadataManifest | null {
  const r = db.get<{ b: string }>(`SELECT body_json AS b FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'A5_METADATA_MANIFEST' AND effect_key = ?`, [s.ws, s.ch, `manifest:${s.ws}:${s.ch}:${manifestDigest}`]);
  if (!r) return null;
  const m = MetadataManifestSchema.safeParse((JSON.parse(r.b) as { manifest: unknown }).manifest);
  return m.success && digest(m.data) === manifestDigest ? m.data : null;
}
const intentFor = (db: Db, s: Scope, b: SlotBinding) =>
  db.get<{ id: string; state: string; version_hash: string }>('SELECT id, state, version_hash FROM publish_intents WHERE workspace_id = ? AND channel_id = ? AND destination = ? AND account_id = ? AND content_id = ? AND slot_id = ?', [s.ws, s.ch, 'youtube', b.destination.accountId, b.contentId, b.slotId]);

/** Every reason this slot must not be uploaded now (before any phrase). Empty = pass. */
export function slotUploadProblems(d: SlotUploadDeps, s: Scope, b: SlotBinding, batchId: string | null): string[] {
  const out = slotBindingProblems(d.db, d.authority, d.clock, s, b);
  if (batchId) out.push(...slotBatchProblems(d.db, d.authority, d.clock, s, batchId, b));
  if (!YT_CHANNEL.test(d.connectedChannelId)) out.push('YOUTUBE_NOT_CONNECTED');
  else if (d.connectedChannelId !== b.destination.channelId) out.push('CONNECTED_CHANNEL_NOT_THE_BOUND_ONE');
  if (!loadManifest(d.db, s, b.manifestDigest)) out.push('BOUND_MANIFEST_MISSING');
  try {
    if (d.keychain.get(slotCredentialRef(s, b.destination.accountId)) === null) out.push('ACCOUNT_NOT_CONNECTED');
  } catch {
    out.push('KEYCHAIN_UNAVAILABLE');
  }
  try {
    d.spool.refFor(b.artifact.sha256, b.artifact.bytes);
  } catch (e) {
    out.push(`SPOOL_INVALID:${(e as Error).message}`.slice(0, 120));
  }
  const i = intentFor(d.db, s, b);
  if (i && i.state !== 'LOCAL_QUEUED') out.push(`INTENT_ALREADY_${i.state}: run slot-status (never retried blindly)`);
  return [...new Set(out)];
}

export type SlotUploadResult = { exit: number; outcome: unknown };

/** slot-upload. Returns the process exit code. One upload at most; an uncertain outcome is HELD for slot-status. */
export async function runSlotUpload(d: SlotUploadDeps, s: Scope, planId: string, slotId: string, opts: { batchId?: string } = {}): Promise<number> {
  const S = 'slot-upload';
  const batchId = opts.batchId ?? null;
  const fail = (reason: string, extra: Record<string, unknown> = {}) => {
    d.out({ ok: false, step: S, reason: reason.slice(0, 240), ...extra });
    return 1;
  };
  const b = getActiveSlotBinding(d.db, s, planId, slotId);
  if (!b) return fail('SLOT_NOT_BOUND');
  const p1 = slotUploadProblems(d, s, b, batchId);
  if (p1.length) return fail('GATE_BLOCKED', { problems: p1 });
  const manifest = loadManifest(d.db, s, b.manifestDigest)!;
  const adapter = new YouTubeAdapter();
  const credentialRef = slotCredentialRef(s, b.destination.accountId);
  const idCtx = { accountId: b.destination.accountId, destinationExternalId: b.destination.channelId, credentialRef, marker: 'identity', spool: d.spool.refFor(b.artifact.sha256, b.artifact.bytes) };
  const id = adapter.identity(d.transport, idCtx);
  if (id.kind !== 'IDENTITY') return fail(`ACCOUNT_IDENTITY_UNVERIFIED:${id.kind}`);
  if (id.externalId !== b.destination.channelId) return fail('WRONG_ACCOUNT_IDENTITY', { bound: b.destination.channelId, tokenChannel: id.externalId });
  if (!batchId) {
    const nonce = (d.nonce ?? (() => randomBytes(4).toString('hex')))();
    const phrase = `UPLOAD-SLOT ${planId} ${slotId} ${b.artifact.sha256.slice(0, 16)} ${b.destination.channelId} ${b.metadataDigest.slice(0, 12)} ${nonce}`;
    d.out({
      step: 'authorize',
      subject: {
        destination: 'YouTube (one private upload, nothing else)', channelId: b.destination.channelId, plan: `${planId} v${b.planVersion}`, slot: { slotId, ...b.slot },
        video: b.artifact, metadata: b.metadata, metadataDigest: b.metadataDigest, rightsDigest: b.rightsDigest, maxUploads: 1, costUsd: 0, retry: 'NEVER (an unknown result is HELD for you)',
      },
      typeExactly: phrase,
    });
    if ((await d.readLine()).trim() !== phrase) return fail('OWNER_CONFIRMATION_MISMATCH', { consumed: false });
  }
  const p2 = slotUploadProblems(d, s, b, batchId);
  if (p2.length) return fail('GATE_BLOCKED_AFTER_CONFIRMATION', { problems: p2, consumed: false });
  if (d.freshenToken) {
    const tp = await d.freshenToken();
    if (tp) return fail(`TOKEN_REFRESH_FAILED:${tp}`, { consumed: false });
    const id2 = adapter.identity(d.transport, idCtx);
    if (id2.kind !== 'IDENTITY' || id2.externalId !== b.destination.channelId) return fail('ACCOUNT_IDENTITY_CHANGED_AFTER_CONFIRMATION', { consumed: false });
  }
  // the owner (or the sealed batch contract) authorizes; the trusted authority mints the single-post private approval
  const owner = d.authority.mintOwner(batchId ? `slot-batch:${batchId}` : 'owner-console');
  const approval = approveRelease(d.db, d.clock, d.authority, owner, s, releaseScope(s, b, manifest), { privateLive: true, ttlHours: 1 });
  const intent = upsertIntent(d.db, d.clock, s, { contentId: b.contentId, destination: 'youtube', accountId: b.destination.accountId, slotId: b.slotId }, b.metadataDigest);
  const cap = mintPrivateLiveCapability(d.authority, owner, d.transport, { approvalId: approval.id, workspaceId: s.ws, channelId: s.ch, destinationExternalId: b.destination.channelId, masterSha256: b.artifact.sha256, metadataDigest: b.metadataDigest, expiresAt: approval.expiresAt });
  const runId = `run-slot-${randomBytes(6).toString('hex')}`;
  const jobId = `${runId}-publish-a5-youtube`;
  createRun(d.db, d.clock, s, { id: runId, planId: b.planId, planVersion: b.planVersion, authorizationId: b.authorizationId, slotId: b.slotId, scenario: { kind: 'slot-upload', batchId }, includePublish: true, createdBy: 'owner' });
  enqueueJob(d.db, d.clock, s, { id: jobId, runId, kind: 'publish_a5', destination: 'youtube', payload: { intentId: intent.id, approvalId: approval.id }, sideEffect: true, maxAttempts: 1 });
  const worker = d.worker ?? 'publisher-slot';
  const claimed = claimNext(d.db, d.clock, { worker, leaseMs: 30 * 60_000, only: s, kinds: ['publish_a5'] });
  if (!claimed || claimed.id !== jobId) return fail('JOB_NOT_CLAIMABLE (paused or stopped?)', { consumed: false, intentId: intent.id, approvalId: approval.id });
  receipt(d.db, d.clock, s, 'SLOT_UPLOAD_ATTEMPT', `slotattempt:${s.ws}:${s.ch}:${b.planId}:${b.slotId}:${randomBytes(6).toString('hex')}`, { planId: b.planId, slotId: b.slotId, artifactSha256: b.artifact.sha256, approvalId: approval.id, intentId: intent.id, jobId, batchId }, intent.id);
  const deps: A5DispatchDeps = { db: d.db, clock: d.clock, authority: d.authority, spool: d.spool, keychain: d.keychain, transport: d.transport, adapters: { youtube: adapter }, privateLive: cap, extraGate: (sc, x) => slotBindingProblems(d.db, d.authority, d.clock, sc, b, x) };
  const rights = () => b.rights;
  const job = { id: claimed.id, fence: claimed.fence, worker };
  let outcome: ReturnType<typeof runA5PublishJob>;
  try {
    outcome = runA5PublishJob(deps, s, job, rights);
  } catch (e) {
    outcome = { kind: 'REFUSED', reason: `EXCEPTION:${(e as Error).message}`.slice(0, 160) };
  }
  const state = getIntent(d.db, s, intent.id).state;
  try {
    completeJob(d.db, d.clock, s, claimed.id, claimed.fence, worker, { to: outcome.kind === 'VERIFIED' || outcome.kind === 'ALREADY_VERIFIED' ? 'SUCCEEDED' : 'BLOCKED', reason: `${outcome.kind}:${state}`.slice(0, 200) });
  } catch {
    /* the outcome is in the intent and receipts; a lost lease never changes it */
  }
  receipt(d.db, d.clock, s, 'SLOT_UPLOAD_RESULT', `slotresult:${s.ws}:${s.ch}:${b.planId}:${b.slotId}:${randomBytes(6).toString('hex')}`, { planId: b.planId, slotId: b.slotId, intentId: intent.id, approvalId: approval.id, outcome, intentState: state }, intent.id);
  const ok = outcome.kind === 'VERIFIED' || outcome.kind === 'ALREADY_VERIFIED';
  d.out({ ok, step: S, planId, slotId, intentId: intent.id, approvalId: approval.id, intentState: state, outcome, next: ok ? `Invoke-Pub slot-status ${s.ws} ${s.ch} ${planId} ${slotId}` : state === 'LOCAL_QUEUED' ? 'nothing was sent; fix the reason and run slot-upload again' : `Invoke-Pub slot-status ${s.ws} ${s.ch} ${planId} ${slotId} (reconcile; no retry)` });
  return ok ? 0 : 1;
}

/**
 * A7-24: the non-secret record the studio needs to learn from real videos. Everything except the video id comes from the
 * SEALED slot binding (plan id/version/digest, the slot's pillar and format, the scope), so a later plan proposal can
 * never re-label a video. Written once to the publisher outbox after slot-upload / slot-status, and only for a VERIFIED
 * (PUBLISHED) private upload: no token, no title, no account data.
 * `publicAt` (F06) is set ONLY from a read-only videos.list readback that returned privacyStatus `public` for this exact
 * video id: it is the time of the FIRST such observation (`publicAtBasis`), so it can be later than the real switch but
 * never earlier (a settle age is never over-counted). Never taken from the private upload time, a file time or a schedule.
 * Until a public readback exists it is null and the studio counts the video as NOT_SETTLED.
 */
export interface SlotVideoRecord {
  schemaVersion: 'wr.yt-video-slot/2';
  workspaceId: string; channelId: string;
  planId: string; planVersion: number; planDigest: string; slotId: string;
  pillar: string; format: string;
  videoId: string; intentState: 'PUBLISHED';
  /** when the publisher FIRST recorded the verified (PUBLISHED) upload at a slot-upload/slot-status readback; not YouTube's own upload time */
  uploadedAt: string; publicAt: string | null; publicAtBasis: 'FIRST_OBSERVED_PUBLIC_READBACK' | null;
}
/** F06: one read-only videos.list readback of a VERIFIED slot upload (1 quota unit). Nothing is changed remotely. */
export type SlotPublicObservation = { ok: true; videoId: string; privacy: string | null; observedAt: string } | { ok: false; reason: string };
/** Outbox file name of a slot record. Ids match [a-z0-9_-] and never contain '.', so two (scope, plan, slot) never share a name. */
export const slotVideoRecordName = (s: Scope, planId: string, slotId: string) => `youtube-video-slot.${s.ws}.${s.ch}.${planId}.${slotId}.json`;
export function slotVideoRecord(db: Db, s: Scope, planId: string, slotId: string, nowIso: string, obs?: SlotPublicObservation): SlotVideoRecord | null {
  const b = listSlotBindings(db, s).find((x) => x.planId === planId && x.slotId === slotId);
  if (!b) return null;
  const i = intentFor(db, s, b);
  if (!i) return null;
  const intent = getIntent(db, s, i.id);
  if (intent.state !== 'PUBLISHED' || !intent.remoteId || !/^[A-Za-z0-9_-]{11}$/.test(intent.remoteId)) return null;
  const pub = obs?.ok === true && obs.videoId === intent.remoteId && obs.privacy === 'public' && Number.isFinite(Date.parse(obs.observedAt));
  return {
    schemaVersion: 'wr.yt-video-slot/2', workspaceId: s.ws, channelId: s.ch,
    planId, planVersion: b.planVersion, planDigest: b.planDigest, slotId,
    pillar: b.slot.pillar, format: b.slot.format,
    videoId: intent.remoteId, intentState: 'PUBLISHED', uploadedAt: nowIso,
    publicAt: pub ? obs.observedAt : null, publicAtBasis: pub ? 'FIRST_OBSERVED_PUBLIC_READBACK' : null,
  };
}

/** F06: read the privacy of a verified slot upload once, read-only. Any failure is a reason, never a guessed state. */
export function observeSlotPublicState(d: Pick<SlotUploadDeps, 'db' | 'clock' | 'transport'>, s: Scope, planId: string, slotId: string): SlotPublicObservation {
  const b = listSlotBindings(d.db, s).find((x) => x.planId === planId && x.slotId === slotId);
  if (!b) return { ok: false, reason: 'NOT_BOUND' };
  const i = intentFor(d.db, s, b);
  if (!i) return { ok: false, reason: 'NOT_UPLOADED' };
  const intent = getIntent(d.db, s, i.id);
  if (intent.state !== 'PUBLISHED' || !intent.remoteId || !/^[A-Za-z0-9_-]{11}$/.test(intent.remoteId)) return { ok: false, reason: 'UPLOAD_NOT_VERIFIED' };
  const ctx: PublishContext = { accountId: b.destination.accountId, destinationExternalId: b.destination.channelId, credentialRef: slotCredentialRef(s, b.destination.accountId), marker: intent.marker ?? '', spool: { path: '', sha256: b.artifact.sha256, bytes: b.artifact.bytes } };
  let r: ReturnType<YouTubeAdapter['status']>;
  try {
    r = new YouTubeAdapter().status(d.transport, intent.remoteId, ctx);
  } catch {
    return { ok: false, reason: 'READ_FAILED' };
  }
  if (r.kind !== 'REMOTE') return { ok: false, reason: `READ_${r.kind}` };
  if (r.remoteId !== intent.remoteId || r.status === 'NOT_FOUND') return { ok: false, reason: 'REMOTE_NOT_FOUND' };
  return { ok: true, videoId: intent.remoteId, privacy: r.privacy, observedAt: d.clock.nowIso() };
}

/** F04: fields that identify a slot record; an existing record that disagrees on any of them is never overwritten */
const SLOT_RECORD_IDENTITY = ['workspaceId', 'channelId', 'planId', 'planVersion', 'planDigest', 'slotId', 'pillar', 'format', 'videoId', 'intentState'] as const;
const SLOT_RECORD_V1_IDENTITY = ['workspaceId', 'channelId', 'planId', 'slotId', 'videoId'] as const;
export type SlotRecordMerge = { action: 'WRITE' | 'UNCHANGED'; record: SlotVideoRecord } | { action: 'CONFLICT'; reason: string };
/**
 * F04: combine an existing outbox record (null = none) with a freshly built one. The identity must match exactly (a v1
 * record: the fields v1 had); the first `uploadedAt` and the first public observation are kept (both are immutable once
 * written). Anything unreadable or of an unknown schema is a CONFLICT: the old file is kept and reported, never replaced.
 */
export function mergeSlotVideoRecord(prev: unknown, next: SlotVideoRecord): SlotRecordMerge {
  if (prev === null) return { action: 'WRITE', record: next };
  if (!prev || typeof prev !== 'object' || Array.isArray(prev)) return { action: 'CONFLICT', reason: 'EXISTING_RECORD_NOT_AN_OBJECT' };
  const p = prev as Record<string, unknown>;
  const v1 = p['schemaVersion'] === 'wr.yt-video-slot/1';
  if (!v1 && p['schemaVersion'] !== next.schemaVersion) return { action: 'CONFLICT', reason: 'EXISTING_RECORD_UNKNOWN_SCHEMA' };
  for (const k of v1 ? SLOT_RECORD_V1_IDENTITY : SLOT_RECORD_IDENTITY) if (p[k] !== next[k]) return { action: 'CONFLICT', reason: `IDENTITY_MISMATCH:${k}` };
  const prevUploaded = typeof p['uploadedAt'] === 'string' ? p['uploadedAt'] : null;
  const uploadedAt = prevUploaded !== null && Number.isFinite(Date.parse(prevUploaded)) ? prevUploaded : next.uploadedAt;
  // closeout review: an existing public date is kept only with its readback basis; any other non-null date is never
  // promoted to a trusted one (and never silently dropped): the record is kept and reported
  const prevPublic = p['publicAt'] ?? null;
  if (prevPublic !== null && (v1 || typeof prevPublic !== 'string' || !Number.isFinite(Date.parse(prevPublic)) || p['publicAtBasis'] !== 'FIRST_OBSERVED_PUBLIC_READBACK')) return { action: 'CONFLICT', reason: 'EXISTING_PUBLIC_DATE_UNTRUSTED' };
  const keepPublic = typeof prevPublic === 'string';
  const record: SlotVideoRecord = { ...next, uploadedAt, ...(keepPublic ? { publicAt: prevPublic, publicAtBasis: 'FIRST_OBSERVED_PUBLIC_READBACK' as const } : {}) };
  return { action: canonicalJson(record) === canonicalJson(p) ? 'UNCHANGED' : 'WRITE', record };
}
const SLOT_RECORD_MAX_BYTES = 64 * 1024;
/**
 * F04: persist a slot record in the protected outbox. The existing file is read safely (regular file, size cap); a new
 * version is written to a fresh temp file and renamed OVER the old one in one step, so an interruption leaves either the
 * old or the new record, never none (the temp name does not end in .json, so a reader never takes it for a record).
 */
export function persistSlotVideoRecord(outboxDir: string, s: Scope, planId: string, slotId: string, rec: SlotVideoRecord, hooks: { beforeReplace?: () => void } = {}): { action: 'WRITTEN' | 'UNCHANGED' } | { action: 'CONFLICT'; reason: string } {
  const f = path.join(outboxDir, slotVideoRecordName(s, planId, slotId));
  let prev: unknown = null;
  // closeout: resolved once; the opened handle must be the regular file that was checked; bounded read
  const r = readRegularFileBounded(f, SLOT_RECORD_MAX_BYTES);
  if (!r.ok && r.code !== 'MISSING') return { action: 'CONFLICT', reason: `EXISTING_RECORD_${r.code}` };
  if (r.ok) {
    try {
      prev = JSON.parse(r.text) as unknown;
    } catch {
      return { action: 'CONFLICT', reason: 'EXISTING_RECORD_UNREADABLE' };
    }
  }
  const m = mergeSlotVideoRecord(prev, rec);
  if (m.action === 'CONFLICT') return m;
  if (m.action === 'UNCHANGED') return { action: 'UNCHANGED' };
  const tmp = `${f}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(m.record, null, 2), { flag: 'wx' });
  try {
    hooks.beforeReplace?.();
    renameRetry(tmp, f);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  return { action: 'WRITTEN' };
}

/** slot-status: read-only status, and reconcile of an uncertain intent through the general dispatcher. */
export function runSlotStatus(d: Omit<SlotUploadDeps, 'readLine'>, s: Scope, planId: string, slotId: string): number {
  const S = 'slot-status';
  const b = listSlotBindings(d.db, s).find((x) => x.planId === planId && x.slotId === slotId);
  if (!b) {
    d.out({ ok: true, step: S, state: 'NOT_BOUND' });
    return 0;
  }
  const i = intentFor(d.db, s, b);
  if (!i) {
    d.out({ ok: true, step: S, state: b.revoked ? 'BOUND_REVOKED' : 'BOUND_NOT_UPLOADED', validUntil: b.validUntil });
    return 0;
  }
  const used = d.db.get<{ b: string }>(`SELECT body_json AS b FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'RELEASE_APPROVAL_USED' AND intent_id = ? ORDER BY created_at DESC LIMIT 1`, [s.ws, s.ch, i.id]);
  const intent = getIntent(d.db, s, i.id);
  if (!used || intent.state === 'LOCAL_QUEUED') {
    d.out({ ok: true, step: S, state: intent.state, intentId: i.id, note: 'nothing was sent' });
    return 0;
  }
  const approvalId = (JSON.parse(used.b) as { id: string }).id;
  let outcome: unknown = null;
  if (intent.state === 'RECONCILE_REQUIRED' || intent.state === 'UPLOAD_STARTED' || intent.state === 'UPLOAD_ACCEPTED' || intent.state === 'PROCESSING') {
    const deps: A5DispatchDeps = { db: d.db, clock: d.clock, authority: d.authority, spool: d.spool, keychain: d.keychain, transport: d.transport, adapters: { youtube: new YouTubeAdapter() }, extraGate: () => [] };
    try {
      outcome = reconcileA5ById(deps, s, { intentId: i.id, approvalId }, () => b.rights);
    } catch (e) {
      outcome = { kind: 'RECONCILE_FAILED', reason: (e as Error).message.slice(0, 160) };
    }
  }
  const now = getIntent(d.db, s, i.id);
  const ok = now.state === 'PUBLISHED';
  d.out({ ok, step: S, intentId: i.id, approvalId, state: now.state, remoteId: now.remoteId, reason: now.reason, ...(outcome ? { reconcile: outcome } : {}), ...(now.remoteId ? { studio: `https://studio.youtube.com/video/${now.remoteId}/edit` } : {}) });
  return ok ? 0 : 1;
}
