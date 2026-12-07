# WR-01.A5.R1.CP-C S2 fixture rehearsal (agent, NOT elevated, disposable folder, no ACL change outside it).
# Drives update-release.ps1 through: happy update, rollback, injected failure at every step + Resume, a locked file,
# a junction in the release, a pre-existing staging junction, an unexpected owner, an existing journal, and the R.3
# inbox freeze. Prints one PASS/FAIL line per case and a summary. The live E:\wr-publisher is never referenced.
param([Parameter(Mandatory)][string]$Work)
$ErrorActionPreference = 'Stop'
$U = Join-Path $PSScriptRoot 'update-release.ps1'
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$res = New-Object System.Collections.Generic.List[string]
function Rec([string]$n, [bool]$ok, [string]$d = '') { $res.Add(("{0} {1}{2}" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $n, $(if ($d) { ": $d" } else { '' }))) }
function Run([string[]]$a) { $ErrorActionPreference = 'Continue'; $o = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $U @a 2>&1 | Out-String; return $o.Trim() }
function New-Rel([string]$p, [string]$tag) { New-Item -ItemType Directory -Force -Path "$p\app\src","$p\runtime\node" | Out-Null; Set-Content -LiteralPath "$p\app\src\main.ts" -Value "release $tag"; Set-Content -LiteralPath "$p\runtime\node\node.exe" -Value "node $tag" }
function Digest([string]$base) {
  $rows = Get-ChildItem -LiteralPath "$base\app","$base\runtime" -Recurse -File -Force | ForEach-Object { "{0}`t{1}`t{2}" -f $_.FullName.Substring($base.Length + 1).Replace('\','/'), $_.Length, (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
  $s = [string[]]$rows; [Array]::Sort($s, [StringComparer]::Ordinal)
  -join ([Security.Cryptography.SHA256]::Create().ComputeHash((New-Object Text.UTF8Encoding($false)).GetBytes(($s -join "`n") + "`n")) | ForEach-Object { $_.ToString('x2') })
}
function Short([string]$o) { ((($o -split "`n") | Where-Object { $_ -match 'FAIL|OK|INJECTED|failed|RESUME|exists|Resume' } | Select-Object -First 2) -join ' / ') -replace '\s+', ' ' }
function Cur([string]$R) { (Get-Content -Raw -LiteralPath "$R\deploy-record.json" | ConvertFrom-Json).digest }
function Snap([string]$R) { (Get-ChildItem -LiteralPath "$R\data","$R\vault","$R\inbox","$R\outbox" -Recurse -Force | ForEach-Object { "$($_.FullName)|$($_.Length)|$($_.LastWriteTimeUtc.Ticks)" } | Sort-Object) -join "`n" }
function New-Root([string]$R, [string]$from) {
  if (Test-Path -LiteralPath $R) { cmd.exe /d /c "rmdir /s /q `"$R`"" }
  New-Item -ItemType Directory -Force -Path "$R\data","$R\vault","$R\inbox","$R\outbox","$R\logs" | Out-Null
  robocopy.exe "$from\app" "$R\app" /E /NJH /NJS /NFL /NDL | Out-Null; robocopy.exe "$from\runtime" "$R\runtime" /E /NJH /NJS /NFL /NDL | Out-Null
  Set-Content -LiteralPath "$R\data\publisher.db" -Value 'db'; Set-Content -LiteralPath "$R\vault\x.sealed" -Value 'sealed'; Set-Content -LiteralPath "$R\inbox\r.request.json" -Value '{}'
  @{ pubSid = 'S-1-5-21-0-0-0-1001'; agentSid = 'S-1-5-32-546'; digest = (Digest $R) } | ConvertTo-Json -Compress | Set-Content -LiteralPath "$R\deploy-record.json" -Encoding UTF8
}

if (Test-Path -LiteralPath $Work) { cmd.exe /d /c "rmdir /s /q `"$Work`"" }
New-Item -ItemType Directory -Path $Work | Out-Null
New-Rel "$Work\rel1" '1'; New-Rel "$Work\rel2" '2'
$d1 = Digest "$Work\rel1"; $d2 = Digest "$Work\rel2"
$R = "$Work\root"; $F = @('-Fixture', '-FixtureOwnerSid', $me)

# 1 happy update + 2 rollback, publisher state untouched
New-Root $R "$Work\rel1"; $s0 = Snap $R
$o = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
Rec 'update' ($o -match 'UPDATE OK' -and (Cur $R) -eq $d2 -and (Digest $R) -eq $d2 -and (Snap $R) -eq $s0) $o.Split("`n")[-1]
$o = Run (@('-Root', $R, '-Mode', 'Rollback') + $F)
Rec 'rollback' ($o -match 'ROLLBACK OK' -and (Cur $R) -eq $d1 -and (Digest $R) -eq $d1 -and (Snap $R) -eq $s0 -and -not (Test-Path "$R\app.failed")) $o.Split("`n")[-1]

# 3 injected failure after every step, then Resume ends on a verified release (old one, or new one after a full swap)
foreach ($at in 'stage','swap1','swap2','swap3','swap4','swapped') {
  New-Root $R "$Work\rel1"; $s0 = Snap $R
  $o1 = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2, '-FailAt', $at) + $F)
  $blocked = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
  $o2 = Run (@('-Root', $R, '-Mode', 'Resume') + $F)
  $want = if ($at -eq 'swapped') { $d2 } else { $d1 }
  Rec "interrupt-$at+resume" ($o1 -match 'INJECTED' -and $blocked -match 'run -Mode Resume first' -and $o2 -match 'RESUME OK' -and (Cur $R) -eq $want -and (Digest $R) -eq $want -and -not (Test-Path "$R\update-journal.json") -and -not (Test-Path "$R\.staging") -and (Snap $R) -eq $s0) "ends on $(if ($want -eq $d1) { 'previous' } else { 'new' })"
  if ($res[-1] -like 'FAIL*') { $res.Add("   o1: $(Short $o1) | blocked: $(Short $blocked) | o2: $(Short $o2) | cur=$((Cur $R) -eq $want) dig=$((Digest $R) -eq $want) snap=$((Snap $R) -eq $s0)") }
}

# 3b review P2-5/P2-6: the journal lags the filesystem, an undo crashes half-way, a rollback crashes half-way
New-Root $R "$Work\rel1"; $s0 = Snap $R
$null = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2, '-FailAt', 'swap2') + $F)
$jr = Get-Content -Raw -LiteralPath "$R\update-journal.json" | ConvertFrom-Json; $jr.step = 1; ($jr | ConvertTo-Json -Compress) | Set-Content -LiteralPath "$R\update-journal.json" -Encoding UTF8
$o = Run (@('-Root', $R, '-Mode', 'Resume') + $F)
Rec 'journal-lags-fs+resume' ($o -match 'RESUME OK' -and (Cur $R) -eq $d1 -and (Digest $R) -eq $d1 -and -not (Test-Path "$R\app.prev") -and (Snap $R) -eq $s0) (Short $o)
New-Root $R "$Work\rel1"; $s0 = Snap $R
$null = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2, '-FailAt', 'swap3') + $F)
[IO.Directory]::Move("$R\app", "$R\app.failed")   # the undo crashed right after setting the new app aside
$o = Run (@('-Root', $R, '-Mode', 'Resume') + $F)
$o2 = Run (@('-Root', $R, '-Mode', 'Resume') + $F)
Rec 'undo-crash+resume-twice' ($o -match 'RESUME OK' -and $o2 -match 'nothing to do' -and (Cur $R) -eq $d1 -and (Digest $R) -eq $d1 -and -not (Test-Path "$R\app.failed") -and -not (Test-Path "$R\.staging") -and (Snap $R) -eq $s0) (Short $o)
New-Root $R "$Work\rel1"; $s0 = Snap $R
$null = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
$o1 = Run (@('-Root', $R, '-Mode', 'Rollback', '-FailAt', 'restore-app') + $F)
$mid = (Cur $R) -eq $d2   # record not moved before the rolled-back release verified
$blocked = Run (@('-Root', $R, '-Mode', 'Rollback') + $F)
$o2 = Run (@('-Root', $R, '-Mode', 'Resume') + $F)
Rec 'rollback-crash+resume' ($o1 -match 'INJECTED' -and $mid -and $blocked -match 'Resume first' -and $o2 -match 'RESUME OK' -and (Cur $R) -eq $d1 -and (Digest $R) -eq $d1 -and -not (Test-Path "$R\app.failed") -and -not (Test-Path "$R\runtime.failed") -and (Snap $R) -eq $s0) "$(Short $o1) | $(Short $o2)"
# re-review P1: a rollback whose restored release does not verify must never cost the verified current release
New-Root $R "$Work\rel1"; $s0b = Snap $R
$null = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
$null = Run (@('-Root', $R, '-Mode', 'Rollback', '-FailAt', 'restore-app') + $F)
Add-Content -LiteralPath "$R\app\src\main.ts" -Value 'tampered after restore'
$o3 = Run (@('-Root', $R, '-Mode', 'Resume') + $F)
Rec 'rollback-mismatch-keeps-current' ($o3 -match 'rollback reverted' -and $o3 -match 'RESUME OK' -and (Cur $R) -eq $d2 -and (Digest $R) -eq $d2 -and (Test-Path "$R\app.prev") -and -not (Test-Path "$R\app.failed") -and -not (Test-Path "$R\update-journal.json") -and (Snap $R) -eq $s0b) (Short $o3)

# 4 locked file in the live app: the swap fails, the update self-resumes to the previous release
New-Root $R "$Work\rel1"
$fs = [IO.File]::Open("$R\app\src\main.ts", 'Open', 'Read', 'Read')   # readable (hashable) but not deletable: like a running node.exe
try { $o = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F) } finally { $fs.Close() }
Rec 'locked-file' ($o -match 'previous release restored' -and (Cur $R) -eq $d1 -and (Digest $R) -eq $d1 -and -not (Test-Path "$R\update-journal.json")) (Short $o)

# 5 junction inside the new release pointing outside: never followed, staged digest refuses
New-Root $R "$Work\rel1"; New-Rel "$Work\rel3" '3'; New-Item -ItemType Directory -Path "$Work\outside" | Out-Null; Set-Content "$Work\outside\sentinel.txt" 'keep'
cmd.exe /d /c "mklink /J `"$Work\rel3\app\evil`" `"$Work\outside`"" | Out-Null
$d3 = Digest "$Work\rel3"
$o = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel3", '-Digest', $d3) + $F)
Rec 'release-junction' ((Test-Path "$Work\outside\sentinel.txt") -and (Cur $R) -eq $d1 -and $o -match 'UPDATE FAIL' -and -not (Test-Path "$R\app\evil")) (Short $o)

# 6 pre-existing .staging junction, 7 unexpected owner, 8 existing journal: refused before any change
New-Root $R "$Work\rel1"; cmd.exe /d /c "mklink /J `"$R\.staging`" `"$Work\outside`"" | Out-Null
$o = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
Rec 'staging-junction' ($o -match '\.staging exists' -and (Test-Path "$Work\outside\sentinel.txt") -and (Cur $R) -eq $d1) ''
cmd.exe /d /c "rmdir `"$R\.staging`""
$o = Run @('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2, '-Fixture', '-FixtureOwnerSid', 'S-1-5-21-1-2-3-500')
Rec 'unexpected-owner' ($o -match 'unexpected owner' -and (Cur $R) -eq $d1) ''
Set-Content -LiteralPath "$R\update-journal.json" -Value '{"state":"STAGING","step":0}'
$o = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
Rec 'journal-exists' ($o -match 'Resume first' -and (Cur $R) -eq $d1) ''
Remove-Item -LiteralPath "$R\update-journal.json"
$o = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', ('0' * 64)) + $F)
Rec 'wrong-digest' ($o -match 'approved digest' -and (Cur $R) -eq $d1 -and (Digest $R) -eq $d1) ''
# A6 S0: a failed staging cleans itself (no .staging, no journal) and the next correct update just works
Rec 'wrong-digest-cleans-staging' (-not (Test-Path "$R\.staging") -and -not (Test-Path "$R\update-journal.json")) ''
$o = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
Rec 'update-after-failed-staging' ($o -match 'UPDATE OK' -and (Cur $R) -eq $d2 -and (Digest $R) -eq $d2) (Short $o)
$null = Run (@('-Root', $R, '-Mode', 'Rollback') + $F)
# A6 S0: the release's app ROOT replaced by a junction (the TOCTOU the re-check closes): refused, outside untouched
New-Rel "$Work\rel4" '4'; $d4 = Digest "$Work\rel4"; cmd.exe /d /c "rmdir /s /q `"$Work\rel4\app`"" | Out-Null
cmd.exe /d /c "mklink /J `"$Work\rel4\app`" `"$Work\outside`"" | Out-Null
$o = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel4", '-Digest', $d4) + $F)
Rec 'rel-app-root-junction' ($o -match 'UPDATE FAIL' -and (Cur $R) -eq $d1 -and (Digest $R) -eq $d1 -and -not (Test-Path "$R\.staging") -and -not (Test-Path "$R\update-journal.json") -and (Test-Path "$Work\outside\sentinel.txt")) (Short $o)
cmd.exe /d /c "rmdir `"$Work\rel4\app`"" | Out-Null
# A6 S0: a locked item in a stale app.failed: the rollback ends in a clean, readable result (no NativeCommandError)
$null = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
New-Item -ItemType Directory -Force -Path "$R\app.failed" | Out-Null; Set-Content "$R\app.failed\held.txt" 'x'
$fs2 = [IO.File]::Open("$R\app.failed\held.txt", 'Open', 'Read', 'None')
try { $o = Run (@('-Root', $R, '-Mode', 'Rollback') + $F) } finally { $fs2.Close() }
Rec 'locked-remove-clean-fail' ($o -match 'UPDATE FAIL: could not remove' -and (Cur $R) -eq $d2 -and (Digest $R) -eq $d2) (Short $o)
cmd.exe /d /c "rmdir /s /q `"$R\app.failed`"" | Out-Null

# A6 CR-A6-06: retire the kept previous release, journaled; partial failures always end in a clean retire or a kept journal
New-Root $R "$Work\rel1"; $s0 = Snap $R
$null = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
$o = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel1", '-Digest', $d1) + $F)
Rec 'update-refused-while-prev-kept' ($o -match 'run -Mode Retire first' -and (Cur $R) -eq $d2) (Short $o)
$o = Run (@('-Root', $R, '-Mode', 'Retire') + $F)
$rr = Get-Content -Raw -LiteralPath "$R\deploy-record.json" | ConvertFrom-Json
Rec 'retire' ($o -match 'RETIRE OK' -and (Cur $R) -eq $d2 -and (Digest $R) -eq $d2 -and -not (Test-Path "$R\app.prev") -and -not (Test-Path "$R\runtime.prev") -and -not (Test-Path "$R\.retired") -and -not $rr.PSObject.Properties['previousDigest'] -and $rr.retiredPreviousDigest -eq $d1 -and -not (Test-Path "$R\update-journal.json") -and (Snap $R) -eq $s0) (Short $o)
$o = Run (@('-Root', $R, '-Mode', 'Rollback') + $F)
Rec 'rollback-refused-after-retire' ($o -match 'UPDATE FAIL' -and (Cur $R) -eq $d2 -and (Digest $R) -eq $d2) (Short $o)
$o = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel1", '-Digest', $d1) + $F)
Rec 'update-after-retire' ($o -match 'UPDATE OK' -and (Cur $R) -eq $d1 -and (Digest $R) -eq $d1) (Short $o)
foreach ($at in 'retire-app','retire-runtime','retire-moved') {
  New-Root $R "$Work\rel1"; $s0 = Snap $R
  $null = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
  $o1 = Run (@('-Root', $R, '-Mode', 'Retire', '-FailAt', $at) + $F)
  $rb = Run (@('-Root', $R, '-Mode', 'Rollback') + $F)
  $o2 = Run (@('-Root', $R, '-Mode', 'Resume') + $F)
  Rec "retire-interrupt-$at+resume" ($o1 -match 'INJECTED' -and $rb -match 'Resume first' -and $o2 -match 'RESUME OK' -and (Cur $R) -eq $d2 -and (Digest $R) -eq $d2 -and -not (Test-Path "$R\app.prev") -and -not (Test-Path "$R\runtime.prev") -and -not (Test-Path "$R\.retired") -and -not (Test-Path "$R\update-journal.json") -and (Snap $R) -eq $s0) (Short $o2)
}
# a locked file inside runtime.prev: the retire stops with the journal kept, the live release untouched; Resume finishes once unlocked
New-Root $R "$Work\rel1"; $s0 = Snap $R
$null = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
$fs3 = [IO.File]::Open("$R\runtime.prev\node\node.exe", 'Open', 'Read', 'None')
try { $o1 = Run (@('-Root', $R, '-Mode', 'Retire') + $F); $o1b = Run (@('-Root', $R, '-Mode', 'Resume') + $F) } finally { $fs3.Close() }
$o2 = Run (@('-Root', $R, '-Mode', 'Resume') + $F)
Rec 'retire-locked+resume' ($o1 -match 'UPDATE FAIL' -and $o1b -match 'UPDATE FAIL' -and (Digest $R) -eq $d2 -and $o2 -match 'RESUME OK' -and (Cur $R) -eq $d2 -and -not (Test-Path "$R\.retired") -and -not (Test-Path "$R\runtime.prev") -and -not (Test-Path "$R\update-journal.json") -and (Snap $R) -eq $s0) "1: $(Short $o1) | 2: $(Short $o2)"
# a tampered live release: retire refused, both *.prev kept (they may be the only good release)
New-Root $R "$Work\rel1"
$null = Run (@('-Root', $R, '-Mode', 'Update', '-Rel', "$Work\rel2", '-Digest', $d2) + $F)
Add-Content -LiteralPath "$R\app\src\main.ts" -Value 'tampered'
$o = Run (@('-Root', $R, '-Mode', 'Retire') + $F)
Rec 'retire-refused-on-unverified-live' ($o -match 'retire refused' -and (Test-Path "$R\app.prev") -and (Test-Path "$R\runtime.prev") -and -not (Test-Path "$R\update-journal.json")) (Short $o)
# a junction planted as app.prev: refused, its target never entered
New-Root $R "$Work\rel1"
cmd.exe /d /c "mklink /J `"$R\app.prev`" `"$Work\outside`"" | Out-Null
$o = Run (@('-Root', $R, '-Mode', 'Retire') + $F)
Rec 'retire-refuses-junction-prev' ($o -match 'link at' -and (Test-Path "$Work\outside\sentinel.txt")) (Short $o)
cmd.exe /d /c "rmdir `"$R\app.prev`"" | Out-Null

# 9 R.3 inbox freeze (proposal §6 block, root substituted; Guests SID stands in for the agent): agent ACE removed,
#   OWNER RIGHTS limited to RC, an item with its own protected DACL stops the purge, a junction is not entered
$IB = "$Work\freeze\inbox"; New-Item -ItemType Directory -Force -Path "$IB\sub" | Out-Null; Set-Content "$IB\a.txt" 'x'
icacls.exe $IB /grant '*S-1-5-32-546:(OI)(CI)(M)' | Out-Null
cmd.exe /d /c "mklink /J `"$IB\j`" `"$Work\outside`"" | Out-Null
Set-Content "$IB\own.txt" 'x'; icacls.exe "$IB\own.txt" /inheritance:r /grant "*${me}:(F)" | Out-Null
$agentSid = 'S-1-5-32-546'
icacls.exe $IB /remove:g "*$agentSid" | Out-Null; $e1 = $LASTEXITCODE
icacls.exe $IB /grant:r '*S-1-3-4:(OI)(CI)(IO)(RC)' | Out-Null; $e2 = $LASTEXITCODE
$odd = @(); $st = New-Object System.Collections.Stack; $st.Push($IB)
while ($st.Count) { $d = [string]$st.Pop(); foreach ($e in @(Get-ChildItem -LiteralPath $d -Force)) { if ($e.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }; $a = Get-Acl -LiteralPath $e.FullName; if ($a.AreAccessRulesProtected -or @($a.GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier])).Count) { $odd += $e.Name }; if ($e.PSIsContainer) { $st.Push($e.FullName) } } }
$agentLeft = @((Get-Acl -LiteralPath $IB).Access | Where-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -eq $agentSid }).Count
Rec 'inbox-freeze' ($e1 -eq 0 -and $e2 -eq 0 -and $agentLeft -eq 0 -and ($odd -contains 'own.txt') -and -not ($odd -contains 'j')) "stops on: $($odd -join ',')"
cmd.exe /d /c "rmdir /s /q `"$Work\freeze`""
Rec 'freeze-cleanup-kept-sentinel' (Test-Path "$Work\outside\sentinel.txt") ''

$res
$f = @($res | Where-Object { $_ -like 'FAIL*' }).Count
"REHEARSAL $($res.Count - $f)/$($res.Count) PASS"
cmd.exe /d /c "rmdir /s /q `"$Work`""
