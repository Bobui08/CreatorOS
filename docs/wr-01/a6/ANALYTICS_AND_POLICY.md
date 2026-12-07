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

- **Missing data is never zero.** States are NOT_CONNECTED, REVOKED, INSUFFICIENT_DATA (with a settle or privacy-threshold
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
| ANALYTICS_LIVE | NOT_RUN | Needs the S13 publisher release, a separate read-only consent by the owner (`yt-analytics-connect`) and a sync. These are the owner round-3 steps. T12 (fresh Windows token) must be verified first. |
| Expected first live result | INSUFFICIENT_DATA | The channel has one private video and no public video, and new or small channels sit below YouTube's privacy thresholds. |
