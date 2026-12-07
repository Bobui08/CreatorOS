import { AppError, canonicalJson, digest, sha256Hex, PlanBodySchema, AuthorizationScopeSchema, ReleaseSchema, type PlanBody, type Plan, type Authorization, type AuthorizationScope, type Release, type PublishIntent, type PlanSlot, type Platform } from '@wr/contracts';
import type { Db, Scope } from '@wr/storage';
import type { Clock } from './clock.ts';
import { newId } from './clock.ts';
import { isOwner, requireOwner, type OwnerAuthority, type Principal } from './auth.ts';
import { getBrandRevision, getChannel, listAccounts } from './registry.ts';
import { slotToUtc, resolveLocal, wall } from './time.ts';
import { getHostState } from './host.ts';

type R = Record<string, string | number | null>;

/** Validate a plan body against channel timezone rules: DST gaps rejected, overlaps need explicit policy, per-day cap. */
export function validatePlanBody(body: PlanBody): string[] {
  const errs: string[] = [];
  const perDay = new Map<string, number>();
  const ids = new Set<string>();
  for (const s of body.slots) {
    if (ids.has(s.slotId)) errs.push(`duplicate slotId ${s.slotId}`);
    ids.add(s.slotId);
    if (s.localDate < body.window.start || s.localDate > body.window.end) errs.push(`slot ${s.slotId} outside plan window`);
    const t = slotToUtc(s.localDate, s.localTime, body.timezone, s.offsetPolicy);
    if (!t.ok) errs.push(`slot ${s.slotId}: ${t.reason}`);
    perDay.set(s.localDate, (perDay.get(s.localDate) ?? 0) + 1);
  }
  for (const [d, n] of perDay) if (n > body.maxPerDay) errs.push(`${d}: ${n} slots > maxPerDay ${body.maxPerDay}`);
  if (body.window.end < body.window.start) errs.push('window end before start');
  return errs;
}

function rowToPlan(r: R): Plan {
  return {
    workspaceId: String(r.workspace_id),
    channelId: String(r.channel_id),
    planId: String(r.plan_id),
    version: Number(r.version),
    body: JSON.parse(String(r.body_json)),
    digest: String(r.digest),
    proposedBy: r.proposed_by as Plan['proposedBy'],
    status: r.status as Plan['status'],
    createdAt: String(r.created_at),
  };
}

/**
 * A3 (CR-A2-02): integrity of the research snapshot pinned by a wr.plan/1.1 body. The snapshot must exist in this
 * channel, its stored bytes must hash to the pinned SHA-256, and the canonical export digest must recompute. Any
 * failure fails closed (approval refused; existing approvals report the problem and cannot start work).
 */
export function snapshotProblems(db: Db, s: Scope, ref: { snapshotId: string; contentSha256: string; exportDigest: string }): string[] {
  const row = db.get<{ content: Uint8Array; content_sha256: string; export_digest: string }>(
    'SELECT content, content_sha256, export_digest FROM research_snapshots WHERE workspace_id = ? AND channel_id = ? AND id = ?',
    [s.ws, s.ch, ref.snapshotId],
  );
  if (!row) return ['SNAPSHOT_MISSING'];
  const out: string[] = [];
  const bytes = Buffer.from(row.content);
  if (sha256Hex(bytes) !== row.content_sha256 || row.content_sha256 !== ref.contentSha256) out.push('SNAPSHOT_CONTENT_HASH_MISMATCH');
  try {
    const { digest: stored, ...body } = JSON.parse(bytes.toString('utf8')) as { digest: string };
    if (sha256Hex(canonicalJson(body)) !== stored || stored !== row.export_digest || stored !== ref.exportDigest) out.push('SNAPSHOT_EXPORT_DIGEST_MISMATCH');
  } catch {
    out.push('SNAPSHOT_UNPARSEABLE');
  }
  return out;
}

/**
 * A3 (re-review P1-2): research freshness is re-checked at approval and on every authorization check, not only at
 * proposal. A plan whose channel research profile moved on, or whose candidates' recheckAt (channel-local date) has
 * passed, cannot be approved and its approvals cannot start work.
 */
export function a3FreshnessProblems(db: Db, clock: Clock, s: Scope, plan: Plan): string[] {
  const a3 = plan.body.a3;
  if (!a3) return [];
  const out: string[] = [];
  const cur = db.get<{ r: number | null }>('SELECT max(revision) AS r FROM research_profiles WHERE workspace_id = ? AND channel_id = ?', [s.ws, s.ch])?.r ?? null;
  if (cur !== null && cur !== a3.profileRevision) out.push('PROFILE_CHANGED');
  const row = db.get<{ content: Uint8Array }>('SELECT content FROM research_snapshots WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, a3.researchSnapshot.snapshotId]);
  if (row) {
    try {
      const exp = JSON.parse(Buffer.from(row.content).toString('utf8')) as { candidates?: { candidate: { candidateId: string; body?: { recheckAt?: string } } }[] };
      const today = wall(clock.nowMs(), getChannel(db, s).timezone).slice(0, 10);
      const ids = new Set(plan.body.slots.map((x) => x.candidateRef?.candidateId));
      if ((exp.candidates ?? []).some(({ candidate: c }) => ids.has(c.candidateId) && String(c.body?.recheckAt ?? '9999').slice(0, 10) < today)) out.push('RECHECK_DUE');
    } catch {
      /* snapshotProblems reports an unparseable snapshot */
    }
  }
  return out;
}

/**
 * A3 (re-review P1-1/P2-3): candidates already PUBLISHED (a live publish run: not cancelled / finally failed) in this
 * channel. Production-only runs do not count, so "render first, then publish once to N destinations" still works.
 */
export function executedCandidates(db: Db, s: Scope): Map<string, { runId: string; planId: string; planVersion: number; slotId: string }> {
  const out = new Map<string, { runId: string; planId: string; planVersion: number; slotId: string }>();
  const runs = db.all<{ id: string; plan_id: string; plan_version: number; slot_id: string }>(
    `SELECT r.id, r.plan_id, r.plan_version, r.slot_id FROM runs r WHERE r.workspace_id = ? AND r.channel_id = ? AND r.include_publish = 1
       AND EXISTS (SELECT 1 FROM jobs j WHERE j.workspace_id = r.workspace_id AND j.channel_id = r.channel_id AND j.run_id = r.id AND j.state NOT IN ('CANCELLED','FAILED_FINAL'))`,
    [s.ws, s.ch],
  );
  for (const r of runs) {
    let cid: string | undefined;
    try {
      cid = getPlan(db, s, r.plan_id, r.plan_version).body.slots.find((x) => x.slotId === r.slot_id)?.candidateRef?.candidateId;
    } catch {
      continue;
    }
    if (cid && !out.has(cid)) out.set(cid, { runId: r.id, planId: r.plan_id, planVersion: r.plan_version, slotId: r.slot_id });
  }
  return out;
}

export function planRejection(db: Db, s: Scope, planId: string, version: number): { reason: string; createdAt: string } | null {
  const r = db.get<R>('SELECT reason, created_at FROM plan_rejections WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? AND version = ?', [s.ws, s.ch, planId, version]);
  return r ? { reason: String(r.reason), createdAt: String(r.created_at) } : null;
}

/** Append a new immutable plan version. Agents/MCP may propose; only the owner may approve. */
/** R-04: the plan has an unexpired owner approval of its current PROPOSED version (re-review N-3: superseded ones are dead). */
export function hasLiveOwnerApproval(db: Db, clock: Clock, s: Scope, planId: string): boolean {
  const live = db.get<{ n: number }>(
    `SELECT count(*) AS n FROM authorizations a JOIN plans p ON p.workspace_id = a.workspace_id AND p.channel_id = a.channel_id AND p.plan_id = a.plan_id AND p.version = a.plan_version
     WHERE a.workspace_id = ? AND a.channel_id = ? AND a.plan_id = ? AND a.status = 'APPROVED' AND a.expires_at > ? AND p.status = 'PROPOSED'`,
    [s.ws, s.ch, planId, clock.nowIso()],
  )!;
  return Number(live.n) > 0;
}

export function proposePlan(db: Db, clock: Clock, s: Scope, principal: Principal, planId: string, rawBody: unknown): Plan {
  const body = PlanBodySchema.parse(rawBody);
  const ch = getChannel(db, s);
  if (body.timezone !== ch.timezone) throw new AppError('VALIDATION_FAILED', `plan timezone ${body.timezone} != channel timezone ${ch.timezone}`);
  const errs = validatePlanBody(body);
  if (errs.length) throw new AppError('VALIDATION_FAILED', 'plan rejected', { details: errs });
  const proposedBy = principal.kind === 'worker' ? 'system' : principal.kind;
  return db.tx(() => {
    // R-04: a new version supersedes the approved one (approvals are version-bound). Only the owner may do that; a
    // least-privilege principal (MCP agent, system) cannot invalidate an owner approval by re-proposing the same planId.
    if (!isOwner(principal)) {
      if (hasLiveOwnerApproval(db, clock, s, planId)) throw new AppError('FORBIDDEN', 'this plan has an active owner approval; only the owner can propose a new version (propose under a new planId instead)');
    }
    const cur = db.get<{ v: number | null }>('SELECT max(version) AS v FROM plans WHERE workspace_id = ? AND channel_id = ? AND plan_id = ?', [s.ws, s.ch, planId]);
    const version = (cur?.v ?? 0) + 1;
    db.run(`UPDATE plans SET status = 'SUPERSEDED' WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? AND status = 'PROPOSED'`, [s.ws, s.ch, planId]);
    db.run('INSERT INTO plans(workspace_id, channel_id, plan_id, version, body_json, digest, proposed_by, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [
      s.ws, s.ch, planId, version, JSON.stringify(body), digest(body), proposedBy, 'PROPOSED', clock.nowIso(),
    ]);
    return getPlan(db, s, planId, version);
  });
}

export function getPlan(db: Db, s: Scope, planId: string, version?: number): Plan {
  const r = version
    ? db.get<R>('SELECT * FROM plans WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? AND version = ?', [s.ws, s.ch, planId, version])
    : db.get<R>('SELECT * FROM plans WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? ORDER BY version DESC LIMIT 1', [s.ws, s.ch, planId]);
  if (!r) throw new AppError('NOT_FOUND', 'plan not found in this channel');
  return rowToPlan(r);
}
export function listPlans(db: Db, s: Scope): Plan[] {
  return db.all<R>('SELECT * FROM plans WHERE workspace_id = ? AND channel_id = ? ORDER BY plan_id, version', [s.ws, s.ch]).map(rowToPlan);
}

/** A6 plan import: the exact window approvePlan seals, so an imported scope can be re-derived and compared. */
export function planWindowUtc(body: PlanBody): { startMs: number; endMs: number } {
  return windowUtc(body);
}
function windowUtc(body: PlanBody): { startMs: number; endMs: number } {
  const start = resolveLocal(`${body.window.start}T00:00`, body.timezone);
  const endDay = new Date(Date.parse(`${body.window.end}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const end = resolveLocal(`${endDay}T00:00`, body.timezone);
  const s0 = start.candidates[0];
  const e0 = end.candidates[0];
  if (s0 === undefined || e0 === undefined) throw new AppError('VALIDATION_FAILED', 'plan window boundary is not a valid local time');
  return { startMs: s0, endMs: e0 };
}

const sealInput = (a: { id: string; ws: string; ch: string; scopeDigest: string; expiresAt: string }) => ({ ...a, actor: 'owner', purpose: 'wr.authorization/1' });
/** A6 plan import: the same seal input as an owner approval, so the publisher's sealed import passes authorizationProblems. */
export const authorizationSealInput = sealInput;

/**
 * Owner approval: seals the immutable plan digest + scope with the owner key (HMAC). Requires the owner principal.
 * The DB row alone is not authority: the gate re-verifies the seal with the owner key.
 */
export function approvePlan(db: Db, clock: Clock, authority: OwnerAuthority, principal: Principal, s: Scope, planId: string, version: number, opts: { ttlHours?: number } = {}): Authorization {
  requireOwner(principal, 'plan approval');
  const plan = getPlan(db, s, planId, version);
  if (plan.status !== 'PROPOSED') throw new AppError('CONFLICT', 'only the latest plan version can be approved (this one is superseded)');
  if (planRejection(db, s, planId, version)) throw new AppError('CONFLICT', 'this plan version was rejected by the owner; propose a new version');
  if (plan.body.a3) {
    const sp = snapshotProblems(db, s, plan.body.a3.researchSnapshot);
    if (sp.length) throw new AppError('VALIDATION_FAILED', `pinned research snapshot invalid: ${sp.join(',')}`);
    // A3: an exploratory/draft plan (capacity, evidence, demo or rights gates not met) is never approvable.
    if (plan.body.a3.readiness !== 'READY' || plan.body.slots.some((x) => x.readiness !== 'READY')) throw new AppError('CONFLICT', `PLAN_NOT_READY: ${plan.body.a3.readinessReasons.slice(0, 3).join('; ') || 'draft slots present'}`);
    const fresh = a3FreshnessProblems(db, clock, s, plan);
    if (fresh.length) throw new AppError('CONFLICT', `PLAN_NOT_READY: ${fresh.join(',')}; export and pin a new snapshot, then propose a new version`);
  }
  const brand = getBrandRevision(db, s);
  const accounts = listAccounts(db, s);
  const platforms = [...new Set(plan.body.slots.flatMap((x) => x.platforms))].sort() as Platform[];
  const accountIds: Partial<Record<Platform, string>> = {};
  for (const p of platforms) {
    const acc = accounts.filter((a) => a.platform === p);
    if (acc.length !== 1) throw new AppError('VALIDATION_FAILED', `platform ${p} needs exactly one account in this channel (found ${acc.length})`);
    accountIds[p] = acc[0]!.id;
  }
  const w = windowUtc(plan.body);
  const scopeObj: AuthorizationScope = AuthorizationScopeSchema.parse({
    workspaceId: s.ws,
    channelId: s.ch,
    planId,
    planVersion: version,
    planDigest: plan.digest,
    accountIds,
    platforms: platforms.length ? platforms : ['youtube'],
    formats: uniq(plan.body.slots.map((x) => x.format), ['short']),
    pillars: uniq(plan.body.slots.map((x) => x.pillar), brand.profile.pillars.slice(0, 1)),
    claimTypes: uniq(plan.body.slots.map((x) => x.claimType), ['educational']),
    monetization: uniq(plan.body.slots.map((x) => x.monetization), ['none']),
    windowStartUtc: new Date(w.startMs).toISOString(),
    windowEndUtc: new Date(w.endMs).toISOString(),
    maxPerDay: plan.body.maxPerDay,
    brandRevision: brand.revision,
    rightsPolicyRev: `brand-r${brand.revision}-${brand.digest.slice(0, 12)}`,
    disclosurePolicyRev: `brand-r${brand.revision}-${brand.digest.slice(0, 12)}`,
    budgetUsd: 0,
    qaRequired: true,
    perPostConsentRequired: platforms.includes('tiktok') ? ['tiktok'] : [],
  });
  const scopeDigest = digest(scopeObj);
  const id = newId('auth');
  const ttl = (opts.ttlHours ?? 0) * 3600_000;
  const expiresAt = new Date(ttl > 0 ? Math.min(w.endMs, clock.nowMs() + ttl) : w.endMs).toISOString();
  const seal = authority.seal(sealInput({ id, ws: s.ws, ch: s.ch, scopeDigest, expiresAt }));
  db.run(
    `INSERT INTO authorizations(workspace_id, channel_id, id, plan_id, plan_version, scope_json, scope_digest, seal, actor, status, expires_at, created_at, revoked_at)
     VALUES (?,?,?,?,?,?,?,?, 'owner', 'APPROVED', ?, ?, NULL)`,
    [s.ws, s.ch, id, planId, version, JSON.stringify(scopeObj), scopeDigest, seal, expiresAt, clock.nowIso()],
  );
  return getAuthorization(db, s, id);
}
function uniq<T extends string>(xs: T[], fallback: T[]): T[] {
  const u = [...new Set(xs)].sort();
  return u.length ? u : fallback;
}

export function revokeAuthorization(db: Db, clock: Clock, principal: Principal, s: Scope, id: string): Authorization {
  requireOwner(principal, 'approval revocation');
  const r = db.run(`UPDATE authorizations SET status = 'REVOKED', revoked_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND status = 'APPROVED'`, [clock.nowIso(), s.ws, s.ch, id]);
  if (r.changes !== 1) throw new AppError('CONFLICT', 'authorization not found or not APPROVED');
  return getAuthorization(db, s, id);
}

export function getAuthorization(db: Db, s: Scope, id: string): Authorization {
  const r = db.get<R>('SELECT * FROM authorizations WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id]);
  if (!r) throw new AppError('NOT_FOUND', 'authorization not found in this channel');
  return {
    workspaceId: String(r.workspace_id),
    channelId: String(r.channel_id),
    id: String(r.id),
    scope: JSON.parse(String(r.scope_json)),
    scopeDigest: String(r.scope_digest),
    seal: String(r.seal),
    actor: 'owner',
    status: r.status as Authorization['status'],
    expiresAt: String(r.expires_at),
    createdAt: String(r.created_at),
    revokedAt: (r.revoked_at as string) ?? null,
  };
}
export function listAuthorizations(db: Db, s: Scope): Authorization[] {
  return db.all<R>('SELECT id FROM authorizations WHERE workspace_id = ? AND channel_id = ? ORDER BY created_at', [s.ws, s.ch]).map((r) => getAuthorization(db, s, String(r.id)));
}

/** Verify that an authorization row is genuine and current (seal, digest, status, expiry, plan still latest). */
export function authorizationProblems(db: Db, authority: OwnerAuthority | null, clock: Clock, s: Scope, auth: Authorization): string[] {
  const reasons: string[] = [];
  if (!authority) reasons.push('NO_OWNER_AUTHORITY_IN_PROCESS');
  else if (!authority.verify(sealInput({ id: auth.id, ws: auth.workspaceId, ch: auth.channelId, scopeDigest: auth.scopeDigest, expiresAt: auth.expiresAt }), auth.seal)) reasons.push('SEAL_INVALID');
  if (digest(auth.scope) !== auth.scopeDigest) reasons.push('SCOPE_DIGEST_MISMATCH');
  if (auth.workspaceId !== s.ws || auth.channelId !== s.ch || auth.scope.workspaceId !== s.ws || auth.scope.channelId !== s.ch) reasons.push('WRONG_CHANNEL');
  if (auth.status !== 'APPROVED') reasons.push('AUTHORIZATION_REVOKED');
  if (Date.parse(auth.expiresAt) <= clock.nowMs()) reasons.push('AUTHORIZATION_EXPIRED');
  try {
    const plan = getPlan(db, s, auth.scope.planId, auth.scope.planVersion);
    if (plan.status !== 'PROPOSED') reasons.push('PLAN_SUPERSEDED_REAPPROVAL_REQUIRED');
    if (plan.digest !== auth.scope.planDigest) reasons.push('PLAN_DIGEST_MISMATCH');
    if (plan.body.a3) reasons.push(...snapshotProblems(db, s, plan.body.a3.researchSnapshot), ...a3FreshnessProblems(db, clock, s, plan));
  } catch {
    reasons.push('PLAN_MISSING');
  }
  return reasons;
}

export interface GateInput {
  s: Scope;
  auth: Authorization;
  release: Release;
  intent: PublishIntent;
  slot: PlanSlot;
  slotUtcMs: number;
  expectedVersionHash: string;
  /** Number of other intents of this channel already queued/verified for the same local day (frequency cap). */
  sameDayCount: number;
  liveRequested?: boolean;
}

/**
 * Pre-publish gate, evaluated immediately before any (simulated) publish transition. Returns all blocking reasons;
 * an empty list is the only pass. UNKNOWN is never PASS.
 */
export function publishGate(db: Db, authority: OwnerAuthority | null, clock: Clock, g: GateInput): string[] {
  const reasons = authorizationProblems(db, authority, clock, g.s, g.auth);
  const rel = ReleaseSchema.safeParse(g.release);
  if (!rel.success) return [...reasons, 'RELEASE_INVALID'];
  const sc = g.auth.scope;
  const host = getHostState(db);
  if (host.emergencyStop) reasons.push('EMERGENCY_STOP');
  if (host.activationState !== 'ACTIVE') reasons.push('HOST_NOT_ACTIVE');
  if (g.liveRequested) reasons.push('LIVE_PUBLISHING_DISABLED_IN_A1');
  if (g.release.workspaceId !== g.s.ws || g.release.channelId !== g.s.ch || g.intent.workspaceId !== g.s.ws || g.intent.channelId !== g.s.ch) reasons.push('WRONG_CHANNEL');
  if (g.release.authorizationId !== g.auth.id || g.release.authorizationScopeDigest !== g.auth.scopeDigest) reasons.push('RELEASE_NOT_BOUND_TO_THIS_AUTHORIZATION');
  if (!sc.platforms.includes(g.intent.destination) || !g.slot.platforms.includes(g.intent.destination)) reasons.push('PLATFORM_NOT_APPROVED');
  if (sc.accountIds[g.intent.destination] !== g.intent.accountId) reasons.push('WRONG_ACCOUNT');
  if (!sc.formats.includes(g.slot.format)) reasons.push('FORMAT_NOT_APPROVED');
  if (!sc.pillars.includes(g.slot.pillar)) reasons.push('PILLAR_NOT_APPROVED');
  if (!sc.claimTypes.includes(g.slot.claimType)) reasons.push('CLAIM_TYPE_NOT_APPROVED');
  if (!sc.monetization.includes(g.slot.monetization)) reasons.push('MONETIZATION_NOT_APPROVED');
  if (g.slotUtcMs < Date.parse(sc.windowStartUtc) || g.slotUtcMs >= Date.parse(sc.windowEndUtc)) reasons.push('OUTSIDE_APPROVED_WINDOW');
  if (g.release.slotId !== g.slot.slotId || g.intent.slotId !== g.slot.slotId) reasons.push('SLOT_MISMATCH');
  if (g.release.qa.verdict !== 'PASS') reasons.push(g.release.qa.verdict === 'UNKNOWN' ? 'QA_UNKNOWN' : 'QA_FAILED');
  if (g.release.master.label === 'REAL_RENDER' && g.release.qa.scope !== 'REAL') reasons.push('FIXTURE_QA_CANNOT_RELEASE_REAL_VIDEO');
  if (g.release.rights !== 'CLEARED') reasons.push('RIGHTS_UNKNOWN');
  if (g.intent.versionHash !== g.expectedVersionHash) reasons.push('VERSION_MISMATCH');
  if (!g.release.variants.some((v) => v.platform === g.intent.destination)) reasons.push('NO_VARIANT_FOR_DESTINATION');
  if (g.sameDayCount >= sc.maxPerDay) reasons.push('FREQUENCY_EXCEEDED');
  if (sc.budgetUsd !== 0) reasons.push('BUDGET_NOT_ZERO');
  return [...new Set(reasons)];
}
