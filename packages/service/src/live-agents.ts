/**
 * A7: owner-approved LIVE creative agents for the ordinary production queue (CR-A7-01/03). The queue's SCRIPT stage sends
 * one exact input (prompt v2 + the channel's creative profile) to each provider in failover order: Claude Code CLI first,
 * Antigravity CLI second. A provider runs only with a single-use owner approval of its exact command digest; without one
 * it is recorded BLOCKED and the next provider is tried. No API keys, subscription login only, no repair calls.
 */
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { CreativeBundleSchema } from '@wr/contracts';
import {
  AntigravityCliCreativeAgent, CLAUDE_CLI_EFFORTS, CLAUDE_CLI_LIMITS, CLAUDE_CLI_MODELS, ClaudeCliCreativeAgent, agyCliDigest, agyCliGateProblems, claudeCliCommandLineChars, claudeCliDigest, claudeCliGateProblems,
  AUTHOR_EFFORTS, AUTHOR_LIMITS, AUTHOR_MODELS, authorDigest, authorGateProblems, moduleClosure, priorTree, probeProof, type AuthorConfig,
  probeClaudeAuth, readAgySettings, type AgyCliConfig, type ClaudeAuthStatus, type ClaudeCliConfig, type ClaudeCliEffort, type CreativeAgent,
} from '@wr/production';
import type { ProfessionalAuthor, ProofProbeFn } from './production-service.ts';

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
export function liveAgentConfigs(o: { home?: string; tmp?: string; env?: NodeJS.ProcessEnv; claudeModel?: string | null; claudeEffort?: string | null; claudeTimeoutSec?: string | number | null; claudeMaxOutputTokens?: string | number | null; agyModel?: string | null } = {}): LiveAgentConfigs {
  const model = o.claudeModel ?? 'claude-sonnet-5-5';
  if (!(CLAUDE_CLI_MODELS as readonly string[]).includes(model)) throw new Error(`--claude-model must be one of ${CLAUDE_CLI_MODELS.join(', ')} (got ${model})`);
  const effort = o.claudeEffort ?? undefined;
  if (effort !== undefined && !(CLAUDE_CLI_EFFORTS as readonly string[]).includes(effort)) throw new Error(`--claude-effort must be one of ${CLAUDE_CLI_EFFORTS.join(', ')} (got ${effort})`);
  const tsec = o.claudeTimeoutSec === undefined || o.claudeTimeoutSec === null ? CLAUDE_CLI_LIMITS.defaultTimeoutMs / 1000 : Number(o.claudeTimeoutSec);
  if (!Number.isInteger(tsec) || tsec < 60 || tsec * 1000 > CLAUDE_CLI_LIMITS.maxTimeoutMs) throw new Error(`--claude-timeout-sec must be a whole number of seconds from 60 to ${CLAUDE_CLI_LIMITS.maxTimeoutMs / 1000} (got ${o.claudeTimeoutSec})`);
  const mot = o.claudeMaxOutputTokens === undefined || o.claudeMaxOutputTokens === null ? undefined : Number(o.claudeMaxOutputTokens);
  if (mot !== undefined && !(Number.isInteger(mot) && mot >= CLAUDE_CLI_LIMITS.minOutputTokens && mot <= CLAUDE_CLI_LIMITS.maxOutputTokens)) throw new Error(`--claude-max-output-tokens must be a whole number from ${CLAUDE_CLI_LIMITS.minOutputTokens} to ${CLAUDE_CLI_LIMITS.maxOutputTokens} (got ${o.claudeMaxOutputTokens})`);
  const home = o.home ?? os.homedir();
  const tmp = o.tmp ?? os.tmpdir();
  const env = o.env ?? process.env;
  const win = process.platform === 'win32';
  const jsonSchema = JSON.stringify(z.toJSONSchema(CreativeBundleSchema, { unrepresentable: 'any', target: 'draft-7' }));
  return {
    claude: {
      exe: env.WR_CLAUDE_EXE ?? path.join(home, '.local', 'bin', win ? 'claude.exe' : 'claude'),
      model,
      ...(effort ? { effort: effort as ClaudeCliEffort } : {}),
      systemPrompt: 'You write short-video creative bundles. Reply with one JSON object that matches the given schema. Use only the facts provided; do not invent data, statistics or quotes.',
      jsonSchema,
      timeoutMs: tsec * 1000,
      // list-price cap checked by the CLI (subscription use is not billed per call): Opus costs 2x Sonnet per token and thinks more
      // a raised output cap (Professional Mode page) raises the list-price cap with it
      maxBudgetUsd: model === 'claude-opus-5-5' ? (mot && mot > 32_000 ? 4 : 2) : (mot && mot > 32_000 ? 1 : 0.5),
      ...(mot !== undefined ? { maxOutputTokens: mot } : {}),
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

// ---------------------------------------------------------------------------------------------------------------
// A7 quality-first: the Professional Mode authoring session and the proof probe (CLI: --author claude --approve-author <digest>)

const AUTHOR_MCP_SCRIPT = fileURLToPath(new URL('../../production/src/authoring-mcp.ts', import.meta.url));
export const DEFAULT_REFS_DIR = fileURLToPath(new URL('../../../.claude/skills/wr-professional-video-director/references/scenes', import.meta.url));

/** The exact authoring command. Defaults: Opus 5.5 at max effort, 60 min, 120 turns (quality first; every value is in the digest). */
export function authorConfigFor(o: { lumreels: string; model?: string | null; effort?: string | null; timeoutMin?: string | number | null; maxTurns?: string | number | null; prior?: string | null; home?: string; env?: NodeJS.ProcessEnv }): AuthorConfig {
  const model = (o.model ?? 'claude-opus-5-5') as AuthorConfig['model'];
  if (!(AUTHOR_MODELS as readonly string[]).includes(model)) throw new Error(`--author-model must be one of ${AUTHOR_MODELS.join(', ')} (got ${model})`);
  const effort = (o.effort ?? 'max') as AuthorConfig['effort'];
  if (!(AUTHOR_EFFORTS as readonly string[]).includes(effort)) throw new Error(`--author-effort must be one of ${AUTHOR_EFFORTS.join(', ')} (got ${effort})`);
  const min = Number(o.timeoutMin ?? 60);
  if (!Number.isInteger(min) || min * 60_000 < AUTHOR_LIMITS.minTimeoutMs || min * 60_000 > AUTHOR_LIMITS.maxTimeoutMs) throw new Error(`--author-timeout-min must be a whole number from ${AUTHOR_LIMITS.minTimeoutMs / 60_000} to ${AUTHOR_LIMITS.maxTimeoutMs / 60_000}`);
  const turns = Number(o.maxTurns ?? 120);
  if (!Number.isInteger(turns) || turns < AUTHOR_LIMITS.minTurns || turns > AUTHOR_LIMITS.maxTurns) throw new Error(`--author-max-turns must be a whole number from ${AUTHOR_LIMITS.minTurns} to ${AUTHOR_LIMITS.maxTurns}`);
  const home = o.home ?? os.homedir();
  const env = o.env ?? process.env;
  return {
    exe: env.WR_CLAUDE_EXE ?? path.join(home, '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude'),
    model,
    effort,
    timeoutMs: min * 60_000,
    maxTurns: turns,
    // list-price stop only (the subscription is not billed per call; EXTRA_COST = $0)
    maxBudgetUsd: model === 'claude-opus-5-5' ? 40 : model === 'claude-sonnet-5-5' ? 12 : 4,
    mcpNode: process.execPath,
    mcpScript: AUTHOR_MCP_SCRIPT,
    lumreelsDir: path.resolve(o.lumreels),
    consumedDir: path.join(home, '.wr-studio', 'author-consumed'),
    ...(o.prior ? { priorDir: path.resolve(o.prior) } : {}),
  };
}

export function professionalAuthor(cfg: AuthorConfig, approvalDigest: string | null, note: string, refsDir: string | null, nowIso: string): ProfessionalAuthor {
  if (approvalDigest && !note.trim()) throw new Error('--note "<owner wording>" is required with --approve-author');
  if (approvalDigest && !/^[0-9a-f]{64}$/.test(approvalDigest)) throw new Error('an approval must be a 64-char lowercase hex digest');
  return { config: cfg, approval: approvalDigest ? { digest: approvalDigest, approvedBy: 'owner', approvedAt: nowIso, note: note.slice(0, 300) } : null, refsDir, auth: () => probeClaudeAuth(cfg.exe) };
}

/** The real proof probe: the pinned engine's runtime and libs, an offline Chromium. */
export const lumreelsProofProbe = (lumreels: string): ProofProbeFn => (sceneDir, targets, beats) => probeProof(sceneDir, path.join(path.resolve(lumreels), 'engine'), targets, beats);

export { authorDigest, authorGateProblems, moduleClosure, priorTree, probeClaudeAuth };
