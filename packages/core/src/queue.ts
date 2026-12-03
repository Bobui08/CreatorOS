import { AppError, isLegalJobTransition, JobKind, type Job, type JobState, type JobKind as JobKindT } from '@wr/contracts';
import { scope, type Db, type Scope } from '@wr/storage';
import type { Clock } from './clock.ts';
import { isoFromMs } from './clock.ts';
import { getHostState } from './host.ts';

type R = Record<string, string | number | null>;

export interface RunInput {
  id: string;
  planId: string;
  planVersion: number;
  authorizationId: string | null;
  slotId: string;
  scenario: Record<string, unknown>;
  includePublish: boolean;
  createdBy: string;
}
export function createRun(db: Db, clock: Clock, s: Scope, r: RunInput): void {
  db.run(
    `INSERT INTO runs(workspace_id, channel_id, id, plan_id, plan_version, authorization_id, slot_id, mode, scenario_json, include_publish, created_by, created_at)
     VALUES (?,?,?,?,?,?,?, 'SIMULATION', ?,?,?,?)`,
    [s.ws, s.ch, r.id, r.planId, r.planVersion, r.authorizationId, r.slotId, JSON.stringify(r.scenario), r.includePublish ? 1 : 0, r.createdBy, clock.nowIso()],
  );
}
export function getRun(db: Db, s: Scope, id: string) {
  const r = db.get<R>('SELECT * FROM runs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id]);
  if (!r) throw new AppError('NOT_FOUND', 'run not found in this channel');
  return {
    id: String(r.id),
    planId: String(r.plan_id),
    planVersion: Number(r.plan_version),
    authorizationId: (r.authorization_id as string) ?? null,
    slotId: String(r.slot_id),
    scenario: JSON.parse(String(r.scenario_json)) as Record<string, unknown>,
    includePublish: r.include_publish === 1,
    createdBy: String(r.created_by),
    createdAt: String(r.created_at),
  };
}

export interface EnqueueInput {
  id: string;
  runId: string;
  kind: JobKindT;
  destination?: 'youtube' | 'facebook' | 'tiktok' | null;
  payload?: Record<string, unknown>;
  dependsOn?: string[];
  maxAttempts?: number;
  sideEffect?: boolean;
  notBeforeMs?: number;
}
export function enqueueJob(db: Db, clock: Clock, s: Scope, j: EnqueueInput): void {
  JobKind.parse(j.kind);
  const now = clock.nowIso();
  db.tx(() => {
    db.run(
      `INSERT INTO jobs(workspace_id, channel_id, id, run_id, kind, destination, payload_json, state, attempts, max_attempts, fence, next_run_at, side_effect, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?, 'QUEUED', 0, ?, 0, ?, ?, ?, ?)`,
      [s.ws, s.ch, j.id, j.runId, j.kind, j.destination ?? null, JSON.stringify(j.payload ?? {}), j.maxAttempts ?? 5, j.notBeforeMs ? isoFromMs(j.notBeforeMs) : now, j.sideEffect ? 1 : 0, now, now],
    );
    for (const d of j.dependsOn ?? []) db.run('INSERT INTO job_deps(workspace_id, channel_id, job_id, dep_id) VALUES (?,?,?,?)', [s.ws, s.ch, j.id, d]);
  });
}

function rowToJob(db: Db, r: R): Job {
  const deps = db.all<{ dep_id: string }>('SELECT dep_id FROM job_deps WHERE workspace_id = ? AND channel_id = ? AND job_id = ? ORDER BY dep_id', [r.workspace_id, r.channel_id, r.id]);
  return {
    workspaceId: String(r.workspace_id),
    channelId: String(r.channel_id),
    id: String(r.id),
    runId: String(r.run_id),
    kind: r.kind as Job['kind'],
    destination: (r.destination as Job['destination']) ?? null,
    state: r.state as JobState,
    reason: (r.reason as string) ?? null,
    attempts: Number(r.attempts),
    maxAttempts: Number(r.max_attempts),
    fence: Number(r.fence),
    leaseOwner: (r.lease_owner as string) ?? null,
    leaseExpiresAt: (r.lease_expires_at as string) ?? null,
    nextRunAt: String(r.next_run_at),
    dependsOn: deps.map((d) => d.dep_id),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}
export function getJob(db: Db, s: Scope, id: string): Job & { payload: Record<string, unknown>; errorClass: string | null; sideEffect: boolean; cancelRequested: boolean } {
  const r = db.get<R>('SELECT * FROM jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id]);
  if (!r) throw new AppError('NOT_FOUND', 'job not found in this channel');
  return { ...rowToJob(db, r), payload: JSON.parse(String(r.payload_json)), errorClass: (r.error_class as string) ?? null, sideEffect: r.side_effect === 1, cancelRequested: r.cancel_requested === 1 };
}
export function listJobs(db: Db, s: Scope, f: { state?: string; runId?: string } = {}): Job[] {
  return db
    .all<R>(
      `SELECT * FROM jobs WHERE workspace_id = :ws AND channel_id = :ch AND (:st IS NULL OR state = :st) AND (:run IS NULL OR run_id = :run) ORDER BY created_at, id`,
      { ws: s.ws, ch: s.ch, st: f.state ?? null, run: f.runId ?? null },
    )
    .map((r) => rowToJob(db, r));
}
export function listAttempts(db: Db, s: Scope, jobId: string) {
  return db.all<R>('SELECT fence, worker, started_at, ended_at, outcome, detail FROM attempts WHERE workspace_id = ? AND channel_id = ? AND job_id = ? ORDER BY fence', [s.ws, s.ch, jobId]);
}

export interface Claimed {
  s: Scope;
  id: string;
  runId: string;
  kind: JobKindT;
  destination: Job['destination'];
  fence: number;
  attempts: number;
  maxAttempts: number;
  payload: Record<string, unknown>;
  sideEffect: boolean;
}

export interface ClaimOpts {
  worker: string;
  leaseMs: number;
  /** Optional: restrict to one scope (tests / per-channel workers). Never widens scope. */
  only?: Scope;
  kinds?: JobKindT[];
}

export function backoffMs(attempt: number, rand: () => number = Math.random): number {
  const base = Math.min(300_000, 2000 * 2 ** Math.max(0, attempt - 1));
  return Math.round(base * (0.8 + 0.4 * rand()));
}

/** Expired leases: poison -> FAILED_FINAL; side-effect stages -> RECONCILE_REQUIRED (never blind replay); else RETRYABLE. */
export function recoverExpired(db: Db, clock: Clock): number {
  const now = clock.nowIso();
  const expired = db.all<R>(`SELECT workspace_id, channel_id, id, attempts, max_attempts, side_effect, fence, cancel_requested FROM jobs WHERE state = 'RUNNING' AND lease_expires_at < ?`, [now]);
  for (const j of expired) {
    // R-05: a side-effect job may have made the remote call before the worker died, whatever its attempt count, so it is
    // always held for reconcile (never FAILED_FINAL here); reconcile decides, and the attempt budget applies to the retry.
    // A4 stress finding: a cancel requested while RUNNING whose worker then died must end CANCELLED; RETRYABLE with
    // cancel_requested = 1 is never claimable and would never become terminal (lost job). Side effects still reconcile.
    const to: JobState = j.side_effect === 1 ? 'RECONCILE_REQUIRED' : j.cancel_requested === 1 ? 'CANCELLED' : Number(j.attempts) >= Number(j.max_attempts) ? 'FAILED_FINAL' : 'RETRYABLE';
    const reason = to === 'FAILED_FINAL' ? 'LEASE_EXPIRED_ATTEMPTS_EXHAUSTED' : to === 'RECONCILE_REQUIRED' ? 'WORKER_LOST_DURING_POSSIBLE_SIDE_EFFECT' : to === 'CANCELLED' ? 'CANCELLED_BY_OWNER (worker lost)' : 'LEASE_EXPIRED';
    db.run(`UPDATE jobs SET state = ?, reason = ?, lease_owner = NULL, lease_expires_at = NULL, next_run_at = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND state = 'RUNNING' AND fence = ?`, [
      to, reason, isoFromMs(clock.nowMs() + (to === 'RETRYABLE' ? backoffMs(Number(j.attempts)) : 0)), now, j.workspace_id, j.channel_id, j.id, j.fence,
    ]);
    db.run(`UPDATE attempts SET ended_at = ?, outcome = 'LEASE_EXPIRED' WHERE workspace_id = ? AND channel_id = ? AND job_id = ? AND fence = ? AND ended_at IS NULL`, [now, j.workspace_id, j.channel_id, j.id, j.fence]);
  }
  return expired.length;
}

/**
 * Transactional claim (BEGIN IMMEDIATE): exactly one worker wins a job; fence increments on every claim.
 * Honors emergency stop, global/channel pause, dependencies, durable attempt budget and host activation.
 */
export function claimNext(db: Db, clock: Clock, o: ClaimOpts): Claimed | null {
  return db.tx(() => {
    const host = getHostState(db);
    if (host.emergencyStop || host.globalPause) return null;
    recoverExpired(db, clock);
    const now = clock.nowIso();
    for (let guard = 0; guard < 50; guard++) {
      const r = db.get<R>(
        `SELECT j.* FROM jobs j JOIN channels c ON c.workspace_id = j.workspace_id AND c.id = j.channel_id
         WHERE j.state IN ('QUEUED','RETRYABLE') AND j.next_run_at <= :now AND j.cancel_requested = 0 AND c.paused = 0 AND c.status = 'ACTIVE'
           AND (:ows IS NULL OR (j.workspace_id = :ows AND j.channel_id = :och))
           AND (j.side_effect = 0 OR :active = 1)
           AND (:kinds IS NULL OR instr(:kinds, ',' || j.kind || ',') > 0)
           AND NOT EXISTS (SELECT 1 FROM job_deps d JOIN jobs dj ON dj.workspace_id = d.workspace_id AND dj.channel_id = d.channel_id AND dj.id = d.dep_id
                           WHERE d.workspace_id = j.workspace_id AND d.channel_id = j.channel_id AND d.job_id = j.id AND dj.state <> 'SUCCEEDED')
         ORDER BY j.next_run_at, j.created_at, j.id LIMIT 1`,
        { now, ows: o.only?.ws ?? null, och: o.only?.ch ?? null, active: host.activationState === 'ACTIVE' ? 1 : 0, kinds: o.kinds ? `,${o.kinds.join(',')},` : null },
      );
      if (!r) return null;
      if (Number(r.attempts) >= Number(r.max_attempts)) {
        // Poison job (F-03): durable budget exhausted -> FAILED_FINAL, never claimed again.
        db.run(`UPDATE jobs SET state = 'FAILED_FINAL', reason = 'ATTEMPT_BUDGET_EXHAUSTED', updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?`, [now, r.workspace_id, r.channel_id, r.id]);
        continue;
      }
      const fence = Number(r.fence) + 1;
      const upd = db.run(
        `UPDATE jobs SET state = 'RUNNING', attempts = attempts + 1, fence = ?, lease_owner = ?, lease_expires_at = ?, reason = NULL, updated_at = ?
         WHERE workspace_id = ? AND channel_id = ? AND id = ? AND state IN ('QUEUED','RETRYABLE') AND fence = ?`,
        [fence, o.worker, isoFromMs(clock.nowMs() + o.leaseMs), now, r.workspace_id, r.channel_id, r.id, r.fence],
      );
      if (upd.changes !== 1) continue;
      db.run('INSERT INTO attempts(workspace_id, channel_id, job_id, fence, worker, started_at) VALUES (?,?,?,?,?,?)', [r.workspace_id, r.channel_id, r.id, fence, o.worker, now]);
      return {
        s: scope(String(r.workspace_id), String(r.channel_id)),
        id: String(r.id),
        runId: String(r.run_id),
        kind: r.kind as JobKindT,
        destination: (r.destination as Job['destination']) ?? null,
        fence,
        attempts: Number(r.attempts) + 1,
        maxAttempts: Number(r.max_attempts),
        payload: JSON.parse(String(r.payload_json)),
        sideEffect: r.side_effect === 1,
      };
    }
    return null;
  });
}

/** Extend the lease only if this worker still owns the current fence. False = lost ownership (stop work). */
export function heartbeat(db: Db, clock: Clock, s: Scope, id: string, fence: number, worker: string, leaseMs: number): boolean {
  const r = db.run(`UPDATE jobs SET lease_expires_at = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND state = 'RUNNING' AND fence = ? AND lease_owner = ? AND lease_expires_at >= ?`, [
    isoFromMs(clock.nowMs() + leaseMs), clock.nowIso(), s.ws, s.ch, id, fence, worker, clock.nowIso(),
  ]);
  return r.changes === 1;
}

/** Throws STALE_FENCE unless (job, fence, worker) is the current live owner. Use inside the same tx as the write it guards. */
export function assertOwnership(db: Db, clock: Clock, s: Scope, id: string, fence: number, worker: string): void {
  const r = db.get<R>('SELECT state, fence, lease_owner, lease_expires_at FROM jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id]);
  if (!r || r.state !== 'RUNNING' || Number(r.fence) !== fence || r.lease_owner !== worker || String(r.lease_expires_at) < clock.nowIso()) {
    throw new AppError('STALE_FENCE', 'job ownership lost (stale fence or expired lease)', { state: r ? String(r.state) : null });
  }
}

export interface CompleteInput {
  to: JobState;
  reason?: string | null;
  errorClass?: string | null;
  retryDelayMs?: number;
  detail?: string;
}
/** Fenced completion. A stale worker cannot overwrite the state written by a newer attempt. */
export function completeJob(db: Db, clock: Clock, s: Scope, id: string, fence: number, worker: string, c: CompleteInput, extra?: () => void): JobState {
  return db.tx(() => {
    assertOwnership(db, clock, s, id, fence, worker);
    const row = db.get<R>('SELECT attempts, max_attempts, cancel_requested FROM jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id])!;
    let to = c.to;
    let reason = c.reason ?? null;
    // R-07: cancel never overrides RECONCILE_REQUIRED: the destination may hold a remote object and must be reconciled.
    if (row.cancel_requested === 1 && to !== 'SUCCEEDED' && to !== 'RECONCILE_REQUIRED') {
      to = 'CANCELLED';
      reason = 'CANCELLED_BY_OWNER';
    }
    if (to === 'RETRYABLE' && Number(row.attempts) >= Number(row.max_attempts)) {
      to = 'FAILED_FINAL';
      reason = `ATTEMPT_BUDGET_EXHAUSTED (${reason ?? 'retryable'})`;
    }
    if (!isLegalJobTransition('RUNNING', to)) throw new AppError('ILLEGAL_TRANSITION', `RUNNING -> ${to}`);
    const now = clock.nowIso();
    const next = to === 'RETRYABLE' ? isoFromMs(clock.nowMs() + (c.retryDelayMs ?? backoffMs(Number(row.attempts)))) : now;
    db.run(
      `UPDATE jobs SET state = ?, reason = ?, error_class = ?, lease_owner = NULL, lease_expires_at = NULL, next_run_at = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND fence = ?`,
      [to, reason, c.errorClass ?? null, next, now, s.ws, s.ch, id, fence],
    );
    db.run('UPDATE attempts SET ended_at = ?, outcome = ?, detail = ? WHERE workspace_id = ? AND channel_id = ? AND job_id = ? AND fence = ?', [now, to, c.detail ?? reason, s.ws, s.ch, id, fence]);
    if (to === 'SUCCEEDED') {
      db.run(`INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?, 'JOB_DONE', ?, NULL, ?, ?)`, [
        s.ws, s.ch, `rcpt-${id}`, `job:${s.ws}:${s.ch}:${id}`, id, JSON.stringify({ fence, worker }), now,
      ]);
    }
    extra?.();
    return to;
  });
}

/** Owner/operator transitions outside a worker attempt. Authorization is checked by the service layer. */
export function transitionJob(db: Db, clock: Clock, s: Scope, id: string, to: JobState, opts: { reason?: string; grantAttempts?: number; allowFrom?: JobState[] } = {}): JobState {
  return db.tx(() => {
    const j = getJob(db, s, id);
    if (j.state === 'RUNNING' && to === 'CANCELLED') {
      db.run('UPDATE jobs SET cancel_requested = 1, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?', [clock.nowIso(), s.ws, s.ch, id]);
      return 'RUNNING';
    }
    if (opts.allowFrom && !opts.allowFrom.includes(j.state)) throw new AppError('ILLEGAL_TRANSITION', `${j.state} -> ${to} not allowed for this operation`, { state: j.state });
    if (!isLegalJobTransition(j.state, to)) throw new AppError('ILLEGAL_TRANSITION', `${j.state} -> ${to}`, { state: j.state });
    const grant = opts.grantAttempts ?? 0;
    db.run(
      `UPDATE jobs SET state = ?, reason = ?, max_attempts = max_attempts + ?, next_run_at = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND state = ?`,
      [to, opts.reason ?? null, grant, clock.nowIso(), clock.nowIso(), s.ws, s.ch, id, j.state],
    );
    return to;
  });
}

export function jobCounts(db: Db, ws: string, ch?: string): Record<string, number> {
  const rows = db.all<{ state: string; n: number }>(`SELECT state, count(*) AS n FROM jobs WHERE workspace_id = ? AND (? IS NULL OR channel_id = ?) GROUP BY state`, [ws, ch ?? null, ch ?? null]);
  return Object.fromEntries(rows.map((r) => [r.state, Number(r.n)]));
}
