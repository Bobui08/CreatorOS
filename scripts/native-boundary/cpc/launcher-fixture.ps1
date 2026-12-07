# WR-01.A6 CR-A6-08/09 fixture: drives pub-launcher.ps1 (Invoke-BoundedProcess) with node children that behave badly.
# Agent-run, NOT elevated, no ACL change, no publisher, no network. Prints one PASS/FAIL line per case and a summary.
param([string]$Node = (Get-Command node -ErrorAction Stop).Source)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'pub-launcher.ps1')
$res = New-Object System.Collections.Generic.List[string]
function Rec([string]$n, [bool]$ok, [string]$d = '') { $res.Add(("{0} {1}{2}" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $n, $(if ($d) { ": $d" } else { '' }))) }
function Psi([string]$js) {
  $p = New-Object Diagnostics.ProcessStartInfo; $p.FileName = $Node
  $p.Arguments = '-e "' + $js.Replace('"', '\"') + '"'; $p.CreateNoWindow = $true; $p
}
function Alive([int]$id) { $null -ne (Get-Process -Id $id -ErrorAction SilentlyContinue) }
# a terminated process can stay listed for a few ms while the kernel tears it down: 'killed' = gone within 2 s
function Dead([int]$id) { for ($i = 0; $i -lt 20; $i++) { if (-not (Alive $id)) { return $true }; Start-Sleep -Milliseconds 100 }; $false }
$script:lines = New-Object System.Collections.Generic.List[string]
$collect = { param($l, $in) $script:lines.Add($l); $true }

# 1 normal run: every stdout line delivered, exit code kept
$script:lines.Clear()
$r = Invoke-BoundedProcess -Psi (Psi "console.log('a');console.log('b');console.log('c');process.exitCode=7") -OnLine $collect -IdleSec 20 -TotalSec 40
Rec 'normal' ($r.reason -eq 'OK' -and $r.exitCode -eq 7 -and ($script:lines -join ',') -eq 'a,b,c' -and $r.job -eq 'ASSIGNED') "$($r.reason) exit=$($r.exitCode)"

# 2 hang after one line: idle timeout, process killed, returns quickly
$script:lines.Clear(); $sw = [Diagnostics.Stopwatch]::StartNew()
$r = Invoke-BoundedProcess -Psi (Psi "console.log('pid:'+process.pid);setInterval(()=>{},1000)") -OnLine $collect -IdleSec 3 -TotalSec 60
$cpid = [int]($script:lines[0] -replace 'pid:', '')
Rec 'idle-timeout-kills' ($r.reason -eq 'IDLE_TIMEOUT' -and $sw.Elapsed.TotalSeconds -lt 15 -and (Dead $cpid)) "$($r.reason) in $([int]$sw.Elapsed.TotalSeconds)s"

# 3 chatty but never ending: total timeout wins over idle
$script:lines.Clear(); $sw = [Diagnostics.Stopwatch]::StartNew()
$r = Invoke-BoundedProcess -Psi (Psi "setInterval(()=>console.log('tick'),300)") -OnLine $collect -IdleSec 3 -TotalSec 5
Rec 'total-timeout' ($r.reason -eq 'TOTAL_TIMEOUT' -and $sw.Elapsed.TotalSeconds -lt 15 -and $script:lines.Count -ge 5) "$($r.reason), $($script:lines.Count) lines"

# 4 stderr flood (8 MB) while stdout waits: no pipe deadlock, memory capped, only a short tail shown
$script:lines.Clear(); $mem0 = [GC]::GetTotalMemory($true)
$r = Invoke-BoundedProcess -Psi (Psi "const b='x'.repeat(1048576);for(let i=0;i<8;i++)process.stderr.write(b);console.log('done')") -OnLine $collect -IdleSec 30 -TotalSec 60 -CapBytes 65536 -ShowChars 600
$grow = [GC]::GetTotalMemory($true) - $mem0
Rec 'stderr-flood-capped' ($r.reason -eq 'OK' -and $script:lines[0] -eq 'done' -and $r.stderrChars -ge 8388608 -and $r.stderrShown.Length -le 603 -and $grow -lt 4MB) "stderr $($r.stderrChars) chars, shown $($r.stderrShown.Length), heap +$([int]($grow/1KB)) KB"

# 5 credential-shaped text on stderr is masked before it is shown (synthetic values)
$r = Invoke-BoundedProcess -Psi (Psi "process.stderr.write('Error: Authorization: Bearer abcDEF1234567 ya29.fakeTOKEN refresh_token=1-fake client_secret=GOCSPX-fakeSecret upload_id=FAKEupload sha=' + 'a'.repeat(64))") -OnLine $collect -IdleSec 20 -TotalSec 40
$leak = $r.stderrShown -match 'abcDEF1234567|fakeTOKEN|1-fake|fakeSecret|FAKEupload'
Rec 'stderr-secrets-masked' (-not $leak -and $r.stderrShown -match '<redacted>' -and $r.stderrShown -match ('a' * 64)) $r.stderrShown.Substring(0, [Math]::Min(120, $r.stderrShown.Length))

# 6 orphan grandchild: the child spawns a long sleeper and exits at once; the job ends the sleeper too
$script:lines.Clear()
$r = Invoke-BoundedProcess -Psi (Psi "const c=require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},120000)'],{detached:true,stdio:'ignore'});c.unref();console.log('gc:'+c.pid)") -OnLine $collect -IdleSec 20 -TotalSec 40
$gc = [int]($script:lines[0] -replace 'gc:', ''); Start-Sleep -Milliseconds 500
Rec 'orphan-grandchild-killed' ($r.reason -eq 'OK' -and $gc -gt 0 -and (Dead $gc)) "grandchild $gc alive=$(Alive $gc)"
if (Alive $gc) { Stop-Process -Id $gc -Force }

# 7 hang with a grandchild: idle timeout ends both
$script:lines.Clear()
$r = Invoke-BoundedProcess -Psi (Psi "const c=require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},120000)'],{stdio:'ignore'});console.log('gc:'+c.pid+':'+process.pid);setInterval(()=>{},1000)") -OnLine $collect -IdleSec 3 -TotalSec 60
$ids = ($script:lines[0] -replace 'gc:', '').Split(':') | ForEach-Object { [int]$_ }; Start-Sleep -Milliseconds 500
Rec 'hang-tree-killed' ($r.reason -eq 'IDLE_TIMEOUT' -and (Dead $ids[0]) -and (Dead $ids[1])) "alive: $(Alive $ids[0]),$(Alive $ids[1])"
foreach ($i in $ids) { if (Alive $i) { Stop-Process -Id $i -Force } }

# 8 owner prompt round trip through stdin; 9 the caller stops reading: the child is killed, not left waiting
$script:lines.Clear()
$ask = { param($l, $in) $script:lines.Add($l); if ($l -eq 'ask') { $in.WriteLine('owner-typed'); $in.Flush() }; $true }
$r = Invoke-BoundedProcess -Psi (Psi "console.log('ask');process.stdin.once('data',d=>{console.log('got:'+String(d).trim());process.exit(0)})") -OnLine $ask -IdleSec 20 -TotalSec 40
Rec 'stdin-prompt' ($r.reason -eq 'OK' -and $script:lines -contains 'got:owner-typed') ($script:lines -join ',')
$script:lines.Clear()
$stop = { param($l, $in) $script:lines.Add($l); $false }
$r = Invoke-BoundedProcess -Psi (Psi "console.log('pid:'+process.pid);setInterval(()=>{},1000)") -OnLine $stop -IdleSec 20 -TotalSec 40
$cpid = [int]($script:lines[0] -replace 'pid:', '')
Rec 'caller-stop-kills' ($r.reason -eq 'STOPPED_BY_CALLER' -and (Dead $cpid)) "$($r.reason) pid=$cpid alive=$(Alive $cpid) lines=$($script:lines -join '|')"

# 10 (review finding 8) one 5 MB stdout line: capped and marked, the next line still arrives, heap does not grow by MBs
$script:lines.Clear(); $mem0 = [GC]::GetTotalMemory($true)
$r = Invoke-BoundedProcess -Psi (Psi "process.stdout.write('y'.repeat(5000000)+String.fromCharCode(10));console.log('after')") -OnLine $collect -IdleSec 30 -TotalSec 60 -MaxLineChars 1000
$grow = [GC]::GetTotalMemory($true) - $mem0
Rec 'stdout-long-line-capped' ($r.reason -eq 'OK' -and $script:lines.Count -eq 2 -and $script:lines[0].Length -lt 1100 -and $script:lines[0] -match 'line truncated: 4999000 chars' -and $script:lines[1] -eq 'after' -and $r.stdoutLinesTruncated -eq 1 -and $grow -lt 4MB) "lines=$($script:lines.Count) len0=$($script:lines[0].Length) heap +$([int]($grow/1KB)) KB"

# 11 an endless stdout stream with no newline: idle timeout fires (no line ever completes) and the child is killed
$script:lines.Clear(); $sw = [Diagnostics.Stopwatch]::StartNew()
$r = Invoke-BoundedProcess -Psi (Psi "console.error('pid:'+process.pid);setInterval(()=>process.stdout.write('z'.repeat(65536)),5)") -OnLine $collect -IdleSec 3 -TotalSec 60 -MaxLineChars 1000
$cpid = [int](([regex]::Match($r.stderrShown, 'pid:(\d+)')).Groups[1].Value)
Rec 'stdout-no-newline-flood' ($r.reason -eq 'IDLE_TIMEOUT' -and $sw.Elapsed.TotalSeconds -lt 20 -and $script:lines.Count -eq 0 -and $cpid -gt 0 -and (Dead $cpid)) "$($r.reason) in $([int]$sw.Elapsed.TotalSeconds)s pid=$cpid"

$res
$f = @($res | Where-Object { $_ -like 'FAIL*' }).Count
"LAUNCHER $($res.Count - $f)/$($res.Count) PASS"
