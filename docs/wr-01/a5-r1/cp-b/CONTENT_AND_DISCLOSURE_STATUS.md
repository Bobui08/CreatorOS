# CP-B.S2: content accuracy and platform disclosure

Reused from the A4.R1 content QA: `docs/wr-01/a4-r1/PILOT_V2_REPORT.md`, sections "Facts" and "Script / beat table". Those sources are Microsoft Support pages read on 2026-12-04. The scene was re-checked on 2026-12-05.

## Claims

| Claim (time) | Source | Status |
|---|---|---|
| Win+V opens clipboard history (6.4 s) | MS keyboard shortcuts | VERIFIED |
| Off by default; first time, select Turn on (9.45 s) | MS shortcuts + clipboard page | VERIFIED |
| Keeps the last 25 copies (13.4 s) | MS clipboard: limited to 25 entries | VERIFIED |
| Pick any of them (17.3 s) | MS clipboard: paste multiple items | VERIFIED |
| Pin the ones you reuse (20.4 s) | MS clipboard | VERIFIED |
| Restart clears the list; pinned items stay (22.6 s) | MS clipboard | VERIFIED |
| **Clear all leaves your pins alone** (26.7 s) | MS clipboard: clear everything except pinned items. **Fixed in V2**: V1 implied that Clear all removes everything | VERIFIED. Nuance recorded in the A4.R1 report |
| "Ctrl+V pastes only the latest" (17.5 s) | General single-slot clipboard behaviour, used as a contrast | Not a sourced claim; accurate |

Not claimed: recovering copies made before history was turned on, device sync, size limits, views, retention or virality.

## Presentation

| Check | Status |
|---|---|
| Simulated UI is labelled | YES. An "Illustration" tag is shown 9.25–29.4 s, the whole time the Win+V panel is on screen. The keyboard and message card are clearly stylized graphics |
| Not presented as a real screen recording or product demo | YES. Demo is `UNAVAILABLE`; nothing was captured from a real desktop |
| No personal data or credentials | YES. Sample strings are invented (see the rights matrix) |
| No misleading claims | YES, per the table above. No performance or retention claims |

## YouTube disclosure ("Disclosing use of GenAI content", re-read 2026-12-05)

| Item | Classification | Agent finding | Who decides |
|---|---|---|---|
| `containsSyntheticMedia` (AI use setting) | **Owner decision.** YouTube requires disclosure only for realistic altered or synthetic content: a real person saying or doing something, real events or places altered, realistic scenes that never happened, or AI music as the main focus. Animated, non-realistic content is listed as exempt | The video is fully animated with a stylized UI; the voice is synthetic but clones no real person. **Disclosure does not appear to be required.** Setting `true` voluntarily is allowed and conservative | Owner |
| `selfDeclaredMadeForKids` | **Mandatory declaration**; the value is the owner's legal statement | This is a Windows productivity tip for general and adult users. Being animated does not make it made for kids. The agent suggests `false` | Owner |
| `hasPaidProductPlacement` | **Mandatory to send explicitly**. Since 2026-11-16 the API has no default | No sponsor; Microsoft is not a sponsor. Suggested `false` | Owner |
| Privacy | Fixed by the canary scope | `private`, no `publishAt` | Locked |

**Content QA: PASS (reused, SHA-256 unchanged). Disclosure: REVIEWED; the 3 owner values are pending.**

**Owner values (2026-12-05):** `containsSyntheticMedia=false`, `selfDeclaredMadeForKids=false`, `hasPaidProductPlacement=false`. Disclosure: **PASS**.
