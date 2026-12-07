import { randomBytes } from 'node:crypto';
import { A5YouTubeMetaSchema, digest, type A5DestinationMeta, type MetadataManifest, type PublishContext, type PublishTransport, type SendJournalEvent } from '@wr/contracts';
import { ensureHostState, getHostState, type Clock, type OwnerAuthority } from '@wr/core';
import { migrate, type Db, type Scope } from '@wr/storage';
import { getHumanPlayback, humanPlaybackProblems } from '../../release-approval.ts';
import type { PublisherSpool } from '../../spool.ts';
import { YouTubeAdapter } from '../youtube.ts';
import { canaryBindingProblems, getCanaryBinding, type CanaryBinding } from './trusted-binding.ts';

/**
 * WR-01.A5 CP-E: the ONE private YouTube canary upload, as a narrow owner command of the native publisher. It does not
 * touch the general dispatcher or LIVE_PUBLISHING_ENABLED (both stay fixture-only). Its own gate, all fail-closed:
 *  - the trusted CP-B binding (seal under the current key, scope YOUTUBE_PRIVATE_CANARY_ONLY, artifact, rights,
 *    disclosure, validity, revocation) and the recorded human playback for this exact master;
 *  - the metadata below, pinned in the reviewed release (its digest is part of the owner phrase), private, no publishAt;
 *  - the connected channel (CP-D) read back live and equal to the bound channel before anything is written;
 *  - the owner types UPLOAD <approvalId> <sha16> <channelId> <metaDigest12> a<attempt> <nonce> in the trusted window;
 *  - single use: a START receipt (UNIQUE effect key) is written BEFORE the first write request. An attempt is never
 *    repeated; a new attempt needs a new owner phrase and is allowed only after a DEFINITE "not uploaded" result.
 *  - an unknown outcome is HELD (no retry); yt-canary-status reconciles read-only (by id, else by marker tag).
 */
export const CANARY_MAX_ATTEMPTS = 3;
export const CANARY_TITLE = 'Win+V: Windows clipboard history in 30 seconds';
export const CANARY_DESCRIPTION = [
  'Press Win+V to open clipboard history in Windows. The first time, select Turn on.',
  'It keeps your last 25 copies, so you can paste any of them, not only the latest one.',
  'Pin the items you reuse: a restart clears the list but keeps your pins, and Clear all leaves pins alone.',
  '',
  'The Windows panel shown is an illustration, not a screen recording.',
].join('\n');
export const CANARY_YOUTUBE_META: Extract<A5DestinationMeta, { platform: 'youtube' }> = Object.freeze({
  platform: 'youtube',
  title: CANARY_TITLE,
  description: CANARY_DESCRIPTION,
  tags: Object.freeze(['windows tips', 'clipboard history', 'windows 11']) as unknown as string[],
  categoryId: '28',
  defaultLanguage: 'en',
  containsSyntheticMedia: false,
  selfDeclaredMadeForKids: false,
  privacyStatus: 'private',
  publishAtUtc: null,
}) as Extract<A5DestinationMeta, { platform: 'youtube' }>;
/** Master facts verified in CP-B (MASTER_VIDEO_VERIFICATION.json); the bytes themselves are re-verified from the spool. */
export const CANARY_MASTER = Object.freeze({ durationSec: 36, width: 1080, height: 1920 });

export const canaryMetaDigest = () => digest(A5YouTubeMetaSchema.parse({ ...CANARY_YOUTUBE_META, tags: [...CANARY_YOUTUBE_META.tags] }));
export const canaryMarker = (approvalId: string, attempt: number) => `wr-canary-${approvalId}-a${attempt}`;
const startKey = (s: Scope, approvalId: string, attempt: number) => `canaryupload:${s.ws}:${s.ch}:${approvalId}:a${attempt}:start`;
const resultKey = (s: Scope, approvalId: string, attempt: number) => `canaryupload:${s.ws}:${s.ch}:${approvalId}:a${attempt}:result`;
const reconcileKey = (s: Scope, approvalId: string, attempt: number) => `canaryupload:${s.ws}:${s.ch}:${approvalId}:a${attempt}:reconciled`;

export function canaryManifest(s: Scope, b: Pick<CanaryBinding, 'approvalId' | 'artifactSha256' | 'artifactBytes'>): MetadataManifest {
  const meta = A5YouTubeMetaSchema.parse({ ...CANARY_YOUTUBE_META, tags: [...CANARY_YOUTUBE_META.tags] });
  return {
    schemaVersion: 'wr.metadata-manifest/1', workspaceId: s.ws, channelId: s.ch, locale: 'en-US', timezone: 'UTC',
    master: { contentId: b.approvalId, revision: 1, sha256: b.artifactSha256, bytes: b.artifactBytes, ...CANARY_MASTER, label: 'REAL_RENDER' },
    disclosure: { syntheticMedia: false, affiliate: false, paidPromotion: false },
    destinations: [{ meta, metaDigest: digest(meta) }],
    creativeSource: { kind: 'OWNER_EDIT', key: digest(meta) },
  };
}

export type CanaryResult =
  | { outcome: 'UPLOADED'; remoteId: string; readback: { status: string; privacy: string | null; marker: string | null } | { unavailable: string }; verifiedBy?: 'readback'; adapterReason?: string }
  | { outcome: 'NOT_UPLOADED'; reason: string }
  | { outcome: 'HELD'; reason: string; remoteId: string | null };
export interface CanaryAttemptState {
  attempt: number;
  started: boolean;
  result: CanaryResult | null;
  reconciled: { remoteId: string } | null;
}
const rows = (db: Db, key: string) => db.get<{ b: string }>('SELECT body_json AS b FROM receipts WHERE effect_key = ?', [key]);
export function canaryAttempts(db: Db, s: Scope, approvalId: string): CanaryAttemptState[] {
  const out: CanaryAttemptState[] = [];
  for (let a = 1; a <= CANARY_MAX_ATTEMPTS; a++) {
    if (!rows(db, startKey(s, approvalId, a))) break;
    const r = rows(db, resultKey(s, approvalId, a));
    const rc = rows(db, reconcileKey(s, approvalId, a));
    out.push({ attempt: a, started: true, result: r ? (JSON.parse(r.b) as CanaryResult) : null, reconciled: rc ? (JSON.parse(rc.b) as { remoteId: string }) : null });
  }
  return out;
}
/** Which attempt number the owner may start now, or why none may start. Only a DEFINITE "not uploaded" frees the next. */
export function nextCanaryAttempt(db: Db, s: Scope, approvalId: string): { attempt: number } | { refused: string } {
  const all = canaryAttempts(db, s, approvalId);
  const last = all.at(-1);
  if (!last) return { attempt: 1 };
  if (last.reconciled) return { refused: `ALREADY_UPLOADED:${last.reconciled.remoteId}` };
  if (!last.result) return { refused: `ATTEMPT_${last.attempt}_OUTCOME_UNKNOWN: run yt-canary-status` };
  if (last.result.outcome === 'UPLOADED') return { refused: `ALREADY_UPLOADED:${last.result.remoteId}` };
  if (last.result.outcome === 'HELD') return { refused: `ATTEMPT_${last.attempt}_HELD: run yt-canary-status` };
  if (last.attempt >= CANARY_MAX_ATTEMPTS) return { refused: 'NO_ATTEMPTS_LEFT' };
  return { attempt: last.attempt + 1 };
}

export interface CanaryDeps {
  db: Db;
  clock: Clock;
  authority: OwnerAuthority;
  spool: PublisherSpool;
  transport: PublishTransport;
  /** The CP-D connection: the channel the stored token was bound to by the owner. */
  connectedChannelId: string;
  credentialRef: string;
  out(o: unknown): void;
  readLine(): Promise<string>;
  nonce?: () => string;
  /**
   * Called after the owner phrase and before START (review P2-a): gets a fresh access token for the transport, so a
   * long pause at the phrase can never make the upload run on a token about to expire. Returns a problem or null.
   */
  freshenToken?: () => Promise<string | null>;
}
function receipt(d: CanaryDeps, s: Scope, key: string, kind: string, body: unknown) {
  d.db.run('INSERT INTO receipts(workspace_id, channel_id, id, effect_key, kind, job_id, intent_id, body_json, created_at) VALUES (?,?,?,?,?,NULL,NULL,?,?)', [s.ws, s.ch, `cu-${randomBytes(8).toString('hex')}`, key, kind, JSON.stringify(body), d.clock.nowIso()]);
}
const journal = (d: CanaryDeps, s: Scope, approvalId: string, attempt: number) => (e: SendJournalEvent) =>
  receipt(d, s, `canaryjournal:${s.ws}:${s.ch}:${approvalId}:a${attempt}:${randomBytes(8).toString('hex')}`, 'CANARY_UPLOAD_JOURNAL', e);

/**
 * The publisher database is created by the publisher CLI, not by AppService, so the host_state row (emergency stop /
 * pause flags) was never written and the gate below failed closed with HOST_STATE_UNAVAILABLE (CP-E owner run 1). This
 * writes the default row (no stop, no pause) only if none exists: an existing row, with any stop or pause in it, is
 * never changed. The gate itself still refuses when the row cannot be read.
 */
export function preparePublisherCanaryDb(db: Db, clock: Clock): void {
  migrate(db);
  ensureHostState(db, clock);
}

/** Every reason the canary must not be uploaded now. Empty = pass. Evaluated before the phrase and again after it. */
export function canaryUploadProblems(d: CanaryDeps, s: Scope, approvalId: string): string[] {
  const out: string[] = [];
  const b = d.authority.keyId ? getCanaryBinding(d.db, s, approvalId, d.authority.keyId) : null;
  if (!b) return ['CANARY_BINDING_MISSING'];
  const manifest = canaryManifest(s, b);
  out.push(...canaryBindingProblems(d.db, d.authority, d.clock, s, { approvalId, masterSha256: b.artifactSha256, masterBytes: b.artifactBytes, rightsDigest: b.assetRightsDigest, rightsStatus: b.rightsStatus, manifest }));
  out.push(...humanPlaybackProblems(d.authority, s, getHumanPlayback(d.db, s, b.artifactSha256, d.authority.keyId), b.artifactSha256));
  try {
    const h = getHostState(d.db);
    if (h.emergencyStop) out.push('EMERGENCY_STOP');
    if (h.globalPause) out.push('PAUSED');
  } catch {
    out.push('HOST_STATE_UNAVAILABLE');
  }
  if (!/^UC[A-Za-z0-9_-]{22}$/.test(d.connectedChannelId)) out.push('YOUTUBE_NOT_CONNECTED');
  out.push(...new YouTubeAdapter().validate(manifest.destinations[0]!.meta, manifest.master).map((p) => `INVALID_METADATA:${p}`));
  try {
    d.spool.refFor(b.artifactSha256, b.artifactBytes);
  } catch (e) {
    out.push(`SPOOL_INVALID:${(e as Error).message}`.slice(0, 120));
  }
  return [...new Set(out)];
}

/** yt-canary-upload. Returns the process exit code. */
export async function runCanaryUpload(d: CanaryDeps, s: Scope, approvalId: string): Promise<number> {
  const S = 'yt-canary-upload';
  const fail = (reason: string, extra: Record<string, unknown> = {}) => {
    d.out({ ok: false, step: S, reason: reason.slice(0, 240), ...extra });
    return 1;
  };
  const next = nextCanaryAttempt(d.db, s, approvalId);
  if ('refused' in next) return fail(next.refused);
  const attempt = next.attempt;
  const p1 = canaryUploadProblems(d, s, approvalId);
  if (p1.length) return fail('GATE_BLOCKED', { problems: p1 });
  const b = getCanaryBinding(d.db, s, approvalId, d.authority.keyId!)!;
  const manifest = canaryManifest(s, b);
  const meta = manifest.destinations[0]!.meta;
  const metaDigest = manifest.destinations[0]!.metaDigest;
  const adapter = new YouTubeAdapter();
  const marker = canaryMarker(approvalId, attempt);
  const ctx: PublishContext = { accountId: 'oauth', destinationExternalId: d.connectedChannelId, credentialRef: d.credentialRef, marker, spool: d.spool.refFor(b.artifactSha256, b.artifactBytes) };
  // identity readback (read-only) BEFORE the owner is asked: the token must still belong to the connected channel
  const id = adapter.identity(d.transport, ctx);
  if (id.kind !== 'IDENTITY') return fail(`ACCOUNT_IDENTITY_UNVERIFIED:${id.kind}:${'reason' in id ? id.reason : ''}`);
  if (id.externalId !== d.connectedChannelId) return fail('WRONG_ACCOUNT_IDENTITY', { connected: d.connectedChannelId, tokenChannel: id.externalId });
  const nonce = (d.nonce ?? (() => randomBytes(4).toString('hex')))();
  const phrase = `UPLOAD ${approvalId} ${b.artifactSha256.slice(0, 16)} ${d.connectedChannelId} ${metaDigest.slice(0, 12)} a${attempt} ${nonce}`;
  d.out({
    step: 'authorize',
    subject: {
      destination: 'YouTube (one upload, nothing else)', channelId: d.connectedChannelId, approvalId, attempt,
      video: { sha256: b.artifactSha256, bytes: b.artifactBytes, durationSec: CANARY_MASTER.durationSec },
      metadata: { title: meta.platform === 'youtube' ? meta.title : '', description: meta.platform === 'youtube' ? meta.description : '', tags: meta.platform === 'youtube' ? meta.tags : [], categoryId: meta.platform === 'youtube' ? meta.categoryId : '', privacyStatus: 'private', publishAt: null, containsSyntheticMedia: false, selfDeclaredMadeForKids: false, hasPaidProductPlacement: false },
      metadataDigest: metaDigest, maxUploads: 1, costUsd: 0, retry: 'NEVER (an unknown result is HELD for you)',
    },
    typeExactly: phrase,
  });
  if ((await d.readLine()).trim() !== phrase) return fail('OWNER_CONFIRMATION_MISMATCH', { consumed: false });
  // final gate after the phrase (time passed), then consume BEFORE the first write
  const p2 = canaryUploadProblems(d, s, approvalId);
  const again = nextCanaryAttempt(d.db, s, approvalId);
  if (p2.length || !('attempt' in again) || again.attempt !== attempt) return fail('GATE_BLOCKED_AFTER_CONFIRMATION', { problems: p2, consumed: false });
  // review P2-a: a fresh token for the upload, and the identity checked again with it
  if (d.freshenToken) {
    const tp = await d.freshenToken();
    if (tp) return fail(`TOKEN_REFRESH_FAILED:${tp}`, { consumed: false });
    const id2 = adapter.identity(d.transport, ctx);
    if (id2.kind !== 'IDENTITY' || id2.externalId !== d.connectedChannelId) return fail('ACCOUNT_IDENTITY_CHANGED_AFTER_CONFIRMATION', { consumed: false });
  }
  // review P1 (extra guard): before a later attempt, an earlier attempt's video must not exist under its marker
  for (let a = 1; a < attempt; a++) {
    const found = adapter.findByMarker(d.transport, { ...ctx, marker: canaryMarker(approvalId, a) });
    if (!Array.isArray(found) || found.some((x) => x.kind !== 'REMOTE')) return fail(`EARLIER_ATTEMPT_UNVERIFIABLE:a${a}`, { consumed: false });
    if (found.length) return fail(`EARLIER_ATTEMPT_VIDEO_EXISTS:a${a}`, { consumed: false, remoteIds: found.map((x) => (x.kind === 'REMOTE' ? x.remoteId : '')) });
  }
  const prep = adapter.prepare(meta, ctx);
  if ('kind' in prep) return fail(`PREPARE_${prep.kind}:${prep.reason}`, { consumed: false });
  // review P2-b: the spool handle is opened and verified BEFORE the attempt is consumed (a bad spool consumes nothing)
  let handle: ReturnType<PublisherSpool['openForSend']>;
  try {
    handle = d.spool.openForSend(ctx.spool);
  } catch (e) {
    return fail(`SPOOL_INVALID:${(e as Error).message}`.slice(0, 160), { consumed: false });
  }
  let result: CanaryResult;
  try {
    try {
      receipt(d, s, startKey(s, approvalId, attempt), 'CANARY_UPLOAD_START', { approvalId, attempt, marker, channelId: d.connectedChannelId, metadataDigest: metaDigest, artifactSha256: b.artifactSha256, ownerPhraseNonce: nonce });
    } catch (e) {
      return fail(/UNIQUE/i.test(String((e as Error).message)) ? 'ATTEMPT_ALREADY_STARTED' : `START_RECEIPT_FAILED:${(e as Error).message}`, { consumed: false });
    }
    d.out({ step: S, state: 'UPLOADING', attempt, note: 'do not close this window; about 1 minute for 9 MB' });
    // what reached the network so far, from the adapter's own journal events (written before each step happens)
    let initSent = false;
    let sessionOpened = false;
    const j = journal(d, s, approvalId, attempt);
    const track = (e: SendJournalEvent) => {
      j(e);
      if (e.kind === 'INIT_SENT') initSent = true;
      if (e.kind === 'SESSION_OPENED') sessionOpened = true;
    };
    try {
      const r = adapter.initiate(d.transport, prep, { ...ctx, upload: handle, journal: track });
      if (r.kind === 'ACCEPTED') result = { outcome: 'UPLOADED', remoteId: r.remoteId, readback: { unavailable: 'pending' } };
      else if (r.kind === 'AMBIGUOUS') result = { outcome: 'HELD', reason: r.reason, remoteId: r.remoteId ?? null };
      // review P1: once an upload session exists, any non-accepted result (401/403 on the PUT included) is HELD, never
      // "not uploaded"; only a refusal of the init request itself is definite
      else if (sessionOpened) result = { outcome: 'HELD', reason: `AFTER_SESSION:${r.kind}:${'reason' in r ? r.reason : ''}`, remoteId: null };
      else result = { outcome: 'NOT_UPLOADED', reason: `${r.kind}:${'reason' in r ? r.reason : ''}` };
    } catch (e) {
      // nothing was sent if the init was never journaled; otherwise the outcome is unknown
      const why = `EXCEPTION:${(e as Error).message}`.slice(0, 160);
      result = initSent ? { outcome: 'HELD', reason: why, remoteId: null } : { outcome: 'NOT_UPLOADED', reason: why };
    }
  } finally {
    handle.close();
  }
  // CP-E owner run 2: YouTube completed the PUT with 200 (not the documented 201) and a video id. The adapter keeps that
  // AMBIGUOUS; here it is settled by evidence: the id read back on the connected channel, carrying THIS attempt's marker
  // tag and not failed, is a verified upload. Anything less stays HELD.
  if (result.outcome === 'HELD' && result.remoteId) {
    const rb = adapter.status(d.transport, result.remoteId, ctx);
    if (readbackProvesUpload(rb, marker)) {
      result = { outcome: 'UPLOADED', remoteId: result.remoteId, readback: { status: rb.status, privacy: rb.privacy, marker: rb.marker }, verifiedBy: 'readback', adapterReason: result.reason };
    }
  } else if (result.outcome === 'UPLOADED') {
    const rb = adapter.status(d.transport, result.remoteId, ctx);
    result = { ...result, readback: rb.kind === 'REMOTE' ? { status: rb.status, privacy: rb.privacy, marker: rb.marker } : { unavailable: `${rb.kind}:${'reason' in rb ? rb.reason : ''}` } };
  }
  receipt(d, s, resultKey(s, approvalId, attempt), 'CANARY_UPLOAD_RESULT', result);
  // review P3: "ok" only when the readback actually confirmed private
  const confirmed = result.outcome === 'UPLOADED' && 'privacy' in result.readback && result.readback.privacy === 'private';
  const notPrivate = result.outcome === 'UPLOADED' && 'privacy' in result.readback && result.readback.privacy !== 'private';
  d.out({
    ok: confirmed, step: S, attempt, ...result,
    ...(notPrivate ? { alert: 'READBACK_PRIVACY_NOT_PRIVATE: check YouTube Studio now' } : {}),
    ...(result.outcome === 'UPLOADED' && !confirmed && !notPrivate ? { note: 'uploaded; privacy not read back yet: run yt-canary-status' } : {}),
    next: result.outcome === 'NOT_UPLOADED' ? 'nothing was uploaded; report the reason (a new attempt needs a new phrase)' : `Invoke-Pub yt-canary-status ${s.ws} ${s.ch} ${approvalId}`,
  });
  return confirmed ? 0 : 1;
}

/** yt-canary-status: read-only. Reads the uploaded video back by id; for a HELD attempt without id, searches the marker tag. */
/** A read-back that proves THIS attempt's upload exists: found by id, our marker tag on it, and not a failed upload. */
function readbackProvesUpload(rb: ReturnType<YouTubeAdapter['status']>, marker: string): rb is Extract<ReturnType<YouTubeAdapter['status']>, { kind: 'REMOTE' }> {
  return rb.kind === 'REMOTE' && rb.status !== 'NOT_FOUND' && rb.status !== 'FAILED' && rb.marker === marker;
}

export function runCanaryStatus(d: Omit<CanaryDeps, 'readLine'>, s: Scope, approvalId: string): number {
  const S = 'yt-canary-status';
  const all = canaryAttempts(d.db, s, approvalId);
  const last = all.at(-1);
  if (!last) {
    d.out({ ok: true, step: S, state: 'NO_ATTEMPT' });
    return 0;
  }
  const adapter = new YouTubeAdapter();
  const ctx = (marker: string): PublishContext => ({ accountId: 'oauth', destinationExternalId: d.connectedChannelId, credentialRef: d.credentialRef, marker, spool: { path: '', sha256: '0'.repeat(64), bytes: 1 } });
  const marker = canaryMarker(approvalId, last.attempt);
  // review P3: a token of another channel gives a clear error instead of a misleading "not found"
  const id = adapter.identity(d.transport, ctx(marker));
  if (id.kind !== 'IDENTITY' || id.externalId !== d.connectedChannelId) {
    d.out({ ok: false, step: S, attempt: last.attempt, reason: id.kind === 'IDENTITY' ? 'WRONG_ACCOUNT_IDENTITY' : `ACCOUNT_IDENTITY_UNVERIFIED:${id.kind}` });
    return 1;
  }
  let remoteId = last.reconciled?.remoteId ?? (last.result && last.result.outcome !== 'NOT_UPLOADED' ? last.result.remoteId : null);
  if (last.result?.outcome === 'NOT_UPLOADED') {
    d.out({ ok: true, step: S, attempt: last.attempt, state: 'NOT_UPLOADED', reason: last.result.reason });
    return 0;
  }
  let reconciledByMarker = false;
  if (!remoteId) {
    const found = adapter.findByMarker(d.transport, ctx(marker));
    if (!Array.isArray(found)) {
      d.out({ ok: false, step: S, attempt: last.attempt, state: 'HELD', reason: `MARKER_SEARCH_UNSUPPORTED:${found.reason}` });
      return 1;
    }
    const hits = found.filter((f): f is Extract<typeof f, { kind: 'REMOTE' }> => f.kind === 'REMOTE');
    if (found.some((f) => f.kind !== 'REMOTE')) {
      d.out({ ok: false, step: S, attempt: last.attempt, state: 'HELD', reason: 'MARKER_SEARCH_FAILED (try again later)' });
      return 1;
    }
    if (hits.length === 0) {
      d.out({ ok: false, step: S, attempt: last.attempt, state: 'HELD', reason: 'NOT_FOUND_YET: an upload may still appear; check YouTube Studio. No retry is made.' });
      return 1;
    }
    if (hits.length > 1) {
      d.out({ ok: false, step: S, attempt: last.attempt, state: 'HELD', reason: 'MULTIPLE_VIDEOS_WITH_MARKER', remoteIds: hits.map((h) => h.remoteId) });
      return 1;
    }
    remoteId = hits[0]!.remoteId;
    if (!last.reconciled) reconciledByMarker = true;
    if (!last.reconciled) receipt(d as CanaryDeps, s, reconcileKey(s, approvalId, last.attempt), 'CANARY_UPLOAD_RECONCILED', { remoteId, by: 'marker' });
  }
  const rb = adapter.status(d.transport, remoteId, ctx(marker));
  if (rb.kind !== 'REMOTE') {
    d.out({ ok: false, step: S, attempt: last.attempt, remoteId, reason: `READBACK_FAILED:${rb.kind}:${'reason' in rb ? rb.reason : ''}` });
    return 1;
  }
  // a HELD attempt whose id now reads back with this attempt's marker is closed with a RECONCILED receipt (once)
  let reconciledNow = false;
  if (!last.reconciled && !reconciledByMarker && last.result?.outcome === 'HELD' && readbackProvesUpload(rb, marker)) {
    receipt(d as CanaryDeps, s, reconcileKey(s, approvalId, last.attempt), 'CANARY_UPLOAD_RECONCILED', { remoteId, by: 'id-readback', heldReason: last.result.reason });
    reconciledNow = true;
  }
  const privacyOk = rb.privacy === 'private';
  d.out({ ok: rb.status !== 'NOT_FOUND' && privacyOk, step: S, attempt: last.attempt, remoteId, status: rb.status, privacy: rb.privacy, markerMatches: rb.marker === marker, ...(reconciledNow ? { reconciled: 'HELD attempt closed by id readback' } : {}), ...('detail' in rb && rb.detail ? { detail: rb.detail } : {}), ...(privacyOk ? {} : { alert: 'NOT_PRIVATE: check YouTube Studio now' }), studio: `https://studio.youtube.com/video/${remoteId}/edit` });
  return rb.status !== 'NOT_FOUND' && privacyOk ? 0 : 1;
}

/**
 * A6 S1: the video ids this publisher scope has PROVEN it uploaded (an UPLOADED result or a RECONCILED receipt). Used
 * only to pick which of our own videos the analytics sync reads retention for. Never a video of another channel.
 */
export function ownUploadedVideoIds(db: Db, s: Scope): string[] {
  const rows = db.all<{ k: string; b: string }>(`SELECT kind AS k, body_json AS b FROM receipts WHERE workspace_id = ? AND channel_id = ? AND kind IN ('CANARY_UPLOAD_RESULT','CANARY_UPLOAD_RECONCILED') ORDER BY created_at`, [s.ws, s.ch]);
  const out: string[] = [];
  for (const r of rows) {
    let b: { outcome?: unknown; remoteId?: unknown };
    try {
      b = JSON.parse(r.b) as typeof b;
    } catch {
      continue;
    }
    const ok = r.k === 'CANARY_UPLOAD_RECONCILED' || b.outcome === 'UPLOADED';
    if (ok && typeof b.remoteId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(b.remoteId) && !out.includes(b.remoteId)) out.push(b.remoteId);
  }
  return out;
}
