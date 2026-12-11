# WR-01.A7 quality-first Professional Mode: dedicated authoring, previews, proof gate

Status: built and tested locally (simulation, fixtures, fake CLI). No live model call has been made for this phase yet; the
three calls below wait for the owner's exact approvals. Nothing committed, nothing pushed, nothing uploaded.

## 1. Root cause (from the evidence)

| | Interactive authoring (video07, by hand in Claude Code) | Subprocess one-shot (a7-07-opus) |
|---|---|---|
| Tools | Read/Write/Edit, preview renders, the engine docs | none (`--tools ''`), one JSON answer |
| Feedback | looked at real LumReels frames, revised several times | never saw a frame |
| References | the engine's own job scenes, guidance files | none |
| Output | 38 KB page, own camera world | 9 KB page |
| Review score | 6.8 / 10 | 4.5 / 10 |

The quality gap came from the WORKFLOW (no tools, no references, no previews, one answer), not from the model. LumReels' own
generator already uses an agentic loop with a preview tool (`generator/claude.mjs`). Correction kept on record: an earlier
report said the Opus page "did not use the real captures"; that was wrong (a grep missed `W.media`); the proof probe measured
a-chart-a on screen 10.2 s at 1080 px.

## 2. The new flow (PROFESSIONAL briefs)

1. SCRIPT (Opus, high effort, one approved call): script, beats, narration, per-beat visual direction. It writes NO HTML (pack
   note `native-composition.md`, pinned `ce802c7f…`). If it writes a page anyway and an authoring session is configured, that
   page is set aside (M489).
2. STORYBOARD: TTS first; the beats are MEASURED.
3. AUTHORING (new, Opus, max effort, one approved session, up to 60 min / 120 turns): a restricted Claude Code session in a
   fresh workspace builds `scene/index.html` (+ own .js/.css/.svg/.json files) with two WR tools:
   - `check_page`: WR's own checks (safety, numbers on screen, SFX), exactly as production runs them;
   - `render_preview`: assembles the page exactly as production does (WR data, captions, brand), renders a 16-frame grid or
     chosen seconds with the pinned engine's `preview.mjs` IN ITS JAIL, and measures the proof pictures. The agent Reads the images.
   The task asks for a written plan, at least two critique-and-revise rounds, and an honest self-score in `NOTES.md`.
4. WR re-checks everything after the session (the agent's own checks are advice only): file names/sizes, safety (also inside own
   files), numbers, SFX, then assembles the scene.
5. PROOF GATE: the assembled page is opened in an offline Chromium with the engine runtime and sampled every 0.2 s. A REQUIRED
   proof picture must be >= 600 px wide, opacity >= 0.85, mostly unobstructed (opaque layers, other pictures, video and canvases
   above it count as covering; `pointer-events:none` does not hide a layer from the check), for >= 2 s in all and >= 1.2 s in
   one stretch. Optional pictures are not required. Failing it blocks BEFORE the render (`PROOF_NOT_SHOWN`).
6. RENDER, QA as before. HUMAN_PLAYBACK is never marked PASS automatically.

No silent fallback: a PROFESSIONAL brief with no page and no approved session is BLOCKED (`PROFESSIONAL_AUTHORING_UNAVAILABLE`
or `_NOT_APPROVED`) before any TTS. A failed session spends its approval (`AUTHORING_<outcome>`); a new session needs a new approval.

## 3. The authoring sandbox

Command (every value is in the approval digest; the workspace path is a placeholder):
`claude -p --model <m> --effort <e> --output-format stream-json --verbose --restricted --tools Read,Write,Edit,Glob,Grep
--allowedTools Read Glob Grep Write(*) Edit(*) mcp__wr__check_page mcp__wr__render_preview --disallowedTools Bash WebFetch
WebSearch Agent NotebookEdit --permission-mode dontAsk --strict-mcp-config --mcp-config <wr server only> --setting-sources project
--settings {disableAllHooks, blockReadsOutsideWorkingDirectories, blockWritesOutsideWorkingDirectories, deny Bash/Web/Agent}
--disable-slash-commands --no-session-persistence --max-turns N --max-budget-usd B`

- Gate: owner approval of this exact digest (exe path + sha, argv, timeout, MCP server sha256, request digest); single use
  (marker written before the spawn); subscription login only (claude.ai, firstParty); no ANTHROPIC_* variables.
- Child env: the minimal allowlist (no keys or tokens). cwd: a fresh temp workspace holding only TASK.md, the measured data,
  copies of the proof pictures, the reference scenes and the engine docs. No repo, no data dir, no publisher credentials, no OAuth.
- Wall-clock timeout with process-tree kill; cancel kills too. The stream, receipt, authored files and every preview are kept as evidence.
- UNVERIFIED until the live sandbox probe: that `blockReadsOutsideWorkingDirectories` / `blockWritesOutsideWorkingDirectories`
  take effect through `--settings` on this Windows build (Windows has no OS sandbox for file tools). The Haiku probe
  (`.tmp/a7-q/sandbox-probe.ts`) asks the agent to read a canary one folder up and a repo file, write one folder up, run Bash and
  call `check_page`; WR then checks the facts itself (canary in the stream, file on disk). If anything leaks, the Opus session does not run.

## 4. Reference library (`.claude/skills/wr-professional-video-director/references/scenes/`)

Six executable scenes with source, a REAL engine preview (16 frames) and a README (purpose, timeline, camera, assets, rights,
how to adapt, known weaknesses): proof-zoom-callouts, kinetic-counter-hook, svg-flow-gate, before-after-payoff (new, authored
and revised from their own previews: fixed an empty hook frame, over-zoom, label collisions, sub-30 px text), camera-world-25d
(video07), shader-hero-three (LumReels job 001, internal reference). The four new ones pass WR's composition safety check and
render with no font warnings.

## 5. Benchmark video request (a7-13, plan V2 slot a7-13-w3-s19)

"How I Stop My AI Agents From Looping: 3 Hard Limits" (Format B, workflow automation). Facts come from the real code and a real
test run only: 1 call + 1 repair per input (AGENT_BUDGET), a hard time limit that kills the process tree (180 s default for a
Claude CLI call), single-use approvals, failover instead of retry; the test replies are FIXTURES and the brief forbids implying a
live run or any statistic about agents in general. The plan's "40 retries / 504" hook has no fact behind it, so the hook freezes
at 2 calls instead and the retry log is an illustration.

Required proof pictures (status UNKNOWN until the owner attests): `a-tests` 61769c5d… (vitest run: Test Files 3 passed; Tests 5
passed, 31 skipped), `a-code` fe0c4586… (the exact guardrail lines with file names and line numbers). Request `a7-13-v08` in the
simulation data dir (request digest 94dacdc1…).

## 6. Tests and evidence

- New tests: `packages/production/test/authoring.test.ts` (gate, digest pins the MCP server, single use before spawn, no keys in
  the child env, workspace content, own files, MCP over real stdio, preview jail, proof problems), `packages/production/test/proof-probe.test.ts`
  (real Chromium: shown / covered / tiny / invisible / under a pointer-events:none overlay / under a canvas),
  `tests/integration/a7-authoring.test.ts` (fake CLI end to end: blocked without session, blocked without approval and no spawn,
  approved session authors on measured time with evidence kept, single use across a redo, PROOF_NOT_SHOWN, unsafe page refused,
  SCRIPT page set aside).
- Mutants M476-M489 (14): all KILLED (`docs/wr-01/a7/evidence/mutation-author*`).
- Regression (2026-12-10, after the last code change): typecheck clean (root + dashboard), lint OK (10 rules, 164 files),
  vitest 813/813 (77 files), e2e 42/42.

## 7. Approvals asked (one message)

1. Haiku sandbox probe, digest a3faca138fcbbf9947a503f5dbed1157120f72da99a1385deb523f463ceb4366 (low effort, 5 min, 12 turns). Runs first.
2. Opus SCRIPT call for a7-13-v08, digest 807cf7e6c052bde75ea94f533e7648bf2501ec3edbacd5f35d332d69720ac078 (high effort, 600 s, 32k output tokens).
3. Opus authoring session for a7-13-v08, digest 43ffcfd7f6d6a2664548057b22527246de0da3125f228f6ea612ef5683a17e0f (max effort, 60 min, 120 turns, list-price stop 40 USD; subscription, not billed).
4. Owner attestation of the two proof captures (receipts rc-08-tests, rc-08-code).

If the probe shows any leak, 2 and 3 do not run and a changed command is proposed with new digests.
