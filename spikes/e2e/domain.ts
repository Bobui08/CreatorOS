// Approval gate, release manifest, fake publishers, reconcile, mock analytics (spec §5, §6, FR08–FR10).
// FAKE platforms only. No network, no Composio, no credentials.
import { digest } from '../lib/util.ts';

export type Platform = 'youtube' | 'facebook' | 'tiktok';

export interface Authorization {
  approvalId: string; actor: 'owner-cli' | 'owner-ui' | 'agent' | 'mcp';
  workspaceId: string; channelId: string;
  accounts: Partial<Record<Platform, string>>;
  planRevision: number; planDigest: string;
  windowStartUtc: number; windowEndUtc: number;
  platforms: Platform[]; formats: string[]; maxPostsPerDay: number;
  claimTypes: string[]; monetization: string[]; policyVersion: string; budgetUsd: 0;
}
export const sealAuthorization = (a: Authorization) => Object.freeze({ ...a, digest: digest(a) });
export type SealedAuth = ReturnType<typeof sealAuthorization>;

export type QaVerdict = 'PASS' | 'FAIL' | 'UNKNOWN';
export interface Release {
  workspaceId: string; channelId: string; logicalContentId: string; slot: string;
  planRevision: number; planDigest: string; format: string; claimType: string;
  assetSha256: string; metadataSha256: Partial<Record<Platform, string>>;
  qaTechnical: QaVerdict; qaSemantic: QaVerdict; rights: 'CLEAR' | 'UNCLEAR'; authDigest: string;
}

export interface Target { platform: Platform; accountId: string; publishAtUtc: number | null }

/** Every reason a release may NOT publish. Empty array = allowed. Owner-only approval enforced. */
export function gate(r: Release, auth: SealedAuth, t: Target, nowMs: number, postsToday: number): string[] {
  const b: string[] = [];
  if (auth.actor !== 'owner-cli' && auth.actor !== 'owner-ui') b.push('APPROVAL_NOT_FROM_OWNER');
  if (digest({ ...auth, digest: undefined }) !== auth.digest) b.push('APPROVAL_TAMPERED');
  if (r.authDigest !== auth.digest) b.push('RELEASE_NOT_BOUND_TO_THIS_APPROVAL');
  if (r.workspaceId !== auth.workspaceId || r.channelId !== auth.channelId) b.push('WRONG_CHANNEL');
  if (auth.accounts[t.platform] !== t.accountId) b.push('WRONG_ACCOUNT');
  if (r.planRevision !== auth.planRevision || r.planDigest !== auth.planDigest) b.push('PLAN_REVISION_CHANGED');
  const when = t.publishAtUtc ?? nowMs;
  if (nowMs > auth.windowEndUtc || when < auth.windowStartUtc || when > auth.windowEndUtc) b.push('OUTSIDE_APPROVED_WINDOW');
  if (!auth.platforms.includes(t.platform)) b.push('PLATFORM_NOT_APPROVED');
  if (!auth.formats.includes(r.format)) b.push('FORMAT_NOT_APPROVED');
  if (!auth.claimTypes.includes(r.claimType)) b.push('CLAIM_TYPE_NOT_APPROVED');
  if (r.qaTechnical !== 'PASS' || r.qaSemantic !== 'PASS') b.push('QA_NOT_PASSED'); // UNKNOWN is not PASS
  if (r.rights !== 'CLEAR') b.push('RIGHTS_UNCLEAR');
  if (!r.metadataSha256[t.platform]) b.push('NO_PLATFORM_METADATA');
  if (postsToday >= auth.maxPostsPerDay) b.push('FREQUENCY_LIMIT');
  return b;
}

export type PostState = 'READY' | 'UPLOAD_IN_PROGRESS' | 'UPLOADED' | 'REMOTE_SCHEDULED' | 'PUBLISHED_VERIFIED' | 'MANUAL_REQUIRED' | 'AUTH_REQUIRED'
  | 'FAILED_RETRYABLE' | 'FAILED_FINAL' | 'RECONCILE_REQUIRED' | 'CANCELLED' | 'MISSED_SCHEDULE' | 'BLOCKED';

export type FakeBehavior = 'ok' | 'transient' | 'ambiguous-timeout' | 'auth';
/**
 * Fake remote with NO idempotency (like YouTube videos.insert): every accepted upload creates a new object, so a blind
 * retry really creates a duplicate (review F-04). Our marker is carried in a remote field (e.g. a description tag) and
 * readback searches by it. Whether each REAL platform allows such a marker + search is an A5 hypothesis, not a fact.
 */
export class FakePlatform {
  calls = 0;
  remote: { marker: string; remoteId: string; accountId: string; privacy: string; publishAt: number | null }[] = [];
  readonly platform: Platform; readonly capability: { upload: boolean; nativeSchedule: boolean };
  private behaviors: FakeBehavior[];
  constructor(platform: Platform, capability: { upload: boolean; nativeSchedule: boolean }, behaviors: FakeBehavior[]) {
    this.platform = platform; this.capability = capability; this.behaviors = behaviors;
  }
  upload(marker: string, accountId: string, publishAt: number | null): { remoteId: string } {
    const b = this.behaviors[Math.min(this.calls, this.behaviors.length - 1)]; this.calls++;
    if (b === 'transient') throw Object.assign(new Error('503'), { cls: 'TRANSIENT' });
    if (b === 'auth') throw Object.assign(new Error('401'), { cls: 'AUTH' });
    const remoteId = `${this.platform}-${this.remote.length + 1}`;
    this.remote.push({ marker, remoteId, accountId, privacy: 'private', publishAt });
    if (b === 'ambiguous-timeout') throw Object.assign(new Error('timeout after server accepted'), { cls: 'TIMEOUT' });
    return { remoteId };
  }
  readback(marker: string) { return this.remote.find((o) => o.marker === marker) ?? null; }
  uploadsFor(marker: string) { return this.remote.filter((o) => o.marker === marker).length; }
}

export interface Post { key: string; marker: string; target: Target; state: PostState; remoteId?: string; blockers?: string[]; receipts: string[] }

export class Publisher {
  posts = new Map<string, Post>();
  emergencyStop = false;
  private platforms: Map<Platform, FakePlatform>;
  constructor(platforms: Map<Platform, FakePlatform>) { this.platforms = platforms; }

  publish(r: Release, auth: SealedAuth, t: Target, nowMs: number, postsToday = 0): Post {
    const key = `${r.workspaceId}/${r.channelId}/${t.platform}/${t.accountId}/${r.logicalContentId}/${r.slot}`;
    const marker = digest(key).slice(0, 16); // logical identity, independent of metadata/version edits
    let p = this.posts.get(key);
    if (p && ['UPLOADED', 'REMOTE_SCHEDULED', 'PUBLISHED_VERIFIED', 'MANUAL_REQUIRED'].includes(p.state)) return p; // never retry a verified destination
    if (p && p.state === 'RECONCILE_REQUIRED') return p; // ambiguous: hold until reconcile
    p ??= { key, marker, target: t, state: 'READY', receipts: [] };
    this.posts.set(key, p);
    if (this.emergencyStop) { p.state = 'BLOCKED'; p.blockers = ['EMERGENCY_STOP']; return p; }
    const blockers = gate(r, auth, t, nowMs, postsToday);
    if (blockers.length) { p.state = 'BLOCKED'; p.blockers = blockers; return p; }
    const plat = this.platforms.get(t.platform)!;
    if (!plat.capability.upload) { p.state = 'MANUAL_REQUIRED'; p.receipts.push('manual export package generated'); return p; }
    if (t.publishAtUtc !== null && !plat.capability.nativeSchedule) { p.state = 'BLOCKED'; p.blockers = ['NATIVE_SCHEDULE_UNSUPPORTED']; return p; }
    p.state = 'UPLOAD_IN_PROGRESS'; p.receipts.push(`intent persisted ${new Date(nowMs).toISOString()}`); // intent BEFORE remote call
    try {
      const { remoteId } = plat.upload(marker, t.accountId, t.publishAtUtc);
      p.remoteId = remoteId; p.receipts.push(`accepted ${remoteId}`);
      this.verify(p, plat);
    } catch (e) {
      const cls = (e as { cls?: string }).cls;
      if (cls === 'TRANSIENT') p.state = 'FAILED_RETRYABLE';
      else if (cls === 'AUTH') p.state = 'AUTH_REQUIRED';
      else p.state = 'RECONCILE_REQUIRED'; // possible remote mutation: no blind retry
      p.receipts.push(`error ${cls}`);
    }
    return p;
  }

  /** Accepted upload != visible. Only readback of id/account/time promotes the state. */
  private verify(p: Post, plat: FakePlatform) {
    const rb = plat.readback(p.marker);
    if (!rb || rb.accountId !== p.target.accountId) { p.state = 'RECONCILE_REQUIRED'; return; }
    p.remoteId = rb.remoteId;
    p.state = p.target.publishAtUtc !== null && rb.publishAt === p.target.publishAtUtc ? 'REMOTE_SCHEDULED' : 'UPLOADED';
    p.receipts.push(`readback ${rb.remoteId} ${p.state}`);
  }

  reconcile(): Post[] {
    const changed: Post[] = [];
    for (const p of this.posts.values()) {
      if (p.state !== 'RECONCILE_REQUIRED') continue;
      const plat = this.platforms.get(p.target.platform)!;
      if (plat.readback(p.marker)) { this.verify(p, plat); changed.push(p); }
      // not found: stays RECONCILE_REQUIRED (absence may be eventual consistency) -> owner decides
    }
    return changed;
  }

  /** Emergency stop: no new writes; remote schedules still go live and are listed explicitly. */
  stop() { this.emergencyStop = true; return [...this.posts.values()].filter((p) => p.state === 'REMOTE_SCHEDULED').map((p) => ({ key: p.key, remoteId: p.remoteId, warning: 'WILL STILL GO LIVE unless cancelled via supported API' })); }
}

/** Mock analytics snapshot: missing data is null + reason, never 0. */
export function mockSnapshot(platform: Platform, remoteId: string, window: '24h' | '72h' | '7d' | '28d') {
  return {
    platform, remoteId, window, source: 'FIXTURE', capturedAt: '2026-12-08T14:00:00Z',
    metrics: {
      views: { value: 1234, definition: `${platform} native views (fixture)` },
      avgViewDurationS: platform === 'youtube' ? { value: 21.4, definition: 'fixture' } : { value: null, reason: 'NOT_AVAILABLE_FOR_PLATFORM_OR_SCOPE' },
      countryUS_share: { value: null, reason: 'DATA_LAG_OR_THRESHOLD_WITHHELD' },
      age25to44_share: { value: null, reason: 'SEPARATE_DISTRIBUTION_ONLY_NO_JOINT_US_X_AGE' },
      revenueUsd: { value: null, reason: 'NOT_ELIGIBLE_OR_NOT_REPORTED' },
    },
  };
}
