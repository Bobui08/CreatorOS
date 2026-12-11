// A7 Professional Mode: a native LumReels composition inside the WR gates (safety, facts, measured timing, WR overlay).
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { CREATIVE_BUNDLE_EXAMPLE, CreativeBundleSchema, type CreativeBundle } from '@wr/contracts';
import { bundleStrings, captionBlock, DEFAULT_CAPTION, DEFAULT_PRESENTATION, forbiddenWordingProblems, parsePresentation } from '../src/native-composition.ts';
import { outsideRequiredZone, PLATFORM_ZONES, REQUIRED_ZONE } from '../src/safe-zones.ts';
import { assembleNativeScene, compileScene, compositionChecks, compositionNumberProblems, compositionSafetyProblems, creativeGate, NATIVE_LAYOUT, packFileOrder, visibleStrings } from '../src/index.ts';

const PAGE = (body = '', js = 'var b = WR.beats[0]; el.style.transform = "translateX(" + (t * 20).toFixed(1) + "px)";') => `<!doctype html>
<html lang="en"><head><meta charset="UTF-8" />
<link rel="stylesheet" href="./lib/fonts/fonts.css" />
<script src="./lib/vendor/gsap.min.js"></script>
<script src="./lib/runtime/scene.js"></script>
<style>#root { position:relative; width:1080px; height:1920px; background:#0B0B0C; } .dot { position:absolute; width:80px; height:80px; background:#C6FF00; }</style>
</head><body><div id="root"><div id="dot" class="dot"></div>${body}</div>
<script>
(function () { var el = document.getElementById('dot');
VideoScene.define({ render: function (t) { ${js} } }); })();
</script></body></html>`;
const NONE = new Set<string>();

describe('A7 Professional Mode: composition safety (before any TTS)', () => {
  it('a plain page that loads only engine lib files passes', () => {
    expect(compositionSafetyProblems(PAGE(), NONE)).toEqual([]);
  });
  it.each([
    ['a remote script', PAGE('<script src="https://cdn.example/x.js"></script>')],
    ['fetch', PAGE('', 'fetch("data.json");')],
    ['Math.random', PAGE('', 'el.style.opacity = Math.random();')],
    ['a timer', PAGE('', 'setTimeout(function () {}, 5);')],
    ['Date', PAGE('', 'var d = new Date();')],
    ['an iframe', PAGE('<iframe src="x.html"></iframe>')],
    ['a reserved wr- id', PAGE('<div id="wr-cap">x</div>')],
    ['a WR assignment', PAGE('', 'window.WR = {};')],
    ['eval', PAGE('', 'eval("1");')],
    ['storage', PAGE('', 'localStorage.x = 1;')],
    ['an unknown asset', PAGE('<img src="assets/media-0123456789abcdef.png" />')],
    ['a local file outside lib', PAGE('<img src="../secrets.png" />')],
    ['a redefined runtime', PAGE('', 'VideoScene.define = null;')],
    // A7 review: locking the runtime or styling WR's overlay would silently drop the captions, brand and AI tag
    ['a frozen runtime', PAGE('<script>Object.freeze(VideoScene)</script>')],
    ['a runtime made read-only', PAGE('', 'Object.defineProperty(window.VideoScene, "define", { writable: false });')],
    ['an attribute selector on WR ids', PAGE('<style>[id^=wr]{visibility:hidden}</style>')],
    ['a WR class selector', PAGE('<style>.wr-a{opacity:0}</style>')],
    ['a shadow DOM', PAGE('', 'el.attachShadow({ mode: "open" });')],
  ])('refuses %s', (_why, html) => {
    expect(compositionSafetyProblems(html, NONE).length).toBeGreaterThan(0);
  });
  it('needs scene.js in <head>, one define and a root', () => {
    expect(compositionSafetyProblems(PAGE().replace('<script src="./lib/runtime/scene.js"></script>', ''), NONE).join()).toMatch(/lib\/runtime\/scene\.js/);
    expect(compositionSafetyProblems(PAGE('', 'VideoScene.define({ render: function () {} });'), NONE).join()).toMatch(/exactly once \(found 2\)/);
    expect(compositionSafetyProblems(PAGE().replace('id="root"', 'id="stage"'), NONE).join()).toMatch(/no <div id="root">/);
  });
  it("a checked picture of this request is allowed; another one is not", () => {
    const p = 'assets/media-0123456789abcdef.png';
    expect(compositionSafetyProblems(PAGE(`<img src="${p}" />`), new Set([p]))).toEqual([]);
    expect(compositionSafetyProblems(PAGE(`<img src="assets/media-fedcba9876543210.png" />`), new Set([p])).length).toBeGreaterThan(0);
  });
});

describe('A7 Professional Mode: every number on screen cites a fact', () => {
  it('reads text between tags and text-like JS strings, not CSS, transforms, colours or path data', () => {
    const html = PAGE('<p>Email 6 h</p>', 'el.textContent = "Admin 4 h"; el.style.transform = "translate(10px, 20px)"; el.style.color = "#1a2b3c"; el.setAttribute("d", "M10 20 L30 40"); el.style.background = "rgba(0,0,0,.5)"; el.style.boxShadow = "0 0 " + n + "px rgba(198,255,0,0.8)";');
    const v = visibleStrings(html);
    expect(v).toEqual(expect.arrayContaining(['Email 6 h', 'Admin 4 h']));
    expect(v.join('|')).not.toMatch(/translate|#1a2b3c|M10|rgba/);
  });
  it('a number in no fact or narration line fails; a sourced one passes', () => {
    expect(compositionNumberProblems(PAGE('<p>Email 6 h, saved 7 days</p>'), ['Email 6 to 2'])).toEqual(['number 7 in "Email 6 h, saved 7 days" is in no brief fact or narration line']);
    expect(compositionNumberProblems(PAGE('<p>Email 6 h</p>', 'el.textContent = "2 h";'), ['Email 6 to 2'])).toEqual([]);
    expect(compositionNumberProblems(PAGE('', 'el.innerHTML = "<div class=\\"c1\\">A</div>";'), [])).toEqual([]);
    expect(compositionNumberProblems(PAGE('', 'el.innerHTML = "<b>Saved 9 h</b>";'), [])).toEqual(['number 9 in "Saved 9 h" is in no brief fact or narration line']);
    expect(compositionNumberProblems(PAGE('', 'el.textContent = "it\\u2019s \\u00b7 ok";'), [])).toEqual([]);
    expect(compositionNumberProblems(PAGE('<p>&#9654; Rebuild &#x2713;</p>', 'el.innerHTML = "&#10003; done";'), [])).toEqual([]);
  });
});

function bundleWith(comp: CreativeBundle['composition']): CreativeBundle {
  return CreativeBundleSchema.parse({ ...structuredClone(CREATIVE_BUNDLE_EXAMPLE), composition: comp });
}

describe('A7 Professional Mode: the contract and the pack', () => {
  it('composition SFX must name a beat; the page has its own cap (the beat plan keeps 24k)', () => {
    const r = CreativeBundleSchema.safeParse({ ...structuredClone(CREATIVE_BUNDLE_EXAMPLE), composition: { html: PAGE(), sfx: [{ beatId: 'nope', at: 0.2, name: 'pop' }] } });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toMatch(/unknown beat nope/);
    const big = PAGE('<p>' + 'x'.repeat(30_000) + '</p>');
    expect(() => bundleWith({ html: big, sfx: [] })).not.toThrow();
    expect(() => bundleWith({ html: PAGE('<p>' + 'x'.repeat(70_000) + '</p>'), sfx: [] })).toThrow();
  });
  it('PROFESSIONAL puts the native contract right after the rules; STANDARD never sends it', () => {
    expect(packFileOrder({ production: 'PROFESSIONAL', artefactKinds: [], demo: false }).slice(0, 3)).toEqual(['core.md', 'standards.md', 'native-composition.md']);
    expect(packFileOrder({ production: 'STANDARD', artefactKinds: [], demo: false })).not.toContain('native-composition.md');
    expect(packFileOrder({ artefactKinds: [], demo: false })).not.toContain('native-composition.md');
  });
});

describe('A7 Professional Mode: assembly on the measured scene', () => {
  const b0 = bundleWith({ html: PAGE(), sfx: [{ beatId: 'b2', at: 0.5, name: 'pop' }, { beatId: 'b1', at: 0.25, name: 'whoosh', gain: -18 }] });
  const measured = Object.fromEntries(b0.beats.map((x, i) => [x.id, 2 + i]));
  const compiled = compileScene(b0, { measuredVoiceSec: measured });
  const asm = () => assembleNativeScene({ bundle: b0, composition: b0.composition!, compiled, media: {}, facts: [], brand: { background: '#0B0B0C', accent: '#C6FF00', text: '#F4F2EC' }, source: 'FIXTURE' });

  it('injects WR data before </head> with the measured beats and captions; the page is kept verbatim (root gets the measured length)', () => {
    const a = asm();
    const html = a.files.find((f) => f.path === 'index.html')!.content;
    expect(html).toContain(b0.composition!.html.split('<div id="root">')[1]!);
    expect(html).toContain(`<div id="root" data-composition-id="main" data-start="0" data-duration="${compiled.lineage.totalSec}" data-fps="30" data-width="1080" data-height="1920">`);
    const data = JSON.parse(/<script type="application\/json" id="wr-data">([\s\S]*?)<\/script>/.exec(html)![1]!);
    expect(data.totalSec).toBe(compiled.lineage.totalSec);
    expect(data.beats.map((x: { id: string; s: number }) => [x.id, x.s])).toEqual(compiled.lineage.beats.map((x) => [x.id, x.startSec]));
    expect(data.captions).toEqual(compiled.lineage.captions);
    expect(data.layout).toEqual(NATIVE_LAYOUT);
    expect(html.indexOf('id="wr-chrome-js"')).toBeLessThan(html.indexOf('VideoScene.define('));
    expect(html).toContain('AI-ASSISTED');
  });
  it('the WR overlay draws the caption of the moment on every frame and fixes the measured length', () => {
    const html = asm().files.find((f) => f.path === 'index.html')!.content;
    const data = /id="wr-data">([\s\S]*?)<\/script>/.exec(html)![1]!;
    const js = /<script id="wr-chrome-js">([\s\S]*?)<\/script>/.exec(html)![1]!;
    class El {
      style: Record<string, unknown> = {};
      attrs: Record<string, string> = {};
      kids: El[] = [];
      className = '';
      innerHTML = '';
      own: string;
      constructor(own = '') {
        this.own = own;
      }
      get textContent(): string { return this.own + this.kids.map((k) => k.textContent).join(''); }
      set textContent(v: string) { this.own = v; this.kids = []; }
      get firstChild() { return this.kids[0] ?? null; }
      removeChild(k: El) { this.kids = this.kids.filter((x) => x !== k); }
      appendChild(k: El) { this.kids.push(k); }
      setAttribute(k: string, v: string) { this.attrs[k] = v; }
      getAttribute(k: string) { return this.attrs[k] ?? null; }
    }
    const els: Record<string, El> = {};
    const root = { appendChild(c: { innerHTML: string }) { for (const m of c.innerHTML.matchAll(/id="([\w-]+)"/g)) els[m[1]!] = new El(); } };
    const document = { getElementById: (id: string) => (id === 'wr-data' ? { textContent: data } : id === 'root' ? root : els[id] ?? null), createElement: () => new El(), createTextNode: (t: string) => new El(t) };
    let spec: { duration: number; setup: () => unknown; render: (t: number) => void } | null = null;
    const window: Record<string, unknown> = { VideoScene: { define: (o: typeof spec) => { spec = o; }, prog: (t: number, s: number, d: number) => Math.max(0, Math.min(1, (t - s) / d)) } };
    vm.runInNewContext(js, { window, document, Object, JSON, Math, Error });
    let drawn = -1;
    (window.VideoScene as { define: (o: unknown) => void }).define({ render: (t: number) => { drawn = t; } });
    spec!.setup();
    const c = compiled.lineage.captions![1]!;
    spec!.render((c.s + c.e) / 2);
    expect(drawn).toBe((c.s + c.e) / 2);
    expect(els['wr-cap']!.textContent).toBe(c.text);
    expect(spec!.duration).toBe(compiled.lineage.totalSec);
    expect(Object.keys(els)).toEqual(['wr-brand', 'wr-ai', 'wr-capbg', 'wr-cap']);
  });
  it('SFX are placed on the measured beat starts; the voice and music are WR\'s', () => {
    const a = asm();
    const audio = JSON.parse(a.files.find((f) => f.path === 'audio.json')!.content);
    const start = new Map(compiled.lineage.beats.map((x) => [x.id, x.startSec]));
    expect(audio.sfx).toEqual([{ t: Math.round((start.get('b1')! + 0.25) * 1000) / 1000, name: 'whoosh', gain: -18 }, { t: Math.round((start.get('b2')! + 0.5) * 1000) / 1000, name: 'pop', gain: -15 }]);
    expect(audio.voice).toEqual(JSON.parse(compiled.files.find((f) => f.path === 'audio.json')!.content).voice);
    expect(a.lineage.native!.checks.every((c) => c.status === 'PASS')).toBe(true);
  });
  it('a cue past its beat fails the gate; the shot-plan rules do not apply to native frames', () => {
    const late = bundleWith({ html: PAGE(), sfx: [{ beatId: 'b1', at: 29, name: 'pop' }] });
    const c = compileScene(late, { measuredVoiceSec: measured });
    const a = assembleNativeScene({ bundle: late, composition: late.composition!, compiled: c, media: {}, facts: [], brand: null, source: 'FIXTURE' });
    const g = creativeGate({ bundle: late, lineage: a.lineage, timing: 'MEASURED', measuredVoiceSec: measured });
    expect(g.verdict).toBe('FAIL');
    expect(g.hard.find((x) => x.id === 'composition_sfx')).toMatchObject({ status: 'FAIL' });
    const ok = creativeGate({ bundle: b0, lineage: asm().lineage, timing: 'MEASURED', measuredVoiceSec: measured });
    expect(ok.hard.map((x) => x.id)).not.toContain('shots_present');
    expect(ok.hard.map((x) => x.id)).toEqual(expect.arrayContaining(['composition_safety', 'composition_numbers', 'composition_sfx', 'honest_wording']));
  });
});

describe('A7 CR-01 adaptive composition: the page places WR\'s overlay per beat, inside the area no platform covers', () => {
  const Z = REQUIRED_ZONE;
  const ids = ['b1', 'b2', 'b3'];
  it('the required zone is the union of the published Shorts / Reels / TikTok overlays', () => {
    expect(Z).toMatchObject({ x0: Math.max(...PLATFORM_ZONES.map((p) => p.left)), y0: Math.max(...PLATFORM_ZONES.map((p) => p.top)), y1: 1920 - Math.max(...PLATFORM_ZONES.map((p) => p.bottom)) });
    expect(outsideRequiredZone([Z.x0, Z.y0, Z.x1, Z.y0 + 100])).toBe(0);
    expect(outsideRequiredZone([Z.x0, 1500, Z.x1, 1600])).toBeGreaterThan(0); // the old fixed caption band (y 1400-1570) sits under the platform UI
    expect(outsideRequiredZone([Z.x0, Z.lowFromY + 10, Z.x1, Z.lowFromY + 100])).toBeGreaterThan(0); // the TikTok button column
  });
  it('no presentation file: the default placement; a valid per-beat placement is used as written', () => {
    expect(parsePresentation(null, ids)).toEqual({ presentation: DEFAULT_PRESENTATION, problems: [] });
    const r = parsePresentation(JSON.stringify({ captions: { b2: { style: 'bare', x: Z.x0, y: Z.y0 + 60, w: 600, size: 56, align: 'left', emphasis: true }, b3: { x: Z.x0, y: 700, w: 660, size: 46 } }, brand: { default: 'top-left', b1: 'none', b3: 'bottom-left' }, disclosure: 'top-right' }), ids);
    expect(r.problems).toEqual([]);
    expect(r.presentation.captions.b2).toEqual({ style: 'bare', x: Z.x0, y: Z.y0 + 60, w: 600, size: 56, align: 'left', emphasis: true });
    expect(r.presentation.brand).toMatchObject({ default: 'top-left', b1: 'none', b3: 'bottom-left' });
    expect(outsideRequiredZone(captionBlock(DEFAULT_CAPTION))).toBe(0);
  });
  it('refuses a caption outside the safe area, tiny or narrow captions, a brand that never shows, a shared corner and unknown keys', () => {
    const p = (o: unknown) => parsePresentation(JSON.stringify(o), ids).problems.join(' | ');
    expect(p({ captions: { b1: { y: 1500 } } })).toMatch(/captions\.b1: the caption block .* leaves the area no platform covers/);
    expect(p({ captions: { b1: { size: 30, w: 300 } } })).toMatch(/size 30 outside 40-64 px.*width 300 under 420 px/);
    expect(p({ brand: { default: 'none' } })).toMatch(/the brand mark must show in at least one beat/);
    expect(p({ brand: { b3: 'top-right' } })).toMatch(/beat b3: the brand mark and the AI disclosure share the top-right corner/);
    expect(p({ disclosure: 'none' })).toMatch(/the AI disclosure is always shown/);
    expect(p({ captions: { b9: {} }, layout: 1, brand: { b1: 'middle' } })).toMatch(/captions\.b9 is not a beat id.*unknown key "layout"|unknown key "layout".*captions\.b9/);
    expect(parsePresentation('{nope', ids).problems[0]).toMatch(/is not a JSON object/);
    // a caption on the AI tag or the brand of its beat is refused; hiding the brand in that beat frees its corner
    expect(p({ captions: { b2: { style: 'bare', x: 120, y: 320, w: 760, size: 58 } } })).toMatch(/beat b2: the caption block \[120, 320, 880, .*\] overlaps the AI disclosure \(top-right\)/);
    expect(p({ captions: { b2: { x: 120, y: 300, w: 420, size: 46 } } })).toMatch(/beat b2: .* overlaps the brand mark \(top-left\)/);
    expect(p({ captions: { b2: { x: 120, y: 300, w: 420, size: 46 } }, brand: { b2: 'none' } })).toBe('');
    expect(p({ captions: { b2: { x: 120, y: 360, w: 760, size: 56 } } })).toBe('');
  });
});

describe('RCV-04: the brief\'s forbidden wording is a real gate', () => {
  const F = ['100% free', 'legal advice', 'guaranteed', 'unlimited'];
  it('a negated disclaimer passes; the forbidden claim, any case or spacing, is refused; parts of other words are not matches', () => {
    expect(forbiddenWordingProblems('This is a reading of published terms, not legal advice.', F)).toEqual([]);
    expect(forbiddenWordingProblems("It isn't guaranteed, and it is never unlimited.", F)).toEqual([]);
    expect(forbiddenWordingProblems('Here is some LEGAL\n  advice for creators', F)).toEqual([expect.stringMatching(/uses forbidden wording "legal advice"/)]);
    expect(forbiddenWordingProblems('Results guaranteed! A 100% free voice.', F)).toHaveLength(2);
    expect(forbiddenWordingProblems('paralegal advice; guaranteedly', F)).toEqual([]);
  });
  it('bundle strings skip ids and sources; a page with forbidden wording fails composition_wording', () => {
    expect(bundleStrings({ id: 'legal advice', beats: [{ narration: 'a', sourceIds: ['guaranteed'], caption: 'b' }] })).toEqual(['a', 'b']);
    const b = bundleWith({ html: PAGE('<div>Unlimited voices, guaranteed.</div>'), sfx: [] });
    const c = compositionChecks({ bundle: b, composition: b.composition!, facts: [], mediaPaths: NONE, forbidden: F });
    expect(c.find((x) => x.id === 'composition_wording')).toMatchObject({ status: 'FAIL', value: 2 });
    const ok = bundleWith({ html: PAGE('<div>Not legal advice.</div>'), sfx: [] });
    expect(compositionChecks({ bundle: ok, composition: ok.composition!, facts: [], mediaPaths: NONE, forbidden: F }).find((x) => x.id === 'composition_wording')!.status).toBe('PASS');
    expect(compositionChecks({ bundle: ok, composition: ok.composition!, facts: [], mediaPaths: NONE }).some((x) => x.id === 'composition_wording')).toBe(false);
  });
});
