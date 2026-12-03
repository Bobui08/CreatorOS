# WR-01.A2 - Data and state contracts (as built)

Canonical sources: `packages/contracts/src/research.ts` (Zod), `packages/storage/src/migrations.ts` (migration v3
`research_tables`), `packages/service/src/research-service.ts`, `packages/service/src/research-queue.ts`. CSV input
formats are frozen in `IMPORT_FORMATS.md` and are not repeated here. Hashes use `canonicalJson` (keys sorted by UTF-16
code unit, no whitespace, `undefined` properties dropped, non-finite numbers rejected) + SHA-256 hex
(`packages/contracts/src/canonical.ts`). Foreign keys are enforced (`PRAGMA foreign_keys = ON`, checked at open).

## 1. Tables (migration v3, 13 tables, all `STRICT`)

`CH_FK` = `FOREIGN KEY (workspace_id, channel_id) REFERENCES channels(workspace_id, id)`.
"Append-only" = triggers `<table>_no_update` and `<table>_no_delete` that `RAISE(ABORT, '<table> is append-only')`.

| Table | Key / uniqueness | Channel FK | Mutability | Columns of significance |
|---|---|---|---|---|
| `research_profiles` | PK (ws, ch, `revision` > 0) | CH_FK | append-only | `body_json` = `{body, scoreConfig, outlierConfig}`; `digest` = sha256(canonicalJson(body_json object)); `data_class` FIXTURE\|REAL |
| `research_imports` | PK (ws, ch, `id`); partial unique index `research_imports_committed_once` (ws, ch, `schema_id`, `content_sha256`) WHERE status = 'COMMITTED' | CH_FK | identity columns immutable (trigger `research_imports_identity`); status forward-only (trigger `research_imports_status`); no delete (`research_imports_no_delete`) | `content_sha256` (length 64), `bytes`, `staged_rel`, `rows_total/valid/rejected`, `errors_json` (<= 200), `partial_policy` REJECT_BATCH\|VALID_ROWS_ONLY, `meta_json` (trends meta + `label`), `status`, `committed_at`, `observations_added`, `duplicate_of`, `reason` |
| `research_evidence` | PK (ws, ch, `id`); UNIQUE (ws, ch, `dedup_key`) | CH_FK | append-only | `source_id`, `evidence_class`, `url` (canonical), `import_id` (NULL for COLLECT rows; not an FK), `content_hash`, `published_at` / `published_reason` (CHECK: one is non-null), `retrieved_at`, `observed_at`, `region`, `region_meaning`, `kind`, `claim_key`, `body_json` (full normalized row), `supersedes` |
| `research_competitors` | PK (ws, ch, `id`); UNIQUE (ws, ch, `competitor_id`, `observed_at`) | CH_FK | append-only | `import_id` (not an FK), `evidence_class`, `body_json` |
| `research_videos` | PK (ws, ch, `id`); unique index `research_videos_snapshot` (ws, ch, `video_id`, `observed_at`, coalesce(`supersedes`, '')); index `research_videos_by_comp` (ws, ch, `competitor_id`, `format`) | CH_FK | append-only | `format` short\|long\|unknown; `views` >= 0 or NULL; CHECK `(views IS NULL) = (views_status IN ('HIDDEN','UNKNOWN'))`; `supersedes` (always NULL from imports) |
| `research_trend_points` | PK (ws, ch, `import_id`, `series_key`, `term`, `period_start`) | CH_FK | append-only | `geo`, `property`, `category`, `granularity`, `value` 0..100 or NULL, `flag` VALUE\|LT1\|MISSING, CHECK `(flag = 'VALUE') = (value IS NOT NULL)` |
| `research_runs` | PK (ws, ch, `id`) | CH_FK | append-only | `kind` OUTLIERS\|TRENDS\|SCORE\|EXPORT\|COLLECT (COLLECT is allowed by the CHECK but never written), `config_json`, `cutoff`, `input_digest`, `output_json` (canonical JSON), `output_digest` = sha256(output_json), `data_class` FIXTURE\|REAL\|MIXED, `job_id` |
| `research_candidates` | PK (ws, ch, `candidate_id`, `revision`) | transitive: FK (ws, ch, `profile_revision`) -> `research_profiles` | append-only | `body_json`, `digest` = sha256(canonicalJson(body)), `data_class` (copied from the profile) |
| `research_candidate_reviews` | PK (ws, ch, `seq`) | transitive: FK (ws, ch, `candidate_id`, `revision`) -> `research_candidates` | append-only | `status` UNREVIEWED\|OWNER_LIKED\|OWNER_REJECTED\|OWNER_HOLD, `note`, `actor`; the highest `seq` for a (candidate, revision) is its review status |
| `research_source_checks` | PK (ws, ch, `source_id`, `checked_at`) | CH_FK | append-only | `status`, `reason`, `detail_json` (written by COLLECT; same-millisecond duplicates ignored) |
| `research_jobs` | PK (ws, ch, `id`); UNIQUE (ws, ch, `idem_key`); index `research_jobs_claim` (`state`, `next_run_at`) | CH_FK | mutable (state machine, section 3) | `kind`, `payload_json`, `state`, `reason`, `attempts`, `max_attempts` 1..20, `fence`, `lease_owner`, `lease_expires_at`, `next_run_at`, `cancel_requested` 0\|1, `result_json` |
| `research_job_attempts` | PK (ws, ch, `job_id`, `fence`) | transitive: FK -> `research_jobs` | mutable (`ended_at`, `outcome`, `detail` set on completion/expiry) | `worker`, `started_at` |
| `research_effects` | PK (ws, ch, `effect_key`) | CH_FK | append-only | `job_id`, `fence`, `kind`, `detail_json` |

Outside migration v3: the workspace setting `settings(workspace_id, key = 'research.publicRead')` holds the public-read
toggle (JSON `true`/`false`; absent = false), and every owner mutation writes an A1 `audit` row (`research.profile.set`,
`research.public_read.enable|disable`, `research.import.preview|commit|reject|duplicate`, `research.run.request`,
`research.collect.request`, `research.job.cancel|retry`, `research.candidate.propose`, `research.candidate.review`).

Corrections are new rows that name the corrected row in `supersedes`; nothing is overwritten. Re-running an
analysis writes a new `research_runs` row.

## 2. Import receipt state machine (`research_imports.status`)

| From | Allowed by trigger | Used by code |
|---|---|---|
| `PREVIEWED` | `COMMIT_QUEUED`, `REJECTED` | commit -> `COMMIT_QUEUED` (job enqueued in the same transaction); duplicate -> `REJECTED` (`reason DUPLICATE_OF:<id>`); 0 valid rows -> `REJECTED NO_VALID_ROWS`; row errors with REJECT_BATCH -> `REJECTED ROW_ERRORS_WITH_REJECT_BATCH` |
| `COMMIT_QUEUED` | `COMMITTED`, `REJECTED`, `PREVIEWED` | worker adopt -> `COMMITTED` (sets `committed_at`, `observations_added`); duplicate already committed -> `REJECTED`; `-> PREVIEWED` is never used |
| `COMMITTED`, `REJECTED` | none (terminal) | commit again returns `note: import already <status>` |

Preview (`previewImport`) always writes the staged file and a `PREVIEWED` receipt, even for a file with errors. Video
rows whose `competitor_id` is not yet recorded for the channel become row errors `UNKNOWN_COMPETITOR` (row -1) at
preview. The IMPORT_COMMIT job re-reads the staged file, refuses a SHA-256 mismatch (`FAILED_FINAL
STAGED_FILE_HASH_MISMATCH`), re-parses with the preview instant as `now` (same file -> same rows), and inserts with
`INSERT OR IGNORE`.

Known gap: if the IMPORT_COMMIT job ends `CANCELLED` (or stays `FAILED_FINAL`), the receipt stays `COMMIT_QUEUED`
forever. Because duplicate detection includes `COMMIT_QUEUED` receipts, the same file bytes can then never be committed
in that channel (a new preview + commit is `REJECTED DUPLICATE_OF:<stuck id>`). A `FAILED_FINAL` job can be retried; a
`CANCELLED` one cannot.

## 3. Research job state machine (`research-queue.ts`)

Kinds: `IMPORT_COMMIT`, `OUTLIERS`, `TRENDS`, `SCORE`, `EXPORT`, `COLLECT`. Default `max_attempts` 3.

| From | To | Trigger |
|---|---|---|
| (new) | `QUEUED` | `enqueueResearchJob`; same (channel, `idem_key`) returns the existing job (`created: false`) |
| `QUEUED`, `RETRYABLE` | `RUNNING` | `claimResearch`: `next_run_at <= now`, channel `paused = 0` and `status = 'ACTIVE'`, no emergency stop, no global pause; `attempts + 1`, `fence + 1`, lease set, attempt row inserted |
| `QUEUED`, `RETRYABLE` | `CANCELLED` | owner cancel, or claim finds `cancel_requested = 1` (`CANCELLED_BY_OWNER`) |
| `QUEUED`, `RETRYABLE` | `FAILED_FINAL` | claim finds `attempts >= max_attempts` (`ATTEMPT_BUDGET_EXHAUSTED`) |
| `RUNNING` | `SUCCEEDED` | fenced completion; `adopt()` runs inside the same transaction |
| `RUNNING` | `RETRYABLE` | retryable `AppError`; `next_run_at = now + min(60 s, 1 s x 2^(attempts-1))`; becomes `FAILED_FINAL` instead when `attempts >= max_attempts` |
| `RUNNING` | `FAILED_FINAL` | non-retryable `AppError` or any other error (`reason "<code>: <message>"`) |
| `RUNNING` | `BLOCKED` | COLLECT while public read is disabled (`PUBLIC_READ_DISABLED`) |
| `RUNNING` | `CANCELLED` | completion to a non-`SUCCEEDED` state while `cancel_requested = 1` |
| `RUNNING` (lease expired) | `RETRYABLE` / `FAILED_FINAL` | `recoverExpiredResearch` (runs at the start of every claim): `LEASE_EXPIRED` with backoff, or `LEASE_EXPIRED_ATTEMPTS_EXHAUSTED`; attempt row outcome `LEASE_EXPIRED` |
| `FAILED_FINAL`, `BLOCKED` | `QUEUED` | owner retry: `reason OWNER_RETRY`, `max_attempts = min(20, attempts + 1)` (exactly one more attempt; `attempts` is never reset) |

Owner cancel of `RUNNING` only sets `cancel_requested = 1`; if that attempt then succeeds, the job ends `SUCCEEDED`
and its results are adopted. Research jobs have no internal checkpoints; a retry re-runs the whole job. Owner cancel
of a terminal job (`SUCCEEDED`, `FAILED_FINAL`, `CANCELLED`, `BLOCKED`) and owner retry of anything except
`FAILED_FINAL`/`BLOCKED` raise `ILLEGAL_TRANSITION`.

### 3.1 Fence, lease, attempt
- `fence` increases by 1 on every claim; the claim's `UPDATE ... WHERE fence = <read value>` lets one claimer win.
- Heartbeat extends the lease only while `state = RUNNING`, `fence` and `lease_owner` match and the lease has not yet
  expired. The worker loop beats every `max(200 ms, leaseMs / 3)`; default lease 30 s (`runWorker`), 60 s for CLI
  `--wait`, 120 s in the dossier script.
- `assertResearchOwnership` (inside the completion transaction) throws `STALE_FENCE` unless state `RUNNING`, same
  fence, same worker and lease not expired. `execute()` maps `STALE_FENCE` to `'STALE'`: a stale worker adopts nothing.
- Research claims happen in the worker loop only when no A1 job is claimable.

### 3.2 Idempotency keys
| Key | Value |
|---|---|
| Job `idem_key`, IMPORT_COMMIT | `import:<importId>` |
| Job `idem_key`, OUTLIERS/TRENDS/SCORE/EXPORT | `<KIND>:` + first 24 hex of sha256(canonicalJson({cutoff, outlierConfig or null})) - the same explicit cutoff returns the existing job, even if terminal; an omitted cutoff is `now` (ms precision) |
| Job `idem_key`, COLLECT | `COLLECT:` + first 24 hex of sha256(canonicalJson({github sorted, hnQueries sorted, at: now truncated to the UTC hour})); `max_attempts` 3 |
| Effect `import:<importId>` | written in the IMPORT_COMMIT adopt transaction with `{added}` |
| Effect `run:<jobId>` | written with each OUTLIERS/TRENDS/SCORE/EXPORT run row |
| Effect `collect:<jobId>` | written in the COLLECT adopt transaction |

A second insert of the same effect key violates the primary key and rolls back the whole adopt transaction.

## 4. Identifier formats

| Prefix | Format | Source |
|---|---|---|
| `imp-` | `imp-` + 12 chars `[a-z0-9]` (random, `newId`) | import receipt |
| `rj-` | `rj-` + 12 chars `[a-z0-9]` (random) | research job |
| `rr-` | `rr-<jobId>-f<fence>`, truncated to 64 chars (e.g. `rr-rj-cxkbhy4rca0j-f1`) | research run (deterministic per attempt) |
| `ev-` | `ev-` + first 24 hex of the evidence `dedup_key` | evidence |
| `vo-` | `vo-` + first 24 hex of sha256(videoId + `\|` + observedAt) | video snapshot |
| `co-` | `co-` + first 24 hex of sha256(competitorId + `\|` + observedAt) | competitor snapshot |

All ids satisfy `Id` = `^[a-z0-9][a-z0-9_-]{0,63}$`. Trends `series_key` = first 32 hex of sha256(canonicalJson({geo,
property, category, terms sorted, granularity, start, end})).

## 5. Artifact paths

Channel root = `<dataDir>/artifacts/<workspaceId>/<channelId>` (`ArtifactStore.channelRoot`). Writes go through
`resolveForWrite` + `writeFileAtomic`; reads through `resolveForRead`.

| Path (relative to channel root) | Written by | Content |
|---|---|---|
| `_research/imports/<importId>.csv` | every preview | exact uploaded bytes (re-hashed before commit) |
| `_research/exports/<runId>/export.json` | EXPORT job | A3 export (pretty JSON) |
| `_research/exports/<runId>/candidates.csv` | EXPORT job | formula-safe CSV (`csvCell`) |
| `_research/exports/<runId>/report.md` | EXPORT job | human report, "Not a calendar, not an approval." |

Export files are written before adoption; an attempt that does not adopt (crash, stale fence) leaves its
`rr-<job>-f<fence>` directory behind, and the next attempt writes to a new fence directory. Transfer bundles
(`wr export`) copy the whole `<artifactsRoot>/<workspaceId>` tree and an online SQLite backup, so research tables, staged
import CSVs (including rejected ones) and export files are all included (test A2-T02).

## 6. A3 export `wr.a3-research-export/1` (`A3ResearchExportSchema`)

| Field | Content |
|---|---|
| `schemaVersion` | literal `wr.a3-research-export/1` |
| `workspaceId`, `channelId` | scope |
| `profileRevision`, `profileDigest` | latest profile at build time |
| `asOf` | run cutoff |
| `researchRunId` | `rr-<jobId>-f<fence>` of the EXPORT run |
| `dataClass` | profile `data_class` (`FIXTURE` or `REAL`; `MIXED` is allowed by the schema but never produced) |
| `sources[]` | `{sourceId, status, statusReason, evidenceCount}`; count = evidence rows with that sourceId visible at `asOf` |
| `evidence[]` | `{evidenceId, sourceId, evidenceClass, url, contentHash, observedAt, stale, conflicted}` for evidence with `observedAt <= asOf`; `stale` = freshness not `FRESH` |
| `candidates[]` | `{candidate: Candidate, score: ScoreResult}` in rank order, scored at `asOf` inside the export job |
| `mixScenarios[]` (<= 6) | fixed two entries, each `isCalendar: false` |
| `measurementPlan[]` (<= 20) | fixed five strings |
| `unresolved[]` (<= 40) | no Trends data; no outlier ratios; every source whose status is not AVAILABLE |
| `notACalendar` | literal `true` |
| `digest` | see below |

Canonical digest rule: `digest = sha256Hex(canonicalJson(export without the digest field))`, then the object is
validated with `A3ResearchExportSchema.parse`. Verified on the real dossier: recomputing over
`dossier/A3_RESEARCH_EXPORT.json` minus `digest` gives the stored
`5685efaa5b6dffca1d019fbbac27775e689a6d3e94e65a005554ecd26820abc7`.

## 7. Errors

Every interface returns `{code, message (redacted), retryable, correlationId, evidenceId, state, details?}`. Zod
failures map to `VALIDATION_FAILED` on HTTP, CLI and MCP. A2 adds four codes.

| Code | HTTP | Default retryable | CLI exit | Raised by (research) |
|---|---|---|---|---|
| `VALIDATION_FAILED` | 400 | no | 2 | schema, CSV file-level limits, missing profile, future cutoff, unknown pillar/locale/evidence id |
| `UNAUTHENTICATED` | 401 | yes | 1 | no owner session |
| `FORBIDDEN` | 403 | no | 4 | non-owner mutation |
| `CSRF_FAILED`, `ORIGIN_REJECTED` | 403 | no | 1 | HTTP guards |
| `NOT_FOUND` | 404 | yes | 3 | id not in this channel (cross-channel ids are NOT_FOUND) |
| `ILLEGAL_TRANSITION` | 409 | no | 1 | job cancel/retry from a disallowed state |
| `STALE_FENCE` | 409 | yes | 1 | lost lease (worker side; mapped to `STALE`) |
| `SOURCE_BLOCKED` (new) | 403 | no | 4 | host/path not on the public-read allowlist |
| `NETWORK_BLOCKED` (new) | 403 | no | 4 | non-https, credentials, port, IP literal, redirect, oversize, deadline, blocked DNS answer |
| `RATE_LIMITED` (new) | 429 | yes | 1 | HTTP 429, or 403 with `x-ratelimit-remaining: 0` |
| `SOURCE_UNAVAILABLE` (new) | 503 | only if upstream status >= 500 | 1 | other non-200 upstream status |
| `INTERNAL` | 500 | `false` for non-AppError exceptions (message hidden); `true` for `AppError('INTERNAL')`, e.g. the CLI `--wait` timeout | 1 | unexpected errors |

Codes not in the HTTP table map to 400. Inside a COLLECT job these errors become job states (section 3) and a
`research_source_checks` row: `RATE_LIMITED` -> `RATE_LIMITED`, `SOURCE_BLOCKED`/`NETWORK_BLOCKED` ->
`POLICY_BLOCKED`, anything else -> `UNAVAILABLE`.

## 8. HTTP routes (`apps/server/src/http.ts:202-243`)

Reads need the owner session. Mutations need session + `x-wr-csrf` + allowed `Origin` + loopback `Host`, and the
service additionally requires the owner principal.

- `GET /api/channels/:ch/research/` `status`, `profile`, `sources`, `imports`, `imports/:id`, `evidence?asOf&kind&sourceId`,
  `competitors`, `videos?competitorId`, `trends`, `runs?kind`, `runs/latest/:kind`, `runs/:id`, `candidates`,
  `candidates/:id`, `jobs`, `jobs/:id`, `exports/:id`.
- `PUT /api/channels/:ch/research/profile`; `POST .../imports/preview` (body limit 3 MiB), `.../imports/:id/commit`,
  `.../runs` `{kind, cutoff?, outlierConfig?}`, `.../collect` `{github[], hnQueries[]}`, `.../candidates`,
  `.../candidates/review`, `.../jobs/:id/cancel|retry`; `POST /api/research/public-read` `{enabled}` (workspace-wide).

## 9. MCP tool permission matrix (`apps/mcp/src/server.ts`)

The MCP process is started without owner authority (`withOwnerAuthority: false`; `buildMcp` refuses otherwise) and
acts as principal `{kind: 'mcp'}`.

| Tool | Operation | Bound |
|---|---|---|
| `research.status` | read status/counts/jobs/sources | - |
| `research.evidence.list` | read evidence + claim assessment | `limit` 1..100 (default 50) for items and claims; excerpt <= 600 chars |
| `research.competitors.list` | read latest competitor snapshots | first 100 |
| `research.outliers.latest` | read latest OUTLIERS run | `limit` 1..100 results |
| `research.candidates.list` | read ranked candidates | `limit` 1..100 |
| `research.candidate.get` | read one candidate (optional revision) | - |
| `research.candidate.propose` | propose a candidate revision (same validation as owner) | body validated by `CandidateProposalSchema` |
| `research.propose` (A1) | fixture research evidence only | topic <= 300 chars |

| Operation | Owner (HTTP session / CLI key) | MCP | Agent principal | Worker |
|---|---|---|---|---|
| Read research data | yes | yes (tools above) | yes (service) | own claims |
| Propose candidate | yes | yes | yes | no |
| Set profile, import preview/commit, request runs, collect, review tag, job cancel/retry, public-read toggle | yes | **no tool; service refuses (`FORBIDDEN`)** | refused | no |
| Execute research jobs | no | no | no | yes (fenced) |

No MCP tool takes a file path, URL, shell command or SQL. No research route or tool reads or writes plans,
approvals, runs, intents or publishing state.

## 10. CLI (`apps/cli/src/research-cmd.ts`, owner key from the data dir)

```
wr research status <ch> | sources list <ch> | sources public-read on|off
wr research profile show <ch> | profile set <ch> --file <json {body,dataClass,scoreConfig?,outlierConfig?}>
wr research import preview <ch> --schema <id> --source <sourceId> --file <csv> [--policy REJECT_BATCH|VALID_ROWS_ONLY]
      [--class OWNER_IMPORT|PUBLIC_READ_VERIFIED|DOC_ONLY|SEARCH_ONLY] [--label T]
      [--geo US --property web|youtube|news|images|shopping --category C --retrieved-at ISO]   (trends only)
wr research import commit <ch> <importId> [--wait] | import list <ch> | import show <ch> <importId>
wr research collect <ch> [--github owner/repo,...] [--hn "q1|q2"] [--wait]
wr research competitors list <ch> | videos list <ch> [--competitor ID] | evidence list <ch> [--as-of ISO]
wr research outliers run <ch> [--cutoff ISO] [--wait] | trends run <ch> [--cutoff ISO] [--wait]
wr research topics propose <ch> --file <json {candidateId,body}> | topics score <ch> [--cutoff ISO] [--wait]
wr research topics list <ch> | topics show <ch> <candidateId>
wr research topics review <ch> <candidateId> <revision> <UNREVIEWED|OWNER_LIKED|OWNER_REJECTED|OWNER_HOLD> [--note T]
wr research export <ch> [--cutoff ISO] [--wait] [--out <dir>] | jobs <ch> | job cancel|retry <ch> <jobId>
```
Global flags: `--data <dir>` (default `.wr-data` or `$WR_DATA_DIR`), `--json`, `--ws <workspaceId>`. `--wait` runs
this channel's research jobs in-process (fenced, worker id `cli-rw-<pid>`) until the job is terminal, max 120 s.
`export --wait --out <dir>` writes `A3_RESEARCH_EXPORT.json`, `.csv`, `.md` into `<dir>`.

Exit codes:
| Exit | When |
|---|---|
| 0 | success; `--wait` job `SUCCEEDED`; `import commit` without a new job and receipt not `REJECTED` |
| 1 | `--wait` job ended `FAILED_FINAL`/`CANCELLED` (and `BLOCKED` for `export --wait`); `import commit` -> `REJECTED`; `--wait` timeout (`INTERNAL`); errors not listed below |
| 2 | `VALIDATION_FAILED` (bad flags, unknown research sub-command, schema errors); `wr` with no command |
| 3 | `NOT_FOUND` |
| 4 | `--wait` job `BLOCKED` (collect, outliers, trends, score, import commit); `FORBIDDEN`, `SOURCE_BLOCKED`, `NETWORK_BLOCKED` and the A1 policy codes |
