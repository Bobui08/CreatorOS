/**
 * A7: owner-approved LIVE creative agents for the ordinary production queue (CR-A7-01/03). The queue's SCRIPT stage sends
 * one exact input (prompt v2 + the channel's creative profile) to each provider in failover order: Claude Code CLI first,
 * Antigravity CLI second. A provider runs only with a single-use owner approval of its exact command digest; without one
 * it is recorded BLOCKED and the next provider is tried. No API keys, subscription login only, no repair calls.
 */
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { CreativeBundleSchema } from '@wr/contracts';
import {
  AntigravityCliCreativeAgent, CLAUDE_CLI_LIMITS, ClaudeCliCreativeAgent, agyCliDigest, agyCliGateProblems, claudeCliCommandLineChars, claudeCliDigest, claudeCliGateProblems,
  probeClaudeAuth, readAgySettings, type AgyCliConfig, type ClaudeAuthStatus, type ClaudeCliConfig, type CreativeAgent,
} from '@wr/production';

export const LIVE_PROVIDERS = ['claude', 'agy'] as const;
export type LiveProvider = (typeof LIVE_PROVIDERS)[number];
export interface LiveAgentConfigs { claude: ClaudeCliConfig; agy: AgyCliConfig }

export function parseLiveProviders(v: string): LiveProvider[] {
  const out = v.split(',').map((x) => x.trim()).filter(Boolean);
  const bad = out.filter((x) => !(LIVE_PROVIDERS as readonly string[]).includes(x));
  if (bad.length || !out.length) throw new Error(`--agents must list providers from ${LIVE_PROVIDERS.join(',')} (got ${v})`);
  return [...new Set(out)] as LiveProvider[];
}

/** The same commands the A6 Claude pilot and the A7 agy canary used (draft-7 schema: the CLI validators reject 2020-12). */
export function liveAgentConfigs(o: { home?: string; tmp?: string; env?: NodeJS.ProcessEnv; claudeModel?: string | null; agyModel?: string | null } = {}): LiveAgentConfigs {
  const home = o.home ?? os.homedir();
  const tmp = o.tmp ?? os.tmpdir();
  const env = o.env ?? process.env;
  const win = process.platform === 'win32';
  const jsonSchema = JSON.stringify(z.toJSONSchema(CreativeBundleSchema, { unrepresentable: 'any', target: 'draft-7' }));
  return {
    claude: {
      exe: env.WR_CLAUDE_EXE ?? path.join(home, '.local', 'bin', win ? 'claude.exe' : 'claude'),
      model: o.claudeModel ?? 'claude-sonnet-5-5',
      systemPrompt: 'You write short-video creative bundles. Reply with one JSON object that matches the given schema. Use only the facts provided; do not invent data, statistics or quotes.',
      jsonSchema,
      timeoutMs: CLAUDE_CLI_LIMITS.maxTimeoutMs,
      maxBudgetUsd: 0.5,
      scratchRoot: path.join(tmp, 'wr-claude-queue'),
      consumedDir: path.join(home, '.wr-studio', 'claude-canary-consumed'),
    },
    agy: {
      exe: env.WR_AGY_EXE ?? path.join(home, '.gemini', 'bin', win ? 'agy.exe' : 'agy'),
      model: o.agyModel ?? null,
      jsonSchema,
      timeoutMs: 180_000,
      scratchRoot: path.join(tmp, 'wr-agy-queue'),
      consumedDir: path.join(home, '.wr-studio', 'agy-consumed'),
      settingsPath: path.join(home, '.gemini', 'antigravity-cli', 'settings.json'),
    },
  };
}

export interface LiveAgentDeps { env?: NodeJS.ProcessEnv; claudeAuth?: () => ClaudeAuthStatus | null; agySettings?: (p: string) => string | null }

/** Dry run: the approval digest each provider would need for this exact input, and what still blocks it. No call is made. */
export function liveAgentPlan(input: string, providers: readonly LiveProvider[], c: LiveAgentConfigs, d: LiveAgentDeps = {}) {
  const env = d.env ?? process.env;
  return providers.map((p) => {
    if (p === 'claude') {
      const auth = (d.claudeAuth ?? (() => probeClaudeAuth(c.claude.exe)))();
      return {
        provider: 'claude-code-cli', flag: '--approve-claude', model: c.claude.model, approvalDigest: claudeCliDigest(c.claude, input),
        commandLineChars: claudeCliCommandLineChars(c.claude), auth: auth ? { loggedIn: auth.loggedIn, authMethod: auth.authMethod, subscriptionType: auth.subscriptionType } : null,
        gateProblemsWithoutApproval: claudeCliGateProblems(c.claude, input, null, 0, auth, env),
      };
    }
    const settings = (d.agySettings ?? readAgySettings)(c.agy.settingsPath);
    return {
      provider: 'antigravity-cli', flag: '--approve-agy', model: c.agy.model ?? 'CLI default', approvalDigest: agyCliDigest(c.agy, input, settings),
      commandLineChars: null, auth: null, gateProblemsWithoutApproval: agyCliGateProblems(c.agy, input, null, 0, settings, env),
    };
  });
}

/** The LIVE adapters in failover order. A provider without an approval is still listed, so the ledger records it BLOCKED. */
export function buildLiveAgents(providers: readonly LiveProvider[], approvals: Partial<Record<LiveProvider, string>>, note: string, c: LiveAgentConfigs, nowIso: string): Array<ClaudeCliCreativeAgent | AntigravityCliCreativeAgent> {
  if (Object.values(approvals).some(Boolean) && !note.trim()) throw new Error('--note "<owner wording>" is required with an approval');
  for (const k of Object.keys(approvals) as LiveProvider[]) if (approvals[k] && !providers.includes(k)) throw new Error(`approval given for ${k}, which is not in --agents`);
  for (const v of Object.values(approvals)) if (v && !/^[0-9a-f]{64}$/.test(v)) throw new Error('an approval must be a 64-char lowercase hex digest');
  const appr = (k: LiveProvider) => (approvals[k] ? { digest: approvals[k]!, approvedBy: 'owner' as const, approvedAt: nowIso, note: note.slice(0, 300) } : null);
  return providers.map((p) => (p === 'claude' ? new ClaudeCliCreativeAgent(c.claude, appr('claude')) : new AntigravityCliCreativeAgent(c.agy, appr('agy'))));
}
export type { CreativeAgent };
