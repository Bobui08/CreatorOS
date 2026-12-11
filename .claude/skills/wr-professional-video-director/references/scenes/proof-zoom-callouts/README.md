# proof-zoom-callouts

**Purpose.** Make a real proof picture (a terminal, a test run, an app screen) the hero of a beat, then guide the eye to
the one line that proves the claim. This is how a required proof picture is SHOWN, not just placed.

**Timeline (fallback, 9 s; in WR the beats come from `WR.beats`).**
- b1 0-3.0: the window is on screen from frame 0 (a hook frame is never empty), settles and un-tilts in 0.9 s, slow drift.
- b2 3.0-6.4: camera pushes in to 1.45x on the failing test; a box draws on (stroke dash), the rest dims, a lime callout pops with a connector line.
- b3 6.4-9.0: camera pulls back to 1.4x and pans to the summary lines; the box and callout move there.

**Camera.** One wrapper `#cam` in picture pixels (q = 960 / picture width). Keys `{S, px, py, cx, cy}` put picture point
(px, py) at screen (cx, cy) with scale S; moves ease in-out over 0.9 s at each beat start. Keep S so the highlighted box
stays inside the 1080 width (S around 1.4-1.5 for a 700 px wide region).

**Proof rules this respects.** The picture stays >= 600 px wide, fully opaque, not covered by opaque layers (the spotlight is a
see-through box-shadow, the callout sits beside the line), for the whole scene. WR's proof probe measures exactly this.

**Assets.** `sample-proof.png`: a SAMPLE terminal page made for this reference (not evidence). In WR use
`WR.media['<artefact id>'].src`.

**Rights.** Original work for WR-01; the sample picture is a locally rendered mock.

**Adapt.** Replace the boxes (picture pixel rectangles) and callout lines with the real regions of your proof picture
(Read the picture first and measure). One box per beat; the callout says why the line matters in plain words.

**Known weaknesses.** b1 is a hold with a small drift; on a long beat add a second move (scroll the window, type the
command). The dim is subtle on dark pictures.
