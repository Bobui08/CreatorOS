# WR-01.A2 — ADR addendum

### ADR-A2-00 — Storage driver unchanged (`node:sqlite`, ref ADR-A1-01)
- **Context:** the owner asked to keep `node:sqlite`, check the ADR and not rewrite the database without a technical reason (CR-A1-01).
- **Review:** ADR-A1-01 (`docs/wr-01/a1/ADR_ADDENDUM.md`) was re-read.
  - The driver is built into Node 24.15 (pinned in `package.json` engines and in the A1 runbook) and still prints an experimental warning.
  - WAL is used on local disk only, guarded by `assertSafeDbLocation`. Online `backup()` is used by transfer bundles. `STRICT` tables, `BEGIN IMMEDIATE`.
- **A2 finding:** no blocker. The research engine needs only what A1 already uses (transactions, triggers, partial unique indexes, JSON text columns).
- **Decision:** keep `node:sqlite`. Migration v3 (`research_tables`) is additive, forward-only and checksummed like v1/v2. A1 data and approvals are untouched (A2-T02).
- **Tradeoff carried:** the experimental status stays the risk, revisited at A7. macOS behaviour is NOT_RUN (no authorized macOS host).

### ADR-A2-01 — Research runs in its own job queue, not the A1 workflow queue
- **Decision:** `research_jobs` / `research_job_attempts` / `research_effects` mirror the A1 queue semantics: lease, fence, attempt budget, owner cancel/retry, honoring the emergency stop and pauses. They sit in separate tables.
- **Why:** research jobs have no plan/run/slot and must never create publish intents. A separate table makes "research cannot touch publishing" a structural fact rather than a convention. The A1 worker loop claims research only when no A1 job is due, so A1 latency is unchanged.
- **Consequence:** duplicate claim logic, kept small. The stress test covers it with a 6-process barrier burst and abandoned leases (A2-T21).

### ADR-A2-02 — Import-first sources; public network read is opt-in, allowlisted and off by default
- **Decision:** the default product path is owner CSV/manual import (preview → owner commit → fenced job).
- **Public read:** a deterministic adapter covers only `api.github.com` repos, `hn.algolia.com` search and `hacker-news.firebaseio.com` items. It is off until the owner runs `wr research sources public-read on`.
- **Guards:**
  - https only; no credentials, ports or IP literals;
  - DNS-time private/metadata IP blocking for IPv4 and IPv6, including mapped forms;
  - redirects refused; size and time caps; JSON only;
  - 429 → RATE_LIMITED with no evasion.
- **Why:** YouTube automation is against policy and its API needs credentials the owner has not granted. Reddit is manual by D-07. The SSRF-safe surface is kept minimal.
- **Rejected:** a general fetch tool, browser automation, proxies, and unofficial endpoints.
- **Security HOLD:** same-OS-user isolation is accepted for A2–A3 (owner decision 2). A5 live publishing stays on HOLD.

### ADR-A2-03 — Scoring: conservative score + coverage, hold reasons override priority
- **Decision:**
  - Weights 25/20/15/15/10/10/5, versioned (`score/1`), configurable per profile, summing to 100.
  - Conservative score = Σ(w·s)/100 over known components; unknown is not zero evidence and contributes nothing.
  - Observed score covers known weights only. Coverage = known weight/100.
  - Priority thresholds: HIGH needs conservative ≥ 80 and coverage ≥ 80%. RESEARCH_MORE is 65–79.99 or incomplete. LOW_PRIORITY is below that.
  - Any hold reason forces HOLD regardless of score: missing demand, unverified or conflicting essential claim, stale evidence, demo unavailable, unsupported result claim, blocker, missing evidence, measured-without-evidence.
- **Why:** with sparse real data, a high observed score on 30% coverage would be misleading. Showing both scores side by side, sorting by conservative, keeps unknowns visible.
- **Explicit non-claim:** scores are research priority, not view or viral probabilities.

### ADR-A2-04 — Outlier algorithm `outlier/1`
- **Definition:** velocity = views/ageDays. Baseline = median of same-competitor, same-format, same-age-band peers, with the target excluded and one observation per video as of the cutoff.
  - minPeers = 5; HIGH confidence at ≥ 10 peers.
  - ratio ≥ 3 marks a candidate.
  - Zero or undefined baseline gives null with a reason.
  - A correction counts only if it was known by the cutoff.
- **Why:** this is the specified, simplest defensible baseline. A sensitivity table is stored with every run, so threshold choices stay visible.

### ADR-A2-05 — No new third-party dependencies
`zod@4.6.7` was added as a direct dependency of `@wr/research` and `@wr/service`. It is the same pinned version already used by `@wr/contracts`, so nothing new is downloaded. No other package was added. Cost impact: $0.
