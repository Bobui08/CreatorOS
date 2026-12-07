/**
 * WR-01.A4 production contracts (frozen in docs/wr-01/a4/PRODUCTION_CONTRACTS.md; additive changes need a note there).
 * Production request, creative bundle, stage receipt and asset receipt. Strict Zod; digests over canonical JSON.
 */
import { z } from 'zod';
import { canonicalJson } from './canonical.ts';
import { Id, IsoInstant, RelPath, Sha256 } from './schemas.ts';

const Text = (max: number) => z.string().max(max);

export const PRODUCTION_STAGES = ['PREPARE', 'SCRIPT', 'STORYBOARD', 'ASSETS', 'VALIDATE', 'RENDER', 'TECH_QA', 'CONTENT_QA', 'REVIEW_READY'] as const;
export const ProductionStageSchema = z.enum(PRODUCTION_STAGES);
export type ProductionStage = z.infer<typeof ProductionStageSchema>;
export const PRODUCTION_REQUEST_SCHEMA = 'wr.production-request/1' as const;
export const CREATIVE_BUNDLE_SCHEMA = 'wr.creative-bundle/1' as const;
/** Caps for creative input/output (contract: 24k chars in / 24k out). */
export const CREATIVE_LIMITS = { maxInputChars: 24_000, maxOutputChars: 24_000, minSec: 30, maxSec: 60, beatEpsilon: 1e-6 } as const;

export const ASSET_KINDS = ['VOICE', 'MUSIC', 'SFX', 'FONT', 'IMAGE', 'FOOTAGE', 'DEMO_CAPTURE', 'CODE_ENGINE'] as const;

/**
 * A6 S6: optional STRUCTURED layout per beat. The agent picks a template from this fixed vocabulary and fills its text;
 * the deterministic scene compiler (packages/production/src/scene-compiler.ts) turns it into the LumReels scene. Free
 * text in `visual` stays descriptive only (the compiler never interprets it). Absent => the compiler uses a caption card.
 */
export const BEAT_TEMPLATES = ['title', 'stat', 'bullets', 'terminal', 'waveform', 'steps', 'endcard'] as const;
export const BeatLayoutSchema = z
  .object({
    template: z.enum(BEAT_TEMPLATES),
    heading: Text(70),
    sub: Text(110),
    items: z.array(Text(70)).max(5),
    /** true => an "Illustration" label is shown for this beat (not a screen recording). */
    illustration: z.boolean(),
  })
  .strict();

/**
 * A6 V2 (creative hardening): optional SHOTS inside a beat. Each shot is one visual subject change; the agent picks the
 * type, icons and camera from fixed vocabularies and fills short text. The compiler draws them (scene-shots.ts); free
 * text is never interpreted. `voice_compare` and `terminal_replay` show only REAL recorded data (a DEMO_CAPTURE passed to
 * the compiler), never agent text pretending to be output.
 */
export const SHOT_TYPES = ['hook_result', 'kinetic', 'icon_scene', 'voice_compare', 'terminal_replay', 'split', 'checklist', 'endcard'] as const;
export const SHOT_ICONS = ['cloud', 'pc', 'coin', 'lock', 'wifi_off', 'mic', 'speaker', 'check', 'cross', 'download', 'terminal', 'chip', 'card', 'clock', 'folder', 'sparkle'] as const;
export const SHOT_CAMERAS = ['still', 'push_in', 'pull_out', 'pan_left', 'pan_right', 'tilt_up'] as const;
export const ShotSchema = z
  .object({
    /** Seconds from the beat start (planned time; scaled when the beat is retimed). The first shot starts at 0. */
    at: z.number().nonnegative(),
    type: z.enum(SHOT_TYPES),
    heading: Text(60),
    /** Big kinetic words, revealed one by one (<= 8 words, each <= 24 chars). */
    words: z.array(Text(24)).max(8),
    items: z.array(Text(60)).max(4),
    icons: z.array(z.enum(SHOT_ICONS)).max(4),
    /** true => the icons are struck through ("no cloud", "no card"). */
    strike: z.boolean(),
    camera: z.enum(SHOT_CAMERAS),
    /** true => an "Illustration" label is shown (not a recording). Forced false for real-capture shots. */
    illustration: z.boolean(),
  })
  .strict();
export type Shot = z.infer<typeof ShotSchema>;

const BeatSchema = z
  .object({
    id: Id,
    startSec: z.number().nonnegative(),
    endSec: z.number().positive(),
    purpose: Text(200).min(1),
    visual: Text(600).min(1),
    motion: Text(300),
    transition: Text(120),
    narration: Text(600),
    caption: Text(200),
    assets: z.array(Id).max(12),
    sfx: z.array(Text(60)).max(8),
    layout: BeatLayoutSchema.optional(),
    shots: z.array(ShotSchema).min(1).max(6).optional(),
  })
  .strict();

const BundleAssetSchema = z
  .object({ id: Id, kind: z.enum(ASSET_KINDS), description: Text(200), receiptId: Id.nullable() })
  .strict();

/** Rules shared by the schema refinement and `creativeBundleProblems` (beats contiguous, 30-60 s, sources, asset ids). */
function bundleIssues(b: { beats: Array<z.infer<typeof BeatSchema>>; claims: Array<{ id: string; sourceIds: string[]; kind: string }>; assets: Array<{ id: string }>; hook: { endSec: number }; voiceSamples?: Array<{ outputId: string; beatId: string }> }): string[] {
  const out: string[] = [];
  const eps = CREATIVE_LIMITS.beatEpsilon;
  if (!b.beats.length) out.push('no beats');
  let t = 0;
  const ids = new Set<string>();
  for (const [i, x] of b.beats.entries()) {
    if (ids.has(x.id)) out.push(`duplicate beat id ${x.id}`);
    ids.add(x.id);
    if (x.endSec <= x.startSec) out.push(`beat ${x.id}: endSec <= startSec`);
    if (Math.abs(x.startSec - t) > eps) out.push(x.startSec > t ? `gap before beat ${x.id} (${t}..${x.startSec})` : `beat ${x.id} overlaps the previous beat (${x.startSec} < ${t})`);
    t = x.endSec;
    if (i === 0 && x.startSec !== 0) out.push('first beat must start at 0');
  }
  if (b.beats.length && (t < CREATIVE_LIMITS.minSec - eps || t > CREATIVE_LIMITS.maxSec + eps)) out.push(`total duration ${t}s outside ${CREATIVE_LIMITS.minSec}-${CREATIVE_LIMITS.maxSec}s`);
  if (b.hook.endSec > 3 + eps) out.push('hook must land within 0-3 s');
  const assetIds = new Set(b.assets.map((a) => a.id));
  for (const x of b.beats) for (const a of x.assets) if (!assetIds.has(a)) out.push(`beat ${x.id}: unknown asset id ${a}`);
  for (const c of b.claims) if (c.kind === 'ESSENTIAL' && c.sourceIds.length === 0) out.push(`essential claim ${c.id} has no sourceIds`);
  for (const x of b.beats) {
    if (!x.shots) continue;
    if (x.shots[0]!.at !== 0) out.push(`beat ${x.id}: first shot must start at 0`);
    for (let i = 1; i < x.shots.length; i++) if (x.shots[i]!.at <= x.shots[i - 1]!.at) out.push(`beat ${x.id}: shot times must increase`);
    const last = x.shots[x.shots.length - 1]!.at;
    if (last >= x.endSec - x.startSec) out.push(`beat ${x.id}: shot at ${last}s starts after the beat ends`);
  }
  const beatIds = new Set(b.beats.map((x) => x.id));
  for (const v of b.voiceSamples ?? []) if (!beatIds.has(v.beatId)) out.push(`voice sample ${v.outputId}: unknown beat ${v.beatId}`);
  for (const v of b.voiceSamples ?? []) if (!b.beats.find((x) => x.id === v.beatId)?.shots?.some((s) => s.type === 'voice_compare')) out.push(`voice sample ${v.outputId}: beat ${v.beatId} has no voice_compare shot`);
  // a voice comparison with nothing to play is a silent, misleading shot: fail closed (A6 V2 call 1 omitted voiceSamples)
  for (const x of b.beats) if (x.shots?.some((s) => s.type === 'voice_compare') && !(b.voiceSamples ?? []).some((v) => v.beatId === x.id)) out.push(`beat ${x.id}: voice_compare shot without voiceSamples`);
  return out;
}

export const CreativeBundleSchema = z
  .object({
    schemaVersion: z.literal(CREATIVE_BUNDLE_SCHEMA),
    title: Text(120).min(1),
    hook: z.object({ text: Text(200).min(1), startSec: z.literal(0), endSec: z.number().positive() }).strict(),
    audienceHypothesis: Text(400),
    claims: z.array(z.object({ id: Id, text: Text(400).min(1), sourceIds: z.array(Text(120)).max(10), kind: z.enum(['ESSENTIAL', 'SUPPORTING']) }).strict()).max(20),
    /** True when the script claims a demonstration (RELEASE_READY then needs a DEMO_CAPTURE receipt). */
    claimsDemonstration: z.boolean(),
    voice: z.object({ speaker: Text(60), lines: z.array(z.object({ beatId: Id, text: Text(600) }).strict()).max(40) }).strict(),
    beats: z.array(BeatSchema).min(1).max(30),
    music: z.object({ style: Text(60), gain: z.number().min(0).max(1) }).strict(),
    safeZones: z.object({ topPx: z.number().int().min(0).max(600), bottomPx: z.number().int().min(0).max(800), sidePx: z.number().int().min(0).max(300) }).strict(),
    cta: Text(200),
    disclosures: z.array(Text(120)).max(8),
    assets: z.array(BundleAssetSchema).max(40),
    /** A6 V2: the creative direction per logical stage (story, hook, visual, ...), descriptive only. */
    direction: z.object({ story: Text(300), hook: Text(300), visual: Text(300), motion: Text(300), camera: Text(300), proof: Text(300), voice: Text(300), captions: Text(300), musicSfx: Text(300), payoff: Text(300) }).strict().optional(),
    /** A6 V2: real recorded voice samples (DEMO_CAPTURE outputs) played in order inside a voice_compare beat. */
    voiceSamples: z.array(z.object({ outputId: Id, beatId: Id }).strict()).max(3).optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    for (const m of bundleIssues(b)) ctx.addIssue({ code: 'custom', message: m });
    if (canonicalJson(b).length > CREATIVE_LIMITS.maxOutputChars) ctx.addIssue({ code: 'custom', message: `bundle exceeds ${CREATIVE_LIMITS.maxOutputChars} chars` });
  });
export type CreativeBundle = z.infer<typeof CreativeBundleSchema>;
export const bundleTotalSec = (b: Pick<CreativeBundle, 'beats'>) => b.beats[b.beats.length - 1]?.endSec ?? 0;

/** Authored scene files (DEV_AGENT_AUTHORED/FIXTURE in A4): written into the stage attempt dir, never executed by WR. */
export const SceneFileSchema = z
  .object({ path: RelPath, content: z.string().max(400_000), /** A6 V2: base64 only for binary media under assets/. */ encoding: z.enum(['utf8', 'base64']).optional() })
  .strict()
  .refine((f) => f.encoding !== 'base64' || (/^assets\/[a-z0-9][a-z0-9_.-]{0,80}\.wav$/i.test(f.path) && /^[A-Za-z0-9+/]*={0,2}$/.test(f.content)), 'base64 scene files must be assets/*.wav with base64 content');

export const ProductionRequestSchema = z
  .object({
    schemaVersion: z.literal(PRODUCTION_REQUEST_SCHEMA),
    requestId: Id,
    channelId: Id,
    mode: z.enum(['PLANNER', 'ISOLATED_PILOT']),
    planRef: z.object({ planId: Id, version: z.number().int().positive(), slotId: Id, authorizationId: Id }).strict().optional(),
    pilotAuth: z.object({ grantedBy: z.literal('DEV_TASK_A4'), scope: z.literal('production-only, no publish'), note: Text(300) }).strict().optional(),
    contentKey: Text(160).min(3),
    candidateRef: z.object({ candidateId: Id, revision: z.number().int().positive() }).strict().optional(),
    claimIds: z.array(Id).max(20),
    language: z.literal('en-US'),
    format: z.object({ aspect: z.literal('9:16'), width: z.literal(1080), height: z.literal(1920), fps: z.literal(30), targetSec: z.tuple([z.literal(30), z.literal(60)]) }).strict(),
    brandStyle: Text(200),
    receipts: z.object({ demo: Id.optional(), rights: z.array(Id).max(40) }).strict(),
    budget: z.object({ maxModelCalls: z.literal(0), maxRenderMin: z.number().int().min(1).max(120), maxDiskMB: z.number().int().min(1).max(50_000) }).strict(),
    enginePin: z.object({ name: Text(40).min(1), head: Text(64).min(1), version: Text(40).min(1) }).strict(),
    /** FIXTURE / DEV_AGENT_AUTHORED creative input. Absent => the SCRIPT stage needs an agent (WAITING_AGENT in A4). */
    creative: z
      .object({
        /**
         * NATIVE_AGENT (A6): the bundle is the output of a live runtime agent call (receipt digest in lineage). Text is never
         * edited; the only allowed change is a deterministic, recorded beat retime to measured TTS lengths (timing-only diff).
         */
        source: z.enum(['FIXTURE', 'DEV_AGENT_AUTHORED', 'NATIVE_AGENT']),
        bundle: CreativeBundleSchema,
        scene: z.array(SceneFileSchema).max(40).optional(),
      })
      .strict()
      .optional(),
    quality: z.enum(['draft', 'looks', 'delivery']).default('draft'),
  })
  .strict()
  .superRefine((r, ctx) => {
    if (r.mode === 'PLANNER') {
      if (!r.planRef) ctx.addIssue({ code: 'custom', message: 'PLANNER mode requires planRef' });
      if (r.pilotAuth) ctx.addIssue({ code: 'custom', message: 'PLANNER mode cannot carry pilotAuth' });
      if (r.contentKey.startsWith('pilot:')) ctx.addIssue({ code: 'custom', message: 'pilot: content keys are for ISOLATED_PILOT only' });
    } else {
      if (r.planRef) ctx.addIssue({ code: 'custom', message: 'ISOLATED_PILOT cannot reference a plan' });
      if (!r.pilotAuth) ctx.addIssue({ code: 'custom', message: 'ISOLATED_PILOT requires pilotAuth' });
      if (!/^pilot:[a-z0-9][a-z0-9-]{0,80}$/.test(r.contentKey)) ctx.addIssue({ code: 'custom', message: 'ISOLATED_PILOT contentKey must be pilot:<topicSlug>' });
    }
    const scene = r.creative?.scene ?? [];
    if (scene.reduce((n, f) => n + f.content.length, 0) > 1_500_000) ctx.addIssue({ code: 'custom', message: 'scene files exceed 1.5 MB' });
    if (new Set(scene.map((f) => f.path.toLowerCase())).size !== scene.length) ctx.addIssue({ code: 'custom', message: 'duplicate scene file path' });
  });
export type ProductionRequest = z.infer<typeof ProductionRequestSchema>;

export const StageReceiptSchema = z
  .object({
    workspaceId: Id,
    channelId: Id,
    receiptId: Id,
    requestId: Id,
    stage: ProductionStageSchema,
    jobId: Id,
    attemptFence: z.number().int().positive(),
    inputDigest: Sha256,
    outputDigest: Sha256,
    artifactIds: z.array(Id),
    engineVersion: Text(120),
    outcome: z.enum(['ACCEPTED', 'STALE_REFUSED', 'CANCELLED', 'SUPERSEDED']),
    startedAt: IsoInstant,
    endedAt: IsoInstant,
    accepted: z.boolean(),
    invalidatedAt: IsoInstant.nullable(),
    invalidatedReason: Text(300).nullable(),
  })
  .strict();
export type StageReceipt = z.infer<typeof StageReceiptSchema>;

export const AssetReceiptInputSchema = z
  .object({
    receiptId: Id,
    kind: z.enum(ASSET_KINDS),
    source: Text(300).min(1),
    license: Text(120).min(1),
    licenseUrl: Text(500).nullable(),
    attribution: Text(300),
    restrictions: Text(500),
    fileSha256: Sha256.nullable(),
    verifiedBy: z.enum(['FILE_LICENSE', 'OWNER_ATTESTATION', 'GENERATED_ORIGINAL']),
    status: z.enum(['CLEARED', 'UNKNOWN', 'RESTRICTED']),
  })
  .strict();
export type AssetReceiptInput = z.infer<typeof AssetReceiptInputSchema>;
export const AssetReceiptSchema = AssetReceiptInputSchema.extend({ workspaceId: Id, channelId: Id, createdAt: IsoInstant }).strict();
export type AssetReceipt = z.infer<typeof AssetReceiptSchema>;

/** Release status of a request (computed; nothing here is publish approval). */
export const RELEASE_STATES = ['TECH_QA_PENDING', 'TECH_QA_FAIL', 'HUMAN_PLAYBACK_PENDING', 'CONTENT_QA_FAIL', 'RELEASE_RIGHTS_PENDING', 'RELEASE_READY'] as const;
export type ReleaseState = (typeof RELEASE_STATES)[number];
