# A1-T22 mutation report

Generated 2026-12-10T05:49:44.611Z on win32 10.0.26340 / Node v24.15.0 / HEAD 3a7d0555ae00.

Command: `node tests/mutation/run-mutations.ts --only M468,M469,M470,M471,M472,M473,M474,M475`

| suite | selected | executed | killed | survived | invalid | timeout | infra |
|---|---|---|---|---|---|---|---|
| A0 (spikes, rerun unmodified) | 21 | 21 | 21 | 0 | 0 | 0 | - |
| A1 (production guards) | 8 | 8 | 8 | 0 | 0 | 0 | 0 |

Baseline (unmutated copy, union of targeted files): PASS.

Real-tree integrity: OK (every mutated production file has the same SHA-256 before and after; mutations only ever written inside temp copies).

| id | guard | file | mutation | status | first failing test / reason |
|---|---|---|---|---|---|
| M468 | a7-pro | production/src/native-composition.ts | a native page may call the network | KILLED | A7 Professional Mode (native composition) in the queue an unsafe page is blocked before any TTS or render |
| M469 | a7-pro | production/src/native-composition.ts | a native page may use clocks or unseeded randomness (non-deterministic frames) | KILLED | A7 Professional Mode (native composition) in the queue an unsafe page is blocked before any TTS or render |
| M470 | a7-pro | production/src/native-composition.ts | a native page may load any file (remote script, unchecked picture) | KILLED | A7 Professional Mode: composition safety (before any TTS) refuses a local file outside lib |
| M471 | a7-pro | production/src/native-composition.ts | numbers on screen no longer need a fact | KILLED | A7 Professional Mode (native composition) in the queue a number with no fact behind it is blocked before any TTS |
| M472 | a7-pro | production/src/native-composition.ts | SFX are placed on planned seconds, not on the measured beats | KILLED | A7 Professional Mode (native composition) in the queue renders the page on the measured voice with WR captions/brand/AI tag and reaches review with the same gates |
| M473 | a7-pro | production/src/creative-qa.ts | the final gate ignores the native checks | KILLED | A7 Professional Mode: assembly on the measured scene a cue past its beat fails the gate; the shot-plan rules do not apply to native frames |
| M474 | a7-pro | service/src/production-service.ts | an unsafe page reaches the TTS before it is refused | KILLED | A7 Professional Mode (native composition) in the queue an unsafe page is blocked before any TTS or render |
| M475 | a7-pro | production/src/native-composition.ts | WR captions are not drawn on native frames | KILLED | A7 Professional Mode: assembly on the measured scene the WR overlay draws the caption of the moment on every frame and fixes the measured length |
