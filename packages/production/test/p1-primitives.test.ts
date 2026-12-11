// A7 P1 (owner decision 3, amendments A2/A3/A5): typed primitives draw real data, real code and hashed pictures.
// The bundle names an artefact; the bytes come only from hashed, checked inputs. Text cards stay text cards.
import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { CreativeBundleSchema, type CreativeBundle } from '@wr/contracts';
import { compileScene, HERO_CODE_LINES, HERO_SWARM_LINES, HEROES_JS, HEROES_SHA256, jsLiteral, shotWords, STILL_DRIFT, SWARM_MORPH_AT, ZOOM_JS, type SceneInputs } from '../src/index.ts';
import { SWARM_MIN_SEC, SWARM_WORD_FORMED_SEC } from '../src/scene-shots.ts';
import { creativeGate } from '../src/creative-qa.ts';

const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
/** A real 1x1 PNG (bytes only matter for the hash check). */
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000000020001e221bc330000000049454e44ae426082', 'hex');
const JPG = Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.alloc(32, 7)]);
const base = { at: 0, heading: '', words: [] as string[], items: [] as string[], icons: [] as string[], strike: false, camera: 'still', illustration: false };
const SHOTS: Record<string, Record<string, unknown>> = {
  hero: { ...base, type: 'hero', heading: 'Drawn by code', hero: { id: 'particle_assemble', text: 'CODE' } },
  data_chart: { ...base, type: 'data_chart', heading: 'Render time', chart: { kind: 'bar', unit: 's', points: [{ label: 'Shot A', value: 1.5 }, { label: 'Shot B', value: 12 }], factIds: ['f1'] } },
  code_view: { ...base, type: 'code_view', heading: 'The source', code: { artefactId: 'a-code', lang: 'js', lines: ['const r = 150;', 'ctx.arc(x, y, r, 0, 6.28);'], highlight: [1] } },
  screen_capture: { ...base, type: 'screen_capture', heading: 'Rendering', media: { artefactId: 'a-cap', zoom: 1.4, focus: { x: 0.3, y: 0.6 } } },
  image: { ...base, type: 'image', heading: 'A photo', media: { artefactId: 'a-img' } },
  receipt_card: { ...base, type: 'receipt_card', heading: 'What it cost', rows: [{ label: 'Render', value: '$0', factId: 'f1' }, { label: 'Time', value: '12 s', factId: 'f2' }] },
  verdict_matrix: { ...base, type: 'verdict_matrix', heading: 'Code vs AI', matrix: { cols: ['Code', 'AI video'], rows: [{ label: 'Exact text', marks: ['yes', 'no'] }, { label: 'Editable', marks: ['yes', 'partial'] }] } },
  stat_counter: { ...base, type: 'stat_counter', heading: 'Frames', stat: { value: 1350, decimals: 0, prefix: '', unit: 'frames', factIds: ['f2'] } },
};
const ORDER = ['hero', 'data_chart', 'code_view', 'screen_capture', 'image', 'receipt_card', 'verdict_matrix', 'stat_counter'];
function bundle(over: (b: Record<string, unknown>) => void = () => {}): CreativeBundle {
  const beats = ORDER.map((t, i) => ({ id: `b${i + 1}`, startSec: i * 4, endSec: i * 4 + 4, purpose: 'show', visual: 'v', motion: 'm', transition: 'cut', narration: 'n', caption: 'c', assets: [], sfx: [], shots: [structuredClone(SHOTS[t]!)] }));
  const b: Record<string, unknown> = {
    schemaVersion: 'wr.creative-bundle/1', title: 'Built with code', hook: { text: 'Drawn by code', startSec: 0, endSec: 3 }, audienceHypothesis: 'A', claimsDemonstration: false,
    claims: [{ id: 'c1', text: 'It renders locally.', sourceIds: ['f1', 'f2'], kind: 'ESSENTIAL' }],
    voice: { speaker: 'am_michael', lines: beats.map((x) => ({ beatId: x.id, text: 'A short line here.' })) }, beats, music: { style: 'calm', gain: 0.3 }, safeZones: { topPx: 220, bottomPx: 420, sidePx: 60 }, cta: 'C', disclosures: [], assets: [],
  };
  over(b);
  return CreativeBundleSchema.parse(b);
}
const inputs = (): SceneInputs => ({
  media: { 'a-cap': { bytes: PNG, ext: 'png', sha256: sha(PNG), kind: 'capture', credit: 'Owner screen recording', width: 1080, height: 1920 }, 'a-img': { bytes: JPG, ext: 'jpg', sha256: sha(JPG), kind: 'image', credit: 'Photo: A. Person, CC BY 4.0', width: 1600, height: 900 } },
  code: { 'a-code': { sha256: 'c'.repeat(64), name: 'scene.js' } },
  factSources: { f1: 'example.org, 2026-12-01', f2: 'local render log, 2026-12-08' },
});
const issues = (b: unknown) => { const r = CreativeBundleSchema.safeParse(b); return r.success ? [] : r.error.issues.map((i) => i.message); };
const raw = () => JSON.parse(JSON.stringify(bundle())) as { beats: Array<{ shots: Array<Record<string, unknown>> }> } & Record<string, unknown>;

describe('A7 P1 contracts: typed payloads', () => {
  it('a typed shot needs its own payload and no other', () => {
    const b = raw();
    delete b.beats[1]!.shots[0]!.chart;
    b.beats[0]!.shots[0]!.rows = SHOTS.receipt_card!.rows;
    const m = issues(b);
    expect(m).toContain('beat b2 shot 1: data_chart needs "chart"');
    expect(m).toContain('beat b1 shot 1: "rows" is not allowed on hero');
  });
  it('numbers on screen cite facts that a claim already cites', () => {
    const b = raw();
    (b.claims as Array<{ sourceIds: string[] }>)[0]!.sourceIds = ['f1'];
    expect(issues(b)).toEqual(expect.arrayContaining(['beat b6 shot 1: fact f2 is not cited by any claim', 'beat b8 shot 1: fact f2 is not cited by any claim']));
  });
  it('a highlight points at a real code line; code lines are printable, untabbed and short', () => {
    const b = raw();
    (b.beats[2]!.shots[0]!.code as { highlight: number[] }).highlight = [2];
    expect(issues(b)).toContain('beat b3 shot 1: highlight 2 is past the last code line');
    const t = raw();
    (t.beats[2]!.shots[0]!.code as { lines: string[] }).lines = ['\tconst r = 150;', 'x'];
    expect(issues(t).length).toBeGreaterThan(0);
    const l = raw();
    (l.beats[2]!.shots[0]!.code as { lines: string[] }).lines = ['x'.repeat(45), 'y'];
    expect(issues(l).length).toBeGreaterThan(0);
    expect(issues(raw())).toEqual([]);
  });
  it('a chart highlight points at a real point', () => {
    const b = raw();
    (b.beats[1]!.shots[0]!.chart as { highlight?: number }).highlight = 2;
    expect(issues(b)).toContain('beat b2 shot 1: chart highlight 2 is past the last point');
    (b.beats[1]!.shots[0]!.chart as { highlight?: number }).highlight = 0;
    expect(issues(b)).toEqual([]);
  });
});

describe('A7 step 8 fixes: what the feasibility render showed', () => {
  const page = (b: CreativeBundle) => compileScene(b, inputs()).files.find((f) => f.path === 'index.html')!.content;
  it('the chart accents the chosen point (default: the last); the other bars are visible grey, not the card colour', () => {
    expect(page(bundle())).toContain('"hl":1');
    const h = page(bundle((x) => { ((x.beats as Array<{ shots: Array<{ chart: { highlight?: number } }> }>)[1]!.shots[0]!.chart).highlight = 0; }));
    expect(h).toContain('"hl":0');
    expect(h).toContain("bb.style.background = j === hiP ? pal.accent : hexA(pal.fg, 0.5);");
  });
  it('B4 review item 5: a video with narration keeps an AI-ASSISTED tag on screen the whole time; none without narration', () => {
    const h = page(bundle());
    expect(h).toContain('<div id="aitag" class="a">AI-ASSISTED</div>');
    expect(page(bundle((x) => { (x.voice as { lines: unknown[] }).lines = []; }))).not.toContain('id="aitag"');
  });
  it('a picture is shown whole at its own aspect ratio, and the frame bar makes no claim the credit does not', () => {
    const h = page(bundle());
    expect(h).toContain('"pw":1080,"ph":1920');
    expect(h).toContain('"pw":1600,"ph":900');
    expect(h).toContain('object-fit:contain');
    expect(h).not.toContain('object-fit:cover');
    expect(h).not.toContain('Recorded on this PC');
    expect(h).toContain("mk('span', '', 'sha256 ' + x.md.sha, ib)");
  });
  it('A7 AUDIENCE_FIRST: pictures use the whole stage and no sha256 is drawn on screen; the lineage keeps every hash', () => {
    const eng = compileScene(bundle(), inputs());
    const aud = compileScene(bundle(), { ...inputs(), style: { audienceFirst: true } });
    const h = (c: typeof eng) => c.files.find((f) => f.path === 'index.html')!.content;
    const vw = (s: string) => Number(/\.shotimg \.vw \{ position:relative; height:(\d+)px/.exec(s)![1]);
    expect(vw(h(eng))).toBeLessThanOrEqual(860);
    expect(vw(h(aud))).toBeGreaterThan(vw(h(eng)) + 150);
    expect(h(eng)).toContain("'sha256 ' + x.md.sha");
    expect(h(aud)).not.toContain('sha256 ');
    expect(h(aud)).toContain('Math.min(' + vw(h(aud)) + ', 996 * ar)'); // 1080 - 2*40 - 4
    expect(JSON.stringify(aud.lineage)).toContain(inputs().media!['a-cap']!.sha256);
  });
  it('code_to_motion fits its canvas: nothing is cut, the ring and the bars never overlap, and the hook ring stays large', () => {
    const E = { outCubic: (k: number) => 1 - (1 - k) ** 3, outBack: (k: number) => 1 + 2.70158 * (k - 1) ** 3 + 1.70158 * (k - 1) ** 2 };
    const P = (t: number, a: number, d: number) => Math.max(0, Math.min(1, (t - a) / d));
    const draw = (W: number, H: number) => {
      let m = [1, 0, 0, 1, 0, 0], lw = 1, path: Array<[number, number, number, number]> = [];
      const ring = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }, bars = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 };
      const grow = (b: typeof ring, x0: number, y0: number, x1: number, y1: number) => { b.x0 = Math.min(b.x0, x0); b.y0 = Math.min(b.y0, y0); b.x1 = Math.max(b.x1, x1); b.y1 = Math.max(b.y1, y1); };
      const g = {
        set lineWidth(v: number) { lw = v; }, get lineWidth() { return lw; },
        setTransform: (a: number, b: number, c: number, d: number, e: number, f: number) => { m = [a, b, c, d, e, f]; },
        clearRect: () => {}, beginPath: () => { path = []; }, setLineDash: () => {},
        arc: (x: number, y: number, r: number) => { path.push([x, y, r, lw]); },
        stroke: () => { for (const [x, y, r, w] of path) { const o = r + w / 2; grow(ring, m[0]! * (x - o) + m[4]!, m[3]! * (y - o) + m[5]!, m[0]! * (x + o) + m[4]!, m[3]! * (y + o) + m[5]!); } },
        fillRect: (x: number, y: number, w: number, h: number) => { if (h > 0) grow(bars, m[0]! * x + m[4]!, m[3]! * y + m[5]!, m[0]! * (x + w) + m[4]!, m[3]! * (y + h) + m[5]!); },
      };
      const ctx: Record<string, unknown> = { E, P, L: (a: number, b: number, k: number) => a + (b - a) * k };
      vm.runInNewContext(HEROES_JS, ctx, { timeout: 1000 });
      const f = (ctx.heroCode as (cv: unknown, pal: unknown) => (lt: number, first: boolean) => void)({ width: W, height: H, getContext: () => g }, { accent: '#C6FF00', fg: '#F4F2EC' });
      for (let t = 0; t <= 4; t += 0.05) { f(t, true); f(t, false); }
      return { ring, bars };
    };
    for (const [W, H] of [[940, 326], [940, 556], [600, 900], [400, 300]] as const) {
      const { ring, bars } = draw(W, H);
      for (const b of [ring, bars]) expect([b.x0 >= -0.5, b.y0 >= -0.5, b.x1 <= W + 0.5, b.y1 <= H + 0.5], `${W}x${H}`).toEqual([true, true, true, true]);
      const apart = ring.x1 <= bars.x0 + 0.5 || bars.x1 <= ring.x0 + 0.5 || ring.y1 <= bars.y0 + 0.5 || bars.y1 <= ring.y0 + 0.5;
      expect(apart, `${W}x${H}: ring and bars overlap`).toBe(true);
    }
    // the hook canvas (code panel above it): the ring is still drawn at least 240 px across
    const hook = draw(940, 326).ring;
    expect(hook.x1 - hook.x0).toBeGreaterThanOrEqual(240);
    // A7 01b: the hook canvas when a word sits under the hero (heading + code + canvas + word share the stage)
    const worded = draw(940, 270);
    expect(worded.ring.x1 - worded.ring.x0).toBeGreaterThanOrEqual(240);
    expect(worded.ring.y1 <= 270.5 && worded.bars.y1 <= 270.5).toBe(true);
  });
});

describe('A7 Benchmark 01b QA fixes: what the first live render showed', () => {
  const BAND = { captionBand: { top: 1110, bottom: 1305 } };
  const page = (b: CreativeBundle, style?: typeof BAND) => compileScene(b, { ...inputs(), ...(style ? { style } : {}) }).files.find((f) => f.path === 'index.html')!.content;
  const zoomAt = new Function(`${ZOOM_JS}; return zoomAt;`)() as (f: number, z: number) => number;
  it('a zoomed picture is framed around its focus, clamped so the picture always fills the frame', () => {
    // visible window of the picture (fractions) for focus f at zoom z
    const win = (f: number, z: number) => { const u = -zoomAt(f, z) / z; return [u, u + 1 / z]; };
    expect(zoomAt(0.5, 1)).toBeCloseTo(0, 9);
    expect(win(0.5, 2)).toEqual([0.25, 0.75]);
    // 01b: focus y 0.75 at zoom 1.6 showed 0.28-0.91 (the bars at the bottom were cut); now the bottom edge shows
    const [a, b] = win(0.75, 1.6);
    expect(a).toBeCloseTo(0.375, 9);
    expect(b).toBeCloseTo(1, 9);
    expect(win(0, 2)).toEqual([0, 0.5]);
    for (let f = 0; f <= 1; f += 0.05) for (let z = 1; z <= 2.5; z += 0.1) {
      const [u0, u1] = win(f, z), w = 1 / z;
      expect(u0 >= -1e-9 && u1 <= 1 + 1e-9, `f ${f} z ${z}`).toBe(true);
      if (f - w / 2 >= 0 && f + w / 2 <= 1) expect((u0 + u1) / 2).toBeCloseTo(f, 9);
      else expect(f >= u0 - 1e-9 && f <= u1 + 1e-9).toBe(true);
    }
    const h = page(bundle());
    expect(h).toContain(ZOOM_JS);
    expect(h).toContain("im.style.transformOrigin = '0 0'");
    expect(h).toContain("'translate(' + (zoomAt(x.md.fx, zz) * 100).toFixed(3) + '%,' + (zoomAt(x.md.fy, zz) * 100).toFixed(3) + '%) scale(' + zz.toFixed(4) + ')'");
    expect(h).not.toContain('x.md.fx * 100');
  });
  it("the 'still' camera keeps a slow push, so a finished counter is not a frozen frame", () => {
    expect(STILL_DRIFT).toBeGreaterThan(1.01);
    expect(STILL_DRIFT).toBeLessThan(1.07);
    const h = page(bundle());
    expect(h).toContain(`return 'scale(' + L(1, ${STILL_DRIFT}, e).toFixed(4) + ')';`);
    expect(h).not.toContain("return 'none';\n  }\n  function drawShot");
  });
  it('the hero code panel never shrinks; a worded hero gets a shorter canvas; stage children are measured, never squeezed', () => {
    const worded = bundle((x) => { ((x.beats as Array<{ shots: Array<{ hero?: { text?: string } }> }>)[0]!.shots[0]!.hero!).text = 'CODE'; });
    const h = page(worded, BAND);
    expect(h).toContain("var hc2 = mk('div', 'term', '', cam); hc2.style.flex = 'none';");
    // stage 1110-band: stageH = 1118 - 30 - stageTop; the worded canvas is 270 (floor), the plain one taller
    expect(h).toMatch(/hcv\.height = x\.hr\.code\.length \? \(x\.hr\.txt && x\.hr\.id !== 'particle_assemble' \? 270 : \d+\)/);
    expect(h).toContain('.cam > * { flex:none; }');
    expect(page(worded)).not.toContain('.cam > * { flex:none; }');
  });
  it('a fade or zoom goes through the background: the outgoing shot is gone before the incoming text is readable (01b4: "0.0 seconds" over "Honest limits")', () => {
    const h = page(bundle());
    expect(h).toContain("var thru = x.tr === 'fade' || x.tr === 'zoom', p = first ? 1 : E.outCubic(thru ? P(t, x.s + TR * 0.4, TR * 0.6) : P(t, x.s, TR))");
    expect(h).toContain("if (next && t >= next.s && (next.tr === 'fade' || next.tr === 'zoom')) r.el.style.opacity = (Number(r.el.style.opacity) * (1 - P(t, next.s, TR * 0.4))).toFixed(3);");
    // the same curves: the outgoing shot is fully gone before the incoming one starts
    const P = (t: number, a: number, d: number) => Math.max(0, Math.min(1, (t - a) / d)), oc = (k: number) => 1 - (1 - k) ** 3, TR = 0.3;
    let worst = 0;
    for (let t = 0; t <= TR; t += 0.001) worst = Math.max(worst, Math.min(1 - P(t, 0, TR * 0.4), oc(P(t, TR * 0.4, TR * 0.6))));
    expect(worst).toBeLessThan(0.01);
  });
  it("chart values keep a space before a word unit ('624 frames'), none before % or a degree sign", () => {
    const h = page(bundle());
    const src = h.match(/function uj\(u\) \{.*?\}/)![0];
    const uj = new Function(`${src}; return uj;`)() as (u: string) => string;
    expect(uj('frames')).toBe(' frames');
    expect(uj('s')).toBe(' s');
    expect(uj('%')).toBe('%');
    expect(uj('°C')).toBe('°C');
    expect(uj('')).toBe('');
    expect(h).toContain("fmt(q[1], x.ch.d) + uj(x.ch.u)");
    expect(h).toContain('tx = fmt(c.val * q, x.ch.d) + uj(x.ch.u);');
    expect(h).not.toMatch(/\) \+ x\.ch\.u/);
  });
});

describe('A7 P1 compile: every primitive', () => {
  const c = compileScene(bundle(), inputs());
  const html = c.files.find((f) => f.path === 'index.html')!.content;
  const ln = c.lineage.shots!;
  it('pictures ship as hashed scene assets (engine allowlist: assets/), preloaded by id', () => {
    const cap = c.files.find((f) => f.path === `assets/media-${sha(PNG).slice(0, 16)}.png`) as { content: string; encoding?: string } | undefined;
    expect(cap?.encoding).toBe('base64');
    expect(Buffer.from(cap!.content, 'base64').equals(PNG)).toBe(true);
    expect(c.files.some((f) => f.path === `assets/media-${sha(JPG).slice(0, 16)}.jpg`)).toBe(true);
    expect(c.lineage.filesSha256[`assets/media-${sha(PNG).slice(0, 16)}.png`]).toBe(sha(PNG));
    expect(html).toContain(`<img id="m${sha(PNG).slice(0, 16)}" src="assets/media-${sha(PNG).slice(0, 16)}.png" alt="" />`);
  });
  it('text cards count as text; pictures and real proof do not', () => {
    const by = Object.fromEntries(ln.map((s) => [s.type, s]));
    for (const t of ['receipt_card', 'verdict_matrix']) expect(by[t]).toMatchObject({ textOnly: true, proof: false });
    for (const t of ['hero', 'data_chart', 'stat_counter', 'image']) expect(by[t]).toMatchObject({ textOnly: false, proof: false, picture: true });
    for (const t of ['code_view', 'screen_capture']) expect(by[t]).toMatchObject({ textOnly: false, proof: true, picture: true });
    expect(by.screen_capture!.illustration).toBe(false);
    // icons on a receipt card do not lift it out of the text-card budget
    const iconCard = compileScene(bundle((x) => { ((x.beats as Array<{ shots: Array<Record<string, unknown>> }>)[5]!.shots[0]!).icons = ['coin', 'clock']; }), inputs());
    expect(iconCard.lineage.shots!.find((s) => s.type === 'receipt_card')).toMatchObject({ textOnly: true });
  });
  it('data primitives change inside the shot (events); a zoom on a picture is not an event (A5); the hero opens the hook', () => {
    for (const s of ln) expect(s.events.length > 0, s.type).toBe(!['screen_capture', 'image'].includes(s.type));
    const g = creativeGate({ bundle: bundle(), lineage: c.lineage, timing: 'PLANNED', demoReceiptCleared: false, expectBrand: false });
    expect(g.hard.find((x) => x.id === 'hook_visible_at_0')?.status).toBe('PASS');
    // a wordless picture (a capture with no heading) still shows the hook at frame 0
    const pic = bundle((x) => { (x.beats as Array<{ shots: unknown[] }>)[0]!.shots = [{ ...SHOTS.screen_capture, heading: '' }]; });
    const pc = compileScene(pic, inputs());
    expect(pc.lineage.shots![0]).toMatchObject({ type: 'screen_capture', words: 0, icons: 0, picture: true });
    expect(creativeGate({ bundle: pic, lineage: pc.lineage, timing: 'PLANNED', demoReceiptCleared: false, expectBrand: false }).hard.find((x) => x.id === 'hook_visible_at_0')?.status).toBe('PASS');
  });
  it('sources and credits from the inputs are on the page; agent text stays data', () => {
    for (const t of ['example.org, 2026-12-01', 'Photo: A. Person, CC BY 4.0', 'scene.js', 'const r = 150;']) expect(html).toContain(jsLiteral(t).slice(1, -1));
    expect(html).not.toContain('<script>const r = 150');
  });
  it('the page uses nothing the restricted renderer refuses (LumReels lint, restricted mode)', () => {
    const banned = [/\bWebSocket\b/, /\bXMLHttpRequest\b/, /<iframe\b/i, /\bfile:/i, /\beval\s*\(/, /\bnew\s+Function\b/, /\batob\s*\(/, /\bimport\s*\(/, /\bString\s*\.\s*fromCharCode\b/,
      /\biframe\b|\bframes\s*\[|\b(?:window|self|top|parent|globalThis)\s*\[\s*\d/i, /Math\.random\s*\(/, /Date\.now\s*\(|performance\.now\s*\(|new Date\s*\(\s*\)/, /requestAnimationFrame\s*\(/, /\bfetch\s*\(/, /(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\//i];
    for (const re of banned) expect(re.test(html), String(re)).toBe(false);
  });
  it('on-screen words count the labels of typed payloads, not the code or the values', () => {
    expect(shotWords(bundle().beats[2]!.shots![0]!)).toBe(2);
    expect(shotWords(bundle().beats[5]!.shots![0]!)).toBe(5);
    expect(shotWords(bundle().beats[7]!.shots![0]!)).toBe(3);
  });
});

describe('A7 P1 compile: inputs are checked, never trusted', () => {
  it('a picture whose bytes do not match its hash is refused', () => {
    const i = inputs();
    i.media!['a-cap'] = { ...i.media!['a-cap']!, sha256: 'a'.repeat(64) };
    expect(() => compileScene(bundle(), i)).toThrow(/do not match the recorded sha256/);
  });
  it('a shot naming an artefact that was not supplied is refused', () => {
    const i = inputs();
    delete i.media!['a-img'];
    expect(() => compileScene(bundle(), i)).toThrow(/needs the hashed artefact a-img/);
    const j = inputs();
    delete j.code!['a-code'];
    expect(() => compileScene(bundle(), j)).toThrow(/needs the verified CODE_FILE a-code/);
  });
  it('a screen_capture cannot show a stock image, and an image shot cannot pass off a capture', () => {
    const i = inputs();
    i.media!['a-cap'] = { ...i.media!['a-cap']!, kind: 'image' };
    expect(() => compileScene(bundle(), i)).toThrow(/screen_capture cannot show the image artefact/);
    const j = inputs();
    j.media!['a-img'] = { ...j.media!['a-img']!, kind: 'capture' };
    expect(() => compileScene(bundle(), j)).toThrow(/image cannot show the capture artefact/);
  });
});

describe('A7 hero compositions: the code on screen is the code that runs', () => {
  it('code_to_motion shows the four composition lines of heroes.js, and those lines create the shapes', () => {
    expect(HERO_CODE_LINES).toEqual(['var ring = circle({ r: 150 });', 'ring.dash({ spin: 260 });', 'bars([0.45, 0.8, 0.55, 0.95, 0.65]);', 'glow({ width: 46, alpha: 0.35 });']);
    const run = (js: string) => {
      const ctx: Record<string, unknown> = { E: {}, P: () => 0, L: () => 0 };
      vm.runInNewContext(js, ctx, { timeout: 1000 });
      const got: Record<string, unknown> = {};
      (ctx.codeToMotion as (c: unknown, b: unknown, g: unknown) => void)((o: { r: number }) => ((got.r = o.r), { dash: (d: { spin: number }) => (got.spin = d.spin) }), (h: number[]) => (got.bars = h), (o: unknown) => (got.glow = o));
      return got;
    };
    expect(run(HEROES_JS)).toEqual({ r: 150, spin: 260, bars: [0.45, 0.8, 0.55, 0.95, 0.65], glow: { width: 46, alpha: 0.35 } });
    // change a shown line and the shape changes with it
    expect(run(HEROES_JS.replace('circle({ r: 150 })', 'circle({ r: 90 })')).r).toBe(90);
  });
  it('a scene with a hero inlines heroes.js verbatim and records its sha256; a scene without one does not', () => {
    const c = compileScene(bundle(), inputs());
    expect(c.files.find((f) => f.path === 'index.html')!.content).toContain(HEROES_JS);
    expect(c.lineage.heroSource).toEqual({ file: 'packages/production/assets/hero/heroes.js', sha256: HEROES_SHA256 });
    const noHero = compileScene(bundle((x) => { (x.beats as Array<{ shots: unknown[] }>)[0]!.shots = [{ ...SHOTS.stat_counter }]; }), inputs());
    expect(noHero.files.find((f) => f.path === 'index.html')!.content).not.toContain('function heroCode');
    expect(noHero.lineage.heroSource).toBeUndefined();
  });
});

describe('A7 01b4 hero code_swarm: a 3D point swarm whose five on-screen lines are the code that runs', () => {
  const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const run = (W: number, H: number, txt: string, seed = 7) => {
    let draws: Array<[number, number, number]> = [];
    const g = new Proxy({ drawImage: (_s: unknown, x: number, y: number, w: number) => { draws.push([x + w / 2, y + w / 2, w]); }, createRadialGradient: () => ({ addColorStop: () => {} }) } as Record<string, unknown>, { get: (o, k) => (k in o ? o[k as string] : () => {}), set: () => true });
    const sprite = { getContext: () => g, width: 0, height: 0 };
    const ctx: Record<string, unknown> = { E: { inOutCubic: (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2), outCubic: (k: number) => 1 - (1 - k) ** 3 }, P: (t: number, a: number, d: number) => Math.max(0, Math.min(1, (t - a) / d)), L: (a: number, b: number, k: number) => a + (b - a) * k, hexA: () => 'rgba(0,0,0,0)', document: { createElement: () => ({ ...sprite }) } };
    vm.runInNewContext(HEROES_JS, ctx, { timeout: 2000 });
    const f = (ctx.heroSwarm as (cv: unknown, t: string, p: unknown, r: () => number) => (lt: number, first: boolean) => void)({ width: W, height: H, getContext: () => g }, txt, { accent: '#C6FF00', fg: '#F4F2EC', sub: '#888888' }, mulberry(seed));
    return (lt: number, first: boolean) => { draws = []; f(lt, first); return draws.slice(150); }; // the first 150 sprites are background dust
  };
  it('the composition is five short lines near the top of heroes.js, so the agent can show them verbatim in a code_view', () => {
    expect(HERO_SWARM_LINES).toEqual(['var swarm = particles({ count: 2400 });', 'swarm.form(torusKnot({ p: 2, q: 3 }));', 'swarm.morph(word(), { at: 1.6 });', 'camera.orbit({ turn: 0.45, tilt: 0.35 });', 'light.bloom({ size: 26, alpha: 0.55 });']);
    expect(SWARM_MORPH_AT).toBe(1.6);
    const top = HEROES_JS.split('\n').slice(0, 30).map((l) => l.trim());
    for (const l of HERO_SWARM_LINES) expect(top).toContain(l);
    expect(HEROES_JS).not.toMatch(/Math\.random|Date\.now|performance\.now|new Date|requestAnimationFrame|fetch\(/);
  });
  it('frame 0 is already the formed knot (no blank intro), every point is on the canvas, and the same seed draws the same frame', () => {
    const f = run(940, 1000, 'CODE');
    const a = f(0, true), pts = a.filter((d) => d[2] < 60);
    expect(pts.length).toBeGreaterThanOrEqual(2400);
    const inside = pts.filter(([x, y]) => x >= 0 && x <= 940 && y >= 0 && y <= 1000).length;
    expect(inside / pts.length).toBeGreaterThan(0.99);
    const xs = pts.map((d) => d[0]), ys = pts.map((d) => d[1]);
    // fitted like a viewBox: the knot fills the canvas in one direction (01b4 first render: it used ~70% of the height)
    expect(Math.max((Math.max(...xs) - Math.min(...xs)) / 940, (Math.max(...ys) - Math.min(...ys)) / 1000)).toBeGreaterThan(0.78); // fitted over every orbit angle, so one angle fills ~80%
    for (let t = 0; t < 14; t += 0.7) for (const [x, y] of f(t, false).filter((d) => d[2] < 60 && t < SWARM_MORPH_AT)) expect(x >= -2 && x <= 942 && y >= -2 && y <= 1002, `t ${t}`).toBe(true);
    expect(run(940, 1000, 'CODE')(0, true)).toEqual(a);
    expect(run(940, 1000, 'CODE', 8)(0, true)).not.toEqual(a);
  });
  it('after the morph the points sit in the letters of the word (wide, short), and they move every frame (never frozen)', () => {
    const f = run(940, 1000, 'CODE');
    const word = f(SWARM_MORPH_AT + 0.6 + 0.9 + 0.5, false).filter((d) => d[2] < 60);
    const ys = word.map((d) => d[1]).sort((p, q) => p - q), xs = word.map((d) => d[0]).sort((p, q) => p - q);
    const span = (v: number[]) => v[Math.floor(v.length * 0.98)]! - v[Math.floor(v.length * 0.02)]!;
    expect(span(xs)).toBeGreaterThan(2.2 * span(ys)); // CODE is a wide, short block, not a knot
    expect(span(xs)).toBeLessThan(940);
    expect(span(xs)).toBeGreaterThan(0.6 * 940); // the word is big, not a caption
    const mid = f(SWARM_MORPH_AT + 0.7, false);
    expect(mid.length).toBeGreaterThan(word.length * 0.9);
    for (let t = 0; t < 4; t += 0.5) expect(f(t, false)).not.toEqual(f(t + 1 / 30, false));
  });
  it('a code_swarm hero compiles into the scene with a tall canvas and a whoosh when the word re-forms', () => {
    const b = bundle((x) => { ((x.beats as Array<{ shots: Array<{ hero?: { id: string; text?: string } }> }>)[0]!.shots[0]!).hero = { id: 'code_swarm', text: 'CODE' }; });
    expect(CreativeBundleSchema.safeParse(b).success).toBe(true);
    const out = compileScene(b, inputs());
    const h = out.files.find((q) => q.path === 'index.html')!.content;
    expect(h).toContain("x.hr.id === 'code_swarm' ? heroSwarm(hcv, x.hr.txt || x.h, pal, rng)");
    expect(h).toContain("x.hr.id !== 'code_swarm' && x.hr.txt");
    expect(h).toContain('function heroSwarm(cv, txt, pal, rng)');
    const tall = Number(/x\.hr\.id === 'code_swarm' \? (\d+) :/.exec(h)?.[1]);
    expect(tall).toBeGreaterThanOrEqual(560); // taller than the other heroes (max 800 minus their text)
    const audio = JSON.parse(out.files.find((q) => q.path === 'audio.json')!.content) as { sfx: Array<{ t: number }> };
    expect(audio.sfx.some((s) => Math.abs(s.t - (SWARM_MORPH_AT - 0.4 + 0.3)) < 0.01)).toBe(true); // first shot: its timeline starts 0.4 s in
  });
  it('a code_swarm shot PLANNED shorter than its word needs fails the gate (re-review); the timing is read from heroes.js', () => {
    expect(SWARM_WORD_FORMED_SEC).toBeCloseTo(1.6 + 0.45 + 0.12 + 0.9, 6);
    expect(SWARM_MIN_SEC).toBe(3.6);
    const gate = (b: CreativeBundle) => creativeGate({ bundle: b, lineage: compileScene(b, inputs()).lineage, timing: 'PLANNED', demoReceiptCleared: false, expectBrand: false }).hard.find((x) => x.id === 'swarm_word_time');
    const ok = bundle((x) => { ((x.beats as Array<{ shots: Array<{ hero?: { id: string; text?: string } }> }>)[0]!.shots[0]!).hero = { id: 'code_swarm', text: 'CODE' }; });
    expect(gate(ok)?.status).toBe('PASS');
    const short = bundle((x) => {
      const bs = x.beats as Array<{ shots: Array<Record<string, unknown>> }>;
      bs[0]!.shots[0]!.hero = { id: 'code_swarm', text: 'CODE' };
      bs[0]!.shots.push({ ...structuredClone(bs[1]!.shots[0]!), at: 3 });
    });
    expect(CreativeBundleSchema.safeParse(short).success).toBe(true);
    expect(gate(short)).toMatchObject({ status: 'FAIL', value: 3 });
  });
  it('B5: a code_swarm hero 0.1 s short takes the gap from the next shot of its beat when that shot keeps its minimum (recorded)', () => {
    const gate = (b: CreativeBundle) => creativeGate({ bundle: b, lineage: compileScene(b, inputs()).lineage, timing: 'PLANNED', demoReceiptCleared: false, expectBrand: false }).hard.find((x) => x.id === 'swarm_word_time');
    // every beat beatSec long; beat 1 = code_swarm hero, then a data_chart (minimum 2.5 s) from `at`
    const mk = (at: number, beatSec: number) => bundle((x) => {
      const bs = x.beats as Array<{ startSec: number; endSec: number; shots: Array<Record<string, unknown>> }>;
      bs.forEach((y, i) => { y.startSec = i * beatSec; y.endSec = (i + 1) * beatSec; });
      bs[0]!.shots[0]!.hero = { id: 'code_swarm', text: 'CODE' };
      bs[0]!.shots.push({ ...structuredClone(bs[1]!.shots[0]!), at });
    });
    const b5 = mk(SWARM_MIN_SEC - 0.1, 7); // the B5 case: 3.5 s + 3.5 s
    const lin = compileScene(b5, inputs()).lineage;
    const first = lin.shots!.filter((x) => x.beatId === lin.shots![0]!.beatId);
    expect(first[0]!.e - first[0]!.s).toBeCloseTo(SWARM_MIN_SEC, 6);
    expect(first[1]!.s).toBeCloseTo(SWARM_MIN_SEC, 6);
    expect(lin.timing.shotRetimed).toEqual([{ beatId: first[0]!.beatId, shot: 0, fromSec: SWARM_MIN_SEC - 0.1, toSec: SWARM_MIN_SEC }]);
    expect(gate(b5)?.status).toBe('PASS');
    // the next shot would drop under its own minimum: nothing moves and the gate still fails
    const tight = mk(SWARM_MIN_SEC - 0.1, 5.9); // the data_chart would keep only 2.3 s
    const lt = compileScene(tight, inputs()).lineage;
    expect(lt.timing.shotRetimed).toBeUndefined();
    expect(gate(tight)?.status).toBe('FAIL');
  });
});
