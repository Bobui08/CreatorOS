# A0 Evidence Index — run `wr01-a0-20261203`

Host: Windows 11 Home SL Insider 10.0.26340 x64 · i5-11400H 6C/12T · 23.8 GB RAM · GTX 1650 + Intel UHD · E: 284.8 GB free.
Tools: Node v24.15.0, npm 11.12.1, pnpm 10.17.1, Python 3.12.7, FFmpeg/ffprobe 8.0 (gyan.dev essentials), Git 2.42.0.windows.2, Chrome 158.0.8127.38, Claude Code 2.1.333, agy 1.5.18 (`~/.gemini/bin`, not on PATH), Codex CLI not installed.
Host time zone reported by Intl: Asia/Bangkok (UTC+7, same offset as Asia/Ho_Chi_Minh). Run window: 2026-12-03 04:51Z → see A0_HANDOFF.

| Path | What | Class |
|---|---|---|
| research/TRACK_A2_REPOS.md | repo SHAs, licenses, reuse verdicts | DOC_ONLY (public API/ls-remote) |
| research/TRACK_B_PLATFORMS.md, TRACK_B_SOURCES.txt | Composio / YouTube / Meta / TikTok / disclosures / quota scenario; 55 URL fetch log | DOC_ONLY / SEARCH_ONLY / UNKNOWN |
| research/TRACK_C_AGENTS.md, agent-capabilities.draft.json | Claude / agy / Codex headless interfaces | LOCAL_HELP + DOC_ONLY |
| research/TRACK_D2_SOURCES.md, npm_versions.json | research-source access; npm registry versions | DOC_ONLY |
| logs/claude_help.txt, logs/agy_help.txt | sanitized `--help` output | LOCAL (no model call) |
| logs/render_9x16.log, render_16x9.log, render_summary.txt | LumReels engine render logs (exit 0; 72.2 s / 34.1 s engine-reported) | NATIVE_LOCAL_VERIFIED (windows) |
| logs/ffprobe_9x16.json, ffprobe_16x9.json, decode_*.txt (empty = 0 decode errors), render_sha256.txt | output verification | NATIVE_LOCAL_VERIFIED (windows) |
| logs/spike_tests.log | 40 tests, exit code | FIXTURE_VERIFIED (windows) |
| logs/mutation_results.json, mutation_stderr.txt | guard mutants | FIXTURE_VERIFIED (windows) |
| e2e_fixture_run.json | D3 simulated end-to-end trace | FIXTURE (+ render hash NATIVE_LOCAL) |
| ../../../../spikes/render-probe/out-*.mp4 (git-ignored) | rendered probes | artifact, hash in render_sha256.txt |

Source material (untrusted web pages) was used as data only. No page instruction was executed.
