import path from 'node:path';
import fs from 'node:fs';
import {
  AppError, ChannelInputSchema, BrandProfileSchema, Id, JOB_KINDS, ProviderId as ProviderIdSchema, VERIFIED_INTENT_STATES,
  type BrandProfile, type ChannelInput, type ProviderId, type JobState,
} from '@wr/contracts';
import {
  ArtifactStore, OwnerAuthority, FakeKeychain, activateHost, addAccount, addBrandRevision, approvePlan, audit, authorizationProblems, budgetSummary, claimNext, completeJob, createChannel,
  createRun, createWorkspace, displayTimes, editChannel, ensureHostState, enqueueJob, exportBundle, getAuthorization, getBrandRevision, getChannel, getHostState, getJob,
  getPlan, heartbeat, readRegularFileBounded, isOwner, jobCounts, listAccounts, listAttempts, listAuthorizations, listChannels, listJobs, listPlans, newId, proposePlan, requireOwner,
  revokeAuthorization, snapshotProblems, executedCandidates, setChannelPaused, slotToUtc, systemClock, transitionJob, workspaceExists, correlationId as newCorrelationId, assertCanStartWork,
  type Clock, type Keychain, type Principal, type Claimed,
} from '@wr/core';
import { openDb, migrate, currentVersion, LATEST_SCHEMA_VERSION, scope, type Db, type Scope } from '@wr/storage';
export { LATEST_SCHEMA_VERSION };
/** Schema version of an existing database file (read + WAL checkpoint only; never migrates). */
export function probeSchemaVersion(file: string): number {
  const db = openDb(file);
  try {
    const v = currentVersion(db);
    const cp = db.get<{ busy: number; log: number; checkpointed: number }>('PRAGMA wal_checkpoint(TRUNCATE)');
    if (cp && cp.busy !== 0) throw new AppError('CONFLICT', 'database is in use by another process (stop the server and any worker first); no backup was written');
    return v;
  } finally {
    db.close();
  }
}
import { discoverProviders, providerCircuit, reconnectProvider, resolvePermission } from '@wr/agents';
import { buildPlanImportSubmission, getIntent, isA5Intent, listIntents, oauthLifecycle, reconcileIntent, SimPlatform, regateIntent, setIntentState } from '@wr/publishing';
import { allocateSlots, applyYoutubeRevocation, enforceYoutubeRetention, importStudioCsv, importYoutubeSync, learnFromVideos, listSnapshots, openAnalyticsStore, youtubeAnalyticsStatus, type LearningVideo } from '@wr/analytics';
import { DEFAULT_SCENARIO, executeJob, planDag, runContext, slotUtc, latestRelease, type Scenario } from './workflow.ts';
import { ResearchService } from './research-service.ts';
import { PlannerService, type StrategyProvider } from './planner-service.ts';
import { PublishingA5Service } from './publishing-a5-service.ts';
import { ProductionService, type EngineFactory } from './production-service.ts';
import type { CreativeAgent } from '@wr/production';

export interface ServiceOptions {
  dataDir: string;
  /** WR-01.A4 review I3: an EXISTING database older than this build is only migrated when the owner asked for it (`wr db upgrade`). */
  allowSchemaUpgrade?: boolean;
  clock?: Clock;
  /** null for least-privilege processes (MCP): cannot mint owner principals or verify approval seals. */
  withOwnerAuthority: boolean;
  workspaceId?: string;
  keychain?: Keychain;
  /** A3 strategy providers (tests inject FIXTURE providers; none = AI OFF, the default). LIVE providers are refused in A3. */
  strategyProviders?: readonly StrategyProvider[];
  /** A4 production media root (default: <dataDir>/artifacts, i.e. inside each channel's artifact root). */
  productionMediaRoot?: string;
  /** A4 engine factory (tests: FakeEngine; native: createLumReelsEngine). None = production jobs are not claimed here. */
  productionEngine?: EngineFactory | null;
  /** A4 creative agents (FIXTURE only; LIVE refused before any call). */
  creativeAgents?: readonly CreativeAgent[];
  /**
   * A6: the publisher's outbox directory (read-only here). When set (or $WR_PUBLISHER_OUTBOX), every analytics status
   * read first applies the publisher's revocation files for that scope, so a disconnect purges API data without a manual
   * import-outbox. Syncs are still imported only by the owner.
   */
  publisherOutboxDir?: string | null;
}

const DEFAULT_WS = 'ws-main';
/** A6 (review finding 5): exact, anchored match of a publisher revocation file name for one scope. */
function revocationFileFor(f: string, ws: string, ch: string): boolean {
  const pre = `youtube-analytics-revocation-${ws}-${ch}-`;
  return f.startsWith(pre) && /^\d{1,16}\.json$/.test(f.slice(pre.length));
}

/**
 * The single application service. Dashboard (via HTTP), CLI and MCP all call these methods; every method validates
 * its inputs, authorizes the principal, enforces channel scope and writes an audit event for mutations.
 */
/** A7: publisher outbox status files are small; anything larger is not read. */
const OUTBOX_STATUS_MAX_BYTES = 64 * 1024;

export class AppService {
  readonly db: Db;
  readonly clock: Clock;
  readonly dataDir: string;
  readonly store: ArtifactStore;
  readonly workspaceId: string;
  readonly keychain: Keychain;
  private readonly authority: OwnerAuthority | null;
  crashAt: string | null = null;
  /** WR-01.A2 market intelligence (same Db, same principals, own tables and job queue). */
  readonly research: ResearchService;
  /** WR-01.A3 rolling planner (deterministic; optional bounded strategy advice, OFF by default). */
  readonly planner: PlannerService;
  /** WR-01.A4 production core (existing runs/jobs queue; no publishing). */
  readonly production: ProductionService;
  /** WR-01.A5 publishing core (FIXTURE only; read/propose for all, owner-only approvals; never sends anything). */
  readonly publishingA5: PublishingA5Service;

  constructor(o: ServiceOptions) {
    this.dataDir = path.resolve(o.dataDir);
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.clock = o.clock ?? systemClock;
    this.db = openDb(path.join(this.dataDir, 'wr.db'));
    const from = currentVersion(this.db);
    if (from > 0 && from < LATEST_SCHEMA_VERSION && !o.allowSchemaUpgrade) {
      this.db.close();
      throw new AppError('SCHEMA_UPGRADE_REQUIRED', `Database schema v${from} is older than this build (v${LATEST_SCHEMA_VERSION}); it is never migrated automatically. Stop the server, then run: wr db upgrade --yes (writes a byte-exact backup first)`);
    }
    migrate(this.db);
    ensureHostState(this.db, this.clock);
    this.store = new ArtifactStore(path.join(this.dataDir, 'artifacts'));
    this.authority = o.withOwnerAuthority ? OwnerAuthority.loadOrCreate(this.dataDir) : null;
    this.workspaceId = o.workspaceId ?? DEFAULT_WS;
    this.publisherOutboxDir = o.publisherOutboxDir === undefined ? (process.env.WR_PUBLISHER_OUTBOX || null) : o.publisherOutboxDir;
    this.keychain = o.keychain ?? new FakeKeychain();
    if (!workspaceExists(this.db, this.workspaceId)) createWorkspace(this.db, this.clock, this.workspaceId, 'Main workspace');
    this.research = new ResearchService(this.db, this.clock, this.store);
    this.planner = new PlannerService(this.db, this.clock, this.store, this.research, o.strategyProviders ?? []);
    this.production = new ProductionService(this.db, this.clock, this.store, { mediaRoot: o.productionMediaRoot ?? this.store.root, engineFactory: o.productionEngine ?? null, agents: o.creativeAgents ?? [], authority: this.authority });
    this.publishingA5 = new PublishingA5Service(this.db, this.clock, { authority: this.authority, keychain: this.keychain, dataDir: this.dataDir, rightsSource: (s, id) => this.production.a5RightsSnapshot(s, id) });
  }
  close() {
    this.ytStore?.close();
    this.ytStore = null;
    this.db.close();
  }
  /** A6: real YouTube analytics live in their own file (<dataDir>/analytics.db); opened on first use. */
  private ytStore: Db | null = null;
  private readonly publisherOutboxDir: string | null;
  private yt(): Db {
    this.ytStore ??= openAnalyticsStore(path.join(this.dataDir, 'analytics.db'));
    return this.ytStore;
  }
  /** Only trusted owner entrypoints (CLI with key file, authenticated HTTP session) obtain this. */
  ownerPrincipal(sessionId = 'owner'): Principal {
    if (!this.authority) throw new AppError('FORBIDDEN', 'this process has no owner authority');
    return this.authority.mintOwner(sessionId);
  }
  get hasOwnerAuthority() {
    return !!this.authority;
  }

  private sc(ws: string, ch: string): Scope {
    const s = scope(ws, ch);
    getChannel(this.db, s); // existence within this workspace; never a default channel
    return s;
  }
  private log(p: Principal, s: { ws: string; ch: string | null }, action: string, target: string, detail: Record<string, unknown> = {}, corr = newCorrelationId()) {
    audit(this.db, this.clock, { ws: s.ws, ch: s.ch, principal: p, action, target, detail, correlationId: corr });
  }

  // ---------- health / system ----------
  health() {
    const h = getHostState(this.db);
    return { ok: true, mode: 'SIMULATION' as const, livePublishing: false as const, liveAgents: false as const, workspaceId: this.workspaceId, host: { activationState: h.activationState, emergencyStop: h.emergencyStop, globalPause: h.globalPause, hostId: h.hostId }, time: this.clock.nowIso() };
  }
  overview(_p: Principal, ws = this.workspaceId) {
    const chans = listChannels(this.db, ws);
    const h = getHostState(this.db);
    return {
      mode: 'SIMULATION', livePublishing: false, host: h,
      jobs: jobCounts(this.db, ws),
      channels: chans.map((c) => ({ id: c.id, name: c.name, jobs: jobCounts(this.db, ws, c.id), paused: this.channelPaused(scope(ws, c.id)) })),
      alerts: this.db.all(`SELECT id, kind, message, created_at FROM alerts WHERE workspace_id = ? AND acknowledged_at IS NULL ORDER BY created_at DESC LIMIT 20`, [ws]),
      budget: budgetSummary(this.db, ws),
      remoteSchedules: this.remoteSchedules(ws),
    };
  }
  private channelPaused(s: Scope): boolean {
    return this.db.get<{ paused: number }>('SELECT paused FROM channels WHERE workspace_id = ? AND id = ?', [s.ws, s.ch])?.paused === 1;
  }
  setPaused(p: Principal, paused: boolean) {
    requireOwner(p, 'system pause');
    this.db.run('UPDATE host_state SET global_pause = ?, updated_at = ? WHERE id = 1', [paused ? 1 : 0, this.clock.nowIso()]);
    this.log(p, { ws: this.workspaceId, ch: null }, paused ? 'system.pause' : 'system.resume', 'host');
    return getHostState(this.db);
  }
  /** Persisted kill switch. Blocks new claims and every pre-call publish check. Cannot cancel accepted remote schedules. */
  emergencyStop(p: Principal, on: boolean, reason = 'owner emergency stop') {
    requireOwner(p, 'emergency stop');
    this.db.run('UPDATE host_state SET emergency_stop = ?, emergency_reason = ?, updated_at = ? WHERE id = 1', [on ? 1 : 0, on ? reason.slice(0, 300) : null, this.clock.nowIso()]);
    this.log(p, { ws: this.workspaceId, ch: null }, on ? 'system.emergency_stop' : 'system.emergency_clear', 'host', { reason });
    return { host: getHostState(this.db), remoteSchedulesStillLive: this.remoteSchedules(this.workspaceId), note: 'Remote schedules already accepted by a platform can still go live; A1 has only SIMULATED schedules.' };
  }
  remoteSchedules(ws: string) {
    return this.db.all<{ channel_id: string; id: string; destination: string; remote_id: string; remote_scheduled_for: string }>(
      `SELECT channel_id, id, destination, remote_id, remote_scheduled_for FROM publish_intents WHERE workspace_id = ? AND state = 'REMOTE_SCHEDULED' ORDER BY remote_scheduled_for`, [ws],
    ).map((r) => ({ ...r, simulated: true }));
  }
  activateHost(p: Principal, opts: { evidence?: string; reclaim?: boolean }) {
    activateHost(this.db, this.clock, p, opts);
    this.log(p, { ws: this.workspaceId, ch: null }, 'host.activate', 'host', opts);
    return getHostState(this.db);
  }

  // ---------- channels ----------
  listChannels(_p: Principal, ws = this.workspaceId) {
    return listChannels(this.db, ws).map((c) => ({ ...c, paused: this.channelPaused(scope(ws, c.id)), accounts: listAccounts(this.db, scope(ws, c.id)), brand: getBrandRevision(this.db, scope(ws, c.id)) }));
  }
  getChannel(_p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    return { ...getChannel(this.db, s), paused: this.channelPaused(s), accounts: listAccounts(this.db, s), brand: getBrandRevision(this.db, s) };
  }
  createChannel(p: Principal, ws: string, input: ChannelInput, brand: BrandProfile, accounts: Array<{ id: string; platform: string; displayName: string }> = []) {
    requireOwner(p, 'channel creation');
    const c = createChannel(this.db, this.clock, ws, ChannelInputSchema.parse(input), BrandProfileSchema.parse(brand));
    for (const a of accounts) addAccount(this.db, this.clock, scope(ws, c.id), { ...a, externalId: null, verification: 'UNVERIFIED' });
    this.log(p, { ws, ch: c.id }, 'channel.create', c.id, { name: c.name });
    return this.getChannel(p, ws, c.id);
  }
  editChannel(p: Principal, ws: string, ch: string, patch: unknown) {
    requireOwner(p, 'channel edit');
    const c = editChannel(this.db, this.clock, this.sc(ws, ch), patch);
    this.log(p, { ws, ch }, 'channel.edit', ch, { patch });
    return c;
  }
  reviseBrand(p: Principal, ws: string, ch: string, profile: BrandProfile) {
    requireOwner(p, 'brand revision');
    const r = addBrandRevision(this.db, this.clock, this.sc(ws, ch), profile);
    this.log(p, { ws, ch }, 'brand.revise', `${ch}@r${r.revision}`);
    return r;
  }
  addAccount(p: Principal, ws: string, ch: string, a: { id: string; platform: string; displayName: string }) {
    requireOwner(p, 'account mapping');
    if (this.production.isPilotChannel(this.sc(ws, ch))) throw new AppError('FORBIDDEN', 'PILOT_NO_PUBLISH: an isolated pilot channel cannot have publishing accounts');
    const r = addAccount(this.db, this.clock, this.sc(ws, ch), { ...a, externalId: null, verification: 'UNVERIFIED' });
    this.log(p, { ws, ch }, 'account.add', a.id, { platform: a.platform, verification: 'UNVERIFIED' });
    return r;
  }
  pauseChannel(p: Principal, ws: string, ch: string, paused: boolean) {
    requireOwner(p, 'channel pause');
    setChannelPaused(this.db, this.clock, this.sc(ws, ch), paused);
    this.log(p, { ws, ch }, paused ? 'channel.pause' : 'channel.resume', ch);
  }

  // ---------- plans / approvals ----------
  proposePlan(p: Principal, ws: string, ch: string, planId: string, body: unknown) {
    Id.parse(planId);
    const plan = proposePlan(this.db, this.clock, this.sc(ws, ch), p, planId, body);
    this.log(p, { ws, ch }, 'plan.propose', `${planId}@v${plan.version}`, { digest: plan.digest });
    return plan;
  }
  listPlans(_p: Principal, ws: string, ch: string) {
    return listPlans(this.db, this.sc(ws, ch));
  }
  getPlan(_p: Principal, ws: string, ch: string, planId: string, version?: number) {
    return getPlan(this.db, this.sc(ws, ch), planId, version);
  }
  /**
   * A6 §5: the untrusted export file for the publisher's `import-plan` (plan, approval facts, pinned snapshot; no seal).
   * Owner only; it creates no authority: the publisher re-derives everything and the owner confirms there.
   */
  exportPlanAuthorization(p: Principal, ws: string, ch: string, authorizationId: string) {
    requireOwner(p, 'plan authorization export');
    const sub = buildPlanImportSubmission(this.db, this.sc(ws, ch), authorizationId);
    this.log(p, { ws, ch }, 'plan.export_authorization', authorizationId, { planId: sub.plan.planId, version: sub.plan.version, planDigest: sub.plan.digest });
    return sub;
  }
  approvePlan(p: Principal, ws: string, ch: string, planId: string, version: number) {
    requireOwner(p, 'plan approval');
    if (!this.authority) throw new AppError('FORBIDDEN', 'no owner authority');
    const a = approvePlan(this.db, this.clock, this.authority, p, this.sc(ws, ch), planId, version);
    this.log(p, { ws, ch }, 'plan.approve', a.id, { planId, version, scopeDigest: a.scopeDigest });
    return a;
  }
  /** A3: per-version readiness, snapshot integrity, rejection and approval problems (verified with this process's authority). */
  planStatus(p: Principal, ws: string, ch: string, planId: string) {
    return this.planner.planStatus(p, ws, ch, planId, this.authority);
  }
  revoke(p: Principal, ws: string, ch: string, authId: string) {
    requireOwner(p, 'approval revocation');
    const a = revokeAuthorization(this.db, this.clock, p, this.sc(ws, ch), authId);
    this.log(p, { ws, ch }, 'plan.revoke', authId);
    return a;
  }
  listAuthorizations(_p: Principal, ws: string, ch: string) {
    return listAuthorizations(this.db, this.sc(ws, ch));
  }
  /** Calendar: every slot of the latest plan version(s) with UTC + display times and approval/publish status. */
  calendar(_p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    const channel = getChannel(this.db, s);
    // R-02: an APPROVED row counts as approved only when the full gate check passes (seal, digest, expiry, version).
    // After a host transfer the owner key differs, so imported approvals show REAPPROVAL_REQUIRED with their reasons.
    const auths = listAuthorizations(this.db, s)
      .filter((a) => a.status === 'APPROVED' && Date.parse(a.expiresAt) > this.clock.nowMs())
      .map((a) => ({ a, problems: authorizationProblems(this.db, this.authority, this.clock, s, a) }));
    const plans = listPlans(this.db, s).filter((pl) => pl.status === 'PROPOSED');
    const intents = listIntents(this.db, s);
    return plans.flatMap((pl) =>
      pl.body.slots.map((slot) => {
        const t = slotToUtc(slot.localDate, slot.localTime, pl.body.timezone, slot.offsetPolicy);
        const forPlan = auths.filter((x) => x.a.scope.planId === pl.planId && x.a.scope.planVersion === pl.version);
        const approved = forPlan.find((x) => x.problems.length === 0)?.a;
        const stale = approved ? undefined : forPlan[forPlan.length - 1];
        return {
          planId: pl.planId, planVersion: pl.version, slotId: slot.slotId, topic: slot.topic, platforms: slot.platforms, format: slot.format,
          local: `${slot.localDate} ${slot.localTime}`, timezone: pl.body.timezone, utc: t.ok ? new Date(t.utcMs).toISOString() : null,
          display: t.ok ? displayTimes(t.utcMs, channel.displayZones) : null, status: approved ? 'APPROVED' : stale ? 'REAPPROVAL_REQUIRED' : 'DRAFT', authorizationId: approved?.id ?? stale?.a.id ?? null,
          approvalProblems: stale ? stale.problems : [],
          intents: intents.filter((i) => i.slotId === slot.slotId).map((i) => ({ destination: i.destination, state: i.state, simulated: true })),
        };
      }),
    );
  }

  // ---------- runs / jobs ----------
  /**
   * Start a SIMULATED run for one slot. Publishing stages require the owner and a current authorization; agents/MCP can
   * only request production-only simulations (no publish jobs).
   */
  startRun(p: Principal, ws: string, ch: string, o: { planId: string; version?: number; slotId?: string; includePublish?: boolean; scenario?: Partial<Scenario>; live?: boolean }) {
    const s = this.sc(ws, ch);
    if (o.live) throw new AppError('LIVE_DISABLED', 'live runs are disabled in A1 (simulation only)');
    assertCanStartWork(this.db, { sideEffect: false });
    const includePublish = o.includePublish ?? isOwner(p);
    if (includePublish) requireOwner(p, 'starting a run with (simulated) publishing');
    // A4: an isolated pilot channel never creates publish runs/intents, whoever asks.
    if (includePublish && this.production.isPilotChannel(s)) throw new AppError('FORBIDDEN', 'PILOT_NO_PUBLISH: isolated pilot channels can never create publish intents');
    const plan = getPlan(this.db, s, o.planId, o.version);
    const slot = o.slotId ? plan.body.slots.find((x) => x.slotId === o.slotId) : plan.body.slots[0];
    if (!slot) throw new AppError('NOT_FOUND', 'slot not found in plan');
    // A3: a DRAFT/HOLD slot never starts work, and a plan whose pinned research snapshot is missing/tampered fails closed.
    if (slot.readiness !== undefined && slot.readiness !== 'READY') throw new AppError('CONFLICT', `SLOT_NOT_READY: ${(slot.readinessReasons ?? []).slice(0, 3).join('; ')}`);
    if (plan.body.a3) {
      const sp = snapshotProblems(this.db, s, plan.body.a3.researchSnapshot);
      if (sp.length) throw new AppError('VALIDATION_FAILED', `pinned research snapshot invalid: ${sp.join(',')}`);
    }
    let authId: string | null = null;
    if (plan.body.a3 && !includePublish) {
      // A3 (re-review P1-1): even a production-only simulation of a planner slot needs a currently valid owner approval
      // of this exact version, so an agent cannot run a rejected, superseded or never-approved version and block the
      // candidate for the approved one.
      const ok = listAuthorizations(this.db, s).some((x) => x.status === 'APPROVED' && x.scope.planId === plan.planId && x.scope.planVersion === plan.version && authorizationProblems(this.db, this.authority, this.clock, s, x).length === 0);
      if (!ok) throw new AppError('APPROVAL_REQUIRED', 'a planner slot runs only from a plan version with a valid owner approval');
    }
    if (includePublish) {
      // R-02: verify the seal (and every other gate condition) here, not only status/expiry, so a run is never started on
      // an approval the publish gate will reject.
      const cands = listAuthorizations(this.db, s).filter((x) => x.status === 'APPROVED' && x.scope.planId === plan.planId && x.scope.planVersion === plan.version);
      const a = cands.find((x) => authorizationProblems(this.db, this.authority, this.clock, s, x).length === 0);
      if (!a) {
        const why = cands.length ? authorizationProblems(this.db, this.authority, this.clock, s, cands[cands.length - 1]!).join(',') : 'NONE';
        throw new AppError('APPROVAL_REQUIRED', `no valid owner authorization for this plan version (${why}); approve it (after a host transfer: revoke, then approve again)`);
      }
      authId = a.id;
    }
    const scenario: Scenario = { ...DEFAULT_SCENARIO, ...(o.scenario ?? {}) };
    if (scenario.useLiveAdapters && !isOwner(p)) throw new AppError('FORBIDDEN', 'not allowed');
    const runId = newId('run');
    this.db.tx(() => {
      // A3: a candidate (one master asset) is published once per channel across plan revisions and plans, whatever date
      // it moves to, unless every earlier publish run of it was cancelled or failed for good. Production-only runs
      // (render first) never block the later publish run.
      if (plan.body.a3 && slot.candidateRef) {
        const dup = executedCandidates(this.db, s).get(slot.candidateRef.candidateId);
        if (dup) throw new AppError('CONFLICT', `SLOT_ALREADY_RUN: candidate ${slot.candidateRef.candidateId} already has run ${dup.runId} (${dup.planId} v${dup.planVersion} ${dup.slotId}); a revised plan never re-executes it`);
      }
      createRun(this.db, this.clock, s, { id: runId, planId: plan.planId, planVersion: plan.version, authorizationId: authId, slotId: slot.slotId, scenario: scenario as unknown as Record<string, unknown>, includePublish, createdBy: p.kind });
      for (const j of planDag(runId, slot.platforms, includePublish)) enqueueJob(this.db, this.clock, s, { id: j.id, runId, kind: j.kind, destination: j.destination ?? null, dependsOn: j.dependsOn, maxAttempts: j.maxAttempts, sideEffect: !!j.sideEffect });
    });
    this.log(p, { ws, ch }, 'run.start', runId, { planId: plan.planId, version: plan.version, slotId: slot.slotId, includePublish, mode: 'SIMULATION' });
    return { runId, slotId: slot.slotId, includePublish, jobs: listJobs(this.db, s, { runId }) };
  }
  listJobs(_p: Principal, ws: string, ch: string, f: { state?: string; runId?: string } = {}) {
    return listJobs(this.db, this.sc(ws, ch), f);
  }
  jobDetail(_p: Principal, ws: string, ch: string, id: string) {
    const s = this.sc(ws, ch);
    const j = getJob(this.db, s, id);
    const taskId = `${j.runId}-${j.kind}`;
    return {
      job: { ...j, payload: undefined },
      attempts: listAttempts(this.db, s, id),
      agentAttempts: this.db.all('SELECT seq, provider, job_fence, error_class, outcome, usage_json, exit_code, started_at, ended_at FROM agent_attempts WHERE workspace_id = ? AND channel_id = ? AND task_id = ? ORDER BY seq', [s.ws, s.ch, taskId]),
      checkpoint: this.db.get('SELECT task_id, task_digest, phase, terminal_status, terminal_reason, job_fence, updated_at FROM checkpoints WHERE workspace_id = ? AND channel_id = ? AND task_id = ?', [s.ws, s.ch, taskId]) ?? null,
    };
  }
  jobAction(p: Principal, ws: string, ch: string, id: string, action: 'pause' | 'resume' | 'retry' | 'cancel' | 'resolve-permission' | 'mark-manual-done') {
    requireOwner(p, `job ${action}`);
    const s = this.sc(ws, ch);
    const j = getJob(this.db, s, id);
    let to: JobState;
    switch (action) {
      case 'pause': to = transitionJob(this.db, this.clock, s, id, 'PAUSED', { allowFrom: ['QUEUED', 'RETRYABLE'], reason: 'paused by owner' }); break;
      case 'resume': to = transitionJob(this.db, this.clock, s, id, 'QUEUED', { allowFrom: ['PAUSED'], reason: 'resumed by owner' }); break;
      case 'cancel':
        // R-07: a job held for reconcile may correspond to a remote object; it is resolved by reconcile, not cancelled.
        if (j.state === 'RECONCILE_REQUIRED') throw new AppError('RECONCILE_REQUIRED', 'this publish job is held for reconcile; run reconcile first (cancel could hide a remote object)');
        to = transitionJob(this.db, this.clock, s, id, 'CANCELLED', { reason: 'cancelled by owner' });
        break;
      case 'retry': {
        if (j.state === 'WAITING_HUMAN') throw new AppError('FORBIDDEN', 'WAITING_HUMAN needs resolve-permission (permission issues) or cancel (policy refusals)');
        if (this.db.get<{ v: string }>(`SELECT value_json AS v FROM settings WHERE workspace_id = ? AND key = 'dispatch_halted'`, [ws])?.v === 'true' && (j.kind === 'research' || j.kind === 'script')) throw new AppError('COST_NOT_AUTHORIZED', 'dispatch halted after a budget violation; owner must review the alert first');
        to = transitionJob(this.db, this.clock, s, id, 'QUEUED', { allowFrom: ['BLOCKED', 'WAITING_AGENT', 'FAILED_FINAL'], grantAttempts: j.state === 'FAILED_FINAL' || j.attempts >= j.maxAttempts ? 2 : 0, reason: 'retry granted by owner' });
        if (j.kind === 'research' || j.kind === 'script') this.db.run(`DELETE FROM checkpoints WHERE workspace_id = ? AND channel_id = ? AND task_id = ? AND phase = 'TERMINAL' AND terminal_status = 'BLOCKED' AND terminal_reason = 'UNKNOWN_ERROR_NEEDS_DIAGNOSIS'`, [s.ws, s.ch, `${j.runId}-${j.kind}`]);
        break;
      }
      case 'resolve-permission':
        resolvePermission(this.db, this.clock, p, s, `${j.runId}-${j.kind}`);
        to = transitionJob(this.db, this.clock, s, id, 'QUEUED', { allowFrom: ['WAITING_HUMAN'], grantAttempts: 1, reason: 'permission resolved by owner' });
        break;
      case 'mark-manual-done': {
        const intent = listIntents(this.db, s).find((i) => i.destination === j.destination && i.state === 'MANUAL_REQUIRED' && j.runId && i.contentId === runContext(this.db, s, j.runId).contentId);
        if (!intent) throw new AppError('CONFLICT', 'no MANUAL_REQUIRED destination for this job');
        setIntentState(this.db, this.clock, s, intent.id, 'MANUAL_REQUIRED', 'MANUAL_DONE', { reason: 'owner confirmed manual post (owner evidence)' });
        to = j.state;
        break;
      }
    }
    this.log(p, { ws, ch }, `job.${action}`, id, { from: j.state, to });
    return getJob(this.db, s, id);
  }

  // ---------- publishing ----------
  publishPreview(_p: Principal, ws: string, ch: string, runId: string) {
    const s = this.sc(ws, ch);
    const rc = runContext(this.db, s, runId);
    const rel = latestRelease(this.db, s, rc.contentId);
    return {
      mode: 'SIMULATION', runId, contentId: rc.contentId, slot: rc.slot, release: rel?.release ?? null, releaseDigest: rel?.digest ?? null,
      intents: listIntents(this.db, s, rc.contentId), authorization: rc.run.authorizationId ? getAuthorization(this.db, s, rc.run.authorizationId) : null,
      nativeScheduleWarning: 'SIMULATED: real native scheduling capability is unverified (A5). Nothing is sent to any platform in A1.',
    };
  }
  /** Read-only reconcile against the SIMULATED platform; may move held jobs forward. Owner or system worker. */
  reconcile(p: Principal, ws: string, ch: string, intentId: string, opts: { visibilityWindowMs?: number } = {}) {
    if (!isOwner(p) && p.kind !== 'system' && p.kind !== 'worker') throw new AppError('FORBIDDEN', 'reconcile requires owner or system');
    const s = this.sc(ws, ch);
    const i = getIntent(this.db, s, intentId);
    if (isA5Intent(this.db, s, intentId)) {
      // A5 review P1-2: an A5 intent is reconciled only through its real adapter, never against the simulator.
      const held = { kind: 'HELD' as const, reason: 'A5_INTENT: reconcile through the A5 adapter (reconcileA5); the simulator cannot see it' };
      this.log(p, { ws, ch }, 'publish.reconcile', intentId, { outcome: held.kind, reason: held.reason });
      return { outcome: held, intent: i };
    }
    // R-08: never reconcile underneath a live publish attempt: while a worker holds an unexpired lease on a publish job
    // for this destination/slot, its upload may still be in flight. Held until that attempt ends or its lease expires.
    const inFlight = this.db.get<{ id: string }>(`SELECT id FROM jobs WHERE workspace_id = ? AND channel_id = ? AND kind = 'publish' AND destination = ? AND state = 'RUNNING' AND lease_expires_at >= ? AND run_id IN (SELECT id FROM runs WHERE workspace_id = ? AND channel_id = ? AND slot_id = ?)`, [s.ws, s.ch, i.destination, this.clock.nowIso(), s.ws, s.ch, i.slotId]);
    if (inFlight) {
      const held = { kind: 'HELD' as const, reason: `LIVE_LEASE: publish job ${inFlight.id} is in flight; reconcile after it ends or its lease expires` };
      this.log(p, { ws, ch }, 'publish.reconcile', intentId, { outcome: held.kind, reason: held.reason });
      return { outcome: held, intent: i };
    }
    const job = this.db.get<{ run_id: string; id: string }>(`SELECT run_id, id FROM jobs WHERE workspace_id = ? AND channel_id = ? AND kind = 'publish' AND destination = ? AND run_id IN (SELECT id FROM runs WHERE workspace_id = ? AND channel_id = ? AND slot_id = ?) ORDER BY created_at DESC LIMIT 1`, [s.ws, s.ch, i.destination, s.ws, s.ch, i.slotId]);
    const rc = job ? runContext(this.db, s, job.run_id) : null;
    const expected = i.remoteScheduledFor; // intended schedule persisted with the intent before the call
    const platform = new SimPlatform(this.db, this.clock, { faults: {}, visibilityDelayMs: rc?.scenario.visibilityDelayMs ?? 0 });
    const out = reconcileIntent(this.db, this.clock, platform, s, intentId, expected, opts);
    if (job) {
      const cur = getJob(this.db, s, job.id);
      if (cur.state === 'RECONCILE_REQUIRED') {
        if (out.kind === 'VERIFIED' || out.kind === 'ALREADY_VERIFIED') transitionJob(this.db, this.clock, s, job.id, 'SUCCEEDED', { reason: `reconciled: ${out.kind}` });
        else if (out.kind === 'SAFE_TO_RETRY') this.releaseHeldJob(s, job.id, out.reason);
        else if (out.kind === 'BLOCKED') this.settleHeldJob(s, job.id, 'BLOCKED', out.reason);
      }
    }
    this.log(p, { ws, ch }, 'publish.reconcile', intentId, { outcome: out.kind, reason: 'reason' in out ? out.reason : null });
    return { outcome: out, intent: getIntent(this.db, s, intentId) };
  }
  /** Reconcile every held destination (worker startup: reconcile before processing the local due queue). */
  reconcilePending(p: Principal) {
    // A5 intents are reconciled only through their adapter (reconcileA5); skipping them here also keeps the periodic
    // sweep from writing a HELD audit row per A5 intent per tick (re-review R3).
    const rows = this.db.all<{ workspace_id: string; channel_id: string; id: string }>(`SELECT i.workspace_id, i.channel_id, i.id FROM publish_intents i WHERE i.state IN ('UPLOAD_STARTED','UPLOAD_ACCEPTED','PROCESSING','RECONCILE_REQUIRED') AND NOT EXISTS (SELECT 1 FROM receipts r WHERE r.workspace_id = i.workspace_id AND r.channel_id = i.channel_id AND r.kind = 'RELEASE_APPROVAL_USED' AND r.intent_id = i.id)`);
    const stale = this.db.all<{ workspace_id: string; channel_id: string; id: string; run_id: string; destination: string }>(`SELECT workspace_id, channel_id, id, run_id, destination FROM jobs WHERE state = 'RECONCILE_REQUIRED' AND kind = 'publish'`);
    const results = rows.map((r) => ({ intent: r.id, ...this.reconcile(p, r.workspace_id, r.channel_id, r.id).outcome }));
    // Jobs held as RECONCILE_REQUIRED whose intent never left LOCAL_QUEUED (crash before the call): safe to retry.
    for (const j of stale) {
      const s = scope(j.workspace_id, j.channel_id);
      // The reconcile pass above may already have moved this job (VERIFIED -> SUCCEEDED, SAFE_TO_RETRY -> RETRYABLE).
      if (getJob(this.db, s, j.id).state !== 'RECONCILE_REQUIRED') continue;
      const rc = runContext(this.db, s, j.run_id);
      const i = listIntents(this.db, s, rc.contentId).find((x) => x.destination === j.destination);
      if (!i || i.state === 'LOCAL_QUEUED') this.releaseHeldJob(s, j.id, 'no call was made before the crash');
      else if (VERIFIED_INTENT_STATES.has(i.state) || i.state === 'MANUAL_REQUIRED') transitionJob(this.db, this.clock, s, j.id, 'SUCCEEDED', { reason: `destination already ${i.state}` });
      // Re-review N-6: the destination already reached a terminal-for-this-run state (crash between the intent write and
      // completeJob; a BLOCKED destination may still hold remote objects, which the intent keeps recording). Settle the job
      // as BLOCKED with that reason instead of leaving it RECONCILE_REQUIRED with no action.
      else if (['BLOCKED', 'MISSED_SCHEDULE', 'CANCELLED'].includes(i.state)) this.settleHeldJob(s, j.id, 'BLOCKED', `destination ${i.state}: ${i.reason ?? ''}`);
    }
    return results;
  }
  /**
   * A held publish job whose destination is proven untouched: retry it, unless the owner asked to cancel it while it was
   * held (re-review N-5: a cancel request must not leave it RETRYABLE-but-unclaimable forever).
   */
  private releaseHeldJob(s: Scope, jobId: string, reason: string) {
    this.settleHeldJob(s, jobId, 'RETRYABLE', reason);
  }
  /** End a reconcile hold; a pending owner cancel wins over any non-success outcome (re-review N-5 / D-1). */
  private settleHeldJob(s: Scope, jobId: string, to: 'RETRYABLE' | 'BLOCKED', reason: string) {
    if (getJob(this.db, s, jobId).cancelRequested) transitionJob(this.db, this.clock, s, jobId, 'CANCELLED', { reason: `CANCELLED_BY_OWNER after reconcile: ${reason}`.slice(0, 300) });
    else transitionJob(this.db, this.clock, s, jobId, to, { reason: reason.slice(0, 300) });
  }
  regate(p: Principal, ws: string, ch: string, intentId: string, newVersionHash: string) {
    const r = regateIntent(this.db, this.clock, p, this.sc(ws, ch), intentId, newVersionHash);
    this.log(p, { ws, ch }, 'publish.regate', intentId);
    return r;
  }
  listIntents(_p: Principal, ws: string, ch: string) {
    return listIntents(this.db, this.sc(ws, ch));
  }

  // ---------- agents / analytics / audit / budget ----------
  agentStatus(_p: Principal, ws = this.workspaceId, opts: { discover?: boolean } = {}) {
    const snaps = opts.discover ? discoverProviders(this.clock.nowIso()) : this.db.all<{ snapshot_json: string }>(
      `SELECT snapshot_json FROM capability_snapshots c WHERE workspace_id = ? AND created_at = (SELECT max(created_at) FROM capability_snapshots WHERE workspace_id = c.workspace_id AND provider = c.provider)`, [ws]).map((r) => JSON.parse(r.snapshot_json));
    if (opts.discover) for (const sn of snaps) this.db.run('INSERT OR REPLACE INTO capability_snapshots(workspace_id, provider, snapshot_json, created_at) VALUES (?,?,?,?)', [ws, sn.provider, JSON.stringify(sn), this.clock.nowIso()]);
    return {
      liveAdapters: 'DISABLED (A1: fixture providers only)',
      fixtureOrder: DEFAULT_SCENARIO.providerOrder,
      providers: (['claude', 'antigravity', 'codex'] as const).map((id) => ({ id, label: 'FIXTURE', circuit: providerCircuit(this.db, this.clock, ws, id), capability: snaps.find((x: { provider: string }) => x.provider === id) ?? null })),
      dispatchHalted: budgetSummary(this.db, ws).dispatchHalted,
    };
  }
  reconnectProvider(p: Principal, provider: string) {
    const id = ProviderIdSchema.parse(provider) as ProviderId;
    reconnectProvider(this.db, this.clock, p, this.workspaceId, id);
    this.log(p, { ws: this.workspaceId, ch: null }, 'agent.reconnect', id);
  }
  analytics(_p: Principal, ws: string, ch: string) {
    return listSnapshots(this.db, this.sc(ws, ch));
  }
  /** A6 read-only: state (NOT_CONNECTED / INSUFFICIENT_DATA / STALE / REVOKED / OK), raw per-video values, reasons. */
  youtubeAnalytics(p: Principal, ws: string, ch: string) {
    const maintenance = this.maintainYoutubeAnalytics(p, ws, ch);
    const st = youtubeAnalyticsStatus(this.yt(), this.sc(ws, ch), this.clock.nowIso());
    return { ...st, ...(maintenance.problems.length ? { reason: `${st.reason}; POLICY MAINTENANCE PROBLEM: ${maintenance.problems[0]}` } : {}), maintenance };
  }
  /**
   * A7: read one small, regular, non-symlink JSON object from the publisher outbox. Errors are reason CODES only (a parse
   * message can echo file content). Missing file -> MISSING.
   */
  private readOutboxJson(name: string): { ok: true; value: Record<string, unknown> } | { ok: false; code: 'NOT_CONFIGURED' | 'MISSING' | 'NOT_A_REGULAR_FILE' | 'TOO_LARGE' | 'UNREADABLE' | 'NOT_JSON_OBJECT' } {
    if (!this.publisherOutboxDir) return { ok: false, code: 'NOT_CONFIGURED' };
    // closeout: resolved once, the opened handle must be the regular file that was checked, bounded read (replacement race)
    const r = readRegularFileBounded(path.join(this.publisherOutboxDir, name), OUTBOX_STATUS_MAX_BYTES);
    if (!r.ok) return r;
    try {
      const v = JSON.parse(r.text) as unknown;
      return v && typeof v === 'object' && !Array.isArray(v) ? { ok: true, value: v as Record<string, unknown> } : { ok: false, code: 'NOT_JSON_OBJECT' };
    } catch {
      return { ok: false, code: 'UNREADABLE' };
    }
  }
  /**
   * A7-21 / S11 read-only: the YouTube grants' state from the publisher's non-secret connection files (channel id, scopes,
   * connectedAt, last check). The Testing-status refresh expiry is an ESTIMATE from connectedAt. Only whitelisted fields are
   * returned: never a token, client id or project number. A missing file is NOT_REPORTED, not "connected". A file that
   * names another scope is ignored. CONNECTED needs all three: the file's own scope (workspace + channel), a well-formed
   * YouTube channel id, and that id equal to the YouTube channel this studio channel's analytics syncs came from. Otherwise:
   * UNVERIFIED_LEGACY (pre-A7 file, no scope inside), CONNECTED_UNVERIFIED (no sync yet to compare), IDENTITY_MISMATCH.
   */
  youtubeConnections(_p: Principal, ws: string, ch: string) {
    this.sc(ws, ch);
    // the YouTube channel this studio channel is bound to = the channel of its latest API analytics sync (none -> unknown)
    const boundYt = this.yt().get<{ yt_channel: string }>("SELECT yt_channel FROM yt_sync_runs WHERE workspace_id=? AND channel_id=? AND source='API' ORDER BY synced_at DESC LIMIT 1", [ws, ch])?.yt_channel ?? null;
    const read = (kind: 'upload' | 'analytics') => {
      const r = this.readOutboxJson(kind === 'analytics' ? `youtube-analytics-connection-${ws}-${ch}.json` : `youtube-connection-${ws}-${ch}.json`);
      if (!r.ok) {
        if (r.code === 'MISSING') return { kind, state: 'NOT_REPORTED' as const };
        if (r.code === 'NOT_CONFIGURED') return { kind, state: 'NOT_CONFIGURED' as const };
        return { kind, state: 'UNREADABLE' as const, reason: r.code };
      }
      const v = r.value;
      const sc = v['scope'] as { workspaceId?: unknown; channelId?: unknown } | null | undefined;
      if (sc !== undefined && !(sc && typeof sc === 'object' && sc.workspaceId === ws && sc.channelId === ch)) return { kind, state: 'NOT_REPORTED' as const };
      // a pre-A7 publisher wrote no scope: the file name alone cannot tell `a`+`b-c` from `a-b`+`c`
      const scopeVerified = sc !== undefined;
      const str = (k: string) => (typeof v[k] === 'string' ? (v[k] as string).slice(0, 200) : null);
      const checkedAt = str('checkedAt');
      const connectedAt = str('connectedAt');
      const lifecycle = { ...oauthLifecycle(connectedAt ?? '', this.clock.nowIso()), estimate: true };
      if (!scopeVerified) {
        // never "connected": only the renew deadline stays visible (no channel or scope details from an unverified file)
        return { kind, state: 'UNVERIFIED_LEGACY' as const, scopeVerified: false, identityVerified: false, checkedAt, reason: 'pre-A7 publisher file without its own scope; re-run yt-verify with the A7 publisher', ...(v['connected'] === true ? { connectedAt, lifecycle } : {}) };
      }
      if (v['connected'] !== true) return { kind, state: 'DISCONNECTED' as const, checkedAt, scopeVerified };
      const ytId = str('channelId');
      if (!ytId || !/^UC[A-Za-z0-9_-]{22}$/.test(ytId)) return { kind, state: 'UNREADABLE' as const, reason: 'NO_YOUTUBE_CHANNEL_ID' };
      if (boundYt !== null && ytId !== boundYt) return { kind, state: 'IDENTITY_MISMATCH' as const, scopeVerified, identityVerified: false, checkedAt, reason: "the grant's YouTube channel differs from the channel this studio channel's analytics come from" };
      const identityVerified = boundYt !== null;
      return {
        kind, state: identityVerified ? ('CONNECTED' as const) : ('CONNECTED_UNVERIFIED' as const), scopeVerified, identityVerified,
        ...(identityVerified ? {} : { reason: 'no analytics sync for this channel yet: the YouTube channel identity cannot be compared' }),
        checkedAt, connectedAt, channelId: ytId, channelTitle: str('channelTitle'),
        scopes: Array.isArray(v['scopes']) ? (v['scopes'] as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 10) : [],
        lifecycle,
      };
    };
    return { upload: read('upload'), analytics: read('analytics'), note: 'from the publisher outbox (non-secret status written by yt-connect / yt-verify); the expiry is an estimate; renew with the publisher, never here' };
  }
  /**
   * A7-24 read-only: learning recommendations from REAL per-video YouTube values. A video counts only with the publisher's
   * `wr.yt-video-slot/2` record for THIS scope (labels from the sealed slot binding) whose plan version and digest match a
   * plan in this studio; its arm is the slot's pillar, its cohort the slot's format. Its age runs from `publicAt` only (a
   * private upload is not a public day); unknown -> NOT_SETTLED. One record per video. Videos without a record are listed
   * as unmapped, never guessed. Association only.
   */
  youtubeLearning(p: Principal, ws: string, ch: string, opts: { nextSlots?: number } = {}) {
    const st = this.youtubeAnalytics(p, ws, ch);
    // F01 fail closed: values are used only from a current, permitted, policy-clean store. Anything else (stale, access
    // blocked, revoked, authorization expired, maintenance problem, no data) withholds EVERY value: no KEEP_MORE/DEPRIORITIZE.
    const ineligible: string[] = [];
    if (st.state !== 'OK') ineligible.push(`ANALYTICS_${st.state}`);
    if (st.freshness.state !== 'FRESH' && st.state !== 'STALE') ineligible.push(st.freshness.state === null ? 'NO_SYNC' : 'ANALYTICS_STALE');
    if (st.authorization.state === 'EXPIRED' && st.state !== 'AUTHORIZATION_EXPIRED') ineligible.push('ANALYTICS_AUTHORIZATION_EXPIRED');
    if (st.maintenance.problems.length) ineligible.push('POLICY_MAINTENANCE_PROBLEM');
    const eligible = ineligible.length === 0;
    const s = this.sc(ws, ch);
    const nowMs = this.clock.nowMs();
    type Rec = { planId: string; planVersion: number; planDigest: string; slotId: string; pillar: string; format: string; videoId: string; publicAt: string | null };
    const records: Rec[] = [];
    const refused: Array<{ file: string; reason: string }> = [];
    let slotRecords = 'NOT_CONFIGURED';
    if (this.publisherOutboxDir) {
      let names: string[] = [];
      try {
        names = fs.readdirSync(this.publisherOutboxDir).filter((n) => n.startsWith(`youtube-video-slot.${ws}.${ch}.`) && n.endsWith('.json')).sort();
        slotRecords = 'READ';
      } catch (e) {
        slotRecords = `UNREADABLE:${(e as NodeJS.ErrnoException).code ?? 'ERROR'}`;
      }
      for (const f of names) {
        const r = this.readOutboxJson(f);
        if (!r.ok) {
          refused.push({ file: f, reason: r.code });
          continue;
        }
        const v = r.value;
        const str = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : null);
        // another scope whose name shares this prefix (e.g. channel `work` vs `work-rewired`): not ours, silently skipped
        if (v['workspaceId'] !== ws || v['channelId'] !== ch) continue;
        const ok = v['schemaVersion'] === 'wr.yt-video-slot/2' && v['intentState'] === 'PUBLISHED' && !!str('planId') && Number.isInteger(v['planVersion']) && /^[a-f0-9]{64}$/.test(str('planDigest') ?? '') && !!str('slotId')
          && !!str('pillar') && !!str('format') && /^[A-Za-z0-9_-]{11}$/.test(str('videoId') ?? '')
          // F06: a public date counts only with its basis (a readback that saw `public`); a bare date is never trusted
          && (v['publicAt'] === null ? v['publicAtBasis'] === null : (Number.isFinite(Date.parse(str('publicAt') ?? '')) && v['publicAtBasis'] === 'FIRST_OBSERVED_PUBLIC_READBACK'));
        if (!ok || f !== `youtube-video-slot.${ws}.${ch}.${str('planId')}.${str('slotId')}.json`) {
          refused.push({ file: f, reason: 'NOT_A_SLOT_RECORD_FOR_THIS_SCOPE' });
          continue;
        }
        records.push({ planId: str('planId')!, planVersion: v['planVersion'] as number, planDigest: str('planDigest')!, slotId: str('slotId')!, pillar: str('pillar')!, format: str('format')!, videoId: str('videoId')!, publicAt: str('publicAt') });
      }
    }
    // a video id recorded twice: every record of it is refused (file order never picks the label)
    const counts = new Map<string, number>();
    for (const r of records) counts.set(r.videoId, (counts.get(r.videoId) ?? 0) + 1);
    for (const r of records.filter((x) => counts.get(x.videoId)! > 1)) refused.push({ file: `youtube-video-slot.${ws}.${ch}.${r.planId}.${r.slotId}.json`, reason: 'DUPLICATE_VIDEO' });
    records.splice(0, records.length, ...records.filter((x) => counts.get(x.videoId) === 1));
    const plans = listPlans(this.db, s);
    const byVideo = (st.videos?.byVideo ?? {}) as Record<string, Record<string, number>>;
    const videos: LearningVideo[] = [];
    const unmappedSlots: Array<{ slot: string; reason: string }> = [];
    const publicDateUnknown: string[] = [];
    for (const r of records) {
      // exactly the sealed plan version and digest, never a later proposal
      const pl = plans.find((x) => x.planId === r.planId && x.version === r.planVersion);
      const slot = pl?.body.slots.find((x) => x.slotId === r.slotId);
      if (!pl || pl.digest !== r.planDigest || !slot || slot.pillar !== r.pillar || slot.format !== r.format) {
        unmappedSlots.push({ slot: `${r.planId} v${r.planVersion}/${r.slotId}`, reason: !pl ? 'PLAN_VERSION_NOT_IN_STUDIO' : pl.digest !== r.planDigest ? 'PLAN_DIGEST_MISMATCH' : 'SLOT_MISMATCH' });
        continue;
      }
      if (r.publicAt === null) publicDateUnknown.push(r.videoId);
      const v = eligible ? (byVideo[r.videoId] ?? {}) : {};
      const pick = (k: string) => (typeof v[k] === 'number' && Number.isFinite(v[k]) ? { [k]: v[k] } : {});
      videos.push({ videoId: r.videoId, arm: r.pillar, ageDays: r.publicAt === null ? Number.NaN : Math.floor((nowMs - Date.parse(r.publicAt)) / 86_400_000), values: { ...pick('views'), ...pick('engagedViews'), ...pick('averageViewPercentage'), ...pick('averageViewDuration') }, source: 'API', cohort: { format: r.format } });
    }
    const mapped = new Set(videos.map((v) => v.videoId));
    const learned = learnFromVideos(videos);
    // withheld values are reported as withheld, not as "missing from YouTube"
    const result = eligible ? learned : { ...learned, excluded: learned.excluded.map((x) => (x.reason === 'METRIC_MISSING' ? { ...x, reason: 'DATA_INELIGIBLE' as const } : x)) };
    const n = Math.max(0, Math.min(60, Math.floor(opts.nextSlots ?? 10)));
    return {
      ...result,
      eligibility: { state: eligible ? ('ELIGIBLE' as const) : ('INELIGIBLE' as const), reasons: ineligible },
      // REAL only when at least one video was actually counted (missing or unsettled data is never evidence)
      evidence: result.baseline.counted > 0 ? result.evidence : ('NONE' as const),
      analytics: { state: st.state, dataStatus: st.dataStatus, reason: st.reason },
      mapping: { slotRecords, mapped: mapped.size, unmappedVideos: Object.keys(byVideo).filter((id) => !mapped.has(id)).sort(), unmappedSlots, publicDateUnknown, refused },
      nextSlots: { slots: n, ...allocateSlots(result, n) },
      revenue: { state: 'NOT_AVAILABLE', reason: 'no authorized monetary source; never estimated' },
    };
  }
  /**
   * A7 S6 (CR-A7-06): the same policy maintenance for EVERY channel, run by the worker at startup and on a bounded cadence
   * while the host is running, so retention/revocation deadlines hold even when nobody opens Analytics. Nothing runs while
   * the host is off: the purge then happens at the next start (documented owner obligation, no false promise).
   */
  maintainAllYoutubeAnalytics(p: Principal): Array<{ ws: string; ch: string; purged: number; problems: string[] }> {
    const chans = this.db.all<{ ws: string; ch: string }>('SELECT workspace_id AS ws, id AS ch FROM channels ORDER BY workspace_id, id');
    return chans.map(({ ws, ch }) => {
      try {
        const m = this.maintainYoutubeAnalytics(p, ws, ch);
        const purged = m.retentionPurges.reduce((a, r) => a + r.rowsDeleted + r.runsDeleted, 0) + m.revocationsApplied.reduce((a, r) => a + r.rowsDeleted + r.runsDeleted, 0);
        return { ws, ch, purged, problems: m.problems };
      } catch (e) {
        return { ws, ch, purged: 0, problems: [`MAINTENANCE_FAILED:${(e as Error).message.slice(0, 160)}`] };
      }
    });
  }
  /**
   * A6 policy maintenance before any analytics read (no network, idempotent): (1) revocation files the publisher wrote
   * for this scope are applied (III.D.2, deletion well inside 7 days); (2) API data whose authorization was not
   * re-checked for 30 days is deleted (III.E.4.b). Deletions are audit-logged; nothing is imported here.
   */
  private maintainYoutubeAnalytics(p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    const now = this.clock.nowIso();
    let outbox: string = 'NOT_CONFIGURED';
    const revocations: Array<{ file: string; rowsDeleted: number; runsDeleted: number }> = [];
    const refused: Array<{ file: string; reason: string }> = [];
    if (this.publisherOutboxDir) {
      try {
        const files = fs.readdirSync(this.publisherOutboxDir).filter((f) => revocationFileFor(f, ws, ch)).sort();
        for (const f of files) {
          const r = this.readOutboxJson(f);
          if (!r.ok) {
            refused.push({ file: f, reason: r.code });
            continue;
          }
          try {
            revocations.push({ file: f, ...applyYoutubeRevocation(this.yt(), s, r.value, now) });
          } catch (e) {
            refused.push({ file: f, reason: (e as Error).message.slice(0, 160) });
          }
        }
        outbox = 'READ';
      } catch (e) {
        outbox = `UNREADABLE:${(e as NodeJS.ErrnoException).code ?? 'ERROR'}`;
      }
    }
    const retention = enforceYoutubeRetention(this.yt(), s, now);
    const deleted = revocations.reduce((a, r) => a + r.rowsDeleted + r.runsDeleted, 0) + retention.reduce((a, r) => a + r.rowsDeleted + r.runsDeleted, 0);
    if (deleted > 0 || retention.length) this.log(p, { ws, ch }, 'analytics.youtube.policy_purge', 'analytics.db', { revocations: revocations.filter((r) => r.rowsDeleted + r.runsDeleted > 0).length, retentionPurges: retention.length, deleted });
    // review finding 5: a revocation that cannot be applied, or an unreadable outbox, is never silent
    const problems = [...refused.map((r) => `REVOCATION_REFUSED:${r.file}:${r.reason}`), ...(outbox.startsWith('UNREADABLE') ? [`OUTBOX_${outbox}`] : [])];
    if (problems.length) this.log(p, { ws, ch }, 'analytics.youtube.policy_problem', 'analytics.db', { problems: problems.slice(0, 10) });
    return { outbox, revocationsApplied: revocations.filter((r) => r.rowsDeleted + r.runsDeleted > 0), revocationsRefused: refused, retentionPurges: retention, problems };
  }
  /**
   * A6 owner: imports the publisher's outbox files for this scope (revocations first, then syncs in time order). Files
   * are read, never deleted; an already imported sync is a no-op.
   */
  importYoutubeOutbox(p: Principal, ws: string, ch: string, dir: string) {
    requireOwner(p, 'analytics import');
    const s = this.sc(ws, ch);
    const files = fs.readdirSync(dir).filter((f) => f.startsWith(`youtube-analytics-`) && f.endsWith('.json')).sort();
    const rev = files.filter((f) => revocationFileFor(f, ws, ch));
    const syncs = files.filter((f) => new RegExp(`^youtube-analytics-${ws}-${ch}-\\d{14}\\.json$`).test(f));
    const read = (f: string) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as unknown;
    const out = { revocations: rev.map((f) => ({ file: f, ...applyYoutubeRevocation(this.yt(), s, read(f), this.clock.nowIso()) })), syncs: [] as Array<Record<string, unknown>> };
    for (const f of syncs) {
      try {
        out.syncs.push({ file: f, ...importYoutubeSync(this.yt(), s, read(f), this.clock.nowIso()) });
      } catch (e) {
        out.syncs.push({ file: f, refused: (e as Error).message.slice(0, 200) });
      }
    }
    this.log(p, { ws, ch }, 'analytics.youtube.import', 'outbox', { revocations: out.revocations.length, syncs: out.syncs.length });
    return out;
  }
  importYoutubeStudioCsv(p: Principal, ws: string, ch: string, ytChannel: string, csv: string) {
    requireOwner(p, 'analytics CSV import');
    const r = importStudioCsv(this.yt(), this.sc(ws, ch), { ytChannel, csv, nowIso: this.clock.nowIso() });
    this.log(p, { ws, ch }, 'analytics.youtube.csv', r.runId, { inserted: r.inserted, revised: r.revised });
    return r;
  }
  auditLog(_p: Principal, ws = this.workspaceId, limit = 200) {
    return this.db.all('SELECT seq, channel_id, actor, action, target, detail_json, correlation_id, created_at FROM audit_events WHERE workspace_id = ? ORDER BY seq DESC LIMIT ?', [ws, Math.min(1000, Math.max(1, limit))]);
  }
  budget(_p: Principal, ws = this.workspaceId) {
    return budgetSummary(this.db, ws);
  }
  clearDispatchHalt(p: Principal, note: string) {
    requireOwner(p, 'clearing a budget halt');
    this.db.run(`UPDATE settings SET value_json = 'false', updated_at = ? WHERE workspace_id = ? AND key = 'dispatch_halted'`, [this.clock.nowIso(), this.workspaceId]);
    this.db.run(`UPDATE alerts SET acknowledged_at = ? WHERE workspace_id = ? AND kind = 'BUDGET_VIOLATION' AND acknowledged_at IS NULL`, [this.clock.nowIso(), this.workspaceId]);
    this.log(p, { ws: this.workspaceId, ch: null }, 'budget.clear_halt', 'dispatch', { note });
  }

  // ---------- transfer ----------
  async exportWorkspace(p: Principal, outDir: string, opts: { deactivateSource: boolean; evidence?: string }) {
    const r = await exportBundle(this.db, this.clock, p, { dataDir: this.dataDir, artifactsRoot: this.store.root, outDir: path.resolve(outDir), workspaceId: this.workspaceId, deactivateSource: opts.deactivateSource, evidence: opts.evidence });
    this.log(p, { ws: this.workspaceId, ch: null }, 'transfer.export', path.basename(outDir), { deactivated: r.manifest.sourceDeactivated, artifacts: r.manifest.artifacts.length });
    return r;
  }

  // ---------- worker ----------
  claim(worker: string, leaseMs: number, only?: Scope): Claimed | null {
    // A4: production stage jobs are claimed only by the production worker (svc.production.claim), never by the A1 workflow.
    // A5.R1 CR-A5-09: publish_a5 jobs are claimed only by the A5 worker (kinds ['publish_a5']).
    return claimNext(this.db, this.clock, { worker, leaseMs, only, kinds: JOB_KINDS.filter((k) => k !== 'production' && k !== 'publish_a5') });
  }
  heartbeat(c: Claimed, worker: string, leaseMs: number) {
    return heartbeat(this.db, this.clock, c.s, c.id, c.fence, worker, leaseMs);
  }
  /** Execute a claimed job and apply its fenced completion. Exceptions become RETRYABLE with a safe reason. */
  async execute(c: Claimed, worker: string): Promise<JobState | 'STALE'> {
    if (c.kind === 'production') return this.production.execute(c, worker);
    let out;
    try {
      out = await executeJob({ db: this.db, clock: this.clock, store: this.store, authority: this.authority, crashAt: this.crashAt }, c, worker);
    } catch (e) {
      if (e instanceof AppError && e.code === 'STALE_FENCE') return 'STALE';
      const msg = e instanceof AppError ? `${e.code}: ${e.message}` : 'INTERNAL_ERROR';
      out = { to: 'RETRYABLE' as JobState, reason: msg.slice(0, 300) };
    }
    if (process.env.WR_FAULT_INJECTION === '1' && this.crashAt === 'before-commit') process.exit(137);
    try {
      return completeJob(this.db, this.clock, c.s, c.id, c.fence, worker, out);
    } catch (e) {
      if (e instanceof AppError && e.code === 'STALE_FENCE') return 'STALE';
      throw e;
    }
  }
}
