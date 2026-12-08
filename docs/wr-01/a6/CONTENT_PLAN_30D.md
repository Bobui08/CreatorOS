# WR-01.A6: 30-day Shorts plan (2026-12-14 to 2027-01-12)


> **Owner decisions at A6 closure (2026-12-08):** W1-1 Win+V is dropped (no new Win+V video; the A5 private canary
> stays) and is to be replaced by a new AI Automation or Free AI Tools topic after data and demo-feasibility checks.
> Cadence about 3 Shorts/week and 13 slots/30 days accepted; slot contents are NOT approved. Research the split
> AI Automation 5 / Free AI Tools 5 / Smarter Workflows 3 (strategic proposal, not verified US demand; posting times
> not verified). Plan finalization is A7 (CR-A7-04).

| Flag | Value |
|---|---|
| PLAN_STATUS | **PROPOSED**. Owner approval required. Nothing is scheduled, nothing is approved. |
| PUBLIC_PUBLISHING_READY | **NO** (`LIVE_PUBLISHING_ENABLED=false`) |
| Upload rule | Every upload is `private` and needs its own per-upload owner approval. No `publishAt`, no public or unlisted upload. |
| REAL_PLAN_READY | NO. No US demand evidence exists (see §6). |
| ANALYTICS_LIVE | VERIFIED (handoff value: YES, LIVE_VERIFIED, data empty) |
| ANALYTICS_DATA_STATUS | **INSUFFICIENT_DATA**. This is kept separate from ANALYTICS_LIVE: the pipe works, but there is no data to learn from. |
| Revenue | NOT_AVAILABLE |

Written 2026-12-07. Inputs: `research/MARKET_EVIDENCE_AND_TOPICS.md` (topic ids A1–A5, F1–F5, S1–S5; evidence ids G, H, D), `research/POLICY_AND_OAUTH.md`, `V2_KOKORO_PILOT_REPORT.md`, `CONTENT_LEARNING_AND_PLAN.md`, `WR-01.A6_FINAL_HANDOFF.md`. The creative rules in §2 come from the independent review; they are now recorded as S1–S9 in `CREATIVE_STANDARDS.md` and applied by `CREATIVE_BRIEF_RULES_V2` (briefs that declare `"extends": "wr.short-brief/2"`).

The plan contains no invented trends, statistics, view counts or search volumes. The best demand rating of any topic is MEDIUM (A1, F3), and that rating rests on global developer signals only. F2, S1, S2 and S5 have demand NONE.

## 1. Calendar

- **Slot count:** 13 slots over 30 days, about 3 a week. 3 of them (23%) are EXPLORATION.
- **Dates are production and private-upload targets.** If the owner later approves public publishing, the suggested window is **18:00 America/New_York**. That window carries over from `CONTENT_LEARNING_AND_PLAN.md` §6 and was never tested; no audience data supports any day or hour.
- **Holiday weeks:** Dec 25 and Jan 1 are avoided as an assumption about the owner's availability, not about the audience.

| Slot | Date (ET) | Topic (id) | Primary audience | Group | Readiness | Expl. |
|---|---|---|---|---|---|---|
| W1-1 | Mon 2026-12-14 | Win+V clipboard history (S1) | Windows office worker | CG-A | **OWNER_DECISION**: the owner asked earlier not to re-render the existing Win+V video; this slot stays only as a NEW Short if the owner wants one, else it moves to S4 (W2-3) | no |
| W1-2 | Wed 2026-12-16 | Live Captions offline (F2) | Remote worker replaying meetings | CG-A | READY_FOR_SCRIPT | no |
| W1-3 | Fri 2026-12-18 | Kokoro local voiceover, V2 pilot (pilot topic, G04) | Faceless creator | CG-B | PRODUCED, playback pending | no |
| W2-1 | Mon 2026-12-21 | Snipping Tool text actions + Quick redact (S2) | Worker who shares screenshots | CG-A | READY_FOR_SCRIPT | no |
| W2-2 | Wed 2026-12-23 | Screenshot to text to clipboard chain (S2 + S1 facts) | US college student | CG-X1 | READY_FOR_SCRIPT | **EXPLORATION** |
| W2-3 | Sat 2026-12-26 | Paste as plain text (S4) | Worker pasting web text into email | CG-A | NEEDS_CAPTURE | no |
| W3-1 | Mon 2026-12-28 | Where Kokoro gets it wrong (F1) | Faceless creator | CG-B | READY_FOR_SCRIPT | no |
| W3-2 | Wed 2026-12-30 | Text from a paused video (S3) | Learner copying from tutorials | CG-A | NEEDS_RESEARCH | no |
| W3-3 | Sat 2027-01-02 | "Free for work?" LM Studio terms (F5) | Employee wanting local AI at work | CG-X2 | NEEDS_RESEARCH | **EXPLORATION** |
| W4-1 | Mon 2027-01-04 | Offline summary with one PowerShell line (A1) | Knowledge worker worried about privacy | CG-C | NEEDS_RESEARCH | no |
| W4-2 | Wed 2027-01-06 | Offline transcription on CPU (A2) | Freelancer paying for transcription | CG-C | NEEDS_RESEARCH | no |
| W4-3 | Fri 2027-01-08 | Win+Shift+R screen recording, 30-second-or-less micro format (D08) | Worker showing steps to a coworker | CG-X3 | NEEDS_CAPTURE | **EXPLORATION** |
| W5-1 | Mon 2027-01-11 | Local model with Wi-Fi off: the honest gap (F3) | $20/month chatbot subscriber | CG-C | NEEDS_RESEARCH | no |

### Comparison groups

A video is compared only with videos that have the **same format and the same length band**. The length bands are 30 s or less, 31–47 s, and 48–60 s. The 31–47 s band is set wide enough to hold both the 35–45 s creative target and the 45.2 s V2 master.

| Group | Format | Length band | Slots | Enough for a conclusion in 30 days? |
|---|---|---|---|---|
| CG-A | One built-in or PowerToys feature, real screen demo | 31–47 s | W1-1, W1-2, W2-1, W2-3, W3-2 (5) | Only if each video is public, settled and qualifies (§4). As long as uploads stay private: no. |
| CG-B | Honest test of a free AI tool, with recorded proof | 31–47 s | W1-3, W3-1 (2) | No. This is below the minimum of 3. |
| CG-C | Install and run a local AI tool | 48–60 s | W4-1, W4-2, W5-1 (3) | No. The videos will not be settled before day 30. |
| CG-X1, CG-X2, CG-X3 | Exploration, one video each | as listed | 1 each | Never. They are only described, not compared. |

**Pillar mix:**
- Smarter Workflows: 6 slots, counting X1 and X3.
- Free AI Tools: 5 slots, counting X2.
- AI Automation: 2 slots.

Pillar is mixed up with format, so **pillars are not compared** this month.

## 2. Creative rules applied to every slot

- **Palette:** brand palette black, white and lime. Never put two low-contrast palettes next to each other; this is the V2 compiler fix from `V2_KOKORO_PILOT_REPORT.md`.
- **Visuals:** few typography or icon cards. Use object-centric motion and **real software demos captured on the owner's PC**. At most one text card for limits and source.
- **Audience and message:**
  - One primary target audience per video.
  - Lead with the practical benefit, not specs.
  - The story is built on proof: show it, don't claim it.
  - The CTA is specific, and is never a generic "subscribe".
- **Frame 0:** shows the result or the object, not a title card.
- **Pacing:** pixel motion or scene-cut scores alone are never accepted as proof of pacing. CREATIVE_PACING_QA plus owner playback decide.
- **Rights:**
  - Dummy data only: example.com addresses, 555 phone numbers.
  - Use only own footage and own audio.
  - Disclose synthetic voice and set `containsSyntheticMedia` where it applies.
- **Insider build:** this PC runs Windows 11 Insider build 26340, so every built-in UI is checked with a screenshot on recording day (research §4).

## 3. Slot details

Every block lists the evidence and source ids, the claims to verify, the comparison group and the exploration flag. "Capture" means what must be recorded on the owner's PC.

**W1-1 · Mon 2026-12-14 · S1 Win+V clipboard history**
- **Audience:** a US Windows office worker who copies between apps all day.
- **Problem and benefit:** something copied earlier is lost. Win+V gets it back without hunting for it again.
- **Hook (0–2 s):** the real Win+V panel opens over a document and shows 3 dummy items, with the overlay "your last 25 copies".
- **Capture:**
  1. Settings, or Win+V > Turn on (if it is off).
  2. Copy 3 dummy items, press Win+V, paste the 2nd one.
  3. Pin one item.
- **Format:** CG-A. Mostly real capture, plus 1 limits card.
- **CTA:** "Press Win+V now; if it asks, turn it on, then pin the one thing you paste every day."
- **Evidence:** S1, D07. Demand NONE.
- **Claims to verify:**
  - Use the exact D07 wording: 25 entries, 4 MB per item, cleared on restart except pinned items.
  - Never turn on sync on camera, because it is tied to an account.
  - Check the Insider UI.
- **Readiness:** READY_FOR_SCRIPT (capture pending).
- **Exploration:** no.

**W1-2 · Wed 2026-12-16 · F2 Live Captions, offline**
- **Audience:** a US remote worker replaying recorded meetings or trainings that have no subtitles.
- **Problem and benefit:** audio with no captions. Windows captions any audio on the device, offline.
- **Hook (0–2 s):** the Wi-Fi-off icon, then the captions bar appears over the playing audio.
- **Capture:**
  1. Show Wi-Fi off in the taskbar.
  2. Press Win+Ctrl+L.
  3. Play the A6 pilot audio (own content) and show the captions bar.
- **Format:** CG-A.
- **CTA:** "Before your next meeting replay, press Win+Ctrl+L and check if the captions keep up."
- **Evidence:** F2, D06, the local `LiveCaptions.exe` check. Demand NONE.
- **Claims to verify:**
  - Do **not** show translation; it needs a Copilot+ PC (D06).
  - The first-run setup may download language files. This is UNVERIFIED here: confirm it on recording day and disclose it if it happens.
  - Check the Insider UI.
- **Readiness:** READY_FOR_SCRIPT.
- **Exploration:** no.

**W1-3 · Fri 2026-12-18 · Kokoro local voiceover (V2 pilot)**
- **Audience:** a US faceless creator who is choosing a free voice tool.
- **Problem and benefit:** a voiceover at $0, offline, with the real output heard.
- **Hook:** the V2 frame 0 `hook_result` (already rendered).
- **Capture:** already done: 2 recorded Kokoro WAVs (af_heart, am_michael) and a terminal run, all hash-bound.
- **Format:** CG-B, 45.2 s.
- **CTA:** keep the V2 bundle CTA. If it is not specific, change it in the one allowed re-render.
- **Evidence:** pilot topic (`CONTENT_LEARNING_AND_PLAN.md` §5 #1), G04, H02. Demand WEAK.
- **Claims to verify:**
  - Only the 10 checked facts are used.
  - The authors' speed and quality claim is labeled as theirs.
  - CREATIVE_PACING_QA currently **FAILs** on the pixel gap (4.5 s against a 4.0 s limit). That gap is not proof of good or bad pacing; owner playback decides.
  - The brand-palette match is UNVERIFIED (the V2 palettes predate the black, white and lime rule).
- **Readiness:** PRODUCED. Owner playback (HUMAN_PLAYBACK) is PENDING, and one re-render is queued.
- **Exploration:** no.

**W2-1 · Mon 2026-12-21 · S2 Snipping Tool text actions + Quick redact**
- **Audience:** a US office worker who shares screenshots that contain personal data.
- **Problem and benefit:** retyping text from images, and leaking emails or phone numbers. Copy the text, and black out the contacts, in one tool.
- **Hook (0–2 s):** dummy emails on a screenshot get blacked out by Quick redact.
- **Capture:**
  1. Win+Shift+S on a self-made dummy document.
  2. Text actions > Copy all text, then paste.
  3. Quick redact.
- **Format:** CG-A.
- **CTA:** "Next screenshot you share: Text actions, then Quick redact, before you hit send."
- **Evidence:** S2, D08, Snipping Tool 11.2610.23.0 observed on this PC. Demand NONE.
- **Claims to verify:**
  - Recognition is on the device (D08).
  - Confirm that the Text actions button appears on the Insider build.
- **Readiness:** READY_FOR_SCRIPT.
- **Exploration:** no.

**W2-2 · Wed 2026-12-23 · EXPLORATION X1: screenshot, then text, then clipboard history**
- **Audience:** a US college student (an audience test). This is the only slot aimed at students.
- **Problem and benefit:** getting text off a slide image into notes in seconds.
- **Hook:** the text of a slide image lands in the notes, shown before any explanation.
- **Capture:**
  1. Use **self-made slides** only.
  2. Win+Shift+S > Text actions > Copy.
  3. Copy 2 more items, then Win+V to paste the earlier one.
- **Format:** a two-tool chain, 31–47 s.
- **CTA:** "Try it on your next lecture slide; pin the formula you reuse."
- **Evidence:** the facts come from D07 and D08. **There is no evidence for the student audience**: it is a test of a different audience, not a trend.
- **Claims to verify:** the same as S1 and S2.
- **Readiness:** READY_FOR_SCRIPT.
- **Group:** CG-X1, never compared.
- **Exploration:** YES.

**W2-3 · Sat 2026-12-26 · S4 Paste as plain text (PowerToys Advanced Paste)**
- **Audience:** a US worker who pastes web text into email or documents.
- **Problem and benefit:** pasted text keeps messy formatting. A shortcut pastes it clean.
- **Hook:** a split frame that shows the messy paste next to the clean paste.
- **Capture:**
  1. Copy styled text from an own page and paste it normally.
  2. Paste again with Ctrl+Win+Alt+V.
  3. Optionally convert CSV to JSON.
- **Format:** CG-A.
- **CTA:** "Install PowerToys, then try Ctrl+Win+Alt+V on the next thing you paste into an email."
- **Evidence:** S4, D05, G06. Demand WEAK.
- **Claims to verify:**
  - These actions run locally without AI (D05).
  - Never enable "Paste with AI" with an online key.
- **Readiness:** NEEDS_CAPTURE. The gate is that the **owner installs PowerToys** and the shortcut is verified. If that gate is not met by 2026-12-21, apply the swap rule in §5.
- **Exploration:** no.

**W3-1 · Mon 2026-12-28 · F1 Where Kokoro gets it wrong**
- **Audience:** a US faceless creator.
- **Problem and benefit:** a free voice that silently misreads the script. Find the misreadings before publishing.
- **Hook:** the waveform plays and the caption highlights the misread token ("82M" read as "eighty-two million"). This was measured in A6 (`CONTENT_LEARNING_AND_PLAN.md` §2).
- **Capture:**
  1. Render one short script through the A6 Kokoro pipeline with the 2 cached voices.
  2. Show the errors actually heard, including the "3.10" read as "three point one zero" case.
- **Format:** CG-B.
- **CTA:** "Paste your script's numbers and product names into a test line first, then comment the word your voice got wrong."
- **Evidence:** F1, G04, H02, the A6 pilot measurements. Demand WEAK.
- **Claims to verify:**
  - Report only errors that were heard and logged.
  - Disclose the synthetic voice.
  - Only 2 voices are cached offline; a third would need a download, which was not requested.
- **Readiness:** READY_FOR_SCRIPT.
- **Exploration:** no.

**W3-2 · Wed 2026-12-30 · S3 Text from a paused video (PowerToys Text Extractor)**
- **Audience:** a US learner who copies code or text from tutorials.
- **Problem and benefit:** retyping text off a paused frame. Drag over it and paste.
- **Hook:** a paused frame with a drag box, and the text appearing in Notepad.
- **Capture:**
  1. Win+Shift+T on **own** A6 render footage.
  2. Paste into Notepad.
  3. Show one OCR error if one happens.
- **Format:** CG-A.
- **CTA:** "Pause any of your own recordings, Win+Shift+T, drag: done."
- **Evidence:** S3, D04, G06, H01. Demand WEAK.
- **Claims to verify:**
  - The output "may not be perfect" (D04).
  - It depends on the OCR language pack.
  - Do not demo it on third-party videos.
- **Readiness:** NEEDS_RESEARCH. Missing:
  - the PowerToys install doc has not been read;
  - the en-US OCR pack is not checked;
  - PowerToys is not installed.
- **Exploration:** no.

**W3-3 · Sat 2027-01-02 · EXPLORATION X2: "Free for work?" LM Studio terms**
- **Audience:** a US employee who wants to use local AI at work. This is an audience test.
- **Problem and benefit:** know what the license actually allows before installing.
- **Hook:** a highlight sweeps over the two license lines on the live terms page, with its version date visible.
- **Capture:** a screen capture of https://lmstudio.ai/terms, re-read on recording day because the terms are versioned (D11: Version August 23, 2026).
- **Format:** a document read with no app demo. This is the format being tested, and it departs on purpose from the "real software demo" rule.
- **CTA:** "Check your company's IT policy before installing any local AI app; this is not legal advice."
- **Evidence:** F5, D11, G15. Demand WEAK.
- **Claims to verify:**
  - Quote minimally.
  - Put "not legal advice" on screen.
  - Read the pricing page for current paid features.
- **Readiness:** NEEDS_RESEARCH.
- **Group:** CG-X2.
- **Exploration:** YES.

**W4-1 · Mon 2027-01-04 · A1 Offline summary with one PowerShell line (Ollama)**
- **Audience:** a US knowledge worker who pastes documents into a paid chatbot and worries about privacy.
- **Problem and benefit:** summarize a file without uploading it.
- **Hook:** the Wi-Fi-off icon, then a summary appears in Terminal.
- **Capture:**
  1. Show Wi-Fi off.
  2. Run `Invoke-RestMethod` against `localhost:11434/api/generate` on a self-written .txt file.
  3. Show the elapsed time and the GPU/RAM in Task Manager.
- **Format:** CG-C.
- **CTA:** "Copy the one-liner from the description and run it on a file you'd never paste into a chatbot."
- **Evidence:** A1, G01, D01–D03, A2 HN 47190997 and 49402232. Demand MEDIUM.
- **Claims to verify:**
  - Show "offline" on screen; do not claim it from the docs (D03 is silent).
  - Support for the GTX 1650 is an inference (D02).
  - Name the model and its license on screen.
- **Readiness:** NEEDS_RESEARCH. Missing:
  - Ollama install (owner);
  - model choice and license;
  - a measured speed.
- **Exploration:** no.

**W4-2 · Wed 2027-01-06 · A2 Offline transcription on CPU (faster-whisper)**
- **Audience:** a US freelancer who pays for transcription minutes.
- **Problem and benefit:** transcribe on your own PC with no upload.
- **Hook:** the transcript appears next to the original script, with each error marked.
- **Capture:**
  1. A Python 3.12 venv.
  2. Transcribe the **A6 pilot's own Kokoro audio**.
  3. Show it side by side with the script, every error marked, and the CPU time measured.
- **Format:** CG-C.
- **CTA:** "Run it on your own last recording and count the errors before you pay for minutes."
- **Evidence:** A2, G03, G02, D12, H03. Demand WEAK.
- **Claims to verify:**
  - The first run downloads the model from Hugging Face (D12), so "offline" holds only after that.
  - Read the Whisper model license.
- **Readiness:** NEEDS_RESEARCH.
- **Exploration:** no.

**W4-3 · Fri 2027-01-08 · EXPLORATION X3: Win+Shift+R screen recording, 30 seconds or less**
- **Audience:** a US worker who has to show a coworker the steps to reproduce an issue.
- **Problem and benefit:** explaining steps in text. Record them in one shortcut.
- **Hook:** the recording frame is drawn and the clip starts.
- **Capture:** Win+Shift+R on a dummy workflow, then save the clip.
- **Format:** a micro format of 30 seconds or less. This tests the length band, not the topic.
- **CTA:** "Next time you write 'steps to reproduce', press Win+Shift+R instead."
- **Evidence:** D08 (video snips on Windows 11). No demand evidence; this slot tests length, not a trend.
- **Claims to verify:**
  - Confirm on the Insider build that the shortcut works.
  - Check whether audio is captured, and do not claim it unless it is verified.
- **Readiness:** NEEDS_CAPTURE.
- **Group:** CG-X3.
- **Exploration:** YES.

**W5-1 · Mon 2027-01-11 · F3 Local model with Wi-Fi off: the honest gap**
- **Audience:** a US $20/month chatbot subscriber who is unsure they need the plan (A2 P1).
- **Problem and benefit:** see what a free local model does, and fails to do, on an ordinary laptop GPU.
- **Hook:** the same question goes to the local model with Wi-Fi off, and the answer streams.
- **Capture:**
  1. `ollama run <model>` with Wi-Fi off.
  2. 2 everyday prompts.
  3. The measured speed and **one visible failure**.
- **Format:** CG-C.
- **CTA:** "Ask your local model the last question you paid a chatbot for; reply with which one won."
- **Evidence:** F3, G01, G10, D01–D03, HN 47190997 and 49402232, H06. Demand MEDIUM.
- **Claims to verify:**
  - Never claim parity with paid models.
  - GTX 1650 support is an inference (D02).
  - Show the model license.
- **Readiness:** NEEDS_RESEARCH, sharing the A1 install.
- **Exploration:** no.

**Reserve, not scheduled.** Each item is used only through the swap rule in §5.

| Topic | Blocker |
|---|---|
| S5 Power Automate | Microsoft sign-in by the owner only |
| A3 Advanced Paste + Ollama | PowerToys and Ollama installed and the run verified |
| A4 MarkItDown | venv and a test conversion |
| F4 Upscayl | install and test; last release 2024-12-25 |
| A5 n8n | Node range check; probably too long for a Short |

## 4. Learning rules

1. **Compare only similar videos:** the same comparison group, meaning the same format and length band. Never compare across groups, pillars or exploration slots.
2. **Minimum sample before any conclusion** (`LEARNING_DEFAULTS` in `packages/analytics/src/learning.ts`):
   - the video is settled for 7 or more days;
   - it has 100 or more views;
   - it has the metric (`averageViewPercentage`);
   - there are 3 or more qualifying videos per arm;
   - there is a relative difference of 20% or more.
   
   Below that, the result is INSUFFICIENT_DATA. Exploration slots (n = 1) are described, never ranked.
3. **No causation claims.** At most, write "Group X videos had a higher raw value in this window". Never "the hook caused it". Format, topic, date and audience are confounded in a 13-slot month.
4. **Private videos produce no learnable data.** While PUBLIC_PUBLISHING_READY = NO, every slot is expected to stay INSUFFICIENT_DATA, and REAL_FEEDBACK_LOOP stays NOT_READY.
5. **Status vocabulary stays separate:**
   - ANALYTICS_LIVE (VERIFIED: the pipe works);
   - ANALYTICS_DATA_STATUS (`dataStatus`: AVAILABLE only with per-video rows, else INSUFFICIENT_DATA or NO_DATA; the overall `state` keeps OK / STALE / ACCESS_BLOCKED / NOT_CONNECTED / REVOKED / AUTHORIZATION_EXPIRED);
   - one is never inferred from the other.
6. **Missing data is never 0.** Empty reports are `NO_ROWS`, and an unreturned value is "n/a" with a reason. YouTube's own returned 0 values are kept with their source and sync time.
7. **Revenue is always NOT_AVAILABLE.** No affiliate numbers.
8. **No derived metrics are shown as YouTube data** (Developer Policies III.E.4.h). WR-computed comparisons are owner-only and labeled as WR-computed.
9. **Experiments:** no hook-style A/B test this month. No group can reach 3 per arm with a single variable changed.
10. **Reviews:**
    - weekly: production log, QA findings, and gate status;
    - analytics authorization re-check: every `yt-analytics-sync` re-checks it; RECHECK_DUE after 25 days, and at 30 days without one the agent side deletes the API data itself (III.E.4.b);
    - day-30 review on **2027-01-12**: learning-engine output (expected INSUFFICIENT_DATA) and a plan revision.

## 5. Prerequisites per week, swap rule, and what is BLOCKED

| When | Prerequisites (owner unless noted) |
|---|---|
| Before W1, by Sun 2026-12-13 | - Approve or reject this plan.<br>- OAuth re-consent: the upload grant expires about **2026-12-13 11:19Z**; the analytics grant about 2026-12-14 08:02Z (inferred from the 7-day rule). See `OAUTH_LONG_TERM_READINESS.md`.<br>- Watch V2 (HUMAN_PLAYBACK).<br>- Decide the private-upload route for plan videos (see BLOCKED). |
| W1 | - Insider UI screenshots for Win+V and Live Captions.<br>- Capture S1 and F2.<br>- No V2 re-render: the reviewer accepted V2 for the pilot and asked for no V3 (re-render only for a new serious defect). The palette rule applies to new videos. |
| W2 | - Capture S2 and X1 (with self-made slides).<br>- **Install PowerToys** by 2026-12-21 and verify Ctrl+Win+Alt+V for S4. |
| W3 | - F1 renders (agent, 2 cached voices).<br>- For S3: read the install doc and check the en-US OCR pack.<br>- For X2: re-read the terms and pricing pages on recording day. |
| W4 | - **Install Ollama**, choose the model and read its license by 2026-12-30.<br>- faster-whisper venv and Whisper license (agent can prepare; the first run needs network).<br>- X3 Insider check. |
| W5 | - F3 measured speed and failure capture.<br>- Day-30 review. |

**Swap rule.** If a slot's gate is not met 3 days before its date, do one of two things:
- swap in the next gate-cleared slot or reserve item; or
- leave the slot empty.

Never fill a slot with an unresearched topic. Keep exploration at about 1 in 4 or fewer.

**BLOCKED:**

| Item | Status | Effect |
|---|---|---|
| Google Trends | **TRENDS_UNAVAILABLE** (HTTP 429, 2026-12-07) | No US search-demand evidence. No topic can rate STRONG. The owner CSV export procedure is in research §5. |
| Competitor video metrics | POLICY_BLOCKED (A2 rule) | No outlier or competition data. Every competition field is UNKNOWN. |
| Public publishing | PUBLIC_PUBLISHING_READY = NO | No learnable analytics. The learning loop cannot run. |
| General private dispatch of plan videos | LIVE_PRIVATE_DISPATCH_VERIFIED = NO | The trusted plan import is now built (`import-plan`, FIXTURE_VERIFIED). A live run still needs the S14 release, a publisher command that assembles the release approval and dispatch, and per-upload owner approval. Until then, plan videos can be produced but not uploaded through the general workflow. |
| Scheduling | NATIVE_SCHEDULING_LIVE = NOT_RUN | The private-live path refuses `publishAt`. Nothing is scheduled. |
| Fallback agent | OWNER_GATE | Antigravity CLI adapter is built and tested; it needs the owner's settings file and one approved canary call. Until then production depends on the Claude CLI subscription only. |
| S5 Power Automate | owner-only Microsoft sign-in | Kept in reserve. |
| Facebook / TikTok | BLOCKED / MANUAL_REQUIRED | YouTube only, unless the owner posts by hand. |

## 6. Owner decisions (none are made here)

1. Approve, change or reject this plan and its cadence.
2. The private-upload route for plan videos (trusted plan import is built; the live dispatch command is not).
3. Whether to ever enable public publishing. Without it, the month produces no learning.
4. Installs: PowerToys (W2) and Ollama plus the model choice (W4).
5. Optional: the Google Trends CSV export (research §5), and owner capture of competitor videos.
6. Each private upload: a separate approval.
