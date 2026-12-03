# WR-01.A2 — Owner decisions (recorded verbatim in substance, 2026-12-03)

Source: owner's GO WR-01.A2 message with `WR-01.A2_FULL_EXECUTION_PROMPT.txt`. These decisions bind A2. Nothing here
was inferred from tool output or another agent.

| # | Decision | How A2 applies it |
|---|---|---|
| 1 | **S1 Claude canary and S2 agy canary: conditional YES.** At most one model call each, existing subscription only. The exact command must be shown to the owner for approval before each dispatch; otherwise BLOCKED. **Codex: discovery only.** | The exact commands are in `evidence/s0/canary/CANARY_PLAN.md`. They were **not dispatched**, because no per-command owner approval was given during the run, so both are BLOCKED_AWAITING_OWNER_APPROVAL. S2 is also BLOCKED because no headless `agy` CLI is on PATH; only the Antigravity IDE launcher exists. Codex discovery: `codex` was not found on PATH, and no install was attempted. |
| 2 | **Same-OS-user limitation accepted for A2–A3** (A4 conditionally). **A5 Live Publishing stays on HOLD.** | Production adapters stay disabled. `LIVE_PUBLISHING_READY=NO`, `A5_SECURITY_GATE=HOLD`. |
| 3 | **A1-T27 = PASS_WITH_LIMITATIONS. CROSS_PROVIDER_DOCUMENT_REVIEW = COMPLETED. CROSS_PROVIDER_SOURCE_REVIEW = NOT_RUN.** | The flags are carried unchanged into the A2 handoff. The ChatGPT document review is not relabelled as a source review. |
| 4 | **R-04 is P1, FIXED_VERIFIED at fixture level; keep the regression (M47).** | M47 is kept in the mutation harness and re-run in A2 (`evidence/s8/mutation_report_a2.*`). The R-04 integration test is unchanged. |
| 5 | **Start A2 only.** | A3 is not started. A3 gets a plan only (`A3_IMPLEMENTATION_PLAN.md`). |

## Standing constraints from the same message
- Keep the current `node:sqlite`; check the ADR; do not rewrite the database layer without a technical reason. ADR-A1-01 was reviewed and no driver change was made (see `ADR_ADDENDUM.md`).
- Additional operating budget: **$0**. No paid API, no paid source, no tool purchase.
- Do not on your own push to a remote, connect social accounts, call paid APIs, post real videos or activate the scheduler.
- Do not move to WR-01.A3 automatically.
- Prioritise real US market data research, not only mocks. A real dossier was imported into the app (`dossier/`), and its PARTIAL gaps are listed.
