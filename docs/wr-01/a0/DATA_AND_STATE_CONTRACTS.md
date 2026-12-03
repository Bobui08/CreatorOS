# WR-01 A0 — Data & State Contracts (proposed for A1)

Spike references: `spikes/router/contracts.ts`, `spikes/queue/queue.ts`, `spikes/e2e/domain.ts`, `spikes/e2e/time.ts`. All instants are stored as UTC epoch ms or ISO-8601 `Z`. Each schedule carries an IANA zone (default `America/New_York`). Display uses `Asia/Ho_Chi_Minh` + UTC.

## 1. Tables (A1 migration 0001)
| Table | Key columns | Notes |
|---|---|---|
| workspaces | id | one owner |
| channels | (workspace_id, id) PK; brand_profile_rev, locale, geo_target, age_target_hypothesis, niche, cadence_cap, budget_usd=0 | FK root for everything |
| brand_profiles | (channel_id, rev) | immutable revisions |
| connected_accounts | (channel_id, platform, remote_account_id) UNIQUE; secret_ref (keychain key), scopes, verified_at | **no tokens** |
| host_leases | workspace_id PK; host_id, publisher_enabled, activated_at | single active host |
| source_evidence | id; channel_id; url, retrieved_at, event_at, region, metric_json, definition, confidence, provenance, sha256 | missing = null + reason |
| topics | id; channel_id; score_json, evidence_ids | score never fabricated |
| plan_revisions | (channel_id, rev); digest, window, items_json, status PROPOSED/APPROVED/SUPERSEDED/REVOKED | immutable after approval |
| approvals | id; channel_id; plan_rev, plan_digest, auth_json, digest, actor ∈ {owner-cli, owner-ui}, created_at, revoked_at | sealed |
| content_items | (channel_id, logical_content_id); slot, state | content state machine |
| content_versions | (content_id, version); manifest_sha256, asset_sha256 | immutable |
| task_runs / task_attempts | task_id; fence; provider; error_class; usage_status REPORTED/UNKNOWN; cost | lineage |
| jobs | id; ws, ch; kind; state; lease_owner, lease_expires_at, fence, attempts | queue (spike Q-01..06) |
| assets / rights_manifest | asset_sha256; license, source, proof_ref | block when UNCLEAR |
| qa_reports | (version, kind ∈ technical/semantic); verdict PASS/FAIL/UNKNOWN; reviewer_provider | UNKNOWN ≠ PASS |
| platform_variants | (version, platform); metadata_json, sha256 | |
| release_manifests | id; version; asset_sha256, metadata hashes, qa ids, auth_digest | binds exact bytes |
| publish_intents | UNIQUE(ws, ch, platform, account, logical_content_id, slot); version_hash; state; remote_id | identity ≠ version |
| publish_attempts / receipts | append-only (triggers) | effect_key UNIQUE |
| platform_capability_snapshots | (platform, account, tool, tool_version, checked_at); json | drift disables adapter |
| metric_snapshots | (platform, remote_id, window, captured_at); metric json with definition / null+reason | immutable, revisioned |
| experiments / learnings | hypothesis, variable, metric, window, cohort | |
| budget_ledger | provider, usage_status, amount, authorization | |
| audit_events | append-only | |

## 2. Agent contracts (`wr.agent-task/0.1`, `wr.agent-result/0.1`)
TaskEnvelope fields: `schemaVersion, workspaceId, channelId, runId, taskId, stage, role, inputs[{path, sha256}], expectedOutput{schemaId, file(relative)}, permittedTools[], network, providerPreferences[], deadlineMs, maxAttempts(1..12), budget{maxIncrementalUsd}, dependencies[]`.
ResultEnvelope fields: `status ∈ SUCCEEDED | WAITING_AGENT | WAITING_HUMAN | BLOCKED, reason, outputs[{path, sha256}], provider, attempts[{attemptId, fence, provider, startedAt, endedAt, exitCode, errorClass, usage{status, costUsd?}}], resumedFromCheckpoint`.
Rules: task IDs are immutable (same ID with a different canonical digest → BLOCKED). WAITING_HUMAN/BLOCKED are sticky until an owner clears them. Each attempt gets its own output dir `a<fence>/`. `maxAttempts` is durable across calls. **A1 must add these spec §4 fields missing in the spike (review F-17):** `checkpointRef`, `permittedPaths`, `budget.reservationId`; result `evidenceRefs`, structured `error{class, message, retryable}`, `providerSessionId`, usage detail. Output is adopted only after realpath containment, parse, schema and identity (`taskId`, `channelId`) checks, then hashing. Adoption is fenced by `currentAttemptId`. Agent claims such as `"qa":"PASS"` are ignored.

## 3. Error classes → router action
| Class | Action |
|---|---|
| QUOTA_EXHAUSTED, RATE_LIMIT | open circuit (cooldown) → next eligible provider |
| AUTH_REQUIRED | disable provider until the owner reconnects → next |
| UNSUPPORTED_CAPABILITY | next |
| TRANSIENT_NETWORK, TIMEOUT | ≤2 retries same provider (process tree killed on timeout) → next |
| INVALID_OUTPUT | ≤1 repair → next |
| POLICY_REFUSAL, PERMISSION_DENIED | **stop → WAITING_HUMAN; never alternate** |
| UNKNOWN | stop → BLOCKED (diagnose) |
| all exhausted / none eligible | WAITING_AGENT |
| only metered/unknown billing at $0 | BLOCKED COST_NOT_AUTHORIZED |

## 4. State machines
**Content:** IDEA → RESEARCHED → PLAN_PENDING → PLAN_APPROVED → SCRIPT_READY → RENDERING → QA_PENDING → QA_PASSED → READY. Side states: BLOCKED, WAITING_AGENT, WAITING_HUMAN, QA_FAILED.

**Platform post:** READY → UPLOAD_IN_PROGRESS → (UPLOADED | REMOTE_SCHEDULED [readback only] | PROCESSING) → PUBLISHED_VERIFIED. Side states: MANUAL_REQUIRED, AUTH_REQUIRED, FAILED_RETRYABLE, FAILED_FINAL, RECONCILE_REQUIRED, CANCELLED, MISSED_SCHEDULE, BLOCKED.
- Persist intent **before** the call. Store the remote ID as soon as it is known.
- An ambiguous error after a possible mutation → RECONCILE_REQUIRED. Readback by the logical marker resolves it **(hypothesis per platform until A5: marker field + search method + quota cost must be proven)**. If the marker is not found, stay in RECONCILE_REQUIRED and let the owner decide. Never auto-repost.
- Retrying always uses the same identity. An intentional republish needs a new slot and a new approval.

**Schedule modes:** REMOTE_SCHEDULED (only after readback of the remote id, time and account) vs LOCAL_QUEUED (no promise while offline). On restart: reconcile remote first, then tick the local queue. Past grace (default 30 min) → MISSED_SCHEDULE. At most `maxPerTick` per tick, so there is no catch-up flood. A past `publishAt` is never sent (minimum margin 15 min). DST: a nonexistent local time → reject; an ambiguous one → earliest instant, flagged (T-01).

## 5. Publish gate (all must pass)
Approval actor is the owner; digest is intact; release is bound to this approval; channel and account match; plan revision and digest are unchanged; within the window; platform, format and claim type approved; QA technical and semantic both PASS; rights CLEAR; platform metadata present; frequency limit respected; no emergency stop; and the platform capability is verified for the chosen mode.

## 6. Artifact layout
`artifacts/<ws>/<channel>/<content>/<version>/{script.json, scene/, render/out.mp4, qa/*.json, variants/<platform>.json, release.json}`. Every file is listed in `manifest.json` with its SHA-256. Artifacts stay outside Git. Render retries write a new version and never overwrite a verified artifact.

## 7. Interfaces (A1)
HTTP on loopback (spec §12.4); CLI `wr …` (spec §7); MCP stdio with channel-scoped `research.*`, `plan.propose`, `production.*` and `status.*` only. All three call the same service layer. Errors: `{code, correlationId, retryable, message}`.
