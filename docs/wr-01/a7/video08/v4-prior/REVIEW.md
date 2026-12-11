# V4 brief: the owner's direction, then the review of V3

`scene/` is V3's full source (index.html, style.css, sfx.json, its PLAN.md and NOTES.md). `frames/` holds sheets of its
final render: a 2 s grid, odd seconds, the hook 0-3 s at 4 fps, key frames, and 35-41 s at 2 fps. V2 scored 7.3/10 and V3
7.2/10 with fresh independent reviewers. The target is **8 or more**.

## Owner's direction for V4 (from the owner, 2026-12-11)
Creative quality has plateaued. V4 is not a small bug-fix pass. **Use V3 as a starting reference, not a mandatory visual
template. Redesign weak scenes when necessary.** Priorities:
- A stronger visual-first hook. Let the viewer FEEL the retry-loop problem before STOPPED appears.
- Meaningful visual demonstrations of call budgets, timeouts and approval gates.
- Dynamic compositions and visual progression. Fewer static title cards. Greater visual diversity.
- Better use of the entire vertical frame.
- Real proof shown clearly and only when it adds value.
- Meaningful animation, not decorative motion. Contextual SFX and professional pacing.
- A strong visual payoff.

Required fixes:
1. Resolve every cut-row finding from the measured proof gate (see below).
2. Redesign the test-summary section (V3 33.8-41.6 s). No eight-second static, half-empty slide.
3. Remove or redesign the "LIMIT 1 CALL BUDGET" title card.
4. Reduce the repeated label + object + caption layouts in the second half.
5. Present provider skipping clearly as part of the existing limit (limit 1), not as a 4th limit.
6. Keep the exact qualifications: "never retried for that input", "at most", and fixture vs live.
7. Improve the storytelling, not only typography and crops.
8. No unnecessary engineering statistics or source-code exposition.

Quality first: use the session fully. Look at real rendered previews, find weaknesses, revise and render again. Do not
force 3D or effects that do not serve the story. Keep the real visual evidence and every fact exact.

## New in WR since V3: cut text rows block the video
WR finds the text rows of each proof picture. A row that is only partly visible for 0.6 s or more is a gate failure: cut
by a crop, a pan or the frame edge. render_preview lists every cut row with its y-range in the picture, the side cut and
the seconds. V3 would have failed in three places:
- line 93 at 6.2-8.8 s;
- lines 1629/1658 at 15-17.6 s;
- the test summary at 36.2-39.2 s.
A row of the code picture is about 900 px wide at 1:1. Frame whole rows (about 1:1 or smaller) and get size from short
vertical crops, not by zooming into a slice of one row. The narration will be written again from the same facts, so the
beats and timings in wr-data.json are the truth.

Below is the independent review of V3 (all timestamps refer to V3's render).

---

# Independent review: video08 V3

Evidence: I watched the master as frames: 0-3 s at 8 fps, the whole video at 2 fps, transitions at 5-10 fps, and full-resolution 1080x1920 frames of every proof shot (5.5, 7.0, 9.5, 12.5, 15.5, 17.0, 26.0, 32.5, 36.5, 37-38.6, 40.0, 47.0 s). I also used the pre-made qa-v3 sheets, script.txt, request-video08c.json, and the three cited source files. I ran a scene-change pass: there are no hard cuts, only builds, dissolves and one whip-pan. **I did not hear the audio.** The audio section uses only the measured facts I was given, so it is provisional.

Timeline as I saw it:

| Time | Content |
|---|---|
| 0-1.0 s | Red retry ring, "STEP FAILED". |
| 1.0 s | Lime clamp lands and STOPPED slams in. |
| 1.6-2.4 s | Clamps 2 and 3. |
| 2.7-3.0 s | Push through clamp 1. |
| 3.0-4.8 s | "LIMIT 1 CALL BUDGET" title card. |
| 4.9-11.6 s | AGENT_BUDGET code with "1 CALL / +1 REPAIR / THEN STOP" bars. |
| 11.8-13.8 s | LIVE CALLS: repair struck out. |
| 13.8-18.2 s | Whip-pan to provider A (QUOTA HIT), then SKIPPED and NEVER RETRIED, with lines 1629/1658. |
| 18.2-24.3 s | Limit 2: stopwatch ring, 180 SECONDS, red "TIME'S UP". |
| 24.3-27.2 s | proc.ts 83-87 with the process tree KILLED. |
| 27.3-30.8 s | Limit 3: approval ticket and lock. |
| 30.8-33.7 s | Line 154, USED, REFUSED, NEVER STARTS. |
| 33.8-41.6 s | Test summary, "THESE TESTS CHECK" chips, "SCRIPTED / NOT LIVE". |
| 41.8-45.5 s | The locked loop returns; 3 clamps snap on as a checklist ticks. |
| 45.6-49.3 s | Clamps turn to empty dashed outlines; "IS YOUR AGENT MISSING ONE?" |

## Scores

### Hook (0-3 s): 7/10
- Strengths: it is visual-first and on-brief. Frame 0 is a red ring spinning with RETRY/AGAIN text and "STEP FAILED", with no numbers. The lime clamp drops at about 0.9 s and STOPPED hits at 1.0-1.1 s. That is clear, readable, high contrast, and it sets up the payoff. Clamps 2 and 3 at 1.6-2.1 s quietly plant "three of these". The push through clamp 1 at 2.7-3.0 s is a good, motivated transition into Limit 1.
- Weakness: the tension resolves before it builds. The loop runs for only about 1 s and the problem is solved on screen while the voice is still saying "A failing step can loop your agent" (0.15-1.96 s). The viewer never feels the loop as a threat.
- The spoken line is a flat statement with low stakes. There is no "you" moment, and no curiosity gap that pulls the viewer past 3 s.

### Storytelling (setup, proof, payoff): 7/10
- Structure: setup, then three named limits, each with its own mechanism and a code line, then the tests, then a payoff that brings back the hook loop, then a question. The payoff at 41.8-45.5 s is the best beat in the video: the locked loop returns and the checklist ticks. Turning the clamps into dashed "?" outlines at 45.6 s is a smart way to hand the question to the viewer.
- Problem 1: the failover beat (13.8-18.2 s) has no label. The "LIMIT 1 · CALL BUDGET" kicker disappears and nothing replaces it. A first-time viewer cannot tell whether "provider skipped" is part of Limit 1 or a fourth limit. It adds about 6 s of density to a script that already sits at the 110-word cap (about 2.4 words/s).
- Problem 2: the narration is jargon-heavy for "US freelancers": "per exact input", "can answer", "of the exact input". The idea comes through on screen, but not by ear.
- Problem 3: the tests arrive as one block at the end rather than proving each limit, so the "proof" act sags right before the payoff.

### Visual design and composition: 7/10
- Strengths: a consistent system. A carbon grid background, lime for "allowed", red for "blocked", off-white headings. The bold condensed display type has strong hierarchy. The code panels have file paths and line numbers and are cleanly framed.
- Weakness: compositions are top-heavy. The mid band is often empty:
  - 24.3-27 s: y≈1150-1400 is empty under the process tree.
  - 34-37.5 s: y≈800-1400 is empty under a 2-line test summary.
  - 37.5-39 s: the lower half is empty before the SCRIPTED card fills it.
- Several frames read as "a card with a caption under it".
- Edge pressure: code panels and highlight boxes touch the frame edges at x≈15 and x≈1050 (9.5 s, 17.0 s).

### Motion meaningfulness: 8/10
Most motion carries meaning:
- the clamp locks the loop (0.9 s);
- the call and repair bars fill only when spoken, and THEN STOP lands on "Then it stops" (6-10 s);
- the repair bar is struck through with "NO AUTO REPAIR" for live calls (13 s);
- an arc skips provider A to B while the "retry" path is struck out (16.5-17.5 s);
- the timer drains and turns red, then reads "TIME'S UP" (19.5-24 s);
- the tree nodes go red with x marks and KILLED (25.5-26.5 s);
- the ticket is stamped USED, the lock refuses it, and LIVE CALL becomes NEVER STARTS (30.5-33.5 s);
- the payoff clamps snap on per checklist item (42-45 s).

Weaker spots:
- The pulsing lime bar at the right of the "THEN STOP" row (5-14 s) has no clear meaning.
- The tests section (33.8-41.6 s) is mostly pop-in builds.
- The "retry" strike line is drawn offset across "re" mid-animation at 17.0 s.

### Shot diversity: 6/10
- Every scene uses the same template: a kicker top-left, a central icon or object, a caption box at y≈1400-1570, on the same grid background.
- Transitions are almost all dissolves or builds. The exceptions are the whip-pan at 13.8 s and the KILLED-to-lock morph at 27 s, which are good.
- There is no real screen capture with any texture, such as a terminal window or editor chrome.
- Framing barely varies. There are punch-ins on code at 6 s and 15 s, but no split-screen, no macro, and no change of background or scale.
- Over 49 s the sameness is noticeable from about 30 s on.

### Proof usage: 7/10
- Every code line shown matches the source exactly. I checked:
  - production-service.ts:93 `AGENT_BUDGET = { maxCallsPerDigest: 1, maxRepairs: 1 }`;
  - production-service.ts:1629 `if (failedOver.has(a.id)) continue;`;
  - production-service.ts:1658 `if (out.outcome === 'QUOTA' || ...)`;
  - agent-claude-cli.ts:154 `if (used >= 1) out.push('approval is single-use and was already consumed')`;
  - proc.ts:83-87 `kill = () => child.pid && killTree(child.pid)`, then `timedOut = true; kill();`.
- Each code panel appears only after its limit is named. Highlights pick out the meaningful token, so the code reads as evidence, not as a wall of code. That is the strongest thing in the video.
- Gap: "180 seconds by default" (21-23.5 s) has no code proof. The `defaultTimeoutMs: 180_000` line at agent-claude-cli.ts:33 is never shown, so the one number the video hammers is the one it does not prove.
- Gap: the test proof is the summary plus three designed chips ("THESE TESTS CHECK BUDGET / TIMER / APPROVAL"). The chips are an assertion, not evidence. The brief allowed one test name, and none is shown.
- Gap: several proof crops cut the highlighted lines (see Factual integrity).

### Typography / readability on a phone: 7/10
- Readable:
  - headings (about 90-110 px condensed);
  - captions (about 46 px bold on a black box, one or two lines);
  - chips (about 34 px);
  - the test summary (about 48-60 px).
- Too small:
  - at 4.9-5.8 s the full AGENT_BUDGET line is about 22-24 px, unreadable on a phone until the punch-in at about 6 s;
  - steady-state code is about 32-36 px, readable but small;
  - the approval ticket sub-lines "single-use / this exact input" are about 30 px, and tilted.
- Safe-zone risk (I did not verify against a Shorts overlay): the caption box runs from x≈60 to x≈1020 and from y≈1400 to y≈1570. Long captions ("Which limit is your agent missing?", x≈105-975) and the right-hand MAX/LIVE chips (x≈860-990) sit close to the Shorts right-side button column.

### Factual integrity: 7/10
Spoken and on-screen claims checked against brief.facts and the forbidden list:

| Claim | Time | Verdict |
|---|---|---|
| "Per exact input, at most one call plus one repair can answer. Then it stops." On screen: "PER EXACT INPUT, AT MOST / 1 CALL MAX / +1 REPAIR MAX / THEN STOP" | 3.15-11 s | OK (f-budget). "At most" is present both spoken and on screen. No total call count. |
| "Live calls get no auto repair." On screen: repair struck, "NO AUTO REPAIR" | 11.65 s | OK (f-budget) |
| "A provider hitting a quota is skipped, never retried." | 14.3-17.5 s | Mild overclaim. The fact scopes it: "never retried *for that input*". Add the scope. The 'QUOTA' token is a code outcome, not an HTTP status code, so it is acceptable. |
| "a timer on every Claude CLI call, 180 seconds by default", "The whole process tree is killed." | 17.65-26.5 s | OK (f-timeout). It avoids "every model call". 180 pops in, with no count-up. |
| "my single-use approval of the exact input. A used approval is refused. The process never starts." | 26.65-33.6 s | OK (f-approval). The "LIVE CALL" button shows the scope. |
| "five of the project's tests check these limits and pass", with summary "3 passed (3) / 5 passed / 31 skipped (36)" | 33.65-38 s | OK (f-tests). No durations, no scrolling log. The BUDGET/TIMER/APPROVAL chips go slightly beyond the fact's wording ("these limits ran in the tests"). It is acceptable, but I cannot verify the coverage per limit. |
| "Model replies there are scripted, not live." | 38.5-41 s | OK (f-fixture) |
| "Budget, timer, approval" checklist | 42.15 s | Allowed as the hook payoff; it is not a restated title. |

- I found no on-screen number that is not a fact. The numbers shown are 1, 1, 180, the line numbers 83-87/93/154/1629/1658, 3/3, 5, 31, 36, and the clamp badges 1-3.
- Nothing is forbidden: no framework names, no prices, no stats, no hashes, no "safe", no "follow".
- **Crops that cut highlighted lines** (forbidden by the brief):
  - 5.9-8.6 s: the punch-in on line 93 cuts the line on both sides ("~~const AG~~ENT_BUDGET … maxCallsPerDigest: 1,") and leaves a stray fragment glyph at the left of line 2.
  - 15.0-16.3 s: lines 1629/1658 are cut at the left ("iledOver.has…", "t.outcome").
  - 16.5-18.0 s: line 1658 is cut at the right mid-token ("|| out.c"). The 1629 highlight box touches the frame edge.
  - 37.6-38.3 s: the pan reveals "(36)" but cuts the highlighted "Tests 5 passed" line at the left ("sts 5 passed"), and "Test Files" becomes "st Files".
  - 34.0-37.5 s: "(36)" is off-frame, so the summary reads "31 skipped" with no total.
- **Text hidden under captions:** none found. Captions sit in their own empty band. The USED and REFUSED stamps cover parts of "APPROVAL", which is intentional and fine.

### Audio: 7.5/10 (provisional; not heard)
- The measured numbers are good for Shorts: -14.0 LUFS integrated, -1.5 dBTP true peak, LRA 2.5 LU (tight, suits speech), no gaps over 1 s, one voice, no overlaps.
- 14 SFX cues at -10 to -16 dB over a -22 dB "chill" bed is plausible, and their density roughly matches the on-screen hits (clamp, stamps, kill, refuse, ticks).
- Things I cannot judge without listening:
  - whether the SFX are contextual or just generic whooshes;
  - whether the cues at -10 dB fight the voice;
  - whether Kokoro am_michael sounds natural at about 2.4 words/s. That pace is fast, and with this much jargon a synthetic voice may sound rushed.

### Brand fit: 8.5/10
- It holds the palette exactly: carbon black, electric lime, off-white, with red kept for failure states.
- The tone is practical and calm in the copy. The WORK REWIRED wordmark and AI-ASSISTED disclosure are on every frame.
- The slam-stamps (STOPPED, KILLED, REFUSED) lean a little toward hype, but they are earned by what they label.

### "Does it look like PowerPoint?": 6.5/10 (10 = not at all)
- Mostly not, because objects act out the mechanism. The bars fill and get struck, the timer drains, the tree is killed, the ticket is stamped. The hook and payoff are true motion graphics.
- The slide-like stretches are:
  - the full-screen "LIMIT 1 / CALL BUDGET" type card (3.0-4.8 s);
  - the tests block (33.8-41.6 s): a summary box, then chips popping in, then a warning card appearing, all in one static layout for about 8 s;
  - the repeated kicker + object + caption template with dissolves.
- Together these give a "nicely animated deck" feel in the second half.

## Overall: 7.2/10. It does not reach 8.

It is an accurate, on-brand explainer with real, correctly cited code, a strong visual idea for the hook, and a genuinely good payoff. What holds it below 8:
- proof crops that break the brief's own crop rule in four places;
- a sagging, slide-like tests section;
- a template that makes the back half feel samey;
- an unlabeled extra beat that thickens an already dense, jargon-heavy script.

## Top 5 defects (ranked by how much they hurt)

1. **Proof crops cut highlighted lines (5.9-8.6 s, 15.0-18.0 s, 34.0-38.3 s).**
   - What's wrong: line 93 is cut on both sides, 1629/1658 are cut left and then right ("out.c"), and the highlighted "Tests 5 passed" is cut to "sts 5 passed" during the pan. "(36)" stays off-frame for 3.5 s.
   - Fix: never punch in tighter than the full highlighted line plus a margin of about 40 px. Soft-wrap long lines in the proof page, as already done at 9.5 s. Do the punch-in on the wrapped layout, and show the 1658 line only up to `'QUOTA'` plus an ellipsis, or wrap it. Lay out the test summary at a size where "Test Files 3 passed (3) / Tests 5 passed | 31 skipped (36)" fits whole, then delete the pan.
2. **The tests section is a static ~8 s slide with chip assertions instead of evidence (33.8-41.6 s).**
   - What's wrong: the frame is half empty, and three designed chips claim coverage.
   - Fix: cut it to about 5 s. Scale the summary up to fill the mid-frame. Show one real test name, which the brief allows (for example the single-use approval test), with its ✓. Fly the three hook clamps or limit icons into the chips so the proof connects to the story. Bring "SCRIPTED, NOT LIVE" in as a stamp on the same panel rather than as a new card.
3. **The unlabeled failover beat muddies the three-limit structure (13.8-18.2 s).**
   - What's wrong: the "LIMIT 1" kicker vanishes, the viewer may count a fourth limit, and "never retried" drops the fact's "for that input" scope.
   - Fix, either way: keep the "LIMIT 1 · CALL BUDGET" kicker on screen and say "…is skipped, never retried for that input". Or cut the beat entirely: that frees about 5 s and 12 words, and the time can go to the Limit 2 code proof of `defaultTimeoutMs: 180_000`.
4. **The hook resolves before it hooks (0-1.1 s).**
   - What's wrong: STOPPED lands at 1.0 s, while the problem line is still being spoken, so there is no felt threat and no curiosity gap.
   - Fix: let the loop accelerate visibly for about 1.3-1.5 s, with no counts, using a growing red trail or a ring that shakes. Land the clamp and STOPPED on the end of the line. Add a 2-3 word open loop in the voice or on screen right after, for example "Here's what stops mine." That keeps "3 hard limits" off the screen after the hook, as the brief requires.
5. **The template and transitions are the same throughout, and the title card reads as a slide (3.0-4.8 s, and 18-41 s generally).**
   - What's wrong: every scene is kicker + centered object + caption box on the same grid, mostly joined by dissolves.
   - Fix: replace the "LIMIT 1 CALL BUDGET" type card with a match-cut. Carry clamp 1 from the push-in straight into the first "1 CALL" bar and let the kicker type on over it. Vary framing at least twice in the back half: a macro push along the proc.ts `killTree` line into the tree, and a split-screen of the lock graphic beside line 154. Use one more motivated move (a whip or a morph) in place of a dissolve, at 24.3 s or 33.8 s.

Smaller items:
- The code line at 4.9-5.8 s is too small (about 22-24 px). Start the panel already scaled.
- The meaning of the pulsing lime bar in the "THEN STOP" row is unclear. Remove it or tie it to "stop".
- Check the caption box and right-hand chips against a Shorts UI overlay; shrink the caption box to x≈80-940.
- Simplify the narration for the stated audience: "Per exact input" could become "Same input, at most one call plus one repair".

## Publish as-is?

**Yes with fixes.** Nothing in it is false and nothing on the forbidden list appears, so it would not embarrass the channel. But defect 1 breaks the brief's own crop rule on the very proof that gives the video its credibility. Fixes 1-3 are cheap re-renders: proof-page layout, a kicker, and one caption line. I would not publish until at least defect 1 is fixed and the "for that input" scope is restored. Fixes 2-5 are what move it from about 7 to 8 or more.
