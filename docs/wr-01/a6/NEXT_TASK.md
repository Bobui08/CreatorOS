# NEXT_TASK (after WR-01.A6)

A6 status: **A6_READY_WITH_LIMITATIONS**, waiting for one ChatGPT review. **WR-01.A7 is NOT_STARTED** and must not
start without the owner's explicit GO.

## Open owner steps (from A6)

1. Round 2: watch the pilot MP4 in full. (T12 sign-out/in done and verified 2026-12-07.)
2. Round 3: DONE 2026-12-07 (S13 installed, lifecycle OK, read-only consent live, sync refused: 403 accessNotConfigured).
3. Round 4: DONE 2026-12-07 (API enabled; sync OK: `day` 28 rows of 0, 6 reports NO_ROWS; 280 values imported).
4. Decide the OAuth mode before the upload refresh token expires (about 2026-12-13).

## A7 backlog candidates (not approved)

- Trusted plan-authorization import into the sealed publisher DB, so the general dispatcher can run one owner-approved
  private upload live (would make LIVE_PRIVATE_DISPATCH_VERIFIED possible).
- A fallback provider with a verified zero-cost path, then one live failover test.
- Topic research for candidates 2 and 3 (CONTENT_LEARNING_AND_PLAN §5), facts first.
- Owner decision on public publishing; until then the feedback loop stays NOT_READY.
- Real scheduling only after public publishing is approved.
- Publisher network errors: report the sanitized `cause.code` (e.g. ECONNRESET, ETIMEDOUT, ENOTFOUND) next to
  `FETCH_ERROR:TypeError`. A6 round 4 hit a bare `FETCH_ERROR:TypeError` during the token refresh/readback (before any
  Analytics request) while the same hosts were reachable from the agent shell; this needs a publisher release, so it was
  deferred.

Still not allowed without separate approval: public upload, real scheduling, OAuth consent-mode change, API audit,
owner DB v3 migration, remote push.
