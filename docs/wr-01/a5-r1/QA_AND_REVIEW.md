# WR-01.A5.R1: QA and review

Date: 2026-12-04. Base commit `74ab5db380fc28a16eb788e450082d1827a89a0b`. The final code commit is recorded in `E:\Downloads\wr-studio\docs\wr-01\a5-r1\NEXT_TASK.md`.

Evidence levels used here:
- **FIXTURE**: deterministic fixture transports, fake clock, isolated stores, no network.
- **DOC**: official documentation.
- **NATIVE**: real Windows probes. **Not run** (S2 BLOCKED).
- **LIVE**: none.

## 1. Regression on the final code (one heavy suite at a time)

| Suite | Command | Result | Evidence |
|---|---|---|---|
| verify (typecheck, lint, schemas, unit + integration) | `pnpm verify` | exit 0. 40 files, **429 tests** passed (A5 baseline 402, plus 27 new) | `evidence/regression/verify.tail.txt` |
| A0 spikes | `pnpm test:a0` | exit 0. **45/45** | `evidence/regression/a0.tail.txt` |
| E2E | `pnpm test:e2e` | exit 0. **42 passed** | `evidence/regression/e2e.tail.txt` |
| A5 stress | `node tests/stress/publishing-a5-stress.ts --seeds 11,23,37` | PASS 3/3. 125 jobs per seed, 30 claimers, **0 violations** | `evidence/stress/a5_stress_summary.json` |
| A1 stress | `pnpm test:stress` | PASS 3/3. Burst 40/40, workflow 145 SUCCEEDED per seed | `evidence/stress/a1_stress_summary.json` |

The intentional test changes:
- Creative fixtures now declare `madeForKids` (CR-16; it is never defaulted).
- The interface test expects `RIGHTS:*` problems in place of `RIGHTS_NOT_SUPPLIED`, because the dry run no longer accepts caller rights.
- The adapter `ctx()` helper carries an upload handle.

## 2. Mutation (`tests/mutation/run-mutations.ts`)

**Selection:**
- M178–M206: all A5 mutants, re-run because the guards they target changed in R1;
- M131: the claim filter changed;
- M202: CR-14;
- M207–M232: new R1 guards.

**Runs:**
1. **First run:** 51 mutants (M178–M228). 47 killed.
   - Survived: **M189** (spool pre-hash) and **M213** (A1 claims `publish_a5`).
   - Invalid (did not typecheck): M207 and M225.
2. **Fixes:** each survivor got a test that reaches the guard directly:
   - a same-size byte swap must give `SPOOL_HASH_MISMATCH` before any byte is streamed;
   - a queued `publish_a5` job must stay QUEUED while the A1 worker drains.

   The two invalid mutants were rewritten to typecheck.
3. **Second run:** 29 mutants (M131, M189, M202, M207–M232). 25 killed.
   - M223 and M224 hit the timeout while the machine was paused (1315 s against a 300 s deadline).
   - M230 failed with a non-assertion error, so it does not count as a kill.
   - M232 survived.

   Tests were strengthened for M230 (insert scripted, the result is asserted) and M232 (binding = snapshot master).
4. **Third run:** M223, M224, M230 and M232. **4/4 killed.**

**Final result:** all 55 mutants M178–M232 are killed, and M202 is killed by its own assertion (`tests/integration/a5-m202.test.ts`).
- Evidence: `evidence/mutation/mutation_r1*.{json,md}` and `evidence/regression/mutation*.tail.txt`.
- **CP-A (CR-A5R1-07):** M178–M206 were last run before the final code fixes, so they were re-run on the final code (`e75cfd9`): **29/29 killed** (`evidence/mutation/mutation_cpa_m178_m206.*`, `evidence/regression/mutation-cpa.tail.txt`). CP-A changed no TypeScript, only documents and PowerShell, so no mutant is affected by CP-A itself.

Coverage per run:

| Run | Code state | Mutants | Killed | Not killed (then fixed) |
|---|---|---|---|---|
| 1 `mutation_r1` | before review fixes | M178–M228 (51) | 47 | M189, M213 survived; M207, M225 invalid |
| 2 `mutation_r1_rerun` | after P2/P3 code fixes | M131, M189, M202, M207–M232 (29) | 25 | M223, M224 timeout (machine paused); M230 invalid; M232 survived |
| 3 `mutation_r1_rerun2` | + strengthened tests (= `e75cfd9`) | M223, M224, M230, M232 (4) | 4 | — |
| 4 `mutation_cpa_m178_m206` | `e75cfd9` (final code) | M178–M206 (29) | 29 | — |

Every mutant M178–M232 was killed on the final code: M178–M206 in run 4, M131 and M207–M232 in runs 2–3. Runs 2–3 used the same TypeScript as `e75cfd9`, which differs from run 2's code only in test files.

## 3. Independent review and re-review

| Finding (first review) | Disposition |
|---|---|
| P1 rollback followed planted junctions | Fixed. R.3: cut the agent off, `rmdir /s /q` (never enters links), then a per-directory ownership walk that skips links and never re-owns files |
| P1 publisher probe ran a `.cjs` from inbox | Fixed. It runs `app\scripts\native-boundary\publisher-probe.cjs` from the sealed release |
| P2 launch check impossible as the normal user | Fixed. Runs from the owner's Administrator PowerShell; nothing from the release runs elevated |
| P2 digest exclusion at any depth | Fixed. Root-level only (Stage 1 and 2.4) |
| P2 root-creation race; 2.7 checked the root owner only | Fixed. Atomic protected `CreateDirectory`; owner checked on every item |
| P2 vacuous descendant probe; destructive rename/ACL probes | Fixed. Probe removed (2.7 covers it); handle-only DELETE / WRITE_DAC / WRITE_OWNER probes |
| P2 paste blocks ignore `throw` | Fixed. Every block is wrapped in `. { }`, and all blocks parse |
| P2 Stage 1 nested links, pnpmfile, relative `-Out` | Fixed. `dir /al` nested-first plus `robocopy /XJ`; `--ignore-pnpmfile`; absolute `-Out`. Residual risk documented |
| P2-10 rights binding never fired | Fixed. The binding reports the snapshot master (killed by M232) |
| P2-11 dry run trusted caller rights | Fixed. Attests from the A4 store; the CLI flag was removed |
| P2-12 async live executor vs the sync handle lifetime | Documented. Not wired; needs the checkpoint-C code change |
| P2-13 sealed keychain kind and `listRefs` | Fixed. `os` only with the DPAPI codec; `listRefs` returns `sealed:<sha256>` |
| P3 YouTube initiate without a handle | Fixed. BLOCKED before INIT (M230) |
| P3 `resolveHeldA5` | Fixed. The approval must be the consumed one (M229); KEEP/ABANDON work without the loader; `ADOPT_REJECTED` is recorded |
| P3 live executor | Fixed. Query merge, 308 Resume Incomplete (M231), hash checked only on 2xx, optional `client_secret`, unused connect timeout removed |

| Finding (re-review) | Disposition |
|---|---|
| N1 P1: `Start-Process -UseNewEnvironment` copies the caller's HKCU variables (agent-writable) into the publisher | Fixed. Launch and probe use `ProcessStartInfo` with a cleared, explicit environment |
| N2 P1: rollback `dir /s /al` descends into junctions | Fixed. Link listing removed; `rmdir /s /q` plus the walk that skips links |
| N3 P2: `-AsPublisher` checked `node.exe` as the agent | Fixed. Check removed |
| N4 P2: agent had DELETE on the inbox folder | Fixed. Folder `(RX,WD,AD)` plus inherit-only `(M)` |
| N5 P2: agent-owned protected folder survives the cut-off | Fixed. Per-directory `takeown /a` plus an Administrators grant (no `/r`, no `/t`, files never re-owned) |
| N6 P3: 2.2 had no reparse check | Fixed |
| N7 P3: R.3 had no gate | Fixed. `$Confirmed` is set only by R.0's typed match |
| N8 P3: module resolution walks up to `E:\` | Partly fixed; timing gap open (see CP-A below). The launch refuses `E:\node_modules` and `E:\package.json` |
| N9 P3: 2.7 checked holders, not rights | Fixed. Write-type rights are allowed only where the matrix allows them |
| P3: `humanPlaybackDigest` in the binding is echoed; the binding is optional on raw `dispatchA5` input | Accepted. The playback digest is inside the attestation digest compared by the gate, and `dispatchA5ById` always sets the binding |

**CP-A re-review of the N1–N9 fixes** (independent, read-only):
- FIXED: N3, N4, N6, N7.
- PARTIAL: N1 (`SystemRoot`/`PATH` taken from `$env:`), N2/N5 (walk race), N8 (timing), N9 (generic bits, inbox masks).
- New findings: three P1 (cmd AutoRun runs elevated; the elevated shell is the agent's own user, so profile, modules and PATH can hijack it; the `-AsPublisher` password prompt sat in an agent process) and the N8 timing issue (P2).

| CP-A finding | Disposition in proposal R1.1 |
|---|---|
| N1 env from `$env:` | Environment built from `[Environment]::SystemDirectory`, `Domain='.'`, `TEMP` = `data	mp` (created in 2.5) |
| N2/N5 walk race | The walk was removed. Deletion is `rmdir /s` only (fixture-proven not to follow junctions). Leftovers are listed without entering links, and R.3 stops for an item-specific decision. OWNER RIGHTS `(OI)(CI)(IO)(M)` on inbox removes the creator's implicit WRITE_DAC |
| N8 timing | Open, P2. Documented with two fixes: (a) an owner-approved placeholder at `E:\`, (b) the Node permission model at checkpoint C. **Checkpoint D (real credentials) is blocked until one is in place** |
| N9 masks | `GetAccessRules` by SID; GENERIC_WRITE/ALL included; danger bits (DeleteChild, WRITE_DAC, WRITE_OWNER, GENERIC_ALL) refused for P, A and OWNER RIGHTS; inbox folder without DELETE |
| P1 cmd AutoRun | `cmd.exe /d` everywhere |
| P1 elevated shell = agent user | H.0: start by full path with `-NoProfile`; reset `PSModulePath`/`PATH`/`PATHEXT`; module-qualified cmdlets; System32 tools verified. Residual T12 documented; the strongest fix is a separate admin account (owner's choice) |
| P1 publisher password in an agent process | `-AsPublisher` removed. P.1 runs in the hardened admin shell with the sealed probe |
| **Found by the CP-A fixture** (not by a reviewer) | The first R1.1 draft emptied the tree with `robocopy /MIR /B /XJ`. That **deletes through destination junctions** (every variant tested), so it was replaced by `rmdir /s`. Evidence: `evidence/cp-a/rollback-fixture.txt` |

The R1.1 changes themselves have not had a further independent re-review. The owner may ask for one before A3.

## 4. Traceability CR-A5-01..16

| CR | Status | Where |
|---|---|---|
| 01 no elevated build, frozen offline copy install, links materialized | PARTIAL (documented and scripted; NATIVE not run) | `scripts/native-boundary/r1/build-release.ps1`; proposal §4 Stage 1 |
| 02 Node provenance, owner-reviewed digest, protected staging, sanitized environment | PARTIAL (node.exe hash and Authenticode verified at S0) | proposal §1, §4 2.3–2.4, §5 |
| 03 publisher-only key, OS credential prompt, no password in chat | PARTIAL (design and probes; NATIVE not run) | proposal §2–§3, §5 |
| 04 SIDs, effective ACLs, reparse/parent delete-child, bounded inbox | PARTIAL (inbox reader specified, not implemented) | proposal 2.2–2.7; probe script |
| 05 guarded rollback, DPAPI note, per-step recovery | PARTIAL (dry-run block; not executed) | proposal §6 |
| 06 one canonical document | PASS (DOC) | `docs/wr-01/a5/SECURITY_AND_CAPABILITY_MATRIX.md` §2 points to R1 |
| 07 dispatch by id from the store | PASS (FIXTURE) | `dispatch.ts` `loadA5DispatchInput`; a5-r1 CR-07 tests; M207, M208 |
| 08 verified handle, hash while sending | PASS (FIXTURE) | `spool.ts` `openForSend`; M189, M209, M210 |
| 09 dedicated job kind, pinned transport | PASS (FIXTURE) | `runA5PublishJob`; M211–M213 |
| 10 atomic re-check plus final boundary | PASS (FIXTURE) | `publisher.ts` `preCallGate`; M214, M215 |
| 11 least-privilege OAuth | PARTIAL (DOC + FIXTURE; OAUTH_LIVE NOT_RUN) | `a5/live/youtube-live.ts`; M216 |
| 12 owner-only HELD resolution | PASS (FIXTURE) | `resolveHeldA5`; M217, M218, M229 |
| 13 rights from A4 receipts plus master plus playback | PASS (FIXTURE) | `a5/rights.ts`; M219, M220, M232 |
| 14 M202 reached directly | PASS (FIXTURE) | `tests/integration/a5-m202.test.ts`; M202 killed |
| 15 no retry from absence; durable journal | PASS (FIXTURE) | `publisher.ts`, `youtube.ts`; M221, M222 |
| 16 request policy, 201, disclosures, allowlist | PASS (FIXTURE + DOC) | `youtube.ts`, `youtube-live.ts`; M223–M228, M230, M231 |

## 5. Acceptance T01–T27

**T01 audit trail (CR-A5R1-06).** Both updates are in code commit `e75cfd9`. Every other file under `docs/wr-01/a0`…`a5` is unchanged from base commit `74ab5db`.

| File | SHA-256 at `74ab5db` | SHA-256 now | Why |
|---|---|---|---|
| `docs/wr-01/a5/SECURITY_AND_CAPABILITY_MATRIX.md` | `969f2d9ad6425bb646126d34431836a1b0bc2893541aff13b0fd61aa67572aba` | `899a5677ed5b9b1ae309cf09512c8696074e5b429f96e87aa66ccf80bef28be9` | §2 withdrawn and pointed to the canonical R1 proposal |
| `docs/wr-01/a5/SHA256SUMS` | `fa7463853fa2f5c2a324e4a5c1d3b689b66b4a32d3342f58e33f09a7c260c852` | `4e8c59d1fd800f84b85d69d47b279fd59da2004a850a648752b4aa217aaa0288` | line 7 updated to the matrix's new hash |

The source commit for all rows is the final code commit (see NEXT_TASK.md).

| T | Status | Evidence / reason |
|---|---|---|
| T01 baseline and earlier evidence intact | PASS, with 2 intentional updates | `evidence/s0-baseline.txt`. No A0–A5 test evidence was overwritten. Two A5 **documents** were updated on purpose (CR-A5-06). Audit trail below |
| T02 no unauthorized change, call or cost | PASS | No user, ACL, registry, service, task, OAuth or network write. $0 |
| T03 no elevated build | PASS (DOC) / NOT_RUN (NATIVE) | Stage 1 refuses elevation |
| T04 runtime and dependency integrity | PARTIAL | node.exe hash and signature verified. Release digest not built yet |
| T05 SID, ACL and path guards | NOT_RUN (NATIVE) | Commands ready (2.0–2.7) |
| T06 rollback safe | PARTIAL: FIXTURE PASS, NATIVE NOT_RUN | `evidence/cp-a/rollback-fixture.txt` |
| T07 protected owner approval | NOT_RUN (NATIVE) | Design §3; wired at checkpoint C |
| T08 native cross-user deny/allow | BLOCKED | S2 needs checkpoint A |
| T09 native credential sentinel | BLOCKED | Sentinel codec FIXTURE only |
| T10 malicious inbox/IPC | BLOCKED | Reader not implemented |
| T11 storage-loaded inputs | PASS (FIXTURE) | CR-07 |
| T12 verified-handle spool | PASS (FIXTURE) | CR-08 |
| T13 worker isolation and M202 | PASS (FIXTURE) | CR-09, CR-14 |
| T14 atomic revoke, lease and replay | PASS (FIXTURE) | CR-10 |
| T15 OAuth scope and identity | PARTIAL | DOC + FIXTURE; live NOT_RUN |
| T16 protected token lifecycle | PARTIAL | Sealed store FIXTURE; DPAPI NOT_RUN |
| T17 resumable request and URI limits | PASS (FIXTURE) | CR-16 executor tests |
| T18 ambiguous outcomes held | PASS (FIXTURE) | CR-15 |
| T19 owner-only HELD resolution | PASS (FIXTURE) | CR-12 |
| T20 rights and playback linkage | PASS (FIXTURE) | CR-13. HUMAN_PLAYBACK = PENDING_OWNER |
| T21 private only, no scheduling | PASS (FIXTURE) | Insert body `private`; no `publishAt` in the canary plan |
| T22 disclosure and policy | PASS (DOC + FIXTURE) | Canary plan §2 |
| T23 restart, fault, concurrency | PASS (FIXTURE) | A5 and A1 stress |
| T24 regression and mutation | PASS | §1, §2 |
| T25 independent review and re-review | PASS (re-review of N1–N9 done); R1.1 delta not re-reviewed | §3 |
| T26 exact canary proposal, honest flags | PASS (DOC) | `YOUTUBE_LIVE_PREP_AND_CANARY_PLAN.md` |
| T27 handoff, checksums, local commit, no A6 | PASS | `A5_R1_HANDOFF.md`, `SHA256SUMS`, `NEXT_TASK.md` |
