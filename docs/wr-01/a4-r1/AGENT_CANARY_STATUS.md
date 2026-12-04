# WR-01.A4.R1 — Agent canary status (CR-A4-01)

Date: 2026-12-04. Budget: $0 extra. No paid API, no credits, no automatic extra usage.

## Verdict flags

| Flag | Value | Why |
|---|---|---|
| LIVE_PROVIDER_VERIFIED | PARTIAL | The owner's manual A4 canary reached the provider (subscription auth, 38 output tokens) but ended `error_max_budget_usd`, so no usable output came back. |
| LIVE_CREATIVE_WORKFLOW_VERIFIED | NOT_VERIFIED | R1 canary 1 (owner-approved, digest `7733a301…`) was rejected by the CLI before any model call (see §1b). The corrected command (§3) needs a **new** owner approval. |
| LIVE_FAILOVER_VERIFIED | NO | Failover LIVE → FIXTURE is proven only with a fake `claude` executable (R1-T10/T11), not with the live provider. |
| A5_SECURITY_GATE | HOLD | unchanged |
| LIVE_PUBLISHING_READY | NO | unchanged |

## 1. Owner run from A4 (evidence)

`evidence/canary/owner_run_2026-12-04T0929_receipt.json`

- The owner ran it by hand in `lumreels` as the cwd, with the default Claude Code preamble.
- Result `error_max_budget_usd`: 38 output tokens and 213,291 cache-creation tokens. List price was $0.213, but the owner's subscription covered it; it is not API billing.
- **Lesson 1:** `--max-budget-usd` is checked only after the call, so it cannot stop an oversized first request.
- **Lesson 2:** the large context came from the default system prompt, the project's CLAUDE.md files, tools and MCP servers.
- **Lesson 3:** `--bare` would avoid that, but it needs an API key, which the budget does not allow.

## 1b. R1 canary 1 (owner-approved and owner-run, 2026-12-04 05:09Z)
Evidence: `evidence/canary/r1_canary1_receipt_2026-12-04T0509Z.json`.

- **Approval.** The owner ran the dry run, then `--approve 7733a301…202f --note "ok đồng ý"`. The single-use marker was written before the spawn, so that approval is now spent.
- **Result.** The CLI exited with code 1 after 2.97 s and printed no JSON envelope. The adapter recorded INVALID_OUTPUT and the bundle was not valid. There was **no model call**: no usage was reported and nothing was billed.
- **Cause (diagnosed with no cost).** The same argv was run with an empty HOME, so no credentials were available. The CLI printed `Error: --json-schema is not a valid JSON Schema: no schema with key or ref "https://json-schema.org/draft/2020-12/schema"`. zod emits a draft 2020-12 `$schema`, and the CLI's validator does not load that draft.
- **Fixes.**
  - The schema is now generated as `target: 'draft-7'`. With it, the no-credentials run passes validation and stops at "Not logged in", with cost 0.
  - The receipt now keeps a redacted `stderrTail`.
  - The dry run includes a zero-cost **argv preflight**: the exact argv is run with no credentials. `--approve` refuses to run, and does not consume the approval, if the preflight fails. This is tested with a fake CLI.
- **Gap this exposed.** The R1 tests used a fake CLI that does not validate `--json-schema`, so the bad schema was not caught. The preflight now covers that class of error on the real CLI before any approval is spent.

## 2. What R1 built (REUSE > EXTEND)

`packages/production/src/agent-claude-cli.ts` (`ClaudeCliCreativeAgent`) plugs into the existing `CreativeAgent` interface and the shared per-digest ledger (`planner_strategy_calls`). Nothing else changed in the dispatch model.

- **Exact-command approval.** The owner approves a digest computed over the resolved executable path *and its file sha256*, the full argv (brief, model, system prompt, schema, flags) and the timeout. Any change to these (including a different or updated `claude.exe`) produces a new digest, and the old approval no longer matches.
- **Single use, persistent.** Before the spawn the adapter creates `<digest>.consumed` exclusively (`wx`) in a marker dir outside the repo (`~/.wr-studio/claude-canary-consumed` for the canary). A crash, timeout, a second run of the script or a new process can never reuse the approval (review P0 fix; tests + mutants M171/M175). A failure after that point is recorded as TRANSIENT with a receipt, never as "refused before dispatch".
- **No second LIVE call per digest across runs.** The service skips a LIVE provider when the ledger already has a row for its key, so a retried job cannot make an automatic LIVE repair even if the marker were lost (review P1 fix; mutant M174).
- **No LIVE repair.** The service caps a LIVE provider at 1 call per digest. If the output is invalid, the remaining repair budget goes to the next (FIXTURE/structured) provider.
- **Billing gate.** `claude auth status` must report `claude.ai` + `firstParty` + a subscription. The call is refused if the environment has `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL`, or any Bedrock, Vertex or Foundry variable.
- **Scope.** The child process runs with:
  - `--tools ""`, `--strict-mcp-config` (no MCP servers), `--setting-sources project` (the cwd is empty, so no user/local settings, hooks, env blocks, apiKeyHelper or plugins are loaded), `--settings '{"disableAllHooks":true}'`, `--disable-slash-commands`, `--no-session-persistence` and `--max-turns 2` (room for the structured-output turn; with no tools nothing else can happen; still one process);
  - its own short `--system-prompt`, which replaces the default preamble;
  - a fresh empty temp cwd, so no project CLAUDE.md is picked up; it is deleted afterwards. **Not proven:** whether the user-level `~/.claude/CLAUDE.md` is still added as context. The receipt's input/cache-creation token counts will show it; the owner's A4 run loaded 213k cache tokens with the default setup;
  - a minimal env allowlist.
- **Limits.**
  - Input: 12,000 chars or fewer, and it must not start with `-`.
  - Output: 24,000 bytes or fewer, otherwise INVALID.
  - Timeout: 180 s, otherwise TRANSIENT, and the process tree is killed.
- **Receipt.** Records the input hash (never the text), output hash/bytes, exit code, outcome, usage tokens and list price with their cost basis, and the CLI subtype. No email address is stored.
- **Outcome mapping.**

  | CLI result | Outcome |
  |---|---|
  | refusal | POLICY_REFUSAL (sticky, no provider shopping) |
  | 429 / quota | QUOTA |
  | other errors | TRANSIENT |
  | schema-invalid output | INVALID_OUTPUT |

Tests:

- `packages/production/test/agent-claude-cli.test.ts`: 4 tests.
- `tests/integration/production.test.ts` "R1-T10/T11": 4 scenarios through the real service and ledger, using a fake `claude` executable.
- Mutants M167–M171: all KILLED.

## 3. Corrected command waiting for a new owner approval (canary 2)

Dry run (no call): `node scripts/r1-claude-canary.ts`. The plan is saved in `evidence/canary/canary_plan.json` and the exact brief in `evidence/canary/canary_brief.json`.

| Item | Value |
|---|---|
| Executable | `~/.local/bin/claude.exe`, Claude Code 2.1.333 |
| Model | `claude-sonnet-5-5` |
| Auth / billing | claude.ai, firstParty, team subscription (existing quota). No API key. No extra usage. |
| Tools | none (`--tools ""`, `--strict-mcp-config`, `--disable-slash-commands`) |
| cwd | a fresh empty temp dir, deleted afterwards |
| Input | 2,349 chars, sha256 `952e172780defb1e5827add4cfc8cb2dc874759e82cd8f69994e095b6ebc11fa`. Built only from the 7 V2 claims (with sourceIds), the 2 Microsoft Support source titles (no URLs), the allowed asset ids and the format. |
| Output | JSON matching `wr.creative-bundle/1` (`--json-schema`, draft-7), at most 24,000 bytes |
| Limits | 1 call, 0 repairs, at most 2 turns, 180 s, `--max-budget-usd 0.5` (post-hoc cap only) |
| **Approval digest** | **`1db28dced5ddd7ff5fab85c35c4458e626ecc4b4ca4f63fba21351a07d3c769c`** |

How the owner dispatches it:

- Use a normal PowerShell terminal, **not** from inside a Claude Code session. The Claude session sets `ANTHROPIC_BASE_URL`, and the gate correctly refuses that.
- First run the dry run and check it prints the same approval digest. If `claude.exe` has updated itself since 2026-12-04 the digest changes; then the new digest needs a new approval.
- Check `/usage` in `claude` before and after the call.

```
cd E:\Downloads\wr-studio
node scripts/r1-claude-canary.ts --approve 1db28dced5ddd7ff5fab85c35c4458e626ecc4b4ca4f63fba21351a07d3c769c --note "<owner approval wording>" --out E:\Downloads\wr-studio-a4-media\r1\canary2
```

The dry run must show `"argvPreflight": { "ok": true, ... }`. `--approve` refuses to dispatch, and does not consume the approval, if the preflight fails or the `--out` dir already holds a receipt.

If anything in the command changes (model, brief, schema, CLI path), the digest changes and the script refuses to dispatch. The output files are `canary_receipt.json`, and `canary_bundle.json` if the bundle is valid. The bundle is still checked by the normal VALIDATE stage; it is **not** published or rendered automatically.

## 4. Other agents (discovery only, no calls, no installs)

| Agent | Status | Basis |
|---|---|---|
| Claude Code CLI 2.1.333 | ADAPTER_READY, LIVE call waiting for approval | the local binary and `claude auth status` |
| Antigravity IDE 1.107.0 | NOT_SUITABLE_HEADLESS | `antigravity chat` only opens the GUI; the agent is internal to the IDE, with no documented headless, JSON-output or non-interactive mode |
| OpenAI Codex CLI | NOT_INSTALLED | not on PATH; installing it is out of scope |
| Gemini CLI | OUT_OF_SCOPE | present on the machine; not part of this task |
