# WR-01.A7 owner operations runbook: the 12 remaining native/live steps, in order

From the ChatGPT final acceptance (2026-12-10): engineering is accepted; what is left is operational validation. This file is the
one place with the exact commands, grouped into four sittings.

**Every command says where it runs:**
- **NORMAL** = a normal PowerShell (Start → `PowerShell`, NOT "Run as administrator"), after `cd E:\Downloads\wr-studio`.
- **ADMIN** = the elevated wr-admin window:
  1. Win+R → `C:\Windows\System32\cmd.exe /d` → Ctrl+Shift+Enter.
  2. In cmd: clear the `COR_` / `COMPLUS_` variables, then `set "PSModulePath=C:\Windows\System32\WindowsPowerShell\v1.0\Modules"`.
  3. Run `powershell.exe -NoProfile -NoLogo`.
  4. Paste `S16_PUB_LAUNCHER_ONLY.ps1.txt` (defines `Invoke-Pub`; sha256 `39330201430ca80f29255ac87d76fc9c3d342ca14593512acb9878a858163b79`). You do not need this right after an S16 one-paste: that already defined `Invoke-Pub` in the same window.

**Never** in any sitting: public visibility, `publishAt` or scheduling, OAuth consent-mode changes, credential deletion or rotation, a second upload, or a retry after a failed upload. Every typed phrase is yours; the agent never types one.

An old approval never carries over: if the release digest, the one-paste hash, the master sha256 or the manifest digest changes, the step's phrase and checks change with it.

## Sitting 1: release and native probes (steps 1-4)

| # | Step | Where | Command | Expected | Status |
|---|---|---|---|---|---|
| 1 | S15 baseline verified | ADMIN | (inside the S16 one-paste, R.1) | `live d2e487e6…5e9c verified` | **DONE 2026-12-10** (owner screenshot) |
| 2 | S16 digest and one-paste hash | NORMAL | `Get-FileHash docs\wr-01\a7\S16_A7_ONE_PASTE.ps1.txt -Algorithm SHA256` | `F15C1BB74845608CADBD7F6C0911DF4AF5FCA4BBD55BFA10F2020D015E92AA96` | release digest checked inside U.1: **DONE**; hash check: optional now |
| 3 | Deploy S16 | ADMIN | paste `S16_A7_ONE_PASTE.ps1.txt` | `UPDATE OK digest=2094dc44…e02d`, `U.1 OK`, `U.2 OK` | **DONE 2026-12-10** |
| 4a | Publisher health and startup identity | ADMIN | `Invoke-Pub status` | `"problems":[]` (startup identity, T12/N8 placeholder, key, vault and digest walk all pass) | **DONE 2026-12-10**: `problems []` |
| 4b | DPAPI seal as wr-publisher | ADMIN | `Invoke-Pub dpapi-probe` | `"roundTrip":true`, `"update":true`, `"deleted":true` | **DONE 2026-12-10** |
| 4c | DPAPI cross-user denial | NORMAL | `node scripts\native-boundary\cpc\dpapi-cross-user.ts E:\wr-publisher\outbox\dpapi-probe.sealed` | `C07 CROSS-USER PASS` | **DONE 2026-12-10 by the agent** |
| 4d | ACL negative probes (agent identity) | NORMAL | `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\native-boundary\windows-boundary-check.ps1 -Out .tmp\a7-01b\boundary-s16.json` | `PASS (25 probes)` | **DONE 2026-12-10 by the agent: 25/25** (`evidence/s16-native-probes.txt`) |
| 4e | N8/T12 placeholder attacks | NORMAL | `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\native-boundary\cpc\n8-probe-agent.ps1` | `N8 PROBE PASS (10/10)` | **DONE 2026-12-10 by the agent: 10/10** |

## Sitting 2: Work Rewired publisher setup (steps 5-7)

The agent has already placed the approved plan export in the publisher inbox: `E:\wr-publisher\inbox\plan-authorization-ac4375ac…4e7c.json` (plan `a7-plan` v2, authorization `auth-8mwfrxdynzcq`). The publisher treats the file as untrusted and verifies it.

| # | Step | Where | Command | Check before typing anything |
|---|---|---|---|---|
| 5 | Import plan v2 | ADMIN | `Invoke-Pub import-plan wr01 work-rewired ac4375ac543098795de858d5487e261f75ad754d0afc73c524b1234cb5154e7c` | Plan `a7-plan` version 2, digest `ac4375ac…4e7c`, window 2026-12-14..2027-01-13. Type the shown phrase only if all match |
| 6 | Create the work-rewired scope | ADMIN | `Invoke-Pub scope-init wr01 work-rewired` | `"ok":true` |
| 7a | Connect YouTube (upload) | ADMIN | `Invoke-Pub yt-connect wr01 work-rewired` | Sign in in the browser yourself. The readback must show channel `UCrgeI-SKs7KxgWwgr3c4NKw` "Work Rewired"; otherwise do not type the phrase |
| 7b | Connect YouTube Analytics | ADMIN | `Invoke-Pub yt-analytics-connect wr01 work-rewired` | Same channel check |
| 7c | Verify | ADMIN | `Invoke-Pub yt-verify wr01 work-rewired` | Lifecycle state and refresh expiry printed, exit 0 |

`yt-canary` is a separate scope (the A5/A6 canary). Its grants expire about 2026-12-16 14:32Z (upload) and 14:52Z (analytics); renew them by then (`OPERATOR_RUNBOOK_A7.md` §1). Never use yt-canary for the B5 upload.

## Sitting 3: the one private upload (steps 8-11), only after your B5 playback PASS

B5: request `a7-01-video01b5`, slot `a7-01-w3-s01`. Master `art-wo2flfltia4n`, sha256 `478ac075892ad362787117b48077ca6dd594993685ef30e2bc061f522a59abcd`, 37 s (`video01b/QA_01B.md` §13.1-13.2).

**B5 is a private pipeline test only, never public:** the narration at 26.9 s says "a person writes and reviews the code", which is not true (the agent wrote it; the error came from the agent's brief). Upload it only if you accept it as a private test video.

| # | Step | Where | Command | Check |
|---|---|---|---|---|
| 8a | Your playback verdict | NORMAL | `node apps/cli/src/main.ts production review work-rewired a7-01-video01b5 art-wo2flfltia4n PASS --notes "<your words>" --data .tmp/a7-data --ws wr01` | Only if you watched it to the end with sound. FAIL stops here |
| 8b | Playback evidence for the exact master | NORMAL | `node apps/cli/src/main.ts publish playback work-rewired 478ac075892ad362787117b48077ca6dd594993685ef30e2bc061f522a59abcd --statement "<your words>" --data .tmp/a7-data --ws wr01` | sha256 equals the QA_01B §13 value |
| 8c | Metadata manifest | NORMAL | the agent prepares the file and the exact command after 8a-8b | Title, description and AI disclosure match the video |
| 8d | Slot release (untrusted inbox drop) | NORMAL | the agent prints it after 8c: `publish slot-release work-rewired <manifestDigest> --plan-id a7-plan --plan-version 2 --plan-digest ac4375ac…4e7c --auth-id auth-8mwfrxdynzcq --slot-id a7-01-w3-s01 --master <mp4> --inbox E:\wr-publisher\inbox …` | |
| 8e | Bind the slot | ADMIN | `Invoke-Pub slot-bind wr01 work-rewired a7-plan a7-01-w3-s01 478ac075892ad362787117b48077ca6dd594993685ef30e2bc061f522a59abcd` | Printed subject: `authorizesUpload: false`, the same master sha256 and channel |
| 9 | Upload authorization | ADMIN | (the phrase `slot-upload` prints) | Your exact typed phrase is the authorization. Nothing else authorizes it |
| 10 | One private upload | ADMIN | `Invoke-Pub slot-upload wr01 work-rewired a7-plan a7-01-w3-s01` | Private, no publishAt. On any error: stop and send the output. It never retries itself |
| 11 | Readback and mapping | ADMIN | `Invoke-Pub slot-status wr01 work-rewired a7-plan a7-01-w3-s01` | State PUBLISHED, privacy `private`, video id printed; the slot record file is written (exit 3 = record conflict, the upload stands; see `OPERATOR_RUNBOOK_A7.md` §3) |

## Sitting 4: analytics on the work-rewired scope (step 12)

| # | Step | Where | Command | Expected |
|---|---|---|---|---|
| 12a | Sync | ADMIN | `Invoke-Pub yt-analytics-sync wr01 work-rewired` | `ok:true`; a fresh private video has little or no data |
| 12b | Import into the studio | NORMAL | `node apps/cli/src/main.ts analytics youtube import-outbox work-rewired --dir E:\wr-publisher\outbox --data .tmp/a7-data --ws wr01` | imported counts |
| 12c | State | NORMAL | `node apps/cli/src/main.ts analytics youtube work-rewired --data .tmp/a7-data --ws wr01` | Honest state (INSUFFICIENT_DATA is the expected answer for a new private video). Missing data is never 0 |

## What stays open after these steps (honest statuses)

| Area | Status |
|---|---|
| Public publishing | NOT_AUTHORIZED (separate exact approval) |
| Native scheduling / publishAt | NOT_AUTHORIZED |
| Facebook | NOT_RUN (manual export only) |
| TikTok | NOT_RUN (manual export only) |
| Antigravity (agy) | BLOCKED: paid-credit protection unconfirmed; no end-to-end render |
| Codex | NOT_RUN |
| macOS | studio acceptance NOT_RUN; native publisher UNSUPPORTED |
| Real feedback loop | INSUFFICIENT_DATA until a video is public for 7+ days with 100+ views |
| Creative quality | B4: CREATIVE_QA NEEDS_IMPROVEMENT, PUBLIC_RELEASE_READY NO. B5: pending your playback; never auto-PASS |
