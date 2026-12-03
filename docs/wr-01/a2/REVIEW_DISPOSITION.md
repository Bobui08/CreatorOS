# WR-01.A2 — Review disposition

Statuses:
- **FIXED_VERIFIED:** code fix plus a discriminating test that passes.
- **MITIGATED:** limitation documented, unsafe path fails closed.
- **BACKLOG:** explicit, not claimed as done.
- **NOT_RUN**, **OPEN**.

## Carry-over ChatGPT findings (CR-A1-01..04)
| ID | Finding | Disposition | Evidence | Status |
|---|---|---|---|---|
| CR-A1-01 | Confirm driver ADR, pinned Node runtime, local-only WAL, migration/backup safety; keep node:sqlite; macOS later | ADR-A1-01 re-read. No driver change (ADR-A2-00). Migration v3 is additive and checksummed. The backup/restore test now covers research tables and `_research/` files, and A2-F03 adds research-job quiescence. | `ADR_ADDENDUM.md`; RS `A2-T02`; R `A2-T02` | FIXED_VERIFIED (Windows); macOS NOT_RUN |
| CR-A1-02 | Resource/process discipline: single heavy-suite lease, no overlapping heavy suites, kill only owned processes | `tests/heavy-lock.ts` (O_EXCL lock, live holder never killed, explicit stale recovery, owner-only release). Wired into mutation, both stress harnesses and E2E. Heavy suites ran one at a time in A2. | HL test; harness logs show the lease id | FIXED_VERIFIED |
| CR-A1-02 (A1-FLAKE-02) | E2E timeout / flake from A1 | Not reproduced in A2 runs. Kept as backlog; not claimed fixed. | QA_REPORT | BACKLOG |
| CR-A1-03 | A1-T27 stays PASS_WITH_LIMITATIONS; don't relabel the document review as a source review | Flags carried unchanged (OWNER_DECISIONS #3). | `A2_HANDOFF.md` | FIXED_VERIFIED (doc) |
| CR-A1-04 | Local commits only; secret/history scan before any push; exclude DB, keys, tokens, raw dumps | Local commit only. The scan of changed and untracked files found 0 hits. `.wr-data/` and `.tmp/` are ignored. No raw copyrighted dumps: evidence rows hold bounded paraphrase and URLs. No push. | `evidence/s9/secret_scan.txt` | FIXED_VERIFIED |

## Owner decisions 1–5
See `OWNER_DECISIONS.md`. All five are applied. The S1 and S2 canaries are not dispatched (no per-command approval during the run).

## Carried A1 findings
| ID | Status in A2 |
|---|---|
| R-04 (P1) | Regression test unchanged and passing; M47 re-run in the A2 mutation report. |
| D-4 sticky POLICY_REFUSAL | A1 tests unchanged and passing. |
| D-2 manual vs background reconcile (P3) | BACKLOG, fail-closed (unchanged). |
| R-10 missed marker (P3) | BACKLOG, fail-closed (unchanged; M53 still killed). |
| N-2 re-gate UI gap (P3) | BACKLOG (unchanged). |

## A2 author-found issues
| ID | Sev | Finding | Fix | Regression | Status |
|---|---|---|---|---|---|
| A2-F01 | P2 | E2E wrote into the immutable A1 evidence folder by default | `EVIDENCE_DIR` defaults to `.tmp/e2e`; committed evidence only via `WR_E2E_EVIDENCE_DIR`; A1 files restored | A1 SHA256SUMS re-check OK | FIXED_VERIFIED |
| A2-F02 | P2 | Committing a file identical to one still COMMIT_QUEUED enqueued a second job. Adoption stayed single because the worker re-checks, but a wasted job was recorded as REJECTED. Found by stress. | `commitImport` treats COMMITTED **or** COMMIT_QUEUED identical content as a duplicate; re-committing a queued import is a no-op | R `A2-T07` (extended); stress `duplicateEnqueued = 0` | FIXED_VERIFIED |
| A2-F03 | P2 | Transfer export quiescence ignored RUNNING research jobs, so a bundle could be taken while a research job was still writing staged or export files | `core/transfer.ts` also refuses when `research_jobs` has RUNNING rows | RS `A2-T02` (export rejected while a research job runs); mutant M72 killed | FIXED_VERIFIED |
| A2-F04 | P3 | The real dossier channel CSV had 7 `discovery` notes over the frozen 300-character limit | Notes moved verbatim to `raw/youtube-channels-discovery-notes.md`; the CSV keeps a lead plus a pointer; contract unchanged | real import 20/20 rows | FIXED_VERIFIED |
| A2-F05 | P3 | Research view refresh race: a research job queued and settled between two 10 s job polls was never seen as active, so the view never refreshed (Export list stayed empty after "Build A3 export"). Found as a mobile E2E failure of R4 in the post-review E2E run (26 passed, 1 failed, 1 not run). | `views/Research.tsx` also refreshes once whenever the set of settled jobs (id:state) changes | E2E rerun 28/28 (R4 desktop + mobile) | FIXED_VERIFIED (E2E only) |

## Independent review (INDEPENDENT_REVIEW.md, verdict GO_WITH_FIXES, 0 P0/P1)
`RF` = `tests/integration/research-review-fixes.test.ts`. Each new guard has a mutant, and each mutant was killed in a targeted run before the full mutation run.

| ID | Sev | Finding | Fix | Regression | Status |
|---|---|---|---|---|---|
| R2-01 | P2 | An import stuck in COMMIT_QUEUED (commit job cancelled, FAILED_FINAL or BLOCKED) blocked that file content forever | `releaseFailedCommits()` sets the import to REJECTED with reason `COMMIT_JOB_<state>`. It runs before preview/commit dedup, after owner job actions, and after every IMPORT_COMMIT execution | RF R2-01 (cancel → REJECTED → same bytes re-import and commit); M73 | FIXED_VERIFIED |
| R2-02 | P2 | A video import with a broken header (duplicate column) was committable under VALID_ROWS_ONLY, because the cross-reference step reset `rowsValid` | Video preview keeps `rowsValid = 0` on header errors. `commitImport` rejects any file-level (row 0) error whatever the policy (`FILE_LEVEL_ERRORS`) | RF R2-02; M74 | FIXED_VERIFIED |
| R2-03 | P2 | A corrected snapshot (same video and observed_at, different values) was silently dropped by INSERT OR IGNORE | Snapshots stay immutable (no overwrite), but the conflict is now recorded in the import's `reason` (`CONFLICTING_SNAPSHOT …`). The owner re-observes with a new `observed_at` | RF R2-03; M75 | FIXED_VERIFIED (partial): video snapshots only; channel-snapshot corrections still dropped silently — residual FRR N-4, BACKLOG |
| R2-04 | P2 | An agent or MCP proposal could supersede an owner-reviewed candidate in lists and the export | Non-owner new revision → `CONFLICT` when **any** revision's latest review is ≠ UNREVIEWED, or the latest revision was written by the owner (widened after final re-review N-2, which found the first guard checked only the latest revision). The owner can still revise; resetting a review to UNREVIEWED releases the candidate | RF R2-04 (incl. N-2 cases); M76 (retargeted to the new guard) | FIXED_VERIFIED |
| R2-05 | P2 | SCORE/EXPORT at an old cutoff dropped candidates revised after it, so replay was not reproducible | `latestCandidates(s, asOf)` picks the latest revision created at or before the cutoff. The export joins scores by `candidateId@revision` | RF R2-05; M77 | FIXED_VERIFIED |
| R2-06 | P2 | SSRF gaps: hex NAT64, 6to4, IPv4-compatible, SIIT, Teredo | `expandV6()` normalises every IPv6 literal to 8 hextets. The guard blocks ::/96 (compat), checks embedded v4 for ::ffff:0:0/96 and 64:ff9b::/96, and refuses 64:ff9b:1::/48, SIIT, 2002::/16, 2001::/32, plus the existing ULA, link-local, site-local, multicast, documentation and discard ranges. Malformed input is refused | RF R2-06 (14 blocked, 3 public allowed); M60, M78 | FIXED_VERIFIED |
| R2-07 | P2 | DNS rebinding hook untested | Test resolves `localhost` through `guardedLookup` → `EBLOCKEDADDR` (no external network) | RF R2-07; M79 | FIXED_VERIFIED (partial): hook behaviour tested; its wiring into `httpsTransport` and the empty-answer check are untested — residual FRR N-5, BACKLOG (public read is off in A2) |
| R2-08 | P3 | Claim re-assessment for an as-of view can use later corrections | Not changed: SCORE/EXPORT already filter evidence by `observedAt <= cutoff`. The look-ahead affects only the read-only `evidence?asOf` view | — | BACKLOG |
| R2-09 | P3 | `toUtcInstant` accepted calendar-invalid dates with an offset | The literal Y-M-D is validated for every instant | full suite | FIXED_VERIFIED |
| R2-10 | P3 | Freshness FRESH with a negative age (future date) | Age < −1 day → `UNKNOWN` | full suite | FIXED_VERIFIED |
| R2-11 | P3 | Result-claim regex is narrow | Not changed; documented in RESEARCH_METHODOLOGY as a heuristic. Owner review stays mandatory | — | BACKLOG |
| R2-12 | P3 | SCORE/EXPORT digests do not hash every dependency | Not changed. The export digest covers the full export body, including evidence and scores; the SCORE `inputDigest` limitation is documented | Not changed. The export digest covers the full export body, but re-exporting the same cutoff later can give a different body and digest: review status, profile/config, source status and the latest OUTLIERS run are read as of now, not as of the cutoff (reproduced by the final re-review). Only candidate revisions replay deterministically (R2-05). The SCORE `inputDigest` limitation is documented | BACKLOG |
| R2-13 | P3 | RATE_LIMITED retry ignores the reset header and has no jitter | Not changed (public read is off, no live calls in A2) | — | BACKLOG |
| R2-14 | P3 | Worldwide Trends branch unreachable (geo `WORLD` rejected) | `WORLD` accepted as meta geo; header label "Worldwide" required for it | RF G-11 | FIXED_VERIFIED (partial): WORLD works; an unknown meta geo label is not cross-checked against the header — residual FRR N-6, BACKLOG |
| R2-15 | P3 | Trend windows positional, not calendar | Not changed; documented | — | BACKLOG |
| R2-16 | P3 | `UNKNOWN_COMPETITOR` errors use `row: -1` | Not changed (no line number is available after parsing); consumers read receipts as raw JSON | — | BACKLOG |
| R2-17 | P3 | Demand component filled from global HN/GitHub proxies | Already labelled DERIVED and capped ≤45; the dossier states it is not US demand. A real US measure waits for an owner Trends export | — | BACKLOG (re-labelled from MITIGATED after the final re-review: no "proxy, not US-measured" flag exists in the data; only the docs say so) |
| R2-18 | P3 | TOCTOU in stale heavy-lock recovery | Not changed. Recovery is explicit and heavy suites are started one at a time by one operator | — | BACKLOG |
| R2-19 | P3 | MCP `research.outliers.latest` not fully bounded | Arrays inside each result are capped at 20 | typecheck; RI MCP | FIXED_VERIFIED |

## Final re-review (FINAL_RE_REVIEW.md, verdict GO_WITH_LIMITATIONS, 0 P0/P1)
Fresh-context same-vendor reviewer; its IDs are prefixed FRR here to avoid confusion with the A1 N-1..N-6.

| ID | Sev | Finding | Fix | Regression | Status |
|---|---|---|---|---|---|
| FRR N-1 | P2 | JSON Schema export stale: 17 A2 schemas missing, `ApiError` drifted; `--check` exited 1 (and `pnpm verify` does not run it) | `pnpm schemas:export`; 57 schemas committed | `export-schemas.ts --check` exit 0 in the final run (`evidence/s9/schemas_check.log`) | FIXED_VERIFIED |
| FRR N-2 | P3 | R2-04 guard bypass via a review on a non-latest revision, or an owner-written unreviewed revision | see R2-04 | RF R2-04; M76 | FIXED_VERIFIED |
| FRR N-3 | P3 | G-07 regression test asserted nothing (fixture always on HOLD) | Hold-free fixture; asserts no holds, observed < 65 (discriminates the old rule) and RESEARCH_MORE; new mutant M81 | RF G-07; M81 | FIXED_VERIFIED |
| FRR N-4 | P3 | Channel snapshot corrections dropped silently (R2-03 residual) | Not changed (snapshots stay immutable; competitor metrics are display-only in A2) | — | BACKLOG |
| FRR N-5 | P3 | DNS-hook wiring and empty-answer check untested (R2-07 residual) | Not changed; public read is off in A2 | — | BACKLOG |
| FRR N-6 | P3 | Unknown meta geo label not cross-checked (R2-14 residual) | Not changed | — | BACKLOG |
| FRR N-7 | P3 | Import shows COMMIT_QUEUED after its commit job is ended by lease-expiry recovery until the next import action; a retry of that job reports SUCCEEDED "nothing to do" | Not changed (display-only; the file is never blocked, R2-01 release runs on the next action) | — | BACKLOG |
| FRR (A1 evidence) | — | The A1 stress harness rewrites `docs/wr-01/a1/evidence/s5/stress_*.json` in place | The final-run script copies them to `evidence/s9/a1_stress/` and restores A1 files with `git checkout`; `sha256sum -c docs/wr-01/a1/SHA256SUMS` re-checked before commit | `evidence/s9/a1_sha256sums_check.txt` | MITIGATED (harness default unchanged) |

## Docs-agent gap list (G-xx, from RESEARCH_METHODOLOGY / DATA_AND_STATE_CONTRACTS / RUNBOOK authors)
| Gap | Disposition |
|---|---|
| Cancelled/failed import commits stuck | = R2-01, fixed |
| Cancelling a running job does not interrupt it | Documented (cooperative); dashboard text corrected (a successful result is kept, otherwise CANCELLED instead of retry) |
| Video corrections cannot be imported | = R2-03 (reported; re-observe with a new `observed_at`) |
| SCORE drops revised candidates | = R2-05, fixed |
| G-07 incomplete evidence was LOW_PRIORITY | Fixed: `coverage < 0.8` → RESEARCH_MORE (spec §6); RF G-07; methodology §5.3 updated |
| Hardcoded mixScenarios / measurementPlan (US, 25–44) | Fixed: markets and age bands come from the profile; the format split appears only when the profile has >1 format |
| G-11 WORLD geo | = R2-14, fixed |
| IMPORT_FORMATS `evidence_class` marked required | Doc fixed (optional, defaults to the import class) |
| CLI `export --wait` exit 1 for BLOCKED | Fixed: exit 4 (same as other `--wait` commands) |
| Dossier script not deterministic (`recheckAt` from wall clock) | Fixed: anchored on the newest imported evidence observation; validation receipt regenerated by `scripts/a2-validate-export.ts` |
| Profile change only via CLI | Fixed: dashboard Audience tab has a JSON profile editor (owner PUT, new revision); E2E R5 |
| Confidence factors limited; outliers flagged at EXPLORATORY confidence; Trends config fixed; evidence dedup on `dedup_key` only; orphan export dirs; staged raw imports in backups; COLLECT writes no run; same-cutoff runs deduplicated; digital-product vs own-product wording | Documented limitations (BACKLOG); none weakens a safety guard |
