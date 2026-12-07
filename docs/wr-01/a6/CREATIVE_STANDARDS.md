# Work Rewired creative standards (A6, reusable)

Source: the independent video review of Kokoro Pilot V2 (relayed by the owner, 2026-12-07) and the measured V1/V2
comparison. These standards apply to every future Short. They are **not** Kokoro-specific.

## Reviewer disposition recorded for V2

| Item | Disposition |
|---|---|
| Master `3a9c0f1d…` | TECHNICAL_QA PASS (independently re-verified: 45.2 s, 1080x1920, 30 fps, 1,356 frames, H.264/AAC 48 kHz, -14.1 LUFS, -1.0 dBTP, full decode) |
| Creative | ACCEPTABLE_FOR_PILOT. Reviewer scores: V1 5.5/10, V2 7.4/10. |
| Duration 45.2 s | Accepted; no trim. |
| CREATIVE_PACING_QA `pixel_scene_gap` FAIL (4.5 s; the cut at 8.0 s scores 0.19 against the 0.20 threshold) | Measurement kept as FAIL; threshold unchanged. **Reviewer disposition:** the 8.0 s transition (blue kinetic card → dark checklist) is a real, visible change of subject and layout. No re-render only to turn the metric green. |
| Kokoro V3 | Not requested. |
| PUBLIC_RELEASE_APPROVAL | NOT_GRANTED. HUMAN_PLAYBACK still needs the owner's own confirmation. |
| Agent usage | 7,096 output tokens on the revision call accepted; EXTRA_COST $0. |

## Standards for the next videos

| # | Standard | Where it lives in the workflow |
|---|---|---|
| S1 | Brand palette first: black, white and lime; other colours only as small accents. Never put two low-contrast dark palettes next to each other (V2's blue → ink cut was nearly invisible to the pixel check). | Compiler palette rule (next compiler version; V2 stays reproducible under `wr.scene-compiler/2`). |
| S2 | Fewer typography cards and icon layouts. Each shot shows an object, a screen or a result, not only words. | Brief rule; `text_only_share` check (<= 0.5) stays. |
| S3 | Prefer object-centric animation, layered motion, camera moves that reveal something, and real software demonstration (recorded captures) where LumReels supports it. | Brief rule; `proof_coverage` check (>= 0.15, needs a CLEARED DEMO_CAPTURE). |
| S4 | One primary target audience per video, named in the brief and in `audienceHypothesis`. | Brief field `audience`; content plan slot field. |
| S5 | Practical benefit before technical specifications (say what it does for the viewer; specs only as proof). | Brief rule; reviewer rubric `benefit_early`. |
| S6 | A specific CTA that fits the content (an action the viewer can take now), no growth or income promise. | Brief rule; existing CTA policy. |
| S7 | Proof-based storytelling: every key claim is shown by a real capture or a sourced fact. | Contract (claims need sources; voice_compare needs real samples, fail-closed since A6). |
| S8 | Pixel motion alone never proves creative pacing. Pacing is judged on shot starts, real-sample starts and subject changes, with the pixel check only as a supporting signal and a reviewer disposition when they disagree. | `creative-qa.ts`: background motion is never counted; the pixel gap check stays as a signal. |
| S9 | Improvements live in the reusable path (contract, compiler, creative QA, brief rules, `shotBriefProblems`), never in topic-specific code. | `CREATIVE_BRIEF_RULES_V2` (packages/production/src/creative-standards.ts) is merged into every V2 brief by the pilot script. |

## What stays topic-specific

Only the facts, sources, allowed assets, the recorded capture and the topic task (the `brief.json` of a pilot). The rules
above are not copied into each brief.
