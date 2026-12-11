# CR-06: audio QA split and the audio-understanding capability (assessed 2026-12-11)

## The split (code: `packages/production/src/qa.ts`, `audioQa`)
- **AUDIO_TECH_QA**: measured. Integrated loudness (-16 to -13 LUFS), true peak (≤ -1 dBTP), audio codec, **silence (new: the whole mix under -50 dB for ≥ 1.5 s fails)**, voice overlap/masking, voice stems/cache/identity, caption timing. It can PASS or FAIL. It is written to `techqa.json` as `audio.tech`.
- **AUDIO_PERCEPTUAL_QA**: does it sound right (natural voice, music fit, SFX placement, nothing grating)? Written as `audio.perceptual = { status: NOT_RUN, gate: OWNER_LISTENING }` in every TECH_QA receipt. No ffmpeg metric can turn it into PASS.

## Capability assessment
| Path | Available? | Evidence |
|---|---|---|
| Claude models used by WR (Opus via Claude Code CLI) | No audio input | The CLI's Read tool takes text, images and PDF, not audio. No agent "listened" to any WR video. |
| Local speech or audio model | Not installed | `.venv-tts` has `transformers` 5.24.1 and `librosa` 1.0.1, but no Whisper/ASR or audio-classifier weights. `pip list` checked read-only. |
| Paid audio API | Not allowed | No paid API (owner rule). |

**Result: AUDIO_PERCEPTUAL_QA = NOT_RUN. The owner's listening (HUMAN_PLAYBACK) is the gate.**

Option for later, needing owner approval (not done): install a local speech-to-text model in `.venv-tts`, for example faster-whisper small, about 500 MB. It would check that the spoken words match the script (transcript integrity). It would still not judge how the audio sounds.
