# VIDEO_01 (A7 Benchmark 01): root cause of the creative FAIL

Date: 2026-12-08. The investigation was local only: no AI call, no render, $0.

## Inputs

**Master:** `f241f3290a86e0f579d6c73f44e832be688fc685a378d09e999815e1a90cc929`
- 53 s, 1080x1920, 30 fps, -14 LUFS, TP -1.4 dBTP.
- TECH_QA PASS.

**Verdicts:**
- Owner human review: FAIL (audit seq 64, 2026-12-08T10:30:10Z).
- External review (ChatGPT, pasted by the owner): about 4.5/10, against 7.4/10 for A6 Kokoro V2.

**Evidence:**
- Small evidence (bundle, lineage, audio plan, TTS jobs, voice meta, render record, offline creative QA, contact sheet) is in `docs/wr-01/a7/evidence/video01-fail-r1/`, with SHA256SUMS.
- The master, the silent master, the scene HTML and all audio stems are preserved locally (not in Git) at `E:\Downloads\wr-studio-research\wr-01-a7\video01-fail-r1\`. Its SHA256SUMS has 31 files.

## Summary

The pipeline worked as built. The video is bad because of what it was built to do.

The creative intent (Bible, then profile, then Claude's `visual` prose) passes through a deterministic compiler that, by design, **never interprets free text**. That compiler draws only:
- 8 generic shot types;
- 16 icons;
- 5 full-screen palettes.

The request had **no real assets and no capture**, so the only proof shots (`terminal_replay`, `voice_compare`) were unavailable. The result is a sequence of text-and-icon cards.

Three quality gates that exist in the repo were **not wired into the A7 queue**:
- the A6 creative pacing QA;
- the A6 shot-brief check;
- LumReels' own voice-overlap warnings.

With those gates wired in, the run would have been stopped before the 7-minute render and the owner's time.

## Findings (each verified on the artifacts)

### F1. The title's promise is not rendered (critical)

The hook beat's `visual` asks for:
- a finished bar chart animating;
- the scene code below it in JetBrains Mono.

The compiler drew a `split` shot with two text labels, "Finished chart" vs "Scene code" (contact sheet, frame 2). It did not draw a chart or code.
- No shot type draws a data chart, a code view, a UI capture or footage.
- `beat.visual` (600 chars of art direction per beat) is ignored by design (`SHOT_TYPES` doc comment in `packages/contracts/src/production.ts`).
- The agent was not told that `visual` is never rendered. `CREATIVE_BUNDLE_RULES` (11 rules) does not say it.

### F2. Zero real proof

- `bundle.assets = []`.
- `lineage.capture = null`.
- `proof_coverage = 0`.

A6 V2 scored 7.4 largely because 21% of its runtime was real recorded proof: two hash-bound Kokoro WAVs and a replayed terminal capture.

The A7 request carried no DEMO_CAPTURE, and the claim of a demonstration was made anyway (`claimsDemonstration: true`). That is why release rights also report `DEMO_RECEIPT_REQUIRED`.

### F3. Brand / Bible not applied by the visual layer

The profile's `visualRules` ask for:
- a carbon-black canvas on 75-85% of the frame;
- lime accent on at most 12% of the area;
- coral only for limits.

The compiler rotates five full-screen palettes: lime, ink, paper (light), blue `#1E3BFF`, coral. A6 creative QA even rewards this (`palette_variety >= 3, no equal neighbours`). The rule conflicts directly with the Bible.

The proof primitives the Bible names (receipt card, split battle grid, mechanism meter, verdict matrix) do not exist as shot types. The agent approximated them with `checklist`/`split` cards.

### F4. Voice overlap (the owner's "inconsistent narration")

Every narration line was synthesized with the same voice. Evidence:
- `tts-jobs.json` shows 7 jobs, all `am_michael` on engine `kokoro`.
- The render log shows Kokoro "am_michael" reading 7 lines, with no edge-tts fallback.
- The cache key is reproduced: `sha1("kokoro|am_michael|<text>")[:12] = 9e4873584b60`, which equals the stem's file name.

So there was one narrator. But LumReels places each line at its planned `t` with `adelay` and sums them with `amix`; it does not shift the next line. Three lines ran past the next line's start:

| Line | Start | Measured length | End | Next starts | Two voices at once |
|---|---|---|---|---|---|
| b1 | 0.15 s | 4.23 s | 4.38 s | 3.15 s | 1.23 s |
| b2 | 3.15 s | 9.84 s | 12.99 s | 12.15 s | 0.84 s |
| b5 | 28.15 s | 12.10 s | 40.25 s | 38.15 s | 2.10 s |

That is about 4.2 s of the same narrator talking over himself. LumReels logged a warning for each of the three ("lấn sang câu sau", in `render_record.json`). WR ignored those warnings, and TECH_QA passed.

The compiler had predicted all of these as `fitIssues` (b1 5.9 s/3, b2 10.5/9, b5 12.5/10, b6 9.4/9). They are informational only: `timing.source = PLANNED`, no retime, no block.

A single final AAC track does not prove a single narrator. The stems, the TTS manifest and the timeline above are what prove it here: one voice, overlapping itself.

### F5. Captions

- Captions are cut from `voice.lines` text, which is the phonetic TTS text. So they show "H T M L", "F F mpeg" and "eighty-two M" instead of the display narration ("HTML", "FFmpeg").
- Captions are clipped to the beat window while the voice runs past it. Some chunks get 0.2 s: "Here is the scene that drew it." gets 3.0-3.2 s, which is 155 chars/s. Others are orphan words: "time.", "per-render fee.".
- The caption box sits about y 1480 and the cards sit in the top half. The bottom third of most frames is empty. The profile asks for a caption band of y 1110-1305.

### F6. Pacing

The offline run of the existing `creativePacingQa` (A6 limits), with measured voice lengths and ffmpeg scene changes, gives verdict **FAIL** (`evidence/video01-fail-r1/creative_qa_offline.json`):

| Check | VIDEO_01 | Limit |
|---|---|---|
| max_subject_hold | 9 s | <= 3.5 s |
| median_visual_change | 5 s | <= 3 s |
| proof_coverage | 0 | >= 0.15 |
| caption_cps | 155 | <= 20 |
| pixel_scene_gap | 14 s | <= 4 s |
| camera_variety | 2 (WARN) | >= 3 |

ffmpeg detected only 7 pixel cuts in 53 s. Consecutive cards with the same layout do not register as a change.

The A6 `shotBriefProblems` check also lists 16 problems: holds of 4.5-9 s, items over 28 chars, 12 on-screen words, and so on. Two of them are A6-topic-specific (it requires one `voice_compare` + one `terminal_replay`), so it cannot be used as-is for general topics.

### F7. Gates not wired (process)

In the A7 queue:
- SCRIPT validates the schema and the brief sources only.
- STORYBOARD records `fitIssues` but does not act on them.
- TECH_QA checks format and loudness only.
- CONTENT_QA is human-only.

The A6 creative QA (`packages/production/src/creative-qa.ts`) was used only in the A6 pilot script. Nothing reads the render log's audio warnings.

### F9. The A6 quality came from a manual multi-pass pilot, not from the queue (the main process cause)

A6 V2 (7.4/10) was produced by hand-run scripts:

1. `scripts/a6-claude-pilot.ts`.
2. A first render.
3. `scripts/a6-compile-pilot-scene.ts --tts-dir ... --capture ...`. This recompiles with the measured Kokoro lengths (`compileScene(b, {measuredVoiceSec, capture})`, timing `MEASURED_TTS`) and the real demo capture (`scripts/a6-demo-capture.ts`).
4. A second render.
5. `scripts/a6-creative-qa.ts`.

The compiler already supports measured retiming and capture. But the A7 queue wiring (CR-A7-02, written by the agent in this phase) calls `compileScene(bundle)` with neither (`production-service.ts`, STORYBOARD). So the general path silently dropped the two features that made A6 work.

This is an agent implementation gap, not an owner or provider issue.

### F8. Content mix

Of the 53 s, about 25 s (b2-b4) are licence and engine details. That suits an engineering audit, not the target audience: US creators and solopreneurs aged 25-44, beginner to intermediate.

The brief's three facts were all licence/price facts. With only those facts allowed, the agent could not build a visual story.

Brief design is part of the cause: the brief needs a demonstrable artefact (capture, data, before/after), not only facts to cite.

## Why the Bible and Day 1-3 research did not produce professional visuals

1. **The Bible reaches only the language model, as text.** The deterministic visual layer (compiler + LumReels) has no representation for most of it: proof primitives, layered motion, real UI capture, B-roll, carbon-black brand system, caption band.
2. **The agent was given a vocabulary that can only make cards.** Its best effort, rich `visual` prose, is discarded by design (a safety choice from A6 that was never paired with richer typed primitives).
3. **There is no asset path.** No capture, footage or image enters a normal A7 request. A6 had real recordings; A7 Benchmark 01 had none.
4. **There are no automated creative gates before render**, so a predictable FAIL cost a full render and owner review.
5. **The A6 recipe that worked (measured TTS retime, demo capture, creative QA) lived in manual pilot scripts.** It was never ported into the general queue (F9).
6. **LumReels' own rich path is unused by WR.** That path has:
   - 143 tested style templates with guidance;
   - SVG/canvas/WebGL/Three.js scenes;
   - 30 SFX;
   - a footage-edit module.

   The A6 compiler emits only its own card layouts.

## What is NOT the cause (checked)

- **Profile loading:** the agent input carried profile `wr-creative` rev 2 (`56e2c71d…3e01`), recorded in the SCRIPT receipt.
- **Model/provider:** the bundle is schema-valid, cites only brief facts, has a hook of 3 s or less, and its prose art direction is reasonable.
- **Render cache:**
  - voice cache keys include engine, voice id and spoken text;
  - each render attempt has its own work dir;
  - music is cached by style, seed and duration;
  - no stale cross-run audio was used.
- **Engine/format:** TECH_QA PASS, full decode, loudness in range.

## Next

`docs/wr-01/a7/video01/PROPOSAL_PRO_VIDEO_DIRECTOR.md` contains the targeted fix proposal and the `wr-professional-video-director` skill design.

No new AI call or render happens until the owner approves that proposal.
