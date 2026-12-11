# Cut-row check for proof pictures: validation on the real VIDEO08 scenes (2026-12-11)

No model call. `run.ts` runs the new proof probe (`packages/production/src/proof-probe.ts`) on each rendered scene
folder of V1, V2 and V3 in an offline Chromium, using the same pinned engine.

| Version | a-code rows found | a-code cut episodes | a-tests rows found | a-tests cut episodes | Matches the human review? |
|---|---|---|---|---|---|
| V1 (a7-13-v08) | 19 | 11 (17-21.6 s, 34.6-35.4 s) | 24 | 5 (37.8-40 s) | Yes: "code cropped on both sides at 16-22 s", "test lines off the right edge". |
| V2 (a7-13-v08d) | 19 | 0 | 24 | 1 (38.2-39.2 s, bottom) | Yes: the scrolling test log cut at the bottom. |
| V3 (a7-13-v08f) | 21 | 4 (6.2-8.8 s line 93; 15-17.6 s lines 1629/1658) | 24 | 2 (36.2-39.2 s summary) | Yes: all of the V3 reviewer's defect #1. |

How it works:
1. Text rows are found once per picture, on a canvas copy in the page. A pixel is ink if it differs from its row's median
   luminance by more than 48. Ink runs that touch the picture's left or right edge are ignored. A row is 6-160 px tall and
   at most half ink.
2. At every 0.2 s sample, the visible part of the picture is computed in the picture's own pixels from object-fit,
   object-position, transforms, every clipping ancestor and `clip-path: inset()`.
3. A row counts as cut when it is partly visible: by more than 3 px on a side, with at least 3 px of it showing.
4. A cut is reported when it lasts 0.6 s or more in one stretch while the picture is opaque and not covered.
5. Reported cuts are a gate problem, so they block the video. The authoring agent sees them in `render_preview`.

Known limits:
- Other clip-path shapes and masks leave the visible rect unknown, and those samples are not judged.
- Rotated pictures are measured by their bounding box.
- A highlight box that splits a word (V1 "max|Repairs") is not a crop; this check does not look for it.
