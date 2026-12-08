# A7 S4 — Antigravity context overhead and usage semantics (CR-A7-03)

Source: the A6 live canary receipt `docs/wr-01/a6/evidence/agy-canary-1/canary_receipt.json` (one real call on 2026-12-07, owner-approved). No new call was made for this analysis.

| Quantity | Value | Where it comes from |
|---|---|---|
| Our task text (prompt v1) | 396 chars (~100 tokens) | `productionAgentInput` v1 |
| JSON schema passed with `--json-schema` | 5,752 chars (~1.5k tokens) | `z.toJSONSchema(CreativeBundleSchema)`, measured 2026-12-08 |
| Reported `inputTokens` | 28,571 | agy usage block |
| Reported `cacheReadTokens` | 45,021 | agy usage block |
| Reported `outputTokens` / `thinkingTokens` | 14,530 / 8,243 | agy usage block |
| Output bytes kept | 10,648 | receipt |
| Wall time | 151.8 s, exit 0 | receipt |

Reading (inference, labeled as such):
- Our own text plus the schema are under ~2k tokens. Most of the ~28.6k input tokens, and the 45k cache-read tokens, come from the CLI's own agent harness: its system prompt, tool definitions, and context added by the agent loop. We do not control or see that text. Repeated turns of one `--print` run can also be counted more than once.
- `cacheReadTokens` and `inputTokens` are separate fields. They are **not added together** (the A7 rule is never to sum overlapping usage fields). Whether the cache reads overlap the input count is not documented in the receipt, so no total is claimed.
- So not all of the overhead can be removed. Prompt v2 adds ~2.8k chars (rules + example + profile, 3,227 chars without a profile). That is small next to the fixed harness overhead, and it targets the real failure: the v1 output was valid JSON for the schema but broke cross-field rules (INVALID_OUTPUT).
- The cost is subscription quota only (free plan, `useG1Credits` must be false). EXTRA_COST stays $0. Quota use is recorded per call in the ledger and is never presented as a dollar figure.

What A7 changed (FIXTURE-verified): prompt v2 with `CREATIVE_BUNDLE_RULES` + `CREATIVE_BUNDLE_EXAMPLE` + the profile. INVALID_OUTPUT rows now keep bounded, redacted diagnostics (kind, field paths, rule messages, a 4,000-char excerpt). The next real canary (`scripts/a7-agy-canary.ts`) needs one exact owner approval. Its receipt will show whether v2 reaches USABLE_OUTPUT.

Side finding: the agy `settings.json` hash changed since the A6 canary (`feb6c8e6…` then, `6cc8a257…` now). The current file fails the `useG1Credits must be false` check, so the canary gate refuses until the owner fixes it.
