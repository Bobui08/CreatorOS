# WR-01.A5.R1.CP-A: handoff for independent review (ChatGPT)

Repository: `E:\Downloads\wr-studio`, local commits only. Read these files in order:
1. `cp-a/CP_A_HANDOFF.md`: status, digests and open items.
2. `NATIVE_BOUNDARY_PROPOSAL_R1.md` (R1.4, `3ffa7dc8…4373`). Focus on §4.2, §4.3, §6 and §7.
3. `evidence/cp-a/a2-review-r12.txt`: the focused review (1 P0 and 4 P1, all fixed).
4. `evidence/cp-a/a1-stage1.txt`, `a2-reproducibility.txt`, `a2-acceptance.txt`: release build and trust.
5. `cp-a/A3_ONE_PASTE.ps1.txt` (`a95cd4d9…`) and `cp-a/A4_ONE_PASTE.ps1.txt` (`3fa42086…`). Both are generated mechanically from the proposal blocks.
6. **A3/A4 done (2026-12-05), all PASS:** `NATIVE_BOUNDARY_PROBE_REPORT.md` ("CP-A A4 result") and `evidence/cp-a/a4-owner-run.txt`, `a4-probe-agent.json`, `a4-probe-publisher.json`.

## What changed since the CONDITIONAL GO A2

| Item | Result |
|---|---|
| A2 condition 1 | PASS. The pnpm state files differ only in time and build path; owner build `6cc3bee2…8de7` accepted; A7 backlog |
| A2 condition 3 (focused re-review) | **P0:** PSReadLine autoload from the user's Documents runs agent code in the elevated shell before H.0. **Fixed:** elevated `cmd /d`, COR_/COMPLUS_ cleared, `PSModulePath` preset; H.0 refuses non-admin module paths. Tested non-elevated |
| A2 condition 4 | N8 remains a mandatory blocker before checkpoint D/OAuth |
| Owner usability | One-paste A3 and A4 (stop at the first error). Elevated `cmd /d` is opened through Task Manager "Run new task" with administrative privileges, because the first owner attempt was not elevated and H.0 stopped it safely |
| A4 additions | A4.0 dummy secrets (random `data\owner.key`, vault sentinel) so the key and credential probes are meaningful. A4.1 re-hashes the deployed release. P.1 reuses the 2.1 password |
| Agent probe | Admin-membership check moved to WinNT ADSI |

## Questions for the reviewer

1. Is the `cmd /d` + preset `PSModulePath` launch sufficient against same-user HKCU influence for this checkpoint, given T12? Other residual vectors: per-user COM, `HKCU\Environment` (other variables), console host settings.
2. A4.0 writes a dummy `data\owner.key` that checkpoint C must rotate. Is that acceptable, or should A4 delete it after P.1?
3. The R.3 inbox freeze is DOC_VERIFIED only. Is a native rollback rehearsal needed before checkpoint C?

## Flags

SECURITY_BOUNDARY_NATIVE = PASS (CP-A scope, 2026-12-05) · A5_SECURITY_GATE = HOLD · LIVE_PUBLISHING_READY = NO · OAUTH_LIVE = NOT_RUN · LIVE_UPLOAD = NOT_RUN · NATIVE_SCHEDULING_LIVE = NOT_RUN · HUMAN_PLAYBACK = PENDING_OWNER · MACOS = NOT_RUN · FACEBOOK_LIVE = BLOCKED · TIKTOK = MANUAL_REQUIRED · EXTRA_COST = $0 · A6 = NOT_STARTED

## Review outcome (2026-12-05)

CP-A ACCEPTED WITH LIMITATIONS. Answers and owner decisions C4–C6 are recorded in `cp-a/CP_A_HANDOFF.md` under "Independent review and owner decisions". Next: checkpoint B (`checkpoint-b/HUONG_DAN_B.md`), not started.
