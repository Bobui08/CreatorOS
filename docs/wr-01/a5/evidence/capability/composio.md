# Composio — capability evidence

- Accessed: 2026-12-04 (public docs and pricing page only; no account, no API key, no calls)
- API: Composio backend `https://backend.composio.dev/api/v3.1`. The toolkit pages show no toolkit version numbers.
- Quotes are under 15 words; everything else is paraphrased.

| Claim | Value | Evidence level | Source URL |
|---|---|---|---|
| Free tier (Hobby) price | $0, no credit card; hard-capped, usage pauses at cap ("never produces a surprise bill") | DOC_VERIFIED | https://composio.dev/pricing/platform |
| Free tier tool calls | 100K/month (pauses at cap); 50K trigger events/month; 2,000 req/min | DOC_VERIFIED | https://composio.dev/pricing/platform |
| Pro tier | $29/mo, 100K calls then $0.0003/call, spend caps per meter | DOC_VERIFIED | https://composio.dev/pricing/platform |
| Audit logs (Hobby) | last 30 days | DOC_VERIFIED | https://composio.dev/pricing/platform |
| Zero data retention | not on Hobby; Pro add-on (+$0.0001/call); Enterprise included | DOC_VERIFIED | https://composio.dev/pricing/platform |
| Payload retention period (non-ZDR) | not stated | UNKNOWN | https://composio.dev/pricing/platform |
| YouTube upload actions | `YOUTUBE_UPLOAD_VIDEO` (`videoFilePath` object, `title`, `description`, `tags`, `categoryId`, `privacyStatus`, all required) and `YOUTUBE_MULTIPART_UPLOAD_VIDEO` (`videoFile` object, `title`, `description`, `categoryId`, `privacyStatus` required; `tags` optional) | DOC_VERIFIED | https://docs.composio.dev/toolkits/youtube |
| YouTube upload input | file *object* (staged file descriptor `{name, mimetype, s3key}`), not a URL. The SDK can auto-stage local paths/URLs only with the `dangerously...AutoUploadDownloadFiles` flag, and local paths must sit in an allowlisted dir (default `~/.composio/temp`) | DOC_VERIFIED | https://docs.composio.dev/toolkits/youtube ; https://docs.composio.dev/docs/tools-direct/executing-tools ; https://docs.composio.dev/reference/changelog#2026-04-09 |
| YouTube `publishAt` | absent from upload schemas (and from `YOUTUBE_UPDATE_VIDEO`) | UNSUPPORTED | https://docs.composio.dev/toolkits/youtube |
| YouTube `containsSyntheticMedia` / `selfDeclaredMadeForKids` | absent from upload schemas | UNSUPPORTED | https://docs.composio.dev/toolkits/youtube |
| YouTube readback / delete | `YOUTUBE_GET_VIDEO_DETAILS_BATCH`, `YOUTUBE_LIST_CHANNEL_VIDEOS`, `YOUTUBE_DELETE_VIDEO` exist (schemas not read) | DOC_VERIFIED (slugs only) | https://docs.composio.dev/toolkits/youtube |
| YouTube upload output | `{ data: string, error?: string, successful: boolean }` (data is an untyped string) | DOC_VERIFIED | https://docs.composio.dev/toolkits/youtube |
| YouTube managed OAuth quota | docs recommend your own Google OAuth app for production, since the managed app's quota may be shared | DOC_VERIFIED | https://docs.composio.dev/toolkits/youtube |
| Facebook Reels action | `FACEBOOK_PUBLISH_PAGE_REEL`: `page_id`, exactly one of `video` (file object) / `file_url`, `video_state` DRAFT/SCHEDULED/PUBLISHED, `scheduled_publish_time`, `is_ai_generated`, title/description/place | DOC_VERIFIED | https://docs.composio.dev/toolkits/facebook |
| Facebook other | `FACEBOOK_CREATE_VIDEO_POST`, `FACEBOOK_LIST_PAGE_REELS`, `FACEBOOK_DELETE_POST` (permanent), `FACEBOOK_RESCHEDULE_POST`; personal profiles not supported | DOC_VERIFIED | https://docs.composio.dev/toolkits/facebook |
| TikTok post actions | `TIKTOK_UPLOAD_VIDEO` (`file_to_upload` object, `publish` bool, `privacy_level`, `is_aigc`, `disable_*`, brand toggles), `TIKTOK_PUBLISH_VIDEO` (`video_url` pull), `TIKTOK_FETCH_PUBLISH_STATUS`, `TIKTOK_QUERY_CREATOR_INFO`; unaudited apps SELF_ONLY | DOC_VERIFIED | https://docs.composio.dev/toolkits/tiktok |
| Target account binding | tools are scoped to a `user_id` whose connected account is used; `connected_account_id` documented for proxy execute (and required alongside `user_id` checks under 2FA) | DOC_VERIFIED | https://docs.composio.dev/docs/tools-direct/executing-tools |
| File staging storage | Composio object storage via presigned S3 URLs (`POST /files/upload/request`, then PUT); region/bucket not named | DOC_VERIFIED | https://docs.composio.dev/reference/api-reference/files |
| Staged file size limit (upload) | not stated (auto-download cap 100 MiB) | UNKNOWN | https://docs.composio.dev/docs/tools-direct/executing-tools |
| Staged file retention / deletion | no upload-file TTL or delete endpoint documented; staged files described as short-lived (an s3key 404 means expired); Drive-download staging deleted after about 1 day | UNKNOWN (upload TTL) | https://docs.composio.dev/reference/api-reference/files ; https://docs.composio.dev/kb/guide/mcp-tool-router-files ; https://docs.composio.dev/kb/guide/toolkits-googledrive |
| Idempotency / dedup on execute | none documented | UNSUPPORTED (by absence) | https://docs.composio.dev/docs/tools-direct/executing-tools |
| Scheduling by Composio itself | not documented (only provider-native fields passed through) | UNKNOWN | https://docs.composio.dev/toolkits/youtube |
| Cancellation of an in-flight execute | not documented | UNKNOWN | https://docs.composio.dev/docs/tools-direct/executing-tools |

## Implications for the adapter

- Cost: Hobby is $0 and hard-capped. A capped plan can't create a bill, so cost is DOC_VERIFIED $0. Still record calls per job.
- YouTube via Composio cannot set `publishAt`, `containsSyntheticMedia` or `selfDeclaredMadeForKids`. That fails our disclosure/scheduling requirements, so YouTube via Composio = immediate-or-private upload only, without AI disclosure. Fail closed: prefer the direct YouTube API, or mark scheduling/disclosure unsupported on this path.
- Upload needs the video bytes staged into Composio's S3 (third-party storage, retention UNKNOWN, no delete endpoint, ZDR not on free tier). That needs explicit user consent and a data-handling note. Never enable the `dangerously...` auto-upload flag globally. Stage explicitly from an allowlisted dir.
- There is no idempotency key. Persist the provider id from the result and never auto-retry an execute whose outcome is unknown. Read back via list/details tools first.
- Bind each publish to an explicit `user_id` and connected account. Verify the target (channel/page) before execute.
- Facebook via Composio supports `video_state`/`scheduled_publish_time`/`is_ai_generated`, so it is viable for Pages. TikTok via Composio inherits TikTok's unaudited SELF_ONLY limit.
