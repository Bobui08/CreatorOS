# What A5 depends on from A4 (do not start A5 without owner GO)

A5_SECURITY_GATE = **HOLD**. LIVE_PUBLISHING_READY = **NO**.

1. **Identities (CR-A3-06).** A4 produces master revisions `masterAssetKey@rN` (artifact `content_id` + `version` + sha256).
   A5 delivers per destination `(master@rN, platform, accountId)`: it must reconcile each destination separately and must never
   re-upload a destination that already succeeded. The "published once" guard stays keyed on the content identity. A distinct
   angle needs a new owner-approved plan slot.
2. **No publish intents in A4.** REVIEW_READY is not publish approval. A5 must add an explicit owner approval step bound to
   the exact master sha256.
3. **Rights and demo receipts (CR-A3-04).** RELEASE_READY needs every used asset receipt CLEARED, plus a DEMO_CAPTURE receipt
   whenever a script claims a demonstration. The GSAP Standard-license owner attestation is still open; see
   LUMREELS_CAPABILITY_AND_LICENSE.
4. **YouTube retention/purge (CR-A3-01)** remains a gate: no automated YouTube read or storage before the retention and
   purge policy is implemented and reviewed. AUTOMATED_YOUTUBE_READ = NO.
5. **Owner DB upgrade (CR-A3-05).** The owner DB is still v3. A5 must follow `OWNER_UPGRADE_PROCEDURE` in QA_REPORT
   (backup, rehearsal on a copy, integrity/FK check, rollback by restore). WR never migrates the owner DB automatically.
6. **Live agents.** No live provider or failover has been verified. The first live call needs the owner to approve the exact
   command (AGENT_CANARY_STATUS).
7. **Human playback.** HUMAN_PLAYBACK = PENDING_OWNER. The owner must watch the pilot MP4 end to end (audio on) before any
   publishing discussion.
8. **Platform policy.** Synthetic-voice and AI-assisted disclosure labels must follow each platform's rules at upload time.
   The bundle carries `disclosures[]`, and A5 must map them to platform fields.
9. **Accepted review residuals (FINAL_RE_REVIEW).** Close these before A5 serves or releases at scale:
   - Re-verify the scene files against the STORYBOARD hashes immediately before RENDER (M2).
   - Add a REVOKED rights receipt (M4).
   - Kill or adopt an orphaned render tree after a hard worker death, so a retry does not render twice (M5).
   - Add a verified-hash cache for the media route; it currently reads the whole master per request (R2-3).
   - Probe a verified copy in TECH_QA (R2-4).
   - Set LumReels to "no edge-tts fallback" upstream, or keep the network blocked during render. A Kokoro failure may still
     *attempt* edge-tts, but its result is always refused (I1 residual).
