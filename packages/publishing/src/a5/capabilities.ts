import { digest, type CapabilityRecord, type Platform } from '@wr/contracts';

/**
 * WR-01.A5 S3: the ONE table of platform capabilities, limits and endpoints. Every adapter, guard and fixture reads
 * from here, so a value is corrected in one place. Research claims (docs/wr-01/a5/evidence/capability/capability.json,
 * accessed 2026-12-04) are copied verbatim with their evidence level; A5-specific records the research did not verify
 * are level UNKNOWN. Nothing here was exercised against a live API (A5 has no live transport).
 */
export const CAPABILITY_ACCESSED_AT = '2026-12-04';
type Provider = CapabilityRecord['provider'];
type Level = CapabilityRecord['level'];
const r = (provider: Provider, id: string, claim: string, value: CapabilityRecord['value'], level: Level, url: string): CapabilityRecord => ({
  provider,
  id,
  claim,
  value,
  level,
  url,
  accessedAt: CAPABILITY_ACCESSED_AT,
});
const U = 'UNKNOWN' as const;
const YT_VIDEOS = 'https://developers.google.com/youtube/v3/docs/videos';
const YT_RESUMABLE = 'https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol';
const FB_REELS = 'https://developers.facebook.com/docs/video-api/guides/reels-publishing';
const TT_SHARING = 'https://developers.tiktok.com/docs/en/content-sharing-guidelines';

/** Research claims, verbatim from capability.json (id, claim, value, level, url). */
const RESEARCH: CapabilityRecord[] = [
  // youtube — YouTube Data API v3 (revision history through 2026-11-16)
  r("youtube", "title-max-chars", "snippet.title maximum length (no < or >)", 100, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos"),
  r("youtube", "description-max-bytes", "snippet.description maximum; current doc states 5000 characters (not bytes); no < or >", 5000, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos"),
  r("youtube", "tags-max-chars", "snippet.tags total length incl. separators; tags with spaces count +2; invalid tags silently dropped", 500, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos"),
  r("youtube", "privacy-default-public", "privacyStatus defaults to public on insert if omitted", "public", "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos"),
  r("youtube", "publishat-requires-private", "status.publishAt (ISO 8601) settable only when privacyStatus=private and never published; past time publishes immediately", true, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos"),
  r("youtube", "unverified-project-private-lock", "Unverified API projects (post-2020-07-28) locked to private; lifted 2026-11-02", false, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/revision_history"),
  r("youtube", "insert-quota-units", "videos.insert cost in its own bucket (since 2026-06-01)", 1, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos/insert"),
  r("youtube", "insert-daily-limit", "default videos.insert calls per day per project (also 100/min)", 100, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/determine_quota_cost"),
  r("youtube", "list-quota-units", "videos.list cost", 1, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/determine_quota_cost"),
  r("youtube", "delete-quota-units", "videos.delete cost (videos.update also 50)", 50, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/determine_quota_cost"),
  r("youtube", "default-daily-quota", "default general bucket units/day (excludes insert and search.list buckets)", 10000, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/determine_quota_cost"),
  r("youtube", "synthetic-media-field", "status.containsSyntheticMedia boolean on insert/update; not returned by videos.list", "status.containsSyntheticMedia", "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos"),
  r("youtube", "made-for-kids-field", "status.selfDeclaredMadeForKids boolean", "status.selfDeclaredMadeForKids", "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos"),
  r("youtube", "paid-placement-explicit", "paidProductPlacementDetails.hasPaidProductPlacement no longer defaults to false (2026-11-16); set explicitly", true, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/revision_history"),
  r("youtube", "upload-scope", "minimal scope for insert; delete requires youtube or youtube.force-ssl (youtube.upload not accepted)", "https://www.googleapis.com/auth/youtube.upload", "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos/insert"),
  r("youtube", "resumable-upload", "Resumable protocol: uploadType=resumable, session URI in Location, 308 + Range for status, chunks multiple of 256 KB, 404 = session expired", true, "DOC_VERIFIED", "https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol"),
  r("youtube", "max-file-size", "Maximum upload file size", "256GiB", "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos/insert"),
  r("youtube", "accepted-mime", "Accepted media MIME types", "video/*, application/octet-stream", "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos/insert"),
  r("youtube", "insert-idempotency-key", "videos.insert offers an idempotency/request-id key", false, "UNSUPPORTED", "https://developers.google.com/youtube/v3/docs/videos/insert"),
  r("youtube", "readback-fields", "status.uploadStatus (uploaded|processed|failed|rejected|deleted), status.failureReason, processingDetails.processingStatus (processing|succeeded|failed|terminated)", "status,processingDetails", "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos"),
  r("youtube", "delete-semantics", "videos.delete removes the video, returns 204; recoverability not stated; destructive", "204 No Content", "DOC_VERIFIED", "https://developers.google.com/youtube/v3/docs/videos/delete"),
  r("youtube", "delete-recoverable", "Whether a deleted video can be recovered", null, "UNKNOWN", "https://developers.google.com/youtube/v3/docs/videos/delete"),
  r("youtube", "resumable-session-lifetime", "Resumable session URI lifetime", null, "UNKNOWN", "https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol"),
  r("youtube", "policy-express-consent", "User must expressly consent before write actions; no automated uploads without prior specific consent (III.E.3.d, III.I.2)", true, "DOC_VERIFIED", "https://developers.google.com/youtube/terms/developer-policies"),
  r("youtube", "policy-data-30-days", "Stored authorized API data max 30 days then delete/refresh (III.E.4.c); deletion requests within 7 days", 30, "DOC_VERIFIED", "https://developers.google.com/youtube/terms/developer-policies"),
  r("youtube", "quota-extension-audit", "Quota extension requires API Compliance Audit", true, "BLOCKED", "https://developers.google.com/youtube/terms/developer-policies"),
  // facebook — Graph API v27.0 (2026-11-04)
  r("facebook", "graph-version", "Latest Graph API version", "v27.0", "DOC_VERIFIED", "https://developers.facebook.com/docs/graph-api/changelog"),
  r("facebook", "reels-upload-phases", "POST /{page-id}/video_reels upload_phase=start -> POST rupload.facebook.com/video-upload/{video-id} (offset/file_size or file_url headers) -> POST /{page-id}/video_reels upload_phase=finish + video_state", "start,upload,finish", "DOC_VERIFIED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "reels-scheduling", "video_state values; SCHEDULED requires scheduled_publish_time (Unix)", "DRAFT|SCHEDULED|PUBLISHED", "DOC_VERIFIED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "reels-schedule-window", "scheduled_publish_time must be >10 minutes and <=29 days ahead", "10m..29d", "DOC_VERIFIED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "reels-status-fields", "GET /{video-id}?fields=status -> video_status, uploading_phase, processing_phase, publishing_phase(publish_status, publish_time)", "status.video_status,uploading_phase,processing_phase,publishing_phase", "DOC_VERIFIED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "required-permissions", "Page access token (CREATE_CONTENT task) with these permissions", "pages_show_list,pages_read_engagement,pages_manage_posts", "DOC_VERIFIED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "personal-profile-supported", "Publishing reels/videos to personal profiles", false, "UNSUPPORTED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "app-review-required", "Advanced Access (non-role users) needs App Review + Business Verification; Standard Access limited to app-role users", true, "BLOCKED", "https://developers.facebook.com/docs/graph-api/overview/access-levels"),
  r("facebook", "ai-label-field", "is_ai_generated boolean (default false) on reel publish", "is_ai_generated", "DOC_VERIFIED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "reels-specs", "9:16; >=540x960 (1080x1920 rec.); 24-60 fps; 3-90 s; mp4 H.264/H.265; AAC 48kHz", "9:16,3-90s", "DOC_VERIFIED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "reels-rate-limit", "API-published reels per Page per rolling 24h", 30, "DOC_VERIFIED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "reels-privacy", "Page reels are implicitly public", "public", "DOC_VERIFIED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "caption-max-length", "Reel description/title length limit", null, "UNKNOWN", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "delete-semantics", "DELETE /{video-id} for reels (pages_manage_posts allows deleting Page videos, endpoint semantics undocumented)", null, "UNKNOWN", "https://developers.facebook.com/docs/graph-api/reference/video/"),
  r("facebook", "scheduled-cancel", "Dedicated cancel for scheduled reel", null, "UNKNOWN", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  r("facebook", "idempotency", "Idempotency key for reel start/finish", false, "UNSUPPORTED", "https://developers.facebook.com/docs/video-api/guides/reels-publishing"),
  // tiktok — Content Posting API v2; Content Sharing Guidelines updated 2026-11-30
  r("tiktok", "direct-post-unaudited-private-only", "Unaudited clients: SELF_ONLY only, posting account must be private, max 5 users/24h", true, "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-sharing-guidelines"),
  r("tiktok", "creator-info-required", "Must query latest creator_info when rendering post page; show nickname; honor privacy_level_options and max_video_post_duration_sec", true, "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-sharing-guidelines"),
  r("tiktok", "privacy-no-default", "User must select privacy manually; no default value", true, "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-sharing-guidelines"),
  r("tiktok", "interaction-toggles-off-by-default", "Comment/Duet/Stitch unchecked by default; greyed if creator disabled", true, "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-sharing-guidelines"),
  r("tiktok", "commercial-disclosure-required", "Commercial content toggle (off by default) with Your brand / Branded content; branded content cannot be private; API brand_organic_toggle / brand_content_toggle", true, "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-sharing-guidelines"),
  r("tiktok", "consent-declaration", "Show Music Usage Confirmation declaration before publish; upload only after express consent", "By posting, you agree to TikTok's Music Usage Confirmation", "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-sharing-guidelines"),
  r("tiktok", "aigc-field", "post_info.is_aigc boolean labels content as AI-generated", "is_aigc", "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post"),
  r("tiktok", "caption-max", "post_info.title max UTF-16 runes", 2200, "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post"),
  r("tiktok", "native-scheduling", "Native scheduling field in Direct Post", false, "UNSUPPORTED", "https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post"),
  r("tiktok", "audit-required", "Audit required to lift private-only restriction (we have no audited app)", true, "BLOCKED", "https://developers.tiktok.com/docs/en/content-posting-api-get-started"),
  r("tiktok", "direct-post-scope", "Direct Post scope", "video.publish", "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post"),
  r("tiktok", "upload-scope", "Inbox upload scope video.upload (only seen in Composio docs)", "video.upload", "UNKNOWN", "https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video"),
  r("tiktok", "init-rate-limit", "Init requests per minute per user token", 6, "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post"),
  r("tiktok", "creator-daily-post-cap", "Typical posts/day per creator", 15, "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-sharing-guidelines"),
  r("tiktok", "video-specs", "MP4/WebM/MOV; 23-60fps; 360-4096px; <=4GB; <=10min (creator max governs)", "4GB,10min", "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide"),
  r("tiktok", "chunk-rules", "Chunks 5-64MB (last <=128MB), 1-1000 sequential; <5MB single; >64MB must chunk", "5MB-64MB", "DOC_VERIFIED", "https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide"),
  r("tiktok", "status-fields", "Get Post Status response field list", null, "UNKNOWN", "https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post"),
  r("tiktok", "delete-or-cancel", "API to delete/cancel a post", null, "UNKNOWN", "https://developers.tiktok.com/docs/en/content-posting-api-get-started"),
  r("tiktok", "idempotency", "Idempotency key on init", false, "UNSUPPORTED", "https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post"),
  r("tiktok", "automated-path-verdict", "Compliant free automated public posting path available to us now", "MANUAL_REQUIRED", "BLOCKED", "https://developers.tiktok.com/docs/en/content-sharing-guidelines"),
  // composio — backend v3.1
  r("composio", "free-tier-calls", "Hobby tool calls per month (usage pauses at cap)", 100000, "DOC_VERIFIED", "https://composio.dev/pricing/platform"),
  r("composio", "free-tier-cost", "Hobby price USD/month; hard-capped, no card", 0, "DOC_VERIFIED", "https://composio.dev/pricing/platform"),
  r("composio", "youtube-upload-action", "YouTube upload tool slugs", "YOUTUBE_UPLOAD_VIDEO|YOUTUBE_MULTIPART_UPLOAD_VIDEO", "DOC_VERIFIED", "https://docs.composio.dev/toolkits/youtube"),
  r("composio", "youtube-upload-input", "Video given as staged file object {name,mimetype,s3key} (videoFilePath / videoFile), not URL; SDK auto-stages local paths only with dangerous flag + allowlisted dir", "staged-file-object", "DOC_VERIFIED", "https://docs.composio.dev/docs/tools-direct/executing-tools"),
  r("composio", "youtube-publishat-supported", "publishAt in Composio YouTube upload schema", false, "UNSUPPORTED", "https://docs.composio.dev/toolkits/youtube"),
  r("composio", "youtube-synthetic-media-supported", "containsSyntheticMedia / selfDeclaredMadeForKids in upload schema", false, "UNSUPPORTED", "https://docs.composio.dev/toolkits/youtube"),
  r("composio", "facebook-reels-action", "Facebook Page reel tool (video file or file_url, video_state, scheduled_publish_time, is_ai_generated)", "FACEBOOK_PUBLISH_PAGE_REEL", "DOC_VERIFIED", "https://docs.composio.dev/toolkits/facebook"),
  r("composio", "tiktok-post-action", "TikTok post tools (file upload / URL pull / status / creator info)", "TIKTOK_UPLOAD_VIDEO|TIKTOK_PUBLISH_VIDEO|TIKTOK_FETCH_PUBLISH_STATUS|TIKTOK_QUERY_CREATOR_INFO", "DOC_VERIFIED", "https://docs.composio.dev/toolkits/tiktok"),
  r("composio", "account-binding", "Execution scoped to user_id's connected account; connected_account_id for proxy execute", "user_id/connected_account_id", "DOC_VERIFIED", "https://docs.composio.dev/docs/tools-direct/executing-tools"),
  r("composio", "file-staging-storage", "Bytes staged to Composio object storage via presigned S3 URL (POST /files/upload/request); region unnamed", "composio-s3", "DOC_VERIFIED", "https://docs.composio.dev/reference/api-reference/files"),
  r("composio", "file-staging-size-limit", "Max staged upload size", null, "UNKNOWN", "https://docs.composio.dev/docs/tools-direct/executing-tools"),
  r("composio", "data-retention", "Retention/TTL of staged upload files and request payloads (ZDR not on free tier; no delete endpoint documented)", null, "UNKNOWN", "https://docs.composio.dev/reference/api-reference/files"),
  r("composio", "zero-data-retention-free", "Zero data retention available on Hobby", false, "UNSUPPORTED", "https://composio.dev/pricing/platform"),
  r("composio", "audit-log-retention-free", "Audit log retention days on Hobby", 30, "DOC_VERIFIED", "https://composio.dev/pricing/platform"),
  r("composio", "idempotency", "Idempotency key / dedup on tool execute", false, "UNSUPPORTED", "https://docs.composio.dev/docs/tools-direct/executing-tools"),
  r("composio", "execute-cancellation", "Cancel an in-flight tool execution", null, "UNKNOWN", "https://docs.composio.dev/docs/tools-direct/executing-tools"),
];

/** A5-specific records (endpoints, derived numbers, schema-encoded limits). Endpoint values are `METHOD URL` templates. */
const A5_RECORDS: CapabilityRecord[] = [
  // youtube
  r('youtube', 'short-max-duration-sec', 'Max duration (s) of the vertical short we publish; not in the research set', 180, U, 'https://support.google.com/youtube/answer/15424877'),
  r('youtube', 'short-aspect', 'Short must be vertical or square (height >= width); not in the research set', 'vertical-or-square', U, 'https://support.google.com/youtube/answer/15424877'),
  r('youtube', 'tags-max-count-schema', 'Max tags per video as encoded in the A5 meta schema (one more is reserved for the marker tag)', 30, U, YT_VIDEOS),
  r('youtube', 'endpoint-insert', 'Resumable session init; 200 + Location header = session URI. Every body part must be listed in part (videos.insert, read 2026-12-06)', 'POST https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status,paidProductPlacementDetails', U, YT_RESUMABLE),
  r('youtube', 'endpoint-upload', 'PUT media bytes to the session URI; 200/201 + video resource', 'PUT {session-uri}', U, YT_RESUMABLE),
  r('youtube', 'endpoint-status', 'videos.list readback by id (status,processingDetails verified; snippet carries the marker tag)', 'GET https://www.googleapis.com/youtube/v3/videos?part=status,processingDetails,snippet&id={id}', U, YT_VIDEOS),
  r('youtube', 'endpoint-identity', 'Authorized channel id readback', 'GET https://www.googleapis.com/youtube/v3/channels?part=id&mine=true', U, 'https://developers.google.com/youtube/v3/docs/channels/list'),
  r('youtube', 'endpoint-uploads', 'Recent uploads (uploads playlist) for marker search; tags then read via endpoint-status', 'GET https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&maxResults=50&playlistId={uploads-playlist-id}', U, 'https://developers.google.com/youtube/v3/docs/playlistItems/list'),
  r('youtube', 'uploads-playlist-derivation', 'Uploads playlist id = "UU" + channel id without its "UC" prefix', 'UU+channelId[2:]', U, 'https://developers.google.com/youtube/v3/docs/channels'),
  r('youtube', 'quota-exceeded-reason', 'Error reason for exhausted quota (403)', 'quotaExceeded', U, 'https://developers.google.com/youtube/v3/docs/errors'),
  r('youtube', 'marker-searchable', 'A marker tag on the video can be read back by the owner via videos.list snippet.tags', true, U, YT_VIDEOS),
  // facebook
  r('facebook', 'reels-min-duration-sec', 'Derived from reels-specs (3-90 s)', 3, 'DOC_VERIFIED', FB_REELS),
  r('facebook', 'reels-max-duration-sec', 'Derived from reels-specs (3-90 s)', 90, 'DOC_VERIFIED', FB_REELS),
  r('facebook', 'reels-aspect', 'Derived from reels-specs (9:16)', '9:16', 'DOC_VERIFIED', FB_REELS),
  r('facebook', 'reels-min-width', 'Derived from reels-specs (>= 540x960)', 540, 'DOC_VERIFIED', FB_REELS),
  r('facebook', 'schedule-min-lead-sec', 'Derived from reels-schedule-window (> 10 minutes ahead)', 600, 'DOC_VERIFIED', FB_REELS),
  r('facebook', 'schedule-max-lead-sec', 'Derived from reels-schedule-window (<= 29 days ahead)', 29 * 86400, 'DOC_VERIFIED', FB_REELS),
  r('facebook', 'description-max-chars-schema', 'Reel description limit as encoded in the A5 meta schema (real limit UNKNOWN, see caption-max-length)', 2200, U, FB_REELS),
  r('facebook', 'endpoint-start', 'Start phase (upload_phase=start) -> {video_id, upload_url}; video_id is the EARLY remote id', 'POST https://graph.facebook.com/{v}/{page-id}/video_reels', U, FB_REELS),
  r('facebook', 'endpoint-upload', 'Upload bytes (offset/file_size headers); the upload_url returned by start wins. Research shows no {v} segment', 'POST https://rupload.facebook.com/video-upload/{v}/{video-id}', U, FB_REELS),
  r('facebook', 'endpoint-finish', 'Finish: upload_phase=finish&video_id&video_state=PUBLISHED|SCHEDULED&scheduled_publish_time&description', 'POST https://graph.facebook.com/{v}/{page-id}/video_reels', U, FB_REELS),
  r('facebook', 'endpoint-status', 'Reel status readback', 'GET https://graph.facebook.com/{v}/{video-id}?fields=status,permalink_url,description', U, FB_REELS),
  r('facebook', 'endpoint-identity', 'Page identity readback with the page token (/me must be the approved page; review P2-4)', 'GET https://graph.facebook.com/{v}/me?fields=id,name', U, 'https://developers.facebook.com/docs/graph-api/reference/page/'),
  r('facebook', 'marker-searchable', 'A local marker cannot be proven on a reel; reconcile uses the early video_id', false, U, FB_REELS),
  // tiktok
  r('tiktok', 'max-duration-sec', 'Derived from video-specs (<= 10 min; creator max governs)', 600, 'DOC_VERIFIED', 'https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide'),
  r('tiktok', 'hashtags-max-schema', 'Max hashtags as encoded in the A5 meta schema', 10, U, TT_SHARING),
  r('tiktok', 'manual-only', 'A5 TikTok path is a manual export package; the owner posts in the TikTok app (see automated-path-verdict)', true, U, TT_SHARING),
];

export const CAPABILITY_RECORDS: readonly CapabilityRecord[] = Object.freeze([...RESEARCH, ...A5_RECORDS]);

/** Changes whenever any value or level changes; part of the creative cache key. */
export const CAPABILITY_VERSION: string = digest(CAPABILITY_RECORDS);

export function capabilitiesFor(provider: Provider): CapabilityRecord[] {
  return CAPABILITY_RECORDS.filter((c) => c.provider === provider).map((c) => ({ ...c }));
}
export function capability(provider: Provider, id: string): CapabilityRecord {
  const c = CAPABILITY_RECORDS.find((x) => x.provider === provider && x.id === id);
  if (!c) throw new Error(`CAPABILITY_MISSING:${provider}:${id}`);
  return c;
}
function num(provider: Provider, id: string): number {
  const v = capability(provider, id).value;
  if (typeof v !== 'number') throw new Error(`CAPABILITY_NOT_NUMBER:${provider}:${id}`);
  return v;
}
function str(provider: Provider, id: string): string {
  const v = capability(provider, id).value;
  if (typeof v !== 'string') throw new Error(`CAPABILITY_NOT_STRING:${provider}:${id}`);
  return v;
}

/** Typed accessors over the table (read once at load). */
export const LIMITS = Object.freeze({
  youtube: Object.freeze({
    titleMaxChars: num('youtube', 'title-max-chars'),
    descriptionMaxChars: num('youtube', 'description-max-bytes'),
    tagsTotalMaxChars: num('youtube', 'tags-max-chars'),
    tagsMaxCount: num('youtube', 'tags-max-count-schema'),
    maxDurationSec: num('youtube', 'short-max-duration-sec'),
    quotaExceededReason: str('youtube', 'quota-exceeded-reason'),
  }),
  facebook: Object.freeze({
    graphVersion: str('facebook', 'graph-version'),
    descriptionMaxChars: num('facebook', 'description-max-chars-schema'),
    minDurationSec: num('facebook', 'reels-min-duration-sec'),
    maxDurationSec: num('facebook', 'reels-max-duration-sec'),
    aspect: str('facebook', 'reels-aspect'),
    minWidth: num('facebook', 'reels-min-width'),
    scheduleMinLeadSec: num('facebook', 'schedule-min-lead-sec'),
    scheduleMaxLeadSec: num('facebook', 'schedule-max-lead-sec'),
  }),
  tiktok: Object.freeze({
    captionMaxChars: num('tiktok', 'caption-max'),
    hashtagsMax: num('tiktok', 'hashtags-max-schema'),
    maxDurationSec: num('tiktok', 'max-duration-sec'),
  }),
});

/** Local content-policy thresholds (WR policy, not platform claims). */
export const GUARDS = Object.freeze({
  titleWordRepeatMax: 3,
  youtubeDescriptionHashtagsMax: 5,
  tiktokHashtagsMax: 10,
  aspectTolerance: 0.01,
});

/** How each destination carries each disclosure (UNSUPPORTED + required = block). */
export type Carrier = 'API_FIELD' | 'CAPTION_TEXT' | 'MANUAL_TOGGLE' | 'UNSUPPORTED';
export const DISCLOSURE_CARRIERS: Readonly<Record<Platform, { syntheticMedia: Carrier; affiliate: Carrier; paidPromotion: Carrier }>> = Object.freeze({
  // YouTube paid placement exists in the API (paid-placement-explicit) but the frozen A5 meta has no field for it.
  youtube: { syntheticMedia: 'API_FIELD', affiliate: 'CAPTION_TEXT', paidPromotion: 'UNSUPPORTED' },
  // Facebook is_ai_generated exists (ai-label-field) but the frozen A5 meta has no field; carried as caption text.
  facebook: { syntheticMedia: 'CAPTION_TEXT', affiliate: 'CAPTION_TEXT', paidPromotion: 'UNSUPPORTED' },
  tiktok: { syntheticMedia: 'MANUAL_TOGGLE', affiliate: 'CAPTION_TEXT', paidPromotion: 'MANUAL_TOGGLE' },
});

// ---------- endpoints ----------
export interface Endpoint {
  op: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** URL template without query; placeholders {v} {page-id} {video-id} {session-uri} {uploads-playlist-id}. */
  url: string;
  /** Query template; values may hold placeholders such as {id}. */
  query: Record<string, string>;
}
function endpoint(provider: Provider, id: string, op: string): Endpoint {
  const v = str(provider, id);
  const sp = v.indexOf(' ');
  const method = v.slice(0, sp) as Endpoint['method'];
  const full = v.slice(sp + 1);
  const q = full.indexOf('?');
  const query: Record<string, string> = {};
  if (q >= 0) {
    for (const kv of full.slice(q + 1).split('&')) {
      const eq = kv.indexOf('=');
      query[kv.slice(0, eq)] = kv.slice(eq + 1);
    }
  }
  return Object.freeze({ op, method, url: q >= 0 ? full.slice(0, q) : full, query: Object.freeze(query) });
}
export const ENDPOINTS = Object.freeze({
  youtube: Object.freeze({
    insert: endpoint('youtube', 'endpoint-insert', 'youtube.videos.insert'),
    upload: endpoint('youtube', 'endpoint-upload', 'youtube.videos.upload'),
    status: endpoint('youtube', 'endpoint-status', 'youtube.videos.list'),
    identity: endpoint('youtube', 'endpoint-identity', 'youtube.channels.mine'),
    uploads: endpoint('youtube', 'endpoint-uploads', 'youtube.playlistItems.list'),
  }),
  facebook: Object.freeze({
    start: endpoint('facebook', 'endpoint-start', 'facebook.reels.start'),
    upload: endpoint('facebook', 'endpoint-upload', 'facebook.reels.upload'),
    finish: endpoint('facebook', 'endpoint-finish', 'facebook.reels.finish'),
    status: endpoint('facebook', 'endpoint-status', 'facebook.video.status'),
    identity: endpoint('facebook', 'endpoint-identity', 'facebook.page.identity'),
  }),
});
/** Fill `{name}` placeholders (unknown placeholders are left as-is). */
export function fillTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{([a-z-]+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? (vars[k] as string) : m));
}
export function fillQuery(q: Readonly<Record<string, string>>, vars: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(q)) out[k] = fillTemplate(q[k] as string, vars);
  return out;
}

// ---------- protocol helpers shared by adapters ----------
/** Normalize to the contracts IsoInstant form without milliseconds (`YYYY-MM-DDTHH:MM:SSZ`). Numbers = Unix seconds. Null if unparseable. */
export function normalizeInstant(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return new Date(v * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  if (typeof v !== 'string' || v.length === 0) return null;
  if (/^\d+$/.test(v)) return normalizeInstant(Number(v));
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
export function header(headers: Record<string, string>, name: string): string | undefined {
  const n = name.toLowerCase();
  for (const k of Object.keys(headers)) if (k.toLowerCase() === n) return headers[k];
  return undefined;
}
/** Retry-After in ms (delta-seconds only; an HTTP-date needs a clock, so it yields null). */
export function retryAfterMs(headers: Record<string, string>): number | null {
  const v = header(headers, 'retry-after');
  if (v === undefined || !/^\d{1,7}$/.test(v.trim())) return null;
  return Number(v.trim()) * 1000;
}
export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
