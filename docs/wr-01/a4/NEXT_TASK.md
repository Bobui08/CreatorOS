# WR-01.A4 persistent checkpoint (update after every milestone)

Prompt: `E:\Downloads\WR-01.A4_FULL_EXECUTION_PROMPT_ULTRA_LEAN.txt` (GO A4 given by owner 2026-12-04). Stop at A4 handoff; no A5.

## Baseline (verified 2026-12-04)
- wr-studio main HEAD `9756c96` (docs) on code `c0bd95c` tree `0de1e926…` (ancestry OK), clean tree, not pushed.
- LumReels `E:\Downloads\lumreels` HEAD `355da733…`, only owner ` M package-lock.json`. READ-ONLY: never edit, never `npm install/audit fix`, never reset.
- Owner `.wr-data/wr.db` schema v3, untouched. A3 adds v4. Never migrate it automatically.

## Plan (S0-S9) and status
1. S0 preflight + CR-A3-01..07 — IN PROGRESS
2. S1 LumReels discovery + native smoke — pending (discovery delegated to read-only subagent)
3. Freeze production contracts (`docs/wr-01/a4/PRODUCTION_CONTRACTS.md`) — pending
4. S2/S3 production workflow on existing queue + agent adapters (live disabled) — pending
5. S4 creative bundle (DEV_AGENT_AUTHORED), assets/voice licenses — pending
6. S5/S6/S8 native 30-60s pilot render, FFprobe/loudness QA, contact sheet, benchmark — pending
7. S7 dashboard/CLI/MCP production views + safe media route — pending
8. S9 final suites (one heavy at a time), fresh-context review, handoff, local commits — pending

## Rules to remember
- Large MP4/audio outside Git: `E:\Downloads\wr-studio-a4-media\` (create; not in repo).
- Report background ETAs to owner in Vietnamese.
- Do not call external agents/APIs; LumReels render must run without `claude -p` (authored structured inputs).

## Next command
(see latest section below)

## S1 discovery facts (subagent, read-only, 2026-12-04)
- No-AI render: `node <LR>/engine/render.mjs <sceneDir> -o <out.mp4> --quality looks|draft|delivery` (LR=E:\Downloads\lumreels). Scene dir may live OUTSIDE LumReels; render writes `lib/` and `.hyperframes/` into the scene dir, temp slots in %TEMP%.
- Scene = `index.html` with `./lib/vendor/gsap.min.js`, `./lib/runtime/scene.js`, `./lib/fonts/fonts.css`, `<div id="root" data-composition-id="main" data-duration data-fps data-width data-height>`, `VideoScene.define({duration,fps,width,height,setup?,render(t)})`; pure function of t; GSAP paused + tl.seek(t). Contract: `<LR>/engine/AUTHORING.md` §2-4, §9. Example: `<LR>/jobs/261201103318-001-3b08/scene/`.
- `scene/audio.json` = `{music:{style,gain,seed}, sfx:[{t,name,gain}], voice:{speaker,engine?,lines:[{t,text,say?}]}}`; music/SFX synthesized in JS (no asset files). Mix: H.264 + AAC 192k 48k, -14 LUFS. Audio trimmed to video.
- TTS: Kokoro-82M Apache-2.0 local; cached voices only `af_heart`, `am_michael` (others would download). edge-tts = automatic NETWORK fallback if Kokoro fails → set `LUMREELS_PYTHON=<LR>\.venv-tts\Scripts\python.exe`, `HF_HUB_OFFLINE=1`; treat any edge-tts use as failure.
- LumReels lintScene is fail-closed (net URLs, Math.random, Date.now, fonts allow-list, restricted patterns). HyperFrames lint NOT fail-closed (LumReels never passes --strict). A0 finding `gsap_timeline_registered_before_async_build` comes from LR `engine/runtime/scene.js:57` (engine-level). Adapter must run HF lint itself and fail on any error except this documented engine finding.
- HyperFrames 0.9.102, chrome-headless-shell in ~/.cache/hyperframes; ffmpeg 8.0 on PATH; Node 24.15; 12 cores, 285 GB free on E:.
- Fonts: 25 OFL families (allow-list AUTHORING §4). GSAP license: check (`<LR>/engine/vendor` or node_modules/gsap). No LR cancel command; adapter kills own process tree.

## Lead progress (2026-12-04)
- Pilot `clipboard-history` scene + audio.json + creative-bundle.json in `tests/production/pilot/clipboard-history/` (DEV_AGENT_AUTHORED).
- `packages/production/src/engine-lumreels.ts` written + `packages/production/test/engine-lumreels.test.ts` (8 pass). Export from index.ts still TODO (after Track B).
- Draft render OK (218 s wall, Kokoro am_michael, -14.2 LUFS, TP -0.3 dBTP -> SFX gains lowered, flash toned down, font-weight inherit).
- Final render via adapter: scratchpad `render-final.ts final-r1 looks` -> `E:\Downloads\wr-studio-a4-media\pilot-01\final-r1\` (receipt.json). Attempt dirs immutable; fresh dir forces fresh Kokoro synthesis (voice cache = <out dir>/audio).
- PILOT DONE: final-r3 PASS (sha256 e1f0d81d…0850, TECH_QA 14/14). r1 FAILED (HF browser check, not reproducible), r2 TECH_QA FAIL (safe zone) -> fixed. Evidence copied to docs/wr-01/a4/evidence/pilot/. Benchmark parallel-2 done (16.3 video-min/h).
- Docs written: AGENT_CANARY_STATUS, LUMREELS_CAPABILITY_AND_LICENSE, CROSS_PLATFORM_CHECKPOINT, A5_DEPENDENCY_NOTES, REVIEW_DISPOSITION (CR-A3 part), PILOT_REPORT, BENCHMARK_AND_CAPACITY.{json,md}.
- Adapter: renderLogOk() added (silent-video fallback = failure); 9 unit tests pass.
- NEXT: integrate Track B -> export engine-lumreels from production index -> final matrix with content hash before/after -> fresh reviewer -> QA_REPORT/TRACEABILITY/TOKEN/HANDOFF/INDEX/SHA256SUMS -> secret scan -> local commits.

## Track B status (subagent, 2026-12-04)
- DONE: migration v5 `production_tables` (requests / stage receipts with one-accepted partial unique index + identity/unaccept triggers / append-only asset receipts); contracts `production.ts` + 6 exported JSON schemas (`schemas:check` green; `Job.schema.json` changed because JOB_KINDS gained `production`); `ProductionService` on `svc.production` (gates, fencing, skip, downstream invalidation, containment, WAITING_AGENT, TECH_QA/CONTENT_QA/REVIEW_READY, release states, disk quota, render lock); per-digest agent ledger (reuses `planner_strategy_calls`); CLI `wr production …`; HTTP routes + safe media route; MCP read-only `production.status` / `production.artifacts.list` (+ FORBIDDEN list); dashboard view "Production (A4)"; tests, e2e spec, stress, mutants M117-M133.
- Contract deviations to review: attempt dir is `attempt-<fence>-<runId>` (fence restarts per run); request has optional `creative {source, bundle, scene?}` and `quality`; ISOLATED_PILOT runs use a system carrier plan `a4-pilot-carrier` (runs.plan_id is NOT NULL); pilot flag + render lock live in `settings`; human playback review is an A1 `receipts` row (kind HUMAN_PLAYBACK_REVIEW).
- Fixes found by stress (also outside A4 code): `packages/core/src/queue.ts` recoverExpired now ends a cancel-requested RUNNING job CANCELLED when its worker dies (was an unclaimable RETRYABLE forever); render-lock attempt refund now happens BEFORE completeJob's budget check; cancel() runs in one IMMEDIATE tx (SUCCEEDED->CANCELLED race); render lock is free when its holder attempt is no longer the live RUNNING attempt.
- Lead integration TODO: `createLumReelsEngine` takes `{root, workDir, python?, expectHead?}` (engine-lumreels.ts). `apps/cli/src/production-cmd.ts` must pass `{ root, workDir: svc.production.mediaRoot, expectHead, python }` and `packages/production/src/index.ts` must drop the placeholder `LumReelsEngineOptions` interface before exporting engine-lumreels (name clash). Prepared versions: `.tmp/runs/index.ts.new`, `.tmp/runs/production-cmd.ts.new` (not applied: a mutation run was hashing packages/apps).
- Engine id `lumreels-native` => artifact label REAL, status label NATIVE (any pin name other than `fake`).
- UPDATE: the two integration edits above are now APPLIED (CLI passes `{root, workDir: svc.production.mediaRoot, expectHead, python}`; placeholder interface removed from production index). Remaining for lead: `export * from './engine-lumreels.ts'` in packages/production/src/index.ts. Mutants M117-M133: 16 KILLED, M130 SURVIVED (equivalent: media-root realpath check is redundant behind the stricter channel-scoped assertContained in productionAbs).
- Lead integration (2026-12-04): export engine-lumreels from production index; voice-provenance gate in RENDER (voiceProvenanceProblem, A4-P19); A4-P20 pins Track B queue fix; FakeEngine pinName/voiceEngine options; mutants M01/M48 search fixed (Track B changes had broken them), new M134-M139.
- PIPELINE PILOT PASS: E:\Downloads\wr-studio-a4-media\pipeline-pilot (isolated data+media), 9/9 stages, NATIVE/REAL master sha 50450400…3088, kokoro, TECH_QA PASS, HUMAN_PLAYBACK_PENDING. Evidence docs/wr-01/a4/evidence/pipeline/pipeline-result.json. Runner: .tmp/a4-pipeline-pilot.ts.
- Fresh-context reviewer launched (read-only). Then: fixes -> final matrix (content hash before/after) -> docs -> commit.
- Mutants M01,M48,M134-M139 all KILLED (M135 test + M139 replacement fixed). A4-P20 removed (duplicate of Track B A4-P05b).
- Docs added: TRACEABILITY (T25-T27 pending), TOKEN_AND_COST_REPORT. Usage at 2026-12-04 ~04:30: 5h 74%, weekly 88%, context 82%.
- REMAINING (in order): (1) reviewer result -> fix -> REVIEW_DISPOSITION/FINAL_RE_REVIEW; (2) final matrix serial: content-hash BEFORE (`node scripts/content-hash.mjs --engine E:/Downloads/lumreels --out docs/wr-01/a4/evidence/content-hash-before.json`), `pnpm verify`, `pnpm test:e2e`, `pnpm test:stress`, `node tests/stress/production-stress.ts`, `pnpm test:a0`, mutants `--only M117..M139 + M01,M48 --no-a0`, content-hash AFTER; (3) QA_REPORT (+ owner upgrade procedure), A4_HANDOFF, evidence INDEX + SHA256SUMS; (4) secret scan; commits (code, then docs); Vietnamese final report; STOP (no A5).
- 2026-12-04 ~05:10: review recheck done (FINAL_RE_REVIEW). Fixed M1 (media route), R2-1 (A2-T02 consent), R2-2 (busy DB refused), R2-5 (--yes flag), the lint no-exec findings (spawnSync) and the M130 test (original bytes behind the junction). New mutants M140-M146 all killed. Pipeline pilot rerun on final code: `pipeline-pilot-2` PASS (evidence/pipeline-2). Final matrix run 1 FAILED at lint (kept in `.tmp/final-matrix-run1-FAILED`). Run 2 is in progress in `.tmp/final-matrix/`.
- REMAINING: matrix run 2 -> copy reports to evidence -> QA_REPORT, TRACEABILITY T25-27, A4_HANDOFF, INDEX + SHA256SUMS -> secret scan -> commits -> Vietnamese report -> STOP.
