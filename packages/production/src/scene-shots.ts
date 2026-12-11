/**
 * A6 V2: DETERMINISTIC shot compiler (wr.scene-compiler/2). Used by compileScene when any beat carries `shots`.
 *
 * Why it exists (V1 creative QA, about 5.5/10): V1 drew one text template per beat on one black style, so a beat held
 * the same subject for 4-8 s, every frame read as a slide, and nothing on screen was a real demo. Here every shot is a
 * subject change with its own palette, layout, camera move and transition, and the two proof shots show REAL data only:
 *  - voice_compare: the recorded Kokoro outputs (their measured peaks) with each card lit while its real audio plays
 *    (the WAVs ride along as scene assets; the engine adapter mixes them in at `wrVoiceInserts`);
 *  - terminal_replay: the recorded command and its printed lines, labelled as a faster replay of a real run.
 * Agent text is still data only (\u-escaped literal, textContent); icons, cameras, palettes come from fixed lists.
 * No model call, no network, no clock, no randomness outside VideoScene.rng(seed).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { canonicalJson, CREATIVE_LIMITS, sha256Hex, type CreativeBundle, type Shot } from '@wr/contracts';
import { CAPTION_TAIL_SEC, captionChunks, estSpeechSec, jsLiteral, kokoroVoiceId, LUMREELS_MUSIC_STYLES, narrationByBeat, speakerLineage, voiceLineOut, VOICE_OFFSET_SEC, VOICE_TAIL_SEC, type CompiledScene, type SceneFitIssue } from './scene-compiler.ts';

export const SHOT_COMPILER_VERSION = 'wr.scene-compiler/2' as const;
/** Gap between the narration end and the first sample, and between samples (seconds). */
export const SAMPLE_LEAD_SEC = 0.3;
export const SAMPLE_GAP_SEC = 0.45;
/** Entry transition length of a shot (seconds). */
export const SHOT_TRANSITION_SEC = 0.3;
const SAMPLE_GAIN_DB = -1;

/** A recorded DEMO_CAPTURE (scripts/a6-demo-capture.ts capture.json + the WAV bytes). */
export interface SceneCapture {
  captureSha256: string;
  text: string;
  command: string;
  wallSec: number;
  /** Network attempts the WR offline guard denied during the run (0 = none tried; any denial fails the capture). */
  networkAttempts: number;
  transcript: Array<{ t: number; text: string }>;
  outputs: Array<{ voice: string; sha256: string; durationSec: number; peaks: number[]; wav: Buffer }>;
}

const PALETTES = [
  { name: 'lime', bg: '#C6FF00', bg2: '#A8E000', fg: '#0B0B0C', sub: '#26300A', accent: '#0B0B0C', card: '#F4FFD0', cardFg: '#0B0B0C', blob: '#FFFFFF' },
  { name: 'ink', bg: '#111319', bg2: '#1D2130', fg: '#F4F2EC', sub: '#B9B7B0', accent: '#C6FF00', card: '#1F2330', cardFg: '#F4F2EC', blob: '#5B6CFF' },
  { name: 'paper', bg: '#F3EFE6', bg2: '#E6DFCF', fg: '#141414', sub: '#4A4740', accent: '#FF5A36', card: '#FFFFFF', cardFg: '#141414', blob: '#FFB199' },
  { name: 'blue', bg: '#1E3BFF', bg2: '#0E1E99', fg: '#FFFFFF', sub: '#D5DBFF', accent: '#FFE14D', card: '#2F4BFF', cardFg: '#FFFFFF', blob: '#7FA0FF' },
  { name: 'coral', bg: '#FF5A36', bg2: '#E0401F', fg: '#FFFFFF', sub: '#FFE3DA', accent: '#141414', card: '#FF7A5C', cardFg: '#FFFFFF', blob: '#FFD0C2' },
] as const;
/**
 * A7 P0-3 (RCA F3/F5): the channel look from the creative profile. With a brand, every shot sits on the brand canvas (the
 * profile background, cards on its `surface` token, the accent for emphasis only) instead of the A6 palette rotation, and
 * captions sit in the profile's caption band. Colours are schema-checked hex values; the band is in pixels.
 */
export interface SceneStyle {
  brand?: { background: string; accent: string; text: string; palette?: Record<string, string> };
  captionBand?: { top: number; bottom: number };
  /** A7 AUDIENCE_FIRST: screen_capture / image pictures use the whole stage, and window bars show no sha256 (receipts keep it). */
  audienceFirst?: boolean;
}
/** A7 P1: a hashed picture for a screen_capture (kind capture) or image shot; the caller checked it against the brief artefact. */
export interface SceneMedia { bytes: Buffer; ext: 'png' | 'jpg' | 'webp'; sha256: string; kind: 'capture' | 'image'; credit: string; width: number; height: number }
/** A7 P1: a CODE_FILE brief artefact whose shot lines the caller found verbatim in the hashed file. */
export interface SceneCode { sha256: string; name: string }
/** A7 P1: what typed primitives draw from, keyed by brief artefact id / fact id (never agent text pretending to be data). */
export interface SceneInputs { media?: Record<string, SceneMedia>; code?: Record<string, SceneCode>; factSources?: Record<string, string> }
/** A7 P1 hero code_to_motion: the code panel shows exactly the parameters that draw the shapes below it. */
/**
 * A7 hero compositions: one reviewed, plain browser JS file inlined verbatim into each scene with a hero shot (the lineage
 * records its sha256). code_to_motion shows its own composition lines, the ones that create its shapes: the code on screen
 * is the code that runs.
 */
export const HEROES_FILE = 'packages/production/assets/hero/heroes.js';
export const HEROES_JS = fs.readFileSync(new URL('../assets/hero/heroes.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
export const HEROES_SHA256 = sha256Hex(HEROES_JS);
if (/`|\$\{|<\/script/i.test(HEROES_JS)) throw new Error('heroes.js must not contain a backtick, ${ or </script (it is inlined into the page)');
const COMPOSITION = HEROES_JS.slice(HEROES_JS.indexOf('// @composition:start'), HEROES_JS.indexOf('// @composition:end')).split('\n').slice(1).map((l) => l.trim()).filter(Boolean);
if (COMPOSITION.length !== 4) throw new Error('heroes.js: code_to_motion must have exactly four composition lines');
/** The code_to_motion composition lines (from heroes.js, indentation removed), shown on screen as the shapes appear. */
export const HERO_CODE_LINES: readonly string[] = Object.freeze(COMPOSITION);
const SWARM = HEROES_JS.slice(HEROES_JS.indexOf('// @swarm:start'), HEROES_JS.indexOf('// @swarm:end')).split('\n').slice(1).map((l) => l.trim()).filter(Boolean);
if (SWARM.length !== 5 || SWARM.some((l) => l.length > 44)) throw new Error('heroes.js: code_swarm must have five composition lines of at most 44 chars');
/** A7 01b4: the code_swarm composition lines (from heroes.js); a code_view of the hashed file shows them verbatim. */
export const HERO_SWARM_LINES: readonly string[] = Object.freeze(SWARM);
/** When the swarm starts to re-form as the word (seconds into the shot), read from its own composition line. */
export const SWARM_MORPH_AT = Number(/morph\(word\(\), \{ at: ([0-9.]+) \}\)/.exec(SWARM.join('\n'))?.[1] ?? NaN);
if (!(SWARM_MORPH_AT > 0 && SWARM_MORPH_AT < 3)) throw new Error('heroes.js: code_swarm morph time not found');
/** The single brand palette (same keys as PALETTES; named 'brand' in the lineage). */
/** `a` moved toward `b` by k (0..1), both #RRGGBB. */
export function mixHex(a: string, b: string, k: number): string {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = p(a), y = p(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i]! - v) * k).toString(16).padStart(2, '0')).join('').toUpperCase();
}
export function brandPalette(br: NonNullable<SceneStyle['brand']>) {
  const t = br.palette ?? {};
  // A7 step 6: without palette tokens, cards and the caption box are a shade off the background (equal colours hid them)
  const surface = t.surface ?? mixHex(br.background, br.text, 0.07);
  return { name: 'brand', bg: br.background, bg2: br.background, fg: br.text, sub: t.muted ?? mixHex(br.text, br.background, 0.35), accent: br.accent, card: surface, cardFg: br.text, blob: t.border ?? mixHex(br.background, br.text, 0.16) };
}
/**
 * A7 step 6: minimum on-screen time per shot type when a beat is trimmed to its measured narration (seconds). Shots that
 * replay recorded audio (HOLD_SHOT_TYPES) keep their planned beat length.
 */
export const MIN_SHOT_SEC: Record<string, number> = { hero: 3, code_view: 3, verdict_matrix: 3, screen_capture: 2.5, data_chart: 2.5, receipt_card: 2.5, checklist: 2.5, stat_counter: 2, image: 2 };
export const DEFAULT_MIN_SHOT_SEC = 1.5;
/**
 * A7 review #11: the code_swarm word is fully formed at the morph time + the widest per-point delay + the morph length (all read
 * from heroes.js, about 3.07 s into the shot); it then needs half a second on screen.
 */
const SWARM_DELAY = /D\.push\(([0-9.]+) \* \(P1\[i\]\[0\] \/ 2\.5 \+ 0\.5\) \+ ([0-9.]+) \* rng\(\)\)/.exec(HEROES_JS);
const SWARM_MORPH_LEN = /E\.inOutCubic\(P\(t, cfg\.at \+ D\[j\], ([0-9.]+)\)\)/.exec(HEROES_JS);
if (!SWARM_DELAY || !SWARM_MORPH_LEN) throw new Error('heroes.js: code_swarm morph timing not found');
export const SWARM_WORD_FORMED_SEC = SWARM_MORPH_AT + Number(SWARM_DELAY[1]) + Number(SWARM_DELAY[2]) + Number(SWARM_MORPH_LEN[1]);
export const SWARM_MIN_SEC = Math.ceil((SWARM_WORD_FORMED_SEC + 0.5) * 10) / 10;
const HOLD_SHOT_TYPES = new Set(['voice_compare', 'terminal_replay']);
/** A7 step 6: at most this much silence after a beat's line before the next beat (audio first; VIDEO_01-style dead air). */
export const MAX_PAUSE_SEC = 1;
/**
 * A7 Benchmark 01b QA: a zoomed picture is framed around its focus point (the focus is the centre of what shows, clamped so
 * the picture always fills its frame). VIDEO_01b used the focus as the transform origin, which keeps the focus at its own
 * position in the frame, so a focus near the bottom still cut the bottom off. Page JS (ES5), inlined and unit-tested.
 * zoomAt(f, z) returns the translate (as a fraction of the picture size) that goes with scale(z) about the top-left corner.
 */
export const ZOOM_JS = 'function zoomAt(f, z) { var w = 1 / Math.max(1, z), u = Math.min(1 - w, Math.max(0, f - w / 2)); return -u * Math.max(1, z); }';
/** A7 Benchmark 01b QA: the 'still' camera keeps a slow 3% push so a shot whose animation has ended is not a frozen frame (TECH_QA freeze > 1 s). */
export const STILL_DRIFT = 1.03;
/** The shortest a beat can be trimmed to so every shot keeps its minimum time (shot `at` values scale with the beat). */
export function minBeatSec(shots: readonly Shot[] | undefined, planned: number): number {
  if (!shots?.length) return Math.min(planned, DEFAULT_MIN_SHOT_SEC);
  let k = 0;
  shots.forEach((s, j) => {
    const d = (j + 1 < shots.length ? shots[j + 1]!.at : planned) - s.at;
    const min = s.type === 'hero' && s.hero?.id === 'code_swarm' ? SWARM_MIN_SEC : (MIN_SHOT_SEC[s.type] ?? DEFAULT_MIN_SHOT_SEC);
    k = Math.max(k, min / Math.max(0.001, d));
  });
  return r3(planned * Math.min(1, k));
}
/** Palette cycle with no equal neighbours (also across the wrap). */
const PALETTE_ORDER = [0, 1, 2, 3, 1, 4, 2, 1, 3, 4] as const;
const TRANSITIONS = ['up', 'wipe', 'zoom', 'fade'] as const;
/** Shots that show recorded data (never an illustration). */
const REAL_TYPES = new Set(['voice_compare', 'terminal_replay']);
/** A7 P1: proof on screen: recorded data, a recorded screen, or real hashed code. */
const PROOF_TYPES = new Set(['voice_compare', 'terminal_replay', 'screen_capture', 'code_view']);
/** A7 P1: shots that draw a picture (not a text card), so they are not text-only and can open the hook. */
const PICTURE_TYPES = new Set(['hero', 'data_chart', 'stat_counter', 'code_view', 'screen_capture', 'image']);
/** A7 P1: structured text cards (count as text-only cards). */
const TEXT_CARD_TYPES = new Set(['receipt_card', 'verdict_matrix']);
const decimals = (v: number) => { const t = String(v), i = t.indexOf('.'); return i < 0 ? 0 : Math.min(2, t.length - i - 1); };
const fmtNum = (v: number, d: number) => { const [a = '', b] = Math.abs(v).toFixed(d).split('.'); return (v < 0 ? '-' : '') + a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b ? '.' + b : ''); };
/** On-screen words to read (captions excluded; real code and data values are content, not words). */
export function shotWords(sh: Shot): number {
  let n = wordCount(sh.heading) + sh.words.reduce((k, w) => k + wordCount(w), 0) + sh.items.reduce((k, w) => k + wordCount(w), 0);
  if (sh.chart) n += sh.chart.points.reduce((k, p) => k + wordCount(p.label), 0) + wordCount(sh.chart.unit);
  if (sh.rows) n += sh.rows.reduce((k, r) => k + wordCount(r.label), 0);
  if (sh.matrix) n += sh.matrix.cols.reduce((k, c) => k + wordCount(c), 0) + sh.matrix.rows.reduce((k, r) => k + wordCount(r.label), 0);
  if (sh.stat) n += 1 + wordCount(sh.stat.prefix) + wordCount(sh.stat.unit);
  if (sh.hero?.text) n += wordCount(sh.hero.text);
  return n;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
/** Caption readability: each chunk stays up >= CAPTION_MIN_SEC and <= CAPTION_TARGET_CPS, lagging the speech by at most CAPTION_MAX_LAG_SEC and never past `limit`. */
export const CAPTION_MIN_SEC = 0.7, CAPTION_TARGET_CPS = 18, CAPTION_MAX_LAG_SEC = 0.35;
export function easeCaptions(cc: Array<{ s: number; e: number; text: string }>, limit: number): Array<{ s: number; e: number; text: string }> {
  const out = cc.map((c) => ({ ...c }));
  let lag = 0;
  for (let i = 0; i < out.length; i++) {
    const c = out[i]!;
    c.s = r3(c.s + lag);
    c.e = r3(Math.max(c.s + 0.2, c.e + lag));
    const need = Math.max(CAPTION_MIN_SEC, c.text.length / CAPTION_TARGET_CPS);
    const add = Math.max(0, Math.min(need - (c.e - c.s), CAPTION_MAX_LAG_SEC - lag, limit - c.e));
    c.e = r3(c.e + add);
    if (i + 1 < out.length) lag = r3(Math.max(0, c.e - out[i + 1]!.s));
  }
  return out;
}
const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
export const voiceLabel = (v: string) => ({ name: v.slice(3, 4).toUpperCase() + v.slice(4), sub: `${v[0] === 'b' ? 'UK' : 'US'} · ${v[1] === 'm' ? 'male' : 'female'} · Kokoro` });

export interface ShotLineage {
  beatId: string; s: number; e: number; type: string; camera: string; palette: string; transition: string;
  /** On-screen words (heading + words + items, captions excluded). */
  /** textOnly (A7): no icon and no recorded data on screen: a kinetic line, a checklist, or a split / icon scene of labels only (VIDEO_01). */
  words: number; icons: number; textOnly: boolean; proof: boolean; illustration: boolean;
  /** A7 P1: the shot draws a picture (hero, chart, counter, code, screen capture, image), so it can open the hook. */
  picture?: boolean;
  /** Visual changes inside the shot (voice_compare: each real sample start, then the verdict words). */
  events: number[];
}

export function compileShotScene(b: CreativeBundle, opts: { measuredVoiceSec?: Record<string, number>; capture?: SceneCapture; style?: SceneStyle } & SceneInputs = {}): CompiledScene {
  const cap = opts.capture ?? null;
  const needsCapture = b.beats.some((x) => x.shots?.some((s) => REAL_TYPES.has(s.type))) || (b.voiceSamples?.length ?? 0) > 0;
  if (needsCapture && !cap) throw new Error('voice_compare / terminal_replay / voiceSamples need a recorded DEMO_CAPTURE');
  // A7 P1: pictures and code come only from hashed, checked inputs (the bundle names them; it never carries the bytes)
  const mediaIn = opts.media ?? {}, codeIn = opts.code ?? {}, factSrc = opts.factSources ?? {};
  for (const [id, m] of Object.entries(mediaIn)) if (crypto.createHash('sha256').update(m.bytes).digest('hex') !== m.sha256) throw new Error(`media ${id}: bytes do not match the recorded sha256`);
  for (const x of b.beats) for (const sh of x.shots ?? []) {
    if (sh.media) {
      const m = mediaIn[sh.media.artefactId];
      if (!m) throw new Error(`${sh.type} needs the hashed artefact ${sh.media.artefactId}`);
      if ((sh.type === 'screen_capture') !== (m.kind === 'capture')) throw new Error(`${sh.type} cannot show the ${m.kind} artefact ${sh.media.artefactId}`);
    }
    if (sh.code && !codeIn[sh.code.artefactId]) throw new Error(`code_view needs the verified CODE_FILE ${sh.code.artefactId}`);
  }
  const srcLabel = (ids: readonly string[]) => [...new Set(ids.map((f) => factSrc[f] ?? f))].join('; ');
  const picId = (id: string) => `m${mediaIn[id]!.sha256.slice(0, 16)}`;
  const outById = new Map((cap?.outputs ?? []).map((o) => [o.voice, o]));
  for (const o of cap?.outputs ?? []) {
    if (crypto.createHash('sha256').update(o.wav).digest('hex') !== o.sha256) throw new Error(`capture output ${o.voice}: WAV bytes do not match the recorded sha256`);
    if (!/^[ab][fm]_[a-z]+$/.test(o.voice)) throw new Error(`capture output ${o.voice}: not a Kokoro voice id`);
  }
  const samplesByBeat = new Map<string, Array<{ voice: string; dur: number; peaks: number[] }>>();
  for (const v of b.voiceSamples ?? []) {
    const o = outById.get(v.outputId);
    if (!o) throw new Error(`voice sample ${v.outputId} is not an output of the recorded capture`);
    samplesByBeat.set(v.beatId, [...(samplesByBeat.get(v.beatId) ?? []), { voice: o.voice, dur: o.durationSec, peaks: o.peaks }]);
  }

  const { display: lineByBeat, spoken: sayByBeat } = narrationByBeat(b);
  const measured = opts.measuredVoiceSec ?? null;
  const retimed: CompiledScene['lineage']['timing']['retimed'] = [];
  const fitIssues: SceneFitIssue[] = [];
  const fitted = b.beats.map((x) => {
    const planned = r3(x.endSec - x.startSec);
    const v = measured?.[x.id];
    if (measured && v !== undefined && !(Number.isFinite(v) && v >= 0 && v < 60)) throw new Error(`measured voice length for ${x.id} is invalid`);
    const text = lineByBeat.get(x.id);
    const speech = v ?? (text ? estSpeechSec(sayByBeat.get(x.id) ?? text) : 0);
    const smp = samplesByBeat.get(x.id) ?? [];
    const sampleSec = smp.length ? SAMPLE_LEAD_SEC + smp.reduce((n, s) => n + s.dur + SAMPLE_GAP_SEC, 0) : 0;
    const need = Math.ceil((VOICE_OFFSET_SEC + speech + sampleSec + (text || smp.length ? VOICE_TAIL_SEC : 0)) * 10) / 10;
    let sec = planned;
    if (measured) {
      // A7 step 6 (audio first): the beat follows the measured line: lengthened to fit, or trimmed to the line plus at most
      // MAX_PAUSE_SEC of silence (the A7 verification render had 3.5-4 s of dead air per beat), never below shot minimums
      const hold = smp.length > 0 || (x.shots ?? []).some((s) => HOLD_SHOT_TYPES.has(s.type));
      sec = r3(hold ? Math.max(planned, need) : Math.max(need, minBeatSec(x.shots, planned), Math.min(planned, need + MAX_PAUSE_SEC)));
    } else if (need > planned + 0.05) fitIssues.push({ beatId: x.id, estSec: r3(need), availSec: planned });
    return { x, planned, speech, sec, v };
  });
  if (measured) {
    // never below the bundle's 30 s floor: trimmed beats get time back in proportion to what they lost
    const sum = fitted.reduce((n, f) => n + f.sec, 0), lost = fitted.reduce((n, f) => n + Math.max(0, f.planned - f.sec), 0);
    const deficit = CREATIVE_LIMITS.minSec - sum;
    if (deficit > 0 && lost > 0) for (const f of fitted) if (f.sec < f.planned) f.sec = Math.min(f.planned, r3(f.sec + Math.ceil((f.planned - f.sec) * Math.min(1, deficit / lost) * 1000) / 1000));
    for (const f of fitted) if (f.sec !== f.planned) retimed.push({ beatId: f.x.id, plannedSec: f.planned, sec: f.sec, voiceSec: r3(f.v ?? 0) });
  }
  let at = 0;
  const times = fitted.map((f) => {
    const t = measured ? { s: r3(at), e: r3(at + f.sec) } : { s: f.x.startSec, e: f.x.endSec };
    at += f.sec;
    return { ...t, planned: f.planned, speech: f.speech };
  });
  const total = measured ? r3(at) : b.beats[b.beats.length - 1]!.endSec;

  // ---- shots (absolute times), samples, captions ----
  type S = { beatId: string; s: number; e: number; shot: Shot; pal: number; tr: string; smp: Array<{ t: number; d: number; name: string; sub: string; pk: number[] }> };
  const shots: S[] = [];
  const inserts: Array<{ t: number; voice: string; dur: number }> = [];
  const cc: Array<{ s: number; e: number; text: string }> = [];
  const shotRetimed: Array<{ beatId: string; shot: number; fromSec: number; toSec: number }> = [];
  for (const [i, x] of b.beats.entries()) {
    const { s, e, planned, speech } = times[i]!;
    const k = (e - s) / planned;
    const list: Shot[] = x.shots ?? [{ at: 0, type: x.layout?.template === 'endcard' ? 'endcard' : 'kinetic', heading: x.layout?.heading ?? '', words: (x.caption || x.layout?.heading || '').split(/\s+/).filter(Boolean).slice(0, 8).map((w) => w.slice(0, 24)), items: [], icons: [], strike: false, camera: 'push_in', illustration: x.layout?.illustration ?? false }];
    const smp = samplesByBeat.get(x.id) ?? [];
    let ts = s + VOICE_OFFSET_SEC + speech + SAMPLE_LEAD_SEC;
    const beatSamples = smp.map((m) => {
      const w = { t: r3(ts), d: r3(m.dur), ...voiceLabel(m.voice), pk: m.peaks.map((p) => Math.round(p * 100) / 100) };
      inserts.push({ t: r3(ts), voice: m.voice, dur: m.dur });
      if (cap) cc.push({ s: r3(ts), e: r3(Math.min(ts + m.dur, e - 0.05)), text: `${w.name}: “${cap.text}”` });
      ts += m.dur + SAMPLE_GAP_SEC;
      return { t: w.t, d: w.d, name: w.name, sub: w.sub, pk: w.pk };
    });
    const narr = lineByBeat.get(x.id) ?? x.narration;
    // A7 RCA F5: captions end with the speech (plus a short tail), never seconds later at the beat end
    const narrEnd = smp.length ? Math.min(e, s + VOICE_OFFSET_SEC + speech + 0.2) : Math.min(e, s + VOICE_OFFSET_SEC + speech + CAPTION_TAIL_SEC);
    cc.push(...easeCaptions(captionChunks(narr, s, narrEnd, measured?.[x.id]), Math.max(narrEnd, e - 0.05)));
    const cut = list.map((sh) => r3(s + sh.at * k));
    cut.push(e);
    // B5: a code_swarm hero planned just short of its word time takes the gap from the next shot of its beat, only when
    // that shot keeps its own minimum (timing only, recorded; the creative gate still checks SWARM_MIN_SEC)
    list.forEach((sh, j) => {
      if (j + 1 >= list.length || sh.type !== 'hero' || sh.hero?.id !== 'code_swarm') return;
      const need = r3(SWARM_MIN_SEC - (cut[j + 1]! - cut[j]!));
      const nx = list[j + 1]!;
      const slack = cut[j + 2]! - cut[j + 1]! - (MIN_SHOT_SEC[nx.type] ?? DEFAULT_MIN_SHOT_SEC);
      if (need > 0 && need <= slack + 1e-9) { shotRetimed.push({ beatId: x.id, shot: j, fromSec: cut[j + 1]!, toSec: r3(cut[j + 1]! + need) }); cut[j + 1] = r3(cut[j + 1]! + need); }
    });
    list.forEach((sh, j) => {
      shots.push({ beatId: x.id, s: cut[j]!, e: cut[j + 1]!, shot: sh, pal: 0, tr: '', smp: sh.type === 'voice_compare' ? beatSamples : [] });
    });
  }
  const brand = opts.style?.brand ?? null;
  const pals: ReadonlyArray<{ name: string; bg: string; bg2: string; fg: string; sub: string; accent: string; card: string; cardFg: string; blob: string }> = brand ? [brandPalette(brand)] : PALETTES;
  shots.forEach((x, i) => {
    let p: number = PALETTE_ORDER[i % PALETTE_ORDER.length]!;
    if (i > 0 && p === shots[i - 1]!.pal) p = PALETTE_ORDER[(i + 1) % PALETTE_ORDER.length]!;
    x.pal = brand ? 0 : p;
    x.tr = TRANSITIONS[i % TRANSITIONS.length]!;
  });

  // ---- audio.json ----
  const sfx: Array<{ t: number; name: string; gain: number }> = [];
  for (const [i, x] of shots.entries()) {
    if (i > 0) sfx.push({ t: r3(x.s), name: i % 2 ? 'whoosh' : 'swoosh', gain: -15 });
    const tp = x.shot.type;
    if (tp === 'hook_result' || tp === 'icon_scene') sfx.push({ t: r3(x.s + 0.35), name: 'pop', gain: -15 });
    if (tp === 'checklist') x.shot.items.forEach((_, j) => sfx.push({ t: r3(x.s + 0.45 + j * Math.min(0.7, (x.e - x.s - 0.6) / Math.max(1, x.shot.items.length))), name: 'tick', gain: -14 }));
    if (tp === 'terminal_replay') sfx.push({ t: r3(x.s + 0.3), name: 'typing', gain: -18 });
    if (tp === 'endcard') sfx.push({ t: r3(x.s + 0.4), name: 'success', gain: -14 });
    if (x.shot.strike) sfx.push({ t: r3(x.s + 0.7), name: 'stamp', gain: -16 });
    if (tp === 'hero') sfx.push({ t: r3(x.s + 0.1), name: 'whoosh', gain: -14 });
    // A7 01b4: the swarm bursts and re-forms as the word (the first shot starts 0.4 s into its timeline)
    if (tp === 'hero' && x.shot.hero?.id === 'code_swarm') { const m = x.s + SWARM_MORPH_AT - (i === 0 ? 0.4 : 0) + 0.3; if (m < x.e - 0.2) sfx.push({ t: r3(m), name: 'swoosh', gain: -15 }); }
    if (tp === 'data_chart' || tp === 'stat_counter') sfx.push({ t: r3(x.s + 0.25), name: 'swoosh', gain: -17 });
    if (tp === 'stat_counter') sfx.push({ t: r3(x.s + 1.4), name: 'tick', gain: -14 });
    if (tp === 'code_view') sfx.push({ t: r3(x.s + 0.15), name: 'typing', gain: -19 });
    if (tp === 'receipt_card') (x.shot.rows ?? []).forEach((_, j) => sfx.push({ t: r3(x.s + 0.25 + j * 0.35), name: 'tick', gain: -15 }));
    if (tp === 'verdict_matrix') (x.shot.matrix?.rows ?? []).forEach((_, j) => sfx.push({ t: r3(x.s + 0.45 + j * 0.45), name: 'pop', gain: -16 }));
  }
  // never an effect on top of a real voice sample (it must be heard as recorded)
  const quiet = (t: number) => inserts.some((m) => t > m.t - 0.25 && t < m.t + m.dur + 0.1);
  const sfxOut = sfx.filter((x) => x.t < total - 0.3 && !quiet(x.t)).sort((a, c) => a.t - c.t).filter((x, i, all) => i === 0 || x.t - all[i - 1]!.t >= 0.2);
  const voiceLines = b.beats.flatMap((x, i) => {
    const text = lineByBeat.get(x.id);
    return text ? [{ beatId: x.id, t: r3(times[i]!.s + VOICE_OFFSET_SEC), text, say: sayByBeat.get(x.id) }] : [];
  });
  const style = (LUMREELS_MUSIC_STYLES as readonly string[]).includes(b.music.style) ? b.music.style : 'chill';
  const seed = parseInt(sha256Hex(canonicalJson(b)).slice(0, 6), 16);
  const assetName = (v: string) => `assets/sample-${v.replace(/_/g, '-')}.wav`;
  const audio = {
    music: { style, gain: Math.max(-24, Math.min(-8, Math.round(-24 + 20 * b.music.gain))), seed },
    sfx: sfxOut,
    voice: { speaker: kokoroVoiceId(b.voice.speaker), engine: 'kokoro', lines: voiceLines.map(({ t, text, say }) => voiceLineOut(t, text, say)) },
    // read by the WR engine adapter after the LumReels render (LumReels ignores unknown keys)
    ...(inserts.length ? { wrVoiceInserts: inserts.map((m) => ({ t: m.t, src: assetName(m.voice), gainDb: SAMPLE_GAIN_DB })) } : {}),
  };

  /** voice_compare verdict: the shot's words appear once the last real sample has played (null = no verdict state). */
  const doneAt = (x: S): number | null => {
    const last = x.smp[x.smp.length - 1];
    if (x.shot.type !== 'voice_compare' || !last || !x.shot.words.length) return null;
    const t = r3(last.t + last.d + 0.15);
    return t < x.e - 0.6 ? t : null;
  };

  // ---- index.html ----
  const sz = b.safeZones;
  const top = Math.max(sz.topPx, 160);
  // B4 review item 5: a disclosure stays on screen for the whole video whenever it has narration (the voice is always AI)
  const aiTag = b.voice.lines.length > 0;
  // A7 P0-2: captions in the profile's caption band when there is one (VIDEO_01 put them at y ~1480, below the band)
  const band = opts.style?.captionBand ?? null;
  const capH = band ? Math.min(180, band.bottom - band.top) : 180;
  const capY = band ? Math.round(band.top + (band.bottom - band.top - capH) / 2) : 1920 - Math.max(sz.bottomPx, 320) - 40;
  const stageTop = top + 110, stageH = capY - 30 - stageTop;
  const side = Math.max(sz.sidePx, 70);
  /** The tallest a screen_capture / image picture may be drawn (its width follows from its aspect ratio). */
  const audience = opts.style?.audienceFirst === true;
  const VW_MAX_H = audience ? Math.max(420, stageH - 40) : Math.max(420, Math.min(860, stageH - 220));
  /** AUDIENCE_FIRST pictures may use the frame width minus a 40 px margin (not the text side margin). */
  const PIC_SIDE = audience ? 40 : side;
  /** A7 01b QA: code_to_motion with its code panel AND a word under it (heading + 4 code lines + canvas + word fit the stage). */
  const HERO_CODE_TEXT_H = Math.max(270, Math.min(800, stageH - 180) - 350);
  // A7 step 6: with a caption band the stage is shorter. Shots keep full size and each is scaled down only when its own
  // content is taller or wider than the stage (measured once, before the first frame, so every seek sees the same fit).
  // The P0-3 static 0.65 shrink left the content in a small window on an empty canvas.
  const camCss = `.cam { left:${side}px; top:${stageTop}px; width:${1080 - 2 * side}px; height:${stageH}px; display:flex; flex-direction:column; justify-content:center; align-items:stretch; gap:36px; transform-origin:50% 50%; }`;
  const fitJs = band
    ? `var FITH = ${stageH - 16}, FITW = ${1080 - 2 * side}, FITTED = false;
  function fitAll() {
    SH.forEach(function (r) {
      var kids = r.cam.children, top = 1e9, bot = -1e9, wide = 0;
      for (var j = 0; j < kids.length; j++) { var c = kids[j]; top = Math.min(top, c.offsetTop); bot = Math.max(bot, c.offsetTop + c.offsetHeight); wide = Math.max(wide, c.scrollWidth, c.offsetWidth); }
      var k = 1;
      if (kids.length && bot - top > FITH) k = FITH / (bot - top);
      if (wide > FITW) k = Math.min(k, FITW / wide);
      r.fit = Math.max(0.1, Math.floor(k * 1000) / 1000);
    });
    FITTED = true;
  }`
    : '';
  // page chrome colours: the A6 defaults, or the brand tokens
  const K = brand
    ? { bg: brand.background, fg: brand.text, acc: brand.accent, dark: brand.background, capBg: `background:${brandPalette(brand).card}; border:2px solid ${brandPalette(brand).blob}`, capFg: brand.text, capPx: 50, capWrap: ' text-wrap:balance;' }
    : { bg: '#111319', fg: '#F4F2EC', acc: '#C6FF00', dark: '#0B0B0C', capBg: 'background:rgba(11,11,12,0.86)', capFg: '#FFFFFF', capPx: 54, capWrap: '' };
  const pageShots = shots.map((x) => {
    const sh = x.shot, real = REAL_TYPES.has(sh.type) || sh.type === 'screen_capture';
    return {
      s: x.s, e: x.e, tp: sh.type, h: sh.heading, w: sh.words, it: sh.items, ic: sh.icons, st: sh.strike, cam: sh.camera,
      il: sh.illustration && !real, real, pal: x.pal, tr: x.tr, smp: x.smp,
      ...(sh.type === 'terminal_replay' && cap ? { cmd: '> ' + cap.command, tl: cap.transcript.map((l) => l.text), wall: cap.wallSec, net: cap.networkAttempts } : {}),
      ...(sh.chart ? { ch: { k: sh.chart.kind, u: sh.chart.unit, p: sh.chart.points.map((q) => [q.label, q.value]), d: Math.max(0, ...sh.chart.points.map((q) => decimals(q.value))), hl: sh.chart.highlight ?? sh.chart.points.length - 1, sl: srcLabel(sh.chart.factIds) } } : {}),
      ...(sh.stat ? { sc: { v: sh.stat.value, f0: sh.stat.from ?? 0, d: sh.stat.decimals, pre: sh.stat.prefix, u: sh.stat.unit, sl: srcLabel(sh.stat.factIds),
        fs: Math.min(300, Math.floor((1080 - 2 * side) / (0.62 * Math.max(fmtNum(sh.stat.value, sh.stat.decimals).length, fmtNum(sh.stat.from ?? 0, sh.stat.decimals).length) + 0.22 * (sh.stat.prefix.length + sh.stat.unit.length) + 0.3))) } } : {}),
      ...(sh.rows ? { rw: sh.rows.map((q) => [q.label, q.value]), sl: srcLabel(sh.rows.map((q) => q.factId)) } : {}),
      ...(sh.matrix ? { mx: { c: [...sh.matrix.cols], r: sh.matrix.rows.map((q) => [q.label, q.marks[0], q.marks[1]]) } } : {}),
      ...(sh.code ? { cd: { l: sh.code.lines, hl: sh.code.highlight, name: codeIn[sh.code.artefactId]!.name, sha: codeIn[sh.code.artefactId]!.sha256.slice(0, 12),
        fs: Math.max(28, Math.min(40, Math.floor((1080 - 2 * side - 150) / (0.6 * Math.max(1, ...sh.code.lines.map((l) => l.length)))))) } } : {}),
      ...(sh.media ? { md: { id: picId(sh.media.artefactId), cap: sh.type === 'screen_capture', fx: sh.media.focus?.x ?? 0.5, fy: sh.media.focus?.y ?? 0.5, z: sh.media.zoom ?? 1.12, cr: mediaIn[sh.media.artefactId]!.credit, sha: mediaIn[sh.media.artefactId]!.sha256.slice(0, 12), pw: mediaIn[sh.media.artefactId]!.width, ph: mediaIn[sh.media.artefactId]!.height } } : {}),
      ...(sh.hero ? { hr: { id: sh.hero.id, txt: sh.hero.text || '', code: sh.hero.id === 'code_to_motion' ? [...HERO_CODE_LINES] : [] } } : {}),
      da: doneAt(x),
    };
  });
  const data = jsLiteral({ total, shots: pageShots, cc, pals: pals.map((p) => ({ ...p })) });
  const heroes = b.beats.some((x) => (x.shots ?? []).some((sh) => sh.type === 'hero'));
  const pics = [...new Set(b.beats.flatMap((x) => (x.shots ?? []).flatMap((sh) => (sh.media ? [sh.media.artefactId] : []))))].map((id) => {
    const m = mediaIn[id]!;
    return { id: picId(id), path: `assets/media-${m.sha256.slice(0, 16)}.${m.ext}`, m };
  });
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=1080, height=1920" />
<link rel="stylesheet" href="./lib/fonts/fonts.css" />
<script src="./lib/vendor/gsap.min.js"></script>
<script src="./lib/runtime/scene.js"></script>
<!-- ${SHOT_COMPILER_VERSION}: compiled deterministically from a creative bundle with shots (fixed shot types, icons,
     cameras and palettes). Agent text is data (\\u-escaped literal, inserted with textContent). Proof shots show only the
     recorded demo capture ${cap ? cap.captureSha256.slice(0, 16) : 'none'}. Timings must match audio.json. -->
<style>
  html, body { margin:0; width:1080px; height:1920px; overflow:hidden; background:${K.bg}; }
  #root { position:relative; width:1080px; height:1920px; overflow:hidden; background:${K.bg}; }
  .a { position:absolute; }
  .shot { left:0; top:0; width:1080px; height:1920px; overflow:hidden; visibility:hidden; }
  .blob { border-radius:50%; width:900px; height:900px; opacity:0.22; }
  ${camCss}
  ${band ? '.cam > * { flex:none; }' : ''}
  .kick { font-family:'Manrope',sans-serif; font-weight:800; font-size:48px; letter-spacing:0.06em; text-transform:uppercase; }
  .hd { font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:88px; line-height:1.04; letter-spacing:-0.01em; }
  .kw { font-family:'Space Grotesk',sans-serif; font-weight:700; line-height:1.0; letter-spacing:-0.02em; display:flex; flex-wrap:wrap; gap:0 0.22em; }
  .kw span { display:inline-block; transform-origin:50% 85%; }
  .icons { display:flex; justify-content:center; align-items:center; gap:40px; }
  .tile { position:relative; border-radius:48px; display:flex; align-items:center; justify-content:center; }
  .tile svg { position:absolute; }
  .row { display:flex; align-items:center; gap:30px; font-family:'Manrope',sans-serif; font-weight:800; font-size:68px; line-height:1.15; }
  .box { width:84px; height:84px; border-radius:22px; flex:none; position:relative; }
  .panel { border-radius:44px; display:flex; align-items:center; gap:36px; padding:0 48px; font-family:'Manrope',sans-serif; font-weight:800; font-size:62px; line-height:1.1; }
  .vs { align-self:center; width:120px; height:120px; border-radius:60px; display:flex; align-items:center; justify-content:center; font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:50px; margin:-60px 0; z-index:2; }
  .vc { border-radius:40px; padding:30px 40px 34px; display:flex; flex-direction:column; gap:18px; transform-origin:50% 50%; }
  .vc .top { display:flex; align-items:baseline; gap:22px; }
  .vc .nm { font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:80px; }
  .vc .sb { font-family:'Manrope',sans-serif; font-weight:700; font-size:38px; flex:1; }
  .vc .tag { font-family:'JetBrains Mono',monospace; font-weight:700; font-size:32px; padding:8px 18px; border-radius:14px; }
  .wv { height:120px; display:flex; align-items:center; gap:5px; }
  .wv b { width:9px; border-radius:5px; display:block; }
  .term { border-radius:30px; background:#0D0F14; border:2px solid #2A2F3C; overflow:hidden; }
  .bar { height:72px; background:#1A1E28; display:flex; align-items:center; gap:14px; padding:0 26px; font-family:'JetBrains Mono',monospace; font-size:30px; color:#9AA0AE; }
  .bar i { width:18px; height:18px; border-radius:9px; background:#3A4050; display:block; }
  .tl { padding:10px 30px; font-family:'JetBrains Mono',monospace; font-size:42px; line-height:1.35; color:#E9ECF2; white-space:pre-wrap; overflow-wrap:anywhere; }
  .tl.cmd { color:${K.acc}; }
  .foot { padding:16px 30px 26px; font-family:'Manrope',sans-serif; font-weight:800; font-size:34px; color:#9AA0AE; }
  .cta { align-self:flex-start; border-radius:999px; padding:22px 44px; font-family:'Manrope',sans-serif; font-weight:800; font-size:52px; }
  .chart { display:flex; align-items:flex-end; gap:22px; height:560px; border-bottom:4px solid; }
  .chart .col { flex:1; min-width:0; height:100%; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; gap:12px; }
  .cbar { width:100%; border-radius:18px 18px 6px 6px; }
  .val { font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:52px; font-variant-numeric:tabular-nums; white-space:nowrap; }
  .lab { font-family:'Manrope',sans-serif; font-weight:800; font-size:32px; text-align:center; line-height:1.1; }
  .lrow { display:flex; flex-wrap:wrap; gap:10px 28px; justify-content:center; }
  .src, .credit { font-family:'Manrope',sans-serif; font-weight:700; font-size:28px; line-height:1.25; }
  .stat { font-family:'Space Grotesk',sans-serif; font-weight:700; line-height:0.95; letter-spacing:-0.03em; display:flex; align-items:baseline; justify-content:center; gap:0.06em; font-variant-numeric:tabular-nums; white-space:nowrap; }
  .stat small { font-size:0.34em; letter-spacing:0; }
  .rcpt { border-radius:36px; padding:34px 42px; display:flex; flex-direction:column; gap:20px; }
  .rcpt .ln { display:flex; align-items:baseline; gap:18px; font-family:'Manrope',sans-serif; font-weight:800; font-size:44px; }
  .rcpt .ln i { flex:1; min-width:30px; border-bottom:4px dotted currentColor; opacity:0.35; }
  .rcpt .ln b { font-family:'JetBrains Mono',monospace; font-weight:700; white-space:nowrap; }
  .mx { display:grid; grid-template-columns:1.3fr 1fr 1fr; gap:16px 14px; align-items:center; font-family:'Manrope',sans-serif; font-weight:800; font-size:42px; }
  .mx .chd { font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:44px; text-align:center; padding:14px 6px; border-radius:20px; }
  .mx .cell { display:flex; justify-content:center; }
  .cln { font-family:'JetBrains Mono',monospace; line-height:1.5; white-space:pre; padding:2px 26px; display:flex; gap:22px; color:#E9ECF2; }
  .cln .no { color:#6B7280; min-width:1.6em; text-align:right; flex:none; }
  .shotimg .vw { position:relative; height:${VW_MAX_H}px; overflow:hidden; border-radius:30px; }
  .shotimg { align-self:center; }
  .shotimg img { position:absolute; left:0; top:0; width:100%; height:100%; object-fit:contain; }
  .heroc { display:block; width:100%; }
  #brand, .badge, #capBg, #cap { z-index:50; }
  .badge { right:${side}px; top:${top - 4}px; padding:6px 18px; border-radius:20px; font-family:'Manrope',sans-serif; font-weight:800; font-size:28px; letter-spacing:0.06em; }
  #brand { left:${side}px; top:${top - 4}px; padding:6px 18px; border-radius:20px; background:rgba(11,11,12,0.78); font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:28px; letter-spacing:0.14em; color:${K.fg}; }
  #brand b { color:${K.acc}; }
  #aitag { left:${side}px; top:${top + 52}px; z-index:50; padding:4px 14px; border-radius:16px; background:rgba(11,11,12,0.78); border:1px solid #8E8C86; font-family:'Manrope',sans-serif; font-weight:800; font-size:20px; letter-spacing:0.08em; color:#E6E4DD; }
  #capBg { left:60px; top:${capY}px; width:960px; height:${capH}px; border-radius:32px; ${K.capBg}; }
  #cap { left:90px; top:${capY}px; width:900px; height:${capH}px; display:flex; align-items:center; justify-content:center; text-align:center; font-family:'Manrope',sans-serif; font-weight:800; font-size:${K.capPx}px; line-height:1.18; color:${K.capFg};${K.capWrap} }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-duration="${total}" data-fps="30" data-width="1080" data-height="1920">
  <div id="shots" class="a" style="left:0;top:0;width:1080px;height:1920px;z-index:0"></div>
  <div id="brand" class="a">WORK <b>REWIRED</b></div>
  ${aiTag ? '<div id="aitag" class="a">AI-ASSISTED</div>' : ''}
  <div id="illus" class="a badge" style="background:rgba(11,11,12,0.78);color:#E6E4DD;border:2px solid #8E8C86">Illustration</div>
  <div id="realb" class="a badge" style="background:${K.acc};color:${K.dark}">REAL OUTPUT</div>
  <div id="capBg" class="a"></div>
  <div id="cap" class="a"></div>
  ${pics.length ? `<div id="media" style="display:none">${pics.map((p) => `<img id="${p.id}" src="${p.path}" alt="" />`).join('')}</div>` : ''}
</div>
<script>
(function () {
  var V = window.VideoScene, P = V.prog, L = V.lerp, E = V.ease;
  var D = ${data};
  var TR = ${SHOT_TRANSITION_SEC}, NS = 'http://www.w3.org/2000/svg';
  var ICON = {
    cloud: 'M30 74 H72 A17 17 0 0 0 72 40 A23 23 0 0 0 29 36 A19 19 0 0 0 30 74 Z',
    pc: 'M14 18 H86 V66 H14 Z M50 66 V80 M32 82 H68',
    coin: 'M16 50 A34 34 0 1 0 84 50 A34 34 0 1 0 16 50 Z M60 39 C56 32 42 32 41 40 C40 48 60 46 60 56 C60 65 44 66 39 59 M50 28 V72',
    lock: 'M26 46 H74 V84 H26 Z M36 46 V36 A14 14 0 0 1 64 36 V46',
    wifi_off: 'M18 44 A44 44 0 0 1 82 44 M29 56 A29 29 0 0 1 71 56 M40 67 A14 14 0 0 1 60 67 M50 79 V80 M18 16 L82 84',
    mic: 'M38 26 A12 12 0 0 1 62 26 V44 A12 12 0 0 1 38 44 Z M26 44 A24 24 0 0 0 74 44 M50 68 V84 M38 86 H62',
    speaker: 'M16 40 H32 L52 24 V76 L32 60 H16 Z M64 38 A16 16 0 0 1 64 62 M72 28 A30 30 0 0 1 72 72',
    check: 'M20 52 L40 72 L80 30',
    cross: 'M26 26 L74 74 M74 26 L26 74',
    download: 'M50 14 V62 M30 44 L50 64 L70 44 M18 82 H82',
    terminal: 'M12 20 H88 V80 H12 Z M26 40 L38 50 L26 60 M46 62 H68',
    chip: 'M28 28 H72 V72 H28 Z M38 16 V28 M50 16 V28 M62 16 V28 M38 72 V84 M50 72 V84 M62 72 V84 M16 38 H28 M16 50 H28 M16 62 H28 M72 38 H84 M72 50 H84 M72 62 H84',
    card: 'M12 26 H88 V76 H12 Z M12 42 H88 M24 62 H44',
    clock: 'M16 50 A34 34 0 1 0 84 50 A34 34 0 1 0 16 50 Z M50 30 V50 L64 60',
    folder: 'M14 28 H40 L48 36 H86 V78 H14 Z',
    sparkle: 'M50 12 L58 42 L88 50 L58 58 L50 88 L42 58 L12 50 L42 42 Z'
  };
  var $ = function (id) { return document.getElementById(id); };
  function mk(tag, cls, text, parent) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; if (parent) parent.appendChild(e); return e; }
  function S(e, o, tr) { o = Math.max(0, Math.min(1, o)); e.style.opacity = o.toFixed(3); e.style.visibility = o <= 0.001 ? 'hidden' : 'visible'; if (tr !== undefined) e.style.transform = tr; }
  function svg(d, size, color, sw) { var s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 100 100'); s.setAttribute('width', size); s.setAttribute('height', size); var p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', color); p.setAttribute('stroke-width', sw || 6); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); s.appendChild(p); s.p = p; return s; }
  function tile(name, size, pal, parent, strike) {
    var t = mk('div', 'tile', '', parent); t.style.width = t.style.height = size + 'px'; t.style.background = pal.card;
    t.appendChild(svg(ICON[name], Math.round(size * 0.7), pal.cardFg, 6));
    var r = { el: t };
    if (strike) { r.sk = svg('M10 90 L90 10', size, '#FF3B30', 9); t.appendChild(r.sk); r.sk.p.setAttribute('stroke-dasharray', '120'); r.sk.p.setAttribute('stroke-dashoffset', '120'); }
    return r;
  }
  function fit(words, maxPx, base) { var L0 = 1; words.forEach(function (w) { L0 = Math.max(L0, w.length); }); return Math.min(base, Math.floor(maxPx / (L0 * 0.6))); }
  function kinetic(words, parent, pal, base) {
    var k = mk('div', 'kw', '', parent); k.style.fontSize = fit(words, ${1080 - 2 * side}, base) + 'px'; k.style.color = pal.fg;
    return words.map(function (w, i) { var s = mk('span', '', w, k); if (i === words.length - 1 && words.length > 1) s.style.color = pal.name === 'lime' || pal.name === 'coral' ? '#FFFFFF' : pal.accent; if (pal.name === 'lime' && i === words.length - 1 && words.length > 1) { s.style.background = '#0B0B0C'; s.style.padding = '0 0.12em'; s.style.borderRadius = '0.12em'; } return s; });
  }

  function uj(u) { return u && !/^[%°]/.test(u) ? ' ' + u : u; }
  function fmt(v, d) { var s = Math.abs(v).toFixed(d), p = s.split('.'), a = p[0], o = ''; while (a.length > 3) { o = ',' + a.slice(-3) + o; a = a.slice(0, -3); } return (v < 0 ? '-' : '') + a + o + (p[1] ? '.' + p[1] : ''); }
  ${ZOOM_JS}
  function hexA(h, a) { return 'rgba(' + parseInt(h.slice(1, 3), 16) + ',' + parseInt(h.slice(3, 5), 16) + ',' + parseInt(h.slice(5, 7), 16) + ',' + a + ')'; }
  ${heroes ? HEROES_JS : ''}

  var root = $('shots'), SH = [], rng = V.rng(${seed});
  D.shots.forEach(function (x, i) {
    var pal = D.pals[x.pal], el = mk('div', 'a shot', '', root);
    el.style.zIndex = String(i + 1); el.style.background = 'linear-gradient(160deg,' + pal.bg + ' 0%,' + pal.bg2 + ' 100%)';
    var b1 = mk('div', 'a blob', '', el), b2 = mk('div', 'a blob', '', el);
    b1.style.background = 'radial-gradient(circle,' + pal.blob + ' 0%, rgba(255,255,255,0) 68%)'; b2.style.background = b1.style.background;
    var cam = mk('div', 'a cam', '', el), r = { x: x, el: el, cam: cam, pal: pal, b1: b1, b2: b2, bx: rng() * 300, by: rng() * 600 };
    var color = function (e, c) { e.style.color = c; return e; };
    var kick = x.tp === 'kinetic' || x.tp === 'hook_result' || x.tp === 'hero' || x.tp === 'stat_counter';
    if (x.h && x.tp !== 'endcard') r.head = color(mk('div', kick ? 'kick' : 'hd', x.h, cam), kick ? pal.sub : pal.fg);
    if (x.tp === 'hook_result') {
      if (x.ic.length) { var ir = mk('div', 'icons', '', cam); r.tiles = x.ic.map(function (n) { return tile(n, x.ic.length > 2 ? 200 : 260, pal, ir, x.st); }); }
      r.words = kinetic(x.w, cam, pal, 230);
    } else if (x.tp === 'kinetic') {
      r.words = kinetic(x.w, cam, pal, 210);
    } else if (x.tp === 'icon_scene') {
      var ir2 = mk('div', 'icons', '', cam); ir2.style.flexWrap = 'wrap'; r.tiles = x.ic.map(function (n) { return tile(n, x.ic.length === 1 ? 340 : x.ic.length === 2 ? 300 : 230, pal, ir2, x.st); });
      if (x.w.length) r.words = kinetic(x.w, cam, pal, 150);
      if (x.it[0]) r.sub = color(mk('div', 'row', x.it[0], cam), pal.sub);
    } else if (x.tp === 'split') {
      r.panels = [0, 1].map(function (k) {
        var p = mk('div', 'panel', '', cam); p.style.height = '${Math.round((stageH - 260) / 2)}px';
        p.style.background = k ? pal.card : 'rgba(0,0,0,0.16)'; p.style.color = k ? pal.cardFg : pal.fg;
        if (x.ic[k]) tile(x.ic[k], 200, pal, p, k === 0 && x.st); mk('div', '', x.it[k] || '', p);
        if (k === 0) { var vs = mk('div', 'vs', 'VS', cam); vs.style.background = pal.fg; vs.style.color = pal.bg; r.vs = vs; }
        return p;
      });
    } else if (x.tp === 'checklist') {
      r.rows = x.it.map(function (it) { var row = color(mk('div', 'row', '', cam), pal.fg), bx = mk('div', 'box', '', row); bx.style.background = pal.card; var c = svg(ICON.check, 84, pal.name === 'lime' ? '#0B0B0C' : pal.accent, 11); c.p.setAttribute('stroke-dasharray', '90'); c.p.setAttribute('stroke-dashoffset', '90'); bx.appendChild(c); mk('div', '', it, row); return { row: row, c: c }; });
    } else if (x.tp === 'voice_compare') {
      r.cards = x.smp.map(function (m) {
        var c = mk('div', 'vc', '', cam); c.style.background = pal.card; c.style.color = pal.cardFg; c.style.border = '4px solid transparent';
        var tp = mk('div', 'top', '', c); mk('div', 'nm', m.name, tp); color(mk('div', 'sb', m.sub, tp), pal.cardFg); var tag = mk('div', 'tag', 'READY', tp);
        var wv = mk('div', 'wv', '', c), bars = m.pk.map(function (p) { var bb = mk('b', '', '', wv); bb.p = p; return bb; });
        return { c: c, tag: tag, wv: wv, bars: bars, m: m };
      });
      if (x.da !== null && x.w.length) r.verdict = kinetic(x.w, cam, pal, 170);
    } else if (x.tp === 'terminal_replay') {
      var tm = mk('div', 'term', '', cam), bar = mk('div', 'bar', '', tm); mk('i', '', '', bar); mk('i', '', '', bar); mk('i', '', '', bar); mk('span', '', 'PowerShell · this PC', bar);
      r.cmd = mk('div', 'tl cmd', '', tm); r.tl = (x.tl || []).map(function (l) { return mk('div', 'tl', l, tm); });
      r.foot = mk('div', 'foot', 'Real run on this PC: ' + x.wall + ' s, network blocked (' + x.net + ' attempts). Replayed faster.', tm);
    } else if (x.tp === 'endcard') {
      r.words = kinetic(x.w.length ? x.w : (x.h ? x.h.split(' ') : []), cam, pal, 190);
      if (x.it[0]) { r.cta = mk('div', 'cta', x.it[0], cam); r.cta.style.background = pal.name === 'lime' ? '#0B0B0C' : pal.accent; r.cta.style.color = pal.name === 'lime' ? '#C6FF00' : pal.bg; }
      if (x.it[1]) r.sub = color(mk('div', 'row', x.it[1], cam), pal.sub);
    } else if (x.tp === 'data_chart') {
      var mxv = 0, hiP = x.ch.hl; x.ch.p.forEach(function (q) { mxv = Math.max(mxv, Math.abs(q[1])); }); mxv = mxv || 1;
      if (x.ch.k === 'bar') {
        var chs = color(mk('div', 'chart', '', cam), pal.sub);
        r.cb = x.ch.p.map(function (q, j) { var col = mk('div', 'col', '', chs), v = color(mk('div', 'val', '', col), j === hiP ? pal.accent : pal.fg), bb = mk('div', 'cbar', '', col); bb.style.background = j === hiP ? pal.accent : hexA(pal.fg, 0.5); color(mk('div', 'lab', q[0], col), pal.sub); return { v: v, b: bb, val: q[1], h: Math.max(10, Math.round(400 * Math.abs(q[1]) / mxv)) }; });
      } else {
        var lc = mk('div', '', '', cam), W2 = ${1080 - 2 * side - 40}, H2 = 420, np = x.ch.p.length, sv = document.createElementNS(NS, 'svg');
        sv.setAttribute('viewBox', '0 0 ' + W2 + ' ' + H2); sv.setAttribute('width', W2); sv.setAttribute('height', H2); lc.appendChild(sv);
        var lp = x.ch.p.map(function (q, j) { return [40 + j * (W2 - 80) / Math.max(1, np - 1), H2 - 30 - (H2 - 90) * Math.abs(q[1]) / mxv]; });
        var pl = document.createElementNS(NS, 'polyline'); pl.setAttribute('points', lp.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ')); pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', pal.accent); pl.setAttribute('stroke-width', '12'); pl.setAttribute('stroke-linecap', 'round'); pl.setAttribute('stroke-linejoin', 'round'); sv.appendChild(pl);
        r.plen = 0; for (var j2 = 1; j2 < lp.length; j2++) r.plen += Math.hypot(lp[j2][0] - lp[j2 - 1][0], lp[j2][1] - lp[j2 - 1][1]);
        pl.setAttribute('stroke-dasharray', r.plen.toFixed(1)); r.pl = pl;
        r.dots = lp.map(function (p, j) { var c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', p[0].toFixed(1)); c.setAttribute('cy', p[1].toFixed(1)); c.setAttribute('r', '0'); c.setAttribute('fill', j === hiP ? pal.accent : pal.fg); sv.appendChild(c); return c; });
        var lr = mk('div', 'lrow', '', cam); x.ch.p.forEach(function (q, j) { color(mk('div', 'lab', q[0] + ': ' + fmt(q[1], x.ch.d) + uj(x.ch.u), lr), j === hiP ? pal.accent : pal.sub); });
      }
      r.src = color(mk('div', 'src', 'Source: ' + x.ch.sl, cam), pal.sub);
    } else if (x.tp === 'stat_counter') {
      var stw = color(mk('div', 'stat', '', cam), pal.fg); stw.style.fontSize = x.sc.fs + 'px';
      if (x.sc.pre) color(mk('small', '', x.sc.pre, stw), pal.sub);
      r.num = color(mk('span', '', fmt(x.sc.f0, x.sc.d), stw), pal.accent);
      if (x.sc.u) color(mk('small', '', x.sc.u, stw), pal.sub);
      r.src = color(mk('div', 'src', 'Source: ' + x.sc.sl, cam), pal.sub);
    } else if (x.tp === 'receipt_card') {
      var rc = mk('div', 'rcpt', '', cam); rc.style.background = pal.card; rc.style.color = pal.cardFg;
      r.rl = x.rw.map(function (q) { var ln = mk('div', 'ln', '', rc); mk('span', '', q[0], ln); mk('i', '', '', ln); color(mk('b', '', q[1], ln), pal.accent); return ln; });
      r.src = color(mk('div', 'src', 'Sources: ' + x.sl, cam), pal.sub);
    } else if (x.tp === 'verdict_matrix') {
      var gx = color(mk('div', 'mx', '', cam), pal.fg); mk('div', '', '', gx);
      x.mx.c.forEach(function (c) { var hc = mk('div', 'chd', c, gx); hc.style.background = pal.card; hc.style.color = pal.cardFg; });
      r.mr = x.mx.r.map(function (q) { var lab = mk('div', '', q[0], gx); return { lab: lab, cells: [q[1], q[2]].map(function (m) { var c = mk('div', 'cell', '', gx); c.appendChild(svg(m === 'yes' ? ICON.check : m === 'no' ? ICON.cross : 'M26 50 H74', 92, m === 'yes' ? pal.accent : m === 'no' ? '#FF3B30' : pal.sub, 11)); return c; }) }; });
    } else if (x.tp === 'code_view') {
      var cv = mk('div', 'term', '', cam), cbar = mk('div', 'bar', '', cv); mk('i', '', '', cbar); mk('i', '', '', cbar); mk('i', '', '', cbar); mk('span', '', x.cd.name${audience ? '' : " + ' · sha256 ' + x.cd.sha"}, cbar);
      r.cl = x.cd.l.map(function (l, j) { var ln = mk('div', 'cln', '', cv); ln.style.fontSize = x.cd.fs + 'px'; mk('span', 'no', String(j + 1), ln); mk('span', '', l, ln); return ln; });
      mk('div', 'foot', 'Real code from the hashed file, not a mock-up.', cv);
    } else if (x.tp === 'screen_capture' || x.tp === 'image') {
      var fr = mk('div', x.md.cap ? 'term shotimg' : 'shotimg', '', cam);
      if (x.md.cap) { var ib = mk('div', 'bar', '', fr); mk('i', '', '', ib); mk('i', '', '', ib); mk('i', '', '', ib); ${audience ? '' : "mk('span', '', 'sha256 ' + x.md.sha, ib); "}}
      var vw = mk('div', 'vw', '', fr), im = $(x.md.id); if (im.parentNode && im.parentNode.id !== 'media') im = im.cloneNode(false); vw.appendChild(im);
      // the whole picture at its own aspect ratio (never cropped to the frame); a narrow picture is centred in a frame wide enough for its title bar
      var ar = x.md.ph / x.md.pw, pH = Math.min(${VW_MAX_H}, ${1080 - 2 * PIC_SIDE - 4} * ar), pW = pH / ar, fW = Math.max(pW, x.md.cap ? 560 : 0);
      fr.style.width = Math.round(fW + (x.md.cap ? 4 : 0)) + 'px'; vw.style.height = Math.round(pH) + 'px';
      im.style.left = Math.round((fW - pW) / 2) + 'px'; im.style.width = Math.round(pW) + 'px'; im.style.height = Math.round(pH) + 'px';
      im.style.transformOrigin = '0 0'; r.img = im;
      if (x.md.cr) { r.src = color(mk('div', 'credit', x.md.cr, cam), pal.sub); r.src.style.textAlign = 'center'; }
    } else if (x.tp === 'hero') {
      if (x.hr.code.length) { var hc2 = mk('div', 'term', '', cam); hc2.style.flex = 'none'; r.hcl = x.hr.code.map(function (l) { var ln = mk('div', 'cln', '', hc2); ln.style.fontSize = '30px'; mk('span', '', l, ln); return ln; }); }
      var hcv = mk('canvas', 'heroc', '', cam); hcv.width = ${1080 - 2 * side}; hcv.height = x.hr.code.length ? (x.hr.txt && x.hr.id !== 'particle_assemble' ? ${HERO_CODE_TEXT_H} : ${Math.max(300, Math.min(800, stageH - 180) - 230)}) : x.hr.id === 'code_swarm' ? ${Math.max(560, Math.min(1000, stageH - 120))} : ${Math.max(420, Math.min(800, stageH - 180))};
      r.hero = x.hr.id === 'particle_assemble' ? heroParticles(hcv, x.hr.txt || x.h, pal, rng) : x.hr.id === 'code_swarm' ? heroSwarm(hcv, x.hr.txt || x.h, pal, rng) : x.hr.id === 'wireframe_globe' ? heroGlobe(hcv, pal) : heroCode(hcv, pal);
      if (x.hr.id !== 'particle_assemble' && x.hr.id !== 'code_swarm' && x.hr.txt) r.words = kinetic(x.hr.txt.split(' '), cam, pal, 150);
    }
    SH.push(r);
  });

  function camT(cam, k) {
    var e = E.inOutCubic(k);
    if (cam === 'push_in') return 'scale(' + L(1, 1.07, e).toFixed(4) + ')';
    if (cam === 'pull_out') return 'scale(' + L(1.09, 1, e).toFixed(4) + ')';
    if (cam === 'pan_left') return 'translateX(' + L(36, -36, e).toFixed(1) + 'px)';
    if (cam === 'pan_right') return 'translateX(' + L(-36, 36, e).toFixed(1) + 'px)';
    if (cam === 'tilt_up') return 'translateY(' + L(40, -40, e).toFixed(1) + 'px)';
    return 'scale(' + L(1, ${STILL_DRIFT}, e).toFixed(4) + ')';
  }
  function drawShot(r, i, t) {
    var x = r.x, next = D.shots[i + 1], first = i === 0;
    if (t < x.s || (next && t >= next.s + TR)) { S(r.el, 0); return false; }
    // A7 01b4: fade/zoom go through the background (out by 40% of TR, then in) so two shots' text never sits on top of each other
    var thru = x.tr === 'fade' || x.tr === 'zoom', p = first ? 1 : E.outCubic(thru ? P(t, x.s + TR * 0.4, TR * 0.6) : P(t, x.s, TR)), lt = t - x.s, dur = x.e - x.s;
    r.el.style.opacity = '1'; r.el.style.visibility = 'visible'; r.el.style.clipPath = 'none'; r.el.style.transform = 'none';
    if (x.tr === 'up') r.el.style.transform = 'translateY(' + ((1 - p) * 1920).toFixed(1) + 'px)';
    else if (x.tr === 'wipe') r.el.style.clipPath = 'inset(' + ((1 - p) * 100).toFixed(2) + '% 0 0 0)';
    else if (x.tr === 'zoom') { r.el.style.opacity = p.toFixed(3); r.el.style.transform = 'scale(' + L(0.86, 1, p).toFixed(4) + ')'; }
    else r.el.style.opacity = p.toFixed(3);
    if (next && t >= next.s && (next.tr === 'fade' || next.tr === 'zoom')) r.el.style.opacity = (Number(r.el.style.opacity) * (1 - P(t, next.s, TR * 0.4))).toFixed(3);
    var k = P(t, x.s, dur + TR);
    ${band ? "var ct = camT(x.cam, k); r.cam.style.transform = r.fit < 1 ? 'scale(' + r.fit + ')' + (ct === 'none' ? '' : ' ' + ct) : ct;" : 'r.cam.style.transform = camT(x.cam, k);'}
    r.b1.style.transform = 'translate(' + (L(-260, -120, k) + r.bx * 0.2).toFixed(1) + 'px,' + (L(-200, -80, k) + r.by * 0.3).toFixed(1) + 'px)';
    r.b2.style.transform = 'translate(' + (L(560, 420, k) - r.bx * 0.2).toFixed(1) + 'px,' + (L(1300, 1180, k) - r.by * 0.2).toFixed(1) + 'px)';
    if (r.head) S(r.head, first ? 1 : P(lt, 0.05, 0.25), 'translateY(' + L(24, 0, E.outCubic(first ? 1 : P(lt, 0.05, 0.35))).toFixed(1) + 'px)');
    if (r.words) { var span = Math.max(0.3, Math.min(dur * 0.55, 0.28 * r.words.length)); r.words.forEach(function (w, j) { var a = 0.12 + j * span / r.words.length, q = first ? Math.max(0.9, P(lt, j * 0.05, 0.25)) : P(lt, a, 0.22); S(w, q, 'scale(' + L(0.55, 1, E.outBack(q)).toFixed(3) + ') translateY(' + L(30, 0, q).toFixed(1) + 'px)'); }); }
    if (r.tiles) r.tiles.forEach(function (tl, j) { var q = first ? Math.max(0.9, P(lt, 0, 0.2)) : P(lt, 0.1 + j * 0.16, 0.3); S(tl.el, q, 'scale(' + L(0.4, 1, E.outBack(q)).toFixed(3) + ') translateY(' + (Math.sin((lt + j) * 2.2) * 8).toFixed(1) + 'px)'); if (tl.sk) tl.sk.p.setAttribute('stroke-dashoffset', String(Math.round(120 * (1 - E.outCubic(P(lt, 0.6 + j * 0.15, 0.35)))))); });
    if (r.sub) S(r.sub, P(lt, 0.5, 0.3));
    if (r.panels) { r.panels.forEach(function (pn, j) { var q = P(lt, 0.1 + j * 0.55, 0.3); S(pn, q, 'translateX(' + L(j ? 120 : -120, 0, E.outCubic(q)).toFixed(1) + 'px)'); var sk = pn.querySelector('svg + svg'); if (sk) sk.firstChild.setAttribute('stroke-dashoffset', String(Math.round(120 * (1 - E.outCubic(P(lt, 0.45, 0.3)))))); }); S(r.vs, P(lt, 0.4, 0.2), 'scale(' + L(0.3, 1, E.outBack(P(lt, 0.4, 0.3))).toFixed(3) + ')'); }
    if (r.rows) { var gap = Math.min(0.7, (dur - 0.6) / Math.max(1, r.rows.length)); r.rows.forEach(function (rw, j) { var a = 0.15 + j * gap; S(rw.row, P(lt, a, 0.22), 'translateX(' + L(-80, 0, E.outCubic(P(lt, a, 0.3))).toFixed(1) + 'px)'); rw.c.p.setAttribute('stroke-dashoffset', String(Math.round(90 * (1 - P(lt, a + 0.3, 0.25))))); }); }
    if (r.cards) {
      // the playing card takes over the frame (accent fill, tall live waveform); after the last sample the verdict words
      var hotBg = r.pal.name === 'lime' ? '#0B0B0C' : r.pal.accent, hotFg = r.pal.name === 'lime' ? '#C6FF00' : r.pal.bg;
      var vd = x.da !== null && t >= x.da ? E.outCubic(P(t, x.da, 0.3)) : 0;
      r.cards.forEach(function (cd, j) {
        var m = cd.m, q = P(lt, 0.1 + j * 0.18, 0.3), on = t >= m.t && t < m.t + m.d, done = t >= m.t + m.d, ph = P(t, m.t, m.d);
        var grow = on ? E.outCubic(P(t, m.t, 0.25)) : 0, H = Math.round(L(done ? 56 : 110, 330, grow));
        S(cd.c, q * (1 - vd), 'scale(' + L(1, 1.04, grow).toFixed(3) + ') translateY(' + (L(40, 0, E.outCubic(q)) - vd * 90).toFixed(1) + 'px)');
        cd.c.style.background = on ? hotBg : r.pal.card; cd.c.style.color = on ? hotFg : r.pal.cardFg;
        cd.c.style.display = vd >= 1 ? 'none' : 'flex';
        var txt = on ? 'PLAYING' : done ? 'PLAYED' : 'READY'; if (cd.tag.textContent !== txt) cd.tag.textContent = txt;
        cd.tag.style.background = on ? hotFg : 'rgba(0,0,0,0.12)'; cd.tag.style.color = on ? hotBg : r.pal.cardFg;
        cd.wv.style.height = H + 'px';
        cd.bars.forEach(function (bb, k2) { var lit = (on || done) && k2 / cd.bars.length <= ph; bb.style.height = Math.max(6, Math.round(bb.p * H * 0.96)) + 'px'; bb.style.background = on ? (lit ? hotFg : 'rgba(255,255,255,0.28)') : lit ? hotBg : 'rgba(127,127,127,0.45)'; });
      });
      if (r.verdict) r.verdict.forEach(function (w, j) { var q2 = P(t, x.da + 0.1 + j * 0.12, 0.22); S(w, q2, 'scale(' + L(0.55, 1, E.outBack(q2)).toFixed(3) + ')'); });
    }
    if (r.cmd) {
      var full = x.cmd, n = Math.max(0, Math.min(full.length, Math.floor((lt - 0.2) * 70))); r.cmd.textContent = full.slice(0, n) + (n < full.length && lt >= 0.2 ? '_' : '');
      var c0 = 0.2 + full.length / 70 + 0.25, step = Math.max(0.35, (dur - c0 - 0.6) / Math.max(1, r.tl.length));
      r.tl.forEach(function (l, k3) { S(l, P(lt, c0 + k3 * step, 0.12), 'translateY(' + L(14, 0, P(lt, c0 + k3 * step, 0.2)).toFixed(1) + 'px)'); });
      S(r.foot, P(lt, c0, 0.3));
    }
    if (r.cta) S(r.cta, P(lt, 0.55, 0.25), 'scale(' + (1 + 0.04 * Math.sin(lt * 5)).toFixed(3) + ')');
    if (r.cb) r.cb.forEach(function (c, j) { var q = first ? Math.max(0.9, E.outCubic(P(lt, 0, 0.4))) : E.outCubic(P(lt, 0.2 + j * 0.15, 0.6)), tx = fmt(c.val * q, x.ch.d) + uj(x.ch.u); c.b.style.height = Math.round(c.h * q) + 'px'; if (c.v.textContent !== tx) c.v.textContent = tx; S(c.v, q > 0.02 ? 1 : 0); });
    if (r.pl) { var ql = first ? 1 : E.outCubic(P(lt, 0.2, 1.1)); r.pl.setAttribute('stroke-dashoffset', (r.plen * (1 - ql)).toFixed(1)); r.dots.forEach(function (d, j) { var qd = first ? 1 : P(lt, 0.2 + 1.1 * j / Math.max(1, r.dots.length - 1), 0.2); d.setAttribute('r', Math.max(0, 16 * E.outBack(qd)).toFixed(1)); }); }
    if (r.num) { var qs = first ? Math.max(0.9, E.outCubic(P(lt, 0, 1.2))) : E.outCubic(P(lt, 0.15, 1.2)), ns = fmt(x.sc.f0 + (x.sc.v - x.sc.f0) * qs, x.sc.d); if (r.num.textContent !== ns) r.num.textContent = ns; }
    if (r.src) S(r.src, first ? 1 : P(lt, 0.4, 0.3));
    if (r.rl) r.rl.forEach(function (ln, j) { var a = 0.2 + j * 0.35; S(ln, first ? 1 : P(lt, a, 0.2), 'translateY(' + L(20, 0, first ? 1 : E.outCubic(P(lt, a, 0.3))).toFixed(1) + 'px)'); });
    if (r.mr) r.mr.forEach(function (row, j) { var a = 0.3 + j * 0.45; S(row.lab, first ? 1 : P(lt, a, 0.2)); row.cells.forEach(function (c, k) { var q = first ? 1 : P(lt, a + 0.15 + k * 0.12, 0.25); S(c, q, 'scale(' + L(0.3, 1, E.outBack(q)).toFixed(3) + ')'); }); });
    if (r.cl) {
      r.cl.forEach(function (ln, j) { S(ln, first ? 1 : P(lt, 0.15 + j * 0.09, 0.12)); });
      var h0 = 0.45 + r.cl.length * 0.09, hs = Math.max(0.5, (dur - h0 - 0.3) / Math.max(1, x.cd.hl.length));
      x.cd.hl.forEach(function (h, k) { var lit = lt >= h0 + k * hs, ln = r.cl[h]; if (!ln) return; ln.style.background = lit ? hexA(r.pal.accent, 0.18) : 'transparent'; ln.style.boxShadow = lit ? 'inset 8px 0 0 ' + r.pal.accent : 'none'; });
    }
    if (r.img) { var zz = L(1, x.md.z, E.inOutCubic(P(t, x.s, dur + TR))); r.img.style.transform = 'translate(' + (zoomAt(x.md.fx, zz) * 100).toFixed(3) + '%,' + (zoomAt(x.md.fy, zz) * 100).toFixed(3) + '%) scale(' + zz.toFixed(4) + ')'; }
    if (r.hcl) r.hcl.forEach(function (ln, k) { var lit = lt + (first ? 1.2 : 0) >= 0.35 + k * 0.6; ln.style.background = lit ? hexA(r.pal.accent, 0.18) : 'transparent'; ln.style.boxShadow = lit ? 'inset 8px 0 0 ' + r.pal.accent : 'none'; });
    if (r.hero) r.hero(lt, first);
    return true;
  }

  var capEl = $('cap'), capBg = $('capBg'), illus = $('illus'), realb = $('realb'), lastCap = '';
  ${fitJs}
  VideoScene.define({
    duration: ${total}, fps: 30, width: 1080, height: 1920,
    render: function (t) {
      ${band ? 'if (!FITTED) fitAll();' : ''}
      var il = 0, rl = 0;
      SH.forEach(function (r, i) { if (drawShot(r, i, t) && t >= r.x.s && t < r.x.e) { if (r.x.il) il = 1; if (r.x.real) rl = 1; } });
      S(illus, il); S(realb, rl);
      var txt = '', co = 0;
      D.cc.forEach(function (c) { if (t >= c.s && t < c.e) { txt = c.text; co = Math.min(P(t, c.s, 0.08), 1 - P(t, c.e - 0.08, 0.08)); } });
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
  const media = [...new Set(inserts.map((m) => m.voice))].map((v) => ({ path: assetName(v), content: outById.get(v)!.wav.toString('base64'), encoding: 'base64' as const }));
  const filesSha256: Record<string, string> = { 'index.html': sha256Hex(html), 'audio.json': sha256Hex(audioJson) };
  for (const m of media) filesSha256[m.path] = outById.get(inserts.find((x) => assetName(x.voice) === m.path)!.voice)!.sha256;
  for (const p of pics) filesSha256[p.path] = p.m.sha256;
  /** A7 P1: visual changes inside a typed primitive (the same times the page animates them). */
  const primitiveEvents = (x: S): number[] => {
    const sh = x.shot, d = x.e - x.s;
    if (sh.rows) return sh.rows.map((_, j) => r3(x.s + 0.2 + j * 0.35));
    if (sh.matrix) return sh.matrix.rows.map((_, j) => r3(x.s + 0.3 + j * 0.45));
    if (sh.chart) return sh.chart.kind === 'bar' ? sh.chart.points.map((_, j) => r3(x.s + 0.2 + j * 0.15)) : [r3(x.s + 0.2), r3(x.s + 1.3)];
    if (sh.stat) return [r3(x.s + 0.15), r3(x.s + 1.35)];
    if (sh.code) { const h0 = 0.45 + sh.code.lines.length * 0.09, hs = Math.max(0.5, (d - h0 - 0.3) / Math.max(1, sh.code.highlight.length)); return [r3(x.s + 0.15), ...sh.code.highlight.map((_, k) => r3(x.s + h0 + k * hs))]; }
    // the opening shot starts 0.4 s into its own timeline (the same offset as its swoosh)
    if (sh.hero) return sh.hero.id === 'code_to_motion' ? HERO_CODE_LINES.map((_, k) => r3(x.s + 0.35 + k * 0.6)) : sh.hero.id === 'code_swarm' ? [r3(x.s + 0.2), r3(x.s + SWARM_MORPH_AT - (x.s === 0 ? 0.4 : 0) + 0.3)] : [r3(x.s + 0.2), r3(x.s + 1.2)];
    return [];
  };
  const shotLineage: ShotLineage[] = shots.map((x) => {
    const sh = x.shot, real = REAL_TYPES.has(sh.type) || sh.type === 'screen_capture', proof = PROOF_TYPES.has(sh.type), picture = PICTURE_TYPES.has(sh.type);
    return {
      beatId: x.beatId, s: x.s, e: x.e, type: sh.type, camera: sh.camera, palette: pals[x.pal]!.name, transition: x.tr,
      words: shotWords(sh),
      icons: sh.icons.length, textOnly: TEXT_CARD_TYPES.has(sh.type) || (!proof && !picture && !sh.icons.length), proof, illustration: sh.illustration && !real,
      ...(picture ? { picture: true } : {}),
      events: [...x.smp.map((m) => m.t), ...(doneAt(x) !== null ? [doneAt(x)!] : []), ...primitiveEvents(x)],
    };
  });
  return {
    files: [{ path: 'index.html', content: html }, { path: 'audio.json', content: audioJson }, ...media, ...pics.map((p) => ({ path: p.path, content: p.m.bytes.toString('base64'), encoding: 'base64' as const }))],
    lineage: {
      schema: 'wr.scene-lineage/1',
      compiler: SHOT_COMPILER_VERSION,
      ...speakerLineage(b.voice.speaker),
      bundleSha256: sha256Hex(canonicalJson(b)),
      totalSec: total,
      beats: b.beats.map((x, i) => ({ id: x.id, startSec: times[i]!.s, endSec: times[i]!.e, template: x.shots ? 'shots' : (x.layout?.template ?? 'card'), illustration: (x.shots ?? []).some((s) => s.illustration && !REAL_TYPES.has(s.type)) })),
      voiceLines: voiceLines.map(({ beatId, t }) => ({ beatId, t })),
      fitIssues,
      timing: { source: measured ? 'MEASURED_TTS' : 'PLANNED', retimed, ...(shotRetimed.length ? { shotRetimed } : {}) },
      filesSha256,
      shots: shotLineage,
      captions: cc,
      voiceInserts: inserts.map((m) => ({ t: m.t, voice: m.voice, durSec: r3(m.dur), src: assetName(m.voice) })),
      ...(heroes ? { heroSource: { file: HEROES_FILE, sha256: HEROES_SHA256 } } : {}),
      capture: cap ? { captureSha256: cap.captureSha256, outputs: cap.outputs.map((o) => ({ voice: o.voice, sha256: o.sha256, durationSec: o.durationSec })) } : null,
      ...(opts.style?.brand || band ? { style: { brand: !!brand, captionBand: band ? { top: capY, bottom: capY + capH } : null, stageH, fit: band ? ('PER_SHOT' as const) : ('NONE' as const) } } : {}),
    },
  };
}
