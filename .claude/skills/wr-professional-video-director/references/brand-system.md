# Brand system

Sources:
- the Work Rewired Creative Production Bible v1.0.0 (2026-12-07, sha256 `feb86cc9ecae1f52669e29ee1922c77a4c313d932185b4b23184037f30778ead`);
- the compact profile `wr-creative` rev 2 (`docs/wr-01/a7/research/creative-profile-wr-v2.json`).

The profile is what the model sees. This file is the human version, paraphrased.

## Identity

- **Channel:** Work Rewired (`@WorkRewiredMedia`).
- **Tagline:** "Work smarter. Create better."
- **Creed:** real tests, real results, honest costs.
- **Editorial principle:** AI-produced, human-verified, evidence-driven.
- **Archetype:** an independent workflow lab, sharp, empirical and cost-conscious. It is never a hype influencer, a dry lecture or a content mill reading press releases.
- **Voice:** faceless, a first-person plural lab narrator ("We ran the same file through both tools"). Authority comes from visible receipts, controlled tests and clear code-drawn visuals, not from a face.
- **Positioning:** practical AI and automation, covering cost savings, creator workflows and automation, shown with real tests and honest costs. It is not a channel only about Claude Code, tokens, context or TTS.

## Audience

- US independent creators, freelancers and solopreneurs, aged 25-44, beginner to intermediate. This is a hypothesis (owner decision, 2026-12-08), not a measurement.
- What moves them:
  - subscription fatigue and hidden quotas;
  - curiosity they can check with their own senses ("can I hear the difference?");
  - craft and agency ("show me the exact stack, no gatekeeping").
- **Consequence:** talk in money, time and quality outcomes. Licence and engine details are one catch line, not 25 s of the video (VIDEO_01 F8).

## Pillars

| Pillar | Mix | Promise | Music |
|---|---|---|---|
| P01 Save Money | ~35% | expose quota drains, free-tier traps, real total cost | `news` or `tense` |
| P02 Create Better | ~30% | sharper motion, voice and edits with code and open models | `upbeat` or `chill` |
| P03 Work Smarter | ~25% | automate repeated solo tasks, with failure rates and maintenance time | `upbeat` or `chill` |
| P04 Under the Hood | ~10% | plain-English mechanisms (tokens, context, hardware) | `news` or `tense` |

## Formats

Profile rev 2 defines four Shorts formats. The format recipes are in `shot-recipes.md`.

- **A Cost Shock:** open on a verified, dated bill, limit or price, then reveal the mechanism and the tested fix.
- **B Real Workflow Experiment:** one standardized workload under a visible constraint, on named hardware and plan, with unedited readouts.
- **E Tool Battle:** identical inputs, settings and measure; all tool names on screen; end on a decision matrix.
- **F Impossible-Looking Result:** frame 0 is the finished artefact; unpack the exact stack right after.

The Bible also defines C Workflow Rewire (before/after) and D Myth Autopsy. Profile rev 2 does not carry them, so there is no pack file for them yet.

## Colour tokens

| Token | Hex | Role |
|---|---|---|
| Carbon black (canvas) | `#101113` | Scene background, 75-85% of the frame |
| Surface | `#181A1E` | Cards, receipts, terminal panels, caption card |
| Border | `#2A2E35` | 2 px hairlines, dividers, chart gridlines |
| Off-white (ink) | `#F5F5F0` | Headlines, body, captions |
| Muted slate | `#9CA3AF` | Dates, source URLs, axis labels |
| Electric lime (accent) | `#C7F94E` | The winning metric, the active node, one key word; at most 12% of the frame |
| Alert coral | `#FF5A5F` | Limits, lockouts, non-commercial traps, failing bars, cost leaks |
| Amber caution | `#F59E0B` | Hardware caveats, maintenance trade-offs, conditional verdicts |

Rules:
- Text on a lime pill uses carbon ink.
- Coral and amber carry meaning. Never use them as decoration.
- **Never use:**
  - rainbow or cyberpunk gradients;
  - purple-blue "AI" gradients;
  - pure white full-screen backgrounds;
  - full-screen palette rotation.
- The A6 compiler rotated five full-screen palettes (lime, ink, paper, blue, coral). Proposal P0-3 removes this, and creative QA replaces `palette_variety` with `visual_state_change`.
- Variety comes from layout, primitive and camera, not from changing the background colour.
- **Compression:**
  - Full-screen dark linear gradients band under H.264. Use solid carbon or a soft radial gradient.
  - Accents at 5% opacity disappear after encoding. Use 15-25%.

## Typography

Only these five families, all bundled with LumReels:

| Role | Family | Weights | Size on 1080x1920 |
|---|---|---|---|
| Headlines | Space Grotesk | 700 | 64-84 px |
| Numerals and prices | Barlow Condensed | 700 | 96-148 px |
| Body and captions | Manrope | 600-800 | 40-52 px (min 36) |
| Code, CLI, price badges | JetBrains Mono | 500, 700 | 26-36 px |
| Citations | IBM Plex Mono | 400, 600 | 28 px in Shorts (see decisions) |

Rules:
- **Size floors:**
  - 36 px for data text;
  - 28 px for anything meant to be read (LumReels warns `FONT_SMALL` below that);
  - both apply after any camera scale.
- **Numbers:** in Barlow Condensed or a mono family, so a count-up does not jitter in width. Never in a script or handwriting font.
- **Fonts:**
  - LumReels ships 25 allowlisted families and refuses any other.
  - The brand uses five of them.
  - The profile says `fontsVerified: false`, so read the `FONT_*` lines of every preview.

## Layout

- **Safe stage:** x 72-936, y 192-1460 (864 x 1268 px).
- **Keep meaningful content out of:**
  - y below 192 (status and search UI);
  - x above 936 (the like/share rail);
  - y 1460 and below (title, handle, subscribe).
- **Caption band:** y 1110-1305, x 72-936. The primitive therefore lives in about y 192-1090.
- **Hero:** the hero subject covers at least 40% of the frame. Never a small window on an empty canvas.
- **Poster frames:** frames 0-15 work as a vertical poster: at most 5 bold words of 72 px or more, plus the proof or an A-vs-B split, and no footnotes.
- **Layers per shot:**
  1. background: carbon plus a subtle deterministic texture that never counts as motion;
  2. the primitive;
  3. foreground: caption band, brand chip, progress rail;
  4. one camera move.
- **Mobile crop:** never shrink a full desktop window to 1080 px wide. Crop to the active region.

## Motion envelope

- 30 fps. Every frame is a pure function of t.
- **Entrances:** 0.30-0.45 s, ease outCubic (rise about 24 px and fade in). Exits are 40-50% shorter.
- **Counters:** roll 0.8-1.4 s (outQuad), then hold still at least 1.2 s.
- **Verdict stamp:** 0.22-0.30 s, scale 1.06 to 1.00, on the `stamp` sound.
- **Limits:**
  - at most 3 elements moving at once;
  - no flicker above 4 Hz;
  - no continuously spinning background;
  - no camera shake.
- **Cadence:** a visible change every 0.5-1.5 s inside a shot, and a new subject every 2-4 s.

## Captions

- Burned in on every Short, inside the caption band.
- **Chunks:**
  - 3-6 words, at most 32 characters, at most 2 lines;
  - on a `#181A1E` card at 94% opacity with a 6 px lime bar on the left;
  - Manrope 600-800, 40-52 px.
- **Highlighting:** at most one highlighted token per chunk (lime for a metric, coral for a cost trap). No karaoke bouncing, auto emojis or all caps.
- **Text and timing:**
  - built from display `text`, never from `say`;
  - timed on the measured speech;
  - each chunk shows at least 0.7 s and at most 20 characters per second;
  - no orphan one-word chunks.

## Proof primitives and the shots that draw them

The Bible anchors every material claim with one of four proof primitives:
- ReceiptCard: drawn by `receipt_card`;
- SplitBattleGrid: drawn by `split`, and by `voice_compare` for audio;
- MechanismMeter: drawn by a `data_chart` stacked bar for now. A `mechanism_meter` shot is in the proposal but not in the current build list;
- VerdictMatrix: drawn by `verdict_matrix`.

Every chart and meter axis starts at 0.

## Truthfulness rules that touch the picture

- **Receipts** show `SOURCE: domain/path - VERIFIED <date> - <billing basis>`.
- **Never say:**
  - "100% free", "zero-cost production", "completely unlimited";
  - "saves 80% of tokens", "saves 10 hours a week", "replaces every paid tool";
  - "made 100% with code" when captures or recorded audio are composited.
- **Rejected statistics, never cite:**
  - "7.9% Claude name noise";
  - "92.1% AI share";
  - "Claude Code = 25% share";
  - "37.57 noise-adjusted demand".
- **Costs:**
  - Separate licence fee, subscription, hardware and time.
  - A $0 render still needs an existing AI plan for authoring, plus local hardware and review time. Say so.
  - No plan-price or savings-percentage claim unless it was measured on the owner's own plan and dated.
- **Third-party material:**
  - Never show competitor media; name competitors only.
  - Official pricing screenshots are cropped to the factual part, never altered, and never shown with logos that imply endorsement.
- **Advice:** no personal financial, trading, medical or legal advice.
- **Disclosures:**
  - Disclose the AI-assisted script (human-verified) and the synthetic voice.
  - Affiliate links only when real and disclosed above the fold.
  - An affiliate never picks a winner.

## Packaging

- **Title:**
  - 48-65 characters (hard max 75);
  - a mechanism or tool contrast plus a measurable constraint;
  - no all caps, fake income or "100% FREE".
- The title is a promise that the hook must show (see `editorial-storytelling.md`).
- **Description:**
  - one-sentence test summary and disclosures above the fold;
  - a verification block with versions, dates and licences;
  - at most 3 hashtags.

## Decisions where the sources disagree

Rule (recorded once, here):
- the Bible wins for brand: colour, type, layout, captions, loudness, claims;
- the repo audit wins for Shorts pacing: shot cadence, in-shot events, frame-0 hook;
- where LumReels simply behaves differently, the engine fact wins.

| Topic | Bible / profile | Audit (HyperFrames and others) | We use |
|---|---|---|---|
| Shot cadence | a visual reset every 2.0-3.5 s | a new beat every 2-4 s, shots of 1-2 s | A new subject every 2-4 s; plan holds of 3.2 s or less (the gate WARNs above 3.5 s); proof shots up to 6.5 s if events keep coming |
| In-shot events | not set | an event every 0.5-1.5 s | 0.5-1.5 s |
| Speech rate | 170-195 WPM (2.8-3.25 words/s) | about 2.2 words/s | Plan at 2.6 words/s (the compiler's `WORDS_PER_SEC`), then measure; QA band 2.0-3.4 words/s |
| Hook words | at most 12-16 spoken words in 0-3 s | about 19 words per scene | About 7 spoken words in a 3 s hook beat. 12-16 words cannot fit in 3 s at 2.6 words/s; this is how VIDEO_01's first line overran. The sentence may finish in the setup |
| Text floor | 36 px data, 22 px citations | 28 px readable | 36 px data, 28 px for everything else, citations included (the engine warns below 28) |
| Safe zone | x 72-936, y 192-1460 | text in x 120-888, y 288-1248 | Bible |
| Caption band and size | y 1110-1305, 40-52 px, 3-6 words | bottom edge at y 1248 or above, 78 px base (min 42), 2-6 words | Bible |
| Loudness | -14 LUFS +/-0.5, true peak -1.5 dBTP or lower | -14 to -16 LUFS, -1 dBTP | Bible |
| Dark canvas | carbon on 75-85% | "dark void" is a banned tell | Bible canvas, but filled: hero at least 40% of the frame, never small items floating in empty black |
| Particles and glow | not banned | banned by default as generated tells | Only as the subject of a reviewed hero, where the particles form the meaning; never ambient decoration counted as motion |
| Spinning | no continuous spinning | none | `wireframe_globe` turns slowly, eased, as the subject, for at most 6 s |
| Holds | counters hold 1.2 s or more | shotcraft's "one notch slower" comes from 16:9 promos | Keep the holds (counters 1.2 s, brand mark 1 s, read time 0.5 s + 0.3 s per word), not the overall slowness |
| SFX density | 3-8 per Short, 2.5 s or more apart | none; LumReels guidance says 6-15 per 8 s | Bible. The LumReels number is for its 8 s template scenes |
| Riser | 0.8 s lead-in | none; the LumReels riser is 1.5 s long | Engine: start the riser 1.5 s before the hit |
| SFX timing | whoosh 1 frame before the wipe peak; landings on the exact frame | peak 1 frame after the picture | A whoosh may lead by 1 frame; hits land on the landing frame or 1 frame after, never before |
| Formats | six (A-F) | none | Profile rev 2's four (A, B, E, F) |
| Small mono labels | IBM Plex citations | one repo likes tiny mono labels; HyperFrames bans HUD brackets | Only labels that carry real information (a citation, a real value) |
