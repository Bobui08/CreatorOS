# A4 token and cost report

**EXTRA_COST = $0.** No paid API call, no credit purchase, no usage-credit ("extra usage") consumption; extra usage is
**disabled** on the account. All development ran on the owner's existing Claude Code Team subscription. Runtime production
used **0 model calls**: `budget.maxModelCalls` is the literal 0, creative input was DEV_AGENT_AUTHORED, and voice, music
and SFX were local synthesis.

## Development usage (this A4 session, Claude Code app)
Rule: never sum cumulative counters across resumed or compacted contexts. Only point readings are reported.

| Reading (2026-12-04, before the final matrix) | Value |
|---|---|
| Plan 5-hour window used | 74 % |
| Plan weekly (all models) used | 88 % (the weekly window also covers the A2.R1/A3 work done earlier this week) |
| Lead context at reading | 328k / 400k tokens (one compaction occurred earlier in A4) |
| Track B subagent (production core), single run | 278k tokens, 197 tool uses, 51 min |
| Read-only discovery subagent (S1) | small; not separately metered |
| Independent reviewer, pass 1 (fresh context, read-only) | 221k tokens |
| Independent reviewer, pass 2 recheck (fresh context, read-only) | 171k tokens, 34 tool uses, 4.3 min |
| Reading at handoff (2026-12-04 ~05:25 local) | 5-hour window 97 %, weekly 92 %, lead context 220k / 400k after a second compaction; extra usage disabled |

Token-saving measures used (ULTRA-LEAN): one lead and one implementation track, plus one reviewer at a time; LumReels
reused, with no renderer built; targeted test files and targeted mutants during development; heavy suites run once, serially,
under the heavy-suite lease; render attempts in the background with ETAs; persistent checkpoint `NEXT_TASK.md`.

## Runtime production cost per Short (measured)
| Item | Model tokens | $ | Local resources |
|---|---|---|---|
| Script/storyboard/scene (A4: DEV_AGENT_AUTHORED) | 0 at runtime | 0 | — |
| Voice (Kokoro-82M local) | 0 | 0 | part of the render wall time |
| Music + SFX (procedural) | 0 | 0 | — |
| Render + QA | 0 | 0 | ≈3 min wall, ≈75–82 % of 12 CPUs, ≈53 MB disk per attempt |
| A future LIVE creative agent | not measured (LIVE disabled; canary awaiting owner approval) | unknown | — |

## Correction carried from A3 (CR-A3-02)
`docs/wr-01/a3/TOKEN_AND_COST_REPORT.md` line 40 says "1 call + 1 repair per digest **per provider**". That is wrong. The
budget is **1 call + 1 repair per input digest across all providers**: invalid output never fails over, a refusal is sticky,
and QUOTA/TRANSIENT fail over without a fresh budget. The A3 file is hash-pinned and is not edited. The code was already
correct and is proven by A3-T20 and the killed mutant M112. A4 reuses the same ledger semantics (A4-P13).
