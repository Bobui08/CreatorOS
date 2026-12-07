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
import { canonicalJson, sha256Hex, type CreativeBundle, type Shot } from '@wr/contracts';
import { captionChunks, estSpeechSec, jsLiteral, LUMREELS_MUSIC_STYLES, VOICE_OFFSET_SEC, VOICE_TAIL_SEC, type CompiledScene, type SceneFitIssue } from './scene-compiler.ts';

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
/** Palette cycle with no equal neighbours (also across the wrap). */
const PALETTE_ORDER = [0, 1, 2, 3, 1, 4, 2, 1, 3, 4] as const;
const TRANSITIONS = ['up', 'wipe', 'zoom', 'fade'] as const;
/** Shots that show recorded data (never an illustration). */
const REAL_TYPES = new Set(['voice_compare', 'terminal_replay']);
const TEXT_ONLY_TYPES = new Set(['kinetic', 'checklist', 'endcard']);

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
  words: number; icons: number; textOnly: boolean; proof: boolean; illustration: boolean;
  /** Visual changes inside the shot (voice_compare: each real sample start, then the verdict words). */
  events: number[];
}

export function compileShotScene(b: CreativeBundle, opts: { measuredVoiceSec?: Record<string, number>; capture?: SceneCapture } = {}): CompiledScene {
  const cap = opts.capture ?? null;
  const needsCapture = b.beats.some((x) => x.shots?.some((s) => REAL_TYPES.has(s.type))) || (b.voiceSamples?.length ?? 0) > 0;
  if (needsCapture && !cap) throw new Error('voice_compare / terminal_replay / voiceSamples need a recorded DEMO_CAPTURE');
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

  const lineByBeat = new Map<string, string>();
  for (const l of b.voice.lines) lineByBeat.set(l.beatId, [lineByBeat.get(l.beatId), l.text].filter(Boolean).join(' '));
  const measured = opts.measuredVoiceSec ?? null;
  const retimed: CompiledScene['lineage']['timing']['retimed'] = [];
  const fitIssues: SceneFitIssue[] = [];
  let at = 0;
  const times = b.beats.map((x) => {
    const planned = r3(x.endSec - x.startSec);
    const v = measured?.[x.id];
    if (measured && v !== undefined && !(Number.isFinite(v) && v >= 0 && v < 60)) throw new Error(`measured voice length for ${x.id} is invalid`);
    const text = lineByBeat.get(x.id);
    const speech = v ?? (text ? estSpeechSec(text) : 0);
    const smp = samplesByBeat.get(x.id) ?? [];
    const sampleSec = smp.length ? SAMPLE_LEAD_SEC + smp.reduce((n, s) => n + s.dur + SAMPLE_GAP_SEC, 0) : 0;
    const need = Math.ceil((VOICE_OFFSET_SEC + speech + sampleSec + (text || smp.length ? VOICE_TAIL_SEC : 0)) * 10) / 10;
    let sec = planned;
    if (measured) {
      sec = r3(Math.max(planned, need));
      if (sec !== planned) retimed.push({ beatId: x.id, plannedSec: planned, sec, voiceSec: r3(v ?? 0) });
    } else if (need > planned + 0.05) fitIssues.push({ beatId: x.id, estSec: r3(need), availSec: planned });
    const t = measured ? { s: r3(at), e: r3(at + sec) } : { s: x.startSec, e: x.endSec };
    at += sec;
    return { ...t, planned, speech };
  });
  const total = measured ? r3(at) : b.beats[b.beats.length - 1]!.endSec;

  // ---- shots (absolute times), samples, captions ----
  type S = { beatId: string; s: number; e: number; shot: Shot; pal: number; tr: string; smp: Array<{ t: number; d: number; name: string; sub: string; pk: number[] }> };
  const shots: S[] = [];
  const inserts: Array<{ t: number; voice: string; dur: number }> = [];
  const cc: Array<{ s: number; e: number; text: string }> = [];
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
    const narrEnd = smp.length ? Math.min(e, s + VOICE_OFFSET_SEC + speech + 0.2) : e;
    cc.push(...easeCaptions(captionChunks(narr, s, narrEnd, measured?.[x.id]), Math.max(narrEnd, e - 0.05)));
    list.forEach((sh, j) => {
      const s0 = r3(s + sh.at * k);
      const e0 = j + 1 < list.length ? r3(s + list[j + 1]!.at * k) : e;
      shots.push({ beatId: x.id, s: s0, e: e0, shot: sh, pal: 0, tr: '', smp: sh.type === 'voice_compare' ? beatSamples : [] });
    });
  }
  shots.forEach((x, i) => {
    let p: number = PALETTE_ORDER[i % PALETTE_ORDER.length]!;
    if (i > 0 && p === shots[i - 1]!.pal) p = PALETTE_ORDER[(i + 1) % PALETTE_ORDER.length]!;
    x.pal = p;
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
  }
  // never an effect on top of a real voice sample (it must be heard as recorded)
  const quiet = (t: number) => inserts.some((m) => t > m.t - 0.25 && t < m.t + m.dur + 0.1);
  const sfxOut = sfx.filter((x) => x.t < total - 0.3 && !quiet(x.t)).sort((a, c) => a.t - c.t).filter((x, i, all) => i === 0 || x.t - all[i - 1]!.t >= 0.2);
  const voiceLines = b.beats.flatMap((x, i) => {
    const text = lineByBeat.get(x.id);
    return text ? [{ beatId: x.id, t: r3(times[i]!.s + VOICE_OFFSET_SEC), text }] : [];
  });
  const style = (LUMREELS_MUSIC_STYLES as readonly string[]).includes(b.music.style) ? b.music.style : 'chill';
  const seed = parseInt(sha256Hex(canonicalJson(b)).slice(0, 6), 16);
  const assetName = (v: string) => `assets/sample-${v.replace(/_/g, '-')}.wav`;
  const audio = {
    music: { style, gain: Math.max(-24, Math.min(-8, Math.round(-24 + 20 * b.music.gain))), seed },
    sfx: sfxOut,
    voice: { speaker: b.voice.speaker, engine: 'kokoro', lines: voiceLines.map(({ t, text }) => ({ t, text })) },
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
  const capY = 1920 - Math.max(sz.bottomPx, 320) - 40;
  const stageTop = top + 110, stageH = capY - 30 - stageTop;
  const side = Math.max(sz.sidePx, 70);
  const pageShots = shots.map((x) => {
    const sh = x.shot, real = REAL_TYPES.has(sh.type);
    return {
      s: x.s, e: x.e, tp: sh.type, h: sh.heading, w: sh.words, it: sh.items, ic: sh.icons, st: sh.strike, cam: sh.camera,
      il: sh.illustration && !real, real, pal: x.pal, tr: x.tr, smp: x.smp,
      ...(sh.type === 'terminal_replay' && cap ? { cmd: '> ' + cap.command, tl: cap.transcript.map((l) => l.text), wall: cap.wallSec, net: cap.networkAttempts } : {}),
      da: doneAt(x),
    };
  });
  const data = jsLiteral({ total, shots: pageShots, cc, pals: PALETTES.map((p) => ({ ...p })) });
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
  html, body { margin:0; width:1080px; height:1920px; overflow:hidden; background:#111319; }
  #root { position:relative; width:1080px; height:1920px; overflow:hidden; background:#111319; }
  .a { position:absolute; }
  .shot { left:0; top:0; width:1080px; height:1920px; overflow:hidden; visibility:hidden; }
  .blob { border-radius:50%; width:900px; height:900px; opacity:0.22; }
  .cam { left:${side}px; top:${stageTop}px; width:${1080 - 2 * side}px; height:${stageH}px; display:flex; flex-direction:column; justify-content:center; align-items:stretch; gap:36px; transform-origin:50% 50%; }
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
  .tl.cmd { color:#C6FF00; }
  .foot { padding:16px 30px 26px; font-family:'Manrope',sans-serif; font-weight:800; font-size:34px; color:#9AA0AE; }
  .cta { align-self:flex-start; border-radius:999px; padding:22px 44px; font-family:'Manrope',sans-serif; font-weight:800; font-size:52px; }
  #brand, .badge, #capBg, #cap { z-index:50; }
  .badge { right:${side}px; top:${top - 4}px; padding:6px 18px; border-radius:20px; font-family:'Manrope',sans-serif; font-weight:800; font-size:28px; letter-spacing:0.06em; }
  #brand { left:${side}px; top:${top - 4}px; padding:6px 18px; border-radius:20px; background:rgba(11,11,12,0.78); font-family:'Space Grotesk',sans-serif; font-weight:700; font-size:28px; letter-spacing:0.14em; color:#F4F2EC; }
  #brand b { color:#C6FF00; }
  #capBg { left:60px; top:${capY}px; width:960px; height:180px; border-radius:32px; background:rgba(11,11,12,0.86); }
  #cap { left:90px; top:${capY}px; width:900px; height:180px; display:flex; align-items:center; justify-content:center; text-align:center; font-family:'Manrope',sans-serif; font-weight:800; font-size:54px; line-height:1.18; color:#FFFFFF; }
</style>
</head>
<body>
<div id="root" data-composition-id="main" data-duration="${total}" data-fps="30" data-width="1080" data-height="1920">
  <div id="shots" class="a" style="left:0;top:0;width:1080px;height:1920px;z-index:0"></div>
  <div id="brand" class="a">WORK <b>REWIRED</b></div>
  <div id="illus" class="a badge" style="background:rgba(11,11,12,0.78);color:#E6E4DD;border:2px solid #8E8C86">Illustration</div>
  <div id="realb" class="a badge" style="background:#C6FF00;color:#0B0B0C">REAL OUTPUT</div>
  <div id="capBg" class="a"></div>
  <div id="cap" class="a"></div>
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

  var root = $('shots'), SH = [], rng = V.rng(${seed});
  D.shots.forEach(function (x, i) {
    var pal = D.pals[x.pal], el = mk('div', 'a shot', '', root);
    el.style.zIndex = String(i + 1); el.style.background = 'linear-gradient(160deg,' + pal.bg + ' 0%,' + pal.bg2 + ' 100%)';
    var b1 = mk('div', 'a blob', '', el), b2 = mk('div', 'a blob', '', el);
    b1.style.background = 'radial-gradient(circle,' + pal.blob + ' 0%, rgba(255,255,255,0) 68%)'; b2.style.background = b1.style.background;
    var cam = mk('div', 'a cam', '', el), r = { x: x, el: el, cam: cam, pal: pal, b1: b1, b2: b2, bx: rng() * 300, by: rng() * 600 };
    var color = function (e, c) { e.style.color = c; return e; };
    if (x.h && x.tp !== 'endcard') r.head = color(mk('div', x.tp === 'kinetic' || x.tp === 'hook_result' ? 'kick' : 'hd', x.h, cam), x.tp === 'kinetic' || x.tp === 'hook_result' ? pal.sub : pal.fg);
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
    return 'none';
  }
  function drawShot(r, i, t) {
    var x = r.x, next = D.shots[i + 1], first = i === 0;
    if (t < x.s || (next && t >= next.s + TR)) { S(r.el, 0); return false; }
    var p = first ? 1 : E.outCubic(P(t, x.s, TR)), lt = t - x.s, dur = x.e - x.s;
    r.el.style.opacity = '1'; r.el.style.visibility = 'visible'; r.el.style.clipPath = 'none'; r.el.style.transform = 'none';
    if (x.tr === 'up') r.el.style.transform = 'translateY(' + ((1 - p) * 1920).toFixed(1) + 'px)';
    else if (x.tr === 'wipe') r.el.style.clipPath = 'inset(' + ((1 - p) * 100).toFixed(2) + '% 0 0 0)';
    else if (x.tr === 'zoom') { r.el.style.opacity = p.toFixed(3); r.el.style.transform = 'scale(' + L(0.86, 1, p).toFixed(4) + ')'; }
    else r.el.style.opacity = p.toFixed(3);
    var k = P(t, x.s, dur + TR);
    r.cam.style.transform = camT(x.cam, k);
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
    return true;
  }

  var capEl = $('cap'), capBg = $('capBg'), illus = $('illus'), realb = $('realb'), lastCap = '';
  VideoScene.define({
    duration: ${total}, fps: 30, width: 1080, height: 1920,
    render: function (t) {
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
  const shotLineage: ShotLineage[] = shots.map((x) => {
    const sh = x.shot, real = REAL_TYPES.has(sh.type);
    return {
      beatId: x.beatId, s: x.s, e: x.e, type: sh.type, camera: sh.camera, palette: PALETTES[x.pal]!.name, transition: x.tr,
      words: wordCount(sh.heading) + sh.words.reduce((n, w) => n + wordCount(w), 0) + sh.items.reduce((n, w) => n + wordCount(w), 0),
      icons: sh.icons.length, textOnly: TEXT_ONLY_TYPES.has(sh.type) && !sh.icons.length, proof: real, illustration: sh.illustration && !real,
      events: [...x.smp.map((m) => m.t), ...(doneAt(x) !== null ? [doneAt(x)!] : [])],
    };
  });
  return {
    files: [{ path: 'index.html', content: html }, { path: 'audio.json', content: audioJson }, ...media],
    lineage: {
      schema: 'wr.scene-lineage/1',
      compiler: SHOT_COMPILER_VERSION,
      bundleSha256: sha256Hex(canonicalJson(b)),
      totalSec: total,
      beats: b.beats.map((x, i) => ({ id: x.id, startSec: times[i]!.s, endSec: times[i]!.e, template: x.shots ? 'shots' : (x.layout?.template ?? 'card'), illustration: (x.shots ?? []).some((s) => s.illustration && !REAL_TYPES.has(s.type)) })),
      voiceLines: voiceLines.map(({ beatId, t }) => ({ beatId, t })),
      fitIssues,
      timing: { source: measured ? 'MEASURED_TTS' : 'PLANNED', retimed },
      filesSha256,
      shots: shotLineage,
      captions: cc,
      voiceInserts: inserts.map((m) => ({ t: m.t, voice: m.voice, durSec: r3(m.dur), src: assetName(m.voice) })),
      capture: cap ? { captureSha256: cap.captureSha256, outputs: cap.outputs.map((o) => ({ voice: o.voice, sha256: o.sha256, durationSec: o.durationSec })) } : null,
    },
  };
}
