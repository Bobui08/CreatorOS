# A1-T22 mutation report

Generated 2026-12-03T09:42:05.216Z on win32 10.0.26340 / Node v24.15.0 / HEAD b8beb4870963.

Command: `node tests/mutation/run-mutations.ts --no-a0 --report mutation_report_initial`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A1 (production guards) | 43 | 43 | 26 | 11 | 6 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M01 | scope-fk | storage/src/migrations.ts | composite FK jobs -> runs (workspace, channel, run) dropped | KILLED | A1-T05 isolation A1-T05-02 cross-channel reads/writes via the service are rejected; composite FKs reject cross-workspace rows |
| M02 | scope-fk | agents/src/router.ts | router accepts a task envelope whose (workspace, channel) differs from the job scope | INVALID | tests failed only with non-assertion errors (not counted as a kill): Error: promise resolved "{ status: 'SUCCEEDED', …(6) }" instead of rejecting / at _Assertion.__VITEST_REJECTS__ (file:///E:/Downloads/wr-studio/node_mo |
| M03 | scope-fk | core/src/queue.ts | getJob ignores the channel part of the scope | KILLED | A1-T05 isolation A1-T05-02 cross-channel reads/writes via the service are rejected; composite FKs reject cross-workspace rows |
| M04 | owner-auth | core/src/auth.ts | isOwner accepts a forged {kind:"owner"} object (minted-principal WeakSet check removed) | KILLED | A1-T06 approval and gate A1-T06-03 only a minted owner principal can approve; forged/other principals are rejected at the service |
| M05 | owner-auth | core/src/auth.ts | owner seal verify accepts any well-formed 64-hex seal | KILLED | A1-T06 approval and gate A1-T06-01 the gate passes only for the exact approved scope and blocks every listed violation |
| M06 | owner-auth | core/src/transfer.ts | importBundle no longer requires the owner | KILLED | A1-T14 backup / restore A1-T14-04 import requires the owner |
| M07 | owner-auth | agents/src/router.ts | resolvePermission (clear sticky PERMISSION_DENIED) no longer requires the owner | KILLED | A1-T09 router: providers, capability, circuits and owner controls A1-T09 resolvePermission: owner only; CONFLICT when the task is not waiting for a human |
| M08 | http-csrf-origin-host | server/src/http.ts | Host header (DNS-rebinding) check removed | INVALID | tests failed only with non-assertion errors (not counted as a kill): TypeError: Cannot read properties of undefined (reading 'code') / at C:/Users/quock/AppData/Local/Temp/wr-a1mut-M08-erXSzv/tests/integration/interfaces |
| M09 | http-csrf-origin-host | server/src/http.ts | Origin check on state-changing requests removed | INVALID | tests failed only with non-assertion errors (not counted as a kill): TypeError: Cannot read properties of undefined (reading 'code') / at C:/Users/quock/AppData/Local/Temp/wr-a1mut-M09-qxD6ke/tests/integration/interfaces |
| M10 | http-csrf-origin-host | server/src/http.ts | CSRF token presence checked but value not compared | INVALID | tests failed only with non-assertion errors (not counted as a kill): TypeError: Cannot read properties of undefined (reading 'code') / at C:/Users/quock/AppData/Local/Temp/wr-a1mut-M10-6KoLih/tests/integration/interfaces |
| M11 | http-csrf-origin-host | server/src/http.ts | expired owner sessions still accepted | SURVIVED | all 6 targeted tests passed |
| M12 | approval-gate | core/src/plans.ts | publishGate ignores a version-hash mismatch | KILLED | A1-T06 approval and gate A1-T06-01 the gate passes only for the exact approved scope and blocks every listed violation |
| M13 | approval-gate | core/src/plans.ts | approval stays valid after a new plan version supersedes the approved one | KILLED | A1-T06 approval and gate A1-T06-02 revoked approval and a new plan version (changed content) block the gate; re-approval required |
| M14 | approval-gate | core/src/plans.ts | revoked authorization still passes the gate | KILLED | A1-T06 approval and gate A1-T06-02 revoked approval and a new plan version (changed content) block the gate; re-approval required |
| M15 | approval-gate | core/src/plans.ts | approved plan digest not compared with the stored plan digest | SURVIVED | all 8 targeted tests passed |
| M16 | budget | core/src/budget.ts | $0 billing gate treats UNKNOWN billing as eligible | KILLED | A1-T09 router: A0 spike ports (C2-01..C2-30) A1-T09 C2-14 metered / unknown billing blocked at $0 -> BLOCKED COST_NOT_AUTHORIZED, nothing spawned |
| M17 | budget | core/src/budget.ts | reported cost > $0 is not recorded as a VIOLATION and does not halt dispatch | SURVIVED | all 42 targeted tests passed |
| M18 | budget | agents/src/router.ts | router keeps dispatching while the workspace is halted after a budget violation | SURVIVED | all 42 targeted tests passed |
| M19 | sticky-refusal | agents/src/router.ts | POLICY_REFUSAL falls through to the next provider | KILLED | A1-T09 router: A0 spike ports (C2-01..C2-30) A1-T09 C2-10 POLICY_REFUSAL stops; never routed to an alternate |
| M20 | sticky-refusal | agents/src/router.ts | crash-safe stickiness from durable attempt history removed (TERMINAL marker only) | INVALID | typecheck failed: packages/agents/src/router.ts(131,138): error TS18048: 'refusal' is possibly 'undefined'. / packages/agents/src/router.ts(132,46): error TS18048: 'refusal' is possibly 'undefined'. |
| M21 | sticky-refusal | agents/src/router.ts | owner can clear a POLICY_REFUSAL and re-route the same task | KILLED | A1-T09 router: A0 spike ports (C2-01..C2-30) A1-T09 C2-27 (F-01) refusal is sticky: re-routing later (new router, reopened DB) never dispatches to an alternate |
| M22 | retry-bound | core/src/queue.ts | claimNext no longer finalises exhausted (poison) jobs | INVALID | typecheck failed: packages/core/src/queue.ts(171,170): error TS18048: 'r' is possibly 'undefined'. / packages/core/src/queue.ts(171,186): error TS18048: 'r' is possibly 'undefined'. |
| M23 | retry-bound | core/src/queue.ts | expired lease on an exhausted job is not FAILED_FINAL | SURVIVED | all 8 targeted tests passed |
| M24 | retry-bound | core/src/queue.ts | completeJob lets an exhausted job go RETRYABLE | SURVIVED | all 8 targeted tests passed |
| M25 | retry-bound | agents/src/router.ts | router task maxAttempts budget removed | KILLED | A1-T09 router: A0 spike ports (C2-01..C2-30) A1-T09 C2-24 global maxAttempts bounds total work across providers |
| M26 | stale-fence | core/src/queue.ts | assertOwnership no longer compares the fence | SURVIVED | all 50 targeted tests passed |
| M27 | stale-fence | core/src/queue.ts | heartbeat extends the lease without the fence check | SURVIVED | all 8 targeted tests passed |
| M28 | path-containment | storage/src/paths.ts | isInsideReal always true (symlink/junction escape undetected) | KILLED | A1-T05 isolation A1-T05-04 path escape: traversal, absolute, ADS, reserved names, and a real Windows junction are rejected |
| M29 | path-containment | storage/src/paths.ts | ADS / drive syntax in a relative path accepted | KILLED | A1-T05 isolation A1-T05-04 path escape: traversal, absolute, ADS, reserved names, and a real Windows junction are rejected |
| M30 | path-containment | storage/src/paths.ts | resolveForWrite writes through an existing symlink/junction target | SURVIVED | all 51 targeted tests passed |
| M31 | path-containment | core/src/artifacts.ts | artifact read does not re-verify the hash (tampered artifact trusted) | KILLED | A1-T09 router: A0 spike ports (C2-01..C2-30) A1-T09 C2-21 tampered adopted artifact is not trusted on resume (redone, new artifact) |
| M32 | pre-call-intent | publishing/src/publisher.ts | UPLOAD_STARTED persisted without the marker before the SimPlatform call | KILLED | A1-T08 crash recovery with real process termination A1-T08 crash before-intent: worker killed, restart, reconcile; exactly one remote object; no blind replay |
| M33 | pre-call-intent | publishing/src/publisher.ts | no fence/ownership check immediately before the SimPlatform call | SURVIVED | all 27 targeted tests passed |
| M34 | pre-call-intent | publishing/src/publisher.ts | emergency stop not re-checked immediately before the SimPlatform call | SURVIVED | all 29 targeted tests passed |
| M35 | reconcile-hold | publishing/src/publisher.ts | ambiguous post-send timeout treated as a safe pre-send retry (not RECONCILE_REQUIRED) | KILLED | A1-T12 publish identity, idempotency guard and reconcile (SIMULATED platform) A1-T12-06 ambiguous outcome is held as RECONCILE_REQUIRED; a second execute makes no second call |
| M36 | reconcile-hold | publishing/src/publisher.ts | >1 marker matches no longer BLOCKED as duplicate | KILLED | A1-T12 publish identity, idempotency guard and reconcile (SIMULATED platform) A1-T12-08 reconcile with more than one marker match -> BLOCKED duplicate; nothing deleted |
| M37 | reconcile-hold | publishing/src/publisher.ts | zero matches -> safe retry immediately (no hold for the visibility window) | KILLED | A1-T12 publish identity, idempotency guard and reconcile (SIMULATED platform) A1-T12-09 reconcile with zero visible matches is HELD until the visibility window passes, then a safe retry |
| M38 | emergency-pause | core/src/host.ts | assertCanStartWork ignores the emergency stop | KILLED | A1-T13 schedule enforcement in the service A1-T13-11 global pause and emergency stop block claims (and new runs); resume restores claiming |
| M39 | emergency-pause | core/src/queue.ts | claimNext keeps claiming during an emergency stop | KILLED | A1-T13 schedule enforcement in the service A1-T13-11 global pause and emergency stop block claims (and new runs); resume restores claiming |
| M40 | host-transfer | core/src/transfer.ts | activateHost allowed with unresolved publish intents | KILLED | A1-T15 host transfer A1-T15-01 export with deactivateSource: source becomes DEACTIVATED and refuses new side-effecting work |
| M41 | host-transfer | core/src/transfer.ts | activateHost without proof of source deactivation or owner evidence | KILLED | A1-T15 host transfer A1-T15-03 source NOT deactivated (dual-activation risk): activation needs explicit owner evidence (>= 10 chars) |
| M42 | host-transfer | core/src/transfer.ts | imported host starts ACTIVE instead of IMPORTED_PENDING_RECONCILE | KILLED | A1-T14 backup / restore A1-T14-03 import into a fresh dir restores logical parity and starts paused + pending reconcile |
| M43 | host-transfer | core/src/transfer.ts | importBundle skips per-file size/hash validation | KILLED | A1-T14 backup / restore A1-T14-05 tampered artifact file is rejected |

> Note: this is the FIRST (pre-fix) run. It used an earlier harness revision: (a) its assertion detector did not yet recognise vitest `.rejects` failures ("promise resolved ... instead of rejecting"), so M02 was conservatively INVALID; (b) M20/M22 used `if (false)` replacements that failed the typecheck gate (INVALID) and were rewritten as type-safe never-true conditions; (c) M16-M18 did not yet target packages/agents/test/billing.test.ts; (d) gap tests were added to test files while this run was in progress. Authoritative results: mutation_report.json / .md (final run) and mutation_rerun_gaps.json (targeted rerun of every non-killed mutant).
