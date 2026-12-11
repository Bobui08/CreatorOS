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
import { fileURLToPath } from 'node:url';
import type { AudioRemasterReport, EngineAdapter, EngineDoctor, EngineFinding, EnginePin, MediaProbe, OfflineGuardReport, RenderReceipt, VoiceInsertReport, VoiceStem, VoiceSynthReceipt, ReviewReceipt } from './engine.ts';
import { CREATIVE_LIMITS_V1, LAYOUT_GRID, parseFrameStats, parseSceneChanges } from './creative-qa.ts';
import { AUTHORED_FILE, AUTHORED_LIMITS } from './native-composition.ts';

// ---------------- R1 CR-A4-02: offline TTS guard (WR-owned Python sitecustomize; LumReels untouched) ----------------
/** Directory prepended to PYTHONPATH for every LumReels child: its sitecustomize.py installs the audit-hook guard. */
export const PYGUARD_DIR = fileURLToPath(new URL('../assets/pyguard/', import.meta.url));
export const PYGUARD_FILE = path.join(PYGUARD_DIR, 'sitecustomize.py');
/** Python env for a guarded child: guard on PYTHONPATH, per-attempt log dir, model hubs offline (hygiene, not the boundary). */
export function pyGuardEnv(base: NodeJS.ProcessEnv, logDir: string): NodeJS.ProcessEnv {
  return { ...base, PYTHONPATH: PYGUARD_DIR, WR_PYGUARD_LOG_DIR: logDir, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_DATASETS_OFFLINE: '1', PYTHONNOUSERSITE: '1' };
}
/** Self-test run in the configured Python BEFORE any render: the guard must refuse edge_tts and a TEST-NET connect. */
export const PYGUARD_SELFTEST = [
  'import importlib.util, socket',
  'ok = []',
  'try:\n    importlib.util.find_spec("edge_tts")\nexcept ModuleNotFoundError:\n    ok.append("import")',
  's = socket.socket()\ns.settimeout(0.5)\ntry:\n    s.connect(("192.0.2.1", 9))\nexcept PermissionError:\n    ok.append("connect")\nexcept OSError:\n    pass\nfinally:\n    s.close()',
  'print("WRGUARD-SELFTEST " + ",".join(ok))',
].join('\n');

export function readGuardLogs(logDir: string): { loaded: number[]; denials: Array<{ event: string; target: string }> } {
  const lines = (f: string) => (fs.existsSync(path.join(logDir, f)) ? fs.readFileSync(path.join(logDir, f), 'utf8').split(/\r?\n/).filter((l) => l.trim()) : []);
  const parse = (l: string): Record<string, unknown> => {
    try {
      return JSON.parse(l) as Record<string, unknown>;
    } catch {
      return { event: 'unparsable', target: l.slice(0, 100) };
    }
  };
  return {
    loaded: lines('loaded.log').map((l) => Number(parse(l).pid)).filter((n) => Number.isFinite(n)),
    denials: lines('denied.log').map(parse).map((d) => ({ event: String(d.event), target: String(d.target) })),
  };
}

/**
 * Pure verdict (unit-tested, mutation target). Fail closed: no audio => NOT_APPLICABLE; failed self-test, any denial, or
 * a voiced render whose Python processes never loaded the guard => BLOCKED.
 */
export function offlineGuardVerdict(i: { hasAudioSpec: boolean; hasVoice: boolean; selfTest: 'PASS' | 'FAIL' | 'NOT_RUN'; loadedProcs: number; denials: Array<{ event: string; target: string }>; guardSha256: string; voiceSeeded?: boolean }): OfflineGuardReport {
  const base = { guardSha256: i.guardSha256, selfTest: i.selfTest, loadedProcs: i.loadedProcs, denials: i.denials };
  if (!i.hasAudioSpec) return { ...base, status: 'NOT_APPLICABLE', reason: null };
  if (i.selfTest !== 'PASS') return { ...base, status: 'BLOCKED', reason: 'GUARD_SELFTEST_FAILED' };
  if (i.denials.length) return { ...base, status: 'BLOCKED', reason: `NETWORK_TTS_ATTEMPT_DENIED (${i.denials.length})` };
  // A7: stems pre-synthesized under an ENFORCED guard and sha-verified into the cache need no Python at render time
  if (i.hasVoice && !i.voiceSeeded && i.loadedProcs < 1) return { ...base, status: 'BLOCKED', reason: 'GUARD_NOT_LOADED' };
  return { ...base, status: 'ENFORCED', reason: null };
}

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
/** R1 re-master targets: TECH_QA limit is -1 dBTP; aim slightly lower (a larger cut would push loudness under -15 LUFS); never leave -14 +/- 1 LUFS. */
export const REMASTER = { triggerAboveDbtp: -1.0, targetDbtp: -1.2, maxCutDb: 1.5, lufsMin: -15, lufsMax: -13 } as const;
/** Gain (dB, <= 0) to bring a measured true peak to the target; null when not needed or the cut would be too large. */
export function remasterGainDb(truePeakDbtp: number | null): number | null {
  if (truePeakDbtp === null || truePeakDbtp <= REMASTER.triggerAboveDbtp) return null;
  const g = Math.round((REMASTER.targetDbtp - truePeakDbtp) * 100) / 100;
  return -g > REMASTER.maxCutDb ? null : g;
}
async function measureLoudness(ffmpeg: string, file: string, env: NodeJS.ProcessEnv): Promise<{ lufs: number | null; tp: number | null; durSec: number | null }> {
  const r = await run(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-map', '0:a:0', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { cwd: path.dirname(file), env, timeoutMs: 300_000 });
  const p = parseFilterLog(r.out);
  const d = r.out.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  return { lufs: p.integratedLufs, tp: p.truePeakDbtp, durSec: d ? +d[1]! * 3600 + +d[2]! * 60 + +d[3]! : null };
}
/** The engine mix must be the master's audio before AAC: same duration (+/- 0.25 s) and loudness (+/- 0.5 LU). */
export const REMASTER_MIX_MATCH = { maxDurDiffSec: 0.25, maxLufsDiff: 0.5 } as const;
async function videoStreamSha(ffmpeg: string, file: string, env: NodeJS.ProcessEnv): Promise<string | null> {
  const r = await run(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'hash', '-hash', 'sha256', '-'], { cwd: path.dirname(file), env, timeoutMs: 300_000 });
  const m = r.out.match(/SHA256=([0-9a-f]{64})/i);
  return r.code === 0 && m ? m[1]!.toLowerCase() : null;
}
/** Re-master the master's audio from the engine mix if its true peak is over the limit (see AudioRemasterReport). */
export async function audioTruePeakRemaster(ffmpeg: string, out: string, env: NodeJS.ProcessEnv): Promise<AudioRemasterReport> {
  const before = await measureLoudness(ffmpeg, out, env);
  const base: AudioRemasterReport = { status: 'NOT_NEEDED', reason: 'true peak within limit', truePeakBeforeDbtp: before.tp, truePeakAfterDbtp: before.tp, lufsAfter: before.lufs, gainDb: null, engineMasterSha256: null, videoStreamSha256: null };
  if (before.tp === null) return { ...base, status: 'FAILED', reason: 'true peak not measurable' };
  if (before.tp <= REMASTER.triggerAboveDbtp) return base;
  const gain = remasterGainDb(before.tp);
  const mix = path.join(path.dirname(out), 'audio', 'mix.wav');
  if (gain === null) return { ...base, status: 'FAILED', reason: `true peak ${before.tp} dBTP needs more than ${REMASTER.maxCutDb} dB cut` };
  if (!fs.existsSync(mix) || fs.lstatSync(mix).isSymbolicLink()) return { ...base, status: 'FAILED', reason: 'engine mix (audio/mix.wav) missing' };
  const m = await measureLoudness(ffmpeg, mix, env);
  if (m.lufs === null || before.lufs === null || m.durSec === null || before.durSec === null || Math.abs(m.lufs - before.lufs) > REMASTER_MIX_MATCH.maxLufsDiff || Math.abs(m.durSec - before.durSec) > REMASTER_MIX_MATCH.maxDurDiffSec)
    return { ...base, status: 'FAILED', reason: `engine mix does not match the master audio (mix ${m.lufs} LUFS/${m.durSec} s, master ${before.lufs} LUFS/${before.durSec} s)` };
  const engineCopy = out.replace(/\.mp4$/i, '.engine.mp4');
  const tmp = out.replace(/\.mp4$/i, '.remaster.tmp.mp4');
  if (fs.existsSync(engineCopy) || fs.existsSync(tmp)) return { ...base, status: 'FAILED', reason: 'attempt dir already has re-master files (attempt dirs are never reused)' };
  const vBefore = await videoStreamSha(ffmpeg, out, env);
  const enc = await run(ffmpeg, ['-v', 'error', '-i', out, '-i', mix, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-af', `volume=${gain}dB`, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-shortest', tmp], { cwd: path.dirname(out), env, timeoutMs: 300_000 });
  const vAfter = enc.code === 0 && fs.existsSync(tmp) ? await videoStreamSha(ffmpeg, tmp, env) : null;
  const after = enc.code === 0 && fs.existsSync(tmp) ? await measureLoudness(ffmpeg, tmp, env) : { lufs: null, tp: null };
  const fail = (reason: string): AudioRemasterReport => {
    try { fs.rmSync(tmp, { force: true }); } catch { /* keep going */ }
    return { ...base, status: 'FAILED', reason, gainDb: gain, truePeakAfterDbtp: after.tp, lufsAfter: after.lufs, videoStreamSha256: vBefore };
  };
  if (!vBefore || vBefore !== vAfter) return fail('video stream changed or not hashable');
  if (enc.code !== 0) return fail('re-encode failed');
  if (after.tp === null || after.tp > REMASTER.triggerAboveDbtp) return fail(`true peak still ${after.tp} dBTP`);
  if (after.lufs === null || after.lufs < REMASTER.lufsMin || after.lufs > REMASTER.lufsMax) return fail(`loudness ${after.lufs} LUFS outside ${REMASTER.lufsMin}..${REMASTER.lufsMax}`);
  const engineSha = sha256File(out);
  fs.renameSync(out, engineCopy);
  try {
    fs.renameSync(tmp, out);
  } catch (e) {
    // roll back so the attempt keeps the engine master (Windows can refuse a rename while a scanner holds the file)
    try { fs.renameSync(engineCopy, out); } catch { /* the engine master stays as *.engine.mp4 */ }
    return fail(`swap failed: ${(e as Error).message}`.slice(0, 200));
  }
  return { status: 'APPLIED', reason: `AAC true-peak overshoot ${before.tp} dBTP; engine mix re-encoded at ${gain} dB`, truePeakBeforeDbtp: before.tp, truePeakAfterDbtp: after.tp, lufsAfter: after.lufs, gainDb: gain, engineMasterSha256: engineSha, videoStreamSha256: vBefore };
}

/** A6 V2 limits for `wrVoiceInserts` (audio.json): a few short real samples, never louder than the mix. */
export const VOICE_INSERT_LIMITS = { maxInserts: 6, minGainDb: -12, maxGainDb: 0, targetLufs: -14, maxGainCorrDb: 4 } as const;
/** Pure: validate the requested inserts against the scene dir (paths inside assets/, regular .wav files). */
export function voiceInsertProblems(spec: unknown, sceneDir: string, durationSec: number | null): { inserts: Array<{ t: number; src: string; gainDb: number; abs: string }>; problems: string[] } {
  const raw = (spec as { wrVoiceInserts?: unknown } | null)?.wrVoiceInserts;
  const problems: string[] = [];
  const inserts: Array<{ t: number; src: string; gainDb: number; abs: string }> = [];
  if (raw === undefined) return { inserts, problems };
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > VOICE_INSERT_LIMITS.maxInserts) return { inserts, problems: [`wrVoiceInserts must be 1-${VOICE_INSERT_LIMITS.maxInserts} entries`] };
  for (const [i, x] of raw.entries()) {
    const o = x as { t?: unknown; src?: unknown; gainDb?: unknown } | null;
    if (!o || typeof o !== 'object' || Object.keys(o).some((k) => !['t', 'src', 'gainDb'].includes(k))) { problems.push(`insert ${i}: unexpected shape`); continue; }
    if (typeof o.t !== 'number' || !Number.isFinite(o.t) || o.t < 0 || (durationSec !== null && o.t >= durationSec)) { problems.push(`insert ${i}: t out of range`); continue; }
    if (typeof o.gainDb !== 'number' || !(o.gainDb >= VOICE_INSERT_LIMITS.minGainDb && o.gainDb <= VOICE_INSERT_LIMITS.maxGainDb)) { problems.push(`insert ${i}: gainDb out of range`); continue; }
    if (typeof o.src !== 'string' || !/^assets\/[a-z0-9][a-z0-9_.-]{0,80}\.wav$/i.test(o.src) || o.src.includes('..')) { problems.push(`insert ${i}: src must be assets/<name>.wav`); continue; }
    const abs = path.join(sceneDir, ...o.src.split('/'));
    let st: fs.Stats | null = null;
    try { st = fs.lstatSync(abs); } catch { st = null; }
    if (!st || !st.isFile() || st.isSymbolicLink()) { problems.push(`insert ${i}: ${o.src} is not a regular file in the scene`); continue; }
    inserts.push({ t: o.t, src: o.src, gainDb: o.gainDb, abs });
  }
  return { inserts, problems };
}

/** A6 V2: mix the scene's recorded voice samples into the engine mix and re-encode the master's audio (see VoiceInsertReport). */
export async function applyVoiceInserts(ffmpeg: string, sceneDir: string, out: string, spec: unknown, env: NodeJS.ProcessEnv): Promise<VoiceInsertReport> {
  const before = await measureLoudness(ffmpeg, out, env);
  const v = voiceInsertProblems(spec, sceneDir, before.durSec);
  const base: VoiceInsertReport = { status: 'FAILED', reason: '', inserts: v.inserts.map((x) => ({ t: x.t, src: x.src, sha256: sha256File(x.abs), gainDb: x.gainDb })), gainDb: null, lufsAfter: null, truePeakAfterDbtp: null, engineMasterSha256: null, videoStreamSha256: null };
  if (v.problems.length) return { ...base, reason: v.problems.slice(0, 4).join('; ') };
  const audioDir = path.join(path.dirname(out), 'audio');
  const mix = path.join(audioDir, 'mix.wav');
  if (!fs.existsSync(mix) || fs.lstatSync(mix).isSymbolicLink()) return { ...base, reason: 'engine mix (audio/mix.wav) missing' };
  const m = await measureLoudness(ffmpeg, mix, env);
  if (m.lufs === null || before.lufs === null || m.durSec === null || before.durSec === null || Math.abs(m.lufs - before.lufs) > REMASTER_MIX_MATCH.maxLufsDiff || Math.abs(m.durSec - before.durSec) > REMASTER_MIX_MATCH.maxDurDiffSec)
    return { ...base, reason: `engine mix does not match the master audio (mix ${m.lufs} LUFS/${m.durSec} s, master ${before.lufs} LUFS/${before.durSec} s)` };
  const engineMix = path.join(audioDir, 'mix.engine.wav'), raw = path.join(audioDir, 'mix.voiced.raw.wav'), voiced = path.join(audioDir, 'mix.voiced.wav');
  const prevoice = out.replace(/\.mp4$/i, '.prevoice.mp4'), tmp = out.replace(/\.mp4$/i, '.voiced.tmp.mp4');
  if ([engineMix, raw, voiced, prevoice, tmp].some((f) => fs.existsSync(f))) return { ...base, reason: 'attempt dir already has voice-insert files (attempt dirs are never reused)' };
  const fmt = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';
  const parts = [`[0:a]${fmt}[m]`, ...v.inserts.map((x, k) => `[${k + 1}:a]${fmt},loudnorm=I=-16:TP=-2:LRA=7,aresample=48000,${fmt},volume=${x.gainDb}dB,adelay=delays=${Math.round(x.t * 1000)}:all=1[s${k}]`)];
  const graph = `${parts.join(';')};[m]${v.inserts.map((_, k) => `[s${k}]`).join('')}amix=inputs=${v.inserts.length + 1}:duration=first:normalize=0[out]`;
  const mixRun = await run(ffmpeg, ['-v', 'error', '-i', mix, ...v.inserts.flatMap((x) => ['-i', x.abs]), '-filter_complex', graph, '-map', '[out]', '-c:a', 'pcm_s16le', raw], { cwd: audioDir, env, timeoutMs: 300_000 });
  if (mixRun.code !== 0 || !fs.existsSync(raw)) return { ...base, reason: `insert mix failed: ${redact(mixRun.out.slice(-200), [path.dirname(out), sceneDir, process.env.USERPROFILE ?? '', process.env.TEMP ?? ''].filter(Boolean))}` };
  const r1 = await measureLoudness(ffmpeg, raw, env);
  if (r1.lufs === null) return { ...base, reason: 'mixed loudness not measurable' };
  const gain = Math.round((VOICE_INSERT_LIMITS.targetLufs - r1.lufs) * 100) / 100;
  if (Math.abs(gain) > VOICE_INSERT_LIMITS.maxGainCorrDb) return { ...base, reason: `loudness correction ${gain} dB too large` };
  const g = await run(ffmpeg, ['-v', 'error', '-i', raw, '-af', `volume=${gain}dB`, '-c:a', 'pcm_s16le', voiced], { cwd: audioDir, env, timeoutMs: 300_000 });
  if (g.code !== 0 || !fs.existsSync(voiced)) return { ...base, reason: 'gain pass failed', gainDb: gain };
  const vBefore = await videoStreamSha(ffmpeg, out, env);
  const enc = await run(ffmpeg, ['-v', 'error', '-i', out, '-i', voiced, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-shortest', tmp], { cwd: path.dirname(out), env, timeoutMs: 300_000 });
  const vAfter = enc.code === 0 && fs.existsSync(tmp) ? await videoStreamSha(ffmpeg, tmp, env) : null;
  const after = enc.code === 0 && fs.existsSync(tmp) ? await measureLoudness(ffmpeg, tmp, env) : { lufs: null, tp: null, durSec: null };
  const fail = (reason: string): VoiceInsertReport => {
    try { fs.rmSync(tmp, { force: true }); } catch { /* keep going */ }
    return { ...base, reason, gainDb: gain, lufsAfter: after.lufs, truePeakAfterDbtp: after.tp, videoStreamSha256: vBefore };
  };
  if (enc.code !== 0) return fail('re-encode failed');
  if (!vBefore || vBefore !== vAfter) return fail('video stream changed or not hashable');
  if (after.lufs === null || after.lufs < REMASTER.lufsMin || after.lufs > REMASTER.lufsMax) return fail(`loudness ${after.lufs} LUFS outside ${REMASTER.lufsMin}..${REMASTER.lufsMax}`);
  if (after.durSec === null || Math.abs(after.durSec - before.durSec) > REMASTER_MIX_MATCH.maxDurDiffSec) return fail('duration changed');
  const engineSha = sha256File(out);
  // swap: the voiced mix becomes audio/mix.wav (the true-peak re-master that may follow reads it), the voiced MP4 the master
  fs.renameSync(mix, engineMix);
  fs.renameSync(voiced, mix);
  fs.renameSync(out, prevoice);
  try {
    fs.renameSync(tmp, out);
  } catch (e) {
    try { fs.renameSync(prevoice, out); fs.renameSync(mix, voiced); fs.renameSync(engineMix, mix); } catch { /* the engine files keep their *.engine / *.prevoice names */ }
    return fail(`swap failed: ${(e as Error).message}`.slice(0, 200));
  }
  return { ...base, status: 'APPLIED', reason: `${v.inserts.length} recorded sample(s) mixed in; loudness corrected ${gain} dB`, gainDb: gain, lufsAfter: after.lufs, truePeakAfterDbtp: after.tp, engineMasterSha256: engineSha, videoStreamSha256: vBefore };
}

function run(cmd: string, args: string[], o: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number; signal?: AbortSignal; maxBuf?: number; onSpawn?: (pid: number) => void }): Promise<RunResult> {
  const t0 = Date.now();
  return new Promise((resolve) => {
    if (o.signal?.aborted) return resolve({ code: null, out: 'aborted before start', timedOut: false, cancelled: true, wallMs: 0 });
    const p = spawn(cmd, args, { cwd: o.cwd, env: o.env, windowsHide: true, shell: false, detached: process.platform !== 'win32' });
    if (p.pid && o.onSpawn) {
      try {
        o.onSpawn(p.pid);
      } catch {
        killTree(p.pid); // ownership could not be persisted: never leave an unowned render running
      }
    }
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
export function voiceFromLog(log: string, hasVoice: boolean, seeded = false): RenderReceipt['voiceEngine'] {
  if (!hasVoice) return 'none';
  if (/edge-tts|edge_tts/i.test(log)) return 'other';
  if (/giọng: Kokoro /.test(log)) return 'kokoro';
  // A7: every line came from the sha-verified measured stems (no synthesis line at all) => their Kokoro provenance holds
  return seeded && !/giọng:/.test(log) ? 'kokoro' : 'other';
}

/**
 * A7 audio-first: copy the STORYBOARD's measured stems into the render's voice cache (<out dir>/audio) and write the
 * matching voice-meta.json, so LumReels reuses the exact measured audio instead of synthesizing again. Every copy is
 * sha256-verified; any mismatch or missing file fails (the render must not run on different audio than was timed).
 */
export function seedVoiceCache(srcDir: string, stems: VoiceStem[], audioDir: string): { ok: boolean; reason: string | null } {
  try {
    fs.mkdirSync(audioDir, { recursive: true });
    const meta: Record<string, { dur: number; spoken: string }> = {};
    for (const s of stems) {
      if (!/^voice-[0-9a-f]{12}\.wav$/.test(s.file)) return { ok: false, reason: `bad stem name ${s.file.slice(0, 40)}` };
      const dst = path.join(audioDir, s.file);
      fs.copyFileSync(path.join(srcDir, s.file), dst);
      if (sha256File(dst) !== s.sha256) return { ok: false, reason: `stem ${s.file} hash differs from the measured stem` };
      meta[s.file] = { dur: s.dur, spoken: s.spoken };
    }
    fs.writeFileSync(path.join(audioDir, 'voice-meta.json'), JSON.stringify(meta, null, 1));
    return { ok: true, reason: null };
  } catch (e) {
    return { ok: false, reason: `seed failed: ${(e as Error).message}`.slice(0, 200) };
  }
}

/** Parse the single WRVOICE result line of assets/lumreels-voice.mjs (pure; unit-tested). */
export function parseVoiceResult(out: string): { ok: boolean; lines: Array<Omit<VoiceStem, 'sha256'>>; error: string | null } {
  const m = out.match(/^WRVOICE (\{.*\})\s*$/m);
  if (!m) return { ok: false, lines: [], error: 'no WRVOICE result line' };
  try {
    const j = JSON.parse(m[1]!) as { ok?: unknown; lines?: unknown; error?: unknown };
    if (j.ok !== true || !Array.isArray(j.lines)) return { ok: false, lines: [], error: String(j.error ?? 'synthesis failed').slice(0, 300) };
    const lines = (j.lines as Array<Record<string, unknown>>).map((l) => ({ i: Number(l.i), t: Number(l.t), text: String(l.text ?? ''), spoken: String(l.spoken ?? ''), file: String(l.file ?? ''), dur: Number(l.dur) }));
    if (lines.some((l) => !Number.isFinite(l.dur) || l.dur <= 0 || !/^voice-[0-9a-f]{12}\.wav$/.test(l.file))) return { ok: false, lines: [], error: 'invalid stem in WRVOICE result' };
    return { ok: true, lines, error: null };
  } catch {
    return { ok: false, lines: [], error: 'unparsable WRVOICE result' };
  }
}

export const VOICE_SCRIPT = fileURLToPath(new URL('../assets/lumreels-voice.mjs', import.meta.url));
/** kokoro package version from the configured venv (provenance only; null when not readable). */
function kokoroPackage(python: string | undefined): string | null {
  if (!python) return null;
  try {
    const sp = path.join(path.dirname(path.dirname(python)), 'Lib', 'site-packages');
    const d = fs.readdirSync(sp).find((x) => /^kokoro-[\d.]+\.dist-info$/.test(x));
    return d ? d.replace(/\.dist-info$/, '') : null;
  } catch {
    return null;
  }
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
  let own = 0;
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(sceneDir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink()) { out.push(`link not allowed: ${r}`); continue; }
      if (e.isDirectory()) { if (r === 'assets' || r.startsWith('assets/') || r === 'lib' || r.startsWith('lib/')) walk(r); else out.push(`directory not allowed: ${r}`); continue; }
      if (r === 'index.html' || r === 'audio.json') continue;
      // A7 quality-first: an authored page's own files (names only here; WR checked their content before the scene was written)
      if (!rel && AUTHORED_FILE.test(r) && ++own <= AUTHORED_LIMITS.maxFiles) continue;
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
        const r = await run(py, ['-c', 'import kokoro, soundfile; print("kokoro ok")'], { cwd: root, env: pyGuardEnv(env, ''), timeoutMs: 120_000 });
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

    async synthVoice(lines, speaker, workDir, o): Promise<VoiceSynthReceipt> {
      const t0 = Date.now();
      const wd = path.resolve(workDir);
      fs.mkdirSync(wd, { recursive: true });
      assertInside(opts.workDir, wd);
      if (fs.readdirSync(wd).length) throw new Error('voice work dir is not empty (attempt dirs are never reused)');
      const guardRoot = `${wd}-guard`;
      const selfDir = path.join(guardRoot, 'selftest');
      const runDir = path.join(guardRoot, 'run');
      for (const d of [selfDir, runDir]) {
        fs.mkdirSync(d, { recursive: true });
        assertInside(opts.workDir, d);
      }
      const guardSha256 = sha256File(PYGUARD_FILE);
      let head: string | null = null;
      try { head = pin().head; } catch { head = null; }
      const ttsScript = path.join(root, 'engine', 'audio', 'tts_kokoro.py');
      const provenance = { engineHead: head, ttsScriptSha256: fs.existsSync(ttsScript) ? sha256File(ttsScript) : null, modelPackage: kokoroPackage(opts.python) };
      const fail = (error: string, offlineGuard: OfflineGuardReport, logTail = ''): VoiceSynthReceipt => ({ ok: false, engine: 'kokoro', speaker, provenance, stems: [], offlineGuard, wallMs: Date.now() - t0, error: error.slice(0, 300), logTail });
      const st = await run(opts.python ?? 'python', ['-c', PYGUARD_SELFTEST], { cwd: selfDir, env: pyGuardEnv(env, selfDir), timeoutMs: 60_000, signal: o.signal });
      const sl = readGuardLogs(selfDir);
      const selfTest = st.code === 0 && /WRGUARD-SELFTEST import,connect/.test(st.out) && sl.loaded.length >= 1 && sl.denials.some((x) => x.event === 'import') && sl.denials.some((x) => x.event === 'socket.connect') ? 'PASS' : 'FAIL';
      if (selfTest !== 'PASS') return fail('OFFLINE_TTS_GUARD: self-test failed', offlineGuardVerdict({ hasAudioSpec: true, hasVoice: true, selfTest, loadedProcs: 0, denials: [], guardSha256 }));
      const reqFile = path.join(guardRoot, 'voice-request.json');
      fs.writeFileSync(reqFile, JSON.stringify({ speaker, lines }), { flag: 'wx' });
      const r = await run(node, [VOICE_SCRIPT, root, reqFile, wd], { cwd: root, env: pyGuardEnv(env, runDir), timeoutMs: o.timeoutMs, signal: o.signal });
      const gl = readGuardLogs(runDir);
      const offlineGuard = offlineGuardVerdict({ hasAudioSpec: true, hasVoice: true, selfTest, loadedProcs: gl.loaded.length, denials: gl.denials, guardSha256 });
      const logTail = redact(r.out.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('WRVOICE ')).slice(-12).join('\n'), redactList());
      if (r.cancelled) return fail('CANCELLED', offlineGuard, logTail);
      if (r.timedOut) return fail('VOICE_SYNTH_TIMEOUT', offlineGuard, logTail);
      if (offlineGuard.status !== 'ENFORCED') return fail(`OFFLINE_TTS_GUARD: ${offlineGuard.reason ?? offlineGuard.status}`, offlineGuard, logTail);
      if (/edge-tts|edge_tts/i.test(r.out)) return fail('VOICE_PROVENANCE: edge-tts appeared in the synthesis log', offlineGuard, logTail);
      const parsed = parseVoiceResult(r.out);
      if (r.code !== 0 || !parsed.ok) return fail(`VOICE_SYNTH_FAILED: ${parsed.error ?? `exit ${String(r.code)}`}`, offlineGuard, logTail);
      if (parsed.lines.length !== lines.length) return fail(`VOICE_SYNTH_FAILED: ${parsed.lines.length} stems for ${lines.length} lines`, offlineGuard, logTail);
      const stems: VoiceStem[] = parsed.lines.map((l) => {
        const f = assertInside(opts.workDir, path.join(wd, l.file));
        return { ...l, sha256: sha256File(f) };
      });
      return { ok: true, engine: 'kokoro', speaker, provenance, stems, offlineGuard, wallMs: Date.now() - t0, error: null, logTail };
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
      const hasAudioSpec = fs.existsSync(path.join(dir, 'audio.json'));
      // R1 CR-A4-02: offline TTS guard. Self-test the guard in the configured Python BEFORE the render (fail closed), then run
      // every LumReels Python child with it on PYTHONPATH and verify its markers/denials afterwards.
      const guardRoot = path.join(attemptDir, 'pyguard');
      const selfDir = path.join(guardRoot, 'selftest');
      const renderGuardDir = path.join(guardRoot, 'render');
      for (const d of [selfDir, renderGuardDir]) {
        fs.mkdirSync(d, { recursive: true });
        assertInside(opts.workDir, d);
        if (fs.readdirSync(d).length) throw new Error('offline guard log dir is not empty (attempt dirs are never reused)');
      }
      const guardSha256 = sha256File(PYGUARD_FILE);
      let selfTest: 'PASS' | 'FAIL' | 'NOT_RUN' = 'NOT_RUN';
      if (hasAudioSpec) {
        const st = await run(opts.python ?? 'python', ['-c', PYGUARD_SELFTEST], { cwd: selfDir, env: pyGuardEnv(env, selfDir), timeoutMs: 60_000, signal: o.signal });
        const logs = readGuardLogs(selfDir);
        selfTest = st.code === 0 && /WRGUARD-SELFTEST import,connect/.test(st.out) && logs.loaded.length >= 1 && logs.denials.some((x) => x.event === 'import') && logs.denials.some((x) => x.event === 'socket.connect') ? 'PASS' : 'FAIL';
        if (selfTest !== 'PASS') {
          const offlineGuard = offlineGuardVerdict({ hasAudioSpec, hasVoice, selfTest, loadedProcs: 0, denials: [], guardSha256 });
          return { ok: false, outFile: null, sha256: null, bytes: null, wallMs: st.wallMs, exitCode: null, timedOut: false, cancelled: st.cancelled, command: ['node', 'engine/render.mjs', '<scene>', '-o', '<out>', '--quality', o.quality], logTail: redact('offline guard self-test failed: ' + st.out.slice(-300), redactList()), voiceEngine: 'none', offlineGuard };
        }
      }
      // A7 audio-first: render on the exact measured stems (sha-verified copies) so the timed audio IS the rendered audio
      const seed = o.voiceStems && hasVoice ? seedVoiceCache(o.voiceStems.srcDir, o.voiceStems.stems, path.join(path.dirname(out), 'audio')) : null;
      const voiceSeed = seed ? { status: seed.ok ? ('SEEDED' as const) : ('FAILED' as const), stems: o.voiceStems!.stems.length, reason: seed.reason } : undefined;
      if (seed && !seed.ok) {
        const offlineGuard = offlineGuardVerdict({ hasAudioSpec, hasVoice, selfTest, loadedProcs: 0, denials: [], guardSha256 });
        return { ok: false, outFile: null, sha256: null, bytes: null, wallMs: 0, exitCode: null, timedOut: false, cancelled: false, command: ['node', 'engine/render.mjs', '<scene>', '-o', '<out>', '--quality', o.quality], logTail: `voice cache seed failed: ${seed.reason ?? ''}`, voiceEngine: 'none', offlineGuard, voiceSeed };
      }
      const r = await run(node, argv, { cwd: root, env: { ...pyGuardEnv(env, renderGuardDir), LUMREELS_JAIL: jail }, timeoutMs: o.timeoutMs, signal: o.signal, onSpawn: o.onSpawn });
      const gl = readGuardLogs(renderGuardDir);
      const offlineGuard = offlineGuardVerdict({ hasAudioSpec, hasVoice, selfTest, loadedProcs: gl.loaded.length, denials: gl.denials, guardSha256, voiceSeeded: !!seed?.ok });
      const engineOk = r.code === 0 && !r.timedOut && !r.cancelled && fs.existsSync(out) && renderLogOk(r.out, hasAudioSpec) && offlineGuard.status !== 'BLOCKED';
      let spec: unknown = null;
      try { spec = hasAudioSpec ? JSON.parse(fs.readFileSync(path.join(dir, 'audio.json'), 'utf8')) : null; } catch { spec = null; }
      const wantsInserts = !!spec && typeof spec === 'object' && 'wrVoiceInserts' in spec;
      const voiceInserts = engineOk && wantsInserts ? await applyVoiceInserts(ffmpeg, dir, out, spec, env) : undefined;
      const audioRemaster = engineOk && hasAudioSpec && voiceInserts?.status !== 'FAILED' ? await audioTruePeakRemaster(ffmpeg, out, env) : undefined;
      const ok = engineOk && voiceInserts?.status !== 'FAILED' && audioRemaster?.status !== 'FAILED';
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
        voiceEngine: voiceFromLog(r.out, hasVoice, !!seed?.ok),
        offlineGuard,
        ...(voiceSeed ? { voiceSeed } : {}),
        ...(audioRemaster ? { audioRemaster } : {}),
        ...(voiceInserts ? { voiceInserts } : {}),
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
    // A7 P0-5: read-only review evidence with the engine's own ffmpeg (no new dependency): scene cuts at 4 fps (same
    // filter as measureSceneChanges), then the chosen frames -> luma stats + one tiled contact sheet.
    async review(mp4: string, o: { times: number[]; outDir: string; timeoutMs: number; signal?: AbortSignal }): Promise<ReviewReceipt> {
      const t0 = Date.now();
      const f = assertInside(opts.workDir, mp4);
      const outDir = assertInside(opts.workDir, o.outDir);
      fs.mkdirSync(outDir, { recursive: true });
      const fail = (error: string): ReviewReceipt => ({ ok: false, sceneChanges: null, frames: [], contactSheet: null, error, wallMs: Date.now() - t0 });
      const sc = await run(ffmpeg, ['-hide_banner', '-nostats', '-i', f, '-vf', `fps=4,scale=270:480,select='gt(scene,${CREATIVE_LIMITS_V1.sceneThreshold})',showinfo`, '-an', '-f', 'null', '-'], { cwd: outDir, env, timeoutMs: o.timeoutMs, ...(o.signal ? { signal: o.signal } : {}), maxBuf: 20_000_000 });
      if (sc.code !== 0) return fail(`scene detection failed (${sc.code})`);
      const ns = [...new Set(o.times.filter((t) => Number.isFinite(t) && t >= 0).map((t) => Math.round(t * 30)))].sort((a, b) => a - b).slice(0, 60);
      if (!ns.length) return fail('no review times');
      const cols = Math.min(6, ns.length), rows = Math.ceil(ns.length / cols);
      const sheet = path.join(outDir, 'contact_sheet.jpg');
      const fr = await run(ffmpeg, ['-hide_banner', '-nostats', '-y', '-i', f, '-vf', `select='${ns.map((n) => `eq(n,${n})`).join('+')}',signalstats,metadata=mode=print,scale=270:480,tile=${cols}x${rows}:padding=4:color=0x333333`, '-frames:v', '1', '-fps_mode', 'vfr', sheet], { cwd: outDir, env, timeoutMs: o.timeoutMs, ...(o.signal ? { signal: o.signal } : {}), maxBuf: 20_000_000 });
      if (fr.code !== 0 || !fs.existsSync(sheet)) return fail(`contact sheet failed (${fr.code})`);
      // A7 CR-08: a coarse layout strip for the visual-diversity guidelines (no failure when it cannot be made)
      const L = LAYOUT_GRID;
      const grid = path.join(outDir, 'layout.gray');
      const lg = await run(ffmpeg, ['-hide_banner', '-nostats', '-y', '-i', f, '-vf', `fps=${L.fps},scale=${L.w}:${L.h}:flags=area,format=gray`, '-an', '-f', 'rawvideo', grid], { cwd: outDir, env, timeoutMs: o.timeoutMs, ...(o.signal ? { signal: o.signal } : {}), maxBuf: 2_000_000 });
      const layout = lg.code === 0 && fs.existsSync(grid) && fs.statSync(grid).size >= L.w * L.h ? { file: grid, fps: L.fps, w: L.w, h: L.h } : null;
      return { ok: true, sceneChanges: parseSceneChanges(sc.out), frames: parseFrameStats(fr.out), contactSheet: sheet, layout, error: null, wallMs: Date.now() - t0 };
    },
  };
}
