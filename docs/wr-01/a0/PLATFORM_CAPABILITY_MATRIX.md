# WR-01 A0 — Platform Capability Matrix (checked 2026-12-03)

The full per-claim source table is in `evidence/research/TRACK_B_PLATFORMS.md` §7, and the URL fetch log is in `evidence/research/TRACK_B_SOURCES.txt`. Machine-readable version: `platform-capabilities.json`.

**Evidence ceiling for A0:** DOC_ONLY. No account was connected, no schema was fetched through an authorized Composio session, and no live read or write was made. Every live column is **LIVE_READ_ONLY: NOT_RUN** and **LIVE_WRITE: NOT_RUN**.

## Verdict per platform
| Platform | A0 verdict | Automated route | Gap / blocker | Fallback |
|---|---|---|---|---|
| YouTube | **CONDITIONAL** | Upload is possible via Composio, but native schedule (`status.publishAt`) and AI disclosure (`containsSyntheticMedia`) are **not in the Composio upload/update schema**. The direct Data API supports both. | A direct YouTube API adapter needs an ADR plus owner approval (D-03), or proof that Composio proxy-execute carries those fields. Status readback via Composio `YOUTUBE_GET_VIDEO_DETAILS_BATCH` is DOC-supported (review F-10). Reconcile marker strategy is unproven (no insert idempotency). | Upload private through Composio, then the owner sets the schedule in YouTube Studio |
| Facebook Page Reels | **CONDITIONAL (best documented)** | Composio `FACEBOOK_PUBLISH_PAGE_REEL` with `video_state=SCHEDULED`, `scheduled_publish_time` (>10 min, ≤29 days) and `is_ai_generated` | Status readback through Composio UNKNOWN (Graph `?fields=status` documented). Cancel for a scheduled Reel UNKNOWN. Limit: 30 API Reels per 24 hours | Manual scheduling in Meta Business Suite |
| TikTok | **MANUAL_REQUIRED** | None compliant at $0. The API has no scheduling. An own-app client stays unaudited, so posts are SELF_ONLY. TikTok's guidelines list "utility to upload to accounts you or your team manage" as unacceptable for audit | Upload-Post Free excludes TikTok. Buffer Free + TikTok + API is SEARCH_ONLY (pages returned 429) | Export MP4 + caption + AIGC/commercial checklist; the owner schedules in TikTok Studio desktop (15 min–10 days ahead, Business account) |

## Capability grid (summary)
| Capability | YouTube | Facebook Page | TikTok |
|---|---|---|---|
| Discovery / account binding | Composio list channels; `channels.list` (1 unit) — DOC_ONLY | `FACEBOOK_LIST_MANAGED_PAGES` — DOC_ONLY | `TIKTOK_QUERY_CREATOR_INFO` — DOC_ONLY (own app) |
| Upload | insert 1 unit, own bucket 100/day (DOC_ONLY, changed 2026-06-01). Unverified projects may upload public since **2026-11-02** (DOC_ONLY; recent, so re-check) | 3-phase Reels upload, 3–90 s, 9:16 — DOC_ONLY | private-only unaudited — DOC_ONLY |
| Native schedule | API yes (`private` + `publishAt`, never published); **Composio no** | yes | **no API**; Studio manual |
| Status readback | `videos.list part=status,processingDetails` — DOC_ONLY; Composio `YOUTUBE_GET_VIDEO_DETAILS_BATCH` (parts incl. status, processingDetails) — DOC_ONLY (found by independent review F-10; the research pass missed it). Note: `containsSyntheticMedia` is not returned by `videos.list`, so the disclosure cannot be read back | `?fields=status` phases — DOC_ONLY | `TIKTOK_FETCH_PUBLISH_STATUS` — DOC_ONLY |
| Cancel scheduled | update/delete 50 units; clear-publishAt semantics UNKNOWN | Composio delete/reschedule post — DOC_ONLY; Reel-specific UNKNOWN | none documented |
| Analytics | Analytics API: country report and age/gender report are **separate**; age/gender gives `viewerPercentage` only; 48–72 h lag | video_insights Reel metrics; demographics UNKNOWN | user stats + per-video fields; no demographics |
| OAuth | Composio managed (shared quota) or **BYO Google project (recommended)**; refresh-token expiry in Testing mode UNKNOWN | Composio managed or BYO Meta app (owner role avoids App Review — inference) | own TikTok app required |
| Disclosure fields | `containsSyntheticMedia`, `selfDeclaredMadeForKids`, `paidProductPlacementDetails` (API only) | `is_ai_generated` (Composio); branded content `sponsor_*` | `is_aigc`, `brand_content_toggle`, `brand_organic_toggle` + required consent UX |
| Media transport | Composio stages file to its S3 (`s3key`); auto file handling is off by default; size/TTL UNKNOWN | local rupload or public `file_url` | chunked FILE_UPLOAD or PULL_FROM_URL (verified domain) |
| Cost | $0 within default quota; Composio Hobby $0 (100K calls/mo, pauses at cap — VENDOR-MKT) | $0; Composio Hobby | $0 manual; automated aggregators ≥ $24/mo |

## Offline semantics (all platforms)
- REMOTE_SCHEDULED means our readback confirmed the remote id, time and account. The post will go live while the laptop is off, paused or emergency-stopped. The UI must list such posts and offer cancellation through a supported API, then verify the result.
- LOCAL_QUEUED promises nothing while the machine sleeps. After restart, reconcile first. Slots past the grace period become MISSED_SCHEDULE and are never auto-posted late (spike T-02).

## Canary plan (NOT RUN — needs separate owner approval per item)
1. YouTube: bind the exact channel `@WorkRewiredMedia` (verify the channel ID through `channels.list mine=true`), upload a 5 s synthetic original asset with explicit `privacyStatus=private` and no `publishAt`, then read back status. Next, a separate canary with `publishAt` = now + 2 days: read back, then **cancel** (set private/delete), and verify.
2. Facebook: bind the exact Page ID, then upload a Reel with `video_state=DRAFT`, then read back status. A separate scheduling canary follows: SCHEDULED + readback + delete.
3. TikTok: no API canary. Dry-run the manual export package only.
No canary is public. No canary runs in parallel against the same target.

## Monthly approval vs mandated consent
A monthly owner approval does **not** replace per-post consent where a platform requires it. That covers TikTok's required consent UX and music-usage confirmation, and any future YouTube or Meta prompt. The publisher therefore models `consentRequired` per platform capability snapshot.

## Scenario load (ESTIMATE, not quota fact)
30 YT + 30 FB + 30 TikTok-manual per month: YouTube ≈ ≤120 general units/day peak (of 10,000) and 1 of 100 uploads/day. Composio < ~2,000 calls/month. Meta: 1 of 30 Reels per day. Storage: about 30 masters × roughly 5–40 MB each (the A0 probe was 0.12 MB for 5 s draft-quality synthetic; real content with voice is larger), so roughly ≤ 1.5 GB per month. Measure in A4.
