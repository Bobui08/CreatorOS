/**
 * WR-01.A4.R1 (CR-A4-01) LIVE creative adapter for the official Claude Code CLI (`claude -p`), fail-closed.
 *
 * Nothing is spawned unless EVERY gate passes, each checked again right before the call:
 *  - an owner approval exists whose digest equals the digest of the EXACT argv + input that would run (single use);
 *  - auth is a first-party claude.ai subscription login (no API key or cloud provider in the environment);
 *  - no tools (`--tools ""`), no MCP (`--strict-mcp-config`), no slash commands or skills, no session persistence;
 *  - a short replacement system prompt (`--system-prompt`, so the default Claude Code prompt and project context are
 *    not sent; `--bare` is not used because it requires an API key);
 *  - a fresh EMPTY scratch directory as cwd and an allowlisted environment (minimalEnv: no keys, tokens or proxies);
 *  - input and output caps and a hard timeout with an owned process tree.
 * The cwd and env are hygiene, not an OS sandbox: the real tool boundary is the CLI's own `--tools ""`. The same-OS-user
 * limitation stands (the CLI can read the user's login to authenticate).
 * `--max-budget-usd` is passed but is only checked by the CLI after a call (observed in the A4 canary), so it is never
 * treated as a pre-dispatch limit.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { canonicalJson, sha256Hex } from '@wr/contracts';
import type { AgentCapability, AgentHealth, AgentInvokeResult, CreativeAgent } from './agents.ts';
import { minimalEnv, runOwned } from './proc.ts';

/**
 * maxInputChars was 12k (A4) and 20k (A6) while the input travelled in argv, bounded by the Windows command line (32,767
 * chars). A7 step 9: the input goes to the CLI on stdin (`-p` with no prompt argument), so the command line holds only the
 * fixed options and the input cap is the production SCRIPT cap (24k). The command line is still checked with a margin.
 */
export const CLAUDE_CLI_LIMITS = { maxInputChars: 24_000, maxOutputBytes: 24_000, maxTimeoutMs: 180_000, maxCommandLineChars: 30_000 } as const;
/** Upper bound of the Windows command line node builds for this argv (quotes escaped, backslashes may double). The input is not on it. */
export function claudeCliCommandLineChars(c: ClaudeCliConfig): number {
  return [c.exe, ...(c.exeArgs ?? []), ...claudeCliArgv(c)].reduce((n, a) => n + a.length + 3 + (a.match(/["\\]/g)?.length ?? 0), 0);
}
const FORBIDDEN_ENV = /^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|CLAUDE_CODE_USE_BEDROCK|CLAUDE_CODE_USE_VERTEX|CLAUDE_CODE_USE_FOUNDRY|AWS_BEARER_TOKEN_BEDROCK)$/i;

export interface ClaudeCliConfig {
  exe: string; // absolute path to claude(.exe)
  exeArgs?: string[]; // arguments placed before the CLI arguments (tests run a fake CLI through node); part of the digest
  model: string;
  systemPrompt: string;
  jsonSchema: string; // JSON Schema text for --json-schema
  timeoutMs: number;
  maxBudgetUsd: number; // post-hoc CLI check only
  scratchRoot: string; // a fresh empty dir is created under it per call
  /** Persistent single-use markers (outside the repo): `<digest>.consumed` is created exclusively before the spawn. */
  consumedDir: string;
}
export interface ClaudeCliApproval {
  digest: string; // claudeCliDigest(config, input)
  approvedBy: 'owner';
  approvedAt: string;
  note: string; // owner wording, verbatim
}
export interface ClaudeAuthStatus {
  loggedIn: boolean;
  authMethod: string | null;
  apiProvider: string | null;
  subscriptionType: string | null;
}
export interface ClaudeCliReceipt {
  provider: 'claude-code-cli';
  cliVersion: string | null;
  model: string;
  digest: string;
  inputSha256: string;
  inputChars: number;
  auth: { authMethod: string | null; apiProvider: string | null; subscriptionType: string | null };
  argv: string[]; // with the input replaced by <input sha256>
  startedAt: string;
  durationMs: number;
  exitCode: number | null;
  timedOut: boolean;
  outcome: AgentInvokeResult['outcome'] | 'INVALID_OUTPUT' | 'BLOCKED';
  reason: string;
  outputSha256: string | null;
  outputBytes: number;
  usage: { inputTokens: number | null; outputTokens: number | null; cacheCreationTokens: number | null; cacheReadTokens: number | null; listPriceUsd: number | null; costBasis: string | null };
  cliSubtype: string | null;
  /** last part of the CLI's stderr when the call did not return a usable envelope (home path redacted, <= 400 chars) */
  stderrTail?: string | null;
}

/**
 * The exact argv for one call (the prompt goes in on stdin, never in argv).
 * `--setting-sources project` (the cwd is an empty temp dir, so no project settings exist) keeps user/local settings
 * (hooks, env blocks, apiKeyHelper, plugins) out; `disableAllHooks` is set on top. The only tool is the CLI's own
 * structured-output tool. `--max-turns 4` (A7 01b2): with 2 turns, one failed schema validation inside the call ended it with
 * error_max_turns and no bundle (the single approved call was spent). 4 turns allow up to two in-call schema retries; spend
 * stays capped by --max-budget-usd. It is still one CLI process and one approval.
 */
export const CLAUDE_CLI_SETTINGS = '{"disableAllHooks":true}';
/** Turns inside the one CLI call: the structured-output answer plus up to two schema retries. */
export const CLAUDE_CLI_MAX_TURNS = 4;
/** The fixed CLI options. The input is never in argv: it is written to the CLI's stdin (`-p` reads the prompt from stdin). */
export function claudeCliArgv(c: ClaudeCliConfig): string[] {
  return [
    '-p',
    '--model', c.model,
    '--system-prompt', c.systemPrompt,
    '--tools', '',
    '--strict-mcp-config',
    '--setting-sources', 'project',
    '--settings', CLAUDE_CLI_SETTINGS,
    '--disable-slash-commands',
    '--no-session-persistence',
    '--max-turns', String(CLAUDE_CLI_MAX_TURNS),
    '--output-format', 'json',
    '--json-schema', c.jsonSchema,
    '--max-budget-usd', String(c.maxBudgetUsd),
  ];
}
const exeHashCache = new Map<string, string>();
/** sha256 of the executable file (cached per path/size/mtime); 'missing' when it cannot be read. */
export function claudeExeSha256(exe: string): string {
  try {
    const st = fs.statSync(exe);
    const k = `${path.resolve(exe)}|${st.size}|${st.mtimeMs}`;
    let h = exeHashCache.get(k);
    if (!h) {
      h = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
      exeHashCache.set(k, h);
    }
    return h;
  } catch {
    return 'missing';
  }
}
/** Digest the owner approves: resolved executable path + file sha256, the full argv, the sha256 of the stdin input, and the timeout. */
export function claudeCliDigest(c: ClaudeCliConfig, input: string): string {
  return sha256Hex(canonicalJson({ exe: path.resolve(c.exe).toLowerCase(), exeSha256: claudeExeSha256(c.exe), exeArgs: c.exeArgs ?? [], argv: claudeCliArgv(c), stdinSha256: sha256Hex(input), timeoutMs: c.timeoutMs }));
}
export const claudeCliConsumedMarker = (c: ClaudeCliConfig, digest: string) => path.join(c.consumedDir, `${digest}.consumed`);

/** Pure gate check (no I/O): returns the list of reasons the call must not run. Empty list = allowed. */
export function claudeCliGateProblems(c: ClaudeCliConfig, input: string, approval: ClaudeCliApproval | null, used: number, auth: ClaudeAuthStatus | null, env: NodeJS.ProcessEnv): string[] {
  const out: string[] = [];
  if (!approval) out.push('no owner approval for this exact command');
  else if (approval.approvedBy !== 'owner') out.push('approval is not from the owner');
  else if (approval.digest !== claudeCliDigest(c, input)) out.push('approved digest does not match the exact argv/input/timeout that would run');
  if (used >= 1) out.push('approval is single-use and was already consumed');
  if (/^\s*-/.test(input)) out.push('input must not start with "-" (it would be parsed as a CLI option)');
  if (input.length > CLAUDE_CLI_LIMITS.maxInputChars) out.push(`input ${input.length} chars > ${CLAUDE_CLI_LIMITS.maxInputChars}`);
  const cl = claudeCliCommandLineChars(c);
  if (cl > CLAUDE_CLI_LIMITS.maxCommandLineChars) out.push(`command line ~${cl} chars > ${CLAUDE_CLI_LIMITS.maxCommandLineChars}`);
  if (c.timeoutMs <= 0 || c.timeoutMs > CLAUDE_CLI_LIMITS.maxTimeoutMs) out.push(`timeout ${c.timeoutMs} ms outside (0, ${CLAUDE_CLI_LIMITS.maxTimeoutMs}]`);
  if (!path.isAbsolute(c.exe)) out.push('exe must be an absolute path');
  const argv = claudeCliArgv(c);
  const ti = argv.indexOf('--tools');
  if (ti < 0 || argv[ti + 1] !== '') out.push('tools must be empty');
  if (!auth) out.push('auth status unknown');
  else {
    if (!auth.loggedIn) out.push('not logged in');
    if (auth.authMethod !== 'claude.ai') out.push(`auth method must be a claude.ai subscription login (is ${auth.authMethod ?? 'unknown'})`);
    if (auth.apiProvider !== 'firstParty') out.push(`api provider must be firstParty (is ${auth.apiProvider ?? 'unknown'})`);
    if (!auth.subscriptionType) out.push('subscription type unknown');
  }
  for (const k of Object.keys(env)) if (FORBIDDEN_ENV.test(k) && env[k]) out.push(`environment has ${k} (API-billed or third-party path)`);
  return out;
}

/**
 * Zero-cost argv preflight: runs the exact argv with NO credentials (fresh empty HOME/USERPROFILE/APPDATA, no API-key
 * env), so the CLI parses and validates every option (e.g. --json-schema) but cannot make a billed call. Accepted argv
 * ends with a "Not logged in" JSON envelope; a rejected argv exits with an error on stderr.
 */
export function claudeCliArgvPreflight(c: ClaudeCliConfig, input: string): { ok: boolean; detail: string } {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-claude-preflight-'));
  try {
    const env: Record<string, string> = { HOME: empty, USERPROFILE: empty, APPDATA: empty, LOCALAPPDATA: empty, TEMP: empty, TMP: empty };
    for (const k of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT']) if (process.env[k]) env[k] = process.env[k]!;
    const r = spawnSync(c.exe, [...(c.exeArgs ?? []), ...claudeCliArgv(c)], { input, cwd: empty, env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
    let j: Record<string, unknown> | null = null;
    try { j = JSON.parse(r.stdout || '') as Record<string, unknown>; } catch { /* not an envelope */ }
    if (j && j.type === 'result' && (j.total_cost_usd === 0 || j.total_cost_usd === undefined)) return { ok: true, detail: `argv accepted (no credentials: ${String(j.result ?? j.subtype ?? '').slice(0, 80)})` };
    return { ok: false, detail: `argv rejected by the CLI (exit ${r.status}): ${redactTail(r.stderr || r.stdout || r.error?.message || '')}` };
  } finally {
    try { fs.rmSync(empty, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}
function redactTail(t: string): string {
  return t.split(os.homedir()).join('~').trim().slice(-400);
}

/** `claude auth status` (JSON). Only non-identifying fields are kept; the e-mail and org are discarded. */
export function probeClaudeAuth(exe: string): ClaudeAuthStatus | null {
  const r = spawnSync(exe, ['auth', 'status'], { encoding: 'utf8', windowsHide: true, timeout: 30_000, env: minimalEnv() });
  if (r.status !== 0 || !r.stdout) return null;
  try {
    const j = JSON.parse(r.stdout) as Record<string, unknown>;
    const s = (k: string) => (typeof j[k] === 'string' ? (j[k] as string) : null);
    return { loggedIn: j.loggedIn === true, authMethod: s('authMethod'), apiProvider: s('apiProvider'), subscriptionType: s('subscriptionType') };
  } catch {
    return null;
  }
}
export function claudeCliVersion(exe: string): string | null {
  const r = spawnSync(exe, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 30_000, env: minimalEnv() });
  return r.status === 0 ? r.stdout.trim().split(/\s+/)[0] ?? null : null;
}

/** Map the CLI's JSON result envelope to an adapter outcome. Never throws. */
export function parseClaudeCliEnvelope(stdout: string): { outcome: ClaudeCliReceipt['outcome']; text: string; reason: string; subtype: string | null; usage: ClaudeCliReceipt['usage'] } {
  const none = { inputTokens: null, outputTokens: null, cacheCreationTokens: null, cacheReadTokens: null, listPriceUsd: null, costBasis: null };
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(stdout) as Record<string, unknown>;
  } catch {
    return { outcome: 'INVALID_OUTPUT', text: '', reason: 'CLI output is not a JSON envelope', subtype: null, usage: none };
  }
  const mu = (j.modelUsage && typeof j.modelUsage === 'object' ? Object.values(j.modelUsage as Record<string, Record<string, unknown>>)[0] : undefined) ?? {};
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const usage = { inputTokens: num(mu.inputTokens), outputTokens: num(mu.outputTokens), cacheCreationTokens: num(mu.cacheCreationInputTokens), cacheReadTokens: num(mu.cacheReadInputTokens), listPriceUsd: num(j.total_cost_usd), costBasis: typeof mu.costBasis === 'string' ? mu.costBasis : null };
  const subtype = typeof j.subtype === 'string' ? j.subtype : null;
  const errs = Array.isArray(j.errors) ? j.errors.map(String).join('; ') : '';
  if (j.stop_reason === 'refusal') return { outcome: 'POLICY_REFUSAL', text: '', reason: 'model refusal', subtype, usage };
  if (j.is_error === true) {
    const msg = `${subtype ?? 'error'} ${errs}`.trim();
    if (/rate.?limit|quota|usage limit|overloaded|429/i.test(msg)) return { outcome: 'QUOTA', text: '', reason: msg.slice(0, 300), subtype, usage };
    return { outcome: 'TRANSIENT', text: '', reason: msg.slice(0, 300), subtype, usage };
  }
  const structured = j.structured_output;
  const text = structured !== undefined && structured !== null ? JSON.stringify(structured) : typeof j.result === 'string' ? j.result : '';
  if (!text) return { outcome: 'INVALID_OUTPUT', text: '', reason: 'no result text in the envelope', subtype, usage };
  return { outcome: 'OK', text, reason: 'ok', subtype, usage };
}

export class ClaudeCliCreativeAgent implements CreativeAgent {
  readonly label = 'LIVE' as const;
  readonly id = 'claude-code-cli';
  calls = 0;
  receipts: ClaudeCliReceipt[] = [];
  private readonly c: ClaudeCliConfig;
  private readonly approval: ClaudeCliApproval | null;
  private readonly authProbe: () => ClaudeAuthStatus | null;
  private readonly env: NodeJS.ProcessEnv;
  constructor(c: ClaudeCliConfig, approval: ClaudeCliApproval | null, o: { authProbe?: () => ClaudeAuthStatus | null; env?: NodeJS.ProcessEnv } = {}) {
    this.c = c;
    this.approval = approval;
    this.authProbe = o.authProbe ?? (() => probeClaudeAuth(c.exe));
    this.env = o.env ?? process.env;
  }
  liveApproved(): boolean {
    return this.approval !== null && this.approval.approvedBy === 'owner' && this.used() < 1;
  }
  /** calls made by this instance plus a persistent marker left by any earlier process for the same approved digest */
  private used(): number {
    return this.calls + (this.approval && fs.existsSync(claudeCliConsumedMarker(this.c, this.approval.digest)) ? 1 : 0);
  }
  capability(): AgentCapability {
    return { stages: ['SCRIPT'], maxInputChars: CLAUDE_CLI_LIMITS.maxInputChars, maxOutputChars: CLAUDE_CLI_LIMITS.maxOutputBytes };
  }
  /** Availability without an input: approval present, unused, auth OK. The exact-input digest is checked in invoke(). */
  async health(): Promise<AgentHealth> {
    if (!this.approval) return { available: false, reason: 'LIVE agent: no owner approval for an exact command' };
    if (this.used() >= 1) return { available: false, reason: 'LIVE agent: single-use approval already consumed' };
    const auth = this.authProbe();
    const p = claudeCliGateProblems(this.c, '', { ...this.approval, digest: claudeCliDigest(this.c, '') }, this.used(), auth, this.env).filter((x) => !x.startsWith('approved digest'));
    return p.length ? { available: false, reason: `LIVE agent blocked: ${p.join('; ')}` } : { available: true, reason: null };
  }
  async invoke(input: string, caps: { maxOutputChars: number; signal?: AbortSignal }): Promise<AgentInvokeResult> {
    const startedAt = new Date().toISOString();
    const auth = this.authProbe();
    const problems = claudeCliGateProblems(this.c, input, this.approval, this.used(), auth, this.env);
    if (caps.signal?.aborted) problems.push('cancelled before dispatch');
    const base = {
      provider: 'claude-code-cli' as const, cliVersion: null, model: this.c.model, digest: claudeCliDigest(this.c, input), inputSha256: sha256Hex(input), inputChars: input.length,
      auth: { authMethod: auth?.authMethod ?? null, apiProvider: auth?.apiProvider ?? null, subscriptionType: auth?.subscriptionType ?? null },
      argv: [...claudeCliArgv(this.c), `<stdin: input sha256 ${sha256Hex(input).slice(0, 16)}…>`],
      startedAt,
    };
    const noUsage = { inputTokens: null, outputTokens: null, cacheCreationTokens: null, cacheReadTokens: null, listPriceUsd: null, costBasis: null };
    const blocked = (why: string[]) => {
      this.receipts.push({ ...base, durationMs: 0, exitCode: null, timedOut: false, outcome: 'BLOCKED', reason: why.join('; ').slice(0, 500), outputSha256: null, outputBytes: 0, usage: noUsage, cliSubtype: null });
      return new Error(`LIVE agent refused before dispatch: ${why.join('; ')}`);
    };
    if (problems.length) throw blocked(problems);
    // Consumed BEFORE spawning, persistently and exclusively: a crash, timeout or a second process never re-enables it.
    try {
      fs.mkdirSync(this.c.consumedDir, { recursive: true });
      fs.writeFileSync(claudeCliConsumedMarker(this.c, base.digest), JSON.stringify({ digest: base.digest, inputSha256: base.inputSha256, consumedAt: startedAt, pid: process.pid }) + '\n', { flag: 'wx' });
    } catch (e) {
      throw blocked([(e as NodeJS.ErrnoException).code === 'EEXIST' ? 'approval is single-use and was already consumed (persistent marker)' : `cannot record the single-use marker: ${(e as Error).message}`]);
    }
    this.calls++;
    let cwd: string | null = null;
    let r: Awaited<ReturnType<typeof runOwned>['done']>;
    try {
      fs.mkdirSync(this.c.scratchRoot, { recursive: true });
      cwd = fs.mkdtempSync(path.join(this.c.scratchRoot, 'claude-cli-'));
      r = await runOwned(this.c.exe, [...(this.c.exeArgs ?? []), ...claudeCliArgv(this.c)], { stdin: input, cwd, env: minimalEnv(this.env), timeoutMs: this.c.timeoutMs, signal: caps.signal, maxTail: 64_000 }).done;
    } catch (e) {
      // the approval is spent: record a TRANSIENT receipt (never 'refused before dispatch') and fail over
      this.receipts.push({ ...base, durationMs: 0, exitCode: null, timedOut: false, outcome: 'TRANSIENT', reason: `dispatch failed after the approval was consumed: ${(e as Error).message}`.slice(0, 500), outputSha256: null, outputBytes: 0, usage: noUsage, cliSubtype: null });
      if (cwd) {
        try { fs.rmSync(cwd, { recursive: true, force: true }); } catch { /* best effort */ }
      }
      return { outcome: 'TRANSIENT', text: '', tokensIn: null, tokensOut: null };
    }
    const truncated = r.stdout.length >= 64_000;
    const env = truncated ? { outcome: 'INVALID_OUTPUT' as const, text: '', reason: 'CLI output exceeded the capture cap', subtype: null, usage: { inputTokens: null, outputTokens: null, cacheCreationTokens: null, cacheReadTokens: null, listPriceUsd: null, costBasis: null } } : parseClaudeCliEnvelope(r.stdout);
    let outcome = r.timedOut || r.cancelled ? ('TRANSIENT' as const) : env.outcome;
    let text = env.text;
    const cap = Math.min(caps.maxOutputChars, CLAUDE_CLI_LIMITS.maxOutputBytes);
    if (outcome === 'OK' && Buffer.byteLength(text, 'utf8') > cap) {
      outcome = 'INVALID_OUTPUT';
      text = '';
    }
    this.receipts.push({
      ...base, cliVersion: claudeCliVersion(this.c.exe), durationMs: r.wallMs, exitCode: r.exitCode, timedOut: r.timedOut, outcome,
      reason: r.timedOut ? 'timeout (process tree killed)' : r.cancelled ? 'cancelled' : outcome === 'INVALID_OUTPUT' && env.outcome === 'OK' ? `output over ${cap} bytes` : env.reason,
      outputSha256: text ? sha256Hex(text) : null, outputBytes: Buffer.byteLength(text, 'utf8'), usage: env.usage, cliSubtype: env.subtype,
      stderrTail: outcome === 'OK' ? null : redactTail(r.stderr) || null,
    });
    try {
      fs.rmSync(cwd!, { recursive: true, force: true });
    } catch {
      /* scratch cleanup is best effort */
    }
    // INVALID_OUTPUT is reported to the ledger as OK-with-unparseable text so it records INVALID_OUTPUT; no repair is made for LIVE.
    if (outcome === 'INVALID_OUTPUT') return { outcome: 'OK', text: text || '<invalid>', tokensIn: env.usage.inputTokens, tokensOut: env.usage.outputTokens };
    return { outcome: outcome === 'BLOCKED' ? 'TRANSIENT' : outcome, text, tokensIn: env.usage.inputTokens, tokensOut: env.usage.outputTokens };
  }
}
