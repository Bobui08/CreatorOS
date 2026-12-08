/**
 * WR-01.A7 S6/S10 (CR-A7-06): Analytics retention is enforced by the worker at startup and on a bounded cadence, with no
 * Analytics status read. FIXTURE data only (a sync document shaped like the publisher's outbox file, no network).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FakeClock } from '@wr/core';
import { AppService, runWorker } from '@wr/service';
import { tmpDir } from '@wr/testing';
import { seedTwoChannels, WS } from './helpers.ts';

const YT = 'UCabcdefghijklmnopqrstuv';
const CH = 'work-rewired';

function syncDoc(at: string) {
  return {
    schemaVersion: 'wr.yt-analytics-sync/1', channelId: YT, syncedAt: at, startDate: '2026-11-07', endDate: '2026-12-04', authorizationCheckedAt: at, requests: 1, stoppedEarly: null,
    reports: [{ id: 'day', videoId: null, status: 'OK', columns: ['day', 'views', 'engagedViews'], rows: [['2026-12-01', 3, 2]], reason: null }],
  };
}

describe('A7 S6 analytics retention without status reads', () => {
  it('the worker purges API values whose authorization re-check is 30+ days old: at startup, and again on its cadence', async () => {
    const clock = new FakeClock('2026-12-07T10:00:00.000Z');
    const dataDir = tmpDir('wr-a7ops-');
    const svc = new AppService({ dataDir, clock, withOwnerAuthority: true });
    const owner = svc.ownerPrincipal();
    seedTwoChannels(svc, owner);
    const out = tmpDir('wr-a7ops-out-');
    fs.writeFileSync(path.join(out, `youtube-analytics-${WS}-${CH}-20261207100000.json`), JSON.stringify(syncDoc('2026-12-07T10:00:00.000Z')));
    const imp = svc.importYoutubeOutbox(owner, WS, CH, out);
    expect(imp.syncs[0]).not.toHaveProperty('refused');
    const apiRows = () => (svc as unknown as { yt(): { get<T>(q: string, a: unknown[]): T } }).yt().get<{ n: number }>("SELECT COUNT(*) AS n FROM yt_values WHERE source = 'API'", []).n;
    expect(apiRows()).toBeGreaterThan(0);

    // 29 days later: nothing is due; the worker starts and leaves the data
    clock.advance(29 * 86_400_000);
    const logs: string[] = [];
    let t = 0;
    await runWorker(svc, { workerId: 'w', pollMs: 5, idleExitMs: 50, now: () => t, sleep: async (ms) => { t += ms; }, log: (m) => logs.push(m) });
    expect(apiRows()).toBeGreaterThan(0);

    // day 31: the worker's startup pass purges without anyone opening Analytics
    clock.advance(2 * 86_400_000);
    await runWorker(svc, { workerId: 'w', pollMs: 5, idleExitMs: 50, now: () => t, sleep: async (ms) => { t += ms; }, log: (m) => logs.push(m) });
    expect(apiRows()).toBe(0);
    expect(logs.join('\n')).toMatch(/analytics maintenance: purged [1-9]/);
    const purges = svc.db.all<{ action: string }>("SELECT action FROM audit_events WHERE action = 'analytics.youtube.policy_purge'");
    expect(purges.length).toBe(1);

    // a later re-import of FRESH data, then a long-running worker: the periodic pass (not startup) purges once due again
    fs.writeFileSync(path.join(out, `youtube-analytics-${WS}-${CH}-20270108100000.json`), JSON.stringify(syncDoc(clock.nowIso())));
    svc.importYoutubeOutbox(owner, WS, CH, out);
    expect(apiRows()).toBeGreaterThan(0);
    let ticks = 0;
    await runWorker(svc, {
      workerId: 'w', pollMs: 1000, idleExitMs: 40_000, analyticsMaintenanceEveryMs: 10_000, now: () => t,
      sleep: async (ms) => { t += ms; if (++ticks === 5) clock.advance(31 * 86_400_000); },
    });
    expect(apiRows()).toBe(0);
    svc.close();
  });
});
