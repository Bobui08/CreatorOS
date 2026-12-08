# WR-01.A7 research import report (R0)

**Result:** all 16 converted files were committed through the existing CLI: 30 channels, 73 videos, 165 evidence rows and 11 Trends series. Two Shorts rows were rejected on purpose because their channels are not in the competitor list. No competitor metric was stored. 43 of the 54 Trends exports are related-queries lists and could not be imported, because no importer schema accepts them.

| Setting | Value |
|---|---|
| Data dir | `E:\Downloads\wr-studio\.tmp\a7-data`. Never `.wr-data`. Every CLI call used the global `--data` flag, and `WR_*` env vars were removed from the child environment. |
| Workspace / channel | `wr01` (created by the CLI on first use) / `work-rewired` (created with the existing `wr channel create-sample`) |
| Interface | `node apps/cli/src/main.ts --data <dir> --ws wr01 --json research import preview|commit …`, driven by `scripts/a7/import-via-cli.ts`. No direct DB writes. No parallel database. |
| Converter | `scripts/a7/research-to-wr-import.ts`. Output goes to `.tmp/a7-research-import/`. It is deterministic: two runs gave byte-identical output. |
| Logs | In `.tmp/a7-research-import/`: `conversion-log.json` (every dropped field and row, with its reason), `trends-manifest.json`, `import-results-preview.json`, `import-results-commit.json`, `evidence-list.json` |
| Run date | 2026-12-08 (UTC) |

## Competitor metrics policy applied

**References only.**
- **Source:** A2 rule "Automated collection POLICY_BLOCKED (ToS/robots) … Manual CSV capture only" (`docs/wr-01/a2/SOURCE_CAPABILITY_MATRIX.md`, youtube row; `docs/wr-01/a2/COST_AND_LICENSE_REGISTER.md`). A6 restated it: `docs/wr-01/a6/CONTENT_PLAN_30D.md` §5 BLOCKED table, "Competitor video metrics | POLICY_BLOCKED (A2 rule)".
- **Why it applies:** the Day 2 pack was captured by automated browser subagents (`collection_method`: "Antigravity Browser Subagent").
- **What was stored:** channel and video IDs, titles, URLs, publish dates, observation instants and durations.
- **How metrics were written:** `subscribers` and `views` are **empty**, with status `UNKNOWN` and a reason. They are never 0.
- **What was dropped:** likes, comments, baselines, outlier ratios and velocities. They are not stored anywhere in WR.
- **Confirmation:** `wr research status` shows `videosWithViews: 0`.

## Step 1: preview only (no commit)

Run: `node scripts/a7/import-via-cli.ts`

| File | Valid / total | Error codes | Why |
|---|---|---|---|
| youtube-channels.csv | 30 / 30 | none | |
| youtube-videos-longform.csv | 0 / 15 | UNKNOWN_COMPETITOR x15 | Expected. The service checks videos against competitors already committed, and the channels were not committed yet. |
| youtube-videos-shorts.csv | 0 / 60 | UNKNOWN_COMPETITOR x60 | Same reason. |
| evidence-day2.csv | 135 / 135 | none | |
| evidence-day3.csv | 30 / 30 | none | |
| 11 Trends exports | all rows valid | none | |

These 16 preview receipts stay as `PREVIEWED` in the import list. They were never committed and add no observations.

## Step 2: preview, then commit (`--commit`)

Commits ran in order: channels first, then videos.

- **Allow-list rule:** a file is committed only if every preview error is on its allow-list.
  - Only `youtube-videos-shorts.csv` has one: exactly 2 × `UNKNOWN_COMPETITOR`, using `VALID_ROWS_ONLY`.
  - Every other file used `REJECT_BATCH` with no errors allowed.
- **Wait mode:** each commit ran with `--wait`, so the in-process worker finished the job before the next step. All 16 jobs `SUCCEEDED`.

| File | Schema | Policy | Rows total | Valid | Rejected | Error codes | Import id | Status | Observations added |
|---|---|---|---|---|---|---|---|---|---|
| youtube-channels.csv | wr.youtube-channels/1 | REJECT_BATCH | 30 | 30 | 0 | none | imp-axgxlr1b0hqd | COMMITTED | 30 |
| youtube-videos-longform.csv | wr.youtube-videos/1 | REJECT_BATCH | 15 | 15 | 0 | none | imp-9hswocmusxz4 | COMMITTED | 15 |
| youtube-videos-shorts.csv | wr.youtube-videos/1 | VALID_ROWS_ONLY | 60 | 58 | 2 | UNKNOWN_COMPETITOR x2 | imp-ntpnt9qmbick | COMMITTED | 58 |
| evidence-day2.csv | wr.evidence/1 | REJECT_BATCH | 135 | 135 | 0 | none | imp-4iudshn7bxbx | COMMITTED | 135 |
| evidence-day3.csv | wr.evidence/1 | REJECT_BATCH | 30 | 30 | 0 | none | imp-qyopmi3ibboo | COMMITTED | 30 |
| multiTimeline_16_G1_90d | wr.trends-csv/1 | REJECT_BATCH | 92 | 92 | 0 | none | imp-uu9jsfet4yig | COMMITTED | 460 |
| multiTimeline_17_G1_12m | wr.trends-csv/1 | REJECT_BATCH | 53 | 53 | 0 | none | imp-bwkvhxmuwaux | COMMITTED | 265 |
| multiTimeline_18_G2_90d | wr.trends-csv/1 | REJECT_BATCH | 92 | 92 | 0 | none | imp-dywkw4yxltxt | COMMITTED | 460 |
| multiTimeline_19_G2_12m | wr.trends-csv/1 | REJECT_BATCH | 53 | 53 | 0 | none | imp-jjtvlxeeqjt2 | COMMITTED | 265 |
| multiTimeline_20_G3_90d | wr.trends-csv/1 | REJECT_BATCH | 92 | 92 | 0 | none | imp-r10ok84xvdsy | COMMITTED | 368 |
| multiTimeline_21_G3_12m | wr.trends-csv/1 | REJECT_BATCH | 53 | 53 | 0 | none | imp-2gajaxnkd4cq | COMMITTED | 212 |
| multiTimeline_22_G3_30d | wr.trends-csv/1 | REJECT_BATCH | 31 | 31 | 0 | none | imp-kecrxpmoso70 | COMMITTED | 124 |
| multiTimeline_23_G4A_12m | wr.trends-csv/1 | REJECT_BATCH | 53 | 53 | 0 | none | imp-bard4n1iiuae | COMMITTED | 212 |
| multiTimeline_24_G4B_12m | wr.trends-csv/1 | REJECT_BATCH | 53 | 53 | 0 | none | imp-g8qxxa6zvece | COMMITTED | 265 |
| multiTimeline_25_G4C_12m | wr.trends-csv/1 | REJECT_BATCH | 53 | 53 | 0 | none | imp-bv1oghgysxsm | COMMITTED | 212 |
| multiTimeline_26_G4A_90d | wr.trends-csv/1 | REJECT_BATCH | 92 | 92 | 0 | none | imp-dqi28aib3y9g | COMMITTED | 368 |

Trends "observations" are period × term points. For example, file 16 has 92 days × 5 terms = 460.

### Totals by schema

| Schema | Valid | Rejected | Notes |
|---|---|---|---|
| wr.youtube-channels/1 | 30 | 0 | |
| wr.youtube-videos/1 | 73 | 2 | UNKNOWN_COMPETITOR |
| wr.evidence/1 | 165 | 0 | Another 21 Day 2 rows were withheld by policy before conversion (`NOT_IMPORTED_POLICY`). 5 Day 3 secondary captures are represented by their parent id. |
| wr.trends-csv/1 | 11 files / 868 periods (5,211 points) | 0 | |

**State after import** (from `wr research status work-rewired`):
- evidence 165 (`evidenceUnknownFreshness` 25: claims without a publication date)
- competitors 30
- videos 73
- `videosWithViews` 0
- trendImports 11
- imports 32 (16 committed + 16 earlier previews)
- jobs SUCCEEDED 16
- claimConflicts 0

### The 2 rejected rows

**SH-58** (`lQZoSWkblsY`, @tareshsinghania) and **SH-60** (`niHtZBNaJ58`, @jonocatliff) belong to channels that are missing from `01_competitors.csv`.

- To import them, those channels would need a channel row, and a channel row needs an editorial `relevance` of 1-5.
- No such rating exists for these two channels, and the converter does not invent values.
- So both rows went to the CLI with a handle-slug competitor id, and the existing referential gate rejected them, as intended.

## Google Trends: compatibility check (54 raw exports)

| Group | Files | Result |
|---|---|---|
| `multiTimeline_16..26` (Interest over time) | 11 | **Compatible.** See the checks below. |
| `relatedQueries_55..97` | 43 | **Not compatible:** `UNSUPPORTED_LAYOUT`. These are TOP/RISING related-query lists. `wr.trends-csv/1` accepts only Interest-over-time exports, and no importer schema takes them. They were not converted, and no stand-in format was built. |

What was checked for each compatible file:
- `Category: All categories` line present.
- Header `Day` or `Week`.
- Every term column ends `: (United States)`.
- The registry URL has `geo=US` and `gprop=youtube`.

How each compatible file was imported:
- Copied **byte-for-byte**; the SHA-256 equals the Day 2 manifest.
- Meta: `geo=US`, `property=youtube`, and `retrievedAt` from that file's evidence-registry row. Nothing was guessed.
- Imported as its own series. Windows are never merged or chained.

Flags:
- **Daily files (16, 18, 20, 22, 26):** the last day equals the retrieval day (2026-12-07), so that point is likely partial.
- **File 26 (G4A 90d):** it has no row of its own. Its time comes from **A2-EV-0013**, which is named "Claude Ambiguity Disambiguation (12m & 90d)". That retrieval time (07:33Z) is shared with the 12m sibling, and the exact download minute is not recorded.
- **Interpretation:** relative index 0-100 within one export. It is not volume, not share, and not Shorts Feed demand. W01.A applies.

## What could not be imported via existing interfaces, and why

| Item | Why |
|---|---|
| Competitor views, subscribers, likes, comments, baselines, outlier ratios | Policy (A2/A6 POLICY_BLOCKED). The importer could store them; WR policy does not allow it. |
| 43 related-queries exports | No importer schema exists (`UNSUPPORTED_LAYOUT`). |
| 21 Day 2 evidence rows | `NOT_IMPORTED_POLICY`: owner account state, competitor media frame/transcript captures, third-party comments. |
| Day 2 datasets 04-12, 14, 15 (hooks, visual events, audio forensics, pain points, monetization, gaps, formats, candidates) | No importer schema fits them, and most of them are competitor-media forensics. They are not needed by R0. Day 3 ids used by the plan are imported as evidence. |
| `published_at` for evidence rows | The Day 2 pack has date-only or missing publication dates. The evidence importer does not accept date-only values, so they were left empty with `published_reason`. Videos follow the frozen A2 convention instead: `<date>T00:00:00Z` with `published:date-only`. |

## Re-running

```
node scripts/a7/research-to-wr-import.ts          # rebuild .tmp/a7-research-import + SOURCE_REGISTRY.csv
node scripts/a7/import-via-cli.ts                 # preview only
node scripts/a7/import-via-cli.ts --commit        # preview + commit
```

A second commit run would be a no-op. Identical files (schema + SHA-256) are recognized by the service as duplicates and rejected with `DUPLICATE_OF:<importId>`, so no new observations are added.
