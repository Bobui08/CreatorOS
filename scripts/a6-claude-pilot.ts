/**
 * WR-01.A6 S6 native pilot: ONE owner-approved Claude Code CLI call that writes a wr.creative-bundle/1 (with per-beat
 * `layout`) from a pilot's verified facts. Same adapter, gates and single-use markers as the A4/A5 canary.
 *
 *   node scripts/a6-claude-pilot.ts [--pilot <dir>] [--capture <demo capture dir>]
 *                                                          dry run: exact command, limits and approval digest; no call
 * A6 V2: a pilot dir with brief.json (promptVersion a6-pilot-prompt/2: beat shots, real demo) also needs --capture; the
 * recorded run is summarised into the input and the returned bundle is compiled with it. Pilots without brief.json keep
 * the V1 input exactly.
 * A6 V2 focused revision (ONE, authorized by the A6 GO): add --revise <previous out dir>. The input is the previous
 * bundle plus the problems found deterministically (schema, brief shot rules, planned creative pacing QA); a revision
 * of a revision is refused.
 *   node scripts/a6-claude-pilot.ts --approve <digest> --note "<owner wording>" --out <dir>
 *                                                          one call; receipt, bundle, compiled scene and lineage to <dir>
 *
 * Billing must be the logged-in claude.ai subscription: API-key / cloud-provider env vars are refused by the adapter.
 * Run it from an ordinary PowerShell window (the adapter refuses inside a Claude Code session).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { CreativeBundleSchema, canonicalJson, sha256Hex } from '@wr/contracts';
import { loadCapture } from './a6-demo-capture.ts';
import { CLAUDE_CLI_LIMITS, ClaudeCliCreativeAgent, compileScene, creativePacingQa, shotBriefProblems, claudeCliCommandLineChars, WORDS_PER_SEC, claudeCliArgv, claudeCliArgvPreflight, claudeCliDigest, claudeCliGateProblems, claudeCliVersion, probeClaudeAuth, type ClaudeCliConfig } from '@wr/production';

// zod is a dependency of @wr/contracts, not of the repo root
const { z } = (await import(pathToFileURL(createRequire(path.join(import.meta.dirname, '../packages/contracts/package.json')).resolve('zod')).href)) as typeof import('zod');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] ?? null : null; };
const root = path.resolve(import.meta.dirname, '..');
const pilotDir = path.resolve(root, arg('--pilot') ?? 'tests/production/pilot/kokoro-local-tts-v1');
const facts = JSON.parse(fs.readFileSync(path.join(pilotDir, 'facts.json'), 'utf8'));
const prov = JSON.parse(fs.readFileSync(path.join(pilotDir, 'provenance.json'), 'utf8'));
const assetIds: Record<string, string> = { VOICE: 'voice-1', MUSIC: 'music-1', SFX: 'sfx-1', FONT: 'font-1', CODE_ENGINE: 'engine-1', DEMO_CAPTURE: 'demo-1' };
const briefFile = path.join(pilotDir, 'brief.json');
const brief = fs.existsSync(briefFile) ? (JSON.parse(fs.readFileSync(briefFile, 'utf8')) as { promptVersion: string; task: string; rules: string[]; format: unknown; brandStyle: string }) : null;
const captureDir = arg('--capture');
if (brief && !captureDir) { console.error(`${path.basename(pilotDir)} has brief.json: --capture <demo capture dir> is required`); process.exit(2); }
const capture = brief && captureDir ? loadCapture(captureDir) : undefined;
const allowedAssets = prov.assets.map((a: { kind: string; receiptId: string; what: string }) => ({ id: assetIds[a.kind], kind: a.kind, receiptId: a.receiptId, description: a.what.slice(0, 120) }));
const sources = prov.sources.map((s: { id: string; title: string; accessed: string }) => ({ id: s.id, title: s.title, accessed: s.accessed }));

// what the proof shots will show (the compiler draws it from the recorded capture, never from agent text)
const demoCapture = capture ? { captureSha256: capture.captureSha256, sentence: capture.text, command: capture.command, wallSec: capture.wallSec, printedLines: capture.transcript.map((l) => l.text), voiceSamples: capture.outputs.map((o) => ({ outputId: o.voice, durationSec: o.durationSec })) } : null;

const reviseDir = arg('--revise');
if (reviseDir && !(brief && capture)) { console.error('--revise needs a V2 pilot dir (brief.json) and --capture'); process.exit(2); }
const revision = reviseDir ? (() => {
  const prevReceipt = JSON.parse(fs.readFileSync(path.join(reviseDir, 'pilot_receipt.json'), 'utf8'));
  if (prevReceipt.plan?.revision) { console.error(`${reviseDir} is already a revision: only ONE focused revision is authorized`); process.exit(2); }
  const raw = fs.readFileSync(path.join(reviseDir, 'pilot_bundle.json'), 'utf8');
  const prev = JSON.parse(raw);
  const r = CreativeBundleSchema.safeParse(prev);
  const problems = r.success ? [] : r.error.issues.map((i) => `${i.path.join('.') || 'bundle'}: ${i.message}`);
  problems.push(...shotBriefProblems(prev));
  try {
    // planning only: the capture receipt is CLEARED at the pipeline, so proof coverage is judged as if it were
    const q = creativePacingQa({ bundle: prev, lineage: compileScene(prev, { capture: capture! }).lineage, demoReceiptCleared: true });
    for (const c of q.checks) if (c.status === 'FAIL') problems.push(`creative pacing ${c.id}: ${c.value} (limit ${c.limit}) ${c.detail}`.trim());
  } catch (e) {
    problems.push(`scene does not compile: ${(e as Error).message}`);
  }
  return { of: path.basename(path.resolve(reviseDir)), previousBundleSha256: sha256Hex(raw), previousCallDigest: prevReceipt.plan?.approvalDigest ?? null, problems, prev };
})() : null;
if (revision && !revision.problems.length) { console.error('the previous bundle has no deterministic problems: no revision is needed'); process.exit(2); }

const input = revision ? canonicalJson({
  promptVersion: `${brief!.promptVersion}-revision-1`,
  task: 'Revise previousBundle into a corrected wr.creative-bundle/1. Fix every item in problems. Keep everything else as it is (claims, sourceIds, beats, timing, narration, direction) unless a fix needs a change. Follow the rules. Return the full corrected bundle.',
  problems: revision.problems,
  rules: brief!.rules,
  facts: facts.facts,
  forbidden: facts.forbidden,
  sources,
  demoCapture,
  previousBundle: revision.prev,
}) : brief && capture ? canonicalJson({
  promptVersion: brief.promptVersion,
  task: brief.task,
  rules: brief.rules,
  facts: facts.facts,
  forbidden: facts.forbidden,
  sources,
  allowedAssets,
  demoCapture,
  format: brief.format,
  brandStyle: brief.brandStyle,
}) : canonicalJson({
  promptVersion: 'a6-pilot-prompt/1',
  task: `Write a wr.creative-bundle/1 JSON for a 35-50 s 9:16 en-US YouTube Short titled around: ${prov.topic.title}. Use ONLY the facts below; every claim must quote or closely paraphrase one fact and cite its sourceIds. Mark the authors' opinion as theirs.`,
  rules: [
    'Hook lands within 0-3 s (hook.endSec <= 3) and is beat 1. Beats are contiguous from 0, 6 to 9 beats, each 3-8 s.',
    `Every beat has exactly one voice line (voice.lines[].beatId) and beat.narration equals that line. A line may have at most floor(${(WORDS_PER_SEC - 0.2).toFixed(1)} x (endSec - startSec - 0.3)) words so it fits its beat.`,
    'voice.speaker is "am_michael". music.style is one of chill, upbeat, playful, piano, news; music.gain 0.4-0.6.',
    'Every beat has a layout: template is one of title, stat, bullets, terminal, waveform, steps, endcard. heading <= 40 chars; sub <= 80 chars; items <= 4 entries of <= 32 chars (bullets/steps/terminal only; terminal items are shell lines without the $ prompt). stat heading starts with the number (e.g. "82M"). The first beat uses title, the last uses endcard.',
    'terminal and waveform layouts set illustration: true (they are drawn, not screen recordings). claimsDemonstration is false.',
    'caption is a short on-screen summary of the beat (<= 60 chars). visual/motion describe the layout briefly; sfx may be [].',
    'disclosures include "Voice: AI-generated locally with Kokoro (am_michael)" and "Panels are illustrations". cta has no growth or income promise.',
    'safeZones: topPx 220, bottomPx 420, sidePx 60. assets: only the allowedAssets ids; beats may reference them.',
  ],
  facts: facts.facts,
  forbidden: facts.forbidden,
  sources,
  allowedAssets,
  format: { aspect: '9:16', width: 1080, height: 1920, fps: 30, targetSec: [35, 50] },
  brandStyle: 'Work Rewired: clear, practical, friendly; no hype',
});

const exe = process.env.WR_CLAUDE_EXE ?? path.join(os.homedir(), '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');
const jsonSchema = JSON.stringify(z.toJSONSchema(CreativeBundleSchema, { unrepresentable: 'any', target: 'draft-7' }) /* the CLI validator rejects the 2020-12 $schema (A4 canary 1 failed on it) */);
const cfg: ClaudeCliConfig = {
  exe,
  model: arg('--model') ?? 'claude-sonnet-5-5',
  systemPrompt: 'You write short-video creative bundles. Reply with one JSON object that matches the given schema. Use only the facts provided; do not invent data, statistics or quotes.',
  jsonSchema,
  timeoutMs: CLAUDE_CLI_LIMITS.maxTimeoutMs,
  maxBudgetUsd: 0.5,
  scratchRoot: path.join(os.tmpdir(), 'wr-claude-pilot'),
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
  revision: revision ? { of: revision.of, previousBundleSha256: revision.previousBundleSha256, previousCallDigest: revision.previousCallDigest, problems: revision.problems } : null,
  limits: { inputChars: input.length, maxInputChars: CLAUDE_CLI_LIMITS.maxInputChars, commandLineChars: claudeCliCommandLineChars(cfg, input), maxCommandLineChars: CLAUDE_CLI_LIMITS.maxCommandLineChars, maxOutputBytes: CLAUDE_CLI_LIMITS.maxOutputBytes, timeoutMs: cfg.timeoutMs, maxTurns: 2, calls: 1, repairs: 0 },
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
    fs.writeFileSync(path.join(out, 'pilot_brief.json'), input);
    fs.writeFileSync(path.join(out, 'pilot_plan.json'), JSON.stringify(plan, null, 2) + '\n');
  }
  console.log('\nDRY RUN: no call made. Dispatch needs the owner to approve this exact digest.');
  process.exit(0);
}
const note = arg('--note');
const outDir = arg('--out');
if (!note || !outDir) { console.error('--note "<owner wording>" and --out <dir> are required'); process.exit(2); }
if (fs.existsSync(path.join(outDir, 'pilot_receipt.json'))) { console.error(`${outDir} already holds a pilot receipt; evidence is never overwritten. Use a new --out dir.`); process.exit(5); }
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
fs.writeFileSync(path.join(outDir, 'pilot_receipt.json'), JSON.stringify(result, null, 2) + '\n');
if (parsed?.success) {
  fs.writeFileSync(path.join(outDir, 'pilot_bundle.json'), JSON.stringify(parsed.data, null, 2) + '\n');
  // deterministic, no model call: the compiled scene is reproducible from the bundle alone
  let c: ReturnType<typeof compileScene> | null = null;
  try {
    c = compileScene(parsed.data, capture ? { capture } : {});
  } catch (e) {
    console.error(`bundle saved, but the scene does not compile: ${(e as Error).message}`);
  }
  if (c) {
    for (const f of c.files) {
      fs.mkdirSync(path.dirname(path.join(outDir, 'scene', f.path)), { recursive: true });
      fs.writeFileSync(path.join(outDir, 'scene', f.path), f.encoding === 'base64' ? Buffer.from(f.content, 'base64') : f.content);
    }
    fs.writeFileSync(path.join(outDir, 'scene_lineage.json'), JSON.stringify(c.lineage, null, 2) + '\n');
    console.log(`scene compiled: ${c.lineage.beats.length} beats, fitIssues ${c.lineage.fitIssues.length}`);
  }
}
console.log(JSON.stringify({ outcome, calls: agent.calls, bundleValid: result.bundleValid, usage: result.receipt?.usage ?? null }, null, 2));
