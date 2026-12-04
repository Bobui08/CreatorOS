/** R1 audio true-peak re-master (native ffmpeg, synthetic media; skipped only if ffmpeg is absent). */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describe, it, expect } from 'vitest';
import { audioTruePeakRemaster, remasterGainDb } from '../src/engine-lumreels.ts';

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { windowsHide: true }).status === 0;
const ff = (args: string[]) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { windowsHide: true, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
};
function makeAttempt(burst: number) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-remaster-'));
  fs.mkdirSync(path.join(d, 'audio'));
  const mix = path.join(d, 'audio', 'mix.wav');
  // pink noise at about -14.8 LUFS plus 20 ms tone bursts once a second: near -14 LUFS with high true peaks
  ff(['-f', 'lavfi', '-i', 'anoisesrc=color=pink:amplitude=0.6:duration=8:seed=7', '-f', 'lavfi', '-i', String.raw`aevalsrc=${burst}*sin(2*PI*2500*t)*lt(mod(t\,1)\,0.02):s=48000:d=8`,
    '-filter_complex', '[0]loudnorm=I=-14.8:TP=-3:LRA=11,aformat=sample_rates=48000:channel_layouts=stereo[n];[1]aformat=sample_rates=48000:channel_layouts=stereo[b];[n][b]amix=inputs=2:normalize=0', mix]);
  const out = path.join(d, 'master.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=30:duration=8', '-i', mix, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', out]);
  return { d, out, mix };
}

describe('R1 audio true-peak re-master', () => {
  it('gain: only above -1 dBTP, aims at -1.2, refuses cuts over 1.5 dB', () => {
    expect(remasterGainDb(null)).toBeNull();
    expect(remasterGainDb(-1.2)).toBeNull();
    expect(remasterGainDb(-0.58)).toBeCloseTo(-0.62, 2);
    expect(remasterGainDb(0.5)).toBeNull();
  });
  it.skipIf(!hasFfmpeg)('applies once: true peak brought under the limit, video stream identical, engine master kept', async () => {
    const env = { PATH: process.env.PATH ?? process.env.Path ?? '', SystemRoot: process.env.SystemRoot ?? '' };
    const a = makeAttempt(0.8); // measured: AAC master about -0.4 dBTP, -14 LUFS
    const pre = await audioTruePeakRemaster('ffmpeg', a.out, env);
    expect(pre.status).toBe('APPLIED');
    expect(pre.truePeakBeforeDbtp!).toBeGreaterThan(-1.0);
    expect(pre.truePeakAfterDbtp!).toBeLessThanOrEqual(-1.0);
    expect(fs.existsSync(a.out.replace(/\.mp4$/, '.engine.mp4'))).toBe(true);
    expect(pre.engineMasterSha256).toMatch(/^[0-9a-f]{64}$/);
    // a second evaluation of the re-mastered file is NOT_NEEDED (idempotent), and attempt dirs are never reused
    const again = await audioTruePeakRemaster('ffmpeg', a.out, env);
    expect(again.status).toBe('NOT_NEEDED');
    fs.rmSync(a.d, { recursive: true, force: true });
  }, 120_000);
  it.skipIf(!hasFfmpeg)('fails closed when the engine mix is missing', async () => {
    const env = { PATH: process.env.PATH ?? process.env.Path ?? '', SystemRoot: process.env.SystemRoot ?? '' };
    const a = makeAttempt(0.8);
    fs.rmSync(a.mix);
    const r = await audioTruePeakRemaster('ffmpeg', a.out, env);
    expect(r.status).toBe('FAILED');
    expect(r.reason).toMatch(/audio\/mix\.wav/);
    expect(fs.existsSync(a.out)).toBe(true); // the engine master is left untouched
    fs.rmSync(a.d, { recursive: true, force: true });
  }, 60_000);
  it.skipIf(!hasFfmpeg)('fails closed when audio/mix.wav is not the master audio (different duration)', async () => {
    const env = { PATH: process.env.PATH ?? process.env.Path ?? '', SystemRoot: process.env.SystemRoot ?? '' };
    const a = makeAttempt(0.8);
    const short = path.join(a.d, 'short.wav');
    ff(['-i', a.mix, '-t', '4', short]);
    fs.renameSync(short, a.mix);
    const before = fs.readFileSync(a.out);
    const r = await audioTruePeakRemaster('ffmpeg', a.out, env);
    expect(r.status).toBe('FAILED');
    expect(r.reason).toMatch(/does not match the master audio/);
    expect(fs.readFileSync(a.out).equals(before)).toBe(true);
    fs.rmSync(a.d, { recursive: true, force: true });
  }, 60_000);
  it.skipIf(!hasFfmpeg)('fails closed when the video stream cannot be proven unchanged (no hashable video stream)', async () => {
    const env = { PATH: process.env.PATH ?? process.env.Path ?? '', SystemRoot: process.env.SystemRoot ?? '' };
    const a = makeAttempt(0.8);
    const audioOnly = path.join(a.d, 'audio-only.mp4');
    ff(['-i', a.out, '-map', '0:a:0', '-c', 'copy', audioOnly]);
    const before = fs.readFileSync(audioOnly);
    const r = await audioTruePeakRemaster('ffmpeg', audioOnly, env);
    expect(r.status).toBe('FAILED');
    expect(r.reason).toMatch(/video stream/);
    expect(fs.readFileSync(audioOnly).equals(before)).toBe(true);
    fs.rmSync(a.d, { recursive: true, force: true });
  }, 60_000);
});
