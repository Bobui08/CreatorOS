# WR-01.A6 research: OpenAI Codex CLI as a subscription-only fallback provider

Read on 2026-12-07 (UTC). Nothing was installed, signed in or run. Note: `developers.openai.com/codex/*` now answers with **HTTP 308 redirects to `learn.chatgpt.com/docs/*`**, which is the OpenAI docs host this file cites.

Labels:
- **DOC_VERIFIED**: official OpenAI documentation.
- **PUBLIC_OBSERVED**: the official GitHub repo, its issues, or the npm registry.
- **UNVERIFIED**: no official statement found.

## Summary

- **A $0 path exists on paper.** Codex is included in the ChatGPT Free, Go, Plus, Pro, Business, Edu and Enterprise plans (DOC_VERIFIED). Using the owner's existing ChatGPT plan through "Sign in with ChatGPT" adds no cost. Not yet tested on this PC.
- **No automatic paid fallback is documented.** At the limit, Codex finishes the running turn and then stops. Credits are a purchase the user chooses, and API-key use needs an explicit API-key login (DOC_VERIFIED).
- **Auto top-up default is not stated.** Whether credit auto top-up is off by default is UNVERIFIED. The owner should confirm it is off in ChatGPT Settings > Usage.
- **Blocking the API key** takes defense in depth:
  1. Never run `codex login --with-api-key`.
  2. Remove `OPENAI_API_KEY` and `CODEX_API_KEY` from the launching process only.
  3. Pass `-c forced_login_method="chatgpt"` on every call.
  4. Check that `codex login status` reports ChatGPT before each run.

## 1. Install on Windows 11

| Item | Finding | Label | Source |
|---|---|---|---|
| npm package | `@openai/codex`. The latest is **0.174.0** (registry read 2026-12-07). Node engines `>=16`; Apache-2.0. It ships optional native packages `@openai/codex-win32-x64` and `@openai/codex-win32-arm64`. | PUBLIC_OBSERVED | https://registry.npmjs.org/@openai/codex/latest |
| GitHub release | `rust-v0.174.0`, published 2026-12-04T02:05:06Z. The repo had 137,509 stars at 2026-12-07T09:00:24Z (API). | PUBLIC_OBSERVED | https://api.github.com/repos/openai/codex/releases/latest |
| Install commands in the README | npm `npm install -g @openai/codex`. Windows script `powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 \| iex"`. The README also lists Homebrew, the macOS/Linux script and release binaries. | PUBLIC_OBSERVED (official repo) | https://github.com/openai/codex |
| Native Windows status | The docs list the CLI, the desktop app and the IDE extension as ways to "Use Codex on Windows". The docs say to use the native Windows sandbox by default, with **WSL optional**. Windows 11 is "Recommended"; Windows 10 1809+ is best effort. | DOC_VERIFIED | https://learn.chatgpt.com/docs/windows/windows-sandbox |
| Conflicting older text | The repo's `docs/install.md` (build-from-source guide) still says "Windows 11 **via WSL2**". It looks stale next to the sandbox doc, but the conflict is recorded here. | PUBLIC_OBSERVED | https://github.com/openai/codex/blob/main/docs/install.md |
| Windows sandbox implementations | There are three. **`mxc`** is recommended where supported and needs no admin setup; the docs name Win 11 24H2 build 26100.9278 and 25H2 build 26200.9278, with rollout still in progress. **`elevated`** needs admin-approved setup. **`unelevated`** is weaker: no denied read paths, weaker network isolation. Config keys: `[windows] sandbox = "mxc" \| "elevated" \| "unelevated"`; `[features] prefer_mxc = true`. | DOC_VERIFIED | same sandbox page |
| This PC | The machine reports Windows 11 Home build 26340, which is not one of the builds the docs name. **Which sandbox implementation would be active is UNVERIFIED.** The smoke test below avoids depending on the sandbox by turning off the shell tool. | UNVERIFIED | environment info |

## 2. Authentication, and keeping it subscription-only

| Item | Finding | Label | Source |
|---|---|---|---|
| Two modes | "Sign in with ChatGPT" uses the subscription. "Sign in with an API key" is billed per use at standard API pricing, not from the ChatGPT allowance. | DOC_VERIFIED | https://learn.chatgpt.com/docs/auth ; https://learn.chatgpt.com/docs/pricing |
| Plans that include Codex | The pricing page says Codex is "included in your ChatGPT Free, Go, Plus, Pro, Business, Edu, or Enterprise plan". The help center agrees, including Free and Go; Codex **Cloud** tasks are not on Free or Go. The GitHub README lists only Plus, Pro, Business, Edu and Enterprise, so it looks older than the docs. | DOC_VERIFIED (docs, help); PUBLIC_OBSERVED (README conflict) | https://learn.chatgpt.com/docs/pricing ; https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan |
| Force ChatGPT login | `forced_login_method = "chatgpt" \| "api"`. If the active credentials don't match, Codex logs out and exits. | DOC_VERIFIED | https://learn.chatgpt.com/docs/auth ; https://learn.chatgpt.com/docs/config-file/config-reference |
| Known bug with that key | Issue #46914 (opened 2026-09-21, v0.155.1, Linux over SSH, **open**): `forced_login_method = "chatgpt"` in `config.toml` was not respected, while the same value passed with `-c` worked. **Pass it with `-c` on every call** rather than relying only on `config.toml`. | PUBLIC_OBSERVED | https://github.com/openai/codex/issues/46914 |
| `preferred_auth_method` | Removed in 0.35.0. A maintainer said login became explicit and the option was eliminated. **Do not use it**; it has no effect. | PUBLIC_OBSERVED | https://github.com/openai/codex/issues/3286 |
| `OPENAI_API_KEY` in the environment | Maintainers state the CLI does **not** log in from this variable. Since 0.35.0, login is explicit (#3286). The variable is read only to pre-fill the API-key login option (#15151, 2026-03-19). Several users in #15151 still saw 401 errors that went away after unsetting it, and the issue closed without a code change. Treat its presence as a risk and remove it from the Codex process. | PUBLIC_OBSERVED | https://github.com/openai/codex/issues/3286 ; https://github.com/openai/codex/issues/15151 |
| `CODEX_API_KEY` | Documented as usable with `codex exec` (also `review`, the SDK and `exec-server`). A maintainer said it is supported only in `codex exec`. **If it is present, `exec` may bill the API.** It must be absent. | DOC_VERIFIED ; PUBLIC_OBSERVED | https://learn.chatgpt.com/docs/non-interactive-mode |
| Credential storage | `cli_auth_credentials_store = file \| keyring \| auto \| ephemeral`. `file` is plaintext `~/.codex/auth.json` under `CODEX_HOME`. `keyring` uses the OS store. | DOC_VERIFIED | https://learn.chatgpt.com/docs/auth |
| Login commands | `codex login` (browser); `codex login --device-auth` (device code, beta); `codex login status` prints the active mode and exits 0 when logged in; `codex logout`. | DOC_VERIFIED | https://learn.chatgpt.com/docs/auth ; https://learn.chatgpt.com/docs/developer-commands?surface=cli |
| Subprocess env | `shell_environment_policy.inherit = all \| core \| none` controls which variables model-run commands inherit. | DOC_VERIFIED | config reference |

**How to make sure the user env var `OPENAI_API_KEY` is never used:**
1. Never run `codex login --with-api-key`, and never pipe the key into Codex.
2. In the PowerShell process that launches Codex, remove the variable for **that process only**: `Remove-Item Env:OPENAI_API_KEY, Env:CODEX_API_KEY -ErrorAction SilentlyContinue`. This does not change the user's persistent variable. For the WR Studio adapter, build the child environment explicitly and leave both keys out.
3. Pass `-c forced_login_method="chatgpt"` on every invocation. With wrong credentials, Codex exits instead of falling back.
4. Before each job, run `codex login status`. Accept only exit 0 with output naming ChatGPT; otherwise mark the provider UNAVAILABLE.
5. Pass `-c shell_environment_policy.inherit="none"` (or turn off the shell tool) so no model-run command can read secrets.
6. Optionally pass `-c cli_auth_credentials_store="keyring"`, which avoids a plaintext `auth.json`.

## 3. Non-interactive `codex exec`

All rows below are DOC_VERIFIED unless marked.

| Need | Flag or config | Source |
|---|---|---|
| JSON event stream | `--json` (JSONL; events `thread.started`, `turn.started`, `turn.completed`, `turn.failed`, `item.*`, `error`) | https://learn.chatgpt.com/docs/non-interactive-mode |
| Structured final answer | `--output-schema <file>` (JSON Schema) | same |
| Final message to file | `-o, --output-last-message <path>` | same |
| Sandbox | `-s, --sandbox read-only \| workspace-write \| danger-full-access`. **`exec` defaults to read-only.** | same ; developer-commands |
| Approvals | `approval_policy = on-request \| never` (`untrusted` is unsupported; `on-failure` is deprecated); `never` is recommended for non-interactive runs. Global flag `-a, --ask-for-approval on-request \| never`. `--full-auto` is no longer supported. | config reference ; developer-commands |
| No shell tool | `-c features.shell_tool=false` (stable, on by default) | config reference |
| No web search | `-c web_search="disabled"` (the default `cached` uses an OpenAI-maintained index) | config reference |
| No network for commands | Network is off unless `sandbox_workspace_write.network_access = true`. With the shell tool off, nothing runs anyway. | config reference |
| Empty temp dir | `-C, --cd <dir>` plus `--skip-git-repo-check` | developer-commands |
| No disk traces | `--ephemeral` (no rollout files); `-c history.persistence="none"` | non-interactive ; config reference |
| Ignore the user config | `--ignore-user-config` (auth still comes from `CODEX_HOME`) | developer-commands |
| Telemetry | `-c analytics.enabled=false` | config reference |
| Model | `-m, --model <id>`. Available models depend on the signed-in plan. The config reference gives `gpt-6.1-sol` as an example, and the pricing page names GPT-6.2 Sol, GPT-6.2 Astra, GPT-6.1 Sol, GPT-6.1 Terra and GPT-6 Luna. **Exact slugs available to the owner's plan: UNVERIFIED.** Leave the model unset in the smoke test. | config reference ; pricing |
| Reasoning effort | `-c model_reasoning_effort="low"` (levels depend on the model) | config reference |

## 4. When the subscription limit is hit

| Finding | Label | Source |
|---|---|---|
| Limits are 5-hour and weekly windows. Plus and standard Business list per-model message estimates; the page says they are "not fixed message limits". Pro has no 5-hour limit. | DOC_VERIFIED | https://learn.chatgpt.com/docs/pricing |
| A turn already running when the limit is hit may continue, subject to fair use. | DOC_VERIFIED | same ; help article |
| After that, the options are to buy credits (Plus and Pro; Free and Go only for a limited group), wait for the reset, or upgrade. The docs describe **no automatic switch to API billing or credits**. | DOC_VERIFIED | pricing ; https://help.openai.com/en/articles/12642688-using-credits-for-flexible-usage-in-chatgpt-free-go-plus-pro-sora |
| Credits are used only after the plan limits are reached. **Auto top-up exists** for eligible Plus and Pro: when the balance falls below a minimum, it buys up to a target and charges the default payment method. The page says "if automatic reload is available … you can turn it on", which suggests opt-in, but **the default state is not stated (UNVERIFIED)**. | DOC_VERIFIED (mechanism); UNVERIFIED (default) | credits help article |
| "All users may also run extra local chats using an API key", charged at standard API rates. This needs an API-key login, which `forced_login_method="chatgpt"` blocks. | DOC_VERIFIED | pricing |
| **Error text and exit code:** not documented officially. Reported in public: "You've hit your usage limit" (several openai/codex issues, some showing it while quota remained). A third-party wrapper saw the limit arrive as `error` and `turn.failed` JSONL events on stdout, with exit code 7; that classification is the wrapper's, not OpenAI's. Another third party reports HTTP 429 `usage_limit_reached`. | PUBLIC_OBSERVED / UNVERIFIED | https://github.com/openai/codex/issues/38354 ; https://github.com/zhupanov/larch/issues/3380 |

**Adapter rule (proposal):**
- Treat any non-zero exit as a failure, or any `turn.failed`/`error` event whose message contains "usage limit".
- Record it as `PROVIDER_QUOTA_EXHAUSTED`.
- Do **not** retry automatically, and never switch credentials.
- Keep the raw JSONL as evidence, so the first real limit hit pins down the actual error text and exit code.

## 5. Proposed owner sequence (PowerShell)

> **PROPOSAL, NOT EXECUTED.** For the owner to run in a fresh Windows PowerShell window. Nothing below was run by the research agent. Step 3 opens a browser sign-in that only the owner can complete.

```powershell
# 0) Preconditions (read-only checks)
node --version            # npm package needs Node >= 16
npm --version

# 1) Install a pinned version (npm route; the version was the latest on 2026-12-07)
npm install -g @openai/codex@0.174.0
codex --version

# 2) This session only: hide API keys from Codex (the user-level variable is NOT changed)
Remove-Item Env:OPENAI_API_KEY, Env:CODEX_API_KEY -ErrorAction SilentlyContinue

# 3) Sign in with the ChatGPT subscription (browser). Use --device-auth if the browser callback fails.
codex -c 'forced_login_method="chatgpt"' login
codex login status        # expect exit 0 and output naming ChatGPT, not an API key
if ($LASTEXITCODE -ne 0) { throw "Codex not logged in with ChatGPT" }

# 4) Smoke test: empty temp dir, no shell tool, no web search, read-only, no approvals, nothing saved
$tmp = New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("codex-smoke-" + [guid]::NewGuid().ToString("N")))
codex exec `
  -c 'forced_login_method="chatgpt"' `
  -c 'approval_policy="never"' `
  -c 'features.shell_tool=false' `
  -c 'web_search="disabled"' `
  -c 'shell_environment_policy.inherit="none"' `
  -c 'history.persistence="none"' `
  -c 'analytics.enabled=false' `
  --ignore-user-config --ephemeral --skip-git-repo-check `
  --sandbox read-only -C $tmp.FullName `
  --json -o (Join-Path $tmp.FullName "last.txt") `
  "Reply with exactly the word OK and nothing else." | Tee-Object (Join-Path $tmp.FullName "events.jsonl")
"exit=$LASTEXITCODE"
Get-Content (Join-Path $tmp.FullName "last.txt")   # expect: OK

# 5) Evidence: keep events.jsonl and last.txt; confirm no API usage appears in the OpenAI API dashboard
#    and that ChatGPT Settings > Usage shows auto top-up OFF.
```

Notes on the sequence:
- `-c` values use TOML syntax inside single quotes so that PowerShell keeps the double quotes.
- `--ignore-user-config` skips `config.toml`. That is why `forced_login_method` is passed with `-c`, which also works around issue #46914.
- `-a never` is a global flag; `-c approval_policy="never"` is used instead to avoid argument-order doubts.
- What passing looks like: `login status` names ChatGPT, exit code 0, `last.txt` contains `OK`, the JSONL has `turn.completed` and no `error`, and no new API usage appears.
- If the sign-in shows anything about API keys or billing, stop and report it.

## 6. Verdict for WR-01.A6

| Question | Answer |
|---|---|
| Verified $0 subscription path on Windows? | **DOC_VERIFIED on paper, NOT_RUN on this PC.** Codex is included in all ChatGPT consumer plans, including Free. Native Windows is documented. No automatic paid fallback is documented. |
| Can API-key use be blocked? | Yes, by layering the four controls in the summary: never use API-key login, remove both key variables from the process, pass `-c forced_login_method="chatgpt"` every time, and gate each run on `codex login status`. Each control is DOC_VERIFIED or PUBLIC_OBSERVED. None has been tested here. |
| Residual risks | Credit auto top-up default (UNVERIFIED). Native sandbox on build 26340 (UNVERIFIED). Undocumented usage-limit exit code. Available model slugs per plan. Open config bug #46914. |

## Sources

| URL | Accessed | Supports |
|---|---|---|
| https://github.com/openai/codex | 2026-12-07 | Install commands, sign-in options, README plan list |
| https://api.github.com/repos/openai/codex (and /releases/latest) | 2026-12-07 | Stars 137,509 at 09:00:24Z; release rust-v0.174.0 of 2026-12-04 |
| https://registry.npmjs.org/@openai/codex/latest | 2026-12-07 | Package name, version 0.174.0, engines, win32 packages |
| https://github.com/openai/codex/blob/main/docs/install.md | 2026-12-07 | Older "Windows 11 via WSL2" text (conflict) |
| https://developers.openai.com/codex/cli (308 to https://learn.chatgpt.com/docs/codex/cli) | 2026-12-07 | Doc structure; codex exec pointer |
| https://learn.chatgpt.com/docs/auth | 2026-12-07 | Auth modes, credential store, forced login keys, device auth, logout |
| https://learn.chatgpt.com/docs/non-interactive-mode | 2026-12-07 | exec flags, read-only default, JSONL events, CODEX_API_KEY |
| https://learn.chatgpt.com/docs/developer-commands?surface=cli | 2026-12-07 | Flag reference, login subcommands |
| https://learn.chatgpt.com/docs/config-file/config-reference | 2026-12-07 | forced_login_method, approval_policy, sandbox_mode, shell_tool, web_search, shell_environment_policy, analytics, history |
| https://learn.chatgpt.com/docs/windows/windows-sandbox | 2026-12-07 | Native Windows, sandbox implementations, WSL optional |
| https://learn.chatgpt.com/docs/pricing | 2026-12-07 | Plans including Codex, limits, credits, API-key note |
| https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan | 2026-12-07 | Plans, limits, behavior at the limit |
| https://help.openai.com/en/articles/12642688-using-credits-for-flexible-usage-in-chatgpt-free-go-plus-pro-sora | 2026-12-07 | Credits, auto top-up mechanism |
| https://github.com/openai/codex/issues/3286 | 2026-12-07 | Explicit login since 0.35.0; preferred_auth_method removed |
| https://github.com/openai/codex/issues/15151 | 2026-12-07 | OPENAI_API_KEY handling, maintainer statement, user 401 reports |
| https://github.com/openai/codex/issues/46914 | 2026-12-07 | Open bug: config forced_login_method ignored, -c works |
| https://github.com/openai/codex/issues/38354 | 2026-12-07 (search result title only) | "You've hit your usage limit" text observed by users |
| https://github.com/zhupanov/larch/issues/3380 | 2026-12-07 (search snippet) | Third-party exit-code-7 observation (UNVERIFIED, not official) |
