# WR-01.A2 — Cross-platform checkpoint (update of the A1 checkpoint)

| Platform | Status | Basis |
|---|---|---|
| Windows 11 (native, 10.0.26340, Node 24.15.0, pnpm 10.17.1) | **WINDOWS_VERIFIED** for A2 | Ran natively: full vitest, E2E (Edge desktop + mobile), research stress (3 seeds, real OS processes, kills), mutation and the real dossier import. |
| macOS | **NOT_RUN** | No authorized macOS host. Nothing was simulated as native. |

## A2-specific portability notes (for the macOS run)
- **Pure research algorithms** (`packages/research`): no OS calls. CSV line endings are normalised (CRLF/LF/BOM) and paths are not used. Expected to be portable; it is still unverified on macOS.
- **Staged import and export files** go through `storage/paths.ts` (`resolveForWrite`, real-path containment) like A1 artifacts. The POSIX symlink branch stays NOT_RUN, as in A1 (F-06).
- **The heavy-suite lock** (`tests/heavy-lock.ts`) uses `fs.writeFileSync(..., {flag: 'wx'})`, which is atomic O_EXCL on both platforms, and `process.kill(pid, 0)` to check liveness. On POSIX, EPERM is treated as alive (implemented). Verify on macOS.
- **The stress harness** sends `SIGKILL` to workers. On Windows that is TerminateProcess; on macOS it is a real SIGKILL. Lease-expiry recovery does not depend on the signal type.
- **The SSRF guard** resolves DNS through `dns.lookup` with the `guardedLookup` hook. The macOS resolver may return IPv6 first; both families are checked. No live network test was run on either OS (public read is off).
- **E2E** uses channel `msedge`. On macOS, use `chrome` or install Edge, and run `pnpm test:e2e` with `WR_E2E_EVIDENCE_DIR` pointing at a macOS evidence folder.

## macOS runbook (when a host is authorized)
```sh
corepack enable && pnpm install --frozen-lockfile
node --version            # must be v24.15.x
pnpm verify
pnpm test:a0
WR_E2E_EVIDENCE_DIR=docs/wr-01/a2/evidence/macos/e2e pnpm test:e2e
node tests/stress/research-stress.ts --seeds 11,23,37
node tests/mutation/run-mutations.ts --out docs/wr-01/a2/evidence/macos --report mutation_report_macos
node tests/backtest/synthetic-replay.ts   # digest must equal the Windows run
```
Record the outputs under `docs/wr-01/a2/evidence/macos/`. Do not overwrite the Windows evidence.
