# WR-01.A5 — resume checkpoint

The prompt is `E:\Downloads\WR-01.A5_FULL_EXECUTION_PROMPT_FOCUSED.txt`, delivered with "GO WR-01.A5" (owner message on 2026-12-04). Spec: `docs/spec/WR-01_MASTER_EXECUTION_SPEC_v1.1.md` §WR-01.A5.

## Constraints (verbatim intent)
- **Cost and external actions:** $0 extra. No social account connection, OAuth consent, external AI agent call, credit purchase, owner-DB upgrade, real upload (private/unlisted included), scheduler activation or remote push.
- **Gate flags:** HUMAN_PLAYBACK stays PENDING_OWNER for master 59254f06…ca68. A5_SECURITY_GATE = HOLD. LIVE_PUBLISHING_READY = NO.
- **Render:** concurrency 1, and no Win+V render.
- **Approach:** REUSE > EXTEND > BUILD > DEFER. No new framework, DB or swarm. At most 2 tracks with disjoint files, one reviewer.
- **Delivery:** commit locally only, then stop. Do not start A6.

## S0 (DONE 2026-12-04 ~12:30) — `evidence/s0/preflight.txt`
- **HEAD:** b57f1325c750bd16223768da4a1ba3166ef99823 (tree 917f4b1d…). This is the R1 final plus the canary-1 fix commit. R1's main commit is 184927ab…
- **Content hash:** at HEAD 3666d2f7…fbd4 (284 files). R1's reported final hash 5658070d…9d9e was taken at 184927a; the b57f132 canary fix changed `agent-claude-cli.ts`, its test and the canary script. That fix was verified with `pnpm verify` 313/313.
- **Engine and owner data:** LumReels 355da733 is unchanged, and the owner's `package-lock.json` change is kept. The owner `.wr-data` stat is identical to the A4 record.
- **Locks:** none.
- **Canary status (CR-R1-02/06):**
  - R1 canary 1 was approved and run by the owner, but the CLI rejected the JSON Schema draft before any model call, at cost 0. Its marker is consumed.
  - Canary 2 (digest 1db28dce…) is NOT approved. Do not dispatch it.
  - LIVE_CREATIVE_WORKFLOW_VERIFIED = NOT_VERIFIED. LIVE_FAILOVER_VERIFIED = NO.
- **MP4 identity (CR-R1-01/07):** the standalone MP4 f0385e12…5f95 is not the workflow master 59254f06…ca68. Keep both identified.
- **Quota at S0:** the 5-hour window is at 88% (resets 07:20Z) and the weekly window at 69%. Heavy work starts after the reset.

## Existing code to reuse (A1)
- `packages/publishing/src/{intents,publisher,sim-platform,variants}.ts`: intents with a version-hash regate, executePublish/reconcileIntent with ambiguous → held, and a SimPlatform fault model.
- Tables in `packages/storage/src/migrations.ts`:
  - accounts, authorizations, releases;
  - publish_intents (identity-immutable trigger and version regate);
  - receipts, sim_remote_objects, sim_calls, capability_snapshots.
- Use the existing jobs/attempts lease and fence. Keep the schema at v5; add a migration (v6) only if unavoidable. The owner DB stays v3 and is never migrated.

## Plan
1. **Lead: freeze the contracts.** Add `packages/contracts/src/publishing-a5.ts` with:
   - DestinationIntent states (the 14 states in the prompt, mapped to the existing intent states through an ADR);
   - MetadataManifest plus per-platform variant schemas;
   - the PublisherAdapter contract (capabilities, validate, prepare, initiate, status, schedule, cancel, reconcile → typed BLOCKED/MANUAL_REQUIRED/UNSUPPORTED);
   - the CapabilityRecord evidence levels (DOC_VERIFIED, FIXTURE_VERIFIED, LIVE_READ_VERIFIED, LIVE_WRITE_VERIFIED, BLOCKED, UNSUPPORTED);
   - the ReleaseAuthorization binding fields.
2. **Track R (subagent, docs and web only, no code).** Verify the official docs for S3 Composio, the YouTube Data API (videos.insert, resumable upload, publishAt, containsSyntheticMedia, audit/private-lock, quota), Facebook Page/Reels (Graph version, upload phases, scheduling), and TikTok Content Posting (audit, Direct Post, creator_info, consent, AI disclosure).
   - Output: `docs/wr-01/a5/evidence/capability/*.md` plus `capability.json`, with URL, date, version and an evidence level for each claim.
   - No account-linked queries.
3. **Track P (subagent, code).**
   - S2 metadata engine (deterministic, per-destination, disclosure guards, edit diff → invalidation).
   - S4/S5 adapters with fixture transports, no network.
   - S6 TikTok manual export package.
   - Files: `packages/publishing/src/{metadata,adapters/*,manual-export}.ts` and their tests.
4. **Lead S1: security.**
   - Threat model.
   - Publisher boundary: a contract with a deny-by-default live gate.
   - Owner-approval binding: the exact release manifest, with expiry and revocation.
   - Immutable publisher spool: copy and verify bytes, junction/symlink defence.
   - Fake keychain plus a redaction check.
   - Local API CSRF/origin checks.
   - Native isolation with a separate OS principal needs owner approval (a new local user / ACL), so it is NOT_RUN. Document the exact setup steps and keep the security gate on HOLD.
5. **Lead S7:** per-destination durable states on the existing queue, idempotency key, UNKNOWN_REMOTE_STATE reconcile, UTC plus IANA timezone with a DST policy, missed-slot policy, kill switch.
6. **Lead S8:** extend the CLI (`wr publish …`), MCP read/propose only, and minimal dashboard additions with E2E smoke.
7. **S9:** the YouTube private-upload canary plan (not executed), plus the fixture demo (2 channels; YouTube OK; Facebook ambiguous → reconcile; TikTok manual; restart without duplicates).
8. **Acceptance:**
   - pnpm verify, A0, E2E, stress with ≥120 publishing jobs per seed and 30 competing claims;
   - targeted mutants;
   - fresh reviewer and re-check;
   - docs (A5_HANDOFF, SECURITY_AND_CAPABILITY_MATRIX, PUBLISHING_CONTRACT_AND_CANARY_PLAN, QA_AND_REVIEW, TOKEN_AND_COST_REPORT), SHA256SUMS;
   - local commit.

## Next command after resume
Read this file, then step 1. Start Track R in the background as soon as the contracts are frozen (it does not depend on them; it can start first).

## Progress checkpoint (2026-12-04 ~14:35 local)
- **Step 1 DONE.** Contracts frozen in `packages/contracts/src/publishing-a5.ts`, exported from the contracts index.
- **Track R:** its files were written before the agent hit the 5 h quota:
  - `evidence/capability/{composio,youtube,facebook,tiktok}.md` and `capability.json` (78 claims: 54 DOC_VERIFIED, 11 UNKNOWN, 9 UNSUPPORTED, 4 BLOCKED).
  - Still to do: review the files (unreviewed subagent output) and fill any gaps.
- **Track P:** resumed after the reset and is running. It owns only:
  - `packages/publishing/src/a5/*`;
  - `packages/publishing/test/a5-{metadata,adapters,manual-export}.test.ts`.
- **Lead S1 DONE, 18/18 tests** (`test/a5-security.test.ts`, `test/a5-harness.ts`):
  - `src/spool.ts`: content-addressed copy, junction/ancestor-link/outside-root refusal, TOCTOU dev/ino/mtime check, re-hash on every dispatch.
  - `src/release-approval.ts`: owner-only, HMAC-sealed, stored as append-only receipts. Covers HUMAN_PLAYBACK, RELEASE_APPROVAL, revoke, and consume, which binds the approval to one intent.
  - `src/dispatch.ts`:
    - the live gate;
    - `a5DispatchProblems`, the full pre-dispatch gate;
    - `AdapterBridge`, which implements the A1 `PublishPlatform`;
    - `dispatchA5` / `reconcileA5`;
    - `projectA5` (ADR-A5-01).
- **A1 extended (no migration):**
  - `PublishPlatform` interface, `DefiniteRefusal`, `AmbiguousOutcome.remoteId` (early id), a readback `mismatch`, and a PROCESSING outcome. Marker-search-unsupported now gives HELD, never SAFE_TO_RETRY.
  - New transition: RECONCILE_REQUIRED → PROCESSING.
  - `workflow.ts` maps PROCESSING to a RECONCILE_REQUIRED job.
  - `vitest packages/publishing tests/integration` 180/180 passed after these changes.
- **NEXT:**
  1. Integrate Track P's adapters and run the dispatch tests with the real fixture adapters and FixtureRemote: YouTube ok, Facebook ambiguous → reconcile, TikTok manual, restart without duplicates.
  2. Service/CLI/MCP wiring (S8).
  3. Stress, mutants, review, docs, commit.

## Checkpoint 2 (~15:00 local)
- **Track P done:** `src/a5/*` with 59 tests.
- **Fixture demo test:** `test/a5-demo.test.ts` passes. Writes JSON evidence when `WR_A5_DEMO_OUT` is set.
- **Service and interfaces:** `PublishingA5Service` is exposed through the CLI (`wr publish …`), MCP (4 read/propose tools), HTTP routes and the dashboard Publishing view.
  - E2E `tests/e2e/publishing.spec.ts`: desktop and mobile pass.
  - Interface tests: `tests/integration/publishing-a5-interfaces.test.ts`.
- **Stress:** `tests/stress/publishing-a5-stress.ts`. Seed 11 passed: 125 jobs, 30 claimers, 0 violations.
- **NEXT:**
  1. Mutants M178+.
  2. Full verify, A0, E2E, A5 stress (3 seeds) and A1 stress.
  3. Reviewer.
  4. Docs: A5_HANDOFF, PUBLISHING_CONTRACT_AND_CANARY_PLAN, QA_AND_REVIEW, TOKEN_AND_COST_REPORT, plus SHA256SUMS.
  5. Commit.

## Final checkpoint (2026-12-04 ~15:45 local): A5 COMPLETE, STOPPED
- **Verdict:** A5_CORE = PASS_WITH_LIMITATIONS. Security gate HOLD, LIVE_PUBLISHING_READY = NO, A6 NOT_STARTED. See `A5_HANDOFF.md`.
- **Independent review:** 0 P0, 2 P1 (both fixed, then re-reviewed as FIXED). P2 and P3 dispositions are in `QA_AND_REVIEW.md` §4 and §7.
- **Regression:**
  - pnpm verify: 402/402 tests;
  - A0: 45/45;
  - E2E: 42/42;
  - A5 stress: 3/3 seeds, 0 violations;
  - A1 stress: 3/3 seeds;
  - mutants: 28/29 killed (M202 survived; the reason is documented).
- **Delivered as:** a local commit on `main`, not pushed. Its hash is printed in the commit output and is the first line of `git log` after b57f1325.
- **NEXT:** nothing starts automatically. The owner decides on the items in A5_HANDOFF §6:
  1. native isolation approval;
  2. human playback of 59254f06…ca68;
  3. the separate YouTube private canary plan;
  4. Claude canary 2, kept separate;
  5. Facebook App Review and the TikTok audit.
- **To resume:** read `A5_HANDOFF.md` §5–§7. Do not start A6 without an explicit owner GO.

## External review received (2026-12-04)
- **ChatGPT verdict:** A5_CORE_READY_WITH_LIMITATIONS, ENGINEERING ACCEPTED. Master TECHNICAL_QA = PASS.
- **Decisions and findings:** the owner decisions and CR-A5-01…16 are in `E:\Downloads\wr-studio\docs\wr-01\a5\EXTERNAL_REVIEW_DISPOSITION.md`.
- **NEXT:** WR-01.A5.R1 (MINIMAL EDITION). **Wait for the owner's full execution prompt**; no implementation before it.
