# A1-T22 mutation report

Generated 2026-12-09T17:36:59.758Z on win32 10.0.26340 / Node v24.15.0 / HEAD 3a7d0555ae00.

Command: `node tests/mutation/run-mutations.ts --only M458 --no-a0 --out .tmp/a7-01b/mut-closeout5 --report a7-closeout5`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 1 | 1 | 1 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M458 | a7-closeout | production/src/scene-shots.ts | B4 review item 5: the on-screen AI-ASSISTED tag disappears | KILLED | A7 step 8 fixes: what the feasibility render showed B4 review item 5: a video with narration keeps an AI-ASSISTED tag on screen the whole time; none without narration |
