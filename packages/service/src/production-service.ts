/**
 * WR-01.A4 production core: requests, stage execution on the EXISTING runs/jobs queue (one job per stage, chained via
 * job_deps; claim/lease/fence/cancel/retry reused), fenced atomic promotion of stage receipts, skip-on-same-input
 * restarts, downstream-only invalidation, path containment, one heavy render per host, TECH/CONTENT QA and a release
 * status computed from asset receipts. Nothing here publishes: runs are created with include_publish = 0 and no
 * publish intent is ever written. Engines are reached only through the frozen EngineAdapter interface.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  AppError, AssetReceiptInputSchema, CreativeBundleSchema, Id, PRODUCTION_STAGES, ProductionRequestSchema, ProductionStageSchema, bundleTotalSec, canonicalJson, digest, sha256Hex,
  type AssetReceipt, type CreativeBundle, type JobState, type ProductionRequest, type ProductionStage, type ReleaseState,
} from '@wr/contracts';
import {
  ArtifactStore, assertCanStartWork, assertOwnership, audit, authorizationProblems, claimNext, completeJob, correlationId, createRun, enqueueJob, getAuthorization, getChannel, getJob,
  getPlan, heartbeat, isOwner, listAccounts, listJobs, newId, planRejection, requireOwner, transitionJob, type Claimed, type Clock, type OwnerAuthority, type Principal,
} from '@wr/core';
import { scope, type Db, type Scope } from '@wr/storage';
import {
  assertContained, assertTreeClean, copyTreeContained, dirBytes, ensureDirContained, placeholderScene, realInside, sha256File, storyboard, techQa, voiceProvenanceProblem,
  type CreativeAgent, type EngineAdapter,
} from '@wr/production';

type R = Record<string, string | number | null>;
export type EngineFactory = () => Promise<EngineAdapter>;
export const PRODUCTION_AGENT_PROMPT_VERSION = 'production-script-prompt/1';
const STAGES = PRODUCTION_STAGES;
const slug = (st: ProductionStage) => st.toLowerCase().replace('_', '-');
const PILOT_KEY = 'production.pilot_channels';
const LOCK_KEY = 'production.render_lock';
const CARRIER_PLAN = 'a4-pilot-carrier';
const AGENT_BUDGET = { maxCallsPerDigest: 1, maxRepairs: 1 } as const;

export interface ProductionOptions {
  /** Root for production media; files live at <mediaRoot>/<ws>/<ch>/_production/<requestId>/<stage>/attempt-<fence>/. */
  mediaRoot: string;
  engineFactory?: EngineFactory | null;
  agents?: readonly CreativeAgent[];
  authority: OwnerAuthority | null;
}

type StageResult =
  | { kind: 'ACCEPT'; files: Array<{ abs: string; artifactKind: 'metadata' | 'script' | 'render' | 'qa' | 'release'; master?: boolean }>; detail: Record<string, unknown> }
  | { kind: 'JOB'; to: JobState; reason: string; errorClass?: string; retryDelayMs?: number; refundAttempt?: boolean };

export interface StageReceiptRow {
  receiptId: string; requestId: string; stage: ProductionStage; jobId: string; attemptFence: number; inputDigest: string; outputDigest: string; artifactIds: string[];
  engineVersion: string; outcome: string; accepted: boolean; detail: Record<string, unknown>; startedAt: string; endedAt: string; invalidatedAt: string | null; invalidatedReason: string | null;
}

export class ProductionService {
  private readonly db: Db;
  private readonly clock: Clock;
  private readonly store: ArtifactStore;
  private readonly o: ProductionOptions;
  private enginePromise: Promise<EngineAdapter> | null = null;
  /** In-process aborters of running stages (cancel => abort => engine kills its owned process tree). */
  private readonly running = new Map<string, AbortController>();
  readonly mediaRoot: string;

  constructor(db: Db, clock: Clock, store: ArtifactStore, o: ProductionOptions) {
    this.db = db;
    this.clock = clock;
    this.store = store;
    this.o = o;
    fs.mkdirSync(o.mediaRoot, { recursive: true });
    this.mediaRoot = fs.realpathSync.native(o.mediaRoot);
  }

  private sc(ws: string, ch: string): Scope {
    const s = scope(ws, ch);
    getChannel(this.db, s);
    return s;
  }
  private log(p: Principal, s: Scope, action: string, target: string, detail: Record<string, unknown> = {}) {
    audit(this.db, this.clock, { ws: s.ws, ch: s.ch, principal: p, action, target, detail, correlationId: correlationId() });
  }
  /** Per-channel media base (realpath-checked). Every production path is derived from validated ids, never request strings. */
  mediaBase(s: Scope): string {
    return ensureDirContained(this.mediaRoot, path.join(this.mediaRoot, s.ws, s.ch));
  }
  private requestDir(s: Scope, requestId: string) {
    return path.join(this.mediaBase(s), '_production', Id.parse(requestId));
  }
  /**
   * <media>/<ws>/<ch>/_production/<requestId>/<stage>/attempt-<fence>-<runId>/ : the job fence is unique per job, and a
   * restart creates new jobs (fence 1 again), so the run id keeps every attempt dir unique and never reused.
   */
  attemptDir(s: Scope, requestId: string, stage: ProductionStage, fence: number, runId: string): string {
    const d = path.join(this.requestDir(s, requestId), slug(stage), `attempt-${fence}-${Id.parse(runId)}`);
    return ensureDirContained(this.mediaRoot, d);
  }
  /** Select the engine for this process (CLI/worker). Never switches an engine already used by this process. */
  setEngineFactory(f: EngineFactory | null) {
    if (this.enginePromise) throw new AppError('CONFLICT', 'engine already initialised in this process');
    this.o.engineFactory = f;
  }
  get engineConfigured() {
    return !!this.o.engineFactory;
  }
  private async engine(): Promise<EngineAdapter> {
    if (!this.o.engineFactory) throw new AppError('NOT_IMPLEMENTED', 'ENGINE_NOT_AVAILABLE: no production engine configured in this process');
    this.enginePromise ??= this.o.engineFactory();
    return this.enginePromise;
  }

  // ---------------- pilot flag (minimal mechanism: settings key, owner-only, account-less channels only) ----------------
  isPilotChannel(s: Scope): boolean {
    const v = this.db.get<{ v: string }>('SELECT value_json AS v FROM settings WHERE workspace_id = ? AND key = ?', [s.ws, PILOT_KEY])?.v;
    try {
      return Array.isArray(JSON.parse(v ?? '[]')) && (JSON.parse(v ?? '[]') as string[]).includes(s.ch);
    } catch {
      return false;
    }
  }
  setPilotChannel(p: Principal, ws: string, ch: string, enabled: boolean) {
    requireOwner(p, 'flagging an isolated pilot channel');
    const s = this.sc(ws, ch);
    if (enabled && listAccounts(this.db, s).length) throw new AppError('CONFLICT', 'PILOT_CHANNEL_HAS_ACCOUNTS: an isolated pilot channel must have no publishing accounts');
    const cur = new Set<string>(JSON.parse(this.db.get<{ v: string }>('SELECT value_json AS v FROM settings WHERE workspace_id = ? AND key = ?', [ws, PILOT_KEY])?.v ?? '[]') as string[]);
    if (enabled) cur.add(ch);
    else cur.delete(ch);
    this.db.run('INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES (?,?,?,?) ON CONFLICT(workspace_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at', [ws, PILOT_KEY, JSON.stringify([...cur].sort()), this.clock.nowIso()]);
    this.log(p, s, enabled ? 'production.pilot.flag' : 'production.pilot.unflag', ch);
    return { channelId: ch, pilot: enabled };
  }

  // ---------------- asset / rights receipts (append-only) ----------------
  addAssetReceipt(p: Principal, ws: string, ch: string, raw: unknown): AssetReceipt {
    requireOwner(p, 'recording an asset/rights receipt');
    const s = this.sc(ws, ch);
    const r = AssetReceiptInputSchema.parse(raw);
    if (this.db.get('SELECT 1 AS x FROM production_asset_receipts WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, r.receiptId])) throw new AppError('CONFLICT', 'receipt id exists (receipts are append-only; record a new id)');
    this.db.run(
      `INSERT INTO production_asset_receipts(workspace_id, channel_id, id, kind, source, license, license_url, attribution, restrictions, file_sha256, verified_by, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [s.ws, s.ch, r.receiptId, r.kind, r.source, r.license, r.licenseUrl, r.attribution, r.restrictions, r.fileSha256, r.verifiedBy, r.status, p.kind, this.clock.nowIso()],
    );
    this.log(p, s, 'production.asset_receipt.add', r.receiptId, { kind: r.kind, status: r.status, verifiedBy: r.verifiedBy });
    return this.assetReceipts(s).find((x) => x.receiptId === r.receiptId)!;
  }
  private assetReceipts(s: Scope): AssetReceipt[] {
    return this.db.all<R>('SELECT * FROM production_asset_receipts WHERE workspace_id = ? AND channel_id = ? ORDER BY created_at, id', [s.ws, s.ch]).map((r) => ({
      workspaceId: s.ws, channelId: s.ch, receiptId: String(r.id), kind: r.kind as AssetReceipt['kind'], source: String(r.source), license: String(r.license), licenseUrl: (r.license_url as string) ?? null,
      attribution: String(r.attribution), restrictions: String(r.restrictions), fileSha256: (r.file_sha256 as string) ?? null, verifiedBy: r.verified_by as AssetReceipt['verifiedBy'], status: r.status as AssetReceipt['status'], createdAt: String(r.created_at),
    }));
  }
  listAssetReceipts(_p: Principal, ws: string, ch: string) {
    return this.assetReceipts(this.sc(ws, ch));
  }

  // ---------------- requests ----------------
  /** A3 gates for PLANNER mode (entry, start, PREPARE and before RENDER). Empty list = pass. Never approves anything. */
  gateProblems(s: Scope, req: ProductionRequest): string[] {
    const out: string[] = [];
    if (req.mode !== 'PLANNER') return out;
    if (this.isPilotChannel(s)) out.push('PILOT_CHANNEL_CANNOT_RUN_PLANNER_MODE');
    const ref = req.planRef!;
    let plan;
    try {
      plan = getPlan(this.db, s, ref.planId, ref.version);
    } catch {
      return [...out, 'PLAN_MISSING'];
    }
    const slot = plan.body.slots.find((x) => x.slotId === ref.slotId);
    if (!slot) out.push('SLOT_MISSING');
    else {
      if (slot.readiness !== undefined && slot.readiness !== 'READY') out.push('SLOT_NOT_READY');
      if (slot.format !== 'short') out.push('SLOT_FORMAT_NOT_SHORT');
      const expectedKey = `${s.ch}:${slot.candidateRef?.candidateId ?? slot.slotId}`;
      if (req.contentKey !== expectedKey) out.push('CONTENT_KEY_MISMATCH');
      if (req.candidateRef && (req.candidateRef.candidateId !== slot.candidateRef?.candidateId || req.candidateRef.revision !== slot.candidateRef?.revision)) out.push('CANDIDATE_MISMATCH');
    }
    if (planRejection(this.db, s, ref.planId, ref.version)) out.push('PLAN_REJECTED');
    let auth;
    try {
      auth = getAuthorization(this.db, s, ref.authorizationId);
    } catch {
      return [...new Set([...out, 'AUTHORIZATION_MISSING'])];
    }
    if (auth.scope.planId !== ref.planId || auth.scope.planVersion !== ref.version) out.push('AUTHORIZATION_SCOPE_MISMATCH');
    if (slot && !auth.scope.formats.includes(slot.format)) out.push('SCOPE_FORMAT_MISMATCH');
    if (slot && !auth.scope.pillars.includes(slot.pillar)) out.push('SCOPE_PILLAR_MISMATCH');
    out.push(...authorizationProblems(this.db, this.o.authority, this.clock, s, auth));
    return [...new Set(out)];
  }

  createRequest(p: Principal, ws: string, ch: string, raw: unknown) {
    requireOwner(p, 'creating a production request');
    const s = this.sc(ws, ch);
    const req = ProductionRequestSchema.parse(raw);
    if (req.channelId !== ch) throw new AppError('SCOPE_VIOLATION', 'request channelId differs from the route channel');
    const pilot = this.isPilotChannel(s);
    if (req.mode === 'ISOLATED_PILOT' && !pilot) throw new AppError('FORBIDDEN', 'ISOLATED_PILOT requests run only in a channel flagged as an isolated pilot (wr production pilot <ch> on)');
    const known = new Set(this.assetReceipts(s).map((x) => x.receiptId));
    const refs = [...req.receipts.rights, ...(req.receipts.demo ? [req.receipts.demo] : []), ...(req.creative?.bundle.assets.map((a) => a.receiptId).filter((x): x is string => !!x) ?? [])];
    const missing = refs.filter((x) => !known.has(x));
    if (missing.length) throw new AppError('VALIDATION_FAILED', `unknown asset receipt id(s) in this channel: ${[...new Set(missing)].slice(0, 5).join(', ')}`);
    if (this.db.get('SELECT 1 AS x FROM production_requests WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, req.requestId])) throw new AppError('CONFLICT', 'requestId exists (requests are immutable; use a new id)');
    const problems = this.gateProblems(s, req);
    const now = this.clock.nowIso();
    this.db.run(
      `INSERT INTO production_requests(workspace_id, channel_id, id, mode, content_key, request_json, digest, status, held_reasons_json, run_id, redo_json, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,NULL,'{}',?,?,?)`,
      [s.ws, s.ch, req.requestId, req.mode, req.contentKey, canonicalJson(req), digest(req), problems.length ? 'HELD' : 'CREATED', JSON.stringify(problems), p.kind, now, now],
    );
    this.log(p, s, 'production.request.create', req.requestId, { mode: req.mode, contentKey: req.contentKey, digest: digest(req), held: problems });
    return this.status(p, ws, ch, req.requestId);
  }

  private loadRequest(s: Scope, requestId: string) {
    const r = this.db.get<R>('SELECT * FROM production_requests WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, Id.parse(requestId)]);
    if (!r) throw new AppError('NOT_FOUND', 'production request not found in this channel');
    const req = ProductionRequestSchema.parse(JSON.parse(String(r.request_json)));
    if (digest(req) !== r.digest) throw new AppError('VALIDATION_FAILED', 'REQUEST_DIGEST_MISMATCH: stored request does not match its digest');
    return { req, status: String(r.status), held: JSON.parse(String(r.held_reasons_json)) as string[], runId: (r.run_id as string) ?? null, redo: JSON.parse(String(r.redo_json)) as Record<string, number>, digest: String(r.digest), createdAt: String(r.created_at), createdBy: String(r.created_by) };
  }
  private setRequestState(s: Scope, requestId: string, status: string, held: string[], runId?: string) {
    this.db.run(`UPDATE production_requests SET status = ?, held_reasons_json = ?, run_id = coalesce(?, run_id), updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?`, [status, JSON.stringify(held), runId ?? null, this.clock.nowIso(), s.ws, s.ch, requestId]);
  }

  /** Pilot runs need a plan row (runs.plan_id FK): a system carrier plan with ZERO slots, never approvable into publishing. */
  private carrierPlan(s: Scope): { planId: string; version: number } {
    const ex = this.db.get<{ version: number }>('SELECT version FROM plans WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? ORDER BY version DESC LIMIT 1', [s.ws, s.ch, CARRIER_PLAN]);
    if (ex) return { planId: CARRIER_PLAN, version: Number(ex.version) };
    const ch = getChannel(this.db, s);
    const today = this.clock.nowIso().slice(0, 10);
    const body = { schemaVersion: 'wr.plan/1.0', title: 'A4 ISOLATED PILOT production carrier (no slots; not a publishing plan)', timezone: ch.timezone, window: { start: today, end: today }, maxPerDay: 0, slots: [], notes: 'System carrier for isolated pilot production runs (include_publish = 0). It has no slots, so nothing can be scheduled or published from it.' };
    this.db.run('INSERT INTO plans(workspace_id, channel_id, plan_id, version, body_json, digest, proposed_by, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [s.ws, s.ch, CARRIER_PLAN, 1, JSON.stringify(body), digest(body), 'system', 'PROPOSED', this.clock.nowIso()]);
    return { planId: CARRIER_PLAN, version: 1 };
  }

  /** Owner-only start (or restart): re-checks the gates, then enqueues one job per stage on the existing queue. */
  start(p: Principal, ws: string, ch: string, requestId: string) {
    requireOwner(p, 'starting production');
    const s = this.sc(ws, ch);
    assertCanStartWork(this.db, { sideEffect: false });
    const r = this.loadRequest(s, requestId);
    if (r.runId && listJobs(this.db, s, { runId: r.runId }).some((j) => !['SUCCEEDED', 'CANCELLED', 'FAILED_FINAL'].includes(j.state))) throw new AppError('CONFLICT', 'this request already has an active run; cancel or retry it');
    if (r.req.mode === 'ISOLATED_PILOT' && !this.isPilotChannel(s)) throw new AppError('FORBIDDEN', 'channel is no longer flagged as an isolated pilot');
    const problems = this.gateProblems(s, r.req);
    if (problems.length) {
      this.setRequestState(s, requestId, 'HELD', problems);
      this.log(p, s, 'production.request.held', requestId, { reasons: problems });
      return { ...this.status(p, ws, ch, requestId), started: false };
    }
    const runId = newId('prun');
    this.db.tx(() => {
      const plan = r.req.mode === 'PLANNER' ? { planId: r.req.planRef!.planId, version: r.req.planRef!.version } : this.carrierPlan(s);
      createRun(this.db, this.clock, s, {
        id: runId, planId: plan.planId, planVersion: plan.version, authorizationId: r.req.mode === 'PLANNER' ? r.req.planRef!.authorizationId : null, slotId: r.req.mode === 'PLANNER' ? r.req.planRef!.slotId : 'pilot',
        scenario: { kind: 'A4_PRODUCTION', requestId, mode: r.req.mode }, includePublish: false, createdBy: p.kind,
      });
      let prev: string | null = null;
      for (const st of STAGES) {
        const id = `${runId}-${slug(st)}`;
        enqueueJob(this.db, this.clock, s, { id, runId, kind: 'production', payload: { requestId, stage: st }, dependsOn: prev ? [prev] : [], maxAttempts: 3 });
        prev = id;
      }
      this.setRequestState(s, requestId, 'ACTIVE', [], runId);
    });
    this.log(p, s, 'production.start', requestId, { runId, mode: r.req.mode, includePublish: false });
    return { ...this.status(p, ws, ch, requestId), started: true };
  }

  cancel(p: Principal, ws: string, ch: string, requestId: string) {
    requireOwner(p, 'cancelling production');
    const s = this.sc(ws, ch);
    const r = this.loadRequest(s, requestId);
    const touched: string[] = [];
    // One IMMEDIATE tx: the job snapshot cannot race a worker completing a stage in another process (stress finding:
    // SUCCEEDED -> CANCELLED was attempted on a job finished between the listing and the transition).
    this.db.tx(() => {
      if (r.runId) {
        for (const j of listJobs(this.db, s, { runId: r.runId })) {
          if (['SUCCEEDED', 'CANCELLED', 'FAILED_FINAL'].includes(j.state)) continue;
          transitionJob(this.db, this.clock, s, j.id, 'CANCELLED', { reason: 'cancelled by owner' });
          touched.push(j.id);
        }
      }
      this.setRequestState(s, requestId, 'CANCELLED', r.held);
    });
    for (const id of touched) this.running.get(`${s.ws}/${s.ch}/${id}`)?.abort();
    this.log(p, s, 'production.cancel', requestId, { jobs: touched });
    return this.status(p, ws, ch, requestId);
  }

  retry(p: Principal, ws: string, ch: string, requestId: string) {
    requireOwner(p, 'retrying production');
    const s = this.sc(ws, ch);
    const r = this.loadRequest(s, requestId);
    if (!r.runId) throw new AppError('CONFLICT', 'not started');
    const problems = this.gateProblems(s, r.req);
    if (problems.length) {
      this.setRequestState(s, requestId, 'HELD', problems);
      return { ...this.status(p, ws, ch, requestId), retried: [] as string[] };
    }
    const retried: string[] = [];
    for (const j of listJobs(this.db, s, { runId: r.runId })) {
      if (!['FAILED_FINAL', 'BLOCKED', 'WAITING_AGENT'].includes(j.state)) continue;
      transitionJob(this.db, this.clock, s, j.id, 'QUEUED', { allowFrom: ['BLOCKED', 'WAITING_AGENT', 'FAILED_FINAL'], grantAttempts: j.state === 'FAILED_FINAL' || j.attempts >= j.maxAttempts ? 2 : 0, reason: 'retry granted by owner' });
      retried.push(j.id);
    }
    this.setRequestState(s, requestId, 'ACTIVE', []);
    this.log(p, s, 'production.retry', requestId, { jobs: retried });
    return { ...this.status(p, ws, ch, requestId), retried };
  }

  /** Owner asks to redo a stage on the next start: its input digest changes, so it and (if its output changes) everything downstream re-run. */
  redo(p: Principal, ws: string, ch: string, requestId: string, stage: string) {
    requireOwner(p, 'redoing a production stage');
    const s = this.sc(ws, ch);
    const st = ProductionStageSchema.parse(stage);
    const r = this.loadRequest(s, requestId);
    if (r.runId && listJobs(this.db, s, { runId: r.runId }).some((j) => !['SUCCEEDED', 'CANCELLED', 'FAILED_FINAL', 'BLOCKED', 'WAITING_AGENT'].includes(j.state))) throw new AppError('CONFLICT', 'request is running; cancel first');
    const redo = { ...r.redo, [st]: (r.redo[st] ?? 0) + 1 };
    this.db.run('UPDATE production_requests SET redo_json = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?', [JSON.stringify(redo), this.clock.nowIso(), s.ws, s.ch, requestId]);
    this.log(p, s, 'production.redo', requestId, { stage: st, n: redo[st] });
    return { requestId, stage: st, redo };
  }

  /** Human playback review of the accepted master (CONTENT_QA input). Owner only; one review per master revision. */
  recordHumanReview(p: Principal, ws: string, ch: string, requestId: string, b: { artifactId: string; verdict: 'PASS' | 'FAIL'; notes: string }) {
    requireOwner(p, 'recording a human playback review');
    const s = this.sc(ws, ch);
    this.loadRequest(s, requestId);
    const master = this.master(s, requestId);
    if (!master || master.id !== b.artifactId) throw new AppError('CONFLICT', 'review must name the currently accepted master artifact of this request');
    const key = `human-review:${s.ws}:${s.ch}:${requestId}:${b.artifactId}`;
    if (this.db.get('SELECT 1 AS x FROM receipts WHERE effect_key = ?', [key])) throw new AppError('CONFLICT', 'this master revision already has a human review');
    this.db.run(`INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?, 'HUMAN_PLAYBACK_REVIEW', NULL, NULL, ?, ?)`, [
      s.ws, s.ch, newId('hrev'), key, JSON.stringify({ requestId, artifactId: b.artifactId, sha256: master.sha256, verdict: b.verdict, notes: b.notes.slice(0, 1000), by: p.kind }), this.clock.nowIso(),
    ]);
    this.log(p, s, 'production.human_review', requestId, { artifactId: b.artifactId, verdict: b.verdict });
    return this.status(p, ws, ch, requestId);
  }
  private humanReview(s: Scope, requestId: string, artifactId: string): { verdict: 'PASS' | 'FAIL'; notes: string } | null {
    const r = this.db.get<{ b: string }>('SELECT body_json AS b FROM receipts WHERE effect_key = ?', [`human-review:${s.ws}:${s.ch}:${requestId}:${artifactId}`]);
    return r ? (JSON.parse(r.b) as { verdict: 'PASS' | 'FAIL'; notes: string }) : null;
  }

  // ---------------- receipts / reads ----------------
  private rowToReceipt(r: R): StageReceiptRow {
    return {
      receiptId: String(r.id), requestId: String(r.request_id), stage: r.stage as ProductionStage, jobId: String(r.job_id), attemptFence: Number(r.attempt_fence), inputDigest: String(r.input_digest), outputDigest: String(r.output_digest),
      artifactIds: JSON.parse(String(r.artifact_ids_json)), engineVersion: String(r.engine_version), outcome: String(r.outcome), accepted: r.accepted === 1, detail: JSON.parse(String(r.detail_json)),
      startedAt: String(r.started_at), endedAt: String(r.ended_at), invalidatedAt: (r.invalidated_at as string) ?? null, invalidatedReason: (r.invalidated_reason as string) ?? null,
    };
  }
  accepted(s: Scope, requestId: string, stage: ProductionStage): StageReceiptRow | null {
    const r = this.db.get<R>('SELECT * FROM production_stage_receipts WHERE workspace_id = ? AND channel_id = ? AND request_id = ? AND stage = ? AND accepted = 1', [s.ws, s.ch, requestId, stage]);
    return r ? this.rowToReceipt(r) : null;
  }
  stageReceipts(s: Scope, requestId: string): StageReceiptRow[] {
    return this.db.all<R>('SELECT * FROM production_stage_receipts WHERE workspace_id = ? AND channel_id = ? AND request_id = ? ORDER BY ended_at, id', [s.ws, s.ch, requestId]).map((r) => this.rowToReceipt(r));
  }
  receipts(_p: Principal, ws: string, ch: string, requestId: string) {
    const s = this.sc(ws, ch);
    const r = this.loadRequest(s, requestId);
    const used = this.usedReceiptIds(s, r.req);
    const master = this.master(s, requestId);
    return { stage: this.stageReceipts(s, requestId), assets: this.assetReceipts(s).filter((x) => used.has(x.receiptId)), humanReview: master ? this.humanReview(s, requestId, master.id) : null };
  }
  private master(s: Scope, requestId: string) {
    const rr = this.accepted(s, requestId, 'RENDER');
    const id = (rr?.detail.masterArtifactId as string | undefined) ?? null;
    return id ? this.store.get(this.db, s, id) : null;
  }
  private bundleOf(s: Scope, req: ProductionRequest): CreativeBundle | null {
    if (req.creative) return req.creative.bundle;
    const sr = this.accepted(s, req.requestId, 'SCRIPT');
    const art = sr?.artifactIds[0];
    if (!art) return null;
    try {
      return CreativeBundleSchema.parse(JSON.parse(this.readProductionFile(s, art).toString('utf8')));
    } catch {
      return null;
    }
  }
  private usedReceiptIds(s: Scope, req: ProductionRequest): Set<string> {
    const b = this.bundleOf(s, req);
    return new Set([...req.receipts.rights, ...(req.receipts.demo ? [req.receipts.demo] : []), ...(b?.assets.map((a) => a.receiptId).filter((x): x is string => !!x) ?? [])]);
  }

  /**
   * Release status (CR-A3-04): computed from QA receipts, the human review and the CURRENT asset receipts. Request booleans
   * are never evidence. RELEASE_READY needs TECH_QA pass, a human playback PASS, every used asset CLEARED and, when the
   * script claims a demonstration, a CLEARED DEMO_CAPTURE receipt. Nothing here approves or publishes.
   */
  release(s: Scope, req: ProductionRequest) {
    const tq = this.accepted(s, req.requestId, 'TECH_QA');
    const techQa = !tq ? 'PENDING' : (tq.detail.verdict as string) === 'PASS' ? 'PASS' : 'FAIL';
    const master = this.master(s, req.requestId);
    const hr = master ? this.humanReview(s, req.requestId, master.id) : null;
    const contentQa = !hr ? 'HUMAN_PLAYBACK_REQUIRED' : hr.verdict;
    const all = new Map(this.assetReceipts(s).map((x) => [x.receiptId, x]));
    const b = this.bundleOf(s, req);
    const rightsPending: string[] = [];
    for (const a of b?.assets ?? []) if (!a.receiptId) rightsPending.push(`ASSET_${a.id}_NO_RECEIPT`);
    for (const id of this.usedReceiptIds(s, req)) {
      const x = all.get(id);
      if (!x) rightsPending.push(`RECEIPT_${id}_MISSING`);
      else if (x.status !== 'CLEARED') rightsPending.push(`RECEIPT_${id}_${x.status}`);
    }
    if (!b) rightsPending.push('NO_CREATIVE_BUNDLE');
    else if (b.claimsDemonstration) {
      const d = req.receipts.demo ? all.get(req.receipts.demo) : undefined;
      if (!d || d.kind !== 'DEMO_CAPTURE' || d.status !== 'CLEARED') rightsPending.push('DEMO_RECEIPT_REQUIRED');
    }
    const rightsOk = rightsPending.length === 0;
    const state: ReleaseState = techQa === 'PENDING' ? 'TECH_QA_PENDING' : techQa === 'FAIL' ? 'TECH_QA_FAIL' : contentQa === 'HUMAN_PLAYBACK_REQUIRED' ? 'HUMAN_PLAYBACK_PENDING' : contentQa === 'FAIL' ? 'CONTENT_QA_FAIL' : !rightsOk ? 'RELEASE_RIGHTS_PENDING' : 'RELEASE_READY';
    return {
      state, techQa, contentQa, rightsPending: [...new Set(rightsPending)],
      flags: { TECH_QA_PASS: techQa === 'PASS', CONTENT_QA_PASS: contentQa === 'PASS', HUMAN_PLAYBACK_PENDING: contentQa === 'HUMAN_PLAYBACK_REQUIRED', RELEASE_RIGHTS_PENDING: !rightsOk, RELEASE_READY: state === 'RELEASE_READY' },
      publishing: 'NONE (A4 creates no publish intents; REVIEW_READY is not publish approval)',
    };
  }

  status(_p: Principal, ws: string, ch: string, requestId: string) {
    const s = this.sc(ws, ch);
    const r = this.loadRequest(s, requestId);
    const jobs = r.runId ? listJobs(this.db, s, { runId: r.runId }) : [];
    const engineLabel = r.req.enginePin.name === 'fake' ? 'FIXTURE' : 'NATIVE';
    const gate = r.req.mode === 'PLANNER' ? { mode: 'PLANNER', planRef: r.req.planRef, problems: this.gateProblems(s, r.req) } : { mode: 'ISOLATED_PILOT', pilotChannel: this.isPilotChannel(s), pilotAuth: r.req.pilotAuth };
    return {
      requestId, channelId: ch, mode: r.req.mode, contentKey: r.req.contentKey, digest: r.digest, status: r.status, heldReasons: r.held, runId: r.runId, createdAt: r.createdAt,
      label: { engine: engineLabel, creative: r.req.creative?.source ?? 'AGENT_REQUIRED', publishing: 'SIMULATION / NO LIVE PUBLISHING' },
      gate,
      stages: STAGES.map((st) => {
        const j = jobs.find((x) => x.id.endsWith(`-${slug(st)}`));
        const a = this.accepted(s, requestId, st);
        return { stage: st, job: j ? { id: j.id, state: j.state, reason: j.reason, attempts: j.attempts, maxAttempts: j.maxAttempts, fence: j.fence } : null, accepted: a ? { receiptId: a.receiptId, inputDigest: a.inputDigest, outputDigest: a.outputDigest, attemptFence: a.attemptFence, artifactIds: a.artifactIds, endedAt: a.endedAt, detail: a.detail } : null };
      }),
      release: this.release(s, r.req),
      master: this.master(s, requestId),
    };
  }
  listRequests(p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    return this.db.all<{ id: string }>('SELECT id FROM production_requests WHERE workspace_id = ? AND channel_id = ? ORDER BY created_at DESC, id', [s.ws, s.ch]).map((x) => this.status(p, ws, ch, x.id));
  }
  /** Production artifacts of a channel (optionally one request). */
  artifacts(_p: Principal, ws: string, ch: string, requestId?: string) {
    const s = this.sc(ws, ch);
    const like = requestId ? `_production/${Id.parse(requestId)}/%` : '_production/%';
    return this.db.all<R>('SELECT id, content_id, version, kind, rel_path, sha256, bytes, label, created_at FROM artifacts WHERE workspace_id = ? AND channel_id = ? AND rel_path LIKE ? ORDER BY created_at, id', [s.ws, s.ch, like]).map((r) => ({
      artifactId: String(r.id), contentId: String(r.content_id), version: Number(r.version), kind: String(r.kind), file: String(r.rel_path).split('/').slice(1).join('/'), sha256: String(r.sha256), bytes: Number(r.bytes), label: String(r.label), createdAt: String(r.created_at),
      mediaType: /\.mp4$/i.test(String(r.rel_path)) ? 'video/mp4' : /\.jpe?g$/i.test(String(r.rel_path)) ? 'image/jpeg' : null,
    }));
  }
  private productionAbs(s: Scope, relPath: string): string {
    if (!relPath.startsWith('_production/')) throw new AppError('NOT_FOUND', 'not a production artifact');
    const abs = path.join(this.mediaBase(s), ...relPath.split('/'));
    assertContained(this.mediaBase(s), abs, 'artifact file');
    return abs;
  }
  private readProductionFile(s: Scope, artifactId: string): Buffer {
    const ref = this.store.get(this.db, s, artifactId);
    const buf = fs.readFileSync(this.productionAbs(s, ref.relPath));
    if (sha256Hex(buf) !== ref.sha256) throw new AppError('VALIDATION_FAILED', 'artifact hash mismatch (tampered or corrupted)');
    return buf;
  }
  /**
   * Safe media resolution for the HTTP media route (review M1): channel-scoped lookup by artifact id (no path params); only an
   * artifact that an ACCEPTED RENDER receipt of this channel names as its master (kind 'render', .mp4) is servable; realpath
   * containment inside the media root; the file is read ONCE and the SHA-256 is computed over exactly the bytes returned, so a
   * file swapped between check and send can never be served.
   */
  mediaFile(_p: Principal, ws: string, ch: string, artifactId: string): { abs: string; contentType: 'video/mp4'; sha256: string; bytes: number; buf: Buffer } {
    const s = this.sc(ws, ch);
    const ref = this.store.get(this.db, s, Id.parse(artifactId));
    const isMaster = this.db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts WHERE workspace_id = ? AND channel_id = ? AND stage = 'RENDER' AND accepted = 1 AND json_extract(detail_json, '$.masterArtifactId') = ?`, [s.ws, s.ch, ref.id])!.n > 0;
    if (ref.kind !== 'render' || !/\.mp4$/i.test(ref.relPath) || !isMaster) throw new AppError('FORBIDDEN', 'only an accepted render master (video/mp4) can be served');
    const abs = this.productionAbs(s, ref.relPath);
    if (!realInside(this.mediaRoot, abs)) throw new AppError('PATH_ESCAPE', 'media resolves outside the media root');
    const buf = fs.readFileSync(abs);
    const sha256 = sha256Hex(buf);
    if (sha256 !== ref.sha256 || buf.length !== ref.bytes) throw new AppError('VALIDATION_FAILED', 'MEDIA_HASH_MISMATCH: file changed since it was recorded');
    return { abs, contentType: 'video/mp4', sha256, bytes: buf.length, buf };
  }
  async doctor(_p: Principal) {
    if (!this.o.engineFactory) return { ok: false, status: 'NOT_AVAILABLE', detail: 'no production engine configured (engine-lumreels.ts not present or not selected)' };
    const e = await this.engine();
    return { ok: true, status: 'AVAILABLE', engineId: e.id, doctor: await e.doctor() };
  }

  // ---------------- worker side ----------------
  claim(worker: string, leaseMs: number, only?: Scope): Claimed | null {
    return claimNext(this.db, this.clock, { worker, leaseMs, only, kinds: ['production'] });
  }
  heartbeat(c: Claimed, worker: string, leaseMs: number) {
    return heartbeat(this.db, this.clock, c.s, c.id, c.fence, worker, leaseMs);
  }

  /** Input digest of a stage = request digest + redo counter + upstream ACCEPTED output digests (+ stage inputs). */
  inputDigest(s: Scope, requestId: string, stage: ProductionStage, engineId: string | null): string | null {
    const r = this.loadRequest(s, requestId);
    const idx = STAGES.indexOf(stage);
    const upstream: string[] = [];
    for (const st of STAGES.slice(0, idx)) {
      const a = this.accepted(s, requestId, st);
      if (!a) return null;
      upstream.push(a.outputDigest);
    }
    let extra: unknown = null;
    if (stage === 'ASSETS') {
      const used = this.usedReceiptIds(s, r.req);
      extra = this.assetReceipts(s).filter((x) => used.has(x.receiptId)).map((x) => [x.receiptId, x.status, x.fileSha256]);
    }
    if (stage === 'CONTENT_QA') {
      const m = this.master(s, requestId);
      extra = m ? this.humanReview(s, requestId, m.id) : null;
    }
    const engine = ['PREPARE', 'VALIDATE', 'RENDER', 'TECH_QA'].includes(stage) ? engineId : null;
    return digest({ schema: 'wr.stage-input/1', stage, requestDigest: r.digest, redo: r.redo[stage] ?? 0, upstream, extra, engine });
  }

  /** Execute a claimed production stage and commit it with a fenced, atomic promotion. */
  async execute(c: Claimed, worker: string): Promise<JobState | 'STALE'> {
    const s = c.s;
    const requestId = Id.parse(String(c.payload.requestId));
    const stage = ProductionStageSchema.parse(c.payload.stage);
    const key = `${s.ws}/${s.ch}/${c.id}`;
    const ac = new AbortController();
    this.running.set(key, ac);
    const poll = setInterval(() => {
      try {
        if (getJob(this.db, s, c.id).cancelRequested) ac.abort();
      } catch {
        /* busy: next tick */
      }
    }, 250);
    const startedAt = this.clock.nowIso();
    let result: StageResult;
    let inputDigest: string | null = null;
    let engineVersion = 'none';
    let attemptDir = '';
    try {
      const needsEngine = ['PREPARE', 'VALIDATE', 'RENDER', 'TECH_QA'].includes(stage);
      const engine = needsEngine ? await this.engine() : null;
      engineVersion = engine ? engine.id : 'none';
      inputDigest = this.inputDigest(s, requestId, stage, engine?.id ?? null);
      if (!inputDigest) result = { kind: 'JOB', to: 'BLOCKED', reason: 'UPSTREAM_NOT_ACCEPTED: an upstream stage has no accepted receipt (invalidated); restart the request' };
      else {
        const acc = this.accepted(s, requestId, stage);
        if (acc && acc.inputDigest === inputDigest) result = { kind: 'JOB', to: 'SUCCEEDED', reason: `SKIPPED: accepted receipt ${acc.receiptId} has the same input digest (not repeated)` };
        else {
          attemptDir = this.attemptDir(s, requestId, stage, c.fence, c.runId);
          result = await this.runStage(s, requestId, stage, attemptDir, engine, ac.signal, inputDigest, c);
        }
      }
    } catch (e) {
      const code = e instanceof AppError ? e.code : null;
      if (code === 'STALE_FENCE') result = { kind: 'JOB', to: 'RETRYABLE', reason: 'STALE' };
      else if (code === 'PATH_ESCAPE') result = { kind: 'JOB', to: 'BLOCKED', reason: `PATH_ESCAPE: ${(e as AppError).message}`.slice(0, 300), errorClass: 'PATH_ESCAPE' };
      else if (code === 'NOT_IMPLEMENTED') result = { kind: 'JOB', to: 'BLOCKED', reason: (e as AppError).message.slice(0, 300) };
      else result = { kind: 'JOB', to: 'RETRYABLE', reason: (e instanceof AppError ? `${e.code}: ${e.message}` : `STAGE_ERROR: ${String((e as Error)?.message ?? e)}`).slice(0, 300) };
    } finally {
      clearInterval(poll);
      this.running.delete(key);
    }
    if (result.kind === 'ACCEPT') {
      try {
        return this.promote(c, worker, requestId, stage, inputDigest!, attemptDir, result, engineVersion, startedAt);
      } catch (e) {
        // A planted link or an output outside the attempt dir is never adopted: the stage is BLOCKED (not retried blindly).
        if (!(e instanceof AppError) || (e.code !== 'PATH_ESCAPE' && e.code !== 'NOT_FOUND')) throw e;
        result = { kind: 'JOB', to: 'BLOCKED', reason: `PATH_ESCAPE: ${e.message}`.slice(0, 300), errorClass: 'PATH_ESCAPE' };
      }
    }
    try {
      const to = result.to;
      const out = this.db.tx(() => {
        // A render-lock wait is not an attempt: the claim consumed one, give it back BEFORE the attempt-budget check in
        // completeJob (stress finding: refunding afterwards let a lock wait on the last attempt end FAILED_FINAL).
        if (result.kind === 'JOB' && result.refundAttempt) {
          assertOwnership(this.db, this.clock, s, c.id, c.fence, worker);
          this.db.run('UPDATE jobs SET attempts = max(0, attempts - 1) WHERE workspace_id = ? AND channel_id = ? AND id = ? AND fence = ?', [s.ws, s.ch, c.id, c.fence]);
        }
        return completeJob(this.db, this.clock, s, c.id, c.fence, worker, { to, reason: result.reason, errorClass: result.errorClass ?? null, retryDelayMs: result.retryDelayMs });
      });
      if (to === 'BLOCKED' && result.reason.startsWith('HELD:')) this.setRequestState(s, requestId, 'HELD', result.reason.slice(5).trim().split(','));
      return out;
    } catch (e) {
      if (e instanceof AppError && e.code === 'STALE_FENCE') return 'STALE';
      throw e;
    }
  }

  /**
   * Atomic promotion (one IMMEDIATE tx): ownership of (job, fence, worker) is asserted first; a stale worker records a
   * non-accepted STALE_REFUSED receipt and changes nothing else. Otherwise artifacts are registered (content-addressed,
   * in the attempt dir; nothing is moved over an accepted artifact), the previous accepted receipt of this stage is
   * superseded, downstream receipts are invalidated only when the output digest changed, and the job completes.
   */
  private promote(c: Claimed, worker: string, requestId: string, stage: ProductionStage, inputDigest: string, attemptDir: string, res: Extract<StageResult, { kind: 'ACCEPT' }>, engineVersion: string, startedAt: string): JobState | 'STALE' {
    const s = c.s;
    const base = this.mediaBase(s);
    const files = res.files.map((f) => {
      assertContained(base, f.abs, 'stage output');
      if (!realInside(attemptDir, f.abs)) throw new AppError('PATH_ESCAPE', 'stage output outside its attempt dir');
      return { ...f, ...sha256File(f.abs), rel: path.relative(base, f.abs).split(path.sep).join('/') };
    });
    const detailDigest = digest(res.detail);
    const outputDigest = digest({ schema: 'wr.stage-output/1', stage, inputDigest, files: files.map((f) => ({ rel: path.relative(attemptDir, f.abs).split(path.sep).join('/'), sha256: f.sha256, bytes: f.bytes })), detailDigest });
    const rid = newId('psr');
    const receiptRow = (outcome: string, accepted: number, artifactIds: string[], detail: Record<string, unknown>) =>
      this.db.run(
        `INSERT INTO production_stage_receipts(workspace_id, channel_id, id, request_id, stage, job_id, attempt_fence, input_digest, output_digest, artifact_ids_json, engine_version, detail_json, outcome, accepted, started_at, ended_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [s.ws, s.ch, rid, requestId, stage, c.id, c.fence, inputDigest, outputDigest, JSON.stringify(artifactIds), engineVersion, JSON.stringify(detail), outcome, accepted, startedAt, this.clock.nowIso()],
      );
    try {
      return this.db.tx(() => {
        assertOwnership(this.db, this.clock, s, c.id, c.fence, worker);
        if (getJob(this.db, s, c.id).cancelRequested) {
          receiptRow('CANCELLED', 0, [], res.detail);
          return completeJob(this.db, this.clock, s, c.id, c.fence, worker, { to: 'CANCELLED', reason: 'CANCELLED_BY_OWNER' });
        }
        const req = this.loadRequest(s, requestId).req;
        const prodKey = `p-${sha256Hex(`${s.ch}/${requestId}`).slice(0, 20)}`;
        const masterKey = `m-${sha256Hex(req.contentKey).slice(0, 20)}`;
        const ids: string[] = [];
        const detail: Record<string, unknown> = { ...res.detail };
        for (const f of files) {
          const id = newId('art');
          let contentId = prodKey;
          let version = c.fence;
          if (f.master) {
            // CR-A3-06: every successful render of the content is a NEW master revision (masterAssetKey@rN); never blocked.
            contentId = masterKey;
            version = Number(this.db.get<{ v: number | null }>(`SELECT max(version) AS v FROM artifacts WHERE workspace_id = ? AND channel_id = ? AND content_id = ? AND kind = 'render'`, [s.ws, s.ch, masterKey])?.v ?? 0) + 1;
            detail.masterArtifactId = id;
            detail.masterRevision = `${masterKey}@r${version}`;
          }
          const label = engineVersion === 'fake' || engineVersion === 'none' ? 'FIXTURE' : 'REAL';
          this.db.run('INSERT INTO artifacts(workspace_id, channel_id, id, content_id, version, kind, rel_path, sha256, bytes, label, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
            s.ws, s.ch, id, contentId, version, f.artifactKind, f.rel, f.sha256, f.bytes, f.master || stage === 'RENDER' ? label : 'FIXTURE', this.clock.nowIso(),
          ]);
          ids.push(id);
        }
        const prev = this.accepted(s, requestId, stage);
        const now = this.clock.nowIso();
        if (prev) this.db.run(`UPDATE production_stage_receipts SET accepted = 0, invalidated_at = ?, invalidated_reason = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND accepted = 1`, [now, `SUPERSEDED_BY:${rid}`, s.ws, s.ch, prev.receiptId]);
        if (!prev || prev.outputDigest !== outputDigest) {
          const down = STAGES.slice(STAGES.indexOf(stage) + 1);
          for (const st of down) this.db.run(`UPDATE production_stage_receipts SET accepted = 0, invalidated_at = ?, invalidated_reason = ? WHERE workspace_id = ? AND channel_id = ? AND request_id = ? AND stage = ? AND accepted = 1`, [now, `UPSTREAM_CHANGED:${stage}`, s.ws, s.ch, requestId, st]);
        }
        receiptRow('ACCEPTED', 1, ids, detail);
        return completeJob(this.db, this.clock, s, c.id, c.fence, worker, { to: 'SUCCEEDED', reason: `accepted ${rid}`, detail: `receipt ${rid}` });
      });
    } catch (e) {
      if (e instanceof AppError && e.code === 'STALE_FENCE') {
        try {
          receiptRow('STALE_REFUSED', 0, [], { ...res.detail, refused: 'stale fence: a newer attempt owns this job; nothing promoted' });
        } catch {
          /* evidence row is best effort */
        }
        return 'STALE';
      }
      throw e;
    }
  }

  private writeJson(dir: string, name: string, v: unknown): string {
    const abs = path.join(dir, name);
    fs.writeFileSync(abs, JSON.stringify(v, null, 2));
    return abs;
  }
  private acceptedFileOf(s: Scope, requestId: string, stage: ProductionStage, suffix: string): string | null {
    const a = this.accepted(s, requestId, stage);
    if (!a) return null;
    for (const id of a.artifactIds) {
      const ref = this.store.get(this.db, s, id);
      if (ref.relPath.endsWith(suffix)) return this.productionAbs(s, ref.relPath);
    }
    return null;
  }

  private async runStage(s: Scope, requestId: string, stage: ProductionStage, dir: string, engine: EngineAdapter | null, signal: AbortSignal, inputDigest: string, c: Claimed): Promise<StageResult> {
    const r = this.loadRequest(s, requestId);
    const req = r.req;
    const base = this.mediaBase(s);
    const held = (): StageResult | null => {
      const g = this.gateProblems(s, req);
      return g.length ? { kind: 'JOB', to: 'BLOCKED', reason: `HELD: ${g.join(',')}`.slice(0, 300), errorClass: 'GATE_BLOCKED' } : null;
    };
    switch (stage) {
      case 'PREPARE': {
        const h = held();
        if (h) return h;
        const d = await engine!.doctor();
        if (!d.ok) return { kind: 'JOB', to: 'BLOCKED', reason: `ENGINE_DOCTOR_FAILED: ${d.checks.filter((x) => !x.ok).map((x) => x.name).join(', ')}`.slice(0, 300) };
        if (d.pin && (d.pin.name !== req.enginePin.name || (req.enginePin.head !== 'any' && d.pin.head !== req.enginePin.head))) return { kind: 'JOB', to: 'BLOCKED', reason: `ENGINE_PIN_MISMATCH: request ${req.enginePin.name}@${req.enginePin.head.slice(0, 12)} != engine ${d.pin.name}@${d.pin.head.slice(0, 12)}` };
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'prepare.json', { requestDigest: r.digest, mode: req.mode, enginePin: d.pin, checks: d.checks, inputDigest }), artifactKind: 'metadata' }], detail: { enginePin: d.pin } };
      }
      case 'SCRIPT': {
        let bundle: CreativeBundle;
        let source: string;
        if (req.creative) {
          bundle = req.creative.bundle;
          source = req.creative.source;
        } else {
          const out = await this.agentScript(s, req, signal);
          if (out.status === 'WAITING_AGENT') return { kind: 'JOB', to: 'WAITING_AGENT', reason: `WAITING_AGENT: ${out.reason}`.slice(0, 300) };
          if (!out.bundle) return { kind: 'JOB', to: 'BLOCKED', reason: `AGENT_${out.status}`.slice(0, 300) };
          bundle = out.bundle;
          source = `AGENT_FIXTURE:${out.provider}`;
        }
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'bundle.json', bundle), artifactKind: 'script' }], detail: { source, totalSec: bundleTotalSec(bundle), beats: bundle.beats.length, claimsDemonstration: bundle.claimsDemonstration } };
      }
      case 'STORYBOARD': {
        const bundle = this.bundleOf(s, req);
        if (!bundle) return { kind: 'JOB', to: 'BLOCKED', reason: 'NO_ACCEPTED_BUNDLE' };
        const sb = this.writeJson(dir, 'storyboard.json', storyboard(bundle));
        const scene = req.creative?.scene?.length ? req.creative.scene : placeholderScene(bundle);
        const sceneDir = ensureDirContained(this.mediaRoot, path.join(dir, 'scene'));
        const files = [{ abs: sb, artifactKind: 'script' as const }];
        for (const f of scene) {
          const abs = path.join(sceneDir, ...f.path.split('/'));
          ensureDirContained(this.mediaRoot, path.dirname(abs));
          fs.writeFileSync(abs, f.content, { flag: 'wx' });
          files.push({ abs, artifactKind: 'script' });
        }
        return { kind: 'ACCEPT', files, detail: { sceneSource: req.creative?.scene?.length ? req.creative.source : 'PLACEHOLDER', sceneFiles: scene.length } };
      }
      case 'ASSETS': {
        const bundle = this.bundleOf(s, req);
        const all = new Map(this.assetReceipts(s).map((x) => [x.receiptId, x]));
        const used = [...this.usedReceiptIds(s, req)];
        const missing = used.filter((x) => !all.has(x));
        if (missing.length) return { kind: 'JOB', to: 'BLOCKED', reason: `RECEIPT_MISSING: ${missing.slice(0, 5).join(',')}` };
        const manifest = { assets: (bundle?.assets ?? []).map((a) => ({ assetId: a.id, kind: a.kind, receiptId: a.receiptId, status: a.receiptId ? all.get(a.receiptId)!.status : 'NO_RECEIPT' })), receipts: used.map((id) => ({ receiptId: id, kind: all.get(id)!.kind, status: all.get(id)!.status, verifiedBy: all.get(id)!.verifiedBy })) };
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'assets.json', manifest), artifactKind: 'metadata' }], detail: { receipts: used.length, notCleared: manifest.receipts.filter((x) => x.status !== 'CLEARED').map((x) => x.receiptId) } };
      }
      case 'VALIDATE': {
        const sceneSrc = path.join(path.dirname(this.acceptedFileOf(s, requestId, 'STORYBOARD', 'storyboard.json') ?? ''), 'scene');
        if (!fs.existsSync(sceneSrc)) return { kind: 'JOB', to: 'BLOCKED', reason: 'NO_ACCEPTED_SCENE' };
        const sceneDir = path.join(dir, 'scene');
        copyTreeContained(this.mediaRoot, sceneSrc, sceneDir);
        const v = await engine!.validate(sceneDir);
        const report = this.writeJson(dir, 'validate.json', v);
        if (!v.ok) return { kind: 'JOB', to: 'BLOCKED', reason: `SCENE_VALIDATION_FAILED: ${v.findings.filter((f) => f.severity === 'error' && !f.waived).map((f) => f.code).slice(0, 6).join(',')}`.slice(0, 300), errorClass: 'VALIDATION_FAILED' };
        return { kind: 'ACCEPT', files: [{ abs: report, artifactKind: 'qa' }], detail: { ok: true, findings: v.findings.length, waived: v.findings.filter((f) => f.waived).map((f) => f.code) } };
      }
      case 'RENDER': {
        const h = held();
        if (h) return h;
        const quota = req.budget.maxDiskMB * 1024 * 1024;
        const used = dirBytes(this.requestDir(s, requestId));
        if (used > quota) return { kind: 'JOB', to: 'BLOCKED', reason: `DISK_QUOTA_EXCEEDED: ${used} bytes > ${req.budget.maxDiskMB} MB` };
        const holder = `${s.ws}/${s.ch}/${c.id}#${c.fence}`;
        if (!this.acquireRenderLock(holder, req.budget.maxRenderMin * 60_000 + 120_000, { ws: s.ws, ch: s.ch, jobId: c.id, fence: c.fence })) return { kind: 'JOB', to: 'RETRYABLE', reason: 'RENDER_LOCK_BUSY: another heavy render holds the host lock', retryDelayMs: 2_000, refundAttempt: true };
        try {
          const vDir = this.acceptedFileOf(s, requestId, 'VALIDATE', 'validate.json');
          const sceneSrc = vDir ? path.join(path.dirname(vDir), 'scene') : '';
          if (!sceneSrc || !fs.existsSync(sceneSrc)) return { kind: 'JOB', to: 'BLOCKED', reason: 'NO_VALIDATED_SCENE' };
          const sceneDir = path.join(dir, 'scene');
          copyTreeContained(this.mediaRoot, sceneSrc, sceneDir);
          const outDir = ensureDirContained(this.mediaRoot, path.join(dir, 'out'));
          const outFile = path.join(outDir, 'master.mp4');
          const rr = await engine!.render(sceneDir, outFile, { quality: req.quality, timeoutMs: req.budget.maxRenderMin * 60_000, signal });
          if (rr.cancelled || signal.aborted) return { kind: 'JOB', to: 'CANCELLED', reason: 'CANCELLED_BY_OWNER (engine process tree killed)' };
          if (rr.timedOut) return { kind: 'JOB', to: 'BLOCKED', reason: `RENDER_TIMEOUT after ${req.budget.maxRenderMin} min` };
          if (!rr.ok || !rr.outFile) return { kind: 'JOB', to: 'RETRYABLE', reason: `RENDER_FAILED exit=${rr.exitCode}` };
          if (path.resolve(rr.outFile) !== path.resolve(outFile)) return { kind: 'JOB', to: 'BLOCKED', reason: 'PATH_ESCAPE: engine reported an output outside the attempt dir', errorClass: 'PATH_ESCAPE' };
          assertContained(base, outFile, 'render output');
          assertTreeClean(this.mediaRoot, outDir);
          const h2 = sha256File(outFile);
          if (rr.sha256 && h2.sha256 !== rr.sha256) return { kind: 'JOB', to: 'BLOCKED', reason: 'OUTPUT_HASH_MISMATCH' };
          const vp = voiceProvenanceProblem(req.enginePin.name !== 'fake', this.bundleOf(s, req)?.voice.lines.length ?? 0, rr.voiceEngine);
          if (vp) return { kind: 'JOB', to: 'BLOCKED', reason: vp };
          if (dirBytes(this.requestDir(s, requestId)) > quota) return { kind: 'JOB', to: 'BLOCKED', reason: `DISK_QUOTA_EXCEEDED after render (${req.budget.maxDiskMB} MB)` };
          const rec = { ...rr, outFile: 'out/master.mp4' };
          return { kind: 'ACCEPT', files: [{ abs: outFile, artifactKind: 'render', master: true }, { abs: this.writeJson(dir, 'render.json', rec), artifactKind: 'metadata' }], detail: { sha256: h2.sha256, bytes: h2.bytes, wallMs: rr.wallMs, voiceEngine: rr.voiceEngine, quality: req.quality } };
        } finally {
          this.releaseRenderLock(holder);
        }
      }
      case 'TECH_QA': {
        const master = this.master(s, requestId);
        const bundle = this.bundleOf(s, req);
        if (!master || !bundle) return { kind: 'JOB', to: 'BLOCKED', reason: 'NO_ACCEPTED_MASTER' };
        const abs = this.mediaFile(principalSystem, s.ws, s.ch, master.id).abs;
        const probe = await engine!.inspect(abs);
        const q = techQa(probe, bundleTotalSec(bundle));
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'techqa.json', { master: { artifactId: master.id, sha256: master.sha256 }, ...q, probe }), artifactKind: 'qa' }], detail: { verdict: q.verdict, findings: q.findings.map((f) => `${f.severity}:${f.code}`), masterArtifactId: master.id } };
      }
      case 'CONTENT_QA': {
        const master = this.master(s, requestId);
        if (!master) return { kind: 'JOB', to: 'BLOCKED', reason: 'NO_ACCEPTED_MASTER' };
        const hr = this.humanReview(s, requestId, master.id);
        const verdict = hr ? hr.verdict : 'HUMAN_PLAYBACK_REQUIRED';
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'contentqa.json', { verdict, master: master.id, humanReview: hr, note: 'Automated checks cannot pass content QA; a human playback review receipt is required.' }), artifactKind: 'qa' }], detail: { verdict } };
      }
      case 'REVIEW_READY': {
        const tq = this.accepted(s, requestId, 'TECH_QA');
        const critical = ((tq?.detail.findings as string[] | undefined) ?? []).filter((f) => f.startsWith('critical:'));
        if (!tq || tq.detail.verdict !== 'PASS' || critical.length) return { kind: 'JOB', to: 'BLOCKED', reason: `NOT_REVIEW_READY: TECH_QA ${String(tq?.detail.verdict ?? 'missing')} ${((tq?.detail.findings as string[] | undefined) ?? []).slice(0, 5).join(',')}`.slice(0, 300) };
        const rel = this.release(s, req);
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'review.json', { reviewReady: true, notPublishApproval: true, release: rel }), artifactKind: 'release' }], detail: { reviewReady: true, release: rel.state } };
      }
    }
  }

  // ---------------- global heavy-render lock (DB lease row in settings; cross-process) ----------------
  /**
   * The lock is held by one stage job attempt. It is free when it expired OR when its holder attempt is no longer the live
   * RUNNING attempt of that job (worker crashed and its lease expired / was recovered, or the job was cancelled): a killed
   * worker must not block every render until the TTL.
   */
  private acquireRenderLock(holder: string, ttlMs: number, job?: { ws: string; ch: string; jobId: string; fence: number }): boolean {
    return this.db.tx(() => {
      const row = this.db.get<{ v: string }>('SELECT value_json AS v FROM settings WHERE key = ? ORDER BY workspace_id LIMIT 1', [LOCK_KEY]);
      const cur = row ? (JSON.parse(row.v) as { holder: string; expiresAt: string; job?: { ws: string; ch: string; jobId: string; fence: number } } | null) : null;
      if (cur && cur.holder !== holder && cur.expiresAt > this.clock.nowIso()) {
        const hj = cur.job ? this.db.get<{ state: string; fence: number; exp: string | null }>('SELECT state, fence, lease_expires_at AS exp FROM jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [cur.job.ws, cur.job.ch, cur.job.jobId]) : undefined;
        const holderLive = !cur.job || (!!hj && hj.state === 'RUNNING' && hj.fence === cur.job.fence && (!hj.exp || hj.exp > this.clock.nowIso()));
        if (holderLive) return false;
      }
      const wsId = this.db.get<{ id: string }>('SELECT id FROM workspaces ORDER BY id LIMIT 1')!.id;
      const v = JSON.stringify({ holder, expiresAt: new Date(this.clock.nowMs() + ttlMs).toISOString(), ...(job ? { job } : {}) });
      this.db.run('INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES (?,?,?,?) ON CONFLICT(workspace_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at', [wsId, LOCK_KEY, v, this.clock.nowIso()]);
      return true;
    });
  }
  private releaseRenderLock(holder: string) {
    this.db.tx(() => {
      const row = this.db.get<{ v: string; ws: string }>('SELECT value_json AS v, workspace_id AS ws FROM settings WHERE key = ? ORDER BY workspace_id LIMIT 1', [LOCK_KEY]);
      const cur = row ? (JSON.parse(row.v) as { holder: string } | null) : null;
      if (cur?.holder === holder) this.db.run(`UPDATE settings SET value_json = 'null', updated_at = ? WHERE workspace_id = ? AND key = ?`, [this.clock.nowIso(), row!.ws, LOCK_KEY]);
    });
  }
  renderLock(): { holder: string; expiresAt: string } | null {
    const row = this.db.get<{ v: string }>('SELECT value_json AS v FROM settings WHERE key = ? ORDER BY workspace_id LIMIT 1', [LOCK_KEY]);
    return row ? (JSON.parse(row.v) as { holder: string; expiresAt: string } | null) : null;
  }

  // ---------------- creative agents: per-input-digest ledger shared across providers (A3 semantics, CR-A3-02) ----------------
  /**
   * 1 call + 1 repair per input digest ACROSS providers; a cached OK is reused (a completed SCRIPT is never redone); a
   * policy refusal is sticky; only QUOTA/TRANSIENT fail over (once per provider per digest); LIVE adapters are refused
   * before any call; no available provider => WAITING_AGENT.
   */
  async agentScript(s: Scope, req: ProductionRequest, signal?: AbortSignal): Promise<{ status: string; bundle: CreativeBundle | null; provider: string | null; reason: string; calls: number }> {
    const input = canonicalJson({ promptVersion: PRODUCTION_AGENT_PROMPT_VERSION, task: 'Write a wr.creative-bundle/1 JSON for a 30-60 s 9:16 short. Output JSON only. Claims need sources; do not invent data.', contentKey: req.contentKey, claimIds: req.claimIds, language: req.language, brandStyle: req.brandStyle, format: req.format });
    if (input.length > 24_000) return { status: 'INPUT_OVER_CAP', bundle: null, provider: null, reason: 'input over cap', calls: 0 };
    const inputDigest = sha256Hex(input);
    const agents = this.o.agents ?? [];
    const keyOf = (id: string) => sha256Hex(canonicalJson({ ws: s.ws, ch: s.ch, inputDigest, provider: id, prompt: PRODUCTION_AGENT_PROMPT_VERSION, schema: 'wr.creative-bundle/1' }));
    const keys = new Map(agents.map((a) => [keyOf(a.id), a.id]));
    const ledger = this.db.all<R>('SELECT id, cache_key, outcome, output_json FROM planner_strategy_calls WHERE workspace_id = ? AND channel_id = ? AND input_digest = ? ORDER BY created_at, id', [s.ws, s.ch, inputDigest]).filter((x) => keys.has(String(x.cache_key)));
    const ok = ledger.find((x) => x.outcome === 'OK' && x.output_json);
    if (ok) return { status: 'CACHE_HIT', bundle: CreativeBundleSchema.parse(JSON.parse(String(ok.output_json))), provider: keys.get(String(ok.cache_key)) ?? null, reason: 'cached', calls: 0 };
    if (ledger.some((x) => x.outcome === 'POLICY_REFUSAL')) return { status: 'POLICY_REFUSAL_STICKY', bundle: null, provider: null, reason: 'sticky refusal', calls: 0 };
    const budget = AGENT_BUDGET.maxCallsPerDigest + AGENT_BUDGET.maxRepairs;
    let used = ledger.filter((x) => x.outcome === 'OK' || x.outcome === 'INVALID_OUTPUT').length;
    const failedOver = new Set(ledger.filter((x) => x.outcome === 'QUOTA' || x.outcome === 'TRANSIENT').map((x) => keys.get(String(x.cache_key))));
    let calls = 0;
    const record = (a: CreativeAgent, outcome: string, attempt: number, inChars: number, outChars: number, output: unknown, ms: number) =>
      this.db.run(
        `INSERT INTO planner_strategy_calls(workspace_id, channel_id, id, cache_key, input_digest, provider, mode, attempt, outcome, input_chars, output_chars, tokens_in, tokens_out, tokens_basis, duration_ms, output_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,NULL,'UNKNOWN',?,?,?)`,
        [s.ws, s.ch, newId('pac'), a.label === 'LIVE' ? 'n/a' : keyOf(a.id), inputDigest, a.id, a.label, attempt, outcome, inChars, outChars, ms, output === null ? null : JSON.stringify(output), this.clock.nowIso()],
      );
    for (const a of agents) {
      if (a.label !== 'FIXTURE') {
        record(a, 'BLOCKED', 1, input.length, 0, null, 0);
        continue; // LIVE creative agents are disabled in A4 (no verified billing/consent)
      }
      if (failedOver.has(a.id)) continue;
      if (!(await a.health()).available) continue;
      let attempt = ledger.filter((x) => x.cache_key === keyOf(a.id)).length;
      while (used < budget) {
        attempt++;
        const t0 = Date.now();
        const out = await a.invoke(input, { maxOutputChars: 24_000, signal });
        calls++;
        if (out.outcome === 'POLICY_REFUSAL') {
          record(a, 'POLICY_REFUSAL', attempt, input.length, 0, null, Date.now() - t0);
          return { status: 'POLICY_REFUSAL', bundle: null, provider: a.id, reason: 'refused', calls };
        }
        if (out.outcome === 'QUOTA' || out.outcome === 'TRANSIENT') {
          record(a, out.outcome, attempt, input.length, 0, null, Date.now() - t0);
          break;
        }
        used++;
        let bundle: CreativeBundle | null = null;
        if (out.text.length <= 24_000) {
          try {
            bundle = CreativeBundleSchema.parse(JSON.parse(out.text));
          } catch {
            bundle = null;
          }
        }
        if (!bundle) {
          record(a, 'INVALID_OUTPUT', attempt, input.length, out.text.length, null, Date.now() - t0);
          continue; // one repair at most (per digest, across providers)
        }
        record(a, 'OK', attempt, input.length, out.text.length, bundle, Date.now() - t0);
        return { status: 'OK', bundle, provider: a.id, reason: 'ok', calls };
      }
      if (used >= budget) return { status: 'NO_VALID_OUTPUT', bundle: null, provider: a.id, reason: 'call+repair budget for this input digest is spent', calls };
    }
    return { status: 'WAITING_AGENT', bundle: null, provider: null, reason: agents.length ? 'no available FIXTURE agent (all unavailable, quota or transient); LIVE agents are disabled' : 'no creative agent configured; LIVE agents are disabled in A4 (supply a DEV_AGENT_AUTHORED bundle)', calls };
  }

  isOwnerPrincipal(p: Principal) {
    return isOwner(p);
  }
}

const principalSystem: Principal = Object.freeze({ kind: 'system' as const, id: 'production-worker' });
