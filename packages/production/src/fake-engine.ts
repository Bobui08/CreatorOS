/**
 * Deterministic FIXTURE engine for tests/stress (never a real render). It follows the EngineAdapter contract: writes only
 * `outFile` (inside the caller's attempt dir), honours timeout/abort, and returns a scripted MediaProbe.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import type { EngineAdapter, EngineDoctor, EngineFinding, MediaProbe, OfflineGuardReport, RenderReceipt, ReviewReceipt, VoiceStem, VoiceSynthReceipt } from './engine.ts';
import { seedVoiceCache } from './engine-lumreels.ts';
import { killTree } from './proc.ts';

/** FIXTURE guard report (a fake engine runs no Python). */
export const FIXTURE_GUARD: OfflineGuardReport = { status: 'ENFORCED', guardSha256: '0'.repeat(64), selfTest: 'PASS', loadedProcs: 1, denials: [], reason: null };

export interface FakeEngineOptions {
  id?: string;
  /** Copy this file as the rendered master (e.g. a tiny ffmpeg-made FIXTURE mp4); else deterministic bytes. */
  mp4Source?: string;
  probe?: Partial<MediaProbe>;
  durationSec?: number;
  renderDelayMs?: number;
  validateFindings?: EngineFinding[];
  /** Scripted render failures consumed in order ('TRANSIENT' throws, 'FAIL' returns ok=false). */
  renderFailures?: Array<'TRANSIENT' | 'FAIL'>;
  doctorOk?: boolean;
  /** Write a symlink/junction named `escape` into the out dir pointing here (tests the containment guard). */
  plantLinkTo?: string;
  /** Write the output somewhere else than outFile (tests containment). */
  writeOutsideTo?: string;
  /** Simulate a non-fixture engine pin (tests of NATIVE-only gates); default 'fake'. */
  pinName?: string;
  /** voiceEngine reported by render; default 'none'. */
  voiceEngine?: 'kokoro' | 'none' | 'other';
  /** R1: guard report returned by render (default FIXTURE_GUARD; null = none reported). */
  offlineGuard?: OfflineGuardReport | null;
  /** R1 CR-A4-05: spawn a REAL child (node) that spawns a grandchild, report the child pid via onSpawn, write '<out>.pids'. */
  liveTree?: boolean;
  /** R1 CR-A4-03: called during render with the scene dir (simulates an engine/process modifying the sealed scene). */
  duringRender?: (sceneDir: string) => void;
  /** A7 audio-first: FIXTURE narration length per spoken text (default 2.6 words/s + 0.3 s). */
  voiceSec?: (spoken: string) => number;
  /** A7: make synthVoice fail with this error (tests the storyboard gate). */
  voiceSynthError?: string;
  /** A7: speaker the FIXTURE TTS claims it used (tests VOICE_ID_MISMATCH); default = the requested speaker. */
  voiceUsed?: string;
  /** A7 P0-5 FIXTURE review: scene cuts (default none measured), shot times rendered blank, or a review error. */
  review?: { sceneChanges?: number[] | null; blankAt?: number[]; error?: string };
}

export class FakeEngine implements EngineAdapter {
  readonly id: string;
  readonly o: FakeEngineOptions;
  calls = { doctor: 0, validate: 0, render: 0, inspect: 0, synthVoice: 0, review: 0 };
  /** A7 step 6: data-duration of the last rendered scene (inspect reports it unless durationSec is set). */
  private lastSceneSec: number | null = null;
  /** A7 P0-5 FIXTURE review evidence (no decoding): frames at the asked times, a placeholder sheet file. */
  async review(_mp4: string, o: { times: number[]; outDir: string }): Promise<ReviewReceipt> {
    this.calls.review++;
    const r = this.o.review ?? {};
    if (r.error) return { ok: false, sceneChanges: null, frames: [], contactSheet: null, error: r.error, wallMs: 1 };
    fs.mkdirSync(o.outDir, { recursive: true });
    const sheet = path.join(o.outDir, 'contact_sheet.jpg');
    fs.writeFileSync(sheet, `FIXTURE contact sheet (not an image): ${o.times.join(',')}`);
    const blank = (t: number) => (r.blankAt ?? []).some((b) => Math.abs(b - t) < 0.15);
    const frames = o.times.map((t) => ({ t, ymin: blank(t) ? 18 : 20, ymax: blank(t) ? 22 : 230, yavg: blank(t) ? 20 : 90 }));
    return { ok: true, sceneChanges: r.sceneChanges ?? null, frames, contactSheet: sheet, error: null, wallMs: 1 };
  }
  /** A7 audio-first FIXTURE TTS: deterministic stems named like LumReels' cache (voice-<sha1 12>.wav), measured lengths. */
  async synthVoice(lines: Array<{ t: number; text: string; say?: string }>, speaker: string, workDir: string): Promise<VoiceSynthReceipt> {
    this.calls.synthVoice++;
    const base = { engine: 'fixture' as const, speaker, provenance: { engineHead: null, ttsScriptSha256: null, modelPackage: null }, offlineGuard: this.o.offlineGuard ?? FIXTURE_GUARD, wallMs: 1, logTail: '' };
    if (this.o.voiceSynthError) return { ...base, ok: false, stems: [], error: this.o.voiceSynthError };
    fs.mkdirSync(workDir, { recursive: true });
    const used = this.o.voiceUsed ?? speaker;
    const stems: VoiceStem[] = lines.map((l, i) => {
      const spoken = (l.say || l.text).trim();
      const file = `voice-${createHash('sha1').update(`fixture|${used}|${spoken}`).digest('hex').slice(0, 12)}.wav`;
      const bytes = Buffer.from(`FIXTURE-VOICE ${used} ${spoken}`);
      fs.writeFileSync(path.join(workDir, file), bytes);
      const dur = Math.round((this.o.voiceSec ? this.o.voiceSec(spoken) : spoken.split(/\s+/).filter(Boolean).length / 2.6 + 0.3) * 1000) / 1000;
      return { i, t: l.t, text: l.text, spoken, file, dur, sha256: createHash('sha256').update(bytes).digest('hex') };
    });
    fs.writeFileSync(path.join(workDir, 'tts-jobs.json'), JSON.stringify(stems.map((s) => ({ text: s.spoken, voice: used }))));
    return { ...base, ok: true, stems, error: null };
  }
  constructor(o: FakeEngineOptions = {}) {
    this.o = o;
    this.id = o.id ?? 'fake';
  }
  async doctor(): Promise<EngineDoctor> {
    this.calls.doctor++;
    const ok = this.o.doctorOk ?? true;
    return { ok, pin: { name: this.o.pinName ?? 'fake', head: 'fixture', version: '0.0.0-fixture', renderer: 'none', node: process.version }, checks: [{ name: 'fake engine', ok, detail: 'FIXTURE engine (no real render)' }] };
  }
  async validate(sceneDir: string) {
    this.calls.validate++;
    const findings = this.o.validateFindings ?? [];
    const hasIndex = fs.existsSync(path.join(sceneDir, 'index.html'));
    const all = hasIndex ? findings : [...findings, { severity: 'error' as const, code: 'NO_INDEX', message: 'scene/index.html missing' }];
    return { ok: !all.some((f) => f.severity === 'error' && !f.waived), findings: all };
  }
  async render(sceneDir: string, outFile: string, opts: { quality: 'draft' | 'looks' | 'delivery'; timeoutMs: number; signal?: AbortSignal; onSpawn?: (pid: number) => void; voiceStems?: { srcDir: string; stems: VoiceStem[] } }): Promise<RenderReceipt> {
    this.calls.render++;
    const t0 = Date.now();
    const failure = this.o.renderFailures?.shift();
    if (failure === 'TRANSIENT') throw new Error('TRANSIENT: fake engine hiccup');
    const guard = this.o.offlineGuard === null ? {} : { offlineGuard: this.o.offlineGuard ?? FIXTURE_GUARD };
    const base = { outFile: null, sha256: null, bytes: null, exitCode: 1, timedOut: false, cancelled: false, command: ['fake-render', '<scene>', '-o', '<out>', '--quality', opts.quality], logTail: '', voiceEngine: this.o.voiceEngine ?? ('none' as const), ...guard };
    if (failure === 'FAIL') return { ...base, ok: false, wallMs: Date.now() - t0, logTail: 'fake render failed (scripted)' };
    let tree: number | undefined;
    if (this.o.liveTree) {
      const script = "const{spawn}=require('node:child_process');const fs=require('node:fs');const g=spawn(process.execPath,['-e','setTimeout(()=>{},600000)'],{stdio:'ignore'});fs.writeFileSync(process.argv[1]+'.pids',process.pid+' '+g.pid);setTimeout(()=>{},600000);";
      // detached on every OS: on Windows a non-detached child sits in libuv's kill-on-close job and would die WITH the worker,
      // so only a detached tree models an engine tree that survives a hard worker death (the orphan case under test).
      const c = spawn(process.execPath, ['-e', script, outFile], { stdio: 'ignore', windowsHide: true, detached: true });
      tree = c.pid;
      if (c.pid) opts.onSpawn?.(c.pid);
      for (let i = 0; i < 200 && !fs.existsSync(outFile + '.pids'); i++) await new Promise((r) => setTimeout(r, 25));
    }
    this.o.duringRender?.(sceneDir);
    const delay = this.o.renderDelayMs ?? 0;
    if (delay > 0) {
      const aborted = await new Promise<boolean>((resolve) => {
        if (opts.signal?.aborted) return resolve(true);
        const t = setTimeout(() => resolve(false), Math.min(delay, opts.timeoutMs));
        opts.signal?.addEventListener('abort', () => (clearTimeout(t), resolve(true)), { once: true });
      });
      if (aborted) {
        if (tree) killTree(tree);
        return { ...base, ok: false, cancelled: true, wallMs: Date.now() - t0, exitCode: null };
      }
      if (delay > opts.timeoutMs && tree) killTree(tree);
      if (delay > opts.timeoutMs) return { ...base, ok: false, timedOut: true, wallMs: Date.now() - t0, exitCode: null };
    }
    if (tree) killTree(tree);
    if (fs.existsSync(outFile + '.pids')) fs.rmSync(outFile + '.pids', { force: true });
    const scene = fs.existsSync(path.join(sceneDir, 'index.html')) ? fs.readFileSync(path.join(sceneDir, 'index.html')) : Buffer.alloc(0);
    // A7 step 6: the fixture master is as long as the scene it rendered (measured beats change the length)
    const dm = /data-duration="([0-9.]+)"/.exec(scene.toString('utf8'));
    this.lastSceneSec = dm ? Number(dm[1]) : null;
    const data = this.o.mp4Source ? fs.readFileSync(this.o.mp4Source) : Buffer.concat([Buffer.from('FAKE-MP4 FIXTURE (not a video)\n'), createHash('sha256').update(scene).digest()]);
    const target = this.o.writeOutsideTo ?? outFile;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    if (this.o.plantLinkTo) {
      try {
        fs.symlinkSync(this.o.plantLinkTo, path.join(path.dirname(outFile), 'escape'), 'junction');
      } catch {
        /* OS refused: the test reports it */
      }
    }
    // A7: like LumReels, the measured stems become the render's voice cache (<out dir>/audio); fixture TTS jobs are copied too
    const seed = opts.voiceStems ? seedVoiceCache(opts.voiceStems.srcDir, opts.voiceStems.stems, path.join(path.dirname(outFile), 'audio')) : null;
    if (seed?.ok && fs.existsSync(path.join(opts.voiceStems!.srcDir, 'tts-jobs.json'))) fs.copyFileSync(path.join(opts.voiceStems!.srcDir, 'tts-jobs.json'), path.join(path.dirname(outFile), 'audio', 'tts-jobs.json'));
    const voiceSeed = seed ? { voiceSeed: { status: seed.ok ? ('SEEDED' as const) : ('FAILED' as const), stems: opts.voiceStems!.stems.length, reason: seed.reason } } : {};
    const sha = createHash('sha256').update(data).digest('hex');
    return { ...base, ok: true, outFile: target, sha256: sha, bytes: data.length, exitCode: 0, wallMs: Date.now() - t0, logTail: 'fake render ok', ...voiceSeed };
  }
  async inspect(_mp4: string): Promise<MediaProbe> {
    this.calls.inspect++;
    const d = this.o.durationSec ?? this.lastSceneSec ?? 36;
    return {
      container: 'mov,mp4,m4a,3gp,3g2,mj2', durationSec: d,
      video: { codec: 'h264', width: 1080, height: 1920, fps: 30, frames: Math.round(d * 30), pixFmt: 'yuv420p' },
      audio: { codec: 'aac', sampleRate: 48000, channels: 2 },
      integratedLufs: -14, truePeakDbtp: -1.5, decodeErrors: 0, blackSegments: [], freezeSegments: [], silenceSegments: [],
      ...this.o.probe,
    };
  }
}
