# WR-01.A1 — Traceability and acceptance matrix

Counts below come from the vitest JSON report of the final run (see `QA_REPORT.md` for the exact run, SHA and counts). "File" paths are repo-relative.

## Acceptance matrix A1-T01..T27
| ID | Requirement (short) | Evidence / tests | Verdict |
|---|---|---|---|
| A1-T01 | A0 baseline reproduced, evidence protected, Git SHA recorded | `PREFLIGHT.md`; `evidence/s0/*` (45/45 tests, 21/21 mutants); A0 SHA256SUMS 55/56 (only `.gitignore`, intentional) | PASS |
| A1-T02 | Toolchain: lockfile install, typecheck, lint, build, free deps, no global changes | `pnpm verify` (lint + 2 typechecks + vitest + vite build); `evidence/s7/*` | PASS (see QA_REPORT) |
| A1-T03 | Contracts across API/CLI/MCP, canonical hash, tamper | `tests/integration/contracts-migrations.test.ts` A1-T03-01..07; JSON Schema export `--check` | PASS |
| A1-T04 | Migrations: fresh, prior fixture, failure preserves DB, FKs per connection | same file A1-T04-01..05 | PASS |
| A1-T05 | Isolation: 2 channels × 2 workspaces, second channel w/o code, path escape incl. real junction | `tests/integration/isolation-approval.test.ts` A1-T05-01..04 | PASS (POSIX symlink NOT_RUN) |
| A1-T06 | Approval: actors, session/CSRF/Origin/Host, stale/revoked/version, direct-DB forgery | A1-T06-01..04 + A1-T06-HTTP (`interfaces.test.ts`) | PASS (OS-level isolation not provided — ADR-A1-02) |
| A1-T07 | Queue: barrier with real processes, stale fence, durable heartbeat/retries | `tests/integration/queue-crash.test.ts` A1-T07-01..02 | PASS |
| A1-T08 | Crash recovery at 5 points + poison job | same file, 6 tests (real process kill) | PASS |
| A1-T09 | Router: A0 C2-01..30 ported + circuits, sticky refusals, durable budget, restart | `packages/agents/test/router.test.ts` (42 tests, C2-01..C2-30 + C2-27b) | PASS |
| A1-T10 | Subprocess: late writer, stale dir, junction escape, timeout + escaped descendant, bounded output, env, no shell | `packages/agents/test/subprocess.test.ts` (15) | PASS on Windows (macOS process group NOT_RUN) |
| A1-T11 | Billing $0: metered/unknown refused pre-dispatch; cost > 0 halts + alert; UNKNOWN ≠ $0 | `packages/agents/test/billing.test.ts` A1-T11-01..06 (05/06: review R-06, D-4) + C2-14 | PASS |
| A1-T12 | Publish identity / version / non-idempotent fake / reconcile / no replay / auth failure | `packages/publishing/test/publish-identity.test.ts` A1-T12-01..16, `auth-failure.test.ts` A1-T12-17..18; `tests/integration/review-fixes.test.ts` (R-03, R-05, R-07, R-08, R-10, N-2, N-5, N-6, D-1) | PASS |
| A1-T13 | Schedule: DST, US/VN/UTC, year boundary, missed grace, pause, restart, readback, kill switch | `packages/core/test/time.test.ts` A1-T13-01..13 | PASS |
| A1-T14 | Backup/restore: manifest/hashes, tamper/missing/schema/path/link rejection, parity, no secrets/WAL | `packages/core/test/transfer.test.ts` A1-T14-01..15 | PASS |
| A1-T15 | Host transfer: deactivation, target disabled, reconcile mandatory, dual activation | same file A1-T15-01..03; `review-fixes.test.ts` R-01/R-02 (real CLI export → import → activate → re-approve), R-11, N-1 | PASS (A1-FLAKE-01 root cause fixed) |
| A1-T16 | Interfaces: HTTP/CLI/MCP share contracts; MCP list; unauthenticated owner actions denied; loopback | `tests/integration/interfaces.test.ts` A1-T16-01..05, `cli-parse.test.ts` | PASS |
| A1-T17 | Dashboard in a real browser, desktop + mobile, full flow incl. restart | `tests/e2e/dashboard.spec.ts` (Playwright + Edge) → `evidence/s5/e2e/` | PASS 18/18 (Edge only) |
| A1-T18 | Full E2E two channels | `tests/integration/e2e-vertical-slice.test.ts` A1-T18-01 | PASS |
| A1-T19 | Analytics contract | `packages/analytics/test/snapshots.test.ts` A1-T19-01..06 (+ A1-BUG-05 ×2) | PASS |
| A1-T20 | Security: allowlist, inert data, redaction, keychain, live mode via any transport, static route | `tests/integration/security.test.ts` A1-T20-01..06 | PASS |
| A1-T21 | Stress: ≥120 jobs, ≥30 contending claims, 6 processes, 3 seeds, kills, restart | `tests/stress/run-stress.ts` → `evidence/s5/stress_{11,23,37}.json` | PASS 3/3 |
| A1-T22 | Mutation: A0 21 + A1 critical guards, attributable kills | `tests/mutation/run-mutations.ts` → `evidence/s5/mutation_report.json` | PASS: A1 53/53 (incl. M44–M53 review fixes), A0 21/21 |
| A1-T23 | Regression: 45 A0 cases traced, A0 suite run separately | table below; `pnpm test:a0` | PASS |
| A1-T24 | Optional provider smoke | — | NOT_RUN (no consent); Codex NOT_INSTALLED |
| A1-T25 | Cross-platform | `CROSS_PLATFORM_CHECKPOINT.md` | WINDOWS_VERIFIED; MACOS NOT_RUN |
| A1-T26 | No unauthorized effects | `evidence/s7/no_side_effects.txt` (LumReels before/after, no push, live flags off) | PASS |
| A1-T27 | Independent final review | `INDEPENDENT_REVIEW.md` (round 1: NO_GO_A1), `FINAL_RE_REVIEW.md` (rounds 2–3: no open P1/P2) | PASS_WITH_LIMITATIONS (same-vendor reviewers; cross-provider NOT_RUN) |

## A0 → A1 regression map (A1-T23, 45 cases)
| A0 case | A1 equivalent |
|---|---|
| C2-01 … C2-30 (router, 30) | `router.test.ts` "A1-T09 C2-NN …" — every number ported 1:1 (plus C2-27b) |
| Q-01 60 jobs / 6 processes / 0 duplicate receipts | A1-T21 stress (≥145 jobs, 6 processes, duplicateReceipts = 0) |
| Q-02 crash after claim; higher fence; stale owner cannot commit | A1-T07-02, A1-T08 before-commit |
| Q-03 sequential claims (labelled non-concurrent) | A1-T07-01 (real barrier, true concurrency) |
| Q-04 receipts append-only | A1-T04-05 |
| Q-04b unique side-effect key | A1-T04-05, A1-T12-16, stress duplicateReceipts |
| Q-05 duplicate submission same intent (**inverted** for version change) | A1-T12-01 (same version → same intent), A1-T12-02..03 (different version → VERSION_MISMATCH + re-gate) |
| Q-06 channel-scoped claim | A1-T05-02, stress crossChannel checks |
| Q-07 poison job FAILED_FINAL | A1-T08-poison |
| D3 full fixture flow | A1-T18-01 |
| D3-B gate negatives (12 + 1 positive) | A1-T06-01..04 |
| D3-C crash after remote accepted → reconcile, no duplicate | A1-T08 after-call-before-remote-id, A1-T12-13..14 |
| D3-D auth failure; emergency stop lists remote schedules | A1-T12-17..18 (auth), A1-T13-11, A1-T13-13 (emergency stop) |
| D3-E unsupported native schedule not silently posted now | A1-T18-01 (TikTok → MANUAL_REQUIRED package), A1-T13-07 (publishAt ≥ 15 min), A1-T13-09 |
| T-01 timezone | A1-T13-01..05 |
| T-02 offline restart / missed / no flood / pause | A1-T13-06, A1-T13-08, A1-T13-12 |
The A0 spike suite itself is preserved unmodified and run separately (`pnpm test:a0`).

## Functional requirement coverage (A1 subset)
| FR | A1 status | Tests |
|---|---|---|
| FR01 Workspace/channel registry | IMPLEMENTED | A1-T05, A1-T16, A1-T17 |
| FR02 Research | STUB (`fixtureResearch`, inert text) | A1-T20-01 |
| FR03 Competitor intelligence | NOT IN A1 (A2) | — |
| FR04 Planner | FIXTURE plans + real versioned proposal/approval | A1-T06, A1-T13 |
| FR05 Agent router | IMPLEMENTED (fixture providers; live DISABLED) | A1-T09..T11 |
| FR06 Production | MOCK (MockLumReels) | A1-T18 |
| FR07 QA | FIXTURE QA, never production PASS | A1-T18, C2-18 |
| FR08 Platform metadata | IMPLEMENTED (3 variants, version hash) | A1-T12, A1-T18 |
| FR09 Publisher | SIMULATED only | A1-T08, A1-T12, A1-T13, A1-T21 |
| FR10 Analytics | MOCK + contract | A1-T19 |
| FR11 Learning | NOT IN A1 (A6) | — |
| FR12 Operations | IMPLEMENTED (dashboard, CLI, MCP, kill switch, backup/restore) | A1-T13, A1-T14..T17 |
