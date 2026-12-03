# WR-01.A4: handoff for owner / ChatGPT review

## Verdict
**A4_CORE = PASS_WITH_LIMITATIONS** (local production core plus one real Short). This is **not** publishing readiness, and
**A5 has not been started**.

| Flag | Value |
|---|---|
| A4_CORE | **PASS_WITH_LIMITATIONS**: T01–T27 (`TRACEABILITY.md`). T18 is PARTIAL by design (human playback pending); macOS NOT_RUN |
| LUMREELS_NATIVE_SMOKE | **PASS**: doctor 6/6, engine pin `355da733…`, native renders on Windows |
| REAL_SHORT_PILOT | **PASS (pending owner playback)**: 36 s narrated 1080×1920 Short, plus the same pilot through the 9-stage WR workflow on the final code |
| AUDIO_RIGHTS | **CLEARED**: Kokoro-82M (Apache-2.0), procedural music/SFX (MIT LumReels), OFL fonts. GSAP "no charge" Standard license: owner attestation still open (LUMREELS_CAPABILITY_AND_LICENSE) |
| TECH_QA | **PASS**: 14/14 checks (pilot), TECH_QA PASS with 0 findings (pipeline) |
| CONTENT_QA | **PASS (dev review, claims sourced)**. The workflow verdict stays `HUMAN_PLAYBACK_REQUIRED` until a review receipt exists |
| HUMAN_PLAYBACK | **PENDING_OWNER** |
| LIVE_PROVIDER_VERIFIED | **NO**: no external model or agent was invoked; the Claude canary awaits approval of an exact command |
| LIVE_FAILOVER_VERIFIED | **NO**: mocked failover only (A4-P13) |
| WINDOWS_VERIFIED / MACOS_VERIFIED | **YES** / **NOT_RUN** |
| REAL_PLAN_READY | **NO**: no plan was created, approved or modified in A4 |
| AUTOMATED_YOUTUBE_READ | **NO** (CR-A3-01 gate kept) |
| REAL_BACKTEST | **NOT_RUN** (no historical dataset; unchanged from A3) |
| CROSS_PROVIDER_SOURCE_REVIEW | **NOT_RUN**: two same-provider passes (Claude subagents). This handoff is the input for the ChatGPT review |
| EXTRA_COST | **$0** (`TOKEN_AND_COST_REPORT.md`) |
| A5_SECURITY_GATE | **HOLD** |
| LIVE_PUBLISHING_READY | **NO** |

## The real MP4s (outside Git)
| | Path | sha256 |
|---|---|---|
| Pilot master (adapter, final-r3) | `E:\Downloads\wr-studio-a4-media\pilot-01\final-r3\clipboard-history-looks.mp4` | `e1f0d81d30453d29d901564ed34a8fbc0394dc6c07660218174475ad00c10850` |
| Same pilot via the WR workflow, final code | `E:\Downloads\wr-studio-a4-media\pipeline-pilot-2\media\ws-main\a4-pilot\_production\pilot-clipboard-history-1\render\attempt-1-prun-f0okfhicg9o6\out\master.mp4` | `9a8a03f26a81a105ed1c0f697ff49fe9f07b22dbb06b0bf9d80299c1e96f6c58` |

"Lost what you copied? Windows clipboard history (Win+V)": 36.0 s, H.264 30 fps, AAC, −14.2 LUFS, true peak −1.2 dBTP,
Kokoro `am_michael` voice, procedural music, 27 SFX, 9 beats, 6 claims sourced to Microsoft Support (PILOT_REPORT).

## Repository and commits
| | |
|---|---|
| Location | `E:\Downloads\wr-studio`, branch `main`. **Local commits only, not pushed.** |
| Baseline (start of A4) | `9756c96a02b34e0b9f53f99596078e1ae978c0bc` (A3 docs handoff) |
| **Final code commit** | `4489cc485e2a311754d774dbaeed286cb1b9fe8e`, tree `1cd533022be698c1cdaed9ea511de9a6faf91783`. It contains the code, tests, docs and evidence. The content hash (`b32f0651…`, 271 files plus the engine pin) was identical before the final matrix, after it, and right before this commit |
| Docs-only commit | The commit that adds this file, `SHA256SUMS` and `evidence/INDEX.md`, kept separate to avoid a self-referential SHA |
| LumReels | Untouched: HEAD `355da733…`, with only the owner's ` M package-lock.json` |
| Owner data `.wr-data` | Untouched and never opened in A4 (stat only). The schema is still v3; upgrading it is the owner's step (QA_REPORT OWNER_UPGRADE_PROCEDURE) |

## Results (final matrix, QA_REPORT)
- `pnpm verify`: **278/278** (28 files), lint OK, schemas in sync, dashboard build OK.
- E2E: **40/40**, desktop and mobile, including Production PR1–PR3.
- A1 stress **3/3**; production stress **3/3**.
- A0 **45/45**.
- A4 mutants **31/32 killed**. The one survivor, M130, is a documented equivalent mutant.
- Failed attempts are disclosed: matrix run 1 failed at lint, and the mutation baseline hit an A1 R-09 timing flake.

## What A4 adds
- **Workflow:** a 9-stage production workflow (PREPARE → SCRIPT → STORYBOARD → ASSETS → VALIDATE → RENDER → TECH_QA →
  CONTENT_QA → REVIEW_READY).
  - Built on the A1 queue: leases, fencing, one accepted receipt per stage, downstream invalidation, a disk quota and a
    single heavy-render lock.
  - Schema: `PRODUCTION_CONTRACTS.md`.
- **LumReels adapter** (REUSE; no renderer was built):
  - doctor and pin;
  - a scene file allowlist;
  - restricted LumReels lint plus HyperFrames lint, with an integrity check and exactly one documented engine waiver;
  - `LUMREELS_JAIL` and an offline environment allowlist;
  - abort that kills the process tree;
  - a Kokoro-only voice gate;
  - ffprobe, full decode, black/freeze/silence detection and EBU R128 measurement.
- **CR-A3-01..07 dispositions** are in `REVIEW_DISPOSITION.md`:
  - rights receipts and a demo receipt;
  - migration v5, rehearsed only on copies;
  - the identity split;
  - content-hash proof that the suites ran on this source.
- **Safety:**
  - Older databases are refused (`SCHEMA_UPGRADE_REQUIRED`) and upgraded only by `wr db upgrade --yes`, which writes a
    backup first and refuses while the DB is in use.
  - The media route serves only the accepted master and hashes exactly the bytes it sends.
- **Interfaces:**
  - CLI `wr production …` and `wr db upgrade`.
  - HTTP routes and a read-only MCP surface.
  - The dashboard "Production (A4)" view.
- **Capacity:** about 2.5–3 min wall time per 36 s Short at `looks` quality. Two renders in parallel at draft quality
  give about 16 video-min/h (`BENCHMARK_AND_CAPACITY`).

## Independent review
There were two fresh-context, read-only passes (`FINAL_RE_REVIEW.md`). The Critical and Important findings were all
fixed, and each fix has a killed mutant. M2–M5, R2-3 and R2-4 are accepted limitations, listed in
`A5_DEPENDENCY_NOTES.md` §9.

## Owner actions (small list)
1. Watch the MP4 end to end with audio on, and then record HUMAN_PLAYBACK (pass/fail with notes).
2. Attest (or refuse) the GSAP Standard "no charge" license for this use.
3. If and when you want to use the new version on your real data: follow OWNER_UPGRADE_PROCEDURE (`wr db upgrade`, then
   `--yes`).
4. Approve the exact Claude canary command (AGENT_CANARY_STATUS) if you want LIVE agent verification. Not required for
   A4.
5. Review this handoff (ChatGPT). A5 starts only on a separate owner GO.

## How to run (Windows, repo root)
`pnpm install --frozen-lockfile`, then `pnpm verify`. For a native render, see
`docs/wr-01/a4/evidence/pipeline-2/a4-pipeline-pilot.ts`. Python packages stay in LumReels `.venv-tts`.
