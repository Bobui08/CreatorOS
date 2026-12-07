// A6 S2-S3: the agent side imports the publisher's outbox (revocations first, then syncs) and serves read-only status.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli } from '@wr/cli';
import { tmpDir } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const CH = 'UCabcdefghijklmnopqrstuv';
const sync = (syncedAt: string, views: number) => ({
  schemaVersion: 'wr.yt-analytics-sync/1', channelId: CH, syncedAt, startDate: '2026-11-07', endDate: '2026-12-04', authorizationCheckedAt: syncedAt, requests: 1, stoppedEarly: null,
  reports: [{ id: 'video', videoId: null, status: 'OK', columns: ['video', 'views', 'engagedViews'], rows: [['lX3_A7Sisuw', views, 1]], reason: null }],
});

describe('A6 analytics through AppService', () => {
  it('imports outbox files for one scope only, is idempotent, and the second channel stays NOT_CONNECTED', () => {
    const { svc } = newService();
    try {
      const owner = svc.ownerPrincipal();
      seedTwoChannels(svc, owner);
      const ob = tmpDir('wr-outbox-');
      fs.writeFileSync(path.join(ob, `youtube-analytics-${WS}-work-rewired-20261207100000.json`), JSON.stringify(sync('2026-12-07T10:00:00.000Z', 3)));
      fs.writeFileSync(path.join(ob, `youtube-analytics-${WS}-bep-nha-fixture-20261207100000.json`), JSON.stringify(sync('2026-12-07T10:00:00.000Z', 99)));
      fs.writeFileSync(path.join(ob, `youtube-analytics-connection-${WS}-work-rewired.json`), '{}');
      const r = svc.importYoutubeOutbox(owner, WS, 'work-rewired', ob);
      expect(r.syncs).toHaveLength(1);
      expect(r.syncs[0]).toMatchObject({ inserted: 2 });
      expect(svc.importYoutubeOutbox(owner, WS, 'work-rewired', ob).syncs[0]).toMatchObject({ duplicateRun: true });
      const st = svc.youtubeAnalytics(owner, WS, 'work-rewired');
      expect(st).toMatchObject({ state: 'OK', youtubeChannelId: CH, videos: { byVideo: { lX3_A7Sisuw: { views: 3, engagedViews: 1 } } } });
      expect(svc.youtubeAnalytics(owner, WS, 'bep-nha-fixture').state).toBe('NOT_CONNECTED');
      // revocation file: API data deleted, status REVOKED
      fs.writeFileSync(path.join(ob, `youtube-analytics-revocation-${WS}-work-rewired-1.json`), JSON.stringify({ schemaVersion: 'wr.yt-analytics-revocation/1', channelId: CH, revokedAt: '2026-12-07T11:00:00.000Z', revoke: 'OWNER_DISCONNECT' }));
      const r2 = svc.importYoutubeOutbox(owner, WS, 'work-rewired', ob);
      expect(r2.revocations[0]).toMatchObject({ rowsDeleted: 2 });
      expect(r2.syncs[0]!['refused']).toMatch(/predates the revocation/);
      expect(svc.youtubeAnalytics(owner, WS, 'work-rewired').state).toBe('REVOKED');
    } finally {
      svc.close();
    }
  });

  it('CLI: `wr analytics youtube import-outbox <ch>` and `wr analytics youtube <ch>` follow the documented usage; FORBIDDEN stays a status, never 0', async () => {
    const { svc, dataDir } = newService();
    seedTwoChannels(svc, svc.ownerPrincipal());
    svc.close();
    const ob = tmpDir('wr-outbox-');
    const forbidden = { ...sync('2026-12-07T10:00:00.000Z', 0), reports: [{ id: 'day', videoId: null, status: 'FORBIDDEN', columns: [], rows: [], reason: 'HTTP_403:accessNotConfigured' }] };
    fs.writeFileSync(path.join(ob, `youtube-analytics-${WS}-work-rewired-20261207100000.json`), JSON.stringify(forbidden));
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(`ERR ${s}`) };
    const cli = (...args: string[]) => runCli(['--data', dataDir, '--ws', WS, ...args, '--json'], io);
    expect(await cli('analytics', 'youtube', 'import-outbox', 'work-rewired', '--dir', ob)).toBe(0);
    expect(JSON.parse(out[out.length - 1]!).syncs).toHaveLength(1);
    expect(await cli('analytics', 'youtube', 'work-rewired')).toBe(0);
    const st = JSON.parse(out[out.length - 1]!);
    expect(st.state).not.toBe('OK');
    expect(JSON.stringify(st)).not.toMatch(/"views":0/);
    await expect(cli('analytics', 'youtube', 'import-outbox', 'no-such-channel', '--dir', ob)).rejects.toThrow(/channel not found/);
  });
});

describe('A6 analytics policy maintenance without a manual import', () => {
  it('with publisherOutboxDir, a status read applies the revocation file (audit-logged) and reports it; without it, nothing is read', () => {
    const ob = tmpDir('wr-outbox-');
    const { svc, dataDir } = newService();
    try {
      const owner = svc.ownerPrincipal();
      seedTwoChannels(svc, owner);
      fs.writeFileSync(path.join(ob, `youtube-analytics-${WS}-work-rewired-20261207100000.json`), JSON.stringify(sync('2026-12-07T10:00:00.000Z', 3)));
      svc.importYoutubeOutbox(owner, WS, 'work-rewired', ob);
      expect(svc.youtubeAnalytics(owner, WS, 'work-rewired').maintenance.outbox).toBe('NOT_CONFIGURED');
      svc.close();
      fs.writeFileSync(path.join(ob, `youtube-analytics-revocation-${WS}-work-rewired-1.json`), JSON.stringify({ schemaVersion: 'wr.yt-analytics-revocation/1', channelId: CH, revokedAt: '2026-12-07T11:00:00.000Z', revoke: 'OWNER_DISCONNECT' }));
      fs.writeFileSync(path.join(ob, `youtube-analytics-revocation-${WS}-bep-nha-fixture-1.json`), JSON.stringify({ schemaVersion: 'wr.yt-analytics-revocation/1', channelId: CH, revokedAt: '2026-12-07T11:00:00.000Z', revoke: 'OWNER_DISCONNECT' }));
      const svc2 = newService({ dataDir, publisherOutboxDir: ob }).svc;
      try {
        const o2 = svc2.ownerPrincipal();
        const st = svc2.youtubeAnalytics(o2, WS, 'work-rewired');
        expect(st.maintenance.outbox).toBe('READ');
        expect(st.maintenance.revocationsApplied).toHaveLength(1);
        expect(st.state).toBe('REVOKED');
        expect(svc2.youtubeAnalytics(o2, WS, 'work-rewired').maintenance.revocationsApplied).toHaveLength(0); // idempotent
        expect(JSON.stringify(svc2.auditLog(o2, WS, 50))).toMatch(/analytics\.youtube\.policy_purge/);
      } finally { svc2.close(); }
      const missing = newService({ dataDir, publisherOutboxDir: path.join(ob, 'nope') }).svc;
      try { expect(missing.youtubeAnalytics(missing.ownerPrincipal(), WS, 'work-rewired').maintenance.outbox).toMatch(/^UNREADABLE:ENOENT/); } finally { missing.close(); }
    } catch (e) { try { svc.close(); } catch { /* already closed */ } throw e; }
  });
});
