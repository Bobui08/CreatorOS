# Voice and sound

Sources:
- Bible sections 17-20 (voice, music, SFX, loudness);
- profile `audioRules`;
- LumReels `engine/AUTHORING.md` section 9;
- the repo audit (sound-design ideas);
- the VIDEO_01 root cause (F4, F5).

## 1. Voice

- **Engine:** local Kokoro-82M (Apache-2.0, commercial use allowed, runs on local hardware). One speaker id for the whole video.
- **Speakers:**
  - brand choices: `am_michael` (crisp lab narrator) or `af_heart` (warm, analytical);
  - LumReels also has `af_bella`, `bf_emma`, `am_fenrir` and `bm_george`. Do not use them without an owner decision.
- **`voice.speaker`:** exactly one Kokoro id with no other text. The compiler maps a stray label to an id and records the mapping.
- **edge-tts:** preview only, never in a public upload.
- **ElevenLabs:** not in LumReels. Its free tier is non-commercial, and any paid plan is an owner decision. The $0 rule means we do not use it.
- **Disclosure:** disclose the synthetic voice and the AI-assisted, human-verified script.

## 2. `text` and `say`

Each voice line has two strings:
- `text`: the display wording. Captions are built from it, and reviewers read it.
- `say` (optional): the spelling the TTS should speak.

Add `say` whenever the TTS would misread the display text:

| Display `text` | `say` |
|---|---|
| HTML | H T M L |
| FFmpeg | F F mpeg |
| n8n | N eight N |
| Kokoro-82M | Kokoro eighty-two M |
| v0.3.0 | version zero point three |
| US$22.99/mo | twenty-two ninety-nine a month |
| LUFS | L U F S |
| 1080x1920 | ten eighty by nineteen twenty |

Rules:
- Captions never come from `say`. VIDEO_01 showed "H T M L" and "eighty-two M" on screen because captions were cut from the spoken text.
- Ids, file names, version strings and digits read literally ("af underscore heart"). Either respell them in `say` or keep them out of the narration and show them on screen.
- Keep `say` close to `text` in length. Timing is measured on the spoken audio, and captions are spread over that time.

## 3. Pace and word budgets

- **Planning budget:** 2.6 spoken words per second of beat (the compiler's `WORDS_PER_SEC`). A beat's narration must fit: words of 2.6 x seconds or fewer.
- **Measured truth:**
  - Kokoro's real length is what counts;
  - the creative QA band is 2.0-3.4 words/s;
  - the Bible's target delivery is 170-195 WPM. The planning budget is lower on purpose, to leave room for pauses and the 0.15 s line offset.
- **Hook:** about 7 spoken words if the hook beat ends at 3 s.
- **Breath groups:** 18 words or fewer.
- **Pauses:** 0.25-0.40 s before a cost reveal or a blind-test reveal.
- **No forced stretching:** scenes follow the measured voice. If a pitch-preserving stretch is ever used, keep it within about 8% (0.95-1.08x).

## 4. Audio-first timing (how overlap is prevented)

VIDEO_01's single narrator overlapped himself three times (1.23, 0.84 and 2.10 s). Each line was placed at its planned time, and nothing moved the next line when the previous one ran long. The fix in the queue:

1. Synthesize every line locally with Kokoro before the storyboard (offline guard on).
2. Pass the measured lengths to `compileScene` (`MEASURED_TTS` retime). Beats stretch or shrink to fit their speech plus the tail.
3. Use one voice cache per request, so the render reuses the same stems (the cache key is engine, voice and text).
4. RENDER writes `voice-timing.json`. TECH_QA FAILs on:
   - `VOICE_OVERLAP`: a line runs into the next;
   - `VOICE_TIMING_UNMEASURED`: a line has no measured stem;
   - `VOICE_ID_MISMATCH`: a TTS job used a voice other than the speaker.
5. The LumReels render log also warns when a line runs into the next. Any such warning is a failure, not a note.

A single final audio track does not prove a single, clean narrator. The stems, the TTS manifest and the timeline do.

## 5. Captions timing

- Built from display `text`, split into 3-6 word chunks of 32 characters or fewer, and timed on the measured speech of that line.
- Each chunk shows for at least 0.7 s and at most 20 characters per second.
- Merge orphan one-word chunks ("time.", "per-render fee.") into their neighbour.
- Captions follow the voice, not the beat window. Clipping them to the beat produced 0.2 s chunks in VIDEO_01.
- Placement and style: `brand-system.md` (band y 1110-1305).

## 6. Music

Styles the compiler accepts (`LUMREELS_MUSIC_STYLES`): `chill`, `upbeat`, `tense`, `playful`, `epic`, `retro-8bit`, `piano`, `news`. The LumReels doc table lists only the first six, but the pinned engine and the compiler list all eight.

| Pillar | Style |
|---|---|
| P01 Save Money, P04 Under the Hood | `news` or `tense` |
| P02 Create Better, P03 Work Smarter | `upbeat` or `chill` |

- **Gain:** the bundle `music.gain` is 0.10-0.16 (about 18-22 dB under the voice), and music also ducks under speech.
- **Blind tests:** zero music during blind audio comparisons (`voice_compare` sample windows), and both samples level-matched.
- **Banned:** in-app platform music, and tracks of unknown provenance. The procedural music is generated locally and needs no licence.

## 7. Sound effects

LumReels has 31 procedural SFX:
`whoosh`, `swoosh`, `swipe`, `pop`, `bubble`, `water-drop`, `click`, `tick`, `typing`, `ding`, `chime`, `coin`, `notification`, `success`, `error`, `riser`, `impact`, `boom`, `thud`, `punch`, `stamp`, `glitch`, `sparkle`, `paper`, `page-flip`, `heartbeat`, `camera-shutter`, `zap`, `braam`, `hiss`, `beep`.

The compiler currently emits only this subset: `whoosh`, `swoosh`, `swipe`, `pop`, `bubble`, `click`, `tick`, `typing`, `ding`, `chime`, `success`, `riser`, `impact`, `thud`, `stamp`, `sparkle`, `beep`. The Bible also approves `paper`, `page-flip`, `error` and `glitch`. Adding them to the compiler's list is a code change.

Brand use:

| Visible cause | Sound | Placement |
|---|---|---|
| Transition or split wipe | `whoosh`, `swoosh`, `swipe` | may lead the wipe peak by 1 frame |
| Card or receipt lands | `click`, `pop` (`paper`, `page-flip` once allowed) | on the landing frame |
| Typing, counter, telemetry | `tick`, `typing`, `beep` | short bursts of 1.2 s or less, never a drone under dense speech |
| Limit, error, cost trap | `thud` (`error`, `glitch` once allowed) | with the coral element |
| Verdict or winner | `stamp`, `success`, `ding`, `chime` | on the stamp frame (scale 1.06 to 1.00) |
| Build to a reveal | `riser` | the LumReels riser is 1.5 s long; start it 1.5 s before the hit |

Rules:
- **Count:** 3-8 cues per Short, each tied to a visible event. At least 2.5 s apart, except a deliberate A-to-B snap; never two prominent hits within 0.15 s.
- **Timing:** a hit lands on its picture frame or 1 frame after, never before.
- **Banned:** slapstick, game-pack and meme sounds; `boom`, `braam` or `punch` over a technical term; a closing ding as a reflex. Use `boom` and `braam` at most twice per video.
- **Repeats:** alternate variants (`seed`) and lower the volume on each repeat.
- **Retiming:** when the timeline is retimed, re-pin every cue to its motion mark.

## 8. Loudness and delivery

- **Loudness:** -14 LUFS integrated (+/-0.5 LU), true peak -1.5 dBTP or lower.
- **Codec:** AAC 192 kbps, 48 kHz, stereo.
- **Verify** with ffmpeg `ebur128`. External concatenation (proof mode B3) needs a final `loudnorm` pass to the same targets.

## 9. Kokoro take checks

These run automatically where possible:
- noise floor at -62 dB or lower;
- no speed drift between lines;
- the measured length within the beat;
- speech-to-text of each take compared with the script. This needs a local STT model. Installing one is an owner decision, so it is DEFERRED.

The owner's listening pass still covers what machines cannot. It happens on headphones and on a phone speaker at 50% volume, and checks that every technical term (tool names, versions, prices) sounds natural. If a term sounds wrong, fix its `say` and remix the audio without re-rendering the frames.
