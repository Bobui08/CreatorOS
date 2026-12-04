# Facebook Pages / Reels — capability evidence

- Accessed: 2026-12-04 (public official docs only; no account, no API calls)
- Graph API current version: v27.0, released 2026-11-04 (changelog). Reels guide examples use v27.0 (one older example still shows v18.0).
- Quotes are under 15 words; everything else is paraphrased.

| Claim | Value | Evidence level | Source URL |
|---|---|---|---|
| Current Graph API version | v27.0 (2026-11-04); previous v26.0 (2026-07-29) | DOC_VERIFIED | https://developers.facebook.com/docs/graph-api/changelog |
| Reels upload phases | 1) `POST /{page-id}/video_reels upload_phase=start` → `video_id` + `upload_url`; 2) `POST rupload.facebook.com/video-upload/{video-id}` with `offset`/`file_size` headers (or `file_url` header for hosted file); 3) `POST /{page-id}/video_reels upload_phase=finish` with `video_id` + `video_state` (the text says "complete", the examples say `finish`) | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Hosted `file_url` rules | http/https only, no auth-protected URLs; host must allow `facebookexternalhit/1.1` in robots.txt; fbcdn URLs rejected | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Resume interrupted upload | read `bytes_transfered` from status, use as new `offset` | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Token | Page access token from a user who can perform the `CREATE_CONTENT` task on the Page | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Required permissions | `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| `video_state` | `DRAFT`, `SCHEDULED`, `PUBLISHED` | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| `scheduled_publish_time` | Unix timestamp; >10 min ahead and ≤29 days ahead; requires `video_state=SCHEDULED` | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Status readback | `GET /{video-id}?fields=status`: `video_status` (`uploading`, `upload_complete`, `upload_failed`, `processing`, `ready`, `error`, `expired`), `uploading_phase`, `processing_phase`, `publishing_phase` (`publish_status` draft/scheduled/published/error, `publish_time`) | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Reels specs | 9:16; 1080x1920 recommended, 540x960 min; 24–60 fps fixed; 3–90 s (60 s if published as a Page story); .mp4 recommended, H.264/H.265 (VP9/AV1 ok); AAC-LC stereo 48 kHz ≥128 kbps | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Spec error codes | 1363040 aspect, 1363127 resolution, 1363128 duration, 1363129 frame rate | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Rate limit | 30 API-published reels per Page per moving 24 h (on the publish endpoint); Meta advises apps to enforce it themselves, including for scheduled posts | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Privacy | Page reels are implicitly public; offer only "Public" | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| `description` / `title` length limits | none documented | UNKNOWN | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| AI label field | `is_ai_generated` boolean (default false) on the publish call | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Personal profile publishing | Not supported: the Reels API covers Pages only, and `publish_actions` was retired 2018-08-01 | UNSUPPORTED | https://developers.facebook.com/docs/video-api/guides/reels-publishing ; https://developers.facebook.com/ads/blog/post/2018/04/24/platform-product-changes/ |
| App Review | Standard Access works only for users with a role on the app. Advanced Access (any user) needs App Review per permission plus Business Verification | DOC_VERIFIED (Advanced Access: BLOCKED for us) | https://developers.facebook.com/docs/graph-api/overview/access-levels ; https://developers.facebook.com/docs/permissions |
| Delete permission | `pages_manage_posts` covers deleting Page posts/videos | DOC_VERIFIED | https://developers.facebook.com/docs/permissions |
| `DELETE /{video-id}` semantics | not documented on the Video reference page | UNKNOWN | https://developers.facebook.com/docs/graph-api/reference/video/ |
| Cancel a scheduled reel | no documented dedicated cancel; only delete or state change, and those semantics are not documented for reels | UNKNOWN | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Idempotency key | none documented; a `video_id` from the start phase identifies the upload session | UNSUPPORTED (by absence) | https://developers.facebook.com/docs/video-api/guides/reels-publishing |
| Copyright check | runs at upload; read `copyright_check_information` (needs `pages_read_engagement`) | DOC_VERIFIED | https://developers.facebook.com/docs/video-api/guides/reels-publishing |

## Implications for the adapter

- Target must be a Page id with a Page access token. Reject personal-profile targets.
- Pre-validate media before start: 9:16, ≥540x960, 24–60 fps fixed, 3–90 s, AAC 48 kHz. Fail closed on the spec error codes.
- Scheduling: `video_state=SCHEDULED` + `scheduled_publish_time` in (now+10 min, now+29 days]. Reject outside the window. Use Unix seconds.
- Enforce a local counter of ≤30 API-published reels per Page per rolling 24 h, counting scheduled ones.
- Persist `video_id` right after the start phase. On retry, read `status` and resume from `bytes_transfered`. Never call start again for the same job (no idempotency key).
- Readback: poll `fields=status` and map `video_status` plus `publishing_phase.publish_status` to job state.
- Send `is_ai_generated` explicitly. Offer only public visibility.
- With no App Review / Business Verification, only accounts with a role on our Meta app can be used (Standard Access). That is fine for owner-operated Pages, BLOCKED for third parties.
- Cancellation and delete semantics for reels are UNKNOWN. Treat cancel as unsupported (manual) until verified.
- No documented caption length limit. Apply a conservative local cap and record it as an assumption.
