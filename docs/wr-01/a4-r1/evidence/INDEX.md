# WR-01.A4.R1: evidence index

Media, databases and large reports stay outside Git. Committed logs have the home path replaced with `~`. Checksums for every file in `docs/wr-01/a4-r1/` are in `../SHA256SUMS`.

## Committed files

| Path | What it shows |
|---|---|
| `final-run/summary.txt` | step timings and exit codes of the serial acceptance run |
| `final-run/hash-before.log`, `final-run/hash-after.log` | content hash identical before and after the acceptance run (`62a2b7c7…`) |
| `final-run/verify.log`, `final-run/verify2.log` | `pnpm verify`: 312/312 tests, lint OK, schemas in sync. `verify2.log` is the re-run on the final content |
| `final-run/hash-final-*-verify2.log` | the final content hash `5658070d…9d9e` |
| `final-run/e2e.log` | Playwright E2E 40/40 |
| `final-run/a0.log` | A0 regression 45/45 |
| `final-run/stress.log`, `final-run/prod-stress.log` | A1 stress and production stress, 3 seeds each |
| `final-run/mutation_report.md`, `final-run/mutation_report.json` | final targeted mutation run M01/M48/M52/M117–M177: 63 KILLED; M130 is the documented equivalent |
| `final-run/owner_data_untouched.txt` | owner `.wr-data` checked with stat only; identical to the A4 record |
| `final-run/lumreels_after.txt` | LumReels HEAD and status |
| `pipeline-v2/r1-pipeline-v2.ts` | driver for the native 9-stage workflow on isolated data |
| `pipeline-v2/pipeline-result-v2b-final.json`, `pipeline-v2/pipeline-v2b.log` | **final-code** native run: 9/9, TECH_QA PASS, master `59254f06…` |
| `pipeline-v2/pipeline-result-v2-prereview.json` | earlier native run (pre-review code), kept as history |
| `canary/owner_run_2026-12-04T0929_receipt.json` | the owner's manual A4 canary run (`error_max_budget_usd`) |
| `canary/canary_plan.json`, `canary/canary_brief.json` | exact R1 canary command plan and brief (dry run, **not dispatched**) |
| `benchmark_r1.json` | Track B serial benchmark; parallel NOT_RUN |
| `trackA_summary.md` | Track A hardening summary: CR-A4-02/03/04/05/10 |

## Outside Git

| Path | Contents |
|---|---|
| `E:\Downloads\wr-studio-a4-media\r1\pipeline-v2b\` | final workflow data and media: master MP4, `render.json` (`audioRemaster`, `offlineGuard`), `qa\contact-sheet-1fps.png` |
| `E:\Downloads\wr-studio-a4-media\r1\pipeline-v2\` | pre-review workflow run |
| `E:\Downloads\wr-studio-a4-media\r1\pilot-v2\` | Track B standalone renders (`p1-preview`, `final-r1`, `final-r2`, `final-r2a`), contact sheets, benchmark |
| `.tmp\r1-final\` | raw logs, E2E HTML report and screenshots (19 MB), mutation working dirs |
| `.tmp\r1-mut-lead*` | lead targeted mutation runs |
