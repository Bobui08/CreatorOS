# WR-01 A1 — Implementation Plan (proposed; NOT started)

Scope recommendation: **A1 core only** (spec §13 A1). Every live provider and publisher adapter ships disabled. The spike code in `spikes/` is throwaway and is not imported. A1 re-implements it with Zod, migrations and full tests, using the spikes as executable specifications.

## Preconditions (owner decisions before or at A1 start)
| ID | Decision | Recommendation |
|---|---|---|
| D-01 | Accept repo location `E:\Downloads\wr-studio` (local git, no remote) | accept, or move before the first commit |
| D-02 | DB driver: `better-sqlite3` vs `node:sqlite` (RC) | better-sqlite3 behind a `Db` interface |
| D-03 | YouTube: approve a direct YouTube Data API adapter (owner's Google project) for `publishAt`/disclosure/readback, or accept "Composio upload + manual Studio schedule" | direct API adapter, A5 only, behind ADR-006 |
| D-04 | Approve live smoke S1 (Claude, 1 call) and S2 (agy, 1 call), or keep NOT_RUN | approve in A4, not A1 |
| D-05 | Composio account tier read-only check (no OAuth grant) | A5 |
| D-06 | edge-tts excluded from release audio (Kokoro local only) | accept |
| D-07 | Reddit: manual reading only vs apply for API access | manual |
| D-08 | macOS host availability for native evidence | needed before A7 |

## Repo layout (spec §12.1, unchanged)
`apps/{server,worker,cli,mcp,dashboard}`, `packages/{contracts,core,storage,agents,research,planner,production,publishing,analytics,testing}`, `docs/{spec,handoffs}`, `tests/`. pnpm workspace, TypeScript strict, Node 24 LTS line (pin in `.nvmrc` + `engines`).

## Work breakdown (ordered; each step ends green)
1. **Tooling:** pnpm workspace, tsconfig strict, vitest, eslint (light), lockfile, `pnpm audit` gate, `.gitignore` for artifacts/secrets, CI script `pnpm verify` (local only).
2. **contracts:** Zod schemas for TaskEnvelope/ResultEnvelope, Authorization, Release, PublishIntent, MetricSnapshot, CapabilitySnapshot, API error. Export JSON Schema for agents. Port spike validation tests.
3. **storage:** migration runner (versioned, forward-only, no destructive reset); migration 0001 per DATA_AND_STATE_CONTRACTS §1; `Db` interface; channel-scoped repository functions (no unscoped queries); append-only triggers; backup with `VACUUM INTO` + manifest + SHA-256; restore into a fresh path.
4. **core:** channel registry (2 fixture channels with different brand/locale/niche); immutable brand profile revisions; approval service (owner-only actor at the transport layer, digest binding, revoke); queue with lease/fence (port Q-01..06 + 30+ concurrent claims); job lifecycle incl. pause/resume/retry/reconcile, kill switch; budget ledger with REPORTED/UNKNOWN; audit events; fake clock.
5. **agents:** `ProviderAdapter` interface + router (port C2-01..26). Mock providers only. Real Claude/agy adapters are compiled but `ready()=false` until A4 smoke approval.
6. **production / publishing / analytics stubs:** LumReels adapter interface (mock in A1; real in A4), fake publishers implementing the state machine (port D3*), mock analytics with null+reason.
7. **service layer + interfaces:** one `AppService`; fastify on 127.0.0.1 with owner session token and CSRF for mutations; CLI `wr doctor|channel|plan|run|jobs|agent status|publish preview|reconcile|pause|export|import` (dry-run default); MCP stdio facade with list/plan.propose/research/produce/status only (test that approve/activate/publish do not exist).
8. **simulated vertical slice:** topic → mock research → router (fallback) → mock render (or the pinned LumReels probe hash) → QA → 3 variants → fake publish (partial failure, retry only failed) → reconcile → mock analytics, for **two channels** without cross-talk.
9. **dashboard shell:** React + Vite: Channels, Calendar, Jobs, Settings, Agent Health. Active channel is always visible and FAKE/LIVE is labelled. It reads persisted state only. Playwright smoke at desktop and mobile widths.
10. **handoff:** A1_HANDOFF.md, test report, SHA256SUMS, Windows status; macOS NOT_RUN unless a host is provided.

## A1 acceptance (from spec §13, with tests mapped)
Fresh-DB migration and a compatible fixture DB; shared contracts across API/CLI/MCP (contract tests); cross-channel read/write denied; wrong account refused; stale lease fenced; crash/restart keeps queued work; 2 simultaneous claims → 1 owner; $0 lock denies metered provider; agent cannot approve or publish (MCP surface test + HTTP auth test); local backup → restore → hash match; safe import (target publisher disabled until reconcile); ≥30 concurrent simulated claims, 0 duplicate effects; fixture E2E; Playwright UI smoke; Windows and macOS status recorded separately.

## Carried-over review findings (INDEPENDENT_REVIEW.md) that A1 must close
| ID | A1 requirement |
|---|---|
| F-01/F-02/F-03 | Port spike fixes: sticky WAITING_HUMAN/BLOCKED with an owner-only clear; per-attempt output dirs, plus moving superseded dirs aside or making them read-only after a timeout; durable attempt budget in the DB; `jobs.max_attempts` → FAILED_FINAL |
| F-05 | Before any external call: re-read the publish intent state inside the lease, heartbeat-renew the lease, persist the remote ID immediately. Document that fencing cannot stop external duplicates |
| F-09 | Approval rows writable only through the owner-authenticated path. Test that MCP and agent code have no write path. Consider an HMAC with an owner-held key outside agent reach |
| F-11 | `upsertIntent` with a different `version_hash` returns `VERSION_MISMATCH` and requires an explicit re-gated version transition |
| F-12 | Persist provider circuit/auth state. Act on a reported cost above budget (halt + alert). Canonical digests everywhere |
| F-13 | Per-role tool **allowlist** (not regex denylist) |
| F-16 | Hard deadline after the timeout kill (destroy stdio, resolve); a Windows Job Object option; macOS process-group test |
| F-17 | Add the missing spec §4 envelope fields |
| F-18 | Channel scope required on every repository call; `(ws, ch)` on receipts and intents |
| F-07 | True parallel-claim test with a cross-process barrier |

## Explicitly NOT in A1
Real agent calls, Composio connection, OAuth, uploads, LumReels production renders (beyond reusing the A0 probe), research scraping, OS scheduler, Python worker.

## Estimated size
About 6–9k LOC TypeScript including tests. The spike code (~1.1k LOC) de-risks the hardest invariants. Measure; do not promise.

## A2–A7 preparation notes (from A0)
- A2: competitor outlier = views/day of the video vs the same channel's median of same-format videos in the same age window (exclude the target; minimum n recorded; confidence lowered when n<10). Google Trends via manual CSV import. Reddit manual.
- A4: LumReels integration via `make --mode manual --json`, then `submit_scene`, then `render`. Pin the LumReels SHA; run with `LUMREELS_SKIP_UPDATE=1`; one heavy render per host (probe: 72 s for 5 s 1080×1920 draft quality, so measure `looks`/`delivery` plus audio).
- A5: YouTube per D-03; Facebook via Composio with a capability snapshot; TikTok manual export package.
- A6: YouTube Analytics separate country / age-gender reports; never join them.
