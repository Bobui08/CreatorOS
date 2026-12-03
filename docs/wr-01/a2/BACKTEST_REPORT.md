# WR-01.A2 — Backtest report (synthetic vs actual)

| Flag | Value |
|---|---|
| **REAL_BACKTEST** | **NOT_RUN**. The real research has 0 competitor video observations (YouTube collection is POLICY_BLOCKED and the Data API is AUTH_REQUIRED) and no repeated snapshots, so no historical replay against later real outcomes is possible. Nothing is simulated in its place. |
| Synthetic replay | RUN: `node tests/backtest/synthetic-replay.ts` → `evidence/s8/backtest_synthetic.json` (deterministic: seeds 11/23/37, digest in file) |
| No-look-ahead unit replay | RUN: A2-T10 in `tests/integration/research.test.ts`. Later snapshots and corrections known after the cutoff are invisible at an earlier cutoff. |

## Synthetic world (what it is and is not)
- 3 competitors × 2 formats × 30 videos, published over 120 days before the cutoff (2026-11-01). Base velocities come from a seeded PRNG.
- About 10% are planted "true breakouts" that accelerate ×4–×8 after age 3 days.
- Snapshots at ages 2, 5, 9 and 30 days. The engine sees only observations with `observedAt ≤ cutoff`; `lookAheadObservations = 0` in every row.
- Out of sample: only videos whose age-30 outcome falls *after* the cutoff are evaluated.
- Comparison: `outlier/1` candidates (ratio ≥ X, n ≥ 5 same-format, same-age-band peers) versus a naive baseline ranking by raw views at the cutoff, using the same k.
- It says **nothing** about real YouTube performance, US demand or the Work Rewired niche.

## Results (verbatim from the run)
| Seed | Ratio ≥ | k | Precision outlier/1 | Precision naive raw views | Recall outlier/1 | Videos with a ratio / in window |
|---|---|---|---|---|---|---|
| 11 | 2 / 3 / 4 | 0 | n/a | n/a | 0 | 0 / 38 |
| 23 | 2 | 8 | 0.375 | 0.625 | 0.429 | 19 / 52 |
| 23 | 3 | 5 | 0.600 | 1.000 | 0.429 | 19 / 52 |
| 23 | 4 | 3 | 1.000 | 1.000 | 0.429 | 19 / 52 |
| 37 | 2 | 4 | 0.500 | 0.500 | 0.500 | 20 / 43 |
| 37 | 3 | 4 | 0.500 | 0.500 | 0.500 | 20 / 43 |
| 37 | 4 | 3 | 0.333 | 0.667 | 0.250 | 20 / 43 |

## Honest reading
- **The peer-relative ratio did not beat the naive raw-views ranking in this synthetic world.** It tied or lost at every threshold. That is reported as-is, with no retuning to make it look better.
  - Likely cause: base velocities vary about ×12 between videos, while the planted breakout multiplier is only ×4–×8. At the cutoff many breakouts are only a few days past age 3, so their lifetime-average velocity has barely risen.
  - Lifetime velocity (views/age) dilutes early acceleration. The spec defines velocity this way; a delta-velocity between repeated snapshots would react faster.
- **Sparse snapshots starve the baseline.** In seed 11 no young video had ≥ 5 same-format, same-band peers, so the engine correctly reported INSUFFICIENT rather than ranking anything.
  - For the real capture this means each channel needs ≥ 10 recent videos per format (owner capture instructions), or the engine will mostly answer "insufficient".
- **What the run does verify:**
  - no look-ahead;
  - deterministic outputs (input digests recorded);
  - minimum-n behaviour;
  - the threshold sensitivity is visible.
- **What is left for later (A3+ backlog, not A2 scope):**
  - Once two real snapshots per video exist, add the optional delta-views/elapsed-time signal (the spec allows it) and re-run this comparison on real data.
  - Until then, treat outlier ratios as exploratory pattern pointers only.
