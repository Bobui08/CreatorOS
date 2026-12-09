# A7 step 8: bounded Hero Shot feasibility on the real renderer (amendments A2, A5)

- Date: 2026-12-08. Operator: the agent. $0: no model call (a FIXTURE agent wrote the bundle), no upload, no install, no network.
- Engine: LumReels `355da733` (read-only), hyperframes@0.9.102, Kokoro `am_michael`, offline guard ENFORCED.
- Script: `.tmp/a7-verify/run-p1.ts` (Git-ignored). Data and media stay under `.tmp/a7-verify/p1-*`. Nothing is committed but code and docs.
- The bundle is a FIXTURE. These renders prove the primitives and the heroes work on the real renderer; they are not Benchmark 01b and not a creative verdict.

## What was rendered

8 beats, format F, 37 s after measured TTS, 7 shot types:

| Beat | Shot | Payload |
|---|---|---|
| b1 | hero `code_to_motion` | the four composition lines of `heroes.js` |
| b2 | `code_view` | the same lines from the hashed `CODE_FILE` |
| b3 | `screen_capture` | a hashed frame of an earlier WR render (`RENDERED_ANIMATION`) |
| b4 | `data_chart` | stage seconds of the step 6 run |
| b5 | `stat_counter` | 901 frames |
| b6 | `receipt_card` | model calls, render stage, upload |
| b7 | `verdict_matrix` | Code vs Prompt |
| b8 | hero `particle_assemble` | "CODE" |

Every number is a measured fact from the step 6 local run. The two artefacts have CLEARED receipts, and `asset_manifest.json` maps each one to its shot.

## Render 1 (`p1-2026-12-08T1447`): what the frames showed

The pipeline passed end to end: 9/9 stages, VALIDATE ok, TECH_QA PASS, automated creative checks passed. The contact sheet and full-size frames still showed five real defects. The automated checks passed every one of them. The independent review and owner playback stay required for this reason.

| # | Defect | Cause | Fix |
|---|---|---|---|
| D1 | The 9:16 capture was cropped into a wide window: "No" and a caption line were cut off | `object-fit: cover` in a fixed-height viewport | The picture is shown whole at its own aspect ratio (`contain`, viewport sized from its pixel size). The resolver reads the size from the PNG/JPEG/WebP header and refuses anything under 16 px or over 8192 px. |
| D2 | Chart bars other than the last were almost invisible, and the accent sat on QA while the narration named render time | Non-accent bars used the card colour; the accent was always the last point | Optional `chart.highlight` (schema-checked against the points; default the last point). Other bars are 50% foreground grey. |
| D3 | The source line read "local run log run-2026-12-08T1342 pipeli" | Non-URL sources were cut at 40 characters, mid-word | Cut at a word boundary with "…" (a 40-character hard cut only when there is no space). |
| D4 | The frame bar and the credit both said "Recorded on this PC" for a render | Fixed text for every capture | The credit says how it was made: "Rendered on this PC" for `RENDERED_ANIMATION`, "Recorded on this PC" for other `DEMO_CAPTURE` receipts, otherwise the attribution or licence (a `FOOTAGE` receipt never claims "this PC"). The bar shows only the hash. |
| D5 | The `code_to_motion` ring was cut at the top and the bars overlapped it | Fixed positions on a 326 px canvas (the code panel takes the rest) | Composition units with a fit: ring and bars side by side or stacked, whichever is larger, scaled to the canvas like an SVG viewBox. The four composition lines and their values are unchanged, so the code on screen is still the code that runs. |

One fixture defect too: the chart showed render 122.4 s (stage time) and the receipt card showed 120 s (a different fact). Both were real, but the same video disagreed with itself. The fixture now cites one fact for both (122.4 s). For 01b: one number per quantity per video.

## Render 2 (`p1-2026-12-08T1542`): after the fixes

- 9/9 stages SUCCEEDED.
- Agent input 15,760 characters; director pack 15 files.
- VALIDATE ok. The LumReels restricted lint runs on the compiled page with `heroes.js` inlined. 2 findings:
  - `hf:gsap_timeline_registered_before_async_build`: the standing waiver for engine runtime code;
  - `hf:composition_file_too_large`: a warning.
- RENDER: master `ff0e8e8217c8…b23b6da`, 7,761,362 bytes, 149.2 s wall.
- TECH_QA PASS: 1080x1920, 30 fps, 1,110 frames, 37 s, -14 LUFS, true peak -1.3 dBTP, no black, freeze or silence.
- CONTENT_QA: automated checks passed, human playback required.
  - Hard checks: all PASS.
  - Guideline WARNs:
    - `max_subject_hold` 4.2 s: the receipt card holds after its rows land;
    - `camera_variety` 2;
    - `pixel_scene_gap` and `planned_cuts_visible` 0/7: the cut detector cannot see fades on one brand canvas. This is a known detector limit, not a pass.
- Frames checked by eye:
  - the hook ring and bars sit side by side, nothing cut;
  - the square capture is whole, credited "Rendered on this PC";
  - the chart accents Render, and the other bars read clearly;
  - the source line ends in "…";
  - the receipt shows 122.4 s.

Capture crop: `scripts/a7-frame-capture.ts` gained `--crop W:H:X:Y`:
- ffmpeg `crop` in the argument array, no shell;
- bounded and regex-checked;
- the output size is verified;
- the crop is recorded in the capture JSON.

The render used a 1080x1080 crop of the step 6 frame.

Push-in risk (render 2): at the fixture's zoom 1.4 the end of the capture shot cut "No" at the left edge. Zoom is the agent's choice, so:
- the pack now says "Zoom crops edges.";
- the reference explains the 1/z rule;
- the fixture uses the default 1.12.

At 1.12 (renders 3 and 4) the subject stays whole. The contact sheet shows the end of each shot, so a reviewer sees this risk.

## Renders 3 and 4 (`p1-2026-12-08T1547`, `p1-2026-12-08T1552`): same request, twice

Both runs had the same inputs and passed 9/9 stages with TECH_QA PASS:
- masters `cead760d22888…209311` and `c717a066b09e…b9f43fd`;
- 1,110 frames each.

| Check | Result |
|---|---|
| Decoded frames, bit-identical (ffmpeg framemd5) | 624 of 1,110 |
| The other 486 frames | lowest PSNR 55.5 dB (encoder noise; no visible difference) |
| Why not all identical | the two Kokoro runs measured line durations 1 ms apart, so 4 caption end times differ by 0.001 s; the scenes differ only there, and H.264 rate control drifts after that |

What 01b may claim: the same code drew the same picture twice, with 624 frames bit-identical and the rest within encoder noise. It must not claim "bit-identical every time".

## Agent JS isolation (A2): BLOCKED, not built

A2 allows agent-written scene JS only with all of these:
- isolation: no admin, no publisher credentials, no secrets, no unrelated file system;
- network disabled;
- bounded CPU, RAM and time;
- explicit approval before execution.

This PC has no $0 mechanism that meets all of them without a new dependency or a system change. There is no container or VM, and the owner account is a Standard User with an elevated path only through UAC. The LumReels restricted lint is a pattern filter, not a sandbox.

So it is not built. The reviewed recipes cover the hook and the payoff without executing generated code:
- `heroes.js` (`particle_assemble`, `code_to_motion`, `wireframe_globe`);
- the eight typed primitives.

Unblocking it would take an owner decision on an isolation mechanism (for example Windows Sandbox or a VM, a system change). That is outside this phase.

## Tests and mutants

| Check | Result |
|---|---|
| New tests | p1-primitives +4 (chart highlight schema, chart colours, picture whole and bar text, hero fit on 4 canvas sizes with a recording canvas); scene-inputs +2 (header sizes for PNG, JPEG, WebP VP8/VP8L/VP8X and 1x1 refusal; credit by capture kind) plus the word-boundary label case; a7-frame-capture 3 (local URLs, PNG size, crop bounds); a7-p1-inputs +1 (`wr production input <ch> <file>`) |
| Fixtures | a real 96x54 PNG from `makePng` (`@wr/testing`) replaces the 1x1 PNG, which is now refused as a tracking pixel |
| Full suite | 736/736 (70 files); typecheck PASS; lint OK (10 rules, 160 files) |
| Mutants M358-M371 | 14/14 KILLED; real-tree integrity OK. The first M358 was INVALID (it broke TypeScript narrowing) and was rewritten. |
| Director pack | 2 pack files changed (`primitive-data_chart.md`, `primitive-screen_capture.md`); `hero-code_to_motion.md` is unchanged (checked against the first run's agent input); pins regenerated, every file under its word cap |

New CLI: `wr production input <ch> <file>`. The service method already existed (owner only, audited). Without the CLI command, the owner could not add 01b's code file and frame.

## Next (step 9: Benchmark 01b)

These need the owner:
- set the creative profile revision with the caption band;
- add the two scene inputs and their receipts;
- create the request;
- approve the one live Claude call for its exact digest.

The agent prepares every file and the exact commands. It makes no call.
