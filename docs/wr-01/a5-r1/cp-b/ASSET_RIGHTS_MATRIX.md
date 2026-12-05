# CP-B.S1: asset rights matrix (workflow master `59254f06…ca68`)

- Machine-readable source: `asset-rights.json`.
- **Asset rights digest:** `12a91c74e84897ce6fd751517b7aef13ba1584b2c210e95b47bbd9107d9e7251`. This is the SHA-256 of the canonical JSON (sorted keys, no whitespace) of `asset-rights.json`.
- Reused evidence: A4 `docs/wr-01/a4/LUMREELS_CAPABILITY_AND_LICENSE.md` and A4.R1 `tests/production/pilot/clipboard-history-v2/provenance.json`.
- Re-checked on 2026-12-05: local license files and hashes, the scene's actual font and image use, and the GSAP license page.

| Asset | License | Commercial | Attribution | Restrictions / notes | Revocation | Status |
|---|---|---|---|---|---|---|
| LumReels 355da733 | MIT | Yes | None on video | — | Not revocable | CLEARED |
| HyperFrames 0.9.102 | Apache-2.0 | Yes | None on video | — | Not revocable (patent clause only) | CLEARED |
| **GSAP 3.15.1** | GSAP Standard No Charge (Webflow, effective 2025-04-30, modified 2025-05-30) | Yes (license FAQ) | Keep the notices; none on video | Forbids tools for building visual animations without code that compete with Webflow. WR is an internal, code-driven MP4 renderer, so its wording puts WR outside that restriction. Video rendering is not named explicitly. Not legal advice | **Revocable** on non-compliance; the terms can be amended (earlier versions stay usable). Not revoked as of 2026-12-05 | **CLEARED** (owner attestation 2026-12-05) |
| Kokoro-82M, voice `am_michael` (offline) | Apache-2.0 | Yes | None | Synthetic stock voice, not a clone of a real person. Training-data provenance is the publisher's own statement | Not revocable | CLEARED |
| Procedural music `upbeat` seed 7303 | MIT (code-generated, no samples) | Yes | None | Not assumed risk-free: no samples, but no fingerprint similarity check either | Not revocable | CLEARED |
| Procedural SFX (44 cues) | MIT (code-generated) | Yes | None | — | Not revocable | CLEARED |
| Fonts: Space Grotesk, Manrope, JetBrains Mono (the only families the scene uses) | SIL OFL 1.1 (license files hashed) | Yes | None for rendered text | Fonts may not be sold on their own | Not revocable | CLEARED |
| Visuals: inline HTML/CSS/SVG, including the Win+V panel mock-up | GENERATED_ORIGINAL | Yes | None | No images, no external URLs, no screenshots and no Windows logo. The panel is labelled "Illustration"; "Windows" is used descriptively only. three.js is vendored but not used | n/a | CLEARED |
| Sample data (`QX7-2M9P`, "123 Market St", `example.com/q3-report`) | n/a | Yes | None | Invented. No personal data or credentials | n/a | CLEARED |

**Rights status: `CLEARED_PENDING_OWNER_GSAP_ATTESTATION`.** Every asset has evidence. The only open item is the owner's confirmation of the GSAP scope: internal video production only, not an unlimited grant. The owner accepted that scope in principle at A4.R1, decision 3. It becomes CLEARED only when the owner confirms it in the CP-B decision. The agent does not attest on the owner's behalf.

**Update 2026-12-05:** the owner accepted the GSAP Standard No Charge License for the internal video-production tool, including commercial and monetized YouTube videos, within the license's limits (verbatim in `OWNER_PLAYBACK_RECEIPT.json`). **Rights status: `CLEARED`** for the canary master. The digest is unchanged. If Webflow revokes or changes the license, this status and the receipt are void.
