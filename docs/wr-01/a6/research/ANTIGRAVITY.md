# WR-01.A6 research: Google Antigravity as the first ($0) fallback provider

Read on 2026-12-07. Nothing was installed, downloaded, signed in or run. All `antigravity.google/docs/*` pages were read through their `.md` variants (for example `/docs/cli/headless.md`); the HTML URL is cited.

Labels:
- **CONFIRMED**: stated on an official Google page (antigravity.google, developers.googleblog.com, developers.google.com, aistudio.google.com).
- **CONFIRMED (repo)**: the `google-antigravity` GitHub org, which the official download page links to. Release notes there are first-party, but they are not docs.
- **UNCLEAR**: official sources are silent, conflict, or only imply it.
- **NOT_FOUND**: no official statement found.
- **UNOFFICIAL (low confidence)**: forums, third-party blogs, user bug reports.

## Summary

- **Recommended route: the Antigravity CLI (`agy`) in headless mode** (`agy -p ... --output-format json --json-schema <file>`), signed in with the owner's **personal Google account on the free Individual plan**. Running unmodified `agy -p` from another program is explicitly permitted (FAQ, ToS section 6). CONFIRMED.
- **The Gemini CLI is no longer a $0 route.** Since 2026-06-18 it stopped serving personal accounts (free, AI Pro, Ultra) that sign in with Google. It remains available only through **paid** Gemini or Agent Platform API keys. CONFIRMED.
- **The cost stays $0 if four conditions hold:**
  - Stay on the free Individual plan.
  - Never choose "Pay As You Go" or Google Cloud at sign-in.
  - Keep `useG1Credits=false`.
  - Never set `modelProvider:"gemini"` or `GEMINI_API_KEY`.

  The free plan documents no paid overage. Credits are for Pro and Ultra only. CONFIRMED / UNCLEAR (a hard stop at the limit is implied, not stated).
- **Fit: CONDITIONAL.** Five gaps separate it from a drop-in replacement:
  - There is no "no tools" flag. Tools must be blocked with global deny rules in `~/.gemini/antigravity-cli/settings.json`.
  - Users report a print-mode hang in which the turn never completes, up to v1.4.10 on Windows 11 (UNOFFICIAL). The adapter's hard kill is mandatory.
  - The quota-exhaustion error format is undocumented.
  - Free-tier interactions may be used for product and model improvement and may be reviewed by humans.
  - The free quota is not given in numbers.

## 1. What Antigravity is today

| Item | Finding | Status | Source |
|---|---|---|---|
| Product family | Google's "agentic development platform". It includes the Antigravity App (desktop and web), the Antigravity CLI, a standalone IDE, IDE extensions, and a Python SDK. | CONFIRMED | https://antigravity.google/ |
| Versions on the download page | App **v2.38.0**; CLI **v1.5.16**; standalone IDE **v2.10.0**; SDK **v0.1.24**. | CONFIRMED | https://antigravity.google/download |
| Newer CLI on GitHub | The release list shows **v1.5.25** (2026-12-05), v1.5.24 (12-04) and v1.5.22 (12-02). The download page lags. | CONFIRMED (repo) | https://api.github.com/repos/google-antigravity/antigravity-cli/releases |
| App release date | App v2.38.0 is dated 2026-12-03. | CONFIRMED | https://antigravity.google/docs/changelog |
| Windows support | The App ships x64 and ARM64 `.exe` builds and needs "Windows 10 (64-bit) or later". The IDE ships x64 and ARM64 `.exe` builds. The CLI installs on Windows through PowerShell or CMD. | CONFIRMED | https://antigravity.google/download |
| CLI install, Windows PowerShell | `irm https://antigravity.google/cli/install.ps1 \| iex` | CONFIRMED | https://antigravity.google/download |
| CLI install, Windows CMD | `curl -fsSL https://antigravity.google/cli/install.cmd -o install.cmd && install.cmd && del install.cmd` | CONFIRMED | https://antigravity.google/download |
| Installer flags | `--skip-aliases` and `--skip-path` | CONFIRMED | https://antigravity.google/docs/install |
| Windows binary location | `%LOCALAPPDATA%\agy\bin`. Updates need write access to that folder. | CONFIRMED | https://antigravity.google/docs/cli/troubleshooting |
| Auto-update | A background self-updater runs. `AGY_CLI_DISABLE_AUTO_UPDATE=true` disables it, and `agy update` updates manually. Pinning a version at install is not documented. | CONFIRMED / NOT_FOUND (pinning) | https://antigravity.google/docs/cli/troubleshooting ; https://antigravity.google/docs/cli/reference |
| Relation to the Gemini CLI | The Antigravity CLI is the successor. It is written in Go and shares the Antigravity 2.0 harness. It has been available to everyone since 2026-05-19, without 1:1 parity at launch. | CONFIRMED | https://developers.googleblog.com/en/an-important-update-transitioning-gemini-cli-to-antigravity-cli/ ; https://antigravity.google/docs/cli/gcli-migration |

## 2. Headless / automation surface

| Item | Finding | Status | Source |
|---|---|---|---|
| Headless mode | `-p` / `--print` / `--prompt` runs one prompt and exits. The response goes to stdout; errors, progress and permission notices go to stderr. | CONFIRMED | https://antigravity.google/docs/cli/headless |
| Output format | `--output-format text\|json\|stream-json`. The `json` envelope has `conversation_id`, `status`, `response`, `error` (only on failure), `duration_seconds`, `num_turns`, `usage{input,output,thinking,cache_read,total}_tokens`. | CONFIRMED | same |
| Schema-enforced output | `--json-schema <schema string \| path to .json \| primitive type>`. The parsed object is in `structured_output`; `response` holds the same payload as a string. | CONFIRMED | same |
| Status and exit code | Exit `0` means success. Non-zero means the run produced no response; the reason is on stderr and in `status`/`error`. `status` is one of `SUCCESS, ERROR, CANCELED, INTERRUPTED, INVALID, WAITING, RUNNING`. An unknown `--model` exits `1` with no fallback. | CONFIRMED | same |
| Timeout | `--print-timeout` (default `0s`, meaning no limit). | CONFIRMED | same ; https://antigravity.google/docs/cli/reference |
| Other flags | `--model`, `--effort`, `--agent`, `--mode accept-edits\|auto\|plan`, `--sandbox`, `--dangerously-skip-permissions`, `--disable-slash-commands`, `--add-dir`, `--log-file`, `--input-format stream-json` (prompts as NDJSON on stdin). | CONFIRMED | https://antigravity.google/docs/cli/reference ; headless page |
| Quota from the command line | `agy usage` (v1.5.22+) has `--output-format` / `--json` and matches `agy -p "/usage"`. **The JSON shape is not documented.** | CONFIRMED (repo); UNCLEAR (shape) | GitHub releases v1.5.22 |
| Other surfaces | Python SDK (`google-antigravity/antigravity-sdk-python`; structured output, tools, policies); ACP (`/docs/cli/acp`); MCP client support. A REST API for consumer accounts: NOT_FOUND. | CONFIRMED / NOT_FOUND | https://antigravity.google/download ; https://antigravity.google/llms.txt |
| Gemini CLI as the headless path | **No longer for personal Google sign-in.** "On June 18, 2026, Gemini CLI and Gemini Code Assist IDE extensions will stop serving requests for Google AI Pro and Ultra" and for free individuals. The blog says "Gemini CLI will remain accessible via paid Gemini and Gemini Enterprise Agent Platform API keys." | CONFIRMED | Google Developers Blog, 2026-05-19 (URL above) ; https://developers.google.com/gemini-code-assist/docs/deprecations/code-assist-individuals |
| Known hang (#318) | `agy -p` can hang because the turn is never marked complete. Reported on Windows on 1.0.6. The issue was closed on 2026-09-03 as "obsolete", then users reported it again on 1.2.x (Linux) and **1.4.10 (Windows 11, 2026-10-29)**. | UNOFFICIAL (user reports in the official repo) | https://github.com/google-antigravity/antigravity-cli/issues/318 |

## 3. Authentication and cost

| Item | Finding | Status | Source |
|---|---|---|---|
| Sign-in | Browser OAuth with a Google account. The App, CLI and extensions share one sign-in. CLI credentials go to the OS keyring (**Windows Credential Manager**), and a saved profile signs in silently. `/logout` clears them. | CONFIRMED | https://antigravity.google/docs/install |
| Personal account | "Personal Google Accounts (such as @gmail.com addresses) can use Google Antigravity on any plan, including the free tier." Workspace plans do not include Antigravity plans. | CONFIRMED | https://antigravity.google/docs/faq ; https://antigravity.google/docs/plans |
| Headless auth | Sign in once in an interactive `agy` session. Unauthenticated `-p` runs without a TTY exit with "authentication required". A locked keyring gives `failed to retrieve token: secret keyring is locked`. | CONFIRMED | headless page ; troubleshooting page |
| Free plan | Individual, **$0/month**. "Baseline agent quota refreshed weekly", Gemini 4 Hydrogen. The CLI is included. **No numeric quota is published.** | CONFIRMED / NOT_FOUND (numbers) | https://antigravity.google/pricing ; https://antigravity.google/docs/plans |
| Pro and Ultra | 5-hour refresh plus weekly limits, with optional AI-credit overage. | CONFIRMED | same |
| At the limit, free plan | No overage or credit option is described for Free and Plus. Credits are tied to Pro and Ultra. That implies a hard stop until the weekly refresh, but it is **not stated outright**. | UNCLEAR | https://antigravity.google/docs/plans |
| Credits switch | `useG1Credits` uses credits once plan quota is exhausted. The reference gives **default `false`**; the credits page example shows `true`. Set it to `false` explicitly. It can also be turned off in `/config` ("Use AI Credits"). | CONFIRMED (key); UNCLEAR (default conflict) | https://antigravity.google/docs/cli/reference ; https://antigravity.google/docs/cli/credits |
| Pay As You Go | Opt-in only, chosen at sign-in under "Select billing model". It needs a Cloud project, an active Cloud Billing account and an IAM role. Avoid it. | CONFIRMED | https://antigravity.google/docs/pay-as-you-go |
| API key | Not required. The optional `modelProvider:"gemini"` plus `GEMINI_API_KEY` routes calls to the Gemini API ("Only setting a GEMINI_API_KEY environment variable on its own has no effect"). `AGY_ADC_AUTH`, `GOOGLE_CLOUD_*` and `GOOGLE_GEMINI_BASE_URL` change the route. **Exclude them all.** | CONFIRMED | https://antigravity.google/docs/install |
| Quota error text | Not documented. Release v1.5.25 notes a fix so that a rolling limit shows "5-hour usage limit reached" instead of being retried as transient. | NOT_FOUND (docs); CONFIRMED (repo note) | GitHub releases v1.5.25 |

## 4. Sandbox and permissions

| Item | Finding | Status | Source |
|---|---|---|---|
| Rules | `permissions.allow/ask/deny` of the form `action(target)`. Actions: `read_file`, `write_file`, `read_url`, `execute_url`, `download_url`, `command`, `unsandboxed`, `mcp`. Precedence: Deny > Ask > Allow. "Deny rules apply in every mode." | CONFIRMED | https://antigravity.google/docs/permissions ; reference page |
| Deny everything | No single catch-all exists. Deny `*` for each action instead. That this blocks every tool is an inference from the docs. | UNCLEAR | permissions page |
| Headless approvals | Approvals that cannot be obtained are **soft-denied**: the run continues, exits 0, and stderr names the tool. `-p` defaults to `auto` mode where available (v1.5.7+). Auto mode approves workspace edits and sandboxed commands, which is why the deny rules are needed. | CONFIRMED | headless page |
| Settings scope | Only the user-global `~/.gemini/antigravity-cli/settings.json` is documented. No per-run settings path or config-dir variable is documented. | CONFIRMED / NOT_FOUND | reference ; https://antigravity.google/docs/cli/using |
| Terminal sandbox on Windows | AppContainer. "Requires Windows 11 24H2 or later with the August 2026 update or later". Network is off by default inside it. Where it is unavailable, `--sandbox` has no effect. Build 26340 on this PC: UNCLEAR. | CONFIRMED / UNCLEAR | https://antigravity.google/docs/sandbox |
| Empty working directory | The `stream-json` `init` event reports `cwd`, so the working directory is likely the workspace. That a fresh empty directory needs no trust prompt in `-p` mode is **not documented**. | UNCLEAR | headless page ; reference (`trustedWorkspaces`) |
| User-level extras | MCP servers (`mcp_config.json`), hooks, plugins and skills may load from the user profile. No flag turns them off for one run (only `--disable-slash-commands`). | UNCLEAR | gcli-migration ; reference |
| Telemetry | Settings key: NOT_FOUND. "Enable Telemetry" in `/config` is saved with the account. | CONFIRMED | reference page |

## 5. Data and privacy (free tier)

| Item | Finding | Status | Source |
|---|---|---|---|
| Use of interactions | Google uses "Interactions" (user data, interaction data, metadata, feedback) to "evaluate, develop, and improve Google and Alphabet research, products, services" and related machine learning (ToS section 5). | CONFIRMED | https://antigravity.google/terms |
| Human review | Google employees and contractors may review Interactions. The terms advise not to submit confidential data. | CONFIRMED | same |
| Opt-out | A settings toggle exists; the FAQ says data collection can be opted out "from the Settings panel". With telemetry off, Google still uses data to provide the service and keep it safe. | CONFIRMED | same ; https://antigravity.google/docs/faq |
| Free vs paid | The terms do not separate free from paid individual tiers. Both fall under the Google Privacy Policy; business accounts fall under the Cloud Privacy Notice. No effective date is shown. | CONFIRMED / UNCLEAR | https://antigravity.google/privacy |
| Use from another tool | Permitted: "running the unmodified Antigravity CLI in headless mode (`agy -p`)", or calling it "as a tool or subagent from another harness". Forbidden: using its OAuth tokens in third-party software, a "raw model proxy for an external agent loop or inference backend", and pooling entitlements. | CONFIRMED | FAQ ; ToS section 6 |

## 6. Fit assessment and adapter design

**Verdict:** Antigravity CLI headless is the only feasible $0 Google route, and the fit is CONDITIONAL.

- **Drop-in?** No. Claude is run with tools off; here, tools exist and must be denied by global settings.
- **Allowed by the terms?** Yes. A single bounded, owner-approved call to the unmodified `agy -p` matches the permitted "headless mode" use. It is not a token-extracting proxy.
- **Gemini CLI `-p --output-format json`?** Rejected. Personal Google sign-in stopped on 2026-06-18, and API keys are the paid route.
- **Gemini API free-tier key** (`modelProvider:"gemini"`)? A possible $0 secondary route, but not recommended: it needs a new API key, and free-tier content is "used to improve our products" (https://aistudio.google.com/docs/pricing, CONFIRMED).

**Minimal safe adapter: `AgyHeadlessProvider` (proposal, not implemented)**

| Aspect | Design |
|---|---|
| argv (no shell, an array) | `agy.exe -p <prompt> --output-format json --json-schema <abs path to bundle.schema.json in the temp dir> --print-timeout 170s --disable-slash-commands --sandbox [--model <slug chosen by the owner from `agy models`>]` |
| Flags never to pass | `--dangerously-skip-permissions`, `--remote-agent`, `--remote-control`, `--add-dir`, `--continue`, `--conversation` |
| Long prompts | Windows limits a command line to about 32 K characters. If the digest is near that, use `--input-format stream-json --output-format stream-json` with the prompt as one NDJSON `user` event on stdin; close stdin after one `result` event. |
| cwd | A fresh empty `%TEMP%\wr-agy-<guid>`, holding only the schema file. Delete it afterwards. |
| Environment allowlist | `SystemRoot`, `WINDIR`, `SystemDrive`, `COMSPEC`, `PATHEXT`, `PATH` (only `%LOCALAPPDATA%\agy\bin` and `%SystemRoot%\System32`), `USERPROFILE`, `HOMEDRIVE`, `HOMEPATH`, `LOCALAPPDATA`, `APPDATA`, `TEMP`, `TMP`, plus `AGY_CLI_DISABLE_AUTO_UPDATE=true`. Add a proxy variable only if one is needed. |
| Environment denylist (assert absent) | `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_GEMINI_BASE_URL`, `AGY_ADC_AUTH`, `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CLOUD_PROJECT`, `GOOGLE_CLOUD_LOCATION`, `GOOGLE_CLOUD_QUOTA_PROJECT`, `GOOGLE_GENAI_USE_VERTEXAI`, `GOOGLE_GENAI_USE_ENTERPRISE`, and all `ANTHROPIC_*` / `OPENAI_*` / `CODEX_*` variables. |
| Settings preflight (read-only check) | Parse `settings.json` and require all of the following, or refuse to run (`PROVIDER_MISCONFIGURED`): `useG1Credits == false`, `modelProvider` empty, no `gcp` block, and `permissions.deny` containing `command(*)`, `unsandboxed(*)`, `read_file(*)`, `write_file(*)`, `read_url(*)`, `execute_url(*)`, `download_url(*)` and `mcp(*)`. |
| Timeout | `--print-timeout 170s` plus a hard kill of the **whole process tree** at 180 s (a Job Object or `taskkill /T /F`). This guards against the #318 hang. |
| Output cap | Read at most 64 KB of stdout (the envelope adds overhead) and 16 KB of stderr. Accept only exit 0 **and** `status=="SUCCESS"` **and** a present `structured_output`. Re-validate locally against the same schema. The re-serialized bundle must be at most **24 KB**. |
| Tool-use guard | Any stderr soft-deny or permission notice counts as `PROVIDER_POLICY_VIOLATION`; reject the result even when it is valid. |
| Consumed marker | Mark the single-use approval as consumed with an atomic exclusive create **before** spawning. Never re-spawn after failure; a retry needs a new owner approval. Never resume a conversation. |
| Quota detection | Preflight: `agy usage --json` (v1.5.22+); its shape is undocumented, so treat it as advisory and log it. After the run: `status=="ERROR"`, or a non-zero exit whose `error` or stderr matches `/usage limit\|quota\|limit reached\|RESOURCE_EXHAUSTED\|429/i`, is recorded as `PROVIDER_QUOTA_EXHAUSTED`. Then: no retry, no switch to another credential or billing path. Keep the raw envelope and stderr so the first real hit pins down the exact text. |
| Auth failure | stderr containing "authentication required" or "keyring" means `PROVIDER_UNAVAILABLE`. Never start a login from the adapter. |

**What the owner would have to approve** (each one exactly):
1. **Install** from the official source https://antigravity.google/download. In Windows PowerShell, first read the script: `irm https://antigravity.google/cli/install.ps1`. Then install: `irm https://antigravity.google/cli/install.ps1 | iex`. Check with `agy --version`; expect 1.5.16 or newer, ideally 1.5.25 or newer for the quota and print-mode fixes.
2. **Sign in once interactively:** run `agy`, then sign in in the browser with the **personal Google account**. Choose the personal free plan. **Do not** choose "Continue with Google Cloud" or "Pay As You Go". Accept the Antigravity Terms; that acceptance is the owner's own decision.
3. **Change settings** in `~/.gemini/antigravity-cli/settings.json`: `"useG1Credits": false`, the deny list above, and `"modelProvider": ""`. In `/config`, turn **Enable Telemetry** off. These are global, so they also restrict the owner's interactive `agy` use.
4. **Pick a model** from `agy models` (the free plan lists Gemini 4 Hydrogen; the exact slug is UNCLEAR).
5. **Run a smoke test** (owner-run). In an empty temp dir, run `agy -p "Return {\"ok\":true}" --output-format json --json-schema '{"type":"object","properties":{"ok":{"type":"boolean"}},"required":["ok"]}' --print-timeout 60s --sandbox`. Expect exit 0, `status` SUCCESS, `structured_output.ok == true`, and no soft-deny on stderr. Also confirm `agy usage --json` works, and whether a fresh directory triggers a trust prompt.

**Residual risks:**
- The free quota size is unpublished.
- The behavior at the free limit is implied, not stated.
- The print-mode hang (#318, UNOFFICIAL) may return.
- The terminal sandbox may not be available on build 26340.
- Deny rules are global and their completeness is an inference.
- Interactions may be used for training and human review.
- The ToS has no effective date, so it should be re-checked before go-live.

## Sources (all accessed 2026-12-07)

| URL | Supports |
|---|---|
| https://antigravity.google/ | Product family; free for individuals |
| https://antigravity.google/download | Versions, Windows builds, CLI install commands |
| https://antigravity.google/llms.txt | Docs index |
| https://antigravity.google/docs/cli/headless | `-p`, JSON envelope, `--json-schema`, status and exit codes, soft-deny, timeout |
| https://antigravity.google/docs/cli/reference | Flags; `useG1Credits`, `modelProvider`, `toolPermission`, `enableTerminalSandbox`; telemetry |
| https://antigravity.google/docs/cli/using | Settings file location |
| https://antigravity.google/docs/cli/modes | Execution modes |
| https://antigravity.google/docs/cli/credits | AI credits, Use AI Credits toggle |
| https://antigravity.google/docs/cli/commands/usage | `/usage` panel |
| https://antigravity.google/docs/cli/troubleshooting | Keyring errors, Windows binary path, auto-update variable |
| https://antigravity.google/docs/cli/gcli-migration | Gemini CLI to Antigravity CLI relationship |
| https://antigravity.google/docs/install | Sign-in, keyring, API key and ADC variables |
| https://antigravity.google/docs/plans | Plans, refresh windows, overage setting |
| https://antigravity.google/docs/pay-as-you-go | Opt-in Cloud billing |
| https://antigravity.google/docs/permissions | Rule syntax, actions, precedence |
| https://antigravity.google/docs/sandbox | Windows AppContainer sandbox and requirements |
| https://antigravity.google/docs/faq | Personal free tier; headless use permitted; third-party limits |
| https://antigravity.google/docs/changelog | App v2.38.0 dated 2026-12-03 |
| https://antigravity.google/pricing | Individual $0, weekly quota, models |
| https://antigravity.google/terms | Sections 5 and 6: data use, human review, acceptable use |
| https://antigravity.google/privacy | Privacy policies that apply per tier |
| https://developers.googleblog.com/en/an-important-update-transitioning-gemini-cli-to-antigravity-cli/ | 2026-05-19 transition; cutoff on 2026-06-18; paid API keys only |
| https://developers.google.com/gemini-code-assist/docs/deprecations/code-assist-individuals | Consumer Gemini CLI and Code Assist stopped on 2026-06-18 |
| https://aistudio.google.com/docs/pricing (redirect from ai.google.dev) | Gemini API free tier; free content used to improve products |
| https://api.github.com/repos/google-antigravity/antigravity-cli/releases | CLI v1.5.21 to v1.5.25 notes (`agy usage`, quota message) |
| https://github.com/google-antigravity/antigravity-cli/issues/318 | UNOFFICIAL: print-mode hang reports |
| https://discuss.ai.google.dev/t/is-external-orchestration-of-antigravity-cli-headless-mode-supported-with-account-based-usage/183051 | UNOFFICIAL, low confidence: forum thread. No reply shows a Google staff badge. Not relied on. |
