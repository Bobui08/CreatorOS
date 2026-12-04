# WR-01.A5.R1: YouTube live preparation and private canary plan

**Status: PLAN ONLY. NOT EXECUTED.** In this GO:
- no OAuth consent, no credential, no API request, no upload;
- `OAUTH_LIVE = NOT_RUN`, `LIVE_UPLOAD = NOT_RUN`, `LIVE_PUBLISHING_READY = NO`, `A5_SECURITY_GATE = HOLD`.

The approval digest of this plan is its SHA-256 in `E:\Downloads\wr-studio\docs\wr-01\a5-r1\SHA256SUMS`. The owner approves each checkpoint **separately** (§5). An approval of one checkpoint never implies another, and a stale approval is never reused.

## 1. What R1 implemented (fixture-only, behind the disabled live gate)

| CR | Implementation | Code |
|---|---|---|
| 07 | Dispatch input loaded **by id** from the publisher store: sealed approval, stored manifest receipt with the approved digest, account row, plan authorization, rights attestation from the A4 receipts. Callers pass only `{intentId, approvalId}` | `loadA5DispatchInput`, `dispatchA5ById` in `E:\Downloads\wr-studio\packages\publishing\src\dispatch.ts` |
| 08 | The spool file is opened once, verified from that descriptor, and streamed from the same descriptor while hashing. A post-send mismatch is AMBIGUOUS | `PublisherSpool.openForSend` in `E:\Downloads\wr-studio\packages\publishing\src\spool.ts`; `AdapterBridge.upload` |
| 09 | `publish_a5` job kind, claimed only by `runA5PublishJob`. Exact payload `{intentId, approvalId}`. The transport must be a constructed (pinned) instance. No env switch exists (test scans `src` for `process.env`). Zero automatic write retries | `dispatch.ts`, `E:\Downloads\wr-studio\packages\service\src\service.ts` (A1 claim excludes it) |
| 10 | The full gate is re-run, with state reloaded by id, **inside** the send-intent transaction. It runs again at the final pre-network boundary together with the job lease. Pause, revoke, kill, rights, expiry, lease and digest are all covered | `executePublish(…, { preCallGate })` in `E:\Downloads\wr-studio\packages\publishing\src\publisher.ts`; `finalGate` in the bridge |
| 11 | Least-privilege scopes, installed-app OAuth URL builder (PKCE S256, state, `127.0.0.1` loopback), callback validator, token-exchange bodies. `SealedFileKeychain` with an injected codec (DPAPI CurrentUser binding NOT_RUN) | `E:\Downloads\wr-studio\packages\publishing\src\a5\live\youtube-live.ts`; `E:\Downloads\wr-studio\packages\core\src\keychain.ts` |
| 12 | Owner-only `resolveHeldA5`: ADOPT a verified id (readback by id, marker must match), KEEP_HELD, or ABANDON (BLOCKED for good). Never a retry | `dispatch.ts` |
| 13 | `rightsAttestation` over the actual A4 asset receipts (effective status after revoke/expire/supersede) + master SHA + human-playback digest. A pending code/GSAP receipt gives UNKNOWN, a revoked one gives REVOKED; both block | `E:\Downloads\wr-studio\packages\publishing\src\a5\rights.ts`; `ProductionService.a5RightsSnapshot` |
| 14 | Integration test that reaches the A1 `publishJob` A5_INTENT guard directly (M202) | `E:\Downloads\wr-studio\tests\integration\a5-m202.test.ts` |
| 15 | Marker absence never gives SAFE_TO_RETRY on a real platform (`absenceProvesNoEffect` is false for adapters). A known id that is not readable stays HELD. A durable redacted send journal (`INIT_SENT`, `SESSION_OPENED` with `upload_id=<redacted>`, `REMOTE_ID`). One insert initiation | `publisher.ts`, `dispatch.ts`, `E:\Downloads\wr-studio\packages\publishing\src\a5\youtube.ts` |
| 16 | Explicit `paidProductPlacementDetails.hasPaidProductPlacement = false`. `selfDeclaredMadeForKids` comes from the content (`CreativeInput.madeForKids`, never defaulted). Only **201 Created** is a verified create (200 with an id is kept as an early id and reconciled). Strict HTTPS host/path/port allowlist, `redirect: 'manual'` (3xx after a write = AMBIGUOUS), timeouts, 1 MB bounded parsing, untrusted `Location` dropped, bearer only to allowlisted URLs, never echoed | `youtube.ts`, `youtube-live.ts` |

**Not wired:** the async executor (`executeLive`) is not connected to the synchronous A1 publisher state machine. `LIVE_PUBLISHING_ENABLED` is a constant `false`. Enabling live needs a reviewed code change and a new commit (checkpoint C), not configuration. So `YOUTUBE_TRANSPORT_IMPLEMENTED = PARTIAL_FIXTURE_ONLY`.

## 2. Official documentation verified (accessed 2026-12-04)

| Fact | Source | Status |
|---|---|---|
| `videos.insert` accepts `youtube.upload` (also `youtube`, `youtube.force-ssl`, `youtubepartner`) | https://developers.google.com/youtube/v3/docs/videos/insert | DOC_VERIFIED |
| `channels.list` (mine=true needs OAuth) accepts `youtube.readonly` (not `youtube.upload`) | https://developers.google.com/youtube/v3/docs/channels/list | DOC_VERIFIED |
| `videos.list` of a private video needs OAuth and accepts `youtube.readonly` (not `youtube.upload`) | https://developers.google.com/youtube/v3/docs/videos/list | DOC_VERIFIED |
| Final resumable PUT succeeds with **201 Created**. Status query = empty PUT with `Content-Range: bytes */N` (308 + `Range`) | https://developers.google.com/youtube/v3/guides/using_resumable_upload_protocol | DOC_VERIFIED |
| Whether a second insert after an ambiguous failure creates a duplicate | same page | UNKNOWN, so A5 never re-inserts automatically |
| Omitted `privacyStatus` defaults to public (some accounts default to private, 2026-11-02). A5 always sends `private` | https://developers.google.com/youtube/v3/docs/videos ; revision_history | DOC_VERIFIED |
| `publishAt` only with `private` and a never-published video | docs/videos | DOC_VERIFIED |
| `paidProductPlacementDetails.hasPaidProductPlacement`: since 2026-11-16 it no longer defaults to false; omitted = unset | https://developers.google.com/youtube/v3/revision_history | DOC_VERIFIED |
| `containsSyntheticMedia`, `selfDeclaredMadeForKids`: owner-declared booleans. Defaults not stated | docs/videos | DOC_VERIFIED (field); default UNKNOWN |
| Uploads from unverified API projects (after 2020-07-28) no longer locked private (2026-11-02) | revision_history | DOC_VERIFIED. Irrelevant to a private canary |
| Quota: `videos.insert` uses the Video Uploads bucket (default 100/day). `channels.list` / `videos.list` 1 unit each. 10,000 units/day for the rest | https://developers.google.com/youtube/v3/determine_quota_cost | DOC_VERIFIED |
| Installed apps: loopback `http://127.0.0.1:<port>`, PKCE `S256` recommended, CSRF protection (`state`), token endpoint `https://oauth2.googleapis.com/token`. Desktop apps are public clients | https://developers.google.com/identity/protocols/oauth2/native-app | DOC_VERIFIED |
| Refresh token of an app in **Testing** publishing status expires after **7 days** | https://developers.google.com/identity/protocols/oauth2 | DOC_VERIFIED |
| Node v24.15.0 `win-x64/node.exe` SHA-256 `3331e1ffe19874215472217c5e94f5a0c6d8e18c4ac7111d3937aa0ad5e9b4a5` (`SHASUMS256.txt.sig`/`.asc` exist) | https://nodejs.org/dist/v24.15.0/SHASUMS256.txt | DOC_VERIFIED; matches the installed node.exe |

**Scope decision (CR-11):** request exactly `youtube.upload` + `youtube.readonly`:
- `youtube.upload` alone is not listed for identity or readback;
- `youtube` and `youtube.force-ssl` would grant full manage rights.

The code refuses any other scope in the consent URL and in the granted-scope callback.

## 3. Canary definition (one private upload to a test channel)

| Item | Value |
|---|---|
| Master | `E:\Downloads\wr-studio-a4-media\r1\pipeline-v2b\media\ws-main\r1-pilot\_production\pilot-clipboard-history-v2\render\attempt-1-prun-piwo20dr7r1t\out\master.mp4`. SHA-256 `59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68`, 9,293,438 bytes, TECHNICAL_QA PASS |
| Destination | One owner-designated **test** channel (`UC…` id typed by the owner at checkpoint D). Never the main channel |
| Privacy | `private`, no `publishAt` (no scheduling: `NATIVE_SCHEDULING_LIVE = NOT_RUN`) |
| Disclosures | `containsSyntheticMedia` per manifest. `selfDeclaredMadeForKids` per content (owner states it). `hasPaidProductPlacement = false` |
| Requests | 1 × `channels.list mine=true`, 1 × `videos.insert` (resumable init), 1 × PUT of 9,293,438 bytes, then `videos.list id=<id> part=snippet,status,processingDetails` readbacks. **No retries of a write** |
| Cost | $0 (quota only: 1 upload of 100/day, a few list units) |
| Abort | Any gate problem, identity mismatch, untrusted session host, redirect, timeout after bytes (→ HELD, owner resolves), or readback not private |

## 4. Run order (each step needs its checkpoint approval)

1. **A:** the sub-steps A0–A5 in `NATIVE_BOUNDARY_PROPOSAL_R1.md` §0:
   - A0: approve the R1.1 digest and the Stage 1 scope;
   - A1: agent builds Stage 1, non-elevated;
   - A2: owner's release-trust decision;
   - A3: owner runs Stage 2 in the hardened admin shell;
   - A4: probes (agent script plus P.1), with separate approval;
   - A5: `SECURITY_BOUNDARY_NATIVE` recorded with the probe receipts.

   The R1 digest `d4fa748f…c672` is withdrawn.
2. **B:** owner watches the master at the path above and records HUMAN_PLAYBACK **in the publisher store** (as wr-publisher). Rights attestation from the A4 receipts must be `CLEARED`; its digest goes into the approval scope.
3. **C:** reviewed commit that wires the live executor behind `LIVE_PUBLISHING_ENABLED` and adds the publisher-mode identity check + bounded inbox. Release rebuilt (Stage 1), digest re-approved (Stage 2), probes re-run.
4. **D:** owner creates or chooses the Google Cloud project and the test channel. Owner runs the consent **themselves** in the publisher session, with exactly the two scopes. The refresh token is sealed by DPAPI in `E:\wr-publisher\vault`. Testing status means a 7-day expiry: re-consent per canary, or the owner decides to publish the app.
5. **E:** owner approves the **exact** command, scope digest, request digest and master SHA for ONE private upload. Run once. Outcomes:
   - `VERIFIED`: readback is private and processing is done;
   - `HELD`: the owner checks Studio, then ADOPT, KEEP or ABANDON;
   - `BLOCKED`: nothing was sent.
6. **F:** Claude canary 2 is a separate approval of its own command and digest. It does not block A5 live prep, and an approval from an earlier attempt is never reused.

## 5. Owner checkpoints (independent)

| Id | Owner approves | Evidence produced | Unlocks |
|---|---|---|---|
| A (A0–A5) | R1.1 SHA-256 + Stage 1 scope (A0); release trust + digest (A2); Stage 2 run by the owner (A3); probe run (A4) | provenance, release digest, probe receipts (agent + P.1) | S2 PASS → security gate review (gate stays HOLD until owner acceptance) |
| B | Human playback of the exact master + rights attestation digest | HUMAN_PLAYBACK + rights receipts in the publisher store | release approval possible |
| C | Protected release + live-gate code review (commit + digest) | new release digest, probes | live transport usable by the publisher only |
| D | OAuth client, test channel id, exactly 2 scopes | sealed token (no value anywhere else) | identity readback |
| E | The single private upload (command, request digest, master SHA) | journal, readback, intent state | `LIVE_UPLOAD = PASS` or a HELD resolution |
| F | Claude canary 2 (its own command + digest) | its own evidence | independent of A–E |
