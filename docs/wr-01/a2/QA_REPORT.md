# WR-01.A2 — QA report

Host: Windows 11 Home 10.0.26340 x64, Node v24.15.0, pnpm 10.17.1, Playwright 1.65 with the installed Edge. All suites are local, FIXTURE / simulation only: no live model, provider, platform or paid call; public read is OFF (the real dossier was built from public pages read by the author and imported through the normal owner import workflow, see `dossier/`).

## Which code was tested
The final evidence run (`evidence/s9/run_status.txt`) ran on HEAD `d522471` plus the uncommitted A2 working tree. It records a git tree hash of `packages/`, `apps/`, `tests/` and `scripts/` at the start and at the end of the run (identical: nothing changed during the run). The A2 code commit is verified to contain exactly these trees (`A2_HANDOFF.md`, "Repository and commits").

## Summary (final evidence run, 2026-12-03 14:18–14:52 UTC, one suite at a time under the heavy-suite lock)
| Suite | Command | Result | Duration | Evidence |
|---|---|---|---|---|
| Lint + typecheck (backend, dashboard) + unit/integration + dashboard build | `pnpm verify` | **219 / 219** tests in 22 files, 0 skipped, exit 0 | 87 s | `evidence/s9/verify_final.log`, `evidence/s9/vitest_final.json` |
| JSON Schema export drift | `export-schemas.ts --check` | 57 schemas, no drift, exit 0 | 1 s | `evidence/s9/schemas_check.log` |
| A0 regression (unchanged) | `pnpm test:a0` | 0 failed / 0 skipped, exit 0 | 23 s | `evidence/s9/a0_suite_final.log` |
| Browser E2E (A1 dashboard + A2 research) | `pnpm test:e2e` (`WR_E2E_EVIDENCE_DIR=docs/wr-01/a2/evidence/s8/e2e`) | **28 / 28** (desktop 14, mobile 14), 0 retries | 225 s | `evidence/s9/e2e_final.log`, `evidence/s8/e2e/` (results.json, HTML report, screenshots) |
| A1 stress (preserved) | `pnpm test:stress` (seeds 11, 23, 37) | 3 / 3 PASS, 0 violations | 81 s | `evidence/s9/a1_stress_final.log`, `evidence/s9/a1_stress/stress_*.json` |
| A2 research stress (A2-T21) | `node tests/stress/research-stress.ts` | 3 / 3 PASS, 0 violations | 57 s | `evidence/s9/research_stress_final.log`, `evidence/s8/research_stress_*.json` |
| Synthetic backtest (A2-T10) | `node tests/backtest/synthetic-replay.ts` | exit 0, lookAhead = 0 in every seed/ratio | 1 s | `evidence/s9/backtest_final.log`, `evidence/s8/backtest_synthetic.json`, `BACKTEST_REPORT.md` |
| A3 export validation | `node scripts/a2-validate-export.ts` | schema VALID, canonical digest recomputed = stored, PASS | <1 s | `evidence/s9/validate_export_final.log`, `dossier/A3_RESEARCH_EXPORT.validation.txt` |
| Mutation (A2-T22) | `node tests/mutation/run-mutations.ts --out docs/wr-01/a2/evidence/s8 --report mutation_report_a2` | production guards **81 / 81 killed** (A1 M01–M53 + A2 M54–M81), A0 **21 / 21 killed**; 0 survived / invalid / timeout / infra; integrity OK | 26 min | `evidence/s9/mutation_final.log`, `evidence/s8/mutation_report_a2.{json,md}` |
| A1 evidence integrity | `sha256sum -c docs/wr-01/a1/SHA256SUMS` | 82 / 82 OK, exit 0 (after the A1 stress step) | — | `evidence/s9/a1_sha256sums_check.txt` |
| Provider canaries S1/S2 (A2-T23) | — | NOT_RUN: S1 command prepared, not approved per command; S2 BLOCKED (no headless agy); Codex NOT_INSTALLED | — | `evidence/s0/canary/CANARY_PLAN.md` |
| macOS | — | NOT_RUN | — | `CROSS_PLATFORM_CHECKPOINT.md` |

## Stress details
**A2 research stress** (per seed: 6 OS worker processes, file-barrier burst, 2 channels, duplicate imports, injected quota/transient faults, 2 SIGKILLed workers replaced, restart pass):

| Seed | Jobs | Final states | Killed workers | Lease-expired recovered | Wall (ms) | Violations |
|---|---|---|---|---|---|---|
| 11 | 122 | 117 SUCCEEDED, 3 CANCELLED, 2 BLOCKED | 2 | 2 | 14604 | 0 |
| 23 | 122 | 117 SUCCEEDED, 3 CANCELLED, 2 BLOCKED | 2 | 2 | 14000 | 0 |
| 37 | 122 | 117 SUCCEEDED, 3 CANCELLED, 2 BLOCKED | 2 | 2 | 14965 | 0 |

CANCELLED and BLOCKED are scripted (owner cancels; imports refused by design). The checked invariants (no duplicate observation or adoption, no cross-channel write, no stale-fence commit, every job accounted for) hold in every seed.

**A1 stress** (unchanged harness): seed 11 — burst 40/40 claims by 6 processes; 143 SUCCEEDED, 1 `RECONCILE_REQUIRED`, 1 QUEUED. A SIGKILL landed while a Facebook publish job was in its side-effect step. As designed (R-05), the job is held `RECONCILE_REQUIRED` (reason `WORKER_LOST_DURING_POSSIBLE_SIDE_EFFECT`, 0 remote objects for that marker), and its downstream job waits QUEUED behind the held upstream. The harness counts this as accounted for, not lost. In A1's final run all 145 jobs of this seed succeeded because the kills landed elsewhere. Seeds 23 and 37: 145/145 SUCCEEDED, burst 40/40 (5 and 6 winning processes). Max remote objects per marker: 1 in every seed.

## Backtest
Synthetic only (REAL_BACKTEST = NOT_RUN: no historical dataset). Seed 11 produced no scorable candidates at the cutoff (0/38 scored), so its precision is null, not zero. Seeds 23 and 37 show the outlier rule is **not** better than a naive raw-views baseline on this synthetic world (e.g. seed 23 ratio ≥ 3: outlier 0.6 vs naive 1.0). This is reported as-is in `BACKTEST_REPORT.md`; it is not evidence of predictive value.

## Run history (not hidden)
1. **Pre-review runs** (earlier session): baseline at A2 start (`evidence/s0`: verify 189/189, A0, E2E 18/18), then an A2 run before the independent review (mutation, research stress, backtest in `evidence/s8`, regenerated by the final run).
2. **Post-review E2E, attempt 1:** 26 passed, **1 failed, 1 did not run**. `[mobile] R4` timed out waiting for the export list: a research job queued and settled between two 10 s job polls was never seen as active, so the view never refreshed (A2-F05). R5 mobile did not run (serial suite). Fixed in `views/Research.tsx`; attempt 2: 28/28.
3. **Final run, attempt 1:** verify, A0, A1 stress, research stress, backtest and export validation passed, but **`schemas --check` exited 1** (17 A2 schemas never exported; final re-review N-1, P2). The run was stopped during mutation (its mutation processes were killed, and the stale heavy lock was removed after confirming its holder PID no longer existed) to apply the re-review fixes (N-1, N-2, N-3).
4. **Final run, attempt 2 (reported above):** every suite green on the final code, E2E included.
5. Targeted checks between runs: the four research test files 29/29; new or retargeted mutants M76 and M81 KILLED (`.tmp`, not evidence).
6. The independent re-reviewer ran the four research test files concurrently with the first final run's background steps (light load only). Its run overwrote `.tmp/vitest-results.json`, so the final run copies its own report to `evidence/s9/vitest_final.json`.

## Known flakiness / limits
- A1-FLAKE-02 (wall-clock bound in A1-T10 under CPU load): not reproduced in A2; BACKLOG.
- E2E covers the Chromium engine (Edge) only.
- Mutation covers guards, not every branch; FRR N-5 (DNS-hook wiring in `httpsTransport`) has no killing test.
- A1 stress harness still writes into `docs/wr-01/a1/evidence/s5` by default; the final-run script copies and restores (A1 SHA256SUMS verified afterwards).

## Not run
macOS (all), live provider canaries, live public-read network branch (public read is off), real platform APIs, real backtest, cross-provider source review.
