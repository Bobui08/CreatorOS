# WR-01.A1 — Cross-platform checkpoint

| Platform | Status | Scope of evidence |
|---|---|---|
| Windows 11 x64 (10.0.26340), Node 24.15.0 | **WINDOWS_VERIFIED (A1 core, simulation)** | typecheck, lint, vitest suite, real-process queue/crash tests, Windows junction escape tests, tree-kill tests, stress with 6 OS processes, mutation runs, Playwright + Edge against the real server |
| macOS | **MACOS_NOT_RUN** | no macOS host was available. Portable code and Windows tests do **not** count as macOS verification (D-08). |

## Portability measures already in code
- Paths: `node:path`, real-path containment, no hard-coded drive letters; reserved-name/ADS/trailing-dot checks are Windows-specific and harmless on POSIX.
- Processes: argument arrays, `shell:false`; tree kill uses `taskkill /T /F` on the exact owned PID on Windows and process-group signalling on POSIX (`packages/agents/src/proc.ts`). The POSIX branch is **untested** here.
- Symlink tests use directory junctions on Windows; the POSIX symlink branch is NOT_RUN.
- Data dir refuses UNC and cloud-sync folders; on macOS also avoid iCloud Drive folders.

## Exact steps for the next (macOS) host
```bash
git clone <local bundle or repo> wr-studio && cd wr-studio
# Node 24.15.0 via nvm/fnm; pnpm 10.17.1 via corepack
pnpm install --frozen-lockfile
pnpm verify
pnpm test:stress
pnpm test:mutation
npx playwright install chromium   # needs owner OK: downloads a browser; or set channel to an installed browser
pnpm test:e2e
```
Record: `sw_vers`, `uname -m`, Node/pnpm versions, every command's exit code and counts. Specifically check: process-group kill of an escaped descendant (A1-T10), symlink escape (A1-T05/T10), `node:sqlite` WAL on APFS, file mode `0600` on `owner.key`.

## Host transfer between machines
Use `wr export` / `wr import` / `wr activate` only (see `RUNBOOK.md`). Single active publisher per workspace. No live DB sync. A missing second OS is NOT_RUN, not PASS.
