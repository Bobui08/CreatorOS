import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { voiceProvenanceProblem } from '../src/qa.ts';
import { pidAlive } from '../src/proc.ts';
import { audioSpecProblems, createLumReelsEngine, hfLintIntegrityProblems, sceneFileProblems } from '../src/engine-lumreels.ts';
import { classifyHfFindings, renderLogOk, voiceFromLog, parseFilterLog, assertInside, engineEnv, redact, WAIVED_ENGINE_FINDING } from '../src/engine-lumreels.ts';

const HF = (code: string, severity = 'error') => ({ findings: [{ code, severity, message: 'm' }] });
const ENGINE_RT = 'window.__timelines = window.__timelines || {};';

describe('A4 LumReels adapter: HyperFrames lint is fail-closed with one documented waiver', () => {
  it('waives the engine-level finding only when the scene does not touch __timelines and the engine runtime does', () => {
    const ok = classifyHfFindings(HF(WAIVED_ENGINE_FINDING.code), '<div id="root"></div>', ENGINE_RT);
    expect(ok[0].waived?.ref).toBe(WAIVED_ENGINE_FINDING.ref);
    // the same code caused by authored scene code is NOT waived
    expect(classifyHfFindings(HF(WAIVED_ENGINE_FINDING.code), 'window.__timelines["main"] = tl;', ENGINE_RT)[0].waived).toBeUndefined();
    // engine runtime no longer the cause -> not waived
    expect(classifyHfFindings(HF(WAIVED_ENGINE_FINDING.code), '<div></div>', 'no timelines here')[0].waived).toBeUndefined();
  });
  it('any other error stays a blocking error; warnings are kept; info is dropped', () => {
    const f = classifyHfFindings({ findings: [{ code: 'missing_root', severity: 'error', message: 'x' }, { code: 'big', severity: 'warning', message: 'y' }, { code: 'i', severity: 'info', message: 'z' }] }, '', ENGINE_RT);
    expect(f.map((x) => [x.code, x.severity, !!x.waived])).toEqual([['hf:missing_root', 'error', false], ['hf:big', 'warning', false]]);
  });
});

describe('A4 LumReels adapter: voice provenance (edge-tts fallback is a failure)', () => {
  it('kokoro only when this run synthesized with Kokoro and no edge-tts line exists', () => {
    expect(voiceFromLog('giọng: Kokoro "am_michael" đọc 11 câu', true)).toBe('kokoro');
    expect(voiceFromLog('giọng: Kokoro "am_michael" đọc 11 câu\nCẢNH BÁO: Kokoro lỗi, chuyển edge-tts.', true)).toBe('other');
    expect(voiceFromLog('giọng: edge-tts en-US-AndrewNeural: "hi"', true)).toBe('other');
    expect(voiceFromLog('render 100%', true)).toBe('other'); // cached voice: provenance unknown -> fail-closed
    expect(voiceFromLog('anything', false)).toBe('none');
  });
});

describe('A4 LumReels adapter: exit 0 is not enough', () => {
  it('silent-video fallback, error lines and a missing mix summary all fail the render', () => {
    const good = 'render 100%\nâm thanh: -14.3 LUFS, đỉnh -0.3 dBTP, 36.00s, 11 lời\nout: x';
    expect(renderLogOk(good, true)).toBe(true);
    expect(renderLogOk('CẢNH BÁO: trộn âm thanh lỗi, giữ video không tiếng: boom', true)).toBe(false);
    expect(renderLogOk('LỖI: Thiếu VideoScene.define', false)).toBe(false);
    expect(renderLogOk('render 100%\nout: x', true)).toBe(false); // audio.json present but no mix summary
    expect(renderLogOk('render 100%\nout: x', false)).toBe(true); // silent scene by design
  });
});

describe('A4 LumReels adapter: ffmpeg filter log parsing', () => {
  it('parses loudness summary, black/freeze/silence segments', () => {
    const log = [
      '[blackdetect @ 0] black_start:0 black_end:0.6 black_duration:0.6',
      '[freezedetect @ 1] lavfi.freezedetect.freeze_start: 10.5',
      '[freezedetect @ 1] lavfi.freezedetect.freeze_end: 13',
      '[silencedetect @ 2] silence_start: -0.01',
      '[silencedetect @ 2] silence_end: 0.3 | silence_duration: 0.31',
      '[Parsed_ebur128_1 @ 3] Summary:', '', '  Integrated loudness:', '    I:         -14.2 LUFS', '    Threshold: -24.4 LUFS', '',
      '  True peak:', '    Peak:       -1.3 dBFS',
    ].join('\n');
    expect(parseFilterLog(log)).toEqual({
      integratedLufs: -14.2, truePeakDbtp: -1.3,
      blackSegments: [{ start: 0, end: 0.6 }], freezeSegments: [{ start: 10.5, end: 13 }], silenceSegments: [{ start: 0, end: 0.3 }],
    });
  });
  it('missing summary -> null loudness (never a fake pass)', () => {
    expect(parseFilterLog('nothing').integratedLufs).toBeNull();
  });
});

describe('A4 LumReels adapter: containment, env allowlist, redaction', () => {
  it('rejects paths outside workDir (incl. ../ traversal) and accepts new files inside', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-a4-eng-'));
    const work = path.join(base, 'work');
    fs.mkdirSync(work);
    expect(() => assertInside(work, path.join(work, '..', 'escape.mp4'))).toThrow(/outside workDir/);
    expect(() => assertInside(work, base)).toThrow(/outside workDir/);
    expect(() => assertInside(work, work)).toThrow(/outside workDir/);
    expect(assertInside(work, path.join(work, 'out.mp4'))).toContain('out.mp4');
    fs.rmSync(base, { recursive: true, force: true });
  });
  it('env carries no secrets and forces offline model hub', () => {
    process.env.ANTHROPIC_API_KEY = 'sk-test-should-not-pass';
    process.env.GITHUB_TOKEN = 'ghp_x';
    const env = engineEnv('C:/venv/python.exe');
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GITHUB_TOKEN;
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.HF_HUB_OFFLINE).toBe('1');
    expect(env.LUMREELS_PYTHON).toBe('C:/venv/python.exe');
  });
  it('redacts local paths in both slash styles', () => {
    expect(redact('at E:\\Media\\x and E:/Media/y', ['E:\\Media'])).toBe('at <dir>\\x and <dir>/y');
  });
});

describe('A4 pipeline voice provenance gate (RENDER stage)', () => {
  it('native + voice lines requires kokoro; fixture engines and silent scripts are exempt', () => {
    expect(voiceProvenanceProblem(true, 11, 'kokoro')).toBeNull();
    expect(String(voiceProvenanceProblem(true, 11, 'other'))).toMatch(/^VOICE_PROVENANCE/);
    expect(String(voiceProvenanceProblem(true, 11, 'none'))).toMatch(/^VOICE_PROVENANCE/);
    expect(voiceProvenanceProblem(true, 0, 'none')).toBeNull();
    expect(voiceProvenanceProblem(false, 11, 'none')).toBeNull();
  });
});

describe('A4 review fixes (C1, I1, I2, I4)', () => {
  it('C1 a HyperFrames lint crash or inconsistent report is never a pass', () => {
    const okReport = { ok: false, errorCount: 1, warningCount: 0, filesScanned: 1, findings: [{ code: WAIVED_ENGINE_FINDING.code, severity: 'error', message: 'm' }] };
    expect(hfLintIntegrityProblems(okReport, 0)).toEqual([]);
    const crash = { ok: false, error: { code: 'runtime_error', message: 'boom' }, findings: [], errorCount: 0, filesScanned: 0 };
    expect(hfLintIntegrityProblems(crash, 1).length).toBeGreaterThanOrEqual(3);
    expect(hfLintIntegrityProblems({ findings: [], errorCount: 0, filesScanned: 1 }, 1)).toEqual(['lint exited 1 without error findings']);
    expect(hfLintIntegrityProblems({ findings: [], errorCount: 2, filesScanned: 1 }, 0)).toEqual(['errorCount 2 != 0 error findings']);
    expect(hfLintIntegrityProblems({ errorCount: 0, filesScanned: 1 }, 0)).toContain('findings missing');
  });
  it('I2 an authored scene may only hold index.html, audio.json, assets/<media> and engine-synced lib files', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-a4-scene-'));
    const eng = path.join(base, 'lr');
    fs.mkdirSync(path.join(eng, 'engine', 'runtime'), { recursive: true });
    fs.writeFileSync(path.join(eng, 'engine', 'runtime', 'scene.js'), '');
    const sc = path.join(base, 'scene');
    fs.mkdirSync(path.join(sc, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(sc, 'lib', 'runtime'), { recursive: true });
    for (const f of ['index.html', 'audio.json', 'assets/logo.png', 'lib/runtime/scene.js']) fs.writeFileSync(path.join(sc, f), '');
    expect(sceneFileProblems(sc, eng)).toEqual([]);
    // A7 quality-first: an authored page's own files sit next to index.html (lowercase .js/.css/.json/.svg, capped)
    for (const f of ['app.js', 'style.css', 'shots.json', 'mark.svg']) fs.writeFileSync(path.join(sc, f), '');
    expect(sceneFileProblems(sc, eng)).toEqual([]);
    for (const f of ['Big.js', 'x.mjs', 'assets/x.js', 'assets/x.svg', 'lib/runtime/extra.js', 'other.html']) fs.writeFileSync(path.join(sc, f), '');
    fs.mkdirSync(path.join(sc, '.hyperframes'));
    expect(sceneFileProblems(sc, eng).sort()).toEqual([
      'directory not allowed: .hyperframes', 'file not allowed in an authored scene: Big.js', 'file not allowed in an authored scene: assets/x.js',
      'file not allowed in an authored scene: assets/x.svg', 'file not allowed in an authored scene: lib/runtime/extra.js', 'file not allowed in an authored scene: other.html', 'file not allowed in an authored scene: x.mjs',
    ]);
    fs.rmSync(base, { recursive: true, force: true });
  });
  it('I1 only a local Kokoro voice may be requested; any non-local voice from a native render is refused even with 0 script lines', () => {
    expect(audioSpecProblems({ voice: { speaker: 'am_michael', engine: 'kokoro', lines: [{ t: 0, text: 'x' }] } })).toEqual([]);
    expect(audioSpecProblems({ voice: { speaker: 'edge:en-US-AndrewNeural', lines: [{ t: 0, text: 'x' }] } })).toHaveLength(1);
    expect(audioSpecProblems({ voice: { speaker: 'af_heart', engine: 'edge', lines: [{ t: 0, text: 'x' }] } })).toHaveLength(1);
    expect(audioSpecProblems({ voice: { speaker: 'Hải Đăng', lines: [{ t: 0, text: 'x' }] } })).toHaveLength(1);
    expect(audioSpecProblems({ music: { style: 'chill' } })).toEqual([]);
    expect(String(voiceProvenanceProblem(true, 0, 'other'))).toMatch(/^VOICE_PROVENANCE/);
  });
  it('I4 the native adapter kills its own render process tree (child + grandchild) on abort', async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-a4-abort-'));
    const root = path.join(base, 'lr');
    fs.mkdirSync(path.join(root, 'engine'), { recursive: true });
    fs.writeFileSync(path.join(root, 'engine', 'render.mjs'), [
      "import { spawn } from 'node:child_process'; import fs from 'node:fs';",
      "const g = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore' });",
      "fs.writeFileSync(process.argv[4] + '.pids', process.pid + ' ' + g.pid);",
      'setTimeout(() => {}, 120000);',
    ].join('\n'));
    const work = path.join(base, 'work');
    fs.mkdirSync(path.join(work, 'a', 'scene'), { recursive: true });
    const out = path.join(work, 'a', 'out.mp4');
    const e = createLumReelsEngine({ root, workDir: work });
    const ac = new AbortController();
    const p = e.render(path.join(work, 'a', 'scene'), out, { quality: 'draft', timeoutMs: 60_000, signal: ac.signal });
    for (let i = 0; i < 200 && !fs.existsSync(out + '.pids'); i++) await new Promise((r) => setTimeout(r, 50));
    const [child, grand] = fs.readFileSync(out + '.pids', 'utf8').split(' ').map(Number);
    expect([pidAlive(child!), pidAlive(grand!)]).toEqual([true, true]);
    ac.abort();
    const rr = await p;
    expect(rr).toMatchObject({ ok: false, cancelled: true, outFile: null });
    for (let i = 0; i < 60 && (pidAlive(child!) || pidAlive(grand!)); i++) await new Promise((r) => setTimeout(r, 50));
    expect([pidAlive(child!), pidAlive(grand!)]).toEqual([false, false]);
    fs.rmSync(base, { recursive: true, force: true });
  });
});
