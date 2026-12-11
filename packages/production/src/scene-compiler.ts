/**
 * A6 S6: DETERMINISTIC scene compiler. A native-agent creative bundle (each beat may carry a structured `layout` from the
 * fixed BEAT_TEMPLATES vocabulary) is turned into the two authored LumReels files (`index.html`, `audio.json`) plus a
 * lineage record. The compiler never interprets free text (`visual`, `motion`): it only places the agent's text into
 * fixed templates. No model call, no network, no clock, no randomness outside VideoScene.rng(seed).
 *
 * Text safety: every agent string reaches the page as a \uXXXX-escaped JSON literal (so no agent text can match a
 * LumReels restricted-lint pattern or close a tag) and is inserted with textContent only, never innerHTML.
 */
import { bundleTotalSec, canonicalJson, sha256Hex, type CreativeBundle } from '@wr/contracts';
import { compileShotScene, type SceneCapture, type SceneInputs, type SceneStyle, type ShotLineage } from './scene-shots.ts';

export const SCENE_COMPILER_VERSION = 'wr.scene-compiler/1' as const;
/** LumReels engine/audio/music.mjs MUSIC_STYLES at 355da733 (re-checked by the engine's own audio validation). */
export const LUMREELS_MUSIC_STYLES = ['chill', 'upbeat', 'tense', 'playful', 'epic', 'retro-8bit', 'piano', 'news'] as const;
/** Subset of LumReels SFX_NAMES the compiler may emit (engine/audio/sfx.mjs at 355da733). */
const SFX_OK = new Set(['whoosh', 'swoosh', 'swipe', 'pop', 'bubble', 'click', 'tick', 'typing', 'ding', 'chime', 'success', 'riser', 'impact', 'thud', 'stamp', 'sparkle', 'beep']);

/** Voice line offset into its beat, and the speech-rate model used for caption timing and the fit check. */
export const VOICE_OFFSET_SEC = 0.15;
export const WORDS_PER_SEC = 2.6;
const CAPTION_MAX_CHARS = 38;
/** CR-05: a chunk may run to this length only to keep a meaning-critical phrase together. */
const CAPTION_HARD_CHARS = 52;
/** Words a caption chunk should not end on (it reads as a dangling fragment). */
const WEAK_END = /^(a|an|the|to|of|and|or|but|not|no|by|with|for|in|on|at|from|is|are|was|were|your|my|our|this|that|its)$/i;
/** A7 RCA F5: a caption stays at most this long after its speech ends (VIDEO_01 / fixtures kept captions for seconds of silence). */
export const CAPTION_TAIL_SEC = 0.3;
/** A7 RCA F5: a one-word chunk ("code.", "time.") is merged into a neighbour up to this length (two caption lines). */
const CAPTION_MERGE_CHARS = 48;
/** A7 P0-2: per beat, the DISPLAY text (captions) and the SPOKEN text (`say`, else the display text) of its voice lines. */
export function narrationByBeat(b: CreativeBundle): { display: Map<string, string>; spoken: Map<string, string> } {
  const display = new Map<string, string>();
  const spoken = new Map<string, string>();
  for (const l of b.voice.lines) {
    display.set(l.beatId, [display.get(l.beatId), l.text].filter(Boolean).join(' '));
    spoken.set(l.beatId, [spoken.get(l.beatId), l.say || l.text].filter(Boolean).join(' '));
  }
  return { display, spoken };
}
/** audio.json voice line: `say` only when it differs from the display text (LumReels speaks `say || text`). */
export const voiceLineOut = (t: number, text: string, say: string | undefined) => (say && say !== text ? { t, text, say } : { t, text });

export interface SceneFitIssue { beatId: string; estSec: number; availSec: number }
export interface CompiledScene {
  /** index.html, audio.json and (shot scenes with real voice samples) base64 `assets/*.wav`. */
  files: Array<{ path: string; content: string; encoding?: 'base64' }>;
  lineage: {
    schema: 'wr.scene-lineage/1';
    compiler: typeof SCENE_COMPILER_VERSION | 'wr.scene-compiler/2';
    bundleSha256: string;
    totalSec: number;
    beats: Array<{ id: string; startSec: number; endSec: number; template: string; illustration: boolean }>;
    voiceLines: Array<{ beatId: string; t: number }>;
    /** Estimated narration that may not fit its beat (TTS length is only known at render; QA re-checks real overlap). */
    fitIssues: SceneFitIssue[];
    /** A7: set when the bundle's free-text speaker was normalised to the one Kokoro voice id it names (text unchanged). */
    voiceSpeaker?: { given: string; used: string };
    /**
     * Beat timing source. PLANNED = the bundle's own times. MEASURED_TTS = beats lengthened (never shortened) so each voice
     * line, at its measured TTS length, ends before the next beat; the bundle text is unchanged.
     */
    timing: {
      source: 'PLANNED' | 'MEASURED_TTS';
      retimed: Array<{ beatId: string; plannedSec: number; sec: number; voiceSec: number }>;
      /** B5: a shot boundary moved later so a code_swarm hero reaches its word time (the next shot keeps its minimum). */
      shotRetimed?: Array<{ beatId: string; shot: number; fromSec: number; toSec: number }>;
    };
    filesSha256: Record<string, string>;
    /** A6 V2 shot scenes only: one entry per shot (creative QA input), caption windows, real voice inserts, capture. */
    shots?: ShotLineage[];
    captions?: Array<{ s: number; e: number; text: string }>;
    voiceInserts?: Array<{ t: number; voice: string; durSec: number; src: string }>;
    capture?: { captureSha256: string; outputs: Array<{ voice: string; sha256: string; durationSec: number }> } | null;
    /** A7: the hero compositions file inlined into the page (present only when a hero shot is used). */
    heroSource?: { file: string; sha256: string };
    /** A7 P0-3: the profile look applied (brand canvas, caption band actually used, stage scale). Absent = A6 defaults. */
    style?: { brand: boolean; captionBand: { top: number; bottom: number } | null; stageH: number; fit: 'PER_SHOT' | 'NONE' };
    /** A7 Professional Mode: the frames come from a native composition (the compiler only timed the voice and captions). */
    native?: NativeSceneLineage;
  };
}
export interface NativeSceneLineage {
  version: string; source: string; compositionSha256: string; dataSha256: string; overlaySha256: string;
  layout: Readonly<Record<string, number | Readonly<Record<string, number>>>>;
  /** CR-01: the page's per-beat placement of WR's overlay */
  presentation?: unknown;
  sfx: Array<{ t: number; name: string; beatId: string }>;
  media: Array<{ artefactId: string; file: string }>;
  checks: Array<{ id: string; status: 'PASS' | 'FAIL'; value: number | string; limit: string; detail: string }>;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
/** Spoken-word estimate: TTS reads digits out ("82M" -> "eighty-two million", "3.10" -> "three point one zero"). */
const spokenWords = (s: string) => words(s).reduce((n, w) => n + (/\d/.test(w) ? Math.max(2, (w.match(/\d/g) ?? []).length + (/[.,]\d/.test(w) ? 1 : 0)) : 1), 0);
export const estSpeechSec = (s: string) => r3(spokenWords(s) / WORDS_PER_SEC);
/** Silence kept after a voice line before the next beat starts (measured timing only). */
export const VOICE_TAIL_SEC = 0.35;

/**
 * A7 CR-05 semantic captions: a chunk boundary must never change what a factual sentence means while it is on screen.
 * Three bindings (a break between word i and i+1 is refused when one holds):
 *   - a number stays with the word after it ("180 | seconds", "5 | passed");
 *   - an absolute or limiting word ("never", "every", "only", "at most", "no", ...) stays with the next words up to the
 *     end of its phrase (3 words, or the first punctuation): "never retried | for that input" would read as "never retried";
 *   - a claim that ends in an absolute word stays with a qualifier that follows ("for", "per", "unless", "when", ...).
 */
const ABSOLUTE = /^(never|always|every|each|all|any|no|none|nothing|nobody|only|zero|cannot|can't|won't|guaranteed|most|least|max|maximum|minimum|unlimited)$/i;
const QUALIFIER = /^(for|per|on|in|at|by|when|unless|if|except|within|with|without|under|over|after|before|until|while|during|only|that|which|who|whose|to|from|once|than)$/i;
const clean = (w: string) => w.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '');
const endsClause = (w: string) => /[,;:.!?)\]"]$/.test(w);
/** Why a break between ws[i-1] and ws[i] would change the meaning (null: the break is fine). */
export function captionBreakProblem(ws: readonly string[], i: number): string | null {
  if (i <= 0 || i >= ws.length) return null;
  const a = ws[i - 1]!;
  if (endsClause(a)) return null;
  if (/\d/.test(a) && !/^[\d.,]+[%x]?$/.test(clean(ws[i]!)) ) return `number "${clean(a)}" split from "${clean(ws[i]!)}"`;
  for (let k = Math.max(0, i - 3); k < i; k++) {
    if (!ABSOLUTE.test(clean(ws[k]!))) continue;
    // the phrase of the absolute word runs to the first punctuation, at most 3 words after it
    let closed = false;
    for (let j = k; j < i; j++) if (endsClause(ws[j]!)) closed = true;
    if (!closed) return `"${ws.slice(k, i).map(clean).join(' ')}" split from "${clean(ws[i]!)}"`;
  }
  if (QUALIFIER.test(clean(ws[i]!)) && ws.slice(Math.max(0, i - 4), i).some((w) => ABSOLUTE.test(clean(w)))) return `claim split from its qualifier "${clean(ws[i]!)}"`;
  return null;
}
/** Every caption boundary inside one narration line that changes its meaning (the CR-05 gate; [] = fine). */
export function captionSemanticProblems(chunks: ReadonlyArray<{ text: string }>): string[] {
  const out: string[] = [];
  let ws: string[] = [];
  const bounds: number[] = [];
  for (const c of chunks) {
    const w = words(c.text);
    if (ws.length) bounds.push(ws.length);
    ws = ws.concat(w);
  }
  for (const b of bounds) {
    const p = captionBreakProblem(ws, b);
    if (p) out.push(`"${ws.slice(Math.max(0, b - 4), b).join(' ')} | ${ws.slice(b, b + 4).join(' ')}": ${p}`);
  }
  return out;
}

/**
 * The CR-05 gate over a whole video: captions are grouped by the beat they start in, and each beat's narration line is
 * checked on its own. The end of one line and the start of the next are separate sentences ("... in 2 | Then ...").
 */
export function captionSemanticProblemsByLine(captions: ReadonlyArray<{ s: number; text: string }>, beats: ReadonlyArray<{ id: string; startSec: number }>): string[] {
  const groups = new Map<string, Array<{ text: string }>>();
  for (const c of captions) {
    let id = '';
    for (const b of beats) if (c.s >= b.startSec - 1e-6) id = b.id;
    const g = groups.get(id) ?? [];
    g.push({ text: c.text });
    groups.set(id, g);
  }
  return [...groups.values()].flatMap((g) => captionSemanticProblems(g));
}

/** Splits narration into caption chunks (<= CAPTION_MAX_CHARS, word boundaries) timed by the speech-rate model. */
export function captionChunks(text: string, start: number, end: number, speechSec?: number): Array<{ s: number; e: number; text: string }> {
  const w = words(text);
  const rate = speechSec && speechSec > 0 ? spokenWords(text) / speechSec : WORDS_PER_SEC;
  if (!w.length) return [];
  const chunks: string[][] = [];
  let cur: string[] = [];
  let done = 0; // words already in chunks
  for (const x of w) {
    const next = [...cur, x].join(' ');
    if (cur.length && (next.length > CAPTION_MAX_CHARS || /[.!?]$/.test(cur[cur.length - 1]!))) {
      // A7 step 6: a full chunk breaks after its last comma, or before trailing weak words ("drawn by code, not" | "by an AI")
      let cut = cur.length;
      if (!/[.!?]$/.test(cur[cur.length - 1]!)) {
        const comma = cur.findLastIndex((y, k) => k >= 1 && k < cur.length - 1 && /[,;:]$/.test(y));
        if (comma >= 1) cut = comma + 1;
        else while (cut > 2 && WEAK_END.test(cur[cut - 1]!.replace(/[^A-Za-z']/g, ''))) cut--;
      }
      // CR-05: move the break back to the start of a bound phrase, so no chunk changes the meaning; when no break of the
      // chunk is allowed, let it run a little long (up to CAPTION_HARD_CHARS) rather than split the phrase
      const want = cut;
      while (cut > 1 && captionBreakProblem(w, done + cut)) cut--;
      if (captionBreakProblem(w, done + cut)) {
        if (next.length <= CAPTION_HARD_CHARS) { cur.push(x); continue; }
        cut = want;
      }
      const rest = cur.slice(cut);
      done += cut;
      chunks.push(cur.slice(0, cut));
      if (rest.length && [...rest, x].join(' ').length > CAPTION_MAX_CHARS && !captionBreakProblem(w, done + rest.length)) { chunks.push(rest); done += rest.length; cur = [x]; } else cur = [...rest, x];
    } else cur.push(x);
  }
  if (cur.length) chunks.push(cur);
  // A7 RCA F5: no orphan one-word chunk: merge it into the previous chunk (or the next one) when the result still fits
  for (let k = 0; k < chunks.length && chunks.length > 1; k++) {
    if (chunks[k]!.length !== 1) continue;
    const prev = k > 0 ? chunks[k - 1]! : null;
    const nxt = k + 1 < chunks.length ? chunks[k + 1]! : null;
    if (prev && [...prev, ...chunks[k]!].join(' ').length <= CAPTION_MERGE_CHARS) { prev.push(...chunks[k]!); chunks.splice(k, 1); k--; }
    else if (nxt && [...chunks[k]!, ...nxt].join(' ').length <= CAPTION_MERGE_CHARS) { nxt.unshift(...chunks[k]!); chunks.splice(k, 1); k--; }
  }
  const t0 = start + VOICE_OFFSET_SEC;
  const limit = end - 0.05;
  let n = 0;
  return chunks.map((c, i) => {
    const s = Math.min(t0 + n / rate, limit - 0.2);
    n += spokenWords(c.join(' '));
    const e = i === chunks.length - 1 ? limit : Math.min(t0 + n / rate, limit);
    return { s: r3(s), e: r3(Math.max(e, s + 0.2)), text: c.join(' ') };
  });
}

/** JSON literal where every UTF-16 unit of every string VALUE is \uXXXX (keys are the compiler's own identifiers). */
export function jsLiteral(v: unknown): string {
  if (typeof v === 'string') return `"${[...v].map((c) => Array.from({ length: c.length }, (_, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join('')).join('')}"`;
  if (Array.isArray(v)) return `[${v.map(jsLiteral).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${JSON.stringify(k)}:${jsLiteral(x)}`).join(',')}}`;
  if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('non-finite number in scene data');
  return JSON.stringify(v);
}

/**
 * The bundle with ONLY its beat times replaced by the compiled (measured-TTS) timing, so QA checks the real length. Text,
 * claims, layout, voice and every other field are unchanged; `timingOnlyDiff` lists what moved.
 */
export function retimeBundle(b: CreativeBundle, lineage: CompiledScene['lineage']): { bundle: CreativeBundle; timingOnlyDiff: Array<{ beatId: string; from: [number, number]; to: [number, number] }> } {
  if (lineage.bundleSha256 !== sha256Hex(canonicalJson(b))) throw new Error('lineage is for another bundle');
  const by = new Map(lineage.beats.map((x) => [x.id, x]));
  const timingOnlyDiff: Array<{ beatId: string; from: [number, number]; to: [number, number] }> = [];
  const beats = b.beats.map((x) => {
    const t = by.get(x.id);
    if (!t) throw new Error(`lineage misses beat ${x.id}`);
    if (t.startSec !== x.startSec || t.endSec !== x.endSec) timingOnlyDiff.push({ beatId: x.id, from: [x.startSec, x.endSec], to: [t.startSec, t.endSec] });
    return { ...x, startSec: t.startSec, endSec: t.endSec };
  });
  const first = beats[0];
  const hook = first && b.hook.endSec > first.endSec ? { ...b.hook, endSec: first.endSec } : b.hook;
  return { bundle: { ...b, hook, beats }, timingOnlyDiff };
}

function musicDb(g: number) { return Math.max(-24, Math.min(-8, Math.round(-24 + 20 * g))); }

/**
 * A7: the local Kokoro voice id for a bundle speaker. A bare id is kept; free text that names exactly ONE id (e.g.
 * "Kokoro-82M am_michael (local)") maps to that id; anything else is returned unchanged, so the engine validator refuses it.
 */
export function kokoroVoiceId(speaker: string): string {
  if (/^[ab][fm]_[a-z]+$/.test(speaker)) return speaker;
  const ids = [...new Set(speaker.match(/(?<![A-Za-z0-9_])[ab][fm]_[a-z]+(?![A-Za-z0-9_])/g) ?? [])];
  return ids.length === 1 ? ids[0]! : speaker;
}
export const speakerLineage = (given: string) => (kokoroVoiceId(given) === given ? {} : { voiceSpeaker: { given, used: kokoroVoiceId(given) } });

export function compileScene(b: CreativeBundle, opts: { measuredVoiceSec?: Record<string, number>; capture?: SceneCapture; style?: SceneStyle } & SceneInputs = {}): CompiledScene {
  // A6 V2: bundles with shots compile through the shot compiler (wr.scene-compiler/2); V1 bundles are unchanged.
  if (b.beats.some((x) => x.shots) || b.voiceSamples?.length) return compileShotScene(b, opts);
  const { display: lineByBeat, spoken: sayByBeat } = narrationByBeat(b);
  const measured = opts.measuredVoiceSec ?? null;
  const retimed: CompiledScene['lineage']['timing']['retimed'] = [];
  let at = 0;
  const times = b.beats.map((x) => {
    const planned = r3(x.endSec - x.startSec);
    const v = measured?.[x.id];
    if (measured && v !== undefined && !(Number.isFinite(v) && v >= 0 && v < 60)) throw new Error(`measured voice length for ${x.id} is invalid`);
    const need = v !== undefined ? Math.ceil((VOICE_OFFSET_SEC + v + VOICE_TAIL_SEC) * 10) / 10 : 0;
    const sec = r3(Math.max(planned, need));
    if (v !== undefined && sec !== planned) retimed.push({ beatId: x.id, plannedSec: planned, sec, voiceSec: r3(v) });
    const t = measured ? { s: r3(at), e: r3(at + sec) } : { s: x.startSec, e: x.endSec };
    at += sec;
    return t;
  });
  const total = measured ? r3(at) : bundleTotalSec(b);

  const beats = b.beats.map((x, i) => {
    const lay = x.layout;
    const narr = lineByBeat.get(x.id) ?? x.narration;
    const { s, e } = times[i]!;
    return {
      id: x.id, s, e,
      tp: lay?.template ?? 'card',
      h: lay?.heading ?? '', sub: lay?.sub ?? '', items: lay?.items ?? [],
      il: lay?.illustration ?? false,
      cap: x.caption,
      cc: captionChunks(narr, s, Math.min(e, s + VOICE_OFFSET_SEC + (measured?.[x.id] ?? estSpeechSec(sayByBeat.get(x.id) ?? narr)) + CAPTION_TAIL_SEC), measured?.[x.id]),
    };
  });
  const captions = beats.flatMap((x) => x.cc);

  // ---- audio.json ----
  const sfx: Array<{ t: number; name: string; gain: number }> = [];
  for (const [i, x] of beats.entries()) {
    const own = b.beats[i]!.sfx.find((n) => SFX_OK.has(n));
    if (i > 0) sfx.push({ t: r3(x.s), name: own ?? 'whoosh', gain: -13 });
    if (x.tp === 'title' || x.tp === 'stat') sfx.push({ t: r3(x.s + 0.3), name: 'pop', gain: -14 });
    if (x.tp === 'bullets' || x.tp === 'steps') x.items.forEach((_, k) => sfx.push({ t: r3(x.s + 0.6 + k * 0.45), name: 'click', gain: -12 }));
    if (x.tp === 'terminal') sfx.push({ t: r3(x.s + 0.45), name: 'typing', gain: -16 });
    if (x.tp === 'endcard') sfx.push({ t: r3(x.s + 0.4), name: 'success', gain: -13 });
  }
  const voiceLines = beats.flatMap((x) => {
    const text = lineByBeat.get(x.id);
    return text ? [{ beatId: x.id, t: r3(x.s + VOICE_OFFSET_SEC), text, say: sayByBeat.get(x.id) }] : [];
  });
  const style = (LUMREELS_MUSIC_STYLES as readonly string[]).includes(b.music.style) ? b.music.style : 'chill';
  const seed = parseInt(sha256Hex(canonicalJson(b)).slice(0, 6), 16);
  const audio = {
    music: { style, gain: musicDb(b.music.gain), seed },
    sfx: sfx.filter((s) => s.t < total - 0.3).sort((a, c) => a.t - c.t),
    // engine pinned: without it LumReels probes every TTS module (edge_tts included), which the offline guard denies
    voice: { speaker: kokoroVoiceId(b.voice.speaker), engine: 'kokoro', lines: voiceLines.map(({ t, text, say }) => voiceLineOut(t, text, say)) },
  };

  // ---- index.html ----
  const sz = b.safeZones;
  const capY = 1920 - Math.max(sz.bottomPx, 320) - 40;
  const data = jsLiteral({ total, beats: beats.map(({ id: _id, ...rest }) => rest) });
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1080, height=1920" />
<link rel="stylesheet" href="./lib/fonts/fonts.css" />
<script src="./lib/vendor/gsap.min.js"></script>
<script src="./lib/runtime/scene.js"></script>
<!-- ${SCENE_COMPILER_VERSION}: compiled deterministically from a NATIVE_AGENT creative bundle (layout templates only).
     Agent text is data (\\u-escaped literal, inserted with textContent). Timings must match audio.json. -->
<style>
  html, body { margin:0; width:1080px; height:1920px; overflow:hidden; background:#0B0B0C; }
  #root { position:relative; width:1080px; height:1920px; overflow:hidden; background:#0B0B0C; }
  .a { position:absolute; }
  #dots { left:-60px; top:-60px; width:1200px; height:2040px; opacity:0.9; background-image:radial-gradient(circle, #34343A 2.5px, transparent 3px); background-size:48px 48px; }
  #vig { left:0; top:0; width:1080px; height:1920px; background:radial-gradient(ellipse at 50% 42%, rgba(11,11,12,0) 0%, rgba(11,11,12,0.55) 62%, rgba(11,11,12,0.95) 100%); }
  #brand { left:${Math.max(sz.sidePx, 70)}px; top:${Math.max(sz.topPx, 160)}px; font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:30px; letter-spacing:0.14em; color:#F4F2EC; }
  #brand b { color:#C6FF00; font-weight:700; }
  #illus { right:${Math.max(sz.sidePx, 70)}px; top:${Math.max(sz.topPx, 160) - 4}px; padding:5px 16px; border:2px solid #8E8C86; border-radius:20px; font-family:'Manrope',sans-serif; font-weight:700; font-size:28px; letter-spacing:0.06em; color:#C9C7C0; background:rgba(11,11,12,0.7); }
  .beat { left:0; top:0; width:1080px; height:1920px; visibility:hidden; }
  .stage { left:90px; top:${Math.max(sz.topPx, 160) + 140}px; width:900px; height:${capY - Math.max(sz.topPx, 160) - 200}px; display:flex; flex-direction:column; justify-content:center; gap:34px; transform-origin:50% 45%; }
  .h { font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:112px; line-height:1.04; color:#F4F2EC; letter-spacing:-0.01em; }
  .h .w { display:inline-block; margin-right:0.24em; transform-origin:50% 80%; }
  .h .hl { color:#C6FF00; }
  .sub { font-family:'Manrope',sans-serif; font-weight:600; font-size:54px; line-height:1.25; color:#C9C7C0; }
  .num { font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:280px; line-height:1; color:#C6FF00; letter-spacing:-0.03em; }
  .item { display:flex; align-items:center; gap:28px; font-family:'Manrope',sans-serif; font-weight:700; font-size:62px; color:#F4F2EC; }
  .dot { width:26px; height:26px; border-radius:8px; background:#C6FF00; flex:none; }
  .no { width:76px; height:76px; border-radius:38px; border:3px solid #C6FF00; color:#C6FF00; display:flex; align-items:center; justify-content:center; font-family:'JetBrains Mono',monospace; font-size:36px; flex:none; }
  .term { border-radius:28px; background:#141416; border:2px solid #2C2C31; overflow:hidden; }
  .bar { height:64px; background:#1E1E22; display:flex; align-items:center; gap:14px; padding:0 26px; font-family:'JetBrains Mono',monospace; font-size:28px; color:#8E8C86; }
  .bar i { width:18px; height:18px; border-radius:9px; background:#3A3A40; display:block; }
  .tl { padding:14px 34px; font-family:'JetBrains Mono',monospace; font-size:44px; color:#F4F2EC; white-space:pre; min-height:52px; }
  .tl .p { color:#C6FF00; }
  .wave { height:360px; display:flex; align-items:center; justify-content:center; gap:12px; }
  .wave b { width:16px; border-radius:8px; background:#C6FF00; display:block; }
  .card { border-radius:34px; background:#151517; border:2px solid #2C2C31; padding:56px 60px; }
  #capBg { left:70px; top:${capY}px; width:940px; height:170px; border-radius:30px; background:rgba(11,11,12,0.82); border:2px solid #232328; }
  #cap { left:100px; top:${capY}px; width:880px; height:170px; display:flex; align-items:center; justify-content:center; text-align:center; font-family:'Manrope',sans-serif; font-weight:800; font-size:50px; line-height:1.2; color:#F4F2EC; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-duration="${total}" data-fps="30" data-width="1080" data-height="1920">
  <div id="dots" class="a"></div>
  <div id="vig" class="a"></div>
  <div id="beats" class="a" style="left:0;top:0;width:1080px;height:1920px"></div>
  <div id="brand" class="a">WORK <b>REWIRED</b></div>
  <div id="illus" class="a">Illustration</div>
  <div id="capBg" class="a"></div>
  <div id="cap" class="a"></div>
</div>
<script>
(function () {
  var V = window.VideoScene, P = V.prog, L = V.lerp, E = V.ease;
  var D = ${data};
  var $ = function (id) { return document.getElementById(id); };
  function mk(tag, cls, text, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; if (parent) parent.appendChild(e); return e; }
  function S(e, o, tr) { o = Math.max(0, Math.min(1, o)); e.style.opacity = o.toFixed(3); e.style.visibility = o <= 0.001 ? 'hidden' : 'visible'; if (tr !== undefined) e.style.transform = tr; }
  function io(t, a, b, fi, fo) { return Math.min(P(t, a, fi), 1 - P(t, b - fo, fo)); }
  function numParts(s) { var m = /^([^0-9]*)([0-9]+(?:[.,][0-9]+)?)(.*)$/.exec(s); return m ? { pre: m[1], n: parseFloat(m[2].replace(',', '.')), dec: (m[2].split(/[.,]/)[1] || '').length, post: m[3] } : null; }
  function words(h, parent) { var out = []; h.split(/\\s+/).forEach(function (w, i, all) { if (!w) return; var s = mk('span', 'w' + (i === all.length - 1 && all.length > 1 ? ' hl' : ''), w, parent); out.push(s); }); return out; }

  var root = $('beats'), B = [], rng = V.rng(${seed});
  D.beats.forEach(function (x) {
    var el = mk('div', 'a beat', '', root), st = mk('div', 'a stage', '', el), r = { x: x, el: el, st: st, parts: [] };
    if (x.tp === 'title' || x.tp === 'endcard') {
      var h = mk('div', 'h', '', st); if (x.tp === 'endcard') h.style.fontSize = '128px';
      r.words = words(x.h, h); if (x.sub) r.sub = mk('div', 'sub', x.sub, st);
    } else if (x.tp === 'stat') {
      r.np = numParts(x.h); r.num = mk('div', 'num', x.h, st); if (x.sub) r.sub = mk('div', 'sub', x.sub, st);
    } else if (x.tp === 'bullets' || x.tp === 'steps') {
      if (x.h) r.head = mk('div', 'h', x.h, st), r.head.style.fontSize = '92px';
      r.items = x.items.map(function (it, k) { var row = mk('div', 'item', '', st); if (x.tp === 'steps') mk('div', 'no', String(k + 1), row); else mk('div', 'dot', '', row); mk('div', '', it, row); return row; });
      if (x.sub) r.sub = mk('div', 'sub', x.sub, st);
    } else if (x.tp === 'terminal') {
      if (x.h) r.head = mk('div', 'h', x.h, st), r.head.style.fontSize = '88px';
      var tm = mk('div', 'term', '', st), bar = mk('div', 'bar', '', tm); mk('i', '', '', bar); mk('i', '', '', bar); mk('i', '', '', bar); mk('span', '', 'terminal', bar);
      r.term = tm; r.lines = x.items.map(function () { var l = mk('div', 'tl', '', tm); var p = mk('span', 'p', '$ ', l); var tx = mk('span', '', '', l); return { l: l, tx: tx }; });
      if (x.sub) r.sub = mk('div', 'sub', x.sub, st);
    } else if (x.tp === 'waveform') {
      if (x.h) r.head = mk('div', 'h', x.h, st), r.head.style.fontSize = '92px';
      var wv = mk('div', 'wave', '', st); r.bars = []; for (var k = 0; k < 34; k++) r.bars.push({ e: mk('b', '', '', wv), a: 0.35 + rng() * 0.65, f: 3 + rng() * 5, ph: rng() * 6.28 });
      if (x.sub) r.sub = mk('div', 'sub', x.sub, st);
    } else {
      var cd = mk('div', 'card', '', st); r.head = mk('div', 'h', x.cap || x.h, cd); r.head.style.fontSize = '84px';
    }
    B.push(r);
  });

  function drawBeat(r, t) {
    var x = r.x, lt = t - x.s, first = x.s === 0, o = first ? 1 - P(t, x.e - 0.12, 0.12) : io(t, x.s, x.e, 0.1, 0.12);
    // beat 1 is fully on screen at t=0 (the first frame is the Shorts thumbnail candidate); words then settle in place
    S(r.el, o, 'translateY(' + L(40, 0, E.outCubic(P(t, x.s, 0.35))).toFixed(1) + 'px)');
    if (o <= 0.001) return;
    // slow continuous push-in (TECH_QA: no frame-identical hold > 1 s while a card is read)
    r.st.style.transform = 'scale(' + L(1, 1.06, P(t, x.s, x.e - x.s)).toFixed(4) + ')';
    if (r.words) r.words.forEach(function (w, i) { var k = (first ? Math.max(0.85, P(lt, i * 0.06, 0.3)) : P(lt, 0.03 + i * 0.07, 0.26)); S(w, k, 'scale(' + L(0.6, 1, E.outBack(k)).toFixed(3) + ')'); });
    if (r.num) { var k2 = E.outCubic(P(lt, 0.2, 0.9)); if (r.np) r.num.textContent = r.np.pre + (r.np.n * k2).toFixed(r.np.dec) + r.np.post; S(r.num, P(lt, 0, 0.16), 'scale(' + L(0.85, 1, E.outBack(P(lt, 0, 0.35))).toFixed(3) + ')'); }
    if (r.head) S(r.head, P(lt, 0, 0.22), 'translateY(' + L(20, 0, E.outCubic(P(lt, 0, 0.35))).toFixed(1) + 'px)');
    if (r.items) r.items.forEach(function (it, k) { var a = 0.4 + k * 0.4; S(it, P(lt, a, 0.25), 'translateX(' + L(-60, 0, E.outCubic(P(lt, a, 0.35))).toFixed(1) + 'px)'); });
    if (r.term) { S(r.term, P(lt, 0.08, 0.2)); var c0 = 0.3; r.lines.forEach(function (ln, k) { var s = x.items[k], n = Math.max(0, Math.min(s.length, Math.floor((lt - c0) * 26))); ln.tx.textContent = s.slice(0, n) + ((n < s.length && lt >= c0) || (k === x.items.length - 1 && Math.floor(t * 2) % 2 === 0) ? '_' : ''); S(ln.l, lt >= c0 ? 1 : 0); c0 += s.length / 26 + 0.35; }); }
    if (r.bars) r.bars.forEach(function (b, k) { var amp = b.a * (0.55 + 0.45 * Math.sin(lt * b.f + b.ph)) * E.outCubic(P(lt, 0.2 + k * 0.012, 0.4)); b.e.style.height = Math.max(12, Math.round(amp * 330)) + 'px'; });
    if (r.sub) S(r.sub, first ? Math.max(0.85, P(lt, 0.3, 0.3)) : P(lt, 0.35, 0.3));
  }

  var capEl = $('cap'), capBg = $('capBg'), illus = $('illus'), brand = $('brand'), dots = $('dots'), lastCap = '';
  VideoScene.define({
    duration: ${total}, fps: 30, width: 1080, height: 1920,
    render: function (t) {
      dots.style.transform = 'translateY(' + (-(Math.round(t * 30)) % 48) + 'px)'; // whole pixels: 1 px per frame
      var il = 0, txt = '', co = 0;
      B.forEach(function (r) {
        drawBeat(r, t);
        if (t >= r.x.s && t < r.x.e) {
          if (r.x.il) il = io(t, r.x.s, r.x.e, 0.25, 0.25);
          r.x.cc.forEach(function (c) { if (t >= c.s && t < c.e) { txt = c.text; co = io(t, c.s, c.e, 0.08, 0.08); } });
        }
      });
      S(illus, il); S(brand, 1);
      if (txt !== lastCap) { capEl.textContent = txt; lastCap = txt; }
      S(capEl, txt ? co : 0); S(capBg, txt ? Math.min(1, co * 1.2) : 0);
    }
  });
})();
</script>
</body>
</html>
`;
  const audioJson = JSON.stringify(audio, null, 2) + '\n';
  const fitIssues: SceneFitIssue[] = [];
  for (const x of beats) {
    const text = lineByBeat.get(x.id);
    if (!text) continue;
    const est = measured?.[x.id] !== undefined ? r3(measured[x.id]!) : estSpeechSec(sayByBeat.get(x.id) ?? text), avail = r3(x.e - x.s - VOICE_OFFSET_SEC - 0.05);
    if (est > avail) fitIssues.push({ beatId: x.id, estSec: est, availSec: avail });
  }
  return {
    files: [
      { path: 'index.html', content: html },
      { path: 'audio.json', content: audioJson },
    ],
    lineage: {
      schema: 'wr.scene-lineage/1',
      compiler: SCENE_COMPILER_VERSION,
      ...speakerLineage(b.voice.speaker),
      bundleSha256: sha256Hex(canonicalJson(b)),
      totalSec: total,
      beats: beats.map((x) => ({ id: x.id, startSec: x.s, endSec: x.e, template: x.tp, illustration: x.il })),
      voiceLines: voiceLines.map(({ beatId, t }) => ({ beatId, t })),
      fitIssues,
      timing: { source: measured ? 'MEASURED_TTS' : 'PLANNED', retimed },
      filesSha256: { 'index.html': sha256Hex(html), 'audio.json': sha256Hex(audioJson) },
      captions,
    },
  };
}
