# A2.R1 + A3 acceptance traceability (T01-T27)

Status is the result at the final acceptance run (`QA_REPORT.md`: verify 242/242, E2E 34/34, mutation 116/116 + A0 21/21). Mutant ids refer to `tests/mutation/run-mutations.ts`.
Test files: `planner` = `tests/integration/planner.test.ts`, `pif` = `tests/integration/planner-interfaces.test.ts`,
`r1` = `tests/integration/research-r1.test.ts`, `e2e` = `tests/e2e/planner.spec.ts`.

| # | Requirement | Evidence (tests) | Mutants | Status |
|---|---|---|---|---|
| T01 | Baseline manifests immutable, report paths isolated | A0/A1/A2 `SHA256SUMS` re-verified at the end; `tests/run-dir.ts` gives every runner (mutation, stress, backtest, vitest JSON) its own `.tmp/runs/<kind>-<ts>-<pid>` default, and `--out` is explicit | runner integrity check (packages/apps unchanged during a run) | PASS (A0 55/56 known `.gitignore`, A1 82/82, A2 121/121; tree hash equal before/after final run) |
| T02 | M76/M81 final re-review | `../a2-r1/S0_RE_REVIEW.md` (independent subagent) | M76, M81 KILLED | PASS |
| T03 | Immutable snapshot, tamper/missing refused, same-cutoff rebuild gives new digest | planner A3-T03 | M90, M91, M104 | PASS |
| T04 | Later review/config/outlier changes do not alter a pinned plan | planner A3-T04/T17/T18/T19 | M90 | PASS |
| T05 | Source quota/TTL/cache, no paid call, disabled by default | r1 "YouTube Data API v3 adapter" (BLOCKED by default, quota cap counts retries, cache/TTL, key only in header) | M84-M88 (Track A) | PASS (mock transport) |
| T06 | DNS guard wired into the real transport; empty/mixed IPs; redirects | r1 "CR-A2-03" | M82, M83, M89 | PASS (mock); live read NOT_RUN |
| T07 | Geo mismatch and correction conflict | r1 "FRR N-6", "FRR N-4" | Track A set | PASS |
| T08 | Missing/derived/fixture/real labels; no manufactured ranking | planner A3-T10/T15 + A3-T12/T16 (labels, `EXPLORATORY DRAFT`, `FIXTURE plan`), e2e P1; A2 dataClass tests | M92 | PASS |
| T09 | Synthetic no-look-ahead, honest real-backtest status | `tests/backtest/synthetic-replay.ts --r1` -> `../a2-r1/evidence/backtest_synthetic_r1.json` | - | synthetic PASS; REAL_BACKTEST NOT_RUN |
| T10 | 30-day plan: zero-post days, constraints, capacity arithmetic | planner A3-T10/T15; fixture `fixture/PLAN_30D_FIXTURE.json` | M99 | PASS |
| T11 | DST, timezone, month/year rollover, past slots | planner A3-T11 (DST gap, rollover, PAST_START, RECHECK_DUE) | M100, M106 | PASS |
| T12 | Capacity UNKNOWN prevents READY | planner A3-T12/T16 | M92, M94 | PASS |
| T13 | Same topic/slot not duplicated | planner A3-T13 (ALREADY_PLANNED, DUPLICATE_TOPIC); A3-T04/T17/T18/T19 (`SLOT_ALREADY_RUN` across revisions) | M101, M107, M114 | PASS |
| T14 | Two channels isolated (niche, profile, timezone) | planner A3-T14 | - | PASS |
| T15 | One master asset vs N destinations | planner A3-T10/T15 (`renders` vs `destinations`) | - | PASS |
| T16 | Version/digest/expiry, owner-only approve/reject/revoke | planner A3-T12/T16; pif A3-T23-HTTP; e2e P2/P3 | M93, M103, M108, M111 | PASS |
| T17 | Agent/MCP cannot approve or replace approved/owner-reviewed scope | planner A3-T04/T17/T18/T19; pif A3-T23-MCP; A2 R2-04 | M102, M103 | PASS |
| T18 | Material revision invalidates stale execution | planner A3-T04/T17/T18/T19 (`PLAN_SUPERSEDED_REAPPROVAL_REQUIRED`, `PROFILE_CHANGED`, `SLOT_ALREADY_RUN`) | M105, M107, M109, M110 | PASS |
| T19 | Changed trend only proposes a draft | planner A3-T04/T17/T18/T19 | - | PASS |
| T20 | Model off, deterministic plan, payload cap, cache, max calls, failover, refusal | planner A3-T20 (`liveCalls === 0`, usage rows keep `tokensBasis: UNKNOWN` as null) | M95-M98, M112, M113 | PASS |
| T21 | Crash/restore; cross-host reapproval | planner A3-T21 (restart re-verifies); `isolation-approval.test.ts` (another data dir's key cannot approve) | - | PASS |
| T22 | Browser E2E month/week/day, evidence, capacity, approve/revoke, no-live labels | e2e P1-P3, desktop + mobile, no horizontal scroll | - | PASS (6/6; 34/34 total) |
| T23 | CLI/MCP/service parity and access | pif A3-T23-CLI, -MCP, -HTTP | M100, M103 | PASS |
| T24 | No real publish/schedule/cost, no unauthorized model call | A3-T20 (LIVE never invoked), e2e P3 (zero intents), A1 kill-switch tests; `TOKEN_AND_COST_REPORT.md` | M95 | PASS |
| T25 | Real dossier and pilot truthfulness; export schema/digest | `real-pilot/` (strict schema, digest verified at pin); REAL dossier BLOCKED on owner data | M104 | PARTIAL (honest exploratory draft) |
| T26 | Independent source review; affected tests rerun | `REVIEW_DISPOSITION.md`, `FINAL_RE_REVIEW.md` | affected mutants rerun | see those files |
| T27 | Final Git/tree/evidence/no-side-effects receipt | `A2_R1_A3_HANDOFF.md` "Receipt" | - | see handoff |

Mutants M76/M81 are A2 S0 items; M82-M89 are Track A (`../a2-r1/evidence/mutation_r1.md`); M90-M114 are A3 (M108-M114 added for the independent review findings, see `REVIEW_DISPOSITION.md`).
