# WR-01.A5 — Publishing contract and controlled canary plan

Status: **FIXTURE ONLY**. `LIVE_PUBLISHING_READY = NO`, `A5_SECURITY_GATE = HOLD`, `LIVE_UPLOAD = NOT_RUN`.
The canary below is a **proposal for the owner to approve separately**. Nothing in A5 executes it.

## 1. Contract (frozen in `packages/contracts/src/publishing-a5.ts`)

| Object | Schema | Notes |
|---|---|---|
| Metadata manifest | `MetadataManifestSchema` (`wr.metadata-manifest/1`) | One master (`MasterRef`: contentId, revision, sha256, bytes, duration, w×h) → one destination entry per platform, each with `meta` and `metaDigest = digest(meta)`. Built only by `buildManifest` (`packages/publishing/src/a5/metadata.ts`), and validated again on every edit (`validateManifest`). |
| YouTube meta | `A5YouTubeMetaSchema` | `privacyStatus` is the literal `'private'`, and `publishAtUtc` may be null. `containsSyntheticMedia` is sent explicitly, and `selfDeclaredMadeForKids` is the literal `false`. A paid promotion has no supported carrier on YouTube, so `buildManifest` blocks it. |
| Facebook meta | `A5FacebookMetaSchema` | `pageId`, `description`, `scheduledPublishTimeUtc`, which must be between 10 minutes and 29 days ahead. |
| TikTok meta | `A5TikTokMetaSchema` | Caption, hashtags, cover timestamp and the disclosure toggles (AI-generated, branded content, your brand). `privacyLevel` is always null: it is chosen in the app, which is manual. |
| Release approval | `ReleaseApprovalScopeSchema` / `ReleaseApprovalSchema` | Owner-only and HMAC-sealed. Bound to one exact post (`approvalScope: 'SINGLE_POST'`): workspace, channel, contentId/revision, destination, accountId, destinationExternalId, master sha256 and bytes, the metadata/manifest/rights digests, disclosure, scheduleUtc, timezone, plan authorization, and the human-playback digest. TTL is at most 7 days (default 48 h). In A5 the `mode` must be `FIXTURE`. |
| Human playback | `HumanPlaybackSchema` | An owner statement that they played this exact master SHA. Sealed. No release approval without it. |
| Adapter | `PublisherAdapter` | `capabilities / validate / prepare / identity / initiate / status / findByMarker / cancel`. Every network I/O goes through an injected `PublishTransport`. In A5 that transport is `FixtureTransport` only. |

### 1.1 State machine (ADR-A5-01: projection, no migration)

The A5 states are a projection (`projectA5`) over the 12 existing A1 intent states, so the owner DB stays at v3 and the schema at v5.

| A1 stored state | A5 state | Evidence |
|---|---|---|
| (no intent) | DRAFT / VALIDATED / APPROVED | LOCAL_ONLY |
| LOCAL_QUEUED | DRAFT / VALIDATED / APPROVED / READY (or RETRYABLE after a provable no-send) | LOCAL_ONLY |
| UPLOAD_STARTED | UPLOAD_IN_PROGRESS | LOCAL_ONLY |
| UPLOAD_ACCEPTED, PROCESSING | PROCESSING | REMOTE_VERIFIED, or FIXTURE in A5 |
| REMOTE_SCHEDULED | SCHEDULED_CONFIRMED | REMOTE_VERIFIED, or FIXTURE in A5 |
| PUBLISHED | PUBLISHED_CONFIRMED | REMOTE_VERIFIED, or FIXTURE in A5 |
| RECONCILE_REQUIRED | UNKNOWN_REMOTE_STATE | LOCAL_ONLY |
| MANUAL_REQUIRED | MANUAL_REQUIRED | LOCAL_ONLY |
| MANUAL_DONE | MANUAL_REQUIRED | OWNER_REPORTED (never shown as remote-verified) |
| CANCELLED | CANCELLED_CONFIRMED (reachable only before any remote effect) | LOCAL_ONLY |
| BLOCKED, MISSED_SCHEDULE, FAILED_FINAL | BLOCKED / FAILED (see `projectA5`) | LOCAL_ONLY |
| any remote-ish state + cancel requested | CANCEL_REQUESTED | LOCAL_ONLY |

The new A1 transition is `RECONCILE_REQUIRED → PROCESSING`, used when a reconcile reads back an object that is still processing.

### 1.2 Dispatch order (`dispatchA5`, `packages/publishing/src/dispatch.ts`)

1. `a5DispatchProblems` runs every check below and **refuses if any one fails**:
   - live gate;
   - approval seal, expiry, revocation and replay;
   - host state (emergency stop, pause, not active);
   - destination, account and external-id binding;
   - credential ref bound to the workspace, channel, platform and account, and present in the keychain;
   - manifest, metadata, master, disclosure and schedule digests;
   - adapter `validate`;
   - missed slot;
   - rights status and digest;
   - plan authorization;
   - human playback;
   - the verified spool copy.
2. TikTok stops here as `MANUAL_REQUIRED`, before anything is consumed.
3. Identity readback: the account's external id must equal the approved one. If it does not, the dispatch is blocked and the approval is **not** consumed.
4. The approval is consumed: it is bound to exactly one intent through a UNIQUE effect key.
5. A1 `executePublish` runs: marker before the call, fenced transaction, spool re-hash right before the upload, early remote id persisted, readback verification.

## 2. Idempotency and reconcile, per platform

| Platform | Idempotency key | After an ambiguous outcome | Reconcile |
|---|---|---|---|
| YouTube | None (no idempotency key in the API). The marker is embedded as a tag. | → `UNKNOWN_REMOTE_STATE`. If the insert returned an id, it is persisted. | Read back by id (`videos.list`). Without an id: marker search over the channel's own uploads, honouring visibility delay. Found → adopt it. Provably absent after the visibility window → `SAFE_TO_RETRY`. Never a blind re-POST. |
| Facebook Reels | None. The early `video_id` comes from phase `start`. | Any failure after `start` → AMBIGUOUS, carrying `video_id`. | Read the status by `video_id`. **No marker search**: `canSearchByMarker = false` → `HELD` (owner checks the Page), never `SAFE_TO_RETRY`. |
| TikTok | n/a | n/a | Manual: the owner posts from the export package and records the URL (`wr publish record-manual`, evidence `OWNER_REPORTED`). |

Readback rules:
- A YouTube privacy other than `private` is accepted only if the approved `publishAt` has already passed (YouTube flipped it). Otherwise it is `READBACK_MISMATCH` and held, never adopted.
- A schedule mismatch → `RECONCILE_REQUIRED` or `BLOCKED`.
- A definite quota or permission refusal → `BLOCKED`, with no automatic retry.

Cancel/revoke honesty:
- Local revoke or emergency stop prevents **new** dispatches only.
- Nothing already accepted or scheduled remotely is taken down automatically. Every adapter's `cancel` returns `UNSUPPORTED` in A5.
- The UI and CLI say this explicitly, and they list "remote effects needing attention".

Time:
- Everything is stored in UTC, and the IANA timezone is kept for display and DST tests.
- A slot that is already in the past at dispatch → `MISSED_SLOT_REVALIDATE`. It needs a new owner approval; it is never silently published immediately.

## 3. Metadata sample (from the fixture demo)

See `evidence/demo/a5_fixture_demo.json`. This is the shape of one YouTube destination entry, with a FIXTURE master and no secrets:

```json
{
  "meta": {
    "platform": "youtube",
    "title": "Summarize a PDF offline with a free local AI",
    "description": "Summarize a PDF offline with a free local AI\n\nStep one, shown on screen.\nStep two, shown on screen.\n\nFollow for the next one.",
    "tags": ["local ai"],
    "categoryId": "28",
    "defaultLanguage": "en-US",
    "containsSyntheticMedia": true,
    "selfDeclaredMadeForKids": false,
    "privacyStatus": "private",
    "publishAtUtc": "2026-12-08T23:00:00Z"
  },
  "metaDigest": "<sha256 of meta>"
}
```
On YouTube the AI disclosure is carried by `containsSyntheticMedia`. On Facebook the disclosure text is appended to the description (see the evidence JSON). The marker (`wr-<intentId>-r<rev>`) is added as a tag by the adapter in `prepare`. It is not part of the approved meta.

## 4. Controlled canary proposal: ONE YouTube private upload (NOT EXECUTED)

**Status: BLOCKED.** This canary may be considered only after all of the following:
1. `SECURITY_BOUNDARY_NATIVE` has been verified: native publisher OS user and ACL, run adversarially. The owner must approve creating them.
2. `HUMAN_PLAYBACK` has been recorded by the owner for the exact workflow master `59254f06…ca68`. The standalone render `f0385e12…5f95` is a **different file** and does not qualify.
3. The rights receipt for every asset in that master is CLEARED, and its digest is recorded.
4. A separate, explicit owner approval of **this** canary. It is not combined with any Claude canary approval.

| Field | Proposed value | Owner must select |
|---|---|---|
| Endpoint | `videos.insert` resumable (`uploadType=resumable`), then one `videos.list?id=` readback | — |
| OAuth scope | `https://www.googleapis.com/auth/youtube.upload` only (cannot delete or update) | Confirm the minimal scope |
| Google Cloud project | The owner's own project, in "Testing" publishing status | **Project ID** (never committed) |
| Channel | One test or secondary channel, not the main brand channel | **Channel id `UC…`**, which goes into `destinationExternalId` |
| Master | `59254f06…ca68` (exact SHA-256 and bytes) | Confirm after human playback |
| Visibility | `privacyStatus=private`, **no `publishAt`** (it never goes public) | Confirm |
| Disclosure | `containsSyntheticMedia=true`, `selfDeclaredMadeForKids=false`. Paid promotion is not allowed. Open item: the docs say `paidProductPlacementDetails.hasPaidProductPlacement` has had no default since 2026-11-16, so the live transport must send `false` explicitly. The A5 fixture body does not send it yet. | Confirm the values |
| Title/description | Taken from the approved manifest digest | Approve the manifest digest |
| Quota cost | 1 call in the `videos.insert` bucket (100/day) plus about 3 `videos.list` (1 unit each, general bucket of 10k/day) | — |
| Money cost | $0 (the free API quota) | — |
| Retries | 0 automatic. An ambiguous outcome → reconcile by id or marker only. | — |
| Rollback | The owner deletes the private video manually in Studio. The tool has no delete scope. | Confirm the manual rollback |
| Credential handling | The OAuth consent is done by the owner in their own browser. The refresh token goes into the OS keychain, under a ref bound to the workspace, channel, platform and account. It is never put in files, logs or the DB. | Perform the consent themselves |
| Execution host | Under the native publisher OS user (after isolation is verified), with render concurrency = 1 | Approve |
| Success criteria | 201 with a video id; readback shows `private`, the marker tag, and a matching title digest; exactly 1 remote object; the receipt is written; the token appears nowhere | — |
| Abort criteria | Identity readback ≠ the approved channel id; any `public`/`unlisted` readback; any second insert attempt | — |

Code that has to exist before the canary (it is **not** written in A5): a live `PublishTransport` behind `LIVE_PUBLISHING_ENABLED` (currently `false as const`, and checked at both gate and upload), plus an OAuth/keychain connector. That work belongs to a separately approved task.

Facebook and TikTok canaries are **not proposed**:
- Facebook needs Meta App Review for `pages_manage_posts`/`publish_video` (BLOCKED).
- TikTok Direct Post needs an audited app; unaudited apps are limited to SELF_ONLY (`TIKTOK = MANUAL_REQUIRED`).
