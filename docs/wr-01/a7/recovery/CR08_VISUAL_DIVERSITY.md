# CR-08: visual diversity on the rendered master

Code: `packages/production/src/creative-qa.ts` (`visualDiversity`, `LAYOUT_GRID`, `DIVERSITY_LIMITS`). The engine writes a 2 fps 18×32 gray strip of the master (`review/layout.gray`, engine-lumreels review). Post-render QA adds four **guidelines**. They can only WARN, which asks the reviewer to look; they never pass a video:

| Check | What it catches | Limit |
|---|---|---|
| layout_repeat_run | the same composition beat after beat (label + object + caption template) | ≤ 2 beats in a row with layout IoU ≥ 0.72 |
| distinct_layouts | one template for the whole video | ≥ 4 distinct layouts (or one per beat if fewer) |
| lower_frame_used | content crammed into the top, lower half empty (a caption band alone does not count) | ≤ 50% of frames |
| scale_variety | one subject scale everywhere | ≥ 2 of small / medium / large |

Reviewer checklist item added: `composition_variety`.

## Calibration on VIDEO08 V4 (read-only, `.tmp/cr08-v4/`)
| Check | V4 |
|---|---|
| layout_repeat_run | PASS (1) |
| distinct_layouts | PASS (7) |
| lower_frame_used | **WARN (0.57)**: 57% of frames leave the lower half empty. This matches the owner's CR-01 complaint ("unused lower frame") and the fixed caption band. |
| scale_variety | PASS (medium, small); no large full-frame subject |

Limits: a coarse signature says nothing about purpose, progression, motion quality or real assets. Those stay with the independent reviewer and the owner.
