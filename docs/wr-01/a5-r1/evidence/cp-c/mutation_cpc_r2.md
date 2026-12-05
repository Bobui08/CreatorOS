# A1-T22 mutation report

Generated 2026-12-05T17:27:18.114Z on win32 10.0.26340 / Node v24.15.0 / HEAD 54c85b128a3c.

Command: `node tests/mutation/run-mutations.ts --no-a0 --concurrency 2 --only M243,M244,M246`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 3 | 3 | 3 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M243 | cpc-inbox | publishing/src/a5/native/inbox.ts | owner command accepts agent junk into the pending quota (CP-C review P2-2) | KILLED | CP-C inbox: bounds, dedup and ledger select leaves junk untouched (no pending quota) and offerUnfinished re-offers an unfinished selected request (review P2-2) |
| M244 | cpc-inbox | publishing/src/a5/native/inbox.ts | an owner typo burns the binding request (CP-C review P2-2) | KILLED | CP-C inbox: bounds, dedup and ledger select leaves junk untouched (no pending quota) and offerUnfinished re-offers an unfinished selected request (review P2-2) |
| M246 | cpc-binding | publishing/src/release-approval.ts | playback record sealed under a rotated key blocks a new one for good (CP-C re-review P2-a) | KILLED | C11-C14 trusted CP-B binding C09/C11: after an approved key rotation the old binding no longer counts and the approval can be bound again (review P2-7) |
