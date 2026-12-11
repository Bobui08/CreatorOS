# WR-01.A7 Professional Mode (native LumReels composition)

Date: 2026-12-10.
- **No model call.** EXTRA_COST = $0.
- No new dependency. No upload. Owner DB untouched: the test run used the sim copy `.tmp/a7-data-sim`.
- Profile rev 4 was **not** applied.
- Nothing is committed.

## 1. What changed and why

The root-cause audit (`CREATIVE_ROOT_CAUSE_NATIVE_A7.md`) found where the quality was lost: in the schema and compiler (C + D), not the model or the renderer. The scene compiler turns every shot into a fixed card template.

Professional Mode lets the creative agent write the frames as **one native LumReels page**, under the engine's own AUTHORING contract (HTML/CSS/SVG, GSAP, Three core, `render(t)`). WR keeps everything that makes a production trustworthy around that page:

| Responsibility | Standard Mode (unchanged) | Professional Mode |
|---|---|---|
| Who draws the frames | Scene compiler: fixed shot templates | The agent's page (`bundle.composition.html`) |
| Timing | Measured TTS (audio-first) | **Same.** The compiler still runs underneath for the measured voice and the captions; the page reads beat windows from `window.WR.beats` |
| Captions, brand, AI tag | Compiler | **WR's own reviewed overlay**, injected around the page (the agent may not draw them) |
| Facts | Typed `factIds` | Every number written as visible text must appear in a brief fact or the narration (`composition_numbers`) |
| Pictures | Hashed artefacts with CLEARED receipts | **Same resolver.** The page can only name `WR.media[id].src`, which exists only for checked artefacts |
| Security | Engine jail, CSP, offline Chromium | **Same**, plus a WR static gate before any TTS (`composition_safety`) |
| SFX | Compiler shot cues | Cues tied to beats (`{beatId, at, name}`), placed on the **measured** beat starts |
| Gates after | VALIDATE, RENDER, TECH_QA, CONTENT_QA (human playback) | **Same stages, same code** |

The compiler stays the default (Standard) and the fallback. A bundle without a composition always takes the compiler path.

## 2. Integration (smallest change; reuse first)

**Reused as is**
- The queue stages.
- The audio-first TTS measurement.
- `compileScene` timing and captions.
- `resolveSceneInputs` (pictures and receipts).
- The engine adapter, VALIDATE, RENDER, TECH_QA, the post-render review and the human playback gate.
- LumReels itself is untouched.

**Extended**

| File | Change |
|---|---|
| `packages/contracts/src/production.ts` | `CompositionSchema` (html ≤ 64k chars, ≤ 40 SFX over LumReels' own synthesized names); `bundle.composition` (optional, own cap, beat ids checked); `brief.production: STANDARD \| PROFESSIONAL` |
| `packages/service/src/production-service.ts` (STORYBOARD) | When the bundle has a composition: compile for timing → check the page **before TTS** → measure the voice → assemble the page → run the full gate on the final scene. Stage detail records `renderPath: PROFESSIONAL_NATIVE \| STANDARD_COMPILER`. |
| `packages/production/src/creative-qa.ts` | On native frames, the gate drops the shot-plan rules (card share, same-type runs, words per shot). It keeps the native checks, honest wording and caption readability. |
| Agent call | A PROFESSIONAL brief gets the `native-composition.md` pack note (pinned) and a larger output cap. The answer holds the bundle plus its page; the bundle part keeps its own 24k cap. |

**Built (one file)**

`packages/production/src/native-composition.ts`:
- the static safety gate;
- the number check;
- the assembly (WR data block, reviewed overlay, measured SFX, lineage with hashes of the page, the data and the overlay).

## 3. Security of the page

**Refused before any TTS**
- URLs, and any network API.
- Dynamic or generated code.
- Workers.
- Clocks, timers or unseeded randomness (`render(t)` must be pure; use `VideoScene.rng`).
- Storage, iframes, objects and forms.
- `document.write`, `navigator` and `postMessage`.
- Reserved `wr-` ids.
- Writing to `WR` or to the runtime.
- Any file outside the engine's `lib/` and this request's checked pictures.

**Then the engine's own layer applies:** `LUMREELS_JAIL`, CSP, Chromium with no network, the font allowlist, and `FONT_SMALL`.

**Tests:** `packages/production/test/native-composition.test.ts` (24) and `tests/integration/a7-professional-mode.test.ts` (4).

**Mutants:** M468-M475, 8/8 KILLED (`evidence/mutation-pro/`).

## 4. Production run (same task and assets as VIDEO_06)

Request `a7-07-pro` ran in the sim copy (`.tmp/a7-data-sim`); the owner DB was not touched. The same Opus bundle as VIDEO_06 was reused **verbatim**: title, beats, narration, captions, assets, `direction`. Its own SHA is `8f493302`. The only addition is `composition` (html + 38 SFX).

**Provenance**
- Source `DEV_AGENT_AUTHORED`: the page was written by the agent in this session (Claude Code, Opus 5.5), not by a production model call.
- `docs/wr-01/a7/video07/composition.html`: sha256 `7f4edaf0b4b2290b46d56e5416c29ee2508f1cbbe6979a962fb0370c4090e642`.
- `request-video07.json`: sha256 `fc0c79021bb6662fe541c7e9b0d038d9dad4b27c55c7e1d2af269dd5fda5be5a`.

**Pipeline result: all 9 stages SUCCEEDED in one pass.**

| Stage | Result |
|---|---|
| STORYBOARD | `renderPath PROFESSIONAL_NATIVE`. TTS measured (am_michael, Kokoro, offline guard). 36.3 s, 3 beats retimed. Native gate: safety PASS, numbers PASS, sfx PASS, honest wording PASS, captions PASS. |
| VALIDATE | OK. 3 engine findings; 1 waived by the existing rule (`hf:gsap_timeline_registered_before_async_build`). |
| RENDER | `looks` quality, 244.6 s, offline guard ENFORCED. |
| TECH_QA | **PASS**, no findings. |
| CONTENT_QA | `HUMAN_PLAYBACK_REQUIRED`. Automated checks passed; a human must watch it. |
| Release | `HUMAN_PLAYBACK_PENDING`. Not release-ready; nothing published. |

**Master**
- sha256 `72088c0f78340f87e56f57386c292415bb457fb4b5bb419485c108113953f602`
- 36.3 s, 1080x1920, H.264 + AAC, 33,435,665 bytes
- −14.0 LUFS, −1.1 dBTP
- Review copy: `.tmp/a7-pro/professional-video07.mp4`

**What the frames show** (all on the measured voice)

| Beat | Frames |
|---|---|
| Hook | The chart is on screen at frame 0; each label turns into its CSV row. |
| Setup | The camera pulls back to the sheet; rows type in; a "made-up sample data" stamp lands; each value flies along a curve into its own bar. |
| Edit | The camera pushes in on B4; the cursor clicks, deletes 6 and types 2; Enter; "Rebuild page" is clicked; a scan line passes; the Email bar drops with a ghost of the old length and a −4 h tag; the other five bars get a check. |
| Template | The camera cranes down to the pipeline (file → template → one bar per row). Then the **real capture a-chart-b** fills the frame (REAL OUTPUT, "No AI drawing", credit "Recorded on this PC"). |
| Rule | Two tokens (numbers in a CSV, chart in a template) feed an edit → rebuild → chart loop; "Rebuild ~~redraw~~". |
| Close | The final chart with three checks, then the CTA. |

**Iterations (bounded)**
- One authored pass, two preview fix passes, then one production run.
- The gate itself caught 3 kinds of false positives during authoring (`#0` keys, `rgba(...)` inside strings, `\u2019` escapes). The number check was tightened to ignore code and character escapes; every fix has a test.

**Confounders vs VIDEO_06**
- Same task, data, voice, narration and captures.
- The frames were written by this session's agent with full knowledge of the root-cause audit. A production Opus call writing its own page **has not been tested**; that needs one approved call.
- Rev 4 is set in the sim copy from the earlier trial. Native mode uses only its brand colours; WR's overlay fixes the caption band at 1400-1570.

## 5. Not done / needs the owner

- **Human playback** (CONTENT_QA) and an independent creative review of this master.
- **One live PROFESSIONAL agent call** to see whether the model can write such a page itself. It would use the same `--claude-model` gate, the same clean env and the larger output cap. Each call needs its own exact approval. Not run.
- **Real spreadsheet footage**: none. The sheet is drawn by the page and labelled as sample data; the real proof is the template's own captures.
- No upload, no publish, no B6, no A8. Nothing committed.

## 6. Regression

| Check | Result |
|---|---|
| typecheck | OK |
| lint | OK (10 rules, 161 files) |
| vitest | **791/791** (74 files; +28 new) |
| e2e | **42/42** (6.3 min) |
| mutants M468-M475 (final code) | **8/8 KILLED**, integrity OK |

## 7. Prepared: one live PROFESSIONAL Opus call (not run; needs exact approval)

**Request.** `a7-07-opus` in the sim copy (`.tmp/a7-data-sim`), from `docs/wr-01/a7/video07/request-video07-opus.json`.
- It is the VIDEO_06 brief, facts and captures, plus `production: PROFESSIONAL`, with no creative attached. The SCRIPT stage therefore asks Opus for the bundle **and** the page.
- The owner DB is not used.

**Dry run ($0, no call)**

| Item | Value |
|---|---|
| Model | `claude-opus-5-5`, CLI default effort |
| Input | 22,322 chars (cap 24,000), sha256 `18ec3504…3373` |
| Director pack | `a9d6e875…d3d0`, 11 files including `native-composition.md`; creative profile rev 4 (already set in the sim copy) |
| Timeout | 540 s (the VIDEO_06 Opus call took 151 s for 17,381 output tokens; a page adds about 12-15k tokens) |
| Output cap | `CLAUDE_CODE_MAX_OUTPUT_TOKENS=64000`, passed only to the child |
| List-price stop | `--max-budget-usd 4`. The team subscription is not billed per call, so EXTRA_COST = $0. |
| **Approval digest** | `3e87008551a0dabd2f19817055741232e679ccda5a36c5a75ffacec79030229f` |

The digest binds the exe and its hash, the argv, the input hash, the timeout and the output cap. Any change needs a new digest.

**Fixes made before asking** (a failed call would spend the approval)
- The CLI stdout capture was 64,000 chars. A page plus bundle inside the JSON envelope (escaped, sometimes twice) would have been cut to INVALID_OUTPUT. It is now 400,000; a test sends a ~170k envelope through.
- The timeout was fixed at 180 s. It is now an owner flag, 60-600 s, bound in the digest.
- There was no output cap control. There is now an owner flag, 8,000-128,000 tokens, bound in the digest. The child gets only that one extra variable; a test checks it.
- If Opus returns no page, the video still renders with the compiler, but STORYBOARD records `professionalFallback`. It is never hidden.

**What can still go wrong** (approval spent, no retry)
- The answer may fail the schema, or the page may fail `composition_safety`/`composition_numbers`. Either blocks before TTS.
- The call may time out or hit a limit (TRANSIENT).
- The video renders but is weak.

Each outcome is recorded and reported as is. Agent text is never edited and thresholds are never lowered.

## 8. Result: the one approved PROFESSIONAL Opus call (2026-12-10)

**Approval.** The owner wrote "Allow 1 Opus call". Digest `3e870085…229f`, single use, now consumed. Run in the sim copy from 07:08:15Z to 07:20:37Z.

**The call**
- Outcome OK in 301.7 s.
- Usage: 33,417 output tokens, 15,525 cache-creation tokens, list price $0.79 (team subscription, not billed per call).
- No timeout, no output-cap stop, and nothing cut by the capture cap.

**Pipeline**

| Stage | Result |
|---|---|
| SCRIPT | `NATIVE_AGENT:claude-code-cli`. 7 beats. The page is 9,018 chars with 8 SFX. |
| STORYBOARD | `renderPath PROFESSIONAL_NATIVE`. Every native gate PASS: safety, numbers, sfx, honest wording; captions 17.9 cps, min 1.06 s. |
| RENDER, TECH_QA | TECH_QA PASS with no findings. |
| CONTENT_QA | Human playback required. |

**Master**
- sha256 `554867bf07f37289c752d0c4da87ea4a00679b2ccd63d1a811ab43d9abe87f4d`
- 38.4 s, −13.9 LUFS, −1.2 dBTP
- Review copy: `.tmp/a7-pro/opus-video07.mp4`, contact sheet `.tmp/a7-pro/opus-sheet.png`

**Honest read (dev agent; the owner's playback decides)**
- The model **can** write a safe, valid native page in one call, and the whole Professional path works end to end with no hand edits.
- The page is far simpler than the hand-authored `composition.html`:
  - 9k chars against 38k;
  - one flat layout reused across beats (CSV panel on top, white bar chart below);
  - no camera, depth or layers; GSAP loaded but barely used;
  - no canvas, SVG or Three.
- ~~It did not use the real captures~~ **CORRECTION (same day):** that claim was wrong. It came from a text search for `WR.media` that the page's own code spelled differently. The proof probe (section 9) measured the rendered page:
  - `a-chart-a` was on screen 10.2 s, up to 1080 px wide, in beats b3-b5;
  - `a-chart-b` was on screen 4.4 s.
  - The "template page" panels are the real captures.
- Result: clearer and more honest than VIDEO_06, but not the professional quality target.

**Likely causes**, from the evidence (not tested further, because no new call was made):
1. The pack note is 199 words of rules with no worked example. The model received no example of the quality expected.
2. One answer must hold both the bundle and the page. The page got about a third of the output.
3. (Withdrawn: the captures were shown; see the correction above.)

**Candidate next steps** (each needs its own decision; none started)
- **(a) Deterministic, $0.** A native gate rule: every capture artefact the bundle names must be drawn through `WR.media` on screen.
- **(b) Two-step authoring.** A second call that receives the accepted bundle, the measured beats and a short exemplar excerpt, and returns only the page. The input cap stays at 24k; this needs a new approved call.
