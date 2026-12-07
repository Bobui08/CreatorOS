import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CreativeBundleSchema, SceneFileSchema, type CreativeBundle } from '@wr/contracts';
import { compileScene } from '../src/scene-compiler.ts';
import { compileShotScene, SAMPLE_GAP_SEC, SAMPLE_LEAD_SEC, type SceneCapture } from '../src/scene-shots.ts';
import { creativePacingQa, shotBriefProblems, shotsOf, visualStorytellingTemplate } from '../src/creative-qa.ts';
import { voiceInsertProblems } from '../src/engine-lumreels.ts';

const FIXTURE = JSON.parse(fs.readFileSync(new URL('../../../tests/production/fixtures/v2-shots-bundle.dev.json', import.meta.url), 'utf8'));
const bundle = (over: Record<string, unknown> = {}): CreativeBundle => CreativeBundleSchema.parse({ ...FIXTURE, ...over });

/** A small real PCM16 WAV (sine), so peaks/sha are computed on actual bytes. */
function wav(sec: number, hz = 220): Buffer {
  const sr = 8000, n = Math.round(sec * sr), data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / sr) * 12000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(sr, 24); h.writeUInt32LE(sr * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
function capture(): SceneCapture {
  const a = wav(2.8), m = wav(3.3, 180);
  return {
    captureSha256: 'f'.repeat(64), text: 'This voice runs on my own computer.', command: 'python say.py "This voice runs on my own computer." af_heart am_michael', wallSec: 29.3, networkAttempts: 0,
    transcript: [{ t: 21.7, text: 'Kokoro-82M loaded from disk in 21.5s' }, { t: 25.5, text: 'af_heart.wav  2.8s of speech in 3.7s' }],
    outputs: [
      { voice: 'af_heart', sha256: sha(a), durationSec: 2.8, peaks: Array.from({ length: 64 }, (_, i) => (i % 8) / 8), wav: a },
      { voice: 'am_michael', sha256: sha(m), durationSec: 3.3, peaks: Array.from({ length: 64 }, () => 0.5), wav: m },
    ],
  };
}
const MEASURED = { b1: 2.6, b2: 4.4, b3: 2.0, b4: 3.9, b5: 4.6, b6: 3.1, b7: 3.2 };

describe('A6 V2 creative contract (shots)', () => {
  it('accepts the dev fixture and keeps V1 bundles valid (shots/direction/voiceSamples are optional)', () => {
    expect(bundle().beats.every((b) => b.shots?.length)).toBe(true);
    const { direction: _d, voiceSamples: _v, ...v1 } = FIXTURE;
    const plain = { ...v1, beats: v1.beats.map(({ shots: _s, ...b }: Record<string, unknown>) => b) };
    expect(CreativeBundleSchema.safeParse(plain).success).toBe(true);
  });
  it('rejects bad shot timing, unknown icons and samples outside a voice_compare beat', () => {
    const beats = structuredClone(FIXTURE.beats);
    beats[1].shots[0].at = 0.5;
    beats[1].shots[1].at = 0.2;
    beats[0].shots[0].icons = ['rocket'];
    const r = CreativeBundleSchema.safeParse({ ...FIXTURE, beats, voiceSamples: [{ outputId: 'af_heart', beatId: 'b1' }] });
    expect(r.success).toBe(false);
    const msgs = r.success ? [] : r.error.issues.map((i) => i.message).join(' | ');
    expect(msgs).toMatch(/invalid option|Invalid enum|expected one of/i);
    const beats2 = structuredClone(FIXTURE.beats);
    beats2[1].shots[0].at = 0.5;
    beats2[1].shots[1].at = 0.2;
    const r2 = CreativeBundleSchema.safeParse({ ...FIXTURE, beats: beats2, voiceSamples: [{ outputId: 'af_heart', beatId: 'b1' }] });
    const m2 = r2.success ? '' : r2.error.issues.map((i) => i.message).join(' | ');
    expect(m2).toContain('first shot must start at 0');
    expect(m2).toContain('shot times must increase');
    expect(m2).toContain('has no voice_compare shot');
  });
  it('rejects a voice_compare shot with no voiceSamples (silent comparison, A6 V2 call 1)', () => {
    const { voiceSamples: _v, ...noSamples } = FIXTURE;
    const r = CreativeBundleSchema.safeParse(noSamples);
    expect(r.success).toBe(false);
    expect(r.success ? '' : r.error.issues.map((i) => i.message).join()).toMatch(/voice_compare shot without voiceSamples/);
  });
  it('shot brief rules: flags long words, crowded shots, literal identifiers, missing samples and long holds', () => {
    const beats = structuredClone(FIXTURE.beats);
    const vcBeat = beats.findIndex((x: { shots: Array<{ type: string }> }) => x.shots.some((s) => s.type === 'voice_compare'));
    beats[0].shots[0].words = ['No subscription'];
    beats[1].narration = 'Pick af_heart in 3 steps.';
    beats[1].shots = [beats[1].shots[0]];
    const p = shotBriefProblems({ ...FIXTURE, beats, voiceSamples: [] } as CreativeBundle).join('\n');
    expect(p).toMatch(/"No subscription" is 15 chars > 14/);
    expect(p).toMatch(/read literally \(af_heart, 3\)/);
    expect(p).toContain(`${beats[vcBeat].id}: voice_compare needs voiceSamples for both recorded voices (has 0)`);
    expect(p).toMatch(new RegExp(`${beats[1].id} shot 1 .*on screen [0-9.]+ s > 3.2 s`));
    expect(shotBriefProblems(bundle()).every((x) => !/voiceSamples|literally|chars >/.test(x))).toBe(true);
  });
  it('scene files: base64 only for assets/*.wav', () => {
    expect(SceneFileSchema.safeParse({ path: 'assets/a.wav', content: 'UklGRg==', encoding: 'base64' }).success).toBe(true);
    expect(SceneFileSchema.safeParse({ path: 'index.html', content: 'PGh0bWw+', encoding: 'base64' }).success).toBe(false);
    expect(SceneFileSchema.safeParse({ path: 'assets/a.wav', content: 'not base64!', encoding: 'base64' }).success).toBe(false);
  });
});

describe('A6 V2 shot compiler', () => {
  it('is deterministic, dispatches from compileScene, and binds the sample WAVs by hash', () => {
    const a = compileScene(bundle(), { capture: capture() }), b = compileShotScene(bundle(), { capture: capture() });
    expect(a).toEqual(b);
    expect(a.lineage.compiler).toBe('wr.scene-compiler/2');
    const wavs = a.files.filter((f) => f.encoding === 'base64');
    expect(wavs.map((f) => f.path)).toEqual(['assets/sample-af-heart.wav', 'assets/sample-am-michael.wav']);
    for (const f of wavs) expect(sha(Buffer.from(f.content, 'base64'))).toBe(a.lineage.filesSha256[f.path]);
  });
  it('fails closed without a capture, with a tampered WAV, or with a sample the capture never produced', () => {
    expect(() => compileShotScene(bundle())).toThrow(/DEMO_CAPTURE/);
    const c = capture();
    c.outputs[0]!.wav = wav(2.8, 300);
    expect(() => compileShotScene(bundle(), { capture: c })).toThrow(/do not match/);
    expect(() => compileShotScene(bundle({ voiceSamples: [{ outputId: 'bf_emma', beatId: 'b3' }] }), { capture: capture() })).toThrow(/not an output/);
  });
  it('keeps agent text inert and avoids every LumReels restricted pattern', () => {
    const beats = structuredClone(FIXTURE.beats);
    beats[1].shots[1].words = ['</script><iframe>', 'file:', 'atob(x)', 'eval('];
    const c = compileShotScene(bundle({ beats }), { capture: capture() });
    const html = c.files.find((f) => f.path === 'index.html')!.content;
    expect(html).not.toMatch(/<\/script><iframe>|\biframe\b|\bfile:|\batob\s*\(|\beval\s*\(|Math\.random\s*\(|Date\.now\s*\(|\bfetch\s*\(|innerHTML/i);
    expect(html).toContain('VideoScene.define');
  });
  it('plays the samples after the measured narration, lengthens the beat, and keeps effects off the samples', () => {
    const c = compileShotScene(bundle(), { capture: capture(), measuredVoiceSec: MEASURED });
    const b3 = c.lineage.beats.find((b) => b.id === 'b3')!;
    const ins = c.lineage.voiceInserts!;
    expect(ins[0]!.t).toBeCloseTo(b3.startSec + 0.15 + MEASURED.b3 + SAMPLE_LEAD_SEC, 2);
    expect(ins[1]!.t).toBeCloseTo(ins[0]!.t + 2.8 + SAMPLE_GAP_SEC, 2);
    expect(ins[1]!.t + 3.3).toBeLessThan(b3.endSec);
    const audio = JSON.parse(c.files.find((f) => f.path === 'audio.json')!.content);
    expect(audio.wrVoiceInserts).toEqual(ins.map((m) => ({ t: m.t, src: m.src, gainDb: -1 })));
    for (const s of audio.sfx) for (const m of ins) expect(s.t > m.t - 0.25 && s.t < m.t + m.durSec + 0.1).toBe(false);
    expect(c.lineage.captions!.some((x) => x.text.includes('This voice runs on my own computer.'))).toBe(true);
  });
  it('gives every shot a different palette from its neighbour and real shots never an Illustration label', () => {
    const shots = compileShotScene(bundle(), { capture: capture() }).lineage.shots!;
    expect(shots.length).toBe(13);
    for (let i = 1; i < shots.length; i++) expect(shots[i]!.palette).not.toBe(shots[i - 1]!.palette);
    for (const s of shots.filter((x) => x.proof)) expect(s.illustration).toBe(false);
  });
});

describe('A6 V2 voice inserts (engine adapter input)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-ins-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets', 'a.wav'), wav(1));
  it('accepts scene wavs and refuses traversal, odd keys, loud gains and too many inserts', () => {
    expect(voiceInsertProblems({ wrVoiceInserts: [{ t: 1, src: 'assets/a.wav', gainDb: -1 }] }, dir, 10)).toMatchObject({ problems: [] });
    expect(voiceInsertProblems({}, dir, 10)).toEqual({ inserts: [], problems: [] });
    const bad = voiceInsertProblems({ wrVoiceInserts: [
      { t: 1, src: '../x.wav', gainDb: -1 }, { t: 1, src: 'assets/a.wav', gainDb: 3 }, { t: 11, src: 'assets/a.wav', gainDb: 0 },
      { t: 1, src: 'assets/missing.wav', gainDb: 0 }, { t: 1, src: 'assets/a.wav', gainDb: 0, cmd: 'x' },
    ] }, dir, 10);
    expect(bad.inserts).toEqual([]);
    expect(bad.problems).toHaveLength(5);
    expect(voiceInsertProblems({ wrVoiceInserts: Array.from({ length: 7 }, () => ({ t: 1, src: 'assets/a.wav', gainDb: 0 })) }, dir, 10).problems[0]).toMatch(/1-6/);
  });
});

describe('A6 V2 creative pacing QA', () => {
  it('passes the V2 fixture on pacing and variety, and requires a cleared demo receipt for proof', () => {
    const b = bundle();
    const c = compileShotScene(b, { capture: capture(), measuredVoiceSec: MEASURED });
    const ok = creativePacingQa({ bundle: b, lineage: c.lineage, measuredVoiceSec: MEASURED, demoReceiptCleared: true, pixelChanges: c.lineage.shots!.flatMap((s) => [s.s, ...s.events]).filter((t) => t > 0) });
    const st = Object.fromEntries(ok.checks.map((k) => [k.id, k.status]));
    expect(st).toMatchObject({ max_subject_hold: 'PASS', median_visual_change: 'PASS', distinct_shot_types: 'PASS', text_only_share: 'PASS', hook_visible_at_0: 'PASS', proof_coverage: 'PASS', pixel_scene_gap: 'PASS' });
    const noReceipt = creativePacingQa({ bundle: b, lineage: c.lineage, demoReceiptCleared: false });
    expect(noReceipt.checks.find((k) => k.id === 'proof_coverage')!.status).toBe('FAIL');
    expect(noReceipt.verdict).toBe('FAIL');
  });
  it('fails a V1-style slide video (one text card per beat, long holds, no cuts) and never counts background motion', () => {
    const b = bundle();
    const lineage = { ...compileShotScene(b, { capture: capture() }).lineage, shots: undefined, voiceInserts: [] };
    const v1 = creativePacingQa({ bundle: b, lineage: { ...lineage, beats: lineage.beats.map((x) => ({ ...x, template: 'title' })) }, pixelChanges: [] });
    const st = Object.fromEntries(v1.checks.map((k) => [k.id, k.status]));
    expect(st.max_subject_hold).toBe('FAIL');
    expect(st.distinct_shot_types).toBe('FAIL');
    expect(st.pixel_scene_gap).toBe('FAIL');
    expect(shotsOf(b, lineage)).toHaveLength(7);
  });
  it('keeps the storytelling rubric unrated until a reviewer fills it', () => {
    const t = visualStorytellingTemplate();
    expect(t.status).toBe('REVIEWER_ASSESSMENT_REQUIRED');
    expect(t.items.every((i) => i.rating === null)).toBe(true);
  });
});
