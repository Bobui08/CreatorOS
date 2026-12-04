# WR-01.A4.R1: QA and review

All results are from the final source. The source hash was taken before and after the acceptance run (`evidence/final-run/hash-*.log`), and the two hashes are the same.
Logs are in `evidence/final-run/`. Private home paths are replaced with `~`.

## Acceptance run (serial, one heavy suite at a time, 2026-12-04 11:07–11:18)
| Suite | Command | Result | Baseline |
|---|---|---|---|
| Content hash before / after | `node scripts/content-hash.mjs --engine E:/Downloads/lumreels` | identical: 284 files, `62a2b7c7…c8e7`, engine `355da7331bab` | — |
| Lint, typecheck, schemas, unit/integration, dashboard | `pnpm verify` | **PASS**: 32 files, **312/312** tests, lint OK (10 rules, 112 files), 68 schemas in sync | 278 (A4) |
| Browser E2E (desktop + mobile, FIXTURE, no network) | `pnpm test:e2e` | **PASS 40/40** | 40 |
| A0 spike regression | `pnpm test:a0` | **PASS 45/45** | 45 |
| A1 stress | `pnpm test:stress` | **PASS 3/3 seeds** (11/23/37): burst 40/40, 145 jobs SUCCEEDED each | same |
| Production stress | `node tests/stress/production-stress.ts` | **PASS 3/3 seeds**: 144 jobs each; ghost workers refused (STALE); held-behind-upstream respected; no duplicate accepted stage receipts; no cross-channel leakage | same |
| Native WR workflow, final code | `evidence/pipeline-v2/r1-pipeline-v2.ts` → `r1/pipeline-v2b` | **PASS 9/9**, TECH_QA PASS, Kokoro, OFFLINE_TTS_GUARD ENFORCED, master `59254f06…a68` | — |
| Final content re-check | after the M157 search-string fix in `tests/mutation/run-mutations.ts` (harness only), `pnpm verify` was re-run | **PASS 312/312**, lint OK; final content hash `5658070d…9d9e` identical before/after (`hash-final-*-verify2.log`, `verify2.log`). The final mutation run used this content |
| Owner data | stat only | `.wr-data/wr.db*` sizes and mtimes are identical to the A4 record (`owner_data_untouched.txt`). Never opened | — |
| LumReels | `git rev-parse HEAD` / status | `355da733…` and only the owner's own `package-lock.json` change (`lumreels_after.txt`) | — |

The E2E report and screenshots (19 MB) are kept outside Git in `.tmp/r1-final/e2e-evidence/`.

## Mutation testing
Mutants are run against an unmutated baseline copy and an integrity check.

| Run | Mutants | Result |
|---|---|---|
| Track A (before review) | M147–M166; re-runs of M01, M48, M52, M117–M146 | all KILLED except **M130** (documented equivalent from A4: the junction case is refused by the hash check first; its rationale and test evidence are kept in A4 QA_REPORT). Not claimed as killed |
| Lead, first pass | M167–M173 | 6 KILLED, **M172 SURVIVED**. Fixed with a new test (video stream not hashable) and by moving the video-hash check before the encode exit check. Then 1/1 KILLED |
| Lead, after review fixes | M167–M177 | **11/11 KILLED** (`.tmp/r1-mut-lead5`) |
| **Final targeted run, final code** | M01, M48, M52, M117–M177 (64) | **63 KILLED, 1 SURVIVED (M130, documented equivalent), 0 invalid/timeout/infra; integrity OK.** Baseline unmutated copy passed. `evidence/final-run/mutation_report.md` |


Not re-run: the full A1 set beyond M01/M48/M52 and M117+. Shared A1 contracts and guards outside production were not changed, so a full run was not needed.

## Failed attempts and fixes during R1
- **Remaster test calibration.** The test media had to be rebuilt. Pink noise alone never reached > -1 dBTP, so tone bursts were added. The ffmpeg `aevalsrc` escaping broke twice and was fixed with `String.raw`.
- **Remaster target.** A target of -1.6 dBTP could push loudness below -15 LUFS. It is now -1.2 dBTP.
- **A4-P13 regression.** It broke when LIVE was allowed through `health()` alone. LIVE now needs the explicit `liveApproved()` capability.
- **Track A mutants.** M150, M159, M163 and M165 were INVALID because `if (false…` broke the TypeScript build. They were replaced with `Math.random() < 0` forms and are now KILLED.
- **Mutation preflight after the review fixes.** Two search strings were stale:
  - M171 is now "consumed marker not written".
  - M157 has the `Date.parse` search string.

## Independent review (fresh-context subagent, same provider)
- **Disclosure.** No other provider was approved, so a fresh-context Claude subagent reviewed the work, read-only.
- **Scope.** The uncommitted R1 diff plus the new files.
- **Found.** 1 P0, 2 P1, 6 P2, 6 P3.

| # | Finding | Disposition |
|---|---|---|
| P0-1 | The single-use approval lived only in memory, so running the script again could make a second LIVE call | **FIXED.** A persistent `<digest>.consumed` marker is created exclusively (`wx`) before the spawn, and every new instance checks it. Tests cover a new instance and a new process. Mutants M171 and M175 are KILLED |
| P1-2 | A retried job could make a second LIVE call for the same digest (`used + 1` cap) | **FIXED.** The service skips a LIVE provider whose key is already in the ledger. The test uses a lost marker plus an owner retry, and the call count stays at 1. M174 KILLED |
| P1-3 | User-level settings, hooks and `apiKeyHelper` could still load; the digest does not cover them | **FIXED** for settings and hooks: `--setting-sources project` (empty cwd) and `--settings {"disableAllHooks":true}` are in the argv and therefore in the digest. Asserted in the test. **Residual:** whether a user-level CLAUDE.md is added as context is not proven; the canary receipt's token counts will show it |
| P2-4 | The digest bound only the exe basename | **FIXED.** The digest now covers the resolved path and the file's sha256. Tested |
| P2-5 | A failure after the approval was consumed was recorded as "refused before dispatch"; an aborted signal still consumed the approval | **FIXED.** An abort is checked before consuming. A post-consume failure gives a TRANSIENT receipt, and the scratch dir is cleaned. Tested |
| P2-6 | A failed re-master swap could leave the attempt without a master | **FIXED.** The rename is rolled back and the result is FAILED |
| P2-7 | The re-master assumed `mix.wav` equals the master audio | **FIXED.** Duration must match within 0.25 s and loudness within 0.5 LU, otherwise FAILED. Test plus M176 KILLED. Measured on the real v2 attempt: mix and master both -14.1 LUFS, 36.00 s |
| P2-8 | A recycled worker pid could stall RENDER | **FIXED.** The worker start time is recorded and compared |
| P2-9 | A backdated rights event recorded after the review could keep the approval | **FIXED.** The check uses max(effectiveAt, recordedAt). Test R1-A04d plus M177 KILLED |
| P3-10 | String comparison of timestamps | **FIXED.** Uses `Date.parse` |
| P3-11 | REVOKE/EXPIRE always win over SUPERSEDE | **Intended.** A renewal is a new receipt plus a bundle change. Documented here |
| P3-12 | ENFORCED needs a marker from any Python process | Residual. Documented under the Track A residuals (-I/-E/-S) |
| P3-13 | Possible false BLOCK by the guard on a real Kokoro render | **Checked.** Both native runs reached ENFORCED with 0 denials |
| P3-14 | The catch-all around `invoke` hid FIXTURE bugs | **FIXED.** Only LIVE refusals are caught |
| P3-15 | `--max-turns 1` together with `--json-schema` is unverified | Changed to `--max-turns 2`. It is still one process and has no tools. Not verified live (canary pending) |

**Targeted re-check after the fixes:**
- the new tests pass;
- mutants M167–M177 are 11/11 KILLED;
- the full acceptance run above passed on the fixed code;
- the native workflow was re-run on the final code (pipeline-v2b).

## Residual limitations (carried forward)
- **Same-OS-user trust.** Any process running as the owner's OS user can read the approval digest and run the script once. Single use is enforced; owner identity is not proven cryptographically.
- **Offline guard scope.** It covers Python only. Python started with `-I`/`-E`/`-S` would skip `sitecustomize`. LumReels does not do this today.
- **Sealed scene copy.** A same-user process could change the sealed copy during the render and restore it before the post-render check.
- **TECH_QA re-check.** The TECH_QA probe re-check and MASTER_MISMATCH are covered by tests but not by mutants.
- **Kokoro reproducibility.** Kokoro output is not bit-reproducible, so the video stream and true peak vary between renders. The re-master handles true-peak overshoot.
- **Platforms.** macOS was NOT_RUN (no access). Only native Windows 11 was tested.
