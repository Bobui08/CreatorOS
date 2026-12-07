# WR-01.A6 research: market evidence and topic candidates for a 30-day Shorts plan

Channel: Work Rewired. Audience: US adults interested in tech and productivity, American English. Style: faceless screen demos, rendered locally with $0 tools. Pillars (provisional): **AI Automation, Free AI Tools, Smarter Workflows**.

Gathered 2026-12-07 (UTC). Read-only: no sign-in, no paid API, no install.

Labels:
- **DOC_VERIFIED**: an official product doc was read.
- **PUBLIC_OBSERVED**: a public page or API was read, with the time of observation.
- **UNVERIFIED**: not confirmed.

Numbers without a source are not used. Anything unknown is written UNKNOWN, never 0.

## 0. Bottom line

1. **No US demand evidence exists for any topic.**
   - Google Trends was not readable: HTTP 429, recorded as TRENDS_UNAVAILABLE.
   - Competitor video metrics remain POLICY_BLOCKED (see §2.3).
   - The only demand signals are GitHub stars and Hacker News engagement. Both are global and developer-heavy.
   - So no topic rates STRONG, and the best rating is MEDIUM.
2. **4 of 15 topics are READY_FOR_SCRIPT.** For these, the facts come from an official doc and the demo tool was observed on this PC:
   - Windows Live Captions (F2)
   - Clipboard history (S1)
   - Snipping Tool text actions (S2)
   - Kokoro limits follow-up (F1)
   
   None of them is an AI Automation topic. The other 11 are RESEARCH_REQUIRED; see the table in §3.
3. **Local inventory (PUBLIC_OBSERVED on this PC, 2026-12-07 ~09:05Z):**
   - Windows 11 Home **Insider Preview** build 26340
   - 23.8 GB RAM
   - GPUs: NVIDIA GeForce GTX 1650 and Intel UHD
   - Python 3.12.7, Node/npm, ffmpeg and winget are present
   - Snipping Tool 11.2610.23.0 and Power Automate Desktop 1.0.2168.0 are installed, and `LiveCaptions.exe` is present
   - **Ollama, PowerToys and Codex are not installed**
   - Because this is an Insider build, Windows UI can differ from the docs. Every built-in demo should be checked on recording day.

## 1. What already existed (A2 and A6) and how old it is

| Item | Date | Status now | Where |
|---|---|---|---|
| US audience research: Pew (Feb 2026 field, published 2026-06-17), St. Louis Fed (2026-09-01), MBO 2025, IMF 2026 | Read 2026-12-03 | Still the only US-measured evidence. It covers AI adoption and privacy concern, not YouTube viewing. The 25–44 age range stays a hypothesis. | `docs/wr-01/a2/dossier/US_MARKET_DOSSIER.md` §1–2 |
| Pain points P1–P8 from Hacker News. Strongest: "$20/month chatbot, is it worth it" (HN 47190997, 1,073 points) and "local AI is hard" (HN 49402232, 511 points) | Read 2026-12-03 | Still valid. The HN audience is technical and global. | dossier §3 |
| 139 evidence rows, 27 topic candidates, all HOLD or LOW_PRIORITY. Main hold: DEMO_REQUIRED_UNAVAILABLE. | Score run 2026-12-03 | Not re-scored here. The A2 pillars (save-money, tool-comparisons, ai-automation, ai-experiments) differ from the A6 pillars. | `TOPIC_CANDIDATES.md` |
| 20 competitor channels. 0 video observations. Outlier run NOT_RUN. | 2026-12-03 | Unchanged. No new competitor metrics. | `COMPETITOR_OUTLIER_REPORT.md` |
| GitHub stars for 13 repos | API read 2026-12-03 12:49–12:50Z | Refreshed in §2.1 | `SOURCES_LOG.md` §1 |
| Google Trends | NOT_RUN | Still unavailable (429). Owner export needed (§5). | dossier §5 |
| A6 pilot: Kokoro-82M local voiceover Short, produced and in private review | 2026-12-07 | Proves the render pipeline and the Kokoro demo on this PC | `CONTENT_LEARNING_AND_PLAN.md` §5 |
| A6 plan | 2026-12-07 | "Not REAL_PLAN_READY: there is no market evidence". 2 Shorts/week in weeks 1–2, then 3/week. Tue/Thu 18:00 ET. | `CONTENT_LEARNING_AND_PLAN.md` §6 |

## 2. Fresh evidence (2026-12-07)

### 2.1 GitHub repositories (PUBLIC_OBSERVED, GitHub REST API, unauthenticated)

Stars measure global developer popularity, not US viewer demand.

| ID | Repo | Stars (observed UTC) | A2 value (2026-12-03) | License | Latest release |
|---|---|---|---|---|---|
| G01 | ollama/ollama | 189,428 (08:59:55Z) | 188,979 | MIT | v0.40.21, 2026-12-04 |
| G02 | ggml-org/whisper.cpp | 55,972 (08:59:58Z) | 55,829 | MIT | v1.9.6, 2026-11-23. **The latest release lists no binary assets** (checked 09:02:33Z), so there is no ready-made Windows exe in that release. |
| G03 | SYSTRAN/faster-whisper | 27,307 (09:00:00Z) | 27,207 | MIT | v1.2.1, 2025-10-31 |
| G04 | hexgrad/kokoro | 10,638 (09:00:03Z) | n/a | Apache-2.0 | no GitHub releases (404) |
| G05 | n8n-io/n8n | 213,379 (09:00:06Z) | 212,969 | NOASSERTION (Sustainable Use License per A2) | n8n@3.4.5, 2026-12-07 |
| G06 | microsoft/PowerToys | 141,864 (09:00:09Z) | n/a | MIT | v0.102.3290, 2026-12-01 |
| G07 | upscayl/upscayl | 53,918 (09:00:11Z) | n/a | AGPL-3.0 | v2.15.0, **2024-12-25**. The last release is about 2 years old, though there were pushes on 2026-12-06. |
| G08 | janhq/jan | 46,494 (09:00:14Z) | 46,358 | NOASSERTION | v0.8.8, 2026-10-28 |
| G09 | espanso/espanso | 14,887 (09:00:16Z) | n/a | GPL-3.0 | v2.4.1, 2026-09-02 |
| G10 | open-webui/open-webui | 160,412 (09:00:19Z) | 160,133 | NOASSERTION | v0.13.5, 2026-11-25 |
| G11 | obsproject/obs-studio | 80,657 (09:00:21Z) | 80,460 | GPL-2.0 | 33.0.3, 2026-11-22 |
| G12 | ShareX/ShareX | 41,803 (09:00:29Z) | n/a | GPL-3.0 | v22.5.0, 2026-11-26 |
| G13 | microsoft/markitdown | 200,167 (09:00:31Z) | n/a | MIT | v0.1.10, 2026-12-03 |
| G14 | Stirling-Tools/Stirling-PDF | 98,289 (09:00:34Z) | n/a | NOASSERTION | v3.5.0, 2026-11-22 |
| G15 | lmstudio-ai/lms (CLI only) | 5,467 (09:00:26Z) | 5,461 | MIT | no GitHub releases |

### 2.2 Hacker News (PUBLIC_OBSERVED, Algolia API, stories since 2025-12-01, read 09:00–09:01Z)

New searches found only weak signals for the new Windows-centric topics:
- **H01** "The miracle of PowerToys…" (47450149): 29 points, 12 comments, 2026-03-20.
- **H02** Kokoro-based TTS Show HN (50506255): 14 points, 6 comments, 2026-11-15.
- **H03** local transcription Show HN (49098260): 97 points, 21 comments, 2026-07-29. It is Apple Silicon, so it does not transfer directly to Windows.
- **H04** "Zapier/Make vs self-hosted n8n cost calculator" (50687997): 1 point, 2026-11-29.
- **H05** "I 4x'd a … photo through 8 upscaling models" (49082198): 17 points, 13 comments, 2026-07-28.
- **H06** "Local LLM Setup on Windows with Ollama and LM Studio" (47110823): 4 points, 2026-02-22.

"Power Automate Desktop", "Windows Live Captions", "espanso" and "markitdown" had no on-topic story with 10 or more points.

The strong A2 signals (P1 and P2 above) remain the best demand evidence for the local-AI topics.

### 2.3 Sources that were not usable

| Source | Status | Reason |
|---|---|---|
| Google Trends (trends.google.com explore, geo=US, past 3 months) | **TRENDS_UNAVAILABLE** | HTTP 429 at about 09:02Z. No data. The owner CSV export procedure is in §5. |
| Public YouTube channel and video pages | **POLICY_BLOCKED, not fetched** | A2 set automated YouTube page collection to POLICY_BLOCKED (YouTube ToS, robots; `SOURCE_CAPABILITY_MATRIX.md` line 8) and allowed manual owner capture only. This research track kept that rule instead of overriding it. No view counts are reported. To change this, the owner must change the A2 policy, or capture by hand using `docs/wr-01/a2/dossier/raw/owner-capture-instructions.md`. |
| Third-party YouTube stats sites (vidIQ, Social Blade) | Excluded | Same policy as A2 |
| Reddit | Not fetched | Same policy as A2 |

### 2.4 Official product docs read (DOC_VERIFIED)

| ID | Fact used | Source |
|---|---|---|
| D01 | Ollama for Windows: Windows 10 22H2 or newer (Home or Pro). The installer needs no admin and installs to the home folder. The binary needs at least 4 GB of disk; models take "tens to hundreds of GB". API at `http://localhost:11434`. NVIDIA driver 551.61 or newer. | https://docs.ollama.com/windows |
| D02 | Ollama supports NVIDIA compute capability 5.0+ with driver 550+. The table lists "GTX 1650 Ti" at 7.5. **The plain GTX 1650 is not named**, so support is an inference. | https://docs.ollama.com/gpu |
| D03 | The Ollama Windows download page says "Large models are slow on a computer without a strong GPU". It makes **no statement about offline use**, so offline use must be shown on screen, not claimed from the docs. | https://ollama.com/download/windows |
| D04 | PowerToys Text Extractor: Win+Shift+T. OCR from anywhere on screen into the clipboard. The output "may not be perfect". It depends on installed OCR language packs. ms.date 2026-10-14. | https://learn.microsoft.com/en-us/windows/powertoys/text-extractor |
| D05 | PowerToys Advanced Paste: Win+Shift+V opens the window. Plain text (Ctrl+Win+Alt+V), Markdown, JSON, .txt/.html/.png and image-to-text (local OCR) **run locally without AI**. "Paste with AI" is **off by default** and can use local providers **Ollama**, Foundry Local or Phi Silica (Copilot+ PCs only), or online providers that need an API key. There is a CLI, `PowerToys.AdvancedPaste.CLI.exe`. Updated 2026-11-17. | https://learn.microsoft.com/en-us/windows/powertoys/advanced-paste |
| D06 | Live Captions: Win+Ctrl+L. Processing happens on the device and captions work without internet. Windows 11 22H2 or later. **Translation needs a Copilot+ PC** (24H2 or later). | https://support.microsoft.com/en-us/windows/use-live-captions-to-better-understand-audio-b52da59c-14b8-4031-aeeb-f6a47e6055df |
| D07 | Clipboard history: Win+V, then Turn on. Holds 25 entries; the oldest unpinned ones are removed first. Cleared on restart except pinned items. Each item up to 4 MB. Sync across devices is optional and tied to an account. | https://support.microsoft.com/en-us/windows/clipboard-in-windows-c436501e-985d-1c8d-97ea-fe46ddf338c6 |
| D08 | Snipping Tool: Win+Shift+S. **Text actions** copy text from a snip, with recognition on the device. Quick redact hides emails and phone numbers. Video snips (Win+Shift+R) on Windows 11. | https://support.microsoft.com/en-us/windows/use-snipping-tool-to-capture-screenshots-00246869-1843-655f-f220-97299b865f6b |
| D09 | Power Automate for desktop: Windows 11 Home can author flows and run them locally (attended), but there are no cloud triggers. A free Microsoft account can use the recorder, designer and 400+ actions, with storage in OneDrive. AI Builder, cloud connectivity and sharing need a premium org account. Needs an internet connection. Requirements page dated 2026-03-24. | https://learn.microsoft.com/en-us/power-automate/desktop-flows/requirements ; https://learn.microsoft.com/en-us/power-automate/desktop-flows/introduction |
| D10 | n8n with npm: `npx n8n` needs Node 20.19 to 24.x. Editor at `localhost:5678`. **The npm package stays on the 2.x line**; n8n 3.x needs Docker or the one-line install. | https://docs.n8n.io/hosting/installation/npm/ |
| D11 | LM Studio terms (Version: August 23, 2026): the license covers "personal and / or internal business purposes". No SaaS or resale. Some features may be paid. | https://lmstudio.ai/terms |
| D12 | faster-whisper: Python 3.9+, `pip install faster-whisper`. CPU example with int8. The GPU path needs CUDA 12 and cuDNN 9. **Models download from Hugging Face on first use.** MIT. | https://github.com/SYSTRAN/faster-whisper |
| D13 | MarkItDown: Python 3.10 to 3.14. `pip install 'markitdown[all]'`. CLI `markitdown file.pdf -o file.md`. Image captioning and audio transcription use web-hosted services, and the Azure options are billable, so install only the needed extras for local use. MIT. | https://github.com/microsoft/markitdown |
| D14 | Upscayl: AGPL-3.0, Windows 10+. Needs a Vulkan-compatible GPU; it "won't work with most iGPUs or CPUs". The README does not state offline operation. | https://github.com/upscayl/upscayl |
| D15 | Trends export: Explore > enter terms > Download (top right of chart) > CSV. Cite as "Data source: Google Trends". | https://support.google.com/trends/answer/4365538?hl=en |

Affiliate status (A2, 2026-12-03, DOC_VERIFIED): ElevenLabs, Make, n8n Cloud and Descript have programs. Notion is closed. Every free local tool here has **no affiliate program found**: Ollama, PowerToys, Windows built-ins, Kokoro, Whisper, MarkItDown, Upscayl, LM Studio. Their monetization is "none", apart from future YPP ads.

## 3. Topic candidates (15)

Demand ratings:
- **STRONG**: US-geo search or measured outlier evidence.
- **MEDIUM**: several independent signals (high-engagement HN pain point, large repo, US survey adjacency) that are not US-specific.
- **WEAK**: one weak signal.
- **NONE**: no demand evidence.

No topic qualifies for STRONG.

Readiness:
- **READY_FOR_SCRIPT**: the facts are DOC_VERIFIED and the demo tool was observed on this PC. Recording-day UI checks are still required.
- **RESEARCH_REQUIRED**: otherwise. The missing item is named.

### Summary table

| # | Topic | Pillar | Evergreen | Demand | Readiness |
|---|---|---|---|---|---|
| A1 | Summarize a long file offline with one PowerShell line (Ollama local API) | AI Automation | Evergreen with version risk | MEDIUM | RESEARCH_REQUIRED |
| A2 | Free offline transcription on a normal PC (faster-whisper, CPU) | AI Automation | Evergreen | WEAK | RESEARCH_REQUIRED |
| A3 | A grammar-fix hotkey that never leaves your PC (Advanced Paste + Ollama) | AI Automation | Timely (feature new in 2026 docs) | WEAK | RESEARCH_REQUIRED |
| A4 | Feed any PDF or Word file to AI cleanly: convert to Markdown locally (MarkItDown) | AI Automation | Evergreen | WEAK | RESEARCH_REQUIRED |
| A5 | Your first automation without a Zapier bill: n8n on your own PC | AI Automation | Timely (version split) | WEAK | RESEARCH_REQUIRED |
| F1 | Free local voiceover, the honest part: where Kokoro gets it wrong | Free AI Tools | Evergreen | WEAK | **READY_FOR_SCRIPT** |
| F2 | Windows 11 already has free AI captions that work offline (Live Captions) | Free AI Tools | Evergreen | NONE | **READY_FOR_SCRIPT** |
| F3 | Run a ChatGPT-style model with Wi-Fi off on a 4 GB-VRAM laptop | Free AI Tools | Evergreen with version risk | MEDIUM | RESEARCH_REQUIRED |
| F4 | Upscale an old low-res screenshot for free (Upscayl) | Free AI Tools | Evergreen, with a stale-release risk | WEAK | RESEARCH_REQUIRED |
| F5 | "Free for work?" What LM Studio's terms actually say | Free AI Tools | Timely (terms versioned) | WEAK | RESEARCH_REQUIRED |
| S1 | Win+V: the clipboard trick that remembers your last 25 copies | Smarter Workflows | Evergreen | NONE | **READY_FOR_SCRIPT** |
| S2 | Copy text out of any screenshot, and auto-hide emails and phone numbers (Snipping Tool) | Smarter Workflows | Evergreen | NONE | **READY_FOR_SCRIPT** |
| S3 | Grab text from a paused video or an image (PowerToys Text Extractor) | Smarter Workflows | Evergreen | WEAK | RESEARCH_REQUIRED |
| S4 | Stop pasting weird formatting: Paste as plain text, Markdown or JSON (PowerToys) | Smarter Workflows | Evergreen | WEAK | RESEARCH_REQUIRED |
| S5 | The free automation app already on Windows 11: auto-sort Downloads (Power Automate for desktop) | Smarter Workflows | Evergreen | NONE | RESEARCH_REQUIRED |

That is 4 READY (F1, F2, S1, S2) and 11 RESEARCH_REQUIRED.

### AI Automation

**A1. Summarize a long file offline with one PowerShell line (Ollama local API)**
- **Viewer:** a US knowledge worker who pastes documents into a paid chatbot and worries about privacy.
- **Hook:** "This summary was written with my Wi-Fi turned off."
- **Proof/demo (Windows 11):**
  1. Taskbar: Wi-Fi toggled off, shown on screen.
  2. Windows Terminal: `Invoke-RestMethod` POST to `http://localhost:11434/api/generate` with the contents of a self-written .txt file.
  3. Show the output and the elapsed time. Show Task Manager GPU/RAM.
- **Competition:** UNKNOWN (no video metrics). Local-LLM tutorials exist (A2 channel list), but this exact one-line PowerShell angle is untested.
- **Monetization:** none.
- **Rights/facts:**
  - Own text only.
  - Name the model and its license on screen.
  - Do not claim "works offline" from the docs (D03 is silent); show it.
  - GTX 1650 support is an inference (D02).
- **Evidence:** G01, D01, D02, D03; A2 HN 47190997 (1,073 points), HN 49402232 (511 points); Pew privacy figure (A2).
- **Demand:** MEDIUM. Strong global HN pain-point engagement plus a very large repo. No US or search data.
- **Readiness:** RESEARCH_REQUIRED.
  - Ollama is not installed.
  - Model choice and actual speed on the GTX 1650 / 23.8 GB machine are unmeasured.
  - The model license still needs to be read.

**A2. Free offline transcription on a normal PC (faster-whisper, CPU)**
- **Viewer:** a creator or freelancer paying for transcription minutes.
- **Hook:** "A 50-second voiceover, transcribed on my CPU. No upload."
- **Proof/demo:**
  1. Python venv in Terminal.
  2. Transcribe the **A6 pilot's own Kokoro audio**, which keeps the rights clean.
  3. Show the text side by side with the original script, and mark every error.
- **Competition:** UNKNOWN.
- **Monetization:** none. Paid alternatives (Descript) have an affiliate program per A2, but recommending one would conflict with the $0 angle.
- **Rights/facts:**
  - The first run downloads the model from Hugging Face (D12), so "offline" is true only after that.
  - State the Whisper model license on screen after reading it.
- **Evidence:** G03, G02 (no Windows binaries in the latest release), D12; A2 P5; H03.
- **Demand:** WEAK. Only HN mentions (H03 is about Mac).
- **Readiness:** RESEARCH_REQUIRED. Missing: install in a venv (Python 3.12.7 is present), a measured CPU time, and the model license read.

**A3. A grammar-fix hotkey that never leaves your PC (PowerToys Advanced Paste + Ollama)**
- **Viewer:** an office worker who pastes drafts into ChatGPT to clean them up.
- **Hook:** "Copy, hotkey, fixed, and nothing was sent online."
- **Proof/demo:**
  1. PowerToys Settings > Advanced Paste > Model providers > Ollama.
  2. Copy a messy sentence, press the Fix spelling and grammar shortcut, show the result.
  3. Show the network icon offline.
- **Competition:** UNKNOWN. The feature is recent (doc updated 2026-11-17), so competition is probably thin (inference).
- **Monetization:** none.
- **Rights/facts:**
  - Paste with AI is off by default.
  - Online providers need paid API keys. Do not show those, and never enter a key.
- **Evidence:** D05, G06, G01.
- **Demand:** WEAK (H01, 29 points).
- **Readiness:** RESEARCH_REQUIRED. Missing: PowerToys and Ollama are not installed, and the end-to-end run is unverified.

**A4. Feed any PDF or Word file to AI cleanly: convert to Markdown locally (MarkItDown)**
- **Viewer:** a person whose chatbot "can't read" their PDF tables.
- **Hook:** "Your AI isn't dumb. Your PDF is."
- **Proof/demo:**
  1. Run `markitdown sample.pdf -o sample.md` on a self-made PDF with a table.
  2. Open the .md file in Notepad next to the PDF.
- **Competition:** UNKNOWN.
- **Monetization:** none.
- **Rights/facts:**
  - Install only the local extras (`[pdf, docx]`). The `[all]` extras pull in web-hosted features (D13).
  - Show the README security note that MarkItDown runs with the current user's privileges.
- **Evidence:** G13 (200,167 stars), D13; A2 P7 (distrust of AI output).
- **Demand:** WEAK. The repo is very popular with developers; there is no viewer evidence.
- **Readiness:** RESEARCH_REQUIRED. Missing: install in a venv and a test conversion of a table PDF.

**A5. Your first automation without a Zapier bill: n8n on your own PC**
- **Viewer:** a solopreneur seeing Zapier task costs rise (A2 P4).
- **Hook:** "Same automation, $0 per task, on your own PC."
- **Proof/demo:**
  1. Run `npx n8n`, open `localhost:5678`.
  2. Build one workflow: Schedule trigger > read an RSS feed > write a local file.
- **Competition:** crowded. A2 lists Nate Herk, The AI Automators and n8n's own channel (metrics UNKNOWN).
- **Monetization:** the n8n affiliate covers **n8n Cloud** only (30% for 12 months; paid ads with affiliate links prohibited; A2). It is not relevant to self-hosting, so treat it as none.
- **Rights/facts:**
  - The npm route gives the **2.x line**, while the latest release is 3.4.5 (D10, G05). The video must not imply the npm route is the newest n8n.
  - The Sustainable Use License limits commercial redistribution (A2).
- **Evidence:** G05, D10; A2 P4, Zapier pricing (A2); H04.
- **Demand:** WEAK for a Shorts audience. The A2 HN signals are moderate.
- **Readiness:** RESEARCH_REQUIRED. Missing: whether the Node version is between 20.19 and 24.x (not checked), and a test run. A Short may be too short for this demo; consider long form.

### Free AI Tools

**F1. Free local voiceover, the honest part: where Kokoro gets it wrong**
- **Viewer:** a faceless creator choosing a voice tool.
- **Hook:** "I used a free AI voice for my last video. Here are the 3 places it slipped."
- **Proof/demo:**
  1. Render the same short script through the existing A6 Kokoro pipeline.
  2. Play the clips with on-screen captions highlighting mispronunciations or odd pauses that were actually heard.
- **Competition:** UNKNOWN.
- **Monetization:** none. ElevenLabs has an affiliate per A2, but steering viewers to it would contradict the $0 angle. Owner decision.
- **Rights/facts:**
  - Apache-2.0 (A6 facts and handoff).
  - Disclose that the voice is synthesized.
  - Report only errors actually heard; no invented examples.
- **Evidence:** G04; A6 pilot (`CONTENT_LEARNING_AND_PLAN.md` §1–2, handoff A6-22); H02.
- **Demand:** WEAK.
- **Readiness:** **READY_FOR_SCRIPT**. The facts were verified in A6 and the demo already ran on this PC.

**F2. Windows 11 already has free AI captions that work offline (Live Captions)**
- **Viewer:** anyone in calls or videos without subtitles.
- **Hook:** "Press three keys and every sound on your PC gets subtitles, even offline."
- **Proof/demo:**
  1. Wi-Fi off.
  2. Win+Ctrl+L.
  3. Play the A6 pilot audio (own content) and show the captions bar.
- **Competition:** UNKNOWN. Built-in Windows tips are probably widely covered (editorial, UNVERIFIED).
- **Monetization:** none.
- **Rights/facts:**
  - On-device and offline per D06.
  - **Do not show translation.** It needs a Copilot+ PC, and this PC is not one (no NPU observed).
  - Insider build: confirm the UI on recording day.
- **Evidence:** D06; local check that `LiveCaptions.exe` is present.
- **Demand:** NONE (no signal found).
- **Readiness:** **READY_FOR_SCRIPT**.

**F3. Run a ChatGPT-style model with Wi-Fi off on a 4 GB-VRAM laptop GPU**
- **Viewer:** someone paying $20/month and unsure the plan is needed (A2 P1).
- **Hook:** "Same question to a free model on my laptop with Wi-Fi off. Here's the honest gap."
- **Proof/demo:**
  1. Ollama install screen.
  2. `ollama run <small model>`.
  3. Wi-Fi off; ask 2 everyday prompts.
  4. Show the speed and one visible failure.
- **Competition:** crowded with "local LLM" videos (A2 landscape). Metrics UNKNOWN.
- **Monetization:** none.
- **Rights/facts:**
  - "GTX 1650 works" is an inference (D02).
  - Never claim parity with paid models.
  - Show model license terms.
- **Evidence:** G01, G10, D01–D03; A2 HN 47190997 and 49402232; H06.
- **Demand:** MEDIUM. Same basis as A1.
- **Readiness:** RESEARCH_REQUIRED. Missing: install, model selection and license, and a measured speed.

**F4. Upscale an old low-res screenshot for free (Upscayl)**
- **Viewer:** a creator with blurry old assets.
- **Hook:** "Free AI upscaler. Before and after, nothing uploaded."
- **Proof/demo:**
  1. Load an own low-res screenshot into the Upscayl Windows app.
  2. Show a before/after slider at 4x and the GPU in Task Manager.
- **Competition:** UNKNOWN.
- **Monetization:** none.
- **Rights/facts:**
  - AGPL-3.0.
  - Needs a Vulkan GPU, and most iGPUs fail (D14). GTX 1650 Vulkan support is assumed (inference).
  - The **last release is 2024-12-25** (G07). Check that it still runs.
- **Evidence:** G07, D14, H05.
- **Demand:** WEAK.
- **Readiness:** RESEARCH_REQUIRED. Missing: install and test, plus offline confirmation.

**F5. "Free for work?" What LM Studio's terms actually say**
- **Viewer:** an employee who wants local AI at work.
- **Hook:** "Before you install a local AI app at work, read these two lines."
- **Proof/demo:** screen-capture the terms page (version date visible), highlighting "personal and / or internal business purposes" and the no-SaaS clause. No install needed.
- **Competition:** UNKNOWN.
- **Monetization:** none.
- **Rights/facts:**
  - Quoting terms is short-excerpt fair use territory. Keep it minimal.
  - Not legal advice; say so on screen.
- **Evidence:** D11 (Version August 23, 2026), G15.
- **Demand:** WEAK.
- **Readiness:** RESEARCH_REQUIRED. Missing: whether employer IT policies are a real viewer concern (no evidence), and a check of the LM Studio pricing page for current paid features.

### Smarter Workflows

**S1. Win+V: the clipboard trick that remembers your last 25 copies**
- **Viewer:** any Windows office worker.
- **Hook:** "You copied it 10 minutes ago and it's gone? It isn't."
- **Proof/demo:**
  1. Copy 3 items, press Win+V, paste the 2nd one.
  2. Pin one.
  3. On-screen text: "unpinned items clear on restart; max 25; 4 MB each" with the source.
- **Competition:** UNKNOWN. Probably heavily covered (editorial, UNVERIFIED).
- **Monetization:** none.
- **Rights/facts:**
  - Do not turn on cross-device sync on camera. It is tied to an account.
  - Use dummy text only.
- **Evidence:** D07.
- **Demand:** NONE.
- **Readiness:** **READY_FOR_SCRIPT**. It is built into Windows 11; check the UI on recording day.

**S2. Copy text out of any screenshot, and auto-hide emails and phone numbers (Snipping Tool)**
- **Viewer:** a worker who retypes text from images or shares screenshots containing personal data.
- **Hook:** "Your screenshot tool can read text, and black out emails for you."
- **Proof/demo:**
  1. Win+Shift+S on a **self-made dummy document** (example.com emails, 555 numbers).
  2. Text actions > Copy all text.
  3. Quick redact.
- **Competition:** UNKNOWN.
- **Monetization:** none.
- **Rights/facts:**
  - Recognition is on the device (D08).
  - Dummy data only.
  - Insider build: confirm the Text actions button is shown.
- **Evidence:** D08; local check that Snipping Tool 11.2610.23.0 is installed.
- **Demand:** NONE.
- **Readiness:** **READY_FOR_SCRIPT**.

**S3. Grab text from a paused video or an image (PowerToys Text Extractor)**
- **Viewer:** a learner copying code or text from tutorials.
- **Hook:** "Pause. Win+Shift+T. Drag. It's in your clipboard."
- **Proof/demo:** select a region on own paused footage (the A6 render) and paste into Notepad.
- **Competition:** UNKNOWN.
- **Monetization:** none.
- **Rights/facts:**
  - Use own footage only. Do not demo on third-party videos.
  - The docs say the output "may not be perfect"; show one error if it happens.
- **Evidence:** D04, G06, H01.
- **Demand:** WEAK.
- **Readiness:** RESEARCH_REQUIRED. Missing: PowerToys is not installed. The install doc was not read, and the en-US OCR pack status was not checked.

**S4. Stop pasting weird formatting: Paste as plain text, Markdown or JSON (PowerToys Advanced Paste)**
- **Viewer:** anyone pasting from web pages into email or docs.
- **Hook:** "Ctrl+Win+Alt+V. Formatting gone."
- **Proof/demo:**
  1. Copy styled web text and paste it normally (messy).
  2. Paste with Ctrl+Win+Alt+V (clean).
  3. Show the CSV to JSON conversion.
- **Competition:** UNKNOWN.
- **Monetization:** none.
- **Rights/facts:** these actions run locally without AI (D05). Do not enable Paste with AI with an online key.
- **Evidence:** D05, G06.
- **Demand:** WEAK.
- **Readiness:** RESEARCH_REQUIRED. Missing: install PowerToys and verify the shortcut.

**S5. The free automation app already on Windows 11: auto-sort your Downloads folder (Power Automate for desktop)**
- **Viewer:** a non-coder drowning in Downloads.
- **Hook:** "Windows ships with a robot you've never opened."
- **Proof/demo:**
  1. Power Automate (installed).
  2. New flow: "Get files in folder" > loop > "Move file" by extension.
  3. Run it locally and show the before/after folder.
- **Competition:** UNKNOWN. A2 lists Kevin Stratvert as covering Microsoft tutorials (search only).
- **Monetization:** none.
- **Rights/facts:**
  - Home edition: local attended runs only, no cloud triggers (D09).
  - Needs Microsoft account sign-in and internet.
  - Use a test folder with dummy files.
- **Evidence:** D09; local check that Power Automate Desktop 1.0.2168.0 is installed.
- **Demand:** NONE.
- **Readiness:** RESEARCH_REQUIRED. Missing: **only the owner can sign in** with a Microsoft account. The flow is not built or tested.

### Use in the 30-day plan (proposal, not approved)

- **Weeks 1–2:** the 4 READY topics, at the A6 cadence of 2 per week. This mixes pillars as Free AI Tools ×2 and Smarter Workflows ×2. There is no AI Automation topic in that set, because none is READY.
- **From week 3:** the RESEARCH_REQUIRED topics as their blockers close. The likely order is A1/F3 once Ollama is installed, then S3/S4/A3 after the one PowerToys install.
- Because demand is NONE to MEDIUM everywhere, treat the first month as an exploration of **which pillar earns US views**. Measure this in YouTube Studio (see gaps), not by assumed demand.

## 4. Evidence gaps (only the owner can supply)

| Gap | Why it matters | What the owner supplies | How |
|---|---|---|---|
| Google Trends CSVs | The only route to US search-demand evidence. Without them, no topic can rate STRONG. | 4 CSV files plus a note of the export date and time | See §5 |
| YouTube Studio data for own uploads | Measures real US share, age, stayed-to-watch and shares per pillar | Snapshots at 48 h and 7 days per video (A2 dossier §8) | Studio > Analytics > Audience (Geography, Age) and Engagement. Or the A6 Analytics sync once videos are public. |
| Competitor video observations | Outlier analysis is NOT_RUN with 0 videos | At least 10 recent videos per format for at least 5 channels, recorded with observed_at and visibility; then again after 7 days | `docs/wr-01/a2/dossier/raw/owner-capture-instructions.md` |
| Demo confirmation per topic | Clears DEMO_REQUIRED_UNAVAILABLE and RESEARCH_REQUIRED | Yes or no per topic after a dry run: Ollama, PowerToys, faster-whisper, MarkItDown and Upscayl installs; Power Automate sign-in | Owner installs (all $0) and records the result |
| Microsoft account sign-in for Power Automate | Needed for S5; the agent must not sign in | Sign-in completed by the owner | Power Automate app |
| Model license choice for Ollama topics | Needed to make on-screen license claims | Chosen model name and license URL | Owner picks; research reads the license |
| Policy decision on public YouTube pages | This track kept A2's POLICY_BLOCKED rule | Explicit owner decision | Update `SOURCE_CAPABILITY_MATRIX.md` if the owner changes it |
| Insider-build UI check | Docs describe GA Windows; this PC runs Insider build 26340 | Screenshot of each built-in feature before recording | Owner, on recording day |

## 5. Google Trends export procedure (owner, about 10 minutes)

1. Open https://trends.google.com in a normal browser. No sign-in is needed.
2. Choose **Explore**. Set **United States**, **Past 90 days**, **All categories**, **Web Search**.
3. Enter one comparison group at a time, then click **Download** (top right of "Interest over time"). This saves `multiTimeline.csv`. Rename it to `trends_US_90d_<group>_2026-12-DD.csv`.
4. Repeat steps 2–3 with **YouTube Search** instead of Web Search, so each group has two files.
5. Groups. Keep each group in one comparison: the values are relative within one export only (A2 methodology §3).
   - **free-ai-tools:** `ollama`, `lm studio`, `local ai`, `free ai tools`, `chatgpt free`
   - **ai-automation:** `power automate desktop`, `n8n`, `zapier`, `ai automation`, `whisper ai`
   - **workflows:** `powertoys`, `clipboard history`, `snipping tool`, `live captions`, `text extractor`
   - **voice-transcription:** `text to speech free`, `ai voice generator free`, `speech to text`, `transcribe audio to text`, `kokoro tts`
6. Put the files in `docs/wr-01/a6/research/trends/` and import them with the A2 Trends format (`docs/wr-01/a2/IMPORT_FORMATS.md`). Cite them as "Data source: Google Trends" (D15).

## Sources

| URL | Accessed | Supports |
|---|---|---|
| https://api.github.com/repos/{owner}/{repo} and /releases/latest for the 15 repos in §2.1 | 2026-12-07 08:59–09:02Z | Stars, licenses, latest releases, whisper.cpp and Upscayl assets |
| https://hn.algolia.com/api/v1/search (12 queries, stories since 2025-12-01) | 2026-12-07 09:00–09:01Z | H01–H06 |
| https://trends.google.com/trends/explore?date=today%203-m&geo=US&q=ollama,powertoys | 2026-12-07 | HTTP 429, so TRENDS_UNAVAILABLE |
| https://support.google.com/trends/answer/4365538?hl=en | 2026-12-07 | Export and citation steps |
| https://docs.ollama.com/windows | 2026-12-07 | Ollama Windows requirements, API |
| https://docs.ollama.com/gpu | 2026-12-07 | NVIDIA support rule |
| https://ollama.com/download/windows | 2026-12-07 | Install; no offline statement |
| https://learn.microsoft.com/en-us/windows/powertoys/text-extractor | 2026-12-07 | Text Extractor facts |
| https://learn.microsoft.com/en-us/windows/powertoys/advanced-paste | 2026-12-07 | Advanced Paste facts, local providers |
| https://support.microsoft.com/en-us/windows/use-live-captions-to-better-understand-audio-b52da59c-14b8-4031-aeeb-f6a47e6055df | 2026-12-07 | Live Captions facts |
| https://support.microsoft.com/en-us/windows/clipboard-in-windows-c436501e-985d-1c8d-97ea-fe46ddf338c6 | 2026-12-07 | Clipboard history facts |
| https://support.microsoft.com/en-us/windows/use-snipping-tool-to-capture-screenshots-00246869-1843-655f-f220-97299b865f6b | 2026-12-07 | Snipping Tool text actions, redact |
| https://learn.microsoft.com/en-us/power-automate/desktop-flows/requirements | 2026-12-07 | Power Automate Home limits, account comparison |
| https://learn.microsoft.com/en-us/power-automate/desktop-flows/introduction | 2026-12-07 | Power Automate overview, accounts |
| https://docs.n8n.io/hosting/installation/npm/ | 2026-12-07 | n8n npx, Node range, 2.x line |
| https://lmstudio.ai/terms | 2026-12-07 | LM Studio license scope |
| https://github.com/SYSTRAN/faster-whisper | 2026-12-07 | faster-whisper requirements |
| https://github.com/microsoft/markitdown | 2026-12-07 | MarkItDown requirements, web-service extras |
| https://github.com/upscayl/upscayl | 2026-12-07 | Upscayl license, GPU requirement |
| docs/wr-01/a2/dossier/*.md, docs/wr-01/a2/RESEARCH_METHODOLOGY.md, docs/wr-01/a6/CONTENT_LEARNING_AND_PLAN.md | 2026-12-07 | Prior evidence (A2 sources read 2026-12-03, with URLs in `SOURCES_LOG.md`) |
| Local read-only checks on this PC (Get-Command, Get-AppxPackage, CIM) | 2026-12-07 ~09:05Z | Installed tools, OS build, RAM, GPU |
