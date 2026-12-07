import { FakeClock } from '@wr/core';
import { AppService } from '@wr/service';
import { fixturePlan } from '@wr/planner';
import { WORK_REWIRED, FIXTURE_CHANNEL_B, tmpDir } from '@wr/testing';
import type { Principal } from '@wr/core';

export const WS = 'ws-main';

export function newService(opts: { dataDir?: string; clock?: FakeClock; withOwnerAuthority?: boolean; allowSchemaUpgrade?: boolean; publisherOutboxDir?: string | null } = {}) {
  const dataDir = opts.dataDir ?? tmpDir();
  const clock = opts.clock ?? new FakeClock('2026-12-07T12:00:00.000Z');
  const svc = new AppService({ dataDir, clock, withOwnerAuthority: opts.withOwnerAuthority ?? true, allowSchemaUpgrade: opts.allowSchemaUpgrade, publisherOutboxDir: opts.publisherOutboxDir ?? null });
  return { svc, clock, dataDir };
}

/** Two channels with different niche/locale/brand/timezone, created through the service (no code change). */
export function seedTwoChannels(svc: AppService, owner: Principal) {
  svc.createChannel(owner, WS, WORK_REWIRED.channel, WORK_REWIRED.brand, [
    { id: 'wr-yt', platform: 'youtube', displayName: '@WorkRewiredMedia (UNVERIFIED)' },
    { id: 'wr-fb', platform: 'facebook', displayName: 'Work Rewired Page (UNVERIFIED)' },
    { id: 'wr-tt', platform: 'tiktok', displayName: 'Work Rewired TikTok (UNVERIFIED)' },
  ]);
  svc.createChannel(owner, WS, FIXTURE_CHANNEL_B.channel, FIXTURE_CHANNEL_B.brand, [
    { id: 'b-yt', platform: 'youtube', displayName: 'Bep Nha YT (FIXTURE)' },
    { id: 'b-fb', platform: 'facebook', displayName: 'Bep Nha FB (FIXTURE)' },
  ]);
  const planA = fixturePlan({ timezone: 'America/New_York', start: '2026-12-08', days: 3, platforms: ['youtube', 'facebook', 'tiktok'], pillar: 'free-local-ai', topicPrefix: 'Free local AI' });
  const planB = fixturePlan({ timezone: 'Asia/Ho_Chi_Minh', start: '2026-12-08', days: 2, platforms: ['youtube', 'facebook'], pillar: 'quick-meals', topicPrefix: 'Quick meals', time: '19:30' });
  const pa = svc.proposePlan(owner, WS, 'work-rewired', 'plan-dec', planA);
  const pb = svc.proposePlan(owner, WS, 'bep-nha-fixture', 'plan-dec', planB);
  return { pa, pb };
}

/** Drive the queue deterministically: claim/execute until idle, advancing the fake clock for backoffs. */
export async function drain(svc: AppService, clock: FakeClock, opts: { worker?: string; maxSteps?: number; advanceMs?: number } = {}) {
  const worker = opts.worker ?? 'w-test';
  const log: string[] = [];
  let idle = 0;
  for (let i = 0; i < (opts.maxSteps ?? 200); i++) {
    const c = svc.claim(worker, 60_000);
    if (!c) {
      if (++idle > 3) break;
      clock.advance(opts.advanceMs ?? 5_000);
      continue;
    }
    idle = 0;
    const r = await svc.execute(c, worker);
    log.push(`${c.s.ch}/${c.id.replace(/^run-[a-z0-9x]+-/, '')}#${c.fence}:${r}`);
  }
  return log;
}
