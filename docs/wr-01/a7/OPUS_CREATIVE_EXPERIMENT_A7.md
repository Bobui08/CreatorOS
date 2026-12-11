# WR-01.A7: Opus 5.5 creative experiment and audience-first mode (prepared, NOT run)

Date: 2026-12-10. Status: **prepared, no model call made**. The call needs its own exact owner approval (one approval = one call).

## 1. Why B5 looked like a slide deck: diagnosis

| Cause | Verdict | Evidence |
|---|---|---|
| A. Model | **Not proven** | Sonnet followed the brief closely. Nothing shows the model was the limit. |
| B. Prompt and brief | **Yes** | My B5 brief asked for code, render times and a test render. Pack note `format-F.md` says to show "the real thing that made it, usually a code_view" and a render receipt. That is an engineering proof video, not an audience video. |
| C. Compiler | **Yes** | `scene-shots.ts` builds every shot as a heading plus one centred panel. Pictures were capped at 860 px tall inside a window frame on black, so about half the frame stayed empty. The 4 heroes are all particle effects. |
| D. LumReels | **No** | LumReels renders any HTML/GSAP. The Kokoro V2 video scored 7.4 on the same engine. |
| E. QA and provenance | **Partly** | The compiler drew sha256 bars, source footers and "real output" badges on screen. The proof belongs in the receipts. On screen it reads as internal noise. |
| **Overall** | **F: B + C + E** | A is still open. The model comparison in section 4 is the test for A. |

## 2. What changed (minimal, reuses the existing pipeline)

**Model selection.** Production used to hard-code Sonnet: `liveAgentConfigs` defaulted to `claude-sonnet-5-5`, and the CLI never passed another model. It now takes two flags:
- `--claude-model claude-sonnet-5-5|claude-opus-5-5`. Allowlisted; Sonnet stays the default.
- `--claude-effort low|medium|high|xhigh|max`. Passed to the Claude CLI as `--effort`.

Both flags are in the argv, so they are part of the approval digest. An approval for one model and effort can never run another.

**Budget cap.** The `--max-budget-usd` list-price cap is $0.5 for Sonnet and $2 for Opus. Opus list price is $4 / $20 per MTok against Sonnet's $2 / $10, and it thinks more at high effort.

**Receipt.** The receipt now records `usage.servedModels`: the model or models that actually answered, read from the CLI's `modelUsage`.

**Mode A / Mode B.** The brief has a new optional field, `brief.mode`:
- `ENGINEERING_BENCHMARK` is the default. Nothing changes.
- `AUDIENCE_FIRST` (Mode B) changes four things:
  - The pack note `mode-audience.md` (81 words, hash-pinned) replaces the format note. It says: US creator viewer, result first, one practical takeaway, no internal numbers or hashes, code only when the viewer must read it, every shot new, end on the payoff.
  - Pack order: story roles, payoff and close tools, and charts come first. Particle heroes and receipt cards come last, so they are what the budget cuts. For video06 that drops all 4 hero notes and keeps role-close, endcard, hook_result and split.
  - Screen captures and images use the whole stage: up to the stage height minus 40 px (about 1,200 px with the default caption area) instead of a maximum of 860 px, and frame width minus 40 px.
  - No sha256 is drawn on screen. The lineage and receipts keep every hash.

All evidence, rights and wording gates are the same in both modes.

**Tests and mutants.**
- New tests: model/effort digest, served model, pack order, full-stage pictures.
- Mutants M461 to M467: 7/7 KILLED. Evidence: `docs/wr-01/a7/evidence/mutation-opus/opus.md`.

## 3. Mode B video: "This Chart Came Straight From a 6-Row CSV"

**Slot.** Plan v2 slot `a7-06-w3-s13`, READY. The plan itself is unchanged.

**Request.** Request `a7-06-video06` (`docs/wr-01/a7/video06/request-video06.json`):
- AUDIENCE_FIRST, 32 to 42 s, at most 90 words.
- Six facts.
- 20 forbidden lines, including: no time claims, no "real data", and no "follow for more".

**Assets.** All are our own and made locally. The data is made up, with no PII.

| File | sha256 |
|---|---|
| `video06/sample-week.csv` (6 rows: hours per week) | `aa48e2eb…6c24` |
| `video06/sample-week-edited.csv` (one edit: Email 6 to 2) | `220b5d75…52fb` |
| `video06/csv-chart.mjs`: the chart template (reads the CSV as is; draws one bar per row; no dependencies, no network) | |
| `a-chart-a`: capture of the template from the original CSV (1080x1540) | `316800ba…cf89` |
| `a-chart-b`: capture after the edit (edited row highlighted, Email bar orange at 2 h) | `5ebafee5…4b4b` |

The capture tool marks both captures UNKNOWN. **The owner attests them** with the two receipt files `receipt-rc-06-chart-a.json` and `receipt-rc-06-chart-b.json`. Until then, STORYBOARD stays BLOCKED, as it should.

**Storyboard intent** (the model writes the shot plan; this is the brief, not a script):
- 0 s: the finished chart fills the frame.
- By 1 s: the six rows are visible.
- Then Email 6 becomes 2 and its bar drops (before/after).
- Then the takeaway: same template, new number, new chart.
- Close on the comment ask: "Send a 6-row dataset idea in the comments."

## 4. Prepared calls (dry run under `clean-env.sh`; no call made)

Both arms have identical inputs:
- input sha256 `6402d64c121e930f539e26a3b021e355c440f9698f86ad6049bf0aea43fc5697`, 22,533 chars;
- director pack `f180dd85…` (hero notes dropped);
- prompt `production-script-prompt/5`.

Auth: claude.ai login, Team plan. The only gate problem left is "no owner approval for this exact command".

| Arm | Model | Effort | Approval digest | Budget cap |
|---|---|---|---|---|
| 1 (run first) | `claude-opus-5-5` | high | `6bf8ef99e91a348b91cfd5e12121ffb9c13d14436602c24506e717f38d5449cf` | $2 list |
| 2 (optional, separate approval) | `claude-sonnet-5-5` | high | `4b50350674a19ca27429b5bd023a503a6dbf3a0f0f65a3ef0cf48a1bcfcdf9cd` | $0.5 list |

**Cost.**
- B5 (Sonnet) cost $0.16 list for 9,633 output tokens. The Opus arm is estimated at about $0.3 to $0.8 list, capped at $2.
- On the Team plan the call uses plan usage, not per-call billing. EXTRA_COST stays $0 only if the plan has no extra-usage/overage enabled. **The owner should confirm that before approving.**
- If the plan does not allow Opus, or the quota is reached, the call ends QUOTA/TRANSIENT. The approval is spent and there is no retry.

**Controlled comparison.** Same input sha, pack, assets, constraints, renderer and effort label, so it is a fair test of the SCRIPT stage only.
- Effort levels are calibrated per model, so "high" is not the same thinking depth on both models.
- One sample per arm is an anecdote, not a statistic. The report will say so.

**Measures.** Hook, script, storytelling, composition, shot variety, relevance, accuracy (gate results), tokens, time, list price, served model.

## 5. Not done / limits

- Regression after these changes: vitest 763/763 (72 files), typecheck, lint 10 rules / 160 files, e2e 42/42 (6.3 min).
- No model call and no render for video06 yet.
- B5 is kept as engineering evidence only (private test at most; never public).
- No B6, no upload, no plan change.
- Sitting 2 operations are unchanged and independent of this work.

## 6. Result of the one approved Opus call (2026-12-10)

**Approval.** Owner, in chat: "Allow 1 Opus call". Digest `6bf8ef99…49cf`, run through `clean-env.sh`.

**The call.** OK in 151 s.
- Served model (from the receipt): `claude-opus-5-5`.
- 17,381 output tokens.
- Cache writes 15,174 tokens.
- List price $0.469; Team plan, so not billed per call.
- One call, no retry.

The pipeline ran through to REVIEW_READY:
- creative gate PASS_WITH_NOTES;
- TECH_QA PASS;
- CONTENT_QA HUMAN_PLAYBACK_REQUIRED.

The owner added the two capture receipts at 03:07Z, before STORYBOARD needed them.

**Master.** `_production/a7-06-video06/render/attempt-1-prun-wunh9yegujin/out/master.mp4`
- sha256 `0541067d0407e5fbe8a85d1c6950871cbd900e91cf1a77198542e1f7be65123f`
- artifact `art-gmyzh33q3m5m`, 36.3 s, 1080x1920, 30 fps, 11,397,861 bytes

**Script** (6 beats, 87 words): hook "This chart came from six CSV rows", then made-up data, the one edit, the template, the takeaway ("You rebuild it, never redraw it"), and the comment ask. No code, no particle hero, no internal numbers. Frame 0 is the chart.

**What still looks weak** (agent frame review; an independent review and the owner's playback are still to come):
1. **The lower third of every frame is empty.** Profile rev 3 puts the caption band at 1110-1305 px, so the stage ends near y 1080 and nothing uses y 1305-1920. This is cause C, the layout, not the model.
2. **The real captures are only about 430 px wide.** The cause is the same band; AUDIENCE_FIRST cannot grow them past the stage.
3. **15-27 s is five text/icon shots in a row** (icon_scene, kinetic, icon_scene, split, kinetic). The split's "VS" sets up a false opposition between the CSV and the chart. These are the model's choices from what the pack still offers (A/B).
4. **Headings wrap with a lone "h"** ("Email bar at 2 / h").

**Early read on A (model).** Compared with B5, the story, takeaway and close are clearly better. But the brief, pack and mode also changed, so this is **not** a controlled model comparison. Arm 2 (Sonnet, same input sha) is still needed for that.

**Proposed fix with no model call.** Profile rev 4 (`research/creative-profile-wr-v4.json`, validated): caption band 1420-1600 px. Then `redo STORYBOARD` and re-render from the same Opus bundle. It is being tried first on a copy of the data (`.tmp/a7-data-sim`), not the owner data.

**Rev 4 trial on the data copy.** Profile rev 4, then `redo STORYBOARD`, then a re-render.

**No model call.** SCRIPT was not re-run: the bundle sha `8f493302…` is unchanged and the log has no agent receipt.
- Gate PASS_WITH_NOTES, TECH_QA PASS.
- Master `bfa47b6f5788bb7b74a2020befcb671a2b68bc9a88cf18da01f8ee482ae71735`, 36.3 s. This is a simulation and is not in the owner data.

**What changed.**
- Captions now sit at 1420-1600 px, and the stage runs down to about 1,390 px.
- The real captures grew from about 430 to about 620 px wide.

**Still open.**
- The 15-27 s run of text/icon shots.
- The "VS" split.
- The wrapped "h".
- The captures still sit in a window frame instead of filling the width.

**Verdict.** This improves the layout, but the video is not yet public quality. That is the agent's view; an independent review and the owner's playback still decide.
