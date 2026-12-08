import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { AppError, digest, MetadataManifestSchema, type MetadataManifest, type Platform, type ReleaseApprovalScope, type PublishTransport, type TransportResult } from '@wr/contracts';
import { audit, correlationId, getAuthorization, isOwner, requireOwner, type Clock, type Keychain, type OwnerAuthority, type Principal } from '@wr/core';
import { scope, type Db, type Scope } from '@wr/storage';
import {
  a5DispatchProblems, approveRelease, buildTikTokManualPackage, FixtureTransport, metaScheduleUtc, scheduleProblems, CAPABILITY_RECORDS, CAPABILITY_VERSION, diffManifests, FacebookAdapter, getHumanPlayback, getReleaseApproval, listIntents,
  listReleaseApprovals, projectA5, PublisherSpool, recordHumanPlayback, revokeReleaseApproval, rightsAttestation, setIntentState, getIntent, TikTokAdapter, validateManifest, writeSlotReleaseRequest, YouTubeAdapter, type A5RightsProvider, type A5RightsSnapshot, type ChannelPolicy,
} from '@wr/publishing';

/**
 * WR-01.A5 publishing core service (S8). Read/propose for every principal; owner-only for policy, playback, approve,
 * revoke, manual export and manual-post records. There is NO dispatch here: A5 has no live transport and the service
 * never sends anything. Dry-run evaluates the full pre-dispatch gate and the exact prepared requests (no credentials).
 */
const FLAGS = { mode: 'FIXTURE_ONLY', livePublishing: false, LIVE_PUBLISHING_READY: 'NO', A5_SECURITY_GATE: 'HOLD', SECURITY_BOUNDARY_NATIVE: 'NOT_RUN', TIKTOK: 'MANUAL_REQUIRED', LIVE_UPLOAD: 'NOT_RUN' } as const;
type Row = { body_json: string; created_at: string };

/** Dry-run transport: a real FixtureTransport with no scripts and no remote. The gate is evaluated; nothing is ever sent. */
const DRY_RUN_TRANSPORT: PublishTransport = new FixtureTransport();

export class PublishingA5Service {
  private readonly db: Db;
  private readonly clock: Clock;
  private readonly authority: OwnerAuthority | null;
  private readonly keychain: Keychain;
  private readonly dataDir: string;
  private spoolInst: PublisherSpool | null = null;
  /** Lazy: the spool directory is created only when publishing is actually used (never at service start). */
  get spool(): PublisherSpool {
    return (this.spoolInst ??= new PublisherSpool(path.join(this.dataDir, 'publisher-spool')));
  }
  readonly adapters = { youtube: new YouTubeAdapter(), facebook: new FacebookAdapter(), tiktok: new TikTokAdapter() };
  /** A5.R1 CR-A5-13: rights come from the A4 receipts (ProductionService), never from the caller. */
  private readonly rightsSource: ((s: Scope, contentId: string) => A5RightsSnapshot | null) | null;
  constructor(db: Db, clock: Clock, o: { authority: OwnerAuthority | null; keychain: Keychain; dataDir: string; rightsSource?: (s: Scope, contentId: string) => A5RightsSnapshot | null }) {
    this.rightsSource = o.rightsSource ?? null;
    this.db = db;
    this.clock = clock;
    this.authority = o.authority;
    this.keychain = o.keychain;
    this.dataDir = o.dataDir;
  }
  private sc(ws: string, ch: string): Scope {
    const s = scope(ws, ch);
    if (!this.db.get('SELECT 1 AS x FROM channels WHERE workspace_id = ? AND id = ?', [ws, ch])) throw new AppError('NOT_FOUND', 'channel not found');
    return s;
  }
  private log(p: Principal, s: Scope, action: string, target: string, detail: Record<string, unknown> = {}) {
    audit(this.db, this.clock, { ws: s.ws, ch: s.ch, principal: p, action, target, detail, correlationId: correlationId() });
  }
  private put(s: Scope, kind: string, key: string, body: unknown): boolean {
    const r = this.db.run('INSERT OR IGNORE INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,NULL,?,?)', [
      s.ws, s.ch, `rc-${digest({ key }).slice(0, 24)}`, key, kind, JSON.stringify(body), this.clock.nowIso(),
    ]);
    return r.changes === 1;
  }

  capabilities(_p: Principal) {
    return { ...FLAGS, capabilityVersion: CAPABILITY_VERSION, records: CAPABILITY_RECORDS };
  }

  // ---- channel publishing policy (owner) ----
  setPolicy(p: Principal, ws: string, ch: string, policy: ChannelPolicy) {
    requireOwner(p, 'publishing policy');
    const s = this.sc(ws, ch);
    if (policy.workspaceId !== ws || policy.channelId !== ch) throw new AppError('SCOPE_VIOLATION', 'policy is for another channel');
    const d = digest(policy);
    // Review P2-3: every set is a new row (re-setting an earlier policy must become current again, never be ignored).
    this.put(s, 'A5_CHANNEL_POLICY', `a5policy:${ws}:${ch}:${d}:${this.clock.nowIso()}:${randomUUID()}`, { policy, digest: d });
    this.log(p, s, 'publish.policy.set', d);
    return { digest: d };
  }
  policy(_p: Principal, ws: string, ch: string): ChannelPolicy | null {
    const s = this.sc(ws, ch);
    const r = this.db.get<Row>(`SELECT body_json, created_at FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'A5_CHANNEL_POLICY' ORDER BY created_at DESC, rowid DESC LIMIT 1`, [s.ws, s.ch]);
    return r ? (JSON.parse(r.body_json) as { policy: ChannelPolicy }).policy : null;
  }

  // ---- manifests (any principal may PROPOSE; proposals never approve anything) ----
  proposeManifest(p: Principal, ws: string, ch: string, raw: unknown) {
    const s = this.sc(ws, ch);
    const m = MetadataManifestSchema.parse(raw);
    if (m.workspaceId !== ws || m.channelId !== ch) throw new AppError('SCOPE_VIOLATION', 'manifest is for another channel');
    const pol = this.policy(p, ws, ch);
    const problems = pol ? validateManifest(m, pol) : ['CHANNEL_POLICY_NOT_SET'];
    const d = digest(m);
    this.put(s, 'A5_METADATA_MANIFEST', `manifest:${ws}:${ch}:${d}`, { manifest: m, digest: d, proposedBy: p.kind, problems });
    this.log(p, s, 'publish.manifest.propose', d, { problems: problems.length });
    return { digest: d, problems, proposedBy: p.kind, label: 'FIXTURE metadata (no remote effect)' };
  }
  /**
   * A7 S5 (studio side): write the UNTRUSTED SLOT_RELEASE inbox request for one plan slot. The manifest must be stored in
   * this channel and pass the current policy; rights come from the A4 store (never the caller). Approves nothing: the
   * protected publisher re-verifies everything and asks the owner for playback + bind phrases (`Invoke-Pub slot-bind`).
   */
  slotRelease(p: Principal, ws: string, ch: string, manifestDigest: string, x: { authorizationId: string; planId: string; planVersion: number; planDigest: string; slotId: string }, masterPath: string, inboxDir: string) {
    const s = this.sc(ws, ch);
    const m = this.manifest(p, ws, ch, manifestDigest);
    const pol = this.policy(p, ws, ch);
    const problems = pol ? validateManifest(m, pol) : ['CHANNEL_POLICY_NOT_SET'];
    if (problems.length) throw new AppError('VALIDATION_FAILED', `manifest fails the current channel policy: ${problems.slice(0, 8).join(', ')}`);
    const rights = this.rightsSource?.(s, m.master.contentId) ?? null;
    if (!rights) throw new AppError('VALIDATION_FAILED', `no rights snapshot for content ${m.master.contentId}`);
    const r = writeSlotReleaseRequest(inboxDir, { workspaceId: ws, channelId: ch, ...x, manifest: m, rights }, masterPath, this.clock.nowIso());
    this.log(p, s, 'publish.slot_release.submit', r.requestId, { planId: x.planId, slotId: x.slotId, manifestDigest, masterSha256: r.masterSha256 });
    return { ...r, label: 'UNTRUSTED submission: the publisher verifies it; nothing is approved or uploaded' };
  }
  manifest(_p: Principal, ws: string, ch: string, d: string): MetadataManifest {
    const s = this.sc(ws, ch);
    const r = this.db.get<Row>(`SELECT body_json, created_at FROM receipts WHERE workspace_id = ? AND channel_id = ? AND effect_key = ?`, [s.ws, s.ch, `manifest:${ws}:${ch}:${d}`]);
    if (!r) throw new AppError('NOT_FOUND', 'manifest not found in this channel');
    return MetadataManifestSchema.parse((JSON.parse(r.body_json) as { manifest: unknown }).manifest);
  }
  listManifests(_p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    return this.db
      .all<Row>(`SELECT body_json, created_at FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = 'A5_METADATA_MANIFEST' ORDER BY created_at`, [s.ws, s.ch])
      .map((r) => {
        const b = JSON.parse(r.body_json) as { digest: string; proposedBy: string; problems: string[]; manifest: MetadataManifest };
        return { digest: b.digest, proposedBy: b.proposedBy, problems: b.problems, contentId: b.manifest.master.contentId, revision: b.manifest.master.revision, masterSha256: b.manifest.master.sha256, destinations: b.manifest.destinations.map((x) => x.meta.platform), createdAt: r.created_at };
      });
  }
  /** Edit/preview diff; lists the approvals the edit invalidates (bound to the old manifest for a changed destination). */
  diff(p: Principal, ws: string, ch: string, from: string, to: string) {
    const s = this.sc(ws, ch);
    const d = diffManifests(this.manifest(p, ws, ch, from), this.manifest(p, ws, ch, to));
    const invalidated = listReleaseApprovals(this.db, s)
      .filter((a) => a.scope.manifestDigest === from && (d.masterChanged || d.disclosureChanged || d.changedDestinations.includes(a.scope.destination)))
      .map((a) => ({ approvalId: a.id, destination: a.scope.destination }));
    return { ...d, invalidatedApprovals: invalidated, note: 'An approval is bound to the exact manifest digest; any edit needs a new owner approval.' };
  }

  // ---- owner-only gates ----
  recordPlayback(p: Principal, ws: string, ch: string, masterSha256: string, statement: string) {
    const s = this.sc(ws, ch);
    if (!this.authority) throw new AppError('FORBIDDEN', 'no owner authority');
    const r = recordHumanPlayback(this.db, this.clock, this.authority, p, s, masterSha256, statement);
    this.log(p, s, 'publish.playback.record', masterSha256);
    return r;
  }
  approve(p: Principal, ws: string, ch: string, sc: ReleaseApprovalScope, ttlHours?: number) {
    const s = this.sc(ws, ch);
    requireOwner(p, 'release approval');
    if (!this.authority) throw new AppError('FORBIDDEN', 'no owner authority');
    const m = this.manifest(p, ws, ch, sc.manifestDigest); // must be a stored manifest of this channel
    this.assertApprovable(p, ws, ch, m, sc);
    const a = approveRelease(this.db, this.clock, this.authority, p, s, sc, { ttlHours });
    this.log(p, s, 'publish.release.approve', a.id, { destination: sc.destination, scheduleUtc: sc.scheduleUtc, mode: sc.mode });
    return a;
  }
  /**
   * Review P2-2: the owner approves exactly what the manifest says, and only a manifest that passes the CURRENT channel
   * policy. Every scope field that the manifest determines must match it (no hand-edited scope.json drift).
   */
  private assertApprovable(p: Principal, ws: string, ch: string, m: MetadataManifest, sc: ReleaseApprovalScope) {
    const pol = this.policy(p, ws, ch);
    const problems = pol ? validateManifest(m, pol) : ['CHANNEL_POLICY_NOT_SET'];
    if (problems.length) throw new AppError('VALIDATION_FAILED', `MANIFEST_HAS_PROBLEMS: ${problems.join(',')}`);
    const dm = m.destinations.find((x) => x.meta.platform === sc.destination);
    const bad: string[] = [];
    if (!dm) bad.push('NO_METADATA_FOR_DESTINATION');
    else {
      if (dm.metaDigest !== sc.metadataDigest || digest(dm.meta) !== dm.metaDigest) bad.push('METADATA_DIGEST');
      if ((metaScheduleUtc(dm.meta) ?? null) !== sc.scheduleUtc) bad.push('SCHEDULE');
    }
    if (m.master.sha256 !== sc.masterSha256 || m.master.bytes !== sc.masterBytes) bad.push('MASTER');
    if (m.master.contentId !== sc.contentId || m.master.revision !== sc.contentRevision) bad.push('CONTENT');
    if (digest(m.disclosure) !== digest(sc.disclosure)) bad.push('DISCLOSURE');
    if (sc.destination === 'facebook' && !sc.scheduleUtc) bad.push('FACEBOOK_IMMEDIATE_PUBLIC_NOT_ALLOWED_IN_A5');
    if (sc.scheduleUtc) bad.push(...scheduleProblems(sc.destination as Platform, sc.scheduleUtc, this.clock.nowMs()));
    if (bad.length) throw new AppError('VALIDATION_FAILED', `SCOPE_DOES_NOT_MATCH_MANIFEST: ${bad.join(',')}`);
  }
  revoke(p: Principal, ws: string, ch: string, id: string, reason: string) {
    const s = this.sc(ws, ch);
    revokeReleaseApproval(this.db, this.clock, p, s, id, reason);
    this.log(p, s, 'publish.release.revoke', id);
    return { id, revoked: true, note: 'Local approval revoked. Anything already scheduled remotely is NOT cancelled automatically (see queue).' };
  }

  // ---- read: queue with A5 projection ----
  queue(_p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    const approvals = listReleaseApprovals(this.db, s);
    const intents = listIntents(this.db, s).map((i) => {
      const a = approvals.find((x) => x.usedBy === i.id) ?? approvals.find((x) => x.scope.destination === i.destination && x.scope.accountId === i.accountId && x.scope.contentId === i.contentId && !x.revoked);
      const pr = projectA5(i, { metadataValid: true, approved: !!a && !a.revoked && Date.parse(a.expiresAt) > this.clock.nowMs(), gateOk: false, cancelRequested: false, fixture: true });
      return { intentId: i.id, contentId: i.contentId, destination: i.destination, accountId: i.accountId, stored: i.state, a5: pr.state, evidence: pr.evidence, reason: i.reason, remoteId: i.remoteId, remoteScheduledFor: i.remoteScheduledFor, approvalId: a?.id ?? null };
    });
    return {
      ...FLAGS,
      intents,
      approvals: approvals.map((a) => ({ id: a.id, destination: a.scope.destination, accountId: a.scope.accountId, contentId: a.scope.contentId, masterSha256: a.scope.masterSha256, manifestDigest: a.scope.manifestDigest, scheduleUtc: a.scope.scheduleUtc, timezone: a.scope.timezone, expiresAt: a.expiresAt, revoked: a.revoked, usedBy: a.usedBy, mode: a.scope.mode })),
      remoteEffectsNeedingAttention: intents.filter((i) => ['SCHEDULED_CONFIRMED', 'UNKNOWN_REMOTE_STATE', 'PROCESSING', 'UPLOAD_IN_PROGRESS'].includes(i.a5)),
    };
  }

  /** Rights provider for loadA5DispatchInput / the A5 worker (scoped to one channel). */
  rightsProvider(s: Scope): A5RightsProvider {
    return (contentId) => this.rightsSource?.(s, contentId) ?? null;
  }
  /** Owner/agent read: the rights attestation (digest + status + problems) to bind into a release approval scope. */
  rightsAttestation(_p: Principal, ws: string, ch: string, b: { contentId: string; masterSha256: string; humanPlaybackDigest: string }) {
    const s = this.sc(ws, ch);
    return rightsAttestation(this.rightsProvider(s)(b.contentId), b);
  }
  /** Full pre-dispatch gate + exact prepared requests for one approval. Sends nothing; no credential value is read out. */
  /** A5.R1: rights are attested from the A4 store here, never taken from the caller. */
  dryRun(p: Principal, ws: string, ch: string, approvalId: string) {
    const s = this.sc(ws, ch);
    const a = getReleaseApproval(this.db, s, approvalId);
    const att = rightsAttestation(this.rightsProvider(s)(a.scope.contentId), { contentId: a.scope.contentId, masterSha256: a.scope.masterSha256, humanPlaybackDigest: a.scope.humanPlaybackDigest });
    const rights = { digest: att.digest, status: att.status, binding: att.binding };
    const m = this.manifest(p, ws, ch, a.scope.manifestDigest);
    const intent = listIntents(this.db, s).find((i) => i.destination === a.scope.destination && i.accountId === a.scope.accountId && i.contentId === a.scope.contentId);
    const ref = `wr/${ws}/${ch}/${a.scope.destination}/${a.scope.accountId}`;
    const acct = this.db.get<{ external_id: string | null; platform: string }>('SELECT external_id, platform FROM accounts WHERE workspace_id = ? AND channel_id = ? AND id = ?', [ws, ch, a.scope.accountId]);
    const problems: string[] = ['LIVE_PUBLISHING_DISABLED_IN_A5'];
    if (!intent) problems.push('NO_INTENT_FOR_APPROVAL');
    if (!acct) problems.push('ACCOUNT_NOT_FOUND');
    problems.push(...att.problems.map((x) => `RIGHTS:${x}`));
    if (intent && acct) {
      let planAuth;
      try {
        planAuth = getAuthorization(this.db, s, a.scope.planAuthorizationId);
      } catch {
        problems.push('PLAN_AUTHORIZATION_NOT_FOUND');
      }
      if (planAuth) {
        problems.push(
          ...a5DispatchProblems({ db: this.db, clock: this.clock, authority: this.authority, spool: this.spool, keychain: this.keychain, transport: DRY_RUN_TRANSPORT, adapters: this.adapters }, s, {
            intentId: intent.id, approval: a, manifest: m, rights, account: { id: a.scope.accountId, platform: acct.platform as Platform, externalId: acct.external_id ?? '', credentialRef: ref }, planAuthorization: planAuth,
          }),
        );
      }
    }
    const dm = m.destinations.find((x) => x.meta.platform === a.scope.destination)!;
    const ad = this.adapters[a.scope.destination];
    let prepared: unknown = null;
    try {
      const spool = { path: path.join(this.spool.root, `${a.scope.masterSha256}.mp4`), sha256: a.scope.masterSha256, bytes: a.scope.masterBytes };
      const pr = ad.prepare(dm.meta, { accountId: a.scope.accountId, destinationExternalId: a.scope.destinationExternalId, credentialRef: ref, marker: intent ? `wr-${intent.id}-r${intent.versionRev}` : 'wr-dry-run', spool });
      prepared = 'kind' in pr ? pr : { requestDigest: pr.requestDigest, requests: pr.requests.map((r) => ({ method: r.method, op: r.op, url: r.url, query: r.query ?? null, file: r.file ? { sha256: r.file.sha256, bytes: r.file.bytes } : null })) };
    } catch (e) {
      prepared = { error: (e as Error).message };
    }
    this.log(p, s, 'publish.dry_run', approvalId, { problems: problems.length });
    return { ...FLAGS, dryRun: true, approvalId, destination: a.scope.destination, wouldDispatch: false, problems: [...new Set(problems)], prepared };
  }

  // ---- TikTok manual workflow (owner) ----
  manualExport(p: Principal, ws: string, ch: string, manifestDigest: string, outDir: string) {
    requireOwner(p, 'manual export');
    const s = this.sc(ws, ch);
    const m = this.manifest(p, ws, ch, manifestDigest);
    // Review P2-8: the owner hands out only a manifest that passes the current policy (agent proposals can carry problems).
    const pol = this.policy(p, ws, ch);
    const problems = pol ? validateManifest(m, pol) : ['CHANNEL_POLICY_NOT_SET'];
    if (problems.length) throw new AppError('VALIDATION_FAILED', `MANIFEST_HAS_PROBLEMS: ${problems.join(',')}`);
    const r = buildTikTokManualPackage(m, m.master, { outDir, spoolRelPath: `publisher-spool/${m.master.sha256}.mp4`, displayZones: [m.timezone, 'UTC'], recordCommand: `wr publish record-manual ${ch} <intentId> --url <post url>` });
    this.log(p, s, 'publish.manual.export', manifestDigest, { files: r.files.length });
    return { ...r, status: 'MANUAL_REQUIRED (not published)' };
  }
  /** Owner reports a manual post. Stored as OWNER_REPORTED evidence, never as remote-verified. */
  recordManual(p: Principal, ws: string, ch: string, intentId: string, evidence: { postUrl?: string; remotePostId?: string; note?: string }) {
    requireOwner(p, 'manual post record');
    const s = this.sc(ws, ch);
    const i = getIntent(this.db, s, intentId);
    if (i.destination !== 'tiktok') throw new AppError('VALIDATION_FAILED', 'manual post records are for MANUAL_REQUIRED destinations (TikTok)');
    this.db.tx(() => {
      if (i.state === 'LOCAL_QUEUED') setIntentState(this.db, this.clock, s, i.id, 'LOCAL_QUEUED', 'MANUAL_REQUIRED', { reason: 'manual package handed to owner' });
      setIntentState(this.db, this.clock, s, i.id, 'MANUAL_REQUIRED', 'MANUAL_DONE', { reason: 'OWNER_REPORTED manual post (not remote-verified)' });
      this.put(s, 'A5_MANUAL_POST_OWNER_REPORTED', `manualpost:${ws}:${ch}:${i.id}`, { intentId: i.id, evidence: { postUrl: evidence.postUrl?.slice(0, 300) ?? null, remotePostId: evidence.remotePostId?.slice(0, 100) ?? null, note: evidence.note?.slice(0, 300) ?? null }, evidenceLevel: 'OWNER_REPORTED' });
    });
    this.log(p, s, 'publish.manual.record', intentId);
    return { intentId, a5: 'MANUAL_REQUIRED', evidence: 'OWNER_REPORTED' };
  }
  playbackStatus(_p: Principal, ws: string, ch: string, masterSha256: string) {
    const s = this.sc(ws, ch);
    const pb = getHumanPlayback(this.db, s, masterSha256);
    return { masterSha256, humanPlayback: pb ? 'RECORDED_BY_OWNER' : 'PENDING_OWNER', recordedAt: pb?.recordedAt ?? null };
  }
  isOwner(p: Principal) {
    return isOwner(p);
  }
}
