# TRACK D2 — Research data sources (FR02) (WR-01 / A0)

- Checked: 2026-12-03 (public doc pages fetched with curl/WebFetch; no logins, no API keys, no paid calls).
- Evidence levels: DOC_ONLY = stated in official docs fetched on the check date; PROBE = an anonymous public endpoint responded; UNKNOWN = not verified.

| Source | Access | Auth | Rate limit / quota | ToS constraint | Evidence |
|---|---|---|---|---|---|
| Google Trends API (alpha) | Closed alpha; "accepting applications for alpha testers" | Approval required (application) | UNKNOWN (not published on page) | Alpha terms UNKNOWN; no public GA | DOC_ONLY |
| YouTube Data API v3 — search.list | Public metadata | API key (Google Cloud project) | Separate default bucket: 100 search.list calls/day (doc lists "100 quota per day. Each call costs 1") | YouTube API Services ToS (not re-read here) | DOC_ONLY |
| YouTube Data API v3 — videos.list | Public metadata | API key | 1 unit/call from 10,000 units/day shared pool | as above | DOC_ONLY |
| YouTube Analytics API | Own channel only (channel owner), or content owners in YPP | OAuth 2.0 user consent | UNKNOWN | as above | DOC_ONLY |
| GitHub REST (unauthenticated) | Public data only | none | 60 requests/hour per originating IP | GitHub ToS | DOC_ONLY + PROBE (rate_limit endpoint returned limit 60) |
| Hacker News Firebase API | Public | none | "There is currently no rate limit" | Repo MIT; no explicit usage terms on page | DOC_ONLY + PROBE (maxitem.json HTTP 200) |
| HN Search (Algolia) | Public | none | UNKNOWN (docs page is JS-rendered; no rate-limit headers in response) | UNKNOWN | PROBE only (search HTTP 200) |
| Reddit Data API | Registered app + OAuth | OAuth token; must not mask user agent/OAuth identity | Data API Wiki unreachable (HTTP 403 Cloudflare) → numeric limit UNKNOWN | Data API Terms (rev. 2026-07-20): commercial use / research beyond limits needs separate agreement; no ML/AI training on user content without rightsholder permission; delete data not needed | DOC_ONLY (terms) / UNKNOWN (limits) |
| vidIQ export | Manual only (UI) assumed | vidIQ account | n/a | UNKNOWN | UNKNOWN (help center index shows no export/API article) |

## Details and sources

### Google Trends API alpha
- URL: https://developers.google.com/search/apis/trends (checked 2026-12-03)
- Page: "Get early access to the Google Trends API alpha… We're now accepting applications for alpha testers." Offers rolling last 5 years; daily/weekly/monthly/yearly aggregation; region/sub-region; "consistently scaled data" (not 0–100), compare many terms.
- Quota, auth mechanism, ToS: not stated → UNKNOWN. Treat as unavailable until accepted. No scraping of trends.google.com as fallback (ToS risk).

### YouTube Data API v3
- URL: https://developers.google.com/youtube/v3/determine_quota_cost (checked 2026-12-03)
- Quote: default allocation of "100 search.list calls, 100 videos.insert calls, and 10,000 units per day combined for all other endpoints"; invalid requests still cost ≥1; reset midnight Pacific.
- Costs table: videos.list 1, channels.list 1, playlistItems.list 1, commentThreads.list 1, search.list = own 100/day bucket, 1 per call.
- Implication: design research around ≤100 searches/day; enrich with videos.list (cheap). Key is free with a Google Cloud project; $0.

### YouTube Analytics
- URL: https://developers.google.com/youtube/analytics (checked 2026-12-03)
- Channel owners retrieve reports for their own channel; content owners (YouTube Partner Program) for linked channels. Requires OAuth user consent. Quota UNKNOWN. Not usable for competitor channels.

### GitHub REST
- URL: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api (checked 2026-12-03)
- "The primary rate limit for unauthenticated requests is 60 requests per hour", tied to originating IP, public data only. Probe `https://api.github.com/rate_limit` returned limit 60.

### Hacker News
- Firebase: https://github.com/HackerNews/API (MIT, checked 2026-12-03): base `https://hacker-news.firebaseio.com/v0/`, "There is currently no rate limit." Probe of `/v0/maxitem.json` → 200.
- Algolia: https://hn.algolia.com/api (checked 2026-12-03) — JS-rendered, docs text not retrievable; `GET /api/v1/search?query=…` returned 200 without auth; no rate-limit headers. Rate limit and terms UNKNOWN — be polite (cache, low rate).

### Reddit
- Terms: https://redditinc.com/policies/data-api-terms (checked 2026-12-03; "Effective June 19, 2023. Last Revised July 20, 2026"). Key clauses: §2.9 Reddit may set/enforce request limits at its discretion; commercial purposes or "research in excess of rate limits" need a separate agreement; no deriving revenue without written approval; no ML/AI training on User Content without rightsholder permission; delete data not required.
- Data API Wiki: https://support.reddithelp.com/hc/en-us/articles/16160319875092 → HTTP 403 (Cloudflare challenge) to both curl and WebFetch. Numeric QPM, User-Agent format, and personal-use free-tier details: UNKNOWN (not re-verified; do not rely on remembered figures).
- Implication: personal/non-commercial read-only use with a registered OAuth app; keep it optional; whether a monetized creator workflow counts as "commercial" is UNKNOWN → legal review flag.

### vidIQ
- URL: https://support.vidiq.com/en/ (checked 2026-12-03): help-center index lists no article on export or public API. Public API: none found. Treat as manual CSV/copy by user if the UI offers it (UNKNOWN). Evidence UNKNOWN.

## Recommendations for FR02 ($0, local-first)
1. Tier 1 (no key): HN Firebase, GitHub unauth (≤60/h, cache).
2. Tier 2 (free key/OAuth, user-supplied): YouTube Data API (budget 100 search/day), YouTube Analytics (own channel), Reddit (optional, non-commercial).
3. Blocked/manual: Google Trends API (alpha application), vidIQ (manual import), HN Algolia (use politely; terms UNKNOWN).
