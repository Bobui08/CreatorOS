# fixture-month: 2026-12-07..2027-01-05 (FIXTURE)

- plan: fixture-month v1 · schema wr.plan/1.1 · timezone America/New_York · window 2026-12-07 .. 2027-01-05
- readiness: **READY** · data: FIXTURE · snapshot rs-rzhohowzcfgf (sha256 bb70b8309232…, as of 2026-12-02T12:03:30.000Z)
- labels: FIXTURE plan — simulation only · READY for owner review (simulation only; live publishing disabled)
- capacity: posts/week 3 (basis ESTIMATED), target in horizon 12, renders 5, destinations 15
- strategy: OFF
- simulation only: no live publishing, no scheduler.

| date | day | kind | content | draft/hold reasons |
|---|---|---|---|---|
| 2026-12-07 | Mon | BUFFER | production buffer: script/record/render ahead of the first post | - |
| 2026-12-08 | Tue | BUFFER | production buffer: script/record/render ahead of the first post | - |
| 2026-12-09 | Wed | BUFFER | production buffer: script/record/render ahead of the first post | - |
| 2026-12-10 | Thu | CONTENT | 18:00 FIXTURE: Run a local model on an old laptop [short; youtube+facebook+tiktok] READY | - |
| 2026-12-11 | Fri | REST | no post (zero-post day) | - |
| 2026-12-12 | Sat | REST | no post (zero-post day) | - |
| 2026-12-13 | Sun | REST | no post (zero-post day) | - |
| 2026-12-14 | Mon | PRODUCTION | prepare s-20261215-1: script, record demo, render, QA | - |
| 2026-12-15 | Tue | CONTENT | 18:00 FIXTURE: Automate invoices with free tools [short; youtube+facebook+tiktok] READY | - |
| 2026-12-16 | Wed | REST | no post (zero-post day) | - |
| 2026-12-17 | Thu | REST | no post (zero-post day) | - |
| 2026-12-18 | Fri | REST | no post (zero-post day) | - |
| 2026-12-19 | Sat | PRODUCTION | prepare s-20261220-1: script, record demo, render, QA | - |
| 2026-12-20 | Sun | CONTENT | 18:00 FIXTURE: Five free AI tools compared [short; youtube+facebook+tiktok] READY | - |
| 2026-12-21 | Mon | REST | no post (zero-post day) | - |
| 2026-12-22 | Tue | REST | no post (zero-post day) | - |
| 2026-12-23 | Wed | REST | no post (zero-post day) | - |
| 2026-12-24 | Thu | REST | no post (zero-post day) | - |
| 2026-12-25 | Fri | PRODUCTION | prepare s-20261226-1: script, record demo, render, QA | - |
| 2026-12-26 | Sat | CONTENT | 18:00 FIXTURE: Offline transcription in practice [short; youtube+facebook+tiktok] READY | - |
| 2026-12-27 | Sun | REST | no post (zero-post day) | - |
| 2026-12-28 | Mon | REST | no post (zero-post day) | - |
| 2026-12-29 | Tue | REST | no post (zero-post day) | - |
| 2026-12-30 | Wed | PRODUCTION | prepare s-20261231-1: script, record demo, render, QA | - |
| 2026-12-31 | Thu | CONTENT | 18:00 FIXTURE: Private AI notes app setup [short; youtube+facebook+tiktok] READY | - |
| 2027-01-01 | Fri | REST | no post (zero-post day) | - |
| 2027-01-02 | Sat | REST | no post (zero-post day) | - |
| 2027-01-03 | Sun | REST | no post (zero-post day) | - |
| 2027-01-04 | Mon | REST | no post (zero-post day) | - |
| 2027-01-05 | Tue | REST | no post (zero-post day) | - |

## Open research gaps (not blocking)
- UNRESOLVED: No Google Trends export imported: demand is not measured by search interest.
- UNRESOLVED: No competitor outlier ratios (video metric snapshots missing or too few peers): competitorEvidence stays unknown.
- UNRESOLVED: Source youtube: PARTIAL — Scraping POLICY_BLOCKED (ToS/robots). Read-only Data API v3 adapter is off: needs public read + owner API key (AUTH_REQUIRED, not configured) + explicit owner flag. Manual CSV capture meanwhile.
- UNRESOLVED: Source github: NOT_RUN — Allowlisted read-only adapter; disabled until the owner enables public read. 60 requests/hour unauthenticated.
- UNRESOLVED: Source hackernews: NOT_RUN — Allowlisted read-only adapter; disabled until the owner enables public read.
- UNRESOLVED: Source reddit: PARTIAL — No automated collection by policy; owner may record paraphrased pain points + thread link (no usernames).
- UNRESOLVED: Source creator-tools: NOT_RUN — Only owner-provided exports; no subscription purchased, no connected account.

## Not scheduled
- fx-held@1: HOLD: DEMAND_EVIDENCE_MISSING
