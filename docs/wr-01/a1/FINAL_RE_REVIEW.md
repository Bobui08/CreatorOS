# WR-01.A1 — Review dispositions and re-reviews (S6 rounds 2–3)

Round 1 (`INDEPENDENT_REVIEW.md`, snapshot `95acd11`) returned **NO_GO_A1** with 1 P1, 5 P2 and 6 P3 findings. This file records how each was handled and what the two follow-up reviews found. All reviewers were fresh-context Claude subagents (**same vendor as the author**: not a cross-provider review, may share blind spots), read-only, with no network, AI or live calls. Rounds 2 and 3 were code-reading only (a long test run was in progress); every behavioural claim below is backed by the tests named, run in the final evidence run (`QA_REPORT.md`).

## Round 1 findings → fixes
"Discriminates" = the test fails on the `95acd11` source (verified by stashing the source fixes and running the tests: all listed tests failed, then passed with the fixes restored).

| ID | Sev | Fix | Regression test(s) | Mutant | Status |
|---|---|---|---|---|---|
| R-01 | P1 | CLI `import` mints an in-memory owner (`OwnerAuthority.ephemeral()`), no longer writes `owner.key` into the target first | `review-fixes` "R-01 + R-02 CLI: export → import → reconcile → activate…" (real CLI, in-process) | M44 | FIXED_VERIFIED |
| R-02 | P2 | `calendar()` and `startRun()` run the full `authorizationProblems` check (seal, digest, expiry, version). Imported approvals show `REAPPROVAL_REQUIRED` + reasons; `wr run` refuses with `APPROVAL_REQUIRED … SEAL_INVALID`; revoke + approve on the new host documented in RUNBOOK | same CLI test; "R-02 service: startRun refuses an APPROVED row whose seal does not verify" | M45 | FIXED_VERIFIED (owner key intentionally not transferred: secret) |
| R-03 | P2 | Gate refusal before any call keeps the intent `LOCAL_QUEUED` (reason recorded) and blocks only the job; owner Retry re-runs the gate | "R-03 a temporary gate refusal blocks only the job…" (emergency stop between claim and execute → retry → exactly 1 remote object) | M46 | FIXED_VERIFIED |
| R-04 | P2 | Non-owner cannot propose a new version of a plan whose **current** version has a live owner approval (round 3 narrowed it, N-3) | "R-04 a non-owner cannot supersede…" (+ N-3 refinement case) | M47 | FIXED_VERIFIED |
| R-05 | P2 | Lease expiry of a side-effect job always → `RECONCILE_REQUIRED` (attempt budget applies to the retry after reconcile; poison still ends `FAILED_FINAL` via `claimNext`) | "R-05 …last attempt is held RECONCILE_REQUIRED" | M48 | FIXED_VERIFIED |
| R-06 | P2 | Router records the attempt row and usage in an unfenced transaction first (row `STALE_FENCE` when ownership was lost; seq collision → appended), then fences only adoption | A1-T11-05 (charge to a stale worker → VIOLATION, alert, halt, attempt row, nothing adopted); C2-19 updated | M49 | FIXED_VERIFIED |
| R-07 | P3 | `completeJob` never turns `RECONCILE_REQUIRED` into `CANCELLED`; owner cancel of a held job refused | "R-07 …" | M50 | FIXED_VERIFIED |
| R-08 | P3 | `reconcile` returns `HELD LIVE_LEASE` while a publish job for that destination/slot holds an unexpired lease | A1-T12-13/14 now assert HELD, then expire the lease and recover | M51 | FIXED_VERIFIED |
| R-09 | P3 | Worker loop re-runs `reconcilePending` every 60 s (configurable) | "R-09 …" | M52 | FIXED_VERIFIED |
| R-10 | P3 | Re-gate refused for an intent carrying a marker outside `LOCAL_QUEUED` (except N-2) | "R-10 … duplicates" | M53 | FIXED_VERIFIED |
| R-11 | P3 | Final form (after N-1): deactivate at the start of export and **restore the previous state on any failure**; a failed export never leaves the source deactivated | "R-11 a failed export … leaves the source ACTIVE"; "N-1 … DEACTIVATED for the whole export" | — | FIXED_VERIFIED |
| R-12 | P3 | Dashboard: Cancel hidden for `RECONCILE_REQUIRED`; "Mark manual post done" only while a `MANUAL_REQUIRED` destination exists; Reconcile offered for `UPLOAD_ACCEPTED`/`PROCESSING` too | E2E 18/18 (no dedicated unit test) | — | FIXED (E2E only) |

Doc discrepancies from round 1: (1) INDEX/SHA256SUMS/review files now exist; (2)–(4) CR-03, CR-07, CR-05/F-12 statuses corrected in `REVIEW_DISPOSITION.md` (they were overstated at `95acd11`, now backed by the tests above); (5) mutation `gitHeadNote` is now computed from `git status` instead of a fixed (wrong) sentence.

## Round 2 (re-review of the R fixes)
Verdict: **CORE_READY_WITH_LIMITATIONS** — all R items FIXED, each with a discriminating test; six new P3 issues introduced by the fixes:

| ID | Sev | Finding | Disposition |
|---|---|---|---|
| N-1 | P3 (borderline P2) | R-11 moved deactivation after the async backup → a resume mid-export could publish after the snapshot → duplicate on the new host | FIXED: deactivate first + restore on failure. Test "N-1 …" |
| N-2 | P3 | BLOCKED `AUTH_REQUIRED` (definite refusal, nothing created) became un-re-gatable | FIXED in core (exception for `AUTH_REQUIRED`). Test "N-2 …". Usability limit: re-gate is not exposed in CLI/HTTP/UI and needs a new version hash → in A1 recover by a new slot (RUNBOOK). Real-platform validity of "auth refusal = nothing created" is an A5 hypothesis |
| N-3 | P3 | R-04 guard counted approvals of superseded versions | FIXED (only approvals of the current PROPOSED version). Test in R-04 case |
| N-4 | P3 | `STALE_FENCE` rows fed refusal stickiness | FIXED, then refined by D-4 |
| N-5 | P3 | Held job with a cancel request became RETRYABLE-but-unclaimable | FIXED (`releaseHeldJob` → CANCELLED). Test "N-5 …" |
| N-6 | P3 | Held job whose intent is already BLOCKED/MISSED/MANUAL had no action | FIXED in `reconcilePending` (job → BLOCKED with reason / SUCCEEDED for MANUAL_REQUIRED). Test "N-6 …" |

## Round 3 (re-review of the N fixes)
Verdict: **no P1/P2 open in the review-fix set**. N-1, N-3, N-6 FIXED; N-2 FIXED with the caveats above; N-4 FIXED as specified with a design concern; N-5 PARTIAL. New P3 items:

| ID | Sev | Finding | Disposition |
|---|---|---|---|
| D-1 | P3 | A cancel request survived a hold that ended BLOCKED → QUEUED-but-unclaimable after Retry | FIXED: `settleHeldJob` honours the cancel for every non-success outcome. Test "D-1 …" |
| D-2 | P3 | Manual `reconcile(intentId)` and `reconcilePending` settle a held job differently when the intent is already LOCAL_QUEUED/MANUAL_REQUIRED (pre-existing); N-6 comment overstated "non-remote" | Comment corrected. Behaviour difference: OPEN (P3, fail-closed: the manual path parks the job BLOCKED, owner Retry re-gates) |
| D-3 | P3 | Export catch cleaned up staging before restoring host_state; an EBUSY could skip the restore; snapshot handle not closed on error | FIXED: restore first, cleanup best-effort, `snap.close()` in `finally` |
| D-4 | P3 (design) | Excluding STALE_FENCE from POLICY_REFUSAL stickiness allowed provider shopping after a policy refusal | FIXED: POLICY_REFUSAL is sticky whatever the fence; only a stale PERMISSION_DENIED is ignored. A1-T11-06 |
| R-10 leftover | P3 | `LOCAL_QUEUED` → `MISSED_SCHEDULE` with an old marker cannot be re-gated (reconcile says nothing to reconcile) | OPEN (P3, fail-closed; cancel works; new slot) |

## Also found while re-running (author)
- **A1-FLAKE-01 root cause captured**: `EPERM` on the import staging `rename` (Windows: a fresh directory briefly held by an indexer/anti-virus). Fixed with `renameWithRetry` (bounded retry on EPERM/EACCES/EBUSY, ~1 s total) for export/import and atomic file writes.
- The first final E2E attempt hung on its last test for the 20-min global timeout while another agent stream stalled at the same time (host stall); the rerun passed 18/18 in 2.1 min. Recorded in `QA_REPORT.md`.

## Final position
No open P1 or P2 from any review round. Open P3: D-2, R-10 leftover, N-2 usability (all fail-closed, documented). Together with the standing limitations (same-OS-user owner authority, no live providers/platforms, macOS NOT_RUN) the author's verdict is **CORE_READY_WITH_LIMITATIONS**; no further cross-provider review was run (not authorized).
