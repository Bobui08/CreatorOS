/**
 * A6 V2: creative QA, kept SEPARATE from the technical QA (TECHNICAL_FREEZE_QA = the existing TECH_QA: decode, black,
 * freeze, loudness). Two parts:
 *  - CREATIVE_PACING_QA: measured, reusable checks over the compiled scene lineage (what is on screen and when), the
 *    bundle and, optionally, pixel scene changes measured on the MP4. Background motion never counts: only shot starts,
 *    real-sample starts and pixel scene cuts above a threshold do.
 *  - VISUAL_STORYTELLING_QA: a fixed rubric a reviewer fills from the contact sheet and playback. It is never computed
 *    and never auto-passes (status REVIEWER_ASSESSMENT_REQUIRED until a named reviewer records it).
 * V1 scenes (no shots) are analysed as one shot per beat, so V1 and V2 are compared with the same checks.
 */
import { spawn } from 'node:child_process';
import type { CreativeBundle } from '@wr/contracts';
import type { CompiledScene } from './scene-compiler.ts';
import { SWARM_MIN_SEC, type ShotLineage } from './scene-shots.ts';

/** /2 (A7 P0-3): palette_variety removed (rotation is not quality evidence and broke the brand look); brand_canvas added. */
export const CREATIVE_QA_VERSION = 'wr.creative-qa/2' as const;
/** Experimental defaults (A6), tuned for 30-60 s US Shorts; recorded in every report so a later change is visible. */
export const CREATIVE_LIMITS_V1 = {
  maxHoldSec: 3.5,
  maxProofHoldSec: 6.5,
  maxMedianChangeSec: 3.0,
  minDistinctShotTypes: 4,
  maxSameTypeRun: 2,
  maxWordsPerShot: 12,
  maxTextOnlyShare: 0.5,
  minProofShare: 0.15,
  maxCaptionCps: 20,
  minCaptionSec: 0.7,
  narrationWps: [2.0, 3.4] as [number, number],
  hookMaxSec: 3,
  minCameras: 3,
  maxPixelGapSec: 4.0,
  sceneThreshold: 0.2,
} as const;

export type CheckStatus = 'PASS' | 'FAIL' | 'WARN' | 'NOT_MEASURED';
export interface CreativeCheck { id: string; status: CheckStatus; value: number | string | null; limit: string; detail: string }
export interface CreativePacingReport {
  version: typeof CREATIVE_QA_VERSION;
  kind: 'CREATIVE_PACING_QA';
  verdict: 'PASS' | 'PASS_WITH_WARNINGS' | 'FAIL';
  limits: typeof CREATIVE_LIMITS_V1;
  totalSec: number;
  shots: number;
  visualEvents: number[];
  checks: CreativeCheck[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : 0; };
const wc = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/** V1 lineage has no shots: one pseudo-shot per beat from its layout template. */
export function shotsOf(b: CreativeBundle, lineage: CompiledScene['lineage']): ShotLineage[] {
  if (lineage.shots?.length) return lineage.shots;
  return lineage.beats.map((x, i) => {
    const lay = b.beats[i]?.layout;
    const words = lay ? wc(lay.heading) + wc(lay.sub) + lay.items.reduce((n, s) => n + wc(s), 0) : wc(b.beats[i]?.caption ?? '');
    return { beatId: x.id, s: x.startSec, e: x.endSec, type: x.template, camera: 'push_in', palette: 'ink', transition: 'fade', words, icons: 0, textOnly: x.template !== 'waveform', proof: false, illustration: x.illustration, events: [] };
  });
}

export function creativePacingQa(i: {
  bundle: CreativeBundle;
  lineage: CompiledScene['lineage'];
  /** Measured narration seconds per beat (voice-meta of the render). */
  measuredVoiceSec?: Record<string, number>;
  /** A cleared DEMO_CAPTURE receipt backs the proof shots. */
  demoReceiptCleared?: boolean;
  /** Pixel scene-change times (seconds) measured on the MP4, if run. */
  pixelChanges?: number[] | null;
  /** A7: the channel has a creative profile brand, so every shot must sit on the brand canvas. */
  expectBrand?: boolean;
}): CreativePacingReport {
  const L = CREATIVE_LIMITS_V1;
  const { bundle: b, lineage } = i;
  const shots = shotsOf(b, lineage);
  const total = lineage.totalSec;
  const checks: CreativeCheck[] = [];
  const add = (id: string, ok: boolean | null, value: number | string | null, limit: string, detail = '', warnOnly = false) =>
    checks.push({ id, status: ok === null ? 'NOT_MEASURED' : ok ? 'PASS' : warnOnly ? 'WARN' : 'FAIL', value, limit, detail });

  // visual events = shot starts + in-shot changes the compiler drew (a real sample taking over the frame, the verdict);
  // background motion is never an event
  const events = [...new Set([...shots.map((s) => s.s), ...shots.flatMap((s) => s.events ?? [])].map(r2))].sort((a, c) => a - c);
  const gaps = events.map((t, k) => ({ t, gap: r2((events[k + 1] ?? total) - t) }));
  const proofAt = (t: number) => shots.some((s) => s.proof && t >= s.s - 0.01 && t < s.e);
  const plain = gaps.filter((g) => !proofAt(g.t)), proof = gaps.filter((g) => proofAt(g.t));
  const maxPlain = Math.max(0, ...plain.map((g) => g.gap)), maxProof = Math.max(0, ...proof.map((g) => g.gap));
  add('max_subject_hold', maxPlain <= L.maxHoldSec, r2(maxPlain), `<= ${L.maxHoldSec} s`, `longest hold at ${plain.find((g) => g.gap === maxPlain)?.t ?? '-'} s`);
  add('max_proof_hold', proof.length ? maxProof <= L.maxProofHoldSec : null, proof.length ? r2(maxProof) : null, `<= ${L.maxProofHoldSec} s (a real demo may hold a little longer)`);
  const med = median(gaps.map((g) => g.gap));
  add('median_visual_change', med <= L.maxMedianChangeSec, r2(med), `<= ${L.maxMedianChangeSec} s`, `${events.length} visual events in ${total} s`);

  const types = new Set(shots.map((s) => s.type));
  add('distinct_shot_types', types.size >= L.minDistinctShotTypes, types.size, `>= ${L.minDistinctShotTypes}`, [...types].join(', '));
  let run = 1, maxRun = 1;
  for (let k = 1; k < shots.length; k++) { run = shots[k]!.type === shots[k - 1]!.type ? run + 1 : 1; maxRun = Math.max(maxRun, run); }
  add('max_same_type_run', maxRun <= L.maxSameTypeRun, maxRun, `<= ${L.maxSameTypeRun}`);
  const maxWords = Math.max(0, ...shots.map((s) => s.words));
  add('max_words_on_screen', maxWords <= L.maxWordsPerShot, maxWords, `<= ${L.maxWordsPerShot} per shot (captions excluded)`);
  const dur = (s: ShotLineage) => Math.max(0, s.e - s.s);
  const textShare = shots.filter((s) => s.textOnly).reduce((n, s) => n + dur(s), 0) / (total || 1);
  add('text_only_share', textShare <= L.maxTextOnlyShare, r2(textShare), `<= ${L.maxTextOnlyShare} of the runtime`);
  const proofShare = shots.filter((s) => s.proof).reduce((n, s) => n + dur(s), 0) / (total || 1);
  if (b.claimsDemonstration) add('proof_coverage', proofShare >= L.minProofShare && i.demoReceiptCleared === true, r2(proofShare), `>= ${L.minProofShare} of the runtime, backed by a CLEARED DEMO_CAPTURE`, i.demoReceiptCleared ? 'receipt cleared' : 'no cleared demo receipt');
  else add('proof_coverage', proofShare >= L.minProofShare, r2(proofShare), `>= ${L.minProofShare} of the runtime`, 'no demonstration claimed', true);

  const first = shots[0];
  const hookOk = !!first && first.s === 0 && first.type !== 'endcard' && (first.words > 0 || first.icons > 0 || first.picture === true) && b.hook.endSec <= L.hookMaxSec;
  add('hook_visible_at_0', hookOk, first ? `${first.type} (${first.words} words, ${first.icons} icons)` : null, `frame 0 shows the hook; hook ends <= ${L.hookMaxSec} s`);

  const cc = lineage.captions ?? [];
  if (cc.length) {
    const cps = Math.max(...cc.map((c) => c.text.length / Math.max(0.05, c.e - c.s)));
    const shortest = Math.min(...cc.map((c) => c.e - c.s));
    add('caption_cps', cps <= L.maxCaptionCps + 0.005, r2(cps), `<= ${L.maxCaptionCps} chars/s`);
    add('caption_min_display', shortest >= L.minCaptionSec - 0.005, r2(shortest), `>= ${L.minCaptionSec} s`, '', true);
  } else add('caption_cps', null, null, `<= ${L.maxCaptionCps} chars/s`, 'no caption windows in lineage');

  const mv = i.measuredVoiceSec;
  if (mv && Object.keys(mv).length) {
    const lines = new Map<string, string>();
    for (const l of b.voice.lines) lines.set(l.beatId, [lines.get(l.beatId), l.text].filter(Boolean).join(' '));
    const w = [...lines.entries()].filter(([id]) => mv[id] !== undefined).reduce((n, [, t]) => n + wc(t), 0);
    const sec = [...lines.keys()].reduce((n, id) => n + (mv[id] ?? 0), 0);
    const wps = sec ? w / sec : 0;
    add('narration_pace', wps >= L.narrationWps[0] && wps <= L.narrationWps[1], r2(wps), `${L.narrationWps[0]}-${L.narrationWps[1]} words/s`, '', true);
  } else add('narration_pace', null, null, `${L.narrationWps[0]}-${L.narrationWps[1]} words/s`, 'no measured TTS lengths');

  // A7 P0-3: one brand canvas instead of palette rotation (VIDEO_01 cycled lime/blue/coral against the carbon brand)
  const pals = [...new Set(shots.map((s) => s.palette))];
  if (i.expectBrand || lineage.style) add('brand_canvas', lineage.style?.brand === true && pals.length === 1 && pals[0] === 'brand', pals.join(', '), 'every shot on the profile brand canvas', lineage.style?.brand ? '' : 'the scene was not compiled with the profile brand');
  else add('brand_canvas', null, null, 'every shot on the profile brand canvas', 'no creative profile brand');
  const cams = new Set(shots.map((s) => s.camera));
  add('camera_variety', cams.size >= L.minCameras, cams.size, `>= ${L.minCameras} camera moves`, [...cams].join(', '), true);

  if (i.pixelChanges) {
    const pts = [0, ...i.pixelChanges, total].sort((a, c) => a - c);
    const maxGap = Math.max(...pts.slice(1).map((t, k) => t - pts[k]!));
    add('pixel_scene_gap', maxGap <= L.maxPixelGapSec, r2(maxGap), `<= ${L.maxPixelGapSec} s between scene cuts (ffmpeg scene > ${L.sceneThreshold})`, `${i.pixelChanges.length} cuts measured`);
  } else add('pixel_scene_gap', null, null, `<= ${L.maxPixelGapSec} s`, 'MP4 not measured');

  const fails = checks.filter((c) => c.status === 'FAIL').length, warns = checks.filter((c) => c.status === 'WARN').length;
  return { version: CREATIVE_QA_VERSION, kind: 'CREATIVE_PACING_QA', verdict: fails ? 'FAIL' : warns ? 'PASS_WITH_WARNINGS' : 'PASS', limits: L, totalSec: total, shots: shots.length, visualEvents: events, checks };
}

/**
 * A7 P0-4: PRE-RENDER creative gate (STORYBOARD), generalised from the A6 pilot checks. VIDEO_01 rendered a card slideshow
 * with no proof, palette rotation and captions in silence because nothing checked the compiled scene before the render.
 *  - HARD rules block the storyboard (the render is never spent on them). Thresholds are fixed and recorded; never lowered
 *    to pass.
 *  - GUIDELINES (pacing, hold length, words, variety, narration pace) are recorded for the reviewer with role exceptions
 *    (checklist / endcard may carry more words; a proof shot may hold longer). A guideline miss never blocks and never passes
 *    a video: playback by the owner decides.
 * Run twice: on the PLANNED scene before the narration is synthesized (timing-free rules only, so a doomed storyboard costs
 * no TTS), then on the MEASURED scene (all rules). A PASS here is not creative approval.
 */
export const CREATIVE_GATE_VERSION = 'wr.creative-gate/1' as const;
export const CREATIVE_GATE_LIMITS = { maxCardShare: 0.7, maxWordsOnScreenHard: 16, maxSameTypeRun: CREATIVE_LIMITS_V1.maxSameTypeRun } as const;
/** Shot types whose text is a list or a call to action (role exception for the words-per-shot guideline). */
const WORDY_ROLES = new Set(['checklist', 'endcard']);
export interface CreativeGateReport {
  version: typeof CREATIVE_GATE_VERSION;
  kind: 'PRE_RENDER_CREATIVE_GATE';
  timing: 'PLANNED' | 'MEASURED';
  verdict: 'PASS' | 'PASS_WITH_NOTES' | 'FAIL';
  limits: typeof CREATIVE_GATE_LIMITS;
  hard: CreativeCheck[];
  guidelines: CreativeCheck[];
  note: string;
}
/**
 * A7 owner standards 5 and 6 (B4 review, 2026-12-09): wording checks a script can fail on its own text.
 * 5. A heading with a bare time ("Test render, 0.5 s") reads as how long something took: a time in a heading needs, in the same
 *    clause, a word saying what it measures (at, took, in, for, long, save, a week ...). "30-second Short" / "30 second Short"
 *    describe a length and pass; only 4-digit or apostrophe decades ("1990s", "'90s") are not times; "30s" and "0:45" are.
 * 6. An AI-free claim must say what it covers: the script and the voice are AI, so only the frames/drawing may be called
 *    AI-free. Every text the viewer sees or hears is checked (title, hook, narration, voice lines, captions, shot texts, CTA,
 *    disclosures). A claim FAILS unless its clause names the frames/drawing and nothing else the video is made of. Three
 *    narrow exemptions, all about text that is not a claim on how this video was made: a question ("No AI policy?"); a general
 *    statement about AI tools, or about a named third-party product, that does not mention making the video ("No AI tool
 *    fixes a bad process", "Excel works without AI"); and a comparison label bound to its pair in ONE typed component of
 *    one shot (matrix columns, row labels, chart labels) or one string holding both sides ("With AI vs without AI").
 *    A question is exempt only when it does not mention making the video, is not rhetorical ("Who needs AI?") and is not
 *    answered by the next sentence ("No AI? No problem.").
 * 5b (F02). A time verb with a number and no unit ("Render took 154", "Rendered in 2.5") fails in any viewer text.
 * These regexes are a supplemental check, not a semantic guarantee: measured values belong in typed components (stat,
 * rows, chart: value + unit + factIds), and the owner's playback review stays the final check on wording.
 */
const TIME_IN_TEXT = /(?:\b\d+(?:[.,]\d+)?\s*(?:s|sec|secs|seconds?|min|mins|minutes?|ms|h|hrs?|hours?)\b|\b\d{1,2}:\d{2}\b)/i;
const DECADE = /(?:\b(?:1[89]|20)\d0s\b|'\d0s\b)/i;
const LENGTH_ADJ = /\b\d+(?:[.,]\d+)?[\s-]+(?:second|minute|hour)\s+[a-z]/i;
const TIME_CONTEXT = /\b(?:at|took|takes|taking|in|for|after|within|long|length|lasts?|per|elapsed|runtime|duration|render(?:ing)? time|to render|frame|saves?|saved|saving|cuts?|spent|spends?|spending|wasted|lost|back|every|daily|weekly|a (?:day|week|month))\b/i;
const AI = String.raw`(?:ai|artificial intelligence)`;
const MOD = String.raw`(?:[a-z-]+\s+)?`;
const AI_WORD = new RegExp(String.raw`\b${AI}\b`, 'i');
const RHETORICAL = new RegExp(String.raw`\bwho\s+(?:\w+\s+)?needs\s+${MOD}${AI}\b`, 'i');
const NO_AI = new RegExp([
  RHETORICAL.source,
  String.raw`\b(?:never|didn't|did\s+not|don't|do\s+not|doesn't|does\s+not)\s+(?:once\s+|even\s+|ever\s+)?(?:use[ds]?|using|touch(?:ed|es)?|need(?:ed|s)?|rel(?:y|ied|ies)\s+on|involve[ds]?)\s+(?:any\s+)?${MOD}${AI}\b`,
  String.raw`\b${AI}\s+(?:(?:was|is|were|has|had)(?:n't|\s+not|\s+never)|never)\s+(?:been\s+)?(?:used|involved|needed|touched|applied|part\s+of)\b`,
  String.raw`\b(?:100%|fully|entirely|completely|purely|totally)\s+human[- ](?:made|written|created|produced)\b`,
  String.raw`\b(?:no|zero)\s+${MOD}${AI}\b`,
  String.raw`\bwithout\s+(?:any\s+|using\s+(?:any\s+)?)?${MOD}${AI}\b`,
  String.raw`\bnot\s+(?:made|generated|created|written|drawn|voiced|built|done|produced|edited|rendered)\s+(?:with|by|using)\s+(?:any\s+)?${MOD}${AI}\b`,
  String.raw`\b(?:is|are|was|were|isn't|aren't|wasn't)\s+(?:not\s+|never\s+)?(?:an?\s+)?${AI}[- ]?free\b`,
  String.raw`\b(?:is|are|was|were)\s+(?:not|never)\s+${MOD}${AI}\b`,
  String.raw`\bnone\s+of\s+(?:it|this|that)\s+(?:is|was|uses|used)\s+${MOD}${AI}\b`,
  String.raw`\b${AI}[- ]free\b`,
].join('|'), 'i');
const NO_AI_SCOPE = /\b(?:frames?|pixels?|draws?|drawn|drawing|animation itself)\b/i;
const NOT_FRAMES = /\b(?:voices?|voiced|narrat\w*|script\w*|writ\w*|wrote|words?|captions?|music|edit\w*|video|everything|all|said|spoken|sound\w*|audio|text|copy)\b/i;
const ABOUT_THIS_VIDEO = /\b(?:this|these|here|videos?|shorts?|clips?|channel|episodes?|made|making|created|generated|render\w*|edit\w*|voices?|voiced|narrat\w*|script\w*|frames?|pixels?|draw\w*|drew|animat\w*|written|wrote|writing|built|produced|designed|composed|recorded|see|hear|watch\w*)\b/i;
/** we, our tools and our own pipeline are never a "third party" */
const NOT_THIRD_PARTY = /\b(?:we|our|ours|us|i|my|me|mine|work\s*rewired|kokoro|lumreels|hyperframes|claude|tts|pipeline|studio|workflow)\b/i;
const GENERAL_AI = new RegExp(String.raw`\b(?:no|zero)\s+${MOD}${AI}\s+(?:tools?|models?|apps?|agents?|systems?|chatbots?|assistants?|shortcuts?|replacements?|substitutes?|prompts?|plans?|polic(?:y|ies)|budgets?|strateg(?:y|ies)|rollouts?|training|skills?|experience|features?|mode|buttons?|integrations?)\b`, 'i');
const WITH_AI = new RegExp(String.raw`\bwith\s+${MOD}${AI}\b`, 'i');
/** a named product as the subject ("Canva has no AI", "Excel works without AI"); never us, this video or our own tools */
const THIRD_PARTY = /^(?!(?:Everything|Nothing|It|This|That|These|Those|All|Every|Each|The|Our|We|I|You|My|Here|There|Today|Now|One|Some|Most|Any|No|Zero|None|Made|Without|Not|Never|Who|What|Why|How|Where|When|Which|Does|Do|Did|Is|Are|Was|Were|Can)\b)[A-Z][A-Za-z0-9]+(?:'s)?(?:\s+[a-z]+){0,3}\s+(?:has|have|had|comes\s+with|ships\s+with|offers|includes|runs|works|needs|requires)\b/;
/** F02 review: a statement about people at work ("38% of workers don't use AI") or a task ("Without AI, a report takes 4 hours") */
const PEOPLE = /\b(?:workers?|employees?|teams?|managers?|people|companies|firms|businesses|staff|users|leaders|executives|students|developers|engineers|professionals|adults|respondents|\d+\s*%|percent|half|most|many|few)\b/i;
const TASK = /\b(?:reports?|tasks?|emails?|meetings?|jobs?|projects?|process(?:es)?|drafts?|spreadsheets?|invoices?|presentations?|slides?|summar(?:y|ies)|notes?|research|analysis|hiring|onboarding)\b/i;
const IN_PAIR = /\b(?:vs|versus|or|compared\s+(?:to|with))\b|→|->|\//i;
const ANSWER = /^\s*(?:yes|yep|yeah|exactly|absolutely|correct|right|true|none|zero|nope|no|not\s+(?:here|at\s+all|once|one|a\s+bit)|never|nothing|that's\s+right|of\s+course)\b/i;
/** F02: a time verb + a number with no unit ("Render took 154", "Rendered in 2.5"); after "in" a 4-digit year passes; a countdown passes */
const UNITLESS_TIME = /\b(?:(?:took|takes|taking|lasted|lasts)\s+(?:only\s+|just\s+|about\s+|around\s+|over\s+|under\s+|nearly\s+|roughly\s+|almost\s+|~)?\d+(?:[.,]\d+)?|(?:render(?:ed|s|ing)?|done|finished|completed|ready|built|exported|compiled|generated|ran|runs)\s+(?:in|within)\s+(?:only\s+|just\s+|about\s+|around\s+|over\s+|under\s+|nearly\s+|roughly\s+|almost\s+|~)?(?!\d{4}\b)\d+(?:[.,]\d+)?)(?!\d|[.,]\d|\s*[a-z%×°]|\s*,\s*\d)/i;
/** typographic quotes are normal in generated copy: compare with plain apostrophes */
const plain = (t: string) => t.replace(/[‘’ʼ′]/g, "'");
/** sentences (keeping their end mark) and their clauses; A.I. is normalised first so an abbreviation never splits a sentence */
function sentences(t: string): Array<{ text: string; question: boolean; clauses: string[] }> {
  return (plain(t).replace(/\ba\.\s?i\./gi, 'AI').replace(/\bvs\./gi, 'vs').match(/[^.!?]+[.!?]*/g) ?? []).map((s) => ({
    text: s.trim(),
    question: /\?\s*$/.test(s),
    clauses: s.split(/[.!?;:,—–|]+|\s-\s/).map((x) => x.trim()).filter(Boolean),
  }));
}
function headingTimeProblem(h: string): boolean {
  // a colon between digits is a clock time (0:45), not a clause break
  return h.split(/[,;|—–]+|:(?!\d)|\s-\s/).some((c) => {
    const t = c.replace(new RegExp(DECADE.source, 'gi'), ' ');
    return TIME_IN_TEXT.test(t) && !LENGTH_ADJ.test(t) && !TIME_CONTEXT.test(t);
  });
}
/** about this video, this channel or us: never a general, third-party, people or task statement, never a comparison label */
const selfRef = (x: string) => ABOUT_THIS_VIDEO.test(x) || NOT_THIRD_PARTY.test(x);
/** true when the clause claims something is AI-free without scoping it to the frames alone */
function noAiProblem(clause: string, o: { sentence: string; question: boolean; answered: boolean; comparison: boolean }): boolean {
  if (!NO_AI.test(clause)) return false;
  if (o.comparison) return false;
  // F02: only a real, open question is exempt: not about this video, not rhetorical, not answered by the next sentence
  if (o.question && !o.answered && !RHETORICAL.test(clause) && !selfRef(o.sentence)) return false;
  if (!selfRef(o.sentence)) {
    // general statements about AI tools, named products, people at work or tasks (the channel's subject matter)
    if (GENERAL_AI.test(clause) || THIRD_PARTY.test(clause) || PEOPLE.test(o.sentence) || TASK.test(o.sentence)) return false;
  }
  // F03: a short string holding its own pair ("With AI vs without AI"), never about this video or us
  if (WITH_AI.test(clause) && IN_PAIR.test(clause) && clause.split(/\s+/).length <= 8 && !selfRef(clause.replace(WITH_AI, ''))) return false;
  // the frames-only scope is judged on the whole sentence: "No AI drew the frames, wrote the words" is not frames-only
  return !(NO_AI_SCOPE.test(clause) && !NOT_FRAMES.test(o.sentence));
}
/** one viewer-facing string of a shot with its component path (headings, words, items, rows, labels ...), never ids or types */
function shotTexts(v: unknown, key = '', at = ''): Array<{ at: string; text: string }> {
  if (typeof v === 'string') return /^(?:type|tr|id|factIds?|assetId|asset|hero|layout|kind|src|lang|language)$/.test(key) ? [] : [{ at, text: v }];
  if (Array.isArray(v)) return v.flatMap((x, i) => shotTexts(x, key, `${at}.${i}`));
  if (v && typeof v === 'object') return Object.entries(v as Record<string, unknown>).flatMap(([k, x]) => shotTexts(x, k, at ? `${at}.${k}` : k));
  return [];
}
/** F03: component PATHS exempt as comparisons: a short no-AI label whose pair in the same typed component of the same shot is the "with AI" side */
function pairedLabels(sh: Record<string, unknown>): Set<string> {
  const groups: Array<Array<{ at: string; text: string }>> = [];
  const m = sh['matrix'] as { cols?: unknown } | undefined;
  if (Array.isArray(m?.cols)) groups.push(m.cols.map((x, i) => ({ at: `matrix.cols.${i}`, text: String(x) })));
  const rows = sh['rows'];
  if (Array.isArray(rows)) groups.push(rows.map((r, i) => ({ at: `rows.${i}.label`, text: String((r as { label?: unknown }).label ?? '') })));
  const ch = sh['chart'] as { points?: unknown } | undefined;
  if (Array.isArray(ch?.points)) groups.push(ch.points.map((x, i) => ({ at: `chart.points.${i}.label`, text: String((x as { label?: unknown }).label ?? '') })));
  const out = new Set<string>();
  for (const g of groups) {
    if (!g.some((x) => WITH_AI.test(plain(x.text)))) continue;
    for (const x of g) {
      const t = plain(x.text);
      if (!WITH_AI.test(t) && NO_AI.test(t) && !selfRef(t) && t.trim().split(/\s+/).length <= 5) out.add(x.at);
    }
  }
  return out;
}
const NO_AI_MSG = (where: string, c: string) => `${where}: "${c}" says no AI without scope; the script and voice are AI-assisted, so scope it to the frames (e.g. "No AI model draws the frames")`;
export function wordingProblems(b: CreativeBundle): string[] {
  const out: string[] = [];
  const check = (where: string, texts: Array<string | { at: string; text: string } | null | undefined>, paired: ReadonlySet<string> = new Set()) => {
    for (const x of texts) {
      const t = typeof x === 'string' ? x : (x?.text ?? '');
      const at = typeof x === 'object' && x ? x.at : null;
      const u = UNITLESS_TIME.exec(plain(t));
      if (u) out.push(`${where}: "${u[0].trim()}" gives a time without a unit; say what unit (e.g. "Render took 154 s")`);
      const ss = sentences(t);
      for (const [i, s] of ss.entries()) {
        const next = ss[i + 1];
        // a question followed by a short reply ("No AI? Not here.") or a known answer is a statement, not a question
        const answered = !!next && (ANSWER.test(next.text) || next.text.split(/\s+/).length <= 4);
        // "Does this video use AI? No." : a question about this video answered by a reply is a claim
        if (s.question && answered && AI_WORD.test(s.text) && selfRef(s.text) && !NO_AI.test(s.text)) out.push(NO_AI_MSG(where, `${s.text} ${next!.text}`));
        for (const c of s.clauses) {
          // a comparison label is exempt only when its own component path is bound to a "with AI" pair (F03)
          if (noAiProblem(c, { sentence: s.text, question: s.question, answered, comparison: at !== null && paired.has(at) })) out.push(NO_AI_MSG(where, c));
        }
      }
    }
  };
  check('title', [b.title]);
  check('hook', [b.hook.text]);
  check('cta', [b.cta]);
  check('disclosures', b.disclosures);
  for (const l of b.voice.lines) check(l.beatId, [l.text, l.say]);
  for (const beat of b.beats) {
    for (const [k, sh] of (beat.shots ?? []).entries()) {
      const h = String(sh.heading ?? '');
      if (headingTimeProblem(h)) out.push(`${beat.id} shot ${k}: heading "${h}" has a bare time; say what it measures (e.g. "Frame at 0.5 s", "Render took 226.8 s")`);
    }
    check(beat.id, [beat.narration, beat.caption]);
    for (const sh of beat.shots ?? []) check(beat.id, shotTexts(sh), pairedLabels(sh as unknown as Record<string, unknown>));
  }
  return [...new Set(out)];
}

export function creativeGate(i: { bundle: CreativeBundle; lineage: CompiledScene['lineage']; timing: 'PLANNED' | 'MEASURED'; measuredVoiceSec?: Record<string, number>; demoReceiptCleared?: boolean; expectBrand?: boolean }): CreativeGateReport {
  const G = CREATIVE_GATE_LIMITS;
  const { bundle: b, lineage } = i;
  const q = creativePacingQa({ bundle: b, lineage, ...(i.measuredVoiceSec ? { measuredVoiceSec: i.measuredVoiceSec } : {}), ...(i.demoReceiptCleared !== undefined ? { demoReceiptCleared: i.demoReceiptCleared } : {}), ...(i.expectBrand ? { expectBrand: true } : {}), pixelChanges: null });
  const by = new Map(q.checks.map((c) => [c.id, c]));
  const shots = shotsOf(b, lineage);
  const total = lineage.totalSec || 1;
  const hard: CreativeCheck[] = [];
  const H = (id: string, ok: boolean | null, value: number | string | null, limit: string, detail = '') => hard.push({ id, status: ok === null ? 'NOT_MEASURED' : ok ? 'PASS' : 'FAIL', value, limit, detail });
  const fromQa = (id: string, detail = '') => { const c = by.get(id); if (c) hard.push({ ...c, status: c.status === 'WARN' ? 'FAIL' : c.status, detail: [c.detail, detail].filter(Boolean).join('; ') }); };
  // A7 Professional Mode: the frames are a native composition, so the shot-plan rules (cards, type runs, words per shot,
  // hero timing) do not describe them. Its own checks (safety, numbers, proof, SFX) are hard; wording and captions stay.
  if (lineage.native) {
    for (const c of lineage.native.checks) H(c.id, c.status === 'PASS', c.value, c.limit, c.detail);
    const wpn = wordingProblems(b);
    H('honest_wording', wpn.length === 0, wpn.length, 'no heading with a bare time; every "no AI" says it covers the frames', wpn.join('; '));
    if (i.timing === 'MEASURED') { fromQa('caption_cps'); fromQa('caption_min_display'); }
    else H('caption_readability', null, null, 'checked on the measured scene', 'timing not measured yet');
    const ids = new Set(hard.map((c) => c.id));
    const notes = q.checks.filter((c) => !ids.has(c.id) && c.id.startsWith('caption_') && i.timing === 'MEASURED').map((c) => ({ ...c, status: c.status === 'FAIL' ? ('WARN' as const) : c.status }));
    const bad = hard.some((c) => c.status === 'FAIL');
    return {
      version: CREATIVE_GATE_VERSION, kind: 'PRE_RENDER_CREATIVE_GATE', timing: i.timing, verdict: bad ? 'FAIL' : notes.some((c) => c.status === 'WARN') ? 'PASS_WITH_NOTES' : 'PASS', limits: G, hard, guidelines: notes,
      note: 'Automated pre-render gate (Professional Mode: native composition). A PASS is not creative approval: the independent review and the owner playback decide.',
    };
  }
  // 1. an agent video is built from shots: one text card per beat is the V1 slideshow the owner rejected
  const v2 = !!lineage.shots?.length;
  H('shots_present', v2, v2 ? lineage.shots!.length : 0, 'the scene is compiled from shots (no one-card-per-beat slideshow)');
  // 2. banned look: mostly text cards (VIDEO_01), three of one shot type in a row
  const cardShare = shots.filter((s) => s.textOnly).reduce((n, s) => n + Math.max(0, s.e - s.s), 0) / total;
  H('card_share', cardShare <= G.maxCardShare, r2(cardShare), `<= ${G.maxCardShare} of the runtime in text-only cards`);
  fromQa('max_same_type_run', 'three of one shot type in a row reads as a slide deck');
  // 3. the hook shows something at frame 0 (not an end card), and the hook ends within 3 s
  fromQa('hook_visible_at_0');
  // 4. proof: a video that claims a demonstration shows a real recorded proof backed by a CLEARED DEMO_CAPTURE
  if (b.claimsDemonstration) fromQa('proof_coverage', 'claimsDemonstration');
  // 5. readability ceiling (the guideline is lower, with role exceptions)
  const maxWords = Math.max(0, ...shots.map((s) => s.words));
  H('words_on_screen_ceiling', maxWords <= G.maxWordsOnScreenHard, maxWords, `<= ${G.maxWordsOnScreenHard} words in any shot (captions excluded)`);
  // 6. the channel look
  if (i.expectBrand) fromQa('brand_canvas');
  // 8. honest wording (owner standards 5 and 6): no bare time in a heading, no unscoped "no AI"
  const wp = wordingProblems(b);
  H('honest_wording', wp.length === 0, wp.length, 'no heading with a bare time; every "no AI" says it covers the frames', wp.join('; '));
  // A7 re-review: a code_swarm shot PLANNED shorter than its word needs (not only a trimmed one) never shows the word
  const ls = shotsOf(b, lineage);
  const swarmShort = b.beats.flatMap((beat) => (beat.shots ?? []).map((sh, k) => ({ beat, sh, k })))
    .filter((x) => x.sh.type === 'hero' && x.sh.hero?.id === 'code_swarm')
    .map((x) => { const l = ls.filter((y) => y.beatId === x.beat.id)[x.k]; return l ? { id: `${x.beat.id} shot ${x.k}`, d: Math.round((l.e - l.s) * 100) / 100 } : null; })
    .filter((x): x is { id: string; d: number } => !!x && x.d < SWARM_MIN_SEC - 1e-6);
  H('swarm_word_time', swarmShort.length === 0, swarmShort[0]?.d ?? 0, `>= ${SWARM_MIN_SEC} s for a code_swarm hero (its word is formed only then)`, swarmShort.map((x) => `${x.id}: ${x.d} s`).join('; '));
  // 7. captions are readable (timing-dependent: measured scene only)
  if (i.timing === 'MEASURED') { fromQa('caption_cps'); fromQa('caption_min_display'); }
  else H('caption_readability', null, null, 'checked on the measured scene', 'timing not measured yet');

  const hardIds = new Set(hard.map((c) => c.id));
  const guidelines: CreativeCheck[] = [];
  for (const c of q.checks) {
    if (hardIds.has(c.id) || c.id === 'pixel_scene_gap' || c.id === 'brand_canvas' || (i.timing === 'PLANNED' && c.id.startsWith('caption_'))) continue;
    if (c.id === 'proof_coverage' && !b.claimsDemonstration) { guidelines.push({ ...c, status: c.status === 'FAIL' ? 'WARN' : c.status, detail: [c.detail, 'proof makes the claim believable; required only when a demonstration is claimed'].filter(Boolean).join('; ') }); continue; }
    if (c.id === 'max_words_on_screen') {
      const plain = shots.filter((s) => !WORDY_ROLES.has(s.type));
      const w = Math.max(0, ...plain.map((s) => s.words));
      guidelines.push({ ...c, status: w <= CREATIVE_LIMITS_V1.maxWordsPerShot ? 'PASS' : 'WARN', value: w, detail: 'role exception: checklist and endcard shots excluded' });
      continue;
    }
    guidelines.push({ ...c, status: c.status === 'FAIL' ? 'WARN' : c.status });
  }
  const failed = hard.some((c) => c.status === 'FAIL');
  return {
    version: CREATIVE_GATE_VERSION, kind: 'PRE_RENDER_CREATIVE_GATE', timing: i.timing, verdict: failed ? 'FAIL' : guidelines.some((c) => c.status === 'WARN') ? 'PASS_WITH_NOTES' : 'PASS', limits: G, hard, guidelines,
    note: 'Automated pre-render gate. A PASS is not creative approval: the independent review and the owner playback decide.',
  };
}
/** ffmpeg showinfo log -> scene cut times (s), merged within 0.5 s (shared by measureSceneChanges and engine reviews). */
export function parseSceneChanges(log: string): number[] {
  const ts = [...log.matchAll(/pts_time:([0-9.]+)/g)].map((m) => Number(m[1]));
  const merged: number[] = [];
  for (const t of ts) if (!merged.length || t - merged[merged.length - 1]! > 0.5) merged.push(Math.round(t * 100) / 100);
  return merged;
}
/** ffmpeg `signalstats,metadata=mode=print` log -> per-frame luma stats, in output order. */
export function parseFrameStats(log: string): Array<{ t: number; ymin: number | null; ymax: number | null; yavg: number | null }> {
  const out: Array<{ t: number; ymin: number | null; ymax: number | null; yavg: number | null }> = [];
  for (const line of log.split(/\r?\n/)) {
    const f = /\bframe:\s*\d+\s+pts:\s*-?\d+\s+pts_time:([0-9.]+)/.exec(line);
    if (f) { out.push({ t: Number(f[1]), ymin: null, ymax: null, yavg: null }); continue; }
    const m = /lavfi\.signalstats\.(YMIN|YMAX|YAVG)=([0-9.]+)/.exec(line);
    const cur = out[out.length - 1];
    if (m && cur) cur[m[1]!.toLowerCase() as 'ymin' | 'ymax' | 'yavg'] = Number(m[2]);
  }
  return out;
}

/**
 * A7 P0-5: contact sheet times: EVERY shot (its midpoint) plus the risk moments (frame 0.1 = the hook, each cut + 0.2 s,
 * the last frame). No fixed 12 frames; capped at 60 so a sheet stays reviewable.
 */
export function contactSheetTimes(lineage: CompiledScene['lineage'], bundle: CreativeBundle): Array<{ t: number; why: string }> {
  const total = lineage.totalSec;
  const shots = shotsOf(bundle, lineage);
  const pts: Array<{ t: number; why: string }> = [{ t: 0.1, why: 'hook frame' }];
  shots.forEach((s, k) => {
    pts.push({ t: r2((s.s + s.e) / 2), why: `shot ${k + 1} ${s.type} (mid)` });
    if (k > 0) pts.push({ t: r2(s.s + 0.2), why: `cut into shot ${k + 1}` });
  });
  pts.push({ t: r2(Math.max(0, total - 0.1)), why: 'last frame' });
  const sorted = pts.filter((p) => p.t >= 0 && p.t <= total).sort((a, b) => a.t - b.t);
  const out: typeof sorted = [];
  for (const p of sorted) if (!out.length || p.t - out[out.length - 1]!.t >= 0.2) out.push(p); else if (/\(mid\)/.test(p.why)) out[out.length - 1] = p;
  return out.slice(0, 60);
}

export const POST_RENDER_QA_VERSION = 'wr.post-render-creative-qa/1' as const;
export const POST_RENDER_LIMITS = { minLumaRange: 12, cutWindowSec: [-0.4, 0.8] as [number, number], minVisibleCutShare: 0.6 } as const;
export interface ReviewEvidence {
  sceneChanges: number[] | null;
  frames: Array<{ t: number; ymin: number | null; ymax: number | null; yavg: number | null }>;
  contactSheet: { file: string; sha256: string; times: Array<{ t: number; why: string }> } | null;
  /** A7 CR-08: coarse gray frames of the master (LAYOUT_GRID), row-major, one Uint8Array per frame */
  layout?: { fps: number; w: number; h: number; frames: Uint8Array[] } | null;
  error: string | null;
}

/**
 * A7 CR-08 visual diversity, measured on the rendered master. TECH_QA PASS says nothing about whether every beat looks
 * the same; these guidelines catch the A7 failure modes (the same label + object + caption layout beat after beat, one
 * subject scale, an empty lower frame) from a coarse layout signature. They can only WARN: a varied video still needs
 * the reviewer's judgement (purpose, real assets, progression) and the owner's playback.
 */
export const LAYOUT_GRID = { fps: 2, w: 18, h: 32 } as const;
export const DIVERSITY_LIMITS = { inkDelta: 22, sameLayoutIoU: 0.72, maxSameLayoutRun: 2, minDistinctLayouts: 4, lowerFromRow: 16, maxLowerEmptyShare: 0.5, lowerEmptyInk: 0.12 } as const;
/** The cells of a frame that differ from its median (what the eye reads as content, not the background). */
export function inkMask(g: Uint8Array): Uint8Array {
  const sorted = [...g].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)]!;
  return Uint8Array.from(g, (v) => (Math.abs(v - med) > DIVERSITY_LIMITS.inkDelta ? 1 : 0));
}
const iou = (a: Uint8Array, b: Uint8Array) => {
  let i = 0, u = 0;
  for (let k = 0; k < a.length; k++) { if (a[k] || b[k]) u++; if (a[k] && b[k]) i++; }
  return u ? i / u : 1;
};
export function visualDiversity(layout: NonNullable<ReviewEvidence['layout']>, beats: ReadonlyArray<{ id: string; s: number; e: number }>): CreativeCheck[] {
  const D = DIVERSITY_LIMITS;
  const at = (t: number) => layout.frames[Math.min(layout.frames.length - 1, Math.max(0, Math.round(t * layout.fps)))];
  const reps = beats.map((b) => ({ id: b.id, m: at((b.s + b.e) / 2) })).filter((x): x is { id: string; m: Uint8Array } => !!x.m).map((x) => ({ id: x.id, m: inkMask(x.m) }));
  const out: CreativeCheck[] = [];
  if (reps.length < 2) return [{ id: 'visual_diversity', status: 'NOT_MEASURED', value: null, limit: 'two or more beats with frames', detail: 'too few frames' }];
  // the same composition beat after beat
  let run = 1, worst = 1, worstAt = reps[0]!.id;
  for (let k = 1; k < reps.length; k++) {
    run = iou(reps[k]!.m, reps[k - 1]!.m) >= D.sameLayoutIoU ? run + 1 : 1;
    if (run > worst) { worst = run; worstAt = reps[k - run + 1]!.id; }
  }
  out.push({ id: 'layout_repeat_run', status: worst > D.maxSameLayoutRun ? 'WARN' : 'PASS', value: worst, limit: `<= ${D.maxSameLayoutRun} beats in a row with the same layout (IoU >= ${D.sameLayoutIoU})`, detail: worst > D.maxSameLayoutRun ? `${worst} beats from ${worstAt} share one layout` : '' });
  // how many different compositions the video has (greedy clusters)
  const clusters: Uint8Array[] = [];
  for (const r of reps) if (!clusters.some((c) => iou(c, r.m) >= D.sameLayoutIoU)) clusters.push(r.m);
  const want = Math.min(D.minDistinctLayouts, reps.length);
  out.push({ id: 'distinct_layouts', status: clusters.length < want ? 'WARN' : 'PASS', value: clusters.length, limit: `>= ${want} distinct layouts across ${reps.length} beats`, detail: '' });
  // the lower frame left empty (content crammed into the upper half); a caption band alone (about 10 % of the lower
  // half) does not count as using it
  const lowerEmpty = layout.frames.filter((g) => {
    const m = inkMask(g);
    let ink = 0;
    for (let y = D.lowerFromRow; y < layout.h; y++) for (let x = 0; x < layout.w; x++) ink += m[y * layout.w + x]!;
    return ink / ((layout.h - D.lowerFromRow) * layout.w) < D.lowerEmptyInk;
  }).length / Math.max(1, layout.frames.length);
  out.push({ id: 'lower_frame_used', status: lowerEmpty > D.maxLowerEmptyShare ? 'WARN' : 'PASS', value: r2(lowerEmpty), limit: `<= ${D.maxLowerEmptyShare} of frames with an empty lower half`, detail: '' });
  // subject scale: share of the frame the content covers, in three classes
  const cls = new Set(reps.map((r) => { const s = r.m.reduce((a, v) => a + v, 0) / r.m.length; return s < 0.2 ? 'small' : s < 0.5 ? 'medium' : 'large'; }));
  out.push({ id: 'scale_variety', status: cls.size < 2 ? 'WARN' : 'PASS', value: cls.size, limit: '>= 2 subject scales (small / medium / large share of the frame)', detail: [...cls].join(', ') });
  return out;
}
export interface PostRenderCreativeReport {
  version: typeof POST_RENDER_QA_VERSION;
  kind: 'POST_RENDER_CREATIVE_QA';
  /** FAIL is final. Anything else still needs the owner's playback: this report never passes a video. */
  verdict: 'FAIL' | 'AUTO_CHECKS_PASSED_HUMAN_PLAYBACK_REQUIRED' | 'NOT_MEASURED_HUMAN_PLAYBACK_REQUIRED';
  limits: typeof POST_RENDER_LIMITS;
  hard: CreativeCheck[];
  guidelines: CreativeCheck[];
  contactSheet: ReviewEvidence['contactSheet'];
  reviewerChecklist: string[];
  note: string;
}
/**
 * A7 P0-5: automated creative QA of the RENDERED master (CONTENT_QA). Hard: the pre-render gate's rules on the rendered
 * lineage, and no blank shot (a shot midpoint whose luma range is flat). Guidelines: pixel scene gaps and whether the
 * planned cuts are visible. Pixel motion alone is never quality evidence; the contact sheet and playback are.
 */
export function postRenderCreativeQa(i: { bundle: CreativeBundle; lineage: CompiledScene['lineage']; measuredVoiceSec?: Record<string, number>; demoReceiptCleared?: boolean; expectBrand?: boolean; review: ReviewEvidence | null }): PostRenderCreativeReport {
  const P = POST_RENDER_LIMITS;
  const base = { version: POST_RENDER_QA_VERSION, kind: 'POST_RENDER_CREATIVE_QA' as const, limits: P, reviewerChecklist: [...REVIEWER_CHECKLIST], note: 'Automated checks can only FAIL a video. Passing them never replaces the independent review and the owner playback.' };
  const gate = creativeGate({ bundle: i.bundle, lineage: i.lineage, timing: i.measuredVoiceSec ? 'MEASURED' : 'PLANNED', ...(i.measuredVoiceSec ? { measuredVoiceSec: i.measuredVoiceSec } : {}), ...(i.demoReceiptCleared !== undefined ? { demoReceiptCleared: i.demoReceiptCleared } : {}), ...(i.expectBrand ? { expectBrand: true } : {}) });
  const hard = [...gate.hard];
  const guidelines = [...gate.guidelines];
  const r = i.review;
  if (!r || r.error) {
    hard.push({ id: 'rendered_frames', status: 'NOT_MEASURED', value: null, limit: 'contact sheet and frame stats of the master', detail: r?.error ?? 'the engine cannot review a master' });
  } else {
    const shots = shotsOf(i.bundle, i.lineage);
    const mids = shots.map((s, k) => ({ k, t: r2((s.s + s.e) / 2), type: s.type }));
    const near = (t: number) => r.frames.reduce<(typeof r.frames)[number] | null>((best, f) => (Math.abs(f.t - t) <= 0.12 && (!best || Math.abs(f.t - t) < Math.abs(best.t - t)) ? f : best), null);
    const blank = mids.filter((m) => { const f = near(m.t); return !!f && f.ymin !== null && f.ymax !== null && f.ymax - f.ymin < P.minLumaRange; });
    const unmeasured = mids.filter((m) => !near(m.t));
    hard.push({ id: 'no_blank_shot', status: unmeasured.length ? 'NOT_MEASURED' : blank.length ? 'FAIL' : 'PASS', value: blank.length, limit: `every shot midpoint has a luma range >= ${P.minLumaRange}`, detail: blank.map((m) => `shot ${m.k + 1} ${m.type} at ${m.t} s`).join('; ') || (unmeasured.length ? `${unmeasured.length} shot midpoints not sampled` : '') });
    if (r.sceneChanges) {
      const q = creativePacingQa({ bundle: i.bundle, lineage: i.lineage, pixelChanges: r.sceneChanges });
      const gap = q.checks.find((c) => c.id === 'pixel_scene_gap')!;
      guidelines.push({ ...gap, status: gap.status === 'FAIL' ? 'WARN' : gap.status });
      const cuts = shots.slice(1).map((s) => s.s);
      const seen = cuts.filter((t) => r.sceneChanges!.some((c) => c >= t + P.cutWindowSec[0] && c <= t + P.cutWindowSec[1]));
      const share = cuts.length ? seen.length / cuts.length : 1;
      guidelines.push({ id: 'planned_cuts_visible', status: share >= P.minVisibleCutShare ? 'PASS' : 'WARN', value: r2(share), limit: `>= ${P.minVisibleCutShare} of planned cuts show a pixel scene change`, detail: `${seen.length}/${cuts.length}; a brand canvas with similar layouts can hide cuts from the detector` });
    } else guidelines.push({ id: 'pixel_scene_gap', status: 'NOT_MEASURED', value: null, limit: `<= ${CREATIVE_LIMITS_V1.maxPixelGapSec} s`, detail: 'no scene detection' });
    // A7 CR-08: composition variety on the rendered frames (guidelines: a WARN asks the reviewer to look, never passes)
    if (r.layout?.frames.length) guidelines.push(...visualDiversity(r.layout, i.lineage.beats.map((b) => ({ id: b.id, s: b.startSec, e: b.endSec }))));
    else guidelines.push({ id: 'visual_diversity', status: 'NOT_MEASURED', value: null, limit: 'layout strip of the master', detail: 'the engine gave no layout strip' });
  }
  const failed = hard.some((c) => c.status === 'FAIL');
  const measured = !!r && !r.error;
  return { ...base, verdict: failed ? 'FAIL' : measured ? 'AUTO_CHECKS_PASSED_HUMAN_PLAYBACK_REQUIRED' : 'NOT_MEASURED_HUMAN_PLAYBACK_REQUIRED', hard, guidelines, contactSheet: r?.contactSheet ?? null };
}
/** A7 amendment A5: what the independent reviewer judges on the contact sheet and in playback (never computed). */
export const REVIEWER_CHECKLIST = [
  'title promise: the thing the title names is shown, not described',
  'hook: the hero result is on screen in the first 3 s',
  'real proof: recorded demo / real data where a claim needs it',
  'meaningful motion: motion explains something (not drift, zoom or palette changes)',
  'diversity: shots differ in content and layout, not only colour',
  'typography and readability: sizes, contrast, nothing clipped, captions inside the band',
  'caption integrity: captions match the spoken words and timing',
  'narration: one consistent voice, no overlaps, natural pace',
  'audio: music and SFX never mask the voice',
  'brand: carbon canvas, accent used for emphasis only',
  'asset rights: every asset has a source, hash and rights status',
  'storytelling: setup, proof, payoff; the ending pays off the hook',
] as const;
export const postRenderFailures = (q: PostRenderCreativeReport) => q.hard.filter((c) => c.status === 'FAIL').map((c) => `${c.id}=${c.value ?? 'n/a'}`);
export const gateFailures = (g: CreativeGateReport) => g.hard.filter((c) => c.status === 'FAIL').map((c) => `${c.id}=${c.value ?? 'n/a'} (${c.limit})`);

/** Pixel scene cuts on the MP4: sampled at 4 fps (so a 0.3 s slide or wipe counts once), times whose ffmpeg scene score exceeds the threshold, merged within 0.5 s. */
export function measureSceneChanges(ffmpeg: string, mp4: string, threshold: number = CREATIVE_LIMITS_V1.sceneThreshold): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, ['-hide_banner', '-nostats', '-i', mp4, '-vf', `fps=4,scale=270:480,select='gt(scene,${threshold})',showinfo`, '-an', '-f', 'null', '-'], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d: Buffer) => { err += d.toString('utf8'); if (err.length > 20_000_000) err = err.slice(-20_000_000); });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg scene detection failed (${code})`));
      resolve(parseSceneChanges(err));
    });
  });
}

/**
 * Shot-text rules of the V2 pilot brief (a6-pilot-prompt/2), checked deterministically on the bundle the agent returned.
 * The agent is told these rules; this is the evidence it followed them (call 1 did not: no voiceSamples). The findings
 * feed the ONE focused revision call; nothing here edits agent text.
 */
export const SHOT_BRIEF_LIMITS_V2 = { headingChars: 40, wordsPerShot: 4, wordChars: 14, itemsPerShot: 3, itemChars: 28, onScreenWords: 10, maxShotHoldSec: 3.2, voiceCompareNarrationWords: 6, verdictWords: [2, 4] as [number, number] } as const;
const nWords = (s: string) => s.split(/\s+/).filter(Boolean).length;
export function shotBriefProblems(b: CreativeBundle, L = SHOT_BRIEF_LIMITS_V2): string[] {
  const out: string[] = [];
  const all = b.beats.flatMap((x) => (x.shots ?? []).map((s, i) => ({ x, s, i })));
  if (!all.length) return ['no beat has shots'];
  if (all[0]!.s.type !== 'hook_result') out.push(`first shot is ${all[0]!.s.type}, not hook_result`);
  if (all[all.length - 1]!.s.type !== 'endcard') out.push(`last shot is ${all[all.length - 1]!.s.type}, not endcard`);
  const vc = all.filter((a) => a.s.type === 'voice_compare'), tr = all.filter((a) => a.s.type === 'terminal_replay');
  if (vc.length !== 1) out.push(`${vc.length} voice_compare shots (exactly 1 required)`);
  if (tr.length !== 1) out.push(`${tr.length} terminal_replay shots (exactly 1 required)`);
  for (const { x, s, i } of all) {
    const at = `${x.id} shot ${i + 1} (${s.type} @${s.at}s)`;
    if (s.heading.length > L.headingChars) out.push(`${at}: heading ${s.heading.length} chars > ${L.headingChars}`);
    if (s.words.length > L.wordsPerShot) out.push(`${at}: ${s.words.length} words entries > ${L.wordsPerShot}`);
    for (const w of s.words) if (w.length > L.wordChars) out.push(`${at}: word "${w}" is ${w.length} chars > ${L.wordChars}`);
    if (s.items.length > L.itemsPerShot) out.push(`${at}: ${s.items.length} items > ${L.itemsPerShot}`);
    for (const it of s.items) if (it.length > L.itemChars) out.push(`${at}: item "${it}" is ${it.length} chars > ${L.itemChars}`);
    const onScreen = nWords(s.heading) + s.words.reduce((n, w) => n + nWords(w), 0) + s.items.reduce((n, w) => n + nWords(w), 0);
    if (s.type !== 'terminal_replay' && onScreen > L.onScreenWords) out.push(`${at}: ${onScreen} on-screen words > ${L.onScreenWords}`);
    if (s.type === 'terminal_replay' && (s.heading || s.words.length || s.items.length)) out.push(`${at}: terminal_replay must leave heading, words and items empty`);
    const next = x.shots![i + 1]?.at ?? x.endSec - x.startSec;
    if (s.type !== 'voice_compare' && next - s.at > L.maxShotHoldSec + 0.005) out.push(`${at}: on screen ${Math.round((next - s.at) * 100) / 100} s > ${L.maxShotHoldSec} s`);
    if (s.type === 'voice_compare') {
      const vw = s.words.reduce((n, w) => n + nWords(w), 0);
      if (vw < L.verdictWords[0] || vw > L.verdictWords[1]) out.push(`${at}: verdict has ${vw} words (${L.verdictWords[0]}-${L.verdictWords[1]})`);
      if (nWords(x.narration) > L.voiceCompareNarrationWords) out.push(`${x.id}: voice_compare beat narration has ${nWords(x.narration)} words > ${L.voiceCompareNarrationWords}`);
      const samples = (b.voiceSamples ?? []).filter((v) => v.beatId === x.id);
      if (samples.length < 2) out.push(`${x.id}: voice_compare needs voiceSamples for both recorded voices (has ${samples.length})`);
    }
  }
  for (const x of b.beats) {
    // the TTS reads digits and identifiers literally ("af underscore heart"): the brief asks for spoken words
    const lit = x.narration.match(/[A-Za-z]+_[A-Za-z_]+|\d+/g);
    if (lit) out.push(`${x.id}: narration has text the voice will read literally (${[...new Set(lit)].join(', ')}); write it as spoken words`);
  }
  return out;
}

/** The reviewer rubric (never computed). */
export const VISUAL_STORYTELLING_RUBRIC = [
  { id: 'hook_promise', question: 'Does the first second show the result or promise, not a title card?' },
  { id: 'benefit_early', question: 'Is the viewer benefit clear by 5 s?' },
  { id: 'show_not_tell', question: 'Is the main claim shown (real demo, real audio) rather than only stated in text?' },
  { id: 'subject_variety', question: 'Does each shot bring a new subject, not the same card with new words?' },
  { id: 'not_slides', question: 'Would a viewer call this a video rather than a slideshow?' },
  { id: 'readability', question: 'Is every on-screen text readable in the time it is shown, captions included?' },
  { id: 'audio_story', question: 'Do the voice, music and effects support the story (samples audible, no clutter)?' },
  { id: 'payoff_cta', question: 'Does the ending pay off the hook and give one clear next step?' },
  { id: 'composition_variety', question: 'Do scale, framing and composition change with the story (not one template), with purposeful motion and real assets?' },
] as const;
export function visualStorytellingTemplate() {
  return { kind: 'VISUAL_STORYTELLING_QA' as const, status: 'REVIEWER_ASSESSMENT_REQUIRED' as const, reviewer: null as string | null, basis: 'contact sheet + full playback', items: VISUAL_STORYTELLING_RUBRIC.map((r) => ({ ...r, rating: null as null | 1 | 2 | 3 | 4 | 5, note: '' })) };
}
