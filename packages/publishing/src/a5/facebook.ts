import {
  A5FacebookMetaSchema,
  digest,
  type A5DestinationMeta,
  type AdapterResult,
  type CapabilityRecord,
  type MasterRef,
  type PreparedPublish,
  type PublishContext,
  type PublisherAdapter,
  type PublishTransport,
  type TransportRequest,
  type TransportResult,
} from '@wr/contracts';
import { capabilitiesFor, ENDPOINTS, fillQuery, fillTemplate, GUARDS, isObj, LIMITS, normalizeInstant, retryAfterMs } from './capabilities.ts';
import { CANCEL_UNSUPPORTED_REASON } from './youtube.ts';

/**
 * Facebook Page Reels adapter (Graph API; pure over an injected PublishTransport). Three phases: start -> upload -> finish.
 * The start phase returns `video_id`, the EARLY remote id: anything that goes wrong after start is AMBIGUOUS carrying it,
 * because an object exists remotely. A local marker cannot be proven on a reel, so findByMarker is UNSUPPORTED.
 */
type Resp = Extract<TransportResult, { kind: 'RESPONSE' }>;
const VIDEO_ID_PLACEHOLDER = '{video-id}';

function graphError(body: unknown): { code: number | null; message: string } {
  if (!isObj(body) || !isObj(body['error'])) return { code: null, message: 'unknown' };
  const e = body['error'];
  return { code: typeof e['code'] === 'number' ? e['code'] : null, message: typeof e['type'] === 'string' ? e['type'] : 'GraphError' };
}

export function classifyFacebookError(res: Resp): AdapterResult {
  const { code, message } = graphError(res.body);
  const tag = `HTTP_${res.status}:${code ?? '-'}:${message}`;
  if (res.status === 401 || code === 190 || code === 102) return { kind: 'AUTH_REQUIRED', reason: tag };
  if (code === 4 || code === 17 || code === 32 || code === 613 || res.status === 429) return { kind: 'RETRYABLE', reason: `RATE_LIMITED:${tag}`, retryAfterMs: retryAfterMs(res.headers) };
  if (res.status === 403 || code === 10 || (code !== null && code >= 200 && code <= 299)) return { kind: 'AUTH_REQUIRED', reason: `PERMISSION:${tag}` };
  if (res.status >= 500) return { kind: 'RETRYABLE', reason: tag, retryAfterMs: retryAfterMs(res.headers) };
  return { kind: 'BLOCKED', reason: tag };
}

function readFailure(r: TransportResult): AdapterResult | null {
  if (r.kind === 'NOT_SENT') return { kind: 'RETRYABLE', reason: `READ_NOT_SENT:${r.reason}`, retryAfterMs: null };
  if (r.kind === 'AMBIGUOUS') return { kind: 'RETRYABLE', reason: `READ_AMBIGUOUS:${r.reason}`, retryAfterMs: null };
  if (r.status < 200 || r.status > 299) return classifyFacebookError(r);
  return null;
}

/** Map a `GET /{video-id}?fields=status,...` body to a REMOTE readback. */
export function mapFacebookStatus(remoteId: string, body: Record<string, unknown>): Extract<AdapterResult, { kind: 'REMOTE' }> {
  const st = isObj(body['status']) ? body['status'] : {};
  const phase = (k: string) => (isObj(st[k]) ? (st[k] as Record<string, unknown>) : {});
  const videoStatus = typeof st['video_status'] === 'string' ? st['video_status'] : null;
  const up = phase('uploading_phase');
  const pr = phase('processing_phase');
  const pub = phase('publishing_phase');
  const publishStatus = typeof pub['publish_status'] === 'string' ? pub['publish_status'] : null;
  const publishTime = pub['publish_time'] === undefined || pub['publish_time'] === null ? null : normalizeInstant(pub['publish_time']);
  const base = { kind: 'REMOTE' as const, remoteId, marker: null };
  const detail = `video_status=${videoStatus ?? '-'};publish_status=${publishStatus ?? '-'}`;
  if (videoStatus === 'error' || videoStatus === 'upload_failed' || videoStatus === 'expired' || up['status'] === 'error' || pr['status'] === 'error' || pub['status'] === 'error' || publishStatus === 'error') {
    return { ...base, status: 'FAILED', scheduledForUtc: null, privacy: null, detail };
  }
  if (publishStatus === 'published') return { ...base, status: 'PUBLISHED', scheduledForUtc: null, privacy: 'public', detail };
  if (publishStatus === 'scheduled') return { ...base, status: 'SCHEDULED', scheduledForUtc: publishTime, privacy: null, detail: publishTime === null ? `${detail};NO_PUBLISH_TIME` : detail };
  if (videoStatus === 'uploading' || videoStatus === 'upload_complete' || videoStatus === 'processing' || pr['status'] === 'in_progress' || (up['status'] !== undefined && up['status'] !== 'complete')) {
    return { ...base, status: 'PROCESSING', scheduledForUtc: null, privacy: null, detail };
  }
  if (videoStatus === 'ready') return { ...base, status: 'PRIVATE', scheduledForUtc: null, privacy: null, detail };
  return { ...base, status: 'PROCESSING', scheduledForUtc: null, privacy: null, detail: `UNMAPPED;${detail}` };
}

function asFacebook(meta: A5DestinationMeta): { ok: true; meta: Extract<A5DestinationMeta, { platform: 'facebook' }> } | { ok: false; reason: string } {
  if (meta.platform !== 'facebook') return { ok: false, reason: 'WRONG_PLATFORM' };
  const p = A5FacebookMetaSchema.safeParse(meta);
  return p.success ? { ok: true, meta: p.data } : { ok: false, reason: 'SCHEMA_INVALID:facebook' };
}

/** Deep-replace the video-id placeholder in strings of a request (body/query/url). */
function withVideoId<T>(v: T, id: string): T {
  if (typeof v === 'string') return v.split(VIDEO_ID_PLACEHOLDER).join(id) as T;
  if (Array.isArray(v)) return v.map((x) => withVideoId(x, id)) as T;
  if (isObj(v)) {
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v)) o[k] = withVideoId(v[k], id);
    return o as T;
  }
  return v;
}

export class FacebookAdapter implements PublisherAdapter {
  readonly platform = 'facebook' as const;
  private readonly v: string;
  constructor(opts: { graphVersion?: string } = {}) {
    this.v = opts.graphVersion ?? LIMITS.facebook.graphVersion;
  }

  capabilities(): CapabilityRecord[] {
    return capabilitiesFor('facebook');
  }

  validate(meta: A5DestinationMeta, master: MasterRef): string[] {
    const m = asFacebook(meta);
    if (!m.ok) return [m.reason];
    const out: string[] = [];
    if (master.durationSec < LIMITS.facebook.minDurationSec) out.push('DURATION_TOO_SHORT:facebook');
    if (master.durationSec > LIMITS.facebook.maxDurationSec) out.push('DURATION_TOO_LONG:facebook');
    const [aw, ah] = LIMITS.facebook.aspect.split(':').map(Number) as [number, number];
    if (Math.abs(master.width / master.height - aw / ah) > GUARDS.aspectTolerance) out.push('ASPECT_NOT_9_16:facebook');
    if (master.width < LIMITS.facebook.minWidth) out.push('RESOLUTION_TOO_LOW:facebook');
    if (m.meta.description.length > LIMITS.facebook.descriptionMaxChars) out.push('DESCRIPTION_TOO_LONG:facebook');
    return out;
  }

  prepare(meta: A5DestinationMeta, ctx: PublishContext): PreparedPublish | { kind: 'BLOCKED'; reason: string } {
    const m = asFacebook(meta);
    if (!m.ok) return { kind: 'BLOCKED', reason: m.reason };
    const f = m.meta;
    if (f.pageId !== ctx.destinationExternalId) return { kind: 'BLOCKED', reason: 'PAGE_ID_MISMATCH' };
    const ep = ENDPOINTS.facebook;
    const vars = { v: this.v, 'page-id': f.pageId };
    const start: TransportRequest = { method: ep.start.method, op: ep.start.op, url: fillTemplate(ep.start.url, vars), body: { upload_phase: 'start' } };
    const upload: TransportRequest = {
      method: ep.upload.method,
      op: ep.upload.op,
      url: fillTemplate(ep.upload.url, vars),
      // Graph expects offset/file_size as HTTP headers; the contract has no headers field, so a live transport maps these.
      body: { offset: 0, file_size: ctx.spool.bytes },
      file: { spoolPath: ctx.spool.path, sha256: ctx.spool.sha256, bytes: ctx.spool.bytes },
    };
    const scheduled = f.scheduledPublishTimeUtc;
    const finish: TransportRequest = {
      method: ep.finish.method,
      op: ep.finish.op,
      url: fillTemplate(ep.finish.url, vars),
      body: {
        upload_phase: 'finish',
        video_id: VIDEO_ID_PLACEHOLDER,
        video_state: scheduled === null ? 'PUBLISHED' : 'SCHEDULED',
        ...(scheduled === null ? {} : { scheduled_publish_time: String(Math.floor(Date.parse(scheduled) / 1000)) }),
        description: f.description,
      },
    };
    const requests = [start, upload, finish];
    // Marker is not searchable on Facebook: it is recorded locally only (reconcile uses the early video_id).
    return { platform: 'facebook', requests, requestDigest: digest(requests), marker: ctx.marker };
  }

  identity(t: PublishTransport, ctx: PublishContext): AdapterResult | { kind: 'IDENTITY'; externalId: string } {
    const ep = ENDPOINTS.facebook.identity;
    const r = t.send({ method: ep.method, op: ep.op, url: fillTemplate(ep.url, { v: this.v, 'page-id': ctx.destinationExternalId }), query: fillQuery(ep.query, {}) }, { credentialRef: ctx.credentialRef });
    const f = readFailure(r);
    if (f) return f;
    const body = (r as Resp).body;
    if (!isObj(body) || typeof body['id'] !== 'string') return { kind: 'BLOCKED', reason: 'NO_PAGE' };
    return { kind: 'IDENTITY', externalId: body['id'] };
  }

  initiate(t: PublishTransport, p: PreparedPublish, ctx: PublishContext): AdapterResult {
    if (p.platform !== 'facebook' || p.requests.length !== 3) return { kind: 'BLOCKED', reason: 'PREPARED_SHAPE_INVALID' };
    if (p.requestDigest !== digest(p.requests)) return { kind: 'BLOCKED', reason: 'PREPARED_DIGEST_MISMATCH' };
    if (p.marker !== ctx.marker) return { kind: 'BLOCKED', reason: 'MARKER_MISMATCH' };
    const [startReq, uploadReq, finishReq] = p.requests as [TransportRequest, TransportRequest, TransportRequest];
    const c = { credentialRef: ctx.credentialRef };
    const s = t.send(startReq, c);
    if (s.kind === 'NOT_SENT') return { kind: 'RETRYABLE', reason: `START_NOT_SENT:${s.reason}`, retryAfterMs: null };
    if (s.kind === 'AMBIGUOUS') return { kind: 'AMBIGUOUS', reason: `START_AMBIGUOUS:${s.reason}` };
    if (s.status < 200 || s.status > 299) return classifyFacebookError(s);
    const videoId = isObj(s.body) && typeof s.body['video_id'] === 'string' ? s.body['video_id'] : null;
    if (!videoId) return { kind: 'AMBIGUOUS', reason: 'START_OK_WITHOUT_VIDEO_ID' };
    // From here an object exists remotely: every failure is AMBIGUOUS carrying the early video_id.
    const amb = (reason: string): AdapterResult => ({ kind: 'AMBIGUOUS', reason, remoteId: videoId });
    const returned = isObj(s.body) && typeof s.body['upload_url'] === 'string' && s.body['upload_url'].startsWith('https://rupload.facebook.com/') ? s.body['upload_url'] : null;
    const upReq = withVideoId(uploadReq, videoId);
    const u = t.send(returned ? { ...upReq, url: returned } : upReq, ctx.upload ? { ...c, upload: ctx.upload } : c);
    if (u.kind !== 'RESPONSE') return amb(`UPLOAD_${u.kind}:${u.reason}`);
    if (u.status < 200 || u.status > 299 || !(isObj(u.body) && u.body['success'] === true)) return amb(`UPLOAD_HTTP_${u.status}`);
    const fz = t.send(withVideoId(finishReq, videoId), c);
    if (fz.kind !== 'RESPONSE') return amb(`FINISH_${fz.kind}:${fz.reason}`);
    if (fz.status < 200 || fz.status > 299 || !(isObj(fz.body) && fz.body['success'] === true)) return amb(`FINISH_HTTP_${fz.status}`);
    return { kind: 'ACCEPTED', remoteId: videoId };
  }

  status(t: PublishTransport, remoteId: string, ctx: PublishContext): AdapterResult {
    const ep = ENDPOINTS.facebook.status;
    const r = t.send({ method: ep.method, op: ep.op, url: fillTemplate(ep.url, { v: this.v, 'video-id': remoteId }), query: fillQuery(ep.query, {}) }, { credentialRef: ctx.credentialRef });
    if (r.kind === 'RESPONSE' && (r.status === 404 || (r.status === 400 && graphError(r.body).code === 100))) {
      return { kind: 'REMOTE', remoteId, status: 'NOT_FOUND', scheduledForUtc: null, privacy: null, marker: null };
    }
    const f = readFailure(r);
    if (f) return f;
    const body = (r as Resp).body;
    return mapFacebookStatus(remoteId, isObj(body) ? body : {});
  }

  findByMarker(_t: PublishTransport, _ctx: PublishContext): { kind: 'UNSUPPORTED'; reason: string } {
    return { kind: 'UNSUPPORTED', reason: 'marker not searchable on Facebook reels; reconcile with the early video_id' };
  }

  cancel(_t: PublishTransport, _remoteId: string, _ctx: PublishContext): AdapterResult {
    return { kind: 'UNSUPPORTED', reason: CANCEL_UNSUPPORTED_REASON };
  }
}
