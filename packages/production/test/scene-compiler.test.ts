import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CreativeBundleSchema, type CreativeBundle } from '@wr/contracts';
import { captionBreakProblem, captionChunks, captionSemanticProblems, captionSemanticProblemsByLine, compileScene, estSpeechSec, jsLiteral, VOICE_OFFSET_SEC } from '../src/scene-compiler.ts';
import { audioSpecProblems, sceneFileProblems } from '../src/engine-lumreels.ts';

const L = (template: NonNullable<CreativeBundle['beats'][number]['layout']>['template'], heading: string, items: string[] = [], illustration = false, sub = '') => ({ template, heading, sub, items, illustration });

function bundle(over: Partial<CreativeBundle> = {}): CreativeBundle {
  const spec = [
    [0, 3, L('title', 'Free AI voiceover on your PC')],
    [3, 10, L('stat', '82M', [], false, 'parameters, open weights')],
    [10, 18, L('terminal', 'Install', ['pip install kokoro'], true)],
    [18, 26, L('waveform', 'Runs offline', [], true, 'generated locally')],
    [26, 33, L('steps', 'Three steps', ['Install', 'Pick a voice', 'Generate'])],
    [33, 40, undefined],
    [40, 45, L('endcard', 'Try it tonight', [], false, 'Apache-2.0')],
  ] as const;
  const beats = spec.map(([s, e, layout], i) => ({
    id: `b${i + 1}`, startSec: s, endSec: e, purpose: 'explain', visual: 'v', motion: '', transition: 'cut',
    narration: `Line ${i + 1} short.`, caption: `Caption ${i + 1}`, assets: [], sfx: i === 2 ? ['typing', 'not-a-sound'] : [],
    ...(layout ? { layout } : {}),
  }));
  return CreativeBundleSchema.parse({
    schemaVersion: 'wr.creative-bundle/1', title: 'T', hook: { text: 'h', startSec: 0, endSec: 3 }, audienceHypothesis: 'a', claims: [], claimsDemonstration: false,
    voice: { speaker: 'am_michael', lines: beats.map((b) => ({ beatId: b.id, text: b.narration })) }, beats, music: { style: 'chill', gain: 0.5 },
    safeZones: { topPx: 220, bottomPx: 420, sidePx: 60 }, cta: 'c', disclosures: [], assets: [], ...over,
  });
}

describe('A6 S6 scene compiler', () => {
  it('is deterministic and emits exactly the two authored files', () => {
    const a = compileScene(bundle()), b = compileScene(bundle());
    expect(a.files.map((f) => f.path)).toEqual(['index.html', 'audio.json']);
    expect(a).toEqual(b);
    expect(a.lineage.filesSha256['index.html']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('places one voice line per beat at beat start + offset, with a Kokoro speaker the engine accepts', () => {
    const c = compileScene(bundle());
    const audio = JSON.parse(c.files[1]!.content);
    expect(audio.voice.lines.map((l: { t: number }) => l.t)).toEqual([0, 3, 10, 18, 26, 33, 40].map((s) => s + VOICE_OFFSET_SEC));
    expect(audioSpecProblems(audio)).toEqual([]);
    expect(audio.music).toMatchObject({ style: 'chill', gain: -14 });
    expect(audio.sfx.some((s: { name: string }) => s.name === 'not-a-sound')).toBe(false);
    expect(audio.sfx.find((s: { t: number }) => s.t === 10).name).toBe('typing');
    expect(audio.sfx.every((s: { t: number }) => s.t < 45)).toBe(true);
  });

  it('records templates, the caption-card fallback and the illustration flag in the lineage', () => {
    const c = compileScene(bundle());
    expect(c.lineage.beats.map((x) => x.template)).toEqual(['title', 'stat', 'terminal', 'waveform', 'steps', 'card', 'endcard']);
    expect(c.lineage.beats.filter((x) => x.illustration).map((x) => x.id)).toEqual(['b3', 'b4']);
    expect(c.lineage.fitIssues).toEqual([]);
  });

  it('flags narration estimated to overrun its beat', () => {
    const b = bundle();
    const long = 'word '.repeat(20).trim();
    const c = compileScene({ ...b, voice: { ...b.voice, lines: b.voice.lines.map((l) => (l.beatId === 'b1' ? { ...l, text: long } : l)) } });
    expect(c.lineage.fitIssues).toEqual([{ beatId: 'b1', estSec: estSpeechSec(long), availSec: 2.8 }]);
  });

  it('never lets agent text reach the page raw (escaped data, textContent only, restricted lint words absent)', () => {
    const evil = '</script><img src=x onerror=1> iframe file: eval( open("x")';
    const b = bundle();
    const c = compileScene({ ...b, beats: b.beats.map((x, i) => (i === 0 ? { ...x, layout: { ...x.layout!, heading: evil.slice(0, 70) }, caption: evil } : x)) });
    const html = c.files[0]!.content;
    expect(html).not.toContain('</script><img');
    for (const re of [/\biframe\b/i, /\bfile:/i, /\beval\s*\(/, /\bopen\s*\(\s*["'`]/, /Math\.random\s*\(/, /Date\.now\s*\(/, /innerHTML/, /https?:\/\//]) expect(html).not.toMatch(re);
    expect(html).toContain('data-duration="45"');
    expect(html).toMatch(/VideoScene|V\.define\(/);
    expect(html).toContain('./lib/runtime/scene.js');
    expect(html).toContain('./lib/vendor/gsap.min.js');
  });

  it('round-trips string values through the escaped literal', () => {
    const v = { a: 'x"\\</script>\u2028 ü 😀', n: [1.5, true, null], o: { k: '' } };
    expect(JSON.parse(jsLiteral(v))).toEqual(v);
    expect(jsLiteral('ab')).toBe('"\\u0061\\u0062"');
  });

  it('times caption chunks inside the beat by the speech-rate model', () => {
    const cc = captionChunks('Kokoro is an open weight text to speech model. It runs on your own computer for free.', 10, 18);
    expect(cc.length).toBeGreaterThan(1);
    expect(cc[0]!.s).toBeCloseTo(10 + VOICE_OFFSET_SEC, 5);
    expect(cc.at(-1)!.e).toBeCloseTo(17.95, 5);
    for (const c of cc) expect(c.text.length).toBeLessThanOrEqual(38 + 20);
    for (let i = 1; i < cc.length; i++) expect(cc[i]!.s).toBeGreaterThanOrEqual(cc[i - 1]!.s);
  });

  it('pins the Kokoro engine in audio.json (no TTS probing that the offline guard would deny)', () => {
    const a = JSON.parse(compileScene(bundle()).files.find((f) => f.path === 'audio.json')!.content);
    expect(a.voice.engine).toBe('kokoro');
    expect(audioSpecProblems(a)).toEqual([]);
  });

  it('estimates digits as spoken words (TTS reads numbers out)', () => {
    expect(estSpeechSec('It needs Python 3.10 or 3.12')).toBeGreaterThan(estSpeechSec('It needs Python ten or twelve'));
    expect(estSpeechSec('82M parameters')).toBeCloseTo(3 / 2.6, 2);
  });

  it('measured TTS lengths only lengthen beats, shift later beats, keep voice inside its beat, and are recorded', () => {
    const b = bundle();
    const planned = compileScene(b).lineage;
    expect(planned.timing).toEqual({ source: 'PLANNED', retimed: [] });
    const m = compileScene(b, { measuredVoiceSec: { b2: 9.2, b4: 1 } });
    expect(m.lineage.timing.source).toBe('MEASURED_TTS');
    expect(m.lineage.timing.retimed).toEqual([{ beatId: 'b2', plannedSec: 7, sec: 9.7, voiceSec: 9.2 }]);
    const bt = m.lineage.beats;
    expect(bt[1]).toMatchObject({ startSec: 3, endSec: 12.7 });
    expect(bt[2]!.startSec).toBe(12.7);
    expect(m.lineage.totalSec).toBe(47.7);
    for (let i = 1; i < bt.length; i++) expect(bt[i]!.startSec).toBe(bt[i - 1]!.endSec);
    expect(m.lineage.fitIssues).toEqual([]);
    expect(m.files.find((f) => f.path === 'audio.json')!.content).toContain('"t": 12.85');
    expect(() => compileScene(b, { measuredVoiceSec: { b2: Number.NaN } })).toThrow(/invalid/);
  });

  it('passes the adapter authored-file allowlist', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-scene-'));
    try {
      for (const f of compileScene(bundle()).files) fs.writeFileSync(path.join(dir, f.path), f.content);
      expect(sceneFileProblems(dir, dir)).toEqual([]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('A7 CR-05: caption chunks never change the meaning of a factual line', () => {
  const chunks = (l: string) => captionChunks(l, 0, 8).map((c) => c.text);
  it('keeps "never retried" with "for that input" (the VIDEO08 V4 defect)', () => {
    const c = chunks('A failing provider is never retried for that input; the code skips it.');
    expect(c.some((x) => /never retried for that input/.test(x))).toBe(true);
    expect(c.some((x) => /never retried$/.test(x))).toBe(false);
  });
  it('keeps a number with its unit and a determiner like "every" with its noun', () => {
    const c = chunks('Limit two: a hard timer on every Claude CLI call, 180 seconds by default, then the code kills the process tree.');
    expect(c).toContain('180 seconds by default,');
    expect(c.some((x) => /every Claude CLI call,/.test(x))).toBe(true);
    expect(chunks('The upload finished in 42 minutes on a laptop from two years ago today').some((x) => /42$/.test(x))).toBe(false);
  });
  it('a long bound phrase may run past the usual width, but never past the hard limit', () => {
    for (const l of ['It took 42 minutes and saved nothing measurable at all today for me.', 'Nothing in this list is ever sent anywhere without my approval of every single request first.']) {
      const c = captionChunks(l, 0, 9);
      expect(captionSemanticProblems(c)).toEqual([]);
      for (const x of c) expect(x.text.length).toBeLessThanOrEqual(52);
      expect(c.map((x) => x.text).join(' ')).toBe(l);
    }
  });
  it('the gate names a boundary that changes the meaning; ordinary breaks pass', () => {
    expect(captionSemanticProblems([{ text: 'A failing provider is never retried' }, { text: 'for that input.' }])).toEqual(['"provider is never retried | for that input.": "never retried" split from "for"']);
    expect(captionSemanticProblems([{ text: 'Five tests passed' }, { text: 'with scripted replies.' }])).toEqual([]);
    // the end of one beat's line and the start of the next are separate sentences: never one bound phrase
    const caps = [{ s: 0, text: 'FIXTURE narration 1' }, { s: 2, text: 'FIXTURE narration 2' }, { s: 4, text: 'It is never retried' }, { s: 5, text: 'for that input.' }];
    expect(captionSemanticProblemsByLine(caps, [{ id: 'b1', startSec: 0 }, { id: 'b2', startSec: 2 }, { id: 'b3', startSec: 4 }])).toEqual(['"It is never retried | for that input.": "never retried" split from "for"']);
    expect(captionSemanticProblems(caps)).toHaveLength(3); // joined across beats, "1 | FIXTURE" and "2 | It" would read as a number and its unit
    expect(captionBreakProblem(['180', 'seconds'], 1)).toMatch(/number "180" split from "seconds"/);
    expect(captionBreakProblem(['ends', 'here.', 'Next'], 2)).toBeNull();
  });
  it('every existing narration line of VIDEO08 V4 chunks without a meaning problem and loses no word', () => {
    for (const l of ['Three hard limits stop my agents looping.', 'Limit one: a call budget. Per exact input, at most one call plus one repair can answer, then it stops.', 'Limit three: single-use approval. Each live call needs my okay on its exact input. A used approval is refused.', "These limits ran in my project's tests on this PC. Five passed, with scripted replies, not live model runs.", 'Budget, timer, approval. Which one is your agent missing?']) {
      const c = captionChunks(l, 0, 9);
      expect(captionSemanticProblems(c)).toEqual([]);
      expect(c.map((x) => x.text).join(' ')).toBe(l);
    }
  });
});
