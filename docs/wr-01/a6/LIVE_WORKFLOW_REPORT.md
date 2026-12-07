# WR-01.A6: live creative workflow report (S6, S7, S8)

## Flow and status

| Step | What happened | Evidence | Status |
|---|---|---|---|
| 1. Facts | 10 facts checked against the Kokoro model card, GitHub and PyPI (2026-12-07) | `tests/production/pilot/kokoro-local-tts-v1/{facts,provenance}.json` | DOC_VERIFIED |
| 2. Native AI bundle | One Claude CLI call approved by the owner (digest `90fd4101…`), subscription only | `evidence/pilot/claude-call-1/` | NATIVE_VERIFIED |
| 3. Scene | Deterministic compile (r1, then r2 transitions, then r3: Kokoro pinned, measured-TTS retime, continuous motion) | `evidence/pilot/scene-r3/` | FIXTURE_VERIFIED (lint 0/0) |
| 4. Real render | Production pipeline (queue, stages, native LumReels adapter), isolated data dir, offline TTS guard ENFORCED (0 denials), Kokoro `am_michael`, 261.8 s, master sha256 `046f6a9e…b5e2` (17,480,558 bytes) | `evidence/pilot/render-r3b/{pipeline-result,render,sealed-manifest}.json` | NATIVE_VERIFIED |
| 5. Technical QA | PASS, 0 findings: h264 1080x1920 30 fps, 1608 frames, AAC 48 kHz stereo, 53.6 s (= bundle total), 0 decode errors, -14 LUFS, -1.3 dBTP, no black/freeze/silence segment. CONTENT_QA = HUMAN_PLAYBACK_REQUIRED, REVIEW_READY = HUMAN_PLAYBACK_PENDING | `evidence/pilot/render-r3b/{techqa,contentqa,review}.json`, `contact_sheet_r3b.jpg` (16 frames, all with content and captions) | NATIVE_VERIFIED |
| 6. Owner playback | The owner watches the whole MP4 (round 2) | | PENDING_OWNER |
| 7. Private upload of the new pilot | Not offered in A6: no general-workflow live path yet (SECURITY_AND_QA §S7) | | NOT_RUN |
| 8. Analytics readback | Needs the S13 release and a read-only consent (round 3) | | NOT_RUN |

## Render attempts (all local, $0)

| Attempt | Scene | Result | Cause | Kept |
|---|---|---|---|---|
| r2 a1, a2 | r2 | RENDER_FAILED (RETRYABLE), master not accepted | Offline guard BLOCKED: LumReels probed `edge_tts` because `audio.json` did not pin the engine. Kokoro also overran two beats (digits read out) | no (evidence only) |
| r3 probe | r3 (no motion fix) | engine `ok:false`, same guard cause, confirmed by a direct engine call with the log tail | same | no |
| r3 | r3, engine pinned, retimed | RENDER, TECH_QA and CONTENT_QA ran, guard ENFORCED; TECH_QA FAIL: 9 FREEZE_SEGMENT findings (2 to 5 s static cards after the entry animation) | static holds | no |
| r3b | r3 + continuous push-in and 1 px/frame dot drift | ALL 9 stages SUCCEEDED (run `prun-6xgffth5lhzx`), TECH_QA PASS 0 findings | | yes (local media only, not in Git) |

## Platform metadata (built from the retimed bundle, validated by the adapters)

`evidence/pilot/platform-metadata.json`: YouTube private, no `publishAt`, `containsSyntheticMedia: true`, category 28,
problems `[]`; TikTok MANUAL_REQUIRED, problems `[]`; Facebook BLOCKED (placeholder page id), problems `[]`. Nothing was
sent to any platform.

## Known engine lint note

The render log shows one HyperFrames lint error, `gsap_timeline_registered_before_async_build`. It comes from the
LumReels runtime (`engine/runtime/scene.js`), not from the authored scene, and was dispositioned in A0
(`packages/production/src/engine-lumreels.ts`). It only matters when a scene is nested as a sub-composition; this Short
is a top-level composition and the contact sheet shows the animation on every frame. LumReels stays read-only.

## Flags from this report

| Flag | Status |
|---|---|
| LIVE_CREATIVE_WORKFLOW_VERIFIED | PARTIAL: native AI bundle and real native render; owner playback pending; private upload and analytics readback NOT_RUN |
| LIVE_PRIVATE_DISPATCH_VERIFIED | NO: private-live capability FIXTURE_VERIFIED in the general dispatcher; the live run needs a trusted plan-authorization import (A7 candidate) |
| LIVE_FAILOVER_VERIFIED | NO: BLOCKED (no zero-cost, approved fallback provider; see SECURITY_AND_QA §S8) |
