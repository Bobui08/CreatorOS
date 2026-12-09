# VIDEO_01 (slot a7-01-w3-s01): V4 + V5 run record

- Data: `.tmp/a7-data`.
- Workspace / channel: `wr01` / `work-rewired`.
- Request: `a7-01-video01`.
- Operator: the owner ran every command. The agent only read status afterwards.

## V4 (2026-12-08, run `prun-fjvhepickgtm`)

- One owner-approved Claude Code CLI call:
  - digest `c6b96536…66bc`;
  - Team subscription, no API key;
  - 34 s.
  - Ledger `planner_strategy_calls`: 1 row, `claude-code-cli OK attempt 1`, 2026-12-08T09:49:03Z.
- Bundle labelled `NATIVE_AGENT:claude-code-cli`:
  - profile `wr-creative` rev 2 (`56e2c71d…3e01`);
  - prompt `production-script-prompt/2`;
  - 7 beats, 53 s, `claimsDemonstration: true`.
- VALIDATE was BLOCKED: `SCENE_VALIDATION_FAILED: wr:voice`. Cause: `voice.speaker` was free text (`Kokoro-82M am_michael (local, synthetic)`).
- Fix (agent, code):
  - `kokoroVoiceId` normalization in `scene-compiler.ts` / `scene-shots.ts`, with `voiceSpeaker {given, used}` in the lineage;
  - prompt v3 asks for a bare voice id;
  - tests a7-live-queue 5/5; M267/M268 KILLED;
  - full regression: 641 passed, typecheck 0, lint 0.

## V5 (2026-12-08, run `prun-x4oogetfvjbg`, no `--agents`)

Owner ran `cancel`, then `redo STORYBOARD`, then `start --run --engine lumreels`. The same sequence was dry-run first on a deleted copy of the data.

| Stage | Result |
|---|---|
| PREPARE | SKIPPED: accepted `psr-flqntee1tqpy`. Engine pin lumreels `355da733`, 0.1.0, hyperframes@0.9.102, node v24.15.0 |
| SCRIPT | SKIPPED: accepted `psr-0ottibupreyp`. No model call; the ledger still has 1 row |
| STORYBOARD | `psr-ffeyxfcjbmhb`: scene compiler V2, 2 scene files, fitIssues 4, timing PLANNED |
| ASSETS | `psr-ksgno7aydtk9`: 5 rights receipts, none not cleared |
| VALIDATE | `psr-yzogxfpxmdxf`: ok, 1 finding waived (`hf:gsap_timeline_registered_before_async_build`) |
| RENDER | `psr-tjscpszegmuj`: Kokoro voice, quality `looks`, offline guard ENFORCED, 414 s wall |
| TECH_QA | `psr-vj1dbermkxj8`: PASS, 0 findings |
| CONTENT_QA | HUMAN_PLAYBACK_REQUIRED (never automatic) |
| REVIEW_READY | `psr-wulwanrri25k`: release HUMAN_PLAYBACK_PENDING |

Master `art-1mekkfhtbjbl`, revision `m-39208835924bb57e7563@r1`:
- sha256 `f241f3290a86e0f579d6c73f44e832be688fc685a378d09e999815e1a90cc929`, 11,234,567 bytes. The agent re-hashed the file and it matches.
- Video: h264 1080x1920, 30 fps, 1590 frames, 53.0 s, yuv420p, 0 decode errors.
- Audio: aac 48 kHz stereo.
- Loudness: integrated -14 LUFS (target -16..-13), true peak -1.4 dBTP (max -1).
- No black, freeze or silence segments.

The media stays local, under `.tmp/a7-data/artifacts/.../render/attempt-1-prun-x4oogetfvjbg/out/master.mp4`. It is not committed.

## Owner playback (2026-12-08)

The owner's verdict is **FAIL**, recorded in audit seq 64 at 10:30:10Z. The release state is now `CONTENT_QA_FAIL`.

The root cause and the fix proposal are in `ROOT_CAUSE_VIDEO01_FAIL.md` and `PROPOSAL_PRO_VIDEO_DIRECTOR.md`.

The failed master and the evidence are preserved.

## Open (historical, before playback)

- **Human playback:** the owner's verdict. It is never auto-PASS.
- **Release rights:** `DEMO_RECEIPT_REQUIRED`.
  - The bundle claims a demonstration: the hook splits the chart and its scene code.
  - Release needs a CLEARED `DEMO_CAPTURE` receipt in the request.
  - The request has no amend path, so adding one means a new request, a new SCRIPT and one more approved Claude call.
- **Creative notes from the bundle review (not blocking tech QA):**
  - 154 WPM, below the 170-195 target;
  - music style `upbeat chill, light electronic` falls back to LumReels `chill` (not recorded in lineage);
  - fitIssues 4.
