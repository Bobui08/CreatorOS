# A1-T22 mutation report

Generated 2026-12-10T12:13:11.877Z on win32 10.0.26340 / Node v24.15.0 / HEAD 3a7d0555ae00.

Command: `node tests/mutation/run-mutations.ts --only M489 --no-a0 --out docs/wr-01/a7/evidence/mutation-author-3`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 1 | 1 | 1 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M489 | a7-author | service/src/production-service.ts | a page the SCRIPT agent wrote itself skips the authoring stage (one-shot again) | KILLED | A7 quality-first: Professional Mode authoring stage with an approved authoring session, a page the SCRIPT agent wrote itself is set aside: the authoring stage draws |
