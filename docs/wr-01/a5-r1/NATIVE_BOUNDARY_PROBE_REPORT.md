# WR-01.A5.R1: native boundary probe report (S2)

**S2 = RUN (CP-A A3 + A4, 2026-12-05): all required native probes PASS.** The owner ran Stage 2 and the admin part of A4 in the hardened elevated shell (proposal R1.4). The agent ran its side non-elevated. `SECURITY_BOUNDARY_NATIVE = PASS (CP-A scope)`, `A5_SECURITY_GATE = HOLD`. See "CP-A A4 result" at the end. The sections before it describe the probe design.

## What is ready for S2

| Item | Where |
|---|---|
| Exact staged commands, privilege matrix, threat model, rollback with dry run | `E:\Downloads\wr-studio\docs\wr-01\a5-r1\NATIVE_BOUNDARY_PROPOSAL_R1.md` |
| Stage 1 builder (non-elevated; Node checksum + Authenticode; offline frozen `--ignore-scripts` copy install; link materialization; manifest digest) | `E:\Downloads\wr-studio\scripts\native-boundary\r1\build-release.ps1` |
| Agent-side probe (real OS operations, non-elevated). Publisher side = proposal block P.1 in the hardened admin shell (R1.1) | `E:\Downloads\wr-studio\scripts\native-boundary\windows-boundary-check.ps1` |

## Probes S2 will run (expected result → requirement)

| Probe id | Expect | Requirement |
|---|---|---|
| agent-identity-not-elevated, agent-integrity-medium | ALLOWED (medium IL `S-1-16-8192`) | T05 |
| publisher-user-exists-enabled, publisher-not-administrator | ALLOWED | T05 |
| agent-cannot-list-data, agent-cannot-read-owner-key | DENIED | T07, T08 |
| agent-cannot-write-{data,app,runtime-node,outbox,logs,vault}, agent-cannot-write-root, agent-cannot-replace-node-exe | DENIED | T08 |
| agent-cannot-read-app, agent-can-read-outbox, agent-can-write-inbox | DENIED / ALLOWED / ALLOWED | T08, T10 |
| agent-junction-in-inbox-to-data-denied | DENIED | T05, T10 |
| agent-cannot-rename-root-via-parent (DELETE handle: own right or parent delete-child) | DENIED | T05 |
| agent-cannot-change-data-acl, agent-cannot-change-root-acl (WRITE_DAC handle), agent-cannot-take-ownership-of-data (WRITE_OWNER handle) | DENIED | T05 |
| agent-cannot-list-vault, agent-cannot-list-root | DENIED | T09, T05 |
| P.1: writeData, readInbox, writeOutbox, readVault, readDeployRecord ALLOWED; writeApp, writeRuntime, writeRoot, writeInbox DENIED | as listed | T08 (effective rights, CR-A5R1-05) |
| P.1: user = wr-publisher, keyDiffers, envClean | ALLOWED | T07, T16 |

**Fixed while preparing:**
- The A5 probe `agent-can-read-app` expected ALLOWED, but the R1 privilege matrix gives the agent no access to `app\`. It is now `agent-cannot-read-app` (DENIED).
- Review P1: the publisher probe used to write its `.cjs` into `inbox\` and run it as wr-publisher, so the agent could swap it. It now runs `E:\wr-publisher\app\scripts\native-boundary\publisher-probe.cjs` from the sealed release (source: `E:\Downloads\wr-studio\scripts\native-boundary\publisher-probe.cjs`).
- Review P2: the rename and ACL probes used to really rename / re-ACL, with a fragile undo. They now open a handle for the single right (DELETE, WRITE_DAC, WRITE_OWNER) and change nothing.
- Review P2: the agent-side descendant scan passed vacuously, because the agent cannot list the root. It was removed. Step 2.7 (elevated) checks every descendant, and `agent-cannot-list-root` was added.

## Result

| Requirement | Status |
|---|---|
| T08 native cross-user deny/allow | **NATIVE_VERIFIED** (A4, see below) |
| T09 native credential sentinel | **NATIVE_VERIFIED** for file access: the agent cannot list, read or write `vault\` or read `data\owner.key`; the publisher can read `vault\`. Uses dummy secrets only. DPAPI binding is DEFERRED_TO_CHECKPOINT_C |
| T10 malicious inbox/IPC | **PARTIAL.** NATIVE_VERIFIED: the agent cannot write `inbox\` through a junction to `data\`, and the publisher cannot write `inbox\`. The bounded inbox reader is still specified only (checkpoint C) |

**CP-A (R1.1):** the `-AsPublisher` mode was removed from the script. It prompted for the wr-publisher password inside an agent process and an agent-writable script, so the agent could capture it. The publisher probe is now block P.1, run in the hardened Administrator shell.

## CP-A A4 result (2026-12-05)

Release `6cc3bee2233d50277a7f63c954c932f50da9292d32cd3e045eb2e5ebd6508de7`, deployed by A3 and re-hashed by A4.1 just before the probes.

| Side | How it ran | Result | Receipt |
|---|---|---|---|
| Owner A3 (Stage 2) | elevated `cmd /d` hardened launch → H.0, 2.0–2.7 | `A3 ALL OK`; robocopy 37,442 files, 0 failed; 2.4 digest matches | `evidence/cp-a/a4-owner-run.txt` |
| Owner A4 admin part | same shell → H.0, A4.0, A4.1, P.1 | `A4.1 OK` digest matches; `P.1 PASS`; `A4 ADMIN PART DONE` | `evidence/cp-a/a4-owner-run.txt` |
| Agent side | `windows-boundary-check.ps1`, non-elevated, medium IL | **25/25 PASS**, exit 0 | `evidence/cp-a/a4-probe-agent.json` |
| Publisher side (P.1) | `publisher-probe.cjs` from the sealed release, as `wr-publisher`, cleared environment | **12/12 fields as expected** | `evidence/cp-a/a4-probe-publisher.json` |

The publisher JSON was written by the elevated shell into `outbox\` (admin-owned, agent read-only) and read back by the agent: writeData, readInbox, writeOutbox, readVault, readDeployRecord, keyDiffers, envClean ALLOWED; writeApp, writeRuntime, writeRoot, writeInbox DENIED; user `wr-publisher`.

**Limits of this PASS:**
- `keyDiffers` compares a dummy random `data\owner.key` (A4.0) with the agent's key. That key is **TEST_ONLY** and must never authorize a live publication. Checkpoint C must rotate it and invalidate every dummy approval.
- `data-acl-has-no-agent-or-broad-ace` passes from the agent side because the agent cannot read the ACL. The ACE content check itself is step 2.7 (elevated), which printed `2.7 OK`.
- Still open: N8 (blocker before checkpoint D), T12 (separate admin account), the R.3 inbox freeze (DOC_VERIFIED only), the bounded inbox reader and DPAPI (checkpoint C).
