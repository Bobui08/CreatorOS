// A6 V2: records a REAL local Kokoro run (offline guard on) so the video can show and play it as proof.
// Usage: node scripts/a6-demo-capture.ts --out <dir> [--python <venv python>] [--text "<sentence>"] [--voices a,b,c]
// Writes into <dir>: <voice>.wav (the real outputs) and capture.json (the command, the real printed lines with
// their timings, each file's sha256/duration/peaks, the offline-guard result and DEMO_CAPTURE/asset receipt inputs).
// No network, no agent call, no cost. Fails closed: any guard denial, a guard that never loaded, or a missing output
// => exit 1 and no capture.json.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PYGUARD_FILE, engineEnv, pyGuardEnv, readGuardLogs } from '@wr/production';

export const DEMO_CAPTURE_VERSION = 'wr.demo-capture/1';
const SAY = fileURLToPath(new URL('../packages/production/assets/demo/say.py', import.meta.url));

/** Peak envelope of a PCM16 or float32 mono/stereo WAV: `bins` values in 0..1, plus duration. */
export function wavPeaks(buf: Buffer, bins = 64): { sampleRate: number; durationSec: number; peaks: number[] } {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw new Error('not a WAV file');
  let off = 12, fmt = 0, ch = 1, sr = 0, bits = 0, data: Buffer | null = null;
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4), size = buf.readUInt32LE(off + 4);
    const body = buf.subarray(off + 8, Math.min(buf.length, off + 8 + size));
    if (id === 'fmt ') { fmt = body.readUInt16LE(0); ch = body.readUInt16LE(2); sr = body.readUInt32LE(4); bits = body.readUInt16LE(14); }
    if (id === 'data') data = body;
    off += 8 + size + (size % 2);
  }
  if (!data || !sr) throw new Error('WAV without fmt/data');
  const bps = bits / 8, frames = Math.floor(data.length / (bps * ch));
  const read = fmt === 3 && bits === 32 ? (i: number) => data!.readFloatLE(i) : fmt === 1 && bits === 16 ? (i: number) => data!.readInt16LE(i) / 32768 : null;
  if (!read) throw new Error(`unsupported WAV format ${fmt}/${bits}`);
  const peaks = new Array<number>(bins).fill(0);
  for (let f = 0; f < frames; f++) {
    const v = Math.abs(read(f * bps * ch));
    const b = Math.min(bins - 1, Math.floor((f / frames) * bins));
    if (v > peaks[b]) peaks[b] = v;
  }
  const max = Math.max(...peaks) || 1;
  return { sampleRate: sr, durationSec: Math.round((frames / sr) * 1000) / 1000, peaks: peaks.map((p) => Math.round((p / max) * 1000) / 1000) };
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const out = flag('--out');
  if (!out) { console.error('usage: node scripts/a6-demo-capture.ts --out <dir> [--python <py>] [--text "..."] [--voices a,b,c]'); process.exit(2); }
  const python = flag('--python') ?? 'E:\\Downloads\\lumreels\\.venv-tts\\Scripts\\python.exe';
  const text = flag('--text') ?? 'This voice runs on my own computer.';
  const voices = (flag('--voices') ?? 'af_heart,am_michael,bf_emma').split(',').map((v) => v.trim()).filter(Boolean);
  if (!voices.every((v) => /^[ab][fm]_[a-z]+$/.test(v))) throw new Error('voices must look like af_heart / am_michael');
  if (text.length > 120 || /[\r\n]/.test(text)) throw new Error('text must be one short line');
  const dir = path.resolve(out);
  fs.mkdirSync(dir, { recursive: true });
  if (fs.readdirSync(dir).length) throw new Error(`out dir not empty: ${dir}`);
  const logDir = path.join(dir, '.guard');
  fs.mkdirSync(logDir);

  const started = new Date().toISOString();
  const t0 = Date.now();
  const lines: Array<{ t: number; text: string }> = [];
  const code = await new Promise<number | null>((resolve) => {
    const p = spawn(python, [SAY, text, ...voices], { cwd: dir, env: pyGuardEnv(engineEnv(python), logDir), windowsHide: true });
    let pending = '';
    const onOut = (d: Buffer) => {
      pending += d.toString('utf8');
      const parts = pending.split(/\r?\n/);
      pending = parts.pop() ?? '';
      for (const l of parts) if (l.trim()) lines.push({ t: Math.round((Date.now() - t0) / 100) / 10, text: l.trim().slice(0, 80) });
    };
    let err = '';
    p.stdout.on('data', onOut);
    p.stderr.on('data', (d: Buffer) => { err = (err + d.toString('utf8')).slice(-2000); });
    const kill = setTimeout(() => p.kill(), 300_000);
    p.on('close', (c) => { clearTimeout(kill); if (pending.trim()) lines.push({ t: Math.round((Date.now() - t0) / 100) / 10, text: pending.trim().slice(0, 80) }); if (c !== 0) console.error(err); resolve(c); });
  });
  const guard = readGuardLogs(logDir);
  const problems: string[] = [];
  if (code !== 0) problems.push(`python exit ${code}`);
  if (guard.loaded.length === 0) problems.push('offline guard never loaded');
  if (guard.denials.length) problems.push(`guard denials: ${guard.denials.map((d) => `${d.event}:${d.target}`).join(', ')}`);
  const files = voices.map((v) => {
    const f = path.join(dir, `${v}.wav`);
    if (!fs.existsSync(f)) { problems.push(`missing ${v}.wav`); return null; }
    const buf = fs.readFileSync(f);
    return { voice: v, file: `${v}.wav`, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length, ...wavPeaks(buf) };
  });
  if (problems.length) { console.error('CAPTURE FAILED:', problems.join('; ')); process.exit(1); }
  const guardSha256 = crypto.createHash('sha256').update(fs.readFileSync(PYGUARD_FILE)).digest('hex');
  const capture = {
    version: DEMO_CAPTURE_VERSION,
    startedAt: started,
    wallSec: Math.round((Date.now() - t0) / 100) / 10,
    command: `python say.py "${text}" ${voices.join(' ')}`,
    sayPySha256: crypto.createHash('sha256').update(fs.readFileSync(SAY)).digest('hex'),
    engine: 'Kokoro-82M (Apache-2.0), local venv, offline guard',
    offlineGuard: { loadedProcs: guard.loaded.length, denials: 0, guardSha256, env: ['HF_HUB_OFFLINE=1', 'TRANSFORMERS_OFFLINE=1'] },
    text,
    transcript: lines,
    outputs: files,
    receipts: {
      demo: { receiptId: `demo-kokoro-${Date.now().toString(36)}`, kind: 'DEMO_CAPTURE', source: 'Real local run of packages/production/assets/demo/say.py (Kokoro-82M) recorded by scripts/a6-demo-capture.ts', license: 'Apache-2.0 (Kokoro-82M model); WR original output', licenseUrl: 'https://huggingface.co/hexgrad/Kokoro-82M', attribution: 'Kokoro-82M by hexgrad', restrictions: 'Shown as a replay of a real run; timings compressed for the video', fileSha256: null, verifiedBy: 'GENERATED_ORIGINAL', status: 'CLEARED' },
      voices: files.map((f) => ({ receiptId: `voice-sample-${f!.voice}-${f!.sha256.slice(0, 8)}`, kind: 'DEMO_CAPTURE', source: `Kokoro-82M voice ${f!.voice}, generated locally by the recorded demo run`, license: 'Apache-2.0 (Kokoro-82M model); WR original output', licenseUrl: 'https://huggingface.co/hexgrad/Kokoro-82M', attribution: 'Kokoro-82M by hexgrad', restrictions: '', fileSha256: f!.sha256, verifiedBy: 'GENERATED_ORIGINAL', status: 'CLEARED' })),
    },
  };
  fs.writeFileSync(path.join(dir, 'capture.json'), JSON.stringify(capture, null, 2) + '\n');
  console.log(JSON.stringify({ ok: true, wallSec: capture.wallSec, transcript: lines, outputs: files.map((f) => ({ voice: f!.voice, durationSec: f!.durationSec, sha256: f!.sha256 })) }, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });

/** Loads a recorded capture dir (capture.json + its WAVs) as compiler input; every WAV is re-hashed by the compiler. */
export function loadCapture(dir: string): import('@wr/production').SceneCapture {
  const raw = fs.readFileSync(path.join(dir, 'capture.json'));
  const c = JSON.parse(raw.toString('utf8')) as { version: string; offlineGuard: { denials: number }; text: string; command: string; wallSec: number; transcript: Array<{ t: number; text: string }>; outputs: Array<{ voice: string; file: string; sha256: string; durationSec: number; peaks: number[] }> };
  if (c.version !== DEMO_CAPTURE_VERSION) throw new Error(`unknown capture version ${c.version}`);
  return {
    captureSha256: crypto.createHash('sha256').update(raw).digest('hex'),
    text: c.text, command: c.command, wallSec: c.wallSec, networkAttempts: c.offlineGuard.denials, transcript: c.transcript,
    outputs: c.outputs.map((o) => ({ voice: o.voice, sha256: o.sha256, durationSec: o.durationSec, peaks: o.peaks, wav: fs.readFileSync(path.join(dir, path.basename(o.file))) })),
  };
}
