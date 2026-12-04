# WR-01.A4.R1 handoff

**Verdict: A4_R1_READY_WITH_LIMITATIONS**

The production hardening and the native V2 pilot pass the engineering gates. Two things are still pending:
- **Human playback.** Only the owner can approve it.
- **The live agent canary.** It is waiting for the owner's approval of the exact command.

This handoff keeps four things separate:

| Area | Status |
|---|---|
| Technical pilot | **PASS** |
| Creative suitability | Developer review only (advisory rubric) |
| Human approval | **PENDING_OWNER** |
| Autonomous runtime | **NOT READY** (no live agent verified) |

| Item | Value |
|---|---|
| Baseline | `4b122fab3b09ce94770f575dfad649ca171586f6` (A4 final) |
| Final | the local commit that adds this file (see `git log -1 -- docs/wr-01/a4-r1/A4_R1_HANDOFF.md`). Its content equals the final tested content hash `5658070d246a46ddfcbebda240f1a168e133b95e6fef9ea42c69a1d221b99d9e` (`pnpm verify` re-run on it; the earlier full acceptance hash `62a2b7c7…` differs only by one mutant search string in the mutation harness) |
| Engine | LumReels `355da7331bab9d9f02ae70cec415de9a3de0766d`, read-only. The owner's `package-lock.json` change is kept |
| Owner DB | `.wr-data` stays v3. It was not opened, migrated or written |
| Pushed | no |

## Flags
| Flag | Value |
|---|---|
| TECH_QA (V2 workflow master) | PASS |
| CREATIVE_QA (developer) | IMPROVED. Every essential rubric item is ≥ 4 except audio purpose (3) and originality (3); see PILOT_V2_REPORT |
| HUMAN_PLAYBACK | **PENDING_OWNER** (bind to sha `59254f06…a68`) |
| OFFLINE_TTS_GUARD | ENFORCED (Python scope) |
| LIVE_PROVIDER_VERIFIED | PARTIAL (the owner's A4 run reached the provider; no usable output) |
| LIVE_CREATIVE_WORKFLOW_VERIFIED | NOT_VERIFIED. Canary 1 was owner-approved and owner-run, but the CLI rejected the `--json-schema` draft before any model call (no cost). The corrected command needs a new approval (AGENT_CANARY_STATUS §1b and §3) |
| LIVE_FAILOVER_VERIFIED | NO (proven with a fake CLI only) |
| RELEASE_READY / REAL_PLAN_READY | NO |
| A5_SECURITY_GATE | **HOLD** |
| LIVE_PUBLISHING_READY | **NO** |

## Deliverables
- **MP4 for review:** `E:\Downloads\wr-studio-a4-media\r1\pipeline-v2b\media\ws-main\r1-pilot\_production\pilot-clipboard-history-v2\render\attempt-1-prun-piwo20dr7r1t\out\master.mp4`
  - sha256 `59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68`
  - 36.000 s, 1080x1920, 30 fps, AAC 48 kHz stereo, -14.1 LUFS, -1.2 dBTP
- **Docs:**
  - [PILOT_V2_REPORT.md](PILOT_V2_REPORT.md)
  - [QA_AND_REVIEW.md](QA_AND_REVIEW.md)
  - [TOKEN_COST_AND_CAPACITY.md](TOKEN_COST_AND_CAPACITY.md)
  - [AGENT_CANARY_STATUS.md](AGENT_CANARY_STATUS.md)
  - [NEXT_TASK.md](NEXT_TASK.md)
  - [evidence/INDEX.md](evidence/INDEX.md)
  - [SHA256SUMS](SHA256SUMS)
  - the ChatGPT A4 review record: `docs/wr-01/a4-review/CHATGPT_A4_REVIEW_RECORD.md`

## Changed code (main files)
- `packages/production/src/agent-claude-cli.ts` (new): the LIVE Claude Code CLI adapter with approval, billing and tool gates.
- `packages/production/src/engine-lumreels.ts` and `engine.ts`:
  - the offline TTS guard hook-up;
  - the sealed scene snapshot and manifest;
  - the audio true-peak re-master.
- `packages/production/assets/pyguard/sitecustomize.py` (new): the Python audit-hook network guard.
- `packages/production/src/{qa,fake-engine,fsguard,proc,agents,index}.ts`.
- `packages/service/src/production-service.ts`:
  - LIVE agent gating and per-digest cap;
  - rights events;
  - render lock ownership and orphan reconcile;
  - scene integrity.
- `packages/service/src/worker-loop.ts`.
- `apps/cli/src/production-cmd.ts`: `wr production rights event|list` and `render-lock [clear --yes]`.
- `scripts/r1-claude-canary.ts` (new): dry run by default.
- Tests:
  - `packages/production/test/{agent-claude-cli,pyguard,remaster}.test.ts`;
  - `tests/integration/production-r1.test.ts`;
  - `tests/integration/production.test.ts` (R1-T10/T11);
  - `tests/integration/review-fixes.test.ts` (R-09 virtual clock);
  - `tests/integration/fixtures/prod-render-worker.ts`;
  - mutants M147–M177.
- Pilot inputs: `tests/production/pilot/clipboard-history-v2/` (V1 unchanged).

Nothing new was added: no dependency, framework, dashboard, render engine or DB migration.

## CR-A4 disposition
| CR | Disposition |
|---|---|
| CR-A4-01 native agent / canary | **PARTIAL.** The adapter, gates, shared ledger, failover and sticky refusal are built and tested with a fake CLI. Canary 1 (digest `7733a301…`) failed before dispatch on a schema-draft error. That is fixed, and a zero-cost argv preflight was added. The corrected canary 2 (digest `1db28dce…c769c`) is waiting for owner approval). No live PASS is claimed |
| CR-A4-02 offline TTS | **FIXED.** Python audit-hook guard: network-TTS imports and non-loopback sockets are denied; a self-test runs before render; a denial gives RETRYABLE, a missing guard gives BLOCKED. Both native runs reported ENFORCED |
| CR-A4-03 scene integrity | **FIXED.** Sealed snapshot plus manifest; tampering before render is blocked; the authored files are re-checked after render; TECH_QA runs on a hash-verified copy; REVIEW_READY re-binds the master sha |
| CR-A4-04 rights lifecycle | **FIXED.** Owner-only, append-only REVOKE/SUPERSEDE/EXPIRE events (no migration), evaluated at ASSETS, RENDER, REVIEW_READY and release; stale approval also catches backdated events |
| CR-A4-05 orphan renders | **FIXED.** The render lock records the host, the worker pid and its start time, the fence, and the engine pid and its start time. Reconcile kills only on a full match; a live hard-kill test exists |
| CR-A4-06 benchmark | **PARTIAL.** Serial runs were measured; parallel was NOT_RUN (RAM). No speedup is claimed |
| CR-A4-07 native rerun | **DONE.** 9/9 on the final code (pipeline-v2b) |
| CR-A4-08 creative quality | **IMPROVED.** V2: visual-first hook, demonstrated proof (labelled as an illustration), varied beats, specific CTA. Timecoded V1→V2 review is in PILOT_V2_REPORT |
| CR-A4-09 factual accuracy | **FIXED.** "Clear all keeps pinned items", "off by default" and "25 entries" are sourced from Microsoft Support (read 2026-12-04) |
| CR-A4-10 R-09 flake | **FIXED.** Virtual clock |
| GSAP | The owner decision is recorded: No Charge license accepted for internal commercial video production (not for prohibited uses or a competing builder). It is still shown as "owner attestation pending" in the asset receipt text, because that receipt wording was not changed in R1 |

## Acceptance matrix R1-T01..T27
| ID | Status | Evidence |
|---|---|---|
| T01 baseline and owner changes preserved | PASS | `lumreels_after.txt`, A0–A4 docs unchanged, hash before = after |
| T02 no owner DB writes or implicit migration | PASS | `owner_data_untouched.txt` (identical to A4); isolated data dirs only |
| T03 Kokoro failure cannot reach network TTS | PASS (Python scope) | `pyguard.test.ts` (native), production-r1 offline tests, M147–M151, ENFORCED in both native runs |
| T04 scene manifest tampering blocked before render | PASS | production-r1 scene-integrity tests, M152–M155 |
| T05 rights revoke/expiry invalidates eligibility | PASS | R1-A04a–d, M156–M162, M177 |
| T06 orphan recovery, fencing, no duplicate accepted stage | PASS | R1-A05 (including a live hard kill), M163–M165, production stress 3/3 |
| T07 R-09 deterministic | PASS | review-fixes R-09 on a virtual clock, M166 |
| T08 canary approval, billing and tool scope fail closed | PASS | agent-claude-cli tests, M169–M171, M175 |
| T09 native Claude output schema (live) | **NOT_VERIFIED**: canary 1 rejected by the CLI pre-dispatch (schema draft); canary 2 awaits approval | AGENT_CANARY_STATUS §1b, `evidence/canary/r1_canary1_receipt_*.json` |
| T10 shared budget and fixture fallback | PASS (fake CLI) | R1-T10/T11, M167, M168, M174 |
| T11 sticky refusal, no unauthorized fallback | PASS (fake CLI) | R1-T10/T11 step 4 |
| T12 correct sourced claims incl. pinned items | PASS | PILOT_V2_REPORT Facts |
| T13 authentic demo or labelled illustration | PASS (illustration, labelled) | provenance `demo: UNAVAILABLE`; on-screen tag |
| T14 distinct purposeful beats, clear hook | PASS (developer review) | beat table, timecoded review |
| T15 verified audio/asset rights | PASS | 5 receipts CLEARED; rights re-checked at RENDER/REVIEW_READY |
| T16 real final workflow 9/9 and master SHA | PASS | pipeline-v2b, `59254f06…` |
| T17 technical QA and full decode | PASS | TECH_QA PASS; decode, black, freeze and silence all clean |
| T18 visual/creative review with timecodes | PASS (developer) | PILOT_V2_REPORT; v2b contact sheet |
| T19 owner playback remains explicit | PASS | HUMAN_PLAYBACK_PENDING; RELEASE_READY false |
| T20 comparable benchmark or honest NOT_RUN | PARTIAL | serial measured, parallel NOT_RUN |
| T21 regression and targeted mutations | PASS | verify 312/312, A0 45/45, E2E 40/40, mutation table |
| T22 concurrency, stress, cancellation | PASS | stress 3/3, production stress 3/3, cancellation tests |
| T23 source/evidence integrity | PASS | content hash identical; SHA256SUMS; no media, DB or secrets committed |
| T24 independent review and recheck | PASS | QA_AND_REVIEW (1 P0, 2 P1 fixed) |
| T25 $0 incremental and usage report | PASS | TOKEN_COST_AND_CAPACITY |
| T26 Windows native / macOS honest | PASS / macOS NOT_RUN | Windows 11 native runs |
| T27 A5, publication and real-plan gates locked | PASS | no publish intents created (R1-A04b asserts 0); release state never RELEASE_READY without owner playback; A5 HOLD |

## Owner actions
1. **Watch and listen to the MP4** above. If it passes, record the human playback review against that exact sha. Any revision invalidates the review.
2. **Canary (optional).** Approve or decline the exact command in AGENT_CANARY_STATUS §3, digest `1db28dce…c769c` (canary 2; the canary 1 approval is spent). Run it yourself from a normal PowerShell, not from inside a Claude Code session, and check `/usage` before and after.
3. If the asset receipt wording should say so, confirm that the GSAP attestation can be recorded as "owner accepted" (the decision is already given).

## Next
Do not start A5. If the owner approves the canary, run it, record the receipt, and update T09 and the live flags. Otherwise R1 stops here.
