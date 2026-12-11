# A1-T22 mutation report

Generated 2026-12-10T16:46:22.497Z on win32 10.0.26340 / Node v24.15.0 / HEAD 3a7d0555ae00.

Command: `node tests/mutation/run-mutations.ts --only M489,M490,M491,M492,M493 --no-a0 --out docs/wr-01/a7/evidence/mutation-author-4`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 5 | 5 | 4 | 1 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M489 | a7-author | service/src/production-service.ts | a page the SCRIPT agent wrote itself skips the authoring stage (one-shot again) | KILLED | A7 quality-first: Professional Mode authoring stage with an approved authoring session, a page the SCRIPT agent wrote itself is set aside: the authoring stage draws |
| M490 | a7-author | service/src/production-service.ts | any failed session counts as a checkpoint | KILLED | A7 quality-first: Professional Mode authoring stage a session stopped by its own limits (max turns) leaves a checkpoint: its last check-passing scene is used, re-checked and proof-measured |
| M491 | a7-author | service/src/production-service.ts | a resume ignores a changed narration | KILLED | A7 quality-first: Professional Mode authoring stage a retry resumes the checkpoint of the spent approval without a new call, only if the measured narration is the same |
| M492 | a7-author | service/src/production-service.ts | a resume takes another approval's checkpoint | KILLED | A7 quality-first: Professional Mode authoring stage a retry resumes the checkpoint of the spent approval without a new call, only if the measured narration is the same |
| M493 | a7-author | service/src/production-service.ts | a spent approval starts a new session when there is no checkpoint | SURVIVED | all 9 targeted tests passed |
