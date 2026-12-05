# WR-01.A5.R1.CP-C handoff: live transport integration and security hardening

**CP-C = BLOCKED_ON_OWNER.** The engineering and bounded testing are done; the steps that remain each need an exact owner approval. CP-D is **NOT READY** (matrix in `SECURITY_CLOSURE_MATRIX.md`).

- **Commits (local, not pushed):**
  - `9fb9d56`: code and tests;
  - `11c82d9`: spool the master with the binding submission;
  - `cd15ff2`: deploy-record read grant and agent-side scripts;
  - `baf06d2`: bounded retry for atomic renames;
  - plus this docs commit.
- **Release for S7:** commit `baf06d26177ce89db53b2ecc5dbf92d9fe2bd3a1`, digest **`42915b4376ebd431e05fb50c3d1651c965233567d32b420f130275babcc24c3e`**.

## Flags (unchanged)

`A5_SECURITY_GATE = HOLD` · `LIVE_PUBLISHING_READY = NO` · `OAUTH_LIVE = NOT_RUN` · `LIVE_UPLOAD = NOT_RUN` · `NATIVE_SCHEDULING_LIVE = NOT_RUN` · `FACEBOOK_LIVE = BLOCKED` · `TIKTOK = MANUAL_REQUIRED` · `MACOS = NOT_RUN` · `EXTRA_COST = $0` · `A6 = NOT_STARTED` · `HUMAN_PLAYBACK = PASS` (exact master `59254f06…ca68`) · `TRUSTED_BINDING = PENDING_OWNER` · N8 = OPEN · T12 = OPEN.

## What CP-C delivers

| Stage | Result | Report |
|---|---|---|
| S0 baseline | Installed release recomputed = `6cc3bee2…8de7` (Node digest equals the owner build) | `SECURITY_CLOSURE_MATRIX.md` C01 |
| S1 N8 / T12 | Resolve guard and fail-closed placeholder check implemented; N8.1 OS block proposed; T12 options A/B/C (C recommended) | `N8_T12_STATUS.md` |
| S2 rollback rehearsal | Journaled, idempotent update/rollback/resume; 20/20 fixture rehearsal | `RELEASE_UPDATE_AND_ROLLBACK.md` |
| S3 DPAPI vault | CurrentUser, purpose-bound, atomic, no fallback; native under the agent account | `DPAPI_NATIVE_PROBE_REPORT.md` |
| S4 trusted key and binding | DPAPI-sealed key with id; dummy approvals invalid; CR-CPB-01..04 closed in code; real binding pending | `TRUSTED_BINDING_STATUS.md` |
| S5 inbox and startup | Bounded inbox; startup invariants (identity, runtime, environment, digest, ACLs, N8, key) | `SECURITY_CLOSURE_MATRIX.md` C08, C15–C18 |
| S6 executor | `executeLive` through the sync dispatcher, fixture only; uncertain results HELD; live gate unchanged | `LIVE_EXECUTOR_INTEGRATION_REPORT.md` |
| S7 update proposal | Release built and smoke-tested non-elevated; owner one-paste, commands, expected outputs and recovery. **Stopped before the elevated deployment** | `RELEASE_UPDATE_AND_ROLLBACK.md`, `S7_OWNER_ONE_PASTE.ps1.txt` |
| S8 QA | 501/501 tests; 34 mutants killed (0 survived); 3 review rounds; 0 open P0/P1/P2 | `QA_AND_REVIEW.md` |
| S9 | This file, the matrix, evidence `evidence/cp-c/`, `SHA256SUMS` | — |

Two native problems were found before any deployment, in the pre-deployment walk-through, and fixed:
- the binding could not see the master, because the spool was empty;
- an update would have dropped wr-publisher's read access to `deploy-record.json`.

## Owner decisions needed (each one separately, exact text)

1. **S7 update:** approve `S7_OWNER_ONE_PASTE.ps1.txt` SHA-256 `c1fb8306ba890dc70971404de02cb531f358c5bf8021bfb90f70ba9a218f327d` and release digest `42915b4376ebd431e05fb50c3d1651c965233567d32b420f130275babcc24c3e`.
2. **N8.1:** approve creating the protected empty `E:\node_modules` (block in `N8_T12_STATUS.md`). `key-init` refuses until N8 is closed.
3. **key-init:** approve initializing the real publisher key (step 4.3). Rotation is not requested.
4. **CP-B binding:** approve step 4.7: you type the BIND and PLAYBACK phrases yourself. It does **not** authorize an upload.
5. **T12:** choose A, B or C. It is required before CP-D, not before S7.

The agent runs 4.5, 4.6 and 4.9 in a normal shell when you say so. After all five, a short CP-C closure run re-classifies C03, C06–C09, C11 and C24 from PENDING_OWNER.
