# WR-01.A6: tokens, cost and capacity (A6-34)

`EXTRA_COST = $0`. Nothing in A6 used a paid API, credits, billing, Extra Usage or a trial.

## Model calls in the product (runtime)

| Call | Provider / auth | Calls | Tokens | Billed |
|---|---|---|---|---|
| A6 pilot creative bundle (S6) | Claude Code CLI 2.1.333, `claude-sonnet-5-5`, claude.ai team subscription (no API key) | 1 (0 repairs) | input 2, cache creation 5,754, cache read 0, output 5,796 | $0 incremental. The list-price equivalent ($0.081) is shown only for comparison; the call used subscription quota. |
| Scene compile r2/r3, platform metadata, learning, plan | deterministic Node code | 0 | 0 | $0 |
| Fallback provider (S8) | not invoked (see LIVE_WORKFLOW_REPORT) | 0 | 0 | $0 |

The receipt is in `evidence/pilot/claude-call-1/pilot_receipt.json`. The owner approved the digest once, and the
consumed marker prevents reuse.

## Local compute (this PC)

| Step | Measured |
|---|---|
| Kokoro TTS + LumReels HyperFrames render, 48 to 54 s Short, `looks` quality | 243 to 302 s per attempt: 3 guard-blocked attempts (r2 a1, r2 a2, r3 probe), 1 render rejected by TECH_QA (r3, freeze), 1 accepted render (r3b, 261.8 s) |
| Contact-sheet preview (16 frames) | 18 to 38 s |
| Scene lint | under 1 s |
| Render concurrency | 1 (host render lock) |

Three attempts were blocked, all by the same cause: the offline guard denied a probe of `edge_tts` because the compiler
did not pin the Kokoro engine. The guard did its job: no blocked attempt produced an accepted master. The fix was
deterministic (the engine is now pinned). No model call was repeated.

## Development session (this agent)

- One lead, no agent swarm, and at most one background job at a time (renders and test runs were never concurrent).
- Reuse over build:
  - the A4 pipeline runner and the A5 dispatcher, harness and live executor were reused;
  - the S7 failure-matrix scenarios that A5 already tests are mapped, not rewritten (SECURITY_AND_QA §S7).

## Capacity estimate for one Short (for the 30-day plan)

| Resource | Per Short |
|---|---|
| Claude subscription quota | 1 call, about 6k output tokens |
| Render | about 5 min CPU (one at a time) |
| Automated QA | under 1 min |
| Owner | about 10 min (watch, approve, private-upload phrase) |
