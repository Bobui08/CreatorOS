# NEXT_TASK (after WR-01.A6 unified completion)

A6 status: **A6_READY_WITH_LIMITATIONS** (handoff §0). **WR-01.A7 is NOT_STARTED** and must not start without the
owner's explicit GO.

## Open owner steps (round 5, grouped; commands are given in chat)

1. DONE 2026-12-07: owner watched V2, ACCEPTABLE_FOR_PILOT (not a public-release approval).
2. DONE 2026-12-07: Antigravity canary ran once: failover routing OK, fallback output INVALID_OUTPUT (PARTIAL).
3. DONE 2026-12-07: S14 installed, S12 retired, `yt-verify` OK (refresh valid until about 2026-12-13T11:19Z).
4. DONE 2026-12-07: both grants renewed (`--renew`). Next re-consent before about 2026-12-14 16:31Z.
5. Decide the W1-1 (Win+V) slot and approve or change the 30-day plan (`CONTENT_PLAN_30D.md`).
6. Only if 1 to 5 pass and the owner wants it: a separate, exact approval for one private upload.

## A7 backlog candidates (not approved)

- The publisher command that turns one imported plan slot into release approval + intent + private dispatch (the
  trusted import itself is built in A6), then one live private dispatch: LIVE_PRIVATE_DISPATCH_VERIFIED.
- Antigravity canary v2 (new owner approval): keep the rejected output and its schema issues, state the cross-field bundle rules in the input, then one more call (LIVE_FAILOVER_VERIFIED).
- Owner decision on public publishing; until then the feedback loop stays INSUFFICIENT_DATA.
- Real scheduling only after public publishing is approved.
- Publisher network errors: report the sanitized `cause.code` next to `FETCH_ERROR:TypeError` (needs a publisher
  release).

Still not allowed without separate approval: public upload, real scheduling, OAuth consent-mode change, API audit,
owner DB v3 migration, remote push.
