# CR-09: new-topic candidate (not VIDEO08, not Built With Code, not the CSV demo)

Source: approved plan v2 (`auth-8mwfrxdynzcq`, `docs/wr-01/a7/plan/plan-a7-v2.json`). The plan is unchanged.

## Choice
| Slot | Title | Real demo | Creator workflow | Visuals | Verified assets now | Verdict |
|---|---|---|---|---|---|---|
| **a7-05** | **Read This Before You Monetize a Free AI Voice** | the narration itself is Kokoro running locally ($0, no model call) | voiceover for a monetized channel | the clause, the badge, the switch | Kokoro card capture (hash matches, shows "License: apache-2.0"); local voice works | **PRIMARY** |
| a7-04 | How Extra AI Tool Connectors Quietly Fill Your Context Window | CLI context readout with and without a throwaway MCP config | AI power users | context meter filling | none yet; needs a recorded CLI capture | ALTERNATE |
| a7-08 | Why Pasting the Same Doc Every Chat Burns Your AI Plan | a diagram only | yes | weak (diagram) | official article | not chosen |
| a7-11 | Same Free AI Voice, Two Mixes | ffmpeg measurements | audio craft | waveforms | yes | not chosen (engineering exploration) |

## Honest blocker found during validation
The stored capture for A3-EV-0018 (`license_09_elevenlabs_tos_noncommercial_free.png`, hash e8c5208b… matches) shows only the **top** of the Terms page: the title, "Last Updated: 09 October 2026" and the preamble. **It does not show section (i), the non-commercial sentence.** It therefore cannot be audience-facing proof. In the request it is tier **INTERNAL** (page and date verification only), and the audience proof `a-terms-i` has no file yet.
- **Owner step (free, no account, no model call):** open https://elevenlabs.io/terms-of-use and scroll to section (i). Take a screenshot that shows the free-use sentence, then register it with a rights receipt. After that, `a-terms-i` gets its sha256 and receiptId, and the digests are recomputed.
- The Kokoro card capture is also UNKNOWN until the owner attests its receipt. Captures are never self-cleared.

## Request (validated locally, $0)
- File: `docs/wr-01/a7/recovery/new-topic/request-a7-05-free-voice.json`, requestId `a7-05-free-voice-r1`.
  - Mode: PLANNER, slot a7-05-w3-s15. Brief: AUDIENCE_FIRST, PROFESSIONAL.
  - 6 facts. Forbidden wording: "100% free", "completely free", "unlimited", "legal advice", "guaranteed".
  - Evidence tiers: AUDIENCE_PROOF a-terms-i (pending) and a-kokoro-card; INTERNAL a-terms-top and a-pricing.
- Schema: OK. Registered in the **sim** data only (`.tmp/a7-data-sim`, ws wr01).
- `agent-plan` (DRY RUN, no call):
  - SCRIPT input 22,977 / 24,000 characters; director pack includes `mode-story.md` (CR-02); input sha256 `311e0abc…62cb`.
  - claude-code-cli approval digest (DRAFT) `eea7f44bb99fb42048907951288bad629dec4541899eb9e71ee5b86daff61c7d`.
- `author-plan` (DRY RUN, no call):
  - request digest `3af26b83…a56f`; model claude-opus-5-5, effort max, 60 min, 120 turns.
  - MCP code closure 13 files (`f3cf2e0d…5e64`).
  - Authoring approval digest (DRAFT) `e46934015b74288952fc8a1ad812fe33ab828be2b98e77370b12bfb5682139fa`.
- Both DRAFT digests become void when the request gets the new capture or when any pinned module changes. **Do not approve them now.** The final package is issued after the capture.

No live session ran, so there is no MP4 for this topic.

## Update 2026-12-11: capture of Section 1(c) done, request r2
- **Capture.** At the owner's request, WR captured `elevenlabs-terms-1c-use-restrictions.png` from the live public page (no login). Folder: `E:\Downloads\wr-studio-a7-captures\`.
  - Captured 2026-12-11T15:22Z with headless Chromium at 900 px, 2x scale, through Playwright.
  - The page returned HTTP 200 and is titled "ElevenLabs Terms Of Service (Non-EEA)", Last Updated 09 October 2026.
  - No consent banner appeared and the image was not edited.
  - Provenance (paragraph text verbatim, hashes): `elevenlabs-terms-capture.json`.
  - sha256 `81d6142cf06f4a334c3d86d817feff473f3df651800a497335638636c0e8af58`.
  - A context frame showing where the paragraph sits on the page: `elevenlabs-terms-context-viewport.png`.
- **Imports.** Both captures are imported into the sim data (`production input`): the Terms 1(c) capture, and the Kokoro card `9fbd5a5e…`.
- **Request r2.** `request-a7-05-free-voice-r2.json`, registered in the sim:
  - `a-terms-i` now cites the new capture and the receipt `rc-a705-terms-1c`;
  - `a-kokoro-card` cites the receipt `rc-a705-kokoro-card`;
  - requestDigest `78b11baa55eab1741bd36acf8eb5b6babf56a9a6168f7a35aba5f8579850f0cc`.
- **Receipts.** Drafted only: `receipt-rc-a705-terms-1c.json` and `receipt-rc-a705-kokoro-card.json`. **They are NOT added.** Adding them is the owner's attestation; WR never self-clears.
- **DRAFT digests, r2.** Recompute them after the receipts are added; approve only what the recomputation prints.
  - **SCRIPT (agent-plan):**
    - claude-code-cli, model claude-sonnet-5-5 (the default);
    - input 23,257 / 24,000 chars, input sha `a0cca9e2…d223`;
    - approval digest `b8a2dff951dfa072b4216997d292298c1fabd5f2948a7b362901dd8a016fb753`.
  - **Authoring (author-plan):**
    - claude-opus-5-5, effort max, 60 min, 120 turns;
    - MCP closure 24 files `40bf7ded…1cd5`;
    - approval digest `87291a35dcc8eb16c7fb4a086ffea7d84f49d22e3c09efc1aeea959e05dbbc7a`.
- r1 and its digests are superseded.
