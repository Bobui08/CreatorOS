# A1-T22 mutation report

Generated 2026-12-09T16:43:50.968Z on win32 10.0.26340 / Node v24.15.0 / HEAD 404d85004bf5.

Command: `node tests/mutation/run-mutations.ts --only M457 --no-a0 --out .tmp/a7-01b/mut-closeout4 --report a7-closeout4`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 1 | 1 | 1 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M457 | a7-closeout | service/src/service.ts | the studio outbox reader drops its 64 KB cap | KILLED | A7-24 learning from real slot-mapped videos forged, duplicate, other-scope, symlinked or oversized records; no analytics: never a guess, never file content in a reason |
