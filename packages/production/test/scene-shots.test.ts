import { describe, it, expect } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CreativeBundleSchema, SceneFileSchema, type CreativeBundle } from '@wr/contracts';
import { compileScene } from '../src/scene-compiler.ts';
import { compileShotScene, SAMPLE_GAP_SEC, SAMPLE_LEAD_SEC, type SceneCapture } from '../src/scene-shots.ts';
import { creativeGate, creativePacingQa, gateFailures, shotBriefProblems, shotsOf, visualStorytellingTemplate, wordingProblems } from '../src/creative-qa.ts';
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

describe('A7 step 6: recorded proof keeps its planned time', () => {
  it('a voice_compare or terminal_replay beat is never trimmed to its short narration (the samples and replay need the time)', () => {
    const c = compileShotScene(bundle(), { capture: capture(), measuredVoiceSec: { ...MEASURED, b3: 0.5, b4: 0.5, b7: 0.5 } });
    const len = (id: string) => { const b = c.lineage.beats.find((x) => x.id === id)!; return b.endSec - b.startSec; };
    expect(len('b3')).toBeGreaterThanOrEqual(11);
    expect(len('b4')).toBeGreaterThanOrEqual(7);
    expect(len('b7')).toBe(3);
  });
});

describe('A7 P0-3 brand canvas and caption band', () => {
  const BRAND = { background: '#101113', accent: '#C7F94E', text: '#F5F5F0', palette: { surface: '#181A1E', border: '#2A2E35', muted: '#9CA3AF' } };
  const BAND = { top: 1110, bottom: 1305 };
  it('puts every shot on the profile brand canvas (no palette rotation) and records the style in the lineage', () => {
    const c = compileShotScene(bundle(), { capture: capture(), style: { brand: BRAND } });
    expect(new Set(c.lineage.shots!.map((s) => s.palette))).toEqual(new Set(['brand']));
    expect(c.lineage.style).toEqual({ brand: true, captionBand: null, stageH: expect.any(Number), fit: 'NONE' });
    const html = c.files.find((f) => f.path === 'index.html')!.content;
    expect(html).toContain('background:#101113;');
    // the caption box is a surface pill with balanced lines (an accent left border read as a stray bracket)
    expect(html).toContain('#capBg { left:60px; top:');
    expect(html).toMatch(/#capBg \{[^}]*background:#181A1E; border:2px solid #2A2E35;/);
    expect(html).toMatch(/#cap \{[^}]*text-wrap:balance;/);
    expect(html).not.toContain('border-left:6px solid');
    // the A6 palettes are not in the page data (two lime-only JS branches keep a literal but never run on the brand palette)
    for (const a6 of ['#1E3BFF', '#FF5A36', '#F3EFE6', '#A8E000', '#5B6CFF']) expect(html).not.toContain(a6);
  });
  it('places captions inside the band and scales (never clips) the shot stage above it', () => {
    const c = compileShotScene(bundle(), { capture: capture(), style: { brand: BRAND, captionBand: BAND } });
    const st = c.lineage.style!;
    expect(st.captionBand).toEqual({ top: 1118, bottom: 1298 });
    expect(st.captionBand!.top).toBeGreaterThanOrEqual(BAND.top);
    expect(st.captionBand!.bottom).toBeLessThanOrEqual(BAND.bottom);
    expect(st.fit).toBe('PER_SHOT');
    expect(st.stageH).toBeLessThan(st.captionBand!.top - 192);
    const html = c.files.find((f) => f.path === 'index.html')!.content;
    // A7 step 6: no static shrink of every shot (the 0.65 wrapper left a small window on an empty canvas); each shot is
    // measured once before the first frame and scaled down only when it is taller or wider than the stage
    expect(html).not.toContain('camw');
    expect(html).toContain(`var FITH = ${st.stageH - 16}, FITW = `);
    expect(html).toContain('if (!FITTED) fitAll();');
    expect(html).toContain('if (kids.length && bot - top > FITH) k = FITH / (bot - top);');
    expect(html).toMatch(/r\.cam\.style\.transform = r\.fit < 1 \? 'scale\(' \+ r\.fit \+ '\)'/);
    expect(html).toContain(`width:${1080 - 2 * 70}px; height:${st.stageH}px; display:flex;`);
    expect(html).toMatch(new RegExp(`#capBg \{ left:60px; top:${st.captionBand!.top}px;`));
  });
  it('without a profile style the A6 look is unchanged (palette rotation, safe-zone captions, no style in lineage)', () => {
    const c = compileShotScene(bundle(), { capture: capture() });
    expect(c.lineage.style).toBeUndefined();
    expect(new Set(c.lineage.shots!.map((s) => s.palette)).size).toBeGreaterThanOrEqual(3);
    const html = c.files.find((f) => f.path === 'index.html')!.content;
    expect(html).not.toContain('fitAll');
    expect(html).toContain('background:rgba(11,11,12,0.86); }');
    expect(html).toContain('r.cam.style.transform = camT(x.cam, k);');
  });
  it('creative QA checks the brand canvas instead of rewarding palette variety', () => {
    const b = bundle();
    const branded = compileShotScene(b, { capture: capture(), style: { brand: BRAND } });
    const plain = compileShotScene(b, { capture: capture() });
    const ck = (l: typeof plain.lineage, expectBrand?: boolean) => creativePacingQa({ bundle: b, lineage: l, demoReceiptCleared: true, ...(expectBrand ? { expectBrand } : {}) }).checks.find((k) => k.id === 'brand_canvas')!.status;
    expect(ck(branded.lineage)).toBe('PASS');
    expect(ck(plain.lineage, true)).toBe('FAIL');
    expect(ck(plain.lineage)).toBe('NOT_MEASURED');
    expect(creativePacingQa({ bundle: b, lineage: plain.lineage }).checks.map((k) => k.id)).not.toContain('palette_variety');
  });
});

describe('A7 P0-4 pre-render creative gate', () => {
  const hard = (g: ReturnType<typeof creativeGate>) => Object.fromEntries(g.hard.map((c) => [c.id, c.status]));
  it('passes the A6 V2 shot scene (proof backed by a cleared demo receipt) and records guideline notes', () => {
    const b = bundle();
    const c = compileShotScene(b, { capture: capture(), measuredVoiceSec: MEASURED });
    const g = creativeGate({ bundle: b, lineage: c.lineage, timing: 'MEASURED', measuredVoiceSec: MEASURED, demoReceiptCleared: true });
    expect(g.verdict).not.toBe('FAIL');
    expect(hard(g)).toMatchObject({ shots_present: 'PASS', card_share: 'PASS', max_same_type_run: 'PASS', hook_visible_at_0: 'PASS', proof_coverage: 'PASS', words_on_screen_ceiling: 'PASS', caption_cps: 'PASS' });
    expect(g.guidelines.map((k) => k.id)).not.toContain('pixel_scene_gap');
    expect(g.note).toMatch(/not creative approval/);
  });
  it('owner standards 5/6 (B4 review): a bare time in a heading or an unscoped "no AI" fails the gate; scoped wording passes', () => {
    const b0 = bundle();
    const withBeat1 = (patch: (x: CreativeBundle['beats'][number]) => void) => { const nb = structuredClone(b0); patch(nb.beats[1]!); return nb; };
    const c = compileShotScene(b0, { capture: capture(), measuredVoiceSec: MEASURED });
    const gate = (b: CreativeBundle) => creativeGate({ bundle: b, lineage: c.lineage, timing: 'MEASURED', measuredVoiceSec: MEASURED, demoReceiptCleared: true });
    expect(hard(gate(b0)).honest_wording).toBe('PASS');
    expect(wordingProblems(b0)).toEqual([]);
    const bare = withBeat1((x) => { x.shots![0]!.heading = 'Test render, 0.5 s'; });
    expect(hard(gate(bare)).honest_wording).toBe('FAIL');
    expect(gate(bare).verdict).toBe('FAIL');
    expect(wordingProblems(bare).join()).toMatch(/b2 shot 0: heading "Test render, 0\.5 s" has a bare time/);
    for (const ok of ['Frame at 0.5 s', 'Render took 226.8 s', 'Rendered in 4 min', '30.9 s test Short length']) expect(wordingProblems(withBeat1((x) => { x.shots![0]!.heading = ok; }))).toEqual([]);
    const noAi = withBeat1((x) => { x.narration = 'Test render done. No AI model runs during rendering.'; });
    expect(hard(gate(noAi)).honest_wording).toBe('FAIL');
    expect(wordingProblems(noAi).join()).toMatch(/"No AI model runs during rendering" says no AI without scope/);
    expect(wordingProblems(withBeat1((x) => { x.shots![0]!.words = ['No A.I.', 'render']; }))).toHaveLength(1);
    expect(wordingProblems(withBeat1((x) => { x.narration = 'No AI model draws the frames.'; }))).toEqual([]);
    // independent review and re-review (A7-38): realistic false positives and negatives
    const head = (h: string) => wordingProblems(withBeat1((x) => { x.shots![0]!.heading = h; }));
    for (const ok of ['30-second Short', '30 second Short', '2x faster', '1990s design', "'90s design", 'Save 3 hours a week', 'Cut 2 hours of meetings', '3 hours per report']) expect(head(ok), ok).toEqual([]);
    for (const bad of ['Built for teams, 0.5 s', 'Demo 0:45', 'Short, 12 min', 'Test render, 30s', '90s design']) expect(head(bad).join(), bad).toMatch(/has a bare time/);
    const say = (n: string) => wordingProblems(withBeat1((x) => { x.narration = n; }));
    for (const ok of ['No AI tool fixes a bad process.', 'No A.I. model draws the frames.', 'AI-free frames, every pixel from code.', 'There is no AI shortcut for judgement.', 'No AI policy?', 'Your team has no AI policy.']) expect(say(ok), ok).toEqual([]);
    for (const bad of ['No AI voice, just frames.', 'Made without AI.', 'This video is AI-free.', 'Zero AI used here.', 'No AI.', 'No AI at all.', 'We use zero AI.', 'Everything you see is AI-free.', 'No generative AI used.', 'Made without using AI.', 'This was not made with AI.', 'None of it is AI.', 'No AI model at render.', 'Every frame and voice is AI-free.']) expect(say(bad), bad).toHaveLength(1);
    // F03: a comparison label is exempt only when bound to its "with AI" pair in ONE typed component of ONE shot
    const shot0 = (patch: Record<string, unknown>) => wordingProblems(withBeat1((x) => { Object.assign(x.shots![0]!, patch); }));
    const F = 'f1';
    expect(shot0({ matrix: { cols: ['With AI', 'Without AI'], rows: [{ label: 'Draft', marks: ['yes', 'no'] }, { label: 'Edit', marks: ['yes', 'yes'] }] } })).toEqual([]);
    expect(shot0({ rows: [{ label: 'With AI', value: '20 min', factId: F }, { label: 'Without AI', value: '3 h', factId: F }] })).toEqual([]);
    expect(shot0({ chart: { kind: 'bar', unit: 'min', points: [{ label: 'With AI', value: 20 }, { label: 'No AI', value: 180 }], factIds: [F] } })).toEqual([]);
    expect(shot0({ heading: 'With AI vs. without AI' })).toEqual([]);
    // a "with AI" word elsewhere in the shot or beat no longer exempts other short phrases
    expect(shot0({ heading: 'No AI', words: ['With AI'] })).toHaveLength(1);
    expect(shot0({ heading: 'No AI' })).toHaveLength(1);
    expect(shot0({ heading: 'No AI', matrix: { cols: ['With AI', 'Manual'], rows: [] } })).toHaveLength(1);
    // only the paired label itself is exempt, never another phrase of the same shot
    expect(shot0({ heading: 'No AI at all', matrix: { cols: ['With AI', 'Without AI'], rows: [] } })).toHaveLength(1);
    expect(shot0({ rows: [{ label: 'Without AI', value: '3 h', factId: F }, { label: 'Manual', value: '2 h', factId: F }] })).toHaveLength(1);
    const twoShots = withBeat1((x) => { x.shots![0]!.heading = 'Without AI'; x.shots![1] = { ...x.shots![1]!, heading: 'With AI' }; });
    expect(wordingProblems(twoShots).join()).toMatch(/"Without AI" says no AI/);
    // F02: a time verb with a number and no unit fails anywhere; with a unit, a count or a year it passes
    for (const bad of ['Render took 154', 'Rendered in 2.5', 'It took 154.', 'Export done in 3', 'Render took about 40']) expect(head(bad).join(), bad).toMatch(/gives a time without a unit/);
    expect(say('The render took 154. Fast.').join()).toMatch(/"took 154" gives a time without a unit/);
    for (const ok of ['Render took 154 s', 'Rendered in 2.5 min', 'Took 3 tries', 'Rendered in 2024', 'Done in 3 steps', 'Took 40% less time', '1 in 3 teams']) expect(head(ok), ok).toEqual([]);
    // F02: more claim forms, rhetorical and answered questions, third-party statements
    for (const bad of ['We never used AI.', "AI wasn't used at all.", 'AI was never used here.', 'We did not use any AI.', 'This video is 100% human-made.', 'Who needs AI?', 'No AI? No problem.', 'Made without AI? Yes.', 'Is this made without AI?', 'Work Rewired runs without AI.', 'Kokoro has no AI.']) expect(say(bad), bad).toHaveLength(1);
    // closeout review: typographic apostrophes, sentence-wide scope, production verbs, our own names, answered questions
    for (const bad of ['We didn’t use AI.', 'AI wasn’t used at all.', 'No AI drew these frames, wrote these words, or voiced this.', 'No AI touched the frames, the script or the voice.', 'Written with no AI tools.', 'Built with zero AI tools.', 'Produced with no AI models.', 'WorkRewired has no AI.', 'Our pipeline runs without AI.', "No AI? We don't need it.", 'No AI? Not here.', 'AI-free? Absolutely.', 'Who even needs AI?', 'Does this video use AI? No.', 'Any AI in this Short? None.']) expect(say(bad), bad).toHaveLength(1);
    // the channel's own subject matter (people at work, tasks) is not a claim about this video
    for (const ok of ['Half of workers have never used AI at work.', "38% of workers don't use AI.", 'Without AI, a report takes 4 hours.', 'Most teams still write reports without AI.']) expect(say(ok), ok).toEqual([]);
    // a self-referencing label is never a comparison; only the paired component path is exempt
    expect(shot0({ chart: { kind: 'bar', unit: 'min', points: [{ label: 'With AI', value: 20 }, { label: 'This video: no AI', value: 180 }], factIds: [F] } })).toHaveLength(1);
    expect(shot0({ heading: 'Without AI', matrix: { cols: ['With AI', 'Without AI'], rows: [] } })).toHaveLength(1);
    expect(shot0({ heading: 'Ours without AI vs theirs with AI' })).toHaveLength(1);
    for (const bad of ['Render took 1540', 'Render took around 154', 'Export took nearly 3']) expect(head(bad).join(), bad).toMatch(/gives a time without a unit/);
    expect(head('Ready in 5, 4, 3')).toEqual([]);
    for (const ok of ['Canva has no AI.', 'Excel works without AI.', "Notion's free plan has no AI features.", 'Does your team have no AI policy? Many do.', 'AI was used for the script and voice.', 'Your inbox has no AI filter.']) expect(say(ok), ok).toEqual([]);
    // every viewer-facing text is checked, not only narration and headings
    expect(wordingProblems({ ...b0, title: 'No AI. Just code' }).join()).toMatch(/^title: "No AI"/);
    expect(wordingProblems({ ...b0, hook: { ...b0.hook, text: 'Made with no AI' } }).join()).toMatch(/^hook:/);
    expect(wordingProblems({ ...b0, cta: 'Follow for more AI-free videos' }).join()).toMatch(/^cta:/);
    expect(wordingProblems({ ...b0, disclosures: ['No AI used'] }).join()).toMatch(/^disclosures:/);
    expect(wordingProblems({ ...b0, voice: { ...b0.voice, lines: [{ beatId: 'b1', text: 'Hi.', say: 'This video uses no AI.' }] } }).join()).toMatch(/^b1:/);
  });
  it('blocks a claimed demonstration without a cleared demo receipt (proof is a hard rule only when claimed)', () => {
    const b = bundle();
    const c = compileShotScene(b, { capture: capture(), measuredVoiceSec: MEASURED });
    const g = creativeGate({ bundle: b, lineage: c.lineage, timing: 'MEASURED', measuredVoiceSec: MEASURED, demoReceiptCleared: false });
    expect(g.verdict).toBe('FAIL');
    expect(gateFailures(g).join(' ')).toMatch(/^proof_coverage=/);
    const nb = { ...b, claimsDemonstration: false };
    const g2 = creativeGate({ bundle: nb, lineage: c.lineage, timing: 'MEASURED', measuredVoiceSec: MEASURED, demoReceiptCleared: false });
    expect(hard(g2)).not.toHaveProperty('proof_coverage');
    expect(g2.guidelines.find((k) => k.id === 'proof_coverage')).toBeDefined();
  });
  it('blocks the VIDEO_01 shape: one text card per beat (no shots), mostly cards, a run of one shot type', () => {
    const b = bundle();
    const lineage = { ...compileShotScene(b, { capture: capture() }).lineage, shots: undefined };
    const g = creativeGate({ bundle: { ...b, claimsDemonstration: false }, lineage: { ...lineage, beats: lineage.beats.map((x) => ({ ...x, template: 'title' })) }, timing: 'PLANNED' });
    expect(g.verdict).toBe('FAIL');
    expect(hard(g)).toMatchObject({ shots_present: 'FAIL', card_share: 'FAIL', max_same_type_run: 'FAIL', caption_readability: 'NOT_MEASURED' });
    expect(g.hard.find((k) => k.id === 'card_share')!.value).toBe(1);
  });
  it('a planned scene is gated on timing-free rules only; captions are checked on the measured scene', () => {
    const b = bundle();
    const c = compileShotScene(b, { capture: capture() });
    const g = creativeGate({ bundle: b, lineage: c.lineage, timing: 'PLANNED', demoReceiptCleared: true });
    expect(g.hard.map((k) => k.id)).not.toContain('caption_cps');
    expect(g.guidelines.map((k) => k.id).filter((id) => id.startsWith('caption_'))).toEqual([]);
  });
  it('words: the guideline exempts checklist/endcard (role exception), the hard ceiling does not', () => {
    const b = bundle();
    const c = compileShotScene(b, { capture: capture(), measuredVoiceSec: MEASURED });
    const shots = c.lineage.shots!.map((s) => (s.type === 'checklist' ? { ...s, words: 15 } : s));
    const g = creativeGate({ bundle: b, lineage: { ...c.lineage, shots }, timing: 'MEASURED', measuredVoiceSec: MEASURED, demoReceiptCleared: true });
    expect(g.guidelines.find((k) => k.id === 'max_words_on_screen')!.status).toBe('PASS');
    expect(hard(g).words_on_screen_ceiling).toBe('PASS');
    const g2 = creativeGate({ bundle: b, lineage: { ...c.lineage, shots: shots.map((s) => (s.type === 'checklist' ? { ...s, words: 17 } : s)) }, timing: 'MEASURED', measuredVoiceSec: MEASURED, demoReceiptCleared: true });
    expect(hard(g2).words_on_screen_ceiling).toBe('FAIL');
  });
  it('a caption-display miss that the pacing QA only warns about is a hard failure before the render', () => {
    const b = bundle();
    const c = compileShotScene(b, { capture: capture(), measuredVoiceSec: MEASURED });
    const captions = [{ s: 0.2, e: 0.7, text: 'Hi.' }, ...(c.lineage.captions ?? []).filter((k) => k.s >= 1)];
    expect(creativePacingQa({ bundle: b, lineage: { ...c.lineage, captions } }).checks.find((k) => k.id === 'caption_min_display')!.status).toBe('WARN');
    const g = creativeGate({ bundle: b, lineage: { ...c.lineage, captions }, timing: 'MEASURED', measuredVoiceSec: MEASURED, demoReceiptCleared: true });
    expect(hard(g).caption_min_display).toBe('FAIL');
    expect(g.verdict).toBe('FAIL');
  });
});
