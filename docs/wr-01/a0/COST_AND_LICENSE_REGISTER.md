# WR-01 A0 — Cost & License Register (checked 2026-12-03)

Policy: **$0 incremental**. No paid fallback. Usage marked UNKNOWN is not $0: the affected integration stays disabled until its cost can be bounded.

## 1. Services / APIs
| Item | Free terms found | Evidence | Verified on owner account? | Default state |
|---|---|---|---|---|
| Composio developer platform "Hobby" | $0, 100K tool calls/mo (≤20K on Composio-managed apps), pauses at cap | VENDOR-MKT page | NO (UNKNOWN) | disabled until account tier is confirmed read-only |
| Composio "for you" Free | 10K calls/mo, 10 linked accounts/app | VENDOR-MKT | NO | not chosen |
| YouTube Data API | default quota: 10,000 units/day + upload bucket 100/day; no audit needed within default | DOC_ONLY | NO | disabled |
| YouTube Analytics API | quota UNKNOWN | — | NO | disabled |
| Meta Graph API | no fee stated; 30 API Reels/24 h | DOC_ONLY | NO | disabled |
| TikTok Content Posting API | $0 but unaudited = private only | DOC_ONLY | NO | **MANUAL_REQUIRED** |
| Upload-Post | Free excludes TikTok; TikTok from $24/mo | DOC_ONLY | — | rejected (cost) |
| Buffer | Free + TikTok + API only in search results | SEARCH_ONLY | — | candidate for A1 read-only verification |
| Claude Code (existing subscription) | consumes plan quota; flips to metered if an API key is present | DOC + local | auth mode not verified by a call | DISABLED_UNTIL_SMOKE |
| Antigravity agy (existing plan) | AI credits; `useG1Credits` can spend paid credits | DOC | NO | DISABLED_UNTIL_SMOKE |
| Codex | not installed | local | — | NOT_INSTALLED |
| edge-tts (LumReels fallback voice) | free online Microsoft service; terms are Microsoft's | DOC | — | excluded from release audio unless owner accepts (D-06) |
| Electricity / disk / hardware | not free; A0 renders used ~106 s wall time on an i5-11400H | measured | — | tracked in A4 |

## 2. Software licenses (code)
| Component | License | Use | Risk |
|---|---|---|---|
| LumReels | MIT | external engine, unmodified | none |
| HyperFrames 0.9.102 | Apache-2.0 | via LumReels | NOTICE retention if redistributed |
| GSAP | GSAP Standard "No Charge" license (commercial OK, not OSI) | via LumReels runtime | redistribution terms; we do not redistribute |
| three.js, puppeteer-core, MCP SDK, zod, fastify, react, vite, vitest | MIT / Apache-2.0 | planned deps | none |
| playwright | Apache-2.0 | tests | none |
| better-sqlite3 | MIT | proposed DB driver | native prebuilt binary |
| @composio/core | ISC | publisher SDK | hosted service terms apply separately |
| Postiz app / agent | **AGPL-3.0** | reference only | do not copy code |
| upload-post-mcp | MIT | not used | — |
| edge-tts | LGPL-3.0 | LumReels optional | dynamic use only |

## 3. Media / model rights (for commercial monetized use)
| Asset class | Source in plan | License / basis | Status |
|---|---|---|---|
| Fonts (25 families) | LumReels `engine/fonts` from @fontsource | SIL OFL 1.1 | CLEAR (embedding in video is OK) |
| Music beds | LumReels synthesized (`engine/audio/music.mjs`) | generated locally by MIT code | CLEAR (verify no samples in A4) |
| SFX | LumReels synthesized (`engine/audio/sfx.mjs`); `engine/audio/samples/` holds only locally generated previews (`samples.mjs`, git-ignored) | generated locally by MIT code | CLEAR (confirm no imported samples in A4) |
| English voice | Kokoro-82M | Apache-2.0 (weights per model card) | CLEAR pending A4 model-card check |
| Vietnamese voice (VieNeu) | not needed for US English pilot | Apache-2.0 package; weights per card | n/a |
| Product demo footage | owner's own screen recordings | owner copyright | REQUIRED for any product claim (FR06) |
| Third-party logos/screenshots in demos | product UIs | fair-use/trademark → case by case | rights manifest entry required, else BLOCK |
| Competitor content | research only | not reused | never copied (FR03) |
| Voice clones | LumReels `voice-add --consent` | owner's own voice only | consent record required |

## 4. Disclosure obligations captured for QA (FR07/FR08)
YouTube `containsSyntheticMedia` for realistic altered or synthetic content (an AI-written script alone does not trigger it); TikTok `is_aigc` + commercial content toggles; Meta "AI info" / `is_ai_generated`; FTC: affiliate or material connections disclosed on-screen and in audio, not only in the description. Sources are in TRACK_B §5.
