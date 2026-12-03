# Owner capture instructions (WR-01.A2)

Automated YouTube collection is **POLICY_BLOCKED** (robots/ToS), and the Data API needs an owner key (**AUTH_REQUIRED**).
So the video baseline and Google Trends data have to be captured by hand in a normal signed-in browser.
Do not use scrapers, browser extensions that harvest data, or third-party stats sites (Social Blade, vidIQ stats pages and similar).

## 1. Competitor video metrics -> `youtube-videos-TEMPLATE.csv` (`wr.youtube-videos/1`)

Start from `youtube-channels.csv`. Fill in `handle`/`url` for rows that have them blank (Futurepedia, Skill Leap AI, The AI Advantage, Jeff Su, Matthew Berman, Kevin Stratvert) from the channel page itself. Also add the real `UC…` channel ID if you can see it (About > Share channel > Copy channel ID). If you change a `competitor_id`, update it in both files.

For each channel, record **at least 10 videos per format** (10 long, 10 Shorts where the channel posts Shorts). Take them in upload order from the Videos and Shorts tabs, not only the hits. Ordinary and low-performing uploads are needed for a fair baseline. Use the same capture session (same day) per channel.

For each video row:

| column | what to write |
|---|---|
| `video_id` | the 11-character ID from the URL (`watch?v=XXXXXXXXXXX` or `/shorts/XXXXXXXXXXX`) |
| `competitor_id` | the channel's `competitor_id` from `youtube-channels.csv` |
| `title` | the title exactly as displayed (stored as inert text) |
| `format` | `short` **only** if the URL is `/shorts/…` or it sits on the Shorts shelf/tab; `long` for normal watch pages; `unknown` otherwise. Duration alone is not evidence |
| `format_evidence` | e.g. `url:/shorts/` or `shelf:Shorts`; add `duration:612s` if you note it |
| `published_at` | the publish date. If only a date is shown, write `YYYY-MM-DDT00:00:00Z` and add `published:date-only` to `format_evidence`. Relative dates ("3 weeks ago") are not enough: open the video and read the date in the description box |
| `observed_at` | the UTC time you read the view count, e.g. `2026-12-05T14:20:00Z` |
| `views` | integer only. "1.2M views" -> `1200000`; "12,345 views" -> `12345` |
| `views_status` | `VISIBLE` if the exact number is shown, `ROUNDED` if abbreviated (K/M), `HIDDEN` if not shown |
| `views_reason` | required when `views` is empty (e.g. `hidden by channel`) |
| `duration_s` | optional, in seconds |
| `source_url` | the canonical `https://www.youtube.com/watch?v=…` or `https://www.youtube.com/shorts/…` |

The one pre-filled row (Lawrence Systems, `XhLa2ZXTmXU`) came from the channel's own forum. Its `published_at`/`observed_at`/`format` still need to be read on YouTube before import (required columns).

Never estimate or "fill in" a number you did not see. Leave it empty with a reason.

## 2. Google Trends CSV -> `wr.trends-csv/1`

1. Open trends.google.com, set **Location: United States**, **Past 12 months**, property **YouTube Search** (the dropdown under the search box, default is "Web Search").
2. Category: **Computers & Electronics** (or **All categories** for a second export). Record which one you used.
3. Compare **at most 5 terms** per export. Export "Interest over time" with the download icon to get `multiTimeline.csv`. Do not edit the file.
4. At import, enter `geo=US`, `property=youtube`, `category`, and `retrievedAt` (UTC). Each file is its own 0–100 scale, so never merge values across files. `<1` is kept as a flag.

Suggested comparison groups (one export each):

- **A. Local / free AI:** `ollama`, `lm studio`, `local llm`, `free ai`, `chatgpt plus`
- **B. Chatbot plans:** `chatgpt`, `claude ai`, `gemini`, `perplexity`, `copilot`
- **C. Automation:** `zapier`, `make.com`, `n8n`, `ai automation`, `ai agent`
- **D. Creator tools:** `descript`, `capcut`, `elevenlabs`, `canva ai`, `ai voiceover`
- **E. Transcription/voice:** `whisper ai`, `transcription`, `speech to text`, `text to speech`, `voice cloning`
- **F. Framing test:** `ai tools for freelancers`, `ai tools for creators`, `ai productivity`, `ai side hustle`, `ai subscription`

Optional: repeat A and C with property **Web Search** to see whether YouTube and web interest diverge.

## 3. Your own launch analytics (after 07 Dec)

From YouTube Studio > Analytics (advanced mode), export or note per video at 48 h and 7 days: views, **Geography (US share)**, **Age** buckets, **Stayed to watch** (Shorts), **Average percentage viewed**, shares, subscribers gained, and end-screen/link clicks. Record the observed_at time for each snapshot.
