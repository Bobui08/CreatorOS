# WR-01.A2 — Independent review (A2-T26, first pass)

**Reviewer identity:** fresh-context Claude subagent, same vendor as author — not cross-provider. I did not write this code. I had no access to the author's conversation, only the repository working tree, the execution prompt (`E:\Downloads\WR-01.A2_FULL_EXECUTION_PROMPT.txt` §3–11) and the spec.
**Date:** 2026-12-03. **Tree reviewed:** working tree on `main`, A2 change set vs `d5224716` (modified + untracked files per `git status`). No commit SHA exists yet for the A2 code.
**Constraints honoured:** I edited no source files and changed no git state. I did not run vitest, pnpm, playwright, stress or mutation, because a mutation suite was running. Verification used small `node` scripts that import workspace packages. Each script was written to the git-ignored `.tmp/` and deleted afterwards. The service reproductions ran against a throw-away `tmpDir()` database, not `.wr-data`.

## 1. What was reviewed

- `packages/research/src/*` (csv, urls, text, importers, evidence, outliers, trends, scoring, fetch/SSRF, sources)
- `packages/contracts/src/research.ts` and `errors.ts`; `packages/storage/src/migrations.ts` (M0003)
- `packages/service/src/research-service.ts`, `research-queue.ts`, `worker-loop.ts` and `service.ts` diffs
- `apps/server/src/http.ts` (research routes), `apps/cli/src/research-cmd.ts`, `apps/mcp/src/server.ts`
- `apps/dashboard/src/views/Research.tsx` and `views/research/*`, focused on links, raw HTML, null display and approve/publish controls
- `tests/integration/research*.test.ts` (SSRF/cancel sections), `tests/mutation/run-mutations.ts` M54–M71, `tests/heavy-lock.ts`
- Real dossier: `docs/wr-01/a2/dossier/{US_MARKET_DOSSIER.md, TOPIC_CANDIDATES.json, raw/evidence.csv}`

**Not done:** I did not re-run the critical test suites (the mutation-run constraint), so a reviewer test re-run is still owed for T26. I also did not review the stress harness and E2E spec in depth.

## 2. Hand calculations

### 2a. Outlier (fixture `fxVideosCsv`, cutoff `FX_OBSERVED_AT` = 2026-12-01T00:00:00Z, default config)

**Target `fxvTARGET1`** (fx-alpha, long):
- Age = 45 d; views = 6000·45 = 270,000; velocity = 270000/45 = **6000**.
- Band [30,90): lower bound inclusive, so 45 falls in "30-90".

**Candidate peers** (same channel fx-alpha):
- 11 ordinary long videos `fxvLONG000..010`, ages 40..50 d, all in band 30-90, views (1000+100i)·age. Velocities: 1000, 1100, …, 2000.
- `fxvHIDDEN1` excluded: METRIC_UNAVAILABLE.
- `fxvUNKNOWN1` excluded: FORMAT_UNKNOWN.
- `fxvYOUNG01` excluded: 0.5 d < minAgeDays 1.
- 6 Shorts excluded: FORMAT_MISMATCH.
- The target itself is excluded.

**Result:** n = 11, an odd count, so the median is the 6th sorted value = **1500**. Ratio = 6000/1500 = **4.0**. Since n ≥ 10, confidence is HIGH. Ratio ≥ 3, so it is a candidate outlier.

**Second check, `fxvLONG005`** (velocity 1500):
- Peers are the other 10 LONG videos plus the target: 1000, 1100, 1200, 1300, 1400, 1600, 1700, 1800, 1900, 2000, 6000.
- Median (6th of 11) = **1600**; ratio = 1500/1600 = **0.9375**.

**Third check, `fxvSHORT05`** (age 15, views 30000, velocity 2000):
- Peer velocities: 5000/10 = 500; 10000/11 = 909.09; 15000/12 = 1250; 20000/13 = 1538.46; 25000/14 = 1785.71.
- Median = **1250**; ratio = **1.6**; n = 5 = minPeers, so confidence is EXPLORATORY; rounded inputs are flagged.

**Fourth check, `fxvBETA000`:** n = 3 < 5, so ratio = null with reason `INSUFFICIENT_PEERS:3<5`. The baseline median 810.81 is still reported.

**Engine output** (`previewImport` → `runOutliers`): identical on all four (6000/1500/4/HIGH; 1500/1600/0.9375; 2000/1250/1.6/EXPLORATORY; null+INSUFFICIENT_PEERS). Counts: 25 videos, 18 scored, 1 candidate outlier. **MATCH.**

### 2b. Candidate score (real dossier, `TOPIC_CANDIDATES.json`, run `rr-rj-z1p0hfn6ir6x-f1`)

**Candidate `free-local-voiceover-vs-elevenlabs`**, weights 25/20/15/15/10/10/5:

| component | w | score | w·s/100 |
|---|---|---|---|
| demand | 25 | 35 (DERIVED) | 8.75 |
| competitorEvidence | 20 | null | — |
| hook | 15 | 75 (EDITORIAL) | 11.25 |
| monetization | 15 | 55 (DERIVED) | 8.25 |
| visualFeasibility | 10 | 70 (EDITORIAL) | 7.00 |
| originality | 10 | 60 (EDITORIAL) | 6.00 |
| freshness | 5 | 50 (EDITORIAL) | 2.50 |

- Conservative = Σ = **43.75**.
- Known weight = 80, so coverage = **0.80**.
- Observed = 4375/80 = **54.6875**.
- Confidence: coverage ≥ 0.8, but MEASURED weight is 0 (< 40), so not HIGH. Coverage ≥ 0.6 with no conflicts gives **MEDIUM**.
- Priority: `requiredDemo.needed=true, available=UNKNOWN` adds hold DEMO_REQUIRED_UNAVAILABLE, so **HOLD**. Without the hold it would be LOW_PRIORITY (43.75 < 65 and coverage is not below 0.8).

The stored values are identical. I also recomputed conservative, observed and coverage for **all 27** candidates with my own formula, and there were **0 mismatches**. Example with coverage 0.55 ("Faceless + AI on YouTube…"): demand and competitorEvidence are null, known weight = 55, Σ = 2200, so conservative 22 and observed 40. **MATCH.**

## 3. Evidence sample check (5 public URLs fetched read-only; no logins)

| # | evidence.csv row(s) | URL fetched | Claim in dossier/evidence | Result |
|---|---|---|---|---|
| 1 | #2–#9 (audience-research, PRV) | https://www.pewresearch.org/internet/2026/06/11/how-opinions-and-use-of-ai-differ-by-age/ | Ever-use 66% (18–29) / 61% (30–49) / 49% (all); daily 34%/31%/24%; work use 43% (30–49) / 41% (18–29); image/video creation 34% both; confident 23% (30–49); ChatGPT 55%, Gemini 34%, Claude 9% (30–49) | **All match.** Page shows the publication date as June 17, 2026, field Feb 17–23 2026, n=5,119. The row's `published_reason` ("URL path 2026/06/11 … ambiguous, left empty") is honest, though the date could have been recorded as 2026-06-17. Age bins are 18–29/30–49, and the dossier correctly refuses to derive 25–44. |
| 2 | #31 (official-docs, PRV, policy) | https://support.google.com/youtube/answer/14328491 | No disclosure needed for AI-assisted scripts/titles/thumbnails/captions or for cloning one's own voice; disclosure alone does not limit reach or monetization | **Match.** The page lists cloning one's own voice for voice-overs/dubs among content creators need not disclose, and says disclosure alone won't limit audience or earning eligibility. The excerpt is a paraphrase, not a long verbatim quote. |
| 3 | #94–#95 (official-docs, PRV, pricing) | https://elevenlabs.io/pricing | Starter $6/mo, 30k credits, commercial license; Creator $22; Pro $99; Free 10k credits, no commercial license listed | **Match** (the page also shows a $1/$11 first-month promo, not recorded; immaterial). |
| 4 | #33–#34 (hackernews, PRV) | https://hacker-news.firebaseio.com/v0/item/47190997.json | "How do I cancel my ChatGPT subscription" thread, 1073 points, 253 comments, published 2026-02-28T05:55:01Z | **Match.** score=1073, descendants=253, time=1772258101 = 2026-02-28T05:55:01Z, url = help.openai.com cancellation article. The excerpt's summary of the comments was not verified (comments not fetched). |
| 5 | #82–#84 (official-docs, PRV, pricing) | https://claude.com/pricing | Pro $20 monthly / $17 per month annual ($200 upfront); Max from $100; Ultra $200; Team Standard $25 monthly / $20 annual; Free limited every 5 h and weekly | **Match.** |

**Other dossier checks:**
- **Class honesty:** SEARCH_ONLY is used where only a snippet was seen (MBO 2026, Upwork 403, Gemini US price). Essential claims that rest on SEARCH_ONLY evidence are correctly left as ESSENTIAL_CLAIM_UNVERIFIED holds (e.g., Google AI Pro $19.99).
- **Copyright:** no long verbatim quotes were found in the sampled excerpts; all are paraphrases or numbers.
- **US share and age:** the dossier never claims US share or age from public metrics. 25–44 is stated as a hypothesis in §2 ("Why 25–44 stays a hypothesis"), in the profile (`ageBandsAre: 'HYPOTHESIS'`) and in the Vietnamese summary. Subscriber numbers are labelled as third-party article figures with no as-of date. vidIQ and Social Blade were excluded.
- **Demand component:** it is populated from HN points and GitHub stars, which are global, technical-audience signals. It is labelled DERIVED and kept ≤45, and the dossier says this. It is still the "US/target market demand" component, so the UI and export should say "proxy, not US-measured" next to the number (R2-17).

## 4. Findings

Severity: P0 = data loss, security breach or authorization bypass; P1 = wrong results that mislead the owner or break core function; P2 = robustness or limited-impact bug; P3 = minor, cosmetic or backlog.

**No P0 or P1 found.** The A1 guards I looked at (owner-only mutations, scope checks on every research query, fenced adoption) are intact. The research service never touches plans, approvals, intents or publishing.

Findings R2-01 to R2-06 were each **reproduced** in a temp-DB script (`AppService` + fixtures). The output is quoted in each reproduction.

| ID | Sev | file:line | Description | Reproduction | Suggested fix | Suggested test |
|---|---|---|---|---|---|---|
| R2-01 | P2 | `packages/service/src/research-queue.ts:157-160`; `research-service.ts:201-226, 477, 486` | **An import stuck in COMMIT_QUEUED permanently blocks that file content.** If the IMPORT_COMMIT job is cancelled, ends FAILED_FINAL (missing staged file, `STAGED_FILE_HASH_MISMATCH`, any thrown error, attempts exhausted) or ends BLOCKED, the receipt stays `COMMIT_QUEUED` forever. After that: `commitImport` returns "commit already queued"; a CANCELLED job cannot be retried; and every new upload of the identical bytes is REJECTED as `DUPLICATE_OF` the stuck import, because the A2-F02 fix counts COMMIT_QUEUED as a duplicate. The owner's only workaround is to change the file bytes. | Preview channels CSV → commit → cancel job → drain. Output: `import after cancel: COMMIT_QUEUED`; recommit → `commit already queued`; fresh identical upload → `REJECTED identical file already committed or queued as imp-…`; the same file + "\r\n" → COMMITTED. | When an IMPORT_COMMIT job reaches CANCELLED, FAILED_FINAL or BLOCKED, set the import to `REJECTED` (reason `COMMIT_JOB_<state>`) or back to `PREVIEWED` (the trigger allows COMMIT_QUEUED→PREVIEWED/REJECTED). Do this inside the same transaction (in `actResearchJob` for cancel, in `completeResearch` via an `onFinal` hook, and in `recoverExpiredResearch` on exhaustion). Alternatively, make the duplicate check ignore COMMIT_QUEUED imports whose job is terminal. | Cancel, fail-final and hash-mismatch cases: the import leaves COMMIT_QUEUED, and a fresh identical upload commits exactly once. Add a mutant that removes the release. |
| R2-02 | P2 | `packages/service/src/research-service.ts:166` | **The header-error guard is bypassed for video imports.** `previewImport` sets `rowsValid=0` when any header error exists (row 0), but the service overwrites `rowsValid = kept.length` for `wr.youtube-videos/1`. With `VALID_ROWS_ONLY`, a file with a DUPLICATE_COLUMN or UNKNOWN_COLUMN header is committed. With a duplicated `views` column, the last cell silently wins. | Header + `,views`, one row with an extra `,1`, `partialPolicy: VALID_ROWS_ONLY`. Preview shows `rowsValid 1, errors [DUPLICATE_COLUMN]`; commit → COMMITTED with `views=1` stored (real value 40000). | Keep `pv.rowsValid` at 0 when `pv.errors.some(e => e.row === 0)`, i.e. `pv.rowsValid = headerBroken ? 0 : kept.length`. A cleaner option is to make the pure parser reject the file outright on DUPLICATE_COLUMN. | Videos with a duplicate column under VALID_ROWS_ONLY → REJECTED, 0 observations. Mutant: drop the headerBroken check. |
| R2-03 | P2 | `packages/research/src/importers.ts:177` (no `supersedes` column); `research-service.ts:512-515` (`INSERT OR IGNORE`, `supersedes` always null; id = sha(videoId\|observedAt)) | **Corrections to video and competitor snapshots are silently dropped.** The engine supports `supersedes`/`knownAt` corrections (tested only with hand-built `Obs`), but no import path can create one. Re-importing a corrected row for the same `video_id`+`observed_at` is accepted as COMMITTED with `observationsAdded 0` and no row error, and the old, wrong value keeps feeding outliers. This contradicts A2-T07 ("immutable corrections and provenance") and the owner sees no signal. | Commit the fixture videos, then import only `fxvTARGET1` with views 27000 instead of 270000. Output: `COMMITTED rowsValid 1 observationsAdded 0 errors 0 stored views [270000]`. | (a) Add an optional `supersedes` column (an obs id, or `video_id@observed_at`) to `wr.youtube-videos/1`. Make the row id include a hash of the content/supersedes so a correction is a new row with `supersedes` set. (b) When a row collides with an existing key but has a different body, report a per-row receipt error `CONFLICTS_WITH_EXISTING_OBSERVATION` instead of silently ignoring it. Apply the same to channels. | An imported correction becomes a new row; the outlier run before its commit time uses the old value and after it uses the new one. A conflicting re-import without `supersedes` → row error, not silent. |
| R2-04 | P2 | `packages/service/src/research-service.ts:333-353, 369-373, 593, 606` | **An agent or MCP proposal can replace an owner-reviewed candidate in lists and the A3 export.** `proposeCandidate` (agent/mcp allowed) appends revision N+1 to any existing `candidateId`, including one the owner tagged OWNER_LIKED. `listCandidates`, SCORE and `buildExport` use only the latest revision, so the agent's text replaces the owner-reviewed one in the export, shown as UNREVIEWED. Review tags are per revision. This is not plan approval, but it breaks "agent may only propose" expectations and Decision 4's spirit (non-owner proposals must not supersede owner-reviewed state). | Owner proposes `cand-1`, reviews rev 1 OWNER_LIKED; `agentPrincipal()` proposes `cand-1` with a new title. Output: `agent created revision 2; list shows [[2,"Agent rewrite: …","UNREVIEWED"]]`. | Either forbid non-owner revisions of candidates created or reviewed by the owner (FORBIDDEN, or force a new candidateId), or keep agent revisions as pending proposals that never become "latest" until the owner accepts them. The export should take the owner-reviewed revision when the latest is non-owner and unreviewed. | Agent revision of an owner-liked candidate → refused, or kept out of the export. Mutant on that guard. |
| R2-05 | P2 | `packages/service/src/research-service.ts:571` | **SCORE/EXPORT cutoff replay is not reproducible.** `latestCandidates(s).filter(c => c.createdAt <= cutoff)` takes each candidate's *current* latest revision and then drops it when that revision is newer than the cutoff. It does not use the revision that was latest at the cutoff. Re-running SCORE or EXPORT at an old cutoff after any new revision loses the candidate. This violates "same evidence + config + cutoff ⇒ same result". | Owner rev 1 at t0; cutoff t1 > t0; agent/owner rev 2 at t2 > t1; SCORE with cutoff t1 → `candidates scored: 0` (rev 1 existed at t1). | Select `max(revision) WHERE created_at <= :cutoff GROUP BY candidate_id` in SQL. Use the review status as of the cutoff in the export, and the profile revision/config as of the cutoff. | SCORE at a fixed cutoff gives an identical output digest before and after adding a later revision. |
| R2-06 | P2 | `packages/research/src/fetch.ts:37-48`; test `tests/integration/research.test.ts:384` | **SSRF guard gaps for IPv6-embedded IPv4.** `dns.lookup` returns NAT64 addresses in compressed hex (`64:ff9b::a00:1`), but only the dotted form `64:ff9b::10.0.0.1` is blocked. The test uses the dotted form, so it passes. Also not blocked: local-use NAT64 `64:ff9b:1::/48`, 6to4 `2002::/16` embedding private v4 (`2002:a00:1::`), IPv4-compatible `::7f00:1`, SIIT `::ffff:0:a.b.c.d`, and Teredo `2001::/32`. Exploitation needs hostile DNS for an allowlisted host (api.github.com, hn.algolia.com, hacker-news.firebaseio.com) or a NAT64 network, and public read is off by default. That is why this is P2 rather than P1, but the comment claims NAT64/rebinding coverage. | `isBlockedIp('64:ff9b::7f00:1') === false`, `('64:ff9b::a00:1') === false`, `('2002:a00:1::') === false`, `('::7f00:1') === false`, `('::ffff:0:127.0.0.1') === false`. | Parse IPv6 to 16 bytes (e.g. `net.SocketAddress` or a small expander) and test prefixes numerically. Extract the embedded v4 for `::ffff:0:0/96`, `::ffff:0:0:0/96`, `64:ff9b::/96`, `64:ff9b:1::/48`, `2002::/16` and `::/96`, and block Teredo `2001::/32`. Simpler fail-closed alternative: allow only `2000::/3` minus those prefixes. | Hex-form NAT64, 6to4, compat and SIIT for 127/8, 10/8 and 169.254/16 are all blocked. Add mutants per prefix. |
| R2-07 | P2 | `packages/research/src/fetch.ts:78-92`; mutation list M59–M61 | **The DNS rebinding hook is untested.** No test exercises `guardedLookup` or `httpsTransport`, and no mutant targets them. Deleting `lookup: guardedLookup` (the actual rebinding defence), or the `bad \|\| list.length===0` check, would fail no test. All network tests inject a fake `Transport` *after* `checkPublicReadUrl`. A2-T14 requires a discriminating test for DNS rebinding. | Read the tests and mutants: `grep guardedLookup tests` returns nothing. | Unit-test `guardedLookup` with a stubbed `dns.lookup` (single blocked, mixed public+private, empty). Add a test that `httpsTransport` passes `lookup: guardedLookup` and `agent:false` (e.g. inspect options via a mocked `https.request`). Add mutants "remove lookup hook" and "bad check → false". | As described; both mutants must be killed. |
| R2-08 | P3 | `packages/research/src/evidence.ts:52-53`; used unfiltered by `research-service.ts:291-292` (`evidence()`, HTTP `?asOf`, MCP `research.evidence.list`) | **Look-ahead in the claim read model.** `assessClaims` builds `superseded` from *all* rows, including corrections observed after `asOf`. At a historical asOf, a claim whose correction came later disappears entirely. The SCORE and export paths pre-filter by `observedAt <= asOf`, so scores are not affected; only the Evidence/Audience views and the MCP output are. | Two rows on `k:x`: e1 at 2026-11-01 = "10" and correction e2 at 2026-12-01 superseding e1. `assessClaims(all,'2026-11-15')` → `[]`; with only e1 → `SINGLE_SOURCE 10`. | Compute `superseded` from `live` (rows already filtered by `observedAt <= asOf`). Also honour correction commit time (`createdAt`) as `knownAt`, like the outlier engine does. | Historical asOf returns the pre-correction value. |
| R2-09 | P3 | `packages/research/src/importers.ts:48-51` | **`toUtcInstant` accepts calendar-invalid dates when an offset is given.** `2026-02-30T00:00:00+07:00` → `2026-03-01T17:00:00Z`, and `2026-02-29T10:00+01:00` is accepted too. The rollover check runs only for `Z` inputs. | `toUtcInstant('2026-02-30T00:00:00+07:00')` returns an instant; the same with `Z` returns null. | Validate the Y-M-D fields arithmetically (days in month, leap year) before parsing, regardless of zone. | Invalid dates with an offset are rejected. |
| R2-10 | P3 | `packages/research/src/evidence.ts:31-32` | **`freshness` reports FRESH with a negative age** when `publishedAt` is after `asOf` (possible for historical asOf, because evidence is filtered by `observedAt` only). It also reports FRESH when a date is unparseable (NaN > limit is false). | `freshness({kind:'claim',publishedAt:'2027-06-01…'}, '2026-12-01…')` → `{status:'FRESH', ageDays:-182}`. | Return `UNKNOWN` (or NOT_YET_PUBLISHED) when age < 0 or is not finite. Exclude evidence whose `publishedAt > asOf` from as-of evaluation. | Covers both cases. |
| R2-11 | P3 | `packages/research/src/scoring.ts:9` | **The results/savings claim detector is narrow.** It flags "tested/results/proven/saved me/…" but not "test", "save $…", "saves", "cut your bill", "replace" or "half the price". The spec says titles may not assert tested/results/**savings** without test evidence. This is mitigated today: every real candidate needing a demo is held for DEMO_REQUIRED_UNAVAILABLE anyway. Note also that the check keys off `requiredDemo.available`, not on test evidence. | `RESULT_CLAIM.test('Save $240 a year with local AI') === false`. | Extend the pattern (save/saves/saving + currency/percent, cheaper, replace…), or require an explicit `claimsTested` flag tied to evidence. | A table of positive and negative titles. |
| R2-12 | P3 | `packages/service/src/research-service.ts:575, 596-601, 631` | **Export and SCORE digests are not pure functions of (evidence, config, cutoff).** The SCORE `inputDigest` hashes only candidates + cutoff (no evidence state or config). `buildExport` embeds the *current* source statuses (public-read toggle, `lastCheck`), the *latest* OUTLIERS run regardless of cutoff, and the current review status. Re-exporting the same cutoff later can change the digest without any input change. | Code reading; follows from R2-05. | Hash the evidence-state map and config into `inputDigest`. Take source status, outlier run and review status as of the cutoff, or exclude them from the digested body. | Re-export at a fixed cutoff after toggling public read gives the same digest. |
| R2-13 | P3 | `packages/service/src/research-queue.ts:56, 145`; `research-service.ts:477` | **RATE_LIMITED retries ignore the reset header and use no jitter.** Backoff is 1 s then 2 s, with max 3 attempts for COLLECT, so a GitHub 60/h limit burns all attempts within seconds. The spec asks for jitter plus honouring rate-limit headers. The impact is bounded. | Code reading. | Pass `retryDelayMs = max(backoff, reset − now)` plus jitter for RATE_LIMITED. | Fake transport 403 with `x-ratelimit-remaining:0, reset=now+600` → `next_run_at ≥ reset`. |
| R2-14 | P3 | `packages/research/src/importers.ts:277, 308` | **The Worldwide trends branch is unreachable.** `geo` must match `^[A-Z]{2}(-…)?$`, so `geo === 'WORLD'` can never pass, and every "Worldwide" export is rejected. Header-vs-meta geo checking also covers only 5 countries; any other code (e.g. `DE`, `US-CA`) accepts any header label. | Code reading. | Either explicitly allow `WORLD`, or document Worldwide as unsupported and drop the dead branch. Fail closed when the meta geo has no known label. | Worldwide CSV → defined outcome; `DE` with a "(United States)" header → GEO_MISMATCH. |
| R2-15 | P3 | `packages/research/src/trends.ts:57-58` | **Trend windows are positional, not calendar-based.** The windows are the last 2w *present* points. Periods dropped by row errors under VALID_ROWS_ONLY (or periods absent from the file) shift the windows silently, and coverage is still computed as present/w. The current partial week (`periodStart <= asOf` but the period ends after asOf) is included. | Code reading. | Build the expected period grid from start/granularity, mark absent periods MISSING, and exclude periods whose end is after asOf. | A file with a missing middle week → LOW_COVERAGE, not shifted growth. |
| R2-16 | P3 | `packages/service/src/research-service.ts:163` | **`UNKNOWN_COMPETITOR` receipt errors use `row: -1`.** This violates `ImportRowErrorSchema` (`row` nonnegative), so any consumer that validates receipts with the contract will throw, and the owner gets no line number. | Code reading. | Carry the parsed line number on `VideoRow` (or emit row errors from the parser with a known-competitor set). | Receipt parses with `ImportReceiptSchema`. |
| R2-17 | P3 | dossier `TOPIC_CANDIDATES.json` (all `components.demand`); `evidence.ts:20-28` | **Methodology and labelling.** (a) "US/target market demand" (weight 25) is filled from global HN/GitHub engagement. It is honestly labelled DERIVED in the reason text, but the UI and export show it as a plain demand score. Add a "proxy, not US-measured" flag. (b) Policy and `claim` evidence read today but with no publication date are UNKNOWN freshness and therefore held as STALE_EVIDENCE (e.g. the YouTube disclosure policy, which I verified is current). This is conservative, not misleading, but it creates noise holds. Consider basing `claim`/policy freshness on `observedAt` when the source is a live official page. | See §2b and the STALE holds in the JSON. | Add a `demandSignalScope` (US/GLOBAL/proxy) field; set a freshness basis per evidence kind/source. | — |
| R2-18 | P3 | `tests/heavy-lock.ts:68-71` | **TOCTOU in stale-lock recovery.** Two processes that both see a dead holder can each `rmSync` and re-create the lock; the second deletes the first's fresh lock, so both "hold" it. PID reuse can also block a stale lock forever. This is test infrastructure only. | Code reading. | Recover by atomic rename to a unique tombstone, then O_EXCL create; re-read after create and verify own `runId`. | Two concurrent acquirers against a stale lock → exactly one wins. |
| R2-19 | P3 | `apps/mcp/src/server.ts:80-85` | **MCP `research.outliers.latest` output is not fully bounded.** It slices results to `limit` but each result carries unbounded `peerVideoIds` and `excludedPeers` arrays (thousands per result on large channels). The spec asks for bounded MCP output. | Code reading. | Truncate the nested arrays (e.g. 20) and add counts. | Large fixture → response size under a cap. |

**Checked and found OK** (not findings):
- CSV parser strictness and limits; formula neutralization in `csvCell` (M64), used for the export CSV. The dashboard downloads are Blob-local.
- URL canonicalization rejects non-http(s) and credentials. `SafeLink` renders only http(s) with `noopener noreferrer nofollow`. There is no `dangerouslySetInnerHTML` in research views, and no approve/publish buttons (only owner review tags and "not a calendar" labels).
- Owner checks are on every mutation; reads are session-gated; every query is scoped by `(workspace_id, channel_id)`, including the trend join and the evidence-existence check for candidates. MCP exposes no import, run, review, collect or network tools.
- The public-read allowlist rejects IP literals, ports, userinfo, trailing-dot hosts and `..`-encoded paths; redirects are refused and size is capped.
- Fenced adoption with effect keys (`run:<job>`, `import:<id>`); stale workers cannot adopt. Owner retry adds exactly one attempt and never resets the durable counter.
- M0003 is additive, channel-FK'd and append-only via triggers, with the COMMITTED-once unique index. Transfer exports all non-excluded tables generically, so research tables are covered (A2-F03 quiescence is already known).

**Tests:**
- The A2 tests I read assert computed values, not hardcoded success.
- M54–M71 target real guards. Gaps are R2-07 (DNS hook), R2-06 (embedded-v4 prefixes), R2-01 (job-terminal → import release), R2-02 (header-broken videos) and R2-05 (cutoff replay).
- There are no mutants for `requireOwner` on preview, run or profile (only on commit, review and public-read). Consider adding them.

## 5. Verdict for A2 core

**GO_WITH_FIXES.**

- No P0/P1 found.
- Outlier math and the score formula are independently confirmed, the latter on all 27 real candidates.
- The sampled real evidence (5/5 fetched) matches its sources. Classes are used honestly, and the dossier keeps 25–44 and US share as hypotheses.
- **Fix before promotion:** R2-01 to R2-07 (P2), especially R2-01/R2-02/R2-03 (import integrity) and R2-05 (cutoff reproducibility).
- **Before A2_READY:** R2-04 and R2-06/07 should be fixed, or carried as owner-visible limitations.
- **Backlog:** P3 items (R2-08 to R2-19), or fix cheaply.
- **Still owed:** the reviewer re-run of critical tests (A2-T26) after the mutation suite finishes, and re-review of the fixes.
