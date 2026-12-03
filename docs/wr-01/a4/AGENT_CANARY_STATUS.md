# A4 agent canary status (read-only discovery; NO agent was invoked)

Discovery date 2026-12-04, Windows 11 host. Only `--version` / `--help` were run. No prompt was sent to any model, no
credential file was read (`~/.codex/auth.json` exists and was **not** opened), nothing was installed.
Rule (prompt + GO A4): every live invocation needs the owner's separate approval of the **exact command**; no browser-UI or
unofficial automation; agents never receive owner.key, the DB, publisher credentials or approve/publish tools.

| Agent | Official interface found | Version | Headless + machine-readable output | Status |
|---|---|---|---|---|
| Claude Code | `claude` CLI (`~/.local/bin/claude`) | 2.1.333 | yes: `-p`, `--output-format json/stream-json`, `--json-schema`, `--tools ""`, `--strict-mcp-config`, `--no-session-persistence`, `--max-budget-usd` | **AVAILABLE_NOT_INVOKED** (awaiting owner approval of the exact command below) |
| OpenAI Codex | CLI **not on PATH**; `~/.codex/` config dir exists (desktop/IDE use) | n/a | would need `npm i -g @openai/codex` = global installation (forbidden in A4) | **BLOCKED_NOT_INSTALLED** |
| Google Antigravity | `antigravity-ide` launcher (`%LOCALAPPDATA%\Programs\Antigravity IDE\bin`), subcommand `chat [-m ask/edit/agent] [prompt]` | 1.107.0 | **no**: `chat` opens a session in the IDE window; output only readable through the GUI | **NOT_SUITABLE_HEADLESS** (manual hand-off only; UI automation forbidden) |
| (Gemini CLI, not requested) | `gemini` (npm global, pre-existing) | 0.1.7 | not evaluated | out of scope |

## Proposed canary (NOT RUN) — Claude Code, zero tools, structured output
Purpose: prove the adapter's LIVE path end to end on a trivial, non-content prompt; measure latency/tokens; prove the
per-digest ledger records exactly one call. Uses the owner's existing Claude subscription login (no API key, no paid
credit purchase); `--max-budget-usd` is a hard stop if the login is API-billed.

```powershell
'Reply with exactly this JSON and nothing else: {"ok":true,"canary":"wr-a4"}' | claude -p --model claude-haiku-5-5 --output-format json --tools "" --strict-mcp-config --no-session-persistence --max-turns 1 --max-budget-usd 0.02
```
- cwd: an empty temp dir (no repo, no `.wr-data`); env: allowlist only (no WR keys); timeout 120 s; one attempt, no retry.
- Pass = exit 0, JSON `result` parses to `{"ok":true,"canary":"wr-a4"}`, `total_cost_usd` recorded, one ledger row.
- Owner approval wording needed: "Approve WR-01.A4 Claude canary: <exact command above>".

## What A4 actually verified (without live calls)
- Adapter contract and FIXTURE / DEV_AGENT_AUTHORED paths (Track B tests); LIVE disabled by default.
- Per-input-digest ledger across providers (CR-A3-02 semantics) reused.
- **LIVE_PROVIDER_VERIFIED = NO**, **LIVE_FAILOVER_VERIFIED = NO** (only one candidate provider is headless-capable on this
  host, and it was not invoked). Failover QUOTA/TRANSIENT logic is covered by fixture tests only.
