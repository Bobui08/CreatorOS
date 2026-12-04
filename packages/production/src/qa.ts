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
} as const;

export function techQa(p: MediaProbe, expectedDurationSec: number, o: { intendedStills?: Array<{ start: number; end: number }> } = {}): { verdict: 'PASS' | 'FAIL'; findings: QaFinding[]; thresholds: typeof TECH_QA_THRESHOLDS } {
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
  return { verdict: f.length ? 'FAIL' : 'PASS', findings: f, thresholds: T };
}
