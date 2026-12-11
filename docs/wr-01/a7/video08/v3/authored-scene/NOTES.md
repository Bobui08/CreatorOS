# NOTES V3: How I Stop My AI Agents From Looping: 3 Hard Limits (49.30 s, 1080x1920)

Files: `index.html` (DOM/SVG + `render(t)`, `VideoScene.define` called once), `style.css`, `sfx.json` (14 cues), `PLAN.md`.
Final state: `check_page` passes (safety, numbers; SFX passes in the preview). The last render's proof probe measured
a-code visible for 16.4 s (longest run 6.4 s) in b2, b3, b4 and b5, and a-tests for 7.8 s in one run in b6. Both were at
full opacity and 1064-1080 px wide. Built from V2: its helpers, proof-window technique (the img box is the visible crop),
ring/clamp builders and the approval mechanism are reused. Every beat was re-timed to the new narration and re-composed.

## What each beat shows
- **b1 hook (0-3.0).** Frame 0 is fully drawn: a coral ring with RETRY · AGAIN type and a coral X "STEP FAILED" in the
  centre. A comet laps the ring 3.5 times, faster each lap. Each pass over the top is one more retry: the X flashes and a
  coral ripple leaves the ring, while the camera creeps in and starts to shake. At 0.95 s a lime clamp slams shut on the
  top of the ring. The comet dies, a flash and shockwave go off, and STOPPED slams in, fully landed by about 1.2 s. At
  1.8-2.3 s two dashed clamp slots appear on the ring with 1/2/3 badges, so the three limits are seen, not said. The
  camera then dives into clamp 1.
- **b2 budget (3.0-11.5).** Match cut: clamp 1 becomes a giant lime "1", and LIMIT / CALL / BUDGET wipe in. The camera
  pushes through the title into the real line 93, which is shown whole with its file name. "PerDigest" is underlined on
  "per exact input". The camera then pushes to `maxCallsPerDigest: 1` on "one call" and pans to `maxRepairs: 1` on
  "one repair", with each token boxed and about 42 px tall on screen. Under the code, the budget lanes fill on the same
  words: PER EXACT INPUT, AT MOST / 1 CALL (MAX) / + 1 REPAIR (MAX). Then a coral "retry" chip hits a lime wall and
  THEN STOP lands. The camera pulls back to the whole line.
- **b3 skip (11.5-17.8).** The same lanes transform. The code exits, LIVE CALLS lands, lane 1 gets a LIVE chip, and lane
  2 drains and is struck through: NO AUTO REPAIR. A whip pan cuts to a provider world. The camera is tight on Provider A
  (a cloud). A request pulse hits it and it goes coral with a cross: QUOTA HIT. The pulse hops over A to B (SKIP, B
  lights "next provider") as the camera pulls out to show both. A dashed retry arrow back to A is struck: NEVER
  RETRIED. Below, the real lines 1629/1658 rise. The camera pushes to `'QUOTA'` (boxed coral) on the hit, then pans to
  `failedOver.has(a.id)) continue;` (boxed lime) on the skip.
- **b4 timer (17.8-27.3).** A stopwatch dial rises with LIMIT 2 / HARD TIMER inside, and its lime ring arms on "Limit
  two". Inside, CLAUDE CLI CALL / running shows while the ring slowly runs down. 180 slams in with SECONDS and PER CLAUDE
  CLI CALL; there is no count, and the ring refills to full. BY DEFAULT pops on "by default". On "Time's up?" the ring
  drains lime to amber to coral, TIME'S UP slams in, and the dial blows out toward camera. The real proc.ts lines 83-87
  drop in, with `timedOut = true;` and `killTree(child.pid);` boxed coral. Below, a process tree (claude CLI + 3
  children) dies node by node and a KILLED stamp lands.
- **b5 approval (27.3-35.8).** LIMIT 3 / SINGLE-USE APPROVAL. An approval ticket (single-use, this exact input) floats in
  during "Limit three", goes into the padlock, and the lock opens: APPROVED ONCE. The LIVE CALL button runs once and the
  ticket comes back stamped USED. The real line 154 drops in at the top. The used ticket tries again and bounces off:
  REUSE REFUSED, a REFUSED stamp, `if (used >= 1)` boxed lime and the 'approval is single-use and was already consumed'
  message boxed coral. The button dies: NEVER STARTS, with a slashed play icon.
- **b6 tests (35.8-44.3).** Only the real vitest summary is shown (Test Files 3 passed (3) / Tests 5 passed | 31 skipped
  (36)). It rises in 3D at 2x, tagged RUN ON MY PC, and "Tests 5 passed" is boxed on "five". The camera pans to
  "31 skipped (36)". Three dashed chips wait below and tick on "these limits": BUDGET / TIMER / APPROVAL. The window
  lifts, "3 passed (3)" is boxed on "pass", and the chips pulse. An amber caveat card follows: MODEL REPLIES IN THESE
  TESTS / SCRIPTED / NOT LIVE (underlined). Durations, test names, IDs and hashes are never on screen.
- **b7 close (44.3-49.3).** Pull out to the hook's loop, now still. Three lime clamps snap on exactly on "Budget",
  "timer", "approval" (44.6 / 45.05 / 45.5), each with a shockwave, while the checklist ticks in sync: Call budget per
  exact input / Hard timer per Claude CLI call / Single-use approval. The full list holds to 46.45. On the question the
  ring lifts, the ticks flip one by one to amber "?", the clamps turn into dashed empty slots, and IS YOUR AGENT /
  MISSING ONE? lands. This does not repeat the caption word for word. The "?" boxes pulse in turn through the last
  second.

## V2 review defects, all addressed
1. Sag after the hook: there is no setup section any more. Limit 1 starts at 3.0 s through a match cut from the hook's clamp.
2. Vitest log wall: only the summary crop is shown, with no durations and no scrolling log.
3. Three-file code wall: each file appears only inside its own limit.
4. Precision: the budget shows "PER EXACT INPUT, AT MOST" with MAX badges, live calls get NO AUTO REPAIR on screen, and
   the proc.ts crop now includes line 83 with `killTree` boxed.
5. Rushed takeaway: the ticks are synced to the words and held, and the end question is not the caption verbatim.
- Smaller fixes: STOPPED is done by about 1.2 s, "REUSE REFUSED" replaces "REUSED: REFUSED", the dial is never shown
  empty, SFX are down to 14 cues, and each beat uses a different composition (hero numeral, lane transform + provider
  world, dial, lock, terminal push-in, ring).

## Honest score: 8 / 10
Why: the hook is visual-first and lands on time. One metaphor (a coral loop clamped by lime limits) carries the piece
and bookends it. Every proof moment is the real line, large and boxed on the spoken word with a purposeful camera (push,
pan, pull), and is never a long static read. Each limit is a mechanism a non-coder gets. The facts stay exact (at most,
no auto repair, 180 by default, scripted not live). Transitions are clean hand-offs, not muddy cross-fades.

## Still weak
- No true 3D. Depth comes from CSS 3D entrances, a faint perspective floor, glows, bokeh and shadows, so it reads 2.5D.
- The explainer vocabulary (lanes, chips, cards, ticket, button) is still UI-like in places, especially b6's chip row
  and caveat card.
- When the code is shown whole it is about 31-37 px. That is the limit for these long lines across 1080 px. It is only
  bigger (about 42 px) during the push-ins.
- b5 keeps V2's kicker + headline header, which is the one remaining template-like title.
- Word timings inside a beat are estimated from the caption chunk boundaries, not word-level timestamps, so a slam may
  land a little off its word.
- I did not hear the mix. SFX are tied to visual events and spaced at least 1.9 s apart, but their loudness under the
  voice is unverified.
