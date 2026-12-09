# HyperFrames and LumReels authoring

This file is for people who change the compiler's HTML templates, a hero composition, or `audio.json` output, or who are debugging a render. The model never authors HTML.

Sources:
- LumReels `engine/AUTHORING.md` (local, in Vietnamese; paraphrased);
- the official HyperFrames docs as summarised in `docs/wr-01/a7/research/VIDEO_SKILL_REPO_AUDIT.md` section 1.

HyperFrames is Apache-2.0 (heygen-com/hyperframes). The guidance below is rewritten, not copied. Keep an attribution and NOTICE line if any of it is vendored.

Versions: our pin is HyperFrames 0.9.102, and the audit confirmed that the reference docs for the parts we use are identical at that tag. Before relying on any CLI flag (`snapshot --review`, `timeline --json`, `--local-only`), check the installed CLI's `--help`.

## 1. The LumReels scene contract (what the compiler emits)

- **One self-contained scene:** a scene is one folder with one self-contained `index.html` (inline CSS and JS) plus optional sibling files (an SVG, JSON data, receipted assets).
- **`lib/` is engine-managed:** the engine copies `lib/` in at preview and render. Never edit or create it.
  - `runtime/scene.js` provides `VideoScene`: `define`, `rng`, `ease`, `prog`, `lerp`, `clamp`, `fmtNum`, `fontsReady`.
  - `vendor/gsap.min.js` is required (it is the HyperFrames seek bridge).
  - `vendor/three.module.js` is Three.js core, loaded as an ES module.
  - `fonts/fonts.css` holds the allowlisted fonts.
- **Required skeleton:**
  - a `#root` with `data-composition-id="main"`, `data-start="0"`, `data-duration`, `data-fps="30"`, `data-width="1080"`, `data-height="1920"`;
  - `VideoScene.define({ duration, fps: 30, width, height, setup(), render(t) })`;
  - the duration, fps and size in both places must match.
- **Formats:** 9:16, 16:9, 4:3 and 3:4 only, at 30 fps. Other sizes or 60 fps throw.

## 2. Time rules (the most important)

- **Pure function of t:** every frame is a pure function of t. `render(t)` must set every style, text, transform and canvas pixel it touches from t alone. The engine seeks forwards, backwards and in parallel tabs.
- **Forbidden:**
  - `Math.random()`;
  - `Date.now()`, `performance.now()`, `new Date()`;
  - `setTimeout` or `setInterval` for motion;
  - a self-running `requestAnimationFrame`;
  - CSS `animation` or `transition` (not seekable);
  - auto-playing `<video>`.
- **Randomness:** `VideoScene.rng(seed)` returns a function. Call it in `setup` or at top level to build fixed arrays. Never call it inside `render`, because the values would depend on seek order.
- **Accumulation:** recompute from t (position = p0 + v x t). For trails, draw N earlier positions `p(t - k*dt)` with falling alpha.
- **Progress:** clamp every progress with `prog(t, start, dur)`. An unclamped value prints `NaN` or `undefined` on screen.
- **Else branches:** reset styles in the else branch too. Otherwise a backward seek leaves the old state.
- **Canvas:** `clearRect` at the start of each render. Set the canvas `width` and `height` attributes to real pixels, not only CSS.
- **WebGL:** `preserveDrawingBuffer: true`; call `renderer.render` inside `render(t)`; pass time to shaders as a `uTime = t` uniform.
- **SVG strokes:** measure path length once in `setup` with `getTotalLength()`.

## 3. Initialisation order

- Call `VideoScene.define` synchronously at the top of the script, with no `await` before it. The engine checks the scene as the page loads.
- Async work (fonts for canvas or WebGL text, building text textures) goes in `async setup()`. The runtime waits for that promise before drawing.
- `VideoScene.fontsReady([...])` waits for named font specs. With no argument, it waits for the fonts used by DOM text.
- Build every element in `setup` or in the HTML. If `render` runs before an element exists, the render fails with a null error.

## 4. HyperFrames rules that still apply under LumReels

- **Timeline registration.** One paused timeline per composition, registered after all its tweens. If tweens are built inside `document.fonts.ready.then(...)` or another async callback, the registration must be the last statement inside that callback. Registering an empty timeline first makes the scene look ready before it has any animation, so it renders blank or frozen. This is the fix for our `gsap_timeline_registered_before_async_build` waiver.
- **Tweens:**
  - place them at absolute seconds;
  - use `fromTo`, never `from` (it drifts on seek-back);
  - finite repeats only (`repeat: -1` is banned);
  - measure layout once before building, never in `onUpdate`.
- **Heavy async setup** registers a build-ready promise. A canvas or Three.js scene draws from the seek event time. A composition with no timeline declares that, or every render waits 45 s.
- **Ids:** they must be unique across the assembled page, so prefix them. The host id, scene root id and timeline key must match. A mismatch causes a 45 s wait and then static frames.
- **Clips:** visible over `[start, start + duration)`, so land end states just before the end. Paint order is CSS `z-index`; track index is only a Studio lane.
- **More than 3 timed elements** in one file warns `timeline_track_too_dense`.

## 5. Media (captures, images, footage)

- **Timing:** time the `<video>` element itself, never a wrapper. Videos are `muted playsinline`. Never call `play()`, `pause()` or seek from script.
- **Asset paths:** relative (`assets/...`, `./proof_01.png`), with no leading slash and no remote URLs.
- **Moves:** punch-ins, Ken Burns and reframes animate `scale` and `x`/`y` on a wrapper inside the clip, never on the media element. Crops and reveals use `clip-path` or a mask on an inner wrapper.
- **Keyframes:** footage with keyframes more than about 1 s apart freezes on seek. Re-encode OBS or Windows screen recordings with a keyframe every second (`-g 30` at 30 fps).
- **Sharp zoom:** Chromium rasterises transformed layers at layout size. For a sharp zoom use CSS `zoom`, or capture at `deviceScaleFactor: 2` (4x for a hero cutout). If text looks blurry, check the capture resolution before the camera.
- **Product UI:**
  - show the real thing;
  - rebuild only the part that moves;
  - show the action at 1.6-2x its real size, with text 26 px or larger after the push;
  - no tilted 3D UI;
  - no small window on an empty canvas.
- **LumReels proof modes (Bible):**
  - B1: static sibling PNGs with deterministic pan, zoom and callouts. This is the default for us.
  - B2: the single-MP4 edit pipeline.
  - B3: external ffmpeg concatenation of segments. It needs a final loudness pass.
  - Generative `index.html` never auto-plays `<video>`.

## 6. Fonts

- **The allowlist:** LumReels accepts 25 families, and preview prints these warnings:
  - `FONT_FALLBACK` (system font or missing glyph);
  - `FONT_OUTSIDE`;
  - `FONT_WEIGHT`;
  - `FONT_DIGITS` (digits in a script font);
  - `FONT_SMALL` (under 28 px);
  - `FONT_DONG`.
- **Any `FONT_` line** is a defect to fix.
- **Brand subset:** Space Grotesk, Barlow Condensed, Manrope, JetBrains Mono, IBM Plex Mono.
- **Fallbacks:** always end the stack with a generic fallback (`sans-serif`, `monospace`), but the fallback must never be what renders.
- **Text in canvas or Three.js:** wait for the font in `setup`, draw to a canvas, then use `CanvasTexture`. When the text changes, redraw and set `needsUpdate`.

## 7. Three.js, canvas and shaders

The engine vendors only core Three.js, with no `examples/jsm`. Substitutes:

| Missing addon | Use instead |
|---|---|
| UnrealBloomPass / EffectComposer | Render glowing objects into a quarter-size render target, then draw it over the frame with additive blending (strength 0.6-1.2). On canvas 2D: draw the glow layer small and scale it up with `lighter` compositing |
| BokehPass (depth of field) | Render far layers at half or quarter resolution and scale up; pre-blur sprites once in `setup` |
| Reflector | A mirrored clone (`scale.y = -1`) under a semi-transparent floor |
| TextGeometry / FontLoader | Canvas text on a plane; stack 6-10 darker planes for fake extrusion; or DOM text over the canvas |
| Line2 (thick lines) | A Tube or Plane strip along the curve, or a canvas texture |
| mergeGeometries | `InstancedMesh` for repeated objects |
| RoomEnvironment / HDR | Build a small softbox room once in `setup` and bake it with `PMREMGenerator.fromScene` |
| RoundedBox / ContactShadows | `ExtrudeGeometry` with bevel; a dark radial-gradient disc under the object |

Colour and shader traps:
- canvas textures need `colorSpace = SRGBColorSpace`, or colours look washed out;
- a custom `ShaderMaterial` needs the colour-space chunk at the end of the fragment shader, or the object renders dark;
- GLSL names must not be reserved words, or the shader fails silently and the object disappears. Watch for `SHADER_ERROR` in preview output.

## 8. Performance budget

Rendering is CPU software WebGL: under 1 s per frame at 1080x1920. An 8 s test scene has a 10 min cap. Check one frame with the preview tool before a full render.

| Slow | Faster |
|---|---|
| SVG turbulence or displacement filters changing with t | 3-4 pre-built static variants, switched 8-12 times per second |
| SVG patterns moved per frame | A canvas pattern drawn once, moved with `ctx.rotate` or translate |
| `filter`, `backdrop-filter`, `mix-blend-mode` on full-frame layers | Pre-drawn texture layers; plain gradients |
| Large `blur`, `shadowBlur` or `text-shadow` changing with t | Pre-blurred copies; layered strokes for glow; 20 glowing elements or fewer |
| Thousands of canvas strokes redrawn each frame | Cache finished parts on a buffer canvas; or one WebGL `Points` or `InstancedMesh` call |
| Two full-size canvases uploaded as textures every frame | Half-resolution textures, uploaded only when they change |
| Shadow maps at 2048 with soft shadows, many shadow lights | 1024 maps, one shadow light, fake contact shadows |

Other limits:
- Full-screen dark linear gradients band under H.264. Use solid or radial fills.
- Accents need 15-25% opacity to survive compression.
- Large images are expensive. A source larger than 4K for a 1080 frame wastes time.
- Run one heavy render at a time (4 GB GPU laptop). On Windows: `HYPERFRAMES_RENDER_LOCK=off`, `LUMREELS_HF_SLOTS=3`.

## 9. Motion craft (numbers for templates and heroes)

- **Eases:**
  - arrivals: a long ease-out (expo or power4);
  - camera moves: power2 in-out;
  - exits and zoom-throughs: power3 in.
- **Durations:**
  - fast moves: 0.3-0.6 s;
  - exits: 40-50% shorter than entrances.
- **Overlap:** the next element starts when the previous one is 30-50% done.
- **Stagger:** letters 1 frame apart, words 60-120 ms, list items 40-80 ms.
- **Springs:** damping 0.7-0.85 reads premium. Never spring opacity or colour.
- **A landed title stays dead still.**
- **Banned generated defaults:**
  - breathing or floating loops;
  - drifting titles;
  - bounce on UI;
  - click rings;
  - the same entrance on every element.
- **Transitions:**
  - 3-5 kinds per film;
  - at most a third of the seams are hard cuts;
  - cut on the fastest frame of a move, matching direction.
- **Transition recipes:**
  - zoom through a button: 0.35 s;
  - whip: 0.13-0.3 s;
  - colour flood: about 0.4 s;
  - iris from a click: 0.15 s;
  - dip cut: about 40% darker for 3 frames;
  - morph: a container widens in 0.2 s;
  - object becomes the world: 0.65 s.

## 10. Captions (template rules)

- One group visible at a time. Start each group 0.1-0.3 s after its word starts, never exactly at 0.
- Every group ends with a fade and a hard hide.
- Use a full-width container with centred text and `overflow: visible`, not `left: 50%` with a translate.
- Over footage, use a text-sized scrim, never a full-width bar.
- Brand placement and size come from `brand-system.md` (band y 1110-1305, Manrope 40-52 px).

## 11. `scene/audio.json`

Without this file the video is silent. The engine synthesises music and SFX in pure JS, reads the voice with Kokoro (English), normalises to -14 LUFS and muxes AAC 192k. Changing the audio after a render does not need a frame re-render (`cli.mjs audio <jobId>`).

```json
{
  "music": { "style": "news", "gain": -12, "seed": 3 },
  "sfx": [ { "t": 3.0, "name": "whoosh", "gain": -9 }, { "t": 17.4, "name": "stamp", "gain": -6 } ],
  "voice": { "speaker": "am_michael", "lines": [ { "t": 0.15, "text": "Built with HTML.", "say": "Built with H T M L." } ] }
}
```

- **Times:** `t` is in seconds and must match a real motion mark from the scene's constants. Never scatter sounds by feel.
- **Gains are in dB:**
  - SFX default -6 (quiet -12 to -14; a hit -4 to -6);
  - music -12 under voice (it also ducks automatically).
- **The WR bundle stores `music.gain` as 0-1** (profile: 0.10-0.16). The compiler converts it.
- **Voice lines:**
  - each line starts at `t`;
  - the engine does not shift a line that runs long, it mixes it in and logs a warning;
  - TECH_QA now FAILs `VOICE_OVERLAP` (see `voice-and-sound.md`).
- **Names:** music styles and SFX names are listed in `voice-and-sound.md`. An unknown name is an error.

## 12. Pipeline-safe rules

- **Telemetry:** HyperFrames telemetry is on by default. LumReels and WR set `HYPERFRAMES_NO_TELEMETRY=1` and `DO_NOT_TRACK=1`. Never run `hyperframes events` or `feedback`.
- **HyperFrames agent skills:** never install them into the production agent. They contain beacons, sign-in and upsell steps, and pause-for-human loops.
- **Cost:** their advice to choose "the best result, no cheaper swaps" is overridden by our $0 rule.
- **Network:** no HeyGen sign-in, credits, `generate`, cloud render or registry install. No network font or GSAP fetch; use the vendored copies.
- **No prompts:** never prompt interactively. On Windows, pass JSON flags through a file or stdin, because PowerShell drops inline quotes.
