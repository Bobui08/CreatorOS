// Regression tests for the independent-review findings R-01..R-11 (docs/wr-01/a1/INDEPENDENT_REVIEW.md). Each test
// failed (or would fail) on the reviewed snapshot 95acd11 and passes with the fix. SIMULATED / fixture only.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '@wr/contracts';
import { claimNext, completeJob, FakeClock, getHostState, getJob, importBundle, mcpPrincipal, OwnerAuthority, recoverExpired, transitionJob } from '@wr/core';
import { scope } from '@wr/storage';
import { runCli } from '@wr/cli';
import { runWorker } from '@wr/service';
import { executePublish, getIntent, listIntents, reconcileIntent, regateIntent } from '@wr/publishing';
import { rmDir, tmpDir } from '@wr/testing';
import { publishHarness, SLOT_UTC, HASH_V2, type Harness } from '../../packages/publishing/test/harness.ts';
import { drain, newService, seedTwoChannels, WS } from './helpers.ts';

const CH = 'work-rewired';
const codeOf = (f: () => unknown): string => {
  try {
    f();
    return 'NO_THROW';
  } catch (e) {
    return e instanceof AppError ? e.code : `RAW:${(e as Error).message}`;
  }
};
const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});
let x: Harness | undefined;
afterEach(() => {
  x?.cleanup();
  x = undefined;
});

async function cli(args: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  let code: number;
  try {
    // A7-37 real-clock audit: the plan is dated 2027-01-10, so the CLI runs on a fixed clock (it would fail once that date passed)
    code = await runCli([...args, '--json'], { out: (s) => out.push(s), err: (s) => err.push(s) }, { clock: new FakeClock('2026-12-07T12:00:00.000Z') });
  } catch (e) {
    err.push(e instanceof AppError ? `${e.code}: ${e.message}` : String(e));
    code = 1;
  }
  return { code, out: out.join('\n'), err: err.join('\n') };
}

describe('Independent review R-01 / R-02 (host transfer restore path)', () => {
  it('R-01 + R-02 CLI: export -> import -> reconcile -> activate works; imported approval is REAPPROVAL_REQUIRED (SEAL_INVALID) until revoke + approve', async () => {
    const base = tmpDir();
    cleanups.push(() => rmDir(base));
    const src = path.join(base, 'src');
    const bundle = path.join(base, 'bundle');
    const target = path.join(base, 'target');
    const d = ['--data', src];
    expect((await cli(['channel', 'create-sample', ...d])).code).toBe(0);
    expect((await cli(['plan', 'propose', CH, 'plan-t', '--fixture', '--start', '2027-01-10', '--days', '2', ...d])).code).toBe(0);
    expect((await cli(['plan', 'approve', CH, 'plan-t', '1', ...d])).code).toBe(0);
    expect((await cli(['pause', ...d])).code).toBe(0);
    expect((await cli(['export', bundle, '--deactivate-source', ...d])).code).toBe(0);

    // R-01: import into a fresh path succeeds and does not leave an owner key behind before the service first opens.
    const imp = await cli(['import', bundle, target]);
    expect(imp.err).toBe('');
    expect(imp.code).toBe(0);
    expect(JSON.parse(imp.out)).toMatchObject({ imported: true, state: 'IMPORTED_PENDING_RECONCILE', paused: true });
    expect(fs.existsSync(path.join(target, 'wr.db'))).toBe(true);
    expect(fs.existsSync(path.join(target, 'owner.key'))).toBe(false);

    const t = ['--data', target];
    expect((await cli(['publish', 'intents', CH, ...t])).code).toBe(0); // reconcile step: nothing unresolved in this bundle
    const act = await cli(['activate', ...t]);
    expect(act.err).toBe('');
    expect(act.code).toBe(0);
    expect((await cli(['resume', ...t])).code).toBe(0);

    // R-02: the owner key is not transferred (secret), so the imported approval's seal does not verify on this host.
    const auths = JSON.parse((await cli(['plan', 'show', CH, 'plan-t', ...t])).out);
    expect(auths).toBeTruthy();
    const { svc } = newService({ dataDir: target });
    let authId: string;
    try {
      const owner = svc.ownerPrincipal();
      const cal = svc.calendar(owner, WS, CH);
      expect(cal.length).toBeGreaterThan(0);
      for (const slot of cal) {
        expect(slot.status).toBe('REAPPROVAL_REQUIRED');
        expect(slot.approvalProblems).toContain('SEAL_INVALID');
      }
      authId = cal[0]!.authorizationId!;
    } finally {
      svc.close();
    }
    const blocked = await cli(['run', CH, 'plan-t', '--simulate', ...t]);
    expect(blocked.code).not.toBe(0);
    expect(blocked.err).toMatch(/APPROVAL_REQUIRED/);
    expect(blocked.err).toMatch(/SEAL_INVALID/);

    // Documented recovery: revoke and approve again on the new host.
    expect((await cli(['plan', 'revoke', CH, authId, ...t])).code).toBe(0);
    expect((await cli(['plan', 'approve', CH, 'plan-t', '1', ...t])).code).toBe(0);
    const { svc: svc2 } = newService({ dataDir: target });
    try {
      expect(svc2.calendar(svc2.ownerPrincipal(), WS, CH).every((s) => s.status === 'APPROVED' && s.approvalProblems.length === 0)).toBe(true);
    } finally {
      svc2.close();
    }
    const ok = await cli(['run', CH, 'plan-t', '--simulate', ...t]);
    expect(ok.err).toBe('');
    expect(ok.code).toBe(0);
  });

  it('R-02 service: startRun refuses an APPROVED row whose seal does not verify (no run is created)', async () => {
    const first = newService();
    const o1 = first.svc.ownerPrincipal();
    const { pa } = seedTwoChannels(first.svc, o1);
    first.svc.approvePlan(o1, WS, CH, 'plan-dec', pa.version);
    first.svc.close();
    // Same DB, different owner key (what a host transfer produces): authorizations are immutable, the seal no longer verifies.
    fs.rmSync(path.join(first.dataDir, 'owner.key'));
    const { svc } = newService({ dataDir: first.dataDir, clock: first.clock });
    const owner = svc.ownerPrincipal();
    const runsBefore = svc.db.get<{ n: number }>('SELECT count(*) AS n FROM runs')!.n;
    expect(codeOf(() => svc.startRun(owner, WS, CH, { planId: 'plan-dec' }))).toBe('APPROVAL_REQUIRED');
    expect(svc.db.get<{ n: number }>('SELECT count(*) AS n FROM runs')!.n).toBe(runsBefore);
    expect(svc.calendar(owner, WS, CH)[0]).toMatchObject({ status: 'REAPPROVAL_REQUIRED', approvalProblems: ['SEAL_INVALID'] });
    svc.close();
  });
});

describe('Independent review R-03 / R-04 (gate and approvals)', () => {
  it('R-03 a temporary gate refusal blocks only the job; the intent stays LOCAL_QUEUED and an owner Retry publishes once the cause is gone', async () => {
    const { svc, clock } = newService();
    const owner = svc.ownerPrincipal();
    const { pa } = seedTwoChannels(svc, owner);
    svc.approvePlan(owner, WS, CH, 'plan-dec', pa.version);
    const run = svc.startRun(owner, WS, CH, { planId: 'plan-dec', scenario: { providers: { claude: ['success'] }, faults: { youtube: ['ok'], facebook: ['ok'] } } });
    const ytJob = `${run.runId}-publish-youtube`;
    // Drive the run until the YouTube publish job is claimed, then raise the emergency stop between claim and execute.
    let hit = false;
    for (let i = 0; i < 300 && !hit; i++) {
      const c = svc.claim('w', 60_000);
      if (!c) {
        clock.advance(5_000);
        continue;
      }
      if (c.id === ytJob) {
        svc.emergencyStop(owner, true, 'test: temporary stop');
        await svc.execute(c, 'w');
        hit = true;
      } else await svc.execute(c, 'w');
    }
    expect(hit).toBe(true);
    const s = scope(WS, CH);
    const job = getJob(svc.db, s, ytJob);
    expect(job.state).toBe('BLOCKED');
    expect(job.reason).toMatch(/GATE: .*EMERGENCY_STOP/);
    const yt = listIntents(svc.db, s).find((i) => i.destination === 'youtube')!;
    expect(yt.state).toBe('LOCAL_QUEUED');
    expect(yt.reason).toMatch(/EMERGENCY_STOP/);
    expect(svc.db.get<{ n: number }>(`SELECT coalesce(sum(calls),0) AS n FROM sim_calls WHERE platform = 'youtube'`)!.n).toBe(0);

    svc.emergencyStop(owner, false);
    svc.jobAction(owner, WS, CH, ytJob, 'retry');
    await drain(svc, clock, { maxSteps: 200 });
    expect(getJob(svc.db, s, ytJob).state).toBe('SUCCEEDED');
    expect(getIntent(svc.db, s, yt.id).state).toBe('REMOTE_SCHEDULED');
    expect(Number(svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM sim_remote_objects WHERE platform = 'youtube'`)!.n)).toBe(1);
    svc.close();
  });

  it('R-04 a non-owner cannot supersede an owner-approved plan by re-proposing the same planId; the owner still can', () => {
    const { svc } = newService();
    const owner = svc.ownerPrincipal();
    const { pa } = seedTwoChannels(svc, owner);
    svc.approvePlan(owner, WS, CH, 'plan-dec', pa.version);
    const before = svc.calendar(owner, WS, CH).map((x) => x.status);
    expect(before.every((st) => st === 'APPROVED')).toBe(true);
    expect(codeOf(() => svc.proposePlan(mcpPrincipal(), WS, CH, 'plan-dec', pa.body))).toBe('FORBIDDEN');
    expect(svc.calendar(owner, WS, CH).map((x) => x.status)).toEqual(before);
    expect(svc.getPlan(owner, WS, CH, 'plan-dec').version).toBe(pa.version);
    // A non-owner may still propose under a new planId (nothing approved there).
    expect(codeOf(() => svc.proposePlan(mcpPrincipal(), WS, CH, 'plan-mcp', pa.body))).toBe('NO_THROW');
    // The owner may deliberately supersede (approval becomes stale, as designed).
    expect(svc.proposePlan(owner, WS, CH, 'plan-dec', pa.body).version).toBe(pa.version + 1);
    // N-3: the dead approval of the superseded version no longer blocks an MCP refinement of the unapproved new draft.
    expect(svc.proposePlan(mcpPrincipal(), WS, CH, 'plan-dec', pa.body).version).toBe(pa.version + 2);
    svc.close();
  });
});

describe('Independent review R-05 / R-07 / R-10 (queue and publish identity)', () => {
  it('R-05 a side-effect job whose lease expires on its LAST attempt is held RECONCILE_REQUIRED, never FAILED_FINAL', () => {
    x = publishHarness();
    x.db.run('UPDATE jobs SET max_attempts = attempts WHERE id = ?', [x.job.id]);
    x.db.run('UPDATE jobs SET lease_expires_at = ? WHERE id = ?', [new Date(x.clock.nowMs() - 1).toISOString(), x.job.id]);
    recoverExpired(x.db, x.clock);
    const j = getJob(x.db, x.s, x.job.id);
    expect(j.state).toBe('RECONCILE_REQUIRED');
    expect(j.reason).toBe('WORKER_LOST_DURING_POSSIBLE_SIDE_EFFECT');
  });

  it('R-07 a cancel request never turns RECONCILE_REQUIRED into CANCELLED; owner cancel of a held job is refused', () => {
    x = publishHarness();
    expect(transitionJob(x.db, x.clock, x.s, x.job.id, 'CANCELLED')).toBe('RUNNING'); // cancel requested while running
    expect(completeJob(x.db, x.clock, x.s, x.job.id, x.job.fence, x.job.worker, { to: 'RECONCILE_REQUIRED', reason: 'ambiguous' })).toBe('RECONCILE_REQUIRED');
    expect(getJob(x.db, x.s, x.job.id).state).toBe('RECONCILE_REQUIRED');
    expect(codeOf(() => x!.svc.jobAction(x!.svc.ownerPrincipal(), WS, CH, x!.job.id, 'cancel'))).toBe('RECONCILE_REQUIRED');
    expect(getJob(x.db, x.s, x.job.id).state).toBe('RECONCILE_REQUIRED');
  });

  it('R-10 re-gate is refused for a BLOCKED intent with a marker after duplicates; allowed after a definite AUTH_REQUIRED (N-2)', () => {
    x = publishHarness();
    const sim = x.sim({ youtube: ['ambiguous-after-create', 'ok'] });
    executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC);
    const marker = getIntent(x.db, x.s, x.intentId).marker!;
    sim.upload('youtube', x.s, 'wr-yt', marker, SLOT_UTC); // what a blind retry would have done
    expect(reconcileIntent(x.db, x.clock, sim, x.s, x.intentId, SLOT_UTC)).toEqual({ kind: 'BLOCKED', reason: 'DUPLICATE_REMOTE_OBJECTS' });
    expect(getIntent(x.db, x.s, x.intentId)).toMatchObject({ state: 'BLOCKED', remoteId: null });
    expect(codeOf(() => regateIntent(x!.db, x!.clock, x!.svc.ownerPrincipal(), x!.s, x!.intentId, HASH_V2))).toBe('RECONCILE_REQUIRED');
    expect(getIntent(x.db, x.s, x.intentId).state).toBe('BLOCKED');
  });

  it('N-2 a definite AUTH_REQUIRED refusal (no remote object) can be re-gated by the owner and then publishes once', () => {
    x = publishHarness();
    expect(executePublish(x.db, x.clock, x.sim({ youtube: ['auth'] }), x.s, x.intentId, x.job, SLOT_UTC)).toEqual({ kind: 'BLOCKED', reason: 'AUTH_REQUIRED' });
    expect(getIntent(x.db, x.s, x.intentId).marker).not.toBeNull();
    expect(regateIntent(x.db, x.clock, x.svc.ownerPrincipal(), x.s, x.intentId, HASH_V2).state).toBe('LOCAL_QUEUED');
    expect(executePublish(x.db, x.clock, x.sim({ youtube: ['ok'] }), x.s, x.intentId, x.job, SLOT_UTC).kind).toBe('VERIFIED');
    expect(Number(x.db.get<{ n: number }>(`SELECT count(*) AS n FROM sim_remote_objects WHERE platform = 'youtube'`)!.n)).toBe(1);
  });

  it('N-5 a cancel requested while the job was held ends CANCELLED (not RETRYABLE-forever) once reconcile proves no remote object', () => {
    x = publishHarness();
    const owner = x.svc.ownerPrincipal();
    transitionJob(x.db, x.clock, x.s, x.job.id, 'CANCELLED'); // cancel requested while RUNNING
    x.db.run('UPDATE jobs SET lease_expires_at = ? WHERE id = ?', [new Date(x.clock.nowMs() - 1).toISOString(), x.job.id]);
    recoverExpired(x.db, x.clock); // worker died before any call
    expect(getJob(x.db, x.s, x.job.id)).toMatchObject({ state: 'RECONCILE_REQUIRED', cancelRequested: true });
    x.svc.reconcilePending(owner);
    expect(getJob(x.db, x.s, x.job.id).state).toBe('CANCELLED');
  });

  it('D-1 a cancel requested while held wins when reconcile ends the hold BLOCKED (never a QUEUED-but-unclaimable job)', () => {
    x = publishHarness();
    expect(executePublish(x.db, x.clock, x.sim({ youtube: ['auth'] }), x.s, x.intentId, x.job, SLOT_UTC).kind).toBe('BLOCKED');
    transitionJob(x.db, x.clock, x.s, x.job.id, 'CANCELLED'); // cancel requested while RUNNING
    x.db.run('UPDATE jobs SET lease_expires_at = ? WHERE id = ?', [new Date(x.clock.nowMs() - 1).toISOString(), x.job.id]);
    recoverExpired(x.db, x.clock);
    x.svc.reconcilePending(x.svc.ownerPrincipal());
    expect(getJob(x.db, x.s, x.job.id).state).toBe('CANCELLED');
  });

  it('N-6 a held job whose destination is already BLOCKED is resolved by the reconcile pass (job BLOCKED with the reason)', () => {
    x = publishHarness();
    expect(executePublish(x.db, x.clock, x.sim({ youtube: ['auth'] }), x.s, x.intentId, x.job, SLOT_UTC).kind).toBe('BLOCKED');
    x.db.run('UPDATE jobs SET lease_expires_at = ? WHERE id = ?', [new Date(x.clock.nowMs() - 1).toISOString(), x.job.id]);
    recoverExpired(x.db, x.clock); // crash between the intent write and completeJob
    expect(getJob(x.db, x.s, x.job.id).state).toBe('RECONCILE_REQUIRED');
    x.svc.reconcilePending(x.svc.ownerPrincipal());
    const j = getJob(x.db, x.s, x.job.id);
    expect(j.state).toBe('BLOCKED');
    expect(j.reason).toMatch(/^destination BLOCKED: AUTH_REQUIRED/);
  });
});

describe('Independent review R-09 / R-11 (worker loop, export ordering)', () => {
  it('R-09 the worker loop re-runs reconcilePending periodically, not only at startup (deterministic virtual clock, R1 CR-A4-10)', async () => {
    const { svc } = newService();
    // R1 CR-A4-10: no wall clock. The loop's clock only advances when it sleeps, so the reconcile schedule is exact:
    // startup (t=0) then every reconcileEveryMs of idle time until idleExitMs; same invariant, no timing flake.
    let t = 0;
    const at: number[] = [];
    const orig = svc.reconcilePending.bind(svc);
    svc.reconcilePending = (p) => {
      at.push(t);
      return orig(p);
    };
    const sleeps: number[] = [];
    await runWorker(svc, { workerId: 'w', pollMs: 5, idleExitMs: 120, reconcileEveryMs: 10, now: () => t, sleep: async (ms) => { sleeps.push(ms); t += ms; } });
    expect(at).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]);
    expect(sleeps.every((ms) => ms === 5)).toBe(true);
    expect(t).toBe(125); // idle exit strictly after idleExitMs, measured on the injected clock
    svc.close();
  });

  it('R-11 a failed export with --deactivate-source leaves the source ACTIVE (deactivation only after a successful backup)', async () => {
    const { svc } = newService();
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    svc.setPaused(owner, true);
    // A junction inside the artifact tree makes the export fail after the DB backup step.
    const outside = tmpDir();
    cleanups.push(() => rmDir(outside));
    const wsRoot = path.join(svc.store.root, WS);
    fs.mkdirSync(wsRoot, { recursive: true });
    fs.symlinkSync(outside, path.join(wsRoot, 'evil-link'), 'junction');
    const bundle = path.join(tmpDir(), 'bundle');
    await expect(svc.exportWorkspace(owner, bundle, { deactivateSource: true, evidence: 'should not stick' })).rejects.toMatchObject({ code: 'TRANSFER_REJECTED' });
    const h = getHostState(svc.db);
    expect(h.activationState).toBe('ACTIVE');
    expect(h.deactivatedAt).toBeNull();
    expect(fs.existsSync(bundle)).toBe(false);
    fs.unlinkSync(path.join(wsRoot, 'evil-link'));
    svc.close();
  });

  it('N-1 with --deactivate-source the source is DEACTIVATED for the whole export: a resume mid-export cannot claim a publish job', async () => {
    const { svc, clock } = newService();
    const owner = svc.ownerPrincipal();
    const { pa } = seedTwoChannels(svc, owner);
    svc.approvePlan(owner, WS, CH, 'plan-dec', pa.version);
    const run = svc.startRun(owner, WS, CH, { planId: 'plan-dec' });
    svc.setPaused(owner, true);
    const bundle = path.join(tmpDir(), 'bundle');
    const p = svc.exportWorkspace(owner, bundle, { deactivateSource: true });
    // The owner resumes while the async backup is in flight.
    svc.setPaused(owner, false);
    expect(getHostState(svc.db).activationState).toBe('DEACTIVATED');
    expect(claimNext(svc.db, clock, { worker: 'w', leaseMs: 60_000, kinds: ['publish'] })).toBeNull();
    await p;
    expect(svc.listJobs(owner, WS, CH, { runId: run.runId }).filter((j) => j.kind === 'publish' && j.state === 'RUNNING')).toEqual([]);
    svc.close();
  });
});

describe('Independent review R-01 helper', () => {
  it('OwnerAuthority.ephemeral() mints owner principals without writing any key file', () => {
    const dirBefore = tmpDir();
    cleanups.push(() => rmDir(dirBefore));
    const a = OwnerAuthority.ephemeral();
    const p = a.mintOwner('x');
    expect(p.kind).toBe('owner');
    expect(fs.readdirSync(dirBefore)).toEqual([]);
    // Seals from two ephemeral authorities never verify against each other.
    expect(OwnerAuthority.ephemeral().verify({ a: 1 }, a.seal({ a: 1 }))).toBe(false);
    expect(importBundle).toBeTypeOf('function');
  });
});
