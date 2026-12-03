# WR-01.A2 — Cost and license register (update of `docs/wr-01/a0/COST_AND_LICENSE_REGISTER.md`)

**Additional operating cost in A2: $0** (`EXTRA_COST=0`). No paid API was called, no tool or plan was purchased, and no API key was created or used.

## Dependencies
| Package | Version | License | Change in A2 | Cost |
|---|---|---|---|---|
| zod | 4.6.7 | MIT | New direct dependency of `@wr/research` and `@wr/service`. Already in the lockfile via `@wr/contracts`, so nothing new was downloaded. | $0 |
| Everything else | unchanged (see the A1 lockfile) | — | none | $0 |

## Data sources used for the real dossier (read-only, 2026-12-03)
| Source | Access | Cost | Terms note |
|---|---|---|---|
| Pew Research Center, St. Louis Fed, MBO/Beeline release, OpenAI and Marketing Dive articles, Epidemic Sound report | public web pages, read once | free | Bounded paraphrase and short facts only; no full-text copies stored |
| Official pricing, affiliate and policy pages (OpenAI, Anthropic, Notion, Zapier, Make, n8n, Descript, ElevenLabs, Ollama, LM Studio, Obsidian, OBS, Google/Gemini, CapCut, YouTube Help) | public pages | free | Prices recorded with retrieval time; must be re-verified on recording day |
| GitHub REST API | unauthenticated public API, 21 requests (60/h limit) | free | Repo metadata and releases only; no code fetched or executed |
| Hacker News (Algolia search API, Firebase item API) | public APIs | free | Story and comment IDs and scores; paraphrased pain points; usernames not stored |
| Search engine results | snippets only (SEARCH_ONLY class) | free | Not treated as verified |
| YouTube | **not accessed** (POLICY_BLOCKED / AUTH_REQUIRED) | — | Owner manual capture template provided |
| Reddit | **not accessed** (D-07 manual only; search tool refuses the domain) | — | — |
| vidIQ, Social Blade | **not used** (excluded by policy) | — | — |

## Affiliate programs (terms read; no enrollment, no links created)
ElevenLabs, Make, n8n and Descript terms were recorded as evidence. Notion's program is closed to new affiliates. All monetization stays `POTENTIAL_UNVERIFIED`, with no commission or revenue figures projected.

## Canaries
S1 and S2 were not dispatched (`evidence/s0/canary/CANARY_PLAN.md`), so there was no model usage and no cost.
