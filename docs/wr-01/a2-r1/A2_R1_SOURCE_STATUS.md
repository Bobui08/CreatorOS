# A2.R1 source status

Read 2026-12-03. $0 cost. No key, account, OAuth or sign-in was created. No live data request was made: public read is still OFF, and every test uses a mock transport.

## Summary

| Source | Status | Cost | Credential | Path into WR |
|---|---|---|---|---|
| YouTube Data API v3 | **AVAILABLE_PENDING_OWNER_KEY**, plus a terms review before use in derived metrics (see below) | Free within quota | API key only (no OAuth) | `wr research youtube` writes CSVs in `wr.youtube-channels/1` / `wr.youtube-videos/1` -> staged preview -> owner commit |
| Google Trends | **CSV_FALLBACK** (primary). Official API is alpha, application-only: **BLOCKED** | Free | None | Owner export -> `wr.trends-csv/1` ([TRENDS_EXPORT_GUIDE.md](TRENDS_EXPORT_GUIDE.md)) |
| Hacker News (Algolia / Firebase) | Reused from A2: NOT_RUN until public read is ON | Free | None | `wr research collect --hn` |
| GitHub REST (unauthenticated) | Reused from A2: NOT_RUN until public read is ON | Free (60 req/h per IP) | None | `wr research collect --github` |
| vidIQ (optional) | **NOT_CHECKED**: no existing access was found, and nothing was signed up | Unknown | n/a | Owner CSV export only (`creator-tools`) |

## YouTube Data API v3

- **Quota.** Default 10,000 units/day per project, shared by all endpoints except `search.list` and `videos.insert`, which each get their own 100 calls/day. Quota resets at midnight Pacific. `channels.list`, `playlistItems.list` and `videos.list` cost 1 unit each. Every request costs at least 1 unit, invalid ones included. Sources: https://developers.google.com/youtube/v3/determine_quota_cost and https://developers.google.com/youtube/v3/getting-started (read 2026-12-03).
- **Adapter** (`packages/research/src/youtube-api.ts`):
  - Calls only `channels.list`, uploads-playlist `playlistItems.list` and `videos.list`. `search.list` is not on the allowlist.
  - Caps per run: at most 5 channels, 100 video rows, 2 concurrent requests and 50 ids per call.
  - Quota: the up-front estimate must fit the hard cap (30 units/run). Every transport call is counted against the cap, retries included.
  - The request cache defaults to a 6 h TTL (24 h max). It lives in `<dataDir>/research-cache/youtube`. Its key is the request URL without the API key.
- **Gate.** By default the adapter returns `BLOCKED` and makes zero requests. It runs only when all three hold: public read is ON, `WR_YOUTUBE_API_KEY` is set, and `--owner-confirm=yes` is passed.
- **Key handling.**
  - The key is read from the environment only.
  - It is sent only in the `x-goog-api-key` header, and only to the `www.googleapis.com` route. A `key=` in the URL is refused.
  - It is never written to the cache, CSVs, receipts, logs or errors. Errors are redacted.
- **Provenance.**
  - `observed_at` is the fetch time; a cache hit keeps the original fetch time.
  - Each video gets a watch URL, and the receipt lists every request with the key stripped.
  - Subscribers are `ROUNDED`, or `HIDDEN` when the channel hides them.
- **No fabrication.**
  - Format is `long` only when the duration exceeds 180 s, since a Short is at most 180 s. An explicit owner override can set the format. Otherwise it stays `unknown`.
  - The adapter fetches no view history and no demographics.
- **Terms and retention.** Source: YouTube API Services Developer Policies, https://developers.google.com/youtube/terms/developer-policies (read 2026-12-03; the page shows no last-updated date).
  - III.E.4: non-authorized API data, statistics such as subscriber counts included, must not be stored longer than 30 calendar days. After that it must be refreshed or deleted. Stored data should stay consistent with YouTube.
  - III.E.4.h: API data must not be used to create new or derived metrics.
  - III.L: derived-metric and data-storage permissions are limited to audited, approved developers from 2026-06-01.
  - III.E.2: API data from different content owners must not be aggregated, and must not be used for insights into YouTube usage.
  - **Consequence: OPEN, owner/lead decision.**
    - Competitor outlier ratios and views/day computed from API rows are derived metrics across content owners. Treat API rows as display-only, and do not feed them to OUTLIERS/SCORE, until the owner reviews the terms.
    - A2 research tables are append-only, so a 30-day delete/refresh needs a storage decision. No migration was made.
- **Owner action (the only one).**
  1. Google Cloud console -> select or create a project -> APIs & Services -> Library -> enable **YouTube Data API v3**.
  2. Credentials -> Create credentials -> **API key**.
  3. Edit the key -> API restrictions -> **Restrict key -> YouTube Data API v3** only. No OAuth consent screen and no OAuth client are needed.
  4. Keep the key out of git. Set it only in the shell session that runs the canary.
  5. If Cloud asks for billing, stop. The default quota does not need it.
- **Read-only canary for the owner to approve. NOT RUN.** It spends about 3 units of the 10,000/day. `canary.json` is `{"channels":[{"channelId":"UC<one public channel id>","relevance":3,"relevanceReason":"canary"}],"maxVideosPerChannel":1}`.

```powershell
$env:WR_YOUTUBE_API_KEY = '<key>'          # this shell only
pnpm wr research sources public-read on    # owner decision; OFF today
pnpm wr research youtube work-rewired --file canary.json --out .tmp/yt-canary --owner-confirm=yes
pnpm wr research sources public-read off
Remove-Item Env:WR_YOUTUBE_API_KEY
```

Expected result: `.tmp/yt-canary/youtube-{channels,videos}.csv` and `youtube-receipt.json` (quotaUsed <= 3), plus one staged channels import. Nothing is committed until the owner runs `import commit`.

## Google Trends

- **Official API.** https://developers.google.com/search/apis/trends (read 2026-12-03) describes an **alpha** API. Access is by application form, and cost is not stated. It returns consistently scaled values (not 0-100), with a 5-year rolling window, day/week/month/year aggregation and country/sub-region geography. Status is BLOCKED: it needs an application, and none was made.
- **Primary path.** The existing CSV importer, `wr.trends-csv/1`.
- **R1 hardening (FRR N-6).** A meta geo with no known export label (anything other than WORLD/US/GB/CA/AU/VN, sub-regions included) is refused as a file-level error (`GEO_UNKNOWN`). A header geography that differs from the meta geo is `GEO_MISMATCH`. Either way the file cannot commit, so it can never feed a US demand score.

## Network safety (CR-A2-03)

`httpsTransport` is now `makeHttpsTransport(https.request)`, and the tests inject the request function.

- Tests prove that the socket uses `lookup === guardedLookup` and `agent: false`, which means no shared keep-alive agent. They also prove port 443, https only, and that only allowlisted extra headers are sent.
- The guarded lookup refuses empty answers, mixed public/private answers and a rebinding answer, which is re-checked on every connection.
- Redirects are refused, never followed.
- Size and deadline limits are enforced in the transport.
- Retries are bounded at 3 and cover only 5xx and connection resets. `RATE_LIMITED`, including 403 `quotaExceeded`, is never retried.
- Mutants M82, M83 and M89 cover this.

## Optional agent discovery (F)

From `docs/wr-01/a2/evidence/s0/canary/CANARY_PLAN.md`, unchanged in R1. Nothing was installed or called.

- **agy:** BLOCKED. It is not on PATH. The Antigravity IDE launcher exists but has no verified headless read-only mode.
- **Codex:** NOT_INSTALLED. It is on neither PATH nor global npm.
