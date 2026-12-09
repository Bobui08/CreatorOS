# Shot primitives

## The shot schema

The shot schema today (`ShotSchema` in `packages/contracts/src/production.ts`) has these fields:
- `at`;
- `type`;
- `heading`: 60 characters or fewer;
- `words`: up to 8, each 24 characters or fewer;
- `items`: up to 4, each 60 characters or fewer;
- `icons`: up to 4, from 16 fixed names;
- `strike`;
- `camera`: one of 6;
- `illustration`.

Plan to the tighter brief targets below (`SHOT_BRIEF_LIMITS_V2` in `packages/production/src/creative-qa.ts`; only the A6 brief check enforces them). The queue gate WARNs above 12 on-screen words or a 3.5 s hold and FAILs above 16 words in any shot. Targets:
- heading: 40 characters or fewer;
- words: up to 4 entries of 14 characters each;
- items: up to 3, each 28 characters or fewer;
- 10 on-screen words or fewer per shot (captions excluded);
- 3.2 s or less on screen.

The typed types (`data_chart`, `code_view`, `screen_capture`, `receipt_card`, `verdict_matrix`, `stat_counter`, `image`, `hero`) each carry exactly one payload field (`SHOT_PAYLOAD` in the contracts). Any other payload on a shot is a schema error.

## Rules for every shot

- **Timing:** `at` is seconds from the beat start. The first shot is at 0, times strictly increase, and every shot starts before the beat ends. 1-6 shots per beat.
- **Text:** slot text is data. The compiler escapes it and sets it as text. Never put markup, code or a description of a visual in a slot.
- **Numbers:** any number on screen comes from a brief fact, cited by fact id.
- **Illustration label:** `illustration: true` shows an "Illustration" label. Real-capture shots force it to false.
- **Camera:** one of `still`, `push_in`, `pull_out`, `pan_left`, `pan_right`, `tilt_up`.
- **Icons:** one of `cloud`, `pc`, `coin`, `lock`, `wifi_off`, `mic`, `speaker`, `check`, `cross`, `download`, `terminal`, `chip`, `card`, `clock`, `folder`, `sparkle`.

## Existing types

### hook_result
- **Purpose:** a result-first opener: a small kicker `heading`, big `words` revealed in turn, optional icon tiles.
- **Slots:** `heading` (kicker), `words`, optional `icons` and `strike`.
- **Prefer when:** no `hero`, capture or receipt is available for frame 0.
- **Never:** outside the hook; as a plain title; more than once.

### kinetic
- **Purpose:** one punch line, words revealed one by one with the voice; the last word is accented.
- **Slots:** `words` (up to 4), optional `heading` kicker.
- **Prefer when:** you need a 1.5-2.5 s beat of emphasis between two proof shots.
- **Never:** twice in a row; as the main carrier of the story. It is text-only, and text-only shots stay under half the runtime.

### icon_scene
- **Purpose:** quick concept tiles, such as "no cloud, no card" with `strike`.
- **Slots:** `icons` (1-4), optional `words`, `items[0]` as a sub line.
- **Prefer when:** a fast contrast that no data supports.
- **Never:** as proof; more than once or twice per video. Icon cards were the core of VIDEO_01's slide look.

### voice_compare
- **Purpose:** plays real recorded voice samples, lighting each card while its audio plays; the verdict `words` appear after the last sample.
- **Slots:** `words` = the verdict (2-4 words). The samples come from `voiceSamples` (DEMO_CAPTURE outputs).
- **Limits:** the beat's narration is 6 words or fewer; music is at 0 during the samples.
- **Prefer when:** the claim is about how something sounds.
- **Never:** without `voiceSamples` for that beat (the schema rejects it).

### terminal_replay
- **Purpose:** replays a real recorded command and its printed lines, labelled as a faster replay with the measured wall time and blocked network attempts.
- **Slots:** leave `heading`, `words` and `items` empty. The compiler fills the shot from the DEMO_CAPTURE.
- **Limits:** proof, so it may hold up to 6.5 s.
- **Prefer when:** a command-line run is the evidence.
- **Never:** invented output; without the capture.

### split
- **Purpose:** two panels (top and bottom) with a VS mark.
- **Slots:**
  - `items[0]` = top panel, `items[1]` = bottom panel;
  - optional `icons[0]`, `icons[1]`;
  - `heading`.
- **Prefer when:** identical-input comparisons, before/after, the fairness rule.
- **Never:** as the only "proof". Two labels prove nothing (VIDEO_01 frame 2). Name both tools.

### checklist
- **Purpose:** up to 3 rows ticked one by one.
- **Slots:** `items` (up to 3, 28 characters each).
- **Prefer when:** a real list of test conditions in the setup.
- **Never:** benefits, summaries, takeaways; more than once. It is the closest shot to a bullet slide.

### endcard
- **Purpose:** the closing line.
- **Slots:**
  - big `words` (or `heading` split into words);
  - `items[0]` as a pill;
  - `items[1]` as a sub line.
- **Limits:** 4-6 s at most.
- **Prefer when:** after the payoff has been shown.
- **Never:** "subscribe", "comment to get the link"; as the payoff itself.

## Typed types (A7 P1)

The compiler lays out and colours every typed shot on the brand canvas. You choose the data, never colours, fonts or positions.

### data_chart
- **Payload:** `chart: { kind: bar | line, unit (12 chars), points: 2-6 x { label (16 chars), value }, factIds: 1-3, highlight?: point index }`.
- **Draws:** bars grow from 0 one after another with value labels, or a line draws left to right; the cited source and date sit underneath. The `highlight` point (the one the narration names; default the last) is in the accent colour, the others in grey. A highlight past the last point is a schema error.
- **Data:** every value comes from the cited brief facts, and each fact id is also cited by a claim.
- **Prefer when:** costs, measured results, repeated runs.
- **Never:** invented or estimated values; a chart of one point.

### code_view
- **Payload:** `code: { artefactId, lang, lines: 2-10, highlight: up to 4 line indexes from 0 }`.
- **Data:** a `CODE_FILE` brief artefact with a sha256 and a CLEARED `CODE_ENGINE` receipt naming that hash. The agent input carries the file's first lines as `artefactText`.
- **Rules:**
  - copy lines verbatim and in file order (you may skip lines); tabs become two spaces;
  - each line is printable ASCII, 44 characters or fewer;
  - the queue checks every line against the hashed file and refuses any line that looks like a credential or a private path.
- **Draws:** the file name and hash in a window bar, lines typed in, then the highlighted lines light in turn.
- **Never:** code typed from memory; pseudo-code presented as the real file.

### screen_capture
- **Payload:** `media: { artefactId, focus?: { x, y from 0 to 1 }, zoom?: 1-2.5 }`.
- **Data:** a still from a real recording: a `DEMO_CAPTURE`, `SCREEN_RECORDING`, `RENDERED_ANIMATION` or `BEFORE_AFTER` artefact (PNG, JPEG or WebP by magic bytes, 4 MB or less, 16-8192 px a side) with a CLEARED `DEMO_CAPTURE` or `FOOTAGE` receipt naming its hash.
- **Draws:** the whole still at its own aspect ratio (never cropped to the frame) in a window frame with its hash, pushing in toward the focus point. The credit underneath says how it was made: "Rendered on this PC" for a `RENDERED_ANIMATION`, "Recorded on this PC" for other local captures (both need a `DEMO_CAPTURE` receipt), or the attribution or licence of a `FOOTAGE` receipt. A 9:16 frame is drawn small; when only part of it matters, capture a crop (`scripts/a7-frame-capture.ts --crop`). The push-in crops the edges: at zoom z only 1/z of the width and height is visible at the end, so keep 1.1-1.3 unless the narration names one detail, and keep that detail at the focus point (the step 8 feasibility render cut "No" off a title at zoom 1.4).
- **Counts as:** real proof. The push-in is not a visual event; something must change in the next shot.
- **Never:** an invented UI; a still presented as a live run when the narration says otherwise.

### receipt_card
- **Payload:** `rows: 2-5 x { label (28 chars), value (24 chars), factId }`.
- **Draws:** rows land one by one, with the cited sources and dates underneath.
- **Counts as:** a text card (it shares the text-card budget).
- **Never:** a value that is not in the cited fact.

### verdict_matrix
- **Payload:** `matrix: { cols: [two names, 14 chars], rows: 2-4 x { label (24 chars), marks: [yes | no | partial, yes | no | partial] } }`.
- **Draws:** the rows land in turn with their marks.
- **Counts as:** a text card.
- **Prefer when:** once, in the verdict, after the evidence. Every row follows from something already shown.

### stat_counter
- **Payload:** `stat: { value, from?, decimals 0-2, prefix (4 chars), unit (14 chars), factIds: 1-3 }`.
- **Draws:** the number counts up from `from` (default 0) in about 1.2 s, then holds, with the heading as a small kicker and the source underneath.
- **Never:** a made-up number; two counters in one shot.

### image
- **Payload:** `media: { artefactId, focus?, zoom? }`.
- **Data:** an `IMAGE` artefact with a CLEARED `IMAGE` receipt naming its hash. The credit on screen is the receipt's attribution.
- **Never:** evidence of a tool's output; logos or competitor media; recognisable people without owner approval; a generated image presented as real.
- **Note:** an IMAGE alone does not lift the P0-7 hold: a brief still needs something to demonstrate.

### hero
- **Payload:** `hero: { id: particle_assemble | code_to_motion | wireframe_globe, text?: 12 chars of letters, digits, space and $ % . + - }`.
- **Draws:** a reviewed canvas composition for the whole shot (see `hero-shots.md`). Give it 3 s or more.
- **Limits:** at most twice per video (the hook and the close reprise).
- **Never:** a hero id that is not in the list; describing a new effect in prose; agent-written JS.

### Minimum shot times

A beat is trimmed to its measured line plus at most 1 s of pause, but never below the minimum time of its shots: hero, code_view and verdict_matrix 3 s; screen_capture, data_chart, receipt_card and checklist 2.5 s; stat_counter and image 2 s; others 1.5 s. Beats with voice_compare or terminal_replay keep their planned length.
