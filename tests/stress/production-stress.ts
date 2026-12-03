/**
 * WR-01.A4 production-queue stress (local, FIXTURE only: FakeEngine + FixtureCreativeAgents, no LumReels, no network, no
 * model, nothing publishes). For each seed:
 *  - Phase A burst: 40 production requests started (40 claimable PREPARE jobs on 2 channels); 10 OS processes x 3 claimer
 *    identities (30 competing claimers, each with its own SQLite connection) released by a file barrier, claim only.
 *  - Phase B: 2 isolated-pilot channels x 8 requests x 9 stage jobs = 144 jobs on the shared A1 queue. Mixed: FIXTURE
 *    creative bundles, agent-authored scripts (first agent QUOTA -> fail-over), an authored scene without index.html
 *    (VALIDATE blocks, downstream held), 2 owner cancellations mid-run, the first render of 2 (never killed) workers TRANSIENT, the
 *    global one-heavy-render lock, 2 ghost leases abandoned, 6 worker processes with 2 force-killed mid-run, 2
 *    replacements, restart passes; finally the ghosts try to promote with their stale fences.
 * Invariants: no duplicate accepted receipt (per stage and per job); no stale-fence commit (accepted receipt fence =
 * job fence; ghosts refused, receipt count unchanged); no cross-channel artifact/receipt; every artifact file present
 * with its recorded sha256; no lost job (each job terminal, or QUEUED only behind a BLOCKED/CANCELLED upstream);
 * blocked/held are REPORTED with reasons, never hidden; zero publish intents; render lock not left held.
 * Writes production_stress_<seed>.json (+ summary) to .tmp/runs/production-stress-<id>/ (or --out <dir>). Exit 1 on violation.
 *   node tests/stress/production-stress.ts [--seeds 11,23,37] [--workers 6]
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { acquireHeavyLock } from '../heavy-lock.ts';
import { AppService } from '@wr/service';
import { FakeEngine } from '@wr/production';
import { resolveOutDir } from '../run-dir.ts';
import { PILOT, fxPilotRequest, seedPilot } from '../integration/production-fixtures.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKER = path.join(ROOT, 'tests', 'stress', 'production-worker.ts');
const BURST = path.join(ROOT, 'tests', 'stress', 'production-claim-burst.ts');
const OUT = resolveOutDir('production-stress');
console.log(`[production-stress] reports -> ${path.relative(ROOT, OUT)}`);
const argv = process.argv.slice(2);
const flag = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d);
const SEEDS = flag('--seeds', '11,23,37').split(',').map(Number);
const NW = Number(flag('--workers', '6'));
const WS = 'ws-main';
const CHANS = [PILOT, `${PILOT}-b`];
const TERMINAL = new Set(['SUCCEEDED', 'FAILED_FINAL', 'CANCELLED', 'BLOCKED']);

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
const sha = (f: string) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');

function setup(dir: string) {
  const svc = new AppService({ dataDir: dir, withOwnerAuthority: true, productionEngine: async () => new FakeEngine({ renderDelayMs: 50 }) });
  const owner = svc.ownerPrincipal();
  for (const ch of CHANS) seedPilot(svc, owner, ch);
  return { svc, owner };
}
const req = (ch: string, id: string, over: Record<string, unknown> = {}) => ({ ...fxPilotRequest(id, over), channelId: ch });

async function burst(seed: number) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wr-pburst-${seed}-`));
  const { svc, owner } = setup(dir);
  for (const ch of CHANS)
    for (let i = 0; i < 20; i++) {
      svc.production.createRequest(owner, WS, ch, req(ch, `b${seed}-${i}`));
      svc.production.start(owner, WS, ch, `b${seed}-${i}`);
    }
  const claimable = svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM jobs WHERE kind = 'production' AND id LIKE '%-prepare' AND state = 'QUEUED'`)!.n;
  svc.close();
  const barrier = path.join(dir, 'go');
  const ps = Array.from({ length: 10 }, (_, i) => run([BURST, path.join(dir, 'wr.db'), barrier, `p${i}`, '3']));
  await sleep(2500);
  const t0 = performance.now();
  fs.writeFileSync(barrier, 'go');
  const res = await Promise.all(ps);
  const wall = performance.now() - t0;
  const per = res.map((r) => (r.code === 0 ? JSON.parse(r.out.trim().split('\n').pop()!) : { prefix: '?', claimers: 0, claimed: [], busy: -1, err: r.err.slice(0, 500) }));
  const all = per.flatMap((p) => p.claimed.map((c: { id: string; ch: string }) => `${c.ch}/${c.id}`));
  const claimers = new Set(per.flatMap((p) => p.claimed.map((c: { worker: string }) => c.worker)));
  const v = new AppService({ dataDir: dir, withOwnerAuthority: true });
  const running = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM jobs WHERE kind = 'production' AND state = 'RUNNING' AND fence = 1`)!.n;
  const attempts = v.db.get<{ n: number }>(`SELECT count(*) AS n FROM attempts a JOIN jobs j ON j.workspace_id = a.workspace_id AND j.channel_id = a.channel_id AND j.id = a.job_id WHERE j.kind = 'production'`)!.n;
  v.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const r = { claimableJobs: claimable, processes: 10, competingClaimers: per.reduce((n, p) => n + Number(p.claimers), 0), claimersThatWon: claimers.size, totalClaims: all.length, duplicateClaims: all.length - new Set(all).size, perProcess: per.map((p) => ({ prefix: p.prefix, claims: p.claimed.length, busyRetries: p.busy })), dbAttempts: attempts, runningWithFence1: running, wallMs: Math.round(wall), exitCodes: res.map((x) => x.code) };
  const violations: string[] = [];
  if (claimable < 30) violations.push(`burst: only ${claimable} claimable`);
  if (r.competingClaimers < 30) violations.push(`burst: only ${r.competingClaimers} claimers`);
  if (r.totalClaims !== claimable) violations.push(`burst: ${r.totalClaims} claims != ${claimable}`);
  if (r.duplicateClaims) violations.push('burst: duplicate claims');
  if (attempts !== claimable || running !== claimable) violations.push('burst: attempts/fences mismatch');
  if (new Set(per.filter((p) => p.claimed.length > 0).map((p) => p.prefix)).size < 2) violations.push('burst: fewer than 2 processes won claims');
  if (res.some((x) => x.code !== 0)) violations.push('burst: claimer failed');
  return { r, violations };
}

async function once(seed: number) {
  const rand = rng(seed);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `wr-pstress-${seed}-`));
  const { svc, owner } = setup(dir);
  const kinds: Record<string, string> = {};
  for (const ch of CHANS) {
    for (let i = 0; i < 8; i++) {
      const id = `s${seed}-${ch === PILOT ? 'a' : 'b'}${i}`;
      const kind = i === 5 ? 'AGENT' : i === 6 ? 'BAD_SCENE' : i === 7 ? 'CANCEL' : 'FIXTURE';
      kinds[`${ch}/${id}`] = kind;
      const base = fxPilotRequest(id);
      const over =
        kind === 'AGENT' ? { creative: undefined } : kind === 'BAD_SCENE' ? { creative: { ...base.creative, scene: [{ path: 'not-index.html', content: '<p>FIXTURE scene without index.html</p>' }] } } : {};
      svc.production.createRequest(owner, WS, ch, req(ch, id, over));
    }
  }
  // Start in a seeded order so claim order differs per seed.
  const order = Object.keys(kinds).sort(() => rand() - 0.5);
  for (const k of order) {
    const [ch, id] = k.split('/') as [string, string];
    svc.production.start(owner, WS, ch, id);
  }
  const totalJobs = svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM jobs WHERE kind = 'production'`)!.n;
  // Two ghost holders claim and vanish (stand-in for a worker killed while holding a lease).
  const ghosts = (['ghost-1', 'ghost-2'] as const).map((w) => ({ w, c: svc.production.claim(w, 3000) })).filter((g): g is { w: 'ghost-1' | 'ghost-2'; c: NonNullable<typeof g.c> } => !!g.c);

  const t0 = performance.now();
  const children: ChildProcess[] = [];
  const wargs = (id: string, idle: number) => [WORKER, '--data', dir, '--id', id, '--lease-ms', '4000', '--idle-exit-ms', String(idle), '--render-ms', String(300 + Math.floor(rand() * 300)), ...(id === 'w2' || id === 'w3' ? ['--transient'] : [])];
  const workers = Array.from({ length: NW }, (_, i) => run(wargs(`w${i}`, 6000), (c) => children.push(c)));
  // Owner cancels one request per channel while workers run.
  await sleep(1200 + Math.floor(rand() * 800));
  const cancelled: string[] = [];
  for (const [k, kind] of Object.entries(kinds)) {
    if (kind !== 'CANCEL') continue;
    const [ch, id] = k.split('/') as [string, string];
    svc.production.cancel(owner, WS, ch, id);
    cancelled.push(k);
  }
  await sleep(1000 + Math.floor(rand() * 1500));
  const killed = children.slice(0, 2).map((c) => c.pid);
  for (const c of children.slice(0, 2)) c.kill('SIGKILL');
  const replacements = Array.from({ length: 2 }, (_, i) => run(wargs(`r${i}`, 7000)));
  const phase1 = await Promise.all([...workers, ...replacements]);
  const openSql = `SELECT count(*) AS n FROM jobs j WHERE kind = 'production' AND (state IN ('RUNNING','RETRYABLE') OR (state = 'QUEUED' AND NOT EXISTS (SELECT 1 FROM job_deps d JOIN jobs dj ON dj.workspace_id = d.workspace_id AND dj.channel_id = d.channel_id AND dj.id = d.dep_id WHERE d.workspace_id = j.workspace_id AND d.channel_id = j.channel_id AND d.job_id = j.id AND dj.state <> 'SUCCEEDED')))`;
  const passes: number[] = [];
  for (let pass = 0; pass < 6; pass++) {
    const open = svc.db.get<{ n: number }>(openSql)!.n;
    passes.push(open);
    if (open === 0) break;
    await Promise.all(Array.from({ length: 3 }, (_, i) => run(wargs(`q${pass}-${i}`, 7000))));
  }
  // Ghosts come back with their stale fences: they must not promote anything.
  const acceptedBefore = svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts WHERE outcome IN ('ACCEPTED','SUPERSEDED')`)!.n;
  const ghostOutcomes: string[] = [];
  for (const g of ghosts) {
    try {
      ghostOutcomes.push(String(await svc.production.execute(g.c, g.w)));
    } catch (e) {
      ghostOutcomes.push((e as { code?: string }).code ?? 'ERROR');
    }
  }
  const acceptedAfter = svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts WHERE outcome IN ('ACCEPTED','SUPERSEDED')`)!.n;
  const wallMs = Math.round(performance.now() - t0);

  const db = svc.db;
  const states = Object.fromEntries(db.all<{ state: string; n: number }>(`SELECT state, count(*) AS n FROM jobs WHERE kind = 'production' GROUP BY state`).map((r) => [r.state, r.n]));
  const blocked = db.all<{ channel_id: string; id: string; reason: string | null }>(`SELECT channel_id, id, reason FROM jobs WHERE kind = 'production' AND state IN ('BLOCKED','FAILED_FINAL','WAITING_AGENT')`).map((j) => ({ job: `${j.channel_id}/${j.id}`, reason: (j.reason ?? '').slice(0, 120) }));
  const nonTerminal = db.all<{ channel_id: string; id: string; state: string }>(`SELECT channel_id, id, state FROM jobs WHERE kind = 'production'`).filter((j) => !TERMINAL.has(j.state));
  // QUEUED behind a BLOCKED/CANCELLED/FAILED_FINAL upstream, directly or transitively (fixpoint over job_deps).
  const deps = db.all<{ channel_id: string; job_id: string; dep_id: string }>(`SELECT d.channel_id, d.job_id, d.dep_id FROM job_deps d JOIN jobs j ON j.workspace_id = d.workspace_id AND j.channel_id = d.channel_id AND j.id = d.job_id WHERE j.kind = 'production'`);
  const stateOf = new Map(db.all<{ channel_id: string; id: string; state: string }>(`SELECT channel_id, id, state FROM jobs WHERE kind = 'production'`).map((j) => [`${j.channel_id}/${j.id}`, j.state]));
  const stopped = new Set([...stateOf].filter(([, st]) => ['BLOCKED', 'CANCELLED', 'FAILED_FINAL'].includes(st)).map(([k]) => k));
  for (let changed = true; changed; ) {
    changed = false;
    for (const d of deps) {
      const k = `${d.channel_id}/${d.job_id}`;
      if (!stopped.has(k) && stateOf.get(k) === 'QUEUED' && stopped.has(`${d.channel_id}/${d.dep_id}`)) (stopped.add(k), (changed = true));
    }
  }
  const heldBehindUpstream = nonTerminal.filter((j) => j.state === 'QUEUED' && stopped.has(`${j.channel_id}/${j.id}`));
  const lost = nonTerminal.filter((j) => !heldBehindUpstream.includes(j));
  const dupAcceptedPerStage = db.get<{ n: number }>(`SELECT count(*) AS n FROM (SELECT 1 FROM production_stage_receipts WHERE accepted = 1 GROUP BY workspace_id, channel_id, request_id, stage HAVING count(*) > 1)`)!.n;
  const dupAcceptedPerJob = db.get<{ n: number }>(`SELECT count(*) AS n FROM (SELECT 1 FROM production_stage_receipts WHERE outcome IN ('ACCEPTED','SUPERSEDED') GROUP BY workspace_id, channel_id, job_id HAVING count(*) > 1)`)!.n;
  const staleCommits = db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts r JOIN jobs j ON j.workspace_id = r.workspace_id AND j.channel_id = r.channel_id AND j.id = r.job_id WHERE r.outcome IN ('ACCEPTED','SUPERSEDED') AND (r.attempt_fence <> j.fence OR j.state <> 'SUCCEEDED')`)!.n;
  const staleRefused = db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts WHERE outcome = 'STALE_REFUSED'`)!.n;
  const crossReceipts = db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts r JOIN jobs j ON j.id = r.job_id WHERE j.channel_id <> r.channel_id OR j.workspace_id <> r.workspace_id`)!.n;
  const leaseExpired = db.get<{ n: number }>(`SELECT count(*) AS n FROM attempts a JOIN jobs j ON j.workspace_id = a.workspace_id AND j.channel_id = a.channel_id AND j.id = a.job_id WHERE j.kind = 'production' AND a.outcome = 'LEASE_EXPIRED'`)?.n ?? 0;
  const transientRetries = db.get<{ n: number }>(`SELECT count(*) AS n FROM attempts a JOIN jobs j ON j.workspace_id = a.workspace_id AND j.channel_id = a.channel_id AND j.id = a.job_id WHERE j.kind = 'production' AND j.id LIKE '%-render' AND a.outcome = 'RETRYABLE'`)?.n ?? 0;
  const agentCalls = db.all<{ provider: string; outcome: string; n: number }>(`SELECT provider, outcome, count(*) AS n FROM planner_strategy_calls GROUP BY provider, outcome`);
  const publishIntents = db.get<{ n: number }>('SELECT count(*) AS n FROM publish_intents')!.n;
  const perChannel: Record<string, unknown> = {};
  const violations: string[] = [];
  for (const ch of CHANS) {
    const reqIds = new Set(db.all<{ id: string }>('SELECT id FROM production_requests WHERE workspace_id = ? AND channel_id = ?', [WS, ch]).map((r) => r.id));
    const arts = db.all<{ rel_path: string; sha256: string }>(`SELECT rel_path, sha256 FROM artifacts WHERE workspace_id = ? AND channel_id = ? AND rel_path LIKE '_production/%'`, [WS, ch]);
    const foreign = arts.filter((a) => !reqIds.has(a.rel_path.split('/')[1]!)).length;
    const missingOrBad = arts.filter((a) => {
      const f = path.join(dir, 'artifacts', WS, ch, ...a.rel_path.split('/'));
      return !fs.existsSync(f) || sha(f) !== a.sha256;
    }).length;
    const masters = db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts WHERE workspace_id = ? AND channel_id = ? AND stage = 'RENDER' AND accepted = 1`, [WS, ch])!.n;
    const reviewReady = db.get<{ n: number }>(`SELECT count(*) AS n FROM production_stage_receipts WHERE workspace_id = ? AND channel_id = ? AND stage = 'REVIEW_READY' AND accepted = 1`, [WS, ch])!.n;
    perChannel[ch] = { requests: reqIds.size, artifacts: arts.length, foreignArtifacts: foreign, missingOrHashMismatch: missingOrBad, acceptedMasters: masters, reviewReady };
    if (foreign) violations.push(`${ch}: ${foreign} artifacts of another channel's request`);
    if (missingOrBad) violations.push(`${ch}: ${missingOrBad} artifact files missing or sha256 mismatch`);
    if (reviewReady < 6) violations.push(`${ch}: only ${reviewReady} REVIEW_READY (expected >= 6: 5 FIXTURE + 1 agent)`);
  }
  const lock = svc.production.renderLock();
  svc.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (totalJobs < 120) violations.push(`only ${totalJobs} production jobs`);
  if (lost.length) violations.push(`lost jobs: ${JSON.stringify(lost.slice(0, 5))}`);
  if (dupAcceptedPerStage || dupAcceptedPerJob) violations.push(`duplicate accepted receipts (stage ${dupAcceptedPerStage}, job ${dupAcceptedPerJob})`);
  if (staleCommits) violations.push(`${staleCommits} accepted receipts with a fence that is not the job's final SUCCEEDED fence`);
  if (acceptedAfter !== acceptedBefore) violations.push(`ghost promotion changed accepted receipts ${acceptedBefore} -> ${acceptedAfter}`);
  if (ghostOutcomes.some((o) => o === 'SUCCEEDED')) violations.push(`a ghost (stale fence) succeeded: ${ghostOutcomes.join(',')}`);
  if (crossReceipts) violations.push(`${crossReceipts} receipts referencing another channel's job`);
  if (publishIntents) violations.push(`${publishIntents} publish intents created`);
  if (lock && lock.expiresAt > new Date().toISOString()) violations.push(`render lock left held by ${lock.holder}`);
  const badBlocked = blocked.filter((b) => !/-validate$/.test(b.job));
  if (badBlocked.length) violations.push(`unexpected BLOCKED/FAILED/WAITING jobs: ${JSON.stringify(badBlocked.slice(0, 5))}`);
  return {
    r: { totalJobs, states, blockedOrHeld: blocked, heldBehindUpstream: heldBehindUpstream.length, cancelledRequests: cancelled, perChannel, killedWorkerPids: killed, workerExitCodes: phase1.map((x) => x.code), workerErrors: phase1.filter((x) => x.code !== 0 && x.err).map((x) => x.err.slice(-300)), ghostOutcomes, staleRefusedReceipts: staleRefused, leaseExpiredAttempts: leaseExpired, renderTransientRetries: transientRetries, agentCalls, restartPassesOpenJobs: passes, harnessRssMb: Math.round(process.memoryUsage().rss / 1e6), wallMs },
    violations,
  };
}

acquireHeavyLock('production-stress'); // CR-A1-02: refuses while another heavy suite runs; released on exit
fs.mkdirSync(OUT, { recursive: true });
const summary: Array<Record<string, unknown>> = [];
let failed = false;
for (const seed of SEEDS) {
  const b = await burst(seed);
  const w = await once(seed);
  w.violations.push(...b.violations);
  const rec = { seed, label: 'FIXTURE (FakeEngine, FixtureCreativeAgent; no real render, no model, no publish)', host: { platform: process.platform, release: os.release(), cpus: os.cpus().length, freeMemMb: Math.round(os.freemem() / 1e6), node: process.version }, burst: b.r, ...w.r, violations: w.violations };
  fs.writeFileSync(path.join(OUT, `production_stress_${seed}.json`), JSON.stringify(rec, null, 2));
  summary.push({ seed, burstClaims: b.r.totalClaims, burstClaimers: b.r.competingClaimers, jobs: w.r.totalJobs, states: w.r.states, held: w.r.heldBehindUpstream, killed: w.r.killedWorkerPids.length, ghosts: w.r.ghostOutcomes, wallMs: w.r.wallMs, violations: w.violations });
  if (w.violations.length) failed = true;
  process.stdout.write(`seed ${seed}: ${w.violations.length ? 'FAIL ' + w.violations.join('; ') : 'PASS'} (${w.r.totalJobs} jobs ${JSON.stringify(w.r.states)}, held-behind-upstream ${w.r.heldBehindUpstream}, ghosts ${w.r.ghostOutcomes.join(',')}, ${w.r.wallMs} ms)\n`);
}
fs.writeFileSync(path.join(OUT, 'production_stress_summary.json'), JSON.stringify(summary, null, 2));
process.exitCode = failed ? 1 : 0;
