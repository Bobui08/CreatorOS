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

## CP-A (R1.1)

| File | Kind | What it shows |
|---|---|---|
| `cp-a/rollback-fixture.txt` | FIXTURE (non-elevated, disposable folder, no ACL change) | robocopy purge deletes through junctions; `rmdir /s` does not. Proposal R.0, R.P and R.3 blocks extracted and run: 7/7 PASS, sentinel behind 2 junctions intact |
| `cp-a/rb-fixture.ps1`, `cp-a/rb-probe.ps1` | harness | Scripts that produced the file above (they run from the scratchpad; the root path is substituted) |
| `mutation/mutation_cpa_m178_m206.{json,md}`, `regression/mutation-cpa.tail.txt` | FIXTURE | M178–M206 on final code `e75cfd9`: 29/29 killed |
| `cp-a/a1-stage1.txt` | REAL (non-elevated build, approved A0) | Stage 1 at `e4fb23a`: digest `e99f459f…ebb9`, 37,440 files, 0 links, lockfile match; 3 failed attempts and their fixes |
| `cp-a/a2-reproducibility.txt` | REAL (owner-started second build) | Owner build `6cc3bee2…8de7` vs agent build `e99f459f…ebb9`: 37,438/37,440 files identical; the 2 pnpm state files differ only in time and build path |
| `cp-a/a2-acceptance.txt` | REAL (diff of the two builds) | A2 condition 1: pnpm state files differ only in time and build path; owner build accepted |
| `cp-a/a2-review-r12.txt` | DOC + non-elevated tests | Focused review of the elevated blocks: 1 P0 and 4 P1 fixed in R1.2; H.0 launch tests |
| `cp-a/a4-owner-run.txt` | REAL (owner screenshots, transcribed, redacted) | A3 `A3 ALL OK` + A4 `P.1 PASS`, `A4 ADMIN PART DONE`; deployed digest `6cc3bee2…8de7` |
| `cp-a/a4-probe-agent.json` | REAL (native, non-elevated, redacted) | Agent-side probes 25/25 PASS |
| `cp-a/a4-probe-publisher.json` | REAL (native, as wr-publisher) | P.1 publisher probe: 12/12 fields as expected |

## CP-B (2026-12-05)

| File | Kind | What it shows |
|---|---|---|
| `../cp-b/MASTER_VIDEO_VERIFICATION.json` | REAL (sha256 + ffprobe on the workflow master) | B01 MATCH; technical QA reused |
| `../cp-b/asset-rights.json` | REAL (local license files hashed) + DOC (GSAP page re-read) | Rights matrix; canonical digest `12a91c74…7251` |
| `../cp-b/ASSET_RIGHTS_MATRIX.md`, `../cp-b/CONTENT_AND_DISCLOSURE_STATUS.md` | DOC | B03–B05 |
| `../cp-b/OWNER_PLAYBACK_RECEIPT.json` | OWNER (verbatim chat decision, 2026-12-05) | B06–B08; APPROVE bound to `59254f06…ca68` + `12a91c74…7251`; `PENDING_TRUSTED_BINDING` |

## CP-C

| File | Kind | What it shows |
|---|---|---|
| `cp-c/vitest-full.tail.txt` | FIXTURE + NATIVE (agent: DPAPI, subprocess, NTFS junctions) | `npx vitest run`: 42 files, all pass, on the final code |
| `cp-c/mutation_cpc_r1.{json,md}`, `cp-c/mutation_cpc_r2.{json,md}`, `cp-c/mutation.tail.txt` | FIXTURE | Affected guards M04/M05/M181–M215 and new M233–M246: 34 killed, 0 survived (r1: 2 invalid mutants, rewritten and killed in r2) |
| `cp-c/rehearsal-fixture.txt` | FIXTURE (non-elevated, disposable folder, real moves/locks/junctions) | `update-release.ps1` rehearsal 20/20 |
| `cp-c/stage1.txt` | REAL (non-elevated build) | Stage 1 on the S7 commit: release digest, file count, 0 links |
| `cp-c/smoke-status.txt` | NATIVE (agent) | The built release loads the publisher entry from the sealed tree and refuses (no deploy record) |

There is no evidence under the wr-publisher identity yet (PENDING_OWNER). Nothing was deployed.
