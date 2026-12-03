# WR-01 A0 — Track C: Headless AI coding-agent CLIs (feasibility research)

- Date: 2026-12-03
- Mode: READ-ONLY. No model call was made. No `claude -p`, `agy -p`, `codex exec`, login/logout, or config change was run.
- Local commands run: `claude --version`, `claude --help`, `claude mcp --help`, `claude auth --help`, `agy.exe --version`, `agy.exe --help`, `command -v` / `where.exe`, `npm ls -g --depth=0`, directory listings. Credential files, `.env` files, and environment variables were NOT read.
- Home path redacted as `~`.
- Evidence logs: `../logs/claude_help.txt`, `../logs/agy_help.txt`.
- Evidence levels used below:
  - **LOCAL** = seen in local help output on this host.
  - **DOC** = stated in official vendor docs (URL given).
  - **DOC_ONLY** = documented, but never observed live (no smoke run yet).
  - **UNKNOWN** = not found in docs or local output.
  - **INFERENCE** = engineering judgement, not a vendor claim.

---

## 0. Host inventory (Windows 11)

| Provider | Installed? | Version | Location | On PATH? | Source |
|---|---|---|---|---|---|
| Claude Code `claude` | YES | 2.1.333 | `~/.local/bin/claude` | yes | LOCAL (`claude --version`, `command -v`) |
| Antigravity CLI `agy` | YES (CLI binary present) | 1.5.18 | `~/.gemini/bin/agy.exe` (+ `agy.exe.old.*`, `agy.version.json`) | **NO** | LOCAL (`agy.exe --version`, listing) |
| Antigravity IDE / app | YES | ext `google-antigravity` 1.12.0 | `%LOCALAPPDATA%\Programs\Antigravity IDE`, `%LOCALAPPDATA%\Programs\antigravity` | `antigravity-ide.cmd` only | LOCAL (listing) |
| OpenAI Codex CLI `codex` | **NO** (CLI not found) | — | not on PATH, not in global npm | no | LOCAL (`command -v`, `where.exe`, `npm ls -g`) |
| OpenAI Codex desktop app | YES (Microsoft Store package `OpenAI.Codex_2p2nqsd0c76g0`) | n/a | `%LOCALAPPDATA%\Microsoft\WindowsApps` exposes only `codex-chrome-native-host.exe` and `codex-core-command-runner.exe` | no `codex` alias | LOCAL (listing) |
| Gemini CLI `gemini` (not in scope) | YES | 0.1.7 | `%APPDATA%\npm\gemini` | yes | LOCAL |

Notes:
- `E:\Downloads\Antigravity-x64.exe` exists. It was NOT run.
- The Antigravity troubleshooting doc says the Windows install dir is `%LOCALAPPDATA%\agy\bin` (https://antigravity.google/docs/cli/troubleshooting/). That directory does not exist on this host. The binary lives in `~/.gemini/bin/`. The router must take the absolute path from config and must not rely on PATH.
- `~/.codex/` exists (sessions, sqlite, config.toml…). It is most likely used by the Codex desktop app (INFERENCE). Its contents were not read.

---

## 1. Claude Code (primary)

Sources:
- H = https://code.claude.com/docs/en/headless
- R = https://code.claude.com/docs/en/cli-reference
- T = https://code.claude.com/docs/en/agent-sdk/typescript
- E = https://code.claude.com/docs/en/errors
- S = https://code.claude.com/docs/en/setup
- L = local help (`../logs/claude_help.txt`)

### 1.1 Invocation and flags

| Flag | What it does | Source |
|---|---|---|
| `-p, --print` | Non-interactive mode. Prints the response, then exits. The workspace trust dialog is skipped. Settings files that fail validation are silently ignored. | L, H |
| `--output-format text\|json\|stream-json` | Only works with `--print`. | L, H |
| `--input-format text\|stream-json` | Only works with `--print`. | L |
| `--json-schema <schema>` | JSON Schema validation of the output. Print mode only. The result goes into the `structured_output` field. If there is no valid output (for example a refusal), the field is absent. An invalid schema exits with `Error: --json-schema is not a valid JSON Schema`. | L, H, R |
| `--max-turns N` | Print mode only. No limit by default. **Not shown in local `--help`** (hidden flag), but documented. | R (DOC_ONLY) |
| `--max-budget-usd <amount>` | Stops once the client-side estimated spend reaches this amount. Print mode only. | L, R |
| `--allowedTools` / `--disallowedTools` | Allow/deny lists in permission-rule syntax (e.g. `Bash(git diff *)`). | L, H |
| `--tools <tools...>` | Restricts the built-in tool set. `""` means none, `default` means the default set, or name tools (`Read,Edit`). | L, R |
| `--permission-mode` | Choices: `acceptEdits`, `auto`, `bypassPermissions`, `manual`, `dontAsk`, `plan`. Since v2.1.302, `-p` starts in Manual mode when no mode is set. | L, H |
| `--permission-prompts host\|none` | `none` auto-denies anything that would prompt (unattended runs). Denials appear in `permission_denials`. | L, H |
| `-c/--continue`, `-r/--resume <id\|name\|.jsonl path>` | Resume a session. | L, H |
| `--session-id <uuid>` | Session ID for the run. | L |
| `--fork-session` | Fork when resuming. | L |
| `--no-session-persistence` | Session is not saved to disk. | L, R |
| `--model <alias\|name>` | Model selection. | L |
| `--fallback-model <list>` | Fallback model list. | L, R |
| `--effort <level>` | Effort level. | L |
| `--bare` | Skips hooks, plugins, CLAUDE.md, auto-memory, MCP auto-discovery, and keychain reads. **Auth is strictly `ANTHROPIC_API_KEY` or `apiKeyHelper` via `--settings`. OAuth/subscription is never read.** The docs call it the recommended mode for scripts and say it will become the default for `-p` in the future. | L, H |
| `--restricted` | Removes the code-running tools and WebFetch unless `--tools` names them, and ignores user/project/local settings. | L |
| `--safe-mode` | Disables customizations while keeping normal auth. | L, R |
| `--mcp-config <configs...>` and `--strict-mcp-config` | `--strict-mcp-config` loads only the MCP servers passed with `--mcp-config`. Skipped invalid entries show up in `system/init.mcp_server_errors`. | L, H, R |
| `--append-system-prompt` / `--system-prompt` | System prompt control. | L, H |
| `--add-dir <dirs...>` | Extra accessible directories. | L |
| `--settings <file-or-json>` | Extra settings. | L |
| `--setting-sources` | Choose which setting sources load. | L |
| `--verbose` | Required for `stream-json` in docs examples. | H |
| `--include-partial-messages` | Partial message chunks in the stream. | L, H |

Important Windows/`-p` caveat (H): without `--bare`, a `-p` run executes hooks from the project's `.claude/settings.json` and connects to servers in its `.mcp.json`, even in an untrusted folder. Mitigations:
- Keep the router cwd in a controlled directory, or
- Use `--safe-mode` / `--setting-sources` / `--strict-mcp-config`.

### 1.2 Output schema (json / stream-json `result` message) — DOC (T)

`SDKResultMessage`:
- Common fields: `type:"result"`, `subtype`, `session_id`, `is_error`, `num_turns`, `duration_ms`, `duration_api_ms`, `total_cost_usd`, `usage`, `modelUsage`, `permission_denials`, `stop_reason`, `terminal_reason?`, `uuid`.
- Success (`subtype:"success"`) adds: `result`, `structured_output?`, `api_error_status?`.
- Error subtypes: `error_max_turns`, `error_during_execution`, `error_max_budget_usd`, `error_max_structured_output_retries`. These carry `errors: string[]` and `startup_failure_reason?`.

`system/init` message (first stream event) carries:
- `apiKeySource`
- `claude_code_version`
- `model`
- `tools`
- `mcp_servers`, `mcp_server_errors?`
- `permissionMode`
- `plugins`, `plugin_errors?`
- `capabilities?`

`system/api_retry` event: `attempt`, `max_retries`, `retry_delay_ms`, `error_status`, and `error`. `error` is one of `authentication_failed`, `oauth_org_not_allowed`, `account_on_hold`, `billing_error`, `rate_limit`, `overloaded`, `invalid_request`, `model_not_found`, `server_error`, `max_output_tokens`, `cloud_credential_error`, `unknown` (H).

### 1.3 Subscription vs API-key billing detection — DOC (T, E)

- `apiKeySource` on `system/init`. Claude Code reports one of four values: `"ANTHROPIC_API_KEY"`, `"apiKeyHelper"`, `"/login managed key"`, `"none"` (T).
- Router rule (INFERENCE from T): treat a run as subscription-billed only when `apiKeySource` is in an allow-list the owner approves (expected `"none"` for an OAuth subscription login, pending smoke). Abort on `ANTHROPIC_API_KEY` unless API billing is explicitly allowed. The `stream-json` init event arrives before any model request completes, so the router can kill early.
- Danger: if `ANTHROPIC_API_KEY` is present in the child env, it can switch billing to the API (S says the key is used once approved). The router should spawn with an explicit env allow-list and strip `ANTHROPIC_API_KEY` unless API billing is intended.
- `total_cost_usd` is a client-side estimate even on a subscription (H). It does not prove billing.
- `claude auth status` exists (L). It is a candidate preflight; its output format was not inspected.

### 1.4 Exit codes and error surfacing

- Exit 0 on success, non-zero on failure (H).
- An invalid flag goes to stderr before the run starts (H).
- In-run failures such as missing authentication print as the **result on stdout** (H).
- SIGTERM causes exit **143** and kills the Bash tool's process tree (H, POSIX semantics).
- Piped stdin is capped at 10 MB; exceeding it gives a non-zero exit (H).
- Error message patterns (E):
  - AUTH: `Not logged in · Please run /login`, `Login expired · Please run /login`, `Invalid API key`, `OAuth token revoked`, `API Error: 401 …token has expired`, `Could not resolve authentication method`.
  - QUOTA (subscription): `You've hit your session limit`, `You've hit your weekly limit`, `You've hit your Opus limit`, `Usage credits ran out…`.
  - QUOTA (API): `Credit balance is too low`, `You've hit your monthly spend limit`.
  - RATE: `Request rejected (429)`, `Server is temporarily limiting requests`.
  - OVERLOAD: `API Error: Repeated 529 Overloaded errors`.
- Retries: up to 10, with exponential backoff (E).
- Not determined:
  - The exact exit code for quota/auth failures (UNKNOWN beyond "non-zero").
  - The existence and shape of a dedicated `rate_limit_event` stream message (UNKNOWN; the type appears in the `SDKMessage` union but its definition was not retrieved).

### 1.5 Windows specifics

- Native Windows is supported (S).
- Git for Windows is optional. Git Bash powers the Bash and Monitor tools; without it, Claude uses the PowerShell tool (S).
- If Git Bash is not auto-found, set `CLAUDE_CODE_GIT_BASH_PATH` (S).
  - On this host Git lives at `D:\Github\Git`, a non-default path, so headless `claude -p` previously lost the Bash tool until `CLAUDE_CODE_GIT_BASH_PATH=D:\Github\Git\bin\bash.exe` was set. This comes from the owner's local project notes, not re-verified.
  - The router should pass this var explicitly in the child env and verify `"Bash"` appears in `system/init.tools` if Bash is needed.
- OS sandboxing is **not supported on native Windows** (WSL2 only) (S).

---

## 2. Google Antigravity CLI `agy` (fallback)

Sources:
- AH = https://antigravity.google/docs/cli/headless
- AR = https://antigravity.google/docs/cli/reference
- AA = https://antigravity.google/docs/ide/extensions/acp/
- AI = https://antigravity.google/docs/install/
- AC = https://antigravity.google/docs/cli/credits/
- AT = https://antigravity.google/docs/cli/troubleshooting/
- AS = https://antigravity.google/docs/sdk/overview (the `sdk-overview?hl=en` URL redirects here)
- AL = local help (`../logs/agy_help.txt`)

### 2.1 Invocation and flags (AL confirms all of these locally; AH/AR describe them)

- Headless run: `-p` / `--print` / `--prompt`.
- Output: `--output-format text|json|stream-json`.
- Input: `--input-format text|stream-json`. `stream-json` input requires `stream-json` output.
- `--json-schema` takes an inline schema or a file path. Per AH it can also be a primitive type name.
- Model and effort: `--model`, `--effort low..max`, `--agent`.
- Execution mode: `--mode accept-edits|auto|plan`.
- `--print-timeout` (default `0s`, meaning no limit).
- Permissions:
  - `--sandbox`: terminal sandbox. Since v1.4.4 it has no effect if the sandbox is unavailable.
  - `--dangerously-skip-permissions`
- Session resume: `-c/--continue`, `--conversation`/`--resume`/`-r <id>`.
- Workspace and session-only settings: `--add-dir`, `--settings <json|file>` (session-only, never saved).
- Other flags: `--disable-slash-commands`, `--log-file`.
- Subcommands: `acp`, `models`, `mcp`, `plugin`, `update`, `install`, `remote-control`, …
- ACP: `agy acp` is a JSON-RPC stdio server, ACP protocol v1 (AA).

### 2.2 Output (DOC, AH)

- `json` envelope fields:
  - `conversation_id`, `status`
  - `response`
  - `error` (on failure)
  - `duration_seconds`, `num_turns`
  - `structured_output`, `json_schema`
  - `usage{input_tokens, output_tokens, thinking_tokens, cache_read_tokens, total_tokens}`
- `status` values: `SUCCESS`, `ERROR`, `CANCELED`, `INTERRUPTED`, `INVALID`, `WAITING`, `RUNNING`.
- `stream-json` NDJSON events: `init`, `step_update`, `result`.
- The envelope has no cost field. Usage is tokens only.

### 2.3 Exit codes (DOC, AH)

| Code | Meaning |
|---|---|
| 0 | Success. **Soft-denied approvals also exit 0**, with only a stderr notice. |
| 1 | Failed run, unknown model, bad stream input. |
| 2 | Unsupported control messages or a CLI-only slash command in stream input. |

Router implication: exit 0 is NOT proof of success. The router must check `status=="SUCCESS"` and scan stderr for denial notices.

### 2.4 Auth / billing

- Headless runs use cached credentials from an interactive login. An unauthenticated headless run exits with an `authentication required` error instead of hanging (AH).
- Tokens are stored in the OS keyring (Windows Credential Manager) (AI).
- Auth methods (AI, AA):
  - Personal Google OAuth
  - Google Cloud / Enterprise
  - Gemini API key: requires `modelProvider:"gemini"` in `~/.gemini/antigravity-cli/settings.json` plus `GEMINI_API_KEY`. The env var alone has no effect.
  - ADC with `AGY_ADC_AUTH=true`
- ACP auth error: `Authentication required`, JSON-RPC code `-32000` (AA).
- Quota: subscription "AI Credits" (AC).
  - A `useG1Credits` setting controls whether paid credits are consumed when plan quota is exhausted.
  - **Metering risk:** if `useG1Credits` is on, fallback billing can silently spend credits. Owner should set it off for router use.
- Quota-exhausted message text and status: **UNKNOWN**. Not documented in AC or AT.
- Keyring error string: `Error: failed to retrieve token: secret keyring is locked` (AT).

### 2.5 Permissions

- Headless has no prompt. Unapprovable actions are soft-denied (AH).
- Pre-approve actions with `permissions.allow` rules (`action(target)`, e.g. `command(git)`) in `~/.gemini/antigravity-cli/settings.json` (AH).
- Deny-rule syntax was not documented on the headless page.
- `--mode auto` is available on Windows from v1.4.4. It needs the terminal sandbox and is unavailable for business/enterprise accounts (AR).

### 2.6 SDK

- Python only: `pip install google-antigravity`.
- Auth via `GEMINI_API_KEY` or Vertex/ADC (AS).
- Not useful for a Node router except as a reference.

---

## 3. OpenAI Codex CLI `codex` (fallback) — NOT INSTALLED on this host

Sources:
- CN = https://developers.openai.com/codex/noninteractive (308 → https://learn.chatgpt.com/docs/non-interactive-mode)
- CR = https://developers.openai.com/codex/cli/reference (308 → https://learn.chatgpt.com/docs/developer-commands?surface=cli)
- CA = https://developers.openai.com/codex/auth (308 → https://learn.chatgpt.com/docs/auth)
- CB = https://developers.openai.com/blog/codex-as-a-platform

Note: the developers.openai.com Codex docs currently redirect (308) to learn.chatgpt.com. The redirect was followed as an official move, but the domain is worth owner confirmation.

### 3.1 Invocation (DOC_ONLY; no local help available)

- Command form: `codex exec [flags] PROMPT|-`. `-` reads the prompt from stdin (CR).
- Output and result flags:
  - `--json` (alias `--experimental-json`): JSONL on stdout.
  - `--output-schema <file>`
  - `-o/--output-last-message <path>`
- Sandbox and approval flags:
  - `-s/--sandbox read-only|workspace-write|danger-full-access`. `read-only` is the default for exec (CN).
  - `--approve-for-me`: replaces `--full-auto`, which is no longer supported (CN).
  - `--dangerously-bypass-approvals-and-sandbox`/`--yolo`
- Session and workspace flags:
  - `--ephemeral`: no rollout files saved.
  - `--skip-git-repo-check`
  - `-C/--cd`, `--add-dir`
- Config and model flags:
  - `-m/--model`, `-p/--profile`
  - `-c key=value`
  - `--ignore-user-config`, `--ignore-rules`
- `-a/--ask-for-approval on-request|never` is a **global** flag. Its placement relative to `exec` is UNVERIFIED (CR).
- Resume: `codex exec resume --last "<prompt>"` or `codex exec resume <SESSION_ID>` (CN).
- Other programmatic surfaces: TypeScript Codex SDK and `codex app-server` (CB).

### 3.2 Output (DOC, CN)

- JSONL events: `thread.started`, `turn.started`, `turn.completed`, `turn.failed`, `item.*`, `error`.
- `turn.completed.usage`: `input_tokens`, `cached_input_tokens`, `output_tokens`, `reasoning_output_tokens`.
- No cost field documented.

### 3.3 Exit codes

- `codex exec` exit codes: **UNKNOWN** (not documented in CN or CR).
- `codex login status` exits 0 when credentials are present (CR).

### 3.4 Auth / billing (DOC, CA)

- `codex login` uses ChatGPT browser sign-in (default).
- Alternatives:
  - API key: `printenv OPENAI_API_KEY | codex login --with-api-key`
  - Device auth: `codex login --device-auth`
  - Access token: `--with-access-token`
- `codex exec` reuses saved auth. `CODEX_API_KEY` can be set inline per run (CN).
- Credentials are stored in `~/.codex/auth.json` or the OS keyring, controlled by `cli_auth_credentials_store` (`file|keyring|auto|ephemeral`).
- Billing: an API key is billed at standard API pricing, not plan credits (CA).
  - `forced_login_method` (`chatgpt`|`api`) can pin the method. A mismatch logs the user out and exits.
  - **Metering risk:** a stray `OPENAI_API_KEY` or `CODEX_API_KEY` in the env flips billing to the API. Strip both from the child env.

### 3.5 Windows

- Docs conflict (WebSearch summary of OpenAI quickstart pages): one page says Windows is experimental and recommends WSL; another lists Windows as supported.
- CR mentions a Windows sandbox for `codex sandbox`.
- A community report describes ChatGPT OAuth failing on Windows 11 (https://community.openai.com/t/codex-cli-login-fails-on-windows-auth-openai-com-reachable-via-curl-but-oauth-device-auth-fail/1381736). Unofficial, low weight.
- Overall evidence level: UNKNOWN. Needs a live check after install.

---

## 4. Capability matrix

| | Claude Code | Antigravity `agy` | Codex `codex` |
|---|---|---|---|
| Installed here | YES 2.1.333 | YES 1.5.18 (not on PATH) | NO (desktop app only) |
| Windows | Supported natively; Bash via Git Bash; no OS sandbox (S) | Supported; `--mode auto` from v1.4.4 (AR) | Conflicting docs / experimental; UNKNOWN |
| macOS | Supported (S) | Supported (AR) | Supported (CR/CN) |
| Headless | `-p` | `-p` | `exec` |
| Output formats | text / json / stream-json | text / json / stream-json | text / JSONL (`--json`) |
| Structured output | `--json-schema` → `structured_output` | `--json-schema` → `structured_output` | `--output-schema` (+ `-o`) |
| Resume | `--resume <id>`, `--continue`, `--session-id` | `--conversation <id>`, `-c` | `exec resume <id>\|--last` |
| Tool allowlist | `--tools`, `--allowedTools`, `--disallowedTools`, `--permission-mode`, `--permission-prompts none` | `permissions.allow` in settings / `--settings`, `--mode`, `--sandbox` | `--sandbox`, `-a`, rules files |
| Turn/budget caps | `--max-turns` (DOC), `--max-budget-usd` | `--print-timeout` | UNKNOWN (no documented turn cap) |
| Cost in output | `total_cost_usd` (estimate) | tokens only | tokens only |
| Auth for router | Subscription OAuth (do NOT use `--bare`) or API key | Cached Google login (keyring) | ChatGPT login or API key |
| Billing tell | `system/init.apiKeySource` | none documented | `codex login status` (method) |
| Role: coding | Strong (primary) | Yes | Yes |
| Role: research/browser | WebFetch/WebSearch tools; `--chrome` exists (L) | Browser agent exists in the IDE; CLI browser UNKNOWN | Web search item type (CN) |
| Role: visual inspection | Read tool reads images (INFERENCE from tool docs; not re-verified) | UNKNOWN | `--image` input (CR) |

### Error-signal detection table

| Signal | Claude Code | Antigravity | Codex |
|---|---|---|---|
| AUTH_REQUIRED | `is_error:true` + text `Not logged in`/`Login expired`/`Invalid API key`; `api_retry.error=authentication_failed` — DOC_ONLY | `authentication required` error; ACP `-32000`; keyring locked string — DOC_ONLY | `codex login status` non-zero (preflight); exec message UNKNOWN |
| QUOTA_EXHAUSTED | `You've hit your session/weekly limit`, `Credit balance is too low`, `api_retry.error=billing_error` — DOC_ONLY | UNKNOWN (only credits UI documented) | UNKNOWN (`turn.failed`/`error` event payload text) |
| RATE_LIMIT | `api_retry.error=rate_limit`, `error_status:429`, `Request rejected (429)` — DOC_ONLY | UNKNOWN | UNKNOWN |
| POLICY_REFUSAL | `structured_output` absent with `subtype:success` (H); `permission_denials[]` for tool denials — DOC_ONLY | Soft-deny: exit 0 + stderr notice — DOC_ONLY; model refusal UNKNOWN | UNKNOWN |
| Max turns / budget | `subtype:error_max_turns` / `error_max_budget_usd` — DOC_ONLY | `--print-timeout` → status likely `CANCELED`/`ERROR` (UNKNOWN) | UNKNOWN |

---

## 5. Safe invocation rules (router design, INFERENCE grounded in docs above)

1. Use `child_process.spawn(file, argsArray, { shell:false, windowsHide:true, cwd, env })`. Never use a shell string.
   - On Windows, `claude` resolves to `~/.local/bin/claude.exe` and `agy` to `~/.gemini/bin/agy.exe`. Spawn the absolute `.exe` path from config.
   - Avoid `.cmd` shims: Node refuses `.cmd`/`.bat` without `shell:true` since the CVE-2024-27980 fix (INFERENCE / Node security release).
2. Pass the prompt via **stdin**, not argv. This avoids Windows argv quoting and length issues and keeps prompts out of process listings. Claude `-p` reads stdin (H). Codex accepts `-` (CR). `agy` stdin-as-prompt is UNKNOWN for text mode, so pass `-p <prompt>` as one argv element.
3. Build the child env from an explicit allow-list:
   - Strip `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `CODEX_API_KEY`, `GEMINI_API_KEY` unless API billing is approved.
   - Add `CLAUDE_CODE_GIT_BASH_PATH` for Claude on this host.
4. Set a wall-clock timeout per provider. Also pass `--max-turns` / `--max-budget-usd` (Claude) and `--print-timeout` (agy).
5. **Process-tree termination on Windows.**
   - Node's `child.kill()` calls TerminateProcess on the direct child only. Grandchildren (bash.exe, node MCP servers, tool subprocesses) can orphan and keep files locked.
   - Claude's documented SIGTERM tree-kill (exit 143) relies on signal handling that Windows does not deliver the same way. UNKNOWN on Windows.
   - Recommendation:
     1. Graceful attempt first: close stdin; for Claude SDK-style runs, interrupt.
     2. After a grace period, run `taskkill /PID <pid> /T /F` (spawned with an args array).
     3. Optionally wrap children in a Windows Job Object with KILL_ON_JOB_CLOSE.
     4. Verify no orphans by listing the PID's descendants.
6. Parse stdout as JSON/NDJSON only. Treat stderr as diagnostics. Never decide success from the exit code alone: agy soft-denials exit 0, and Claude's `-p` can exit 0 with no `structured_output`.
7. Run in a dedicated scratch cwd with no `.claude/settings.json`, `.mcp.json`, or hooks. For Claude, add `--strict-mcp-config` and `--setting-sources user` (or `--safe-mode`) to avoid executing repo-controlled hooks (H warning).

---

## 6. Proposed smoke tests (NOT RUN — require owner approval; each consumes a small amount of quota)

Task: one no-tool, read-only call that returns `{"ok":true,"provider":"<id>"}` against schema `smoke.schema.json`:

```json
{"type":"object","properties":{"ok":{"type":"boolean"},"provider":{"type":"string"}},"required":["ok","provider"],"additionalProperties":false}
```

Common setup:
- Prompt on stdin: `Return ok=true and provider=<id>. Do not use any tools.`
- cwd = empty scratch dir.
- Env allow-list per §5.

**Claude Code** (subscription; no `--bare`, because bare forbids OAuth):

```
spawn("~/.local/bin/claude.exe", ["-p",
  "--output-format","json",
  "--json-schema", "<inline contents of smoke.schema.json>",
  "--tools","",
  "--max-turns","2",
  "--max-budget-usd","0.05",
  "--permission-mode","dontAsk",
  "--permission-prompts","none",
  "--strict-mcp-config",
  "--setting-sources","user",
  "--no-session-persistence",
  "--model","haiku"], {stdin: prompt})
```

Pass criteria:
- exit 0
- `subtype=="success"`, `is_error==false`
- `structured_output.ok===true`
- record `total_cost_usd`, `usage`

Re-run with `--output-format stream-json --verbose` and confirm `system/init.apiKeySource` (expected `"none"` for an OAuth subscription; to confirm).

**Antigravity**:

```
spawn("~/.gemini/bin/agy.exe", ["-p", prompt,
  "--output-format","json",
  "--json-schema","<abs path>/smoke.schema.json",
  "--mode","plan",
  "--print-timeout","120s",
  "--disable-slash-commands"])
```

- Do not pass `--dangerously-skip-permissions`.
- Pass criteria: exit 0, `status=="SUCCESS"`, `structured_output.ok===true`, empty stderr deny-notice.
- `--mode plan` as a read-only mode is UNVERIFIED (AR lists the mode without semantics).
- Optional preflight with no model call: `agy.exe models` (lists models; may hit the network; needs approval).

**Codex** (after owner installs the CLI):

```
spawn("codex", ["exec",
  "--json",
  "--output-schema","<abs path>/smoke.schema.json",
  "-o","<scratch>/last.json",
  "--sandbox","read-only",
  "--ephemeral",
  "--skip-git-repo-check",
  "-C","<scratch>",
  "-"], {stdin: prompt})
```

- Preflight first: `codex login status`, which must report the ChatGPT method if subscription billing is intended.
- Pass criteria: `turn.completed` event present, no `turn.failed`/`error` event, `last.json` validates.

---

## 7. Owner permission checklist (before any live smoke)

- [ ] Approve spending a small amount of Claude subscription quota on 1–2 smoke calls (model `haiku`).
- [ ] Confirm Claude billing intent:
  - [ ] Subscription only. No `ANTHROPIC_API_KEY` in the router env.
  - [ ] Accept `apiKeySource` check as a hard gate.
- [ ] Confirm `CLAUDE_CODE_GIT_BASH_PATH` value for this host (`D:\Github\Git\bin\bash.exe`) may be injected by the router.
- [ ] Approve Antigravity smoke:
  - [ ] Verify `agy` is already logged in. Interactive login is done by the owner, not the router.
  - [ ] Decide `useG1Credits` (recommend OFF to prevent paid-credit fallback).
  - [ ] Decide whether to add `~/.gemini/bin` to PATH, or keep an absolute path in router config.
- [ ] Codex:
  - [ ] Decide whether to install the Codex CLI (`npm i -g @openai/codex` or the official installer; owner action).
  - [ ] Login method: ChatGPT (plan) vs API key (metered).
  - [ ] Accept that Windows support is experimental/conflicting.
- [ ] Approve the use of `taskkill /T /F` for timeout cleanup of router-spawned process trees only.
- [ ] Approve the scratch working directory location for agent runs (outside any repo with hooks / `.mcp.json`).
- [ ] Confirm no `--dangerously-skip-permissions` / `bypassPermissions` / `--yolo` in any router profile.

## 8. Open unknowns (to resolve by live smoke)

1. Claude: exit code values for auth/quota failures. `rate_limit_event` shape. Exact `apiKeySource` value under subscription OAuth. SIGTERM/tree-kill behaviour on Windows.
2. agy:
   - Quota/rate-limit error text and status
   - Whether `--json-schema` works with `--mode plan`
   - stdin prompt support
   - Windows sandbox availability
3. Codex: install status, Windows viability, `codex exec` exit codes, `-a` placement, quota error payloads.
