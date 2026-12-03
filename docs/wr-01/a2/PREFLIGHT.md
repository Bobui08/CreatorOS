# WR-01.A2 — Preflight (S0)

Recorded 2026-12-03. Host: Windows 11 Home 10.0.26340, Node v24.15.0, pnpm 10.17.1.

## Source baseline (verified locally, not assumed)
| Item | Value |
|---|---|
| Repo | `E:\Downloads\wr-studio`, branch `main` |
| HEAD at A2 start | `d5224716d2c072cece98f3ab080652a97c82f68c` (docs-only A1 handoff commit on top of A1 final code `32afffe3d5bbfc09b496c6d56da4dfdf40d7f130`) |
| Tree at A2 start | `533fb4a530ff8b723802a70f430e165c85ebd38b` |
| A0 | `6731867e90ab609e93f5d33898d8426fb7997941` (ancestor) |
| Remote | `origin https://github.com/Bobui08/CreatorOS.git` (no credentials in the URL). **Nothing fetched or pushed in A2.** |
| Worktree at start | clean apart from untracked A2 inputs |
| A1 evidence | `docs/wr-01/a1/SHA256SUMS` verified: every entry OK, exit 0 (`evidence/s0/a1_sha256sums_check.txt`) |
| LumReels (A0 dependency, read-only) | HEAD `355da7331bab9d9f02ae70cec415de9a3de0766d`, with the owner's own `package-lock.json` modification (1 file, +4/−7) preserved. Read-only status recorded before (`evidence/s0/lumreels_before.txt`) and after (`evidence/s9/lumreels_after.txt`). Never fetched, updated or rendered. |

## Baseline reproduction on the A2-start tree (new executions, not historical copies)
| Command | Exit | Duration | Result |
|---|---|---|---|
| `pnpm verify` | 0 | 72 s | lint OK (63 files), typecheck OK, vitest **189/189**, dashboard build OK — `evidence/s0/baseline_verify.log` |
| `pnpm test:a0` | 0 | 23 s | A0 regression green (node --test) — `evidence/s0/baseline_a0.log` |
| `pnpm test:e2e` | 0 | 147 s | Edge **18/18** (desktop + mobile) — `evidence/s0/baseline_e2e.log` |

The first E2E baseline run wrote into the immutable A1 evidence folder (default `EVIDENCE_DIR`). Those files were restored with `git checkout -- docs/wr-01/a1/evidence`. Fix **A2-F01**: E2E output now defaults to the untracked `.tmp/e2e`, and committed phase evidence is written only via an explicit `WR_E2E_EVIDENCE_DIR`.

## Carry-over checks
- **CR-A1-01 driver:** ADR-A1-01 was read: `node:sqlite` with WAL on local disk only, `assertSafeDbLocation`, and online `backup()`. It is kept unchanged and no rewrite was made. The A2 migration v3 is additive (13 STRICT tables), forward-only and checksummed. Migration and backup tests are in `tests/integration/research.test.ts` (A2-T02).
- **CR-A1-02 process discipline:** a single heavy-suite lease was added (`tests/heavy-lock.ts`), used by mutation, both stress harnesses and the E2E global setup/teardown. A live holder is never killed, a stale lock is recovered explicitly, and release is owner-only. Test: `tests/integration/heavy-lock.test.ts`. A1-FLAKE-02 was not reproduced in the A2 runs and stays tracked as backlog (see QA_REPORT).
- **CR-A1-03:** A1-T27 = PASS_WITH_LIMITATIONS, unchanged (OWNER_DECISIONS #3).
- **CR-A1-04:** local commits only. Secret and private-path scan before commit (`evidence/s9/secret_scan.txt`). `.wr-data/`, `.tmp/`, DB files, `owner.key`, `.env` and raw copyrighted dumps are git-ignored or not produced.
- **R-04 (P1):** regression test unchanged; mutant M47 re-run in A2.
- **D-4 sticky POLICY_REFUSAL:** A1 tests unchanged and passing in the A2 suite.

## Resources and concurrency
- One heavy suite at a time, enforced by the lease from S8 on.
- Real-research web reads were done by one subagent during S1–S6, bounded and read-only.
- No render, no live provider, no scheduler. Live publishing stays disabled.
