# A4 acceptance traceability (T01–T27)

Evidence classes:
- **NATIVE**: real LumReels render on this host.
- **FIXTURE**: FakeEngine or deterministic fixtures.
- **DOC**: document or procedure only.
- **NOT_RUN**: not executed.

No blanket PASS: a T is PASS only when its evidence class covers the claim.

| T | Requirement | Status | Class | Evidence |
|---|---|---|---|---|
| T01 | Baseline, content hashes, previous manifests, isolated evidence | PASS | NATIVE+DOC | `scripts/content-hash.mjs` before/after the final matrix (QA_REPORT); A0–A3 docs/evidence untouched (`git diff --stat docs/wr-01/a0..a3` empty); media outside Git |
| T02 | v3/v4/A4 migration and restore on a copy | PASS | FIXTURE (real SQLite, copies) | A4-M01 (byte-exact backup, integrity_check, foreign_key_check, restore = original bytes), A4-M02 (SIGKILL mid-migration leaves the previous version intact). Limitation: the killed step is a synthetic slow migration; v4/v5 are too fast to interrupt. The owner DB was only `stat`-ed and is unchanged |
| T03 | Planner authorization/snapshot/freshness enforced | PASS | FIXTURE | A4-P08 (approval required at entry; revocation between stages → RENDER HELD, never auto-unheld) |
| T04 | Pilot isolation / no publish intents | PASS | FIXTURE+NATIVE | A4-P01, A4-P09; pipeline pilot `publish_intents` = 0, run `include_publish=0` |
| T05 | Real engine pin, doctor, path safety | PASS | NATIVE | doctor 6/6 checks (pin 355da733…, HyperFrames, ffmpeg/ffprobe, Kokoro import); PREPARE pin match in the pipeline pilot; `assertInside` unit tests; A4-P06 |
| T06 | Strict scene validation + A0 lint disposition | PASS | NATIVE+FIXTURE | adapter parses HF lint JSON and checks its integrity (the exit code alone is not trusted; crash = fail, review C1, M140); scene file allowlist (I2, M141); single waiver, tested both ways (unit test + M136); LumReels `lintScene` restricted; LUMREELS_CAPABILITY_AND_LICENSE §HyperFrames lint |
| T07 | Validated creative/claim/scene contracts | PASS | FIXTURE+NATIVE | A4-P00; the pilot bundle validates (`CreativeBundleSchema`); 6 claims each sourced to Microsoft Support |
| T08 | Demo and license receipts; unknown rights block release | PASS | FIXTURE+NATIVE | A4-P11; pilot: 5 CLEARED receipts, `notCleared: []`, `claimsDemonstration=false`. GSAP owner attestation noted |
| T09 | Asset path containment + subprocess env | PASS | FIXTURE+NATIVE | A4-P06, A4-P16 (env allowlist, owned tree kill); `engineEnv` unit test (no API keys) |
| T10 | Stage checkpoint / atomic promotion / input invalidation | PASS | FIXTURE | A4-P02, A4-P03, A4-P04 |
| T11 | Lease fencing / late result / cancel / restart | PASS | FIXTURE | A4-P04, A4-P05, A4-P05b; production stress (ghost workers → STALE, 0 duplicate claims) |
| T12 | Bounded concurrency / disk / time / process cleanup | PASS | FIXTURE+NATIVE | A4-P14 (disk quota, one-heavy-render lock); render timeout via budget; no orphan Chromium after the r1 failure (process scan); parallel-2 benchmark |
| T13 | AI OFF by default / no unauthorized calls / billing gate | PASS | FIXTURE | `budget.maxModelCalls` is literal 0 in the schema; A4-P13 "LIVE refused"; no agent was invoked (AGENT_CANARY_STATUS) |
| T14 | Shared per-digest budget / cache / refusal | PASS | FIXTURE | A4-P13; CR-A3-02 (A3-T20, M112) |
| T15 | Mocked failover and WAITING_AGENT with no repeat | PASS | FIXTURE | A4-P13 (quota failover, all unavailable → WAITING_AGENT, completed SCRIPT never redone). LIVE_FAILOVER_VERIFIED = NO |
| T16 | Local native 30–60 s narrated pilot | **PASS** | NATIVE | final-r3 (36 s, sha e1f0d81d…) and the WR pipeline master on the final code (`pipeline-pilot-2`, sha 9a8a03f2…), both Kokoro-narrated |
| T17 | FFprobe / full decode / audio QA / media hash | PASS | NATIVE | `qa.json` 14/14; pipeline TECH_QA PASS; sha256 re-verified by the pipeline (OUTPUT_HASH_MISMATCH guard) |
| T18 | Perceptual QA + truthful human playback status | PARTIAL (by design) | NATIVE | automated perceptual: black/freeze/silence, safe-zone pixel check, timecoded contact sheet reviewed. **HUMAN_PLAYBACK = PENDING_OWNER**; CONTENT_QA verdict stays `HUMAN_PLAYBACK_REQUIRED` until a review receipt |
| T19 | Production preview/controls + safe media routes | PASS | FIXTURE (browser) | e2e PR1–PR3 (desktop+mobile), A4-P15 |
| T20 | CLI/MCP/service parity + owner-only authority | PASS | FIXTURE | A4-P10 (agent/MCP refused on every mutating call); MCP exposes read-only `production.status`/`production.artifacts.list`; CLI and HTTP call the same `svc.production` |
| T21 | Multi-channel isolation | PASS | FIXTURE | A4-P07; composite FKs (M01 killed) |
| T22 | Production retry vs content/destination dedup | PASS | FIXTURE+DOC | A4-P03 (re-render = new master revision; content key unchanged); A4 creates no destinations; A3 "published once" guard untouched (PRODUCTION_CONTRACTS Identities) |
| T23 | Measured capacity feedback, no unauthorized plan change | PASS | NATIVE | BENCHMARK_AND_CAPACITY.{json,md}; no plan was created, approved or modified |
| T24 | Windows verified, macOS truthful | PASS (Windows) / NOT_RUN (macOS) | NATIVE | CROSS_PLATFORM_CHECKPOINT |
| T25 | Baseline/new stress, mutation, E2E, regression | PASS | FIXTURE+NATIVE | QA_REPORT: content hash identical before/after (`b32f0651…`); verify 278/278; E2E 40/40; A1 stress 3/3; production stress 3/3; A0 45/45; A4 mutants 31/32 killed + M130 equivalent (documented); run history incl. failed run 1 and an R-09 timing flake in the mutation baseline |
| T26 | Final independent review / recheck | PASS (same-provider) | DOC | FINAL_RE_REVIEW: pass 1 (C1, I1–I4, M1–M6), pass 2 recheck (all fixed or accepted; R2-1..R2-5 dispositioned). CROSS_PROVIDER_SOURCE_REVIEW = NOT_RUN |
| T27 | No external side effects/cost/owner data change; commit/tree/evidence receipt | PASS | NATIVE+DOC | QA_REPORT "No side effects" (LumReels HEAD + owner lock file only; `.wr-data` stat-only, unchanged; EXTRA_COST $0; no agent invoked); A4_HANDOFF commits/tree; `evidence/INDEX.md` + `SHA256SUMS`; secret scan |
