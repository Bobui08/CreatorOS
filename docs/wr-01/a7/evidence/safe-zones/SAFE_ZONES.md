# Vertical safe zones (A7 CR-01 / CR-05)

Source of truth in code: `packages/production/src/safe-zones.ts` (`PLATFORM_ZONES`, `REQUIRED_ZONE`).

| Platform | Covered from the top / bottom / left / right (px, 1080x1920) | Extra | Where the numbers come from | Official pixel values? |
|---|---|---|---|---|
| YouTube Shorts | 288 / 672 / 48 / 192 | — | Google Ads vertical safe-zone overlay (universal safe-zones PDF); pixel values as reported by third-party ad-spec sites | No (secondary reading of an official overlay) |
| TikTok In-Feed | 240 / 660 / 120 / 120 | action column 300 px from the right, below y 840 | TikTok Ads Manager safe-zone files; pixel values as reported by third-party ad-spec sites | No |
| Instagram Reels | 269 / 672 / 65 / 65 | — | Meta Ads Guide Reels safe zone (14 % top, 35 % bottom, 6 % sides) | Percentages are Meta's; pixels derived |

**Required zone** (no platform covers it): x 120–888 (x ≤ 780 below y 840), y 288–1248. WR's captions, brand mark and
AI disclosure must sit inside it. Visuals may use the whole frame.

Honest limits:
- These are **ad** safe zones. They reserve room for a call-to-action, so for organic posts they are conservative.
- The pixel values were collected by web search on 2026-12-11 from secondary sites that read the official overlays.
  Nobody measured the overlays on a real phone. Before a public release the owner should check one frame on each app.
- Platforms change their UI. Update `PLATFORM_ZONES` (with its source) when they do; the tests derive the zone from
  that table.
