/**
 * WR-01.A4 engine adapter contract (frozen; see docs/wr-01/a4/PRODUCTION_CONTRACTS.md "Engine adapter").
 * The production workflow depends only on this interface. `engine-lumreels.ts` is the native implementation (lead-owned);
 * tests use a fake engine. No adapter may write outside `workDir`, read secrets, or call a network/model service.
 */
export interface EnginePin {
  name: string; // 'lumreels' | 'fake'
  head: string; // git HEAD of the engine checkout (or 'fixture')
  version: string; // engine package version
  renderer: string; // e.g. 'hyperframes@0.9.102'
  node: string;
}

export interface EngineFinding {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  /** an error that is a documented, dispositioned engine-level finding (never a scene error) */
  waived?: { reason: string; ref: string };
}

export interface EngineDoctor {
  ok: boolean;
  pin: EnginePin | null;
  checks: Array<{ name: string; ok: boolean; detail: string }>;
}

export interface RenderReceipt {
  ok: boolean;
  outFile: string | null; // absolute path inside workDir
  sha256: string | null;
  bytes: number | null;
  wallMs: number;
  exitCode: number | null;
  timedOut: boolean;
  cancelled: boolean;
  command: string[]; // argv as executed (no env values)
  logTail: string; // last lines, local paths redacted
  voiceEngine: 'kokoro' | 'none' | 'other';
  /** R1 CR-A4-02: WR offline TTS guard evidence for this render (native adapters). Absent = not reported. */
  offlineGuard?: OfflineGuardReport;
  /** R1: WR audio true-peak re-master (AAC encoding can overshoot the engine's -1.5 dBTP mix). Absent = not evaluated. */
  audioRemaster?: AudioRemasterReport;
  /** A6 V2: real recorded voice samples mixed into the engine mix (audio.json `wrVoiceInserts`). Absent = none requested. */
  voiceInserts?: VoiceInsertReport;
  /** A7 audio-first: the measured STORYBOARD stems were copied (sha-verified) into the render's voice cache. Absent = not seeded. */
  voiceSeed?: { status: 'SEEDED' | 'FAILED'; stems: number; reason: string | null };
}

/**
 * A6 V2 voice-insert receipt. The scene's own `assets/*.wav` samples (rights-bound by their sha256) are mixed into the
 * engine mix at the compiled times, the result is brought to -14 LUFS with one measured gain, and the master's audio is
 * re-encoded from it. The video stream is stream-copied and its hash must be identical; the engine mix stays as
 * `audio/mix.engine.wav` and the engine master as `*.prevoice.mp4`.
 */
export interface VoiceInsertReport {
  status: 'APPLIED' | 'FAILED';
  reason: string;
  inserts: Array<{ t: number; src: string; sha256: string | null; gainDb: number }>;
  gainDb: number | null;
  lufsAfter: number | null;
  truePeakAfterDbtp: number | null;
  engineMasterSha256: string | null;
  videoStreamSha256: string | null;
}

/**
 * R1 audio re-master receipt. Applied only when the encoded master's true peak exceeds the TECH_QA limit: the engine's
 * own mix (audio/mix.wav next to the master) is re-encoded once with a measured negative gain; the video stream is
 * stream-copied and its hash must be identical; the engine master is kept beside it as `*.engine.mp4`.
 */
export interface AudioRemasterReport {
  status: 'NOT_NEEDED' | 'APPLIED' | 'FAILED';
  reason: string;
  truePeakBeforeDbtp: number | null;
  truePeakAfterDbtp: number | null;
  lufsAfter: number | null;
  gainDb: number | null;
  engineMasterSha256: string | null;
  videoStreamSha256: string | null;
}

/**
 * R1 CR-A4-02. ENFORCED: the WR Python guard (audit hook: no non-loopback socket; edge_tts import refused) passed its
 * self-test in the configured Python and was loaded by the render's Python processes, with no denial. BLOCKED: self-test
 * failed, guard not loaded, or a network/edge-tts attempt was denied (fail closed). NOT_APPLICABLE: scene has no audio.json.
 */
export interface OfflineGuardReport {
  status: 'ENFORCED' | 'NOT_APPLICABLE' | 'BLOCKED';
  guardSha256: string;
  selfTest: 'PASS' | 'FAIL' | 'NOT_RUN';
  loadedProcs: number;
  denials: Array<{ event: string; target: string }>;
  reason: string | null;
}

export interface MediaProbe {
  container: string;
  durationSec: number;
  video: { codec: string; width: number; height: number; fps: number; frames: number | null; pixFmt: string } | null;
  audio: { codec: string; sampleRate: number; channels: number } | null;
  integratedLufs: number | null;
  truePeakDbtp: number | null;
  decodeErrors: number;
  blackSegments: Array<{ start: number; end: number }>;
  freezeSegments: Array<{ start: number; end: number }>;
  silenceSegments: Array<{ start: number; end: number }>;
}

/** A7 audio-first (owner amendment A1): one synthesized narration line, measured before the storyboard is laid out. */
export interface VoiceStem { i: number; t: number; text: string; spoken: string; file: string; dur: number; sha256: string }
export interface VoiceSynthReceipt {
  ok: boolean;
  engine: 'kokoro' | 'fixture';
  speaker: string;
  /** Pins what produced the audio: engine head + TTS script hash + model package version (null if not readable). */
  provenance: { engineHead: string | null; ttsScriptSha256: string | null; modelPackage: string | null };
  stems: VoiceStem[];
  offlineGuard: OfflineGuardReport;
  wallMs: number;
  error: string | null;
  logTail: string;
}

export interface EngineAdapter {
  readonly id: string;
  /**
   * A7 audio-first: synthesize the scene's narration lines into workDir with the SAME local TTS path the render uses (no
   * fallback provider, offline guard enforced) and return the measured stems. Optional: engines without it cannot time
   * a storyboard on measured speech (the storyboard is then BLOCKED for voiced native renders).
   */
  synthVoice?(lines: Array<{ t: number; text: string; say?: string }>, speaker: string, workDir: string, o: { timeoutMs: number; signal?: AbortSignal }): Promise<VoiceSynthReceipt>;
  doctor(): Promise<EngineDoctor>;
  /** Strict validation of an authored scene dir. Fail-closed: any non-waived error => ok=false. */
  validate(sceneDir: string): Promise<{ ok: boolean; findings: EngineFinding[] }>;
  /** onSpawn (R1 CR-A4-05): called with the engine root process pid right after spawn, so the caller can persist ownership. */
  render(sceneDir: string, outFile: string, opts: { quality: 'draft' | 'looks' | 'delivery'; timeoutMs: number; signal?: AbortSignal; onSpawn?: (pid: number) => void; voiceStems?: { srcDir: string; stems: VoiceStem[] } }): Promise<RenderReceipt>;
  inspect(mp4: string): Promise<MediaProbe>;
  /**
   * A7 P0-5: review evidence of a rendered master (read-only): pixel scene changes and, at the given times, a contact sheet
   * (outDir/contact_sheet.jpg) with per-frame luma stats. Optional: without it the automated creative QA is NOT_MEASURED.
   */
  review?(mp4: string, o: { times: number[]; outDir: string; timeoutMs: number; signal?: AbortSignal }): Promise<ReviewReceipt>;
}
export interface ReviewReceipt {
  ok: boolean;
  sceneChanges: number[] | null;
  frames: Array<{ t: number; ymin: number | null; ymax: number | null; yavg: number | null }>;
  /** absolute path of the contact sheet inside outDir, or null */
  contactSheet: string | null;
  /** A7 CR-08: absolute path of a raw 8-bit gray layout strip (fps frames per second, w x h each), or null */
  layout?: { file: string; fps: number; w: number; h: number } | null;
  error: string | null;
  wallMs: number;
}
