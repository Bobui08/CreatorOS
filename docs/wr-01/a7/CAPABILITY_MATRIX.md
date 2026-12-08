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
| Installed release | `E:\wr-publisher` is **not readable by the agent account** (`Permission denied`), consistent with the A6 N8/T12 ACL. The installed S14 digest `01dab30d…06ce` cannot be read from here; it is verified by the owner's `Invoke-Pub status`/`yt-verify` in the owner round. | NATIVE (negative read) | PARTIAL (owner check pending) |
| T12 standard-user agent / isolated `wr-publisher` | Agent cannot read the publisher root (above). wr-admin / wr-publisher are not recreated. | NATIVE | PASS (read-denial only; full probe in S12) |
| A5 canary `lX3_A7Sisuw` | Untouched by A7 code: slot binding refuses an artifact that is a canary (`ARTIFACT_IS_A_CANARY`, test + mutant M25x). No call made to that video. | FIXTURE | PASS |
| OAuth grants | Renewed 2026-12-07 16:31/16:32Z. Expected refresh expiry ~2026-12-14 16:31Z (Testing mode, 7 days). Lifecycle read requires the owner's elevated `yt-verify`. | DOC | PARTIAL |
| agy settings | `~/.gemini/antigravity-cli/settings.json` sha `6cc8a257…19a5`: **`useG1Credits` is not false**, so the canary gate refuses (no paid credits). The owner must change it (A6 used a preview file). | NATIVE (file read) | BLOCKED (owner) |
| Previous approvals | A6 agy approval consumed; A6 plan proposal not approved; no standing upload approval. None widened. | DOC | PASS |

## 2. Capability matrix

| # | Capability | Revision | Evidence (path) | Env | Owner gate | Blocker | Status |
|---|---|---|---|---|---|---|---|
| C01 | Trusted plan import (A6) | 7c7fb3d | `packages/publishing/src/a5/native/plan-import*`, A6 tests | FIXTURE + NATIVE (A6) | plan approval | no approved plan yet | PASS (mechanism) |
| C02 | **Plan slot → binding → release approval → intent → general A5 dispatcher** (S5) | A7 working tree | `packages/publishing/src/a5/native/slot-release.ts`, `packages/publishing/test/a7-slot-dispatch.test.ts` (8/8), mutants M247–M256 (10/10 killed) | FIXTURE | per-upload phrase | native deploy (S15) + one approved private upload | PARTIAL (code PASS, native/live NOT_RUN) |
| C03 | Inbox `SLOT_RELEASE` (untrusted, digest-checked) | A7 | `inbox.ts` + test | FIXTURE | — | — | PASS |
| C02b | HOLD/DRAFT slot never bindable (self-review finding R-A7-01: before the fix only plans with an A3 block were checked) | A7 | test + mutant M260 KILLED | FIXTURE | — | — | PASS |
| C02c | Studio-side `SLOT_RELEASE` builder (`wr publish slot-release`, `writeSlotReleaseRequest`) | A7 | test (publisher accepts its output) | FIXTURE | — | — | PASS |
| C04 | Bounded monthly batch contract (A7-31) | A7 | `slot-release.ts` batch + test | FIXTURE | owner phrase per batch | per-video playback remains | PARTIAL (autonomy limited by playback gate, by design) |
| C05 | Native YouTube private upload | A5 | canary `lX3_A7Sisuw` | LIVE (narrow) | exact per-upload | — | PASS (narrow canary only) |
| C06 | General live private upload via slot dispatcher | — | — | — | exact approval | S3 accepted video + S15 deploy | NOT_RUN |
| C07 | Creative profile per channel (S3) | A7 | `CreativeProfileSchema`, `setCreativeProfile`, `tests/integration/a7-creative-profile.test.ts` | FIXTURE | owner sets profile | WR profile values from research | PARTIAL |
| C08 | Agent bundle contract v2 (rules + example + diagnostics) (S4) | A7 | `CREATIVE_BUNDLE_RULES/EXAMPLE`, `invalidOutputDiagnostics`, prompt v2 (3227 chars vs 396) | FIXTURE | — | — | PASS |
| C09 | Antigravity fallback routing | A6 | A6 canary receipt | LIVE | consumed | — | PASS (ROUTING_LIVE) |
| C10 | Antigravity usable output (USABLE_OUTPUT) | — | `scripts/a7-agy-canary.ts` dry run digest `37f16243…3cf6` (no profile) | — | exact digest approval | `useG1Credits` setting | BLOCKED (owner) |
| C11 | Codex second fallback | — | — | — | install/auth approval | eligibility unverified | NOT_RUN |
| C12 | Normal-path render (LumReels/HyperFrames) | A6 | V2 Kokoro master `3a9c0f1d…` | NATIVE | render approval | — | PASS (pilot); new topics NOT_RUN |
| C12b | Analytics retention/revocation enforced by the worker at startup + every 6 h (CR-A7-06) | A7 | `tests/integration/a7-ops.test.ts`, M258/M259 KILLED | FIXTURE | — | host off = no purge until next start | PASS (fixture) |
| C12c | OAuth lifecycle gate on slot commands (RECONNECT_REQUIRED refused locally, `--renew` fix, no retry) | A7 | `publisher-cli.ts` | DOC/code | renew before ~2026-12-14 16:31Z | native run pending | PARTIAL |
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
