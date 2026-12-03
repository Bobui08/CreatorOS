# WR-01.A1 — QA report

Host: Windows 11 10.0.26340 x64, 12 CPUs, Node v24.15.0, pnpm 10.17.1. All runs are SIMULATED / fixture-only; no live API, model or platform call was made.
Code verified: the final A1 code commit (see `A1_HANDOFF.md`), i.e. `95acd11` plus the independent-review fixes (R-01..R-12, N-1..N-6, D-1/D-3/D-4, A1-FLAKE-01). The evidence run was made on the working tree that was then committed unchanged (`evidence/s7/run_status.txt`).

## Summary (final evidence run, 2026-12-03)
| Suite | Command | Result | Evidence |
|---|---|---|---|
| Lint (10 safety rules) | `node scripts/lint.mjs` | OK, 63 files | `evidence/s7/verify_final.log` |
| Typecheck (backend + dashboard) | `tsc -p tsconfig.json && tsc -p apps/dashboard/tsconfig.json` | 0 errors | same |
| Unit + integration | `vitest run` (17 files) | **189 / 189 passed**, 0 skipped | `evidence/s7/vitest_final.json` |
| Dashboard build | `vite build apps/dashboard` | OK | `verify_final.log` |
| JSON Schema export | `export-schemas.ts --check` | 40 schemas, no drift | `evidence/s7/schemas_check.log` |
| A0 suite (preserved, separate) | `pnpm test:a0` | **45 / 45**, exit 0 | `evidence/s7/a0_suite_final.log` |
| Browser E2E (A1-T17) | `pnpm test:e2e` (Playwright 1.65 + installed Edge) | **18 / 18** (desktop 9, mobile 9), 0 retries, 2.2 min | `evidence/s7/e2e_final.log`, `evidence/s5/e2e/results.json`, 36 screenshots |
| Stress (A1-T21) | `pnpm test:stress` (seeds 11, 23, 37) | **3 / 3 PASS**, 0 violations | `evidence/s7/stress_final.log`, `evidence/s5/stress_*.json` |
| Mutation (A1-T22) | `pnpm test:mutation` (run alone) | A1 **53 / 53 killed**, A0 **21 / 21 killed**, 0 survived / invalid / timeout, integrity OK | `evidence/s5/mutation_report.{json,md}`, `evidence/s7/mutation_final.log` |
| Provider smoke (A1-T24) | — | NOT_RUN (no consent); Codex NOT_INSTALLED | `PREFLIGHT.md` |
| macOS | — | NOT_RUN | `CROSS_PLATFORM_CHECKPOINT.md` |

Test counts per acceptance ID: `TRACEABILITY.md`. No skip masking: 0 skipped tests; platform-gated link tests probe support first and would report NOT_RUN instead of passing vacuously.

## Stress (A1-T21) — final run
6 OS worker processes per seed: a burst phase (6 processes released by a file barrier contending for 40 claimable jobs) and a workflow phase (145 jobs across 2 channels and 17 runs, fixture faults: Claude quota fallback ~30 %, FB transient ~40 %, YT ambiguous/transient ⅓ each; 2 workers SIGKILLed mid-run, 2 replacements, then restart passes).

| Seed | Burst claims / processes that won / dup | Jobs | Final states | Attempts | Lease-expired recovered | Dup local receipts | Stale commits | Max remote objects per marker | Verified intents (exactly 1 object) | p50 / p95 / max job latency (ms) | Wall (ms) | Disk (bytes) | Harness RSS (MB) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 11 | 40 / 6 / 0 | 145 | 145 SUCCEEDED | 156 | 2 | 0 | 0 | 1 | 32 (32) | 5686 / 10887 / 11011 | 17035 | 768084 | 83 |
| 23 | 40 / 6 / 0 | 145 | 145 SUCCEEDED | 152 | 0 | 0 | 0 | 1 | 32 (32) | 3217 / 4867 / 4958 | 10964 | 768818 | 84 |
| 37 | 40 / 6 / 0 | 145 | 145 SUCCEEDED | 162 | 2 | 0 | 0 | 1 | 32 (32) | 5658 / 10527 / 18067 | 26208 | 768818 | 87 |

Cross-channel agent attempts and artifacts outside their channel: 0 in every seed. The shared logical slot produced exactly 3 intents (one per platform); the second run never replayed a destination. Lease-expired recovery depends on where the SIGKILL lands (seed 23: both kills landed between jobs). Note: this stress run overlapped with a leftover mutation process from an aborted earlier run (see "Run history"); it passed under that extra CPU load.

**History (not hidden):** the first stress runs of this session failed. Seed 11 first showed 7 stranded jobs behind a FAILED_FINAL script job (A1-BUG-03) and the burst phase had only 1 winning process (claims back-to-back; harness now pauses 2 ms between claims, as a real worker does). After that, every seed had 1 FAILED_FINAL analytics job (A1-BUG-05). Both were product bugs, fixed with discriminating regression tests.

## Mutation (A1-T22)
- A1: 53 single-change mutants over the production guards (scope/FK, owner auth, CSRF/Origin/Host/session, approval version/digest, budget/halt, sticky refusal, retry bound/poison, stale fence, path containment, pre-call intent gate, reconcile hold, emergency stop, host transfer) plus **M44–M53 for the independent-review fixes** (each restores the reviewed defective behaviour). Each runs in an isolated copy, passes a typecheck gate, and is KILLED only on an attributable assertion failure.
- History: first A1 run 11 survived / 6 invalid → 9 real test gaps closed, harness fixes → 43/43 killed at `95acd11` (`mutation_report_initial.*`, `mutation_report_95acd11.*`). After the review fixes: M23 retargeted (code changed), M44–M53 added; one interim run had M51 INVALID (mutant did not typecheck) and was rewritten.
- A0: unmodified A0 runner, 21/21 killed.
- Integrity: SHA-256 of every targeted file identical before/after; the report's `gitHeadNote` is computed from `git status`.

## E2E (A1-T17)
Real server child process (`wr start` on a free loopback port, fresh temp data dir), Edge desktop 1280×800 and mobile 390×844. Covers header honesty (workspace, SIMULATION MODE, LIVE PUBLISHING: DISABLED), second channel via UI, fixture plan → review (digest/version/scope) → approve, run, job filter/detail/pause/resume/cancel, **server stop + restart** with persisted state and resumed run, retry/reconcile reasons, gate reasons after revoke, agent health, kill switch on/off, five disabled future actions with reasons, no console errors, no horizontal scroll.
Not covered: "Discover CLIs" button, system-wide pause via UI, logout, TikTok manual-done flow, calendar REAPPROVAL_REQUIRED display (covered at service/CLI level only); Chromium (Edge) engine only.

## Run history of the final evidence (not hidden)
1. First final run after the R fixes: verify/schemas/A0 passed; E2E passed 17 tests, then the last test hung until the 20-min global timeout while an unrelated agent stream stalled at the same moment (host stall). Stress passed. The run was stopped to apply the N fixes.
2. Second run (after N fixes): verify/A0/E2E (18/18 in 2.1 min) passed; stopped during stress to apply D fixes. Its shell was not fully terminated by the stop and later ran a mutation pass concurrently with run 3 (its lines are visible in `run_status.txt`).
3. Third run (final code): verify 189/189, schemas, A0 45/45, E2E 18/18, stress 3/3. Its mutation pass overlapped run 2's and reported M51 INVALID; the mutant was fixed and **mutation was rerun alone** — that solo run is the reported result.

## Defects found in A1 and their status
`REVIEW_DISPOSITION.md` (A1-BUG-01..06, A1-GAP-01, A1-FLAKE-01) and `FINAL_RE_REVIEW.md` (R-01..R-12, N-1..N-6, D-1..D-4).

## Known flakiness
| ID | Test | Observation | Status |
|---|---|---|---|
| A1-FLAKE-01 | A1-T15-0x (transfer) | intermittent; root cause captured during the review rerun: `EPERM` on the import staging `rename` (Windows transient sharing violation) | FIXED with a bounded rename retry; 3 consecutive clean targeted runs and clean final runs |
| A1-FLAKE-02 | A1-T10 "timeout kills the agent AND its grandchild" | once `expected 3441 to be less than 3300` while the mutation harness was also running: a wall-clock bound under CPU contention | OPEN (P3). Behaviour (tree kill) was correct; not seen in the final runs |

## Not run / limitations
macOS (all), POSIX symlink and process-group branches, live provider canaries, real platform APIs, real render/QA, OS-level owner isolation (ADR-A1-02), cross-provider review. Listed in `A1_HANDOFF.md`.
