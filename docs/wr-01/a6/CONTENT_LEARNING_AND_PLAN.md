# WR-01.A6: content, learning and the proposed 30-day plan (S4, S5, S6, S10)

Status labels follow the A6 prompt. Nothing here is market evidence. The plan is a proposal waiting for owner approval.

## 1. Native AI bundle (S6): one Claude call, unedited text

| Item | Value | Status |
|---|---|---|
| Call | `scripts/a6-claude-pilot.ts`, owner-approved digest `90fd4101…aff3`, run by the owner on 2026-12-07 10:27 (UTC+7) | NATIVE_VERIFIED |
| Provider | Claude Code CLI 2.1.333, `claude-sonnet-5-5`, claude.ai team subscription, no API key, tools off, empty temp cwd | NATIVE_VERIFIED |
| Usage | 1 call, 0 repairs, 35.4 s, input 2 + cache creation 5,754, output 5,796 tokens; list-price equivalent $0.081 (not billed: subscription quota) | NATIVE_VERIFIED |
| Output | `evidence/pilot/claude-call-1/pilot_bundle.json` (schema-valid, 8 beats, 48 s planned) | NATIVE_VERIFIED |
| Claims | 7 claims, each word-for-word one of the 10 checked facts (`tests/production/pilot/kokoro-local-tts-v1/facts.json`); the authors' speed/quality claim is labelled "their claim, not tested here" | DOC_VERIFIED |
| Sources | Hugging Face model card, GitHub README, PyPI page (accessed 2026-12-07), plus the local voice receipt | DOC_VERIFIED |

Why a new topic instead of the CP-F Win+V bundle: the owner ruled out a Win+V re-render, and the prompt prefers a new
video truly created from a native AI bundle. The topic comes from the A3 shortlist (`free-local-voiceover-vs-elevenlabs`),
with the paid-product comparison removed (no claim we could check for free).

## 2. Scene compile and the one targeted revision

`packages/production/src/scene-compiler.ts` turns the bundle into a LumReels scene deterministically (layout templates
only; agent text reaches the page escaped, through `textContent`). The bundle text is never edited.

| Revision | What changed | Why | Evidence |
|---|---|---|---|
| r1 (call output) | first compile | | `claude-call-1/scene`, contact sheet clean in lint |
| r2 | beat transitions tightened (cross-fade 0.1 to 0.12 s, children start at once), first frame shows the subtitle | 0.35 s empty background at each cut | `scene-r2` |
| r3 (rendered) | Kokoro engine pinned in `audio.json`; beats lengthened (never shortened) to the measured Kokoro line lengths; captions timed to the measured rate | Kokoro reads digits out ("82M" becomes "eighty-two million", "3.10" becomes "three point one zero"). Beat b2 needed 6.4 s in a 5 s slot and b5 needed 9.3 s in 7 s, so voices overlapped. Without a pinned engine, LumReels probed `edge_tts`, and the offline guard (correctly) blocked the render | `scene-r3/measured-voice.json`, `scene-r3/timing-only-diff.json`, `scene-r3/pilot_bundle.retimed.json` |

r3 is the single targeted creative revision allowed. It uses no new model call. The retimed bundle differs from the
call output only in beat times (b2 to b8 shifted, total 48 s to 53.6 s), and `timing-only-diff.json` lists every
change. The fit estimate now counts digits as spoken words, so a future call is warned before render.

## 3. Learning engine (S5)

`packages/analytics/src/learning.ts` (`learnFromVideos`), with tests in `packages/analytics/test/learning.test.ts`.

- Thresholds live in `LEARNING_DEFAULTS` and can be overridden per call. The result echoes the thresholds it used:
  - metric `averageViewPercentage`;
  - settled after 7 days;
  - at least 100 views;
  - at least 3 videos per arm;
  - a 20% relative difference.
- A video is excluded, with a reason, when it is not settled, has too few views or is missing the metric. It is never
  counted as zero.
- Each arm (pillar or hook style) gets one decision against the median of all counted videos: KEEP_MORE, DEPRIORITIZE,
  NO_CLEAR_DIFFERENCE or INSUFFICIENT_DATA. The median is only used to make the decision. Every raw value is still
  listed per video, and no new metric is presented as YouTube data.
- Any FIXTURE input makes the whole result `evidence: FIXTURE`. The tests use fixtures, so they validate the engine only.

| Flag | Status | Reason |
|---|---|---|
| REAL_FEEDBACK_LOOP | NOT_READY | The channel has 1 private video (lX3_A7Sisuw) and 0 public ones. Private videos collect almost no views, and none is old enough to settle. |
| REAL_BACKTEST | NOT_RUN | There is no history of the owner's own published videos to replay. |

## 4. Platform metadata bundle (S10)

`scripts/a6-platform-metadata.ts` builds one bundle from the pilot's own claims, disclosures and sources. It adds no new
claims, and each destination is validated by the A5 adapter validators. The output is in
`evidence/pilot/platform-metadata.json`.

- **YouTube:**
  - title is the bundle title;
  - description is the claims, CTA, sources and disclosures;
  - 5 tags, category 28;
  - privacy `private`, no publishAt;
  - `containsSyntheticMedia: true`, as a conservative choice because the voice is AI-generated.
- **TikTok:** caption, 4 topic hashtags, cover at 1 s, AI-generated disclosure on. Status MANUAL_REQUIRED: the owner
  posts it in the TikTok app.
- **Facebook:** caption only. Status BLOCKED because no Page is connected. The placeholder Page id `00000` is used only to
  run the validator and is never a target.

## 5. Topic candidates for the next month (S10, three pillars)

| # | Pillar | Candidate | Source quality | Own demo possible | Status |
|---|---|---|---|---|---|
| 1 | Free AI Tools | Kokoro-82M local voiceover (this pilot) | Primary: model card, README, PyPI | Yes: this video's voice | PRODUCED (private review) |
| 2 | AI Automation | Local speech-to-text with an open-weight model (e.g. Whisper family) | Primary repo and license to verify | Yes: transcribe this pilot's audio offline | RESEARCH_REQUIRED |
| 3 | Smarter Workflows | A built-in Windows productivity feature with official Microsoft docs | Official docs to verify | Yes: screen illustration, drawn and labelled | RESEARCH_REQUIRED |

Candidates 2 and 3 carry no claims yet. Facts get checked first, as was done for `facts.json`, before any model call.

## 6. Proposed 30-day plan (proposal only)

This plan is not REAL_PLAN_READY: there is no market evidence, and the owner has not approved the plan or the cadence.

- **Capacity (measured on this PC in A6):**
  - one 50 s Short is 1 Claude call (about 35 s, about 6k output tokens of the subscription quota);
  - one native render takes about 5 min;
  - automated QA takes under 1 min;
  - the owner spends about 10 min watching and approving.
  - So production is not the bottleneck; owner review time is.
- **Cadence (proposal):** 2 Shorts a week in weeks 1 and 2, then 3 a week if the review load is fine. Slots are 18:00
  America/New_York, Tue/Thu (then Mon/Wed/Fri). They are scheduled in local time; the DST rules are already tested
  (A1-T13, A3-T11).
- **Experiments:**
  - one variable at a time: hook style (question vs. statement) across pillars;
  - the learning engine decides only after 3 settled videos per arm with at least 100 views each.
- **Expected evidence:**
  - weeks 1 to 2: production receipts and QA only;
  - from week 3: first settled Analytics rows, but only if videos are public. Public publishing is not allowed in A6,
    so until the owner approves it, every analytics state is expected to stay INSUFFICIENT_DATA.
- **Reviews:**
  - weekly: production log and QA findings;
  - day 30: learning-engine output, plan revision, and the authorization re-check (30-day API policy).
- **Gates that stay closed:**
  - no public or unlisted upload, and no real scheduling;
  - no posting to other platforms without the owner;
  - each upload needs its own owner approval.
