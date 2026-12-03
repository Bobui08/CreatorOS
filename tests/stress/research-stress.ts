/**
 * A2-T20 research-queue stress (local, FIXTURE data, no network). For each seed:
 *  - 2 channels with research profiles; per channel 40 distinct evidence imports (each also carries one row shared by
 *    every import of that channel, to exercise dedup under concurrency), 1 duplicate file (must not enqueue), 20 runs
 *    (OUTLIERS/TRENDS/SCORE/EXPORT x 5 cutoffs) and 1 COLLECT (public read off → BLOCKED) — >= 120 research jobs;
 *  - 3 jobs cancelled by the owner before execution;
 *  - 2 leases claimed and abandoned (holder vanishes) + 6 OS worker processes (apps/worker), 2 force-killed mid-run,
 *    2 replacements, then restart passes; abandoned leases must expire and be recovered.
 * Invariants: every job terminal; no FAILED_FINAL; BLOCKED only for COLLECT; no stale-fence success; each import
 * committed exactly once with one effect row; evidence count per channel = distinct rows; nothing crosses channels;
 * every successful EXPORT has its files under its own channel root.
 *  - malformed import (unterminated quote) rejected before any job; owner retry of a BLOCKED COLLECT re-blocks.
 *  - Phase A burst: 6 OS processes released by a file barrier contend for 40 claimable research jobs (claim only).
 * Rate-limit / unavailable-source branches need a network transport and are covered in-process by the integration
 * tests (injected transport), not here: stress makes no external traffic.
 * Writes research_stress_<seed>.json to .tmp/runs/research-stress-<id>/ (or --out <dir>) (+ summary). Exit 1 on any violation.
 *   node tests/stress/research-stress.ts [--seeds 11,23,37] [--workers 6]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { acquireHeavyLock } from '../heavy-lock.ts';
import { AppService } from '@wr/service';
import { FX_PROFILE_A, FX_PROFILE_B, WORK_REWIRED, FIXTURE_CHANNEL_B } from '@wr/testing';
import { resolveOutDir } from '../run-dir.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKER = path.join(ROOT, 'apps', 'worker', 'src', 'index.ts');
const BURST = path.join(ROOT, 'tests', 'stress', 'research-claim-burst.ts');
// CR-A2-05: isolated run dir by default; committed evidence only with an explicit --out <dir>.
const OUT = resolveOutDir('research-stress');
console.log(`[research-stress] reports -> ${path.relative(ROOT, OUT)}`);
const argv = process.argv.slice(2);
const flag = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const SEEDS = flag('--seeds', '11,23,37').split(',').map(Number);
const NW = Number(flag('--workers', '6'));
const WS = 'ws-main';
const TERMINAL = new Set(['SUCCEEDED', 'FAILED_FINAL', 'CANCELLED', 'BLOCKED']);
const HEADER = 'source_id,evidence_class,url,published_at,published_reason,retrieved_at,observed_at,region,region_meaning,locale,kind,claim_key,claim_value,metric_name,metric_unit,metric_definition,value,value_reason,excerpt,reliability,syndication_of,rights,supersedes';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function run(cmd: string[], onSpawn?: (c: ChildProcess) => void): Promise<{ code: number | null; err: string; out: string }> {
  return new Promise((res) => {
    const c = spawn(process.execPath, cmd, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    onSpawn?.(c);
    let err = '';
    let out = '';
    c.stdout!.on('data', (d) => (out = (out + d).slice(-200_000)));
    c.stderr!.on('data', (d) => (err += d));
    c.on('close', (code) => res({ code, err: err.slice(-2000), out }));
  });
}
function dirSize(d: string): number {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? dirSize(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size;
  return n;
}
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

async function burst(seed: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wr-rburst-${seed}-`));
  const svc = new AppService({ dataDir: dir, withOwnerAuthority: true });
  const owner = svc.ownerPrincipal();
  svc.createChannel(owner, WS, WORK_REWIRED.channel, WORK_REWIRED.brand, []);
  svc.createChannel(owner, WS, FIXTURE_CHANNEL_B.channel, FIXTURE_CHANNEL_B.brand, []);
  for (const [ch, prof] of [[WORK_REWIRED.channel.id, FX_PROFILE_A], [FIXTURE_CHANNEL_B.channel.id, FX_PROFILE_B]] as const) {
    svc.research.setProfile(owner, WS, ch, { body: prof, dataClass: 'FIXTURE' });
    for (let k = 0; k < 20; k++) svc.research.requestRun(owner, WS, ch, { kind: k % 2 ? 'SCORE' : 'TRENDS', cutoff: iso(Date.now() - (k + 1) * 61_000 - seed * 1000) });
  }
  const claimable = svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM research_jobs WHERE state = 'QUEUED'`)!.n;
  svc.close();
  const barrier = path.join(dir, 'go');
  const ps = Array.from({ length: NW }, (_, i) => run([BURST, path.join(dir, 'wr.db'), barrier, `b${i}`]));
  await sleep(2000);
  const t0 = performance.now();
  fs.writeFileSync(barrier, 'go');
  const res = await Promise.all(ps);
  const wall = performance.now() - t0;
  const per = res.map((r) => (r.code === 0 ? JSON.parse(r.out.trim().split('\n').pop()!) : { worker: '?', claimed: [], busy: -1, err: r.err.slice(0, 500) }));
  const all = per.flatMap((p) => p.claimed.map((c: { id: string; ch: string }) => `${c.ch}/${c.id}`));
  const v = new AppService({ dataDir: dir, withOwnerAuthority: true });
  const attempts = v.db.get<{ n: number }>('SELECT count(*) AS n FROM research_job_attempts')!.n;
  const running = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM research_jobs WHERE state = 'RUNNING' AND fence = 1`)!.n;
  v.close();
  fs.rmSync(dir, { recursive: true, force: true });
  const r = { claimableJobs: claimable, processes: NW, totalClaims: all.length, duplicateClaims: all.length - new Set(all).size, workersThatClaimed: per.filter((p) => p.claimed.length > 0).length, perWorker: per.map((p) => ({ worker: p.worker, claims: p.claimed.length, busyRetries: p.busy })), dbAttempts: attempts, runningWithFence1: running, wallMs: Math.round(wall), exitCodes: res.map((x) => x.code) };
  const violations: string[] = [];
  if (claimable < 30) violations.push(`burst: only ${claimable} claimable`);
  if (r.totalClaims !== claimable) violations.push(`burst: ${r.totalClaims} claims != ${claimable}`);
  if (r.duplicateClaims) violations.push('burst: duplicate claims');
  if (attempts !== claimable || running !== claimable) violations.push('burst: attempts/fences mismatch');
  if (r.workersThatClaimed < 2) violations.push('burst: fewer than 2 processes won claims');
  if (res.some((x) => x.code !== 0)) violations.push('burst: claimer failed');
  return { r, violations };
}
const row = (tag: string, i: number, observed: string) =>
  `manual,OWNER_IMPORT,https://example.com/${tag}/${i},2026-11-20T00:00:00Z,,${observed},${observed},US,TARGET,en-US,pain-point,,,,,,,,FIXTURE stress row ${tag} ${i},SECONDARY,,PARAPHRASE_ONLY,`;

async function once(seed: number) {
  const rand = rng(seed);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wr-rstress-${seed}-`));
  const svc = new AppService({ dataDir: dir, withOwnerAuthority: true });
  const owner = svc.ownerPrincipal();
  svc.createChannel(owner, WS, WORK_REWIRED.channel, WORK_REWIRED.brand, [{ id: 'wr-yt', platform: 'youtube', displayName: 'YT (FIXTURE)' }]);
  svc.createChannel(owner, WS, FIXTURE_CHANNEL_B.channel, FIXTURE_CHANNEL_B.brand, [{ id: 'b-yt', platform: 'youtube', displayName: 'YT (FIXTURE)' }]);
  const chans = [{ ch: WORK_REWIRED.channel.id, prof: FX_PROFILE_A }, { ch: FIXTURE_CHANNEL_B.channel.id, prof: FX_PROFILE_B }];
  const expectedEvidence: Record<string, number> = {};
  const importIds: Record<string, string[]> = {};
  let duplicateEnqueued = 0;
  const observed = new Date(Date.now() - 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  for (const { ch, prof } of chans) {
    svc.research.setProfile(owner, WS, ch, { body: prof, dataClass: 'FIXTURE' });
    importIds[ch] = [];
    const tag = `s${seed}-${ch}`;
    for (let i = 0; i < 40; i++) {
      const rows = [row(tag, 1000 + i * 2, observed), row(tag, 1001 + i * 2, observed), row(tag, 0, observed)]; // last row shared
      const pv = svc.research.previewImport(owner, WS, ch, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: [HEADER, ...rows].join('\n'), partialPolicy: 'REJECT_BATCH', evidenceClass: 'OWNER_IMPORT' });
      svc.research.commitImport(owner, WS, ch, pv.receipt.importId);
      importIds[ch]!.push(pv.receipt.importId);
    }
    expectedEvidence[ch] = 40 * 2 + 1;
    // Same bytes again: recognized as a duplicate; commit must not enqueue a job.
    const dup = svc.research.previewImport(owner, WS, ch, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: [HEADER, row(tag, 1000, observed), row(tag, 1001, observed), row(tag, 0, observed)].join('\n'), partialPolicy: 'REJECT_BATCH', evidenceClass: 'OWNER_IMPORT' });
    if (svc.research.commitImport(owner, WS, ch, dup.receipt.importId).job) duplicateEnqueued++;
    for (let k = 0; k < 5; k++) {
      const cutoff = new Date(Date.now() - (k + 1) * 60_000 - Math.floor(rand() * 30_000)).toISOString().replace(/\.\d{3}Z$/, 'Z');
      for (const kind of ['OUTLIERS', 'TRENDS', 'SCORE', 'EXPORT'] as const) svc.research.requestRun(owner, WS, ch, { kind, cutoff });
    }
    svc.research.requestCollect(owner, WS, ch, { github: ['nodejs/node'], hnQueries: [] });
  }
  // Malformed file: unterminated quote -> refused at preview (VALIDATION_FAILED) or REJECTED at commit; never a job.
  let malformed = 'NO_ERROR';
  try {
    const bad = svc.research.previewImport(owner, WS, chans[0]!.ch, { schemaId: 'wr.evidence/1', sourceId: 'manual', content: `${HEADER}\nmanual,OWNER_IMPORT,"https://example.com/broken`, partialPolicy: 'REJECT_BATCH', evidenceClass: 'OWNER_IMPORT' });
    malformed = svc.research.commitImport(owner, WS, chans[0]!.ch, bad.receipt.importId).job ? 'ENQUEUED' : 'REJECTED_AT_COMMIT';
  } catch (e) {
    malformed = (e as { code?: string }).code ?? 'ERROR';
  }
  // Owner cancels 3 queued run jobs before any worker starts.
  const toCancel = svc.db.all<{ channel_id: string; id: string }>(`SELECT channel_id, id FROM research_jobs WHERE kind IN ('OUTLIERS','TRENDS') ORDER BY id LIMIT 3`);
  for (const j of toCancel) svc.research.jobAction(owner, WS, j.channel_id, j.id, 'cancel');
  // Two "ghost" holders claim jobs and vanish without completing (deterministic stand-in for a worker killed while
  // holding a lease; the OS kills below may land between jobs because research jobs are short).
  const ghosts = [svc.research.claim('ghost-1', 3000), svc.research.claim('ghost-2', 3000)].filter(Boolean).length;
  const totalJobs = svc.db.get<{ n: number }>('SELECT count(*) AS n FROM research_jobs')!.n;
  svc.close();

  const t0 = performance.now();
  const children: ChildProcess[] = [];
  const wargs = (id: string, idle: number) => [WORKER, '--data', dir, '--id', id, '--lease-ms', '4000', '--poll-ms', '50', '--idle-exit-ms', String(idle), '--quiet'];
  const workers = Array.from({ length: NW }, (_, i) => run(wargs(`w${i}`, 5000), (c) => children.push(c)));
  await sleep(2500 + Math.floor(rand() * 1500));
  const killed = children.slice(0, 2).map((c) => c.pid);
  for (const c of children.slice(0, 2)) c.kill('SIGKILL');
  const replacements = Array.from({ length: 2 }, (_, i) => run(wargs(`r${i}`, 6000)));
  const phase1 = await Promise.all([...workers, ...replacements]);
  const passes: number[] = [];
  for (let pass = 0; pass < 6; pass++) {
    const v = new AppService({ dataDir: dir, withOwnerAuthority: true });
    const open = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM research_jobs WHERE state IN ('QUEUED','RETRYABLE','RUNNING')`)!.n;
    v.close();
    passes.push(open);
    if (open === 0) break;
    await Promise.all(Array.from({ length: 3 }, (_, i) => run(wargs(`q${pass}-${i}`, 7000))));
  }
  // Owner retry of a BLOCKED COLLECT: re-queued, re-blocked (public read still off), attempts bounded.
  const r0 = new AppService({ dataDir: dir, withOwnerAuthority: true });
  const ro = r0.ownerPrincipal();
  const blocked = r0.db.all<{ channel_id: string; id: string }>(`SELECT channel_id, id FROM research_jobs WHERE kind = 'COLLECT' AND state = 'BLOCKED' LIMIT 1`);
  for (const b of blocked) r0.research.jobAction(ro, WS, b.channel_id, b.id, 'retry');
  r0.close();
  await run(wargs('retry-pass', 3000));
  const wallMs = Math.round(performance.now() - t0);

  const v = new AppService({ dataDir: dir, withOwnerAuthority: true });
  const states = Object.fromEntries(v.db.all<{ state: string; n: number }>('SELECT state, count(*) AS n FROM research_jobs GROUP BY state').map((r) => [r.state, r.n]));
  const byKind = v.db.all<{ kind: string; state: string; n: number }>('SELECT kind, state, count(*) AS n FROM research_jobs GROUP BY kind, state');
  const nonTerminal = v.db.all<{ id: string; state: string }>('SELECT id, state FROM research_jobs').filter((j) => !TERMINAL.has(j.state));
  const failedFinal = v.db.all<{ id: string; kind: string; reason: string | null }>(`SELECT id, kind, reason FROM research_jobs WHERE state = 'FAILED_FINAL'`);
  const blockedNonCollect = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM research_jobs WHERE state = 'BLOCKED' AND kind <> 'COLLECT'`)!.n;
  const staleCommits = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM research_job_attempts a JOIN research_jobs j ON j.workspace_id = a.workspace_id AND j.channel_id = a.channel_id AND j.id = a.job_id WHERE a.outcome = 'SUCCEEDED' AND a.fence <> j.fence`)!.n;
  const multiSuccess = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM (SELECT job_id FROM research_job_attempts WHERE outcome = 'SUCCEEDED' GROUP BY workspace_id, channel_id, job_id HAVING count(*) > 1)`)!.n;
  const leaseExpired = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM research_job_attempts WHERE outcome = 'LEASE_EXPIRED'`)!.n;
  const attempts = v.db.get<{ n: number; mx: number }>('SELECT count(*) AS n, max(fence) AS mx FROM research_job_attempts')!;
  const retried = blocked.length ? v.db.get<{ state: string; attempts: number }>('SELECT state, attempts FROM research_jobs WHERE channel_id = ? AND id = ?', [blocked[0]!.channel_id, blocked[0]!.id]) : null;
  const lat = v.db.all<{ ms: number }>(`SELECT (julianday(updated_at) - julianday(created_at)) * 86400000.0 AS ms FROM research_jobs WHERE state = 'SUCCEEDED'`).map((r) => r.ms).sort((a, b) => a - b);
  const q = (p: number) => Math.round(lat[Math.min(lat.length - 1, Math.floor(p * lat.length))] ?? 0);
  const maxAttempts = v.db.get<{ n: number }>('SELECT max(attempts) AS n FROM research_jobs')!.n;
  const perChannel: Record<string, unknown> = {};
  const violations: string[] = [];
  for (const { ch } of chans) {
    const ev = v.db.get<{ n: number }>('SELECT count(*) AS n FROM research_evidence WHERE workspace_id = ? AND channel_id = ?', [WS, ch])!.n;
    const foreign = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM research_evidence WHERE workspace_id = ? AND channel_id = ? AND body_json NOT LIKE ?`, [WS, ch, `%s${seed}-${ch}%`])!.n;
    const committed = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM research_imports WHERE workspace_id = ? AND channel_id = ? AND status = 'COMMITTED'`, [WS, ch])!.n;
    const stuck = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM research_imports WHERE workspace_id = ? AND channel_id = ? AND status = 'COMMIT_QUEUED'`, [WS, ch])!.n;
    const importEffects = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM research_effects WHERE workspace_id = ? AND channel_id = ? AND kind = 'IMPORT_COMMIT'`, [WS, ch])!.n;
    const exportsOk = v.db.all<{ id: string }>(`SELECT id FROM research_runs WHERE workspace_id = ? AND channel_id = ? AND kind = 'EXPORT'`, [WS, ch]);
    const exportsMissing = exportsOk.filter((r) => !fs.existsSync(path.join(dir, 'artifacts', WS, ch, '_research', 'exports', r.id))).map((r) => r.id);
    perChannel[ch] = { evidence: ev, expectedEvidence: expectedEvidence[ch], foreignEvidence: foreign, importsCommitted: committed, importsStuck: stuck, importEffects, exportRuns: exportsOk.length, exportsMissing };
    if (ev !== expectedEvidence[ch]) violations.push(`${ch}: evidence ${ev} != expected ${expectedEvidence[ch]}`);
    if (foreign !== 0) violations.push(`${ch}: ${foreign} evidence rows from another channel/seed`);
    if (committed !== 40) violations.push(`${ch}: ${committed} imports committed (expected 40)`);
    if (stuck !== 0) violations.push(`${ch}: ${stuck} imports stuck in COMMIT_QUEUED`);
    if (importEffects !== 40) violations.push(`${ch}: ${importEffects} import effects (expected 40)`);
    if (exportsMissing.length) violations.push(`${ch}: export runs without files ${exportsMissing.join(',')}`);
  }
  v.close();
  const disk = dirSize(dir);
  fs.rmSync(dir, { recursive: true, force: true });
  if (malformed === 'ENQUEUED' || malformed === 'NO_ERROR') violations.push(`malformed import was not refused (${malformed})`);
  if (!retried || retried.state !== 'BLOCKED' || Number(retried.attempts) < 2) violations.push(`owner retry of BLOCKED collect: ${JSON.stringify(retried)}`);
  if (totalJobs < 120) violations.push(`only ${totalJobs} research jobs`);
  if (duplicateEnqueued) violations.push('duplicate import enqueued a job');
  if (nonTerminal.length) violations.push(`non-terminal jobs: ${JSON.stringify(nonTerminal.slice(0, 5))}`);
  if (failedFinal.length) violations.push(`FAILED_FINAL jobs: ${JSON.stringify(failedFinal.slice(0, 5))}`);
  if (blockedNonCollect) violations.push(`${blockedNonCollect} non-COLLECT jobs BLOCKED`);
  if ((states.CANCELLED ?? 0) !== toCancel.length) violations.push(`cancelled ${states.CANCELLED ?? 0} != ${toCancel.length}`);
  if (staleCommits) violations.push(`${staleCommits} stale-fence successes`);
  if (leaseExpired < ghosts) violations.push(`only ${leaseExpired} lease expiries recovered (expected >= ${ghosts} abandoned leases)`);
  if (multiSuccess) violations.push(`${multiSuccess} jobs with more than one successful attempt`);
  return {
    r: { totalJobs, states, byKind, perChannel, killedWorkerPids: killed, workerExitCodes: phase1.map((x) => x.code), workerErrors: phase1.filter((x) => x.code !== 0 && x.err).map((x) => x.err.slice(-300)), malformedImport: malformed, retriedCollect: retried, maxAttemptsAnyJob: maxAttempts, latencyMs: { p50: q(0.5), p95: q(0.95), max: Math.round(lat[lat.length - 1] ?? 0) }, diskBytes: disk, harnessRssMb: Math.round(process.memoryUsage().rss / 1e6), restartPassesOpenJobs: passes, abandonedLeases: ghosts, leaseExpiredAttempts: leaseExpired, totalAttempts: attempts.n, maxFence: attempts.mx, wallMs },
    violations,
  };
}

acquireHeavyLock('research-stress'); // CR-A1-02: refuses while another heavy suite runs; released on exit
fs.mkdirSync(OUT, { recursive: true });
const summary: Array<Record<string, unknown>> = [];
let failed = false;
for (const seed of SEEDS) {
  const b = await burst(seed);
  const w = await once(seed);
  w.violations.push(...b.violations);
  const rec = { seed, host: { platform: process.platform, release: os.release(), cpus: os.cpus().length, freeMemMb: Math.round(os.freemem() / 1e6), node: process.version }, burst: b.r, ...w.r, violations: w.violations };
  fs.writeFileSync(path.join(OUT, `research_stress_${seed}.json`), JSON.stringify(rec, null, 2));
  summary.push({ seed, burstClaims: b.r.totalClaims, burstWorkers: b.r.workersThatClaimed, jobs: w.r.totalJobs, states: w.r.states, killed: w.r.killedWorkerPids.length, leaseExpired: w.r.leaseExpiredAttempts, wallMs: w.r.wallMs, violations: w.violations });
  if (w.violations.length) failed = true;
  process.stdout.write(`seed ${seed}: ${w.violations.length ? 'FAIL ' + w.violations.join('; ') : 'PASS'} (${w.r.totalJobs} jobs ${JSON.stringify(w.r.states)}, lease-expired ${w.r.leaseExpiredAttempts}, ${w.r.wallMs} ms)\n`);
}
fs.writeFileSync(path.join(OUT, 'research_stress_summary.json'), JSON.stringify(summary, null, 2));
process.exitCode = failed ? 1 : 0;
