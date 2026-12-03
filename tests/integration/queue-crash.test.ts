import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { claimNext, completeJob, heartbeat, getJob, systemPrincipal, type FakeClock } from '@wr/core';
import { scope } from '@wr/storage';
import { listIntents, SimPlatform } from '@wr/publishing';
import { AppService, type Scenario } from '@wr/service';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKER = path.join(HERE, 'fixtures', 'proc-worker.ts');
const sA = scope(WS, 'work-rewired');

function proc(args: string[]): Promise<{ code: number | null; out: Record<string, unknown> | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WORKER, ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const t = setTimeout(() => child.kill(), 60_000);
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(t);
      const line = out.trim().split('\n').filter(Boolean).pop();
      resolve({ code, out: line ? JSON.parse(line) : null, stderr: err });
    });
  });
}

/** Run every non-publish stage in-process (no crash), leaving publish jobs queued. */
async function runUntilPublish(svc: AppService, clock: FakeClock) {
  for (let i = 0; i < 100; i++) {
    const c = claimNext(svc.db, clock, { worker: 'prep', leaseMs: 60_000, kinds: ['research', 'script', 'render', 'qa', 'metadata'] });
    if (!c) return;
    await svc.execute(c, 'prep');
  }
}

function prepared(scenario: Partial<Scenario> = { providers: { claude: ['success'] }, faults: {} }) {
  const ctx = newService();
  const owner = ctx.svc.ownerPrincipal();
  const { pa } = seedTwoChannels(ctx.svc, owner);
  ctx.svc.approvePlan(owner, WS, 'work-rewired', 'plan-dec', pa.version);
  const run = ctx.svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec', scenario });
  return { ...ctx, owner, run };
}

describe('A1-T07 queue with real OS processes', () => {
  it('A1-T07-01 N independent processes released by a barrier contend for one job: exactly one owner (5 rounds)', async () => {
    const N = 6;
    for (let round = 0; round < 5; round++) {
      const { svc, clock, dataDir } = newService();
      seedTwoChannels(svc, svc.ownerPrincipal());
      svc.startRun(svc.ownerPrincipal(), WS, 'work-rewired', { planId: 'plan-dec', includePublish: false }); // exactly one claimable job (research)
      svc.close();
      const barrier = path.join(dataDir, `go-${round}`);
      const ps = Array.from({ length: N }, (_, i) => proc(['--data', dataDir, '--now', clock.nowIso(), '--worker', `p${i}`, '--barrier', barrier, '--claim-only']));
      await new Promise((r) => setTimeout(r, 1500)); // let all processes open the DB and wait at the barrier
      fs.writeFileSync(barrier, 'go');
      const res = await Promise.all(ps);
      for (const r of res) expect(r.code, r.stderr).toBe(0);
      const winners = res.filter((r) => r.out?.claimed);
      expect(winners.length).toBe(1);
      const check = new AppService({ dataDir, clock, withOwnerAuthority: true });
      const j = check.db.get<{ fence: number; lease_owner: string; n: number }>(`SELECT fence, lease_owner, (SELECT count(*) FROM attempts a WHERE a.job_id = jobs.id) AS n FROM jobs WHERE state = 'RUNNING'`)!;
      expect(j.fence).toBe(1);
      expect(j.n).toBe(1);
      expect(j.lease_owner).toBe(winners[0]!.out!.worker);
      check.close();
    }
  }, 180_000);

  it('A1-T07-02 stale lease/fence is rejected; heartbeat and attempt budget are durable across restart', async () => {
    const { svc, clock, dataDir } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec', includePublish: false });
    const c1 = claimNext(svc.db, clock, { worker: 'w1', leaseMs: 10_000 })!;
    expect(heartbeat(svc.db, clock, c1.s, c1.id, c1.fence, 'w1', 30_000)).toBe(true);
    const leaseAfterHb = getJob(svc.db, c1.s, c1.id).leaseExpiresAt;
    svc.close();
    // Restart: the extended lease survived.
    const svc2 = new AppService({ dataDir, clock, withOwnerAuthority: true });
    expect(getJob(svc2.db, c1.s, c1.id).leaseExpiresAt).toBe(leaseAfterHb);
    clock.advance(31_000);
    // Recovery sweep: expired non-side-effect job -> RETRYABLE with backoff (not immediately re-claimable).
    expect(claimNext(svc2.db, clock, { worker: 'w2', leaseMs: 10_000 })).toBeNull();
    expect(getJob(svc2.db, c1.s, c1.id).state).toBe('RETRYABLE');
    clock.advance(5_000);
    const c2 = claimNext(svc2.db, clock, { worker: 'w2', leaseMs: 10_000 })!;
    expect(c2.id).toBe(c1.id);
    expect(c2.fence).toBe(c1.fence + 1);
    expect(() => completeJob(svc2.db, clock, c1.s, c1.id, c1.fence, 'w1', { to: 'SUCCEEDED' })).toThrow(/ownership lost|STALE/);
    expect(heartbeat(svc2.db, clock, c1.s, c1.id, c1.fence, 'w1', 30_000)).toBe(false);
    expect(completeJob(svc2.db, clock, c2.s, c2.id, c2.fence, 'w2', { to: 'SUCCEEDED' })).toBe('SUCCEEDED');
    svc2.close();
  });

  // A1-T22 gap tests: each layer of the durable attempt budget is checked on its own (not only end-to-end).
  function oneAttemptResearchJob() {
    const ctx = newService();
    const owner = ctx.svc.ownerPrincipal();
    seedTwoChannels(ctx.svc, owner);
    const run = ctx.svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec', includePublish: false });
    const id = `${run.runId}-research`;
    ctx.svc.db.run('UPDATE jobs SET max_attempts = 1 WHERE workspace_id = ? AND channel_id = ? AND id = ?', [sA.ws, sA.ch, id]);
    return { ...ctx, id };
  }

  it('A1-T07-03 lease expiry on the last allowed attempt: the recovery sweep itself finalises the job (FAILED_FINAL, not RETRYABLE)', () => {
    const { svc, clock, id } = oneAttemptResearchJob();
    const c = claimNext(svc.db, clock, { worker: 'w1', leaseMs: 1_000, kinds: ['research'] })!;
    expect(c.id).toBe(id);
    clock.advance(5_000);
    expect(claimNext(svc.db, clock, { worker: 'sweep', leaseMs: 1_000, kinds: ['analytics'] })).toBeNull(); // sweep only
    expect(getJob(svc.db, sA, id)).toMatchObject({ state: 'FAILED_FINAL', reason: 'LEASE_EXPIRED_ATTEMPTS_EXHAUSTED' });
    svc.close();
  });

  it('A1-T07-04 completeJob(RETRYABLE) on the last allowed attempt returns and persists FAILED_FINAL', () => {
    const { svc, clock, id } = oneAttemptResearchJob();
    const c = claimNext(svc.db, clock, { worker: 'w1', leaseMs: 60_000, kinds: ['research'] })!;
    expect(c.id).toBe(id);
    expect(completeJob(svc.db, clock, c.s, c.id, c.fence, 'w1', { to: 'RETRYABLE', reason: 'transient' })).toBe('FAILED_FINAL');
    expect(getJob(svc.db, sA, id)).toMatchObject({ state: 'FAILED_FINAL', reason: 'ATTEMPT_BUDGET_EXHAUSTED (transient)' });
    svc.close();
  });

  it('A1-T07-05 the claim path enforces the budget too: a queued job whose attempts already reached max_attempts is finalised, never claimed', () => {
    const { svc, clock, id } = oneAttemptResearchJob();
    // e.g. a row restored from a bundle/older build with its budget already used up (direct DB state)
    svc.db.run('UPDATE jobs SET attempts = 1 WHERE workspace_id = ? AND channel_id = ? AND id = ?', [sA.ws, sA.ch, id]);
    expect(claimNext(svc.db, clock, { worker: 'w1', leaseMs: 60_000, kinds: ['research'] })).toBeNull();
    expect(getJob(svc.db, sA, id)).toMatchObject({ state: 'FAILED_FINAL', reason: 'ATTEMPT_BUDGET_EXHAUSTED', attempts: 1 });
    svc.close();
  });

  it('A1-T07-06 stale fence with the SAME worker id: after its lease expired and it re-claimed, the old attempt cannot complete or heartbeat', () => {
    const { svc, clock } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec', includePublish: false });
    const old = claimNext(svc.db, clock, { worker: 'w1', leaseMs: 1_000, kinds: ['research'] })!;
    clock.advance(5_000); // lease lost
    expect(claimNext(svc.db, clock, { worker: 'sweep', leaseMs: 1_000, kinds: ['analytics'] })).toBeNull();
    clock.advance(10 * 60_000); // past the retry backoff
    const cur = claimNext(svc.db, clock, { worker: 'w1', leaseMs: 60_000, kinds: ['research'] })!;
    expect(cur.id).toBe(old.id);
    expect(cur.fence).toBe(old.fence + 1);
    // Same job, same worker id, older fence: ownership must be decided by the fence alone.
    expect(heartbeat(svc.db, clock, old.s, old.id, old.fence, 'w1', 60_000)).toBe(false);
    expect(() => completeJob(svc.db, clock, old.s, old.id, old.fence, 'w1', { to: 'SUCCEEDED' })).toThrow(expect.objectContaining({ code: 'STALE_FENCE' }));
    expect(getJob(svc.db, sA, cur.id)).toMatchObject({ state: 'RUNNING', fence: cur.fence });
    expect(completeJob(svc.db, clock, cur.s, cur.id, cur.fence, 'w1', { to: 'SUCCEEDED' })).toBe('SUCCEEDED');
    svc.close();
  });
});

describe('A1-T08 crash recovery with real process termination', () => {
  const points = ['before-intent', 'after-intent', 'after-call-before-remote-id', 'after-side-effect', 'before-commit'] as const;
  for (const point of points) {
    it(`A1-T08 crash ${point}: worker killed, restart, reconcile; exactly one remote object; no blind replay`, async () => {
      const { svc, clock, dataDir, run } = prepared();
      await runUntilPublish(svc, clock);
      expect(run.runId).toBeTruthy();
      svc.close();
      // The first claimable publish job (facebook, API path) is executed by a process that dies at the injected point.
      const r = await proc(['--data', dataDir, '--now', clock.nowIso(), '--worker', 'doomed', '--kinds', 'publish', '--crash', point, '--lease-ms', '60000']);
      // The process died at the injected point (exit 137) before completing.
      expect(r!.code, r!.stderr).toBe(137);
      // Restart (new process state on the same DB) after the lease expired.
      clock.advance(61_000);
      const svc2 = new AppService({ dataDir, clock, withOwnerAuthority: true });
      const crashedId = svc2.db.get<{ id: string }>(`SELECT job_id AS id FROM attempts WHERE worker = 'doomed'`)!.id;
      const dest = getJob(svc2.db, sA, crashedId).destination!;
      // Lease expiry of a side-effect job never re-queues it blindly.
      claimNext(svc2.db, clock, { worker: 'probe', leaseMs: 1, kinds: ['analytics'] });
      expect(getJob(svc2.db, sA, crashedId).state).toBe('RECONCILE_REQUIRED');
      const uploadsBefore = Number(svc2.db.get<{ n: number }>(`SELECT coalesce(sum(calls), 0) AS n FROM sim_calls WHERE platform = ?`, [dest])!.n);
      expect(uploadsBefore).toBe(point === 'before-intent' || point === 'after-intent' ? 0 : 1);
      // Worker-startup reconcile; for a held "0 matches" case, wait out the visibility window then reconcile again.
      svc2.reconcilePending(systemPrincipal('test'));
      if (getJob(svc2.db, sA, crashedId).state === 'RECONCILE_REQUIRED') {
        clock.advance(10 * 60_000);
        svc2.reconcilePending(systemPrincipal('test'));
      }
      // Healthy worker drains the rest.
      for (let i = 0; i < 60; i++) {
        const c = svc2.claim('healthy', 60_000);
        if (!c) {
          clock.advance(5_000);
          if (i > 50) break;
          continue;
        }
        await svc2.execute(c, 'healthy');
      }
      const intent = listIntents(svc2.db, sA).find((i) => i.destination === dest)!;
      expect(['REMOTE_SCHEDULED', 'PUBLISHED']).toContain(intent.state);
      expect(getJob(svc2.db, sA, crashedId).state).toBe('SUCCEEDED');
      const sim = new SimPlatform(svc2.db, clock);
      expect(sim.countObjects(dest, intent.marker!)).toBe(1);
      // Exactly one upload call in total: either the pre-crash call was adopted, or (no call was made) one safe retry.
      expect(Number(svc2.db.get<{ n: number }>(`SELECT calls AS n FROM sim_calls WHERE platform = ? AND marker = ?`, [dest, intent.marker])!.n)).toBe(1);
      const dup = svc2.db.get<{ n: number }>('SELECT count(*) - count(DISTINCT effect_key) AS n FROM receipts')!;
      expect(dup.n).toBe(0);
      svc2.close();
    }, 120_000);
  }

  it('A1-T08-poison a job that kills its worker on every attempt reaches FAILED_FINAL and is never claimed again', async () => {
    const { svc, clock, dataDir } = newService();
    seedTwoChannels(svc, svc.ownerPrincipal());
    const run = svc.startRun(svc.ownerPrincipal(), WS, 'work-rewired', { planId: 'plan-dec', includePublish: false });
    svc.close();
    const research = `${run.runId}-research`;
    let crashes = 0;
    for (let i = 0; i < 30; i++) {
      const r = await proc(['--data', dataDir, '--now', clock.nowIso(), '--worker', `w${i}`, '--kinds', 'research', '--crash', 'before-commit', '--lease-ms', '1000']);
      if (r.code === 137) crashes++;
      else expect(r.out?.claimed ?? null, r.stderr).toBeNull(); // not due yet (backoff) or parked
      clock.advance(10 * 60_000);
      const peek = new AppService({ dataDir, clock, withOwnerAuthority: true });
      claimNext(peek.db, clock, { worker: 'sweep', leaseMs: 1000, kinds: ['analytics'] }); // recovery sweep only
      const st = getJob(peek.db, sA, research).state;
      peek.close();
      if (st === 'FAILED_FINAL') break;
    }
    const svc2 = new AppService({ dataDir, clock, withOwnerAuthority: true });
    claimNext(svc2.db, clock, { worker: 'final', leaseMs: 1000, kinds: ['analytics'] }); // triggers recovery sweep
    const j = getJob(svc2.db, sA, research);
    expect(j.state).toBe('FAILED_FINAL');
    expect(crashes).toBe(j.maxAttempts);
    expect(claimNext(svc2.db, clock, { worker: 'again', leaseMs: 1000, kinds: ['research'] })).toBeNull();
    svc2.close();
  }, 180_000);
});
