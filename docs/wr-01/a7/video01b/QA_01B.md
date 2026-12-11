# Benchmark 01b: QA of the first live render, self-fix and retest (A7 order steps 10-12)

- Date: 2026-12-08/09. No upload. HUMAN_PLAYBACK is not set.
- Live call: one Claude Code CLI call (claude-sonnet-5-5, Team subscription), owner-approved digest `6b5aeffa…ccac79`, input `14b6e80d…`. No second call was made.
- First master (owner data dir): `art-0yqpzxbawvgb`, sha256 `248849355064717c9194ae54f65d7dbbccdd1119410f19eb324d5172fdd2ecd3`, 47.8 s. Kept as evidence.

## 1. What the first render showed

| # | Finding | Source | Kind |
|---|---|---|---|
| 1 | TECH_QA FAIL: frozen frame 24.37-27.33 s (the frame counter finished at 1,110 and nothing moved; camera `still`) | techqa.json, freezedetect | primitive bug |
| 2 | Hook: the code panel showed 2 of the 4 lines, the second one cut ("Four lines drew this" over two lines) | frames 1.0 s, 2.8 s | primitive bug (flex shrink hid the overflow from the fit) |
| 3 | `screen_capture` zoom: focus y 0.75 at 1.6x still cut the bottom (ring and bars) | frames 11.5 s, 14.0 s | primitive bug (focus used as transform origin) |
| 4 | Length 47.8 s, over the 35-45 s brief | ffprobe | script: about 38.6 s of narration plus the minimum shot times; not fixable without changing the text |

The creative gate passed with one note (longest hold 4.5 s). Every automated check except TECH_QA passed, which again shows the checks alone do not prove quality.

## 2. Self-fix ($0, deterministic, no script text changed)

All three fixes are in `packages/production/src/scene-shots.ts`:
- **Zoom:** `ZOOM_JS` / `zoomAt` frames a zoomed picture around its focus point, clamped so the picture always fills the frame.
- **Still camera:** `STILL_DRIFT` 1.03 gives the `still` camera a slow 3% push, so a finished animation is not a frozen frame.
- **Hero code panel:** it never shrinks. With a caption band, stage children are `flex:none`, so overflow is measured and scaled by the fit, never clipped. A hero with a word under it gets a shorter canvas (`HERO_CODE_TEXT_H`, floor 270 px; the ring is still at least 240 px across).

Checks:
- tests: 739 passed;
- typecheck and lint: OK;
- mutants M375-M378: new, KILLED; M358, M359, M369: rerun, KILLED; integrity OK.

The director pack and prompt were not touched, so the owner's SCRIPT input (and its accepted bundle) stays the same.

## 3. Retest ($0 replay)

`.tmp/a7-01b/rerender.ts` replays the exact recorded bundle:
- no model call; it reads the owner run's `bundle.json` and never edits it;
- scratch data dir, real LumReels renderer.

| Check | Result |
|---|---|
| Master | `6fc1f6edcfa3b72cc81abdcf68ac3c9d4385375ffffa466ec0716f2b08f84112`, 47.7 s (FIXTURE replay, not the owner's master) |
| TECH_QA | PASS, no findings (the freeze is gone) |
| CONTENT_QA | automated checks passed; HUMAN_PLAYBACK_REQUIRED |
| Hook | all four code lines visible; ring and bars drawn |
| Zoom | the bottom of the picture now shows at focus 0.75 |

## 4. Independent content review (A5): NEEDS_FIX

Every number matches a brief fact. The code shown is verbatim `heroes.js` lines 9-15. The forbidden list is respected.

Open issues, ranked by the reviewer and checked by the agent:
1. **Length 47.7 s > 45 s.** About 9 s has no voice: b3 (two screen_capture shots, each kept at least 2.5 s) and b8.
2. **Crops at the agent's zoom choices.** 1.6x on "Ring and bars" cuts the ring on the left and the fifth bar on the right. 1.3x cuts the inner heading. The pack says "Zoom crops edges", but the agent still chose 1.6.
3. **Run attribution.** b5 says "A 37 second Short is 1,110 frames…". The fact describes an earlier test run (p1-T1552), and this video is 47.7 s. The narration drops "of these shots", so viewers may read the numbers as this video's.

Secondary:
- the AI-script and synthetic-voice disclosure comes only at 32-39 s;
- the on-screen source labels are cut at 40 characters;
- cross-fade ghosting shows on contact-sheet frames that fall in a transition;
- the captured frame looks much like the live hero, so it proves little;
- the lower third of the frame is empty.

Issues 1-3 need script text or shot choices to change. The NATIVE_AGENT rule allows timing-only changes to an agent bundle, so the agent does not edit the text. The owner decides:
- **A.** One new approved call with a tightened brief: planned length 40-42 s, the earlier-run wording in the fact, zoom 1.2 or less, earlier disclosure. New input and a new digest; $0 extra on the subscription.
- **B.** Accept this script. Rebuild the owner master with the fixes at $0, without `--agents`; SCRIPT reuses the accepted bundle. Then play it back.

## 5. Option A: the owner chose one new call (2026-12-09)

The owner picked "A: gọi lại 1 lần" and then wrote "Bạn cứ tự làm đi nhé đừng có hỏi lại tôi nữa". The agent ran that one call itself. The `--note` quotes both messages.

Brief changes, all in `request-video01b2.json`:
- 38-42 s in total, 6-7 beats, at most 85 spoken words;
- the 37 s, 1,110 frames and stage numbers are labelled "an earlier test render (not this video)";
- short source labels (40 characters or fewer);
- show the AI-script and synthetic-voice disclosure by 10 s;
- zoom 1.0-1.1 on the frame;
- a new forbidden phrase.

Pack: `primitive-screen_capture.md` now says "zoom 1-1.2 to keep the whole frame; more crops edges" (new pin `2a33f4af…`).

| Item | Value |
|---|---|
| Request | `a7-01-video01b2` (`request-video01b2.json` sha256 `ec48a526…`) |
| Input | sha256 `9dc53173a50f53376ad31a4f221f2fdeb0d04de746f77a451a70991a21a8e2c1`, 23,337 chars, pack `869c6543fdd1` |
| Digest | `a998bb4758774643bfd789b80a8a769130d4d70aea1071e6540c364f2e326cba` |
| Environment | `.tmp/a7-01b/clean-env.sh`: basic OS variables only, like the owner's PowerShell |

Why the clean environment: the agent session has `ANTHROPIC_BASE_URL` set, and the gate refused it, as designed. The agent never read that variable or any API key.

**Result: TRANSIENT, no bundle.**
- The CLI ran 62.8 s and stopped with `error_max_turns` ("Reached maximum number of turns (2)").
- Usage: 10,747 output tokens; list price $0.18 (Team subscription; not billed per call).
- Receipt: `.tmp/a7-data/artifacts/_agent-receipts/2026-12-08T17-52-13-821Z-1592.json`.
- The approval is spent. The request waits at SCRIPT (WAITING_AGENT).
- The ledger allows one LIVE call per input per provider, so this input will not be called again.
- The agent did not make a second call: only one was approved.

Probable cause: with `--max-turns 2`, a single failed schema validation inside the CLI call ends the call. The output is not returned on that error, so the exact rule it broke is unknown.

## 6. Fix for the next call ($0, no call)

- `CLAUDE_CLI_MAX_TURNS = 4`: the structured answer plus up to two in-call schema retries. Still one process and one approval; spend is capped by `--max-budget-usd`.
- Test: the argv carries `--max-turns 4`. Mutant M379 KILLED.
- Checks: 739 tests, typecheck and lint OK. Mutants M169 and M372-M379 KILLED; integrity OK.

New request `a7-01-video01b3`:
- the same brief as b2 except the request id in one fact source;
- `request-video01b3.json` sha256 `e1c1f083…`;
- status CREATED, not held.

| Item | Value |
|---|---|
| Input | sha256 `af2c577ce2db7ae3cd02dc7877f8ac64bdbecf38424517970e17af6b6ecb369f`, 23,337 chars |
| **Digest to approve** | `2f10ba28d01f44fd2f8d9758244f95475231647810d805df4fc208cbd765fb45` (claude-sonnet-5-5, Team, max-turns 4) |
| Gate without approval | only "no owner approval for this exact command" |

No call has been made for b3.

## 7. Fallback master for playback (option B, $0)

So the owner has something to watch, the first 01b script was rebuilt with the fixes:
- `redo STORYBOARD`, then `cancel` the blocked run (a state change only; nothing deleted), then `start --run` without `--agents`;
- SCRIPT was reused (`NATIVE_AGENT:claude-code-cli`), with no call.

| Item | Value |
|---|---|
| Master | `art-wtr9kxna4xf2` v3, sha256 `6662747e54e4a899f5f5bd6361f58a7c1317e14a36edc16509a7212b08a94ed4`, 47.7 s |
| File | `.tmp/a7-data/artifacts/wr01/work-rewired/_production/a7-01-video01b/render/attempt-1-prun-fnj0c9qinen0/out/master.mp4` |
| TECH_QA | PASS |
| CONTENT_QA | HUMAN_PLAYBACK_REQUIRED |
| Release | HUMAN_PLAYBACK_PENDING |

The script issues from section 4 remain:
- 47.7 s long;
- the 1.6x crop;
- the "37 second Short" wording.

The failed master `art-0yqpzxbawvgb` (v2) is kept.

## 8. b3: the owner-approved call worked (2026-12-09)

| Item | Value |
|---|---|
| Call | digest `2f10ba28…fb45`, claude-sonnet-5-5, OK in 46.2 s, 6,877 output tokens, list price $0.13 (Team plan; no extra bill) |
| Receipt | `.tmp/a7-data/artifacts/_agent-receipts/2026-12-09T01-27-54-892Z-39932.json` |
| Script | 7 beats, 78 spoken words; disclosure on screen 7.5-10 s and spoken at 3-9 s |
| Master | `art-6xt8wvhdeemt` v4, sha256 `1488dd7ee93a1e4815867a4129ee58ba3acb2fc59adb299fcccae69cd6a0c44f`, 39.2 s, 1080x1920 30 fps, -14.0 LUFS |
| QA | TECH_QA PASS; CONTENT_QA HUMAN_PLAYBACK_REQUIRED; release HUMAN_PLAYBACK_PENDING |

The script fixes the b1 issues:
- 39.2 s, inside the 35-45 s band;
- the render frame is shown whole;
- every number from the earlier test sits under an "Earlier test" heading;
- the disclosure lands by 10 s.

### Own QA (contact sheet of every second, frames, loudness)
- One defect, in the primitive: the chart labels read "624frames" and "486frames". Fix: `uj()` in `scene-shots.ts` adds a space before a word unit, but none before % or a degree sign.
  - Test added; 740 tests.
  - Mutant M380 KILLED.
  - $0 replay retest `.tmp/a7-01b/retest-2026-12-09T013733`: master sha `145ca7f0…`, TECH_QA PASS, the labels read "624 frames".
- Typecheck and lint OK.
- One failing test is unrelated: `tests/integration/publishing-a5-interfaces.test.ts`, CLI parity. Its fixture schedule date `2026-12-08T23:00Z` is now in the past (SCHEDULE_IN_PAST). The test uses the real clock, so it is a time bomb, not a regression. Not edited.

### Independent reviewer (A5): NEEDS_FIX, no blockers
Valid findings:
- **Major.** The heading "Earlier render, 2.5 s" can read as a render time, close to the forbidden "renders in seconds".
- The spoken line "Rendered twice, 624…" does not repeat "earlier test"; only the heading does.
- "render took 154" has no unit.
- "The rest: encoder noise" simplifies "differed only by encoder noise".
- Small source lines (22-26 px).
- Cards hold 4-6 s.

Corrected by me:
- The "caption 1 s before the voice" finding came from the pre-retime times I gave the reviewer. The scene's `audio.json` puts the voice at 13.55 s, the same moment as the caption, so there is no sync defect.
- The "3 s silence" at 12-13.5 s is a 1.6 s voice gap, with music under the real render frame.

The heading and wording findings are script text. NATIVE_AGENT text is never edited by code, so fixing them needs a new call.

### b4 prepared ($0, no call)
`request-video01b4.json` (sha256 `cb0d797d…`) is b3 with tighter fact wording:
- say "that earlier test" in the spoken line;
- every number keeps its unit;
- the render heading may not hold a bare time;
- two new forbidden items.

| Item | Value |
|---|---|
| Input | sha256 `55baae4915d317d2ba50bce6bfac63f98c711582bbe18252874d71eb5b3822d8`, 23,665 chars |
| **Digest to approve** | `2a92c5f44abcb2513dd59a2878046a6ad6180c263b211a8704b93ea5693e7bcb` |
| Gate without approval | only "no owner approval for this exact command" |

## 9. Owner review of b3 (ChatGPT, 2026-12-09) and the B4 preparation

Owner verdict on b3:

| Check | Verdict |
|---|---|
| TECHNICAL_QA | PASS_WITH_LIMITATIONS |
| CREATIVE_QA | NEEDS_IMPROVEMENT (6/10) |
| PUBLIC_RELEASE_READY | NO |

b3 is kept as a technical benchmark, not approved for public release. B4 is conditional: a real hero, a story for US viewers and full factual fixes. The old B4 digest is not to be used.

### "624frames" in the reviewed master
It is the pre-fix artefact.
- The master `1488dd7e…` was written at 08:27:38 (+07). The `uj()` fix was saved at 08:30:16.
- That master's scene has no `uj`; the replay retest's scene has it and shows "624 frames".

### Regression: A5 interfaces test
- `runCli(argv, io, opts)` takes `opts.clock` for tests only. No flag or env var can set it; the binary never does.
- The test pins `FakeClock('2026-12-08T12:00Z')` and asserts that the CLI used it (`createdAt`).
- The SCHEDULE_IN_PAST guard is unchanged.
- Mutant M385 KILLED.

### Hero: `code_swarm` (EXTEND of the reviewed hero file, $0, no install)
LumReels survey (read-only):
- GSAP 3.15.1 is vendored, core only, with no plugins.
- Three.js r187 is vendored, core only.
- WebGL runs through SwiftShader on the CPU.
- There are no reusable HTML compositions, only written specs.

Three.js is deferred. WR scenes are one inlined page, and an async module build is the race the lint already waives (`gsap_timeline_registered_before_async_build`). So the new hero extends the existing canvas hero file instead.

**What `code_swarm` draws:**
- 2,400 points in real 3D form a torus knot (p 2, q 3) at frame 0.
- Visual depth: perspective, depth of field, additive glow, a bloom halo, background dust and motion streaks.
- The camera orbits the knot.
- At 1.6 s the points burst and re-form as the word (5x7 dot font).
- It is fitted like a viewBox: the knot is fitted over all orbit angles and the word separately.
- It is deterministic: seeded random only, no clock.

**The composition is five code lines** at the top of `heroes.js`. A code_view of the hashed file shows them verbatim, so the code on screen is the code that runs.

**Supporting changes:**
- Scene: a taller canvas, and a swoosh when the word re-forms.
- Pack:
  - new `hero-code_swarm.md`, listed first for Format F;
  - `primitive-hero.md` names the new id;
  - `core.md` now says 35-45 s (A6), not 35-50 s.

**Tests and checks:**
- 4 new tests: composition lines, frame 0 already formed, fill, determinism, word shape, never frozen, compile and sfx.
- Mutants M381-M384 KILLED.
- 744 tests, typecheck and lint OK.

**$0 render check:** a FIXTURE bundle (hand-made, never the owner's master) went through real LumReels.
- Run: `.tmp/a7-01b/herocheck-2026-12-09T022130`.
- Output: 30.9 s, 1080x1920, 30 fps, 927 frames, TECH_QA PASS.
- Stage times: storyboard 65.3 s, render 226.8 s.
- The first check showed the knot using about 70% of the canvas, which led to the viewBox fit.
- A real frame at 0.5 s was captured as `a-render`:
  - sha256 `805afa0c…`;
  - receipt `rc-01b4-render`, GENERATED_ORIGINAL, CLEARED.
- The new heroes.js got receipt `rc-01b4-code` (GENERATED_ORIGINAL, CLEARED).
- I added both receipts to the owner data dir.

### Brief B4 (`request-video01b4-r3.json`, sha256 `e8f2db67…`)
- **Story** for US creators: the swarm result first, then its five lines with the AI disclosure, a real render frame, two practical benefits (edit a number and re-render; exact letters), one honest limit, and the swarm payoff with a follow CTA.
- **Limits:** 38-44 s, 6-7 beats, at most 90 spoken words.
- **Facts:** every number carries its unit, source and test date (2026-12-09 test render, never "this video").
- **Removed:** frame matching, encoder noise, the old 2.5 s frame and the old stage times.
- **Forbidden list:** keeps all earlier items and adds:
  - "made without AI";
  - "any frame-matching or encoder-noise claim";
  - "a time or count shown without its unit";
  - "a heading time that reads as how long a render took";
  - "presenting the test render's numbers as this video's".
- **Request history:**
  - `a7-01-video01b4` (old digest) is CANCELLED, and its digest is dead anyway: the pack changed, and it now computes as `fcc3bb98…`.
  - `-r2` is CANCELLED: its input was 24,338 chars, over the 24,000 cap.

| Item | Value |
|---|---|
| Request | `a7-01-video01b4-r3`, CREATED, not held |
| Input | sha256 `236c64ca792f237f5d5b0d8c69833d151329a22f1dae8f6206d9b9dd0e6ac21e`, 23,903 chars |
| **Digest to approve** | `0d0f54662e17d43a27339b0cee45ce5a0105af9cf0f03eb3e97c5d68f8aa8f6f` (claude-sonnet-5-5, max-turns 4) |
| Gate without approval | only "no owner approval for this exact command" |

`heroes.js` and the director pack are frozen until the B4 call: any change would change this digest.

**Still open, checked after the B4 render:**
- text clipping;
- mobile readability (source lines are about 22-26 px);
- caption integrity;
- motion in long card holds;
- narration overlap;
- the audio stems themselves.

**Not done:** frame layout. Content stops at about y 1300, above the 1460 px safe line. This is a creative-profile band change and needs an owner profile revision.

## 10. B4 (r3) call: script OK, blocked by the creative gate; preview QA; r4 prepared (2026-12-09)

### The call
- Digest `0d0f5466…`, OK in 61.7 s, 10,311 output tokens, list price $0.19 (Team plan).
- Receipt: `_agent-receipts/2026-12-09T02-48-05-303Z-41776.json`.
- Script: 41 s, 7 beats, uses the code_swarm hero at the open and the close.

STORYBOARD is **BLOCKED**: `CREATIVE_GATE: max_same_type_run=3 (<= 2)`. b5 has two icon_scene shots and b6 opens with a third. `core.md` tells the agent "never one shot type three times running", so the gate was right.
- The threshold is not lowered.
- Agent text and shots are never edited for the master.
- No master was made.
- The r3 run is now CANCELLED (state only).

### $0 preview (FIXTURE, never the master)
The same bundle with **one** shot changed (b6 shot 0: icon_scene to kinetic) went through real LumReels.
- Run: `.tmp/a7-01b/b4preview-2026-12-09T031630`.
- Output: 38.5 s; gate PASS; TECH_QA PASS; -14.0 LUFS.
- Voice lines never overlap; gaps between lines are 1.1-1.6 s.

What the preview showed:
1. The hook works: the 3D knot at frame 0 bursts into CODE by 2 s.
2. **Accuracy (my brief's fault):** "This animation is five lines of code" overclaims. The five lines set the composition up; `heroSwarm` (54 lines) plus the font and helpers draw it.
3. The disclosure is on screen at 4-7 s ("Who made what" receipt card).
4. **Weak second half (19-35 s):** text and icon cards (kinetic x3, icon_scene x2), and "change a number" is said but never shown.
5. The `a-render` crop cut the "DRAWN BY CODE" heading at its top edge.
6. Still open (layout): source lines are about 22 px, and the bottom 35% of the frame is empty.

### r4 (`request-video01b4-r4.json`, sha256 `5d4d4e19…`): one call fixes all of the above
**Accuracy:**
- `f-swarm`: "five lines set it up; about 55 more reviewed lines draw it".
- New forbidden phrase: "the animation is five lines of code".

**A shown benefit, `a-change` (BEFORE_AFTER):**
- The swarm as shipped (`q: 3`) beside the same code with one number changed (`q: 5`), each labelled with its code line.
- Captured locally by `scripts/a7-frame-capture.ts` from `.tmp/a7-01b/ba/index.html` (Playwright Chromium, 0 network requests).
- sha256 `4e7bdc6b…`.
- The receipt `receipt-rc-01b4-change.json` is UNKNOWN from the capture tool, so **the owner adds it** (owner attestation). The agent input is identical with or without it (checked), so the digest below holds; ASSETS checks the receipt.

**Clean render frame:** `a-render` re-captured from the same test render without the heading (crop 1080x720 at y 395), sha256 `462faa9c…`, receipt `rc-01b4r4-render` (own render, CLEARED).

**Variety, as a self-check in the brief:**
- no shot type 3 times running across beats;
- at most 2 kinetic shots;
- pictures after 10 s (code, capture, before/after, counter), not text cards;
- new forbidden item "one shot type three times running".

**Removed:** `f-text` and `f-engine`, to stay under the input cap; less licence talk, as the owner asked.

| Item | Value |
|---|---|
| Request | `a7-01-video01b4-r4`, CREATED, not held |
| Input | sha256 `5467b9ee479a85d1e88d0a936326aa741c3d3f04eda9c3e727e71b34c00ecd23`, 23,756 chars |
| **Digest to approve** | `aa8cf1f0d3ab932318dd1bb91616d73a42774f0ba522b114e0c14698d2138f13` |
| Gate without approval | only "no owner approval for this exact command" |

## 11. B4 r4 result (2026-12-09): REVIEW_READY; independent review NEEDS_IMPROVEMENT

### The call
- Digest `aa8cf1f0…`, owner-approved.
- Receipt `_agent-receipts/2026-12-09T03-34-45-443Z-9928.json`: OK, 56.4 s, 8,140 output tokens, list price $0.12.
- Script: 7 beats, 39 s.
- The creative gate passed with notes (`max_subject_hold`, `camera_variety`).

### One code fix, rebuilt at $0
The first master (v5, `a17e00e0…`) had two shots' text on top of each other during fade and zoom transitions, for example "0.0 seconds" over "Honest limits" at 26.5 s.

Fix in `scene-shots.ts`:
- A fade or zoom now goes through the background. The outgoing shot is fully gone by 40% of the transition, and only then does the incoming one start.
- Test in `p1-primitives.test.ts`.
- Mutants M386 and M387 are KILLED.

The rebuild reused SCRIPT (SKIPPED, same input digest; no new model call, and the receipt count did not change). Frames across all fades and zooms were checked and are clean.

| Item | Value |
|---|---|
| **Master (v7)** | `_production/a7-01-video01b4-r4/render/attempt-1-prun-egvwzpox7cbd/out/master.mp4` |
| sha256 | `b5407737c48fcedd537070b114985aebb86f6e0e86668af8c25fb4c356680214` |
| Duration, loudness | 37.5 s, -14.0 LUFS |
| Narration | 7 lines, no overlap, gaps 0.5-2.2 s |
| TECH_QA | PASS |
| CONTENT_QA | HUMAN_PLAYBACK_REQUIRED (not self-granted) |
| Checks | typecheck OK, lint OK, 745/745 tests |

### What improved over b3
- Real 3D hero at frame 0.
- The five real code lines.
- A real render frame.
- A demonstrated benefit: the q 3 vs q 5 before/after, the same code with one number changed.
- The honest-limits card.
- The disclosure is on screen at about 7-10 s.
- Accurate "five lines set it up".

### Independent reviewer (subagent; files only)
**Verdict: NEEDS_IMPROVEMENT.** Scores: creative 6, factual 6, readability 6.

**Needs new script text (agent output; not edited):**
1. The b3 heading "Test render, 0.5 s" can read as a render time. It is meant as the frame position, and the brief forbids headings like this. The agent broke the rule; the gate does not catch it.
2. "No AI model runs during rendering" is true for the frames (f-offline), but the narration itself is an AI voice (Kokoro). Safer wording: "No AI model draws the frames". The AI disclosure is only on screen for about 3 s and is never spoken.

**Layout or render code only (no new call):**
3. Show the context of 226.8 s on screen (a 30.9 s, 1080x1920 test Short, 2026-12-09). Stop the counter from changing during the fade-in.
4. The before/after labels are about 16-18 px at 1080 wide, too small for a phone. The panel should use the full width. The q 5 knot could be drawn live, not as a still image.
5. Keep a disclosure tag on screen for the whole video. Add an "about 55 more lines draw it" sub-line under the code. Make the end CTA large; the last ~2 s have no caption.

Also: 22-33 s is still mostly text cards, and the payoff repeats the hook.

### Status
- B4 is the best benchmark so far: TECHNICAL PASS, with HUMAN_PLAYBACK pending with the owner.
- It is **not a public release candidate** until items 1 and 2 are fixed, and those need new script text.
- Per the owner directive, no B5 round is opened just for this (superseded 2026-12-10: the owner then approved one B5 call for the private upload test, `video01b/QA_01B.md` §13). Items 3-5 and the pack rules (heading time, a spoken disclosure) are recorded for the next video.

## 12. Owner decision on B4 V7 (2026-12-09, after the ChatGPT independent review)

ChatGPT checked the master on its own: sha256 `b5407737…0214`, 37.5 s, 1080x1920, 30 fps, 1,125 frames, -14.0 LUFS, -1.4 dBTP, and a full decode PASS.

Creative scores:

| Video | Score |
|---|---|
| Benchmark 01 | 4.5 |
| B3 | 6 |
| B4 | 6.5 |
| Kokoro V2 | 7.4 |

**Decision:**
- TECHNICAL_BENCHMARK = ACCEPTED: B4 is the best technical benchmark.
- CREATIVE_QA = NEEDS_IMPROVEMENT.
- PUBLIC_RELEASE_READY = NO.
- No B5 model call (superseded 2026-12-10: the owner then approved one B5 call for the private upload test, `video01b/QA_01B.md` §13). No upload of B4.
- Benchmark 01 is not optimised further.

**Improvements recorded:**
- actual hero particle animation;
- actual source code;
- before/after parameter demo;
- brand consistency;
- shorter duration;
- progress on native scene authoring.

**What happens next:** The reviewer findings stand. The 10 remaining issues go into the reusable production standards: the director pack `standards.md`, plus checks in code where a check can be honest. See CAPABILITY_MATRIX and the A7 acceptance matrix.

## 13. B5 (2026-12-10): one owner-approved call for the private upload test

**Owner approval (chat, 2026-12-10):** "Allow 1 call", for the video of the private upload test before Saturday.

**Brief** `request-video01b5.json` (slot `a7-01-w3-s01`, plan v2), built from r4 with the fixes the B4 reviews asked for:
- the AI disclosure is spoken; "No AI model draws the frames" replaces the unscoped render claim;
- 226.8 s only beside its context (a separate 30.9 s test Short);
- "about 55 more lines draw it" under the five lines;
- a large follow CTA held to the last frame; the payoff must not repeat the hook; 34-40 s, 6 beats;
- `a-change5`: the before/after re-captured with labels at 36 px and the code line at 30 px (were 22/26 px), sha256 `49cb5ebe…27ae`, receipt `rc-01b5-change` (capture tool status UNKNOWN, so the owner attests it).

**Code (no new call):** shot scenes with narration keep an on-screen `AI-ASSISTED` tag under the wordmark for the whole video (`scene-shots.ts`; test in `p1-primitives.test.ts`; mutant M458 KILLED).

| Item | Value |
|---|---|
| Request | `a7-01-video01b5` |
| Input | sha256 `189179e88db6c9af7a5cf04d220ba4b3779b50d61c4b2ea2d12d90012360dce6`, 23,947 chars |
| Approved digest | `4025abb9934d80a67e3dafa14f51ce6c511819afbf80c26dffb13db1d4ad7d1e` (claude-sonnet-5-5) |
| Call | OK, 67.2 s, 9,633 output tokens, list price $0.16 (Team plan), one receipt |
| Script | 38.5 s, 6 beats; wording gate: no problems; every code line on screen exists in `heroes.js` |

Voice lines:
1. "No AI model drew these frames. Claude drafted the script, and the voice is synthetic."
2. "Five lines set it up. About 55 more reviewed lines draw it."
3. "Change one number, q 3 to q 5, and the knot changes."
4. "A 30.9 second test Short took 226.8 seconds to render here."
5. "The catch: a person writes and reviews the code. It draws shapes and text, not photoreal footage."
6. "Follow Work Rewired for more honest tests."

STORYBOARD waited for the owner's receipt `rc-01b5-change` (correct: the agent never clears its own capture).

### 13.1 Render (2026-12-10, no new model call; agent receipts stayed at 7)

- Owner added receipt `rc-01b5-change` (CLEARED, OWNER_ATTESTATION).
- `production retry` then stopped at the creative gate: `swarm_word_time` 3.5 s < 3.6 s. **Cause was ours:** the pack note `hero-code_swarm.md` told the model "3.5 s or more" while the gate needs 3.6 s; the model followed the pack. Fixes:
  - the pack note now says 3.6 s (pin updated; word cap kept);
  - the shot compiler moves the boundary after a code_swarm hero later, only when the next shot of the beat keeps its own minimum, and records it in `lineage.timing.shotRetimed` (B5: b1 3.5 → 3.6 s). The gate threshold is unchanged. Test in `p1-primitives.test.ts`; mutants M459 and M460 KILLED.
- Second retry: every stage SUCCEEDED. Creative gate PASS. TECH_QA PASS, no findings (-14.0 LUFS, -1.3 dBTP). CONTENT_QA: HUMAN_PLAYBACK_REQUIRED. Rights pending: none.

| Master | Value |
|---|---|
| File | `.tmp\a7-data\artifacts\wr01\work-rewired\_production\a7-01-video01b5\render\attempt-1-prun-knq8bagmeme6\out\master.mp4` |
| sha256 | `478ac075892ad362787117b48077ca6dd594993685ef30e2bc061f522a59abcd` |
| Artifact id | `art-wo2flfltia4n` |
| Format | 1080x1920, 30 fps, 37.0 s, 15,711,685 bytes |

### 13.2 Independent review (fresh subagent, read-only)

TECHNICAL PASS (minor). HONESTY: needs fixes for public; acceptable for a private test. CREATIVE_QUALITY 6/10. PRIVATE_UPLOAD_TEST_OK: yes, after the owner settles item 2. PUBLIC_RELEASE_READY: **no**.

Main problems (timestamps in the master):
1. 19.2-23.6 s: the caption "A 30.9 second test Short took 226.8" leaves the unit to the next caption (number without unit, forbidden by the brief).
2. **26.9-29.5 s: the narration says "a person writes and reviews the code". That is not true: the agent (Claude Code) wrote `heroes.js`.** The error is in the brief fact `f-limits`, which the agent wrote; the script model only repeated it. B5 must never be made public with this line.
3. 26-29.5 s: the "Reviewed by a person" code card shows `code_to_motion` lines, not code that draws this knot.
4. 3.6-7 s: the heading "Frame at 0.5 s" is still a frame position written like a time.
5. Others: before/after 68% width and only 3 s; 16-29.5 s are cards in a row (slide-deck feel); counters animate under a heading that already shows the value; the end reuses the hook's particle device with no payoff line; small sha/source text; wipe transitions overlap text for 2-3 frames.

B4 findings: fixed: unscoped "no AI", spoken disclosure, 226.8 s context, AI tag for the whole video, large CTA. Partly fixed: frame-time heading, label size, payoff. Not fixed: before/after width, counter fade, card run.

**Disposition (agent):** B5 is fit only as a PRIVATE pipeline test (one private upload, never public). Public release: NO. HUMAN_PLAYBACK is the owner's.
