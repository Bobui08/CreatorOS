# WR-01.A6 Kokoro Pilot V2: report

Status: **RENDERED, TECHNICAL_FREEZE_QA PASS, CREATIVE_PACING_QA FAIL (1 of 15 checks, near the threshold),
VISUAL_STORYTELLING_QA = REVIEWER_ASSESSMENT_REQUIRED, HUMAN_PLAYBACK = OWNER_WATCHED 2026-12-07, ACCEPTABLE_FOR_PILOT (owner agrees with the reviewer)**. Nothing was uploaded.

## What was made

| Item | Value |
|---|---|
| Creative source | NATIVE_AGENT: Claude CLI (claude-sonnet-5-5, subscription), call 1 + ONE focused revision (call 2) |
| Master | 45.2 s, 1080x1920, 30 fps, sha256 `3a9c0f1d3bfe61f754649d021ef9716a053eea66f00e47ee5f335c83467dad93` (local media root, not in Git) |
| Contact sheet | sha256 `f16b47306550417dead95bcba8ddd155857675a5140157f89ea71ff1f828c1db` (local) |
| Narration | Kokoro af_heart, local, offline guard ENFORCED; line lengths MEASURED (`evidence/v2/final/measured-voice.json`) |
| Real proof | 2 recorded Kokoro WAVs (af_heart, am_michael) played in the comparison at 12.8 s and 16.1 s, hash-bound (`37066c48…`, `c307440e…`); recorded terminal run replayed (capture `bc39ec89…`) |
| Audio | voice inserts APPLIED, -14.1 LUFS, true peak -1.0 dBTP; re-master NOT_NEEDED |
| Gates | TECH_QA PASS; CONTENT_QA HUMAN_PLAYBACK_REQUIRED; REVIEW_READY `HUMAN_PLAYBACK_PENDING` |

The format target in the GO is 35-45 s. V2 is **45.2 s**: the measured narration plus both samples needed 0.2 s more in
the comparison beat (`timing-only-diff.json`). The bundle text was not changed by the retime.

## Agent calls (one call + one revision)

| Call | Digest | Result | Output tokens | Cache create / read | List price (subscription, not billed) | Wall |
|---|---|---|---|---|---|---|
| 1 | `719250a9…` | schema-valid, but **no voiceSamples**: the comparison would have been silent | 8,618 | 7,774 / 0 | $0.117 | owner-run |
| 2 (revision) | `a5debceb…` | all 7 listed problems fixed; brief rules 0 problems; schema OK | 7,096 | 8,645 / 3,438 | $0.106 | 40.6 s |

The 7 problems sent to the revision were computed deterministically (schema rule, `shotBriefProblems`, planned
creative QA): see `evidence/v2/revision-dry/pilot_plan.json`. The contract now rejects a voice_compare shot without
samples, so this cannot pass silently again. EXTRA_COST = $0.

## Render receipts and time

| Step | Wall |
|---|---|
| Pass 1 (draft, measures the real TTS lengths) | 281 s end to end (render 217 s) |
| Recompile with measured lengths + planned creative QA | < 5 s |
| Pass 2 (looks, final) | 305 s end to end (render 264 s) |

A first pass-1 attempt stopped at request creation (no media): the pilot provenance names the demo receipt
`demo-capture`, the recording minted `demo-kokoro-mxd2vomh`. The pipeline now registers the recorded receipt under the
id the bundle cites and records the mapping with the capture hash (`render-summary.json` → `demoReceiptMapping`).

## V1 vs V2 (same CREATIVE_PACING_QA checks)

| Check | Limit | V1 (A5 pilot) | V2 |
|---|---|---|---|
| Verdict | | FAIL | FAIL (pixel gap only) |
| Duration | 35-45 s | 53.6 s | 45.2 s |
| Shots / visual events | | 8 / 8 | 17 / 19 |
| Longest hold on one subject | <= 3.5 s | **9.8 s** FAIL | 3.0 s |
| Median time between visual changes | <= 3.0 s | **6.65 s** FAIL | 2.5 s |
| Distinct shot types | >= 4 | 6 | 8 |
| Max words on screen per shot | <= 12 | **15** FAIL | 10 |
| Text-only share of runtime | <= 0.5 | **0.85** FAIL | 0.16 |
| Real proof coverage (cleared demo) | >= 0.15 | 0 (no real demo) | 0.21 |
| Frame 0 shows the hook | | title card | hook_result |
| Caption speed / min display | <= 20 cps / >= 0.7 s | 19.4 / 0.46 s WARN | 18.0 / 0.70 s |
| Narration pace | 2.0-3.4 w/s | 2.01 | 2.61 |
| Palettes / camera moves | >= 3 / >= 3 | 1 / 1 WARN | 5 / 6 |
| Longest gap between pixel scene cuts | <= 4.0 s | **53.6 s** FAIL (0 cuts) | **4.5 s** FAIL (17 cuts) |

V2 pixel gap: the change at 8.0 s (blue kinetic card → dark checklist) is visible, but its ffmpeg scene score is
0.19 against the 0.20 threshold because both backgrounds are dark. The threshold was **not** changed after the fact.
Fix for the next render (compiler, deterministic, no AI call): never place two low-contrast palettes (blue, ink) next to
each other. It is listed for the one remaining re-render together with the owner's playback notes.

## Still open (never auto-passed)

- VISUAL_STORYTELLING_QA: rubric in `evidence/v2/final/creative-pacing.json` (`visualStorytelling`), unrated.
- HUMAN_PLAYBACK: the owner watches the local MP4 and decides.
- Upload: none. One private upload of V2 needs plan authorization, rights, playback PASS and its own exact approval.
