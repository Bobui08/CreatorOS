# YouTube Data API v3 — capability evidence

- Accessed: 2026-12-04 (public official docs only; no account, no API calls)
- API: YouTube Data API v3. Pages show no "last updated" date; the revision history runs to 2026-11-16.
- Method: WebFetch of official developers.google.com pages. Quotes are under 15 words; everything else is paraphrased.

| Claim | Value | Evidence level | Source URL |
|---|---|---|---|
| Upload endpoint | `POST https://youtube.googleapis.com/upload/youtube/v3/videos` (metadata-only URI fails with 400) | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos/insert |
| Max file size | 256 GiB | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos/insert |
| Accepted MIME | `video/*`, `application/octet-stream` | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos/insert |
| OAuth scopes for insert | any of `youtube`, `youtubepartner`, `youtube.force-ssl`, `youtube.upload` | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos/insert |
| OAuth scopes for delete | any of `youtube`, `youtubepartner`, `youtube.force-ssl` (`youtube.upload` NOT listed) | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos/delete |
| Resumable upload | POST `uploadType=resumable` with `X-Upload-Content-Length`/`-Type` → session URI in `Location` → PUT bytes → 201 + video resource. Status check: empty PUT with `Content-Range: bytes */TOTAL` → 308 + `Range`. 404 = session expired, restart. Chunks must be multiples of 256 KB (except last). Session lifetime finite, duration not stated | DOC_VERIFIED | https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol |
| Idempotency key for insert | None documented (no request-id/dedup parameter on insert) | UNSUPPORTED | https://developers.google.com/youtube/v3/docs/videos/insert |
| `snippet.title` | max 100 chars; no `<` or `>` | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| `snippet.description` | max 5,000 characters on current page (the brief's "5000 bytes" not confirmed; Composio's schema says bytes); no `<` or `>` | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| `snippet.tags` | 500 chars total (counted before filtering); separators between tags count; tags containing spaces count +2 (quoted). Overlong (>100), 1-char ASCII/Latin-1 and duplicate tags are silently dropped | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| `snippet.categoryId` | category id string, valid values from `videoCategories.list` | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| `status.privacyStatus` | `public` / `unlisted` / `private`; defaults to `public` on insert if omitted (account settings may force private) | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos ; https://developers.google.com/youtube/v3/revision_history |
| `status.publishAt` | ISO 8601 datetime; settable only if privacyStatus=`private` and video never published; past time = publish immediately | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| `status.containsSyntheticMedia` | boolean, for disclosing realistic altered/synthetic content; echoed in write responses, NOT returned by `videos.list` | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| `status.selfDeclaredMadeForKids` | boolean set on insert/update; returned by list only to channel owner | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| `paidProductPlacementDetails.hasPaidProductPlacement` | no longer defaults to `false` (2026-11-16); must be set explicitly to declare no paid placement | DOC_VERIFIED | https://developers.google.com/youtube/v3/revision_history |
| Unverified-project private lock (post-2020-07-28) | REMOVED on 2026-11-02: unverified projects are no longer restricted to private viewing mode | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos ; https://developers.google.com/youtube/v3/revision_history |
| Readback: `status.uploadStatus` | `uploaded`, `processed`, `failed`, `rejected`, `deleted` | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| Readback: `status.failureReason` | `conversion`, `invalidFile`, `emptyFile`, `tooSmall`, `codec`, `uploadAborted` | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| Readback: `processingDetails.processingStatus` | `processing`, `succeeded`, `failed`, `terminated` | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos |
| Quota: videos.insert | own bucket, 1 unit/call, default 100 calls/day (and 100/min) per project (granular buckets since 2026-06-01) | DOC_VERIFIED | https://developers.google.com/youtube/v3/docs/videos/insert ; https://developers.google.com/youtube/v3/determine_quota_cost |
| Quota: videos.list | 1 unit | DOC_VERIFIED | https://developers.google.com/youtube/v3/determine_quota_cost |
| Quota: videos.delete / videos.update | 50 units each | DOC_VERIFIED | https://developers.google.com/youtube/v3/determine_quota_cost |
| Default daily quota (general bucket) | 10,000 units/day (excludes search.list and videos.insert buckets) | DOC_VERIFIED | https://developers.google.com/youtube/v3/determine_quota_cost |
| videos.delete | deletes by `id`; returns 204 empty body. Irreversibility / recovery not stated | DOC_VERIFIED (recovery: UNKNOWN) | https://developers.google.com/youtube/v3/docs/videos/delete |
| Policy: express consent before write actions | user must expressly consent before insert/update/delete actions run (III.E.3.d) | DOC_VERIFIED | https://developers.google.com/youtube/terms/developer-policies |
| Policy: no automated uploads without prior specific consent | III.I.2 | DOC_VERIFIED | https://developers.google.com/youtube/terms/developer-policies |
| Policy: visibility option must be shown to user | III.E.3.f | DOC_VERIFIED | https://developers.google.com/youtube/terms/developer-policies |
| Policy: stored authorized API data | keep max 30 calendar days, then delete or refresh (III.E.4.c); user deletion requests honoured within 7 days (III.E.4.g); delete within 7 days after revocation (III.D.2.3) | DOC_VERIFIED | https://developers.google.com/youtube/terms/developer-policies |
| Policy: quota extension | requires API Compliance Audit (III.D.3) | DOC_VERIFIED (BLOCKED for us if >100 uploads/day needed) | https://developers.google.com/youtube/terms/developer-policies |
| Native cancel of scheduled publish (other than update/delete) | No dedicated cancel; options are `videos.update` (50 units) to change status, or `videos.delete` | DOC_VERIFIED (by absence) | https://developers.google.com/youtube/v3/docs/videos |

## Implications for the adapter

- Validate before upload: title ≤100 chars, description ≤5,000 chars (stay safe at ≤5,000 UTF-8 bytes too), no `<`/`>` in either; tags ≤500 chars by YouTube's counting rules (+1 per separator, +2 per tag containing a space). Reject rather than let YouTube silently drop tags.
- Scheduling: `publishAt` requires `privacyStatus=private`. Reject `publishAt` with public/unlisted. Reject past `publishAt` (YouTube would publish immediately).
- Always send `privacyStatus` explicitly. If omitted it defaults to public. The visibility choice must come from the user.
- Always send `selfDeclaredMadeForKids` and `containsSyntheticMedia` explicitly, plus `paidProductPlacementDetails.hasPaidProductPlacement` (no default since 2026-11-16).
- `containsSyntheticMedia` cannot be read back with `videos.list`. Store the value we sent and the insert response as the receipt.
- There is no idempotency key. A retry after an ambiguous failure can create a duplicate. Keep the resumable session URI and resume it with a status-check PUT. Never re-POST a new session unless the old one returned 404 or a permanent 4xx. Record the video id from the 201.
- Readback: `videos.list part=status,processingDetails` (1 unit). Map `uploadStatus` and `processingStatus` to the job state.
- Cancellation means `videos.delete` (50 units, destructive, needs the `youtube`/`force-ssl` scope, which `youtube.upload` alone does not give) or `videos.update` back to private without `publishAt`. Both need explicit user consent.
- Quota math: insert has its own bucket (default 100/day/project). Each job costs about 1 insert + N×1 list polls from 10k/day + 50 per delete/update.
- Unverified projects are no longer locked to private (since 2026-11-02). We still keep the user's chosen visibility.
- Policy: per-upload express consent, no unattended bulk automation, cached API data refreshed or deleted within 30 days.
