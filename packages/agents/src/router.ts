import fs from 'node:fs';
import path from 'node:path';
import { AppError, digest, sha256Hex, TaskEnvelopeSchema, ROLE_TOOL_ALLOWLIST, OUTPUT_SCHEMAS, type ErrorClass, type ProviderId, type TaskEnvelope } from '@wr/contracts';
import { assertOwnership, billingEligible, isDispatchHalted, recordUsage, requireOwner, type ArtifactStore, type Clock, type Principal } from '@wr/core';
import { isInsideReal, resolveForRead, writeFileAtomic, type Db, type Scope } from '@wr/storage';
import type { ProviderAdapter } from './providers.ts';

type R = Record<string, string | number | null>;

export interface RouteCtx {
  db: Db;
  clock: Clock;
  store: ArtifactStore;
  s: Scope;
  /** The queue job that owns this routing call; every dispatch and adoption is fenced on it (N-01). */
  job: { id: string; fence: number; worker: string };
  contentId: string;
  contentVersion: number;
}
export type RouteStatus = 'SUCCEEDED' | 'WAITING_AGENT' | 'WAITING_HUMAN' | 'BLOCKED';
export interface RouteResult {
  status: RouteStatus;
  errorClass: ErrorClass | null;
  reason: string;
  artifactId: string | null;
  sha256: string | null;
  provider: ProviderId | null;
  attempts: number;
}

export const LIMITS = { transientRetriesPerProvider: 2, repairsPerProvider: 1, quotaCooldownMs: 15 * 60_000, rateCooldownMs: 60_000 } as const;

/** F-13 + F-17: schema, role tool allowlist, $0 budget, scope identity. */
export function validateTask(task: unknown, s: Scope): TaskEnvelope {
  const r = TaskEnvelopeSchema.safeParse(task);
  if (!r.success) throw new AppError('VALIDATION_FAILED', 'task envelope invalid', { details: r.error.issues.slice(0, 10).map((i) => `${i.path.join('.')}: ${i.message}`) });
  const t = r.data;
  if (t.workspaceId !== s.ws || t.channelId !== s.ch) throw new AppError('SCOPE_VIOLATION', 'task scope does not match the job scope');
  const allowed = ROLE_TOOL_ALLOWLIST[t.role];
  const extra = t.permittedTools.filter((x) => !allowed.includes(x));
  if (extra.length) throw new AppError('VALIDATION_FAILED', `tools not allowed for role ${t.role}: ${extra.join(', ')}`);
  return t;
}

function getCheckpoint(db: Db, s: Scope, taskId: string) {
  return db.get<R>('SELECT * FROM checkpoints WHERE workspace_id = ? AND channel_id = ? AND task_id = ?', [s.ws, s.ch, taskId]);
}
function putCheckpoint(db: Db, clock: Clock, s: Scope, c: { taskId: string; taskDigest: string; phase: string; terminalStatus?: string | null; terminalReason?: string | null; adopted?: unknown; jobFence: number }) {
  db.run(
    `INSERT INTO checkpoints(workspace_id, channel_id, task_id, task_digest, phase, terminal_status, terminal_reason, adopted_json, job_fence, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(workspace_id, channel_id, task_id) DO UPDATE SET phase = excluded.phase, terminal_status = excluded.terminal_status, terminal_reason = excluded.terminal_reason,
       adopted_json = excluded.adopted_json, job_fence = excluded.job_fence, updated_at = excluded.updated_at`,
    [s.ws, s.ch, c.taskId, c.taskDigest, c.phase, c.terminalStatus ?? null, c.terminalReason ?? null, c.adopted === undefined ? null : JSON.stringify(c.adopted), c.jobFence, clock.nowIso()],
  );
}
function clearedThrough(cp: R | undefined): number {
  const m = /CLEARED_THROUGH:(\d+)/.exec(String(cp?.terminal_reason ?? ''));
  return m ? Number(m[1]) : 0;
}

/** Persisted circuits (F-12): survive restarts; AUTH stays open until the owner reconnects. */
export function providerCircuit(db: Db, clock: Clock, ws: string, p: ProviderId): { open: boolean; reason: string | null } {
  const r = db.get<R>('SELECT * FROM provider_state WHERE workspace_id = ? AND provider = ?', [ws, p]);
  if (!r || r.circuit === 'CLOSED') return { open: false, reason: null };
  if (r.cooldown_until && String(r.cooldown_until) <= clock.nowIso()) return { open: false, reason: null };
  return { open: true, reason: (r.reason as string) ?? null };
}
function openCircuit(db: Db, clock: Clock, ws: string, p: ProviderId, reason: string, cooldownMs: number | null) {
  const now = clock.nowIso();
  db.run(
    `INSERT INTO provider_state(workspace_id, provider, circuit, reason, opened_at, cooldown_until, updated_at) VALUES (?,?, 'OPEN', ?, ?, ?, ?)
     ON CONFLICT(workspace_id, provider) DO UPDATE SET circuit = 'OPEN', reason = excluded.reason, opened_at = excluded.opened_at, cooldown_until = excluded.cooldown_until, updated_at = excluded.updated_at`,
    [ws, p, reason, now, cooldownMs === null ? null : new Date(clock.nowMs() + cooldownMs).toISOString(), now],
  );
}
/** Owner-only reconnect (closes an AUTH/billing circuit). */
export function reconnectProvider(db: Db, clock: Clock, principal: Principal, ws: string, p: ProviderId): void {
  requireOwner(principal, 'provider reconnect');
  db.run(`UPDATE provider_state SET circuit = 'CLOSED', reason = 'owner reconnect', cooldown_until = NULL, updated_at = ? WHERE workspace_id = ? AND provider = ?`, [clock.nowIso(), ws, p]);
}

/**
 * Owner resolution of a sticky WAITING_HUMAN. PERMISSION_DENIED can be cleared after the owner fixes the permission;
 * POLICY_REFUSAL can never be cleared to re-route the same task (owner must revise scope as a NEW task or cancel).
 */
export function resolvePermission(db: Db, clock: Clock, principal: Principal, s: Scope, taskId: string): void {
  requireOwner(principal, 'permission resolution');
  const cp = getCheckpoint(db, s, taskId);
  if (!cp || cp.phase !== 'TERMINAL' || cp.terminal_status !== 'WAITING_HUMAN') throw new AppError('CONFLICT', 'task is not waiting for a human');
  const refused = db.get<{ n: number }>(`SELECT count(*) AS n FROM agent_attempts WHERE workspace_id = ? AND channel_id = ? AND task_id = ? AND error_class = 'POLICY_REFUSAL'`, [s.ws, s.ch, taskId])!;
  if (Number(refused.n) > 0) throw new AppError('FORBIDDEN', 'a policy refusal cannot be cleared to re-route the same task; revise scope as a new task or cancel');
  const max = db.get<{ m: number | null }>('SELECT max(seq) AS m FROM agent_attempts WHERE workspace_id = ? AND channel_id = ? AND task_id = ?', [s.ws, s.ch, taskId])!;
  putCheckpoint(db, clock, s, { taskId, taskDigest: String(cp.task_digest), phase: 'DISPATCHED', terminalStatus: null, terminalReason: `CLEARED_THROUGH:${max.m ?? 0}`, jobFence: Number(cp.job_fence) });
}

function attemptsFor(db: Db, s: Scope, taskId: string): Array<{ seq: number; provider: string; error_class: string | null; outcome: string }> {
  return db.all('SELECT seq, provider, error_class, outcome FROM agent_attempts WHERE workspace_id = ? AND channel_id = ? AND task_id = ? ORDER BY seq', [s.ws, s.ch, taskId]);
}

/**
 * Deterministic, persistent router. All state lives in SQLite (checkpoints, agent_attempts, provider_state), so budgets,
 * stickiness and circuits survive process restarts. Agents only write files in their per-attempt directory; the service
 * validates and adopts.
 */
export class AgentRouter {
  private readonly providers: Map<ProviderId, ProviderAdapter>;
  constructor(providers: readonly ProviderAdapter[]) {
    this.providers = new Map(providers.map((p) => [p.id, p]));
  }

  async route(ctx: RouteCtx, rawTask: unknown): Promise<RouteResult> {
    const { db, clock, s } = ctx;
    const task = validateTask(rawTask, s);
    const taskDigest = digest(task);
    const res = (status: RouteStatus, reason: string, errorClass: ErrorClass | null = null, extra: Partial<RouteResult> = {}): RouteResult => ({
      status, reason, errorClass, artifactId: null, sha256: null, provider: null, attempts: attemptsFor(db, s, task.taskId).length, ...extra,
    });

    // Fence binding (N-01): only the current owner of the queue job may route; a stale worker stops here.
    db.tx(() => assertOwnership(db, clock, s, ctx.job.id, ctx.job.fence, ctx.job.worker));

    const cp = getCheckpoint(db, s, task.taskId);
    if (cp && String(cp.task_digest) !== taskDigest) return res('BLOCKED', 'TASK_DIGEST_CHANGED: same taskId with different content; create a new task');
    if (cp && Number(cp.job_fence) > ctx.job.fence) throw new AppError('STALE_FENCE', 'a newer job attempt already routed this task');
    if (cp?.phase === 'TERMINAL') return res(String(cp.terminal_status) as RouteStatus, `STICKY: ${cp.terminal_reason ?? ''}`.trim());
    // Crash-safe stickiness (F-01): derived from durable attempt history, not only from the TERMINAL marker.
    const history = attemptsFor(db, s, task.taskId);
    const cleared = clearedThrough(cp);
    // A POLICY_REFUSAL is about the task content, so it is sticky even when it reached a superseded owner (no provider
    // shopping, re-review D-4). A PERMISSION_DENIED seen by a superseded owner (STALE_FENCE row) does not stick (N-4).
    const refusal = history.find((a) => a.seq > cleared && (a.error_class === 'POLICY_REFUSAL' || (a.error_class === 'PERMISSION_DENIED' && a.outcome !== 'STALE_FENCE')));
    if (refusal) {
      putCheckpoint(db, clock, s, { taskId: task.taskId, taskDigest, phase: 'TERMINAL', terminalStatus: 'WAITING_HUMAN', terminalReason: refusal.error_class, jobFence: ctx.job.fence });
      return res('WAITING_HUMAN', `STICKY: ${refusal.error_class}`, refusal.error_class as ErrorClass);
    }
    if (cp?.phase === 'ADOPTED' && cp.adopted_json) {
      const a = JSON.parse(String(cp.adopted_json)) as { artifactId: string; sha256: string; provider: ProviderId };
      try {
        ctx.store.read(db, s, a.artifactId); // hash re-verified
        return res('SUCCEEDED', 'RESUMED_FROM_CHECKPOINT', null, { artifactId: a.artifactId, sha256: a.sha256, provider: a.provider });
      } catch {
        /* artifact missing/tampered: fall through and redo */
      }
    }
    if (isDispatchHalted(db, s.ws)) return res('BLOCKED', 'COST_NOT_AUTHORIZED: dispatch halted after a budget violation', 'BILLING_NOT_AUTHORIZED');

    const inputs = this.prepareInputs(ctx, task);
    const prefs = task.providerPreferences.map((id) => this.providers.get(id)).filter((p): p is ProviderAdapter => !!p);
    let blockedByCost = 0;
    let eligible = 0;
    for (const p of prefs) {
      if (!p.roles.includes(task.role)) continue;
      if (!billingEligible(p.billing())) {
        blockedByCost++;
        continue;
      }
      const rd = p.ready();
      if (!rd.ok) continue;
      if (providerCircuit(db, clock, s.ws, p.id).open) continue;
      eligible++;
      let transient = 0;
      let repairs = 0;
      for (;;) {
        const all = attemptsFor(db, s, task.taskId);
        if (all.length >= task.maxAttempts) return res('BLOCKED', `ATTEMPT_BUDGET_EXHAUSTED (${all.length}/${task.maxAttempts})`);
        const seq = (all[all.length - 1]?.seq ?? 0) + 1;
        const providerIndex = all.filter((a) => a.provider === p.id).length;
        const out = await this.attempt(ctx, task, taskDigest, p, seq, providerIndex, inputs);
        if (out.kind === 'adopted') return res('SUCCEEDED', 'ADOPTED', null, { artifactId: out.artifactId, sha256: out.sha256, provider: p.id });
        if (out.kind === 'cost') return res('BLOCKED', 'COST_NOT_AUTHORIZED: provider reported a charge; dispatch halted', 'BILLING_NOT_AUTHORIZED', { provider: p.id });
        const ec = out.errorClass;
        if (ec === 'POLICY_REFUSAL' || ec === 'PERMISSION_DENIED') {
          putCheckpoint(db, clock, s, { taskId: task.taskId, taskDigest, phase: 'TERMINAL', terminalStatus: 'WAITING_HUMAN', terminalReason: ec, jobFence: ctx.job.fence });
          return res('WAITING_HUMAN', ec, ec, { provider: p.id });
        }
        if (ec === 'UNKNOWN') {
          putCheckpoint(db, clock, s, { taskId: task.taskId, taskDigest, phase: 'TERMINAL', terminalStatus: 'BLOCKED', terminalReason: 'UNKNOWN_ERROR_NEEDS_DIAGNOSIS', jobFence: ctx.job.fence });
          return res('BLOCKED', 'UNKNOWN_ERROR_NEEDS_DIAGNOSIS', 'UNKNOWN', { provider: p.id });
        }
        if (ec === 'AUTH_REQUIRED' || ec === 'BILLING_NOT_AUTHORIZED') {
          openCircuit(db, clock, s.ws, p.id, ec, null);
          break;
        }
        if (ec === 'QUOTA_EXHAUSTED' || ec === 'RATE_LIMIT') {
          openCircuit(db, clock, s.ws, p.id, ec, ec === 'QUOTA_EXHAUSTED' ? LIMITS.quotaCooldownMs : LIMITS.rateCooldownMs);
          break;
        }
        if ((ec === 'TRANSIENT_NETWORK' || ec === 'TIMEOUT') && transient < LIMITS.transientRetriesPerProvider) {
          transient++;
          continue;
        }
        if (ec === 'INVALID_OUTPUT' && repairs < LIMITS.repairsPerProvider) {
          repairs++;
          continue;
        }
        break; // UNSUPPORTED_CAPABILITY, CONTEXT_LENGTH, exhausted retries -> next provider
      }
    }
    if (eligible === 0 && blockedByCost > 0) return res('BLOCKED', 'COST_NOT_AUTHORIZED: no provider with verified $0 billing', 'BILLING_NOT_AUTHORIZED');
    return res('WAITING_AGENT', eligible === 0 ? 'NO_PROVIDER_AVAILABLE' : 'ALL_PROVIDERS_EXHAUSTED');
  }

  /** Inputs are channel-scoped artifacts; copied read-only per attempt after hash verification. */
  private prepareInputs(ctx: RouteCtx, task: TaskEnvelope): Array<{ ref: string; data: Buffer }> {
    const croot = ctx.store.channelRoot(ctx.s);
    return task.inputs.map((i) => {
      const abs = resolveForRead(croot, i.ref);
      const data = fs.readFileSync(abs);
      if (sha256Hex(data) !== i.sha256 || data.length !== i.bytes) throw new AppError('VALIDATION_FAILED', `input ${i.ref} hash/size mismatch`);
      return { ref: i.ref, data };
    });
  }

  private async attempt(ctx: RouteCtx, task: TaskEnvelope, taskDigest: string, p: ProviderAdapter, seq: number, providerIndex: number, inputs: Array<{ ref: string; data: Buffer }>):
    Promise<{ kind: 'adopted'; artifactId: string; sha256: string } | { kind: 'failed'; errorClass: ErrorClass } | { kind: 'cost' }> {
    const { db, clock, s, store } = ctx;
    // Checkpoint BEFORE dispatch (spec §4), fenced on the job.
    db.tx(() => {
      assertOwnership(db, clock, s, ctx.job.id, ctx.job.fence, ctx.job.worker);
      putCheckpoint(db, clock, s, { taskId: task.taskId, taskDigest, phase: 'DISPATCHED', jobFence: ctx.job.fence, terminalReason: getCheckpoint(db, s, task.taskId)?.terminal_reason as string | null });
    });
    store.quarantineAttempts(s, task.taskId, seq);
    const dir = store.attemptDir(s, task.taskId, seq);
    // Per-attempt private copy of the task and inputs (N-03): a rogue earlier attempt cannot rewrite them.
    const inDir = path.join(dir, 'in');
    fs.mkdirSync(inDir, { recursive: true });
    for (const i of inputs) writeFileAtomic(path.join(inDir, path.basename(i.ref)), i.data);
    const taskFile = path.join(dir, 'task.json');
    const taskJson = JSON.stringify({ ...task, attempt: seq });
    writeFileAtomic(taskFile, taskJson);
    const taskHash = sha256Hex(taskJson);
    // A planted output from another process must not count: remove anything at the output path before dispatch.
    const outAbs = path.join(dir, ...task.expectedOutput.file.split('/'));
    fs.rmSync(outAbs, { force: true });
    const started = clock.nowIso();
    const startMs = Date.now();
    const outcome = await p.invoke({ task, attemptDir: dir, taskFile, providerAttemptIndex: providerIndex, timeoutMs: Math.min(task.deadlineMs, 600_000) });
    let errorClass: ErrorClass | null = outcome.errorClass;
    let artifact: { artifactId: string; sha256: string } | null = null;
    let parsed: unknown = null;
    if (!errorClass) {
      const v = this.validateOutput(ctx, task, dir, outAbs, taskHash, taskFile);
      if (v.ok) parsed = v.value;
      else errorClass = 'INVALID_OUTPUT';
    }
    // R-06: record the attempt and its reported usage FIRST, without the fence. The call already happened, so a charge
    // reported to a worker that lost its lease must still count (VIOLATION, alert, dispatch halt) and the attempt must
    // still consume the task budget. Only adoption of the output is fenced.
    let violation = false;
    let stale = false;
    let recSeq = seq;
    db.tx(() => {
      try {
        assertOwnership(db, clock, s, ctx.job.id, ctx.job.fence, ctx.job.worker);
      } catch (e) {
        if (!(e instanceof AppError && e.code === 'STALE_FENCE')) throw e;
        stale = true;
      }
      // A newer owner may already have recorded this seq; never fail the bookkeeping on that, append after it instead.
      const taken = db.get('SELECT 1 AS x FROM agent_attempts WHERE workspace_id = ? AND channel_id = ? AND task_id = ? AND seq = ?', [s.ws, s.ch, task.taskId, seq]);
      if (taken) recSeq = Number(db.get<{ m: number }>('SELECT max(seq) AS m FROM agent_attempts WHERE workspace_id = ? AND channel_id = ? AND task_id = ?', [s.ws, s.ch, task.taskId])!.m) + 1;
      db.run(
        `INSERT INTO agent_attempts(workspace_id, channel_id, task_id, seq, provider, job_fence, error_class, outcome, usage_json, exit_code, started_at, ended_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [s.ws, s.ch, task.taskId, recSeq, p.id, ctx.job.fence, errorClass, stale ? 'STALE_FENCE' : errorClass ? 'FAILED' : 'OUTPUT_VALID', JSON.stringify({ ...outcome.usage, durationMs: Date.now() - startMs, label: p.label, attemptDir: `a${seq}` }), outcome.proc.exitCode, started, clock.nowIso()],
      );
      violation = recordUsage(db, clock, s.ws, p.id, task.taskId, outcome.usage).violation;
    });
    if (stale) throw new AppError('STALE_FENCE', 'job ownership lost before adoption (attempt and usage recorded, output not adopted)');
    if (!errorClass && !violation) db.tx(() => {
      assertOwnership(db, clock, s, ctx.job.id, ctx.job.fence, ctx.job.worker);
      {
        const data = Buffer.from(JSON.stringify(parsed));
        // Run- and attempt-scoped artifact name: a stale adopter can never overwrite an adopted artifact (N-01), and two
        // runs of the same slot (same content id/version) never collide on the same file (A1-BUG-03).
        const ref = store.write(db, clock, s, { contentId: ctx.contentId, version: ctx.contentVersion, kind: task.role === 'research' ? 'research' : 'script', file: `${task.stage}-${task.runId}-t${recSeq}.json`, data, label: 'FIXTURE' });
        artifact = { artifactId: ref.id, sha256: ref.sha256 };
        putCheckpoint(db, clock, s, { taskId: task.taskId, taskDigest, phase: 'ADOPTED', adopted: { ...artifact, provider: p.id, seq: recSeq }, jobFence: ctx.job.fence });
      }
    });
    if (violation) return { kind: 'cost' };
    if (artifact) return { kind: 'adopted', ...(artifact as { artifactId: string; sha256: string }) };
    return { kind: 'failed', errorClass: errorClass ?? 'UNKNOWN' };
  }

  /** Canonical validation independent of agent assertions: containment, no links, size, JSON schema, identity. */
  private validateOutput(ctx: RouteCtx, task: TaskEnvelope, dir: string, outAbs: string, taskHash: string, taskFile: string): { ok: true; value: unknown } | { ok: false; why: string } {
    try {
      if (sha256Hex(fs.readFileSync(taskFile, 'utf8')) !== taskHash) return { ok: false, why: 'task file modified by agent' };
      if (!fs.existsSync(outAbs)) return { ok: false, why: 'missing output' };
      const lst = fs.lstatSync(outAbs);
      if (lst.isSymbolicLink() || !lst.isFile()) return { ok: false, why: 'output is a link or not a file' };
      if (!isInsideReal(dir, outAbs) || !ctx.store.isInside(outAbs)) return { ok: false, why: 'output escapes attempt dir' };
      if (lst.size > task.expectedOutput.maxBytes) return { ok: false, why: 'output too large' };
      const json = JSON.parse(fs.readFileSync(outAbs, 'utf8'));
      const schema = OUTPUT_SCHEMAS[task.expectedOutput.schemaId as keyof typeof OUTPUT_SCHEMAS];
      if (!schema) return { ok: false, why: 'no schema' };
      const r = schema.safeParse(json);
      if (!r.success) return { ok: false, why: 'schema' };
      if (r.data.taskId !== task.taskId || r.data.channelId !== task.channelId) return { ok: false, why: 'identity mismatch (wrong task/channel)' };
      return { ok: true, value: r.data };
    } catch {
      return { ok: false, why: 'unreadable' };
    }
  }
}
