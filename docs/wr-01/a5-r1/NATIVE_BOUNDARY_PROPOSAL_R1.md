# WR-01.A5.R1: Native Security Boundary, deployment proposal R1.4

- R1.4 = R1.3 plus A4.0 (dummy secrets), A4.1 (deployed-digest check), P.1 password reuse, and the A4 one-paste (§4.3). The Stage 2 blocks and the A3 one-paste are unchanged. R1.3 digest `e039cb39…c9ff` is superseded.
- R1.3 = R1.2 plus the one-paste variant of Stage 2 (end of §4.2). No block changed. R1.2 digest `9f53fef6…55fb` is superseded.

**Status: PROPOSED, NOT EXECUTED.**
- R1.2 replaces R1.1 (digest `9bddb8e6…45fc`, approved at A0 for Stage 1 only) and R1 (`d4fa748f…c672`). **Both old digests are withdrawn for Stage 2: do not reuse them.** The owner approves R1.2 by its SHA-256 in `E:\Downloads\wr-studio\docs\wr-01\a5-r1\SHA256SUMS`.
- R1.2 changes, from the focused A2 review of the elevated blocks (§7): the elevated shell is started from `cmd /d` with a clean module path (P0: PSReadLine plant); H.0 allows only admin-only module paths and refuses CLR profiler variables; admin membership through ADSI; missing-variable guards; P.1 writes into `outbox`; R.3 freezes `inbox` before deleting; 2.7 accepts publisher-owned files in its own folders; 2.4 refuses empty folders; 2.0' checks added. Stage 1 (§4.1) is unchanged.
- This is the single canonical native-boundary document. It supersedes `E:\Downloads\wr-studio\docs\wr-01\a5\NATIVE_BOUNDARY_PROPOSAL.md` and `SECURITY_AND_CAPABILITY_MATRIX.md` §2.

Rules:
- Only `E:\wr-publisher` is used.
  - No `C:\ProgramData`, no `secpol`, no registry change, no service, no scheduled task.
  - The `E:\` root ACL, the existing account, the repository and the media folders are **not changed**.
- The AI never runs an elevated command and never sees or types a password. Every elevated block is pasted by the owner into the **hardened Administrator PowerShell** of step H.0, after reading it.
- **No repository script runs elevated.** Elevated blocks use only Windows built-ins:
  - the `Microsoft.PowerShell.*` cmdlets, `Microsoft.PowerShell.LocalAccounts\*` and `CimCmdlets\*`;
  - from `System32`: `icacls`, `robocopy` and `cmd /d`.

## 0. Checkpoint A sequence (CR-A5R1-04)

Each line is a separate owner action. Nothing runs before its approval.

| Step | Who | Needs | Produces |
|---|---|---|---|
| A0 | owner | approve this document's SHA-256 **and** the Stage 1 execution scope | the build is allowed |
| A1 | agent (non-elevated) | A0 | Stage 1 release, digest, `<commit>.provenance.txt` |
| A2 | owner | A1 output | **release trust** decision (§4.1). Owner writes the digest down |
| A3 | owner (elevated) | A2 | Stage 2 blocks H.0, 2.0–2.7 pasted by the owner |
| A4 | owner approval, then agent (non-elevated) + owner (P.1, elevated shell) | A3 | native probe receipts (agent side, publisher side) |
| A5 | owner | A4 | `SECURITY_BOUNDARY_NATIVE` recorded; the gate stays HOLD until owner acceptance |

## 1. Baseline (S0, read-only, 2026-12-04)

| Fact | Value |
|---|---|
| Windows | Windows 11 Home Single Language 10.0.26340. No `secpol.msc` or `lusrmgr.msc`; `New-LocalUser` is available |
| Agent identity | `<host>\<user>` (SID kept in local evidence only). Medium integrity (`S-1-16-8192`). Member of Administrators behind UAC |
| `E:` | NTFS. Root owner SYSTEM. Authenticated Users have `Modify` on the root object (no `FILE_DELETE_CHILD`) and inherit read/write/execute/delete on children |
| `E:\wr-publisher`, user `wr-publisher` | do not exist |
| Node | v24.15.0 at a user-writable nvm path. SHA-256 equals the official `SHASUMS256.txt` entry. Authenticode Valid (OpenJS Foundation). The release carries its **own verified copy** |
| Lockfile | 0 packages with `requiresBuild`. Stage 1 also passes `--ignore-scripts` |
| Owner DB | v3, not migrated, not opened |

## 2. Privilege matrix (target state)

Legend:
- `P` = `wr-publisher` (non-admin), `A` = agent user (the owner's normal account), `OR` = OWNER RIGHTS (`S-1-3-4`).
- Admin = `S-1-5-32-544`, SYSTEM = `S-1-5-18`.
- Inheritance from `E:\` is removed.

| Path under `E:\wr-publisher` | Admin + SYSTEM | P | A | Purpose |
|---|---|---|---|---|
| (root) | F, owner Admin | RX (this folder) | none | traverse |
| `app\`, `runtime\` | F | RX | none | sealed release + verified Node |
| `data\` (incl. `data\tmp`), `vault\`, `logs\` | F | M | none | publisher DB, own `owner.key`, spool, DPAPI vault, logs |
| `outbox\` | F | M | RX | status for the agent |
| `inbox\` (folder) | F | RX | RX + add file + add folder (no DELETE, no WRITE_DAC) | agent proposals |
| `inbox\*` (inherited) | F | RX | M | — |
| `inbox\*` (inherited) | — | — | OR: M | the agent never gets implicit WRITE_DAC on what it creates |
| `deploy-state.json`, `deploy-record.json` | F | R (record only) | none | identities, digest |

There is no ACE for Everyone, Users or Authenticated Users anywhere. Step 2.7 checks every item's owner, holders **and rights**. The A4 probes then check the **effective** rights by acting as each identity (CR-A5R1-05).

## 3. Threat model

| # | Threat | Control | Verified by |
|---|---|---|---|
| T1 | Agent reads the publisher DB, key or tokens | P-only `data`/`vault`, DPAPI of P | agent probes |
| T2 | Agent forges approvals with the old `.wr-data\owner.key` | The publisher creates its own key | P.1 `keyDiffers` |
| T3 | Agent replaces code or Node | `app`/`runtime` admin-owned; P has RX; digest re-checked at every launch | probes; §5 |
| T4 | Rename or replace of the root through `E:\` | A lacks `FILE_DELETE_CHILD` on `E:\` and `DELETE` on the root | probe `agent-cannot-rename-root-via-parent` |
| T5 | Squatting or junction at the root | 2.0 refuses an existing target; 2.2 creates the root atomically and refuses a reparse point | 2.0, 2.2 |
| T6 | Install scripts running elevated | Never: Stage 1 is non-elevated, offline, frozen, `--ignore-scripts`, `--ignore-pnpmfile` | §4 |
| T7 | Release swapped between Stage 1 and Stage 2 | Copied to admin-only staging, then hashed against the owner-typed digest | 2.4 |
| T8 | Environment or preload injection into P | Launch and P.1 pass an explicit environment built from `[Environment]::SystemDirectory`, never from `$env:` | P.1 `envClean` |
| T9 | Agent changes ACLs or ownership | No WRITE_DAC or WRITE_OWNER for A anywhere; OR ACE in inbox | handle probes |
| T10 | Inbox flooding | Bounded reader (not implemented: the publisher must not read inbox yet) | — |
| T11 | Password exposure | Typed only into prompts of the **elevated** shell. The agent's medium-integrity processes cannot read an elevated process | review |
| T12 | **Elevated shell hijacked through the agent's own HKCU / profile / modules / PATH / cmd AutoRun** (the elevated shell is the agent's own user) | H.0: started by full path with `-NoProfile`; `PSModulePath`, `PATH` and `PATHEXT` reset to system values; module-qualified cmdlets; `cmd /d` | H.0 self-check |
| Residual | HKCU-based hijacks H.0 does not cover (e.g. per-user COM registrations used by a built-in), UAC bypass, OS compromise, malicious approved code | **Strongest option, owner's choice, needs its own approval:** do A3/P.1/§5/§6 from a separate local administrator account that the agent never runs under | — |

## 4. Exact deployment

### 4.1 Stage 1 (agent user, NOT elevated; needs A0)

```powershell
cd E:\Downloads\wr-studio
$c = git rev-parse HEAD; $c
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\native-boundary\r1\build-release.ps1 -Commit $c
```

Expected: the agent SID, `node.exe OK …`, `commit … tree … lockfile-sha256 …`, `RELEASE DIGEST: <64 hex>`, exit code 0. Any `STAGE1 FAIL:` line means stop. `E:\Downloads\wr-studio\.tmp\wr-release\<commit>.provenance.txt` records the commit, tree, lockfile hash, node hash and builder SID.

**Release integrity is not release trust (CR-A5R1-01).** The digest proves that the bytes Stage 2 installs are the bytes Stage 1 produced. It says nothing about whether Stage 1 was honest: it ran as the agent user. Before A3 the owner decides trust as follows:
1. **Source:** the commit and tree in `provenance.txt` equal a commit the owner reviewed (`git log -1 <commit>`, the reviewed diff).
2. **Dependencies:** the lockfile hash equals that commit's `pnpm-lock.yaml`. pnpm verifies every package against its lockfile `sha512` integrity (`verify-store-integrity=true`, `--frozen-lockfile`, `--offline`).
3. **Reproducibility:** a second build of the same commit gives the same digest. Ideally the owner starts it themselves, with no agent process running (Claude Code and MCP closed).
4. **Before real credentials (checkpoint D):** the trust decision is repeated on the exact release that will hold them. A future option, not used now, is a build in a fresh, separate account.

### 4.2 Stage 2 (owner, hardened Administrator PowerShell; needs A2)

How to open the shell (R1.2, review P0). PowerShell's console host loads PSReadLine at startup, even with `-NoProfile`, and it looks first in the user's `Documents\WindowsPowerShell\Modules`, which the agent can write. A planted module there would run elevated before H.0. So PowerShell is started from an elevated `cmd /d` with a clean module path:
1. Close the Claude app completely (tray icon → Quit) so no agent process runs.
2. Press Win+R, type the **full path** `C:\Windows\System32\cmd.exe /d`, then press **Ctrl+Shift+Enter** (runs as administrator). The full path is not redirected by `HKCU\...\App Paths`, and `/d` skips cmd AutoRun.
3. In that cmd window, paste these four lines one at a time. They clear the .NET profiler variables (which load a DLL into every .NET process) and set a module path the agent cannot write. When `PSModulePath` is preset, Windows PowerShell 5.1 adds only `C:\Program Files\WindowsPowerShell\Modules` (admin-only) and not the user's Documents folder (tested 2026-12-05).
```bat
for /f "delims==" %v in ('set COR_ 2^>nul') do @set "%v="
for /f "delims==" %v in ('set COMPLUS_ 2^>nul') do @set "%v="
set "PSModulePath=C:\Windows\System32\WindowsPowerShell\v1.0\Modules"
C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NoLogo
```
4. **If H.0 throws: close the window and continue nothing.** Treat the account as possibly compromised and report the exact message.

Paste one block at a time. Each block ends with `… OK` or throws. If one throws, stop: §6 lists the recovery step for each block.

```powershell
# H.0 harden THIS elevated shell before anything else (it runs as the agent's own user)
. {
$ErrorActionPreference = 'Stop'
$sys = [Environment]::SystemDirectory                      # from the OS API, not from $env:
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'not elevated' }
if ($PSHOME -ne "$sys\WindowsPowerShell\v1.0") { throw "unexpected PSHOME $PSHOME" }
if (-not ([Environment]::GetCommandLineArgs() | Where-Object { $_ -ieq '-NoProfile' })) { throw 'start the shell with -NoProfile (see above)' }
if (@(Get-ChildItem Env: | Where-Object { $_.Name -match '^(COR_|COMPLUS_)' }).Count) { throw 'CLR profiler/COMPLUS variables are set: the shell was not started as in step 3' }
$pf = [Environment]::GetFolderPath('ProgramFiles') + '\WindowsPowerShell\Modules'
foreach ($m in $env:PSModulePath.Split(';') | Where-Object { $_ }) { if ($m.TrimEnd('\') -notin "$PSHOME\Modules", $pf) { throw "module path not admin-only: $m (start the shell as in step 3)" } }
$env:PSModulePath = "$PSHOME\Modules"
$env:PATH = "$sys;$(Split-Path $sys -Parent)"
$env:PATHEXT = '.COM;.EXE'
Remove-Item Env:NODE_OPTIONS, Env:NODE_PATH -ErrorAction SilentlyContinue
$bad = @(Get-Module | Where-Object { $_.Path -and -not $_.Path.StartsWith($PSHOME, [StringComparison]::OrdinalIgnoreCase) -and -not $_.Path.StartsWith("$pf\", [StringComparison]::OrdinalIgnoreCase) })
if ($bad.Count) { throw "module loaded from a non-admin path: $($bad.Path -join ', ')" }
foreach ($x in 'icacls.exe','robocopy.exe','cmd.exe') { if ((Get-Command $x -CommandType Application).Source -ne "$sys\$x") { throw "$x does not resolve to System32" } }
# admin-group membership through WinNT ADSI (Get-LocalGroupMember throws on orphaned/Azure AD members in PS 5.1)
function Test-AdminMember([string]$s) {
  $g = ([Security.Principal.SecurityIdentifier]'S-1-5-32-544').Translate([Security.Principal.NTAccount]).Value.Split('\')[-1]
  foreach ($m in @(([ADSI]"WinNT://./$g,group").psbase.Invoke('Members'))) {
    $b = $m.GetType().InvokeMember('objectSid', 'GetProperty', $null, $m, $null)
    if ((New-Object Security.Principal.SecurityIdentifier($b, 0)).Value -eq $s) { return $true }
  }
  return $false
}
function Assert-Vars([string[]]$n) { foreach ($v in $n) { if (-not (Get-Variable $v -ValueOnly -ErrorAction SilentlyContinue)) { throw "missing `$$v in this window: rerun the earlier blocks (2.0/2.1) here" } } }
"H.0 OK $sys"
}
```

```powershell
# 2.0 preconditions
. {
$Root = 'E:\wr-publisher'
$Rel = 'E:\Downloads\wr-studio\.tmp\wr-release\<commit>'
$Digest = '<64-hex digest the owner wrote down in A2>'
$AgentSid = '<agent SID printed by Stage 1>'
if ($Digest -notmatch '^[0-9a-f]{64}$') { throw 'digest format' }
if ($AgentSid -notmatch '^S-1-5-21-\d+-\d+-\d+-\d+$') { throw 'agent SID format' }
if (Test-Path -LiteralPath $Root) { throw "$Root exists: refuse (squatting?). Do not delete blindly; see R.P" }
if (Microsoft.PowerShell.LocalAccounts\Get-LocalUser -Name 'wr-publisher' -ErrorAction SilentlyContinue) { throw 'user wr-publisher already exists' }
if ((Get-Item -LiteralPath $Rel -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'release dir is a link' }
'2.0 OK'
}
```

```powershell
# 2.1 create the non-admin user (the password is typed into this elevated shell's prompt only)
. {
$pw = Read-Host -AsSecureString 'New password for wr-publisher'
$u = Microsoft.PowerShell.LocalAccounts\New-LocalUser -Name 'wr-publisher' -Password $pw -PasswordNeverExpires -AccountNeverExpires -Description 'WR publisher (non-admin)'
$PubSid = $u.SID.Value
Microsoft.PowerShell.LocalAccounts\Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $PubSid
if (Test-AdminMember $PubSid) { throw 'wr-publisher must not be an administrator' }
"2.1 OK PubSid=$PubSid  (write it down: R.P needs it if the deployment stops before 2.2)"
}
```

```powershell
# 2.2 root created WITH a protected admin-only DACL in one call; refuse links, pre-existence, non-empty.
#     Records the identities at once (deploy-state.json) so a partial deployment can be undone (R.P).
. {
Assert-Vars 'Root','Rel','Digest','AgentSid','PubSid'
$ds = New-Object System.Security.AccessControl.DirectorySecurity
$ds.SetAccessRuleProtection($true, $false)
foreach ($s in 'S-1-5-18','S-1-5-32-544') { $ds.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule((New-Object System.Security.Principal.SecurityIdentifier($s)), 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))) }
$ds.SetOwner((New-Object System.Security.Principal.SecurityIdentifier('S-1-5-32-544')))
[void][IO.Directory]::CreateDirectory($Root, $ds)
if ((Get-Item -LiteralPath $Root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'root is a reparse point (planted): refuse' }
$a = Get-Acl -LiteralPath $Root
if ($a.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne 'S-1-5-32-544' -or -not $a.AreAccessRulesProtected) { throw 'root pre-existed or DACL not protected (race): refuse' }
if (@(Get-ChildItem -LiteralPath $Root -Force).Count) { throw 'root not empty: refuse' }
[IO.File]::WriteAllText("$Root\deploy-state.json", ([pscustomobject]@{ pubSid = $PubSid; agentSid = $AgentSid; stage = '2.2'; at = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json))
New-Item -ItemType Directory -Path "$Root\.staging" | Out-Null
'2.2 OK'
}
```

```powershell
# 2.3 copy into admin-only staging (junctions excluded, then any reparse point refused)
. {
Assert-Vars 'Root','Rel','Digest','AgentSid','PubSid'
robocopy.exe $Rel "$Root\.staging" /E /XJ /COPY:DT /DCOPY:T /R:0 /W:0 /NP /NFL /NDL /NJH; if ($LASTEXITCODE -ge 8) { throw "robocopy $LASTEXITCODE" }
if (@(Get-ChildItem -LiteralPath "$Root\.staging" -Recurse -Force -Attributes ReparsePoint).Count) { throw 'reparse point in staged release' }
'2.3 OK'
}
```

```powershell
# 2.4 re-verify the STAGED bytes against the owner's digest (same algorithm as Stage 1; root-level manifests excluded)
. {
Assert-Vars 'Root','Rel','Digest','AgentSid','PubSid'
$st = "$Root\.staging"
$rows = Get-ChildItem -LiteralPath $st -Recurse -File -Force | Where-Object { $_.DirectoryName -ne $st -or $_.Name -notin @('manifest.tsv','release-digest.txt') } | ForEach-Object { "{0}`t{1}`t{2}" -f $_.FullName.Substring($st.Length + 1).Replace('\','/'), $_.Length, (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
$sorted = [string[]]$rows; [Array]::Sort($sorted, [StringComparer]::Ordinal)
$got = -join ([Security.Cryptography.SHA256]::Create().ComputeHash((New-Object Text.UTF8Encoding($false)).GetBytes(($sorted -join "`n") + "`n")) | ForEach-Object { $_.ToString('x2') })
if ($got -ne $Digest) { throw "STAGED DIGEST MISMATCH: $got" }
# folders are not in the digest: the accepted release has none without a file, so any empty folder was added later
$empty = @(Get-ChildItem -LiteralPath $st -Recurse -Directory -Force | Where-Object { -not (Get-ChildItem -LiteralPath $_.FullName -Recurse -File -Force | Select-Object -First 1) })
if ($empty.Count) { $empty | Select-Object -First 10 | ForEach-Object FullName; throw 'empty folders in the staged release (not in the digest)' }
"2.4 OK digest=$got"
}
```

```powershell
# 2.5 layout (staging holds only verified bytes and no links, so a plain delete is safe here)
. {
Assert-Vars 'Root','Rel','Digest','AgentSid','PubSid'
Move-Item -LiteralPath "$Root\.staging\app" -Destination "$Root\app"
Move-Item -LiteralPath "$Root\.staging\runtime" -Destination "$Root\runtime"
foreach ($d in 'data','data\tmp','vault','logs','outbox','inbox') { New-Item -ItemType Directory -Path "$Root\$d" | Out-Null }
cmd.exe /d /c "rmdir /s /q `"$Root\.staging`""; if (Test-Path -LiteralPath "$Root\.staging") { throw 'staging not removed' }
'2.5 OK'
}
```

```powershell
# 2.6 grants by SID only (each exit code checked; no /t anywhere)
. {
Assert-Vars 'Root','Rel','Digest','AgentSid','PubSid'
function G($p, [string[]]$a) { icacls.exe $p @a | Out-Null; if ($LASTEXITCODE) { throw "icacls $p $LASTEXITCODE" } }
G $Root @('/grant', "*${PubSid}:(RX)")
G "$Root\app" @('/grant', "*${PubSid}:(OI)(CI)(RX)")
G "$Root\runtime" @('/grant', "*${PubSid}:(OI)(CI)(RX)")
foreach ($d in 'data','vault','logs','outbox') { G "$Root\$d" @('/grant', "*${PubSid}:(OI)(CI)(M)") }
G "$Root\inbox" @('/grant', "*${PubSid}:(OI)(CI)(RX)")
G "$Root\inbox" @('/grant', "*${AgentSid}:(RX,WD,AD)")             # this folder only: list, add file, add folder
G "$Root\inbox" @('/grant', "*${AgentSid}:(OI)(CI)(IO)(M)")         # what the agent creates inside
G "$Root\inbox" @('/grant', '*S-1-3-4:(OI)(CI)(IO)(M)')             # OWNER RIGHTS: no implicit WRITE_DAC for creators
G "$Root\outbox" @('/grant', "*${AgentSid}:(OI)(CI)(RX)")
'2.6 OK'
}
```

```powershell
# 2.7 every item: no link, owner Admin/SYSTEM, only expected holders, and only the RIGHTS the matrix allows
. {
param([switch]$Redeploy)
Assert-Vars 'Root','Digest','AgentSid','PubSid'
$sid = { param($r) $r.IdentityReference.Value }
$WRITE = 0x500D0156L   # WriteData|AppendData|WriteEA|WriteAttributes|DeleteChild|Delete|WRITE_DAC|WRITE_OWNER|GENERIC_WRITE|GENERIC_ALL
$DANGER = 0x100C0040L  # DeleteChild|WRITE_DAC|WRITE_OWNER|GENERIC_ALL: never for P, A or OWNER RIGHTS
$bad = @()
foreach ($it in @(Get-Item -LiteralPath $Root -Force) + @(Get-ChildItem -LiteralPath $Root -Recurse -Force)) {
  if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) { $bad += "link $($it.FullName)"; continue }
  $acl = Get-Acl -LiteralPath $it.FullName
  $own = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
  $rel = $it.FullName.Substring($Root.Length)
  if ($own -notin 'S-1-5-32-544','S-1-5-18' -and -not ($rel -like '\inbox\*' -and $own -eq $AgentSid) -and -not ($rel -match '^\\(data|vault|logs|outbox)\\' -and $own -eq $PubSid)) { $bad += "owner $own $rel" }
  foreach ($ace in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
    $s = & $sid $ace
    $m = [int64]([int]$ace.FileSystemRights) -band 0xFFFFFFFFL
    if ($ace.AccessControlType -ne 'Allow' -or $s -in 'S-1-5-18','S-1-5-32-544') { continue }
    $io = ($ace.PropagationFlags -band [Security.AccessControl.PropagationFlags]::InheritOnly) -ne 0
    $writes = ($m -band $WRITE) -ne 0
    if ($s -notin $PubSid,$AgentSid,'S-1-3-4') { $bad += "unexpected $s $rel"; continue }
    if ($m -band $DANGER) { $bad += "danger 0x$('{0:x}' -f $m) $s $rel"; continue }
    if ($s -eq $PubSid -and $writes -and $rel -notmatch '^\\(data|vault|logs|outbox)(\\|$)') { $bad += "publisher write $rel" }
    if ($s -eq $AgentSid -and $writes) {
      $folderOk = $rel -eq '\inbox' -and -not $io -and ($m -band 0x10000) -eq 0     # inbox folder: no DELETE
      if (-not ($folderOk -or ($rel -eq '\inbox' -and $io) -or $rel -like '\inbox\*')) { $bad += "agent write $rel" }
    }
    if ($s -eq 'S-1-3-4' -and -not ($rel -eq '\inbox' -or $rel -like '\inbox\*')) { $bad += "owner-rights ace $rel" }
  }
}
if ($bad.Count) { $bad | Select-Object -First 20; throw '2.7 ACL CHECK FAILED' }
$recFile = "$Root\deploy-record.json"
if ((Test-Path -LiteralPath $recFile) -and -not $Redeploy) { throw 'deploy-record.json already exists (planted?): refuse' }
$prev = if ($Redeploy) { (Get-Content -Raw -LiteralPath $recFile | ConvertFrom-Json).digest } else { $null }
[IO.File]::WriteAllText($recFile, ([pscustomobject]@{ root = $Root; pubSid = $PubSid; agentSid = $AgentSid; digest = $Digest; previousDigest = $prev; at = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json))
icacls.exe $recFile /grant "*${PubSid}:(R)" | Out-Null; if ($LASTEXITCODE) { throw "icacls $LASTEXITCODE" }
'2.7 OK'
}
```

After 2.7 the owner closes the Administrator window.

**One-paste variant (R1.3, owner request).** `E:\Downloads\wr-studio\docs\wr-01\a5-r1\cp-a\A3_ONE_PASTE.ps1.txt`, SHA-256 `a95cd4d9737aa6254cd36f29770eeadeea8c915699f6141d52f2a98e4cdf7fdb`.
- It is generated mechanically from the H.0 and 2.0–2.7 blocks above. They are wrapped in one outer `. { $ErrorActionPreference = 'Stop' … }`, so the first error stops everything after it.
- Only the three 2.0 values differ:
  - `$Rel` = the A2-accepted `.tmp\wr-release-2\e4fb23a…` folder;
  - `$Digest` = `6cc3bee2…8de7`;
  - `$AgentSid` = the SID of the current (elevated) user. That is the agent's own user (T12), so it equals the Stage 1 "agent user SID".
- The file is copied to the clipboard only after its hash is checked, from the owner's non-elevated window while no agent runs (`cp-a/A3_HUONG_DAN.md`). The owner then pastes it once into the H.0 shell and types the wr-publisher password once.
- Tested non-elevated: it parses, and it stops at H.0 `not elevated` with no root and no user created.

### 4.3 Native probes (A4; separate approval; dummy secrets only)

**Agent side.** Normal PowerShell, NOT elevated. The script only reads, writes probe files in `inbox`, and opens handles to test rights.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File E:\Downloads\wr-studio\scripts\native-boundary\windows-boundary-check.ps1 -Root E:\wr-publisher -Out E:\Downloads\wr-studio\.tmp\a5r1\probe-agent.json
```

**Publisher side (P.1).** It runs in the H.0-hardened Administrator shell, never in an agent process: there the wr-publisher password prompt cannot be read by the agent's medium-integrity processes.
- The code it runs is the **sealed** `app\scripts\native-boundary\publisher-probe.cjs`, inside the digest-checked release.
- Node runs as wr-publisher (non-admin) with an explicit environment. Nothing from the repository runs elevated.

**Dummy secrets and deployed-digest check (A4.0, A4.1, R1.4).** These run in the same hardened shell, before P.1. Until checkpoint C the publisher has no `data\owner.key` and no vault content, so the key and credential probes would only report "file not found". A4.0 therefore creates **dummy** items, owned by Administrators and inheriting the folder ACL:
- `data\owner.key`: 32 random bytes as hex. It is never shown, and it **must be rotated at checkpoint C** before any real use.
- `vault\dummy-sentinel.txt`: no real secret.

A4.1 re-hashes the **deployed** `app` and `runtime` against `deploy-record.json`, the same check as launch (§5), and refuses `E:\node_modules` and `E:\package.json` (N8).

```powershell
# A4.0 dummy secrets for the probes (after H.0; identities from the admin-owned deploy record)
. {
$Root = 'E:\wr-publisher'
foreach ($p in $Root, "$Root\deploy-record.json") { if ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "link: $p" } }
$rec = Get-Content -Raw -LiteralPath "$Root\deploy-record.json" | ConvertFrom-Json
$PubSid = $rec.pubSid; $AgentSid = $rec.agentSid; $Digest = $rec.digest
if ((Microsoft.PowerShell.LocalAccounts\Get-LocalUser -Name 'wr-publisher').SID.Value -ne $PubSid) { throw 'user changed' }
$k = "$Root\data\owner.key"; $v = "$Root\vault\dummy-sentinel.txt"
foreach ($f in $k, $v) { if (Test-Path -LiteralPath $f) { throw "$f exists: refuse (not created by A4.0)" } }
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
[IO.File]::WriteAllText($k, (-join ($b | ForEach-Object { $_.ToString('x2') })))
[IO.File]::WriteAllText($v, 'DUMMY-SENTINEL-NOT-A-SECRET ' + [guid]::NewGuid().ToString('N'))
'A4.0 OK (dummy owner.key + vault sentinel)'
}
```

```powershell
# A4.1 deployed release digest + N8 resolution-path check (same as launch, no process started)
. {
Assert-Vars 'Root','Digest'
if (@(Get-ChildItem -LiteralPath "$Root\app","$Root\runtime" -Recurse -Force -Attributes ReparsePoint).Count) { throw 'link inside app/runtime' }
$rows = Get-ChildItem -LiteralPath "$Root\app","$Root\runtime" -Recurse -File -Force | ForEach-Object { "{0}`t{1}`t{2}" -f $_.FullName.Substring($Root.Length + 1).Replace('\','/'), $_.Length, (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
$sorted = [string[]]$rows; [Array]::Sort($sorted, [StringComparer]::Ordinal)
$got = -join ([Security.Cryptography.SHA256]::Create().ComputeHash((New-Object Text.UTF8Encoding($false)).GetBytes(($sorted -join "`n") + "`n")) | ForEach-Object { $_.ToString('x2') })
if ($got -ne $Digest) { throw "DEPLOYED RELEASE CHANGED: $got" }
foreach ($p in 'E:\node_modules','E:\package.json') { if (Test-Path -LiteralPath $p) { throw "N8: agent-writable resolution path exists: $p" } }
"A4.1 OK deployed digest=$got"
}
```

```powershell
# P.1 publisher-side effective-rights probe (after H.0 in a new Administrator shell)
. {
$Root = 'E:\wr-publisher'; $sys = [Environment]::SystemDirectory
$agentKeySha = '<sha256 of E:\Downloads\wr-studio\.wr-data\owner.key, printed by the agent-side probe as agentKeySha>'
$sec = if ((Get-Variable pw -ValueOnly -ErrorAction SilentlyContinue) -is [Security.SecureString]) { $pw } else { (Get-Credential -UserName 'wr-publisher' -Message 'wr-publisher (probe)').Password }   # reuse the 2.1 prompt when pasted right after A3
$cred = [pscustomobject]@{ Password = $sec }
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = "$Root\runtime\node\node.exe"
$psi.Arguments = "`"$Root\app\scripts\native-boundary\publisher-probe.cjs`" `"$Root`" $agentKeySha"
$psi.UserName = 'wr-publisher'; $psi.Domain = '.'; $psi.Password = $cred.Password
$psi.LoadUserProfile = $true; $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $psi.WorkingDirectory = $Root; $psi.RedirectStandardOutput = $true
$psi.EnvironmentVariables.Clear()
$psi.EnvironmentVariables['SystemRoot'] = (Split-Path $sys -Parent); $psi.EnvironmentVariables['PATH'] = $sys
$psi.EnvironmentVariables['TEMP'] = "$Root\data\tmp"; $psi.EnvironmentVariables['TMP'] = "$Root\data\tmp"
$p = [Diagnostics.Process]::Start($psi); $out = $p.StandardOutput.ReadToEnd(); $p.WaitForExit()
$o = $out | ConvertFrom-Json
$exp = [ordered]@{ writeData='ALLOWED'; readInbox='ALLOWED'; writeOutbox='ALLOWED'; readVault='ALLOWED'; readDeployRecord='ALLOWED'; writeApp='DENIED'; writeRuntime='DENIED'; writeRoot='DENIED'; writeInbox='DENIED'; keyDiffers='ALLOWED'; envClean='ALLOWED' }
$fail = @($exp.Keys | Where-Object { $o.$_ -ne $exp[$_] })
if ($o.user -ne 'wr-publisher') { $fail += 'user' }
$out | Set-Content -Encoding UTF8 -LiteralPath "$Root\outbox\probe-publisher.json"   # admin-owned folder; never an elevated write into an agent-writable path (review P1)
Remove-Variable pw, sec, cred -ErrorAction SilentlyContinue
if ($fail.Count) { "P.1 FAIL: $($fail -join ', ')"; $out } else { 'P.1 PASS' }
}
```

**A4 one-paste (R1.4).** `E:\Downloads\wr-studio\docs\wr-01\a5-r1\cp-a\A4_ONE_PASTE.ps1.txt` is generated mechanically from H.0, A4.0, A4.1 and P.1. The only change is `$agentKeySha`, filled with the hash of the agent's `.wr-data\owner.key`. The file's SHA-256 is recorded in `SHA256SUMS` and in `cp-a/A3_HUONG_DAN.md`. Pasted right after A3 in the same window, it reuses the 2.1 password and asks for nothing. The agent-side probe (above) runs afterwards, non-elevated, by the agent.

The agent then copies both JSON files, redacted, into the evidence folder. Together the probes are the **effective-permission** check (CR-A5R1-05): every expectation is tested by really attempting the operation as that identity, not by reading ACEs.

## 5. Launch (every run; hardened Administrator shell after H.0)

```powershell
. {
$Root = 'E:\wr-publisher'; $sys = [Environment]::SystemDirectory
foreach ($p in $Root,"$Root\app","$Root\runtime","$Root\deploy-record.json") {
  if ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "link: $p" }
  if ((Get-Acl -LiteralPath $p).GetOwner([Security.Principal.SecurityIdentifier]).Value -ne 'S-1-5-32-544') { throw "owner changed: $p" }
}
$rec = Get-Content -Raw -LiteralPath "$Root\deploy-record.json" | ConvertFrom-Json
if (@(Get-ChildItem -LiteralPath "$Root\app","$Root\runtime" -Recurse -Force -Attributes ReparsePoint).Count) { throw 'link inside app/runtime' }
$rows = Get-ChildItem -LiteralPath "$Root\app","$Root\runtime" -Recurse -File -Force | ForEach-Object { "{0}`t{1}`t{2}" -f $_.FullName.Substring($Root.Length + 1).Replace('\','/'), $_.Length, (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
$sorted = [string[]]$rows; [Array]::Sort($sorted, [StringComparer]::Ordinal)
$got = -join ([Security.Cryptography.SHA256]::Create().ComputeHash((New-Object Text.UTF8Encoding($false)).GetBytes(($sorted -join "`n") + "`n")) | ForEach-Object { $_.ToString('x2') })
if ($got -ne $rec.digest) { throw "RELEASE CHANGED: $got" }
foreach ($p in 'E:\node_modules','E:\package.json') { if (Test-Path -LiteralPath $p) { throw "agent-writable resolution path exists: $p" } }
$cred = Get-Credential -UserName 'wr-publisher' -Message 'wr-publisher'
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = "$Root\runtime\node\node.exe"
$psi.Arguments = "`"$Root\app\apps\cli\src\main.ts`" --data `"$Root\data`" <command>"
$psi.UserName = 'wr-publisher'; $psi.Domain = '.'; $psi.Password = $cred.Password
$psi.LoadUserProfile = $true; $psi.UseShellExecute = $false; $psi.WorkingDirectory = "$Root\app"
$psi.EnvironmentVariables.Clear()
$psi.EnvironmentVariables['SystemRoot'] = (Split-Path $sys -Parent); $psi.EnvironmentVariables['PATH'] = $sys
$psi.EnvironmentVariables['TEMP'] = "$Root\data\tmp"; $psi.EnvironmentVariables['TMP'] = "$Root\data\tmp"
$p = [Diagnostics.Process]::Start($psi); $p.WaitForExit(); "exit $($p.ExitCode)"
}
```

Notes:
- The environment block is built from `[Environment]::SystemDirectory`, never from `$env:`, so nothing from the agent's HKCU reaches P.
- **Residual (P2, open):** Node resolves missing modules by walking up to `E:\node_modules`, which the agent can create at any moment, including while the process runs. The launch check only narrows that window. Two fixes are possible, and neither is applied here:
  - (a) An owner-approved, admin-owned, protected, empty `E:\node_modules` placeholder. That is a new item at `E:\` and outside this document's scope, so it needs its own approval.
  - (b) Node's permission model (`--permission --allow-fs-read=E:\wr-publisher\*`) at checkpoint C, once the app is tested under it.
- **Until (a) or (b) is in place, the publisher holds no real credentials** (checkpoint D stays blocked).
- The startup identity check (process SID = `pubSid`) is checkpoint C code.

## 6. Rollback and recovery

**Before any rollback:**
- Close every agent process (Claude Code, MCP servers, terminals the agent uses), so no pre-opened handle survives.
- Revoke the OAuth grant, if one ever existed.
- Removing the user or its profile **destroys every DPAPI secret in `vault\`** for good.

**Deletion method:** only `cmd /d /c rmdir /s /q`.
- `rmdir /s` deletes a junction or symlink entry **without entering it**. This was fixture-tested (§7).
- `/d` disables cmd AutoRun, which the agent could set in HKCU.
- **Never use `robocopy /MIR` or `/PURGE` to empty the tree.** The fixture showed that robocopy purges *through* a destination junction, with `/XJ`, `/XJD /XJF` or `/SL` alike, and deleted the sentinel outside the root.
- Never use `Remove-Item -Recurse`, `takeown /r` or `icacls /t`.
- If something remains (for example a folder the agent created with an explicit DACL that locks Administrators out), R.3 stops and lists those exact paths. The owner and a reviewer then decide an item-specific step at that time. No recursive ownership or ACL change is pre-authorized here.

| Step | When | What | Recovery if it fails |
|---|---|---|---|
| R.0 | deploy-record exists | guards and typed confirmation (block below) | fix the reported guard; never bypass it |
| R.P | **partial deployment** (no deploy-record, CR-A5R1-03) | guards from `deploy-state.json` or the user's description, then typed confirmation | if neither exists and the root has no `deploy-state.json`: the root was not made by 2.2. Stop, investigate, do not delete |
| R.1 | after R.0 or R.P | `Get-Process -IncludeUserName \| Where-Object UserName -like '*\wr-publisher' \| Stop-Process -Force` | retry. Sign out wr-publisher sessions (`quser`, `logoff <id>`) |
| R.2 (optional) | — | `robocopy.exe "$Root\data" "<backup dir chosen by owner>" /E /XJ /COPY:DT /R:0 /W:0`. The backup folder must be admin-only and outside `E:\Downloads` and the user profile, or the elevated copy can write through an agent junction and expose the DB/vault | skip; the data is then lost in R.3 |
| R.3 | — | purge and remove (block below) | idempotent: rerun R.0/R.P + R.3 |
| R.4 | R.3 OK | `Microsoft.PowerShell.LocalAccounts\Remove-LocalUser -SID $rec.pubSid` | keep the user until R.3 succeeds |
| R.5 | R.4 OK | `CimCmdlets\Get-CimInstance Win32_UserProfile \| Where-Object SID -eq $rec.pubSid \| CimCmdlets\Remove-CimInstance` | the owner removes a leftover `C:\Users\wr-publisher*` manually after checking |

For each Stage 2 block, recovery if it throws:
- H.0 or 2.0: nothing changed.
- 2.1: R.P (user only).
- 2.2 to 2.6: R.P.
- 2.7: R.P, or fix the reported ACE and rerun 2.7.

R.0 and R.P are a **dry run** as pasted (they print the PLAN and stop). For the real run, change `$DryRun = $true` to `$DryRun = $false` in the first line of the block before pasting, then type the confirmation exactly.

```powershell
# R.0 guards when deploy-record.json exists (H.0 first). Dry run by default.
. {
$DryRun = $true; $Confirmed = $false; $rec = $null
$Root = 'E:\wr-publisher'
if ((Get-Item -LiteralPath $Root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'root is a link: refuse' }
$rec = Get-Content -Raw -LiteralPath "$Root\deploy-record.json" | ConvertFrom-Json
$u = Microsoft.PowerShell.LocalAccounts\Get-LocalUser -Name 'wr-publisher'
if ($u.SID.Value -ne $rec.pubSid) { throw 'SID guard: wr-publisher is not the deployed user' }
if (Test-AdminMember $rec.pubSid) { throw 'unexpected admin membership' }
"PLAN: stop P processes; purge and remove $Root; remove user $($rec.pubSid) and its profile (DPAPI secrets lost)"
if ($DryRun) { return }
if ((Read-Host "Type exactly: DELETE $Root $($rec.pubSid)") -ne "DELETE $Root $($rec.pubSid)") { throw 'confirmation mismatch' }
$Confirmed = $true
}
```

```powershell
# R.P guards for a PARTIAL deployment (no deploy-record.json). Dry run by default.
. {
$DryRun = $true; $Confirmed = $false; $rec = $null
$Root = 'E:\wr-publisher'
$u = Microsoft.PowerShell.LocalAccounts\Get-LocalUser -Name 'wr-publisher' -ErrorAction SilentlyContinue
$state = $null
if (Test-Path -LiteralPath $Root) {
  if ((Get-Item -LiteralPath $Root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'root is a link: refuse' }
  if (Test-Path -LiteralPath "$Root\deploy-record.json") { throw 'deploy-record.json exists: use R.0' }
  if ((Get-Acl -LiteralPath $Root).GetOwner([Security.Principal.SecurityIdentifier]).Value -ne 'S-1-5-32-544') { throw 'root not created by 2.2 (owner): investigate, do not delete' }
  if (-not (Test-Path -LiteralPath "$Root\deploy-state.json")) { throw 'no deploy-state.json: root not created by 2.2; investigate, do not delete' }
  $state = Get-Content -Raw -LiteralPath "$Root\deploy-state.json" | ConvertFrom-Json
}
if ($u) {
  if ($u.Description -ne 'WR publisher (non-admin)') { throw 'wr-publisher was not created by 2.1: refuse' }
  if ($state -and $state.pubSid -ne $u.SID.Value) { throw 'deploy-state SID differs from the user: refuse' }
  if (Test-AdminMember $u.SID.Value) { throw 'unexpected admin membership' }
}
$rec = [pscustomobject]@{ pubSid = $(if ($u) { $u.SID.Value } else { $null }); agentSid = $(if ($state) { $state.agentSid } else { $null }); rootPresent = [bool]$state }
"PLAN: root present=$($rec.rootPresent); user=$($rec.pubSid). Purge and remove what exists."
if ($DryRun) { return }
if ((Read-Host "Type exactly: RECOVER $Root") -ne "RECOVER $Root") { throw 'confirmation mismatch' }
$Confirmed = $true
}
```

```powershell
# R.3 purge and remove (after R.0 or R.P with $DryRun = $false, and after R.1)
. {
if (-not $Confirmed -or $Root -ne 'E:\wr-publisher' -or -not $rec) { throw 'run R.0 or R.P with the typed confirmation first' }
if (-not (Test-Path -LiteralPath $Root)) { 'R.3 nothing to remove'; return }
if ((Get-Item -LiteralPath $Root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'root is a link: refuse' }
# freeze inbox first (review P1): a surviving agent process could otherwise swap a folder for a junction while rmdir runs
if (Test-Path -LiteralPath "$Root\inbox") {
  if ($rec.agentSid) { icacls.exe "$Root\inbox" /remove:g "*$($rec.agentSid)" | Out-Null; if ($LASTEXITCODE) { throw "icacls remove agent $LASTEXITCODE" } }
  icacls.exe "$Root\inbox" /grant:r '*S-1-3-4:(OI)(CI)(IO)(RC)' | Out-Null; if ($LASTEXITCODE) { throw "icacls owner-rights $LASTEXITCODE" }
  # items created with their own protected DACL keep agent rights: list them without entering links, and stop
  $odd = @(); $st = New-Object System.Collections.Stack; $st.Push("$Root\inbox")
  while ($st.Count) {
    $d = [string]$st.Pop()
    try { $kids = @(Get-ChildItem -LiteralPath $d -Force -ErrorAction Stop) } catch { $odd += "cannot list $d"; continue }
    foreach ($e in $kids) {
      if ($e.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }   # rmdir /s removes the link entry only
      try { $a = Get-Acl -LiteralPath $e.FullName } catch { $odd += "cannot read ACL $($e.FullName)"; continue }
      if ($a.AreAccessRulesProtected -or @($a.GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier])).Count) { $odd += "own DACL $($e.FullName)" }
      if ($e.PSIsContainer) { $st.Push($e.FullName) }
    }
  }
  if ($odd.Count) { $odd | Select-Object -First 30; throw 'R.3 stopped: inbox items with their own DACL. Decide per item with a reviewer.' }
}
cmd.exe /d /c "rmdir /s /q `"$Root`"" 2>$null
if (-not (Test-Path -LiteralPath $Root)) { 'R.3 OK'; return }
# leftovers: list them WITHOUT entering any link (own walk, one level at a time), then stop for an item-specific decision
$left = @(); $stack = New-Object System.Collections.Stack; $stack.Push($Root)
while ($stack.Count) {
  $d = [string]$stack.Pop(); $left += $d
  try { $kids = @(Get-ChildItem -LiteralPath $d -Force -ErrorAction Stop) } catch { $left += "  (cannot list: $($_.Exception.Message))"; continue }
  foreach ($e in $kids) { if ($e.Attributes -band [IO.FileAttributes]::ReparsePoint) { $left += "  link $($e.FullName)" } elseif ($e.PSIsContainer) { $stack.Push($e.FullName) } else { $left += "  file $($e.FullName)" } }
}
$left | Select-Object -First 50
throw 'R.3 stopped: items above remain. Do not use recursive takeown/icacls/robocopy; decide per item with a reviewer.'
}
```

Rollback never touches `E:\` itself, the repository, `.wr-data` or media folders. It does not make the machine byte-identical: event logs, the `wr-publisher` SID history and an optional backup remain.

## 6.1 Redeploy or update the release (checkpoint C; CR-A5R1-02)

This keeps the user, `data\`, `vault\` and `logs\` (publisher DB, key, DPAPI secrets) untouched. Only `app\` and `runtime\` are replaced.

1. Stage 1 on the new commit, then the A2 trust decision on the new digest. **A new approval is needed:** the old digest is never reused.
2. In a new H.0 shell, paste 2.0' (below), then R.1 to stop P processes.
3. Paste 2.2', 2.3 and 2.4 unchanged. They stage and verify into `$Root\.staging` (2.2' only creates `.staging` and refuses if it exists or is a link).
4. Paste U.5 (below): it swaps the release and keeps the previous one as `app.prev` and `runtime.prev`.
5. Paste 2.6' (the two `app`/`runtime` grants only), then 2.7 with `-Redeploy`. That is `. { param([switch]$Redeploy) … } -Redeploy`; the block already takes the switch.
6. Launch (§5). If the release must be reverted: swap `app.prev`/`runtime.prev` back, set `$Digest = $rec.previousDigest` in the same window, then rerun 2.7 with `-Redeploy` (it rewrites the record with that digest).

```powershell
# 2.0' redeploy preconditions
. {
$Root = 'E:\wr-publisher'; $Rel = 'E:\Downloads\wr-studio\.tmp\wr-release\<new commit>'; $Digest = '<new 64-hex digest>'
$rec = Get-Content -Raw -LiteralPath "$Root\deploy-record.json" | ConvertFrom-Json
$PubSid = $rec.pubSid; $AgentSid = $rec.agentSid
if ($Digest -notmatch '^[0-9a-f]{64}$') { throw 'digest format' }
if ((Get-Item -LiteralPath $Rel -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'release dir is a link' }
if ((Microsoft.PowerShell.LocalAccounts\Get-LocalUser -Name 'wr-publisher').SID.Value -ne $PubSid) { throw 'user changed' }
if ($Digest -eq $rec.digest) { throw 'same digest: nothing to redeploy' }
foreach ($p in "$Root\.staging","$Root\app.prev","$Root\runtime.prev") { if (Test-Path -LiteralPath $p) { throw "$p exists: remove it first with cmd /d /c rmdir /s /q (never robocopy /MIR)" } }
'2.0'' OK'
}
```

```powershell
# 2.2' staging only
. { New-Item -ItemType Directory -Path "$Root\.staging" | Out-Null; if ((Get-Item -LiteralPath "$Root\.staging" -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'link' }; '2.2'' OK' }
```

```powershell
# U.5 swap
. {
Move-Item -LiteralPath "$Root\app" -Destination "$Root\app.prev"; Move-Item -LiteralPath "$Root\runtime" -Destination "$Root\runtime.prev"
Move-Item -LiteralPath "$Root\.staging\app" -Destination "$Root\app"; Move-Item -LiteralPath "$Root\.staging\runtime" -Destination "$Root\runtime"
cmd.exe /d /c "rmdir /s /q `"$Root\.staging`""; if (Test-Path -LiteralPath "$Root\.staging") { throw 'staging not removed' }
'U.5 OK'
}
```

```powershell
# 2.6' grants for the new app/runtime only
. { foreach ($d in 'app','runtime') { icacls.exe "$Root\$d" /grant "*${PubSid}:(OI)(CI)(RX)" | Out-Null; if ($LASTEXITCODE) { throw "icacls $d $LASTEXITCODE" } }; '2.6'' OK' }
```

## 7. Tested here, and not done

- **Fixture-tested** (non-elevated, a disposable folder under the session scratchpad, no ACL change): the R.0, R.P and R.3 blocks with the root path substituted, and the LocalAccounts calls stubbed to a fixture user. Evidence: `E:\Downloads\wr-studio\docs\wr-01\a5-r1\evidence\cp-a\rollback-fixture.txt`.
  - The first R1.1 draft emptied the tree with `robocopy /MIR /B /XJ`. The fixture caught that this **deleted the sentinel behind a junction**. Every robocopy purge variant does it; `rmdir /s` does not. robocopy was removed.
  - Final result: two junctions to a sentinel outside the root (one in `inbox`, one nested in `data`) leave the sentinel intact, and the tree is removed.
  - R.3 refuses without the typed confirmation. R.P refuses a root without `deploy-state.json` and a wrong confirmation.
  - Not covered by the fixture: Administrator-locked items (testing them would need an ACL change outside the approved scope), and the real LocalAccounts cmdlets.
- **R1.2 (focused review of the elevated blocks, 2026-12-05):** one P0 and four P1 were found and fixed in this text:
  - P0: PSReadLine loads from the user's Documents before H.0.
  - P1: H.0 failed on stock Windows because PSReadLine loads from Program Files.
  - P1: P.1 wrote elevated into the agent-writable `.tmp`.
  - P1: R.3 could race a junction swap in `inbox`.
  - P1: 2.7 rejected publisher-owned data on redeploy.

  Tested non-elevated: a preset `PSModulePath` keeps the Documents path out, the cmd `for /f` lines clear `COR_*`/`COMPLUS_*`, `Test-AdminMember` returns true for the agent user and false for a bogus SID, and the accepted release has 0 empty folders. **Not tested:** the R.3 inbox freeze (it changes ACLs, which needs the real deployment). It is DOC_VERIFIED only.
- **S2 is BLOCKED until A0–A4.** `SECURITY_BOUNDARY_NATIVE = NOT_RUN`, `A5_SECURITY_GATE = HOLD`.
- Not implemented (checkpoint C): the publisher identity check, the bounded inbox reader (until then the publisher must not read inbox), the live executor wiring, DPAPI binding, and the N8 module-resolution fix.
- Residual risks:
  - Stage 1 is agent-built (§4.1: integrity is not trust).
  - The elevated shell is the agent's own user (T12; the strongest fix is a separate admin account, owner's choice).
  - Local admins, UAC bypass and OS compromise are out of scope.
