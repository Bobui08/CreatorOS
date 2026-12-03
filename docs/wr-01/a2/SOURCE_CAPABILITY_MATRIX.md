# Source capability matrix (WR-01.A2)

Generated from code (`packages/research/src/sources.ts`); machine-readable copy: `SOURCE_CAPABILITY_MATRIX.json`. Statuses: AVAILABLE, PARTIAL, RATE_LIMITED, AUTH_REQUIRED, POLICY_BLOCKED, UNAVAILABLE, NOT_RUN. Public read is **OFF** by default and was OFF for every A2 test and stress run; the real dossier's GitHub/HN reads were done by the authorized research session (read-only, logged in `dossier/SOURCES_LOG.md`), then imported as evidence CSV.

| Source | Method | Status (public read off) | Status (public read on) | Cost | Credential | Automated | Reason / limits | Terms |
|---|---|---|---|---|---|---|---|---|
| Google Trends (owner CSV export) (`google-trends`) | CSV_IMPORT | AVAILABLE | AVAILABLE | FREE | no | no | Owner exports "Interest over time" CSV and imports it; no API key; values are 0-100 relative within one export. | https://support.google.com/trends/answer/4365533 |
| YouTube public metadata (owner manual capture) (`youtube`) | CSV_IMPORT | PARTIAL | PARTIAL | FREE | no | no | Automated collection POLICY_BLOCKED (ToS/robots); Data API needs an owner API key (AUTH_REQUIRED, not configured). Manual CSV capture only. | https://www.youtube.com/t/terms |
| Official product docs / pricing / changelogs (`official-docs`) | MANUAL_URL | AVAILABLE | AVAILABLE | FREE | no | no | Read by the owner/research session and recorded as evidence rows (wr.evidence/1) with URL and dates. |  |
| GitHub REST API (unauthenticated, public repos) (`github`) | OFFICIAL_API | NOT_RUN | AVAILABLE | FREE_WITH_LIMITS | no | yes (on) | Allowlisted read-only adapter; disabled until the owner enables public read. 60 requests/hour unauthenticated. Limit: 60 requests/hour per IP (unauthenticated) | https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api |
| Hacker News (Algolia HN Search API / official Firebase API) (`hackernews`) | OFFICIAL_API | NOT_RUN | AVAILABLE | FREE | no | yes (on) | Allowlisted read-only adapter; disabled until the owner enables public read. Limit: Algolia HN API: 10 000 requests/hour per IP (documented) | https://hn.algolia.com/api |
| Reddit (manual reading only, decision D-07) (`reddit`) | MANUAL_URL | PARTIAL | PARTIAL | FREE | no | no | No automated collection by policy; owner may record paraphrased pain points + thread link (no usernames). | https://www.redditinc.com/policies/data-api-terms |
| Creator tools exports (vidIQ etc., optional) (`creator-tools`) | CSV_IMPORT | NOT_RUN | NOT_RUN | UNKNOWN | no | no | Only owner-provided exports; no subscription purchased, no connected account. |  |
| Published audience research (Pew, Census, BLS, industry surveys) (`audience-research`) | MANUAL_URL | AVAILABLE | AVAILABLE | FREE | no | no | Recorded as evidence with sample/method/age-bin caveats; survey bins are never re-binned. |  |
| Other manual evidence (`manual`) | MANUAL_URL | AVAILABLE | AVAILABLE | FREE | no | no | Owner-entered evidence rows with URL/date provenance. |  |

## Public-read allowlist (only when the owner turns public read on)

| Host | Path pattern | Purpose |
|---|---|---|
| api.github.com | `/^\/repos\/[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}(\/releases\/latest)?$/` | GitHub public repo metadata / latest release (unauthenticated, 60 req/h) |
| hn.algolia.com | `/^\/api\/v1\/(search|search_by_date)$/` | Hacker News search (Algolia HN API) |
| hacker-news.firebaseio.com | `/^\/v0\/item\/\d{1,10}\.json$/` | Hacker News official item API |

Guards: https only; no credentials/ports/IP-literal hosts; DNS answers checked against private, loopback, link-local, CGNAT, metadata and IPv6 ULA/link-local/mapped ranges at connect time; redirects refused; size and time caps; JSON only; 429/rate-limit → RATE_LIMITED (no evasion). Tests: A2-T14 in `tests/integration/research.test.ts`.

## Not used, by policy
- YouTube watch/search page scraping, transcripts: POLICY_BLOCKED. YouTube Data API: AUTH_REQUIRED (no OAuth/API key per owner rule).
- Reddit: manual reading only (A0 D-07); no collection.
- vidIQ / Social Blade / other creator tools: NOT_RUN; owner-provided exports only, no subscription.
- Any paid API: excluded ($0 budget).
