# WR-01.A5.R1 evidence index

All paths are relative to `E:\Downloads\wr-studio\docs\wr-01\a5-r1\evidence\`. Personal paths are redacted to `~` / `<user>`, and SIDs to `S-1-5-21-…`.

| File | Kind | What it shows |
|---|---|---|
| `s0-baseline.txt` | baseline (read-only S0) | Identity and integrity level, RAM and disk, node.exe hash and signature, `E:\` ACL, no `wr-publisher` user or root |
| `regression/verify.tail.txt` | FIXTURE | `pnpm verify`: 40 files, 429 tests, exit 0 |
| `regression/a0.tail.txt` | FIXTURE | `pnpm test:a0`: 45/45 |
| `regression/e2e.tail.txt` | FIXTURE | `pnpm test:e2e`: 42 passed |
| `regression/a5-stress.tail.txt`, `stress/a5_stress_summary.json` | FIXTURE | A5 stress, seeds 11/23/37, 125 jobs, 30 claimers, 0 violations |
| `regression/a1-stress.tail.txt`, `stress/a1_stress_summary.json` | FIXTURE | A1 stress, 3/3 PASS |
| `mutation/mutation_r1.{json,md}`, `regression/mutation.tail.txt` | FIXTURE | Run 1: M178–M228 |
| `mutation/mutation_r1_rerun.{json,md}`, `regression/mutation-rerun.tail.txt` | FIXTURE | Run 2: M131, M189, M202, M207–M232 |
| `mutation/mutation_r1_rerun2.{json,md}`, `regression/mutation-rerun2.tail.txt` | FIXTURE | Run 3: M223, M224, M230, M232 (all killed) |

There is no NATIVE or LIVE evidence (S2 BLOCKED, no OAuth, no upload).
