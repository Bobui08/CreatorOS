# WR-01 / A0 — Track B: Publishing platforms feasibility (YouTube, Facebook Page, TikTok)

- Phase: A0 (read-only research). Date of all checks: **2026-12-03**.
- Method: public web pages only, fetched with an automated fetch tool (pages are summarized by a fetch model; quotes are max 15 words). No sign-ups, logins, credentialed API calls, installs or scripts.
- Evidence labels used below:
  - **DOC_ONLY** = stated on a page we fetched; not verified by any live call.
  - **SEARCH_ONLY** = seen only in a web-search result summary; the underlying page was not fetched (or the fetch failed). Treat as weak.
  - **UNKNOWN** = no fetched page states it.
- Source class: **[OFFICIAL]** platform/vendor documentation for its own API; **[VENDOR-MKT]** pricing/marketing page; **[3P]** third party (blogs, listings, community skills).
- Full fetch log with HTTP outcomes: `TRACK_B_SOURCES.txt` (same folder).
- All web content was treated as untrusted data; no instructions from pages were followed.

---

## 1. Composio toolkits

### 1.1 Composio YouTube toolkit — [OFFICIAL] https://docs.composio.dev/toolkits/youtube (checked 2026-12-03; page is ~112k chars, read in two parts)

- Toolkit size: page reports **69 tools**. DOC_ONLY.
- **Auth:** OAUTH2. **Composio-managed OAuth available**; bring-your-own Google OAuth credentials also supported ("own app name, scope control, and YouTube API quota"). DOC_ONLY.
- Composio KB note ([OFFICIAL] https://docs.composio.dev/kb/guide/toolkits-youtube): the managed OAuth app's quota "can be shared across users"; it recommends a custom Google Cloud OAuth app for production. DOC_ONLY. **Implication:** use BYO Google project so the 10,000-unit/day project quota is ours alone.
- **Upload tools:**
  - `YOUTUBE_UPLOAD_VIDEO` — inputs: `videoFilePath` (object, required), `title` (string, req), `description` (string, req), `tags` (array, **req**), `categoryId` (string|int, req), `privacyStatus` (req; `public|private|unlisted`). DOC_ONLY.
  - `YOUTUBE_MULTIPART_UPLOAD_VIDEO` — "Uploads a video to YouTube using multipart upload in a single request." Inputs: `title` (req), `description` (req), `videoFile` (object, req), `categoryId` (req), `privacyStatus` (req), `tags` (optional). DOC_ONLY.
  - Resumable-upload tool slug: mentioned but not shown → UNKNOWN.
- **File transport:** the file fields are "object" types. Composio SDK docs ([OFFICIAL] https://docs.composio.dev/docs/tools-direct/executing-tools) say automatic file handling "is **off by default**"; opt-in flag `dangerouslyAllowAutoUploadDownloadFiles` (TS) / `dangerously_allow_auto_upload_download_files` (Py); local paths "must resolve inside an allowlisted directory"; otherwise pass a pre-staged descriptor `{name, mimetype, s3key}`. So the local file is **staged into Composio's storage (S3) first**, then pushed to YouTube by Composio. DOC_ONLY. Upload size limit for staging: UNKNOWN (only a 100 MiB cap on automatic S3 *downloads* is stated). File TTL: SEARCH_ONLY (search snippet said signed URL 1 h, cleanup 24 h; the fetched page did not state it → treat as UNKNOWN).
  - Third-party community skills claim `videoFilePath` must be the `s3key` object, not a raw path/URL ([3P] search results, e.g. raw.githubusercontent.com/sickn33/antigravity-awesome-skills/.../youtube-automation/SKILL.md) — consistent with the official SDK doc above.
- **Privacy field:** `privacyStatus` (required). DOC_ONLY.
- **Schedule field (`status.publishAt`):** **not exposed** in `YOUTUBE_UPLOAD_VIDEO`, `YOUTUBE_MULTIPART_UPLOAD_VIDEO` or `YOUTUBE_UPDATE_VIDEO` visible schemas. DOC_ONLY (absence in schema).
- **Disclosure fields:** `containsSyntheticMedia`, `selfDeclaredMadeForKids` **not exposed** in visible upload/update schemas. DOC_ONLY (absence). Workaround candidates (Composio "proxy execute" listed on pricing page; or direct Google API call from the local tool with the same OAuth) — feasibility for YouTube via Composio proxy: UNKNOWN.
- **Update:** `YOUTUBE_UPDATE_VIDEO` (`video_id` req; optional `title` ≤100 chars, `description` ≤5000 bytes, `tags`, `category_id`, `privacy_status`). `YOUTUBE_UPDATE_THUMBNAIL` (`videoId`, `thumbnailUrl` = public URL, <2 MB per Composio page — note YouTube revision history says thumbnail max rose to 50 MB on 2026-09-14; Composio text may be stale). DOC_ONLY.
- **List/status:** `YOUTUBE_LIST_CHANNEL_VIDEOS`, `YOUTUBE_LIST_CHANNELS`, `YOUTUBE_LIST_PLAYLIST_ITEMS`, etc. **No dedicated "video status / processingDetails" tool visible** → status readback via Composio: UNKNOWN (would need a video-details tool if one exists in the unread portion, or proxy).
- **Analytics:** `YOUTUBE_QUERY_ANALYTICS`; reporting-API tools `YOUTUBE_LIST_REPORTING_JOBS`, `YOUTUBE_LIST_REPORT_TYPES`, `YOUTUBE_LIST_JOB_REPORTS`. Input schema of `YOUTUBE_QUERY_ANALYTICS`: UNKNOWN (not extracted).
- **Delete/cancel:** a delete-video tool was not seen in visible text → UNKNOWN. Unpublishing can be done by `YOUTUBE_UPDATE_VIDEO` `privacy_status=private`. DOC_ONLY.

### 1.2 Composio Facebook toolkit — [OFFICIAL] https://docs.composio.dev/toolkits/facebook (checked 2026-12-03; last ~3k chars not read)

- **76 tools**. **Auth:** OAUTH2; **Composio-managed OAuth available**; BYO Meta app supported (App ID/Secret). Default scopes include `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `business_management`. Page notes: "Meta App Review is required before people without a role on your app can grant most of them." DOC_ONLY. *Inference (not stated):* an owner who holds a role on their own BYO Meta app may grant these scopes for their own Page without App Review.
- **Reel publish:** `FACEBOOK_PUBLISH_PAGE_REEL` — `page_id` (req); exactly one of `video` (object, local file) or `file_url` (public HTTP/HTTPS URL); optional `title`, `description`, `place`, `targeting`, `feed_targeting`, **`is_ai_generated` (boolean)**, **`video_state` (DRAFT|SCHEDULED|PUBLISHED)**, **`scheduled_publish_time` (int; required when SCHEDULED)**. DOC_ONLY.
- **Video post:** `FACEBOOK_CREATE_VIDEO_POST` — `page_id` (req); `video` (object, resumable) or `file_url`; `title`, `description`, `targeting`, `published` (bool), `scheduled_publish_time` (int Unix UTC; requires `published=false`, "at least ~10 minutes in the future"). DOC_ONLY.
- Size limits: UNKNOWN.
- Scheduling management: `FACEBOOK_GET_SCHEDULED_POSTS`, `FACEBOOK_RESCHEDULE_POST`, `FACEBOOK_PUBLISH_SCHEDULED_POST`, `FACEBOOK_DELETE_POST`, `FACEBOOK_UPDATE_POST`. DOC_ONLY.
- List: `FACEBOOK_LIST_PAGE_REELS`, `FACEBOOK_GET_PAGE_VIDEOS`, `FACEBOOK_GET_PAGE_POSTS`. Status: no dedicated video-status tool visible; `FACEBOOK_GET_GRAPH_OBJECT` (generic) could read `video_id?fields=status` — whether it accepts arbitrary fields: UNKNOWN.
- Insights: `FACEBOOK_GET_PAGE_INSIGHTS`, `FACEBOOK_GET_POST_INSIGHTS`. Reel-level `video_insights` support via these tools: UNKNOWN.

### 1.3 Composio TikTok toolkit — [OFFICIAL] https://docs.composio.dev/toolkits/tiktok (checked 2026-12-03)

- 9 tools: `TIKTOK_UPLOAD_VIDEO`, `TIKTOK_UPLOAD_VIDEOS`, `TIKTOK_PUBLISH_VIDEO`, `TIKTOK_POST_PHOTO`, `TIKTOK_FETCH_PUBLISH_STATUS`, `TIKTOK_LIST_VIDEOS`, `TIKTOK_QUERY_VIDEOS`, `TIKTOK_QUERY_CREATOR_INFO`, `TIKTOK_GET_USER_STATS`. DOC_ONLY.
- **Auth:** OAUTH2; page states "Composio-managed OAuth available?" → **No**. ⇒ must bring own TikTok developer app (inference from "No"; page does not spell it out). DOC_ONLY.
- `TIKTOK_UPLOAD_VIDEO`: `file_to_upload` (object, req, local file → chunked); optional `publish` (bool; inbox vs direct), `privacy_level`, `caption`, `chunk_size_bytes` (5,000,000–64,000,000), `is_aigc`, `disable_duet`, `disable_stitch`, `disable_comment`, `brand_content_toggle`, `brand_organic_toggle`, `video_cover_timestamp_ms`. DOC_ONLY.
- `TIKTOK_PUBLISH_VIDEO`: `video_url` (public URL, req — TikTok PULL_FROM_URL requires a **verified domain**), `privacy_level` (req), `caption` (≤2200 UTF-16), same toggles. DOC_ONLY.
- `privacy_level` enum: `PUBLIC_TO_EVERYONE`, `MUTUAL_FOLLOW_FRIENDS`, `FOLLOWER_OF_CREATOR`, `SELF_ONLY`; page: unaudited apps can only use `SELF_ONLY`. DOC_ONLY.
- **Schedule field:** none. DOC_ONLY (absence).
- Status: `TIKTOK_FETCH_PUBLISH_STATUS` (`publish_id`; page states 30 req/min per token). Analytics: only `TIKTOK_GET_USER_STATS` and `TIKTOK_QUERY_VIDEOS` (per-video fields) — no analytics toolkit. Delete: none.

### 1.4 Composio pricing (two different products — do not conflate)

- **Developer platform** — [VENDOR-MKT] https://composio.dev/pricing/platform (checked 2026-12-03; first 100k of ~147k chars read):
  - **Hobby $0** (no card): 100K tool calls/mo (**up to 20K on Composio-managed apps**), 50K trigger events (10K managed), usage **pauses at cap**; 3 members; 2,000 req/min; $2 credits for "Instant Tools"; 1K managed-app connections; connected accounts unlimited.
  - Pro $29/mo: 100K calls then $0.0003/call; managed-app calls $0.0005–$0.01 credits/call beyond shared 20K. Enterprise custom.
  - Whether a BYO-OAuth call counts toward the 100K vs managed 20K: page implies managed apps have the 20K sub-cap → BYO auth calls count only against 100K (inference).
- **"For you" (end-user / team app)** — [VENDOR-MKT] https://composio.dev/pricing/for-you (checked 2026-12-03): **Free $0**: 10,000 tool calls/mo, $2 one-time credits, up to 3 members, 3 custom MCP servers, **10 linked accounts per app**; Standard $18/seat "Coming soon"; Enterprise custom. Whether this is marketed as "consumer": not stated (page addresses individuals/teams).
- **Conflict note:** free-tier call allowance is 100K (platform/Hobby) vs 10K (for-you/Free). They are distinct offerings; choose the developer platform (Hobby) for an SDK-driven local tool.
- Volume check (estimate): 30 YT + 30 FB + status polls + analytics ≈ low thousands of calls/month → within either free tier. ESTIMATE.

---

## 2. YouTube Data API v3 / YouTube Analytics API

Sources [OFFICIAL]: https://developers.google.com/youtube/v3/docs/videos ; https://developers.google.com/youtube/data/reference/rest/v3/videos (exists; same resource) ; https://developers.google.com/youtube/v3/docs/videos/insert ; https://developers.google.com/youtube/v3/determine_quota_cost ; https://developers.google.com/youtube/v3/revision_history and https://developers.google.com/youtube/data/revision_history (same content) ; https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits ; all checked 2026-12-03.

### 2.1 Scheduling — `status.publishAt`
- "It can be set only if the video's privacy status is `private`" and "the video has never been published". "Scheduling a time in the past publishes the video immediately." DOC_ONLY.
- ⇒ Native YouTube schedule = upload with `privacyStatus=private` + `publishAt`. **Cancel** = `videos.update` clearing/moving publishAt or `videos.delete` (both 50 units) — the cancel semantics of clearing publishAt are not quoted on the fetched page → treat as DOC_ONLY for update/delete existing, UNKNOWN for exact clear-publishAt behavior.

### 2.2 Unverified-project private-only restriction — **LIFTED**
- Revision history, July 28, 2020: "unverified API projects created after 28 July 2020 will be restricted to private viewing mode." DOC_ONLY.
- Revision history, **November 2, 2026**: uploads from unverified projects "are no longer restricted to private viewing mode." Default privacy for insert is now `public`. DOC_ONLY.
- videos resource: "Videos uploaded from unverified API projects are not restricted to private viewing mode." DOC_ONLY.
- Quota & compliance page: "you don't need an audit to upload public or unlisted videos within your default quota." Audit only required to exceed default quota; extension requires audit within last 12 months. DOC_ONLY.
- **Caveat:** this change is one month old (2026-11-02). Older third-party guides still describe the restriction; trust the official page. Google OAuth app verification (consent screen, sensitive `youtube.upload` scope) is a separate topic — for a single owner in "Testing" mode or as app owner, behavior/token-expiry rules were NOT researched here → UNKNOWN.

### 2.3 Quota
- determine_quota_cost: default "100 search.list calls, 100 videos.insert calls, and 10,000 units per day"; `videos.insert` **1 unit** (own bucket, capped 100/day); `videos.list` 1; `channels.list` 1; `videos.update` 50; `videos.delete` 50; `thumbnails.set` 50. Reset at midnight PT. DOC_ONLY.
- videos.insert page: "uses the dedicated Video Uploads quota bucket"; default limits 100 uploads/day and 100/min per project; max file "256 GiB"; MIME `video/*`, `application/octet-stream`. DOC_ONLY.
- Revision history: **Dec 4, 2025** upload cost "from approximately 1600 units to approximately 100 units"; **June 1, 2026** `videos.insert` and `search.list` "charged to their own respective quota buckets." DOC_ONLY.
- **Conflict/drift:** many third-party and Composio KB texts still say uploads are expensive (legacy 1,600 units). Current official docs: separate upload bucket, 1 unit/call, 100/day.

### 2.4 Fields
- `status.containsSyntheticMedia` (added Oct 30, 2024): owner discloses "realistic Altered or Synthetic (A/S) content"; "echoed in write responses, not returned by videos.list". DOC_ONLY.
- `status.selfDeclaredMadeForKids` (writable by owner) vs `status.madeForKids` (read-only YouTube designation). Revision 2026-10-15: madeForKids properties updated only when specified. DOC_ONLY.
- `status.uploadStatus` ∈ uploaded, processed, failed, rejected, deleted; `processingDetails.processingProgress` "is designed to be polled", owner-only. DOC_ONLY. ⇒ **status readback = `videos.list?part=status,processingDetails` (1 unit).**
- Revision 2026-11-16: `paidProductPlacementDetails.hasPaidProductPlacement` no longer defaults to false (relevant to paid-promotion disclosure). DOC_ONLY. Revision 2026-11-03: `thumbnails.set` works for Shorts. DOC_ONLY.

### 2.5 YouTube Analytics API
- [OFFICIAL] https://developers.google.com/youtube/analytics/channel_reports : **Country report** — dimension `country` (metrics views, engagedViews, estimatedMinutesWatched, subscribersGained…). **Demographics report** — dimensions `ageGroup` and/or `gender`, metric **only `viewerPercentage`**, values "not normalized"; may filter by `country`. ⇒ country and age/gender are **separate reports**; you cannot get views per ageGroup, only viewer percentage. DOC_ONLY.
- [OFFICIAL] https://developers.google.com/youtube/analytics/dimensions : ageGroup age13-17…age65+; gender female/male/user_specified; country ISO-3166-1, `ZZ` unknown. DOC_ONLY.
- [OFFICIAL] https://developers.google.com/youtube/analytics/data_model : "Data processing typically introduces a latency of 48 to 72 hours." Discrepancies vs Studio real-time expected. DOC_ONLY. Real-time counts → Data API `videos.list` statistics (or `videos.batchGetStats`, added 2026-06-03 per revision history — DOC_ONLY, details not read).

---

## 3. Meta (Facebook Page videos / Reels)

Sources [OFFICIAL], checked 2026-12-03: https://developers.facebook.com/docs/video-api/guides/reels-publishing ; https://developers.facebook.com/docs/graph-api/reference/page/video_reels/ (served in Vietnamese locale) ; https://developers.facebook.com/docs/graph-api/reference/page/videos/ ; https://developers.facebook.com/docs/graph-api/reference/video/video_insights/ . (https://developers.facebook.com/docs/video-api/guides/reels-insights → 404.)

- **Reels upload phases:** (1) POST `/{page_id}/video_reels` `upload_phase=start` → video_id; (2) upload bytes to **rupload.facebook.com** (local file) or pass `file_url` (hosted; host must allow `facebookexternalhit`; fbcdn URLs rejected); (3) POST `upload_phase=finish` with `video_state`. Reference page enum `upload_phase {START, FINISH}`. DOC_ONLY.
- **Scheduled Reels: supported.** `video_state` ∈ DRAFT, SCHEDULED, PUBLISHED; `scheduled_publish_time` "must be greater than 10 minutes from the current time" and within **29 days** (guide). DOC_ONLY.
- **Page videos (non-reel):** `published` (default true), `scheduled_publish_time` (10 min–6 months), `unpublished_content_type` ∈ SCHEDULED, DRAFT, ADS_POST, REVIEWABLE_BRANDED_CONTENT; `file_url` or chunked `upload_phase` start/transfer/finish/cancel; `sponsor_id`/`sponsor_relationship` for branded content. No dedicated AI param on /videos. DOC_ONLY.
- **Permissions:** Reels guide: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`. /videos: Page token of a user with `CREATE_CONTENT` task + same three perms. video_insights: `read_insights` + `pages_manage_engagement` (as listed on page), Page token with `ANALYZE` task. DOC_ONLY. video_reels reference page itself does not name scopes.
- **Reel specs:** 3–90 s; 9:16; min 540×960, recommended 1080×1920. DOC_ONLY.
- **Rate limit:** "Reels API is limited to 30 API-published posts within a 24-hour moving period." DOC_ONLY.
- **Status readback:** GET `/{video_id}?fields=status` → `uploading_phase`, `processing_phase`, `publishing_phase`. DOC_ONLY.
- **List reels:** GET on `/page/video_reels` reference: "cannot perform this operation on this endpoint" (reference page) — conflicts with Composio's `FACEBOOK_LIST_PAGE_REELS` tool; how Composio implements it: UNKNOWN.
- **Reel insights metrics (lifetime):** `blue_reels_play_count`, `fb_reels_replay_count`, `fb_reels_total_plays`, `post_impressions_unique`, `post_video_avg_time_watched`, `post_video_followers`, `post_video_likes_by_reaction_type`, `post_video_retention_graph`, `post_video_social_actions`, `post_video_view_time`. DOC_ONLY. Country/age/gender per reel: UNKNOWN (not on fetched page).
- **Cancel scheduled:** Composio exposes `FACEBOOK_DELETE_POST` / `FACEBOOK_RESCHEDULE_POST`; Graph-level cancel of a SCHEDULED reel: UNKNOWN (not quoted on fetched pages).

---

## 4. TikTok

### 4.1 Official rules
- [OFFICIAL] https://developers.tiktok.com/doc/content-sharing-guidelines and https://developers.tiktok.com/docs/en/content-sharing-guidelines (both load; checked 2026-12-03):
  - "your API client must undergo an audit to verify compliance"; unaudited: "all content uploaded via this endpoint will be restricted to private viewing mode"; unaudited "can allow up to 5 users to post in a 24 hour window." DOC_ONLY.
  - **Own-team utility not acceptable:** clients "should be intended for a wide audience"; listed unacceptable example: "A utility tool to help upload contents to the account(s) you or your team manages." DOC_ONLY. ⇒ **A personal single-owner publisher cannot pass audit.**
  - Required UX: show creator nickname; privacy dropdown with "no default value"; Comment/Duet/Stitch "none should be checked by default"; commercial content disclosure ("Your brand" / "Branded content"); consent line referencing TikTok's "Music Usage Confirmation"; preview; no superimposed brand/watermark. DOC_ONLY. No AIGC text on this page.
- [OFFICIAL] https://developers.tiktok.com/doc/content-posting-api-get-started (the requested `/docs/en/...` variant was not fetched; `/doc/` variant used): "All content posted by unaudited clients will be restricted to private viewing mode." Scope `video.publish`; FILE_UPLOAD or PULL_FROM_URL (verified domain). No scheduling. DOC_ONLY.
- [OFFICIAL] https://developers.tiktok.com/doc/content-posting-api-reference-direct-post: `post_info.privacy_level` must match creator-info options; `is_aigc` "Set to true if the video is AI generated content"; `brand_content_toggle`, `brand_organic_toggle`; "6 requests per minute" per token; errors `spam_risk_too_many_posts`, `unaudited_client_can_only_post_to_private_accounts`; **no schedule field**. DOC_ONLY.
- [OFFICIAL] https://developers.tiktok.com/doc/content-posting-api-reference-upload-video (inbox/draft): scope `video.upload`; users "must click on inbox notifications" to finish in the app; "at most 5 pending shares within any 24-hour period". Whether the unaudited private restriction applies to the inbox flow: **UNKNOWN** (not stated). DOC_ONLY.
- **Native API scheduling:** none documented. DOC_ONLY (absence across direct-post, upload, get-started).

### 4.2 Candidate providers
| Provider | Audited TikTok app? | Free tier | Scheduling | Credential / hosting implications | Evidence |
|---|---|---|---|---|---|
| Composio TikTok | No managed OAuth → own app → unaudited → SELF_ONLY | Hobby $0 | none | own TikTok dev app; PULL_FROM_URL needs verified domain | DOC_ONLY (docs.composio.dev/toolkits/tiktok) |
| Postiz self-hosted (github.com/gitroomhq/postiz-app, AGPL-3.0, 42.9k stars shown) | No — self-hosters "create your own developer apps … and go through their approval" | $0 self-host | yes (calendar) | needs public **HTTPS** site, HTTPS redirect URI, media publicly reachable (PULL_FROM_URL), verified domain; unaudited → "forced to SELF_ONLY" (docs.postiz.com/providers/tiktok) | DOC_ONLY |
| Postiz Cloud | Presumably Postiz's app — audit status UNKNOWN | 7-day trial; price not on README; "$29/month" SEARCH_ONLY | yes | hosted; API key/CLI | DOC_ONLY / SEARCH_ONLY |
| postiz-agent (github.com/gitroomhq/postiz-agent, AGPL-3.0, 604 stars shown) | n/a (CLI client) | — | via Postiz | `POSTIZ_API_KEY` or device-flow; default `api.postiz.com`, `cli-auth.postiz.com`; `POSTIZ_API_URL` override (self-host compatibility not confirmed) | DOC_ONLY |
| Upload-Post (upload-post-mcp MIT, 24 stars shown; upload-post.com/pricing) | UNKNOWN | Free: 10 uploads/mo, 2 profiles, scheduling yes, **"TikTok is not included on Free"**; Basic $24/mo (or $16/mo yearly) includes TikTok | yes (`scheduledDate`+`timezone`, cancel/edit scheduled) | hosted service; API key | DOC_ONLY (pricing has internal price inconsistencies for higher tiers) |
| Buffer | Audit status UNKNOWN (presumably its own app) | Free: 3 channels, 10 queued posts/channel (buffer.com/pricing, DOC_ONLY); **TikTok on Free: pricing page UNKNOWN; search snippets say yes** (SEARCH_ONLY); Buffer API on all plans incl. Free, 1 key, media via public link (SEARCH_ONLY — support.buffer.com returned 429) | yes; TikTok "automatic publishing and reminder notifications" for TikTok **business** profiles (DOC_ONLY) | hosted; video must be at a public URL; Buffer holds tokens | DOC_ONLY + SEARCH_ONLY |
| TikTok Studio native web scheduler | n/a (first party, manual) | free | "15 minutes to 10 days in advance", desktop web upload page; "You'll need a Business Account in order to access desktop scheduling" ([OFFICIAL-blog] ads.tiktok.com blog, undated) | manual upload by owner; no API | DOC_ONLY; 3P sources conflict (10 vs 30 days; Creator vs Business) |

### 4.3 TikTok verdict
- **Own-app route (Composio or self-hosted Postiz or direct API):** compliant only as **private (SELF_ONLY)** posts; audit to unlock public posting is explicitly unavailable to own-account utility tools. Not a usable public-publishing route. DOC_ONLY.
- **Inbox/draft route (own unaudited app, `video.upload`):** pushes a draft the owner must finish in the app — semi-manual; whether allowed/working for an unaudited app: UNKNOWN. Still violates "wide audience" intent for audit but unaudited usage itself is within the 5-user sandbox; treat as **UNVERIFIED**.
- **Third-party audited aggregator at $0:** Upload-Post excludes TikTok on Free (DOC_ONLY). Buffer Free *may* include TikTok + API (SEARCH_ONLY, fetch blocked 429) — **the only candidate $0 automated route, unverified**; needs public video URL hosting and a TikTok Business account (auto-publish is listed for business profiles).
- **Conclusion: TikTok = MANUAL_REQUIRED** (owner posts or schedules in TikTok Studio desktop, ≤10 days ahead) unless phase A1 verifies Buffer Free TikTok + API on official pages. No compliant $0 automated route is confirmed by fetched official docs.

---

## 5. Disclosures and rights

- **YouTube altered/synthetic** — [OFFICIAL] https://support.google.com/youtube/answer/14328491 (checked 2026-12-03): disclose when content "Makes a real person appear to say or do something they didn't do", "Alters footage of a real event or place", "Generates a realistic scene that didn't actually occur", or "Creates music that's the main focus of the video". Not required: clearly unrealistic, animation, beauty/colour edits, AI used for "video outline, script", captions/upscaling. Repeat non-disclosure → label applied, possible removal/YPP suspension. API field: `status.containsSyntheticMedia` (not exposed by Composio schema). Paid promotion: `paidProductPlacementDetails` (default changed 2026-11-16). DOC_ONLY.
- **TikTok AIGC** — [OFFICIAL] https://www.tiktok.com/community-guidelines/en/integrity-authenticity : "we require creators to label AI-generated or significantly edited content" that "shows realistic-looking scenes or people"; unlabeled may be removed/restricted/labeled. API: `is_aigc`. C2PA auto-label behavior: SEARCH_ONLY (support pages render empty to the fetcher). **Commercial content:** `brand_organic_toggle` (own business) / `brand_content_toggle` (paid partnership) and required UX disclosure — DOC_ONLY (developer docs). Consumer-side branded-content help page: fetch redirected, not read → UNKNOWN.
- **Meta AI labeling** — [OFFICIAL] https://about.fb.com/news/2024/04/metas-approach-to-labeling-ai-generated-content-and-manipulated-media/ (update **2026-12-02**): wording "encourage more people to self-disclose"; unlabeled realistic AI content (and in some cases profiles) can become **ineligible for recommendations**; label renamed "AI info" (2024-07-01). Whether self-disclosure is mandatory: fetched page language is "encourage"; a stricter "must disclose … may apply penalties" wording appears only in a SEARCH_ONLY snippet (about.fb.com 2026 midterms post) → **conflict, treat as: disclose realistic AI content always.** API: Composio reel tool has `is_ai_generated`; Graph `video_reels` reference fetched did not list an AI param → UNKNOWN at Graph level. https://transparency.meta.com/governance/tracking-impact/labeling-ai-content/ gives stats only.
- **Meta branded content** — policy pages fetched → 404; SEARCH_ONLY: tag business partner with branded content tool when value exchanged; own products generally not branded content. Graph /videos has `sponsor_id`/`sponsor_relationship` and `REVIEWABLE_BRANDED_CONTENT` (DOC_ONLY).
- **FTC** — [OFFICIAL, US gov] https://www.ftc.gov/business-guidance/resources/disclosures-101-social-media-influencers : disclose "any financial, employment, personal, or family relationship with a brand" (incl. free products; affiliate commissions fall under financial relationship — inference); "Place it so it's hard to miss"; in video both on-screen and audio, not only description; plain words "ad", "sponsored"; don't rely solely on platform tools. DOC_ONLY.
- **Music rights note:** No API on any of the three platforms grants music licences. Upload only original or properly licensed audio; TikTok direct-post requires the user consent "Music Usage Confirmation" (DOC_ONLY); TikTok commercial-music library / YouTube Audio Library / Meta Sound Collection are in-app only — **not accessible via these upload APIs (UNKNOWN / not documented on fetched pages)**. Facebook music guidelines page rendered empty → UNKNOWN. YouTube AI-generated music that is the main focus requires A/S disclosure (DOC_ONLY above). Recommendation: ship with royalty-free/own audio and keep licence records.

---

## 6. YouTube quota estimate (SCENARIO — ESTIMATE ONLY)

Assumptions (not facts): 30 uploads/month (~1/day); each upload followed by status polling via `videos.list part=status,processingDetails` every 2 min until processed, cap 20 polls; 1 `thumbnails.set` per video; 1 `videos.update` per video (e.g. metadata fix); daily analytics query (Analytics API has its own quota — not researched → UNKNOWN; excluded).

Using current official costs (determine_quota_cost, checked 2026-12-03):

| Operation | Unit cost | Per video | Per month (30) | Bucket |
|---|---|---|---|---|
| videos.insert | 1 | 1 | 30 | Upload bucket (100/day cap) |
| videos.list (poll) | 1 | ≤20 | ≤600 | 10,000/day general |
| thumbnails.set | 50 | 50 | 1,500 | general |
| videos.update | 50 | 50 | 1,500 | general |
| **Total general units** | | ≤120/day | ≤3,600/mo | vs 10,000/**day** |

- Peak daily use ≈ 120 of 10,000 general units (~1.2 %) and 1 of 100 uploads. ESTIMATE.
- Sensitivity (legacy pricing, pre-2025-12-04 ≈1,600 units/insert): 30 × 1,600 = 48,000 units/month, ~1,720/day peak → still within 10,000/day, but max ~6 uploads/day. ESTIMATE.
- Using Composio **managed** OAuth the quota "can be shared across users" (Composio KB) → actual headroom UNKNOWN; BYO Google project removes this risk.
- Composio call count for this scenario: ~30 uploads + ≤600 polls (if a status tool exists) + misc ≈ <1,000 calls/mo → inside Hobby 100K / managed 20K. ESTIMATE.

---

## 7. Capability matrix

Evidence: DOC_ONLY = fetched official page states it; SEARCH_ONLY = search snippet only; UNKNOWN = not stated. All checked 2026-12-03.

| Platform | Capability | Value | Evidence | URL |
|---|---|---|---|---|
| YouTube | discovery | Composio `YOUTUBE_LIST_CHANNEL_VIDEOS`, `YOUTUBE_LIST_CHANNELS`; Data API `videos.list` 1 unit | DOC_ONLY | https://docs.composio.dev/toolkits/youtube ; https://developers.google.com/youtube/v3/determine_quota_cost |
| YouTube | upload | `YOUTUBE_UPLOAD_VIDEO` / `YOUTUBE_MULTIPART_UPLOAD_VIDEO`; insert 1 unit, 100/day, ≤256 GiB; unverified projects may upload public (since 2026-11-02) | DOC_ONLY | https://developers.google.com/youtube/v3/docs/videos/insert ; https://developers.google.com/youtube/v3/revision_history |
| YouTube | native schedule | API: `status.publishAt` (private + never published). Composio schema: **not exposed** | DOC_ONLY | https://developers.google.com/youtube/v3/docs/videos ; https://docs.composio.dev/toolkits/youtube |
| YouTube | status readback | API `videos.list part=status,processingDetails` (uploadStatus, processingProgress). Composio dedicated tool: UNKNOWN | DOC_ONLY / UNKNOWN | https://developers.google.com/youtube/v3/docs/videos |
| YouTube | cancel | `videos.update` / `videos.delete` (50 units); Composio `YOUTUBE_UPDATE_VIDEO` (privacy); clear-publishAt semantics UNKNOWN | DOC_ONLY / UNKNOWN | https://developers.google.com/youtube/v3/determine_quota_cost |
| YouTube | analytics | Analytics API: country report; ageGroup/gender report (viewerPercentage only); 48–72 h latency; Composio `YOUTUBE_QUERY_ANALYTICS` | DOC_ONLY | https://developers.google.com/youtube/analytics/channel_reports ; https://developers.google.com/youtube/analytics/data_model |
| YouTube | OAuth | Composio managed or BYO Google OAuth (BYO recommended for own quota) | DOC_ONLY | https://docs.composio.dev/toolkits/youtube ; https://docs.composio.dev/kb/guide/toolkits-youtube |
| YouTube | policy | A/S disclosure (`containsSyntheticMedia`), `selfDeclaredMadeForKids`; audit only for quota increase | DOC_ONLY | https://support.google.com/youtube/answer/14328491 ; https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits |
| YouTube | media transport | Composio: file object staged to Composio S3 (`s3key`); auto-upload off by default; size limit UNKNOWN | DOC_ONLY / UNKNOWN | https://docs.composio.dev/docs/tools-direct/executing-tools |
| YouTube | cost | API $0 within default quota; Composio Hobby $0 (100K calls, 20K managed) | DOC_ONLY | https://composio.dev/pricing/platform |
| Facebook Page | discovery | `FACEBOOK_LIST_PAGE_REELS`, `FACEBOOK_GET_PAGE_VIDEOS`, `FACEBOOK_LIST_MANAGED_PAGES` (Graph video_reels GET not supported) | DOC_ONLY | https://docs.composio.dev/toolkits/facebook ; https://developers.facebook.com/docs/graph-api/reference/page/video_reels/ |
| Facebook Page | upload | Reels start → rupload → finish; 3–90 s, 9:16; 30 API reels / 24 h | DOC_ONLY | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Facebook Page | native schedule | **Yes**: `video_state=SCHEDULED` + `scheduled_publish_time` (>10 min, ≤29 days); exposed by `FACEBOOK_PUBLISH_PAGE_REEL` | DOC_ONLY | https://developers.facebook.com/docs/video-api/guides/reels-publishing ; https://docs.composio.dev/toolkits/facebook |
| Facebook Page | status readback | GET `{video_id}?fields=status` (uploading/processing/publishing phase); Composio dedicated tool UNKNOWN | DOC_ONLY / UNKNOWN | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Facebook Page | cancel | Composio `FACEBOOK_DELETE_POST`, `FACEBOOK_RESCHEDULE_POST`; Graph-level cancel for scheduled reel UNKNOWN | DOC_ONLY / UNKNOWN | https://docs.composio.dev/toolkits/facebook |
| Facebook Page | analytics | video_insights reel metrics (blue_reels_play_count, fb_reels_total_plays, post_video_avg_time_watched, retention…); demographics per reel UNKNOWN | DOC_ONLY / UNKNOWN | https://developers.facebook.com/docs/graph-api/reference/video/video_insights/ |
| Facebook Page | OAuth | Composio managed or BYO Meta app; perms pages_show_list, pages_read_engagement, pages_manage_posts (+read_insights, pages_manage_engagement for insights); App Review needed for non-role users | DOC_ONLY | https://docs.composio.dev/toolkits/facebook ; https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Facebook Page | policy | AI info label; unlabeled realistic AI may lose recommendations (2026-12-02); branded content tagging (SEARCH_ONLY) | DOC_ONLY / SEARCH_ONLY | https://about.fb.com/news/2024/04/metas-approach-to-labeling-ai-generated-content-and-manipulated-media/ |
| Facebook Page | media transport | local file (rupload / Composio `video` object) or public `file_url` (must allow facebookexternalhit); size limit UNKNOWN | DOC_ONLY / UNKNOWN | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Facebook Page | cost | Graph API $0 (no price stated → UNKNOWN for any fee); Composio Hobby $0 | DOC_ONLY / UNKNOWN | https://composio.dev/pricing/platform |
| TikTok | discovery | `TIKTOK_LIST_VIDEOS` (public only, max 20), `TIKTOK_QUERY_VIDEOS`, `TIKTOK_QUERY_CREATOR_INFO` | DOC_ONLY | https://docs.composio.dev/toolkits/tiktok |
| TikTok | upload | Direct Post (`video.publish`) / Inbox (`video.upload`, ≤5 pending/24 h); unaudited → private only | DOC_ONLY | https://developers.tiktok.com/doc/content-posting-api-reference-direct-post ; https://developers.tiktok.com/doc/content-posting-api-reference-upload-video |
| TikTok | native schedule | **None via API**; TikTok Studio desktop 15 min–10 days (manual, Business account) | DOC_ONLY | https://developers.tiktok.com/doc/content-posting-api-get-started ; https://ads.tiktok.com/business/en-US/blog/introducing-video-scheduler-now-you-can-plan-tiktoks-in-advance |
| TikTok | status readback | `TIKTOK_FETCH_PUBLISH_STATUS` (publish_id) | DOC_ONLY | https://docs.composio.dev/toolkits/tiktok |
| TikTok | cancel | No delete/cancel endpoint documented | UNKNOWN | https://docs.composio.dev/toolkits/tiktok |
| TikTok | analytics | `TIKTOK_GET_USER_STATS`, per-video fields via query; no demographics | DOC_ONLY / UNKNOWN | https://docs.composio.dev/toolkits/tiktok |
| TikTok | OAuth | Composio managed OAuth **No** → own TikTok app required | DOC_ONLY | https://docs.composio.dev/toolkits/tiktok |
| TikTok | policy | Audit required for public; own-team utility tools unacceptable for audit; required UX (no-default privacy, toggles, commercial disclosure, consent, preview); `is_aigc` | DOC_ONLY | https://developers.tiktok.com/doc/content-sharing-guidelines |
| TikTok | media transport | FILE_UPLOAD (chunked) or PULL_FROM_URL from **verified domain** | DOC_ONLY | https://developers.tiktok.com/doc/content-posting-api-get-started |
| TikTok | cost | Own-app API $0 but private-only; Upload-Post TikTok ≥$24/mo; Buffer Free TikTok/API SEARCH_ONLY; manual TikTok Studio $0 → **MANUAL_REQUIRED** | DOC_ONLY / SEARCH_ONLY | https://www.upload-post.com/pricing ; https://buffer.com/pricing |

---

## 8. Open UNKNOWNs to resolve in A1 (still read-only where possible)
1. Composio YouTube: is there a video-details/status tool and a delete tool (unread schema parts)? Can Composio proxy-execute pass `status.publishAt`, `containsSyntheticMedia`, `selfDeclaredMadeForKids`?
2. Composio file staging: max upload size and TTL for staged files (YouTube video objects).
3. Google OAuth "Testing" mode refresh-token expiry / verification needs for `youtube.upload` for a single-owner app (not researched).
4. Buffer: official confirmation that Free plan includes TikTok and API access, and whether Buffer's TikTok integration is audited/public-posting (support.buffer.com returned 429).
5. TikTok inbox (draft) flow behavior for unaudited apps.
6. Meta: Graph-level AI-disclosure param for Reels; cancel semantics for scheduled reels; video size limits.
7. YouTube Analytics API quota (separate from Data API) — not researched.
