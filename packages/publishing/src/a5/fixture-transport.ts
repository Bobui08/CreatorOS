import { sha256Hex, type PublishTransport, type TransportCtx, type TransportRequest, type TransportResult } from '@wr/contracts';
import { SyncLiveTransport } from './live/sync-transport.ts';
import { ENDPOINTS, isObj, normalizeInstant } from './capabilities.ts';

/**
 * FIXTURE transport (no network, ever). Scripted responses are queued per `op`; each send pops the next one. With a
 * FixtureRemote attached, ops without a scripted entry are served by the in-memory remote, and a scripted
 * `{ effect: 'REMOTE', respond }` entry lets the remote apply the effect but returns `respond` to the caller
 * (e.g. "created, then the connection dropped" = AMBIGUOUS after effect). Deterministic: ids from seed + counter.
 */
export type FixtureStep = TransportResult | { effect: 'REMOTE'; respond?: TransportResult };
export interface RecordedRequest {
  op: string;
  method: TransportRequest['method'];
  url: string;
  query: Record<string, string> | null;
  body: unknown;
  file: TransportRequest['file'] | null;
  /** The credential REFERENCE passed by the caller (never a secret value). */
  credentialRef: string;
  /** A5.R1 CR-A5-08: what was actually streamed from the verified handle (null when no handle was passed). */
  streamed: { sha256: string; bytes: number; hashMatches: boolean } | null;
}

const SECRET_LIKE = /\s|^(?:bearer|basic)\b|^ya29\.|^EAA|^sk-|^ghp_|^gho_|^xox[abp]-/i;
const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

/** Instances actually constructed as FixtureTransport (review P2-1: a self-declared kind:'fixture' is not trusted). */
const FIXTURE_TRANSPORTS = new WeakSet<object>();
export function isFixtureTransport(t: unknown): boolean {
  return typeof t === 'object' && t !== null && FIXTURE_TRANSPORTS.has(t);
}
export class FixtureTransport implements PublishTransport {
  readonly kind = 'fixture' as const;
  readonly recorded: RecordedRequest[] = [];
  private readonly queues = new Map<string, FixtureStep[]>();
  private readonly remote: FixtureRemote | null;

  constructor(opts: { scripts?: Record<string, FixtureStep[]>; remote?: FixtureRemote } = {}) {
    this.remote = opts.remote ?? null;
    FIXTURE_TRANSPORTS.add(this);
    for (const [op, steps] of Object.entries(opts.scripts ?? {})) this.queues.set(op, steps.map((s) => clone(s)));
  }

  /** Append scripted steps for an op. */
  script(op: string, ...steps: FixtureStep[]): this {
    const q = this.queues.get(op) ?? [];
    q.push(...steps.map((s) => clone(s)));
    this.queues.set(op, q);
    return this;
  }

  pending(op: string): number {
    return this.queues.get(op)?.length ?? 0;
  }

  calls(op?: string): RecordedRequest[] {
    return op === undefined ? this.recorded : this.recorded.filter((r) => r.op === op);
  }

  send(req: TransportRequest, ctx: TransportCtx): TransportResult {
    if (typeof ctx.credentialRef !== 'string' || ctx.credentialRef.length === 0 || ctx.credentialRef.length > 128 || SECRET_LIKE.test(ctx.credentialRef)) {
      throw new Error('FIXTURE_SECRET_REJECTED: credentialRef must be a reference, not a secret');
    }
    this.recorded.push({
      op: req.op,
      method: req.method,
      url: req.url,
      query: req.query ? { ...req.query } : null,
      body: clone(req.body) ?? null,
      file: req.file ? { ...req.file } : null,
      credentialRef: ctx.credentialRef,
      streamed: null,
    });
    // CR-A5-08: stream the verified handle (hash-while-send) exactly like a live transport would. A mismatch after the
    // bytes left is AMBIGUOUS: the remote may have accepted them, so it is never retried.
    let postSend: TransportResult | null = null;
    if (req.file && ctx.upload) {
      if (ctx.upload.sha256 !== req.file.sha256 || ctx.upload.bytes !== req.file.bytes) throw new Error('FIXTURE_UPLOAD_HANDLE_MISMATCH: handle is for other bytes');
      for (const c of ctx.upload.chunks()) void c;
      const got = ctx.upload.result();
      const hashMatches = got.sha256 === req.file.sha256 && got.bytes === req.file.bytes;
      this.recorded[this.recorded.length - 1]!.streamed = { ...got, hashMatches };
      if (!hashMatches) postSend = { kind: 'AMBIGUOUS', reason: 'POST_SEND_HASH_MISMATCH: streamed bytes differ from the approved sha256' };
    }
    const q = this.queues.get(req.op);
    const step = q && q.length > 0 ? q.shift() : undefined;
    if (postSend) {
      if (step === undefined ? this.remote : step && 'effect' in step) this.remote?.handle(clone(req));
      return postSend;
    }
    if (step === undefined) {
      if (this.remote) return this.remote.handle(clone(req));
      throw new Error(`FIXTURE_NO_SCRIPT: ${req.op}`);
    }
    if ('effect' in step) {
      if (!this.remote) throw new Error(`FIXTURE_NO_REMOTE: ${req.op}`);
      const real = this.remote.handle(clone(req));
      return clone(step.respond ?? real);
    }
    return clone(step);
  }
}

// ---------- documented-shape response builders (sanitized; no tokens, no real ids) ----------
export const ok = (body: unknown, headers: Record<string, string> = {}, status = 200): TransportResult => ({ kind: 'RESPONSE', status, headers, body });
export const httpError = (status: number, body: unknown = {}, headers: Record<string, string> = {}): TransportResult => ({ kind: 'RESPONSE', status, headers, body });
export const notSent = (reason = 'ECONNREFUSED before send'): TransportResult => ({ kind: 'NOT_SENT', reason });
export const ambiguous = (reason = 'timeout after send'): TransportResult => ({ kind: 'AMBIGUOUS', reason });
/** YouTube error envelope (`error.errors[0].reason`). */
export const ytError = (status: number, reason: string, headers: Record<string, string> = {}): TransportResult =>
  httpError(status, { error: { code: status, message: reason, errors: [{ domain: 'youtube.fixture', reason, message: reason }] } }, headers);
/** Graph error envelope. */
export const fbError = (status: number, code: number, type = 'OAuthException', headers: Record<string, string> = {}): TransportResult =>
  httpError(status, { error: { code, type, message: `fixture graph error ${code}` } }, headers);

export interface YtVideoInit {
  id: string;
  uploadStatus?: 'uploaded' | 'processed' | 'failed' | 'rejected' | 'deleted';
  processingStatus?: 'processing' | 'succeeded' | 'failed' | 'terminated';
  privacyStatus?: 'private' | 'unlisted' | 'public';
  publishAt?: string | null;
  tags?: string[];
  title?: string;
  failureReason?: string;
}
/** A videos#video resource (status, processingDetails, snippet). */
export function ytVideo(v: YtVideoInit): Record<string, unknown> {
  return {
    kind: 'youtube#video',
    id: v.id,
    snippet: { title: v.title ?? 'fixture', tags: [...(v.tags ?? [])] },
    status: {
      uploadStatus: v.uploadStatus ?? 'processed',
      privacyStatus: v.privacyStatus ?? 'private',
      ...(v.publishAt ? { publishAt: v.publishAt } : {}),
      ...(v.failureReason ? { failureReason: v.failureReason } : {}),
    },
    processingDetails: { processingStatus: v.processingStatus ?? 'succeeded' },
  };
}
export const ytList = (items: unknown[]): TransportResult => ok({ kind: 'youtube#videoListResponse', items });

export interface FbStatusInit {
  id: string;
  videoStatus: 'uploading' | 'upload_complete' | 'upload_failed' | 'processing' | 'ready' | 'error' | 'expired';
  uploading?: 'not_started' | 'in_progress' | 'complete' | 'error';
  processing?: 'not_started' | 'in_progress' | 'complete' | 'error';
  publishing?: 'not_started' | 'in_progress' | 'complete' | 'error';
  publishStatus?: 'draft' | 'scheduled' | 'published' | 'error';
  /** Unix seconds. */
  publishTime?: number;
  description?: string;
}
/** A `GET /{video-id}?fields=status,permalink_url,description` body. */
export function fbStatus(s: FbStatusInit): Record<string, unknown> {
  const publishing: Record<string, unknown> = { status: s.publishing ?? 'not_started' };
  if (s.publishStatus) publishing['publish_status'] = s.publishStatus;
  if (s.publishTime !== undefined) publishing['publish_time'] = s.publishTime;
  return {
    id: s.id,
    description: s.description ?? '',
    permalink_url: `/reel/${s.id}`,
    status: {
      video_status: s.videoStatus,
      uploading_phase: { status: s.uploading ?? 'complete' },
      processing_phase: { status: s.processing ?? 'complete' },
      publishing_phase: publishing,
    },
  };
}

// ---------- stateful in-memory remote ----------
interface YtObj {
  id: string;
  tags: string[];
  title: string;
  publishAt: string | null;
  createdMs: number;
  visibleMs: number;
  processedMs: number;
}
interface FbObj {
  id: string;
  pageId: string;
  phase: 'started' | 'uploaded' | 'finished';
  state: 'PUBLISHED' | 'SCHEDULED' | null;
  publishTime: number | null;
  description: string;
  createdMs: number;
  visibleMs: number;
  processedMs: number;
}

export interface FixtureRemoteOptions {
  seed?: string;
  /** Start of the fixture clock (ms). */
  startMs?: number;
  /** Objects become visible to reads only after this delay (delayed readback). */
  visibilityDelayMs?: number;
  /** Objects report processing until this delay elapses. */
  processingDelayMs?: number;
  youtubeChannelId?: string;
  facebookPageId?: string;
}

/** In-memory remote: YouTube videos created on a successful PUT, Facebook reels created on start. */
export class FixtureRemote {
  readonly youtube = new Map<string, YtObj>();
  readonly facebook = new Map<string, FbObj>();
  private readonly sessions = new Map<string, Record<string, unknown>>();
  private readonly seed: string;
  private counter = 0;
  private nowMs: number;
  private readonly visibilityDelayMs: number;
  private readonly processingDelayMs: number;
  readonly youtubeChannelId: string;
  readonly facebookPageId: string;

  constructor(opts: FixtureRemoteOptions = {}) {
    this.seed = opts.seed ?? 'fixture';
    this.nowMs = opts.startMs ?? Date.parse('2026-12-04T00:00:00Z');
    this.visibilityDelayMs = opts.visibilityDelayMs ?? 0;
    this.processingDelayMs = opts.processingDelayMs ?? 0;
    this.youtubeChannelId = opts.youtubeChannelId ?? 'UCfixture00000000000000';
    this.facebookPageId = opts.facebookPageId ?? '100000000000001';
  }

  now(): number {
    return this.nowMs;
  }
  advance(ms: number): void {
    this.nowMs += ms;
  }
  /** Count of remote objects (duplicate detection in tests). */
  objectCount(platform?: 'youtube' | 'facebook'): number {
    if (platform === 'youtube') return this.youtube.size;
    if (platform === 'facebook') return this.facebook.size;
    return this.youtube.size + this.facebook.size;
  }

  private nextHex(n: number): string {
    this.counter += 1;
    return sha256Hex(`${this.seed}:${this.counter}`).slice(0, n);
  }
  private nextNumericId(): string {
    const h = this.nextHex(12);
    return `1${BigInt(`0x${h}`).toString().padStart(15, '0').slice(0, 15)}`;
  }

  handle(req: TransportRequest): TransportResult {
    const yt = ENDPOINTS.youtube;
    const fb = ENDPOINTS.facebook;
    switch (req.op) {
      case yt.identity.op:
        return ok({ kind: 'youtube#channelListResponse', items: [{ kind: 'youtube#channel', id: this.youtubeChannelId }] });
      case yt.insert.op: {
        const sid = this.nextHex(16);
        const uri = `${yt.insert.url}?uploadType=resumable&upload_id=fx-${sid}`;
        this.sessions.set(uri, isObj(req.body) ? req.body : {});
        return ok(null, { location: uri });
      }
      case yt.upload.op: {
        const body = this.sessions.get(req.url);
        if (!body) return httpError(404, { error: { code: 404, message: 'session not found', errors: [{ reason: 'notFound' }] } });
        this.sessions.delete(req.url);
        const sn = isObj(body['snippet']) ? body['snippet'] : {};
        const st = isObj(body['status']) ? body['status'] : {};
        const id = this.nextHex(11);
        const o: YtObj = {
          id,
          tags: Array.isArray(sn['tags']) ? (sn['tags'] as unknown[]).filter((x): x is string => typeof x === 'string') : [],
          title: typeof sn['title'] === 'string' ? sn['title'] : '',
          publishAt: typeof st['publishAt'] === 'string' ? st['publishAt'] : null,
          createdMs: this.nowMs,
          visibleMs: this.nowMs + this.visibilityDelayMs,
          processedMs: this.nowMs + this.processingDelayMs,
        };
        this.youtube.set(id, o);
        // Final resumable PUT succeeds with 201 Created (guides/using_resumable_upload_protocol, read 2026-12-04).
        return ok(this.ytResource(o), {}, 201);
      }
      case yt.status.op: {
        const ids = (req.query?.['id'] ?? '').split(',').filter(Boolean);
        return ytList(ids.map((i) => this.youtube.get(i)).filter((o): o is YtObj => !!o && o.visibleMs <= this.nowMs).map((o) => this.ytResource(o)));
      }
      case yt.uploads.op: {
        const items = [...this.youtube.values()]
          .filter((o) => o.visibleMs <= this.nowMs)
          .sort((a, b) => b.createdMs - a.createdMs || (a.id < b.id ? -1 : 1))
          .map((o) => ({ kind: 'youtube#playlistItem', contentDetails: { videoId: o.id } }));
        return ok({ kind: 'youtube#playlistItemListResponse', items });
      }
      case fb.identity.op:
        return ok({ id: this.facebookPageId, name: 'Fixture Page' });
      case fb.start.op: {
        const id = this.nextNumericId();
        const pageId = /\/(\d+)\/video_reels$/.exec(req.url)?.[1] ?? '';
        this.facebook.set(id, { id, pageId, phase: 'started', state: null, publishTime: null, description: '', createdMs: this.nowMs, visibleMs: this.nowMs + this.visibilityDelayMs, processedMs: this.nowMs + this.processingDelayMs });
        return ok({ video_id: id, upload_url: `https://rupload.facebook.com/video-upload/fixture/${id}` });
      }
      case fb.upload.op: {
        const id = req.url.split('/').pop() ?? '';
        const o = this.facebook.get(id);
        if (!o) return fbError(400, 100, 'GraphMethodException');
        o.phase = 'uploaded';
        return ok({ success: true });
      }
      case fb.finish.op: {
        const b = isObj(req.body) ? req.body : {};
        const o = this.facebook.get(typeof b['video_id'] === 'string' ? b['video_id'] : '');
        if (!o || o.phase !== 'uploaded') return fbError(400, 100, 'GraphMethodException');
        o.phase = 'finished';
        o.state = b['video_state'] === 'SCHEDULED' ? 'SCHEDULED' : 'PUBLISHED';
        o.publishTime = typeof b['scheduled_publish_time'] === 'string' ? Number(b['scheduled_publish_time']) : null;
        o.description = typeof b['description'] === 'string' ? b['description'] : '';
        o.processedMs = Math.max(o.processedMs, this.nowMs + this.processingDelayMs);
        return ok({ success: true });
      }
      case fb.status.op: {
        const id = /\/(\d+)$/.exec(req.url)?.[1] ?? '';
        const o = this.facebook.get(id);
        if (!o || o.visibleMs > this.nowMs) return fbError(400, 100, 'GraphMethodException');
        return ok(this.fbBody(o));
      }
      default:
        throw new Error(`FIXTURE_REMOTE_UNKNOWN_OP: ${req.op}`);
    }
  }

  private ytResource(o: YtObj): Record<string, unknown> {
    const processing = this.nowMs < o.processedMs;
    const publishAtMs = o.publishAt ? Date.parse(o.publishAt) : null;
    const live = publishAtMs !== null && publishAtMs <= this.nowMs;
    return ytVideo({
      id: o.id,
      title: o.title,
      tags: o.tags,
      uploadStatus: processing ? 'uploaded' : 'processed',
      processingStatus: processing ? 'processing' : 'succeeded',
      privacyStatus: live ? 'public' : 'private',
      publishAt: live ? null : o.publishAt,
    });
  }

  private fbBody(o: FbObj): Record<string, unknown> {
    if (o.phase === 'started') return fbStatus({ id: o.id, videoStatus: 'uploading', uploading: 'in_progress', processing: 'not_started' });
    if (o.phase === 'uploaded') return fbStatus({ id: o.id, videoStatus: 'upload_complete', processing: 'not_started' });
    if (this.nowMs < o.processedMs) return fbStatus({ id: o.id, videoStatus: 'processing', processing: 'in_progress', description: o.description });
    if (o.state === 'SCHEDULED' && o.publishTime !== null && o.publishTime * 1000 > this.nowMs) {
      return fbStatus({ id: o.id, videoStatus: 'ready', publishing: 'not_started', publishStatus: 'scheduled', publishTime: o.publishTime, description: o.description });
    }
    return fbStatus({ id: o.id, videoStatus: 'ready', publishing: 'complete', publishStatus: 'published', ...(o.publishTime !== null ? { publishTime: o.publishTime } : {}), description: o.description });
  }
}

/** Convenience: an IsoInstant (no ms) n seconds after the remote clock. */
export function fixtureInstant(remote: FixtureRemote, plusSec: number): string {
  return normalizeInstant(new Date(remote.now() + plusSec * 1000).toISOString()) as string;
}

// ---------- CP-C S6: the real live executor over a fixture (no network) ----------
/**
 * A pinned FIXTURE transport whose requests go through the real live executor (`executeLive` in a worker: URL allowlist,
 * bearer header, streamed verified upload, bounded response parsing, AMBIGUOUS classification) and are answered by
 * `inner` (scripts and/or FixtureRemote). The live gate accepts it only because it is constructed here and pinned like
 * FixtureTransport; a SyncLiveTransport in live mode stays refused.
 */
export interface LiveExecutorFixture extends PublishTransport {
  readonly exchanges: { op: string; method: string; url: string; tokenMatches: boolean; contentType: string | null }[];
}
export function fixtureViaLiveExecutor(inner: FixtureTransport, tokenFor: (credentialRef: string) => string | null): LiveExecutorFixture {
  const exchanges: LiveExecutorFixture['exchanges'] = [];
  let currentRef = '';
  const t = new SyncLiveTransport({
    mode: 'fixture',
    tokenFor: (ref) => {
      currentRef = ref;
      return tokenFor(ref);
    },
    fixture: (req, h) => {
      const expected = tokenFor(currentRef);
      const tokenMatches = !!expected && sha256Hex(expected) === h.tokenSha256;
      exchanges.push({ op: req.op, method: h.method, url: h.url.replace(/upload_id=[^&]+/, 'upload_id=REDACTED'), tokenMatches, contentType: h.contentType });
      if (!tokenMatches) return { status: 401, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 401, errors: [{ reason: 'authError' }] } }) };
      const r = inner.send(req, { credentialRef: currentRef });
      if (r.kind === 'NOT_SENT') return { fail: 'NOT_SENT', reason: r.reason };
      if (r.kind === 'AMBIGUOUS') return { fail: 'AMBIGUOUS', reason: r.reason };
      return { status: r.status, headers: r.headers, body: r.body === undefined || r.body === null ? '' : JSON.stringify(r.body) };
    },
  });
  FIXTURE_TRANSPORTS.add(t);
  return Object.assign(t, { exchanges }) as unknown as LiveExecutorFixture;
}
