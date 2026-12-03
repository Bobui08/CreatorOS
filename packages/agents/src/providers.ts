import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError, type AgentRole, type ErrorClass, type ProviderId, type TaskEnvelope, type Usage, ERROR_CLASSES } from '@wr/contracts';
import type { BillingMode } from '@wr/core';
import { runProcess, childEnv, type ProcResult } from './proc.ts';

export interface InvokeInput {
  task: TaskEnvelope;
  attemptDir: string;
  taskFile: string;
  /** Index of this provider's attempt for this task (0-based, durable: counted from the DB). */
  providerAttemptIndex: number;
  timeoutMs: number;
}
export interface InvokeOutcome {
  proc: ProcResult;
  errorClass: ErrorClass | null;
  usage: Usage;
  sessionId: string | null;
}

/** Provider adapter contract. Adapters never receive owner tokens, DB paths or publish credentials. */
export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly roles: readonly AgentRole[];
  readonly label: 'FIXTURE' | 'LIVE';
  billing(): BillingMode;
  ready(): { ok: true } | { ok: false; reason: string };
  invoke(i: InvokeInput): Promise<InvokeOutcome>;
}

const here = path.dirname(fileURLToPath(import.meta.url));
export const FAKE_AGENT = path.resolve(here, '..', 'fixtures', 'fake-agent.mjs');

function parseFixtureOutput(p: ProcResult): { errorClass: ErrorClass | null; usage: Usage } {
  let usage: Usage = { status: 'UNKNOWN', costUsd: null, tokens: null, reason: 'no usage reported' };
  for (const line of p.stdout.split(/\r?\n/).reverse()) {
    try {
      const o = JSON.parse(line);
      if (o && o.wrUsage) {
        usage = o.wrUsage;
        break;
      }
    } catch {
      /* not json */
    }
  }
  if (p.timedOut || p.hardDeadline) return { errorClass: p.timedOut ? 'TIMEOUT' : p.exitCode === 0 ? null : 'TIMEOUT', usage };
  if (p.exitCode === 0) return { errorClass: null, usage };
  for (const line of p.stderr.split(/\r?\n/)) {
    try {
      const o = JSON.parse(line);
      if (o && typeof o.wrError === 'string' && (ERROR_CLASSES as readonly string[]).includes(o.wrError)) return { errorClass: o.wrError as ErrorClass, usage };
    } catch {
      /* not json */
    }
  }
  return { errorClass: 'UNKNOWN', usage };
}

/**
 * FIXTURE provider: runs the local fake agent (no model, no network) with a behavior chosen by the durable per-provider
 * attempt index, so scenarios replay deterministically across process restarts. Labelled FIXTURE everywhere.
 */
export class FixtureProvider implements ProviderAdapter {
  readonly id: ProviderId;
  readonly roles: readonly AgentRole[];
  readonly label = 'FIXTURE' as const;
  private readonly behaviors: readonly string[];
  private readonly billingMode: BillingMode;
  private readonly pidfile: string | undefined;
  calls = 0;
  constructor(id: ProviderId, behaviors: readonly string[], opts: { roles?: readonly AgentRole[]; billing?: BillingMode; pidfile?: string } = {}) {
    this.id = id;
    this.behaviors = behaviors.length ? behaviors : ['success'];
    this.roles = opts.roles ?? ['research', 'script', 'scene', 'review', 'metadata'];
    this.billingMode = opts.billing ?? 'ELIGIBLE_SUBSCRIPTION';
    this.pidfile = opts.pidfile;
  }
  billing() {
    return this.billingMode;
  }
  ready() {
    return { ok: true as const };
  }
  async invoke(i: InvokeInput): Promise<InvokeOutcome> {
    this.calls++;
    const behavior = this.behaviors[Math.min(i.providerAttemptIndex, this.behaviors.length - 1)]!;
    const args = [FAKE_AGENT, behavior, i.taskFile];
    if (this.pidfile) args.push(this.pidfile);
    const proc = await runProcess(process.execPath, args, { cwd: i.attemptDir, env: childEnv(), timeoutMs: i.timeoutMs, hardDeadlineMs: 2000, pipeGraceMs: 1000 });
    const { errorClass, usage } = parseFixtureOutput(proc);
    return { proc, errorClass, usage, sessionId: null };
  }
}

/**
 * LIVE adapter skeleton (Claude / Antigravity / Codex). Hard-disabled in A1: ready() is false and invoke() throws, even
 * if misconfigured as eligible. Real invocation belongs to A4 after explicit owner authorization and verification.
 */
export class DisabledLiveAdapter implements ProviderAdapter {
  readonly id: ProviderId;
  readonly roles: readonly AgentRole[] = ['research', 'script', 'scene', 'review', 'metadata'];
  readonly label = 'LIVE' as const;
  constructor(id: ProviderId) {
    this.id = id;
  }
  billing(): BillingMode {
    return 'UNKNOWN';
  }
  ready() {
    return { ok: false as const, reason: 'LIVE_ADAPTER_DISABLED_UNTIL_A4' };
  }
  invoke(): Promise<InvokeOutcome> {
    throw new AppError('LIVE_DISABLED', `live ${this.id} adapter is disabled in A1`);
  }
}
