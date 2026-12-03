# WR-01.A1 — Data and state contracts (as built)

Canonical source: `packages/contracts/src/*.ts` (Zod). JSON Schema exports: `packages/contracts/schemas/*.schema.json` (40 schemas; regenerate with `pnpm schemas:export`, drift check with `node packages/contracts/scripts/export-schemas.ts --check`). Hashes use `canonicalJson` (sorted keys, no whitespace) + SHA-256, independent of property order (A1-T03).

## Job state machine (`packages/contracts/src/states.ts`)
| From | Allowed to |
|---|---|
| QUEUED | RUNNING, PAUSED, CANCELLED, BLOCKED |
| RUNNING | SUCCEEDED, RETRYABLE, WAITING_AGENT, WAITING_HUMAN, BLOCKED, RECONCILE_REQUIRED, MANUAL_REQUIRED, FAILED_FINAL, CANCELLED |
| RETRYABLE | RUNNING, PAUSED, CANCELLED, FAILED_FINAL |
| WAITING_AGENT | QUEUED, CANCELLED |
| WAITING_HUMAN | QUEUED (only PERMISSION_DENIED resolved by the owner; POLICY_REFUSAL never), CANCELLED |
| BLOCKED | QUEUED, CANCELLED |
| RECONCILE_REQUIRED | SUCCEEDED, RETRYABLE, BLOCKED, MANUAL_REQUIRED, CANCELLED |
| MANUAL_REQUIRED | SUCCEEDED, CANCELLED |
| PAUSED | QUEUED, CANCELLED |
| FAILED_FINAL | QUEUED (owner retry only; adds attempt budget; audited) |
| SUCCEEDED, CANCELLED | terminal |

Claimable: QUEUED, RETRYABLE (with `next_run_at` ≤ now and all dependencies SUCCEEDED). A QUEUED job behind a held/failed dependency stays QUEUED by design (counted as "waiting on held upstream" by the stress harness, not lost).

## Publish intent state machine (per destination)
| From | Allowed to |
|---|---|
| LOCAL_QUEUED | UPLOAD_STARTED, MANUAL_REQUIRED, BLOCKED, MISSED_SCHEDULE, CANCELLED |
| UPLOAD_STARTED | UPLOAD_ACCEPTED, RECONCILE_REQUIRED, LOCAL_QUEUED (definite pre-call failure only), BLOCKED |
| UPLOAD_ACCEPTED | PROCESSING, REMOTE_SCHEDULED, PUBLISHED, RECONCILE_REQUIRED, BLOCKED |
| PROCESSING | REMOTE_SCHEDULED, PUBLISHED, RECONCILE_REQUIRED, BLOCKED |
| RECONCILE_REQUIRED | UPLOAD_ACCEPTED, REMOTE_SCHEDULED, PUBLISHED, LOCAL_QUEUED, BLOCKED |
| REMOTE_SCHEDULED | PUBLISHED, RECONCILE_REQUIRED |
| MANUAL_REQUIRED | MANUAL_DONE, CANCELLED |
| BLOCKED | LOCAL_QUEUED, CANCELLED |
| MISSED_SCHEDULE | CANCELLED, LOCAL_QUEUED |
| PUBLISHED, MANUAL_DONE, CANCELLED | terminal |

Intent identity `(workspace, channel, content, destination, account)` is immutable (trigger). A different `version_hash` for the same identity → `VERSION_MISMATCH`; only an owner `regate` changes the version (trigger `intents_version_regate`). `REMOTE_SCHEDULED` is set only after a fixture readback whose schedule equals `remoteScheduledFor`; a mismatch is held.

## Agent task / result envelopes (spec §4, F-17)
`TaskEnvelope`: `schemaVersion, workspaceId, channelId, runId, taskId, stage, role, instructions, inputs[{ref, sha256, bytes}], expectedOutput{schemaId, file, maxBytes}, permittedPaths{read, write}, permittedTools, networkPolicy, providerPreferences, deadlineMs, maxAttempts, budget{reservationId, maxUsd=0}, checkpointRef, dependencies`. Strict (unknown keys rejected). `ResultEnvelope` is a discriminated union on status. Output schemas: `wr.research-notes/1`, `wr.script/1` (both carry `taskId` + `channelId`; mismatch = cross-channel rejection). Same `taskId` with different content → refused (immutable task).

## Error contract
Every API/CLI/MCP error is `{ code, message (safe, redacted), retryable, evidenceId?, state?, details?, correlationId }`. Codes: `VALIDATION_FAILED, NOT_FOUND, SCOPE_VIOLATION, UNAUTHENTICATED, FORBIDDEN, CSRF_FAILED, ORIGIN_REJECTED, CONFLICT, ILLEGAL_TRANSITION, STALE_FENCE, VERSION_MISMATCH, APPROVAL_REQUIRED, GATE_BLOCKED, EMERGENCY_STOP, PAUSED, LIVE_DISABLED, COST_NOT_AUTHORIZED, PATH_ESCAPE, UNSAFE_DB_LOCATION, SCHEMA_TOO_NEW, MIGRATION_FAILED, TRANSFER_REJECTED, HOST_INACTIVE, RECONCILE_REQUIRED, NOT_IMPLEMENTED, INTERNAL`. Zod failures from any layer map to `VALIDATION_FAILED` (A1-BUG-01). Non-AppError exceptions surface as `INTERNAL` with no internal message.

## HTTP API (loopback, `apps/server/src/http.ts`)
Reads (session required): `GET /api/health, /api/session, /api/overview, /api/settings, /api/budget, /api/audit, /api/agents, /api/channels, /api/channels/:ch, …/plans, …/authorizations, …/calendar, …/jobs, …/jobs/:id, …/intents, …/analytics, …/runs/:runId/preview`.
Mutations (session + `x-wr-csrf` + allowed Origin + loopback Host): `POST /api/session` (login token → cookie), `POST /api/session/logout`, `POST /api/channels`, `PATCH /api/channels/:ch`, `POST …/pause`, `POST …/plans`, `POST …/plans/fixture`, `POST …/plans/:planId/versions/:v/approve`, `POST …/authorizations/:id/revoke`, `POST …/runs`, `POST …/jobs/:id/:action`, `POST …/intents/:id/reconcile`, `POST /api/agents/discover`, `POST /api/system/pause`, `POST /api/system/emergency-stop`, `POST /api/control/shutdown` (control token).
Example error: `403 {"code":"CSRF_FAILED","message":"missing or invalid CSRF token","retryable":false,"correlationId":"…"}`. No route accepts a provider tool name, shell command, SQL or arbitrary path.

## Actor / capability matrix
| Action | Owner (HTTP session / CLI key) | MCP | Worker | Agent |
|---|---|---|---|---|
| Read channels/jobs/status | yes | yes (channels.list, jobs.status) | own claims | no |
| Propose plan / research / simulation | yes | yes (proposal only) | — | no |
| Create/edit channel, brand revision | yes | no | no | no |
| Approve / revoke / regate | yes | no | no | no |
| Start run with (simulated) publish | yes | no (`production.request_simulation` has no publish) | — | no |
| Execute claimed jobs | — | no | yes (fenced) | via router only |
| Reconcile | yes | no | yes (startup, system principal) | no |
| Emergency stop / clear, budget halt clear | yes | no | no | no |
| Export / import / activate | yes | no | no | no |
| Live publish / live agent | **no one** (`LIVE_DISABLED`) | no | no | no |

## Data rules
- Every content-scoped row carries `(workspace_id, channel_id)` with composite FKs; every repository function takes a branded `Scope`.
- Secrets: DB holds only refs `wr/<ws>/<ch>/<platform>/<account>`; values never serialize; export bundles have `secretsIncluded: false`.
- Metrics: value XOR reason (null + reason, never invented zero); country and age/gender are separate dimensions.
- Budget: `budgetUsd` literal 0 in authorization scope; ledger is append-only.
