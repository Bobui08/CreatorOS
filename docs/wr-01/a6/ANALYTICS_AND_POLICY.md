# WR-01.A6: YouTube Analytics and data policy (S1, S2, S3, S4)

Code: commit `8481540`. Official sources are in `evidence/OFFICIAL_DOCS_2026-12-07.md`.

## What exists

| Part | Where | Status |
|---|---|---|
| Separate read-only grant: `yt-analytics.readonly` + `youtube.readonly`, its own vault ref `wr/<ws>/<ch>/youtube/analytics`. It reuses the upload OAuth client and refuses (and revokes) a grant for another channel. The success output says uploads are IMPOSSIBLE with this grant. | `packages/publishing/src/a5/live/youtube-oauth.ts` (`ANALYTICS_PROFILE`), publisher commands `yt-analytics-connect / -verify / -disconnect` | FIXTURE_VERIFIED (live connect NOT_RUN: needs the S13 release and the owner) |
| Sync broker: one GET per report to `youtubeanalytics.googleapis.com/v2/reports` (host and path allowlisted), `ids=channel==MINE`. Reports: day, top videos, country, age/gender, traffic source, device, retention per own video. The window ends today minus 3 days (48 to 72 h data settling). Limits: 90 days, 500 rows, 10 retention videos, 20 requests. On 429 or quota the sync stops and the remaining reports are SKIPPED with "NOT_RUN". 401/403 gives FORBIDDEN. Cells are validated per column. | `packages/publishing/src/a5/live/youtube-analytics.ts`, publisher `yt-analytics-sync <ws> <ch> [days]` | FIXTURE_VERIFIED |
| Channel identity: before syncing, the token's channel is read back (`readMyChannel`) and must equal the bound channel and the upload connection's channel. | `apps/cli/src/publisher-cli.ts` | FIXTURE_VERIFIED |
| Agent-side store: its own SQLite file `<dataDir>/analytics.db` (user_version 1). The app DB is not migrated, so S13 can still roll back to S12 and the owner DB v3 is untouched. Data is imported from the publisher outbox: revocations first, then syncs in time order. Duplicate runs are a no-op. A revised number is updated and counted. Data from another channel is refused, and so is a sync older than a revocation. | `packages/analytics/src/youtube-store.ts`, `AppService.importYoutubeOutbox` | FIXTURE_VERIFIED |
| Owner CSV import (YouTube Studio export): Date rows only; known columns; h:mm:ss parsed; Total row skipped; unknown columns reported. | `importStudioCsv`, `wr analytics youtube import-csv` | FIXTURE_VERIFIED |
| Views: CLI `wr analytics youtube <ch>`, HTTP `GET /api/channels/:ch/analytics/youtube`, MCP `analytics.youtube.status` (read-only), dashboard tab "Analytics". | apps/* | FIXTURE_VERIFIED |
| OAuth lifecycle estimate: Testing status gives 7-day refresh tokens. The state is OK, RECONNECT_SOON (within 2 days) or RECONNECT_REQUIRED. `yt-verify` prints it next to the live refresh result, which is the source of truth. | `oauthLifecycle` in `youtube-oauth.ts` | FIXTURE_VERIFIED |

## Policy rules applied

- **Missing data is never zero.** States are NOT_CONNECTED, REVOKED, ACCESS_BLOCKED (Google refused every report of the
  latest sync; the reason and the owner fix are shown), INSUFFICIENT_DATA (with a settle or privacy-threshold
  reason), STALE (more than 7 days since sync) or OK. Empty reports carry `NO_ROWS`. A value the API did not return
  shows as "n/a" with that reason.
- **Revenue:** always `NOT_AVAILABLE`. The grant has no monetary scope, the channel is not monetized, and no estimate is
  ever shown as actual revenue.
- **Affiliate:** no programme is connected, so no affiliate number exists. Deferral: a future import must carry the
  programme's own report file and its provenance (programme, period, currency). Nothing is inferred from clicks.
- **No derived metrics, no cross-owner aggregation:** values are stored and shown raw, per own video and per report,
  with YouTube's definitions (views vs. engaged views for Shorts). The learning engine's median is used only for a
  decision and is not presented as a metric.
- **Audience filters and cohorts:** country and age/gender are separate YouTube distributions. They are never joined
  (there is no "US 25 to 44" cohort), because the API does not provide that cross-tab.
- **Authorization re-check every 30 days:** `authorization.recheckDue` turns true at 30 days, and the dashboard shows
  it. Re-check means `yt-analytics-verify`.
- **Revocation:** `yt-analytics-disconnect` revokes at Google and writes a revocation file. On import, all API rows and
  runs for that channel are deleted at once (well inside the 7-day rule). Owner CSV imports are kept, because they are
  the owner's own export, not API data.
- **Freshness:** each row keeps its report, period and sync time. Data within 3 days of now is never requested.

## Live status

| Flag | Status | Why |
|---|---|---|
| Read-only consent | LIVE_VERIFIED | 2026-12-07 08:02Z: S13 installed, T12 closed. The token read back `UCrgeI-SKs7KxgWwgr3c4NKw` "Work Rewired" before the typed phrase. Scopes are exactly `youtube.readonly` + `yt-analytics.readonly`, and the output says `uploads: IMPOSSIBLE`. |
| Live sync | ran, 7 requests, 7 x `HTTP_403 accessNotConfigured` | The YouTube Analytics API is not enabled in the OAuth client's Google Cloud project (only the Data API was enabled in A5). No rows. Imported into an isolated agent store (`.tmp/a6/analytics-data`, not the owner DB v3) as ACCESS_BLOCKED. Evidence: `evidence/live-round3/`. |
| Round 4 | API enabled by the owner; 1 network failure (`FETCH_ERROR:TypeError` at the token refresh, no Analytics request sent); manual re-run OK | `day` OK with 28 rows (2026-11-07 to 2026-12-04, every value 0 as returned by YouTube). video, country, ageGender, trafficSource, device and retention are EMPTY (NO_ROWS). Import: 280 values, run `yts-4dbe7d3caf46104a`; the earlier refused run is a duplicate no-op. Agent status: `OK` (raw values, no derived metrics). |
| ANALYTICS_LIVE | YES (LIVE_VERIFIED, data empty) | The live path works end to end. Per-video data stays INSUFFICIENT_DATA: the only video is private and was uploaded 2026-12-06, after the settled window ends. |

## A6 unified completion: analytics depth and learning hardening (§7, §8)

| Change | Where | Status |
|---|---|---|
| Top-videos report follows `startIndex` pages while a page is full (200 rows), bounded by 3 pages, 500 rows and the 20-request cap. The report records `pages` and `truncated`; a failed later page keeps page 1 and says why (no retry); a 429 on a later page stops the sync. Additive contract fields. | `youtube-analytics.ts`, `contracts/analytics.ts` | FIXTURE_VERIFIED |
| Report combinations checked against the official channel-reports, dimensions and metrics pages (2026-12-07). All 7 specs use documented dimension/metric sets; Top videos keeps its required sort and `maxResults <= 200`. The `day` sort and the country sort/`maxResults` are not listed for those reports; they are marked "undocumented, accepted live in round 4" in the test, not claimed as documented. Country paging is off (one 250-row page covers every country). | `packages/publishing/test/youtube-analytics.test.ts` | TEST |
| Status split: `analyticsLive` (VERIFIED / ACCESS_BLOCKED / NOT_VERIFIED / REVOKED / AUTHORIZATION_EXPIRED / NOT_CONNECTED) is separate from `dataStatus` (AVAILABLE only with per-video rows; else INSUFFICIENT_DATA or NO_DATA). Round 4 data reads as **ANALYTICS_LIVE = VERIFIED, ANALYTICS_DATA_STATUS = INSUFFICIENT_DATA** (channel totals only, all zero). `freshness` FRESH/STALE (7 days). Revenue stays NOT_AVAILABLE. | `youtubeAnalyticsStatus`, dashboard Analytics tab | FIXTURE_VERIFIED |
| Authorization re-check (III.E.4.b): `authorization.state` OK (< 25 days), RECHECK_DUE (25 to 29), EXPIRED (30+). At 30 days every API value and run of that YouTube channel is deleted (CSV imports kept), the purge is recorded and audit-logged, and a sync whose re-check is 30+ days old is refused. This also bounds a revocation made in Google's own settings (III.D.2, 30 days), which the publisher only sees as a failed refresh. | `enforceYoutubeRetention`, `importYoutubeSync` | FIXTURE_VERIFIED |
| Revocation without a manual import: with `publisherOutboxDir` (or `WR_PUBLISHER_OUTBOX`), every analytics status read first applies that scope's revocation files and the 30-day retention rule (no network, idempotent, audit action `analytics.youtube.policy_purge`). Syncs are still imported only by the owner. | `AppService.youtubeAnalytics` | FIXTURE_VERIFIED |
| Learning `wr.learning/2`: arms are compared only inside one cohort (format, length bucket, audience); a cohort with < 3 counted videos is no baseline. Every decision is `ASSOCIATION_ONLY` with a confounder caveat and "associated with" wording. `allocateSlots` keeps 20 % exploration (at least 1 of 2+ slots) for weak, unclear and new arms; with no usable result all slots are exploration. | `packages/analytics/src/learning.ts` | FIXTURE_VERIFIED (no real per-video data exists yet) |

Known consequence (from the OAuth readiness review): in Testing mode the analytics grant needs a weekly re-consent, and
`yt-analytics-disconnect` before re-consent purges the stored API data. Re-running `yt-analytics-connect` without a
disconnect keeps it. See `OAUTH_LONG_TERM_READINESS.md`.
