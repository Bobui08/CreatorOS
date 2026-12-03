# WR-01.A2.R1 + A3 QA report

The final acceptance run used the final source on a quiet tree. It ran on 2026-12-03 (UTC) on Windows 11 10.0.26340 with
Node v24.15.0. Each heavy suite ran one at a time, in sequence.

- **Tree check:** `git status --porcelain` hashed `6a2d5999cb680a08` both before and after the run, so no file changed
  during it.
- **Mutation integrity check:** OK. Packages and apps were unchanged while the mutation suite ran.
- **Raw logs:** `evidence/final-run/*.log`, with local user paths redacted as `<HOME>`.

| Suite | Command | Result | Evidence |
|---|---|---|---|
| Lint, typecheck, schema check, unit/integration, dashboard build | `pnpm verify` | **PASS**: 25 files, **242/242** tests | `evidence/final-run/verify_final.log` |
| Browser E2E (desktop + mobile, real backend, FIXTURE, no network) | `WR_E2E_EVIDENCE_DIR=docs/wr-01/a3/evidence/e2e pnpm test:e2e` | **PASS: 34/34**, of which planner P1-P3 are 6/6 | `evidence/e2e/results.json`, `evidence/e2e/screenshots/*planner*` (the other screenshots belong to A1/A2 flows and stay in `.tmp`) |
| A1 stress | `node tests/stress/run-stress.ts --out docs/wr-01/a3/evidence/stress-a1` | **PASS 3/3 seeds**: burst 40/40, 145 jobs SUCCEEDED each | `evidence/stress-a1/` |
| Research stress | `node tests/stress/research-stress.ts --out docs/wr-01/a3/evidence/stress-research` | **PASS 3/3 seeds**: 122 jobs each, invariants held | `evidence/stress-research/` |
| Synthetic backtest (R1, no look-ahead) | `node tests/backtest/synthetic-replay.ts --r1 --out docs/wr-01/a3/evidence/backtest` | **RAN**: lookAhead=0. The outlier rule does not beat the naive or views/day baselines. This is reported, not hidden. | `evidence/backtest/` |
| Mutation (A1 + A2 + A2.R1 + A3 guards) | `node tests/mutation/run-mutations.ts --out docs/wr-01/a3/evidence/mutation --report mutation_final` | **116/116 killed**: 0 survived, 0 invalid, 0 timeout, 0 infra. Integrity OK. | `evidence/mutation/mutation_final.{json,md}` |
| A0 spike mutation (run inside the mutation suite) | same | **21/21 killed** | same |
| A0 spike tests | `pnpm test:a0` | **PASS: 45/45** | `evidence/final-run/a0_final.log` |

## Integrity of earlier evidence

Each manifest was checked from the repo root with `sha256sum -c`:

- **A0:** 55/56. The one mismatch is `.gitignore`, which A1 deliberately extended and documented in A1 `PREFLIGHT.md`.
- **A1:** 82/82 OK.
- **A2:** 121/121 OK.

No earlier evidence file was modified.

## No side effects

- **LumReels:** HEAD `355da7331bab…`, still with only the owner's ` M package-lock.json`
  (`evidence/final-run/lumreels_after.txt`).
- **Owner data dir `.wr-data`:**
  - `wr.db` was last modified on 2026-12-03 at 20:13 (before A3 started), the WAL file is 0 bytes, and the schema is
    still v3. The A3 migration (v4) was never applied to it.
  - The real pilot ran on a temp copy (`evidence/final-run/owner_data_untouched.txt`).
- **Network and services:**
  - No network call to any research or model source. YouTube is BLOCKED by default, and Trends goes through the CSV
    importer only.
  - No paid call, no publish, no scheduler, no OAuth, no push.
  - The strategy ledger shows only FIXTURE calls in tests. LIVE providers are recorded BLOCKED, with 0 invocations.

## Pilot outputs (regenerated on the final code)

- **Fixture:** `fixture/PLAN_30D_FIXTURE.json` and `CALENDAR_30D_FIXTURE.md`.
  - The plan is READY (FIXTURE, simulation only).
  - It has 5 master renders going to 15 destination posts.
  - Capacity is ESTIMATED at 3 posts/week, and zero-post days are included.
- **Real pilot:** `real-pilot/REAL_PILOT_PLAN.json` and `REAL_PILOT_CALENDAR.md`.
  - The status is an **EXPLORATORY DRAFT** with 0 content slots: all 30 days are RESEARCH.
  - All 27 real candidates are HOLD or LOW priority. The reasons are a missing demo, unverified essential claims and
    missing demand evidence.
  - Nothing was invented. REAL_PLAN_READY is **NO**.

## Known limitations of this QA

- Windows only. macOS: NOT_RUN.
- **Mutation coverage.** Every A3 guard that has a test has a mutant. These defence-in-depth layers have no separate
  mutant, because the primary check already kills the same fault:
  - the `startRun` pin re-check;
  - the service PAST_START pre-check, which shares `assertStartNotPast` with M100.
- During development, one run of a subprocess timing test failed once under concurrent load (4.7 s against a 3.3 s
  bound). It passed in the final quiet run, where nothing ran concurrently.
- The real pilot is honest but not useful for production until the owner supplies inputs. See the owner actions in
  `A2_R1_A3_HANDOFF.md`.
