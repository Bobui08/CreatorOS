# WR-01.A1 — Architecture and schema (as built)

Scope: A1 core, **simulation only**. Everything here describes code at the reviewed commit; see `A1_HANDOFF.md` for SHAs.

## Layout (spec §12.1 + ADR-A1-06)
```
apps/
  server/     Fastify loopback HTTP facade + embedded worker + serves dashboard (127.0.0.1:4410)
  worker/     standalone worker process (no owner authority)
  cli/        `wr` command (owner authority from <dataDir>/owner.key)
  mcp/        stdio MCP server (least privilege, no owner authority)
  dashboard/  React 19 + Vite SPA talking only to the HTTP API
packages/
  contracts/  Zod schemas, canonical JSON + sha256, error codes, state machines, policy allowlists; JSON Schema export
  storage/    Db interface over node:sqlite, migrations, scope type, path containment
  core/       clock/time, principals + OwnerAuthority, host state, registry, plans/approval/gate, queue, budget,
              artifact store, keychain interface, backup/transfer
  agents/     subprocess runner, fixture + disabled live providers, persistent router, capability discovery
  publishing/ SimPlatform (non-idempotent), intents, publisher + reconcile, platform variants
  production/ LumReels adapter interface + MockLumReels, fixture QA (FIXTURE_ONLY, no real render in A1)
  research/ planner/ analytics/   fixture/STUB implementations of FR02/FR04/FR10 contracts
  service/    AppService (single application service) + workflow DAG + worker loop
  testing/    fixtures (Work Rewired channel, fictitious channel B), temp-dir helpers
tests/ integration/ stress/ mutation/ e2e/
```
Dependency direction: `contracts ← storage ← core ← {agents, publishing, production, research, planner, analytics} ← service ← apps/*`. The dashboard depends only on the HTTP API.

## Runtime model
- One `AppService` instance per process owns a `Db`, a `Clock`, an `ArtifactStore`, optional `OwnerAuthority` and the workflow deps. HTTP, CLI, MCP and workers call the same methods, so validation and domain rules are shared; privilege differs by principal.
- Durable queue in SQLite: claim = `BEGIN IMMEDIATE` + lease + monotonically increasing `fence`; every completion re-asserts `(job, fence, worker)` ownership; expired leases are recovered (`RETRYABLE`, or `RECONCILE_REQUIRED` for side-effect jobs, or `FAILED_FINAL` when the durable attempt budget is spent).
- Workflow per slot: `research → script → render → qa → metadata → publish-<platform>… → analytics`. Publish jobs are side-effect jobs (max 6 attempts) and never blindly replayed.
- Workers reconcile held destinations at startup before claiming (spec §6).
- Live adapters: `DisabledLiveAdapter` (agents) and SimPlatform only (publishing). `startRun({live:true})` → `LIVE_DISABLED` for every principal.

## Schema (migrations M0001 + M0002, forward-only with checksums)
Tables (all `STRICT`; content-scoped tables keyed and FK'd on `(workspace_id, channel_id, …)` — F-18):
`workspaces, host_state, channels, accounts, brand_revisions, plans, authorizations, runs, jobs, job_deps, attempts, checkpoints, agent_attempts, provider_state, artifacts, releases, publish_intents, receipts, sim_remote_objects, audit_events, budget_ledger, metric_snapshots, alerts, settings, sim_calls, capability_snapshots` (+ `schema_migrations`).

Triggers: `plans_immutable`, `plans_no_delete`, `authorizations_immutable`, `authorizations_revoke_only` (APPROVED→REVOKED only), `authorizations_no_delete`, `intents_identity_immutable`, `intents_version_regate`; append-only triggers on receipts, audit, budget, artifacts, releases, agent_attempts and brand_revisions.

Migration rules: checksum of every applied migration is verified on open; a DB with a newer schema than the code is refused (`SCHEMA_TOO_NEW`); a failing migration rolls back and leaves the old DB intact (A1-T04).

## Security model and threat model (CR-01)
| Boundary | Enforcement | Test |
|---|---|---|
| Owner vs others | Owner principal only via `OwnerAuthority.mintOwner` (WeakSet); `requireOwner` on approve/revoke/regate/channel create/edit/export/activate/emergency clear/publish-run | A1-T06, A1-T16, A1-T20 |
| Approval integrity | HMAC seal over canonical scope, re-verified by `publishGate` (~20 reasons) | A1-T06-01..04 |
| HTTP | loopback bind; Host allowlist (DNS rebinding); login token → HttpOnly SameSite=Strict session; mutations need session + `x-wr-csrf` + allowed Origin; no CORS; control token for shutdown | A1-T16 |
| MCP | stdio only; refuses to start with owner authority; 5 tools (`channels.list, plan.propose, research.propose, production.request_simulation, jobs.status`); no approve/publish/secret/activate | A1-T16 |
| Agents | per-attempt dirs with copied inputs; env allowlist; role tool allowlist; no shell; two-stage timeout + hard deadline; bounded output; output validated (containment, no links, size, schema, identity) | A1-T09, A1-T10 |
| Paths | `assertSafeRelPath` (traversal, absolute, drive, UNC, ADS, reserved names, trailing dot), real-path containment (junction/symlink) | A1-T05, A1-T10, A1-T14 |
| Budget | `$0`: METERED/UNKNOWN billing blocked before dispatch; reported cost > 0 → VIOLATION alert + `dispatch_halted` | A1-T11 |

**Same-OS-user limitation:** a process with the owner's OS account can read `owner.key` and `wr.db` and thus forge sealed approvals or invoke the owner CLI. A1 tests distinguish API-boundary enforcement (tested) from OS isolation (not provided). Consequence: verdict at best `CORE_READY_WITH_LIMITATIONS`; live paths fail closed.

## Capability matrix (fake vs live)
| Capability | A1 | Live status |
|---|---|---|
| Agent routing (Claude → Antigravity → Codex) | FixtureProvider (fake-agent.mjs subprocess) | DISABLED; S1/S2 NOT_RUN; Codex NOT_INSTALLED |
| Production / render | MockLumReels, fixture QA | LumReels adapter interface only (A4) |
| YouTube / Facebook publish | SimPlatform (SIMULATED) | DISABLED (A5) |
| TikTok | MANUAL_REQUIRED package | no $0 legitimate API path verified |
| Analytics | mock snapshots, null + reason | A6 |
| Keychain | FakeKeychain; OS keychain refuses use | A5 |
| OS scheduler / autostart | not installed | opt-in after verification (later) |

## Platform reconcile limits
Reconcile-by-marker is proven only against SimPlatform. Real APIs may not expose a searchable marker, may lag on readback, or may report schedules differently; those are A5 checks (ADR-A1-03, erratum E-2).
