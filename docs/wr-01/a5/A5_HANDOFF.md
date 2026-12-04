# WR-01.A5: handoff for owner / ChatGPT review

## Verdict

**A5_CORE = PASS_WITH_LIMITATIONS.** This is the FIXTURE publishing core: security boundary (software layer), metadata engine,
capability evidence, YouTube and Facebook adapters behind a disabled live gate, TikTok manual export, durable states and
reconcile, and UI/CLI/MCP. **It is not publishing readiness.** Nothing was uploaded, scheduled or published, and **A6 has not been started**.

| Flag | Value |
|---|---|
| A5_CORE | **PASS_WITH_LIMITATIONS**: T01–T27 below. T03 is PARTIAL (native isolation NOT_RUN). Limitations are in §5 |
| SECURITY_BOUNDARY_NATIVE | **NOT_RUN**: creating an OS publisher user or ACL needs owner approval. Setup steps are in SECURITY_AND_CAPABILITY_MATRIX |
| A5_SECURITY_GATE | **HOLD** |
| LIVE_PUBLISHING_READY | **NO**: `LIVE_PUBLISHING_ENABLED = false as const`. No live transport exists, and LIVE approvals are refused |
| LIVE_UPLOAD | **NOT_RUN** (including private, unlisted or draft) |
| NATIVE_SCHEDULING_LIVE | **NOT_RUN** (YouTube `publishAt` and Facebook `scheduled_publish_time` were tested on fixtures only) |
| TIKTOK | **MANUAL_REQUIRED**: Direct Post needs an audited app, and unaudited apps are limited to SELF_ONLY |
| HUMAN_PLAYBACK | **PENDING_OWNER** for the workflow master `59254f06…ca68`. The standalone `f0385e12…5f95` is a different file and does not count |
| LIVE_CREATIVE_WORKFLOW_VERIFIED | **NOT_VERIFIED** |
| LIVE_FAILOVER_VERIFIED | **NO** |
| REAL_PLAN_READY | **NO**: no real plan was created, approved or modified |
| WINDOWS_VERIFIED / MACOS | **YES** / **NOT_RUN** |
| COMPOSIO | Documented only (free tier 100k calls/$0). **Not used** for publishing: the YouTube path stages the MP4 in Composio S3 with UNKNOWN retention, and `publishAt` and the synthetic-media flag are missing |
| CLAUDE CANARY 2 | **Not dispatched** (digest `1db28dce…` not approved) |
| EXTRA_COST | **$0 actual** (TOKEN_AND_COST_REPORT) |
| A6 | **NOT_STARTED** |

## Repository and commits

| | |
|---|---|
| Location | `E:\Downloads\wr-studio`, branch `main`. **Local commit only, not pushed.** |
| Baseline (start of A5) | `b57f1325c750bd16223768da4a1ba3166ef99823` |
| Final A5 commit | Recorded in `NEXT_TASK.md` after the commit (a commit cannot contain its own hash) |
| Owner DB | Still v3, never opened for writes. Schema still v5 (ADR-A5-01: the A5 states are a projection, no migration) |
| LumReels engine | `E:\Downloads\lumreels` untouched (HEAD `355da733`; the owner's `package-lock.json` change is kept) |
| A0–A4/R1 evidence | Not modified |

## Acceptance matrix (T01–T27)

| T | Criterion | Status | Evidence |
|---|---|---|---|
| T01 | Baseline, owner DB and engine unchanged | PASS | `evidence/s0/preflight.txt`; schema v5, owner DB v3 untouched; lumreels HEAD unchanged |
| T02 | No secrets, real connections or side effects | PASS | Fixture transports only. Static test: no `node:http/https/net/tls/dns`/`fetch(` under `src/a5`. FakeKeychain secret absent from the DB, receipts, audit and outputs. Secret scan before commit |
| T03 | Threat model and native isolation adversarial evidence | **PARTIAL** | 14-row threat model in SECURITY_AND_CAPABILITY_MATRIX. Native OS isolation is NOT_RUN (needs owner approval), so the gate is **HOLD** |
| T04 | Agent cannot approve through API/CLI/MCP | PASS | `a5-security` T04 (agent/MCP/worker/forged owner), `publishing-a5-interfaces` (service and CLI); MCP has no approve tool. Mutants M178, M196, M197 |
| T05 | Replay, expiry, revoke and schedule edits invalidate the approval | PASS | `a5-security` T05. Mutants M179, M180, M193, M194, M195, M198 |
| T06 | Immutable spool hash; traversal and junction defence | PASS | `a5-security` T06 plus the round-2 TOCTOU test. Mutants M187, M188, M189 |
| T07 | CSRF, Origin, auth and IPC denial | PASS | `publishing-a5-interfaces` HTTP test (401 without session, 403 without CSRF or with wrong Origin, 400 for extra fields); the existing A1 HTTP suite |
| T08 | Credential isolation and redaction | PASS | Credential ref bound to the workspace, channel, platform and account; secret never stored or logged; the fixture transport rejects secret-like refs. Mutant M186 |
| T09 | Correct connected-account binding | PASS | External id is approval-bound, and the identity readback is checked before consume (WRONG_ACCOUNT_IDENTITY). Facebook identity now uses `/me` with the page token. Mutants M184, M185 |
| T10 | Multi-channel isolation | PASS | Wrong-channel manifest or approval refused; 2-channel demo; stress across 2 channels |
| T11 | Metadata schema; unsupported required field blocks | PASS | `a5-metadata`; strict zod schemas; YouTube privacy is the literal `private` |
| T12 | Truthful claims, affiliate and AI disclosure guards | PASS | `a5-metadata`: CLAIM_UNSOURCED, URL guards, affiliate and paid-promotion rules, truncation never drops a disclosure |
| T13 | Documented Composio capabilities and quota/cost gate | PASS | `evidence/capability/composio.md`. Decision: not used for publishing. No account or calls |
| T14 | YouTube adapter fixtures incl. schedule/readback | PASS | `a5-adapters` YouTube describe block (incl. the untrusted session host and the error-mapping table). Mutants M192, M205 |
| T15 | Facebook adapter fixtures incl. processing/readback | PASS | `a5-adapters` Facebook; demo shows ambiguous then reconciled via the early `video_id` |
| T16 | TikTok manual package and policy guard | PASS | `a5-manual-export`; export requires a manifest that passes the current policy |
| T17 | One master, three independent destination intents | PASS | `a5-demo` per channel: YouTube VERIFIED, Facebook ambiguous then VERIFIED, TikTok MANUAL_REQUIRED |
| T18 | Idempotency under duplicate claims and restart | PASS | Stress: 3 seeds × 125 jobs × 30 claimers, 0 violations; demo restart gives ALREADY_VERIFIED with 1 remote object each |
| T19 | Unknown remote effect reconciled without blind retry | PASS | HELD for MARKER_SEARCH_UNSUPPORTED and REMOTE_ID_KNOWN_BUT_NOT_READABLE (review P1-1); A1 simulator kept away from A5 intents (P1-2). Mutants M190, M191, M200, M201 |
| T20 | Success on one destination not repeated when another fails | PASS | Demo and stress: per-destination intents; final re-dispatch is ALREADY_VERIFIED |
| T21 | Cancel/revoke/kill switch with in-flight honesty | PASS | Revoke and emergency stop block new dispatch (M199); remote cancel is UNSUPPORTED and stated in the UI/CLI; "remote effects needing attention" list |
| T22 | UTC, DST, missed slots, native scheduling semantics | PASS (fixture) | UTC storage plus IANA zone; DST and schedule-window tests; MISSED_SLOT_REVALIDATE; instant (not string) schedule compare. Live scheduling NOT_RUN |
| T23 | Rights/plan/master/metadata validated just before dispatch | PASS_WITH_LIMITATION | Full gate in `a5DispatchProblems`; manifest re-validated at approve. Rights, account and approval are caller-supplied objects (review P2-6). Must load from storage before dispatch is wired |
| T24 | Restart and safe host transfer | PASS | Demo restart; stress mid-run restart and stale-fence ghost (32 stale attempts refused); A1 transfer suite unchanged |
| T25 | UI/CLI/MCP parity and restricted permissions | PASS | CLI `wr publish …`; MCP has 4 read/propose tools (allowlist test); HTTP read and revoke; dashboard E2E on desktop and mobile |
| T26 | Final regression, targeted mutation and stress | PASS | See §4 and QA_AND_REVIEW: 28/29 mutants killed (1 survivor explained), stress 3/3 |
| T27 | Independent security review, evidence integrity, truthful flags, handoff | PASS | Fresh reviewer found 0 P0 and 2 P1, both fixed and re-reviewed. SHA256SUMS. These flags |

## 4. Commands (reproduce)

```
pnpm verify
pnpm test:a0
pnpm test:e2e
node tests/stress/publishing-a5-stress.ts --seeds 11,23,37
node tests/mutation/run-mutations.ts --only M178,...,M206 --no-a0 --out <dir> --report <name>
WR_A5_DEMO_OUT=<dir> npx vitest run packages/publishing/test/a5-demo.test.ts
wr publish capabilities | policy | manifest | manifests | diff | playback | playback-status | approve | revoke | queue | dry-run | manual-export | record-manual
```

Regression results: see QA_AND_REVIEW §5.

## 5. Limitations and blockers

1. **Native isolation NOT_RUN.** Creating a dedicated publisher OS user and restricting ACLs on real directories needs owner approval. The gate stays HOLD.
2. **Before `dispatchA5` is wired to any entry point:**
   - load the approval, rights and account from storage by id;
   - re-run `validateManifest` in the gate;
   - re-check pause and revoke inside the A1 transaction;
   - give A5 its own job kind or worker (this also removes the A1/A5 race, R5);
   - add an owner command that resolves a HELD destination (R2).
3. **Before any live transport:**
   - stream the bytes from the verified handle and hash while sending (P2-7);
   - pin the transport brand (prototype and frozen instance, R1);
   - send `paidProductPlacementDetails.hasPaidProductPlacement=false` explicitly;
   - re-verify every endpoint marked UNKNOWN in `capabilities.ts` (YouTube Shorts 180 s, Facebook description 2200, TikTok hashtag cap 10, endpoint templates).
4. **Facebook** is BLOCKED by Meta App Review (`pages_manage_posts`/`publish_video`). **TikTok** is BLOCKED by the Direct Post audit, so it stays MANUAL_REQUIRED.
5. **Rights linkage:** the dry-run takes `--rights-digest` from the caller (RIGHTS_NOT_SUPPLIED otherwise). It is not yet linked automatically to A4 asset receipts.
6. **P3s accepted as fail-safe:**
   - the marker probe spends quota;
   - proposals are unbounded;
   - the queue's approval display fallback;
   - readback state labels;
   - untrusted session URI reported as AMBIGUOUS.
7. **macOS NOT_RUN.**

## 6. Owner decisions needed (each one separate; none of them is combined with another)

1. **Native isolation test** (owner agreed in principle on 2026-12-04; the exact commands, permissions, rollback and probe are in `NATIVE_BOUNDARY_PROPOSAL.md`, awaiting the owner's go before anything is run): approve creating a local publisher OS user and its ACL on a dedicated test directory. The steps are in SECURITY_AND_CAPABILITY_MATRIX §2. This is required to move A5_SECURITY_GATE off HOLD.
2. **Human playback:** watch and listen to the workflow master `59254f06…ca68` end to end, then record it with `wr publish playback <ch> <sha> --statement "…"`.
3. **Canary plan:** review PUBLISHING_CONTRACT_AND_CANARY_PLAN §4 (one YouTube **private** upload to a test channel, `youtube.upload` scope only, $0, no `publishAt`). This is approved separately, and only after decisions 1 and 2 plus a rights receipt. Not executed in A5.
4. **Claude canary 2** (digest `1db28dce…`) is still pending its own approval. It is unrelated to publishing and is **not** combined with decision 3.
5. Facebook App Review and the TikTok audit: decide whether to apply (outside A5; may need business verification).

## 7. Next task

No next phase starts automatically. **A6 is NOT_STARTED.** After the owner decisions above, the next step is a separately approved
"A5-live-prep" task: wire dispatch with storage-loaded inputs, add the native isolation evidence, and a live YouTube transport behind the gate. A6 starts only when the owner says so.
