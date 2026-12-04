# WR-01.A4.R1 Track A: production hardening summary

Scope: CR-A4-02, 03, 04, 05 and 10. LumReels was used read-only. The owner DB (`.wr-data`) was not touched. No schema migration was added (the schema stays v5; the owner DB stays v3). No network, model or agent calls were made.

## CR-A4-02 Offline TTS guard (P1). OFFLINE_TTS_GUARD = ENFORCED (Python scope)

**Design**
- A WR-owned `packages/production/assets/pyguard/sitecustomize.py` is prepended through `PYTHONPATH` to every LumReels render child. It does three things:
  - It installs `sys.addaudithook`. Any `socket.connect`, `sendto`, `sendmsg`, `getaddrinfo` or `gethostbyname*`/`getnameinfo` call to a non-loopback target raises `PermissionError` before the operation runs (no DNS lookup, no packet). Each denial is appended to `<attempt>/pyguard/render/denied.log`.
  - A `sys.meta_path` finder refuses `edge_tts` and `gtts`. This makes `find_spec('edge_tts')` raise, so LumReels' `hasPyModule('edge_tts')` returns false, and `python -m edge_tts` fails.
  - It forces `HF_*_OFFLINE`. This is hygiene only; the audit hook is the enforcement.
- Every process that loads the guard writes a line to `loaded.log`.
- `engine-lumreels.render()` runs in this order:
  1. When the scene has an `audio.json`, it first runs a self-test in the configured Python. The edge_tts import must be refused and a TEST-NET connect denied, with both denials recorded. If not, the render returns BLOCKED and the engine is never started.
  2. It renders with the guard env.
  3. It computes the verdict with `offlineGuardVerdict`: any denial, or a voiced render with no guarded Python process, gives BLOCKED.
- The service RENDER gate (`qa.offlineGuardProblem`) maps the verdict:
  - A denied attempt is RETRYABLE (Kokoro may succeed on retry; bounded by the job's maxAttempts).
  - A missing, not-loaded or self-test-failed guard is BLOCKED.
  - A voiced native render needs an ENFORCED report.
  - FIXTURE engines are exempt.
- No master is ever accepted in these cases.

**Node-side network TTS check:** none exists. `engine/audio/*.mjs` has no fetch/http/net/WebSocket. edge-tts runs only as `python -m edge_tts` with LUMREELS_PYTHON and an inherited env (`voice.mjs:191`). So no LumReels edit was needed, and BLOCKED was not required.

**Native evidence** (`packages/production/test/pyguard.test.ts`, real `.venv-tts` Python 3.12.7, read-only):
- With the guard loaded:
  - the edge_tts import is blocked;
  - a raw connect to 192.0.2.1:443 is denied;
  - `getaddrinfo('speech.platform.bing.com')` is denied;
  - loopback is allowed;
  - the real edge_tts module, with the import block removed, is still denied by the hook, and its output stays 0 bytes;
  - all denials are recorded.
- An adapter render through the REAL LumReels `prefs.mjs`/`voice.mjs`, with Kokoro (a) unavailable or (b) failing at runtime:
  - LumReels' own fallback chooses edge-tts, and the guard refuses it at import;
  - there was no socket attempt at all;
  - `rr.ok=false`, guard BLOCKED, and the gate result is RETRYABLE, with no master.
- Happy path, run by hand: `tts_kokoro.py` under the guard synthesized one line in about 26 s with zero denials (`loaded.log` only). So the guard does not break local Kokoro.

**Residual:**
- Trust is same-OS-user.
- Only Python-level sockets are covered. Native code calling WinSock directly, or a Python started with `-I`/`-E`/`-S`, is not covered. WR verifies the loaded marker only for voiced renders.
- Chromium/HyperFrames egress is out of this scope; LumReels' jail/CSP covers it.
- If a future Kokoro/misaki needs a download, the render now fails closed instead of reaching the network.

## CR-A4-03 Sealed scene snapshot and master hash binding

**VALIDATE:**
- It copies the STORYBOARD scene and requires its `treeManifest` (path, bytes, sha256; links rejected) to equal the STORYBOARD artifact hashes.
- It accepts `scene-manifest.json` as an artifact and records `sceneManifestDigest` in the receipt.

**RENDER:**
- It copies the STORYBOARD-registered scene into `<attempt>/scene` (the sealed per-attempt copy) and hashes it.
- It compares the copy with the VALIDATE manifest, whose file hash is re-verified, and with the STORYBOARD hashes. Changed, added or missing files, links/junctions and path escapes all give BLOCKED.
- It renders only from this copy and writes `sealed-manifest.json`.
- After the render it re-checks the authored files. Only engine-managed `lib/` and `.hyperframes/` may be added.

**TECH_QA (R2-4):**
- It probes a copy of the master, written from the bytes `mediaFile` verified. The copy is re-hashed after the probe.
- It records `masterSha256`.

**REVIEW_READY:** the master bytes must still equal the hash TECH_QA recorded, and that hash must equal the artifact sha. Anything else is BLOCKED `MASTER_HASH_MISMATCH`.

**Residual:** a same-user process could modify the sealed copy mid-render and restore it before the post-render check. That gap is not closed.

## CR-A4-04 Rights revocation (P1). No migration

**Design**
- Owner-only `recordRightsEvent` adds REVOKE, SUPERSEDE (to a same-kind replacement) or EXPIRE events, each with an `effectiveAt`.
- Events are rows of kind `ASSET_RIGHTS_EVENT` in the existing append-only `receipts` table, whose triggers refuse UPDATE and DELETE. Original asset receipts are never changed.
- `effectiveRights(at)` applies only the events already effective and follows supersession chains (cycle/depth guarded).
- `rightsProblems` blocks a used receipt in these cases:
  - it is REVOKED, EXPIRED or SUPERSEDE_INVALID;
  - its kind is scene-bound (MUSIC/SFX/FONT/IMAGE/FOOTAGE/DEMO_CAPTURE) with `fileSha256` set, and no sealed scene file has that hash.
- Rights are re-evaluated before RENDER, before REVIEW_READY and in `release()`.
- `release()` also flags a stale approval in two cases:
  - the review is bound to other master bytes;
  - the rights of a used receipt changed after the review was recorded.
  A stale approval counts as no approval.
- The effective rights are part of the ASSETS input digest. A restart therefore re-runs ASSETS and invalidates downstream receipts; they are kept with an `invalidated_reason`, not deleted.
- New CLI commands: `wr production rights event|list` and `wr production render-lock [clear --yes]`.
- UNKNOWN/RESTRICTED stay release-pending (A4 semantics) and do not block a render.

**Tests:**
- revoked voice, music, font and footage;
- revoke after RELEASE_READY gives a stale approval, history kept, and the restart blocked;
- future and past expiry;
- a changed asset hash, a same-bytes supersession and a cross-kind supersession that is refused;
- render success with no publish intent;
- owner-only access, validation and append-only behaviour.

## CR-A4-05 Orphan renders

**Ownership:**
- The render-lock settings row now carries `owner {attemptId, host, workerPid, fence, state, proc}`. It is written before spawn, in the lock transaction.
- The engine pid is written in the same tick as `spawn()` (through the new optional `onSpawn` in the EngineAdapter render options). Its OS start time follows: on Windows, Get-Process StartTime ticks; on Linux, `/proc` stat; on macOS, `ps lstart`. If the start time cannot be recorded, the child tree is killed.

**`reconcileOrphanRenders()`** runs at worker startup (`runWorker`), at the start of CLI `runQueue`, and before every RENDER takes the lock:

| Situation | Action |
|---|---|
| Holder live | Busy; nothing killed |
| Owner on another host, or pid alive without a recorded start time | UNKNOWN: refused; RENDER BLOCKED `RENDER_OWNERSHIP_UNKNOWN` until the owner runs `clearRenderOwnership` (audited) |
| Pid dead | GONE |
| Start time differs from the record | PID_REUSED: never killed |
| Same host, same pid and same start time, owner lease expired | Verified tree killed (`killTree`), death confirmed: KILLED_VERIFIED |

- No PID-only kill. Stale commits stay prevented by the existing fence; the dead worker cannot promote.

**Test classification:**
- LIVE (R1-A05a): a separate worker process ran the RENDER with a real detached child and grandchild and was hard-killed (SIGKILL). The orphans survived. Reconcile with the holder live gave HOLDER_LIVE with no kill. After lease expiry it gave KILLED_VERIFIED, and both processes died. The retry rendered once: 1 accepted RENDER, master r1.
- FIXTURES: pid reuse with a live process not killed; another host; start time not recorded; owner clear; owner died before spawning, or a dead pid, giving GONE.

**Finding:** on Windows, libuv puts non-detached children in a kill-on-close job. The LumReels root and its non-breakaway descendants therefore already die with the worker. Reconcile covers surviving (breakaway or detached) trees and POSIX.

**Residual:** a hard kill between the spawn syscall and the same-tick pid write is treated as GONE.

## CR-A4-10 R-09 flake

- `runWorker` accepts injectable `now`/`sleep` (defaults `Date.now`/`setTimeout`).
- The R-09 test now uses a virtual clock that advances only on sleep. It asserts the exact reconcile schedule `[0,10,…,120]` and an idle exit at t=125. The invariant is preserved, with no wall clock.
- The M52 search was updated to the new code.
- New mutant M166 (timer never re-armed) must fail the exact schedule.

## Files changed

- `packages/production/assets/pyguard/sitecustomize.py` (new)
- `packages/production/src/{engine.ts, engine-lumreels.ts, qa.ts, fake-engine.ts, fsguard.ts, proc.ts}`
- `packages/service/src/{production-service.ts, worker-loop.ts}`
- `apps/cli/src/production-cmd.ts`
- tests:
  - `tests/integration/production-r1.test.ts` (new, 16)
  - `packages/production/test/pyguard.test.ts` (new, 6, of which 3 native)
  - `tests/integration/fixtures/prod-render-worker.ts` (new)
  - `tests/integration/review-fixes.test.ts` (R-09)
  - `tests/mutation/run-mutations.ts` (M147..M166, M52 search)

## Mutants

Results: see the "Mutation run" section appended below (exact `--only` list and per-mutant status).

## Mutation run

- Command, through the Track A wrapper: `node <scratchpad>/mut-wrapper.mjs --only M01,M48,M52,M117..M165 --no-a0 --out .tmp/r1-mut --report r1_mut`. The ids were expanded explicitly, 52 mutants in all.
  - Result: 46 KILLED, 1 SURVIVED, 5 INVALID; integrity OK.
  - Raw outputs: `.tmp/r1-mut/r1_mut.{json,md}` and `.tmp/r1-mut.log`.
- Fixes, then re-run with `--only M150,M157,M159,M163,M165`, which gave 5/5 KILLED (`.tmp/r1-mut-fix*`):
  - M150, M159, M163 and M165 used a replacement starting `if (false ...`. TS treats that branch as unreachable and loses null-narrowing, so the mutant failed typecheck and counted as INVALID. The replacements are now `x && Math.random() < 0` (never true, and keeps narrowing).
  - M157 was failing only with a TypeError at `.master!`. R1-A04c now asserts that the master is non-null before using it, so the mutant is an assertion kill.
- M166 (R-09 timer never re-armed) was KILLED in a separate smoke run (`.tmp/r1-mut-smoke`).
- **Final status:** every Track A mutant, M147..M166, is KILLED. The re-runs of M01, M48, M52 and M117..M146 are all KILLED except **M130**. M130 SURVIVED, the same documented equivalent mutant as in A4 (`docs/wr-01/a4/QA_REPORT.md`); this is unchanged.
- **Wrapper disclosure:** the lead's untracked, in-progress `packages/production/{src,test}/agent-claude-cli*.ts` fails `tsc` at `agent-claude-cli.ts(225,14)`. Left in, it would make every mutant INVALID at the harness typecheck gate. The wrapper (`fs.cpSync` filter) leaves those two files out of each mutant copy and drops their export line from the copy's `index.ts`. `tests/mutation/run-mutations.ts` itself is unmodified by the wrapper, and the real tree is untouched.

## Final checks

- `pnpm -s exec tsc -p . --noEmit`: the only error is the lead's `agent-claude-cli.ts(225,14)`, which is not Track A code. Track A files are clean.
- `pnpm -s lint`: OK (10 rules, 112 files).
- Targeted vitest: 73/73 passed across 6 files: `production-r1`, `production`, `production-migration`, `review-fixes`, `pyguard` and `engine-lumreels`. Before the last edit there was also an 82/82 run, which included `cli-parse` and `interfaces`.
