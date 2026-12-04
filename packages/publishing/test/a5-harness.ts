// WR-01.A5 shared fixture harness (not a test file). FIXTURE data only: no network, no real account, fake keychain.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { digest, type A5DestinationMeta, type AdapterResult, type Authorization, type MetadataManifest, type Platform, type PublishContext, type PublisherAdapter, type PublishTransport, type ReleaseApproval, type ReleaseApprovalScope } from '@wr/contracts';
import { claimNext, createRun, enqueueJob, FakeKeychain, newId, OwnerAuthority, type FakeClock, type Principal } from '@wr/core';
import type { AppService } from '@wr/service';
import { scope, type Db, type Scope } from '@wr/storage';
import { rmDir, tmpDir } from '@wr/testing';
import { approveRelease, FixtureTransport, humanPlaybackDigest, PublisherSpool, recordHumanPlayback, upsertIntent, type A5DispatchDeps, type A5DispatchInput } from '../src/index.ts';
import { newService, seedTwoChannels, WS } from '../../../tests/integration/helpers.ts';

export const CH = 'work-rewired';
export const SLOT = 's-20261208';
export const CONTENT = 'c-s-20261208';
export const SCHED = '2026-12-08T23:00:00Z';
export const YT_CHANNEL = 'UCfixtureWorkRewired00001';
export const FB_PAGE = '100000000000001';
export const SECRET = 'ya29.FIXTURE-SECRET-never-log-me-9f3c';

export function fixtureManifest(master: { sha256: string; bytes: number }, o: { title?: string; sched?: string | null; ch?: string } = {}): MetadataManifest {
  const yt: A5DestinationMeta = {
    platform: 'youtube', title: o.title ?? 'Free local AI: summarize a PDF offline', description: 'Step-by-step, no cloud upload.\n\nThis video contains AI-generated (synthetic) media.',
    tags: ['local ai', 'pdf'], categoryId: '28', defaultLanguage: 'en', containsSyntheticMedia: true, selfDeclaredMadeForKids: false, privacyStatus: 'private', publishAtUtc: o.sched === undefined ? SCHED : o.sched,
  };
  const fb: A5DestinationMeta = { platform: 'facebook', description: 'Summarize a PDF offline with a free local AI. Made with AI-generated media.', pageId: FB_PAGE, scheduledPublishTimeUtc: o.sched === undefined ? SCHED : o.sched };
  const tt: A5DestinationMeta = { platform: 'tiktok', caption: 'Summarize a PDF offline with free local AI', hashtags: ['#localai'], coverTimestampMs: 1000, privacyLevel: null, disclosure: { aiGenerated: true, brandedContent: false, yourBrand: false }, suggestedPublishUtc: SCHED };
  return {
    schemaVersion: 'wr.metadata-manifest/1', workspaceId: WS, channelId: o.ch ?? CH, locale: 'en-US', timezone: 'America/New_York',
    master: { contentId: CONTENT, revision: 1, sha256: master.sha256, bytes: master.bytes, durationSec: 42, width: 1080, height: 1920, label: 'FIXTURE' },
    disclosure: { syntheticMedia: true, affiliate: false, paidPromotion: false },
    destinations: [yt, fb, tt].map((meta) => ({ meta, metaDigest: digest(meta) })),
    creativeSource: { kind: 'FIXTURE', key: 'c'.repeat(64) },
  };
}

/** Minimal in-test adapter (Track P provides the real fixture adapters); records calls, never touches a network. */
export class StubAdapter implements PublisherAdapter {
  readonly platform: Platform;
  calls: string[] = [];
  identityId: string;
  next: AdapterResult = { kind: 'ACCEPTED', remoteId: 'yt-remote-1' };
  readback: AdapterResult = { kind: 'REMOTE', remoteId: 'yt-remote-1', status: 'SCHEDULED', scheduledForUtc: SCHED, privacy: 'private', marker: null };
  constructor(platform: Platform, identityId: string) {
    this.platform = platform;
    this.identityId = identityId;
  }
  capabilities() {
    return [];
  }
  validate() {
    return [];
  }
  prepare(meta: A5DestinationMeta, ctx: PublishContext) {
    this.calls.push(`prepare:${ctx.marker}`);
    return { platform: this.platform, requests: [], requestDigest: digest({ meta, m: ctx.marker }), marker: ctx.marker };
  }
  identity() {
    this.calls.push('identity');
    return { kind: 'IDENTITY' as const, externalId: this.identityId };
  }
  initiate(_t: PublishTransport, _p: unknown, ctx: PublishContext) {
    this.calls.push(`initiate:${ctx.marker}`);
    return this.next;
  }
  status() {
    this.calls.push('status');
    return this.readback;
  }
  findByMarker() {
    return { kind: 'UNSUPPORTED' as const, reason: 'stub' };
  }
  cancel() {
    return { kind: 'UNSUPPORTED' as const, reason: 'A5: remote cancel is destructive; owner-only, separate approval' };
  }
}
/** A real (branded) FixtureTransport with no scripts: the stub adapter never sends through it. */
export const fixtureTransport: PublishTransport = new FixtureTransport();

export interface A5H {
  svc: AppService;
  db: Db;
  clock: FakeClock;
  dataDir: string;
  mediaRoot: string;
  s: Scope;
  authority: OwnerAuthority;
  owner: Principal;
  planAuth: Authorization;
  master: { path: string; sha256: string; bytes: number };
  manifest: MetadataManifest;
  keychain: FakeKeychain;
  spool: PublisherSpool;
  adapter: StubAdapter;
  intentId: string;
  job: { id: string; fence: number; worker: string };
  deps: () => A5DispatchDeps;
  scopeFor: (m?: MetadataManifest, over?: Partial<ReleaseApprovalScope>) => ReleaseApprovalScope;
  approve: (m?: MetadataManifest, over?: Partial<ReleaseApprovalScope>) => ReleaseApproval;
  input: (a: ReleaseApproval, m?: MetadataManifest) => A5DispatchInput;
  cleanup: () => void;
}

export function a5Harness(): A5H {
  const { svc, clock, dataDir } = newService();
  const owner0 = svc.ownerPrincipal();
  const { pa } = seedTwoChannels(svc, owner0);
  const planAuth = svc.approvePlan(owner0, WS, CH, 'plan-dec', pa.version) as Authorization;
  const authority = OwnerAuthority.loadOrCreate(dataDir);
  const owner = authority.mintOwner('a5-owner');
  const s = scope(WS, CH);
  const mediaRoot = tmpDir('wr-a5-media-');
  const bytes = Buffer.alloc(200_000);
  for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31 + 7) & 0xff;
  const mpath = path.join(mediaRoot, 'master.mp4');
  fs.writeFileSync(mpath, bytes);
  const master = { path: mpath, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
  const spool = new PublisherSpool(path.join(dataDir, 'publisher-spool'));
  spool.ingest(master.path, master, [mediaRoot]);
  const keychain = new FakeKeychain();
  keychain.set(`wr/${WS}/${CH}/youtube/wr-yt`, SECRET);
  const manifest = fixtureManifest(master);
  const runId = newId('run');
  createRun(svc.db, clock, s, { id: runId, planId: 'plan-dec', planVersion: pa.version, authorizationId: planAuth.id, slotId: SLOT, scenario: {}, includePublish: true, createdBy: 'owner' });
  enqueueJob(svc.db, clock, s, { id: `${runId}-publish-youtube`, runId, kind: 'publish', destination: 'youtube', sideEffect: true, maxAttempts: 6 });
  const claimed = claimNext(svc.db, clock, { worker: 'w1', leaseMs: 3_600_000, kinds: ['publish'] });
  if (!claimed) throw new Error('a5 harness: publish job was not claimable');
  const ytMeta = manifest.destinations[0]!;
  const intent = upsertIntent(svc.db, clock, s, { contentId: CONTENT, destination: 'youtube', accountId: 'wr-yt', slotId: SLOT }, ytMeta.metaDigest);
  const pb = recordHumanPlayback(svc.db, clock, authority, owner, s, master.sha256, 'Owner watched and listened to the full fixture master.');
  const adapter = new StubAdapter('youtube', YT_CHANNEL);
  const scopeFor = (m = manifest, over: Partial<ReleaseApprovalScope> = {}): ReleaseApprovalScope => {
    const d = m.destinations.find((x) => x.meta.platform === 'youtube')!;
    return {
      workspaceId: WS, channelId: CH, contentId: CONTENT, contentRevision: m.master.revision, destination: 'youtube', accountId: 'wr-yt', destinationExternalId: YT_CHANNEL,
      masterSha256: m.master.sha256, masterBytes: m.master.bytes, metadataDigest: d.metaDigest, manifestDigest: digest(m), rightsDigest: 'd'.repeat(64), disclosure: m.disclosure,
      scheduleUtc: d.meta.platform === 'youtube' ? d.meta.publishAtUtc : null, timezone: 'America/New_York', planAuthorizationId: planAuth.id, humanPlaybackDigest: humanPlaybackDigest(pb),
      approvalScope: 'SINGLE_POST', mode: 'FIXTURE', ...over,
    };
  };
  const deps = (): A5DispatchDeps => ({ db: svc.db, clock, authority, spool, keychain, transport: fixtureTransport, adapters: { youtube: adapter } });
  let closed = false;
  return {
    svc, db: svc.db, clock, dataDir, mediaRoot, s, authority, owner, planAuth, master, manifest, keychain, spool, adapter, intentId: intent.id,
    job: { id: claimed.id, fence: claimed.fence, worker: 'w1' },
    deps, scopeFor,
    approve: (m, over) => approveRelease(svc.db, clock, authority, owner, s, scopeFor(m, over)),
    input: (a, m = manifest) => ({ intentId: intent.id, approval: a, manifest: m, rights: { digest: 'd'.repeat(64), status: 'CLEARED' }, account: { id: 'wr-yt', platform: 'youtube', externalId: YT_CHANNEL, credentialRef: `wr/${WS}/${CH}/youtube/wr-yt` }, planAuthorization: planAuth }),
    cleanup: () => {
      if (!closed) {
        closed = true;
        try {
          svc.close();
        } catch {
          /* already closed */
        }
      }
      rmDir(dataDir);
      rmDir(mediaRoot);
    },
  };
}
