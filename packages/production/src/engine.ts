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

export interface EngineAdapter {
  readonly id: string;
  doctor(): Promise<EngineDoctor>;
  /** Strict validation of an authored scene dir. Fail-closed: any non-waived error => ok=false. */
  validate(sceneDir: string): Promise<{ ok: boolean; findings: EngineFinding[] }>;
  render(sceneDir: string, outFile: string, opts: { quality: 'draft' | 'looks' | 'delivery'; timeoutMs: number; signal?: AbortSignal }): Promise<RenderReceipt>;
  inspect(mp4: string): Promise<MediaProbe>;
}
