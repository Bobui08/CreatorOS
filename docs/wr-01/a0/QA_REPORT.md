# WR-01 A0 — QA Report

Host: Windows 11 10.0.26340 x64, Node v24.15.0. All results below are from this host only. **macOS: NOT_RUN** (no host available).
Fixture results and native/live results are reported separately. No live provider or platform result exists in A0.

## 1. Test runs (exact)
| Suite | Command | Result | Evidence |
|---|---|---|---|
| Spike unit/contract/integration | `node --test router/router.test.ts queue/queue.test.ts e2e/e2e.test.ts` (in `spikes/`, `WR_WRITE_EVIDENCE=1`) | **45 tests, 45 pass, 0 fail, exit 0** (router 30, queue 8, e2e 7) | `evidence/logs/spike_tests.log`, `evidence/e2e_fixture_run.json` |
| Guard mutation | `node mutation/run-mutations.mjs` | **21 mutants, 21 KILLED, 0 SURVIVED** | `evidence/logs/mutation_results.json` |
| Independent reviewer re-run (before fixes) | same spike command | 40/40 pass, exit 0 | `INDEPENDENT_REVIEW.md` |

Simulated claims: Q-01 drives 60 jobs across 6 concurrent OS processes, exceeding the A0 target of 30. Further claims run in Q-02/03/07 and in the router attempts. Every claim is fixture-level.

### Mutation history (honest record)
- Run 1 (14 mutants): 12 killed, **2 survived**. (a) Removing `/T` from the Windows tree kill survived, because libuv places a Node child's own children in a kill-on-close job object, so the grandchild died regardless. The test was made discriminating with a detached grandchild, which leaves the job like a non-Node CLI would. (b) Removing the UNIQUE receipt key survived because fencing alone prevented duplicates. Direct test Q-04b added.
- Run 2: the leaked grandchild from the surviving mutant crashed temp cleanup. The script now kills exactly those processes and tolerates cleanup errors.
- Run 3 (14): 14/14 killed.
- Run 4 (21, after review fixes): 21/21 killed. No leaked processes and no `%TEMP%\wr-mut-*` dirs left (checked).

## 2. Native local render (NATIVE_LOCAL_VERIFIED — Windows)
| Probe | Engine call | Exit | Wall (engine) | ffprobe | Decode errors | SHA-256 |
|---|---|---|---|---|---|---|
| 9:16 synthetic 5 s | `node <lumreels>/engine/render.mjs scene-9x16 -o out-9x16.mp4 --quality draft` | 0 | 72.2 s | h264 1080×1920 30/1, 150 frames, 5.000 s, yuv420p, 127,026 B, no audio stream (silent by design) | 0 | `65bf1c24…cadc0` |
| 16:9 synthetic 3 s | same with `scene-16x9` | 0 | 34.1 s | h264 1920×1080 30/1, 90 frames, 3.000 s | 0 | `eb6e3233…7969c` |
- No AI, network, TTS or paid service was used. Scenes are hand-written HTML (`spikes/render-probe/scene-*/index.html`). A visual frame check at t=2.5 s shows the title, subtitle and progress bar as expected.
- **Finding (P2, A4):** HyperFrames lint reports 1 error, `gsap_timeline_registered_before_async_build`. It originates in the LumReels runtime (`engine/runtime/scene.js` sets `window.__timelines.main` before `document.fonts.ready`), not in our scene. The owner's own LumReels production job logs show the same lint error. It matters only when a scene is used as a sub-composition. A4: run with `--strict` and report upstream or work around it.
- Not covered: audio mix, TTS, `looks`/`delivery` quality, long-form, macOS render.

## 3. What the fixture tests prove (and do not)
| Area | Proven (fixture) | Not proven |
|---|---|---|
| Router | Claude→Antigravity→Codex failover; all exhausted → WAITING_AGENT; AUTH circuit; bounded transient retry and repair; refusal/permission → WAITING_HUMAN, **sticky across calls**; UNKNOWN → BLOCKED; $0 billing gate; role capability first; cross-channel identity; traversal/**junction** containment; agent "QA PASS" claim ignored; fenced adoption; per-attempt dirs vs a late writer; durable attempt budget; resume from neutral checkpoint; tamper detection; Windows process-tree kill | real CLI output parsing; real quota/auth signals; macOS kill; hang after kill (F-16) |
| Queue | WAL + `BEGIN IMMEDIATE`: 6 processes / 60 jobs, 0 duplicate receipts; lease expiry + fence; append-only receipts; unique publish identity; channel FK and scope; durable retry bound | external duplicate prevention (needs intent check + reconcile); network/sync disks |
| Publish | gate negatives (wrong account/channel, window, QA FAIL/UNKNOWN, plan revision, agent actor, tamper, rights, frequency, claim type); partial failure retries only the failed platform; ambiguous timeout → RECONCILE_REQUIRED with a held retry; reconcile against a **duplicating** fake; emergency stop lists remote schedules that still go live; unsupported native schedule → BLOCKED | any real platform behavior; whether a marker can be embedded and searched (hypothesis) |
| Time | NY winter/summer offsets; spring-forward gap → NONEXISTENT; fall-back → AMBIGUOUS (earliest, flagged); HCM/UTC display; year boundary; missed-grace → MISSED_SCHEDULE; no catch-up flood; pause | host clock change / OS sleep (A7) |

## 4. Safety checks (G5)
- No remote write, upload, schedule, OAuth grant, account connection, model call (`claude -p`/`agy -p`/`codex exec`), paid call, install, global config change or scheduler activation. Research made public read-only fetches only.
- LumReels repo: `git status` is unchanged from before A0 (only the owner's pre-existing `package-lock.json` modification). The render read LumReels code in place and wrote outputs only inside `wr-studio`.
- Secrets: none read or printed. One preflight command printed LumReels `.env` lines through a redaction filter. The file holds only two paths (Git Bash path and venv Python path), with no keys. Noted for transparency.
- Personal data: HyperFrames writes `.hyperframes/video-state.json` containing the Windows user path. It is now git-ignored (F-15). The evidence docs use `~` for home paths.
- `git fetch --dry-run` was run once against the LumReels upstream (read-only; no refs updated).

## 5. Findings status (from INDEPENDENT_REVIEW.md)
| ID | Sev | Status |
|---|---|---|
| F-01 sticky refusal | P1 | **FIXED in spike** + test C2-27 + mutant |
| F-02 late output | P1 | **FIXED in spike** (per-attempt dirs) + test C2-28 + mutant; A1: make superseded dirs read-only |
| F-03 durable attempt bound | P1 | **FIXED in spike** (router + queue `max_attempts`) + C2-29, Q-07 + 2 mutants |
| F-04 reconcile hypothesis | P1 | **FIXED (fake now duplicates; docs label it a hypothesis)**; proof deferred to A5 |
| F-05 duplicate wording | P1 | **FIXED (docs)**; A1 intent-check + heartbeat |
| F-06 junction | P2 | FIXED + C2-30 (real junction) + mutant |
| F-07 Q-03 naming | P2 | renamed; true barrier test → A1 |
| F-08 QA fixture / lint | P2 | documented (§2, e2e trace `qa` field) |
| F-09 approval boundary | P2 | documented; A1 requirement |
| F-10 Composio YouTube status tool | P2 | matrix + JSON corrected |
| F-11..13, F-16..18 | P2 | carried into A1_IMPLEMENTATION_PLAN |
| F-14 evidence overwritten by tests | P2 | FIXED (`WR_WRITE_EVIDENCE` gate); stray `%TEMP%\docs` removed |
| F-15 username in untracked file | P2 | FIXED (.gitignore) |
| F-19 mutants for new guards | P2 | FIXED (7 new mutants) |
The reviewer has **not** re-reviewed these fixes. Post-fix verification is by the author only (45/45 tests, 21/21 mutants).

## 6. Performance (single host, indicative)
Render: 9:16 at 5 s took 72 s and 16:9 at 3 s took 34 s, draft quality, silent, on an i5-11400H with GTX 1650 (GPU use not measured). That is about 14× real time for 9:16 draft. Real content at `looks` quality with audio will take longer, so measure in A4 before proposing cadence. The test suite takes about 15 s. Full mutation run takes about 6 min.
