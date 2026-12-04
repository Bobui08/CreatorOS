# WR-01.A5 — QA and independent review

Everything below ran locally on Windows 11 (Node 24.15) against FIXTURE transports. Nothing was sent to any platform, and
nothing was paid.

## 1. Tests added in A5

| File | Tests | Covers |
|---|---|---|
| `packages/publishing/test/a5-metadata.test.ts` | 23 | S2 manifest, determinism, disclosure/affiliate/claims/URL/keyword guards, schedule windows (T11, T12, T22) |
| `packages/publishing/test/a5-adapters.test.ts` | 32 | YouTube/Facebook/TikTok adapters with fixture transport: prepare, happy path, status mapping, ambiguity, identity, untrusted session host, no network imports (T14, T15, T16, T19) |
| `packages/publishing/test/a5-manual-export.test.ts` | 5 | TikTok manual package, checksums, refusals (T16) |
| `packages/publishing/test/a5-security.test.ts` | 23 | Owner-only approval, seal, replay, expiry, revoke, edits, kill switch, spool/junction/TOCTOU, credential binding, identity, live gate, A1 state machine, review fixes (T04–T06, T08–T10, T18–T21, T23) |
| `packages/publishing/test/a5-demo.test.ts` | 1 | Two-channel fixture demo with restart (T17, T18, T20, T24) |
| `tests/integration/publishing-a5-interfaces.test.ts` | 5 | Service, CLI and MCP parity, HTTP auth/CSRF/Origin, approve and export validation, policy re-set (T04, T07, T25) |
| `tests/e2e/publishing.spec.ts` | 1 × 2 projects | Dashboard Publishing view on desktop and mobile: flags, exact SHA, keyboard revoke, no horizontal scroll (T25) |
| `tests/stress/publishing-a5-stress.ts` | 3 seeds | 125 publish jobs per seed, 30 competing claimers, faults, stale fences, restart, reconcile (T18, T26) |

Regression results (pnpm verify, A0, full E2E) are in §5.

## 2. Stress (T18/T26)

`node tests/stress/publishing-a5-stress.ts --seeds 11,23,37`. Each seed ran 10 processes × 3 claimers, 125 publish jobs, seeded transport faults, a stale-fence ghost writer, a mid-run restart, and retry and reconcile passes.

| Seed | Jobs | Claims / claimers | Violations | Notes |
|---|---|---|---|---|
| 11 | 125 | 125 / 30 | 0 | 32 stale attempts refused; 27 reconciles VERIFIED; 18 retries VERIFIED; 5 quota BLOCKED; final re-dispatch ALREADY_VERIFIED ×95 |
| 23 | 125 | 125 / 30 | 0 | PASS |
| 37 | 125 | 125 / 30 | 0 | PASS |

The invariants checked include: at most one remote object per intent, no upload by a stale fence, no double claim, every
remote object adopted by its intent, and no token in the DB or logs. The stress was run twice. The first run was before the review fixes; the second, **final** run (after the fixes) is the one stored in `evidence/stress/summary.json` (from `.tmp/runs/a5-publishing-stress-20261204T083141Z-45004`). Both passed 3/3 with 0 violations. Seeds 11, 23 and 37 refused 32 stale attempts each. Remote objects per channel: YouTube 20–24 and Facebook 25 (one object per intent).

## 3. Targeted mutation (T26)

Runner: `tests/mutation/run-mutations.ts` (each mutant is applied to an isolated copy and runs its targeted vitest files; a
mutant counts as KILLED only when a test *assertion* fails. INVALID or equivalent mutants are never counted as killed).

### Round 1 (before the review fixes): `evidence/mutation/round1_a5_mutation_report.*`

22 mutants (M178–M199): **16 killed, 5 survived, 1 invalid**.

| Survivor | Guard | Why it survived | Action |
|---|---|---|---|
| M182 | Gate refuses a LIVE-mode approval | Approvals can only be minted in FIXTURE mode, so no test produced a LIVE approval to reach the gate | Test added: the pure `liveGateProblems` with a LIVE scope |
| M188 | Spool ancestor-junction check | The junction test pointed *outside* the root, so the outside-root check caught it first | Test added: a junction inside the root |
| M189 | Spool re-hash at upload time | The only tamper test changed the file before the gate (and the gate's `refFor` caught it) | Test added: tamper between the gate and the upload (during identity readback) |
| M190 | HELD when marker search is unsupported | No test reconciled an ambiguous outcome without an id on a platform without marker search | Test added: still HELD after 6 h |
| M194 | Rights digest drift | The test changed only the rights status | Test added: rights still CLEARED but with a different digest |
| M199 (invalid) | Emergency stop in the A5 gate | The A1 layer threw EMERGENCY_STOP (not an assertion), so a second guard masked it | The test now asserts the gate reason directly |

### Round 2 (after the review fixes and the test gaps): `evidence/mutation/a5_mutation_report.*`

29 mutants (M178–M206; M200–M206 guard the review fixes). Results: see §6. They are filled in from the report, not estimated.

## 4. Independent security review (T27)

A fresh subagent was given the file list and the security intentions, **not** our conclusions. It ran read-only, with no test runs.

**Result: no P0, 2 P1, 8 P2, 8 P3.** Disposition:

| Id | Finding | Disposition |
|---|---|---|
| P1-1 | A known remote id whose readback is missing fell through to marker search, then SAFE_TO_RETRY, then a re-upload (duplicate) | **FIXED**: `reconcileIntent` returns HELD `REMOTE_ID_KNOWN_BUT_NOT_READABLE`. Test plus mutant M200 |
| P1-2 | The A1 simulator reconcile and worker sweep could take over A5 intents and turn HELD into SAFE_TO_RETRY. The A1 publish job could dispatch an A5 intent | **FIXED**: `isA5Intent` (consume receipt); `svc.reconcile` returns HELD; `publishJob` returns BLOCKED; `SimPlatform.canSearchByMarker = true` is explicit, and the reconciler searches only when it is `=== true`. Test plus mutants M201 and M202 |
| P2-1 | The live gate trusted a self-declared `kind: 'fixture'` | **FIXED**: a WeakSet brand `isFixtureTransport`, checked at the gate and at upload. Test plus M203. (A subclass of FixtureTransport would still pass, so this must be reviewed again when the live transport is written.) |
| P2-2 | Approve ignored manifest problems and the scope-vs-manifest consistency | **FIXED at approve** (`assertApprovable`). Test plus M204. Re-running `validateManifest` at dispatch: **LIMITATION** (dispatch is not wired to any entry point in A5) |
| P2-3 | Re-setting an earlier policy was silently ignored | **FIXED**: every set is a new row. Test added |
| P2-4 | The Facebook identity readback compared a value with itself | **FIXED**: `GET /{v}/me` with the page token. The endpoint level is UNKNOWN until a live check |
| P2-5 | The YouTube session URI host was not checked before the PUT | **FIXED**: only the googleapis.com upload endpoint with `upload_id` is accepted. Test plus M205 |
| P2-6 | Rights, account and approval are caller-supplied objects | **LIMITATION**: dispatch has no production entry point in A5. The live task must load them from storage by id |
| P2-7 | The bytes are re-hashed but the transport re-opens the path | **LIMITATION**: the live transport must stream from the verified handle and hash while sending |
| P2-8 | Manual export skipped policy validation | **FIXED**: export requires zero problems under the current policy. Test added |
| P3 | Approval consumed on a BLOCKED prepare | **FIXED**. Test plus M206 |
| P3 | Millisecond schedules always mismatched | **FIXED**: compared as instants (`Date.parse`) |
| P3 | Facebook null schedule and lead time not checked at approve | **FIXED**: a null schedule is refused, and `scheduleProblems` is enforced at approve |
| P3 | Pause/revoke not re-checked inside the A1 transaction; the marker probe spends quota; unbounded proposals; the queue display fallback; readback state mislabels (all fail safe) | **LIMITATION / DEFERRED** to the live-publisher task. Listed in A5_HANDOFF |

Re-review: see §7.

## 5. Regression (final code, after the review fixes)

| Suite | Command | Result |
|---|---|---|
| Lint | `pnpm lint` (inside verify) | OK: 10 rules, 126 files |
| Typecheck | `tsc -p tsconfig.json && tsc -p apps/dashboard/tsconfig.json` | OK |
| Schemas | `pnpm schemas:check` | 79 schemas in sync (11 new A5 schemas exported; no existing schema changed) |
| Unit + integration | `pnpm test` (inside `pnpm verify`) | **402/402 passed, 38 files** |
| Dashboard build | `pnpm build:dashboard` | OK |
| A0 spikes | `pnpm test:a0` | **45/45 passed** |
| E2E (desktop + mobile) | `pnpm test:e2e` | **42/42 passed**, including the Publishing view on both projects |
| A5 stress | `node tests/stress/publishing-a5-stress.ts --seeds 11,23,37` | **PASS 3/3**, 0 violations |
| A1 stress (existing) | `pnpm test:stress` | **PASS 3/3** (seeds 11, 23, 37: burst 40/40 by 6 processes; workflow 145 jobs, all SUCCEEDED) |

The first `pnpm verify` of this round failed, for two reasons:
- **Schema drift:** the new A5 schemas had not been exported. Fixed with `pnpm schemas:export`.
- **An old A3 MCP guard:** it forbade any tool name containing "publish". The guard was narrowed to the explicit `MCP_PUBLISHING_READ_PROPOSE` allowlist; approve, reject, revoke and snapshot stay forbidden for every tool.

The final `pnpm verify` above is the run after both fixes. That A3 guard change touched a test file only, after A0, E2E and stress had run, so they were not re-run.

## 6. Mutation round 2 results

| Run | Report | Selected | Killed | Survived | Invalid |
|---|---|---|---|---|---|
| Round 1 (before fixes) | `evidence/mutation/round1_a5_mutation_report.*` | 22 | 16 | 5 | 1 |
| Round 2 (after fixes) | `evidence/mutation/a5_mutation_report.*` | 29 | 25 | 1 (M202) | 3 (M190, M205, M206) |
| Round 2b (re-run of the 4) | `evidence/mutation/round2b_a5_mutation_report.*` | 4 | 3 (M190, M205, M206) | 1 (M202) | 0 |
| **Final, per mutant** | | **29** | **28** | **1** | **0** |

The final kill rate is 28/29. Invalid and equivalent mutants are never counted as killed. The round-2 invalids were fixed honestly, not reclassified:
- **M205 and M206:** the mutant text broke TypeScript narrowing (`if (false)`), so it would not compile. Each was rewritten as a semantically identical bypass that does compile (`session.length < 0 && …`, `… && Math.random() < 0`). Both are now killed.
- **M190:** under the mutant, the bridge's own marker search threw, which is a non-assertion failure. The test now requires an explicit `HELD`, and treats an exception as a failed assertion. Now killed.

**Remaining survivor, M202**: the `isA5Intent` guard in the A1 `publishJob`. No targeted test reaches it, because an A5 intent is created with an A5 metadata digest as its version hash, and A1's `upsertIntent` refuses it first with `VERSION_MISMATCH`, which is BLOCKED. The guard is defence in depth behind that check. It is reported as SURVIVED, not as equivalent and not as killed. It needs a dedicated A1-worker test once A5 intents share a run with A1 jobs (the live-dispatch task).

Guards covered (P0/P1 list from the prompt):
- **Approval bypass:** M178, M179, M180, M195, M196, M197, M204, M206.
- **Rights:** M193, M194.
- **Account binding:** M184, M185, M186.
- **Spool validation:** M187, M188, M189.
- **External ambiguity:** M190, M191, M200.
- **Duplicate dispatch:** M195, M201, M202.
- **Live enable gate:** M181, M182, M183, M203.
- **Others:** privacy readback M192, missed slot M198, kill switch M199, session host M205.

## 7. Re-review

The same reviewer was resumed with the list of fixes. It worked read-only and checked every fix against the code.

**Result: P1-1, P1-2, P2-1, P2-2, P2-3, P2-4, P2-5, P2-8 and the P3 consume fix are all FIXED. The fixes introduced no new P0, P1 or P2.**
None of the documented limitations blocks `A5_CORE = PASS_WITH_LIMITATIONS` while there is no production dispatch path
and no live transport.

New P3 notes from the re-review, and what was done with each:

| # | Note | Disposition |
|---|---|---|
| R1 | The fixture brand is inherited by subclasses, and by a FixtureRemote that does I/O | LIMITATION: only a developer could do this. The live-transport task must pin the prototype and freeze the instance |
| R2 | HELD (`REMOTE_ID_KNOWN_BUT_NOT_READABLE` / `MARKER_SEARCH_UNSUPPORTED`) has no owner way out | LIMITATION: fails safe. Owner-only "resolve held destination" command needed before live |
| R3 | The periodic `reconcilePending` audits a HELD row per A5 intent per tick | See §9 |
| R4 | The A1 publish job's MISSED_SCHEDULE and TikTok branches run before the A5 check (they block or hand off manually, never upload) | See §9 |
| R5 | A race between the A1 and A5 dispatchers can strand an intent HELD. No duplicate results | LIMITATION: it disappears once A5 has its own job kind or worker, which is the live task |
| R6 | The `assertApprovable` checks live in the service, not in the exported sealing function `approveRelease` | LIMITATION: only the service mints approvals in A5 |
| R7 | Timezone, Facebook pageId and account external id are not compared at approve (dispatch catches the pageId and external id) | LIMITATION |
| R8 | An untrusted session host is reported as AMBIGUOUS, where BLOCKED would be more precise | Kept: fails safe (reconcile never re-uploads) |

**Hard preconditions** recorded for later phases:
1. Before `dispatchA5` is wired to any worker, CLI, HTTP or MCP entry point: the gate must load approval, rights and account from storage by id (P2-6), and must re-run `validateManifest` at dispatch.
2. Before any live transport: stream the bytes from the verified handle and hash while sending (P2-7), pin the transport brand (R1), and add the owner resolve command (R2).

## 8. Evidence index

See `SHA256SUMS` (every file under `docs/wr-01/a5/` except itself).
