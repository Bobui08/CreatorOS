/**
 * WR-01.A4 creative agent adapters (S3). LIVE adapters are disabled by default (refused before any call); A4 uses FIXTURE
 * and DEV_AGENT_AUTHORED inputs only. The per-input-digest ledger (1 call + 1 repair across providers, sticky refusal,
 * QUOTA/TRANSIENT failover only) lives in the production service and reuses `planner_strategy_calls`.
 */
import type { ProductionStage } from '@wr/contracts';

export interface AgentCapability {
  stages: ProductionStage[];
  maxInputChars: number;
  maxOutputChars: number;
}
export interface AgentHealth {
  available: boolean;
  reason: string | null;
}
export interface AgentInvokeResult {
  outcome: 'OK' | 'POLICY_REFUSAL' | 'QUOTA' | 'TRANSIENT';
  text: string;
  tokensIn: number | null;
  tokensOut: number | null;
}
export interface CreativeAgent {
  readonly id: string;
  readonly label: 'FIXTURE' | 'LIVE';
  capability(): AgentCapability;
  health(): Promise<AgentHealth>;
  invoke(input: string, caps: { maxOutputChars: number; signal?: AbortSignal }): Promise<AgentInvokeResult>;
  /** R1: LIVE agents are invoked only when this returns true (an owner approval of an exact command is held). */
  liveApproved?(): boolean;
}

/** Scripted FIXTURE agent: returns `output` (or scripted failures in order), counts calls. */
export class FixtureCreativeAgent implements CreativeAgent {
  readonly label = 'FIXTURE' as const;
  readonly id: string;
  calls = 0;
  private readonly script: Array<'OK' | 'INVALID' | 'POLICY_REFUSAL' | 'QUOTA' | 'TRANSIENT'>;
  private readonly output: () => string;
  private readonly available: boolean;
  private readonly delayMs: number;
  constructor(id: string, output: () => string, o: { script?: Array<'OK' | 'INVALID' | 'POLICY_REFUSAL' | 'QUOTA' | 'TRANSIENT'>; available?: boolean; delayMs?: number } = {}) {
    this.id = id;
    this.output = output;
    this.script = [...(o.script ?? [])];
    this.available = o.available ?? true;
    this.delayMs = o.delayMs ?? 0;
  }
  capability(): AgentCapability {
    return { stages: ['SCRIPT'], maxInputChars: 24_000, maxOutputChars: 24_000 };
  }
  async health(): Promise<AgentHealth> {
    return { available: this.available, reason: this.available ? null : 'FIXTURE agent marked unavailable' };
  }
  async invoke(_input: string): Promise<AgentInvokeResult> {
    this.calls++;
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    const step = this.script.shift() ?? 'OK';
    if (step === 'POLICY_REFUSAL' || step === 'QUOTA' || step === 'TRANSIENT') return { outcome: step, text: '', tokensIn: null, tokensOut: null };
    return { outcome: 'OK', text: step === 'INVALID' ? '{"schemaVersion":"wr.creative-bundle/1","title":7}' : this.output(), tokensIn: null, tokensOut: null };
  }
}
