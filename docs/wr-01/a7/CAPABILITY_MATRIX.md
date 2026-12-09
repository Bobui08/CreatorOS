# WR-01.A7 — Canonical Capability Matrix (S0, CR-A7-08)

Single source of truth for "what works, where, proven how". It **supersedes** the status tables in older documents
(A0–A6 handoffs, `docs/wr-01/a6/*`, `NEXT_TASK.md`). Those documents are kept unchanged as history. Where they disagree
with this file, this file wins.

- Baseline: `main` @ `7c7fb3dee8a82eee00dafaf67d78e71257d6e9a8` (A6 closed ACCEPTED_WITH_LIMITATIONS). A7 work is uncommitted on top of it until the S14 local commit.
- Evidence classes: **DOC** (document or policy text), **FIXTURE** (deterministic test, no external effect), **NATIVE** (real Windows identity/ACL/DPAPI on this host), **LIVE** (real external platform/provider effect), **OWNER** (owner statement/playback).
- Status: PASS / PARTIAL / BLOCKED / NOT_RUN / FAIL. A blocker is never a PASS. Fixtures are never live evidence.
- Updated: 2026-12-08 (S0). Final values are in `WR-01.A7_FINAL_HANDOFF.md` section 0.

## 1. Baseline verification (S0)

| Item | Finding 2026-12-08 | Class | Status |
|---|---|---|---|
| Git HEAD / branch | `7c7fb3d` on `main`, local only, no remote push. Dirty = A7 work only (7 modified, 4 new files). | DOC | PASS |
| Installed release | **S15 deployed 2026-12-08 by the owner** (elevated wr-admin window): `UPDATE OK digest=d2e487e6…5e9c`, S14 kept as app.prev, S13 retired; `Invoke-Pub status` problems [] and `yt-verify wr01 yt-canary` ok, lifecycle OK until ~2026-12-14T16:31Z (`evidence/s15-owner-run.txt`). The agent still cannot read `E:\wr-publisher` (ACL, as intended). | NATIVE + OWNER | PASS |
| T12 standard-user agent / isolated `wr-publisher` | Agent cannot read the publisher root (above). wr-admin / wr-publisher are not recreated. | NATIVE | PASS (read-denial only; full probe in S12) |
| A5 canary `lX3_A7Sisuw` | Untouched by A7 code: slot binding refuses an artifact that is a canary (`ARTIFACT_IS_A_CANARY`, test + mutant M25x). No call made to that video. | FIXTURE | PASS |
| OAuth grants | Renewed 2026-12-07 16:31/16:32Z, then again 2026-12-09 14:32Z (upload) / 14:52Z (analytics) by the owner (`evidence/renew-2026-12-09.txt`). `yt-verify` lifecycle OK, refresh expiry ~2026-12-16 14:32Z (Testing mode, 7 days). Lifecycle read requires the owner's elevated `yt-verify`. | DOC | PARTIAL |
| agy settings | Owner restored the A6 file 2026-12-08 13:42 (`feb6c8e6…`). **Finding 15:42:** agy 1.x rewrote `settings.json` at startup of the canary call and dropped `useG1Credits` (its CLI settings manager keeps only `permissions`/`toolPermission`; agy log `cli_setting_manager.go`). The file is back to `6cc8a257…`. So `useG1Credits` is not a setting this agy version honours: it never protected anything. Paid-credit protection must be confirmed at account level by the owner. | NATIVE (file + agy log) | BLOCKED (owner decision) |
| Previous approvals | A6 agy approval consumed; A6 plan proposal not approved; no standing upload approval. None widened. | DOC | PASS |

## 2. Capability matrix

| # | Capability | Revision | Evidence (path) | Env | Owner gate | Blocker | Status |
|---|---|---|---|---|---|---|---|
| C01 | Trusted plan import (A6) + A7 plan v2 | 7c7fb3d / A7 | plan v2 `ac4375ac…4e7c` owner-APPROVED 2026-12-08 (authorization `auth-8mwfrxdynzcq`, window 2026-12-14..2027-01-13) | FIXTURE + NATIVE (A6) + OWNER | plan approval | publisher import-plan pending (round 2) | PASS (studio approval); import NOT_RUN |
| C02 | **Plan slot → binding → release approval → intent → general A5 dispatcher** (S5) | A7 working tree | `packages/publishing/src/a5/native/slot-release.ts`, `packages/publishing/test/a7-slot-dispatch.test.ts` (8/8), mutants M247–M256 (10/10 killed) | FIXTURE | per-upload phrase | native deploy (S15) + one approved private upload | PARTIAL (code PASS, native/live NOT_RUN) |
| C03 | Inbox `SLOT_RELEASE` (untrusted, digest-checked) | A7 | `inbox.ts` + test | FIXTURE | — | — | PASS |
| C02b | HOLD/DRAFT slot never bindable (self-review finding R-A7-01: before the fix only plans with an A3 block were checked) | A7 | test + mutant M260 KILLED | FIXTURE | — | — | PASS |
| C02c | Studio-side `SLOT_RELEASE` builder (`wr publish slot-release`, `writeSlotReleaseRequest`) | A7 | test (publisher accepts its output) | FIXTURE | — | — | PASS |
| C04 | Bounded monthly batch contract (A7-31) | A7 | `slot-release.ts` batch + test | FIXTURE | owner phrase per batch | per-video playback remains | PARTIAL (autonomy limited by playback gate, by design) |
| C05 | Native YouTube private upload | A5 | canary `lX3_A7Sisuw` | LIVE (narrow) | exact per-upload | — | PASS (narrow canary only) |
| C06 | General live private upload via slot dispatcher | — | — | — | exact approval | S3 accepted video + S15 deploy | NOT_RUN |
| C07 | Creative profile per channel (S3) | A7 | rev 2 condensed from the Bible (`research/PROFILE_BIBLE_COVERAGE.md`), set by the owner 2026-12-08 (digest `56e2c71d…3e01`); `tests/integration/a7-creative-profile.test.ts` 5/5 | FIXTURE + OWNER | owner sets profile | — | PASS |
| C08 | Agent bundle contract v2 (rules + example + diagnostics) (S4) | A7 | `CREATIVE_BUNDLE_RULES/EXAMPLE`, `invalidOutputDiagnostics`, prompt v2 (3227 chars vs 396) | FIXTURE | — | — | PASS |
| C09 | Antigravity fallback routing | A6 | A6 canary receipt | LIVE | consumed | — | PASS (ROUTING_LIVE) |
| C10 | Antigravity usable output (USABLE_OUTPUT) | A7 | `evidence/agy-canary-1/` (owner-approved `f9facb45…db69`, profile rev 2): QUOTA sim → agy OK at attempt 1, bundle valid, 88.5 s | LIVE (1 call) | consumed | creative QA by owner pending; canary topic only | PASS (technical); creative NOT_RUN |
| C11 | Codex second fallback | — | — | — | install/auth approval | eligibility unverified | NOT_RUN |
| C12 | Normal-path render (LumReels/HyperFrames) | A6 + A7 | VIDEO_01 (`a7-01-video01`, run `prun-x4oogetfvjbg`): master `f241f329...c929`, TECH_QA PASS (technical); owner human review FAIL 2026-12-08 (audit seq 64), external review about 4.5/10; root cause F1-F9 in `video01/ROOT_CAUSE_VIDEO01_FAIL.md`; evidence `evidence/video01-fail-r1/` + local preserved media (31 files, SHA256SUMS) | NATIVE | owner ran V5 | creative FAIL; fix proposal pending owner approval | FAIL (creative) / PASS (technical) |
| C12b | Analytics retention/revocation enforced by the worker at startup + every 6 h (CR-A7-06) | A7 | `tests/integration/a7-ops.test.ts`, M258/M259 KILLED | FIXTURE | — | host off = no purge until next start | PASS (fixture) |
| C12c | OAuth lifecycle gate on slot commands (RECONNECT_REQUIRED refused locally, `--renew` fix, no retry) | A7 | `publisher-cli.ts`; S15 `yt-verify` prints lifecycle state OK (`evidence/s15-owner-run.txt`) | NATIVE (read) | renew before ~2026-12-14 16:31Z | expired-path refusal not exercised natively | PARTIAL |
| C21 | LIVE agents in the ordinary production queue (CR-A7-01/03): `wr production agent-plan` dry run per provider + `start/retry/run --agents claude,agy --approve-<p> <digest> --note`; owner brief with dated facts; bundle may cite only brief facts; live bundles labelled NATIVE_AGENT | A7 | `packages/service/src/live-agents.ts`, `apps/cli/src/production-cmd.ts`, tests a7-live-queue 5/5, M261-M268 KILLED; VIDEO_01: 1 owner-approved Claude call (Team, 34 s, ledger OK attempt 1), bundle NATIVE_AGENT:claude-code-cli reused on re-run (SCRIPT SKIPPED, ledger still 1 row) | NATIVE (1 call) | exact digest per provider | agy blocked by the settings finding; creative QA = owner playback | PARTIAL |
| C22 | Narration timing gate (RCA F4): RENDER writes `voice-timing.json` from audio.json + voice-meta + tts-jobs; TECH_QA FAILs on VOICE_OVERLAP / VOICE_TIMING_UNMEASURED / VOICE_ID_MISMATCH | A7 | `packages/production/src/qa.ts`, `production-service.ts`; tests voice-timing 6/6; M269-M273 KILLED; replay on the VIDEO_01 stems finds the 3 real overlaps (1.23/0.85/2.10 s), 1 speaker, 0 unmatched | FIXTURE + NATIVE (replay of real files) | none | not yet exercised in a new native render | PASS (replay) |
| C23 | Typed shot primitives + scene inputs (A7 P1, A2/A3): 8 typed types drawn by the compiler; code, captures and images only from hashed brief artefacts with CLEARED receipts naming the hash; verbatim code check; `asset_manifest.json`; frame capture tool | A7 working tree | `video01/STEP7_P1_PRIMITIVES.md`; `p1-primitives.test.ts`, `scene-inputs.test.ts`, `tests/integration/a7-p1-inputs.test.ts`; mutants M323-M355 | FIXTURE | owner adds files and receipts | not yet rendered on LumReels (step 8) | PASS (fixture) |
| C24 | Director pack (A4): skill snippets selected per request, pinned by sha256 (fail closed), budgeted to 6,500 chars; prompt v5 with `artefactText`; SCRIPT receipt records pack digest | A7 working tree | `packages/production/src/director-pack.ts`, `scene-inputs.test.ts` (pins, budget, tamper); input about 22k of 24k for a 01b-shaped brief | FIXTURE | a live call needs the exact input digest approved | no live call yet | PASS (fixture) |
| C25 | Step 8 hero feasibility on the real renderer: `code_to_motion` fits its canvas (viewBox scale, no overlap), pictures shown whole at their own aspect ratio (header size check 16-8192 px), chart `highlight`, honest capture credit ("Rendered/Recorded on this PC" only for a DEMO_CAPTURE receipt), word-boundary source labels, `a7-frame-capture --crop`, CLI `wr production input` | A7 step 8 | `packages/production/assets/hero/heroes.js`, `scene-shots.ts`, `scene-inputs.ts`, `scripts/a7-frame-capture.ts`, `apps/cli/src/production-cmd.ts`; 4 $0 LumReels renders (TECH_QA PASS); tests 736/736; M358-M371 KILLED | FIXTURE (no model call) | owner-only input import and receipts | agent-written scene JS BLOCKED (no $0 isolation); twice-rendered frames match within encoder noise, not bit-identical | DONE (feasibility) |
| C13 | Analytics sync | A6 | 28 daily rows, DATA_STATUS=INSUFFICIENT_DATA | LIVE | consent kept | low data | PARTIAL |
| C14 | Revenue | — | — | — | — | no authorized source | NOT_AVAILABLE |
| C15 | Public publishing | — | — | — | separate exact approval | audit/verification | BLOCKED (PUBLIC_PUBLISHING_READY=NO) |
| C16 | Native scheduling (publishAt) | — | — | — | exact approval | public gate | NOT_RUN |
| C17 | Facebook | — | — | — | Page/OAuth/app review | policy/review | BLOCKED |
| C18 | TikTok | — | manual package | DOC | — | no zero-cost approved API | MANUAL_REQUIRED |
| C19 | macOS | — | runbook only | DOC | — | no macOS host discovered | NOT_RUN |
| C20 | Dashboard/CLI/MCP | A6 + A7 | one profile read view: CLI `wr production profile`, HTTP `GET/POST /api/channels/:ch/production/creative-profile`, MCP `production.creative_profile.get` (read-only; set is owner-only and listed as forbidden for MCP); publisher `Invoke-Pub slot-*` | FIXTURE | trusted interface only | no dashboard panel for slots/profile yet | PARTIAL |

## 3. A6 35-criteria reconciliation

A6 handoff section 0 is authoritative for A6. Carried forward without change: every A6 PASS stays PASS at `7c7fb3d`. Every
A6 PARTIAL/BLOCKED item maps to a CR-A7 item. Those are tracked above and in the A7 acceptance matrix:

| A6 open item | Carried as | A7 criterion |
|---|---|---|
| Plan slot dispatcher missing, LIVE_PRIVATE_DISPATCH_VERIFIED=NO | CR-A7-01 | A7-15..A7-20 |
| V2 standards only in pilot script | CR-A7-02 | A7-08..A7-11 |
| agy INVALID_OUTPUT, WAITING_AGENT | CR-A7-03 | A7-12..A7-14 |
| Demand evidence incomplete, plan not approved | CR-A7-04 | A7-05..A7-07 |
| OAuth Testing-mode 7-day lifecycle | CR-A7-05 | A7-21 |
| Retention without status reads | CR-A7-06 | A7-22 |
| Native security for new scope | CR-A7-07 | A7-03, A7-17 |
| Stale documents | CR-A7-08 | A7-01 (this file) |
| Analytics dashboard / learning | CR-A7-09 | A7-23, A7-24 |
| Windows/macOS/release | CR-A7-10 | A7-34..A7-36, A7-40 |

## 4. Frozen integration contracts (S0)

`wr.slot-release/1` (inbox submission), `wr.slot-binding/1` (sealed by the publisher authority), `wr.slot-batch/1`,
`wr.creative-profile/1`, `production-script-prompt/2`. Affected test lanes: `packages/publishing/test/a7-slot-dispatch.test.ts`,
`tests/integration/a7-creative-profile.test.ts`, the mutation lane `a7slot`, and the existing A5/production suites (full regression).

## 5. Plan and dependencies

```
S0 matrix ──► S5 code (done) ──► S15 release build ──► owner deploy ──► native probes (S12)
                                                                           │
R0/S1 research ──► S2 plan ──► owner plan approval ──► plan import ─────────┤
                                                                           ▼
S3 profile ──► S4 canary (owner: useG1Credits + digest) ──► S3 benchmarks (owner: live calls, renders)
                                                                           │
                                                   one accepted video ─────┴─► slot-bind + slot-upload (owner exact) ─► S7 readback
S6/S10/S11 (code, fixtures) run in parallel; S13 QA + independent review; S14 handoff + ZIP + local commit.
```

## 6. Completion update (2026-12-09)

These rows add to and supersede the matching rows above. Statuses use the same classes.

| # | Capability | Evidence | Env | Status |
|---|---|---|---|---|
| C12 (upd.) | Normal-path render with a live agent script | B4 r4 V7 master `b5407737…0214` (37.5 s, -14.0 LUFS, TECH_QA PASS); owner decision **TECHNICAL_BENCHMARK ACCEPTED**, CREATIVE NEEDS_IMPROVEMENT (6.5/10), PUBLIC_RELEASE_READY NO (`video01b/QA_01B.md` §10-12) | LIVE (call) + NATIVE (render) | PASS (technical) / creative NEEDS_IMPROVEMENT |
| C26 | Hero `code_swarm`: 2,400-point 3D torus knot that morphs into a word; five composition lines open `heroes.js`; full-frame fit | `p1-primitives.test.ts` (A7 01b4 hero); M380-M385 | NATIVE render | PASS |
| C27 | Fade/zoom transitions go through the background (no two shots' text on screen together) | `p1-primitives.test.ts`; M386/M387; V7 frame check | NATIVE render | PASS |
| C28 | Owner production standards (10) in the general path: pinned `standards.md` always sent; gate `honest_wording` (bare time headings, unscoped "no AI") | `PRODUCTION_STANDARDS_A7.md`; `scene-shots.test.ts`; M388-M392 | FIXTURE + real bundles (b3/b4 flagged; video01/b4-r3 not) | PASS (code-checkable part); 1/2/4/8/9 human |
| C29 | Learning from REAL slot-mapped videos (pillar arms, format cohorts, settle/min-views/min-videos rules, association only), on CLI, HTTP, MCP (read-only) and the dashboard | `tests/integration/a7-learning.test.ts`; M393-M395; `slotVideoRecord` in `a7-slot-dispatch.test.ts` | FIXTURE | PASS (fixture); live NOT_RUN (needs a slot upload, a publisher build with the v2 record, and a public-date record that is not built yet) |
| C30 | YouTube grant state and refresh expiry in the studio (non-secret, whitelisted fields, NOT_REPORTED when missing) | `a7-learning.test.ts` (A7-21 / S11); M396; e2e PUB1 | FIXTURE | PASS (fixture) |
| C20 (upd.) | Dashboard/CLI/MCP | Production view: creative gate verdict and creative profile summary; Publishing: grants panel; Analytics: learning panel. e2e production + publishing 8/8 | FIXTURE | PARTIAL: slot-binding state and provider failover panels not built; Analytics learning panel has no e2e (typecheck + integration only) |
| C31 | Real-clock audit of the suite | Full suite run with the process clock shifted +30 and +400 days. Two real time-bomb tests fixed with an injected clock (`interfaces.test.ts` A1-T16-04, `review-fixes.test.ts` R-01/R-02), as was `publishing-a5-interfaces` earlier (M385). Other failures under the shift passed alone (load timeouts) | FIXTURE | PASS |
| C29 (closeout) | Learning eligibility (F01) and public date (F06) | Fail-closed: stale / blocked / authorization-expired / policy-problem analytics are withheld (`DATA_INELIGIBLE`, no KEEP_MORE/DEPRIORITIZE). `publicAt` only from a read-only `slot-status` readback (`FIRST_OBSERVED_PUBLIC_READBACK`). `a7-learning.test.ts`, `a7-slot-dispatch.test.ts`; M426-M429, M442-M445, M454 | FIXTURE | PASS (fixture); native/live readback NOT_RUN |
| C30 (closeout) | Grant identity (F05) | CONNECTED only when the file's scope and its YouTube channel match this channel's latest analytics sync; UNVERIFIED_LEGACY / CONNECTED_UNVERIFIED / IDENTITY_MISMATCH otherwise; whitelisted fields only. M396, M404, M425, M430-M432 | FIXTURE | PASS (fixture) |
| C28 (closeout) | Wording gate (F02/F03) | Unitless time, more claim forms, answered/rhetorical questions, typed-component comparison pairing, statements about people/tasks/named products pass. Supplemental to typed components and owner playback. M433-M437, M446-M453 | FIXTURE + real bundles (video01, b4-r3 clean; b3 one true new finding) | PASS (code-checkable part) |
| C32 | Slot record integrity (F04) | Identity-checked, interruption-safe replacement; conflicts kept and reported (CLI exit 3); first `uploadedAt` and public date immutable. M438-M441, M443, M445 | FIXTURE | PASS (fixture); native NOT_RUN (needs the new publisher build) |
| C33 | A7 stress lane (F07) | 3 seeds x 8 slots: bind, batch, duplicates, quota/ambiguous/not-sent faults, recovery, revocation, pause, other channel. `evidence/a7-stress.json` | FIXTURE | PASS |
| C34 | Source provenance (F08) | `evidence/SOURCE_INVENTORY.sha256`, `SOURCE_RECONCILIATION.txt`; packaging refuses a changed tree and re-checks staged bytes | LOCAL | PASS |

Still open (unchanged, owner or external): C01 publisher `import-plan`, C06 general live private upload, C11 Codex, C13 analytics data volume, C15 public, C16 scheduling, C17 Facebook, C18 TikTok (manual), C19 macOS (studio acceptance NOT_RUN for lack of a host; native publisher UNSUPPORTED by design; `OPERATOR_RUNBOOK_A7.md` §6).
