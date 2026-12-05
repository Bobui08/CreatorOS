# WR-01.A5.R1.CP-B: handoff (Video & Rights Approval)

**CP-B = COMPLETE, ACCEPTED by independent review (2026-12-05).** The owner sent an explicit **APPROVE** bound to SHA `59254f06…ca68`, accepted the GSAP scope and set the 3 disclosure values. The receipt is `OWNER_PLAYBACK_RECEIPT.json` (approvalId `wr01-a5r1-cpb-430e23316039e3b0`, `PENDING_TRUSTED_BINDING`). Nothing was rendered, uploaded or authorized for live publishing. Next: hand off to ChatGPT for review. CP-C does not start automatically.

## Subject

| Item | Value |
|---|---|
| File | `master.mp4`, the **workflow master** (WR 9-stage workflow, pipeline-v2b, final A4.R1 code) |
| Path | `E:\Downloads\wr-studio-a4-media\r1\pipeline-v2b\media\ws-main\r1-pilot\_production\pilot-clipboard-history-v2\render\attempt-1-prun-piwo20dr7r1t\out\master.mp4` |
| SHA-256 | `59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68`, 9,293,438 bytes. Same value in the render receipt |
| Not the subject | The standalone render `final-r2a\clipboard-history-v2-looks.mp4` (`f0385e12…5f95`), which the A4.R1 review watched by mistake |

## Acceptance criteria

| # | Criterion | Status | Evidence |
|---|---|---|---|
| B01 | Master SHA-256 MATCH | **PASS**: recomputed; 36.000 s, 1080×1920, 30/1 fps, 1080 frames, H.264 High, AAC-LC stereo 48 kHz | `MASTER_VIDEO_VERIFICATION.json` |
| B02 | Technical QA PASS | **PASS (reused, hash unchanged)**: 0 findings, -14.1 LUFS, -1.2 dBTP, clean decode, 0/0/0 black/freeze/silence | A4.R1 `PILOT_V2_REPORT.md`, `pipeline-result-v2b-final.json` |
| B03 | Rights evidence complete for the canary | **PASS. Status `CLEARED`** after the owner's GSAP attestation (2026-12-05). Rights digest `12a91c74…7251` (unchanged, rechecked) | `ASSET_RIGHTS_MATRIX.md`, `asset-rights.json` |
| B04 | Content claims verified | **PASS (reused)**; the Clear-all fix is confirmed | `CONTENT_AND_DISCLOSURE_STATUS.md` |
| B05 | Platform disclosure reviewed | **PASS**. Owner values: `containsSyntheticMedia=false`, `selfDeclaredMadeForKids=false`, `hasPaidProductPlacement=false` | same + receipt |
| B06 | Human playback by the owner | **PASS**: the owner states they watched and listened to the whole video and accepts it for the private test | `OWNER_PLAYBACK_RECEIPT.json` (`ownerDecision`, verbatim) |
| B07 | Approval bound to the artifact and rights digest | **PASS**: `artifactSha256` and `assetRightsDigest` both rechecked at approval time | receipt |
| B08 | Scope `YOUTUBE_PRIVATE_CANARY_ONLY` | **PASS**: private, no `publishAt`, no other platform | receipt |
| B09 | The dummy key is not used to authorize live publishing | **PASS by design.** The receipt is an unsigned owner attestation, `PENDING_TRUSTED_BINDING`. Sealing with `recordHumanPlayback` needs the real owner key from checkpoint C | — |
| B10 | Evidence and handoff complete | **PASS** | this folder, `SHA256SUMS` |

## S4 receipt (written 2026-12-05 after the owner's explicit APPROVE)

`OWNER_PLAYBACK_RECEIPT.json` fields:
- `approvalId`;
- `artifactSha256` `59254f06…ca68`;
- `assetRightsDigest` `12a91c74…7251`;
- `contentQa` PASS;
- `humanPlayback` `APPROVED_BY_OWNER`;
- `ownerDecision`: the owner's words, quoted;
- the 3 disclosure values and the GSAP attestation;
- `approvedAt`;
- `scope` `YOUTUBE_PRIVATE_CANARY_ONLY` (no public, no `publishAt`, no Facebook/TikTok);
- `binding` `PENDING_TRUSTED_BINDING`;
- `revocation` `ACTIVE`.

It is void if:
- the master hash changes;
- any asset's rights are revoked (including GSAP);
- the owner revokes it;
- the scope changes;
- checkpoint C binding or any related authorization condition fails.

It does **not** replace the checkpoint E approval of the upload itself.

## Owner notes recorded with the approval

- Creative quality is enough for the technical pilot but is **not** selected as the mass-production standard.
- Do **not** re-render the Win+V video.
- The GSAP attestation covers the internal video-production tool, including commercial and monetized YouTube videos, within the license's limits. This receipt itself still only covers the private canary.
- ChatGPT's independent check (SHA-256, MP4 specs, 18 frames) is recorded as context. The owner's own playback statement is the basis for B06.

## Flags (unchanged)

SECURITY_BOUNDARY_NATIVE = PASS (CP-A scope) · A5_SECURITY_GATE = HOLD · LIVE_PUBLISHING_READY = NO · OAUTH_LIVE = NOT_RUN · LIVE_UPLOAD = NOT_RUN · NATIVE_SCHEDULING_LIVE = NOT_RUN · FACEBOOK_LIVE = BLOCKED · TIKTOK = MANUAL_REQUIRED · MACOS = NOT_RUN · EXTRA_COST = $0 · A6 = NOT_STARTED · **HUMAN_PLAYBACK = PASS (owner-attested, PENDING_TRUSTED_BINDING)** · **RIGHTS = CLEARED (canary master)** · **CP_B = COMPLETE**

No Windows user, ACL or key was changed. There was no OAuth, upload, render, DB migration or external AI call. The only network use was reading two pages (the GSAP license and YouTube's disclosure help).

## Independent review (2026-12-05)

**Verdict: CP-B ACCEPTED** (ChatGPT document review). 10/10 criteria accepted. MASTER_VIDEO_SHA256 = MATCH · TECHNICAL_QA = PASS · HUMAN_PLAYBACK = PASS (owner-attested) · RIGHTS = CLEARED (canary master) · APPROVAL_SCOPE = YOUTUBE_PRIVATE_CANARY_ONLY · TRUSTED_BINDING = PENDING_TRUSTED_BINDING · EXTRA_COST = $0. No Win+V re-render and no CP-B.R1. All CP-B evidence and the receipt are kept as they are.

Requirements carried to checkpoint C:
- **CR-CPB-01:** never auto-sign the unsigned owner attestation from agent-writable storage. Trusted binding must go through the trusted owner approval path.
- **CR-CPB-02:** at trusted binding, re-verify in full the artifact SHA-256, the asset rights digest, the scope and the disclosure values.
- **CR-CPB-03:** check asset rights and revocation immediately before remote dispatch.
- **CR-CPB-04:** add targeted tests against tampering with scope, disclosure and artifact binding, and against approval replay.
