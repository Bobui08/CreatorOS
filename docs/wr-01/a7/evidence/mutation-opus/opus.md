# A1-T22 mutation report

Generated 2026-12-10T02:45:49.929Z on win32 10.0.26340 / Node v24.15.0 / HEAD 3a7d0555ae00.

Command: `node tests/mutation/run-mutations.ts --only M461,M462,M463,M464,M465,M466,M467 --no-a0 --out .tmp/a7-01b/mut-opus --report opus`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 7 | 7 | 7 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M461 | a7-opus | production/src/agent-claude-cli.ts | the chosen effort is not passed to the CLI (and not bound in the digest) | KILLED | A7 live agents in the production queue A7 Opus experiment: the creative model and effort are allowlisted, in the argv, and change the approval digest |
| M462 | a7-opus | service/src/live-agents.ts | any model name is accepted for a production call | KILLED | A7 live agents in the production queue A7 Opus experiment: the creative model and effort are allowlisted, in the argv, and change the approval digest |
| M463 | a7-opus | service/src/live-agents.ts | Sonnet calls lose the tighter list-price cap | KILLED | A7 live agents in the production queue A7 Opus experiment: the creative model and effort are allowlisted, in the argv, and change the approval digest |
| M464 | a7-opus | production/src/agent-claude-cli.ts | the receipt no longer records which model actually served the call | KILLED | R1-T08 Claude CLI LIVE adapter: approval, billing and tool scope fail closed envelope mapping: refusal sticky, quota fails over, post-hoc budget error is TRANSIENT with usage kept |
| M465 | a7-opus | production/src/director-pack.ts | AUDIENCE_FIRST still teaches the engineering format note | KILLED | A7 P1 director pack A7 AUDIENCE_FIRST: the audience note replaces the format note and charts come before the particle heroes |
| M466 | a7-opus | production/src/scene-shots.ts | AUDIENCE_FIRST pictures stay capped at 860 px | KILLED | A7 step 8 fixes: what the feasibility render showed A7 AUDIENCE_FIRST: pictures use the whole stage and no sha256 is drawn on screen; the lineage keeps every hash |
| M467 | a7-opus | production/src/scene-shots.ts | AUDIENCE_FIRST still draws hashes on screen | KILLED | A7 step 8 fixes: what the feasibility render showed A7 AUDIENCE_FIRST: pictures use the whole stage and no sha256 is drawn on screen; the lineage keeps every hash |
