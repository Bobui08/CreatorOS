import { describe, it, expect } from 'vitest';
import { scope } from '@wr/storage';
import { listIntents, SimPlatform } from '@wr/publishing';
import { AppService } from '@wr/service';
import { newService, seedTwoChannels, drain, WS } from './helpers.ts';

describe('A1-T18 full simulated vertical slice (two channels)', () => {
  it('A1-T18-01 fallback, partial platform failure, manual TikTok, reconcile, analytics; restart resumes without regenerating', async () => {
    const { svc, clock, dataDir } = newService();
    const owner = svc.ownerPrincipal();
    const { pa, pb } = seedTwoChannels(svc, owner);
    svc.approvePlan(owner, WS, 'work-rewired', 'plan-dec', pa.version);
    svc.approvePlan(owner, WS, 'bep-nha-fixture', 'plan-dec', pb.version);
    const runA = svc.startRun(owner, WS, 'work-rewired', { planId: 'plan-dec' });
    const runB = svc.startRun(owner, WS, 'bep-nha-fixture', { planId: 'plan-dec', scenario: { providers: { claude: ['success'] }, faults: {} } });

    // Run part of the workflow, then "restart" the service (new process state, same DB).
    await drain(svc, clock, { maxSteps: 4 });
    const sA = scope(WS, 'work-rewired');
    const adoptedBefore = svc.db.all('SELECT id FROM artifacts WHERE workspace_id = ?', [WS]).length;
    svc.close();
    const svc2 = new AppService({ dataDir, clock, withOwnerAuthority: true });
    await drain(svc2, clock);
    // Completed steps were not regenerated: earlier artifacts are still there, and no second research artifact exists.
    const research = svc2.db.all(`SELECT id FROM artifacts WHERE workspace_id = ? AND channel_id = ? AND kind = 'research'`, [WS, 'work-rewired']);
    expect(research.length).toBe(1);
    expect(adoptedBefore).toBeGreaterThan(0);

    const jobsA = svc2.listJobs(owner, WS, 'work-rewired', { runId: runA.runId });
    const st = Object.fromEntries(jobsA.map((j) => [j.id.replace(`${runA.runId}-`, ''), j.state]));
    // Claude quota -> Antigravity fallback for research/script.
    const agentRows = svc2.db.all<{ provider: string; error_class: string | null }>('SELECT provider, error_class FROM agent_attempts WHERE workspace_id = ? AND channel_id = ? ORDER BY task_id, seq', [WS, 'work-rewired']);
    expect(agentRows[0]).toMatchObject({ provider: 'claude', error_class: 'QUOTA_EXHAUSTED' });
    expect(agentRows.some((r) => r.provider === 'antigravity' && r.error_class === null)).toBe(true);
    expect(st.research).toBe('SUCCEEDED');
    expect(st.script).toBe('SUCCEEDED');
    // Facebook transient -> retried (only FB); TikTok manual; YouTube ambiguous -> held for reconcile.
    expect(st['publish-facebook']).toBe('SUCCEEDED');
    expect(st['publish-tiktok']).toBe('SUCCEEDED');
    expect(st['publish-youtube']).toBe('RECONCILE_REQUIRED');
    const fbAttempts = svc2.db.all(`SELECT fence FROM attempts WHERE workspace_id = ? AND channel_id = ? AND job_id = ?`, [WS, 'work-rewired', `${runA.runId}-publish-facebook`]);
    expect(fbAttempts.length).toBe(2);
    const ttAttempts = svc2.db.all(`SELECT fence FROM attempts WHERE workspace_id = ? AND channel_id = ? AND job_id = ?`, [WS, 'work-rewired', `${runA.runId}-publish-tiktok`]);
    expect(ttAttempts.length).toBe(1);

    // Reconcile the ambiguous YouTube upload (the object exists remotely): adopt, never re-upload.
    const yt = listIntents(svc2.db, sA).find((i) => i.destination === 'youtube')!;
    const r = svc2.reconcile(owner, WS, 'work-rewired', yt.id);
    expect(r.outcome.kind).toBe('VERIFIED');
    await drain(svc2, clock);
    const finalA = Object.fromEntries(svc2.listJobs(owner, WS, 'work-rewired', { runId: runA.runId }).map((j) => [j.id.replace(`${runA.runId}-`, ''), j.state]));
    expect(finalA['publish-youtube']).toBe('SUCCEEDED');
    expect(finalA.analytics).toBe('SUCCEEDED');
    const intents = Object.fromEntries(listIntents(svc2.db, sA).map((i) => [i.destination, i.state]));
    expect(intents).toEqual({ youtube: 'REMOTE_SCHEDULED', facebook: 'REMOTE_SCHEDULED', tiktok: 'MANUAL_REQUIRED' });
    // Exactly one simulated remote object per logical destination (the fake would duplicate on a blind retry).
    const sim = new SimPlatform(svc2.db, clock);
    for (const i of listIntents(svc2.db, sA).filter((x) => x.marker)) expect(sim.countObjects(i.destination, i.marker!)).toBe(1);
    // Analytics: revenue is null + reason; TikTok manual metrics never fabricated.
    const an = svc2.analytics(owner, WS, 'work-rewired');
    expect(an.find((m) => m.metric === 'estimated_revenue_usd')!.value).toBeNull();
    expect(an.filter((m) => m.platform === 'tiktok').every((m) => m.value === null)).toBe(true);

    // Channel B ran independently with no cross-talk.
    const jobsB = svc2.listJobs(owner, WS, 'bep-nha-fixture', { runId: runB.runId });
    expect(jobsB.every((j) => j.state === 'SUCCEEDED')).toBe(true);
    const bArtifacts = svc2.db.all<{ channel_id: string }>(`SELECT DISTINCT channel_id FROM artifacts WHERE rel_path LIKE 'c-%' AND channel_id = 'bep-nha-fixture'`);
    expect(bArtifacts.length).toBe(1);
    const cross = svc2.db.get<{ n: number }>(`SELECT count(*) AS n FROM jobs WHERE channel_id = 'bep-nha-fixture' AND run_id = ?`, [runA.runId]);
    expect(cross!.n).toBe(0);
    // Receipts: unique local receipts only.
    const dup = svc2.db.get<{ n: number }>('SELECT count(*) - count(DISTINCT effect_key) AS n FROM receipts');
    expect(dup!.n).toBe(0);
    svc2.close();
  }, 120_000);
});
