import { randomBytes } from 'node:crypto';
import type { Platform } from '@wr/contracts';
import type { Clock } from '@wr/core';
import type { Db, Scope } from '@wr/storage';

/**
 * SIMULATED remote platform (A1 only; no network). Deliberately NON-idempotent (CR-07): every upload call that reaches
 * the "server" inserts a new remote object, so a blind retry really creates a duplicate. Objects become searchable only
 * after `visibilityDelayMs` (delayed readback). Fault plans are per platform and indexed by the durable call count
 * for the marker, so scenarios replay across restarts.
 */
export type Fault = 'ok' | 'transient-before-send' | 'ambiguous-after-create' | 'auth' | 'wrong-schedule';
export class TransientBeforeSend extends Error {
  readonly definitelyNotSent = true;
}
export class AmbiguousOutcome extends Error {
  readonly maybeCreated = true;
  /** A5: remote id already known when the ambiguity happened (e.g. Facebook upload session video_id). */
  readonly remoteId: string | null;
  constructor(message: string, remoteId: string | null = null) {
    super(message);
    this.remoteId = remoteId;
  }
}
export class SimAuthError extends Error {}
/** A5: the platform definitely refused before creating anything (e.g. quota exceeded); never retried automatically. */
export class DefiniteRefusal extends Error {}

/** What the A1 publisher needs from a platform: the simulator and the A5 adapter bridge both implement it. */
export interface PublishPlatform {
  readonly visibilityDelayMs: number;
  /** A5: false when the platform cannot prove absence by marker search (then reconcile never concludes "safe to retry"). */
  readonly canSearchByMarker?: boolean;
  /**
   * A5.R1 CR-A5-15: true only when "no object found by marker after the window" PROVES there was no remote effect (the A1
   * simulator). Real platforms never prove absence that way, so reconcile then holds for the owner instead of retrying.
   */
  readonly absenceProvesNoEffect?: boolean;
  upload(platform: Platform, s: Scope, accountId: string, marker: string, scheduledFor: string | null): { remoteId: string };
  getById(platform: Platform, remoteId: string): RemoteObject | null;
  searchByMarker(platform: Platform, s: Scope, accountId: string, marker: string): RemoteObject[];
}

export interface RemoteObject {
  remoteId: string;
  platform: Platform;
  marker: string | null;
  scheduledFor: string | null;
  status: 'PROCESSING' | 'SCHEDULED' | 'PUBLISHED';
  visible: boolean;
  /** A5: readback contradicts the approval (wrong privacy/account, remote failure). Held, never adopted as success. */
  mismatch?: string | null;
}

export class SimPlatform implements PublishPlatform {
  private readonly db: Db;
  private readonly clock: Clock;
  private readonly faults: Partial<Record<Platform, Fault[]>>;
  readonly visibilityDelayMs: number;
  /** The simulator indexes markers, so absence is provable here (A5 review P1-2: must be explicit, never inferred). */
  readonly canSearchByMarker = true;
  readonly absenceProvesNoEffect = true;
  constructor(db: Db, clock: Clock, opts: { faults?: Partial<Record<Platform, Fault[]>>; visibilityDelayMs?: number } = {}) {
    this.db = db;
    this.clock = clock;
    this.faults = opts.faults ?? {};
    this.visibilityDelayMs = opts.visibilityDelayMs ?? 0;
  }
  private nextFault(platform: Platform, marker: string): Fault {
    const row = this.db.get<{ calls: number }>('SELECT calls FROM sim_calls WHERE platform = ? AND marker = ?', [platform, marker]);
    const n = row?.calls ?? 0;
    this.db.run('INSERT INTO sim_calls(platform, marker, calls) VALUES (?,?,1) ON CONFLICT(platform, marker) DO UPDATE SET calls = calls + 1', [platform, marker]);
    const plan = this.faults[platform] ?? [];
    return plan[Math.min(n, Math.max(0, plan.length - 1))] ?? 'ok';
  }
  /** One simulated remote upload. NOT idempotent. */
  upload(platform: Platform, s: Scope, accountId: string, marker: string, scheduledFor: string | null): { remoteId: string } {
    const fault = this.nextFault(platform, marker);
    if (fault === 'transient-before-send') throw new TransientBeforeSend('connection refused before request was sent');
    if (fault === 'auth') throw new SimAuthError('auth required');
    const remoteId = `${platform}-${randomBytes(5).toString('hex')}`;
    const sched = fault === 'wrong-schedule' && scheduledFor ? new Date(Date.parse(scheduledFor) + 3600_000).toISOString() : scheduledFor;
    this.db.run(
      'INSERT INTO sim_remote_objects(remote_id, platform, workspace_id, channel_id, account_id, marker, scheduled_for, status, visible_at, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [remoteId, platform, s.ws, s.ch, accountId, marker, sched, sched ? 'SCHEDULED' : 'PUBLISHED', new Date(this.clock.nowMs() + this.visibilityDelayMs).toISOString(), this.clock.nowIso()],
    );
    if (fault === 'ambiguous-after-create') throw new AmbiguousOutcome('timeout after request was sent (object may exist)');
    return { remoteId };
  }
  private row(r: Record<string, string | number | null>): RemoteObject {
    return { remoteId: String(r.remote_id), platform: r.platform as Platform, marker: (r.marker as string) ?? null, scheduledFor: (r.scheduled_for as string) ?? null, status: r.status as RemoteObject['status'], visible: String(r.visible_at) <= this.clock.nowIso() };
  }
  /** Readback by remote id (visible or not: the id came from the API response). */
  getById(platform: Platform, remoteId: string): RemoteObject | null {
    const r = this.db.get<Record<string, string | number | null>>('SELECT * FROM sim_remote_objects WHERE platform = ? AND remote_id = ?', [platform, remoteId]);
    return r ? this.row(r) : null;
  }
  /** Search by marker: only objects past the visibility delay are returned (delayed readback). */
  searchByMarker(platform: Platform, s: Scope, accountId: string, marker: string): RemoteObject[] {
    return this.db
      .all<Record<string, string | number | null>>('SELECT * FROM sim_remote_objects WHERE platform = ? AND workspace_id = ? AND channel_id = ? AND account_id = ? AND marker = ? ORDER BY created_at', [platform, s.ws, s.ch, accountId, marker])
      .map((r) => this.row(r))
      .filter((o) => o.visible);
  }
  /** Ground truth for tests: how many remote objects exist for a marker (including not-yet-visible ones). */
  countObjects(platform: Platform, marker: string): number {
    return Number(this.db.get<{ n: number }>('SELECT count(*) AS n FROM sim_remote_objects WHERE platform = ? AND marker = ?', [platform, marker])!.n);
  }
  remoteSchedules(s: Scope): RemoteObject[] {
    return this.db.all<Record<string, string | number | null>>(`SELECT * FROM sim_remote_objects WHERE workspace_id = ? AND channel_id = ? AND status = 'SCHEDULED'`, [s.ws, s.ch]).map((r) => this.row(r));
  }
}
