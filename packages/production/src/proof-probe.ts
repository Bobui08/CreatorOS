/**
 * WR-01.A7 quality-first: the mandatory visual-proof check. A file path in the page is not proof that a picture was
 * shown, so the assembled native scene is opened in an offline Chromium, seeked through `window.__scene.seek(t)`
 * (the LumReels runtime's own probe hook, as engine/fontcheck.mjs uses it), and at every sample the on-screen
 * rectangle, cumulative opacity and occlusion of each required picture's <img> are measured.
 *
 * A7 V4: it also finds the text rows of each picture (on a canvas copy, by contrast against the row's own median) and,
 * from the img's object-fit/object-position, transforms and every clipping ancestor, works out which part of the picture
 * is visible at each sample. A row that is visible only in part (cut by a crop or the frame edge) for long enough is a
 * defect the gate reports: a cut line reads as sloppy and can change what the proof says.
 *
 * Only <img> elements count. A picture painted into a canvas, a WebGL texture or a CSS background cannot be
 * measured, so it counts as NOT shown (fail closed); the authoring brief says so.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { outsideRequiredZone, REQUIRED_ZONE } from './safe-zones.ts';

export const PROOF_PROBE_VERSION = 'wr.proof-probe/2';
/** Readable on a phone: at least 600 px of a 1080 px frame wide, nearly opaque, mostly unobstructed, on screen 2 s in all and 1.2 s in one stretch. */
export const PROOF_LIMITS = { stepSec: 0.2, minVisibleSec: 2, minRunSec: 1.2, minWidthPx: 600, minOpacity: 0.85, minUnobstructed: 0.6 } as const;
/** A text row may be cut only briefly (a pan or an entrance): a cut of at least minRunSec in one stretch is reported. tolPx in picture pixels. */
export const CUT_LIMITS = { tolPx: 3, minRunSec: 0.6, minVisiblePx: 3, maxReported: 12 } as const;

export interface ProofTarget {
  id: string;
  src: string; // the scene-relative path the page uses (WR.media[id].src)
}
export interface ProofTargetResult {
  id: string;
  src: string;
  visibleSec: number;
  longestRunSec: number;
  firstVisibleAt: number | null;
  maxWidthPx: number;
  maxOpacity: number;
  /** beat ids during which the picture was counted visible */
  beats: string[];
  /** text rows found in the picture */
  textRows?: number;
  /** rows shown only in part for >= CUT_LIMITS.minRunSec in one stretch (picture pixels; seconds) */
  cutRows?: RowCut[];
}
export interface TextRow {
  y0: number;
  y1: number;
  x0: number;
  x1: number;
}
export interface RowCut extends TextRow {
  sides: Array<'left' | 'right' | 'top' | 'bottom'>;
  from: number;
  to: number;
}
/** visible part of the picture in its own pixels [x0, y0, x1, y1]; null when not measurable */
export type VisibleRect = [number, number, number, number] | null;
export interface ProofReport {
  version: typeof PROOF_PROBE_VERSION;
  stepSec: number;
  samples: number;
  durationSec: number;
  targets: ProofTargetResult[];
  /** A7 CR-07: readable proof drawn as page text (code captures, <pre>, <code>) */
  texts?: TextProofResult[];
  /** A7 review: WR's own overlay measured on the page (WR-assembled scenes only): problems, [] when it is intact */
  overlay?: string[] | null;
  pageErrors: string[];
}

/**
 * A7 CR-07 transition and proof integrity for proof drawn as TEXT (VIDEO08 V4: a code card scrolled to line 1616 for
 * 0.4 s with rows cut and a `+` clipped off the right edge; a highlight box swallowed a glyph). Readable proof text is
 * `[data-proof-text]` (WR's code capture), `<pre>` and `<code>`. Each visual line of it is followed sample by sample:
 *   - meaning: characters hidden at the left or right edge while the line is still. The proof no longer says what the
 *     source says; refused at any duration;
 *   - still cut: a line cut at any edge while still for >= TEXT_LIMITS.stillCutSec;
 *   - transition cut: a line cut while it moves or fades for >= CUT_LIMITS.minRunSec (a short move-in or scroll is fine);
 *   - flash: a line fully on screen at some point but never held still and whole for PROOF_LIMITS.minRunSec, so
 *     nobody can read it;
 *   - collision: a line overlapping other visible text (a caption, a label, another proof) for >= stillCutSec.
 * Transitions stay allowed: a line that is moving or fading (opacity changing) is not judged as a still line.
 */
export const TEXT_LIMITS = { tolPx: 3, movePx: 2, fadeOp: 0.03, stillCutSec: 0.4, overlap: 0.25, maxReported: 4, minLinePx: 34, minTextPx: 30 } as const;
export type Side = 'left' | 'right' | 'top' | 'bottom';
/** One sample of one visual line of proof text: k = stable key, r = [x0, y0, x1, y1] in the frame, vis = visible share. */
export interface TextFrag { k: string; r: [number, number, number, number]; cut: Side[]; vis: number; op: number; hit?: string; cov?: boolean; unk?: boolean; px?: number }
export interface TextSample { els: Array<{ id: string; source?: string | null; span?: string | null; text?: string | null; frags: TextFrag[] }> }
export interface TextProofResult { id: string; source?: string | null; span?: string | null; text?: string | null; lines: number; longestReadableSec: number; problems: string[] }

/** Classifies the sampled proof-text lines (pure; the page only measures). */
export function textProofResults(samples: readonly TextSample[], times: readonly number[], step: number): TextProofResult[] {
  const L = TEXT_LIMITS;
  const ids: string[] = [];
  const sources = new Map<string, string | null>();
  const ident = new Map<string, { span: string | null; text: string | null }>();
  const byKey = new Map<string, { id: string; at: Array<TextFrag | null> }>();
  samples.forEach((s, k) => {
    for (const el of s.els) {
      if (!ids.includes(el.id)) ids.push(el.id);
      if (el.source !== undefined) sources.set(el.id, el.source);
      // RCV-02: what the element showed (its line span and its rows' text), from the first sample that has it
      if ((el.span !== undefined || el.text !== undefined) && !ident.has(el.id)) ident.set(el.id, { span: el.span ?? null, text: el.text ?? null });
      for (const f of el.frags) {
        let e = byKey.get(f.k);
        if (!e) byKey.set(f.k, (e = { id: el.id, at: Array(samples.length).fill(null) }));
        e.at[k] = f;
      }
    }
  });
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const out = new Map<string, TextProofResult>(ids.map((id) => [id, { id, ...(sources.has(id) ? { source: sources.get(id) ?? null } : {}), ...(ident.has(id) ? ident.get(id) : {}), lines: 0, longestReadableSec: 0, problems: [] }]));
  const runs = new Map<string, Map<string, Array<[number, number]>>>(); // id -> kind -> [from, to]
  const add = (id: string, kind: string, from: number, to: number) => {
    const m = runs.get(id) ?? new Map<string, Array<[number, number]>>();
    runs.set(id, m);
    m.set(kind, [...(m.get(kind) ?? []), [from, to]]);
  };
  for (const { id, at } of byKey.values()) {
    const res = out.get(id)!;
    res.lines++;
    const moving = (k: number) => {
      const f = at[k]!;
      for (const j of [k - 1, k + 1]) {
        const g = at[j];
        if (!g) continue;
        if (Math.abs(g.r[0] - f.r[0]) > L.movePx || Math.abs(g.r[1] - f.r[1]) > L.movePx || Math.abs(g.op - f.op) > L.fadeOp) return true;
      }
      return false;
    };
    const on = (f: TextFrag | null): f is TextFrag => !!f && f.op >= PROOF_LIMITS.minOpacity && f.vis > 0;
    const state = at.map((f, k) => {
      if (!on(f)) return null;
      const mv = moving(k);
      const h = f.cut.some((x) => x === 'left' || x === 'right');
      // rendered type size (font size times the element's scale) when measured, else the line box height
      const small = typeof f.px === 'number' ? f.px < L.minTextPx : f.r[3] - f.r[1] < L.minLinePx;
      return { mv, cut: f.cut.length > 0, h, whole: f.vis >= 0.98 && !f.cut.length && !f.cov && !f.unk && !small, hit: f.hit ?? null, cov: !!f.cov, unk: !!f.unk, small, outside: outsideRequiredZone(f.r) > 0 };
    });
    // runs of a condition, in samples
    const each = (pred: (k: number) => boolean, minSamples: number, kind: string) => {
      let start = -1;
      for (let k = 0; k <= state.length; k++) {
        if (k < state.length && pred(k)) { if (start < 0) start = k; continue; }
        if (start >= 0 && k - start >= minSamples) add(id, kind, times[start]!, times[k - 1]!);
        start = -1;
      }
    };
    const n = (sec: number) => Math.max(1, Math.round(sec / step - 1e-9));
    each((k) => !!state[k] && !state[k]!.mv && state[k]!.h, 1, 'meaning');
    each((k) => !!state[k] && !state[k]!.mv && state[k]!.cut && !state[k]!.h, n(L.stillCutSec), 'still');
    each((k) => !!state[k] && state[k]!.mv && state[k]!.cut, n(CUT_LIMITS.minRunSec), 'transition');
    each((k) => !!state[k] && !!state[k]!.hit, n(L.stillCutSec), `hit:${at.find((f) => f?.hit)?.hit ?? ''}`);
    // A7 review: what the probe cannot measure, covered text, small type and proof outside the safe area fail closed
    each((k) => !!state[k] && state[k]!.unk, 1, 'unmeasurable');
    each((k) => !!state[k] && state[k]!.cov, n(L.stillCutSec), 'covered');
    each((k) => !!state[k] && !state[k]!.mv && state[k]!.small, n(L.stillCutSec), 'small');
    each((k) => !!state[k] && !state[k]!.mv && state[k]!.outside, n(L.stillCutSec), 'outside');
    // readable: on, whole and still; a line seen whole that is never readable long enough is a flash
    let run = 0;
    let longest = 0;
    state.forEach((x) => { run = x && x.whole && !x.mv ? run + 1 : 0; longest = Math.max(longest, run); });
    res.longestReadableSec = Math.max(res.longestReadableSec, r2(longest * step));
    const seen = state.findIndex((x) => !!x && (x.whole || at[state.indexOf(x)]!.vis >= 0.9));
    if (seen >= 0 && longest * step < PROOF_LIMITS.minRunSec - 1e-9) add(id, 'flash', times[seen]!, times[state.length - 1 - [...state].reverse().findIndex((x) => !!x)]!);
  }
  const WORDS: Record<string, string> = {
    meaning: 'characters hidden at the left/right edge while the text is still (the proof no longer says what the source says)',
    still: `a line cut while still for >= ${L.stillCutSec}s (show each line whole or not at all)`,
    transition: `lines cut during a move or fade for >= ${CUT_LIMITS.minRunSec}s`,
    flash: `lines on screen but never held still and whole for ${PROOF_LIMITS.minRunSec}s (nobody can read them; hold the proof or leave it out)`,
    unmeasurable: 'under a clip-path or mask WR cannot measure (use overflow or an inset() clip)',
    covered: `covered by an opaque layer for >= ${L.stillCutSec}s`,
    small: `type under ${L.minTextPx}px on screen (font size times scale) for >= ${L.stillCutSec}s`,
    outside: `outside the area no platform covers for >= ${L.stillCutSec}s`,
  };
  for (const [id, m] of runs) {
    const res = out.get(id)!;
    for (const [kind, rs] of m) {
      const merged = rs.sort((a, b) => a[0] - b[0]).reduce<Array<[number, number]>>((acc, x) => {
        const last = acc[acc.length - 1];
        if (last && x[0] <= last[1] + step + 1e-9) last[1] = Math.max(last[1], x[1]);
        else acc.push([x[0], x[1]]);
        return acc;
      }, []);
      const what = kind.startsWith('hit:') ? `proof text overlaps other visible text (${JSON.stringify(kind.slice(4)).slice(0, 40)}) for >= ${L.stillCutSec}s` : WORDS[kind]!;
      res.problems.push(`${id}: ${what} at ${merged.slice(0, L.maxReported).map(([a, b]) => (a === b ? `${a}s` : `${a}-${b}s`)).join(', ')}${merged.length > L.maxReported ? ` (+${merged.length - L.maxReported} more)` : ''}`);
    }
  }
  return [...out.values()];
}

/**
 * A7 review (critical): a page must not be able to hide WR's overlay. On a WR-assembled scene the probe measures, at
 * every sample, that the overlay exists, the AI-ASSISTED tag is opaque and on top, and a caption with text is visible,
 * inside the area no platform covers and off the brand mark and the AI tag.
 */
type Rect4 = [number, number, number, number];
export interface OverlaySample { chrome: boolean; ai: null | { op: number; r: Rect4; top?: boolean }; cap: null | { op: number; r: Rect4; text: string }; brand: null | { op: number; r: Rect4 } }
export function overlayProblems(samples: readonly OverlaySample[], times: readonly number[], step: number): string[] {
  const on = (x: { op: number } | null): x is { op: number; r: Rect4 } => !!x && x.op >= PROOF_LIMITS.minOpacity;
  const over = (a: Rect4, b: Rect4) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  // a caption fades between lines: hidden counts only when it lasts (>= 0.4 s); the rest counts at any sample
  const minRun: Record<string, number> = { 'a caption with text is hidden': TEXT_LIMITS.stillCutSec };
  const kinds: Record<string, (s: OverlaySample) => boolean> = {
    'the WR overlay is missing': (s) => !s.chrome,
    'the AI-ASSISTED tag is hidden or covered': (s) => s.chrome && (!on(s.ai) || s.ai!.top === false),
    'a caption with text is hidden': (s) => !!s.cap && !!s.cap.text && !on(s.cap),
    'the caption box leaves the area no platform covers': (s) => on(s.cap) && !!s.cap.text && outsideRequiredZone(s.cap.r) > 0,
    'the caption box overlaps the AI tag or the brand mark': (s) => on(s.cap) && !!s.cap.text && ((on(s.ai) && over(s.cap.r, s.ai.r)) || (on(s.brand) && over(s.cap.r, s.brand.r))),
  };
  const out: string[] = [];
  for (const [what, bad] of Object.entries(kinds)) {
    const runs: Array<[number, number]> = [];
    samples.forEach((s, k) => {
      if (!bad(s)) return;
      const last = runs[runs.length - 1];
      if (last && Math.abs(times[k - 1]! - last[1]) < 1e-9) last[1] = times[k]!;
      else runs.push([times[k]!, times[k]!]);
    });
    const keep = runs.filter(([a, b]) => b - a + step >= (minRun[what] ?? 0) - 1e-9);
    runs.splice(0, runs.length, ...keep);
    if (runs.length) out.push(`WR overlay: ${what} at ${runs.slice(0, 4).map(([a, b]) => (a === b ? `${a}s` : `${a}-${b}s`)).join(', ')}${runs.length > 4 ? ` (+${runs.length - 4} more)` : ''}`);
  }
  return out;
}
const MEASURE_OVERLAY = `() => {
  const ch = document.getElementById('wr-chrome');
  const opOf = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden') return 0; o *= Number(c.opacity); } const m = /rgba?[(]([^)]+)[)]/.exec(getComputedStyle(el).color); if (m && m[1].split(',')[3] !== undefined && Number(m[1].split(',')[3]) < 0.5) return 0; return o; };
  const one = (e) => { if (!e) return null; const q = e.getBoundingClientRect(); return { op: q.width < 1 || q.height < 1 ? 0 : opOf(e), r: [Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)] }; };
  const aiEl = document.getElementById('wr-ai');
  const ai = one(aiEl);
  if (ai && ai.op > 0) { const st = document.elementsFromPoint((ai.r[0] + ai.r[2]) / 2, (ai.r[1] + ai.r[3]) / 2); ai.top = !!st[0] && aiEl.contains(st[0]); }
  const capEl = document.getElementById('wr-cap'), bg = document.getElementById('wr-capbg');
  const c = one(bg);
  const cap = c ? { op: Math.min(c.op, capEl ? opOf(capEl) : 0), r: c.r, text: ((capEl && capEl.textContent) || '').trim() } : null;
  return { chrome: !!ch, ai, cap, brand: one(document.getElementById('wr-brand')) };
}`;

/** In the page: every visual line of readable proof text, with its clip, opacity and any overlap with other text. */
const MEASURE_TEXT = `() => {
  const all = [...document.querySelectorAll('[data-proof-text], pre, code')];
  const roots = all.filter((e) => !all.some((o) => o !== e && o.contains(e)));
  const opOf = (el) => { let o = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden') return 0; o *= Number(c.opacity); } return o; };
  const clipOf = (el) => {
    let v0 = 0, w0 = 0, v1 = innerWidth, w1 = innerHeight;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const c = getComputedStyle(e), q = e.getBoundingClientRect();
      if ((c.maskImage && c.maskImage !== 'none') || (c.webkitMaskImage && c.webkitMaskImage !== 'none')) return null;
      if (c.overflowX !== 'visible') { v0 = Math.max(v0, q.left); v1 = Math.min(v1, q.right); }
      if (c.overflowY !== 'visible') { w0 = Math.max(w0, q.top); w1 = Math.min(w1, q.bottom); }
      if (c.clipPath && c.clipPath !== 'none') {
        const mm = /^inset[(]([^)]*)[)]$/.exec(c.clipPath.trim());
        const parts = mm ? mm[1].split(' round ')[0].trim().split(' ').filter(Boolean) : [];
        if (!mm || parts.length < 1 || parts.length > 4 || parts.some((p) => !/^-?[0-9.]+(px|%)$/.test(p) && p !== '0')) return null;
        const [t, rr = t, b = t, l = rr] = parts;
        const ex = q.width / (e.offsetWidth || 1), ey = q.height / (e.offsetHeight || 1);
        const len = (p, full) => (p.endsWith('%') ? full * parseFloat(p) / 100 : parseFloat(p) || 0);
        v0 = Math.max(v0, q.left + len(l, e.offsetWidth) * ex); v1 = Math.min(v1, q.right - len(rr, e.offsetWidth) * ex);
        w0 = Math.max(w0, q.top + len(t, e.offsetHeight) * ey); w1 = Math.min(w1, q.bottom - len(b, e.offsetHeight) * ey);
      }
    }
    return [v0, w0, v1, w1];
  };
  const textNodes = (root) => { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const out = []; let n; while ((n = w.nextNode())) { const p = n.parentElement; if (!p || /^(SCRIPT|STYLE)$/.test(p.tagName) || !n.textContent.trim()) continue; out.push(n); } return out; };
  const rectsOf = (n) => {
    const t = n.textContent, a = t.length - t.trimStart().length, b = t.trimEnd().length;
    const r = document.createRange(); r.setStart(n, a); r.setEnd(n, b);
    return [...r.getClientRects()].filter((q) => q.width > 1 && q.height > 1);
  };
  const tol = ${TEXT_LIMITS.tolPx};
  const els = [];
  const proofSet = new Set();
  roots.forEach((root, ri) => {
    const id = root.getAttribute('data-proof-text') || (root.tagName.toLowerCase() + '#' + ri);
    const frags = [];
    const perLine = {};
    textNodes(root).forEach((n, ni) => {
      proofSet.add(n);
      const op = opOf(n.parentElement);
      const clip = clipOf(n.parentElement);
      const pe = n.parentElement, pr = pe.getBoundingClientRect();
      const px = Math.round(parseFloat(getComputedStyle(pe).fontSize) * (pe.offsetHeight > 0 && pr.height > 0 ? pr.height / pe.offsetHeight : 1) * 10) / 10;
      // a stable key: the capture's own line number when it has one (WR captures), else the node's place in its root
      const row = n.parentElement.closest('[data-line]');
      const base = row && root.contains(row) ? id + ':L' + row.getAttribute('data-line') + ':' + [...root.querySelectorAll('[data-line]')].indexOf(row) : id + ':' + ni;
      rectsOf(n).forEach((q, j) => {
        const key = base + ':' + (perLine[base] = (perLine[base] ?? -1) + 1);
        const f = { k: key, r: [Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)], cut: [], vis: 0, op, px };
        if (!clip) {
          f.unk = true;
          const ix0 = Math.max(q.left, 0), iy0 = Math.max(q.top, 0), ix1 = Math.min(q.right, innerWidth), iy1 = Math.min(q.bottom, innerHeight);
          if (ix1 - ix0 >= 1 && iy1 - iy0 >= 1) f.vis = ((ix1 - ix0) * (iy1 - iy0)) / (q.width * q.height);
        }
        if (clip) {
          const ix0 = Math.max(q.left, clip[0]), iy0 = Math.max(q.top, clip[1]), ix1 = Math.min(q.right, clip[2]), iy1 = Math.min(q.bottom, clip[3]);
          if (ix1 - ix0 >= 1 && iy1 - iy0 >= 1) {
            f.vis = ((ix1 - ix0) * (iy1 - iy0)) / (q.width * q.height);
            if (clip[0] > q.left + tol) f.cut.push('left');
            if (clip[2] < q.right - tol) f.cut.push('right');
            if (clip[1] > q.top + tol) f.cut.push('top');
            if (clip[3] < q.bottom - tol) f.cut.push('bottom');
          }
        }
        // covered: the topmost element at the line's centre is an opaque layer outside this proof
        if (f.vis > 0 && op >= ${PROOF_LIMITS.minOpacity}) {
          const cx = Math.min(innerWidth - 1, Math.max(0, (q.left + q.right) / 2)), cy = Math.min(innerHeight - 1, Math.max(0, (q.top + q.bottom) / 2));
          const stack = document.elementsFromPoint(cx, cy);
          for (const e of stack) {
            if (e === n.parentElement || root.contains(e)) break;
            if (opOf(e) < 0.5) continue;
            const m = /rgba?[(]([^)]+)[)]/.exec(getComputedStyle(e).backgroundColor);
            const a = m ? (m[1].split(',')[3] === undefined ? 1 : Number(m[1].split(',')[3])) : 0;
            if (a >= 0.5 || /^(IMG|VIDEO|CANVAS)$/.test(e.tagName)) { f.cov = true; break; }
          }
        }
        frags.push(f);
      });
    });
    const rowsText = [...root.querySelectorAll('.pc-t')].map((e) => e.textContent);
    els.push({ id, source: root.getAttribute('data-source'), span: root.getAttribute('data-lines'), text: rowsText.length ? rowsText.join(String.fromCharCode(10)) : null, frags });
  });
  // overlaps with other visible text (captions, labels, other proof): only for lines that are really on screen
  const live = els.flatMap((e) => e.frags.filter((f) => f.op >= ${PROOF_LIMITS.minOpacity} && f.vis > 0.5));
  if (live.length) {
    const others = [];
    for (const n of textNodes(document.body)) {
      if (proofSet.has(n) || opOf(n.parentElement) < ${PROOF_LIMITS.minOpacity}) continue;
      for (const q of rectsOf(n)) others.push({ q, t: n.textContent.trim().slice(0, 30), n });
    }
    for (const e of els) for (const f of e.frags) {
      if (f.op < ${PROOF_LIMITS.minOpacity} || f.vis <= 0.5) continue;
      const a = (f.r[2] - f.r[0]) * (f.r[3] - f.r[1]);
      const hit = [...others, ...els.filter((o) => o !== e).flatMap((o) => o.frags.filter((g) => g.op >= ${PROOF_LIMITS.minOpacity} && g.vis > 0.5).map((g) => ({ q: { left: g.r[0], top: g.r[1], right: g.r[2], bottom: g.r[3] }, t: o.id })))].find((o) => {
        const ox = Math.min(f.r[2], o.q.right) - Math.max(f.r[0], o.q.left), oy = Math.min(f.r[3], o.q.bottom) - Math.max(f.r[1], o.q.top);
        if (ox <= 0 || oy <= 0) return false;
        const b = (o.q.right - o.q.left) * (o.q.bottom - o.q.top);
        return ox * oy > ${TEXT_LIMITS.overlap} * Math.min(a, b);
      });
      if (hit) f.hit = hit.t;
    }
  }
  return { els };
}`;

interface Sample {
  w: number;
  op: number;
  free: number;
  vis?: VisibleRect;
}

/**
 * Text rows of a picture from its luminance (0-255, row-major): a pixel is ink when it differs from its row's median by
 * more than 48 (runs touching the left/right edge are margins, not text); ink rows a few pixels apart form one row; rows 6-160 px tall and at most half ink count (text, not panels
 * or photos). Runs in Node and, as source, inside the page.
 */
export function detectTextRows(lum: ArrayLike<number>, w: number, h: number): TextRow[] {
  const hist = new Array(256).fill(0);
  const ink: Array<[number, number, number] | null> = [];
  for (let y = 0; y < h; y++) {
    hist.fill(0);
    const o = y * w;
    for (let x = 0; x < w; x++) hist[lum[o + x]]++;
    let acc = 0;
    let med = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc * 2 >= w) {
        med = v;
        break;
      }
    }
    let n = 0;
    let a = -1;
    let b = -1;
    // ink runs that touch the picture's left or right edge are margins around a panel, not text
    for (let x = 0, r0 = -1; x <= w; x++) {
      const on = x < w && Math.abs(lum[o + x] - med) > 48;
      if (on && r0 < 0) r0 = x;
      if (!on && r0 >= 0) {
        if (r0 > 0 && x < w) {
          n += x - r0;
          if (a < 0) a = r0;
          b = x - 1;
        }
        r0 = -1;
      }
    }
    ink.push(n >= 2 ? [a, b, n] : null);
  }
  const out: TextRow[] = [];
  let cur: { y0: number; y1: number; x0: number; x1: number; n: number } | null = null;
  let gap = 0;
  const close = () => {
    if (!cur) return;
    const hh = cur.y1 - cur.y0 + 1;
    if (hh >= 6 && hh <= 160 && cur.n <= 0.5 * hh * (cur.x1 - cur.x0 + 1)) out.push({ y0: cur.y0, y1: cur.y1, x0: cur.x0, x1: cur.x1 });
    cur = null;
  };
  for (let y = 0; y < h; y++) {
    const r = ink[y];
    if (r) {
      if (cur) {
        cur.y1 = y;
        cur.x0 = Math.min(cur.x0, r[0]);
        cur.x1 = Math.max(cur.x1, r[1]);
        cur.n += r[2];
      } else cur = { y0: y, y1: y, x0: r[0], x1: r[1], n: r[2] };
      gap = 0;
    } else if (cur && ++gap > 2) close();
  }
  close();
  return out;
}

/** Which sides of a row the visible rect cuts (empty when the row is whole or not shown at all). */
export function rowCutSides(row: TextRow, vis: VisibleRect): RowCut['sides'] {
  if (!vis) return [];
  const [vx0, vy0, vx1, vy1] = vis;
  const t = CUT_LIMITS.tolPx;
  const ovY = Math.min(vy1, row.y1 + 1) - Math.max(vy0, row.y0);
  const ovX = Math.min(vx1, row.x1 + 1) - Math.max(vx0, row.x0);
  if (ovY < CUT_LIMITS.minVisiblePx || ovX < CUT_LIMITS.minVisiblePx) return [];
  const sides: RowCut['sides'] = [];
  if (vx0 > row.x0 + t) sides.push('left');
  if (vx1 < row.x1 + 1 - t) sides.push('right');
  if (vy0 > row.y0 + t) sides.push('top');
  if (vy1 < row.y1 + 1 - t) sides.push('bottom');
  return sides;
}

/** Stretches of at least CUT_LIMITS.minRunSec in which a row is shown (picture on screen) but cut. */
export function rowCuts(rows: readonly TextRow[], samples: ReadonlyArray<{ on: boolean; vis: VisibleRect }>, times: readonly number[], step: number): RowCut[] {
  const out: RowCut[] = [];
  for (const row of rows) {
    let start = -1;
    let sides = new Set<RowCut['sides'][number]>();
    const end = (k: number) => {
      if (start >= 0 && (k - start) * step >= CUT_LIMITS.minRunSec - 1e-9) out.push({ ...row, sides: [...sides], from: times[start]!, to: times[k - 1]! });
      start = -1;
      sides = new Set();
    };
    samples.forEach((s, k) => {
      const c = s.on ? rowCutSides(row, s.vis) : [];
      if (c.length) {
        if (start < 0) start = k;
        c.forEach((x) => sides.add(x));
      } else end(k);
    });
    end(samples.length);
  }
  return out.sort((a, b) => a.from - b.from || a.y0 - b.y0);
}

/** In the page: the picture's text rows from a canvas copy (same origin, so its pixels are readable). */
const ROWS = (src: string) => `(async () => {
  const im = new Image();
  im.src = ${JSON.stringify(src)};
  try { await im.decode(); } catch { return []; }
  const w = im.naturalWidth, h = im.naturalHeight;
  if (!w || !h || w * h > 12e6) return [];
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, w, h).data;
  const lum = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = Math.round(0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]);
  return (${detectTextRows.toString()})(lum, w, h);
})()`;

const CSP = "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'; form-action 'none'; frame-src 'none'; object-src 'none'; worker-src 'none'";
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf' };

/** Serves one folder on 127.0.0.1 with the engine's CSP; nothing outside the folder is reachable. */
function serve(root: string): Promise<http.Server> {
  const srv = http.createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? '/').split('?')[0]!).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(root, rel);
    if (!file.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-security-policy': CSP, 'x-content-type-options': 'nosniff' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve(srv)));
}

/** Measures, in the page, each target's best <img>: visible width (clipped to the frame), cumulative opacity, unobstructed share. */
const MEASURE = `(srcs) => srcs.map((src) => {
  let best = { w: 0, op: 0, free: 0 };
  for (const im of document.querySelectorAll('img')) {
    const a = im.getAttribute('src') || '';
    if (a !== src && a !== './' + src) continue;
    if (!im.complete || !im.naturalWidth) continue;
    const r = im.getBoundingClientRect();
    const x0 = Math.max(0, r.left), y0 = Math.max(0, r.top), x1 = Math.min(innerWidth, r.right), y1 = Math.min(innerHeight, r.bottom);
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;
    let op = 1;
    for (let e = im; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') { op = 0; break; }
      op *= Number(cs.opacity);
    }
    // occluded where an element stacked ABOVE the picture is itself opaque (an opaque background, or another picture/video);
    // see-through layers (grain, vignette, glow, text callouts) do not hide it
    const opaqueAbove = (el) => {
      let o = 1;
      for (let e = el; e && e.nodeType === 1; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
      if (o < 0.5) return false;
      // pictures, video and canvases (WebGL/2D drawing) above the proof hide it
      if (el.tagName === 'IMG' || el.tagName === 'VIDEO' || el.tagName === 'CANVAS') return true;
      const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(el).backgroundColor);
      const a = m ? (m[1].split(',')[3] === undefined ? 1 : Number(m[1].split(',')[3])) : 0;
      return a >= 0.5;
    };
    let hit = 0, n = 0;
    for (let i = 1; i <= 3; i++) for (let j = 1; j <= 3; j++) {
      n++;
      const stack = document.elementsFromPoint(x0 + (x1 - x0) * i / 4, y0 + (y1 - y0) * j / 4);
      const k = stack.indexOf(im);
      if (k >= 0 && !stack.slice(0, k).some((e) => !im.contains(e) && opaqueAbove(e))) hit++;
    }
    // the visible part of the picture in its own pixels: object-fit/object-position inside the content box, then every clip
    const c0 = getComputedStyle(im);
    const px = (v) => parseFloat(v) || 0;
    const sx = r.width / (im.offsetWidth || 1), sy = r.height / (im.offsetHeight || 1);
    const pl = px(c0.paddingLeft), pt = px(c0.paddingTop), cw = im.clientWidth - pl - px(c0.paddingRight), ch = im.clientHeight - pt - px(c0.paddingBottom);
    const nw = im.naturalWidth, nh = im.naturalHeight;
    let dw = cw, dh = ch;
    const fit = c0.objectFit;
    if (fit === 'none') { dw = nw; dh = nh; }
    else if (fit === 'contain' || fit === 'cover' || fit === 'scale-down') {
      let k = fit === 'cover' ? Math.max(cw / nw, ch / nh) : Math.min(cw / nw, ch / nh);
      if (fit === 'scale-down') k = Math.min(1, k);
      dw = nw * k; dh = nh * k;
    }
    const pos = String(c0.objectPosition || '50% 50%').trim().split(/\\s+/);
    const off = (v, free) => (/^-?[\\d.]+%$/.test(v || '') ? free * parseFloat(v) / 100 : /^-?[\\d.]+px$/.test(v || '') ? parseFloat(v) : NaN);
    const ox = off(pos[0], cw - dw), oy = off(pos[1], ch - dh);
    const bx = r.left + (px(c0.borderLeftWidth) + pl) * sx, by = r.top + (px(c0.borderTopWidth) + pt) * sy;
    let v0 = Math.max(0, bx), w0 = Math.max(0, by), v1 = Math.min(innerWidth, bx + cw * sx), w1 = Math.min(innerHeight, by + ch * sy);
    let known = Number.isFinite(ox) && Number.isFinite(oy) && cw > 0 && ch > 0;
    for (let e = im; e && e.nodeType === 1 && known; e = e.parentElement) {
      const c = getComputedStyle(e);
      const q = e.getBoundingClientRect();
      if (e !== im) {
        if (c.overflowX !== 'visible') { v0 = Math.max(v0, q.left); v1 = Math.min(v1, q.right); }
        if (c.overflowY !== 'visible') { w0 = Math.max(w0, q.top); w1 = Math.min(w1, q.bottom); }
      }
      if (c.clipPath && c.clipPath !== 'none') {
        const mm = /^inset\\(([^)]*)\\)$/.exec(c.clipPath.trim());
        const parts = mm ? mm[1].split(/\\s+round\\s+/)[0].trim().split(/\\s+/) : [];
        if (!mm || parts.length < 1 || parts.length > 4 || parts.some((p) => !/^-?[\\d.]+(px|%)$/.test(p) && p !== '0')) { known = false; break; }
        const [t, rr = t, b = t, l = rr] = parts;
        const ex = q.width / (e.offsetWidth || 1), ey = q.height / (e.offsetHeight || 1);
        const len = (p, full) => (p.endsWith('%') ? full * parseFloat(p) / 100 : parseFloat(p) || 0);
        v0 = Math.max(v0, q.left + len(l, e.offsetWidth) * ex); v1 = Math.min(v1, q.right - len(rr, e.offsetWidth) * ex);
        w0 = Math.max(w0, q.top + len(t, e.offsetHeight) * ey); w1 = Math.min(w1, q.bottom - len(b, e.offsetHeight) * ey);
      }
    }
    const kx = sx * dw / nw, ky = sy * dh / nh;
    const vis = known && v1 > v0 && w1 > w0 && kx > 0 && ky > 0 ? [(v0 - bx - ox * sx) / kx, (w0 - by - oy * sy) / ky, (v1 - bx - ox * sx) / kx, (w1 - by - oy * sy) / ky] : null;
    const m = { w: x1 - x0, op, free: hit / n, vis };
    if (m.w * m.op * m.free > best.w * best.op * best.free) best = m;
  }
  return best;
})`;

/**
 * Opens a COPY of the assembled scene (lib synced from the pinned engine, as the engine's own syncLib does) and samples
 * it every `stepSec`. Chromium runs with no network: every request that is not the local scene server is aborted.
 */
export async function probeProof(sceneDir: string, engineDir: string, targets: readonly ProofTarget[], beats: ReadonlyArray<{ id: string; s: number; e: number }>, opts: { stepSec?: number; timeoutMs?: number } = {}): Promise<ProofReport> {
  const step = opts.stepSec ?? PROOF_LIMITS.stepSec;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-proof-'));
  const pageErrors: string[] = [];
  let srv: http.Server | null = null;
  let browser: { close: () => Promise<void> } | null = null;
  try {
    fs.cpSync(sceneDir, tmp, { recursive: true, filter: (s) => !/^lib([\\/]|$)/.test(path.relative(sceneDir, s)) });
    for (const sub of ['vendor', 'fonts', 'runtime']) fs.cpSync(path.join(engineDir, sub), path.join(tmp, 'lib', sub), { recursive: true });
    srv = await serve(tmp);
    const port = (srv.address() as { port: number }).port;
    const { chromium } = await import('@playwright/test');
    const b = await chromium.launch({ headless: true, args: ['--proxy-server=http://127.0.0.1:9', `--proxy-bypass-list=<-loopback>;127.0.0.1:${port}`, '--disable-quic', '--disable-extensions'] });
    browser = b;
    const ctx = await b.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    await ctx.route('**/*', (route) => (route.request().url().startsWith(`http://127.0.0.1:${port}/`) ? route.continue() : route.abort()));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(String(e.message).slice(0, 200)));
    page.setDefaultTimeout(opts.timeoutMs ?? 60_000);
    await page.goto(`http://127.0.0.1:${port}/index.html`);
    await page.waitForFunction('window.__scene && window.__scene.ready');
    await page.evaluate('window.__scene.ready');
    // hit-testing must see every layer: an overlay with pointer-events:none still covers the picture on screen
    await page.addStyleTag({ content: '*, *::before, *::after { pointer-events: auto !important; }' });
    await page.evaluate('Promise.all([...document.images].map((i) => (i.complete ? null : i.decode().catch(() => null))))');
    const duration = Number(await page.evaluate('window.__scene.duration'));
    const srcs = targets.map((t) => t.src);
    const rowsOf: TextRow[][] = [];
    for (const tg of targets) rowsOf.push(((await page.evaluate(ROWS(tg.src))) as TextRow[] | null) ?? []);
    const per: Sample[][] = targets.map(() => []);
    const textSamples: TextSample[] = [];
    const overlaySamples: OverlaySample[] = [];
    // a WR-assembled scene carries WR's data block: then the overlay must be intact
    const expectOverlay = /id="wr-data"/.test(fs.readFileSync(path.join(sceneDir, 'index.html'), 'utf8'));
    const times: number[] = [];
    for (let t = 0; t <= duration + 1e-9; t = Math.round((t + step) * 1000) / 1000) {
      await page.evaluate(`window.__scene.seek(${t})`);
      const m = (await page.evaluate(`(${MEASURE})(${JSON.stringify(srcs)})`)) as Sample[];
      m.forEach((x, i) => per[i]!.push(x));
      textSamples.push((await page.evaluate(`(${MEASURE_TEXT})()`)) as TextSample);
      if (expectOverlay) overlaySamples.push((await page.evaluate(`(${MEASURE_OVERLAY})()`)) as OverlaySample);
      times.push(t);
    }
    const shown = (x: Sample) => x.w >= PROOF_LIMITS.minWidthPx && x.op >= PROOF_LIMITS.minOpacity && x.free >= PROOF_LIMITS.minUnobstructed;
    const results = targets.map((tg, i) => {
      let run = 0;
      let longest = 0;
      let first: number | null = null;
      let count = 0;
      const inBeats = new Set<string>();
      per[i]!.forEach((x, k) => {
        if (shown(x)) {
          count++;
          run++;
          longest = Math.max(longest, run);
          first ??= times[k]!;
          const bt = beats.find((y) => times[k]! >= y.s && times[k]! < y.e);
          if (bt) inBeats.add(bt.id);
        } else run = 0;
      });
      const r2 = (v: number) => Math.round(v * 100) / 100;
      // a cut counts while the picture is really on screen (opaque, not covered), whatever its size
      const cuts = rowCuts(rowsOf[i]!, per[i]!.map((x) => ({ on: x.w > 0 && x.op >= PROOF_LIMITS.minOpacity && x.free >= PROOF_LIMITS.minUnobstructed, vis: x.vis ?? null })), times, step);
      return { id: tg.id, src: tg.src, visibleSec: r2(count * step), longestRunSec: r2(longest * step), firstVisibleAt: first, maxWidthPx: Math.round(Math.max(0, ...per[i]!.map((x) => x.w))), maxOpacity: r2(Math.max(0, ...per[i]!.map((x) => x.op))), beats: [...inBeats], textRows: rowsOf[i]!.length, cutRows: cuts.map((c) => ({ ...c, from: r2(c.from), to: r2(c.to) })) };
    });
    return { version: PROOF_PROBE_VERSION, stepSec: step, samples: times.length, durationSec: duration, targets: results, texts: textProofResults(textSamples, times, step), overlay: expectOverlay ? overlayProblems(overlaySamples, times, step) : null, pageErrors };
  } finally {
    await browser?.close().catch(() => {});
    srv?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** The gate: every REQUIRED proof picture must really be on screen, readable and long enough. */
/** RCV-02: one required code capture, bound to its artefact, capture id, source, line span and exact rows text. */
export interface RequiredCapture { captureId: string; artefactId: string; source: string; span: string; text: string }
export function proofProblems(report: ProofReport, required: readonly string[], requiredText: readonly RequiredCapture[] = []): string[] {
  const out: string[] = [...(report.overlay ?? [])];
  // A7 review + RCV-02: each required capture must be on the page AS WR made it (same id, source, lines and text),
  // held still and whole; an element with the same source label but other lines or other text does not count
  for (const rq of requiredText) {
    const same = (report.texts ?? []).filter((t) => t.id === rq.captureId);
    const exact = same.filter((t) => t.source === rq.source && t.span === rq.span && t.text === rq.text);
    const best = Math.max(0, ...exact.map((t) => t.longestReadableSec));
    if (same.length && !exact.length) out.push(`required code proof ${rq.artefactId} (${rq.captureId}): the capture on the page is not the one WR made (source, lines or text changed)`);
    else if (best < PROOF_LIMITS.minRunSec) out.push(`required code proof ${rq.artefactId} (${rq.captureId}, ${rq.source} lines ${rq.span}): not held still and whole for ${PROOF_LIMITS.minRunSec}s (longest ${best}s)`);
  }
  for (const id of required) {
    const r = report.targets.find((x) => x.id === id);
    if (!r) {
      out.push(`${id}: required proof picture is not in the page`);
      continue;
    }
    if (r.visibleSec < PROOF_LIMITS.minVisibleSec || r.longestRunSec < PROOF_LIMITS.minRunSec)
      out.push(`${id}: on screen ${r.visibleSec}s (longest ${r.longestRunSec}s) at >= ${PROOF_LIMITS.minWidthPx}px wide, opacity >= ${PROOF_LIMITS.minOpacity}, mostly unobstructed; needs ${PROOF_LIMITS.minVisibleSec}s and ${PROOF_LIMITS.minRunSec}s in one stretch (widest ${r.maxWidthPx}px)`);
  }
  for (const r of report.targets) {
    const cuts = r.cutRows ?? [];
    if (cuts.length)
      out.push(`${r.id}: a crop or the frame edge cuts text rows of the picture for >= ${CUT_LIMITS.minRunSec}s (show each row whole or not at all): ` + cuts.slice(0, CUT_LIMITS.maxReported).map((c) => `row y ${c.y0}-${c.y1} cut ${c.sides.join('+')} at ${c.from}-${c.to}s`).join('; ') + (cuts.length > CUT_LIMITS.maxReported ? `; +${cuts.length - CUT_LIMITS.maxReported} more` : ''));
  }
  // A7 CR-07: readable proof drawn as text is held whole and still, never clipped into a different meaning
  for (const t of report.texts ?? []) out.push(...t.problems);
  if (report.pageErrors.length) out.push(`page errors: ${report.pageErrors.slice(0, 3).join(' | ')}`);
  return out;
}
