# WR-01.A2 - Runbook: Market Research (Windows verified; macOS NOT_RUN)

Everything runs locally. Research never touches plans, approvals, runs, intents or publishing, and publishing stays
SIMULATION only. Network use is limited to the optional public-read `COLLECT` job (section 6). Commands are PowerShell
from the repo root `E:\Downloads\wr-studio`; the POSIX/macOS form is the same `pnpm ...` command with `/` paths and
`VAR=value cmd` instead of `$env:VAR = 'value'` (macOS was not run in A2).

Prerequisites, data dir, start/stop, backup and the owner key are unchanged from `docs/wr-01/a1/RUNBOOK.md`
(Node 24.15.0, pnpm 10.17.1, data in `.wr-data\` unless `--data <dir>` / `WR_DATA_DIR`).

## 1. Dashboard research tab
```powershell
pnpm build:dashboard
pnpm wr start                  # http://127.0.0.1:4410, embedded worker executes research jobs
```
Open the URL, sign in with the token from `.wr-data\run\login.token`, pick a channel, open **Market Research**.
Tabs: Overview (coverage, freshness, gaps, research jobs with Cancel/Retry), Sources & Import (capability matrix,
preview, owner commit, receipts), Audience, Competitors, Outliers (Run), Trends (Run), Topic Candidates (Score, owner
review tag), Export (Run, download JSON/CSV/MD). Dashboard runs always use `cutoff = now`.
Not in the dashboard (use the CLI or HTTP): profile set, candidate propose, collect, public-read toggle (shown
read-only in the header).

## 2. CLI workflow end to end
All research commands act as the owner (key file in the data dir). Add `--json` for machine output.

### 2.1 Channel and REAL profile
```powershell
pnpm wr channel create-sample                         # creates channel work-rewired (accounts UNVERIFIED); skip if it exists
pnpm wr research profile set work-rewired --file .\profile.json
pnpm wr research profile show work-rewired
```
`profile.json` = `{ "dataClass": "REAL" | "FIXTURE", "body": {...}, "scoreConfig"?: {...}, "outlierConfig"?: {...} }`.
Omitted configs use `score/1` and `outlier/1` defaults. The REAL Work Rewired body is `REAL_PROFILE` in
`scripts/a2-import-dossier.ts`:
```json
{ "dataClass": "REAL", "body": {
  "targetMarkets": ["US"], "locale": "en-US", "language": "en", "ageBands": ["25-44"], "ageBandsAre": "HYPOTHESIS",
  "niche": "AI tools & automation for creators, freelancers and solopreneurs (productivity)",
  "subniches": ["free/local AI", "AI automation workflows", "tool comparisons", "hands-on AI experiments"],
  "audienceJobs": ["cut tool costs without losing capability", "automate repetitive client/admin work", "choose the right AI tool quickly", "keep client data private"],
  "pillars": ["ai-experiments", "save-money-free-local-ai", "ai-automation", "tool-comparisons"],
  "monetizationGoals": ["ads", "affiliate", "digital-product"], "excludedTopics": ["get-rich-quick", "guaranteed income", "channel-warming myths"],
  "formats": ["short", "long"], "formatNotes": "Shorts 35-75 s exploratory; long form 5-10 min exploratory; faceless cinematic explainer + real screen demo",
  "constraints": ["owner-produced demos only", "no paid tool purchases required for A2", "American English audience copy"],
  "sourcePreferences": ["google-trends", "youtube", "official-docs", "github", "hackernews", "audience-research"],
  "windowDays": 90, "timezone": "America/New_York" } }
```
An identical body + dataClass does not create a new revision. Candidates must use `language` = profile `locale` and a
profile pillar.

### 2.2 Import (preview, then owner commit)
Formats: `IMPORT_FORMATS.md`. Import channels before videos (video rows need a known `competitor_id`).
```powershell
pnpm wr research import preview work-rewired --schema wr.youtube-channels/1 --source youtube --file .\youtube-channels.csv
pnpm wr research import preview work-rewired --schema wr.youtube-videos/1 --source youtube --file .\youtube-videos.csv
pnpm wr research import preview work-rewired --schema wr.evidence/1 --source manual --file .\evidence.csv [--class OWNER_IMPORT]
pnpm wr research import preview work-rewired --schema wr.trends-csv/1 --source google-trends --file .\multiTimeline.csv `
  --geo US --property youtube --category "Computers & Electronics" --retrieved-at 2026-12-05T14:00:00Z
pnpm wr research import commit work-rewired <importId> --wait
pnpm wr research import list work-rewired
```
- Preview returns the receipt (`importId`, rows total/valid, errors <= 200, `duplicateOf`), a 20-row sample and, for
  Trends, the parsed metadata. It stores the file under `_research/imports/` but no observations.
- `--policy REJECT_BATCH` (default): any row error rejects the commit. `--policy VALID_ROWS_ONLY` commits valid rows.
- A file identical to one already committed or queued is `REJECTED DUPLICATE_OF:<id>` (exit 1).
- Trends `--category` overrides the file's `Category:` line; `geo`, `property`, `retrievedAt` are never guessed. A
  `Worldwide` export cannot be imported (geo must be a country code).
- Without `--wait` the commit is executed by the server's worker or `pnpm wr worker`.

### 2.3 Analyses, scoring, export
```powershell
pnpm wr research outliers run work-rewired [--cutoff 2026-12-05T00:00:00Z] --wait
pnpm wr research trends run work-rewired --wait
pnpm wr research topics propose work-rewired --file .\candidate.json      # {candidateId, body}
pnpm wr research topics score work-rewired --wait
pnpm wr research topics list work-rewired
pnpm wr research topics show work-rewired <candidateId>
pnpm wr research topics review work-rewired <candidateId> <revision> OWNER_LIKED --note "research tag only"
pnpm wr research export work-rewired --wait --out .\out\a3
pnpm wr research status work-rewired
pnpm wr research evidence list work-rewired --as-of 2026-12-03T00:00:00Z
```
- `--cutoff` must be a UTC instant ending in `Z` and not in the future. Requesting the same kind with the same explicit
  cutoff returns the existing job (idempotent), even if it already finished; use a new cutoff to recompute.
- `export --wait --out <dir>` writes `A3_RESEARCH_EXPORT.json`, `.csv`, `.md`. The export always re-scores at its own
  cutoff; it is not a calendar and not an approval.
- A review tag is not a plan approval.

## 3. Public read (owner only)
```powershell
pnpm wr research sources public-read on      # workspace-wide setting research.publicRead
pnpm wr research collect work-rewired --github ollama/ollama,n8n-io/n8n --hn "local llm|ollama" --wait
pnpm wr research sources public-read off
```
What it allows, and nothing else (`packages/research/src/fetch.ts`):
- `https://api.github.com/repos/<owner>/<repo>` (the adapter also allowlists `/releases/latest`, but `COLLECT` only
  requests the repo path);
- `https://hn.algolia.com/api/v1/search` and `/search_by_date` (`COLLECT` uses `search?...&tags=story&hitsPerPage=5`);
- `https://hacker-news.firebaseio.com/v0/item/<id>.json` (allowlisted; not called by `COLLECT`).
Limits: max 30 repos and 5 queries per request, https on port 443 only, no IP literals, no credentials/cookies, DNS
answers checked against private/loopback/link-local/metadata ranges (IPv4 and IPv6), redirects refused, 10 s deadline,
1 MB response cap, `application/json` only. Rows are stored as `PUBLIC_READ_VERIFIED` evidence (`popularity` for
GitHub stars, `discussion` for HN). With public read off, `COLLECT` ends `BLOCKED` (`--wait` exit 4).

## 4. Re-run the real dossier import
```powershell
node scripts/a2-import-dossier.ts                      # default --data <repo>\.wr-data, --out docs\wr-01\a2\dossier
node scripts/a2-import-dossier.ts --data .\.tmp\dossier-data --out .\.tmp\dossier-out
```
It creates channel `work-rewired` if missing, sets the REAL profile, previews and commits
`dossier/raw/youtube-channels.csv` and `dossier/raw/evidence.csv` (videos and Trends are not imported; they need the
owner capture in `dossier/raw/owner-capture-instructions.md`), proposes the candidates from
`--out\TOPIC_CANDIDATES_DRAFT.json` (read from `--out`, so copy it there when using another `--out`), runs SCORE,
OUTLIERS, TRENDS, EXPORT, and writes `A3_RESEARCH_EXPORT.json`, `TOPIC_CANDIDATES.json/.csv/.md` and `IMPORT_LOG.txt`
into `--out`. No network. Re-running: identical CSVs are recognized as duplicates (no new observations), but every
candidate gets a new revision because `recheckAt` is computed from the current time, and the files in `--out` are
overwritten. Use a separate `--out` to keep the committed dossier files unchanged.

## 5. Recovery
| Symptom | Action |
|---|---|
| Job `RUNNING` but its worker died | Nothing to do: the lease expires (30 s server worker, 60 s CLI `--wait`) and the next claim (server worker, `pnpm wr worker`, or any `--wait`) moves it to `RETRYABLE` with backoff, or `FAILED_FINAL` when attempts are exhausted. |
| Job should not run | `pnpm wr research job cancel work-rewired <jobId>` (QUEUED/RETRYABLE: cancelled at once; RUNNING: cancel requested; a successful attempt still completes). |
| `FAILED_FINAL` or `BLOCKED` | Fix the cause (e.g. `public-read on`), then `pnpm wr research job retry work-rewired <jobId>` (grants exactly one more attempt). |
| Jobs never start | Check `pnpm wr research status <ch>` jobs, emergency stop / global pause (`pnpm wr resume`, `pnpm wr emergency-clear`), channel pause (`pnpm wr channel unpause <ch>`); research jobs run only when no A1 job is due. |
| Import stuck `COMMIT_QUEUED` after its job was cancelled | Known gap: not recoverable for those exact bytes. Change the file bytes (e.g. fix a typo or add a row) and preview/commit again. Do not cancel IMPORT_COMMIT jobs. |
| `--wait` timed out (exit 1) | The job is still queued/retrying; inspect `pnpm wr research jobs <ch>`, then rerun with `--wait` or let the worker finish. |

## 6. Heavy-suite lock (CR-A1-02)
Mutation, stress, research stress and E2E take `.tmp\heavy-suite.lock` (`tests/heavy-lock.ts`) with `{suite, runId,
pid, startedAt}`. A live holder makes the new suite fail with `HeavySuiteBusy` (the holder is never killed); a lock
whose pid is gone is recovered and logged. Never delete the lock while its pid is alive. Override only deliberately:
```powershell
$env:WR_HEAVY_LOCK = 'off'; pnpm test:e2e; Remove-Item Env:WR_HEAVY_LOCK
```
POSIX: `WR_HEAVY_LOCK=off pnpm test:e2e`.

## 7. Tests
```powershell
pnpm verify                                                        # lint + typecheck + vitest + dashboard build
$env:WR_E2E_EVIDENCE_DIR = '<evidence dir>'; pnpm test:e2e           # Edge (msedge); default output .tmp\e2e
node tests/stress/research-stress.ts [--seeds 11,23,37] [--workers 6]
node tests/mutation/run-mutations.ts --out docs/wr-01/a2/evidence/s8 --report mutation_report_a2
```
- Run one heavy command at a time (the lock enforces it).
- E2E global setup deletes and recreates `<evidence dir>\screenshots`.
- Research stress always writes `docs/wr-01/a2/evidence/s8/research_stress_<seed>.json` and the summary, overwriting
  earlier files; it makes no network calls.
- Mutation applies every mutant to a copy in the OS temp dir and checks that `packages/` and `apps/` are unchanged.

## 8. Backup / restore coverage
`pnpm wr export <dir>` / `pnpm wr import <dir> <newDataDir>` (A1 procedure) carry all 13 research tables (online
SQLite backup) and the whole artifacts tree of the workspace, including `_research/imports/*.csv` (all staged files,
also rejected ones) and `_research/exports/<runId>/*` (test A2-T02). The public-read setting is in the `settings`
table and travels with the database. Staged import files are raw owner data: treat a bundle as private.
