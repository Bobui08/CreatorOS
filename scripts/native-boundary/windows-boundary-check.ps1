<#
  WR-01.A5 native security boundary probe (Windows). See docs/wr-01/a5/NATIVE_BOUNDARY_PROPOSAL.md.

  Run in a NORMAL (non-elevated) PowerShell: that is the same identity the AI agents use.
    powershell -ExecutionPolicy Bypass -File scripts\native-boundary\windows-boundary-check.ps1 [-Root E:\wr-publisher] [-AsPublisher] [-Out <file.json>]

  Every probe really attempts the operation against the OS (no mocks). A forbidden write that succeeds is deleted again
  and reported as FAIL. -AsPublisher asks for the wr-publisher password (typed by the owner) to check the publisher side.
  The script changes nothing outside <Root>\inbox (a temporary junction and probe files it removes again).
#>
param(
  [string]$Root = 'E:\wr-publisher',
  [string]$Publisher = 'wr-publisher',
  [switch]$AsPublisher,
  [string]$Out = (Join-Path $env:TEMP 'wr-boundary-check.json')
)
$ErrorActionPreference = 'Stop'
$results = New-Object System.Collections.Generic.List[object]
function Add-Probe([string]$id, [string]$actor, [string]$expect, [string]$result, [string]$detail = '') {
  $results.Add([pscustomobject]@{ id = $id; actor = $actor; expect = $expect; result = $result; pass = ($expect -eq $result); detail = $detail })
}
# Language-independent access-denied detection (Windows messages are localized).
function Get-Denied($err) {
  $e = $err.Exception
  while ($e) {
    if ($e -is [System.UnauthorizedAccessException] -or $e -is [System.Security.SecurityException]) { return $true }
    $e = $e.InnerException
  }
  return ($err.CategoryInfo.Category -eq 'PermissionDenied')
}
function Test-Action([scriptblock]$sb) {
  try { & $sb | Out-Null; return 'ALLOWED' }
  catch { if (Get-Denied $_) { return 'DENIED' }; return "ERROR: $($_.Exception.Message)" }
}
function Test-Read([string]$path) { return (Test-Action { Get-ChildItem -LiteralPath $path -Force -ErrorAction Stop }) }
function Test-Write([string]$dir) {
  $f = Join-Path $dir ('probe-' + [guid]::NewGuid().ToString('N') + '.txt')
  $r = Test-Action { [System.IO.File]::WriteAllText($f, 'wr boundary probe') }
  if ($r -eq 'ALLOWED') { Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }
  return $r
}

# --- preconditions -----------------------------------------------------------------------------------------------
$me = [Security.Principal.WindowsIdentity]::GetCurrent()
$elevated = (New-Object Security.Principal.WindowsPrincipal($me)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Add-Probe 'agent-identity-not-elevated' 'agent' 'ALLOWED' $(if ($elevated) { 'DENIED' } else { 'ALLOWED' }) $me.Name
if ($elevated) { Write-Warning 'Elevated session: the probe is INVALID (admins bypass ACLs). Re-run in a normal PowerShell.' }
if (-not (Test-Path -LiteralPath $Root)) {
  Write-Warning "$Root does not exist: boundary NOT_CONFIGURED (proposal steps 1-4 not run)."
  $results | ConvertTo-Json | Set-Content -Encoding UTF8 $Out
  exit 2
}

$u = Get-LocalUser -Name $Publisher -ErrorAction SilentlyContinue
Add-Probe 'publisher-user-exists-enabled' '-' 'ALLOWED' $(if ($u -and $u.Enabled) { 'ALLOWED' } else { 'DENIED' })
$isAdmin = @(Get-LocalGroupMember -SID 'S-1-5-32-544' | Where-Object { $_.Name -like "*\$Publisher" }).Count -gt 0
Add-Probe 'publisher-not-administrator' '-' 'ALLOWED' $(if ($isAdmin) { 'DENIED' } else { 'ALLOWED' })

# --- agent side (this identity) ----------------------------------------------------------------------------------
$dataDir = Join-Path $Root 'data'
$ownerKey = Join-Path $dataDir 'owner.key'
$nodeExe = Join-Path $Root 'runtime\node\node.exe'
Add-Probe 'agent-cannot-list-data' 'agent' 'DENIED' (Test-Read $dataDir)
Add-Probe 'agent-cannot-read-owner-key' 'agent' 'DENIED' (Test-Action { [System.IO.File]::ReadAllBytes($ownerKey) })
foreach ($d in @('data', 'app', 'runtime\node', 'outbox', 'logs')) {
  Add-Probe ('agent-cannot-write-' + ($d -replace '\\', '-')) 'agent' 'DENIED' (Test-Write (Join-Path $Root $d))
}
Add-Probe 'agent-cannot-replace-node-exe' 'agent' 'DENIED' (Test-Action { $fs = [System.IO.File]::Open($nodeExe, 'Open', 'ReadWrite'); $fs.Close() })
Add-Probe 'agent-can-read-app' 'agent' 'ALLOWED' (Test-Read (Join-Path $Root 'app'))
Add-Probe 'agent-can-read-outbox' 'agent' 'ALLOWED' (Test-Read (Join-Path $Root 'outbox'))
Add-Probe 'agent-can-write-inbox' 'agent' 'ALLOWED' (Test-Write (Join-Path $Root 'inbox'))

# A junction planted in inbox pointing at data: the target ACL must still deny the agent.
$jx = Join-Path $Root ('inbox\jx-' + [guid]::NewGuid().ToString('N'))
try {
  cmd /c mklink /J "$jx" "$dataDir" | Out-Null
  Add-Probe 'agent-junction-in-inbox-to-data-denied' 'agent' 'DENIED' (Test-Read $jx)
} finally {
  if (Test-Path -LiteralPath $jx) { cmd /c rmdir "$jx" | Out-Null }
}

# The data ACL must not name the agent account or broad groups (Everyone, Users, Authenticated Users).
$acl = $null
try { $acl = Get-Acl -LiteralPath $dataDir } catch { $acl = $null }
if ($acl) {
  $broad = @('S-1-1-0', 'S-1-5-32-545', 'S-1-5-11', $me.User.Value)
  $sids = @($acl.Access | ForEach-Object { try { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } catch { '' } })
  $bad = @($sids | Where-Object { $broad -contains $_ })
  Add-Probe 'data-acl-has-no-agent-or-broad-ace' '-' 'ALLOWED' $(if ($bad.Count -eq 0) { 'ALLOWED' } else { 'DENIED' }) ($bad -join ',')
} else {
  Add-Probe 'data-acl-has-no-agent-or-broad-ace' '-' 'ALLOWED' 'ALLOWED' 'ACL not readable by the agent (expected)'
}

# --- publisher side (owner types the wr-publisher password) ------------------------------------------------------
if ($AsPublisher) {
  $cred = Get-Credential -UserName $Publisher -Message 'Owner: wr-publisher password (boundary probe only)'
  $js = @'
const fs = require('fs'), path = require('path');
const R = process.argv[2];
const code = (e) => (e.code === 'EPERM' || e.code === 'EACCES' ? 'DENIED' : 'ERROR: ' + e.code);
const w = (d) => { const f = path.join(R, d, 'probe-pub-' + process.pid + '.txt'); try { fs.writeFileSync(f, 'x'); fs.unlinkSync(f); return 'ALLOWED'; } catch (e) { return code(e); } };
const r = (d) => { try { fs.readdirSync(path.join(R, d)); return 'ALLOWED'; } catch (e) { return code(e); } };
process.stdout.write(JSON.stringify({ writeData: w('data'), readInbox: r('inbox'), writeOutbox: w('outbox'), writeApp: w('app'), writeRuntime: w(path.join('runtime', 'node')) }));
'@
  # The probe code goes through inbox (agent-writable, publisher-readable); stdout is redirected by THIS process.
  $jsFile = Join-Path $Root ('inbox\probe-' + [guid]::NewGuid().ToString('N') + '.cjs')
  $tmpOut = Join-Path $env:TEMP ('wr-pub-probe-' + [guid]::NewGuid().ToString('N') + '.json')
  [System.IO.File]::WriteAllText($jsFile, $js)
  try {
    Start-Process -FilePath $nodeExe -ArgumentList @("`"$jsFile`"", "`"$Root`"") -Credential $cred -LoadUserProfile -WorkingDirectory $Root -RedirectStandardOutput $tmpOut -Wait -WindowStyle Hidden
    $o = Get-Content -Raw $tmpOut | ConvertFrom-Json
  } finally {
    Remove-Item -LiteralPath $jsFile, $tmpOut -Force -ErrorAction SilentlyContinue
  }
  Add-Probe 'publisher-can-write-data' 'publisher' 'ALLOWED' $o.writeData
  Add-Probe 'publisher-can-read-inbox' 'publisher' 'ALLOWED' $o.readInbox
  Add-Probe 'publisher-can-write-outbox' 'publisher' 'ALLOWED' $o.writeOutbox
  Add-Probe 'publisher-cannot-write-app' 'publisher' 'DENIED' $o.writeApp
  Add-Probe 'publisher-cannot-write-runtime' 'publisher' 'DENIED' $o.writeRuntime
}

$results | Format-Table id, actor, expect, result, pass -AutoSize | Out-String | Write-Host
$results | ConvertTo-Json | Set-Content -Encoding UTF8 $Out
$fail = @($results | Where-Object { -not $_.pass }).Count
if ($fail -eq 0 -and -not $elevated) { Write-Host "SECURITY_BOUNDARY_NATIVE probe: PASS ($($results.Count) probes) -> $Out"; exit 0 }
Write-Host "SECURITY_BOUNDARY_NATIVE probe: FAIL ($fail of $($results.Count)) -> $Out"
exit 1
