// A1-T09 Router. Ports every A0 spike case (spikes/router/router.test.ts C2-01..C2-30) to the production router
// (packages/agents/src/router.ts) and adds the durability/owner-control cases of the spec. Only the FIXTURE fake agent
// (packages/agents/fixtures/fake-agent.mjs) is spawned: no network, no real AI CLI, no paid call.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ScriptSchema, type ProviderId } from '@wr/contracts';
import { OwnerAuthority, agentPrincipal, claimNext, mcpPrincipal, systemPrincipal, workerPrincipal, type Principal } from '@wr/core';
import { isInsideReal, resolveForRead } from '@wr/storage';
import { AgentRouter, FixtureProvider, LIMITS, isAlive, reconnectProvider, resolvePermission } from '../src/index.ts';
import {
  LEASE_MS, artifactCount, attemptDir, attempts, attemptsRoot, checkpoint, linkSupportError, providerRow, readPid, reapLater, setupEnv, task, waitFor, WrappedProvider, sleep, type Env,
} from './helpers.ts';

const fx = (id: ProviderId, behaviors: string[], o: ConstructorParameters<typeof FixtureProvider>[2] = {}) => new FixtureProvider(id, behaviors, o);
const owner = (): Principal => OwnerAuthority.forTest('router-tests').mintOwner('owner-session');
const LINK_ERR = linkSupportError();

let env: Env;
beforeEach(() => {
  env = setupEnv();
});
afterEach(() => {
  env.cleanup();
});

function readArtifactJson(id: string): Record<string, unknown> {
  return JSON.parse(env.store.read(env.db, env.s, id).toString('utf8'));
}
/** Every file below `dir` (recursive, not following links) whose content contains `needle`. */
function filesContaining(dir: string, needle: string): string[] {
  const hits: string[] = [];
  const walk = (d: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) {
        try {
          if (fs.readFileSync(p, 'utf8').includes(needle)) hits.push(p);
        } catch {
          /* unreadable */
        }
      }
    }
  };
  walk(dir);
  return hits;
}

describe('A1-T09 router: A0 spike ports (C2-01..C2-30)', () => {
  it('A1-T09 C2-01 Claude success, no fallback', async () => {
    const c = fx('claude', ['success']);
    const a = fx('antigravity', ['success']);
    const t = task();
    const res = await new AgentRouter([c, a]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'SUCCEEDED', reason: 'ADOPTED', provider: 'claude', errorClass: null, attempts: 1 });
    expect(a.calls).toBe(0);
    expect(c.calls).toBe(1);
    expect(res.sha256).toMatch(/^[0-9a-f]{64}$/);
    // adopted artifact is hash-verified by the store and matches the returned digest
    const ref = env.store.get(env.db, env.s, res.artifactId!);
    expect(ref.sha256).toBe(res.sha256);
    expect(readArtifactJson(res.artifactId!)).toMatchObject({ schemaId: 'wr.script/1', taskId: t.taskId, channelId: env.s.ch });
    expect(attempts(env, t.taskId).map((r) => [r.provider, r.error_class, r.outcome])).toEqual([['claude', null, 'OUTPUT_VALID']]);
    expect(checkpoint(env, t.taskId)?.phase).toBe('ADOPTED');
  });

  it('A1-T09 C2-02 Claude quota -> Antigravity success (codex untouched)', async () => {
    const c = fx('claude', ['quota']);
    const a = fx('antigravity', ['success']);
    const x = fx('codex', ['success']);
    const t = task();
    const res = await new AgentRouter([c, a, x]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'SUCCEEDED', provider: 'antigravity', attempts: 2 });
    expect(x.calls).toBe(0);
    expect(attempts(env, t.taskId).map((r) => r.error_class)).toEqual(['QUOTA_EXHAUSTED', null]);
    expect(providerRow(env, 'claude')).toMatchObject({ circuit: 'OPEN', reason: 'QUOTA_EXHAUSTED' });
  });

  it('A1-T09 C2-03 Claude quota + Antigravity rate limit -> Codex success', async () => {
    const x = fx('codex', ['success']);
    const t = task();
    const res = await new AgentRouter([fx('claude', ['quota']), fx('antigravity', ['rate']), x]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'SUCCEEDED', provider: 'codex' });
    expect(x.calls).toBe(1);
    expect(attempts(env, t.taskId).map((r) => `${r.provider}:${r.error_class}`)).toEqual(['claude:QUOTA_EXHAUSTED', 'antigravity:RATE_LIMIT', 'codex:null']);
  });

  it('A1-T09 C2-04 all providers exhausted -> WAITING_AGENT, bounded (one attempt each, no recursion)', async () => {
    const ps = [fx('claude', ['quota']), fx('antigravity', ['quota']), fx('codex', ['quota'])];
    const t = task();
    const res = await new AgentRouter(ps).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'WAITING_AGENT', reason: 'ALL_PROVIDERS_EXHAUSTED', attempts: 3, artifactId: null });
    expect(ps.map((p) => p.calls)).toEqual([1, 1, 1]);
    expect(artifactCount(env)).toBe(0);
  });

  it('A1-T09 C2-05 AUTH_REQUIRED disables provider; next provider used; second task skips it', async () => {
    const c = fx('claude', ['auth', 'success']);
    const a = fx('antigravity', ['success']);
    const r = new AgentRouter([c, a]);
    expect((await r.route(env.ctx(), task())).provider).toBe('antigravity');
    const res2 = await r.route(env.ctx(), task());
    expect(res2.provider).toBe('antigravity');
    expect(c.calls).toBe(1); // claude not retried while its AUTH circuit is open (it would have succeeded)
    expect(providerRow(env, 'claude')).toMatchObject({ circuit: 'OPEN', reason: 'AUTH_REQUIRED', cooldown_until: null });
  });

  it('A1-T09 C2-06 transient retry bounded to 2, then alternate', async () => {
    const c = fx('claude', ['transient']);
    const a = fx('antigravity', ['success']);
    const t = task();
    const res = await new AgentRouter([c, a]).route(env.ctx(), t);
    expect(c.calls).toBe(1 + LIMITS.transientRetriesPerProvider);
    expect(c.calls).toBe(3);
    expect(res.provider).toBe('antigravity');
    expect(attempts(env, t.taskId).map((r) => r.error_class)).toEqual(['TRANSIENT_NETWORK', 'TRANSIENT_NETWORK', 'TRANSIENT_NETWORK', null]);
  });

  it('A1-T09 C2-07 transient then success on the same provider', async () => {
    const a = fx('antigravity', ['success']);
    const t = task();
    const res = await new AgentRouter([fx('claude', ['transient', 'success']), a]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'SUCCEEDED', provider: 'claude', attempts: 2 });
    expect(a.calls).toBe(0);
  });

  it('A1-T09 C2-08 invalid output -> one repair -> success', async () => {
    const t = task();
    const res = await new AgentRouter([fx('claude', ['invalid', 'success'])]).route(env.ctx(), t);
    expect(res.status).toBe('SUCCEEDED');
    expect(attempts(env, t.taskId).map((r) => r.error_class)).toEqual(['INVALID_OUTPUT', null]);
  });

  it('A1-T09 C2-09 invalid twice -> alternate provider (repair budget is 1)', async () => {
    const c = fx('claude', ['invalid', 'invalid', 'success']);
    const t = task();
    const res = await new AgentRouter([c, fx('antigravity', ['success'])]).route(env.ctx(), t);
    expect(res.provider).toBe('antigravity');
    expect(c.calls).toBe(1 + LIMITS.repairsPerProvider); // a third claude call would have succeeded
  });

  it('A1-T09 C2-10 POLICY_REFUSAL stops; never routed to an alternate', async () => {
    const a = fx('antigravity', ['success']);
    const t = task();
    const res = await new AgentRouter([fx('claude', ['policy']), a]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'WAITING_HUMAN', errorClass: 'POLICY_REFUSAL', provider: 'claude' });
    expect(a.calls).toBe(0);
    expect(checkpoint(env, t.taskId)).toMatchObject({ phase: 'TERMINAL', terminal_status: 'WAITING_HUMAN', terminal_reason: 'POLICY_REFUSAL' });
  });

  it('A1-T09 C2-11 PERMISSION_DENIED stops; never routed to an alternate', async () => {
    const a = fx('antigravity', ['success']);
    const res = await new AgentRouter([fx('claude', ['permission']), a]).route(env.ctx(), task());
    expect(res).toMatchObject({ status: 'WAITING_HUMAN', errorClass: 'PERMISSION_DENIED' });
    expect(a.calls).toBe(0);
  });

  it('A1-T09 C2-12 UNKNOWN failure stops for diagnosis (no fallback, sticky)', async () => {
    const a = fx('antigravity', ['success']);
    const t = task();
    const res = await new AgentRouter([fx('claude', ['weird']), a]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'BLOCKED', reason: 'UNKNOWN_ERROR_NEEDS_DIAGNOSIS', errorClass: 'UNKNOWN' });
    expect(a.calls).toBe(0);
    expect(attempts(env, t.taskId)).toMatchObject([{ error_class: 'UNKNOWN', exit_code: 139 }]);
  });

  it('A1-T09 C2-13 timeout kills the whole process tree (child + grandchild), then alternate', { timeout: 30_000 }, async () => {
    const pidfile = path.join(env.dir, 'grandchild.pid');
    const pids: number[] = [];
    const c = new WrappedProvider(fx('claude', ['hang'], { pidfile }), {
      after: (_i, out) => {
        if (out.proc.pid) pids.push(out.proc.pid);
        const g = readPid(pidfile);
        if (g) {
          pids.push(g);
          reapLater(g);
        }
      },
    });
    const t = task({ deadlineMs: 1000 });
    const res = await new AgentRouter([c, fx('antigravity', ['success'])]).route(env.ctx(), t);
    expect(attempts(env, t.taskId).map((r) => r.error_class)).toEqual(['TIMEOUT', 'TIMEOUT', 'TIMEOUT', null]);
    expect(c.outcomes.every((o) => o.proc.timedOut)).toBe(true);
    expect(res).toMatchObject({ status: 'SUCCEEDED', provider: 'antigravity' });
    expect(pids.length).toBe(6); // 3 agents + 3 grandchildren recorded
    expect(await waitFor(() => pids.every((p) => !isAlive(p)), 5000)).toBe(true);
  });

  it('A1-T09 C2-14 metered / unknown billing blocked at $0 -> BLOCKED COST_NOT_AUTHORIZED, nothing spawned', async () => {
    const c = fx('claude', ['success'], { billing: 'METERED' });
    const a = fx('antigravity', ['success'], { billing: 'UNKNOWN' });
    const x = fx('codex', ['success'], { billing: 'METERED' });
    const t = task();
    const res = await new AgentRouter([c, a, x]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'BLOCKED', errorClass: 'BILLING_NOT_AUTHORIZED' });
    expect(res.reason).toMatch(/^COST_NOT_AUTHORIZED/);
    expect(c.calls + a.calls + x.calls).toBe(0);
    expect(attempts(env, t.taskId)).toEqual([]);
    expect(fs.existsSync(attemptsRoot(env, t.taskId))).toBe(false);
  });

  it('A1-T09 C2-15 provider not installed/ready -> skipped; none ready -> WAITING_AGENT', async () => {
    const c = new WrappedProvider(fx('claude', ['success']), { ready: false });
    const t = task({ providerPreferences: ['claude'] });
    const res = await new AgentRouter([c]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'WAITING_AGENT', reason: 'NO_PROVIDER_AVAILABLE', attempts: 0 });
    expect(c.calls).toBe(0);
    // a not-ready provider is skipped, the next ready one is used
    const a = fx('antigravity', ['success']);
    const res2 = await new AgentRouter([c, a]).route(env.ctx(), task());
    expect(res2.provider).toBe('antigravity');
    expect(c.calls).toBe(0);
  });

  it('A1-T09 C2-16 cross-channel output rejected (identity check)', async () => {
    const t = task({ providerPreferences: ['claude'] });
    const res = await new AgentRouter([fx('claude', ['wrong-channel'])]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'WAITING_AGENT', artifactId: null });
    expect(attempts(env, t.taskId).map((r) => r.error_class)).toEqual(['INVALID_OUTPUT', 'INVALID_OUTPUT']);
    expect(artifactCount(env)).toBe(0);
    // the agent really produced schema-valid JSON with a foreign channel: only the identity check rejected it
    const out = JSON.parse(fs.readFileSync(path.join(attemptDir(env, t.taskId, 2), 'out', 'result.json'), 'utf8'));
    expect(ScriptSchema.safeParse(out).success).toBe(true);
    expect(out.channelId).toBe('other-channel');
  });

  it('A1-T09 C2-17 output written outside the attempt dir is never adopted', async () => {
    const t = task({ providerPreferences: ['claude'] });
    const res = await new AgentRouter([fx('claude', ['escape'])]).route(env.ctx(), t);
    expect(res.artifactId).toBeNull();
    expect(res.status).not.toBe('SUCCEEDED');
    expect(attempts(env, t.taskId).every((a) => a.error_class === 'INVALID_OUTPUT')).toBe(true); // rejected, not a crash
    expect(attempts(env, t.taskId).length).toBe(2);
    expect(fs.existsSync(path.join(attemptsRoot(env, t.taskId), 'escaped.json'))).toBe(true); // the escape really happened
    expect(artifactCount(env)).toBe(0);
  });

  // Production design differs from the spike: unknown keys such as an agent's self-claimed {"qa":"PASS","approved":true}
  // are STRIPPED by the output schema, so the run succeeds on its real content but the claim can never reach state.
  // Stronger equivalent: the adopted artifact contains exactly the schema keys and none of the claims.
  it('A1-T09 C2-18 model claiming QA PASS does not bypass the independent schema check (claims stripped)', async () => {
    const t = task({ providerPreferences: ['claude'] });
    const res = await new AgentRouter([fx('claude', ['success-claims-qa-pass'])]).route(env.ctx(), t);
    expect(res.status).toBe('SUCCEEDED');
    const raw = JSON.parse(fs.readFileSync(path.join(attemptDir(env, t.taskId, 1), 'out', 'result.json'), 'utf8'));
    expect(raw).toMatchObject({ qa: 'PASS', approved: true }); // the agent did claim it
    const adopted = readArtifactJson(res.artifactId!);
    expect(adopted).not.toHaveProperty('qa');
    expect(adopted).not.toHaveProperty('approved');
    expect(Object.keys(adopted).sort()).toEqual(Object.keys(ScriptSchema.shape).sort());
  });

  // Production fencing is on the queue job (N-01), not on an in-memory attempt id: an attempt whose job ownership was
  // lost while the agent ran must not record or adopt anything, and the superseded owner can no longer route.
  it('A1-T09 C2-19 stale attempt output is fenced (late result of a superseded job owner rejected)', async () => {
    let newOwner: { id: string; fence: number; worker: string } | null = null;
    const c = new WrappedProvider(fx('claude', ['slow-success']), {
      before: () => {
        // lease expires while the agent runs; another worker re-claims the job with a higher fence
        env.clock.advance(LEASE_MS + 1);
        expect(claimNext(env.db, env.clock, { worker: 'w-2', leaseMs: LEASE_MS, only: env.s })).toBeNull(); // RETRYABLE w/ backoff
        env.clock.advance(60_000);
        const c2 = claimNext(env.db, env.clock, { worker: 'w-2', leaseMs: LEASE_MS, only: env.s });
        newOwner = c2 && { id: c2.id, fence: c2.fence, worker: 'w-2' };
      },
    });
    const t = task({ providerPreferences: ['claude'] });
    await expect(new AgentRouter([c]).route(env.ctx(), t)).rejects.toMatchObject({ code: 'STALE_FENCE' });
    expect(c.calls).toBe(1);
    expect(newOwner).toMatchObject({ fence: env.job.fence + 1 });
    // Review R-06: the late attempt is recorded for bookkeeping (budget, usage) as STALE_FENCE, but never adopted.
    expect(attempts(env, t.taskId).map((a) => ({ seq: a.seq, outcome: a.outcome, job_fence: a.job_fence }))).toEqual([{ seq: 1, outcome: 'STALE_FENCE', job_fence: env.job.fence }]);
    expect(artifactCount(env)).toBe(0);
    expect(checkpoint(env, t.taskId)?.phase).toBe('DISPATCHED');
    // the old owner cannot route again; the current owner adopts normally (exactly once)
    await expect(new AgentRouter([fx('claude', ['success'])]).route(env.ctx(), t)).rejects.toMatchObject({ code: 'STALE_FENCE' });
    const ok = await new AgentRouter([fx('claude', ['success'])]).route({ ...env.ctx(), job: newOwner! }, t);
    expect(ok).toMatchObject({ status: 'SUCCEEDED', reason: 'ADOPTED' });
    const again = await new AgentRouter([fx('claude', ['success'])]).route({ ...env.ctx(), job: newOwner! }, t);
    expect(again).toMatchObject({ status: 'SUCCEEDED', reason: 'RESUMED_FROM_CHECKPOINT', artifactId: ok.artifactId });
    expect(artifactCount(env)).toBe(1);
  });

  it('A1-T09 C2-20 resume from neutral checkpoint: validated artifact reused, no provider call (new router + reopened DB)', async () => {
    const t = task();
    const first = await new AgentRouter([fx('claude', ['success'])]).route(env.ctx(), t);
    expect(first.status).toBe('SUCCEEDED');
    env.reopen(); // new process: only the DB checkpoint survives, no chat history
    const c2 = fx('codex', ['success']);
    const res = await new AgentRouter([c2]).route(env.ctx(), { ...t });
    expect(res).toMatchObject({ status: 'SUCCEEDED', reason: 'RESUMED_FROM_CHECKPOINT', artifactId: first.artifactId, sha256: first.sha256, provider: 'claude' });
    expect(c2.calls).toBe(0);
    expect(attempts(env, t.taskId).length).toBe(1);
  });

  it('A1-T09 C2-21 tampered adopted artifact is not trusted on resume (redone, new artifact)', async () => {
    const t = task();
    const first = await new AgentRouter([fx('claude', ['success'])]).route(env.ctx(), t);
    const ref = env.store.get(env.db, env.s, first.artifactId!);
    fs.writeFileSync(path.join(env.store.channelRoot(env.s), ...ref.relPath.split('/')), '{"tampered":true}');
    const c2 = fx('claude', ['success']);
    const res = await new AgentRouter([c2]).route(env.ctx(), t);
    expect(res.reason).not.toBe('RESUMED_FROM_CHECKPOINT');
    expect(res).toMatchObject({ status: 'SUCCEEDED', reason: 'ADOPTED' });
    expect(c2.calls).toBe(1);
    expect(res.artifactId).not.toBe(first.artifactId);
    expect(readArtifactJson(res.artifactId!)).toMatchObject({ taskId: t.taskId });
  });

  it('A1-T09 C2-22 same taskId with different content is refused (immutable task)', async () => {
    const c = fx('claude', ['success']);
    const r = new AgentRouter([c]);
    const t = task();
    await r.route(env.ctx(), t);
    const res = await r.route(env.ctx(), { ...t, stage: 'changed' });
    expect(res.status).toBe('BLOCKED');
    expect(res.reason).toMatch(/^TASK_DIGEST_CHANGED/);
    expect(c.calls).toBe(1);
  });

  // Production validateTask THROWS a typed AppError (the caller turns it into a job state) instead of returning BLOCKED.
  it('A1-T09 C2-23 invalid task envelopes rejected before dispatch', async () => {
    const c = fx('claude', ['success']);
    const r = new AgentRouter([c]);
    const base = task();
    const bad: Array<[string, unknown, string]> = [
      ['non-allowlisted tool', { ...base, permittedTools: ['composio_youtube_upload'] }, 'VALIDATION_FAILED'],
      ['shell tool', { ...base, permittedTools: ['Bash'] }, 'VALIDATION_FAILED'],
      ['traversal output path', { ...base, expectedOutput: { ...base.expectedOutput, file: '../../etc/passwd' } }, 'VALIDATION_FAILED'],
      ['absolute output path', { ...base, expectedOutput: { ...base.expectedOutput, file: 'C:/Windows/x.json' } }, 'VALIDATION_FAILED'],
      ['bad channel id', { ...base, channelId: 'bad id!' }, 'VALIDATION_FAILED'],
      ['maxAttempts too high', { ...base, maxAttempts: 100 }, 'VALIDATION_FAILED'],
      ['non-zero budget', { ...base, budget: { reservationId: 'bud-x', maxUsd: 1 } }, 'VALIDATION_FAILED'],
      ['unknown key', { ...base, shell: 'cmd.exe' }, 'VALIDATION_FAILED'],
      ['other channel scope', { ...base, channelId: 'other-channel' }, 'SCOPE_VIOLATION'],
      ['other workspace scope', { ...base, workspaceId: 'ws-other' }, 'SCOPE_VIOLATION'],
    ];
    for (const [why, t, code] of bad) await expect(r.route(env.ctx(), t), why).rejects.toMatchObject({ code });
    // an input whose bytes do not match its declared hash is rejected before any dispatch, too
    fs.mkdirSync(path.join(env.store.channelRoot(env.s), 'content-1', 'v1'), { recursive: true });
    fs.writeFileSync(path.join(env.store.channelRoot(env.s), 'content-1', 'v1', 'brief.json'), '{"brief":1}');
    await expect(r.route(env.ctx(), { ...base, inputs: [{ ref: 'content-1/v1/brief.json', sha256: 'a'.repeat(64), bytes: 11 }] })).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(c.calls).toBe(0);
    expect(env.db.get<{ n: number }>('SELECT count(*) AS n FROM agent_attempts')!.n).toBe(0);
    expect(fs.existsSync(path.join(env.store.channelRoot(env.s), '_attempts'))).toBe(false);
  });

  // Production returns BLOCKED/ATTEMPT_BUDGET_EXHAUSTED (spike: WAITING_AGENT) when the global budget stops the loop.
  it('A1-T09 C2-24 global maxAttempts bounds total work across providers', async () => {
    const c = fx('claude', ['transient']);
    const a = fx('antigravity', ['transient']);
    const x = fx('codex', ['success']);
    const t = task({ maxAttempts: 4 });
    const res = await new AgentRouter([c, a, x]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'BLOCKED', attempts: 4 });
    expect(res.reason).toBe('ATTEMPT_BUDGET_EXHAUSTED (4/4)');
    expect(attempts(env, t.taskId).map((r) => r.provider)).toEqual(['claude', 'claude', 'claude', 'antigravity']);
    expect(x.calls).toBe(0); // would have succeeded: budget, not luck, stopped the work
  });

  it('A1-T09 C2-25 role capability filters providers before preference order', async () => {
    const c = fx('claude', ['success'], { roles: ['research'] });
    const a = fx('antigravity', ['success']);
    const res = await new AgentRouter([c, a]).route(env.ctx(), task());
    expect(res.provider).toBe('antigravity');
    expect(c.calls).toBe(0);
  });

  it('A1-T09 C2-26 containment rejects traversal (isInsideReal / resolveForRead)', () => {
    const root = env.store.channelRoot(env.s);
    fs.writeFileSync(path.join(root, 'a.json'), '{}');
    fs.writeFileSync(path.join(env.dir, 'x.json'), '{}');
    expect(isInsideReal(root, path.join(root, 'a.json'))).toBe(true);
    expect(isInsideReal(root, path.join(root, '..', '..', '..', 'x.json'))).toBe(false);
    expect(env.store.isInside(path.join(env.dir, 'x.json'))).toBe(false);
    expect(() => resolveForRead(root, '../../../x.json')).toThrow(expect.objectContaining({ code: 'PATH_ESCAPE' }));
    expect(() => resolveForRead(root, 'a.json')).not.toThrow();
  });

  it('A1-T09 C2-27 (F-01) refusal is sticky: re-routing later (new router, reopened DB) never dispatches to an alternate', async () => {
    const a = fx('antigravity', ['success']);
    const t = task();
    expect((await new AgentRouter([fx('claude', ['policy']), a]).route(env.ctx(), t)).status).toBe('WAITING_HUMAN');
    env.reopen();
    // later call: claude now not ready -> without stickiness antigravity would run the refused task
    const r2 = new AgentRouter([new WrappedProvider(fx('claude', ['success']), { ready: false }), a]);
    const res = await r2.route(env.ctx(), t);
    expect(res.status).toBe('WAITING_HUMAN');
    expect(res.reason).toMatch(/^STICKY/);
    expect(a.calls).toBe(0);
    // crash between the attempt row and the TERMINAL marker: stickiness is re-derived from attempt history
    env.db.run(`UPDATE checkpoints SET phase = 'DISPATCHED', terminal_status = NULL, terminal_reason = NULL WHERE task_id = ?`, [t.taskId]);
    const res2 = await r2.route(env.ctx(), t);
    expect(res2).toMatchObject({ status: 'WAITING_HUMAN', reason: 'STICKY: POLICY_REFUSAL', errorClass: 'POLICY_REFUSAL' });
    expect(a.calls).toBe(0);
    expect(checkpoint(env, t.taskId)).toMatchObject({ phase: 'TERMINAL', terminal_status: 'WAITING_HUMAN' });
    // Production differs from the spike: a POLICY_REFUSAL can never be cleared, not even by the owner.
    expect(() => resolvePermission(env.db, env.clock, owner(), env.s, t.taskId)).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    expect((await r2.route(env.ctx(), t)).status).toBe('WAITING_HUMAN');
    expect(a.calls).toBe(0);
  });

  it('A1-T09 C2-27b (F-01) PERMISSION_DENIED cleared only by the owner, then re-routes', async () => {
    const a = fx('antigravity', ['success']);
    const t = task();
    expect((await new AgentRouter([fx('claude', ['permission']), a]).route(env.ctx(), t)).status).toBe('WAITING_HUMAN');
    const r2 = new AgentRouter([new WrappedProvider(fx('claude', ['success']), { ready: false }), a]);
    expect((await r2.route(env.ctx(), t)).status).toBe('WAITING_HUMAN');
    expect(a.calls).toBe(0);
    resolvePermission(env.db, env.clock, owner(), env.s, t.taskId);
    const res = await r2.route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'SUCCEEDED', provider: 'antigravity' });
    expect(a.calls).toBe(1);
  });

  it('A1-T09 C2-28 (F-02) late output from a superseded attempt is never adopted (per-attempt dirs)', { timeout: 30_000 }, async () => {
    // attempt 1 fails but leaves a detached writer that drops a VALID "STALE" output ~600 ms later; attempts 2/3 claim
    // success without writing anything and only finish after the stale write landed.
    const c = new WrappedProvider(fx('claude', ['late-writer', 'escape']), { before: (i) => (i.providerAttemptIndex > 0 ? sleep(1000) : undefined) });
    const t = task({ providerPreferences: ['claude'], maxAttempts: 3 });
    const res = await new AgentRouter([c]).route(env.ctx(), t);
    expect(attempts(env, t.taskId).map((r) => r.error_class)).toEqual(['TRANSIENT_NETWORK', 'INVALID_OUTPUT', 'INVALID_OUTPUT']);
    expect(res.status).not.toBe('SUCCEEDED');
    expect(res.artifactId).toBeNull();
    expect(artifactCount(env)).toBe(0);
    // non-vacuous: the stale writer really wrote a schema-valid output, but only into attempt 1's (superseded) dir
    const stale = filesContaining(env.store.channelRoot(env.s), 'STALE late output');
    expect(stale.length).toBeGreaterThan(0);
    for (const f of stale) expect(path.relative(attemptDir(env, t.taskId, 2), f).startsWith('..')).toBe(true);
  });

  it('A1-T09 C2-29 (F-03) maxAttempts is durable across route() calls, router instances and DB reopen', async () => {
    const c = fx('claude', ['transient']);
    const t = task({ providerPreferences: ['claude'], maxAttempts: 2 });
    const r = new AgentRouter([c]);
    const r1 = await r.route(env.ctx(), t);
    await r.route(env.ctx(), t);
    await r.route(env.ctx(), t);
    expect(c.calls).toBe(2);
    expect(r1).toMatchObject({ status: 'BLOCKED', reason: 'ATTEMPT_BUDGET_EXHAUSTED (2/2)' });
    env.reopen();
    const c2 = fx('claude', ['success']);
    const res = await new AgentRouter([c2]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'BLOCKED', reason: 'ATTEMPT_BUDGET_EXHAUSTED (2/2)' });
    expect(c2.calls).toBe(0);
    expect(attempts(env, t.taskId).length).toBe(2);
  });

  (LINK_ERR ? it.skip : it)(
    `A1-T09 C2-30 (F-06) output reached through a junction/symlink outside the attempt dir is rejected${LINK_ERR ? ` NOT_RUN: ${LINK_ERR}` : ''}`,
    async () => {
      const t = task({ providerPreferences: ['claude'] });
      const res = await new AgentRouter([fx('claude', ['junction-escape'])]).route(env.ctx(), t);
      expect(res.artifactId).toBeNull();
      expect(res.status).not.toBe('SUCCEEDED');
      expect(attempts(env, t.taskId).map((r) => r.error_class)).toEqual(['INVALID_OUTPUT', 'INVALID_OUTPUT']);
      // non-vacuous: the agent really created a link whose target holds a schema-valid output outside the attempt dir
      // (the fixture creates its target next to the per-task dir: <channel>/_attempts/outside-*)
      const attemptsBase = path.dirname(attemptsRoot(env, t.taskId));
      const outside = fs.readdirSync(attemptsBase).filter((d) => d.startsWith('outside-'));
      expect(outside.length).toBe(2);
      const planted = JSON.parse(fs.readFileSync(path.join(attemptsBase, outside[0]!, 'result.json'), 'utf8'));
      expect(ScriptSchema.safeParse(planted).success && planted.channelId === env.s.ch).toBe(true);
      expect(artifactCount(env)).toBe(0);
    },
  );
});

describe('A1-T09 router: providers, capability, circuits and owner controls', () => {
  it('A1-T09 each fixture provider (claude, antigravity, codex) can serve a task alone', async () => {
    for (const p of ['claude', 'antigravity', 'codex'] as const) {
      const all = { claude: fx('claude', ['success']), antigravity: fx('antigravity', ['success']), codex: fx('codex', ['success']) };
      const t = task({ providerPreferences: [p] });
      const res = await new AgentRouter(Object.values(all)).route(env.ctx(), t);
      expect(res).toMatchObject({ status: 'SUCCEEDED', provider: p });
      expect(Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v.calls]))).toEqual({ claude: 0, antigravity: 0, codex: 0, [p]: 1 });
      expect(attempts(env, t.taskId).map((r) => r.provider)).toEqual([p]);
      expect(JSON.parse(attempts(env, t.taskId)[0]!.usage_json)).toMatchObject({ label: 'FIXTURE', status: 'REPORTED', costUsd: 0 });
    }
  });

  it('A1-T09 preference order is the task order, not the registration order', async () => {
    const c = fx('claude', ['success']);
    const x = fx('codex', ['success']);
    const res = await new AgentRouter([c, fx('antigravity', ['success']), x]).route(env.ctx(), task({ providerPreferences: ['codex', 'claude'] }));
    expect(res.provider).toBe('codex');
    expect(c.calls).toBe(0);
  });

  it('A1-T09 capability-first: research role is routed only to research-capable providers, research schema adopted', async () => {
    const c = fx('claude', ['success'], { roles: ['script'] });
    const a = fx('antigravity', ['success'], { roles: ['research'] });
    const t = task({ role: 'research', stage: 'research', expectedOutput: { schemaId: 'wr.research-notes/1', file: 'out/result.json', maxBytes: 200_000 } });
    const res = await new AgentRouter([c, a]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'SUCCEEDED', provider: 'antigravity' });
    expect(c.calls).toBe(0);
    expect(env.store.get(env.db, env.s, res.artifactId!).kind).toBe('research');
    // no provider with the capability: nothing is dispatched, even though they are ready and $0-eligible
    const none = await new AgentRouter([fx('claude', ['success'], { roles: ['script'] })]).route(env.ctx(), task({ role: 'review', stage: 'review' }));
    expect(none).toMatchObject({ status: 'WAITING_AGENT', reason: 'NO_PROVIDER_AVAILABLE', attempts: 0 });
  });

  it('A1-T09 AUTH circuit persisted in provider_state; still open after new router AND DB reopen; owner-only reconnect', async () => {
    const t1 = task();
    expect((await new AgentRouter([fx('claude', ['auth']), fx('antigravity', ['success'])]).route(env.ctx(), t1)).provider).toBe('antigravity');
    expect(providerRow(env, 'claude')).toMatchObject({ circuit: 'OPEN', reason: 'AUTH_REQUIRED', cooldown_until: null });
    // new router instance in the same process
    const c2 = fx('claude', ['success']);
    expect((await new AgentRouter([c2, fx('antigravity', ['success'])]).route(env.ctx(), task())).provider).toBe('antigravity');
    expect(c2.calls).toBe(0);
    // simulated process restart, far in the future: AUTH has no cooldown
    env.reopen();
    env.clock.advance(30 * 24 * 3_600_000);
    const c3 = fx('claude', ['success']);
    expect((await new AgentRouter([c3, fx('antigravity', ['success'])]).route(env.ctx(), task())).provider).toBe('antigravity');
    expect(c3.calls).toBe(0);
    // non-owners cannot reconnect (including a forged object that merely looks like an owner)
    for (const p of [agentPrincipal(), mcpPrincipal(), workerPrincipal('w-1'), systemPrincipal(), { kind: 'owner', id: 'forged' } as Principal]) {
      expect(() => reconnectProvider(env.db, env.clock, p, env.s.ws, 'claude')).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    }
    expect(providerRow(env, 'claude')?.circuit).toBe('OPEN');
    reconnectProvider(env.db, env.clock, owner(), env.s.ws, 'claude');
    expect(providerRow(env, 'claude')?.circuit).toBe('CLOSED');
    const c4 = fx('claude', ['success']);
    expect((await new AgentRouter([c4, fx('antigravity', ['success'])]).route(env.ctx(), task())).provider).toBe('claude');
    expect(c4.calls).toBe(1);
  });

  it('A1-T09 quota circuit: cooldown persisted across reopen; skipped before expiry, dispatched exactly at expiry', async () => {
    await new AgentRouter([fx('claude', ['quota']), fx('antigravity', ['success'])]).route(env.ctx(), task());
    const opened = env.clock.nowMs();
    expect(providerRow(env, 'claude')).toMatchObject({ circuit: 'OPEN', reason: 'QUOTA_EXHAUSTED', cooldown_until: new Date(opened + LIMITS.quotaCooldownMs).toISOString() });
    env.reopen();
    env.clock.set(new Date(opened + LIMITS.quotaCooldownMs - 1).toISOString());
    const c = fx('claude', ['success']);
    const r = new AgentRouter([c, fx('antigravity', ['success'])]);
    expect((await r.route(env.ctx(), task())).provider).toBe('antigravity');
    expect(c.calls).toBe(0);
    env.clock.set(new Date(opened + LIMITS.quotaCooldownMs).toISOString());
    expect((await r.route(env.ctx(), task())).provider).toBe('claude');
    expect(c.calls).toBe(1);
  });

  it('A1-T09 rate-limit circuit: short cooldown (rateCooldownMs), then provider is used again', async () => {
    await new AgentRouter([fx('claude', ['rate']), fx('antigravity', ['success'])]).route(env.ctx(), task());
    const opened = env.clock.nowMs();
    expect(providerRow(env, 'claude')).toMatchObject({ circuit: 'OPEN', reason: 'RATE_LIMIT', cooldown_until: new Date(opened + LIMITS.rateCooldownMs).toISOString() });
    expect(LIMITS.rateCooldownMs).toBeLessThan(LIMITS.quotaCooldownMs);
    const c = fx('claude', ['success']);
    const r = new AgentRouter([c, fx('antigravity', ['success'])]);
    env.clock.advance(LIMITS.rateCooldownMs - 1);
    expect((await r.route(env.ctx(), task())).provider).toBe('antigravity');
    env.clock.advance(1);
    expect((await r.route(env.ctx(), task())).provider).toBe('claude');
  });

  it('A1-T09 unknown error is sticky BLOCKED across router instances and reopen (no re-dispatch)', async () => {
    const t = task();
    await new AgentRouter([fx('claude', ['weird']), fx('antigravity', ['success'])]).route(env.ctx(), t);
    env.reopen();
    const c = fx('claude', ['success']);
    const a = fx('antigravity', ['success']);
    const res = await new AgentRouter([c, a]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'BLOCKED', reason: 'STICKY: UNKNOWN_ERROR_NEEDS_DIAGNOSIS' });
    expect(c.calls + a.calls).toBe(0);
  });

  it('A1-T09 policy refusal sticky after reopen: no fallback, no resolvePermission by anyone', async () => {
    const t = task();
    await new AgentRouter([fx('claude', ['policy'])]).route(env.ctx(), t);
    env.reopen();
    for (const p of [owner(), agentPrincipal(), mcpPrincipal()]) {
      expect(() => resolvePermission(env.db, env.clock, p, env.s, t.taskId)).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    }
    const ps = [fx('claude', ['success']), fx('antigravity', ['success']), fx('codex', ['success'])];
    const res = await new AgentRouter(ps).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'WAITING_HUMAN' });
    expect(ps.map((p) => p.calls)).toEqual([0, 0, 0]);
  });

  it('A1-T09 resolvePermission: owner only; CONFLICT when the task is not waiting for a human', async () => {
    const t = task();
    await new AgentRouter([fx('claude', ['permission'])]).route(env.ctx(), t);
    for (const p of [agentPrincipal(), mcpPrincipal(), workerPrincipal('w-1'), systemPrincipal(), { kind: 'owner', id: 'forged' } as Principal, null]) {
      expect(() => resolvePermission(env.db, env.clock, p as Principal, env.s, t.taskId)).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    }
    expect(checkpoint(env, t.taskId)?.terminal_status).toBe('WAITING_HUMAN'); // nothing changed
    const done = task();
    await new AgentRouter([fx('claude', ['success'])]).route(env.ctx(), done);
    expect(() => resolvePermission(env.db, env.clock, owner(), env.s, done.taskId)).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
    expect(() => resolvePermission(env.db, env.clock, owner(), env.s, 'never-routed')).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
  });

  it('A1-T09 clearing a permission refusal only clears history up to that point (a later refusal is sticky again)', async () => {
    const t = task({ providerPreferences: ['claude'] });
    await new AgentRouter([fx('claude', ['permission'])]).route(env.ctx(), t);
    resolvePermission(env.db, env.clock, owner(), env.s, t.taskId);
    const c = fx('claude', ['permission']);
    const res = await new AgentRouter([c, fx('antigravity', ['success'])]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'WAITING_HUMAN', errorClass: 'PERMISSION_DENIED' });
    expect(c.calls).toBe(1);
    expect(attempts(env, t.taskId).length).toBe(2);
  });

  it('A1-T09 durable attempt budget counts attempts from earlier routes across providers', async () => {
    const t = task({ maxAttempts: 3, providerPreferences: ['claude', 'antigravity'] });
    // first route: claude rate-limited (1 attempt), antigravity quota (2nd attempt) -> WAITING_AGENT
    expect((await new AgentRouter([fx('claude', ['rate']), fx('antigravity', ['quota'])]).route(env.ctx(), t)).status).toBe('WAITING_AGENT');
    env.reopen();
    env.clock.advance(LIMITS.quotaCooldownMs); // both circuits closed again
    const c = fx('claude', ['transient']);
    const a = fx('antigravity', ['success']);
    const res = await new AgentRouter([c, a]).route(env.ctx(), t);
    expect(res).toMatchObject({ status: 'BLOCKED', reason: 'ATTEMPT_BUDGET_EXHAUSTED (3/3)' });
    expect(c.calls).toBe(1); // only one attempt was left in the durable budget
    expect(a.calls).toBe(0);
  });
});
