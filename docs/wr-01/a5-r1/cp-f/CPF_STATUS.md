# WR-01.A5 CP-F: native AI agent validation (status 2026-12-07)

The budget was $0 extra. This used no API key, made no paid fallback, and published nothing.

## Verdict

| Flag | Value | Basis |
|---|---|---|
| LIVE_PROVIDER_VERIFIED | **LIVE_VERIFIED** | Canary 2 made 1 real Claude Code CLI call on the claude.ai team subscription and finished OK (receipt below) |
| Agent output contract and provenance | **LIVE_VERIFIED** (the output) / FIXTURE_VERIFIED (the checks) | The bundle passes the schema. All 7 claims match the input facts word for word, with the same sourceIds. It cites only the 2 provided Microsoft Support sources and uses only allowed asset ids and receipts. `claimsDemonstration` is false and the hook runs 0 to 3 s |
| Runtime pipeline with the live bundle | **FIXTURE_VERIFIED** | The live bundle went through all 9 stages with FakeEngine (PREPARE through REVIEW_READY): FIXTURE master, release `HUMAN_PLAYBACK_PENDING`, no publish run |
| LIVE_CREATIVE_WORKFLOW_VERIFIED | **PARTIAL** | The live agent produced a valid bundle and the pipeline accepted it. A live render of this bundle was NOT_RUN, by design: no Win+V render and no publish |
| LIVE_FAILOVER_VERIFIED | **NOT_RUN** | No zero-cost fallback adapter exists (see Fallback). Failover is proven only with a fake CLI (A4-R1 R1-T10/T11) |

## Canary 2 receipt (evidence: `evidence/canary2_receipt.json`, `evidence/canary2_bundle.json`, `evidence/canary2_consumed_marker.json`)

| Item | Value |
|---|---|
| When | 2026-12-04 06:39:43Z (13:39 local); single-use marker written before the spawn |
| Command | `scripts/r1-claude-canary.ts --approve 1db28dce…c769c`. A dry run on 2026-12-07 recomputed the same digest and the argv preflight passed. The marker shows the approval is spent, so it cannot be dispatched again |
| CLI / model | Claude Code 2.1.333, `claude-sonnet-5-5` |
| Auth / billing | claude.ai, firstParty, team subscription; no API key. The adapter gate refuses `ANTHROPIC_*`, Bedrock, Vertex and Foundry variables. Run from an ordinary shell, since a Claude session sets `ANTHROPIC_BASE_URL` and is refused |
| Isolation | `--tools ""`, `--strict-mcp-config`, `--setting-sources project` with an empty temp cwd, `--settings {"disableAllHooks":true}`, `--disable-slash-commands`, `--no-session-persistence`, `--max-turns 2`, own `--system-prompt`, minimal env allowlist; the cwd is deleted afterwards |
| Limits | 1 call, 0 repairs, 180 s timeout, at most 24,000 output bytes, `--max-budget-usd 0.5` (checked post hoc) |
| Result | exit 0, `success`, outcome OK, 21.9 s, 7,552 output bytes (raw output sha256 `ac624ea7…`) |
| Usage (this task) | input 2, cache creation 4,422, cache read 0, output 3,454; list price $0.052 at list rates, charged to the existing subscription quota (no extra billing). Cumulative quota before and after was not captured: the owner's `/usage` was not recorded |
| Comparison | The A4 manual run had 213,291 cache-creation tokens, with the default preamble, the project's CLAUDE.md files, tools and MCP servers. Canary 2 had 4,422, about 2 % of that. Conditions differ (cwd, prompt, flags), so this shows the effect of isolation, not a like-for-like benchmark. Since 4,422 is small, the user-level `~/.claude/CLAUDE.md` was most likely not loaded, but that is not proven |
| Owner approval wording | **Not recorded.** The receipt has no `note` field and the approval was given outside the agent sessions. It is inferred only from the facts that the run needed the typed digest and an ordinary shell. The owner is asked to confirm in chat |

## Fallback discovery (no install, no model call)

| Agent | Status | Basis |
|---|---|---|
| OpenAI Codex CLI | NOT_INSTALLED | not on PATH; a `~/.codex` folder exists, but no executable |
| Antigravity | NOT_SUITABLE_HEADLESS | IDE only (`Antigravity.exe`); no documented headless or JSON mode |
| Gemini CLI | CANDIDATE, NOT_RUN | version 0.1.7 (old) is installed with `oauth-personal` login. There is no adapter in the repo. A fallback would need a new adapter with the same gates, then its own approved bounded call. Its free-tier terms, structured-output support and data use are not verified |

## Tests

`tests/integration/cpf-live-bundle.test.ts` has 3 tests. They check the receipt, then contract and provenance, then the runtime pipeline with FakeEngine. The FakeEngine master has the bundle's own length (50 s), because TECH_QA checks duration against the bundle.
