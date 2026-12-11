# WR-01.A7: creative root cause and native authoring experiment

Date: 2026-12-10.
- No model call was made for this experiment.
- No new dependency. Network blocked. No Administrator, credentials, cookies or OAuth involved.
- VIDEO_06 (`0541067d…123f`) is FAIL_FOR_PUBLIC_RELEASE. Profile rev 4 was **not** applied to real data.

## 1. Root cause (from source, not assumptions)

The main loss happens **between the bundle and the page**. Opus wrote a director's intent, and the schema and compiler cut it down to a fixed set of card templates.

| | Verdict | Evidence |
|---|---|---|
| A. Model | **Not the bottleneck** | Opus's `direction` field asks for exactly what a professional cut needs: "Push in on the rows and on the Email bar, pan on the template, pull out on the final chart"; "Bars grow one by one, counter 6 to 2 h". |
| B. Prompt | Minor | The pack offers icon_scene, kinetic and split, so the model used them in the middle of the video. |
| C. Schema | **Yes, major** | A shot can only be one of 16 types (`SHOT_TYPES`) with fixed fields: a chart is ≤ 6 points, bar or line; icons come from a list of 16 (`SHOT_ICONS`); the camera is one of 6 words (`SHOT_CAMERAS`). Nothing can say "this cell's value flies into that bar" or "the cursor edits B4". The free-text `direction` is accepted, then nothing reads it. |
| D. Compiler | **Yes, major** | `scene-shots.ts`:<br>• `direction` is never used; the compiler only reads typed shot fields.<br>• `camera` becomes a 7 % scale (`push_in` = scale 1→1.07) or a 36 px slide of the **whole shot**, never a move to a point.<br>• Each shot is drawn alone: a heading plus one centred card. Nothing carries over from one shot to the next, so there is no continuity, no layering and no object that moves between shots.<br>• Captures sit inside window chrome, limited by the stage height. |
| E. Renderer | **No** | LumReels/HyperFrames renders any deterministic HTML/CSS/SVG/canvas/WebGL page (section 3). The native scene in section 4 renders through the same engine. |
| F. Creative direction | Partly | The brief and profile fix the brand (black, lime) and the safe zones, but give no shot-level visual target. |

**Overall: C + D, with some B and F.** Changing the model (A) or adding prompt rules (B) cannot fix this, because the pipeline cannot express the intent the model already gives.

## 2. Intent to render: representative shots (VIDEO_06)

| Opus asked (bundle `direction` + shot) | Schema accepted | Compiler made | Rendered result | Why it looks simple |
|---|---|---|---|---|
| "Frame 0 is the six-bar chart filling the frame"; "Bars grow one by one" | `data_chart` {bar, 6 points, highlight 2}, camera `push_in` | One card: heading plus flex columns 560 px high; whole-card scale 1→1.07 | A small grey/lime column chart on black, top half of the frame | There is no field for "fill the frame" or "grow one by one"; one template for every chart |
| "Push in on the rows and on the Email bar" | `screen_capture` a-chart-a, focus (0.5, 0.35), zoom 1.1 | The picture inside window chrome, height capped by the stage, zoom inside the frame | A capture about 430 px wide | The camera moves inside the small frame, never toward a point on screen |
| "counter 6 to 2 h"; then the rebuilt page | `stat_counter` 6→2, then `screen_capture` a-chart-b | Two separate cards, one after the other | A number card, then a second small capture | The edit is two still pictures and a counter; nobody edits anything on screen |
| "pan on the template" | `icon_scene` [folder, pc], camera `pan_right` | Two icon tiles, a 72 px slide | Floating icons on black | The schema has no way to show the template working |
| Takeaway | `split` [CSV, template] | Two cards with a "VS" badge (the split template always draws VS) | A false contrast | The template's badge does not fit the meaning |

## 3. Native capability inventory (installed, verified on disk)

**LumReels** at `E:\Downloads\lumreels`, HEAD `355da733…`, read-only.

**Native authoring path.** A scene is a folder with `index.html` (plus an optional `audio.json`). It is rendered with `engine/render.mjs` (HyperFrames + Chromium, H.264 1080x1920, 30 fps). The contract is `engine/AUTHORING.md`.

**Libraries**
- GSAP 3.15.1 (`engine/vendor/gsap.min.js`).
- Three.js 0.187.0 core (`three.module.js`/`three.core.js`). No `examples/jsm`, so no post-processing passes; the doc gives workarounds for bloom, depth of field and reflections.
- Canvas2D, SVG and CSS 3D transforms.
- `VideoScene` runtime: seeded random numbers, easing, `prog`, `lerp`.

**Fonts.** 25 OFL font families, bundled (Manrope and JetBrains Mono among them).

**Audio.** Synthesized music in 6 styles and 30+ named sound effects, timed per cue in `audio.json` (pure JS DSP, no downloads). Voice comes from Kokoro (English) or VieNeu.

**Safety, built in**
- `LUMREELS_JAIL`: paths outside the jail are refused.
- CSP, and Chromium with no network.
- The page is refused if it contains `http(s)://`.
- Only fonts from the bundled list are allowed.
- `preview.mjs` reports `FONT_SMALL`/`FONT_FALLBACK` warnings.

**References**
- 143 template guidance files (`templates/guidance/*.md`) with thumbnails. They are metaphor styles (for example 118, a "spreadsheet aquarium"), not product demos.
- 4 earlier native scenes are in `jobs/`.

**Not available**
- A real spreadsheet application capture. The native scene draws the CSV in a neutral grid and labels it as sample data.
- Licensed stock footage.

## 4. Isolation experiment

- **Workspace:** `.tmp/a7-native/` (scene, audio, preview, render), outside LumReels and outside the owner data.
- **Environment:** run with `clean-env.sh` and `LUMREELS_JAIL` set to that folder.
- **Author:** written by the agent by hand. No model call, no new dependency.
- **Data:** the CSV text is embedded verbatim and the chart is built from it.

**Shot target (12 s, one continuous camera)**

| Time | What happens |
|---|---|
| 0-1.3 s | The finished chart fills the width; headline "This chart is 6 rows of CSV." |
| 1.3-2.5 s | The camera pulls back; the CSV sheet slides in above the chart. |
| 2.6-4.5 s | Each row's value cell sends a dot along a curve into its own bar; each bar flashes (6 pops). |
| 4.5-5.4 s | Push in on the Email row; the cursor enters. |
| 5.7-7.15 s | Click B4: the cell is selected, the 6 is deleted, a 2 is typed, the formula bar follows, Enter flashes the row (click, tick, typing, ding). |
| 7.35-8.0 s | An orange dot flies from the edited cell to the Email bar while the camera moves to the chart. |
| 8.05-9.0 s | The Email bar drops 6 → 2 h. A dashed ghost of the old length stays, and a "−4 h" tag pops up (thud). |
| 9.6-12 s | The sheet fades out and the new chart holds large; headline "Keep data in a CSV. Rebuild, don't redraw."; CTA pill "Send a 6-row dataset idea in the comments". |

**Layers**
- Background: a radial gradient, a perspective grid floor and blurred bokeh with parallax.
- Midground: the sheet and the chart in one camera space.
- Foreground: the data paths, the cursor, the ripple, the headline over a scrim, the CTA.

**Render result.** OK in 84.8 s with LumReels `render.mjs --quality looks`.
- `.tmp/a7-native/native-csv.mp4`
- sha256 `d1dd3a0ece338c94b0b5805c611ad82c90f7afb0c1655afea018169358834e1d`
- 12.0 s, 1080x1920, 30 fps, 3,881,899 bytes
- −13.7 LUFS, −1.2 dBTP

**Iterations.** One authored pass, then two preview fixes:
- the sheet covered the headline while the camera pulled back;
- the final frame's text was below 28 px.

One preview run failed once with no message; the rerun passed.

## 5. A vs B (same task, same CSV, same brand)

| | A: WR compiler (VIDEO_06, Opus bundle) | B: native LumReels scene |
|---|---|---|
| Continuity | 11 separate cards; each shot starts from black | One camera space; the sheet and the chart stay on screen, and the camera moves between them |
| Input change | A counter card, then a second still capture | The cursor clicks B4, deletes 6 and types 2; the formula bar and the row follow |
| Data flowing to the chart | None | Each cell's value travels into its own bar |
| Output transformation | A separate final chart card | The Email bar drops, with a ghost of the old length, a −4 h tag and a colour change |
| Layers | Heading + card on black | Background gradient, floor and bokeh with parallax; midground; foreground cursor, paths and scrim |
| Sound | Music bed + 4 cues + voice | Music + 17 cues on the exact motion times (no voice) |
| Text/icon-only shots | 5 in a row (15-27 s) | 0 |

**Confounders. This is not a controlled comparison.**
- B is 12 s and has no voice; A is 36 s with Kokoro narration.
- B was written by the agent in this session (also an AI model, Opus 5.5) with full freedom. A went through the production model call plus the schema and compiler.
- Neither uses a real spreadsheet application. Both use our own sample data.

**Agent's own view; the owner and an independent review decide.** B is clearly better at what the audit said was missing: continuity, an on-screen action, cause and effect, and layers. It is still not "visually impressive":
- the chart is still plain horizontal bars;
- the lower part of the frame (y 1300-1580) is empty in the hook and the close;
- a chart label is cut while the camera is pushed in on the edit.

## 6. Minimal architecture recommendation (smallest safe path)

The bottleneck is the schema and compiler (C + D), not the renderer or the model. **Do not rebuild WR-01. Do not add more primitives.** The smallest path reuses the pattern that already passed review for heroes (`heroes.js`: reviewed code, inlined verbatim, sha-recorded).

1. **Reviewed native compositions.**
   - A few whole-scene LumReels compositions (like `.tmp/a7-native/scene`), each reviewed once and pinned by hash.
   - Each takes its data only from a WR-injected JSON block built from the brief facts and the hashed artefacts.
   - The CSV edit scene is the first one.
2. **The model chooses and fills; it does not draw.** The creative bundle names a composition id plus its slot values and timing, the same way it names a hero today. The free-text `direction` stays for humans.
3. **Same gates.**
   - WR checks that every number in the data block cites a fact.
   - The LumReels jail, CSP, no network, font lint and `FONT_SMALL` stay on.
   - Rights receipts are needed for any picture.
   - TECH_QA and human playback are unchanged.
4. **The existing compiler stays** as the fallback and for Mode A.

**Why not let the model write new HTML for every video?** That means running new generated code on each video. It needs its own approval, a code review step and the sandbox above. Defer it until reviewed compositions have shown their quality.

**Needed before any further engineering.** The owner and ChatGPT should judge B. If B is not materially better, the missing capability is not code structure. It is real footage: a real app capture, or licensed stock. That would be the next thing to test.
