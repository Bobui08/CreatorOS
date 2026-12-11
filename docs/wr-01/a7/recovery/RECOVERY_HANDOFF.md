# WR-01.A7 Systemic Creative Recovery: consolidated handoff

- **Owner GO:** `docs/wr-01/a7/recovery/OWNER_GO_SYSTEMIC_RECOVERY.txt`.
- **Work done:** started in the ken@ session (stopped by its weekly limit) and finished in the harry@ session on 2026-12-11.
- **Scope:** code only. There were no model calls, no authoring session, no upload, no commit and no push. EXTRA_COST = $0.
- **Preserved:** VIDEO08 V4 is kept as the historical benchmark, and its files were not touched. There is no V5 and no A8.

## Status flags
| Flag | Value |
|---|---|
| CR-01 … CR-08, CR-10 | DONE (code, tests, mutants) |
| CR-09 new topic | PREPARED: candidate request validated locally; blocked on one owner capture (below) |
| Independent review | DONE: 1 Critical + 4 Important found, all fixed with tests and mutants (below) |
| Final full regression | PASS: tsc (root + dashboard), lint 10 rules/166 files, vitest 861/861 (79 files), Playwright e2e 42/42 |
| New-topic MP4 | NONE (no live authoring session was approved or run) |
| CREATIVE_TARGET_MET | NO (not measurable without a new rendered video) |
| HUMAN_PLAYBACK | PENDING_OWNER (never set automatically) |
| AUDIO_PERCEPTUAL_QA | NOT_RUN (no capability; owner listening is the gate) |
| LIVE_PUBLISHING_ENABLED | false |
| EXTRA_COST | $0 |

## Confirmed systemic root causes (from V1–V4 and the code)
1. **One wrapper for every scene.** Professional Mode drew a fixed brand row, a fixed caption band and a mandatory kicker. The TASK told the agent to keep its picture out of the band. Every beat therefore became label + object + caption, and the lower frame stayed empty. This was a code constraint, not the model's taste.
2. **Narrative.** The SCRIPT pack had no audience-first structure for content that is not a list. VIDEO08 became "three limits" read out in order.
3. **No evidence tiers.** Every named artefact was treated as something to show. Engineering receipts ended up on screen as proof walls.
4. **Code proof at 28–30 px.** Long source lines were scaled to fit the frame, so a phone could not read them. Wrapping was left to the agent.
5. **Caption chunking ignored meaning.** A chunk boundary could split a qualifier from its noun ("never retried | for that input"). The gate also read captions across beat borders, which produced false positives.
6. **"Audio QA" was only ffmpeg.** Loudness numbers were reported next to creative scores. Nothing said that nobody had listened.
7. **The cut gate measured pixels only.** A row cut for under 0.6 s passed. The V4 code scroll at 10.4–10.8 s showed code for less time than anyone can read it, and nothing checked glyph clipping, highlight boxes or text collisions.
8. **Nothing measured layout repetition** across the whole video.
9. **Operations.**
   - A 429 usage-limit stop was reported as a generic `AUTHORING_ERROR`.
   - The shared subscription quota was not stated. One limit window serves the interactive session, the subagents and the headless author.
   - Found in the review, details under "Independent review":
     - the digest did not pin `@wr/contracts`;
     - a quota stop threw away a scene the agent had already written;
     - a page could hide WR's overlay, including the AI-ASSISTED tag.

## CR status and source changes
| CR | What changed | Main files | Tests |
|---|---|---|---|
| CR-01 adaptive composition | The fixed brand row, caption band and kicker are gone; the whole 1080×1920 frame belongs to the page. **Per-beat `scene/presentation.json`** sets caption style (box/plate/bare), position, width, size (40–64 px), alignment and emphasis, plus the brand corner (or none) and the AI-tag corner. The required zone is computed from the platform overlays (x 120–888, ≤ 780 below y 840, y 288–1248; see `evidence/safe-zones/SAFE_ZONES.md`). A caption may not cover the brand mark or AI tag of its beat. WR resets the page's body margin (it left an 8 px black edge). Standard Mode is unchanged. | `native-composition.ts`, `safe-zones.ts` (new), `authoring.ts` TASK | `native-composition.test.ts` |
| CR-02 narrative | New pinned pack file `mode-story.md` (problem → consequence → action → transformation → result → takeaway; illustrative scenarios marked as such; nothing invented). It is loaded for AUDIENCE_FIRST briefs. | `director-pack.ts`, pack | `scene-inputs.test.ts` |
| CR-03 evidence tiers | Brief artefact `tier`: AUDIENCE_PROOF / SUPPORTING / INTERNAL. INTERNAL is refused on screen and is never offered to the script agent as copyable text. AUDIENCE_PROOF is required on the page and is measured. | contracts `production.ts`, `scene-inputs.ts`, service | `scene-inputs.test.ts`, integration |
| CR-04 mobile proof capture | `code-capture.ts`: one statement at 36–56 px (default 40), faithful wrapping with file and line provenance, marks that never repeat or clip text, and a fidelity check of the rows and of the rendered HTML. The workspace gets a ready `captures/<beat>-<n>.html` for every code shot. Ambiguous source lines (found twice) are refused. | `code-capture.ts` (new), `authoring.ts` | `code-capture.test.ts` |
| CR-05 semantic captions | The chunker keeps bound phrases together. The gate runs per narration line (`captionSemanticProblemsByLine`), which removes the cross-beat false positive. | `scene-compiler.ts`, `native-composition.ts` | `scene-compiler.test.ts` |
| CR-06 audio QA split | `audioQa()` returns tech (loudness, peaks, SILENCE > 1.5 s, voice timing) and perceptual. Perceptual is always NOT_RUN with gate OWNER_LISTENING. See `CR06_AUDIO_CAPABILITY.md`. | `qa.ts`, service | `production.test.ts` |
| CR-07 transition/proof integrity | Proof probe `wr.proof-probe/2` measures page text on every sample. It flags: a clipped meaning while the text is still; still cuts ≥ 0.4 s; transition cuts ≥ 0.6 s; flash (never held still and whole for 1.2 s); collisions with other text; covered text; type under 30 px on screen (scale included); text outside the zone; unmeasurable clips or masks. | `proof-probe.ts` | `proof-probe.test.ts` (unit + real Chromium page) |
| CR-08 visual diversity | Review extracts a 2 fps 18×32 layout strip. Four guidelines (WARN only, never a pass of the video): repeated layout runs, distinct layouts, use of the lower frame, scale variety. V4 calibration: lower frame WARN 0.57, the rest PASS. See `CR08_VISUAL_DIVERSITY.md`. | `creative-qa.ts`, `engine-lumreels.ts` | `visual-diversity.test.ts` |
| CR-09 new topic | See "New-topic candidate". | `new-topic/` | schema + dry runs |
| CR-10 operations | `AuthorReceipt.quota` (HTTP 429 or a limit message) produces the `AUTHORING_QUOTA` reason: no retry, no other provider, approval spent. A quota stop that left a scene is used like a turns/time checkpoint and is re-checked by every gate. `moduleClosure` pins `@wr/*` packages (24 files). See `CR10_OPERATIONS.md`. | `authoring.ts`, service | `a7-authoring.test.ts`, `authoring.test.ts` |

## Before / after visuals
- **Before:** `visuals/before-v4-code-scroll-10.3-10.8s.jpg`. V4's code card scrolls past in 0.4 s: small type, never readable.
- **After:** `visuals/after-cr01-cr04-adaptive-frame.png`. It was rendered offline in Chromium with the pinned engine runtime, by the same assembly code the pipeline uses (script: `visuals/cr01-demo.ts.txt`). It shows:
  - a full-frame subject (ring, lower half);
  - the caption placed by the page at the top, bare style, without a band;
  - a 40 px code capture with file and line provenance and the `+` marked;
  - the brand mark moved to the bottom-left and the AI tag at the top-right.
  - All composition checks returned PASS.
- Both pictures are demonstrations of the mechanism, not frames of a new video.

## Independent review (fresh reviewer, code only, read-only)
| # | Severity | Finding | Fix | Mutant |
|---|---|---|---|---|
| 1 | Critical | A page could switch off WR's overlay (AI tag, captions, brand): `Object.freeze(VideoScene)` in `<head>` made WR's wrapper fail silently, and `[id^=wr]` CSS escaped the static check | WR's overlay script throws if the runtime was locked; the static check refuses locking calls, selectors on wr- ids and classes, and shadow DOM; **the probe measures the overlay on every sample** (missing, AI tag hidden or covered, caption hidden ≥ 0.4 s, caption outside the zone or on a corner mark). Real-page test: a structural selector (`#root > div:last-child{opacity:0}`) and a disguised freeze are both caught. | R01–R05, R14 |
| 2 | Important | A doubled or reversed highlight could print code twice | indices deduplicated, marks sorted and merged; the HTML is checked to render the row text exactly | R10 |
| 3 | Important | The caption zone check assumed two lines | the runtime overlay measurement checks the real caption box against the zone and the corner marks | R05 |
| 4 | Important | Proof-text probe failed open (non-inset clip, mask, covered, small via scale, outside zone; AUDIENCE_PROOF code not required) | all of these now fail closed; required code proof must be held still and whole ≥ 1.2 s | R06–R09 |
| 5 | Important | Approval digest missed `@wr/contracts` | closure resolves `@wr/*` packages | R12 |
| 6–11 | Minor | INTERNAL code reached the script agent; a quota stop discarded a scene; unstable line keys; ambiguous line numbers; `wrapLine` with cols ≤ 0 | all fixed (R11, R13, R15); keys now use the capture's line number | |
| 8, 11 | Minor (kept) | Standard Mode does not run the semantic caption gate; audio tech PASS when silence was not measured | recorded as limitations | |

## Mutation testing
- **Recovery mutants:** 19/19 killed. See `MUTANTS.json`; M19 survived once and was killed after a TASK contract test was added.
- **Review-fix mutants:** 15/15 killed (R01–R15), see `MUTANTS_REVIEW.json`.

## Regression (final, after every fix; log `REGRESSION_FINAL.log`)
- `npx tsc -p tsconfig.json`: OK. `npx tsc -p apps/dashboard/tsconfig.json`: OK.
- `node scripts/lint.mjs`: OK (10 rules, 166 files).
- `npx vitest run`: 79 files, **861/861 passed**.
- `npx playwright test -c tests/e2e/playwright.config.ts`: **42/42 passed** (desktop + mobile).
- An earlier full run, before the review fixes, had 2 failures. One was an outdated expectation that did not list the new CR-01/CR-05 checks; it was updated. The other was the mobile "create a second channel" e2e, which passed when its spec was rerun on its own (9/9) and in the final run. That one is timing flakiness in the serial e2e, not a code defect.

## New-topic candidate (CR-09)
- **Slot a7-05:** "Read This Before You Monetize a Free AI Voice", from approved plan v2 `auth-8mwfrxdynzcq`.
  - It is not VIDEO08, not Built With Code and not CSV.
  - The real demo is local Kokoro narration ($0).
- **Alternate:** a7-04.
- **Request:** `new-topic/request-a7-05-free-voice.json`.
  - Schema OK; registered in the sim data only.
  - The agent-plan and author-plan dry runs passed.
- **Blocker:** the stored ElevenLabs Terms capture shows only the top of the page, not section (i). It is now INTERNAL. The audience proof `a-terms-i` needs a new owner capture. The Kokoro card capture is AUDIENCE_PROOF but stays UNKNOWN until the owner attests it.
- **Digests:** the DRAFT digests recorded earlier (`eea7f44b…`, `e4693401…`) are **void**. The review fixes changed pinned modules, and the capture will change the request. Fresh digests are issued only after the capture.

## Exact remaining approvals (in order; none are requested by this handoff)
1. **Owner action (free, no model call):**
   - Screenshot section (i) of the ElevenLabs Terms page.
   - Register it with a rights receipt.
   - Attest the Kokoro card receipt.
2. **SCRIPT:** one single-use approval for the claude-code-cli SCRIPT call on the final request, with the digest computed after step 1.
3. **Authoring:** one single-use approval for one Professional authoring session (claude-opus-5-5, effort max, 60 min, 120 turns), with the digest computed after step 2.
   - Run it in a fresh 5-hour window, with no other Claude session or subagent active. The quota is shared.
4. **Owner review:** full playback with sound (HUMAN_PLAYBACK), then an independent creative review against the ≥ 8/10 target.

## Honest limitations
- The new topic has no MP4, so the ≥ 8/10 creative target is not demonstrated. CREATIVE_TARGET_MET = NO.
- The safe-zone numbers come from public, unofficial overlay measurements. No platform publishes official ones (see SAFE_ZONES.md).
- The visual-diversity guidelines and the overlay and text probes measure geometry, not taste. They warn or block defects; they cannot grade creativity.
- Perceptual audio is NOT_RUN. No local or free capability can listen; owner listening is the gate.
- Standard Mode keeps its old caption gate (Professional Mode only for CR-05).
- Text drawn on canvas, in SVG or as pictures of text is not measured as proof text. The TASK requires WR's HTML captures for code proof.
- V4 frames were not re-rendered. The "before" image is the stored V4 QA frame.
