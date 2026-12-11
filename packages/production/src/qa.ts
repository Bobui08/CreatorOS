/**
 * WR-01.A4 TECH_QA thresholds over an engine MediaProbe. Deterministic; UNKNOWN measurements are findings, never PASS.
 */
import type { MediaProbe, OfflineGuardReport } from './engine.ts';

/**
 * R1 CR-A4-02 offline TTS gate for a native render (FIXTURE engines exempt). Any BLOCKED guard report fails; a script with
 * voice lines additionally needs an ENFORCED report (an engine that reports no guard is refused). A denied network/edge-tts
 * attempt is RETRYABLE (Kokoro may succeed on retry; bounded by the job's attempts); anything else is BLOCKED.
 */
export function offlineGuardProblem(native: boolean, voiceLines: number, g: OfflineGuardReport | undefined): { to: 'BLOCKED' | 'RETRYABLE'; reason: string } | null {
  if (!native) return null;
  if (g?.status === 'BLOCKED') return { to: g.denials.length ? 'RETRYABLE' : 'BLOCKED', reason: `OFFLINE_TTS_GUARD: ${g.reason ?? 'blocked'}` };
  if (voiceLines > 0 && g?.status !== 'ENFORCED') return { to: 'BLOCKED', reason: `OFFLINE_TTS_GUARD: not enforced for a voiced render (${g?.status ?? 'not reported'})` };
  return null;
}

/**
 * A4 voice provenance gate: a native render of a script with voice lines must have been voiced by the local Kokoro model in
 * THIS attempt. LumReels silently falls back to edge-tts (network, different voice) if Kokoro fails; that, a cached voice of
 * unknown origin ('other') or no voice at all ('none') is never accepted. FIXTURE engines are exempt (labelled FIXTURE).
 */
export function voiceProvenanceProblem(native: boolean, voiceLines: number, voiceEngine: 'kokoro' | 'none' | 'other'): string | null {
  if (!native) return null;
  // review I1: any non-local voice is refused for a native render, even if the bundle declares no voice lines
  if (voiceEngine === 'other') return `VOICE_PROVENANCE: engine reported a non-local voice ('other'; edge-tts fallback or unknown cache)`;
  if (voiceLines === 0) return null;
  return voiceEngine === 'kokoro' ? null : `VOICE_PROVENANCE: expected local kokoro voice, engine reported '${voiceEngine}'`;
}

/**
 * A7 RCA F4: narration timing audit from the render's STRUCTURED audio files (scene audio.json + the engine's voice-meta.json),
 * not from log text. LumReels places each line at its planned `t` and sums the lines, so a line longer than the gap to the next
 * line is heard as the narrator talking over himself. A single final AAC track proves nothing about this; the stems do.
 * Lines are matched to stems by their exact spoken text. An unmatched line (or a voice id other than the scene's speaker) is a
 * finding, never assumed fine.
 */
export const VOICE_OVERLAP_TOLERANCE_SEC = 0.05;
export interface VoiceTimingAudit {
  speaker: string | null;
  engine: string | null;
  ttsVoices: string[];
  lines: Array<{ i: number; t: number; dur: number | null; end: number | null; next: number }>;
  overlaps: Array<{ i: number; sec: number }>;
  unmatched: number[];
  totalSec: number;
  /** A7: render stems that are not byte-identical (sha256) or not equally long as the measured STORYBOARD stems. */
  cacheMismatch: Array<{ i: number; file: string; why: string }>;
  /** A7: caption chunks shown outside speech, too briefly or too fast. */
  captionProblems: string[];
  /** A7: SFX/music levels planned over narration. */
  maskingProblems: string[];
  /** A7: the final mix timeline (voice windows, SFX hits, music) for the audio QA record. */
  timeline: { voice: Array<{ i: number; t: number; end: number | null; file: string | null }>; sfx: Array<{ t: number; name: string; gain: number; inVoice: boolean }>; music: { style: string; gain: number | null } | null };
}
export const CAPTION_LIMITS = { minDisplaySec: 0.7, maxCps: 20, speechSlackSec: 0.35 } as const;
export const MASKING_LIMITS = { maxSfxGainInVoiceDb: -10, maxMusicGainDb: -14 } as const;
export function voiceTimingAudit(audio: unknown, voiceMeta: unknown, totalSec: number, ttsJobs?: unknown, expected?: { stems: ReadonlyArray<{ file: string; dur: number; sha256: string }>; renderSha: Record<string, string | null> }, captions?: ReadonlyArray<{ s: number; e: number; text: string }>): VoiceTimingAudit {
  const v = (audio as { voice?: { speaker?: unknown; engine?: unknown; lines?: unknown } } | null)?.voice;
  const lines = (Array.isArray(v?.lines) ? v!.lines : []) as Array<{ t?: unknown; text?: unknown; say?: unknown }>;
  const meta = (voiceMeta && typeof voiceMeta === 'object' ? voiceMeta : {}) as Record<string, { dur?: unknown; spoken?: unknown }>;
  const bySpoken = new Map<string, number>();
  for (const m of Object.values(meta)) if (typeof m?.spoken === 'string' && typeof m.dur === 'number' && Number.isFinite(m.dur)) bySpoken.set(m.spoken.trim(), m.dur);
  const sorted = lines.map((l, i) => ({ i, t: typeof l.t === 'number' ? l.t : NaN, text: String((typeof l.say === 'string' && l.say) || l.text || '').trim() })).sort((a, b) => a.t - b.t);
  const out: VoiceTimingAudit['lines'] = [];
  const overlaps: VoiceTimingAudit['overlaps'] = [];
  const unmatched: number[] = [];
  const cacheMismatch: VoiceTimingAudit['cacheMismatch'] = [];
  // A7: with the measured STORYBOARD stems, line i (file order) is stem i: its render copy must be the same bytes and length
  const metaOf = (i: number): number | undefined => {
    if (!expected) return undefined;
    const st = expected.stems[i];
    if (!st) return undefined;
    const m = meta[st.file];
    if (!m || typeof m.dur !== 'number') return undefined;
    if (expected.renderSha[st.file] !== st.sha256) cacheMismatch.push({ i, file: st.file, why: 'render stem bytes differ from the measured stem' });
    if (Math.abs(m.dur - st.dur) > 0.01) cacheMismatch.push({ i, file: st.file, why: `render length ${m.dur} s vs measured ${st.dur} s` });
    return m.dur;
  };
  sorted.forEach((l, k) => {
    const next = k + 1 < sorted.length ? sorted[k + 1]!.t : totalSec;
    const dur = expected ? metaOf(l.i) : bySpoken.get(l.text);
    if (dur === undefined || !Number.isFinite(l.t)) {
      unmatched.push(l.i);
      out.push({ i: l.i, t: l.t, dur: null, end: null, next });
      return;
    }
    const end = Math.round((l.t + dur) * 1000) / 1000;
    out.push({ i: l.i, t: l.t, dur, end, next });
    if (end > next + VOICE_OVERLAP_TOLERANCE_SEC) overlaps.push({ i: l.i, sec: Math.round((end - next) * 1000) / 1000 });
  });
  const ttsVoices = [...new Set((Array.isArray(ttsJobs) ? ttsJobs : []).map((j) => (j as { voice?: unknown })?.voice).filter((x): x is string => typeof x === 'string'))];
  const windows = out.filter((l) => l.end !== null).map((l) => ({ s: l.t, e: l.end! }));
  const inVoice = (t: number) => windows.some((w) => t >= w.s && t <= w.e);
  // captions: every chunk overlaps speech, stays long enough to read and is not too fast
  const captionProblems: string[] = [];
  const L = CAPTION_LIMITS;
  (captions ?? []).forEach((c, k) => {
    const d = c.e - c.s;
    const speech = windows.reduce((n, w) => n + Math.max(0, Math.min(c.e, w.e + L.speechSlackSec) - Math.max(c.s, w.s)), 0);
    if (d < L.minDisplaySec - 0.005) captionProblems.push(`caption ${k} shown ${Math.round(d * 100) / 100} s < ${L.minDisplaySec} s`);
    if (d > 0 && c.text.length / d > L.maxCps) captionProblems.push(`caption ${k} at ${Math.round(c.text.length / d)} chars/s > ${L.maxCps}`);
    if (windows.length && speech < d * 0.5) captionProblems.push(`caption ${k} is shown mostly outside speech`);
  });
  // masking: SFX hits inside narration stay quiet; music stays under the voice
  const a0 = (audio ?? {}) as { sfx?: Array<{ t?: unknown; name?: unknown; gain?: unknown }>; music?: { style?: unknown; gain?: unknown } };
  const sfx = (Array.isArray(a0.sfx) ? a0.sfx : []).map((x) => ({ t: Number(x.t), name: String(x.name ?? ''), gain: typeof x.gain === 'number' ? x.gain : -6, inVoice: inVoice(Number(x.t)) }));
  const maskingProblems: string[] = [];
  for (const x of sfx) if (x.inVoice && x.gain > MASKING_LIMITS.maxSfxGainInVoiceDb) maskingProblems.push(`sfx ${x.name} at ${x.t} s is ${x.gain} dB over narration (> ${MASKING_LIMITS.maxSfxGainInVoiceDb} dB)`);
  const music = a0.music && typeof a0.music === 'object' ? { style: String(a0.music.style ?? ''), gain: typeof a0.music.gain === 'number' ? a0.music.gain : null } : null;
  if (music && windows.length && music.gain !== null && music.gain > MASKING_LIMITS.maxMusicGainDb) maskingProblems.push(`music gain ${music.gain} dB > ${MASKING_LIMITS.maxMusicGainDb} dB under narration`);
  const timeline = { voice: out.map((l) => ({ i: l.i, t: l.t, end: l.end, file: expected?.stems[l.i]?.file ?? null })), sfx, music };
  return { speaker: typeof v?.speaker === 'string' ? v.speaker : null, engine: typeof v?.engine === 'string' ? v.engine : null, ttsVoices, lines: out, overlaps, unmatched, totalSec, cacheMismatch, captionProblems, maskingProblems, timeline };
}
export function voiceTimingFindings(a: VoiceTimingAudit | null | undefined, voiceLines: number): QaFinding[] {
  if (!voiceLines) return [];
  if (!a) return [{ code: 'VOICE_TIMING_UNMEASURED', severity: 'major', message: 'no voice timing audit for a voiced render', measured: null, expected: 'audio.json + voice-meta.json audited' }];
  const f: QaFinding[] = [];
  for (const o of a.overlaps) f.push({ code: 'VOICE_OVERLAP', severity: 'critical', message: `voice line ${o.i} runs ${o.sec} s into the next line (the same narrator talks over himself)`, measured: o.sec, expected: `<= ${VOICE_OVERLAP_TOLERANCE_SEC} s` });
  if (a.unmatched.length) f.push({ code: 'VOICE_TIMING_UNMEASURED', severity: 'major', message: `voice lines without a measured stem: ${a.unmatched.join(',')}`, measured: a.unmatched.length, expected: '0' });
  for (const m of a.cacheMismatch ?? []) f.push({ code: 'VOICE_CACHE_MISMATCH', severity: 'critical', message: `voice line ${m.i} (${m.file}): ${m.why}`, measured: m.why, expected: 'the measured stem, byte-identical' });
  for (const p of a.captionProblems ?? []) f.push({ code: 'CAPTION_TIMING', severity: 'major', message: p, measured: p, expected: `>= ${CAPTION_LIMITS.minDisplaySec} s, <= ${CAPTION_LIMITS.maxCps} chars/s, over speech` });
  for (const p of a.maskingProblems ?? []) f.push({ code: 'AUDIO_MASKING', severity: 'major', message: p, measured: p, expected: 'SFX/music under the narration' });
  const foreign = a.ttsVoices.filter((x) => x !== a.speaker);
  if (foreign.length) f.push({ code: 'VOICE_ID_MISMATCH', severity: 'critical', message: `TTS jobs used ${foreign.join(',')} but the scene speaker is ${a.speaker}`, measured: a.ttsVoices, expected: `only ${a.speaker}` });
  return f;
}

/** A7 audio-first: the narration lines a compiled scene will speak (from its audio.json), in file order. */
export function voiceLinesOf(files: ReadonlyArray<{ path: string; content: string }>): Array<{ t: number; text: string; say?: string }> {
  const f = files.find((x) => x.path === 'audio.json');
  if (!f) return [];
  try {
    const lines = (JSON.parse(f.content) as { voice?: { lines?: Array<{ t?: unknown; text?: unknown; say?: unknown }> } }).voice?.lines ?? [];
    return lines.map((l) => ({ t: Number(l.t), text: String(l.text ?? ''), ...(typeof l.say === 'string' && l.say ? { say: l.say } : {}) }));
  } catch {
    return [];
  }
}

/**
 * A7 audio-first (owner amendment A1): voice consistency of a pre-storyboard synthesis. One speaker for every line (receipt,
 * TTS jobs), one stem per line in order, finite lengths, and the offline guard ENFORCED. Any problem blocks the storyboard.
 */
export function voiceSynthProblems(r: { speaker: string; stems: Array<{ text: string; dur: number }>; offlineGuard: OfflineGuardReport }, speaker: string, lines: ReadonlyArray<{ text: string }>, ttsJobs?: unknown): string[] {
  const out: string[] = [];
  if (r.speaker !== speaker) out.push(`synthesized with ${r.speaker}, scene speaker is ${speaker}`);
  if (r.offlineGuard.status !== 'ENFORCED') out.push(`offline guard ${r.offlineGuard.status}`);
  if (r.stems.length !== lines.length) out.push(`${r.stems.length} stems for ${lines.length} lines`);
  r.stems.forEach((st, k) => {
    if (!(Number.isFinite(st.dur) && st.dur > 0 && st.dur < 60)) out.push(`stem ${k} has an invalid length`);
    if (lines[k] && st.text !== lines[k]!.text) out.push(`stem ${k} text differs from line ${k}`);
  });
  const voices = [...new Set((Array.isArray(ttsJobs) ? ttsJobs : []).map((j) => (j as { voice?: unknown })?.voice))];
  for (const v of voices) if (v !== speaker) out.push(`TTS job voice ${String(v)} is not ${speaker}`);
  return out;
}

export interface QaFinding {
  code: string;
  severity: 'critical' | 'major' | 'minor';
  message: string;
  measured: unknown;
  expected: string;
}

export const TECH_QA_THRESHOLDS = {
  width: 1080,
  height: 1920,
  fps: 30,
  /** Duration must match the creative bundle total within one frame (1/30 s) plus the documented AAC priming/padding tolerance. */
  durationToleranceSec: 1 / 30 + 0.05,
  videoCodec: 'h264',
  audioCodec: 'aac',
  lufsMin: -16,
  lufsMax: -13,
  truePeakMaxDbtp: -1,
  maxBlackOrFreezeSec: 1,
  /** A7 CR-06: the whole mix under -50 dB (ffmpeg silencedetect) for this long is dead air in a Short */
  maxSilenceSec: 1.5,
} as const;

export function techQa(p: MediaProbe, expectedDurationSec: number, o: { intendedStills?: Array<{ start: number; end: number }>; voice?: { audit: VoiceTimingAudit | null; lines: number } } = {}): { verdict: 'PASS' | 'FAIL'; findings: QaFinding[]; thresholds: typeof TECH_QA_THRESHOLDS } {
  const T = TECH_QA_THRESHOLDS;
  const f: QaFinding[] = [];
  const add = (code: string, severity: QaFinding['severity'], message: string, measured: unknown, expected: string) => f.push({ code, severity, message, measured, expected });
  if (!p.video) add('NO_VIDEO_STREAM', 'critical', 'no video stream', null, 'h264 1080x1920');
  else {
    if (p.video.width !== T.width || p.video.height !== T.height) add('RESOLUTION', 'critical', 'wrong resolution', `${p.video.width}x${p.video.height}`, `${T.width}x${T.height}`);
    if (Math.abs(p.video.fps - T.fps) > 0.01) add('FPS', 'critical', 'wrong frame rate', p.video.fps, String(T.fps));
    if (p.video.codec.toLowerCase() !== T.videoCodec) add('VIDEO_CODEC', 'critical', 'wrong video codec', p.video.codec, T.videoCodec);
  }
  if (!p.audio) add('NO_AUDIO_STREAM', 'critical', 'no audio stream', null, 'aac');
  else if (p.audio.codec.toLowerCase() !== T.audioCodec) add('AUDIO_CODEC', 'critical', 'wrong audio codec', p.audio.codec, T.audioCodec);
  if (!Number.isFinite(p.durationSec) || Math.abs(p.durationSec - expectedDurationSec) > T.durationToleranceSec) add('DURATION', 'critical', 'duration differs from the creative bundle total', p.durationSec, `${expectedDurationSec}s +/- ${T.durationToleranceSec.toFixed(3)}s`);
  if (p.decodeErrors !== 0) add('DECODE_ERRORS', 'critical', 'decode errors', p.decodeErrors, '0');
  if (p.integratedLufs === null) add('LOUDNESS_UNKNOWN', 'critical', 'integrated loudness not measured', null, `${T.lufsMin}..${T.lufsMax} LUFS`);
  else if (p.integratedLufs < T.lufsMin || p.integratedLufs > T.lufsMax) add('LOUDNESS', 'major', 'integrated loudness out of range', p.integratedLufs, `${T.lufsMin}..${T.lufsMax} LUFS`);
  if (p.truePeakDbtp === null) add('TRUE_PEAK_UNKNOWN', 'critical', 'true peak not measured', null, `<= ${T.truePeakMaxDbtp} dBTP`);
  else if (p.truePeakDbtp > T.truePeakMaxDbtp) add('TRUE_PEAK', 'major', 'true peak too high', p.truePeakDbtp, `<= ${T.truePeakMaxDbtp} dBTP`);
  const intended = o.intendedStills ?? [];
  const covered = (s: { start: number; end: number }) => intended.some((i) => s.start >= i.start - 0.05 && s.end <= i.end + 0.05);
  for (const [kind, segs] of [['BLACK', p.blackSegments], ['FREEZE', p.freezeSegments]] as const) {
    for (const s of segs) if (s.end - s.start > T.maxBlackOrFreezeSec && !covered(s)) add(`${kind}_SEGMENT`, 'major', `unintended ${kind.toLowerCase()} segment > ${T.maxBlackOrFreezeSec}s`, s, `none > ${T.maxBlackOrFreezeSec}s`);
  }
  for (const sg of p.silenceSegments ?? []) {
    const end = Number.isFinite(sg.end) ? sg.end : p.durationSec;
    if (end - sg.start >= T.maxSilenceSec - 1e-9) add('SILENCE', 'major', `the whole mix is silent (under -50 dB) for ${T.maxSilenceSec}s or more`, { start: sg.start, end }, `no silence >= ${T.maxSilenceSec}s`);
  }
  if (o.voice) f.push(...voiceTimingFindings(o.voice.audit, o.voice.lines));
  return { verdict: f.length ? 'FAIL' : 'PASS', findings: f, thresholds: T };
}

/**
 * A7 CR-06: audio QA has two halves that must never be confused.
 *   AUDIO_TECH_QA: measured by ffmpeg and the voice audit (loudness, true peak, silence, codec, voice overlap/masking,
 *   stems, caption timing). It can pass or fail.
 *   AUDIO_PERCEPTUAL_QA: does it SOUND right (voice natural, music fits, SFX in the right place, nothing grating)? That
 *   needs something that listens. WR has no such capability: the Claude models it uses take text and images, not audio,
 *   and no local speech/audio model is installed (assessed 2026-12-11; installing one needs owner approval). So it is
 *   NOT_RUN and the owner's listening is the gate. Metrics never stand in for it, and no agent is ever said to have listened.
 */
export const AUDIO_TECH_CODES: ReadonlySet<string> = new Set(['NO_AUDIO_STREAM', 'AUDIO_CODEC', 'LOUDNESS', 'LOUDNESS_UNKNOWN', 'TRUE_PEAK', 'TRUE_PEAK_UNKNOWN', 'SILENCE', 'AUDIO_MASKING', 'VOICE_OVERLAP', 'VOICE_TIMING_UNMEASURED', 'VOICE_CACHE_MISMATCH', 'VOICE_ID_MISMATCH', 'CAPTION_TIMING']);
export const AUDIO_PERCEPTUAL_CAPABILITY = {
  available: false,
  assessedAt: '2026-12-11',
  reason: 'no audio-understanding capability: the Claude models WR uses accept text and images, not audio; no local speech or audio model is installed',
} as const;
export interface AudioQa {
  /** RCV-03: PASS only when every mandatory measurement ran and none failed; a missing one is NOT_MEASURED, never PASS */
  tech: { status: 'PASS' | 'FAIL' | 'NOT_MEASURED'; findings: string[]; notMeasured: string[] };
  perceptual: { status: 'NOT_RUN'; gate: 'OWNER_LISTENING'; reason: string };
}
export function audioQa(findings: readonly QaFinding[], measured: { silence: boolean; voiceTiming: boolean }): AudioQa {
  const a = findings.filter((x) => AUDIO_TECH_CODES.has(x.code)).map((x) => x.code);
  const notMeasured = [...(measured.silence ? [] : ['SILENCE (no silencedetect result)']), ...(measured.voiceTiming ? [] : ['VOICE_TIMING (no voice timing audit)'])];
  return { tech: { status: a.length ? 'FAIL' : notMeasured.length ? 'NOT_MEASURED' : 'PASS', findings: [...new Set(a)], notMeasured }, perceptual: { status: 'NOT_RUN', gate: 'OWNER_LISTENING', reason: AUDIO_PERCEPTUAL_CAPABILITY.reason } };
}
