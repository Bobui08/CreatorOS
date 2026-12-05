# CP-C S3: DPAPI vault, native probe report

**Status:** C06 = NATIVE_VERIFIED (agent identity, dummy secrets only). C07 (cross-user isolation) = PENDING_OWNER: it needs the release update (S7), then `dpapi-probe` run as wr-publisher.

## Implementation

`packages/core/src/dpapi.ts`:

- **`DpapiCodec` (SecretCodec):**
  - Scope is `CurrentUser`; there is no plaintext fallback, and any failure throws.
  - Entropy is `wr-publisher-dpapi/1:<purpose>`, which binds each blob to a purpose. The purposes are `vault/1` and `owner-key/2`.
  - Each call runs the absolute `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile` with a constant script that uses .NET `ProtectedData`.
  - The secret travels as base64 on stdin, never on the command line.
  - The child gets a clean environment (`SystemRoot`, `PATH`=System32, `PSModulePath` only).
  - Input is capped at 64 KiB.
  - Errors are `DPAPI_PROTECT_FAILED` / `DPAPI_UNPROTECT_FAILED` and never contain secret material.
- **`AtomicSealedFs` (SealedFs):**
  - Refuses a vault directory or blob that is a link (junction or symlink).
  - Writes a temp file (`wx`), fsyncs it, then renames it, so an update is atomic and a crash leaves the old or the new blob, never a torn one.
  - Delete removes the blob.
- `SealedFileKeychain` (existing) stores only sealed blobs.

## Native results (agent account, medium integrity, 2026-12-05)

Test: `packages/publishing/test/cpc-security.test.ts`, "C06 DPAPI vault (native)".

| Check | Result |
|---|---|
| Round trip of a dummy value | PASS |
| Update replaces the value atomically | PASS |
| Delete, then get returns null | PASS |
| Blob on disk does not contain the dummy value | PASS |
| One flipped byte in the blob makes unprotect fail | PASS (`DPAPI_UNPROTECT_FAILED`) |
| A blob sealed for `vault/1` does not open as `owner-key/2` | PASS |
| Error text contains no secret | PASS |
| Vault directory that is a junction is refused | PASS |
| Cost | about 0.8 s per protect/unprotect call (one PowerShell start) |

## Pending (owner, after S7)

The owner runs these in the elevated window, in the wr-publisher launch block (see `RELEASE_UPDATE_AND_ROLLBACK.md` §4):

1. **C06 as wr-publisher:** `dpapi-probe`. Expected: `{"ok":true,"step":"dpapi-probe","roundTrip":true,"update":true,"deleted":true,...}`. It copies the sealed dummy blob to `outbox\dpapi-probe.sealed`.
2. **C07, agent side, normal shell:** try to unprotect `E:\wr-publisher\outbox\dpapi-probe.sealed` with purpose `vault/1`. Expected: `DPAPI_UNPROTECT_FAILED`, because the blob is bound to the wr-publisher master key. The command is in `RELEASE_UPDATE_AND_ROLLBACK.md` §5.

Until both pass, `DPAPI native isolation` in the CP-D matrix stays PENDING_OWNER.
