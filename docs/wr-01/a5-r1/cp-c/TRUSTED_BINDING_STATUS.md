# CP-C S4: trusted owner key and CP-B binding status

**TRUSTED_BINDING = PENDING_OWNER.** No real key exists yet, and the CP-B receipt is not sealed. Nothing was run as wr-publisher. Real key init and rotation need exact owner approval.

## Trusted owner key (`packages/core/src/publisher-key.ts`)

- **Key file and id:** the key is `data\owner-key.v2.json`, sealed with DPAPI (`owner-key/2`, wr-publisher CurrentUser). Its id is `pk-<16 hex>` = sha256(`wr-publisher-key-id/1\0` + key). The id is printed; the key never is.
- **`key-init`** runs once:
  - it creates the file exclusively (temp file + `link`, so no overwrite and no race);
  - it renames the CP-A dummy `owner.key` to `owner.key.TEST_ONLY.retired-<ts>`;
  - it logs the event to `data\key-events.jsonl`.
- **`key-rotate <currentKeyId>`** requires the exact current id typed by the owner. The old id goes on the revoked list. **Not to be run without separate approval** (GO).
- **Fail closed:** a key file that is a link, an unreadable or invalid key, or a non-DPAPI codec all throw. While the key is ABSENT or INVALID, or the legacy key is still present, the startup report shows `TRUSTED_KEY_*` and publishing is DISABLED.
- **Minting:** `OwnerAuthority.fromTrustedKey` carries `keyId`. `owns(p)` accepts only owner principals minted by that exact authority, so a principal from the dummy-key authority cannot seal (found by test C11).

## Dummy approvals invalidated (C10)

Every approval, playback record or authorization sealed with the CP-A dummy key fails verification under the trusted key (`*_SEAL_INVALID`). A consumed approval cannot be replayed (`RELEASE_APPROVAL_ALREADY_USED`). FIXTURE_VERIFIED.

## CP-B binding (`trusted-binding.ts`, CLI `bind-canary`), CR-CPB-01..04

| CR | What closes it | State |
|---|---|---|
| CR-CPB-01 trusted owner path | Runs only as wr-publisher from the sealed release (`publisher-entry.ts`), after the startup check passes. The owner types the ids **and** a nonce phrase in the elevated window. There is no auto-sign: the receipt in `inbox\` is untrusted data | FIXTURE_VERIFIED; native PENDING_OWNER |
| CR-CPB-02 full re-verification | Re-verified before anything is shown: the artifact sha256 and bytes against the publisher's own verified spool copy; the asset-rights document re-hashed **and** equal to the owner-typed digest (review P2-3); scope `YOUTUBE_PRIVATE_CANARY_ONLY`; disclosure false/false/false; private and unscheduled; QA, playback, rights `CLEARED`, revocation `ACTIVE` | FIXTURE_VERIFIED (C12/C13: 12 tamper cases refused) |
| CR-CPB-03 recheck before dispatch | `canaryBindingProblems` runs in the dispatch gate and again at the final pre-network boundary. It checks: seal and key id, kind, scope, disclosure, expiry (14 days), revocation, artifact, rights digest and status, private and unscheduled manifest, metadata disclosure, paid placement, youtube-only. A trusted authority without this gate is refused (`CANARY_BINDING_GATE_MISSING`, review P2-4) | FIXTURE_VERIFIED (C21–C23) |
| CR-CPB-04 tamper and replay | A forged row inserted straight into SQLite, an edited stored body, a dummy-key or foreign owner session, a wrong phrase, a duplicate bind, an expired binding and a revoked binding are all refused. Rebinding after an approved rotation is allowed under the new key only (review P2-7) | FIXTURE_VERIFIED |

- **Canonical serialization:** `canonicalJson` (sorted keys, no whitespace) is used for every digest. It reproduces the CP-B rights digest `12a91c74…7251` (test "C22 sanity").
- **The binding does not authorize an upload.** Every binding carries `purpose: CANARY_VIDEO_BINDING` and `authorizesUpload: false`, and the A5 live gate is unchanged (`LIVE_PUBLISHING_ENABLED = false`). An upload still needs CP-D/E approvals.
- **Human playback** is a separate typed statement (`PLAYBACK <approvalId> <sha16> <nonce>`). It is never implied by the binding phrase (review P2-3).

## Owner steps (after the S7 release update; exact commands in `RELEASE_UPDATE_AND_ROLLBACK.md` §4)

1. `status`: expect the only problems to be `TRUSTED_KEY_ABSENT` and `LEGACY_TEST_ONLY_KEY_PRESENT`.
2. `key-init`: record the printed `pk-…` id.
3. Put the CP-B submission into `inbox\`. The agent prepares it from `cp-b/OWNER_PLAYBACK_RECEIPT.json` and `cp-b/asset-rights.json`.
4. `bind-canary wr01 yt-canary wr01-a5r1-cpb-430e23316039e3b0 59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68 12a91c74e84897ce6fd751517b7aef13ba1584b2c210e95b47bbd9107d9e7251`. Read the printed subject, type the `BIND …` phrase, then the `PLAYBACK …` phrase.
5. Expected result: `binding: TRUSTED_BOUND`, `humanPlayback: RECORDED`, `authorizesUpload: false`.

This status changes to TRUSTED_BOUND only after step 5 has actually run (GO: "only after actual owner confirmation and protected signing").
