import type { ProviderId, Usage } from '@wr/contracts';
import type { Db } from '@wr/storage';
import type { Clock } from './clock.ts';
import { newId } from './clock.ts';

export type BillingMode = 'ELIGIBLE_SUBSCRIPTION' | 'METERED' | 'UNKNOWN';

/** $0 gate (CR-05): only a verified subscription mode is eligible. METERED and UNKNOWN are never dispatched. */
export function billingEligible(mode: BillingMode): boolean {
  return mode === 'ELIGIBLE_SUBSCRIPTION';
}

export function isDispatchHalted(db: Db, ws: string): boolean {
  const r = db.get<{ value_json: string }>(`SELECT value_json FROM settings WHERE workspace_id = ? AND key = 'dispatch_halted'`, [ws]);
  return r ? JSON.parse(r.value_json) === true : false;
}

export function raiseAlert(db: Db, clock: Clock, ws: string, kind: string, message: string): void {
  db.run('INSERT INTO alerts(workspace_id, id, kind, message, created_at) VALUES (?,?,?,?,?)', [ws, newId('alert'), kind, message, clock.nowIso()]);
}

/**
 * Post-call usage is DETECTION, not prevention. A reported charge > $0 persists a VIOLATION, raises an alert and halts
 * all further dispatch for the workspace until the owner clears it. UNKNOWN usage is recorded as UNKNOWN, never as $0.
 */
export function recordUsage(db: Db, clock: Clock, ws: string, provider: ProviderId, taskId: string, usage: Usage): { violation: boolean } {
  const now = clock.nowIso();
  db.run('INSERT INTO budget_ledger(workspace_id, id, provider, kind, usage_status, amount_usd, task_id, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [
    ws, newId('use'), provider, 'REPORTED', usage.status, usage.costUsd, taskId, usage.status === 'UNKNOWN' ? `usage unknown: ${usage.reason ?? ''}` : 'reported by provider', now,
  ]);
  if (usage.status === 'REPORTED' && (usage.costUsd ?? 0) > 0) {
    db.run('INSERT INTO budget_ledger(workspace_id, id, provider, kind, usage_status, amount_usd, task_id, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [
      ws, newId('viol'), provider, 'VIOLATION', 'REPORTED', usage.costUsd, taskId, 'reported cost above the $0 budget (already incurred; dispatch halted)', now,
    ]);
    db.run(`INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES (?, 'dispatch_halted', 'true', ?) ON CONFLICT(workspace_id, key) DO UPDATE SET value_json = 'true', updated_at = excluded.updated_at`, [ws, now]);
    raiseAlert(db, clock, ws, 'BUDGET_VIOLATION', `Provider ${provider} reported $${usage.costUsd} for task ${taskId}. Dispatch halted.`);
    return { violation: true };
  }
  return { violation: false };
}

export function budgetSummary(db: Db, ws: string) {
  const rows = db.all<{ kind: string; usage_status: string; n: number; usd: number | null }>(
    'SELECT kind, usage_status, count(*) AS n, sum(amount_usd) AS usd FROM budget_ledger WHERE workspace_id = ? GROUP BY kind, usage_status',
    [ws],
  );
  return { budgetUsd: 0, dispatchHalted: isDispatchHalted(db, ws), entries: rows.map((r) => ({ kind: r.kind, usageStatus: r.usage_status, count: Number(r.n), reportedUsd: r.usd })) };
}
