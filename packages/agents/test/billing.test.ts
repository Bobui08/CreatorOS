// A1-T11 Billing ($0 guard, CR-05). Pre-dispatch eligibility is prevention; a post-call reported charge is detection
// and must halt all further dispatch, persist a VIOLATION and an alert, and never be retried. UNKNOWN usage is recorded
// as UNKNOWN, never as $0. Only the FIXTURE fake agent is spawned.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ProviderId } from '@wr/contracts';
import { budgetSummary, isDispatchHalted, type Principal } from '@wr/core';
import { AgentRouter, FixtureProvider } from '../src/index.ts';
import { attempts, setupEnv, task, WrappedProvider, type Env } from './helpers.ts';

const fx = (id: ProviderId, behaviors: string[], o: ConstructorParameters<typeof FixtureProvider>[2] = {}) => new FixtureProvider(id, behaviors, o);
let env: Env;
beforeEach(() => {
  env = setupEnv();
});
afterEach(() => env.cleanup());

const ledger = () =>
  env.db.all<{ kind: string; usage_status: string; amount_usd: number | null; provider: string }>(
    'SELECT kind, usage_status, amount_usd, provider FROM budget_ledger WHERE workspace_id = ? ORDER BY created_at, kind',
    [env.s.ws],
  );
const alerts = () => env.db.all<{ kind: string; acknowledged_at: string | null }>('SELECT kind, acknowledged_at FROM alerts WHERE workspace_id = ?', [env.s.ws]);

describe('A1-T11 billing / $0 guard', () => {
  it('A1-T11-01 METERED and UNKNOWN billing modes are refused before any process is spawned', async () => {
    for (const billing of ['METERED', 'UNKNOWN'] as const) {
      const p = new WrappedProvider(fx('claude', ['success'], { billing }));
      const r = await new AgentRouter([p]).route(env.ctx(), task({ providerPreferences: ['claude'] }));
      expect(r.status).toBe('BLOCKED');
      expect(r.reason).toMatch(/^COST_NOT_AUTHORIZED/);
      expect(p.calls).toBe(0);
    }
    expect(isDispatchHalted(env.db, env.s.ws)).toBe(false);
  });

  it('A1-T11-02 a reported charge > $0 persists a VIOLATION + alert, halts dispatch, adopts nothing and never falls back or retries', async () => {
    const c = new WrappedProvider(fx('claude', ['cost']));
    const a = new WrappedProvider(fx('antigravity', ['success']));
    const t = task({ providerPreferences: ['claude', 'antigravity'] });
    const r = await new AgentRouter([c, a]).route(env.ctx(), t);
    expect(r.status).toBe('BLOCKED');
    expect(r.reason).toMatch(/^COST_NOT_AUTHORIZED: provider reported a charge/);
    expect(c.calls).toBe(1);
    expect(a.calls).toBe(0); // no fallback after a cost violation
    expect(env.db.get('SELECT 1 AS x FROM artifacts WHERE workspace_id = ?', [env.s.ws])).toBeUndefined();
    const v = ledger().filter((l) => l.kind === 'VIOLATION');
    expect(v).toEqual([{ kind: 'VIOLATION', usage_status: 'REPORTED', amount_usd: 0.42, provider: 'claude' }]);
    expect(alerts()).toEqual([{ kind: 'BUDGET_VIOLATION', acknowledged_at: null }]);
    expect(isDispatchHalted(env.db, env.s.ws)).toBe(true);
    expect(budgetSummary(env.db, env.s.ws).dispatchHalted).toBe(true);

    // The halt is durable: after a "restart" a different, eligible task is not dispatched to anyone.
    env.reopen();
    const a2 = new WrappedProvider(fx('antigravity', ['success']));
    const r2 = await new AgentRouter([a2]).route(env.ctx(), task({ providerPreferences: ['antigravity'] }));
    expect(r2.status).toBe('BLOCKED');
    expect(r2.reason).toMatch(/dispatch halted after a budget violation/);
    expect(a2.calls).toBe(0);
    expect(attempts(env, t.taskId).length).toBe(1);
  });

  it('A1-T11-03 UNKNOWN usage is recorded as UNKNOWN (never $0), does not halt, and the output is still validated', async () => {
    const c = new WrappedProvider(fx('claude', ['unknown-usage']));
    const r = await new AgentRouter([c]).route(env.ctx(), task({ providerPreferences: ['claude'] }));
    expect(r.status).toBe('SUCCEEDED');
    const rows = ledger();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: 'REPORTED', usage_status: 'UNKNOWN', amount_usd: null });
    expect(isDispatchHalted(env.db, env.s.ws)).toBe(false);
    expect(budgetSummary(env.db, env.s.ws).entries).toEqual([{ kind: 'REPORTED', usageStatus: 'UNKNOWN', count: 1, reportedUsd: null }]);
  });

  it('A1-T11-04 only the owner can clear a budget halt (service), and clearing acknowledges the alert', async () => {
    const { newService } = await import('../../../tests/integration/helpers.ts');
    const { svc } = newService();
    const ws = svc.workspaceId;
    svc.db.run(`INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES (?, 'dispatch_halted', 'true', ?)`, [ws, '2026-12-07T12:00:00.000Z']);
    svc.db.run(`INSERT INTO alerts(workspace_id, id, kind, message, created_at) VALUES (?, 'alert-1', 'BUDGET_VIOLATION', 'x', ?)`, [ws, '2026-12-07T12:00:00.000Z']);
    const forged = { kind: 'owner', id: 'owner' } as Principal;
    expect(() => svc.clearDispatchHalt(forged, 'please')).toThrow(/requires the authenticated owner/);
    expect(isDispatchHalted(svc.db, ws)).toBe(true);
    svc.clearDispatchHalt(svc.ownerPrincipal(), 'owner reviewed the charge');
    expect(isDispatchHalted(svc.db, ws)).toBe(false);
    expect(svc.db.get<{ a: string | null }>(`SELECT acknowledged_at AS a FROM alerts WHERE workspace_id = ? AND id = 'alert-1'`, [ws])!.a).not.toBeNull();
    svc.close();
  });
  it('A1-T11-05 (review R-06) a charge reported to a worker that lost its lease is still recorded: VIOLATION, alert, halt, attempt row; nothing adopted', async () => {
    // The worker's fence goes stale while the agent runs (another worker took the job over).
    const c = new WrappedProvider(fx('claude', ['cost']), { after: () => void env.db.run('UPDATE jobs SET fence = fence + 1 WHERE id = ?', [env.job.id]) });
    const t = task({ providerPreferences: ['claude'] });
    await expect(new AgentRouter([c]).route(env.ctx(), t)).rejects.toMatchObject({ code: 'STALE_FENCE' });
    expect(c.calls).toBe(1);
    expect(ledger().filter((l) => l.kind === 'VIOLATION')).toEqual([{ kind: 'VIOLATION', usage_status: 'REPORTED', amount_usd: 0.42, provider: 'claude' }]);
    expect(alerts()).toEqual([{ kind: 'BUDGET_VIOLATION', acknowledged_at: null }]);
    expect(isDispatchHalted(env.db, env.s.ws)).toBe(true);
    const rows = attempts(env, t.taskId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ provider: 'claude', outcome: 'STALE_FENCE' });
    expect(env.db.get('SELECT 1 AS x FROM artifacts WHERE workspace_id = ?', [env.s.ws])).toBeUndefined();
  });
  it('A1-T11-06 (re-review N-4 / D-4) a late refusal from a worker that lost its lease: POLICY_REFUSAL stays sticky, PERMISSION_DENIED does not', async () => {
    const steal = { after: () => void env.db.run('UPDATE jobs SET fence = fence + 1 WHERE id = ?', [env.job.id]) };
    const fence = () => Number(env.db.get<{ fence: number }>('SELECT fence FROM jobs WHERE id = ?', [env.job.id])!.fence);
    const tp = task({ providerPreferences: ['claude', 'antigravity'] });
    await expect(new AgentRouter([new WrappedProvider(fx('claude', ['policy']), steal)]).route(env.ctx(), tp)).rejects.toMatchObject({ code: 'STALE_FENCE' });
    const alt = new WrappedProvider(fx('antigravity', ['success']));
    const r1 = await new AgentRouter([fx('claude', ['success']), alt]).route({ ...env.ctx(), job: { ...env.job, fence: fence() } }, tp);
    expect(r1).toMatchObject({ status: 'WAITING_HUMAN', errorClass: 'POLICY_REFUSAL' });
    expect(alt.calls).toBe(0); // no provider shopping after a policy refusal
    const td = task({ providerPreferences: ['claude'] });
    await expect(new AgentRouter([new WrappedProvider(fx('claude', ['permission']), steal)]).route({ ...env.ctx(), job: { ...env.job, fence: fence() } }, td)).rejects.toMatchObject({ code: 'STALE_FENCE' });
    expect(attempts(env, td.taskId)).toMatchObject([{ error_class: 'PERMISSION_DENIED', outcome: 'STALE_FENCE' }]);
    const r2 = await new AgentRouter([fx('claude', ['success'])]).route({ ...env.ctx(), job: { ...env.job, fence: fence() } }, td);
    expect(r2).toMatchObject({ status: 'SUCCEEDED', reason: 'ADOPTED' });
  });
});
