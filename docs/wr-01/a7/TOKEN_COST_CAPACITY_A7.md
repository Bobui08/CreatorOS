# WR-01.A7: token, cost and capacity accounting (A7-39)

**Incremental cost of A7: $0.** No API key was billed and nothing was bought.

Every model call went through the owner's existing Claude Team subscription (Claude Code CLI login). The ledger refuses a run that would go to a paid API key: a session `ANTHROPIC_BASE_URL` trips the gate, so live calls run through `clean-env.sh`.

List prices below are the CLI's own estimate for the tokens used. They are **not charges**.

## Live model calls (owner-approved, one approval = one call)

All calls used `claude-code-cli`. The receipts are in `.tmp/a7-data/artifacts/_agent-receipts/` (local, not in the ZIP).

| Receipt (UTC) | Request / purpose | Outcome | Seconds | Output tokens | List price (USD, not charged) | Digest |
|---|---|---|---|---|---|---|
| 2026-12-08 09:49 | VIDEO_01 V4 script | OK | 33.2 | 5,074 | 0.088 | `c6b96536` |
| 2026-12-08 17:21 | Benchmark 01b (first) | OK | 51.8 | 7,851 | 0.141 | `6b5aeffa` |
| 2026-12-08 17:52 | 01b retry | TRANSIENT (no output used) | 62.8 | 10,747 | 0.179 | `a998bb47` |
| 2026-12-09 01:27 | B3 | OK | 46.2 | 6,877 | 0.131 | `2f10ba28` |
| 2026-12-09 02:48 | B4 r3 (blocked by the creative gate) | OK | 61.7 | 10,311 | 0.195 | `0d0f5466` |
| 2026-12-09 03:34 | B4 r4 (accepted technical benchmark) | OK | 56.4 | 8,140 | 0.124 | `aa8cf1f0` |
| **Total** | 6 calls | 5 OK | 312 s | 49,000 | **0.858 list, $0 charged** | |

**Also used:**
- One Antigravity canary (owner-approved, A7 S4) on the Google subscription. Evidence: `evidence/agy-canary-1/`; context overhead in `AGY_CONTEXT_OVERHEAD.md`.
- No Codex call: not installed and not approved.

**Re-renders cost no model call.** A STORYBOARD redo reuses the accepted SCRIPT receipt by input digest (SKIPPED; the receipt count stays the same). B4 V5 to V7 were rebuilt this way.

## Token optimisation in place

**Agent input is capped at 24,000 chars.**
- The director pack is budgeted to 6,500 chars; the lower-priority snippets are dropped first.
- Each pack file has a word cap: core 260, standards 110, format 120, role 70, primitive 55, hero 60, assets 60.
- The owner standards live in their own pinned `standards.md` (always sent) instead of raising the core cap.

**Calls and checks happen before spending:**
- A digest-bound dry run (`production agent-plan`) costs no call. It shows the exact input size before the owner approves.
- At most one LIVE call per input digest per provider.
- A cancelled request never re-runs on its old digest.
- Schema, creative-gate and wording checks run locally ($0) and stop a bad bundle before the render.

## Capacity (this PC, measured)

**Render:**
- A 30.9 s Short at 1080x1920 rendered in 226.8 s (herocheck, 2026-12-09).
- The B4 V7 storyboard plus render took about 4-5 min end to end.
- One heavy render at a time (HyperFrames lock). `LUMREELS_HF_SLOTS` is not forced.

**Plan:** 13 slots in 30 days (plan v2, at most 1 per day), with 3-5 owner hours per Short (`plan/CONTENT_PLAN_30D_A7.md`). The binding limit is owner playback and approval, not compute.

**Subscription:** Claude Team quota. One script call uses about 5-11k output tokens.

## Evidence that is local only (not in the ZIP)

- Master videos and agent receipts under `.tmp/`; their hashes are recorded in `video01b/QA_01B.md`.
- `wr.db` and `owner.key` are never copied.
