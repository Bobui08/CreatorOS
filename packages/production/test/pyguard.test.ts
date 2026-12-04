/**
 * WR-01.A4.R1 CR-A4-02 offline TTS guard.
 *  - unit: the pure verdict/gate functions (mutation targets);
 *  - fixture: a failing guard self-test blocks BEFORE the engine is started;
 *  - NATIVE (real LumReels .venv-tts Python + the real LumReels voice code, read-only): with Kokoro forced to fail/unavailable,
 *    LumReels' own fallback to edge-tts is refused at import, a TEST-NET connect and a DNS lookup are denied by the audit hook
 *    before any packet, the denials are recorded, and the WR render result is a blocked/retryable failure, never a master.
 * The native cases are skipped (with the reason in their title) only when the venv / LumReels checkout is absent.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createLumReelsEngine, engineEnv, offlineGuardVerdict, PYGUARD_FILE, pyGuardEnv, readGuardLogs } from '../src/engine-lumreels.ts';
import { offlineGuardProblem } from '../src/qa.ts';

const LR = process.env.WR_LUMREELS_ROOT ?? 'E:\\Downloads\\lumreels';
const PY = process.env.WR_TEST_TTS_PYTHON ?? path.join(LR, '.venv-tts', process.platform === 'win32' ? 'Scripts' : 'bin', process.platform === 'win32' ? 'python.exe' : 'python');
const HAVE = fs.existsSync(PY) && fs.existsSync(path.join(LR, 'engine', 'audio', 'voice.mjs'));
const SKIP = HAVE ? '' : ' (SKIPPED: LumReels .venv-tts Python or checkout absent on this host)';
const base = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wr-r1-pyguard-'));
const G = 'f'.repeat(64);

describe('R1 CR-A4-02 offline guard verdict and gate (pure)', () => {
  it('fail closed: self-test, denials and unloaded guard block; no audio is not applicable', () => {
    const v = (o: Partial<Parameters<typeof offlineGuardVerdict>[0]>) => offlineGuardVerdict({ hasAudioSpec: true, hasVoice: true, selfTest: 'PASS', loadedProcs: 2, denials: [], guardSha256: G, ...o });
    expect(v({}).status).toBe('ENFORCED');
    expect(v({ hasAudioSpec: false, selfTest: 'NOT_RUN' }).status).toBe('NOT_APPLICABLE');
    expect(v({ selfTest: 'FAIL' })).toMatchObject({ status: 'BLOCKED', reason: 'GUARD_SELFTEST_FAILED' });
    expect(v({ selfTest: 'NOT_RUN' })).toMatchObject({ status: 'BLOCKED', reason: 'GUARD_SELFTEST_FAILED' });
    expect(v({ denials: [{ event: 'socket.connect', target: "('192.0.2.1', 443)" }] }).reason).toMatch(/^NETWORK_TTS_ATTEMPT_DENIED/);
    expect(v({ loadedProcs: 0 })).toMatchObject({ status: 'BLOCKED', reason: 'GUARD_NOT_LOADED' });
    expect(v({ loadedProcs: 0, hasVoice: false }).status).toBe('ENFORCED'); // music/sfx-only audio may run no Python at all
  });
  it('the RENDER gate: denial => RETRYABLE, otherwise BLOCKED; voiced native renders need ENFORCED; FIXTURE exempt', () => {
    const g = (status: 'ENFORCED' | 'BLOCKED' | 'NOT_APPLICABLE', denials = 0) => ({ status, guardSha256: G, selfTest: 'PASS' as const, loadedProcs: 1, denials: Array.from({ length: denials }, () => ({ event: 'import', target: 'edge_tts' })), reason: status === 'BLOCKED' ? 'x' : null });
    expect(offlineGuardProblem(true, 3, g('ENFORCED'))).toBeNull();
    expect(offlineGuardProblem(true, 3, g('BLOCKED', 1))?.to).toBe('RETRYABLE');
    expect(offlineGuardProblem(true, 3, g('BLOCKED'))?.to).toBe('BLOCKED');
    expect(offlineGuardProblem(true, 0, g('BLOCKED'))?.to).toBe('BLOCKED');
    expect(offlineGuardProblem(true, 3, undefined)?.to).toBe('BLOCKED');
    expect(offlineGuardProblem(true, 3, g('NOT_APPLICABLE'))?.to).toBe('BLOCKED');
    expect(offlineGuardProblem(true, 0, undefined)).toBeNull();
    expect(offlineGuardProblem(false, 3, g('BLOCKED', 1))).toBeNull();
  });
});

describe('R1 CR-A4-02 guard self-test is checked BEFORE the engine runs (fixture)', () => {
  it('a Python that does not enforce the guard => BLOCKED, render.mjs never started', async () => {
    const b = base();
    const root = path.join(b, 'lr');
    fs.mkdirSync(path.join(root, 'engine'), { recursive: true });
    fs.writeFileSync(path.join(root, 'engine', 'render.mjs'), "import fs from 'node:fs'; fs.writeFileSync(process.argv[4] + '.ran', '1');");
    const work = path.join(b, 'work');
    fs.mkdirSync(path.join(work, 'a', 'scene'), { recursive: true });
    fs.writeFileSync(path.join(work, 'a', 'scene', 'audio.json'), JSON.stringify({ voice: { speaker: 'am_michael', lines: [{ t: 0, text: 'x' }] } }));
    const out = path.join(work, 'a', 'out', 'master.mp4');
    // node is not a Python: `node -c <probe>` cannot pass the self-test (stands in for a Python started without the guard)
    const rr = await createLumReelsEngine({ root, workDir: work, python: process.execPath }).render(path.join(work, 'a', 'scene'), out, { quality: 'draft', timeoutMs: 60_000 });
    expect(rr.ok).toBe(false);
    expect(rr.outFile).toBeNull();
    expect(rr.offlineGuard).toMatchObject({ status: 'BLOCKED', selfTest: 'FAIL', reason: 'GUARD_SELFTEST_FAILED' });
    expect(fs.existsSync(out + '.ran')).toBe(false);
    expect(offlineGuardProblem(true, 1, rr.offlineGuard)?.to).toBe('BLOCKED');
    fs.rmSync(b, { recursive: true, force: true });
  });
});

describe('R1 CR-A4-02 NATIVE guard with the real .venv-tts Python', () => {
  it.skipIf(!HAVE)(`guard denies edge_tts import, a TEST-NET connect and DNS before any packet; loopback allowed; real edge_tts with the import block removed is still denied by the audit hook${SKIP}`, () => {
    const b = base();
    const probe = [
      'import importlib.util, socket, sys, json, asyncio, os',
      'r = {}',
      'try:\n    importlib.util.find_spec("edge_tts"); r["import"] = "allowed"\nexcept ModuleNotFoundError:\n    r["import"] = "blocked"',
      's = socket.socket(); s.settimeout(0.5)',
      'try:\n    s.connect(("192.0.2.1", 443)); r["connect"] = "connected"\nexcept PermissionError:\n    r["connect"] = "denied"\nexcept OSError as e:\n    r["connect"] = "oserror"\nfinally:\n    s.close()',
      'try:\n    socket.getaddrinfo("speech.platform.bing.com", 443); r["dns"] = "resolved"\nexcept PermissionError:\n    r["dns"] = "denied"',
      'srv = socket.socket(); srv.bind(("127.0.0.1", 0)); srv.listen(1)',
      'c = socket.socket(); c.settimeout(2)',
      'try:\n    c.connect(srv.getsockname()); r["loopback"] = "allowed"\nexcept PermissionError:\n    r["loopback"] = "denied"\nfinally:\n    c.close(); srv.close()',
      // defense in depth, only after the hook was shown to deny DNS in this very process (never risk real traffic)
      'if r["dns"] == "denied":',
      '    sys.meta_path[:] = [f for f in sys.meta_path if type(f).__name__ != "_BlockNetworkTts"]',
      '    try:',
      '        import edge_tts',
      '        async def go():',
      '            await edge_tts.Communicate("hello", "en-US-AriaNeural").save(os.path.join(os.environ["WR_PYGUARD_LOG_DIR"], "x.mp3"))',
      '        asyncio.run(go()); r["edge_real"] = "SYNTHESIZED"',
      '    except Exception as e:',
      '        r["edge_real"] = "denied" if "WR offline guard" in repr(e) or "WR offline guard" in repr(e.__cause__) or "WR offline guard" in repr(e.__context__) else "error:" + type(e).__name__ + ":" + str(e)[:160]',
      'print("@@" + json.dumps(r) + "@@")',
    ].join('\n');
    const p = spawnSync(PY, ['-c', probe], { env: pyGuardEnv(engineEnv(PY), b), encoding: 'utf8', timeout: 120_000, windowsHide: true });
    const m = (p.stdout ?? '').match(/@@(.*)@@/);
    expect(m, `probe output: ${(p.stdout ?? '').slice(-400)} ${(p.stderr ?? '').slice(-600)}`).toBeTruthy();
    const r = JSON.parse(m![1]!) as Record<string, string>;
    expect(r).toMatchObject({ import: 'blocked', connect: 'denied', dns: 'denied', loopback: 'allowed', edge_real: 'denied' });
    const logs = readGuardLogs(b);
    expect(logs.loaded.length).toBe(1);
    expect(logs.denials).toEqual(expect.arrayContaining([
      { event: 'import', target: 'edge_tts' },
      { event: 'socket.connect', target: "('192.0.2.1', 443)" },
      { event: 'socket.getaddrinfo', target: 'speech.platform.bing.com' },
    ]));
    const mp3 = path.join(b, 'x.mp3'); // edge_tts opens its output before connecting: it must stay empty (no audio received)
    expect(fs.existsSync(mp3) ? fs.statSync(mp3).size : 0).toBe(0);
    fs.rmSync(b, { recursive: true, force: true });
  }, 150_000);

  for (const mode of ['kokoro-unavailable', 'kokoro-runtime-failure'] as const) {
    it.skipIf(!HAVE)(`WR render through the real LumReels voice code with ${mode}: edge-tts fallback refused, denial recorded, render = blocked/retryable, no master${SKIP}`, async () => {
      const b = base();
      const root = path.join(b, 'lr');
      fs.mkdirSync(path.join(root, 'engine'), { recursive: true });
      // Stand-in render.mjs: imports the REAL LumReels prefs/voice modules (read-only) and voices one line the way mix.mjs does.
      fs.writeFileSync(path.join(root, 'engine', 'render.mjs'), [
        "import path from 'node:path';",
        "import { pathToFileURL } from 'node:url';",
        "process.env.WR_PYGUARD_EXTRA_BLOCK = 'kokoro'; // TEST ONLY: the guard may only ADD blocked modules; forces Kokoro to be unavailable/fail",
        `const LR = ${JSON.stringify(LR)};`,
        "const { voiceEngine } = await import(pathToFileURL(path.join(LR, 'engine', 'audio', 'prefs.mjs')).href);",
        "const { synthVoice } = await import(pathToFileURL(path.join(LR, 'engine', 'audio', 'voice.mjs')).href);",
        "const out = process.argv[4];",
        mode === 'kokoro-unavailable' ? "const ve = voiceEngine('am_michael');" : "const ve = { engine: 'kokoro', speaker: 'am_michael' };",
        "console.log('voice choice: ' + ve.engine + ' ' + ve.speaker);",
        "try {",
        "  await synthVoice([{ t: 0, text: 'Hello from the offline guard test.' }], path.join(path.dirname(out), 'voice'), { engine: ve.engine, voice: ve.speaker, log: (m) => console.log(m) });",
        "  console.log('UNEXPECTED: voice synthesized');",
        "} catch (e) { console.log('LỖI: ' + String(e.message).slice(0, 300)); process.exit(1); }",
      ].join('\n'));
      const work = path.join(b, 'work');
      fs.mkdirSync(path.join(work, 'a', 'scene'), { recursive: true });
      fs.writeFileSync(path.join(work, 'a', 'scene', 'audio.json'), JSON.stringify({ voice: { speaker: 'am_michael', lines: [{ t: 0, text: 'Hello' }] } }));
      const out = path.join(work, 'a', 'out', 'master.mp4');
      const rr = await createLumReelsEngine({ root, workDir: work, python: PY }).render(path.join(work, 'a', 'scene'), out, { quality: 'draft', timeoutMs: 240_000 });
      expect(rr.ok).toBe(false);
      expect(rr.outFile).toBeNull();
      expect(rr.offlineGuard, rr.logTail).toMatchObject({ status: 'BLOCKED', selfTest: 'PASS' });
      expect(rr.offlineGuard!.loadedProcs).toBeGreaterThanOrEqual(1);
      expect(rr.offlineGuard!.denials).toEqual(expect.arrayContaining([{ event: 'import', target: 'edge_tts' }]));
      expect(rr.offlineGuard!.denials.some((d) => d.event.startsWith('socket.'))).toBe(false); // refused before any socket use
      expect(rr.logTail).toMatch(mode === 'kokoro-unavailable' ? /voice choice: edge/ : /Kokoro lỗi.*chuyển edge-tts/s);
      expect(rr.voiceEngine).toBe('other');
      expect(offlineGuardProblem(true, 1, rr.offlineGuard)).toMatchObject({ to: 'RETRYABLE' });
      expect(fs.existsSync(path.join(work, 'a', 'out', 'voice'))).toBe(true);
      expect(fs.readdirSync(path.join(work, 'a', 'out', 'voice')).filter((f) => /\.(mp3|wav)$/.test(f))).toEqual([]);
      expect(fs.readFileSync(PYGUARD_FILE, 'utf8')).toContain('sys.addaudithook(_hook)');
      fs.rmSync(b, { recursive: true, force: true });
    }, 300_000);
  }
});
