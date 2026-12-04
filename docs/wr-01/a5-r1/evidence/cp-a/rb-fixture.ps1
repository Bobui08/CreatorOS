param([string]$Doc)
$ErrorActionPreference = 'Stop'
$base = Join-Path $PSScriptRoot ('rb-fixture-' + [guid]::NewGuid().ToString('N').Substring(0,8))
$F = Join-Path $base 'wr-publisher'; $S = Join-Path $base 'outside'
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$text = [IO.File]::ReadAllText($Doc)
function Get-Block([string]$head) {
  $m = [regex]::Match($text, '```powershell\r?\n(# ' + [regex]::Escape($head) + '.*?)```', 'Singleline')
  if (-not $m.Success) { throw "block $head not found" }
  $b = $m.Groups[1].Value.Replace('E:\wr-publisher', $F).Replace('Microsoft.PowerShell.LocalAccounts\', '').Replace('$DryRun = $true', '$DryRun = $false').Replace(' /MIR /B ', ' /MIR ')
  $b.Replace("-ne 'S-1-5-32-544') { throw 'root not created by 2.2", "-ne `$me) { throw 'root not created by 2.2")
}
function New-Fixture([switch]$Record, [switch]$State) {
  foreach ($d in "$S\sub", "$F\app\x", "$F\data\deep", "$F\inbox\agentdir") { New-Item -ItemType Directory -Force -Path $d | Out-Null }
  'keep' | Set-Content "$S\keep.txt"; 'keep' | Set-Content "$S\sub\keep2.txt"; 'x' | Set-Content "$F\app\x\a.txt"; 'x' | Set-Content "$F\inbox\agentdir\f.txt"
  cmd /d /c mklink /J "$F\inbox\j1" "$S" | Out-Null
  cmd /d /c mklink /J "$F\data\deep\j2" "$S\sub" | Out-Null
  if ($Record) { (@{ pubSid = 'S-1-5-21-1-2-3-9999' } | ConvertTo-Json) | Set-Content "$F\deploy-record.json" }
  if ($State) { (@{ pubSid = 'S-1-5-21-1-2-3-9999'; agentSid = $me } | ConvertTo-Json) | Set-Content "$F\deploy-state.json" }
}
function Get-LocalUser { param($Name, $ErrorActionPreference) [pscustomobject]@{ SID = [pscustomobject]@{ Value = 'S-1-5-21-1-2-3-9999' }; Description = 'WR publisher (non-admin)' } }
function Get-LocalGroupMember { param($SID) @() }
$script:answer = ''
function Read-Host { param($p) $script:answer }
$r = New-Object System.Collections.Generic.List[string]
function Check($name, [scriptblock]$sb) { try { & $sb; $r.Add("PASS $name") } catch { $r.Add("FAIL $name :: $($_.Exception.Message)") } }
function Sentinel-Intact { (Test-Path "$S\keep.txt") -and (Test-Path "$S\sub\keep2.txt") }

# 1: R.3 without a typed confirmation refuses
New-Fixture -Record
$Confirmed = $false; $rec = $null; $Root = $F
Check 'R.3 refuses without confirmation' { $threw = $false; try { . ([scriptblock]::Create((Get-Block 'R.3'))) } catch { $threw = $_.Exception.Message -like '*typed confirmation*' }; if (-not $threw) { throw 'did not refuse' } }
# 2: R.0 + R.3 removes the root, never follows the junctions
$script:answer = "DELETE $F S-1-5-21-1-2-3-9999"
Check 'R.0 + R.3 remove the root' { . ([scriptblock]::Create((Get-Block 'R.0'))); . ([scriptblock]::Create((Get-Block 'R.3'))); if (Test-Path $F) { throw 'root remains' } }
Check 'junction targets intact after R.0 + R.3' { if (-not (Sentinel-Intact)) { throw 'SENTINEL DAMAGED' } }
# 3: R.P refuses a root with no deploy-state.json
New-Fixture
Check 'R.P refuses root without deploy-state' { $threw = $false; try { . ([scriptblock]::Create((Get-Block 'R.P'))) } catch { $threw = $_.Exception.Message -like '*no deploy-state.json*' }; if (-not $threw) { throw 'did not refuse' } }
# 4: R.P + R.3 recover a partial deployment
New-Item -ItemType File "$F\deploy-state.json" -Force | Out-Null; (@{ pubSid = 'S-1-5-21-1-2-3-9999'; agentSid = $me } | ConvertTo-Json) | Set-Content "$F\deploy-state.json"
$script:answer = "RECOVER $F"
Check 'R.P + R.3 recover a partial deployment' { . ([scriptblock]::Create((Get-Block 'R.P'))); . ([scriptblock]::Create((Get-Block 'R.3'))); if (Test-Path $F) { throw 'root remains' } }
Check 'junction targets intact after R.P + R.3' { if (-not (Sentinel-Intact)) { throw 'SENTINEL DAMAGED' } }
# 5: wrong confirmation text refuses
New-Fixture -State
$script:answer = 'RECOVER somewhere-else'
Check 'R.P refuses a wrong confirmation' { $threw = $false; try { . ([scriptblock]::Create((Get-Block 'R.P'))) } catch { $threw = $_.Exception.Message -eq 'confirmation mismatch' }; if (-not $threw) { throw 'did not refuse' } }
cmd /d /c rmdir /s /q "$base" | Out-Null
$r
"fixture=$($base.Replace($env:USERPROFILE,'~')) elevated=$(([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))"
"RESULT $(if ($r | Where-Object { $_ -like 'FAIL*' }) { 'FAIL' } else { 'PASS' })"
