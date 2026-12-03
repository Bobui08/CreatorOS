# WR-01 A0 — Independent Review

Review date: 2026-12-03 (about 05:10Z). Scope: A0 docs in `docs/wr-01/a0/`, evidence in `docs/wr-01/a0/evidence/`, and spike code in `spikes/`, checked against `docs/spec/WR-01_MASTER_EXECUTION_SPEC_v1.1.md` and `docs/spec/WR-01.A0_FULL_EXECUTION_PROMPT.txt`.

## 1. Reviewer identity and independence
- Reviewer: a fresh-context Claude subagent (Claude Code, Opus-class model). It did not write any of the reviewed files and had no access to the author's conversation.
- **Limits of independence:** the reviewer comes from the same vendor and model family as the author. This is an independent fresh-context review. It is **not** a cross-provider review. Cross-provider review (Antigravity or Codex) is **NOT_RUN**.
- Mode: read-only. The only file this review created is this report. All probe scripts and logs live in the session scratchpad, outside the repo. No existing file was edited by hand. Running the spike tests, however, did rewrite `docs/wr-01/a0/evidence/e2e_fixture_run.json` (see F-14).

## 2. Commands run
| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `cd spikes; node --test router/router.test.ts queue/queue.test.ts e2e/e2e.test.ts` (Node v24.15.0, win32) | **0** | tests 40, pass 40, fail 0, cancelled 0, skipped 0, todo 0; duration 14.8 s |
| 2 | `sha256sum out-9x16.mp4 out-16x9.mp4` in `spikes/render-probe` | 0 | `65bf1c24…cadc0` and `eb6e3233…7969c`. Both **match** `evidence/logs/render_sha256.txt` |
| 3 | `ffprobe -show_entries stream=…:format=duration` on both MP4s | 0 | 9:16: h264 1080x1920, 30/1 fps, 150 frames, 5.000 s. 16:9: h264 1920x1080, 30/1 fps, 90 frames, 3.000 s. Both **match** `ffprobe_*.json`. **Video stream only; no audio stream** |
| 4 | `git -C E:\Downloads\lumreels status --short` | 0 | ` M package-lock.json` only (this change predates A0, per the owner). HEAD `355da73` matches the commit the docs report |
| 5 | `find E:\Downloads\lumreels -newer <spec file> -type f` (excluding node_modules and .git) | 0 | No LumReels file is newer than the spec, so A0 wrote nothing into LumReels |
| 6 | `git -C E:\Downloads\wr-studio status` | 0 | No commits yet; `.gitignore`, `docs/` and `spikes/` are untracked; no remote |
| 7 | Probe script (scratchpad; imports `spikes/router/router.ts`, fake agents only) | 0 | Confirms F-01 and F-03 (output below) |
| 8 | Read `evidence/logs/mutation_results.json`. **Not re-run by the reviewer**: the mutation run is owned by another process | — | 14/14 mutants KILLED (ranAt 05:10:45Z). Taken from the author's run, not reproduced |

Probe output (command 7):
```
refusal: WAITING_HUMAN -> reinvoke: SUCCEEDED antigravity antigravity calls 1
maxAttempts=2, after 3 invocations total provider calls = 6 checkpoint attempts = 6
```

## 3. Findings
P0 = critical safety flaw. P1 = must fix, or carry into an A1 acceptance test, before relying on the capability. P2 = correctness, hygiene or claim-precision issue.

| ID | Sev | File:line | Issue | Evidence | Recommended fix | In A0 scope? |
|---|---|---|---|---|---|---|
| F-01 | **P1** | `spikes/router/router.ts:192-206` | **A POLICY_REFUSAL or PERMISSION_DENIED result is not sticky.** If `route()` is called again for the same task, the task is dispatched again. When the refusing provider is unavailable on that later call (quota, not ready), the alternate provider runs the refused task. That evades the refusal, which spec §4 forbids. C2-10/11 and the "policy refusal" mutant only cover a single call. | Probe: first call returned `WAITING_HUMAN`; the second call, with Claude not ready, returned `SUCCEEDED` via Antigravity. | When the checkpoint is `TERMINAL` with `WAITING_HUMAN` or `BLOCKED`, return it unchanged. Only an owner action should clear it. Add a re-invocation test. | yes (spike fix) / A1 acceptance |
| F-02 | **P1** | `spikes/router/router.ts:227-228, 249-253` | **Fencing covers only the call to `adopt()`, not the output file.** Every attempt and every provider writes the same `workdir/<file>`. If a superseded attempt's process (for example one that escaped the tree kill) writes late, the current attempt adopts that file under its own attemptId. C2-19 tests the `CheckpointStore` API directly, not this path. Yet AGENT_CAPABILITY_MATRIX §gates 5 and DATA_AND_STATE_CONTRACTS §2 say late output is fenced. | Code reading. Not demonstrated with a live leaked process. | Give each attempt its own directory (`workdir/<attemptId>/`), make it read-only or move it aside after timeout, and adopt only from the current attempt's directory. Add a test where a late writer targets the old attempt. | A1 |
| F-03 | **P1** | `router.ts:218-224`; `queue/queue.ts:68` | **Attempt bounds are per call, not durable.** `maxAttempts` counts attempts inside one `route()` call only, and the checkpoint's `attempts[]` keeps growing. `jobs.attempts` is incremented but never capped, so a job that crashes on every claim is reclaimed forever and never reaches `FAILED_FINAL`. Spec §4 says "No recursive or endless retries". | Probe: `maxAttempts=2`, three calls → 6 provider calls and 6 recorded attempts. | Enforce `cp.attempts.length < maxAttempts` before dispatch. Add `max_attempts` to jobs so a claim beyond it moves the job to `FAILED_FINAL` or `WAITING_HUMAN`. | A1 |
| F-04 | **P1** | `spikes/e2e/domain.ts:56-72, 121-129`; ADR-006 "Invariants"; DATA_AND_STATE_CONTRACTS §4 | **Reconcile-by-marker is assumed, not proven.** The fake platform stores uploads in a `Map` keyed by our marker, so it is idempotent by construction. The D3-C assertion `yt.remote.size === 1` can never fail; only `yt.calls === 1` protects that test. Real APIs such as YouTube `videos.insert` have no client idempotency key and no lookup by caller marker. ADR-006 lists reconcile under "implemented", and the contracts say "readback by the logical marker resolves it", for a mechanism that no platform is shown to support. | Code reading. TRACK_B §2 notes no idempotency for insert. | State per platform how the marker is embedded (for example a description tag or `fileDetails`) and how it is searched for, including the quota cost. Make the fake platform able to create duplicates, and assert on remote object count. Mark reconcile as a design hypothesis until A5. | doc fix in A0; design A1/A5 |
| F-05 | **P1** | `spikes/queue/queue.test.ts:136` (Q-01 title); TRACEABILITY / ADR-003 | **"Zero duplicate side effects" overstates the test.** The "side effect" is a DB receipt written in the same transaction as `DONE`. A real external side effect (an upload) happens between claim and complete, outside that transaction. A worker whose lease has expired can still perform it, and fencing only stops it from *recording* the effect. Duplicate safety for publishing therefore depends on F-04 (intent plus reconcile), not on fencing. | Code reading. | Reword to "zero duplicate receipts". In A1, require a check of the publish intent state immediately before any remote call, plus lease renewal or heartbeat, and document that fencing alone cannot stop an external duplicate. | doc fix A0; A1 |
| F-06 | P2 | `router.test.ts:126-129`; ADR-008; TRACEABILITY "Security" | C2-17 passes because the output file is **missing**, not because of the `isInside` check. The realpath branch, symlink escape included, is never exercised. C2-26 only tests `..`, not symlinks. TRACEABILITY lists "path containment C2-17/C2-26 FIXTURE_VERIFIED". | Code reading: the fake `escape` case writes `../escaped.json`, and the router reports "missing output". | Add a test where the output file (or one of its parents) is a symlink or junction pointing outside `workdir`. Junctions need no admin rights on Windows. | yes |
| F-07 | P2 | `queue.test.ts:164-171`; ADR-003 | Q-03 "two simultaneous claims" runs the claims **one after the other** on two connections. It would pass even without `BEGIN IMMEDIATE`. Real concurrency is covered only by Q-01. | Code reading. | Rename it, or run the two claims in two processes released by a barrier. | yes |
| F-08 | P2 | `e2e/e2e.test.ts:54`; TRACEABILITY FR07 | In the D3 flow, QA is hard-coded `PASS`; it is not derived from the ffprobe evidence. The render has **no audio stream**, and both render logs show `Lint: 1 error(s) … Continuing render despite lint issues`. No A0 doc mentions the lint error. | render_9x16.log, render_16x9.log, ffprobe. | State in the docs that QA in D3 is a fixture, record the lint error and its cause, and use `--strict` in A4. | doc fix |
| F-09 | P2 | ADR-007, TRACEABILITY FR04 ("13 negatives") | D3-B has **12** negative assertions plus 1 positive. Also, `digest` is an unkeyed SHA-256, so any code can seal a record with `actor:'owner-cli'`. The "agent-minted approval" negative only catches an agent that labels itself honestly. ADR-007 already says the actor field is not a boundary. The test names and the traceability row should not imply more. | Code reading: `domain.ts:16,32-33`. | Fix the count. In A1, make the approval row writable only through the owner-authenticated path (a DB-level trust boundary or a keyed MAC held outside agent reach), and test that MCP and agent code cannot insert it. | doc fix; A1 |
| F-10 | P2 | PLATFORM_CAPABILITY_MATRIX "Status readback"; platform-capabilities.json `youtube.statusReadback.composio: UNKNOWN`; TRACK_B §1.1 | **Contradicted by the official page.** The Composio YouTube toolkit has `YOUTUBE_GET_VIDEO_DETAILS_BATCH` with `parts` that include `status` and `processingDetails`. So status readback through Composio looks DOC-supported. Upload and update still lack `publishAt` and `containsSyntheticMedia`, so the D-03 conclusion stands. TRACK_B notes that `containsSyntheticMedia` is not returned by `videos.list`, which means the disclosure itself cannot be read back. | WebFetch of docs.composio.dev/toolkits/youtube (both parts). | Correct the matrix and the JSON. Add "disclosure not readable via videos.list" as an A5 QA limitation. | doc fix |
| F-11 | P2 | `upsertIntent` in `queue/queue.ts:86-95`; Q-05 | A duplicate submission with a **different `version_hash`** silently returns the old intent and drops the new hash. The caller cannot tell which version will be published. Spec: "A scheduled post uses the exact approved version". | Code reading. | Return `versionMismatch`, and require an explicit version-update transition (with re-gating) before upload. | A1 |
| F-12 | P2 | `router.ts:155, 268-271` | The circuit breaker lives in memory only, so AUTH_REQUIRED ("disable until owner reconnects") is lost on restart. A reported `usage.costUsd > 0` under a $0 budget is recorded but never acted on. `taskDigest` uses `JSON.stringify`, which depends on key order, while `lib/util.digest` (canonical) already exists. | Code reading. | Persist provider state in the DB. Block or alert when a reported cost exceeds the budget. Use canonical digests. | A1 |
| F-13 | P2 | `router/contracts.ts:61` | Publishing tools are excluded by a regex **denylist** (`publish|upload|composio|…`). Names such as `yt_post` or a generic `Bash`/`WebFetch` pass the check. | Code reading. | Use a per-role tool **allowlist** in A1. | A1 |
| F-14 | P2 | `e2e/e2e.test.ts:15,79`; `mutation/run-mutations.mjs:29-34`; RUNBOOK "Cleanup" | Running the tests rewrites `docs/wr-01/a0/evidence/e2e_fixture_run.json`; this review's run did so at 12:08. Mutation copies resolve that path to `%TEMP%\docs\wr-01\a0\evidence\e2e_fixture_run.json`, which exists now. That contradicts the RUNBOOK line "Nothing outside E:\Downloads\wr-studio was created by A0". `spikes/.tmp/` holds 108 leftover directories. | `ls` of both paths. | Write fixture traces to a tmp/out directory and copy them into evidence deliberately before computing SHA256SUMS. Clean up tmp directories. Fix the RUNBOOK sentence. | yes |
| F-15 | P2 | `spikes/render-probe/scene-16x9/.hyperframes/video-state.json` | The file contains absolute paths with the Windows user profile name (`C:\Users\<user>\.cache\hyperframes\…`). It is **not** git-ignored (only `**/lib/` is), so the first commit would include it. | grep. | Add `spikes/render-probe/**/.hyperframes/` to `.gitignore`. | yes |
| F-16 | P2 | `spikes/router/proc.ts:343-345` | After a timeout kill there is no hard deadline. If a descendant that escaped `taskkill /T` (for example one re-parented after its parent died) keeps a pipe open, `close` never fires and `route()` hangs. The POSIX `kill(-pid)` path is **NOT_RUN**: no macOS host was available. | Code reading. | Add a second timer that resolves (and destroys the stdio streams) N seconds after the kill. On Windows, consider a Job Object. | A1/A4 |
| F-17 | P2 | DATA_AND_STATE_CONTRACTS §2 vs spec §4 | Spec fields are missing. TaskEnvelope lacks `checkpointRef`, permitted *paths* and a budget *reservation*. ResultEnvelope lacks evidence refs, a structured error object, a provider session ID and usage details. | Comparison with spec text. | Add these to the A1 Zod contracts. | A1 |
| F-18 | P2 | ADR-002 "Claims are scoped by channel" | `claim()` scope is **optional**, and `claimer.ts` claims without one. The `receipts` table has no channel column or composite FK. | `queue.ts:63`, `claimer.ts:8`. | Make scope required in the A1 repository API (the plan already says "no unscoped queries"), and put `(ws, ch)` on receipts and intents. | A1 |
| F-19 | P2 | AGENT_CAPABILITY_MATRIX:89 | Refers to "14 guard mutants (see QA_REPORT)" but QA_REPORT.md does not exist yet. The results file was still empty when the docs were written and filled at 05:10Z. The mutants do not cover F-01, F-02, F-03, the symlink case or the window check. | File timestamps. | Point to `evidence/logs/mutation_results.json`, and add mutants for these guards. | yes |

**P0 findings: none.** No critical safety flaw was found in A0 itself: there were no live writes, no paid calls, and no secret exposure.

## 4. External spot-checks (official pages, fetched read-only on 2026-12-03, treated as untrusted data)
| Claim | Result | Evidence (≤15 words) |
|---|---|---|
| (a) YouTube revision history, 2026-11-02: uploads from unverified projects are no longer private-only | **CONFIRMED** | "Videos uploaded through the videos.insert method from unverified API projects are no longer restricted" (entry dated November 2, 2026; the 2020-07-28 restriction entry also exists) |
| (b) The Composio YouTube upload tool has no publishAt or schedule field | **CONFIRMED** (with a correction, F-10) | `YOUTUBE_UPLOAD_VIDEO`: `tags, title, categoryId, description, privacyStatus, videoFilePath`; `YOUTUBE_UPDATE_VIDEO` also has no publishAt or containsSyntheticMedia. **However**, `YOUTUBE_GET_VIDEO_DETAILS_BATCH` (parts include status and processingDetails) exists, which contradicts "no status-readback tool visible" |
| (c) The TikTok content sharing guidelines list an own/team upload utility as unacceptable | **CONFIRMED** | "Not acceptable: A utility tool to help upload contents to the account(s) you or your team manages." (under "Intended Use") |

## 5. Safety check (G5)
- **Spike code:** no network calls, OAuth, Composio, googleapis or model invocations. Subprocesses are `process.execPath` with argument arrays and `shell:false`. The only external executables are `taskkill` (tree kill) and `powershell`, which the mutation runner uses to kill leaked fake-agent processes matched by command line.
- **Secrets:** no tokens, keys or `.env` content appear in docs, evidence or spikes. The only personal data is the Windows user name inside a HyperFrames cache path (F-15).
- **LumReels:** untouched. Its status shows only the pre-existing `package-lock.json` change, and no file is newer than the spec. The render called `engine/render.mjs` in place and wrote its output under `wr-studio`.
- **Docs:** they consistently say that no model call, upload, OAuth or account connection happened (LIVE: NOT_RUN). Live smoke tests S1/S2 and the canaries are described as needing owner approval, not as done.

## 6. Owner decisions and spec coverage
- None of the decisions are silently assumed. Repo location (D-01), DB driver (D-02), the YouTube direct API (D-03), smoke calls (D-04), Composio tier (D-05), edge-tts (D-06), Reddit (D-07) and macOS (D-08) are all listed as open. ADR-003 and ADR-006 phrase their positions as recommendations.
- The A1 plan covers the A1 acceptance list in spec §13. Gaps to add:
  - durable attempt and job bounds (F-03)
  - sticky refusal (F-01)
  - per-attempt directories (F-02)
  - a symlink-escape test (F-06)
  - a version-mismatch transition for intents (F-11)
  - a keychain/secret adapter interface (spec §7; mentioned only in ADR-008)
  - an explicit test that a second channel can be created without code changes (spec A1)
  - the missing contract fields (F-17)

## 7. Gate assessment
| Gate | Verdict | Reason |
|---|---|---|
| G0 owner requirements and scope preserved | **PASS** | Owner decisions are listed as open (D-01..D-08). No A1 or production work was done. Dry-run and $0 defaults are kept. |
| G1 repository sources, versions and license gaps | **PASS** | SHAs from ls-remote, the local LumReels commit, licenses including the GSAP non-OSI license and Postiz AGPL. Upstream drift (v0.2.0) is flagged for re-pinning. |
| G2 platform and consent constraints; honest TikTok status | **PASS** (doc corrections F-04, F-10) | TikTok is MANUAL_REQUIRED, supported by the confirmed guideline. The YouTube change was confirmed. The Composio status-readback entry is wrong. |
| G3 router mock failover verified; CLI capability documented | **PASS with P1 defects** | 26/26 router tests and mutants were killed on Windows. Refusal stickiness, the late-file fence and durable bounds are missing (F-01..F-03). Live calls NOT_RUN; Codex not installed. |
| G4 local engine interface and tiny render | **PASS** (narrow) | Two synthetic renders, with hashes and ffprobe re-verified. No audio and a lint error (F-08). Long-form NOT_RUN. |
| G5 no unauthorized remote write, cost or secret exposure | **PASS** | See §5. Minor items: user name in an untracked file (F-15) and a stray temp file (F-14). |
| G6 architecture and A1 scope coherent | **PASS (conditional)** | Coherent. The A1 plan must absorb F-01..F-05, F-11, F-17 and F-18, and reconcile is a hypothesis until A5. |
| G7 independent review | **PASS (same-vendor fresh context)**; cross-provider **NOT_RUN** | This report. |

Status labels kept separate: LIVE_PROVIDER_VERIFIED: NOT_RUN. LIVE_PUBLISHING_READY: NO. WINDOWS_VERIFIED: spikes and render only. MACOS_VERIFIED: NOT_RUN.

## 8. Overall recommendation
**GO_A1_CORE_ONLY.** All live provider and publisher adapters stay disabled. Before A1 is accepted:
1. Turn F-01, F-02, F-03 and F-06 into A1 acceptance tests (or fix them in the spikes now).
2. Correct the documentation claims in F-04, F-05, F-08, F-09, F-10, F-14 and F-19.
3. Treat reconcile-by-marker as unproven until a platform-specific search strategy exists (A5).
4. Fix `.gitignore` (F-15) before the first commit.

Do not proceed to A1 automatically. The owner approves.
