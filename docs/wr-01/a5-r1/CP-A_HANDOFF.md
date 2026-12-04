# WR-01.A5.R1.CP-A: handoff

**Verdict: CP-A A1 DONE (Stage 1 built); A2–A5 pending.** Steps 1–3 of the GO are done. Steps 4–7 (Stage 1 build, Stage 2, native probes) wait for the owner approvals A0–A4 (`NATIVE_BOUNDARY_PROPOSAL_R1.md` §0). There are no native probe receipts yet.

**New approval digest: proposal R1.1, SHA-256 `9bddb8e62971eb2088d0174109c0b75544b4e7b865f7f78417a21ead585745fc`.** The R1 digest `d4fa748f…c672` is **withdrawn**; do not reuse it.

## What changed

1. **Independent re-review of N1–N9:**
   - N3, N4, N6, N7 FIXED.
   - N1, N2/N5, N8, N9 PARTIAL.
   - 3 new P1 findings: cmd AutoRun runs elevated; the elevated shell is the agent's own user (profile, modules, PATH); the publisher password was typed into an agent process.

   All are fixed in R1.1 except N8 timing (P2, open; checkpoint D is blocked until it is fixed). See `QA_AND_REVIEW.md` §3.
2. **Rollback tested on a disposable fixture (CR-A5R1-03).** The test **caught a real defect**: `robocopy /MIR` (with `/XJ`, `/XJD /XJF` or `/SL`) deletes the contents *behind* a junction. The R1.1 draft used it to empty the tree, so it was replaced by `rmdir /s`, which the test shows never enters links. The final R.0, R.P and R.3 blocks: 7/7 PASS (`evidence/cp-a/rollback-fixture.txt`).
3. **CR-A5R1-01..07:**

| CR | Done |
|---|---|
| 01 integrity is not trust | §4.1: source, lockfile, reproducible-build and pre-credential trust checks. Stage 1 writes `<commit>.provenance.txt` (commit, tree, lockfile, node, builder SID) and forces `verify-store-integrity` |
| 02 redeploy | §6.1: swaps `app`/`runtime` only; user, `data`, `vault`, `logs` and DB untouched; previous release kept as `.prev`; new digest = new approval |
| 03 partial-deploy recovery | 2.2 writes `deploy-state.json`; R.P handles the no-record case; fixture-tested |
| 04 checkpoint ↔ stage order | §0 A0–A5 table; canary plan checkpoint A synced |
| 05 effective permissions | Agent-side script plus P.1 test each right by really acting as that identity (P.1 added root, inbox and deploy-record checks) |
| 06 T01 audit | QA T01: both A5 doc updates listed with old and new hashes |
| 07 mutation per run | QA §2 table. M178–M206 re-run on final code: **29/29 killed**; all of M178–M232 killed on the final code |

## Still open (honest)

- N8: Node module resolution can reach agent-writable `E:\node_modules` while P runs. The fix needs either an owner-approved item at `E:\` or the Node permission model (checkpoint C).
- T12: the elevated shell is still the agent's own Windows user. H.0 closes the known vectors (profile, modules, PATH, PATHEXT, App Paths, cmd AutoRun), but per-user COM and similar HKCU hooks remain. The strongest fix is a separate local admin account for A3, P.1, launch and rollback. Creating it is the owner's choice and needs its own approval.
- Administrator-locked leftovers in rollback are not fixture-tested (it would need an ACL change outside scope). R.3 stops and lists them.
- The R1.1 changes have not had another independent re-review.
- **Privacy note:** the local commit `e75cfd9` (not pushed) contains the Windows username in `NATIVE_BOUNDARY_PROPOSAL_R1.md` line 18. It is redacted from this commit on. History still holds it, which matters only if pushed. Rewriting history needs your decision.

## Flags (unchanged)

- SECURITY_BOUNDARY_NATIVE = NOT_RUN, A5_SECURITY_GATE = HOLD, LIVE_PUBLISHING_READY = NO.
- OAUTH_LIVE = LIVE_UPLOAD = NOT_RUN.
- EXTRA_COST = $0, A6 = NOT_STARTED. Checkpoints B–F need separate approval.

## Next (owner)

**A0:** approve R1.1 by the SHA-256 above, **and** the Stage 1 scope:
- the agent runs `build-release.ps1` non-elevated at the CP-A commit;
- it writes only `E:\Downloads\wr-studio\.tmp\wr-release\`;
- it uses an offline pnpm install from the existing store.

Optionally, also decide on the separate admin account (T12) and the N8 option (a).

## A1 result (after owner approval of A0, 2026-12-04)

- Stage 1 built non-elevated at commit `e4fb23a15bb4cbdd80c0821b75777963c66957e7`, exit 0.
- **RELEASE DIGEST `e99f459fb0843a0e7d7affa0d50685e51eae9fa41c886081107f94277362ebb9`**, 37,440 files, 0 links. Lockfile hash matches the commit.
- Provenance: `E:\Downloads\wr-studio\.tmp\wr-release\e4fb23a15bb4cbdd80c0821b75777963c66957e7.provenance.txt`.
- The first three attempts failed on real `build-release.ps1` defects, fixed in commits `b7eaea5` and `e4fb23a`. All three failures were fail-safe. Details are in `evidence/cp-a/a1-stage1.txt`. The proposal R1.1 digest is unchanged, but the build commit is `e4fb23a`, not the CP-A commit `a5b8f2c`: review the two script fix diffs at A2.
- **Next, A2 (owner):** review the source and decide on release trust. Ideally, run a second build of `e4fb23a` with no agent running; it must give the same digest.
