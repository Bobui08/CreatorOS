# WR-01.A1 — Review disposition (CR-01..10, F-01..19, N-01..06, A1 findings)

Statuses: FIXED_VERIFIED (code + discriminating test passing), MITIGATED (limitation documented, unsafe path fail-closed), DEFERRED_BLOCKED (later phase, capability disabled), NOT_RUN, OPEN. Test IDs refer to `TRACEABILITY.md`. Mutation evidence: `evidence/s5/mutation_report.json`.

## Carry-over review findings
| ID | Sev | Implementation | Tests | Status |
|---|---|---|---|---|
| CR-01 / F-09 | P1 | `core/auth.ts` OwnerAuthority (WeakSet principals, HMAC seals), `plans.ts` publishGate re-verifies seals, `apps/server/src/http.ts` session + CSRF + Origin + Host, no CORS, MCP without owner authority, CLI has no `--by` | A1-T06-01..04, A1-T06-HTTP, A1-T16-01..05, A1-T20-02 | **MITIGATED** — API/transport boundary FIXED_VERIFIED; same-OS-user isolation NOT provided (ADR-A1-02). Live paths fail closed. Caps the verdict at CORE_READY_WITH_LIMITATIONS. |
| CR-02 | P1 | Capability registry; DisabledLiveAdapter | A1-T24 | NOT_RUN (no owner consent for S1/S2; Codex NOT_INSTALLED). Not a core blocker. |
| CR-03 | P1 | `core/transfer.ts` export (quiescence, online backup, manifest, optional source deactivation) / import (fresh dir, full validation, IMPORTED_PENDING_RECONCILE + paused) / activateHost (reconcile + evidence) | A1-T14-01..15, A1-T15-01..03, review-fixes R-01/R-02/R-11/N-1 (CLI export → import → activate → re-approve) | FIXED_VERIFIED (fixture). Was overstated at `95acd11` (review R-01 P1: CLI import always failed; R-02: imported approvals unusable without warning); fixed and re-reviewed (`FINAL_RE_REVIEW.md`). Approvals must be re-made on the new host (owner key is never exported). Global exclusivity across offline copies is not claimed. |
| CR-04 | P1 | A0 committed (`cf3ce1f`, `6731867`) before A1 work | A1-T01 (PREFLIGHT) | FIXED_VERIFIED |
| CR-05 | P1 | `core/budget.ts`, router pre-dispatch gate, `CHILD_ENV_ALLOWLIST` / `METERED_OR_SECRET_ENV` | A1-T09 C2-14, A1-T11-01..06, A1-T10 childEnv | FIXED_VERIFIED (fixture providers). At `95acd11` a charge reported to a worker that had lost its lease was rolled back (review R-06); now recorded unfenced. Real billing verification of live CLIs: NOT_RUN. |
| CR-06 | P2 | Fresh-context review (3 rounds, same vendor) | A1-T27 | Round 1 NO_GO_A1 → all P1/P2 fixed → rounds 2–3: no open P1/P2. `INDEPENDENT_REVIEW.md`, `FINAL_RE_REVIEW.md` |
| CR-07 / F-05 | P2 | Non-idempotent SimPlatform; intent persisted pre-call; remote id persisted immediately; ambiguous → RECONCILE_REQUIRED | A1-T12-05..16, A1-T08 crash points, A1-T21 object counts, review-fixes R-05/R-07/R-08 | FIXED_VERIFIED for the local protocol. At `95acd11` a publish job whose lease expired on its last attempt became FAILED_FINAL instead of RECONCILE_REQUIRED (review R-05); fixed. Real platforms = A5 hypothesis. Wording: "0 duplicate local receipts". |
| CR-08 | P2 | Evidence index, SHA256SUMS (self-excluded), mutation scratch isolated from official evidence | — | FIXED_VERIFIED: `evidence/INDEX.md`, `SHA256SUMS` (self-excluded) |
| CR-09 / F-10 | P2 | Erratum E-2 in `ADR_ADDENDUM.md` | — | FIXED_VERIFIED (doc) |
| CR-10 | P2 | `core/keychain.ts` FakeKeychain + OsKeychainNotEnabled; second channel via config; A0 45 cases ported | A1-T20-03, A1-T05-03, A1-T23 | FIXED_VERIFIED |
| F-01 | P1 | Sticky WAITING_HUMAN derived from durable attempt history (crash-safe); POLICY_REFUSAL never clearable; PERMISSION_DENIED owner-only | C2-10, C2-11, C2-27, C2-27b, "policy refusal sticky after reopen", "clearing a permission refusal…" | FIXED_VERIFIED |
| F-02 | P1 | Per-attempt dirs `a<seq>`, quarantine of superseded dirs, per-attempt input/task copies, planted output removed pre-dispatch | C2-19, C2-28, A1-T10 late writer / planted / stale dir / task tamper | FIXED_VERIFIED |
| F-03 | P1 | Durable `max_attempts` (queue) and router attempt budget; poison → FAILED_FINAL | C2-24, C2-29, A1-T08-poison | FIXED_VERIFIED |
| F-04 | P2 | Reconcile by marker: 1 → adopt, >1 → BLOCKED, 0 → held then safe retry | A1-T12-07..10 | FIXED_VERIFIED (SimPlatform) |
| F-06 | P1 | `storage/paths.ts` + real-path containment; bundle link rejection | A1-T05-04, A1-T10 junction, A1-T14-11..13, C2-26 | FIXED_VERIFIED on Windows; POSIX symlink branch NOT_RUN |
| F-07 | P1 | Real OS-process barrier claims | A1-T07-01, A1-T21 burst (6 processes) | FIXED_VERIFIED |
| F-08 | P2 | Fixture QA labelled FIXTURE; no production PASS; MockLumReels | A1-T18-01, C2-18 | MITIGATED (real render/QA = A4) |
| F-11 | P1 | VERSION_MISMATCH + owner re-gate + trigger (inverts A0 Q-05) | A1-T12-01..04 | FIXED_VERIFIED |
| F-12 | P2 | `provider_state` circuits persisted; owner-only reconnect; cost violation halts dispatch | A1-T09 AUTH/quota/rate circuits, A1-T11-02 | FIXED_VERIFIED |
| F-13 | P2 | Role tool allowlist (`ROLE_TOOL_ALLOWLIST`), not a denylist | A1-T20-05, C2-23 | FIXED_VERIFIED |
| F-14 | P2 | Tests use tmp dirs and reap their processes; evidence written only by explicit harnesses | all suites; stress/mutation write under `evidence/s5` | FIXED_VERIFIED |
| F-15 | P2 | `.gitignore` audit; `redact()` for user paths/tokens | A1-T20-04 | FIXED_VERIFIED |
| F-16 | P1 | Two-stage timeout: tree kill then hard deadline that destroys pipes; fenced late writes | A1-T10 timeout / escaped descendant (4 cases) | FIXED_VERIFIED on Windows; macOS process-group NOT_RUN |
| F-17 | P2 | Full TaskEnvelope / ResultEnvelope per §4 | A1-T03, C2-23 | FIXED_VERIFIED |
| F-18 | P1 | `(workspace_id, channel_id)` on every content table with composite FKs; branded Scope | A1-T05-01..02, A1-T21 cross-channel checks | FIXED_VERIFIED |
| F-19 | P2 | A1 mutation runner with A1 guard mutants, attributable-assertion rule | A1-T22 | see `QA_REPORT.md` |

## A0 post-fix re-review findings
| ID | Sev | Disposition | Tests | Status |
|---|---|---|---|---|
| N-01 | P1 | Router dispatch is fenced to the queue claim (assertOwnership in the adopt transaction); attempt-scoped artifact names | C2-19, A1-T10 late writer, A1-T21 staleCommits = 0 | FIXED_VERIFIED |
| N-02 | P2 | Child env allowlist | A1-T10 childEnv (2 cases) | FIXED_VERIFIED |
| N-03 | P2 | Per-attempt copies of task/inputs + hash check | A1-T10 task tamper | FIXED_VERIFIED |
| N-04 | P2 | Duplicate detection (>1 → BLOCKED); schedule mismatch held | A1-T12-08, A1-T12-11, A1-T13-10 | FIXED_VERIFIED |
| N-05 | P2 | C2-28 has positive control; junction tests assert INVALID_OUTPUT and probe link support | C2-28, C2-30 port, A1-T10 junction | FIXED_VERIFIED |
| N-06 | P2 | Erratum E-5; mutants for reconcile hold / pre-call gate in A1 suite | A1-T22 | FIXED_VERIFIED (doc) / see mutation report |

## New findings during A1 (author-found)
| ID | Sev | Finding | Fix | Regression test | Status |
|---|---|---|---|---|---|
| A1-BUG-01 | P2 | ZodError from domain layer surfaced as INTERNAL on CLI/MCP | `toApiError` maps ZodError → VALIDATION_FAILED | A1-T03-07 | FIXED_VERIFIED |
| A1-BUG-02 | P1 | `reconcilePending` used a stale job snapshot → ILLEGAL_TRANSITION aborted worker-startup reconcile | re-read state, skip unless still RECONCILE_REQUIRED | A1-T08 after-intent / after-call | FIXED_VERIFIED |
| A1-BUG-03 | P1 | Two runs of the same slot wrote the same agent artifact name → CONFLICT on every retry → FAILED_FINAL + stranded downstream jobs (found by stress) | run-scoped artifact names | A1-BUG-03 (regressions.test.ts) | FIXED_VERIFIED |
| A1-BUG-04 | P1 | File written before COMMIT; a crash in between left an orphan that blocked every retry | orphan (no DB row) → `_quarantine/_orphans`, never adopted | A1-BUG-04 | FIXED_VERIFIED |
| A1-BUG-05 | P2 | Mock analytics snapshot id ignored the period → raw PK error → INTERNAL ×3 → FAILED_FINAL (found by stress, all seeds) | id includes period; id reuse → CONFLICT | A1-BUG-05 (2 tests) | FIXED_VERIFIED |
| A1-BUG-06 | P3 | CLI boolean flags consumed the next positional | BOOLEAN_FLAGS | cli-parse.test.ts | FIXED_VERIFIED |
| A1-FLAKE-01 | P2 | A1-T15-0x (transfer) failed intermittently; cause captured later: `EPERM` on the import staging `rename` (Windows transient sharing violation) | `renameWithRetry` (bounded retry on EPERM/EACCES/EBUSY) for export/import and atomic writes | A1-T15-01..03 + review-fixes (3 consecutive clean runs, final runs) | FIXED (root cause; not reproducible on demand) |
| A1-GAP-01 | P2 | A1-T11 (billing) had no tests for post-call cost violation / UNKNOWN usage | tests added | A1-T11-01..04 | FIXED_VERIFIED |

## Independent-review findings
R-01..R-12 (`INDEPENDENT_REVIEW.md`), N-1..N-6 and D-1..D-4 (`FINAL_RE_REVIEW.md`): every P1/P2 FIXED_VERIFIED with a discriminating regression test and a mutant (M44–M53). Open P3 (fail-closed, documented): D-2, R-10 leftover (MISSED_SCHEDULE with a marker cannot be re-gated), N-2 re-gate not exposed in CLI/HTTP/UI.

Erratum: the A1 mutation report at `b8beb48`/`95acd11` said production packages were untracked; in fact only the dashboard was untracked at `b8beb48`. The runner now computes this note from `git status`.
