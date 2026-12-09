# A1-T22 mutation report

Generated 2026-12-09T11:33:21.409Z on win32 10.0.26340 / Node v24.15.0 / HEAD 404d85004bf5.

Command: `node tests/mutation/run-mutations.ts --only M403,M407,M372,M373 --no-a0 --concurrency 1 --out docs/wr-01/a7/evidence/mutation-final-rerun --report a7-final-rerun`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 4 | 4 | 4 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M372 | a7-stdin | production/src/agent-claude-cli.ts | the approved digest does not bind the stdin input (approval reusable for another script input) | KILLED | R1-T08 Claude CLI LIVE adapter: approval, billing and tool scope fail closed gates: missing/mismatched approval, API key env, non-subscription auth, unknown auth, oversize input, long timeout, option-like input |
| M373 | a7-stdin | production/src/proc.ts | the prompt is not written to the CLI's stdin | KILLED | R1-T08 Claude CLI LIVE adapter: approval, billing and tool scope fail closed refused calls never spawn; an approved call runs once in a fresh empty dir with an allowlisted env and empty tools |
| M403 | a7-review | service/src/service.ts | null / non-object JSON crashes the grant view (HTTP 500; review #5) | KILLED | A7-21 / S11 YouTube grant state for the dashboard (non-secret, read-only) whitelisted fields only, Testing-status expiry from connectedAt, missing file is NOT_REPORTED (never "connected") |
| M407 | a7-review | publishing/src/a5/native/slot-release.ts | the slot record is written for an unverified (failed or processing) upload (review #10) | KILLED | A7 S5 plan-slot dispatcher (publisher DB, fixture remote) bound slot -> owner phrase -> ONE private upload via the general dispatcher, read back; never twice; global flag stays false |
