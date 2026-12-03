# A0 post-fix re-review (S0, step 3)

- **Reviewer:** Claude subagent with a fresh context and read-only instructions. It is the **same vendor** as the author; no cross-provider review was done. It received no edit tasks and wrote nothing to the repo except the git-ignored `spikes/.tmp` test scratch.
- **Reviewed snapshot:** HEAD `6731867e90ab609e93f5d33898d8426fb7997941`, tree `31bc1543ee1fd376e54f11ae9a95cd9e66b1e4dc`. The working tree was equal to HEAD, apart from the untracked `docs/wr-01/a1/`.
- **Date:** 2026-12-03. The author transcribed the reviewer's returned report below without changing any verdict.

## Commands (reviewer)
| Command | Exit | Result |
|---|---|---|
| `git rev-parse HEAD; git status --short; git diff --stat HEAD` | 0 | no diff against HEAD |
| `cd spikes; node --test router/router.test.ts queue/queue.test.ts e2e/e2e.test.ts` (`WR_WRITE_EVIDENCE` unset) | 0 | 45/45 pass (router 30, queue 8, e2e 7) |
| `sha256sum -c docs/wr-01/a0/SHA256SUMS` (repo root) | 0 | 56/56 OK |
| `git check-ignore -v` for `.hyperframes`, `spikes/.tmp` | 0 | both ignored |
| `git grep` for user-profile paths | 0 | only the redacted `C:\Users\<user>` |
| read `evidence/logs/mutation_results.json` | n/a | 21/21 KILLED, exit 1, failingTests ≥ 1 |

## Per-finding verdicts (reviewer)
| ID | Verified | Remaining gap (summary) |
|---|---|---|
| F-01 | FIXED_VERIFIED (single process) | **Crash window:** the refusal is saved in `attempts[]` before TERMINAL is set. Stickiness must be derived from the attempt history. `clearByOwner` is unauthenticated. Keyed by taskId only. |
| F-02 | PARTIAL | Isolation is by convention only: dirs are predictable and `task.json` is shared and writable. C2-28 has no positive control and depends on timing. |
| F-03 | FIXED_VERIFIED (serialized callers) | Concurrent `route()` calls lose attempt updates (N-01). Budget exhaustion is reported as WAITING_AGENT. |
| F-04 | PARTIAL (docs and test fixed; mechanism unproven) | `readback()` adopts the first match, so duplicates are never detected (N-04). |
| F-05 | PARTIAL / DOC_ONLY | `A1_IMPLEMENTATION_PLAN.md:33` still says "0 duplicate effects". The Q-01 title says "exactly once" (DB-only meaning). |
| F-06 | FIXED_VERIFIED on this host, weak assertion | C2-30 asserts only `!= SUCCEEDED`, so it could pass vacuously if junction creation fails. It should assert `INVALID_OUTPUT`. |
| F-09 | NOT_FIXED (count) / DOC_ONLY (limit) | ADR-007 and TRACEABILITY say 13 negatives; D3-B actually has 12 negatives plus 1 positive. |
| F-11 | NOT_FIXED (deferred) | Q-05 asserts the defective behaviour; A1 must **invert** Q-05. |
| F-12 | PARTIAL | The circuit is in memory only. A reported cost > 0 is never acted on. |
| F-13 | NOT_FIXED (deferred) | The tool check is still a regex denylist. |
| F-14 | FIXED_VERIFIED | The mutation runner inherits env; it should clear `WR_WRITE_EVIDENCE`. |
| F-15 | FIXED_VERIFIED | none |
| F-16 | NOT_FIXED (deferred) | No hard deadline after the kill. |
| F-17 | NOT_FIXED (deferred) | Envelope fields are still missing. |
| F-18 | NOT_FIXED (deferred) | Scope is optional; the claimer is unscoped; receipts have no `(ws, ch)`. |
| F-19 | FIXED_VERIFIED | The runner counts any non-zero exit as KILLED (it should require an attributable assertion). There is no mutant for the crash window, the shared `task.json` or `upsertIntent`. |

## New findings (reviewer)
| ID | Sev | Issue |
|---|---|---|
| N-01 | **P1** (A1 acceptance) | The router has no per-task mutual exclusion, and its fence is not tied to the queue claim fence. Concurrent `route()` calls lose attempts. The adopted file is overwritten **before** the fence check. |
| N-02 | P2 | Agent subprocesses inherit the full `process.env`. Env allowlist needed. |
| N-03 | P2 | The shared, writable `task.json` is read by every attempt. Needs a per-attempt read-only copy plus a hash check. |
| N-04 | P2 (A5) | `verify`/`reconcile` adopt the first marker match, ignore duplicates, and a schedule mismatch ends as silent UPLOADED. |
| N-05 | P2 | C2-28 is timing-dependent with no positive control; C2-30 can pass vacuously. |
| N-06 | P2 | A0_HANDOFF claims "a test and a mutant" for every P1, but F-05 is doc-only and F-04 got no new mutant. |

## Doc discrepancies (reviewer)
1. `evidence/INDEX.md:16` says 40 tests; the final count is 45.
2. ADR-006 says "No status-readback tool visible"; the corrected matrix lists `YOUTUBE_GET_VIDEO_DETAILS_BATCH`.
3. "0 duplicate effects" appears in the A1 plan; Q-01 says "exactly once".
4. "13 negatives" should be 12 negatives plus 1 positive.

## Reviewer verdict
**GO_A1_CORE_ONLY, with conditions:** fix the doc discrepancies through errata; add N-01 and N-02 to A1 acceptance; make sticky refusal crash-safe; invert Q-05. No P0 found.

Disposition of every item: see `REVIEW_DISPOSITION.md`. The historical A0 files are **not edited**; corrections are made in `ADR_ADDENDUM.md` (errata).
