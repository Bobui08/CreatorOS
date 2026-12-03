import { AppError } from '@wr/contracts';
import { getHostState, isoFromMs, type Clock } from '@wr/core';
import { scope, type Db, type Scope } from '@wr/storage';

/**
 * Durable research job queue (A2 S7). Same guarantees as the A1 queue, on its own table so research can never touch
 * plans, runs, intents or approvals: transactional claim with a monotonically increasing fence, lease + heartbeat,
 * fenced completion (stale workers cannot overwrite), durable attempt budget, cancel, emergency stop / pause honored.
 * Research jobs never have external side effects except COLLECT, which only performs allowlisted public reads.
 */
export const RESEARCH_JOB_KINDS = ['IMPORT_COMMIT', 'OUTLIERS', 'TRENDS', 'SCORE', 'EXPORT', 'COLLECT'] as const;
export type ResearchJobKind = (typeof RESEARCH_JOB_KINDS)[number];
export type ResearchJobState = 'QUEUED' | 'RUNNING' | 'RETRYABLE' | 'SUCCEEDED' | 'FAILED_FINAL' | 'CANCELLED' | 'BLOCKED';
const TERMINAL: ReadonlySet<ResearchJobState> = new Set(['SUCCEEDED', 'FAILED_FINAL', 'CANCELLED', 'BLOCKED']);

type R = Record<string, string | number | null>;
export interface ResearchJob {
  workspaceId: string; channelId: string; id: string; kind: ResearchJobKind; payload: Record<string, unknown>; idemKey: string; state: ResearchJobState; reason: string | null;
  attempts: number; maxAttempts: number; fence: number; leaseOwner: string | null; leaseExpiresAt: string | null; nextRunAt: string; cancelRequested: boolean;
  result: unknown; createdBy: string; createdAt: string; updatedAt: string;
}
const toJob = (r: R): ResearchJob => ({
  workspaceId: String(r.workspace_id), channelId: String(r.channel_id), id: String(r.id), kind: r.kind as ResearchJobKind, payload: JSON.parse(String(r.payload_json)), idemKey: String(r.idem_key),
  state: r.state as ResearchJobState, reason: (r.reason as string) ?? null, attempts: Number(r.attempts), maxAttempts: Number(r.max_attempts), fence: Number(r.fence),
  leaseOwner: (r.lease_owner as string) ?? null, leaseExpiresAt: (r.lease_expires_at as string) ?? null, nextRunAt: String(r.next_run_at), cancelRequested: r.cancel_requested === 1,
  result: r.result_json ? JSON.parse(String(r.result_json)) : null, createdBy: String(r.created_by), createdAt: String(r.created_at), updatedAt: String(r.updated_at),
});

/** Idempotent enqueue: the same (scope, idemKey) returns the existing job instead of creating a second one. */
export function enqueueResearchJob(db: Db, clock: Clock, s: Scope, j: { id: string; kind: ResearchJobKind; payload: Record<string, unknown>; idemKey: string; maxAttempts?: number; createdBy: string }): { job: ResearchJob; created: boolean } {
  return db.tx(() => {
    const ex = db.get<R>('SELECT * FROM research_jobs WHERE workspace_id = ? AND channel_id = ? AND idem_key = ?', [s.ws, s.ch, j.idemKey]);
    if (ex) return { job: toJob(ex), created: false };
    const now = clock.nowIso();
    db.run(
      `INSERT INTO research_jobs(workspace_id, channel_id, id, kind, payload_json, idem_key, state, attempts, max_attempts, fence, next_run_at, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?, 'QUEUED', 0, ?, 0, ?, ?, ?, ?)`,
      [s.ws, s.ch, j.id, j.kind, JSON.stringify(j.payload), j.idemKey, j.maxAttempts ?? 3, now, j.createdBy, now, now],
    );
    return { job: getResearchJob(db, s, j.id), created: true };
  });
}
export function getResearchJob(db: Db, s: Scope, id: string): ResearchJob {
  const r = db.get<R>('SELECT * FROM research_jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id]);
  if (!r) throw new AppError('NOT_FOUND', 'research job not found in this channel');
  return toJob(r);
}
export function listResearchJobs(db: Db, s: Scope, limit = 200): ResearchJob[] {
  return db.all<R>('SELECT * FROM research_jobs WHERE workspace_id = ? AND channel_id = ? ORDER BY created_at DESC, id DESC LIMIT ?', [s.ws, s.ch, Math.min(1000, limit)]).map(toJob);
}
export function researchJobCounts(db: Db, s: Scope): Record<string, number> {
  return Object.fromEntries(db.all<{ state: string; n: number }>('SELECT state, count(*) AS n FROM research_jobs WHERE workspace_id = ? AND channel_id = ? GROUP BY state', [s.ws, s.ch]).map((r) => [r.state, Number(r.n)]));
}

export interface ResearchClaim { s: Scope; id: string; kind: ResearchJobKind; fence: number; attempts: number; maxAttempts: number; payload: Record<string, unknown> }
const backoff = (attempt: number) => Math.min(60_000, 1000 * 2 ** Math.max(0, attempt - 1));

export function recoverExpiredResearch(db: Db, clock: Clock): number {
  const now = clock.nowIso();
  const rows = db.all<R>(`SELECT workspace_id, channel_id, id, attempts, max_attempts, fence FROM research_jobs WHERE state = 'RUNNING' AND lease_expires_at < ?`, [now]);
  for (const j of rows) {
    const exhausted = Number(j.attempts) >= Number(j.max_attempts);
    db.run(`UPDATE research_jobs SET state = ?, reason = ?, lease_owner = NULL, lease_expires_at = NULL, next_run_at = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND state = 'RUNNING' AND fence = ?`, [
      exhausted ? 'FAILED_FINAL' : 'RETRYABLE', exhausted ? 'LEASE_EXPIRED_ATTEMPTS_EXHAUSTED' : 'LEASE_EXPIRED', isoFromMs(clock.nowMs() + (exhausted ? 0 : backoff(Number(j.attempts)))), now, j.workspace_id, j.channel_id, j.id, j.fence,
    ]);
    db.run(`UPDATE research_job_attempts SET ended_at = ?, outcome = 'LEASE_EXPIRED' WHERE workspace_id = ? AND channel_id = ? AND job_id = ? AND fence = ? AND ended_at IS NULL`, [now, j.workspace_id, j.channel_id, j.id, j.fence]);
  }
  return rows.length;
}

/** Transactional claim; honors emergency stop, global pause and channel pause; one winner per job, fence + 1. */
export function claimResearch(db: Db, clock: Clock, o: { worker: string; leaseMs: number; only?: Scope; kinds?: readonly ResearchJobKind[] }): ResearchClaim | null {
  return db.tx(() => {
    const host = getHostState(db);
    if (host.emergencyStop || host.globalPause) return null;
    recoverExpiredResearch(db, clock);
    const now = clock.nowIso();
    for (let guard = 0; guard < 50; guard++) {
      const r = db.get<R>(
        `SELECT j.* FROM research_jobs j JOIN channels c ON c.workspace_id = j.workspace_id AND c.id = j.channel_id
         WHERE j.state IN ('QUEUED','RETRYABLE') AND j.next_run_at <= :now AND c.paused = 0 AND c.status = 'ACTIVE'
           AND (:ows IS NULL OR (j.workspace_id = :ows AND j.channel_id = :och))
           AND (:kinds IS NULL OR instr(:kinds, ',' || j.kind || ',') > 0)
         ORDER BY j.next_run_at, j.created_at, j.id LIMIT 1`,
        { now, ows: o.only?.ws ?? null, och: o.only?.ch ?? null, kinds: o.kinds ? `,${o.kinds.join(',')},` : null },
      );
      if (!r) return null;
      if (r.cancel_requested === 1) {
        db.run(`UPDATE research_jobs SET state = 'CANCELLED', reason = 'CANCELLED_BY_OWNER', updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?`, [now, r.workspace_id, r.channel_id, r.id]);
        continue;
      }
      if (Number(r.attempts) >= Number(r.max_attempts)) {
        db.run(`UPDATE research_jobs SET state = 'FAILED_FINAL', reason = 'ATTEMPT_BUDGET_EXHAUSTED', updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?`, [now, r.workspace_id, r.channel_id, r.id]);
        continue;
      }
      const fence = Number(r.fence) + 1;
      const upd = db.run(
        `UPDATE research_jobs SET state = 'RUNNING', attempts = attempts + 1, fence = ?, lease_owner = ?, lease_expires_at = ?, reason = NULL, updated_at = ?
         WHERE workspace_id = ? AND channel_id = ? AND id = ? AND state IN ('QUEUED','RETRYABLE') AND fence = ?`,
        [fence, o.worker, isoFromMs(clock.nowMs() + o.leaseMs), now, r.workspace_id, r.channel_id, r.id, r.fence],
      );
      if (upd.changes !== 1) continue;
      db.run('INSERT INTO research_job_attempts(workspace_id, channel_id, job_id, fence, worker, started_at) VALUES (?,?,?,?,?,?)', [r.workspace_id, r.channel_id, r.id, fence, o.worker, now]);
      return { s: scope(String(r.workspace_id), String(r.channel_id)), id: String(r.id), kind: r.kind as ResearchJobKind, fence, attempts: Number(r.attempts) + 1, maxAttempts: Number(r.max_attempts), payload: JSON.parse(String(r.payload_json)) };
    }
    return null;
  });
}

export function heartbeatResearch(db: Db, clock: Clock, c: ResearchClaim, worker: string, leaseMs: number): boolean {
  return db.run(`UPDATE research_jobs SET lease_expires_at = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND state = 'RUNNING' AND fence = ? AND lease_owner = ? AND lease_expires_at >= ?`, [
    isoFromMs(clock.nowMs() + leaseMs), clock.nowIso(), c.s.ws, c.s.ch, c.id, c.fence, worker, clock.nowIso(),
  ]).changes === 1;
}

/** Throws STALE_FENCE unless (job, fence, worker) is the live owner. Call inside the transaction of the guarded write. */
export function assertResearchOwnership(db: Db, clock: Clock, c: ResearchClaim, worker: string): void {
  const r = db.get<R>('SELECT state, fence, lease_owner, lease_expires_at FROM research_jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [c.s.ws, c.s.ch, c.id]);
  if (!r || r.state !== 'RUNNING' || Number(r.fence) !== c.fence || r.lease_owner !== worker || String(r.lease_expires_at) < clock.nowIso()) {
    throw new AppError('STALE_FENCE', 'research job ownership lost (stale fence or expired lease)', { state: r ? String(r.state) : null });
  }
}

/**
 * Fenced completion. `adopt` runs inside the same transaction after the ownership check, so results are adopted
 * atomically with the state change and a stale worker can adopt nothing. Effect keys make adoption idempotent.
 */
export function completeResearch(db: Db, clock: Clock, c: ResearchClaim, worker: string, to: 'SUCCEEDED' | 'RETRYABLE' | 'FAILED_FINAL' | 'BLOCKED', o: { reason?: string | null; result?: unknown; adopt?: () => void; retryDelayMs?: number } = {}): ResearchJobState {
  return db.tx(() => {
    assertResearchOwnership(db, clock, c, worker);
    const row = db.get<R>('SELECT attempts, max_attempts, cancel_requested FROM research_jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [c.s.ws, c.s.ch, c.id])!;
    let state: ResearchJobState = to;
    let reason = o.reason ?? null;
    if (row.cancel_requested === 1 && to !== 'SUCCEEDED') {
      state = 'CANCELLED';
      reason = 'CANCELLED_BY_OWNER';
    } else if (to === 'RETRYABLE' && Number(row.attempts) >= Number(row.max_attempts)) {
      state = 'FAILED_FINAL';
      reason = `ATTEMPT_BUDGET_EXHAUSTED (${reason ?? 'retryable'})`;
    }
    if (state === 'SUCCEEDED') o.adopt?.();
    const now = clock.nowIso();
    db.run(
      `UPDATE research_jobs SET state = ?, reason = ?, result_json = ?, lease_owner = NULL, lease_expires_at = NULL, next_run_at = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND fence = ?`,
      [state, reason?.slice(0, 500) ?? null, o.result === undefined ? null : JSON.stringify(o.result), state === 'RETRYABLE' ? isoFromMs(clock.nowMs() + (o.retryDelayMs ?? backoff(Number(row.attempts)))) : now, now, c.s.ws, c.s.ch, c.id, c.fence],
    );
    db.run('UPDATE research_job_attempts SET ended_at = ?, outcome = ?, detail = ? WHERE workspace_id = ? AND channel_id = ? AND job_id = ? AND fence = ?', [now, state, reason?.slice(0, 500) ?? null, c.s.ws, c.s.ch, c.id, c.fence]);
    return state;
  });
}

/** Owner actions outside an attempt. RUNNING -> cancel is cooperative (cancel_requested); terminal jobs are immutable. */
export function actResearchJob(db: Db, clock: Clock, s: Scope, id: string, action: 'cancel' | 'retry'): ResearchJob {
  return db.tx(() => {
    const j = getResearchJob(db, s, id);
    const now = clock.nowIso();
    if (action === 'cancel') {
      if (TERMINAL.has(j.state)) throw new AppError('ILLEGAL_TRANSITION', `${j.state} job cannot be cancelled`, { state: j.state });
      if (j.state === 'RUNNING') db.run('UPDATE research_jobs SET cancel_requested = 1, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?', [now, s.ws, s.ch, id]);
      else db.run(`UPDATE research_jobs SET state = 'CANCELLED', reason = 'CANCELLED_BY_OWNER', updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND state = ?`, [now, s.ws, s.ch, id, j.state]);
    } else {
      if (j.state !== 'FAILED_FINAL' && j.state !== 'BLOCKED') throw new AppError('ILLEGAL_TRANSITION', `only FAILED_FINAL/BLOCKED jobs can be retried (is ${j.state})`, { state: j.state });
      // Owner retry grants exactly one more attempt; the durable counter is never reset.
      db.run(`UPDATE research_jobs SET state = 'QUEUED', reason = 'OWNER_RETRY', max_attempts = min(20, attempts + 1), next_run_at = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND state = ?`, [now, now, s.ws, s.ch, id, j.state]);
    }
    return getResearchJob(db, s, id);
  });
}
