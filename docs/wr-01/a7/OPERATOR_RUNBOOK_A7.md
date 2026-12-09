# WR-01.A7 operator runbook (owner)

Who does what:
- The agent writes code and prepares exact commands.
- **The owner runs anything privileged, live or outward-facing.**

Common setup:
- Studio commands run from `E:\Downloads\wr-studio` with `--data .tmp/a7-data --ws wr01`. Never use the default `.wr-data`.
- Publisher commands run only in the elevated wr-admin window, through `Invoke-Pub <cmd> <args>`. Arguments must match `^[A-Za-z0-9_.-]{1,80}$`.

## 1. Weekly: keep the YouTube grants alive (Testing mode, 7-day refresh)

Renew before the refresh expiry. The current ones are about **2026-12-16 14:32Z** (upload) and **14:52Z** (analytics); renewed by the owner on 2026-12-09 (`evidence/renew-2026-12-09.txt`).

**Scopes:** today's grants live in the A5/A6 canary scope `wr01 yt-canary`. The `wr01 work-rewired` scope gets its own grant only after `scope-init` + `yt-connect` (OWNER_GATES_ROUND1; not done yet).

0. In a fresh elevated wr-admin window, load only the launcher (nothing is installed). Use `S15_PUB_LAUNCHER_ONLY.ps1.txt`, sha256 `427d38828ceccb764ba1eb58ba8fbb6531db2995f6125ec492ace31e196dcb7b`. It checks that the live release is S15 and that the installed `pub-launcher.ps1` is `21fdc555…dca6`.
1. `Invoke-Pub yt-verify wr01 yt-canary` prints the lifecycle state and the fix line.
2. Renew the upload grant: `Invoke-Pub yt-connect wr01 yt-canary --renew`.
3. Renew the analytics grant: `Invoke-Pub yt-analytics-connect wr01 yt-canary --renew`.
4. Before typing the `RENEW …` phrase, confirm the readback shows channel `UCrgeI-SKs7KxgWwgr3c4NKw` "Work Rewired".

`--renew` re-consents in place: it revokes nothing and keeps stored analytics.

**Studio view (new in A7, read-only):**
- Dashboard → Publishing → "YouTube grants": OK / RECONNECT_SOON / RECONNECT_REQUIRED, with the estimated refresh expiry.
- The same data is at `GET /api/channels/:ch/youtube/connections`.
- It comes from the publisher's non-secret status file. If that file was never written, the panel shows NOT_REPORTED, never "connected".
- Files are matched by scope name. Until `wr01 work-rewired` has its own grant, the Work Rewired channel shows NOT_REPORTED: today's canary grant writes `youtube-connection-wr01-yt-canary.json`, which belongs to the `yt-canary` scope.
- Panel states (F05):
  - CONNECTED: the file's own scope matches, and its YouTube channel equals the channel this studio channel's analytics come from.
  - CONNECTED_UNVERIFIED: no analytics sync yet, so the YouTube channel cannot be compared.
  - IDENTITY_MISMATCH: the grant is for another YouTube channel. Check before uploading anything.
  - UNVERIFIED_LEGACY: a pre-A7 file without its own scope. Only the renew deadline is shown. Run `yt-verify` with the A7 publisher build to rewrite it.
  - NOT_REPORTED, DISCONNECTED, UNREADABLE: no usable grant file for this scope.
- From the A7 publisher build on, the connection file no longer carries the OAuth client's project number.

## 2. Make a video (general production queue)

1. **Brief.** Write a request JSON with dated facts and hashed artefacts; receipts are needed for captures and code. Then:
   - `node apps/cli/src/main.ts production request <ch> --file <request.json> …`
   - Add each receipt: `production receipt add <ch> --file <receipt.json>`.
   - A capture receipt that is not your own render starts as UNKNOWN. You clear it, never the agent.
2. **Dry run ($0).** `production agent-plan <ch> <requestId> --agents claude` prints `approvalDigest` and the input size. Run it through `.tmp/a7-01b/clean-env.sh`.
3. **One approved call.** `production start <ch> <requestId> --run --agents claude --approve-claude <digest> --note "<your words>" --engine lumreels …`
   - One approval is one call.
   - The creative gate can block before the render, for example `max_same_type_run`, `honest_wording`, or a word ceiling. The threshold is never lowered and agent text is never edited.
4. **Review.**
   - Dashboard → Production shows the stages, the creative gate verdict, TECH_QA findings, the master player and the creative profile.
   - Watch the master. Record the playback verdict with `production review` or the dashboard buttons.
   - REVIEW_READY is not publish approval.
5. **Re-render without a new call:** `production redo <ch> <requestId> STORYBOARD`, then `production start … --run --engine lumreels …`. The SCRIPT stage is SKIPPED by digest.

The standards every request follows are in `PRODUCTION_STANDARDS_A7.md` and the pinned `standards.md`.

## 3. Publish one private video through a plan slot (not run in A7; exact approval each time)

1. Import the approved plan in the publisher: `Invoke-Pub import-plan …` (round 2; NOT_RUN).
2. Bind the slot to the exact master after playback: `Invoke-Pub slot-bind wr01 work-rewired <planId> <slotId>`.
3. Upload once, private, no publishAt: `Invoke-Pub slot-upload wr01 work-rewired <planId> <slotId>`, then type the shown `UPLOAD-SLOT …` phrase. It never retries automatically.
4. Read back: `Invoke-Pub slot-status …`. Revoke: `slot-revoke`.
   - `slot-status` also reads the video's privacy once (videos.list, read-only, 1 quota unit) and prints `slot-public-check`.

After a verified readback (state PUBLISHED, still private), the publisher writes `youtube-video-slot.<ws>.<ch>.<planId>.<slotId>.json` (schema `wr.yt-video-slot/2`; ids never contain `.`, so names never collide). It holds:
- the video id, the scope, and the plan id/version/digest and the slot's pillar and format, all copied from the sealed slot binding;
- `publicAt` / `publicAtBasis` (F06): null until a `slot-status` readback sees the video `public`. Then `publicAt` is that first observation time (`FIRST_OBSERVED_PUBLIC_READBACK`). It can be later than the real switch, never earlier, and it never changes afterwards. It is never taken from the upload time, a file time or a schedule.

Rewrite rules (F04):
- The record is replaced only when its whole identity matches: scope, plan id/version/digest, slot, pillar, format, video id and state. The first `uploadedAt` and the first public date are kept.
- A replacement is a fresh temp file renamed over the old one, so an interruption leaves the old or the new record, never none.
- A conflicting, unreadable or non-regular existing file is kept as it is. So is an existing public date without its readback basis (`EXISTING_PUBLIC_DATE_UNTRUSTED`). The command prints `slot-record … reason` and exits 3; the upload itself stands and is never retried. Resolve the record by hand, never by deleting blindly.
- `uploadedAt` is when the publisher first recorded the verified upload, not YouTube's own upload time.

The studio's learning view maps a video only through this record and only to that exact plan version. A later plan proposal cannot re-label it.

**Never:** public upload, scheduling, or an OAuth consent-mode change without a separate exact approval.

## 4. Analytics and learning (read-only in the studio)

1. Sync in the publisher: `Invoke-Pub yt-analytics-sync wr01 <scope>` (today `yt-canary`).
2. Import into the studio: `node apps/cli/src/main.ts analytics youtube import-outbox work-rewired --dir <publisher outbox> …`.
3. Status: `analytics youtube work-rewired`. States are NOT_CONNECTED / INSUFFICIENT_DATA / STALE / ACCESS_BLOCKED / AUTHORIZATION_EXPIRED / REVOKED / OK. Missing data is never 0.
4. **Learning:** `analytics learning work-rewired [--slots N]`, or Dashboard → Analytics → Learning, or `GET /api/channels/:ch/analytics/learning`, or MCP `analytics.learning.get`.
   - **Counting rules:** a video counts only when it has a slot record, has been PUBLIC for at least 7 days, has at least 100 views, and its metric is present. Private days never count.
   - **Eligibility (F01):** values are used only when the analytics state is OK (fresh sync, permitted, authorization re-checked within 30 days) and policy maintenance has no open problem. Otherwise `eligibility` is INELIGIBLE with reasons: every value is withheld (DATA_INELIGIBLE), there is no KEEP_MORE or DEPRIORITIZE, and all next slots are exploration.
   - **Public date:** a slot video counts from its first observed public readback (F06). Until `slot-status` sees it public, it stays NOT_SETTLED (listed under `publicDateUnknown`). The live readback path is code + fixture verified; it has not been run live (no video is public).
   - **Decisions:** a pillar needs at least 3 videos and a cohort baseline before it gets a decision. A difference of at least 20% gives KEEP_MORE or DEPRIORITIZE.
   - Results are association only. Revenue is NOT_AVAILABLE.

## 5. Recovery

**Queue:** durable jobs, leases and heartbeats, bounded retries.
- A job that keeps killing its worker ends FAILED_FINAL.
- A side-effect job with an expired lease is held RECONCILE_REQUIRED, never retried blind.
- Pause or resume a channel: Dashboard → Production → "Pause channel", or the kill switch in Settings.

**Uncertain upload:** `slot-status` reconciles through the dispatcher and never uploads twice (INTENT_ALREADY_PUBLISHED).
- A request that was NOT_SENT stays RECONCILE_REQUIRED and is never retried automatically (F07 stress, seed 37). The owner decides: check YouTube Studio, then revoke the binding or bind and upload again with a new phrase.

**Release rollback:** the previous build is kept as `app.prev`; see the S15 deploy evidence in `evidence/s15-owner-run.txt`. A new publisher build (needed to ship the `youtube-video-slot` record and the A7 publisher changes) is built by the agent and deployed by the owner in the elevated window.

**Leftover e2e servers:** if Playwright reports `EPERM` on `%TEMP%\wr-studio-e2e`, an old test server is still running. Stop that node process (its command line contains `wr-studio-e2e`) and rerun.

## 6. macOS (A7-35): native acceptance NOT_RUN; the native publisher is UNSUPPORTED

Two separate facts:
- **Native macOS acceptance of the studio: NOT_RUN.** No macOS host was available in A7. The studio (Node, Vite dashboard, CLI) is portable, and its tests use no Windows-only API outside the publisher, but nothing was run on macOS.
- **The native publisher on macOS: UNSUPPORTED by design today.** It is not merely untested.

**Why the publisher is Windows-only:** it depends on DPAPI sealing, the T12 standard-user/admin split, Windows ACL probes and `Invoke-Pub`.

**What a macOS port needs:**
1. Keychain-backed sealing in place of DPAPI.
2. A separate macOS user for the publisher, with a 0700 data root.
3. Native startup identity probes equivalent to `windowsProbes`.
4. The full `cpc-security` suite passing on that host.

Until then, publishing on macOS is NOT_RUN / UNSUPPORTED. Older notes: `docs/wr-01/a2/CROSS_PLATFORM_CHECKPOINT.md`.
