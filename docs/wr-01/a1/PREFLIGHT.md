# WR-01.A1 — PREFLIGHT (S0 / A1.PRE)

Date: 2026-12-03 (Asia/Ho_Chi_Minh). Author: Claude Code (Opus) session acting as A1 lead. All facts below were observed on this host; nothing is copied from the A0 report without re-checking.

## Host and toolchain (observed)
| Item | Value |
|---|---|
| OS | Windows 11 Home, 10.0.26340, x64 |
| Node | v24.15.0 (`.nvmrc` 24.15.0; `engines` `>=24.11.0 <25`) |
| pnpm | 10.17.1 (`packageManager` pinned) |
| Free disk (E:) | ~285 GB at S0 |
| Free RAM | ~8 GB at S0 (stress/mutation parallelism bounded accordingly) |
| Browser for E2E | Microsoft Edge (installed), driven by Playwright `channel: 'msedge'` — no browser download |
| macOS host | not available → every macOS item is NOT_RUN |

## Repository baseline
| Item | Value |
|---|---|
| Workspace | `E:\Downloads\wr-studio` (D-01 retained) |
| Branch | `main` (no other branches created) |
| A0 commits | `cf3ce1fcc5b3719de60cda780cdbcccf14778a73` (A0), `6731867e90ab609e93f5d33898d8426fb7997941` (`.gitattributes -text` so hash-pinned evidence keeps exact bytes) |
| A1 baseline HEAD / tree | `6731867e90ab609e93f5d33898d8426fb7997941` / `31bc1543ee1fd376e54f11ae9a95cd9e66b1e4dc` |
| Remote | `origin` exists. It was created and pushed **before A1** on an explicit owner instruction (the A0 commits only). A1 performs **no push** (A1 prompt §0). |

## A0 integrity checks
| Check | Command | Result |
|---|---|---|
| A0 manifest | `sha256sum -c docs/wr-01/a0/SHA256SUMS` (repo root) | 55/56 OK. The one mismatch is `.gitignore`, which A1 deliberately extended (gitignore audit, step 4: `.tmp/`, `.wr-data/`, `*.db*`, `*.key`, `apps/dashboard/dist/`, Playwright outputs, `.env*`). Historical A0 files are byte-identical. |
| A0 tests rerun | `cd spikes && node --test router/router.test.ts queue/queue.test.ts e2e/e2e.test.ts` (evidence writing disabled) | 45/45 pass, exit 0, 51 s → `evidence/s0/a0_spike_tests_rerun.log` |
| A0 mutation rerun | `node spikes/mutation/run-mutations.mjs` in isolation | 21/21 KILLED, exit 0, 342 s → `evidence/s0/a0_mutation_rerun.json` (+ `.meta.txt`, `.stderr.txt`) |
| Post-fix A0 re-review | fresh-context same-vendor subagent | `A0_POSTFIX_REREVIEW.md` (verdict GO_A1_CORE_ONLY with conditions; N-01..N-06) |

## LumReels (read-only)
`E:\Downloads\lumreels` HEAD `355da7331bab9d9f02ae70cec415de9a3de0766d`; `git status --porcelain` = ` M package-lock.json` (owner's pre-existing edit). A1 never writes, installs into, resets or updates LumReels. The same check is repeated at S7 (A1-T26).

## Agent CLI discovery (read-only, no model calls)
| Provider | Observation | A1 status |
|---|---|---|
| Claude Code CLI | `~/.local/bin/claude.exe` (2.1.333 at A0) | S1 canary **NOT_RUN** (no owner consent for a live call) |
| Antigravity `agy` | `~/.gemini/bin/agy.exe` (not on PATH) | S2 canary **NOT_RUN** |
| Codex CLI | not on PATH | **NOT_INSTALLED** (no install attempted) |
Runtime live adapters stay `DISABLED` (`DisabledLiveAdapter`); all routing in A1 uses the deterministic fixture provider.

## Dependency decision
D-02 asked for better-sqlite3. 13.2.0 has no prebuilt binary for this Node/Windows pair and building it needs a global Visual Studio toolchain (not authorized). Per D-02's fallback, storage uses built-in `node:sqlite` behind the `Db` interface — see ADR-A1-01 in `ADR_ADDENDUM.md`. Only one driver is implemented.

## Gaps recorded at S0
- macOS: NOT_RUN (no host).
- Live provider canaries S1/S2: NOT_RUN (no consent). Codex: NOT_INSTALLED.
- Real platform APIs, OAuth, Composio: out of A1 scope (simulation only).
