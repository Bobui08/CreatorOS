# WR-01.A4.R1: token cost and capacity

**Incremental spend in R1: $0.** No API key, no credits, no paid API. The account's extra usage was **disabled** when checked on 2026-12-04 ("Usage credits" is off), so subscription quota cannot spill into paid usage.

## Model calls
| Kind | Calls | Usage | Billing |
|---|---|---|---|
| Runtime creative agent inside the WR workflow (R1) | **0 LIVE** (the canary is waiting for owner approval) | none | n/a |
| FIXTURE / fake-CLI agent calls in tests | many, all local | 0 tokens | none |
| Owner's manual A4 canary (before R1) | 1 | 1,202 input + 38 output + 213,291 cache-creation tokens. The list price of $0.213 is the CLI's list-price estimate; the call ran on the subscription | Team subscription quota |
| Proposed R1 canary | 1 (after approval) | brief 2,349 chars, output ≤ 24,000 bytes, ≤ 2 turns. The token count is UNKNOWN until it runs; the receipt records it | Team subscription quota, no extra usage |

## Development (authoring) usage
Development is **not** a $0-token activity. It used the owner's Team subscription quota.
- This lead session plus 3 subagents: Track A, Track B and the independent reviewer (the reviewer used ~167k tokens).
- Plan usage when last checked: 5-hour window **80 %**, weekly (all models) **68 %**.
- The earlier R1 work on the harry account also used that account's quota. Its exact token counts are UNKNOWN; the app does not export per-task totals.

**Implication.** Running Pilot V2-quality creative work with a live agent consumes real subscription quota. The workflow, by contrast, stays at 0 model calls when the input is a structured `DEV_AGENT_AUTHORED` bundle.

## Render capacity (measured, same machine, Windows 11, local)
| Run | Wall | Notes |
|---|---|---|
| WR workflow v2b (final code) | 228.7 s total: render 200.1 s, PREPARE 21.7 s, VALIDATE 2.5 s, TECH_QA 4.1 s, other stages < 0.2 s | 1 job, `looks`, Kokoro voice cache warm |
| WR workflow v2 (pre-review) | 278.8 s total: render 198.1 s, PREPARE 64.9 s (cold lib copy) | 1 job |
| Track B serial benchmark | 155.7 s and 226.4 s for identical inputs (382.2 s for 2 jobs) | Track A tests were running at the same time; min free RAM 6.60 GB |
| Parallel 2 jobs | **NOT_RUN** | projected free RAM about 3 GB, below the 6 GB floor |

- One `looks` render needs about 3.3–3.9 GB of RAM. Concurrency stays at **1**.
- **No parallel speedup is claimed.** These 36 s results are not extrapolated to long-form video or to monthly capacity.
- Serial throughput on this machine is roughly 13–23 renders per hour of 36 s `looks` video, rendering only and in good conditions. That is not a production plan.
