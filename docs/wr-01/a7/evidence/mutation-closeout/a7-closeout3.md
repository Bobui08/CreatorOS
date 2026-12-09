# A1-T22 mutation report

Generated 2026-12-09T16:42:37.719Z on win32 10.0.26340 / Node v24.15.0 / HEAD 404d85004bf5.

Command: `node tests/mutation/run-mutations.ts --only M445,M455,M456,M457 --no-a0 --concurrency 2 --out .tmp/a7-01b/mut-closeout3 --report a7-closeout3`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 4 | 4 | 3 | 0 | 1 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M445 | a7-closeout | publishing/src/a5/native/slot-release.ts | review #8: an existing public date without its readback basis is promoted to a trusted one | KILLED | A7 S5 plan-slot dispatcher (publisher DB, fixture remote) F06 public date only from a read-only readback that saw `public`; F04 safe, identity-checked record replacement |
| M455 | a7-closeout | core/src/fs-atomic.ts | recommended: a file replaced between the check and the read is followed (replacement race) | KILLED | readRegularFileBounded (closeout: outbox replacement race) a file replaced between the check and the read is refused, never followed |
| M456 | a7-closeout | core/src/fs-atomic.ts | recommended: a file grown past the cap after the check is read whole | KILLED | readRegularFileBounded (closeout: outbox replacement race) a file replaced between the check and the read is refused, never followed |
| M457 | a7-closeout | service/src/service.ts | the studio outbox reader follows links or reads oversize files again | INVALID | typecheck failed: packages/service/src/service.ts(535,16): error TS2322: Type '{ ok: true; text: string; }' is not assignable to type '{ ok: true; value: Record<string, unknown>; } / { ok: false; code: "MISSING" / "NOT_A |
