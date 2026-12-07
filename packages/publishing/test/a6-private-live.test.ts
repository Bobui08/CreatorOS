// WR-01.A6 S7: the private-live capability in the GENERAL dispatcher (dispatchA5 / runA5PublishJob). FIXTURE remote only:
// the live executor runs over an in-process fixture (fixtureViaLiveExecutor), no network, no real account.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { digest, type MetadataManifest, type PublishTransport, type ReleaseApproval } from '@wr/contracts';
import { OwnerAuthority } from '@wr/core';
import {
  approveRelease, dispatchA5, FixtureRemote, FixtureTransport, fixtureViaLiveExecutor, getIntent, humanPlaybackDigest, LIVE_PUBLISHING_ENABLED, liveGateProblems,
  mintPrivateLiveCapability, recordHumanPlayback, runA5PublishJob, SyncLiveTransport, upsertIntent, YouTubeAdapter, type PrivateLiveGrant,
} from '../src/index.ts';
import { a5Harness, CONTENT, SLOT, YT_CHANNEL, type A5H } from './a5-harness.ts';

function privateManifest(h: A5H, o: { sched?: string | null } = {}): MetadataManifest {
  const yt = { ...h.manifest.destinations[0]!.meta, privacyStatus: 'private', publishAtUtc: o.sched ?? null } as MetadataManifest['destinations'][0]['meta'];
  return { ...h.manifest, destinations: [{ meta: yt, metaDigest: digest(yt) }] };
}

describe('A6 S7 private-live capability (general dispatcher, fixture remote)', () => {
  let h: A5H;
  afterEach(() => h?.cleanup());

  function world() {
    h = a5Harness();
    // the publisher's TRUSTED authority (keyId set) over the same key that sealed the plan authorization in the harness
    const key = Buffer.from(fs.readFileSync(path.join(h.dataDir, 'owner.key'), 'utf8').trim(), 'hex');
    const trusted = OwnerAuthority.fromTrustedKey(key, 'pk-0123456789abcdef');
    const owner = trusted.mintOwner('a6-owner');
    const m = privateManifest(h);
    const intent = upsertIntent(h.db, h.clock, h.s, { contentId: CONTENT, destination: 'youtube', accountId: 'wr-yt', slotId: `${SLOT}-a6` }, m.destinations[0]!.metaDigest);
    const pb = recordHumanPlayback(h.db, h.clock, trusted, owner, h.s, h.master.sha256, 'Owner watched and listened to the full A6 fixture master.');
    const remote = new FixtureRemote({ seed: 'a6', startMs: h.clock.nowMs(), youtubeChannelId: YT_CHANNEL });
    const inner = new FixtureTransport({ remote });
    const transport = fixtureViaLiveExecutor(inner, (ref) => h.keychain.get(ref));
    const scope = h.scopeFor(m, { scheduleUtc: null, mode: 'LIVE', humanPlaybackDigest: humanPlaybackDigest(pb) });
    const a = approveRelease(h.db, h.clock, trusted, owner, h.s, scope, { privateLive: true, ttlHours: 1 });
    const grant = (g: Partial<PrivateLiveGrant> = {}): PrivateLiveGrant => ({ approvalId: a.id, workspaceId: h.s.ws, channelId: h.s.ch, destinationExternalId: YT_CHANNEL, masterSha256: h.master.sha256, metadataDigest: m.destinations[0]!.metaDigest, expiresAt: a.expiresAt, ...g });
    const cap = mintPrivateLiveCapability(trusted, owner, transport, grant());
    // the native runtime supplies its binding gate (extraGate is mandatory with a trusted authority); a pass-through here
    const deps = { ...h.deps(), authority: trusted, transport: transport as PublishTransport, adapters: { youtube: new YouTubeAdapter() }, extraGate: () => [] as string[], privateLive: cap };
    const input = { ...h.input(a, m), intentId: intent.id };
    return { trusted, owner, m, remote, inner, transport, a, grant, cap, deps, input, intentId: intent.id };
  }

  it('one approved private upload goes through the general dispatcher, read back private, never twice; global flag stays false', () => {
    const w = world();
    expect(LIVE_PUBLISHING_ENABLED).toBe(false);
    expect(liveGateProblems(w.transport, w.a, w.cap, h.clock.nowMs())).toEqual([]);
    const out = dispatchA5(w.deps, h.s, w.input, h.job);
    expect(out).toMatchObject({ kind: 'VERIFIED', state: 'PUBLISHED' });
    expect(w.remote.objectCount('youtube')).toBe(1);
    const insert = w.inner.calls().find((c) => c.op === 'youtube.videos.insert')!.body as Record<string, any>;
    expect(insert.status.privacyStatus).toBe('private');
    expect(insert.status.publishAt).toBeUndefined();
    expect(getIntent(h.db, h.s, w.intentId).state).toBe('PUBLISHED');
    expect(dispatchA5(w.deps, h.s, w.input, h.job)).toMatchObject({ kind: 'ALREADY_VERIFIED' });
    expect(w.remote.objectCount('youtube')).toBe(1);
  });

  it('without the capability a LIVE approval is refused, and nothing is sent', () => {
    const w = world();
    const { privateLive: _c, ...noCap } = w.deps;
    expect(dispatchA5(noCap, h.s, w.input, h.job)).toMatchObject({ kind: 'GATE_BLOCKED', reasons: expect.arrayContaining(['LIVE_APPROVAL_NOT_ALLOWED_IN_A5']) });
    expect(w.inner.calls().length).toBe(0);
  });

  it('a capability for another approval, master, metadata, channel, transport or an expired one never passes', () => {
    const w = world();
    const cases: Array<[Partial<PrivateLiveGrant>, string]> = [
      [{ approvalId: 'ra-other' }, 'PRIVATE_LIVE_WRONG_APPROVAL'],
      [{ masterSha256: 'e'.repeat(64) }, 'PRIVATE_LIVE_WRONG_MASTER'],
      [{ metadataDigest: 'f'.repeat(64) }, 'PRIVATE_LIVE_WRONG_METADATA'],
      [{ destinationExternalId: 'UCsomeoneElse000000000000' }, 'PRIVATE_LIVE_WRONG_DESTINATION'],
      [{ expiresAt: new Date(h.clock.nowMs() - 1000).toISOString() }, 'PRIVATE_LIVE_CAPABILITY_EXPIRED'],
    ];
    for (const [g, want] of cases) {
      const cap = mintPrivateLiveCapability(w.trusted, w.owner, w.transport, w.grant(g));
      expect(dispatchA5({ ...w.deps, privateLive: cap }, h.s, w.input, h.job), want).toMatchObject({ kind: 'GATE_BLOCKED', reasons: expect.arrayContaining([want]) });
    }
    const other = fixtureViaLiveExecutor(new FixtureTransport(), () => null);
    expect(liveGateProblems(other, w.a, w.cap, h.clock.nowMs())).toContain('PRIVATE_LIVE_CAPABILITY_OTHER_TRANSPORT');
    const forged = Object.freeze({ grant: w.grant() });
    expect(liveGateProblems(w.transport, w.a, forged, h.clock.nowMs())).toEqual(['PRIVATE_LIVE_CAPABILITY_NOT_MINTED']);
    expect(w.inner.calls().length).toBe(0);
  });

  it('minting needs an owner, the trusted authority and a pinned transport; approvals stay YouTube, unscheduled, short TTL', () => {
    const w = world();
    const legacy = OwnerAuthority.forTest('legacy');
    expect(() => mintPrivateLiveCapability(legacy, legacy.mintOwner(), w.transport, w.grant())).toThrow(/trusted publisher authority/);
    const impostor = { kind: 'live' as const, send: () => ({ kind: 'NOT_SENT' as const, reason: 'x' }) };
    expect(() => mintPrivateLiveCapability(w.trusted, w.owner, impostor, w.grant())).toThrow(/pinned transport/);
    expect(() => mintPrivateLiveCapability(w.trusted, { kind: 'system', id: 'x' } as never, w.transport, w.grant())).toThrow();
    const sc = h.scopeFor(w.m, { scheduleUtc: null, mode: 'LIVE', humanPlaybackDigest: w.a.scope.humanPlaybackDigest });
    expect(() => approveRelease(h.db, h.clock, w.trusted, w.owner, h.s, sc, { ttlHours: 1 })).toThrow(/private-live path/);
    expect(() => approveRelease(h.db, h.clock, w.trusted, w.owner, h.s, sc, { privateLive: true, ttlHours: 24 })).toThrow(/ttlHours/);
    expect(() => approveRelease(h.db, h.clock, w.trusted, w.owner, h.s, { ...sc, scheduleUtc: '2026-12-31T23:00:00Z' }, { privateLive: true, ttlHours: 1 })).toThrow(/schedule/);
    expect(() => approveRelease(h.db, h.clock, h.authority, h.owner, h.s, sc, { privateLive: true, ttlHours: 1 })).toThrow();
  });

  it('a scheduled (publishAt) manifest under a live approval is refused (no visibility upgrade)', () => {
    const w = world();
    const sched = privateManifest(h, { sched: '2026-12-31T23:00:00Z' });
    const a: ReleaseApproval = { ...w.a, scope: { ...w.a.scope, metadataDigest: sched.destinations[0]!.metaDigest, manifestDigest: digest(sched) } };
    const out = dispatchA5(w.deps, h.s, { ...w.input, approval: a, manifest: sched }, h.job);
    expect(out).toMatchObject({ kind: 'GATE_BLOCKED', reasons: expect.arrayContaining(['PRIVATE_LIVE_META_NOT_PRIVATE_UNSCHEDULED']) });
    expect(w.inner.calls().length).toBe(0);
  });

  it('the publish worker refuses an unminted live executor and a self-declared live object; never reaches the network', () => {
    const w = world();
    let fetched = false;
    const live = new SyncLiveTransport({ mode: 'live', tokenFor: () => { fetched = true; return 'x'; } });
    expect(runA5PublishJob({ ...w.deps, transport: live }, h.s, h.job, () => null)).toMatchObject({ kind: 'REFUSED' });
    expect(dispatchA5({ ...w.deps, transport: live }, h.s, w.input, h.job)).toMatchObject({ kind: 'GATE_BLOCKED', reasons: expect.arrayContaining(['PRIVATE_LIVE_CAPABILITY_OTHER_TRANSPORT']) });
    expect(fetched).toBe(false);
  });
});
