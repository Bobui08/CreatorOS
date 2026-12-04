# A1-T22 mutation report

Generated 2026-12-04T08:21:27.501Z on win32 10.0.26340 / Node v24.15.0 / HEAD b57f1325c750.

Command: `node tests/mutation/run-mutations.ts --only M178,M179,M180,M181,M182,M183,M184,M185,M186,M187,M188,M189,M190,M191,M192,M193,M194,M195,M196,M197,M198,M199,M200,M201,M202,M203,M204,M205,M206 --no-a0 --concurrency 2 --out docs/wr-01/a5/evidence/mutation --report a5_mutation_report`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 29 | 29 | 25 | 1 | 3 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M178 | a5-approval | publishing/src/release-approval.ts | forged/unsealed release approval accepted (A5) | KILLED | A5-T04 only the owner can approve (API/CLI/MCP principals cannot mint approval) a row inserted straight into SQLite (no owner key) fails the seal check |
| M179 | a5-approval | publishing/src/release-approval.ts | approval replayed onto a second intent (gate) (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval an approval bound to one intent cannot be replayed onto another |
| M180 | a5-approval | publishing/src/release-approval.ts | revoked approval still dispatches (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval expiry and revocation block dispatch |
| M181 | a5-live | publishing/src/dispatch.ts | live transport passes the pre-dispatch gate (A5) | KILLED | A5 live gate (deny by default) live transport and the live flag can never pass |
| M182 | a5-live | publishing/src/dispatch.ts | LIVE-mode approval passes the gate (A5) | KILLED | A5 live gate (deny by default) live transport and the live flag can never pass |
| M183 | a5-live | publishing/src/release-approval.ts | owner can approve LIVE publishing in A5 (A5) | KILLED | A5-T04/T25 publishing interfaces CLI parity: policy, manifest, playback, approve, queue, dry-run (never dispatches), manual export, revoke |
| M184 | a5-account | publishing/src/dispatch.ts | token for a different channel/page passes identity readback (A5) | KILLED | A5-T08/T09/T10 credentials, account binding and channel isolation wrong external id (approved channel vs account) and wrong identity readback block before any write |
| M185 | a5-account | publishing/src/dispatch.ts | account external id not bound to the approval (A5) | KILLED | A5-T08/T09/T10 credentials, account binding and channel isolation wrong external id (approved channel vs account) and wrong identity readback block before any write |
| M186 | a5-account | publishing/src/dispatch.ts | credential ref of another channel/account accepted (A5) | KILLED | A5-T08/T09/T10 credentials, account binding and channel isolation credential ref must be bound to this ws/channel/platform/account and connected |
| M187 | a5-spool | publishing/src/spool.ts | spool bytes swapped after approval not detected (A5) | KILLED | A5-T06 immutable spool: hash, traversal and junction defence rejects wrong bytes, wrong size, outside-root and symlink/junction sources; re-verifies the copy |
| M188 | a5-spool | publishing/src/spool.ts | source path through an ancestor junction/symlink accepted (A5) | KILLED | A5-T06 immutable spool: hash, traversal and junction defence rejects wrong bytes, wrong size, outside-root and symlink/junction sources; re-verifies the copy |
| M189 | a5-spool | publishing/src/dispatch.ts | no re-hash of the spool copy right before upload (TOCTOU) (A5) | KILLED | A5 review fixes and mutation gaps (round 2) M189: spool swapped AFTER the gate but before the upload is caught by the re-hash at upload time |
| M190 | a5-ambiguity | publishing/src/publisher.ts | platform without marker search concludes SAFE_TO_RETRY (blind retry) (A5) | INVALID | tests failed only with non-assertion errors (not counted as a kill): AppError: marker search unsupported: stub / at AdapterBridge.searchByMarker (~/AppData/Local/Temp/wr-a1mut-M190-e75vJZ/packages/publishing |
| M191 | a5-ambiguity | publishing/src/publisher.ts | early remote id from an ambiguous upload dropped (A5) | KILLED | A5 fixture demo: 2 channels x (YouTube ok, Facebook ambiguous->reconciled, TikTok manual) + restart runs end to end with independent destination states and no duplicate remote objects |
| M192 | a5-privacy | publishing/src/dispatch.ts | public video before its scheduled instant adopted as verified (A5) | KILLED | A5 dispatch through the A1 state machine (stub adapter) privacy mismatch on readback is held, never adopted as success |
| M193 | a5-rights | publishing/src/dispatch.ts | uncleared/revoked rights dispatch (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval metadata edit, schedule edit, master change, rights revoke and wrong channel all block |
| M194 | a5-rights | publishing/src/dispatch.ts | rights changed since approval not detected (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval metadata edit, schedule edit, master change, rights revoke and wrong channel all block |
| M195 | a5-duplicate | publishing/src/release-approval.ts | concurrent consume binds one approval to two intents (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval an approval bound to one intent cannot be replayed onto another |
| M196 | a5-approval | publishing/src/release-approval.ts | release approval without human playback of the exact master (A5) | KILLED | A5-T04 only the owner can approve (API/CLI/MCP principals cannot mint approval) LIVE approvals are refused in A5; approval without human playback of THIS master is refused |
| M197 | a5-approval | publishing/src/release-approval.ts | non-owner principal approves a release (library level) (A5) | KILLED | A5-T04 only the owner can approve (API/CLI/MCP principals cannot mint approval) agent, MCP, worker and a forged {kind:owner} object are refused; nothing is stored |
| M198 | a5-schedule | publishing/src/dispatch.ts | missed slot dispatched without revalidation (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval expiry and revocation block dispatch |
| M199 | a5-host | publishing/src/dispatch.ts | A5 dispatch ignores emergency stop (A5) | KILLED | A5-T05 replay, expiry, revoke and edits invalidate the approval kill switch blocks new dispatch before any adapter call |
| M200 | a5-ambiguity | publishing/src/publisher.ts | known remote id that cannot be read back ends SAFE_TO_RETRY (review P1-1) (A5) | KILLED | A5 review fixes and mutation gaps (round 2) review P1-1: a known remote id that cannot be read back is HELD, never SAFE_TO_RETRY (no duplicate upload) |
| M201 | a5-duplicate | service/src/service.ts | A1 simulator reconcile takes over an A5 intent (review P1-2) (A5) | KILLED | A5 review fixes and mutation gaps (round 2) review P1-2: the A1 simulator reconcile and worker sweep never touch an A5-owned intent |
| M202 | a5-duplicate | service/src/workflow.ts | A1 publish job dispatches an A5-owned intent (review P1-2) (A5) | SURVIVED | all 23 targeted tests passed |
| M203 | a5-live | publishing/src/dispatch.ts | gate trusts a self-declared fixture kind (review P2-1) (A5) | KILLED | A5 live gate (deny by default) live transport and the live flag can never pass |
| M204 | a5-approval | service/src/publishing-a5-service.ts | owner approves a manifest with policy problems or a drifted scope (review P2-2) (A5) | KILLED | A5-T04/T25 publishing interfaces review P2-2/P2-3/P2-8: approve and manual export need a manifest that passes the CURRENT policy and a scope that matches it; re-set policy wins |
| M205 | a5-credential | publishing/src/a5/youtube.ts | bytes and credential sent to an untrusted session host (review P2-5) (A5) | INVALID | typecheck failed: packages/publishing/src/a5/youtube.ts(168,104): error TS2345: Argument of type 'string / undefined' is not assignable to parameter of type 'string'. / Type 'undefined' is not assignable to type 'string' |
| M206 | a5-approval | publishing/src/dispatch.ts | blocked prepare still consumes the approval (review P3) (A5) | INVALID | typecheck failed: packages/publishing/src/dispatch.ts(246,71): error TS2339: Property 'kind' does not exist on type 'PreparedPublish / { kind: "BLOCKED" / "MANUAL_REQUIRED" / "UNSUPPORTED"; reason: string; }'. / Property |
