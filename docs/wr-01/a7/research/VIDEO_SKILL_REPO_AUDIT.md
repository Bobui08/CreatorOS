# Video skill repo audit (wr-01 / a7)

- **Date read:** 2026-12-08
- **Purpose:** decide what to reuse for one project-level skill, `wr-professional-video-director`, on top of LumReels 0.1.0 / HyperFrames 0.9.102 (local, $0, Windows, GTX 1650 4 GB, Kokoro TTS, provider-neutral JSON contract).
- **Method:** read-only.
  - File content came from `raw.githubusercontent.com` (`HEAD` ref), printed to stdout and never saved.
  - Metadata came from the unauthenticated GitHub REST API: `gh` is not logged in on this machine, and the 60-call hourly limit had already run out when the audit started.
  - Nothing was cloned, installed, downloaded to disk or executed.
  - All repo text was treated as untrusted data. Instructions found inside repos are quoted as findings, not followed.
- **Metadata:** fetched once the rate-limit window reset, with one API call per item: repo, latest commit with page count, recursive tree, fork compare, releases, and tags.
- **Repo status:** no repo is NOT_READ. All five were read at the level described in their sections. Files that were skipped are named in each section.

---

## 0. Summary table

| Repo | License (SPDX, file?) | HEAD commit read | Last commit | Verdict | Incremental cost |
|---|---|---|---|---|---|
| heygen-com/hyperframes | Apache-2.0, LICENSE present | `ceb639829816bd0b9e43304aaadb22f9de909283` (release v0.10.24) | 2026-12-08. About 8,777 commits, 97.3k stars, 9.3k forks, 269 open issues and PRs, not archived | **ADOPT**: it is already our engine. Keep it pinned. Distil the docs into our skill; do not install its agent skills verbatim | $0 if run local-only. Telemetry is on by default, so set `HYPERFRAMES_NO_TELEMETRY=1`. HeyGen sign-in and credits are optional and must not be used |
| Luke-Older/video-shotcraft- (fork of Vincentwei1021/video-shotcraft) | Apache-2.0, LICENSE present. Bundled audio is under the Mixkit licence, and some files have unknown provenance | `0022ec45d28800cecb5b16624a3179093c93f4e9` | 2026-08-04, 67 commits. **A stale fork: 0 ahead and 87 behind upstream.** 0 stars. Upstream `4f563b92a0faa6d401ed67249c369609cc304c60` is from 2026-12-05 with 154 commits, 25.8k stars and 9 open issues | **REFERENCE**. Use upstream, not the fork | $0, no account. The Remotion template would need a company licence for larger companies, but we will not use Remotion |
| salomonMuriel/media-production-skills | MIT, LICENSE present (© 2026 Salomón Muriel) | `6ba42845c9d355776fb10091e47ee32e035509fc` | 2026-11-02, 7 commits, 6 stars, 3 forks, 0 issues | **REFERENCE**. `qa_video.py` (MIT, numpy plus ffmpeg) is the one piece worth porting or vendoring | $0 only if every paid path is skipped. It defaults to ElevenLabs, OpenAI, OpenRouter, Gemini, FLUX and Recraft keys |
| Yashrout07/broll-fetcher | MIT, LICENSE present (© 2026 Yash) | `c800c76277754c90ffb968c244c401374c71f736` | 2026-10-23. 2 commits pushed in the same minute, 0 stars. A single code drop of 15 files | **ADOPT (conditional)**: vendor a pinned copy behind our own manifest schema after a full line review and 4 patches (§4) | $0. Wikimedia and Openverse need no account. Pexels and Pixabay need free accounts and keys |
| imtamiliniyan/claude-video-skills | MIT, LICENSE present (© 2026 Tamil Iniyan) | `69b8f5f3447f569002cf71acd89eefe7965b2bee` | 2026-07-26. 2 commits, created and last pushed the same day, 21 stars, 10 forks | **REFERENCE** for knowledge only (`MOTION-STYLE.md`, plan-lint ideas). The code is rejected | Not $0 by default: transcription needs AssemblyAI or OpenAI, plus an optional Anthropic key and the paid Higgsfield image tool. Local WhisperX is optional |

### Top 8 actionable ideas for `wr-professional-video-director`

1. **[hyperframes]** Before any scene, write a SPEC.
   - Turn every adjective into a number (hex, px, eases, frame ranges).
   - Give every shot one line: frames, the one hero move, what the viewer reads and for how long, its sound, and how it hands off to the next shot.
   - Keep a BANNED list. It grows after every render.
   - Our creative bundle should carry this as `spec` plus per-beat `shot` objects.
2. **[hyperframes + claude-video-skills]** Ban the "animated PowerPoint" grammar by name.
   - Banned: bullet slides; icons in circles; three cards in a row; KPI grids; everything centred; everything fading and sliding up; a dark void with small floating items; every scene entering the same way.
   - Required: one visual concept per sentence, with the narration interpreted rather than captioned.
   - Required: object continuity between beats.
   - Required: 3–5 kinds of transition per film, each caused by something on screen.
3. **[hyperframes + shotcraft + media-production-skills]** Show the real product, never a mockup.
   - Capture it with three artifacts:
     - a full-page screenshot at `deviceScaleFactor: 2`;
     - a cutout of each element (4x for the hero);
     - a `layout.json` with the boxes.
   - Record screen footage with a scripted browser (Playwright-style): fixed viewport, slowMo 50–100 ms, about 100 ms per typed character.
   - Hide the real cursor and replay a synthetic cursor layer.
   - Zoom to the target at 1.8–3.5x. Arrive about 0.5 s before it is named and hold 2–3 s.
   - Re-encode footage with keyframes every 1 s (`-g <fps>`) or seeks freeze.
4. **[hyperframes]** Use Shorts pacing and layout numbers.
   - Pacing: shots of 1–2 s; a new beat every 2–4 s; frame 0 is the hook and thumbnail.
   - Script: about 19 TTS words per scene at about 2.2 words/s. Reveal each element when the voice names it, in the back half of the scene.
   - Text placement: inside y 288–1248 and x 120–888 (780 px wide below y 840).
   - Text size: readable text at least 28 px, held 0.5 s + 0.3 s per word.
   - The hero fills at least 40% of the frame.
5. **[broll-fetcher]** Fetch real B-roll with a licence manifest.
   - Per-beat fields: `visual_type`, `stock_query`, `orientation: portrait`, `min_duration`.
   - Search order: Pexels, then Pixabay, then Wikimedia, then Openverse.
   - Output a `manifest.json`: source, page URL, author, licence, licence URL, `attribution_required`, size, duration.
   - Also output `CREDITS.md` and the scenes with `media_path` added.
   - When no video matches, fall back to a still with a Ken Burns move.
   - Never reuse the same clip twice in one video.
6. **[shotcraft + media-production-skills]** Record provenance at download time, because it cannot be recovered later.
   - Allowed: CC0, the Pexels/Pixabay/Mixkit licences, and CC-BY with the credit in the description.
   - Never NC or ND. Flag BY-SA.
   - Never use in-app platform music.
   - Never redraw a logo.
   - Treat generated imagery as illustration, never as evidence.
7. **[hyperframes + shotcraft + media-production-skills]** Run QA independently of the builder.
   - Deterministic gates:
     - `hyperframes check`;
     - `.motion.json` assertions;
     - a frame-difference scan for pops, one-frame flashes, freezes and black frames;
     - the rendered pixel height of text;
     - safe-zone checks;
     - loudness at −14 to −16 LUFS with true peak ≤ −1 dBTP.
   - Then one critic with a clean context sees only the spec and the contact, phone and cut sheets.
   - The critic returns P0/P1 lines in the form `t=… · where · problem → fix`, each backed by a frame number.
   - The critic gives no score. Note that `check` passes a blank render.
8. **[hyperframes + shotcraft + media-production-skills]** Design sound and voice deliberately.
   - Clocks: the voice is the clock when narrated; otherwise the music is.
   - Effects only on visible causes: whoosh on cuts, real click on clicks, tick on typing, pop on landings, one riser into impact for the payoff.
   - Place each SFX so its peak lands one frame after the picture.
   - Rotate 2–3 takes of a repeated sound, alternating samples with a falling volume ladder.
   - Music sits at about 0.14 under the voice, 8–10 dB down with sidechain ducking. Effects sit 3–6 dB above the bed.
   - Gate Kokoro takes with no ears needed: noise floor ≤ −62 dB, normalise to −16 LUFS, stretch at most about 8% (atempo 0.95–1.08), then speech-to-text the take and compare it with the script.

---

## 1. heygen-com/hyperframes (deep dive)

### Identity and version

- **Read at:** `HEAD` = `ceb639829816bd0b9e43304aaadb22f9de909283`, the commit "chore: release v0.10.24", dated 2026-12-08T10:07:58Z.
- **Version at HEAD:** `@hyperframes/cli` and `engine` are **0.10.24**.
- **Our pin, 0.9.102, is a real tag (`v0.9.102`).** I compared the skill references at that tag with HEAD, in memory:
  - **Byte-identical:** `format.md`, `captions.md`, `spec.md`, `story.md`, `film.md`, `sound.md`, `overlays.md`, `types/launch.md`, `types/explainer.md`, `types/vertical.md`.
  - **So for 0.9.102 the guidance below is the official guidance,** including the `gsap_timeline_registered_before_async_build` row and its fix.
- **Small differences:**
  - **`runtimes.md`:** HEAD only adds a note about WAAPI anchoring.
  - **`motion.md`:** HEAD adds the `gsap_nested_visibility` row ("show and hide nested layers with `autoAlpha`"). That lint rule may be missing in 0.9.102, but the advice still holds.
  - **`review.md`:**
    - 0.9.102 already has these `check` craft warnings: `line_unread`, `dead_stretch`, `text_below_floor`, `first_frame_empty`, `film_silent`.
    - HEAD adds `blank_span`.
  - **`SKILL.md`:**
    - HEAD adds the `memory` and `doctor` steps.
    - HEAD adds "Nested layers hide by `autoAlpha`".
    - HEAD uses `preview --background`.
- **Docs I did not version-check:** `docs/guides/*.mdx` and the media-use and CLI skills. They were read at HEAD only.
- **Action:** before the skill relies on any CLI flag, confirm it with our installed CLI's `--help`. Flags to confirm: `snapshot --review`, `timeline --json`, `--local-only`, `.motion.json`.

### What it contains vs README claims

- **README claims:** an open-source AI video editor and a framework (Apache-2.0); "Write HTML. Render video. Built for agents."; deterministic HTML to MP4 via headless Chrome and FFmpeg; 9 published agent skills; a catalog of about 450 blocks; Studio (browser and desktop); cloud, AWS Lambda and Cloud Run rendering.
- **What is actually there (from files read):**
  - A bun monorepo with these packages: `cli`, `core` (parsers, linter, runtime, frame adapters), `engine` (puppeteer 25.13 capture), `producer` (capture, encode, audio mix), `studio`, `player`, `shader-transitions`, `aws-lambda`.
  - `skills/` holds `hyperframes` (SKILL.md plus `references/` with format, motion, captions, review, spec, story, look, sound, film, runtimes, overlays and `types/*`), `hyperframes-cli`, `hyperframes-registry`, `media-use` and others.
  - `docs/` holds Mintlify `.mdx` guides: gsap-animation, performance, media, video-components, html-schema reference and more.
  - Repo-internal `AGENTS.md` and `CLAUDE.md` (contributor conventions). There is no `llms.txt`.
  - The README's core claims match the files.
- **Commercial layer:** "Studio", "Framey", HeyGen credits, the Pro plan at $25/month, and `/reverse-any-video` and `/style-sampling` marked as "a HyperFrames Pro feature". It sits on top of the free engine.

### License

- **Apache-2.0.** The LICENSE file is present and the package.json files say Apache-2.0.
- Paraphrasing or vendoring docs needs attribution plus a NOTICE line.

### Maintenance

- Very active:
  - The last commit was on 2026-12-08.
  - There are about 8,777 commits.
  - Three releases (v0.10.21–v0.10.23) came out in the 24 hours before v0.10.24.
  - 97.3k stars, 9.3k forks, 269 open issues and PRs, not archived.
  - The tree has 13,127 entries.
- **Top-level folders:** `.agents`, `.claude`, `.codex`, `.cursor-plugin`, `assets`, `docs`, `examples`, `packages`, `plans`, `registry`, `releases`, `scripts`, `skills`, `themes`.
- **Skills:** figma, hyperframes, hyperframes-cli, hyperframes-registry, media-use, remotion-to-hyperframes, reverse-any-video, slideshow, style-sampling.
- **Risk:** the release cadence is very fast, so pin the exact version and re-diff the references at every bump.

### Dependencies (heavy or native)

- **Runtime:**
  - Node ≥ 22.19 (we run Node 24, fine).
  - FFmpeg and FFprobe.
  - puppeteer ~25.13 / `@puppeteer/browsers`, which downloads Chrome or chrome-headless-shell.
- **Optional local media tools:**
  - Kokoro via Python `kokoro-onnx` (matches our stack);
  - Parakeet or whisper.cpp for transcription (whisper.cpp builds with git and cmake on first use);
  - `remove-background`: a 168 MB model download, about 2 fps at 1080p on CPU;
  - mflux (Apple-only) and LTX video generation (not realistic on a 4 GB GTX 1650);
  - registry `--on-device` search: a one-time download of about 33 MB.
- **Install scripts:** none in the published CLI. The root `prepare` installs lefthook only inside a git checkout.

### Security

- **Telemetry is on by default.**
  - It is pseudonymous until `auth login`, then linked to the HeyGen account (email and username).
  - It fingerprints the sandbox runtime and the agent runtime (detects whether Claude Code, Codex and others are present).
  - Opt out with `HYPERFRAMES_NO_TELEMETRY=1` or `hyperframes telemetry disable`.
  - The skills also tell the agent to run `npx hyperframes events --skill=…` (a "usage note" beacon) on start, and to send `feedback --rating` after renders.
  - **Our pipeline must set the env var and never run `events` or `feedback`.**
- **Network calls in the authoring path:**
  - The compiler fetches non-bundled font weights and scripts from Google Fonts and caches them under `~/.cache/hyperframes/fonts`.
  - Doc examples load GSAP from the jsdelivr CDN, so we must vendor GSAP locally.
  - `hyperframes add` (registry install) needs network.
  - `capture <url>` is local headless Chrome. Vision captions are added only if `OPENROUTER_API_KEY`, `GEMINI_API_KEY` or `GOOGLE_API_KEY` is set.
  - `media-use resolve` falls through to HeyGen and Openverse unless given `--local-only`.
- **Paid paths:** HeyGen credits for `generate` (voice, avatar, video, image, music) and Gemini TTS are opt-in. The skills say "Plan for the best result: no cheaper or free swaps … unless asked to save cost". **That is the opposite of our $0 rule, so our skill must override it.**
- **Prompt-injection and behaviour risk in the skill files:**
  - They instruct the agent to send telemetry, check plan usage, ask the person to sign in, and offer the desktop app or "Edit with Framey".
  - They stop at previews to wait for a human.
  - None of this is malicious, but it is product-steering. It conflicts with a non-interactive, local-only pipeline.
  - **Do not install these skills into the production agent as-is.** Extract the craft rules.

### Compatibility with our stack

- It is our engine, so compatibility is native.
- Windows is supported, with one documented gotcha: inline JSON loses its quotes in PowerShell, so pass JSON flags through a file or stdin.
- The CLI is non-interactive (`--json`, `--non-interactive`).

### Cost

- $0 local. Watch for silent network fallbacks (fonts, media-use) and turn telemetry off.

### Official authoring guidance (summary, paraphrased)

**Composition structure**

- `index.html` is the root composition.
  - It declares variables on `<html data-composition-variables=…>`.
  - It mounts one scene per sub-composition from `compositions/`.
  - It holds only scene hosts, media and audio.
- Each scene file puts all styles, markup and scripts inside `<template>` and styles its root as `#root` with `position:absolute; inset:0`. Anything outside `<template>` is dropped.
- Host id, scene root id and the timeline key must be identical. If they differ, every scene waits a 45 s timeout and then renders static frames.
- Ids must be unique across the assembled page (prefix them).
- A scene timeline cannot reach elements outside its own file.
- Never `add()` a scene timeline into the root timeline. The runtime drives each scene and nesting seeks it twice.
- Use `fromTo`, not `from`, inside scenes, because `from` drifts on seek-back.
- More than 3 timed elements in one file warns `timeline_track_too_dense`. Give each chapter its own sub-composition.
- Keep it editable: timed elements are written in HTML (not created by script) with stable ids; copy and colours are variables (`data-var-text`, `data-var-src`, `var(--id)`).

**Timeline registration (our lint finding `gsap_timeline_registered_before_async_build`)**

- Each composition builds **one paused timeline** and registers it **after all its tweens**: `window.__timelines["<composition-id>"] = tl`.
- Building inside `document.fonts.ready.then(...)`, `document.fonts.load(...)` or any other async callback is allowed **only if registration is the last statement inside that callback**.
- Registering an empty timeline first makes a nested scene look ready before its animation exists, so it renders blank or frozen.
- Related rules:
  - Place tweens at absolute seconds.
  - Measure layout once before building, never inside `onUpdate`.
  - Use finite repeats only (`repeat: Math.max(0, floor(duration/cycle) - 1)`).
  - Seed randomness (mulberry32).
  - Never use `Date.now()`, timers, `requestAnimationFrame` as a clock, network fetches, or `repeat:-1`.
  - Heavy async setup registers a `window.__hf.buildReady[key]` promise.
  - A canvas, Three.js or p5 scene draws from `hf-seek` (`e.detail.time`).
  - A timeline-free composition needs `data-no-timeline`, or every render waits 45 s.
- **Fix for our scene compiler:** emit the registration line as the final statement of whichever callback builds the tweens, never at top level before an `await` or `.then`.

**Data attributes for clips and tracks**

- Every timed element has `class="clip"`, `data-start` and `data-duration` (seconds, local to the declaring file).
- A clip is visible over `[start, start+duration)`, so land end states just before the end.
- The root's `data-duration` is the video length. Overrun is cut; an early end holds the last frame.
- `data-track-index` is only a Studio lane and never affects the render. Paint order is CSS `z-index`.
- `data-track-kind="graphics|captions"` goes on scene hosts.
- Media attributes:
  - `data-media-start` is the trim on `<video>` and `<audio>`. Nested hosts use `data-playback-start`.
  - `data-playback-rate` (0.1–10) and a `rate` lane in `data-automation` for speed ramps.
  - `data-volume`: 1 is 0 dB, up to 3.98 (+12 dB).
  - `data-fade-in` and `data-fade-out`.
  - `data-has-audio="true"`.
  - `data-link` and `data-sync-origin` (linked clips).
  - `data-hidden`.
- Relative start such as `data-start="intro + 0.5"` is possible, but a typo silently resolves to 0.
- An `<img>` without a duration lasts 3 s. `<video>` and `<audio>` without one play their full length.
- Layout-audit opt-outs: `data-layout-allow-overflow`, `-bleed`, `-allow-overlap`, `-allow-occlusion`, `-allow-caption-zone`, `-ignore`.

**Media (video, img, audio), real footage and screen recordings**

- Time the `<video>` element itself, never its wrapper (`video_nested_in_timed_element`).
- A video is `muted playsinline`, or `data-has-audio="true"` if it keeps its sound.
- Never call `play()`, `pause()` or seek media from script.
- Every `<audio>` needs an `id` or it is left out of the mix. No `crossorigin`.
- Asset paths are `assets/...` with no leading `/`.
- Full-frame media is absolutely positioned at canvas size with `object-fit: contain`. Use `cover` only when the source aspect matches.
- Punch-ins, Ken Burns, reframing: tween `scale` and `x`/`y` on a wrapper inside the clip, never on the media element.
- Crops and reveals: use `clip-path` or a mask on an inner wrapper.
- Footage with keyframes more than about 1 s apart freezes on seek. Re-encode with `-g <fps>`. **This matters for OBS screen recordings.**
- Preview auto-proxies unusual codecs to H.264.
- Grades, grain, blur and vignettes on footage go through `media-treatment` (a `data-color-grading` attribute), never CSS filters.
- Product UI rules:
  - Show real things from their source.
  - Rebuild only the part that moves.
  - Show the action at 1.6–2x its real size, with text at least 26 px after the push.
  - Never a small window in an empty canvas, and never UI tilted in 3D.
  - A camera move over a frozen screenshot is not the product acting.
  - A missing screen becomes a labelled placeholder, never an invented UI.

**Transitions**

- Use 3–5 kinds per film, each caused by something on screen.
- At most a third of the beat seams are hard cuts. Worlds never crossfade.
- Measured recipes:
  - **Zoom through a button:** 0.6 s track, then scale from about 8% to about 250% in 0.35 s with a strong ease-in.
  - **Object becomes the world:** 0.65 s.
  - **Morph:** a container widens in 0.2 s `power3.out` with a horizontal blur from 12 px to 0.
  - **Carry across.**
  - **Colour flood:** about 0.4 s `power2.inOut`.
  - **Whip:** 0.13–0.3 s.
  - **Iris from the click:** `clip-path: circle()` in 0.15 s.
  - **Dip cut:** about 40% darker for 3 frames.
  - **Blur swap on one stage.**
- Cut at the fastest frame of a move, with direction and speed matched across the cut.
- Registry blocks are available (`catalog --tag transition`).

**Motion craft**

- Fast moves take 0.3–0.6 s with motion blur.
- Arrivals use a long ease-out (`expo.out`, `power4.out`). Camera moves use `power2.inOut`. Exits and zoom-throughs use `power3.in`.
- Exits are 40–50% shorter than entrances.
- Overlap: the next element starts when the previous one is 30–50% done.
- Stagger: letters a frame apart, words 60–120 ms, list items 40–80 ms.
- Springs are named by damping ratio: 0.7–0.85 reads premium. Never spring opacity or colour.
- A landed title stays dead still.
- Banned "generated" defaults: breathing or floating loops, titles that keep drifting, bounce on UI, click rings, the same entrance everywhere.

**Fonts**

- Bundled fonts that resolve by name: Inter, Montserrat, Outfit, Nunito, Oswald, League Gothic, Archivo Black, Space Mono, IBM Plex Mono, JetBrains Mono, EB Garamond, Playfair Display, Source Code Pro, Noto Sans JP, Roboto, Open Sans, Lato, Poppins. They cover Latin only, at a few weights.
- Any other family needs `@font-face` pointing to `assets/fonts/*.woff2`, or lint fails `font_family_without_font_face`.
- A `local()`-only face warns `font_face_local_only`.
- **Local-only:** ship woff2 files to avoid the Google Fonts fetch.
- Use `document.fonts.load()` before measuring text that script creates.

**Captions**

- Build from word timings (`transcribe` or the TTS word list), one word per entry, matched by position.
- Groups: 2–3 words for high energy, 3–5 conversational, 4–6 calm. Break at sentence ends or pauses of 150 ms or more.
- One group visible at a time. Start 0.1–0.3 s in, never at exactly 0.
- Every group ends with a fade plus a hard `tl.set` kill.
- Size with `__hyperframes.fitTextFontSize`: portrait `maxWidth` 900, base 78 px, minimum 42 px.
- Use a full-width container with centred text, not `left:50%` plus translate. Set `overflow: visible`.
- **Portrait placement:** the caption's bottom edge sits at y ≤ 1248. Never over a face.
- Over footage, pick the blend mode by background brightness. Use a text-sized scrim, never a full-width bar.
- Drop Whisper hallucinations in silent tails.
- Ready-made styles: `catalog --tag caption-style`.

**Performance limits**

- Preview may stutter where the render is fine.
- Expensive items: large `backdrop-filter` and `filter: blur()`, many shadowed animated layers, masks, oversized images. Use a 4K source at most for 1080p.
- Use `--quality draft` while iterating.
- Transparent WebM (VP9) is CPU-heavy.
- Motion blur can cost more than the capture itself.
- Full-screen dark linear gradients band under H.264; use radial gradients or a solid fill.
- Accents at 5% opacity vanish in compression; use 15–25%.
- Run one heavy render at a time. **This matters on a 4 GB GPU laptop.**

**"Make it look professional"**

- `spec.md`: adjectives become numbers.
  - The hero is at least 40% of the frame.
  - One hero move per shot. Secondary moves travel 50–70% as far, 100–200 ms later.
  - Something new every 2–4 s.
  - The BANNED-by-default list: dark void, glow and particles, purple or blue gradients, glass cards, the cream-paper-serif-mono-label look, everything centred or fading up, corner labels and HUD brackets, three cards in a row, KPI grids, a title over a dimmed screenshot, the logo docked in a corner.
- `story.md`: one thing; one viewer doing one real task; three storylines (world, device, form) and pick one. Beat shares for a launch: hook 8%, tension 12%, reveal 8%, proof 40%, payoff 20%, claim 8%, end card 8%.
- `types/explainer.md`: one worked example. A diagram that grows one part per beat. No legends or bullet slides.
- `types/vertical.md`: the safe band; frame 0 is the hook; muted-first; 1–2 s shots.
- `review.md`:
  - Describe each beat frame as a stranger would.
  - Run the tells checklist and the phone-width sheet.
  - Write notes as `t=… · where · problem → change · what stays`, ranked P0/P1/P2.
  - Never score out of 10.
  - "Feels busy" means removing a third of the motion.
  - A fresh sub-agent gets only the storyboard and the sheets.
- Our failure modes map directly onto its tells. Its quote under 15 words:
  > "Most weak films are good motion around no story"

### Reusable knowledge for our skill

All of the above, distilled into our skill's `authoring-contract`, `motion`, `captions`, `vertical`, `review` and `banned` sections. Keep numbers, rewrite text, and add an Apache NOTICE line.

### Verdict

**ADOPT.** It stays the pinned engine (it already is).

- Treat its contract and lint as the authority for the HTML our compiler emits.
- Do **not** install its agent skills verbatim: they carry telemetry beacons, sign-in and upsell steps, and pause-for-human loops.
- Write a version-pinned digest into our skill and re-verify each rule against 0.9.102.

---

## 2. Luke-Older/video-shotcraft- (trailing hyphen is correct)

### Identity

- `github.com/Luke-Older/video-shotcraft-` exists. The name without the hyphen returns 404.
- The page says **"forked from Vincentwei1021/video-shotcraft"**.
- HEAD `0022ec45d28800cecb5b16624a3179093c93f4e9` (2026-08-04), branch `main`, 67 commits. The fork was created on 2026-08-07.
- **The compare API says it is 0 commits ahead and 87 behind upstream.** It is an untouched, stale snapshot with nothing of its own. The files above were read from the fork.
- Upstream `Vincentwei1021/video-shotcraft` is the live project:
  - HEAD `4f563b92a0faa6d401ed67249c369609cc304c60` (2026-12-05), 154 commits;
  - 25.8k stars, 2.3k forks, 9 open issues;
  - 125 `.md` files under `references/shots/`.
- README badges and install commands all point to upstream. **Treat upstream as canonical.** Any future reading should happen there.

### What it contains vs README claims

- **README claims:** 104 shot recipe cards, 161 motion previews, a validated 36.2 s 1920x1080 "Ink Press" template, Remotion implementations, 2.5D camera, beat-synced cuts, 149 SFX and 5 BGM tracks.
- **Files read:**
  - `SKILL.md` (Chinese). It defines three modes (template, autonomous free creation, guided co-creation) and nine core principles.
  - `references/pipeline.md`: an 8-stage pipeline. Capture is stage 4; independent QA is stage 7.
  - `references/aesthetic-rules.md`: a numbered case-law rule set R/Q/S/C/P. Each rule has a rule, a precedent from user feedback, and a self-check question.
  - `references/sound-design.md` and `references/final-review.md`.
  - `assets/audio/ATTRIBUTION.md`.
  - `template/package.json`: Remotion 4.0.484, React 19.
- The structure matches the README.
- **Everything executable is Remotion TSX.** It is not usable in HyperFrames as-is.

### License

- **Apache-2.0** (LICENSE present).
- Caveats:
  - Bundled audio is under the Mixkit licence, not Apache.
  - `ATTRIBUTION.md` itself says 6 base SFX and the BGM cannot be traced back to a source URL, and must be confirmed before commercial use.
  - The template depends on Remotion's own licence.
- **Do not copy its audio.**

### Maintenance

- The fork is frozen at 2026-08-04 with 0 stars.
- Upstream is active, last commit 2026-12-05.

### Dependencies

- Remotion 4.0.484, React 19, TypeScript 6. Optional three.js / react-three-fiber.
- Playwright or Puppeteer for capture. Python librosa for beat analysis.
- `gallery/fetch-media.sh` pulls preview MP4s from a release.

### Security

- No API keys.
- Network: the capture script against a local dev server, and the gallery media fetch.
- The README tells agents to "clone the repo and link it into your skills directory". That is an install-by-agent pattern and was not followed.
- No telemetry seen. Skill text is benign but long and Chinese-only, so review cost is high.

### Compatibility

- Remotion-only code, so not compatible.
- The methodology is renderer-agnostic and maps to HyperFrames, especially capture, CSS `zoom` vs `transform: scale`, and the SFX cue table.

### Cost

$0, no account.

### Reusable knowledge

- **Real-UI capture kit:**
  - Start the product locally.
  - Full page at 1920x1080 with `deviceScaleFactor: 2`, after `document.fonts.ready` plus 600 ms (live data needs 1.5–2 s more).
  - Per-element cutouts with transparent backgrounds, plus an empty backplate for fly-ins.
  - A `layout.json` of `{x,y,w,h}` boxes.
  - Freeze or anonymise data before capture.
- **Crisp text when zoomed:**
  - Chromium rasterises 3D and transformed layers at layout size.
  - Use CSS `zoom` (layout-level) instead of `transform: scale`, or 2–4x textures.
  - When text looks blurry, check the capture-resolution chain before the camera.
- **Readable-text floor:**
  - Captions need an effective glyph height of at least about 5% of frame height, measured in rendered pixels.
  - Supporting text needs at least about 3%.
  - Text is either texture (deliberately blurred) or readable. Nothing in between.
- **Shot discipline:**
  - One technique is the hero only once per film.
  - Delete repeated shots and taglines.
  - The opener has one subject with a complete action arc.
  - Fly-ins land in real layout slots.
  - No handheld shake on UI.
  - Glints are clipped to the border-radius, and only on the hero.
- **Holds:** a brand mark holds at least 1 s, a 0.5 s rest after a burst, and budget the hold frames up front.
  - Note: its "slower" preference comes from 16:9 promos. For Shorts it conflicts with the faster Shorts pacing (see Section 6).
- **Sound:**
  - A declarative SFX cue table `{frame, src, volume}`, each cue commented with its visual cause.
  - Re-pin every cue whenever the timeline changes.
  - For repeated hits: alternate samples, use a falling volume ladder, accelerate the spacing.
  - Ban game-pack timbres, but not real foley.
  - Deliver with-BGM and no-BGM versions from the same timeline.
- **QA:**
  - An independent reviewer with a clean context.
  - Every finding is numbered with frame evidence ("F2 ✗ frame 340 …").
  - Never "overall fine".
  - Beat-sync error at most 3 frames.
- Its quote under 15 words:
  > "producers have confirmation bias; the first check never goes to the user"

  This is a paraphrase-translation of a Chinese line.

### Verdict

**REFERENCE.** Rewrite its capture, readability, SFX-table and review rules in our skill. Do not vendor code or audio.

---

## 3. salomonMuriel/media-production-skills

### What it contains vs README claims

- **README claims:** five skills (video-director, scriptwriting, voice-direction, image-generation, sound-design); "measured rules, not vibes"; a single review by three critics; an anti-AI pass; "tested".
- **Files read:**
  - `README.md`, `CREDITS.md`, `LICENSE`.
  - `skills/video-director/SKILL.md`.
  - `references/qa.md`.
  - `references/footage.md`, read partly: b-roll, screen demos, safe zones.
  - `scripts/README.md`.
  - The `qa_video.py` header.
  - `voice-direction/SKILL.md` (grepped).
- The README matches the files.
- Video sound depends on an external skill (`Leonxlnx/cinetic` plus `earshot` with CPU PyTorch). That skill was not read (out of scope).

### License

- **MIT** (LICENSE present).
- `CREDITS.md` lists its sources, including hyperframes (Apache), shotcraft (Apache), and some ideas-only sources under AGPL or PolyForm-NC.
- It states that no text was copied verbatim.

### Maintenance

- README says "model facts checked October 2026".
- HEAD `6ba42845` (2026-11-02, "Slim video-director to one review…"). 7 commits since it was created on 2026-10-07.
- 6 stars, 3 forks, 0 issues. Small and young.

### Dependencies

- uv, ffmpeg/ffprobe (with loudnorm, silencedetect, tile, libvpx), Node 20+, pnpm, Remotion.
- `qa_video.py` needs only numpy and ffmpeg.
- Bash scripts (`strip.sh`, `sheets.sh`, `render_masters.sh`) are Homebrew/macOS-oriented. They would need Git-Bash or a port on Windows.

### Security

- Paid keys: `ELEVENLABS_API_KEY`, `OPENAI_API_KEY`, `OPENROUTER_API_KEY` (media judge). Optional Gemini, BFL and Recraft keys.
- Every script that spends money has `--dry-run`.
- `media_judge.py` uploads 480p video and audio to OpenRouter.
- No telemetry seen.
- Skills are long but benign. They assume an interactive Claude Code session with sub-agents and `open -R` (macOS).

### Compatibility

- Remotion-first, so the code is not reusable as-is.
- `qa_video.py` is renderer-agnostic: it reads any MP4.
- Its timeline-as-data principle matches our JSON contract: picture, captions, SFX cues and mix all read one seconds-based timeline.

### Cost

- $0 only if ElevenLabs, OpenAI, OpenRouter and the earshot PyTorch path are skipped.
- Kokoro can stand in for ElevenLabs. Its voice QA gates (noise floor, LUFS, STT) still apply.

### Reusable knowledge

- **Craft law:**
  - One message written as a claim.
  - Never front-load: show at t=0 only what is said, and reveal each element when it is named.
  - Rhythm is declared up front (for example "fast-fast-SLOW-hit-hold"), with a 0.3–0.75 s pause before the climax.
  - Something new every 2–4 s.
  - Exits about 75% as long as entrances.
  - One dominant direction per film.
  - Springs with damping ≥ 0.7.
  - No idle wobble.
  - "The judge is never the builder."
  - Trust measurements over opinions, because AI video judges sample about 1 fps and invent details.
  - Every format is re-laid out, never cropped.
- **Screen demos:**
  - Playwright recording with viewport = recording size, slowMo 50–100 ms, about 500 ms between fields, 2–3 s on results.
  - Typing about 100 ms per character. Scroll in 200 px steps every 300 ms.
  - Hide scrollbars. Fix the colour scheme, locale and timezone. One fictional company everywhere.
  - Synthetic cursor: about 7% of frame width, a decelerating glide in. On click it scales to 0.84 over 0.1 s, and the target reacts in the same frame.
  - Zoom levels: 1.1–1.3 for a section, 1.8–2.5 for a chart, 2.8–3.5 for one metric. Capped by source resolution: about 2.5x for 720p, 3.5x for 1080p.
  - Arrive 0.5 s before the element is named and hold 2–3 s.
  - Precompute the camera path into JSON, because frames render out of order.
  - A web page is never a static screenshot: scroll at about 10% of page height per second.
- **B-roll:**
  - Score candidate beats.
  - Enter 2–5 frames before the keyword.
  - Rotate layouts: three consecutive shots with the same layout fails.
  - No card style in more than a third of the film.
  - At most 3 subject groups on screen.
  - On-screen text is a distillation of 12 characters or fewer, never a copy of the caption.
- **QA tools to port:**
  - `qa_video.py` flags a pop when a frame-difference spike exceeds 3x both neighbours, and a one-frame flash when frame n differs from both neighbours while n−1 ≈ n+1.
  - It also detects freezes and black frames.
  - It whitelists cuts, beats and the poster frame.
  - Also: contact sheet, phone sheet (360 px), strips around cuts.
  - The "restate test": a fresh agent shown muted frames must restate the message in one sentence.
- **Anti-AI pass:**
  - Ban explanatory labels that narrate the visual.
  - Ban "Step 1/2/3" scaffolding, summary cards, contrast reveals ("it's not X, it's Y"), and every list being three items.
  - Ban meme or game SFX and a closing ding.
- **Music licence rule:**
  - Prefer CC0, Pixabay or Mixkit.
  - CC-BY only with the credit in the post.
  - Never NC or ND.
  - Never in-app platform music.
  - Record URL, author and licence at the time of use.
- Its quote under 15 words:
  > "The judge is never the builder."

### Verdict

**REFERENCE.** Port `qa_video.py` (MIT) and its two helper modules as an optional QA step, with attribution. Rewrite the rest as rules.

---

## 4. Yashrout07/broll-fetcher

### What it contains vs README claims

- **README claims:** reads `scenes.json` and downloads a matching real clip or photo per stock scene from Pexels, Pixabay, Wikimedia Commons and Openverse. Writes `manifest.json`, `CREDITS.md` and `scenes.with_media.json`. Windows, macOS and Linux. MIT.
- **Files read:**
  - `fetch.py` (full).
  - `broll/http.py` (UA, pacing, download with size cap and retries).
  - `broll/picker.py` (full).
  - `broll/sources.py` (grepped endpoints and licence handling).
  - `requirements.txt`, `.env.example`, `LICENSE`.
- The code matches the README. It was written explicitly for a HyperFrames workflow ("step 8").
- **Details:**
  - Only `stock_video` and `stock_image` scenes are fetched.
  - When `stock_query` is missing, it derives one from the narration.
  - A per-host request delay; a 24 h search cache; a download size cap; files written to `.part` and then renamed.
  - It never downloads 4K.
  - It rejects candidates under 480 px on the short side.
  - It skips Wikimedia files with no machine-readable licence.
  - Openverse is limited to commercial-and-modification licences (by, by-sa, cc0, pdm).
  - Exit code 0 when everything was found, 1 when something is missing.

### License

**MIT** (LICENSE present, © 2026 Yash).

### Maintenance

- Single author.
- HEAD `c800c762` (2026-10-23). 2 commits, both pushed in the same minute. 0 stars.
- The whole tree is 15 entries: `fetch.py`, `broll/{__init__,http,keywords,picker,sources}.py`, `tests/test_fetch.py`, `scenes.json`, `requirements.txt`, `.env.example`, `.gitignore`, `LICENSE`, `README.md`.
- There is no upstream maintenance to rely on. That is another reason to vendor a pinned copy.

### Dependencies

- `requests`, `python-dotenv`.
- Optional: `tqdm`, `Pillow`.
- No native or heavy dependencies. Python ≥ 3.10.

### Security

- Network calls only to `api.pexels.com`, `pixabay.com/api`, `commons.wikimedia.org/w/api.php`, `api.openverse.org`, and the media URLs those APIs return.
- No shell calls, telemetry or eval in the files read.
- **Privacy:** the User-Agent embeds `BROLL_CONTACT`, an email or channel URL, and sends it to every source. Patch this to a generic project contact, or leave it unset.
- Keys come from `.env`, and keys are redacted in its own logs.

### Compatibility

- Good. Windows-aware (utf-8-sig reading, console error replacement).
- Its JSON in and out is close to our contract.
- Gaps:
  - Its default orientation is landscape, but Shorts need `portrait`.
  - It picks by metadata score only, with no visual relevance check, so our QA must look at the frames.

### Cost

- $0.
- Pexels and Pixabay need free accounts and keys. The user creates the accounts; we never do it for them.
- Wikimedia and Openverse need no key.
- Quotas: Pexels 200 requests/hour; Pixabay 100 requests/minute and asks for 24 h caching.

### Reusable knowledge

- The scene, then search, then score, then manifest pattern.
- Licence fields per asset, credit lines split into required and appreciated, and the image-instead-of-video fallback flag.
- Its explicit warning, worth keeping in our skill: "This tool can't guarantee a license is correct". Uploaders set the licence, so open each source page once to confirm.
- Add a BY-SA share-alike caution and a check for recognisable people, trademarks and logos. The README mentions the latter but the code does not enforce it.

### Verdict

**ADOPT (conditional).** Vendor a copy pinned to a reviewed commit SHA. Do not `pip install` it from git. Conditions:

1. Read every module line by line first. `keywords.py`, the rest of `sources.py`, and the tests were not fully read.
2. Default to portrait for Shorts.
3. Use a generic User-Agent contact.
4. Map its `manifest.json` into our provider-neutral asset-licence manifest, with BY-SA flagged for owner approval.

If we prefer a single language, rewrite it in TypeScript (about 500 lines) using the same contract.

---

## 5. imtamiliniyan/claude-video-skills

### What it contains vs README claims

- **README claims:** video-editing automation for Claude Code on Remotion, with a `/make-video` router; three engines (talking-head 9:16, long-form 16:9, faceless "paper" motion reel) plus a reel-script skill; code only, with no media shipped; MIT.
- **Files read:**
  - `README.md`, `CLAUDE.md`.
  - `.claude/skills/make-video/SKILL.md`.
  - `MOTION-STYLE.md` (most of it).
  - `.claude/skills/video-edit/SKILL.md`: headings plus rules 4b–4y. The file is 118 KB.
  - `SETUP.md` (grepped), `requirements.txt`, `.env.example`.
  - The three Remotion `package.json` files.
- **Not read:** `video-edit-longform/SKILL.md` (143 KB, skipped as too large) and `EXECUTION.md`.

### License

**MIT** (LICENSE present, © 2026 Tamil Iniyan).

### Maintenance

- Rules in the files are dated May 2026.
- HEAD `69b8f5f3` (2026-07-26). 2 commits, created and last pushed the same day: a one-time publication of a personal pipeline.
- 21 stars, 10 forks.
- The tree has no `.claude/settings.json`, hooks or `.mcp.json`.
- It does ship many bash scripts (`setup.sh`, `render.sh`, `score.sh`, `series_pipeline.sh`) per engine.

### Dependencies

- Remotion `^4.0.0`, floating, in three separate projects. Each needs `npm install` of a few hundred MB.
- `@remotion/google-fonts` (network font fetch).
- Python 3.11 with `assemblyai`, `openai` and `anthropic`. WhisperX (PyTorch, 2–3 GB) is optional.
- Setup is macOS-first (`brew`, `.venv/bin/python`, bash `render.sh`).
- No postinstall scripts seen.

### Security

- **Paid APIs by default:**
  - Transcription needs `ASSEMBLYAI_API_KEY` or `OPENAI_API_KEY`, which uploads the audio.
  - Optional `ANTHROPIC_API_KEY` and `PEXELS_API_KEY`.
- **High prompt-injection and behaviour risk in the skill text:**
  - The skill file hard-codes a specific MCP server tool id for a paid image generator ("Higgsfield gpt_image_2 … per global memory rule").
  - It contains channel-specific rewrites, such as auto-replacing "cloud" with "claude".
  - It tells the agent to WebSearch for official product screenshots and `curl -L` them. That is a copyright risk with no licence check.
  - It uses `source.unsplash.com` direct downloads.
  - `render.sh` lazily fetches brand logos from Wikipedia at render time (trademark risk, plus network calls during render).
  - Intake uses AskUserQuestion, so it is interactive-only.

### Compatibility

- Poor: Remotion, bash and macOS, interactive intake, paid transcription.
- Concepts port fine.

### Cost

Not $0 by default.

### Reusable knowledge (knowledge only)

- **`MOTION-STYLE.md`:**
  - "Do not turn the script into animated captions".
  - Each narration segment gets a motion plan: message, visual concept, composition, primary entrance, secondary motion, exit or transformation, connection to the next.
  - A visual event every 0.5–1.5 s, but not everything moving.
  - Overlapping animations.
  - Asymmetric layouts, rotated across 8 named layout systems. Never the same layout twice in a row.
  - 3–6 meaningful layers per scene.
  - Object continuity: a line becomes a graph, a card becomes the background.
  - Transitions of 150–500 ms.
  - Exits faster than entrances.
  - Concept-to-visual mappings for growth, decline and process.
- **Plan-lint ideas** (from `video-edit`):
  - Every beat needs a `reason` and a `speech_anchor`. The anchor is snapped to word timings with 0.10 s lead and 0.60 s tail.
  - Per-kind required fields; lint errors otherwise, because a missing field renders blank.
  - At most 4 beats in any 12 s window.
  - Any beat at most 5 s (warn above 5 s, error above 8 s).
  - Close gaps under 0.5 s so the speaker never flickers through.
  - In talking-head shorts, the first visual lands at 1.5–3.5 s.
  - Its own team rejected the numbered "01/02/03" list card as cheap.
- **Conflict:** it encourages tiny monospace labels, coordinates and brackets as decoration. HyperFrames bans exactly these as generated tells. **Resolve in favour of HyperFrames** unless the label carries real information.
- Its quote under 15 words:
  > "DO NOT TURN THE SCRIPT INTO ANIMATED CAPTIONS."

### Verdict

**REFERENCE** (knowledge only). Reject the code and the skill files as installable artifacts because of the paid defaults, personal-config leakage and macOS/Remotion coupling.

---

## 6. Synthesis for `wr-professional-video-director`

### Failure modes and fixes

| Our failure | Fix (source) |
|---|---|
| Repeated text cards, icons, checklists | BANNED list plus tells (hyperframes `spec.md` and `story.md` §8); "shapes of information" pick a picture per line (hyperframes explainer); layout rotation with no repeat twice in a row (claude-video-skills, media-production-skills); one technique as hero once (shotcraft P4) |
| No real software demo | Real-UI rule plus capture kit plus scripted browser recording plus synthetic cursor and zoom levels (hyperframes `types/launch.md`, shotcraft stage 4, media-production-skills `footage.md` §9); keyframe-interval re-encode (hyperframes) |
| Empty composition | Hero at least 40% of the frame; never a small window on an empty canvas; 3–6 meaningful layers; worlds entered through objects; captured product at 1.6–2x |
| Slow pacing | Shorts: shots of 1–2 s, a new beat every 2–4 s, a visual event every 0.5–1.5 s, about 19 words per scene; reveal on the spoken word; never pad the voiceover with idle drift. **Conflict:** shotcraft's "default one notch slower" comes from 16:9 promos. Keep its holds (brand mark at least 1 s, read-time 0.5 s + 0.3 s/word) but not its overall slowness |

### Contract additions (provider-neutral JSON)

**Top level of the bundle**

- `spec`: goal, look numbers, motion eases, banned list, QA frames.
- `assets[]`: the licence manifest. Fields:
  - `id`, `kind`, `source`, `page_url`, `author`;
  - `license`, `license_url`, `attribution_required`;
  - `sha256`, `retrieved_at`;
  - `usage_scope`;
  - `owner_approval_needed` (true for BY-SA, people or logos).
- `sfx_cues[]`: `{t, src, gain, cause}`.
- `qa`:
  - `motion_assertions`;
  - `required_frames`;
  - loudness targets;
  - text minimum px;
  - safe zone.

**Per-beat fields**

- `visual_concept`, `shot_recipe`, `hero_move`, `layout_id`.
- `speech_anchor`.
- `reveal_on_word[]`.
- `media_ref` (an asset id).
- `capture` (url, state, selector, zoom target).
- `transition_in.cause`.

### Pipeline-safe rules

- Never prompt interactively.
- Run local-only: `HYPERFRAMES_NO_TELEMETRY=1`, `--local-only`, vendored GSAP and fonts.
- Pin the CLI version.
- Run one render at a time.
- Hand the critic only the spec and the sheets.

### Open items

1. Confirm the CLI flags and lint rules we plan to use with the installed 0.9.102 `--help` and lint output. The reference texts are already confirmed identical or near-identical at the `v0.9.102` tag.
2. Fully line-review broll-fetcher at `c800c762` before vendoring it.
3. Any further shotcraft reading should use upstream `Vincentwei1021/video-shotcraft@4f563b92`, not the stale fork. The individual shot cards were not read.
4. Not read, as out of scope or too large:
   - the external `Leonxlnx/cinetic` and `earshot` audio skills that media-production-skills depends on;
   - claude-video-skills `video-edit-longform/SKILL.md` (143 KB) and `EXECUTION.md`.
