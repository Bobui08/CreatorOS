# WR-01.A2 S0 re-review: R2-04 / FRR N-2 and G-07 / FRR N-3

Reviewer: fresh-context Claude (same vendor); CROSS_PROVIDER_SOURCE_REVIEW stays NOT_RUN

Date: 2026-12-03. Read-only review of committed code: HEAD `b5c99df`, code commit `c8b31d1`.
Files were read with `git show c8b31d1:<path>`. The four reviewed files (`research-service.ts`, `scoring.ts`,
`research-review-fixes.test.ts`, `run-mutations.ts`) matched the commit when the test run started. Other agents
edited other files at the same time (see "Integrity note").

## Scope

1. R2-04 / N-2: `packages/service/src/research-service.ts` `proposeCandidate` (lines 352-386) and the review write
   path `reviewCandidate` (420-431). Also checked: `packages/core/src/auth.ts` (owner minting), the schema in
   `packages/storage/src/migrations.ts:483-497`, and every caller (`apps/cli/src/research-cmd.ts:120`,
   `apps/mcp/src/server.ts:97`, `apps/server/src/http.ts:237`).
2. G-07 / N-3: `packages/research/src/scoring.ts:60-65` priority rule and the test 'G-07 ...' in
   `tests/integration/research-review-fixes.test.ts:152-164`.

## Commands and results

| Command | Exit | Result |
|---|---|---|
| `pnpm -s exec vitest run tests/integration/research-review-fixes.test.ts tests/integration/research.test.ts` | 0 | 2 files, 24/24 passed (7 + 17) |
| `node tests/mutation/run-mutations.ts --only M76,M81 --no-a0 --out .tmp/s0-rereview --report s0_m76_m81` | 1 | baseline PASS 7/7; M76 KILLED (R2-04 test); M81 KILLED (G-07 test); selected 2, killed 2, survived 0, invalid 0, timeout 0, infra 0 |

Mutation report: `.tmp/s0-rereview/s0_m76_m81.json` and `.md`. The heavy-suite lease was free; there was no wait.

### Integrity note (why the mutation command exits 1)

The run exits 1 only because of `integrity: FAILED`. The real tree was clean for `packages/` and `apps/` before the
run (`gitStatusBefore: ""`). During the run, other agents changed
`packages/service/src/research-service.ts` (new hunk at about line 543, outside `proposeCandidate`),
`packages/storage/src/migrations.ts`, `packages/contracts/src/{index,schemas,planner}.ts` and
`packages/research/src/importers.ts`. The JSON lists these under `otherTreeChangesObserved` (concurrent activity).
`realNodeModulesIntact: true` and HEAD did not change. The per-mutant copies were made from the clean tree, so the
KILLED results are valid for the committed code. The integrity failure is not a defect in the fixes. Rerun on a quiet
tree if a green exit code is needed for evidence.

## Fix 1: R2-04 / N-2 `proposeCandidate` guard. Verdict: CONFIRMED_FIXED

How it works now (in a `BEGIN IMMEDIATE` tx, `packages/storage/src/db.ts:106`):
- Entry check (353): only a minted owner (`isOwner`), `agent` or `mcp` may call. A forged plain `{kind:'owner'}` is
  not in the `OWNER_PRINCIPALS` WeakSet, so `isOwner` is false and its kind is not agent/mcp: it is rejected with
  FORBIDDEN before any read. It is never stored. `worker` and `system` are also rejected.
- `created_by` is written as `p.kind` (381). Only a minted owner can store `'owner'`, so `created_by` cannot be spoofed
  through this method. It is the only INSERT into `research_candidates` in `apps/` and `packages/`.
- For a non-owner with an existing candidate (367-378): CONFLICT if, for ANY revision, the review row with the max
  `seq` for that revision has status != UNREVIEWED; CONFLICT if the latest revision has `created_by = 'owner'`.
- The owner path skips the guard completely (`!isOwner(p)`), so the owner is never blocked.

Bypass attempts:
- Review seq ordering: `seq` is channel-wide `max+1` inside a tx, the table is append-only (triggers) with PK
  `(ws, ch, seq)`. Max seq per revision is the latest review. A min/first-seq mutation would fail the test's
  "reset to UNREVIEWED releases" step. No bypass.
- One revision reset to UNREVIEWED while another is reviewed: the EXISTS-style query looks at every revision, so any
  reviewed revision still blocks. Covered by the test (`c3`: rev1 liked, rev2 unreviewed, agent rev3 is CONFLICT).
- Owner-written revision that is not the latest: not reachable. After an owner write, every later non-owner write is
  blocked, so an owner-written revision stays the latest until the owner writes again.
- Same-digest re-propose (366): it returns the existing revision before the guard, but it writes no row, so
  nothing is superseded. See finding S0-02 (audit noise only).
- Other entry points: CLI (`apps/cli/src/main.ts:100`) and HTTP sessions (`apps/server/src/http.ts:100`) use a minted
  owner. MCP (`apps/mcp/src/server.ts:23`) uses `mcpPrincipal()` and goes through the guard. No path calls
  `proposeCandidate` with a principal that skips the guard.
- Concurrency: the read and the insert run in one IMMEDIATE tx; a concurrent review takes the write lock first or
  waits. No TOCTOU.

Test discrimination (`research-review-fixes.test.ts:94-119`): M76 (review check disabled) is KILLED. The
`created_by='owner'` branch has no registered mutant, but the `c4` assertion (owner-written, never reviewed, agent
proposal must be CONFLICT) fails if that branch is removed. The `c1 'Agent over owner rev2'` assertion is not
discriminating for that branch, because `c1@1` is also reviewed. The owner-not-blocked case is asserted (`c1`
owner rev2 = 2).

## Fix 2: G-07 / N-3 scoring priority and test. Verdict: CONFIRMED_FIXED

Rule (`scoring.ts:61-65`): NO_SCORE (known weight 0), then HOLD, then HIGH_PRIORITY (needs coverage >= coverageMin),
then RESEARCH_MORE if `conservative >= researchMoreMin || coverage < coverageMin`, else LOW_PRIORITY. So
coverage < coverageMin can never be LOW_PRIORITY, and NO_SCORE and HOLD still come first. This matches the spec.

Test (152-164): the assertions run unconditionally (no `if`). With `DEFAULT_SCORE_CONFIG` and the fixture
(demand 30, competitorEvidence and hook null), the values are: known weight 65, coverage 0.65, conservative 40.0,
observed 61.54, holds []. The test asserts `holdReasons == []`, `coverage < 0.8` and `observedScore < 65`.
Because conservative <= observed < 65, the `researchMoreMin` branch cannot be what yields RESEARCH_MORE. Only the
coverage clause can, which makes the test discriminating. M81 (coverage clause removed) gives LOW_PRIORITY and is
KILLED.

## New findings

- S0-01 (P3, test gap): the `created_by = 'owner'` branch at `packages/service/src/research-service.ts:377` has no
  registered mutant. Today it is guarded only by the `c4` assertion at
  `tests/integration/research-review-fixes.test.ts:112`.
  Reproduction: delete line 377 in a copy and run the R2-04 test. It should fail at `c4`. Suggestion: add a mutant
  (for example, replace `=== 'owner'` with `=== 'never'`) so this coverage is recorded.
- S0-02 (P3, informational): the same-digest early return at `research-service.ts:366` happens before the guard, and
  `this.log(..., 'research.candidate.propose', ...)` (384) still writes an audit row. Example: an agent re-proposes
  the identical body of an owner-reviewed candidate. It gets the existing revision back, no row is written, and the
  audit log shows a "propose" event. Nothing is superseded. This is only audit noise.
- No P0, P1 or P2 findings.
