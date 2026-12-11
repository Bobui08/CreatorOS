// A7 quality-first: the proof probe measures, on the real page in an offline Chromium with the pinned engine runtime, whether a
// proof picture is really SHOWN (time on screen, size, opacity, not covered). Skipped when the engine checkout is absent.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makePng } from '@wr/testing';
import zlib from 'node:zlib';
import { CUT_LIMITS, detectTextRows, overlayProblems, probeProof, proofProblems, rowCutSides, rowCuts, textProofResults, type OverlaySample, type ProofReport, type TextFrag, type TextSample } from '../src/proof-probe.ts';
import { CREATIVE_BUNDLE_EXAMPLE, CreativeBundleSchema } from '@wr/contracts';
import { assembleNativeScene, compileScene } from '../src/index.ts';
import { captureStatement, codeCaptureHtml } from '../src/code-capture.ts';

const ENGINE = path.join(process.env.WR_LUMREELS_ROOT ?? 'E:/Downloads/lumreels', 'engine');
const have = fs.existsSync(path.join(ENGINE, 'runtime', 'scene.js'));

// shown: a full-width proof picture visible from 1s to 4s; covered: visible all the time but under an opaque panel;
// tiny: visible all the time at 200px; never: on the page but opacity 0; ghost: under an opaque pointer-events:none layer;
// gl: under a canvas
const PAGE = `<!doctype html><html><head><script src="./lib/vendor/gsap.min.js"></script><script src="./lib/runtime/scene.js"></script>
<style>#root{position:relative;width:1080px;height:1920px;background:#111;overflow:hidden} img{position:absolute;left:0}</style></head>
<body><div id="root">
<img id="shown" src="assets/shown.png" style="top:100px;width:1080px;opacity:0">
<img id="covered" src="assets/covered.png" style="top:900px;width:1080px">
<div style="position:absolute;left:0;top:880px;width:1080px;height:1000px;background:#222"></div>
<img id="tiny" src="assets/tiny.png" style="top:20px;width:200px">
<img id="never" src="assets/never.png" style="top:20px;left:400px;width:900px;opacity:0">
</div><script>VideoScene.define({ duration: 6, fps: 30, width: 1080, height: 1920, render: function (t) {
  document.getElementById('shown').style.opacity = t >= 1 && t < 4 ? '1' : '0';
} });</script></body></html>`;

const PAGE2 = `<!doctype html><html><head><script src="./lib/vendor/gsap.min.js"></script><script src="./lib/runtime/scene.js"></script>
<style>#root{position:relative;width:1080px;height:1920px;background:#111;overflow:hidden} img{position:absolute;left:0}</style></head>
<body><div id="root">
<img id="ghost" src="assets/ghost.png" style="top:300px;width:1080px">
<div style="position:absolute;left:0;top:280px;width:1080px;height:500px;background:#000;pointer-events:none"></div>
<img id="gl" src="assets/gl.png" style="top:1100px;width:1080px">
<canvas width="1080" height="500" style="position:absolute;left:0;top:1080px;width:1080px;height:500px"></canvas>
</div><script>VideoScene.define({ duration: 3, fps: 30, width: 1080, height: 1920, render: function (t) {} });</script></body></html>`;

describe.skipIf(!have)('A7 quality-first: proof probe on a real page', () => {
  it('measures time on screen and refuses covered, tiny and invisible pictures', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-proof-test-'));
    fs.mkdirSync(path.join(dir, 'assets'));
    for (const n of ['shown', 'covered', 'tiny', 'never']) fs.writeFileSync(path.join(dir, 'assets', `${n}.png`), makePng(1080, 600));
    fs.writeFileSync(path.join(dir, 'index.html'), PAGE);
    const targets = ['shown', 'covered', 'tiny', 'never'].map((id) => ({ id, src: `assets/${id}.png` }));
    const r = await probeProof(dir, ENGINE, targets, [{ id: 'b1', s: 0, e: 2 }, { id: 'b2', s: 2, e: 6 }]);
    const t = Object.fromEntries(r.targets.map((x) => [x.id, x]));
    expect(r.pageErrors).toEqual([]);
    expect(t.shown!.visibleSec).toBeGreaterThanOrEqual(2.8);
    expect(t.shown!.visibleSec).toBeLessThanOrEqual(3.2);
    expect(t.shown!.firstVisibleAt).toBeCloseTo(1, 0);
    expect(t.shown!.beats).toEqual(['b1', 'b2']);
    expect(t.covered!.visibleSec).toBe(0);
    expect(t.tiny!.visibleSec).toBe(0);
    expect(t.never!.visibleSec).toBe(0);
    expect(proofProblems(r, ['shown'])).toEqual([]);
    expect(proofProblems(r, ['covered', 'tiny', 'never'])).toHaveLength(3);
  }, 120_000);

  it('an opaque overlay that ignores the mouse, and a canvas drawn over the picture, still cover it', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-proof-test2-'));
    fs.mkdirSync(path.join(dir, 'assets'));
    for (const n of ['ghost', 'gl']) fs.writeFileSync(path.join(dir, 'assets', `${n}.png`), makePng(1080, 400));
    fs.writeFileSync(path.join(dir, 'index.html'), PAGE2);
    const r = await probeProof(dir, ENGINE, ['ghost', 'gl'].map((id) => ({ id, src: `assets/${id}.png` })), [{ id: 'b1', s: 0, e: 3 }]);
    expect(r.targets.map((x) => [x.id, x.visibleSec])).toEqual([['ghost', 0], ['gl', 0]]);
  }, 120_000);
});

// A7 V4: text rows of a proof picture must be shown whole. A synthetic "text" picture: dark, three rows of thin light strokes.
const ROWS_AT = [[40, 70], [120, 150], [200, 230]] as const;
const textLum = (w: number, h: number, extra: (x: number, y: number) => number | null = () => null) => {
  const lum = new Uint8Array(w * h).fill(20);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const e = extra(x, y);
      if (e !== null) lum[y * w + x] = e;
      else if (x >= 60 && x <= 1000 && x % 4 === 0 && ROWS_AT.some(([a, b]) => y >= a && y <= b)) lum[y * w + x] = 230;
    }
  return lum;
};
function pngFromLum(lum: Uint8Array, w: number, h: number): Buffer {
  const chunk = (t: string, d: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(t, 'latin1'), d]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = y * (w * 4 + 1) + 1 + x * 4;
      raw[o] = raw[o + 1] = raw[o + 2] = lum[y * w + x]!;
      raw[o + 3] = 255;
    }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

describe('A7 V4: text rows of a proof picture (pure parts)', () => {
  it('finds text rows; solid panels and tall blocks are not text', () => {
    // a solid bright panel 300-340 (all ink) and a tall striped block 360-599 (taller than a text row)
    const lum = textLum(1080, 600, (x, y) => (y >= 300 && y <= 340 && x >= 100 && x <= 900 ? 200 : y >= 360 && x >= 100 && x <= 900 && x % 4 === 0 ? 200 : null));
    expect(detectTextRows(lum, 1080, 600)).toEqual(ROWS_AT.map(([y0, y1]) => ({ y0, y1, x0: 60, x1: 1000 })));
  });

  it('a row is cut when the visible rect shows only part of it; whole, hidden or a sliver is not a cut', () => {
    const row = { y0: 40, y1: 70, x0: 60, x1: 1000 };
    expect(rowCutSides(row, [0, 0, 1080, 400])).toEqual([]);
    expect(rowCutSides(row, [200, 0, 900, 400])).toEqual(['left', 'right']);
    expect(rowCutSides(row, [0, 55, 1080, 400])).toEqual(['top']);
    expect(rowCutSides(row, [0, 100, 1080, 400])).toEqual([]);
    expect(rowCutSides(row, [0, 69, 1080, 400])).toEqual([]);
    expect(rowCutSides(row, [62, 0, 1080, 400])).toEqual([]);
    expect(rowCutSides(row, null)).toEqual([]);
  });

  it('only a cut that lasts minRunSec in one stretch while the picture is on screen is reported', () => {
    const row = { y0: 40, y1: 70, x0: 60, x1: 1000 };
    const cut = { on: true, vis: [200, 0, 900, 400] as [number, number, number, number] };
    const whole = { on: true, vis: [0, 0, 1080, 400] as [number, number, number, number] };
    const times = [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4];
    const run = (xs: Array<typeof cut>) => rowCuts([row], xs, times.slice(0, xs.length), 0.2);
    expect(CUT_LIMITS.minRunSec).toBe(0.6);
    expect(run([whole, cut, cut, cut, whole])).toEqual([{ ...row, sides: ['left', 'right'], from: 0.2, to: 0.6 }]);
    expect(run([whole, cut, cut, whole, cut, cut])).toEqual([]);
    expect(run([cut, cut, { ...cut, on: false }, cut])).toEqual([]);
  });

  it('the gate names every cut row with its time', () => {
    const rep: ProofReport = { version: 'wr.proof-probe/2', stepSec: 0.2, samples: 10, durationSec: 2, pageErrors: [], targets: [{ id: 'a-code', src: 'x.png', visibleSec: 2, longestRunSec: 2, firstVisibleAt: 0, maxWidthPx: 1080, maxOpacity: 1, beats: ['b1'], textRows: 3, cutRows: [{ y0: 40, y1: 70, x0: 60, x1: 1000, sides: ['left'], from: 0.2, to: 0.8 }] }] };
    expect(proofProblems(rep, ['a-code'])).toEqual(['a-code: a crop or the frame edge cuts text rows of the picture for >= 0.6s (show each row whole or not at all): row y 40-70 cut left at 0.2-0.8s']);
    rep.targets[0]!.cutRows = [];
    expect(proofProblems(rep, ['a-code'])).toEqual([]);
  });
});

// cropped: object-fit none, panned so every row is cut left and right until 1.5 s, then whole; a 0.4 s re-crop at 2.0-2.4 s
// clipped: a clip-path inset that cuts the first row at its top for the whole video
const PAGE3 = `<!doctype html><html><head><script src="./lib/vendor/gsap.min.js"></script><script src="./lib/runtime/scene.js"></script>
<style>#root{position:relative;width:1080px;height:1920px;background:#111;overflow:hidden} img{position:absolute;left:0}</style></head>
<body><div id="root">
<img id="cropped" src="assets/rows.png" style="top:100px;object-fit:none">
<img id="clipped" src="assets/rows2.png" style="top:1000px;width:1080px;clip-path:inset(50px 0 0 0)">
</div><script>VideoScene.define({ duration: 3, fps: 30, width: 1080, height: 1920, render: function (t) {
  var im = document.getElementById('cropped');
  var crop = t < 1.5 || (t >= 2 && t < 2.4);
  im.style.width = crop ? '700px' : '1080px'; im.style.height = crop ? '260px' : '400px';
  im.style.objectPosition = crop ? '-200px 0px' : '0px 0px';
} });</script></body></html>`;

describe.skipIf(!have)('A7 V4: cut text rows on a real page', () => {
  it('reports a crop that cuts rows for long enough, not a brief one; reads object-position and clip-path', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-proof-test3-'));
    fs.mkdirSync(path.join(dir, 'assets'));
    const png = pngFromLum(textLum(1080, 400), 1080, 400);
    fs.writeFileSync(path.join(dir, 'assets', 'rows.png'), png);
    fs.writeFileSync(path.join(dir, 'assets', 'rows2.png'), png);
    fs.writeFileSync(path.join(dir, 'index.html'), PAGE3);
    const r = await probeProof(dir, ENGINE, [{ id: 'cropped', src: 'assets/rows.png' }, { id: 'clipped', src: 'assets/rows2.png' }], [{ id: 'b1', s: 0, e: 3 }]);
    const t = Object.fromEntries(r.targets.map((x) => [x.id, x]));
    expect(r.pageErrors).toEqual([]);
    expect(t.cropped!.textRows).toBe(3);
    expect(t.cropped!.cutRows!.map((c) => [c.y0, c.sides.sort().join('+'), c.from, c.to])).toEqual(ROWS_AT.map(([y0]) => [y0, 'left+right', 0, 1.4]));
    expect(t.clipped!.cutRows!.map((c) => [c.y0, c.sides.join('+')])).toEqual([[40, 'top']]);
    expect(proofProblems(r, ['cropped']).join('\n')).toMatch(/cropped: a crop or the frame edge cuts text rows .*row y 40-70 cut .* at 0-1\.4s/);
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------
// A7 CR-07: readable proof drawn as text (code captures, <pre>, <code>)
const frag = (k: string, x: number, y: number, o: Partial<TextFrag> = {}): TextFrag => ({ k, r: [x, y, x + 600, y + 60], cut: [], vis: 1, op: 1, ...o });
const seq = (n: number, f: (k: number) => TextFrag | null): TextSample[] => Array.from({ length: n }, (_, k) => ({ els: [{ id: 'p', frags: [f(k)].filter((x): x is TextFrag => !!x) }] }));
const T = (n: number) => Array.from({ length: n }, (_, k) => Math.round(k * 0.2 * 10) / 10);

describe('A7 CR-07 proof text classification', () => {
  it('a line held still and whole passes; a short slide-in that cuts it while moving is a transition, not a defect', () => {
    const s = seq(12, (k) => (k === 0 ? frag('a', 900, 300, { cut: ['right'], vis: 0.3 }) : frag('a', k === 1 ? 500 : 120, 300)));
    expect(textProofResults(s, T(12), 0.2)).toEqual([{ id: 'p', lines: 1, longestReadableSec: 1.8, problems: [] }]); // readable once it stops (0.6 s on)
  });
  it('characters hidden at the right edge while still change the meaning: refused at any duration', () => {
    const s = seq(16, (k) => frag('a', 120, 300, k >= 4 && k <= 5 ? { cut: ['right'], vis: 0.9 } : {}));
    expect(textProofResults(s, T(16), 0.2)[0]!.problems).toEqual([expect.stringMatching(/^p: characters hidden at the left\/right edge while the text is still .* at 0.8-1s$/)]);
  });
  it('a line cut at the bottom while still for 0.4 s is refused; a scroll that cuts rows for 0.4 s is not, but its rows are a flash', () => {
    const still = seq(12, (k) => frag('a', 120, 300, k >= 3 && k <= 4 ? { cut: ['bottom'], vis: 0.5 } : {}));
    expect(textProofResults(still, T(12), 0.2)[0]!.problems).toEqual([expect.stringMatching(/a line cut while still for >= 0.4s .* at 0.6-0.8s/)]);
    // V4 10.4-10.8 s: the code card scrolls; line 1616 passes through, cut, and is never held still
    const scroll = seq(6, (k) => (k >= 1 && k <= 3 ? frag('l1616', 120, 900 - k * 150, { cut: k === 2 ? [] : ['bottom'], vis: k === 2 ? 1 : 0.5 }) : null));
    const r = textProofResults(scroll, T(6), 0.2)[0]!;
    expect(r.problems).toEqual([expect.stringMatching(/^p: lines on screen but never held still and whole for 1.2s .* at 0.4-0.6s$/)]);
    expect(r.problems.join()).not.toMatch(/during a move/);
  });
  it('rows cut during a move for 0.6 s or more are refused; proof text over a caption is a collision', () => {
    const long = seq(10, (k) => frag('a', 120, 1200 - k * 40, k <= 3 ? { cut: ['bottom'], vis: 0.6 } : {}));
    // it never stops moving either, so it is also never readable
    expect(textProofResults(long, T(10), 0.2)[0]!.problems).toEqual([expect.stringMatching(/lines cut during a move or fade for >= 0.6s at 0-0.6s/), expect.stringMatching(/never held still and whole/)]);
    const hit = seq(10, (k) => frag('a', 120, 300, k >= 2 && k <= 4 ? { hit: 'never retried' } : {}));
    expect(textProofResults(hit, T(10), 0.2)[0]!.problems).toEqual([expect.stringMatching(/overlaps other visible text \("never retried"\) .* at 0.4-0.8s/)]);
  });
  it('a fading line is a transition; a page without proof text has no text problems', () => {
    const fade = seq(10, (k) => frag('a', 120, 300, { op: Math.min(1, 0.85 + k * 0.05), cut: k < 2 ? ['top'] : [], vis: k < 2 ? 0.7 : 1 }));
    expect(textProofResults(fade, T(10), 0.2)[0]!.problems).toEqual([]);
    expect(textProofResults(T(5).map(() => ({ els: [] })), T(5), 0.2)).toEqual([]);
    expect(proofProblems({ version: 'wr.proof-probe/2', stepSec: 0.2, samples: 1, durationSec: 1, targets: [], texts: [{ id: 'p', lines: 1, longestReadableSec: 0, problems: ['p: x'] }], pageErrors: [] }, [])).toEqual(['p: x']);
  });
});

const CAP = codeCaptureHtml(captureStatement('    const budget = AGENT_BUDGET.maxCallsPerDigest + AGENT_BUDGET.maxRepairs;', { source: 'packages/service/src/production-service.ts', fromLine: 1, highlight: [{ line: 1, text: '+' }] }), { id: 'good' });
// good: WR's capture slides in (0-0.4 s) and holds; clipped: a still card hides the '+' at its right edge (3.2-5 s);
// scroll: a code card scrolls past its rows in 0.4 s and is gone (5.4-5.8 s); hit: a caption sits on a still code line (6.4-8 s)
const PAGE_TEXT = `<!doctype html><html><head><script src="./lib/vendor/gsap.min.js"></script><script src="./lib/runtime/scene.js"></script>
<style>#root{position:relative;width:1080px;height:1920px;background:#111;overflow:hidden;color:#fff} .abs{position:absolute;left:120px} pre{margin:0;font:40px/1.5 monospace}</style></head>
<body><div id="root">
<div id="good" class="abs" style="top:300px">${CAP}</div>
<div id="card" class="abs" style="top:900px;width:620px;overflow:hidden;opacity:0"><pre data-proof-text="clipped">const budget = AGENT_BUDGET.maxCallsPerDigest + 1;</pre></div>
<div id="win" class="abs" style="top:1300px;width:760px;height:120px;overflow:hidden;opacity:0"><pre id="sc" data-proof-text="scroll">line one
line two
line three
line four
line five
line six</pre></div>
<pre id="still" class="abs" data-proof-text="hit" style="top:600px;opacity:0">maxRepairs: 1</pre>
<div id="cap" class="abs" style="top:604px;font:44px sans-serif;opacity:0">never retried</div>
</div><script>VideoScene.define({ duration: 8.6, fps: 30, width: 1080, height: 1920, render: function (t) {
  var g = document.getElementById('good');
  g.style.opacity = t < 3 ? '1' : '0';
  g.style.transform = 'translateX(' + (t < 0.4 ? Math.round((0.4 - t) / 0.4 * 960) : 0) + 'px)';
  document.getElementById('card').style.opacity = t >= 3.2 && t < 5 ? '1' : '0';
  document.getElementById('win').style.opacity = t >= 5.4 && t < 5.9 ? '1' : '0';
  document.getElementById('sc').style.transform = 'translateY(' + (-Math.round(Math.max(0, t - 5.4) / 0.4 * 300)) + 'px)';
  var h = t >= 6.4 && t < 8 ? '1' : '0';
  document.getElementById('still').style.opacity = h; document.getElementById('cap').style.opacity = h;
} });</script></body></html>`;

describe.skipIf(!have)('A7 CR-07 proof text on a real page', () => {
  it('passes a held code capture; names the clipped operator, the scroll flash and the caption collision', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-proof-text-'));
    fs.writeFileSync(path.join(dir, 'index.html'), PAGE_TEXT);
    const r = await probeProof(dir, ENGINE, [], []);
    expect(r.pageErrors).toEqual([]);
    const by = Object.fromEntries((r.texts ?? []).map((x) => [x.id, x]));
    expect(by.good!.problems).toEqual([]);
    // RCV-02: the probe reads WR's capture identity from the page (line span and the rows' exact text)
    const capRows = captureStatement('    const budget = AGENT_BUDGET.maxCallsPerDigest + AGENT_BUDGET.maxRepairs;', { source: 'packages/service/src/production-service.ts', fromLine: 1, highlight: [{ line: 1, text: '+' }] }).rows.map((x) => x.text).join('\n');
    expect(by.good).toMatchObject({ source: 'packages/service/src/production-service.ts', span: '1-1', text: capRows });
    expect(by.good!.longestReadableSec).toBeGreaterThanOrEqual(2);
    expect(by.clipped!.problems.join()).toMatch(/characters hidden at the left\/right edge/);
    expect(by.scroll!.problems.join()).toMatch(/never held still and whole/);
    expect(by.scroll!.problems.join()).not.toMatch(/during a move/);
    expect(by.hit!.problems.join()).toMatch(/overlaps other visible text \("never retried"\)/);
    expect(proofProblems(r, []).length).toBeGreaterThanOrEqual(3);
  }, 120_000);
});

// A7 independent review: what the probe cannot measure fails closed; WR's overlay is measured on every WR page
describe('A7 review: fail-closed text measurement and the WR overlay', () => {
  const Tn = (n: number) => Array.from({ length: n }, (_, k) => Math.round(k * 0.2 * 10) / 10);
  const one = (n: number, f: (k: number) => Partial<TextFrag>) => Array.from({ length: n }, (_, k) => ({ els: [{ id: 'a', frags: [{ k: '0', r: [120, 300, 800, 350] as [number, number, number, number], cut: [], vis: 1, op: 1, px: 40, ...f(k) }] }] }));
  it('a masked or exotic clip, covered text, small type and text outside the safe area are problems', () => {
    expect(textProofResults(one(10, () => ({ unk: true })), Tn(10), 0.2)[0]!.problems.join()).toMatch(/clip-path or mask WR cannot measure/);
    expect(textProofResults(one(10, (k) => ({ cov: k >= 2 && k <= 6 })), Tn(10), 0.2)[0]!.problems.join()).toMatch(/covered by an opaque layer .* at 0.4-1.2s/);
    expect(textProofResults(one(10, () => ({ px: 14 })), Tn(10), 0.2)[0]!.problems.join()).toMatch(/type under 30px/);
    expect(textProofResults(one(10, () => ({ r: [120, 1600, 800, 1650] })), Tn(10), 0.2)[0]!.problems.join()).toMatch(/outside the area no platform covers/);
    expect(textProofResults(one(10, () => ({})), Tn(10), 0.2)[0]!.problems).toEqual([]);
  });
  it('required code proof must be shown held and whole; the overlay problems are reported', () => {
    const rep = (texts: ProofReport['texts'], overlay: string[] | null = []): ProofReport => ({ version: 'wr.proof-probe/2', stepSec: 0.2, samples: 1, durationSec: 1, targets: [], texts, overlay, pageErrors: [] });
    // RCV-02: bound to the capture id, source, line span and exact text; two excerpts of one source are two obligations
    const A = { captureId: 'b2-1', artefactId: 'a-code', source: 'src/a.ts', span: '7-7', text: 'const a = 1;' };
    const B = { captureId: 'b4-1', artefactId: 'a-code', source: 'src/a.ts', span: '20-21', text: 'run();\n  done();' };
    const shown = (o: Partial<{ id: string; span: string; text: string; sec: number }>) => ({ id: o.id ?? 'b2-1', source: 'src/a.ts', span: o.span ?? '7-7', text: o.text ?? 'const a = 1;', lines: 1, longestReadableSec: o.sec ?? 1.4, problems: [] });
    expect(proofProblems(rep([shown({}), shown({ id: 'b4-1', span: '20-21', text: 'run();\n  done();' })]), [], [A, B])).toEqual([]);
    // only one of the two excerpts shown: the other is named
    expect(proofProblems(rep([shown({})]), [], [A, B])).toEqual([expect.stringMatching(/required code proof a-code \(b4-1, src\/a.ts lines 20-21\): not held .* \(longest 0s\)/)]);
    // the same source label with other text or other lines does not count
    expect(proofProblems(rep([shown({ text: 'const a = 2;' })]), [], [A]).join()).toMatch(/b2-1\): the capture on the page is not the one WR made/);
    expect(proofProblems(rep([shown({ span: '8-8' })]), [], [A]).join()).toMatch(/not the one WR made/);
    // an unrelated element with the right source but another id does not satisfy it
    expect(proofProblems(rep([shown({ id: 'pre#0' })]), [], [A]).join()).toMatch(/not held still and whole .*longest 0s/);
    expect(proofProblems(rep([shown({ sec: 0.6 })]), [], [A]).join()).toMatch(/\(longest 0.6s\)/);
    expect(proofProblems(rep([], ['WR overlay: x']), [])).toEqual(['WR overlay: x']);
  });
  it('overlayProblems: missing overlay, hidden or covered AI tag, hidden caption, caption off the safe area or on a corner mark', () => {
    const ok: OverlaySample = { chrome: true, ai: { op: 1, r: [648, 288, 888, 338], top: true }, cap: { op: 1, r: [120, 700, 780, 840], text: 'hi' }, brand: { op: 1, r: [120, 288, 420, 338] } };
    const t = [0, 0.2, 0.4];
    expect(overlayProblems([ok, ok, ok], t, 0.2)).toEqual([]);
    expect(overlayProblems([ok, { ...ok, chrome: false, ai: null, cap: null, brand: null }, ok], t, 0.2)).toEqual(['WR overlay: the WR overlay is missing at 0.2s']);
    expect(overlayProblems([ok, { ...ok, ai: { ...ok.ai!, top: false } }, { ...ok, ai: { ...ok.ai!, op: 0 } }], t, 0.2)).toEqual(['WR overlay: the AI-ASSISTED tag is hidden or covered at 0.2-0.4s']);
    // one hidden sample is a caption fade; 0.4 s hidden is a hidden caption
    expect(overlayProblems([{ ...ok, cap: { ...ok.cap!, op: 0 } }, ok, ok], t, 0.2)).toEqual([]);
    expect(overlayProblems([{ ...ok, cap: { ...ok.cap!, op: 0 } }, { ...ok, cap: { ...ok.cap!, op: 0 } }, ok], t, 0.2)).toEqual(['WR overlay: a caption with text is hidden at 0-0.2s']);
    expect(overlayProblems([ok, ok, { ...ok, cap: { ...ok.cap!, r: [120, 1100, 780, 1290] } }], t, 0.2)).toEqual(['WR overlay: the caption box leaves the area no platform covers at 0.4s']);
    expect(overlayProblems([{ ...ok, cap: { ...ok.cap!, r: [120, 300, 780, 440] } }, ok, ok], t, 0.2)).toEqual(['WR overlay: the caption box overlaps the AI tag or the brand mark at 0s']);
    // an empty caption between lines is not a hidden caption
    expect(overlayProblems([{ ...ok, cap: { ...ok.cap!, op: 0, text: '' } }], [0], 0.2)).toEqual([]);
  });
});

const PAGE_PLAIN = (head: string, body = '') => `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" />
<script src="./lib/vendor/gsap.min.js"></script>
<script src="./lib/runtime/scene.js"></script>${head}
<style>#root { position:relative; width:1080px; height:1920px; background:#0B0B0C; } .card { position:absolute; left:160px; top:600px; width:760px; height:420px; border-radius:32px; background:#16221a; }</style>
</head><body><div id="root"><div class="card"></div>${body}</div>
<script>VideoScene.define({ render: function (t) {} });</script></body></html>`;

describe.skipIf(!have)('A7 review: a WR page cannot hide WR\u2019s overlay (measured on the real page)', () => {
  const bundle = (html: string) => CreativeBundleSchema.parse({ ...structuredClone(CREATIVE_BUNDLE_EXAMPLE), composition: { html, sfx: [] } });
  const write = (html: string) => {
    const b = bundle(html);
    const compiled = compileScene(b, { measuredVoiceSec: Object.fromEntries(b.beats.map((x) => [x.id, 2])) });
    const a = assembleNativeScene({ bundle: b, composition: b.composition!, compiled, media: {}, facts: [], brand: { background: '#0B0B0C', accent: '#C6FF00', text: '#F4F2EC' }, source: 'FIXTURE' });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-overlay-'));
    for (const f of a.files) {
      fs.mkdirSync(path.dirname(path.join(dir, f.path)), { recursive: true });
      fs.writeFileSync(path.join(dir, f.path), 'encoding' in f && f.encoding === 'base64' ? Buffer.from(f.content, 'base64') : f.content);
    }
    return dir;
  };
  it('an intact page has no overlay problem; a page that hides the overlay without a wr- name, or locks the runtime, is caught', async () => {
    const good = await probeProof(write(PAGE_PLAIN('')), ENGINE, [], []);
    expect(good.overlay).toEqual([]);
    // the overlay is the root's last child: hidden by a structural selector the static check cannot know
    const hidden = await probeProof(write(PAGE_PLAIN('<style>#root > div:last-child { opacity: 0 }</style>')), ENGINE, [], []);
    expect(proofProblems(hidden, []).join('\n')).toMatch(/AI-ASSISTED tag is hidden or covered/);
    // a disguised freeze runs before WR's script: WR refuses to run instead of skipping the overlay
    const locked = await probeProof(write(PAGE_PLAIN('<script>Object["fre" + "eze"](window["Video" + "Scene"]);</script>')), ENGINE, [], []);
    expect(locked.pageErrors.join()).toMatch(/the page locked VideoScene/);
    expect(proofProblems(locked, []).join('\n')).toMatch(/the WR overlay is missing/);
  }, 120_000);
});
