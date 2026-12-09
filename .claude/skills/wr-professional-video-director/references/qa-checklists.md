# QA checklists

Three layers, in order:
1. the pre-render gate (on the bundle and the measured voice timing);
2. post-render automated checks (on the MP4 and the render records);
3. an independent reviewer on the actual video, then the owner's playback.

- **Gate:** a FAIL at any layer stops the video.
- **No auto-pass:** a PASS from layers 1 and 2 never replaces layer 3.

Code anchors:
- `packages/production/src/creative-qa.ts`: `creativePacingQa`, `shotBriefProblems`, `measureSceneChanges`, `VISUAL_STORYTELLING_RUBRIC`;
- `voice-timing.json` from RENDER.

The limits below are the current defaults. Every report records the limits it used.

## 1. Pre-render gate

It runs at STORYBOARD, after local TTS. Nothing is rendered until it passes. Regression requirement: the VIDEO_01 bundle must FAIL this gate.

### Hard rules (FAIL blocks, with reasons)

**Schema and structure**
- [ ] The bundle validates against `CreativeBundleSchema`.
- [ ] Beats are contiguous from 0 and total 30-60 s.
- [ ] Shots: 1-6 per beat, with valid times.
- [ ] Every asset id is listed; every ESSENTIAL claim has a source id.

**Hook and promise**
- [ ] The hook ends by 3 s.
- [ ] The first shot at t = 0 shows the hook: a hero, proof, receipt or split with words or icons. Not an endcard, not empty.
- [ ] The title's promise has a typed shot that draws it in the hook beat. A promise that lives only in `visual` prose fails.

**Honesty**
- [ ] Every number in a `data_chart`, `stat_counter` or `receipt_card` cites a brief fact id that exists.
- [ ] Every proof shot has its receipt:
  - `screen_capture`, `terminal_replay`, `voice_compare`: DEMO_CAPTURE;
  - `code_view`: CODE with sha256;
  - `image`: IMAGE with a CLEARED manifest row;
  - `hero`: an id listed in the request.
- [ ] `claimsDemonstration` is true only with a cleared DEMO_CAPTURE.
- [ ] No banned claim strings ("100% free", "zero-cost production", "completely unlimited", "saves 80% of tokens", "saves 10 hours a week", "replaces every paid tool") and no rejected statistics.
- [ ] No "made with code" claim when a capture, image or recorded audio is composited into the claimed result.

**Voice and captions**
- [ ] Every voice line has a measured Kokoro length (no `VOICE_TIMING_UNMEASURED`).
- [ ] One speaker, a valid Kokoro id.
- [ ] No line ends after the next line starts (no `VOICE_OVERLAP`), with the retime applied.
- [ ] Captions are built from display `text`:
  - at most 20 characters per second;
  - no chunk longer than 32 characters;
  - all inside the caption band.

**Pacing** (measured timing)
- [ ] The longest plain-shot hold is 3.5 s or less.
- [ ] The longest proof-shot hold is 6.5 s or less.
- [ ] The median time between visual changes is 3.0 s or less.
- [ ] At least 4 distinct shot types.
- [ ] The same type at most 2 in a row.
- [ ] Text-only shots cover half the runtime or less (guideline). A text-only shot has no icon and no recorded data: `kinetic`, `checklist`, `endcard`, and a `split` or `icon_scene` of labels only (VIDEO_01's cards). **Hard (`card_share`): 70% or less.**
- [ ] On-screen words per shot: 12 or fewer (guideline; `checklist` and `endcard` exempt). **Hard (`words_on_screen_ceiling`): 16 or fewer in any shot.**
- [ ] Narration per beat fits: words of 2.6 x beat seconds or fewer.

**Brand and render safety**
- [ ] Colours come from brand tokens only, with no full-screen palette rotation.
- [ ] The music style and every SFX name are in the allowed lists; 3-8 SFX cues.
- [ ] Shot content stays above the caption band (about y 192-1090; the compiler scales the shot stage into it when the profile sets a band) and inside x 72-936.
- [ ] Compiled text sizes are 28 px or larger, and 36 px or larger for data.

**Banned looks**
- [ ] None of these structural patterns:
  - three or more equal cards in a row;
  - a `checklist` used for benefits or a recap;
  - `kinetic`, `icon_scene` or `checklist` making up most of a beat with no proof;
  - an `endcard` as the payoff.

### Guidelines (WARN), with role exceptions

| Guideline | Default | Exceptions |
|---|---|---|
| Plain shot on screen | 3.2 s or less (planning target) | Proof shots (`screen_capture`, `terminal_replay`, `voice_compare`, `code_view` while lines are revealing) up to 6.5 s if an in-shot event happens every 1.5 s or less |
| New subject | every 2-4 s | The verdict matrix holds still 1.2 s or more after its stamp, about 3.2 s in all; the close may hold its final frame |
| In-shot event | every 0.5-1.5 s | `stat_counter` holds still 1.2 s or more after counting; a landed hero word holds still 1 s or more; nothing moves during a blind sample except the playing card |
| Brief text limits (planning target, not checked by the queue gate) | heading 40, 4 words of 14, 3 items of 28, 10 on-screen words | `code_view` and `terminal_replay` show real content (lines, not slots); the `receipt_card` footer is a citation |
| Proof coverage | 15% or more of the runtime | Hard FAIL when a demonstration is claimed; a WARN otherwise |
| Camera variety | 3 or more camera moves | None |
| Hook spoken words | about 7 in a 3 s hook | The sentence may finish in the setup |
| Caption chunk display | 0.7 s or more | Merge instead of shortening |
| Narration pace | 2.0-3.4 measured words/s | Intentional pauses before reveals are fine |

The queue gate is `creativeGate` (`packages/production/src/creative-qa.ts`, `wr.creative-gate/1`): hard rules `shots_present`, `card_share`, `max_same_type_run`, `hook_visible_at_0`, `proof_coverage` (only when a demonstration is claimed), `words_on_screen_ceiling`, `brand_canvas` (when the profile has a brand) and, on the measured scene, `caption_cps` and `caption_min_display`. It runs on the planned scene before TTS and again on the measured scene; the report is `creative_gate.json`. `shotBriefProblems` is A6-only (it requires one `voice_compare` and one `terminal_replay`) and is not used by the queue.

## 2. Post-render automated checks

They run at TECH_QA and CONTENT_QA on the attempt's own files.

**Technical**
- [ ] 1080x1920 H.264 yuv420p at 30/1 CFR, BT.709 SDR, faststart; full decode with no errors.
- [ ] -14 LUFS +/-0.5, true peak -1.5 dBTP or lower, AAC 192k at 48 kHz stereo.
- [ ] No black frames, and no frozen spans outside deliberate holds.
- [ ] Render time under 1 s per frame, with no stalled tabs.

**Voice**
- [ ] `voice-timing.json`: no `VOICE_OVERLAP`, no `VOICE_TIMING_UNMEASURED`, no `VOICE_ID_MISMATCH`.
- [ ] The render log has no "runs into the next line" warnings and no edge-tts fallback.

**Render log**
- [ ] No `FONT_*` lines.
- [ ] No `SHADER_ERROR`.
- [ ] No lint or CSP rejections (`Math.random`, timers, remote URLs, `<video>` in a generative scene).

**Pixels** (automated at CONTENT_QA by `postRenderCreativeQa`, `wr.post-render-creative-qa/1`)
- [ ] Hard `no_blank_shot`: every shot midpoint frame has a luma range of 12 or more.
- [ ] Guideline `pixel_scene_gap`: ffmpeg scene score above 0.2 at 4 fps, gap between cuts 4.0 s or less.
- [ ] Guideline `planned_cuts_visible`: 60% or more of the planned cuts show a pixel change (a brand canvas with similar layouts can hide cuts).
- Not automated yet (the reviewer checks them on the sheet and in playback): pops and one-frame flashes, rendered text height, clipping at frame or card edges.

**Sheet for review**
- `contact_sheet.jpg`: EVERY shot at its midpoint plus the risk moments (frame 0.1 s, each cut + 0.2 s, the last frame), at most 60 frames, 6 per row. No fixed 12 frames.
- Not built yet: a 360 px phone sheet and strips around each cut.

Interpretation:
- **Automated FAIL:** final. Fix and re-render; do not ask the owner to review it.
- **Automated PASS:** only means nothing measurable is broken. The verdict is `AUTO_CHECKS_PASSED_HUMAN_PLAYBACK_REQUIRED`, never PASS. An automated FAIL of a master stays final even if a human PASS is recorded later.

## 3. Independent reviewer rubric

- **Who:** a reviewer with a fresh context. It is not the agent that planned or built the video ("the judge is never the builder").
- **What it gets:**
  - the brief (title, promise, facts);
  - the shot plan;
  - the contact and phone sheets;
  - the actual MP4 to play.
- **What it judges:** the video, not the plan.
- **How it reports:**
  - one finding per line: `t=12.4 s, where (region or element), problem -> fix`;
  - ranked P0 (blocks), P1 (fix before upload), P2 (polish);
  - each item gets PASS or FAIL with frame evidence;
  - no score out of 10, and never "overall fine".
- **Optional:** one approved vision review of the sheets by a second provider. It needs owner approval each time, and models that sample about 1 fps invent details, so their findings need frame evidence too.

| # | Criterion | PASS means |
|---|---|---|
| 1 | Title promise fulfilled | The thing the title promises is shown, not only said, and paid off by the end |
| 2 | Hero at the hook | Frame 0 shows the promise at 85% opacity or more; clear in 0-3 s muted; no title card or fade-in |
| 3 | Real proof | The main claim is shown with a real capture, real code, a real recording or a chart of cited facts; the proof is legible |
| 4 | Meaningful motion | Moves carry information (a bar to a value, a zoom to the named target, cause before effect); no idle drift, loops or decoration |
| 5 | Visual diversity | Each shot brings a new subject; layouts and primitives vary; none of the banned animated-PowerPoint looks |
| 6 | Mobile readability | Every text reads at phone size in the time it is shown; data 36 px or larger, nothing under 28 px |
| 7 | No clipping | No text or element cut by frame, card or safe-zone edges; no overlaps; no broken images or blank WebGL frames |
| 8 | Caption integrity | Captions match the display text (no "H T M L"), stay in the band, last 0.7 s or more, and are never orphan words |
| 9 | Narration consistency | One voice throughout; terms pronounced naturally; narration matches what is on screen |
| 10 | Audio overlap | No two voice lines at once; music under the voice; SFX only on visible causes; zero music in blind samples |
| 11 | Brand | Carbon canvas, lime 12% or less, coral and amber with meaning, brand fonts, safe stage, caption band |
| 12 | Rights | Every non-generated asset has a CLEARED manifest row; no competitor media, logos or NC/ND material; credits ready |
| 13 | Storytelling and payoff | One message; a carried object or caused transitions; an honest catch; a decision-rule verdict; a specific close |

**Not evidence of quality:**
- pixel motion or scene-change counts;
- palette rotation;
- particle drift;
- camera zoom or push on static cards;
- the number of shots;
- a deterministic PASS;
- a model-assigned score.

A video can satisfy every one of these and still be an animated PowerPoint (VIDEO_01 passed TECH_QA).

## 4. Owner playback (never automated)

The owner signs off by name and date in CONTENT_QA. The status stays REVIEWER_ASSESSMENT_REQUIRED until a named person records it.

1. Play the full MP4 on a real phone, full screen: once on headphones, once on the speaker at 50% volume.
2. Mute and watch 0-3 s. Is the premise clear?
3. Check that the smallest receipt and caption text reads at arm's length without pausing.
4. Check that every number, price, billing cycle and licence matches the claim register and brief facts.
5. Check pronunciation of every technical term. Fix with `say` and an audio-only remix if needed.
6. Check disclosures: the synthetic voice and AI-assisted script, plus any affiliate disclosure above the fold.

An automated PASS plus an owner FAIL is a FAIL. Record what the owner said as a new rule or test, so the gate catches it next time.
