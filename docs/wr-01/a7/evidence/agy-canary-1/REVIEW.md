# A7 agy canary v2: receipt review (2026-12-08)

- Owner-approved run: `--approve f9facb45…db69` (profile `wr-creative` rev 2, digest `56e2c71d…3e01`, prompt `production-script-prompt/2`, input 9,934 chars, settings `feb6c8e6…46f1`).
- Ledger: `claude-quota-sim` QUOTA (fixture, no Claude call), then `antigravity-cli` **OK** at attempt 1. One live call, no repair. Wall time 91.1 s (agy 88.5 s), exit 0.
- Usage (agy fields, never summed): inputTokens 19,001; outputTokens 10,844; thinkingTokens 7,498; cacheReadTokens 14,251. Subscription quota only (`useG1Credits` false), EXTRA_COST $0.
- Outcome: **USABLE_OUTPUT**. The bundle passed `CreativeBundleSchema` + the cross-field rules (A6 got INVALID_OUTPUT on prompt v1).

## Technical check against profile rev 2 (mechanical, by the agent)

| Rule | Bundle | Result |
|---|---|---|
| 5-beat spine 0-3 / 3-12 / 12-34 / 34-46 / 46-52 s | b1 0-3, b2 3-12, b3 12-34, b4 34-46, b5 46-52 | PASS |
| Hook ≤ 3 s, ≤ 16 spoken words | 9 words, 0-3 s | PASS |
| 170-195 WPM | 153 words / 52 s = 177 | PASS |
| Banned claims and rejected stats | none (the only "subscribe" hit is the note "zero generic subscribe filler") | PASS |
| Palette, safe zones | carbon/surface/lime ≤12%/coral/amber named; safe zones 192/460/72 | PASS |
| Music | news/tense, gain 0.13 (in 0.10-0.16) | PASS |
| Disclosures | AI-assisted script, synthetic local voice, no affiliate | PASS |
| CTA | specific, no generic "subscribe" | PASS |

## Limits

- The canary topic is a placeholder (`canary:agy-fallback-2`, claim source `c1`). The output was never rendered or published. It is not one of the 13 slots.
- **Creative QA is NOT done.** Hook strength, wording and claim accuracy need the owner's read; the agent does not self-pass creative quality.
- The token counts differ from A6 (input 28,571 then, 19,001 now, though our input grew from 396 to 9,934 chars). Most input is agy's own harness. One sample does not explain the difference, and no cause is claimed.
