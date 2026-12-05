# WR-01.A5.R1.CP-A: handoff

**CP-A ENGINEERING ACCEPTED WITH LIMITATIONS (independent review + owner, 2026-12-05).** See "Independent review and owner decisions" at the end.

**Verdict (2026-12-05): CP-A A0–A4 done. All required native probes PASS (agent 25/25, publisher P.1 12/12).** The owner ran every elevated step. No registry change, no OAuth, no upload, no scheduler. `A5_SECURITY_GATE` stays HOLD. The sections below are kept as the history of the earlier gates.

## Digests (use only these)

| Item | Value | Status |
|---|---|---|
| Proposal R1.1 (`../NATIVE_BOUNDARY_PROPOSAL_R1.md`) | `9bddb8e62971eb2088d0174109c0b75544b4e7b865f7f78417a21ead585745fc` | **A0 approved by owner, 2026-12-04** |
| Proposal R1 | `d4fa748fa332c12a87c99b3751412505414aed412548923c4f921bbae7c5c672` | **WITHDRAWN.** Do not reuse it, even though the GO text quotes it |
| Release built by the agent (A1) | `e99f459fb0843a0e7d7affa0d50685e51eae9fa41c886081107f94277362ebb9`, `.tmp\wr-release\e4fb23a…` | built at commit `e4fb23a` |
| Release built by the owner (no agent running) | `6cc3bee2233d50277a7f63c954c932f50da9292d32cd3e045eb2e5ebd6508de7`, `.tmp\wr-release-2\e4fb23a…` | **A2 decision pending** |

The two builds share 37,438 of 37,440 files. The 2 that differ are pnpm state files, and they differ only in install time and build path. The digest is therefore not byte-reproducible (`build-release.ps1` defect; see `../evidence/cp-a/a2-reproducibility.txt`).

## Status by GO item

| GO item | Status | Evidence |
|---|---|---|
| S0 re-review N1–N9 | DOC_VERIFIED + FIXTURE_VERIFIED. N3, N4, N6, N7 fixed. N1, N2/N5, N9 closed in R1.1. **N8 open (P2).** 3 new P1s fixed. **No P0/P1 open.** | `../QA_AND_REVIEW.md` §3 |
| CR-01 release trust | Node SHA256 and Authenticode NATIVE_VERIFIED (Stage 1). Lockfile = commit; offline frozen install, `verify-store-integrity`. Second owner build: content-identical, digest not | `../evidence/cp-a/a1-stage1.txt`, `a2-reproducibility.txt` |
| CR-02 safe update | DOC_VERIFIED (proposal §6.1). NOT_RUN natively | proposal §6.1 |
| CR-03 partial recovery | FIXTURE_VERIFIED (7/7; rollback uses `rmdir /s` only, because robocopy purge follows junctions) | `../evidence/cp-a/rollback-fixture.txt` |
| CR-04 approval sequence | DOC_VERIFIED (A0–A5 table; new digest per change) | proposal §0 |
| CR-05 effective permissions | **NATIVE_VERIFIED** (agent side + P.1 publisher side, A4) | `../NATIVE_BOUNDARY_PROBE_REPORT.md` |
| CR-06 evidence integrity | DOC_VERIFIED (T01 old/new hash table; old evidence kept) | `../QA_AND_REVIEW.md` T01 |
| CR-07 mutation | FIXTURE_VERIFIED: per-run table; M178–M206 rerun on final code 29/29 killed; M178–M232 all killed on final code | `../QA_AND_REVIEW.md` §2 |
| S2 Stage 1 release | NATIVE_VERIFIED (non-elevated build, after A0) | `../evidence/cp-a/a1-stage1.txt` |
| S3 Stage 2 deployment | **NATIVE_VERIFIED** (owner ran A3, 2026-12-05: `A3 ALL OK`, digest `6cc3bee2…8de7`) | `../evidence/cp-a/a4-owner-run.txt` |
| S4 native probes | **NATIVE_VERIFIED: PASS** (agent 25/25, P.1 12/12) | `../NATIVE_BOUNDARY_PROBE_REPORT.md`, `../evidence/cp-a/a4-probe-*.json` |
| DPAPI native binding, bounded inbox, live executor | DEFERRED_TO_CHECKPOINT_C | |

## Stage 1 script defects found by the real runs (all fail-safe)

- `b7eaea5`: `$PSScriptRoot` was empty in a `param()` default; `.Count` on an empty result.
- `e4fb23a`: `dir /s /al` descends into junctions, so links were listed again under alias paths.
- Open: 2 pnpm state files make the digest depend on time and build path.

## Still open

- **N8 (P2):** Node can resolve modules from agent-writable `E:\node_modules` while the publisher runs. Checkpoint D is blocked until it is fixed (proposal §5).
- **T12:** the elevated shell is the agent's own user. H.0 closes the known vectors; a separate admin account would be stronger (owner choice).
- Admin-locked leftovers in rollback were not fixture-tested. R.3 stops and lists them.
- The R1.1 delta has not had a second independent re-review.
- Local commit `e75cfd9` (not pushed) still contains the Windows username. Rewriting history needs an owner decision.

## Flags

SECURITY_BOUNDARY_NATIVE = PASS (CP-A scope, 2026-12-05) · A5_SECURITY_GATE = HOLD · LIVE_PUBLISHING_READY = NO · OAUTH_LIVE = NOT_RUN · LIVE_UPLOAD = NOT_RUN · NATIVE_SCHEDULING_LIVE = NOT_RUN · HUMAN_PLAYBACK = PENDING_OWNER · MACOS = NOT_RUN · FACEBOOK_LIVE = BLOCKED · TIKTOK = MANUAL_REQUIRED · EXTRA_COST = $0 · A6 = NOT_STARTED

## Token / cost

EXTRA_COST = $0. No external AI, OAuth or canary calls. One reviewer subagent (S0 re-review). One heavy suite at a time (mutation rerun). Stage 1 build about 12 min; owner build about 12 min.

## Next (owner)

1. **A2:** choose the release:
   - (a) the owner build `6cc3bee2…8de7`, with `$Rel = 'E:\Downloads\wr-studio\.tmp\wr-release-2\e4fb23a15bb4cbdd80c0821b75777963c66957e7'` (recommended);
   - (b) fix the script and rebuild both, for a byte-identical digest.
2. **A3:** run proposal §4.2 (H.0, 2.0–2.7) yourself in an elevated shell, typing your own `$Rel` and `$Digest`.
3. **A4:** approve the native probes (dummy secrets only).

## A2 closed (owner GO "CP-A.A2", 2026-12-05)

- **Accepted release:** owner build `6cc3bee2233d50277a7f63c954c932f50da9292d32cd3e045eb2e5ebd6508de7` (commit `e4fb23a`, `.tmp\wr-release-2\…`).
  - Condition 1 PASS: the 2 pnpm state files are identical after normalizing install time and build path; no code references them.
  - The scripts were not changed and nothing was rebuilt. **Backlog A7:** deterministic Stage 1 build. See `../evidence/cp-a/a2-acceptance.txt`.
- **Focused re-review of the elevated blocks:** 1 P0 and 4 P1, all fixed. See `../evidence/cp-a/a2-review-r12.txt`.
  - P0: PSReadLine was planted in the user's Documents before H.0. The shell is now started from `cmd /d` with a clean module path.
  - The fixes are tested non-elevated, except the R.3 inbox freeze, which is DOC_VERIFIED only.
- **New proposal R1.2: `9f53fef693f483f5aa8204368c5a8e4885e5fc63eb6ad4f6a20405e8e53855fb`.** It replaces R1.1 for Stage 2. **No P0/P1 open.**
- N8 stays a mandatory blocker before checkpoint D/OAuth.
- **Next: A3**, owner-run, following `A3_HUONG_DAN.md`. It needs the owner's approval of R1.2 by the digest above. Stage 2 has not run.

## A3 approval

- Owner approved proposal **R1.2** (`9f53fef693f483f5aa8204368c5a8e4885e5fc63eb6ad4f6a20405e8e53855fb`) in chat on 2026-12-05 ("Duyệt R1.2"), for the owner to run Stage 2 per `A3_HUONG_DAN.md`.
- The agent runs nothing elevated. Native probes (A4) need a separate approval.

## R1.3: one-paste A3 (owner request, 2026-12-05)

- Proposal **R1.3 `e039cb397913a4c309dc4a1a3c590b3c8b8b9547e94041a320beea26383bc9ff`** = R1.2 plus the one-paste variant. No Stage 2 block changed. **It supersedes R1.2 `9f53fef6…`, so a new approval is needed.**
- `cp-a/A3_ONE_PASTE.ps1.txt`, SHA-256 `a95cd4d9737aa6254cd36f29770eeadeea8c915699f6141d52f2a98e4cdf7fdb`:
  - generated from H.0 and 2.0–2.7, and regenerating it gives the same hash;
  - it parses;
  - under a non-elevated test it stops at H.0 with no root and no user created.
- Guide: `A3_HUONG_DAN.md`, section "CÁCH NHANH". The file is hash-checked, then copied to the clipboard, then pasted once.

## R1.4: A4 prepared (2026-12-05)

- **Proposal R1.4 `3ffa7dc87ffbd5dac16ff7f0f01a5d76563084bdd769f0a22e38e3520f324373`** supersedes R1.3. Changes:
  - A4.0 creates dummy secrets: a random `data\owner.key`, which checkpoint C must rotate, and a vault sentinel;
  - A4.1 re-hashes the deployed release and runs the N8 path check;
  - P.1 reuses the 2.1 password;
  - A4 one-paste `cp-a/A4_ONE_PASTE.ps1.txt` (`3fa42086…910e`).

  The A3 one-paste is unchanged (`a95cd4d9…`, verified by regenerating it).
- The agent probe checks admin membership through ADSI.
- First owner attempt at A3: the window was not elevated, and H.0 stopped it (`not elevated`). Nothing was created (verified: no root, no user). The guide now opens the elevated `cmd /d` through Task Manager.
- **Owner to-do:** `cp-a/OWNER_CHECKLIST.md`. **ChatGPT handoff:** `cp-a/CHATGPT_HANDOFF.md`.

## A3 + A4 approval

- Owner approved **R1.4 (`3ffa7dc87ffbd5dac16ff7f0f01a5d76563084bdd769f0a22e38e3520f324373`) and A4** (C1, C2) in chat on 2026-12-05 ("Duyệt R1.4 + A4").
- Scope: the owner runs the A3 and A4 one-pastes in an elevated window. The agent then runs the agent-side probe (non-elevated). Dummy secrets only.

## A3 + A4 result (2026-12-05)

- The owner opened the elevated `cmd /d` from Task Manager and ran the 4 hardening lines. Each one-paste was then run through a single-line verifier that checks the R1.4 hash and the one-paste hash before running it.
- **A3:** H.0 and 2.0–2.7 all OK; `A3 ALL OK`; deployed digest `6cc3bee2…8de7`.
- **A4:** A4.0 (dummy key and sentinel), A4.1 (re-hash matches), `P.1 PASS`, `A4 ADMIN PART DONE`.
- **Agent side:** 25/25 PASS.
- Receipts: `../evidence/cp-a/a4-owner-run.txt`, `a4-probe-agent.json`, `a4-probe-publisher.json`. Host, user and machine SID are redacted.
- **Decision C3** (record `SECURITY_BOUNDARY_NATIVE`): recorded as PASS for the CP-A scope, because every required probe passed. The limits are in `../NATIVE_BOUNDARY_PROBE_REPORT.md`.
- The dummy `E:\wr-publisher\data\owner.key` must be rotated at checkpoint C.

## Independent review and owner decisions (2026-12-05)

**Verdict (ChatGPT document review, accepted by the owner): CP-A ACCEPTED WITH LIMITATIONS.** Accepted as reported:
- agent 25/25 and P.1 12/12;
- `SECURITY_BOUNDARY_NATIVE = PASS` (CP-A scope);
- proposal R1.4;
- owner-built release `6cc3bee2…8de7`;
- `EXTRA_COST = $0`.

A3/A4 are not to be re-run, and `wr-publisher` is not to be re-created. The deployment is kept as is. No CP-A.R1/R2 phase will be created.

**Reviewer questions answered:**

| Q | Answer |
|---|---|
| 1. `cmd /d` + preset `PSModulePath` + environment sanitization | Accepted for CP-A, with dummy credentials. **Not** full protection against same-user HKCU influence. T12 must be closed before checkpoint D/OAuth |
| 2. Dummy `data\owner.key` | Kept until checkpoint C and marked **TEST_ONLY**: it must never authorize a live publication. Checkpoint C must rotate it and invalidate every dummy approval |
| 3. R.3 inbox freeze / rollback | A targeted native rollback rehearsal on a disposable fixture, before or at the start of checkpoint C. Never roll back or destroy the live publisher |

**Owner decisions:**

| # | Decision |
|---|---|
| C4 | (a): keep the local git history and do not rewrite it now. Push no branch or history that contains `e75cfd9` until the owner approves a plan for the personal data |
| C5 | Agreed in principle: a separate Administrator account `wr-admin` before checkpoint D, separating administration from the agent's environment. An exact proposal (rights, rollback) comes before any action. The current Windows account is not to be demoted |
| C6 | (a) preferred: OS-level ACL protection, with a protected placeholder plus native adversarial tests, proposed first. Nothing is created and no ACL is changed until it is approved. The Node permission model is defense-in-depth only and never the sole N8 fix |

**C6 first check (read-only, 2026-12-05):**
- `E:\node_modules` and `E:\package.json` do not exist, `NODE_PATH` is empty, and no project lives at the `E:\` root.
- `E:\.pnpm-store` exists; it is a pnpm content store, not a Node resolution path, so a placeholder would not affect it.
- **Design finding:** the `E:\` root grants `Authenticated Users` Modify on itself and, inherited, on new children. So:
  - the placeholder must have inheritance disabled, explicit SYSTEM/Administrators ACEs only, and an Administrators owner; otherwise the agent could delete or rename it;
  - `E:\` gives no FILE_DELETE_CHILD to users, so a non-inherited placeholder cannot be removed by the agent;
  - the agent can still create *new* files at `E:\`, so `E:\package.json` needs its own placeholder (or proof that Node ignores it here).
- The adversarial tests must cover:
  - delete, rename, write and ACL/owner change of both placeholders by the agent;
  - a junction or symlink swap;
  - a resolution probe as `wr-publisher` showing that the release resolves only inside `app\`.

**Moved to checkpoint C** (each needs its own approval):
- the TEST_ONLY key rotation and invalidation of dummy approvals;
- the native rollback rehearsal;
- the N8 placeholder proposal and its tests (blocker before D);
- the `wr-admin` proposal (blocker before D);
- the bounded inbox reader, DPAPI, the publisher identity check and the live executor wiring.

**Next:** checkpoint B, a short guide in `../checkpoint-b/HUONG_DAN_B.md`. It is not started and needs its own GO.
