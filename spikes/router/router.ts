// Deterministic Agent Router spike (spec §4, FR05). The router — not any provider — owns state.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { RESULT_SCHEMA, validateTask, validateScriptOutput, type AttemptRecord, type Billing, type ErrorClass, type ResultEnvelope, type Role, type TaskEnvelope } from './contracts.ts';
import { runProcess } from './proc.ts';
import { digest, isInside, sha256, sha256File, writeAtomic } from '../lib/util.ts';

export interface ProviderAdapter {
  id: string;
  roles: Set<Role>;
  billing: Billing;
  /** Readiness = installed + auth verified + permitted by owner. Never probed by spending quota. */
  ready(): { ok: boolean; reason?: string };
  command(task: TaskEnvelope, taskFile: string, workdir: string, attempt: number): { cmd: string; args: string[] };
  /** Map exit code + structured stdout to an ErrorClass; null = success signal. */
  classify(exitCode: number | null, stdout: string, timedOut: boolean): ErrorClass | null;
}

export interface RouterPolicy { transientRetries: number; repairAttempts: number; authCooldownMs: number; quotaCooldownMs: number }
export const DEFAULT_POLICY: RouterPolicy = { transientRetries: 2, repairAttempts: 1, authCooldownMs: Infinity, quotaCooldownMs: 30 * 60_000 };

interface Checkpoint {
  taskId: string; channelId: string; taskDigest: string;
  phase: 'PENDING_DISPATCH' | 'DISPATCHED' | 'ADOPTED' | 'TERMINAL';
  fence: number; currentAttemptId: string | null;
  adopted: { path: string; sha256: string }[];
  attempts: AttemptRecord[];
  status?: ResultEnvelope['status']; reason?: string; provider?: string;
}

/** Checkpoint store: one JSON per task, atomic writes, monotonically increasing fence. */
export class CheckpointStore {
  readonly dir: string;
  constructor(dir: string) { this.dir = dir; fs.mkdirSync(dir, { recursive: true }); }
  file(taskId: string) { return path.join(this.dir, `${taskId}.checkpoint.json`); }
  load(taskId: string): Checkpoint | null { try { return JSON.parse(fs.readFileSync(this.file(taskId), 'utf8')); } catch { return null; } }
  save(cp: Checkpoint) { writeAtomic(this.file(cp.taskId), JSON.stringify(cp, null, 2)); }
  /** Begin a new attempt: bumps fence; any older attemptId becomes stale. */
  beginAttempt(cp: Checkpoint): { attemptId: string; fence: number } {
    cp.fence += 1; cp.currentAttemptId = `${cp.taskId}#${cp.fence}-${crypto.randomBytes(3).toString('hex')}`; cp.phase = 'DISPATCHED';
    this.save(cp); return { attemptId: cp.currentAttemptId, fence: cp.fence };
  }
  /** Owner-only action (A1: behind authenticated owner path) to clear a sticky WAITING_HUMAN/BLOCKED task. */
  clearByOwner(taskId: string, actor: 'owner-cli' | 'owner-ui'): boolean {
    const cp = this.load(taskId); if (!cp || cp.phase !== 'TERMINAL') return false;
    cp.phase = 'PENDING_DISPATCH'; cp.status = undefined; cp.reason = `cleared by ${actor}`; this.save(cp); return true;
  }
  /** Adoption is fenced: a late result from a superseded attempt is rejected. */
  adopt(taskId: string, attemptId: string, artifact: { path: string; sha256: string }): { ok: boolean; reason?: string } {
    const cp = this.load(taskId);
    if (!cp) return { ok: false, reason: 'NO_CHECKPOINT' };
    if (cp.currentAttemptId !== attemptId) return { ok: false, reason: 'STALE_ATTEMPT' };
    if (cp.phase === 'ADOPTED' || cp.phase === 'TERMINAL') return { ok: false, reason: 'ALREADY_FINAL' };
    cp.adopted = [artifact]; cp.phase = 'ADOPTED'; this.save(cp); return { ok: true };
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class AgentRouter {
  private circuit = new Map<string, { until: number; reason: ErrorClass }>();
  readonly log: string[] = [];
  private providers: Map<string, ProviderAdapter>;
  private store: CheckpointStore;
  private runRoot: string;
  private policy: RouterPolicy;
  private now: () => number;
  private backoff: (n: number) => Promise<void>;
  constructor(providers: Map<string, ProviderAdapter>, store: CheckpointStore, runRoot: string, policy: RouterPolicy = DEFAULT_POLICY, now: () => number = Date.now, backoff: (n: number) => Promise<void> = async () => sleep(0)) {
    this.providers = providers; this.store = store; this.runRoot = runRoot; this.policy = policy; this.now = now; this.backoff = backoff;
  }

  private eligible(task: TaskEnvelope): { ids: string[]; blockedByCost: string[] } {
    const ids: string[] = [], blockedByCost: string[] = [];
    for (const id of task.providerPreferences) {
      const p = this.providers.get(id);
      if (!p) { this.log.push(`${id}: not registered`); continue; }
      if (!p.roles.has(task.role)) { this.log.push(`${id}: lacks role ${task.role}`); continue; }
      // $0 policy: metered or unknown billing is never eligible when the incremental budget is 0.
      if (p.billing !== 'subscription_verified' && task.budget.maxIncrementalUsd === 0) { blockedByCost.push(id); this.log.push(`${id}: billing ${p.billing} not authorized at $0`); continue; }
      const c = this.circuit.get(id);
      if (c && c.until > this.now()) { this.log.push(`${id}: circuit open (${c.reason})`); continue; }
      const r = p.ready();
      if (!r.ok) { this.log.push(`${id}: not ready (${r.reason})`); continue; }
      ids.push(id);
    }
    return { ids, blockedByCost };
  }

  async route(task: TaskEnvelope): Promise<ResultEnvelope> {
    const base = { schemaVersion: RESULT_SCHEMA, taskId: task.taskId, channelId: task.channelId, outputs: [] as { path: string; sha256: string }[] } as const;
    const errs = validateTask(task);
    if (errs.length) return { ...base, outputs: [], status: 'BLOCKED', reason: 'INVALID_TASK: ' + errs.join(', '), attempts: [], resumedFromCheckpoint: false };

    const workdir = path.join(this.runRoot, task.channelId, task.taskId);
    fs.mkdirSync(workdir, { recursive: true });
    const taskDigest = digest(task); // canonical JSON (review F-12)
    let cp = this.store.load(task.taskId);

    // Resume: a validated artifact from an earlier run is reused, never regenerated.
    if (cp && cp.taskDigest === taskDigest && (cp.phase === 'ADOPTED' || (cp.phase === 'TERMINAL' && cp.status === 'SUCCEEDED'))) {
      const ok = cp.adopted.every((a) => fs.existsSync(a.path) && sha256File(a.path) === a.sha256);
      if (ok) return { ...base, outputs: cp.adopted, status: 'SUCCEEDED', provider: cp.provider, attempts: cp.attempts, resumedFromCheckpoint: true };
    }
    // Sticky stop (review F-01): a refusal / BLOCKED outcome is never re-dispatched by a later call; only an owner clears it.
    if (cp && cp.taskDigest === taskDigest && cp.phase === 'TERMINAL' && (cp.status === 'WAITING_HUMAN' || cp.status === 'BLOCKED'))
      return { ...base, outputs: [], status: cp.status, reason: 'STICKY: ' + (cp.reason ?? ''), attempts: cp.attempts, resumedFromCheckpoint: true };
    if (cp && cp.taskDigest !== taskDigest) return { ...base, outputs: [], status: 'BLOCKED', reason: 'TASK_DIGEST_CHANGED_FOR_SAME_ID', attempts: cp.attempts, resumedFromCheckpoint: false };
    // Checkpoint BEFORE dispatch.
    cp ??= { taskId: task.taskId, channelId: task.channelId, taskDigest, phase: 'PENDING_DISPATCH', fence: 0, currentAttemptId: null, adopted: [], attempts: [] };
    this.store.save(cp);

    const taskFile = path.join(workdir, 'task.json');
    writeAtomic(taskFile, JSON.stringify(task));
    const { ids, blockedByCost } = this.eligible(task);
    const finish = (status: ResultEnvelope['status'], reason?: string, provider?: string): ResultEnvelope => {
      const c = this.store.load(task.taskId)!;
      c.phase = 'TERMINAL'; c.status = status; c.reason = reason; c.provider = provider; this.store.save(c);
      return { ...base, outputs: c.adopted, status, reason, provider, attempts: c.attempts, resumedFromCheckpoint: false };
    };
    if (ids.length === 0) {
      return blockedByCost.length && blockedByCost.length === task.providerPreferences.length
        ? finish('BLOCKED', 'COST_NOT_AUTHORIZED')
        : finish('WAITING_AGENT', 'NO_ELIGIBLE_PROVIDER');
    }

    // Durable attempt budget (review F-03): counts attempts from earlier route() calls too.
    let total = this.store.load(task.taskId)!.attempts.length;
    for (const pid of ids) {
      const p = this.providers.get(pid)!;
      let transient = 0, repairs = 0;
      while (true) {
        if (total >= task.maxAttempts) return finish('WAITING_AGENT', 'MAX_ATTEMPTS_REACHED');
        total++;
        cp = this.store.load(task.taskId)!;
        const { attemptId, fence } = this.store.beginAttempt(cp);
        // Per-attempt directory (review F-02): a superseded attempt can only ever write into its own dir, never the current one.
        const attemptDir = path.join(workdir, `a${fence}`);
        fs.mkdirSync(attemptDir, { recursive: true });
        const outFile = path.join(attemptDir, task.expectedOutput.file);
        const { cmd, args } = p.command(task, taskFile, attemptDir, total);
        const startedAt = new Date(this.now()).toISOString();
        const r = await runProcess(cmd, args, { timeoutMs: task.deadlineMs, cwd: attemptDir });
        let cls = p.classify(r.exitCode, r.stdout, r.timedOut);
        let usage: AttemptRecord['usage'] = { status: 'UNKNOWN' };
        try { const j = JSON.parse(r.stdout.trim().split('\n').pop() || '{}'); if (typeof j?.usage?.costUsd === 'number') usage = { status: 'REPORTED', costUsd: j.usage.costUsd }; } catch { /* unstructured */ }

        let adopted = false;
        if (cls === null) {
          // Independent verification: path containment, parse, schema, identity, hash. Model claims (e.g. "qa":"PASS") are ignored.
          const problems: string[] = [];
          if (!fs.existsSync(outFile)) problems.push('missing output');
          else if (!isInside(attemptDir, outFile)) problems.push('output escapes attempt dir (traversal/symlink/junction)');
          else {
            let parsed: unknown;
            try { parsed = JSON.parse(fs.readFileSync(outFile, 'utf8')); } catch { problems.push('unparseable'); }
            if (parsed !== undefined) problems.push(...validateScriptOutput(parsed, task));
          }
          if (problems.length) { cls = 'INVALID_OUTPUT'; this.log.push(`${pid} attempt ${total}: invalid output: ${problems.join('; ')}`); }
          else {
            const adoptedPath = path.join(workdir, 'adopted', `${task.expectedOutput.file}`);
            const bytes = fs.readFileSync(outFile);
            writeAtomic(adoptedPath, bytes);
            const art = { path: adoptedPath, sha256: sha256(bytes) };
            const a = this.store.adopt(task.taskId, attemptId, art);
            if (!a.ok) { cls = 'UNKNOWN'; this.log.push(`adoption refused: ${a.reason}`); } else adopted = true;
          }
        }
        cp = this.store.load(task.taskId)!;
        cp.attempts.push({ attemptId, fence, provider: pid, startedAt, endedAt: new Date(this.now()).toISOString(), exitCode: r.exitCode, errorClass: cls, usage });
        this.store.save(cp);
        if (adopted) return finish('SUCCEEDED', undefined, pid);
        this.log.push(`${pid} attempt ${total}: ${cls}`);

        switch (cls) {
          case 'POLICY_REFUSAL': case 'PERMISSION_DENIED':
            return finish('WAITING_HUMAN', `${cls} by ${pid}: never re-routed to evade a refusal`);
          case 'UNKNOWN': case null:
            return finish('BLOCKED', `UNKNOWN failure from ${pid}: stop for diagnosis`);
          case 'AUTH_REQUIRED':
            this.circuit.set(pid, { until: this.now() + this.policy.authCooldownMs, reason: cls }); break;
          case 'QUOTA_EXHAUSTED': case 'RATE_LIMIT':
            this.circuit.set(pid, { until: this.now() + this.policy.quotaCooldownMs, reason: cls }); break;
          case 'TRANSIENT_NETWORK': case 'TIMEOUT':
            if (transient < this.policy.transientRetries) { transient++; await this.backoff(transient); continue; }
            break;
          case 'INVALID_OUTPUT':
            if (repairs < this.policy.repairAttempts) { repairs++; continue; }
            break;
          case 'UNSUPPORTED_CAPABILITY': break;
        }
        break; // move to next eligible provider (one cycle per alternate)
      }
    }
    return finish('WAITING_AGENT', 'ALL_PROVIDERS_EXHAUSTED');
  }
}

/** Fake adapter that drives fake-agent.mjs with a scripted behavior per attempt. */
export function fakeProvider(id: string, behaviors: string[], opts: { billing?: Billing; roles?: Role[]; ready?: boolean; pidfile?: string } = {}): ProviderAdapter & { calls: number } {
  const script = path.join(import.meta.dirname, 'fake-agent.mjs');
  const self = {
    id, calls: 0,
    roles: new Set<Role>(opts.roles ?? ['script_director', 'researcher', 'metadata_writer', 'critic', 'visual_director']),
    billing: opts.billing ?? 'subscription_verified',
    ready: () => (opts.ready === false ? { ok: false, reason: 'not installed' } : { ok: true }),
    command(task: TaskEnvelope, taskFile: string, workdir: string) {
      const b = behaviors[Math.min(self.calls, behaviors.length - 1)]; self.calls++;
      const args = [script, '--behavior', b, '--task', taskFile, '--workdir', workdir];
      if (opts.pidfile) args.push('--pidfile', opts.pidfile);
      return { cmd: process.execPath, args };
    },
    classify(exitCode: number | null, stdout: string, timedOut: boolean): ErrorClass | null {
      if (timedOut) return 'TIMEOUT';
      let j: { status?: string; error?: string } = {};
      try { j = JSON.parse(stdout.trim().split('\n').pop() || '{}'); } catch { return 'UNKNOWN'; }
      if (exitCode === 0 && j.status === 'ok') return null;
      const map: Record<string, ErrorClass> = { quota_exhausted: 'QUOTA_EXHAUSTED', rate_limited: 'RATE_LIMIT', auth_required: 'AUTH_REQUIRED', policy_refusal: 'POLICY_REFUSAL', permission_denied: 'PERMISSION_DENIED', network: 'TRANSIENT_NETWORK', unsupported_capability: 'UNSUPPORTED_CAPABILITY' };
      return map[j.error ?? ''] ?? 'UNKNOWN';
    },
  };
  return self;
}
