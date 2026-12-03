# WR-01.A1 — Handoff for independent review

## Verdict
**CORE_READY_WITH_LIMITATIONS**

| Flag | Value |
|---|---|
| LIVE_PROVIDER_VERIFIED | **NO** (S1/S2 canaries NOT_RUN: no owner consent; Codex NOT_INSTALLED) |
| LIVE_PUBLISHING_READY | **NO** (SimPlatform only; live adapters disabled in code, `LIVE_DISABLED`) |
| WINDOWS_VERIFIED | **YES** — Windows 11 10.0.26340, Node 24.15.0: lint, typecheck, 189/189 vitest, A0 45/45, E2E 18/18 (Edge), stress 3/3, mutation A1 53/53 + A0 21/21 |
| MACOS_VERIFIED | **NOT_RUN** (no host; runbook in `CROSS_PLATFORM_CHECKPOINT.md`) |
| Independent review | Round 1 **NO_GO_A1** (1 P1, 5 P2) → all fixed → rounds 2–3: **no open P1/P2** (same-vendor reviewers; cross-provider review NOT_RUN) |

Why not CORE_READY: the owner authority is not isolated from other processes of the same OS user (ADR-A1-02, CR-01 MITIGATED), no live provider/platform has been verified, macOS not run, review was same-vendor only, and three P3 items remain open (below).

## Repository and commits
| | |
|---|---|
| Location | `E:\Downloads\wr-studio`, branch `main` (local commits only; **not pushed** — `origin/main` is still `6731867`) |
| A1 baseline (A0 end) | `6731867e90ab609e93f5d33898d8426fb7997941` |
| A1 commits | `b8beb48` (core, workflow, interfaces) → `95acd11` (verification; snapshot of review round 1) → `32afffe3d5bbfc09b496c6d56da4dfdf40d7f130` (review fixes + final evidence: **final code**) → the commit adding this handoff and `SHA256SUMS` (docs only) |
| LumReels | untouched: HEAD `355da733…`, only the owner's pre-existing ` M package-lock.json` (`evidence/s7/no_side_effects.txt`) |

## Launch (one line) and URL
```powershell
cd E:\Downloads\wr-studio; pnpm install --frozen-lockfile; pnpm build:dashboard; pnpm wr start
```
Open **http://127.0.0.1:4410** and paste the login token from `.wr-data\run\login.token` (rotates each start). Stop with `pnpm wr stop`. Loopback only, manual start only (no autostart, no scheduler). Details: `RUNBOOK.md`.

## What A1 delivers (simulation only)
Persistent local core (node:sqlite, WAL, STRICT tables, composite `(workspace, channel)` FKs, forward-only checksummed migrations), multi-channel registry, versioned plans with HMAC-sealed owner approvals and a fail-closed pre-call publish gate, durable queue (lease + fence, crash recovery, poison handling), persistent multi-agent router with fixture providers and a $0 billing guard, non-idempotent simulated publisher with pre-call intents and marker reconcile, mock analytics contract, export/import/activate host transfer, HTTP (session, CSRF, Origin/Host), CLI, least-privilege MCP (5 tools), React dashboard.

## Results and evidence
| Area | Result | Evidence |
|---|---|---|
| Acceptance matrix A1-T01..T27 | all PASS except T24 NOT_RUN, T25 Windows only, T27 PASS_WITH_LIMITATIONS | `TRACEABILITY.md` |
| QA (counts, stress table, run history) | see table above | `QA_REPORT.md` |
| Review findings and dispositions | CR/F/N carry-overs, A1-BUG-01..06, R-01..R-12, N-1..N-6, D-1..D-4 | `REVIEW_DISPOSITION.md`, `INDEPENDENT_REVIEW.md`, `FINAL_RE_REVIEW.md` |
| Evidence files | indexed and hashed | `evidence/INDEX.md`, `SHA256SUMS` (`sha256sum -c docs/wr-01/a1/SHA256SUMS` from the repo root) |
| Design | ADRs A1-01..06, errata E-1..E-5, schema, state machines, threat model | `ADR_ADDENDUM.md`, `ARCHITECTURE_AND_SCHEMA.md`, `DATA_AND_STATE_CONTRACTS.md` |
| Owner restrictions applied | no paid API, no external agent call, no social account, no real post, no push, no scheduler | `OWNER_DECISIONS.md`, `evidence/s7/no_side_effects.txt` |

Reproduce: `pnpm verify`, `pnpm test:e2e`, `pnpm test:stress`, `pnpm test:mutation`, `pnpm test:a0` (see `RUNBOOK.md` "Tests and evidence").

## Limitations (known, documented)
1. **Owner authority vs same OS user** (ADR-A1-02): any process running as the same Windows user can read `owner.key` / the DB. API and transport boundaries are enforced and tested; OS-level isolation is not provided.
2. **No live verification**: providers are fixtures (`FIXTURE`), platforms are `SimPlatform`; real billing, auth, scheduling and duplicate behaviour of real APIs are A5 hypotheses (e.g. "auth refusal ⇒ nothing created" holds only in the simulator).
3. **Host transfer**: the owner key is never exported, so every approval must be re-made on the new host (calendar shows REAPPROVAL_REQUIRED; runbook). No global exclusivity across offline copies: activation relies on reconcile plus owner evidence.
4. **Open P3 (fail-closed)**: D-2 (manual reconcile vs reconcilePending settle a held job differently in two edge states), R-10 leftover (MISSED_SCHEDULE intent with an old marker cannot be re-gated; use a new slot), N-2 (core allows re-gating an AUTH_REQUIRED destination, but re-gate is not exposed in CLI/HTTP/UI).
5. **Flakiness**: A1-FLAKE-01 root cause fixed (Windows EPERM on rename); A1-FLAKE-02 (a wall-clock bound in A1-T10 under heavy CPU load) open, P3.
6. **Not run**: macOS, POSIX symlink/process-group branches, cross-provider review, E2E on non-Chromium engines, real render/QA (A4), research/competitor intelligence (A2/A3).

## Pending owner decisions
1. Consent (or not) for the bounded S1 Claude / S2 agy live canaries (exact commands in the A1 prompt §5); Codex install is optional.
2. Accept the same-OS-user limitation for A2–A4, or require OS-level owner isolation before A5 (live publishing).
3. Whether a cross-provider review (e.g. ChatGPT, as planned) of this handoff is sufficient to close A1-T27, or another reviewer is wanted.
4. Whether R-04 (non-owner superseding approvals) should be treated as P1 (round-1 reviewer left this to the owner; it is fixed either way).
5. Approval to start **WR-01.A2** — not started (`A2_IMPLEMENTATION_PLAN.md` is a plan only).
