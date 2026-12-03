# WR-01.A1 — Runbook (Windows, verified) 

Everything runs locally in **SIMULATION MODE**. Nothing starts with the OS; there is no scheduler. Live publishing and live agents are disabled in code (`LIVE_DISABLED`).

## Prerequisites
- Node **24.15.0** (`.nvmrc`), pnpm **10.17.1** (`corepack enable` or a local pnpm). No global packages are required.
- Microsoft Edge (only for the Playwright E2E suite; no browser download).
- Data lives in `.wr-data/` at the repo root by default (git-ignored). Override with `--data <dir>` or `WR_DATA_DIR`. Keep it on a local disk (UNC / cloud-sync folders are refused).

## Clean install and checks
```powershell
cd E:\Downloads\wr-studio
pnpm install --frozen-lockfile
pnpm verify            # lint + typecheck + unit/integration tests + dashboard build
pnpm wr doctor         # environment + safety checks
```

## Start / status / stop (manual only)
```powershell
pnpm build:dashboard
pnpm wr start          # background server + embedded worker on http://127.0.0.1:4410
pnpm wr status
pnpm wr stop
```
`wr start` prints the URL and the path of the per-start login token (`.wr-data\run\login.token`). Open http://127.0.0.1:4410 and paste the token. The token changes on every start. `--foreground` keeps the server in the terminal; `--no-worker` starts without the embedded worker (run `pnpm wr worker` separately).

## Typical simulated flow (CLI)
```powershell
pnpm wr channel create-sample                                   # Work Rewired fixture channel (UNVERIFIED accounts)
pnpm wr channel create --file my-channel.json                   # any second channel, no code change
pnpm wr plan propose work-rewired plan-dec --fixture --start 2026-12-08 --days 7
pnpm wr plan show work-rewired plan-dec
pnpm wr plan approve work-rewired plan-dec 1                    # owner only (key file)
pnpm wr run work-rewired plan-dec --simulate
pnpm wr jobs list work-rewired
pnpm wr publish intents work-rewired
pnpm wr publish reconcile work-rewired <intentId>               # fixture only
```
Add `--json` for machine-readable output. Exit codes: 0 ok, 2 validation/usage, 3 not found, 4 forbidden/blocked (FORBIDDEN, LIVE_DISABLED, GATE_BLOCKED, APPROVAL_REQUIRED, EMERGENCY_STOP, PAUSED, COST_NOT_AUTHORIZED, SCOPE_VIOLATION), 1 other.

## Manual operations
| Need | Command |
|---|---|
| Pause / resume all work | `pnpm wr pause` / `pnpm wr resume` |
| Kill switch (persisted) | `pnpm wr emergency-stop --reason "…"` → lists remote (simulated) schedules that could still go live; `pnpm wr emergency-clear` (owner) |
| Pause one channel | `pnpm wr channel pause <ch>` / `unpause <ch>` |
| Job controls | `pnpm wr jobs pause|resume|retry|cancel|resolve-permission|mark-manual-done <ch> <jobId>` |
| Agent health | `pnpm wr agent status [--discover]` (discovery runs `--version` only) |
| Audit / budget | `pnpm wr audit --limit 50` / `pnpm wr budget` |

## MCP (stdio, least privilege)
Register in an MCP client as a stdio server: command `node`, args `["E:/Downloads/wr-studio/apps/mcp/src/main.ts", "--data", "E:/Downloads/wr-studio/.wr-data"]`. Tools: `channels.list`, `plan.propose`, `research.propose`, `production.request_simulation`, `jobs.status`. It cannot approve, publish, reconcile, activate, read secrets or change budgets.

## Backup, export / import, host transfer
```powershell
pnpm wr pause
pnpm wr export D:\wr-backup\2026-12-07 [--deactivate-source]   # online backup + manifest + hashes; refuses an existing destination
pnpm wr import D:\wr-backup\2026-12-07 E:\wr-data-new           # fresh dir only; lands IMPORTED_PENDING_RECONCILE + paused
pnpm wr --data E:\wr-data-new publish intents <ch>               # reconcile every held intent first
pnpm wr --data E:\wr-data-new activate --evidence "old laptop wiped and powered off"
pnpm wr --data E:\wr-data-new resume
# Re-approve on the new host (the owner key is a secret and is NOT in the bundle, so imported approvals do not verify):
pnpm wr --data E:\wr-data-new plan revoke <ch> <authId>          # authId shown by the calendar / Review page
pnpm wr --data E:\wr-data-new plan approve <ch> <planId> <version>
```
Activation is refused while intents are unresolved, and needs owner evidence (≥ 10 chars) when the source was not deactivated in the bundle. Never copy `wr.db`/`-wal` files by hand. Secrets are never exported; reconnect them per machine (A5).

After import, every approval shows **REAPPROVAL_REQUIRED (SEAL_INVALID)** in the calendar and `wr run` refuses with `APPROVAL_REQUIRED … SEAL_INVALID`: nothing can publish on an approval made by another host's key. Revoke and approve again (above). Runs started on the old host keep their old authorization id; start a new run after re-approval. `wr import` must target a path that does not exist yet (or is empty); it does not create `owner.key` there (the first `wr` command that opens the new dir creates a fresh key).

`--deactivate-source` deactivates the source at the start of the export (so no publish can be claimed while the backup runs, even if someone resumes mid-export) and restores the previous state if the export fails; a failed export leaves the source as it was.

## Held publishes (reconcile)
- A publish job whose worker died is held `RECONCILE_REQUIRED` (also on its last attempt) and cannot be cancelled; resolve it with `wr publish reconcile <ch> <intentId>`.
- Reconcile is **held** (`LIVE_LEASE`) while another worker still holds an unexpired lease on that destination's publish job (a crashed worker's lease must expire first; default lease 30 s).
- The worker re-runs the reconcile pass at startup and then every 60 s.
- A gate refusal (emergency stop, frequency, revoked/expired approval…) blocks only the job; the destination stays `LOCAL_QUEUED` with the gate reason, and `jobs retry` re-evaluates the gate once the cause is gone. A refusal that needs a new approval needs a new run.
- A platform `AUTH_REQUIRED` refusal (simulated) blocks that destination; the core allows an owner re-gate of it (service `regate`), but in A1 re-gate is **not exposed** in the CLI, HTTP API or dashboard (account connection itself is A5); in A1 such a destination is recovered by planning a new slot. Other BLOCKED destinations that carry a publish marker (e.g. `DUPLICATE_REMOTE_OBJECTS`) cannot be re-gated: the owner decides on the remote side first.
- A cancel requested while a job is held ends as `CANCELLED` once reconcile proves no remote object exists; a held job whose destination is already BLOCKED / MISSED_SCHEDULE is moved to `BLOCKED` with that reason by the reconcile pass.

## Migration / rollback / restore
- Migrations run forward-only on open with checksums. A DB newer than the build is refused (`SCHEMA_TOO_NEW`) — upgrade the code, do not downgrade the DB.
- A failing migration rolls back and leaves the previous DB intact.
- Rollback = restore an export bundle into a fresh dir with `wr import`, reconcile, activate.

## Tests and evidence
```powershell
pnpm test              # vitest (unit + integration)
pnpm test:stress       # 3 seeds -> docs/wr-01/a1/evidence/s5/stress_*.json
pnpm test:mutation     # -> docs/wr-01/a1/evidence/s5/mutation_report.json
pnpm test:e2e          # Playwright + Edge against a real server on a temp data dir
pnpm test:a0           # A0 spike suite (historical, 45 tests)
pnpm schemas:export    # JSON Schemas -> packages/contracts/schemas (use --check in CI)
```

## Troubleshooting
- `EADDRINUSE 4410`: another WR server is running → `pnpm wr status` / `pnpm wr stop`, or `netstat -ano | findstr :4410`.
- `ExperimentalWarning: SQLite`: expected with `node:sqlite` on Node 24 (ADR-A1-01).
- Login rejected: the token rotates on each start; reread `.wr-data\run\login.token`.
