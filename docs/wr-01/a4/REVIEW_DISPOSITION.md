# A4 review disposition

## CR-A3-01..07 (ChatGPT review of A2.R1 + A3)
| ID | Finding | Disposition | Evidence |
|---|---|---|---|
| CR-A3-01 | YouTube retention/purge must stay a gate | **KEPT AS GATE (documented only)**. A4 adds no YouTube read or storage. AUTOMATED_YOUTUBE_READ = NO | A5_DEPENDENCY_NOTES §4 |
| CR-A3-02 | Token report wording: the budget is per input digest across providers, not per provider | **CORRECTED IN A4 DOCS**. `docs/wr-01/a3/TOKEN_AND_COST_REPORT.md:40` says "per digest per provider". The A3 doc is hash-pinned and is not edited (CR-A3-07); this file and the A4 TOKEN_AND_COST_REPORT carry the correction. The code was already right, and a discriminating test exists | A3-T20 `tests/integration/planner.test.ts:347` (`[invalid, ok]` → 2 calls and the next provider gets 0); mutant M112 ("fresh budget per provider") KILLED |
| CR-A3-03 | Prove the final suites ran on the committed tree | **FIXED**. `scripts/content-hash.mjs` hashes every test-determining input (tracked and untracked; it throws on symlinks) plus the engine pin. The hash is recorded before and after the final matrix | QA_REPORT "Content hash" |
| CR-A3-04 | Request booleans are not evidence | **FIXED**. `production_asset_receipts` (v5, append-only) and a DEMO_CAPTURE receipt. RELEASE_READY needs every used asset CLEARED and, when the script claims a demo, the demo receipt. `demoAvailable`/`rightsCleared` remain A3 planning inputs only | PRODUCTION_CONTRACTS; Track B tests; pilot receipts in LUMREELS_CAPABILITY_AND_LICENSE |
| CR-A3-05 | Migration v3→v4→A4 on an isolated copy with rollback/restore, integrity/FK checks and crash interruption; owner procedure | **FIXED (on copies only)**. The owner DB is untouched | `tests/integration/production-migration.test.ts`; QA_REPORT "Owner upgrade procedure" |
| CR-A3-06 | Separate content, master and destination identities | **FIXED (contract + code)**. contentKey ≠ `master@rN` ≠ `(master@rN, platform, accountId)`. Destinations are A5 only, and A4 creates no publish intents | PRODUCTION_CONTRACTS "Identities"; Track B tests |
| CR-A3-07 | A0 55/56 documented exception; never overwrite accepted evidence | **KEPT**. A0–A3 docs and evidence are untouched (hash-pinned); all corrections live in A4 docs. A0 55/56 stays a documented exception | `git diff --stat` on `docs/wr-01/a0..a3` = empty at handoff (QA_REPORT) |

## A4 independent review findings (details: FINAL_RE_REVIEW.md)
| ID | Disposition | Evidence |
|---|---|---|
| C1 HyperFrames crash = pass | **FIXED** | `hfLintIntegrityProblems` (`packages/production/src/engine-lumreels.ts`); engine test; mutant M140 |
| I1 network voice accepted | **FIXED** (residual documented: LumReels may *attempt* edge-tts; the result is always refused) | `audioSpecProblems`, `voiceFromLog`, `voiceProvenanceProblem`; A4-P19; mutants M134, M135, M138, M142, M143 |
| I2 only index.html linted | **FIXED** | `sceneFileProblems` allowlist; engine test; mutant M141 |
| I3 owner DB auto-migrated | **FIXED** | `SCHEMA_UPGRADE_REQUIRED`, `wr db upgrade --yes` (backup first; refused while the DB is held); A4-M03; mutants M144, M146 |
| I4 no real-adapter abort test | **FIXED** | engine test (child + grandchild killed) |
| M1 media route | **FIXED** | `mediaFile` reads once, hashes the served bytes, and serves only the accepted render master; A4-P15; mutants M129, M145 |
| M2 scene not re-hashed before render | **ACCEPTED, A5** | VALIDATE and RENDER run on the same accepted STORYBOARD artifact. The owner-local media root is the trust boundary. A5_DEPENDENCY_NOTES |
| M3 "output unchanged" branch never fires | **ACCEPTED** (an unreachable optimisation branch; it only fails to save work, so it has no safety effect) | listed for the A5 cleanup |
| M4 rights receipts not revocable | **ACCEPTED, A5** | A4 is production-only, with no publication. A5 adds a REVOKED receipt before any release |
| M5 orphan render tree on worker death | **ACCEPTED, A5** | in-process abort kills the tree (I4). Hard worker death is covered by the lease and fence: a stale result cannot be accepted, though a retry may re-render. A5_DEPENDENCY_NOTES |
| M6 no jail | **FIXED** | `LUMREELS_JAIL` = attempt dir in `render()` |
| R2-1 A2-T02 regression | **FIXED** | research.test.ts passes explicit `allowSchemaUpgrade` |
| R2-2 backup while DB held; restore hint | **FIXED** | busy checkpoint refused; hint mentions `-wal`/`-shm`; mutant M146 |
| R2-3 full read per media request | **ACCEPTED, A5** | about 7 MB masters, local owner only |
| R2-4 TECH_QA probe TOCTOU | **ACCEPTED, A5** | owner-local media root; the receipt records the master sha |
| R2-5 `--yes` not a boolean flag | **FIXED** | `BOOLEAN_FLAGS` in `apps/cli/src/main.ts` |
