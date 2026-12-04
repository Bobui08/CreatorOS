# WR-01.A4.R1 persistent checkpoint (update after every milestone)

Prompt: `E:\Downloads\WR-01.A4.R1_FULL_EXECUTION_PROMPT_FOCUSED.txt` (owner GO 2026-12-04). Stop at the R1 handoff. No A5.

## Baseline (S0, verified 2026-12-04)
- wr-studio HEAD `4b122fab3b09ce94770f575dfad649ca171586f6` (docs) on A4 code `4489cc48…`. Tree `e5a039e8…`.
  Only untracked item: `docs/wr-01/a4-review/` (ChatGPT A4 review record). Not pushed.
- LumReels `E:\Downloads\lumreels` HEAD `355da7331bab9d9f02ae70cec415de9a3de0766d`, only the owner's ` M package-lock.json`.
  READ-ONLY.
- Owner `.wr-data` is schema v3, untouched. Never open it for writes or migrate it; use isolated copies.
- Node 24.15.0. Free RAM about 7.4 GB at start (threshold 6 GB). Free disk on E: about 284 GB.
- V1 references (preserve):
  - pilot `E:\Downloads\wr-studio-a4-media\pilot-01\final-r3\clipboard-history-looks.mp4` sha `e1f0d81d…0850`;
  - workflow master sha `9a8a03f2…6c58` (pipeline-pilot-2).
  - All R1 media goes in `E:\Downloads\wr-studio-a4-media\r1\` (new dirs only).

## Canary
- The owner ran the A4 canary command by hand at 09:29 (cwd lumreels).
  - Result: `error_max_budget_usd`, no result text, 38 output tokens.
  - 213,291 cache-creation tokens (the default system prompt plus CLAUDE.md, skills and plugins).
  - List price $0.21. The login is a subscription with usage credits disabled.
  - Receipt: `evidence/canary/owner_run_2026-12-04T0929_receipt.json`.
- Learned:
  - `--max-budget-usd` is checked only after the call.
  - `--bare` needs an API key, so it is not allowed.
  - Use `--system-prompt` (replaces the default prompt) plus `--disable-slash-commands`, from an empty temp cwd.
- Any R1 live call needs a NEW exact-command approval (AGENT_CANARY_STATUS.md).

## CR-A4 map → track
| CR | Track | Target |
|---|---|---|
| 01 | Lead (S2) | discovery + canary approval package; LIVE flags honest |
| 02 | A | python TTS guard (audit hook: no non-loopback socket, edge_tts import blocked, HF offline) + WR fail-closed + native failure-path test |
| 03 | A | sealed per-attempt scene snapshot + manifest rehash right before render |
| 04 | A | append-only revoke/supersede receipts, rights re-evaluated before render / review-ready |
| 05 | A | persisted render ownership (attempt, host, pid + start time, lease/fence), startup reconcile, verified-tree kill |
| 06 | B | same-quality serial vs parallel benchmark (or honest NOT_RUN) |
| 07 | Lead | final 9-stage workflow on final code |
| 08 | B | Pilot V2 creative bundle + editorial rubric |
| 09 | B | "Clear all" claim fixed (pinned items stay) |
| 10 | A | R-09 deterministic regression |

## Progress
- S0 done. Tracks A and B launched as subagents.

## Lead S2 progress
- Discovery (no model invoked):
  - Claude Code 2.1.333 at `~/.local/bin/claude.exe`. `claude auth status`: claude.ai, firstParty, subscription team; usage credits disabled.
  - Antigravity IDE 1.107.0: `chat` opens the GUI only, and the `agy` extension is IDE-internal. There is no headless or ACP CLI, so NOT_SUITABLE_HEADLESS.
  - Codex CLI is not on PATH (`~/.codex` exists; not opened, not installed). Gemini CLI exists (out of scope).
- New `packages/production/src/agent-claude-cli.ts`, `ClaudeCliCreativeAgent` (LIVE): the gates are pure and re-checked in `invoke`, and the approval is single use.
  - Its tests are in `packages/production/test/agent-claude-cli.test.ts` (4/4 pass, fake CLI through node).
- TODO (after Track A):
  - wire LIVE into `production-service.agentScript`: only with an approval; LIVE gets no repair call;
  - write `scripts/r1-claude-canary.ts` (dry-run prints the exact command and digest; `--approve` dispatches once through the ledger on an isolated data dir);
  - build the brief from the Track B verified facts.

## Track A (production hardening) — checkpoint
- Plan: CR-02 pyguard (packages/production/assets/pyguard/sitecustomize.py + engine-lumreels preflight/marker/denials + qa.offlineGuardProblem);
  CR-03 sealed scene manifest (VALIDATE records manifest; RENDER copies STORYBOARD scene, compares, re-checks after; TECH_QA probes a verified copy;
  REVIEW_READY re-hashes master vs TECH_QA sha); CR-04 rights events in existing append-only `receipts` table (kind ASSET_RIGHTS_EVENT, no migration);
  CR-05 render ownership in the render-lock settings row (+ child pid/start time via EngineAdapter onSpawn) + reconcileOrphanRenders();
  CR-10 runWorker injectable now/sleep, exact-count deterministic test. New mutants from M147. New tests: tests/integration/production-r1.test.ts,
  packages/production/test/pyguard.test.ts.
- Status: in progress (started).

## Track B progress (Pilot V2 + CR-A4-06/08/09)
- Facts re-checked 2026-12-04 on Microsoft Support "Using the clipboard" + "Keyboard shortcuts in Windows". Clear all fixed (CR-A4-09):
  clearing removes everything except pinned items; history is off by default; limit 25 entries.
- V2 inputs: `tests/production/pilot/clipboard-history-v2/{creative-bundle.json, provenance.json, scene/index.html, scene/audio.json}`.
  Bundle is valid against `CreativeBundleSchema` (12 beats, 36 s). Lint: LumReels lintScene 0 errors. HyperFrames reports only the A4-waived engine finding.
- Attempts are kept under `E:\Downloads\wr-studio-a4-media\r1\pilot-v2\`:
  - `p1-preview`: preview frames only.
  - `final-r1`: looks render. Technical QA passed, but on review there was a right-column overlap and transition clutter, so it is kept as the superseded attempt.
  - `final-r2`: one targeted revision.
- Track A progress (checkpoint 2): CR-02/03/04/05/10 implemented + tests green (tests/integration/production-r1.test.ts 16,
  packages/production/test/pyguard.test.ts 6 incl. 3 NATIVE .venv-tts, review-fixes R-09 deterministic). Mutants M147..M166 added,
  M52 search updated. Lint OK. Pending: targeted mutation run (blocked while lead's untracked agent-claude-cli.ts fails tsc:
  harness typecheck gate would mark every mutant INVALID), evidence/trackA_summary.md.
- final-r2 failed TP (-0.58 dBTP: AAC overshoot over a -1.46 dBTP mix.wav). FINAL is `final-r2a`: the r2 video stream copied with r2's mix.wav re-encoded at -0.6 dB.
  sha `f0385e12daf4bf5c2870a6c50e0fd247e800b6a43c0a842d47c1bb37dd955f95`, -14.7 LUFS / -1.6 dBTP, 36.0 s, 1080 frames.
  Decode is clean, with no black, freeze or silence. Report: `docs/wr-01/a4-r1/PILOT_V2_REPORT.md`. HUMAN_PLAYBACK = PENDING_OWNER; demo = illustration.
- CR-A4-06: serial runs took 155.7 s and 226.4 s (warm cache, concurrent Track A load). Parallel = NOT_RUN: the RAM guard projected about 3 GB free, under the 6 GB floor.
  Details in `evidence/benchmark_r1.json`.
- For the Lead (CR-A4-07): a native workflow run of V2 will likely fail TECH_QA TP (≈ -0.6 dBTP) unless WR adds a post-encode true-peak margin.

## Lead: after Track B (2026-12-04)
- Track B delivered V2: `r1\pilot-v2\final-r2a\clipboard-history-v2-looks.mp4`, sha `f0385e12…5f95`, 36 s, −14.7 LUFS, −1.6 dBTP.
  - Its audio was re-encoded by hand: the native r2 render was −0.58 dBTP, because AAC adds about +0.9 dB over the −1.5 dBTP that LumReels targets in `mix.wav`.
- TODO lead (after Track A, in `engine-lumreels.ts`): a receipted post-render step `audioTruePeakRemaster`.
  - Trigger: master TP > −1.0. Action: re-encode the engine `mix.wav` with a measured negative gain to reach TP ≤ −1.2; stream-copy the video and check the video-stream hash is equal.
  - Loudness must stay within −14 ±1. The receipt records the before/after sha.
  - Then run the CR-A4-07 native 9-stage workflow on V2 inputs in isolated data.

### Track A: final status
- Done:
  - CR-A4-02/03/04/05/10 are implemented.
  - Mutants M147..M166 are all KILLED.
  - Re-runs of M01, M48, M52 and M117..M146: all KILLED except M130, the A4 documented equivalent.
  - lint OK; targeted vitest green.
  - tsc is clean apart from the lead's `agent-claude-cli.ts(225,14)`.
- Details: `docs/wr-01/a4-r1/evidence/trackA_summary.md`.
- Lead to-do:
  - Fix `agent-claude-cli.ts` tsc.
  - Commit the Track A files.
  - Requests from the A4 era need `redo VALIDATE` and `redo TECH_QA`, because their older receipts lack sceneManifestDigest and masterSha256.

## Lead checkpoint 2026-12-04 ~10:50
- DONE: mutants M167-M173 all KILLED (M172 needed a new test + check order: video-hash check now before the encode-exit check). Runs: .tmp/r1-mut-lead, .tmp/r1-mut-lead2.
- DONE: scripts/r1-claude-canary.ts (dry run default; --approve <digest> --note --out). Approval digest 70887e2e8bf449a2a30902a207258009ef8432c0ffc8e33651400bf993d66191 (sonnet-5-5, brief 2,349 chars). Plan/brief in evidence/canary/. NOT dispatched.
- DONE: AGENT_CANARY_STATUS.md.
- RUNNING: native 9-stage V2 run, driver evidence/pipeline-v2/r1-pipeline-v2.ts -> E:/Downloads/wr-studio-a4-media/r1/pipeline-v2 (log .tmp/r1-pipeline-v2.log). If the dir exists the run already happened: read pipeline-result.json, never rerun into it.
- NEXT: S5 acceptance (content-hash, pnpm verify, test:e2e, test:a0, stress, mutation set), reviewer, docs, secret scan, commit.
- ~11:05 reviewer (fresh subagent) found P0 (approval reusable across processes), P1 (LIVE retry across runs), P1 (user settings/hooks), P2s. FIXED: persistent wx consumed marker, ledger skip for LIVE, --setting-sources project + disableAllHooks, exe path+sha in digest, abort-before-consume, receipt on post-consume failure, re-master mix match + rename rollback, worker start time, backdated rights, Date.parse. New tests + mutants M174-M177; M167-M177 11/11 KILLED (.tmp/r1-mut-lead5). New canary digest 7733a301...202f.
- RUNNING: final-code native run -> r1/pipeline-v2b (log .tmp/r1-pipeline-v2b.log). pipeline-v2 = pre-review run (kept as history).

## FINAL (2026-12-04 ~12:00): A4_R1_READY_WITH_LIMITATIONS, committed locally, not pushed
- Native final-code run r1/pipeline-v2b PASS 9/9, master sha 59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68 (-14.1 LUFS, -1.2 dBTP, Kokoro, guard ENFORCED, re-master NOT_NEEDED).
- Acceptance: verify 312/312 (re-run on final content), E2E 40/40, A0 45/45, stress 3/3, prod stress 3/3, content hash final 5658070d...9d9e; final mutation 64 run, 63 KILLED, M130 equivalent.
- Waiting on owner: (1) human playback of the MP4; (2) optional canary approval of digest 7733a3016f6af1ee4ee8269f90ffa0ba474d6d5d15bff5fd1194dc656e59202f (owner runs it in a normal PowerShell). Do NOT start A5.
- If resuming after an approved canary: run `node scripts/r1-claude-canary.ts` (dry run, check digest) then the --approve command from AGENT_CANARY_STATUS §3; record canary_receipt.json under evidence/canary/ (sanitize paths), update T09 and LIVE_* flags.

## Post-commit 2026-12-04 ~12:20 (after 184927a)
- Owner ran canary 1 (digest 7733a301..., note "ok đồng ý"): CLI exit 1 in 3 s, no envelope, no model call/cost. Cause: zod JSON Schema draft 2020-12 `$schema` rejected by the CLI validator (diagnosed by running the exact argv with an empty HOME = no credentials, cost 0). Marker consumed.
- Fixed: schema target draft-7; receipt stderrTail; zero-cost argv preflight in dry run (and --approve refuses if it fails or --out already has a receipt). Canary 2 digest 1db28dced5ddd7ff5fab85c35c4458e626ecc4b4ca4f63fba21351a07d3c769c awaits a NEW owner approval, --out ...\r1\canary2.
- Recorded ChatGPT R1 review: docs/wr-01/a4-r1-review/CHATGPT_A4_R1_REVIEW_RECORD.md (ENGINEERING ACCEPTED; ChatGPT reviewed the standalone MP4 f0385e12..., not the workflow master 59254f06...; HUMAN_PLAYBACK still PENDING_OWNER).
