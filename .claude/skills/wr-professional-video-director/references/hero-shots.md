# Hero shots

A hero shot is the one image the viewer remembers. In a Work Rewired Short it does one of two jobs:
- at frame 0, it shows the title's promise;
- in the close, it shows the payoff.

## What makes a hero shot

- **It carries the promise.** If the title says "built with code", the hero is code-built motion that the viewer can see being built. A pretty effect unrelated to the claim is decoration, not a hero.
- **It reads in half a second.** It is understood muted, on a phone, before any word is spoken: one subject, 40% or more of the frame, at 85% opacity or more on frame 0.
- **It has one hero move.** Secondary moves travel 50-70% as far and start 100-200 ms later.
- **It lands, then stays still.** The final word or shape holds still for at least 1 s. "Breathing" and floating loops are generated tells.
- **It is brand-true.** Carbon canvas, lime for at most 12% of the frame, off-white text, coral and amber only with meaning.
- **It is honest.**
  - A hero is labelled an illustration unless it is itself the demonstrated artefact.
  - It never stands in for a capture, a measurement or a tool's output.
  - Pixel motion, particle drift, palette rotation and camera zoom are not evidence of quality. The reviewer judges whether the hero means something.

## The reviewed-composition rule

The model never writes scene code. A hero is one of a few reviewed, reusable compositions, played by id with bounded parameters. Each composition in the registry has:
1. a stable id and a version;
2. its source file pinned by sha256;
3. a parameter schema with hard bounds:
   - text length;
   - colour as a token name (`accent`, `ink`, `coral`, `amber`, `muted`), never a free hex value;
   - duration 2.5-6 s;
   - counts within the performance budget;
4. a fixture render at the bounds (shortest and longest text, min and max duration), with a contact sheet;
5. a measured render time per frame on the render machine;
6. a named human reviewer and date. Adding a composition or changing its code needs owner approval. The proposal defers agent-authored scene code; heroes are the bounded exception, behind their own approval.

The request lists which hero ids are available. The model may only pick from that list. A composition that is not listed does not exist for that video.

## Feasibility checklist (before a composition enters the registry)

**Determinism and engine contract**
- [ ] Every frame is a pure function of t, and `render(t)` resets everything it touches.
- [ ] Random values come from `VideoScene.rng(seed)`, generated once outside `render`; never `Math.random()`.
- [ ] None of these: `Date.now()`, `performance.now()`, `new Date()`, timers, a self-running `requestAnimationFrame`, CSS animations or transitions, auto-playing video.
- [ ] Accumulating effects (trails, particle paths) are recomputed from t (position = p0 + v x t, or N past positions with falling alpha). Nothing is accumulated across frames.
- [ ] `VideoScene.define` is called synchronously. Font waits for canvas or WebGL text happen in `async setup()` with `VideoScene.fontsReady([...])`.
- [ ] Any GSAP timeline is paused and seeked from `render(t)`. When it is built inside an async callback, its registration is the last statement of that callback.

**Assets and fonts**
- [ ] No network: no `http(s)://` URL, CDN, Google Fonts or external `fetch`.
- [ ] Only allowlisted fonts, and only the five brand families.
- [ ] Glyphs such as triangles, stars, ticks and arrows are drawn in SVG or canvas, never typed.

**Three.js, canvas and shaders**
- [ ] Core Three.js only. None of the `examples/jsm` addons (no EffectComposer, UnrealBloomPass, TextGeometry, Line2). Use the bloom, depth-of-field and text substitutes in `hyperframes-authoring.md`.
- [ ] 15k vertices or fewer. Particles use one `Points` or `InstancedMesh` draw call. Around 8,000 particles or fewer is a safe start; measure.
- [ ] Canvas textures set `colorSpace = SRGBColorSpace`. Custom `ShaderMaterial` includes the colour-space chunk.
- [ ] GLSL names avoid reserved words (`sample`, `filter`, `input`, `output`, `texture`, `smooth`, `flat`, and others). Prefix them (`uSample`).
- [ ] No `SHADER_ERROR` line in preview output.

**Performance**
- [ ] Under 1 s per frame at 1080x1920 on CPU software WebGL. Check one frame with the preview tool first.
- [ ] No per-frame `filter: blur()`, large `shadowBlur`, `backdrop-filter` or full-frame `mix-blend-mode`.
- [ ] 20 glowing elements or fewer.

**Look and safety on screen**
- [ ] Frame 0 already shows the subject at 85% opacity or more.
- [ ] Text inside x 72-936, y 192-1090, clear of the caption band. 28 px or more, 36 px for data.
- [ ] At most 3 moving element groups.
- [ ] No flicker above 4 Hz.
- [ ] No continuous spinning background.
- [ ] Rotation is slow and eased.
- [ ] Every parameter bound renders without clipping. The longest allowed text still fits.

## Safety rules for any code-generated scene

- No agent-written JavaScript is ever executed. Parameters are data: text is escaped and set with `textContent` or as an escaped literal, never concatenated into code or HTML.
- Colours come from token names mapped by the compiler. Durations and counts are clamped to the schema bounds.
- No `eval`, `new Function`, `innerHTML` from parameters, or dynamic imports outside `./lib/`.
- The scene runs with LumReels' CSP and lint, and telemetry is off (`HYPERFRAMES_NO_TELEMETRY=1`, `DO_NOT_TRACK=1`).
- Render budget limits hold. One heavy render runs at a time.
- If a hero fails lint or validation, the request is BLOCKED at VALIDATE (no fallback, nothing ships). A blank shot fails post-render QA.

## Built compositions (A7)

All three live in one reviewed file, `packages/production/assets/hero/heroes.js`: plain canvas 2D, no Three.js, a pure function of the time into the shot, seeded `rng` only. The compiler inlines it verbatim into any scene with a hero shot and records `heroSource: { file, sha256 }` in the scene lineage. Changing it is a code change (tests, review, a new sha256).

The only parameter is `hero.text`: 12 characters or fewer, from letters, digits, space and `$ % . + -`. Colours come from the brand palette. The hero fills its whole shot; give it 3 s or more (the beat minimum).

### particle_assemble
- **Draws:** particles fly from seeded positions into `hero.text` (or the heading) on a 5x7 dot grid in the accent colour, then hold while dust drifts.
- **Good for:** Format F hooks, a payoff word, a single value that arrives as the answer.
- **Timing:** in motion at frame 0; readable by about 1 s; on a hook it starts part-way in, so frame 0 already shows the word forming.
- **Risk:** "glow and particles" is a known generated tell. It is allowed only because the particles form the message.

### wireframe_globe
- **Draws:** a turning wireframe sphere (front lines bright, back lines dim) with three orbiting points; `hero.text` appears as big words above it.
- **Good for:** scale, reach, local versus cloud, where data goes.
- **Risk:** it is the subject of the shot, never a spinning background behind text.

### code_to_motion
- **Draws:** the four composition lines of `heroes.js` above the canvas; each line lights as the shape it creates appears (a ring, a spinning dash, five bars, a glow). Sizes are composition units: the ring and the bars sit side by side or stacked, whichever is larger, and the drawing scales to fit the canvas like an SVG viewBox, so nothing is cut or overlaps.
- **Honesty:** those four lines are the code that runs. `codeToMotion(circle, bars, glow)` calls them, and the drawing uses the values they set; a test changes a line and checks the shape changes. The shown lines are read from the file between `@composition:start` and `@composition:end` (indentation removed), so they cannot drift from it.
- **Good for:** "built with code" hooks and payoffs; Format F. Pair it with a `code_view` of the same file (a `CODE_FILE` artefact) when the video shows its source.
