import { AppError, digest, type A5DestinationMeta, type A5Evidence, type A5Projection, type AdapterResult, type Authorization, type IntentState, type MetadataManifest, type Platform, type PublishContext, type PublishIntent, type PublisherAdapter, type PublishTransport, type ReleaseApproval, type TransportRequest, type TransportResult } from '@wr/contracts';
import { authorizationProblems, getHostState, type Clock, type Keychain, type OwnerAuthority } from '@wr/core';
import type { Db, Scope } from '@wr/storage';
import { getIntent } from './intents.ts';
import { executePublish, reconcileIntent, type JobOwner, type PublishOutcome, type ReconcileOutcome } from './publisher.ts';
import { consumeReleaseApproval, getHumanPlayback, humanPlaybackDigest, humanPlaybackProblems, releaseApprovalProblems } from './release-approval.ts';
import { AmbiguousOutcome, DefiniteRefusal, SimAuthError, TransientBeforeSend, type PublishPlatform, type RemoteObject } from './sim-platform.ts';
import type { PublisherSpool, SpoolRef } from './spool.ts';
import { isFixtureTransport } from './a5/fixture-transport.ts';

/**
 * WR-01.A5 dispatch (S1 + S4-S7). One destination, one approved post, through the A1 publisher state machine
 * (marker persisted before the call, remote id persisted as early as known, readback before "confirmed", ambiguity ->
 * reconcile, never a blind retry). This module is the ONLY path from an adapter to a transport, and it refuses anything
 * that is not the fixture transport: A5 has no live publishing.
 */

// ---------- live gate (deny by default) ----------
/** A5 constant. There is no configuration, env var or flag that turns live publishing on in this phase. */
export const LIVE_PUBLISHING_ENABLED = false as const;
/** Placeholder for the future live transport: every call refuses. Exists so tests can prove the gate. */
export class LiveTransportDisabled implements PublishTransport {
  readonly kind = 'live' as const;
  send(_req: TransportRequest, _ctx: { credentialRef: string }): TransportResult {
    throw new AppError('LIVE_DISABLED', 'live publishing transport is disabled in A5 (LIVE_PUBLISHING_READY = NO)');
  }
}
export function liveGateProblems(t: PublishTransport, a: ReleaseApproval): string[] {
  const out: string[] = [];
  if (t.kind !== 'fixture' || !isFixtureTransport(t)) out.push('LIVE_TRANSPORT_DISABLED');
  if (a.scope.mode !== 'FIXTURE') out.push('LIVE_APPROVAL_NOT_ALLOWED_IN_A5');
  if (LIVE_PUBLISHING_ENABLED as boolean) out.push('LIVE_FLAG_MUST_BE_FALSE_IN_A5');
  return out;
}

// ---------- pre-dispatch gate ----------
export interface A5Account {
  id: string;
  platform: Platform;
  externalId: string;
  credentialRef: string;
}
export interface A5DispatchDeps {
  db: Db;
  clock: Clock;
  authority: OwnerAuthority | null;
  spool: PublisherSpool;
  keychain: Keychain;
  transport: PublishTransport;
  adapters: Partial<Record<Platform, PublisherAdapter>>;
}
export interface A5DispatchInput {
  intentId: string;
  approval: ReleaseApproval;
  manifest: MetadataManifest;
  rights: { digest: string; status: 'CLEARED' | 'UNKNOWN' | 'REVOKED' };
  account: A5Account;
  planAuthorization: Authorization;
  /** Minimum lead time for a remote schedule (platform rule, e.g. Facebook >= 10 min). */
  minScheduleLeadMs?: number;
}
const REF_RE = /^wr\/([a-z0-9_-]+)\/([a-z0-9_-]+)\/(youtube|facebook|tiktok|composio)\/([a-z0-9_-]+)$/;

export function destinationMeta(m: MetadataManifest, p: Platform): { meta: A5DestinationMeta; metaDigest: string } | null {
  return m.destinations.find((d) => d.meta.platform === p) ?? null;
}
export function metaScheduleUtc(meta: A5DestinationMeta): string | null {
  if (meta.platform === 'youtube') return meta.publishAtUtc;
  if (meta.platform === 'facebook') return meta.scheduledPublishTimeUtc;
  return meta.suggestedPublishUtc;
}

/**
 * Every reason a dispatch must not happen, evaluated immediately before the call (T23). Empty = pass; UNKNOWN never passes.
 * Re-checks the CURRENT manifest/master/rights/plan/account/schedule against what the owner approved, so any edit,
 * revoke, expiry or re-plan after approval blocks the dispatch.
 */
export function a5DispatchProblems(d: A5DispatchDeps, s: Scope, x: A5DispatchInput): string[] {
  const out: string[] = [];
  const { db, clock, authority } = d;
  let intent: PublishIntent;
  try {
    intent = getIntent(db, s, x.intentId);
  } catch {
    return ['INTENT_NOT_FOUND'];
  }
  const sc = x.approval.scope;
  out.push(...liveGateProblems(d.transport, x.approval));
  out.push(...releaseApprovalProblems(db, authority, clock, s, x.approval, intent.id));
  const host = getHostState(db);
  if (host.emergencyStop) out.push('EMERGENCY_STOP');
  if (host.globalPause) out.push('PAUSED');
  if (host.activationState !== 'ACTIVE') out.push('HOST_NOT_ACTIVE');
  // identity binding: approval <-> intent <-> account <-> credential ref <-> manifest channel
  if (sc.destination !== intent.destination) out.push('WRONG_DESTINATION');
  if (sc.accountId !== intent.accountId || x.account.id !== intent.accountId) out.push('WRONG_ACCOUNT');
  if (x.account.platform !== intent.destination) out.push('ACCOUNT_PLATFORM_MISMATCH');
  if (x.account.externalId !== sc.destinationExternalId) out.push('WRONG_DESTINATION_EXTERNAL_ID');
  if (sc.contentId !== intent.contentId || sc.contentId !== x.manifest.master.contentId) out.push('WRONG_CONTENT');
  if (x.manifest.workspaceId !== s.ws || x.manifest.channelId !== s.ch) out.push('MANIFEST_WRONG_CHANNEL');
  const ref = REF_RE.exec(x.account.credentialRef);
  if (!ref || ref[1] !== s.ws || ref[2] !== s.ch || ref[3] !== intent.destination || ref[4] !== intent.accountId) out.push('CREDENTIAL_REF_NOT_BOUND');
  else {
    try {
      if (d.keychain.get(x.account.credentialRef) === null) out.push('ACCOUNT_NOT_CONNECTED');
    } catch {
      out.push('KEYCHAIN_UNAVAILABLE');
    }
  }
  // exact manifest / metadata / master / rights
  if (digest(x.manifest) !== sc.manifestDigest) out.push('MANIFEST_CHANGED_SINCE_APPROVAL');
  if (x.manifest.master.revision !== sc.contentRevision) out.push('CONTENT_REVISION_CHANGED');
  if (x.manifest.master.sha256 !== sc.masterSha256 || x.manifest.master.bytes !== sc.masterBytes) out.push('MASTER_CHANGED_SINCE_APPROVAL');
  if (digest(x.manifest.disclosure) !== digest(sc.disclosure)) out.push('DISCLOSURE_CHANGED_SINCE_APPROVAL');
  const dm = destinationMeta(x.manifest, intent.destination);
  if (!dm) out.push('NO_METADATA_FOR_DESTINATION');
  else {
    if (digest(dm.meta) !== dm.metaDigest || dm.metaDigest !== sc.metadataDigest) out.push('METADATA_CHANGED_SINCE_APPROVAL');
    if ((metaScheduleUtc(dm.meta) ?? null) !== sc.scheduleUtc) out.push('SCHEDULE_CHANGED_SINCE_APPROVAL');
    const ad = d.adapters[intent.destination];
    if (!ad) out.push('NO_ADAPTER');
    else out.push(...ad.validate(dm.meta, x.manifest.master).map((p) => `INVALID_METADATA:${p}`));
  }
  if (sc.scheduleUtc && Date.parse(sc.scheduleUtc) < clock.nowMs() + (x.minScheduleLeadMs ?? 0)) out.push('MISSED_SLOT_REVALIDATE');
  if (x.rights.status !== 'CLEARED') out.push(x.rights.status === 'REVOKED' ? 'RIGHTS_REVOKED' : 'RIGHTS_UNKNOWN');
  if (x.rights.digest !== sc.rightsDigest) out.push('RIGHTS_CHANGED_SINCE_APPROVAL');
  // plan authorization (A1/A3 gate) and the current human-playback gate for this exact master
  if (x.planAuthorization.id !== sc.planAuthorizationId) out.push('PLAN_AUTHORIZATION_MISMATCH');
  out.push(...authorizationProblems(db, authority, clock, s, x.planAuthorization));
  if (x.planAuthorization.scope.accountIds[intent.destination] !== intent.accountId) out.push('ACCOUNT_NOT_IN_PLAN_AUTHORIZATION');
  const pb = getHumanPlayback(db, s, sc.masterSha256);
  out.push(...humanPlaybackProblems(authority, s, pb, sc.masterSha256));
  if (pb && humanPlaybackDigest(pb) !== sc.humanPlaybackDigest) out.push('HUMAN_PLAYBACK_DIGEST_MISMATCH');
  // the actual bytes: verified spool copy, not a mutable path
  try {
    d.spool.refFor(sc.masterSha256, sc.masterBytes);
  } catch (e) {
    out.push(`SPOOL_INVALID:${(e as Error).message}`.slice(0, 120));
  }
  return [...new Set(out)];
}

// ---------- adapter -> A1 publisher bridge ----------
const iso = (t: string | null) => (t ? new Date(Date.parse(t)).toISOString().replace(/\.000Z$/, 'Z') : null);

/** Implements the A1 PublishPlatform with a PublisherAdapter + transport. Every upload re-verifies the spool bytes. */
export class AdapterBridge implements PublishPlatform {
  readonly visibilityDelayMs: number;
  readonly canSearchByMarker: boolean;
  private readonly a: PublisherAdapter;
  private readonly t: PublishTransport;
  private readonly ctx: PublishContext;
  private readonly meta: A5DestinationMeta;
  private readonly spool: PublisherSpool;
  private readonly spoolRef: SpoolRef;
  private readonly nowMs: () => number;
  constructor(a: PublisherAdapter, t: PublishTransport, ctx: PublishContext, meta: A5DestinationMeta, spool: PublisherSpool, opts: { visibilityDelayMs?: number; canSearchByMarker: boolean; nowMs: () => number }) {
    this.nowMs = opts.nowMs;
    this.a = a;
    this.t = t;
    this.ctx = ctx;
    this.meta = meta;
    this.spool = spool;
    this.spoolRef = ctx.spool;
    this.visibilityDelayMs = opts.visibilityDelayMs ?? 0;
    this.canSearchByMarker = opts.canSearchByMarker;
  }
  private c(marker: string): PublishContext {
    return { ...this.ctx, marker };
  }
  upload(platform: Platform, _s: Scope, accountId: string, marker: string, _scheduledFor: string | null): { remoteId: string } {
    if (platform !== this.a.platform || accountId !== this.ctx.accountId) throw new DefiniteRefusal('BRIDGE_BINDING_MISMATCH');
    if (this.t.kind !== 'fixture' || !isFixtureTransport(this.t)) throw new DefiniteRefusal('LIVE_TRANSPORT_DISABLED');
    try {
      this.spool.verify(this.spoolRef); // TOCTOU: re-hash the exact bytes right before the call
    } catch (e) {
      throw new DefiniteRefusal(`SPOOL_INVALID: ${(e as Error).message}`);
    }
    const prep = this.a.prepare(this.meta, this.c(marker));
    if ('kind' in prep) throw new DefiniteRefusal(`${prep.kind}: ${prep.reason}`);
    const r = this.a.initiate(this.t, prep, this.c(marker));
    switch (r.kind) {
      case 'ACCEPTED':
        return { remoteId: r.remoteId };
      case 'REMOTE':
        return { remoteId: r.remoteId };
      case 'RETRYABLE':
        throw new TransientBeforeSend(r.reason);
      case 'AUTH_REQUIRED':
        throw new SimAuthError(r.reason);
      case 'AMBIGUOUS':
        throw new AmbiguousOutcome(r.reason, r.remoteId ?? null);
      default:
        throw new DefiniteRefusal(`${r.kind}: ${r.reason}`);
    }
  }
  private toRemote(r: AdapterResult): RemoteObject | null {
    if (r.kind !== 'REMOTE') throw new AppError('RECONCILE_REQUIRED', `readback failed (${r.kind}); remote state unknown`);
    if (r.status === 'NOT_FOUND') return null;
    const expectSched = iso(metaScheduleUtc(this.meta));
    const base = { remoteId: r.remoteId, platform: this.a.platform, marker: r.marker, scheduledFor: iso(r.scheduledForUtc), visible: true } as const;
    if (r.status === 'FAILED') return { ...base, status: 'PUBLISHED', mismatch: `REMOTE_FAILED${r.detail ? `: ${r.detail}` : ''}` };
    if (r.status === 'PROCESSING') return { ...base, status: 'PROCESSING' };
    // A5 approvals are private/scheduled only: any other privacy on readback is held, never adopted.
    // Public is legitimate only for a scheduled post whose approved instant has passed (publishAt flipped it).
    const flipped = r.status === 'PUBLISHED' && !!expectSched && this.nowMs() >= Date.parse(expectSched);
    if (this.meta.platform === 'youtube' && r.privacy && r.privacy !== 'private' && !flipped) return { ...base, status: 'PUBLISHED', mismatch: `PRIVACY_MISMATCH: ${r.privacy}` };
    if (r.status === 'SCHEDULED') return { ...base, status: 'SCHEDULED' };
    return { ...base, status: 'PUBLISHED' }; // PUBLISHED or PRIVATE (final private upload)
  }
  getById(_platform: Platform, remoteId: string): RemoteObject | null {
    return this.toRemote(this.a.status(this.t, remoteId, this.ctx));
  }
  searchByMarker(_platform: Platform, _s: Scope, _accountId: string, marker: string): RemoteObject[] {
    const r = this.a.findByMarker(this.t, this.c(marker));
    if (!Array.isArray(r)) throw new AppError('RECONCILE_REQUIRED', `marker search unsupported: ${r.reason}`);
    // A failed search is NOT "no object": throw so reconcile keeps the destination unresolved (no blind retry).
    return r.map((x) => this.toRemote(x)).filter((o): o is RemoteObject => !!o);
  }
}

export type A5DispatchOutcome = PublishOutcome | { kind: 'GATE_BLOCKED'; reasons: string[] } | { kind: 'MANUAL_REQUIRED'; reason: string };

function bridgeFor(d: A5DispatchDeps, s: Scope, x: A5DispatchInput, intent: PublishIntent, opts: { visibilityDelayMs?: number }) {
  const ad = d.adapters[intent.destination]!;
  const dm = destinationMeta(x.manifest, intent.destination)!;
  const spool = d.spool.refFor(x.approval.scope.masterSha256, x.approval.scope.masterBytes);
  const ctx: PublishContext = { accountId: intent.accountId, destinationExternalId: x.approval.scope.destinationExternalId, credentialRef: x.account.credentialRef, marker: intent.marker ?? '', spool };
  const search = ad.findByMarker(d.transport, { ...ctx, marker: 'probe' });
  // canSearchByMarker is a static capability; a probe that returns UNSUPPORTED means reconcile must hold instead.
  return { ad, dm, ctx, bridge: new AdapterBridge(ad, d.transport, ctx, dm.meta, d.spool, { visibilityDelayMs: opts.visibilityDelayMs, canSearchByMarker: Array.isArray(search), nowMs: () => d.clock.nowMs() }) };
}

/**
 * Dispatch one approved destination. Order: full gate -> account identity readback -> bind approval to this intent ->
 * A1 executePublish (fenced, marker before call, early remote id, readback). TikTok and other manual-only adapters stop
 * at MANUAL_REQUIRED before anything is consumed.
 */
export function dispatchA5(d: A5DispatchDeps, s: Scope, x: A5DispatchInput, job: JobOwner, opts: { visibilityDelayMs?: number } = {}): A5DispatchOutcome {
  const problems = a5DispatchProblems(d, s, x);
  if (problems.length) return { kind: 'GATE_BLOCKED', reasons: problems };
  const intent = getIntent(d.db, s, x.intentId);
  const { ad, dm, ctx, bridge } = bridgeFor(d, s, x, intent, opts);
  const prep = ad.prepare(dm.meta, { ...ctx, marker: `wr-${intent.id}-r${intent.versionRev}` });
  if ('kind' in prep && prep.kind === 'MANUAL_REQUIRED') return { kind: 'MANUAL_REQUIRED', reason: prep.reason };
  if ('kind' in prep) return { kind: 'GATE_BLOCKED', reasons: [`PREPARE_${prep.kind}:${prep.reason}`] }; // nothing consumed
  if (intent.state === 'LOCAL_QUEUED') {
    const id = ad.identity(d.transport, ctx);
    if (id.kind !== 'IDENTITY') return { kind: 'GATE_BLOCKED', reasons: [`ACCOUNT_IDENTITY_UNVERIFIED:${id.kind}`] };
    if (id.externalId !== x.approval.scope.destinationExternalId) return { kind: 'GATE_BLOCKED', reasons: ['WRONG_ACCOUNT_IDENTITY'] };
    consumeReleaseApproval(d.db, d.clock, s, x.approval, intent.id);
  }
  return executePublish(d.db, d.clock, bridge, s, intent.id, job, x.approval.scope.scheduleUtc);
}

/** Reconcile an UNKNOWN_REMOTE_STATE destination through its adapter (readback by id, then marker where provable). */
export function reconcileA5(d: A5DispatchDeps, s: Scope, x: A5DispatchInput, opts: { visibilityDelayMs?: number; visibilityWindowMs?: number } = {}): ReconcileOutcome {
  const intent = getIntent(d.db, s, x.intentId);
  if (!d.adapters[intent.destination]) throw new AppError('NOT_FOUND', 'no adapter for destination');
  const { bridge } = bridgeFor(d, s, x, intent, opts);
  return reconcileIntent(d.db, d.clock, bridge, s, intent.id, x.approval.scope.scheduleUtc, { visibilityWindowMs: opts.visibilityWindowMs });
}

// ---------- ADR-A5-01 state projection (no migration) ----------
export interface A5ProjectionCtx {
  metadataValid: boolean;
  approved: boolean;
  gateOk: boolean;
  cancelRequested: boolean;
  fixture: boolean;
}
/** Projects the stored A1 intent state onto the 14 A5 destination states. Evidence says what the state is based on. */
export function projectA5(intent: Pick<PublishIntent, 'state' | 'reason'> | null, c: A5ProjectionCtx): A5Projection {
  const ev = (e: A5Evidence): A5Evidence => (c.fixture && e === 'REMOTE_VERIFIED' ? 'FIXTURE' : e);
  if (!intent) return { state: !c.metadataValid ? 'DRAFT' : c.approved ? 'APPROVED' : 'VALIDATED', evidence: 'LOCAL_ONLY', from: 'NO_INTENT' };
  const st: IntentState = intent.state;
  const remoteish: IntentState[] = ['UPLOAD_STARTED', 'UPLOAD_ACCEPTED', 'PROCESSING', 'RECONCILE_REQUIRED', 'REMOTE_SCHEDULED'];
  if (c.cancelRequested && remoteish.includes(st)) return { state: 'CANCEL_REQUESTED', evidence: 'LOCAL_ONLY', from: st };
  switch (st) {
    case 'LOCAL_QUEUED':
      if (intent.reason?.startsWith('definite pre-send failure') || intent.reason?.startsWith('no remote object')) return { state: 'RETRYABLE', evidence: 'LOCAL_ONLY', from: st };
      return { state: !c.metadataValid ? 'DRAFT' : !c.approved ? 'VALIDATED' : c.gateOk ? 'READY' : 'APPROVED', evidence: 'LOCAL_ONLY', from: st };
    case 'UPLOAD_STARTED':
      return { state: 'UPLOAD_IN_PROGRESS', evidence: 'LOCAL_ONLY', from: st };
    case 'UPLOAD_ACCEPTED':
    case 'PROCESSING':
      return { state: 'PROCESSING', evidence: ev('REMOTE_VERIFIED'), from: st };
    case 'REMOTE_SCHEDULED':
      return { state: 'SCHEDULED_CONFIRMED', evidence: ev('REMOTE_VERIFIED'), from: st };
    case 'PUBLISHED':
      return { state: 'PUBLISHED_CONFIRMED', evidence: ev('REMOTE_VERIFIED'), from: st };
    case 'RECONCILE_REQUIRED':
      return { state: 'UNKNOWN_REMOTE_STATE', evidence: 'LOCAL_ONLY', from: st };
    case 'MANUAL_REQUIRED':
      return { state: 'MANUAL_REQUIRED', evidence: 'LOCAL_ONLY', from: st };
    case 'MANUAL_DONE':
      // Owner said it is posted. Not remote-verified: stays MANUAL_REQUIRED with OWNER_REPORTED evidence.
      return { state: 'MANUAL_REQUIRED', evidence: 'OWNER_REPORTED', from: st };
    case 'CANCELLED':
      // Only reachable before any remote effect, so nothing remote exists: locally confirmed.
      return { state: 'CANCELLED_CONFIRMED', evidence: 'LOCAL_ONLY', from: st };
    case 'BLOCKED':
    case 'MISSED_SCHEDULE':
      return { state: 'BLOCKED', evidence: 'LOCAL_ONLY', from: st };
  }
}
