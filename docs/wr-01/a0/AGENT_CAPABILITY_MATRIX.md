# WR-01 A0 — Agent Capability Matrix (host: Windows 11, checked 2026-12-03)

Full per-claim sources: `evidence/research/TRACK_C_AGENTS.md`. Local help output: `evidence/logs/claude_help.txt`, `evidence/logs/agy_help.txt`. Machine-readable: `agent-capabilities.json`.
**No model call was made in A0. Every live smoke test is NOT_RUN.** It needs owner approval of the exact provider, call count and auth mode.

## Provider state (this host)
| Provider | Installed | Version | Path | Headless invocation (doc/help) | Structured output | Auth seen | Router state A0 |
|---|---|---|---|---|---|---|---|
| Claude Code | yes, on PATH | 2.1.333 | `~/.local/bin/claude` | `claude -p --output-format json --json-schema <schema>` (prompt on stdin) | `structured_output` field; **absent when the model declines** → must treat as INVALID_OUTPUT/POLICY | subscription OAuth (via `/login`, per LumReels usage on this host); billing source detectable from `system/init.apiKeySource` (DOC) | DISABLED_UNTIL_SMOKE (ready=false) |
| Antigravity `agy` | yes, **not on PATH** | 1.5.18 | `~/.gemini/bin/agy.exe` | `agy -p <prompt> --output-format json --json-schema <file> --mode plan --print-timeout 120s` | `structured_output` | cached Google OAuth in OS keyring (DOC) | DISABLED_UNTIL_SMOKE; absolute path in config |
| Codex CLI | **no** (only the MS Store desktop app, which exposes no `codex` CLI) | — | — | `codex exec --json --output-schema <file> --sandbox read-only --ephemeral -` (DOC_ONLY) | `--output-schema`, `-o last.json` | ChatGPT login or API key (DOC) | NOT_INSTALLED → never eligible |

## Capability by role (design default; verify in A4)
| Role | Claude | Antigravity | Codex |
|---|---|---|---|
| researcher (read-only web) | yes (WebFetch/WebSearch tools; allowlist) | yes (DOC) | UNKNOWN |
| script_director / metadata_writer (structured JSON) | yes | yes | DOC_ONLY |
| visual_director (writes LumReels `scene/index.html`, runs preview) | yes. LumReels already uses `claude -p` on this host, which needs `CLAUDE_CODE_GIT_BASH_PATH` for Bash | UNKNOWN | UNKNOWN |
| critic (independent reviewer) | must differ from author provider, or a fresh context recorded as same-vendor | candidate | not installed |

## Error-signal mapping (for adapters; mostly DOC_ONLY)
| Class | Claude | agy | Codex |
|---|---|---|---|
| AUTH_REQUIRED | "Not logged in · Please run /login", "Login expired", `api_retry.error=authentication_failed` | "authentication required", "secret keyring is locked" | `codex login status` preflight; runtime UNKNOWN |
| QUOTA_EXHAUSTED | "You've hit your session/weekly limit", `billing_error` | UNKNOWN | UNKNOWN |
| RATE_LIMIT | 429 / `rate_limit` | UNKNOWN | UNKNOWN |
| POLICY_REFUSAL | `structured_output` absent with subtype success; `permission_denials` non-empty | tool soft-deny = **exit 0** + stderr notice; model refusal UNKNOWN | UNKNOWN |
| Timeout | our process-tree kill | same (+ `--print-timeout`) | same |
Rule: any signal the adapter cannot classify → UNKNOWN → BLOCKED. The router never guesses "transient". Exit code 0 alone is never success: success also requires an independently validated output file (spike C2-16..18).

## Cost and safety gates (must hold before `ready()` returns true)
1. The child env strips `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `CODEX_API_KEY`, `GEMINI_API_KEY` unless the owner authorizes metered use (default: never).
2. Claude: never `--bare` (it requires an API key). Parse `apiKeySource`; anything other than the subscription login → abort as COST_NOT_AUTHORIZED.
3. agy: the owner confirms `useG1Credits` is off (paid-credit fallback). No documented cost field, so usage is recorded as UNKNOWN.
4. Run in a clean scratch cwd per task, with `--strict-mcp-config` and no project hooks. Tools allowlist is per role. No publish or secret tools.
5. Timeout uses a process-tree kill (`taskkill /T /F` on Windows; process group on macOS). Late output is fenced.

## Live smoke checklist (owner to approve; NOT RUN)
| # | Provider | Exact proposal | Calls | Side effects |
|---|---|---|---|---|
| S1 | Claude | `claude -p --output-format json --json-schema <{"ok":boolean}> --tools "" --max-turns 1 --strict-mcp-config --no-session-persistence --model haiku` with stdin `Return {"ok":true}`, from an empty scratch dir with a stripped env | 1 | none; uses subscription quota |
| S2 | agy | `<abs>/agy.exe -p "Return {\"ok\":true}" --output-format json --json-schema <file> --mode plan --print-timeout 60s` from an empty scratch dir | 1 | none; uses AI credits (confirm useG1Credits off) |
| S3 | Codex | not installed → NOT_RUN (installing it is a separate owner decision) | 0 | — |
Each receipt records exit code, sanitized JSON, `apiKeySource`/billing indicator, usage if reported, and wall time.

## Router contract status
FIXTURE_VERIFIED on Windows: 30/30 router tests (`spikes/router/router.test.ts`) and guard mutants in `evidence/logs/mutation_results.json` (summary in QA_REPORT.md). macOS: NOT_RUN.
