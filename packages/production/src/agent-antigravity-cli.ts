/**
 * WR-01.A6 fallback creative agent: the Antigravity CLI (`agy`) in headless print mode, signed in with the owner's own
 * Google account (free individual plan; owner change 2026-12-07: Antigravity first, Codex second). Same gates as the
 * Claude CLI adapter (REUSE): owner approval of an exact digest, single-use persistent marker, no tools, fresh empty
 * cwd, minimal env, timeout with process-tree kill, capped output, redacted stderr tail. Antigravity has no "no tools"
 * flag, so the adapter refuses to run unless the user settings deny every tool action and keep paid credits off.
 * Sources: research/ANTIGRAVITY.md (headless page re-checked 2026-12-07).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson, sha256Hex } from '@wr/contracts';
import type { AgentCapability, AgentHealth, AgentInvokeResult, CreativeAgent } from './agents.ts';
import { minimalEnv, redactLogTail, runOwned } from './proc.ts';

export const AGY_CLI_LIMITS = { maxInputChars: 20_000, maxOutputBytes: 24_000, maxTimeoutMs: 180_000, printTimeoutSec: 170, maxCommandLineChars: 30_000 } as const;
/** Every tool action the permissions page lists; each must be denied with `<action>(*)`. */
export const AGY_TOOL_ACTIONS = ['command', 'unsandboxed', 'read_file', 'write_file', 'read_url', 'execute_url', 'download_url', 'mcp'] as const;
const AGY_FORBIDDEN_ENV = /^(GEMINI_API_KEY|GOOGLE_API_KEY|GOOGLE_GEMINI_BASE_URL|AGY_ADC_AUTH|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_CLOUD_PROJECT|GOOGLE_CLOUD_LOCATION|GOOGLE_CLOUD_QUOTA_PROJECT|GOOGLE_GENAI_USE_VERTEXAI|GOOGLE_GENAI_USE_ENTERPRISE)$/i;

export interface AgyCliConfig {
  exe: string; // absolute path to agy(.exe)
  exeArgs?: string[]; // tests only: a script run by `exe` (node) that stands in for agy
  model: string | null; // null = the CLI default
  jsonSchema: string; // written into the fresh cwd as schema.json for each call
  timeoutMs: number;
  scratchRoot: string;
  consumedDir: string;
  settingsPath: string; // ~/.gemini/antigravity-cli/settings.json
}
export interface AgyCliApproval { digest: string; approvedBy: 'owner'; approvedAt: string; note: string }
export interface AgyCliReceipt {
  provider: 'antigravity-cli';
  model: string | null;
  digest: string;
  inputSha256: string;
  inputChars: number;
  settingsSha256: string | null;
  startedAt: string;
  durationMs: number;
  exitCode: number | null;
  timedOut: boolean;
  outcome: 'OK' | 'QUOTA' | 'TRANSIENT' | 'POLICY_REFUSAL' | 'POLICY_VIOLATION' | 'INVALID_OUTPUT' | 'BLOCKED';
  reason: string;
  status: string | null;
  outputSha256: string | null;
  outputBytes: number;
  usage: { inputTokens: number | null; outputTokens: number | null; thinkingTokens: number | null; cacheReadTokens: number | null };
  stderrTail?: string | null;
}

const SCHEMA_FILE = 'schema.json';
/** Exact argv. The schema is a file in the fresh cwd (relative path, so the argv is the same for every call). */
export function agyCliArgv(c: AgyCliConfig, input: string): string[] {
  return ['-p', input, '--output-format', 'json', '--json-schema', SCHEMA_FILE, '--print-timeout', `${AGY_CLI_LIMITS.printTimeoutSec}s`, '--disable-slash-commands', '--sandbox', ...(c.model ? ['--model', c.model] : [])];
}
export function agyCommandLineChars(c: AgyCliConfig, input: string): number {
  return [c.exe, ...(c.exeArgs ?? []), ...agyCliArgv(c, input)].reduce((n, a) => n + a.length + 3 + (a.match(/["\\]/g)?.length ?? 0), 0);
}
function fileSha(p: string): string {
  try { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); } catch { return 'missing'; }
}
export function readAgySettings(p: string): string | null {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}
/** Digest the owner approves: exe + its sha256, full argv, schema text, timeout and the settings file bytes (a later settings change voids it). */
export function agyCliDigest(c: AgyCliConfig, input: string, settingsText: string | null): string {
  return sha256Hex(canonicalJson({ exe: path.resolve(c.exe).toLowerCase(), exeSha256: fileSha(c.exe), exeArgs: c.exeArgs ?? [], argv: agyCliArgv(c, input), schemaSha256: sha256Hex(c.jsonSchema), timeoutMs: c.timeoutMs, settingsSha256: settingsText === null ? null : sha256Hex(settingsText) }));
}
export const agyConsumedMarker = (c: AgyCliConfig, digest: string) => path.join(c.consumedDir, `agy-${digest}.consumed`);

/** The user settings must keep paid credits and API-key providers off and deny every tool action (no "no tools" flag exists). */
export function agySettingsProblems(text: string | null): string[] {
  if (text === null) return ['settings.json missing: create it with useG1Credits false and a deny rule for every tool action'];
  let j: Record<string, unknown>;
  try { j = JSON.parse(text.replace(/^﻿/, '')) as Record<string, unknown>; } catch { return ['settings.json is not valid JSON']; }
  const out: string[] = [];
  if (j.useG1Credits !== false) out.push('useG1Credits must be false (no paid AI credits after the plan quota)');
  if (j.modelProvider) out.push(`modelProvider must be empty (is ${String(j.modelProvider)}): API-key routes are paid`);
  if ('gcp' in j) out.push('a gcp block is set (Cloud billing route)');
  if (j.toolPermission === 'always-proceed') out.push('toolPermission always-proceed is not allowed');
  const deny = new Set((((j.permissions as Record<string, unknown> | undefined)?.deny as unknown[]) ?? []).map(String));
  const missing = AGY_TOOL_ACTIONS.filter((a) => !deny.has(`${a}(*)`));
  if (missing.length) out.push(`permissions.deny lacks ${missing.map((a) => `${a}(*)`).join(', ')}`);
  return out;
}

export function agyCliGateProblems(c: AgyCliConfig, input: string, approval: AgyCliApproval | null, used: number, settingsText: string | null, env: NodeJS.ProcessEnv): string[] {
  const out: string[] = [];
  if (!approval) out.push('no owner approval for this exact command');
  else if (approval.approvedBy !== 'owner') out.push('approval is not from the owner');
  else if (approval.digest !== agyCliDigest(c, input, settingsText)) out.push('approved digest does not match the exact argv/input/schema/settings that would run');
  if (used >= 1) out.push('approval is single-use and was already consumed');
  if (/^\s*-/.test(input)) out.push('input must not start with "-" (it would be parsed as a CLI option)');
  if (input.length > AGY_CLI_LIMITS.maxInputChars) out.push(`input ${input.length} chars > ${AGY_CLI_LIMITS.maxInputChars}`);
  const cl = agyCommandLineChars(c, input);
  if (cl > AGY_CLI_LIMITS.maxCommandLineChars) out.push(`command line ~${cl} chars > ${AGY_CLI_LIMITS.maxCommandLineChars}`);
  if (c.timeoutMs <= 0 || c.timeoutMs > AGY_CLI_LIMITS.maxTimeoutMs) out.push(`timeout ${c.timeoutMs} ms outside (0, ${AGY_CLI_LIMITS.maxTimeoutMs}]`);
  if (c.timeoutMs <= AGY_CLI_LIMITS.printTimeoutSec * 1000) out.push('the hard kill must come after --print-timeout');
  if (!path.isAbsolute(c.exe)) out.push('exe must be an absolute path');
  for (const k of Object.keys(env)) if (AGY_FORBIDDEN_ENV.test(k) && env[k]) out.push(`environment has ${k} (API-key or Cloud billing path)`);
  out.push(...agySettingsProblems(settingsText));
  return out;
}

/** Parse the print-mode JSON envelope. Any tool activity or permission notice on stderr is a policy violation. */
export function parseAgyEnvelope(stdout: string, stderr: string): { outcome: AgyCliReceipt['outcome']; text: string; reason: string; status: string | null; usage: AgyCliReceipt['usage'] } {
  const none = { inputTokens: null, outputTokens: null, thinkingTokens: null, cacheReadTokens: null };
  if (/soft[- ]?denied|permission (request|denied|required)|tool .{0,40}(denied|blocked)|requires approval/i.test(stderr)) return { outcome: 'POLICY_VIOLATION', text: '', reason: 'the agent tried to use a tool (stderr permission notice): result rejected', status: null, usage: none };
  let j: Record<string, unknown>;
  try { j = JSON.parse(stdout.trim().split(/\r?\n/).filter(Boolean).at(-1) ?? '') as Record<string, unknown>; } catch {
    const msg = `${stdout} ${stderr}`;
    if (/quota|exhaust|RESOURCE_EXHAUSTED|rate.?limit|429|usage limit/i.test(msg)) return { outcome: 'QUOTA', text: '', reason: 'quota message without an envelope', status: null, usage: none };
    return { outcome: 'INVALID_OUTPUT', text: '', reason: 'CLI output is not a JSON envelope', status: null, usage: none };
  }
  const u = (j.usage ?? {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const usage = { inputTokens: num(u.input_tokens), outputTokens: num(u.output_tokens), thinkingTokens: num(u.thinking_tokens), cacheReadTokens: num(u.cache_read_tokens) };
  const status = typeof j.status === 'string' ? j.status : null;
  if (status !== 'SUCCESS') {
    const msg = `${status ?? 'NO_STATUS'} ${typeof j.error === 'string' ? j.error : ''}`.trim();
    if (/quota|exhaust|RESOURCE_EXHAUSTED|rate.?limit|429|usage limit/i.test(msg)) return { outcome: 'QUOTA', text: '', reason: msg.slice(0, 300), status, usage };
    if (/refus|safety|policy|blocked/i.test(msg)) return { outcome: 'POLICY_REFUSAL', text: '', reason: msg.slice(0, 300), status, usage };
    return { outcome: 'TRANSIENT', text: '', reason: msg.slice(0, 300), status, usage };
  }
  const so = j.structured_output;
  if (so === undefined || so === null || typeof so !== 'object') return { outcome: 'INVALID_OUTPUT', text: '', reason: 'no structured_output in a SUCCESS envelope', status, usage };
  return { outcome: 'OK', text: JSON.stringify(so), reason: 'ok', status, usage };
}

export class AntigravityCliCreativeAgent implements CreativeAgent {
  readonly label = 'LIVE' as const;
  readonly id = 'antigravity-cli';
  calls = 0;
  receipts: AgyCliReceipt[] = [];
  private readonly c: AgyCliConfig;
  private readonly approval: AgyCliApproval | null;
  private readonly env: NodeJS.ProcessEnv;
  constructor(c: AgyCliConfig, approval: AgyCliApproval | null, env: NodeJS.ProcessEnv = process.env) {
    this.c = c;
    this.approval = approval;
    this.env = env;
  }
  liveApproved(): boolean {
    return this.approval !== null && this.approval.approvedBy === 'owner' && this.used() < 1;
  }
  private used(): number {
    return this.calls + (this.approval && fs.existsSync(agyConsumedMarker(this.c, this.approval.digest)) ? 1 : 0);
  }
  capability(): AgentCapability {
    return { stages: ['SCRIPT'], maxInputChars: AGY_CLI_LIMITS.maxInputChars, maxOutputChars: AGY_CLI_LIMITS.maxOutputBytes };
  }
  async health(): Promise<AgentHealth> {
    if (!this.approval) return { available: false, reason: 'LIVE agent: no owner approval for an exact command' };
    if (this.used() >= 1) return { available: false, reason: 'LIVE agent: single-use approval already consumed' };
    const s = readAgySettings(this.c.settingsPath);
    const p = agyCliGateProblems(this.c, '', { ...this.approval, digest: agyCliDigest(this.c, '', s) }, this.used(), s, this.env);
    return p.length ? { available: false, reason: `LIVE agent blocked: ${p.join('; ')}` } : { available: true, reason: null };
  }
  async invoke(input: string, caps: { maxOutputChars: number; signal?: AbortSignal }): Promise<AgentInvokeResult> {
    const startedAt = new Date().toISOString();
    const settings = readAgySettings(this.c.settingsPath);
    const problems = agyCliGateProblems(this.c, input, this.approval, this.used(), settings, this.env);
    if (caps.signal?.aborted) problems.push('cancelled before dispatch');
    const base = { provider: 'antigravity-cli' as const, model: this.c.model, digest: agyCliDigest(this.c, input, settings), inputSha256: sha256Hex(input), inputChars: input.length, settingsSha256: settings === null ? null : sha256Hex(settings), startedAt };
    const none = { inputTokens: null, outputTokens: null, thinkingTokens: null, cacheReadTokens: null };
    if (problems.length) {
      this.receipts.push({ ...base, durationMs: 0, exitCode: null, timedOut: false, outcome: 'BLOCKED', reason: problems.join('; ').slice(0, 500), status: null, outputSha256: null, outputBytes: 0, usage: none });
      throw new Error(`LIVE agent refused before dispatch: ${problems.join('; ')}`);
    }
    try {
      fs.mkdirSync(this.c.consumedDir, { recursive: true });
      fs.writeFileSync(agyConsumedMarker(this.c, base.digest), JSON.stringify({ digest: base.digest, inputSha256: base.inputSha256, consumedAt: startedAt, pid: process.pid }) + '\n', { flag: 'wx' });
    } catch (e) {
      const why = (e as NodeJS.ErrnoException).code === 'EEXIST' ? 'approval is single-use and was already consumed (persistent marker)' : `cannot record the single-use marker: ${(e as Error).message}`;
      this.receipts.push({ ...base, durationMs: 0, exitCode: null, timedOut: false, outcome: 'BLOCKED', reason: why, status: null, outputSha256: null, outputBytes: 0, usage: none });
      throw new Error(`LIVE agent refused before dispatch: ${why}`);
    }
    this.calls++;
    let cwd: string | null = null;
    try {
      fs.mkdirSync(this.c.scratchRoot, { recursive: true });
      cwd = fs.mkdtempSync(path.join(this.c.scratchRoot, 'agy-'));
      fs.writeFileSync(path.join(cwd, SCHEMA_FILE), this.c.jsonSchema);
      const r = await runOwned(this.c.exe, [...(this.c.exeArgs ?? []), ...agyCliArgv(this.c, input)], { cwd, env: minimalEnv(this.env), timeoutMs: this.c.timeoutMs, signal: caps.signal, maxTail: 64_000 }).done;
      const env = r.stdout.length >= 64_000 ? { outcome: 'INVALID_OUTPUT' as const, text: '', reason: 'CLI output exceeded the capture cap', status: null, usage: none } : parseAgyEnvelope(r.stdout, r.stderr);
      let outcome: AgyCliReceipt['outcome'] = r.timedOut || r.cancelled ? 'TRANSIENT' : env.outcome;
      let text = env.text;
      const cap = Math.min(caps.maxOutputChars, AGY_CLI_LIMITS.maxOutputBytes);
      if (outcome === 'OK' && Buffer.byteLength(text, 'utf8') > cap) { outcome = 'INVALID_OUTPUT'; text = ''; }
      this.receipts.push({
        ...base, durationMs: r.wallMs, exitCode: r.exitCode, timedOut: r.timedOut, outcome, status: env.status,
        reason: r.timedOut ? 'timeout (process tree killed)' : r.cancelled ? 'cancelled' : env.reason,
        outputSha256: text ? sha256Hex(text) : null, outputBytes: Buffer.byteLength(text, 'utf8'), usage: env.usage,
        stderrTail: outcome === 'OK' ? null : redactLogTail(r.stderr).slice(-400) || null,
      });
      if (outcome === 'INVALID_OUTPUT' || outcome === 'POLICY_VIOLATION') return { outcome: 'OK', text: '<invalid>', tokensIn: env.usage.inputTokens, tokensOut: env.usage.outputTokens };
      return { outcome: outcome === 'BLOCKED' ? 'TRANSIENT' : outcome, text, tokensIn: env.usage.inputTokens, tokensOut: env.usage.outputTokens };
    } catch (e) {
      this.receipts.push({ ...base, durationMs: 0, exitCode: null, timedOut: false, outcome: 'TRANSIENT', reason: `dispatch failed after the approval was consumed: ${(e as Error).message}`.slice(0, 500), status: null, outputSha256: null, outputBytes: 0, usage: none });
      return { outcome: 'TRANSIENT', text: '', tokensIn: null, tokensOut: null };
    } finally {
      if (cwd) try { fs.rmSync(cwd, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  }
}
