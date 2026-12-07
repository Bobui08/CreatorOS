# A5.FINAL: owner session 1 (S7 → N8.1 → key-init → DPAPI probe → CP-B binding)

One elevated window, about 20–25 minutes. Each gate needs its own exact approval from the owner in chat (text in section 0). Stop at the first red error, do not move to the next step, copy the text.

## 0. Approvals (owner types these in chat; each one covers only its own scope)

- `DUYỆT S7: release 42915b4376ebd431e05fb50c3d1651c965233567d32b420f130275babcc24c3e, script c1fb8306ba890dc70971404de02cb531f358c5bf8021bfb90f70ba9a218f327d`
- `DUYỆT N8.1: fa71b4ee2b3c2232845a11122340ac470d53aa1a236fae50605f5eb9bc46c0b5`
- `DUYỆT KEY-INIT` (initialize the real publisher key; no rotation)
- `DUYỆT BINDING cpb-bind-58ea0055d522` (BIND + PLAYBACK for master 59254f06…ca68, YOUTUBE_PRIVATE_CANARY_ONLY; not an upload)
- `DUYỆT T12-A1: 6953c624d527d8a8131a01ae1ba39ad330670a6cc40143cc4953193270e9e094` (create wr-admin; step 5b)
- `DUYỆT T12-A3: ed1c75d2adfb2c42aef38baec058d21485c644ad45986c302d4da15d70fb251f` (remove the owner account from Administrators, only after A2 OK; session 2)

## 1. Open the window

1. Quit the Claude app (tray icon → Quit). The agent does nothing during the session.
2. Ctrl+Shift+Esc → Run new task → `C:\Windows\System32\cmd.exe /d` → tick **Create this task with administrative privileges** → OK. The title must start with `Administrator:`.
3. Paste this whole block (right-click). These are cmd built-ins only (the old `for /f` lines started a child cmd that could run a planted AutoRun; review P0, fixed):

```bat
cd /d C:\Windows\System32
set "ComSpec=C:\Windows\System32\cmd.exe"
set "SystemRoot=C:\Windows"
set "windir=C:\Windows"
set "PATH=C:\Windows\System32;C:\Windows"
set "PATHEXT=.COM;.EXE"
set "PSModulePath=C:\Windows\System32\WindowsPowerShell\v1.0\Modules"
set "COR_ENABLE_PROFILING=" & set "COR_PROFILER=" & set "COR_PROFILER_PATH=" & set "COR_PROFILER_PATH_32=" & set "COR_PROFILER_PATH_64=" & set "CORECLR_ENABLE_PROFILING=" & set "NODE_OPTIONS=" & set "NODE_PATH="
set COR_
set COMPLUS_
C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NoLogo
```

Expected: `set COR_` and `set COMPLUS_` each print `Environment variable … not defined`, then the prompt becomes `PS C:\Windows\System32>`. Anything else: close the window and stop.

4. Log the session (output only; the wr-publisher password goes into a Windows dialog and is never logged):

```powershell
Start-Transcript -Path E:\Downloads\wr-studio\.tmp\a5final\owner-session-1.txt
```

## 2. S7: release update (5–10 min)

```powershell
$b=[IO.File]::ReadAllBytes('E:\Downloads\wr-studio\docs\wr-01\a5-r1\cp-c\S7_OWNER_ONE_PASTE.ps1.txt'); $h=-join([Security.Cryptography.SHA256]::Create().ComputeHash($b)|ForEach-Object{$_.ToString('x2')}); "s7=$h"; if ($h -eq 'c1fb8306ba890dc70971404de02cb531f358c5bf8021bfb90f70ba9a218f327d') { . ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b))) } else { 'HASH MISMATCH - DUNG LAI' }
```

Expected, in order: `s7=c1fb8306…`, `H.0 OK …`, `PLAN update 6cc3bee2…8de7 -> 42915b43…4c3e` (twice), `UPDATE OK digest=42915b43…`, `U.1 OK`, `S7 ADMIN PART DONE…`.
If it fails: run the Resume command it prints (ends with `RESUME OK digest=…`), then stop.

```powershell
Invoke-Pub status
```

A Windows dialog asks for the wr-publisher password (once per window). About 1 minute. `"problems"` must be exactly: `N8_PLACEHOLDER_MISSING:E:\node_modules`, `TRUSTED_KEY_ABSENT`, `LEGACY_TEST_ONLY_KEY_PRESENT`.

## 3. N8.1: protected empty E:\node_modules

```powershell
$b=[IO.File]::ReadAllBytes('E:\Downloads\wr-studio\docs\wr-01\a5-r1\cp-c\N8_1_OWNER.ps1.txt'); $h=-join([Security.Cryptography.SHA256]::Create().ComputeHash($b)|ForEach-Object{$_.ToString('x2')}); "n81=$h"; if ($h -eq 'fa71b4ee2b3c2232845a11122340ac470d53aa1a236fae50605f5eb9bc46c0b5') { . ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b))) } else { 'HASH MISMATCH - DUNG LAI' }
```

Expected: `N8.1 OK O:BAG:SYD:PAI(…SY)(…BA)(…AU)`. Then `Invoke-Pub status`: only `TRUSTED_KEY_ABSENT` and `LEGACY_TEST_ONLY_KEY_PRESENT` remain.

## 4. key-init and the DPAPI probe

```powershell
Invoke-Pub key-init
```

Expected: `{"ok":true,"step":"key-init","keyId":"pk-…","retiredLegacyTestOnlyKey":true}`. The key itself is never printed.

```powershell
Invoke-Pub dpapi-probe
```

Expected: `{"ok":true,…,"roundTrip":true,"update":true,"deleted":true}`.

## 5. CP-B trusted binding (you type both phrases yourself)

```powershell
Invoke-Pub bind-canary wr01 yt-canary wr01-a5r1-cpb-430e23316039e3b0 59254f0681c16ac465e116c9ffa89f71f83f5ac9fe48160b61064f3c1ce8ca68 12a91c74e84897ce6fd751517b7aef13ba1584b2c210e95b47bbd9107d9e7251
```

Check the printed subject: master `59254f06…ca68`, rights `12a91c74…7251`, scope `YOUTUBE_PRIVATE_CANARY_ONLY`, `authorizesUpload: false`. Type the `BIND …` phrase exactly as shown, then the `PLAYBACK …` phrase. Anything else cancels. Expected: `"binding":"TRUSTED_BOUND","humanPlayback":"RECORDED"`.

```powershell
Invoke-Pub status
```

Expected: `"publishing":"ENABLED"`, `"problems":[]`. The live gate is still closed in code; nothing can be uploaded.

## 5b. T12 A1: create wr-admin (same window)

```powershell
$b=[IO.File]::ReadAllBytes('E:\Downloads\wr-studio\docs\wr-01\a5-r1\final\T12_A1_CREATE_WR_ADMIN.ps1.txt'); $h=-join([Security.Cryptography.SHA256]::Create().ComputeHash($b)|ForEach-Object{$_.ToString('x2')}); "a1=$h"; if ($h -eq '6953c624d527d8a8131a01ae1ba39ad330670a6cc40143cc4953193270e9e094') { . ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b))) } else { 'HASH MISMATCH - DUNG LAI' }
```

Type the new wr-admin password twice (any length, not empty; it is not shown or logged). Store it safely: after A3 it is the only way to administer this PC. Expected: `T12.A1 OK …`.

## 6. Close

```powershell
Stop-Transcript
```

Close the window, then continue with `OWNER_SESSION_2_T12.md` (you can reopen Claude first and write `XONG PHIÊN 1`).

## Recovery

| Situation | Action |
|---|---|
| S7 failed | the printed Resume command → `RESUME OK` |
| New release misbehaves (any time later) | `& "$([Environment]::SystemDirectory)\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File E:\wr-publisher\.tools\update-release.ps1 -Root E:\wr-publisher -Mode Rollback` → `ROLLBACK OK digest=6cc3bee2…8de7` |
| Undo N8.1 | `cmd /d /c rmdir E:\node_modules` |
| key-init or binding error | stop; do not delete anything; report |
