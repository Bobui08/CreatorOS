# WR-01.A7 content plan: 13 YouTube Shorts in 30 days (revision 2)

**Status: PROPOSAL v2, waiting for the owner's single approval.** Nothing is scheduled or uploaded. Approving the plan does not authorize any upload: each video still needs owner playback and its own exact upload phrase.

- Machine-readable plan: `plan-a7-v2.json`. The validator passed (`plan-a7-v2.validation.json`, exit 0).
- Canonical SHA-256: **`ac4375ac543098795de858d5487e261f75ad754d0afc73c524b1234cb5154e7c`**.
- v1 (`plan-a7-proposal.json`, `95402db8…5014`) was not approved and is superseded. Its sections below are kept as history. Where v1 and v2 differ, v2 wins.

## R2.1 Owner decisions applied (2026-12-08)

| Decision | Applied |
|---|---|
| Start | Mon 2026-12-14. 13 Shorts in 30 days, about 3 per week. 09:00 vs 19:00 America/New_York is a test, not a proven best time |
| Keep 01–08, 11, 13 | Kept, with the changes below. VIDEO_01 opens on Mon 12-14 |
| 02 | Retitled "Why Long AI Chats Hit Usage Limits Faster". Team plan plus a real measured test. No $20 claim and no savings percentage. Stays **HOLD** until the test exists |
| 03 | Make vs n8n stays **HOLD** until there is pricing evidence and a $0 demo |
| 07 | High priority. Needs the official Skills docs plus a controlled comparison. **HOLD** until the docs are captured and the live runs are approved |
| 08 | Kept **READY**. Limited to document caching in Projects, so it does not overlap 02 (chat length) or 04 (connectors) |
| 09 | Replaced with "How I Turn One Idea Into a Video With AI", using the real WR-01 + LumReels workflow. **HOLD** until a real A7 production run is screen-captured |
| 10 | YPP 2027 moved to the backlog. Replaced with "Stop Doing These 3 Tasks Manually". **HOLD** until the 3 tasks come from the owner's real routine and each demo runs at $0 |
| 12 | Hardware verified 2026-12-08: **a laptop** (Notebook chassis), i5-11400H, GTX 1650 4 GB, 23.8 GB RAM. Replaced with a local AI document workflow. **HOLD** because no local LLM/OCR runtime is installed (install is an owner action) |
| 13 | Uses the existing WR-01 Node.js agent guardrails, with no n8n install. Now **READY**. Provider responses in the demo are fixtures and are labelled on screen |
| Replacement topics | Treated as strategic proposals. Market evidence, claims and demo are checked per slot before READY |
| No Kokoro V3, no new Win+V | Kept. A6-F1 (Kokoro limits) left the plan |
| Audience | US independent creators, freelancers and solopreneurs, 25–44, beginner to intermediate. This is a hypothesis. Practical AI, cost, creator workflows and automation, not only Claude Code, tokens or TTS (P03 now has 5 slots) |
| Monetization | Active = NONE on every slot. Potential routes are listed per slot as hypotheses. No affiliate signup, no links |

## R2.2 Slot table (v2)

| # | Slot id | Date (ET) | Time | Title | Pillar | Fmt | Len | Readiness | Potential monetization (inactive) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | a7-01-w3-s01 | Mon 12-14 | 09:00 | This Animation Was Built With Code, Not an AI Video Generator | P02 | F | 50 s | READY | template, digital product, AI Skill; YPP later |
| 2 | a7-02-w3-s03 | Wed 12-16 | 19:00 | Why Long AI Chats Hit Usage Limits Faster | P01 | A | 54 s | **HOLD** | AI Skill; YPP later |
| 3 | a7-03-w3-s04 | Fri 12-18 | 09:00 | Make vs n8n Cloud vs self-hosted n8n | P03 | E | 56 s | **HOLD** | SaaS affiliate (disclosed, never picks the winner), template |
| 4 | a7-04-w3-s07 | Mon 12-21 | 19:00 | Tool connectors fill context before you type | P04 | B | 48 s | READY | AI Skill, template |
| 5 | a7-05-w3-s15 | Wed 12-23 | 09:00 | Free-tier voice terms vs an Apache-2.0 local voice | P01 | A | 50 s | READY | SaaS affiliate (disclosed), digital product |
| 6 | a7-06-w3-s13 | Sat 12-26 | 19:00 | 6-row CSV → animated 9:16 chart | P02 | F | 46 s | READY | template, digital product |
| 7 | a7-07-w3-s10 | Mon 12-28 | 09:00 | EXPLORATION, high priority: one skill file vs re-prompting | P03 | B | 50 s | **HOLD** | AI Skill, skill pack |
| 8 | a7-08-w3-s21 | Wed 12-30 | 19:00 | Why Pasting the Same Doc Every Chat Burns Your AI Plan | P04 | A | 48 s | READY | AI Skill; YPP later |
| 9 | a7-09-x-idea2video | Sat 01-02 | 09:00 | EXPLORATION: How I Turn One Idea Into a Video With AI | P03 | B | 52 s | **HOLD** | template, digital product, AI Skill |
| 10 | a7-10-x-3tasks | Mon 01-04 | 19:00 | Stop Doing These 3 Tasks Manually | P03 | B | 54 s | **HOLD** | template; affiliate only for a tool actually used |
| 11 | a7-11-w3-s28 | Wed 01-06 | 09:00 | EXPLORATION: same voice, two mixes, loudness measured | P02 | B | 46 s | READY | digital product (mix preset); YPP later |
| 12 | a7-12-x-localdocs | Fri 01-08 | 19:00 | Local AI on a 4 GB GPU Laptop: A Real Document Workflow | P01 | B | 48 s | **HOLD** | template, digital product |
| 13 | a7-13-w3-s19 | Mon 01-11 | 09:00 | How I Stop My AI Agents From Looping: 3 Hard Limits | P03 | B | 50 s | READY | template, AI Skill |

Totals: 7 READY, 6 HOLD. 3 exploration slots (07, 09, 11). Pillars: P01 3, P02 3, P03 5, P04 2. Times: 7 at 09:00, 6 at 19:00. A HOLD slot not cleared 3 days before its date is swapped with the next READY slot or left empty. The reasons for each slot are in `readinessReasons` in the JSON.

**What clears each HOLD (all owner actions or owner-approved live runs; none is done by the agent alone):** 02 = an approved Team-plan usage test. 03 = Make/n8n pricing evidence plus accounts. 07 = official Skills docs captured plus 2 approved controlled runs. 09 = screen capture of a real A7 production. 10 = the owner names 3 real tasks. 12 = an approved local runtime install.

## R2.3 Backlog additions (not in the 13, not rendered in A7)

| Item | Note |
|---|---|
| YPP 2027 (old a7-10, W3-S25) | Separate backlog item. Re-check the 4 YouTube Help pages within 7 days of any use. New thresholds apply only from 2027-02-01 |
| A6-F1 Kokoro limits (old a7-09) | Backlog, to keep the channel from becoming TTS-only |
| **LF-1 (long-form outline, 5–8 min): "From One Idea to a Finished Short: My $0-Extra AI Video Pipeline"** | Cluster: 01, 06, 09. Beats: (1) the finished result first, (2) idea and evidence check, (3) script with an AI assistant plus human claim check, (4) code-rendered scenes (LumReels), (5) local voice and loudness QA, (6) owner playback and private upload, (7) real costs split into license, subscription, hardware and time. CTA: workflow template (potential, inactive) |
| **LF-2 (long-form outline, 5–8 min): "Why Your AI Plan Runs Out: Chat Length, Connectors and Caching, Measured"** | Cluster: 02, 04, 08. Beats: (1) the usage meter at the limit, (2) what counts toward usage (official docs, dated), (3) long chat vs fresh chat, measured on the Team plan, (4) connectors' context cost, (5) Projects caching, (6) a checklist viewers can apply. No savings percentage unless measured. CTA: a context-hygiene AI Skill (potential, inactive) |

---

# History: v1 proposal (superseded where it differs from v2)

# WR-01.A7 content plan proposal: 13 YouTube Shorts in 30 days

**Status: PROPOSAL ONLY.** Nothing here is approved, scheduled or uploaded.

The machine-readable plan is `plan-a7-proposal.json`. It is a valid `wr.plan/1.0` PlanBody; the validation output is in section 6. Research inputs are listed in `../research/SOURCE_REGISTRY.csv`, and the corrections behind the titles are in `../research/CORRECTION_LEDGER.md`.

## 1. Owner decisions needed

1. **Start date.** Choose Mon 2026-12-14 (the default in the JSON) or Tue 2026-12-15. Every date then moves by the same offset. For a Tue start, add 1 day to every slot. Weekday spacing stays the same, and the window shifts to 2026-12-15..2027-01-13.
2. **Slot a7-02 (W3-S03, VIDEO_03): the plan/quota wording must be verified.**
   - The "$20 plan", "5-hour session" and weekly-cap wording must be re-read on the official pricing page and support article 11647753 (A3-EV-0021/0022).
   - WR runs on a claude.ai **team** subscription (`docs/wr-01/a6/TOKEN_COST_CAPACITY.md`), not a $20 Pro plan.
   - The Day 3 gate needs a real, measured usage-meter A/B before publishing, and no such test exists yet.
   - So the slot is **HOLD**. The owner either rewords it to match the plan actually used, or approves a verification test.
3. **Accounts and installs for the other HOLD slots:**
   - a7-03: Make and n8n Cloud accounts, plus a local n8n install
   - a7-12: an Ollama install
   - a7-13: an n8n install
   - a7-07: capture the official Claude Skills documentation first

   Each is an owner action. No agent creates accounts or installs software.

## 2. Rules applied

- **Cadence:** 13 Shorts in about 30 days, about 3 per week. Usually Mon/Wed/Fri; Sat in the holiday weeks. America/New_York, `maxPerDay` 1.
- **Skipped dates:** Dec 25 and Jan 1, as in A6. This is an assumption about owner availability.
- **Posting time:** 09:00 vs 19:00 ET (Day 3 EXP-02). This is a **hypothesis to test**, not evidence. Times are compared only within the same format and length band.
- **First three slots are fixed:** VIDEO_01 / W3-S01, then VIDEO_03 / W3-S03, then W3-S04 Make vs n8n.
- **Exploration:** 3 slots (a7-07, a7-09, a7-11), `experiment.variable = topic`. Their results are described only and never compared across groups.
- **Duplicates:** no topic id or title repeats. The validator checks this.
- **Pillar mapping** (Day 3 → repo brand values):

  | Day 3 pillar | Repo value | Note |
  |---|---|---|
  | P01 Save Money | `free-local-ai` | |
  | P02 Create Better | `real-experiments` | |
  | P03 Work Smarter | `workflow-automation` | |
  | P04 Under the Hood | `real-experiments` | Lossy: there is no closer repo value. The Day 3 pillar is kept in each slot's topic text. |

- **Cost:** every slot is **$0 incremental**, using the existing subscription quota and the local PC. The estimate per Short is about 3-5 h of owner and agent time:
  - script and evidence re-check: about 1 h
  - recording and demo: 0.5-2 h
  - render: about 5 min per pass, 2 passes measured in the A6 pilot (281 s and 305 s)
  - review and upload: about 0.5 h
- **Monetization:** `none` on every slot.
  - There is no YPP yet.
  - No affiliate program is approved. The Day 3 affiliate terms (A3-EV-0025..0030) must be re-verified before any use, and no commission figures are given.
  - The route is: audience first, then YPP. The Feb 2027 thresholds apply only from 2027-02-01.
- **Disclosure:** every description says "Script drafted with AI assistance and checked by a human. Voice: synthetic (Kokoro-82M, local)." Upload with YouTube's altered/synthetic content setting **if** it applies to that video. A Short with no synthetic voice uses "AI-assisted script" only.
- **Readiness:**
  - READY = evidence is in the store and the demo works on this PC today.
  - HOLD = any blocker, with its reason.
  - A HOLD slot not cleared **3 days before its date** is swapped with the next READY slot or left empty. A slot is never filled with an unverified claim.
- **Fixed claim rules for all slots:**
  - No view forecasts.
  - Competitor outlier ratios are directional only.
  - Trends are a relative index only.
  - None of the rejected Day 3 claims (7.9% name noise, 92.1% AI share, Claude Code = 25% share) is used anywhere.

## 3. Slot table

| # | Slot id | Date (ET) | Time | Topic | Day 3 pillar → repo | Format | Length | Readiness |
|---|---|---|---|---|---|---|---|---|
| 1 | a7-01-w3-s01 | Mon 2026-12-14 | 09:00 | VIDEO_01: animation built with code, not an AI video generator | P02 → real-experiments | F | 50 s | READY |
| 2 | a7-02-w3-s03 | Wed 2026-12-16 | 19:00 | VIDEO_03: why paid AI plans hit the 5-hour limit | P01 → free-local-ai | A | 54 s | **HOLD** |
| 3 | a7-03-w3-s04 | Fri 2026-12-18 | 09:00 | Make vs n8n Cloud vs self-hosted n8n, same task | P03 → workflow-automation | E | 56 s | **HOLD** |
| 4 | a7-04-w3-s07 | Mon 2026-12-21 | 19:00 | Tool connectors fill context before you type | P04 → real-experiments | B | 48 s | READY |
| 5 | a7-05-w3-s15 | Wed 2026-12-23 | 09:00 | Free-tier voice terms vs Apache-2.0 local voice | P01 → free-local-ai | A | 50 s | READY |
| 6 | a7-06-w3-s13 | Sat 2026-12-26 | 19:00 | 6-row CSV → animated 9:16 chart | P02 → real-experiments | F | 46 s | READY |
| 7 | a7-07-w3-s10 | Mon 2026-12-28 | 09:00 | EXPLORATION: one skill file vs re-prompting | P03 → workflow-automation | B | 50 s | **HOLD** |
| 8 | a7-08-w3-s21 | Wed 2026-12-30 | 19:00 | Prompt caching: re-pasting docs burns the plan | P04 → real-experiments | A | 48 s | READY |
| 9 | a7-09-a6-f1 | Sat 2027-01-02 | 09:00 | EXPLORATION: Kokoro's honest pronunciation limits | P02 → real-experiments | B | 40 s | READY |
| 10 | a7-10-w3-s25 | Mon 2027-01-04 | 19:00 | YPP changes from 2027-02-01 for new channels | P01 → free-local-ai | A | 56 s | READY |
| 11 | a7-11-w3-s28 | Wed 2027-01-06 | 09:00 | EXPLORATION: same voice, two mixes, loudness measured | P02 → real-experiments | B | 46 s | READY |
| 12 | a7-12-w3-s05 | Fri 2027-01-08 | 19:00 | Local LLM on a 4 GB GPU, real tokens/sec | P01 → free-local-ai | B | 48 s | **HOLD** |
| 13 | a7-13-w3-s19 | Mon 2027-01-11 | 09:00 | Why AI agents loop forever + 3-line guardrail | P03 → workflow-automation | B | 50 s | **HOLD** |

Format key: A = Cost Shock, E = Tool Battle, F = Impossible-Looking Result, B = Real Workflow Experiment. Rules for each format are in `../research/creative-profile-wr-v1.json`.

## 4. Slot details

Common to every slot, so not repeated below:
- **Cost:** $0 incremental, about 3-5 h.
- **Monetization:** none.
- **Disclosure:** as in §2.
- **Evidence ids:** `pack:` ids are registry rows; `evidence://` ids are rows in `.tmp/a7-data`. Both are in the JSON.

The rights note for each slot uses the registry's `policy_rights_status`. LINK = `LINK_AND_SHORT_EXCERPT`, meaning a link plus a quote of 25 words or fewer.

### a7-01-w3-s01: VIDEO_01, READY

| Field | Content |
|---|---|
| Viewer | A creator who pays for, or is weighing, AI video generators for explainer graphics |
| Hook | Frame 0 is the finished chart animation. At 0.5 s it splits to show the scene source that drew it. |
| Proof / demo | Local LumReels 0.1.0 + HyperFrames render on this PC, the same pipeline as the A6 pilot. Screen-record the source and the render log. |
| Evidence / rights | A3-EV-0004 (LumReels repo, LINK); A3-EV-0024 (Adobe plan price, LINK; re-verify US$22.99/mo within 30 days); A4 LumReels license doc. No v0.3.0 feature claims. |
| YouTube title | This Animation Was Built With Code, Not an AI Video Generator |
| Description | "Every frame here is drawn by code on a regular Windows PC: no AI video generator, no stock footage. What it took, what it cost (my time plus an existing AI subscription), and where code animation is the wrong tool. Prices checked on <date>." + disclosure |
| CTA | "Comment the chart you'd want built next." |
| Fallback | If the render fails, re-render one pass. If it still fails, swap in a7-04 (READY) and log the failure as a future B-format topic. |

### a7-02-w3-s03: VIDEO_03, HOLD (verify plan/quota wording)

| Field | Content |
|---|---|
| Viewer | Someone on a paid AI chat plan who keeps hitting the usage limit |
| Hook | Frame 0: a usage meter at 100% with the reset timer. Then the stack of earlier messages re-sent with every reply. |
| Proof / demo | Documented mechanics only, as a code-rendered diagram. A measured A/B would require a Pro plan; WR has a team plan, so that is not possible at $0. |
| Evidence / rights | A3-EV-0021 (pricing), A3-EV-0022 (usage limits), A3-EV-0023 (best practices): all official, LINK. |
| YouTube title | Why Your $20 AI Subscription Hits Its 5-Hour Limit So Fast. **Pending wording check.** Fallback title: "Why Long AI Chats Hit Usage Limits Faster". |
| Description | "Why long chats use up your plan faster, from the official usage docs (links below, checked <date>). No percentage savings claimed unless we measured it." + disclosure |
| CTA | "Tell me which plan you're on and when you hit the limit." |
| HOLD reasons | The wording must be re-verified. The plan in use is team, not $20 Pro. There is no measured A/B (Day 3 gate). The banned "80%" claim stays banned. |
| Fallback | Explainer-only version under the fallback title, with no "tested" or "fixed" claim. Or swap with a7-08, the same cluster with documented caching. |

### a7-03-w3-s04: Make vs n8n, HOLD

| Field | Content |
|---|---|
| Viewer | A solo operator choosing a first automation tool |
| Hook | Frame 0: three lanes fed by one input; the same packet runs each lane and each billing counter ticks differently. |
| Proof / demo | The same small daily task (for example, new-row → email draft) built three times, with the run log and billing counter visible. |
| Evidence / rights | A2-EV-0015 (Trends, relative index only). A3-EV-0026/0027 are **affiliate pages, not pricing**. Plan pricing evidence is missing. |
| YouTube title | Make vs n8n Cloud vs Self-Hosted n8n: Same Daily Task Tested |
| Description | "One task, three setups, same input. What each costs per run (pricing checked <date>), what self-hosting really costs (hardware, power, setup time), and where each one wins." + disclosure. No affiliate links. |
| CTA | "Which tool should I break next?" |
| HOLD reasons | No Make or n8n pricing evidence. Accounts and an install are needed (owner action). Self-hosting is not $0 and must be disclosed. |
| Fallback | Swap with a7-04 (READY) and move W3-S04 to the next cycle once pricing is captured and imported. |

### a7-04-w3-s07: connectors and context, READY

| Field | Content |
|---|---|
| Viewer | A Claude Code / AI chat user with many tools or connectors enabled |
| Hook | Frame 0: the context readout of an empty chat already shows tool definitions loaded, with the culprit line highlighted. |
| Proof / demo | Claude Code CLI on this PC. A session with a throwaway **per-session** MCP config vs one with none. Never a global `claude mcp add`. Confirm the context readout command on recording day. |
| Evidence / rights | A3-EV-0022 (official usage doc names tools/connectors as a usage factor, LINK); A6 TOKEN_COST_CAPACITY. |
| YouTube title | How Extra AI Tool Connectors Quietly Fill Your Context Window |
| Description | "Before you type a word, every enabled tool adds its definition to the context. Here's the readout from a real session, and how to keep only what you use." + disclosure |
| CTA | "Count your enabled tools and comment the number." |
| Fallback | If the readout is unclear on the installed CLI version, reshoot as a diagram plus the official doc (Format A) under the same title. |

### a7-05-w3-s15: free voice terms, READY

| Field | Content |
|---|---|
| Viewer | A new creator planning to monetize with a free AI voice |
| Hook | Frame 0: one highlighted sentence from a free plan's terms beside a "monetized channel" badge. The local Apache-2.0 alternative appears at 2 s. |
| Proof / demo | Screen read of both official pages, plus our own local Kokoro render. |
| Evidence / rights | A3-EV-0018 (ElevenLabs terms (i), LINK), A3-EV-0017 (pricing, LINK), A3-EV-0019 (Kokoro-82M model card Apache-2.0, LINK), A2-EV-0159 (inauthentic-content policy, LINK). |
| YouTube title | Read This Before You Monetize a Free AI Voice |
| Description | "What one popular free voice plan's terms say about commercial use, and a local voice under the Apache-2.0 license. Terms read on <date>; this is a reading of public terms, not legal advice." + disclosure |
| CTA | "Which voice tool should I read the fine print on next?" |
| Fallback | If either page changed on re-read, update the card and date. If the section is gone, drop the slot and use a7-09. |

### a7-06-w3-s13: CSV to chart, READY

| Field | Content |
|---|---|
| Viewer | A creator or analyst who wants data Shorts without After Effects |
| Hook | Frame 0: the finished animated bar chart. At 1 s the six CSV rows slide in beside it and one value is edited live. |
| Proof / demo | Local LumReels chart scene with a synthetic 6-row CSV (own data, no PII). Re-render after one edit. Any "60 seconds" claim must be the **measured** data-swap time; first-time setup is longer and is disclosed. |
| Evidence / rights | A3-EV-0004 (LINK); A4 license doc. |
| YouTube title | This Chart Came Straight From a 6-Row CSV |
| Description | "Six rows in, one animated vertical chart out, made from a reusable code template. Real swap time shown; first setup took longer." + disclosure |
| CTA | "Send a 6-row dataset idea in the comments." |
| Fallback | If the chart scene is not supported on 0.1.0, use a static-to-animated bar template and keep the title, or swap with a7-08. |

### a7-07-w3-s10: skill file, EXPLORATION, HOLD

| Field | Content |
|---|---|
| Viewer | A daily AI user re-pasting the same long instructions |
| Hook | Frame 0: the same long instruction block pasted a fifth time. At 1.5 s it collapses into one small skill file and the output matches. |
| Proof / demo | Two controlled runs on the same brief in Claude Code, using subscription quota. |
| Evidence / rights | A2-EV-0014 (Trends, relative index only, LINK). **Missing: the official Skills documentation.** |
| YouTube title | One Skill File vs Re-Prompting Every Morning |
| Description | "Same brief, two ways: paste it daily, or save it once as a skill. What changed in setup time and output." + disclosure |
| CTA | "What instruction do you paste every day?" |
| HOLD reason | There is no official Skills doc in the evidence. Capture it and import it as `wr.evidence/1` before scripting. |
| Fallback | Swap with a7-08, or replace it with another P03 exploration that has evidence. |

### a7-08-w3-s21: prompt caching, READY

| Field | Content |
|---|---|
| Viewer | A paid-plan user who uploads the same document to every chat |
| Hook | Frame 0: the same 20-page doc re-uploaded into five fresh chats, each lighting the meter. Then one project copy marked cached. |
| Proof / demo | Code-rendered diagram plus the official best-practices article. No percentage savings unless measured. States that caches expire after inactivity. |
| Evidence / rights | A3-EV-0023 (official, LINK). |
| YouTube title | Why Pasting the Same Doc Every Chat Burns Your AI Plan |
| Description | "From the official usage best practices (link, checked <date>): why project documents are handled differently from re-pasted ones, and when the cache expires." + disclosure |
| CTA | "Do you keep docs in projects or paste them? Comment." |
| Fallback | If the article changed, re-verify and re-card. If the section was removed, drop the slot. |

### a7-09-a6-f1: Kokoro limits, EXPLORATION, READY

| Field | Content |
|---|---|
| Viewer | A creator considering a free local voice |
| Hook | Frame 0: a waveform with one mispronounced word flagged red. Play it, then the fixed spelling. |
| Proof / demo | Local Kokoro-82M renders on this PC, offline, with no cloud. |
| Evidence / rights | A3-EV-0019, A3-EV-0020 (LINK); A6 F1 topic; A6 V2 pilot report. |
| YouTube title | Free AI Voice: The 5 Words It Still Gets Wrong |
| Description | "A free local voice, tested honestly: five words it gets wrong and the respelling that fixes each." + synthetic-voice disclosure |
| CTA | "Give me a word to test next." |
| Note | Keeps the Day 3 voice cluster (CL-02) alive at $0 while VIDEO_02 is deferred. If the owner publishes the A6 V2 pilot, move F1 later so the two do not overlap. |
| Fallback | If fewer than 5 clear errors are found, retitle to the measured count. Never invent errors. |

### a7-10-w3-s25: YPP 2027, READY (news)

| Field | Content |
|---|---|
| Viewer | A new channel owner planning monetization |
| Hook | Frame 0: two threshold cards side by side, "until Jan 31" and "from Feb 1, 2027", with the changed numbers highlighted. |
| Proof / demo | Screen read of the official Help pages. |
| Evidence / rights | A3-EV-0010..0013 (YouTube Help 72851, 13429240, 12843009, 12504220; revalidated Day 3 W01.E, LINK); A2-EV-0158 (superseded by A3-EV-0012). |
| YouTube title | YouTube's February 2027 Monetization Rules: What New Channels Should Know |
| Description | "What changes on 2027-02-01 and what stays the same until then, from YouTube Help (links, checked <date>). Current thresholds apply until Jan 31, 2027." + disclosure |
| CTA | "Questions about the new rules? Ask below." |
| Fallback | Re-check the 4 pages within 7 days of publishing. If any changed, update before upload. If any page is unavailable, HOLD. |

### a7-11-w3-s28: two mixes, EXPLORATION, READY

| Field | Content |
|---|---|
| Viewer | A creator whose voice-overs sound "cheap" |
| Hook | Frame 0: two identical waveforms, one buried under music, with a loudness meter reading both. "Listen for 3 seconds." |
| Proof / demo | Our own Kokoro stem plus procedural music, mixed twice and measured with ffmpeg ebur128 on this PC. |
| Evidence / rights | A3-EV-0007 (engine mix target; the file mapping is flagged unverified in the registry), A3-EV-0019 (LINK); A4 doc. |
| YouTube title | Same Free AI Voice, Two Mixes: Which One Sounds Cheap? |
| Description | "Same voice, same music, two mixes, both measured. -14 LUFS is an engineering target, not a retention guarantee." + disclosure |
| CTA | "Vote A or B in the comments." |
| Fallback | If the A/B difference is not audible on phone speakers, reframe as "what loudness numbers mean", or drop the slot. |

### a7-12-w3-s05: local LLM 4 GB, HOLD

| Field | Content |
|---|---|
| Viewer | A creator with a budget PC who wants local AI |
| Hook | Frame 0: a "popular claim" card vs a live tokens/sec meter at 0.0. The model starts and the meter settles at the measured number. |
| Proof / demo | Ollama + a small model on the GTX 1650 4 GB / 23.8 GB RAM, with the measured tokens/sec on screen. |
| Evidence / rights | A6 market evidence G01; A6 plan W4. Repo docs only. |
| YouTube title | Local AI on a 4 GB GPU: The Real Speed Test. Say "laptop" only if it is one. |
| Description | "A small local model on a 4 GB GPU: real tokens per second, real setup time, and where it falls short of cloud AI." + disclosure |
| CTA | "Comment your GPU and I'll test it next." |
| HOLD reason | Ollama is not installed (A6 inventory). The install and the model license read need owner approval. |
| Fallback | Swap with the next READY slot, or use the A6 V2 pilot if it is approved for publication. |

### a7-13-w3-s19: agent loops, HOLD

| Field | Content |
|---|---|
| Viewer | Someone building first AI agent workflows |
| Hook | Frame 0: an agent run counter climbing past 40 retries against a 504 timeout; a max-iterations cap stops it at 3. |
| Proof / demo | Local n8n workflow against a **local mock endpoint only**. No external service. |
| Evidence / rights | A2-EV-0015 (Trends, relative only, LINK). The guardrail claim rests on our own demo. |
| YouTube title | Why AI Agents Loop Forever (And the 3-Line Fix) |
| Description | "A real agent retry loop against a timeout, and the three settings that cap it: max iterations, timeout, budget." + disclosure |
| CTA | "What broke your last automation?" |
| HOLD reason | n8n is not installed. The local install and the Sustainable Use License read are owner actions. |
| Fallback | The same lesson as a plain Node script loop (no n8n), shown in Claude Code, if the owner prefers no install. Otherwise swap. |

## 5. Deferred backlog (not in the 13)

| Topic | Reason |
|---|---|
| VIDEO_02 / W3-S02 voice $22 vs free | Needs a **paid ElevenLabs sample**, which conflicts with the $0 rule. The free tier is non-commercial (A3-EV-0018). The `DAY4_HANDOFF` "buy ElevenLabs" directive is REJECTED. The cluster is kept alive by a7-05 / a7-09 / a7-11. |
| W3-S06, S08, S09, S11, S12 | Need paid tools, new accounts or installs not approved at $0, or evidence missing from the store. |
| W3-S14 vidIQ | The vidIQ tiers PNG is byte-identical to the Descript PNG (A7-F2), so the tier terms are unverified. It also needs an account. |
| W3-S16, S17, S18 | Depend on LumReels v0.3.0 capabilities (Day 3) that are not verified on the pinned local 0.1.0 (A7-F3). |
| W3-S20, S22, S23, S24 | Need installs or accounts (local models, n8n or third-party tools), or have no official evidence in the store. |
| W3-S26, S27, S29, S30 | Need competitor-metric comparisons (POLICY_BLOCKED), paid tools, or evidence not yet captured. |
| A6 W1-1 Win+V | Dropped by the owner in A6. |
| A6 V2 Kokoro pilot | Already produced in A6. It can fill any HOLD slot if the owner approves publication (then move a7-09 later). |

Cleared HOLD items return to the next 30-day cycle in the same order. Evidence must be re-imported first, because trends and competitor evidence go stale around 2026-12-21, and pricing and affiliate evidence around 2027-01-06.

## 6. Validation output

Command: `node scripts/a7/validate-plan.ts` (`PlanBodySchema` from `@wr/contracts` + `validatePlanBody` from `@wr/core` + A7 rules). Exit code 0.

```json
{
  "file": "docs/wr-01/a7/plan/plan-a7-proposal.json",
  "schema": "PASS (PlanBodySchema)",
  "schemaVersion": "wr.plan/1.0",
  "canonicalSha256": "95402db83c73d27932a4a58c1b9aa51b8dac696406e6d4f5b528150da7275014",
  "validatePlanBody": "PASS (0 errors)",
  "a7Rules": "PASS",
  "summary": {
    "slots": 13,
    "window": { "start": "2026-12-14", "end": "2027-01-12" },
    "timezone": "America/New_York",
    "readiness": { "READY": 8, "HOLD": 5 },
    "exploration": 3,
    "day3Pillar": { "P02": 4, "P01": 4, "P03": 3, "P04": 2 },
    "repoPillar": { "real-experiments": 6, "free-local-ai": 4, "workflow-automation": 3 },
    "day3Format": { "F": 2, "A": 4, "E": 1, "B": 6 },
    "monetization": { "none": 13 },
    "times": { "09:00": 7, "19:00": 6 }
  }
}
```

The A7 rules checked: no duplicate topic ids or titles, at least 3 exploration slots, the first three slots are W3-S01/S03/S04, 12-14 slots, slots in date order, and every HOLD slot has a reason.
