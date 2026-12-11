# A1-T22 mutation report

Generated 2026-12-10T11:55:29.695Z on win32 10.0.26340 / Node v24.15.0 / HEAD 3a7d0555ae00.

Command: `node tests/mutation/run-mutations.ts --only M478,M487,M488 --no-a0 --concurrency 2 --out docs/wr-01/a7/evidence/mutation-author-2`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 3 | 3 | 3 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M478 | a7-author | service/src/production-service.ts | a required proof picture that is not shown still renders | KILLED | A7 quality-first: Professional Mode authoring stage a required proof picture that is not really shown blocks before the render (PROOF_NOT_SHOWN) |
| M487 | a7-author | production/src/proof-probe.ts | an opaque overlay with pointer-events:none hides the proof unnoticed | KILLED | A7 quality-first: proof probe on a real page an opaque overlay that ignores the mouse, and a canvas drawn over the picture, still cover it |
| M488 | a7-author | production/src/proof-probe.ts | a canvas drawn over the proof is not counted as covering it | KILLED | A7 quality-first: proof probe on a real page an opaque overlay that ignores the mouse, and a canvas drawn over the picture, still cover it |
