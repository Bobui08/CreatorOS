# WR-01.A6: security and QA (S0, S7, S8, S9, S11)

## S7: private-live capability in the general dispatcher

**Design.** The global switch is unchanged: `LIVE_PUBLISHING_ENABLED = false`. A6 adds a narrow, owner-minted capability
instead (`packages/publishing/src/dispatch.ts`).

**Mint.** `mintPrivateLiveCapability(authority, owner, transport, grant)` requires all three of:
- an owner principal;
- the TRUSTED publisher authority (sealed key, `keyId`), not the legacy or test key;
- a pinned transport instance: a `SyncLiveTransport` constructed in live mode (WeakSet `PINNED_LIVE`), or a constructed
  `FixtureTransport` in tests.

A self-declared `{ kind: 'live' }` object is never accepted. A capability object that was not minted (forged) is
refused with `PRIVATE_LIVE_CAPABILITY_NOT_MINTED`.

**Grant.** A capability covers exactly one approval id, one workspace/channel, one YouTube channel id, one master sha256
and one metadata digest, and it has an expiry. Its absence means the dispatcher behaves exactly as in A5 (fixture only).

**Gate.** `liveGateProblems` and `a5DispatchProblems` check all of this immediately before dispatch, again inside the
send-intent transaction, and again at the final pre-network boundary. A LIVE approval passes only with a matching
capability. It must be YouTube only, with no `scheduleUtc`, and the metadata must be `privacyStatus: private` with
`publishAtUtc: null` (`PRIVATE_LIVE_META_NOT_PRIVATE_UNSCHEDULED`). There is no cross-platform fallback.

**Approval.** `approveRelease(..., { privateLive: true, ttlHours })` is the only way to create a LIVE approval. It needs
the trusted authority, a YouTube destination and no schedule, and the TTL must be in (0, 2] hours. Without
`privateLive`, a LIVE approval is still refused, as in A5.

**Worker.** `runA5PublishJob` accepts a non-fixture transport only when it is the pinned live instance the capability
was minted for. `AdapterBridge.upload` re-evaluates the capability for the approval before any byte is sent.

**Tests.** `packages/publishing/test/a6-private-live.test.ts` (6 tests, fixture remote through the real live executor):
- one approved private upload goes through `dispatchA5`, is read back as private, and is never sent twice;
- without the capability, nothing is sent;
- a capability for the wrong approval, master, metadata or channel, an expired one, one bound to another transport, or a
  forged one never passes;
- minting needs the owner, the trusted authority and a pinned transport; LIVE approvals need the private-live path, a
  short TTL and no schedule;
- a scheduled manifest under a live approval is refused;
- the worker refuses an unminted live executor and never reaches the network.

### S7 failure matrix: where each scenario is tested

| Scenario (A6 prompt) | Test (all FIXTURE) |
|---|---|
| remote 200/201 completion | `a5-r1` "only 201 Created is a verified create; 200 with an id is kept as an early id"; `private-canary` "PUT completes with 200 + id: the readback verifies it" |
| missing marker | `private-canary` "200 + id whose readback lacks our marker stays HELD"; `a5-r1` "ADOPT requires a readable object carrying this intent marker" |
| unknown ID | `a5-r1` "a 404 for a known id stays HELD"; `a5-security` "review P1-1: a known remote id that cannot be read back is HELD" |
| 401 after session | `private-canary` "401 on the PUT after the session is HELD (never a 2nd attempt)" |
| expired token | `private-canary` "token refresh failed: nothing consumed, nothing written"; `oauthLifecycle` test (RECONNECT_REQUIRED) |
| quota | `a5-security` "a definite quota refusal blocks the destination and is not retried automatically"; `private-canary` "definite refusal before any session (quota): NOT_UPLOADED" |
| process crash / stale lease | `a5-r1` "approval revoked or lease lost right before the network: definite BLOCKED, no initiate"; journal and early remote id persisted before the call (A1 publisher) |
| simultaneous claim | `a5-r1` "dispatches a publish_a5 job once and never retries; the A1 worker never claims it"; A1 atomic claim tests (`packages/core`) |
| tampering | `a5-security` "dispatch refuses when the spool copy was tampered after approval", "M189: spool swapped AFTER the gate"; `a5-r1` same-size swap |
| owner revoke | `a5-security` "expiry and revocation block dispatch"; `cpc-security` C23 |
| duplicate intent | `a5-security` "an approval bound to one intent cannot be replayed onto another"; `a6-private-live` "never twice" (ALREADY_VERIFIED) |
| successful upload reconciled without resending media | `private-canary` "200 + id but not readable yet: stays HELD; status later reads it back by id"; `a5-r1` reconcile by id |
| unknown effect → HELD, owner-only resolution | `a5-r1` "agents cannot resolve; ABANDON blocks for good and never re-uploads" |

### Why the live run through the general workflow is NOT_RUN in A6

`dispatchA5` also requires an owner-sealed plan authorization, a release approval and human playback, all in the same
database. The sealed publisher database has none of the planner records: plans live in the studio, which is
agent-writable. Bringing a plan authorization into the publisher safely needs a trusted import, like the CP-B binding:
re-derive it, show the subject, have the owner type a phrase, seal it with the publisher key. That import is a new
security surface. Per the prompt ("A6 live dispatcher PASS only if general workflow itself executes the approved action
... If no permission, keep implementation fixture verified"), A6 ships the capability FIXTURE_VERIFIED and does not
reuse the narrow canary path as new proof. **LIVE_PRIVATE_DISPATCH_VERIFIED = NO.**

## S8: fallback provider

| Candidate | Zero-cost path | Needs | Result |
|---|---|---|---|
| Gemini CLI | no verified zero-cost path for this use (official docs, 2026-12-07) | install + Google auth | BLOCKED (cost/approval) |
| Codex CLI | not installed | install + ChatGPT auth | BLOCKED (install/auth approval) |
| Antigravity | GUI only | not scriptable here | BLOCKED |

A failover is not claimed. The existing deterministic tests cover the failover logic (provider ledger: 1 call + 1 repair
across providers, sticky refusal, `WAITING_AGENT` when none is available; `tests/integration/production.test.ts`, `packages/production/test/agent-claude-cli.test.ts`).
**LIVE_FAILOVER_VERIFIED = NO (BLOCKED).**

## S9: OAuth lifecycle and scheduling

- **OAuth lifecycle:**
  - `oauthLifecycle` gives OK, RECONNECT_SOON or RECONNECT_REQUIRED for Testing-status 7-day refresh tokens, and
    `yt-verify` prints it.
  - The upload grant from CP-D (2026-12-06) is estimated to expire about 2026-12-13.
  - Revocation and expiry give `REFRESH_REVOKED_OR_EXPIRED` with a fix line (disconnect, then connect).
  - No consent-mode change, verification or API audit was submitted (each needs separate approval).
- **Owner OAuth checklist (decision, not done):**
  - stay in Testing and reconnect weekly; or
  - move to In production for personal use (unverified-app screen, 100-user cap); or
  - apply for verification (needed for public use of restricted scopes).
- **Scheduling:**
  - the contract is local time plus an IANA zone, resolved to UTC with a DST-gap policy;
  - the fixtures already cover America/New_York spring-forward and fall-back plus UTC and Asia/Ho_Chi_Minh
    (`packages/core/test/time.test.ts` A1-T13, `tests/integration/planner.test.ts` A3-T11);
  - private-live refuses any `publishAt`.
  - **NATIVE_SCHEDULING_LIVE = NOT_RUN.**

## S0: secrets, T12, test lanes

- **Secrets inventory (names only, no values read, nothing moved or rotated):**
  - user environment (HKCU) names `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OPENAI_API_KEY`;
  - publisher vault refs `wr/<ws>/<ch>/youtube/oauth` and `wr/<ws>/<ch>/youtube/analytics` (DPAPI-sealed, the agent
    cannot read them).
  - Proposal, needing the owner's approval:
    1. The publisher vault already holds the OAuth client, so the `GOOGLE_*` user variables are redundant. The owner
       may delete them from the user environment.
    2. WR does not use `OPENAI_API_KEY` (the $0 rule). The owner may revoke it at the provider and delete the variable.
    3. No secret is in Git: `scripts/secret-scan.mjs` passed on the final tree.
- **T12:** CLOSED 2026-12-07 14:31 (UTC+7): after the owner signed out and back in (interactive logon 13:39), the agent token (`whoami.exe /groups`) has no `S-1-5-32-544` entry at all, integrity Medium (S-1-16-8192), only `BUILTIN\Users`; the agent account is not a member of the local Administrators group.
  Earlier the same day the token still showed `BUILTIN\Administrators` as "Group used for deny only" (token from before
  the demotion).
- **Test lanes (CR-A5F-10):** the gstack check maps the repo lanes to `npm test` (vitest, all packages), typecheck, lint
  and build. The native PowerShell rehearsal (`scripts/native-boundary/cpc/rehearsal-fixture.ps1`, 24/24) and the
  owner-run native probes are not part of `npm test`. They are listed separately in the final handoff.
