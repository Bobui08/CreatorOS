# WR-01.A1 — ADR addendum and A0 errata

Master Execution Spec v1.1 remains canonical and unchanged. A0 ADRs in `docs/wr-01/a0/ARCHITECTURE_ADRS.md` are preserved byte-for-byte; this addendum accepts, revises or corrects them. Dated 2026-12-03.

## New / revised decisions

### ADR-A1-01 — Storage driver: `node:sqlite` (revises D-02 default)
- **Context:** D-02 preferred better-sqlite3 if a free prebuilt install path exists on this Node/OS. better-sqlite3 13.2.0 has no prebuild for Node 24.15 on Windows; node-gyp needs a global Visual Studio toolchain (a global install the A1 prompt forbids).
- **Decision:** use Node's built-in `node:sqlite` (`DatabaseSync`, online `backup()`) behind the `Db` interface in `packages/storage/src/db.ts`. One driver only; no fallback driver.
- **Consequences:** `node:sqlite` is still flagged experimental in Node 24 (warning printed at startup). Pragmas set on **every** connection: `foreign_keys=ON`, `journal_mode=WAL` (local disk only; UNC and cloud-sync folders refused by `assertSafeDbLocation`), `synchronous=NORMAL`, `trusted_schema=OFF`, busy timeout. Writes use `BEGIN IMMEDIATE` plus savepoints for nesting. Tables are `STRICT`. Revisit if Node marks the API stable or a prebuilt better-sqlite3 appears (A7 release review).

### ADR-A1-02 — Owner authority is an API/transport boundary, not OS isolation (CR-01 / F-09)
- Owner principals are minted only by `OwnerAuthority` (HMAC key in `<dataDir>/owner.key`, created `0600` where supported) and recognised by membership in a module-private `WeakSet`; an object literal `{kind:'owner'}` from a flag, MCP argument or HTTP body is never an owner. Approvals are sealed with the HMAC over the canonical scope; the publish gate re-verifies the seal, so a forged `APPROVED` row written straight into SQLite fails the gate (A1-T06-04).
- **Limitation (accepted for A1, blocks live auto-publish):** any process running as the same OS user can read the key file and the DB and can therefore mint seals. A1 does not claim agent-proof security. Live publisher/agent paths stay fail-closed (`LIVE_DISABLED`). Before any live auto-publish (A5), either OS-level separation (separate principal/service account) or a revised approval model must be demonstrated.

### ADR-A1-03 — Simulated platforms are deliberately non-idempotent (CR-07 / F-04 / F-05)
`SimPlatform` stores remote objects in `sim_remote_objects` and counts calls in `sim_calls`; a blind retry creates a second object. The publisher persists the intent (`UPLOAD_STARTED` + marker + intended schedule) before calling, persists the remote ID immediately, holds ambiguous outcomes as `RECONCILE_REQUIRED`, and reconciles by marker (1 match → adopt; >1 → `BLOCKED` duplicate; 0 → hold until the window passes). This proves the **local** protocol only; real platform reconcile semantics are an A5 hypothesis.

### ADR-A1-04 — Version change requires explicit owner re-gate (F-11, inverts A0 Q-05)
Same logical publish key with a different `version_hash` → `VERSION_MISMATCH`; the DB trigger `intents_version_regate` refuses a silent version change; only `regateIntent` by the owner moves it. A re-run of a slot that regenerates its script therefore holds its publish jobs until re-gated (observed in A1 stress: second run of a shared slot ends `BLOCKED: VERSION_MISMATCH`).

### ADR-A1-05 — Run- and attempt-scoped agent artifact names; orphan quarantine (A1-BUG-03/04)
Agent outputs are stored as `<contentId>/v<version>/<stage>-<runId>-t<seq>.json`. Registered artifacts are immutable (`CONFLICT`). A file on disk with no `artifacts` row (left by a process killed between the file write and COMMIT) is moved to `_quarantine/_orphans` and never adopted.

### ADR-A1-06 — `packages/service` added to the §12.1 layout
The single `AppService` (shared by HTTP, CLI, MCP and worker) lives in `packages/service` to avoid a dependency cycle between `apps/server` and `apps/worker`. All other §12.1 packages exist; later-phase ones are `STUB`/`FIXTURE_ONLY`.

## A0 errata (A0 files are not edited)
| # | A0 location | Erratum |
|---|---|---|
| E-1 | `docs/wr-01/a0/evidence/INDEX.md` | Says 40 tests. 40 was the reviewer's pre-fix run; the final A0 count is **45** (router 30, queue 8, e2e 7), reproduced in A1 S0 (`evidence/s0/a0_spike_tests_rerun.log`). |
| E-2 | ADR-006 "No status-readback tool visible" | Superseded by the corrected platform matrix: `YOUTUBE_GET_VIDEO_DETAILS_BATCH` exposes status/processingDetails (live NOT_RUN). Composio upload/update lack `publishAt` / `containsSyntheticMedia` per the audited schema. Disclosure readback remains an A5 capability check. Platform verdicts unchanged. |
| E-3 | `A1_IMPLEMENTATION_PLAN.md:33`, Q-01 title | "0 duplicate effects" / "exactly once" → read **"0 duplicate local receipts"**. F-04/F-05 are not proof of external idempotency. |
| E-4 | ADR-007 / TRACEABILITY "13 negatives" | D3-B has **12 negatives + 1 positive control**. |
| E-5 | A0_HANDOFF "a test and a mutant for every P1" | F-05 was doc-only and F-04 had no new mutant in A0. A1 adds mutants for reconcile hold and the pre-call intent gate (see `QA_REPORT.md`). |
