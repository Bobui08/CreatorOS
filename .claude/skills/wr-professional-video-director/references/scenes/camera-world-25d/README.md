# camera-world-25d (WR video07)

**Purpose.** A 2.5D camera world: a perspective floor grid, depth layers (bokeh, glow, grain), proof pictures as cards
in space, and a camera that dollies between beats. Hand-authored for WR video07 (score 6.8/10 in the A7 review).

**Source.** `index.html` is the composition exactly as WR assembled it for video07: it reads `WR.beats`, `WR.media`,
`WR.totalSec` and only renders inside a WR-assembled scene (it has no fallback data). `sfx.json` shows beat-tied SFX.
`preview.jpg` is the real LumReels render of the assembled scene (WR captions and brand on top).

**Techniques.** `perspective` + `rotateX` floor with a masked grid; layered parallax by depth; camera keys from measured
beats; a proof chart shown as a card with a shadow; kinetic label pairs.

**Rights.** Original work for WR-01. The chart pictures were owner captures for that request.

**Known weaknesses (from the review).** Several beats reuse the same card composition; proof pictures are small in places;
the payoff is a text card. Learn the camera and depth, not the layouts.
