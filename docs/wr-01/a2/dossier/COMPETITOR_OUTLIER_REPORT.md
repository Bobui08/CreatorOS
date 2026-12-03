# Work Rewired — competitor and outlier report (A2, REAL data)

**Status: competitor discovery PARTIAL. Real outlier analysis NOT_RUN (0 video observations).**

## What exists
- **20 competitor channels** are imported into the app as `wr.youtube-channels/1` snapshots (`raw/youtube-channels.csv`). The dossier §4 has the table.
- Discovery came from list articles, one channel-owned forum and search snippets. No YouTube page was fetched, because automated YouTube collection is POLICY_BLOCKED and the Data API is AUTH_REQUIRED (no OAuth/API key by owner rule).
- Subscriber counts: 6 channels have ROUNDED figures quoted by one third-party article with no as-of date; 14 are UNKNOWN. They are not used for any ranking.
- Relevance (1–5) is an editorial judgment based on topic and format overlap with the Work Rewired pillars, not on size. Small channels are included on purpose (e.g. Ryan Doser, ~43K).

## Outlier engine run on real data
`wr research outliers run work-rewired` → run recorded with **0 videos, 0 scored, 0 candidate outliers**. No video metrics exist, so no ratio is reported. Ratios are never fabricated, and lifetime views of different ages are never compared.

## Method that will run once the owner captures videos (`raw/owner-capture-instructions.md`)
Algorithm `outlier/1` (deterministic, versioned, configurable per profile):
1. `ageDays = (observedAt − publishedAt)/86400`. Future dates and non-positive ages are rejected. Videos younger than 24 h are excluded as early volatility.
2. Pick one observation per video as of the cutoff (latest `observedAt ≤ cutoff`). A correction counts only if it was known by the cutoff, so there is no look-ahead.
3. `velocity = views / ageDays` (lifetime average, not current growth).
4. Peers: same competitor, same format (`unknown` format is excluded from every baseline), same age band at observation (`[1,7)`, `[7,30)`, `[30,90)`, `[90,∞)` days). The target is excluded. Hidden or missing views are excluded with a reason.
5. `baseline = median(peer velocities)`. `ratio = target / baseline` only if baseline > 0 and n ≥ 5 (n ≥ 10 for HIGH confidence). Otherwise null with a reason, never infinity.
6. Ratio ≥ 3 marks a **candidate** outlier. This is not causality and not a viral probability. A sensitivity table (ratio 2/3/4, minPeers 5/10, band variants) is stored with every run.

Known-answer validation of the same code on FIXTURE data: 11 peers with velocity 1000…2000 give median 1500, and the target at 6000 gives ratio exactly 4 with HIGH confidence. Tests A2-T09/T10 in `tests/integration/research.test.ts`; also visible in the dashboard E2E (`evidence/s8/e2e`).

## Sample guidance for the owner capture (to avoid cherry-picking)
- For each of ≥5 relevant channels, record the **10 most recent videos per format**, ordinary and low performers included, not only hits. Note the observed_at time and visibility (VISIBLE / ROUNDED / HIDDEN).
- Repeat the capture after 7 days for the same videos. A second snapshot allows real delta-views later (REAL_BACKTEST needs repeated snapshots).
- Do not record transcripts, thumbnails or scripts. Titles go in only as data for pattern notes, never reused verbatim.

## Limitations
- Public view counts are not US views, not engaged views and not ad-qualified views. No audience country or age is inferred from them.
- Hook and retention patterns are UNKNOWN until videos are reviewed manually. Metadata alone cannot show them.
