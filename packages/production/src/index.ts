import { canonicalJson, sha256Hex } from '@wr/contracts';

/**
 * LumReels adapter contract (from A0 design: `make --mode manual --json` -> `submit_scene` -> `render`).
 * A1 ships only the MOCK implementation; the real adapter is A4 (pinned LumReels SHA, LUMREELS_SKIP_UPDATE=1,
 * one heavy render per host). The engine is never modified.
 */
export interface LumReelsAdapter {
  readonly label: 'SIMULATED' | 'REAL';
  make(input: { title: string; aspect: '9:16' | '16:9' | '4:3' | '3:4' }): Promise<{ jobRef: string }>;
  submitScene(jobRef: string, scene: { beats: string[] }): Promise<void>;
  render(jobRef: string): Promise<{ bytes: Uint8Array; meta: Record<string, unknown> }>;
}

/** Writes a clearly labelled SIMULATED "render" (a JSON manifest, not a video). Deterministic for a given script. */
export class MockLumReels implements LumReelsAdapter {
  readonly label = 'SIMULATED' as const;
  private readonly jobs = new Map<string, { title: string; aspect: string; beats: string[] }>();
  async make(input: { title: string; aspect: '9:16' | '16:9' | '4:3' | '3:4' }) {
    const jobRef = `mock-${sha256Hex(canonicalJson(input)).slice(0, 12)}`;
    this.jobs.set(jobRef, { ...input, beats: [] });
    return { jobRef };
  }
  async submitScene(jobRef: string, scene: { beats: string[] }) {
    const j = this.jobs.get(jobRef);
    if (!j) throw new Error('unknown mock job');
    j.beats = scene.beats;
  }
  async render(jobRef: string) {
    const j = this.jobs.get(jobRef);
    if (!j) throw new Error('unknown mock job');
    const meta = { kind: 'SIMULATED_RENDER', notAVideo: true, engine: 'MockLumReels (A1)', title: j.title, aspect: j.aspect, sceneCount: j.beats.length, durationSec: 5 * Math.max(1, j.beats.length) };
    return { bytes: Buffer.from(JSON.stringify(meta, null, 2)), meta };
  }
}

/**
 * The A0 native probe renders are HISTORICAL evidence (silent draft, Windows, LumReels 355da733). A1 may cite their
 * hashes; it never claims them as A1 renders.
 */
export const A0_HISTORICAL_PROBES = [
  { name: 'out-9x16.mp4', sha256Prefix: '65bf1c24', note: 'A0 silent draft 5 s 1080x1920, NATIVE_LOCAL_VERIFIED (Windows), historical only' },
  { name: 'out-16x9.mp4', sha256Prefix: 'eb6e3233', note: 'A0 silent draft 3 s 1920x1080, historical only' },
] as const;

export type QaScenario = 'PASS' | 'FAIL' | 'UNKNOWN';
/**
 * Deterministic FIXTURE QA. Its PASS is scoped FIXTURE_ONLY and can never release a REAL render (gate enforces).
 * Strict render/lint/audio QA is deferred to A4 (F-08).
 */
export function fixtureQa(renderSha256: string, scenario: QaScenario = 'PASS') {
  return { verdict: scenario, scope: 'FIXTURE_ONLY' as const, checkedBy: 'deterministic-fixture' as const, evidenceRef: `fixture-qa:${renderSha256.slice(0, 16)}`, checks: ['artifact exists', 'hash verified', 'label SIMULATED'], notChecked: ['video streams', 'audio', 'lint', 'semantic review'] };
}

// ---- WR-01.A4 production core (engine contract is frozen in engine.ts; engine-lumreels.ts is the native adapter) ----
export type * from './engine.ts';
export * from './fsguard.ts';
export * from './proc.ts';
export * from './qa.ts';
export * from './fake-engine.ts';
export * from './agents.ts';
export * from './scene-compiler.ts';
export * from './scene-shots.ts';
export * from './scene-inputs.ts';
export * from './native-composition.ts';
export * from './authoring.ts';
export * from './code-capture.ts';
export * from './proof-probe.ts';
export * from './director-pack.ts';
export * from './creative-qa.ts';
export * from './agent-claude-cli.ts';
export * from './agent-antigravity-cli.ts';
export * from './creative-standards.ts';
export * from './scene.ts';

export * from './engine-lumreels.ts';
