import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AppError, AuthorizationScopeSchema, Id, IsoInstant, PlanBodySchema, Sha256, canonicalJson, digest, sha256Hex, type Authorization, type AuthorizationScope, type PlanBody } from '@wr/contracts';
import { authorizationSealInput, getAuthorization, planWindowUtc, requireOwner, validatePlanBody, type Clock, type OwnerAuthority, type Principal } from '@wr/core';
import type { Db, Scope } from '@wr/storage';
import { publisherScopeExists } from './scope-anchor.ts';

/**
 * WR-01.A6 §5: trusted import of an owner plan authorization into the protected publisher database.
 *
 * The studio (agent-writable) exports a plan, its approval facts and, for an A3 plan, the pinned research snapshot.
 * That file is UNTRUSTED: nothing in it is authority. `preparePlanImport` re-derives every digest (plan body, scope,
 * snapshot bytes and export digest), checks the scope against this publisher scope and the private-only YouTube path,
 * refuses replays and conflicts, and returns a subject plus a one-time phrase. Only `sealPlanImport`, with the phrase
 * the owner typed in the elevated window, writes the plan and an authorization sealed with the TRUSTED publisher key.
 *
 * A submission carrying a seal, a key id or any other field is refused (strict schema): an agent cannot mint authority.
 * The imported authorization never authorizes an upload by itself: dispatch still needs a release approval, human
 * playback and the private-live capability, and every LIVE approval stays private and unscheduled.
 */
export const PLAN_IMPORT_SCHEMA = 'wr.plan-authorization-export/1' as const;
export const PLAN_IMPORT_MAX_DAYS = 7;
const MAX_SNAPSHOT_BYTES = 2_000_000;

export const PlanImportSubmissionSchema = z
  .object({
    schema: z.literal(PLAN_IMPORT_SCHEMA),
    workspaceId: Id,
    channelId: Id,
    plan: z.object({ planId: Id, version: z.number().int().positive(), digest: Sha256, body: z.unknown() }).strict(),
    /** the studio approval FACTS (no seal: the studio key means nothing here) */
    authorization: z.object({ id: Id, scope: AuthorizationScopeSchema, scopeDigest: Sha256, status: z.literal('APPROVED'), expiresAt: IsoInstant }).strict(),
    snapshot: z
      .object({
        id: Id, exportRunId: Id, exportDigest: Sha256, contentSha256: Sha256, contentBase64: z.string().max(Math.ceil(MAX_SNAPSHOT_BYTES / 3) * 4),
        asOf: IsoInstant, exportBuiltAt: IsoInstant, cutoffSemantics: z.string().max(300), profileRevision: z.number().int().min(0), profileDigest: Sha256, dataClass: z.enum(['FIXTURE', 'REAL', 'MIXED']),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type PlanImportSubmission = z.infer<typeof PlanImportSubmissionSchema>;

export interface PlanImportSubject {
  kind: 'wr.plan-import/1';
  workspaceId: string;
  channelId: string;
  planId: string;
  version: number;
  planDigest: string;
  scopeDigest: string;
  studioAuthorizationId: string;
  window: { startUtc: string; endUtc: string };
  slots: number;
  /** what the owner authorizes, slot by slot (from the digest-checked body) */
  slotList: Array<{ slotId: string; localDate: string; localTime: string; topic: string; pillar: string; claimType: string; monetization: string }>;
  maxPerDay: number;
  brandRevision: number;
  platforms: ['youtube'];
  youtubeAccountId: string;
  snapshot: { id: string; contentSha256: string; asOf: string; dataClass: string } | null;
  expiresAt: string;
  privateUnscheduledOnly: true;
  authorizesUpload: false;
  sourceDigest: string;
}
export type PlanImportPrep =
  | { state: 'READY'; subject: PlanImportSubject; phrase: string; submission: PlanImportSubmission; body: PlanBody; scope: AuthorizationScope }
  | { state: 'ALREADY_IMPORTED'; authorization: Authorization };

const fail = (problems: string[]): never => {
  throw new AppError('VALIDATION_FAILED', `plan import refused: ${problems.join(', ')}`.slice(0, 400), { details: problems });
};

/** Every reason the submission must not be imported. Pure apart from reading this publisher DB. */
export function preparePlanImport(db: Db, s: Scope, raw: unknown, expected: { planDigest: string }, nowMs: number, nonce = randomBytes(4).toString('hex')): PlanImportPrep {
  const parsed = PlanImportSubmissionSchema.safeParse(raw);
  if (!parsed.success) return fail([`SUBMISSION_INVALID:${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}:${i.code}`).join(';')}`]);
  const x = parsed.data;
  const p: string[] = [];
  if (!publisherScopeExists(db, s)) p.push('SCOPE_NOT_INITIALIZED');
  if (x.workspaceId !== s.ws || x.channelId !== s.ch) p.push('WRONG_SCOPE');
  const body = PlanBodySchema.safeParse(x.plan.body);
  if (!body.success) return fail([...p, 'PLAN_BODY_INVALID']);
  const b = body.data;
  if (digest(b) !== x.plan.digest) p.push('PLAN_DIGEST_MISMATCH');
  if (x.plan.digest !== expected.planDigest) p.push('NOT_THE_OWNER_TYPED_PLAN');
  p.push(...validatePlanBody(b).map((e) => `PLAN_BODY:${e}`.slice(0, 120)));
  const sc = x.authorization.scope;
  if (digest(sc) !== x.authorization.scopeDigest) p.push('SCOPE_DIGEST_MISMATCH');
  if (sc.workspaceId !== s.ws || sc.channelId !== s.ch) p.push('SCOPE_WRONG_CHANNEL');
  if (sc.planId !== x.plan.planId || sc.planVersion !== x.plan.version || sc.planDigest !== x.plan.digest) p.push('SCOPE_NOT_FOR_THIS_PLAN');
  // review finding 2: the scope is RE-DERIVED from the digest-checked body (as approvePlan does), never taken as given
  try {
    const w = planWindowUtc(b);
    if (sc.windowStartUtc !== new Date(w.startMs).toISOString() || sc.windowEndUtc !== new Date(w.endMs).toISOString()) p.push('SCOPE_WINDOW_NOT_FROM_PLAN');
  } catch {
    p.push('PLAN_WINDOW_INVALID');
  }
  if (sc.maxPerDay !== b.maxPerDay) p.push('SCOPE_MAX_PER_DAY_NOT_FROM_PLAN');
  const uniq = (xs: string[]) => canonicalJson([...new Set(xs)].sort());
  if (b.slots.length) {
    if (canonicalJson(sc.formats) !== uniq(b.slots.map((x2) => x2.format))) p.push('SCOPE_FORMATS_NOT_FROM_PLAN');
    if (canonicalJson(sc.pillars) !== uniq(b.slots.map((x2) => x2.pillar))) p.push('SCOPE_PILLARS_NOT_FROM_PLAN');
    if (canonicalJson(sc.claimTypes) !== uniq(b.slots.map((x2) => x2.claimType))) p.push('SCOPE_CLAIM_TYPES_NOT_FROM_PLAN');
    if (canonicalJson(sc.monetization) !== uniq(b.slots.map((x2) => x2.monetization))) p.push('SCOPE_MONETIZATION_NOT_FROM_PLAN');
  } else p.push('PLAN_HAS_NO_SLOTS');
  // approvePlan never approves a NOT_READY plan or draft slots: the import refuses them too
  if (b.a3 && (b.a3.readiness !== 'READY' || b.slots.some((x2) => x2.readiness !== 'READY'))) p.push('PLAN_NOT_READY');
  // the publisher's live path is YouTube private only: every slot and the scope must be YouTube-only
  if (canonicalJson(sc.platforms) !== '["youtube"]' || Object.keys(sc.accountIds).join(',') !== 'youtube' || !sc.accountIds.youtube) p.push('NOT_YOUTUBE_ONLY');
  if (b.slots.some((x2) => x2.platforms.some((pl) => pl !== 'youtube'))) p.push('SLOT_NOT_YOUTUBE_ONLY');
  if (sc.perPostConsentRequired.length) p.push('PER_POST_CONSENT_PLATFORM');
  if (Date.parse(x.authorization.expiresAt) <= nowMs) p.push('STUDIO_AUTHORIZATION_EXPIRED');
  if (Date.parse(sc.windowEndUtc) <= nowMs) p.push('PLAN_WINDOW_OVER');
  if (Date.parse(x.authorization.expiresAt) > Date.parse(sc.windowEndUtc)) p.push('EXPIRY_AFTER_WINDOW');
  // A3 plans pin a research snapshot: its bytes must re-hash and its export digest must recompute
  const pin = b.a3?.researchSnapshot ?? null;
  if (!pin && x.snapshot) p.push('SNAPSHOT_NOT_PINNED_BY_PLAN');
  if (pin && !x.snapshot) p.push('SNAPSHOT_MISSING');
  if (pin && x.snapshot) {
    const sn = x.snapshot;
    if (sn.id !== pin.snapshotId || sn.contentSha256 !== pin.contentSha256 || sn.exportDigest !== pin.exportDigest) p.push('SNAPSHOT_NOT_THE_PINNED_ONE');
    // review finding 3: descriptive fields are bound to the digest-checked plan too
    if (sn.asOf !== pin.asOf || sn.cutoffSemantics !== pin.cutoffSemantics) p.push('SNAPSHOT_METADATA_NOT_PINNED');
    if (b.a3 && (sn.dataClass !== b.a3.dataClass || sn.profileRevision !== b.a3.profileRevision)) p.push('SNAPSHOT_CLASS_OR_PROFILE_NOT_PINNED');
    const bytes = Buffer.from(sn.contentBase64, 'base64');
    if (!bytes.length || bytes.length > MAX_SNAPSHOT_BYTES || bytes.toString('base64') !== sn.contentBase64) p.push('SNAPSHOT_ENCODING_INVALID');
    if (sha256Hex(bytes) !== sn.contentSha256) p.push('SNAPSHOT_CONTENT_HASH_MISMATCH');
    try {
      const { digest: stored, ...rest } = JSON.parse(bytes.toString('utf8')) as { digest: string };
      if (sha256Hex(canonicalJson(rest)) !== stored || stored !== sn.exportDigest) p.push('SNAPSHOT_EXPORT_DIGEST_MISMATCH');
    } catch {
      p.push('SNAPSHOT_UNPARSEABLE');
    }
    const other = db.get<{ content_sha256: string }>('SELECT content_sha256 FROM research_snapshots WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, sn.id]);
    if (other && other.content_sha256 !== sn.contentSha256) p.push('SNAPSHOT_ID_CONFLICT');
  }
  // replay / conflict against what this publisher already holds
  const planRow = db.get<{ digest: string }>('SELECT digest FROM plans WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? AND version = ?', [s.ws, s.ch, x.plan.planId, x.plan.version]);
  if (planRow && planRow.digest !== x.plan.digest) p.push('PLAN_VERSION_CONFLICT');
  const auths = db.all<{ id: string; status: string; scope_digest: string; expires_at: string }>('SELECT id, status, scope_digest, expires_at FROM authorizations WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? AND plan_version = ?', [s.ws, s.ch, x.plan.planId, x.plan.version]);
  if (auths.some((a) => a.status === 'REVOKED')) p.push('REPLAY_OF_REVOKED_AUTHORIZATION');
  // review finding 1: the digest covers the body only, so a revoked body must not come back under another planId/version
  const revokedSame = db.get<{ x: number }>(`SELECT 1 AS x FROM authorizations WHERE workspace_id = ? AND channel_id = ? AND status = 'REVOKED' AND (json_extract(scope_json, '$.planDigest') = ? OR scope_digest = ?) LIMIT 1`, [s.ws, s.ch, x.plan.digest, x.authorization.scopeDigest]);
  if (revokedSame) p.push('REPLAY_OF_REVOKED_AUTHORIZATION');
  // review finding 7: importing an older version must never supersede a newer one
  const newer = db.get<{ v: number | null }>('SELECT max(version) AS v FROM plans WHERE workspace_id = ? AND channel_id = ? AND plan_id = ?', [s.ws, s.ch, x.plan.planId]);
  if (newer?.v != null && newer.v > x.plan.version) p.push('NEWER_PLAN_VERSION_EXISTS');
  if (p.length) return fail([...new Set(p)]);
  const live = auths.find((a) => a.status === 'APPROVED' && a.scope_digest === x.authorization.scopeDigest && Date.parse(a.expires_at) > nowMs);
  if (live) return { state: 'ALREADY_IMPORTED', authorization: getAuthorization(db, s, live.id) };
  if (auths.length) fail(['AUTHORIZATION_CONFLICT']);
  const expiresAt = new Date(Math.min(Date.parse(x.authorization.expiresAt), Date.parse(sc.windowEndUtc), nowMs + PLAN_IMPORT_MAX_DAYS * 86_400_000)).toISOString();
  const subject: PlanImportSubject = {
    kind: 'wr.plan-import/1',
    workspaceId: s.ws,
    channelId: s.ch,
    planId: x.plan.planId,
    version: x.plan.version,
    planDigest: x.plan.digest,
    scopeDigest: x.authorization.scopeDigest,
    studioAuthorizationId: x.authorization.id,
    window: { startUtc: sc.windowStartUtc, endUtc: sc.windowEndUtc },
    slots: b.slots.length,
    slotList: b.slots.slice(0, 31).map((x2) => ({ slotId: x2.slotId, localDate: x2.localDate, localTime: x2.localTime, topic: x2.topic, pillar: x2.pillar, claimType: x2.claimType, monetization: x2.monetization })),
    maxPerDay: sc.maxPerDay,
    brandRevision: sc.brandRevision,
    platforms: ['youtube'],
    youtubeAccountId: sc.accountIds.youtube!,
    snapshot: x.snapshot && b.a3 ? { id: x.snapshot.id, contentSha256: x.snapshot.contentSha256, asOf: b.a3.researchSnapshot.asOf, dataClass: b.a3.dataClass } : null,
    expiresAt,
    privateUnscheduledOnly: true,
    authorizesUpload: false,
    sourceDigest: digest(x),
  };
  return { state: 'READY', subject, phrase: `IMPORT-PLAN ${x.plan.planId} v${x.plan.version} ${x.plan.digest.slice(0, 12)} ${nonce}`, submission: x, body: b, scope: sc };
}

/**
 * Writes the plan (and pinned snapshot) and seals a NEW authorization with the trusted publisher key, after the owner
 * typed the exact phrase. Re-checks everything inside the transaction, so a change between prepare and seal refuses.
 */
export function sealPlanImport(db: Db, clock: Clock, authority: OwnerAuthority, principal: Principal, s: Scope, prep: Extract<PlanImportPrep, { state: 'READY' }>, typed: string): Authorization {
  requireOwner(principal, 'plan import');
  if (!authority.keyId) throw new AppError('FORBIDDEN', 'plan import needs the trusted publisher key');
  if (typed.trim() !== prep.phrase) throw new AppError('FORBIDDEN', 'OWNER_CONFIRMATION_MISMATCH');
  return db.tx(() => {
    const again = preparePlanImport(db, s, prep.submission, { planDigest: prep.subject.planDigest }, clock.nowMs(), 'recheck');
    if (again.state !== 'READY' || digest(again.subject) !== digest({ ...prep.subject, expiresAt: again.subject.expiresAt }) || Date.parse(prep.subject.expiresAt) <= clock.nowMs()) throw new AppError('CONFLICT', 'publisher state changed since the subject was shown; run the import again');
    const now = clock.nowIso();
    const x = prep.submission;
    const sn = x.snapshot;
    if (sn && !db.get('SELECT 1 AS x FROM research_snapshots WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, sn.id])) {
      if (!db.get('SELECT 1 AS x FROM research_runs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, sn.exportRunId])) {
        db.run(`INSERT INTO research_runs(workspace_id, channel_id, id, kind, config_json, cutoff, input_digest, output_json, output_digest, data_class, job_id, created_at) VALUES (?,?,?,'EXPORT',?,?,?,?,?,?,NULL,?)`,
          [s.ws, s.ch, sn.exportRunId, JSON.stringify({ importedBy: 'publisher plan-import' }), sn.asOf, sn.exportDigest, '{}', sn.exportDigest, sn.dataClass, now]);
      }
      const bytes = Buffer.from(sn.contentBase64, 'base64');
      db.run(`INSERT INTO research_snapshots(workspace_id, channel_id, id, export_run_id, export_digest, content_sha256, content, bytes, as_of, export_built_at, cutoff_semantics, profile_revision, profile_digest, data_class, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [s.ws, s.ch, sn.id, sn.exportRunId, sn.exportDigest, sn.contentSha256, bytes, bytes.length, sn.asOf, sn.exportBuiltAt, sn.cutoffSemantics, sn.profileRevision, sn.profileDigest, sn.dataClass, 'publisher-plan-import', now]);
    }
    if (!db.get('SELECT 1 AS x FROM plans WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? AND version = ?', [s.ws, s.ch, x.plan.planId, x.plan.version])) {
      db.run(`UPDATE plans SET status = 'SUPERSEDED' WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? AND status = 'PROPOSED'`, [s.ws, s.ch, x.plan.planId]);
      db.run('INSERT INTO plans(workspace_id, channel_id, plan_id, version, body_json, digest, proposed_by, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [s.ws, s.ch, x.plan.planId, x.plan.version, JSON.stringify(prep.body), x.plan.digest, 'owner', 'PROPOSED', now]);
    }
    const id = `auth-imp-${randomBytes(6).toString('hex')}`;
    const expiresAt = prep.subject.expiresAt; // exactly what the owner saw
    const seal = authority.seal(authorizationSealInput({ id, ws: s.ws, ch: s.ch, scopeDigest: x.authorization.scopeDigest, expiresAt }));
    db.run(`INSERT INTO authorizations(workspace_id, channel_id, id, plan_id, plan_version, scope_json, scope_digest, seal, actor, status, expires_at, created_at, revoked_at) VALUES (?,?,?,?,?,?,?,?, 'owner', 'APPROVED', ?, ?, NULL)`,
      [s.ws, s.ch, id, x.plan.planId, x.plan.version, JSON.stringify(prep.scope), x.authorization.scopeDigest, seal, expiresAt, now]);
    db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,NULL,?,?)',
      [s.ws, s.ch, `pi-${randomBytes(8).toString('hex')}`, `plan-import:${s.ws}:${s.ch}:${x.plan.planId}:${x.plan.version}:${id}`, 'PLAN_IMPORT', JSON.stringify({ subject: prep.subject, authorizationId: id, keyId: authority.keyId, importedAt: now }), now]);
    return getAuthorization(db, s, id);
  });
}

/** Studio side: the export file the owner hands to the publisher. Reads only; carries no seal. */
export function buildPlanImportSubmission(db: Db, s: Scope, authorizationId: string): PlanImportSubmission {
  const a = getAuthorization(db, s, authorizationId);
  if (a.status !== 'APPROVED') throw new AppError('CONFLICT', 'only an APPROVED authorization can be exported');
  const plan = db.get<{ body_json: string; digest: string }>('SELECT body_json, digest FROM plans WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? AND version = ?', [s.ws, s.ch, a.scope.planId, a.scope.planVersion]);
  if (!plan) throw new AppError('NOT_FOUND', 'plan of this authorization not found');
  const body = JSON.parse(plan.body_json) as PlanBody;
  const pin = body.a3?.researchSnapshot ?? null;
  let snapshot: PlanImportSubmission['snapshot'] = null;
  if (pin) {
    const r = db.get<{ id: string; export_run_id: string; export_digest: string; content_sha256: string; content: Uint8Array; as_of: string; export_built_at: string; cutoff_semantics: string; profile_revision: number; profile_digest: string; data_class: 'FIXTURE' | 'REAL' | 'MIXED' }>(
      'SELECT * FROM research_snapshots WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, pin.snapshotId]);
    if (!r) throw new AppError('NOT_FOUND', 'pinned research snapshot not found');
    snapshot = { id: r.id, exportRunId: r.export_run_id, exportDigest: r.export_digest, contentSha256: r.content_sha256, contentBase64: Buffer.from(r.content).toString('base64'), asOf: r.as_of, exportBuiltAt: r.export_built_at, cutoffSemantics: r.cutoff_semantics, profileRevision: Number(r.profile_revision), profileDigest: r.profile_digest, dataClass: r.data_class };
  }
  return PlanImportSubmissionSchema.parse({
    schema: PLAN_IMPORT_SCHEMA, workspaceId: s.ws, channelId: s.ch,
    plan: { planId: a.scope.planId, version: a.scope.planVersion, digest: plan.digest, body },
    authorization: { id: a.id, scope: a.scope, scopeDigest: a.scopeDigest, status: 'APPROVED', expiresAt: a.expiresAt },
    snapshot,
  });
}
