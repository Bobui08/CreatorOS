# A3 final re-review

The independent reviewer re-checked the fixes in two passes, without editing the repo. Disposition of every finding:
`REVIEW_DISPOSITION.md`.

## Pass 1: recheck of the first fix set

| Item | Verdict |
|---|---|
| P1-1 (no runs from rejected/unapproved versions) | PARTIAL: closed for rejected/unapproved versions. It exposed N-1: production-only runs counted as executed, which blocked render-first-then-publish. |
| P1-2 freshness at approve/run | CONFIRMED_FIXED |
| P2-1 owner-only snapshot | CONFIRMED_FIXED |
| P2-2 per-digest strategy ledger | CONFIRMED_FIXED |
| P2-3 candidate-level execute-once | CONFIRMED_FIXED |
| P2-4 `--rebuild` exposed | CONFIRMED_FIXED (the default stays idempotent, as documented) |
| P2-5 CLI test | CONFIRMED_FIXED |
| P3-a/b/c | CONFIRMED_FIXED |
| P3-e DST 23:xx | PARTIAL: no wrap, but the invalid time made body validation reject the whole proposal |
| Accepted P3-d, P3-f, P3-g | Acceptable. P3-g (YouTube cache purge) needs a retention gate before the first real `wr research youtube` run. That is listed as an owner/A4 blocker in the handoff. |

Regression checks:

- Owner end to end: propose READY, approve, publish-simulation run, worker. Works.
- `executedCandidates` is scoped to the workspace and channel.

Commands: the 4 planner/research/isolation integration files gave 33/33, and `tsc --noEmit` exited 0.

## Pass 2: N-1 and P3-e

| Item | Verdict | Where |
|---|---|---|
| N-1: only live publish runs make a candidate "executed" | CONFIRMED_FIXED. The scratch probe passed: agent prod then owner publish, and owner prod then owner publish. A second publish is still refused. | `packages/core/src/plans.ts` (`executedCandidates`) |
| P3-e: unresolvable DST gap means the candidate is not placed | CONFIRMED_FIXED | `packages/planner/src/monthly.ts` |
| MCP `production.request_simulation` returns APPROVAL_REQUIRED for A3 plans (no owner authority in the MCP process) | Agreed: correct least privilege, documented as a limitation | `PLANNER_POLICY.md` |

Command: `npx vitest run tests/integration/planner.test.ts` passed 9/9. The repo was unchanged by the reviewer.

## Mutants for the fixes (targeted runs, integrity OK)

- **M90-M114:** 24/25 killed in the first run. M105 survived because the test's window overlapped the new twin plan. The test
  was made discriminating, and M105 was then KILLED.
- **M107, M108, M114, M115:** KILLED.
- **M116:** first INVALID, because the kill came from a non-assertion throw. The test was made assertive, and M116 was then
  KILLED.
- **Final full run (M01-M116 + A0):** see `QA_REPORT.md`.

## Residual (not a defect in A3 core)

- CROSS_PROVIDER_SOURCE_REVIEW: **NOT_RUN**. The reviewer is the same provider (Claude). Codex is NOT_INSTALLED and agy is
  BLOCKED. Neither was installed or invoked without approval.
- The reviewer's scratch probes live outside the repo, in the session scratchpad. They are not evidence files.
