# A1-T22 mutation report

Generated 2026-12-04T08:24:40.204Z on win32 10.0.26340 / Node v24.15.0 / HEAD b57f1325c750.

Command: `node tests/mutation/run-mutations.ts --only M190,M202,M205,M206 --no-a0 --concurrency 2 --out docs/wr-01/a5/evidence/mutation --report round2b_a5_mutation_report`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 4 | 4 | 3 | 1 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M190 | a5-ambiguity | publishing/src/publisher.ts | platform without marker search concludes SAFE_TO_RETRY (blind retry) (A5) | KILLED | A5 review fixes and mutation gaps (round 2) M190: ambiguous without an id on a platform without marker search stays HELD forever (no blind retry) |
| M202 | a5-duplicate | service/src/workflow.ts | A1 publish job dispatches an A5-owned intent (review P1-2) (A5) | SURVIVED | all 23 targeted tests passed |
| M205 | a5-credential | publishing/src/a5/youtube.ts | bytes and credential sent to an untrusted session host (review P2-5) (A5) | KILLED | A5 YouTube adapter review P2-5: a session URI on any other host never receives the bytes or the credential |
| M206 | a5-approval | publishing/src/dispatch.ts | blocked prepare still consumes the approval (review P3) (A5) | KILLED | A5 review fixes and mutation gaps (round 2) review P3: a BLOCKED prepare never consumes the approval |
