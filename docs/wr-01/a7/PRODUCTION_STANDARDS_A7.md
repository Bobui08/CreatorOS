# WR-01.A7: reusable production standards (owner decision on B4, 2026-12-09)

These standards come from the B4 V7 review: the independent subagent review and the ChatGPT review. They apply to every production request through the general queue, not only to Benchmark 01.

**How each standard is enforced:**
- **Pack**: a pinned rule in the director pack. `standards.md` is always sent right after `core.md` (pin `b214ab78…`).
- **Gate**: a hard check in the creative gate that blocks the storyboard.
- **QA**: TECH_QA.
- **Human**: the owner's playback and the independent review. Code cannot judge these.

| # | Standard | Enforcement | Evidence |
|---|---|---|---|
| 1 | The hero animation uses the whole frame | Pack + Human. Compiler: code_swarm canvas up to 1000 px tall and the knot/word viewBox fit (fill ≥ 0.78). A layout change for all shot types needs a creative-profile revision | `p1-primitives.test.ts` code_swarm tests |
| 2 | No purposeless empty space | Pack + Human. The bottom area under media panels is a layout/profile change | DEFERRED: owner profile revision |
| 3 | Fewer slide-like layouts | Gate: `max_same_type_run` ≤ 2, `card_share` ≤ 0.7. Pack: no bullet slides, icon rows, KPI grids | B4 r3 was blocked by this gate |
| 4 | Bigger source code and before/after labels on mobile | Human. Captured labels are part of the hashed image, so the capture page must be built bigger. Code font size is a layout change | DEFERRED: profile revision; recapture rule in the runbook |
| 5 | No ambiguous time headings | **Gate `honest_wording`** (new): a time in a heading needs, in the same clause, a word saying what it measures. Savings wording ("Save 3 hours a week"), lengths ("30-second Short", "30 second Short") and 4-digit or apostrophe decades ("1990s", "'90s") pass; "30s" and "0:45" count as times | `scene-shots.test.ts`; M388, M389, M391, M413-M415, M421, M422. The real b3/b4 bundles are flagged; video01 and b4-r3 are not |
| 6 | Keep AI-assisted script, synthetic voice and deterministic frames apart | **Gate `honest_wording`** (new): every AI-free claim (no AI, AI-free, without AI, zero AI) in ANY viewer-facing text (title, hook, narration, voice lines, captions, shot texts, CTA, disclosures) FAILS unless it is scoped to the frames/drawing and names nothing else (voice, script, words, everything). Claim forms: no/zero (generative) AI, AI-free, without (using) AI, not made with AI, none of it is AI. Only three exemptions: a question ("No AI policy?"), a general statement about AI tools that does not mention making the video ("No AI tool fixes a bad process"), and a comparison label in a beat that also shows the "with AI" side. Disclosures (`Script: Claude…`, `Voice: Kokoro-82M, synthetic`) stay required | M388, M390, M409-M412, M418-M420 |
| 7 | Units and context for every benchmark number | Pack: unit + what was measured. Schema: `stat_counter` carries a unit and fact ids; claims cite facts with source and date | facts require `source` + `retrievedAt` |
| 8 | Fewer engineering metrics without audience value | Pack + Human | — |
| 9 | Better visual storytelling and CTA | Pack (new payoff, one CTA) + Human: the storytelling template questions `payoff_cta` and `not_slides` | `visualStorytellingTemplate()` |
| 10 | Check narration overlap on the audio stems | QA: `voiceTimingAudit` measures each stem's length from voice-meta, checks that render stems are byte-identical (sha256) to the measured STORYBOARD stems, and FAILs on `VOICE_OVERLAP` / `VOICE_TIMING_UNMEASURED` | already in place (A7 RCA F4); B4 V7: 7 lines, no overlap, gaps 0.5-2.2 s |

**Fixed in code during B4:**
- Fade and zoom transitions now go through the background, so two shots' text is never on screen together (M386, M387).
- Chart unit spacing (`uj`, M380).

**Limits, stated honestly:**
- Standards 1, 2, 4, 8 and 9 are not proven by code. A gate PASS is not creative approval.
- Making layout changes across all shot types needs an owner creative-profile revision.
- Benchmark 01 is not optimised further (owner decision).
