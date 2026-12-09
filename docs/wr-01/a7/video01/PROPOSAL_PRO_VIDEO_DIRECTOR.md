# Proposal: targeted fixes + `wr-professional-video-director` (A7, after the VIDEO_01 FAIL)

Status: PROPOSED, 2026-12-08. Owner approval is needed before:
- any new AI call;
- any new render that is not a $0 local check.

Root cause: `ROOT_CAUSE_VIDEO01_FAIL.md` (F1-F9). Repo audit: `../research/VIDEO_SKILL_REPO_AUDIT.md` (5 repos; section 2b below).

Rules: REUSE > EXTEND > BUILD > DEFER. EXTRA_COST $0. LumReels stays the renderer. No Remotion. Provider-neutral.

## 0. Already done in this phase ($0, no AI, no render)

- **Narration timing gate (F4).**
  - RENDER now writes `voice-timing.json`. It is built from the attempt's own `audio.json` + `voice-meta.json` + `tts-jobs.json`.
  - TECH_QA FAILs on:
    - `VOICE_OVERLAP` (a line running into the next one);
    - `VOICE_TIMING_UNMEASURED` (a line without a measured stem);
    - `VOICE_ID_MISMATCH` (a TTS job with a voice other than the speaker).
  - Re-run on the preserved VIDEO_01 files: it finds the same 3 overlaps (1.23 / 0.85 / 2.10 s), one speaker `am_michael`, 0 unmatched lines.
  - Tests: `packages/production/test/voice-timing.test.ts` 6/6. Mutants M269-M273 KILLED. Typecheck and lint 0.

## 1. P0: fix the general production path (code only, $0)

| # | Fix | Root cause | Kind |
|---|---|---|---|
| P0-1 | **Audio-first timing in the queue.** Synthesize the Kokoro lines locally (offline guard) before STORYBOARD and pass `measuredVoiceSec` to `compileScene` (`MEASURED_TTS` retime, already built in A6). Use one per-request voice cache dir so RENDER reuses the same stems (the LumReels cache key is engine, voice and text). | F4, F9 | REUSE A6 compiler + LumReels `synthVoice` |
| P0-2 | **Spoken vs display text.** `voice.lines[].say` (optional, spoken) vs `text` (display). Captions come from display text and are timed on the measured speech. Minimum display 0.7 s. Merge orphan 1-word chunks. Caption band from `profile.captions` (y 1110-1305). | F5 | EXTEND contract + compiler |
| P0-3 | **Brand from the profile.** The compiler takes palette tokens from `profile.brand`: carbon canvas, lime accent of 12% or less, coral only for limits. Remove the full-screen palette rotation. In creative QA, replace `palette_variety` with `visual_state_change` (layout / primitive / camera). | F3 | EXTEND |
| P0-4 | **Pre-render creative gate.** Generalize `shotBriefProblems` (drop the A6-only `voice_compare`/`terminal_replay` requirement; keep the hold/word/item limits) and run `creativePacingQa` on the measured timing at STORYBOARD. Any FAIL blocks before VALIDATE/RENDER with the reasons listed. No render is wasted. | F6, F7 | REUSE A6 creative QA |
| P0-5 | **Post-render automated creative QA.** Pixel scene changes plus a contact sheet (12 frames) are written at CONTENT_QA. An automated FAIL is final. An automated PASS still needs owner playback (never auto-PASS). | F6, F7 | REUSE `measureSceneChanges` |
| P0-6 | **Honest prompt.** The rules tell the agent that `visual` prose is NOT rendered and that only typed shots/primitives are. They add the pacing numbers (hold 3.2 s or less, words per beat <= beat seconds x 2.6) and the `say` field. `claimsDemonstration` is true only when the request lists a DEMO_CAPTURE. | F1, F2 | EXTEND |
| P0-7 | **Brief needs an artefact.** A PLANNER request must name at least one demonstrable artefact (capture, data series, code file, before/after). With licence/price facts only, the request is HELD. | F8 | EXTEND request gate |

Each item gets tests and mutants, like M261-M273.

## 2. P1: professional visual layer (EXTEND the compiler; LumReels renders)

Typed, deterministic primitives. The agent picks a primitive and fills short slots; the compiler draws it. Free text is never executed, so the A6 safety choice is kept, but the vocabulary now reaches what the Bible asks for.

| Primitive | Draws | Data source (never invented) |
|---|---|---|
| `data_chart` | bar/line chart, axis at 0, animated build, value labels | numeric `brief.facts` (id-cited) |
| `code_view` | real file excerpt, line highlight, typing reveal, JetBrains Mono | a hashed repo/scene file in a CODE asset receipt |
| `screen_capture` | real recording or stills, punch-in to a region, cursor halo, before/after wipe | DEMO_CAPTURE receipt (sha-bound) |
| `receipt_card` | `SOURCE ... VERIFIED <date> - <billing basis>` | brief fact with source and retrievedAt |
| `verdict_matrix` | "Use X when ... / Y when ..." grid | bundle verdict |
| `mechanism_meter` | gauge/progress showing a measured quantity | measured value with fact id |
| `stat_counter` | number count-up then hold of 1.2 s or more | numeric fact |
| `image` | licensed still, slow push/pan | IMAGE receipt with licence manifest |

The existing `terminal_replay` and `voice_compare` stay.

**Layers per shot:**
- background: carbon + deterministic grid/noise/particles, a pure function of t;
- primitive;
- foreground: caption band, brand chip, progress rail;
- camera move per shot;
- at least 1 in-shot event every 1.5 s or less (VIDEO_01 had 0).

**HyperFrames authoring knowledge:** from the official repo (see the audit). Compiled into the compiler's templates, not left to the model.

**Deferred: agent-authored scene code (LumReels' native path).**
- It has the highest ceiling: 143 tested styles, WebGL/Three.js.
- But it means multi-turn tool use (many tokens), non-deterministic output, and agent-written JavaScript executed at render.
- Candidate later for one "hero shot" per video, behind its own approval.

## 2b. What the repo audit adds

Source: `../research/VIDEO_SKILL_REPO_AUDIT.md`. A subagent read the repos without cloning, installing or executing anything. The agent spot-checked licence and last push on the GitHub API on 2026-12-08.

| Repo | Licence | Verdict | What we take |
|---|---|---|---|
| heygen-com/hyperframes | Apache-2.0 | Already our engine via LumReels; keep pinned at 0.9.102. Its official authoring docs match the latest version for the parts we use. | Composition/timeline rules, including the fix for our `gsap_timeline_registered_before_async_build` waiver: register the timeline last, inside the async build. The "spec before scene" method. The named ban on the animated-PowerPoint look. Shorts numbers. Seekable footage re-encoded with a keyframe every second. |
| video-shotcraft (the given repo is a stale fork; upstream Vincentwei1021) | Apache-2.0 | REFERENCE (Remotion code, not used) | Shot cards, cursor/zoom recipes, holds (read time 0.5 s + 0.3 s/word). No bundled audio of unknown provenance. |
| media-production-skills | MIT | REFERENCE | `qa_video.py` ideas (numpy + ffmpeg frame scan for pops, flashes, freezes) to port into our creative QA. Its paid TTS/image defaults are not used. |
| broll-fetcher | MIT | CONDITIONAL: only after a full line review and patches | Per-asset licence manifest + credits file. Openverse and Wikimedia need no account; Pexels and Pixabay need free accounts (owner decision). Patches needed before any use: portrait default, no contact email in its request header, BY-SA flagged for approval. DEFERRED until a slot needs footage we cannot capture. |
| claude-video-skills | MIT | REFERENCE (ideas only; code rejected) | Motion-style and plan-lint ideas. Rejected: paid transcription by default, a paid image tool, and downloading product screenshots without a licence check. |

Telemetry: HyperFrames has a usage beacon that is on by default. Both LumReels (`engine/lib.mjs`) and WR (`engine-lumreels.ts`) already set `HYPERFRAMES_NO_TELEMETRY=1` and `DO_NOT_TRACK=1`, so our renders do not send it (verified 2026-12-08).

These items join P0/P1:
- **P0-4 numbers:**
  - a new visual beat every 2-4 s;
  - an in-shot event every 0.5-1.5 s;
  - about 19 spoken words per scene;
  - the hero subject on 40% or more of the frame;
  - text 28 px or larger;
  - frame 0 carries the hook.
- **Banned looks (named in the director pack and checked by the gate):**
  - a bullet slide;
  - icons in circles;
  - three cards in a row;
  - everything centred and fading up.

  VIDEO_01 shows all four.
- **P0-5 port:** frame scan for pops, flashes and freezes, plus real rendered text height, from `qa_video.py` ideas (MIT). Rewritten in our code, not vendored.
- **P1 `screen_capture`:**
  - capture at 2x;
  - cursor drawn as its own layer;
  - zoom 1.8-3.5x, arriving 0.5 s before the narration names the target;
  - footage re-encoded with a keyframe every second.
- **Independent critic:** one fresh reviewer that sees only the spec + contact sheet and reports issues by frame number, with no score. The deterministic checks alone pass a blank render.
- **Sound:**
  - SFX only on a visible cause, landing 1 frame after the picture;
  - music under the voice;
  - automated Kokoro take checks: noise floor, speed drift, and speech-to-text vs script (speech-to-text needs a local model, which is an install = owner decision; DEFERRED).

## 3. The skill `wr-professional-video-director`

One project-level skill, with one source of truth and two consumers.

```
.claude/skills/wr-professional-video-director/
  SKILL.md                     short: when to use, the 6-step director flow, links (interactive Claude Code)
  references/                  progressive loading: read only what the step needs
    brand-system.md            from the Creative Production Bible v1.0.0 (sha feb86cc9...), carbon/lime/coral, type scale, safe zones
    shot-recipes.md            per format (A/B) x beat role (hook, setup, evidence, catch, verdict, close): primitive + camera + events
    primitives.md              the typed primitives above: slots, limits, when to use
    hyperframes-authoring.md   paraphrased official guidance (composition, timeline, media, captions, performance)
    voice-and-sound.md         Kokoro ids, say vs text, pace 2.6 w/s, SFX on motion marks, music style list, -14 LUFS
    assets-and-licences.md     allowed sources, licence manifest fields, attribution, what is refused
    capture-and-demo.md        owner screen capture with built-in Windows tools, DEMO_CAPTURE receipt, redaction rules
    qa-checklists.md           pre-render gate, post-render automated QA, owner playback rubric
packages/production/src/director-pack.ts
                               loads references/*.md, pins version + sha256, and selects sections per request (format,
                               available assets) into the agent input (budget about 2.5k tokens); the SCRIPT receipt records the pack digest
```

- **General path:** `productionAgentInput` adds the selected director-pack sections. Claude, agy or a fixture all get the same text and return the same bundle schema. Nothing depends on an interactive session.
- **Interactive path:** in Claude Code the skill guides authoring and review of requests, briefs and captures. It points at the same references.
- **Independent QA:**
  - the deterministic gates (P0-4/5);
  - a contact sheet for the owner;
  - optionally one approved vision review of the contact sheet by a second provider (native call, owner approval each time; $0 on the subscription).
- **Token plan:**
  - The pack is about 2.5k input tokens per SCRIPT call (one call per video).
  - The references are not loaded whole.
  - Fixtures and replays cost 0.

## 4. Rollout (gated)

1. **Code P0-1..7 + tests + mutants.** $0, no AI, no render. This proposal approves it.
2. **$0 local check render of the SAME VIDEO_01 bundle through the new path.** No AI call. Expected: no voice overlap, retimed beats, clean captions, carbon brand. The visuals will still be cards, because the old bundle has no primitives. The pre-render gate may block it, which is itself the expected proof. Owner runs it.
3. **Code P1 primitives + layers + director pack v1 + SKILL.md.** Render one FIXTURE bundle locally ($0, no AI) to check the look. Show a contact sheet before any owner time is spent on playback.
4. **Benchmark 01b.** Needs a separate exact approval for each item:
   - (a) the owner records the real capture (built-in Windows screen recording, no install);
   - (b) new request with a DEMO_CAPTURE receipt and an artefact brief;
   - (c) one Claude call (Team quota, exact digest);
   - (d) local render;
   - (e) automated creative QA;
   - (f) owner playback.

## 5. Not proposed (and why)

- **Remotion / a new renderer:** owner rule; LumReels stays.
- **Paid APIs, ElevenLabs, new subscriptions:** $0 rule.
- **Stock B-roll APIs that need an account** (Pexels/Pixabay keys): account creation is the owner's decision. Deferred until a slot needs footage we cannot capture.
- **Installing any audited repo as a dependency:** see the audit verdicts. Knowledge is reused and rewritten; no code is vendored without its own approval.
- **Kokoro V3 or a new Win+V render:** owner rule.

## 6. Owner decisions needed

1. Approve P0 (step 1). Recommended: yes.
2. Approve the $0 local check render (step 2) after P0. Optional.
3. Approve P1 + the skill (step 3).
4. Benchmark topic for 01b:
   - keep a7-01 "built with code" with an artefact brief (real scene code + real chart render); or
   - move the benchmark to a slot with a stronger demo.
5. agy paid-credit decision: still open from round 2.

## 7. Owner decisions (2026-12-08, after an independent review: APPROVE WITH AMENDMENTS, 8.5/10)

1. P0-1..P0-7: APPROVED.
2. $0 local verification render with no AI call: APPROVED. If the old bundle is blocked by the pre-render gate (as designed), do not force it; verify the audio/caption fixes with a targeted fixture.
3. P1 primitives + `wr-professional-video-director`: APPROVED, with amendments 1-6.
4. Benchmark 01b keeps "This Animation Was Built With Code, Not an AI Video Generator".
5. agy paid credits: REJECTED. Subscription-only, EXTRA_COST $0. The agy gate stays closed while paid credits cannot be excluded.

### Amendments

**A1 Audio first.** Measured TTS before the storyboard. Check:
- voice id consistency;
- actual durations;
- overlap;
- cache integrity (engine/model/version, voice parameters, text);
- caption timing;
- music/SFX not masking narration;
- the final mix timeline.

Same TTS provider.

**A2 Hybrid scene authoring.** Deterministic primitives for standard shots, plus bounded feasibility of 1-2 professional hero shots on native LumReels/HyperFrames capabilities (GSAP, Three.js, shaders).
- Reviewed reusable compositions come before arbitrary agent-authored JavaScript.
- Isolation for any generated-code experiment:
  - no admin, no publisher credentials, no secrets;
  - no unrelated filesystem access;
  - network off or restricted;
  - bounded CPU/RAM/time;
  - explicit approval before executing generated scene code.
- If native authoring cannot run safely, record the blocker and use reviewed compositions.
- No Remotion, no renderer change, no unnecessary dependencies.

**A3 Visual asset intelligence.** A lightweight asset plan and acquisition path for general jobs, in this source priority:
1. real local software demos;
2. automated Playwright capture;
3. existing licensed assets;
4. Wikimedia Commons/Openverse official APIs;
5. original generated motion graphics.

Constraints:
- No broll-fetcher integration and none of the four low-star repos.
- No stock purchases, no random Google images.
- Every asset needs source, hash, rights status and shot mapping.
- Owner screen recording is a fallback, not the default.

**A4 Director skill.**
- Shared references + `director-pack.ts`, plus hero-shot recipes, asset intelligence and editorial storytelling.
- Context is loaded by format, beat role, actual assets and renderer capability; about 2.5k tokens, flexible.
- No separate agents. Never the whole Bible.
- Queue, Claude Code and fallback providers share the contracts.

**A5 Creative QA.**
- Keep all technical guards.
- Pixel motion, palette rotation, particle drift or zoom alone are not quality evidence.
- Pacing, hero size, word count and SFX timing are guidelines with role-based exceptions.
- Checks:
  - title promise;
  - hero at the hook;
  - real proof;
  - meaningful motion;
  - diversity;
  - typography/readability;
  - no clipping;
  - captions;
  - narration consistency;
  - actual audio overlap;
  - brand;
  - rights;
  - storytelling/payoff.
- The contact sheet covers every shot and the risk moments; there is no fixed 12-frame limit.
- The independent reviewer judges the actual content.
- Never lower thresholds to pass. Never self-grant HUMAN_PLAYBACK.

**A6 Benchmark 01b.**
- Hook 0-3 s shows the actual rendered animation.
- Then reveal its source code, the real rendering and the practical result.
- 35-45 s, flexible to the measured voice.
- Less licence/pricing. Every claim verified.
- Real footage/demo or original generated animation.
- Exact digest + quota approval before the one bounded creative call.
- VIDEO_01 evidence stays preserved.

**A7 Execution.** P0 → local verification → P1 + skill → hero feasibility → Benchmark 01b → QA → self-fix → retest.
- No new mini-phase, no mid-way external review.
- Ask the owner only for real approvals, live AI calls, system changes or human playback.
- No upload.
