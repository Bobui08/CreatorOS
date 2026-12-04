# TikTok Content Posting API — capability evidence

- Accessed: 2026-12-04 (public official docs only; no account, no API calls)
- API: Content Posting API v2 (`open.tiktokapis.com/v2/...`). The Content Sharing Guidelines page was last updated 2026-11-30.
- The brief's URL `/doc/content-posting-api-guidelines/` returned 404. It is now at `/docs/en/content-sharing-guidelines`.
- Quotes are under 15 words; everything else is paraphrased.

| Claim | Value | Evidence level | Source URL |
|---|---|---|---|
| Direct Post init | `POST https://open.tiktokapis.com/v2/post/publish/video/init/`, scope `video.publish`, user access token | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |
| Upload (inbox/draft) flow scope | `video.upload` (the user finishes the post in the TikTok app) | UNKNOWN (named only in Composio docs; TikTok Upload reference not read) | https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video |
| Unaudited clients: private only | All content from unaudited clients restricted to private viewing; `SELF_ONLY` only; posting account must be private (else `unaudited_client_can_only_post_to_private_accounts`) | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-posting-api-get-started ; https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |
| Unaudited user cap | up to 5 users posting per 24 h | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-sharing-guidelines |
| Per-creator posting cap | typically about 15 posts/day/creator (audited and unaudited); errors `spam_risk_too_many_posts`, `reached_active_user_cap` | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-sharing-guidelines ; https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |
| Audit to lift restriction | required | DOC_VERIFIED (BLOCKED for us: no audited app) | https://developers.tiktok.com/docs/en/content-posting-api-get-started |
| Creator info required | must fetch latest creator info when rendering the post page, show the creator nickname, respect `privacy_level_options` and `max_video_post_duration_sec`, and stop if the creator can't post | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-sharing-guidelines |
| Privacy: no default | user picks privacy manually from a dropdown; no default value | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-sharing-guidelines |
| `privacy_level` values | `PUBLIC_TO_EVERYONE`, `MUTUAL_FOLLOW_FRIENDS`, `FOLLOWER_OF_CREATOR`, `SELF_ONLY` (must be one of creator_info options) | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |
| Interaction toggles | comment/duet/stitch unchecked by default; greyed out if creator disabled them (`disable_comment`, `disable_duet`, `disable_stitch`) | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-sharing-guidelines |
| Commercial content disclosure | toggle off by default; when on, user must tick "Your brand" (label "Promotional content") and/or "Branded content" (label "Paid partnership"); publish disabled if none ticked; branded content cannot be private. API: `brand_organic_toggle`, `brand_content_toggle` | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-sharing-guidelines ; https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |
| Consent declaration | show "By posting, you agree to TikTok's Music Usage Confirmation" (branded content: also link the Branded Content Policy); send media only after express consent | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-sharing-guidelines |
| Preview, processing notice, editable text, no watermark | required; user must be able to edit preset title/hashtags; no added logos/watermarks/promo text | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-sharing-guidelines |
| AIGC field | `is_aigc` boolean (optional) → label "Creator labeled as AI-generated" | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |
| Caption (`title`) limit | 2,200 UTF-16 runes | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |
| Native scheduling | no scheduling field in Direct Post schema | UNSUPPORTED | https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |
| Source modes | `FILE_UPLOAD` (`video_size`, `chunk_size`, `total_chunk_count`; PUT to `upload_url`, valid ~1 h) or `PULL_FROM_URL` (domain/prefix ownership verification required, HTTPS, no redirects) | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post ; https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide |
| Video specs | MP4/WebM/MOV; H.264 (rec.)/H.265/VP8/VP9; 23–60 fps; 360–4096 px each side; ≤4 GB; up to 10 min (creator's `max_video_post_duration_sec` governs) | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide |
| Chunk rules | <5 MB single chunk; >64 MB must chunk; chunks 5–64 MB (last ≤128 MB); 1–1000 chunks, sequential | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-posting-api-media-transfer-guide |
| Rate limit (init) | 6 requests/min per user access token (429 `rate_limit_exceeded`) | DOC_VERIFIED | https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |
| Status readback | Get Post Status endpoint by `publish_id` (fields not read in detail) | DOC_VERIFIED (field list: UNKNOWN) | https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |
| Cancel / delete a post via API | not documented in pages read | UNKNOWN | https://developers.tiktok.com/docs/en/content-posting-api-get-started |
| Idempotency key | none documented | UNSUPPORTED (by absence) | https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post |

## Implications for the adapter

- We have no audited client. Any API Direct Post is SELF_ONLY on a private account, capped at 5 users/24 h. Public posting is BLOCKED. Conclusion: TikTok = **MANUAL_REQUIRED** for public publishing (fail closed). At most an opt-in private test/draft path.
- Even after an audit, the required UX (live creator info, manual privacy choice with no default, unchecked interaction toggles, commercial disclosure, consent text, preview) needs a human at post time. Unattended scheduled posting does not fit the guidelines. There is no native scheduling.
- Send `is_aigc` explicitly. Validate the caption against 2,200 UTF-16 code units. Check duration against creator `max_video_post_duration_sec`.
- Persist `publish_id` after init and never re-init the same job (no idempotency key). Poll status with backoff and respect 6 init/min per token.
- Prefer `FILE_UPLOAD`. `PULL_FROM_URL` needs a domain we've verified in the TikTok portal.
- Cancellation is UNKNOWN or unsupported. Treat it as manual.
