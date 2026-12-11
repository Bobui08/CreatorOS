# Independent review: video08, "How I Stop My AI Agents From Looping: 3 Hard Limits"

Reviewer: independent short-form editor (frames only; no playback, no audio listening).
Evidence used: contact-sheet-2s.jpg, contact-sheet-2s-odd.jpg, hook-0-3s.jpg, key-frames.jpg, key-frames-2.jpg, script.txt, measured audio facts.
Timestamps are approximate to the sampling grid (1 s sheets, 0.25 s hook sheet).

## 1. Scores per criterion

| Criterion | Score | Evidence |
|---|---|---|
| Hook (0-3 s) | 6 | A particle-assembled lime "2 / CALLS MAX" with an "AGENT RUNNING" chip that flips to "AGENT STOPPED" at about 1.5 s (hook-0-3s). It reads without sound, but it is a typographic number, not a visual event: nothing loops on screen before it stops, so there is no stakes. The status chip that carries the "stops" payoff is about 30 px tall. The strongest image in the video (red infinity retry loop, 3-8 s) comes after the hook. |
| Storytelling (setup, proof, payoff) | 7 | Clear arc: runaway loop (3-6 s), then "3 hard limits" (7-8 s), limit 1 with code and failover (9-22 s), limit 2 timer (23-28 s), limit 3 approval ticket (29-34 s), test proof plus an honest "catch" (35-41 s), recap toggles (42-46 s), CTA (46-50 s). The ending is a checklist recap; it never returns to the hook's loop or the "2 / AGENT STOPPED" image, so the hook is not visibly paid off. |
| Visual design and composition | 6 | Polished and consistent dark UI, good glow and contrast. But almost every beat uses the same layout: numbered header at top, one card of about 50-70% width in the upper half, caption pill at about y 1400-1570, empty grid floor below. The subjects are rarely full-screen (the owner asked for that). Several framing errors: code cropped on both sides at 16-22 s, and test lines running off the right edge under the caption at 26-28 s. |
| Motion meaningfulness | 7 | Most motion carries state: the loop turns from red to lime and gets clamped (5-8 s), the signal dot hops from Provider A (QUOTA) to Provider B with "ONCE" (16-21 s), the timer ring fills then goes red with a "KILLED" stamp (25-28 s), the ticket is inserted, stamped "USED" and then "REFUSED" (29-33 s), checkmarks are circled on the test output (35-36 s), and the toggles switch on (42-45 s). The decorative parts are the particle dissolve in the hook and the count-up numbers (which also cause a factual problem, see below). |
| Shot diversity | 6 | Many distinct subjects (number, loop, code, cloud providers, dial, ticket machine, terminal, receipt, toggle panel, comment box), so it is more than colour changes. But the camera grammar never changes: same background, same scale, same centred card, and only one real push-in (code, 11-13 s). There is no macro detail shot, no full-bleed terminal, and no scale contrast. |
| Proof usage | 7 | Guardrail source is shown at 9-13 s (labelled "source · the real guardrail lines", zoomed to `maxCallsPerDigest: 1` / `maxRepairs: 1` at 11-12 s) and again at 34 s (`approval is single-use and was already consumed`). The vitest output is shown at 35-38 s, with the totals line "Test Files 3 passed (3) / Tests 5 passed \| 31 skipped (36)" zoomed at 37-38 s. Proof is about 9 s of 50.8 s, so it is used as evidence, not as the whole video. The cost: the full vitest panel at 35-36 s is about 26 px monospace and not readable on a phone, and the zoom at 13.5 s crops the key value to "{ maxCal…". |
| Typography / readability on a phone | 6 | Captions (about 45-50 px, white on a black pill) and the condensed headers are good. Too small for a phone: code panels at 9-11 s and 34 s (about 26-28 px mono); the full vitest panel at 35-36 s (about 24-26 px); "source · the real guardrail lines", "APPROVAL CHECK" and "PROCESS TREE" labels (about 22-28 px, low-contrast grey); the "YOUR AGENT?" card subtitles at 48-50 s ("1 call + 1 repair", "180 s, then kill" on a card scaled to about 70% width); the "AGENT RUNNING/STOPPED" chip in the hook. |
| Factual integrity | 6 | Correct and on-screen: 1 call + 1 repair per exact input, failover "ONCE" on QUOTA, 180 s Claude CLI limit plus process tree kill (`timedOut = true; kill();`), single-use approval refused, 3 files / 5 passed / 31 skipped, and "CATCH: SCRIPTED FIXTURES / model replies, not live model runs". Problems: (a) "2 CALLS MAX" (0-2.5 s) and "= 2 CALLS MAX" (14-15 s) are derived arithmetic, not a stated fact, and the failover beat immediately shows a call to Provider A and then to Provider B; a sharp viewer counts A + B + repair = 3. (b) "3 HARD LIMITS ON EVERY MODEL CALL" (7-8 s) overclaims: the timer is per Claude CLI call and the approval gates process start, not every model call. (c) Transient numbers: a count-up shows "154 s" at about 26 s and a lone "1" at about 6 s. (d) "SKIPPED BY FILTER 31" on the receipt (39-40 s): "by filter" is not in the given facts. (e) The real test names read "LIVE Claude CLI adapter" and "LIVE refused" (33 s, 36 s, 27-28 s). This is genuine screenshot text, but the zoom at 33 s makes "LIVE Claude CLI adapter" the largest text on screen before the fixtures caveat lands. |
| Audio (measured facts only) | 7 (provisional) | -14.0 LUFS integrated matches YouTube's playback reference. -1.4 dBTP true peak is safe. LRA 2.9 LU is tight, which suits speech on a phone. One voice, no overlaps, and the masking check passed. Concern: 63 SFX in 50.8 s is about 1.2 per second, which risks "every pixel makes a noise" fatigue, and 7 hits at -10 dB under the voice are loud enough to compete with consonants. I cannot judge voice naturalness or pacing, pronunciation ("Claude CLI", "180"), sync of SFX to on-screen events, music choice, or the -22 dB bed's audibility (reference unknown). |
| Brand fit | 8 | Carbon black canvas, electric lime accent, red reserved for failure states, consistent "WORK REWIRED" / "AI-ASSISTED" tags. The tone (practical, honest "catch") suits beginner-to-intermediate freelancers. The code-heavy panels lean slightly more engineer than solopreneur. |
| "Does it look like PowerPoint?" | 6 (partly) | Motion and metaphors (loop, ticket machine, KILLED stamp) lift it above a slideshow. But the repeated "numbered title + one card + caption" template, the progress dashes top-right, and the closing two beats being static UI checklists (42-50 s) give it a templated deck feel. |

## 2. Overall

**6.5 / 10. It does not reach 8.**

It is clean, on-brand, honest about fixtures, and better structured than most AI-tooling Shorts. A skilled tech-Shorts editor would still mark it down for four reasons:
- The hook is a number instead of an event.
- One card template carries almost every beat, with small subjects and no scale or camera variety.
- Several crop and highlight slips are visible on the proof shots.
- The headline number "2 calls max" sits awkwardly next to the failover beat.

The payoff recaps the three limits instead of visibly closing the loop the hook opened.

## 3. Top 5 defects (most important first)

1. **Headline claim tension: "2 CALLS MAX" and "ON EVERY MODEL CALL" (0-2.5 s, 7-8 s, 14-15 s, against the failover at 16-22 s).**
   - The facts say "1 call + 1 repair per exact input" and "fail over to the next provider once". "2 calls max" is an inference, and the video then shows two provider calls before any repair. "On every model call" is wrong for the approval limit and broader than the Claude-CLI-only timer.
   - Fix: the owner should confirm in code whether a quota failover call counts against the same budget (the test name "repair budget shared … quota failover" suggests a shared ledger, but this is unverified).
     - If it is verified, add one on-screen line at 21 s such as "QUOTA FAIL DOESN'T SPEND THE BUDGET" (only if true).
     - If it is not verified, change the hook to "1 CALL + 1 REPAIR. THEN STOP." and the 14 s total to "THEN STOP".
   - Change "ON EVERY MODEL CALL" to "IN MY AGENT CODE" or drop it.

2. **Transient numbers from count-ups ("154 s" at about 26 s, lone "1" at about 6 s).** Any paused frame shows a number that is not a fact.
   - Fix: slam or scale "180 s" in at its final value (the ring fill can still animate), and reveal "3" directly instead of counting 1 to 3.

3. **The hook is typographic, not visual-first (0-3 s).** The red infinity retry loop with "step failed · retrying ×3" (3-6 s) is the best image in the video and should open it.
   - Fix: start at 0.0 s on the loop spinning red with the log scrolling, then at about 1.2 s hard-clamp it to lime and stamp "STOPPED" plus the limit number full-width.
   - Make the RUNNING/STOPPED state at least 80-100 px.
   - Reprise this clamp image at 46 s so the ending pays off the hook.

4. **Sloppy crops and highlights on proof and code.**
   - At 11 s the highlight box splits "max|Repairs" across the wrap.
   - At 13.5 s the zoom cuts the key value to "{ maxCal…".
   - At 16-22 s the background code is cropped on both edges ("airs: 1 } as const;", "IENT') {").
   - At 26-28 s the vitest lines ("✓ timeout kills the call (TRANSIENT, ap…") run off the right edge and collide with the caption pill.
   - Fix:
     - Re-fit the highlight boxes to whole tokens.
     - Keep zoom framing on complete key lines.
     - Remove background code and test text from the failover and timer beats, or frame full lines in a dedicated insert.

5. **Small subjects, unreadable full panels, and template repetition (throughout; worst at 9-11 s, 35-36 s, 48-50 s).**
   - Fix:
     - Scale hero subjects (dial, ticket, provider pair) to about 85-90% of frame width.
     - Add at least two framing changes, for example a macro push-in on the "KILLED" stamp and a full-bleed terminal.
     - Cut the unzoomed vitest panel to a 0.5-1 s glance, then go straight to a ≥48 px crop of "5 passed | 31 skipped (36)".
     - Set the CTA card subtitles to ≥34 px.
     - Avoid zooming on "LIVE Claude CLI adapter" (33 s) before the fixtures caveat; zoom the totals line instead.

Also worth fixing:
- "SKIPPED BY FILTER" (39-40 s): drop "BY FILTER" unless the owner confirms it.
- At about 5 s the RETRY/FAILED labels are partly covered by the loop strokes.

## 4. What a human must still check on real playback

- Whether the two proof panels are genuine pixel captures of the owner's vitest run and source files, not re-typeset text. Compare against the source PNGs and the "log sha256 a0a21b6…" footer seen at about 33 s.
- Whether a failover call counts against the 1 + 1 budget, which decides whether "2 CALLS MAX" may stay.
- SFX density (63 hits): whether it feels busy or fatiguing, and whether the 7 hits under the voice blur words. Also whether SFX land exactly on state changes (stamp, toggle, kill).
- Voice: pronunciation of "Claude CLI" and "180", pacing, whether the narration has room to breathe at the 7-8 s and 41-42 s transitions, and whether the music bed is audible on phone speakers.
- Caption and voice sync, including the split captions ("On a quota error," / "it fails over…") and the caption gaps at about 2 s, 8 s and 21 s.
- YouTube Shorts UI overlap:
  - The caption pill at y about 1400-1570 against the title and channel overlay.
  - The right-rail buttons against "CLAUDE CLI time limit per call" (about 24-28 s) and the "STEP" badge (3-8 s).
- Phone legibility at arm's length for the code (9-13 s, 34 s) and the vitest totals (37-38 s).
- Hook particle rendering after YouTube re-encode (fine red and lime particles tend to turn into mush or band at low bitrate), and the red glow intensity.
- The loop point and last frame at 50.8 s (clean end or abrupt cut).
