# WR-01.A2 - Research methodology (as built)

Scope: how the Market Intelligence engine turns imported or read evidence into outlier ratios, trend directions and
topic scores. Every rule below is taken from the code; file references are to `packages/research/src/*.ts`,
`packages/contracts/src/research.ts` and `packages/service/src/research-service.ts`. Where the execution prompt asks
for something the code does not do, this document says **NOT IMPLEMENTED**.

Scores, ratios and growth figures rank research priority under incomplete evidence. None of them is a probability of
views, virality, revenue, US reach or audience age.

## 1. Evidence model

### 1.1 Evidence classes (`EVIDENCE_CLASSES`, `research.ts:13`)

| Class | Who sets it | Meaning in A2 | Closest spec section 12.5 level |
|---|---|---|---|
| `FIXTURE` | test fixtures only | synthetic data | `FIXTURE_VERIFIED` |
| `OWNER_IMPORT` | default class for a CSV import (`ImportPreviewInputSchema.evidenceClass` default) | the owner supplied the row; not independently verified | none (owner-asserted provenance) |
| `PUBLIC_READ_VERIFIED` | set by the `COLLECT` job for every row it writes (`research-service.ts:670,682`); an owner may also declare it per CSV row | the page/API was actually read | `LIVE_READ_ONLY_VERIFIED` only when written by `COLLECT`; owner-declared rows are an owner claim |
| `DOC_ONLY` | owner-declared | documentation statement, not observed behaviour | `DOC_ONLY` |
| `SEARCH_ONLY` | owner-declared | seen only in a search snippet | none (weaker than `DOC_ONLY`) |
| `UNKNOWN` | owner-declared, or the fallback when a row's class failed validation | provenance unknown | `NOT_RUN` / no level |

Rules enforced in code:
- `FIXTURE` can never be imported: the HTTP/CLI/MCP input schema excludes it (`EvidenceClass.exclude(['FIXTURE'])`),
  and the CSV column `evidence_class` only accepts the other five values (`importers.ts:226`).
- An empty `evidence_class` cell takes the import's default class (`--class`, default `OWNER_IMPORT`).
- The class is stored on every evidence, competitor and video row (`evidence_class` column) and carried into the A3
  export per evidence item.
- The class does **not** feed the score or the score confidence (see 5.6).

### 1.2 Source status vs evidence

`sourceMatrix()` (`sources.ts`) reports what this build is able and allowed to do per source: `google-trends`
AVAILABLE (CSV), `youtube` PARTIAL (manual CSV only), `official-docs` AVAILABLE (manual URL), `github` and
`hackernews` NOT_RUN until the owner enables public read (then AVAILABLE), `reddit` PARTIAL (manual, paraphrase, no
usernames), `creator-tools` NOT_RUN, `audience-research` AVAILABLE, `manual` AVAILABLE. A source status describes the
adapter, not the data: the real dossier export lists `github: NOT_RUN` with 21 manually imported `github` evidence rows.

### 1.3 Dedup: three different keys

| Key | Computed from | Used for |
|---|---|---|
| Import `content_sha256` | SHA-256 of the raw file bytes | a file identical to one already `COMMITTED` or `COMMIT_QUEUED` (same channel + schema) is `REJECTED` with `duplicate_of`; the unique index `research_imports_committed_once` allows one `COMMITTED` row per (channel, schema, sha256) |
| Evidence `dedup_key` (`evidenceDedupKey`, `evidence.ts:15`) | SHA-256 of canonical JSON of `sourceId, url (canonical), kind, claimKey, claimValue, metricName, value, observedAt, sha256(excerpt), supersedes` | semantic dedup: `UNIQUE(workspace_id, channel_id, dedup_key)` + `INSERT OR IGNORE`; evidence id = `ev-` + first 24 hex chars of the key |
| Evidence `content_hash` (`evidenceContentHash`) | SHA-256 of canonical JSON of the whole normalized row | stored for provenance and exported per evidence item; **not** a uniqueness constraint |

Consequences (from the code, not policy):
- A later snapshot of the same claim (different `observedAt`) or a different claim on the same page is a new row.
- Two rows that share every dedup-key field but differ elsewhere (e.g. `region`, `reliability`, `publishedAt`) collapse
  into the first one inserted; the second is silently ignored (`INSERT OR IGNORE`, `research-service.ts:520`).
- Rows from different `sourceId`s never collapse.
- Competitor snapshots dedup on `(competitor_id, observed_at)` (`co-` id = 24 hex of sha256(`competitorId|observedAt`));
  video snapshots dedup on `(video_id, observed_at, supersedes)` (`vo-` id = 24 hex of sha256(`videoId|observedAt`)).
- Within one CSV file, a repeated `competitor_id + observed_at` or `video_id + observed_at` is a row error `DUPLICATE_ROW`.

### 1.4 Syndication

`syndication_of` names the evidence id a row merely re-publishes. It is used in exactly one place: claim assessment
counts independent sources as the number of distinct URL hostnames among non-syndicated rows in the current window
(`evidence.ts:64`). A syndicated copy therefore never raises a claim from `SINGLE_SOURCE` to `SUPPORTED`. Two pages on
the same hostname also count as one source.

### 1.5 Freshness (`freshness()`, `evidence.ts:26`)

| Evidence `kind` | Ages from | Limit (ScoreConfig `staleDays`, default) |
|---|---|---|
| `pricing`, `availability`, `affiliate-terms` | `observedAt` | `pricing` = 30 days |
| `popularity`, `competitor`, `discussion` | `observedAt` | `competitor` = 14 days |
| `pain-point`, `claim`, `release`, `demographic`, `other` | `publishedAt` | `evergreen` = 180 days |

- `ageDays = round2((asOf - t) / 86 400 000)`; `STALE` when `ageDays > limitDays` (an age exactly at the limit is
  `FRESH`).
- A publication-aged kind with `publishedAt = null` is `UNKNOWN`. The importer requires `published_reason` whenever
  `published_at` is empty; retrieval date is never copied into `published_at`.
- In scoring and in the A3 export, anything not `FRESH` (i.e. `STALE` or `UNKNOWN`) is treated as stale
  (`research-service.ts:548,605`).
- `staleDays.trend` (7) is used only for Trends batches (5.x below), never for evidence rows, including evidence rows
  with `sourceId = google-trends`.
- Old evidence is never deleted; staleness is computed at read time for the requested `asOf`.

### 1.6 Claim assessment (`assessClaims()`, `evidence.ts:51`)

Input: evidence with a `claimKey`, `observedAt <= asOf`, not superseded by another row's `supersedes`. Per `claimKey`:
1. Sort by `observedAt` desc (ties by `evidenceId`); `latest` = first row.
2. Window = `[latest.observedAt - 48 h, latest.observedAt]` (`simultaneousHours = 48`). `recent` = rows in the window,
   `older` = rows before it.
3. Values are compared case-insensitively; a null `claimValue` counts as `''`.
4. Status:
   - more than one distinct value in `recent` -> `CONFLICT` (all recent rows are conflicting, `currentValue = null`);
   - else any `older` row with a different value -> `CHANGED_OVER_TIME` (older rows kept as history);
   - else `SUPPORTED` if >= 2 independent hostnames (1.4), otherwise `SINGLE_SOURCE`.

Conflicting evidence ids flag every evidence item (`conflicted: true`) and feed the score holds (5.4).
Limitation: corrections are applied by `observedAt` only. There is no `knownAt`/commit-time guard for evidence, so a
correction imported later but back-dated to before `asOf` changes an earlier replay. **NOT IMPLEMENTED:** bitemporal
evidence replay.

## 2. Outlier engine `outlier/1` (`outliers.ts`)

### 2.1 Configuration (`DEFAULT_OUTLIER_CONFIG`, `research.ts:147`)
`ageBands [[1,7],[7,30],[30,90],[90,null]]`, `minAgeDays 1`, `minPeers 5`, `highConfidencePeers 10`, `outlierRatio 3`.
`highConfidencePeers < minPeers` is rejected. The profile stores one `outlierConfig`; an HTTP run request may pass a
different one (`RunRequestSchema.outlierConfig`); the CLI does not expose that flag.

### 2.2 As-of selection, no look-ahead (`asOfObservations`)
For a `cutoff`:
- rows with `observedAt > cutoff` are invisible (`OBSERVED_AFTER_CUTOFF`);
- a correction row (`supersedes` set) whose `knownAt > cutoff` is invisible (`CORRECTION_KNOWN_AFTER_CUTOFF`);
  `knownAt` = the row's `created_at` (commit time) when it is a correction, otherwise null;
- a visible correction hides the row it supersedes (`SUPERSEDED_BY_CORRECTION`);
- per `videoId`, the one chosen observation is the latest `observedAt` (tie: larger `obsId`).

Limitation: `wr.youtube-videos/1` has no `supersedes` column and the commit always stores `supersedes = NULL`
(`research-service.ts:514`), so corrections are reachable only from fixtures/tests. **NOT IMPLEMENTED:** importing a
video-snapshot correction.

### 2.3 Per-video evaluation (exact formulas)
```
ageDays  = (observedAt - publishedAt) / 86 400 000          (age at the chosen observation, not at the cutoff)
velocity = views / ageDays                                  (lifetime average; rounded to 6 decimals)
band     = first [lo, hi) with lo <= ageDays < hi (hi = null means open); label "lo-hi" or "lo-inf"
```
Exclusion reasons, first match wins: `BAD_DATES`, `PUBLISHED_AFTER_CUTOFF`, `NONPOSITIVE_AGE`,
`EARLY_VOLATILITY_AGE_BELOW_MIN` (age < `minAgeDays`), `FORMAT_UNKNOWN`, `METRIC_UNAVAILABLE` (views null, `HIDDEN` or
`UNKNOWN`), then `AGE_OUTSIDE_BANDS`. `ROUNDED` views are used and the result is flagged `roundedInputs`.

Boundary convention: lower bound inclusive, upper bound exclusive. Age 7.0 is in `7-30`, not `1-7`.

### 2.4 Baseline, ratio, confidence
For each target video `t`, peers = every other evaluated video with the same `competitorId`, no exclusion reason, the
same `format` and the same band. Peers that fail are listed in `excludedPeers` with the reason (their own reason,
`FORMAT_MISMATCH` or `AGE_BAND_MISMATCH`). Each peer video counts once (one observation per video, 2.2).
```
n        = |peers|
baseline = median(peer velocities)       (odd n: middle value; even n: mean of the two middle values)
ratio    = velocity_t / baseline         only if t eligible, n >= minPeers and baseline > 0
```
Null-ratio reasons: `TARGET_INELIGIBLE:<reason>`, `INSUFFICIENT_PEERS:<n><<minPeers>`, `ZERO_OR_UNDEFINED_BASELINE`.
Confidence: `INSUFFICIENT` if ratio null; `HIGH` if `n >= highConfidencePeers`; else `EXPLORATORY`.
`isCandidateOutlier = ratio != null && ratio >= outlierRatio` - this is set at `EXPLORATORY` confidence too (n 5-9).
Result order: ratio desc (nulls last), then `videoId`. `inputDigest` = SHA-256 of canonical JSON of all observations
passed in (including post-cutoff ones), sorted by `obsId`.

### 2.5 Sensitivity table (`outlierSensitivity`)
Every OUTLIERS run stores, next to the base result, these reruns (candidate-outlier video ids + scored count):

| Variant | Change |
|---|---|
| `base` | profile/run config |
| `ratio>=2` | `outlierRatio = 2` |
| `ratio>=5` | `outlierRatio = 5` |
| `minPeers=10` | `minPeers = 10`, `highConfidencePeers = max(10, base)` |
| `single-band` | `ageBands = [[minAgeDays, null]]` |

### 2.6 What the engine does not do
- **NOT IMPLEMENTED:** snapshot-delta growth (views difference / elapsed time between two valid snapshots).
- No cross-channel or cross-platform comparison; no raw lifetime-view ranking.
- REAL backtest: the real dossier has 0 video snapshots (`IMPORT_LOG.txt`: `videos: 0`), so a real backtest was not
  possible (NOT_RUN). Only the synthetic replay exists (`tests/backtest/synthetic-replay.ts`,
  `evidence/s8/backtest_synthetic.json`).

## 3. Trends `trend/1` (`trends.ts`)

Config (`DEFAULT_TREND_CONFIG`): `windowPeriods 4`, `minCoverage 0.75`, `upThreshold 0.2`, `downThreshold -0.2`,
`staleDays 7`. The service overrides only `staleDays` with the profile's `staleDays.trend` (`research-service.ts:565`);
the other values are not configurable per profile or per run.

- Comparability unit: one import (one Google Trends file) and one term. Points are grouped by `importId + term`;
  growth is never computed across imports. `assertComparable()` throws when two series come from different imports or
  series keys. Values keep `scale = RELATIVE_WITHIN_IMPORT`.
- Visibility: a batch is used only if its `retrievedAt <= cutoff`; inside it, periods with `periodStart > cutoff date`
  are dropped.
- Windows: `recent` = last `w` periods, `prior` = the `w` before (`w = 4`).
- Flags: `LT1` (`<1` in the file) counts as a known period with value 0 in the mean and is reported as `lt1Periods`;
  `MISSING` (empty cell) is excluded from the mean and lowers coverage; `0` is a real 0.
- Window coverage = known periods / `w`. Null-growth reasons, in order: `SHORT_WINDOW:<n><<2w>`, `LOW_COVERAGE`
  (either window < 0.75), `ZERO_PRIOR_BASELINE` (prior mean 0 or null; never infinity).
- `growth = round4((recentMean - priorMean) / priorMean)`; direction `UP` if >= 0.2, `DOWN` if <= -0.2, else `FLAT`.
- `stale` = batch `retrievedAt` older than `asOf - staleDays` (or batch metadata missing).
- No cross-batch normalization, anchor terms or absolute-volume estimate exists anywhere in the code.

## 4. Topic candidates

A candidate body (`CandidateBodySchema`) carries title/angle, pain point, benefit, pillar (must be in the profile),
format, `classification` (+ literal `classificationIsHypothesis: true`), hook concept, distinctness, `claims[]`
(`EVIDENCED | INFERENCE | HYPOTHESIS`, evidence ids, `essential`), counterevidence, unknowns, `requiredDemo`
(`needed`, `available YES|NO|UNKNOWN`), rights notes, disclosures, LumReels feasibility (`verifiedRender: false`
literal), resource estimate (minutes or null + basis), monetization (`route`, `status POTENTIAL_UNVERIFIED |
TERMS_VERIFIED | NOT_APPLICABLE`), seven `components`, `blockers[]`, `recheckAt`. Proposal checks
(`proposeCandidate`): every evidence id must exist in the same channel, `language` must equal the profile `locale`,
`pillar` must be a profile pillar. An identical body (same digest) does not create a new revision.

## 5. Scoring `score/1` (`scoring.ts`)

### 5.1 Weights and components (`DEFAULT_SCORE_CONFIG`)
| Component | Weight |
|---|---|
| `demand` | 25 |
| `competitorEvidence` | 20 |
| `hook` | 15 |
| `monetization` | 15 |
| `visualFeasibility` | 10 |
| `originality` | 10 |
| `freshness` | 5 |

Weights must sum to 100 (`ScoreConfigSchema` refine). Each component input has `score 0..100 | null`, `reason`,
`evidenceIds`, `basis MEASURED | EDITORIAL_JUDGMENT | DERIVED | UNKNOWN`; a null score requires basis `UNKNOWN`. The
component scores are supplied by the proposer (owner or agent); the engine does not derive them from evidence.

### 5.2 Formulas
```
known        = components with score != null
knownW       = sum(weight, known)
coverage     = round4(knownW / 100)
observed     = round4(sum(weight * score, known) / knownW)      null if knownW = 0
conservative = round4(sum(weight * score, known) / 100)         null if knownW = 0
contribution = round4(weight * score / 100)                     per known component, null otherwise
```
Unknown components contribute nothing and are never stored as 0.

### 5.3 Priority (first match wins)
1. `knownW = 0` -> `NO_SCORE` (this precedes HOLD; hold reasons are still listed).
2. any hold reason -> `HOLD`.
3. `conservative >= 80` and `coverage >= 0.8` -> `HIGH_PRIORITY`.
4. `conservative >= 65`, or `coverage < 0.8` (incomplete evidence, whatever the observed score) -> `RESEARCH_MORE` (spec §6; changed after review gap G-07).
5. otherwise `LOW_PRIORITY` (complete coverage, conservative < 65).

### 5.4 Hold reasons (all evaluated, independent of score)
| Reason | Trigger |
|---|---|
| `EVIDENCE_NOT_FOUND:<id>` | a component or claim evidence id is not visible at the cutoff (missing, or `observedAt > cutoff`) |
| `DEMAND_EVIDENCE_MISSING` | `components.demand.score` is null |
| `MEASURED_WITHOUT_EVIDENCE:<component>` | basis `MEASURED` with no evidence ids |
| `ESSENTIAL_CLAIM_UNVERIFIED:<text60>` | essential claim not `EVIDENCED` or with no evidence ids |
| `CLAIM_CONFLICT:<text60>` | essential, evidenced claim cites any conflicted evidence (1.6) |
| `STALE_EVIDENCE:<text60>` | essential, evidenced claim whose evidence ids are **all** not `FRESH` |
| `DEMO_REQUIRED_UNAVAILABLE` | `requiredDemo.needed` and `available != YES` |
| `UNSUPPORTED_RESULT_CLAIM` | title or angle matches the case-insensitive regex `RESULT_CLAIM` (`scoring.ts:9`; words: i tested, we tested, tested, results, proven, guaranteed, saved me, i saved, will save you, made $, earn $) and `requiredDemo.available != YES` |
| `BLOCKER:<text80>` | one per entry in `blockers[]` |

Non-essential claims never hold a candidate. Hold strings are truncated to 200 chars.

### 5.5 Confidence (separate from score)
```
NONE    if knownW = 0
HIGH    if coverage >= 0.8 and no stale ids and no conflicted ids and measured weight >= 40
MEDIUM  else if coverage >= 0.6 and no conflicted ids
LOW     otherwise
```
"Measured weight" = sum of weights of known components with basis `MEASURED`. Stale/conflicted ids are collected from
all component and claim evidence ids.

### 5.6 Determinism and what confidence ignores
- Same body + same evidence states + same config -> same result (pure function). Ranking (`rankScores`):
  conservative desc (null last), observed desc, `candidateId` asc.
- The SCORE run scores the latest revision of each candidate whose latest revision `createdAt <= cutoff`; a candidate
  whose latest revision is newer than the cutoff is omitted rather than scored at its earlier revision
  (`research-service.ts:571`).
- The stored SCORE `inputDigest` covers candidate inputs + cutoff only, not evidence or config (config is stored in
  `config_json`).
- Confidence does not use evidence class, source reliability, source independence or sample size. **NOT
  IMPLEMENTED:** those confidence factors from the execution prompt section 6.

### 5.7 Near-duplicates (`text.ts`)
`similarity(a,b)` = max(word-set Jaccard, character-trigram Jaccard) over lower-cased `[a-z0-9]+` tokens with a fixed
stop-word list removed, rounded to 6 decimals. Per candidate pair: max(similarity(title, title), similarity(title+angle,
title+angle)). Pairs >= `similarityThreshold` (0.6) are listed in `nearDuplicates` (similarity desc, id asc). They do
not change priority or hold. No embeddings or network calls.

## 6. Worked example (real dossier)

Candidate `free-local-voiceover-vs-elevenlabs` rev 1, score run `rr-rj-z1p0hfn6ir6x-f1`, cutoff
`2026-12-03T13:13:27.546Z`, config `score/1` (`dossier/TOPIC_CANDIDATES.json`).

| Component | Weight | Score | Basis | w x s | Contribution (w x s / 100) |
|---|---|---|---|---|---|
| demand | 25 | 35 | DERIVED | 875 | 8.75 |
| competitorEvidence | 20 | null | UNKNOWN | - | null |
| hook | 15 | 75 | EDITORIAL_JUDGMENT | 1125 | 11.25 |
| monetization | 15 | 55 | DERIVED | 825 | 8.25 |
| visualFeasibility | 10 | 70 | EDITORIAL_JUDGMENT | 700 | 7 |
| originality | 10 | 60 | EDITORIAL_JUDGMENT | 600 | 6 |
| freshness | 5 | 50 | EDITORIAL_JUDGMENT | 250 | 2.5 |

- knownW = 100 - 20 = 80; sum(w x s) = 4375.
- coverage = 80 / 100 = **0.8** (stored 0.8).
- conservative = 4375 / 100 = **43.75** (stored 43.75).
- observed = 4375 / 80 = **54.6875** (stored 54.6875).
- Holds: `requiredDemo.needed = true`, `available = UNKNOWN` -> `DEMO_REQUIRED_UNAVAILABLE`. The essential claim is
  `EVIDENCED` with 2 ids, neither conflicted nor stale; the title contains "Test", which does not match the
  result-claim regex (`tested` is required). Stored `holdReasons = ["DEMO_REQUIRED_UNAVAILABLE"]`.
- Priority: knownW > 0, one hold -> **HOLD** (stored HOLD). Without the hold it would be `LOW_PRIORITY`
  (43.75 < 65 and coverage is not < 0.8).
- Confidence: coverage 0.8 >= 0.8 but measured weight = 0 (< 40) -> not HIGH; coverage >= 0.6 and no conflicted ids
  -> **MEDIUM** (stored MEDIUM).

## 7. Audience and market caveats

- `ageBands` in the profile is a hypothesis by contract (`ageBandsAre: 'HYPOTHESIS'` literal). The Work Rewired
  profile uses `25-44`.
- Survey evidence is recorded with its own bins (e.g. 18-29, 30-49). No code converts or re-bins survey age groups,
  and 18-29 / 30-49 shares cannot be turned into a 25-44 share without data at that granularity.
- Not measured anywhere in A2: US share of any competitor's audience, competitor audience age, retention/engagement,
  ad-qualified views, RPM or revenue. There is no schema field for any of them. Public view counts are public view
  counts only.
- Evidence `region_meaning` separates `MEASURED` (data is about that region) from `TARGET` (we target it; the source
  does not say).
- The A3 export's `measurementPlan` lists what to measure after launch on the owner's own channel (YouTube Studio US
  geography share, age buckets kept separate, stayed-to-watch, average percentage viewed, shares, subscribers, clicks,
  comparison to the channel median at the same age). Note: these strings are fixed in code
  (`research-service.ts:611-617`) and mention US and 25-44 regardless of the profile's markets.
