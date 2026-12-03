# A2.R1 + A3 evidence index

Every file comes from the final acceptance run on code commit `c0bd95c0…`, except where noted. Local user paths are
redacted to `<HOME>` (deterministic replacement; nothing else was edited). Checksums: `../SHA256SUMS`.

| Path | What | Produced by |
|---|---|---|
| `final-run/run_status.txt` | Exit code and seconds per suite, plus the `git status --porcelain` hash before and after (identical) | the final run script (sequential) |
| `final-run/verify_final.log` | lint, typecheck, schemas:check, 242/242 tests, dashboard build | `pnpm verify` |
| `final-run/e2e_final.log`, `e2e/results.json` | 34/34 desktop + mobile, of which planner P1-P3 are 6/6 | `WR_E2E_EVIDENCE_DIR=docs/wr-01/a3/evidence/e2e pnpm test:e2e` |
| `e2e/screenshots/*planner*` | Planner draft, READY, reviewed and rejected views, desktop and mobile. The A1/A2 screenshots and the HTML report were left in `.tmp` (not A3 evidence, 16 MB). | same |
| `stress-a1/`, `final-run/stress-a1_final.log` | A1 queue/worker stress, 3 seeds, PASS | `node tests/stress/run-stress.ts --out …` |
| `stress-research/`, `final-run/stress-research_final.log` | Research queue stress, 3 seeds, PASS | `node tests/stress/research-stress.ts --out …` |
| `backtest/`, `final-run/backtest_final.log` | Synthetic replay R1 (no look-ahead; naive and views/day baselines) | `node tests/backtest/synthetic-replay.ts --r1 --out …` |
| `mutation/mutation_final.{json,md}`, `final-run/mutation_final.log` | 116/116 killed (M01-M116), integrity OK | `node tests/mutation/run-mutations.ts --out … --report mutation_final` |
| `mutation/a0_mutation_rerun_final.*` | A0 spike mutation, 21/21 | same (A0 step) |
| `final-run/a0_final.log` | A0 spike tests, 45/45 | `pnpm test:a0` |
| `final-run/lumreels_after.txt` | LumReels HEAD and status, unchanged | `git rev-parse HEAD; git status --short` |
| `final-run/owner_data_untouched.txt` | `.wr-data/wr.db` mtime, WAL size and schema version | `stat` + read-only `node:sqlite` |
| `../fixture/*` | Snapshot receipt example, 30-day FIXTURE plan JSON, calendar, status | `node tests/planner/pilot.ts --fixture --out docs/wr-01/a3/fixture` |
| `../real-pilot/*` | Real pilot on a temp copy of the owner data (EXPLORATORY DRAFT) | `node tests/planner/pilot.ts --real --data .wr-data --out docs/wr-01/a3/real-pilot` |
| `../../a2-r1/evidence/mutation_r1.{json,md}` | Track A mutants M82-M89, earlier run during R1 development (all KILLED; also re-killed in the final run) | Track A |
| `../../a2-r1/evidence/backtest_synthetic_r1.json` | R1 backtest during development (identical method) | Track A |
| `../../a2-r1/evidence/SECRET_SCAN_TRACKED_HISTORY.md` | Redacted secret / private-path scan of all tracked history, taken after the code commit | `node scripts/secret-scan.mjs --out …` |
| `../../a2-r1/S0_RE_REVIEW.md` | M76/M81 final re-review (T02) | S0 reviewer subagent |

Development-only targeted mutation runs (precheck, review fixes) are under `.tmp/runs/mutation-*`. They are not
committed. Their outcomes are summarised in `../FINAL_RE_REVIEW.md`.
