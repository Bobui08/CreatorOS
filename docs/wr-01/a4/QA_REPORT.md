# WR-01.A4 QA report

The final acceptance run used the final source. It ran on 2026-12-04 (local, UTC+7) on Windows 11 10.0.26340 with
Node v24.15.0. Heavy suites ran one at a time, under the heavy-suite lease.

- **Content hash (CR-A3-03).** `scripts/content-hash.mjs` hashes every test-determining input (271 files, tracked and
  untracked; `docs/` is excluded) plus the LumReels engine pin. The hash was taken before and after the run and was
  identical: `b32f0651ccb27f9cd240610fa0a64d0916ae11907a0deabdecffda2a65392f08`, engine `355da7331bab`
  (`evidence/content-hash-before.json`, `evidence/content-hash-after.json`). So the suites ran on exactly this source.
- **Mutation integrity check:** OK (packages and apps unchanged while the mutation suite ran).
- **Raw logs:** `evidence/final-run/*.log`, with local user paths redacted as `<HOME>`. The step timings are in
  `evidence/final-run/summary.txt`.

| Suite | Command | Result | Evidence |
|---|---|---|---|
| Lint, typecheck, schema check, unit/integration, dashboard build | `pnpm verify` | **PASS**: 28 files, **278/278** tests, lint OK (10 rules, 111 files), 68 schemas in sync | `final-run/verify.log` |
| Browser E2E (desktop + mobile, real backend, FakeEngine FIXTURE, no network) | `pnpm test:e2e` | **PASS: 40/40**, including the A4 Production view PR1–PR3 on both projects | `final-run/e2e.log` |
| A1 stress | `pnpm test:stress` | **PASS 3/3 seeds**: burst 40/40, 145 jobs SUCCEEDED each | `final-run/stress.log` |
| Production stress (new) | `node tests/stress/production-stress.ts` | **PASS 3/3 seeds**: 144 jobs each, ghost (stale) workers refused, held-behind-upstream respected, invariants held | `final-run/prod-stress.log` |
| A0 spike tests | `pnpm test:a0` | **PASS: 45/45** | `final-run/a0.log` |
| Mutation: A4 guards M117–M146, plus M01 and M48 (search strings changed by A4) | `node tests/mutation/run-mutations.ts --only M01,M48,M117..M146 --no-a0` | **31/32 killed**: 0 invalid, 0 timeout, 0 infra, integrity OK. The 1 survivor, **M130**, is an **EQUIVALENT** mutant. Removing `realInside(mediaRoot)` in `mediaFile` cannot change any outcome, because `productionAbs` has already run `assertContained(channelBase, abs)` (refuses links, realpath inside the channel base ⊂ media root). The check is kept as defense in depth. A4-P15 now isolates the junction case (same bytes, expects `PATH_ESCAPE`) | `final-run/mutation.log`, `final-run/mutation_report.{json,md}` |
| Native pilot (LumReels, real) | `.tmp/a4-pipeline-pilot.ts` on the final review-fixed code | **PASS**: 9/9 stages, Kokoro, TECH_QA PASS (0 findings), HUMAN_PLAYBACK_PENDING | `evidence/pipeline-2/pipeline-result.json`, PILOT_REPORT |

The full A0–A3 mutation set is not rerun: that is ULTRA-LEAN scope. A3's 116/116 + A0's 21/21 stand for code that A4
did not change. Mutants M01 and M48 guard code that A4 did change (migrations and queue), and they are rerun here.

## Run history (nothing hidden)
| Run | Outcome | Cause, and what was done about it |
|---|---|---|
| Matrix run 1 | **FAILED** at `pnpm verify` → lint: 2 × `no-exec` in `engine-lumreels.ts` (`execFileSync`, argument array, but the repo rule bans the name). Mutation: M130 SURVIVED, M135 INVALID | Switched to `spawnSync` (git now also checks the exit status). The A4-P15 junction case had written different bytes behind the junction, so the hash check refused it first and the containment guard was never isolated; it now puts the original bytes behind the junction and expects `PATH_ESCAPE`. M135 was rewritten as a type-preserving mutant. Run 1 logs are kept in `.tmp/final-matrix-run1-FAILED/` (not committed) |
| Matrix run 2 | everything PASS except that the mutation **baseline** was 79/80 | The failing test was A1 `R-09` (`review-fixes.test.ts:277`): "worker loop reconciles ≥3 times within a 120 ms idle window". This is wall-clock timing, and it ran in parallel with process-spawning tests in the baseline copy. It passed in `pnpm verify` in the same run. The A4 worker-loop change is inert without a production engine, which this test does not configure. The mutation step was rerun unchanged (`final-run/mutation-attempt1-baseline-flake.log` keeps the first attempt). **Known flaky A1 test under load, recorded, not fixed in A4.** |

## Integrity of earlier evidence
`sha256sum -c` on each earlier manifest (`evidence/final-run/earlier_manifests.txt`):
- A0: 55/56. The one mismatch is `.gitignore`, the documented exception (A1 `PREFLIGHT.md`, CR-A3-07).
- A1 82/82, A2 121/121 and A3 56/56 are all OK.
- `git status` / `git diff` on `docs/wr-01/a0`, `a1`, `a2`, `a2-r1` and `a3`: empty. No earlier evidence was modified; the
  corrections are in A4 docs only.

## No side effects
- **LumReels:** HEAD `355da7331bab9d9f02ae70cec415de9a3de0766d`, still with only the owner's ` M package-lock.json`
  (`evidence/final-run/lumreels_after.txt`). Nothing was written to the LumReels repo: renders use an attempt directory
  under the isolated media root, set as `LUMREELS_JAIL`.
- **Owner data `.wr-data`:** checked with `stat` only; it was never opened in A4 (`evidence/final-run/owner_data_untouched.txt`).
  - `wr.db` was last modified on 2026-12-03 at 20:13 (before A3) and the WAL is 0 bytes.
  - The `-shm` mtime of 2026-12-04 00:23:54 is A3's final read-only schema check, which predates the A3 commit at
    00:24:38. The schema is v3 per A3's evidence. A4's migration v5 was applied only to isolated copies and temp dirs.
- **Network and services:**
  - No model call at runtime (`budget.maxModelCalls = 0`).
  - No paid API, upload, publish, OAuth, external scheduler, push or global install.
  - The voice was local Kokoro. The render log shows no edge-tts line in the accepted runs, and the voice gate refuses
    one if it does appear.
- **Agents:** Claude CLI 2.1.333 is AVAILABLE_NOT_INVOKED (a canary command is proposed and awaits owner approval). The
  Codex CLI is not installed. Antigravity is not suitable for headless use (`AGENT_CANARY_STATUS.md`). No external agent
  was invoked.

## OWNER_UPGRADE_PROCEDURE (owner DB v3 → v5; never automatic)
Since A4, WR refuses to open an older database (`SCHEMA_UPGRADE_REQUIRED`) instead of migrating it silently.
1. Stop the WR server and any worker: `wr stop`.
2. Preview: `wr db upgrade`. It prints `vN -> v5` and changes nothing.
3. Upgrade: `wr db upgrade --yes`.
   - It refuses if another process still holds the database.
   - Otherwise it writes the byte-exact backup `wr.v<N>.backup-<timestamp>.db` **before** any change, migrates in
     IMMEDIATE transactions, and prints `integrity_check` and the foreign-key violation count. The exit code is non-zero
     unless the result is `ok` with 0 violations.
4. Rollback: stop the server, delete `wr.db-wal` and `wr.db-shm` if present, then copy the backup over `wr.db`.

This procedure was rehearsed on isolated copies only: A4-M01 (v3→v4→v5 with restore), A4-M02 (kill -9 mid-migration)
and A4-M03 (refuse, `--yes`, busy refusal, backup bytes = original). The owner DB has not been upgraded; that is the
owner's step.

## Known limitations of this QA
- macOS: NOT_RUN (Windows only).
- HUMAN_PLAYBACK: PENDING_OWNER. Automated QA cannot pass CONTENT_QA.
- Same-provider independent review (Claude subagents, 2 passes); CROSS_PROVIDER_SOURCE_REVIEW = NOT_RUN.
- Accepted review residuals M2–M5, R2-3 and R2-4 (FINAL_RE_REVIEW), carried to A5_DEPENDENCY_NOTES §9.
- The pipeline pilot ran on the review-fixed code before the lint-only change (`execFileSync` → `spawnSync`, same
  arguments). Adapter unit tests, E2E and the full verify ran after that change.
