# A7: creative profile rev 2 vs the Creative Production Bible (owner decision 7, 2026-12-08)

Source: `WORK_REWIRED_CREATIVE_PRODUCTION_BIBLE.md` v1.0.0, sha256 `feb86cc9ecae1f52669e29ee1922c77a4c313d932185b4b23184037f30778ead` (raw research, kept local, not committed).
Profile: `creative-profile-wr-v2.json`, revision 2, digest `56e2c71d8ae11d0a3533af3b95ebb80bd8f01b9aab9ff9fa4025be2813f93e01`, 7,356 canonical chars (cap 9,000). It records the Bible hash in `sourceDoc`.

The profile is a condensed set of rules, not a copy of the 54 KB Bible. Token cost matters, because every SCRIPT call sends it. Rules the script agent cannot act on stay with the stage that enforces them.

## Where each Bible section lives

| Bible section | In profile rev 2 | Enforced elsewhere |
|---|---|---|
| 01–03 Brand, positioning, audience | `positioning`, `audience` (owner hypothesis 25–44), `tagline` | — |
| 04 Pillars | `pillars` P01–P04 | plan slots carry the pillar |
| 05 Opportunity gates | — | research import + plan HOLD/READY |
| 06 Formats | `formats` A/E/F/B (owner pick). C/D/long-form are not in A7 | — |
| 07 Hook system | `hookRules` (frame-0 ≥85% opacity, no throat-clearing, 12–16 words, the 8 hook families without the $20 example) | bundle rule `hook.endSec ≤ 3` (schema) |
| 08 5-beat spine, visual reset | `structureRules` | — |
| 09 Script rules, `say` fields | `scriptRules` | — |
| 10 Claims and cost truthfulness | `evidenceRules` (banned claims, rejected stats, Team-plan rule, cost separation) | claims need `sourceIds` (bundle schema); human claim check |
| 11 Colour system | `brand` + `palette` (all 8 tokens), lime ≤12% | — |
| 12 Typography | `brand.fonts` (5 fonts), floors in `visualRules` | LumReels font allowlist (`fontcheck`) at render. `fontsVerified=false` until the renderer confirms them |
| 13 Safe zones | `visualRules` (stage x72–936, y192–1460) | bundle `safeZones` |
| 14 Motion | `visualRules` (30 fps, timing, ≤3 movers, no flicker) | engine fps pin |
| 15 Captions | `visualRules` + `captions` | — |
| 16 Proof primitives, axes at 0 | `evidenceRules` | — |
| 17 Voice | `audioRules` + `captions.wpmTarget` 170–195 | TTS stage (Kokoro) |
| 18 Music | `audioRules` (styles by pillar, gain 0.10–0.16, no music in blind tests) | — |
| 19 SFX | `audioRules` (3–8 cues, ≥2.5 s apart) | — |
| 20 Loudness | `audioRules` (-14 LUFS ±0.5, ≤-1.5 dBTP, AAC 192k/48k) | QA gate measures the master (ebur128) |
| 21–25 Engine, categories, capture, authoring, templates | — | production pipeline and engine pin; not script-agent inputs |
| 26 Titles and metadata | `hookRules` (48–65 chars, banned clickbait) | publish manifest/description review by the owner |
| 27 First frame | `hookRules` (frames 0–15 as poster) | — |
| 28 CTA / cluster funnel | `structureRules` (bridge only once the long-form exists) | — |
| 29 Monetization, FTC | `audioRules` (disclosure), `formats.E` (an affiliate never picks the winner) | plan monetization mapping; active monetization = NONE |
| 30 Policy, YPP, synthetic disclosure | `evidenceRules` (YPP dates), `scriptRules` (no regulated advice) | owner playback, altered-content setting at upload |
| 31 Licensing | `audioRules` (no non-commercial voice) | rights receipts gate (A4) |
| 32–33 Technical and human QA | — | QA stage + owner playback (never auto-PASS) |
| 34–35 Cadence, analytics | — | plan, analytics (A6) |
| 36 Versioning | `revision` + `sourceDoc.sha256` | owner sets each revision |

## Conflicts resolved toward the Bible (rev 1 → rev 2)

| Rule | rev 1 | rev 2 (Bible) |
|---|---|---|
| Lime area | ≤10% | ≤12% |
| Caption chunk | 28 chars per line | ≤32 chars per chunk, 3–6 words, 2 lines |
| SFX density | 1.5–2.5 events per 10 s | 3–8 cues per Short, ≥2.5 s apart |
| Music under voice | -20 to -24 dB | gain 0.10–0.16 (≈ -22 to -18 dB) |
| Fonts | 3 | 5 |

Owner overrides: H07 "$20 plan" hook example dropped (decision 2, slot 02). Audience 25–44 adopted as a hypothesis (decision 3).

## The profile reaches every provider

`AppService.agentScript` builds one input with `productionAgentInput(req, this.creativeProfile(scope))` and sends the same text to each provider in the failover order: FIXTURE, Claude, then Antigravity. The provider ledger keys on that input digest, so a profile change creates a new digest and never reuses an old bundle. Pilot scripts are not a separate path. Test: `tests/integration/a7-creative-profile.test.ts` (5/5, including the rev 2 test).

Schema change (A7, backward compatible): optional `structureRules`, `scriptRules`, `evidenceRules`, `brand.palette` (≤10 tokens), `sourceDoc`; fonts ≤5; cap 9,000 chars. Rev 1 profiles still validate, and their prompt input is byte-identical.
