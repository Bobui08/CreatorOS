/**
 * WR-01.A4.R1 Claude Code CLI canary (CR-A4-01).
 *
 *   node scripts/r1-claude-canary.ts                      dry run: prints the exact command, limits and approval digest; no call
 *   node scripts/r1-claude-canary.ts --approve <digest> --note "<owner wording>" --out <dir>
 *                                                          one call through ClaudeCliCreativeAgent (single use), receipt to <dir>
 *
 * The brief is built only from the verified V2 facts (claims + source titles; no URLs, no raw web text).
 * Billing must be the logged-in claude.ai subscription: API-key / cloud-provider env vars are refused by the adapter.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { CreativeBundleSchema, canonicalJson, sha256Hex } from '@wr/contracts';
import { CLAUDE_CLI_LIMITS, ClaudeCliCreativeAgent, claudeCliArgv, claudeCliArgvPreflight, claudeCliDigest, claudeCliGateProblems, claudeCliVersion, probeClaudeAuth, type ClaudeCliConfig } from '@wr/production';

// zod is a dependency of @wr/contracts, not of the repo root
const { z } = (await import(pathToFileURL(createRequire(path.join(import.meta.dirname, '../packages/contracts/package.json')).resolve('zod')).href)) as typeof import('zod');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] ?? null : null; };
const root = path.resolve(import.meta.dirname, '..');
const v2 = path.join(root, 'tests/production/pilot/clipboard-history-v2');
const bundle = JSON.parse(fs.readFileSync(path.join(v2, 'creative-bundle.json'), 'utf8'));
const prov = JSON.parse(fs.readFileSync(path.join(v2, 'provenance.json'), 'utf8'));

const input = canonicalJson({
  promptVersion: 'r1-canary-prompt/1',
  task: 'Write a wr.creative-bundle/1 JSON for a 30-60 s 9:16 en-US short about Windows clipboard history (Win+V). Use ONLY the facts below; every ESSENTIAL claim must cite their sourceIds. No screen recording exists: claimsDemonstration must be false and any panel shown is an illustration with an on-screen label. Hook must land within 0-3 s. No viral or performance promises.',
  facts: bundle.claims.map((c: { id: string; text: string; sourceIds: string[] }) => ({ id: c.id, text: c.text, sourceIds: c.sourceIds })),
  sources: prov.sources.map((s: { id: string; title: string; accessed: string }) => ({ id: s.id, title: s.title, accessed: s.accessed })),
  allowedAssets: bundle.assets.map((a: { id: string; kind: string; receiptId: string | null }) => ({ id: a.id, kind: a.kind, receiptId: a.receiptId })),
  format: { aspect: '9:16', width: 1080, height: 1920, fps: 30, targetSec: [30, 60] },
  brandStyle: 'clear, practical, friendly; no hype',
});

const exe = process.env.WR_CLAUDE_EXE ?? path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');
const jsonSchema = JSON.stringify(z.toJSONSchema(CreativeBundleSchema, { unrepresentable: 'any', target: 'draft-7' }) /* the CLI validator rejects the 2020-12 $schema (canary 1 failed on it) */);
const cfg: ClaudeCliConfig = {
  exe,
  model: arg('--model') ?? 'claude-sonnet-5-5',
  systemPrompt: 'You write short-video creative bundles. Reply with one JSON object that matches the given schema. Use only the facts provided; do not invent data, statistics or quotes.',
  jsonSchema,
  timeoutMs: CLAUDE_CLI_LIMITS.maxTimeoutMs,
  maxBudgetUsd: 0.5,
  scratchRoot: path.join(os.tmpdir(), 'wr-claude-canary'),
  // persistent single-use markers, outside the repo: one dispatch per approved digest, across processes
  consumedDir: path.join(os.homedir(), '.wr-studio', 'claude-canary-consumed'),
};
const digest = claudeCliDigest(cfg, input);
const auth = fs.existsSync(exe) ? probeClaudeAuth(exe) : null;
const argv = claudeCliArgv(cfg, input);
const shown = argv.map((a, i) => (argv[i - 1] === '-p' ? `<brief ${a.length} chars sha256 ${sha256Hex(a).slice(0, 16)}…>` : argv[i - 1] === '--json-schema' ? `<schema ${a.length} chars sha256 ${sha256Hex(a).slice(0, 16)}…>` : argv[i - 1] === '--system-prompt' ? JSON.stringify(a) : a === '' ? '""' : a));
const plan = {
  exe: exe.replace(os.homedir(), '~'), version: fs.existsSync(exe) ? claudeCliVersion(exe) : null,
  argv: shown,
  model: cfg.model,
  auth: auth ? { loggedIn: auth.loggedIn, authMethod: auth.authMethod, apiProvider: auth.apiProvider, subscriptionType: auth.subscriptionType } : null,
  billing: 'existing claude.ai subscription quota (no API key, no extra usage); --max-budget-usd is a post-hoc cap only',
  tools: 'none (--tools "" --strict-mcp-config --disable-slash-commands)',
  cwd: 'fresh empty temp dir, deleted after the call; minimal env allowlist',
  limits: { inputChars: input.length, maxInputChars: CLAUDE_CLI_LIMITS.maxInputChars, maxOutputBytes: CLAUDE_CLI_LIMITS.maxOutputBytes, timeoutMs: cfg.timeoutMs, maxTurns: 2, calls: 1, repairs: 0 },
  inputSha256: sha256Hex(input),
  approvalDigest: digest,
  gateProblemsWithoutApproval: claudeCliGateProblems(cfg, input, null, 0, auth, process.env),
  argvPreflight: fs.existsSync(exe) ? claudeCliArgvPreflight(cfg, input) : { ok: false, detail: 'claude executable not found' },
};

const approve = arg('--approve');
if (!approve) {
  console.log(JSON.stringify(plan, null, 2));
  if (process.argv.includes('--write-brief')) {
    const out = arg('--write-brief')!;
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'canary_brief.json'), input);
    fs.writeFileSync(path.join(out, 'canary_plan.json'), JSON.stringify(plan, null, 2) + '\n');
  }
  console.log('\nDRY RUN: no call made. Dispatch needs the owner to approve this exact digest.');
  process.exit(0);
}
const note = arg('--note');
const outDir = arg('--out');
if (!note || !outDir) { console.error('--note "<owner wording>" and --out <dir> are required'); process.exit(2); }
if (fs.existsSync(path.join(outDir, 'canary_receipt.json'))) { console.error(`${outDir} already holds a canary receipt; evidence is never overwritten. Use a new --out dir.`); process.exit(5); }
if (!plan.argvPreflight.ok) { console.error(`argv preflight failed, nothing dispatched and the approval is NOT consumed: ${plan.argvPreflight.detail}`); process.exit(4); }
if (approve !== digest) { console.error(`approval digest ${approve} does not match the current command ${digest}; nothing dispatched`); process.exit(3); }
const agent = new ClaudeCliCreativeAgent(cfg, { digest: approve, approvedBy: 'owner', approvedAt: new Date().toISOString(), note }, {});
fs.mkdirSync(outDir, { recursive: true });
let text = '';
let outcome = 'BLOCKED';
try {
  const r = await agent.invoke(input, { maxOutputChars: CLAUDE_CLI_LIMITS.maxOutputBytes });
  outcome = r.outcome;
  text = r.text;
} catch (e) {
  console.error(`refused before dispatch: ${(e as Error).message}`);
}
const parsed = text && text !== '<invalid>' ? CreativeBundleSchema.safeParse((() => { try { return JSON.parse(text); } catch { return null; } })()) : null;
const result = {
  plan, outcome, calls: agent.calls, receipt: agent.receipts.at(-1) ?? null,
  bundleValid: parsed?.success ?? false,
  bundleIssues: parsed && !parsed.success ? parsed.error.issues.slice(0, 20).map((i) => `${i.path.join('.')}: ${i.message}`) : [],
};
fs.writeFileSync(path.join(outDir, 'canary_receipt.json'), JSON.stringify(result, null, 2) + '\n');
if (parsed?.success) fs.writeFileSync(path.join(outDir, 'canary_bundle.json'), JSON.stringify(parsed.data, null, 2) + '\n');
console.log(JSON.stringify({ outcome, calls: agent.calls, bundleValid: result.bundleValid, usage: result.receipt?.usage ?? null }, null, 2));
