# Editorial storytelling

VIDEO_01 was good motion around no story: cards that restated the narration, a title promise that was never shown, and 25 s of licence detail. This file is how a Work Rewired Short earns attention honestly. Sources: the Bible (hooks, spine, script rules) and the craft rules gathered in the repo audit (HyperFrames story and spec guidance, claude-video-skills motion style, media-production-skills craft law), paraphrased.

## 1. Title promise to payoff

The title is a contract. Write two sentences before any shot:
- **Promise:** what the title says the viewer will see or learn. Example: "An animation built with code, not an AI video generator."
- **Payoff:** what the viewer has seen by the end that settles it. Example: "They watched the code and the chart it drew, and know when that beats a generator."

Then check:
- **Frame 0** shows the promised thing, not a sentence about it.
- **By 5 s** the viewer knows what they get out of it.
- **The close** shows the promised thing again, now understood. Use the same object in its final state.
- **Mute test:** watch 0-3 s muted. Is the premise clear from pictures and on-screen words alone?
- **Restate test:** a fresh reviewer shown muted frames can restate the message in one sentence.

If a promised element cannot be drawn with the available typed shots and assets, change the title or the brief. Do not ship the promise as prose in `visual`.

## 2. One message, one viewer, one task

- One claim per video, phrased as a claim ("A $0 local voice holds up for narration; pay only for X").
- One target viewer doing one real task (a freelancer narrating a client video), not "everyone who uses AI".
- Pick the story's frame:
  - the world (what changes for the viewer);
  - the device (how the tool works);
  - the form (what the output looks like).
  Do not mix all three.
- Topic weight follows the audience. Money, time and quality outcomes carry the runtime. Mechanism and licence detail gets one shot, usually the catch.

## 3. One visual idea per sentence

- Every narration sentence gets one typed shot that shows its idea. The narration is interpreted, not captioned. Do not turn the script into animated captions.
- **Pick the picture by the shape of the information:**

| The sentence is about... | Show it as... |
|---|---|
| a price, limit or term | `receipt_card` |
| a quantity or comparison | `data_chart` |
| one number | `stat_counter` |
| a tool doing something | `screen_capture` or `terminal_replay` |
| code making something | `code_view`, or the `code_to_motion` hero |
| a sound | `voice_compare` |
| two options | `split` |
| a decision | `verdict_matrix` |

- **Division of labour:**
  - on-screen text carries the data;
  - the voice carries the why;
  - only the caption band repeats the voice verbatim.
- **On-screen text is a distillation:**
  - 12 characters or fewer per label;
  - 10 words or fewer per shot;
  - never a copy of the caption.
- **Reveal on the word:**
  - an element appears when the voice names it (2-5 frames before the keyword);
  - a zoom arrives 0.5 s before the target is named;
  - never show everything at t = 0 and then talk through it.

## 4. Carry an object across beats

Continuity is what makes a sequence feel like one film instead of slides. Choose one object in the hook and let it change through the beats:
- the highlighted code line becomes the first bar of the chart;
- the price on the receipt becomes the tall coral bar, which shrinks after the fix;
- the waveform of sample A becomes the lime row of the verdict;
- the terminal's final number becomes the stat counter.

Plan the carried object in the shot list ("b1 hero chart becomes b2 code_view highlight, then b3 data_chart bar"). If nothing carries over, the cut needs another cause (section 5).

## 5. A cause for every transition

Every cut or transition is caused by something on screen or in the voice, never by the clock alone.

| Cause | Transition |
|---|---|
| a click or selection | zoom through the button, or an iris from the click point (0.15 s) |
| an object grows to fill the frame | object becomes the world (about 0.65 s) |
| a container changes role | morph: it widens in about 0.2 s with a short blur |
| a direction of motion | whip (0.13-0.3 s), matching direction and speed |
| a colour meaning arrives (a coral limit) | colour flood (about 0.4 s); flood the card, not the whole canvas |
| a hard contrast ("but") | hard cut on the word, or a dip cut (3 frames, about 40% darker) |
| the same element moves on | carry across with no cut |

Also:
- **Mix:** use 3-5 kinds per film. At most a third of the seams are hard cuts. Two worlds never crossfade into mush.
- **Cut point:** cut on the fastest frame of a move, with direction matched across the cut.
- **Rhythm:** declare it up front, for example "fast-fast-SLOW-hit-hold". Pause 0.25-0.40 s in the voice before the main reveal, and 0.3-0.75 s of picture before the climax.

## 6. The banned "animated PowerPoint" looks

These looks are named so that the plan, the gate and the reviewer can call them out. VIDEO_01 showed the first four.

1. **Bullet slide.** A heading plus a list read aloud.
2. **Icons in circles.** Generic icon tiles standing in for real things.
3. **Three cards in a row.** Or any row of equal cards with equal weight.
4. **Everything centred and fading up.** The same entrance, in the same place, every shot.
5. **KPI grid.** A dashboard of numbers with no single subject.
6. **Dark void.** Small items floating in an empty black frame. The carbon canvas must be filled, with the hero at 40% or more.
7. **Numbered step cards.** "01 / 02 / 03" or "Step 1, Step 2, Step 3" scaffolding.
8. **Summary or recap cards.** Takeaways restated as text.
9. **"It's not X, it's Y" reveal cards**, and lists that are always three items.
10. **Labels narrating the visual.** "This is the chart" written on the chart.
11. **Title over a dimmed screenshot.** Or a camera drifting over a frozen screenshot presented as a demo.
12. **Generated decoration.** Ambient particles or glow, glass cards, purple-blue gradients, HUD brackets, corner labels, a logo docked in a corner.
13. **Idle motion.** Breathing or floating loops, drifting titles, bounce on UI, click rings.
14. **Full-screen palette rotation** as a substitute for visual change.
15. **The same shot type three times in a row**, or text-only shots for most of the runtime.

Quick self-test: would a viewer call this a video or a slideshow? If the frames could be exported as a deck without losing anything, it is a slideshow.

## 7. Hook families (Bible)

Choose one and make it visible at frame 0:
- **cost contrast:** "$22.99 a month vs open-source code";
- **impossible result:** "this wasn't made in After Effects";
- **blind A/B:** "one voice is free, one is paid; listen";
- **contradiction:** "everyone says you need a $2,000 GPU";
- **before/after:** "30-minute podcast in, finished clips out";
- **real experiment:** "same task across three tools";
- **hidden mechanism:** "why your plan hits its limit so fast";
- **specific problem:** "five connectors burn context before you type".

The prices and claims in these examples are illustrative. A real video uses only brief facts.

Hook rules:
- no throat-clearing ("Hey guys", "Welcome back", "In today's video"), no logo intro;
- frame 0 is never a black fade-in;
- about 7 spoken words in a 3 s hook beat (see the decision in `brand-system.md`);
- tool names are never withheld as retention bait.

## 8. Script rules

- **Reading level:** grade 6-8 spoken English, at most 18 words per breath group, active verbs, concrete nouns.
- **Banned jargon:** "unlocking paradigms", "revolutionary synergy", "game-changer".
- **Voice:** first-person plural lab voice ("We ran...", "Here is where the plan hits its wall").
- **Catch:** say it plainly, around 24-32 s. It earns trust; do not bury it.
- **Verdict:** a decision rule, never a summary. "Stick with X if..., upgrade to Y if...".
- **Close:**
  - one specific bridge or loop line of 4-6 s;
  - no "like and subscribe";
  - no "comment PROMPT to get the link";
  - a bridge to a long-form video only once it is published.
- **Advice:** no personal financial, trading, medical or legal advice.

## 9. Diagnosing "it feels like slides"

Check these in order:
1. Is the promise on screen at frame 0? If not, fix the hook first.
2. Does any shot show something real (a capture, code, a recording, a fact chart)? If not, the brief lacks an artefact. Fix the brief, not the motion.
3. Does each shot bring a new subject, or the same card with new words?
4. Is there a carried object? Does each transition have a cause?
5. Are the moves meaningful (a bar growing to a fact, a zoom to a named target), or decoration (drift, particles, palette changes)?

Pacing alone never fixes a missing story. More cuts on empty cards is still an animated PowerPoint.
