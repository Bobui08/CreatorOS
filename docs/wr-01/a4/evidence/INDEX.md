# A4 evidence index

All files come from code commit `4489cc48…` (content hash `b32f0651…`), except where a row says otherwise. Local user
paths are redacted to `<HOME>`/`<USER>` (deterministic replacement; nothing else was edited). Checksums: `../SHA256SUMS`.
Large media (MP4, audio, models) are outside Git under `E:\Downloads\wr-studio-a4-media\`.

| Path | What | Produced by |
|---|---|---|
| `content-hash-before.json`, `content-hash-after.json` | 271 test-determining inputs plus the engine pin; identical totals | `node scripts/content-hash.mjs --engine E:/Downloads/lumreels` |
| `final-run/summary.txt` | Start, end, exit code and wall time per step (includes the mutation retry) | serial final-matrix script |
| `final-run/verify.log` | lint, typecheck, schemas:check, 278/278, dashboard build | `pnpm verify` |
| `final-run/e2e.log` | 40/40 desktop + mobile | `pnpm test:e2e` |
| `final-run/stress.log`, `final-run/prod-stress.log` | A1 stress 3/3; production stress 3/3 | `pnpm test:stress`; `node tests/stress/production-stress.ts` |
| `final-run/a0.log` | A0 spike 45/45 | `pnpm test:a0` |
| `final-run/mutation.log`, `mutation_report.{json,md}` | A4 mutants: 31/32 killed; M130 is equivalent | `run-mutations.ts --only M01,M48,M117..M146 --no-a0` |
| `final-run/mutation-attempt1-baseline-flake.log` | First mutation attempt aborted at the baseline (A1 R-09 timing flake, 79/80) | same |
| `final-run/earlier_manifests.txt` | `sha256sum -c` for A0–A3: 55/56 (documented `.gitignore`), 82/82, 121/121, 56/56 | `sha256sum -c` |
| `final-run/lumreels_after.txt`, `final-run/owner_data_untouched.txt` | LumReels HEAD and status; `.wr-data` stat only | `git -C`, `stat` |
| `pilot/receipt.json`, `pilot/qa.json`, `pilot/contact-sheet.png` | Final pilot (final-r3): doctor, validate, render, probe, 14 QA checks, 9 timecoded frames | adapter scratch runner (pre-review code; the scene is byte-identical to `tests/production/pilot/`) |
| `pilot/receipt-final-r1-FAILED.json`, `pilot/qa-final-r2-FAIL.json` | Failed attempts, kept on purpose | same |
| `pilot/bench-parallel-2.json` | Two parallel draft renders: CPU, RAM, wall time | benchmark runner |
| `pipeline/pipeline-result.json` | First workflow pilot (pre-review code); **superseded** | `.tmp/a4-pipeline-pilot.ts` |
| `pipeline-2/pipeline-result.json`, `pipeline-2/a4-pipeline-pilot.ts` | Workflow pilot on the final review-fixed code (9/9, Kokoro, TECH_QA PASS) and its driver | `node .tmp/a4-pipeline-pilot.ts` |

Secret scan: before the code commit, the 89 changed and new files were scanned for API-key, token, private-key and
owner-email patterns (0 hits). The repo lint rule `no-secret-literal` passes. No `.env`, `auth.json`, DB or media file is
committed.
