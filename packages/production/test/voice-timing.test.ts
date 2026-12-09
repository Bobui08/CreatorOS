// A7 RCA F4: narration timing audit from the render's structured audio files (VIDEO_01 talked over itself 3 times).
import { describe, expect, it } from 'vitest';
import { captionChunks, compileScene, techQa, voiceLinesOf, voiceSynthProblems, voiceTimingAudit, voiceTimingFindings, type MediaProbe } from '../src/index.ts';

const audio = (lines: Array<[number, string]>, speaker = 'am_michael') => ({ voice: { speaker, engine: 'kokoro', lines: lines.map(([t, text]) => ({ t, text })) } });
const meta = (rows: Array<[string, number]>) => Object.fromEntries(rows.map(([spoken, dur], i) => [`voice-${i}.wav`, { dur, spoken }]));
const okProbe: MediaProbe = {
  container: 'mp4', durationSec: 10, video: { codec: 'h264', width: 1080, height: 1920, fps: 30, frames: 300, pixFmt: 'yuv420p' }, audio: { codec: 'aac', sampleRate: 48000, channels: 2 },
  decodeErrors: 0, integratedLufs: -14, truePeakDbtp: -1.5, blackSegments: [], freezeSegments: [], silenceSegments: [],
} as unknown as MediaProbe;

describe('voice timing audit (A7 RCA F4)', () => {
  it('flags a line that runs into the next line (VIDEO_01 shape) and stays clean when lines fit', () => {
    const a = voiceTimingAudit(audio([[0.15, 'One.'], [3.15, 'Two.']]), meta([['One.', 4.226], ['Two.', 2]]), 10, [{ voice: 'am_michael' }]);
    expect(a.overlaps).toEqual([{ i: 0, sec: 1.226 }]);
    expect(voiceTimingFindings(a, 2).map((f) => f.code)).toEqual(['VOICE_OVERLAP']);
    const fit = voiceTimingAudit(audio([[0.15, 'One.'], [3.15, 'Two.']]), meta([['One.', 2.9], ['Two.', 2]]), 10, [{ voice: 'am_michael' }]);
    expect(fit.overlaps).toEqual([]);
    expect(voiceTimingFindings(fit, 2)).toEqual([]);
  });
  it('uses the 0.05 s tolerance and checks the last line against the video end', () => {
    expect(voiceTimingAudit(audio([[0, 'A.'], [2, 'B.']]), meta([['A.', 2.05], ['B.', 1]]), 10).overlaps).toEqual([]);
    expect(voiceTimingAudit(audio([[0, 'A.'], [2, 'B.']]), meta([['A.', 2.06], ['B.', 1]]), 10).overlaps).toEqual([{ i: 0, sec: 0.06 }]);
    expect(voiceTimingAudit(audio([[8, 'Last.']]), meta([['Last.', 3]]), 10).overlaps).toEqual([{ i: 0, sec: 1 }]);
  });
  it('sorts lines by time before comparing neighbours', () => {
    const a = voiceTimingAudit(audio([[5, 'Late.'], [0, 'Early.']]), meta([['Late.', 1], ['Early.', 5.5]]), 10);
    expect(a.overlaps).toEqual([{ i: 1, sec: 0.5 }]);
  });
  it('never assumes an unmatched line is fine, and refuses a missing audit for a voiced render', () => {
    const a = voiceTimingAudit(audio([[0, 'Said.'], [3, 'Not synthesized.']]), meta([['Said.', 1]]), 10);
    expect(a.unmatched).toEqual([1]);
    expect(voiceTimingFindings(a, 2).map((f) => f.code)).toEqual(['VOICE_TIMING_UNMEASURED']);
    expect(voiceTimingFindings(null, 2).map((f) => f.code)).toEqual(['VOICE_TIMING_UNMEASURED']);
    expect(voiceTimingFindings(null, 0)).toEqual([]);
    expect(voiceTimingAudit(null, null, 10).lines).toEqual([]);
  });
  it('flags a TTS job voiced by another speaker (a single AAC track does not prove one narrator)', () => {
    const a = voiceTimingAudit(audio([[0, 'A.']]), meta([['A.', 1]]), 10, [{ voice: 'am_michael' }, { voice: 'af_heart' }]);
    expect(voiceTimingFindings(a, 1).map((f) => f.code)).toEqual(['VOICE_ID_MISMATCH']);
  });
  it('TECH_QA fails a technically perfect master whose narration overlaps', () => {
    const bad = voiceTimingAudit(audio([[0, 'A.'], [2, 'B.']]), meta([['A.', 3], ['B.', 1]]), 10);
    expect(techQa(okProbe, 10).verdict).toBe('PASS');
    const q = techQa(okProbe, 10, { voice: { audit: bad, lines: 2 } });
    expect(q.verdict).toBe('FAIL');
    expect(q.findings.map((f) => f.code)).toEqual(['VOICE_OVERLAP']);
  });
});

describe('audio-first integrity (A7 P0-1/P0-2)', () => {
  const stems = [{ file: 'voice-a.wav', dur: 2, sha256: 'aa' }, { file: 'voice-b.wav', dur: 1.5, sha256: 'bb' }];
  const two = audio([[0.15, 'One.'], [3, 'Two.']]);
  const rmeta = (d0 = 2, d1 = 1.5) => ({ 'voice-a.wav': { dur: d0, spoken: 'One.' }, 'voice-b.wav': { dur: d1, spoken: 'Two.' } });
  it('maps line i to measured stem i and flags a render stem whose bytes or length differ', () => {
    const ok = voiceTimingAudit(two, rmeta(), 10, undefined, { stems, renderSha: { 'voice-a.wav': 'aa', 'voice-b.wav': 'bb' } });
    expect(ok.cacheMismatch).toEqual([]);
    expect(ok.timeline.voice.map((v) => v.file)).toEqual(['voice-a.wav', 'voice-b.wav']);
    const bytes = voiceTimingAudit(two, rmeta(), 10, undefined, { stems, renderSha: { 'voice-a.wav': 'aa', 'voice-b.wav': 'XX' } });
    expect(bytes.cacheMismatch.map((m) => m.i)).toEqual([1]);
    expect(voiceTimingFindings(bytes, 2).map((f) => f.code)).toEqual(['VOICE_CACHE_MISMATCH']);
    const len = voiceTimingAudit(two, rmeta(2, 1.52), 10, undefined, { stems, renderSha: { 'voice-a.wav': 'aa', 'voice-b.wav': 'bb' } });
    expect(len.cacheMismatch).toEqual([{ i: 1, file: 'voice-b.wav', why: 'render length 1.52 s vs measured 1.5 s' }]);
    expect(voiceTimingAudit(two, rmeta(2, 1.509), 10, undefined, { stems, renderSha: { 'voice-a.wav': 'aa', 'voice-b.wav': 'bb' } }).cacheMismatch).toEqual([]);
    const gone = voiceTimingAudit(two, { 'voice-a.wav': { dur: 2, spoken: 'One.' } }, 10, undefined, { stems, renderSha: { 'voice-a.wav': 'aa', 'voice-b.wav': null } });
    expect(gone.unmatched).toEqual([1]);
  });
  it('matches by the spoken `say` text when there are no measured stems', () => {
    const a = voiceTimingAudit({ voice: { speaker: 'am_michael', lines: [{ t: 0, text: 'WR ships 3x faster', say: 'W R ships three times faster' }] } }, { x: { dur: 2, spoken: 'W R ships three times faster' } }, 10);
    expect(a.unmatched).toEqual([]);
    expect(a.lines[0]!.dur).toBe(2);
  });
  it('flags captions that flash, race or sit in silence, and accepts captions over speech', () => {
    const a = voiceTimingAudit(two, rmeta(), 10, undefined, undefined, [
      { s: 0.15, e: 2.1, text: 'One.' }, { s: 3, e: 3.4, text: 'Two.' }, { s: 3.4, e: 4.4, text: 'a very long caption line that races by' }, { s: 6, e: 9, text: 'silence' },
    ]);
    expect(a.captionProblems).toEqual(['caption 1 shown 0.4 s < 0.7 s', 'caption 2 at 38 chars/s > 20', 'caption 3 is shown mostly outside speech']);
    expect(voiceTimingFindings(a, 2).map((f) => f.code)).toEqual(['CAPTION_TIMING', 'CAPTION_TIMING', 'CAPTION_TIMING']);
    expect(voiceTimingAudit(two, rmeta(), 10, undefined, undefined, [{ s: 0.15, e: 2.4, text: 'One.' }, { s: 3, e: 4.8, text: 'Two.' }]).captionProblems).toEqual([]);
  });
  it('flags a loud SFX inside narration and music above the voice bed; quiet ones pass', () => {
    const loud = voiceTimingAudit({ ...two, sfx: [{ t: 1, name: 'whoosh', gain: -6 }, { t: 2.5, name: 'pop', gain: -3 }], music: { style: 'calm', gain: -10 } }, rmeta(), 10);
    expect(loud.maskingProblems).toEqual(['sfx whoosh at 1 s is -6 dB over narration (> -10 dB)', 'music gain -10 dB > -14 dB under narration']);
    expect(voiceTimingFindings(loud, 2).map((f) => f.code)).toEqual(['AUDIO_MASKING', 'AUDIO_MASKING']);
    const quiet = voiceTimingAudit({ ...two, sfx: [{ t: 1, name: 'tick', gain: -14 }], music: { style: 'calm', gain: -18 } }, rmeta(), 10);
    expect(quiet.maskingProblems).toEqual([]);
    expect(quiet.timeline.sfx).toEqual([{ t: 1, name: 'tick', gain: -14, inVoice: true }]);
  });
  it('rejects a synth receipt with another speaker, an unguarded run, a missing stem, a bad length or other text', () => {
    const guard = { status: 'ENFORCED' } as never;
    const lines = [{ text: 'One.' }, { text: 'Two.' }];
    const good = { speaker: 'am_michael', offlineGuard: guard, stems: [{ text: 'One.', dur: 1 }, { text: 'Two.', dur: 2 }] };
    expect(voiceSynthProblems(good, 'am_michael', lines, [{ voice: 'am_michael' }])).toEqual([]);
    expect(voiceSynthProblems({ ...good, speaker: 'af_heart' }, 'am_michael', lines)).toEqual(['synthesized with af_heart, scene speaker is am_michael']);
    expect(voiceSynthProblems({ ...good, offlineGuard: { status: 'NOT_LOADED' } as never }, 'am_michael', lines)).toEqual(['offline guard NOT_LOADED']);
    expect(voiceSynthProblems({ ...good, stems: [{ text: 'One.', dur: 1 }] }, 'am_michael', lines)).toEqual(['1 stems for 2 lines']);
    expect(voiceSynthProblems({ ...good, stems: [{ text: 'One.', dur: 0 }, { text: 'Two!', dur: 2 }] }, 'am_michael', lines)).toEqual(['stem 0 has an invalid length', 'stem 1 text differs from line 1']);
    expect(voiceSynthProblems(good, 'am_michael', lines, [{ voice: 'am_michael' }, { voice: 'af_heart' }])).toEqual(['TTS job voice af_heart is not am_michael']);
  });
});

describe('captions and spoken text in the compiler (A7 P0-2)', () => {
  const bundle = (lines: Array<{ beatId: string; text: string; say?: string }>) => {
    const beats = [0, 9].map((t, i) => ({ id: `b${i + 1}`, startSec: t, endSec: t + 9, purpose: i ? 'cta' : 'hook', visual: 'v', motion: 'm', transition: 'cut', narration: 'n', caption: 'c', assets: [], sfx: [] }));
    return {
      schemaVersion: 'wr.creative-bundle/1', title: 'T', hook: { text: 'H', startSec: 0, endSec: 3 }, audienceHypothesis: 'A', claims: [], claimsDemonstration: false,
      voice: { speaker: 'am_michael', lines }, beats, music: { style: 'calm', gain: 0.3 }, safeZones: { topPx: 220, bottomPx: 420, sidePx: 60 }, cta: 'C', disclosures: [], assets: [],
    } as never;
  };
  it('speaks `say` but captions `text`; audio.json carries say only when it differs', () => {
    const c = compileScene(bundle([{ beatId: 'b1', text: 'WR is 3x faster.', say: 'W R is three times faster.' }, { beatId: 'b2', text: 'Follow.' }]));
    expect(voiceLinesOf(c.files)).toEqual([{ t: 0.15, text: 'WR is 3x faster.', say: 'W R is three times faster.' }, { t: 9.15, text: 'Follow.' }]);
    const shown = (c.lineage.captions ?? []).map((x) => x.text).join(' ');
    expect(shown).toContain('3x');
    expect(shown).not.toContain('three');
  });
  it('ends each caption with its speech (short tail), never at the end of a long beat', () => {
    const c = compileScene(bundle([{ beatId: 'b1', text: 'Short line.' }, { beatId: 'b2', text: 'Bye now.' }]), { measuredVoiceSec: { b1: 1.2, b2: 1 } });
    const first = (c.lineage.captions ?? []).filter((x) => x.s < 9);
    expect(first.length).toBeGreaterThan(0);
    expect(Math.max(...first.map((x) => x.e))).toBeLessThanOrEqual(0.15 + 1.2 + 0.3 + 0.001);
  });
  it('merges a one-word orphan chunk into its neighbour (previous, else next)', () => {
    expect(captionChunks('Every scene in this short was rendered locally.', 0, 9, 4).map((x) => x.text)).toEqual(['Every scene in this short was rendered locally.']);
    expect(captionChunks('Look. This animation was built with code.', 0, 9, 4).map((x) => x.text)).toEqual(['Look. This animation was built with code.']);
    // too long to merge: the orphan stays rather than overflowing two caption lines
    expect(captionChunks('Every scene in this short was rendered automatically.', 0, 9, 4).map((x) => x.text)).toEqual(['Every scene in this short was rendered', 'automatically.']);
    const c = compileScene(bundle([{ beatId: 'b1', text: 'Every scene in this short was rendered locally.' }, { beatId: 'b2', text: 'Bye.' }]), { measuredVoiceSec: { b1: 4, b2: 1 } });
    expect((c.lineage.captions ?? []).filter((x) => x.s < 9).map((x) => x.text)).toEqual(['Every scene in this short was rendered locally.']);
  });
});
