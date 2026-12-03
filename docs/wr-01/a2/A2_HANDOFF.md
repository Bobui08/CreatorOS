# WR-01.A2 — Handoff for independent review

## Verdict
**A2_READY_WITH_LIMITATIONS** (core only, not production readiness). Recommendation: **GO_A3 is possible but not started**. A meaningful A3 needs the owner inputs in "Next action". A3 needs explicit owner authorization.

| Flag | Value |
|---|---|
| RESEARCH_CORE_VERIFIED | **YES (fixture + Windows)**: source matrix, imports, evidence/freshness/conflicts, outliers, scoring, queue, A3 export, interfaces. 219/219 tests, E2E 28/28, research stress 3/3, mutation 81/81 + A0 21/21 |
| REAL_DOSSIER_STATUS | **PARTIAL**: 139 real evidence rows, 20 competitor channels, 27 candidates imported through the owner workflow. 0 competitor video metrics (YouTube read is policy-blocked, so owner capture is needed). 0 Google Trends imports (owner CSV export pending). Every candidate is HOLD or LOW_PRIORITY (see `dossier/US_MARKET_DOSSIER.md`) |
| REAL_BACKTEST | **NOT_RUN** (no historical dataset). Synthetic replay only, with no look-ahead; there the outlier rule is not better than a naive baseline (`BACKTEST_REPORT.md`) |
| A1_T27 | PASS_WITH_LIMITATIONS (unchanged, owner decision 3) |
| CROSS_PROVIDER_DOCUMENT_REVIEW | COMPLETED for A1 (ChatGPT). For A2: NOT_RUN (this handoff is its input) |
| CROSS_PROVIDER_SOURCE_REVIEW | NOT_RUN |
| WINDOWS_VERIFIED | **YES**: Windows 11 10.0.26340, Node 24.15.0 |
| MACOS_VERIFIED | NOT_RUN |
| LIVE_PROVIDER_VERIFIED | Claude S1: NOT_RUN (exact command prepared, no per-command owner approval). agy S2: BLOCKED (no headless CLI). Codex: NOT_INSTALLED (discovery only) |
| LIVE_PUBLISHING_READY | **NO** |
| A5_SECURITY_GATE | **HOLD** |
| EXTRA_COST | **$0**: no paid API, source, trial or credit |
| Independent review | Review 1 **GO_WITH_FIXES** (0 P0/P1, 7 P2, 12 P3), all P2 fixed. Final re-review **GO_WITH_LIMITATIONS**: 1 new P2 (stale schemas), fixed; the R2-04 bypass and the vacuous G-07 test were fixed; the remaining items are P3 BACKLOG. Both reviewers were same-vendor (Claude, fresh context) |

## Repository and commits
| | |
|---|---|
| Location | `E:\Downloads\wr-studio`, branch `main`, **local commits only, not pushed** (`origin/main` is still `6731867`) |
| Source baseline (A2 start) | `d5224716d2c072cece98f3ab080652a97c82f68c` (A1 docs handoff on top of A1 final code `32afffe`), tree `533fb4a5…` |
| **A2 final code commit** | `c8b31d12230c3952d8eaa70c7322b207eb74144d`, tree `76ae14ee32b0095be18d44cd645746243c59456b`. Contains code, docs and evidence. Its `packages/`, `apps/`, `tests/` and `scripts/` trees equal the trees hashed at the start and end of the final evidence run (`evidence/s9/run_status.txt`): packages `6157b5e3…`, apps `9fc3f27f…`, tests `92b1cd67…`, scripts `aefa63bc…` |
| Docs-only commit | the commit adding this file and `SHA256SUMS` (separate, to avoid a self-referential SHA) |
| LumReels | untouched: HEAD `355da733…`, only the owner's existing ` M package-lock.json` (`evidence/s0/lumreels_before.txt`, `evidence/s9/lumreels_after.txt`) |

## Results (final evidence run on the final code, `QA_REPORT.md`)
| Suite | Result |
|---|---|
| `pnpm verify` (lint, typecheck ×2, vitest, dashboard build) | 219/219, 0 skipped |
| JSON Schema export `--check` | 57 schemas, no drift |
| A0 regression | 45/45 |
| E2E Edge desktop + mobile (A1 dashboard + A2 research R1–R5) | 28/28 |
| A1 stress (3 seeds) / A2 research stress (3 seeds × 122 jobs) | 3/3 / 3/3 PASS, 0 violations |
| Mutation | 81/81 production-guard mutants (A1 M01–M53, A2 M54–M81) + A0 21/21 killed, integrity OK |
| A3 export validation | schema VALID, digest recomputed = stored |
| A1 evidence `SHA256SUMS` | 82/82 OK |
| Secret / private-path scan | 0 hits in committed files (after redacting OS temp paths in the mutation report) |

Failed first attempts are reported, not hidden (`QA_REPORT.md`, "Run history"): a mobile E2E failure (A2-F05, fixed), and a stale schema check (FRR N-1, fixed) that stopped the first final run.

## Evidence classes
`FIXTURE` (all automated tests, clearly badged in the UI); `REAL` dossier with `PUBLIC_READ_VERIFIED` (page or API actually read, 124 rows) and `SEARCH_ONLY` (snippet only, 15 rows); `OWNER_IMPORT` for future owner exports. Derived scores rank *research priority*. They are not view or viral probabilities. The A3 export is **not a calendar and not an approval**.

## How to run
```powershell
cd E:\Downloads\wr-studio; pnpm install --frozen-lockfile; pnpm build:dashboard; pnpm wr start
```
Open **http://127.0.0.1:4410**, paste the token from `.wr-data\run\login.token`, then open **Market Research**. CLI: `pnpm wr research …` (profile, sources, import preview/commit, run, candidates, review, export; exit codes in `RUNBOOK.md`). Stop with `pnpm wr stop`. Loopback only, manual start, no scheduler. Reproduce the evidence: `pnpm verify`, `pnpm test:a0`, `pnpm test:e2e`, `pnpm test:stress`, `node tests/stress/research-stress.ts`, `pnpm test:mutation` (one at a time; see `RUNBOOK.md`).

## Documents
`OWNER_DECISIONS.md`, `PREFLIGHT.md`, `ADR_ADDENDUM.md`, `REVIEW_DISPOSITION.md` (CR-A1-01..04, owner decisions, carried R/N/D, A2-F01..F05, R2-01..R2-19, FRR N-1..N-7), `SOURCE_CAPABILITY_MATRIX.{md,json}`, `RESEARCH_METHODOLOGY.md`, `DATA_AND_STATE_CONTRACTS.md`, `IMPORT_FORMATS.md`, `COST_AND_LICENSE_REGISTER.md`, `dossier/` (US_MARKET_DOSSIER, COMPETITOR_OUTLIER_REPORT, TOPIC_CANDIDATES.json/.csv/.md, A3_RESEARCH_EXPORT.json + validation receipt), `QA_REPORT.md`, `TRACEABILITY.md`, `BACKTEST_REPORT.md`, `INDEPENDENT_REVIEW.md`, `FINAL_RE_REVIEW.md`, `RUNBOOK.md`, `CROSS_PLATFORM_CHECKPOINT.md`, `A3_IMPLEMENTATION_PLAN.md` (plan only), `evidence/INDEX.md`, `SHA256SUMS` (`sha256sum -c docs/wr-01/a2/SHA256SUMS` from the repo root).

## Limitations and open items
1. Same-OS-user owner authority (ADR-A1-02), accepted for A2–A3 (owner decision 2).
2. No live verification: public read is OFF in the app, the provider canaries were not run, and no real platform API was called. The "auth refusal ⇒ nothing created" behaviour and real API behaviour remain A5 hypotheses.
3. The real dossier is PARTIAL: no competitor video metrics and no Trends data, so demand is a derived global proxy (HN/GitHub, capped at ≤45, R2-17 BACKLOG). No US-targeting claim has been verified.
4. Open P3 items, all fail-closed or display-only: R2-03/FRR N-4 (channel snapshot corrections dropped silently), FRR N-5 (DNS-hook wiring untested), FRR N-6 (unknown geo label not cross-checked), FRR N-7 (stale COMMIT_QUEUED display), R2-08, R2-11, R2-12 (re-export at the same cutoff can differ), R2-13, R2-15, R2-16, R2-18, plus the A1 carry-overs D-2, R-10 and A1-FLAKE-02.
5. The N-2/N-3 fixes made after the final re-review were not re-reviewed by a separate reviewer. They are covered by targeted tests and by the killed mutants M76 and M81.
6. A1's committed mutation report contains OS temp paths with the Windows user name. It was left unchanged because A1 evidence is immutable.
7. Not run: macOS, real backtest, cross-provider source review, non-Chromium E2E.

## Next action (owner)
1. Independent cross-provider review of this handoff (e.g. ChatGPT, as for A1).
2. Owner inputs that unblock a meaningful A3 (`A3_IMPLEMENTATION_PLAN.md` §7):
   - demo availability for each top candidate;
   - competitor video capture (≥10 per format for 5+ channels);
   - Google Trends CSV exports;
   - production capacity and cadence.
3. Optional: approve or refuse the exact S1 canary command (`evidence/s0/canary/CANARY_PLAN.md`).
4. Explicit authorization before any WR-01.A3 work. **A2 stops here.**
