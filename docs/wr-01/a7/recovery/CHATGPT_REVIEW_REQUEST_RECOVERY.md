# Review request: WR-01.A7 Systemic Creative Recovery (code-only phase)

Please review this package against the owner GO (`OWNER_GO_SYSTEMIC_RECOVERY.txt`).

Start with `RECOVERY_HANDOFF.md`. It covers the root causes, the CR-01..10 status, the independent review, mutants, the regression, the new-topic candidate, the remaining approvals and the limitations.

## What to judge
1. **Root causes.** Do the confirmed root causes explain the V1–V4 plateau (V4 7.5/10)? Is anything missing?
2. **CR-01 adaptive composition.** Does it remove the fixed template, or only move it?
   - Read `sources/native-composition.ts` (`parsePresentation`, the overlay script) and `sources/safe-zones.ts`.
   - Compare `visuals/before-*.jpg` with `visuals/after-*.png`.
3. **CR-04 / CR-07 proof capture and probe.** Do they make code proof readable on a phone, without blocking legitimate motion?
   - Read `sources/code-capture.ts` and `sources/proof-probe.ts`.
4. **CR-02 / CR-03 narrative and evidence tiers.**
   - Read `sources/mode-story.md`, `sources/production.ts` (`tier`) and `sources/scene-inputs.ts`.
5. **CR-06 audio honesty.** Is the perceptual check ever reported as PASS? See `sources/qa.ts` and `CR06_AUDIO_CAPABILITY.md`.
6. **CR-08 visual diversity.** Is the measurement meaningful? See `CR08_VISUAL_DIVERSITY.md` and `sources/creative-qa.ts`.
7. **CR-09 new topic.** Is slot a7-05 a good generalisation test? Is the request honest about its blocker? See `new-topic/`.
8. **CR-10 operations and the approval plan.** Check the quota handling and the digest closure (`sources/authoring.ts`). Are the remaining approvals in `RECOVERY_HANDOFF.md` exact and in the right order?

## Not in this package (by design)
- No new MP4: no live authoring session was approved.
- No secrets, no databases, no owner keys.
- Source files are copies of the changed modules, not the whole repository.

Please give, for each area, a verdict (OK / CHANGE NEEDED) and concrete defects with file and function names. Do not score creative quality: there is no new video to score.
