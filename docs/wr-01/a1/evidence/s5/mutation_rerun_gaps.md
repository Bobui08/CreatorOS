# A1-T22 mutation report

Generated 2026-12-03T09:48:38.951Z on win32 10.0.26340 / Node v24.15.0 / HEAD b8beb4870963.

Command: `node tests/mutation/run-mutations.ts --no-a0 --only M02,M08,M09,M10,M11,M15,M17,M18,M20,M22,M23,M24,M26,M27,M30,M33,M34 --report mutation_rerun_gaps`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 17 | 17 | 17 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M02 | scope-fk | agents/src/router.ts | router accepts a task envelope whose (workspace, channel) differs from the job scope | KILLED | A1-T09 router: A0 spike ports (C2-01..C2-30) A1-T09 C2-23 invalid task envelopes rejected before dispatch |
| M08 | http-csrf-origin-host | server/src/http.ts | Host header (DNS-rebinding) check removed | KILLED | A1-T16 interfaces share one service; A1-T06 transport trust A1-T06-HTTP wrong login token, missing CSRF, wrong Origin, wrong Host (DNS rebinding) are all rejected |
| M09 | http-csrf-origin-host | server/src/http.ts | Origin check on state-changing requests removed | KILLED | A1-T16 interfaces share one service; A1-T06 transport trust A1-T06-HTTP wrong login token, missing CSRF, wrong Origin, wrong Host (DNS rebinding) are all rejected |
| M10 | http-csrf-origin-host | server/src/http.ts | CSRF token presence checked but value not compared | KILLED | A1-T16 interfaces share one service; A1-T06 transport trust A1-T06-HTTP wrong login token, missing CSRF, wrong Origin, wrong Host (DNS rebinding) are all rejected |
| M11 | http-csrf-origin-host | server/src/http.ts | expired owner sessions still accepted | KILLED | A1-T16 interfaces share one service; A1-T06 transport trust A1-T06-HTTP-expiry an expired owner session is rejected for reads and mutations (A1-T22 gap) |
| M15 | approval-gate | core/src/plans.ts | approved plan digest not compared with the stored plan digest | KILLED | A1-T06 approval and gate A1-T06-05 direct-DB threat model: the approved plan version rewritten under a genuine seal is caught by PLAN_DIGEST_MISMATCH (A1-T22 gap) |
| M17 | budget | core/src/budget.ts | reported cost > $0 is not recorded as a VIOLATION and does not halt dispatch | KILLED | A1-T11 billing / $0 guard A1-T11-02 a reported charge > $0 persists a VIOLATION + alert, halts dispatch, adopts nothing and never falls back or retries |
| M18 | budget | agents/src/router.ts | router keeps dispatching while the workspace is halted after a budget violation | KILLED | A1-T11 billing / $0 guard A1-T11-02 a reported charge > $0 persists a VIOLATION + alert, halts dispatch, adopts nothing and never falls back or retries |
| M20 | sticky-refusal | agents/src/router.ts | crash-safe stickiness from durable attempt history removed (TERMINAL marker only) | KILLED | A1-T09 router: A0 spike ports (C2-01..C2-30) A1-T09 C2-27 (F-01) refusal is sticky: re-routing later (new router, reopened DB) never dispatches to an alternate |
| M22 | retry-bound | core/src/queue.ts | claimNext no longer finalises exhausted (poison) jobs | KILLED | A1-T07 queue with real OS processes A1-T07-05 the claim path enforces the budget too: a queued job whose attempts already reached max_attempts is finalised, never claimed |
| M23 | retry-bound | core/src/queue.ts | expired lease on an exhausted job is not FAILED_FINAL | KILLED | A1-T07 queue with real OS processes A1-T07-03 lease expiry on the last allowed attempt: the recovery sweep itself finalises the job (FAILED_FINAL, not RETRYABLE) |
| M24 | retry-bound | core/src/queue.ts | completeJob lets an exhausted job go RETRYABLE | KILLED | A1-T07 queue with real OS processes A1-T07-04 completeJob(RETRYABLE) on the last allowed attempt returns and persists FAILED_FINAL |
| M26 | stale-fence | core/src/queue.ts | assertOwnership no longer compares the fence | KILLED | A1-T07 queue with real OS processes A1-T07-06 stale fence with the SAME worker id: after its lease expired and it re-claimed, the old attempt cannot complete or heartbeat |
| M27 | stale-fence | core/src/queue.ts | heartbeat extends the lease without the fence check | KILLED | A1-T07 queue with real OS processes A1-T07-06 stale fence with the SAME worker id: after its lease expired and it re-claimed, the old attempt cannot complete or heartbeat |
| M30 | path-containment | storage/src/paths.ts | resolveForWrite writes through an existing symlink/junction target | KILLED | A1-T05 isolation A1-T05-05 resolveForWrite refuses a write target that is itself a junction/link, even with a safe parent (A1-T22 gap) |
| M33 | pre-call-intent | publishing/src/publisher.ts | no fence/ownership check immediately before the SimPlatform call | KILLED | A1-T12 publish identity, idempotency guard and reconcile (SIMULATED platform) A1-T12-19 pre-call fence: a worker holding a stale fence cannot start an upload; no call, intent untouched (A1-T22 gap) |
| M34 | pre-call-intent | publishing/src/publisher.ts | emergency stop not re-checked immediately before the SimPlatform call | KILLED | A1-T12 publish identity, idempotency guard and reconcile (SIMULATED platform) A1-T12-20 pre-call emergency stop: a stop raised after the job was claimed prevents the upload call (A1-T22 gap) |
