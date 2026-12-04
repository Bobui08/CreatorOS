// WR-01.A5.R1 CR-A5-14: reach the A1 publishJob A5_INTENT guard directly (M202 was masked by VERSION_MISMATCH before).
// The intent is created by the A1 workflow itself (same version hash), so upsertIntent succeeds on the retry and the
// ONLY thing that keeps the A1 simulator away from an A5-owned intent is the isA5Intent guard.
import { describe, expect, it } from 'vitest';
import { listIntents, SimPlatform } from '@wr/publishing';
import { scope } from '@wr/storage';
import { newService, seedTwoChannels, WS } from './helpers.ts';

describe('A5.R1 CR-A5-14 (M202): A1 publish job never dispatches an A5-owned intent', () => {
  it('a retried A1 publish job hits the A5_INTENT guard and leaves the intent untouched', async () => {
    const { svc, clock } = newService();
    const owner = svc.ownerPrincipal();
    const { pa } = seedTwoChannels(svc, owner);
    svc.approvePlan(owner, WS, 'work-rewired', 'plan-dec', pa.version);
    const run = svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec' });
    const s = scope(WS, 'work-rewired');
    const fbPending = () => listIntents(svc.db, s).find((i) => i.destination === 'facebook' && i.state === 'LOCAL_QUEUED' && (i.reason ?? '').startsWith('definite pre-send failure'));
    // Step until the default scenario's transient Facebook failure has created the intent and re-queued the job.
    for (let i = 0; i < 200 && !fbPending(); i++) {
      const c = svc.claim('w-m202', 60_000);
      if (!c) {
        clock.advance(5_000);
        continue;
      }
      await svc.execute(c, 'w-m202');
    }
    const fb = fbPending();
    expect(fb).toBeDefined();
    // The owner's A5 release approval was consumed by this exact intent (receipt shape as written by consumeReleaseApproval).
    svc.db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,?,?,?)', [
      WS, 'work-rewired', 'rc-m202', 'relconsume:ra-m202', 'RELEASE_APPROVAL_USED', fb!.id, JSON.stringify({ id: 'ra-m202', intentId: fb!.id }), clock.nowIso(),
    ]);
    const before = new SimPlatform(svc.db, clock).countObjects('facebook', `wr-${fb!.id}-r${fb!.versionRev}`);
    for (let i = 0; i < 200; i++) {
      const c = svc.claim('w-m202', 60_000);
      if (!c) {
        clock.advance(5_000);
        if (i > 60) break;
        continue;
      }
      await svc.execute(c, 'w-m202');
    }
    const job = svc.db.get<{ state: string; reason: string | null }>('SELECT state, reason FROM jobs WHERE workspace_id = ? AND channel_id = ? AND id = ?', [WS, 'work-rewired', `${run.runId}-publish-facebook`]);
    expect(job).toMatchObject({ state: 'BLOCKED', reason: expect.stringMatching(/^A5_INTENT/) });
    const after = listIntents(svc.db, s).find((i) => i.id === fb!.id)!;
    expect(after.state).toBe('LOCAL_QUEUED');
    expect(after.remoteId).toBeNull();
    expect(new SimPlatform(svc.db, clock).countObjects('facebook', `wr-${fb!.id}-r${fb!.versionRev}`)).toBe(before);
    svc.close();
  }, 120_000);
});
