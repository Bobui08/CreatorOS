# A4.R1 Pilot V2: "Copied something and lost it?" Windows clipboard history (Win+V)

Mode: **ISOLATED_PILOT**. This is not a real content-plan slot. Nothing was uploaded, scheduled or published.
The topic is the same as V1, so the two versions can be compared directly. Script, storyboard and scene are **DEV_AGENT_AUTHORED** (Claude Code development session, Track B). There was no live runtime agent call.
Demo = **UNAVAILABLE (illustration)**. HUMAN_PLAYBACK = **PENDING_OWNER**.

## Deliverable: WR workflow master on the final code (CR-A4-07)
This is the MP4 for review. It came out of the real WR 9-stage workflow (PREPARE → REVIEW_READY) on the final R1 code, on an isolated data dir and media root, with the native LumReels adapter. No manual post-processing.

| Item | Value |
|---|---|
| MP4 (outside Git) | `E:\Downloads\wr-studio-a4-media\r1\pipeline-v2b\media\ws-main\r1-pilot\_production\pilot-clipboard-history-v2\render\attempt-1-prun-piwo20dr7r1t\out\master.mp4` |
| SHA256 | `59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68` (9,293,438 bytes) |
| Workflow | 9/9 stages SUCCEEDED, one accepted receipt each; wall 228.7 s (render 200.1 s); TECH_QA PASS (0 findings); release state HUMAN_PLAYBACK_PENDING; RELEASE_READY false |
| Video | H.264 High, 1080x1920, 30 fps, yuv420p, 1080 frames, 36.000 s |
| Audio | AAC-LC 48 kHz stereo, 36.000 s; **-14.1 LUFS**, true peak **-1.2 dBTP**, LRA 2.7 LU (ebur128, measured) |
| Decode / defects | full decode 0 bytes stderr; blackdetect / freezedetect / silencedetect: 0 / 0 / 0 events |
| Voice | Kokoro `am_michael`, local; OFFLINE_TTS_GUARD **ENFORCED** (self-test PASS, 0 denials) |
| Audio re-master | evaluated, **NOT_NEEDED** (-1.2 dBTP is within the limit); the WR re-master step is in the receipt (`render.json`) |
| Contact sheet | `E:\Downloads\wr-studio-a4-media\r1\pipeline-v2b\qa\contact-sheet-1fps.png` (36 frames, 1 per second). Same beats and layout as final-r2a; the "Illustration" tag is shown whenever the panel is on screen |
| Driver / result | `evidence/pipeline-v2/r1-pipeline-v2.ts`, `evidence/pipeline-v2/pipeline-result-v2b-final.json`, `evidence/pipeline-v2/pipeline-v2b.log` |

Notes:
- **Earlier native run.** A run before the review fixes (`r1/pipeline-v2`, master sha `3e28fac2…a693`, -14.1 LUFS / -1.4 dBTP, also 9/9 PASS) is kept as history in `evidence/pipeline-v2/pipeline-result-v2-prereview.json`. The review fixes changed `engine-lumreels.ts` and the service, so the native run was repeated on the final code (pipeline-v2b).
- **Video stream differs between renders.** The video-stream hashes of v2, v2b and final-r2a all differ: `6717353a…`, `861b1983…` and `083173c5…`. Kokoro output is not bit-reproducible, and the captions follow the voice timing. The timecoded review below was made on final-r2a. The v2b contact sheet shows the same composition at every second.
- **True peak varies by render.** Across the four native renders of this scene it was -1.4, -0.58, -1.4 and -1.2 dBTP. When a render overshoots, the workflow now repairs it with the receipted re-master (`audioRemaster: APPLIED`). Without that step, TECH_QA fails it, as r2 showed.

## Standalone reference master (Track B, before the workflow run)
### Final master (standalone)
| Item | Value |
|---|---|
| MP4 (outside Git) | `E:\Downloads\wr-studio-a4-media\r1\pilot-v2\final-r2a\clipboard-history-v2-looks.mp4` |
| SHA256 | `f0385e12daf4bf5c2870a6c50e0fd247e800b6a43c0a842d47c1bb37dd955f95` (9,288,092 bytes) |
| Video | H.264 High, 1080x1920, 30 fps, yuv420p, 1080 frames, 36.000 s |
| Audio | AAC-LC, 48 kHz, stereo, 192 kb/s, 36.000 s (A/V durations equal) |
| Loudness | **-14.7 LUFS** integrated (ebur128), or -14.87 by loudnorm. True peak **-1.6 dBTP** (ebur128) / -1.57 (loudnorm). LRA 2.7 LU |
| Repo inputs | `tests/production/pilot/clipboard-history-v2/{creative-bundle.json, provenance.json, scene/index.html, scene/audio.json}` (index.html sha256 `d5cd3a03…`, audio.json `f06f4c92…`, bundle `b13e5599…`) |
| Contact sheet | `E:\Downloads\wr-studio-a4-media\r1\pilot-v2\final-r2a\contact-sheet.png`: 36 frames, one per beat plus frames around every transition |
| V1 sheet (same method) | `E:\Downloads\wr-studio-a4-media\r1\pilot-v2\v1-review\v1-contact-sheet.png` (24 frames) |

**How the master was produced.** The video stream comes from the native LumReels `looks` render `final-r2` and was stream-copied bit-exactly (the video-stream sha256 `083173c5…` is the same in r2 and r2a).
The audio is LumReels' own `final-r2/audio/mix.wav`, re-encoded once with `volume=-0.6dB` and AAC 192k. This was needed because the native r2 AAC measured **-0.58 dBTP**, which fails the -1 dBTP gate, even though its mix.wav measured -1.46 dBTP. The AAC encode overshoots.
This audio-only step is a **WR-side post-process, not engine output.** The overshoot depends on the voice audio: r1 (different Kokoro WAVs) measured -1.4 dBTP. Both benchmark renders reused r2's voice WAVs and measured -0.6 dBTP again, so for a given voice it is deterministic. Kokoro output is also not bit-reproducible: the voice WAV hashes differ between r1 and r2.
→ Open issue for the WR workflow (CR-A4-07): TECH_QA correctly fails TP > -1 dBTP. A production fix needs a deterministic true-peak margin after encoding, either a WR adapter remux like this one or a request to the LumReels owner. LumReels is read-only here.

## Attempts (nothing overwritten; all under `E:\Downloads\wr-studio-a4-media\r1\pilot-v2\`)
| Attempt | Result | Notes |
|---|---|---|
| `p1-preview` | preview grid + 4 full-size frames (`engine/preview.mjs`), no MP4 | Fixed: hook group was top-heavy; Ω glyph missing in JetBrains Mono; address text collided with the "kept" tag; source line was 28 px |
| `final-r1` | looks render OK, 250.4 s, Kokoro (no edge-tts). sha `125fef90…` -14.1 LUFS / -1.4 dBTP | **Superseded.** Technical gates passed. Visual review found: the "still in history" tag reached x≈990, y≈1140, into the Shorts right action column; at 9.3 s and 17.4 s, transition frames stacked 3 layers |
| `final-r2` | looks render OK, 245.5 s, Kokoro (no edge-tts). sha `9b490ae2…` | One targeted revision: tag moved left, transition timing cleaned up, panel close-up scale 1.06 → 1.03. **TECH_QA FAIL: true peak -0.58 dBTP** (AAC overshoot) |
| `final-r2a` | **FINAL**. r2 video stream-copied plus an audio-only re-encode of r2's mix.wav at -0.6 dB | All gates below PASS |

Voice provenance: both render logs contain `giọng: Kokoro "am_michael" đọc 11 câu`, and 0 lines mention `edge`. Renders ran with `LUMREELS_PYTHON=…\.venv-tts\Scripts\python.exe` and `HF_HUB_OFFLINE=1`.

## Facts (CR-A4-09 corrected)
| Source id | Page | URL | Read |
|---|---|---|---|
| ms-support-clipboard | Microsoft Support, "Using the clipboard" (Windows 11/10) | https://support.microsoft.com/en-us/windows/clipboard-in-windows-c436501e-985d-1c8d-97ea-fe46ddf338c6 | 2026-12-04 |
| ms-support-shortcuts | Microsoft Support, "Keyboard shortcuts in Windows" | https://support.microsoft.com/en-us/windows/keyboard-shortcuts-in-windows-dcc61a57-8ff0-cffe-9796-cb9706c75eec | 2026-12-04 |

| Claim in video | Source wording (paraphrased) |
|---|---|
| Win+V opens clipboard history | shortcuts: "Windows logo key+V: Open the clipboard history" |
| Off by default; first time select Turn on | shortcuts: history "isn't turned on by default"; clipboard page: Win+V then "Turn on" |
| Keeps your last 25 copies | "limited to 25 copied entries"; older items are removed unless pinned |
| Pick any of them (not just the latest) | "You can paste multiple items from your clipboard history" |
| Pin the ones you reuse | "pin the items you tend to use all the time" |
| Restart clears; pinned items stay | "cleared each time you restart your PC, except for the items you've pinned" |
| **Clear all leaves your pins alone** | the clearing section says you can "clear everything—except pinned items", and Clear all is listed as one way to clear in that section. **V1 implied that Clear all removes everything. V2 shows the pins surviving Clear all.** Nuance: the "except pinned items" sentence introduces the section, and the Clear all sentence itself does not repeat it |

Not claimed: retrieving anything copied before history was on. The payoff is "turn it on now, before you need it", and the 29.4 s callback shows only copies made after it is on.
Also not claimed: sync across devices, the 4 MB / format limits, US demand, views, retention.
"Ctrl+V pastes only the latest" (17.5 s) is the general single-slot clipboard behaviour, used as contrast. It is not a sourced claim.

## Script / beat table (36.0 s, 12 beats)
| Time (s) | Narration (Kokoro am_michael) | Visual action | Proof source | Transition | Audio cue |
|---|---|---|---|---|---|
| 0.0–2.6 | 0.35 "You copy one thing. Then something else." | Frame 0 already shows the problem: a message with the selected code QX7-2M9P and Ctrl+C. The code flies into a 1-item clipboard tray (0.45). A second copy slams in and the code shatters into fragments, with a camera shake (1.58) | none (setup) | continuous | click 0.12, pop 0.45, click 1.27, thud 1.58, glitch 1.62 |
| 2.6–4.45 | 2.75 "And the first one? Gone." | Kinetic red **GONE.** slams in at 3.85 | — | rewind | impact 3.85 |
| 4.45–6.4 | 4.55 "But Windows can remember both." | REWIND tag. The fragments fly back and rebuild the code under the new copy. The tray becomes CLIPBOARD HISTORY | c1 (concept) | whip up/out | swoosh 4.5, ding 5.1, whoosh 6.25 |
| 6.4–9.2 | 6.6 "Press Windows plus V." | 3D macro keyboard with a dolly move. Win (7.0) then V (7.7) press down and turn lime. Kinetic **Win + V** | c1 | keys sink / panel rises | click 7.0, click 7.7 |
| 9.2–13.4 | 9.45 "It's off by default. The first time, select Turn on." | Layered Win+V panel (Illustration tag) over a dim background window, with a tilt and drift. History is off; the cursor clicks Turn on (12.2) | c2 | continuous | swipe 9.2, click 12.2, success 12.3 |
| 13.4–17.2 | 13.4 "From then on, it keeps your last twenty five copies." | 5 copies drop in newest-first (text, link, screenshot). The list scrolls through older items. The **25** badge counts 5→25 and punches at 15.65 | c3 | panel shrinks into split | 5 pops, whoosh 14.9, ding 15.65 |
| 17.2–20.3 | 17.3 "Not just the latest one. Pick any of them." | Before/after split. Top: Ctrl+V → only the latest; the code is struck out as "overwritten". Bottom: the cursor picks the code (18.9), it flies into a paste field and gets a check (19.3) | c4 | split collapses | swipe 17.2, click 18.9, pop 19.3 |
| 20.3–22.6 | 20.4 "Pin the ones you reuse." | Close-up; pins on the code (21.0) and the address (21.5) fill lime | c5 | dim | whoosh 20.15, stamp 21.0, stamp 21.5 |
| 22.6–26.3 | 22.6 "Restart your PC, and the list clears. Pinned items stay." | Dim. A ring draws around **RESTART**. Unpinned cards disintegrate into particles (24.05); the pinned ones restack and get "kept" tags (25.3) | c6 | continuous | riser 22.8, swoosh 24.05, sparkle 25.3 |
| 26.3–29.3 | 26.7 "Even Clear all leaves your pins alone." | 2 new copies drop in. The cursor clicks Clear all (27.35); the unpinned items swipe away and the pins stay | **c7 (CR-A4-09)** | whip out | 2 pops, click 27.35, swipe 27.5, ding 28.3 |
| 29.3–30.9 | (none) | Callback to the hook ("Next time:"): the same two copies now land in history. The code slides down instead of shattering and gets a "still in history" tag | c1–c3 | fade | whoosh 29.15, pop 29.8, bubble 30.0, chime 30.35 |
| 30.9–36.0 | 30.9 "Windows plus V. Turn it on now, before you need it." | Big Win+V keycaps press (31.2/31.5). Checklist ticks: 1 Press Win + V (31.8), 2 Select Turn on (32.75). Brand lockup + source line (33.9–34.2) | c1, c2 | end | clicks, 2 stamps, sparkle 33.9 |

Composition treatments: (1) message plus physical clipboard tray with shatter/rewind; (2) 3D macro keyboard; (3) layered UI panel with depth and camera tilt/push; (4) split before/after comparison; (5) dim-and-ring kinetic overlay; (6) callback plus checklist end card.
Music: LumReels procedural `upbeat`, seed 7303, -14 dB, auto-ducked under the voice. 44 SFX cues, each placed on an on-screen action.

## QA measurements (final-r2a)
| Check | Result |
|---|---|
| Format | h264 1080x1920 30/1 yuv420p, 1080 frames; aac 48000 Hz 2 ch; 36.000 s both streams → PASS |
| Full decode `ffmpeg -v error -i X -f null -` | exit 0, 0 bytes stderr → PASS |
| blackdetect (d=0.3, pix_th 0.05) / freezedetect (n=0.001, d=2) / silencedetect (-45 dB, 1 s) | 0 / 0 / 0 events → PASS |
| Loudness / TP | -14.7 LUFS (±1 of -14) / -1.6 dBTP (≤ -1) → PASS |
| Voice timing | 11 Kokoro lines, trimmed durations 1.42–3.62 s. Each ends ≥ 0.15 s before the next line starts; the last ends at 33.84 s. Captions are keyed to the same start times |
| Safe zones (YMAX ≥ 150 per frame) | bottom 320 px (y ≥ 1600): 0/1080 frames (max Y 137, from the dim falling red fragments at 1.6–2.6 s). Top 140 px: 0/1080. Right column lower half (x ≥ 918, 960 ≤ y < 1600): 358 frames contain bright pixels. Inspected crops (`final-r2a/qa/rightlow_check.png`): only caption line ends (captions are centred within x 120–960, the same as V1), panel edges, a pin icon and the cursor. No key information. In r1 the "still in history" tag crossed this zone; fixed in r2 |
| Font check (engine) | FONT_SMALL only in the scaled split view (17.2–20.3 s). The decorative panel tab glyphs are ~20 px, and "Clear all" and panel title are 21–27 px. Readable split text (lane fields, code, captions) is ≥ 28 px. No FONT_FALLBACK |
| Lint | LumReels `lintScene(restricted, 1080x1920)`: 0 errors / 0 warnings. HyperFrames lint: one error, `gsap_timeline_registered_before_async_build`, waived under the unchanged A4 scope (it comes from engine `runtime/scene.js`; the authored scene has no `__timelines`). Also one warning, `composition_file_too_large` (439 lines). Evidence: `…\p1-preview\lint.json` |
| Bundle | Validates against `CreativeBundleSchema` (canonical 10,097 chars ≤ 24k). Beats are contiguous 0–36 s, the hook lands within 3 s, and every essential claim has a source |

## V1 vs V2: timecoded review
V1 = `E:\Downloads\wr-studio-a4-media\pilot-01\final-r3\clipboard-history-looks.mp4` (sha `e1f0d81d…0850`, unchanged).
| Moment | V1 | V2 |
|---|---|---|
| 0.0 s | Empty carbon frame with a lime glow; nothing to read | The problem is already on screen: a selected code plus Ctrl+C |
| 0–3 s | Title card "You copied it. / Then you lost it." (tells) | The code is copied (0.45) and overwritten; it shatters (1.58) and **GONE.** lands at 3.85 (shows) |
| 3–7.6 s | Static centred WIN + V keycaps for 4.6 s | Rewind surprise (4.5–5.4), then a 3D macro keyboard with Win and V pressed in sync with the voice (7.0/7.7) |
| 7.6–29.3 s | One centred panel for ~21.7 s; changes are only in-panel (cards, toast, pins, spinner) | The panel is a layered setting that changes composition: tilt and drift (9–17), split before/after (17.2–20.3), close-up (20.3), dim + RESTART ring (22.7–24.3), push to Clear all (26.7–28.6) |
| 25.4–29.3 s | "You can clear it all from the same panel." implies a full clear (**CR-A4-09 factual issue**) | "Even Clear all leaves your pins alone." The pins stay on screen (27.5–28.6) |
| 29.3–36 s | Repeated keycaps, "Try it today", "Follow Work Rewired for more tips" (generic CTA) | Callback proves the hook problem solved (29.4–30.9), then a specific 2-step action checklist. No subscribe filler |

## Editorial rubric (developer review, 1–5, advisory target ≥ 4)
| Criterion | V1 | V2 | Evidence (V2 timecodes) |
|---|---|---|---|
| Hook clarity / curiosity | 2 | 4 | The problem is shown at 0.0–1.6 s before any words appear. Not 5: the copy action is small (Ctrl+C keycaps), and "QX7-2M9P" is abstract until the caption lands |
| Proof accuracy | 3 | 4 | All 7 claims are sourced, and Clear all is corrected (27.35–28.6). Capped at 4 because the proof is an **illustration**, not a recorded demo; the "History is off" panel copy is not verbatim Windows UI; the 5→25 count (14.9–15.7) is representational |
| Narrative progression | 2 | 4 | problem → loss → surprise → shortcut → setup → limit → before/after → pin → restart → clear → callback → payoff. 20.3–29.3 s is still three "limits" in a row |
| Visual diversity | 2 | 4 | 6 composition treatments, with new visual information every 1–3 s. The panel still carries ~20 s (9.2–29.4) |
| Readability | 4 | 4 | Captions stay inside 1384–1544 px; 0 frames with text in the top or bottom UI zones. Split view (17.5–20.3) panel text is small (decorative glyphs ~20 px) |
| Audio purpose | 3 | 3 | SFX are tied to physical actions (thud 1.58, impact 3.85, key clicks 7.0/7.7, stamps 21.0/21.5, riser→restart 22.8). Not 4: nobody has listened yet (PENDING_OWNER), and the music is the same generic procedural "upbeat" bed |
| Originality | 2 | 3 | The shatter → rewind → callback motif is specific to this topic. The overall look is still a dark-UI motion-graphics template |
| Brand fit | 3 | 4 | Carbon black with lime used only as an accent (selection, key press, pins, checks); red only for the loss; no lime grid or glow |

No release-blocking factual or rights issue was found. The demo is labelled as an illustration (on screen and in the disclosures, `claimsDemonstration=false`).
Developer creative review = PASS with limitations. HUMAN_PLAYBACK = **PENDING_OWNER**: the owner must watch with audio on and bind approval to sha `f0385e12…5f95`. A further revision would invalidate that approval.

**What improved.** The video now opens on a visible, relatable failure and pays it off with a callback, instead of a title card and a generic follow CTA. The Clear all claim is corrected and shown on screen. Composition changes roughly every beat (keyboard macro, split comparison, restart overlay) instead of one centred panel for 21 s.
**What remains weak.** There is still no genuine screen-recorded demo, so the panel can only illustrate and cannot prove. The middle third is panel-centric and lists three limits back to back. Originality and audio are below 4: generic procedural music, and the Kokoro voice is unheard and untested with an audience. Nothing here measures retention or performance.

## Rights / provenance
Same receipts as A4 (`docs/wr-01/a4/LUMREELS_CAPABILITY_AND_LICENSE.md`):
- rr-voice-kokoro (Apache-2.0)
- rr-music-lumreels and rr-sfx-lumreels (MIT, generated at render)
- rr-font-ofl (OFL 1.1)
- rr-engine-lumreels (MIT / Apache-2.0 / GSAP Standard license, owner attestation pending as before)

All visuals are inline HTML/CSS/SVG drawn for this video. There is no stock, no screenshot and no Windows logo; keycaps read "Win" as text. Details are in `tests/production/pilot/clipboard-history-v2/provenance.json`.
Incremental cost $0: local render, local Kokoro and procedural audio. The only network use was the two WebFetch calls for the facts.

## CR-A4-06 benchmark (`docs/wr-01/a4-r1/evidence/benchmark_r1.json`)
| Run | Wall | Min free RAM | CPU avg |
|---|---|---|---|
| Serial s1 (looks, warm cache, voice cache hit) | 155.7 s | 7.26 GB | 80% |
| Serial s2 (identical input) | 226.4 s | 6.60 GB | 90% |
| Serial total (2 jobs) | 382.2 s | — | — |
| Parallel 2 jobs | **NOT_RUN** | about 3 GB projected (< 6 GB floor) | — |

One looks render needs about 3.3–3.9 GB, and Track A load was running at the same time, which explains the 45% spread between identical serial jobs. No parallel speedup is claimed and nothing is extrapolated to long-form. Concurrency stays at 1.
Media: `E:\Downloads\wr-studio-a4-media\r1\pilot-v2\bench\{s1,s2}` (+ `samples_serial.csv`, `times_serial.txt`).

## Status
- CR-A4-07: **done.** See the deliverable section above.
- HUMAN_PLAYBACK: **PENDING_OWNER**. Only the owner can record a listening/viewing review, bound to sha `59254f06…a68`.
- The developer rubric above is advisory. It is not a retention or performance claim.
