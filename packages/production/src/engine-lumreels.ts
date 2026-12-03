/**
 * WR-01.A4 native LumReels engine adapter (implements the frozen `EngineAdapter` in ./engine.ts).
 *
 * - LumReels is READ-ONLY: nothing under `root` is written. The adapter only runs its documented CLI
 *   (`node engine/render.mjs <sceneDir> -o <out> --quality q`) and its lint (`engine/lib.mjs#lintScene`, HyperFrames lint).
 * - No shell: execFile/spawn with argv arrays; minimal env allowlist (no API keys, no tokens); HF_HUB_OFFLINE=1.
 * - Path containment: scene dir and output must be inside `workDir` (realpath, no symlink/junction escape).
 * - Timeout / AbortSignal kill the whole owned process tree (Windows: taskkill /T /F).
 * - Strict validation is fail-closed: HyperFrames lint's exit code alone is not trusted (it exits 1 on errors and also on a crash), so the adapter parses its JSON and fails on
 *   any error except the ONE documented engine-level finding `gsap_timeline_registered_before_async_build`, and only when
 *   the authored scene itself does not touch `__timelines` while the engine runtime does (proving the engine origin).
 * - Voice provenance: `voiceEngine` is 'kokoro' only if THIS run's log shows Kokoro synthesis and no edge-tts line.
 *   A cached voice (no synthesis line) reports 'other' (fail-closed), so callers render from a fresh attempt dir.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import type { EngineAdapter, EngineDoctor, EngineFinding, EnginePin, MediaProbe, RenderReceipt } from './engine.ts';

export interface LumReelsEngineOptions {
  /** LumReels checkout (read-only) */
  root: string;
  /** every scene dir / output must be inside this dir */
  workDir: string;
  /** LUMREELS_PYTHON (isolated venv with kokoro); never the global Python */
  python?: string;
  /** expected engine HEAD; doctor fails if different */
  expectHead?: string;
  ffmpeg?: string;
  ffprobe?: string;
}

export const WAIVED_ENGINE_FINDING = {
  code: 'gsap_timeline_registered_before_async_build',
  reason: 'Emitted for LumReels engine/runtime/scene.js (window.__timelines registered before font-ready build); not authored scene code. A0 disposition, LumReels read-only.',
  ref: 'docs/wr-01/a4/LUMREELS_CAPABILITY_AND_LICENSE.md#hyperframes-lint',
} as const;

const ENV_ALLOW = ['PATH', 'Path', 'SYSTEMROOT', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA', 'COMSPEC', 'PATHEXT', 'NUMBER_OF_PROCESSORS', 'PROCESSOR_ARCHITECTURE', 'OS', 'HOMEDRIVE', 'HOMEPATH', 'LANG'];

export function engineEnv(python?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const k of ENV_ALLOW) if (process.env[k] !== undefined) env[k] = process.env[k];
  env.HF_HUB_OFFLINE = '1';
  env.TRANSFORMERS_OFFLINE = '1';
  env.LUMREELS_SKIP_UPDATE = '1';
  env.HYPERFRAMES_NO_TELEMETRY = '1';
  env.DO_NOT_TRACK = '1';
  if (python) env.LUMREELS_PYTHON = python;
  return env;
}

function real(p: string): string {
  return fs.realpathSync.native(p);
}
/** throws unless `p` (existing, or its parent for a new file) resolves inside `dir` */
export function assertInside(dir: string, p: string): string {
  const base = real(dir);
  const abs = path.resolve(p);
  const probe = fs.existsSync(abs) ? real(abs) : path.join(real(path.dirname(abs)), path.basename(abs));
  const rel = path.relative(base, probe);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`path outside workDir: ${path.basename(abs)}`);
  return probe;
}

function killTree(pid: number | undefined) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    else process.kill(-pid, 'SIGKILL');
  } catch {
    /* already gone */
  }
}

interface RunResult { code: number | null; out: string; timedOut: boolean; cancelled: boolean; wallMs: number }
function run(cmd: string, args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number; signal?: AbortSignal; maxBuf?: number }): Promise<RunResult> {
  const t0 = Date.now();
  return new Promise((resolve) => {
    if (o.signal?.aborted) return resolve({ code: null, out: 'aborted before start', timedOut: false, cancelled: true, wallMs: 0 });
    const p = spawn(cmd, args, { cwd: o.cwd, env: o.env, windowsHide: true, shell: false, detached: process.platform !== 'win32' });
    let out = '';
    const max = o.maxBuf ?? 4_000_000;
    const feed = (d: Buffer) => {
      out += d.toString('utf8');
      if (out.length > max) out = out.slice(-max);
    };
    p.stdout.on('data', feed);
    p.stderr.on('data', feed);
    let timedOut = false;
    let cancelled = false;
    const timer = setTimeout(() => { timedOut = true; killTree(p.pid); }, o.timeoutMs);
    const onAbort = () => { cancelled = true; killTree(p.pid); };
    o.signal?.addEventListener('abort', onAbort, { once: true });
    const done = (code: number | null, extra = '') => {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      resolve({ code, out: out + extra, timedOut, cancelled, wallMs: Date.now() - t0 });
    };
    p.on('error', (e) => done(-1, String(e)));
    p.on('close', (code) => done(code));
  });
}

function sha256File(f: string): string {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(f, 'r');
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    let n: number;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

export function redact(s: string, secrets: string[]): string {
  let o = s;
  for (const x of secrets.filter(Boolean).sort((a, b) => b.length - a.length)) {
    for (const v of [x, x.split('\\').join('/'), x.split('/').join('\\')]) o = o.split(v).join('<dir>');
  }
  return o;
}

/** classify voice provenance from one render log (fail-closed) */
export function voiceFromLog(log: string, hasVoice: boolean): RenderReceipt['voiceEngine'] {
  if (!hasVoice) return 'none';
  if (/edge-tts|edge_tts/i.test(log)) return 'other';
  return /giọng: Kokoro /.test(log) ? 'kokoro' : 'other';
}

/**
 * LumReels exits 0 in two degraded cases that WR must treat as failure: a logged `LỖI:` (error) line, and an audio-mix
 * failure where it keeps a SILENT video ("trộn âm thanh lỗi, giữ video không tiếng"). With an audio.json, the mix summary
 * line ("âm thanh: … LUFS") must be present.
 */
export function renderLogOk(log: string, hasAudioSpec: boolean): boolean {
  if (/LỖI:/.test(log)) return false;
  if (/trộn âm thanh lỗi/.test(log)) return false;
  if (hasAudioSpec && !/âm thanh: -?[\d.]+ LUFS/.test(log)) return false;
  return true;
}

/** parse ffmpeg filter logs into a MediaProbe (pure; unit-testable) */
export function parseFilterLog(log: string): Pick<MediaProbe, 'integratedLufs' | 'truePeakDbtp' | 'blackSegments' | 'freezeSegments' | 'silenceSegments'> {
  const num = (m: RegExpMatchArray | null) => (m ? Number(m[1]) : null);
  const summary = log.slice(log.lastIndexOf('Summary:'));
  const integratedLufs = num(summary.match(/I:\s+(-?[\d.]+) LUFS/));
  const truePeakDbtp = num(summary.match(/True peak:\s*[\r\n]+\s*Peak:\s+(-?[\d.]+|-inf) dBFS/));
  const blackSegments = [...log.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => ({ start: Number(m[1]), end: Number(m[2]) }));
  const fs0 = [...log.matchAll(/freeze_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const fe = [...log.matchAll(/freeze_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const freezeSegments = fs0.map((s, i) => ({ start: s, end: fe[i] ?? Number.NaN }));
  const ss = [...log.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Number(m[1]));
  const se = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const silenceSegments = ss.map((s, i) => ({ start: Math.max(0, s), end: se[i] ?? Number.NaN }));
  return { integratedLufs, truePeakDbtp, blackSegments, freezeSegments, silenceSegments };
}

/** HyperFrames lint JSON → findings with the single documented waiver (pure; unit-testable) */
export function classifyHfFindings(hf: { findings?: Array<{ code: string; severity: string; message: string }> }, authoredHtml: string, engineRuntime: string): EngineFinding[] {
  const sceneTouchesTimelines = /__timelines/.test(authoredHtml);
  const engineTouchesTimelines = /__timelines/.test(engineRuntime);
  return (hf.findings ?? [])
    .filter((f) => f.severity === 'error' || f.severity === 'warning')
    .map((f) => {
      const finding: EngineFinding = { severity: f.severity === 'error' ? 'error' : 'warning', code: `hf:${f.code}`, message: f.message.slice(0, 400) };
      if (f.severity === 'error' && f.code === WAIVED_ENGINE_FINDING.code && !sceneTouchesTimelines && engineTouchesTimelines) {
        finding.waived = { reason: WAIVED_ENGINE_FINDING.reason, ref: WAIVED_ENGINE_FINDING.ref };
      }
      return finding;
    });
}

/**
 * Review C1: a HyperFrames lint crash prints `{ok:false, error:{…}, findings:[], errorCount:0, filesScanned:0}` and exits 1.
 * Zero findings is only trusted when the report is structurally complete and consistent with the exit code.
 */
export function hfLintIntegrityProblems(hf: Record<string, unknown>, exitCode: number | null): string[] {
  const out: string[] = [];
  const findings = hf.findings;
  if (hf.error) out.push('lint reported a runtime error');
  if (!Array.isArray(findings)) out.push('findings missing');
  if (typeof hf.filesScanned !== 'number' || hf.filesScanned < 1) out.push('no file scanned');
  const errs = Array.isArray(findings) ? findings.filter((f: { severity?: string }) => f?.severity === 'error').length : -1;
  if (hf.errorCount !== errs) out.push(`errorCount ${String(hf.errorCount)} != ${errs} error findings`);
  if (exitCode !== 0 && errs === 0) out.push(`lint exited ${String(exitCode)} without error findings`);
  return out;
}

const ASSET_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.webm', '.wav', '.mp3', '.m4a', '.woff2', '.ttf', '.otf']);
/**
 * Review I2: lint only sees index.html (LumReels) and the waiver keys on authored code, so an authored scene may contain
 * ONLY index.html, audio.json and media/font files under assets/. Anything under lib/ must be an engine-synced file (same
 * relative path exists in engine/{vendor,fonts,runtime}). No scripts, styles, extra HTML, configs, dot-dirs or links.
 */
export function sceneFileProblems(sceneDir: string, engineRoot: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(sceneDir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink()) { out.push(`link not allowed: ${r}`); continue; }
      if (e.isDirectory()) { if (r === 'assets' || r.startsWith('assets/') || r === 'lib' || r.startsWith('lib/')) walk(r); else out.push(`directory not allowed: ${r}`); continue; }
      if (r === 'index.html' || r === 'audio.json') continue;
      if (r.startsWith('assets/') && ASSET_EXT.has(path.extname(r).toLowerCase())) continue;
      const m = r.match(/^lib\/(vendor|fonts|runtime)\/(.+)$/);
      if (m && fs.existsSync(path.join(engineRoot, 'engine', m[1]!, ...m[2]!.split('/')))) continue;
      out.push(`file not allowed in an authored scene: ${r}`);
    }
  };
  walk('');
  return out;
}

/** Review I1: refuse BEFORE rendering any voice that LumReels would not synthesize with local Kokoro (no network TTS call). */
export function audioSpecProblems(spec: unknown): string[] {
  const v = (spec as { voice?: { speaker?: unknown; engine?: unknown; lines?: unknown[] } } | null)?.voice;
  if (!v || !Array.isArray(v.lines) || v.lines.length === 0) return [];
  const out: string[] = [];
  if (typeof v.speaker !== 'string' || !/^[ab][fm]_[a-z]+$/.test(v.speaker)) out.push(`voice.speaker must be a local Kokoro voice (e.g. am_michael), got ${JSON.stringify(v.speaker)}`);
  if (v.engine !== undefined && v.engine !== 'kokoro') out.push(`voice.engine must be kokoro or absent, got ${JSON.stringify(v.engine)}`);
  return out;
}

export function createLumReelsEngine(opts: LumReelsEngineOptions): EngineAdapter & { pin(): EnginePin } {
  const root = path.resolve(opts.root);
  const ffmpeg = opts.ffmpeg ?? 'ffmpeg';
  const ffprobe = opts.ffprobe ?? 'ffprobe';
  const env = engineEnv(opts.python);
  const node = process.execPath;
  const hfBin = path.join(root, 'node_modules', 'hyperframes', 'bin', 'hyperframes.mjs');
  const redactList = () => [opts.workDir, path.resolve(opts.workDir), root, process.env.USERPROFILE ?? '', process.env.TEMP ?? ''];

  function pin(): EnginePin {
    const g = spawnSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true });
    if (g.status !== 0) throw new Error(`git rev-parse failed in the engine root (exit ${String(g.status)})`);
    const head = g.stdout.trim();
    const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version as string;
    const hfv = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'hyperframes', 'package.json'), 'utf8')).version as string;
    return { name: 'lumreels', head, version, renderer: `hyperframes@${hfv}`, node: process.version };
  }

  /** copy engine lib (vendor/fonts/runtime) into the scene, as render.mjs does, so HF lint sees the real runtime */
  function syncLib(sceneDir: string) {
    for (const sub of ['vendor', 'fonts', 'runtime']) fs.cpSync(path.join(root, 'engine', sub), path.join(sceneDir, 'lib', sub), { recursive: true, force: true });
  }

  return {
    id: 'lumreels-native',
    pin,
    async doctor(): Promise<EngineDoctor> {
      const checks: EngineDoctor['checks'] = [];
      let p: EnginePin | null = null;
      try {
        p = pin();
        checks.push({ name: 'engine pin', ok: !opts.expectHead || p.head === opts.expectHead, detail: `${p.head.slice(0, 12)} v${p.version} ${p.renderer}` });
      } catch (e) {
        checks.push({ name: 'engine pin', ok: false, detail: String(e).slice(0, 200) });
      }
      checks.push({ name: 'render cli', ok: fs.existsSync(path.join(root, 'engine', 'render.mjs')), detail: 'engine/render.mjs' });
      checks.push({ name: 'hyperframes', ok: fs.existsSync(hfBin), detail: 'node_modules/hyperframes/bin/hyperframes.mjs' });
      for (const [name, bin] of [['ffmpeg', ffmpeg], ['ffprobe', ffprobe]] as const) {
        const r = await run(bin, ['-version'], { cwd: root, env, timeoutMs: 20_000 });
        checks.push({ name, ok: r.code === 0, detail: r.out.split(/\r?\n/)[0]?.slice(0, 80) ?? '' });
      }
      const py = opts.python;
      if (py) {
        const r = await run(py, ['-c', 'import kokoro, soundfile; print("kokoro ok")'], { cwd: root, env, timeoutMs: 120_000 });
        checks.push({ name: 'kokoro (isolated venv)', ok: r.code === 0 && r.out.includes('kokoro ok'), detail: r.code === 0 ? 'import ok' : 'import failed' });
      } else checks.push({ name: 'kokoro (isolated venv)', ok: false, detail: 'LUMREELS_PYTHON not configured' });
      return { ok: checks.every((c) => c.ok), pin: p, checks };
    },

    async validate(sceneDir: string) {
      const dir = assertInside(opts.workDir, sceneDir);
      const findings: EngineFinding[] = [];
      // 0) authored-file allowlist (before syncLib) and Kokoro-only voice spec
      for (const p of sceneFileProblems(dir, root)) findings.push({ severity: 'error', code: 'wr:scene-file', message: p });
      if (fs.existsSync(path.join(dir, 'audio.json'))) {
        let spec: unknown = null;
        try { spec = JSON.parse(fs.readFileSync(path.join(dir, 'audio.json'), 'utf8')); } catch { findings.push({ severity: 'error', code: 'wr:audio-json', message: 'audio.json is not valid JSON' }); }
        for (const p of audioSpecProblems(spec)) findings.push({ severity: 'error', code: 'wr:voice', message: p });
      }
      if (!fs.existsSync(path.join(dir, 'index.html'))) return { ok: false, findings: [...findings, { severity: 'error', code: 'wr:no-index', message: 'index.html missing' }] };
      const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
      // 1) LumReels lintScene (restricted rules on, 9:16 expected) in a child process; engine code is only imported, never written
      const script = `import(${JSON.stringify(new URL('file:///' + path.join(root, 'engine', 'lib.mjs').split(path.sep).join('/')).href)}).then(m=>{const r=m.lintScene(process.argv[1],{restricted:true,expect:{width:1080,height:1920}});process.stdout.write('@@'+JSON.stringify({errors:r.errors,warnings:r.warnings})+'@@')})`;
      const lr = await run(node, ['--input-type=module', '-e', script, dir], { cwd: root, env, timeoutMs: 60_000 });
      const m = lr.out.match(/@@(.*)@@/s);
      if (!m) findings.push({ severity: 'error', code: 'lr:lint-crashed', message: redact(lr.out.slice(-300), redactList()) });
      else {
        const r = JSON.parse(m[1]) as { errors: string[]; warnings: string[] };
        for (const e of r.errors) findings.push({ severity: 'error', code: 'lr:lint', message: e });
        for (const w of r.warnings) findings.push({ severity: 'warning', code: 'lr:lint', message: w });
      }
      // 2) HyperFrames lint --json (exit code not trusted alone -> parse the report and check its integrity)
      syncLib(dir);
      const hf = await run(node, [hfBin, 'lint', dir, '--json'], { cwd: root, env, timeoutMs: 120_000 });
      const j = hf.out.indexOf('{');
      let parsed: { findings?: Array<{ code: string; severity: string; message: string }> } | null = null;
      try { parsed = j < 0 ? null : JSON.parse(hf.out.slice(j)); } catch { parsed = null; }
      if (!parsed) findings.push({ severity: 'error', code: 'hf:lint-unparsable', message: redact(hf.out.slice(-300), redactList()) });
      else {
        for (const p of hfLintIntegrityProblems(parsed as Record<string, unknown>, hf.code)) findings.push({ severity: 'error', code: 'hf:lint-incomplete', message: p });
        findings.push(...classifyHfFindings(parsed, html, fs.readFileSync(path.join(root, 'engine', 'runtime', 'scene.js'), 'utf8')));
      }
      return { ok: !findings.some((f) => f.severity === 'error' && !f.waived), findings };
    },

    async render(sceneDir, outFile, o): Promise<RenderReceipt> {
      const dir = assertInside(opts.workDir, sceneDir);
      fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
      const out = assertInside(opts.workDir, outFile);
      const argv = [path.join(root, 'engine', 'render.mjs'), dir, '-o', out, '--quality', o.quality];
      let hasVoice = false;
      try { hasVoice = !!JSON.parse(fs.readFileSync(path.join(dir, 'audio.json'), 'utf8'))?.voice?.lines?.length; } catch { hasVoice = false; }
      // LumReels jail (review M6): scene + output must stay inside the attempt dir; also turns on LumReels' restricted lint,
      // CSP and offline Chromium for this render.
      const attemptDir = path.dirname(dir);
      const rel = path.relative(attemptDir, out);
      const jail = !rel.startsWith('..') && !path.isAbsolute(rel) ? attemptDir : real(opts.workDir);
      const r = await run(node, argv, { cwd: root, env: { ...env, LUMREELS_JAIL: jail }, timeoutMs: o.timeoutMs, signal: o.signal });
      const hasAudioSpec = fs.existsSync(path.join(dir, 'audio.json'));
      const ok = r.code === 0 && !r.timedOut && !r.cancelled && fs.existsSync(out) && renderLogOk(r.out, hasAudioSpec);
      const logTail = redact(r.out.split(/\r?\n/).filter((l) => l.trim()).slice(-40).join('\n'), redactList());
      return {
        ok,
        outFile: ok ? out : null,
        sha256: ok ? sha256File(out) : null,
        bytes: ok ? fs.statSync(out).size : null,
        wallMs: r.wallMs,
        exitCode: r.code,
        timedOut: r.timedOut,
        cancelled: r.cancelled,
        command: ['node', 'engine/render.mjs', '<scene>', '-o', '<out>', '--quality', o.quality],
        logTail,
        voiceEngine: voiceFromLog(r.out, hasVoice),
      };
    },

    async inspect(mp4: string): Promise<MediaProbe> {
      const f = assertInside(opts.workDir, mp4);
      const pr = await run(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,nb_frames,pix_fmt,sample_rate,channels:format=format_name,duration', '-of', 'json', f], { cwd: path.dirname(f), env, timeoutMs: 60_000 });
      const info = JSON.parse(pr.out) as { streams: Array<Record<string, string | number>>; format: { format_name: string; duration: string } };
      const vs = info.streams.find((s) => s.codec_type === 'video');
      const as = info.streams.find((s) => s.codec_type === 'audio');
      const fps = vs ? (([a, b]) => Number(a) / Number(b || 1))(String(vs.r_frame_rate).split('/')) : 0;
      // decode every frame; any stderr line at -v error counts as a decode error
      const dec = await run(ffmpeg, ['-v', 'error', '-i', f, '-f', 'null', '-'], { cwd: path.dirname(f), env, timeoutMs: 600_000 });
      const decodeErrors = dec.code === 0 ? dec.out.split(/\r?\n/).filter((l) => l.trim()).length : Math.max(1, dec.out.split(/\r?\n/).filter((l) => l.trim()).length);
      const filt = await run(ffmpeg, ['-hide_banner', '-nostats', '-i', f, '-vf', 'blackdetect=d=0.5:pix_th=0.05,freezedetect=n=-60dB:d=2', '-af', 'silencedetect=n=-50dB:d=1.5,ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { cwd: path.dirname(f), env, timeoutMs: 600_000, maxBuf: 50_000_000 });
      return {
        container: info.format.format_name,
        durationSec: Number(info.format.duration),
        video: vs ? { codec: String(vs.codec_name), width: Number(vs.width), height: Number(vs.height), fps, frames: vs.nb_frames ? Number(vs.nb_frames) : null, pixFmt: String(vs.pix_fmt) } : null,
        audio: as ? { codec: String(as.codec_name), sampleRate: Number(as.sample_rate), channels: Number(as.channels) } : null,
        decodeErrors,
        ...parseFilterLog(filt.out),
      };
    },
  };
}
