# CP-C S2/S7: safe release update, rollback and the owner steps

**State: PENDING_OWNER.** The new release is built and verified non-elevated. Nothing was deployed: `E:\wr-publisher` still runs the CP-A release `6cc3bee2…8de7`. The steps below need the exact owner approval of S7 (CP_C_HANDOFF.md).

## 1. New release (Stage 1, non-elevated, agent)

| Item | Value |
|---|---|
| Commit | `baf06d26177ce89db53b2ecc5dbf92d9fe2bd3a1` (local; contains `9fb9d56`, `11c82d9`, `cd15ff2`, `baf06d2`) |
| Build | `E:\Downloads\wr-studio\.tmp\wr-release\baf06d26177ce89db53b2ecc5dbf92d9fe2bd3a1\` (`build-release.ps1`, offline, frozen lockfile, scripts disabled, links materialized) |
| **Release digest** | **`42915b4376ebd431e05fb50c3d1651c965233567d32b420f130275babcc24c3e`** (`38,834` files, 0 links) |
| `update-release.ps1` SHA-256 | `331c0351a3af8ad2a3424445ff615b243afd85501c9a622c90b5ac8dd3656b48` (the copy inside the release, which is identical to the commit) |
| Native smoke test (agent) | `runtime\node\node.exe app\apps\cli\src\publisher-entry.ts <build> status` loads every module from the sealed tree (review P1-1) and stops at `STARTUP_CHECK_FAILED` (no deploy record in a build folder). Result: PASS. Run 1 (no deploy record) stops at `STARTUP_CHECK_FAILED` only after the whole module graph loaded. Run 2 (fake record whose digest is the release digest, agent identity) shows `DISABLED` with `WRONG_WINDOWS_IDENTITY`, the ACL, N8 and environment problems expected for a non-deployed folder, and **no** `RELEASE_DIGEST_MISMATCH`: the Node digest walk of the real release equals the build digest (45 s). See `evidence/cp-c/smoke-status.txt` |

## 2. Update script (`scripts/native-boundary/cpc/update-release.ps1`)

- **Before any change:**
  - elevated, wr-publisher SID unchanged, no wr-publisher process running;
  - root and deploy record are not links and are admin-owned;
  - the installed release matches the record;
  - the new release has no reparse point, and there is no `.staging`, `*.prev` or journal.
- **Update.**
  - Journal states `STAGING` → `SWAPPING` → `SWAPPED`.
  - robocopy `/XJ` into `.staging`; the staged digest must equal the approved one.
  - Swap: `app`→`app.prev`, `runtime`→`runtime.prev`, `.staging\*`→live.
  - Grant wr-publisher RX; verify; record `digest`/`previousDigest`.
  - `data`, `vault`, `logs`, `inbox` and `outbox` are snapshotted and must be unchanged.
- **Rollback.**
  - Verifies `*.prev` against `previousDigest` first.
  - Journal state `ROLLBACK`.
  - The record moves only after the rolled-back release verifies.
- **Resume** is idempotent and driven by the filesystem:
  - it puts every `*.prev` back, or completes forward if the new release verifies;
  - a rollback whose restored release does not verify is reverted to the current release;
  - `*.failed` is deleted only after the live release matches the record.

**Rehearsal** (`rehearsal-fixture.ps1`, non-elevated, disposable folder; `evidence/cp-c/rehearsal-fixture.txt`): **20/20 PASS**. Cases covered:
- update, then rollback;
- a crash after each of 6 steps, then Resume;
- the journal lagging the filesystem;
- an undo that crashes half-way, with Resume run twice;
- a rollback that crashes half-way;
- a rollback whose restored release no longer verifies (the current release is kept);
- a locked file (the update reverts itself);
- a junction inside the release;
- a `.staging` junction;
- an unexpected owner;
- an existing journal;
- a wrong digest;
- R.3 inbox freeze.

Classified FIXTURE_VERIFIED (real NTFS moves, locks and junctions, but not elevated and not on the real root).

## 3. Owner: S7 update (elevated `powershell.exe -NoProfile`, as in CP-A)

Paste `cp-c/S7_OWNER_ONE_PASTE.ps1.txt` (SHA-256 in CP_C_HANDOFF.md). It runs H.0, then U.1, then defines `Invoke-Pub`.
- U.1 checks the update script hash in memory, copies it to the admin-only `E:\wr-publisher\.tools\`, does a dry run, then runs the update.
- **Expected:** `H.0 OK …`, `PLAN update 6cc3bee2…8de7 -> 42915b4376ebd431e05fb50c3d1651c965233567d32b420f130275babcc24c3e`, `UPDATE OK digest=42915b4376ebd431e05fb50c3d1651c965233567d32b420f130275babcc24c3e (previous kept as app.prev/runtime.prev)`, `U.1 OK`, `S7 ADMIN PART DONE…`.
- **If it fails:** the message names the step. Run Resume (the exact command is printed). Resume always ends on one verified release (`RESUME OK digest=…`).
- **Rollback, any time later** (same window, after H.0):

```powershell
& "$([Environment]::SystemDirectory)\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File E:\wr-publisher\.tools\update-release.ps1 -Root E:\wr-publisher -Mode Rollback
```

Expected: `ROLLBACK OK digest=6cc3bee2…8de7`.

## 4. Owner: publisher commands (same window, after S7; each runs as wr-publisher, about 1 min for the digest walk)

| Step | Command | Expected | Gate |
|---|---|---|---|
| 4.1 | `Invoke-Pub status` | `"problems"` lists `N8_PLACEHOLDER_MISSING:E:\node_modules` (until N8.1), `TRUSTED_KEY_ABSENT` and `LEGACY_TEST_ONLY_KEY_PRESENT`, and **nothing else**. Any other problem: stop | S7 |
| 4.2 | N8.1 block (`N8_T12_STATUS.md`), then `Invoke-Pub status` | `N8.1 OK …`; the N8 problem is gone | separate N8.1 approval |
| 4.3 | `Invoke-Pub key-init` | `{"ok":true,"step":"key-init","keyId":"pk-…","retiredLegacyTestOnlyKey":true}`. Write the keyId down | separate key-init approval |
| 4.4 | `Invoke-Pub dpapi-probe` | `{"ok":true,…,"roundTrip":true,"update":true,"deleted":true}` | with 4.3 |
| 4.5 | agent (normal shell): `node scripts\native-boundary\cpc\dpapi-cross-user.ts E:\wr-publisher\outbox\dpapi-probe.sealed` | `C07 CROSS-USER PASS` | — |
| 4.6 | agent (normal shell): `node scripts\native-boundary\cpc\prepare-cpb-submission.ts E:\wr-publisher\inbox` | `{"ok":true,"requestId":"cpb-bind-…","masterSha256":"59254f06…ca68",…}` | — |
| 4.7 | `Invoke-Pub bind-canary wr01 yt-canary wr01-a5r1-cpb-430e23316039e3b0 59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68 12a91c74e84897ce6fd751517b7aef13ba1584b2c210e95b47bbd9107d9e7251` | Check the printed subject: `authorizesUpload: false`, scope `YOUTUBE_PRIVATE_CANARY_ONLY`. Type the `BIND …` phrase, then the `PLAYBACK …` phrase. Result `"binding":"TRUSTED_BOUND","humanPlayback":"RECORDED"` | separate binding approval |
| 4.8 | `Invoke-Pub status` | `"publishing":"ENABLED"`, `"problems":[]` (the live gate is still closed in code) | — |
| 4.9 | agent (normal shell): `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\native-boundary\cpc\n8-probe-agent.ps1` | `N8 PROBE PASS (10/10)` | after 4.2 |

- **Not part of S7:** `key-rotate`, which needs separate approval, and any OAuth, upload or scheduling (CP-D/E).
- `record-playback` exists in case the PLAYBACK phrase was skipped or mistyped. `inbox-reject <id>` clears one stuck request.

## 5. Recovery summary

| Situation | Action |
|---|---|
| U.1 stopped | Run the printed Resume command. Expect `RESUME OK` |
| New release misbehaves | Rollback (§3). Expect `ROLLBACK OK digest=6cc3bee2…8de7` |
| N8.1 to undo | `cmd /d /c rmdir E:\node_modules` (empty folder only) |
| Key initialized by mistake | Do not delete it. Stop and report; rotation or retirement needs its own approval |
| Binding wrong | Revocation is final for that approval id; a new CP-B approval is required |
