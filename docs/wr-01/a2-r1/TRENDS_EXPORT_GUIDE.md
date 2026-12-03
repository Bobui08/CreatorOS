# Google Trends export guide

Free, no API key, read 2026-12-03. Google Trends stays a manual CSV export into `wr.trends-csv/1`. The official Trends API is alpha and application-only, so it is not used.

## Steps (one export = one comparison batch)

1. Open https://trends.google.com/trends/explore.
2. Enter **at most 5 terms**, one per comparison box. Use the exact spelling from the groups below.
3. Set **Location: United States**.
4. Set **time range: Past 90 days**. This gives a `Day` column. Do a second export with **Past 12 months**, which gives a `Week` column.
5. Leave **Category: All categories**.
6. Set **search type: YouTube Search**, in the dropdown that defaults to "Web Search". If it is not offered, keep Web Search and import with `--property web`.
7. On the **Interest over time** chart, click the download icon. The file is `multiTimeline.csv`.
8. Rename it so the name records the batch and window, for example `g1-us-yt-90d.csv`. Note the time you downloaded it, with a time zone.
9. Import it, then commit after checking the preview:

```powershell
pnpm wr research import preview work-rewired --schema wr.trends-csv/1 --source google-trends --file .\g1-us-yt-90d.csv `
  --geo US --property youtube --category "All categories" --retrieved-at 2026-12-05T14:00:00-05:00 --label "G1 90d"
pnpm wr research import commit work-rewired <importId> --wait
```

The header must read `<term>: (United States)` to match `--geo US`. A different geography, or a geo code without a known label, is refused as a file-level error (`GEO_MISMATCH` / `GEO_UNKNOWN`) and never feeds US demand.

## Term groups (from TOPIC_CANDIDATES.md and US_MARKET_DOSSIER.md)

| Group | Terms (<= 5) | Candidate topics |
|---|---|---|
| G1 local AI vs paid chat | local ai, ollama, lm studio, chatgpt plus, free ai | #3, #9, #11 |
| G2 automation tools | zapier, n8n, make automation, ai agent | #2, #6, #10, #25 |
| G3 voice | elevenlabs, ai voiceover, text to speech, voice cloning, dictation | #1, #19, #24 |
| G4 transcription and notes | whisper ai, transcription, ai meeting notes, otter ai | #5, #17 |
| G5 AI plans | chatgpt go, claude pro, gemini free, ai subscription | #4, #20, #21, #22, #23 |
| G6 local AI apps | open webui, jan ai, comfyui, obsidian ai | #14, #15, #16 |
| G7 creator editing | descript, capcut, free video editor | #13 |
| G8 faceless / AI channels | faceless youtube, ai youtube channel, youtube monetization | #26 |

Run each group twice, at 90 days and 12 months. That is 16 files at most.

## Caveats

- Values are **0-100 relative within one export**: 100 is the peak of that batch and window. Separately normalized batches are **not comparable as absolute volume**. G1's "50" and G3's "50" say nothing about which has more searches, and the same holds for the 90-day versus the 12-month file.
- Within a batch, compare terms with each other and the shape over time only.
- `<1` is stored as `LT1`, and blank is `MISSING`. Neither is ever stored as 0.
- YouTube Search interest is a different series from Web Search. Record the property honestly.
- Optional: repeat one anchor term (for example `chatgpt`) in every batch. That allows a rough cross-batch read, but only as a ratio to the anchor, never as volume.
