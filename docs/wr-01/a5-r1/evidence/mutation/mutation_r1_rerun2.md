# A1-T22 mutation report

Generated 2026-12-04T12:24:48.170Z on win32 10.0.26340 / Node v24.15.0 / HEAD 74ab5db380fc.

Command: `node tests/mutation/run-mutations.ts --only M223,M224,M230,M232 --no-a0 --concurrency 2 --timeout 300 --out docs/wr-01/a5-r1/evidence/mutation --report mutation_r1_rerun2`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 4 | 4 | 4 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M223 | a5r1-policy | publishing/src/a5/youtube.ts | paid placement declaration left unset (CR-A5-16) | KILLED | CR-A5-16 request policy and the strict live executor (injected fetch, no network) insert body: private, explicit paid-placement false, made-for-kids from the content |
| M224 | a5r1-policy | publishing/src/a5/youtube.ts | made-for-kids sent as a global literal (CR-A5-16) | KILLED | CR-A5-16 request policy and the strict live executor (injected fetch, no network) insert body: private, explicit paid-placement false, made-for-kids from the content |
| M230 | a5r1-handle | publishing/src/a5/youtube.ts | insert initiated without a verified upload handle (orphan session) (review P3) | KILLED | CR-A5-16 request policy and the strict live executor (injected fetch, no network) no upload handle: refused before the insert is initiated (no orphan session) |
| M232 | a5r1-rights | publishing/src/a5/rights.ts | rights binding echoes the request instead of the snapshot (review P2-10) | KILLED | CR-A5-13 rights bound to the A4 receipts, master and playback pending code/GSAP receipt -> UNKNOWN; revoked -> REVOKED; other master -> problem |
