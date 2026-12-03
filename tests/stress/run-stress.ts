/**
 * A1-T21 stress harness (local, SIMULATED only — no live API). For each seed:
 *  Phase A (burst): 6 OS processes released by a file barrier contend for 40 claimable jobs (claim-only).
 *  Phase B (workflow): >=136 workflow jobs across 2 channels executed by 6 OS worker processes, with fixture faults
 *    (provider quota fallback, transient FB failure, ambiguous YT outcome), a shared logical job (same slot run twice),
 *    2 workers force-killed mid-run (expired leases), replacement workers, then a full queue restart pass.
 * Writes stress_<seed>.json to .tmp/runs/a1-stress-<id>/ (or --out <dir>) and prints a summary. Exit 1 on any invariant violation.
 *   node tests/stress/run-stress.ts [--seeds 11,23,37] [--workers 6]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { acquireHeavyLock } from '../heavy-lock.ts';
import { systemClock } from '@wr/core';
import { scope } from '@wr/storage';
import { listIntents, SimPlatform } from '@wr/publishing';
import { AppService, type Scenario } from '@wr/service';
import { fixturePlan } from '@wr/planner';
import { WORK_REWIRED, FIXTURE_CHANNEL_B } from '@wr/testing';
import { resolveOutDir } from '../run-dir.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKER = path.join(ROOT, 'apps', 'worker', 'src', 'index.ts');
const BURST = path.join(ROOT, 'tests', 'stress', 'claim-burst.ts');
// CR-A2-05: isolated run dir by default; committed evidence only with an explicit --out <dir>.
const OUT = resolveOutDir('a1-stress');
console.log(`[a1-stress] reports -> ${path.relative(ROOT, OUT)}`);
const argv = process.argv.slice(2);
const flag = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const SEEDS = flag('--seeds', '11,23,37').split(',').map(Number);
const NW = Number(flag('--workers', '6'));
const WS = 'ws-main';
const HELD_OR_TERMINAL = new Set(['SUCCEEDED', 'FAILED_FINAL', 'CANCELLED', 'BLOCKED', 'RECONCILE_REQUIRED', 'WAITING_HUMAN', 'WAITING_AGENT']);

function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function run(cmd: string[], opts: { onSpawn?: (c: ChildProcess) => void } = {}): Promise<{ code: number | null; out: string; err: string; ms: number }> {
  const t0 = performance.now();
  return new Promise((resolve) => {
    const c = spawn(process.execPath, cmd, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    opts.onSpawn?.(c);
    let out = '';
    let err = '';
    c.stdout!.on('data', (d) => (out += d));
    c.stderr!.on('data', (d) => (err += d));
    c.on('close', (code) => resolve({ code, out, err, ms: performance.now() - t0 }));
  });
}
function dirSize(d: string): number {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? dirSize(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size;
  return n;
}
function startDate(daysAhead: number) {
  return new Date(Date.now() + daysAhead * 86_400_000).toISOString().slice(0, 10);
}

async function burst(seed: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wr-stress-burst-${seed}-`));
  const svc = new AppService({ dataDir: dir, withOwnerAuthority: true });
  const owner = svc.ownerPrincipal();
  svc.createChannel(owner, WS, WORK_REWIRED.channel, WORK_REWIRED.brand, [{ id: 'wr-yt', platform: 'youtube', displayName: 'YT (FIXTURE)' }]);
  svc.createChannel(owner, WS, FIXTURE_CHANNEL_B.channel, FIXTURE_CHANNEL_B.brand, [{ id: 'b-yt', platform: 'youtube', displayName: 'YT (FIXTURE)' }]);
  for (const [ch, tz, pillar] of [['work-rewired', 'America/New_York', 'free-local-ai'], ['bep-nha-fixture', 'Asia/Ho_Chi_Minh', 'quick-meals']] as const) {
    const body = fixturePlan({ timezone: tz, start: startDate(3), days: 20, platforms: ['youtube'], pillar, topicPrefix: `burst ${seed}` });
    svc.proposePlan(owner, WS, ch, 'burst', body);
    for (const sl of body.slots) svc.startRun(owner, WS, ch, { planId: 'burst', slotId: sl.slotId, includePublish: false });
  }
  const claimable = svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM jobs WHERE kind = 'research'`)!.n;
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
  const attempts = v.db.get<{ n: number }>('SELECT count(*) AS n FROM attempts')!.n;
  const running = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM jobs WHERE state = 'RUNNING' AND fence = 1`)!.n;
  v.close();
  fs.rmSync(dir, { recursive: true, force: true });
  const r = {
    claimableJobs: claimable, processes: NW, totalClaims: all.length, distinctJobs: new Set(all).size, duplicateClaims: all.length - new Set(all).size,
    workersThatClaimed: per.filter((p) => p.claimed.length > 0).length, perWorker: per.map((p) => ({ worker: p.worker, claims: p.claimed.length, busyRetries: p.busy })),
    dbAttempts: attempts, runningWithFence1: running, wallMs: Math.round(wall), exitCodes: res.map((x) => x.code),
  };
  const violations: string[] = [];
  if (r.totalClaims !== claimable) violations.push(`burst: ${r.totalClaims} claims != ${claimable} claimable`);
  if (r.duplicateClaims !== 0) violations.push('burst: duplicate claims');
  if (r.dbAttempts !== claimable || r.runningWithFence1 !== claimable) violations.push('burst: DB attempts/fences mismatch');
  if (r.workersThatClaimed < 2) violations.push('burst: fewer than 2 processes won claims (no real contention)');
  if (res.some((x) => x.code !== 0)) violations.push('burst: a claimer process failed');
  return { r, violations };
}

async function workflow(seed: number) {
  const rand = rng(seed);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wr-stress-wf-${seed}-`));
  const svc = new AppService({ dataDir: dir, withOwnerAuthority: true });
  const owner = svc.ownerPrincipal();
  svc.createChannel(owner, WS, WORK_REWIRED.channel, WORK_REWIRED.brand, [
    { id: 'wr-yt', platform: 'youtube', displayName: 'YT (FIXTURE)' }, { id: 'wr-fb', platform: 'facebook', displayName: 'FB (FIXTURE)' }, { id: 'wr-tt', platform: 'tiktok', displayName: 'TT (FIXTURE)' },
  ]);
  svc.createChannel(owner, WS, FIXTURE_CHANNEL_B.channel, FIXTURE_CHANNEL_B.brand, [{ id: 'b-yt', platform: 'youtube', displayName: 'YT (FIXTURE)' }, { id: 'b-fb', platform: 'facebook', displayName: 'FB (FIXTURE)' }]);
  const plans = [
    { ch: 'work-rewired', body: fixturePlan({ timezone: 'America/New_York', start: startDate(3), days: 8, platforms: ['youtube', 'facebook', 'tiktok'], pillar: 'free-local-ai', topicPrefix: `stress ${seed}` }) },
    { ch: 'bep-nha-fixture', body: fixturePlan({ timezone: 'Asia/Ho_Chi_Minh', start: startDate(3), days: 8, platforms: ['youtube', 'facebook'], pillar: 'quick-meals', topicPrefix: `stress ${seed}`, time: '19:30' }) },
  ];
  const scenarios: Record<string, string> = {};
  let runs = 0;
  for (const p of plans) {
    const pl = svc.proposePlan(owner, WS, p.ch, 'stress', p.body);
    svc.approvePlan(owner, WS, p.ch, 'stress', pl.version);
    for (const sl of p.body.slots) {
      const yt = (['ok', 'ambiguous-after-create', 'transient-before-send'] as const)[Math.floor(rand() * 3)]!;
      const sc: Partial<Scenario> = {
        providers: { claude: [rand() < 0.3 ? 'quota' : 'success'] },
        faults: { youtube: yt === 'transient-before-send' ? ['transient-before-send', 'ok'] : [yt], facebook: rand() < 0.4 ? ['transient-before-send', 'ok'] : ['ok'] },
      };
      const r = svc.startRun(owner, WS, p.ch, { planId: 'stress', slotId: sl.slotId, scenario: sc });
      scenarios[r.runId] = `${p.ch}:${sl.slotId}:yt=${yt}`;
      runs++;
    }
  }
  // Shared logical job: the same slot is run a second time (same content identity, same intents).
  const shared = svc.startRun(owner, WS, 'work-rewired', { planId: 'stress', slotId: plans[0]!.body.slots[0]!.slotId, scenario: { providers: { claude: ['success'] }, faults: {} } });
  runs++;
  const totalJobs = svc.db.get<{ n: number }>('SELECT count(*) AS n FROM jobs')!.n;
  svc.close();

  const t0 = performance.now();
  const children: ChildProcess[] = [];
  const wargs = (id: string, idle: number) => [WORKER, '--data', dir, '--id', id, '--lease-ms', '4000', '--poll-ms', '50', '--idle-exit-ms', String(idle), '--quiet'];
  const workers = Array.from({ length: NW }, (_, i) => run(wargs(`w${i}`, 6000), { onSpawn: (c) => children.push(c) }));
  await sleep(4000);
  // Terminate two workers abruptly mid-run (TerminateProcess on Windows): their leases must expire and be recovered.
  const killed = children.slice(0, 2).map((c) => c.pid);
  for (const c of children.slice(0, 2)) c.kill('SIGKILL');
  const replacements = Array.from({ length: 2 }, (_, i) => run(wargs(`r${i}`, 6000)));
  const phase1 = await Promise.all([...workers, ...replacements]);
  // Queue restart: fresh workers (startup reconcile first), repeated until nothing is claimable or 6 passes.
  const passes: number[] = [];
  for (let pass = 0; pass < 6; pass++) {
    const v = new AppService({ dataDir: dir, withOwnerAuthority: true });
    const open = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM jobs WHERE state IN ('QUEUED','RETRYABLE','RUNNING')`)!.n;
    const live = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM jobs WHERE state IN ('RETRYABLE','RUNNING')`)!.n;
    v.close();
    passes.push(open);
    // Stop when nothing is open, or a pass made no progress and only QUEUED jobs behind a held/failed upstream remain.
    if (open === 0 || (live === 0 && passes.length > 1 && passes[passes.length - 2] === open)) break;
    await Promise.all(Array.from({ length: 3 }, (_, i) => run(wargs(`q${pass}-${i}`, 8000))));
  }
  const wallMs = performance.now() - t0;

  const v = new AppService({ dataDir: dir, withOwnerAuthority: true });
  const states = Object.fromEntries(v.db.all<{ state: string; n: number }>('SELECT state, count(*) AS n FROM jobs GROUP BY state').map((r) => [r.state, r.n]));
  // A QUEUED job is accounted for when an upstream dependency is held or terminal without success (it waits for the
  // owner/agent, by design). A QUEUED job whose dependencies all SUCCEEDED, or any RUNNING/RETRYABLE job, is lost.
  const jobRows = v.db.all<{ workspace_id: string; channel_id: string; id: string; state: string }>(`SELECT workspace_id, channel_id, id, state FROM jobs`);
  const stateOf = new Map(jobRows.map((j) => [`${j.workspace_id}/${j.channel_id}/${j.id}`, j.state]));
  const depsOf = new Map<string, string[]>();
  for (const d of v.db.all<{ workspace_id: string; channel_id: string; job_id: string; dep_id: string }>('SELECT workspace_id, channel_id, job_id, dep_id FROM job_deps')) {
    const k = `${d.workspace_id}/${d.channel_id}/${d.job_id}`;
    depsOf.set(k, [...(depsOf.get(k) ?? []), `${d.workspace_id}/${d.channel_id}/${d.dep_id}`]);
  }
  const heldUpstream = (k: string, seen = new Set<string>()): string | null => {
    for (const d of depsOf.get(k) ?? []) {
      if (seen.has(d)) continue;
      seen.add(d);
      const st = stateOf.get(d)!;
      if (st !== 'SUCCEEDED' && HELD_OR_TERMINAL.has(st)) return `${d.split('/').pop()}:${st}`;
      const up = heldUpstream(d, seen);
      if (up) return up;
    }
    return null;
  };
  const waitingOnUpstream: Record<string, number> = {};
  const notAccounted: Array<{ id: string; state: string }> = [];
  for (const j of jobRows) {
    if (HELD_OR_TERMINAL.has(j.state)) continue;
    const up = j.state === 'QUEUED' ? heldUpstream(`${j.workspace_id}/${j.channel_id}/${j.id}`) : null;
    if (up) waitingOnUpstream[up.split(':').pop()!] = (waitingOnUpstream[up.split(':').pop()!] ?? 0) + 1;
    else notAccounted.push({ id: j.id, state: j.state });
  }
  const failedJobs = v.db.all<{ channel_id: string; id: string; reason: string | null; error_class: string | null; attempts: number; max_attempts: number }>(`SELECT channel_id, id, reason, error_class, attempts, max_attempts FROM jobs WHERE state NOT IN ('SUCCEEDED','QUEUED')`);
  const failedAttempts = v.db.all<{ job_id: string; fence: number; outcome: string; detail: string | null }>(`SELECT a.job_id, a.fence, a.outcome, a.detail FROM attempts a JOIN jobs j ON j.workspace_id = a.workspace_id AND j.channel_id = a.channel_id AND j.id = a.job_id WHERE j.state NOT IN ('SUCCEEDED','QUEUED') ORDER BY a.job_id, a.fence`);
  const dupReceipts = v.db.get<{ n: number }>('SELECT count(*) - count(DISTINCT effect_key) AS n FROM receipts')!.n;
  const crossAgent = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM agent_attempts a WHERE NOT EXISTS (SELECT 1 FROM runs r WHERE r.workspace_id = a.workspace_id AND r.channel_id = a.channel_id AND a.task_id LIKE r.id || '-%')`)!.n;
  const crossArtifacts = v.db.all<{ channel_id: string; rel_path: string }>('SELECT channel_id, rel_path FROM artifacts').filter((a) => !fs.existsSync(path.join(dir, 'artifacts', WS, a.channel_id, a.rel_path))).length;
  // Stale commits: a job's terminal outcome must come from its latest fence; no older attempt may be recorded as the job's success.
  const staleCommits = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM attempts a JOIN jobs j ON j.workspace_id = a.workspace_id AND j.channel_id = a.channel_id AND j.id = a.job_id WHERE a.outcome = 'SUCCEEDED' AND a.fence <> j.fence`)!.n;
  const leaseExpired = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM attempts WHERE outcome = 'LEASE_EXPIRED'`)!.n;
  const attempts = v.db.get<{ n: number; mx: number }>('SELECT count(*) AS n, max(fence) AS mx FROM attempts')!;
  const sim = new SimPlatform(v.db, systemClock);
  const remote: Array<{ ch: string; dest: string; state: string; objects: number; uploadCalls: number }> = [];
  for (const ch of ['work-rewired', 'bep-nha-fixture']) {
    for (const i of listIntents(v.db, scope(WS, ch))) {
      if (!i.marker) continue;
      const calls = Number(v.db.get<{ n: number }>('SELECT coalesce(sum(calls),0) AS n FROM sim_calls WHERE platform = ? AND marker = ?', [i.destination, i.marker])!.n);
      remote.push({ ch, dest: i.destination, state: i.state, objects: sim.countObjects(i.destination, i.marker), uploadCalls: calls });
    }
  }
  const lat = v.db.all<{ ms: number }>(`SELECT (julianday(updated_at) - julianday(created_at)) * 86400000.0 AS ms FROM jobs WHERE state = 'SUCCEEDED'`).map((r) => r.ms).sort((a, b) => a - b);
  const q = (p: number) => Math.round(lat[Math.min(lat.length - 1, Math.floor(p * lat.length))] ?? 0);
  const intentsSharedSlot = listIntents(v.db, scope(WS, 'work-rewired')).filter((i) => i.slotId === plans[0]!.body.slots[0]!.slotId).length;
  const sharedJobs = v.db.all<{ kind: string; destination: string | null; state: string; reason: string | null }>(`SELECT kind, destination, state, reason FROM jobs WHERE run_id = ? AND kind = 'publish'`, [shared.runId]);
  v.close();
  const disk = dirSize(dir);
  fs.rmSync(dir, { recursive: true, force: true });

  const verifiedWithObjects = remote.filter((r) => ['REMOTE_SCHEDULED', 'PUBLISHED'].includes(r.state));
  const r = {
    runs, totalJobs, states, queuedWaitingOnHeldUpstream: waitingOnUpstream, failedJobs, failedAttempts, notAccounted, duplicateReceipts: dupReceipts, crossChannelAgentAttempts: crossAgent, artifactsOutsideOwnChannel: crossArtifacts, staleCommits,
    leaseExpiredAttempts: leaseExpired, totalAttempts: attempts.n, maxFence: attempts.mx, killedWorkerPids: killed, workerExitCodes: phase1.map((x) => x.code), restartPassesOpenJobs: passes,
    remote: { intentsWithMarker: remote.length, maxObjectsPerMarker: Math.max(0, ...remote.map((x) => x.objects)), verifiedIntents: verifiedWithObjects.length, verifiedWithExactlyOneObject: verifiedWithObjects.filter((x) => x.objects === 1).length, heldIntents: remote.filter((x) => !['REMOTE_SCHEDULED', 'PUBLISHED'].includes(x.state)).map((x) => `${x.ch}/${x.dest}:${x.state}:objects=${x.objects}`) },
    sharedLogicalJob: { intentsForSharedSlot: intentsSharedSlot, secondRunPublishJobs: sharedJobs },
    latencyMs: { p50: q(0.5), p95: q(0.95), max: Math.round(lat[lat.length - 1] ?? 0) }, wallMs: Math.round(wallMs), diskBytes: disk, harnessRssMb: Math.round(process.memoryUsage().rss / 1e6),
  };
  const violations: string[] = [];
  if (totalJobs < 120) violations.push(`only ${totalJobs} jobs`);
  if (notAccounted.length) violations.push(`unaccounted/lost jobs: ${JSON.stringify(notAccounted.slice(0, 5))}`);
  if (dupReceipts !== 0) violations.push('duplicate receipts');
  if (crossAgent !== 0 || crossArtifacts !== 0) violations.push('cross-channel writes');
  if (staleCommits !== 0) violations.push('stale commits');
  if (r.remote.maxObjectsPerMarker > 1) violations.push('duplicate remote object for a marker');
  if (r.remote.verifiedWithExactlyOneObject !== r.remote.verifiedIntents) violations.push('verified intent without exactly one remote object');
  if (intentsSharedSlot !== 3) violations.push(`shared logical slot produced ${intentsSharedSlot} intents (expected 3)`);
  return { r, violations };
}

acquireHeavyLock('stress'); // CR-A1-02: refuses while another heavy suite runs; released on exit
fs.mkdirSync(OUT, { recursive: true });
const summary: Array<Record<string, unknown>> = [];
let failed = false;
for (const seed of SEEDS) {
  const b = await burst(seed);
  const w = await workflow(seed);
  const rec = { seed, host: { platform: process.platform, release: os.release(), cpus: os.cpus().length, freeMemMb: Math.round(os.freemem() / 1e6), node: process.version }, burst: b.r, workflow: w.r, violations: [...b.violations, ...w.violations] };
  fs.writeFileSync(path.join(OUT, `stress_${seed}.json`), JSON.stringify(rec, null, 2));
  summary.push({ seed, burstClaims: b.r.totalClaims, burstWorkers: b.r.workersThatClaimed, jobs: w.r.totalJobs, states: w.r.states, killed: w.r.killedWorkerPids.length, leaseExpired: w.r.leaseExpiredAttempts, dupReceipts: w.r.duplicateReceipts, maxObjects: w.r.remote.maxObjectsPerMarker, wallMs: w.r.wallMs, violations: rec.violations });
  if (rec.violations.length) failed = true;
  process.stdout.write(`seed ${seed}: ${rec.violations.length ? 'FAIL ' + rec.violations.join('; ') : 'PASS'} (burst ${b.r.totalClaims}/${b.r.claimableJobs} by ${b.r.workersThatClaimed} procs; workflow ${w.r.totalJobs} jobs ${JSON.stringify(w.r.states)})\n`);
}
fs.writeFileSync(path.join(OUT, 'stress_summary.json'), JSON.stringify(summary, null, 2));
process.exitCode = failed ? 1 : 0;
