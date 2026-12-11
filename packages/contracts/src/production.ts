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

// ---------------- WR-01.A7 Professional Mode: a native LumReels composition ----------------
/** Caps for a native composition (the page an agent writes under the LumReels AUTHORING contract). */
export const COMPOSITION_LIMITS = { maxHtmlChars: 64_000, minHtmlChars: 400, maxSfx: 40 } as const;
/** A PROFESSIONAL agent answer is the bundle (<= maxOutputChars) plus its composition. */
export const PROFESSIONAL_OUTPUT_CHARS = CREATIVE_LIMITS.maxOutputChars + COMPOSITION_LIMITS.maxHtmlChars + 8_000;
/** The LumReels synthesized SFX names (engine/AUTHORING.md); no downloaded sound is ever used. */
export const NATIVE_SFX = ['whoosh', 'swoosh', 'swipe', 'pop', 'bubble', 'water-drop', 'click', 'tick', 'typing', 'ding', 'chime', 'coin', 'notification', 'success', 'error', 'riser', 'impact', 'boom', 'thud', 'punch', 'stamp', 'glitch', 'sparkle', 'paper', 'page-flip', 'heartbeat', 'camera-shutter', 'zap', 'braam', 'hiss', 'beep'] as const;
/**
 * Professional Mode (A7): the agent designs the frames as one self-contained LumReels page (HTML/CSS/SVG/GSAP/Three core)
 * instead of picking compiler shots. WR still owns the voice (measured), captions, brand, AI tag, facts and rights: it
 * injects them around the page (`window.WR`) and checks the page before any TTS. SFX are tied to beats, not seconds,
 * so they follow the measured voice.
 */
export const CompositionSchema = z
  .object({
    html: z.string().min(COMPOSITION_LIMITS.minHtmlChars).max(COMPOSITION_LIMITS.maxHtmlChars),
    sfx: z.array(z.object({ beatId: Id, at: z.number().min(0).max(30), name: z.enum(NATIVE_SFX), gain: z.number().min(-30).max(-6).optional() }).strict()).max(COMPOSITION_LIMITS.maxSfx),
  })
  .strict();
export type Composition = z.infer<typeof CompositionSchema>;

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
export const SHOT_TYPES = [
  'hook_result', 'kinetic', 'icon_scene', 'voice_compare', 'terminal_replay', 'split', 'checklist', 'endcard',
  // A7 P1 typed primitives: each carries its own payload (SHOT_PAYLOAD), drawn from facts, hashed files or reviewed recipes
  'data_chart', 'code_view', 'screen_capture', 'receipt_card', 'verdict_matrix', 'stat_counter', 'image', 'hero',
] as const;
export type ShotType = (typeof SHOT_TYPES)[number];
/** A7 P1 (amendment A2): reviewed, deterministic hero compositions (no agent-written JS). */
export const HERO_IDS = ['particle_assemble', 'code_to_motion', 'wireframe_globe', 'code_swarm'] as const;
export const CODE_LANGS = ['js', 'ts', 'html', 'css', 'py', 'ps1', 'json', 'text'] as const;
/** A7 P1: the payload field each typed primitive needs (null = the A6 text/icon fields only). */
export const SHOT_PAYLOAD = {
  hook_result: null, kinetic: null, icon_scene: null, voice_compare: null, terminal_replay: null, split: null, checklist: null, endcard: null,
  data_chart: 'chart', code_view: 'code', screen_capture: 'media', receipt_card: 'rows', verdict_matrix: 'matrix', stat_counter: 'stat', image: 'media', hero: 'hero',
} as const satisfies Record<ShotType, string | null>;
export const SHOT_PAYLOAD_KEYS = ['chart', 'code', 'media', 'rows', 'matrix', 'stat', 'hero'] as const;
const Num = z.number().finite();
const FactIds = z.array(Id).min(1).max(3);
const Mark = z.enum(['yes', 'no', 'partial']);
/** One line of real code: printable characters and spaces only (no tabs or control characters). */
const CodeLine = z.string().max(44).regex(/^[\x20-\x7E]*$/);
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
    // ---- A7 P1 payloads: exactly the one SHOT_PAYLOAD[type] names (checked in bundleIssues) ----
    /** data_chart: brief facts as a bar or line chart (every point traceable to the cited fact ids). */
    chart: z.object({ kind: z.enum(['bar', 'line']), unit: Text(12), points: z.array(z.object({ label: Text(16).min(1), value: Num }).strict()).min(2).max(6), factIds: FactIds, highlight: z.number().int().min(0).max(5).optional() }).strict().optional(),
    /** code_view: lines copied verbatim from a hashed CODE_FILE brief artefact (verified against the file before render). */
    code: z.object({ artefactId: Id, lang: z.enum(CODE_LANGS), lines: z.array(CodeLine).min(2).max(10), highlight: z.array(z.number().int().min(0).max(9)).max(4) }).strict().optional(),
    /** screen_capture / image: a hashed brief artefact with a CLEARED rights receipt; focus/zoom move the camera inside it. */
    media: z.object({ artefactId: Id, focus: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).strict().optional(), zoom: z.number().min(1).max(2.5).optional() }).strict().optional(),
    /** receipt_card: label/value rows (a price, a time, a size), each value from a cited fact. */
    rows: z.array(z.object({ label: Text(28).min(1), value: Text(24).min(1), factId: Id }).strict()).min(2).max(5).optional(),
    /** verdict_matrix: two options compared on 2-4 criteria (yes / no / partial). */
    matrix: z.object({ cols: z.tuple([Text(14).min(1), Text(14).min(1)]), rows: z.array(z.object({ label: Text(24).min(1), marks: z.tuple([Mark, Mark]) }).strict()).min(2).max(4) }).strict().optional(),
    /** stat_counter: one measured number counting up from `from` (default 0). */
    stat: z.object({ value: Num, from: Num.optional(), decimals: z.number().int().min(0).max(2), prefix: Text(4), unit: Text(14), factIds: FactIds }).strict().optional(),
    /** hero: a reviewed composition (HERO_IDS); `text` is what it assembles into (hero recipes only, never agent JS). */
    hero: z.object({ id: z.enum(HERO_IDS), text: z.string().max(12).regex(/^[A-Za-z0-9 $%.+-]*$/).optional() }).strict().optional(),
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
  // A7 P1: a typed primitive carries exactly its own payload; numbers cite facts the claims already cite
  const cited = new Set(b.claims.flatMap((c) => c.sourceIds));
  for (const x of b.beats) {
    for (const [j, s] of (x.shots ?? []).entries()) {
      const want = (SHOT_PAYLOAD as Record<string, string | null>)[s.type] ?? null;
      const rec = s as Record<string, unknown>;
      if (want && rec[want] === undefined) out.push(`beat ${x.id} shot ${j + 1}: ${s.type} needs "${want}"`);
      for (const k of SHOT_PAYLOAD_KEYS) if (k !== want && rec[k] !== undefined) out.push(`beat ${x.id} shot ${j + 1}: "${k}" is not allowed on ${s.type}`);
      const facts = [...(s.chart?.factIds ?? []), ...(s.stat?.factIds ?? []), ...(s.rows ?? []).map((r) => r.factId)];
      for (const f of facts) if (!cited.has(f)) out.push(`beat ${x.id} shot ${j + 1}: fact ${f} is not cited by any claim`);
      if (s.code) for (const h of s.code.highlight) if (h >= s.code.lines.length) out.push(`beat ${x.id} shot ${j + 1}: highlight ${h} is past the last code line`);
      if (s.chart?.highlight !== undefined && s.chart.highlight >= s.chart.points.length) out.push(`beat ${x.id} shot ${j + 1}: chart highlight ${s.chart.highlight} is past the last point`);
    }
  }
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
    // A7 P0-2: `text` is the DISPLAY narration (captions); optional `say` is what the TTS speaks (acronyms spelled, numbers as words)
    voice: z.object({ speaker: Text(60), lines: z.array(z.object({ beatId: Id, text: Text(600), say: Text(600).optional() }).strict()).max(40) }).strict(),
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
    /** A7 Professional Mode: the native page that draws the frames (its own cap; the beats and words stay under maxOutputChars). */
    composition: CompositionSchema.optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    for (const m of bundleIssues(b)) ctx.addIssue({ code: 'custom', message: m });
    const { composition, ...plan } = b;
    if (canonicalJson(plan).length > CREATIVE_LIMITS.maxOutputChars) ctx.addIssue({ code: 'custom', message: `bundle exceeds ${CREATIVE_LIMITS.maxOutputChars} chars` });
    const ids = new Set(b.beats.map((x) => x.id));
    for (const s of composition?.sfx ?? []) if (!ids.has(s.beatId)) ctx.addIssue({ code: 'custom', message: `composition sfx names unknown beat ${s.beatId}` });
  });
export type CreativeBundle = z.infer<typeof CreativeBundleSchema>;
export const bundleTotalSec = (b: Pick<CreativeBundle, 'beats'>) => b.beats[b.beats.length - 1]?.endSec ?? 0;

// ---------------- WR-01.A7 S3/S4: reusable creative standards + the agent-facing bundle contract ----------------
/**
 * The cross-field rules of CreativeBundleSchema in plain words (A7 S4, CR-A7-03). JSON Schema cannot express them, so the
 * agent input states them; the SAME CreativeBundleSchema still validates the output. Keep in sync with bundleIssues.
 */
/** A7 P0-7: kinds of demonstrable artefact a brief can name. */
export const BRIEF_ARTEFACT_KINDS = ['DEMO_CAPTURE', 'SCREEN_RECORDING', 'DATA_SERIES', 'CODE_FILE', 'BEFORE_AFTER', 'RENDERED_ANIMATION', 'IMAGE'] as const;
/** A7 P1: a licensed still (A3 priority 3-4) illustrates; it is never something the short can demonstrate (P0-7). */
export const DEMONSTRABLE_ARTEFACT_KINDS: ReadonlySet<string> = new Set(BRIEF_ARTEFACT_KINDS.filter((k) => k !== 'IMAGE'));
export const CREATIVE_BUNDLE_RULES: readonly string[] = Object.freeze([
  'Output exactly one JSON object with schemaVersion "wr.creative-bundle/1" and no other text. Unknown fields are rejected.',
  'beats: 1-30 items; the first beat starts at 0; each beat starts exactly where the previous one ends (no gap, no overlap); endSec > startSec; beat ids unique.',
  'Total duration (last beat endSec) is between 30 and 60 seconds.',
  'hook.startSec is 0 and hook.endSec is at most 3.',
  'Every id in beats[].assets must be an id listed in assets[]. Use an empty assets[] and empty beats[].assets if you have no receipted asset.',
  'claims: an ESSENTIAL claim needs at least one sourceId from the given claimIds; never invent data, numbers or sources.',
  'shots (optional, 1-6 per beat): the first shot has at = 0; shot times strictly increase; every shot starts before the beat ends (at < endSec - startSec).',
  'voice_compare and terminal_replay shots show only real recorded data; a voice_compare shot requires voiceSamples for that beat. Do not use them unless the request lists such recordings.',
  'Typed shots carry exactly their own payload: data_chart.chart, code_view.code, screen_capture.media, image.media, receipt_card.rows, verdict_matrix.matrix, stat_counter.stat, hero.hero; other shot types carry none. Every factId in chart, stat or rows also appears in some claim sourceIds. code.lines are copied verbatim from a brief CODE_FILE artefact and media.artefactId names a brief artefact: never invent code, numbers or recordings.',
  'voice.lines reference existing beat ids; narration is American English, natural pace.',
  'voice.speaker is exactly one local Kokoro voice id such as am_michael or af_heart, with no other text.',
  'Text limits: title <= 120, hook.text <= 200, beat.visual <= 600, narration <= 600, caption <= 200, cta <= 200 characters.',
]);

/** A minimal VALID bundle (checked by a unit test with CreativeBundleSchema), shown to the agent as the shape to follow. */
export const CREATIVE_BUNDLE_EXAMPLE = Object.freeze({
  schemaVersion: CREATIVE_BUNDLE_SCHEMA,
  title: 'Example: the result first, then how',
  hook: { text: 'This 40-second video cost $0 to render.', startSec: 0, endSec: 2.5 },
  audienceHypothesis: 'Independent creators who pay for AI subscriptions.',
  claims: [],
  claimsDemonstration: false,
  voice: { speaker: 'am_michael', lines: [{ beatId: 'b1', text: 'This 40-second video cost zero dollars to render.' }, { beatId: 'b2', text: 'Here is the exact workflow.' }, { beatId: 'b3', text: 'Try it on your next short.' }] },
  beats: [
    { id: 'b1', startSec: 0, endSec: 8, purpose: 'proof-led hook', visual: 'Finished result on screen first', motion: 'push in', transition: 'cut', narration: 'This 40-second video cost zero dollars to render.', caption: '$0 to render', assets: [], sfx: ['whoosh'],
      shots: [{ at: 0, type: 'hook_result', heading: '$0 render', words: ['$0', 'render'], items: [], icons: ['coin'], strike: false, camera: 'push_in', illustration: true }] },
    { id: 'b2', startSec: 8, endSec: 30, purpose: 'show the workflow', visual: 'Three steps as cards', motion: 'cards slide in', transition: 'cut', narration: 'Here is the exact workflow.', caption: '3 steps', assets: [], sfx: [] },
    { id: 'b3', startSec: 30, endSec: 40, purpose: 'payoff and CTA', visual: 'End card with the takeaway', motion: 'still', transition: 'none', narration: 'Try it on your next short.', caption: 'Try it', assets: [], sfx: [] },
  ],
  music: { style: 'minimal electronic', gain: 0.2 },
  safeZones: { topPx: 220, bottomPx: 420, sidePx: 60 },
  cta: 'Follow for honest AI cost tests.',
  disclosures: [],
  assets: [],
});

/**
 * Versioned creative profile of one workspace/channel (multi-niche: nothing Work Rewired specific lives in core code).
 * Concise standards only; source ids point at the research registry. Fonts are marked unverified until checked
 * against the installed engine.
 */
export const CREATIVE_PROFILE_SCHEMA = 'wr.creative-profile/1' as const;
const Hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/);
export const CreativeProfileSchema = z
  .object({
    schemaVersion: z.literal(CREATIVE_PROFILE_SCHEMA),
    profileId: Id,
    revision: z.number().int().positive(),
    positioning: Text(300).min(1),
    audience: Text(300).min(1),
    language: z.literal('en-US'),
    tagline: Text(120),
    pillars: z.array(z.object({ id: Id, label: Text(60).min(1), category: Text(80).min(1) }).strict()).min(1).max(8),
    formats: z.array(z.object({ id: z.string().regex(/^[A-Z]$/), name: Text(60).min(1), rules: Text(300).min(1) }).strict()).min(1).max(8),
    hookRules: z.array(Text(200).min(1)).max(8),
    visualRules: z.array(Text(200).min(1)).max(8),
    audioRules: z.array(Text(200).min(1)).max(8),
    /** A7 rev 2 (optional): the beat spine, copy rules and claim/evidence rules inherited from the owner's Creative Production Bible. */
    structureRules: z.array(Text(200).min(1)).max(8).optional(),
    scriptRules: z.array(Text(200).min(1)).max(8).optional(),
    evidenceRules: z.array(Text(200).min(1)).max(8).optional(),
    brand: z.object({ background: Hex, accent: Hex, text: Hex, fonts: z.array(Text(60)).max(5), fontsVerified: z.boolean(), /** A7 rev 2: extra named tokens (e.g. surface, coral). */ palette: z.record(z.string().regex(/^[a-z][a-zA-Z0-9-]{0,31}$/), Hex).optional() }).strict()
      .refine((b) => Object.keys(b.palette ?? {}).length <= 10, 'at most 10 extra palette tokens'),
    captions: z.object({
      note: Text(200), wpmTarget: z.tuple([z.number().int().min(80).max(260), z.number().int().min(80).max(260)]),
      /** A7 P0-2: burned-in caption band on the 1080x1920 frame (px). Absent = the compiler's safe-zone default. */
      band: z.object({ top: z.number().int().min(900).max(1500), bottom: z.number().int().min(1000).max(1700) }).strict().refine((b) => b.bottom - b.top >= 120 && b.bottom - b.top <= 400, 'caption band 120-400 px tall').optional(),
    }).strict(),
    sourceIds: z.array(Text(120)).max(40),
    /** A7 rev 2: the source document this profile condenses (hash only; the document itself stays local). */
    sourceDoc: z.object({ title: Text(120).min(1), version: Text(40).min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/) }).strict().optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    if (p.captions.wpmTarget[0] > p.captions.wpmTarget[1]) ctx.addIssue({ code: 'custom', message: 'wpmTarget must be [low, high]' });
    if (canonicalJson(p).length > 9000) ctx.addIssue({ code: 'custom', message: 'creative profile exceeds 9000 chars (keep it concise)' });
  });
export type CreativeProfile = z.infer<typeof CreativeProfileSchema>;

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
    // RCV-05: LIVE model sessions this request may start in its lifetime (SCRIPT calls + authoring sessions; a resumed
    // checkpoint is not a new session). 0 = none. Each one still needs its own single-use owner approval of its exact digest.
    budget: z.object({ maxModelCalls: z.number().int().min(0).max(4), maxRenderMin: z.number().int().min(1).max(120), maxDiskMB: z.number().int().min(1).max(50_000) }).strict(),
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
    /**
     * A7: the owner-reviewed brief a creative agent writes from (topic, packaging, dated facts with sources, forbidden
     * wording). Optional; when present, every claimId is a fact id and agent bundles may only cite these fact ids.
     */
    brief: z
      .object({
        topic: Text(300).min(1),
        title: Text(120).optional(),
        hookConcept: Text(300).optional(),
        facts: z.array(z.object({ id: Id, text: Text(400).min(1), source: Text(300).min(1), retrievedAt: Text(40).min(1) }).strict()).min(1).max(20),
        forbidden: z.array(Text(200).min(1)).max(20),
        /**
         * A7 P0-7 (RCA F8): what the short can SHOW: a recorded demo, a data series, a code file, a before/after or a
         * rendered animation (source + optional sha256). A brief with only licence or price facts has nothing to show and
         * is HELD before any agent call. A7 P1: `receiptId` names the CLEARED rights receipt for the hashed file; a shot
         * may show the artefact only through it (code_view, screen_capture, image).
         */
        /** A7 P1: the creative-profile format this short follows (selects the director-pack format snippet). */
        formatId: z.enum(['A', 'B', 'E', 'F']).optional(),
        /**
         * A7 (ChatGPT B5 review): ENGINEERING_BENCHMARK (default, the A7 benchmark rules) or AUDIENCE_FIRST (the pack's
         * mode-audience note replaces the format note; pictures fill the stage; hashes stay in receipts, not on screen).
         * Evidence, rights and wording gates are the same in both modes.
         */
        mode: z.enum(['ENGINEERING_BENCHMARK', 'AUDIENCE_FIRST']).optional(),
        /** A7: PROFESSIONAL asks the agent for a native composition (Professional Mode); STANDARD (default) = scene compiler shots. */
        production: z.enum(['STANDARD', 'PROFESSIONAL']).optional(),
        artefacts: z.array(z.object({ id: Id, kind: z.enum(BRIEF_ARTEFACT_KINDS), description: Text(300).min(1), source: Text(300).min(1), sha256: z.string().regex(/^[0-9a-f]{64}$/).optional(), receiptId: Id.optional(),
          // A7 quality-first: proof the video's claims depend on; Professional Mode must really SHOW it (measured on the rendered page)
          required: z.boolean().optional(),
          /**
           * A7 CR-03 evidence intelligence: AUDIENCE_PROOF must be shown while its claim is spoken (same as required);
           * SUPPORTING may be shown when it helps the viewer; INTERNAL verifies a fact for WR's receipts and is never shown.
           * Absent: AUDIENCE_PROOF when required, else SUPPORTING (older requests read as before).
           */
          tier: z.enum(['AUDIENCE_PROOF', 'SUPPORTING', 'INTERNAL']).optional() }).strict()).max(8).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((r, ctx) => {
    if (r.brief) {
      const ids = new Set(r.brief.facts.map((f) => f.id));
      if (ids.size !== r.brief.facts.length) ctx.addIssue({ code: 'custom', message: 'brief fact ids must be unique' });
      for (const c of r.claimIds) if (!ids.has(c)) ctx.addIssue({ code: 'custom', message: `claimId ${c} is not a brief fact id` });
      const aids = (r.brief.artefacts ?? []).map((a) => a.id);
      if (new Set(aids).size !== aids.length) ctx.addIssue({ code: 'custom', message: 'brief artefact ids must be unique' });
      for (const a of r.brief.artefacts ?? []) {
        if (a.required && a.tier && a.tier !== 'AUDIENCE_PROOF') ctx.addIssue({ code: 'custom', message: `brief artefact ${a.id}: required proof must be tier AUDIENCE_PROOF, not ${a.tier}` });
      }
    }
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

/** A7 CR-03: the evidence tier of a brief artefact (an absent tier keeps the older meaning of `required`). */
export function artefactTier(a: { required?: boolean | undefined; tier?: 'AUDIENCE_PROOF' | 'SUPPORTING' | 'INTERNAL' | undefined }): 'AUDIENCE_PROOF' | 'SUPPORTING' | 'INTERNAL' {
  return a.tier ?? (a.required ? 'AUDIENCE_PROOF' : 'SUPPORTING');
}
