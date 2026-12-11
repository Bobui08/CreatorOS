// A7 CR-04 mobile-first proof capture: one statement, phone-size type, faithful wrapping with line provenance,
// highlights that cannot clip a glyph. The two statements are the real ones VIDEO08 V4 showed.
import { describe, expect, it } from 'vitest';
import { CAPTURE_LIMITS, captureStatement, codeCaptureHtml, wrapLine } from '../src/code-capture.ts';

const SRC = [
  'export class Service {',
  '  run() {',
  '    const budget = AGENT_BUDGET.maxCallsPerDigest + AGENT_BUDGET.maxRepairs;',
  '    return budget;',
  '  }',
  '}',
  'const AGENT_BUDGET = { maxCallsPerDigest: 1, maxRepairs: 1 } as const;',
].join('\n');

describe('A7 CR-04 code capture', () => {
  it('captures one statement at phone size; every row joins back to the exact source line and keeps its line number', () => {
    const c = captureStatement(SRC, { source: 'packages/service/src/production-service.ts', fromLine: 3, highlight: [{ line: 3, text: '+' }] });
    expect(c.problems).toEqual([]);
    expect(c.fontPx).toBe(40);
    expect(c.dedent).toBe(4);
    expect(c.rows.map((r) => [r.line, r.cont, r.text])).toEqual([
      [3, false, 'const budget = AGENT_BUDGET'],
      [3, true, '  .maxCallsPerDigest + '],
      [3, true, '  AGENT_BUDGET.maxRepairs;'],
    ]);
    expect(c.rows.map((r) => r.text.slice(r.indent)).join('')).toBe(SRC.split('\n')[2]!.trimStart());
    // the operator V4 clipped off the right edge is on screen and marked
    const r = c.rows[1]!;
    expect(c.cols).toBe(28); // 768 px (the caption-safe width) at 40 px
    expect(r.marks).toEqual([[r.text.indexOf('+'), r.text.indexOf('+') + 1]]);
    for (const x of c.rows) expect(x.text.trimEnd().length).toBeLessThanOrEqual(c.cols);
  });
  it('wraps at spaces, commas, brackets or before a member dot; a token longer than a row is hard-broken but never dropped', () => {
    expect(wrapLine('const AGENT_BUDGET = { maxCallsPerDigest: 1, maxRepairs: 1 } as const;', 30)).toEqual([
      { from: 0, to: 23, indent: 0 }, { from: 23, to: 45, indent: 2 }, { from: 45, to: 70, indent: 2 },
    ]);
    const long = 'x'.repeat(50);
    const w = wrapLine(long, 20);
    expect(w.map((x) => long.slice(x.from, x.to)).join('')).toBe(long);
    expect(wrapLine('a.b', 40)).toEqual([{ from: 0, to: 3, indent: 0 }]);
    // with no space near the end, a member dot is the break (not a hard break inside a name)
    expect(wrapLine('someObject.someLongPropertyName.another', 24).map((x) => x.from)).toEqual([0, 10, 31]);
  });
  it('refuses small type, missing lines, a highlight that is not in the line or is ambiguous, and a capture too long for a phone', () => {
    expect(captureStatement(SRC, { source: 's', fromLine: 7, fontPx: 30 }).problems).toEqual([expect.stringMatching(/30px is outside 36-56px/)]);
    expect(captureStatement(SRC, { source: 's', fromLine: 9 }).problems).toEqual([expect.stringMatching(/lines 9-9 are not in the source/)]);
    expect(captureStatement(SRC, { source: 's', fromLine: 7, highlight: [{ line: 7, text: 'maxRetries' }] }).problems).toEqual([expect.stringMatching(/not on line 7 as written/)]);
    expect(captureStatement(SRC, { source: 's', fromLine: 7, highlight: [{ line: 7, text: '1' }] }).problems).toEqual([expect.stringMatching(/appears twice/)]);
    const big = Array.from({ length: 12 }, (_, i) => `const v${i} = ${i};`).join('\n');
    expect(captureStatement(big, { source: 's', fromLine: 1, toLine: 12 }).problems).toEqual([expect.stringMatching(/12 rows at 40px: more than 8/)]);
  });
  it('a highlight spanning a wrap is split per row and never covers the trailing space', () => {
    const c = captureStatement(SRC, { source: 's', fromLine: 7, fontPx: 48, highlight: [{ line: 7, text: 'maxCallsPerDigest: 1, maxRepairs: 1' }] });
    expect(c.problems).toEqual([]);
    const marked = c.rows.flatMap((r) => r.marks.map(([a, b]) => r.text.slice(a, b)));
    expect(marked.join(' ')).toBe('maxCallsPerDigest: 1, maxRepairs: 1');
    for (const m of marked) expect(m).toBe(m.trim());
  });
  it('renders escaped HTML with provenance, inline marks and fixed columns (no second wrap in the page)', () => {
    const c = captureStatement('if (a < b && c > d) go("x");', { source: 'src/<a>.ts', fromLine: 1, highlight: [{ line: 1, text: 'a < b' }] });
    const h = codeCaptureHtml(c, { id: 'p1' });
    expect(h).toContain('data-proof-text="p1"');
    // the figure caption names the file (the full path stays in data-source)
    expect(h).toContain('<figcaption>&lt;a&gt;.ts · line 1</figcaption>');
    expect(h).toContain('data-source="src/&lt;a&gt;.ts"');
    expect(h).toContain('<mark>a &lt; b</mark>');
    expect(h).toContain('white-space:pre');
    expect(h).not.toMatch(/<script|wr-/);
    expect(CAPTURE_LIMITS.minFontPx).toBe(36);
  });
});

describe('A7 CR-04 workspace captures', () => {
  it('finds the shot lines in the verified source and writes a capture with their real line numbers; a missing file or lines are named', async () => {
    const { findSourceLines, workspaceCaptures } = await import('../src/authoring.ts');
    expect(findSourceLines(SRC, ['    return budget;', '  }'])).toBe(4);
    expect(findSourceLines(SRC, ['nope'])).toBeNull();
    const bundle = { beats: [{ id: 'b2', shots: [{ type: 'code_view', code: { artefactId: 'a-code', lang: 'ts', lines: ['const AGENT_BUDGET = { maxCallsPerDigest: 1, maxRepairs: 1 } as const;'], highlight: [0] } }, { type: 'code_view', code: { artefactId: 'a-gone', lang: 'ts', lines: ['x'] } }] }] } as never;
    const c = workspaceCaptures({ bundle, code: { 'a-code': { text: SRC, source: 'packages/service/src/production-service.ts' } } });
    expect(c[0]).toMatchObject({ file: 'captures/b2-1.html', lines: '7-7', problems: [] });
    expect(c[0]!.html).toContain('data-proof-text="b2-1"');
    expect(c[0]!.html).toContain('production-service.ts · line 7');
    expect(c[1]).toMatchObject({ file: 'captures/b2-2.html', problems: ['the code file is not available to the workspace'], html: null });
  });
});

describe('A7 review: marks never repeat text; ambiguous source lines are refused', () => {
  it('a doubled or reversed highlight renders each character once', () => {
    const c = captureStatement('const a = b + c;', { source: 'x.ts', fromLine: 1, highlight: [{ line: 1, text: 'c' }, { line: 1, text: 'b + c' }, { line: 1, text: 'b + c' }] });
    const h = codeCaptureHtml(c, { id: 'p' });
    const t = /<span class="pc-t">(.*?)<\/span><\/div>/.exec(h)![1]!.replace(/<[^>]*>/g, '');
    expect(t).toBe('const a = b + c;');
    expect(c.rows[0]!.marks.length).toBe(1);
  });
  it('workspaceCaptures dedupes highlight indices and refuses lines found twice in the file', async () => {
    const { workspaceCaptures } = await import('../src/authoring.ts');
    const bundle = { beats: [{ id: 'b1', shots: [{ code: { artefactId: 'f', lines: ['return x;'], highlight: [0, 0] } }] }] } as never;
    const twice = workspaceCaptures({ bundle, code: { f: { text: 'function a() {\n  return x;\n}\nfunction b() {\n  return x;\n}\n', source: 'src/f.ts' } } });
    expect(twice[0]!.problems.join()).toMatch(/more than once/);
    const once = workspaceCaptures({ bundle, code: { f: { text: 'function a() {\n  return x;\n}\n', source: 'src/f.ts' } } });
    expect(once[0]!.problems).toEqual([]);
    expect(once[0]!.artefactId).toBe('f');
    expect((once[0]!.html!.match(/return x;/g) ?? []).length).toBe(1);
  });
  it('wrapLine refuses a width it cannot fill', () => {
    expect(() => wrapLine('abc', 0)).toThrow(/cols must be at least 8/);
  });
});

describe('RCV-01: required code proof comes from the brief and fails closed', () => {
  it('a required artefact with no shot, or a failed capture, is a problem; each built capture is an exact obligation', async () => {
    const { requiredCodeProof, workspaceCaptures } = await import('../src/authoring.ts');
    const code = { f: { text: 'function a() {\n  return x;\n}\nconst y = 2;\n', source: 'src/f.ts' } };
    const bundle = { beats: [{ id: 'b1', shots: [{ code: { artefactId: 'f', lines: ['return x;'] } }] }, { id: 'b2', shots: [{ code: { artefactId: 'f', lines: ['const y = 2;'] } }] }] } as never;
    const caps = workspaceCaptures({ bundle, code });
    const r = requiredCodeProof(['f'], caps);
    expect(r.problems).toEqual([]);
    expect(r.expect).toEqual([
      { captureId: 'b1-1', artefactId: 'f', source: 'src/f.ts', span: '2-2', text: 'return x;' },
      { captureId: 'b2-1', artefactId: 'f', source: 'src/f.ts', span: '4-4', text: 'const y = 2;' },
    ]);
    // required but no shot shows it
    expect(requiredCodeProof(['g'], caps).problems).toEqual(['required code proof g: no shot of the script shows it']);
    // a shot whose lines are not in the file: no valid capture, so it cannot silently drop out
    const bad = workspaceCaptures({ bundle: { beats: [{ id: 'b1', shots: [{ code: { artefactId: 'f', lines: ['nope();'] } }] }] } as never, code });
    expect(requiredCodeProof(['f'], bad)).toEqual({ expect: [], problems: [expect.stringMatching(/required code proof f \(captures\/b1-1.html\): no valid capture \(the shot lines are not in the code file/)] });
  });
});
