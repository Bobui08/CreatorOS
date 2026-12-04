# WR-01.A4: ChatGPT independent review record and owner decisions

Recorded 2026-12-04. The source is the owner's message relaying ChatGPT's independent document, architecture and MP4
review of WR-01.A4 (commit `4b122fa`, code `4489cc4`).

The A4 documents in `docs/wr-01/a4/` are hash-pinned (`docs/wr-01/a4/SHA256SUMS`) and are **not edited**, following the
CR-A3-07 rule. This file records the review on top of them.

## Verdict
**A4_CORE_READY_WITH_LIMITATIONS.**

ChatGPT accepted the Production Engine and the native LumReels integration. ChatGPT checked the pilot MP4 directly
(SHA-256, FFprobe, FFmpeg, and an analysis of 18 frames). The video parameters, audio parameters and SHA-256 all match
the A4 reports.

| Flag | Value |
|---|---|
| TECHNICAL_QA | **PASS** |
| CREATIVE_QA | **REVISION_REQUIRED**. The video still reads as an animated slide / UI illustration. It does not yet reach Work Rewired's goals for visual storytelling, layered motion graphics and retention |
| HUMAN_PLAYBACK | **PENDING_OWNER** |
| RELEASE_READY | **NO** |
| A5_SECURITY_GATE | **HOLD** (unchanged) |
| LIVE_PUBLISHING_READY | **NO** (unchanged) |

## Owner decisions
1. **Pilot video:** accepted as a **technical pilot only**. It is not approved for release. The owner records
   HUMAN_PLAYBACK after watching and listening to the whole video.
2. **GSAP license:** the GSAP Standard "No Charge" License is **accepted** for use as an internal tool that produces
   commercial videos. It does not extend to prohibited uses, or to a visual animation builder that competes with
   Webflow.
3. **Owner DB migration v3 → v5:** **not performed**. The owner data stays as it is. Upgrade happens only when the owner
   wants the new Dashboard version, and only with separate approval of the exact command.
4. **Claude CLI canary:** **agreed in principle**, with these limits:
   - at most one model call;
   - existing subscription, $0 extra cost;
   - limited workspace and tool permissions.

   The exact command and a quota check must be presented to the owner before it runs. **Status: NOT RUN.**

## Review findings (open, for WR-01.A4.R1 unless stated)
| ID | Finding | Relation to A4 | Status |
|---|---|---|---|
| CR-A4-01 | The native creative agent is not verified. DEV_AGENT_AUTHORED is not runtime automation | A4 `AGENT_CANARY_STATUS.md`; LIVE_PROVIDER_VERIFIED = NO | OPEN |
| CR-A4-02 | Block the edge-tts fallback **before** any network request when Kokoro fails | A4 I1 residual: LumReels may attempt edge-tts, and WR only refuses the result afterwards | OPEN |
| CR-A4-03 | Re-hash the scene immediately before render | A4 M2 (accepted as A5) | OPEN |
| CR-A4-04 | Add rights revocation and a rights recheck before release | A4 M4 (accepted as A5) | OPEN |
| CR-A4-05 | Handle orphan render processes when a worker crashes | A4 M5 (accepted as A5) | OPEN |
| CR-A4-06 | Benchmark serial and parallel runs at the same quality and cache state | A4 `BENCHMARK_AND_CAPACITY.md` (the parallel run used `draft`) | OPEN |
| CR-A4-07 | Verify the native pilot on the final code when needed | A4 pilot `final-r3` vs `pipeline-pilot-2` | OPEN |
| CR-A4-08 | Improve the Creative Quality Gate | CREATIVE_QA = REVISION_REQUIRED | OPEN |
| CR-A4-09 | Correct the "Clear all" claim: pinned items are not removed | A4 `PILOT_REPORT.md:34` and the pilot's script / on-screen text | OPEN |
| CR-A4-10 | Record and resolve the A1 R-09 timing flake | A4 `QA_REPORT.md` matrix run 2 (`review-fixes.test.ts:277`) | OPEN (recorded) |

## Scope guard
- A4 is **not** redone. No new framework, dependency or agent swarm.
- Planned next step: **WR-01.A4.R1 — Creative Intelligence & Native Agent Validation**. Small scope; video quality
  and real runtime verification come first.
- **No implementation starts until the owner sends the A4.R1 Execution Prompt.**
