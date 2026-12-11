# Review of the previous version (V2) and what V3 must fix

V2 is in `scene/` (its full source: index.html, style.css, sfx.json, its own PLAN.md and NOTES.md) and `frames/` (sheets of
its final render: 2 s grid, odd seconds, hook 0-3 s at 4 fps, key frames). An independent editor scored it **7.3 / 10**.
Target: **8 or more**. The owner wants V3 to KEEP the V2 design (the coral loop vs lime limits, the clamp hook, the
per-limit mechanisms, the loop returning at the end) and fix the defects below. All timestamps refer to V2's render.

Changed since V2 (the beats in wr-data.json are the truth):
- The narration was rewritten to start Limit 1 sooner and to say "at most" for the call budget. Timings differ from V2.
- The code picture (a-code) now also shows proc.ts line 83 (`const kill = () => child.pid && killTree(child.pid);`), so
  "the process tree is killed" can be shown on its real line. Line positions in the picture moved: look at it again.
- The test picture (a-tests) is unchanged. Its per-test durations (e.g. 532ms) are real but are NOT facts: crop them away.

Captions, the brand mark and the AI-ASSISTED tag are drawn by WR, not by the scene; ignore review points about them.

---

# Independent review: video08 V2

Evidence: master.mp4 (50.7 s, 1080x1920, 30 fps). I looked at frames I extracted myself: 0-3 s at 8 fps, the whole video at 2 fps, transitions at 4 fps, and about 28 key frames at full or half resolution. I also used the provided contact sheets, a per-half-second motion-energy measurement, script.txt, the brief in request-video08b.json, and the source lines shown on screen. I checked those lines against packages/service/src/production-service.ts, packages/production/src/proc.ts and packages/production/src/agent-claude-cli.ts, and the sha256 prefixes match the brief. **I did not hear the audio.** The audio score rests only on the measured figures I was given and is provisional.

## Scores

| Criterion | Score | Key evidence |
|---|---|---|
| Hook (0-3 s) | 7 | At frame 0 a red "RETRY / AGAIN" ring spins around "STEP FAILED". A lime clamp enters at 1.0 s and locks at 1.25 s, and "STOPPED" slams letter by letter, complete at about 1.6 s, which is later than the 1.2 s in the concept. The image is on brand and readable. But the first second is only a dot travelling around a static ring, and three text layers say the same thing: the "3 HARD LIMITS STOP THE LOOP" title, the caption "Three hard limits stop my agents looping." and "STOPPED". It works but would not stop a scroll on its own. |
| Storytelling (setup, proof, payoff) | 7 | The structure is clear: problem, then Limit 1 (10-21 s), Limit 2 (22-30 s), Limit 3 (30.5-37 s), test evidence (37.5-45 s), and a payoff that brings back the clamped loop (45-50.7 s). The main weakness is 3.0-9.5 s. The hook has already shown the loop STOPPED, yet the video goes back to explain the problem again ("When a step fails...", with a failing-card loop from 3-6.5 s), then shows a "3 HARD LIMITS / THAT STOP THE LOOP" title card from 6.5-9.5 s. That is the third time the hook headline appears, and Limit 1 only starts at about 10 s. The payoff idea is good: the clamps turn into dashed outlines and "?" marks for "missing". But the "MY AGENTS" checklist is rushed (see defect 5). |
| Visual design and composition | 7.5 | The carbon, lime and off-white palette is consistent, with red used only for failure. The hierarchy is clean (kicker, headline, component, caption) and margins are generous. All content sits between about 9% and 73% of the frame height, and the bottom 18% is empty in every shot, so compositions are top-heavy. At 3.3 s and around 21.5 s the frame is nearly empty: one small card at 3.3 s and a ghosted dial at 21.5 s. |
| Motion meaningfulness | 7.5 | Most motion carries meaning: the clamp locks the loop (1.0-1.6 s), "+1 REPAIR" and "THEN STOP" fill in with a struck-out "retry" pill (13-16 s), a "skip" arc jumps to Provider B while the red "retry" path is crossed out (18-20 s), the timer arc drains from lime to red without counting down (24.5-28 s), a KILLED stamp hits the process tree (28.5 s), an "APPROVAL" card unlocks then gets a "USED" stamp, and REFUSED appears (31-35 s). The terminal scroll (38-41 s), the spinning dot and the fades into the title cards are decorative. Motion energy is low during the 5 PASSED hold (43.5-45 s) and from 11.5-12.5 s. |
| Shot diversity | 7 | About 12 scenes, averaging roughly 4.2 s each, which is slow for a tech Short. The visual vocabulary has five types: rings (hook, timer, payoff), a code strip with a diagram underneath (budget, provider, proc.ts, approval), a lock, a terminal, and stat cards. The code-strip-plus-diagram layout is reused four times. No shot type runs three times in a row, so the brief's rule holds. |
| Proof usage | 7 | The code is verbatim with real line numbers: 93, 1616, 1629 and 1658 from production-service.ts, 84-87 from proc.ts, and 154 from agent-claude-cli.ts, all with targeted highlights. The test summary "Test Files 3 passed (3) / Tests 5 passed \| 31 skipped (36)" is accurate, as is the fixture disclaimer. Problems: a three-file code wall at 9.5-11 s; a vitest log wall at 37.5-41.5 s; and the proc.ts crop shows `kill();` without line 83 (`const kill = () => ... killTree(child.pid)`), so the "process tree" claim is not visible in the proof. |
| Typography / readability on a phone | 7 | Captions are excellent: bold white text on a dark box, about 44 px, one or two lines. Headlines in the condensed display face hit hard. Highlighted code lines are about 28-30 px and borderline but readable. The code wall (9.5-11 s, about 22 px) and terminal (37.5-41.5 s, about 26 px dense prose) cannot be read on a phone. Dimmed context lines and line numbers are very low contrast. "THAT STOP THE LOOP" (6.5-9.5 s) is small grey text. "REUSED: REFUSED" (34-37 s) reads awkwardly. |
| Factual integrity | 8 | Every spoken line maps to a fact (see the table below). Nothing on the forbidden list appears: no loop statistics, no price claims, no hashes or file sizes, no "follow for more", the 180 never counts down, no total call count is stated, and "Claude CLI call" is used rather than "every model call". There are three small issues. (1) "Each exact input gets one call plus one repair" with two green checks (11.5-16 s) drops the "at most" and the fact that live calls get no repair at all. (2) Numbers that are not facts appear on screen: test durations 532ms, 1946ms, 2392ms (28.5-31 s and 38-41 s), 2679ms and 6012ms, plus IDs A3-T20 and CR-A3-02. (3) The terminal is clipped mid-line during its scroll (top line cut at about 38.6 s, bottom "fallback on the same digest; sticky refusal not" cut at about 38-40 s). During transitions at about 9.75 s and 37.0 s, code and terminal text briefly sit under the caption box. |
| Audio (provisional, measured only) | 7 | -14.0 LUFS integrated and -1.4 dBTP true peak are on target for Shorts. LRA 2.8 LU is tight and fine for a voice-led video. There are no gaps longer than 1 s and only one voice, with no overlaps, and the masking check passed. The risk is density: 17 SFX in 50.7 s is one every 3 s, and 15 of them play under speech at -10 to -16 dB. That could sound busy and compete with the TTS voice. I cannot confirm this without listening. The music bed at -22 dB is reasonable. |
| Brand fit | 8.5 | Carbon black, electric lime and off-white throughout. The "WORK REWIRED" and "AI-ASSISTED" chips are present. The tone is practical with no hype, and the closing question invites comments without a "follow" ask. |
| "Does it look like PowerPoint?" (10 = not at all) | 6.5 | This is not a slideshow, because objects act out each claim. But five scenes use the same "— LIMIT N / HEADLINE / component" template. The 6.5-9.5 s "3 HARD LIMITS" card and the 41-45 s "5 PASSED" stat card are effectively slides. |

### Claim check (spoken and on screen vs brief.facts)

| t | Claim | Fact | Verdict |
|---|---|---|---|
| 0.15 | "Three hard limits stop my agents looping." | f-three, f-failover ("cannot loop") | OK |
| 3.15 | "an agent can retry it again and again" (illustration, no counts) | the brief allows the illustration | OK |
| 10.15 | "Each exact input gets one call plus one repair, then it stops." | f-budget says "at most 1 call plus 1 repair"; live calls get no repair | Imprecise: "at most" missing. The two ticks suggest both are always granted. |
| 17.65 | "A provider that hits a quota is skipped, never retried." | f-failover; the on-screen line 1629 and line 1658 'QUOTA' match the source | OK |
| 22.15 | "180 seconds by default, then the process tree is killed" | f-timeout; line 33 `defaultTimeoutMs: 180_000`; proc.ts 84-87 | OK, but the shown proof lacks line 83 (killTree) |
| 30.65 | single-use approval, used one refused, nothing starts | f-approval; line 154 verbatim | OK |
| 37.65 | ran in my project's tests on this PC, five passed, scripted replies, not live | f-tests, f-fixture | OK. The log text contains "LIVE Claude CLI adapter" and "exactly one call", which are inside the proof and covered by the disclaimer. |
| 45.15 | Budget, timer, single-use approval; "Tell me in the comments" | f-three | OK, and the payoff does not repeat the hook |

## Overall: 7.3 / 10. Does not reach 8.

It is clean, honest and on brand, and it uses real, verifiable proof. The ending ties back to the opening loop. It falls short of 8 because the 6.5 s after the hook are slow, there are two text walls, the layout is template-like, and the takeaway checklist is on screen too briefly.

## Top 5 defects (ranked by how much they hurt)

1. **3.0-9.5 s: retention sag right after the hook.** The hook already shows STOPPED, then the video goes back to explain the problem on a mostly empty frame (3.3 s: one small "Call the model" card) and adds a third restatement of the title ("3 HARD LIMITS THAT STOP THE LOOP", 6.5-9.5 s). Limit 1 starts only at about 10 s. **Fix:** cut this section to about 2.5 s. Keep the clamped ring and flash the failing card inside it for "When a step fails, it can retry forever", then turn the clamp into three empty slots labelled 1/2/3 instead of a title card. Start Limit 1 by about 6 s. The VO can become "When a step fails, an agent can retry forever. I use three limits."
2. **37.5-41.5 s: about 4 s of vitest log at about 26 px.** It cannot be read on a phone, it is clipped mid-line at the top and bottom while it scrolls, and it shows durations that are not facts (532ms, 1946ms, 2392ms, 2679ms, 6012ms). **Fix:** replace it with three quick punch-ins of the passing test names (40 px or larger, with the ms values cropped out), each paired with its limit's icon. Or go straight to the "Test Files 3 passed / Tests 5 passed" summary. Also crop "2392ms" out of the proc.ts shot (28.5-31 s).
3. **9.5-11 s: a code wall of all three files.** It is about 22 px under a "source — the real guardrail lines" header and reveals the Limit 2 and 3 code before those limits are introduced. That breaks the "no continuous code walls" direction. **Fix:** open Limit 1 directly on line 93, large and highlighted. Each file should appear only within its own limit.
4. **11.5-16 s and 28.5-31 s: factual precision of the proof.** "1 CALL ✓ / +1 REPAIR ✓" and the VO "gets one call plus one repair" overstate f-budget, which says at most, with no repair for live calls. The proc.ts crop shows `kill();`, but the "process tree" claim lives on line 83 (`killTree`), which is not shown. **Fix:** change the VO to "at most one call plus one repair" and label the bars "MAX". Optionally add a small note: "live calls: no repair". Extend the proc.ts crop to lines 83-87 and highlight `killTree`.
5. **45-50.7 s: the takeaway is rushed and the end card is redundant.** The "MY AGENTS ✓✓✓" checklist, which is the real takeaway, stays complete for only about 0.5 s: the third tick lands at about 46.5 s and the list is replaced at about 47 s. Then a nearly static end card holds for about 3.5 s, and its headline repeats the caption word for word. The hook (title equals caption) has the same redundancy. **Fix:** tick each item in sync with "Budget, timer, single-use approval" and hold the full list to about 48 s. Then flip the ticks to "?" for the question and hide the caption, or shorten the headline, while the same words are on screen. Shave about 1 s off the end hold.

Smaller issues: STOPPED completes at about 1.6 s against the 1.2 s concept; the five scenes sharing one template; the caption box ends at about 82% of the frame height and the top chips sit at about 9%, so both may collide with the Shorts UI; the nearly empty dial transition at 21.5 s; the "REUSED: REFUSED" wording; and SFX density, which needs a listen.

## Publish verdict: yes with fixes

Nothing is false or forbidden, the proof is real and matches the source, and the brand is right, so it would not embarrass the channel. As is, though, it is a 7.3. Fixes 1-3 are edits that only remove or re-crop material. They would cut the first 10 s down, remove both text walls and probably bring the video to 8. Fix 4 is a one-word VO change plus a re-crop and should be done before publishing, because it is about accuracy.
