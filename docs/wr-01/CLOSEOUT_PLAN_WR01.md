# WR-01 closeout plan (reviewed 2026-12-11)

WR-01 began 2026-12-03 and covers phases A0–A7 plus the A7 recovery. The engineering is done and green: Vitest 868/868, Playwright 42/42, 16/16 RCV mutants killed.
Three goals are still unproven:
1. A video that reaches the creative target.
2. One real private upload.
3. A committed final state.

Everything else is either an owner decision or a backlog item that WR-01 does not need.

## 1. Finish line: these items close WR-01

| # | Item | Who | Time needed | Earliest |
|---|---|---|---|---|
| 0 | Local commit of the uncommitted work since `3a7d055` (VIDEO08 V1–V4, A7 recovery, RCV-01..05; about 81 paths). Secret scan first; no push | owner says yes, agent commits | 10 min | 2026-12-11 |
| 1 | a7-05 r3 production: 2 receipts, SCRIPT, one authoring session, render, QA, independent review (`a7/recovery/new-topic/APPROVAL_PACKAGE_A7_05_R3.md`) | owner: `claude auth status`, 2 commands, 2 approval lines (about 10 min). Agent: the rest | 2–3 h wall time | 2026-12-12 after 09:00 (CLI account weekly reset) |
| 2 | Owner playback of the a7-05 MP4 with sound, recorded as HUMAN_PLAYBACK | owner | 10 min | 2026-12-12 midday |
| 3 | One live private upload and readback (A7-19, `LIVE_PRIVATE_DISPATCH_VERIFIED`): install publisher S16, `import-plan` plan v2, `scope-init` + `yt-connect`, `slot-bind` → `slot-upload` (private, exact phrase) → `slot-status` | owner runs the commands, agent prepares and checks | 45–60 min | 2026-12-12 afternoon or 2026-12-13 |
| 4 | YouTube grants renewed (expire 2026-12-16 14:32Z = 21:32 Bangkok). Item 3's `yt-connect` renews them | owner | in item 3 | before 2026-12-16 |
| 5 | Final WR-01 handoff + one ChatGPT final review package; final flags | agent | 1 h | right after items 1–3 |

**Target date: WR-01 closed on 2026-12-13.**
Latest, if one quota or approval round slips: 2026-12-15, still before the grant expiry.

### Rule that stops the loop (needs the owner's yes)
a7-05 is the last creative iteration inside WR-01:
- Review ≥ 8/10 and owner playback PASS: CREATIVE_TARGET_MET = YES.
- Below 8: at most ONE revision session (its own approval).
- Still below 8 after that: WR-01 closes as ACCEPTED_WITH_LIMITATIONS, and creative quality becomes ongoing channel operations, not more WR-01 engineering.
- No further code-only rounds before a video exists.

Which video goes to the private upload test:
- a7-05 if it passes playback;
- otherwise B5 (`a7-01-video01b5`, master sha `478ac075…abcd`). B5 is rated fit for a PRIVATE test only and has a known factual error at 26.9–29.5 s. It is never to be made public.

## 2. Decisions to close now (owner yes/no; no work in WR-01)

| Item | Proposal |
|---|---|
| Public publishing (A7-25) | OUT of WR-01. Separate phase with its own approval and audit |
| macOS acceptance (A7-35) | UNSUPPORTED for the publisher (Windows-only by design). Studio on macOS: deferred until a Mac exists |
| Facebook / Composio (A7-27) | Deferred (needs a Page, app review, OAuth) |
| Fallback providers: agy paid-credit guard, Codex (A7-13/14) | Deferred; WR-01 runs Claude-subscription-only |
| Revenue, learning from real analytics (A7-23/24) | Needs public videos; after go-live |
| VIDEO08 | Closed at V4 (7.5/10), no V5 (already decided) |
| Plan v2 dates (first slot Mon 12-14) | Shift the start date, because public publishing is out of WR-01. Choose when the publishing phase starts |
| HOLD slots a7-02, 03, 07, 09… | Content operations (accounts, captures, rewording), not WR-01 |

## 3. Backlog (small, not blocking; after WR-01)
- `receipt add` reports only "validation failed"; it should name the field and the limit.
- A7-32: per-channel quota test with two live channels; this waits for a second connected channel.
- A7-33: slot-binding and failover panels in the dashboard.
- A1 test R-09 is timing-sensitive under load; make its clock deterministic.
- B5 fact `f-limits` ("a person writes and reviews the code") is wrong; it must be fixed before any non-private use.
- Native S12 ACL probes and a clean-install/rollback run (A7-03/17/34/36); these come with the next native deploy.

## 4. Why this took long (so it does not repeat)
- About half of the calendar time went to waiting on quota. Two accounts hit weekly limits, and one SCRIPT call was spent on a weekly-limit failure. Live calls now start only after `claude auth status` confirms the account, and the request caps its own sessions.
- Each video review produced more code fixes before a new video existed: VIDEO08 V1–V4, then the CR and RCV rounds. The rule in §1 ends that loop.
- Gaps in the evidence (manual screenshots, archive images) needed owner steps. Captures are now automated from live pages.
