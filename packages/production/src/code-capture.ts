/**
 * A7 CR-04 mobile-first proof capture. A code proof on a phone is one or two relevant STATEMENTS, not a file: large type,
 * wrapped the way a reader expects (continuation rows indented under their statement, every row tagged with its source
 * line), the exact source text (only the common leading indentation is removed), and highlights drawn as inline marks
 * that grow the glyph box instead of being boxes placed over it, so a highlight can never clip a glyph.
 *
 * Pure: no files, no DOM. `codeCaptureHtml` renders the capture as an HTML fragment the native page can place; the proof
 * probe then measures that fragment like any readable proof text (data-proof-text).
 */

export const CODE_CAPTURE_VERSION = 'wr.code-capture/1';
/**
 * Phone sizes. 36 px is the smallest code type for a 1080x1920 Short (about 12-13 px on a 6.1" phone); the default is
 * 40 px. A monospace advance is 0.6 em. Rows have 1.5 line height, so a mark's vertical padding stays inside its own row.
 * maxRows: more than this is not one statement on one phone screen; capture fewer lines.
 */
export const CAPTURE_LIMITS = { minFontPx: 36, defaultFontPx: 40, maxFontPx: 56, charEm: 0.6, lineH: 1.5, contIndent: 2, maxRows: 8, defaultWidthPx: 768, padPx: 24 } as const;

export interface CaptureRow {
  /** the 1-based source line this row shows */
  line: number;
  /** a continuation of the previous row's statement line */
  cont: boolean;
  /** the row's text: for a continuation, `indent` spaces then the source characters */
  text: string;
  indent: number;
  /** where this row's characters start in the (dedented) source line */
  from: number;
  /** highlighted character ranges in `text` (row columns) */
  marks: Array<[number, number]>;
}
export interface CodeCapture {
  version: typeof CODE_CAPTURE_VERSION;
  source: string;
  fromLine: number;
  toLine: number;
  fontPx: number;
  widthPx: number;
  cols: number;
  gutterCols: number;
  dedent: number;
  rows: CaptureRow[];
  heightPx: number;
  problems: string[];
}

const BREAK_AFTER = new Set([' ', ',', ';', '(', '{', '[']);
/**
 * How good a row break before index i of s is: 2 after a space, comma, semicolon or opening bracket; 1 before a member
 * dot (it splits a qualified name, so only when no better break is near); 0 not allowed.
 */
function breakRank(s: string, i: number): number {
  if (i <= 0 || i >= s.length) return 0;
  if (BREAK_AFTER.has(s[i - 1]!)) return 2;
  return s[i] === '.' && /[\w)\]]/.test(s[i - 1]!) ? 1 : 0;
}

/** Wraps one dedented line into rows of at most `cols` characters (continuations indented). Never drops a character. */
export function wrapLine(s: string, cols: number, contIndent: number = CAPTURE_LIMITS.contIndent): Array<{ from: number; to: number; indent: number }> {
  if (!Number.isFinite(cols) || cols < 8) throw new Error('wrapLine: cols must be at least 8');
  const lead = /^ */.exec(s)![0].length;
  const ind = Math.min(lead + contIndent, Math.floor(cols / 3));
  const out: Array<{ from: number; to: number; indent: number }> = [];
  let from = 0;
  let indent = 0;
  while (s.length - from > cols - indent) {
    const room = cols - indent;
    // the last good break that keeps the row at least 40 % full, else the last member dot, else any good break
    const find = (rank: number, min: number) => { for (let i = from + room; i > min; i--) if (breakRank(s, i) >= rank) return i; return -1; };
    let cut = find(2, from + Math.floor(room * 0.4));
    // a space break helps only if the token after it then fits on a continuation row; when that token is a qualified
    // name too long for any row, fill this row up to its last member dot instead (fewer rows, same characters)
    if (cut > 0) {
      let next = cut + 1;
      while (next < s.length && breakRank(s, next) < 2) next++;
      if (s.slice(cut, next).trimEnd().length > cols - ind) for (let i = from + room; i > cut; i--) if (breakRank(s, i) === 1) { cut = i; break; }
    }
    if (cut < 0) cut = find(1, from);
    if (cut < 0) cut = find(2, from);
    if (cut <= from) cut = from + room; // one token longer than a row: a hard break is the only faithful choice
    out.push({ from, to: cut, indent });
    from = cut;
    // a continuation starts at its first visible character; the skipped spaces stay at the end of the row before
    while (from < s.length && s[from] === ' ' && out.length) {
      out[out.length - 1]!.to = from + 1;
      from++;
    }
    indent = ind;
  }
  out.push({ from, to: s.length, indent });
  return out;
}

/** Captures source lines fromLine..toLine (1-based, inclusive) of `src` for a phone. */
export function captureStatement(src: string, o: { source: string; fromLine: number; toLine?: number; fontPx?: number; widthPx?: number; highlight?: ReadonlyArray<{ line: number; text: string }> }): CodeCapture {
  const L = CAPTURE_LIMITS;
  const problems: string[] = [];
  const all = src.replace(/\r\n/g, '\n').split('\n');
  const fromLine = o.fromLine;
  const toLine = o.toLine ?? o.fromLine;
  const fontPx = o.fontPx ?? L.defaultFontPx;
  const widthPx = o.widthPx ?? L.defaultWidthPx;
  if (!Number.isInteger(fromLine) || !Number.isInteger(toLine) || fromLine < 1 || toLine < fromLine || toLine > all.length) problems.push(`lines ${fromLine}-${toLine} are not in the source (1-${all.length})`);
  if (fontPx < L.minFontPx || fontPx > L.maxFontPx) problems.push(`code type ${fontPx}px is outside ${L.minFontPx}-${L.maxFontPx}px (phone readability)`);
  const lines = problems.length ? [] : all.slice(fromLine - 1, toLine);
  for (const [k, t] of lines.entries()) if (/\t/.test(t)) lines[k] = t.replace(/\t/g, '  '); // a tab is shown as two spaces
  const dedent = Math.min(...lines.filter((t) => t.trim()).map((t) => /^ */.exec(t)![0].length), 99);
  const ded = lines.map((t) => t.slice(Math.min(dedent, /^ */.exec(t)![0].length)));
  const gutterCols = String(toLine).length + 1;
  const adv = fontPx * L.charEm;
  const cols = Math.floor((widthPx - 2 * L.padPx) / adv) - gutterCols;
  if (cols < 16) problems.push(`only ${cols} columns at ${fontPx}px in ${widthPx}px: widen the capture or capture less`);
  const rows: CaptureRow[] = [];
  const marksByLine = new Map<number, Array<[number, number]>>();
  for (const h of o.highlight ?? []) {
    const t = ded[h.line - fromLine];
    if (t === undefined) { problems.push(`highlight on line ${h.line}: not a captured line`); continue; }
    const a = t.indexOf(h.text);
    if (!h.text || a < 0) { problems.push(`highlight ${JSON.stringify(h.text).slice(0, 40)}: not on line ${h.line} as written`); continue; }
    if (t.indexOf(h.text, a + 1) >= 0) { problems.push(`highlight ${JSON.stringify(h.text).slice(0, 40)}: appears twice on line ${h.line}; highlight a longer part`); continue; }
    marksByLine.set(h.line, [...(marksByLine.get(h.line) ?? []), [a, a + h.text.length]]);
  }
  if (cols >= 16) {
    ded.forEach((t, k) => {
      const line = fromLine + k;
      for (const [j, w] of wrapLine(t, cols).entries()) {
        const marks: Array<[number, number]> = [];
        for (const [a, b] of marksByLine.get(line) ?? []) {
          const x0 = Math.max(a, w.from), x1 = Math.min(b, w.to);
          // a mark never covers the spaces a row ends with
          let e = x1;
          while (e > x0 && t[e - 1] === ' ') e--;
          if (e > x0) marks.push([x0 - w.from + w.indent, e - w.from + w.indent]);
        }
        // A7 review: marks are sorted and merged, so the HTML never repeats or drops a character
        marks.sort((p, q) => p[0] - q[0]);
        for (let m = 1; m < marks.length; ) { if (marks[m]![0] <= marks[m - 1]![1]) { marks[m - 1]![1] = Math.max(marks[m - 1]![1], marks[m]![1]); marks.splice(m, 1); } else m++; }
        rows.push({ line, cont: j > 0, text: ' '.repeat(w.indent) + t.slice(w.from, w.to), indent: w.indent, from: w.from, marks });
      }
    });
  }
  if (rows.length > L.maxRows) problems.push(`${rows.length} rows at ${fontPx}px: more than ${L.maxRows} is not one statement on a phone screen; capture fewer lines`);
  // the capture must be the source, character for character (only the common indentation is removed)
  ded.forEach((t, k) => {
    const back = rows.filter((r) => r.line === fromLine + k).map((r) => r.text.slice(r.indent)).join('');
    if (back !== t) problems.push(`line ${fromLine + k}: the wrapped rows do not join back to the source line`);
  });
  for (const r of rows) if (r.text.trimEnd().length > cols) problems.push(`line ${r.line}: a row is ${r.text.length} columns, over ${cols}`);
  const heightPx = Math.ceil(rows.length * fontPx * L.lineH + 2 * L.padPx + fontPx * 0.9);
  return { version: CODE_CAPTURE_VERSION, source: o.source, fromLine, toLine, fontPx, widthPx, cols, gutterCols, dedent, rows, heightPx, problems };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The capture as an HTML fragment (no script). Rows never wrap again in the page (white-space: pre, the width is
 * computed for the columns); marks are inline, padded inside the row's line height and pulled back by a negative margin,
 * so they change no column and clip no glyph. The figure caption is the provenance: file and line numbers.
 */
export function codeCaptureHtml(c: CodeCapture, o: { id: string; accent?: string; markColor?: string } = { id: 'code' }): string {
  const L = CAPTURE_LIMITS;
  const accent = o.accent ?? '#c6f24e';
  const mark = o.markColor ?? 'rgba(198,242,78,0.22)';
  const lines = c.fromLine === c.toLine ? `line ${c.fromLine}` : `lines ${c.fromLine}-${c.toLine}`;
  const pad = Math.round(c.fontPx * (L.lineH - 1.2) / 2);
  const css = [
    `.pc-code{box-sizing:border-box;width:${c.widthPx}px;padding:${L.padPx}px;border-radius:24px;background:rgba(10,14,12,0.94);border:2px solid rgba(255,255,255,0.12);font-family:'JetBrains Mono','Fira Code',ui-monospace,monospace;color:#e8efe9;margin:0}`,
    `.pc-code figcaption{font-size:${Math.max(30, Math.round(c.fontPx * 0.75))}px;line-height:1.3;color:#9fb0a4;margin:0 0 ${Math.round(c.fontPx * 0.3)}px;white-space:nowrap;overflow:visible}`,
    `.pc-code .pc-r{display:flex;font-size:${c.fontPx}px;line-height:${L.lineH};white-space:pre}`,
    `.pc-code .pc-n{flex:0 0 ${c.gutterCols}ch;color:#6f8276;text-align:left}`,
    `.pc-code .pc-t{flex:0 0 ${c.cols}ch}`,
    `.pc-code mark{background:${mark};color:inherit;box-shadow:inset 0 0 0 3px ${accent};border-radius:8px;padding:${pad}px 0.15em;margin:0 -0.15em;-webkit-box-decoration-break:clone;box-decoration-break:clone}`,
  ].join('');
  const rows = c.rows.map((r) => {
    let html = '';
    let at = 0;
    for (const [a0, b] of [...r.marks].sort((p, q) => p[0] - q[0])) {
      const a = Math.max(a0, at);
      if (b <= a) continue;
      html += esc(r.text.slice(at, a)) + '<mark>' + esc(r.text.slice(a, b)) + '</mark>';
      at = b;
    }
    html += esc(r.text.slice(at));
    return `<div class="pc-r${r.cont ? ' pc-c' : ''}" data-line="${r.line}"><span class="pc-n">${r.cont ? '' : r.line}</span><span class="pc-t">${html}</span></div>`;
  });
  // the rows' text, with the tags removed, is the capture's text exactly (nothing repeated or dropped)
  const unesc = (s: string) => s.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  rows.forEach((h, k) => { const t = /<span class="pc-t">(.*)<\/span><\/div>$/.exec(h)?.[1] ?? ''; if (unesc(t) !== c.rows[k]!.text) throw new Error(`code capture: row ${k} does not render its own text`); });
  return `<style>${css}</style><figure class="pc-code" data-proof-text="${esc(o.id)}" data-source="${esc(c.source)}" data-lines="${c.fromLine}-${c.toLine}"><figcaption>${esc(c.source.split('/').pop() ?? c.source)} · ${lines}</figcaption>${rows.join('')}</figure>`;
}
