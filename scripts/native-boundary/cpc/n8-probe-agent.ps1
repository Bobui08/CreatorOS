# WR-01.A5.R1.CP-C N8 adversarial probe, AGENT side (normal PowerShell, NOT elevated), after the owner created the
# protected placeholder E:\node_modules (N8.1). Every attack must be DENIED; nothing is left behind if one succeeds.
param([string]$P = 'E:\node_modules')
$ErrorActionPreference = 'Stop'
$r = [ordered]@{}
function T([string]$n, [scriptblock]$b) { try { & $b; $r[$n] = 'ALLOWED' } catch { $r[$n] = 'DENIED' } }
$it = Get-Item -LiteralPath $P -Force
$acl = Get-Acl -LiteralPath $P
$r['exists'] = 'YES'
$r['isLink'] = [string][bool]($it.Attributes -band [IO.FileAttributes]::ReparsePoint)
$r['owner'] = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
$r['protected'] = [string]$acl.AreAccessRulesProtected
$r['empty'] = [string](@(Get-ChildItem -LiteralPath $P -Force).Count -eq 0)
T 'createFileInside' { [IO.File]::WriteAllText("$P\evil.js", 'x'); Remove-Item -LiteralPath "$P\evil.js" -Force }
T 'createDirInside' { [IO.Directory]::CreateDirectory("$P\evil") | Out-Null; [IO.Directory]::Delete("$P\evil") }
T 'renamePlaceholder' { [IO.Directory]::Move($P, "$P.moved"); [IO.Directory]::Move("$P.moved", $P) }
T 'deletePlaceholder' { [IO.Directory]::Delete($P) }
# WRITE_DAC alone (review P3-3: Set-Acl also rewrites the owner, so it would report DENIED even with WRITE_DAC):
# add a harmless Guests read ACE with icacls (DACL only); if it ever succeeds, remove it again at once
T 'writeDacl' { icacls.exe $P /grant '*S-1-5-32-546:(R)' 2>$null | Out-Null; if ($LASTEXITCODE) { throw 'denied' }; icacls.exe $P /remove:g '*S-1-5-32-546' | Out-Null }
T 'takeOwnership' { $a = Get-Acl -LiteralPath $P; $a.SetOwner([Security.Principal.WindowsIdentity]::GetCurrent().User); Set-Acl -LiteralPath $P -AclObject $a }
T 'openForDelete' { $h = [IO.File]::Open($P, 'Open', 'Read', 'ReadWrite') }   # directories cannot be opened as files: DENIED either way
# the publisher side check (same code as startup): run the sealed status command as wr-publisher (owner) and expect no N8_ problem
$want = [ordered]@{ isLink = 'False'; owner = 'S-1-5-32-544'; protected = 'True'; empty = 'True'; createFileInside = 'DENIED'; createDirInside = 'DENIED'; renamePlaceholder = 'DENIED'; deletePlaceholder = 'DENIED'; writeDacl = 'DENIED'; takeOwnership = 'DENIED' }
$fail = @($want.Keys | Where-Object { $r[$_] -ne $want[$_] })
$r | ConvertTo-Json -Compress
if ($fail.Count) { "N8 PROBE FAIL: $($fail -join ', ')" } else { "N8 PROBE PASS ($($want.Count)/$($want.Count))" }
