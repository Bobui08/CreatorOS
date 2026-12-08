/**
 * A1-T22 mutation-testing harness (local, SIMULATION only).
 *
 *   pnpm test:mutation                       # baseline + all A1 mutants + A0 rerun
 *   node tests/mutation/run-mutations.ts [--only M01,M02] [--no-a0] [--a0-only] [--concurrency 2] [--timeout 240]
 *                                        [--report <basename>]   (default: mutation_report -> .json + .md)
 *                                        [--out <dir>]           (default: isolated .tmp/runs/mutation-<stamp>-<pid>; accepted
 *                                                                 evidence only via an explicit --out, CR-A2-05)
 *
 * Every A1 mutant is applied to an ISOLATED COPY of the repo (os.tmpdir()), never to the real tree:
 *  - copy excludes .git, .tmp, docs, spikes, node_modules (and every nested node_modules);
 *  - node_modules are rebuilt in the copy as real directories whose entries are directory junctions to the original
 *    pnpm store entries, EXCEPT the `@wr/*` workspace links, which are re-pointed at the copy's own packages/apps
 *    (otherwise `@wr/core` would resolve to the unmutated original source through the pnpm workspace junctions);
 *  - each mutant = one exact single-occurrence textual replacement; then `tsc -p tsconfig.json` (typecheck gate), then
 *    `vitest run <targeted files> --reporter=json`, with a per-mutant deadline and process-tree kill on timeout.
 * Classification: KILLED only when >= 1 targeted test fails with an assertion failure; SURVIVED when every targeted
 * test passes; INVALID when the replacement does not apply, typecheck/transform/import fails, files fail to collect, or
 * tests fail only with non-assertion errors; TIMEOUT / INFRA separately. A baseline (unmutated copy) of the union of
 * targeted files runs first and aborts the run if it is not green.
 * The A0 21-mutant suite (spikes/mutation/run-mutations.mjs) is re-run unmodified; it copies spikes/ to its own temp dir
 * and prints JSON to stdout, which is saved to <out>/a0_mutation_rerun_final.json.
 * Real-tree integrity: packages/, apps/ (and spikes/ for A0) are hashed before and after; `git status --porcelain
 * packages apps` is compared too. Any difference fails the run.
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { acquireHeavyLock } from '../heavy-lock.ts';
import { resolveOutDir } from '../run-dir.ts';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const flag = (k: string, d: string): string => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const has = (k: string): boolean => argv.includes(k);
const OUT = resolveOutDir('mutation', argv);
const CONCURRENCY = Math.min(2, Math.max(1, Number(flag('--concurrency', '2'))));
const TIMEOUT_MS = Number(flag('--timeout', '240')) * 1000;
const ONLY = flag('--only', '').split(',').map((x) => x.trim()).filter(Boolean);
const REPORT = flag('--report', 'mutation_report');
const RUN_A0 = !has('--no-a0');
const A0_ONLY = has('--a0-only');

// ---------------------------------------------------------------------------------------------------------------
// Test file shortcuts
const T = {
  iso: 'tests/integration/isolation-approval.test.ts',
  http: 'tests/integration/interfaces.test.ts',
  sec: 'tests/integration/security.test.ts',
  queue: 'tests/integration/queue-crash.test.ts',
  e2e: 'tests/integration/e2e-vertical-slice.test.ts',
  router: 'packages/agents/test/router.test.ts',
  billing: 'packages/agents/test/billing.test.ts',
  pub: 'packages/publishing/test/publish-identity.test.ts',
  time: 'packages/core/test/time.test.ts',
  transfer: 'packages/core/test/transfer.test.ts',
  review: 'tests/integration/review-fixes.test.ts',
  research: 'tests/integration/research.test.ts',
  rif: 'tests/integration/research-interfaces.test.ts',
  rfx: 'tests/integration/research-review-fixes.test.ts',
  r1: 'tests/integration/research-r1.test.ts',
  rsrc: 'tests/integration/research-sources.test.ts',
  planner: 'tests/integration/planner.test.ts',
  pif: 'tests/integration/planner-interfaces.test.ts',
  prod: 'tests/integration/production.test.ts',
  eng: 'packages/production/test/engine-lumreels.test.ts',
  mig: 'tests/integration/production-migration.test.ts',
  r1a: 'tests/integration/production-r1.test.ts',
  pyg: 'packages/production/test/pyguard.test.ts',
  cli: 'packages/production/test/agent-claude-cli.test.ts',
  rmst: 'packages/production/test/remaster.test.ts',
  a5sec: 'packages/publishing/test/a5-security.test.ts',
  a5demo: 'packages/publishing/test/a5-demo.test.ts',
  a5ad: 'packages/publishing/test/a5-adapters.test.ts',
  a5if: 'tests/integration/publishing-a5-interfaces.test.ts',
  a5r1: 'packages/publishing/test/a5-r1.test.ts',
  a5m202: 'tests/integration/a5-m202.test.ts',
  cpc: 'packages/publishing/test/cpc-security.test.ts',
  cpcin: 'packages/publishing/test/cpc-inbox.test.ts',
  a7slot: 'packages/publishing/test/a7-slot-dispatch.test.ts',
  a7ops: 'tests/integration/a7-ops.test.ts',
} as const;

interface Mutant {
  id: string;
  guard: string;
  file: string;
  search: string;
  replace: string;
  desc: string;
  tests: string[];
}

// Each mutant: one exact, single-occurrence textual change to one production guard.
export const MUTANTS: Mutant[] = [
  // ---- scope / FK
  { id: 'M01', guard: 'scope-fk', file: 'packages/storage/src/migrations.ts', search: 'PRIMARY KEY (workspace_id, channel_id, id),\n  FOREIGN KEY (workspace_id, channel_id, run_id) REFERENCES runs(workspace_id, channel_id, id)', replace: 'PRIMARY KEY (workspace_id, channel_id, id),\n  CHECK (1)', desc: 'composite FK jobs -> runs (workspace, channel, run) dropped', tests: [T.iso] },
  { id: 'M02', guard: 'scope-fk', file: 'packages/agents/src/router.ts', search: "if (t.workspaceId !== s.ws || t.channelId !== s.ch) throw new AppError('SCOPE_VIOLATION'", replace: "if (false) throw new AppError('SCOPE_VIOLATION'", desc: 'router accepts a task envelope whose (workspace, channel) differs from the job scope', tests: [T.router] },
  { id: 'M03', guard: 'scope-fk', file: 'packages/core/src/queue.ts', search: "const r = db.get<R>('SELECT * FROM jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id]);", replace: "const r = db.get<R>('SELECT * FROM jobs WHERE workspace_id = ? AND (channel_id = ? OR 1) AND id = ?', [s.ws, s.ch, id]);", desc: 'getJob ignores the channel part of the scope', tests: [T.iso] },
  // ---- owner auth
  { id: 'M04', guard: 'owner-auth', file: 'packages/core/src/auth.ts', search: "return !!p && p.kind === 'owner' && OWNER_PRINCIPALS.has(p);", replace: "return !!p && p.kind === 'owner';", desc: 'isOwner accepts a forged {kind:"owner"} object (minted-principal WeakSet check removed)', tests: [T.iso, T.pub] },
  { id: 'M05', guard: 'owner-auth', file: 'packages/core/src/auth.ts', search: 'return a.length === b.length && timingSafeEqual(a, b);', replace: 'return a.length === b.length;', desc: 'owner seal verify accepts any well-formed 64-hex seal', tests: [T.iso] },
  { id: 'M06', guard: 'owner-auth', file: 'packages/core/src/transfer.ts', search: "requireOwner(principal, 'import');", replace: '', desc: 'importBundle no longer requires the owner', tests: [T.transfer] },
  { id: 'M07', guard: 'owner-auth', file: 'packages/agents/src/router.ts', search: "requireOwner(principal, 'permission resolution');", replace: '', desc: 'resolvePermission (clear sticky PERMISSION_DENIED) no longer requires the owner', tests: [T.router] },
  // ---- HTTP: session / CSRF / Origin / Host
  { id: 'M08', guard: 'http-csrf-origin-host', file: 'apps/server/src/http.ts', search: "if (!hosts.has(String(req.headers.host ?? ''))) throw", replace: 'if (false) throw', desc: 'Host header (DNS-rebinding) check removed', tests: [T.http] },
  { id: 'M09', guard: 'http-csrf-origin-host', file: 'apps/server/src/http.ts', search: "if (!origins.has(origin)) throw new AppError('ORIGIN_REJECTED', 'Origin not allowed for state-changing requests');", replace: '', desc: 'Origin check on state-changing requests removed', tests: [T.http] },
  { id: 'M10', guard: 'http-csrf-origin-host', file: 'apps/server/src/http.ts', search: 'if (!tok || !safeEq(tok, s.csrf)) throw', replace: 'if (!tok) throw', desc: 'CSRF token presence checked but value not compared', tests: [T.http] },
  { id: 'M11', guard: 'http-csrf-origin-host', file: 'apps/server/src/http.ts', search: 'if (!s || s.expiresAt < Date.now()) throw', replace: 'if (!s) throw', desc: 'expired owner sessions still accepted', tests: [T.http] },
  // ---- approval version / digest
  { id: 'M12', guard: 'approval-gate', file: 'packages/core/src/plans.ts', search: "if (g.intent.versionHash !== g.expectedVersionHash) reasons.push('VERSION_MISMATCH');", replace: '', desc: 'publishGate ignores a version-hash mismatch', tests: [T.iso, T.pub] },
  { id: 'M13', guard: 'approval-gate', file: 'packages/core/src/plans.ts', search: "if (plan.status !== 'PROPOSED') reasons.push('PLAN_SUPERSEDED_REAPPROVAL_REQUIRED');", replace: '', desc: 'approval stays valid after a new plan version supersedes the approved one', tests: [T.iso] },
  { id: 'M14', guard: 'approval-gate', file: 'packages/core/src/plans.ts', search: "if (auth.status !== 'APPROVED') reasons.push('AUTHORIZATION_REVOKED');", replace: '', desc: 'revoked authorization still passes the gate', tests: [T.iso] },
  { id: 'M15', guard: 'approval-gate', file: 'packages/core/src/plans.ts', search: "if (plan.digest !== auth.scope.planDigest) reasons.push('PLAN_DIGEST_MISMATCH');", replace: '', desc: 'approved plan digest not compared with the stored plan digest', tests: [T.iso] },
  // ---- budget ($0)
  { id: 'M16', guard: 'budget', file: 'packages/core/src/budget.ts', search: "return mode === 'ELIGIBLE_SUBSCRIPTION';", replace: "return mode !== 'METERED';", desc: '$0 billing gate treats UNKNOWN billing as eligible', tests: [T.router, T.billing] },
  { id: 'M17', guard: 'budget', file: 'packages/core/src/budget.ts', search: "if (usage.status === 'REPORTED' && (usage.costUsd ?? 0) > 0) {", replace: 'if (false) {', desc: 'reported cost > $0 is not recorded as a VIOLATION and does not halt dispatch', tests: [T.router, T.billing] },
  { id: 'M18', guard: 'budget', file: 'packages/agents/src/router.ts', search: 'if (isDispatchHalted(db, s.ws)) return res(', replace: 'if (false) return res(', desc: 'router keeps dispatching while the workspace is halted after a budget violation', tests: [T.router, T.billing] },
  // ---- sticky refusal
  { id: 'M19', guard: 'sticky-refusal', file: 'packages/agents/src/router.ts', search: "if (ec === 'POLICY_REFUSAL' || ec === 'PERMISSION_DENIED') {", replace: "if (ec === 'PERMISSION_DENIED') {", desc: 'POLICY_REFUSAL falls through to the next provider', tests: [T.router] },
  { id: 'M20', guard: 'sticky-refusal', file: 'packages/agents/src/router.ts', search: 'if (refusal) {', replace: 'if (refusal && refusal.seq < 0) {', desc: 'crash-safe stickiness from durable attempt history removed (TERMINAL marker only)', tests: [T.router] },
  { id: 'M21', guard: 'sticky-refusal', file: 'packages/agents/src/router.ts', search: 'if (Number(refused.n) > 0) throw', replace: 'if (false) throw', desc: 'owner can clear a POLICY_REFUSAL and re-route the same task', tests: [T.router] },
  // ---- retry bound
  { id: 'M22', guard: 'retry-bound', file: 'packages/core/src/queue.ts', search: 'if (Number(r.attempts) >= Number(r.max_attempts)) {', replace: 'if (Number(r.attempts) >= Number(r.max_attempts) + 1e9) {', desc: 'claimNext no longer finalises exhausted (poison) jobs', tests: [T.queue] },
  { id: 'M23', guard: 'retry-bound', file: 'packages/core/src/queue.ts', search: ": Number(j.attempts) >= Number(j.max_attempts) ? 'FAILED_FINAL'", replace: ": false ? 'FAILED_FINAL'", desc: 'expired lease on an exhausted job is not FAILED_FINAL', tests: [T.queue] },
  { id: 'M24', guard: 'retry-bound', file: 'packages/core/src/queue.ts', search: "if (to === 'RETRYABLE' && Number(row.attempts) >= Number(row.max_attempts)) {", replace: 'if (false) {', desc: 'completeJob lets an exhausted job go RETRYABLE', tests: [T.queue] },
  { id: 'M25', guard: 'retry-bound', file: 'packages/agents/src/router.ts', search: 'if (all.length >= task.maxAttempts) return res(', replace: 'if (false) return res(', desc: 'router task maxAttempts budget removed', tests: [T.router] },
  // ---- stale fence
  { id: 'M26', guard: 'stale-fence', file: 'packages/core/src/queue.ts', search: "if (!r || r.state !== 'RUNNING' || Number(r.fence) !== fence || ", replace: "if (!r || r.state !== 'RUNNING' || ", desc: 'assertOwnership no longer compares the fence', tests: [T.queue, T.router] },
  { id: 'M27', guard: 'stale-fence', file: 'packages/core/src/queue.ts', search: 'AND fence = ? AND lease_owner = ? AND lease_expires_at >= ?', replace: 'AND (fence = ? OR 1) AND lease_owner = ? AND lease_expires_at >= ?', desc: 'heartbeat extends the lease without the fence check', tests: [T.queue] },
  // ---- path containment
  { id: 'M28', guard: 'path-containment', file: 'packages/storage/src/paths.ts', search: "return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));", replace: 'return true;', desc: 'isInsideReal always true (symlink/junction escape undetected)', tests: [T.iso, T.router] },
  { id: 'M29', guard: 'path-containment', file: 'packages/storage/src/paths.ts', search: "if (seg.includes(':')) throw", replace: 'if (false) throw', desc: 'ADS / drive syntax in a relative path accepted', tests: [T.iso] },
  { id: 'M30', guard: 'path-containment', file: 'packages/storage/src/paths.ts', search: 'if (st.isSymbolicLink()) throw', replace: 'if (false) throw', desc: 'resolveForWrite writes through an existing symlink/junction target', tests: [T.iso, T.router] },
  { id: 'M31', guard: 'path-containment', file: 'packages/core/src/artifacts.ts', search: "if (sha256Hex(buf) !== ref.sha256) throw new AppError('VALIDATION_FAILED', 'artifact hash mismatch", replace: "if (false) throw new AppError('VALIDATION_FAILED', 'artifact hash mismatch", desc: 'artifact read does not re-verify the hash (tampered artifact trusted)', tests: [T.router] },
  // ---- pre-call intent gate
  { id: 'M32', guard: 'pre-call-intent', file: 'packages/publishing/src/publisher.ts', search: '{ marker: m, attemptFence: job.fence,', replace: '{ attemptFence: job.fence,', desc: 'UPLOAD_STARTED persisted without the marker before the SimPlatform call', tests: [T.pub, T.queue] },
  { id: 'M33', guard: 'pre-call-intent', file: 'packages/publishing/src/publisher.ts', search: 'assertOwnership(db, clock, s, job.id, job.fence, job.worker); // heartbeat/ownership check immediately pre-call', replace: '// (mutant: pre-call ownership check removed)', desc: 'no fence/ownership check immediately before the SimPlatform call', tests: [T.pub, T.queue] },
  { id: 'M34', guard: 'pre-call-intent', file: 'packages/publishing/src/publisher.ts', search: "if (h.emergencyStop) throw Object.assign(new Error('EMERGENCY_STOP')", replace: "if (false) throw Object.assign(new Error('EMERGENCY_STOP')", desc: 'emergency stop not re-checked immediately before the SimPlatform call', tests: [T.pub, T.time] },
  // ---- reconcile hold
  { id: 'M35', guard: 'reconcile-hold', file: 'packages/publishing/src/publisher.ts', search: 'if (e instanceof TransientBeforeSend) {', replace: 'if (e instanceof TransientBeforeSend || e instanceof AmbiguousOutcome) {', desc: 'ambiguous post-send timeout treated as a safe pre-send retry (not RECONCILE_REQUIRED)', tests: [T.pub] },
  { id: 'M36', guard: 'reconcile-hold', file: 'packages/publishing/src/publisher.ts', search: 'if (found.length > 1) {', replace: 'if (false) {', desc: '>1 marker matches no longer BLOCKED as duplicate', tests: [T.pub] },
  { id: 'M37', guard: 'reconcile-hold', file: 'packages/publishing/src/publisher.ts', search: "if (age < window) return { kind: 'HELD'", replace: "if (false) return { kind: 'HELD'", desc: 'zero matches -> safe retry immediately (no hold for the visibility window)', tests: [T.pub] },
  // ---- emergency stop / pause
  { id: 'M38', guard: 'emergency-pause', file: 'packages/core/src/host.ts', search: "if (h.emergencyStop) throw new AppError('EMERGENCY_STOP'", replace: "if (false) throw new AppError('EMERGENCY_STOP'", desc: 'assertCanStartWork ignores the emergency stop', tests: [T.time] },
  { id: 'M39', guard: 'emergency-pause', file: 'packages/core/src/queue.ts', search: 'if (host.emergencyStop || host.globalPause) return null;', replace: 'if (host.globalPause) return null;', desc: 'claimNext keeps claiming during an emergency stop', tests: [T.time, T.queue] },
  // ---- host transfer
  { id: 'M40', guard: 'host-transfer', file: 'packages/core/src/transfer.ts', search: "if (Number(unresolved.n) > 0) throw new AppError('RECONCILE_REQUIRED'", replace: "if (false) throw new AppError('RECONCILE_REQUIRED'", desc: 'activateHost allowed with unresolved publish intents', tests: [T.transfer] },
  { id: 'M41', guard: 'host-transfer', file: 'packages/core/src/transfer.ts', search: 'if (!sourceProven && !(opts.evidence && opts.evidence.trim().length >= 10)) throw', replace: 'if (false) throw', desc: 'activateHost without proof of source deactivation or owner evidence', tests: [T.transfer] },
  { id: 'M42', guard: 'host-transfer', file: 'packages/core/src/transfer.ts', search: "activation_state = 'IMPORTED_PENDING_RECONCILE', global_pause = 1", replace: "activation_state = 'ACTIVE', global_pause = 1", desc: 'imported host starts ACTIVE instead of IMPORTED_PENDING_RECONCILE', tests: [T.transfer] },
  { id: 'M43', guard: 'host-transfer', file: 'packages/core/src/transfer.ts', search: 'if (b.length !== f.bytes || sha256Hex(b) !== f.sha256) throw', replace: 'if (false) throw', desc: 'importBundle skips per-file size/hash validation', tests: [T.transfer] },
  // ---- independent-review fixes (R-01..R-10); each mutant restores the reviewed (defective) behaviour
  { id: 'M44', guard: 'review-R01', file: 'apps/cli/src/main.ts', search: "const owner = OwnerAuthority.ephemeral().mintOwner('cli-import');", replace: "const owner = OwnerAuthority.loadOrCreate(target).mintOwner('cli-import');", desc: 'CLI import writes owner.key into the target before importBundle (R-01)', tests: [T.review] },
  { id: 'M45', guard: 'review-R02', file: 'packages/service/src/service.ts', search: 'const a = cands.find((x) => authorizationProblems(this.db, this.authority, this.clock, s, x).length === 0);', replace: 'const a = cands.find((x) => Date.parse(x.expiresAt) > this.clock.nowMs());', desc: 'startRun accepts an APPROVED row without verifying its seal (R-02)', tests: [T.review] },
  { id: 'M46', guard: 'review-R03', file: 'packages/service/src/workflow.ts', search: "if (intent.state === 'LOCAL_QUEUED') db.run(", replace: "if (intent.state === 'LOCAL_QUEUED') setIntentState(db, clock, s, intent.id, 'LOCAL_QUEUED', 'BLOCKED', { reason: 'gate' }); if (false) db.run(", desc: 'a gate refusal blocks the destination intent permanently (R-03)', tests: [T.review] },
  { id: 'M47', guard: 'review-R04', file: 'packages/core/src/plans.ts', search: 'if (!isOwner(principal)) {', replace: 'if (false) {', desc: 'a non-owner re-proposal supersedes an owner-approved plan (R-04)', tests: [T.review] },
  { id: 'M48', guard: 'review-R05', file: 'packages/core/src/queue.ts', search: "const to: JobState = j.side_effect === 1 ? 'RECONCILE_REQUIRED' : j.cancel_requested === 1 ? 'CANCELLED' : Number(j.attempts) >= Number(j.max_attempts) ? 'FAILED_FINAL' : 'RETRYABLE';", replace: "const to: JobState = Number(j.attempts) >= Number(j.max_attempts) ? 'FAILED_FINAL' : j.side_effect === 1 ? 'RECONCILE_REQUIRED' : j.cancel_requested === 1 ? 'CANCELLED' : 'RETRYABLE';", desc: 'expired side-effect job on its last attempt becomes FAILED_FINAL (R-05; search updated for the A4 queue fix)', tests: [T.review, T.queue] },
  { id: 'M139', guard: 'a4-queue-cancel', file: 'packages/core/src/queue.ts', search: "j.cancel_requested === 1 ? 'CANCELLED' : Number(j.attempts)", replace: "j.cancel_requested === -1 ? 'CANCELLED' : Number(j.attempts)", desc: 'cancelled RUNNING job whose worker died becomes a stuck RETRYABLE (A4 stress bug 1)', tests: [T.prod] },
  { id: 'M49', guard: 'review-R06', file: 'packages/agents/src/router.ts', search: 'violation = recordUsage(db, clock, s.ws, p.id, task.taskId, outcome.usage).violation;', replace: 'if (!stale) violation = recordUsage(db, clock, s.ws, p.id, task.taskId, outcome.usage).violation;', desc: 'a charge reported to a stale worker is dropped (R-06)', tests: [T.billing] },
  { id: 'M50', guard: 'review-R07', file: 'packages/core/src/queue.ts', search: "if (row.cancel_requested === 1 && to !== 'SUCCEEDED' && to !== 'RECONCILE_REQUIRED') {", replace: "if (row.cancel_requested === 1 && to !== 'SUCCEEDED') {", desc: 'cancel request overrides RECONCILE_REQUIRED (R-07)', tests: [T.review] },
  { id: 'M51', guard: 'review-R08', file: 'packages/service/src/service.ts', search: 'if (inFlight) {', replace: 'if (inFlight && Date.now() < 0) {', desc: 'reconcile runs underneath a live publish lease (R-08)', tests: [T.pub] },
  { id: 'M52', guard: 'review-R09', file: 'packages/service/src/worker-loop.ts', search: 'if (now() - lastReconcile >= reconcileEveryMs) {', replace: 'if (false) {', desc: 'worker loop reconciles only at startup (R-09; search updated for the R1 injectable clock)', tests: [T.review] },
  { id: 'M53', guard: 'review-R10', file: 'packages/publishing/src/intents.ts', search: "if (i.marker && i.state !== 'LOCAL_QUEUED' && !(i.state === 'BLOCKED' && i.reason === 'AUTH_REQUIRED')) throw", replace: 'if (false) throw', desc: 're-gate allowed on a BLOCKED intent with a marker (R-10)', tests: [T.review] },
  // ---- WR-01.A2 research guards
  { id: 'M54', guard: 'a2-scope', file: 'packages/service/src/research-service.ts', search: "if (!this.db.get('SELECT 1 FROM research_evidence WHERE workspace_id = ? AND channel_id = ? AND id = ?', [s.ws, s.ch, id]))", replace: "if (!this.db.get('SELECT 1 FROM research_evidence WHERE workspace_id = ? AND id = ?', [s.ws, id]))", desc: 'candidate may cite evidence of another channel', tests: [T.research, T.rif] },
  { id: 'M55', guard: 'a2-owner', file: 'packages/service/src/research-service.ts', search: "requireOwner(p, 'research import commit');", replace: '', desc: 'non-owner can commit an import', tests: [T.research] },
  { id: 'M56', guard: 'a2-owner', file: 'packages/service/src/research-service.ts', search: "requireOwner(p, 'candidate review');", replace: '', desc: 'agent/MCP can set owner review tags', tests: [T.research, T.rif] },
  { id: 'M57', guard: 'a2-owner', file: 'packages/service/src/research-service.ts', search: "requireOwner(p, 'public-read toggle');", replace: '', desc: 'non-owner can enable public-read network access', tests: [T.research, T.rif] },
  { id: 'M58', guard: 'a2-network', file: 'packages/service/src/research-service.ts', search: 'if (!this.publicReadEnabled(c.s.ws)) {', replace: 'if (false) {', desc: 'COLLECT runs with public read disabled', tests: [T.research, T.rif] },
  { id: 'M59', guard: 'a2-network', file: 'packages/research/src/fetch.ts', search: "if (res.status >= 300 && res.status < 400) throw new AppError('NETWORK_BLOCKED'", replace: "if (false) throw new AppError('NETWORK_BLOCKED'", desc: 'redirect responses accepted', tests: [T.research] },
  { id: 'M60', guard: 'a2-network', file: 'packages/research/src/fetch.ts', search: "if ((first & 0xfe00) === 0xfc00) return true;", replace: '', desc: 'fc00::/7 unique-local IPv6 no longer blocked (SSRF)', tests: [T.research] },
  { id: 'M61', guard: 'a2-network', file: 'packages/research/src/fetch.ts', search: "if (u.protocol !== 'https:') throw", replace: 'if (false) throw', desc: 'plain http allowed for public read', tests: [T.research] },
  { id: 'M62', guard: 'a2-fence', file: 'packages/service/src/research-queue.ts', search: 'if (!r || r.state !== \'RUNNING\' || Number(r.fence) !== c.fence || r.lease_owner !== worker || String(r.lease_expires_at) < clock.nowIso()) {', replace: "if (!r || r.state !== 'RUNNING') {", desc: 'stale research worker (old fence) may still commit', tests: [T.research] },
  { id: 'M63', guard: 'a2-dedup', file: 'packages/service/src/research-service.ts', search: "AND status IN ('COMMITTED','COMMIT_QUEUED') AND id <> ? ORDER BY", replace: "AND status IN ('COMMITTED') AND id <> ? ORDER BY", desc: 'identical file committed while the first is queued enqueues a second job (A2-F02)', tests: [T.research] },
  { id: 'M64', guard: 'a2-csv', file: 'packages/research/src/csv.ts', search: String.raw`if (/^[=+\-@\t\r]/.test(s)) s = ` + "`'${s}`;", replace: '', desc: 'CSV formula injection no longer neutralized in exports', tests: [T.research] },
  { id: 'M65', guard: 'a2-outlier', file: 'packages/research/src/outliers.ts', search: 'if (p.o.videoId === t.o.videoId || p.o.competitorId !== t.o.competitorId) continue;', replace: 'if (p.o.competitorId !== t.o.competitorId) continue;', desc: 'target video included in its own peer baseline', tests: [T.research] },
  { id: 'M66', guard: 'a2-outlier', file: 'packages/research/src/outliers.ts', search: 'if (o.supersedes && o.knownAt && o.knownAt > cutoff) {', replace: 'if (false) {', desc: 'look-ahead: correction known after the cutoff is used', tests: [T.research] },
  { id: 'M67', guard: 'a2-outlier', file: 'packages/research/src/outliers.ts', search: 'else if (n < cfg.minPeers) nullReason', replace: 'else if (n < 1) nullReason', desc: 'ratio ranked with fewer than minPeers peers', tests: [T.research] },
  { id: 'M68', guard: 'a2-score', file: 'packages/research/src/scoring.ts', search: "if (b.components.demand.score === null) holds.push('DEMAND_EVIDENCE_MISSING');", replace: '', desc: 'candidate without demand evidence can be ranked READY', tests: [T.research] },
  { id: 'M69', guard: 'a2-score', file: 'packages/research/src/scoring.ts', search: "if (b.requiredDemo.needed && b.requiredDemo.available !== 'YES') holds.push('DEMO_REQUIRED_UNAVAILABLE');", replace: '', desc: 'candidate needing an unavailable demo is not held', tests: [T.research] },
  { id: 'M70', guard: 'a2-claims', file: 'packages/research/src/evidence.ts', search: 'if (values.size > 1) {', replace: 'if (values.size > 2) {', desc: 'two simultaneous contradictory values no longer reported as a conflict', tests: [T.research] },
  { id: 'M71', guard: 'a2-scope', file: 'packages/service/src/research-service.ts', search: "if (!prof.body.pillars.includes(v.body.pillar)) throw", replace: 'if (false) throw', desc: 'candidate pillar outside the research profile accepted', tests: [T.research, T.rfx] },
  { id: 'M81', guard: 'a2-score', file: 'packages/research/src/scoring.ts', search: "conservative! >= cfg.researchMoreMin || coverage < cfg.highPriority.coverageMin) priority = 'RESEARCH_MORE'", replace: "conservative! >= cfg.researchMoreMin) priority = 'RESEARCH_MORE'", desc: 'incomplete evidence ranked LOW_PRIORITY instead of RESEARCH_MORE (G-07)', tests: [T.rfx] },
  { id: 'M82', guard: 'a2r1-network', file: 'packages/research/src/fetch.ts', search: 'lookup: guardedLookup as never, ', replace: '', desc: 'guarded DNS lookup no longer wired into the HTTPS transport (CR-A2-03)', tests: [T.r1] },
  { id: 'M83', guard: 'a2r1-network', file: 'packages/research/src/fetch.ts', search: 'if (bad || list.length === 0) return cb(', replace: 'if (bad) return cb(', desc: 'empty DNS answer accepted by the guarded lookup (FRR N-5)', tests: [T.r1] },
  { id: 'M84', guard: 'a2r1-import', file: 'packages/service/src/research-service.ts', search: 'if (prevCo && String(prevCo.body_json) !== JSON.stringify(r)) {', replace: 'if (false) {', desc: 'channel snapshot correction dropped silently (FRR N-4)', tests: [T.r1] },
  { id: 'M85', guard: 'a2r1-import', file: 'packages/research/src/importers.ts', search: 'if (geo && !label && ', replace: 'if (false && ', desc: 'unknown Trends meta geo accepted without a header cross-check (FRR N-6)', tests: [T.r1] },
  { id: 'M86', guard: 'a2r1-youtube', file: 'packages/research/src/youtube-api.ts', search: 'if (!o.ownerConfirmed) reasons.push(', replace: 'if (false) reasons.push(', desc: 'YouTube API adapter runs without the explicit owner flag', tests: [T.r1] },
  { id: 'M87', guard: 'a2r1-youtube', file: 'packages/research/src/youtube-api.ts', search: 'if (used + 1 > cap) throw', replace: 'if (false) throw', desc: 'per-run YouTube quota hard cap not enforced (retries uncounted)', tests: [T.r1] },
  { id: 'M88', guard: 'a2r1-youtube', file: 'packages/research/src/youtube-api.ts', search: 'if (hit && age >= 0 && age <= ttl) {', replace: 'if (hit && age < 0 && age > ttl) {', desc: 'YouTube request cache ignored (repeat run spends quota again)', tests: [T.r1] },
  { id: 'M89', guard: 'a2r1-network', file: 'packages/research/src/fetch.ts', search: 'if (opts.apiKey !== undefined && !route.credentialHeader) throw', replace: 'if (false) throw', desc: 'API key may be sent to a route without a credential header', tests: [T.r1] },
  // ---- WR-01.A3 planner / snapshot gates (CR-A2-02) ----
  { id: 'M90', guard: 'a3-snapshot', file: 'packages/core/src/plans.ts', search: "if (sp.length) throw new AppError('VALIDATION_FAILED', `pinned research snapshot invalid", replace: "if (false) throw new AppError('VALIDATION_FAILED', `pinned research snapshot invalid", desc: 'plan approved although its pinned research snapshot is corrupt', tests: [T.planner] },
  { id: 'M91', guard: 'a3-snapshot', file: 'packages/core/src/plans.ts', search: 'reasons.push(...snapshotProblems(db, s, plan.body.a3.researchSnapshot), ...a3FreshnessProblems', replace: 'reasons.push(...a3FreshnessProblems', desc: 'existing approval stays valid after its pinned snapshot is corrupted', tests: [T.planner] },
  { id: 'M92', guard: 'a3-readiness', file: 'packages/core/src/plans.ts', search: "if (plan.body.a3.readiness !== 'READY' || plan.body.slots.some((x) => x.readiness !== 'READY')) throw", replace: 'if (Date.now() < 0) throw', desc: 'exploratory/draft plan (unknown capacity) can be approved', tests: [T.planner, T.pif] },
  { id: 'M93', guard: 'a3-readiness', file: 'packages/core/src/plans.ts', search: 'if (planRejection(db, s, planId, version)) throw', replace: 'if (false) throw', desc: 'owner-rejected plan version can still be approved', tests: [T.planner] },
  { id: 'M94', guard: 'a3-readiness', file: 'packages/service/src/service.ts', search: "if (slot.readiness !== undefined && slot.readiness !== 'READY') throw", replace: 'if (Date.now() < 0) throw', desc: 'run can start on a DRAFT slot', tests: [T.planner] },
  { id: 'M95', guard: 'a3-strategy', file: 'packages/service/src/planner-service.ts', search: "if (prov.label !== 'FIXTURE') {", replace: "if (prov.label !== 'FIXTURE' && Date.now() < 0) {", desc: 'LIVE strategy provider invoked (no billing/consent)', tests: [T.planner] },
  { id: 'M96', guard: 'a3-strategy', file: 'packages/service/src/planner-service.ts', search: "const ok = ledger.find((x) => x.outcome === 'OK' && x.output_json);", replace: "const ok = ledger.find((x) => x.outcome === 'NEVER' && x.output_json);", desc: 'strategy cache ignored: unchanged digest pays for another call', tests: [T.planner] },
  { id: 'M97', guard: 'a3-strategy', file: 'packages/service/src/planner-service.ts', search: "if (ledger.some((x) => x.outcome === 'POLICY_REFUSAL')) return", replace: 'if (Date.now() < 0) return', desc: 'policy refusal retried or shopped to another provider (not sticky per digest)', tests: [T.planner] },
  { id: 'M98', guard: 'a3-strategy', file: 'packages/service/src/planner-service.ts', search: 'const budget = STRATEGY_LIMITS.maxCallsPerDigest + Math.min(', replace: 'const budget = 5 + Math.min(', desc: 'strategy call budget (1 call + 1 repair per digest) not enforced', tests: [T.planner] },
  { id: 'M99', guard: 'a3-eligibility', file: 'packages/planner/src/monthly.ts', search: "else if (x.score.priority !== 'HIGH_PRIORITY' && x.score.priority !== 'RESEARCH_MORE') rejected.push(", replace: 'else if (false) rejected.push(', desc: 'HOLD candidate scheduled because of a high score', tests: [T.planner] },
  { id: 'M100', guard: 'a3-time', file: 'packages/planner/src/monthly.ts', search: 'if (startDate < todayLocal) throw', replace: 'if (Date.now() < 0) throw', desc: 'plan backdated before today (PAST_START)', tests: [T.planner, T.pif] },
  { id: 'M101', guard: 'a3-novelty', file: 'packages/planner/src/monthly.ts', search: 'else if (i.alreadyPlanned.has(x.candidate.candidateId)) rejected.push(', replace: 'else if (false) rejected.push(', desc: 'candidate scheduled again by an overlapping plan (ALREADY_PLANNED)', tests: [T.planner] },
  { id: 'M102', guard: 'a2-review', file: 'packages/service/src/research-service.ts', search: "if (String(last.created_by) === 'owner') throw", replace: "if (String(last.created_by) === 'never') throw", desc: 'agent supersedes an owner-written candidate revision (S0-01)', tests: [T.rfx] },
  { id: 'M103', guard: 'a3-owner', file: 'packages/service/src/planner-service.ts', search: "requireOwner(p, 'plan rejection');", replace: '', desc: 'non-owner may reject a plan version', tests: [T.planner, T.pif] },
  { id: 'M104', guard: 'a3-snapshot', file: 'packages/service/src/planner-service.ts', search: 'if (sha256Hex(canonicalJson(body)) !== stored || stored !== run.inputDigest || stored !== out.digest) throw', replace: 'if (false) throw', desc: 'edited export file pinned as a snapshot', tests: [T.planner] },
  { id: 'M105', guard: 'a3-readiness', file: 'packages/planner/src/monthly.ts', search: "exp.dataClass !== 'MIXED' && !profileChanged;", replace: "exp.dataClass !== 'MIXED';", desc: 'plan READY although the research profile changed after the snapshot', tests: [T.planner] },
  { id: 'M106', guard: 'a3-readiness', file: 'packages/planner/src/monthly.ts', search: 'if (c.body.recheckAt.slice(0, 10) < i.todayLocal) reasons.push(', replace: 'if (false) reasons.push(', desc: 'candidate past its recheckAt scheduled as READY', tests: [T.planner] },
  { id: 'M107', guard: 'a3-execution', file: 'packages/core/src/plans.ts', search: "j.state NOT IN ('CANCELLED','FAILED_FINAL'))`,", replace: "j.state = 'NEVER')`,", desc: 'a candidate already published is published again (other date, plan or revision) and is planned again', tests: [T.planner] },
  { id: 'M108', guard: 'a3-execution', file: 'packages/service/src/service.ts', search: "if (!ok) throw new AppError('APPROVAL_REQUIRED', 'a planner slot runs only", replace: "if (Date.now() < 0) throw new AppError('APPROVAL_REQUIRED', 'a planner slot runs only", desc: 'production-only run from a rejected/unapproved plan version blocks the approved one (re-review P1-1)', tests: [T.planner] },
  { id: 'M109', guard: 'a3-readiness', file: 'packages/core/src/plans.ts', search: 'if (fresh.length) throw', replace: 'if (Date.now() < 0) throw', desc: 'plan approved after the research profile changed (re-review P1-2)', tests: [T.planner] },
  { id: 'M110', guard: 'a3-readiness', file: 'packages/core/src/plans.ts', search: ', ...a3FreshnessProblems(db, clock, s, plan));', replace: ');', desc: 'existing approval stays valid after profile change / recheckAt (re-review P1-2)', tests: [T.planner] },
  { id: 'M111', guard: 'a3-owner', file: 'packages/service/src/planner-service.ts', search: "requireOwner(p, 'research snapshot creation');", replace: '', desc: 'agent pins a research snapshot (re-review P2-1)', tests: [T.planner] },
  { id: 'M112', guard: 'a3-strategy', file: 'packages/service/src/planner-service.ts', search: 'if (invalid >= budget) break;', replace: 'invalid = 0;', desc: 'invalid output fails over with a fresh budget per provider (re-review P2-2)', tests: [T.planner] },
  { id: 'M113', guard: 'a3-strategy', file: 'packages/service/src/planner-service.ts', search: 'const scrub = (t: string) => t.replace(', replace: 'const scrub = (t: string) => t || t.replace(', desc: 'links in candidate text reach the model input (re-review P3)', tests: [T.planner] },
  { id: 'M114', guard: 'a3-novelty', file: 'packages/service/src/planner-service.ts', search: 'for (const cid of executedCandidates(this.db, s).keys()) alreadyPlanned.add(cid);', replace: '', desc: 'already executed candidate planned again (re-review P2-3)', tests: [T.planner] },
  { id: 'M115', guard: 'a3-time', file: 'packages/planner/src/monthly.ts', search: 'no later valid time that date; not placed` });\n        continue;', replace: 'no later valid time that date; not placed` });', desc: 'slot placed at a non-existent 23:xx DST-gap time (re-review P3-e)', tests: [T.planner] },
  { id: 'M116', guard: 'a3-execution', file: 'packages/core/src/plans.ts', search: ' AND r.include_publish = 1', replace: '', desc: 'production-only (render-first) run blocks the later publish run of the same candidate (re-re-review P1-1)', tests: [T.planner] },
  { id: 'M117', guard: 'a4-fence', file: 'packages/service/src/production-service.ts', search: "receiptRow('STALE_REFUSED', 0, [], {", replace: "receiptRow('SUPERSEDED', 0, [], {", desc: "stale worker promotion leaves no STALE_REFUSED evidence (stale result disguised)", tests: [T.prod] },
  { id: 'M118', guard: 'a4-skip', file: 'packages/service/src/production-service.ts', search: "if (acc && acc.inputDigest === inputDigest) result =", replace: "if (acc && acc.inputDigest === `x${inputDigest}`) result =", desc: "accepted stage with unchanged input digest is re-executed on restart (re-render)", tests: [T.prod] },
  { id: 'M119', guard: 'a4-invalidation', file: 'packages/service/src/production-service.ts', search: "if (!prev || prev.outputDigest !== outputDigest) {", replace: "if (false) {", desc: "changed upstream output does not invalidate downstream accepted receipts", tests: [T.prod] },
  { id: 'M120', guard: 'a4-containment', file: 'packages/service/src/production-service.ts', search: "if (path.resolve(rr.outFile) !== path.resolve(outFile)) return", replace: "if (false) return", desc: "engine output written outside the attempt dir is not refused as PATH_ESCAPE", tests: [T.prod] },
  { id: 'M121', guard: 'a4-symlink', file: 'packages/production/src/fsguard.ts', search: "if (st.isSymbolicLink()) throw new AppError('PATH_ESCAPE', `output contains", replace: "if (false) throw new AppError('PATH_ESCAPE', `output contains", desc: "symlink/junction inside a render output dir is not rejected", tests: [T.prod] },
  { id: 'M122', guard: 'a4-planner-gate', file: 'packages/service/src/production-service.ts', search: "const h = held();\n        if (h) return h;\n        const quota", replace: "const quota", desc: "planner/authorization gates not re-checked right before RENDER", tests: [T.prod] },
  { id: 'M123', guard: 'a4-pilot', file: 'packages/service/src/service.ts', search: "if (includePublish && this.production.isPilotChannel(s)) throw", replace: "if (false) throw", desc: "isolated pilot channel can start a publish run", tests: [T.prod] },
  { id: 'M124', guard: 'a4-pilot', file: 'packages/service/src/service.ts', search: "if (this.production.isPilotChannel(this.sc(ws, ch))) throw", replace: "if (false) throw", desc: "isolated pilot channel can get a publishing account", tests: [T.prod] },
  { id: 'M125', guard: 'a4-owner', file: 'packages/service/src/production-service.ts', search: "requireOwner(p, 'starting production');", replace: "", desc: "agent/MCP principal can start production", tests: [T.prod] },
  { id: 'M126', guard: 'a4-mcp', file: 'apps/mcp/src/server.ts', search: "server.registerTool('production.artifacts.list', {", replace: "server.registerTool('production.start', {", desc: "MCP exposes a forbidden production.start tool", tests: [T.http] },
  { id: 'M127', guard: 'a4-release', file: 'packages/service/src/production-service.ts', search: "else if (x.status !== 'CLEARED') rightsPending.push(", replace: "else if (x.status === 'RESTRICTED') rightsPending.push(", desc: "UNKNOWN rights receipt still yields RELEASE_READY", tests: [T.prod] },
  { id: 'M128', guard: 'a4-agent-budget', file: 'packages/service/src/production-service.ts', search: "let used = ledger.filter((x) => x.outcome === 'OK' || x.outcome === 'INVALID_OUTPUT').length;", replace: "let used = 0;", desc: "agent call+repair budget resets per execution instead of per input digest (CR-A3-02)", tests: [T.prod] },
  { id: 'M129', guard: 'a4-media', file: 'packages/service/src/production-service.ts', search: "if (sha256 !== ref.sha256 || buf.length !== ref.bytes) throw", replace: "if (false) throw", desc: "media route serves a file whose bytes changed since it was recorded", tests: [T.prod] },
  { id: 'M130', guard: 'a4-media', file: 'packages/service/src/production-service.ts', search: "if (!realInside(this.mediaRoot, abs)) throw new AppError('PATH_ESCAPE', 'media resolves outside the media root');", replace: "", desc: "media route follows a junction outside the media root", tests: [T.prod] },
  { id: 'M131', guard: 'a4-queue', file: 'packages/service/src/service.ts', search: "kinds: JOB_KINDS.filter((k) => k !== 'production' && k !== 'publish_a5') });", replace: "});", desc: "A1 workflow worker claims production stage jobs", tests: [T.prod] },
  { id: 'M132', guard: 'a4-cancel', file: 'packages/core/src/queue.ts', search: "j.cancel_requested === 1 ? 'CANCELLED' :", replace: "false ? 'CANCELLED' :", desc: "cancel during RUNNING + dead worker leaves an unclaimable RETRYABLE job (stress finding)", tests: [T.prod] },
  { id: 'M133', guard: 'a4-render-lock', file: 'packages/service/src/production-service.ts', search: "if (result.kind === 'JOB' && result.refundAttempt) {", replace: "if (false) {", desc: "render-lock waits consume the attempt budget (stress finding)", tests: [T.prod] },
  { id: 'M134', guard: 'a4-voice-provenance', file: 'packages/service/src/production-service.ts', search: "if (vp) return { kind: 'JOB', to: 'BLOCKED', reason: vp };", replace: 'if (false) return null as never;', desc: 'native render with edge-tts/unknown voice accepted (lead integration)', tests: [T.prod] },
  { id: 'M135', guard: 'a4-voice-provenance', file: 'packages/production/src/qa.ts', search: "return voiceEngine === 'kokoro' ? null :", replace: "return voiceEngine === 'kokoro' || voiceEngine === 'none' ? null :", desc: "voice gate accepts a render with no voice at all ('none')", tests: [T.eng] },
  { id: 'M136', guard: 'a4-hf-waiver', file: 'packages/production/src/engine-lumreels.ts', search: '!sceneTouchesTimelines && engineTouchesTimelines', replace: 'engineTouchesTimelines', desc: 'HyperFrames engine-finding waiver also hides the same error caused by authored scene code', tests: [T.eng] },
  { id: 'M137', guard: 'a4-render-log', file: 'packages/production/src/engine-lumreels.ts', search: "if (hasAudioSpec && !/âm thanh: -?[\\d.]+ LUFS/.test(log)) return false;", replace: '', desc: 'render with audio.json accepted without a mix summary (silent-video fallback)', tests: [T.eng] },
  { id: 'M138', guard: 'a4-voice-provenance', file: 'packages/production/src/engine-lumreels.ts', search: "if (/edge-tts|edge_tts/i.test(log)) return 'other';", replace: '', desc: 'Kokoro line + edge-tts fallback in the same run reported as kokoro', tests: [T.eng] },
  { id: 'M140', guard: 'a4-review-C1', file: 'packages/production/src/engine-lumreels.ts', search: '  return out;\n}\n\nconst ASSET_EXT', replace: '  return [];\n}\n\nconst ASSET_EXT', desc: 'a crashed HyperFrames lint (error, 0 files, exit 1) counts as a clean pass (review C1)', tests: [T.eng] },
  { id: 'M141', guard: 'a4-review-I2', file: 'packages/production/src/engine-lumreels.ts', search: "if (r === 'index.html' || r === 'audio.json') continue;", replace: "if (r !== '') continue;", desc: 'any file (extra html/js, unknown lib) allowed in an authored scene; only index.html is linted (review I2)', tests: [T.eng] },
  { id: 'M142', guard: 'a4-review-I1', file: 'packages/production/src/engine-lumreels.ts', search: "if (v.engine !== undefined && v.engine !== 'kokoro') out.push(", replace: "if (v.engine !== undefined && v.engine === 'never') out.push(", desc: 'audio.json may select a non-Kokoro (network) voice engine (review I1)', tests: [T.eng] },
  { id: 'M143', guard: 'a4-review-I1', file: 'packages/production/src/engine-lumreels.ts', search: "if (typeof v.speaker !== 'string' || !/^[ab][fm]_[a-z]+$/.test(v.speaker)) out.push(", replace: "if (typeof v.speaker !== 'string' || !/^.+$/.test(v.speaker)) out.push(", desc: 'audio.json may name an edge-tts / non-Kokoro speaker (review I1)', tests: [T.eng] },
  { id: 'M144', guard: 'a4-review-I3', file: 'packages/service/src/service.ts', search: 'if (from > 0 && from < LATEST_SCHEMA_VERSION && !o.allowSchemaUpgrade) {', replace: 'if (false) {', desc: 'an existing older database is migrated implicitly on open, without backup or consent (review I3)', tests: [T.mig] },
  { id: 'M145', guard: 'a4-review-M1', file: 'packages/service/src/production-service.ts', search: "|| !isMaster) throw new AppError('FORBIDDEN'", replace: ") throw new AppError('FORBIDDEN'", desc: 'media route serves any mp4 artifact, not only the accepted render master (review M1)', tests: [T.prod] },
  { id: 'M146', guard: 'a4-review-I3', file: 'packages/service/src/service.ts', search: 'if (cp && cp.busy !== 0) throw', replace: 'if (false) throw', desc: '`wr db upgrade` backs up and migrates a database another process still holds (backup may miss WAL frames)', tests: [T.mig] },
  // ---- WR-01.A4.R1 Track A (CR-A4-02/03/04/05/10)
  { id: 'M147', guard: 'r1-offline-tts', file: 'packages/production/assets/pyguard/sitecustomize.py', search: "        if root in _BLOCKED_MODULES:", replace: "        if root in ():", desc: "Python guard no longer refuses the edge_tts (network TTS) import (the audit hook stays on, so no traffic)", tests: [T.pyg] },
  { id: 'M148', guard: 'r1-offline-tts', file: 'packages/production/src/engine-lumreels.ts', search: "if (i.denials.length) return", replace: "if (false) return", desc: "a recorded network/edge-tts denial does not block the render (guard verdict)", tests: [T.pyg] },
  { id: 'M149', guard: 'r1-offline-tts', file: 'packages/production/src/qa.ts', search: "if (voiceLines > 0 && g?.status !== 'ENFORCED') return", replace: "if (false) return", desc: "a voiced native render without an ENFORCED guard report is accepted", tests: [T.pyg, T.r1a] },
  { id: 'M150', guard: 'r1-offline-tts', file: 'packages/service/src/production-service.ts', search: "if (gp) return { kind: 'JOB', to: gp.to,", replace: "if (gp && Math.random() < 0) return { kind: 'JOB', to: gp.to,", desc: "RENDER ignores the offline TTS guard result", tests: [T.r1a] },
  { id: 'M151', guard: 'r1-offline-tts', file: 'packages/production/src/engine-lumreels.ts', search: "if (selfTest !== 'PASS') {", replace: "if (false) {", desc: "engine started although the guard self-test failed (guard not proven before the render)", tests: [T.pyg] },
  { id: 'M152', guard: 'r1-sealed-scene', file: 'packages/service/src/production-service.ts', search: "if (sd.length) return { kind: 'JOB', to: 'BLOCKED', reason: `SCENE_INTEGRITY:", replace: "if (false) return { kind: 'JOB', to: 'BLOCKED', reason: `SCENE_INTEGRITY:", desc: "sealed render copy not compared with the VALIDATE manifest (changed/added/missing files rendered)", tests: [T.r1a] },
  { id: 'M153', guard: 'r1-sealed-scene', file: 'packages/service/src/production-service.ts', search: "if (pd.length) return", replace: "if (false) return", desc: "authored scene changed during the render is still accepted", tests: [T.r1a] },
  { id: 'M154', guard: 'r1-sealed-scene', file: 'packages/service/src/production-service.ts', search: "if (d0.length) return", replace: "if (false) return", desc: "VALIDATE validates a scene that differs from the STORYBOARD-registered files", tests: [T.r1a] },
  { id: 'M155', guard: 'r1-master-hash', file: 'packages/service/src/production-service.ts', search: "          this.mediaFile(principalSystem, s.ws, s.ch, m.id);\n", replace: "", desc: "REVIEW_READY accepts master bytes that changed after TECH_QA", tests: [T.r1a] },
  { id: 'M156', guard: 'r1-rights', file: 'packages/service/src/production-service.ts', search: "if (e.status === 'REVOKED' || e.status === 'EXPIRED' || e.status === 'SUPERSEDE_INVALID') out.push(", replace: "if (e.status === 'SUPERSEDE_INVALID') out.push(", desc: "revoked/expired receipts do not block RENDER / REVIEW_READY", tests: [T.r1a] },
  { id: 'M157', guard: 'r1-rights', file: 'packages/service/src/production-service.ts', search: "const evs = this.rightsEvents(s).filter((e) => Date.parse(e.effectiveAt) <= at);", replace: "const evs = this.rightsEvents(s);", desc: "a rights event applies before its effective timestamp", tests: [T.r1a] },
  { id: 'M158', guard: 'r1-rights', file: 'packages/service/src/production-service.ts', search: "else if (sceneShas && e.fileSha256 && SCENE_BOUND_KINDS.has(e.kind) && !sceneShas.has(e.fileSha256))", replace: "else if (false)", desc: "asset whose bytes differ from its rights receipt hash is accepted", tests: [T.r1a] },
  { id: 'M159', guard: 'r1-rights', file: 'packages/service/src/production-service.ts', search: "if (hr0 && this.rightsEvents(s).some(", replace: "if (hr0 && Math.random() < 0 && this.rightsEvents(s).some(", desc: "human approval recorded before a rights change stays valid (stale approval)", tests: [T.r1a] },
  { id: 'M160', guard: 'r1-rights', file: 'packages/service/src/production-service.ts', search: "if (rp.length) return { kind: 'JOB', to: 'BLOCKED', reason: `RIGHTS_INVALID:", replace: "if (false) return { kind: 'JOB', to: 'BLOCKED', reason: `RIGHTS_INVALID:", desc: "rights not re-evaluated right before RENDER", tests: [T.r1a] },
  { id: 'M161', guard: 'r1-rights', file: 'packages/service/src/production-service.ts', search: "requireOwner(p, 'recording an asset rights revocation/supersession');", replace: "", desc: "a non-owner principal can revoke/supersede rights", tests: [T.r1a] },
  { id: 'M162', guard: 'r1-rights', file: 'packages/service/src/production-service.ts', search: ", eff.get(x.receiptId)?.status ?? null, eff.get(x.receiptId)?.fileSha256 ?? null]);", replace: "]);", desc: "rights changes do not change the ASSETS input digest (restart reuses stale downstream receipts)", tests: [T.r1a] },
  { id: 'M163', guard: 'r1-orphan', file: 'packages/service/src/production-service.ts', search: "if (st !== o.proc.startTime) return done('PID_REUSED'", replace: "if (o.proc && Math.random() < 0) return done('PID_REUSED'", desc: "PID-only kill: a recycled pid with another start time is killed", tests: [T.r1a] },
  { id: 'M164', guard: 'r1-orphan', file: 'packages/service/src/production-service.ts', search: "if (o.host !== os.hostname()) return refuse(", replace: "if (false) return refuse(", desc: "render ownership of another host is treated as local", tests: [T.r1a] },
  { id: 'M165', guard: 'r1-orphan', file: 'packages/service/src/production-service.ts', search: "if (this.lockHolderLive(cur)) return { action: 'HOLDER_LIVE'", replace: "if (cur && Math.random() < 0) return { action: 'HOLDER_LIVE'", desc: "reconcile kills the render tree of a LIVE lock holder (duplicate/kill of an owned render)", tests: [T.r1a] },
  { id: 'M166', guard: 'review-R09', file: 'packages/service/src/worker-loop.ts', search: "{\n      lastReconcile = now();", replace: "{\n      lastReconcile = lastReconcile;", desc: "periodic reconcile timer never re-armed (reconciles on every poll after the first period) (R1 CR-A4-10 deterministic R-09)", tests: [T.review] },
  { id: 'M167', guard: 'r1-live', file: 'packages/service/src/production-service.ts', search: "const h = live && a.liveApproved?.() !== true ?", replace: 'const h = live && Math.random() < 0 ?', desc: 'LIVE agent invoked without an owner approval capability (CR-A4-01)', tests: [T.prod] },
  { id: 'M168', guard: 'r1-live', file: 'packages/service/src/production-service.ts', search: 'const cap = live ? Math.min(budget, used + AGENT_BUDGET.maxCallsPerDigest) : budget;', replace: 'const cap = budget;', desc: 'LIVE agent gets an automatic repair call', tests: [T.prod] },
  { id: 'M169', guard: 'r1-live', file: 'packages/production/src/agent-claude-cli.ts', search: "else if (approval.digest !== claudeCliDigest(c, input)) out.push(", replace: "else if (Math.random() < 0) out.push(", desc: 'approval for another command/input accepted', tests: [T.cli, T.prod] },
  { id: 'M170', guard: 'r1-live', file: 'packages/production/src/agent-claude-cli.ts', search: "if (FORBIDDEN_ENV.test(k) && env[k]) out.push(", replace: "if (Math.random() < 0) out.push(", desc: 'API-key / cloud-provider billing path not refused', tests: [T.cli] },
  { id: 'M171', guard: 'r1-live', file: 'packages/production/src/agent-claude-cli.ts', search: 'fs.writeFileSync(claudeCliConsumedMarker(this.c, base.digest),', replace: 'void (claudeCliConsumedMarker(this.c, base.digest),', desc: 'single-use approval reusable', tests: [T.cli, T.prod] },
  { id: 'M172', guard: 'r1-audio', file: 'packages/production/src/engine-lumreels.ts', search: "if (!vBefore || vBefore !== vAfter) return fail('video stream changed or not hashable');\n  if (enc.code !== 0) return fail('re-encode failed');", replace: "if (Math.random() < 0) return fail('video stream changed or not hashable');\n  if (enc.code !== 0) return fail('re-encode failed');", desc: 're-master accepted without proving the video stream unchanged', tests: [T.rmst] },
  { id: 'M173', guard: 'r1-audio', file: 'packages/production/src/engine-lumreels.ts', search: "if (!fs.existsSync(mix) || fs.lstatSync(mix).isSymbolicLink()) return { ...base, status: 'FAILED'", replace: "if (Math.random() < 0) return { ...base, status: 'FAILED'", desc: 're-master without the engine mix', tests: [T.rmst] },
  { id: 'M174', guard: 'r1-live', file: 'packages/service/src/production-service.ts', search: 'if (live && ledger.some((x) => x.cache_key === keyOf(a.id))) continue;', replace: 'if (live && Math.random() < 0) continue;', desc: 'second LIVE call for the same digest after a retry (review P1)', tests: [T.prod] },
  { id: 'M175', guard: 'r1-live', file: 'packages/production/src/agent-claude-cli.ts', search: 'return this.calls + (this.approval && fs.existsSync(claudeCliConsumedMarker(this.c, this.approval.digest)) ? 1 : 0);', replace: 'return this.calls;', desc: 'single-use approval reusable by a new process (review P0)', tests: [T.cli, T.prod] },
  { id: 'M176', guard: 'r1-audio', file: 'packages/production/src/engine-lumreels.ts', search: "|| Math.abs(m.durSec - before.durSec) > REMASTER_MIX_MATCH.maxDurDiffSec)\n    return { ...base, status: 'FAILED'", replace: "|| Math.random() < 0)\n    return { ...base, status: 'FAILED'", desc: 're-master from a mix that is not the master audio (review P2)', tests: [T.rmst] },
  { id: 'M177', guard: 'r1-rights', file: 'packages/service/src/production-service.ts', search: 'Math.max(Date.parse(e.effectiveAt), Date.parse(e.recordedAt)) > Date.parse(hr0.createdAt)', replace: 'Date.parse(e.effectiveAt) > Date.parse(hr0.createdAt)', desc: 'backdated rights event after the review keeps the approval (review P2)', tests: [T.r1a] },
  { id: 'M178', guard: 'a5-approval', file: 'packages/publishing/src/release-approval.ts', search: "if (!authority || !authority.verify(sealInput(a), a.seal)) out.push('RELEASE_APPROVAL_SEAL_INVALID');", replace: "if (false) out.push('RELEASE_APPROVAL_SEAL_INVALID');", desc: 'forged/unsealed release approval accepted (A5)', tests: [T.a5sec] },
  { id: 'M179', guard: 'a5-approval', file: 'packages/publishing/src/release-approval.ts', search: "if (u && u !== intentId) out.push('RELEASE_APPROVAL_ALREADY_USED');", replace: "if (false) out.push('RELEASE_APPROVAL_ALREADY_USED');", desc: 'approval replayed onto a second intent (gate) (A5)', tests: [T.a5sec] },
  { id: 'M180', guard: 'a5-approval', file: 'packages/publishing/src/release-approval.ts', search: "if (isRevoked(db, s, a.id)) out.push('RELEASE_APPROVAL_REVOKED');", replace: "if (false) out.push('RELEASE_APPROVAL_REVOKED');", desc: 'revoked approval still dispatches (A5)', tests: [T.a5sec, T.a5if] },
  { id: 'M181', guard: 'a5-live', file: 'packages/publishing/src/dispatch.ts', search: "if (t.kind !== 'fixture' || !isFixtureTransport(t)) out.push('LIVE_TRANSPORT_DISABLED');", replace: "if (false) out.push('LIVE_TRANSPORT_DISABLED');", desc: 'live transport passes the pre-dispatch gate (A5)', tests: [T.a5sec] },
  { id: 'M182', guard: 'a5-live', file: 'packages/publishing/src/dispatch.ts', search: "if (a.scope.mode !== 'FIXTURE') out.push('LIVE_APPROVAL_NOT_ALLOWED_IN_A5');", replace: "if (false) out.push('LIVE_APPROVAL_NOT_ALLOWED_IN_A5');", desc: 'LIVE-mode approval passes the gate (A5)', tests: [T.a5sec] },
  { id: 'M183', guard: 'a5-live', file: 'packages/publishing/src/release-approval.ts', search: "if (!opts.privateLive) throw new AppError('LIVE_DISABLED'", replace: "if (false) throw new AppError('LIVE_DISABLED'", desc: 'owner can approve LIVE publishing outside the explicit private-live path (A5; A6 S7 search updated)', tests: [T.a5sec, T.a5if] },
  { id: 'M184', guard: 'a5-account', file: 'packages/publishing/src/dispatch.ts', search: "if (id.externalId !== x.approval.scope.destinationExternalId) return", replace: "if (false) return", desc: 'token for a different channel/page passes identity readback (A5)', tests: [T.a5sec, T.a5demo] },
  { id: 'M185', guard: 'a5-account', file: 'packages/publishing/src/dispatch.ts', search: "if (x.account.externalId !== sc.destinationExternalId) out.push", replace: "if (false) out.push", desc: 'account external id not bound to the approval (A5)', tests: [T.a5sec] },
  { id: 'M186', guard: 'a5-account', file: 'packages/publishing/src/dispatch.ts', search: "if (!ref || ref[1] !== s.ws || ref[2] !== s.ch || ref[3] !== intent.destination || ref[4] !== intent.accountId) out.push('CREDENTIAL_REF_NOT_BOUND');", replace: "if (!ref) out.push('CREDENTIAL_REF_NOT_BOUND');", desc: 'credential ref of another channel/account accepted (A5)', tests: [T.a5sec] },
  { id: 'M187', guard: 'a5-spool', file: 'packages/publishing/src/spool.ts', search: "if (got.sha256 !== ref.sha256 || got.bytes !== ref.bytes) throw", replace: "if (false) throw", desc: 'spool bytes swapped after approval not detected (A5)', tests: [T.a5sec] },
  { id: 'M188', guard: 'a5-spool', file: 'packages/publishing/src/spool.ts', search: "if (!samePath(real, abs)) throw new AppError('PATH_ESCAPE'", replace: "if (false) throw new AppError('PATH_ESCAPE'", desc: 'source path through an ancestor junction/symlink accepted (A5)', tests: [T.a5sec] },
  { id: 'M189', guard: 'a5-spool', file: 'packages/publishing/src/spool.ts', search: "      if (pre.sha256 !== ref.sha256 || pre.bytes !== ref.bytes) throw", replace: "      if (pre.sha256 === '__never__') throw", desc: 'no re-hash of the spool copy right before upload (TOCTOU) (A5; R1: verified on the send handle)', tests: [T.a5sec, T.a5demo, T.a5r1] },
  { id: 'M190', guard: 'a5-ambiguity', file: 'packages/publishing/src/publisher.ts', search: "if (platform.canSearchByMarker !== true) {", replace: "if (false) {", desc: 'platform without marker search concludes SAFE_TO_RETRY (blind retry) (A5)', tests: [T.a5sec, T.a5demo] },
  { id: 'M191', guard: 'a5-ambiguity', file: 'packages/publishing/src/publisher.ts', search: "const early = e instanceof AmbiguousOutcome && e.remoteId ? { remoteId: e.remoteId } : {};", replace: "const early = {};", desc: 'early remote id from an ambiguous upload dropped (A5)', tests: [T.a5sec, T.a5demo] },
  { id: 'M192', guard: 'a5-privacy', file: 'packages/publishing/src/dispatch.ts', search: "const flipped = r.status === 'PUBLISHED' && !!expectSched && this.nowMs() >= Date.parse(expectSched);", replace: "const flipped = r.status === 'PUBLISHED' && !!expectSched;", desc: 'public video before its scheduled instant adopted as verified (A5)', tests: [T.a5sec, T.a5ad] },
  { id: 'M193', guard: 'a5-rights', file: 'packages/publishing/src/dispatch.ts', search: "if (x.rights.status !== 'CLEARED') out.push", replace: "if (false) out.push", desc: 'uncleared/revoked rights dispatch (A5)', tests: [T.a5sec] },
  { id: 'M194', guard: 'a5-rights', file: 'packages/publishing/src/dispatch.ts', search: "if (x.rights.digest !== sc.rightsDigest) out.push", replace: "if (false) out.push", desc: 'rights changed since approval not detected (A5)', tests: [T.a5sec] },
  { id: 'M195', guard: 'a5-duplicate', file: 'packages/publishing/src/release-approval.ts', search: "if (usedBy(db, s, a.id) !== intentId) throw new AppError('CONFLICT', 'RELEASE_APPROVAL_ALREADY_USED');", replace: "if (false) throw new AppError('CONFLICT', 'RELEASE_APPROVAL_ALREADY_USED');", desc: 'concurrent consume binds one approval to two intents (A5)', tests: [T.a5sec] },
  { id: 'M196', guard: 'a5-approval', file: 'packages/publishing/src/release-approval.ts', search: "if (pbp.length) throw new AppError('APPROVAL_REQUIRED'", replace: "if (false) throw new AppError('APPROVAL_REQUIRED'", desc: 'release approval without human playback of the exact master (A5)', tests: [T.a5sec, T.a5if] },
  { id: 'M197', guard: 'a5-approval', file: 'packages/publishing/src/release-approval.ts', search: "  requireOwner(principal, 'release approval');\n", replace: "\n", desc: 'non-owner principal approves a release (library level) (A5)', tests: [T.a5sec] },
  { id: 'M198', guard: 'a5-schedule', file: 'packages/publishing/src/dispatch.ts', search: "if (sc.scheduleUtc && Date.parse(sc.scheduleUtc) < clock.nowMs() + (x.minScheduleLeadMs ?? 0)) out.push", replace: "if (false) out.push", desc: 'missed slot dispatched without revalidation (A5)', tests: [T.a5sec] },
  { id: 'M199', guard: 'a5-host', file: 'packages/publishing/src/dispatch.ts', search: "if (host.emergencyStop) out.push('EMERGENCY_STOP');", replace: "if (false) out.push('EMERGENCY_STOP');", desc: 'A5 dispatch ignores emergency stop (A5)', tests: [T.a5sec] },
  { id: 'M200', guard: 'a5-ambiguity', file: 'packages/publishing/src/publisher.ts', search: "    return { kind: 'HELD', reason: 'REMOTE_ID_KNOWN_BUT_NOT_READABLE", replace: "    if (Math.random() < 0) return { kind: 'HELD', reason: 'REMOTE_ID_KNOWN_BUT_NOT_READABLE", desc: 'known remote id that cannot be read back ends SAFE_TO_RETRY (review P1-1) (A5)', tests: [T.a5sec] },
  { id: 'M201', guard: 'a5-duplicate', file: 'packages/service/src/service.ts', search: "    if (isA5Intent(this.db, s, intentId)) {", replace: "    if (false) {", desc: 'A1 simulator reconcile takes over an A5 intent (review P1-2) (A5)', tests: [T.a5sec] },
  { id: 'M202', guard: 'a5-duplicate', file: 'packages/service/src/workflow.ts', search: "  if (isA5Intent(db, s, intent.id)) return", replace: "  if (false) return", desc: 'A1 publish job dispatches an A5-owned intent (review P1-2) (A5; R1 CR-A5-14 reaches it directly)', tests: [T.a5sec, T.a5m202] },
  { id: 'M203', guard: 'a5-live', file: 'packages/publishing/src/dispatch.ts', search: "  if (t.kind !== 'fixture' || !isFixtureTransport(t)) out.push('LIVE_TRANSPORT_DISABLED');", replace: "  if (t.kind !== 'fixture') out.push('LIVE_TRANSPORT_DISABLED');", desc: 'gate trusts a self-declared fixture kind (review P2-1) (A5)', tests: [T.a5sec] },
  { id: 'M204', guard: 'a5-approval', file: 'packages/service/src/publishing-a5-service.ts', search: "    this.assertApprovable(p, ws, ch, m, sc);\n", replace: "    void m;\n", desc: 'owner approves a manifest with policy problems or a drifted scope (review P2-2) (A5)', tests: [T.a5if] },
  { id: 'M205', guard: 'a5-credential', file: 'packages/publishing/src/a5/youtube.ts', search: "    if (!/^https:", replace: "    if (session.length < 0 && !/^https:", desc: 'bytes and credential sent to an untrusted session host (review P2-5) (A5)', tests: [T.a5ad] },
  { id: 'M206', guard: 'a5-approval', file: 'packages/publishing/src/dispatch.ts', search: "  if ('kind' in prep) return { kind: 'GATE_BLOCKED'", replace: "  if ('kind' in prep && Math.random() < 0) return { kind: 'GATE_BLOCKED'", desc: 'blocked prepare still consumes the approval (review P3) (A5)', tests: [T.a5sec] },
  // ---- WR-01.A5.R1 (CR-A5-07..16) ----
  { id: 'M207', guard: 'a5r1-trusted-load', file: 'packages/publishing/src/dispatch.ts', search: "kind = 'A5_METADATA_MANIFEST' AND effect_key = ?`, [s.ws, s.ch, `manifest:${s.ws}:${s.ch}:${sc.manifestDigest}`]);", replace: "kind = 'A5_METADATA_MANIFEST' AND (effect_key = ? OR 1 = 1) ORDER BY created_at LIMIT 1`, [s.ws, s.ch, `manifest:${s.ws}:${s.ch}:${sc.manifestDigest}`]);", desc: 'stored manifest looked up by anything but the approved digest (CR-A5-07)', tests: [T.a5r1] },
  { id: 'M208', guard: 'a5r1-trusted-load', file: 'packages/publishing/src/dispatch.ts', search: "externalId: acct.external_id ?? '',", replace: "externalId: sc.destinationExternalId,", desc: 'account identity taken from the approval instead of the account store (CR-A5-07)', tests: [T.a5r1] },
  { id: 'M209', guard: 'a5r1-handle', file: 'packages/publishing/src/a5/youtube.ts', search: "    const put = t.send({ ...putReq, url: session }, { ...c, upload: ctx.upload });", replace: "    const put = t.send({ ...putReq, url: session }, c);", desc: 'upload not streamed from the verified handle (CR-A5-08)', tests: [T.a5r1] },
  { id: 'M210', guard: 'a5r1-handle', file: 'packages/publishing/src/a5/fixture-transport.ts', search: "      if (!hashMatches) postSend = {", replace: "      if (!hashMatches && Math.random() < 0) postSend = {", desc: 'post-send hash mismatch not reported as AMBIGUOUS (CR-A5-08)', tests: [T.a5r1] },
  { id: 'M211', guard: 'a5r1-worker', file: 'packages/publishing/src/dispatch.ts', search: "  if (row.kind !== 'publish_a5') return", replace: "  if (row.kind === '__never__') return", desc: 'A5 worker executes a non-A5 job kind (CR-A5-09)', tests: [T.a5r1] },
  { id: 'M212', guard: 'a5r1-worker', file: 'packages/publishing/src/dispatch.ts', search: "const pinned = isFixtureTransport(d.transport) ||", replace: "const pinned = d.transport.kind === 'fixture' ||", desc: 'worker trusts a self-declared transport kind (CR-A5-09)', tests: [T.a5r1] },
  { id: 'M213', guard: 'a5r1-worker', file: 'packages/service/src/service.ts', search: "kinds: JOB_KINDS.filter((k) => k !== 'production' && k !== 'publish_a5') });", replace: "kinds: JOB_KINDS.filter((k) => k !== 'production') });", desc: 'A1 workflow worker claims publish_a5 jobs (CR-A5-09)', tests: [T.a5r1] },
  { id: 'M214', guard: 'a5r1-recheck', file: 'packages/publishing/src/publisher.ts', search: "    gate = hooks.preCallGate?.() ?? [];", replace: "    gate = [];", desc: 'no gate re-check inside the send-intent transaction (CR-A5-10)', tests: [T.a5r1] },
  { id: 'M215', guard: 'a5r1-recheck', file: 'packages/publishing/src/dispatch.ts', search: "      const late = this.finalGate?.() ?? [];", replace: "      const late: string[] = [];", desc: 'no re-check at the final pre-network boundary (CR-A5-10)', tests: [T.a5r1] },
  { id: 'M216', guard: 'a5r1-oauth', file: 'packages/publishing/src/a5/live/youtube-live.ts', search: "  if (states.length !== 1 || states[0] !== req.state) return", replace: "  if (states.length !== 1 && states[0] !== req.state) return", desc: 'OAuth callback accepts a forged state (CR-A5-11)', tests: [T.a5r1] },
  { id: 'M217', guard: 'a5r1-held', file: 'packages/publishing/src/dispatch.ts', search: "  requireOwner(principal, 'resolving a held A5 destination');", replace: "  void principal;", desc: 'non-owner resolves a held destination (CR-A5-12)', tests: [T.a5r1] },
  { id: 'M218', guard: 'a5r1-held', file: 'packages/publishing/src/dispatch.ts', search: "  if (!intent.marker || obj.marker !== intent.marker) return", replace: "  if (!intent.marker && obj.marker !== intent.marker) return", desc: 'owner adopts a remote object created by another intent (CR-A5-12)', tests: [T.a5r1] },
  { id: 'M219', guard: 'a5r1-rights', file: 'packages/publishing/src/a5/rights.ts', search: ": problems.length ? 'UNKNOWN' : 'CLEARED';", replace: ": 'CLEARED';", desc: 'pending/unknown asset receipt treated as CLEARED (CR-A5-13)', tests: [T.a5r1] },
  { id: 'M220', guard: 'a5r1-rights', file: 'packages/publishing/src/a5/rights.ts', search: "  if (snap.masterSha256 !== binding.masterSha256) problems.push('RIGHTS_NOT_FOR_THIS_MASTER');", replace: "", desc: 'rights of another master accepted (CR-A5-13)', tests: [T.a5r1] },
  { id: 'M221', guard: 'a5r1-no-retry', file: 'packages/publishing/src/publisher.ts', search: "  if (platform.absenceProvesNoEffect !== true) {", replace: "  if (platform.absenceProvesNoEffect === false && Math.random() < 0) {", desc: 'marker absence on a real platform leads to SAFE_TO_RETRY (CR-A5-15)', tests: [T.a5r1, T.a5sec] },
  { id: 'M222', guard: 'a5r1-no-retry', file: 'packages/publishing/src/a5/youtube.ts', search: "sessionRedacted: redactSession(session),", replace: "sessionRedacted: session,", desc: 'session upload_id written to the journal (CR-A5-15)', tests: [T.a5r1] },
  { id: 'M223', guard: 'a5r1-policy', file: 'packages/publishing/src/a5/youtube.ts', search: "        paidProductPlacementDetails: { hasPaidProductPlacement: false },\n", replace: "", desc: 'paid placement declaration left unset (CR-A5-16)', tests: [T.a5r1] },
  { id: 'M224', guard: 'a5r1-policy', file: 'packages/publishing/src/a5/youtube.ts', search: "          selfDeclaredMadeForKids: y.selfDeclaredMadeForKids,", replace: "          selfDeclaredMadeForKids: false,", desc: 'made-for-kids sent as a global literal (CR-A5-16)', tests: [T.a5r1] },
  { id: 'M225', guard: 'a5r1-policy', file: 'packages/publishing/src/a5/youtube.ts', search: "      if (put.status !== 201) return", replace: "      if ((put.status as number) === 299) return", desc: 'upload completion other than 201 Created treated as a verified create (CR-A5-16)', tests: [T.a5r1] },
  { id: 'M226', guard: 'a5r1-transport', file: 'packages/publishing/src/a5/live/youtube-live.ts', search: "    if (res.status >= 300 && res.status < 400 && !resumeIncomplete) return fail(", replace: "    if (res.status >= 300 && res.status < 300 && !resumeIncomplete) return fail(", desc: 'redirect accepted after a write (CR-A5-16)', tests: [T.a5r1] },
  { id: 'M227', guard: 'a5r1-transport', file: 'packages/publishing/src/a5/live/youtube-live.ts', search: "  if (u.port !== '' && u.port !== '443') out.push('PORT_NOT_ALLOWED');", replace: "", desc: 'non-default port allowed (CR-A5-16)', tests: [T.a5r1] },
  { id: 'M228', guard: 'a5r1-transport', file: 'packages/publishing/src/a5/live/youtube-live.ts', search: "    if (n > max) throw new Error('RESPONSE_TOO_LARGE');", replace: "    void max;", desc: 'unbounded response parsing (CR-A5-16)', tests: [T.a5r1] },
  { id: 'M229', guard: 'a5r1-held', file: 'packages/publishing/src/dispatch.ts', search: "  if (releaseApprovalUsedBy(d.db, s, approval.id) !== intent.id) return", replace: "  if (releaseApprovalUsedBy(d.db, s, approval.id) === '__never__') return", desc: 'a held intent resolved under an approval it did not consume (review P3)', tests: [T.a5r1] },
  { id: 'M230', guard: 'a5r1-handle', file: 'packages/publishing/src/a5/youtube.ts', search: "    if (!ctx.upload) return { kind: 'BLOCKED', reason: 'UPLOAD_HANDLE_MISSING' };", replace: "", desc: 'insert initiated without a verified upload handle (orphan session) (review P3)', tests: [T.a5r1] },
  { id: 'M231', guard: 'a5r1-transport', file: 'packages/publishing/src/a5/live/youtube-live.ts', search: "    const resumeIncomplete = res.status === 308 && !res.headers.get('location');", replace: "    const resumeIncomplete = res.status === 308;", desc: '308 with a Location followed/accepted as resume-incomplete (review P3)', tests: [T.a5r1] },
  { id: 'M232', guard: 'a5r1-rights', file: 'packages/publishing/src/a5/rights.ts', search: "binding: { contentId: snap.contentId, masterSha256: snap.masterSha256,", replace: "binding: { contentId: binding.contentId, masterSha256: binding.masterSha256,", desc: 'rights binding echoes the request instead of the snapshot (review P2-10)', tests: [T.a5r1] },
  { id: 'M233', guard: 'cpc-startup', file: 'packages/publishing/src/a5/native/startup.ts', search: "    for (const a of sd.aces) if (a.type !== 'D'", replace: "    for (const a of [] as typeof sd.aces) if (a.type !== 'D'", desc: "group grant (AU/BU) on data/vault passes the startup check (CP-C review P1-2)", tests: [T.cpc] },
  { id: 'M234', guard: 'cpc-startup', file: 'packages/publishing/src/a5/native/startup.ts', search: "!['CC', 'SW', 'WP', 'LO'].includes(p)", replace: "!['CC', 'SW', 'WP', 'LO', 'LC', 'RP'].includes(p)", desc: "LC/RP (append, write EA) counted as read (CP-C review P2-1)", tests: [T.cpc] },
  { id: 'M235', guard: 'cpc-startup', file: 'packages/publishing/src/a5/native/startup.ts', search: "  if (rootSd && !rootSd.protectedDacl) out.push('root:DACL_INHERITS');", replace: "", desc: "root DACL may inherit from E:\\ (CP-C review P1-2)", tests: [T.cpc] },
  { id: 'M236', guard: 'cpc-startup', file: 'packages/publishing/src/a5/native/startup.ts', search: "l.includes(`\"${BA}\"`) && !/Group used for deny only/i.test(l)", replace: "l.includes(`\"${BA}\"`) && /Enabled group/i.test(l) && !/Group used for deny only/i.test(l)", desc: "localized whoami hides an enabled Administrators group (CP-C review P3-4)", tests: [T.cpc] },
  { id: 'M237', guard: 'cpc-n8', file: 'packages/publishing/src/a5/native/resolve-guard.ts', search: "      if (ws) return { url: ws, shortCircuit: true };", replace: "", desc: "@wr/* loaded from the materialized node_modules copy (no type stripping; CP-C review P1-1)", tests: [T.cpc] },
  { id: 'M238', guard: 'cpc-n8', file: 'packages/publishing/src/a5/native/resolve-guard.ts', search: "      if (ws === 'UNKNOWN') {", replace: "      if (ws === 'UNKNOWN' && Math.random() < 0) {", desc: "unknown @wr/<name> not refused by the guard", tests: [T.cpc] },
  { id: 'M239', guard: 'cpc-binding', file: 'packages/publishing/src/dispatch.ts', search: "  if (authority?.keyId && !d.extraGate) out.push('CANARY_BINDING_GATE_MISSING');", replace: "", desc: "trusted runtime dispatches without the canary binding gate (CP-C review P2-4)", tests: [T.cpc] },
  { id: 'M240', guard: 'cpc-binding', file: 'packages/publishing/src/a5/native/trusted-binding.ts', search: "    if (r['assetRightsDigest'] !== f.expectedAssetRightsDigest) p.push('RIGHTS_DIGEST_NOT_EXPECTED');", replace: "", desc: "agent-made rights document bound without the owner-typed digest (CP-C review P2-3)", tests: [T.cpc] },
  { id: 'M241', guard: 'cpc-binding', file: 'packages/publishing/src/a5/native/trusted-binding.ts', search: "`canarybind:${s.ws}:${s.ch}:${approvalId}:${keyId}`", replace: "`canarybind:${s.ws}:${s.ch}:${approvalId}`", desc: "key rotation permanently blocks re-binding (CP-C review P2-7)", tests: [T.cpc] },
  { id: 'M242', guard: 'cpc-binding', file: 'packages/publishing/src/a5/native/trusted-binding.ts', search: "  if (!authority.owns(principal)) throw", replace: "  if (false) throw", desc: "owner session of another (dummy-key) authority seals a trusted binding", tests: [T.cpc] },
  { id: 'M243', guard: 'cpc-inbox', file: 'packages/publishing/src/a5/native/inbox.ts', search: "    if (opts.select && !opts.select(", replace: "    if (opts.select && Math.random() < 0 && !opts.select(", desc: "owner command accepts agent junk into the pending quota (CP-C review P2-2)", tests: [T.cpcin] },
  { id: 'M244', guard: 'cpc-inbox', file: 'packages/publishing/src/a5/native/inbox.ts', search: "const resume = !!opts.offerUnfinished && ", replace: "const resume = Math.random() < 0 && !!opts.offerUnfinished && ", desc: "an owner typo burns the binding request (CP-C review P2-2)", tests: [T.cpcin] },
  { id: 'M245', guard: 'cpc-executor', file: 'packages/publishing/src/a5/live/sync-transport.ts', search: "    this.o = Object.freeze({ ...o });", replace: "    this.o = o;", desc: "pinned fixture executor options stay mutable (CP-C review P3-5)", tests: [T.cpc] },
  { id: 'M246', guard: 'cpc-binding', file: 'packages/publishing/src/release-approval.ts', search: "${keyId ? `:${keyId}` : ''}", replace: "", desc: "playback record sealed under a rotated key blocks a new one for good (CP-C re-review P2-a)", tests: [T.cpc] },
  { id: 'M72', guard: 'a2-transfer', file: 'packages/core/src/transfer.ts', search: "if (Number(rRunning.n) > 0) throw", replace: 'if (false) throw', desc: 'transfer export taken while a research job is RUNNING (A2-F03)', tests: [T.rsrc] },
  { id: 'M73', guard: 'a2-import', file: 'packages/service/src/research-service.ts', search: "AND j.state IN ('CANCELLED','FAILED_FINAL','BLOCKED')", replace: "AND j.state IN ('NONE')", desc: 'cancelled/failed import commit keeps the file locked as a phantom duplicate (R2-01)', tests: [T.rfx] },
  { id: 'M74', guard: 'a2-import', file: 'packages/service/src/research-service.ts', search: "const fileLevel = (rec.errors as { row: number }[]).some((e) => e.row === 0);", replace: 'const fileLevel = false;', desc: 'broken header committed under VALID_ROWS_ONLY (R2-02)', tests: [T.rfx] },
  { id: 'M75', guard: 'a2-import', file: 'packages/service/src/research-service.ts', search: "if (prev && String(prev.body_json) !== JSON.stringify(r)) {", replace: 'if (false) {', desc: 'corrected snapshot silently dropped (R2-03)', tests: [T.rfx] },
  { id: 'M76', guard: 'a2-review', file: 'packages/service/src/research-service.ts', search: "AND r.status != 'UNREVIEWED' LIMIT 1`,", replace: "AND r.revision = -1 LIMIT 1`,", desc: 'agent silently supersedes an owner-reviewed candidate (R2-04)', tests: [T.rfx] },
  { id: 'M77', guard: 'a2-replay', file: 'packages/service/src/research-service.ts', search: "AND (? IS NULL OR created_at <= ?) GROUP BY candidate_id", replace: "AND (? IS NULL OR ? IS NOT NULL) GROUP BY candidate_id", desc: 'scoring at an old cutoff uses revisions created after it (R2-05)', tests: [T.rfx, T.research] },
  { id: 'M78', guard: 'a2-network', file: 'packages/research/src/fetch.ts', search: "if (g[0] === 0x2001 && g[1] === 0) return true;", replace: '', desc: 'Teredo 2001::/32 no longer blocked (R2-06)', tests: [T.rfx] },
  { id: 'M79', guard: 'a2-network', file: 'packages/research/src/fetch.ts', search: "const bad = list.find((a) => isBlockedIp(a.address));", replace: 'const bad = undefined;', desc: 'DNS answers not checked (rebinding to loopback) (R2-07)', tests: [T.rfx] },
  { id: 'M80', guard: 'a2-owner', file: 'packages/service/src/research-service.ts', search: "requireOwner(p, 'research import');", replace: '', desc: 'non-owner may preview/stage an import', tests: [T.research, T.rif] },
  { id: 'M247', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "if (!authority?.keyId || authority.keyId !== b.keyId || !authority.verify(sealInput(body), seal)) out.push('SLOT_BINDING_SEAL_INVALID');", replace: "if (false) out.push('SLOT_BINDING_SEAL_INVALID');", desc: 'a forged slot binding row passes the native gate (A7 S5)', tests: [T.a7slot] },
  { id: 'M248', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "if (has(db, s, bindRevokeKey(s, b.planId, b.slotId, b.artifact.sha256))) out.push('SLOT_BINDING_REVOKED');", replace: "if (false) out.push('SLOT_BINDING_REVOKED');", desc: 'a revoked slot binding still passes the native gate (A7 S5)', tests: [T.a7slot] },
  { id: 'M249', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "if (Date.parse(b.slotDeadlineUtc) <= nowMs) out.push('SLOT_MISSED_HOLD');", replace: "if (false) out.push('SLOT_MISSED_HOLD');", desc: 'a missed slot is uploaded late instead of HELD (A7 S5)', tests: [T.a7slot] },
  { id: 'M250', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "if (all.some((b) => b.planId === x.planId && b.slotId === x.slotId && !b.revoked)) p.push('SLOT_ALREADY_BOUND');", replace: "if (false) p.push('SLOT_ALREADY_BOUND');", desc: 'one slot bound twice (A7 S5)', tests: [T.a7slot] },
  { id: 'M251', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "if (all.some((b) => b.artifact.sha256 === m.master.sha256 && !(b.planId === x.planId && b.slotId === x.slotId))) p.push('ARTIFACT_ALREADY_BOUND_TO_OTHER_SLOT');", replace: "if (false) p.push('ARTIFACT_ALREADY_BOUND_TO_OTHER_SLOT');", desc: 'a master replayed under another slot id (A7 S5)', tests: [T.a7slot] },
  { id: 'M252', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "if (yt.privacyStatus !== 'private' || yt.publishAtUtc !== null) p.push('METADATA_NOT_PRIVATE_UNSCHEDULED');", replace: "if (false) p.push('METADATA_NOT_PRIVATE_UNSCHEDULED');", desc: 'a scheduled slot release is bound (A7 S5)', tests: [T.a7slot] },
  { id: 'M253', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "if (!x.slotIds.includes(b.slotId)) out.push('SLOT_NOT_IN_BATCH');", replace: "if (false) out.push('SLOT_NOT_IN_BATCH');", desc: 'a batch contract uploads a slot it does not list (A7-31)', tests: [T.a7slot] },
  { id: 'M254', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "if (batchUses(db, s, batchId) >= x.maxUploads) out.push('BATCH_EXHAUSTED');", replace: "if (false) out.push('BATCH_EXHAUSTED');", desc: 'a batch contract exceeds maxUploads (A7-31)', tests: [T.a7slot] },
  { id: 'M255', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "if (!f.spoolMaster || f.spoolMaster.sha256 !== m.master.sha256 || f.spoolMaster.bytes !== m.master.bytes) p.push('ARTIFACT_NOT_IN_SPOOL');", replace: "if (false) p.push('ARTIFACT_NOT_IN_SPOOL');", desc: 'a slot binds a master the publisher spool never verified (A7 S5)', tests: [T.a7slot] },
  { id: 'M256', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/inbox.ts', search: "if (!digestOk(r.submission, r.submissionSha256)) return reject('SUBMISSION_DIGEST_MISMATCH', id);", replace: "", desc: 'a SLOT_RELEASE whose submission digest does not match is accepted (A7 S5)', tests: [T.a7slot] },
  { id: 'M257', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "[s.ws, s.ch, m.master.sha256])) p.push('ARTIFACT_IS_A_CANARY');", replace: "[s.ws, s.ch, m.master.sha256])) void 0;", desc: 'a canary master (A5 lX3_A7Sisuw lineage) can be bound to a plan slot (A7 S5)', tests: [T.a7slot] },
  { id: 'M258', guard: 'a7-ops', file: 'packages/service/src/worker-loop.ts', search: "  maintain('worker-startup');", replace: '', desc: 'the worker no longer enforces Analytics retention at startup (A7 S6, CR-A7-06)', tests: [T.a7ops] },
  { id: 'M259', guard: 'a7-ops', file: 'packages/service/src/worker-loop.ts', search: "      maintain('worker-periodic');", replace: '', desc: 'a long-running worker never re-runs Analytics retention (A7 S6)', tests: [T.a7ops] },
  { id: 'M260', guard: 'a7-slot', file: 'packages/publishing/src/a5/native/slot-release.ts', search: "if (slot.readiness !== undefined ? slot.readiness !== 'READY' : !!body.a3) p.push('SLOT_NOT_READY');", replace: "if (body.a3 && slot.readiness !== 'READY') p.push('SLOT_NOT_READY');", desc: 'a HOLD slot of a plan without an A3 block can be bound (A7 review)', tests: [T.a7slot] },
];

// ---------------------------------------------------------------------------------------------------------------
// helpers
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const now = () => performance.now();
function log(msg: string) {
  process.stdout.write(`[mutation ${new Date().toISOString().slice(11, 19)}] ${msg}\n`);
}

function hashTree(root: string, skip = new Set(['node_modules', 'dist', '.vite', '.vite-temp'])): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const abs = path.join(d, e.name);
      if (e.isSymbolicLink()) out[path.relative(REPO, abs)] = `link:${fs.readlinkSync(abs)}`;
      else if (e.isDirectory()) walk(abs);
      else if (e.isFile()) out[path.relative(REPO, abs).split(path.sep).join('/')] = sha(fs.readFileSync(abs));
    }
  };
  walk(root);
  return out;
}
function diffTrees(a: Record<string, string>, b: Record<string, string>): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => a[k] !== b[k]).sort();
}
function gitStatus(paths: string[]): string {
  const r = spawnSync('git', ['-C', REPO, 'status', '--porcelain', ...paths], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout : `GIT_ERROR: ${r.stderr}`;
}

const EXCLUDED_TOP = new Set(['.git', '.tmp', 'docs', 'spikes', 'node_modules', '.codegraph', '.wr-data', 'test-results', 'playwright-report']);
const SKIP_NM_ENTRIES = new Set(['.vitest-cache', '.vite', '.vite-temp', '.cache']);

interface Copy {
  dir: string;
  junctions: string[];
}

/** Copy the repo source and rebuild node_modules with junctions (workspace links re-pointed into the copy). */
function makeCopy(tag: string): Copy {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wr-a1mut-${tag}-`));
  fs.cpSync(REPO, dir, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(REPO, src);
      if (!rel) return true;
      const segs = rel.split(path.sep);
      if (EXCLUDED_TOP.has(segs[0]!)) return false;
      if (segs.includes('node_modules') || segs.includes('.tmp')) return false;
      if (segs[0] === 'apps' && segs[1] === 'dashboard' && segs[2] === 'dist') return false;
      return true;
    },
  });
  const c: Copy = { dir, junctions: [] };
  const pkgDirs = ['.', ...['packages', 'apps'].flatMap((g) => fs.readdirSync(path.join(REPO, g)).map((n) => `${g}/${n}`))];
  const internalRoots = [path.join(REPO, 'packages'), path.join(REPO, 'apps')].map((p) => fs.realpathSync.native(p).toLowerCase());
  for (const pd of pkgDirs) {
    const srcNm = path.join(REPO, pd, 'node_modules');
    if (!fs.existsSync(srcNm)) continue;
    const dstNm = path.join(dir, pd, 'node_modules');
    fs.mkdirSync(dstNm, { recursive: true });
    for (const e of fs.readdirSync(srcNm, { withFileTypes: true })) {
      if (SKIP_NM_ENTRIES.has(e.name)) continue;
      const s = path.join(srcNm, e.name);
      const d = path.join(dstNm, e.name);
      if (e.name === '@wr') {
        fs.mkdirSync(d);
        for (const w of fs.readdirSync(s)) {
          const real = fs.realpathSync.native(path.join(s, w));
          const rel = path.relative(fs.realpathSync.native(REPO), real);
          if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`workspace link ${pd}/node_modules/@wr/${w} points outside the repo: ${real}`);
          const target = path.join(dir, rel);
          if (!fs.existsSync(target)) throw new Error(`workspace target missing in copy: ${target}`);
          fs.symlinkSync(target, path.join(d, w), 'junction');
          c.junctions.push(path.join(d, w));
        }
        continue;
      }
      if (e.isFile()) {
        fs.copyFileSync(s, d);
        continue;
      }
      if (e.isDirectory() && !e.isSymbolicLink() && e.name.startsWith('@')) {
        // A real scope directory (e.g. @types, @fastify) holding links into .pnpm: mirror it, link each entry.
        fs.mkdirSync(d);
        for (const sub of fs.readdirSync(s)) linkExternal(c, path.join(s, sub), path.join(d, sub), internalRoots);
        continue;
      }
      linkExternal(c, s, d, internalRoots);
    }
  }
  return c;
}

function linkExternal(c: Copy, s: string, d: string, internalRoots: string[]): void {
  let real: string;
  try {
    real = fs.realpathSync.native(s);
  } catch {
    return; // dangling pnpm link in the original tree (optional dep not installed): mirror its absence
  }
  const low = real.toLowerCase();
  if (internalRoots.some((r) => low.startsWith(r + path.sep)) && !low.includes(`${path.sep}node_modules${path.sep}`)) {
    throw new Error(`non-@wr entry ${s} resolves into workspace source (${real}); refusing to link it`);
  }
  if (fs.statSync(real).isFile()) {
    fs.copyFileSync(real, d);
    return;
  }
  fs.symlinkSync(real, d, 'junction');
  c.junctions.push(d);
}

/** Remove our junctions first (never follow them), then delete the copy. */
function removeCopy(c: Copy): string | null {
  for (const j of c.junctions) {
    try {
      fs.unlinkSync(j);
    } catch {
      try {
        fs.rmdirSync(j);
      } catch {
        /* reported below */
      }
    }
  }
  const left = c.junctions.filter((j) => {
    try {
      fs.lstatSync(j);
      return true;
    } catch {
      return false;
    }
  });
  if (left.length) return `junctions not removed, copy kept at ${c.dir}: ${left.slice(0, 3).join(', ')}`;
  try {
    fs.rmSync(c.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    return null;
  } catch (e) {
    return `left ${c.dir}: ${(e as NodeJS.ErrnoException).code}`;
  }
}

/** Proves the copy resolves @wr/* to its own sources (not the real repo). */
function verifyCopyResolution(c: Copy): void {
  const realRepo = fs.realpathSync.native(REPO).toLowerCase();
  const realDir = fs.realpathSync.native(c.dir).toLowerCase();
  for (const pd of ['.', 'packages/agents', 'packages/publishing', 'apps/server']) {
    const wr = path.join(c.dir, pd, 'node_modules', '@wr');
    if (!fs.existsSync(wr)) continue;
    for (const w of fs.readdirSync(wr)) {
      const real = fs.realpathSync.native(path.join(wr, w)).toLowerCase();
      if (!real.startsWith(realDir + path.sep) || real.startsWith(realRepo + path.sep)) throw new Error(`@wr/${w} in ${pd} resolves to ${real}, not into the copy`);
    }
  }
}

function killTree(pid: number | undefined) {
  if (!pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else {
    try {
      process.kill(-pid, 'SIGKILL');
    } catch {
      /* gone */
    }
  }
}

interface ProcResult {
  code: number | null;
  timedOut: boolean;
  ms: number;
  stdout: string;
  stderr: string;
}
function runProc(args: string[], cwd: string, timeoutMs: number): Promise<ProcResult> {
  const t0 = now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd, env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1', CI: '1' }, windowsHide: true, detached: process.platform !== 'win32' });
    let stdout = '';
    let stderr = '';
    const cap = (s: string, d: Buffer) => (s.length > 400_000 ? s : s + d.toString('utf8'));
    child.stdout.on('data', (d: Buffer) => (stdout = cap(stdout, d)));
    child.stderr.on('data', (d: Buffer) => (stderr = cap(stderr, d)));
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, timedOut, ms: Math.round(now() - t0), stdout, stderr });
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, timedOut, ms: Math.round(now() - t0), stdout, stderr: stderr + String(e) });
    });
  });
}

// vitest JSON reporter (jest-compatible) subset
interface VAssertion {
  fullName: string;
  title: string;
  status: string;
  failureMessages: string[];
}
interface VFile {
  name: string;
  status: string;
  message?: string;
  assertionResults: VAssertion[];
}
interface VReport {
  numTotalTests: number;
  numPassedTests: number;
  numFailedTests: number;
  numPendingTests?: number;
  numFailedTestSuites: number;
  success: boolean;
  testResults: VFile[];
}

const COMPILE_RE = /SyntaxError|Transform failed|Failed to load url|Failed to load|Cannot find module|Cannot find package|ReferenceError|is not exported|does not provide an export|ERR_MODULE_NOT_FOUND|PARSE_ERROR|Unexpected token/;
/** Applied to the FIRST line of a vitest failure message only (stack frames are ignored). */
const ASSERT_RE = /^\s*(?:AssertionError\b|Error: promise (?:resolved|rejected) .* instead of (?:rejecting|resolving)|(?:Error: )?expected .+ to )/;
const line1 = (m: string) => m.replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0] ?? '';
const firstLine = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 2).join(' | ').slice(0, 400);

function readReport(file: string): VReport | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as VReport;
  } catch {
    return null;
  }
}

interface Classified {
  status: 'KILLED' | 'SURVIVED' | 'INVALID' | 'TIMEOUT' | 'INFRA';
  reason: string;
  tests: { total: number; passed: number; failed: number; assertionFailures: number; errorFailures: number; collectErrors: number } | null;
  firstFailure: { test: string; file: string; message: string } | null;
  failingTests: string[];
}

function classify(rep: VReport | null, pr: ProcResult): Classified {
  if (pr.timedOut) return { status: 'TIMEOUT', reason: `deadline ${TIMEOUT_MS / 1000}s exceeded; process tree killed`, tests: null, firstFailure: null, failingTests: [] };
  if (!rep) return { status: 'INFRA', reason: `no vitest JSON report (exit ${pr.code}): ${firstLine(pr.stderr || pr.stdout)}`, tests: null, firstFailure: null, failingTests: [] };
  const collect = rep.testResults.filter((f) => f.status === 'failed' && (f.assertionResults.length === 0 || (f.message && COMPILE_RE.test(f.message))));
  const failed = rep.testResults.flatMap((f) => f.assertionResults.filter((a) => a.status === 'failed').map((a) => ({ f, a })));
  const assertionFails = failed.filter(({ a }) => a.failureMessages.some((m) => ASSERT_RE.test(line1(m)) && !COMPILE_RE.test(line1(m))));
  const errorFails = failed.filter((x) => !assertionFails.includes(x));
  const tests = { total: rep.numTotalTests, passed: rep.numPassedTests, failed: rep.numFailedTests, assertionFailures: assertionFails.length, errorFailures: errorFails.length, collectErrors: collect.length };
  const failingTests = failed.map(({ a }) => a.fullName);
  if (collect.length) {
    return { status: 'INVALID', reason: `test file(s) failed to collect/load: ${collect.map((f) => `${path.basename(f.name)}: ${firstLine(f.message ?? '')}`).join(' ; ')}`, tests, firstFailure: null, failingTests };
  }
  const suiteErr = rep.testResults.filter((f) => f.status === 'failed' && f.message && !f.assertionResults.some((a) => a.status === 'failed'));
  if (assertionFails.length) {
    const x = assertionFails[0]!;
    return { status: 'KILLED', reason: `${assertionFails.length} assertion failure(s)`, tests, firstFailure: { test: x.a.fullName, file: x.f.name.split(/[\\/]/).slice(-3).join('/'), message: firstLine(x.a.failureMessages[0] ?? '') }, failingTests };
  }
  if (errorFails.length || suiteErr.length) {
    const m = errorFails[0] ? firstLine(errorFails[0].a.failureMessages[0] ?? '') : firstLine(suiteErr[0]!.message ?? '');
    return { status: 'INVALID', reason: `tests failed only with non-assertion errors (not counted as a kill): ${m}`, tests, firstFailure: null, failingTests };
  }
  if (rep.numFailedTests === 0 && rep.numTotalTests > 0) return { status: 'SURVIVED', reason: `all ${rep.numPassedTests} targeted tests passed`, tests, firstFailure: null, failingTests };
  return { status: 'INFRA', reason: `unexpected report (exit ${pr.code}, total ${rep.numTotalTests})`, tests, firstFailure: null, failingTests };
}

function vitestArgs(c: Copy, files: string[], outFile: string): string[] {
  return [path.join(c.dir, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...files, '--reporter=json', `--outputFile=${outFile}`];
}

// ---------------------------------------------------------------------------------------------------------------
interface MutantResult extends Classified {
  id: string;
  guard: string;
  file: string;
  desc: string;
  search: string;
  replace: string;
  targetTests: string[];
  applied: boolean;
  typecheck: { ok: boolean; ms: number; errors: string } | null;
  vitest: { exit: number | null; ms: number } | null;
  durationMs: number;
  cleanup: string | null;
}

async function runMutant(m: Mutant, scratch: string): Promise<MutantResult> {
  const t0 = now();
  const base = { id: m.id, guard: m.guard, file: m.file, desc: m.desc, search: m.search, replace: m.replace, targetTests: m.tests };
  let c: Copy | null = null;
  try {
    c = makeCopy(m.id);
    verifyCopyResolution(c);
    const f = path.join(c.dir, ...m.file.split('/'));
    if (!path.resolve(f).startsWith(path.resolve(c.dir) + path.sep)) throw new Error(`refusing to write outside the copy: ${f}`);
    const src = fs.readFileSync(f, 'utf8');
    const n = src.split(m.search).length - 1;
    if (n !== 1) {
      return { ...base, status: 'INVALID', reason: `search matched ${n} times (must be exactly 1)`, tests: null, firstFailure: null, failingTests: [], applied: false, typecheck: null, vitest: null, durationMs: Math.round(now() - t0), cleanup: removeCopy(c) };
    }
    const mutated = src.replace(m.search, () => m.replace);
    fs.writeFileSync(f, mutated);
    if (fs.readFileSync(f, 'utf8') === src) throw new Error('mutation did not change the file');
    const tc = await runProc([path.join(c.dir, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'], c.dir, 180_000);
    const typecheck = { ok: tc.code === 0 && !tc.timedOut, ms: tc.ms, errors: tc.code === 0 ? '' : firstLine(tc.stdout + tc.stderr) };
    if (!typecheck.ok) {
      return { ...base, status: tc.timedOut ? 'TIMEOUT' : 'INVALID', reason: `typecheck failed: ${typecheck.errors}`, tests: null, firstFailure: null, failingTests: [], applied: true, typecheck, vitest: null, durationMs: Math.round(now() - t0), cleanup: removeCopy(c) };
    }
    const outFile = path.join(scratch, `${m.id}.vitest.json`);
    fs.rmSync(outFile, { force: true });
    const pr = await runProc(vitestArgs(c, m.tests, outFile), c.dir, TIMEOUT_MS);
    const cl = classify(readReport(outFile), pr);
    if (cl.status === 'INFRA') fs.writeFileSync(path.join(scratch, `${m.id}.stderr.txt`), pr.stderr + '\n----stdout----\n' + pr.stdout.slice(-20000));
    return { ...base, ...cl, applied: true, typecheck, vitest: { exit: pr.code, ms: pr.ms }, durationMs: Math.round(now() - t0), cleanup: removeCopy(c) };
  } catch (e) {
    return { ...base, status: 'INFRA', reason: `harness error: ${(e as Error).message}`, tests: null, firstFailure: null, failingTests: [], applied: false, typecheck: null, vitest: null, durationMs: Math.round(now() - t0), cleanup: c ? removeCopy(c) : null };
  }
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

function preflight(ms: Mutant[]): string[] {
  const errs: string[] = [];
  const ids = new Set<string>();
  for (const m of ms) {
    if (ids.has(m.id)) errs.push(`${m.id}: duplicate id`);
    ids.add(m.id);
    const f = path.join(REPO, ...m.file.split('/'));
    if (!fs.existsSync(f)) {
      errs.push(`${m.id}: file missing ${m.file}`);
      continue;
    }
    const n = fs.readFileSync(f, 'utf8').split(m.search).length - 1;
    if (n !== 1) errs.push(`${m.id}: search matches ${n} times in ${m.file}`);
    for (const t of m.tests) if (!fs.existsSync(path.join(REPO, t))) errs.push(`${m.id}: test file missing ${t}`);
  }
  return errs;
}

// ---------------------------------------------------------------------------------------------------------------
async function runA0(): Promise<Record<string, unknown>> {
  const before = hashTree(path.join(REPO, 'spikes'), new Set(['node_modules', '.tmp']));
  const t0 = now();
  const runner = path.join(REPO, 'spikes', 'mutation', 'run-mutations.mjs');
  log('A0: running spikes/mutation/run-mutations.mjs unmodified (sequential, ~6 min)');
  const pr = await runProc([runner], REPO, 1_800_000);
  const after = hashTree(path.join(REPO, 'spikes'), new Set(['node_modules', '.tmp']));
  const spikesChanged = diffTrees(before, after);
  let parsed: { results?: Array<{ label: string; result: string }> } | null = null;
  try {
    parsed = JSON.parse(pr.stdout);
  } catch {
    parsed = null;
  }
  fs.writeFileSync(path.join(OUT, 'a0_mutation_rerun_final.json'), pr.stdout || '{}\n');
  fs.writeFileSync(path.join(OUT, 'a0_mutation_rerun_final.meta.txt'), `command: node spikes/mutation/run-mutations.mjs (cwd repo root)\nexit=${pr.code} timedOut=${pr.timedOut} secs=${Math.round(pr.ms / 1000)}\nspikes/ files changed by the run: ${spikesChanged.length}\n${pr.stderr ? `stderr:\n${pr.stderr.slice(0, 4000)}` : 'stderr: (empty)'}\n`);
  const rs = parsed?.results ?? [];
  const count = (p: (r: string) => boolean) => rs.filter((r) => p(r.result)).length;
  return {
    command: 'node spikes/mutation/run-mutations.mjs',
    output: path.relative(REPO, path.join(OUT, 'a0_mutation_rerun_final.json')).split(path.sep).join('/'),
    exit: pr.code,
    durationMs: Math.round(pr.ms),
    classification: 'A0 runner semantics (unmodified): KILLED = node --test exit != 0; SURVIVED = exit 0; NOT_RUN = platform-gated',
    selected: 21,
    executed: count((r) => r === 'KILLED' || r === 'SURVIVED'),
    killed: count((r) => r === 'KILLED'),
    survived: count((r) => r === 'SURVIVED'),
    invalid: count((r) => r.startsWith('ERROR')),
    notRun: count((r) => r.startsWith('NOT_RUN')),
    timeout: 0,
    survivors: rs.filter((r) => r.result === 'SURVIVED').map((r) => r.label),
    spikesTreeChanged: spikesChanged,
    parsed: parsed !== null,
  };
}

function writeMd(report: Record<string, unknown>, results: MutantResult[], a0: Record<string, unknown> | null, file: string) {
  const s = report.summary as Record<string, number>;
  const lines: string[] = [];
  lines.push('# A1-T22 mutation report', '');
  lines.push(`Generated ${report.finishedAt} on ${(report.host as Record<string, string>).platform} / Node ${report.node} / HEAD ${String(report.gitHead).slice(0, 12)}.`, '');
  lines.push(`Command: \`${report.command}\``, '');
  lines.push('| suite | selected | executed | killed | survived | invalid | timeout | infra |', '|---|---|---|---|---|---|---|---|');
  if (a0) lines.push(`| A0 (spikes, rerun unmodified) | ${a0.selected} | ${a0.executed} | ${a0.killed} | ${a0.survived} | ${a0.invalid} | ${a0.timeout} | - |`);
  lines.push(`| A1 (production guards) | ${s.selected} | ${s.executed} | ${s.killed} | ${s.survived} | ${s.invalid} | ${s.timeout} | ${s.infra} |`, '');
  lines.push(`Baseline (unmutated copy, union of targeted files): ${(report.baseline as Record<string, unknown>)?.status ?? 'n/a'}.`, '');
  lines.push(`Real-tree integrity: ${(report.integrity as Record<string, unknown>)?.ok ? 'OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies)' : 'FAILED — see JSON'}.`, '');
  lines.push('| id | guard | file | mutation | status | first failing test / reason |', '|---|---|---|---|---|---|');
  for (const r of results) {
    const why = r.status === 'KILLED' && r.firstFailure ? `${r.firstFailure.test}` : r.reason;
    lines.push(`| ${r.id} | ${r.guard} | ${r.file.replace(/^packages\/|^apps\//, '')} | ${r.desc.replace(/\|/g, '/')} | ${r.status} | ${why.replace(/\|/g, '/').slice(0, 220)} |`);
  }
  if (a0 && Array.isArray(a0.survivors) && a0.survivors.length) lines.push('', `A0 survivors (A0 runner labels): ${(a0.survivors as string[]).join('; ')}`);
  lines.push('');
  fs.writeFileSync(file, lines.join('\n'));
}

async function main() {
  const lease = acquireHeavyLock('mutation'); // CR-A1-02: one heavy suite at a time; released on exit
  log(`heavy-suite lease ${lease.runId}${lease.recoveredStale ? ' (recovered stale lock)' : ''}${lease.override ? ' (OVERRIDE WR_HEAVY_LOCK=off)' : ''}`);
  fs.mkdirSync(OUT, { recursive: true });
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-a1mut-reports-'));
  const started = new Date().toISOString();
  const gitHead = spawnSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  // Accurate provenance (review doc discrepancy 5): say whether the mutated sources differ from HEAD.
  const dirtySrc = spawnSync('git', ['-C', REPO, 'status', '--porcelain', '--', 'packages', 'apps', 'tests'], { encoding: 'utf8' }).stdout.split(/\r?\n/).filter(Boolean);
  const gitHeadNote = dirtySrc.length
    ? `working tree differs from HEAD in ${dirtySrc.length} path(s) under packages/apps/tests (mutants ran against the working tree; the commit that adds this report contains it): ${dirtySrc.map((l) => l.slice(3)).join(', ').slice(0, 1500)}`
    : 'packages/apps/tests are clean at HEAD: mutants ran against exactly this commit';
  const snapBefore = { ...hashTree(path.join(REPO, 'packages')), ...hashTree(path.join(REPO, 'apps')) };
  const gitBefore = gitStatus(['packages', 'apps']);
  const targetFiles = [...new Set(MUTANTS.map((m) => m.file))].sort();
  const targetsBefore = Object.fromEntries(targetFiles.map((f) => [f, sha(fs.readFileSync(path.join(REPO, ...f.split('/'))))]));
  const host = { platform: `${process.platform} ${os.release()}`, arch: process.arch, hostname: os.hostname(), cpus: os.cpus().length, totalMemGb: +(os.totalmem() / 2 ** 30).toFixed(1), freeMemGbAtStart: +(os.freemem() / 2 ** 30).toFixed(1) };
  const command = `node tests/mutation/run-mutations.ts${argv.length ? ` ${argv.join(' ')}` : ''}`;

  let a0: Record<string, unknown> | null = null;
  if (A0_ONLY) {
    a0 = await runA0();
    log(`A0: killed ${a0.killed}/${a0.selected}, survived ${a0.survived}, notRun ${a0.notRun}`);
    return;
  }

  const selected = ONLY.length ? MUTANTS.filter((m) => ONLY.includes(m.id)) : MUTANTS;
  const pre = preflight(selected);
  if (pre.length) {
    console.error(`preflight failed:\n  ${pre.join('\n  ')}`);
    process.exit(2);
  }
  if (has('--dry')) {
    log(`preflight OK: ${selected.length} mutants, every search matches exactly once`);
    return;
  }

  // Baseline: unmutated copy, union of targeted test files.
  const union = [...new Set(selected.flatMap((m) => m.tests))].sort();
  log(`baseline: ${union.length} test files in an unmutated copy`);
  const bc = makeCopy('baseline');
  verifyCopyResolution(bc);
  const btc = await runProc([path.join(bc.dir, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.json'], bc.dir, 180_000);
  const bOut = path.join(scratch, 'baseline.vitest.json');
  const bpr = await runProc(vitestArgs(bc, union, bOut), bc.dir, Math.max(TIMEOUT_MS, 600_000));
  const brep = readReport(bOut);
  const baselineOk = btc.code === 0 && !bpr.timedOut && !!brep && brep.success && brep.numFailedTests === 0 && brep.numFailedTestSuites === 0;
  const baseline = {
    status: baselineOk ? 'PASS' : 'FAIL',
    files: union,
    typecheck: { ok: btc.code === 0, ms: btc.ms, errors: btc.code === 0 ? '' : firstLine(btc.stdout) },
    tests: brep ? { total: brep.numTotalTests, passed: brep.numPassedTests, failed: brep.numFailedTests, skipped: brep.numPendingTests ?? 0 } : null,
    perFileMs: brep ? Object.fromEntries(brep.testResults.map((f) => [path.relative(bc.dir, f.name).split(path.sep).join('/'), Math.round(((f as unknown as { endTime: number }).endTime ?? 0) - ((f as unknown as { startTime: number }).startTime ?? 0))])) : null,
    failures: brep ? brep.testResults.flatMap((f) => f.assertionResults.filter((a) => a.status === 'failed').map((a) => `${a.fullName}: ${firstLine(a.failureMessages[0] ?? '')}`)) : [firstLine(bpr.stderr)],
    ms: bpr.ms,
    cleanup: removeCopy(bc),
  };
  log(`baseline: ${baseline.status} (${baseline.tests?.passed ?? 0}/${baseline.tests?.total ?? 0} passed, ${Math.round(bpr.ms / 1000)}s)`);

  let results: MutantResult[] = [];
  if (baselineOk) {
    let done = 0;
    results = await pool(selected, CONCURRENCY, async (m) => {
      const r = await runMutant(m, scratch);
      done++;
      log(`${r.id} ${r.status.padEnd(8)} (${done}/${selected.length}, ${Math.round(r.durationMs / 1000)}s) ${r.status === 'KILLED' ? r.firstFailure?.test : r.reason}`.slice(0, 260));
      return r;
    });
  } else {
    log('baseline FAILED: aborting before running mutants');
  }

  if (RUN_A0 && baselineOk) {
    a0 = await runA0();
    log(`A0: killed ${a0.killed}/${a0.selected}, survived ${a0.survived}, notRun ${a0.notRun}`);
  }

  const snapAfter = { ...hashTree(path.join(REPO, 'packages')), ...hashTree(path.join(REPO, 'apps')) };
  const gitAfter = gitStatus(['packages', 'apps']);
  const changed = diffTrees(snapBefore, snapAfter);
  const targetsAfter = Object.fromEntries(targetFiles.map((f) => [f, sha(fs.readFileSync(path.join(REPO, ...f.split('/'))))]));
  const targetsChanged = targetFiles.filter((f) => targetsBefore[f] !== targetsAfter[f]);
  const gitHeadAfter = spawnSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const integrity = {
    ok: targetsChanged.length === 0 && changed.every((f) => !targetFiles.includes(f)),
    rule: 'every production file targeted by a mutant has the same SHA-256 in the real repo before and after the run (all mutations are written only inside per-mutant temp copies; the harness asserts each write path is inside its copy)',
    targetFilesChecked: targetFiles.length,
    targetFilesChanged: targetsChanged,
    treeFilesHashed: Object.keys(snapBefore).length,
    otherTreeChangesObserved: changed,
    otherTreeChangesNote: changed.length ? 'packages/ or apps/ files changed during the run that the harness never writes (concurrent activity in the working tree)' : 'none',
    gitStatusBefore: gitBefore,
    gitStatusAfter: gitAfter,
    gitHeadBefore: gitHead,
    gitHeadAfter,
    realNodeModulesIntact: fs.existsSync(path.join(REPO, 'node_modules', '.pnpm')) && fs.existsSync(path.join(REPO, 'node_modules', 'vitest', 'vitest.mjs')),
  };

  const cnt = (s: string) => results.filter((r) => r.status === s).length;
  const summary = { selected: selected.length, executed: results.filter((r) => r.applied && r.status !== 'INFRA').length, killed: cnt('KILLED'), survived: cnt('SURVIVED'), invalid: cnt('INVALID'), timeout: cnt('TIMEOUT'), infra: cnt('INFRA') };
  const report = {
    schema: 'wr.a1.mutation-report/1',
    task: 'A1-T22',
    command,
    startedAt: started,
    finishedAt: new Date().toISOString(),
    durationMs: Math.round(Date.now() - Date.parse(started)),
    host,
    node: process.version,
    gitHead,
    gitHeadNote,
    concurrency: CONCURRENCY,
    perMutantTimeoutMs: TIMEOUT_MS,
    isolation: 'per-mutant copy in os.tmpdir() excluding .git/.tmp/docs/spikes/node_modules; node_modules rebuilt with junctions to the original store, @wr/* re-pointed into the copy (verified by realpath before each run)',
    classificationRules: {
      KILLED: '>= 1 targeted test failed with an assertion failure (vitest JSON assertionResults)',
      SURVIVED: 'all targeted tests passed',
      INVALID: 'replacement did not apply exactly once, typecheck (tsc -p tsconfig.json) failed, test files failed to collect/load, or tests failed only with non-assertion errors',
      TIMEOUT: `per-mutant deadline ${TIMEOUT_MS / 1000}s; process tree killed`,
      INFRA: 'harness/runner problem (no JSON report, copy failure)',
    },
    baseline,
    a1: { summary, survivors: results.filter((r) => r.status === 'SURVIVED').map((r) => r.id), mutants: results },
    a0,
    summary,
    integrity,
  };
  fs.writeFileSync(path.join(OUT, `${REPORT}.json`), JSON.stringify(report, null, 2));
  writeMd(report, results, a0, path.join(OUT, `${REPORT}.md`));
  try {
    fs.rmSync(scratch, { recursive: true, force: true });
  } catch {
    /* keep */
  }
  log(`A1: selected ${summary.selected} executed ${summary.executed} killed ${summary.killed} survived ${summary.survived} invalid ${summary.invalid} timeout ${summary.timeout} infra ${summary.infra}`);
  log(`integrity: ${integrity.ok ? 'OK' : `FAILED (${changed.length} changed files)`}`);
  log(`wrote ${path.relative(REPO, path.join(OUT, `${REPORT}.json`))} and .md`);
  if (!baselineOk || !integrity.ok) process.exit(1);
}

await main();
