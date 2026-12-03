# Work Rewired — US market dossier (WR-01.A2, REAL data, PARTIAL)

Prepared 2026-12-03 (UTC) for the manual launch on Mon 2026-12-07. Built only from public, read-only sources and **imported into WR Studio through the normal owner workflow** (profile rev 1, dataClass REAL; score run `rr-rj-z1p0hfn6ir6x-f1`, cutoff 2026-12-03T13:13:27.546Z; A3 export digest `cf82d03f53f7da9a2e16245cbf4133a5598dff33c76e724a4b5ed133f5f9fad2`). Status: **REAL_DOSSIER_STATUS = PARTIAL** — no competitor video metrics and no Google Trends export yet (owner capture needed). Every number below is traced in `raw/evidence.csv`, and every request is listed in `SOURCES_LOG.md`.

## Tóm tắt (Tiếng Việt)

- **Khán giả:** Khảo sát Pew (Mỹ, tháng 2/2026) cho thấy 61% người 30–49 tuổi và 66% người 18–29 tuổi có dùng chatbot AI. 43% người đi làm 30–49 tuổi đã dùng chatbot cho công việc. Pew chỉ có nhóm 18–29 và 30–49, nên **không thể tách ra nhóm 25–44**. Nhóm 25–44 vẫn là **giả thuyết**, cần kiểm bằng YouTube Analytics sau khi ra mắt.
- **Nỗi đau rõ nhất** (Hacker News, đọc qua API): đang trả ~$20/tháng mà không chắc có cần; tò mò AI chạy cục bộ miễn phí nhưng sợ cấu hình khó, máy yếu; gói miễn phí bị cắt dần; chi phí tự động hoá (Zapier) tăng theo khối lượng; lo về quyền riêng tư (71% người Mỹ lo AI làm dữ liệu cá nhân kém an toàn).
- **Chưa có:** số liệu video đối thủ (YouTube bị chặn theo chính sách, cần chủ kênh tự ghi) và Google Trends (cần chủ kênh xuất CSV). Vì vậy mọi điểm "demand" chỉ là ước lượng thận trọng, và "competitorEvidence" để UNKNOWN.
- **Đề xuất ra mắt 07/12:** (1) video dài "AI cục bộ miễn phí có thay được gói $20/tháng không — thử công bằng"; (2) Short "Trước khi mua GPU: kiểm tra máy bạn chạy được gì"; (3) Short "Gói miễn phí của các công cụ AI thật sự gồm gì (12/2026)". Ý tưởng "trước khi gói năm gia hạn" bị app giữ lại (HOLD) vì chưa có bằng chứng nhu cầu, nên chỉ để làm thử nghiệm dự phòng. Cả ba cần chủ kênh tự quay demo trên máy thật, không hứa hẹn tiết kiệm.
- **Kiếm tiền:** chỉ là giả thuyết. Đã đọc điều khoản affiliate chính thức của ElevenLabs (22%/12 tháng), Make (35%), n8n (30%/12 tháng, cấm quảng cáo trả phí) và Descript ($25/người đăng ký mới). Notion đang đóng chương trình. Không có số RPM, không có cam kết doanh thu.

---

## 0. In-app result (what the app computed from this evidence)

| Imported | Count |
|---|---|
| Evidence rows (`wr.evidence/1`) | 139 (124 PUBLIC_READ_VERIFIED, 15 SEARCH_ONLY); 19 stale, 21 unknown freshness (no publication date) as of the cutoff |
| Competitor channel snapshots (`wr.youtube-channels/1`) | 20 (7 over-long discovery notes moved verbatim to `raw/youtube-channels-discovery-notes.md`; nothing else changed) |
| Competitor video observations | **0** — POLICY_BLOCKED / AUTH_REQUIRED; owner capture template in `raw/` |
| Google Trends imports | **0** — owner CSV export pending |
| Topic candidates proposed | 27 (all with evidence IDs resolved from the registry; 0 rejected) |

**Every candidate is HOLD or LOW_PRIORITY.** This is correct, not a failure:
- the demo-availability field is UNKNOWN until the owner confirms they can record each demo, which gives DEMO_REQUIRED_UNAVAILABLE;
- the competitor-outlier component is unknown for all candidates (no video metrics), so coverage is ≤80%;
- some essential claims are not yet evidenced.
Conservative scores range from 21.75 to 43.75. They rank *research priority*; they are not view or viral probabilities. The full table is in `TOPIC_CANDIDATES.md`, and the machine form in `TOPIC_CANDIDATES.json/.csv` and `A3_RESEARCH_EXPORT.json`.

To unblock: (1) for each top candidate, confirm the demo can be recorded on the owner machine, then re-propose with `requiredDemo.available = YES`; (2) import ≥10 videos per format for 5+ competitors (`wr research import preview … --schema wr.youtube-videos/1`) and run outliers; (3) import Google Trends CSVs. Then re-score.

---

## 1. Sources (dated)

Class key: **PRV** = PUBLIC_READ_VERIFIED (page or API actually read); **SO** = SEARCH_ONLY (seen only in a search snippet).

| Source | Publisher date | Read (UTC) | Class | Used for |
|---|---|---|---|---|
| Pew: How opinions and use of AI differ by age | report 2026-06-17 (URL path 2026/06/11) | 2026-12-03 | PRV | Age-bin chatbot use, work use, platform shares |
| Pew: Americans and AI 2026 | 2026-06-17 (field Feb 17–23 2026, n=5,119) | 2026-12-03 | PRV | Overall use, work use, privacy concern |
| Pew: 34% of US adults have used ChatGPT | 2025-06-25 | 2026-12-03 | PRV | 2025 baseline |
| Pew: Americans' Social Media Use 2025 | 2025-11-20 | 2026-12-03 | PRV | YouTube reach (84%) |
| St. Louis Fed: What Work Does Generative AI Do? | 2026-09-01 | 2026-12-03 | PRV | Worker AI use 45% (May 2026) |
| MBO Partners 2025 press release (Beeline) | 2025-09-09 | 2026-12-03 | PRV | Independents, 74% use gen AI |
| MBO 2026 (selfemployed.com coverage) | n/a | 2026-12-03 | SO | 74.9M independents |
| OpenAI: AI's effect on freelance work | 2026-11-10 | 2026-12-03 | PRV | Freelance task shifts |
| Upwork Future Workforce Index 2026 | n/a (403) | 2026-12-03 | SO | Freelancer agent use |
| Influencer Marketing Factory 2026 (Marketing Dive release) | 2026-02-24 | 2026-12-03 | PRV | US creator income, view baselines |
| Epidemic Sound Future Creator Economy 2026 | no date (field Mar–Apr 2026) | 2026-12-03 | PRV | UK+US creators' AI use |
| YouTube Help: YPP eligibility, AI disclosure, monetization policies | policy update 2025-07-15 (monetization) | 2026-12-03 | PRV | Policy constraints |
| Hacker News (Algolia + Firebase APIs): 27 stories, 10 comments | 2025-12 to 2026-12 | 2026-12-03 12:50–12:52Z | PRV | Pain points, engagement |
| GitHub REST API: 13 repos | live | 2026-12-03 12:49–12:50Z | PRV | Stars, latest releases |
| Official pricing/affiliate pages (OpenAI, Anthropic, Notion, Zapier, Make, n8n, Descript, ElevenLabs, Ollama, LM Studio, Obsidian, OBS, Gemini*, CapCut*) | mostly undated | 2026-12-03 | PRV | Prices, free tiers, affiliate terms (*VND-localized) |
| Search snippets: Gemini US, Canva, Perplexity prices; subscription and Zapier migration blogs | various | 2026-12-03 | SO | Gaps in official US pricing; pain-point color |

## 2. Audience hypothesis

**Hypothesis (owner-defined):** US, en-US, ages 25–44, creators, freelancers and solopreneurs who want AI tools and automation that save time or money.

**What supports it (US-measured):**
- AI chatbot use is highest among younger adults. Ever-use is 66% for 18–29 and 61% for 30–49, versus 49% of all adults. Daily use is 34% for 30–49 (Pew, Feb 2026).
- Use at work is concentrated in the same bins: 43% of employed 30–49 and 41% of employed 18–29 have used chatbots for work tasks.
- 34% of both 18–29 and 30–49 have used chatbots to create or edit images or videos. That overlaps directly with creator workflows.
- Confidence is low. Only 23% of 30–49 feel extremely or very confident using chatbots, which leaves room for practical, tested how-to content (inference).
- 45% of US workers aged 18–64 used generative AI for their jobs by May 2026 (St. Louis Fed RPS).
- Independent workers are a large group. MBO's 2025 release says more than 72M US independents and that 74% use generative AI. The 2026 figure of 74.9M was seen only in search.
- Privacy is a widespread concern: 71% of US adults expect AI to make personal information less secure. That supports a local/private-AI angle.

**Why 25–44 stays a hypothesis:**
- Pew bins are 18–29 and 30–49. They cannot be re-cut to 25–44 without microdata, and no conversion is attempted here.
- No source measures who watches YouTube AI-tool content by age. Pew's YouTube-by-age figures were only in a chart image and were not captured.
- Public view or subscriber counts cannot reveal US share or age, and none are used that way.
- **How to test:** after launch, read YouTube Studio Age and Geography for each video (see §8).

## 3. Pain points (evidence-backed)

| # | Pain point | Evidence (class) | Strength |
|---|---|---|---|
| P1 | Paying ~$20/mo for a chatbot while unsure it's needed; curiosity about free local replacements | HN 47190997 (1,073 pts), 49996713, comments 47191706/49998405 (PRV); Tom's Guide and Android Authority audits (SO) | Strong engagement, but HN is a technical audience |
| P2 | Local AI feels hard or "dumb"; unsure what hardware is needed | HN 49402232 (511 pts), 50127979, 48146369, 47788385, comment 49997922 (PRV); Engadget hardware snippet (SO) | Strong (dev-leaning) |
| P3 | Free tiers shrinking or changing | HN 49942592 + comment 49942593 (PRV) on Gemini; official free-tier limits (Claude, Zapier, Descript, ElevenLabs, Make) | Medium |
| P4 | Automation costs scale with volume; self-hosting has hidden maintenance | Zapier pricing table (PRV); n8n license (PRV); Zapier blog counterpoint, DEV post, Discury Reddit tally (SO); HN 46234186 | Medium |
| P5 | Paid creator tools (editing, voice) vs DIY replacements that waste time | HN 49065779 + comments 49072960/49072256 (PRV); Descript/ElevenLabs pricing (PRV) | Medium |
| P6 | Privacy and security of AI features in productivity apps | Pew 71% (PRV); HN 46531565 Notion AI exfiltration report; private notetaker/dictation Show HNs 50454625, 47666024 | Medium |
| P7 | Distrust of "best AI tool" lists and AI-generated recommendations; fatigue with AI slop | HN 49536375 (519 pts), 46403805 (PRV) | Medium; differentiation opportunity |
| P8 | Unpredictable AI and automation costs | HN 47332177 (low engagement) | Weak |

Reddit was not usable (policy, and the search tool refuses reddit.com). The HN community skews technical and global, so these pain points still need validation with the target creator audience.

## 4. Competitor landscape (what is known and unknown)

20 channels are in `raw/youtube-channels.csv`. They were found through list articles and one channel-owned forum. No YouTube pages were fetched.

| Channel | Handle | Subs (source) | Relevance | Overlap |
|---|---|---|---|---|
| Nate Herk | @nateherk | ~1.1M (ryandoser.com article) | 5 | AI automation |
| The AI Advantage | unknown | UNKNOWN | 5 | Practical tool tutorials |
| Futurepedia | unknown | UNKNOWN | 5 | Tool discovery and comparisons |
| Skill Leap AI | unknown | UNKNOWN | 5 | Beginner tool reviews |
| The AI Automators | @TheAIAutomators | UNKNOWN | 5 | Automation workflows |
| Matt Wolfe | @mreflow | "passed 1M" (article) | 4 | AI news and tool reviews |
| Sabrina Ramonov | @sabrina_ramonov | ~462K (article) | 4 | AI playbooks for business owners |
| Mark Kashef | @Mark_Kashef | UNKNOWN | 4 | Agents and automation |
| Jack Roberts | @Itssssss_Jack | UNKNOWN | 4 | No-code agents |
| Corey Ganim | @coreyganim | UNKNOWN | 4 | AI for non-technical entrepreneurs |
| Jeff Su | unknown | UNKNOWN | 4 | Workplace productivity |
| Ryan Doser | @RyanDoserAI | ~43.1K (his own article) | 3 | Smaller; AI tips and marketing |
| AI Luke | @ai-luke | ~121K (article) | 3 | AI coding |
| Corbin Brown | @Corbin_Brown | "over 190K" (article) | 3 | AI coding and tools |
| Grace Leung | @graceleungyl | UNKNOWN | 3 | AI tools for marketers |
| Matthew Berman | unknown | UNKNOWN | 3 | Open models and explainers |
| AI Jason | @AIJasonZ | UNKNOWN | 3 | Agent frameworks |
| Lawrence Systems | @LAWRENCESYSTEMS | UNKNOWN | 3 | Self-hosting and local LLMs |
| n8n (official) | @n8n_io (search only) | UNKNOWN | 3 | Vendor tutorials |
| Kevin Stratvert | unknown | UNKNOWN | 3 | Copilot/Google/ChatGPT tutorials (search only) |

**Unknown for every channel:** upload cadence, typical views, outliers, Shorts share, faceless vs on-camera, US audience share, and channel IDs. Subscriber numbers are approximate figures quoted by one third-party article with no as-of date. A search surfaced vidIQ and Social Blade stats; they were excluded by policy.

**Positioning gap (editorial judgment):** most large channels are face-on and news- or hype-driven, and the automation channels target agency and business owners. There seems to be room for a faceless, evidence-first channel built on dated price captures, honest failure cases and a budget/privacy lens ("local first, pay only when it's worth it"). That needs to be confirmed against real video metrics.

## 5. Sample methodology and gaps

- **Evidence:** 139 rows in `raw/evidence.csv` (format `wr.evidence/1`).
  - 124 PUBLIC_READ_VERIFIED, 15 SEARCH_ONLY.
  - Breakdown: 45 HN, 21 GitHub, 33 official docs/pricing/affiliate/policy, 28 audience research, 12 creator-tools/secondary.
  - HN stories were chosen by keyword searches limited to Dec 2025–Dec 2026 with ≥15–20 comments. Many off-topic hits were discarded. The selection is editorial, not a random sample.
- **Video metrics / outliers:** **NOT_RUN.** YouTube automated collection is POLICY_BLOCKED and the Data API is AUTH_REQUIRED. Only one real video ID was found on a permitted page, and it is in `raw/youtube-videos-TEMPLATE.csv`. The owner needs to capture ≥10 videos per format per channel (`raw/owner-capture-instructions.md`).
- **Google Trends:** **NOT_RUN.** Pending owner CSV exports; comparison groups are suggested in the instructions.
- **Demand scores** in `TOPIC_CANDIDATES_DRAFT.json` are DERIVED from HN engagement and GitHub stars, or null. They are deliberately conservative (≤45/100). GitHub stars measure global developer popularity, not US viewer demand.
- **Pricing:** official pages read 2026-12-03.
  - US USD prices are unverified for Gemini, CapCut, Canva and Perplexity (localized pages, 403, or no rendered prices).
  - The ChatGPT Go and Pro prices come from OpenAI's Jan 2026 announcement.
  - Re-verify every price on the day of recording.

## 6. Monetization hypotheses (potential, unverified)

- **Ads:** require YPP. Per the YouTube Help page: 1,000 subscribers plus either 4,000 watch hours in 12 months or 10M Shorts views in 90 days. AI-assisted faceless content is allowed if it is not mass-produced or template-like and it shows a creator perspective. Disclosure is needed only for realistic synthetic content, not for AI-assisted scripts or your own cloned voice. No RPM or revenue estimates are made.
- **Software affiliate:** official terms read 2026-12-03. These are program terms, not expected earnings.
  - ElevenLabs: 22% of payments for the first 12 months.
  - Make: 35%, with the page stating both 12 and 24 months; 30-day cookie; $100 minimum; 3 paying referrals.
  - n8n Cloud: 30% for 12 months; paid ads with affiliate links prohibited.
  - Descript: $25 per new subscriber.
  - Notion's program is closed to new affiliates.
  - Terms for OpenAI, Anthropic, Google, Zapier, Ollama and LM Studio are unknown.
  - FTC disclosure is required where stated.
- **Own digital products (hypothesis):** subscription-audit worksheet, automation cost calculator, local-AI settings cheat sheet. The IMF 2026 survey puts product/merch plus affiliate at 21.2% of US creator income. Demand is untested.
- **Baseline realism:** IMF/HypeAuditor found 59.1% of long-form YouTube creators and 39.94% of Shorts creators average under 1K views per post. Low early numbers are normal and are not a verdict.

## 7. Top 3 launch candidates for Mon 07 Dec

All three require the owner's own demo footage. Titles use conditional wording, and no savings or results are claimed until shown on screen.

### 1. Can a Free Local AI Replace a $20/Month Chatbot? A Fair Test (long, 5–10 min, `save-money-free-local-ai`)
- **First frame:** split screen of a $20 receipt and a laptop running a local model with Wi-Fi visibly off, with the same prompt typing into both.
- **Value:** a decision rule for keeping, downgrading or cancelling a paid chatbot, based on 4–5 everyday tasks.
- **Evidence:**
  - Plus and Claude Pro are $20 monthly (official pages).
  - Ollama says local use is free and unlimited (official page).
  - HN cancellation and local-LLM threads (1,073 / 648 / 511 points).
  - Pew: 71% have privacy concerns.
- **Demo:** install Ollama on the owner's machine, run identical tasks locally and on a paid plan, and show the failures too. State the hardware on screen.
- **Caveats:**
  - HN users report that small context windows and misconfiguration hurt local results.
  - Outcomes depend on hardware.
  - Do not claim a viewer will save money.

### 2. Before You Buy a GPU: Check What Local AI Your Computer Can Already Run (Short, 35–75 s, `save-money-free-local-ai`)
- **First frame:** a cursor hovering over a "Buy GPU" button, then a cut to the system-info RAM panel.
- **Value:** a zero-cost first step, and a natural companion to #1.
- **Evidence:**
  - "What can my hardware run" Show HNs got 283–331 points.
  - Ollama is available on macOS, Windows and Linux (official page).
  - The RAM guidance comes from a search snippet only, so phrase it as "roughly" and verify on your own machine.
- **Demo:** check specs and run one small model on camera.
- **Caveats:** it is a hardware-dependent claim; avoid naming universal thresholds as fact.

### 3. What AI Free Tiers Actually Include Right Now (December 2026) (Short, `save-money-free-local-ai`)
- **First frame:** a "$0" price tag with a magnifier over the fine print.
- **Value:** a dated snapshot that helps viewers decide whether paying is necessary at all, and pairs with #1.
- **Evidence (official pages read 2026-12-03):** Claude Free has 5-hour and weekly limits. ElevenLabs Free gives 10k credits/month, Descript Free 60 media minutes/month, Zapier Free 100 tasks/month and Make Free 1,000 credits/month. Demand signal: an HN thread on Gemini's free-tier change (61 points, 53 comments). App: conservative 37, coverage 80%, HOLD only for DEMO_REQUIRED_UNAVAILABLE.
- **Demo:** screen captures of each official US-locale pricing page on recording day. No purchase is needed ($0).
- **Caveats:** free tiers change often, so put the capture date on screen. Gemini and CapCut US details are unverified (VN-localized pages), so leave them out or label them.

*The renewal checklist ("Before Your Annual AI Plans Renew") moved to the backups. The app holds it for DEMAND_EVIDENCE_MISSING, so it is only a low-cost seasonal experiment, not a research-backed pick.*

## 8. 7-day launch experiment (07–13 Dec)

Publish the three candidates in the order the owner can produce them; the long video does not have to be first. For each video, record snapshots at 48 h and 7 days from YouTube Studio with observed_at times:

- **US geography share** (Audience > Geography): tests the US-primary assumption.
- **Age buckets** (Audience > Age): YouTube's buckets also won't map exactly to 25–44. Record them as shown (e.g., 25–34, 35–44).
- **Shorts:** "Stayed to watch" vs "Swiped away".
- **Long:** average percentage viewed and the retention curve at 0:30 and 1:00.
- **Shares, subscribers gained, comments** (note which pain points viewers raise).
- **Clicks** on end screens or description links.

**Decision rule (pre-registered, editorial):** compare formats and angles only with each other, not with competitor numbers. Treat any single-video result as weak evidence. Expect low absolute views in week 1 (see the IMF baseline). Feed the results, plus the owner's competitor capture and Trends CSVs, back into scoring before choosing the next batch.

## 9. Evergreen backups (3–5)

1. **Ollama vs LM Studio for Non-Developers: Which to Try First** (long, tool-comparisons). Official pricing read; HN ease-of-use debate.
2. **Zapier vs Make vs n8n for a One-Person Business** (long, tool-comparisons). Official free tiers and licenses, plus the only verified affiliate programs in the automation pillar. Make USD prices are still unknown.
3. **Free Local Transcription With Whisper: Good Enough for Creators?** (long, save-money). MIT-licensed projects (GitHub), with an HN report of DIY transcription failures as counterevidence.
4. **Cloning Your Own Voice for YouTube: What You Do and Don't Have to Disclose** (Short, ai-experiments). Primary-source YouTube policy; no demo needed.
5. **Before Your Annual AI Plans Renew: A Year-End Checklist** (Short, seasonal). Official annual-vs-monthly price gaps exist, but there is **no demand evidence** (HOLD: DEMAND_EVIDENCE_MISSING). Use it only as a cheap test.
6. **Why "Best AI Tool" Lists (and AI Answers) Can Be Gamed** (Short, ai-experiments). HN 519-point report. Read the original report before scripting.

---
*Not a content calendar or approval, no scripts, no guarantees of US viewers, age targeting or income. Re-verify prices and policies on recording day. `US_MARKET_DOSSIER_DRAFT.md` is the research agent's pre-import draft, kept for provenance.*
