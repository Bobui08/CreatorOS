# WR-01.A5 — Token and cost report

**EXTRA_COST = $0 actual.** Nothing was bought, upgraded or billed:
- no paid API, credits or subscription change;
- Composio was not connected: no account, no key, no calls;
- no YouTube, Facebook or TikTok API calls;
- no Claude canary 2 dispatch;
- extra usage (credits) is disabled on the account.

All work ran inside the owner's existing Claude Team plan (Claude Code desktop, model Opus 5.5).

## Agent calls

| Call | Purpose | Tokens | Notes |
|---|---|---|---|
| Main session | S0–S9 orchestration, code, tests, docs | Not exported exactly. Context at checkpoint: ~164k of 400k after one compaction. | Plan meter at 15:05 local: 5-hour window 35%, weekly 77%. |
| Track R (subagent) | S3 capability research (docs only, read-only web fetch) | UNKNOWN (the subagent stopped at the 5-hour quota; its files were already written) | 78 claims with source URLs in `evidence/capability/` |
| Track P (subagent) | S2/S4/S5/S6 adapters, metadata engine and 59 tests | ~208k | Hit the 5-hour quota once and was resumed after the reset (no billing) |
| web-fetch verifier (subagent) | Independent re-check of the YouTube privacy and quota facts | ~24k | Found that the unverified-project private lock was removed, and the `videos.insert` bucket |
| Security reviewer (subagent) | Fresh independent review (T27), then a re-review of the fixes | 202,520 (review: 36 tool uses, ~5.4 min); 236,624 reported after the re-review (10 tool uses, ~1.3 min). The second figure appears to be cumulative for the resumed agent, so the re-review alone cost ~34k | Read-only. It was given the file list and the intended security properties, not our conclusions |

## Unknowns and honesty notes

- Exact per-call token counts for the main session and Track R are **UNKNOWN**: the app does not export a per-turn token ledger. No savings figures are claimed.
- The quota interruptions cost wall-clock time, not money.
- The ~208k figure for Track P is the subagent's reported usage, not an invoice.
- Paid alternatives that were rejected or deferred: none were trialled. Composio's free tier was documented but not used, because the YouTube upload would stage the MP4 in Composio's S3 with UNKNOWN retention, and `publishAt` and the synthetic-media disclosure are missing there.
