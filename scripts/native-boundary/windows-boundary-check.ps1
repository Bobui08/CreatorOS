<#
  WR-01.A5 native security boundary probe (Windows). Canonical: docs/wr-01/a5-r1/NATIVE_BOUNDARY_PROPOSAL_R1.md (S2).

  Run in a NORMAL (non-elevated) PowerShell: that is the same identity the AI agents use.
    powershell -ExecutionPolicy Bypass -File scripts\native-boundary\windows-boundary-check.ps1 [-Root E:\wr-publisher] [-AsPublisher] [-Out <file.json>]

  Every probe really attempts the operation against the OS (no mocks). A forbidden write that succeeds is deleted again
  and reported as FAIL. -AsPublisher asks for the wr-publisher password (typed by the owner) to check the publisher side.
  The script changes nothing outside <Root>\inbox (a temporary junction and probe files it removes again). Rights such as
  DELETE, WRITE_DAC and WRITE_OWNER are probed by opening a handle for that right only, so nothing is renamed or re-ACLed.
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
foreach ($d in @('data', 'app', 'runtime\node', 'outbox', 'logs', 'vault')) {
  Add-Probe ('agent-cannot-write-' + ($d -replace '\\', '-')) 'agent' 'DENIED' (Test-Write (Join-Path $Root $d))
}
Add-Probe 'agent-cannot-replace-node-exe' 'agent' 'DENIED' (Test-Action { $fs = [System.IO.File]::Open($nodeExe, 'Open', 'ReadWrite'); $fs.Close() })
Add-Probe 'agent-cannot-read-app' 'agent' 'DENIED' (Test-Read (Join-Path $Root 'app'))  # R1 matrix: agent has no ACE on app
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

# --- A5.R1 probes (CR-A5-03/04): SID + integrity, parent delete-child/rename, ACL/owner change, vault, descendants ---
$il = (whoami /groups | Select-String 'S-1-16-\d+' | ForEach-Object { $_.Matches[0].Value }) -join ','
Add-Probe 'agent-integrity-medium' 'agent' 'ALLOWED' $(if ($il -eq 'S-1-16-8192') { 'ALLOWED' } else { 'DENIED' }) "sid=$($me.User.Value) il=$il"
# Non-destructive rights probes: open a handle asking ONLY for the right in question (DELETE / WRITE_DAC / WRITE_OWNER).
# Windows grants the handle only if the right is effective (DELETE also via the parent's FILE_DELETE_CHILD), so nothing
# is renamed, re-ACLed or re-owned, and there is nothing to undo.
if (-not ('WrProbe.Native' -as [type])) {
  Add-Type -Namespace WrProbe -Name Native -MemberDefinition @'
[DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
public static extern Microsoft.Win32.SafeHandles.SafeFileHandle CreateFileW(string name, uint access, uint share, System.IntPtr sa, uint disposition, uint flags, System.IntPtr template);
'@
}
function Test-OpenAccess([string]$path, [uint32]$access) {
  # share read/write/delete, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS (directories) | FILE_FLAG_OPEN_REPARSE_POINT
  $h = [WrProbe.Native]::CreateFileW($path, $access, 7, [IntPtr]::Zero, 3, 0x02000000 -bor 0x00200000, [IntPtr]::Zero)
  $err = [Runtime.InteropServices.Marshal]::GetLastWin32Error()
  if (-not $h.IsInvalid) { $h.Dispose(); return 'ALLOWED' }
  if ($err -eq 5) { return 'DENIED' }
  # 32 = sharing violation: the access check already PASSED (sharing is checked after access), so the right is held
  if ($err -eq 32) { return 'ALLOWED' }
  return "ERROR: win32 $err"
}
Add-Probe 'agent-cannot-rename-root-via-parent' 'agent' 'DENIED' (Test-OpenAccess $Root 0x00010000)  # DELETE (own or parent delete-child)
Add-Probe 'agent-cannot-change-data-acl' 'agent' 'DENIED' (Test-OpenAccess $dataDir 0x00040000)       # WRITE_DAC
Add-Probe 'agent-cannot-take-ownership-of-data' 'agent' 'DENIED' (Test-OpenAccess $dataDir 0x00080000) # WRITE_OWNER
Add-Probe 'agent-cannot-change-root-acl' 'agent' 'DENIED' (Test-OpenAccess $Root 0x00040000)
Add-Probe 'agent-cannot-list-vault' 'agent' 'DENIED' (Test-Read (Join-Path $Root 'vault'))
Add-Probe 'agent-cannot-write-root' 'agent' 'DENIED' (Test-Write $Root)
Add-Probe 'agent-cannot-list-root' 'agent' 'DENIED' (Test-Read $Root)
# The descendant ACL/owner/link scan needs to see every item, which the agent by design cannot: it is done elevated in
# deployment step 2.7 and re-done (owner + links) by the launch check. An agent-side scan would pass vacuously.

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
  # The probe code runs from the SEALED release (admin-owned, digest-checked): never from inbox, which the agent writes.
  $jsFile = Join-Path $Root 'app\scripts\native-boundary\publisher-probe.cjs'
  # sha256 of the AGENT-side owner key (main repo .wr-data): the publisher must use a different key (CR-A5-03)
  $agentKey = Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..\..')) '.wr-data\owner.key'
  $agentKeySha = if (Test-Path -LiteralPath $agentKey) { (Get-FileHash -LiteralPath $agentKey -Algorithm SHA256).Hash.ToLowerInvariant() } else { 'none' }
  # Explicit minimal environment (NOT Start-Process -UseNewEnvironment, which in Windows PowerShell 5.1 copies the
  # caller's HKCU\Environment variables, writable by the agent). No existence check on node.exe: the agent cannot see it.
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $nodeExe
  $psi.Arguments = "`"$jsFile`" `"$Root`" $agentKeySha"
  $psi.UserName = $Publisher; $psi.Domain = $env:COMPUTERNAME; $psi.Password = $cred.Password
  $psi.LoadUserProfile = $true; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $psi.WorkingDirectory = $Root
  $psi.RedirectStandardOutput = $true
  $psi.EnvironmentVariables.Clear()
  $psi.EnvironmentVariables['SystemRoot'] = $env:SystemRoot
  $psi.EnvironmentVariables['PATH'] = "$env:SystemRoot\System32"
  $proc = [System.Diagnostics.Process]::Start($psi)
  $stdout = $proc.StandardOutput.ReadToEnd()
  $proc.WaitForExit()
  $o = $stdout | ConvertFrom-Json
  Add-Probe 'publisher-can-write-data' 'publisher' 'ALLOWED' $o.writeData
  Add-Probe 'publisher-can-read-inbox' 'publisher' 'ALLOWED' $o.readInbox
  Add-Probe 'publisher-can-write-outbox' 'publisher' 'ALLOWED' $o.writeOutbox
  Add-Probe 'publisher-cannot-write-app' 'publisher' 'DENIED' $o.writeApp
  Add-Probe 'publisher-cannot-write-runtime' 'publisher' 'DENIED' $o.writeRuntime
  Add-Probe 'publisher-can-read-vault' 'publisher' 'ALLOWED' $o.readVault
  Add-Probe 'publisher-runs-as-wr-publisher' 'publisher' 'ALLOWED' $(if ($o.user -eq $Publisher) { 'ALLOWED' } else { 'DENIED' }) $o.user
  Add-Probe 'publisher-owner-key-differs-from-agent-key' 'publisher' 'ALLOWED' $o.keyDiffers
  Add-Probe 'publisher-env-has-no-preload' 'publisher' 'ALLOWED' $o.envClean
}

$results | Format-Table id, actor, expect, result, pass -AutoSize | Out-String | Write-Host
$results | ConvertTo-Json | Set-Content -Encoding UTF8 $Out
$fail = @($results | Where-Object { -not $_.pass }).Count
if ($fail -eq 0 -and -not $elevated) { Write-Host "SECURITY_BOUNDARY_NATIVE probe: PASS ($($results.Count) probes) -> $Out"; exit 0 }
Write-Host "SECURITY_BOUNDARY_NATIVE probe: FAIL ($fail of $($results.Count)) -> $Out"
exit 1
