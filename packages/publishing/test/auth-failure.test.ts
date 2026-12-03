// A1-T12 / A0 D3-D port: a platform authentication failure is a definite pre-effect refusal. The intent is BLOCKED
// with AUTH_REQUIRED, nothing is created remotely, the job is not retried, and other destinations are unaffected.
import { afterEach, describe, expect, it } from 'vitest';
import { scope } from '@wr/storage';
import { executePublish, getIntent, listIntents } from '../src/index.ts';
import { drain, newService, seedTwoChannels, WS } from '../../../tests/integration/helpers.ts';
import { publishHarness, remoteObjectCount, simCallCount, SLOT_UTC, type Harness } from './harness.ts';

let x: Harness | undefined;
afterEach(() => {
  x?.cleanup();
  x = undefined;
});

describe('A1-T12 publish auth failure (A0 D3-D)', () => {
  it('A1-T12-17 auth failure -> intent BLOCKED AUTH_REQUIRED, no remote object, a second execute makes no call', () => {
    x = publishHarness();
    const sim = x.sim({ youtube: ['auth', 'ok'] });
    expect(executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC)).toEqual({ kind: 'BLOCKED', reason: 'AUTH_REQUIRED' });
    const i = getIntent(x.db, x.s, x.intentId);
    expect(i.state).toBe('BLOCKED');
    expect(remoteObjectCount(x.db)).toBe(0);
    const calls = simCallCount(x.db);
    expect(executePublish(x.db, x.clock, sim, x.s, x.intentId, x.job, SLOT_UTC).kind).toBe('BLOCKED');
    expect(simCallCount(x.db)).toBe(calls);
    expect(remoteObjectCount(x.db)).toBe(0);
  });

  it('A1-T12-18 service: YouTube auth failure blocks only YouTube; Facebook still publishes; nothing is retried', async () => {
    const { svc, clock } = newService();
    const owner = svc.ownerPrincipal();
    const { pa } = seedTwoChannels(svc, owner);
    svc.approvePlan(owner, WS, 'work-rewired', 'plan-dec', pa.version);
    const run = svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec', scenario: { providers: { claude: ['success'] }, faults: { youtube: ['auth', 'ok'], facebook: ['ok'] } } });
    await drain(svc, clock, { maxSteps: 300 });
    const st = Object.fromEntries(svc.listJobs(owner, WS, 'work-rewired', { runId: run.runId }).map((j) => [j.id.replace(`${run.runId}-`, ''), j]));
    expect(st['publish-youtube']!.state).toBe('BLOCKED');
    expect(st['publish-youtube']!.reason).toMatch(/AUTH_REQUIRED/);
    expect(st['publish-facebook']!.state).toBe('SUCCEEDED');
    const intents = listIntents(svc.db, scope(WS, 'work-rewired'));
    expect(intents.find((i) => i.destination === 'youtube')!.state).toBe('BLOCKED');
    expect(intents.find((i) => i.destination === 'facebook')!.state).toBe('REMOTE_SCHEDULED');
    expect(Number(svc.db.get<{ n: number }>(`SELECT coalesce(sum(calls),0) AS n FROM sim_calls WHERE platform = 'youtube'`)!.n)).toBe(1);
    expect(Number(svc.db.get<{ n: number }>(`SELECT count(*) AS n FROM sim_remote_objects WHERE platform = 'youtube'`)!.n)).toBe(0);
    svc.close();
  });
});
