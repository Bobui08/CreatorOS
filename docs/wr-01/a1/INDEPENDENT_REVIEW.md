# WR-01.A1 — Independent review (S6, round 1)

- **Reviewer:** Claude subagent, fresh context, read-only instructions. **Same vendor as the author** (not cross-provider; may share blind spots). No cross-provider review was run (not authorized).
- **Reviewed snapshot:** HEAD `95acd1147474fe6b6946e654f41139a8bd9b8ef5`, tree `29eb8f243315ccfea2abbf1a8e5b36cc5baaac61`; working tree clean at start (QA_REPORT.md and evidence/s7/no_side_effects.txt appeared untracked during the review, written by the author; not part of the reviewed tree).
- **Date:** 2026-12-03. Repro scripts lived outside the repo (session scratchpad / OS temp). No live, network or AI calls; LumReels untouched. Stress, mutation and Playwright were not rerun by the reviewer (evidence read only).
- The author transcribed the reviewer's report below without changing any finding or severity.

## Commands (reviewer)
| Command | Exit | Result |
|---|---|---|
| `npx vitest run` | 0 | 16 files, 172/172, 42 s (matches `evidence/s7/vitest_final.json`) |
| CLI: `wr channel create-sample`, `wr pause`, `wr export <tmp>\bundle`, `wr import <tmp>\bundle <tmp>\target` | 0,0,0,**1** | import fails `TRANSFER_REJECTED: target directory is not empty`; target holds only `owner.key` |
| `node repro.ts` (A–D) | 0 | four suspected defects reproduced |
| `node repro2.ts` | 0 | MCP principal supersedes the owner's approval |
| `node repro3.ts` | 0 | after export/import every approval reports `SEAL_INVALID` |

## Findings
| ID | Sev | Where | Problem | Evidence |
|---|---|---|---|---|
| R-01 | **P1** | `apps/cli/src/main.ts` import; `core/transfer.ts` | CLI creates `owner.key` in the target before `importBundle`, which then refuses a non-empty target → `wr import` always fails; RUNBOOK import/rollback unusable; only core import is tested | CLI run above |
| R-02 | P2 | transfer import; service ctor; `calendar()`, `startRun()` | owner key is not transferred → every imported approval fails the gate `SEAL_INVALID`, but calendar/startRun only check status/expiry so the UI shows APPROVED and runs start, then block at publish; undocumented | repro3 |
| R-03 | P2 | `service/workflow.ts` publishJob gate failure; `publisher.ts` | any gate failure moves the intent LOCAL_QUEUED→BLOCKED, even for temporary causes (EMERGENCY_STOP, FREQUENCY, PLAN_SUPERSEDED, expiry); no exposed path back; owner Retry re-blocks forever | repro A |
| R-04 | P2 (owner may raise) | `core/plans.ts` proposePlan via MCP `plan.propose` | a non-owner proposal of an existing planId makes the approved version stale (`PLAN_SUPERSEDED_REAPPROVAL_REQUIRED`): a least-privilege principal can effectively revoke approvals (fail-closed DoS) | repro2 |
| R-05 | P2 | `core/queue.ts` recoverExpired | attempts-exhausted check precedes the side-effect check → publish job expiring on its last attempt becomes FAILED_FINAL instead of RECONCILE_REQUIRED; reconcilePending never heals it; analytics stays QUEUED | repro B |
| R-06 | P2 | `agents/router.ts` attempt() final tx | `assertOwnership` precedes the usage/attempt insert → for a stale attempt a reported charge is rolled back (no VIOLATION/alert/halt) and the attempt is not counted | repro C |
| R-07 | P3 | `core/queue.ts` completeJob cancel override | cancel turns RECONCILE_REQUIRED into CANCELLED (intent still held) | repro D |
| R-08 | P3 latent | reconcileIntent / service.reconcile | reconcile does not check for a live lease owning the in-flight upload | code reading |
| R-09 | P3 | `service/worker-loop.ts` | held jobs re-checked only at worker startup | code reading |
| R-10 | P3 latent | `publishing/intents.ts` regateIntent | re-gate allowed for BLOCKED intents with a marker but no adopted remote id (e.g. DUPLICATE_REMOTE_OBJECTS) | code reading |
| R-11 | P3 | `core/transfer.ts` exportBundle | `--deactivate-source` deactivates before the backup succeeds | code reading |
| R-12 | P3 | `apps/dashboard/src/views/Jobs.tsx` | "Mark manual post done" offered regardless of intent state; UPLOAD_ACCEPTED/PROCESSING get no Reconcile button | code reading |

Found sound: claim/lease/fence CAS and poison check; composite FKs and (ws,ch) scoping on every path; HTTP Host/Origin/CSRF/cookie/no CORS/static containment; MCP without owner authority; live adapters unreachable; subprocess runner; artifact containment/quarantine.

## Doc discrepancies (reviewer)
1. REVIEW_DISPOSITION referenced files not yet present at HEAD (evidence/INDEX.md, SHA256SUMS, INDEPENDENT_REVIEW.md, FINAL_RE_REVIEW.md).
2. CR-03 "FIXED_VERIFIED" overstated (R-01, R-02).
3. CR-07 claim not upheld on the final attempt (R-05).
4. CR-05/F-12 claim not upheld for stale attempts (R-06).
5. Mutation report `gitHeadNote` inaccurate: at `b8beb48` backend source was committed (only the dashboard untracked); backend source unchanged to `95acd11`, so 43/43 still applies.
Counts verified: vitest 172/172 (16 files); stress evidence 145 jobs, 0 duplicate receipts.

## Reviewer verdict
**NO_GO_A1 at `95acd11`** (unresolved P1 R-01 in the CR-03 restore path). Minimal fix: stop writing `owner.key` before import; add CLI import → reconcile → activate test; handle/document R-02. With that and explicit dispositions for R-03..R-06 (fail-closed / bookkeeping, simulation only, no duplicate publish or live effect) the reviewer expects **CORE_READY_WITH_LIMITATIONS**. Owner to decide whether R-04 is P1.

Author dispositions and re-review: `FINAL_RE_REVIEW.md`.
