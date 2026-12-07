/**
 * WR-01.A6 bounded fallback canary: the PRIMARY creative agent is a fixture that answers QUOTA (simulated subscription
 * quota exhaustion, no Claude call), and the production service's own per-digest ledger fails over to the Antigravity
 * CLI (one real, owner-approved call). Isolated data dir; the returned bundle is CANARY_ONLY (never rendered, never
 * published). No owner DB, no upload, EXTRA_COST $0 (free plan; the adapter refuses if paid credits could be used).
 *
 *   node scripts/a6-agy-canary.ts                          dry run: settings preflight, exact input, approval digest
 *   node scripts/a6-agy-canary.ts --approve <digest> --note "<owner wording>" --out <new dir>
 *
 * Run it from an ordinary PowerShell window (agy uses the owner's cached Google sign-in).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { CreativeBundleSchema, sha256Hex } from '@wr/contracts';
import { FakeClock } from '@wr/core';
import { AGY_CLI_LIMITS, AntigravityCliCreativeAgent, FixtureCreativeAgent, agyCliDigest, agyCliGateProblems, agySettingsProblems, readAgySettings, type AgyCliConfig } from '@wr/production';
import { AppService, productionAgentInput } from '@wr/service';
import { scope } from '@wr/storage';
import { WORK_REWIRED } from '@wr/testing';

const { z } = (await import(pathToFileURL(createRequire(path.join(import.meta.dirname, '../packages/contracts/package.json')).resolve('zod')).href)) as typeof import('zod');
const arg = (k: string) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] ?? null : null; };
const home = os.homedir();
const cfg: AgyCliConfig = {
  exe: process.env.WR_AGY_EXE ?? path.join(home, '.gemini', 'bin', process.platform === 'win32' ? 'agy.exe' : 'agy'),
  model: arg('--model'),
  jsonSchema: JSON.stringify(z.toJSONSchema(CreativeBundleSchema, { unrepresentable: 'any', target: 'draft-7' })),
  timeoutMs: 180_000,
  scratchRoot: path.join(os.tmpdir(), 'wr-agy-canary'),
  consumedDir: path.join(home, '.wr-studio', 'agy-consumed'),
  settingsPath: path.join(home, '.gemini', 'antigravity-cli', 'settings.json'),
};
const req = { contentKey: 'canary:agy-fallback-1', claimIds: ['c1'], language: 'en-US', brandStyle: 'Work Rewired: clear, practical, friendly; no hype', format: { aspect: '9:16' as const, width: 1080, height: 1920, fps: 30, targetSec: [30, 60] as [number, number] } };
const input = productionAgentInput(req);
// --settings-preview <file>: dry run only, digest computed as if settings.json had that file's bytes (proposal for the owner)
const preview = arg('--settings-preview');
if (preview && arg('--approve')) { console.error('--settings-preview is for the dry run only'); process.exit(2); }
const settings = preview ? fs.readFileSync(preview, 'utf8') : readAgySettings(cfg.settingsPath);
const digest = agyCliDigest(cfg, input, settings);
const plan = {
  exe: cfg.exe.replace(home, '~'), exeExists: fs.existsSync(cfg.exe), model: cfg.model ?? 'CLI default',
  settingsPath: cfg.settingsPath.replace(home, '~'), settingsSha256: settings === null ? null : sha256Hex(settings), settingsProblems: agySettingsProblems(settings),
  primary: 'fixture claude-quota-sim answers QUOTA (no Claude call)', fallback: 'antigravity-cli, one call',
  limits: { inputChars: input.length, timeoutMs: cfg.timeoutMs, printTimeoutSec: AGY_CLI_LIMITS.printTimeoutSec, maxOutputBytes: AGY_CLI_LIMITS.maxOutputBytes, calls: 1, repairs: 0 },
  settingsSource: preview ? `PREVIEW of ${path.basename(preview)} (not installed)` : 'installed file',
  inputSha256: sha256Hex(input), schemaSha256: sha256Hex(cfg.jsonSchema), approvalDigest: digest,
  gateProblemsWithoutApproval: agyCliGateProblems(cfg, input, null, 0, settings, process.env),
};
const approve = arg('--approve');
if (!approve) {
  console.log(JSON.stringify(plan, null, 2));
  console.log('\nDRY RUN: no call made. The canary needs settingsProblems = [] and the owner approving this exact digest.');
  process.exit(0);
}
const note = arg('--note'), outDir = arg('--out');
if (!note || !outDir) { console.error('--note "<owner wording>" and --out <new dir> are required'); process.exit(2); }
if (fs.existsSync(outDir)) { console.error(`${outDir} exists; evidence is never overwritten`); process.exit(5); }
if (approve !== digest) { console.error(`approval digest ${approve} does not match the current command ${digest}; nothing dispatched`); process.exit(3); }
fs.mkdirSync(outDir, { recursive: true });
const primary = new FixtureCreativeAgent('claude-quota-sim', () => '{}', { script: ['QUOTA'] });
const agy = new AntigravityCliCreativeAgent(cfg, { digest: approve, approvedBy: 'owner', approvedAt: new Date().toISOString(), note });
const clock = new FakeClock(new Date().toISOString());
const svc = new AppService({ dataDir: path.join(outDir, 'data'), clock, withOwnerAuthority: true, creativeAgents: [primary, agy] });
const owner = svc.ownerPrincipal();
svc.createChannel(owner, 'ws-main', { ...WORK_REWIRED.channel, id: 'a6-agy-canary', name: 'A6 agy canary (isolated)', handle: null }, WORK_REWIRED.brand, []);
const t0 = Date.now();
const r = await svc.production.agentScript(scope('ws-main', 'a6-agy-canary'), req as never);
const ledger = svc.db.all<{ provider: string; outcome: string; attempt: number }>('SELECT provider, outcome, attempt FROM planner_strategy_calls ORDER BY created_at, id');
const result = { plan, wallMs: Date.now() - t0, status: r.status, provider: r.provider, reason: r.reason, calls: r.calls, primaryCalls: primary.calls, agyCalls: agy.calls, ledger, receipt: agy.receipts.at(-1) ?? null, bundleValid: r.bundle !== null, label: 'CANARY_ONLY: never rendered, never published' };
fs.writeFileSync(path.join(outDir, 'canary_receipt.json'), JSON.stringify(result, null, 2) + '\n');
if (r.bundle) fs.writeFileSync(path.join(outDir, 'canary_bundle.json'), JSON.stringify(r.bundle, null, 2) + '\n');
svc.close();
console.log(JSON.stringify({ status: r.status, provider: r.provider, ledger, outcome: result.receipt?.outcome, usage: result.receipt?.usage, wallMs: result.wallMs }, null, 2));
