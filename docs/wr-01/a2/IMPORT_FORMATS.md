# WR-01.A2 — Import formats (frozen contract, v1)

All imports are UTF-8 CSV (a leading BOM is accepted and stripped), RFC 4180 quoting (`"` doubled inside quoted
fields; commas and newlines allowed inside quotes), header row required, column order free, unknown columns are a
row-level error (`UNKNOWN_COLUMN`, batch rejected). Limits: 2 MiB per file, 5 000 data rows, 40 columns, 2 000 chars per
field. Timestamps are ISO-8601 with an explicit zone (`Z` or `±hh:mm`); date-only values are rejected where an instant
is required. Empty cell = unknown; it is **never** coerced to 0. Numbers are plain digits (`12345`); thousands
separators, `K`/`M` suffixes, negatives, `NaN` are rejected unless the column says otherwise (rounded counts are written
as the rounded integer, e.g. `1200000`, with status `ROUNDED`).

Preview never writes observations. Commit is an owner action that enqueues an `IMPORT_COMMIT` job. The same file
(schema + SHA-256) can be committed once per channel; a re-import is a no-op receipt pointing at the first one.

## `wr.youtube-channels/1` (competitor channel snapshot)

| column | required | notes |
|---|---|---|
| `competitor_id` | yes | YouTube channel ID (`UC…`, 24 chars) when known, else a stable slug of the handle, `[A-Za-z0-9_-]{3,40}` |
| `handle` | no | `@handle` as displayed |
| `title` | yes | channel display name |
| `url` | no | `https://www.youtube.com/...` canonical channel URL |
| `subscribers` | no | integer; empty if hidden/unknown |
| `subscribers_status` | yes | `EXACT` \| `ROUNDED` \| `HIDDEN` \| `UNKNOWN` (empty subscribers requires HIDDEN/UNKNOWN) |
| `observed_at` | yes | when the value was seen (UTC instant) |
| `relevance` | yes | 1–5 topical relevance to the channel profile (editorial judgment) |
| `relevance_reason` | yes | why (topic/format overlap), ≤300 chars |
| `discovery` | yes | how found (e.g. `manual-seed`, `web-search:"ai tools for creators youtube"`) |

## `wr.youtube-videos/1` (video metric snapshot)

| column | required | notes |
|---|---|---|
| `video_id` | yes | 11-char YouTube video ID (`[A-Za-z0-9_-]{6,20}` accepted) |
| `competitor_id` | yes | must match a channel's `competitor_id` |
| `title` | yes | as displayed (stored as inert text; never re-used verbatim as a proposed title) |
| `format` | yes | `short` \| `long` \| `unknown` — `short` only with evidence (`/shorts/` URL or Shorts shelf); duration alone is not evidence |
| `format_evidence` | no | e.g. `url:/shorts/`, `shelf:Shorts`, `duration:612s` |
| `published_at` | yes | UTC instant. If only a date is known, write `<date>T00:00:00Z` and add `published:date-only` to `format_evidence` (age precision ±1 day) |
| `observed_at` | yes | when the view count was read |
| `views` | no | integer; empty if hidden/unknown |
| `views_status` | yes | `VISIBLE` (exact) \| `ROUNDED` (e.g. "1.2M views") \| `HIDDEN` \| `UNKNOWN` |
| `views_reason` | no | required when views is empty |
| `duration_s` | no | integer seconds |
| `source_url` | no | `https://www.youtube.com/watch?v=…` or `/shorts/…` |

## `wr.evidence/1` (claims, docs, pricing, pain points, research)

| column | required | notes |
|---|---|---|
| `source_id` | yes | `official-docs` \| `github` \| `hackernews` \| `reddit` \| `audience-research` \| `creator-tools` \| `google-trends` \| `youtube` \| `manual` |
| `evidence_class` | no (empty = the import's evidence class, default `OWNER_IMPORT`; `FIXTURE` refused) | `OWNER_IMPORT` \| `PUBLIC_READ_VERIFIED` (page/API actually read) \| `DOC_ONLY` \| `SEARCH_ONLY` (seen only in a search snippet) \| `UNKNOWN` |
| `url` | yes* | canonical https URL (*or empty with `kind=other` and an import note) |
| `published_at` | no | origin publication/event date (UTC instant); **never** the retrieval date |
| `published_reason` | if no published_at | e.g. `page shows no date` |
| `retrieved_at` | yes | when it was read |
| `observed_at` | yes | the as-of instant of the claim (usually = retrieved_at for pricing pages) |
| `region` | yes | `US` \| ISO country \| `GLOBAL` \| `UNKNOWN` |
| `region_meaning` | yes | `MEASURED` (data is about that region) \| `TARGET` (we target it, source does not say) \| `UNKNOWN` |
| `locale` | no | e.g. `en-US` |
| `kind` | yes | `pain-point` \| `claim` \| `pricing` \| `availability` \| `release` \| `popularity` \| `demographic` \| `discussion` \| `competitor` \| `affiliate-terms` \| `other` |
| `claim_key` | no | stable key for conflict detection, e.g. `pricing:capcut:pro:monthly-usd` |
| `claim_value` | no | normalized value for the claim key, e.g. `9.99` |
| `metric_name` / `metric_unit` / `metric_definition` | no | for numeric evidence (e.g. `stars`, `count`, `GitHub stargazers_count at observed_at`) |
| `value` | no | number; empty if unknown (then `value_reason` required when metric_name is set) |
| `value_reason` | no | |
| `excerpt` | yes | ≤600 chars **paraphrase** (or a ≤25-word quote in quotation marks); no full copies |
| `reliability` | yes | `PRIMARY` \| `SECONDARY` \| `COMMUNITY` \| `UNKNOWN` |
| `syndication_of` | no | evidence id this item merely re-publishes (not independent corroboration) |
| `rights` | yes | `LINK_AND_SHORT_EXCERPT` \| `PARAPHRASE_ONLY` |
| `supersedes` | no | evidence id this row corrects |

Reddit rows: paraphrased pain point + thread link only; never usernames.

## `wr.trends-csv/1` (Google Trends native export)

The file is the CSV exactly as downloaded from Google Trends "Interest over time" (`multiTimeline.csv`): an optional
`Category: …` first line, a blank line, then a header `Week|Day|Month,<term>: (<Geo>),…` and rows. Cell values are
`0..100` integers or `<1`. Mandatory import metadata (entered at preview, not guessed): `geo` (e.g. `US`), `property`
(`web`|`youtube`|`news`|`images`|`shopping`), `category`, `retrievedAt`, and the comparison group is the set of terms
in that one file. Values are relative to the max within that one export; separate exports are never merged on one
scale. `<1` → flag `LT1` (value null); empty → `MISSING`; `0` → value 0 (distinct from missing).
