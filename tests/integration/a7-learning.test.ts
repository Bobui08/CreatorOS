// A7-24: learning recommendations from REAL per-video values, mapped to plan slots by the publisher's outbox record.
// Association only; nothing counts without a slot record; missing data is never 0; read-only on every interface.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli } from '@wr/cli';
import { fixturePlan } from '@wr/planner';
import { tmpDir } from '@wr/testing';
import { newService, seedTwoChannels, WS } from './helpers.ts';

const YC = 'UCabcdefghijklmnopqrstuv';
const IDS = ['vidAAAAAAA1', 'vidAAAAAAA2', 'vidAAAAAAA3', 'vidBBBBBBB1', 'vidBBBBBBB2', 'vidBBBBBBB3'];
const AVP = [62, 58, 60, 30, 28, 33];
const sync = {
  schemaVersion: 'wr.yt-analytics-sync/1', channelId: YC, syncedAt: '2026-12-07T10:00:00.000Z', startDate: '2026-11-07', endDate: '2026-12-04', authorizationCheckedAt: '2026-12-07T10:00:00.000Z', requests: 1, stoppedEarly: null,
  reports: [{ id: 'video', videoId: null, status: 'OK', columns: ['video', 'views', 'averageViewPercentage'], rows: [...IDS.map((v, i) => [v, 500 + i, AVP[i]]), ['vidUNMAPPED', 900, 70]], reason: null }],
};

type Plan = { planId: string; version: number; digest: string };
const rec = (plan: Plan, slot: { slotId: string; pillar: string; format: string }, videoId: string, publicAt: string | null = '2026-11-20T00:00:00.000Z', extra: Record<string, unknown> = {}) => ({
  schemaVersion: 'wr.yt-video-slot/2', workspaceId: WS, channelId: 'work-rewired', planId: plan.planId, planVersion: plan.version, planDigest: plan.digest, slotId: slot.slotId,
  pillar: slot.pillar, format: slot.format, videoId, intentState: 'PUBLISHED', uploadedAt: '2026-11-19T00:00:00.000Z', publicAt, publicAtBasis: publicAt ? 'FIRST_OBSERVED_PUBLIC_READBACK' : null, ...extra,
});
const recName = (planId: string, slotId: string, ch = 'work-rewired') => `youtube-video-slot.${WS}.${ch}.${planId}.${slotId}.json`;

function world() {
  const ob = tmpDir('wr-outbox-');
  const { svc, dataDir, clock } = newService({ publisherOutboxDir: ob });
  const owner = svc.ownerPrincipal();
  seedTwoChannels(svc, owner);
  // one plan, six slots in two pillars (the slot's pillar is the learning arm, its format the cohort)
  const body = fixturePlan({ timezone: 'America/New_York', start: '2026-11-10', days: 6, platforms: ['youtube'], pillar: 'tools', topicPrefix: 'Learning' });
  body.slots.forEach((sl, i) => { sl.pillar = i < 3 ? 'real-experiments' : 'news-recaps'; });
  const plan = svc.proposePlan(owner, WS, 'work-rewired', 'plan-learn', body);
  fs.writeFileSync(path.join(ob, `youtube-analytics-${WS}-work-rewired-20261207100000.json`), JSON.stringify(sync));
  body.slots.forEach((sl, i) => fs.writeFileSync(path.join(ob, recName('plan-learn', sl.slotId)), JSON.stringify(rec(plan, sl, IDS[i]!))));
  return { svc, owner, ob, body, plan, dataDir, clock };
}

describe('A7-24 learning from real slot-mapped videos', () => {
  it('pillar decisions from REAL values: KEEP_MORE / DEPRIORITIZE vs the cohort, unmapped videos are listed and never counted', () => {
    const { svc, owner, ob } = world();
    try {
      svc.importYoutubeOutbox(owner, WS, 'work-rewired', ob);
      const l = svc.youtubeLearning(owner, WS, 'work-rewired');
      expect(l).toMatchObject({ evidence: 'REAL', interpretation: 'ASSOCIATION_ONLY', mapping: { slotRecords: 'READ', mapped: 6, unmappedVideos: ['vidUNMAPPED'], unmappedSlots: [], publicDateUnknown: [], refused: [] }, revenue: { state: 'NOT_AVAILABLE' } });
      const d = Object.fromEntries(l.arms.map((a) => [a.arm, a.decision]));
      expect(d).toEqual({ 'real-experiments': 'KEEP_MORE', 'news-recaps': 'DEPRIORITIZE' });
      expect(l.arms.every((a) => a.cohort === 'short|*|*')).toBe(true);
      expect(l.nextSlots.exploit).toContain('real-experiments');
      expect(l.nextSlots.exploit).not.toContain('news-recaps');
      expect(l.caveat).toMatch(/not causation/);
    } finally {
      svc.close();
    }
  });

  it('a later plan proposal (e.g. via MCP) cannot re-label videos: labels and version come from the sealed binding record', () => {
    const { svc, owner, ob, body, plan } = world();
    try {
      svc.importYoutubeOutbox(owner, WS, 'work-rewired', ob);
      // v2 with the same slot ids and swapped pillars: the records still name v1, so nothing moves
      const swapped = structuredClone(body);
      swapped.slots.forEach((sl, i) => { sl.pillar = i < 3 ? 'news-recaps' : 'real-experiments'; });
      svc.proposePlan(owner, WS, 'work-rewired', 'plan-learn', swapped);
      const l = svc.youtubeLearning(owner, WS, 'work-rewired');
      expect(Object.fromEntries(l.arms.map((a) => [a.arm, a.decision]))).toEqual({ 'real-experiments': 'KEEP_MORE', 'news-recaps': 'DEPRIORITIZE' });
      // a record that claims v1 with a different digest, or labels that differ from the v1 slot, is not mapped
      fs.writeFileSync(path.join(ob, recName('plan-learn', body.slots[0]!.slotId)), JSON.stringify(rec({ ...plan, digest: 'f'.repeat(64) }, body.slots[0]!, IDS[0]!)));
      fs.writeFileSync(path.join(ob, recName('plan-learn', body.slots[1]!.slotId)), JSON.stringify(rec(plan, { ...body.slots[1]!, pillar: 'news-recaps' }, IDS[1]!)));
      const m = svc.youtubeLearning(owner, WS, 'work-rewired').mapping;
      expect(m.unmappedSlots.map((u) => u.reason).sort()).toEqual(['PLAN_DIGEST_MISMATCH', 'SLOT_MISMATCH']);
      expect(m.mapped).toBe(4);
      expect(m.unmappedVideos).toEqual([IDS[0]!, IDS[1]!, 'vidUNMAPPED'].sort());
    } finally {
      svc.close();
    }
  });

  it('forged, duplicate, other-scope, symlinked or oversized records; no analytics: never a guess, never file content in a reason', () => {
    const { svc, owner, ob, body, plan } = world();
    try {
      // a name that does not match its content is refused; a duplicate video is refused; an older v1 record is refused
      fs.writeFileSync(path.join(ob, recName('plan-learn', 'forged')), JSON.stringify(rec(plan, body.slots[0]!, 'vidQQQQQQQ1')));
      fs.writeFileSync(path.join(ob, recName('plan-learn', 'zdupe')), JSON.stringify(rec(plan, { ...body.slots[0]!, slotId: 'zdupe' }, IDS[0]!)));
      fs.writeFileSync(path.join(ob, recName('plan-learn', 'old')), JSON.stringify({ schemaVersion: 'wr.yt-video-slot/1', workspaceId: WS, channelId: 'work-rewired', planId: 'plan-learn', slotId: 'old', videoId: 'vidOOOOOOO1', intentState: 'PUBLISHED', recordedAt: '2026-11-20T00:00:00.000Z' }));
      // another scope whose file name shares this prefix: silently skipped, never refused or listed
      fs.writeFileSync(path.join(ob, `youtube-video-slot.${WS}.work-rewired.x.y.json`), JSON.stringify({ ...rec(plan, body.slots[0]!, 'vidZZZZZZZ1'), channelId: 'work-rewired-x', planId: 'y' }));
      // the old dash-separated name is never read
      fs.writeFileSync(path.join(ob, `youtube-video-slot-${WS}-work-rewired-plan-learn-${body.slots[2]!.slotId}.json`), JSON.stringify(rec(plan, body.slots[2]!, 'vidDASHNAME')));
      // not JSON (the reason is a code, never the parse message with the file's content), and an oversized file
      fs.writeFileSync(path.join(ob, recName('plan-learn', 'secret')), 'SECRET-VALUE-1234 not json');
      fs.writeFileSync(path.join(ob, recName('plan-learn', 'big')), JSON.stringify({ pad: 'x'.repeat(70 * 1024) }));
      let linked = false;
      try {
        fs.symlinkSync(path.join(ob, recName('plan-learn', 'secret')), path.join(ob, recName('plan-learn', 'link')));
        linked = true;
      } catch {
        // creating symlinks needs a privilege on Windows; the lstat branch is then covered by the review only
      }
      const none = svc.youtubeLearning(owner, WS, 'work-rewired');
      const reasons = Object.fromEntries(none.mapping.refused.map((r) => [r.file, r.reason]));
      expect(reasons).toEqual({
        [recName('plan-learn', 'big')]: 'TOO_LARGE',
        // every record of a video id seen twice is refused (file order never picks the label)
        [recName('plan-learn', 'zdupe')]: 'DUPLICATE_VIDEO',
        [recName('plan-learn', body.slots[0]!.slotId)]: 'DUPLICATE_VIDEO',
        [recName('plan-learn', 'forged')]: 'NOT_A_SLOT_RECORD_FOR_THIS_SCOPE',
        [recName('plan-learn', 'old')]: 'NOT_A_SLOT_RECORD_FOR_THIS_SCOPE',
        [recName('plan-learn', 'secret')]: 'UNREADABLE',
        ...(linked ? { [recName('plan-learn', 'link')]: 'NOT_A_REGULAR_FILE' } : {}),
      });
      expect(JSON.stringify(none)).not.toMatch(/SECRET-VALUE|vidZZZZZZZ1|vidDASHNAME/);
      // a broken revocation file is refused with a code; its content never reaches the status (MCP-readable)
      fs.writeFileSync(path.join(ob, `youtube-analytics-revocation-${WS}-work-rewired-9.json`), 'SECRET-REVOCATION not json');
      const st = JSON.stringify(svc.youtubeAnalytics(owner, WS, 'work-rewired'));
      expect(st).not.toMatch(/SECRET-REVOCATION/);
      expect(st).toMatch(/UNREADABLE/);
      // before any analytics import: the videos map, but no store is eligible -> every value withheld, evidence NONE (never REAL)
      expect(none.mapping.mapped).toBe(5);
      expect(none.evidence).toBe('NONE');
      expect(none.arms.every((a) => a.decision === 'INSUFFICIENT_DATA')).toBe(true);
      expect(none.excluded.map((e) => e.reason)).toEqual(Array(5).fill('DATA_INELIGIBLE'));
      expect(none.eligibility).toEqual({ state: 'INELIGIBLE', reasons: ['ANALYTICS_NOT_CONNECTED', 'NO_SYNC'] });
      expect(none.nextSlots.note).toMatch(/all \d+ slots are exploration/);
      // the other channel has no records and no analytics
      const b = svc.youtubeLearning(owner, WS, 'bep-nha-fixture');
      expect(b).toMatchObject({ evidence: 'NONE', arms: [], analytics: { state: 'NOT_CONNECTED' }, mapping: { mapped: 0, refused: [] } });
    } finally {
      svc.close();
    }
    // without a configured outbox nothing is read
    const { svc: s2 } = newService({ publisherOutboxDir: null });
    try {
      seedTwoChannels(s2, s2.ownerPrincipal());
      expect(s2.youtubeLearning(s2.ownerPrincipal(), WS, 'work-rewired')).toMatchObject({ evidence: 'NONE', mapping: { slotRecords: 'NOT_CONFIGURED' } });
    } finally {
      s2.close();
    }
  });

  it('F01 fail closed: stale, policy-problem, authorization-expired or access-blocked analytics never drive KEEP_MORE / DEPRIORITIZE', () => {
    type L = ReturnType<import('@wr/service').AppService['youtubeLearning']>;
    const withheld = (l: L, reason: string) => {
      expect(l.eligibility.state).toBe('INELIGIBLE');
      expect(l.eligibility.reasons).toContain(reason);
      expect(l.evidence).toBe('NONE');
      expect(l.interpretation).toBe('ASSOCIATION_ONLY');
      expect(l.arms.map((a) => a.decision)).toEqual(['INSUFFICIENT_DATA', 'INSUFFICIENT_DATA']);
      expect(l.arms.flatMap((a) => a.videos)).toEqual([]);
      expect(l.baseline).toEqual({ counted: 0, median: null });
      expect(l.excluded.map((e) => e.reason)).toEqual(Array(6).fill('DATA_INELIGIBLE'));
      expect(l.nextSlots.exploit).toEqual([]);
    };
    const a = world();
    try {
      a.svc.importYoutubeOutbox(a.owner, WS, 'work-rewired', a.ob);
      const ok = a.svc.youtubeLearning(a.owner, WS, 'work-rewired');
      expect(ok.eligibility).toEqual({ state: 'ELIGIBLE', reasons: [] });
      expect(ok.arms.map((x) => x.decision).sort()).toEqual(['DEPRIORITIZE', 'KEEP_MORE']);
      // an unresolved policy-maintenance problem (unreadable revocation file) withholds fresh values too
      const bad = path.join(a.ob, `youtube-analytics-revocation-${WS}-work-rewired-9.json`);
      fs.writeFileSync(bad, 'not json');
      withheld(a.svc.youtubeLearning(a.owner, WS, 'work-rewired'), 'POLICY_MAINTENANCE_PROBLEM');
      fs.rmSync(bad);
      expect(a.svc.youtubeLearning(a.owner, WS, 'work-rewired').eligibility.state).toBe('ELIGIBLE');
      // stale: the last sync is more than 7 days old; the stored values are still there but are not used
      a.clock.set('2026-12-15T12:00:00.000Z');
      withheld(a.svc.youtubeLearning(a.owner, WS, 'work-rewired'), 'ANALYTICS_STALE');
      // authorization not re-checked for 30+ days
      a.clock.set('2027-01-08T12:00:00.000Z');
      withheld(a.svc.youtubeLearning(a.owner, WS, 'work-rewired'), 'ANALYTICS_AUTHORIZATION_EXPIRED');
    } finally {
      a.svc.close();
    }
    const b = world();
    try {
      b.svc.importYoutubeOutbox(b.owner, WS, 'work-rewired', b.ob);
      // a newer sync where Google refused every report: the older per-video values stay stored, but access is blocked
      fs.writeFileSync(path.join(b.ob, `youtube-analytics-${WS}-work-rewired-20261207110000.json`), JSON.stringify({ ...sync, syncedAt: '2026-12-07T11:00:00.000Z', authorizationCheckedAt: '2026-12-07T11:00:00.000Z', reports: [{ id: 'video', videoId: null, status: 'FORBIDDEN', columns: [], rows: [], reason: 'forbidden' }] }));
      b.svc.importYoutubeOutbox(b.owner, WS, 'work-rewired', b.ob);
      const l = b.svc.youtubeLearning(b.owner, WS, 'work-rewired');
      expect(l.analytics.state).toBe('ACCESS_BLOCKED');
      withheld(l, 'ANALYTICS_ACCESS_BLOCKED');
    } finally {
      b.svc.close();
    }
  });

  it('F06 a public date counts only with its readback basis; a bare publicAt is refused, never trusted', () => {
    const { svc, owner, ob, body, plan } = world();
    try {
      const sl = body.slots[0]!;
      // a bare date, another basis, an unparseable date, or a basis without a date: all refused, none counted
      for (const bad of [{ publicAtBasis: null }, { publicAtBasis: 'UPLOAD_TIME' }, { publicAt: 'soon' }, { publicAt: null, publicAtBasis: 'FIRST_OBSERVED_PUBLIC_READBACK' }]) {
        fs.writeFileSync(path.join(ob, recName('plan-learn', sl.slotId)), JSON.stringify(rec(plan, sl, IDS[0]!, '2026-11-01T00:00:00.000Z', bad)));
        const l = svc.youtubeLearning(owner, WS, 'work-rewired');
        expect(l.mapping.refused, JSON.stringify(bad)).toEqual([{ file: recName('plan-learn', sl.slotId), reason: 'NOT_A_SLOT_RECORD_FOR_THIS_SCOPE' }]);
        expect(l.mapping.mapped).toBe(5);
      }
    } finally {
      svc.close();
    }
  });

  it('settle rule from the PUBLIC date only: public 3 days ago or not public yet is NOT_SETTLED; CLI is read-only', async () => {
    const { svc, owner, ob, body, plan, dataDir } = world();
    fs.writeFileSync(path.join(ob, recName('plan-learn', body.slots[0]!.slotId)), JSON.stringify(rec(plan, body.slots[0]!, IDS[0]!, '2026-12-04T12:00:00.000Z')));
    // uploaded (private) long ago, never public: a private day is not a public day
    fs.writeFileSync(path.join(ob, recName('plan-learn', body.slots[1]!.slotId)), JSON.stringify(rec(plan, body.slots[1]!, IDS[1]!, null)));
    try {
      svc.importYoutubeOutbox(owner, WS, 'work-rewired', ob);
      const l = svc.youtubeLearning(owner, WS, 'work-rewired');
      expect(l.excluded).toEqual([{ videoId: IDS[0], reason: 'NOT_SETTLED' }, { videoId: IDS[1], reason: 'NOT_SETTLED' }]);
      expect(l.mapping.publicDateUnknown).toEqual([IDS[1]]);
      expect(l.evidence).toBe('REAL');
      expect(l.arms.find((a) => a.arm === 'real-experiments')).toMatchObject({ counted: 1, decision: 'INSUFFICIENT_DATA' });
    } finally {
      svc.close();
    }
    const out: string[] = [];
    const io = { out: (s: string) => out.push(s), err: (s: string) => out.push(`ERR ${s}`) };
    process.env.WR_PUBLISHER_OUTBOX = ob;
    try {
      expect(await runCli(['--data', dataDir, '--ws', WS, 'analytics', 'learning', 'work-rewired', '--slots', '5', '--json'], io)).toBe(0);
      const r = JSON.parse(out.at(-1)!);
      expect(r).toMatchObject({ interpretation: 'ASSOCIATION_ONLY', nextSlots: { slots: 5 } });
      expect(r.nextSlots.exploit.length + r.nextSlots.explore.length).toBe(5);
      // a non-integer --slots is an error, never a silent NaN
      await expect(runCli(['--data', dataDir, '--ws', WS, 'analytics', 'learning', 'work-rewired', '--slots', 'abc', '--json'], io)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
      await expect(runCli(['--data', dataDir, '--ws', WS, 'analytics', 'learning', 'work-rewired', '--slots', '61', '--json'], io)).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    } finally {
      delete process.env.WR_PUBLISHER_OUTBOX;
    }
  });
});

describe('A7-21 / S11 YouTube grant state for the dashboard (non-secret, read-only)', () => {
  it('whitelisted fields only, Testing-status expiry from connectedAt, missing file is NOT_REPORTED (never "connected")', () => {
    const ob = tmpDir('wr-outbox-');
    const { svc, clock } = newService({ publisherOutboxDir: ob });
    try {
      seedTwoChannels(svc, svc.ownerPrincipal());
      const owner = svc.ownerPrincipal();
      expect(svc.youtubeConnections(owner, WS, 'work-rewired')).toMatchObject({ upload: { state: 'NOT_REPORTED' }, analytics: { state: 'NOT_REPORTED' } });
      fs.writeFileSync(path.join(ob, `youtube-connection-${WS}-work-rewired.json`), JSON.stringify({ connected: true, channelId: YC, channelTitle: 'Work Rewired', scopes: ['https://www.googleapis.com/auth/youtube.upload'], connectedAt: '2026-12-07T16:31:00.000Z', googleProjectNumber: '123456789', accessToken: 'MUST-NOT-LEAK', checkedAt: '2026-12-07T16:32:00.000Z', lastCommand: 'yt-verify', lastExit: 0 }));
      fs.writeFileSync(path.join(ob, `youtube-analytics-connection-${WS}-work-rewired.json`), JSON.stringify({ connected: false, checkedAt: '2026-12-07T16:40:00.000Z', lastCommand: 'yt-analytics-disconnect', lastExit: 0 }));
      const c = svc.youtubeConnections(owner, WS, 'work-rewired');
      // a pre-A7 file (no scope inside) is never "connected": explicit legacy state, renew deadline only, no channel details
      expect(c.upload).toMatchObject({ state: 'UNVERIFIED_LEGACY', scopeVerified: false, identityVerified: false, connectedAt: '2026-12-07T16:31:00.000Z', lifecycle: { state: 'OK', estimatedRefreshExpiry: '2026-12-14T16:31:00.000Z' } });
      expect(c.upload).not.toHaveProperty('channelId');
      expect(c.upload).not.toHaveProperty('scopes');
      expect(c.analytics).toMatchObject({ state: 'UNVERIFIED_LEGACY', scopeVerified: false });
      expect(c.analytics).not.toHaveProperty('lifecycle');
      expect(JSON.stringify(c)).not.toMatch(/MUST-NOT-LEAK|123456789|accessToken|googleProjectNumber/);
      clock.set('2026-12-13T12:00:00.000Z');
      expect(svc.youtubeConnections(owner, WS, 'work-rewired').upload).toMatchObject({ lifecycle: { state: 'RECONNECT_SOON' } });
      clock.set('2026-12-15T00:00:00.000Z');
      expect(svc.youtubeConnections(owner, WS, 'work-rewired').upload).toMatchObject({ lifecycle: { state: 'RECONNECT_REQUIRED' } });
      expect(svc.youtubeConnections(owner, WS, 'bep-nha-fixture').upload.state).toBe('NOT_REPORTED');
      // a file that names another scope is not this channel's grant; `null` / non-object JSON is UNREADABLE (never HTTP 500)
      fs.writeFileSync(path.join(ob, `youtube-connection-${WS}-work-rewired.json`), JSON.stringify({ connected: true, connectedAt: '2026-12-07T16:31:00.000Z', scope: { workspaceId: WS, channelId: 'yt-canary' } }));
      expect(svc.youtubeConnections(owner, WS, 'work-rewired').upload.state).toBe('NOT_REPORTED');
      fs.writeFileSync(path.join(ob, `youtube-connection-${WS}-work-rewired.json`), JSON.stringify({ connected: true, connectedAt: '2026-12-07T16:31:00.000Z', scope: null }));
      expect(svc.youtubeConnections(owner, WS, 'work-rewired').upload.state).toBe('NOT_REPORTED');
      const scoped = (channelId?: string) => fs.writeFileSync(path.join(ob, `youtube-connection-${WS}-work-rewired.json`), JSON.stringify({ connected: true, connectedAt: '2026-12-07T16:31:00.000Z', ...(channelId ? { channelId } : {}), scope: { workspaceId: WS, channelId: 'work-rewired' }, accessToken: 'MUST-NOT-LEAK', googleProjectNumber: 123456789 }));
      scoped();
      expect(svc.youtubeConnections(owner, WS, 'work-rewired').upload).toEqual({ kind: 'upload', state: 'UNREADABLE', reason: 'NO_YOUTUBE_CHANNEL_ID' });
      // scope verified, but no analytics sync yet to compare the YouTube channel with: not a verified connection
      scoped(YC);
      expect(svc.youtubeConnections(owner, WS, 'work-rewired').upload).toMatchObject({ state: 'CONNECTED_UNVERIFIED', scopeVerified: true, identityVerified: false, channelId: YC });
      // the channel's analytics come from YC: the grant for YC is CONNECTED, a grant for another YouTube channel is a mismatch
      clock.set('2026-12-08T12:00:00.000Z');
      fs.writeFileSync(path.join(ob, `youtube-analytics-${WS}-work-rewired-20261207100000.json`), JSON.stringify(sync));
      svc.importYoutubeOutbox(owner, WS, 'work-rewired', ob);
      const cv = svc.youtubeConnections(owner, WS, 'work-rewired').upload;
      expect(cv).toMatchObject({ state: 'CONNECTED', scopeVerified: true, identityVerified: true, channelId: YC });
      // only whitelisted fields: never a token, the project number or any other field of the publisher file
      expect(JSON.stringify(cv)).not.toMatch(/MUST-NOT-LEAK|123456789|accessToken|googleProjectNumber|"scope"/);
      scoped('UCzzzzzzzzzzzzzzzzzzzzzz');
      const mm = svc.youtubeConnections(owner, WS, 'work-rewired').upload;
      expect(mm).toMatchObject({ state: 'IDENTITY_MISMATCH', identityVerified: false });
      expect(JSON.stringify(mm)).not.toMatch(/UCzzzz|UCabcd/);
      expect(svc.youtubeConnections(owner, WS, 'bep-nha-fixture').upload.state).toBe('NOT_REPORTED');
      fs.writeFileSync(path.join(ob, `youtube-connection-${WS}-work-rewired.json`), 'null');
      expect(() => svc.youtubeConnections(owner, WS, 'work-rewired')).not.toThrow();
      expect(svc.youtubeConnections(owner, WS, 'work-rewired').upload).toEqual({ kind: 'upload', state: 'UNREADABLE', reason: 'NOT_JSON_OBJECT' });
    } finally {
      svc.close();
    }
  });
});
