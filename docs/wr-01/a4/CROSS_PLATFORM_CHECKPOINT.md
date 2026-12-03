# A4 cross-platform checkpoint

| Platform | Status | Evidence |
|---|---|---|
| Windows 11 (10.0.26340, 12 cores, Node 24.15, ffmpeg 8.0) | **WINDOWS_VERIFIED = YES (native pilot + suites on this host)** | pilot receipt `pilot-01/final-r2/receipt.json`, QA_REPORT |
| macOS | **MACOS_VERIFIED = NO (NOT_RUN)** | no macOS host available in A4 |
| Linux | NOT_RUN | — |

## Portability decisions already in code
- The engine adapter uses `spawn` with argv arrays and `shell:false`. Tree kill uses `taskkill /T /F` on Windows and
  `process.kill(-pid)` on POSIX, where the child is started `detached` so it leads its own process group. The POSIX branch has
  **not been executed**.
- Path containment uses `realpath` plus `path.relative` and is tested with `..` traversal. Windows junctions resolve through
  `realpathSync.native`; there is no POSIX symlink test on a real POSIX host.
- The env allowlist carries both Windows and POSIX keys (`SYSTEMROOT`, `HOME`, `TEMP`/`TMP`, ...).
- LumReels voice needs `LUMREELS_PYTHON` pointing at an isolated venv. On macOS that is `<lumreels>/.venv-tts/bin/python`;
  the path is configurable and never hard-coded in WR code.
- Media lives outside Git (`E:\Downloads\wr-studio-a4-media\`). WR stores only hashes and relative paths.

## To verify on macOS (owner or A5 host)
1. `pnpm install --frozen-lockfile` and `pnpm -r typecheck`, then the unit and integration suites.
2. Set up LumReels on macOS per its README (owner-run; WR does not install it). Run `doctor()`; it must report the pin, the
   HyperFrames binary, ffmpeg/ffprobe and the Kokoro import.
3. Run `render-final` equivalent on the pilot scene, then compare duration, frames and LUFS (±0.5) with the Windows receipt.
   Byte-identical MP4 is **not** expected across platforms (encoder and fonts differ).
4. Run a cancel/timeout test that kills the process group, then check that no orphan chrome-headless-shell remains.
