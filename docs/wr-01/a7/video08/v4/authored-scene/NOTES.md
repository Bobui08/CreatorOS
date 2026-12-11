# NOTES V4: How I Stop My AI Agents From Looping: 3 Hard Limits (47.40 s, 1080x1920)

Files: `index.html` (DOM/SVG/canvas, one `render(t)`, `VideoScene.define` once), `style.css`, `sfx.json` (22 cues, each on
a visible event), `PLAN.md`. `check_page` passes (safety, numbers); the preview's SFX check passes. Proof probe (last
render): a-code visible 15.2 s (longest run 10 s) in b2-b5, up to 1043 px wide, opacity 1; a-tests visible 7.8 s in one
run in b6 (from 34.8 s), up to 1047 px wide. **Cut rows: none** for either picture (V3 had three cut-row failures).

## What each beat shows
- **b1 hook (0-3.0).** Frame 0 is already in motion: a coral loop CALL MODEL -> FAILED -> RETRY, a comet already
  lapping, RETRY / AGAIN type around it. Every lap is faster; identical "call" cards stream out of the centre at the
  viewer, echo ripples leave the ring, the camera creeps in and starts to shake (riser underneath). The loop runs for the
  whole line; at 2.25 s (end of "looping") a lime clamp slams shut on it (stamp), the comet bounces and dies, the ring
  drains, and particles fly off the ring to assemble LOOP STOPPED, which resolves to crisp type by 2.95 s.
- **b2 budget (3.0-11.0).** Match cut: the clamp itself stretches into a lime battery and drains away, leaving an empty
  two-cell BUDGET battery. "LIMIT 1 / CALL BUDGET" lands over it (kinetic, not a card) and then becomes the chapter
  kicker. "PER EXACT INPUT" arrives with a fingerprint, ", AT MOST" on "at most". The real line 93 drops in at the top
  (path + both rows, whole). The AGENT fires a CALL token into cell 1 on "one call" (maxCallsPerDigest: 1 boxed) and a
  REPAIR token into cell 2 on "one repair" (maxRepairs: 1 boxed); the battery is full. On "then it stops" a coral RETRY
  shoots up, a lime STOP bar slams across (thud), the retry bounces off and shatters.
- **b3 provider skip (11.0-16.2).** The kicker stays LIMIT 1 · CALL BUDGET with the subtitle WHEN A PROVIDER FAILS, so
  it is clearly part of limit 1. The code window pans down the real file from line 93 to lines 1629/1658 while sliding
  to the bottom. Split screen PROVIDER A / PROVIDER B: the input token drops into A, A turns coral with QUOTA ('QUOTA'
  and 'TRANSIENT' boxed in the code). A retry loop draws around A and a big X slams on it: NEVER RETRIED, then FOR THIS
  INPUT. On "skips it" the token hops to B (swoosh), B lights lime with a check, A reads "skipped", and
  `if (failedOver.has(a.id)) continue;` is boxed.
- **b4 hard timer (16.2-25.8).** Whip pan to a giant stopwatch that fills the frame (LIMIT 2 · HARD TIMER). HARD TIMER
  inside the dial, then CLAUDE CLI CALL / running and ON EVERY CALL; the needle starts on "timer" (tick). 180 / SECONDS
  / BY DEFAULT land on the words while the ring time-lapses to the limit, lime -> amber -> coral, alarm burst (beep).
  The camera pushes through the dial onto proc.ts 83-87 at 1.36x (path + 6 rows): timedOut = true, kill() and
  killTree(child.pid) boxed as the narration reaches "kills"; below, the PROCESS TREE dies root first (zap), the kill
  runs down the edges to every child, KILLED stamp, the nodes fall.
- **b5 single-use approval (25.8-34.6).** Tilt up into a new world. A lime APPROVAL / SINGLE-USE ticket drops in, a
  padlock and a LIVE CALL button rise under it. On "needs my okay" an OK stamp hits the ticket; on "exact input" the
  ticket's fingerprint links to the INPUT chip with a check. The lock scans the ticket, opens (click), the live call runs
  once, the ticket greys out, punched USED. Line 154 drops in at the top; the used ticket tries again, the lock flashes
  coral and throws it back: `if (used >= 1)` boxed lime, the 'approval is single-use and was already consumed' message
  boxed coral, REFUSED stamps onto the lock (stamp) and the button becomes PROCESS NEVER STARTS.
- **b6 tests (34.6-42.8).** A swipe up (b5 shoots off the top) brings in the real vitest summary, large (Test Files 3
  passed (3) / Tests 5 passed | 31 skipped (36)), under MY PROJECT'S TESTS · REAL OUTPUT. On "these limits ran in my
  project's tests" three tokens (battery, stopwatch,
  ticket = the three limits) fly up into the real output (swoosh, lime flash). A receipt then prints out of a slot under
  it: TEST RUN RECEIPT / THESE LIMITS RAN: BUDGET · TIMER · APPROVAL / RAN ON: THIS PC / 5 TESTS PASSED. On "five passed"
  the real "5 passed" is boxed and the receipt line gets a lime highlighter (success). On "scripted replies" an amber
  sticker slaps onto the same receipt: SCRIPTED REPLIES, then NOT LIVE MODEL RUNS on "not live". No test rows,
  durations, IDs or hashes appear.
- **b7 close (42.8-47.4).** Pull-out to the hook's loop, now still and dim. On "Budget", "timer", "approval" three lime
  clamps snap onto it with shockwaves (click, click, ding) while a checklist ticks: Call budget per exact input / Hard
  timer per Claude CLI call / Single-use approval. On the question the ring settles, WHICH LIMIT IS YOUR AGENT MISSING?
  wipes in and the
  ticks flip to amber "?" boxes one by one; the comet nudges against the clamps and is held.

## V3 review defects, addressed
1. Cut rows: every window is a short vertical crop of whole rows (about 1:1 for the long code rows, 1.36x for proc.ts,
   1.65x for the short summary rows); the measured probe reports no cut rows.
2. Tests section: no static card. It is a sequence (limits fly into the real output, receipt prints, highlighter,
   caveat sticker) and the frame is filled top to bottom by the end.
3. "LIMIT 1 CALL BUDGET" title card removed: the title lands over the battery that came out of the clamp, then becomes
   the kicker.
4. Repeated label + object + caption layouts reduced: hero ring, battery + tracks, split screen, macro dial + push
   through to code + tree, ticket/lock/button stack, evidence + receipt, returning ring.
5. Provider skipping is under the LIMIT 1 kicker with WHEN A PROVIDER FAILS.
6. Qualifications kept on screen: PER EXACT INPUT, AT MOST, NEVER RETRIED + FOR THIS INPUT, BY DEFAULT, SCRIPTED
   REPLIES / NOT LIVE MODEL RUNS.
7/8. Story first (problem, mechanism, proof, effect per limit); code shown only as the line that matters, boxed on the
   spoken word.

## Honest score: 8 / 10
Why: the hook makes the runaway felt before it is stopped and bookends with the payoff; each limit is a distinct physical
mechanism a non-coder gets (battery that fills, provider that is skipped, timer that kills a tree, ticket that is
refused); the evidence is real, whole and boxed on the word; the tests beat is honest and active; transitions are
motivated and never a plain dissolve (clamp-to-battery morph, code pan down the file, whip, push through the dial, tilt
up, swipe up, pull-out). Code windows push in gently while their values are spoken.

## Still weak
- The code rows are long, so whole-row crops keep the code at about 31-34 px in b2, b3 and b5 (only proc.ts and the test
  summary are large). Readable, but small on a phone; the boxes carry the eye.
- Mostly 2.5D (CSS 3D tilts, perspective floor, glows, bokeh); no true 3D.
- The chapter kicker in the top-left is a consistent device from b2 to b6, so the top of the frame repeats.
- b2's empty battery (about 4.0-6.8 s) is a calm stretch with only the title, header and a slow push moving.
- Word timings inside a beat are estimated from the caption chunks, so some hits may land a few frames off the word.
- I could not listen to the mix; SFX are spaced on visual events and kept at -10 to -20 dB.
