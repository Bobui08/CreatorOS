# WR-01.A2 — Final re-review of the independent-review fixes

**Reviewer:** fresh-context Claude subagent, same vendor as the author and the first reviewer. This is not a cross-provider review. I did not write the A2 code or the fixes.
**Method:** I read the code of the A2 working tree (uncommitted, on top of `d522471`) and ran targeted reproductions. These were `node` scripts that import the workspace sources and use throw-away `tmpDir()` services, kept outside the repo. I also ran the four research integration suites.
**Not done:** no mutation, stress, E2E or `pnpm verify` run. I made no edits outside this file, no commit and no network calls.
**Date:** 2026-12-03.

## 1. Test re-run

Command:
`pnpm -s exec vitest run tests/integration/research.test.ts tests/integration/research-review-fixes.test.ts tests/integration/research-sources.test.ts tests/integration/research-interfaces.test.ts`

Result: **exit 0. 4 files passed (4), 29 tests passed (29)**: research 17, review-fixes 7, interfaces 3, sources 2. Duration 4.9 s.

Side effect: the repo's vitest config writes `.tmp/vitest-results.json`. My run (21:12:09 local) overwrote the copy written by the background `verify_final` step (which ended 21:11:57). Do not use that file as evidence of the full verify run; use `evidence/s9/verify_final.log`.

## 2. Per-finding verdicts (R2-01..R2-19 and other FIXED_VERIFIED items)

| ID | Claimed | Re-review verdict | Evidence |
|---|---|---|---|
| R2-01 | FIXED_VERIFIED | **CONFIRMED_FIXED** (two P3 notes) | Repro: tampering with the staged file gives FAILED_FINAL; the import becomes `REJECTED (COMMIT_JOB_FAILED_FINAL: STAGED_FILE_HASH_MISMATCH)`; the same bytes then re-import to COMMITTED with `duplicateOf null`. Cancel of a QUEUED job is covered by RF. No path leaves the file permanently blocked, because `releaseFailedCommits` runs before every preview/commit dedup (`research-service.ts:168, 219`). Notes: (a) a commit job cancelled while RUNNING whose lease then expires is moved to CANCELLED by `recoverExpiredResearch` (`research-queue.ts:58`). The import still *shows* COMMIT_QUEUED in `listImports`/`getImport` until the next preview, commit or job action (reproduced). This is display only. (b) An owner `retry` of the released job ends SUCCEEDED with "import is REJECTED; nothing to do" (`:514`). That is harmless but reads as success. |
| R2-02 | FIXED_VERIFIED | **CONFIRMED_FIXED** | `:166` keeps `rowsValid=0` on header errors, and `commitImport` `:231-233` rejects any row-0 error under any policy. All header/meta errors in the importers use row 0 (`importers.ts:75-79`, trends `c0`). Header errors are emitted before row errors, so the 200-error truncation cannot hide them. RF R2-02 passes; M74. |
| R2-03 | FIXED_VERIFIED (video supersedes = BACKLOG) | **PARTIAL** | Video conflicts are now reported (`:544-548, 572`; RF R2-03; M75). **Channel snapshots are not covered.** The `wr.youtube-channels/1` branch (`:533-538`) still uses a bare `INSERT OR IGNORE`. Repro: re-import of fx-alpha with `subscribers` 120000→99000 at the same `observed_at` gives `COMMITTED added 0 reason null`, and 120000 stays stored. The first review asked for "the same for channels". Impact is low (subscribers do not feed the outlier math), so P3. |
| R2-04 | FIXED_VERIFIED | **PARTIAL** | The guard (`:366-370`) checks only the review of the *latest* revision. The owner is never blocked (confirmed: the owner can still revise, e.g. rev5). Bypass, reproduced: agent rev1 → agent rev2 → owner tags **rev1** OWNER_LIKED (e.g. it was the revision on screen, or via CLI `candidate review <id> 1`) → agent rev3 is accepted, and the list/export show `[3,"Agent rev3","UNREVIEWED","agent"]`. That is the original symptom. Also, an agent may supersede an owner-*authored* but unreviewed revision. See N-2. |
| R2-05 | FIXED_VERIFIED | **CONFIRMED_FIXED** (for candidate revisions) | `latestCandidates(s, asOf)` uses `max(revision) WHERE created_at <= cutoff` (`:392-396`), and the export joins on `candidateId@revision` (`:632`). Repro: a later revision does not change the export at the old cutoff (`c1@1`, digest equal). The replay is still **not fully deterministic**: a later owner review changes `reviewStatus` in the export body, so the digest differs (reproduced: UNREVIEWED→OWNER_LIKED, `digest equal? false`). Profile/config, source status and the OUTLIERS run are also taken "as of now". These were listed under R2-12 (BACKLOG), so I do not count them against R2-05, but R2-12's disposition text should name them (see §3). |
| R2-06 | FIXED_VERIFIED | **CONFIRMED_FIXED** | `isBlockedIp` was tested with 43 forms. Blocked: hex/dotted NAT64 to private v4, 64:ff9b:1::/48, 6to4, `::a.b.c.d`/`::7f00:1`, SIIT `::ffff:0:x`, mapped (dotted, hex, uppercase), Teredo, ULA, link-local, site-local, multicast, documentation, discard, `::`, `::1`, bracketed, zone ids, and malformed forms (`00000::1`, `::ffff:010.0.0.1`, `1::2::3`, 9 groups), all fail closed. Public v6 is allowed. Not blocked, with no SSRF value: `::ffff:192.88.99.1` (deprecated 6to4 anycast), `3fff::/20` (new documentation range), `5f00::/16`. Optional hardening only. |
| R2-07 | FIXED_VERIFIED | **PARTIAL** | `guardedLookup` is now tested (`localhost` → EBLOCKEDADDR) and M79 kills "answers not checked". The *wiring* is still untested: removing `lookup: guardedLookup` from `httpsTransport` (`fetch.ts:117`) or the `list.length === 0` check (`:108`) fails no test (`grep httpsTransport tests/` returns nothing). The wiring is the actual rebinding defence. P3, because public read is off by default. |
| R2-08 | BACKLOG | ACCEPTED_BACKLOG | It is true that SCORE/EXPORT pre-filter evidence by `observedAt <= cutoff` before `assessClaims` (`:582-584, 633-634`). The look-ahead is limited to the evidence read model and MCP list. |
| R2-09 | FIXED_VERIFIED | **CONFIRMED_FIXED** | `2026-02-30T..+07:00` and `2026-02-29T..+01:00` → null; `2024-02-29` accepted. Note: `T24:00:00Z` is accepted and rolls over to the next day (ISO 8601 allows it). Informational. |
| R2-10 | FIXED_VERIFIED | **CONFIRMED_FIXED** | A future date gives `UNKNOWN` (age −182). Skew within 1 day stays FRESH (documented). The NaN case still returns FRESH, but every writer validates dates (importer `instant()`, HN `created_at` parsed and checked at `:721`), so it is unreachable today. |
| R2-11 | BACKLOG | ACCEPTED_BACKLOG | The regex is documented as a heuristic (`RESEARCH_METHODOLOGY.md:239`). |
| R2-12 | BACKLOG | ACCEPTED_BACKLOG (wording understated) | See R2-05 note and §3. |
| R2-13 | BACKLOG | ACCEPTED_BACKLOG | Public read is off and there are no live calls. |
| R2-14 | FIXED_VERIFIED | **PARTIAL** | WORLD/Worldwide now imports cleanly; WORLD + "United States" and US + "Worldwide" give GEO_MISMATCH. The second half of the finding is unfixed: a meta geo with no known label is not checked. `DE` + "(United States)" header → `[]` errors; `US-CA` + "(United States)" → `[]` (`importers.ts:308-309`). P3. |
| R2-15 | BACKLOG | ACCEPTED_BACKLOG | Documented (`RESEARCH_METHODOLOGY.md:174-178`). |
| R2-16 | BACKLOG | ACCEPTED_BACKLOG | Documented (`DATA_AND_STATE_CONTRACTS.md:47`). |
| R2-17 | MITIGATED | **ACCEPTED_BACKLOG (MITIGATED is overclaimed)** | The UI shows the basis ("derived") per component (`CandidatesTab.tsx:279-286`), and the dossier states the demand number is a proxy. However, no "proxy / not US-measured" flag was added to the UI or export, and the disposition's own definition of MITIGATED ("unsafe path fails closed") does not apply. Relabel as BACKLOG. |
| R2-18 | BACKLOG | ACCEPTED_BACKLOG | Test infrastructure only. |
| R2-19 | FIXED_VERIFIED | **CONFIRMED_FIXED** | Every top-level array in each outlier result (`peerVideoIds`, `excludedPeers`) is capped at 20, and the result count is capped by `limit` ≤ 100. `peerCount` is kept, but no total for `excludedPeers` is reported. Minor. |
| G-07 (coverage < 0.8 → RESEARCH_MORE) | Fixed (RF G-07) | **CONFIRMED_FIXED in code; regression test vacuous** | `scoring.ts:61-65` keeps precedence NO_SCORE > HOLD > HIGH > RESEARCH_MORE > LOW. Checked directly: no-hold coverage 0.65 / conservative 40 → RESEARCH_MORE; knownW 0 → NO_SCORE; a hold plus low coverage → HOLD. The RF test never asserts this, see N-3. There are 0 LOW_PRIORITY candidates with coverage < 0.8 in `TOPIC_CANDIDATES.json`. |
| G-11 / mixScenarios / measurementPlan | Fixed | CONFIRMED_FIXED | The export takes markets and age bands from the profile, and the format split appears only when formats > 1 (`:640-652`). |
| CLI export `--wait` exit 4 | Fixed | CONFIRMED_FIXED | `research-cmd.ts:55, 140`. |
| Profile editor | Fixed | CONFIRMED_FIXED | Owner-only PUT (`http.ts:232`, `mutation(req)`), validated by the server. The text resets only when the revision or digest changes, so a background refresh does not wipe an edit. Minor: a first-ever profile is always saved as `REAL`. |
| Research.tsx settled-jobs refresh | New | **CONFIRMED, no loop** | `settledSig` is a pure function of the `(id:state)` pairs. A refresh refetches jobs, gets the same signature, and does not bump again. The first load does not bump, and empty data returns early. Worst cases are one extra refresh on a channel switch and a double bump when a job is seen active and then settled. Both are harmless. |
| A2-F01 | FIXED_VERIFIED | CONFIRMED_FIXED (E2E only) | `tests/e2e/server.ts:19` defaults to `.tmp/e2e`. Note: the **A1 stress harness** still writes into `docs/wr-01/a1/evidence/s5/` by default (`tests/stress/run-stress.ts:7, 244`). While I worked, the background final run modified `stress_11.json` (A1 SHA256SUMS check: 1 FAILED). `.tmp/a2-final-run.sh` restores it with `git checkout` after the step. Re-run `sha256sum -c docs/wr-01/a1/SHA256SUMS` after the run ends. |
| A2-F02, A2-F03, A2-F04 | FIXED_VERIFIED | CONFIRMED_FIXED | F02: dedup includes COMMIT_QUEUED (`:224`). F03: `transfer.ts` refuses on RUNNING `research_jobs` (M72). F04: CSV notes are ≤ 300 characters (max 299). |
| CR-A1-02, CR-A1-04 | FIXED_VERIFIED | CONFIRMED (by reading) | heavy-lock is wired into the stress/mutation/E2E harnesses; the secret scan record exists. Not re-run. |

## 3. Honesty of the BACKLOG / MITIGATED dispositions

- The BACKLOG items are not claimed as fixed, and each one is documented somewhere in the A2 docs.
- **R2-17** should be BACKLOG, not MITIGATED (see table).
- **R2-12** says "the export digest covers the full export body". That is true, but it hides the actual problem: re-exporting the same cutoff later can change the body, through the current review status (reproduced), the current profile/config, source status and the latest OUTLIERS run. It should say so plainly.
- **R2-03, R2-04, R2-07, R2-14** are marked FIXED_VERIFIED but are only partly fixed (residuals above, all P3). They should be relabelled FIXED_VERIFIED (partial) with the residual listed as BACKLOG.

## 4. New findings

| ID | Sev | file:line | Finding | Reproduction | Suggested fix |
|---|---|---|---|---|---|
| N-1 | **P2** | `packages/contracts/scripts/export-schemas.ts` (`--check`); `packages/contracts/schemas/` | **JSON Schema export is stale.** 57 schemas are expected and 40 are committed. The 17 new A2 contracts (incl. `A3ResearchExport`, `Candidate`, `ScoreResult`, `Evidence`, `ImportReceipt`) are missing, and `ApiError.schema.json` drifted (new error codes). The author's own final run records `schemas_check exit=1` in `evidence/s9/run_status.txt`. `pnpm verify` does not include this check, so it passed. The A3 export contract is a handoff artifact. | `node packages/contracts/scripts/export-schemas.ts --check` → 18 `drift:` lines, exit 1. | Run `pnpm schemas:export`, re-check, and commit the schemas with A2. Consider adding `--check` to `verify`. |
| N-2 | P3 | `packages/service/src/research-service.ts:366-370` | **R2-04 guard can be bypassed.** The guard keys off the review of the latest revision only, so an owner review of a non-latest revision (a natural race when an agent proposes while the owner is reviewing) does not protect the candidate. An agent may also supersede owner-authored, unreviewed revisions. | Agent c1 rev1, agent rev2, owner reviews rev1 OWNER_LIKED, agent rev3 → accepted; list = `[[3,"Agent rev3","UNREVIEWED","agent"]]`. | Refuse a non-owner revision when *any* revision has a latest non-UNREVIEWED owner tag, or when the latest revision was created by the owner. Or have the export prefer the newest owner-reviewed revision. |
| N-3 | P3 | `tests/integration/research-review-fixes.test.ts:146` | **The G-07 regression test is vacuous.** `if (r.holdReasons.length === 0) expect(...RESEARCH_MORE)` never runs, because the fixture carries the hold `MEASURED_WITHOUT_EVIDENCE:demand` (result is HOLD). No mutant targets the `coverage < coverageMin` clause, so reverting G-07 fails no test. | Same inputs in a node script → `0.65 40 HOLD ['MEASURED_WITHOUT_EVIDENCE:demand']`. | Set demand `basis` to DERIVED (or give it an evidence id), assert unconditionally, and add a mutant on `\|\| coverage < cfg.highPriority.coverageMin`. |
| N-4 | P3 | `research-service.ts:533-538` | Channel snapshot corrections are still silently dropped (residual of R2-03). | See R2-03 row. | Apply the video conflict check to competitors. |
| N-5 | P3 | `packages/research/src/fetch.ts:108, 117` | The DNS-hook wiring and the empty-answer check are untested (residual of R2-07). | Delete `lookup: guardedLookup` → all tests still pass. | Mock `https.request` and assert `lookup === guardedLookup` and `agent === false`; stub `dns.lookup` returning `[]`. |
| N-6 | P3 | `packages/research/src/importers.ts:308-309` | Unknown meta geo labels are not cross-checked against the header (residual of R2-14). | `geo=DE` + "local ai: (United States)" → no errors. | Fail closed when `GEO_LABEL[geo]` is undefined, or extend the table. |
| N-7 | P3 | `research-service.ts:205-215`, `research-queue.ts:58` | An import whose commit job is terminated by lease-expiry recovery shows COMMIT_QUEUED until the next preview/commit/job action, and an owner retry of a released job reports SUCCEEDED "nothing to do". | Claim, cancel while RUNNING, let the lease expire: job CANCELLED, import COMMIT_QUEUED in `listImports`. | Call `releaseFailedCommits` in the read paths (or in recovery), and refuse retry of a commit job whose import is no longer COMMIT_QUEUED. |

No P0 or P1 found. The owner-only mutation guards, channel scoping and the "research never touches plans/approvals/publishing" boundary still hold in the code I read.

## 5. Verdict

**Verdict: GO_WITH_LIMITATIONS** for the A2 handoff.

Reasons:
- **Fixed and confirmed:** R2-01, R2-02, R2-05, R2-06, R2-09, R2-10 and R2-19. The fixes are correct under adversarial checks.
- **Residuals:** R2-03, R2-04, R2-07 and R2-14 each leave a P3 residual (N-2, N-4, N-5, N-6). None opens a safety or authorization hole.
- **Tests:** the four research suites pass (29/29, exit 0).
- **Condition (N-1, P2):** regenerate and commit the JSON schemas, then confirm `export-schemas.ts --check` exits 0. Until then the A3 contract artifacts are missing and the final run's schema check is red.
- **Doc corrections:** relabel R2-17 as BACKLOG, widen the R2-12 wording, and mark R2-03/04/07/14 as partial with their residuals in BACKLOG.
- **Test fix (N-3):** make the G-07 test assert unconditionally and add its mutant before calling G-07 regression-protected.
- **A1 evidence:** after the background run finishes, re-check `sha256sum -c docs/wr-01/a1/SHA256SUMS`, because the A1 stress step rewrites `stress_*.json` in place.

## 6. Author response (after this re-review)
- N-1 (P2): schemas regenerated (`pnpm schemas:export`, 57 schemas); `--check` re-run in the final run.
- N-2: guard widened to every revision's latest review and to owner-written revisions; regression cases added to RF R2-04; mutant M76 retargeted to the new guard (KILLED in a targeted run).
- N-3: G-07 test made hold-free and unconditional; new mutant M81 on the coverage clause (KILLED in a targeted run).
- Doc corrections applied in `REVIEW_DISPOSITION.md`: R2-17 → BACKLOG; R2-12 wording widened; R2-03/R2-07/R2-14 marked partial with residuals N-4/N-5/N-6 in BACKLOG; N-7 BACKLOG.
- All heavy suites were then re-run once on the final code (`evidence/s9/run_status.txt`, `QA_REPORT.md`). The N-2/N-3 changes themselves were **not** re-reviewed by a separate reviewer; they are covered by the targeted tests and mutants named above.
