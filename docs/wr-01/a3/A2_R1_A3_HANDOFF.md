# WR-01.A2.R1 + A3: handoff for independent review

## Verdict

**A3_CORE_READY_WITH_LIMITATIONS** (core only, not production readiness). There is **no blanket GO for production**, and
A4 has **not** been started.

| Flag | Value |
|---|---|
| A2_R1_CORE | **PASS_WITH_LIMITATIONS**. Done: guarded DNS wired into the real transport (CR-A2-03), Trends geo cross-check (N-6), snapshot correction conflicts (N-4), isolated run dirs, a YouTube API adapter that is BLOCKED by default, and the M76/M81 re-review. Limitation: live reads are not run. |
| AUTOMATED_YOUTUBE_READ | **NOT_RUN**: AVAILABLE_PENDING_OWNER_KEY, plus an open decision on the developer-policy terms (`../a2-r1/A2_R1_SOURCE_STATUS.md`) |
| TRENDS_READ | **CSV_FALLBACK**. The official API is alpha and application-only, so it is BLOCKED. 0 owner CSVs imported. |
| REAL_DOSSIER | **PARTIAL**, unchanged from A2: 139 evidence rows, 27 candidates, 0 video metrics, 0 Trends imports |
| REAL_BACKTEST | **NOT_RUN** (no historical dataset). The synthetic replay has no look-ahead, and there the outlier rule does not beat the naive or views/day baselines. |
| A3_PLANNER_CORE | **PASS (fixture + Windows)**: snapshot, policy, approvals, interfaces, T01-T27 (`TRACEABILITY.md`) |
| REAL_PLAN_READY | **NO**. The real pilot is an honest EXPLORATORY DRAFT: 0 content slots, and all 27 candidates are held (see below). |
| LIVE_PROVIDER_VERIFIED | **NO**. S1 is pending (needs approval of an exact command and billing proof). S2 (agy) is BLOCKED. Codex is NOT_INSTALLED. No model call was made. |
| WINDOWS_VERIFIED | **YES**: Windows 11 10.0.26340, Node v24.15.0 |
| MACOS_VERIFIED | **NOT_RUN** |
| CROSS_PROVIDER_SOURCE_REVIEW | **NOT_RUN**. The independent review was same-provider (Claude subagent). This handoff is the input for the ChatGPT review. |
| EXTRA_COST | **$0** (`TOKEN_AND_COST_REPORT.md`) |
| A5_SECURITY_GATE | **HOLD** |
| LIVE_PUBLISHING_READY | **NO** |

## Repository and commits

| | |
|---|---|
| Location | `E:\Downloads\wr-studio`, branch `main`. **Local commits only, not pushed.** |
| Baseline (start of A2.R1/A3) | `b5c99dfd6f403f7434c8c9d87868ee46e8759142` (A2 docs handoff) |
| **Final code commit** | `c0bd95c03a01efa78d420e0fe8d6473af836224e`, tree `0de1e9260cc5f51c209153ac9da72b83ff4abdc9`. Contains code, tests, docs and evidence. The final acceptance run used exactly this source: the `git status --porcelain` hash was identical before and after the run (`evidence/final-run/run_status.txt`). |
| Docs-only commit | The commit that adds this file, `SHA256SUMS`, `evidence/INDEX.md` and the secret-scan report. It is separate to avoid a self-referential SHA. |
| LumReels | Untouched: HEAD `355da733…`, with only the owner's existing ` M package-lock.json` (`evidence/final-run/lumreels_after.txt`) |
| Owner data `.wr-data` | Untouched: `wr.db` last modified before A3, WAL 0 bytes, schema v3. The real pilot used a temp copy (`evidence/final-run/owner_data_untouched.txt`). |

## Results (final run on the final code, `QA_REPORT.md`)

- `pnpm verify` (lint, typecheck, schemas, tests, dashboard build): **242/242**.
- E2E (desktop + mobile): **34/34**, of which planner is 6/6.
- A1 stress: **3/3**. Research stress: **3/3**.
- Mutation: **116/116** killed, with 0 survived, invalid, timeout or infra. A0: **21/21**. A0 tests: **45/45**.
- Earlier evidence:
  - A0 55/56 (the `.gitignore` mismatch is known and documented since A1);
  - A1 82/82;
  - A2 121/121.

## What A3 adds (short; details in the linked docs)

- **Immutable research snapshot** (`ADR_RESEARCH_SNAPSHOT.md`).
  - Stores the exact export bytes, plus their SHA-256 and canonical digest.
  - Pinning is owner-only.
  - It fails closed at propose, approve, on existing approvals and at run.
  - The pin is part of the plan digest, so it is in the HMAC approval scope.
- **Deterministic 30-day planner** (`PLANNER_POLICY.md`).
  - HOLD is binding.
  - Capacity is conservative, and UNKNOWN keeps every slot DRAFT.
  - It schedules production buffer days and zero-post days.
  - One master render goes to N destinations.
  - It handles DST and rollover, and never backdates.
  - Novelty is enforced, including candidates that were already published.
- **Approvals.** A1 approvals are reused: approve, revoke and reject are owner-only. A rejected version can never be
  approved.
  - Readiness, profile revision and recheckAt are **re-checked** at approval and on every authorization check.
  - A candidate is **published once** per channel. Render-first production-only runs are allowed.
- **Optional strategy advice.**
  - AI is OFF by default, and only FIXTURE providers exist. LIVE providers are recorded BLOCKED and never invoked.
  - Input is capped at 20 candidates / 24k characters, with URLs masked. Output is capped at 12k characters.
  - Per input digest, across all providers: a cache, 1 call + 1 repair, and a sticky refusal. Only QUOTA/TRANSIENT
    fail over.
- **Interfaces.**
  - Dashboard Calendar, then "Monthly planner (A3)", with month/week/day zoom.
  - CLI `wr planner …` and HTTP `/api/channels/:ch/planner/*`.
  - MCP is limited to list/propose/status/diff. Approve, reject and pin are forbidden.
- **Example outputs.**
  - `fixture/PLAN_30D_FIXTURE.json` and `CALENDAR_30D_FIXTURE.md`: READY, 5 renders to 15 destinations, simulation only.
  - `fixture/SNAPSHOT_RECEIPT_EXAMPLE.json`.

## Real pilot (truthful, not production)

`real-pilot/REAL_PILOT_PLAN.json` and `REAL_PILOT_CALENDAR.md` were built from the owner data on a temp copy.

- **Readiness:** NOT_READY. There are 0 content slots, and all 30 days are RESEARCH.
- **All 27 candidates are held or low priority:**

  | Reason | Candidates |
  |---|---|
  | `ESSENTIAL_CLAIM_UNVERIFIED` | 10 |
  | `DEMO_REQUIRED_UNAVAILABLE` | 9 |
  | `DEMAND_EVIDENCE_MISSING`, with or without other reasons | 5 |
  | `STALE_EVIDENCE` | 1 |
  | `LOW_PRIORITY` | 2 |

- **Unresolved:** capacity is unknown, there is no Trends export and there are no competitor outlier ratios.
- **Nothing was invented.** `top3ByConservativeScore` is listed for orientation only.

## Independent review

- **Findings:** 2 P1, 5 P2 and 7 P3, all dispositioned (`REVIEW_DISPOSITION.md`).
  - Fixed: all P1, all P2 and four of the P3 (P3-a, P3-b, P3-c, P3-e).
  - Accepted, with reasons: P3-d and P3-f.
  - Deferred to an owner decision: P3-g.
- **Two re-check passes** confirmed every fix (`FINAL_RE_REVIEW.md`). They found one residual issue (N-1) and one partial
  fix (P3-e), and both were then fixed and confirmed. Every fix has a test and a mutant (M107-M116).
- **Secret scan** of all tracked history (`../a2-r1/evidence/SECRET_SCAN_TRACKED_HISTORY.md`):
  - No real secret was found.
  - The key and token hits are test fixtures:
    - a fake `AIzaFAKE…` key;
    - fake `sk-ant-…` and JWT values;
    - a `user:pw@api.github.com` URL in a refusal test.
  - The path hits are in A1 evidence (known, documented). No history was rewritten.
  - New A3 evidence had local paths redacted to `<HOME>`.

## Limitations, blockers and deferrals

1. **Real data.** There is no live YouTube or Trends read. The YouTube developer-policy question is OPEN, covering
   30-day storage, derived metrics and cross-owner aggregation. Until the owner decides, API rows are display-only and
   are not fed to scoring. A retention purge is required before the first real `wr research youtube` run (review P3-g).
2. **MCP.** `production.request_simulation` returns APPROVAL_REQUIRED for planner plans. This is least privilege, because
   the MCP process has no owner authority. In-process agents can still run production-only simulations of an approved
   version.
3. **Readiness inputs.** `demoAvailable` and `rightsCleared` are request inputs. An agent may propose with them, but only
   the owner approves, and the inputs are part of the approved digest.
4. **Same-cutoff export.** It stays idempotent unless `--rebuild` is passed; this is documented. Snapshots pin bytes, not
   replay.
5. **Review coverage.** The review was same-provider. macOS was not run. There is no live model canary.
6. **Deferred to A4 and later** (`A4_DEPENDENCY_NOTES.md`):
   - measured capacity;
   - scripts and duration;
   - platform metadata and consent (A5);
   - measurement collectors (A6).

## Owner actions (small list)

1. Decide the YouTube API terms question. Then, optionally, create a restricted API key and approve the ~3-unit canary in
   `../a2-r1/A2_R1_SOURCE_STATUS.md`.
2. Export Google Trends CSVs (`../a2-r1/TRENDS_EXPORT_GUIDE.md`) and import them.
3. Resolve the holds on the top candidates: record demos, verify essential claims and add demand evidence. Then export,
   pin and propose again.
4. Enter real capacity: minutes per week and per format (MEASURED, or at least ESTIMATED), plus rights.
5. Review this handoff with ChatGPT (cross-provider). A4 needs explicit authorization.

## How to run (Windows, repo root)

```
pnpm install --frozen-lockfile
pnpm verify
node tests/planner/pilot.ts --fixture --out .tmp/pilot      # 30-day FIXTURE plan + calendar
pnpm wr planner --help
```

Evidence index: `evidence/INDEX.md`. Checksums: `SHA256SUMS`, with repo-relative paths. Verify from the repo root with
`sha256sum -c docs/wr-01/a3/SHA256SUMS`.
