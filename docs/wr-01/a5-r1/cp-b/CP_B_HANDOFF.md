# WR-01.A5.R1.CP-B: handoff (Video & Rights Approval)

**CP-B = PENDING_OWNER.** S0–S2 are done by the agent. S3 is waiting for the owner to watch the video and send an explicit APPROVE or REJECT. S4 (the receipt) is not written until then. Nothing was rendered, uploaded or authorized.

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
| B03 | Rights evidence complete for the canary | **PASS for the evidence. Status `CLEARED_PENDING_OWNER_GSAP_ATTESTATION`**. Rights digest `12a91c74…7251` | `ASSET_RIGHTS_MATRIX.md`, `asset-rights.json` |
| B04 | Content claims verified | **PASS (reused)**; the Clear-all fix is confirmed | `CONTENT_AND_DISCLOSURE_STATUS.md` |
| B05 | Platform disclosure reviewed | **REVIEWED**; 3 owner values pending (synthetic media, made for kids, paid placement) | same |
| B06 | Human playback by the owner | **PENDING_OWNER** | — |
| B07 | Approval bound to the artifact and rights digest | PENDING (receipt template below) | — |
| B08 | Scope `YOUTUBE_PRIVATE_CANARY_ONLY` | PENDING (fixed in the template) | — |
| B09 | The dummy key is not used to authorize live publishing | **PASS by design.** The receipt is an unsigned owner attestation, `PENDING_TRUSTED_BINDING`. Sealing with `recordHumanPlayback` needs the real owner key from checkpoint C | — |
| B10 | Evidence and handoff complete | PASS for S0–S2; S4 is added after the owner decides | this folder |

## S4 receipt (written only after an explicit owner APPROVE)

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

If the owner REJECTs: the reason is recorded, CP-B stops, and no new render is made.

## Flags (unchanged)

SECURITY_BOUNDARY_NATIVE = PASS (CP-A scope) · A5_SECURITY_GATE = HOLD · LIVE_PUBLISHING_READY = NO · OAUTH_LIVE = NOT_RUN · LIVE_UPLOAD = NOT_RUN · NATIVE_SCHEDULING_LIVE = NOT_RUN · FACEBOOK_LIVE = BLOCKED · TIKTOK = MANUAL_REQUIRED · MACOS = NOT_RUN · EXTRA_COST = $0 · A6 = NOT_STARTED · **HUMAN_PLAYBACK = PENDING_OWNER** · **RIGHTS = CLEARED_PENDING_OWNER_GSAP_ATTESTATION**

No Windows user, ACL or key was changed. There was no OAuth, upload, render, DB migration or external AI call. The only network use was reading two pages (the GSAP license and YouTube's disclosure help).
