# WR-01.A5.R1: native boundary probe report (S2)

**S2 = BLOCKED: checkpoint A0–A4 not yet approved (R1.1 proposal, CP-A).** No Windows user was created, no ACL was changed, nothing was executed elevated, and no probe ran against `E:\wr-publisher` (it does not exist). `SECURITY_BOUNDARY_NATIVE = NOT_RUN`, `A5_SECURITY_GATE = HOLD`.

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
| T08 native cross-user deny/allow | NOT_RUN (BLOCKED) |
| T09 native credential sentinel | NOT_RUN (BLOCKED). Sentinel codec tests PASS in fixture only |
| T10 malicious inbox/IPC | NOT_RUN natively. The bounded inbox reader is specified, not implemented |

**CP-A (R1.1):** the `-AsPublisher` mode was removed from the script. It prompted for the wr-publisher password inside an agent process and an agent-writable script, so the agent could capture it. The publisher probe is now block P.1, run in the hardened Administrator shell.
