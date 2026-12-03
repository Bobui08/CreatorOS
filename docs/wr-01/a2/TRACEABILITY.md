# WR-01.A2 — Traceability (requirement → code → test → evidence)

OS for every executed row: Windows 11 (native, 10.0.26340), Node 24.15.0. macOS: NOT_RUN for every row (no authorized host).
Test files:
- `R` = `tests/integration/research.test.ts`
- `RI` = `tests/integration/research-interfaces.test.ts`
- `RS` = `tests/integration/research-sources.test.ts`
- `HL` = `tests/integration/heavy-lock.test.ts`
- `E2E` = `tests/e2e/research.spec.ts`

Mutants refer to `tests/mutation/run-mutations.ts` (M54–M81 are A2). Evidence paths are relative to `docs/wr-01/a2/`.

| Req | Requirement (short) | Code | Tests | Mutants | Evidence | Status |
|---|---|---|---|---|---|---|
| A2-T01 | A1 baseline reproduced; R-04 / D-4 unchanged; live disabled | — (no A1 guard weakened) | `pnpm verify`, `test:a0`, `test:e2e` on the A2-start tree; full suite on the final tree | M47 (R-04) re-run | `evidence/s0/*`, `evidence/s9/verify_final.log`, `evidence/s8/mutation_report_a2.*` | PASS: baseline 189/189 + E2E 18/18; final 219/219, A0 45/45, E2E 28/28 |
| A2-T02 | Migration v2→v3, approvals preserved; backup/restore covers research | `storage/migrations.ts` M0003; `core/transfer.ts` (quiescence includes research jobs, A2-F03) | R `A2-T02 …migrates to v3`; RS `A2-T02 transfer bundle` | — | test logs | PASS |
| A2-T03 | Two channels/profiles isolated; swapped IDs denied | composite FKs (`CH_FK`); `research-service.ts` `sc()` scope + existence checks | R `A2-T03`; RI MCP cross-channel propose; E2E two-channel seed | M54, M71 | — | PASS |
| A2-T04 | Source matrix; fail closed; offline manual import; no unexpected network | `research/sources.ts`; `execCollect` PUBLIC_READ_DISABLED | RS `A2-T04` (0 transport calls) | M58 | `SOURCE_CAPABILITY_MATRIX.{md,json}` | PASS |
| A2-T05 | Google Trends CSV: BOM, quoting, `<1` vs 0 vs missing, relative-scale metadata | `research/importers.ts`, `csv.ts` | R `A2-T05` | — | `IMPORT_FORMATS.md` | PASS |
| A2-T06 | YouTube metadata import: IDs, format evidence, hidden/rounded, future obs | `importers.ts` | R `A2-T06` | — | — | PASS |
| A2-T07 | Dedup: identical file, concurrent duplicate commit, later snapshot new, immutable receipts | `commitImport`, `execImport` adopt re-check, `research_imports_committed_once`, identity trigger | R `A2-T07`; stress duplicate imports | M63 | `evidence/s8/research_stress_*.json` | PASS (A2-F02 fixed) |
| A2-T08 | Freshness, conflicts, unknown date, syndication | `research/evidence.ts` | R `A2-T08` | M70 | — | PASS |
| A2-T09 | Outlier known answer, target exclusion, peers, zero baseline, min n | `research/outliers.ts` | R `A2-T09` ×2; E2E R3 (ratio 4 in UI) | M65, M67 | `COMPETITOR_OUTLIER_REPORT.md` | PASS |
| A2-T10 | No look-ahead replay; REAL backtest NOT_RUN | `asOfObservations` | R `A2-T10`; `tests/backtest/synthetic-replay.ts` | M66 | `BACKTEST_REPORT.md`, `evidence/s8/backtest_synthetic.json` | PASS (synthetic) / REAL NOT_RUN |
| A2-T11 | Trends within one export only; LT1/missing; stale | `research/trends.ts` | R `A2-T11` | — | — | PASS |
| A2-T12 | Exact score, coverage, conservative ranking, holds, invalid weights, near-duplicates | `research/scoring.ts` | R `A2-T12` | M68, M69 | `RESEARCH_METHODOLOGY.md` worked example | PASS |
| A2-T13 | Demographic proxies unmeasured; unverified demo blocked; no RPM | `scoring.ts` holds; profile `ageBandsAre: HYPOTHESIS` | R `A2-T13` | M69 | `dossier/US_MARKET_DOSSIER.md` §2, §6 | PASS |
| A2-T14 | Injection, SSRF (IPv4/IPv6/mapped), redirects, oversize | `research/fetch.ts`, `text.ts` | R `A2-T14` ×2 | M59, M60, M61 | — | PASS (live network branch NOT_RUN: public read off) |
| A2-T15 | XSS, CSV formula, traversal, malformed/oversize | `csv.ts` `csvCell`, `storage/paths.ts`; React text rendering | R `A2-T14/T15`; E2E R2 hostile row (no `<img>` created) | M64 | — | PASS |
| A2-T16 | Job restart/cancel/retry, crash before adoption, stale worker; heavy-suite lock | `research-queue.ts`; `tests/heavy-lock.ts` | R `A2-T16`; HL; stress | M62 | `evidence/s8/research_stress_*.json` | PASS |
| A2-T17 | Auth: owner-only import/commit/run/review/public read; agents/MCP read + propose | `requireOwner` calls; `apps/mcp/src/server.ts` | R `A2-T17`; RI MCP + HTTP | M55, M56, M57 | `DATA_AND_STATE_CONTRACTS.md` permission matrix | PASS |
| A2-T18 | Interfaces + browser E2E desktop/mobile | `apps/server/src/http.ts`, `apps/cli/src/research-cmd.ts`, dashboard `views/Research.tsx` + `views/research/*` | RI CLI/MCP/HTTP; E2E R1–R5 (desktop + mobile) | — | `evidence/s8/e2e/` | PASS: E2E 28/28 |
| A2-T19 | A3 export schema, digest, CSV-safe, not a calendar, no secrets, plans unchanged | `buildExport`, `A3ResearchExportSchema` | R `A2-T19`; RI CLI export | — | `dossier/A3_RESEARCH_EXPORT.json` + `.validation.txt` | PASS |
| A2-T20 | Real dossier (or PARTIAL with reasons) | `scripts/a2-import-dossier.ts` | real import run | — | `dossier/*`, `dossier/IMPORT_LOG.txt` | **PARTIAL** (no video metrics, no Trends) |
| A2-T21 | Stress ≥120 jobs × 3 seeds, barrier burst, kills, restart | `research-queue.ts` | `tests/stress/research-stress.ts` | — | `evidence/s8/research_stress_*.json` | PASS: 3/3 seeds, 0 violations |
| A2-T22 | Mutation: A1 53 + A0 21 preserved, A2 mutants added | — | `tests/mutation/run-mutations.ts` | M01–M81 + A0 21 | `evidence/s8/mutation_report_a2.*` | PASS: 81/81 + A0 21/21 killed |
| A2-T23 | Optional canaries | — | — | — | `evidence/s0/canary/CANARY_PLAN.md` | S1 BLOCKED_AWAITING_OWNER_APPROVAL, S2 BLOCKED, S3 NOT_INSTALLED |
| A2-T24 | Windows and macOS separately | — | all suites on Windows | — | `CROSS_PLATFORM_CHECKPOINT.md` | WINDOWS_VERIFIED; MACOS NOT_RUN |
| A2-T25 | No paid calls, OAuth, scheduler, push, global config, LumReels change | — | before/after checks | — | `evidence/s9/lumreels_after.txt`, `evidence/s9/secret_scan.txt` | see handoff |
| A2-T26 | Independent review + re-review | — | — | — | `INDEPENDENT_REVIEW.md`, `FINAL_RE_REVIEW.md` | see those files |
| A2-T27 | Local commit, evidence hashes, handoff, stop | — | — | — | `A2_HANDOFF.md`, `evidence/SHA256SUMS` | see handoff |
