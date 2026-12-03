import fs from 'node:fs';
import { z } from 'zod';
import {
  AppError, A3ResearchExportSchema, A3_EXPORT_SCHEMA_VERSION, CandidateBodySchema, CandidateSchema, DEFAULT_OUTLIER_CONFIG, DEFAULT_SCORE_CONFIG, EvidenceClass, Id, ImportSchemaId,
  OutlierConfigSchema, ResearchProfileBodySchema, ScoreConfigSchema, SourceId, canonicalJson, sha256Hex,
  type A3ResearchExport, type Candidate, type CandidateBody, type OutlierConfig, type ResearchProfile, type ResearchProfileBody, type ScoreConfig, type ScoreResult, type SourceCapability,
} from '@wr/contracts';
import { ArtifactStore, audit, correlationId, getChannel, isOwner, newId, requireOwner, type Clock, type Principal } from '@wr/core';
import { resolveForRead, resolveForWrite, scope, writeFileAtomic, type Db, type Scope } from '@wr/storage';
import {
  assessClaims, computeTrends, evidenceContentHash, evidenceDedupKey, freshness, linkText, outlierSensitivity, previewImport, rankScores, runOutliers, safeFetchJson, scoreCandidate,
  sourceMatrix, toCsv, DEFAULT_TREND_CONFIG, type ChannelRow, type EvidenceRow, type Obs, type StoredEvidence, type Transport, type TrendPointIn, type VideoRow,
} from '@wr/research';
import {
  actResearchJob, claimResearch, completeResearch, enqueueResearchJob, getResearchJob, heartbeatResearch, listResearchJobs, researchJobCounts, type ResearchClaim, type ResearchJobKind,
} from './research-queue.ts';

type R = Record<string, string | number | null>;
const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
const PUBLIC_READ_KEY = 'research.publicRead';

export const ImportPreviewInputSchema = z
  .object({
    schemaId: ImportSchemaId,
    sourceId: SourceId,
    /** File content: UTF-8 text, or base64 when `encoding` = base64 (binary-safe, BOM preserved). */
    content: z.string().max(Math.ceil((MAX_IMPORT_BYTES * 4) / 3) + 8),
    encoding: z.enum(['utf8', 'base64']).default('utf8'),
    evidenceClass: EvidenceClass.exclude(['FIXTURE']).default('OWNER_IMPORT'),
    partialPolicy: z.enum(['REJECT_BATCH', 'VALID_ROWS_ONLY']).default('REJECT_BATCH'),
    meta: z.record(z.string().max(40), z.string().max(300)).default({}),
    label: z.string().max(120).default(''),
  })
  .strict();
export type ImportPreviewInput = z.input<typeof ImportPreviewInputSchema>;

export const CandidateProposalSchema = z.object({ candidateId: Id, body: CandidateBodySchema }).strict();
export const ReviewInputSchema = z.object({ candidateId: Id, revision: z.number().int().positive(), status: z.enum(['UNREVIEWED', 'OWNER_LIKED', 'OWNER_REJECTED', 'OWNER_HOLD']), note: z.string().max(500).optional() }).strict();
export const RunRequestSchema = z
  .object({
    kind: z.enum(['OUTLIERS', 'TRENDS', 'SCORE', 'EXPORT']),
    cutoff: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/).optional(),
    outlierConfig: OutlierConfigSchema.optional(),
    /** A3 (CR-A2-02): build a fresh run even when an identical request (same kind + cutoff) already exists. */
    rebuild: z.boolean().optional(),
  })
  .strict();
export const CollectRequestSchema = z
  .object({
    github: z.array(z.string().regex(/^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/)).max(30).default([]),
    hnQueries: z.array(z.string().min(2).max(80)).max(5).default([]),
  })
  .strict();

/** Profile body plus optional versioned per-profile configs (weights etc.). */
export const ProfileInputSchema = z
  .object({ body: ResearchProfileBodySchema, dataClass: z.enum(['FIXTURE', 'REAL']), scoreConfig: ScoreConfigSchema.optional(), outlierConfig: OutlierConfigSchema.optional() })
  .strict();
interface StoredProfile extends ResearchProfile { dataClass: 'FIXTURE' | 'REAL'; scoreConfig: ScoreConfig; outlierConfig: OutlierConfig }

/**
 * Market Intelligence service (WR-01.A2). One implementation behind HTTP, CLI and MCP. Owner-only mutations: profile,
 * import preview/commit, run requests, review tags, public-read toggle. Agents/MCP may only read and propose
 * candidates. Nothing here touches plans, approvals, runs, intents or publishing.
 */
export class ResearchService {
  /** Test hooks: fault injection for crash/duplicate tests; transport injection for the public-read adapter. */
  crashAt: string | null = null;
  transport: Transport | undefined;
  private readonly db: Db;
  private readonly clock: Clock;
  private readonly store: ArtifactStore;
  constructor(db: Db, clock: Clock, store: ArtifactStore) {
    this.db = db;
    this.clock = clock;
    this.store = store;
  }

  private sc(ws: string, ch: string): Scope {
    const s = scope(ws, ch);
    getChannel(this.db, s);
    return s;
  }
  private log(p: Principal, s: Scope, action: string, target: string, detail: Record<string, unknown> = {}) {
    audit(this.db, this.clock, { ws: s.ws, ch: s.ch, principal: p, action, target, detail, correlationId: correlationId() });
  }
  private researchRoot(s: Scope): string {
    return this.store.channelRoot(s);
  }

  // ---------------- profile ----------------
  setProfile(p: Principal, ws: string, ch: string, input: unknown): StoredProfile {
    requireOwner(p, 'research profile change');
    const s = this.sc(ws, ch);
    const v = ProfileInputSchema.parse(input);
    const stored = { body: v.body, scoreConfig: v.scoreConfig ?? DEFAULT_SCORE_CONFIG, outlierConfig: v.outlierConfig ?? DEFAULT_OUTLIER_CONFIG };
    const digest = sha256Hex(canonicalJson(stored));
    const rev = this.db.tx(() => {
      const last = this.db.get<{ r: number | null }>('SELECT max(revision) AS r FROM research_profiles WHERE workspace_id = ? AND channel_id = ?', [s.ws, s.ch])?.r ?? 0;
      const lastRow = last ? this.db.get<R>('SELECT digest, data_class FROM research_profiles WHERE workspace_id = ? AND channel_id = ? AND revision = ?', [s.ws, s.ch, last]) : null;
      if (lastRow && lastRow.digest === digest && lastRow.data_class === v.dataClass) return last; // idempotent: no new revision for an identical body
      this.db.run('INSERT INTO research_profiles(workspace_id, channel_id, revision, body_json, digest, data_class, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)', [
        s.ws, s.ch, last + 1, JSON.stringify(stored), digest, v.dataClass, p.kind, this.clock.nowIso(),
      ]);
      return last + 1;
    });
    this.log(p, s, 'research.profile.set', `profile:${rev}`, { digest, dataClass: v.dataClass });
    return this.getProfile(p, ws, ch, rev)!;
  }
  getProfile(_p: Principal, ws: string, ch: string, revision?: number): StoredProfile | null {
    const s = this.sc(ws, ch);
    const r = revision
      ? this.db.get<R>('SELECT * FROM research_profiles WHERE workspace_id = ? AND channel_id = ? AND revision = ?', [s.ws, s.ch, revision])
      : this.db.get<R>('SELECT * FROM research_profiles WHERE workspace_id = ? AND channel_id = ? ORDER BY revision DESC LIMIT 1', [s.ws, s.ch]);
    if (!r) return null;
    const stored = JSON.parse(String(r.body_json)) as { body: ResearchProfileBody; scoreConfig: ScoreConfig; outlierConfig: OutlierConfig };
    return { workspaceId: s.ws, channelId: s.ch, revision: Number(r.revision), body: stored.body, digest: String(r.digest), createdBy: String(r.created_by), createdAt: String(r.created_at), dataClass: r.data_class as 'FIXTURE' | 'REAL', scoreConfig: stored.scoreConfig, outlierConfig: stored.outlierConfig };
  }
  listProfileRevisions(_p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    return this.db.all<R>('SELECT revision, digest, data_class, created_by, created_at FROM research_profiles WHERE workspace_id = ? AND channel_id = ? ORDER BY revision DESC', [s.ws, s.ch]);
  }
  private requireProfile(s: Scope): StoredProfile {
    const p = this.getProfile({ kind: 'system', id: 'internal' }, s.ws, s.ch);
    if (!p) throw new AppError('VALIDATION_FAILED', 'this channel has no research profile yet (wr research profile set)');
    return p;
  }

  // ---------------- sources ----------------
  publicReadEnabled(ws: string): boolean {
    const r = this.db.get<{ value_json: string }>('SELECT value_json FROM settings WHERE workspace_id = ? AND key = ?', [ws, PUBLIC_READ_KEY]);
    return r ? JSON.parse(r.value_json) === true : false;
  }
  setPublicRead(p: Principal, ws: string, enabled: boolean) {
    requireOwner(p, 'public-read toggle');
    this.db.run('INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES (?,?,?,?) ON CONFLICT(workspace_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at', [ws, PUBLIC_READ_KEY, JSON.stringify(enabled), this.clock.nowIso()]);
    audit(this.db, this.clock, { ws, ch: null, principal: p, action: enabled ? 'research.public_read.enable' : 'research.public_read.disable', target: 'settings', detail: {}, correlationId: correlationId() });
    return { publicRead: enabled };
  }
  sources(_p: Principal, ws: string, ch: string): Array<SourceCapability & { lastCheck: R | null; evidenceCount: number }> {
    const s = this.sc(ws, ch);
    const enabled = this.publicReadEnabled(ws);
    return sourceMatrix({ publicReadEnabled: enabled }).map((c) => ({
      ...c,
      lastCheck: this.db.get<R>('SELECT status, reason, checked_at FROM research_source_checks WHERE workspace_id = ? AND channel_id = ? AND source_id = ? ORDER BY checked_at DESC LIMIT 1', [s.ws, s.ch, c.sourceId]) ?? null,
      evidenceCount: Number(this.db.get<{ n: number }>('SELECT count(*) AS n FROM research_evidence WHERE workspace_id = ? AND channel_id = ? AND source_id = ?', [s.ws, s.ch, c.sourceId])?.n ?? 0),
    }));
  }

  // ---------------- imports ----------------
  previewImport(p: Principal, ws: string, ch: string, input: unknown) {
    requireOwner(p, 'research import');
    const s = this.sc(ws, ch);
    const v = ImportPreviewInputSchema.parse(input);
    const bytes = v.encoding === 'base64' ? Buffer.from(v.content, 'base64') : Buffer.from(v.content, 'utf8');
    if (bytes.byteLength > MAX_IMPORT_BYTES) throw new AppError('VALIDATION_FAILED', `import exceeds ${MAX_IMPORT_BYTES} bytes`);
    const now = this.clock.nowIso();
    const pv = previewImport(v.schemaId, bytes, { now, meta: v.meta, defaultEvidenceClass: v.evidenceClass });
    // Cross-reference: video rows must reference a competitor already recorded for THIS channel (or in the same batch? no: channels first).
    if (pv.parsed.schemaId === 'wr.youtube-videos/1') {
      const known = new Set(this.db.all<{ c: string }>('SELECT DISTINCT competitor_id AS c FROM research_competitors WHERE workspace_id = ? AND channel_id = ?', [s.ws, s.ch]).map((x) => x.c));
      const kept: VideoRow[] = [];
      for (const r of pv.parsed.rows) {
        if (known.has(r.competitorId)) kept.push(r);
        else pv.errors.push({ row: -1, column: 'competitor_id', code: 'UNKNOWN_COMPETITOR', message: `competitor ${r.competitorId} is not recorded for this channel (import channels first)` });
      }
      pv.parsed.rows = kept;
      pv.rowsValid = pv.errors.some((e) => e.row === 0) ? 0 : kept.length; // a broken header never yields valid rows (R2-02)
    }
    this.releaseFailedCommits(s);
    const dup = this.db.get<{ id: string }>(`SELECT id FROM research_imports WHERE workspace_id = ? AND channel_id = ? AND schema_id = ? AND content_sha256 = ? AND status IN ('COMMITTED','COMMIT_QUEUED') ORDER BY status = 'COMMITTED' DESC, created_at LIMIT 1`, [s.ws, s.ch, v.schemaId, pv.contentSha256]);
    const id = newId('imp');
    const rel = `_research/imports/${id}.csv`;
    writeFileAtomic(resolveForWrite(this.researchRoot(s), rel), bytes);
    const meta = { ...v.meta, label: v.label };
    const errors = pv.errors.slice(0, 200);
    this.db.run(
      `INSERT INTO research_imports(workspace_id, channel_id, id, schema_id, source_id, evidence_class, content_sha256, bytes, staged_rel, rows_total, rows_valid, rows_rejected, errors_json, partial_policy, meta_json, status, created_by, created_at, duplicate_of)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'PREVIEWED', ?, ?, ?)`,
      [s.ws, s.ch, id, v.schemaId, v.sourceId, v.evidenceClass, pv.contentSha256, pv.bytes, rel, pv.rowsTotal, pv.rowsValid, Math.max(0, pv.rowsTotal - pv.rowsValid), JSON.stringify(errors), v.partialPolicy, JSON.stringify(meta), p.kind, now, dup?.id ?? null],
    );
    this.log(p, s, 'research.import.preview', id, { schemaId: v.schemaId, sha256: pv.contentSha256, rowsValid: pv.rowsValid, errors: errors.length });
    return { receipt: this.getImport(p, ws, ch, id), sample: this.previewSample(pv.parsed), trends: pv.parsed.schemaId === 'wr.trends-csv/1' ? pv.parsed.trends : null };
  }
  private previewSample(parsed: ReturnType<typeof previewImport>['parsed']) {
    return (parsed.rows as unknown[]).slice(0, 20);
  }
  getImport(_p: Principal, ws: string, ch: string, id: string) {
    const s = this.sc(ws, ch);
    const r = this.db.get<R>('SELECT * FROM research_imports WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, Id.parse(id)]);
    if (!r) throw new AppError('NOT_FOUND', 'import not found in this channel');
    return {
      workspaceId: s.ws, channelId: s.ch, importId: String(r.id), schemaId: String(r.schema_id), sourceId: String(r.source_id), evidenceClass: String(r.evidence_class), contentSha256: String(r.content_sha256),
      bytes: Number(r.bytes), rowsTotal: Number(r.rows_total), rowsValid: Number(r.rows_valid), rowsRejected: Number(r.rows_rejected), errors: JSON.parse(String(r.errors_json)), status: String(r.status),
      partialPolicy: String(r.partial_policy), meta: JSON.parse(String(r.meta_json)), createdAt: String(r.created_at), committedAt: (r.committed_at as string) ?? null,
      observationsAdded: r.observations_added === null ? null : Number(r.observations_added), duplicateOf: (r.duplicate_of as string) ?? null, reason: (r.reason as string) ?? null,
    };
  }
  listImports(p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    return this.db.all<{ id: string }>('SELECT id FROM research_imports WHERE workspace_id = ? AND channel_id = ? ORDER BY created_at DESC, id DESC LIMIT 200', [s.ws, s.ch]).map((x) => this.getImport(p, ws, ch, x.id));
  }
  /**
   * R2-01: an import whose IMPORT_COMMIT job ended CANCELLED / FAILED_FINAL / BLOCKED is released (REJECTED with the job
   * outcome as reason) so the same bytes can be imported again instead of being held as a phantom duplicate forever.
   */
  private releaseFailedCommits(s: Scope) {
    const stuck = this.db.all<{ id: string; state: string; reason: string | null }>(
      `SELECT i.id, j.state, j.reason FROM research_imports i JOIN research_jobs j ON j.workspace_id = i.workspace_id AND j.channel_id = i.channel_id AND j.idem_key = 'import:' || i.id
       WHERE i.workspace_id = ? AND i.channel_id = ? AND i.status = 'COMMIT_QUEUED' AND j.state IN ('CANCELLED','FAILED_FINAL','BLOCKED')`,
      [s.ws, s.ch],
    );
    for (const x of stuck) {
      this.db.run(`UPDATE research_imports SET status = 'REJECTED', reason = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND status = 'COMMIT_QUEUED'`, [`COMMIT_JOB_${x.state}: ${x.reason ?? ''}`.slice(0, 300), s.ws, s.ch, x.id]);
    }
  }
  /** Owner commit: never writes observations directly; enqueues an idempotent IMPORT_COMMIT job. */
  commitImport(p: Principal, ws: string, ch: string, id: string) {
    requireOwner(p, 'research import commit');
    const s = this.sc(ws, ch);
    this.releaseFailedCommits(s);
    const rec = this.getImport(p, ws, ch, id);
    // A file identical to one already committed OR already queued for commit is a duplicate: never enqueue it twice.
    // (The worker re-checks inside its adopt transaction, so a race between two commits still adopts once.)
    const dup = this.db.get<{ id: string }>(`SELECT id FROM research_imports WHERE workspace_id = ? AND channel_id = ? AND schema_id = ? AND content_sha256 = ? AND status IN ('COMMITTED','COMMIT_QUEUED') AND id <> ? ORDER BY status = 'COMMITTED' DESC, created_at LIMIT 1`, [s.ws, s.ch, rec.schemaId, rec.contentSha256, rec.importId]);
    if (rec.status === 'COMMITTED' || rec.status === 'REJECTED') return { receipt: rec, job: null, note: `import already ${rec.status}` };
    if (rec.status === 'COMMIT_QUEUED') return { receipt: rec, job: null, note: 'commit already queued' };
    if (dup && dup.id !== rec.importId) {
      this.db.run(`UPDATE research_imports SET status = 'REJECTED', duplicate_of = ?, reason = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND status IN ('PREVIEWED','COMMIT_QUEUED')`, [dup.id, `DUPLICATE_OF:${dup.id}`, s.ws, s.ch, rec.importId]);
      this.log(p, s, 'research.import.duplicate', rec.importId, { duplicateOf: dup.id });
      return { receipt: this.getImport(p, ws, ch, id), job: null, note: `identical file already committed or queued as ${dup.id}; no new observations` };
    }
    const fileLevel = (rec.errors as { row: number }[]).some((e) => e.row === 0);
    if (fileLevel || rec.rowsValid === 0 || (rec.partialPolicy === 'REJECT_BATCH' && rec.errors.length > 0)) {
      const why = fileLevel ? 'FILE_LEVEL_ERRORS (header/metadata): VALID_ROWS_ONLY cannot apply' : rec.rowsValid === 0 ? 'NO_VALID_ROWS' : 'ROW_ERRORS_WITH_REJECT_BATCH';
      this.db.run(`UPDATE research_imports SET status = 'REJECTED', reason = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND status = 'PREVIEWED'`, [why, s.ws, s.ch, rec.importId]);
      this.log(p, s, 'research.import.reject', rec.importId, { errors: rec.errors.length });
      return { receipt: this.getImport(p, ws, ch, id), job: null, note: 'rejected: fix the file or use partialPolicy VALID_ROWS_ONLY' };
    }
    const job = this.db.tx(() => {
      if (rec.status === 'PREVIEWED') this.db.run(`UPDATE research_imports SET status = 'COMMIT_QUEUED' WHERE workspace_id = ? AND channel_id = ? AND id = ? AND status = 'PREVIEWED'`, [s.ws, s.ch, rec.importId]);
      return enqueueResearchJob(this.db, this.clock, s, { id: newId('rj'), kind: 'IMPORT_COMMIT', payload: { importId: rec.importId }, idemKey: `import:${rec.importId}`, createdBy: p.kind }).job;
    });
    this.log(p, s, 'research.import.commit', rec.importId, { job: job.id });
    return { receipt: this.getImport(p, ws, ch, id), job, note: 'commit queued' };
  }

  // ---------------- runs / jobs ----------------
  requestRun(p: Principal, ws: string, ch: string, input: unknown) {
    requireOwner(p, 'research run');
    const s = this.sc(ws, ch);
    const v = RunRequestSchema.parse(input);
    this.requireProfile(s);
    const cutoff = v.cutoff ?? this.clock.nowIso();
    if (cutoff > this.clock.nowIso()) throw new AppError('VALIDATION_FAILED', 'cutoff cannot be in the future');
    // Same kind + cutoff is idempotent (returns the existing job). `rebuild` adds the request instant so a re-export at the
    // same cutoff after review/config changes produces a new run, file and digest (and therefore a new snapshot).
    const payload = { cutoff, outlierConfig: v.outlierConfig ?? null, ...(v.rebuild ? { rebuildAt: this.clock.nowIso() } : {}) };
    const job = enqueueResearchJob(this.db, this.clock, s, { id: newId('rj'), kind: v.kind, payload, idemKey: `${v.kind}:${sha256Hex(canonicalJson(payload)).slice(0, 24)}`, createdBy: p.kind });
    this.log(p, s, 'research.run.request', job.job.id, { kind: v.kind, cutoff, created: job.created });
    return job;
  }
  requestCollect(p: Principal, ws: string, ch: string, input: unknown) {
    requireOwner(p, 'public-read collection');
    const s = this.sc(ws, ch);
    const v = CollectRequestSchema.parse(input);
    if (!v.github.length && !v.hnQueries.length) throw new AppError('VALIDATION_FAILED', 'nothing to collect');
    const payload = { github: [...v.github].sort(), hnQueries: [...v.hnQueries].sort(), at: this.clock.nowIso().slice(0, 13) };
    const job = enqueueResearchJob(this.db, this.clock, s, { id: newId('rj'), kind: 'COLLECT', payload, idemKey: `COLLECT:${sha256Hex(canonicalJson(payload)).slice(0, 24)}`, createdBy: p.kind, maxAttempts: 3 });
    this.log(p, s, 'research.collect.request', job.job.id, { github: v.github.length, hn: v.hnQueries.length, publicReadEnabled: this.publicReadEnabled(ws) });
    return job;
  }
  jobs(_p: Principal, ws: string, ch: string) {
    return listResearchJobs(this.db, this.sc(ws, ch));
  }
  job(_p: Principal, ws: string, ch: string, id: string) {
    const s = this.sc(ws, ch);
    return { job: getResearchJob(this.db, s, Id.parse(id)), attempts: this.db.all<R>('SELECT fence, worker, started_at, ended_at, outcome, detail FROM research_job_attempts WHERE workspace_id = ? AND channel_id = ? AND job_id = ? ORDER BY fence', [s.ws, s.ch, id]) };
  }
  jobAction(p: Principal, ws: string, ch: string, id: string, action: 'cancel' | 'retry') {
    requireOwner(p, `research job ${action}`);
    const s = this.sc(ws, ch);
    const j = actResearchJob(this.db, this.clock, s, Id.parse(id), action);
    this.releaseFailedCommits(s);
    this.log(p, s, `research.job.${action}`, id, { state: j.state });
    return j;
  }
  listRuns(_p: Principal, ws: string, ch: string, kind?: string) {
    const s = this.sc(ws, ch);
    return this.db.all<R>('SELECT id, kind, cutoff, input_digest, output_digest, data_class, job_id, created_at FROM research_runs WHERE workspace_id = ? AND channel_id = ? AND (? IS NULL OR kind = ?) ORDER BY created_at DESC, id DESC LIMIT 100', [s.ws, s.ch, kind ?? null, kind ?? null]);
  }
  getRun(_p: Principal, ws: string, ch: string, id: string) {
    const s = this.sc(ws, ch);
    const r = this.db.get<R>('SELECT * FROM research_runs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, Id.parse(id)]);
    if (!r) throw new AppError('NOT_FOUND', 'research run not found in this channel');
    return { id: String(r.id), kind: String(r.kind), cutoff: String(r.cutoff), config: JSON.parse(String(r.config_json)), inputDigest: String(r.input_digest), outputDigest: String(r.output_digest), dataClass: String(r.data_class), jobId: r.job_id, createdAt: String(r.created_at), output: JSON.parse(String(r.output_json)) };
  }
  latestRun(p: Principal, ws: string, ch: string, kind: string) {
    const r = this.listRuns(p, ws, ch, kind)[0];
    return r ? this.getRun(p, ws, ch, String(r.id)) : null;
  }

  // ---------------- read models ----------------
  private loadEvidence(s: Scope): StoredEvidence[] {
    return this.db.all<R>('SELECT * FROM research_evidence WHERE workspace_id = ? AND channel_id = ? ORDER BY id', [s.ws, s.ch]).map((r) => ({
      ...(JSON.parse(String(r.body_json)) as EvidenceRow), evidenceId: String(r.id), importId: (r.import_id as string) ?? null, contentHash: String(r.content_hash), dedupKey: String(r.dedup_key), createdAt: String(r.created_at),
    }));
  }
  evidence(_p: Principal, ws: string, ch: string, o: { asOf?: string; kind?: string; sourceId?: string } = {}) {
    const s = this.sc(ws, ch);
    const asOf = o.asOf ?? this.clock.nowIso();
    const prof = this.getProfile(_p, ws, ch);
    const stale = (prof?.scoreConfig ?? DEFAULT_SCORE_CONFIG).staleDays;
    const all = this.loadEvidence(s);
    const claims = assessClaims(all, asOf);
    const conflicted = new Set(claims.flatMap((c) => c.conflictingEvidenceIds));
    return {
      asOf,
      items: all
        .filter((e) => (!o.kind || e.kind === o.kind) && (!o.sourceId || e.sourceId === o.sourceId))
        .map((e) => ({ ...e, linkText: e.url ? linkText(e.url) : null, freshness: freshness(e, asOf, stale), conflicted: conflicted.has(e.evidenceId), visibleAtAsOf: e.observedAt <= asOf })),
      claims,
    };
  }
  competitors(_p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    const rows = this.db.all<R>('SELECT * FROM research_competitors WHERE workspace_id = ? AND channel_id = ? ORDER BY competitor_id, observed_at DESC', [s.ws, s.ch]);
    const latest = new Map<string, R>();
    for (const r of rows) if (!latest.has(String(r.competitor_id))) latest.set(String(r.competitor_id), r);
    return [...latest.values()].map((r) => {
      const counts = this.db.all<{ format: string; n: number; withViews: number }>(
        'SELECT format, count(DISTINCT video_id) AS n, count(DISTINCT CASE WHEN views IS NOT NULL THEN video_id END) AS withViews FROM research_videos WHERE workspace_id = ? AND channel_id = ? AND competitor_id = ? GROUP BY format',
        [s.ws, s.ch, r.competitor_id],
      );
      return { ...(JSON.parse(String(r.body_json)) as ChannelRow), obsId: String(r.id), importId: String(r.import_id), evidenceClass: String(r.evidence_class), snapshots: rows.filter((x) => x.competitor_id === r.competitor_id).length, videosByFormat: counts };
    });
  }
  videos(_p: Principal, ws: string, ch: string, competitorId?: string) {
    const s = this.sc(ws, ch);
    return this.db.all<R>('SELECT * FROM research_videos WHERE workspace_id = ? AND channel_id = ? AND (? IS NULL OR competitor_id = ?) ORDER BY competitor_id, video_id, observed_at', [s.ws, s.ch, competitorId ?? null, competitorId ?? null]).map((r) => ({
      ...(JSON.parse(String(r.body_json)) as VideoRow), obsId: String(r.id), importId: String(r.import_id), evidenceClass: String(r.evidence_class), supersedes: (r.supersedes as string) ?? null, createdAt: String(r.created_at),
    }));
  }
  trendSeries(_p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    return this.db.all<R>(
      `SELECT t.import_id, t.series_key, t.term, t.geo, t.property, t.category, t.granularity, count(*) AS points, min(t.period_start) AS start, max(t.period_start) AS end,
              sum(t.flag = 'MISSING') AS missing, sum(t.flag = 'LT1') AS lt1, i.meta_json
       FROM research_trend_points t JOIN research_imports i ON i.workspace_id = t.workspace_id AND i.channel_id = t.channel_id AND i.id = t.import_id
       WHERE t.workspace_id = ? AND t.channel_id = ? GROUP BY t.import_id, t.term ORDER BY t.import_id, t.term`,
      [s.ws, s.ch],
    ).map((r) => ({ ...r, meta: JSON.parse(String(r.meta_json)), meta_json: undefined, scale: 'RELATIVE_WITHIN_IMPORT' }));
  }

  // ---------------- candidates ----------------
  proposeCandidate(p: Principal, ws: string, ch: string, input: unknown) {
    if (!(isOwner(p) || p.kind === 'agent' || p.kind === 'mcp')) throw new AppError('FORBIDDEN', 'only the owner or a research agent may propose candidates');
    const s = this.sc(ws, ch);
    const v = CandidateProposalSchema.parse(input);
    const prof = this.requireProfile(s);
    const ids = new Set([...Object.values(v.body.components).flatMap((c) => c.evidenceIds), ...v.body.claims.flatMap((c) => c.evidenceIds)]);
    for (const id of ids) {
      if (!this.db.get('SELECT 1 FROM research_evidence WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id])) throw new AppError('VALIDATION_FAILED', `evidence ${id} not found in this channel`);
    }
    if (v.body.language !== prof.body.locale) throw new AppError('VALIDATION_FAILED', `candidate language ${v.body.language} differs from profile locale ${prof.body.locale}`);
    if (!prof.body.pillars.includes(v.body.pillar)) throw new AppError('VALIDATION_FAILED', `pillar ${v.body.pillar} is not in the research profile`);
    const digest = sha256Hex(canonicalJson(v.body));
    let unchanged = false;
    const rev = this.db.tx(() => {
      const last = this.db.get<R>('SELECT revision, digest, created_by FROM research_candidates WHERE workspace_id = ? AND channel_id = ? AND candidate_id = ? ORDER BY revision DESC LIMIT 1', [s.ws, s.ch, v.candidateId]);
      if (last && last.digest === digest) {
        unchanged = true; // S0-02: identical body -> existing revision, nothing written
        return Number(last.revision);
      }
      if (last && !isOwner(p)) {
        // R2-04 (re-review N-2): a non-owner may not supersede a candidate the owner has touched: any revision whose
        // latest review is not UNREVIEWED, or a latest revision written by the owner.
        const rv = this.db.get<{ revision: number; status: string }>(
          `SELECT r.revision, r.status FROM research_candidate_reviews r WHERE r.workspace_id = ? AND r.channel_id = ? AND r.candidate_id = ?
             AND r.seq = (SELECT max(r2.seq) FROM research_candidate_reviews r2 WHERE r2.workspace_id = r.workspace_id AND r2.channel_id = r.channel_id AND r2.candidate_id = r.candidate_id AND r2.revision = r.revision)
             AND r.status != 'UNREVIEWED' LIMIT 1`,
          [s.ws, s.ch, v.candidateId],
        );
        if (rv) throw new AppError('CONFLICT', `candidate ${v.candidateId}@${String(rv.revision)} was reviewed by the owner (${rv.status}); propose a new candidateId or ask the owner to revise it`);
        if (String(last.created_by) === 'owner') throw new AppError('CONFLICT', `candidate ${v.candidateId}@${String(last.revision)} was written by the owner; propose a new candidateId`);
      }
      const next = (last ? Number(last.revision) : 0) + 1;
      this.db.run('INSERT INTO research_candidates(workspace_id, channel_id, candidate_id, revision, profile_revision, body_json, digest, data_class, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)', [
        s.ws, s.ch, v.candidateId, next, prof.revision, JSON.stringify(v.body), digest, prof.dataClass, p.kind, this.clock.nowIso(),
      ]);
      return next;
    });
    // S0-02: a no-op re-propose is audited as such, never as a new proposal.
    this.log(p, s, unchanged ? 'research.candidate.propose.unchanged' : 'research.candidate.propose', `${v.candidateId}@${rev}`, { digest });
    return this.getCandidate(p, ws, ch, v.candidateId, rev);
  }
  getCandidate(_p: Principal, ws: string, ch: string, candidateId: string, revision?: number): Candidate {
    const s = this.sc(ws, ch);
    const r = revision
      ? this.db.get<R>('SELECT * FROM research_candidates WHERE workspace_id = ? AND channel_id = ? AND candidate_id = ? AND revision = ?', [s.ws, s.ch, Id.parse(candidateId), revision])
      : this.db.get<R>('SELECT * FROM research_candidates WHERE workspace_id = ? AND channel_id = ? AND candidate_id = ? ORDER BY revision DESC LIMIT 1', [s.ws, s.ch, Id.parse(candidateId)]);
    if (!r) throw new AppError('NOT_FOUND', 'candidate not found in this channel');
    const review = this.db.get<{ status: string }>('SELECT status FROM research_candidate_reviews WHERE workspace_id = ? AND channel_id = ? AND candidate_id = ? AND revision = ? ORDER BY seq DESC LIMIT 1', [s.ws, s.ch, r.candidate_id, r.revision]);
    return CandidateSchema.parse({
      workspaceId: s.ws, channelId: s.ch, candidateId: String(r.candidate_id), revision: Number(r.revision), profileRevision: Number(r.profile_revision), body: JSON.parse(String(r.body_json)),
      digest: String(r.digest), dataClass: r.data_class, reviewStatus: review?.status ?? 'UNREVIEWED', createdBy: String(r.created_by), createdAt: String(r.created_at),
    });
  }
  private latestCandidates(s: Scope, asOf?: string): Candidate[] {
    return this.db
      .all<{ candidate_id: string; rev: number }>('SELECT candidate_id, max(revision) AS rev FROM research_candidates WHERE workspace_id = ? AND channel_id = ? AND (? IS NULL OR created_at <= ?) GROUP BY candidate_id ORDER BY candidate_id', [s.ws, s.ch, asOf ?? null, asOf ?? null])
      .map((x) => this.getCandidate({ kind: 'system', id: 'internal' }, s.ws, s.ch, x.candidate_id, Number(x.rev)));
  }
  /** Latest revision of each candidate with its score from the most recent SCORE run (if it scored that revision). */
  listCandidates(p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    const run = this.latestRun(p, ws, ch, 'SCORE');
    const scores = new Map<string, ScoreResult>(((run?.output as { results?: ScoreResult[] })?.results ?? []).map((r) => [`${r.candidateId}@${r.revision}`, r]));
    const items = this.latestCandidates(s).map((c) => ({ candidate: c, score: scores.get(`${c.candidateId}@${c.revision}`) ?? null }));
    const rank = new Map(rankScores(items.map((i) => i.score).filter((x): x is ScoreResult => !!x)).map((r, i) => [r.candidateId, i]));
    items.sort((a, b) => (rank.get(a.candidate.candidateId) ?? 1e9) - (rank.get(b.candidate.candidateId) ?? 1e9) || (a.candidate.candidateId < b.candidate.candidateId ? -1 : 1));
    return { scoreRunId: run?.id ?? null, scoredAt: run?.createdAt ?? null, cutoff: run?.cutoff ?? null, items };
  }
  candidateRevisions(_p: Principal, ws: string, ch: string, candidateId: string) {
    const s = this.sc(ws, ch);
    return this.db.all<R>('SELECT revision, digest, profile_revision, created_by, created_at FROM research_candidates WHERE workspace_id = ? AND channel_id = ? AND candidate_id = ? ORDER BY revision', [s.ws, s.ch, Id.parse(candidateId)]);
  }
  /** Owner review tag only. Not a plan approval, not an authorization, never touches calendars or intents. */
  reviewCandidate(p: Principal, ws: string, ch: string, input: unknown) {
    requireOwner(p, 'candidate review');
    const s = this.sc(ws, ch);
    const v = ReviewInputSchema.parse(input);
    this.getCandidate(p, ws, ch, v.candidateId, v.revision);
    this.db.tx(() => {
      const seq = (this.db.get<{ m: number | null }>('SELECT max(seq) AS m FROM research_candidate_reviews WHERE workspace_id = ? AND channel_id = ?', [s.ws, s.ch])?.m ?? 0) + 1;
      this.db.run('INSERT INTO research_candidate_reviews(workspace_id, channel_id, seq, candidate_id, revision, status, note, actor, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [s.ws, s.ch, seq, v.candidateId, v.revision, v.status, v.note ?? null, p.id.slice(0, 32), this.clock.nowIso()]);
    });
    this.log(p, s, 'research.candidate.review', `${v.candidateId}@${v.revision}`, { status: v.status });
    return this.getCandidate(p, ws, ch, v.candidateId, v.revision);
  }

  // ---------------- status ----------------
  status(p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    const prof = this.getProfile(p, ws, ch);
    const n = (sql: string) => Number(this.db.get<{ n: number }>(sql, [s.ws, s.ch])?.n ?? 0);
    const ev = this.evidence(p, ws, ch);
    return {
      channelId: s.ch, profileRevision: prof?.revision ?? null, dataClass: prof?.dataClass ?? null, asOf: this.clock.nowIso(), publicReadEnabled: this.publicReadEnabled(ws),
      mode: { publishing: 'SIMULATION_ONLY', sources: this.publicReadEnabled(ws) ? 'MANUAL_IMPORT + LIVE_READ_ONLY_PUBLIC_API' : 'MANUAL_IMPORT_ONLY' },
      counts: {
        evidence: ev.items.length, evidenceStale: ev.items.filter((e) => e.freshness.status === 'STALE').length, evidenceUnknownFreshness: ev.items.filter((e) => e.freshness.status === 'UNKNOWN').length,
        claimConflicts: ev.claims.filter((c) => c.status === 'CONFLICT').length,
        competitors: n('SELECT count(DISTINCT competitor_id) AS n FROM research_competitors WHERE workspace_id = ? AND channel_id = ?'),
        videos: n('SELECT count(DISTINCT video_id) AS n FROM research_videos WHERE workspace_id = ? AND channel_id = ?'),
        videosWithViews: n('SELECT count(DISTINCT video_id) AS n FROM research_videos WHERE workspace_id = ? AND channel_id = ? AND views IS NOT NULL'),
        trendImports: n('SELECT count(DISTINCT import_id) AS n FROM research_trend_points WHERE workspace_id = ? AND channel_id = ?'),
        candidates: n('SELECT count(DISTINCT candidate_id) AS n FROM research_candidates WHERE workspace_id = ? AND channel_id = ?'),
        imports: n('SELECT count(*) AS n FROM research_imports WHERE workspace_id = ? AND channel_id = ?'),
      },
      jobs: researchJobCounts(this.db, s),
      latestRuns: Object.fromEntries((['OUTLIERS', 'TRENDS', 'SCORE', 'EXPORT'] as const).map((k) => [k, this.listRuns(p, ws, ch, k)[0] ?? null])),
      sources: this.sources(p, ws, ch).map((x) => ({ sourceId: x.sourceId, status: x.status, statusReason: x.statusReason, evidenceCount: x.evidenceCount })),
    };
  }

  // ---------------- export ----------------
  getExport(p: Principal, ws: string, ch: string, runId: string) {
    const run = this.getRun(p, ws, ch, runId);
    if (run.kind !== 'EXPORT') throw new AppError('VALIDATION_FAILED', 'not an export run');
    const s = this.sc(ws, ch);
    const out = run.output as { files: Record<string, string> };
    const read = (rel: string) => fs.readFileSync(resolveForRead(this.researchRoot(s), rel), 'utf8');
    return { runId, json: JSON.parse(read(out.files.json!)) as A3ResearchExport, csv: read(out.files.csv!), markdown: read(out.files.md!) };
  }

  // ================= worker side =================
  claim(worker: string, leaseMs: number, only?: Scope) {
    return claimResearch(this.db, this.clock, { worker, leaseMs, only });
  }
  heartbeat(c: ResearchClaim, worker: string, leaseMs: number) {
    return heartbeatResearch(this.db, this.clock, c, worker, leaseMs);
  }
  private writeRun(c: ResearchClaim, kind: string, config: unknown, cutoff: string, inputDigest: string, output: unknown, dataClass: string): string {
    const id = `rr-${c.id}-f${c.fence}`.slice(0, 64);
    const outJson = canonicalJson(output);
    this.db.run('INSERT INTO research_runs(workspace_id, channel_id, id, kind, config_json, cutoff, input_digest, output_json, output_digest, data_class, job_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [
      c.s.ws, c.s.ch, id, kind, canonicalJson(config), cutoff, inputDigest, outJson, sha256Hex(outJson), dataClass, c.id, this.clock.nowIso(),
    ]);
    this.db.run('INSERT INTO research_effects(workspace_id, channel_id, effect_key, job_id, fence, kind, detail_json, created_at) VALUES (?,?,?,?,?,?,?,?)', [c.s.ws, c.s.ch, `run:${c.id}`, c.id, c.fence, kind, JSON.stringify({ runId: id }), this.clock.nowIso()]);
    return id;
  }
  private crash(point: string) {
    if (this.crashAt === point) throw new Error(`SIMULATED_CRASH:${point}`);
  }

  /** Execute one claimed research job. Computation happens outside the write transaction; adoption is fenced+atomic. */
  async execute(c: ResearchClaim, worker: string): Promise<string> {
    try {
      return await this.executeInner(c, worker);
    } finally {
      if (c.kind === 'IMPORT_COMMIT') this.releaseFailedCommits(c.s);
    }
  }
  private async executeInner(c: ResearchClaim, worker: string): Promise<string> {
    try {
      switch (c.kind) {
        case 'IMPORT_COMMIT':
          return this.execImport(c, worker);
        case 'OUTLIERS':
        case 'TRENDS':
        case 'SCORE':
          return this.execCompute(c, worker);
        case 'EXPORT':
          return this.execExport(c, worker);
        case 'COLLECT':
          return await this.execCollect(c, worker);
      }
    } catch (e) {
      if (String((e as Error).message).startsWith('SIMULATED_CRASH')) throw e;
      if (e instanceof AppError && e.code === 'STALE_FENCE') return 'STALE';
      const retry = e instanceof AppError ? e.retryable : false;
      this.noteSourceFailure(c, e instanceof AppError ? e.code : 'ERROR', String((e as Error).message).slice(0, 200));
      return completeResearch(this.db, this.clock, c, worker, retry ? 'RETRYABLE' : 'FAILED_FINAL', { reason: `${e instanceof AppError ? e.code : 'ERROR'}: ${(e as Error).message}`.slice(0, 400) });
    }
  }

  private execImport(c: ResearchClaim, worker: string): string {
    const importId = Id.parse(c.payload.importId);
    const rec = this.getImport({ kind: 'system', id: 'worker' }, c.s.ws, c.s.ch, importId);
    if (rec.status !== 'COMMIT_QUEUED') return completeResearch(this.db, this.clock, c, worker, 'SUCCEEDED', { result: { note: `import is ${rec.status}; nothing to do` } });
    const bytes = fs.readFileSync(resolveForRead(this.researchRoot(c.s), String(this.db.get<R>('SELECT staged_rel FROM research_imports WHERE workspace_id = ? AND channel_id = ? AND id = ?', [c.s.ws, c.s.ch, importId])!.staged_rel)));
    if (sha256Hex(bytes) !== rec.contentSha256) return completeResearch(this.db, this.clock, c, worker, 'FAILED_FINAL', { reason: 'STAGED_FILE_HASH_MISMATCH (tampered or corrupted staging file)' });
    // Deterministic re-parse with the preview instant: the same file always yields the same rows.
    const pv = previewImport(rec.schemaId as never, bytes, { now: rec.createdAt, meta: rec.meta, defaultEvidenceClass: rec.evidenceClass as never });
    this.crash('import-after-parse');
    let added = 0;
    const conflicts: string[] = [];
    const now = this.clock.nowIso();
    const ec = rec.evidenceClass;
    const result = completeResearch(this.db, this.clock, c, worker, 'SUCCEEDED', {
      adopt: () => {
        const dup = this.db.get<{ id: string }>(`SELECT id FROM research_imports WHERE workspace_id = ? AND channel_id = ? AND schema_id = ? AND content_sha256 = ? AND status = 'COMMITTED'`, [c.s.ws, c.s.ch, rec.schemaId, rec.contentSha256]);
        if (dup) {
          this.db.run(`UPDATE research_imports SET status = 'REJECTED', duplicate_of = ?, reason = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?`, [dup.id, `DUPLICATE_OF:${dup.id}`, c.s.ws, c.s.ch, importId]);
          return;
        }
        const ins = (sql: string, args: (string | number | null)[]) => (added += this.db.run(sql, args).changes);
        const P = pv.parsed;
        if (P.schemaId === 'wr.youtube-channels/1') {
          for (const r of P.rows) {
            const coId = `co-${sha256Hex(`${r.competitorId}|${r.observedAt}`).slice(0, 24)}`;
            // FRR N-4: a channel snapshot correction (same competitor + observed_at, different values) is reported on the
            // receipt like the video path; the original observation stays immutable.
            const prevCo = this.db.get<R>('SELECT body_json FROM research_competitors WHERE workspace_id = ? AND channel_id = ? AND id = ?', [c.s.ws, c.s.ch, coId]);
            if (prevCo && String(prevCo.body_json) !== JSON.stringify(r)) {
              conflicts.push(`channel:${r.competitorId}@${r.observedAt}`);
              continue;
            }
            ins('INSERT OR IGNORE INTO research_competitors(workspace_id, channel_id, id, competitor_id, observed_at, import_id, evidence_class, body_json, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [
              c.s.ws, c.s.ch, coId, r.competitorId, r.observedAt, importId, ec, JSON.stringify(r), now,
            ]);
          }
        } else if (P.schemaId === 'wr.youtube-videos/1') {
          const known = new Set(this.db.all<{ c: string }>('SELECT DISTINCT competitor_id AS c FROM research_competitors WHERE workspace_id = ? AND channel_id = ?', [c.s.ws, c.s.ch]).map((x) => x.c));
          for (const r of P.rows) {
            if (!known.has(r.competitorId)) continue;
            const vid = `vo-${sha256Hex(`${r.videoId}|${r.observedAt}`).slice(0, 24)}`;
            const prev = this.db.get<R>('SELECT body_json FROM research_videos WHERE workspace_id = ? AND channel_id = ? AND id = ?', [c.s.ws, c.s.ch, vid]);
            if (prev && String(prev.body_json) !== JSON.stringify(r)) {
              conflicts.push(`${r.videoId}@${r.observedAt}`);
              continue;
            }
            ins(
              'INSERT OR IGNORE INTO research_videos(workspace_id, channel_id, id, video_id, competitor_id, format, published_at, observed_at, views, views_status, import_id, evidence_class, supersedes, body_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
              [c.s.ws, c.s.ch, `vo-${sha256Hex(`${r.videoId}|${r.observedAt}`).slice(0, 24)}`, r.videoId, r.competitorId, r.format, r.publishedAt, r.observedAt, r.views, r.viewsStatus, importId, ec, null, JSON.stringify(r), now],
            );
          }
        } else if (P.schemaId === 'wr.evidence/1') {
          for (const r of P.rows) {
            const dk = evidenceDedupKey(r);
            ins(
              'INSERT OR IGNORE INTO research_evidence(workspace_id, channel_id, id, source_id, evidence_class, url, import_id, content_hash, published_at, published_reason, retrieved_at, observed_at, region, region_meaning, kind, claim_key, body_json, dedup_key, supersedes, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
              [c.s.ws, c.s.ch, `ev-${dk.slice(0, 24)}`, r.sourceId, r.evidenceClass, r.url, importId, evidenceContentHash(r), r.publishedAt, r.publishedReason, r.retrievedAt, r.observedAt, r.region, r.regionMeaning, r.kind, r.claimKey, JSON.stringify(r), dk, r.supersedes, now],
            );
          }
        } else {
          const t = P.trends;
          for (const r of P.rows) {
            ins('INSERT OR IGNORE INTO research_trend_points(workspace_id, channel_id, import_id, series_key, term, geo, property, category, period_start, granularity, value, flag) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', [
              c.s.ws, c.s.ch, importId, t.seriesKey, r.term, t.geo, t.property, t.category, r.periodStart, t.granularity, r.value, r.flag,
            ]);
          }
        }
        this.db.run('INSERT INTO research_effects(workspace_id, channel_id, effect_key, job_id, fence, kind, detail_json, created_at) VALUES (?,?,?,?,?,?,?,?)', [c.s.ws, c.s.ch, `import:${importId}`, c.id, c.fence, 'IMPORT_COMMIT', JSON.stringify({ added }), now]);
        // Snapshots are immutable: a corrected value must be re-observed with a new observed_at (R2-03).
        const note = conflicts.length ? `CONFLICTING_SNAPSHOT ignored (existing value kept; re-import with a new observed_at): ${conflicts.slice(0, 10).join(', ')}${conflicts.length > 10 ? ` +${conflicts.length - 10}` : ''}`.slice(0, 300) : null;
        this.db.run(`UPDATE research_imports SET status = 'COMMITTED', committed_at = ?, observations_added = ?, reason = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND status = 'COMMIT_QUEUED'`, [now, added, note, c.s.ws, c.s.ch, importId]);
      },
      result: { importId, rows: pv.rowsValid },
    });
    return result;
  }

  private evidenceState(s: Scope, asOf: string, prof: StoredProfile) {
    const all = this.loadEvidence(s).filter((e) => e.observedAt <= asOf);
    const byId = new Map(all.map((e) => [e.evidenceId, e]));
    const conflicted = new Set(assessClaims(all, asOf).flatMap((c) => c.conflictingEvidenceIds));
    return (id: string) => {
      const e = byId.get(id);
      if (!e) return { exists: false, stale: false, conflicted: false };
      return { exists: true, stale: freshness(e, asOf, prof.scoreConfig.staleDays).status !== 'FRESH', conflicted: conflicted.has(id) };
    };
  }

  private computeOutput(s: Scope, kind: 'OUTLIERS' | 'TRENDS' | 'SCORE', cutoff: string, payload: Record<string, unknown>) {
    const prof = this.requireProfile(s);
    if (kind === 'OUTLIERS') {
      const cfg = (payload.outlierConfig as OutlierConfig | null) ?? prof.outlierConfig;
      const obs: Obs[] = this.videos({ kind: 'system', id: 'w' }, s.ws, s.ch).map((v) => ({ obsId: v.obsId, videoId: v.videoId, competitorId: v.competitorId, format: v.format, publishedAt: v.publishedAt, observedAt: v.observedAt, views: v.views, viewsStatus: v.viewsStatus, supersedes: v.supersedes, knownAt: v.supersedes ? v.createdAt : null }));
      const run = runOutliers(obs, cutoff, cfg);
      return { config: cfg, inputDigest: run.inputDigest, output: { ...run, sensitivity: outlierSensitivity(obs, cutoff, cfg) }, prof };
    }
    if (kind === 'TRENDS') {
      const pts = this.db.all<R>('SELECT * FROM research_trend_points WHERE workspace_id = ? AND channel_id = ? ORDER BY import_id, term, period_start', [s.ws, s.ch]).map((r) => ({
        importId: String(r.import_id), seriesKey: String(r.series_key), term: String(r.term), geo: String(r.geo), property: String(r.property), category: String(r.category), periodStart: String(r.period_start), granularity: String(r.granularity), value: r.value === null ? null : Number(r.value), flag: r.flag as TrendPointIn['flag'],
      }));
      const batches = this.db.all<R>(`SELECT id, meta_json FROM research_imports WHERE workspace_id = ? AND channel_id = ? AND schema_id = 'wr.trends-csv/1' AND status = 'COMMITTED'`, [s.ws, s.ch]).map((r) => ({ importId: String(r.id), retrievedAt: String((JSON.parse(String(r.meta_json)) as Record<string, string>).retrievedAt ?? '') }));
      const cfg = { ...DEFAULT_TREND_CONFIG, staleDays: prof.scoreConfig.staleDays.trend };
      const visible = batches.filter((b) => b.retrievedAt && b.retrievedAt <= cutoff);
      const ids = new Set(visible.map((b) => b.importId));
      const inputs = pts.filter((p) => ids.has(p.importId));
      return { config: cfg, inputDigest: sha256Hex(canonicalJson({ inputs, visible })), output: { trends: computeTrends(inputs, visible, cutoff, cfg) }, prof };
    }
    const cands = this.latestCandidates(s, cutoff);
    const ev = this.evidenceState(s, cutoff, prof);
    const inputs = cands.map((c) => ({ candidateId: c.candidateId, revision: c.revision, body: c.body }));
    const results = rankScores(inputs.map((i) => scoreCandidate(i, prof.scoreConfig, ev, inputs)));
    return { config: prof.scoreConfig, inputDigest: sha256Hex(canonicalJson({ inputs, cutoff })), output: { results }, prof };
  }

  private execCompute(c: ResearchClaim, worker: string): string {
    const kind = c.kind as 'OUTLIERS' | 'TRENDS' | 'SCORE';
    const cutoff = String(c.payload.cutoff);
    const r = this.computeOutput(c.s, kind, cutoff, c.payload);
    this.crash(`${kind.toLowerCase()}-before-adopt`);
    // result is serialized after adopt() runs inside the same transaction, so it carries the adopted run id.
    const res = { kind, cutoff, runId: null as string | null };
    return completeResearch(this.db, this.clock, c, worker, 'SUCCEEDED', { adopt: () => void (res.runId = this.writeRun(c, kind, r.config, cutoff, r.inputDigest, r.output, r.prof.dataClass)), result: res });
  }

  /** Build the A3 export (pure w.r.t. DB state at cutoff). Never mutates plans/calendars/intents. */
  buildExport(s: Scope, cutoff: string, runId: string): A3ResearchExport {
    const prof = this.requireProfile(s);
    const score = this.computeOutput(s, 'SCORE', cutoff, {});
    const results = (score.output as { results: ScoreResult[] }).results;
    const cands = new Map(this.latestCandidates(s, cutoff).map((c) => [`${c.candidateId}@${c.revision}`, c]));
    const all = this.loadEvidence(s).filter((e) => e.observedAt <= cutoff);
    const conflicted = new Set(assessClaims(all, cutoff).flatMap((x) => x.conflictingEvidenceIds));
    const sources = this.sources({ kind: 'system', id: 'x' }, s.ws, s.ch).map((x) => ({ sourceId: x.sourceId, status: x.status, statusReason: x.statusReason, evidenceCount: all.filter((e) => e.sourceId === x.sourceId).length }));
    const outl = this.latestRun({ kind: 'system', id: 'x' }, s.ws, s.ch, 'OUTLIERS');
    const unresolved: string[] = [];
    if (!all.some((e) => e.sourceId === 'google-trends') && !this.db.get('SELECT 1 FROM research_trend_points WHERE workspace_id = ? AND channel_id = ? LIMIT 1', [s.ws, s.ch])) unresolved.push('No Google Trends export imported: demand is not measured by search interest.');
    if (!outl || (outl.output as { counts: { scored: number } }).counts.scored === 0) unresolved.push('No competitor outlier ratios (video metric snapshots missing or too few peers): competitorEvidence stays unknown.');
    for (const x of sources.filter((x) => x.status !== 'AVAILABLE')) unresolved.push(`Source ${x.sourceId}: ${x.status} — ${x.statusReason}`.slice(0, 300));
    const body = {
      schemaVersion: A3_EXPORT_SCHEMA_VERSION, workspaceId: s.ws, channelId: s.ch, profileRevision: prof.revision, profileDigest: prof.digest, asOf: cutoff, researchRunId: runId, dataClass: prof.dataClass,
      sources,
      evidence: all.map((e) => ({ evidenceId: e.evidenceId, sourceId: e.sourceId, evidenceClass: e.evidenceClass, url: e.url, contentHash: e.contentHash, observedAt: e.observedAt, stale: freshness(e, cutoff, prof.scoreConfig.staleDays).status !== 'FRESH', conflicted: conflicted.has(e.evidenceId) })),
      candidates: results.filter((r) => cands.has(`${r.candidateId}@${r.revision}`)).map((r) => ({ candidate: cands.get(`${r.candidateId}@${r.revision}`)!, score: r })),
      mixScenarios: [
        { name: 'Evidence-weighted exploration', description: 'Rotate across pillars, weighting candidates by conservative score; keep held candidates out until their hold reasons are resolved.', basis: 'Scores and holds in this export; resource capacity unknown (A0 benchmark is a historical lower-information reference only).', isCalendar: false as const },
        ...(prof.body.formats.length > 1
          ? [{ name: 'Format split test', description: 'Pair a Short and a long-form treatment of the same top candidate to learn format fit before committing.', basis: `Profile formats: ${prof.body.formats.join(', ')}; no owned-channel analytics yet.`, isCalendar: false as const }]
          : []),
      ],
      measurementPlan: [
        `Audience geography (share of views from ${prof.body.targetMarkets.join('/')}) per video — YouTube Studio, owner-only analytics.`,
        `Age buckets as reported by YouTube Studio, kept separate (no conversion to the ${prof.body.ageBands.join(', ') || 'hypothesised'} band(s) from other bins).`,
        'Stayed-to-watch (Shorts) and average percentage viewed (long form).',
        'Shares, subscribers gained, and link clicks where available.',
        'Compare each video to the channel median at the same age, not to competitors’ lifetime views.',
      ],
      unresolved: unresolved.slice(0, 40),
      notACalendar: true as const,
    };
    const digest = sha256Hex(canonicalJson(body));
    return A3ResearchExportSchema.parse({ ...body, digest });
  }

  private execExport(c: ResearchClaim, worker: string): string {
    const cutoff = String(c.payload.cutoff);
    const runId = `rr-${c.id}-f${c.fence}`.slice(0, 64);
    const exp = this.buildExport(c.s, cutoff, runId);
    const root = this.researchRoot(c.s);
    const base = `_research/exports/${runId}`;
    const csvRows = exp.candidates.map((x) => [x.candidate.candidateId, x.candidate.revision, x.candidate.body.title, x.candidate.body.pillar, x.candidate.body.format, x.score.priority, x.score.conservativeScore, x.score.observedScore, x.score.coverage, x.score.confidence, x.score.holdReasons.join(' | '), x.candidate.reviewStatus]);
    const csv = toCsv(['candidate_id', 'revision', 'title', 'pillar', 'format', 'priority', 'conservative_score', 'observed_score', 'coverage', 'confidence', 'hold_reasons', 'review_status'], csvRows);
    const md = [
      `# A3 research export — ${exp.channelId}`, '', `- schema: ${exp.schemaVersion}`, `- as of: ${exp.asOf}`, `- data class: ${exp.dataClass}`, `- profile revision: ${exp.profileRevision}`, `- digest: ${exp.digest}`, '- **Not a calendar, not an approval.**', '',
      '| # | candidate | priority | conservative | coverage | holds |', '|---|---|---|---|---|---|',
      ...exp.candidates.map((x, i) => `| ${i + 1} | ${x.candidate.body.title.replace(/[|\n]/g, ' ')} | ${x.score.priority} | ${x.score.conservativeScore ?? 'n/a'} | ${Math.round(x.score.coverage * 100)}% | ${x.score.holdReasons.join('; ').replace(/[|\n]/g, ' ') || '-'} |`),
      '', '## Unresolved', ...exp.unresolved.map((u) => `- ${u}`), '',
    ].join('\n');
    const files = { json: `${base}/export.json`, csv: `${base}/candidates.csv`, md: `${base}/report.md` };
    writeFileAtomic(resolveForWrite(root, files.json), JSON.stringify(exp, null, 2));
    writeFileAtomic(resolveForWrite(root, files.csv), csv);
    writeFileAtomic(resolveForWrite(root, files.md), md);
    this.crash('export-before-adopt');
    const res = { digest: exp.digest, runId: null as string | null };
    return completeResearch(this.db, this.clock, c, worker, 'SUCCEEDED', {
      adopt: () => void (res.runId = this.writeRun(c, 'EXPORT', { schemaVersion: exp.schemaVersion }, cutoff, exp.digest, { digest: exp.digest, files, candidates: exp.candidates.length }, exp.dataClass)),
      result: res,
    });
  }

  private recordSource(s: Scope, sourceId: string, status: string, reason: string, detail: Record<string, unknown> = {}) {
    // checked_at is part of the key; a same-millisecond duplicate is not an error.
    this.db.run('INSERT OR IGNORE INTO research_source_checks(workspace_id, channel_id, source_id, checked_at, status, reason, detail_json) VALUES (?,?,?,?,?,?,?)', [s.ws, s.ch, sourceId, this.clock.nowIso(), status, reason.slice(0, 300), JSON.stringify(detail)]);
  }

  /** Allowlisted public reads only (GitHub repo metadata, HN search). Disabled unless the owner enabled public read. */
  private async execCollect(c: ResearchClaim, worker: string): Promise<string> {
    if (!this.publicReadEnabled(c.s.ws)) {
      this.recordSource(c.s, 'github', 'NOT_RUN', 'public read disabled by owner setting');
      return completeResearch(this.db, this.clock, c, worker, 'BLOCKED', { reason: 'PUBLIC_READ_DISABLED: enable with `wr research sources public-read on` (owner)' });
    }
    const rows: EvidenceRow[] = [];
    const now = this.clock.nowIso();
    const github = (c.payload.github as string[]) ?? [];
    const hn = (c.payload.hnQueries as string[]) ?? [];
    for (const repo of github) {
      const r = await safeFetchJson(`https://api.github.com/repos/${repo}`, { transport: this.transport });
      const j = z.object({ html_url: z.string(), stargazers_count: z.number().int().nonnegative(), pushed_at: z.string().nullable().optional(), created_at: z.string().optional(), license: z.object({ spdx_id: z.string().nullable() }).nullable().optional(), description: z.string().nullable().optional() }).passthrough().parse(r.json);
      rows.push({
        sourceId: 'github', evidenceClass: 'PUBLIC_READ_VERIFIED', url: `https://github.com/${repo}`, publishedAt: null, publishedReason: 'repository metadata (stars are a snapshot, not a publication)', retrievedAt: now, observedAt: now,
        region: 'GLOBAL', regionMeaning: 'MEASURED', locale: null, kind: 'popularity', claimKey: `github:${repo.toLowerCase()}:stars`, claimValue: String(j.stargazers_count), metricName: 'stars', metricUnit: 'count',
        metricDefinition: 'GitHub stargazers_count at observed_at (popularity proxy, not US demand or quality)', value: j.stargazers_count, valueReason: null,
        excerpt: `${repo}: ${String(j.description ?? '').slice(0, 300)} (license ${j.license?.spdx_id ?? 'unknown'})`.replace(/[\u0000-\u001f]/g, ' '), reliability: 'PRIMARY', syndicationOf: null, rights: 'LINK_AND_SHORT_EXCERPT', supersedes: null,
      });
    }
    for (const q of hn) {
      const r = await safeFetchJson(`https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=5`, { transport: this.transport });
      const j = z.object({ hits: z.array(z.object({ objectID: z.string().regex(/^\d{1,10}$/), title: z.string().nullable().optional(), points: z.number().int().nullable().optional(), num_comments: z.number().int().nullable().optional(), created_at: z.string().optional() }).passthrough()).max(50) }).passthrough().parse(r.json);
      for (const h of j.hits) {
        const created = h.created_at && !Number.isNaN(Date.parse(h.created_at)) ? new Date(Date.parse(h.created_at)).toISOString() : null;
        rows.push({
          sourceId: 'hackernews', evidenceClass: 'PUBLIC_READ_VERIFIED', url: `https://news.ycombinator.com/item?id=${h.objectID}`, publishedAt: created, publishedReason: created ? null : 'no created_at in API response', retrievedAt: now, observedAt: now,
          region: 'UNKNOWN', regionMeaning: 'UNKNOWN', locale: null, kind: 'discussion', claimKey: null, claimValue: null, metricName: 'points', metricUnit: 'count', metricDefinition: 'HN story points at observed_at (no demographic meaning)',
          value: h.points ?? null, valueReason: h.points == null ? 'points not present' : null, excerpt: `HN: ${String(h.title ?? '').slice(0, 300)} (${h.num_comments ?? '?'} comments)`.replace(/[\u0000-\u001f]/g, ' '), reliability: 'COMMUNITY', syndicationOf: null, rights: 'LINK_AND_SHORT_EXCERPT', supersedes: null,
        });
      }
    }
    let added = 0;
    const st = completeResearch(this.db, this.clock, c, worker, 'SUCCEEDED', {
      adopt: () => {
        for (const r of rows) {
          const dk = evidenceDedupKey(r);
          added += this.db.run(
            'INSERT OR IGNORE INTO research_evidence(workspace_id, channel_id, id, source_id, evidence_class, url, import_id, content_hash, published_at, published_reason, retrieved_at, observed_at, region, region_meaning, kind, claim_key, body_json, dedup_key, supersedes, created_at) VALUES (?,?,?,?,?,?,NULL,?,?,?,?,?,?,?,?,?,?,?,NULL,?)',
            [c.s.ws, c.s.ch, `ev-${dk.slice(0, 24)}`, r.sourceId, r.evidenceClass, r.url, evidenceContentHash(r), r.publishedAt, r.publishedReason, r.retrievedAt, r.observedAt, r.region, r.regionMeaning, r.kind, r.claimKey, JSON.stringify(r), dk, now],
          ).changes;
        }
        if (github.length) this.recordSource(c.s, 'github', 'AVAILABLE', `read ${github.length} repo(s)`);
        if (hn.length) this.recordSource(c.s, 'hackernews', 'AVAILABLE', `searched ${hn.length} quer(ies)`);
        this.db.run('INSERT INTO research_effects(workspace_id, channel_id, effect_key, job_id, fence, kind, detail_json, created_at) VALUES (?,?,?,?,?,?,?,?)', [c.s.ws, c.s.ch, `collect:${c.id}`, c.id, c.fence, 'COLLECT', JSON.stringify({ added }), now]);
      },
      result: { evidenceRows: rows.length },
    });
    return st;
  }

  /** Mark a failed collect's source status (rate limit / blocked) — called by the worker loop on handled errors. */
  noteSourceFailure(c: ResearchClaim, code: string, message: string) {
    if (c.kind !== 'COLLECT') return;
    const status = code === 'RATE_LIMITED' ? 'RATE_LIMITED' : code === 'SOURCE_BLOCKED' || code === 'NETWORK_BLOCKED' ? 'POLICY_BLOCKED' : 'UNAVAILABLE';
    for (const src of [...(((c.payload.github as string[]) ?? []).length ? ['github'] : []), ...(((c.payload.hnQueries as string[]) ?? []).length ? ['hackernews'] : [])]) this.recordSource(c.s, src, status, message);
  }
}

export type { ResearchJobKind };
export { CandidateBodySchema };
export type { CandidateBody };
