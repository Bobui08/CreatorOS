# WR-01 A0 — Architecture Decision Records

Status of every ADR: **PROPOSED (A0)**. These are architecture decisions, not verified capabilities. The owner, reviewer or both must accept them before A1. "Fact" means backed by evidence in `evidence/`. "Decision" means a design choice.

---

## ADR-001 Deterministic TypeScript orchestrator, not an AI-prompt state machine
- **Context:** Spec §2 and §12.1. Agents may be unavailable, may hit quota, or may refuse.
- **Decision:** A single Node.js + TypeScript service owns state, locks, budgets, authorization, scheduling and every external side effect. Agents run as subprocess workers that take a `TaskEnvelope` and return files. The router validates those files independently.
- **Alternatives:** (a) a Claude-driven loop as the orchestrator: rejected. The workflow would stop when Claude is unavailable, and state would live in chat history. (b) a Python backend: rejected as a second state owner.
- **Evidence:** the router spike proves 30 cases (`spikes/router`), including failover, refusal stop (sticky across calls), WAITING_AGENT, per-attempt output dirs, a durable attempt budget and resume from a neutral checkpoint.
- **Failure modes:** a router bug blocks every provider. Mitigation: mutation-tested guards and bounded loops.

## ADR-002 Multi-channel isolation from day 1
- **Decision:** Every row, job, artifact path and task carries `(workspace_id, channel_id)`. Composite foreign keys are enforced (`queue.ts`: jobs/intents → channels). Claims are scoped by channel. A task's output must echo its `channelId`, and output adoption rejects any mismatch. Artifact root is `artifacts/<workspace>/<channel>/<content>/<version>/`.
- **Evidence:** tests Q-06 and C2-16 (FIXTURE_VERIFIED).
- **Out of scope:** multi-user SaaS and RBAC beyond a single owner.

## ADR-003 SQLite as the durable queue (no Redis or external queue)
- **Decision:** SQLite in WAL mode on a local disk. Claims run inside `BEGIN IMMEDIATE` with a lease, an `attempt` counter and a monotonically increasing `fence`. Completion is conditional on `fence AND lease_owner`. Receipts are append-only (triggers). Side-effect keys are UNIQUE.
- **Driver:** the A0 spike used built-in `node:sqlite` (Node 24.15.0, SQLite 3.51.3). Node docs mark it **Stability 1.2 Release candidate**. For A1, choose between `node:sqlite` (zero native build) and `better-sqlite3` 13.2.0 (mature, prebuilt binaries for win/mac/linux). **Recommendation:** start A1 on `better-sqlite3` behind a thin `Db` interface and keep `node:sqlite` as a drop-in fallback. Reason: a stable API is worth more than skipping a native build. Requires an owner/reviewer decision. Both are MIT/Node-core.
- **Evidence:** Q-01: 6 OS processes × 60 jobs produced 60 receipts with 0 duplicate **receipts**. Q-02: a crash during a lease leads to a reclaim at fence+1, and the stale commit is rejected. Q-07: a job that keeps crashing is parked FAILED_FINAL after `max_attempts` (FIXTURE_VERIFIED, Windows). Q-03 is sequential (two connections), so true concurrency rests on Q-01 alone.
- **Limit (review F-05):** fencing prevents duplicate *records*. It **cannot** prevent a duplicate *external* call made by a worker whose lease expired mid-call. External duplicate safety relies on publish intent + pre-call intent check + lease heartbeat + reconcile (ADR-006).
- **Limits:** WAL must not sit on a network or sync folder (OneDrive or Google Drive). Single host only.

## ADR-004 Single active host; explicit export/import transfer
- **Decision:** No live sync of SQLite or WAL files. Each workspace has a `host_leases` row (`host_id`, `activated_at`, `publisher_enabled`). Transfer steps: (1) source pause, then a consistent backup through `VACUUM INTO` or the backup API; (2) manifest with SHA-256 of the DB and the artifact inventory; (3) set the source to `publisher_enabled=0` and record it; (4) target import, then hash verify; (5) reconnect secrets on the target; (6) **reconcile remote schedules and unresolved attempts**; (7) owner activates the target. Offline transfer cannot prove the source is disabled, so the owner must supply evidence. Until then the target publisher stays disabled.
- **Status:** design only. Restore was not exercised in A0. It is an A1 acceptance item.

## ADR-005 Agent adapters: capability-first routing, $0 billing gate, refusal never re-routed
- **Decision:** `ProviderAdapter { roles, billing, ready(), command(), classify() }`. Eligibility order: role capability, then billing (`metered`/`unknown` is never eligible when the incremental budget is $0), then circuit state, then readiness, then owner preference (default Claude → Antigravity → Codex). Per-provider bounds: 2 transient retries, 1 repair, 1 cycle per alternate, plus a global `maxAttempts`. POLICY_REFUSAL/PERMISSION_DENIED → WAITING_HUMAN. UNKNOWN → BLOCKED. All providers exhausted → WAITING_AGENT. Checkpoint is written before dispatch and after validated adoption. No cross-vendor session resume. **Refusal/BLOCKED outcomes are sticky:** later `route()` calls return them unchanged until an owner clears them (C2-27). Each attempt writes into its own `a<fence>/` dir, so a leaked superseded process cannot feed the current attempt (C2-28). `maxAttempts` counts across calls (C2-29).
- **Facts (Track C):** Claude Code 2.1.333 is installed, with `-p --output-format json --json-schema`. `--bare` requires an API key, so the router must **not** use `--bare` and must strip `ANTHROPIC_API_KEY` from the child env. `system/init.apiKeySource` can be used as a billing gate. `agy` 1.5.18 is installed at `~/.gemini/bin/agy.exe`, not on PATH. It can exit 0 even when actions were denied, and `useG1Credits` can spend paid credits, so the owner must confirm the setting is off. Codex CLI is **not installed**.
- **Windows:** the timeout kills the process tree with `taskkill /PID <pid> /T /F` (C2-13 verified that the grandchild dies). macOS uses a process group with `kill(-pid)` (NOT_RUN).
- **Hardening for A4:** run each agent in a clean scratch cwd with `--strict-mcp-config` and controlled setting sources, so project hooks and MCP servers do not leak into headless runs.

## ADR-006 Publisher: Composio-first per capability, with native-API exception gated by ADR
- **Facts (Track B, DOC_ONLY):**
  - Composio `YOUTUBE_UPLOAD_VIDEO`/`MULTIPART`/`UPDATE` **do not expose `status.publishAt`, `containsSyntheticMedia` or `selfDeclaredMadeForKids`**. No status-readback tool is visible.
  - Composio `FACEBOOK_PUBLISH_PAGE_REEL` **does** expose `video_state=SCHEDULED`, `scheduled_publish_time` and `is_ai_generated`.
  - TikTok has no managed OAuth, the API has no scheduling, unaudited clients are limited to SELF_ONLY, and the internal-tool rule applies.
  - YouTube revision history dated 2026-11-02 lifts the private-only restriction for unverified projects. `videos.insert` now sits in its own bucket.
- **Decision (proposed):**
  - Facebook Page Reels: Composio (BYO Meta app recommended).
  - YouTube: Composio for upload only if a *private, unscheduled, no-disclosure-field* upload is acceptable. It is not acceptable for the spec, because native schedule and the AI disclosure are required. A **direct YouTube Data API adapter** (official `googleapis` REST, owner's own Google Cloud project and OAuth, token in the OS keychain) is therefore proposed for upload + `publishAt` + `containsSyntheticMedia` + status readback. The spec requires a separate ADR plus owner approval for that adapter (§6, B2). Alternative: test whether Composio "proxy execute" can carry the extra fields (UNKNOWN). **Owner decision required (D-03).**
  - TikTok: **MANUAL_REQUIRED.** Export MP4, caption and disclosure checklist; the owner schedules in TikTok Studio. No browser automation.
- **Reconcile is a DESIGN HYPOTHESIS until A5 (review F-04):** our logical marker must be carried in a real remote field and be searchable. YouTube `videos.insert` has no idempotency key, so one candidate is a marker tag in the description, found by listing our own recent uploads (quota cost to be measured). It is unproven per platform. The fake platform now creates real duplicates on blind retry, and the tests assert one remote object per marker.
- **Invariants (exercised against the fake platform in spike `e2e/domain.ts`):** intent persisted before the remote call; "upload accepted" is not "visible"; only readback promotes a post to REMOTE_SCHEDULED; an ambiguous timeout goes to RECONCILE_REQUIRED with no blind retry; verified destinations are never retried; emergency stop blocks new writes and lists remote schedules that will still go live.

## ADR-007 Approval is a sealed owner record; agents and MCP cannot mint it
- **Decision:** `Authorization` is canonical JSON, and its SHA-256 digest binds plan revision and digest, window, accounts, platforms, formats, claim types, frequency, monetization, policy version and `budgetUsd: 0`. A `Release` manifest binds asset hash, per-platform metadata hashes, QA verdicts, rights and `authDigest`. Gate failure reasons are explicit (`gate()` in spike). Only the `owner-cli` and `owner-ui` actors are accepted. The A1 implementation must enforce this at the **transport boundary** too: approve endpoints are absent from MCP and require a local owner session plus CSRF on HTTP. The actor field alone is not a security boundary.
- **Evidence:** D3-B has 13 negative assertions plus 1 positive (FIXTURE_VERIFIED). **Limit (review F-09):** the digest is an unkeyed SHA-256, so any code could seal a record that claims `owner-cli`. The negative test only catches an honestly labelled agent actor. The real boundary in A1 must be that approval rows can only be written through the owner-authenticated path (MCP/agent code has no write path), tested.

## ADR-008 Security and rights baseline
- Server binds to loopback only. State-changing HTTP needs an owner session token and CSRF protection. MCP over stdio only, with no approval, activation, secret or publish tools.
- Subprocesses use argument arrays with `shell:false`. Path allowlist via realpath containment (`isInside`); output adoption rejects escapes (C2-17).
- Secrets live in the OS keychain (Windows Credential Manager, macOS Keychain) through a small adapter. The A1 library choice is open: `@napi-rs/keyring` or `keytar` (archived). Secrets never go into the DB, logs, prompts or exports.
- Research content is untrusted data and is never executed. Agents get `network: none|read-only` and no publish tools; the validator rejects such tool names (C2-23).
- Rights: LumReels music and SFX are synthesized locally. Kokoro voices are Apache-2.0. Fonts are OFL. GSAP uses its own "No Charge" license (commercial use allowed, not OSI). Product-claim footage must be real screen recordings by the owner (FR06). edge-tts is an online Microsoft service, so it is not used for release audio unless the owner accepts its terms (D-06).

## ADR-009 $0 incremental cost enforcement
- Default `maxIncrementalUsd = 0`. Metered or unknown billing is ineligible (C2-14). Usage marked `UNKNOWN` is not $0 and is recorded as UNKNOWN.
- Composio Hobby: $0 with 100K calls/month, pausing at the cap. Vendor marketing (VENDOR-MKT), not verified on an account.
- YouTube: default quota with no audit needed for upload. Meta: 30 API Reels per 24 hours.
- Electricity, disk and the owner's existing subscriptions (Claude plan, Antigravity plan) are not free. Their quotas are consumed only after owner approval of exact call counts.

## ADR-010 Repository and stack
- New private repo `E:\Downloads\wr-studio` (local only, no remote). LumReels is **used, not modified**. The integration is the LumReels CLI and REST/MCP in `manual` mode: create a job, have our router produce `scene/index.html`, call `submit_scene`, then `render`. The A0 probe called `engine/render.mjs` directly.
- Pin the LumReels commit: local `355da733…` (2026-11-30). Upstream HEAD is `699e9395…` with tag v0.2.0. A1/A4 must re-audit and pin.
- Stack (registry-latest 2026-12-03, not installed): TypeScript strict, pnpm 10.17.1 (installed), Node 24.15.0 (installed), fastify 5.12.8, react 19.3.1, vite 8.4.1, zod 4.6.7, @modelcontextprotocol/sdk 1.32.2, vitest 5.1.2, playwright 1.65.2, @composio/core 0.33.0, better-sqlite3 13.2.0. Every version must be re-pinned with a lockfile in A1.
- Python: none needed in A1. LumReels' own `.venv-tts` stays inside LumReels.
