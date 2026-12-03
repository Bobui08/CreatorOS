# WR-01.A2 — Implementation plan (proposal only; NOT started)

A2 is **not** started. This plan needs an explicit owner GO. No A2 code exists in this repository.

## Goal (master spec FR02/FR03, phase A2)
Turn the research stub into compliant, evidence-carrying research for the Work Rewired pilot, feeding the A3 planner — still $0, still no publishing.

## Proposed scope
1. **Sources (compliant only):** official product/release pages and GitHub/HN public endpoints; YouTube public data via approved access (no scraping beyond ToS); Google Trends where legitimately accessible; Reddit **manual export/import** baseline (D-07); optional vidIQ/manual CSV imports.
2. **Evidence model:** every finding stores source URL, retrieval time, publication/event time, region, excerpt hash, gaps/confidence. Untrusted text stays inert data (existing `inertText` rule, A1-T20-01).
3. **Competitor intelligence (FR03):** age-matched outlier ratio vs channel median (target excluded, min sample recorded), views/day, sample size, confidence; public views never claimed as US/age/revenue.
4. **Agent use:** research/script tasks through the existing router with live adapters still DISABLED unless the owner approves the S1/S2 canaries and A4 live integration; until then fixture/manual inputs.
5. **Interfaces:** `research.propose` MCP tool and dashboard research view on top of the same AppService.

## Dependencies / blockers
- Owner decision on S1/S2 canaries and on the same-OS-user limitation (OWNER_DECISIONS pending items 1–2).
- Network policy for research fetchers (allowlist of official hosts) — needs owner approval.
- macOS still NOT_RUN (A7).

## Deferred items carried forward from A1
| Item | Phase |
|---|---|
| Live agent adapters (Claude/agy/Codex), real quota failover | A4 |
| LumReels native production adapter, real render/QA (F-08) | A4 |
| Real platform publishing, OAuth, Composio, keychain backend, reconcile semantics on real APIs (ADR-A1-03), OS-level owner isolation before live auto-publish (ADR-A1-02) | A5 |
| Real analytics | A6 |
| macOS native verification, release stress, signed release | A7 |

## Constraints that stay in force
$0 incremental spend; no automatic real posting; manual launch track for 2026-12-07 remains independent of WR-01.
