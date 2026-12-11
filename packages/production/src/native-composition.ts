/**
 * WR-01.A7 Professional Mode: a native LumReels composition inside the WR production gates.
 *
 * The scene compiler (Standard Mode) turns typed shots into fixed card templates; the root-cause audit showed that this,
 * not the model or the renderer, is what made the videos look simple. In Professional Mode the agent writes the frames
 * as ONE self-contained LumReels page (engine/AUTHORING.md: HTML/CSS/SVG/Canvas, GSAP, Three core, render(t) pure in t).
 * WR keeps everything that makes a production trustworthy, around that page:
 *   - timing is audio-first: the page reads the MEASURED beat windows from `window.WR` (never its own seconds);
 *   - captions, the brand mark and the AI disclosure are drawn by WR's own reviewed overlay, not by the agent;
 *   - the page is checked before any TTS: no network or remote code, no clocks or randomness outside the seeded
 *     runtime, only engine lib files and the CLEARED, hashed pictures of this request, and every number written
 *     as visible text must appear in a brief fact or the narration;
 *   - the engine's own jail, CSP and offline Chromium still apply at VALIDATE and RENDER.
 * The compiler still runs underneath (same measured voice, same captions); it stays the fallback for any request
 * without a composition.
 */
import { sha256Hex, type Composition, type CreativeBundle } from '@wr/contracts';
import { captionSemanticProblemsByLine, type CompiledScene } from './scene-compiler.ts';
import type { SceneMedia } from './scene-shots.ts';
import type { BriefFact } from './scene-inputs.ts';
import { outsideRequiredZone, REQUIRED_ZONE } from './safe-zones.ts';

export const NATIVE_COMPOSITION_VERSION = 'wr.native-composition/2' as const;
/**
 * A7 CR-01 adaptive composition: the page owns the whole 1080x1920 frame. WR's overlay (captions, brand, AI disclosure) is
 * placed PER BEAT by the page's own \`presentation.json\` (position, width, size, style, emphasis, brand corner or none), and
 * only has to stay inside the area no platform UI covers (REQUIRED_ZONE). Without a presentation file the defaults below
 * apply. captionTop/captionBottom/brandTop/contentTop describe the DEFAULT placement (kept for older pages).
 */
export const NATIVE_LAYOUT = Object.freeze({ width: 1080, height: 1920, brandTop: REQUIRED_ZONE.y0, contentTop: REQUIRED_ZONE.y0 + 64, side: REQUIRED_ZONE.x0, captionTop: 1080, captionBottom: REQUIRED_ZONE.y1, zone: REQUIRED_ZONE });
export const PRESENTATION_FILE = 'presentation.json';
export type Corner = 'top-left' | 'top-right' | 'bottom-left';
export interface CaptionPlace { style: 'box' | 'plate' | 'bare'; x: number; y: number; w: number; size: number; align: 'center' | 'left'; emphasis: boolean }
export interface Presentation { captions: Record<string, CaptionPlace>; brand: Record<string, Corner | 'none'>; disclosure: Corner }
export const PRESENTATION_LIMITS = { minSize: 40, maxSize: 64, minW: 420, lines: 2, padY: 14, lineH: 1.18 } as const;
export const DEFAULT_CAPTION: CaptionPlace = Object.freeze({ style: 'box', x: REQUIRED_ZONE.x0, y: 1080, w: REQUIRED_ZONE.x1Low - REQUIRED_ZONE.x0, size: 46, align: 'center', emphasis: false });
export const DEFAULT_PRESENTATION: Presentation = Object.freeze({ captions: { default: DEFAULT_CAPTION }, brand: { default: 'top-left' as const }, disclosure: 'top-right' as const });
/** The block a caption place may fill (PRESENTATION_LIMITS.lines lines at its size). */
/** The overlay's corner marks (#wr-brand, #wr-ai), with a margin: width in px, 50 px tall, inside the required zone. */
export const CORNER_BOX = { brandW: 300, aiW: 240, h: 50, margin: 8 } as const;
export function cornerRect(where: Corner, w: number): [number, number, number, number] {
  const Z = REQUIRED_ZONE, m = CORNER_BOX.margin;
  const y0 = where === 'bottom-left' ? Z.y1 - CORNER_BOX.h : Z.y0;
  const x0 = where === 'top-right' ? Z.x1 - w : Z.x0;
  return [x0 - m, y0 - m, x0 + w + m, y0 + CORNER_BOX.h + m];
}
export const captionBlock = (c: CaptionPlace): [number, number, number, number] => [c.x, c.y, c.x + c.w, c.y + Math.ceil(PRESENTATION_LIMITS.lines * c.size * PRESENTATION_LIMITS.lineH + 2 * PRESENTATION_LIMITS.padY)];
const CORNERS = new Set(['top-left', 'top-right', 'bottom-left']);

/** Reads and checks the page's presentation file against the beats and the required zone; unknown keys are refused. */
export function parsePresentation(text: string | null, beatIds: readonly string[]): { presentation: Presentation; problems: string[] } {
  if (text === null) return { presentation: DEFAULT_PRESENTATION, problems: [] };
  const problems: string[] = [];
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text) as Record<string, unknown>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('not an object');
  } catch (e) {
    return { presentation: DEFAULT_PRESENTATION, problems: [`${PRESENTATION_FILE} is not a JSON object (${(e as Error).message.slice(0, 60)})`] };
  }
  for (const k of Object.keys(raw)) if (!['captions', 'brand', 'disclosure'].includes(k)) problems.push(`${PRESENTATION_FILE}: unknown key ${JSON.stringify(k).slice(0, 30)}`);
  const keys = new Set(['default', ...beatIds]);
  const captions: Record<string, CaptionPlace> = { default: DEFAULT_CAPTION };
  const capIn = (raw.captions ?? {}) as Record<string, Record<string, unknown>>;
  for (const [k, v] of Object.entries(capIn)) {
    if (!keys.has(k)) { problems.push(`${PRESENTATION_FILE}: captions.${k.slice(0, 30)} is not a beat id or "default"`); continue; }
    const base = captions.default!;
    const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x) : d);
    const c: CaptionPlace = {
      style: v?.style === 'plate' || v?.style === 'bare' || v?.style === 'box' ? v.style : base.style,
      x: num(v?.x, base.x), y: num(v?.y, base.y), w: num(v?.w, base.w), size: num(v?.size, base.size),
      align: v?.align === 'left' ? 'left' : v?.align === 'center' ? 'center' : base.align,
      emphasis: typeof v?.emphasis === 'boolean' ? v.emphasis : base.emphasis,
    };
    for (const f of Object.keys(v ?? {})) if (!['style', 'x', 'y', 'w', 'size', 'align', 'emphasis'].includes(f)) problems.push(`${PRESENTATION_FILE}: captions.${k}.${f.slice(0, 20)} is not a caption setting`);
    if (c.size < PRESENTATION_LIMITS.minSize || c.size > PRESENTATION_LIMITS.maxSize) problems.push(`captions.${k}: size ${c.size} outside ${PRESENTATION_LIMITS.minSize}-${PRESENTATION_LIMITS.maxSize} px`);
    if (c.w < PRESENTATION_LIMITS.minW) problems.push(`captions.${k}: width ${c.w} under ${PRESENTATION_LIMITS.minW} px`);
    const out = outsideRequiredZone(captionBlock(c));
    if (out > 0) problems.push(`captions.${k}: the caption block [${captionBlock(c).join(', ')}] leaves the area no platform covers (x ${REQUIRED_ZONE.x0}-${REQUIRED_ZONE.x1}, ${REQUIRED_ZONE.x1Low} below y ${REQUIRED_ZONE.lowFromY}; y ${REQUIRED_ZONE.y0}-${REQUIRED_ZONE.y1}) by ${Math.round(out)} px`);
    captions[k] = c;
  }
  const brand: Record<string, Corner | 'none'> = { default: 'top-left' };
  for (const [k, v] of Object.entries((raw.brand ?? {}) as Record<string, unknown>)) {
    if (!keys.has(k)) { problems.push(`${PRESENTATION_FILE}: brand.${k.slice(0, 30)} is not a beat id or "default"`); continue; }
    if (v !== 'none' && !CORNERS.has(String(v))) { problems.push(`brand.${k}: ${JSON.stringify(v).slice(0, 20)} is not top-left, top-right, bottom-left or none`); continue; }
    brand[k] = v as Corner | 'none';
  }
  const disclosure = raw.disclosure === undefined ? 'top-right' : String(raw.disclosure);
  if (!CORNERS.has(disclosure)) problems.push(`disclosure: ${JSON.stringify(raw.disclosure).slice(0, 20)} is not top-left, top-right or bottom-left (the AI disclosure is always shown)`);
  const d = (CORNERS.has(disclosure) ? disclosure : 'top-right') as Corner;
  const brandOf = (id: string) => brand[id] ?? brand.default!;
  if (beatIds.length && beatIds.every((id) => brandOf(id) === 'none')) problems.push('brand: the brand mark must show in at least one beat');
  for (const id of beatIds.length ? beatIds : ['default']) if (brandOf(id) === d) problems.push(`beat ${id}: the brand mark and the AI disclosure share the ${d} corner`);
  // A7 CR-01: a caption never sits on the brand mark or the AI disclosure of its beat (corner boxes from the overlay CSS)
  for (const id of beatIds.length ? beatIds : ['default']) {
    const cb = captionBlock(captions[id] ?? captions.default!);
    const marks: Array<[string, Corner | 'none', number]> = [['the AI disclosure', d, CORNER_BOX.aiW], ['the brand mark', brandOf(id), CORNER_BOX.brandW]];
    for (const [what, where, w] of marks) {
      if (where === 'none') continue;
      const r = cornerRect(where, w);
      if (cb[0] < r[2] && cb[2] > r[0] && cb[1] < r[3] && cb[3] > r[1]) problems.push(`beat ${id}: the caption block [${cb.join(', ')}] overlaps ${what} (${where}); move the caption or that corner`);
    }
  }
  return { presentation: { captions, brand, disclosure: d }, problems: [...new Set(problems)] };
}
/** Engine lib files a page may load (the engine copies lib/ into the scene; nothing else may be referenced). */
const LIB_FILES = new Set(['lib/runtime/scene.js', 'lib/vendor/gsap.min.js', 'lib/vendor/three.module.js', 'lib/vendor/three.core.js', 'lib/fonts/fonts.css']);
const MEDIA_REF = /^assets\/media-[0-9a-f]{16}\.(?:png|jpg|webp)$/;

/** Things a page must never contain: network, remote or generated code, clocks, randomness outside VideoScene.rng, storage, frames. */
const FORBIDDEN: ReadonlyArray<[RegExp, string]> = [
  [/\bhttps?:/i, 'a URL with a scheme (pages are offline)'],
  [/(?:^|[\s"'(=])\/\/[a-z0-9-]+\./i, 'a protocol-relative URL'],
  [/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection/, 'a network API'],
  [/\bimport\s*\(|importScripts|\beval\s*\(|new\s+Function\b|\bFunction\s*\(\s*['"`]/, 'dynamic or generated code'],
  [/\bWorker\s*\(|SharedWorker|serviceWorker/, 'a worker'],
  [/Math\.random|Date\.now|new\s+Date\b|performance\.now|crypto\.getRandomValues/, 'a clock or unseeded randomness (render(t) must be pure; use VideoScene.rng)'],
  [/setTimeout|setInterval|requestAnimationFrame/, 'a timer (render(t) must be pure in t)'],
  [/localStorage|sessionStorage|indexedDB|document\.cookie|caches\./, 'browser storage'],
  [/<\s*(?:iframe|object|embed|base|form|frame|portal)\b/i, 'an embedded frame, object or form'],
  [/http-equiv/i, 'a meta http-equiv'],
  [/document\.write|window\.open|postMessage|navigator\./, 'document.write, window.open, postMessage or navigator'],
  [/\bid\s*=\s*["']wr-|getElementById\(\s*["']wr-|#wr-/i, 'a reserved wr- id (WR draws its own overlay)'],
  [/\b(?:var|let|const)\s+WR\b|window\.WR\s*=|\bWR\s*=[^=]/, 'an assignment to WR (WR data is read-only)'],
  [/\.define\s*=|VideoScene\s*=/, 'a change to the VideoScene runtime'],
  [/Object\.(?:freeze|seal|preventExtensions|defineProperty|defineProperties|setPrototypeOf)\s*\(\s*(?:window\.)?VideoScene\b|Reflect\.\w+\s*\(\s*(?:window\.)?VideoScene\b/, 'locking or redefining the VideoScene runtime'],
  [/\[\s*(?:id|class)\s*[~|^$*]?=\s*["']?wr|\.wr-[a-z]|#wr\b/i, "a selector that targets WR's overlay (wr- ids or classes)"],
  [/attachShadow|shadowRoot/, 'a shadow DOM (proof text must stay measurable)'],
];

/**
 * A7 quality-first: a page written by the authoring agent may split its code into its own files next to index.html
 * (helpers, styles, SVG, data). They are checked like the page itself and assembled with it.
 */
export const AUTHORED_LIMITS = { maxHtmlChars: 400_000, maxFileChars: 400_000, maxFiles: 24, maxTotalChars: 1_200_000 } as const;
export const AUTHORED_FILE = /^[a-z0-9][a-z0-9-]{0,40}\.(?:js|css|json|svg)$/;
export type AuthoredComposition = Composition & { files?: ReadonlyArray<{ path: string; content: string }> };

export interface NativeCheck { id: string; status: 'PASS' | 'FAIL'; value: number | string; limit: string; detail: string }

/** Every src/href/url()/import specifier in the page, raw. */
function refsOf(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/\b(?:src|href|xlink:href)\s*=\s*["']([^"']*)["']/gi)) out.push(m[1]!);
  for (const m of html.matchAll(/url\(\s*["']?([^"')]*)["']?\s*\)/gi)) out.push(m[1]!);
  for (const m of html.matchAll(/\bimport\b[^'"`;]*?\bfrom\s*["']([^"']+)["']/g)) out.push(m[1]!);
  for (const m of html.matchAll(/\bimport\s*["']([^"']+)["']/g)) out.push(m[1]!);
  return out;
}

/** Static safety rules for a composition page (WR side; the engine's jail, CSP and offline browser come on top). */
export function compositionSafetyProblems(html: string, mediaPaths: ReadonlySet<string>, files: ReadonlyArray<{ path: string; content: string }> = []): string[] {
  const p: string[] = [];
  const own = new Set(files.map((f) => f.path));
  if (files.length > AUTHORED_LIMITS.maxFiles) p.push(`has ${files.length} own files (max ${AUTHORED_LIMITS.maxFiles})`);
  if (html.length + files.reduce((n, f) => n + f.content.length, 0) > AUTHORED_LIMITS.maxTotalChars) p.push(`is over ${AUTHORED_LIMITS.maxTotalChars} chars in all`);
  for (const f of files) {
    if (!AUTHORED_FILE.test(f.path) || f.path === 'audio.json' || f.path === 'index.html') p.push(`has an own file named ${JSON.stringify(f.path.slice(0, 40))} (lowercase name, .js/.css/.json/.svg, next to index.html)`);
    if (f.content.length > AUTHORED_LIMITS.maxFileChars) p.push(`${f.path} is over ${AUTHORED_LIMITS.maxFileChars} chars`);
    for (const [re, what] of FORBIDDEN) if (re.test(f.content)) p.push(`${f.path} contains ${what}`);
    if (f.content.includes('VideoScene.define(')) p.push(`${f.path} calls VideoScene.define( (keep that call in index.html)`);
    for (const r of refsOf(f.content)) {
      const n = r.replace(/^\.\//, '');
      if (r.startsWith('#') || LIB_FILES.has(n) || own.has(n) || (MEDIA_REF.test(n) && mediaPaths.has(n))) continue;
      p.push(`${f.path} references ${JSON.stringify(r.slice(0, 60))}`);
    }
  }
  for (const [re, what] of FORBIDDEN) if (re.test(html)) p.push(`contains ${what}`);
  const defs = html.split('VideoScene.define(').length - 1;
  if (defs !== 1) p.push(`must call VideoScene.define( exactly once (found ${defs})`);
  if (!/<div\b[^>]*\bid\s*=\s*["']root["']/i.test(html)) p.push('has no <div id="root">');
  const heads = html.split(/<\/head>/i).length - 1;
  if (heads !== 1) p.push('must have exactly one </head>');
  const head = html.split(/<\/head>/i)[0] ?? '';
  if (!/<script\s+src\s*=\s*["'](?:\.\/)?lib\/runtime\/scene\.js["']\s*>\s*<\/script>/i.test(head)) p.push('must load lib/runtime/scene.js in <head>');
  for (const r of refsOf(html)) {
    if (r.startsWith('#')) continue; // SVG fragment (gradient, filter, use)
    const n = r.replace(/^\.\//, '');
    if (LIB_FILES.has(n) || own.has(n) || (MEDIA_REF.test(n) && mediaPaths.has(n))) continue;
    p.push(`references ${JSON.stringify(r.slice(0, 60))} (only engine lib files and this request's checked pictures)`);
  }
  for (const m of html.matchAll(/assets\/[A-Za-z0-9._-]+/g)) if (!mediaPaths.has(m[0])) p.push(`names ${m[0]}, which is not a checked picture of this request`);
  for (const m of html.matchAll(/<script\b([^>]*)>/gi)) {
    const a = m[1] ?? '';
    const src = /\bsrc\s*=/.test(a);
    const type = /\btype\s*=\s*["']([^"']+)["']/i.exec(a)?.[1]?.toLowerCase();
    if (!src && type && type !== 'module' && type !== 'text/javascript') p.push(`has a <script type="${type}"> block (data comes from WR)`);
  }
  return [...new Set(p)];
}

/** Numbers as written in text ("22", "6", "1.5", "40,000" -> "40000"). */
const numbersIn = (s: string) => [...s.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0].replace(/,(?=\d{3}\b)/g, '').replace(/\.0+$/, ''));
/** A string literal that is code, not text (CSS values, transforms, colours, SVG path data, selectors, ids). */
const CODE_LIKE = /^(?:#[0-9a-f]{3,8}$|rgba?\(|hsla?\(|translate|scale|rotate|skew|matrix|perspective|cubic-bezier|linear-gradient|radial-gradient|conic-gradient|blur\(|drop-shadow|inset\b)/i;
function looksLikeText(s: string): boolean {
  const t = s.trim();
  if (!t || !/\d/.test(t)) return false;
  if (CODE_LIKE.test(t)) return false;
  if (/(?:rgba?|hsla?|translate[XYZ3d]*|scale[XYZ3d]*|rotate[XYZ]?|matrix(?:3d)?|cubic-bezier|blur|drop-shadow|brightness|saturate|perspective)\(/i.test(t)) return false;
  if (/\d(?:px|deg|rad|turn|ms|em|rem|vh|vw|fr)\b|\d%/.test(t)) return false;
  if (/^[\sMLHVCSQTAZmlhvcsqtaz\d.,-]+$/.test(t)) return false; // SVG path data / number lists
  if (/[;{}]|:\s*[^\s]/.test(t) && !/[a-z]{3,}\s+[a-z]{3,}/i.test(t)) return false; // inline CSS
  if (/^[a-z][\w-]*$/i.test(t)) return false; // identifiers, class names
  return true;
}
/** Visible strings of a page: text between tags (no script/style) and JS string/template literals that read as text. */
export function visibleStrings(html: string): string[] {
  const out: string[] = [];
  // character references (&#9654; &#x2713; &minus;) are glyphs, not numbers
  html = html.replace(/&#x?[0-9a-f]+;|&[a-z]+;/gi, ' ');
  const noCode = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  for (const seg of noCode.split(/<[^>]*>/)) if (seg.trim()) out.push(seg.trim());
  for (const m of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const js = (m[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
    for (const s of js.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) {
      // markup built in JS: only the text between its tags is visible (class names like "c1" are not)
      const v = (s[1] ?? s[2] ?? s[3] ?? '').replace(/\$\{[^}]*\}/g, ' ').replace(/<[^>]*>/g, ' ').replace(/\\u\{?[0-9a-fA-F]{2,6}\}?|\\x[0-9a-fA-F]{2}/g, ' ');
      if (looksLikeText(v)) out.push(v.trim());
    }
  }
  return out.filter(looksLikeText);
}
/** Every number the page writes as text must appear in a brief fact, the narration or a caption (facts are the only source). */
export function compositionNumberProblems(html: string, allowedText: readonly string[]): string[] {
  const allowed = new Set(allowedText.flatMap(numbersIn));
  const bad = new Map<string, string>();
  for (const s of visibleStrings(html)) for (const n of numbersIn(s)) if (!allowed.has(n) && !bad.has(n)) bad.set(n, s.slice(0, 50));
  return [...bad].slice(0, 8).map(([n, s]) => `number ${n} in ${JSON.stringify(s)} is in no brief fact or narration line`);
}

/** Text a page may take numbers from: brief facts, narration (display and spoken), captions, title, hook, CTA. */
export function allowedNumberText(b: CreativeBundle, facts: readonly BriefFact[]): string[] {
  return [...facts.map((f) => f.text), ...b.voice.lines.flatMap((l) => [l.text, l.say ?? '']), ...b.beats.flatMap((x) => [x.caption, x.narration]), b.title, b.hook.text, b.cta];
}

/** The checks that run before any TTS (no timing needed); the same list is re-run on the final scene. */
/**
 * RCV-04: the brief's forbidden wording is a real gate (it was only an instruction to the agent). A phrase matches as
 * whole words, case-insensitively; an occurrence right after a negation ("not legal advice", "isn't guaranteed", "no
 * ... unlimited") is the disclaimer the brief asks for, not the claim it forbids, so it does not count.
 */
export function forbiddenWordingProblems(text: string, forbidden: readonly string[]): string[] {
  const out: string[] = [];
  const flat = text.replace(/\s+/g, ' ');
  for (const ph of forbidden) {
    const p = ph.trim();
    if (!p) continue;
    const re = new RegExp(`(?<![\\w])${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\w])`, 'gi');
    for (const m of flat.matchAll(re)) {
      const before = flat.slice(Math.max(0, m.index - 24), m.index);
      if (/(?:\bnot|n't|\bnever|\bno)\s+(?:\w+\s+)?$/i.test(before)) continue;
      out.push(`"${flat.slice(Math.max(0, m.index - 30), m.index + p.length + 10).trim()}" uses forbidden wording "${p}"`);
      break;
    }
  }
  return out;
}
/** RCV-04: the words a page can show: text between tags and every JS string literal (markup inside it stripped). */
export function pageWords(html: string): string {
  const parts: string[] = [];
  const h = html.replace(/&#x?[0-9a-f]+;|&[a-z]+;/gi, ' ');
  parts.push(h.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' '));
  for (const m of h.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    for (const q of (m[1] ?? '').matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)) parts.push((q[1] ?? q[2] ?? q[3] ?? '').replace(/<[^>]*>/g, ' '));
  }
  return parts.join(' | ');
}
/** Every string value of a bundle (narration, captions, claims, titles, shot text), for the wording gate. */
export function bundleStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) bundleStrings(x, out);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!/^(?:id|beatId|sourceIds|artefactId|sha256|receiptId|source)$/.test(k)) bundleStrings(x, out);
  return out;
}

export function compositionChecks(i: { bundle: CreativeBundle; composition: AuthoredComposition; facts: readonly BriefFact[]; mediaPaths: ReadonlySet<string>; forbidden?: readonly string[] }): NativeCheck[] {
  const files = i.composition.files ?? [];
  const safety = compositionSafetyProblems(i.composition.html, i.mediaPaths, files);
  // text in the page's own JS files is checked like text in the page (SVG/JSON files are data; their text is checked too)
  const text = i.composition.html + files.filter((f) => f.path !== PRESENTATION_FILE).map((f) => (f.path.endsWith('.js') ? `<script>${f.content}</script>` : f.path.endsWith('.css') ? '' : f.content)).join('');
  const nums = compositionNumberProblems(text, allowedNumberText(i.bundle, i.facts));
  // a hint only: whether pictures are really SHOWN is measured on the rendered page by the proof probe
  const usesMedia = /\.media\b|\bmedia\s*\[/.test(text);
  const checks: NativeCheck[] = [
    { id: 'composition_safety', status: safety.length ? 'FAIL' : 'PASS', value: safety.length, limit: 'offline, deterministic page: engine lib files and checked pictures only', detail: safety.slice(0, 6).join('; ') },
    { id: 'composition_numbers', status: nums.length ? 'FAIL' : 'PASS', value: nums.length, limit: 'every number written as text cites a brief fact or the narration', detail: nums.join('; ') },
  ];
  if (i.forbidden?.length) {
    const w = forbiddenWordingProblems(pageWords(text), i.forbidden);
    checks.push({ id: 'composition_wording', status: w.length ? 'FAIL' : 'PASS', value: w.length, limit: 'no forbidden brief wording on screen (a negated disclaimer is allowed)', detail: w.slice(0, 4).join('; ') });
  }
  if (i.bundle.claimsDemonstration) checks.push({ id: 'composition_proof', status: usesMedia && i.mediaPaths.size ? 'PASS' : 'FAIL', value: i.mediaPaths.size, limit: 'a video that claims a demonstration shows a checked capture (WR.media)', detail: usesMedia ? '' : 'the page never reads WR.media' });
  return checks;
}

export interface NativeAssembly {
  files: Array<{ path: string; content: string; encoding?: 'base64' }>;
  lineage: CompiledScene['lineage'];
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * WR's reviewed overlay: captions, the brand mark, the AI disclosure, each placed per beat from the presentation (CR-01);
 * it also fixes the duration to the measured total. Caption text is set with textContent (never parsed as markup).
 */
function chrome(o: { acc: string; capFg: string; brand: boolean; aiTag: boolean }): { css: string; js: string } {
  const Z = REQUIRED_ZONE;
  const css = `#wr-chrome{position:absolute;left:0;top:0;width:1080px;height:1920px;pointer-events:none;z-index:2147483000}
html,body{margin:0!important;padding:0!important}
#wr-chrome .wr-a{position:absolute}
#wr-brand{left:${Z.x0}px;top:${Z.y0}px;padding:6px 18px;border-radius:20px;background:rgba(11,11,12,.78);font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:28px;letter-spacing:.14em;color:#F4F2EC;white-space:nowrap}
#wr-brand b{color:${o.acc};font-weight:700}
#wr-ai{left:${Z.x0}px;top:${Z.y0}px;padding:5px 14px;border-radius:16px;background:rgba(11,11,12,.78);border:1px solid #8E8C86;font-family:'Manrope',sans-serif;font-weight:800;font-size:28px;letter-spacing:.06em;color:#E6E4DD;white-space:nowrap}
#wr-capbg{text-align:center}
#wr-capbg.wr-left{text-align:left}
#wr-cap{display:inline-block;box-sizing:border-box;max-width:100%;padding:${PRESENTATION_LIMITS.padY}px 26px;font-family:'Manrope',sans-serif;font-weight:800;line-height:${PRESENTATION_LIMITS.lineH};color:${o.capFg};text-wrap:balance;opacity:0}
#wr-cap.wr-box{background:rgba(11,11,12,.86);border:2px solid rgba(255,255,255,.10);border-radius:28px}
#wr-cap.wr-plate{background:linear-gradient(90deg,rgba(0,0,0,0),rgba(0,0,0,.64) 10%,rgba(0,0,0,.64) 90%,rgba(0,0,0,0));border-radius:6px}
#wr-cap.wr-bare{background:none;text-shadow:0 2px 3px rgba(0,0,0,.95),0 0 14px rgba(0,0,0,.9),0 0 30px rgba(0,0,0,.75)}
#wr-cap .wr-em{color:${o.acc}}`;
  const js = `(function () {
  var D = JSON.parse(document.getElementById('wr-data').textContent);
  Object.freeze(D.beats); Object.freeze(D.captions); Object.freeze(D.media); Object.freeze(D.facts); Object.freeze(D.layout); Object.freeze(D.presentation);
  Object.defineProperty(window, 'WR', { value: Object.freeze(D), writable: false, configurable: false });
  var V = window.VideoScene;
  if (!V) throw new Error('WR: load lib/runtime/scene.js before the composition');
  var d0 = V.define, used = false, P = D.presentation, Z = D.layout.zone;
  var EMPH = /\\d|^(?:never|always|every|each|all|any|no|none|nothing|only|zero|not|most|least|max|without)\\b/i;
  V.define = function (o) {
    if (used) throw new Error('WR: VideoScene.define runs once'); used = true;
    var cap = null, box = null, brand = null, ai = null, last = null, lastBeat = null;
    function build() {
      var root = document.getElementById('root'), c = document.createElement('div');
      c.id = 'wr-chrome';
      c.innerHTML = ${JSON.stringify(`${o.brand ? '<div id="wr-brand" class="wr-a">WORK <b>REWIRED</b></div>' : ''}${o.aiTag ? '<div id="wr-ai" class="wr-a">AI-ASSISTED</div>' : ''}<div id="wr-capbg" class="wr-a"><div id="wr-cap"></div></div>`)};
      root.appendChild(c); cap = document.getElementById('wr-cap'); box = document.getElementById('wr-capbg');
      brand = document.getElementById('wr-brand'); ai = document.getElementById('wr-ai');
      if (ai) corner(ai, P.disclosure);
    }
    function corner(el, where) {
      if (where === 'none') { el.style.display = 'none'; return; }
      el.style.display = 'block';
      el.style.top = (where === 'bottom-left' ? Z.y1 - 50 : Z.y0) + 'px';
      if (where === 'top-right') { el.style.left = 'auto'; el.style.right = (1080 - Z.x1) + 'px'; } else { el.style.right = 'auto'; el.style.left = Z.x0 + 'px'; }
    }
    function beatAt(t) { var id = 'default'; for (var k = 0; k < D.beats.length; k++) if (t >= D.beats[k].s) id = D.beats[k].id; return id; }
    function place(id) {
      var c = P.captions[id] || P.captions['default'];
      box.className = 'wr-a' + (c.align === 'left' ? ' wr-left' : '');
      box.style.left = c.x + 'px'; box.style.top = c.y + 'px'; box.style.width = c.w + 'px';
      cap.className = 'wr-' + c.style; cap.style.fontSize = c.size + 'px'; cap.setAttribute('data-emph', c.emphasis ? '1' : '');
      if (brand) corner(brand, P.brand[id] || P.brand['default']);
      last = null;
    }
    function setText(txt) {
      while (cap.firstChild) cap.removeChild(cap.firstChild);
      var emph = cap.getAttribute('data-emph') === '1', parts = txt.split(/(\\s+)/);
      for (var i = 0; i < parts.length; i++) {
        if (emph && parts[i] && EMPH.test(parts[i])) { var s = document.createElement('span'); s.className = 'wr-em'; s.textContent = parts[i]; cap.appendChild(s); }
        else cap.appendChild(document.createTextNode(parts[i]));
      }
    }
    function captions(t) {
      var id = beatAt(t);
      if (id !== lastBeat) { place(id); lastBeat = id; }
      var txt = '', co = 0;
      for (var k = 0; k < D.captions.length; k++) { var c = D.captions[k]; if (t >= c.s && t < c.e) { txt = c.text; co = Math.min(V.prog(t, c.s, 0.08), 1 - V.prog(t, c.e - 0.08, 0.08)); } }
      if (txt !== last) { setText(txt); last = txt; }
      cap.style.opacity = txt ? co : 0;
    }
    return d0({ duration: D.totalSec, fps: 30, width: 1080, height: 1920,
      setup: function () { build(); return o.setup ? o.setup() : null; },
      render: function (t) { o.render(t); captions(t); } });
  };
  // A7 review: a page that froze or redefined the runtime would silently skip the overlay (captions, brand, AI tag)
  if (window.VideoScene !== V || V.define === d0) throw new Error('WR overlay: the page locked VideoScene; the overlay cannot be drawn');
})();`;
  return { css, js };
}

/**
 * Wraps the composition with WR data + overlay, rebuilds audio.json (WR voice and music, the page's beat-tied SFX at
 * measured times) and returns the scene files and the lineage (compiled lineage + native evidence) the gates read.
 */
export function assembleNativeScene(i: {
  bundle: CreativeBundle;
  composition: AuthoredComposition;
  compiled: CompiledScene;
  media: Readonly<Record<string, SceneMedia>>;
  facts: readonly BriefFact[];
  brand: { background: string; accent: string; text: string } | null;
  source: string;
}): NativeAssembly {
  const { bundle: b, composition: c, compiled } = i;
  const lin = compiled.lineage;
  const total = lin.totalSec;
  const voiceAt = new Map((lin.voiceLines ?? []).map((v) => [v.beatId, v.t]));
  const mediaEntries = Object.entries(i.media).map(([id, m]) => [id, { src: `assets/media-${m.sha256.slice(0, 16)}.${m.ext}`, w: m.width, h: m.height, credit: m.credit }] as const);
  const mediaPaths = new Set<string>(mediaEntries.map(([, m]) => m.src));
  const checks = compositionChecks({ bundle: b, composition: c, facts: i.facts, mediaPaths });
  // CR-01: the page's own presentation of WR's overlay (per beat); CR-05: no caption boundary changes a fact's meaning
  const pres = parsePresentation((c.files ?? []).find((f) => f.path === PRESENTATION_FILE)?.content ?? null, lin.beats.map((x) => x.id));
  checks.push({ id: 'composition_presentation', status: pres.problems.length ? 'FAIL' : 'PASS', value: pres.problems.length, limit: 'captions, brand and AI disclosure inside the area no platform UI covers; disclosure always shown', detail: pres.problems.slice(0, 4).join('; ') });
  const sem = captionSemanticProblemsByLine(lin.captions ?? [], lin.beats);
  checks.push({ id: 'caption_semantics', status: sem.length ? 'FAIL' : 'PASS', value: sem.length, limit: 'no caption boundary splits a number from its unit, an absolute word from its phrase, or a claim from its qualifier', detail: sem.slice(0, 3).join('; ') });
  // SFX: beat-relative cues resolved on the measured beats; a cue past its beat or the end is reported, not moved
  const beatById = new Map(lin.beats.map((x) => [x.id, x]));
  const sfx: Array<{ t: number; name: string; gain: number; beatId: string }> = [];
  const late: string[] = [];
  for (const s of c.sfx) {
    const bt = beatById.get(s.beatId);
    if (!bt) { late.push(`${s.beatId}: unknown beat`); continue; }
    const t = r3(bt.startSec + s.at);
    if (t > bt.endSec + 0.25 || t >= total - 0.05) { late.push(`${s.name} at ${s.beatId}+${s.at}s is past its beat (ends ${r3(bt.endSec - bt.startSec)} s)`); continue; }
    sfx.push({ t, name: s.name, gain: s.gain ?? -15, beatId: s.beatId });
  }
  sfx.sort((a, z) => a.t - z.t);
  checks.push({ id: 'composition_sfx', status: late.length ? 'FAIL' : 'PASS', value: late.length, limit: 'every SFX cue falls inside its measured beat', detail: late.slice(0, 4).join('; ') });

  const data = {
    version: NATIVE_COMPOSITION_VERSION,
    totalSec: total,
    beats: lin.beats.map((x) => ({ id: x.id, s: x.startSec, e: x.endSec, voiceAt: voiceAt.get(x.id) ?? null })),
    captions: lin.captions ?? [],
    facts: i.facts.map((f) => ({ id: f.id, text: f.text })),
    media: Object.fromEntries(mediaEntries),
    sfx: sfx.map(({ t, name, beatId }) => ({ t, name, beatId })),
    layout: NATIVE_LAYOUT,
    presentation: pres.presentation,
    title: b.title,
    cta: b.cta,
    brand: i.brand ? { background: i.brand.background, accent: i.brand.accent, text: i.brand.text } : null,
  };
  const dataJson = JSON.stringify(data).replace(/</g, '\\u003c');
  const acc = i.brand?.accent ?? '#C6FF00';
  const ch = chrome({ acc, capFg: i.brand?.text ?? '#FFFFFF', brand: !!i.brand, aiTag: b.voice.lines.length > 0 });
  const inject = `<!-- WR-01 Professional Mode (${NATIVE_COMPOSITION_VERSION}): measured timing, facts and media below are injected by WR; captions, brand and AI tag are WR's overlay. -->
<script type="application/json" id="wr-data">${dataJson}</script>
<style id="wr-style">${ch.css}</style>
<script id="wr-chrome-js">${ch.js}</script>
</head>`;
  // the root carries the measured length (the wrapper also forces it at define): engines and reviews read it statically
  const rootAttrs = ` data-composition-id="main" data-start="0" data-duration="${total}" data-fps="30" data-width="1080" data-height="1920"`;
  const html = c.html
    .replace(/<\/head>/i, inject)
    .replace(/<div\b([^>]*\bid\s*=\s*["']root["'][^>]*)>/i, (_m, a: string) => `<div${a.replace(/\s+data-(?:composition-id|start|duration|fps|width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '')}${rootAttrs}>`);
  // audio: WR's measured voice and music from the compiled scene; the page's SFX replace the compiler's shot SFX
  const audio = JSON.parse(compiled.files.find((f) => f.path === 'audio.json')!.content) as Record<string, unknown>;
  audio.sfx = sfx.map(({ t, name, gain }) => ({ t, name, gain }));
  const audioJson = JSON.stringify(audio, null, 2) + '\n';
  const assets = compiled.files.filter((f) => f.path.startsWith('assets/') && mediaPaths.has(f.path));
  // every checked picture of this request ships with the page, also those no compiler shot used (required proof)
  for (const [, m] of Object.entries(i.media)) {
    const pth = `assets/media-${m.sha256.slice(0, 16)}.${m.ext}`;
    if (!assets.some((f) => f.path === pth)) assets.push({ path: pth, content: m.bytes.toString('base64'), encoding: 'base64' } as (typeof assets)[number]);
  }
  const own = c.files ?? [];
  const filesSha256: Record<string, string> = { 'index.html': sha256Hex(html), 'audio.json': sha256Hex(audioJson), ...Object.fromEntries(own.map((f) => [f.path, sha256Hex(f.content)])) };
  for (const a of assets) filesSha256[a.path] = lin.filesSha256[a.path] ?? sha256Hex(Buffer.from(a.content, 'base64'));
  // one review segment per beat (the frames are the page's; the compiler's shot list is only the fallback plan)
  const segs = lin.beats.map((x) => ({ beatId: x.id, s: x.startSec, e: x.endSec, type: 'native', camera: 'native', palette: 'native', transition: 'native', words: 0, icons: 0, textOnly: false, proof: false, illustration: false, picture: true, events: sfx.filter((q) => q.beatId === x.id).map((q) => q.t) }));
  const lineage: CompiledScene['lineage'] = {
    ...lin,
    filesSha256,
    shots: segs,
    native: {
      version: NATIVE_COMPOSITION_VERSION,
      source: i.source,
      compositionSha256: sha256Hex(c.html),
      dataSha256: sha256Hex(dataJson),
      overlaySha256: sha256Hex(ch.css + ch.js),
      layout: NATIVE_LAYOUT,
      presentation: pres.presentation,
      sfx: sfx.map(({ t, name, beatId }) => ({ t, name, beatId })),
      media: mediaEntries.map(([id, m]) => ({ artefactId: id, file: m.src })),
      checks,
    },
  };
  return { files: [{ path: 'index.html', content: html }, { path: 'audio.json', content: audioJson }, ...own.map((f) => ({ path: f.path, content: f.content })), ...assets.map((a) => ({ path: a.path, content: a.content, ...(a.encoding === 'base64' ? { encoding: 'base64' as const } : {}) }))], lineage };
}

/** Short labels for problems (used in BLOCKED reasons). */
export const nativeFailures = (checks: readonly NativeCheck[]) => checks.filter((c) => c.status === 'FAIL').map((c) => `${c.id}: ${c.detail}`.slice(0, 160));
