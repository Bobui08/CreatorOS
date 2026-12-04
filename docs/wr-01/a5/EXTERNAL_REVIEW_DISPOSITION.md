# WR-01.A5: external review (ChatGPT) and owner decisions

Received 2026-12-04 and pasted by the owner. **No implementation was done in response.** The owner wrote: "Chờ Full Execution Prompt A5.R1
trước khi implementation" ("wait for the A5.R1 full execution prompt before implementing"). This file only records the verdict, the decisions and the findings, so that A5.R1 can start from them.

## Verdict

**A5_CORE_READY_WITH_LIMITATIONS: ENGINEERING ACCEPTED.**

What the reviewer accepted or checked:
- **Accepted as reported:** 402/402 unit and integration tests, 42/42 E2E, targeted mutation 28/29, and 375 publishing stress jobs (3 seeds × 125) with 0 violations.
- **Checked directly:** 7/7 documents match `E:\Downloads\wr-studio\docs\wr-01\a5\SHA256SUMS`.
- **Master MP4:** `E:\Downloads\wr-studio-a4-media\r1\pipeline-v2b\media\ws-main\r1-pilot\_production\pilot-clipboard-history-v2\render\attempt-1-prun-piwo20dr7r1t\out\master.mp4`.
  - SHA-256 `59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68`, confirmed to be the workflow master.
  - **TECHNICAL_QA = PASS.**
  - HUMAN_PLAYBACK is still to be confirmed by the owner.
  - Public release is not approved.

## Owner decisions

| # | Decision |
|---|---|
| 1 | The architecture is agreed: Windows local user `wr-publisher`, non-admin, own ACLs at `E:\wr-publisher`. **Steps 1–5 are NOT approved verbatim**: the deployment proposal must be revised first (CR-A5-01…06) |
| 2 | Master SHA and Technical QA are accepted. The owner confirms human playback separately |
| 3 | The YouTube private canary on a test channel is agreed in direction. **No permission for a real upload yet**: only after the security gate, live transport, rights, and an exact canary approval |
| 4 | Claude canary 2 is accepted in direction. It still needs a separate approval of the exact command and digest, and it must not block A5 Live Prep |
| 5 | Facebook App Review and the TikTok audit are **deferred**. The YouTube native API comes first. TikTok stays MANUAL_REQUIRED |
| — | The YouTube native API is kept over Composio for the publishing path. No extra services unless needed |

## Findings for A5.R1 (not yet fixed)

| Id | Finding | Where it applies |
|---|---|---|
| CR-A5-01 | No `pnpm install` or dependency lifecycle scripts as Administrator | `NATIVE_BOUNDARY_PROPOSAL.md` step 3 currently runs `pnpm install` elevated. Must change |
| CR-A5-02 | Verify where Node.js and the dependency artifacts come from before the elevated deployment | Step 3 copies Node from `%LOCALAPPDATA%\nvm\v24.15.0`, which the agent can write. Verify the official checksum first |
| CR-A5-03 | Protect the trusted owner-approval path; do not fully trust the main `owner.key` under the agent user | `E:\Downloads\wr-studio\.wr-data\owner.key` (risk #2 in the proposal) |
| CR-A5-04 | Check the exit code, SID, effective ACL and junctions at every step | Steps 1–5 |
| CR-A5-05 | Rollback needs path and SID guards plus owner confirmation | Proposal §4 |
| CR-A5-06 | Sync the native boundary documents: use `E:\wr-publisher`, drop the unneeded registry hiding | `SECURITY_AND_CAPABILITY_MATRIX.md` §2 still says `C:\ProgramData\wr-publisher` and `secpol` (not on Windows Home). Remove proposal step 2 |
| CR-A5-07 | Load approval, account and rights from trusted storage by id | `packages/publishing/src/dispatch.ts` (`A5DispatchInput`); review P2-6 |
| CR-A5-08 | Stream the verified file handle; never re-open an untrusted path | review P2-7 |
| CR-A5-09 | Separate A5 job kind and worker | re-review R5 |
| CR-A5-10 | Re-check pause and revoke just before the remote dispatch | `packages/publishing/src/publisher.ts` pre-call transaction |
| CR-A5-11 | Verify least-privilege OAuth scopes for upload, channel identity and private readback | Canary plan: `youtube.upload` alone may not cover `channels.list mine` / `videos.list` of a private video. Must be checked |
| CR-A5-12 | Owner-only resolution of HELD destinations | re-review R2 |
| CR-A5-13 | Link the rights digest to the A4 asset receipts | Handoff limitation 5 |
| CR-A5-14 | Targeted regression for M202 | `packages/service/src/workflow.ts` `publishJob` |
| CR-A5-15 | Absence of a marker is not enough evidence to retry an upload automatically | `reconcileIntent`: YouTube can still reach SAFE_TO_RETRY after the window if marker search finds nothing. Make this owner-confirmed |
| CR-A5-16 | Verify policy, consent and disclosure before enabling the live transport | Live-transport preconditions |

## Flags kept

| Flag | Value |
|---|---|
| A5_SECURITY_GATE | HOLD |
| LIVE_PUBLISHING_READY | NO |
| MACOS | NOT_RUN |
| Owner DB | v3, no migration |
| SECURITY_BOUNDARY_NATIVE | NOT_RUN |
| HUMAN_PLAYBACK | PENDING_OWNER |

## Next

**WR-01.A5.R1: Native Security Boundary & YouTube Live Preparation (MINIMAL EDITION).** It waits for the owner's full execution
prompt. Until then, do not:
- change any Windows user or ACL;
- connect OAuth;
- upload a real video;
- push to the remote;
- start A6.
