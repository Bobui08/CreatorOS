# WR-01.A5 — Security and capability matrix

Date: 2026-12-04. Budget: $0 extra. Nothing in A5 connected an account, used OAuth, uploaded, scheduled or published anything.

**Flags:**
- SECURITY_BOUNDARY_NATIVE = **NOT_RUN**
- A5_SECURITY_GATE = **HOLD**
- LIVE_PUBLISHING_READY = **NO**

## 1. Threat model (S1)

| # | Threat | A5 control (code) | Residual risk / status |
|---|---|---|---|
| 1 | Untrusted research text or generated scene code steers publishing | Metadata comes only from the deterministic manifest builder. URLs are allowlisted. Claims must have sources (`a5/metadata.ts`). The agent output is a *proposal*; only the sealed owner approval binds what is sent. | The manifest content is still model-authored text. The owner reviews the preview/diff before approving. |
| 2 | Prompt injection makes an agent call a publish tool | MCP exposes only read/propose tools. No MCP tool approves, dispatches, connects an account or reads a credential (T04/T25). | Holds only as long as the MCP server code stays read/propose. Mutants guard it. |
| 3 | Compromised agent subprocess (same OS user) reads secrets, writes approvals or swaps bytes | **Detection, not prevention:** HMAC-sealed approvals (a key-less forgery fails), a content-addressed spool that is re-hashed before every call, and credential refs bound to ws/channel/platform/account. | **Not prevented.** The same OS user can read `owner.key` and the DB and could reseal. Needs a separate OS principal (§2). This is why the gate stays HOLD. |
| 4 | Same-user direct DB edit | Seals, a scope digest and append-only triggers on receipts and authorizations. | Same as 3. A determined same-user attacker with the key wins. |
| 5 | Forged or widened approval | `releaseApprovalProblems`: seal, scope digest, expiry, revocation, one-intent binding (tests A5-T04/T05). | Covered for key-less attackers. |
| 6 | Local HTTP client (another browser tab or process) | Existing A1 session, CSRF header, Origin/Host allowlist, 127.0.0.1 only. A5 adds no unauthenticated mutation route. | A local process running as the same user can read the session token (same as 3). |
| 7 | Replay of an approval to another post or destination | The `relconsume:<id>` UNIQUE receipt binds the approval to exactly one intent. Identity, account and destination are all checked. | Covered. |
| 8 | Symlink/junction/TOCTOU on media | `PublisherSpool`: rejects a link in any ancestor (realpath ≠ lexical path), outside-root sources, dev/ino/size/mtime changes during the copy, and wrong hash or size. The copy is read-only and re-verified before each call (A5-T06). | Read-only is advisory against the same user. Re-hashing at dispatch detects a swap. |
| 9 | Stale worker after a lease loss | The existing A1 fence/lease is asserted inside the transaction that persists the marker, immediately before the call. | Covered (A1 + A5 stress). |
| 10 | Secrets in logs, backups or exports | Only refs in the DB. `FakeKeychain` only (`OsKeychainNotEnabled` refuses). A test scans DB/receipts/audit/outcomes for the secret value (A5-T08). Transfer never exports credentials (A1). | The real OS keychain is not enabled (no real credentials exist). |
| 11 | Wrong connected account | Approval binds `destinationExternalId`. Account identity is read back (`adapter.identity`) before any write; a mismatch blocks and does not consume the approval. | Fixture only. Live readback is NOT_RUN. |
| 12 | Ambiguous remote effect leading to a duplicate post | Marker persisted before the call; early remote id persisted (Facebook `video_id`); UNKNOWN_REMOTE_STATE; no blind retry. Where marker search cannot prove absence (Facebook, TikTok), reconcile is HELD until the owner checks. | Exactly-once is not guaranteed by any of the three platforms (§3). |
| 13 | Live enable by config or env | `LIVE_PUBLISHING_ENABLED = false` is a constant. `LiveTransportDisabled` always throws. Approvals with mode LIVE are refused. The gate requires the `fixture` transport. | Covered (tests plus mutants). |
| 14 | Kill switch during an in-flight call | Emergency stop is checked in the gate and inside the marker transaction. REMOTE_SCHEDULED/UNKNOWN items stay listed. Nothing is "cancelled" remotely. | A remote cancel is UNSUPPORTED in A5 (destructive, owner-only, separate approval). |

## 2. Native isolation (SECURITY_BOUNDARY_NATIVE = NOT_RUN)

A real boundary needs a second OS principal that owns the credential store, the authorization ledger and the spool. The agent's user can then neither read nor write them. Creating a local user or changing ACLs on real directories requires owner approval, which A5 does not have. So no native adversarial test ran, and **A5_SECURITY_GATE stays HOLD**. Mock isolation is not claimed as real isolation.

Proposed minimal Windows setup, for the owner to approve separately. None of this has been done.
1. Create a standard (non-admin) local user `wr-publisher` with no interactive logon right (`secpol` → Deny log on locally).
2. Create `C:\ProgramData\wr-publisher\{spool,ledger,keys}`. Disable ACL inheritance. Grant full control to `wr-publisher` and SYSTEM, and read-only on `spool` for the owner user. The agent user gets no ACE.
3. Store OAuth tokens in `wr-publisher`'s own Credential Manager (DPAPI, per-user). The app's `Keychain` interface gets an OS backend that runs only inside the publisher process.
4. Run the publisher as that user: a Task Scheduler task or service, manual start only (no scheduler activation in A5). It listens on a named pipe ACL'd to the owner user and accepts only typed, allowlisted requests (`dispatch <intentId>`, `status`, `reconcile`). Approvals are verified against a key that only the publisher can read.
5. Native adversarial test, run as the agent/owner user, must all fail with access denied: read `keys`, write `ledger`, replace a spool file, send an unapproved pipe request, and change bytes after approval.

macOS equivalent (MACOS = NOT_RUN): a dedicated hidden user and launchd daemon, a per-user keychain for that user, and a `0700` spool owned by it.

## 3. Platform capability evidence (S3)

Sources: `evidence/capability/{youtube,facebook,tiktok,composio}.md` and `capability.json`. That is 78 claims from public official documentation accessed 2026-12-04, with no account-linked query. Two surprising YouTube claims were re-verified independently on the same day, against the revision history and the quota-cost page:
- the unverified-project private lock was removed in the 2026-11-02 entry;
- `videos.insert` now has its own bucket (2026-06-01 entry), at 1 unit per call and a default of 100 calls per day. The general bucket is 10,000 units per day.

| Capability | YouTube Data API v3 | Facebook Page Reels (Graph v27.0) | TikTok Content Posting v2 | Composio |
|---|---|---|---|---|
| Upload | Resumable `videos.insert` (DOC_VERIFIED); bytes from our spool | start → rupload → finish (DOC_VERIFIED); `video_id` returned at start | Direct Post requires an **audited app**; unaudited apps are SELF_ONLY (DOC_VERIFIED) → BLOCKED | YouTube upload needs bytes **staged into Composio S3** (DOC_VERIFIED). Retention UNKNOWN, no ZDR on free → **not used** (no MP4 to intermediaries) |
| Native schedule | `status.publishAt` with privacy private (DOC_VERIFIED) | `video_state=SCHEDULED`, window 10 min–29 days (DOC_VERIFIED) | UNSUPPORTED | `publishAt` absent from the schema → UNSUPPORTED |
| AI disclosure | `status.containsSyntheticMedia` (DOC_VERIFIED) | No API field found → carried as caption text | `is_aigc` (DOC_VERIFIED), plus a manual toggle | Absent → UNSUPPORTED |
| Paid promotion | No API field → blocks automation if required | Branded content needs a sponsor tag → blocks | Manual toggle | — |
| Idempotency key | UNSUPPORTED | UNSUPPORTED | UNSUPPORTED | UNSUPPORTED |
| Absence proof for reconcile | Owner's uploads listing + marker tag (fixture-modelled; live LIVE_READ NOT_RUN) | None. Read back by the early `video_id`, otherwise HELD for the owner | n/a (manual) | n/a |
| Cancel | `videos.delete` (destructive, needs a broader scope than `youtube.upload`) → UNSUPPORTED in A5 | UNKNOWN → UNSUPPORTED in A5 | UNKNOWN | UNKNOWN |
| Quota / cost | insert 100/day/project at 1 unit; list 1; delete 50; $0 | App Review required (BLOCKED) | Audit required (BLOCKED) | Free tier 100k calls ($0), but the staging rule above makes it unusable |
| A5 decision | **Official API adapter** behind a disabled live gate | **Official Graph adapter** behind a disabled live gate | **MANUAL_REQUIRED** export package | **Not used** for the publish path (Composio-first evaluated; fails the disclosure, schedule and data-handling requirements) |

Evidence levels used: DOC_VERIFIED and FIXTURE_VERIFIED (adapter contract tests). No LIVE_READ_VERIFIED or LIVE_WRITE_VERIFIED claim exists.

## 4. Cost, rights and credential handling
- **Cost.** Incremental cost is $0. No paid API, no subscription change. Unknown cost fails closed (Composio staging retention is UNKNOWN, so that path is not used).
- **Rights.** The approval binds `rightsDigest`. A rights change or revoke blocks dispatch. Already-scheduled remote items are listed for the owner and are never taken down automatically.
- **Credentials.** None exist. The design is OAuth with PKCE/state, least scope (`youtube.upload` for upload; delete needs owner approval of a broader scope), per-account refs `wr/<ws>/<ch>/<platform>/<account>`, readback of identity and scopes, and redacted diagnostics. Credentials are never exported in a host transfer; the new host re-authorizes.
- **Research data.** YouTube API data retention obligations apply to research snapshots (Developer Policies). Automated research stays disabled until compliance is reviewed. Publishing does not store API data beyond remote ids and statuses.
