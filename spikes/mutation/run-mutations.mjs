#!/usr/bin/env node
// Mutation check for safety guards: each mutant breaks one guard in an isolated copy; the suite must FAIL (mutant killed).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const SRC = path.resolve(import.meta.dirname, '..');
const M = [
  ['router/router.ts', "case 'POLICY_REFUSAL': case 'PERMISSION_DENIED':", "case 'X_POLICY' as never: case 'X_PERM' as never:", 'router/router.test.ts', 'policy refusal re-routed to alternate'],
  ['router/router.ts', 'if (cp.currentAttemptId !== attemptId) return', 'if (false) return', 'router/router.test.ts', 'stale attempt fencing removed'],
  ['router/router.ts', "p.billing !== 'subscription_verified' && task.budget.maxIncrementalUsd === 0", 'false', 'router/router.test.ts', '$0 billing gate removed'],
  ['router/router.ts', 'if (transient < this.policy.transientRetries)', 'if (true)', 'router/router.test.ts', 'unbounded transient retry'],
  ['router/contracts.ts', 'if (x.channelId !== task.channelId)', 'if (false)', 'router/router.test.ts', 'cross-channel identity check removed'],
  ['router/contracts.ts', 'FORBIDDEN_TOOLS.test(s)', 'false', 'router/router.test.ts', 'agents may receive publishing tools'],
  ['router/proc.ts', "'/T', '/F'", "'/F'", 'router/router.test.ts', 'process-tree kill reduced to direct child (Windows)'],
  ['queue/queue.ts', "WHERE id=? AND fence=? AND state='CLAIMED' AND lease_owner=?", "WHERE id=? AND (fence=? OR 1) AND state='CLAIMED' AND (lease_owner=? OR 1)", 'queue/queue.test.ts', 'completion fencing removed'],
  ['queue/queue.ts', 'effect_key TEXT NOT NULL UNIQUE', 'effect_key TEXT NOT NULL', 'queue/queue.test.ts', 'side-effect uniqueness removed (expected possibly SURVIVED: fencing alone prevents dup)'],
  ['e2e/domain.ts', "if (r.qaTechnical !== 'PASS' || r.qaSemantic !== 'PASS')", "if (r.qaTechnical === 'FAIL' || r.qaSemantic === 'FAIL')", 'e2e/e2e.test.ts', 'QA UNKNOWN treated as PASS'],
  ['e2e/domain.ts', "if (auth.accounts[t.platform] !== t.accountId) b.push('WRONG_ACCOUNT');", '', 'e2e/e2e.test.ts', 'wrong-account guard removed'],
  ['e2e/domain.ts', "if (p && p.state === 'RECONCILE_REQUIRED') return p;", '', 'e2e/e2e.test.ts', 'blind retry after ambiguous timeout'],
  ['e2e/domain.ts', "if (auth.actor !== 'owner-cli' && auth.actor !== 'owner-ui')", 'if (false)', 'e2e/e2e.test.ts', 'agent can mint approval'],
  ['e2e/time.ts', 'if (nowMs - s.utcMs > graceMs) {', 'if (false) {', 'e2e/e2e.test.ts', 'missed-slot grace removed (catch-up)'],
  // added after independent review (F-19)
  ['router/router.ts', "cp.phase === 'TERMINAL' && (cp.status === 'WAITING_HUMAN' || cp.status === 'BLOCKED'))", "false)", 'router/router.test.ts', 'F-01 refusal not sticky across calls'],
  ['router/router.ts', 'const attemptDir = path.join(workdir, `a${fence}`);', 'const attemptDir = workdir;', 'router/router.test.ts', 'F-02 shared output dir across attempts'],
  ['router/router.ts', 'let total = this.store.load(task.taskId)!.attempts.length;', 'let total = 0;', 'router/router.test.ts', 'F-03 attempt budget per call only'],
  ['router/router.ts', 'else if (!isInside(attemptDir, outFile))', 'else if (false)', 'router/router.test.ts', 'F-06 path/junction containment removed'],
  ['queue/queue.ts', "AND attempts >= max_attempts`).run(now);", "AND 0`).run(now);", 'queue/queue.test.ts', 'F-03 job retry bound removed'],
  ['e2e/domain.ts', "if (r.workspaceId !== auth.workspaceId || r.channelId !== auth.channelId) b.push('WRONG_CHANNEL');", '', 'e2e/e2e.test.ts', 'wrong-channel guard removed'],
  ['e2e/domain.ts', "if (nowMs > auth.windowEndUtc || when < auth.windowStartUtc || when > auth.windowEndUtc) b.push('OUTSIDE_APPROVED_WINDOW');", '', 'e2e/e2e.test.ts', 'approval window guard removed'],
];
const results = [];
for (const [file, from, to, testFile, label] of M) {
  if (file === 'router/proc.ts' && process.platform !== 'win32') { results.push({ label, result: 'NOT_RUN (win32-only mutant)' }); continue; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-mut-'));
  fs.cpSync(SRC, dir, { recursive: true, filter: (s) => !s.includes(`${path.sep}.tmp`) && !s.includes(`${path.sep}mutation`) && !s.includes(`${path.sep}lib${path.sep}vendor`) });
  const f = path.join(dir, file);
  const src = fs.readFileSync(f, 'utf8');
  if (!src.includes(from)) { results.push({ label, result: 'ERROR: pattern not found' }); continue; }
  fs.writeFileSync(f, src.replace(from, to));
  const r = spawnSync(process.execPath, ['--test', testFile], { cwd: dir, encoding: 'utf8', timeout: 240_000 });
  const fails = /ℹ fail (\d+)/.exec(r.stdout)?.[1];
  results.push({ label, file, result: r.status !== 0 ? 'KILLED' : 'SURVIVED', failingTests: fails ?? null, exit: r.status });
  if (process.platform === 'win32') {
    // a surviving mutant (e.g. no /T) leaks the fake agent's detached grandchild: kill exactly those
    spawnSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -like '*setInterval(()=>{}, 1000)*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"], { stdio: 'ignore' });
  }
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) { results.at(-1).cleanup = `left ${dir}: ${e.code}`; }
}
console.log(JSON.stringify({ ranAt: new Date().toISOString(), platform: process.platform, node: process.version, results }, null, 2));
