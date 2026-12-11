# A1-T22 mutation report

Generated 2026-12-10T02:14:12.659Z on win32 10.0.26340 / Node v24.15.0 / HEAD 3a7d0555ae00.

Command: `node tests/mutation/run-mutations.ts --only M459,M460 --no-a0 --out .tmp/a7-01b/mut-closeout6 --report a7-closeout6`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 2 | 2 | 2 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M459 | a7-closeout | production/src/scene-shots.ts | B5: a code_swarm hero 0.1 s short is never lengthened (the gate blocks a fixable timing) | KILLED | A7 01b4 hero code_swarm: a 3D point swarm whose five on-screen lines are the code that runs B5: a code_swarm hero 0.1 s short takes the gap from the next shot of its beat when that shot keeps its minimum (recorded) |
| M460 | a7-closeout | production/src/scene-shots.ts | B5: the retime ignores the next shot's own minimum | KILLED | A7 01b4 hero code_swarm: a 3D point swarm whose five on-screen lines are the code that runs a code_swarm shot PLANNED shorter than its word needs fails the gate (re-review); the timing is read from heroes.js |
