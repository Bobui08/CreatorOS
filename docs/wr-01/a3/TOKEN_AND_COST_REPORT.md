# WR-01.A2.R1 + A3 token and cost report

Every figure is labelled REPORTED (read from a tool), ESTIMATED or UNKNOWN. An UNKNOWN figure is never shown as $0.

## Extra cost: $0

| Item | Billing | Extra cost | Evidence |
|---|---|---|---|
| Claude Code development session (this build) | Existing Team subscription. Usage credits/extra usage are **disabled** on the account. | $0 | REPORTED via the app usage tool on 2026-12-03: plan "Team", `extraUsage.enabled = false` |
| YouTube Data API | Not called. No key or project was created. | $0 | `A2_R1_SOURCE_STATUS.md`; tests use mock transports only |
| Google Trends | Not called. The official API is alpha (BLOCKED). The CSV path needs no account. | $0 | same |
| Runtime strategy advice (A3) | AI OFF by default. Only FIXTURE providers ran. LIVE is recorded BLOCKED and never invoked. | $0 | test A3-T20 (`liveCalls === 0`), mutant M95 |
| External agents (agy, Codex, other providers) | Not installed or invoked | $0 | `../a2/evidence/s0/canary/CANARY_PLAN.md` |
| Packages | No new dependency. No global install. | $0 | `pnpm-lock.yaml` unchanged (`package.json` only gains a script) |

## Development tokens

| Agent | Tokens | Tool calls | Wall time | Label |
|---|---|---|---|---|
| Track A (A2.R1 source hardening, subagent) | 237,273 | 76 | 958 s | REPORTED by the agent tool |
| S0 re-reviewer (subagent) | 102,683 | 28 | 262 s | REPORTED |
| Independent A3 reviewer, pass 1 (subagent) | 186,791 | 29 | 319 s | REPORTED |
| Independent A3 reviewer, re-check 1 (same agent resumed) | 216,310 | 12 | 129 s | REPORTED (the agent tool's figure for that turn; it may include the carried-over context) |
| Independent A3 reviewer, re-check 2 (same agent resumed) | 219,143 | 2 | 25 s | REPORTED (same caveat) |
| Main session (orchestration, A3 build, tests, docs) | total not available | | | **UNKNOWN**. Only the live context window is readable (about 116k of 400k tokens after two compactions). Cumulative input/output tokens are not exposed. |

Plan-window usage at the time of writing: 5-hour window 75 %, weekly 72 % (REPORTED). This is a share of the subscription
quota, not money.

## How tokens were kept down

- **Reuse first.**
  - The A1 plan/approval/HMAC mechanism, the A2 export, the A1 mutation runner and the heavy-suite lock are reused.
  - No parallel approval system and no new agent router were built (see `PLANNER_POLICY.md`, "Reuse decision").
- **Node does the deterministic work.**
  - Eligibility, capacity, calendar, DST, dedup and diff are pure TypeScript.
  - AI is never needed to produce a plan.
- **Bounded runtime model calls (for a future approved LIVE provider):**
  - input at most 20 candidates and 24,000 characters; output at most 12,000 characters;
  - 1 call + 1 repair per digest per provider, persisted;
  - cache hit means 0 calls; a refusal is sticky.
- **Two tracks, no swarm.** Track A ran as one subagent, and A3 core was built in the main session. There were two review
  subagents.
- **Heavy suites at milestones only.**
  - The heavy suites ran under the lock.
  - Mutants were run in targeted batches (`--only`) during development. The full mutation run happens once, at the final
    acceptance.
- **Evidence over transcripts.**
  - Each report is a compact JSON/MD file under `evidence/`, not a pasted log.

## Runtime token accounting contract (A3)

`planner_strategy_calls` stores per call:

- provider, input digest, outcome;
- tokens in and out;
- `tokens_basis`: `REPORTED`, `ESTIMATED` or `UNKNOWN` (DB CHECK constraint, migration v4).

`wr planner strategy-usage` and `GET /api/channels/:ch/planner/strategy-usage` sum them by label. UNKNOWN tokens are
summed separately and never priced.
