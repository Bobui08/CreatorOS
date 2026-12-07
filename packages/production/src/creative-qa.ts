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
import type { ShotLineage } from './scene-shots.ts';

export const CREATIVE_QA_VERSION = 'wr.creative-qa/1' as const;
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
  minPalettes: 3,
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
  const hookOk = !!first && first.s === 0 && first.type !== 'endcard' && (first.words > 0 || first.icons > 0) && b.hook.endSec <= L.hookMaxSec;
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

  const pals = new Set(shots.map((s) => s.palette));
  const sameNeighbour = shots.some((s, k) => k > 0 && s.palette === shots[k - 1]!.palette);
  add('palette_variety', pals.size >= L.minPalettes && !sameNeighbour, pals.size, `>= ${L.minPalettes} palettes, no equal neighbours`, '', true);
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

/** Pixel scene cuts on the MP4: sampled at 4 fps (so a 0.3 s slide or wipe counts once), times whose ffmpeg scene score exceeds the threshold, merged within 0.5 s. */
export function measureSceneChanges(ffmpeg: string, mp4: string, threshold: number = CREATIVE_LIMITS_V1.sceneThreshold): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpeg, ['-hide_banner', '-nostats', '-i', mp4, '-vf', `fps=4,scale=270:480,select='gt(scene,${threshold})',showinfo`, '-an', '-f', 'null', '-'], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d: Buffer) => { err += d.toString('utf8'); if (err.length > 20_000_000) err = err.slice(-20_000_000); });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg scene detection failed (${code})`));
      const ts = [...err.matchAll(/pts_time:([0-9.]+)/g)].map((m) => Number(m[1]));
      const merged: number[] = [];
      for (const t of ts) if (!merged.length || t - merged[merged.length - 1]! > 0.5) merged.push(Math.round(t * 100) / 100);
      resolve(merged);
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
] as const;
export function visualStorytellingTemplate() {
  return { kind: 'VISUAL_STORYTELLING_QA' as const, status: 'REVIEWER_ASSESSMENT_REQUIRED' as const, reviewer: null as string | null, basis: 'contact sheet + full playback', items: VISUAL_STORYTELLING_RUBRIC.map((r) => ({ ...r, rating: null as null | 1 | 2 | 3 | 4 | 5, note: '' })) };
}
