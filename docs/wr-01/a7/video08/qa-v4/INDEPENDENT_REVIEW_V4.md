# Independent review: video08 V4

Video: `.tmp/a7-data-sim/artifacts/wr01/work-rewired/_production/a7-13-v08h/render/attempt-1-prun-ci3pxsmrocmm/out/master.mp4` (1080x1920, 30 fps, 47.4 s).

Evidence. I watched the master as frames:
- 0-3.5 s at 8 fps;
- the whole video at 2 fps;
- the transitions at 3.2, 10.3, 12.2, 15.6, 19.9, 25.2, 34.0 and 42.0 s at 5-10 fps;
- full-resolution frames of every proof shot: 6.0, 9.0, 10.4-10.7, 15.0, 23.5, 25.0, 32.5, 33.8, 34.5, 39.0 and 41.5 s.

I checked every code line on screen against the source files and the brief (`request-video08d.json`) and the narration (`qa-v4/script.txt`, about 106 words).

**I did not hear the audio.** I only measured it with ffmpeg: -14.0 LUFS integrated, -1.1 dBTP true peak, LRA 2.3 LU, and no silence over 0.25 s at -35 dB until the 0.7 s tail. The audio score is provisional.

I fixed all V4 scores before I opened the V3 review.

## Timeline (V4)

| Time | Content |
|---|---|
| 0.0-2.2 s | Red retry ring with CALL MODEL / RETRY / FAILED pills, a white dot circling the ring, and log chips flying off it. "RETRY · AGAIN" text runs around the rim. From 0.13 s the caption reads "Three hard limits stop my agents looping." |
| 2.2-2.4 s | A lime clamp lands on the ring at the top-left. |
| 2.4-2.9 s | The ring breaks into red/lime particles, which form "LOOP / STOPPED". |
| 2.9-3.5 s | Push-in through the clamp. The caption is "Limit one: a call budget." The clamp morphs into a solid lime bar. |
| 3.6-5.5 s | The lime bar becomes an empty 2-cell "battery". A large "LIMIT 1 / CALL BUDGET" heading sits above it, with an AGENT node below. "PER EXACT INPUT" appears at 5.0 s. |
| 5.5-6.0 s | The heading shrinks into the kicker "LIMIT 1 · CALL BUDGET". The production-service.ts:93 code card drops in at the top. |
| 6.0-8.5 s | `maxCallsPerDigest: 1` and `maxRepairs: 1` are boxed. A CALL token travels up and fills "1 CALL" (7.0 s), then a REPAIR token fills "+1 REPAIR" (8.0 s). The label reads "PER EXACT INPUT, AT MOST". |
| 8.5-10.3 s | A STOP bar slides under the battery. A red RETRY token rises and bounces off STOP. The caption is "answer, then it stops." |
| 10.4-10.8 s | Transition. The code card scrolls to line 1616, rows are cut by the card, and the screen is otherwise nearly empty (see defect 1). |
| 10.8-16.0 s | Kicker "LIMIT 1 · CALL BUDGET / WHEN A PROVIDER FAILS". The INPUT pill routes to Provider A, which goes red with QUOTA (11.5 s). An X appears, then "NEVER RETRIED" (12.8 s), then the "FOR THIS INPUT" badge (13.5 s). Lines 1629/1658 sit below with 'QUOTA' and 'TRANSIENT' boxed. The input arc skips to Provider B, which shows "ready / NEXT PROVIDER" (15.0-15.5 s), and line 1629 is highlighted. |
| 16.0-16.4 s | Slide transition: a stopwatch dial pushes in from the right. |
| 16.4-17.4 s | "HARD TIMER" inside the dial. The caption is "Limit two:". |
| 17.4-20.3 s | "CLAUDE CLI CALL / running.. / ON EVERY CALL" while a lime arc sweeps. |
| 20.3-22.3 s | "180 SECONDS", then a "BY DEFAULT" badge, with the arc nearly full. |
| 22.4-22.9 s | The dial turns red: time is up. |
| 22.9-25.6 s | proc.ts 83-87 with `killTree(child.pid)`, `timedOut = true;` and `kill();` boxed. Below it, a process tree (claude CLI with 3 children) gets x marks and a "KILLED" stamp. The caption is "then the code kills the process tree." |
| 25.6-26.4 s | Fade to a nearly empty frame with the LIMIT 3 kicker and caption only. |
| 26.4-28.0 s | The "APPROVAL · SINGLE-USE" ticket drops in, with a lock and a LIVE CALL button. |
| 28.0-32.0 s | "Each live call needs my okay on its exact input". An OK stamp hits the ticket, the INPUT pill is checked, the lock opens, and LIVE CALL fills lime. |
| 32.0-34.3 s | The ticket turns grey with a "USED" stamp. agent-claude-cli.ts:154 appears at the top. The lock goes red, then "REFUSED", then "PROCESS NEVER STARTS". |
| 34.4-35.0 s | Whip up to the tests. |
| 35.0-36.0 s | The vitest summary card at the top. Budget/timer/approval icons light in turn. |
| 36.0-37.3 s | A "TEST RUN RECEIPT" prints out of a slot: "THESE LIMITS RAN: BUDGET · TIMER · APPROVAL / RAN ON: THIS PC / 5 TESTS PASSED". |
| 37.3-39.3 s | "on this PC." then "Five passed,". The "5 passed" token in the summary is boxed, and "5 TESTS PASSED" gets a lime highlight swipe. |
| 39.3-42.4 s | A "SCRIPTED REPLIES" sticker slaps on, and "NOT LIVE MODEL RUNS" is added at 41.0 s. |
| 42.4-42.8 s | Dissolve back to the dimmed loop ring. |
| 42.8-44.2 s | Three lime clamps lock onto the ring one by one while a 3-line checklist ticks. The caption is "Budget, timer, approval." |
| 44.4-47.4 s | "WHICH LIMIT IS YOUR / AGENT MISSING?" The ticks turn into "?" boxes, with a highlight cycling through the items. |

## Scores (V4)

### Hook (0-3 s): 7.5/10
- **Strengths.**
  - Frame 0 is already in motion: a red loop with a moving dot and flying log chips, and no number.
  - The caption is on screen by 0.13 s.
  - The loop now runs for about 2.2 s before the clamp lands (2.2 s), and "LOOP STOPPED" resolves at 2.75 s, which is about the end of line 1. That is exactly what the brief's hook concept asks for.
  - The particle break-up is a clear "destroyed" beat. The clamp then carries into Limit 1 as a match-morph (2.9-3.6 s).
- **Weaknesses.**
  - The line is a claim ("Three hard limits stop my agents looping"), not a pain point or a question. There is no "you", and no stakes such as a stuck agent, a wasted night or a hung run.
  - The ring reads as a generic sci-fi HUD. At 8 fps I could not confirm that the loop visibly *speeds up*: the dot laps roughly every 0.5-0.75 s throughout.
  - In "LOOP STOPPED", "LOOP" is a dull grey (2.75-3.3 s) and visually weaker than the word it qualifies.

### Storytelling (setup, proof, payoff): 7/10
- **Strengths.**
  - The order is clean: loop, then Limit 1 (budget, with the provider skip folded in), then Limit 2 (timer), then Limit 3 (approval), then the tests, then a payoff where the same ring comes back with three clamps (42.8 s) and hands the viewer a "?" checklist (45 s). The callback works.
  - Each limit is shown as a little cause-and-effect machine:
    - the RETRY token bounces off STOP (9.0-9.5 s);
    - the input is rerouted to Provider B (15.0 s);
    - the arc runs out, then KILLED (22.4-25 s);
    - OK, then USED, then REFUSED (29.5-34 s).
- **Weaknesses.**
  - It is still a list with no stakes. After 3 s there is no moment that says why this matters to a freelancer.
  - The tests block takes about 8 s (34.4-42.4 s) right before the payoff, so the energy dips where it should rise.
  - Limit 1 is long (about 3-16 s, roughly 13 s, or 27% of the video) next to Limit 3 (about 8 s).

### Visual design and composition: 7.5/10
- **Strengths.**
  - Consistent system: carbon grid, lime for allowed, red for blocked, condensed display type.
  - The objects are well designed and fill the mid-frame: the battery (8-10 s), the two provider cards (11-16 s), the dial (17-23 s), the ticket and lock (27-34 s), the receipt (36-42 s).
  - The code cards are clean, with file path and line number.
- **Weaknesses.**
  - About 0.4-0.8 s of nearly empty frames at 10.4-10.8 s and 25.6-26.4 s.
  - Top-heavy title phase at 4.0-5.5 s: a big heading over empty battery cells.
  - The bottom ~25% of the frame (y≈1580-1920) is an empty grid in every shot. That is fine as a safe area, but it makes the layout feel fixed.
  - The receipt has a blank lower half from 37.0 to 39.3 s, until the sticker fills it.

### Motion meaningfulness: 8/10
- **Almost every move carries meaning.**
  - The clamp locks the loop.
  - Tokens fill the call and repair cells only as each word is spoken (7.0 and 8.0 s).
  - A RETRY token is refused by STOP.
  - The input arc skips the failed provider.
  - The dial sweeps, then turns red.
  - The tree nodes get x marks before KILLED.
  - The ticket goes OK → USED → REFUSED.
  - The receipt prints.
  - The clamps return one per checklist line.
- **Weak spots.**
  - The code-card scroll at 10.4-10.8 s is motion without meaning, and it breaks the crop rule.
  - The particle dissolve at 2.4-2.9 s is decorative.
  - The budget/timer/approval icon row at 35.0-36.0 s pops in and is then discarded, so it is filler.
  - The third clamp flies across the checklist text at 43.7-43.9 s.

### Shot diversity: 7/10
- There are eight distinct visual set-pieces: ring, battery, provider pair, dial, code + tree, ticket + lock, terminal + receipt, ring + checklist.
- Transitions vary: morph (3.5 s), scroll/dissolve (10.5 s), push from the right (16 s), dissolve (25.8 s), whip up (34.5 s), dissolve back to the ring (42.5 s).
- But every scene keeps the same grammar: a top-left kicker, a centred object, and a caption box at y≈1400-1570, all on the same grid. Scale and framing hardly change. There is no macro push-in or split-screen.
- From about 26 s the sameness shows again.

### Proof usage: 8/10
- **Every code line shown matches the source exactly:**
  - production-service.ts:93 `const AGENT_BUDGET = { maxCallsPerDigest: 1, maxRepairs: 1 } as const;`
  - 1629 `if (failedOver.has(a.id)) continue;`
  - 1658 `if (out.outcome === 'QUOTA' || out.outcome === 'TRANSIENT') {`
  - proc.ts 83-87
  - agent-claude-cli.ts:154 `if (used >= 1) out.push('approval is single-use and was already consumed');`
- Each card appears only after its limit is named.
- The highlights pick the meaningful token: `maxRepairs: 1`, `failedOver`, `killTree`, `timedOut = true`, `used >= 1`.
- In steady state, every proof row is whole, with long lines soft-wrapped inside the card (verified full-res at 9.0, 15.0, 25.0, 33.8 and 41.5 s).
- The vitest summary is shown whole and large ("Test Files 3 passed (3) / Tests 5 passed | 31 skipped (36)"), and "5 passed" is boxed.
- **Weaknesses.**
  - The line-1616 flash at 10.5-10.8 s shows code nobody can read, with rows cut and the `+` operator clipped off the right edge, so it reads `AGENT_BUDGET.maxCallsPerDigest` / `AGENT_BUDGET.maxRepairs;`.
  - The receipt's "THESE LIMITS RAN: BUDGET · TIMER · APPROVAL" is a designed assertion. It sits directly under a "REAL OUTPUT" kicker, so it can be read as real output.
  - No test name is shown, though the brief allows one.

### Typography / readability on a phone: 7/10
- **Good.**
  - Captions are about 44-46 px bold on a black box, one or two lines.
  - Kickers are about 36 px.
  - The display type is 90-150 px ("1 CALL", "180", "APPROVAL", "5 TESTS PASSED").
  - proc.ts is about 38 px, and the vitest summary about 44 px. Both are comfortable on a phone.
- **Small.**
  - The code on lines 93, 1629/1658 and 154 is about 28-30 px, roughly 10 pt on a 390-pt-wide phone. It is legible if you pause, but not at a glance.
  - Wrapped continuation lines start flush-left under the line numbers: "maxRepairs: 1 } as const;" at 6-10 s, "'TRANSIENT') {" at 11-16 s, "and was already consumed')" at 32-34 s. That makes them look like new lines.
- **Glyph collisions.**
  - The red highlight box on line 154 clips the "h" of `push` and swallows the `;` (33.8 s).
  - The "5 passed" box overlaps the "5" while it draws (39.0 s).
  - "180" cross-fades over "CLAUDE CLI CALL" (20.3-20.5 s).
  - The flying clamp crosses the checklist text (43.8 s).
- **Safe-zone risk (not verified against an overlay).** The caption box spans x≈60-1020, so it runs under the Shorts/Reels right-hand button column.

### Factual integrity: 8.5/10

| Claim (spoken / on screen) | Time | Verdict against the facts |
|---|---|---|
| "Three hard limits stop my agents looping." / "LOOP STOPPED" | 0-3.3 s | OK (f-three; f-failover says a failing provider "cannot loop"). It is framed as the author's agents and does not say "safe" or "bug-free". |
| "Limit one: a call budget. Per exact input, at most one call plus one repair can answer, then it stops." / "PER EXACT INPUT, AT MOST", "1 CALL", "+1 REPAIR", "STOP" | 3.0-10.3 s | OK (f-budget). "At most" is spoken and on screen. There is no total call count. |
| Line 1616 flash, `const budget = …maxCallsPerDigest [+] …maxRepairs` | 10.5-10.8 s | Minor problem. The `+` is clipped, so the code on screen is not exactly the proof. Rows are also cut (crop rule). |
| "A failing provider is never retried for that input; the code skips it." / "NEVER RETRIED", "FOR THIS INPUT", "NEXT PROVIDER" | 10.8-16.0 s | OK in the voice (f-failover). On screen it is partly OK: the caption chunk "A failing provider is never retried" stands alone from 11.0 to 12.9 s, and the "NEVER RETRIED" stamp stands without its qualifier from 12.8 to 13.5 s. That is the forbidden "'never retried' without 'for that input'" pattern, briefly. The badge says "this" input and the voice says "that"; this is harmless, but it is not word-exact. |
| Skip shown as part of Limit 1 | 10.8-16.0 s | OK. The kicker reads "LIMIT 1 · CALL BUDGET / WHEN A PROVIDER FAILS", and the final checklist has 3 items. It is not a 4th limit. |
| 'QUOTA' / 'TRANSIENT' tokens | 11-16 s | OK. These are code outcome names, not status codes or retry counts. |
| "a hard timer on every Claude CLI call" / dial label "ON EVERY CALL" | 17.4-20.3 s | The voice is OK (f-timeout). The badge "ON EVERY CALL" drops "Claude CLI" and is one word away from the forbidden "on every model call". The heading above it says CLAUDE CLI CALL, so it is defensible, but it is risky. |
| "180 seconds by default" / "180 SECONDS / BY DEFAULT" | 20.3-22.4 s | OK (f-timeout). 180 cross-fades in, with no count-up. It is not proven on screen: agent-claude-cli.ts:33 `defaultTimeoutMs: 180_000` is never shown. |
| "then the code kills the process tree." / proc.ts 83-87, KILLED tree | 22.4-25.6 s | OK (f-timeout). The code matches the source. |
| "Each live call needs my okay on its exact input. A used approval is refused." / line 154, USED, REFUSED, "PROCESS NEVER STARTS" | 26.4-34.3 s | OK (f-approval). The code matches the source. |
| "These limits ran in my project's tests on this PC." / summary + receipt | 35.0-38.5 s | OK (f-tests). The summary is exact. "31 skipped" is unexplained (the name filter), which is accurate but puzzling. |
| "Five passed, with scripted replies, not live model runs." / "SCRIPTED REPLIES / NOT LIVE MODEL RUNS" | 38.5-42.4 s | OK, exact (f-fixture). |
| "Budget, timer, approval. Which one is your agent missing?" / checklist | 42.8-47.4 s | OK. This is the hook payoff, not a restated title. |
| Forbidden list sweep | whole video | I found no loop statistics, no framework names, no cost or time claims, no hashes or file sizes, no ms durations, no scrolling log, no retry counts, no total call count, and no code shown before its limit is named. |

### Audio: 7/10 (provisional, not heard)
- Measured: -14.0 LUFS integrated, -1.1 dBTP true peak, LRA 2.3 LU. The bed is continuous, with only a 0.7 s silent tail. These numbers are on target for Shorts, and the true peak sits right at the ceiling.
- I was told there are 23 SFX. The picture has about 15-20 natural hit points (clamp, particles, cell fills, STOP, X, stamp, KILLED, OK, USED, REFUSED, receipt print, sticker, 3 clamp locks, ticks), so 23 SFX may be busy.
- I cannot judge the voice quality, its pace (about 106 words in about 46 s, roughly 2.3 words/s), the SFX taste, or masking.

### Brand fit: 8.5/10
- Carbon black, electric lime and off-white are held throughout, with red used only for failure states.
- The WORK REWIRED wordmark and the AI-ASSISTED disclosure are on every frame.
- The copy is practical and has no hype.
- The stamps (STOPPED, KILLED, REFUSED) and the sticker are loud, but each one labels a real state.

### "Does it look like PowerPoint?": 7/10 (10 = not at all)
- Mostly it does not. The objects act out the mechanism, and the hook and payoff are true motion graphics.
- Deck-like moments:
  - the "LIMIT 1 / CALL BUDGET" heading over empty cells (3.6-5.5 s);
  - "HARD TIMER" as a title inside the dial (16.4-17.4 s);
  - the uniform kicker + object + caption-box template;
  - the closing checklist, which is a bulleted list.

## Overall: 7.5/10

This is a careful, accurate, on-brand explainer. Every proof line matches the code, the hook now matches the brief, and the payoff works. It falls short of 8 for these reasons:
- the explainer is a list with no stakes;
- the back half uses the same template;
- the proof code is too small to read at a glance on a phone;
- small owner-rule slips: a 0.4 s cut-row code scroll at 10.5 s, and the "never retried" caption split at 11-13 s.

## V3 vs V4 (written after the V4 scores were fixed)

To check the V3 review I extracted my own V3 frames at 0.5, 1.0, 4.0, 6.5, 13.0, 16.0, 17.2, 22.5, 32.5, 36.0, 38.0 and 44.0 s. They confirm the V3 crops: "ENT_BUDGET" at 6.5 s, "|| out.c" at 16-17 s, and "31 skipped (" with the total cut at 38 s. They also confirm the full-screen "LIMIT 1 CALL BUDGET" type card at 4.0 s, the half-empty test frame at 36.0 s, and the heading-only "SKIPPED"/"NEVER RETRIED" failover with no limit label.

| Category | V3 | V4 | Change and why |
|---|---|---|---|
| Hook | 7 | 7.5 | Better. The loop runs about 2.2 s before the clamp, and STOPPED lands at the end of line 1 rather than at 1.0 s. It is still a claim, not a pain point. |
| Storytelling | 7 | 7 | Same. The skip is now inside Limit 1, and the "no auto repair" beat is gone, so it is cleaner. But it is still a list with no stakes, and the tests still sit as an 8 s block before the payoff. |
| Visual design | 7 | 7.5 | Better. The tests frame is no longer half empty, and the objects fill the mid-band. There are still near-empty transition frames. |
| Motion meaningfulness | 8 | 8 | Same level. The V3 "pulsing bar" is gone, and the RETRY-bounces-off-STOP and receipt-print moves are new. The new code scroll at 10.5 s is meaningless. |
| Shot diversity | 6 | 7 | Better. A morph replaces the title card, plus a receipt set-piece and a push transition. The template grammar is unchanged. |
| Proof usage | 7 | 8 | Better. No steady-state crops, the summary is whole, and the skip is labelled. The 180 s default is still unproven. Still no test name. (I had not weighed the unproven 180 when I scored. I left the score as it was, as instructed, but I would otherwise have said 7.5.) |
| Typography | 7 | 7 | Same. The code is bigger than V3's 22-24 px intro but is still about 28-30 px. There are new highlight-box glyph clips. |
| Factual integrity | 7 | 8.5 | Better. "For that input" is restored in the voice and on a badge, the crops that cut highlighted lines are gone, and the skip is not a 4th limit. The remaining slips are a short caption split and the "ON EVERY CALL" badge. |
| Audio (provisional) | 7.5 | 7 | Not comparable; I heard neither. V4 has 23 SFX against V3's 14, so the risk of clutter is higher. The true peak of -1.1 dBTP has less margin than -1.5. |
| Brand fit | 8.5 | 8.5 | Same. |
| PowerPoint | 6.5 | 7 | Better. The type card and the static tests slide are gone. Small title moments remain (3.6-5.5 s, 16.4-17.4 s). |
| **Overall** | **7.2** | **7.5** | **V4 is better.** It is a modest, real improvement, mostly in proof hygiene and factual exactness. It does not reach 8. |

## Owner's 8 required fixes

| # | Fix | Verdict | Evidence |
|---|---|---|---|
| 1 | No proof text row cut by a crop or the frame edge | **Partly** | Every steady-state proof is whole (9.0, 15.0, 25.0, 33.8, 41.5 s; long lines soft-wrap inside the card, and "(36)" is fully on screen). But at 10.5-10.8 s the code card scrolls: the file-path row is cut by the card top, the line-1616 row is cut at the bottom, and its `+` is clipped at the right edge. The line 154 highlight box also clips the "h" of `push` (33.8 s). |
| 2 | Redesign the test summary (no 8 s static, half-empty slide) | **Done, with caveats** | It is now a moving set-piece: the summary card, a receipt printing from a slot (36-37.3 s), the boxed "5 passed", a highlight swipe, and the SCRIPTED REPLIES / NOT LIVE sticker (39.3-41 s). It is still about 8 s long (34.4-42.4 s), the receipt's lower half is blank from 37.0 to 39.3 s, and the icon row at 35-36 s is filler. |
| 3 | Remove or redesign the "LIMIT 1 CALL BUDGET" title card | **Done (redesigned)** | The clamp morphs into a lime bar, then into the budget battery (3.0-3.6 s). The heading sits over the object and then shrinks into the kicker (5.5 s). There is a mild residue: about 2 s of big heading over empty cells, and the same idea reappears as "HARD TIMER" inside the dial (16.4-17.4 s). |
| 4 | Fewer repeated label + object + caption layouts in the second half | **Partly** | The objects differ (code + tree, ticket + lock, receipt, ring + checklist), but every second-half scene still uses a top kicker, a centred object and a caption box on the same grid. There is no change of framing or scale. |
| 5 | Provider skipping shown as part of Limit 1, not as a 4th limit | **Done** | The kicker reads "LIMIT 1 · CALL BUDGET / WHEN A PROVIDER FAILS" for the whole beat (10.8-16 s). The narration never calls it a limit, and the closing checklist has 3 items. |
| 6 | Keep "never retried for that input", "at most", and fixture-vs-live exact | **Partly** | "At most" is exact in the voice and on screen (6-10 s). Fixture vs live is exact ("with scripted replies, not live model runs" plus the sticker). "Never retried for that input" is exact in the voice, but the caption splits it ("A failing provider is never retried", 11.0-12.9 s), and the NEVER RETRIED stamp stands alone from 12.8 to 13.5 s before "FOR THIS INPUT" (which says "this", not "that"). |
| 7 | Better storytelling | **Partly** | The hook now matches the brief, the match-morph into Limit 1 works, the skip is folded in, and the payoff is a callback. It is still a list with no stakes or "you" moment, the tests block slows the ending, and Limit 1 is overweight (about 13 s). |
| 8 | No unnecessary engineering statistics or code exposition | **Partly** | The "live calls get no auto repair" beat is gone, and each limit shows only its own lines. But the line-1616 code flashes for no reason (10.5 s), "31 skipped (36)" and "Test Files 3 passed (3)" are shown without meaning for this audience (required by the artefact, but they could be de-emphasised), and the 1658 'TRANSIENT' line wraps in for no story value. |

## Top 5 remaining defects (ranked)

1. **Code scroll at 10.4-10.8 s cuts rows and misquotes line 1616.**
   - What's wrong: during the Limit 1 to provider transition, the line-93 card scrolls. The path row is cut at the top, line 1616 is cut at the bottom, and its `+` is clipped off the right edge. The rest of the frame is nearly empty for about 0.4 s.
   - Fix: delete the scroll. Fade the line-93 card out together with the battery, and bring the 1629/1658 card in already laid out. If you want line 1616, give it its own wrapped, whole card with the `+` visible.
2. **Proof code is too small for a phone, and the wraps are confusing (6-10 s, 11-16 s, 32-34 s).**
   - What's wrong: lines 93, 1629/1658 and 154 are about 28-30 px. Continuations sit flush-left under the line numbers, and highlight boxes clip glyphs (the "h" of `push` at 33.8 s; the "5" while it draws at 39.0 s).
   - Fix: set the code to 36-40 px as in proc.ts. Use a hanging indent aligned to the code column. Break line 154 after `out.push(` and line 1658 after `||`. Pad the highlight boxes by 6-8 px so the borders never touch glyphs.
3. **The "never retried" qualifier is split on screen (11.0-13.5 s).**
   - What's wrong: the caption chunk "A failing provider is never retried" stands alone for about 1.9 s, and the stamp stands alone for about 0.7 s.
   - Fix: chunk the caption as "A failing provider…" / "…is never retried for that input;" / "the code skips it." Bring the "FOR THAT INPUT" badge in on the same frame as the NEVER RETRIED stamp, and use "that" to match the voice.
4. **The second half is samey, and the tests block is still about 8 s before the payoff (26-42.4 s).**
   - What's wrong: every scene uses the same kicker + object + caption grammar. The icon row at 35-36 s is filler, the receipt is blank in its lower half from 37 to 39.3 s, and no test name is shown.
   - Fix: cut the icon row and land the sticker as soon as the receipt prints, to bring the tests to about 5.5 s. Add one real test name from the log (allowed by the brief), stamped with a ✓ on the receipt. Vary framing at least twice: a macro push along `killTree(child.pid)` into the tree, and a split-screen of the line-154 card beside the lock. Move the receipt's "THESE LIMITS RAN" line out from under the "REAL OUTPUT" kicker, or label it as a summary.
5. **Timer beat: the "ON EVERY CALL" badge and the unproven 180 (17.4-22.4 s).**
   - What's wrong: the badge drops "Claude CLI" and sits one word from the forbidden "on every model call". The video's one headline number, 180 seconds, has no code proof. "180" cross-fades over "CLAUDE CLI CALL" (20.3-20.5 s).
   - Fix: delete the badge, or make it "EVERY CLAUDE CLI CALL". Add a proof-page capture of `defaultTimeoutMs: 180_000` (agent-claude-cli.ts:33, wrapped and whole, with only that token highlighted) under the "BY DEFAULT" badge. Clear the "CLAUDE CLI CALL" label before "180" scales in.

Smaller items:
- The hook line has no "you" or stakes. Consider "My agents used to loop on a failed step. Three hard limits stopped it.", while keeping it within the word cap.
- Make "LOOP" in LOOP STOPPED brighter than the current grey.
- The third clamp crosses the checklist text at 43.8 s.
- Near-empty frame at 25.6-26.4 s.
- Check the caption box (x≈60-1020) against a Shorts/Reels overlay.
- Check that 23 SFX are not cluttered.

## Ship verdict

**Yes, with fixes.** Nothing in V4 is false, and nothing on the forbidden list appears in steady state, so it would not embarrass the channel if posted privately as is. But two of the owner's own rules are still broken in small, cheap-to-fix ways: the cut-row code scroll at 10.5 s (fix 1) and the split "never retried" caption at 11-13.5 s (fix 6). I would fix defects 1 and 3 (a transition edit and a caption re-chunk) before publishing, and treat 2, 4 and 5 as the work that gets it to 8.

**Did it reach 8/10? No: 7.5/10.** It is better than V3 (7.2), but not at 8 yet.
