# Sources log (WR-01.A2 market research)

Run date: 2026-12-03 (UTC). Read-only public sources only. No login, no paid API, no proxy, no CAPTCHA, no YouTube page/feed/API fetch, no Reddit fetch, no third-party YouTube stats site fetched.

**Time precision.** GitHub and Hacker News API times are exact: they come from the shell log (`date -u` at request time). WebFetch and WebSearch return no timestamps. Their times are approximate (±3 min) and were assigned in call order between 12:53Z and 12:58Z. The same approximate times are used as `retrieved_at` in `raw/evidence.csv`.

**Concurrency.** API calls ran one at a time with ~1 s spacing. Web calls ran in batches of at most 4.

## 1. GitHub REST API (unauthenticated, method=API)

| time (UTC) | URL | outcome |
|---|---|---|
| 2026-12-03T12:49:56Z | https://api.github.com/repos/ollama/ollama | OK |
| 2026-12-03T12:49:57Z | https://api.github.com/repos/ollama/ollama/releases/latest | OK |
| 2026-12-03T12:49:58Z | https://api.github.com/repos/lmstudio-ai/lms | OK |
| 2026-12-03T12:49:59Z | https://api.github.com/repos/lmstudio-ai/lms/releases/latest | 404 (no GitHub releases) |
| 2026-12-03T12:49:59Z | https://api.github.com/repos/ggml-org/whisper.cpp | OK |
| 2026-12-03T12:50:00Z | https://api.github.com/repos/ggml-org/whisper.cpp/releases/latest | OK |
| 2026-12-03T12:50:01Z | https://api.github.com/repos/openai/whisper | OK |
| 2026-12-03T12:50:02Z | https://api.github.com/repos/openai/whisper/releases/latest | OK |
| 2026-12-03T12:50:02Z | https://api.github.com/repos/comfyanonymous/ComfyUI | 301 moved (repo renamed) |
| 2026-12-03T12:50:03Z | https://api.github.com/repos/comfyanonymous/ComfyUI/releases/latest | 301 moved (repo renamed) |
| 2026-12-03T12:50:04Z | https://api.github.com/repos/n8n-io/n8n | OK |
| 2026-12-03T12:50:04Z | https://api.github.com/repos/n8n-io/n8n/releases/latest | OK |
| 2026-12-03T12:50:05Z | https://api.github.com/repos/obsproject/obs-studio | OK |
| 2026-12-03T12:50:06Z | https://api.github.com/repos/obsproject/obs-studio/releases/latest | OK |
| 2026-12-03T12:50:07Z | https://api.github.com/repos/open-webui/open-webui | OK |
| 2026-12-03T12:50:08Z | https://api.github.com/repos/open-webui/open-webui/releases/latest | OK |
| 2026-12-03T12:50:09Z | https://api.github.com/repos/ggml-org/llama.cpp | OK |
| 2026-12-03T12:50:09Z | https://api.github.com/repos/ggml-org/llama.cpp/releases/latest | OK |
| 2026-12-03T12:50:10Z | https://api.github.com/repos/jan-hq/jan | 404 |
| 2026-12-03T12:50:11Z | https://api.github.com/repos/jan-hq/jan/releases/latest | 404 |
| 2026-12-03T12:50:12Z | https://api.github.com/repos/AUTOMATIC1111/stable-diffusion-webui | OK |
| 2026-12-03T12:50:12Z | https://api.github.com/repos/AUTOMATIC1111/stable-diffusion-webui/releases/latest | OK |
| 2026-12-03T12:50:14Z | https://api.github.com/repos/SYSTRAN/faster-whisper | OK |
| 2026-12-03T12:50:14Z | https://api.github.com/repos/SYSTRAN/faster-whisper/releases/latest | OK |
| 2026-12-03T12:50:15Z | https://api.github.com/repos/Comfy-Org/ComfyUI | OK |
| 2026-12-03T12:50:16Z | https://api.github.com/repos/Comfy-Org/ComfyUI/releases/latest | OK |
| 2026-12-03T12:50:17Z | https://api.github.com/repos/langgenius/dify | OK |
| 2026-12-03T12:50:17Z | https://api.github.com/repos/langgenius/dify/releases/latest | OK |
| 2026-12-03T12:50:18Z | https://api.github.com/repos/activepieces/activepieces | OK |
| 2026-12-03T12:50:19Z | https://api.github.com/repos/activepieces/activepieces/releases/latest | OK |
| 2026-12-03T12:50:26Z | https://api.github.com/repos/janhq/jan | OK |
| 2026-12-03T12:50:26Z | https://api.github.com/repos/janhq/jan/releases/latest | OK |

Notes: `comfyanonymous/ComfyUI` returned 301, so `Comfy-Org/ComfyUI` was used. `jan-hq/jan` returned 404, so `janhq/jan` was used. `lmstudio-ai/lms` is the LM Studio CLI, not the desktop app. `langgenius/dify` was fetched but left out of evidence as off-niche.

## 2. Hacker News APIs (method=API)

| time (UTC) | URL | outcome |
|---|---|---|
| 2026-12-03T12:50:37Z | https://hn.algolia.com/api/v1/search?query=local%20LLM&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:50:39Z | https://hn.algolia.com/api/v1/search?query=Ollama&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:50:42Z | https://hn.algolia.com/api/v1/search?query=ChatGPT%20subscription&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:50:44Z | https://hn.algolia.com/api/v1/search?query=AI%20subscription%20cost&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:50:46Z | https://hn.algolia.com/api/v1/search?query=Zapier%20alternative&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:50:48Z | https://hn.algolia.com/api/v1/search?query=n8n&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:50:50Z | https://hn.algolia.com/api/v1/search?query=self-hosted%20AI&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:50:53Z | https://hn.algolia.com/api/v1/search?query=AI%20freelancers&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:50:55Z | https://hn.algolia.com/api/v1/search?query=AI%20video%20editing&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:50:57Z | https://hn.algolia.com/api/v1/search?query=Whisper%20transcription&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:50:59Z | https://hn.algolia.com/api/v1/search?query=AI%20agents%20automation&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:51:01Z | https://hn.algolia.com/api/v1/search?query=AI%20content%20creators%20YouTube&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:51:04Z | https://hn.algolia.com/api/v1/search?query=LM%20Studio&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:51:06Z | https://hn.algolia.com/api/v1/search?query=ComfyUI&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:51:08Z | https://hn.algolia.com/api/v1/search?query=Notion%20AI&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:51:11Z | https://hn.algolia.com/api/v1/search?query=Claude%20Code&tags=story&numericFilters=created_at_i>1764547200,num_comments>20&hitsPerPage=6 | OK |
| 2026-12-03T12:51:25Z | https://hn.algolia.com/api/v1/search?query=subscription%20fatigue&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:28Z | https://hn.algolia.com/api/v1/search?query=AI%20slop%20YouTube&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:30Z | https://hn.algolia.com/api/v1/search?query=voice%20cloning&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:32Z | https://hn.algolia.com/api/v1/search?query=text%20to%20speech%20open%20source&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:34Z | https://hn.algolia.com/api/v1/search?query=ElevenLabs&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:37Z | https://hn.algolia.com/api/v1/search?query=Descript&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:39Z | https://hn.algolia.com/api/v1/search?query=Gemini%20free&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:41Z | https://hn.algolia.com/api/v1/search?query=Perplexity&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:44Z | https://hn.algolia.com/api/v1/search?query=speech%20to%20text%20local&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:46Z | https://hn.algolia.com/api/v1/search?query=AI%20image%20generation%20local&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:48Z | https://hn.algolia.com/api/v1/search?query=Obsidian&tags=story&numericFilters=created_at_i>1764547200,num_comments>15&hitsPerPage=6 | OK |
| 2026-12-03T12:51:58Z | https://hacker-news.firebaseio.com/v0/item/47190997.json | OK |
| 2026-12-03T12:51:59Z | https://hacker-news.firebaseio.com/v0/item/47191706.json | OK |
| 2026-12-03T12:52:00Z | https://hacker-news.firebaseio.com/v0/item/47191401.json | OK |
| 2026-12-03T12:52:02Z | https://hacker-news.firebaseio.com/v0/item/47191553.json | OK |
| 2026-12-03T12:52:02Z | https://hacker-news.firebaseio.com/v0/item/47191258.json | OK |
| 2026-12-03T12:52:03Z | https://hacker-news.firebaseio.com/v0/item/47191325.json | OK |
| 2026-12-03T12:52:05Z | https://hacker-news.firebaseio.com/v0/item/49065779.json | OK |
| 2026-12-03T12:52:07Z | https://hacker-news.firebaseio.com/v0/item/49072960.json | OK |
| 2026-12-03T12:52:08Z | https://hacker-news.firebaseio.com/v0/item/49071421.json | OK |
| 2026-12-03T12:52:09Z | https://hacker-news.firebaseio.com/v0/item/49073386.json | OK |
| 2026-12-03T12:52:10Z | https://hacker-news.firebaseio.com/v0/item/49080868.json | OK |
| 2026-12-03T12:52:11Z | https://hacker-news.firebaseio.com/v0/item/49072256.json | OK |
| 2026-12-03T12:52:12Z | https://hacker-news.firebaseio.com/v0/item/49996713.json | OK |
| 2026-12-03T12:52:13Z | https://hacker-news.firebaseio.com/v0/item/49998405.json | OK |
| 2026-12-03T12:52:14Z | https://hacker-news.firebaseio.com/v0/item/49997985.json | OK |
| 2026-12-03T12:52:15Z | https://hacker-news.firebaseio.com/v0/item/49997922.json | OK |
| 2026-12-03T12:52:16Z | https://hacker-news.firebaseio.com/v0/item/49998635.json | OK |
| 2026-12-03T12:52:17Z | https://hacker-news.firebaseio.com/v0/item/49999368.json | OK |
| 2026-12-03T12:52:18Z | https://hacker-news.firebaseio.com/v0/item/50732864.json | OK |
| 2026-12-03T12:52:20Z | https://hacker-news.firebaseio.com/v0/item/50733771.json | OK |
| 2026-12-03T12:52:21Z | https://hacker-news.firebaseio.com/v0/item/50733662.json | OK |
| 2026-12-03T12:52:21Z | https://hacker-news.firebaseio.com/v0/item/50738949.json | OK |
| 2026-12-03T12:52:22Z | https://hacker-news.firebaseio.com/v0/item/50743474.json | OK |
| 2026-12-03T12:52:23Z | https://hacker-news.firebaseio.com/v0/item/50734151.json | OK |
| 2026-12-03T12:52:24Z | https://hacker-news.firebaseio.com/v0/item/49942592.json | OK |
| 2026-12-03T12:52:25Z | https://hacker-news.firebaseio.com/v0/item/49943520.json | OK |
| 2026-12-03T12:52:26Z | https://hacker-news.firebaseio.com/v0/item/49943560.json | OK |
| 2026-12-03T12:52:27Z | https://hacker-news.firebaseio.com/v0/item/49944496.json | OK |
| 2026-12-03T12:52:28Z | https://hacker-news.firebaseio.com/v0/item/49942593.json | OK |
| 2026-12-03T12:52:29Z | https://hacker-news.firebaseio.com/v0/item/49943198.json | OK |
| 2026-12-03T12:52:30Z | https://hacker-news.firebaseio.com/v0/item/47788385.json | OK |
| 2026-12-03T12:52:32Z | https://hacker-news.firebaseio.com/v0/item/47789569.json | OK |
| 2026-12-03T12:52:33Z | https://hacker-news.firebaseio.com/v0/item/47788389.json | OK |
| 2026-12-03T12:52:33Z | https://hacker-news.firebaseio.com/v0/item/47789393.json | OK |
| 2026-12-03T12:52:34Z | https://hacker-news.firebaseio.com/v0/item/47790407.json | OK |
| 2026-12-03T12:52:35Z | https://hacker-news.firebaseio.com/v0/item/47788835.json | OK |

Algolia searches were limited to stories created after 2025-12-01 with more than 20 (batch 1) or 15 (batch 2) comments, 6 hits each. Many hits were off-topic and not recorded. Comment text was read only to paraphrase pain points; no usernames are recorded.

## 3. Web (WebFetch / WebSearch; times approximate)

| time (UTC, ±3 min) | method | URL / query | outcome |
|---|---|---|---|
| 2026-12-03T12:53:00Z | WebFetch | https://chatgpt.com/pricing | OK, but dollar amounts did not render in page text (gap) |
| 2026-12-03T12:53:04Z | WebFetch | https://claude.com/pricing | OK |
| 2026-12-03T12:53:08Z | WebFetch | https://www.notion.com/pricing | OK |
| 2026-12-03T12:53:12Z | WebFetch | https://zapier.com/pricing | OK |
| 2026-12-03T12:53:16Z | WebFetch | https://make.com/en/pricing | OK, no USD prices in text (gap) |
| 2026-12-03T12:53:20Z | WebFetch | https://n8n.io/pricing/ | OK (EUR, annual only) |
| 2026-12-03T12:53:24Z | WebFetch | https://www.descript.com/pricing | OK (monthly/annual labels ambiguous) |
| 2026-12-03T12:53:28Z | WebFetch | https://elevenlabs.io/pricing | OK |
| 2026-12-03T12:53:32Z | WebFetch | https://www.canva.com/pricing/ | blocked (HTTP 403) |
| 2026-12-03T12:53:36Z | WebFetch | https://www.perplexity.ai/pro | OK, but no prices in text (gap) |
| 2026-12-03T12:53:40Z | WebFetch | https://gemini.google/subscriptions/ | OK, but localized to Vietnam/VND (US prices not observed) |
| 2026-12-03T12:53:44Z | WebFetch | https://obsidian.md/pricing | OK |
| 2026-12-03T12:53:48Z | WebFetch | https://ollama.com/pricing | OK |
| 2026-12-03T12:53:52Z | WebFetch | https://lmstudio.ai/ | OK (no pricing/licensing info) |
| 2026-12-03T12:53:56Z | WebFetch | https://obsproject.com/ | OK |
| 2026-12-03T12:54:00Z | WebFetch | https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus | OK |
| 2026-12-03T12:54:04Z | WebFetch | https://lmstudio.ai/pricing | OK |
| 2026-12-03T12:54:08Z | WebFetch | https://elevenlabs.io/affiliates | OK |
| 2026-12-03T12:54:12Z | WebFetch | https://www.descript.com/affiliates | 404 |
| 2026-12-03T12:54:16Z | WebFetch | https://www.make.com/en/affiliate | OK |
| 2026-12-03T12:54:20Z | WebFetch | https://n8n.io/affiliates/ | OK |
| 2026-12-03T12:54:24Z | WebFetch | https://www.notion.com/affiliates | OK |
| 2026-12-03T12:54:28Z | WebFetch | https://www.capcut.com/pricing | OK, but localized to VND (US prices not observed) |
| 2026-12-03T12:54:32Z | WebFetch | https://www.perplexity.ai/pricing | 404 |
| 2026-12-03T12:54:36Z | WebSearch | query: Pew Research share of US adults who have used ChatGPT by age 2025 | OK |
| 2026-12-03T12:54:40Z | WebSearch | query: Pew Research 2026 Americans AI use at work survey | OK |
| 2026-12-03T12:54:44Z | WebSearch | query: MBO Partners State of Independence 2026 report independent workers number | OK |
| 2026-12-03T12:54:48Z | WebSearch | query: Upwork Freelance Forward 2026 survey US freelancers AI | OK |
| 2026-12-03T12:54:52Z | WebFetch | https://www.pewresearch.org/internet/2026/06/11/how-opinions-and-use-of-ai-differ-by-age/ | OK |
| 2026-12-03T12:54:56Z | WebFetch | https://www.pewresearch.org/internet/2026/06/17/americans-and-ai-2026/ | OK |
| 2026-12-03T12:55:00Z | WebFetch | https://www.pewresearch.org/short-reads/2025/06/25/34-of-us-adults-have-used-chatgpt-about-double-the-share-in-2023/ | OK |
| 2026-12-03T12:55:04Z | WebFetch | https://www.upwork.com/research/research-future-workforce-index-2026 | blocked (HTTP 403) |
| 2026-12-03T12:55:08Z | WebFetch | https://investors.upwork.com/news-releases/news-release-details/upworks-future-workforce-index-2026-how-ai-redefining-value-work | blocked (HTTP 403) |
| 2026-12-03T12:55:12Z | WebFetch | https://www.beeline.com/news/mbo-partners-by-beeline-releases-15th-annual-state-of-independence-study | OK (2025 edition) |
| 2026-12-03T12:55:16Z | WebFetch | https://openai.com/index/ai-effect-on-freelance-work | OK |
| 2026-12-03T12:55:20Z | WebSearch | query: Pew Research Americans social media use YouTube share of adults by age 2025 | OK |
| 2026-12-03T12:55:24Z | WebFetch | https://www.pewresearch.org/internet/2025/11/20/americans-social-media-use-2025/ | OK (age bins only in chart image) |
| 2026-12-03T12:55:28Z | WebSearch | query: creator economy report 2026 US creators survey AI tools use percentage | OK |
| 2026-12-03T12:55:32Z | WebSearch | query: Census Bureau Business Trends and Outlook Survey AI use rate 2026 | OK |
| 2026-12-03T12:55:36Z | WebSearch | query: St. Louis Fed generative AI adoption survey 2026 workers share | OK |
| 2026-12-03T12:55:40Z | WebFetch | https://www.stlouisfed.org/on-the-economy/2026/sep/what-work-does-generative-ai-do | OK |
| 2026-12-03T12:55:44Z | WebFetch | https://census.gov/library/stories/2026/05/ai-use-businesses.html | blocked (HTTP 403) |
| 2026-12-03T12:55:48Z | WebFetch | https://www.marketingdive.com/press-release/20260223-the-influencer-marketing-factory-releases-2026-creator-economy-report-highl/ | OK |
| 2026-12-03T12:55:52Z | WebFetch | https://epidemicsound.com/data-trends/sound-of-creativity-reports/future-creator-economy-report-2026 | OK |
| 2026-12-03T12:55:56Z | WebSearch | query: best YouTube channels to learn AI tools 2026 | OK |
| 2026-12-03T12:56:00Z | WebSearch | query: best YouTube channels n8n AI automation tutorials | OK (one result was a Reddit mirror domain; not opened) |
| 2026-12-03T12:56:04Z | WebSearch | query: YouTube channels local LLM Ollama self-hosted AI tutorials recommend | OK |
| 2026-12-03T12:56:08Z | WebSearch | query: YouTube channels AI productivity tools for creators freelancers recommended list | OK (no usable channel list) |
| 2026-12-03T12:56:12Z | WebFetch | https://tech.co/news/best-youtube-channels-free-ai-tutorials | OK (2024 article; ML-education channels, low relevance, not recorded) |
| 2026-12-03T12:56:16Z | WebFetch | https://ryandoser.com/ai-youtube-channels/ | OK |
| 2026-12-03T12:56:20Z | WebFetch | https://kdnuggets.com/10-youtube-channels-keeping-you-ahead-in-ai | OK |
| 2026-12-03T12:56:24Z | WebSearch | query: faceless YouTube channel AI tools tutorials small growing creator 2026 "AI tools" channel examples | OK |
| 2026-12-03T12:56:28Z | WebFetch | https://www.lilachbullock.com/best-ai-youtube-channels/ | OK |
| 2026-12-03T12:56:32Z | WebFetch | https://www.analyticsvidhya.com/blog/2025/12/best-ai-youtube-channels/ | OK (ML-education channels, low relevance, not recorded) |
| 2026-12-03T12:56:36Z | WebSearch | query: best YouTube channels for running AI locally LLM homelab 2026 list | OK |
| 2026-12-03T12:56:40Z | WebFetch | https://forums.lawrencesystems.com/t/vlog-thursday-425-locally-hosted-llms-and-homelab-q-a-youtube-release/24262 | OK (channel-owned site; 1 video ID) |
| 2026-12-03T12:56:44Z | WebSearch | query: "Futurepedia" OR "Skill Leap AI" OR "The AI Advantage" YouTube channel subscribers 2026 | OK, but results were third-party stats sites (vidIQ, Social Blade). None opened, and their figures/IDs were EXCLUDED by policy |
| 2026-12-03T12:56:48Z | WebSearch | query: reddit freelancer too many AI subscriptions which ones worth paying for | OK (no Reddit threads in results) |
| 2026-12-03T12:56:52Z | WebSearch | query: reddit Zapier too expensive switched to n8n or Make small business | OK (no Reddit threads in results) |
| 2026-12-03T12:56:56Z | WebSearch | query: reddit content creator AI tools waste of time workflow which AI tools actually save time | OK (no Reddit threads; vendor blogs only, not recorded) |
| 2026-12-03T12:57:00Z | WebSearch | query: reddit run local LLM instead of ChatGPT Plus what hardware do I need beginner | OK (no Reddit threads) |
| 2026-12-03T12:57:04Z | WebFetch | https://support.google.com/youtube/answer/72851 | OK (YouTube Help on support.google.com; policy doc, not channel data) |
| 2026-12-03T12:57:08Z | WebFetch | https://support.google.com/youtube/answer/14328491 | OK |
| 2026-12-03T12:57:12Z | WebFetch | https://www.indiehackers.com/post/paying-200-month-for-6-ai-tools-probably-only-need-2-building-a-free-quiz-to-help-solopreneurs-cut-their-ai-stack-worth-it-a8f0a45391 | blocked (HTTP 403) |
| 2026-12-03T12:57:16Z | WebFetch | https://engadget.com/2307701/pc-hardware-needed-run-local-ai-model/ | empty body (recorded as SEARCH_ONLY from snippet) |
| 2026-12-03T12:57:20Z | WebFetch | https://support.google.com/youtube/answer/1311392 | OK |
| 2026-12-03T12:57:24Z | WebSearch | query: Google AI Pro price per month US $19.99 Google AI Plus price US 2026 | OK |
| 2026-12-03T12:57:28Z | WebSearch | query: Canva Pro price per month US 2026 Canva pricing | OK |
| 2026-12-03T12:57:32Z | WebSearch | query: Perplexity Pro price per month 2026 Perplexity Max price | OK |
| 2026-12-03T12:57:36Z | WebSearch | query: ChatGPT Go price US $8 ChatGPT Pro $200 2026 plans | OK |
| 2026-12-03T12:57:40Z | WebFetch | https://docs.n8n.io/sustainable-use-license/ | 404 (page not found) |
| 2026-12-03T12:57:44Z | WebSearch | query: Descript affiliate program commission partner program official | OK |
| 2026-12-03T12:57:48Z | WebFetch | https://ollama.com/download | OK |
| 2026-12-03T12:57:52Z | WebFetch | https://descript.com/affiliate | OK |
| 2026-12-03T12:57:56Z | WebFetch | https://openai.com/index/introducing-chatgpt-go | OK |
| 2026-12-03T12:58:00Z | WebFetch | https://www.make.com/en/pricing | OK, no USD prices in text (gap) |
| 2026-12-03T12:58:04Z | WebFetch | https://github.com/n8n-io/n8n/blob/master/LICENSE.md | OK |
| 2026-12-03T12:58:08Z | WebSearch | 4 queries with allowed_domains=reddit.com (subscriptions, local LLM, Zapier, faceless editing) | blocked (search tool: reddit.com not accessible). No Reddit evidence recorded |

## 4. Gaps and blocked sources

- **YouTube** (pages, feeds, search, youtubei, Data API): NOT_RUN. POLICY_BLOCKED / AUTH_REQUIRED. No view counts, outliers or Shorts baselines exist. Owner capture is required (see `raw/owner-capture-instructions.md`).
- **Third-party YouTube stats sites** (vidIQ stats pages, Social Blade, SponsorRadar, developereducators): not fetched. One web search returned them as results. Their subscriber numbers, channel IDs and video IDs were deliberately **not used**.
- **Reddit:** no fetching by policy. The search tool also refuses `reddit.com`, so no Reddit thread links are recorded. Community pain points rely on Hacker News (technical, global audience) and search-only blog snippets.
- **Google Trends:** NOT_RUN. Needs an owner CSV export, so every demand score is at best DERIVED from HN/GitHub and conservative.
- **Canva** official pricing: 403. **Upwork** research pages: 403. **Census** story: 403. **IndieHackers**: 403. **Engadget**: empty body. **Perplexity** /pricing: 404. **Descript** /affiliates: 404 (found at /affiliate). **n8n** docs license page: 404 (license read on GitHub instead).
- **Localized pages:** Gemini and CapCut pricing pages served Vietnamese/VND prices to this client, so US USD prices for Gemini, CapCut, Canva and Perplexity are SEARCH_ONLY or unknown. The ChatGPT pricing page did not render amounts; Plus/Go/Pro come from the OpenAI help article and the Jan 2026 announcement. Make paid USD prices: unknown.
- **Pew age data:** survey bins are 18-29/30-49/50-64/65+ and cannot be converted to 25-44. Pew social-media YouTube-by-age figures were only in a chart image (not captured).
- **Affiliate:** Notion affiliate program is not accepting new affiliates. No official affiliate terms were found or read for OpenAI, Anthropic, Google, Zapier, Ollama, LM Studio, Obsidian, CapCut, Canva or Perplexity.
- **Conflicts noted:** the OBS site shows 33.0.3 "October 29th", while the GitHub release API shows 2026-11-22. The Make affiliate page states both 12 and 24 months. The Pew age page URL is dated 2026/06/11 but its text references the 2026-06-17 report.
