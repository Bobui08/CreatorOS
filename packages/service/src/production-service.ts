/**
 * WR-01.A4 production core: requests, stage execution on the EXISTING runs/jobs queue (one job per stage, chained via
 * job_deps; claim/lease/fence/cancel/retry reused), fenced atomic promotion of stage receipts, skip-on-same-input
 * restarts, downstream-only invalidation, path containment, one heavy render per host, TECH/CONTENT QA and a release
 * status computed from asset receipts. Nothing here publishes: runs are created with include_publish = 0 and no
 * publish intent is ever written. Engines are reached only through the frozen EngineAdapter interface.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { artefactTier,
  AppError, AssetReceiptInputSchema, CREATIVE_BUNDLE_EXAMPLE, CREATIVE_LIMITS, PROFESSIONAL_OUTPUT_CHARS, DEMONSTRABLE_ARTEFACT_KINDS, CREATIVE_BUNDLE_RULES, CreativeBundleSchema, CreativeProfileSchema, Id, redact, type CreativeProfile, PRODUCTION_STAGES, ProductionRequestSchema, ProductionStageSchema, bundleTotalSec, canonicalJson, digest, sha256Hex,
  type AssetReceipt, type CreativeBundle, type JobState, type ProductionRequest, type ProductionStage, type ReleaseState,
} from '@wr/contracts';
import {
  ArtifactStore, assertCanStartWork, assertOwnership, audit, authorizationProblems, claimNext, completeJob, correlationId, createRun, enqueueJob, getAuthorization, getChannel, getJob,
  getPlan, heartbeat, isOwner, listAccounts, listJobs, newId, planRejection, requireOwner, transitionJob, type Claimed, type Clock, type OwnerAuthority, type Principal,
} from '@wr/core';
import { scope, type Db, type Scope } from '@wr/storage';
import {
  assertContained, assertTreeClean, compileScene, copyTreeContained, dirBytes, ensureDirContained, killTree, manifestDiff, offlineGuardProblem, pidAlive, placeholderScene, processStartTime, realInside, sha256File, storyboard, techQa, treeManifest, voiceProvenanceProblem, voiceTimingAudit, kokoroVoiceId, voiceLinesOf, voiceSynthProblems, creativeGate, gateFailures, contactSheetTimes, CREATIVE_GATE_LIMITS, CREATIVE_LIMITS_V1, postRenderCreativeQa, postRenderFailures,
  artefactExcerpts, artefactUses, assembleNativeScene, audioQa, inputFileFor, authorGateProblems, buildAuthoringWorkspace, bundleStrings, forbiddenWordingProblems, requiredCodeProof, workspaceCaptures, compositionChecks, directorPack, importSceneInput, nativeFailures, newAuthoringWorkspace, proofProblems, readAuthoredComposition, resolveSceneInputs, runAuthorSession, type AuthorApproval, type AuthorConfig, type AuthoredComposition, type AuthorRequestKey, type DirectorPack, type InputReceipt, type ProofReport, type ProofTarget,
  type CompiledScene, type CreativeAgent, type EngineAdapter, type ManifestEntry, type PostRenderCreativeReport, type ReviewEvidence, type SceneStyle, type VoiceTimingAudit, type VoiceStem, type VoiceSynthReceipt,
} from '@wr/production';

type R = Record<string, string | number | null>;
export type EngineFactory = () => Promise<EngineAdapter>;
/**
 * A7 S4: prompt v2 states the cross-field bundle rules and carries a valid example (CR-A7-03: the A6 agy canary returned
 * INVALID_OUTPUT on a 396-char v1 input that never mentioned them), plus the channel's versioned creative profile (S3).
 */
export const PRODUCTION_AGENT_PROMPT_VERSION = 'production-script-prompt/5';
/**
 * A7 P1 (prompt v5): typed primitives, beats trimmed to the measured narration, the director pack (selected, pinned
 * skill snippets) and `artefactText` (verified first lines of hashed CODE_FILE artefacts, for verbatim code_view lines).
 */
/**
 * A7 P0-6 (RCA F1/F2): prompt v4 tells the agent what is actually rendered and gated. Numbers come from the gate and QA
 * limits themselves, so the prompt cannot drift from what blocks a storyboard.
 */
export const PRODUCTION_RENDER_RULES: readonly string[] = Object.freeze([
  'Only beats[].shots are drawn on screen. beat.visual, motion and transition are notes for the reviewer and are never rendered: give every beat shots.',
  `Blocking rules (checked on the compiled scene before any render): every beat has shots; text-only shots (kinetic, checklist, endcard, receipt_card, verdict_matrix, or a split / icon_scene without icons) fill at most ${CREATIVE_GATE_LIMITS.maxCardShare * 100}% of the runtime; never ${CREATIVE_GATE_LIMITS.maxSameTypeRun + 1} shots of one type in a row; the shot at 0 s shows the hook (not an endcard); at most ${CREATIVE_GATE_LIMITS.maxWordsOnScreenHard} words on screen in any shot; captions stay readable (<= ${CREATIVE_LIMITS_V1.maxCaptionCps} chars/s, >= ${CREATIVE_LIMITS_V1.minCaptionSec} s each).`,
  `Guidelines (reported to the reviewer): a new shot every 1.5-${CREATIVE_LIMITS_V1.maxHoldSec} s; at most ${CREATIVE_LIMITS_V1.maxWordsPerShot} words on screen per shot (a checklist or endcard may carry more); at least ${CREATIVE_LIMITS_V1.minDistinctShotTypes} shot types and ${CREATIVE_LIMITS_V1.minCameras} camera moves.`,
  'The narration is synthesized and measured before the storyboard; each beat then lasts its measured line plus at most 1 s of pause, never less than its shots need (hero, code_view, verdict_matrix 3 s; screen_capture, data_chart, receipt_card, checklist 2.5 s). Write about 2.6 spoken words per second: words in a beat <= beat seconds x 2.6; the hook line <= 7 words.',
  'Typed shots draw real data: data_chart, stat_counter and receipt_card from cited brief facts; code_view lines copied verbatim from artefactText; screen_capture and image only by a brief artefactId. The queue checks every artefact against its hashed file and rights receipt and blocks on any mismatch.',
  'voice.lines[].text is shown as the caption. Add "say" only when the voice must read it differently (spell acronyms like "W R", numbers as words), with the same meaning.',
  'claimsDemonstration is true only when demoAvailable is true (a recorded DEMO_CAPTURE is listed); otherwise false. A claimed demonstration without recorded proof is blocked.',
  'Shots render on the channel brand canvas; do not ask for colours or palettes.',
  'When brief.artefacts is present, the hook and the proof beats are about those artefacts: show what the title promises, not a description of it.',
]);
/** Creative-profile settings key: one profile per (workspace, channel); never shared across channels. */
export const creativeProfileKey = (ch: string) => `production.creative_profile:${ch}`;
export type ProfileRef = { profile: CreativeProfile; digest: string } | null;
/** The exact text a creative agent receives for a request's SCRIPT stage (exported so an owner can approve its digest first). */
export function productionAgentInput(req: Pick<ProductionRequest, 'contentKey' | 'claimIds' | 'language' | 'brandStyle' | 'format'> & { brief?: ProductionRequest['brief']; receipts?: Partial<ProductionRequest['receipts']> }, profile: ProfileRef = null, extra: { pack?: DirectorPack | null; artefactText?: Record<string, string[]> } = {}): string {
  const p = profile?.profile;
  return canonicalJson({
    promptVersion: PRODUCTION_AGENT_PROMPT_VERSION,
    task: 'Write a wr.creative-bundle/1 JSON for a 30-60 s 9:16 short. Output JSON only. Claims need sources; do not invent data.',
    rules: CREATIVE_BUNDLE_RULES,
    renderRules: PRODUCTION_RENDER_RULES,
    demoAvailable: !!req.receipts?.demo,
    example: CREATIVE_BUNDLE_EXAMPLE,
    contentKey: req.contentKey, claimIds: req.claimIds, language: req.language, brandStyle: req.brandStyle, format: req.format,
    // A7: present only when the request carries a brief, so inputs (and approved digests) without one are unchanged
    ...(req.brief ? { brief: req.brief, briefRule: 'Use only brief.facts; every claim cites fact ids in sourceIds; never use brief.forbidden wording (it is checked; a negated disclaimer such as "not legal advice" is allowed).' } : {}),
    // A7 P1: present only when given, so inputs (and approved digests) built without them are unchanged
    ...(extra.pack ? { directorPack: { version: extra.pack.version, digest: extra.pack.digest, files: extra.pack.files.map((f) => f.name), rules: extra.pack.text } } : {}),
    ...(extra.artefactText && Object.keys(extra.artefactText).length ? { artefactText: extra.artefactText } : {}),
    creativeProfile: p ? { id: p.profileId, revision: p.revision, digest: profile!.digest, positioning: p.positioning, audience: p.audience, tagline: p.tagline, formats: req.brief?.formatId ? p.formats.filter((f) => f.id === req.brief!.formatId) : p.formats, hookRules: p.hookRules, visualRules: p.visualRules, audioRules: p.audioRules, brand: p.brand, captions: p.captions, ...(p.structureRules ? { structureRules: p.structureRules } : {}), ...(p.scriptRules ? { scriptRules: p.scriptRules } : {}), ...(p.evidenceRules ? { evidenceRules: p.evidenceRules } : {}) } : null,
  });
}
/** A7 S4: bounded, redacted diagnostics of a rejected agent output (kept for review; never treated as a bundle). */
export function invalidOutputDiagnostics(text: string): { kind: 'TOO_LONG' | 'JSON_PARSE' | 'SCHEMA'; issues: Array<{ path: string; code: string; message: string }>; chars: number; sha256: string; excerpt: string } {
  const base = { chars: text.length, sha256: sha256Hex(text), excerpt: redact(text.slice(0, 4000)) };
  if (text.length > 24_000) return { kind: 'TOO_LONG', issues: [], ...base };
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    return { kind: 'JSON_PARSE', issues: [{ path: '', code: 'json', message: redact((e as Error).message).slice(0, 200) }], ...base };
  }
  const r = CreativeBundleSchema.safeParse(v);
  const issues = r.success ? [] : r.error.issues.slice(0, 25).map((i) => ({ path: i.path.join('.').slice(0, 120), code: String(i.code), message: redact(i.message).slice(0, 200) }));
  return { kind: 'SCHEMA', issues, ...base };
}
const STAGES = PRODUCTION_STAGES;
const slug = (st: ProductionStage) => st.toLowerCase().replace('_', '-');
const PILOT_KEY = 'production.pilot_channels';
const LOCK_KEY = 'production.render_lock';
const CARRIER_PLAN = 'a4-pilot-carrier';
const AGENT_BUDGET = { maxCallsPerDigest: 1, maxRepairs: 1 } as const;
/** R1 CR-A4-04: rights events live in the existing append-only receipts table (no schema migration). */
const RIGHTS_EVENT_KIND = 'ASSET_RIGHTS_EVENT';
const RIGHTS_ACTIONS = ['REVOKE', 'SUPERSEDE', 'EXPIRE'] as const;
type RightsAction = (typeof RIGHTS_ACTIONS)[number];
export interface AssetRightsEvent { eventId: string; targetReceiptId: string; action: RightsAction; effectiveAt: string; replacementReceiptId: string | null; reason: string; recordedAt: string; by: string }
export type EffectiveRightsStatus = 'CLEARED' | 'UNKNOWN' | 'RESTRICTED' | 'REVOKED' | 'EXPIRED' | 'SUPERSEDE_INVALID';
/** Receipt kinds whose file is an authored scene asset (hash-bound when fileSha256 is set). VOICE/CODE_ENGINE are produced or run at render time. */
const SCENE_BOUND_KINDS = new Set(['MUSIC', 'SFX', 'FONT', 'IMAGE', 'FOOTAGE', 'DEMO_CAPTURE']);
/** R1 CR-A4-03: paths the ENGINE writes into the sealed scene during a render (LumReels syncLib + HyperFrames cache). */
const ENGINE_MANAGED = ['lib/', '.hyperframes/'] as const;
const authored = (m: readonly ManifestEntry[]) => m.filter((x) => !ENGINE_MANAGED.some((p) => x.path.startsWith(p)));
/** R1 CR-A4-05: render ownership persisted in the render-lock row BEFORE the engine is spawned. */
interface RenderLockValue { holder: string; expiresAt: string; job?: { ws: string; ch: string; jobId: string; fence: number }; owner?: RenderOwnership }
export interface RenderOwnership { attemptId: string; host: string; workerPid: number; workerStart?: string | null; fence: number; state: 'SPAWNING' | 'RUNNING'; proc: { pid: number; startTime: string | null } | null; since: string }

export interface ProductionOptions {
  /** Root for production media; files live at <mediaRoot>/<ws>/<ch>/_production/<requestId>/<stage>/attempt-<fence>/. */
  mediaRoot: string;
  engineFactory?: EngineFactory | null;
  agents?: readonly CreativeAgent[];
  authority: OwnerAuthority | null;
  /** A7 quality-first: the approved native authoring session for PROFESSIONAL requests (CLI: --author ... --approve-author <digest>). */
  author?: ProfessionalAuthor | null;
  /** A7 quality-first: measures on the rendered page whether required proof pictures are really shown. */
  proofProbe?: ProofProbeFn | null;
}
export interface ProfessionalAuthor {
  config: AuthorConfig;
  approval: AuthorApproval | null;
  refsDir: string | null;
  auth: () => { loggedIn?: boolean | null; authMethod?: string | null; apiProvider?: string | null } | null;
  env?: NodeJS.ProcessEnv;
  /** tests inject a fake session; production uses runAuthorSession */
  run?: typeof runAuthorSession;
  workspaceRoot?: string;
}
export type ProofProbeFn = (sceneDir: string, targets: ProofTarget[], beats: Array<{ id: string; s: number; e: number }>) => Promise<ProofReport>;

type StageResult =
  | { kind: 'ACCEPT'; files: Array<{ abs: string; artifactKind: 'metadata' | 'script' | 'render' | 'qa' | 'release'; master?: boolean }>; detail: Record<string, unknown> }
  | { kind: 'JOB'; to: JobState; reason: string; errorClass?: string; retryDelayMs?: number; refundAttempt?: boolean };

export interface StageReceiptRow {
  receiptId: string; requestId: string; stage: ProductionStage; jobId: string; attemptFence: number; inputDigest: string; outputDigest: string; artifactIds: string[];
  engineVersion: string; outcome: string; accepted: boolean; detail: Record<string, unknown>; startedAt: string; endedAt: string; invalidatedAt: string | null; invalidatedReason: string | null;
}

export class ProductionService {
  private readonly db: Db;
  private readonly clock: Clock;
  private readonly store: ArtifactStore;
  private readonly o: ProductionOptions;
  private enginePromise: Promise<EngineAdapter> | null = null;
  /** In-process aborters of running stages (cancel => abort => engine kills its owned process tree). */
  private readonly running = new Map<string, AbortController>();
  /** R1 CR-A4-05: stage attempts executing in THIS process ('ws/ch/jobId#fence'). */
  private readonly runningAttempts = new Set<string>();
  readonly mediaRoot: string;

  constructor(db: Db, clock: Clock, store: ArtifactStore, o: ProductionOptions) {
    this.db = db;
    this.clock = clock;
    this.store = store;
    this.o = o;
    fs.mkdirSync(o.mediaRoot, { recursive: true });
    this.mediaRoot = fs.realpathSync.native(o.mediaRoot);
  }

  private sc(ws: string, ch: string): Scope {
    const s = scope(ws, ch);
    getChannel(this.db, s);
    return s;
  }
  private log(p: Principal, s: Scope, action: string, target: string, detail: Record<string, unknown> = {}) {
    audit(this.db, this.clock, { ws: s.ws, ch: s.ch, principal: p, action, target, detail, correlationId: correlationId() });
  }
  /** Per-channel media base (realpath-checked). Every production path is derived from validated ids, never request strings. */
  mediaBase(s: Scope): string {
    return ensureDirContained(this.mediaRoot, path.join(this.mediaRoot, s.ws, s.ch));
  }
  private requestDir(s: Scope, requestId: string) {
    return path.join(this.mediaBase(s), '_production', Id.parse(requestId));
  }
  /**
   * <media>/<ws>/<ch>/_production/<requestId>/<stage>/attempt-<fence>-<runId>/ : the job fence is unique per job, and a
   * restart creates new jobs (fence 1 again), so the run id keeps every attempt dir unique and never reused.
   */
  attemptDir(s: Scope, requestId: string, stage: ProductionStage, fence: number, runId: string): string {
    const d = path.join(this.requestDir(s, requestId), slug(stage), `attempt-${fence}-${Id.parse(runId)}`);
    return ensureDirContained(this.mediaRoot, d);
  }
  /** Select the engine for this process (CLI/worker). Never switches an engine already used by this process. */
  /** A7: the creative agents for this process, in failover order (CLI: owner-approved LIVE adapters per exact input digest). */
  setAgents(a: readonly CreativeAgent[]) {
    this.o.agents = a;
  }
  /** A7 quality-first: the approved authoring session and the proof probe for this process. */
  setAuthor(a: ProfessionalAuthor | null) {
    this.o.author = a;
  }
  setProofProbe(p: ProofProbeFn | null) {
    this.o.proofProbe = p;
  }
  /** What an authoring approval binds: the request (by content digest), so it never authors another video. */
  authorKeyFor(p: Principal, ws: string, ch: string, requestId: string): AuthorRequestKey {
    requireOwner(p, 'reading what an authoring approval binds');
    const { req } = this.loadRequest(this.sc(ws, ch), requestId);
    return { ws, ch, requestId, requestDigest: sha256Hex(canonicalJson(req)) };
  }
  /** A7: the exact SCRIPT-stage input of a stored request (what each provider receives), so the owner can approve its digest first. */
  agentInputFor(p: Principal, ws: string, ch: string, requestId: string) {
    requireOwner(p, 'reading the exact agent input of a production request');
    const s = this.sc(ws, ch);
    const { req } = this.loadRequest(s, requestId);
    const prof = this.creativeProfile(s);
    let input: string, pack: DirectorPack;
    try {
      ({ input, pack } = this.agentInput(s, req));
    } catch (e) {
      throw new AppError('VALIDATION_FAILED', (e as Error).message.slice(0, 200));
    }
    return { input, inputSha256: sha256Hex(input), inputChars: input.length, directorPack: { version: pack.version, digest: pack.digest, files: pack.files.map((f) => f.name), dropped: pack.dropped }, hasAuthoredBundle: !!req.creative, creativeProfile: prof ? { id: prof.profile.profileId, revision: prof.profile.revision, digest: prof.digest } : null, promptVersion: PRODUCTION_AGENT_PROMPT_VERSION };
  }
  /**
   * A7 P1: the exact agent input for a request: prompt, the director pack selected for its brief (format, artefact
   * kinds, demo) and the verified first lines of its hashed CODE_FILE artefacts. Throws when the pack fails its pins.
   */
  /** A7 CR-08: the engine's layout strip (raw gray frames) read back from inside the review folder; null when absent. */
  private layoutStrip(rdir: string, l: { file: string; fps: number; w: number; h: number } | null): ReviewEvidence['layout'] {
    if (!l || !fs.existsSync(l.file)) return null;
    assertContained(rdir, l.file, 'layout strip');
    const buf = fs.readFileSync(l.file);
    const n = l.w * l.h;
    if (n <= 0 || buf.length > 20_000_000) return null;
    const frames: Uint8Array[] = [];
    for (let k = 0; k + n <= buf.length; k += n) frames.push(new Uint8Array(buf.subarray(k, k + n)));
    return { fps: l.fps, w: l.w, h: l.h, frames };
  }
  /** A7 CR-04: the verified text of the code artefacts a Professional bundle shows (for the workspace's phone-size captures). */
  private authoringCode(s: Scope, req: ProductionRequest, code: Readonly<Record<string, { sha256: string }>>): Record<string, { text: string; source: string }> {
    const out: Record<string, { text: string; source: string }> = {};
    for (const [id, c] of Object.entries(code)) {
      const f = inputFileFor(this.inputsDir(s), c.sha256);
      if ('problem' in f) continue;
      const bytes = fs.readFileSync(f.file);
      if (sha256Hex(bytes) !== c.sha256) continue;
      out[id] = { text: bytes.toString('utf8'), source: req.brief?.artefacts?.find((a) => a.id === id)?.source ?? id };
    }
    return out;
  }
  private agentInput(s: Scope, req: ProductionRequest): { input: string; pack: DirectorPack } {
    const pack = directorPack({ formatId: req.brief?.formatId, mode: req.brief?.mode, production: req.brief?.production, artefactKinds: (req.brief?.artefacts ?? []).map((a) => a.kind), demo: !!req.receipts.demo });
    const artefactText = req.brief?.artefacts?.length ? artefactExcerpts(req.brief.artefacts, this.inputsDir(s)) : {};
    return { input: productionAgentInput(req, this.creativeProfile(s), { pack, artefactText }), pack };
  }
  setEngineFactory(f: EngineFactory | null) {
    if (this.enginePromise) throw new AppError('CONFLICT', 'engine already initialised in this process');
    this.o.engineFactory = f;
  }
  get engineConfigured() {
    return !!this.o.engineFactory;
  }
  private async engine(): Promise<EngineAdapter> {
    if (!this.o.engineFactory) throw new AppError('NOT_IMPLEMENTED', 'ENGINE_NOT_AVAILABLE: no production engine configured in this process');
    this.enginePromise ??= this.o.engineFactory();
    return this.enginePromise;
  }

  // ---------------- pilot flag (minimal mechanism: settings key, owner-only, account-less channels only) ----------------
  isPilotChannel(s: Scope): boolean {
    const v = this.db.get<{ v: string }>('SELECT value_json AS v FROM settings WHERE workspace_id = ? AND key = ?', [s.ws, PILOT_KEY])?.v;
    try {
      return Array.isArray(JSON.parse(v ?? '[]')) && (JSON.parse(v ?? '[]') as string[]).includes(s.ch);
    } catch {
      return false;
    }
  }
  setPilotChannel(p: Principal, ws: string, ch: string, enabled: boolean) {
    requireOwner(p, 'flagging an isolated pilot channel');
    const s = this.sc(ws, ch);
    if (enabled && listAccounts(this.db, s).length) throw new AppError('CONFLICT', 'PILOT_CHANNEL_HAS_ACCOUNTS: an isolated pilot channel must have no publishing accounts');
    const cur = new Set<string>(JSON.parse(this.db.get<{ v: string }>('SELECT value_json AS v FROM settings WHERE workspace_id = ? AND key = ?', [ws, PILOT_KEY])?.v ?? '[]') as string[]);
    if (enabled) cur.add(ch);
    else cur.delete(ch);
    this.db.run('INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES (?,?,?,?) ON CONFLICT(workspace_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at', [ws, PILOT_KEY, JSON.stringify([...cur].sort()), this.clock.nowIso()]);
    this.log(p, s, enabled ? 'production.pilot.flag' : 'production.pilot.unflag', ch);
    return { channelId: ch, pilot: enabled };
  }

  // ---------------- asset / rights receipts (append-only) ----------------
  addAssetReceipt(p: Principal, ws: string, ch: string, raw: unknown): AssetReceipt {
    requireOwner(p, 'recording an asset/rights receipt');
    const s = this.sc(ws, ch);
    const r = AssetReceiptInputSchema.parse(raw);
    if (this.db.get('SELECT 1 AS x FROM production_asset_receipts WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, r.receiptId])) throw new AppError('CONFLICT', 'receipt id exists (receipts are append-only; record a new id)');
    this.db.run(
      `INSERT INTO production_asset_receipts(workspace_id, channel_id, id, kind, source, license, license_url, attribution, restrictions, file_sha256, verified_by, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [s.ws, s.ch, r.receiptId, r.kind, r.source, r.license, r.licenseUrl, r.attribution, r.restrictions, r.fileSha256, r.verifiedBy, r.status, p.kind, this.clock.nowIso()],
    );
    this.log(p, s, 'production.asset_receipt.add', r.receiptId, { kind: r.kind, status: r.status, verifiedBy: r.verifiedBy });
    return this.assetReceipts(s).find((x) => x.receiptId === r.receiptId)!;
  }
  private assetReceipts(s: Scope): AssetReceipt[] {
    return this.db.all<R>('SELECT * FROM production_asset_receipts WHERE workspace_id = ? AND channel_id = ? ORDER BY created_at, id', [s.ws, s.ch]).map((r) => ({
      workspaceId: s.ws, channelId: s.ch, receiptId: String(r.id), kind: r.kind as AssetReceipt['kind'], source: String(r.source), license: String(r.license), licenseUrl: (r.license_url as string) ?? null,
      attribution: String(r.attribution), restrictions: String(r.restrictions), fileSha256: (r.file_sha256 as string) ?? null, verifiedBy: r.verified_by as AssetReceipt['verifiedBy'], status: r.status as AssetReceipt['status'], createdAt: String(r.created_at),
    }));
  }
  listAssetReceipts(_p: Principal, ws: string, ch: string) {
    return this.assetReceipts(this.sc(ws, ch));
  }
  /** A7 P1: the channel's content-addressed scene inputs (<media>/<ws>/<ch>/_inputs/<sha256>.<ext>). */
  private inputsDir(s: Scope): string {
    return ensureDirContained(this.mediaRoot, path.join(this.mediaBase(s), '_inputs'));
  }
  /** A7 P1: receipts with their EFFECTIVE rights (a superseded receipt resolves to its replacement's terms). */
  private inputReceipts(s: Scope): Map<string, InputReceipt> {
    const base = new Map(this.assetReceipts(s).map((x) => [x.receiptId, x]));
    const out = new Map<string, InputReceipt>();
    for (const [id, e] of this.effectiveRights(s)) {
      const r = base.get(e.via.at(-1) ?? id) ?? base.get(id)!;
      out.set(id, { receiptId: id, kind: e.kind, status: e.status, fileSha256: e.fileSha256, license: r.license, attribution: r.attribution, source: r.source });
    }
    return out;
  }
  /** A7 P1: the owner adds a picture or code file to the channel's scene inputs (hash-named, type-sniffed, size-capped). */
  importSceneInput(p: Principal, ws: string, ch: string, file: string) {
    requireOwner(p, 'adding a scene input file');
    const s = this.sc(ws, ch);
    const out = importSceneInput(this.inputsDir(s), file);
    this.log(p, s, 'production.input.import', out.sha256, { ext: out.ext, bytes: out.bytes });
    return { sha256: out.sha256, ext: out.ext, bytes: out.bytes };
  }

  // ---------------- R1 CR-A4-04: rights revocation / supersession / expiry (append-only events; owner-only) ----------------
  /**
   * Record an owner rights event against an existing asset receipt. Append-only (the `receipts` table refuses UPDATE and
   * DELETE); nothing is erased. REVOKE and EXPIRE take effect at `effectiveAt` (past or future); SUPERSEDE points the receipt
   * at a replacement receipt of the same kind (its status and file hash then govern). Rights are re-evaluated before RENDER,
   * before REVIEW_READY and on every release-status read.
   */
  recordRightsEvent(p: Principal, ws: string, ch: string, raw: unknown): AssetRightsEvent {
    requireOwner(p, 'recording an asset rights revocation/supersession');
    const s = this.sc(ws, ch);
    const b = (raw ?? {}) as Record<string, unknown>;
    const allowed = new Set(['eventId', 'targetReceiptId', 'action', 'effectiveAt', 'replacementReceiptId', 'reason']);
    const extra = Object.keys(b).filter((k) => !allowed.has(k));
    if (extra.length) throw new AppError('VALIDATION_FAILED', `unknown field(s): ${extra.join(', ')}`);
    const eventId = Id.parse(b.eventId);
    const target = Id.parse(b.targetReceiptId);
    const action = String(b.action) as RightsAction;
    if (!RIGHTS_ACTIONS.includes(action)) throw new AppError('VALIDATION_FAILED', `action must be one of ${RIGHTS_ACTIONS.join('|')}`);
    const effectiveAt = String(b.effectiveAt ?? '');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(effectiveAt) || !Number.isFinite(Date.parse(effectiveAt))) throw new AppError('VALIDATION_FAILED', 'effectiveAt must be an ISO-8601 UTC instant');
    const reason = String(b.reason ?? '').trim();
    if (reason.length < 3 || reason.length > 500) throw new AppError('VALIDATION_FAILED', 'reason (3-500 chars) is required');
    const receipts = new Map(this.assetReceipts(s).map((x) => [x.receiptId, x]));
    const t = receipts.get(target);
    if (!t) throw new AppError('NOT_FOUND', 'target receipt not found in this channel');
    let replacement: string | null = null;
    if (action === 'SUPERSEDE') {
      replacement = Id.parse(b.replacementReceiptId);
      const r = receipts.get(replacement);
      if (!r) throw new AppError('NOT_FOUND', 'replacement receipt not found in this channel');
      if (replacement === target || r.kind !== t.kind) throw new AppError('VALIDATION_FAILED', 'replacement must be a different receipt of the same kind');
    } else if (b.replacementReceiptId !== undefined && b.replacementReceiptId !== null) throw new AppError('VALIDATION_FAILED', 'replacementReceiptId is only valid for SUPERSEDE');
    const key = `asset-rights:${s.ws}:${s.ch}:${eventId}`;
    if (this.db.get('SELECT 1 AS x FROM receipts WHERE effect_key = ?', [key])) throw new AppError('CONFLICT', 'rights event id exists (events are append-only; record a new id)');
    const ev: AssetRightsEvent = { eventId, targetReceiptId: target, action, effectiveAt, replacementReceiptId: replacement, reason, recordedAt: this.clock.nowIso(), by: p.kind };
    this.db.run(`INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,NULL,?,?)`, [s.ws, s.ch, newId('rgt'), key, RIGHTS_EVENT_KIND, JSON.stringify(ev), ev.recordedAt]);
    this.log(p, s, 'production.asset_rights.event', target, { eventId, action, effectiveAt, replacement });
    return ev;
  }
  private rightsEvents(s: Scope): AssetRightsEvent[] {
    return this.db
      .all<{ b: string }>('SELECT body_json AS b FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind = ? ORDER BY created_at, id', [s.ws, s.ch, RIGHTS_EVENT_KIND])
      .map((r) => JSON.parse(r.b) as AssetRightsEvent);
  }
  listRightsEvents(_p: Principal, ws: string, ch: string) {
    return this.rightsEvents(this.sc(ws, ch));
  }
  /** Effective rights of every receipt at `atIso` (events effective at or before it apply; supersession is followed). */
  effectiveRights(s: Scope, atIso = this.clock.nowIso()): Map<string, { status: EffectiveRightsStatus; fileSha256: string | null; kind: string; via: string[] }> {
    const base = new Map(this.assetReceipts(s).map((x) => [x.receiptId, x]));
    const at = Date.parse(atIso);
    const evs = this.rightsEvents(s).filter((e) => Date.parse(e.effectiveAt) <= at);
    const out = new Map<string, { status: EffectiveRightsStatus; fileSha256: string | null; kind: string; via: string[] }>();
    const evalOne = (id: string, seen: string[]): { status: EffectiveRightsStatus; fileSha256: string | null; kind: string; via: string[] } => {
      const r = base.get(id)!;
      const mine = evs.filter((e) => e.targetReceiptId === id);
      if (mine.some((e) => e.action === 'REVOKE')) return { status: 'REVOKED', fileSha256: r.fileSha256, kind: r.kind, via: [...seen, id] };
      if (mine.some((e) => e.action === 'EXPIRE')) return { status: 'EXPIRED', fileSha256: r.fileSha256, kind: r.kind, via: [...seen, id] };
      const sup = mine.filter((e) => e.action === 'SUPERSEDE').at(-1);
      if (sup?.replacementReceiptId) {
        if (seen.includes(sup.replacementReceiptId) || seen.length > 8 || !base.has(sup.replacementReceiptId)) return { status: 'SUPERSEDE_INVALID', fileSha256: r.fileSha256, kind: r.kind, via: [...seen, id] };
        return evalOne(sup.replacementReceiptId, [...seen, id]);
      }
      return { status: r.status, fileSha256: r.fileSha256, kind: r.kind, via: [...seen, id] };
    };
    for (const id of base.keys()) out.set(id, evalOne(id, []));
    return out;
  }
  /**
   * Rights problems that block RENDER / REVIEW_READY (and release): a used receipt that is REVOKED, EXPIRED, has a broken
   * supersession chain, or (scene-bound kinds with a file hash) whose hash is not a file of the scene being rendered/accepted.
   * UNKNOWN/RESTRICTED stay release-pending (A4 semantics), they do not block a render.
   */
  rightsProblems(s: Scope, req: ProductionRequest, sceneShas: Set<string> | null): string[] {
    const eff = this.effectiveRights(s);
    const out: string[] = [];
    for (const id of this.usedReceiptIds(s, req)) {
      const e = eff.get(id);
      if (!e) {
        out.push(`RECEIPT_${id}_MISSING`);
        continue;
      }
      if (e.status === 'REVOKED' || e.status === 'EXPIRED' || e.status === 'SUPERSEDE_INVALID') out.push(`RECEIPT_${id}_${e.status}`);
      else if (sceneShas && e.fileSha256 && SCENE_BOUND_KINDS.has(e.kind) && !sceneShas.has(e.fileSha256)) out.push(`RECEIPT_${id}_ASSET_HASH_CHANGED`);
    }
    return [...new Set(out)].sort();
  }
  /** sha256 set of the authored scene accepted at VALIDATE (from its verified scene-manifest.json), or null if none. */
  private validatedSceneShas(s: Scope, requestId: string): Set<string> | null {
    const m = this.validatedManifest(s, requestId);
    return m ? new Set(m.map((x) => x.sha256)) : null;
  }
  private validatedManifest(s: Scope, requestId: string): ManifestEntry[] | null {
    const a = this.accepted(s, requestId, 'VALIDATE');
    if (!a) return null;
    for (const id of a.artifactIds) {
      const ref = this.store.get(this.db, s, id);
      if (!ref.relPath.endsWith('/scene-manifest.json')) continue;
      const m = JSON.parse(this.readProductionFile(s, id).toString('utf8')) as { files: ManifestEntry[] };
      if (digest(m.files) !== a.detail.sceneManifestDigest) throw new AppError('VALIDATION_FAILED', 'SCENE_INTEGRITY: VALIDATE manifest does not match its receipt');
      return m.files;
    }
    return null;
  }
  /** Manifest of the authored scene as registered by the accepted STORYBOARD (artifact hashes, the source of truth). */
  private storyboardManifest(s: Scope, requestId: string): { dir: string; files: ManifestEntry[] } | null {
    const a = this.accepted(s, requestId, 'STORYBOARD');
    if (!a) return null;
    const sb = this.acceptedFileOf(s, requestId, 'STORYBOARD', 'storyboard.json');
    if (!sb) return null;
    const dir = path.join(path.dirname(sb), 'scene');
    const base = this.mediaBase(s);
    const files: ManifestEntry[] = [];
    for (const id of a.artifactIds) {
      const ref = this.store.get(this.db, s, id);
      const abs = path.join(base, ...ref.relPath.split('/'));
      const rel = path.relative(dir, abs);
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
      files.push({ path: rel.split(path.sep).join('/'), bytes: ref.bytes, sha256: ref.sha256 });
    }
    return { dir, files: files.sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0)) };
  }

  // ---------------- requests ----------------
  /** A3 gates for PLANNER mode (entry, start, PREPARE and before RENDER). Empty list = pass. Never approves anything. */
  gateProblems(s: Scope, req: ProductionRequest): string[] {
    const out: string[] = [];
    // A7 P0-7 (RCA F8): an agent-written short needs something to SHOW. A brief without a demonstrable artefact (licence /
    // price facts only) is HELD before any agent call; a PLANNER request for an agent script needs such a brief.
    const agentWritten = !req.creative;
    if (agentWritten && (req.brief || req.mode === 'PLANNER') && !req.brief?.artefacts?.some((a) => DEMONSTRABLE_ARTEFACT_KINDS.has(a.kind))) out.push('BRIEF_NO_DEMONSTRABLE_ARTEFACT');
    if (req.mode !== 'PLANNER') return out;
    if (this.isPilotChannel(s)) out.push('PILOT_CHANNEL_CANNOT_RUN_PLANNER_MODE');
    const ref = req.planRef!;
    let plan;
    try {
      plan = getPlan(this.db, s, ref.planId, ref.version);
    } catch {
      return [...out, 'PLAN_MISSING'];
    }
    const slot = plan.body.slots.find((x) => x.slotId === ref.slotId);
    if (!slot) out.push('SLOT_MISSING');
    else {
      if (slot.readiness !== undefined && slot.readiness !== 'READY') out.push('SLOT_NOT_READY');
      if (slot.format !== 'short') out.push('SLOT_FORMAT_NOT_SHORT');
      const expectedKey = `${s.ch}:${slot.candidateRef?.candidateId ?? slot.slotId}`;
      if (req.contentKey !== expectedKey) out.push('CONTENT_KEY_MISMATCH');
      if (req.candidateRef && (req.candidateRef.candidateId !== slot.candidateRef?.candidateId || req.candidateRef.revision !== slot.candidateRef?.revision)) out.push('CANDIDATE_MISMATCH');
    }
    if (planRejection(this.db, s, ref.planId, ref.version)) out.push('PLAN_REJECTED');
    let auth;
    try {
      auth = getAuthorization(this.db, s, ref.authorizationId);
    } catch {
      return [...new Set([...out, 'AUTHORIZATION_MISSING'])];
    }
    if (auth.scope.planId !== ref.planId || auth.scope.planVersion !== ref.version) out.push('AUTHORIZATION_SCOPE_MISMATCH');
    if (slot && !auth.scope.formats.includes(slot.format)) out.push('SCOPE_FORMAT_MISMATCH');
    if (slot && !auth.scope.pillars.includes(slot.pillar)) out.push('SCOPE_PILLAR_MISMATCH');
    out.push(...authorizationProblems(this.db, this.o.authority, this.clock, s, auth));
    return [...new Set(out)];
  }

  createRequest(p: Principal, ws: string, ch: string, raw: unknown) {
    requireOwner(p, 'creating a production request');
    const s = this.sc(ws, ch);
    const req = ProductionRequestSchema.parse(raw);
    if (req.channelId !== ch) throw new AppError('SCOPE_VIOLATION', 'request channelId differs from the route channel');
    const pilot = this.isPilotChannel(s);
    if (req.mode === 'ISOLATED_PILOT' && !pilot) throw new AppError('FORBIDDEN', 'ISOLATED_PILOT requests run only in a channel flagged as an isolated pilot (wr production pilot <ch> on)');
    const known = new Set(this.assetReceipts(s).map((x) => x.receiptId));
    const refs = [...req.receipts.rights, ...(req.receipts.demo ? [req.receipts.demo] : []), ...(req.creative?.bundle.assets.map((a) => a.receiptId).filter((x): x is string => !!x) ?? [])];
    const missing = refs.filter((x) => !known.has(x));
    if (missing.length) throw new AppError('VALIDATION_FAILED', `unknown asset receipt id(s) in this channel: ${[...new Set(missing)].slice(0, 5).join(', ')}`);
    if (this.db.get('SELECT 1 AS x FROM production_requests WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, req.requestId])) throw new AppError('CONFLICT', 'requestId exists (requests are immutable; use a new id)');
    const problems = this.gateProblems(s, req);
    const now = this.clock.nowIso();
    this.db.run(
      `INSERT INTO production_requests(workspace_id, channel_id, id, mode, content_key, request_json, digest, status, held_reasons_json, run_id, redo_json, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,NULL,'{}',?,?,?)`,
      [s.ws, s.ch, req.requestId, req.mode, req.contentKey, canonicalJson(req), digest(req), problems.length ? 'HELD' : 'CREATED', JSON.stringify(problems), p.kind, now, now],
    );
    this.log(p, s, 'production.request.create', req.requestId, { mode: req.mode, contentKey: req.contentKey, digest: digest(req), held: problems });
    return this.status(p, ws, ch, req.requestId);
  }

  private loadRequest(s: Scope, requestId: string) {
    const r = this.db.get<R>('SELECT * FROM production_requests WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, Id.parse(requestId)]);
    if (!r) throw new AppError('NOT_FOUND', 'production request not found in this channel');
    const req = ProductionRequestSchema.parse(JSON.parse(String(r.request_json)));
    if (digest(req) !== r.digest) throw new AppError('VALIDATION_FAILED', 'REQUEST_DIGEST_MISMATCH: stored request does not match its digest');
    return { req, status: String(r.status), held: JSON.parse(String(r.held_reasons_json)) as string[], runId: (r.run_id as string) ?? null, redo: JSON.parse(String(r.redo_json)) as Record<string, number>, digest: String(r.digest), createdAt: String(r.created_at), createdBy: String(r.created_by) };
  }
  /**
   * A5.R1 CR-A5-13: rights snapshot for the A5 publisher: the ACTUAL used asset receipts with their effective status,
   * the rendered master and the A4 release reasons that keep rights pending. Null when the production does not exist.
   */
  a5RightsSnapshot(s: Scope, requestId: string): { contentId: string; masterSha256: string; receipts: Array<{ receiptId: string; kind: string; status: string; fileSha256: string | null }>; pending: string[] } | null {
    let r;
    try {
      r = this.loadRequest(s, requestId);
    } catch {
      return null;
    }
    const eff = this.effectiveRights(s);
    const receipts = [...this.usedReceiptIds(s, r.req)].map((id) => {
      const e = eff.get(id);
      return { receiptId: id, kind: e?.kind ?? 'MISSING', status: e?.status ?? 'MISSING', fileSha256: e?.fileSha256 ?? null };
    });
    const rel = this.release(s, r.req);
    return { contentId: requestId, masterSha256: this.master(s, requestId)?.sha256 ?? '', receipts, pending: rel.rightsPending };
  }
  private setRequestState(s: Scope, requestId: string, status: string, held: string[], runId?: string) {
    this.db.run(`UPDATE production_requests SET status = ?, held_reasons_json = ?, run_id = coalesce(?, run_id), updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?`, [status, JSON.stringify(held), runId ?? null, this.clock.nowIso(), s.ws, s.ch, requestId]);
  }

  /** Pilot runs need a plan row (runs.plan_id FK): a system carrier plan with ZERO slots, never approvable into publishing. */
  private carrierPlan(s: Scope): { planId: string; version: number } {
    const ex = this.db.get<{ version: number }>('SELECT version FROM plans WHERE workspace_id = ? AND channel_id = ? AND plan_id = ? ORDER BY version DESC LIMIT 1', [s.ws, s.ch, CARRIER_PLAN]);
    if (ex) return { planId: CARRIER_PLAN, version: Number(ex.version) };
    const ch = getChannel(this.db, s);
    const today = this.clock.nowIso().slice(0, 10);
    const body = { schemaVersion: 'wr.plan/1.0', title: 'A4 ISOLATED PILOT production carrier (no slots; not a publishing plan)', timezone: ch.timezone, window: { start: today, end: today }, maxPerDay: 0, slots: [], notes: 'System carrier for isolated pilot production runs (include_publish = 0). It has no slots, so nothing can be scheduled or published from it.' };
    this.db.run('INSERT INTO plans(workspace_id, channel_id, plan_id, version, body_json, digest, proposed_by, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)', [s.ws, s.ch, CARRIER_PLAN, 1, JSON.stringify(body), digest(body), 'system', 'PROPOSED', this.clock.nowIso()]);
    return { planId: CARRIER_PLAN, version: 1 };
  }

  /** Owner-only start (or restart): re-checks the gates, then enqueues one job per stage on the existing queue. */
  start(p: Principal, ws: string, ch: string, requestId: string) {
    requireOwner(p, 'starting production');
    const s = this.sc(ws, ch);
    assertCanStartWork(this.db, { sideEffect: false });
    const r = this.loadRequest(s, requestId);
    if (r.runId && listJobs(this.db, s, { runId: r.runId }).some((j) => !['SUCCEEDED', 'CANCELLED', 'FAILED_FINAL'].includes(j.state))) throw new AppError('CONFLICT', 'this request already has an active run; cancel or retry it');
    if (r.req.mode === 'ISOLATED_PILOT' && !this.isPilotChannel(s)) throw new AppError('FORBIDDEN', 'channel is no longer flagged as an isolated pilot');
    const problems = this.gateProblems(s, r.req);
    if (problems.length) {
      this.setRequestState(s, requestId, 'HELD', problems);
      this.log(p, s, 'production.request.held', requestId, { reasons: problems });
      return { ...this.status(p, ws, ch, requestId), started: false };
    }
    const runId = newId('prun');
    this.db.tx(() => {
      const plan = r.req.mode === 'PLANNER' ? { planId: r.req.planRef!.planId, version: r.req.planRef!.version } : this.carrierPlan(s);
      createRun(this.db, this.clock, s, {
        id: runId, planId: plan.planId, planVersion: plan.version, authorizationId: r.req.mode === 'PLANNER' ? r.req.planRef!.authorizationId : null, slotId: r.req.mode === 'PLANNER' ? r.req.planRef!.slotId : 'pilot',
        scenario: { kind: 'A4_PRODUCTION', requestId, mode: r.req.mode }, includePublish: false, createdBy: p.kind,
      });
      let prev: string | null = null;
      for (const st of STAGES) {
        const id = `${runId}-${slug(st)}`;
        enqueueJob(this.db, this.clock, s, { id, runId, kind: 'production', payload: { requestId, stage: st }, dependsOn: prev ? [prev] : [], maxAttempts: 3 });
        prev = id;
      }
      this.setRequestState(s, requestId, 'ACTIVE', [], runId);
    });
    this.log(p, s, 'production.start', requestId, { runId, mode: r.req.mode, includePublish: false });
    return { ...this.status(p, ws, ch, requestId), started: true };
  }

  cancel(p: Principal, ws: string, ch: string, requestId: string) {
    requireOwner(p, 'cancelling production');
    const s = this.sc(ws, ch);
    const r = this.loadRequest(s, requestId);
    const touched: string[] = [];
    // One IMMEDIATE tx: the job snapshot cannot race a worker completing a stage in another process (stress finding:
    // SUCCEEDED -> CANCELLED was attempted on a job finished between the listing and the transition).
    this.db.tx(() => {
      if (r.runId) {
        for (const j of listJobs(this.db, s, { runId: r.runId })) {
          if (['SUCCEEDED', 'CANCELLED', 'FAILED_FINAL'].includes(j.state)) continue;
          transitionJob(this.db, this.clock, s, j.id, 'CANCELLED', { reason: 'cancelled by owner' });
          touched.push(j.id);
        }
      }
      this.setRequestState(s, requestId, 'CANCELLED', r.held);
    });
    for (const id of touched) this.running.get(`${s.ws}/${s.ch}/${id}`)?.abort();
    this.log(p, s, 'production.cancel', requestId, { jobs: touched });
    return this.status(p, ws, ch, requestId);
  }

  retry(p: Principal, ws: string, ch: string, requestId: string) {
    requireOwner(p, 'retrying production');
    const s = this.sc(ws, ch);
    const r = this.loadRequest(s, requestId);
    if (!r.runId) throw new AppError('CONFLICT', 'not started');
    const problems = this.gateProblems(s, r.req);
    if (problems.length) {
      this.setRequestState(s, requestId, 'HELD', problems);
      return { ...this.status(p, ws, ch, requestId), retried: [] as string[] };
    }
    const retried: string[] = [];
    for (const j of listJobs(this.db, s, { runId: r.runId })) {
      if (!['FAILED_FINAL', 'BLOCKED', 'WAITING_AGENT'].includes(j.state)) continue;
      transitionJob(this.db, this.clock, s, j.id, 'QUEUED', { allowFrom: ['BLOCKED', 'WAITING_AGENT', 'FAILED_FINAL'], grantAttempts: j.state === 'FAILED_FINAL' || j.attempts >= j.maxAttempts ? 2 : 0, reason: 'retry granted by owner' });
      retried.push(j.id);
    }
    this.setRequestState(s, requestId, 'ACTIVE', []);
    this.log(p, s, 'production.retry', requestId, { jobs: retried });
    return { ...this.status(p, ws, ch, requestId), retried };
  }

  /** Owner asks to redo a stage on the next start: its input digest changes, so it and (if its output changes) everything downstream re-run. */
  redo(p: Principal, ws: string, ch: string, requestId: string, stage: string) {
    requireOwner(p, 'redoing a production stage');
    const s = this.sc(ws, ch);
    const st = ProductionStageSchema.parse(stage);
    const r = this.loadRequest(s, requestId);
    if (r.runId && listJobs(this.db, s, { runId: r.runId }).some((j) => !['SUCCEEDED', 'CANCELLED', 'FAILED_FINAL', 'BLOCKED', 'WAITING_AGENT'].includes(j.state))) throw new AppError('CONFLICT', 'request is running; cancel first');
    const redo = { ...r.redo, [st]: (r.redo[st] ?? 0) + 1 };
    this.db.run('UPDATE production_requests SET redo_json = ?, updated_at = ? WHERE workspace_id = ? AND channel_id = ? AND id = ?', [JSON.stringify(redo), this.clock.nowIso(), s.ws, s.ch, requestId]);
    this.log(p, s, 'production.redo', requestId, { stage: st, n: redo[st] });
    return { requestId, stage: st, redo };
  }

  /** Human playback review of the accepted master (CONTENT_QA input). Owner only; one review per master revision. */
  recordHumanReview(p: Principal, ws: string, ch: string, requestId: string, b: { artifactId: string; verdict: 'PASS' | 'FAIL'; notes: string }) {
    requireOwner(p, 'recording a human playback review');
    const s = this.sc(ws, ch);
    this.loadRequest(s, requestId);
    const master = this.master(s, requestId);
    if (!master || master.id !== b.artifactId) throw new AppError('CONFLICT', 'review must name the currently accepted master artifact of this request');
    const key = `human-review:${s.ws}:${s.ch}:${requestId}:${b.artifactId}`;
    if (this.db.get('SELECT 1 AS x FROM receipts WHERE effect_key = ?', [key])) throw new AppError('CONFLICT', 'this master revision already has a human review');
    this.db.run(`INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?, 'HUMAN_PLAYBACK_REVIEW', NULL, NULL, ?, ?)`, [
      s.ws, s.ch, newId('hrev'), key, JSON.stringify({ requestId, artifactId: b.artifactId, sha256: master.sha256, verdict: b.verdict, notes: b.notes.slice(0, 1000), by: p.kind }), this.clock.nowIso(),
    ]);
    this.log(p, s, 'production.human_review', requestId, { artifactId: b.artifactId, verdict: b.verdict });
    return this.status(p, ws, ch, requestId);
  }
  private humanReviewMeta(s: Scope, requestId: string, artifactId: string): { verdict: 'PASS' | 'FAIL'; notes: string; sha256: string; createdAt: string } | null {
    const r = this.db.get<{ b: string; at: string }>('SELECT body_json AS b, created_at AS at FROM receipts WHERE effect_key = ?', [`human-review:${s.ws}:${s.ch}:${requestId}:${artifactId}`]);
    if (!r) return null;
    const b = JSON.parse(r.b) as { verdict: 'PASS' | 'FAIL'; notes: string; sha256: string };
    return { verdict: b.verdict, notes: b.notes, sha256: b.sha256, createdAt: r.at };
  }
  /** VALIDATE scene hashes for release reads; a broken manifest yields an empty set (every hash-bound receipt then fails). */
  private validatedSceneShasSafe(s: Scope, requestId: string): Set<string> | null {
    try {
      return this.validatedSceneShas(s, requestId);
    } catch {
      return new Set();
    }
  }
  private humanReview(s: Scope, requestId: string, artifactId: string): { verdict: 'PASS' | 'FAIL'; notes: string } | null {
    const r = this.db.get<{ b: string }>('SELECT body_json AS b FROM receipts WHERE effect_key = ?', [`human-review:${s.ws}:${s.ch}:${requestId}:${artifactId}`]);
    return r ? (JSON.parse(r.b) as { verdict: 'PASS' | 'FAIL'; notes: string }) : null;
  }

  // ---------------- receipts / reads ----------------
  private rowToReceipt(r: R): StageReceiptRow {
    return {
      receiptId: String(r.id), requestId: String(r.request_id), stage: r.stage as ProductionStage, jobId: String(r.job_id), attemptFence: Number(r.attempt_fence), inputDigest: String(r.input_digest), outputDigest: String(r.output_digest),
      artifactIds: JSON.parse(String(r.artifact_ids_json)), engineVersion: String(r.engine_version), outcome: String(r.outcome), accepted: r.accepted === 1, detail: JSON.parse(String(r.detail_json)),
      startedAt: String(r.started_at), endedAt: String(r.ended_at), invalidatedAt: (r.invalidated_at as string) ?? null, invalidatedReason: (r.invalidated_reason as string) ?? null,
    };
  }
  accepted(s: Scope, requestId: string, stage: ProductionStage): StageReceiptRow | null {
    const r = this.db.get<R>('SELECT * FROM production_stage_receipts WHERE workspace_id = ? AND channel_id = ? AND request_id = ? AND stage = ? AND accepted = 1', [s.ws, s.ch, requestId, stage]);
    return r ? this.rowToReceipt(r) : null;
  }
  stageReceipts(s: Scope, requestId: string): StageReceiptRow[] {
    return this.db.all<R>('SELECT * FROM production_stage_receipts WHERE workspace_id = ? AND channel_id = ? AND request_id = ? ORDER BY ended_at, id', [s.ws, s.ch, requestId]).map((r) => this.rowToReceipt(r));
  }
  receipts(_p: Principal, ws: string, ch: string, requestId: string) {
    const s = this.sc(ws, ch);
    const r = this.loadRequest(s, requestId);
    const used = this.usedReceiptIds(s, r.req);
    const master = this.master(s, requestId);
    return { stage: this.stageReceipts(s, requestId), assets: this.assetReceipts(s).filter((x) => used.has(x.receiptId)), humanReview: master ? this.humanReview(s, requestId, master.id) : null };
  }
  private master(s: Scope, requestId: string) {
    const rr = this.accepted(s, requestId, 'RENDER');
    const id = (rr?.detail.masterArtifactId as string | undefined) ?? null;
    return id ? this.store.get(this.db, s, id) : null;
  }
  /** A7 RCA F4: narration timing from the render attempt's own structured audio files (missing files = unmatched lines). */
  private voiceTimingOf(sceneDir: string, outDir: string, totalSec: number, expected?: { stems: VoiceStem[] }, captions?: Array<{ s: number; e: number; text: string }>): VoiceTimingAudit {
    const read = (f: string): unknown => {
      try {
        assertContained(this.mediaRoot, f, 'voice timing input');
        return JSON.parse(fs.readFileSync(f, 'utf8'));
      } catch {
        return null;
      }
    };
    const renderSha: Record<string, string | null> = {};
    for (const st of expected?.stems ?? []) {
      const f = path.join(outDir, 'audio', st.file);
      renderSha[st.file] = fs.existsSync(f) ? sha256File(f).sha256 : null;
    }
    return voiceTimingAudit(read(path.join(sceneDir, 'audio.json')), read(path.join(outDir, 'audio', 'voice-meta.json')), totalSec, read(path.join(outDir, 'audio', 'tts-jobs.json')), expected ? { stems: expected.stems, renderSha } : undefined, captions);
  }
  /** RCV-05: LIVE SCRIPT calls that reached a provider for this request's input (BLOCKED refusals never dispatched). */
  private liveSessionsUsed(s: Scope, req: ProductionRequest, inputDigest: string | null): number {
    void req;
    if (!inputDigest) return 0;
    const rows = this.db.all<{ mode: string; outcome: string }>('SELECT mode, outcome FROM planner_strategy_calls WHERE workspace_id = ? AND channel_id = ? AND input_digest = ?', [s.ws, s.ch, inputDigest]);
    return rows.filter((r) => r.mode !== 'FIXTURE' && r.outcome !== 'BLOCKED').length;
  }
  /** RCV-05: authoring sessions this stage already started (each attempt folder with a dispatched authoring receipt). */
  private authorSessionsUsed(dir: string): number {
    const parent = path.dirname(dir);
    if (!fs.existsSync(parent)) return 0;
    let n = 0;
    for (const d of fs.readdirSync(parent)) {
      const p = path.join(parent, d);
      if (path.resolve(p) === path.resolve(dir)) continue;
      const r = this.readJsonQuiet(path.join(p, 'authoring_receipt.json')) as { outcome?: string } | null;
      if (r && r.outcome && r.outcome !== 'BLOCKED' && !fs.existsSync(path.join(p, 'authoring_resume.json'))) n++;
    }
    return n;
  }
  /** A7 quality-first: the latest earlier attempt of this stage whose approved session (same digest) left a checkpoint. */
  private authorCheckpoint(dir: string, digest: string | undefined): string | null {
    if (!digest) return null;
    const parent = path.dirname(dir);
    if (!fs.existsSync(parent)) return null;
    for (const d of fs.readdirSync(parent).sort().reverse()) {
      const p = path.join(parent, d);
      if (path.resolve(p) === path.resolve(dir)) continue;
      const r = this.readJsonQuiet(path.join(p, 'authoring_receipt.json')) as { digest?: string; approval?: { digest?: string }; outcome?: string; subtype?: string | null } | null;
      if (r && r.digest === digest && r.approval?.digest === digest && authorCheckpointOutcome(r) && fs.existsSync(path.join(p, 'authored', 'scene', 'index.html'))) return p;
    }
    return null;
  }
  private readJsonQuiet(f: string): unknown {
    try {
      assertContained(this.mediaRoot, f, 'json input');
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {
      return null;
    }
  }
  /** A7: the measured narration stems of the accepted STORYBOARD (null = none were measured; 'MISSING' = recorded but gone). */
  private storyboardVoice(s: Scope, requestId: string): { srcDir: string; stems: VoiceStem[] } | null | 'MISSING' {
    const a = this.accepted(s, requestId, 'STORYBOARD');
    const v = (a?.detail as { voice?: { stems?: VoiceStem[] } } | undefined)?.voice;
    if (!v?.stems?.length) return null;
    const sb = this.acceptedFileOf(s, requestId, 'STORYBOARD', 'storyboard.json');
    if (!sb) return 'MISSING';
    const srcDir = path.join(path.dirname(sb), 'voice');
    for (const st of v.stems) {
      const f = path.join(srcDir, st.file);
      if (!fs.existsSync(f) || sha256File(f).sha256 !== st.sha256) return 'MISSING';
    }
    return { srcDir, stems: v.stems };
  }
  private storyboardCaptions(s: Scope, requestId: string): Array<{ s: number; e: number; text: string }> | undefined {
    const f = this.acceptedFileOf(s, requestId, 'STORYBOARD', 'scene_lineage.json');
    const l = f ? (this.readJsonQuiet(f) as { captions?: Array<{ s: number; e: number; text: string }> } | null) : null;
    return Array.isArray(l?.captions) ? l!.captions : undefined;
  }
  /** A7: the length the master must have: the measured (retimed) storyboard total when there is one, else the bundle's plan. */
  private plannedTotalSec(s: Scope, req: ProductionRequest): number {
    const d = this.accepted(s, req.requestId, 'STORYBOARD')?.detail as { totalSec?: unknown } | undefined;
    if (typeof d?.totalSec === 'number' && Number.isFinite(d.totalSec)) return d.totalSec;
    return bundleTotalSec(this.bundleOf(s, req)!);
  }
  private bundleOf(s: Scope, req: ProductionRequest): CreativeBundle | null {
    if (req.creative) return req.creative.bundle;
    const sr = this.accepted(s, req.requestId, 'SCRIPT');
    const art = sr?.artifactIds[0];
    if (!art) return null;
    try {
      return CreativeBundleSchema.parse(JSON.parse(this.readProductionFile(s, art).toString('utf8')));
    } catch {
      return null;
    }
  }
  private usedReceiptIds(s: Scope, req: ProductionRequest): Set<string> {
    const b = this.bundleOf(s, req);
    // A7 P1: the rights receipt of every brief artefact a shot shows is used too
    const shown = b ? artefactUses(b) : new Map();
    const art = (req.brief?.artefacts ?? []).filter((a) => shown.has(a.id)).map((a) => a.receiptId).filter((x): x is string => !!x);
    return new Set([...req.receipts.rights, ...(req.receipts.demo ? [req.receipts.demo] : []), ...(b?.assets.map((a) => a.receiptId).filter((x): x is string => !!x) ?? []), ...art]);
  }

  /**
   * Release status (CR-A3-04): computed from QA receipts, the human review and the CURRENT asset receipts. Request booleans
   * are never evidence. RELEASE_READY needs TECH_QA pass, a human playback PASS, every used asset CLEARED and, when the
   * script claims a demonstration, a CLEARED DEMO_CAPTURE receipt. Nothing here approves or publishes.
   */
  release(s: Scope, req: ProductionRequest) {
    const tq = this.accepted(s, req.requestId, 'TECH_QA');
    const techQa = !tq ? 'PENDING' : (tq.detail.verdict as string) === 'PASS' ? 'PASS' : 'FAIL';
    const master = this.master(s, req.requestId);
    const hr0 = master ? this.humanReviewMeta(s, req.requestId, master.id) : null;
    // R1 CR-A4-04: an approval is stale when it is bound to other master bytes, or when the rights of a used asset changed
    // (an event became effective) after it was recorded. A stale approval counts as no approval; history is kept.
    const staleApproval: string[] = [];
    if (tq && master && tq.detail.masterSha256 !== undefined && tq.detail.masterSha256 !== master.sha256) staleApproval.push('TECH_QA_MASTER_MISMATCH');
    if (hr0 && master && hr0.sha256 !== master.sha256) staleApproval.push('STALE_APPROVAL_MASTER_CHANGED');
    const eff = this.effectiveRights(s);
    const used = this.usedReceiptIds(s, req);
    const chain = new Set([...used].flatMap((id) => eff.get(id)?.via ?? [id]));
    const now = this.clock.nowIso();
    // an event recorded after the human review counts even when it is backdated (max of effectiveAt and recordedAt)
    if (hr0 && this.rightsEvents(s).some((e) => chain.has(e.targetReceiptId) && Date.parse(e.effectiveAt) <= Date.parse(now) && Math.max(Date.parse(e.effectiveAt), Date.parse(e.recordedAt)) > Date.parse(hr0.createdAt))) staleApproval.push('STALE_APPROVAL_RIGHTS_CHANGED');
    const hr = staleApproval.length ? null : hr0;
    // A7 P0-5: an automated creative FAIL of THIS master is final (a human PASS cannot override it); it never passes a video
    const cq = this.accepted(s, req.requestId, 'CONTENT_QA');
    const autoFail = !!master && cq?.detail.autoCreative === 'FAIL' && cq.detail.masterArtifactId === master.id;
    const contentQa = autoFail ? 'FAIL' : !hr ? 'HUMAN_PLAYBACK_REQUIRED' : hr.verdict;
    const all = new Map([...eff].map(([id, x]) => [id, { ...x, receiptId: id }]));
    const b = this.bundleOf(s, req);
    const rightsPending: string[] = [];
    for (const a of b?.assets ?? []) if (!a.receiptId) rightsPending.push(`ASSET_${a.id}_NO_RECEIPT`);
    for (const id of this.usedReceiptIds(s, req)) {
      const x = all.get(id);
      if (!x) rightsPending.push(`RECEIPT_${id}_MISSING`);
      else if (x.status !== 'CLEARED') rightsPending.push(`RECEIPT_${id}_${x.status}`);
    }
    rightsPending.push(...this.rightsProblems(s, req, this.validatedSceneShasSafe(s, req.requestId)));
    if (!b) rightsPending.push('NO_CREATIVE_BUNDLE');
    else if (b.claimsDemonstration) {
      const d = req.receipts.demo ? all.get(req.receipts.demo) : undefined;
      if (!d || d.kind !== 'DEMO_CAPTURE' || d.status !== 'CLEARED') rightsPending.push('DEMO_RECEIPT_REQUIRED');
    }
    const rightsOk = rightsPending.length === 0;
    const state: ReleaseState = techQa === 'PENDING' ? 'TECH_QA_PENDING' : techQa === 'FAIL' || staleApproval.includes('TECH_QA_MASTER_MISMATCH') ? 'TECH_QA_FAIL' : contentQa === 'HUMAN_PLAYBACK_REQUIRED' ? 'HUMAN_PLAYBACK_PENDING' : contentQa === 'FAIL' ? 'CONTENT_QA_FAIL' : !rightsOk ? 'RELEASE_RIGHTS_PENDING' : 'RELEASE_READY';
    return {
      state, techQa, contentQa, rightsPending: [...new Set(rightsPending)], staleApproval,
      flags: { TECH_QA_PASS: techQa === 'PASS', CONTENT_QA_PASS: contentQa === 'PASS', HUMAN_PLAYBACK_PENDING: contentQa === 'HUMAN_PLAYBACK_REQUIRED', RELEASE_RIGHTS_PENDING: !rightsOk, STALE_APPROVAL: staleApproval.length > 0, RELEASE_READY: state === 'RELEASE_READY' },
      publishing: 'NONE (A4 creates no publish intents; REVIEW_READY is not publish approval)',
    };
  }

  status(_p: Principal, ws: string, ch: string, requestId: string) {
    const s = this.sc(ws, ch);
    const r = this.loadRequest(s, requestId);
    const jobs = r.runId ? listJobs(this.db, s, { runId: r.runId }) : [];
    const engineLabel = r.req.enginePin.name === 'fake' ? 'FIXTURE' : 'NATIVE';
    const gate = r.req.mode === 'PLANNER' ? { mode: 'PLANNER', planRef: r.req.planRef, problems: this.gateProblems(s, r.req) } : { mode: 'ISOLATED_PILOT', pilotChannel: this.isPilotChannel(s), pilotAuth: r.req.pilotAuth };
    return {
      requestId, channelId: ch, mode: r.req.mode, contentKey: r.req.contentKey, digest: r.digest, status: r.status, heldReasons: r.held, runId: r.runId, createdAt: r.createdAt,
      label: { engine: engineLabel, creative: r.req.creative?.source ?? 'AGENT_REQUIRED', publishing: 'SIMULATION / NO LIVE PUBLISHING' },
      gate,
      stages: STAGES.map((st) => {
        const j = jobs.find((x) => x.id.endsWith(`-${slug(st)}`));
        const a = this.accepted(s, requestId, st);
        return { stage: st, job: j ? { id: j.id, state: j.state, reason: j.reason, attempts: j.attempts, maxAttempts: j.maxAttempts, fence: j.fence } : null, accepted: a ? { receiptId: a.receiptId, inputDigest: a.inputDigest, outputDigest: a.outputDigest, attemptFence: a.attemptFence, artifactIds: a.artifactIds, endedAt: a.endedAt, detail: a.detail } : null };
      }),
      release: this.release(s, r.req),
      master: this.master(s, requestId),
    };
  }
  listRequests(p: Principal, ws: string, ch: string) {
    const s = this.sc(ws, ch);
    return this.db.all<{ id: string }>('SELECT id FROM production_requests WHERE workspace_id = ? AND channel_id = ? ORDER BY created_at DESC, id', [s.ws, s.ch]).map((x) => this.status(p, ws, ch, x.id));
  }
  /** Production artifacts of a channel (optionally one request). */
  artifacts(_p: Principal, ws: string, ch: string, requestId?: string) {
    const s = this.sc(ws, ch);
    const like = requestId ? `_production/${Id.parse(requestId)}/%` : '_production/%';
    return this.db.all<R>('SELECT id, content_id, version, kind, rel_path, sha256, bytes, label, created_at FROM artifacts WHERE workspace_id = ? AND channel_id = ? AND rel_path LIKE ? ORDER BY created_at, id', [s.ws, s.ch, like]).map((r) => ({
      artifactId: String(r.id), contentId: String(r.content_id), version: Number(r.version), kind: String(r.kind), file: String(r.rel_path).split('/').slice(1).join('/'), sha256: String(r.sha256), bytes: Number(r.bytes), label: String(r.label), createdAt: String(r.created_at),
      mediaType: /\.mp4$/i.test(String(r.rel_path)) ? 'video/mp4' : /\.jpe?g$/i.test(String(r.rel_path)) ? 'image/jpeg' : null,
    }));
  }
  private productionAbs(s: Scope, relPath: string): string {
    if (!relPath.startsWith('_production/')) throw new AppError('NOT_FOUND', 'not a production artifact');
    const abs = path.join(this.mediaBase(s), ...relPath.split('/'));
    assertContained(this.mediaBase(s), abs, 'artifact file');
    return abs;
  }
  private readProductionFile(s: Scope, artifactId: string): Buffer {
    const ref = this.store.get(this.db, s, artifactId);
    const buf = fs.readFileSync(this.productionAbs(s, ref.relPath));
    if (sha256Hex(buf) !== ref.sha256) throw new AppError('VALIDATION_FAILED', 'artifact hash mismatch (tampered or corrupted)');
    return buf;
  }
  /**
   * Safe media resolution for the HTTP media route (review M1): channel-scoped lookup by artifact id (no path params); only an
   * artifact that an ACCEPTED RENDER receipt of this channel names as its master (kind 'render', .mp4) is servable; realpath
   * containment inside the media root; the file is read ONCE and the SHA-256 is computed over exactly the bytes returned, so a
   * file swapped between check and send can never be served.
   */
  mediaFile(_p: Principal, ws: string, ch: string, artifactId: string): { abs: string; contentType: 'video/mp4'; sha256: string; bytes: number; buf: Buffer } {
    const s = this.sc(ws, ch);
    const ref = this.store.get(this.db, s, Id.parse(artifactId));
    const isMaster = this.db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts WHERE workspace_id = ? AND channel_id = ? AND stage = 'RENDER' AND accepted = 1 AND json_extract(detail_json, '$.masterArtifactId') = ?`, [s.ws, s.ch, ref.id])!.n > 0;
    if (ref.kind !== 'render' || !/\.mp4$/i.test(ref.relPath) || !isMaster) throw new AppError('FORBIDDEN', 'only an accepted render master (video/mp4) can be served');
    const abs = this.productionAbs(s, ref.relPath);
    if (!realInside(this.mediaRoot, abs)) throw new AppError('PATH_ESCAPE', 'media resolves outside the media root');
    const buf = fs.readFileSync(abs);
    const sha256 = sha256Hex(buf);
    if (sha256 !== ref.sha256 || buf.length !== ref.bytes) throw new AppError('VALIDATION_FAILED', 'MEDIA_HASH_MISMATCH: file changed since it was recorded');
    return { abs, contentType: 'video/mp4', sha256, bytes: buf.length, buf };
  }
  async doctor(_p: Principal) {
    if (!this.o.engineFactory) return { ok: false, status: 'NOT_AVAILABLE', detail: 'no production engine configured (engine-lumreels.ts not present or not selected)' };
    const e = await this.engine();
    return { ok: true, status: 'AVAILABLE', engineId: e.id, doctor: await e.doctor() };
  }

  // ---------------- worker side ----------------
  claim(worker: string, leaseMs: number, only?: Scope): Claimed | null {
    return claimNext(this.db, this.clock, { worker, leaseMs, only, kinds: ['production'] });
  }
  heartbeat(c: Claimed, worker: string, leaseMs: number) {
    return heartbeat(this.db, this.clock, c.s, c.id, c.fence, worker, leaseMs);
  }

  /** Input digest of a stage = request digest + redo counter + upstream ACCEPTED output digests (+ stage inputs). */
  inputDigest(s: Scope, requestId: string, stage: ProductionStage, engineId: string | null): string | null {
    const r = this.loadRequest(s, requestId);
    const idx = STAGES.indexOf(stage);
    const upstream: string[] = [];
    for (const st of STAGES.slice(0, idx)) {
      const a = this.accepted(s, requestId, st);
      if (!a) return null;
      upstream.push(a.outputDigest);
    }
    let extra: unknown = null;
    if (stage === 'ASSETS') {
      const used = this.usedReceiptIds(s, r.req);
      // R1 CR-A4-04: the EFFECTIVE rights (revocations/supersessions/expiries applied) are part of the ASSETS input, so a
      // rights change re-runs ASSETS on restart/retry and, if its output changes, invalidates everything downstream.
      const eff = this.effectiveRights(s);
      extra = this.assetReceipts(s).filter((x) => used.has(x.receiptId)).map((x) => [x.receiptId, x.status, x.fileSha256, eff.get(x.receiptId)?.status ?? null, eff.get(x.receiptId)?.fileSha256 ?? null]);
    }
    if (stage === 'CONTENT_QA') {
      const m = this.master(s, requestId);
      extra = m ? this.humanReview(s, requestId, m.id) : null;
    }
    // A7 P0-3: a brand or caption-band change re-runs the storyboard (other profile text does not change the scene)
    if (stage === 'STORYBOARD') {
      const ir = this.inputReceipts(s);
      // A7 P1: the artefacts' effective rights are part of the storyboard input (a revoked picture never stays on screen)
      const arts = (r.req.brief?.artefacts ?? []).filter((a) => a.receiptId).map((a) => [a.id, a.receiptId, ir.get(a.receiptId!)?.status ?? null, ir.get(a.receiptId!)?.fileSha256 ?? null]);
      extra = { style: this.sceneStyle(s) ?? null, demoCleared: this.demoCleared(s, r.req), ...(arts.length ? { artefactRights: arts } : {}) };
    }
    const engine = ['PREPARE', 'STORYBOARD', 'VALIDATE', 'RENDER', 'TECH_QA', 'CONTENT_QA'].includes(stage) ? engineId : null;
    return digest({ schema: 'wr.stage-input/1', stage, requestDigest: r.digest, redo: r.redo[stage] ?? 0, upstream, extra, engine });
  }

  /** Execute a claimed production stage and commit it with a fenced, atomic promotion. */
  async execute(c: Claimed, worker: string): Promise<JobState | 'STALE'> {
    const s = c.s;
    const requestId = Id.parse(String(c.payload.requestId));
    const stage = ProductionStageSchema.parse(c.payload.stage);
    const key = `${s.ws}/${s.ch}/${c.id}`;
    const ac = new AbortController();
    this.running.set(key, ac);
    this.runningAttempts.add(`${key}#${c.fence}`);
    const poll = setInterval(() => {
      try {
        if (getJob(this.db, s, c.id).cancelRequested) ac.abort();
      } catch {
        /* busy: next tick */
      }
    }, 250);
    const startedAt = this.clock.nowIso();
    let result: StageResult;
    let inputDigest: string | null = null;
    let engineVersion = 'none';
    let attemptDir = '';
    try {
      const needsEngine = ['PREPARE', 'STORYBOARD', 'VALIDATE', 'RENDER', 'TECH_QA', 'CONTENT_QA'].includes(stage);
      const engine = needsEngine ? await this.engine() : null;
      engineVersion = engine ? engine.id : 'none';
      inputDigest = this.inputDigest(s, requestId, stage, engine?.id ?? null);
      if (!inputDigest) result = { kind: 'JOB', to: 'BLOCKED', reason: 'UPSTREAM_NOT_ACCEPTED: an upstream stage has no accepted receipt (invalidated); restart the request' };
      else {
        const acc = this.accepted(s, requestId, stage);
        if (acc && acc.inputDigest === inputDigest) result = { kind: 'JOB', to: 'SUCCEEDED', reason: `SKIPPED: accepted receipt ${acc.receiptId} has the same input digest (not repeated)` };
        else {
          attemptDir = this.attemptDir(s, requestId, stage, c.fence, c.runId);
          result = await this.runStage(s, requestId, stage, attemptDir, engine, ac.signal, inputDigest, c);
        }
      }
    } catch (e) {
      const code = e instanceof AppError ? e.code : null;
      if (code === 'STALE_FENCE') result = { kind: 'JOB', to: 'RETRYABLE', reason: 'STALE' };
      else if (code === 'PATH_ESCAPE') result = { kind: 'JOB', to: 'BLOCKED', reason: `PATH_ESCAPE: ${(e as AppError).message}`.slice(0, 300), errorClass: 'PATH_ESCAPE' };
      else if (code === 'NOT_IMPLEMENTED') result = { kind: 'JOB', to: 'BLOCKED', reason: (e as AppError).message.slice(0, 300) };
      else result = { kind: 'JOB', to: 'RETRYABLE', reason: (e instanceof AppError ? `${e.code}: ${e.message}` : `STAGE_ERROR: ${String((e as Error)?.message ?? e)}`).slice(0, 300) };
    } finally {
      clearInterval(poll);
      this.running.delete(key);
      this.runningAttempts.delete(`${key}#${c.fence}`);
    }
    if (result.kind === 'ACCEPT') {
      try {
        return this.promote(c, worker, requestId, stage, inputDigest!, attemptDir, result, engineVersion, startedAt);
      } catch (e) {
        // A planted link or an output outside the attempt dir is never adopted: the stage is BLOCKED (not retried blindly).
        if (!(e instanceof AppError) || (e.code !== 'PATH_ESCAPE' && e.code !== 'NOT_FOUND')) throw e;
        result = { kind: 'JOB', to: 'BLOCKED', reason: `PATH_ESCAPE: ${e.message}`.slice(0, 300), errorClass: 'PATH_ESCAPE' };
      }
    }
    try {
      const to = result.to;
      const out = this.db.tx(() => {
        // A render-lock wait is not an attempt: the claim consumed one, give it back BEFORE the attempt-budget check in
        // completeJob (stress finding: refunding afterwards let a lock wait on the last attempt end FAILED_FINAL).
        if (result.kind === 'JOB' && result.refundAttempt) {
          assertOwnership(this.db, this.clock, s, c.id, c.fence, worker);
          this.db.run('UPDATE jobs SET attempts = max(0, attempts - 1) WHERE workspace_id = ? AND channel_id = ? AND id = ? AND fence = ?', [s.ws, s.ch, c.id, c.fence]);
        }
        return completeJob(this.db, this.clock, s, c.id, c.fence, worker, { to, reason: result.reason, errorClass: result.errorClass ?? null, retryDelayMs: result.retryDelayMs });
      });
      if (to === 'BLOCKED' && result.reason.startsWith('HELD:')) this.setRequestState(s, requestId, 'HELD', result.reason.slice(5).trim().split(','));
      return out;
    } catch (e) {
      if (e instanceof AppError && e.code === 'STALE_FENCE') return 'STALE';
      throw e;
    }
  }

  /**
   * Atomic promotion (one IMMEDIATE tx): ownership of (job, fence, worker) is asserted first; a stale worker records a
   * non-accepted STALE_REFUSED receipt and changes nothing else. Otherwise artifacts are registered (content-addressed,
   * in the attempt dir; nothing is moved over an accepted artifact), the previous accepted receipt of this stage is
   * superseded, downstream receipts are invalidated only when the output digest changed, and the job completes.
   */
  private promote(c: Claimed, worker: string, requestId: string, stage: ProductionStage, inputDigest: string, attemptDir: string, res: Extract<StageResult, { kind: 'ACCEPT' }>, engineVersion: string, startedAt: string): JobState | 'STALE' {
    const s = c.s;
    const base = this.mediaBase(s);
    const files = res.files.map((f) => {
      assertContained(base, f.abs, 'stage output');
      if (!realInside(attemptDir, f.abs)) throw new AppError('PATH_ESCAPE', 'stage output outside its attempt dir');
      return { ...f, ...sha256File(f.abs), rel: path.relative(base, f.abs).split(path.sep).join('/') };
    });
    const detailDigest = digest(res.detail);
    const outputDigest = digest({ schema: 'wr.stage-output/1', stage, inputDigest, files: files.map((f) => ({ rel: path.relative(attemptDir, f.abs).split(path.sep).join('/'), sha256: f.sha256, bytes: f.bytes })), detailDigest });
    const rid = newId('psr');
    const receiptRow = (outcome: string, accepted: number, artifactIds: string[], detail: Record<string, unknown>) =>
      this.db.run(
        `INSERT INTO production_stage_receipts(workspace_id, channel_id, id, request_id, stage, job_id, attempt_fence, input_digest, output_digest, artifact_ids_json, engine_version, detail_json, outcome, accepted, started_at, ended_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [s.ws, s.ch, rid, requestId, stage, c.id, c.fence, inputDigest, outputDigest, JSON.stringify(artifactIds), engineVersion, JSON.stringify(detail), outcome, accepted, startedAt, this.clock.nowIso()],
      );
    try {
      return this.db.tx(() => {
        assertOwnership(this.db, this.clock, s, c.id, c.fence, worker);
        if (getJob(this.db, s, c.id).cancelRequested) {
          receiptRow('CANCELLED', 0, [], res.detail);
          return completeJob(this.db, this.clock, s, c.id, c.fence, worker, { to: 'CANCELLED', reason: 'CANCELLED_BY_OWNER' });
        }
        const req = this.loadRequest(s, requestId).req;
        const prodKey = `p-${sha256Hex(`${s.ch}/${requestId}`).slice(0, 20)}`;
        const masterKey = `m-${sha256Hex(req.contentKey).slice(0, 20)}`;
        const ids: string[] = [];
        const detail: Record<string, unknown> = { ...res.detail };
        for (const f of files) {
          const id = newId('art');
          let contentId = prodKey;
          let version = c.fence;
          if (f.master) {
            // CR-A3-06: every successful render of the content is a NEW master revision (masterAssetKey@rN); never blocked.
            contentId = masterKey;
            version = Number(this.db.get<{ v: number | null }>(`SELECT max(version) AS v FROM artifacts WHERE workspace_id = ? AND channel_id = ? AND content_id = ? AND kind = 'render'`, [s.ws, s.ch, masterKey])?.v ?? 0) + 1;
            detail.masterArtifactId = id;
            detail.masterRevision = `${masterKey}@r${version}`;
          }
          const label = engineVersion === 'fake' || engineVersion === 'none' ? 'FIXTURE' : 'REAL';
          this.db.run('INSERT INTO artifacts(workspace_id, channel_id, id, content_id, version, kind, rel_path, sha256, bytes, label, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [
            s.ws, s.ch, id, contentId, version, f.artifactKind, f.rel, f.sha256, f.bytes, f.master || stage === 'RENDER' ? label : 'FIXTURE', this.clock.nowIso(),
          ]);
          ids.push(id);
        }
        const prev = this.accepted(s, requestId, stage);
        const now = this.clock.nowIso();
        if (prev) this.db.run(`UPDATE production_stage_receipts SET accepted = 0, invalidated_at = ?, invalidated_reason = ? WHERE workspace_id = ? AND channel_id = ? AND id = ? AND accepted = 1`, [now, `SUPERSEDED_BY:${rid}`, s.ws, s.ch, prev.receiptId]);
        if (!prev || prev.outputDigest !== outputDigest) {
          const down = STAGES.slice(STAGES.indexOf(stage) + 1);
          for (const st of down) this.db.run(`UPDATE production_stage_receipts SET accepted = 0, invalidated_at = ?, invalidated_reason = ? WHERE workspace_id = ? AND channel_id = ? AND request_id = ? AND stage = ? AND accepted = 1`, [now, `UPSTREAM_CHANGED:${stage}`, s.ws, s.ch, requestId, st]);
        }
        receiptRow('ACCEPTED', 1, ids, detail);
        return completeJob(this.db, this.clock, s, c.id, c.fence, worker, { to: 'SUCCEEDED', reason: `accepted ${rid}`, detail: `receipt ${rid}` });
      });
    } catch (e) {
      if (e instanceof AppError && e.code === 'STALE_FENCE') {
        try {
          receiptRow('STALE_REFUSED', 0, [], { ...res.detail, refused: 'stale fence: a newer attempt owns this job; nothing promoted' });
        } catch {
          /* evidence row is best effort */
        }
        return 'STALE';
      }
      throw e;
    }
  }

  private writeJson(dir: string, name: string, v: unknown): string {
    const abs = path.join(dir, name);
    fs.writeFileSync(abs, JSON.stringify(v, null, 2));
    return abs;
  }
  private acceptedFileOf(s: Scope, requestId: string, stage: ProductionStage, suffix: string): string | null {
    const a = this.accepted(s, requestId, stage);
    if (!a) return null;
    for (const id of a.artifactIds) {
      const ref = this.store.get(this.db, s, id);
      if (ref.relPath.endsWith(suffix)) return this.productionAbs(s, ref.relPath);
    }
    return null;
  }

  private async runStage(s: Scope, requestId: string, stage: ProductionStage, dir: string, engine: EngineAdapter | null, signal: AbortSignal, inputDigest: string, c: Claimed): Promise<StageResult> {
    const r = this.loadRequest(s, requestId);
    const req = r.req;
    const base = this.mediaBase(s);
    const held = (): StageResult | null => {
      const g = this.gateProblems(s, req);
      return g.length ? { kind: 'JOB', to: 'BLOCKED', reason: `HELD: ${g.join(',')}`.slice(0, 300), errorClass: 'GATE_BLOCKED' } : null;
    };
    switch (stage) {
      case 'PREPARE': {
        const h = held();
        if (h) return h;
        const d = await engine!.doctor();
        if (!d.ok) return { kind: 'JOB', to: 'BLOCKED', reason: `ENGINE_DOCTOR_FAILED: ${d.checks.filter((x) => !x.ok).map((x) => x.name).join(', ')}`.slice(0, 300) };
        if (d.pin && (d.pin.name !== req.enginePin.name || (req.enginePin.head !== 'any' && d.pin.head !== req.enginePin.head))) return { kind: 'JOB', to: 'BLOCKED', reason: `ENGINE_PIN_MISMATCH: request ${req.enginePin.name}@${req.enginePin.head.slice(0, 12)} != engine ${d.pin.name}@${d.pin.head.slice(0, 12)}` };
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'prepare.json', { requestDigest: r.digest, mode: req.mode, enginePin: d.pin, checks: d.checks, inputDigest }), artifactKind: 'metadata' }], detail: { enginePin: d.pin } };
      }
      case 'SCRIPT': {
        let bundle: CreativeBundle;
        let source: string;
        let packDetail: Record<string, unknown> | null = null;
        if (req.creative) {
          bundle = req.creative.bundle;
          source = req.creative.source;
        } else {
          const out = await this.agentScript(s, req, signal);
          if (out.status === 'WAITING_AGENT') return { kind: 'JOB', to: 'WAITING_AGENT', reason: `WAITING_AGENT: ${out.reason}`.slice(0, 300) };
          if (!out.bundle) return { kind: 'JOB', to: 'BLOCKED', reason: `AGENT_${out.status}`.slice(0, 300) };
          bundle = out.bundle;
          // A7: with a brief, an agent bundle may only cite the brief's fact ids (no invented sources)
          if (req.brief) {
            const ids = new Set(req.brief.facts.map((f) => f.id));
            const bad = [...new Set(bundle.claims.flatMap((c) => c.sourceIds).filter((x) => !ids.has(x)))];
            if (bad.length) return { kind: 'JOB', to: 'BLOCKED', reason: `AGENT_CLAIM_SOURCE_NOT_IN_BRIEF: ${bad.slice(0, 5).join(',')}`.slice(0, 300) };
            // RCV-04: the brief's forbidden wording is checked, not only asked for
            const words = forbiddenWordingProblems(bundleStrings(bundle).join(' '), req.brief.forbidden);
            if (words.length) return { kind: 'JOB', to: 'BLOCKED', reason: `AGENT_FORBIDDEN_WORDING: ${words.slice(0, 2).join('; ')}`.slice(0, 300) };
          }
          // A7: a bundle from a LIVE runtime agent is NATIVE_AGENT (V2 scene compile); fixture agents stay AGENT_FIXTURE.
          const live = (this.o.agents ?? []).find((a) => a.id === out.provider)?.label !== 'FIXTURE';
          source = `${live ? 'NATIVE_AGENT' : 'AGENT_FIXTURE'}:${out.provider}`;
          const pk = this.agentInput(s, req).pack;
          packDetail = { version: pk.version, digest: pk.digest, files: pk.files.map((f) => f.name), dropped: pk.dropped };
        }
        // A7 S3: trace which creative profile (id/revision/digest) the job ran under, for every source
        const prof = this.creativeProfile(s);
        const creativeProfile = prof ? { id: prof.profile.profileId, revision: prof.profile.revision, digest: prof.digest } : null;
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'bundle.json', bundle), artifactKind: 'script' }], detail: { source, totalSec: bundleTotalSec(bundle), beats: bundle.beats.length, claimsDemonstration: bundle.claimsDemonstration, creativeProfile, promptVersion: PRODUCTION_AGENT_PROMPT_VERSION, ...(packDetail ? { directorPack: packDetail } : {}) } };
      }
      case 'STORYBOARD': {
        const bundle = this.bundleOf(s, req);
        if (!bundle) return { kind: 'JOB', to: 'BLOCKED', reason: 'NO_ACCEPTED_BUNDLE' };
        const sb = this.writeJson(dir, 'storyboard.json', storyboard(bundle));
        // A7 CR-A7-02: a bundle written by an agent in the queue (or a NATIVE_AGENT bundle without an authored scene) is
        // compiled with the A6 V2 deterministic scene compiler, the same one the pilot used; FIXTURE/DEV bundles keep the placeholder.
        // A7 Professional Mode: a bundle with a native composition is timed by the compiler (measured voice, captions)
        // and drawn by its own page, whatever its source; a hand-written req.creative.scene still bypasses both.
        let comp: AuthoredComposition | null = req.creative?.scene?.length ? null : (bundle.composition ?? null);
        // A7 quality-first: a PROFESSIONAL brief is drawn by a native page. Without one in the bundle, an approved authoring
        // session writes it after the voice is measured. Never a silent fall back to the Standard compiler.
        const professional = req.brief?.production === 'PROFESSIONAL' && !req.creative?.scene?.length;
        const needsAuthor = professional && (!comp || (!!this.o.author && !req.creative)); if (needsAuthor) comp = null; // a SCRIPT agent's own page never skips the authoring stage
        const authorKey: AuthorRequestKey = { ws: s.ws, ch: s.ch, requestId, requestDigest: sha256Hex(canonicalJson(req)) };
        let resumeFrom: string | null = null;
        if (needsAuthor) {
          const A = this.o.author;
          if (!A) return { kind: 'JOB', to: 'BLOCKED', reason: 'PROFESSIONAL_AUTHORING_UNAVAILABLE: the brief asks for Professional Mode and the bundle has no page; run with an approved authoring session (no fall back to the Standard compiler)', errorClass: 'PROFESSIONAL' };
          // A7 quality-first: an approved session that ran out of time or turns left a checkpoint; resuming it is not a new call
          resumeFrom = this.authorCheckpoint(dir, A.approval?.digest);
          const gp = authorGateProblems(A.config, authorKey, A.approval, A.env ?? process.env, A.auth()).filter((g) => !(resumeFrom && /already consumed/.test(g)));
          if (gp.length) return { kind: 'JOB', to: 'BLOCKED', reason: `PROFESSIONAL_AUTHORING_NOT_APPROVED: ${gp.join('; ')}`.slice(0, 300), errorClass: 'PROFESSIONAL' };
          // RCV-05: a new authoring session counts against the request's LIVE session cap (resuming a checkpoint does not)
          if (!resumeFrom) {
            let inputDigest: string | null = null;
            try { inputDigest = sha256Hex(this.agentInput(s, req).input); } catch { /* no SCRIPT input: no SCRIPT sessions to count */ }
            const used = this.liveSessionsUsed(s, req, inputDigest) + this.authorSessionsUsed(dir);
            if (used >= req.budget.maxModelCalls) return { kind: 'JOB', to: 'BLOCKED', reason: `MODEL_CALL_BUDGET: the request allows ${req.budget.maxModelCalls} LIVE model session(s) and ${used} already ran; raising it needs a new request`.slice(0, 300), errorClass: 'PROFESSIONAL' };
          }
        }
        // A7 CR-03: AUDIENCE_PROOF must be shown, SUPPORTING may be, INTERNAL stays in receipts (never offered to the page)
        const proofArtefacts = professional ? (req.brief?.artefacts ?? []).filter((a) => a.kind !== 'CODE_FILE' && a.kind !== 'DATA_SERIES' && artefactTier(a) !== 'INTERNAL' && (artefactTier(a) === 'AUDIENCE_PROOF' || (a.sha256 && a.receiptId))) : [];
        const requiredProof = proofArtefacts.filter((a) => artefactTier(a) === 'AUDIENCE_PROOF').map((a) => a.id);
        // A7 review: audience code proof must really be shown too (as WR's capture, measured as readable text)
        const requiredCode = professional ? (req.brief?.artefacts ?? []).filter((a) => a.kind === 'CODE_FILE' && artefactTier(a) === 'AUDIENCE_PROOF').map((a) => a.id) : [];
        const useCompiler = needsAuthor || !(req.creative?.scene?.length || (req.creative && req.creative.source !== 'NATIVE_AGENT' && !comp));
        // A7 P0-3: the channel look (brand canvas, caption band) comes from the creative profile, when one is set
        const style0 = this.sceneStyle(s);
        // AUDIENCE_FIRST: pictures fill the stage, hashes stay in receipts (same gates and evidence)
        const style = req.brief?.mode === 'AUDIENCE_FIRST' ? { ...(style0 ?? {}), audienceFirst: true } : style0;
        let compiled: ReturnType<typeof compileScene> | null = null;
        // A7 P1 (A3): pictures and code come only from hashed brief artefacts with CLEARED receipts; any doubt blocks
        const ins = useCompiler ? resolveSceneInputs({ bundle, brief: req.brief, inputsDir: this.inputsDir(s), receipts: this.inputReceipts(s), require: proofArtefacts.map((a) => ({ id: a.id, use: a.kind === 'IMAGE' ? ('image' as const) : ('capture' as const) })) }) : null;
        if (ins?.problems.length) {
          this.writeJson(dir, 'asset_manifest.json', { ...ins.manifest, problems: ins.problems });
          return { kind: 'JOB', to: 'BLOCKED', reason: `SCENE_INPUTS: ${ins.problems.slice(0, 4).join('; ')}`.slice(0, 300), errorClass: 'SCENE_INPUTS' };
        }
        const inputs = ins?.inputs ?? {};
        try {
          compiled = useCompiler ? compileScene(bundle, { style, ...inputs }) : null;
        } catch (e) {
          return { kind: 'JOB', to: 'BLOCKED', reason: `SCENE_COMPILE_FAILED: ${(e as Error).message}`.slice(0, 300), errorClass: 'CREATIVE_GATE' };
        }
        // A7 P0-4: pre-render creative gate, first on the planned scene (timing-free hard rules) so a doomed storyboard costs no TTS
        const gateCtx = { demoReceiptCleared: this.demoCleared(s, req), expectBrand: !!style?.brand };
        let nativeSource = comp ? (req.creative ? req.creative.source : String(this.accepted(s, requestId, 'SCRIPT')?.detail.source ?? 'AGENT')) : '';
        const facts = req.brief?.facts ?? [];
        if (comp && compiled) {
          // fail fast: an unsafe page or an unsourced number costs no TTS
          const mediaPaths = new Set(Object.values(inputs.media ?? {}).map((m) => `assets/media-${m.sha256.slice(0, 16)}.${m.ext}`));
          const pre = compositionChecks({ bundle, composition: comp, facts, mediaPaths, forbidden: req.brief?.forbidden ?? [] });
          if (pre.some((c) => c.status === 'FAIL')) {
            this.writeJson(dir, 'creative_gate.json', { kind: 'PRE_RENDER_CREATIVE_GATE', native: true, verdict: 'FAIL', hard: pre });
            return { kind: 'JOB', to: 'BLOCKED', reason: `CREATIVE_GATE: ${nativeFailures(pre).join('; ')}`.slice(0, 300), errorClass: 'CREATIVE_GATE' };
          }
        }
        if (compiled && !comp && !needsAuthor) {
          const g0 = creativeGate({ bundle, lineage: compiled.lineage, timing: 'PLANNED', ...gateCtx });
          if (g0.verdict === 'FAIL') {
            this.writeJson(dir, 'creative_gate.json', g0);
            return { kind: 'JOB', to: 'BLOCKED', reason: `CREATIVE_GATE: ${gateFailures(g0).join('; ')}`.slice(0, 300), errorClass: 'CREATIVE_GATE' };
          }
        }
        let measuredVoiceSec: Record<string, number> | undefined;
        // A7 audio-first (owner amendment A1): time the beats on MEASURED speech. Synthesize exactly the compiled narration
        // lines with the render's own local TTS (offline guard, no fallback provider), check one speaker, then recompile.
        let voice: VoiceSynthReceipt | null = null;
        const plannedLines = compiled ? voiceLinesOf(compiled.files) : [];
        if (compiled && plannedLines.length) {
          const eng = engine ?? (await this.engine());
          if (!eng.synthVoice) return { kind: 'JOB', to: 'BLOCKED', reason: 'VOICE_SYNTH_UNAVAILABLE: the engine cannot measure narration before the storyboard' };
          const speaker = kokoroVoiceId(bundle.voice.speaker);
          voice = await eng.synthVoice(plannedLines, speaker, ensureDirContained(this.mediaRoot, path.join(dir, 'voice')), { timeoutMs: 20 * 60_000, signal });
          if (signal.aborted) return { kind: 'JOB', to: 'CANCELLED', reason: 'CANCELLED_BY_OWNER' };
          if (!voice.ok) return { kind: 'JOB', to: /TIMEOUT/.test(voice.error ?? '') ? 'RETRYABLE' : 'BLOCKED', reason: `VOICE_SYNTH_FAILED: ${voice.error ?? 'unknown'}`.slice(0, 300), errorClass: 'VOICE_SYNTH' };
          const vp = voiceSynthProblems(voice, speaker, plannedLines, this.readJsonQuiet(path.join(dir, 'voice', 'tts-jobs.json')));
          if (vp.length) return { kind: 'JOB', to: 'BLOCKED', reason: `VOICE_CONSISTENCY: ${vp.slice(0, 4).join('; ')}`.slice(0, 300), errorClass: 'VOICE_SYNTH' };
          const lineBeats = compiled.lineage.voiceLines.map((v) => v.beatId);
          measuredVoiceSec = Object.fromEntries(voice.stems.map((st, k) => [lineBeats[k]!, st.dur]));
          compiled = compileScene(bundle, { measuredVoiceSec, style, ...inputs });
          const finalLines = voiceLinesOf(compiled.files);
          if (finalLines.length !== plannedLines.length || finalLines.some((l, k) => l.text !== plannedLines[k]!.text || (l.say ?? '') !== (plannedLines[k]!.say ?? '')))
            return { kind: 'JOB', to: 'BLOCKED', reason: 'VOICE_TEXT_DRIFT: the retimed scene speaks different text than was measured', errorClass: 'VOICE_SYNTH' };
        }
        // A7 quality-first: the dedicated authoring stage, on the MEASURED timeline (approval checked above, before any TTS)
        let authoring: Record<string, unknown> | null = null;
        if (needsAuthor && compiled && resumeFrom) {
          // resume: same approved digest (same request and command), and the narration measured now must be the one the
          // checkpoint was built on (WR's own voice files, never the agent's workspace); otherwise a new session is needed
          const prior = this.readJsonQuiet(path.join(resumeFrom, 'authoring_receipt.json')) as Record<string, unknown>;
          const meta = ((this.readJsonQuiet(path.join(resumeFrom, 'authoring_voice.json')) as Array<{ dur?: number; spoken?: string }> | null) ?? Object.values((this.readJsonQuiet(path.join(resumeFrom, 'voice', 'voice-meta.json')) ?? {}) as Record<string, { dur?: number; spoken?: string }>));
          const left = [...meta];
          const same = !!voice && voice.stems.length === meta.length && voice.stems.every((st) => {
            const k = left.findIndex((m) => m.spoken === st.spoken && typeof m.dur === 'number' && Math.abs(m.dur - st.dur) <= RESUME_VOICE_TOLERANCE_SEC);
            return k >= 0 && !!left.splice(k, 1).length;
          });
          if (!same) return { kind: 'JOB', to: 'BLOCKED', reason: 'AUTHORING_RESUME_MISMATCH: the narration measured now differs from the one the checkpoint was built on; a new session needs a new approval', errorClass: 'PROFESSIONAL' };
          const got = readAuthoredComposition(path.join(resumeFrom, 'authored'));
          if (!got.composition || got.problems.length) return { kind: 'JOB', to: 'BLOCKED', reason: `AUTHORING_OUTPUT: ${got.problems.slice(0, 3).join('; ')}`.slice(0, 300), errorClass: 'PROFESSIONAL' };
          comp = got.composition;
          nativeSource = `AUTHOR_SESSION:${String(prior.model)}`;
          authoring = { ...prior, checkpoint: true, resumedFrom: path.basename(resumeFrom) };
          this.writeJson(dir, 'authoring_resume.json', { resumedFrom: path.basename(resumeFrom), digest: prior.digest, priorOutcome: prior.outcome, priorSubtype: prior.subtype, voiceMatched: meta.length, note: 'checkpoint of an approved session that ran out of time or turns; no new model call' });
          const mediaPaths = new Set(Object.values(inputs.media ?? {}).map((m) => `assets/media-${m.sha256.slice(0, 16)}.${m.ext}`));
          const pre = compositionChecks({ bundle, composition: comp, facts, mediaPaths, forbidden: req.brief?.forbidden ?? [] });
          if (pre.some((c) => c.status === 'FAIL')) {
            this.writeJson(dir, 'creative_gate.json', { kind: 'PRE_RENDER_CREATIVE_GATE', native: true, verdict: 'FAIL', hard: pre });
            return { kind: 'JOB', to: 'BLOCKED', reason: `CREATIVE_GATE: ${nativeFailures(pre).join('; ')}`.slice(0, 300), errorClass: 'CREATIVE_GATE' };
          }
        } else if (needsAuthor && compiled) {
          const A = this.o.author!;
          // the measured narration this session builds on (a later resume of its checkpoint must match it)
          this.writeJson(dir, 'authoring_voice.json', (voice?.stems ?? []).map((st) => ({ spoken: st.spoken, dur: st.dur })));
          const wsDir = newAuthoringWorkspace(A.workspaceRoot);
          const built = buildAuthoringWorkspace({ workspace: wsDir, bundle, compiled, media: inputs.media ?? {}, code: this.authoringCode(s, req, inputs.code ?? {}), required: requiredProof, requiredCode, forbidden: req.brief?.forbidden ?? [], facts, brand: style?.brand ? { background: style.brand.background, accent: style.brand.accent, text: style.brand.text } : null, source: `AUTHOR_SESSION:${A.config.model}`, refsDir: A.refsDir, priorDir: A.config.priorDir ?? null, lumreelsDir: A.config.lumreelsDir, audience: bundle.audienceHypothesis || 'US independent creators, freelancers and solopreneurs (practical technology users, beginner to intermediate)' });
          const rec = await (A.run ?? runAuthorSession)(A.config, authorKey, A.approval, wsDir, path.join(dir, 'authoring_stream.jsonl'), { ...(A.env ? { env: A.env } : {}), auth: A.auth, signal, taskSha256: built.taskSha256 });
          // the deliverable, the plan, the self-review and every preview the agent looked at are kept as evidence
          const ev = ensureDirContained(this.mediaRoot, path.join(dir, 'authored'));
          for (const sub of ['scene', 'previews']) {
            const from = path.join(wsDir, sub);
            if (fs.existsSync(from)) fs.cpSync(from, path.join(ev, sub), { recursive: true, filter: (f) => !/[\\/](lib|\.hyperframes)([\\/]|$)/.test(f.slice(from.length)) && !fs.lstatSync(f).isSymbolicLink() });
          }
          authoring = { ...rec, workspaceFiles: built.files };
          this.writeJson(dir, 'authoring_receipt.json', { ...rec, workspace: wsDir, workspaceFiles: built.files });
          if (signal.aborted) return { kind: 'JOB', to: 'CANCELLED', reason: 'CANCELLED_BY_OWNER' };
          // out of time or turns: the last scene it wrote is a checkpoint (TASK.md asks to keep it check-passing); WR re-checks it all
          // A7 review: a usage-limit stop keeps the last scene the agent wrote (TASK: the last good version is used); it is checked like any other
          const checkpoint = authorCheckpointOutcome(rec) || (rec.outcome === 'ERROR' && rec.quota === true && fs.existsSync(path.join(wsDir, 'scene', 'index.html')));
          // A7 CR-10: a usage limit is named as such (shared subscription quota): no retry, no other provider, the approval is spent
          if (rec.outcome !== 'OK' && !checkpoint) return { kind: 'JOB', to: 'BLOCKED', reason: (rec.quota ? `AUTHORING_QUOTA: stopped by the subscription usage limit (shared with every Claude session of the account) before the agent wrote a scene; no retry, no other provider; the approval is spent, a new session needs a new approval in a fresh limit window` : `AUTHORING_${rec.outcome}: ${rec.reason ?? ''} (the approval is spent; a new session needs a new approval)`).slice(0, 300), errorClass: 'PROFESSIONAL' };
          if (checkpoint) authoring = { ...authoring, checkpoint: true };
          const got = readAuthoredComposition(wsDir);
          if (!got.composition || got.problems.length) return { kind: 'JOB', to: 'BLOCKED', reason: `AUTHORING_OUTPUT: ${got.problems.slice(0, 3).join('; ')}`.slice(0, 300), errorClass: 'PROFESSIONAL' };
          comp = got.composition;
          nativeSource = `AUTHOR_SESSION:${A.config.model}`;
          const mediaPaths = new Set(Object.values(inputs.media ?? {}).map((m) => `assets/media-${m.sha256.slice(0, 16)}.${m.ext}`));
          const pre = compositionChecks({ bundle, composition: comp, facts, mediaPaths, forbidden: req.brief?.forbidden ?? [] });
          if (pre.some((c) => c.status === 'FAIL')) {
            this.writeJson(dir, 'creative_gate.json', { kind: 'PRE_RENDER_CREATIVE_GATE', native: true, verdict: 'FAIL', hard: pre });
            return { kind: 'JOB', to: 'BLOCKED', reason: `CREATIVE_GATE: ${nativeFailures(pre).join('; ')}`.slice(0, 300), errorClass: 'CREATIVE_GATE' };
          }
        }
        // A7 Professional Mode: the page is wrapped with WR data + overlay and gets its beat-tied SFX on measured times
        const nat = comp && compiled ? assembleNativeScene({ bundle, composition: comp, compiled, media: inputs.media ?? {}, facts, brand: style?.brand ? { background: style.brand.background, accent: style.brand.accent, text: style.brand.text } : null, source: nativeSource }) : null;
        const lineage = nat ? nat.lineage : compiled?.lineage;
        // A7 quality-first: required proof must really be SHOWN (measured on the assembled page), not just named
        let proof: { problems: string[]; targets: ProofReport['targets'] } | null = null;
        if (nat && professional) {
          if (!this.o.proofProbe) return { kind: 'JOB', to: 'BLOCKED', reason: 'PROOF_PROBE_UNAVAILABLE: Professional Mode measures the proof pictures on the page before any render', errorClass: 'PROFESSIONAL' };
          const tmpScene = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-proof-scene-'));
          try {
            for (const f of nat.files) {
              const abs = path.join(tmpScene, ...f.path.split('/'));
              fs.mkdirSync(path.dirname(abs), { recursive: true });
              fs.writeFileSync(abs, 'encoding' in f && f.encoding === 'base64' ? Buffer.from(f.content, 'base64') : f.content);
            }
            const targets = Object.entries(inputs.media ?? {}).map(([id, m]) => ({ id, src: `assets/media-${m.sha256.slice(0, 16)}.${m.ext}` }));
            const rep = await this.o.proofProbe(tmpScene, targets, nat.lineage.beats.map((b) => ({ id: b.id, s: b.startSec, e: b.endSec })));
            // RCV-01/02: obligations come from the brief; a required code artefact without a valid capture fails closed
            const codeProof = requiredCodeProof(requiredCode, workspaceCaptures({ bundle, code: this.authoringCode(s, req, inputs.code ?? {}) }));
            const requiredText = codeProof.expect;
            proof = { problems: [...codeProof.problems, ...proofProblems(rep, requiredProof, requiredText)], targets: rep.targets };
            this.writeJson(dir, 'proof_report.json', { ...rep, required: requiredProof, requiredText, problems: proof.problems });
          } finally {
            fs.rmSync(tmpScene, { recursive: true, force: true });
          }
          if (proof.problems.length) return { kind: 'JOB', to: 'BLOCKED', reason: `PROOF_NOT_SHOWN: ${proof.problems.slice(0, 3).join('; ')}`.slice(0, 300), errorClass: 'CREATIVE_GATE' };
        }
        // A7 P0-4: the full gate on the final (measured) scene; a FAIL blocks before any render
        const gate = compiled ? creativeGate({ bundle, lineage: lineage!, timing: voice ? 'MEASURED' : 'PLANNED', ...(measuredVoiceSec ? { measuredVoiceSec } : {}), ...gateCtx }) : null;
        if (gate?.verdict === 'FAIL') {
          this.writeJson(dir, 'creative_gate.json', gate);
          return { kind: 'JOB', to: 'BLOCKED', reason: `CREATIVE_GATE: ${gateFailures(gate).join('; ')}`.slice(0, 300), errorClass: 'CREATIVE_GATE' };
        }
        const scene = req.creative?.scene?.length ? req.creative.scene : nat ? nat.files : compiled ? compiled.files : placeholderScene(bundle);
        const sceneDir = ensureDirContained(this.mediaRoot, path.join(dir, 'scene'));
        const files: Array<{ abs: string; artifactKind: 'script' | 'metadata' }> = [{ abs: sb, artifactKind: 'script' as const }];
        if (lineage) files.push({ abs: this.writeJson(dir, 'scene_lineage.json', lineage), artifactKind: 'script' });
        if (gate) files.push({ abs: this.writeJson(dir, 'creative_gate.json', gate), artifactKind: 'metadata' });
        if (ins?.manifest.artefacts.length) files.push({ abs: this.writeJson(dir, 'asset_manifest.json', ins.manifest), artifactKind: 'metadata' });
        if (voice) {
          files.push({ abs: this.writeJson(dir, 'voice_manifest.json', { schema: 'wr.voice-manifest/1', speaker: voice.speaker, engine: voice.engine, provenance: voice.provenance, offlineGuard: voice.offlineGuard, stems: voice.stems }), artifactKind: 'metadata' });
          // identical lines share one cached stem (the TTS cache key is the spoken text): register each file once
          for (const f of new Set(voice.stems.map((st) => st.file))) files.push({ abs: path.join(dir, 'voice', f), artifactKind: 'metadata' });
        }
        for (const f of scene) {
          const abs = path.join(sceneDir, ...f.path.split('/'));
          ensureDirContained(this.mediaRoot, path.dirname(abs));
          // A6 V2 / A7 P1: binary scene media (voice WAVs, checked pictures) arrive base64; everything else is text
          fs.writeFileSync(abs, 'encoding' in f && f.encoding === 'base64' ? Buffer.from(f.content, 'base64') : f.content, { flag: 'wx' });
          files.push({ abs, artifactKind: 'script' });
        }
        return { kind: 'ACCEPT', files, detail: { sceneSource: req.creative?.scene?.length ? req.creative.source : nat ? `NATIVE_COMPOSITION:${nativeSource}` : compiled ? compiled.lineage.compiler : 'PLACEHOLDER', renderPath: nat ? 'PROFESSIONAL_NATIVE' : compiled ? 'STANDARD_COMPILER' : 'AUTHORED_OR_PLACEHOLDER', ...(authoring ? { authoring: { model: authoring.model, effort: authoring.effort, outcome: authoring.outcome, durationMs: authoring.durationMs, numTurns: authoring.numTurns, usage: authoring.usage, toolUses: authoring.toolUses, permissionDenials: authoring.permissionDenials, digest: authoring.digest, checkpoint: authoring.checkpoint === true, resumedFrom: authoring.resumedFrom ?? null } } : {}), ...(proof ? { proof: proof.targets.map((x) => ({ id: x.id, visibleSec: x.visibleSec, longestRunSec: x.longestRunSec, maxWidthPx: x.maxWidthPx, beats: x.beats, required: requiredProof.includes(x.id) })) } : {}), sceneFiles: scene.length, ...(compiled ? { fitIssues: compiled.lineage.fitIssues.length, timing: compiled.lineage.timing.source, totalSec: compiled.lineage.totalSec, retimed: compiled.lineage.timing.retimed.length } : {}), ...(voice ? { voice: { speaker: voice.speaker, engine: voice.engine, provenance: voice.provenance, guard: voice.offlineGuard.status, stems: voice.stems } } : {}), ...(gate ? { gate: { verdict: gate.verdict, timing: gate.timing, notes: gate.guidelines.filter((c) => c.status === 'WARN').map((c) => c.id) } } : {}), ...(ins?.manifest.artefacts.length ? { artefacts: ins.manifest.artefacts.map((a) => ({ id: a.artefactId, use: a.use, sha256: a.sha256, receiptId: a.receiptId })) } : {}) } };
      }
      case 'ASSETS': {
        const bundle = this.bundleOf(s, req);
        const all = new Map(this.assetReceipts(s).map((x) => [x.receiptId, x]));
        const used = [...this.usedReceiptIds(s, req)];
        const missing = used.filter((x) => !all.has(x));
        if (missing.length) return { kind: 'JOB', to: 'BLOCKED', reason: `RECEIPT_MISSING: ${missing.slice(0, 5).join(',')}` };
        const eff = this.effectiveRights(s);
        const manifest = { assets: (bundle?.assets ?? []).map((a) => ({ assetId: a.id, kind: a.kind, receiptId: a.receiptId, status: a.receiptId ? all.get(a.receiptId)!.status : 'NO_RECEIPT', effectiveStatus: a.receiptId ? (eff.get(a.receiptId)?.status ?? 'MISSING') : 'NO_RECEIPT' })), receipts: used.map((id) => ({ receiptId: id, kind: all.get(id)!.kind, status: all.get(id)!.status, effectiveStatus: eff.get(id)?.status ?? 'MISSING', effectiveVia: eff.get(id)?.via ?? [], verifiedBy: all.get(id)!.verifiedBy })) };
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'assets.json', manifest), artifactKind: 'metadata' }], detail: { receipts: used.length, notCleared: manifest.receipts.filter((x) => x.effectiveStatus !== 'CLEARED').map((x) => x.receiptId) } };
      }
      case 'VALIDATE': {
        const sbm = this.storyboardManifest(s, requestId);
        if (!sbm || !fs.existsSync(sbm.dir)) return { kind: 'JOB', to: 'BLOCKED', reason: 'NO_ACCEPTED_SCENE' };
        const sceneDir = path.join(dir, 'scene');
        copyTreeContained(this.mediaRoot, sbm.dir, sceneDir);
        // R1 CR-A4-03: the validated copy must be exactly the STORYBOARD-registered scene; its manifest is accepted with VALIDATE.
        const manifest = treeManifest(this.mediaRoot, sceneDir);
        const d0 = manifestDiff(sbm.files, manifest);
        if (d0.length) return { kind: 'JOB', to: 'BLOCKED', reason: `SCENE_INTEGRITY: ${d0.slice(0, 6).join(',')}`.slice(0, 300), errorClass: 'SCENE_INTEGRITY' };
        const mf = this.writeJson(dir, 'scene-manifest.json', { schema: 'wr.scene-manifest/1', files: manifest });
        const v = await engine!.validate(sceneDir);
        const report = this.writeJson(dir, 'validate.json', v);
        if (!v.ok) return { kind: 'JOB', to: 'BLOCKED', reason: `SCENE_VALIDATION_FAILED: ${v.findings.filter((f) => f.severity === 'error' && !f.waived).map((f) => f.code).slice(0, 6).join(',')}`.slice(0, 300), errorClass: 'VALIDATION_FAILED' };
        return { kind: 'ACCEPT', files: [{ abs: report, artifactKind: 'qa' }, { abs: mf, artifactKind: 'metadata' }], detail: { ok: true, findings: v.findings.length, waived: v.findings.filter((f) => f.waived).map((f) => f.code), sceneManifestDigest: digest(manifest), sceneFiles: manifest.length } };
      }
      case 'RENDER': {
        const h = held();
        if (h) return h;
        const quota = req.budget.maxDiskMB * 1024 * 1024;
        const used = dirBytes(this.requestDir(s, requestId));
        if (used > quota) return { kind: 'JOB', to: 'BLOCKED', reason: `DISK_QUOTA_EXCEEDED: ${used} bytes > ${req.budget.maxDiskMB} MB` };
        // R1 CR-A4-05: resolve an orphaned render (dead worker) BEFORE taking the lock; unknown ownership is refused.
        const rec = this.reconcileOrphanRenders();
        if (rec.refused) return { kind: 'JOB', to: 'BLOCKED', reason: `RENDER_OWNERSHIP_UNKNOWN: ${rec.action} ${rec.detail}`.slice(0, 300), errorClass: 'RENDER_OWNERSHIP' };
        if (rec.action === 'OWNER_WORKER_ALIVE') return { kind: 'JOB', to: 'RETRYABLE', reason: `RENDER_LOCK_BUSY: ${rec.detail}`.slice(0, 300), retryDelayMs: 2_000, refundAttempt: true };
        const holder = `${s.ws}/${s.ch}/${c.id}#${c.fence}`;
        const own: RenderOwnership = { attemptId: `${requestId}/${path.basename(dir)}`, host: os.hostname(), workerPid: process.pid, workerStart: processStartTime(process.pid), fence: c.fence, state: 'SPAWNING', proc: null, since: this.clock.nowIso() };
        const got = this.acquireRenderLock(holder, req.budget.maxRenderMin * 60_000 + 120_000, { ws: s.ws, ch: s.ch, jobId: c.id, fence: c.fence }, own);
        if (got === 'UNRESOLVED') return { kind: 'JOB', to: 'BLOCKED', reason: 'RENDER_OWNERSHIP_UNKNOWN: the previous render owner is not live and its process could not be verified', errorClass: 'RENDER_OWNERSHIP' };
        if (!got) return { kind: 'JOB', to: 'RETRYABLE', reason: 'RENDER_LOCK_BUSY: another heavy render holds the host lock', retryDelayMs: 2_000, refundAttempt: true };
        try {
          // R1 CR-A4-03: sealed per-attempt snapshot. Copy the STORYBOARD-registered scene, hash it, compare with the manifest
          // accepted at VALIDATE (and the STORYBOARD artifact hashes); render ONLY from this copy; re-check it after the render.
          let expected: ManifestEntry[] | null;
          let sbm: { dir: string; files: ManifestEntry[] } | null;
          try {
            expected = this.validatedManifest(s, requestId);
            sbm = this.storyboardManifest(s, requestId);
          } catch (e) {
            return { kind: 'JOB', to: 'BLOCKED', reason: `SCENE_INTEGRITY: ${(e as Error).message}`.slice(0, 300), errorClass: 'SCENE_INTEGRITY' };
          }
          if (!expected || !sbm || !fs.existsSync(sbm.dir)) return { kind: 'JOB', to: 'BLOCKED', reason: 'NO_VALIDATED_SCENE: no accepted VALIDATE scene manifest (redo VALIDATE)' };
          const sceneDir = path.join(dir, 'scene');
          copyTreeContained(this.mediaRoot, sbm.dir, sceneDir);
          const sealed = treeManifest(this.mediaRoot, sceneDir);
          const sd = [...new Set([...manifestDiff(expected, sealed), ...manifestDiff(sbm.files, sealed)])];
          if (sd.length) return { kind: 'JOB', to: 'BLOCKED', reason: `SCENE_INTEGRITY: ${sd.slice(0, 6).join(',')}`.slice(0, 300), errorClass: 'SCENE_INTEGRITY' };
          const sealedDigest = digest(sealed);
          const sealedFile = this.writeJson(dir, 'sealed-manifest.json', { schema: 'wr.scene-manifest/1', files: sealed, digest: sealedDigest });
          // R1 CR-A4-04: rights re-evaluated right before the render (revoked / expired / changed asset hash => BLOCKED).
          const rp = this.rightsProblems(s, req, new Set(sealed.map((x) => x.sha256)));
          if (rp.length) return { kind: 'JOB', to: 'BLOCKED', reason: `RIGHTS_INVALID: ${rp.slice(0, 6).join(',')}`.slice(0, 300), errorClass: 'RIGHTS_INVALID' };
          const outDir = ensureDirContained(this.mediaRoot, path.join(dir, 'out'));
          const outFile = path.join(outDir, 'master.mp4');
          // A7 audio-first: render on the measured STORYBOARD stems (sha-checked) so the timed audio is the rendered audio
          const sbv = this.storyboardVoice(s, requestId);
          if (sbv === 'MISSING') return { kind: 'JOB', to: 'BLOCKED', reason: 'VOICE_STEMS_MISSING: the measured narration stems of the accepted storyboard are gone (redo STORYBOARD)', errorClass: 'SCENE_INTEGRITY' };
          const rr = await engine!.render(sceneDir, outFile, { quality: req.quality, timeoutMs: req.budget.maxRenderMin * 60_000, signal, onSpawn: (pid) => this.recordRenderProcess(holder, pid), ...(sbv ? { voiceStems: sbv } : {}) });
          if (rr.cancelled || signal.aborted) return { kind: 'JOB', to: 'CANCELLED', reason: 'CANCELLED_BY_OWNER (engine process tree killed)' };
          if (rr.timedOut) return { kind: 'JOB', to: 'BLOCKED', reason: `RENDER_TIMEOUT after ${req.budget.maxRenderMin} min` };
          // R1 CR-A4-02: offline TTS guard (fail closed BEFORE network; a denied attempt never yields a master)
          const gp = offlineGuardProblem(req.enginePin.name !== 'fake', this.bundleOf(s, req)?.voice.lines.length ?? 0, rr.offlineGuard);
          if (gp) return { kind: 'JOB', to: gp.to, reason: gp.reason.slice(0, 300), errorClass: 'OFFLINE_TTS_GUARD' };
          if (!rr.ok || !rr.outFile) return { kind: 'JOB', to: 'RETRYABLE', reason: `RENDER_FAILED exit=${rr.exitCode}` };
          if (path.resolve(rr.outFile) !== path.resolve(outFile)) return { kind: 'JOB', to: 'BLOCKED', reason: 'PATH_ESCAPE: engine reported an output outside the attempt dir', errorClass: 'PATH_ESCAPE' };
          assertContained(base, outFile, 'render output');
          assertTreeClean(this.mediaRoot, outDir);
          const h2 = sha256File(outFile);
          if (rr.sha256 && h2.sha256 !== rr.sha256) return { kind: 'JOB', to: 'BLOCKED', reason: 'OUTPUT_HASH_MISMATCH' };
          const vp = voiceProvenanceProblem(req.enginePin.name !== 'fake', this.bundleOf(s, req)?.voice.lines.length ?? 0, rr.voiceEngine);
          if (vp) return { kind: 'JOB', to: 'BLOCKED', reason: vp };
          // R1 CR-A4-03: the sealed authored files must be unchanged after the render (engine-managed lib/ and cache excepted).
          const pd = manifestDiff(authored(sealed), authored(treeManifest(this.mediaRoot, sceneDir)));
          if (pd.length) return { kind: 'JOB', to: 'BLOCKED', reason: `SCENE_INTEGRITY_AFTER_RENDER: ${pd.slice(0, 6).join(',')}`.slice(0, 300), errorClass: 'SCENE_INTEGRITY' };
          if (dirBytes(this.requestDir(s, requestId)) > quota) return { kind: 'JOB', to: 'BLOCKED', reason: `DISK_QUOTA_EXCEEDED after render (${req.budget.maxDiskMB} MB)` };
          const renderRec = { ...rr, outFile: 'out/master.mp4' };
          // A7 RCA F4: audit narration timing from the structured audio files of THIS attempt (native engines only).
          const voiceTiming = req.enginePin.name !== 'fake' || sbv ? this.voiceTimingOf(sceneDir, outDir, this.plannedTotalSec(s, req), sbv || undefined, this.storyboardCaptions(s, requestId)) : null;
          const vtFiles = voiceTiming ? [{ abs: this.writeJson(dir, 'voice-timing.json', voiceTiming), artifactKind: 'metadata' as const }] : [];
          return { kind: 'ACCEPT', files: [{ abs: outFile, artifactKind: 'render', master: true }, { abs: this.writeJson(dir, 'render.json', renderRec), artifactKind: 'metadata' }, { abs: sealedFile, artifactKind: 'metadata' }, ...vtFiles], detail: { sha256: h2.sha256, bytes: h2.bytes, wallMs: rr.wallMs, voiceEngine: rr.voiceEngine, quality: req.quality, sceneManifestDigest: sealedDigest, offlineGuard: rr.offlineGuard?.status ?? 'NOT_REPORTED', ...(voiceTiming ? { voiceTiming } : {}) } };
        } finally {
          this.releaseRenderLock(holder);
        }
      }
      case 'TECH_QA': {
        const master = this.master(s, requestId);
        const bundle = this.bundleOf(s, req);
        if (!master || !bundle) return { kind: 'JOB', to: 'BLOCKED', reason: 'NO_ACCEPTED_MASTER' };
        // R1 CR-A4-03 / R2-4: probe an immutable, hash-verified COPY of the master (bytes read once and checked against the
        // artifact sha256), re-hashed after the probe; never the mutable master path.
        let mf: ReturnType<ProductionService['mediaFile']>;
        try {
          mf = this.mediaFile(principalSystem, s.ws, s.ch, master.id);
        } catch (e) {
          return { kind: 'JOB', to: 'BLOCKED', reason: `MASTER_HASH_MISMATCH: ${(e as Error).message}`.slice(0, 300), errorClass: 'SCENE_INTEGRITY' };
        }
        const copy = path.join(ensureDirContained(this.mediaRoot, path.join(dir, 'probe')), 'master.mp4');
        fs.writeFileSync(copy, mf.buf, { flag: 'wx' });
        if (sha256File(copy).sha256 !== master.sha256) return { kind: 'JOB', to: 'BLOCKED', reason: 'MASTER_HASH_MISMATCH: probe copy differs from the accepted master', errorClass: 'SCENE_INTEGRITY' };
        const probe = await engine!.inspect(copy);
        const probed = sha256File(copy).sha256;
        if (probed !== master.sha256) return { kind: 'JOB', to: 'BLOCKED', reason: 'MASTER_HASH_MISMATCH: probed copy changed during inspection', errorClass: 'SCENE_INTEGRITY' };
        const native = req.enginePin.name !== 'fake';
        const rd = this.accepted(s, requestId, 'RENDER')?.detail as { voiceTiming?: VoiceTimingAudit } | undefined;
        const q = techQa(probe, this.plannedTotalSec(s, req), native || rd?.voiceTiming ? { voice: { audit: rd?.voiceTiming ?? null, lines: bundle.voice.lines.length } } : {});
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'techqa.json', { master: { artifactId: master.id, sha256: master.sha256 }, probedSha256: probed, ...q, audio: audioQa(q.findings, { silence: Array.isArray(probe.silenceSegments), voiceTiming: !!rd?.voiceTiming }), probe }), artifactKind: 'qa' }], detail: { verdict: q.verdict, audio: audioQa(q.findings, { silence: Array.isArray(probe.silenceSegments), voiceTiming: !!rd?.voiceTiming }), findings: q.findings.map((f) => `${f.severity}:${f.code}`), masterArtifactId: master.id, masterSha256: probed } };
      }
      case 'CONTENT_QA': {
        const master = this.master(s, requestId);
        if (!master) return { kind: 'JOB', to: 'BLOCKED', reason: 'NO_ACCEPTED_MASTER' };
        const hr = this.humanReview(s, requestId, master.id);
        // A7 P0-5: automated creative QA of the rendered master. Its FAIL is final; it can never pass a video (playback can).
        const auto = await this.postRenderQa(s, req, requestId, master, dir, engine!, signal);
        if ('blocked' in auto) return auto.blocked;
        const autoVerdict = auto.report?.verdict ?? 'NO_COMPILED_SCENE';
        const autoFailures = auto.report ? postRenderFailures(auto.report) : [];
        const verdict = autoVerdict === 'FAIL' ? 'FAIL' : hr ? hr.verdict : 'HUMAN_PLAYBACK_REQUIRED';
        const files: Array<{ abs: string; artifactKind: 'qa' }> = [{ abs: this.writeJson(dir, 'contentqa.json', { verdict, master: master.id, humanReview: hr, automated: { verdict: autoVerdict, failures: autoFailures }, note: 'Automated checks can only fail content QA; a human playback review receipt is required to pass.' }), artifactKind: 'qa' }];
        if (auto.report) files.push({ abs: this.writeJson(dir, 'creative_qa.json', auto.report), artifactKind: 'qa' });
        if (auto.sheet) files.push({ abs: auto.sheet, artifactKind: 'qa' });
        return { kind: 'ACCEPT', files, detail: { verdict, masterArtifactId: master.id, autoCreative: autoVerdict, autoFailures } };
      }
      case 'REVIEW_READY': {
        const tq = this.accepted(s, requestId, 'TECH_QA');
        const critical = ((tq?.detail.findings as string[] | undefined) ?? []).filter((f) => f.startsWith('critical:'));
        if (!tq || tq.detail.verdict !== 'PASS' || critical.length) return { kind: 'JOB', to: 'BLOCKED', reason: `NOT_REVIEW_READY: TECH_QA ${String(tq?.detail.verdict ?? 'missing')} ${((tq?.detail.findings as string[] | undefined) ?? []).slice(0, 5).join(',')}`.slice(0, 300) };
        // R1 CR-A4-03: the master bytes must equal the hash TECH_QA probed; R1 CR-A4-04: rights re-evaluated now.
        const m = this.master(s, requestId);
        if (!m || tq.detail.masterArtifactId !== m.id || tq.detail.masterSha256 !== m.sha256) return { kind: 'JOB', to: 'BLOCKED', reason: 'MASTER_HASH_MISMATCH: TECH_QA receipt is not bound to the current master bytes', errorClass: 'SCENE_INTEGRITY' };
        try {
          this.mediaFile(principalSystem, s.ws, s.ch, m.id);
        } catch (e) {
          return { kind: 'JOB', to: 'BLOCKED', reason: `MASTER_HASH_MISMATCH: ${(e as Error).message}`.slice(0, 300), errorClass: 'SCENE_INTEGRITY' };
        }
        const rrp = this.rightsProblems(s, req, this.validatedSceneShasSafe(s, requestId));
        if (rrp.length) return { kind: 'JOB', to: 'BLOCKED', reason: `RIGHTS_INVALID: ${rrp.slice(0, 6).join(',')}`.slice(0, 300), errorClass: 'RIGHTS_INVALID' };
        const rel = this.release(s, req);
        return { kind: 'ACCEPT', files: [{ abs: this.writeJson(dir, 'review.json', { reviewReady: true, notPublishApproval: true, release: rel }), artifactKind: 'release' }], detail: { reviewReady: true, release: rel.state } };
      }
    }
  }

  // ---------------- global heavy-render lock (DB lease row in settings; cross-process) ----------------
  /**
   * The lock is held by one stage job attempt. It is free when it expired OR when its holder attempt is no longer the live
   * RUNNING attempt of that job (worker crashed and its lease expired / was recovered, or the job was cancelled): a killed
   * worker must not block every render until the TTL.
   */
  private readLock(): RenderLockValue | null {
    const row = this.db.get<{ v: string }>('SELECT value_json AS v FROM settings WHERE key = ? ORDER BY workspace_id LIMIT 1', [LOCK_KEY]);
    return row ? (JSON.parse(row.v) as RenderLockValue | null) : null;
  }
  private writeLock(v: RenderLockValue | null) {
    const wsId = this.db.get<{ id: string }>('SELECT id FROM workspaces ORDER BY id LIMIT 1')!.id;
    this.db.run('INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES (?,?,?,?) ON CONFLICT(workspace_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at', [wsId, LOCK_KEY, JSON.stringify(v), this.clock.nowIso()]);
  }
  /** The lock holder is the live RUNNING attempt of its job (same fence, unexpired lease). */
  private lockHolderLive(cur: RenderLockValue): boolean {
    const hj = cur.job ? this.db.get<{ state: string; fence: number; exp: string | null }>('SELECT state, fence, lease_expires_at AS exp FROM jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [cur.job.ws, cur.job.ch, cur.job.jobId]) : undefined;
    return !cur.job || (!!hj && hj.state === 'RUNNING' && hj.fence === cur.job.fence && (!hj.exp || hj.exp > this.clock.nowIso()));
  }
  /**
   * R1 CR-A4-05: a lock that carries render OWNERSHIP is never taken over while that ownership is unresolved: if its holder is
   * live the lock is busy; if not, reconcileOrphanRenders() must first prove the render process gone or kill the verified tree
   * ('UNRESOLVED' otherwise). Rows without ownership keep the A4 rule (free when expired or the holder is not live).
   */
  private acquireRenderLock(holder: string, ttlMs: number, job?: { ws: string; ch: string; jobId: string; fence: number }, owner?: RenderOwnership): boolean | 'UNRESOLVED' {
    return this.db.tx(() => {
      const cur = this.readLock();
      if (cur && cur.holder !== holder) {
        const live = this.lockHolderLive(cur);
        if (cur.owner) {
          if (live) return false;
          return 'UNRESOLVED';
        }
        if (cur.expiresAt > this.clock.nowIso() && live) return false;
      }
      this.writeLock({ holder, expiresAt: new Date(this.clock.nowMs() + ttlMs).toISOString(), ...(job ? { job } : {}), ...(owner ? { owner } : {}) });
      return true;
    });
  }
  /** onSpawn: persist the engine process identity (pid + OS start time) in the lock row; failure => the caller kills the child. */
  private recordRenderProcess(holder: string, pid: number) {
    const put = (startTime: string | null) =>
      this.db.tx(() => {
        const cur = this.readLock();
        if (!cur || cur.holder !== holder || !cur.owner) throw new AppError('STALE_FENCE', 'render lock no longer held by this attempt');
        this.writeLock({ ...cur, owner: { ...cur.owner, state: 'RUNNING', proc: { pid, startTime } } });
      });
    put(null); // phase 1 (same tick as spawn): the pid is durable before the slow start-time lookup
    const startTime = processStartTime(pid);
    if (!startTime) throw new AppError('CONFLICT', 'render process identity not verifiable');
    put(startTime); // phase 2: full identity (pid + OS start time)
  }
  /**
   * R1 CR-A4-05 startup/pre-render reconciliation of an orphaned render (worker died while its engine tree kept running).
   * Never PID-only: the recorded process is killed only when it is on THIS host, still alive, and its OS start time equals the
   * recorded one (same process, not a recycled pid), and only when the owning job attempt is no longer live. Anything that
   * cannot be verified is refused (lock kept, RENDER BLOCKED) until the owner clears it (clearRenderOwnership).
   */
  reconcileOrphanRenders(): { action: 'NONE' | 'HOLDER_LIVE' | 'OWNER_WORKER_ALIVE' | 'GONE' | 'PID_REUSED' | 'KILLED_VERIFIED' | 'UNKNOWN_OWNERSHIP' | 'KILL_FAILED'; refused: boolean; detail: string } {
    const cur = this.readLock();
    if (!cur?.owner) return { action: 'NONE', refused: false, detail: '' };
    if (this.lockHolderLive(cur)) return { action: 'HOLDER_LIVE', refused: false, detail: cur.holder };
    const o = cur.owner;
    const done = (action: 'GONE' | 'PID_REUSED' | 'KILLED_VERIFIED', detail: string) => {
      this.db.tx(() => {
        if (this.readLock()?.holder === cur.holder) this.writeLock(null);
      });
      this.auditOrphan(cur, action, detail);
      return { action, refused: false, detail };
    };
    const refuse = (action: 'UNKNOWN_OWNERSHIP' | 'KILL_FAILED', detail: string) => {
      this.auditOrphan(cur, action, detail);
      return { action, refused: true, detail };
    };
    if (o.host !== os.hostname()) return refuse('UNKNOWN_OWNERSHIP', 'render owned by another host');
    if (!o.proc) {
      // No engine process was recorded. The pid is persisted in the same tick as spawn(), so a dead owner worker means no
      // render was started (residual: a hard kill between the spawn syscall and that write). A live owner worker may still
      // spawn: wait (lock busy), never take over.
      const ownerAlive = o.workerPid === process.pid ? !!cur.job && this.runningAttempts.has(`${cur.job.ws}/${cur.job.ch}/${cur.job.jobId}#${o.fence}`) : pidAlive(o.workerPid) && (!o.workerStart || processStartTime(o.workerPid) === o.workerStart); // pid reuse check
      if (!ownerAlive) return done('GONE', `owner worker ${o.workerPid} is no longer executing that attempt (no render process was recorded)`);
      return { action: 'OWNER_WORKER_ALIVE', refused: false, detail: `owner worker ${o.workerPid} is alive` };
    }
    if (!pidAlive(o.proc.pid)) return done('GONE', `pid ${o.proc.pid} not running`);
    if (!o.proc.startTime) return refuse('UNKNOWN_OWNERSHIP', `pid ${o.proc.pid} alive but its start time was never recorded`);
    const st = processStartTime(o.proc.pid);
    if (st === null) return pidAlive(o.proc.pid) ? refuse('UNKNOWN_OWNERSHIP', 'process start time not verifiable') : done('GONE', `pid ${o.proc.pid} exited`);
    if (st !== o.proc.startTime) return done('PID_REUSED', `pid ${o.proc.pid} now belongs to another process (not killed)`);
    killTree(o.proc.pid);
    const sab = new Int32Array(new SharedArrayBuffer(4));
    for (let i = 0; i < 100 && pidAlive(o.proc.pid); i++) Atomics.wait(sab, 0, 0, 50);
    if (pidAlive(o.proc.pid)) return refuse('KILL_FAILED', `verified pid ${o.proc.pid} still alive after tree kill`);
    return done('KILLED_VERIFIED', `verified tree of pid ${o.proc.pid} killed`);
  }
  private auditOrphan(cur: RenderLockValue, action: string, detail: string) {
    try {
      if (cur.job) this.log(principalSystem, scope(cur.job.ws, cur.job.ch), 'production.render.orphan_reconcile', cur.job.jobId, { action, detail, owner: cur.owner });
    } catch {
      /* audit is best effort here; the decision itself is fail-closed */
    }
  }
  /** Owner-only: after verifying by hand that an UNKNOWN-ownership render is gone, release the lock (audited). */
  clearRenderOwnership(p: Principal, o: { confirm: boolean; note: string }) {
    requireOwner(p, 'clearing render ownership');
    if (!o.confirm) throw new AppError('VALIDATION_FAILED', 'confirmation required (--yes)');
    const cur = this.readLock();
    this.db.tx(() => this.writeLock(null));
    if (cur?.job) this.log(p, scope(cur.job.ws, cur.job.ch), 'production.render.ownership_cleared', cur.job.jobId, { previous: cur, note: o.note.slice(0, 300) });
    return { cleared: !!cur, previous: cur };
  }
  private releaseRenderLock(holder: string) {
    this.db.tx(() => {
      const row = this.db.get<{ v: string; ws: string }>('SELECT value_json AS v, workspace_id AS ws FROM settings WHERE key = ? ORDER BY workspace_id LIMIT 1', [LOCK_KEY]);
      const cur = row ? (JSON.parse(row.v) as { holder: string } | null) : null;
      if (cur?.holder === holder) this.db.run(`UPDATE settings SET value_json = 'null', updated_at = ? WHERE workspace_id = ? AND key = ?`, [this.clock.nowIso(), row!.ws, LOCK_KEY]);
    });
  }
  renderLock(): { holder: string; expiresAt: string } | null {
    const row = this.db.get<{ v: string }>('SELECT value_json AS v FROM settings WHERE key = ? ORDER BY workspace_id LIMIT 1', [LOCK_KEY]);
    return row ? (JSON.parse(row.v) as { holder: string; expiresAt: string } | null) : null;
  }

  // ---------------- creative agents: per-input-digest ledger shared across providers (A3 semantics, CR-A3-02) ----------------
  /**
   * 1 call + 1 repair per input digest ACROSS providers; a cached OK is reused (a completed SCRIPT is never redone); a
   * policy refusal is sticky; only QUOTA/TRANSIENT fail over (once per provider per digest); LIVE adapters are refused
   * before any call; no available provider => WAITING_AGENT.
   */
  async agentScript(s: Scope, req: ProductionRequest, signal?: AbortSignal): Promise<{ status: string; bundle: CreativeBundle | null; provider: string | null; reason: string; calls: number }> {
    let input: string;
    try {
      input = this.agentInput(s, req).input;
    } catch (e) {
      return { status: 'DIRECTOR_PACK_INVALID', bundle: null, provider: null, reason: (e as Error).message.slice(0, 200), calls: 0 };
    }
    if (input.length > 24_000) return { status: 'INPUT_OVER_CAP', bundle: null, provider: null, reason: 'input over cap', calls: 0 };
    const inputDigest = sha256Hex(input);
    const agents = this.o.agents ?? [];
    const keyOf = (id: string) => sha256Hex(canonicalJson({ ws: s.ws, ch: s.ch, inputDigest, provider: id, prompt: PRODUCTION_AGENT_PROMPT_VERSION, schema: 'wr.creative-bundle/1' }));
    const keys = new Map(agents.map((a) => [keyOf(a.id), a.id]));
    const ledger = this.db.all<R>('SELECT id, cache_key, outcome, output_json FROM planner_strategy_calls WHERE workspace_id = ? AND channel_id = ? AND input_digest = ? ORDER BY created_at, id', [s.ws, s.ch, inputDigest]).filter((x) => keys.has(String(x.cache_key)));
    const ok = ledger.find((x) => x.outcome === 'OK' && x.output_json);
    if (ok) return { status: 'CACHE_HIT', bundle: CreativeBundleSchema.parse(JSON.parse(String(ok.output_json))), provider: keys.get(String(ok.cache_key)) ?? null, reason: 'cached', calls: 0 };
    if (ledger.some((x) => x.outcome === 'POLICY_REFUSAL')) return { status: 'POLICY_REFUSAL_STICKY', bundle: null, provider: null, reason: 'sticky refusal', calls: 0 };
    const budget = AGENT_BUDGET.maxCallsPerDigest + AGENT_BUDGET.maxRepairs;
    let used = ledger.filter((x) => x.outcome === 'OK' || x.outcome === 'INVALID_OUTPUT').length;
    const failedOver = new Set(ledger.filter((x) => x.outcome === 'QUOTA' || x.outcome === 'TRANSIENT').map((x) => keys.get(String(x.cache_key))));
    let calls = 0;
    const record = (a: CreativeAgent, outcome: string, attempt: number, inChars: number, outChars: number, output: unknown, ms: number) =>
      this.db.run(
        `INSERT INTO planner_strategy_calls(workspace_id, channel_id, id, cache_key, input_digest, provider, mode, attempt, outcome, input_chars, output_chars, tokens_in, tokens_out, tokens_basis, duration_ms, output_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL,NULL,'UNKNOWN',?,?,?)`,
        [s.ws, s.ch, newId('pac'), outcome === 'BLOCKED' ? 'n/a' : keyOf(a.id), inputDigest, a.id, a.label, attempt, outcome, inChars, outChars, ms, output === null ? null : JSON.stringify(output), this.clock.nowIso()],
      );
    // A7 Professional Mode: the answer also carries the native composition page (its own cap)
    const outCap = req.brief?.production === 'PROFESSIONAL' ? PROFESSIONAL_OUTPUT_CHARS : CREATIVE_LIMITS.maxOutputChars;
    for (const a of agents) {
      const live = a.label !== 'FIXTURE';
      if (failedOver.has(a.id)) continue;
      // R1 review: at most one LIVE call per digest per provider across runs/processes (no LIVE repair after a retry)
      if (live && ledger.some((x) => x.cache_key === keyOf(a.id))) continue;
      // RCV-05: the request's own cap on LIVE model sessions (SCRIPT calls + authoring sessions) is part of the ledger
      if (live && this.liveSessionsUsed(s, req, inputDigest) >= req.budget.maxModelCalls) {
        record(a, 'BLOCKED', 1, input.length, 0, null, 0);
        continue;
      }
      const h = live && a.liveApproved?.() !== true ? { available: false, reason: 'LIVE agent without an owner approval' } : await a.health();
      if (!h.available) {
        // R1 CR-A4-01: a LIVE agent runs only with a single-use owner approval of the exact command (adapter gates);
        // without it the attempt is recorded as BLOCKED and the next provider is tried.
        if (live) record(a, 'BLOCKED', 1, input.length, 0, null, 0);
        continue;
      }
      let attempt = ledger.filter((x) => x.cache_key === keyOf(a.id)).length;
      // LIVE agents never get an automatic repair call (R1: a repair needs its own owner approval).
      const cap = live ? Math.min(budget, used + AGENT_BUDGET.maxCallsPerDigest) : budget;
      while (used < cap) {
        attempt++;
        const t0 = Date.now();
        let out: Awaited<ReturnType<CreativeAgent['invoke']>>;
        try {
          out = await a.invoke(input, { maxOutputChars: outCap, signal });
        } catch (e) {
          if (!live) throw e; // FIXTURE adapter bugs are not disguised as a refusal
          record(a, 'BLOCKED', attempt, input.length, 0, null, Date.now() - t0); // refused before dispatch by the adapter
          break;
        }
        calls++;
        if (out.outcome === 'POLICY_REFUSAL') {
          record(a, 'POLICY_REFUSAL', attempt, input.length, 0, null, Date.now() - t0);
          return { status: 'POLICY_REFUSAL', bundle: null, provider: a.id, reason: 'refused', calls };
        }
        if (out.outcome === 'QUOTA' || out.outcome === 'TRANSIENT') {
          record(a, out.outcome, attempt, input.length, 0, null, Date.now() - t0);
          break;
        }
        used++;
        let bundle: CreativeBundle | null = null;
        if (out.text.length <= outCap) {
          try {
            bundle = CreativeBundleSchema.parse(JSON.parse(out.text));
          } catch {
            bundle = null;
          }
        }
        if (!bundle) {
          // A7 S4: keep WHY it was rejected (field/rule issues + a bounded redacted excerpt) instead of discarding it
          record(a, 'INVALID_OUTPUT', attempt, input.length, out.text.length, { diagnostics: invalidOutputDiagnostics(out.text) }, Date.now() - t0);
          continue; // one repair at most (per digest, across providers)
        }
        record(a, 'OK', attempt, input.length, out.text.length, bundle, Date.now() - t0);
        return { status: 'OK', bundle, provider: a.id, reason: 'ok', calls };
      }
      if (used >= budget) return { status: 'NO_VALID_OUTPUT', bundle: null, provider: a.id, reason: 'call+repair budget for this input digest is spent', calls };
    }
    return { status: 'WAITING_AGENT', bundle: null, provider: null, reason: agents.length ? 'no available provider (FIXTURE unavailable, quota or transient; a LIVE agent needs a single-use owner approval of the exact command)' : 'no creative agent configured (supply a DEV_AGENT_AUTHORED bundle, or an owner-approved LIVE agent)', calls };
  }

  // ---------------- A7 S3: versioned creative profile per (workspace, channel) ----------------
  /** Owner-only: set (or replace with a higher revision) the channel's creative profile. Audited; never cross-channel. */
  setCreativeProfile(p: Principal, ws: string, ch: string, raw: unknown): { digest: string; revision: number } {
    requireOwner(p, 'setting the creative profile');
    const s = scope(ws, ch);
    const profile = CreativeProfileSchema.parse(raw);
    const cur = this.creativeProfile(s);
    if (cur && profile.revision <= cur.profile.revision && digest(profile) !== cur.digest) throw new AppError('CONFLICT', `revision must increase (current ${cur.profile.revision})`);
    const d = digest(profile);
    this.db.run('INSERT INTO settings(workspace_id, key, value_json, updated_at) VALUES (?,?,?,?) ON CONFLICT(workspace_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at', [ws, creativeProfileKey(ch), JSON.stringify(profile), this.clock.nowIso()]);
    this.log(p, s, 'production.creative_profile.set', profile.profileId, { profileId: profile.profileId, revision: profile.revision, digest: d });
    return { digest: d, revision: profile.revision };
  }
  /** The channel's creative profile and its digest, or null (then jobs run without one, as before A7). */
  /** Read view for Dashboard/CLI/MCP (any principal; read-only, channel-checked). */
  creativeProfileView(_p: Principal, ws: string, ch: string) {
    const r = this.creativeProfile(this.sc(ws, ch));
    return r ? { state: 'SET' as const, digest: r.digest, profile: r.profile, promptVersion: PRODUCTION_AGENT_PROMPT_VERSION } : { state: 'NOT_SET' as const, digest: null, profile: null, promptVersion: PRODUCTION_AGENT_PROMPT_VERSION };
  }
  /** A7 P0-5: contact sheet + frame stats of a hash-checked copy of the master, then the automated creative QA. */
  private async postRenderQa(s: Scope, req: ProductionRequest, requestId: string, master: { id: string; sha256: string }, dir: string, engine: EngineAdapter, signal: AbortSignal): Promise<{ report: PostRenderCreativeReport | null; sheet: string | null } | { blocked: StageResult }> {
    const bundle = this.bundleOf(s, req);
    const lf = this.acceptedFileOf(s, requestId, 'STORYBOARD', 'scene_lineage.json');
    const lineage = lf ? (this.readJsonQuiet(lf) as CompiledScene['lineage'] | null) : null;
    if (!bundle || !lineage || !Array.isArray(lineage.beats)) return { report: null, sheet: null };
    let mf: ReturnType<ProductionService['mediaFile']>;
    try {
      mf = this.mediaFile(principalSystem, s.ws, s.ch, master.id);
    } catch (e) {
      return { blocked: { kind: 'JOB', to: 'BLOCKED', reason: `MASTER_HASH_MISMATCH: ${(e as Error).message}`.slice(0, 300), errorClass: 'SCENE_INTEGRITY' } };
    }
    const rdir = ensureDirContained(this.mediaRoot, path.join(dir, 'review'));
    const copy = path.join(rdir, 'master.mp4');
    fs.writeFileSync(copy, mf.buf, { flag: 'wx' });
    if (sha256File(copy).sha256 !== master.sha256) return { blocked: { kind: 'JOB', to: 'BLOCKED', reason: 'MASTER_HASH_MISMATCH: review copy differs from the accepted master', errorClass: 'SCENE_INTEGRITY' } };
    const times = contactSheetTimes(lineage, bundle);
    const rv = engine.review ? await engine.review(copy, { times: times.map((x) => x.t), outDir: rdir, timeoutMs: 10 * 60_000, signal }) : null;
    fs.rmSync(copy, { force: true });
    if (signal.aborted) return { blocked: { kind: 'JOB', to: 'CANCELLED', reason: 'CANCELLED_BY_OWNER' } };
    const sheet = rv?.ok && rv.contactSheet && fs.existsSync(rv.contactSheet) ? (assertContained(rdir, rv.contactSheet, 'contact sheet'), rv.contactSheet) : null;
    const review: ReviewEvidence | null = rv ? { sceneChanges: rv.sceneChanges, frames: rv.frames, contactSheet: sheet ? { file: 'review/contact_sheet.jpg', sha256: sha256File(sheet).sha256, times } : null, layout: rv.ok ? this.layoutStrip(rdir, rv.layout ?? null) : null, error: rv.ok ? null : (rv.error ?? 'review failed') } : null;
    const sbv = this.storyboardVoice(s, requestId);
    const beats = lineage.voiceLines?.map((v) => v.beatId) ?? [];
    const measuredVoiceSec = sbv && sbv !== 'MISSING' && beats.length === sbv.stems.length ? Object.fromEntries(sbv.stems.map((st, k) => [beats[k]!, st.dur])) : undefined;
    const report = postRenderCreativeQa({ bundle, lineage, ...(measuredVoiceSec ? { measuredVoiceSec } : {}), demoReceiptCleared: this.demoCleared(s, req), expectBrand: !!this.sceneStyle(s)?.brand, review });
    return { report, sheet };
  }
  /** A7 P0-4: the request's DEMO_CAPTURE receipt is CLEARED now (effective rights applied). */
  private demoCleared(s: Scope, req: ProductionRequest): boolean {
    if (!req.receipts.demo) return false;
    const d = this.effectiveRights(s).get(req.receipts.demo);
    return !!d && d.kind === 'DEMO_CAPTURE' && d.status === 'CLEARED';
  }
  /** A7 P0-3: the parts of the creative profile the scene compiler uses (undefined = no profile: A6 look). */
  private sceneStyle(s: Scope): SceneStyle | undefined {
    const p = this.creativeProfile(s)?.profile;
    if (!p) return undefined;
    const { background, accent, text, palette } = p.brand;
    return { brand: { background, accent, text, ...(palette ? { palette } : {}) }, ...(p.captions.band ? { captionBand: p.captions.band } : {}) };
  }
  creativeProfile(s: Scope): ProfileRef {
    const v = this.db.get<{ v: string }>('SELECT value_json AS v FROM settings WHERE workspace_id = ? AND key = ?', [s.ws, creativeProfileKey(s.ch)])?.v;
    if (!v) return null;
    const r = CreativeProfileSchema.safeParse(JSON.parse(v));
    if (!r.success) throw new AppError('VALIDATION_FAILED', 'stored creative profile is invalid');
    return { profile: r.data, digest: digest(r.data) };
  }

  isOwnerPrincipal(p: Principal) {
    return isOwner(p);
  }
}

const principalSystem: Principal = Object.freeze({ kind: 'system' as const, id: 'production-worker' });

/** A7 quality-first: a session stopped by its own limits (time, turns, budget) leaves a usable checkpoint; errors and cancels do not. */
const authorCheckpointOutcome = (r: { outcome?: string; subtype?: string | null }) => r.outcome === 'TIMEOUT' || (r.outcome === 'ERROR' && /^error_max_/.test(r.subtype ?? ''));
/** Local Kokoro is not bit-exact between runs (measured 2026-12-10: same text, up to 32 ms per line); the page reads WR.beats at run time. */
const RESUME_VOICE_TOLERANCE_SEC = 0.1;
