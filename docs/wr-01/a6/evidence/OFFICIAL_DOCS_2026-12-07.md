# Official documentation check (fetched 2026-12-07, read-only, no CLI run)

Most pages showed no "last updated" date. Items that could not be confirmed are marked UNVERIFIED.

## YouTube Analytics API v2 (reports.query)

- **Scopes.** The reports.query page says requests "now require access to the youtube.readonly scope", but its own scope table and code samples use `yt-analytics.readonly` (https://developers.google.com/youtube/analytics/reference/reports/query). The authorization guide accepts `yt-analytics.readonly` or `youtube.readonly` for non-monetary reports (https://developers.google.com/youtube/reporting/guides/authorization).
  - **Decision:** request `yt-analytics.readonly` + `youtube.readonly`, which satisfies both pages.
  - Monetary metrics need `yt-analytics-monetary.readonly` plus a YPP channel; otherwise the API returns HTTP 403 (revision history, 9 Sep 2026). **Not requested.**
- **Channel reports** (https://developers.google.com/youtube/analytics/channel_reports):
  - **day/month:** views, engagedViews, estimatedMinutesWatched, averageViewDuration, averageViewPercentage, likes, comments, shares, subscribersGained, subscribersLost.
  - **video:** `sort` is required; maxResults is at most 200.
  - **country:** the same core metrics.
  - **ageGroup/gender:** `viewerPercentage` only. The subscribed and unsubscribed segments each sum to 100%. Since 9 Mar 2026, `ageGroup` includes viewers estimated to be under 18.
  - **insightTrafficSourceType and deviceType:** views, engagedViews, estimatedMinutesWatched. Traffic source is limited to 50,000 video×days.
  - **elapsedVideoTimeRatio:** audienceWatchRatio. Requires a `video==<single id>` filter.
- **Latency:** "typically 48 to 72 hours". Privacy thresholds are not published (https://developers.google.com/youtube/analytics/data_model).
- **Quota:** 1 unit per request (https://developers.google.com/youtube/analytics/migration). The default daily quota is UNVERIFIED.
- **Shorts and views definitions** (https://developers.google.com/youtube/analytics/revision_history):
  - 31 Mar 2025: a Shorts view counts every start or replay.
  - 30 Apr 2025: the API `views` uses the new count; `engagedViews` keeps the old one.
  - 27 Aug 2026: public views for all formats count when playback begins; earnings stay based on engaged views.
  - 16 Nov 2026: co-viewers are included.
  - **Consequence:** never mix `views` and `engagedViews` without labels.

## YouTube API Services Developer Policies (https://developers.google.com/youtube/terms/developer-policies)

- **III.E.4 storage:** analytics data from the user's own authorized account may be kept as long as necessary, but authorization must be re-checked at least every 30 days. Other user-account data must be refreshed or deleted within 30 days.
- **III.D.2 revocation:** if access is revoked in our client, revoke the token immediately and delete the data within 7 days. If it is revoked through Google's settings, delete within 30 days.
- **III.E.4.h:** no new derived metrics and no independently calculated substitutes. Any non-YouTube metric needs a clear and prominent disclosure.
- **III.E.2:** data from different content owners must not be aggregated together.
- **III.A / III.F:** link the YouTube Terms of Service; the privacy policy must link to the Google Privacy Policy and explain revocation; attribute YouTube as the source.

## Google OAuth

- **Testing mode:** at most 100 test users. Refresh tokens expire 7 days after consent unless the only scopes are name, email or profile (https://support.google.com/cloud/answer/15549945, https://developers.google.com/identity/protocols/oauth2).
- **Verification exemptions:**
  - *Personal mode:* the creator is the only user; no 100-user cap and no 7-day expiry. It cannot be converted later.
  - Apps with fewer than 100 users (the unverified-app warning still shows).
  - Development and testing apps.
  - Internal (Workspace) apps.
  - Source: https://support.google.com/cloud/answer/13464323. Whether YouTube scopes are classified as sensitive is UNVERIFIED.
- **YouTube API Services Audit:** a separate, terms-based process, needed above the default quota or when YouTube requests it (https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits).
- **Private-upload rule reversed:** on 2 Nov 2026, uploads from unverified projects stopped being restricted to private, and the API default is now `public` (https://developers.google.com/youtube/v3/revision_history). **The publisher must keep sending `privacyStatus: private` explicitly.**

## videos.insert (https://developers.google.com/youtube/v3/docs/videos, …/videos/insert, …/guides/using_resumable_upload_protocol)

- **publishAt:** ISO 8601; only allowed for a private video that was never published. A time in the past publishes immediately.
- **Quota:** its own "Video Uploads" bucket at 1 unit per call; the default is 100 per day and 100 per minute per project. Other calls share a 10,000-units-per-day bucket.
- **Resumable completion:** the docs say HTTP 201. The A5 live run received 200 with an id, which is why completion is settled by readback.

## Fallback candidates

- **Gemini CLI:** latest v0.72.0; the installed version is 0.1.7. Free individual access moved to **Antigravity CLI** on 18 Jun 2026. Gemini CLI now needs Code Assist Standard/Enterprise, a paid API key or Vertex. Headless mode: `-p`, `--output-format json`, `--approval-mode`, `--sandbox` (https://github.com/google-gemini/gemini-cli, https://geminicli.com/docs/cli/headless/). **Not eligible: no zero-cost path.**
- **OpenAI Codex CLI:** `codex exec` is headless; `--json` and `--output-schema <file>` are available; it can authenticate with a ChatGPT sign-in, and an API key is recommended for CI (https://learn.chatgpt.com/docs/non-interactive-mode). It is not installed here.

## Facebook and TikTok (no change to the flags)

- **Facebook Reels:** Pages only. Needs `pages_show_list`, `pages_read_engagement` and `pages_manage_posts`; limited to 30 API posts per 24 hours and 3–90 s length (https://developers.facebook.com/docs/video-api/guides/reels-publishing). Whether App Review is required is UNVERIFIED. **FACEBOOK_LIVE = BLOCKED.**
- **TikTok:** content from unaudited clients is restricted to SELF_ONLY/private, for at most 5 users per 24 hours (https://developers.tiktok.com/doc/content-posting-api-get-started, …/content-sharing-guidelines). **TIKTOK = MANUAL_REQUIRED.**
