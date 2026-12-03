import { randomBytes } from 'node:crypto';
import { AppError, redact, canonicalJson } from '@wr/contracts';
import type { Db } from '@wr/storage';
import type { Clock } from './clock.ts';
import type { Principal } from './auth.ts';

export interface HostState {
  hostId: string;
  activationState: 'ACTIVE' | 'DEACTIVATED' | 'IMPORTED_PENDING_RECONCILE';
  deactivatedAt: string | null;
  deactivationEvidence: string | null;
  emergencyStop: boolean;
  emergencyReason: string | null;
  globalPause: boolean;
  livePublishing: false;
  updatedAt: string;
}

export function ensureHostState(db: Db, clock: Clock, state: HostState['activationState'] = 'ACTIVE'): void {
  db.run(
    `INSERT OR IGNORE INTO host_state(id, host_id, activation_state, emergency_stop, global_pause, live_publishing, updated_at) VALUES (1, ?, ?, 0, 0, 0, ?)`,
    [`host-${randomBytes(6).toString('hex')}`, state, clock.nowIso()],
  );
}

export function getHostState(db: Db): HostState {
  const r = db.get<Record<string, string | number | null>>('SELECT * FROM host_state WHERE id = 1');
  if (!r) throw new AppError('INTERNAL', 'host_state missing (database not initialised)');
  return {
    hostId: String(r.host_id),
    activationState: r.activation_state as HostState['activationState'],
    deactivatedAt: (r.deactivated_at as string) ?? null,
    deactivationEvidence: (r.deactivation_evidence as string) ?? null,
    emergencyStop: r.emergency_stop === 1,
    emergencyReason: (r.emergency_reason as string) ?? null,
    globalPause: r.global_pause === 1,
    livePublishing: false,
    updatedAt: String(r.updated_at),
  };
}

/** Throws unless new side-effecting work may start on this host (kill switch, pause, inactive host). */
export function assertCanStartWork(db: Db, opts: { sideEffect: boolean }): void {
  const h = getHostState(db);
  if (h.emergencyStop) throw new AppError('EMERGENCY_STOP', 'Emergency stop is active; no new work starts', { state: 'EMERGENCY_STOP' });
  if (h.globalPause) throw new AppError('PAUSED', 'System is paused', { state: 'PAUSED' });
  if (opts.sideEffect && h.activationState !== 'ACTIVE') throw new AppError('HOST_INACTIVE', `Host is ${h.activationState}; publishing stays disabled until owner activation after reconcile`, { state: h.activationState });
}

export interface AuditInput {
  ws: string;
  ch: string | null;
  principal: Principal;
  action: string;
  target: string;
  detail?: Record<string, unknown>;
  correlationId: string;
}
/** Append-only audit (DB triggers forbid update/delete). Detail is redacted before persistence. */
export function audit(db: Db, clock: Clock, a: AuditInput): void {
  const detail = a.detail ? JSON.parse(redact(canonicalJson(a.detail))) : {};
  db.run(
    'INSERT INTO audit_events(workspace_id, channel_id, actor, action, target, detail_json, correlation_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
    [a.ws, a.ch, a.principal.kind, a.action, a.target, JSON.stringify(detail), a.correlationId, clock.nowIso()],
  );
}
