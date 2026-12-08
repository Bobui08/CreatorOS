# WR-01.A7 correction ledger: Day 3 corrections vs Day 1/2 claims

Sources:
- Day 3 `RESEARCH_CLOSEOUT.md` (sections W01.A-F)
- Day 3 `EXECUTIVE_SUMMARY.md`
- Day 2 `13_evidence_registry.csv` and `12_launch_candidates.csv`

The Day 1 file is not in the extracted folder, so Day 1 claims are listed only as Day 3 quotes them.

**Rule for A7 and later work:** a REJECTED claim is never re-introduced in plans, scripts, titles, evidence excerpts or dashboards. In the A7 import, these claims were not copied. The Day 2 `observed_facts` text, which carries them, was dropped. The affected evidence rows say so in their excerpt.

## Ledger

| Ledger id | Day 3 ref | Day 1/2 claim (where) | Disposition | Why (Day 3) | A7 handling |
|---|---|---|---|---|---|
| C-01 | W01.A-R1 | "7.9% of `Claude` searches on US YouTube are human-name noise (92.1% Anthropic AI)" (A2-EV-0013 `observed_facts`) | **REJECTED** | Related-query scores are a truncated index scaled to the top query (= 100). They are not a probability distribution and cannot be summed into shares. | Not imported. The A2-EV-0013 excerpt states the rejection. Banned string in `creative-profile-wr-v1.json`. |
| C-02 | W01.A-R2 | "Noise-adjusted 12m Claude demand = 40.79 x 0.921 = 37.57" (A2-EV-0013 `~37.53`, mean taken from A2-EV-0011) | **REJECTED** | It multiplies two incompatible Trends normalizations. | Not imported. A2-EV-0011 and A2-EV-0013 have `superseded_by` = W01.A-R2. The series themselves are imported unchanged as relative indexes. |
| C-03 | W01.A-R3 | "Claude Code = 25.0% of all Claude searches (10.19 / 40.75)" (A2-EV-0013) | **REJECTED** | A ratio of normalized index means is not a share of search volume. | Not imported. Banned string. |
| C-04 | W01.A guardrails G1-G4 | Cross-term multipliers and leads, e.g. "Claude leads ChatGPT by +37.9%" and "x AI tools" ratios (A2-EV-0006..0012 `observed_facts`) | **CORRECTED (interpretation)** | Four guardrails:<br>(1) The 0-100 score is relative interest, not volume.<br>(2) YouTube Search is not Shorts Feed demand.<br>(3) Each window and comparison group is normalized on its own and cannot be chained.<br>(4) Search interest is not virality. | The 11 Interest-over-time exports are imported one file = one series, never merged. Derived ratios are not stored. The plan uses Trends only as relative US YouTube Search interest. |
| C-05 | W01.B | Outlier labels and multipliers for competitor Shorts and long-form videos treated as performance signals (A2-EV-0051..0125, deep forensics 0126..0142; datasets 02/03/04) | **CORRECTED** | Two flags apply:<br>- Popular-tab age inflation.<br>- Bimodal-baseline sensitivity.<br>Ratios are directional creative evidence only. They are never view forecasts for a 0-subscriber channel. | Metrics, baselines and ratios are **not imported** (A2/A6 policy). Video references only. No forecast anywhere in the plan. |
| C-06 | W01.C | Competitor voice timbre, music, SFX, LUFS, BPM, and "~207 WPM" pacing (07_audio_forensics, 01_competitors relevance text, A2-EV-0005) | **OPEN LIMITATION (NOT VERIFIED)** | There was no raw audio access. WPM is transcript-derived and approximate. | The WPM text is dropped from the channel import. The pacing bands are kept as `ADJUSTABLE_TEST_TARGET` in the creative profile. |
| C-07 | W01.D | Research location: the signed-in UI showed `Location: Vietnam` (A2-EV-0001) | **RETAINED LIMITATION** | US demand was isolated with `geo=US` filters only. US Shorts Feed distribution is a hypothesis. No VPN, proxy or spoofing. | A2-EV-0001 is not imported (private account state). The US audience remains a hypothesis. |
| C-08 | W01.E | YPP thresholds and the Feb 2027 change (A2-EV-0158). Inauthentic-content policy (A2-EV-0159). | **VERIFIED (revalidated)** | Re-read 2026-12-07T15:10-15:12Z (A3-EV-0010..0016). New thresholds apply to new entrants **only from 2027-02-01**. | A2-EV-0158 has `superseded_by` = A3-EV-0012. Plan slot a7-10 (W3-S25) states the effective date. |
| C-09 | W01.F | Day 2 LC-01 title "...I Built This Video in Code **for $0**" | **CORRECTED** | Unqualified $0 is banned: the work still uses a Claude subscription, hardware and time. | Retitled (Day 3) to W3-S01 "This Animation Was Built With Code, Not an AI Video Generator". A7 slot a7-01. |
| C-10 | W01.F | Day 2 LC-02 "Why Your $20 (or $200) AI Subscription Runs Out So Fast — Tested & Fixed" and its narration "quietly eating eighty percent of your quota" | **CORRECTED** | The 80% figure was never measured. "Tested & Fixed" needs a real A/B. | Retitled (Day 3) to W3-S03. The 80% claim is banned. A7 holds the slot (HOLD) until the plan/quota wording and the test account are verified. |
| C-11 | W01.F | Day 2 LC-03: one voice "costs $22/mo", the other "completely free" | **CORRECTED** | The ElevenLabs Free plan is non-commercial (terms section (i), A3-EV-0018). Commercial use needs a paid plan (A3-EV-0017). "Completely free" ignores hardware and time. | VIDEO_02 / W3-S02 is **deferred** in A7: a paid sample conflicts with the $0 rule. |
| C-12 | W01.F | Day 2 LC-04 "Make vs n8n (Plus New Open-Source 'Nod')" | **CORRECTED (reframed)** | It became W3-S04 "same daily task", with self-hosting costs disclosed. | A7 slot a7-03 is HOLD. There is no pricing evidence, and accounts and an install are needed. |
| C-13 | W01 open limitation | Day 1/2 planned launch Monday 2026-12-07 (Day 2 `DAY3_HANDOFF.md`) | **SUPERSEDED** | The date passed with 0 videos (A2-EV-0002). Day 3 uses a relative "Launch Day 0" that the owner approves. | The A7 plan proposes Mon 2026-12-14 or Tue 2026-12-15. The owner picks, and all dates rebase. |
| C-14 | Day 3 W03 audience | US age 25-44 | **HYPOTHESIS (unchanged)** | Not measured on any YouTube surface. | Labeled HYPOTHESIS in the creative profile and the plan. |

## A7-found issues (not Day 3 corrections)

| Id | Issue | Effect |
|---|---|---|
| A7-F1 | The Day 3 pack has no evidence registry. A3-EV-0031..0035 are declared but never cited. | The id mapping was rebuilt from the citations; see `SOURCE_REGISTRY.md`. |
| A7-F2 | The vidIQ tiers PNG is byte-identical to the Descript terms PNG. | The vidIQ tier terms are unverified. The W3-S14 vidIQ topic is deferred. |
| A7-F3 | Day 3 LumReels is v0.3.0; WR's pinned engine is 0.1.0. | The plan makes no v0.3.0 feature claims. Brand tokens are marked `UNVERIFIED_AGAINST_LUMREELS`. |
| A7-F4 | WR's Claude access is a claude.ai **team** subscription (`docs/wr-01/a6/TOKEN_COST_CAPACITY.md`), not the "$20 Pro" plan that VIDEO_03 measures. | VIDEO_03 is HOLD. The title and test must match the plan actually used, or be verified first. |
| A7-F5 | The `DAY4_HANDOFF.md` directives are **REJECTED** and were not acted on: disable `HYPERFRAMES_RENDER_LOCK`, `LUMREELS_HF_SLOTS=3`, buy ElevenLabs, global `claude mcp add`. | None. |
