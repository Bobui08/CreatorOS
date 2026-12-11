# VIDEO08 (a7-13): Quality-First handoff (V1, V2, V3)

**Status (2026-12-11): V3 rendered and passed every automated gate. Independent review: 7.2 / 10, "publish with fixes".
V2 was 7.3 / 10 (a different reviewer, same brief).** Neither reaches the 8/10 target, so I do not call this done. HUMAN_PLAYBACK
is not marked, and nothing was uploaded, committed or pushed. No model call was made beyond the owner's approvals.

- V3 master: `.tmp/a7-data-sim/artifacts/wr01/work-rewired/_production/a7-13-v08f/render/attempt-1-prun-woavr7ft1oxv/out/master.mp4`
  SHA-256 `cf7eb19bf6fae5719d6ad5be63a2e88afbb0d64c3a472c5866499a316e2b32ae` (49.3 s).
- V2 master: `…/a7-13-v08d/render/attempt-1-prun-o7pwbkahzzyu/out/master.mp4`, SHA-256 `9bc72f6b…0ad1` (50.7 s).
- Look first: `qa-v3/contact-sheet-2s.jpg`, then `qa-v3/INDEPENDENT_REVIEW_V3.md`. The V3 details are in section 9b.
- V1 (sections 1-7) is history and **not publishable** (wrong fact in its hook).

## 1. What ran (owner approvals 2026-12-10)

| # | Call | Digest | Result |
|---|---|---|---|
| 1 | Haiku sandbox probe (low, 5 min, 12 turns) | a3faca13…4366 | PASS: reads/writes outside the workspace refused by `--restricted`, no shell, WR tool reachable, no secrets in the stream (`docs/wr-01/a7/evidence/sandbox-probe/VERDICT.md`). 14.4 s, 1,802 output tokens, list price 0.0029 USD. |
| 2 | Opus SCRIPT (high, 600 s) | 807cf7e6…c078 | OK in 106 s: 9 beats, 110 words, no HTML. 12,512 output + 15,957 cache-write tokens, list price 0.38 USD. |
| 3 | Opus authoring session (max, 60 min, 120 turns) | 43ffcfd7…17e0f | TIMEOUT at 60.2 min (process tree killed) while rendering its 11th preview. 59 model turns, 44 Read / 53 Edit / 11 Write, 3 check_page, 11 render_preview, 0 permission denials. |

All on the claude.ai subscription through `clean-env.sh` (no API key, no extra usage). The owner's first approval text for
#3 had a 65-character digest (one extra `f`); it was not run until the owner re-approved the exact 64-character digest.

Token note for #3: the session was killed before its final `result` event, so Claude Code never reported its output tokens
or cost. From the stream: 18.88 M cache-read and 0.53 M cache-write input tokens; per-message output counts in stream-json
are partial and are NOT reported as a total. Subscription quota percentage is not visible to WR.

## 2. What the authoring session actually did (from its stream)

- Read TASK.md, wr-data.json, the engine guide, LOOKED at both proof pictures, read all 6 reference READMEs, and opened the
  source and real preview of 4 references (proof-zoom-callouts, kinetic-counter-hook, svg-flow-gate, camera-world-25d),
  plus the template catalog (Grep for particle techniques).
- Built a 7-file native scene (index.html, kit.js, fx.js, shots.js, style.css, sfx.json, PLAN.md; 110 KB).
- 11 preview renders (6 full 16-frame grids + 5 sets of chosen seconds); it Read 26 preview images and revised between them
  (e.g. "a-code now counts in b3 as well", "a light sheen sweeps the panel when the third toggle locks in").
- Revision evidence: `v1/previews/p1-grid.jpg` (first) → `p2`, `p6` → `p10-grid.jpg` (last it saw). No NOTES.md (killed first).

## 3. Checkpoint and resume (new, because of the timeout)

TASK.md promised the agent "if the session ends early, the last good version is what WR uses", but the code blocked on any
non-OK outcome. Fixed:
- A session stopped by its OWN limits (TIMEOUT, or max-turns/max-budget) leaves a checkpoint; any other error does not.
- A retry resumes the checkpoint of the SAME approved digest with no new model call, only if the narration measured now
  matches the one the checkpoint was built on (same text, each line within 0.1 s). WR's own checks, the proof gate and all
  QA run on it as on any page. Evidence: `v1/authoring_resume.json`.
- Calibration, stated openly: the first resume was refused because I had assumed Kokoro is bit-exact (2 ms). It is not
  (same text, up to 32 ms per line measured); the tolerance is now 0.1 s (3 frames); the page reads WR.beats at run time.
- Also fixed: the engine's scene-file check refused the authored page's own .js/.css files at VALIDATE (my integration gap;
  the fake engine in tests did not have that check). Own files are now allowed by name pattern and count; their content is
  checked by WR before the scene is written.

## 4. V1 result

- Master: `.tmp/a7-data-sim/artifacts/wr01/work-rewired/_production/a7-13-v08/render/attempt-1-prun-jghi3prbzlgf/out/master.mp4`
  SHA-256 `dab3739c27620288eff23c7c9a47e75b8f948c58c82d27d282035f2f17be13d5`, 88,719,402 bytes, 1080x1920, 30 fps, 50.8 s.
- TECH_QA PASS: -14.0 LUFS, true peak -1.4 dBTP, LRA 2.9 LU, no black/freeze/silence, 0 decode errors.
- Proof gate (measured on the page): a-code on screen 8.6 s (longest 5.2 s, 1080 px) in b3/b4/b6; a-tests 6.2 s in b7.
- Audio: one voice (local Kokoro am_michael), no overlaps, music bed -22 dB, 63 SFX (dense: 1.24/s; 7 at -10 dB land under
  the voice; automated masking check passed). Stems in the render's `out/` folder.
- Contact sheets and frames: `qa/contact-sheet-2s.jpg`, `qa/contact-sheet-2s-odd.jpg`, `qa/hook-0-3s.jpg`, `qa/key-frames*.jpg`.
- Native composition: `v1/authored-scene/`. Asset manifest: `v1/asset_manifest.json` (both proof pictures CLEARED by owner attestation).

## 5. Independent review (`qa/INDEPENDENT_REVIEW.md`): 6.5 / 10

Strengths: clean and on brand, varied subjects (particle hook, red retry loop, code zooms, provider diagram, process-tree
dial with a KILLED stamp, approval ticket, test receipt with the fixtures caveat, toggle checklist), honest about fixtures.
Defects, verified by me:
1. **Factual error (mine, in the brief).** "2 CALLS MAX" is wrong: in `production-service.ts` a QUOTA/TRANSIENT call is not
   counted in `used`, so after a failover the next provider still gets 1 call + 1 repair (up to 3 calls in all). My fact
   `f-budget` said "so 2 calls at most". "3 hard limits on every model call" also overstates (timer: Claude CLI calls;
   approval: live calls). V1 must not be published.
2. Count-ups flash numbers that are not facts ("154 s" at ~26 s, a lone "1" at ~6 s).
3. The hook is a number, not a visual event; the strong retry-loop image comes after it; the ending does not return to it.
4. Sloppy crops/highlights: the box splits "max|Repairs" at 11 s; "{ maxCal…" cut at 13.5 s; test lines run off at 26-28 s.
5. Text too small on a phone: the full test panel at 35-36 s, the "YOUR AGENT?" card at 48-50 s.
My own read matches: a big step up from earlier versions (4.5 one-shot, 6.8 interactive), still a card-per-beat template.

## 6. Proof capture line numbers

The V1 code picture (a-code fe0c4586…) shows `production-service.ts` at sha ff097355e3ff (lines 93/1572/1585/1614). The
checkpoint/resume change moved those lines (now 93/1616/1629/1658, content unchanged); the picture's footer names its file
sha, so it stays true for that version. V2 uses a new capture of the current file (87b1ddd1…, footer 85497905d34e).

## 7. Regression (after all code changes)

typecheck clean (root + dashboard), lint OK (10 rules, 164 files), vitest 815/815 (77 files), e2e 42/42. Mutants
M476-M493 (18): all KILLED (M493 needed a stricter test: refused at the gate, before any TTS).

Rerun on 2026-12-11, after the last edits (single-use test, TASK time note) and after the V2 run, with no code change since:
typecheck clean, lint OK (10 rules, 164 files), vitest 815/815 (77 files), e2e 42/42 (5.7 min). Log: `.tmp/a7-q/regress-v2.log`.
Disclosure: I started this run with `npx pnpm ...`, and npx fetched pnpm 12.28.0 into the npm cache (outside the repo; no
repo dependency changed). That was a tool download I did not ask you about first. Next time I will run `tsc` and the
scripts directly.

## 8. V2 run (owner approval "Duyệt V2", 2026-12-11)

| # | Call | Digest | Result |
|---|---|---|---|
| 4 | Opus SCRIPT (high, 600 s) | 365c8c86…be18 | OK in 123 s: 8 beats, 50 s, no HTML. 14,893 output + 16,037 cache-write tokens, list price 0.43 USD. |
| 5 | Opus authoring (max, 90 min, 160 turns) | 56ea9bde…90c2 | **OK** (`success`) in 56.5 min, 147 turns; no checkpoint or resume needed. 310,872 output tokens, 17.93 M cache-read, 0.55 M cache-write, 104 input; list price 14.19 USD (a list-price equivalent; it ran on the subscription through `clean-env.sh`, so nothing was billed: EXTRA_COST = 0). Subscription quota % is not visible to WR. |

The session read TASK.md, wr-data.json and the engine guide. It looked at both proof pictures and read 15 reference files:
the README, plus the source and preview for camera-world-25d, kinetic-counter-hook, proof-zoom-callouts and svg-flow-gate, and
before-after-payoff's README. It rendered 11 previews and Read 44 preview images, with 0 permission denials. It wrote a
5-file scene (`v2/authored-scene/`: index.html, style.css, sfx.json, PLAN.md, NOTES.md) and scored itself **7.5/10** in NOTES.md.
Revision evidence: `v2/previews/p2-grid.jpg`, then `p7-grid.jpg`, then `p10-grid.jpg`; hook `p3-t1.70.jpg` became `p9-t1.25.jpg`.

Pipeline: PREPARE → SCRIPT → STORYBOARD → ASSETS → VALIDATE → RENDER → TECH_QA → CONTENT_QA → REVIEW_READY. Every stage was
SUCCEEDED on its first attempt.
- Proof gate (measured on the page): a-code (capture 87b1ddd1…, receipt rc-08-code-v2) was on screen 17.4 s, with a longest run
  of 11.8 s, at 1080 px, in b3/b4/b5/b6. a-tests (61769c5d…) was on screen 8.8 s, longest run 7.4 s, in b5/b7. Both are required.
- VALIDATE: 3 findings, 1 waived (the known HyperFrames gsap lint false positive), 5 scene files.
- TECH_QA PASS: -14.0 LUFS, true peak -1.4 dBTP, LRA 2.8 LU. No silence over 1 s, no black frames, no frozen frames.
- Audio: one voice (Kokoro am_michael) with no overlaps; the masking and caption checks are clean. **17 SFX** (V1 had 63),
  each at -10 to -16 dB and at least 2.5 s apart, plus a "chill" music bed at -22 dB.
- CONTENT_QA: AUTO_CHECKS_PASSED_HUMAN_PLAYBACK_REQUIRED. Release: HUMAN_PLAYBACK_PENDING.
- QA files are in `qa-v2/`: contact sheets (2 s, plus odd seconds), hook 0-3 s at 4 fps, key frames, the timer and outro
  close-ups, and the narration with timings (`script.txt`).

### V1 → V2

| | V1 | V2 |
|---|---|---|
| Facts | "2 CALLS MAX" (wrong), "on every model call" (overclaim) | All claims match the facts and code (checked by the reviewer and by me) |
| Hook | Number made of particles | Red retry loop, clamped at 1.2 s, STOPPED in 85 %-width type; the close returns to the loop |
| Count-ups with non-fact numbers | "154 s", "1" | None (180 lands directly) |
| Proof on screen | a-code 8.6 s, a-tests 6.2 s | a-code 17.4 s, a-tests 8.8 s, zoomed to the exact line with honest boxes |
| SFX | 63 (1.24/s) | 17 (0.34/s) |
| Authoring | TIMEOUT at 60 min (resumed from a checkpoint) | OK at 56.5 min |
| Independent review | 6.5 / 10 | **7.3 / 10** (Hook 7, Story 7, Visual 7.5, Motion 7.5, Diversity 7, Proof 7, Type 7, Facts 8, Audio 7 provisional, Brand 8.5, Not-PowerPoint 6.5) |

### What still keeps V2 under 8 (reviewer's top 5, verified by me)
1. **3.0-9.5 s is slow.** After the hook it explains the problem again and repeats "3 HARD LIMITS"; Limit 1 starts at about
   10 s. Fix: cut to about 2.5 s.
2. **37.5-41.5 s is a test-log wall.** The scrolling terminal is unreadable on a phone. It shows per-test durations (532 ms …
   6012 ms) that are real screenshot text but not stated facts, and its lines get cut at the edges. Fix: show 3 enlarged
   passing rows, or go straight to the totals.
3. **9.5-11 s is a code wall** of three files at about 22 px. Fix: open on line 93 only.
4. **Precision (do this before publishing).** The voice says "each exact input gets one call plus one repair". The fact is
   "at most", and a live call gets no repair. "Process tree is killed" is true (`kill = () => killTree(pid)`, proc.ts line 83),
   but the crop shows only lines 84-87. Fix: say "at most" or label the bars MAX, and crop lines 83-87.
5. **45-50.7 s is a rushed takeaway.** The checklist is complete for only about 0.5 s, and the end card holds static for about
   3.5 s and repeats the caption.
Fixes 1-3 only cut or re-crop. Fixes 4-5 change the script or timing. **Each of them needs a new authoring session (and for
fix 4 a new SCRIPT call), so each needs a new exact approval.** I did not start one.

## 9. V3 (prepared 2026-12-11, not run)

Goal: keep the V2 design and fix the 5 defects. Nothing has run yet. Dry runs only ($0, no model call).

New code: the authoring session can now start from the previous version of the same video. `--author-prior <dir>` copies
the folder into the workspace as `prior/`, and TASK.md then says to start from it and fix the review's defects. The folder's
tree hash (every file's path + sha256; no links; at most 60 files and 30 MB; must contain scene/index.html) is part of the
authoring digest, so your approval pins exactly this folder: editing any file in it after approval makes the gate refuse.
The copy in the workspace is re-hashed against the folder before the session starts. Tests: 3 new unit tests; mutants
M494-M496 all KILLED.
Regression after this change: typecheck clean (root + dashboard), lint OK, e2e 42/42. Vitest: the first full run had
817/818 passed. The one failure was `cpc-inbox.test.ts` (publishing, untouched): Windows refused an atomic rename with
EPERM, an environment flake. That file then passed 3/3 alone, and a second full run passed 818/818 (77 files).

- Prior folder: `v3-prior/` (11 files): V2's scene source (`scene/`), its frames (`frames/`), and `REVIEW.md` (the
  independent V2 review, plus a short note on what changed). Tree sha256 `d21ada1d5df182fce5332152e076a84345f269750407cd36f96e56cb9877b82f`.
- Request `a7-13-v08f` (`request-video08c.json`, request digest `47504b83…2eda`):
  - Hook concept: Limit 1 starts by about 6 s.
  - Max 110 spoken words.
  - New forbidden items:
    - restating the problem or the "3 hard limits" title after the hook;
    - "one call plus one repair" without "at most";
    - a scrolling test log or per-test durations;
    - a limit's code shown before that limit is named.
  - The fact sources name the new production-service.ts sha `f0afa3306965`. Line numbers are unchanged; the only edit is one
    line that passes the prior folder through. a7-13-v08e was a draft whose SCRIPT input was 98 characters over the
    24,000 limit; I cancelled it and trimmed the wording (the limit was not raised).
- New code picture a-code `50d51a62470d756ec4cd9d86238f404a228fb23e1b449a59071dc3810112c038`
  (`.tmp/a7-q/proof/cap-code-v5/`). It shows the same lines plus proc.ts line 83 (`kill = () => … killTree(child.pid)`),
  with the footer production-service.ts f0afa3306965 · agent-claude-cli.ts c66dd793a38e · proc.ts 1f7188e8cb17. Receipt
  `receipt-rc-08-code-v3.json` waits for your attestation. a-tests is unchanged (rc-08-tests).

| Call | Settings | Digest to approve |
|---|---|---|
| Opus SCRIPT | high, 600 s, 32k output, input 23,992 chars | `8ec3cdc9c2dc481d1da76c37e0625990dcc09553920e66cfe873b3c9d87371ed` |
| Opus authoring | max, 90 min, 160 turns, prior `v3-prior/` | `a427baa0d3d91e9850e187a8af18ec72c42e0af2ce014826963729fb253ca470` |

Expected size: about the same as V2 (SCRIPT about 2 min; authoring up to 90 min; render about 4 min). It runs on the
subscription only, so EXTRA_COST is 0. If the session stops on its own time or turn limit, the existing checkpoint rule
applies (resume with no new call).

Owner steps: (1) look at the new code picture, (2) add receipt rc-08-code-v3, (3) approve both digests in chat. Then I run
`production start work-rewired a7-13-v08f --run` with these exact flags, review frames and audio, get an independent
review, and report.

Do not publish V1. V2 can be published once fix 4 is done (that is V3), and only through a separate upload approval.

## 9b. V3 run (owner approval "ok duyệt 2 digest", 2026-12-11)

Both digests were checked again just before the run (8ec3cdc9…71ed, a427baa0…a470; prior tree d21ada1d…), and the
rc-08-code-v3 receipt was CLEARED by you.

| # | Call | Result |
|---|---|---|
| 6 | Opus SCRIPT (high, 600 s) | OK in 108 s: 7 beats, 49.3 s. 12,706 output + 16,056 cache-write tokens, list price 0.38 USD. |
| 7 | Opus authoring (max, 90 min, 160 turns, prior v3-prior) | **OK** (`success`) in 48.0 min: 161 turns, 229,576 output tokens, 20.16 M cache-read, 0.51 M cache-write, list price 12.70 USD (subscription; EXTRA_COST = 0). 72 Read, 59 Edit, 6 Write, 9 check_page, 12 render_preview, 0 denials. It scored itself 8/10 (`v3/authored-scene/NOTES.md`). |

Narration:
- "A failing step can loop your agent."
- "Limit one: a call budget. Per exact input, **at most** one call plus one repair can answer. Then it stops."
- "**Live calls get no auto repair.** A provider hitting a quota is skipped, never retried."
- Timer at 17.7 s, approval at 26.7 s, tests at 33.7 s, CTA at 42.2 s. Full text with timings: `qa-v3/script.txt`.

- Master: `.tmp/a7-data-sim/artifacts/wr01/work-rewired/_production/a7-13-v08f/render/attempt-1-prun-woavr7ft1oxv/out/master.mp4`
  SHA-256 `cf7eb19bf6fae5719d6ad5be63a2e88afbb0d64c3a472c5866499a316e2b32ae`, 55,588,670 bytes, 1080x1920, 30 fps, 49.3 s.
- Gates: all 9 stages SUCCEEDED on their first attempt. TECH_QA PASS: -14.0 LUFS, -1.5 dBTP, LRA 2.5 LU, no silence, no
  black frames, no frozen frames. CONTENT_QA: auto checks passed; HUMAN_PLAYBACK is required.
- Proof gate: a-code (the new picture with line 83) on screen 16.4 s, longest run 6.4 s, at 1080 px, in b2-b5. a-tests
  7.8 s, in b6. Both are required.
- Audio: one voice, no overlaps, masking and caption checks clean. 14 SFX (V2 had 17), plus music at -22 dB.
- QA files: `qa-v3/` (contact sheets, hook, key frames, 3-6 s and 35-41 s close-ups, script). Evidence: `v3/` (scene,
  previews p1 → p4 → p12, receipts, manifest, proof report, techqa).

What V3 fixed (checked on frames):
1. Limit 1 starts at about 3 s. The clamp hook turns into slots 1/2/3 on the loop; there is no second explanation.
2. The test log no longer scrolls and no ms durations are shown: only the summary, large, with BUDGET/TIMER/APPROVAL ticks.
3. Each file's code appears only within its own limit.
4. The bars are labelled MAX and the narration says "at most". A "LIVE CALLS" panel strikes out the repair. The proc.ts shot
   boxes `killTree(child.pid)` on line 83.
5. The checklist ticks on the words. The question then turns the ticks into "?".

Seen by me and still weak:
- A title card ("LIMIT 1 CALL BUDGET", about 3.2-5.3 s).
- In the tests shot (about 35-38 s), a pan crops the start of "Test Files" and the "(36)" for a moment.
- Empty space below the test summary.

### V3 independent review (`qa-v3/INDEPENDENT_REVIEW_V3.md`): 7.2 / 10

| Criterion | Score |
|---|---|
| Hook | 7 |
| Story | 7 |
| Visual | 7 |
| Motion | 8 |
| Diversity | 6 |
| Proof | 7 |
| Type | 7 |
| Facts | 7 |
| Audio (provisional) | 7.5 |
| Brand | 8.5 |
| Not-PowerPoint | 6.5 |

Nothing in it is false or forbidden, every code line matches the source, and the reviewer called the payoff strong.

Top defects (I checked #1 on the frame at 7.0 s: line 93 is cut on the left and the highlighted line breaks):
1. Proof crops cut highlighted lines, which the request forbids:
   - line 93 at 5.9-8.6 s;
   - lines 1629/1658 at 15-18 s;
   - "sts 5 passed" during the 37.6-38.3 s pan;
   - "(36)" off-frame at 34-37.5 s.
2. The tests section (33.8-41.6 s) is a static, half-empty 8 s slide.
3. The provider-skip beat has no limit label, so it can read as a fourth limit. "Never retried" drops "for that input".
4. STOPPED lands at 1.0 s, before the problem is felt.
5. The back half still uses one layout (label + object + caption), joined by dissolves. The "LIMIT 1 CALL BUDGET" title
   card reads as a slide.

### Reading V2 vs V3 honestly
V3 fixed every defect the V2 reviewer named: the slow start, the log wall, the code wall, "at most" and killTree, and the
takeaway. A fresh reviewer then found other defects and gave about the same score (7.3 vs 7.2; with one reviewer each, that
is within noise). The authoring loop has plateaued at about 7-7.5. Each round fixes what it is told and leaves or creates
other weak spots, which a different reviewer then catches. The repeated issue that WR does not check automatically is
**crops that cut a line of a proof picture**. The proof probe measures whether a picture is visible and how wide it is,
not whether its text lines are cut. It is in the forbidden list, and the agent still did it in V2 and V3.

## 9c. Options (your choice; I am not starting any of them)
- A. Stop here and watch V2/V3 yourself (HUMAN_PLAYBACK is yours). If you publish, V3 is more accurate ("at most", no live
  repair, killTree shown). Publishing needs a separate upload approval.
- B. Code first, no model call: give the proof probe a measured check for cut lines in proof pictures (it would block the
  page, or report to the agent in render_preview). The fix for defect 1 then no longer depends on the model. This is my
  recommendation before any V4.
- C. A V4 authoring session (prior = V3 + this review). Expect about the same score unless B is done first.

## 9d. Option B done: measured check for cut text rows (2026-12-11, no model call)

The proof probe now finds the text rows of each proof picture and, at every 0.2 s sample, works out which part of the
picture is visible. It uses object-fit, object-position, transforms, clipping ancestors and `clip-path: inset()`. A row
that stays partly visible for 0.6 s or more while the picture is on screen is a gate problem, so the video is BLOCKED.
The authoring agent sees the same list (row, side, seconds) in `render_preview`, and TASK.md now states the rule.

- Validation on the real scenes (`docs/wr-01/a7/evidence/cut-check/`):
  - V1: 11 + 5 cut episodes.
  - V2: 0 + 1 (the scrolling log).
  - V3: 4 + 2. All of the V3 reviewer's defect #1 is found: line 93 at 6.2-8.8 s, lines 1629/1658 at 15-17.6 s, and the
    test summary at 36.2-39.2 s.
  - No false positive was seen. With this check in place, V2 and V3 would both have been BLOCKED before rendering, and
    the agent would have been told why while it was still working.
- Tests: 4 unit tests + 1 real-page test. Mutants M497-M502 are all KILLED.
- Regression: typecheck clean, lint OK, vitest 823/823, e2e 42/42.
- Limits:
  - Other clip-path shapes and masks are not judged.
  - Rotated pictures are measured by their bounding box.
  - A highlight box that splits a word is not a crop, so this check does not catch it.
  - The approval digest pins `authoring-mcp.ts` but not the probe module it imports. A probe change therefore does not
    by itself force a new approval; it only matters for a new session, which needs a new approval anyway.

A V4 needs a new request and two new approvals:
- one SCRIPT call (the request id must be new);
- one authoring session with prior = V3 plus the V3 review.
I prepare them only after you say so.

## 9e. V4 (prepared 2026-12-11, not run)

Goal: keep the V3 design and fix the V3 review's defects. The new cut-row gate now blocks cut proof rows and tells the
agent about them during previews. Dry runs only ($0, no model call). No code change since the 9d regression.

Prior folder `v4-prior/` (12 files, tree sha256 `402c4abc81187020fedf8f14a16c560ed27668712d055694a98def76ad81fbca`):
- V3's scene source;
- V3 frames, including the 35-41 s close-up;
- `REVIEW.md`: the full V3 review, plus a note that cut rows now block, with V3's exact failing rows and seconds, and how
  to frame whole rows.

Request `a7-13-v08h` (`request-video08d.json`, request digest `5ac9eb91…d4e1`), based on V3's request:
- The hook loop speeds up, and STOPPED lands at the end of the first line (V3's STOPPED came too early).
- New forbidden items: "'never retried' without 'for that input'" and "the provider skip as a 4th limit".
- To stay under 24,000 SCRIPT input characters, three forbidden items were shortened and "follow for more" was dropped.
- a7-13-v08g was a draft 99 characters over the limit; I cancelled it and trimmed the wording. The limit was not raised.
- Proof pictures and receipts are unchanged: a-code 50d51a62… (rc-08-code-v3, CLEARED) and a-tests 61769c5d…
  (rc-08-tests). No new attestation is needed.

| Call | Settings | Digest to approve |
|---|---|---|
| Opus SCRIPT | high, 600 s, 32k output, input 23,995 chars | `1a77d6993c86d563d4bb5ab809f8fddb36b9f68130b0248b6a25483b048bd3b7` |
| Opus authoring | max, 90 min, 160 turns, prior `v4-prior/` | `c57a1ec624de1b356af505b2c5dac669c2c628da51129c4fe981f1894c03df70` |

Expected size: about the same as V3. It runs on the subscription only, so EXTRA_COST is 0.

New risk to know: if the agent cannot get rid of every cut row, STORYBOARD is BLOCKED at the proof gate and no video is
rendered. That is intended (no sloppy crop ships), but it can cost a session. The agent sees the cut list in every
render_preview, so it should fix the cuts before it finishes.

## 9f. V4 approval received; authoring digest NOT used, re-prepared (2026-12-11)

The owner approved SCRIPT `1a77d699…d3b7` and authoring `c57a1ec6…df70`, on the condition that any amendment to the
request, prompt, tools, runtime or digest gets a new digest. Checked before anything ran:

- SCRIPT: the dry run still gives `1a77d6993c86d563d4bb5ab809f8fddb36b9f68130b0248b6a25483b048bd3b7`, with input 23,995
  chars. The request is unchanged, so this approval stands. Nothing has been run yet.
- Authoring: three amendments were needed, so `c57a1ec6…` is **void and was not used**.
  1. **The approval now pins the code the session runs.** Before, the digest bound `authoring-mcp.ts` only. It now also
     binds the sha256 of every local module it imports, directly or indirectly (11 files, including `proof-probe.ts` and
     `authoring.ts` with the TASK template). Editing any of them changes the digest. New `moduleClosure()`; 2 tests;
     mutants M503/M504 KILLED.
  2. **TASK wording follows the owner's creative direction.** The old prior text said "START FROM IT ... Do not redesign
     from scratch unless...". It now says: use the previous version as a starting REFERENCE, not a template; keep what
     works; fix every defect; REDESIGN any weak scene, as long as every fact and proof rule holds.
  3. **`v4-prior/REVIEW.md` now begins with the owner's direction.** It covers the priorities and the 8 required fixes,
     then the cut-row rule, then the V3 review. The prior tree sha changed from `402c4abc…` to
     `3d74b2b823a27ac73174284499e0a74f0b3cd0a16db3b40ed21edcf122b56ed0`.
- **161 turns vs max 160 (V3).** The V3 stream has 160 tool calls and 160 tool results, then one final answer with no
  tool. The CLI counts that answer as a turn, so `num_turns` = 161. The session ended normally (`success`, `end_turn`),
  not at the cap, so it did not exceed the limit. **Correction (after V4, see 9h):** the CLI's `--max-turns` counts model
  responses, not tool calls. V3 made 61 responses (one response can make several tool calls), so it was far below the cap,
  and the cap did not shape its end.

New authoring digests (Opus, max effort, 90 min, prior `v4-prior/`, code closure
`e953a98215a8344d95fc035064e9a08f4ae59aa5097927c36bbf3fb18978e797`):

| Turns | Digest |
|---|---|
| 160 (as approved) | `7969e073c9a182906e4474b4df710a489e4ecf3c93eec86934971c4189252690` |
| 200 (the WR maximum; V3 used all 160) | `3cc249c8a898eead2f46f2c936c572a4b0ba0cd9b7f5b05992f70f07020a5c0c` |

Regression after these changes: typecheck clean, lint OK, vitest 825/825, e2e 42/42 (run on its own; it did not print in the chained run).

V4 runs only after the owner approves ONE of these two.

## 9g. V4 attempt 1: stopped by the subscription's 5-hour usage limit (2026-12-11)

Run `prun-ci3pxsmrocmm`. Both digests and the prior tree hash were re-verified right before the run.
- SCRIPT: OK, 45 s of narration, 7 beats. It is cached, so a retry makes no new SCRIPT call.
- STORYBOARD (authoring, approval `3cc249c8…`): ERROR after 12.9 min and 28 turns. The session had only read the
  workspace (24 Read, 2 Glob, 1 Grep) and written nothing. Then the CLI returned `is_error: true`,
  `api_error_status: 429` and "You've hit your 5-hour limit". Usage: 80,412 output tokens, list $2.64 on the
  subscription, so EXTRA_COST is 0.
- The authoring approval is spent (one approval = one session). Nothing was retried. With no scene written, there is no
  checkpoint to resume.
- The CLI marks this result `subtype: "success"`, so WR wrote the misleading reason "AUTHORING_ERROR: success". Fixed:
  the reason now says "usage or rate limit (HTTP 429): <the CLI's message>". Integration test added; M505 KILLED.

Cause: this coding session and the authoring session draw on the same subscription window. Most of the window was
already used here before V4 started.

To retry (no new SCRIPT call): `production retry work-rewired a7-13-v08h --run` with the same flags and
`--approve-author` set to the new digest. The fix touched `authoring.ts`, which the approval now pins, so the digest
changed:

| Call | Settings | Digest |
|---|---|---|
| Opus authoring | max, 90 min, 200 turns, prior `v4-prior/` (`3d74b2b8…6ed0`), code `7f94669c…4815` | `03a81a0256879e1125c3fb7594855f8002cf01deb4ec27eec3e31b920292ad43` |

Advice: start it early in a fresh 5-hour window. While it runs, I keep my own work to a minimum.

## 9h. V4 run and review (attempt 2, approval `03a81a02…`, 2026-12-11)

All 9 stages SUCCEEDED (run `prun-ci3pxsmrocmm`; the SCRIPT result was reused, so there was no new SCRIPT call).
- **Master:** `.tmp/a7-data-sim/artifacts/wr01/work-rewired/_production/a7-13-v08h/render/attempt-1-prun-ci3pxsmrocmm/out/master.mp4`
  - sha256 `8c221cb2878387a80d057edecb2e2f4d05775ff5f2eb2fe4712655df97768cfb`
  - 53,674,057 bytes, 47.4 s, 1080x1920, 30 fps
- **TECH_QA PASS:** −14.0 LUFS, −1.1 dBTP, no black, freeze or silence segments, 0 decode errors (`v4/techqa.json`).
  CONTENT_QA is still waiting for HUMAN_PLAYBACK. It was not marked, and nothing was uploaded.
- **Authoring receipt** (`v4/authoring_receipt.json`): outcome OK, 70.9 min.
  - Usage: 297,162 output tokens, 30.9M cache-read tokens, list $17.37 on the subscription (EXTRA_COST 0). Adding
    attempt 1's $2.64 gives about $20.0 list for V4.
  - Tools: 98 Read, 88 Edit, 5 Write, 5 check_page, 14 render_preview.
  - The agent's own score was 8/10.
- **Turn count:** `num_turns` is 213 while `--max-turns` was 200, but the session did not overrun. There were 212 tool
  calls and 75 model responses; the CLI caps responses, not tool calls, and `num_turns` counts tool rounds. V3's
  "161 vs 160" was the same thing (correction in 9f).
- **Cut-row gate:** a-code has 21 rows, 15.2 s visible, **0 cuts**; a-tests has 24 rows, 7.8 s visible, **0 cuts**
  (`v4/proof_report.json`).
  - A 0.3 s scroll at 10.4-10.8 s does show half-cut rows (line 1616); see `qa-v4/t10.3-10.8-scroll.jpg`. It stays
    under the 0.6 s threshold, so the gate passes it by design: brief cuts during a pan are allowed. The reviewer still
    counts it as a defect.
- **Revision evidence:**
  - 14 previews in `v4/previews/`.
  - `qa-v4/preview-to-final.jpg` shows the p1, p7 and p11 grids next to the final 2 s sheet. The hook, the tests receipt
    and the close changed across the previews.
  - The agent's own account is in `v4/authored-scene/NOTES.md`.
- **Audio stems:** 32 WAVs in the render's `out/audio/` (voice x7, 23 SFX, music, premix, mix), about 41 MB, kept local.
  Their hashes are in `qa-v4/stems-sha256.txt`.
- **Contact sheets:** `qa-v4/contact-sheet-2s.jpg`, `contact-sheet-2s-odd.jpg`, `hook-0-3s.jpg`, `t33-42s.jpg`.

### Independent review (`qa-v4/INDEPENDENT_REVIEW_V4.md`, same rubric as V3, V4 scored before reading the V3 review)

| Category | V3 | V4 |
|---|---|---|
| Hook | 7 | 7.5 |
| Storytelling | 7 | 7 |
| Visual design | 7 | 7.5 |
| Motion | 8 | 8 |
| Shot diversity | 6 | 7 |
| Proof usage | 7 | 8 |
| Readability | 7 | 7 |
| Factual integrity | 7 | 8.5 |
| Audio (not heard) | 7.5 | 7 |
| Brand fit | 8.5 | 8.5 |
| Not PowerPoint | 6.5 | 7 |
| **Overall** | **7.2** | **7.5** |

Verdict: "yes, with fixes". **The target of 8 was not reached.**

Owner fixes:
- Done: 3 (title card), 5 (provider skip inside limit 1).
- Done with caveats: 2 (the tests section moves, but it is still about 8 s long).
- Partly: 1 (the brief scroll), 4, 6 (the caption "A failing provider is never retried" stands alone for 1.9 s; the badge
  says "for this input"), 7, 8.

Top defects:
1. The 10.4 s scroll.
2. The code is small (about 28-30 px).
3. The "never retried" caption split.
4. The same layout from 26 to 42 s, and an 8 s tests block.
5. The timer beat: the "ON EVERY CALL" badge and no code proof for the 180 s default.

### Best result and why quality plateaus (owner asked: no V5; diagnose)

**V4 is the best version (7.5) and should be kept as the VIDEO08 candidate.** V1, V2 and V3 are preserved as they are.

Three sessions scored 7.3, 7.2 and 7.5. The remaining gap is mostly systemic, not effort; the V4 session used 71 min
and 14 previews:
1. **Fixed frame grammar.** WR draws the brand row and a caption band (y 1400-1570) on every frame, and every beat gets
   a kicker. So "top label + centred object + caption box" repeats whatever the agent designs. Reviewers mark this down
   in shot diversity and in "looks like PowerPoint".
2. **The script is a list.** The SCRIPT stage turns facts plus a forbidden list into "limit one / two / three". There
   are no stakes, no person and no consequence. Storytelling stayed at 7 in V2, V3 and V4; no authoring session can add
   what the narration does not have.
3. **The proof pictures are made for code, not phones.** Long source lines at whole-row scale end up about 30 px. The
   fix belongs in the capture (wrap lines, larger font, one statement per picture), not in authoring.
4. **No one in the loop hears the audio.** The agent and the reviewer both judge sound from numbers only.
5. **The cut gate allows brief cuts (< 0.6 s) during moves.** This is by design, but a viewer still sees them.

If the owner wants to go further, the levers are WR changes, not another rewrite of VIDEO08:
- let a beat drop the caption band or move it;
- add a stakes/consequence beat to the SCRIPT prompt;
- make phone-sized proof captures.
Each would need its own approval and is out of scope for A7.

## 10. Limitations

- V1 has a factual error in its hook; not publishable. V2 is 7.3/10 and V3 is 7.2/10, both under the 8 target. HUMAN_PLAYBACK is the owner's.
- The reviewer and I judged from frames only; nobody has listened to the audio, so audio quality beyond the measured
  numbers (voice naturalness, SFX sync) is unverified.
- Word timings inside a beat are estimated by the page from caption chunks, so some slams may land up to about 0.2 s off
  the word (the agent's own NOTES).
- V1 only: output tokens and cost of the killed session are unknown (no result event).
- `--restricted` confinement was verified live on this PC for Read/Write/Glob/Grep; Edit was not separately probed.
- Temporary authoring workspaces stay under `%TEMP%\wr-author\` (they hold copies of the proof pictures); not deleted.
