# A1-T22 mutation report

Generated 2026-12-10T16:56:54.397Z on win32 10.0.26340 / Node v24.15.0 / HEAD 3a7d0555ae00.

Command: `node tests/mutation/run-mutations.ts --only M493 --no-a0 --out docs/wr-01/a7/evidence/mutation-author-5`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 1 | 1 | 1 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M493 | a7-author | service/src/production-service.ts | a spent approval starts a new session when there is no checkpoint | KILLED | A7 quality-first: Professional Mode authoring stage an approved session authors on the measured timeline; its page is re-checked, the proof is measured, evidence is kept; the approval is single-use |
