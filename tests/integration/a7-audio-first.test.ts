// A7 P0-1 (owner amendment A1, audio first): the queue measures the narration with the render's own local TTS BEFORE the
// storyboard is final, retimes beats on the measured lengths, and renders on exactly those stems (sha-checked).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { compileScene, FakeEngine, type CreativeAgent, type FakeEngineOptions } from '@wr/production';
import { tmpDir } from '@wr/testing';
import { WS } from './helpers.ts';
import { PILOT, drainProduction, fxBundle, fxPilotRequest, fxProfile, fxShotBundle, seedPilot } from './production-fixtures.ts';

const agentWith = (bundle: () => unknown): CreativeAgent => ({
  id: 'fx-audio', label: 'FIXTURE', capability: () => ({ stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 24_000 }), health: async () => ({ available: true, reason: null }),
  invoke: async () => ({ outcome: 'OK', text: JSON.stringify(bundle()), tokensIn: null, tokensOut: null }),
});
const agent = agentWith(() => fxShotBundle());
// beat 2 speaks for 12 s in a 9 s beat: VIDEO_01's overlap shape, unless the storyboard is retimed on measured speech
const longB2 = (spoken: string) => (spoken.endsWith(' 2') ? 12 : 2);
const MEASURED = { b1: 2, b2: 12, b3: 2, b4: 2 };

function setup(eo: FakeEngineOptions = {}, mutate?: (e: FakeEngine) => void, a: CreativeAgent = agent) {
  const clock = new FakeClock('2026-12-08T12:00:00.000Z');
  const dataDir = tmpDir('wr-a7af-');
  const engine = new FakeEngine(eo);
  mutate?.(engine);
  const svc = new AppService({ dataDir, clock, withOwnerAuthority: true, productionEngine: async () => engine });
  const owner = svc.ownerPrincipal();
  seedPilot(svc, owner);
  svc.production.setAgents([a]);
  svc.production.createRequest(owner, WS, PILOT, fxPilotRequest('r1', { creative: undefined }));
  return { svc, clock, owner, engine, dataDir };
}
type X = ReturnType<typeof setup>;
const st = (x: X) => x.svc.production.status(x.owner, WS, PILOT, 'r1');
const stage = (x: X, s: string) => st(x).stages.find((y) => y.stage === s)!;
const detail = (x: X, s: string) => stage(x, s).accepted?.detail as Record<string, any> | undefined;
function findFiles(dir: string, re: RegExp, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) findFiles(f, re, out);
    else if (re.test(f.replace(/\\/g, '/'))) out.push(f);
  }
  return out;
}

describe('A7 audio-first production (P0-1)', () => {
  it('measures every line once, retimes the long beat, renders on the measured stems and passes the narration audit', async () => {
    const expectedTotal = compileScene(fxShotBundle(), { measuredVoiceSec: MEASURED }).lineage.totalSec;
    const x = setup({ voiceSec: longB2, durationSec: expectedTotal });
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(x.engine.calls.synthVoice).toBe(1);
    const sb = detail(x, 'STORYBOARD')!;
    expect(sb.timing).toBe('MEASURED_TTS');
    expect(sb.retimed).toBeGreaterThanOrEqual(1);
    expect(sb.totalSec).toBe(expectedTotal);
    // b2 (12 s of speech) is lengthened; the short beats are trimmed to their lines, but never below the 30 s floor
    const beats = compileScene(fxShotBundle(), { measuredVoiceSec: MEASURED }).lineage.beats;
    expect(beats[1]!.endSec - beats[1]!.startSec).toBeGreaterThanOrEqual(12.5);
    expect(sb.totalSec).toBeGreaterThanOrEqual(30);
    expect(sb.totalSec).toBeLessThan(36);
    expect(sb.voice).toMatchObject({ speaker: 'am_michael', engine: 'fixture', guard: 'ENFORCED' });
    expect(sb.voice.stems.map((s: { dur: number }) => s.dur)).toEqual([2, 12, 2, 2]);
    const manifest = findFiles(x.dataDir, /\/voice_manifest\.json$/);
    expect(manifest).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(manifest[0]!, 'utf8'))).toMatchObject({ schema: 'wr.voice-manifest/1', speaker: 'am_michael' });
    const rd = detail(x, 'RENDER')!;
    expect(rd.voiceTiming.overlaps).toEqual([]);
    expect(rd.voiceTiming.cacheMismatch).toEqual([]);
    expect(rd.voiceTiming.unmatched).toEqual([]);
    expect(rd.voiceTiming.timeline.voice.map((v: { file: string }) => v.file)).toEqual(sb.voice.stems.map((s: { file: string }) => s.file));
    const renderJson = findFiles(x.dataDir, /\/render\.json$/);
    expect(JSON.parse(fs.readFileSync(renderJson[0]!, 'utf8')).voiceSeed).toMatchObject({ status: 'SEEDED', stems: 4 });
    expect(detail(x, 'TECH_QA')).toMatchObject({ verdict: 'PASS', findings: [] });
    expect(JSON.parse(fs.readFileSync(findFiles(x.dataDir, /\/techqa\.json$/)[0]!, 'utf8')).audio.tech).toEqual({ status: 'PASS', findings: [], notMeasured: [] });
    x.svc.close();
  });

  it('RCV-03: when silencedetect gave no result, the audio tech QA is NOT_MEASURED, never PASS', async () => {
    const x = setup({ voiceSec: longB2, durationSec: compileScene(fxShotBundle(), { measuredVoiceSec: MEASURED }).lineage.totalSec, probe: { silenceSegments: undefined as never } });
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(JSON.parse(fs.readFileSync(findFiles(x.dataDir, /\/techqa\.json$/)[0]!, 'utf8')).audio.tech).toEqual({ status: 'NOT_MEASURED', findings: [], notMeasured: ['SILENCE (no silencedetect result)'] });
    x.svc.close();
  });

  it('without retiming the same narration would overlap (the gate measures, it does not trust the plan)', () => {
    const planned = compileScene(fxShotBundle());
    const b2 = planned.lineage.voiceLines.findIndex((v) => v.beatId === 'b2');
    const t = (JSON.parse(planned.files.find((f) => f.path === 'audio.json')!.content).voice.lines as Array<{ t: number }>).map((l) => l.t);
    expect(t[b2]! + MEASURED.b2).toBeGreaterThan(t[b2 + 1]!);
  });

  it('a failed local TTS blocks the storyboard (no render); a timeout is retryable', async () => {
    const x = setup({ voiceSynthError: 'kokoro exited 1' });
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'STORYBOARD').job).toMatchObject({ state: 'BLOCKED' });
    expect(stage(x, 'STORYBOARD').job!.reason).toMatch(/^VOICE_SYNTH_FAILED: kokoro exited 1/);
    expect(stage(x, 'STORYBOARD').accepted).toBeNull();
    expect(x.engine.calls.render).toBe(0);
    x.svc.close();
    const y = setup({ voiceSynthError: 'TIMEOUT after 1200000 ms' });
    y.svc.production.start(y.owner, WS, PILOT, 'r1');
    await drainProduction(y.svc, y.clock, { maxSteps: 3 });
    expect(stage(y, 'STORYBOARD').job).toMatchObject({ state: 'RETRYABLE', attempts: 1, reason: 'VOICE_SYNTH_FAILED: TIMEOUT after 1200000 ms' });
    await drainProduction(y.svc, y.clock);
    expect(stage(y, 'STORYBOARD').job).toMatchObject({ state: 'FAILED_FINAL', attempts: 3 });
    expect(y.engine.calls.synthVoice).toBe(3);
    expect(y.engine.calls.render).toBe(0);
    y.svc.close();
  });

  it('a TTS that voiced another speaker is refused (one narrator per video)', async () => {
    const x = setup({ voiceUsed: 'af_heart' });
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'STORYBOARD').job!.reason).toMatch(/^VOICE_CONSISTENCY: TTS job voice af_heart is not am_michael/);
    expect(x.engine.calls.render).toBe(0);
    x.svc.close();
  });

  it('an engine that cannot measure narration blocks the storyboard', async () => {
    const x = setup({}, (e) => Object.defineProperty(e, 'synthVoice', { value: undefined }));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'STORYBOARD').job!.reason).toMatch(/^VOICE_SYNTH_UNAVAILABLE/);
    x.svc.close();
  });

  it('a measured stem changed after the storyboard blocks the re-render (redo STORYBOARD to measure again)', async () => {
    const x = setup();
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(detail(x, 'TECH_QA')?.verdict).toBe('PASS');
    const stem = findFiles(x.dataDir, /\/storyboard[^/]*\/voice\/voice-[0-9a-f]{12}\.wav$|\/voice\/voice-[0-9a-f]{12}\.wav$/).filter((f) => !/[\\/]out[\\/]audio[\\/]/.test(f));
    expect(stem.length).toBe(4);
    fs.appendFileSync(stem[0]!, 'tampered');
    x.svc.production.redo(x.owner, WS, PILOT, 'r1', 'RENDER');
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'RENDER').job!.reason).toMatch(/^VOICE_STEMS_MISSING/);
    x.svc.close();
  });

  it('compiles agent shots on the profile brand canvas and caption band; a brand change re-runs the storyboard only', async () => {
    const x = setup({}, undefined, agentWith(() => fxShotBundle()));
    const brand = { background: '#101113', accent: '#C7F94E', text: '#F5F5F0', fonts: ['Manrope'], fontsVerified: false, palette: { surface: '#181A1E' } };
    x.svc.production.setCreativeProfile(x.owner, WS, PILOT, fxProfile({ revision: 2, brand, captions: { note: 'band', wpmTarget: [170, 195], band: { top: 1110, bottom: 1305 } } }));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    const lin = () => {
      const f = findFiles(x.dataDir, /\/scene_lineage\.json$/).sort((a, b) => fs.statSync(a).mtimeMs - fs.statSync(b).mtimeMs);
      expect(f.length, 'the storyboard wrote its scene lineage').toBeGreaterThan(0);
      return JSON.parse(fs.readFileSync(f.pop()!, 'utf8'));
    };
    expect(lin().style).toMatchObject({ brand: true, captionBand: { top: 1118, bottom: 1298 } });
    expect(new Set(lin().shots.map((s: { palette: string }) => s.palette))).toEqual(new Set(['brand']));
    const sb1 = stage(x, 'STORYBOARD').accepted!.receiptId;
    expect(x.engine.calls.synthVoice).toBe(1);
    // same look, other profile text: nothing re-runs
    x.svc.production.setCreativeProfile(x.owner, WS, PILOT, fxProfile({ revision: 3, brand, captions: { note: 'band', wpmTarget: [170, 195], band: { top: 1110, bottom: 1305 } }, tagline: 'Other words' }));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'STORYBOARD').accepted!.receiptId).toBe(sb1);
    // another accent: the storyboard (and everything after it) is redone; the narration is measured again
    x.svc.production.setCreativeProfile(x.owner, WS, PILOT, fxProfile({ revision: 4, brand: { ...brand, accent: '#FF5A5F' }, captions: { note: 'band', wpmTarget: [170, 195], band: { top: 1110, bottom: 1305 } } }));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'STORYBOARD').accepted!.receiptId).not.toBe(sb1);
    expect(x.engine.calls.synthVoice).toBe(2);
    expect(stage(x, 'TECH_QA').accepted?.detail).toMatchObject({ verdict: 'PASS' });
    x.svc.close();
  });
});

describe('A7 pre-render creative gate in the queue (P0-4)', () => {
  it('blocks a one-card-per-beat bundle before any TTS or render, and leaves the gate report for the owner', async () => {
    const x = setup({}, undefined, agentWith(() => fxBundle()));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    const j = stage(x, 'STORYBOARD').job!;
    expect(j.state).toBe('BLOCKED');
    expect(j.reason).toMatch(/^CREATIVE_GATE: shots_present=0 .*card_share=1 /);
    expect(x.engine.calls.synthVoice).toBe(0);
    expect(x.engine.calls.render).toBe(0);
    const rep = findFiles(x.dataDir, /\/creative_gate\.json$/);
    expect(rep).toHaveLength(1);
    expect(JSON.parse(fs.readFileSync(rep[0]!, 'utf8'))).toMatchObject({ kind: 'PRE_RENDER_CREATIVE_GATE', timing: 'PLANNED', verdict: 'FAIL' });
    x.svc.close();
  });

  it('a claimed demonstration with no recorded proof is blocked; a passing scene records the gate (notes, never approval)', async () => {
    const x = setup({}, undefined, agentWith(() => fxShotBundle({ claimsDemonstration: true })));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'STORYBOARD').job!.reason).toMatch(/^CREATIVE_GATE: proof_coverage=0 /);
    x.svc.close();
    const y = setup();
    y.svc.production.start(y.owner, WS, PILOT, 'r1');
    await drainProduction(y.svc, y.clock);
    const g = detail(y, 'STORYBOARD')!.gate;
    expect(g).toMatchObject({ verdict: 'PASS_WITH_NOTES', timing: 'MEASURED' });
    expect(g.notes).toContain('max_subject_hold');
    const rep = JSON.parse(fs.readFileSync(findFiles(y.dataDir, /\/creative_gate\.json$/)[0]!, 'utf8'));
    expect(rep.hard.every((c: { status: string }) => c.status === 'PASS')).toBe(true);
    expect(st(y).release.contentQa).toBe('HUMAN_PLAYBACK_REQUIRED');
    y.svc.close();
  });

  it('the measured scene is gated again: narration too fast for readable captions blocks after TTS, before the render', async () => {
    const lines = ['b1', 'b2', 'b3', 'b4'].map((id) => ({ beatId: id, text: 'Twelve tiny words packed into one breathless narration line right here now.' }));
    const x = setup({ voiceSec: () => 0.4 }, undefined, agentWith(() => fxShotBundle({ voice: { speaker: 'am_michael', lines } })));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(stage(x, 'STORYBOARD').job!.reason).toMatch(/^CREATIVE_GATE: caption_cps=\d/);
    expect(x.engine.calls.synthVoice).toBe(1);
    expect(x.engine.calls.render).toBe(0);
    x.svc.close();
  });

  it('identical narration lines share one measured stem (one file, registered once) and still render', async () => {
    const lines = [{ beatId: 'b1', text: 'Same line.' }, { beatId: 'b2', text: 'Same line.' }, { beatId: 'b3', text: 'Other line here.' }, { beatId: 'b4', text: 'Same line.' }];
    const x = setup({}, undefined, agentWith(() => fxShotBundle({ voice: { speaker: 'am_michael', lines } })));
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    const v = detail(x, 'STORYBOARD')!.voice;
    expect(v.stems).toHaveLength(4);
    expect(new Set(v.stems.map((s: { file: string }) => s.file)).size).toBe(2);
    expect(detail(x, 'RENDER')!.voiceTiming.cacheMismatch).toEqual([]);
    expect(detail(x, 'TECH_QA')).toMatchObject({ verdict: 'PASS' });
    x.svc.close();
  });
});


describe('A7 post-render automated creative QA (P0-5)', () => {
  it('reviews the rendered master: contact sheet of every shot + risk frames; a pass still needs the owner playback', async () => {
    const x = setup({ review: { sceneChanges: [9, 18, 27] } });
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    const cq = detail(x, 'CONTENT_QA')!;
    expect(cq).toMatchObject({ verdict: 'HUMAN_PLAYBACK_REQUIRED', autoCreative: 'AUTO_CHECKS_PASSED_HUMAN_PLAYBACK_REQUIRED', autoFailures: [] });
    expect(x.engine.calls.review).toBe(1);
    const rep = JSON.parse(fs.readFileSync(findFiles(x.dataDir, /\/creative_qa\.json$/)[0]!, 'utf8'));
    expect(rep.kind).toBe('POST_RENDER_CREATIVE_QA');
    expect(rep.contactSheet.times.filter((t: { why: string }) => t.why.endsWith('(mid)'))).toHaveLength(4);
    expect(rep.reviewerChecklist.length).toBeGreaterThanOrEqual(10);
    expect(x.svc.production.artifacts(x.owner, WS, PILOT, 'r1').some((a) => a.file.endsWith('contact_sheet.jpg') && a.mediaType === 'image/jpeg')).toBe(true);
    // no leftover copy of the master in the review dir
    expect(findFiles(x.dataDir, /\/review\/master\.mp4$/)).toEqual([]);
    expect(st(x).release).toMatchObject({ state: 'HUMAN_PLAYBACK_PENDING', contentQa: 'HUMAN_PLAYBACK_REQUIRED' });
    x.svc.close();
  });

  it('an automated FAIL (a blank shot) is final: a later human PASS cannot release that master', async () => {
    const probe = setup();
    probe.svc.production.start(probe.owner, WS, PILOT, 'r1');
    await drainProduction(probe.svc, probe.clock);
    const lin = JSON.parse(fs.readFileSync(findFiles(probe.dataDir, /\/scene_lineage\.json$/)[0]!, 'utf8'));
    probe.svc.close();
    const s2 = lin.shots[1];
    const x = setup({ review: { blankAt: [Math.round(((s2.s + s2.e) / 2) * 100) / 100] } });
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(detail(x, 'CONTENT_QA')).toMatchObject({ verdict: 'FAIL', autoCreative: 'FAIL', autoFailures: ['no_blank_shot=1'] });
    expect(st(x).release.contentQa).toBe('FAIL');
    x.svc.production.recordHumanReview(x.owner, WS, PILOT, 'r1', { artifactId: st(x).master!.id, verdict: 'PASS', notes: 'FIXTURE: tries to override' });
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(st(x).release).toMatchObject({ contentQa: 'FAIL', state: 'CONTENT_QA_FAIL' });
    x.svc.close();
  });

  it('an engine that cannot review leaves the automated QA NOT_MEASURED (never a pass)', async () => {
    const x = setup({ review: { error: 'ffmpeg missing' } });
    x.svc.production.start(x.owner, WS, PILOT, 'r1');
    await drainProduction(x.svc, x.clock);
    expect(detail(x, 'CONTENT_QA')).toMatchObject({ verdict: 'HUMAN_PLAYBACK_REQUIRED', autoCreative: 'NOT_MEASURED_HUMAN_PLAYBACK_REQUIRED' });
    x.svc.close();
  });
});
