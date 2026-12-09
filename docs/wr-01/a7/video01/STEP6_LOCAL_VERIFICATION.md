# A7 step 6: $0 local verification render (owner decision 2)

- Date: 2026-12-08.
- Operator: the agent. Local only: no model call, no upload, no network beyond the engine's own offline-guarded render.
- Inputs:
  - a FIXTURE creative agent returning a 5-beat shot bundle (`.tmp/a7-verify/bundle.ts`, Git-ignored);
  - the real queue (`AppService` on an isolated data dir and media root under `.tmp/a7-verify/run-*`);
  - the native LumReels adapter, pinned `355da733`, Kokoro voice in `.venv-tts`;
  - a creative profile with the WR brand and the caption band 1110-1305;
  - the five VIDEO_01 rights receipts.
- The output is FIXTURE evidence that the pipeline works. It is not a live result, and not a video for publishing.
- VIDEO_01, its bundle, stems and evidence are untouched. The old bundle was not re-rendered: it fails the pre-render gate by design.

## Runs

| Run | Result | What it showed |
|---|---|---|
| `run-…T1323` | SCRIPT BLOCKED `AGENT_NO_VALID_OUTPUT` | The fixture's hook ended at 4 s; the schema caps it at 3 s. Fixture fixed; the schema was right |
| `run-…T1325` | All 9 stages SUCCEEDED; TECH_QA PASS; automated creative QA `AUTO_CHECKS_PASSED_HUMAN_PLAYBACK_REQUIRED` | The P0 path works end to end, and the frames exposed three defects (below) |
| `run-…T1342` (after the fixes) | All 9 stages SUCCEEDED; TECH_QA PASS; automated QA `AUTO_CHECKS_PASSED_HUMAN_PLAYBACK_REQUIRED`, no hard failure | The defects are fixed in the rendered frames |

### Final run (`run-2026-12-08T1342`)

- **Master:**
  - sha256 `bd9f7091b84b464923a0603cfe9497054ebbba583559e5121799fe0902a8406d`, 30.03 s;
  - -14.1 LUFS integrated, -1.4 dBTP true peak.
- **Audio first (P0-1):**
  - STORYBOARD `MEASURED_TTS`: 5 Kokoro lines measured once (38.6 s) and 5 beats retimed;
  - RENDER `voiceSeed: SEEDED, stems 5` and `ttsVoices: []`, so there was no re-synthesis at render;
  - narration audit: `overlaps`, `cacheMismatch`, `captionProblems`, `maskingProblems` all empty.
- **Gate (P0-4):** `PASS_WITH_NOTES` on the planned and the measured scene.
- **Look (P0-3):** brand canvas only; captions inside the band (1118-1298).
- **Post-render QA (P0-5):**
  - contact sheet: every shot midpoint plus the hook, each cut and the last frame (13 frames);
  - hard checks PASS: `card_share` 0.38, `no_blank_shot` 0, `caption_cps` 16.8, `caption_min_display` 1.23 s;
  - guideline WARN `pixel_scene_gap` 30 and `planned_cuts_visible` 0: on a dark brand canvas the soft 0.3 s transitions stay under ffmpeg's 0.2 scene score. Left as a reviewer note. The threshold was not lowered.

## Defects found in the frames and fixed (self-review, self-fix, retest)

| # | Seen in `run-…T1325` | Cause | Fix | Guard |
|---|---|---|---|---|
| 1 | Content in a small window: hook words about 20% of the frame | P0-3 scaled every shot by a static 0.653 to fit the band | Shots keep full size; each shot is measured once before the first frame and scaled down only if its content is taller or wider than the stage | `scene-shots.test.ts`; M288, M320 |
| 2 | 3.5-4 s of silence after each line | P0-1 only lengthened beats ("never shortened") | A beat is the measured line plus at most 1 s of pause. It never drops below its shots' minimum times or the 30 s floor; recorded-proof beats keep their planned length | `audio-fit.test.ts`, `scene-shots.test.ts`; M313-M317 |
| 3 | Caption "This animation was drawn by code, not" with "not" orphaned; the caption box read as a lime bracket; cards invisible | Greedy chunking; an accent left border; surface = background when the profile has no palette | Chunks break after the last comma or before trailing weak words; caption box is a surface pill with balanced lines; surface/border/muted are derived from background and text | `audio-fit.test.ts`; M318, M319, M321, M322 |

The fixture engine (`FakeEngine.inspect`) now reports the length of the scene it rendered. Trimmed beats change the master length, so a fixed 36 s fake probe was no longer honest.

## Not covered here

- Owner playback: not requested for a fixture render.
- `tech-qa/attempt-*/probe/master.mp4`: TECH_QA keeps its hash-checked probe copy (A4 R1 design, unchanged). It costs one master-sized file per TECH_QA attempt. Noted, not changed.
