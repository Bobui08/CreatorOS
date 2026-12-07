import { randomUUID } from 'node:crypto';
import { AppError, digest, MetadataManifestSchema, type A5DestinationMeta, type A5Evidence, type A5Projection, type AdapterResult, type Authorization, type IntentState, type MetadataManifest, type Platform, type PublishContext, type PublishIntent, type PublisherAdapter, type PublishTransport, type ReleaseApproval, type SendJournalEvent, type TransportCtx, type TransportRequest, type TransportResult } from '@wr/contracts';
import { assertOwnership, authorizationProblems, getAuthorization, getHostState, requireOwner, type Clock, type Keychain, type OwnerAuthority, type Principal } from '@wr/core';
import type { Db, Scope } from '@wr/storage';
import { getIntent, setIntentState } from './intents.ts';
import { adoptVerifiedRemote, executePublish, reconcileIntent, type JobOwner, type PublishOutcome, type ReconcileOutcome } from './publisher.ts';
import { consumeReleaseApproval, getHumanPlayback, getReleaseApproval, humanPlaybackDigest, humanPlaybackProblems, releaseApprovalProblems, releaseApprovalUsedBy } from './release-approval.ts';
import { rightsAttestation, type A5RightsProvider } from './a5/rights.ts';
import { AmbiguousOutcome, DefiniteRefusal, SimAuthError, TransientBeforeSend, type PublishPlatform, type RemoteObject } from './sim-platform.ts';
import type { PublisherSpool, SpoolRef } from './spool.ts';
import { isFixtureTransport } from './a5/fixture-transport.ts';
import { isPinnedLiveTransport } from './a5/live/sync-transport.ts';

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
  send(_req: TransportRequest, _ctx: TransportCtx): TransportResult {
    throw new AppError('LIVE_DISABLED', 'live publishing transport is disabled in A5 (LIVE_PUBLISHING_READY = NO)');
  }
}
export function liveGateProblems(t: PublishTransport, a: ReleaseApproval, cap: PrivateLiveCapability | null = null, nowMs = Date.now()): string[] {
  const out: string[] = [];
  if (LIVE_PUBLISHING_ENABLED as boolean) out.push('LIVE_FLAG_MUST_BE_FALSE_IN_A5');
  if (a.scope.mode === 'FIXTURE' || !cap) {
    if (t.kind !== 'fixture' || !isFixtureTransport(t)) out.push('LIVE_TRANSPORT_DISABLED');
    if (a.scope.mode !== 'FIXTURE') out.push('LIVE_APPROVAL_NOT_ALLOWED_IN_A5');
    return out;
  }
  return [...out, ...privateLiveProblems(t, a, cap, nowMs)];
}

// ---------- A6 S7: private-live capability (deny by default; not a global switch) ----------
/**
 * What one private-live capability allows: ONE YouTube upload, private, no publishAt, of this exact approval, channel,
 * master and metadata, before expiresAt. LIVE_PUBLISHING_ENABLED stays false; nothing else becomes live.
 */
export interface PrivateLiveGrant {
  approvalId: string;
  workspaceId: string;
  channelId: string;
  destinationExternalId: string;
  masterSha256: string;
  metadataDigest: string;
  expiresAt: string;
}
export interface PrivateLiveCapability {
  readonly grant: Readonly<PrivateLiveGrant>;
}
/** Capabilities actually minted here, each bound to the one pinned transport instance it was minted for. */
const MINTED = new WeakMap<object, PublishTransport>();
/**
 * Minted only by the native publisher runtime: owner principal, the TRUSTED (sealed) publisher authority, and a pinned
 * transport instance (a live SyncLiveTransport, or a FixtureTransport in tests). A self-declared object is never a capability.
 */
export function mintPrivateLiveCapability(authority: OwnerAuthority, principal: Principal, transport: PublishTransport, grant: PrivateLiveGrant): PrivateLiveCapability {
  requireOwner(principal, 'private-live capability');
  if (!authority.keyId) throw new AppError('FORBIDDEN', 'private-live capability needs the trusted publisher authority');
  if (!isPinnedLiveTransport(transport) && !isFixtureTransport(transport)) throw new AppError('FORBIDDEN', 'private-live capability needs a pinned transport instance');
  if (!(Date.parse(grant.expiresAt) > 0)) throw new AppError('VALIDATION_FAILED', 'expiresAt invalid');
  const cap: PrivateLiveCapability = Object.freeze({ grant: Object.freeze({ ...grant }) });
  MINTED.set(cap, transport);
  return cap;
}
export function privateLiveProblems(t: PublishTransport, a: ReleaseApproval, cap: PrivateLiveCapability, nowMs: number): string[] {
  const bound = MINTED.get(cap);
  if (!bound) return ['PRIVATE_LIVE_CAPABILITY_NOT_MINTED'];
  const out: string[] = [];
  const g = cap.grant;
  const sc = a.scope;
  if (bound !== t) out.push('PRIVATE_LIVE_CAPABILITY_OTHER_TRANSPORT');
  if (!isPinnedLiveTransport(t) && !isFixtureTransport(t)) out.push('LIVE_TRANSPORT_NOT_PINNED');
  if (sc.mode !== 'LIVE') out.push('PRIVATE_LIVE_NEEDS_LIVE_APPROVAL');
  if (g.approvalId !== a.id) out.push('PRIVATE_LIVE_WRONG_APPROVAL');
  if (sc.destination !== 'youtube') out.push('PRIVATE_LIVE_YOUTUBE_ONLY');
  if (g.workspaceId !== sc.workspaceId || g.channelId !== sc.channelId) out.push('PRIVATE_LIVE_WRONG_SCOPE');
  if (g.destinationExternalId !== sc.destinationExternalId) out.push('PRIVATE_LIVE_WRONG_DESTINATION');
  if (g.masterSha256 !== sc.masterSha256) out.push('PRIVATE_LIVE_WRONG_MASTER');
  if (g.metadataDigest !== sc.metadataDigest) out.push('PRIVATE_LIVE_WRONG_METADATA');
  if (sc.scheduleUtc !== null) out.push('PRIVATE_LIVE_SCHEDULE_NOT_ALLOWED');
  if (!(Date.parse(g.expiresAt) > nowMs)) out.push('PRIVATE_LIVE_CAPABILITY_EXPIRED');
  return out;
}
/** True when this deps/approval pair may use a non-fixture transport right now (private-live only). */
function privateLiveOk(d: Pick<A5DispatchDeps, 'transport' | 'privateLive' | 'clock'>, a: ReleaseApproval): boolean {
  return !!d.privateLive && a.scope.mode === 'LIVE' && liveGateProblems(d.transport, a, d.privateLive, d.clock.nowMs()).length === 0;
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
  /**
   * CP-C (CR-CPB-03): extra gate supplied by the native publisher runtime (trusted canary binding, rights and revocation).
   * Evaluated with every other check here, so it also runs at the final pre-network boundary. It can only add refusals.
   */
  extraGate?: (s: Scope, x: A5DispatchInput) => string[];
  /** A6 S7: the one private-live capability for this dispatch (absent = fixture only, as in A5). */
  privateLive?: PrivateLiveCapability;
}
export interface A5DispatchInput {
  intentId: string;
  approval: ReleaseApproval;
  manifest: MetadataManifest;
  /** `binding` is set when rights come from the A4 receipts (loadA5DispatchInput); the gate then checks it too. */
  rights: { digest: string; status: 'CLEARED' | 'UNKNOWN' | 'REVOKED'; binding?: { masterSha256: string; humanPlaybackDigest: string } };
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
  out.push(...liveGateProblems(d.transport, x.approval, d.privateLive ?? null, clock.nowMs()));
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
    // A6 S7: a live approval is private and unscheduled, whatever the schema allows (no visibility upgrade, no publishAt)
    if (sc.mode === 'LIVE' && (dm.meta.platform !== 'youtube' || dm.meta.privacyStatus !== 'private' || dm.meta.publishAtUtc !== null)) out.push('PRIVATE_LIVE_META_NOT_PRIVATE_UNSCHEDULED');
    const ad = d.adapters[intent.destination];
    if (!ad) out.push('NO_ADAPTER');
    else out.push(...ad.validate(dm.meta, x.manifest.master).map((p) => `INVALID_METADATA:${p}`));
  }
  if (sc.scheduleUtc && Date.parse(sc.scheduleUtc) < clock.nowMs() + (x.minScheduleLeadMs ?? 0)) out.push('MISSED_SLOT_REVALIDATE');
  if (x.rights.status !== 'CLEARED') out.push(x.rights.status === 'REVOKED' ? 'RIGHTS_REVOKED' : 'RIGHTS_UNKNOWN');
  if (x.rights.digest !== sc.rightsDigest) out.push('RIGHTS_CHANGED_SINCE_APPROVAL');
  if (x.rights.binding && (x.rights.binding.masterSha256 !== sc.masterSha256 || x.rights.binding.humanPlaybackDigest !== sc.humanPlaybackDigest)) out.push('RIGHTS_NOT_BOUND_TO_APPROVED_MASTER');
  // plan authorization (A1/A3 gate) and the current human-playback gate for this exact master
  if (x.planAuthorization.id !== sc.planAuthorizationId) out.push('PLAN_AUTHORIZATION_MISMATCH');
  out.push(...authorizationProblems(db, authority, clock, s, x.planAuthorization));
  if (x.planAuthorization.scope.accountIds[intent.destination] !== intent.accountId) out.push('ACCOUNT_NOT_IN_PLAN_AUTHORIZATION');
  const pb = getHumanPlayback(db, s, sc.masterSha256, authority?.keyId ?? null);
  out.push(...humanPlaybackProblems(authority, s, pb, sc.masterSha256));
  if (pb && humanPlaybackDigest(pb) !== sc.humanPlaybackDigest) out.push('HUMAN_PLAYBACK_DIGEST_MISMATCH');
  // a trusted (CP-C) authority means the native publisher runtime: it must supply the binding gate (review P2-4)
  if (authority?.keyId && !d.extraGate) out.push('CANARY_BINDING_GATE_MISSING');
  if (d.extraGate) {
    try {
      out.push(...d.extraGate(s, x));
    } catch (e) {
      out.push(`EXTRA_GATE_FAILED:${(e as Error).message}`.slice(0, 120));
    }
  }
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
  /** CR-A5-15: a real platform never proves "no effect" by marker absence. */
  readonly absenceProvesNoEffect = false;
  private readonly finalGate: (() => string[]) | null;
  private readonly journal: ((e: SendJournalEvent) => void) | null;
  private readonly a: PublisherAdapter;
  private readonly t: PublishTransport;
  private readonly ctx: PublishContext;
  private readonly meta: A5DestinationMeta;
  private readonly spool: PublisherSpool;
  private readonly spoolRef: SpoolRef;
  private readonly nowMs: () => number;
  private readonly liveOk: () => boolean;
  constructor(a: PublisherAdapter, t: PublishTransport, ctx: PublishContext, meta: A5DestinationMeta, spool: PublisherSpool, opts: { visibilityDelayMs?: number; canSearchByMarker: boolean; nowMs: () => number; finalGate?: () => string[]; journal?: (e: SendJournalEvent) => void; liveOk?: () => boolean }) {
    this.nowMs = opts.nowMs;
    this.liveOk = opts.liveOk ?? (() => false);
    this.finalGate = opts.finalGate ?? null;
    this.journal = opts.journal ?? null;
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
    // A5: fixture only. A6 S7: a pinned live transport only while the private-live capability passes for this approval.
    if (!(this.t.kind === 'fixture' && isFixtureTransport(this.t)) && !this.liveOk()) throw new DefiniteRefusal('LIVE_TRANSPORT_DISABLED');
    // CR-A5-08: open the spool file once, verify it from that descriptor and stream the same descriptor (hash-while-send).
    let handle: ReturnType<PublisherSpool['openForSend']>;
    try {
      handle = this.spool.openForSend(this.spoolRef);
    } catch (e) {
      throw new DefiniteRefusal(`SPOOL_INVALID: ${(e as Error).message}`);
    }
    let r: AdapterResult;
    try {
      const prep = this.a.prepare(this.meta, this.c(marker));
      if ('kind' in prep) throw new DefiniteRefusal(`${prep.kind}: ${prep.reason}`);
      // CR-A5-10: final pre-network boundary. Nothing has been sent yet, so a refusal here is definite (BLOCKED).
      const late = this.finalGate?.() ?? [];
      if (late.length) throw new DefiniteRefusal(`FINAL_GATE: ${late.join(',')}`.slice(0, 280));
      r = this.a.initiate(this.t, prep, { ...this.c(marker), upload: handle, ...(this.journal ? { journal: this.journal } : {}) });
    } finally {
      handle.close();
    }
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

function bridgeFor(d: A5DispatchDeps, s: Scope, x: A5DispatchInput, intent: PublishIntent, opts: { visibilityDelayMs?: number; finalGate?: () => string[] }) {
  const ad = d.adapters[intent.destination]!;
  const dm = destinationMeta(x.manifest, intent.destination)!;
  const spool = d.spool.refFor(x.approval.scope.masterSha256, x.approval.scope.masterBytes);
  const ctx: PublishContext = { accountId: intent.accountId, destinationExternalId: x.approval.scope.destinationExternalId, credentialRef: x.account.credentialRef, marker: intent.marker ?? '', spool };
  const search = ad.findByMarker(d.transport, { ...ctx, marker: 'probe' });
  // canSearchByMarker is a static capability; a probe that returns UNSUPPORTED means reconcile must hold instead.
  return { ad, dm, ctx, bridge: new AdapterBridge(ad, d.transport, ctx, dm.meta, d.spool, { visibilityDelayMs: opts.visibilityDelayMs, canSearchByMarker: Array.isArray(search), nowMs: () => d.clock.nowMs(), journal: (e) => writeSendJournal(d, s, intent.id, e), liveOk: () => privateLiveOk(d, x.approval), ...(opts.finalGate ? { finalGate: opts.finalGate } : {}) }) };
}

/** CR-A5-15: append-only send journal (receipts). Redacted: never a session upload_id, token or credential value. */
export function writeSendJournal(d: Pick<A5DispatchDeps, 'db' | 'clock'>, s: Scope, intentId: string, e: SendJournalEvent): void {
  const now = d.clock.nowIso();
  d.db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,?,?,?)', [
    s.ws, s.ch, `sj-${randomUUID()}`, `a5journal:${intentId}:${randomUUID()}`, 'A5_SEND_JOURNAL', intentId, JSON.stringify(e), now,
  ]);
}
export function listSendJournal(db: Db, s: Scope, intentId: string): SendJournalEvent[] {
  return db
    .all<{ b: string }>(`SELECT body_json AS b FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'A5_SEND_JOURNAL' AND intent_id = ? ORDER BY created_at, rowid`, [s.ws, s.ch, intentId])
    .map((r) => JSON.parse(r.b) as SendJournalEvent);
}

/**
 * Dispatch one approved destination. Order: full gate -> account identity readback -> bind approval to this intent ->
 * A1 executePublish (fenced, marker before call, early remote id, readback). TikTok and other manual-only adapters stop
 * at MANUAL_REQUIRED before anything is consumed.
 */
export function dispatchA5(d: A5DispatchDeps, s: Scope, x: A5DispatchInput, job: JobOwner, opts: { visibilityDelayMs?: number; reload?: () => A5DispatchInput } = {}): A5DispatchOutcome {
  const problems = a5DispatchProblems(d, s, x);
  if (problems.length) return { kind: 'GATE_BLOCKED', reasons: problems };
  const intent = getIntent(d.db, s, x.intentId);
  // CR-A5-10: the whole gate again (trusted state reloaded by id when available) inside the send-intent transaction and
  // at the final pre-network boundary, plus the job lease at that boundary.
  const recheck = (): string[] => {
    let cur: A5DispatchInput;
    try {
      cur = opts.reload ? opts.reload() : x;
    } catch (e) {
      return [`RELOAD_FAILED:${(e as Error).message}`.slice(0, 120)];
    }
    if (digest(cur.approval) !== digest(x.approval) || digest(cur.manifest) !== digest(x.manifest)) return ['DISPATCH_INPUT_CHANGED'];
    return a5DispatchProblems(d, s, cur);
  };
  const finalGate = (): string[] => {
    const out = recheck();
    try {
      assertOwnership(d.db, d.clock, s, job.id, job.fence, job.worker);
    } catch {
      out.push('LEASE_LOST');
    }
    return out;
  };
  const { ad, dm, ctx, bridge } = bridgeFor(d, s, x, intent, { ...opts, finalGate });
  const prep = ad.prepare(dm.meta, { ...ctx, marker: `wr-${intent.id}-r${intent.versionRev}` });
  if ('kind' in prep && prep.kind === 'MANUAL_REQUIRED') return { kind: 'MANUAL_REQUIRED', reason: prep.reason };
  if ('kind' in prep) return { kind: 'GATE_BLOCKED', reasons: [`PREPARE_${prep.kind}:${prep.reason}`] }; // nothing consumed
  if (intent.state === 'LOCAL_QUEUED') {
    const id = ad.identity(d.transport, ctx);
    if (id.kind !== 'IDENTITY') return { kind: 'GATE_BLOCKED', reasons: [`ACCOUNT_IDENTITY_UNVERIFIED:${id.kind}`] };
    if (id.externalId !== x.approval.scope.destinationExternalId) return { kind: 'GATE_BLOCKED', reasons: ['WRONG_ACCOUNT_IDENTITY'] };
    consumeReleaseApproval(d.db, d.clock, s, x.approval, intent.id);
  }
  return executePublish(d.db, d.clock, bridge, s, intent.id, job, x.approval.scope.scheduleUtc, { preCallGate: recheck });
}

/** Reconcile an UNKNOWN_REMOTE_STATE destination through its adapter (readback by id, then marker where provable). */
export function reconcileA5(d: A5DispatchDeps, s: Scope, x: A5DispatchInput, opts: { visibilityDelayMs?: number; visibilityWindowMs?: number } = {}): ReconcileOutcome {
  const intent = getIntent(d.db, s, x.intentId);
  if (!d.adapters[intent.destination]) throw new AppError('NOT_FOUND', 'no adapter for destination');
  const { bridge } = bridgeFor(d, s, x, intent, opts);
  return reconcileIntent(d.db, d.clock, bridge, s, intent.id, x.approval.scope.scheduleUtc, { visibilityWindowMs: opts.visibilityWindowMs });
}

// ---------- A5.R1 CR-A5-07: everything loaded by id from trusted storage ----------
export interface A5DispatchIds {
  intentId: string;
  approvalId: string;
}
/**
 * Builds the dispatch input ONLY from the publisher store: sealed approval, the stored manifest receipt with the approved
 * digest, the account row, the plan authorization and the rights attestation computed from the A4 receipts. Nothing a
 * caller (agent, MCP, CLI) passes in is trusted except the two ids.
 */
export function loadA5DispatchInput(db: Db, s: Scope, ids: A5DispatchIds, rights: A5RightsProvider): A5DispatchInput {
  const approval = getReleaseApproval(db, s, ids.approvalId);
  const intent = getIntent(db, s, ids.intentId);
  const sc = approval.scope;
  const row = db.get<{ b: string }>(`SELECT body_json AS b FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'A5_METADATA_MANIFEST' AND effect_key = ?`, [s.ws, s.ch, `manifest:${s.ws}:${s.ch}:${sc.manifestDigest}`]);
  if (!row) throw new AppError('NOT_FOUND', 'approved manifest is not in the publisher store');
  const stored = JSON.parse(row.b) as { manifest: unknown; digest: string };
  const manifest = MetadataManifestSchema.parse(stored.manifest);
  if (digest(manifest) !== sc.manifestDigest || stored.digest !== sc.manifestDigest) throw new AppError('VALIDATION_FAILED', 'stored manifest does not match its approved digest');
  const acct = db.get<{ id: string; platform: string; external_id: string | null }>('SELECT id, platform, external_id FROM accounts WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, intent.accountId]);
  if (!acct) throw new AppError('NOT_FOUND', 'account not found in this channel');
  const planAuthorization = getAuthorization(db, s, sc.planAuthorizationId);
  const att = rightsAttestation(rights(sc.contentId), { contentId: sc.contentId, masterSha256: sc.masterSha256, humanPlaybackDigest: sc.humanPlaybackDigest });
  return {
    intentId: intent.id,
    approval,
    manifest,
    rights: { digest: att.digest, status: att.status, binding: att.binding },
    account: { id: acct.id, platform: acct.platform as Platform, externalId: acct.external_id ?? '', credentialRef: `wr/${s.ws}/${s.ch}/${acct.platform}/${acct.id}` },
    planAuthorization,
  };
}
export function dispatchA5ById(d: A5DispatchDeps, s: Scope, ids: A5DispatchIds, rights: A5RightsProvider, job: JobOwner, opts: { visibilityDelayMs?: number } = {}): A5DispatchOutcome {
  let x: A5DispatchInput;
  try {
    x = loadA5DispatchInput(d.db, s, ids, rights);
  } catch (e) {
    return { kind: 'GATE_BLOCKED', reasons: [`LOAD_FAILED:${(e as Error).message}`.slice(0, 160)] };
  }
  return dispatchA5(d, s, x, job, { ...opts, reload: () => loadA5DispatchInput(d.db, s, ids, rights) });
}
export function reconcileA5ById(d: A5DispatchDeps, s: Scope, ids: A5DispatchIds, rights: A5RightsProvider, opts: { visibilityDelayMs?: number; visibilityWindowMs?: number } = {}): ReconcileOutcome {
  return reconcileA5(d, s, loadA5DispatchInput(d.db, s, ids, rights), opts);
}

// ---------- A5.R1 CR-A5-09: dedicated A5 job kind and worker ----------
export type A5JobOutcome = A5DispatchOutcome | { kind: 'REFUSED'; reason: string };
/**
 * Executes ONE claimed `publish_a5` job. Refuses any other job kind, any payload that is not exactly {intentId, approvalId},
 * and any transport that is not a pinned (constructed, not self-declared) instance. There is no environment switch.
 * It never retries a write: whatever happens, the outcome is returned and the job ends (owner decides what next).
 */
export function runA5PublishJob(d: A5DispatchDeps, s: Scope, job: JobOwner, rights: A5RightsProvider, opts: { visibilityDelayMs?: number } = {}): A5JobOutcome {
  const row = d.db.get<{ kind: string; payload_json: string; destination: string | null }>('SELECT kind, payload_json, destination FROM jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, job.id]);
  if (!row) return { kind: 'REFUSED', reason: 'JOB_NOT_FOUND' };
  if (row.kind !== 'publish_a5') return { kind: 'REFUSED', reason: `WRONG_JOB_KIND:${row.kind}` };
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(row.payload_json) as Record<string, unknown>;
  } catch {
    return { kind: 'REFUSED', reason: 'PAYLOAD_INVALID' };
  }
  const keys = Object.keys(p ?? {}).sort().join(',');
  if (keys !== 'approvalId,intentId' || typeof p['intentId'] !== 'string' || typeof p['approvalId'] !== 'string') return { kind: 'REFUSED', reason: 'PAYLOAD_INVALID' };
  const pinned = isFixtureTransport(d.transport) || (!!d.privateLive && MINTED.get(d.privateLive) === d.transport && isPinnedLiveTransport(d.transport));
  if (!pinned || LIVE_PUBLISHING_ENABLED) return { kind: 'REFUSED', reason: 'TRANSPORT_NOT_PINNED' };
  try {
    assertOwnership(d.db, d.clock, s, job.id, job.fence, job.worker);
  } catch {
    return { kind: 'REFUSED', reason: 'LEASE_LOST' };
  }
  const ids = { intentId: p['intentId'] as string, approvalId: p['approvalId'] as string };
  const intent = (() => {
    try {
      return getIntent(d.db, s, ids.intentId);
    } catch {
      return null;
    }
  })();
  if (!intent) return { kind: 'REFUSED', reason: 'INTENT_NOT_FOUND' };
  if (row.destination !== null && row.destination !== intent.destination) return { kind: 'REFUSED', reason: 'JOB_DESTINATION_MISMATCH' };
  return dispatchA5ById(d, s, ids, rights, job, opts);
}

// ---------- A5.R1 CR-A5-12: owner-only resolution of a HELD destination ----------
export type HeldDecision = { kind: 'ADOPT'; remoteId: string } | { kind: 'KEEP_HELD'; note: string } | { kind: 'ABANDON'; note: string };
export type HeldResolution = { kind: 'ADOPTED'; outcome: PublishOutcome } | { kind: 'KEPT_HELD' } | { kind: 'ABANDONED' } | { kind: 'REFUSED'; reason: string };
/**
 * The owner decides what a held destination is: ADOPT one remote id (read back by id, marker must match, then the normal
 * readback verification), KEEP it held, or ABANDON it (BLOCKED for good). No decision ever re-queues or retries an upload.
 */
export function resolveHeldA5(d: A5DispatchDeps, principal: Principal, s: Scope, ids: A5DispatchIds, rights: A5RightsProvider, decision: HeldDecision): HeldResolution {
  requireOwner(principal, 'resolving a held A5 destination');
  const intent = getIntent(d.db, s, ids.intentId);
  if (intent.state !== 'RECONCILE_REQUIRED') return { kind: 'REFUSED', reason: `NOT_HELD:${intent.state}` };
  // The approval must be the one this intent consumed (review P3): a different approval cannot steer the resolution.
  const approval = getReleaseApproval(d.db, s, ids.approvalId);
  if (releaseApprovalUsedBy(d.db, s, approval.id) !== intent.id) return { kind: 'REFUSED', reason: 'APPROVAL_NOT_CONSUMED_BY_THIS_INTENT' };
  if (approval.scope.destination !== intent.destination) return { kind: 'REFUSED', reason: 'WRONG_DESTINATION' };
  const record = (result: string, extra: Record<string, unknown> = {}) =>
    d.db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,?,?,?)', [
      s.ws, s.ch, `hr-${randomUUID()}`, `a5held:${intent.id}:${randomUUID()}`, 'A5_HELD_RESOLUTION', intent.id, JSON.stringify({ decision: decision.kind, result, ...extra, by: 'owner' }), d.clock.nowIso(),
    ]);
  // KEEP_HELD and ABANDON touch no remote and need no credential, so they do not depend on the full dispatch loader
  // (a revoked rights receipt or a removed account must not stop the owner from closing a held destination).
  if (decision.kind === 'KEEP_HELD') {
    record('KEPT_HELD', { note: decision.note.slice(0, 300) });
    return { kind: 'KEPT_HELD' };
  }
  if (decision.kind === 'ABANDON') {
    d.db.tx(() => {
      setIntentState(d.db, d.clock, s, intent.id, 'RECONCILE_REQUIRED', 'BLOCKED', { reason: 'OWNER_ABANDONED: held destination closed by the owner (no retry)' });
      record('ABANDONED', { note: decision.note.slice(0, 300) });
    });
    return { kind: 'ABANDONED' };
  }
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(decision.remoteId)) return { kind: 'REFUSED', reason: 'REMOTE_ID_INVALID' };
  // ADOPT reads the remote, so it needs the full trusted input (account, credential ref, manifest) from the store.
  let x: A5DispatchInput;
  try {
    x = loadA5DispatchInput(d.db, s, ids, rights);
  } catch (e) {
    return { kind: 'REFUSED', reason: `LOAD_FAILED:${(e as Error).message}`.slice(0, 160) };
  }
  const { bridge } = bridgeFor(d, s, x, intent, {});
  let obj: RemoteObject | null;
  try {
    obj = bridge.getById(intent.destination, decision.remoteId);
  } catch (e) {
    return { kind: 'REFUSED', reason: `READBACK_FAILED:${(e as Error).message}`.slice(0, 160) };
  }
  if (!obj) return { kind: 'REFUSED', reason: 'REMOTE_ID_NOT_READABLE' };
  if (!intent.marker || obj.marker !== intent.marker) return { kind: 'REFUSED', reason: 'MARKER_MISMATCH: not the object this intent created' };
  const outcome = adoptVerifiedRemote(d.db, d.clock, s, intent.id, obj, x.approval.scope.scheduleUtc);
  // the receipt states what actually happened: an adopted id whose readback did not verify is not "ADOPTED"
  record(outcome.kind === 'BLOCKED' ? 'ADOPT_REJECTED' : 'ADOPTED', { remoteId: decision.remoteId, outcome: outcome.kind });
  return { kind: 'ADOPTED', outcome };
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
