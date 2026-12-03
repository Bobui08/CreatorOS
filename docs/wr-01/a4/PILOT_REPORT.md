# A4 real Short pilot: "Lost what you copied? Windows clipboard history (Win+V)"

Mode **ISOLATED_PILOT** (`pilotAuth: DEV_TASK_A4, production-only, no publish`). contentKey `pilot:clipboard-history`.
Nothing was uploaded, scheduled or published, and no account was connected. REVIEW_READY ≠ publish approval.

## Final deliverable
| Item | Value |
|---|---|
| MP4 (outside Git) | `E:\Downloads\wr-studio-a4-media\pilot-01\final-r3\clipboard-history-looks.mp4` |
| sha256 | `e1f0d81d30453d29d901564ed34a8fbc0394dc6c07660218174475ad00c10850` |
| Size / duration | 7418914 bytes / 36.00 s, 1080x1920 H.264 30 fps yuv420p (1080 frames), AAC 48 kHz stereo |
| Loudness | -14.2 LUFS integrated, true peak -1.2 dBTP |
| Contact sheet | `E:\Downloads\wr-studio-a4-media\pilot-01\final-r3\contact-sheet.png` (9 timecoded frames, one per beat) |
| Receipts | `E:\Downloads\wr-studio-a4-media\pilot-01\final-r3\receipt.json` (doctor, validation, render, probe), `qa.json` (TECH_QA gate) |
| Source of truth (in Git) | `tests/production/pilot/clipboard-history/{creative-bundle.json, scene/index.html, scene/audio.json}` |

## What is in the video (requirement → where)
| Required | Delivered |
|---|---|
| Script | 11 voice lines, 36 s, US English. Hook in 0–3 s ("You copied it. Then you lost it.") |
| Storyboard | 9 beats b1–b9 in `creative-bundle.json` (purpose, visual, motion, transition, narration, caption, assets, sfx). Schema-valid (`CreativeBundleSchema`) |
| Motion graphics | Kinetic type, keycap pops, illustrated clipboard panel, cursor moves, card drops, pins, restart spin, toast, CTA. Deterministic `render(t)` |
| Voice | Kokoro-82M `am_michael`, local and offline (`HF_HUB_OFFLINE=1`). The log proves Kokoro synthesized every line in this attempt with no edge-tts |
| Music | LumReels procedural "upbeat", seed 4401, sidechain-ducked under the voice |
| SFX | 27 cues (swoosh/impact/whoosh/pop/click/swipe/success/bubble/ding/chime/stamp/riser/sparkle/notification) synced to on-screen actions |
| Transitions | Lime flash cuts at 3.0, 7.6 and 29.3 s; continuous panel transitions inside b3–b8 |
| Captions | One active line at a time, keyword highlighted, inside the safe zones |
| Quality verification | `qa.json`: 14 automated checks (format, duration, frames, audio, loudness ±1 LU, TP ≤ −1 dBTP, decode, black/freeze/silence, voice timing, safe zones) plus a human-style frame review of the contact sheet |

## Claims and sources (CONTENT_QA)
Source `ms-support-clipboard`: Microsoft Support, "Using the clipboard" (Windows 10/11),
https://support.microsoft.com/en-us/windows/clipboard-in-windows-c436501e-985d-1c8d-97ea-fe46ddf338c6 , read 2026-12-04.
Claims c1–c6 (Win+V opens history; first time select Turn on; up to 25 items; select an item to paste; restart clears
except pinned; Clear all) are each stated on that page. The video makes no other factual claim. The panel is an
**illustration** (labeled on screen, and `claimsDemonstration=false`), not a screen recording. No Windows logo is used.

## Attempts (retries create new revisions; nothing is overwritten)
| Attempt | Result | Why |
|---|---|---|
| draft (pre-adapter, shell) | OK 218 s | first look. TP −0.3 dBTP was too hot and the `<b>` was synthetic-bold |
| final-r1 (adapter, looks) | **FAILED** after 8.5 s, exit 1 at HyperFrames "Checking browser". Not reproducible: the same env and quality reached frame capture in a debug run, with no orphan processes | kept as failed-attempt evidence; the adapter reported `ok:false` correctly |
| final-r2 (adapter, looks) | render OK 181 s, Kokoro, −14.1 LUFS, TP −1.0. **TECH_QA FAIL**: captions in the bottom 320 px Shorts UI zone (363 frames) | fixed layout (panel up 70 px, captions 1450 px, width 840) |
| final-r3 (adapter, looks) | **PASS**: render 148 s (174 s end to end), Kokoro, -14.2 LUFS, TP -1.2 dBTP, TECH_QA 14/14, 0 frames with text in the safe zones | final |

## Same pilot through the production workflow (svc.production, final code)
The same creative bundle and scene went through the full 9-stage workflow (PREPARE → … → REVIEW_READY) using an isolated
data directory and media root. It ran on the final code, after all review fixes: scene allowlist, audio-spec check,
HyperFrames integrity check, `LUMREELS_JAIL`, voice gate and the M1 media route. The first pipeline run
(`pipeline-pilot`, before the fixes) is superseded and kept only as history.

| Item | Value |
|---|---|
| Run | `E:\Downloads\wr-studio-a4-media\pipeline-pilot-2\` (data + media outside Git), driver `.tmp/a4-pipeline-pilot.ts` |
| Stages | 9/9 SUCCEEDED, each with one ACCEPTED receipt (attempt fence 1) |
| VALIDATE | ok. 1 finding, waived: `hf:gsap_timeline_registered_before_async_build`, which comes from LumReels `engine/runtime/scene.js` |
| Master | `…\pipeline-pilot-2\media\ws-main\a4-pilot\_production\pilot-clipboard-history-1\render\attempt-1-prun-f0okfhicg9o6\out\master.mp4` |
| sha256 / size | `9a8a03f26a81a105ed1c0f697ff49fe9f07b22dbb06b0bf9d80299c1e96f6c58` / 7416745 bytes |
| Render | 156.6 s (looks); voiceEngine `kokoro`; label NATIVE / REAL / DEV_AGENT_AUTHORED |
| TECH_QA | PASS, 0 findings. Safe zones: 0 frames with text in the bottom 320 px or top 140 px |
| Release | `HUMAN_PLAYBACK_PENDING` (TECH_QA_PASS, rights cleared, CONTENT_QA needs a human playback receipt); RELEASE_READY = false |
| Wall | 178.6 s end to end |
| Evidence | `docs/wr-01/a4/evidence/pipeline-2/pipeline-result.json` |

The two MP4s come from the same scene and audio spec but are not byte-identical. Bit-reproducibility across runs was not
investigated and is not claimed.

## Verdicts
REAL_SHORT_PILOT = PASS (pending owner playback) · TECH_QA = PASS (14/14) · CONTENT_QA = PASS (dev review, claims sourced) · AUDIO_RIGHTS = CLEARED ·
HUMAN_PLAYBACK = **PENDING_OWNER** (the owner must watch it with audio on) · LUMREELS_NATIVE_SMOKE = PASS.
