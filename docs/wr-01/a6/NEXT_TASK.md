# NEXT_TASK (after WR-01.A6)

A6 status: **ACCEPTED_WITH_LIMITATIONS** (ChatGPT final review, 2026-12-08; handoff "Closure" section). The phase is
closed. **WR-01.A7 is NOT_STARTED** and starts only when the owner sends the Full Execution Prompt A7.

Expected next phase: WR-01.A7 — Full Integration, Autonomous Publishing & Production Release (unified final execution).
Rules carried over: one major phase, one full prompt; self review, self fix, self retest; one final handoff, one ChatGPT
review; token optimization first; EXTRA_COST $0; do not redo modules that already have valid evidence.

## Owner timer

- Weekly re-consent of both YouTube grants (Testing mode) before about **2026-12-14 16:31Z**:
  `Invoke-Pub yt-connect wr01 yt-canary --renew` and `Invoke-Pub yt-analytics-connect wr01 yt-canary --renew`, from the
  elevated shell started through Task Manager `cmd.exe /d` with the preset `PSModulePath`. Never disconnect analytics
  just to extend a grant.

## Review findings to carry into A7

| ID | Finding |
|---|---|
| CR-A7-01 | Complete trusted plan slot -> release approval -> publishing intent -> real dispatcher. |
| CR-A7-02 | Validate Creative Intelligence V2 on new topics through the general production path, not pilot-specific scripts. |
| CR-A7-03 | Complete usable Antigravity failover; preserve validation diagnostics (keep the rejected output and its schema issues, state the cross-field bundle rules in the input, check context overhead, one new bounded canary with owner approval). |
| CR-A7-04 | Verify real US market demand and finalize the 30-day plan (W1-1 replaced; research the 5/5/3 split). |
| CR-A7-05 | Resolve OAuth long-term operations and accurate lifecycle status. |
| CR-A7-06 | Verify retention and revocation deadlines even when Analytics status is not manually opened. |
| CR-A7-07 | Verify native security under S14 or its reviewed successor for the new dispatcher scope. |
| CR-A7-08 | Synchronize stale supporting documents and create one canonical capability matrix. |
| CR-A7-09 | Verify the live Analytics dashboard and complete the data-driven feedback path when enough real data exists. |
| CR-A7-10 | Complete Windows/macOS acceptance, cross-platform publishing readiness, operational recovery and production release. |

Also open (from A6): publisher network errors should report the sanitized `cause.code` next to `FETCH_ERROR:TypeError`
(needs a publisher release).

Flags kept at closure: PUBLIC_PUBLISHING_READY=NO, LIVE_PRIVATE_DISPATCH_VERIFIED=NO, LIVE_FAILOVER_VERIFIED=PARTIAL,
REAL_PLAN_READY=PROPOSED, REAL_FEEDBACK_LOOP=NOT_READY, FACEBOOK_LIVE=BLOCKED, TIKTOK=MANUAL_REQUIRED, MACOS=NOT_RUN,
EXTRA_COST=$0.

Still not allowed without separate approval: any upload, public upload, real scheduling, OAuth consent-mode change,
API audit, owner DB v3 migration, remote push.
