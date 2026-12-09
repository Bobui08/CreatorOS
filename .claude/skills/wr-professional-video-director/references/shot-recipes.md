# Shot recipes

How to use this file:
1. Pick the format (A, B, E or F).
2. For each beat role, take the recipe: the primary shot, the fallback when its asset is missing, the camera, and the in-shot events.
3. Check the slot limits in `primitives.md` and the gate in `qa-checklists.md`.

Times assume a 48-56 s Short on the Bible's 5-beat spine, with the catch split out of the evidence.

## Spine and budgets

| Role | Window | Seconds | Spoken words (2.6/s) | Shots (2-4 s each) | Job |
|---|---|---|---|---|---|
| hook | 0-3 s | 3 | about 7 | 1-2 | Show the title's promise at frame 0 |
| setup | 3-12 s | 9 | about 20-23 | 2-4 | Exact pain, plan tier or fairness rule; the starting state |
| evidence | 12-26 s | 14 | about 34 | 3-5 | Show the proof |
| catch | 26-34 s | 8 | about 20 | 2-3 | The honest limit |
| verdict | 34-46 s | 12 | about 30 | 2-4 | A decision rule |
| close | 46-52 s | 4-6 | about 10-15 | 1-2 | Payoff and one bridge line |

Notes:
- **Word budget:** the budget is a ceiling. The pre-render gate retimes beats on the measured Kokoro lengths, so the real windows move. Total narration lands near 130 words; the Bible's 140-165 words assume a faster delivery.
- **Bundle limits:** 1-6 shots per beat; beats are contiguous; the total is 30-60 s.

## Rhythm rules (all formats)

- Alternate proof with punctuation: a proof shot (3-6 s), then a short contrasting shot (`stat_counter` or one `kinetic` line, 1.5-2.5 s), then proof again.
- **Shot types:**
  - never the same type three times in a row (the gate allows a run of 2);
  - at least 4 distinct types per video.
- **Text-only shots** (no icon and no recorded data: `kinetic`, `checklist`, `endcard`, or a `split` / `icon_scene` of labels only): the gate FAILs above 70% of the runtime (`card_share`) and the reviewer flags anything above 50%. Aim for 25% or less.
- **Camera:** use at least 3 of `still`, `push_in`, `pull_out`, `pan_left`, `pan_right`, `tilt_up`.
- **Transitions:** 3-5 kinds, each caused by something on screen (see `editorial-storytelling.md`).
- **Object carry:** carry one object across beats (see `editorial-storytelling.md`).

## Recipes by role

### Hook (0-3 s)
- **Must:**
  - frame 0 shows the title's promise at 85% opacity or more;
  - at most 5 bold words of 72 px or more;
  - the subject covers 40% or more of the frame;
  - name the tool or the number now.
- **Primary:** one of
  - `hero` (by id);
  - `screen_capture` of the finished result;
  - `receipt_card` (cost formats);
  - `split` (battle formats).
- **Fallback:** `hook_result`.
- **Camera:** `push_in`, or `still` when the hero carries its own move.
- **Events:**
  - the hero move is already under way at frame 0;
  - a second element (tool name or number) lands by 1.0-1.5 s.
- **Avoid:** a title card, a logo, a greeting, a fade from black, `kinetic` alone, `icon_scene`.

### Setup (about 3-12 s)
- **Must:** the exact pain, plan tier or fairness rule, and the starting state that the evidence will change.
- **Primary:**
  - `split` (A vs B with the identical-input label);
  - `receipt_card` (the plan tier and billing basis);
  - `stat_counter` (the starting number);
  - `screen_capture` (the "before").
- **Fallback:** one `kinetic` line, then a `data_chart` of brief facts.
- **Camera:** `pull_out` or a pan that reveals the setting.
- **Events:** each condition lands when the narration names it.
- **Avoid:** a checklist of benefits, three cards in a row.

### Evidence (about 12-26 s)
- **Must:**
  - show, do not state;
  - if a demonstration is claimed, real proof covers at least 15% of the runtime.
- **Primary:** one of
  - `screen_capture`;
  - `terminal_replay`;
  - `voice_compare`;
  - `code_view`;
  - `data_chart` from brief facts.
- **Camera:**
  - zoom 1.8-3.5x on the region, arriving 0.5 s before the narration names it;
  - hold 2-3 s.
- **Events:** a cursor click, a line highlight, a bar growing, a counter, a before/after wipe.
- **Avoid:**
  - a `split` of two labels;
  - narration that describes output the viewer cannot see;
  - three shots of the same type.

### Catch (about 26-34 s)
- **Must:** one honest limit, stated plainly. It can be:
  - the licence;
  - the hardware floor;
  - setup time;
  - a failure rate;
  - the paid plan the workflow still needs.
- **Primary:**
  - `receipt_card` in coral (limit) or amber (caveat);
  - `stat_counter` (the cost);
  - `data_chart` with the catch bar in coral.
- **Camera:** `still` or a slow `push_in`. Leave a 0.25-0.40 s pause in the voice before the reveal.
- **Events:** the coral or amber element lands with `thud` or `beep`.
- **Avoid:** small disclaimer text, or a catch that undoes the payoff without saying who it affects.

### Verdict (about 34-46 s)
- **Must:** a decision rule, "Stick with X if..., switch to Y if...", built only on what was shown.
- **Primary:** `verdict_matrix`. A `stat_counter` recap of the one key measured number may come before it.
- **Camera:** `still`. A landed matrix stays dead still.
- **Events:** row 1 lands, then row 2, then the stamp.
- **Avoid:** a summary card, a checklist of takeaways, new claims.

### Close (last 4-6 s)
- **Must:**
  - pay off the title's promise;
  - one specific bridge or loop line.
- **Primary:**
  - a reprise of the hook `hero` or capture in its final state;
  - then `endcard`.
- **Camera:** `pull_out`.
- **Events:** the carried object reaches its final state; the bridge line lands.
- **Avoid:** "like and subscribe", "comment to get the link", a plain text endcard.

## Format recipes

### A: Cost Shock
Profile rule: open on a verified, dated bill, limit or price card, never a guess; reveal the mechanism and the tested fix.
- **Hook:**
  - `receipt_card` of the dated bill or limit (fact id), with coral on the trap;
  - or `stat_counter` on the price;
  - a `hero` only if its text is that fact.
- **Setup:** `split` "what you pay / what you use", or a `data_chart` of plan tiers. Name the tier and the billing basis.
- **Evidence:**
  - a `data_chart` stacked bar of what consumes the quota (the mechanism);
  - then the tested fix as `screen_capture` or `terminal_replay`.
- **Catch:** `receipt_card` in amber: the hardware, time or licence the fix needs.
- **Verdict:** `verdict_matrix`: "Stay on X if... / Switch to Y if...".
- **Close:** a before/after `stat_counter` reprise, then `endcard`.
- **Sound:** music `news` or `tense`.
- **Watch:**
  - separate licence, subscription, hardware and time;
  - never "free" without a qualifier.

### B: Real Workflow Experiment
Profile rule: one standardized workload under a visible constraint, on named hardware and plan; unedited readouts, never simulated output; report the result, failures and setup time.
- **Hook:** `screen_capture` of the result under the constraint, or a `split` of constraint vs result with a `stat_counter` of the measured number.
- **Setup:** one shot naming the workload, hardware, plan and fairness rule (`receipt_card` or `split`).
- **Evidence:**
  - unedited `screen_capture` or `terminal_replay` readouts;
  - a `stat_counter` of the measured time;
  - a `data_chart` of the runs.
- **Catch:** failures, setup time or hardware floor (a `data_chart` with the failure bar in coral, or a `stat_counter`).
- **Verdict:** `verdict_matrix`: who this workflow fits, and who it does not.
- **Close:** the result again, then the bridge.
- **Sound:** music `upbeat`/`chill` (P02, P03) or `news`/`tense` (P01, P04).

### E: Tool Battle
Profile rule: identical inputs, settings and measure; all tool names on screen; end on a decision matrix; disclose paid or affiliate access; an affiliate never picks the winner.
- **Hook:** `split` with both tool names and the identical-input label, or a blind A/B challenge.
- **Setup:** a `receipt_card` per tool (price, licence, tier), then a `split` showing identical settings.
- **Evidence:**
  - `voice_compare` (real samples, music at zero);
  - or side-by-side `screen_capture`;
  - a `data_chart` of measured results.
- **Catch:** the free tier's terms or commercial-licence trap (`receipt_card`, coral).
- **Verdict:** `verdict_matrix`: "Use X when... / Pay for Y only when...".
- **Close:** the reveal of the blind pick, then the bridge.
- **Watch:** never hold back tool names as retention bait.

### F: Impossible-Looking Result
Profile rule: frame 0 is the finished artefact; unpack the exact stack within 0.5-1 s; say "made with code" only if no non-code assets are composited.
- **Hook:**
  - the `hero` or a `screen_capture` of the finished result at frame 0;
  - a stack label (tool name) lands by 1 s.
- **Setup:** `code_view` of the real file that drew it (hashed), or the `code_to_motion` hero.
- **Evidence:**
  - the `code_view` line highlight becomes the same element in the result (object carry);
  - a `data_chart` if a chart was promised;
  - a `stat_counter` of the render time from a fact;
  - a `terminal_replay` of the render command when captured.
- **Catch:** `receipt_card`: what it took to author (an existing AI plan, local hardware, review time).
- **Verdict:** `verdict_matrix`: when code beats the alternative, and when it does not.
- **Close:** the hero reprise in its final state, then the bridge.

## Worked example: VIDEO_01 re-planned (Format F)

Title: "This Animation Was Built With Code, Not an AI Video Generator".
- **Promise:** an animation, and proof that code built it.
- **Payoff:** the viewer has seen the code, the animation it made, and when the approach is worth it.

**What failed:**
- a `split` of two labels, "Finished chart" vs "Scene code";
- icon and checklist cards;
- about 25 s of licence detail;
- no proof;
- hook narration of about 4 s inside a 3 s beat.

**A plan that meets this skill** (fact ids f1... and asset ids are placeholders; they must exist in the request):

| t (s) | Role | Shot | Content |
|---|---|---|---|
| 0.0 | hook | `hero` `code_to_motion`, or `data_chart` | The finished chart building at frame 0; "Built with code" lands at 1.0 s |
| 3.0 | setup | `code_view` | The real scene file (hashed CODE asset); the line that sets the bar heights lights up |
| 6.0 | setup | `data_chart` | The lit value becomes the first bar (object carry) |
| 9.0 | setup | `receipt_card` | What an AI video generator costs or limits, from fact f1 (named, never shown) |
| 12.0 | evidence | `terminal_replay` | The real render command and output (DEMO_CAPTURE); proof may hold 5 s |
| 17.0 | evidence | `stat_counter` | Render time or frame count from fact f2 |
| 20.0 | evidence | `code_view` | Change one value; the next shot shows the chart change |
| 23.0 | evidence | `data_chart` | The changed chart: same code, new result |
| 26.0 | catch | `receipt_card` (amber) | Authoring used an existing AI plan plus local PC time (f3) |
| 29.0 | catch | `kinetic` | One line: who this is not for |
| 31.5 | verdict | `verdict_matrix` | "Use code when... / Use a generator when..." (from what was shown) |
| 34.5 | verdict | `split` | One concrete case per side, named in words only |
| 37.5 | close | `hero` reprise | The chart in its final state |
| 40.5 | close | `endcard` | One bridge line; ends near 44 s |

Every plain shot holds 3.0 s or less; only the real replay holds longer. The plan runs about 44 s. To reach 48-56 s, add evidence shots from real proof. Never stretch holds.

Scope the claim: "this animation was built with code" is true only if the animation contains no capture or image. The Kokoro voice is separate audio. Say "the visuals", not "this whole video", unless that is also true.

## Fallbacks when assets are missing

- **No DEMO_CAPTURE:**
  - no `screen_capture`, `terminal_replay` or `voice_compare`;
  - `claimsDemonstration: false`;
  - lead with a `hero`;
  - build evidence from `data_chart`, `stat_counter` and `receipt_card`;
  - add `code_view` if a hashed file exists.
- **No numeric facts:** no `data_chart` or `stat_counter`. The brief lacks an artefact and should be HELD.
- **No hero listed:** `hook_result` plus the strongest proof shot within the first 3 s.
