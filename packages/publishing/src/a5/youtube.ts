import {
  A5YouTubeMetaSchema,
  digest,
  sha256Hex,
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
import { capabilitiesFor, ENDPOINTS, fillQuery, header, isObj, LIMITS, normalizeInstant, retryAfterMs } from './capabilities.ts';
import { MARKER_TAG_LENGTH, youtubeTagsLength } from './metadata.ts';

/**
 * YouTube Data API v3 adapter (pure over an injected PublishTransport; never touches the network itself).
 * Upload = resumable init + one PUT. Remote delete/unschedule is never performed in A5.
 */
export const CANCEL_UNSUPPORTED_REASON = 'remote delete/unschedule is a destructive external effect; owner-only with separate approval';

/** Session URI without its upload_id (which authorises writes to the session): safe to journal. */
export function redactSession(uri: string): string {
  return uri.replace(/([?&]upload_id=)[^&#]*/u, '$1<redacted>');
}

/** Searchable marker tag: `wrm-` + first 12 hex of sha256(marker). */
export function youtubeMarkerTag(marker: string): string {
  return `wrm-${sha256Hex(marker).slice(0, 12)}`;
}

function errorReason(body: unknown): string {
  if (!isObj(body) || !isObj(body['error'])) return 'unknown';
  const e = body['error'];
  const errs = Array.isArray(e['errors']) ? e['errors'] : [];
  const first = errs[0];
  if (isObj(first) && typeof first['reason'] === 'string') return first['reason'];
  return typeof e['status'] === 'string' ? e['status'] : 'unknown';
}

/** Non-2xx response -> outcome. Safe for both writes (before any create) and reads. */
export function classifyYouTubeError(res: Extract<TransportResult, { kind: 'RESPONSE' }>): AdapterResult {
  const reason = errorReason(res.body);
  if (res.status === 401) return { kind: 'AUTH_REQUIRED', reason: `HTTP_401:${reason}` };
  if (res.status === 403) {
    if (reason === LIMITS.youtube.quotaExceededReason) return { kind: 'BLOCKED', reason: 'QUOTA_EXCEEDED' };
    if (reason === 'rateLimitExceeded' || reason === 'userRateLimitExceeded') return { kind: 'RETRYABLE', reason: `RATE_LIMITED:${reason}`, retryAfterMs: retryAfterMs(res.headers) };
    if (reason === 'uploadLimitExceeded') return { kind: 'BLOCKED', reason: 'UPLOAD_LIMIT_EXCEEDED' };
    return { kind: 'AUTH_REQUIRED', reason: `HTTP_403:${reason}` };
  }
  if (res.status === 429 || res.status >= 500) return { kind: 'RETRYABLE', reason: `HTTP_${res.status}:${reason}`, retryAfterMs: retryAfterMs(res.headers) };
  return { kind: 'BLOCKED', reason: `HTTP_${res.status}:${reason}` };
}

/** Reads are idempotent: transport failures on a read are retryable. */
function readFailure(r: TransportResult): AdapterResult | null {
  if (r.kind === 'NOT_SENT') return { kind: 'RETRYABLE', reason: `READ_NOT_SENT:${r.reason}`, retryAfterMs: null };
  if (r.kind === 'AMBIGUOUS') return { kind: 'RETRYABLE', reason: `READ_AMBIGUOUS:${r.reason}`, retryAfterMs: null };
  if (r.status < 200 || r.status > 299) return classifyYouTubeError(r);
  return null;
}

/** Map one videos#video resource to a REMOTE readback. */
export function mapYouTubeVideo(item: Record<string, unknown>, marker: string | null): Extract<AdapterResult, { kind: 'REMOTE' }> {
  const id = typeof item['id'] === 'string' ? item['id'] : '';
  const st = isObj(item['status']) ? item['status'] : {};
  const pd = isObj(item['processingDetails']) ? item['processingDetails'] : {};
  const sn = isObj(item['snippet']) ? item['snippet'] : {};
  const tags = Array.isArray(sn['tags']) ? (sn['tags'] as unknown[]).filter((t): t is string => typeof t === 'string') : [];
  const uploadStatus = typeof st['uploadStatus'] === 'string' ? st['uploadStatus'] : null;
  const processing = typeof pd['processingStatus'] === 'string' ? pd['processingStatus'] : null;
  const privacy = typeof st['privacyStatus'] === 'string' ? st['privacyStatus'] : null;
  const publishAt = st['publishAt'] === undefined || st['publishAt'] === null ? null : normalizeInstant(st['publishAt']);
  const want = marker === null ? null : youtubeMarkerTag(marker);
  const found = want !== null && tags.includes(want) ? marker : (tags.find((t) => t.startsWith('wrm-')) ?? null);
  const base = { kind: 'REMOTE' as const, remoteId: id, privacy, marker: found };
  if (uploadStatus === 'failed' || uploadStatus === 'rejected' || uploadStatus === 'deleted' || processing === 'failed' || processing === 'terminated') {
    const why = [st['failureReason'], st['rejectionReason']].filter((x) => typeof x === 'string').join(',');
    return { ...base, status: 'FAILED', scheduledForUtc: publishAt, detail: `uploadStatus=${uploadStatus ?? '-'};processing=${processing ?? '-'}${why ? `;${why}` : ''}` };
  }
  if (uploadStatus === 'uploaded' || processing === 'processing') return { ...base, status: 'PROCESSING', scheduledForUtc: publishAt };
  if (privacy === 'public') return { ...base, status: 'PUBLISHED', scheduledForUtc: null };
  if (privacy === 'private' && publishAt !== null) return { ...base, status: 'SCHEDULED', scheduledForUtc: publishAt };
  if (privacy === 'private' && st['publishAt'] !== undefined && st['publishAt'] !== null) return { ...base, status: 'PRIVATE', scheduledForUtc: null, detail: 'UNPARSEABLE_PUBLISH_AT' };
  return { ...base, status: 'PRIVATE', scheduledForUtc: null };
}

function asYouTube(meta: A5DestinationMeta): { ok: true; meta: Extract<A5DestinationMeta, { platform: 'youtube' }> } | { ok: false; reason: string } {
  if (meta.platform !== 'youtube') return { ok: false, reason: 'WRONG_PLATFORM' };
  const p = A5YouTubeMetaSchema.safeParse(meta);
  return p.success ? { ok: true, meta: p.data } : { ok: false, reason: 'SCHEMA_INVALID:youtube' };
}

export class YouTubeAdapter implements PublisherAdapter {
  readonly platform = 'youtube' as const;

  capabilities(): CapabilityRecord[] {
    return capabilitiesFor('youtube');
  }

  validate(meta: A5DestinationMeta, master: MasterRef): string[] {
    const out: string[] = [];
    const m = asYouTube(meta);
    if (!m.ok) return [m.reason];
    if (master.durationSec > LIMITS.youtube.maxDurationSec) out.push('DURATION_TOO_LONG:youtube');
    if (master.width > master.height) out.push('ASPECT_NOT_VERTICAL:youtube');
    if (m.meta.title.length > LIMITS.youtube.titleMaxChars) out.push('TITLE_TOO_LONG:youtube');
    if (m.meta.description.length > LIMITS.youtube.descriptionMaxChars) out.push('DESCRIPTION_TOO_LONG:youtube');
    if (/[<>]/u.test(m.meta.title) || /[<>]/u.test(m.meta.description)) out.push('ANGLE_BRACKET:youtube');
    if (youtubeTagsLength(m.meta.tags) + (m.meta.tags.length > 0 ? 1 : 0) + MARKER_TAG_LENGTH > LIMITS.youtube.tagsTotalMaxChars) out.push('TAGS_TOO_LONG:youtube');
    if (m.meta.tags.length + 1 > LIMITS.youtube.tagsMaxCount) out.push('TAGS_TOO_MANY:youtube');
    return out;
  }

  prepare(meta: A5DestinationMeta, ctx: PublishContext): PreparedPublish | { kind: 'BLOCKED'; reason: string } {
    const m = asYouTube(meta);
    if (!m.ok) return { kind: 'BLOCKED', reason: m.reason };
    const y = m.meta;
    const ep = ENDPOINTS.youtube;
    const init: TransportRequest = {
      method: ep.insert.method,
      op: ep.insert.op,
      url: ep.insert.url,
      query: fillQuery(ep.insert.query, {}),
      body: {
        snippet: { title: y.title, description: y.description, tags: [...y.tags, youtubeMarkerTag(ctx.marker)], categoryId: y.categoryId, defaultLanguage: y.defaultLanguage },
        status: {
          privacyStatus: 'private',
          selfDeclaredMadeForKids: y.selfDeclaredMadeForKids,
          containsSyntheticMedia: y.containsSyntheticMedia,
          ...(y.publishAtUtc !== null ? { publishAt: y.publishAtUtc } : {}),
        },
        // CR-A5-16: since 2026-11-16 an omitted declaration is "unset", not false (revision_history). A5 paid promotion is
        // UNSUPPORTED on YouTube (blocked at validation), so the declaration is always explicit false.
        paidProductPlacementDetails: { hasPaidProductPlacement: false },
      },
    };
    const put: TransportRequest = {
      method: ep.upload.method,
      op: ep.upload.op,
      url: ep.upload.url,
      file: { spoolPath: ctx.spool.path, sha256: ctx.spool.sha256, bytes: ctx.spool.bytes },
    };
    const requests = [init, put];
    return { platform: 'youtube', requests, requestDigest: digest(requests), marker: ctx.marker };
  }

  identity(t: PublishTransport, ctx: PublishContext): AdapterResult | { kind: 'IDENTITY'; externalId: string } {
    const ep = ENDPOINTS.youtube.identity;
    const r = t.send({ method: ep.method, op: ep.op, url: ep.url, query: fillQuery(ep.query, {}) }, { credentialRef: ctx.credentialRef });
    const f = readFailure(r);
    if (f) return f;
    const body = (r as Extract<TransportResult, { kind: 'RESPONSE' }>).body;
    const items = isObj(body) && Array.isArray(body['items']) ? body['items'] : [];
    const first = items[0];
    if (!isObj(first) || typeof first['id'] !== 'string') return { kind: 'BLOCKED', reason: 'NO_CHANNEL' };
    return { kind: 'IDENTITY', externalId: first['id'] };
  }

  initiate(t: PublishTransport, p: PreparedPublish, ctx: PublishContext): AdapterResult {
    if (p.platform !== 'youtube' || p.requests.length !== 2) return { kind: 'BLOCKED', reason: 'PREPARED_SHAPE_INVALID' };
    if (p.requestDigest !== digest(p.requests)) return { kind: 'BLOCKED', reason: 'PREPARED_DIGEST_MISMATCH' };
    if (p.marker !== ctx.marker) return { kind: 'BLOCKED', reason: 'MARKER_MISMATCH' };
    // No verified upload handle: refuse before the insert is initiated, so no orphan upload session is opened.
    if (!ctx.upload) return { kind: 'BLOCKED', reason: 'UPLOAD_HANDLE_MISSING' };
    const [initReq, putReq] = p.requests as [TransportRequest, TransportRequest];
    const c = { credentialRef: ctx.credentialRef };
    ctx.journal?.({ kind: 'INIT_SENT', op: initReq.op });
    const init = t.send(initReq, c);
    if (init.kind === 'NOT_SENT') return { kind: 'RETRYABLE', reason: `INIT_NOT_SENT:${init.reason}`, retryAfterMs: null };
    if (init.kind === 'AMBIGUOUS') return { kind: 'AMBIGUOUS', reason: `INIT_AMBIGUOUS:${init.reason}` };
    if (init.status !== 200) return init.status >= 200 && init.status < 300 ? { kind: 'AMBIGUOUS', reason: `INIT_UNEXPECTED_${init.status}` } : classifyYouTubeError(init);
    const session = header(init.headers, 'location');
    if (!session) return { kind: 'AMBIGUOUS', reason: 'INIT_NO_SESSION_URI' };
    // Review P2-5: never send bytes or the credential to a host the init response chose. A session may exist remotely.
    if (!/^https:\/\/www\.googleapis\.com\/upload\/youtube\/v3\/videos\?[^#]*upload_id=/.test(session)) return { kind: 'AMBIGUOUS', reason: 'INIT_SESSION_URI_UNTRUSTED_HOST' };
    // CR-A5-15: journal the (redacted) session before any byte is sent; the upload_id itself is a bearer-like secret.
    ctx.journal?.({ kind: 'SESSION_OPENED', sessionRedacted: redactSession(session), sessionDigest: sha256Hex(session) });
    if (!ctx.upload) return { kind: 'AMBIGUOUS', reason: 'UPLOAD_HANDLE_MISSING_AFTER_SESSION' };
    // Session exists: from here on, be conservative — a transport failure is AMBIGUOUS, never retried blindly.
    const put = t.send({ ...putReq, url: session }, { ...c, upload: ctx.upload });
    if (put.kind === 'NOT_SENT') return { kind: 'AMBIGUOUS', reason: `UPLOAD_NOT_SENT_AFTER_SESSION:${put.reason}` };
    if (put.kind === 'AMBIGUOUS') return { kind: 'AMBIGUOUS', reason: `UPLOAD_AMBIGUOUS:${put.reason}` };
    if (put.status === 200 || put.status === 201) {
      const id = isObj(put.body) && typeof put.body['id'] === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(put.body['id']) ? put.body['id'] : null;
      if (!id) return { kind: 'AMBIGUOUS', reason: 'UPLOAD_OK_WITHOUT_ID' };
      ctx.journal?.({ kind: 'REMOTE_ID', remoteId: id });
      // CR-A5-16: the documented completion status is 201 Created. Anything else with an id is kept as an early id and
      // read back by reconcile, never treated as a verified create.
      if (put.status !== 201) return { kind: 'AMBIGUOUS', reason: `UPLOAD_UNEXPECTED_${put.status}`, remoteId: id };
      return { kind: 'ACCEPTED', remoteId: id };
    }
    if (put.status === 401) return { kind: 'AUTH_REQUIRED', reason: `UPLOAD_HTTP_401:${errorReason(put.body)}` };
    if (put.status === 403) return classifyYouTubeError(put).kind === 'RETRYABLE' ? { kind: 'AMBIGUOUS', reason: `UPLOAD_HTTP_403:${errorReason(put.body)}` } : classifyYouTubeError(put);
    return { kind: 'AMBIGUOUS', reason: `UPLOAD_HTTP_${put.status}:${errorReason(put.body)}` };
  }

  status(t: PublishTransport, remoteId: string, ctx: PublishContext): AdapterResult {
    const ep = ENDPOINTS.youtube.status;
    const r = t.send({ method: ep.method, op: ep.op, url: ep.url, query: fillQuery(ep.query, { id: remoteId }) }, { credentialRef: ctx.credentialRef });
    const f = readFailure(r);
    if (f) return f;
    const body = (r as Extract<TransportResult, { kind: 'RESPONSE' }>).body;
    const items = isObj(body) && Array.isArray(body['items']) ? body['items'] : [];
    const item = items.find((i) => isObj(i) && i['id'] === remoteId);
    if (!isObj(item)) return { kind: 'REMOTE', remoteId, status: 'NOT_FOUND', scheduledForUtc: null, privacy: null, marker: null };
    return mapYouTubeVideo(item, ctx.marker);
  }

  findByMarker(t: PublishTransport, ctx: PublishContext): AdapterResult[] | { kind: 'UNSUPPORTED'; reason: string } {
    const ch = ctx.destinationExternalId;
    if (!ch.startsWith('UC') || ch.length < 3) return [{ kind: 'BLOCKED', reason: 'UPLOADS_PLAYLIST_UNDERIVABLE' }];
    const c = { credentialRef: ctx.credentialRef };
    const up = ENDPOINTS.youtube.uploads;
    const r1 = t.send({ method: up.method, op: up.op, url: up.url, query: fillQuery(up.query, { 'uploads-playlist-id': `UU${ch.slice(2)}` }) }, c);
    const f1 = readFailure(r1);
    if (f1) return [f1];
    const b1 = (r1 as Extract<TransportResult, { kind: 'RESPONSE' }>).body;
    const ids = (isObj(b1) && Array.isArray(b1['items']) ? b1['items'] : [])
      .map((i) => (isObj(i) && isObj(i['contentDetails']) ? i['contentDetails']['videoId'] : null))
      .filter((x): x is string => typeof x === 'string');
    if (ids.length === 0) return [];
    const st = ENDPOINTS.youtube.status;
    const r2 = t.send({ method: st.method, op: st.op, url: st.url, query: fillQuery(st.query, { id: ids.join(',') }) }, c);
    const f2 = readFailure(r2);
    if (f2) return [f2];
    const b2 = (r2 as Extract<TransportResult, { kind: 'RESPONSE' }>).body;
    const want = youtubeMarkerTag(ctx.marker);
    return (isObj(b2) && Array.isArray(b2['items']) ? b2['items'] : [])
      .filter((i): i is Record<string, unknown> => isObj(i) && isObj(i['snippet']) && Array.isArray(i['snippet']['tags']) && (i['snippet']['tags'] as unknown[]).includes(want))
      .map((i) => mapYouTubeVideo(i, ctx.marker));
  }

  cancel(_t: PublishTransport, _remoteId: string, _ctx: PublishContext): AdapterResult {
    return { kind: 'UNSUPPORTED', reason: CANCEL_UNSUPPORTED_REASON };
  }
}
