# A2-T23 optional canaries: discovery receipt and exact commands for owner approval

Discovery date: 2026-12-03. **Zero model calls were made.** Only `--version`/`--help` and PATH lookups ran. The full `claude --help` output is in `claude_help.txt`.

| Canary | Discovery | Status |
|---|---|---|
| S1 Claude | `claude` at `%USERPROFILE%\.local\bin\claude`, version 2.1.333 (Claude Code). The help lists `-p/--print`, `--output-format`, `--json-schema`, `--tools ""` (none), `--strict-mcp-config`, `--mcp-config`, `--setting-sources`, `--no-session-persistence`, `--max-budget-usd`, `--permission-mode`, `--model`. `--max-turns` is **not** listed in the help and is not used. | **BLOCKED_AWAITING_OWNER_APPROVAL.** Decision 1 requires the exact command to be approved before dispatch, and no approval was given during the run. |
| S2 agy | No `agy` on PATH. `%LOCALAPPDATA%\Programs\Antigravity IDE\bin\antigravity-ide(.cmd)` exists, but it is an editor launcher with no documented headless, no-tools, schema mode. It was not executed. | **BLOCKED.** No verified headless read-only CLI exists, and nothing was auto-installed. |
| S3 Codex | `codex` not on PATH, nor in global npm. | **NOT_INSTALLED.** Discovery only, per decision 1; nothing installed. |

## S1 exact command proposed for owner approval (one call, existing subscription, no tools)
Run it from an empty scratch directory with no repo files, credentials or `.env`:

```powershell
$d = New-Item -ItemType Directory -Force "$env:TEMP\wr-a2-canary-s1"; Set-Location $d
'{}' | Set-Content -Encoding ascii empty-mcp.json
claude -p "Return exactly the JSON object {\"ok\":true} and nothing else." --output-format json --json-schema '{\"type\":\"object\",\"properties\":{\"ok\":{\"const\":true}},\"required\":[\"ok\"],\"additionalProperties\":false}' --tools "" --strict-mcp-config --mcp-config empty-mcp.json --setting-sources "" --no-session-persistence --permission-mode default
```

Expected receipt: the exit code, the JSON `result`/`structured_output` validated against the schema, `duration_ms`, and the usage fields if present (or a null reason). No API key is used and `--bare` is not used.

Check what `--setting-sources ""` does in this version before you approve. If an empty value is refused, the safe alternative is to drop the flag. Then user hooks still load, and the receipt must say so.

Paid-credit fallback: under subscription login Claude Code does not bill API credits. If the account has API-key auth configured, **do not run**. Read-only `claude /status` is the owner's to check.

## S2
Not proposable. Install or identify a headless `agy` CLI first (owner action), then re-run discovery with `--help`.
