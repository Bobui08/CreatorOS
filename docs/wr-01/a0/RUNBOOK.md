# WR-01 A0 — Runbook (reproduce the A0 evidence)

Requirements: Node ≥ 24 (A0 used v24.15.0); no npm install (spikes have zero dependencies); FFmpeg 8.0 for probe checks; LumReels checkout with its own `npm install` already done (A0 used `E:\Downloads\lumreels` @ `355da733`).

## 1. Spike tests (no network, no AI, no external writes)
```powershell
cd E:\Downloads\wr-studio\spikes
node --test --test-reporter=spec "router/router.test.ts" "queue/queue.test.ts" "e2e/e2e.test.ts"
```
Expected: 45 tests (30 router + 8 queue + 7 e2e), 0 failures. Traces go to `spikes/.tmp/`. To deliberately refresh the evidence trace, set `WR_WRITE_EVIDENCE=1` for one run of `e2e/e2e.test.ts`, then regenerate SHA256SUMS.

## 2. Guard mutation check
```powershell
node mutation/run-mutations.mjs > ..\docs\wr-01\a0\evidence\logs\mutation_results.json
```
Expected: 21 mutants, all KILLED (about 6 min). Each mutant runs in an OS temp copy, which is deleted afterwards. A surviving tree-kill mutant would leak a detached `node -e setInterval(...)` process. The script kills those automatically; to do it by hand:
```powershell
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*setInterval(()=>{}, 1000)*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

## 3. Synthetic LumReels render probe (no AI, no audio, no network)
```powershell
cd E:\Downloads\wr-studio\spikes\render-probe
node E:\Downloads\lumreels\engine\render.mjs scene-9x16 -o out-9x16.mp4 --quality draft
node E:\Downloads\lumreels\engine\render.mjs scene-16x9 -o out-16x9.mp4 --quality draft
ffprobe -v error -show_entries format=duration:stream=codec_name,width,height,r_frame_rate,nb_frames -of json out-9x16.mp4
```
The engine copies `lib/` into each scene dir (git-ignored). MP4/JPG outputs are git-ignored; hashes are recorded in `evidence/logs/render_sha256.txt`. Renders are deterministic in frames, but the encoder can produce byte-different output across machines and versions, so compare ffprobe fields, not hashes, across hosts.

## 4. Evidence integrity
```powershell
cd E:\Downloads\wr-studio   # paths in SHA256SUMS are repo-relative; Git Bash: sha256sum -c docs/wr-01/a0/SHA256SUMS
Get-Content docs\wr-01\a0\SHA256SUMS | ForEach-Object { $h,$f = $_ -split '\s+\*?',2; if ((Get-FileHash $f -Algorithm SHA256).Hash.ToLower() -ne $h) { "MISMATCH $f" } }
```

## Cleanup
`spikes/.tmp/`, `spikes/render-probe/**/lib/`, `spikes/render-probe/**/.hyperframes/`, `*.mp4`, `*.jpg` can be deleted. Outside `E:\Downloads\wr-studio`, A0 created only: transient mutation copies `%TEMP%\wr-mut-*` (deleted by the script), an early stray `%TEMP%\docs\wr-01\a0\evidence\e2e_fixture_run.json` (cause fixed per F-14, file removed), and the HyperFrames engine cache under the user profile (`~/.cache/hyperframes`). No LumReels repo file was written (`git status` unchanged).

## Limitations
Windows only; macOS NOT_RUN. Fake providers and fake platforms only. No live account, OAuth, upload or model call.
