# WR-01.A1 — Evidence index

Every file under `docs/wr-01/a1/` (this index included) is hash-listed in `docs/wr-01/a1/SHA256SUMS` (paths relative to the repo root; `SHA256SUMS` excludes itself). Check from the repo root: `sha256sum -c docs/wr-01/a1/SHA256SUMS` (Git Bash). Mutation scratch copies live in OS temp and are deleted; nothing from them is official evidence.

## s0 — A0 baseline reproduced (A1-T01)
| File | What |
|---|---|
| `s0/a0_spike_tests_rerun.log` | A0 spike suite rerun at the A1 baseline (45/45) |
| `s0/a0_mutation_rerun.json`, `.meta.txt`, `.stderr.txt` | A0 mutation runner rerun at the baseline (21/21 killed) |

## s5 — verification artifacts
| File | What |
|---|---|
| `s5/stress_11.json`, `stress_23.json`, `stress_37.json`, `stress_summary.json` | A1-T21 stress, final run (3/3 PASS) |
| `s5/mutation_report.json`, `.md` | A1-T22 final mutation report (A1 53 mutants incl. M44–M53 for the review fixes; A0 21) |
| `s5/mutation_report_95acd11.json`, `.md` | Mutation report at the reviewed snapshot `95acd11` (43/43) |
| `s5/mutation_report_initial.json`, `.md` | First A1 mutation run (11 survived, 6 invalid) before test-gap fixes |
| `s5/mutation_rerun_gaps.json`, `.md` | Targeted rerun after closing the gaps |
| `s5/a0_mutation_rerun_final.json`, `.meta.txt` | A0 mutation runner rerun during A1 S5 |
| `s5/e2e/results.json`, `s5/e2e/html-report/`, `s5/e2e/screenshots/*.png` | A1-T17 Playwright + Edge, desktop and mobile (18/18, 36 screenshots) |

## s7 — final evidence run (final code)
| File | What |
|---|---|
| `s7/run_status.txt` | Exit code and duration per step of the final runs (includes the overlapping aborted run; see QA_REPORT "Run history") |
| `s7/verify_final.log` | `pnpm verify`: lint, both typechecks, vitest 189/189, dashboard build |
| `s7/vitest_final.json` | Vitest JSON report of that run (per-test results) |
| `s7/schemas_check.log` | JSON Schema export `--check` (40 schemas, no drift) |
| `s7/a0_suite_final.log` | A0 spike suite (45/45), run separately |
| `s7/e2e_final.log` | Playwright list output (18 passed) |
| `s7/stress_final.log` | Stress runner output (3 seeds PASS) |
| `s7/mutation_final.log` | Solo mutation rerun log |
| `s7/no_side_effects.txt` | A1-T26: LumReels HEAD/status before and after, no push, no live flags, no scheduled tasks |

## Documents (`docs/wr-01/a1/`)
`PREFLIGHT.md` (S0 baseline), `OWNER_DECISIONS.md`, `ADR_ADDENDUM.md`, `ARCHITECTURE_AND_SCHEMA.md`, `DATA_AND_STATE_CONTRACTS.md`, `RUNBOOK.md`, `CROSS_PLATFORM_CHECKPOINT.md`, `TRACEABILITY.md`, `QA_REPORT.md`, `REVIEW_DISPOSITION.md`, `INDEPENDENT_REVIEW.md` (review round 1), `FINAL_RE_REVIEW.md` (rounds 2–3), `A0_POSTFIX_REREVIEW.md`, `A2_IMPLEMENTATION_PLAN.md` (plan only; A2 not started), `_findings_log.md`, `A1_HANDOFF.md`.
