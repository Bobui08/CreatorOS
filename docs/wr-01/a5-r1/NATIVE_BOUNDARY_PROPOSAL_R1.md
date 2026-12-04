# WR-01.A5.R1: Native Security Boundary, deployment proposal R1

**Status: PROPOSED, NOT APPROVED, NOT EXECUTED.** S2 (native probes) is **BLOCKED** until the owner approves this exact document by its SHA-256 (`E:\Downloads\wr-studio\docs\wr-01\a5-r1\SHA256SUMS`). This is the single canonical native-boundary document. It supersedes:
- `E:\Downloads\wr-studio\docs\wr-01\a5\NATIVE_BOUNDARY_PROPOSAL.md` (Steps 1–5 were rejected);
- `SECURITY_AND_CAPABILITY_MATRIX.md` §2, which now points here.

Rules for this document:
- Only `E:\wr-publisher` is used. No `C:\ProgramData`, no `secpol`, no registry change, no sign-in-screen hiding, no service and no scheduled task.
- The `E:\` drive-root ACL, the existing account, the repository and the media folders are **not changed**.
- The AI never runs an elevated command and never receives or types a password. Every elevated block below is typed or pasted by the owner into their own **Administrator** PowerShell, after reading it.
- **No repository script runs elevated.** Elevated steps use only Windows built-ins (`New-LocalUser`, `icacls.exe`, `robocopy.exe`, `Get-FileHash`, `Get-Acl`).

## 1. Baseline (S0, read-only, 2026-12-04)

| Fact | Value |
|---|---|
| Windows | Windows 11 Home Single Language 10.0.26340. Home edition: no `secpol.msc`, no `lusrmgr.msc`; `New-LocalUser` is available |
| Agent identity | `<host>\quock` (SID kept in the local evidence only). Medium integrity (`S-1-16-8192`), not elevated, member of Administrators behind UAC |
| `E:` | NTFS, 283 GB free. Root owner SYSTEM. Authenticated Users have `Modify` on the root object (not inherited) and inherit `GENERIC_READ\|WRITE\|EXECUTE\|DELETE` on children. Users have `ReadAndExecute` |
| `E:\wr-publisher` | does not exist |
| Local user `wr-publisher` | does not exist |
| Node | `C:\nvm4w\nodejs\node.exe` v24.15.0. SHA-256 `3331e1ff…b4a5` **equals** the official `https://nodejs.org/dist/v24.15.0/SHASUMS256.txt` entry for `win-x64/node.exe` (read 2026-12-04). Authenticode **Valid**, signer `O=OpenJS Foundation`. The folder is user-writable (nvm), so the release carries its **own verified copy** |
| pnpm | 10.17.1, user AppData. Store `E:\.pnpm-store\v10` is shared, so Stage 1 copies files out of it (`package-import-method=copy`) |
| Lockfile | 0 packages with `requiresBuild`. pnpm 10 does not run dependency build scripts without an allowlist, and Stage 1 also passes `--ignore-scripts` |
| Owner DB | `.wr-data\wr.db` hash recorded without opening it (WAL 0 bytes). v3, no migration |

## 2. Privilege matrix (target state)

`P` = `wr-publisher` (non-admin local user). `A` = agent user (the owner's normal account, where Claude Code, MCP and agents run, at medium integrity). Admin = `S-1-5-32-544`, SYSTEM = `S-1-5-18`. Inheritance is **removed** on `E:\wr-publisher`, so nothing from `E:\` applies.

| Path under `E:\wr-publisher` | Admin + SYSTEM | P | A | Purpose |
|---|---|---|---|---|
| (root, this folder) | F, owner = Admin | RX (this folder only) | none | traverse only |
| `app\` (sealed release) | F | RX | none | code; P cannot change it |
| `runtime\node\node.exe` | F | RX | none | verified Node; P cannot replace it |
| `data\` (publisher DB, `owner.key`, spool) | F | M | none | approvals and intents. **New `owner.key`, created by P** (CR-A5-03) |
| `vault\` (DPAPI-sealed secrets) | F | M | none | OAuth refresh token (later, after OAuth approval) |
| `logs\` | F | M | none | redacted logs |
| `outbox\` | F | M | RX | status the agent may read |
| `inbox\` | F | RX | M | agent-proposed manifests and receipts. The publisher reads them bounded (≤ 64 files, ≤ 1 MB each, JSON only, schema-validated) and never executes or opens media from them |

Only these grants exist. No ACE for Everyone (`S-1-1-0`), Users (`S-1-5-32-545`) or Authenticated Users (`S-1-5-11`) may remain on any descendant. Section 4 step 2.7 verifies this; the S2 probe verifies it again from the agent's side.

## 3. Threat model (what this boundary is for)

| # | Threat (agent account compromised by prompt injection or a malicious dependency) | Control | Verified by |
|---|---|---|---|
| T1 | Agent reads the publisher DB, `owner.key` or tokens | Protected DACL. Data and vault are P-only. DPAPI CurrentUser seal of P | probes `agent-cannot-list-data`, `-read-owner-key`, `-list-vault` |
| T2 | Agent forges an owner approval with the old `.wr-data\owner.key` | The publisher store uses its **own** key created by P. Approvals sealed with the old key fail verification | probe `publisher-owner-key-differs-from-agent-key`; unit seal tests |
| T3 | Agent replaces code or Node that P will run | `app\` and `runtime\` are read-only for P and invisible to A. Release digest re-checked before every launch (§5) | probes `agent-cannot-write-app`, `-replace-node-exe`; launch check |
| T4 | Agent renames or deletes `E:\wr-publisher` through the parent (delete-child on `E:\`), then plants a look-alike or junction | `E:\` grants A `Modify` on the root object but **not** `FILE_DELETE_CHILD`. The protected DACL gives A no `DELETE` on `wr-publisher`. Launch checks owner = Admin, no reparse point and the digest | probe `agent-cannot-rename-root-via-parent`; launch check |
| T5 | Agent pre-creates `E:\wr-publisher` (squatting) or plants a junction before deployment | Step 2.0 refuses an existing target. Step 2.3 refuses any reparse point in the staged copy | step 2.0, step 2.3 |
| T6 | Malicious dependency runs a lifecycle script during an elevated install | Never: there is no install while elevated. Stage 1 is non-elevated, offline, frozen, `--ignore-scripts`. Elevated Stage 2 only copies and verifies bytes | §4 |
| T7 | Agent swaps the release between Stage 1 and Stage 2 (Stage 1 output is agent-writable) | Stage 2 copies into admin-only staging **first**, then hashes the copy and compares it with the digest the owner typed. A swap gives a different digest, and Stage 2 aborts | step 2.4 |
| T8 | Environment or preload injection (`NODE_OPTIONS`, `NODE_PATH`, PATH) | Launch uses `-UseNewEnvironment` under P's profile. Stage 1 strips these variables | probe `publisher-env-has-no-preload` |
| T9 | Agent changes ACLs or takes ownership of `data\` | A has no `WRITE_DAC` or `WRITE_OWNER`. Owner is Admin | probes `agent-cannot-change-data-acl`, `-take-ownership-of-data` |
| T10 | Agent fills `inbox\` to deny service | Bounded reading (count, size, type). Disk exhaustion is possible elsewhere anyway. **Accepted residual risk** | — |
| T11 | Owner password exposure | Typed only into Windows prompts (`Read-Host -AsSecureString`, `Get-Credential`). Never in chat, files or logs | review |
| Residual | An attacker with the owner's admin rights (UAC prompt approved) defeats this boundary. Same-machine physical access is out of scope | — | — |

## 4. Exact deployment (owner-run, staged)

### Stage 1: build the release (normal PowerShell, NOT elevated)

```powershell
cd E:\Downloads\wr-studio
$c = git rev-parse HEAD; $c
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\native-boundary\r1\build-release.ps1 -Commit $c
```

Expected results:
- `agent user SID (type this into Stage 2): S-1-5-21-…-1001`
- `node.exe OK: 3331e1ff…b4a5 (Authenticode Valid, OpenJS Foundation)`
- `RELEASE DIGEST (…): <64 hex>`
- Exit code `0`.

Any `STAGE1 FAIL:` line means stop. The owner writes the digest down **on paper or in a password manager note**. If the owner wants a second check, rebuild on the same commit: the digest must be identical.

### Stage 2: deploy (owner's own **Administrator** PowerShell, pasted block by block)

Every block ends by checking its own result. If any block throws, stop and go to §6, recovery for that step.

```powershell
# 2.0 preconditions (refuse existing targets; record identities)
. {
$ErrorActionPreference = 'Stop'
$Root = 'E:\wr-publisher'
$Rel = 'E:\Downloads\wr-studio\.tmp\wr-release\<commit>'
$Digest = '<64-hex digest typed by the owner from Stage 1>'
$AgentSid = '<agent SID printed by Stage 1>'
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'not elevated' }
if ($Digest -notmatch '^[0-9a-f]{64}$') { throw 'digest format' }
if ($AgentSid -notmatch '^S-1-5-21-\d+-\d+-\d+-\d+$') { throw 'agent SID format' }
if (Test-Path -LiteralPath $Root) { throw "$Root already exists: refuse (possible squatting). Investigate, do not delete blindly." }
if (Get-LocalUser -Name 'wr-publisher' -ErrorAction SilentlyContinue) { throw 'user wr-publisher already exists' }
if ((Get-Item -LiteralPath $Rel -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'release dir is a link' }
'2.0 OK'
}
```

```powershell
# 2.1 create the non-admin user (owner types a new password into the Windows prompt; never shared)
. {
$pw = Read-Host -AsSecureString 'New password for wr-publisher'
$u = New-LocalUser -Name 'wr-publisher' -Password $pw -PasswordNeverExpires -AccountNeverExpires -Description 'WR publisher (non-admin)'
$PubSid = $u.SID.Value
Add-LocalGroupMember -SID 'S-1-5-32-545' -Member $PubSid
if (@(Get-LocalGroupMember -SID 'S-1-5-32-544' | Where-Object { $_.SID.Value -eq $PubSid }).Count -ne 0) { throw 'wr-publisher must not be an administrator' }
"2.1 OK PubSid=$PubSid"
}
```

```powershell
# 2.2 root CREATED WITH its protected admin-only DACL in one call (no window where E:\ ACEs are inherited);
#     a root that already existed (race) or is not empty is refused. E:\ ACL is not touched.
. {
$ds = New-Object System.Security.AccessControl.DirectorySecurity
$ds.SetAccessRuleProtection($true, $false)
foreach ($s in 'S-1-5-18','S-1-5-32-544') { $ds.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule((New-Object System.Security.Principal.SecurityIdentifier($s)), 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'))) }
$ds.SetOwner((New-Object System.Security.Principal.SecurityIdentifier('S-1-5-32-544')))
[void][IO.Directory]::CreateDirectory($Root, $ds)
# a junction planted at $Root after 2.0 would make Get-Acl report its (admin-owned) target: refuse links first
if ((Get-Item -LiteralPath $Root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'root is a reparse point (planted): refuse' }
$a = Get-Acl -LiteralPath $Root
if ($a.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne 'S-1-5-32-544' -or -not $a.AreAccessRulesProtected) { throw 'root pre-existed or DACL not protected (race): refuse' }
if (@(Get-ChildItem -LiteralPath $Root -Force).Count) { throw 'root not empty right after creation: refuse' }
New-Item -ItemType Directory -Path "$Root\.staging" | Out-Null
'2.2 OK'
}
```

```powershell
# 2.3 copy into admin-only staging (junctions excluded, then any reparse point refused)
. {
robocopy.exe $Rel "$Root\.staging" /E /XJ /COPY:DT /DCOPY:T /R:0 /W:0 /NP /NFL /NDL /NJH; if ($LASTEXITCODE -ge 8) { throw "robocopy $LASTEXITCODE" }
if (@(Get-ChildItem -LiteralPath "$Root\.staging" -Recurse -Force -Attributes ReparsePoint).Count) { throw 'reparse point in staged release' }
'2.3 OK'
}
```

```powershell
# 2.4 re-verify the STAGED bytes against the digest the owner typed (same algorithm as Stage 1)
. {
$st = "$Root\.staging"
$rows = Get-ChildItem -LiteralPath $st -Recurse -File -Force | Where-Object { $_.DirectoryName -ne $st -or $_.Name -notin @('manifest.tsv','release-digest.txt') } | ForEach-Object { "{0}`t{1}`t{2}" -f $_.FullName.Substring($st.Length + 1).Replace('\','/'), $_.Length, (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
$sorted = [string[]]$rows; [Array]::Sort($sorted, [StringComparer]::Ordinal)
$bytes = (New-Object Text.UTF8Encoding($false)).GetBytes(($sorted -join "`n") + "`n")
$got = -join ([Security.Cryptography.SHA256]::Create().ComputeHash($bytes) | ForEach-Object { $_.ToString('x2') })
if ($got -ne $Digest) { throw "STAGED DIGEST MISMATCH: $got" }
"2.4 OK digest=$got"
}
```

```powershell
# 2.5 layout
. {
Move-Item -LiteralPath "$Root\.staging\app" -Destination "$Root\app"
Move-Item -LiteralPath "$Root\.staging\runtime" -Destination "$Root\runtime"
foreach ($d in 'data','vault','logs','outbox','inbox') { New-Item -ItemType Directory -Path "$Root\$d" | Out-Null }
Remove-Item -LiteralPath "$Root\.staging" -Recurse -Force
'2.5 OK'
}
```

```powershell
# 2.6 grants by SID only (every exit code checked)
. {
function G($p, [string[]]$a) { icacls.exe $p @a | Out-Null; if ($LASTEXITCODE) { throw "icacls $p $LASTEXITCODE" } }
G $Root @('/grant', "*${PubSid}:(RX)")
G "$Root\app" @('/grant', "*${PubSid}:(OI)(CI)(RX)")
G "$Root\runtime" @('/grant', "*${PubSid}:(OI)(CI)(RX)")
foreach ($d in 'data','vault','logs','outbox') { G "$Root\$d" @('/grant', "*${PubSid}:(OI)(CI)(M)") }
G "$Root\inbox" @('/grant', "*${PubSid}:(OI)(CI)(RX)")
# agent on the inbox FOLDER itself: list + add file + add subfolder only (no DELETE, no WRITE_DAC: it cannot delete or
# replace inbox). Modify applies to what it creates inside (inherit-only).
G "$Root\inbox" @('/grant', "*${AgentSid}:(RX,WD,AD)")
G "$Root\inbox" @('/grant', "*${AgentSid}:(OI)(CI)(IO)(M)")
G "$Root\outbox" @('/grant', "*${AgentSid}:(OI)(CI)(RX)")
'2.6 OK'
}
```

```powershell
# 2.7 effective-ACL check on EVERY descendant + deploy record
. {
$bad = @()
foreach ($it in @(Get-Item -LiteralPath $Root -Force) + @(Get-ChildItem -LiteralPath $Root -Recurse -Force)) {
  if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) { $bad += "link $($it.FullName)" }
  $acl = Get-Acl -LiteralPath $it.FullName
  $own = $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value
  # an agent-owned item would have implicit WRITE_DAC; only files the agent drops into inbox\ may be agent-owned
  if ($own -notin 'S-1-5-32-544','S-1-5-18' -and -not ($it.FullName -like "$Root\inbox\*" -and $own -eq $AgentSid)) { $bad += "owner $own $($it.FullName)" }
  foreach ($ace in $acl.Access) {
    $sid = $ace.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value
    if ($sid -in 'S-1-1-0','S-1-5-32-545','S-1-5-11','S-1-3-0') { $bad += "broad $sid $($it.FullName)" }
    if ($sid -eq $AgentSid -and -not ($it.FullName -eq "$Root\inbox" -or $it.FullName -eq "$Root\outbox" -or $it.FullName -like "$Root\inbox\*" -or $it.FullName -like "$Root\outbox\*")) { $bad += "agent ace $($it.FullName)" }
    if ($sid -notin 'S-1-5-18','S-1-5-32-544',$PubSid,$AgentSid) { $bad += "unexpected $sid $($it.FullName)" }
    # which RIGHTS, not only who: write-type rights are allowed only where the matrix allows them
    $w = [Security.AccessControl.FileSystemRights]'WriteData,AppendData,WriteExtendedAttributes,WriteAttributes,Delete,DeleteSubdirectoriesAndFiles,ChangePermissions,TakeOwnership'
    $writes = $ace.AccessControlType -eq 'Allow' -and ($ace.FileSystemRights -band $w)
    $rel = $it.FullName.Substring($Root.Length)
    if ($writes -and $sid -eq $PubSid -and $rel -notmatch '^\\(data|vault|logs|outbox)(\\|$)') { $bad += "publisher write $($ace.FileSystemRights) $($it.FullName)" }
    if ($writes -and $sid -eq $AgentSid -and -not ($rel -match '^\\inbox\\' -or ($rel -eq '\inbox' -and ($ace.FileSystemRights -band [Security.AccessControl.FileSystemRights]'Delete,ChangePermissions,TakeOwnership,DeleteSubdirectoriesAndFiles') -eq 0 -and $ace.PropagationFlags -ne 'InheritOnly') -or ($rel -eq '\inbox' -and $ace.PropagationFlags -eq 'InheritOnly'))) { $bad += "agent write $($ace.FileSystemRights) $($it.FullName)" }
  }
}
if ($bad.Count) { $bad | Select-Object -First 20; throw '2.7 ACL CHECK FAILED' }
$recFile = "$Root\deploy-record.json"
if (Test-Path -LiteralPath $recFile) { throw 'deploy-record.json already exists (planted?): refuse' }
[IO.File]::WriteAllText($recFile, ([pscustomobject]@{ root = $Root; pubSid = $PubSid; agentSid = $AgentSid; digest = $Digest; at = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json))
icacls.exe $recFile /grant "*${PubSid}:(R)" | Out-Null; if ($LASTEXITCODE) { throw "icacls $LASTEXITCODE" }  # startup identity check reads it
'2.7 OK'
}
```

After step 2.7 the owner closes the Administrator window. Nothing elevated stays open.

### Stage 3: S2 native probes (normal PowerShell, NOT elevated; separate approval)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File E:\Downloads\wr-studio\scripts\native-boundary\windows-boundary-check.ps1 -Root E:\wr-publisher -Out E:\Downloads\wr-studio\.tmp\a5r1\probe-agent.json
powershell -NoProfile -ExecutionPolicy Bypass -File E:\Downloads\wr-studio\scripts\native-boundary\windows-boundary-check.ps1 -Root E:\wr-publisher -AsPublisher -Out E:\Downloads\wr-studio\.tmp\a5r1\probe-publisher.json
```

Expected result: `SECURITY_BOUNDARY_NATIVE probe: PASS (<n> probes)` and exit code `0` for both. With `-AsPublisher`, Windows asks for the wr-publisher password in its own dialog. The probes are listed in `E:\Downloads\wr-studio\scripts\native-boundary\windows-boundary-check.ps1`:
- the A5 probes;
- R1 additions: integrity level; DELETE (rename/delete through the parent), WRITE_DAC and WRITE_OWNER, each probed by opening a handle for that right only (nothing is renamed or re-ACLed, so nothing needs undoing); vault; root list and write; publisher identity, key separation and clean environment.
- The publisher-side probe code is `app\scripts\native-boundary\publisher-probe.cjs` **inside the sealed release** (admin-owned, digest-checked). It never runs from `inbox\`, which the agent can write.
- There is no agent-side descendant scan: the agent cannot see most of the tree by design, so such a scan would pass vacuously. Every descendant is checked elevated in step 2.7, and owner + links again by the launch check (§5).

## 5. Launch (every run re-verifies before executing)

The launch check runs in the owner's own **Administrator** PowerShell, pasted by the owner (never a repo script). It must: the owner's normal user is the agent user, and by design it can read neither `app\` nor `deploy-record.json`. Nothing from the release runs elevated: `Start-Process -Credential` starts Node as `wr-publisher`, a non-admin user, so the child gets a standard token. Windows asks for the wr-publisher password. Before starting Node, it checks:
- the deploy record;
- owner = Administrators and no reparse point on the root;
- `app\` + `runtime\` hashed again against the recorded digest.

The check excludes the writable directories. Note that the deploy record digest covers `app` + `runtime` as built, so the manifest is recomputed over those two directories only.

```powershell
. {
$ErrorActionPreference = 'Stop'
if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'run the launch check from the Administrator PowerShell' }
$Root = 'E:\wr-publisher'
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
# Node resolves modules and package.json "type" by walking UP from app\: E:\ is writable by the agent, so refuse both
foreach ($p in 'E:\node_modules','E:\package.json','E:\package.yaml') { if (Test-Path -LiteralPath $p) { throw "agent-writable resolution path exists: $p" } }
# Start Node as wr-publisher with an EXPLICIT minimal environment. Not Start-Process -UseNewEnvironment: in Windows
# PowerShell 5.1 that copies the CALLER's user variables (HKCU\Environment, writable by the agent), e.g. NODE_OPTIONS.
$cred = Get-Credential -UserName 'wr-publisher' -Message 'wr-publisher'
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = "$Root\runtime\node\node.exe"
$psi.Arguments = "`"$Root\app\apps\cli\src\main.ts`" --data `"$Root\data`" <command>"
$psi.UserName = 'wr-publisher'; $psi.Domain = $env:COMPUTERNAME; $psi.Password = $cred.Password
$psi.LoadUserProfile = $true; $psi.UseShellExecute = $false; $psi.WorkingDirectory = "$Root\app"
$psi.EnvironmentVariables.Clear()
$psi.EnvironmentVariables['SystemRoot'] = $env:SystemRoot
$psi.EnvironmentVariables['PATH'] = "$env:SystemRoot\System32"
$psi.EnvironmentVariables['TEMP'] = "$Root\data\tmp"; $psi.EnvironmentVariables['TMP'] = "$Root\data\tmp"
$p = [Diagnostics.Process]::Start($psi); $p.WaitForExit(); "exit $($p.ExitCode)"
}
```

With an explicit environment block, Windows does not merge the user's registry variables into it, so nothing from the agent's HKCU reaches the publisher process. `data\tmp` is created by the publisher on first run.

Residual risk: between the hash check and Node opening a file, only Administrators/SYSTEM can write `app\` and `runtime\`, so the window is not exploitable by the agent user.

The paths in `manifest.tsv` are relative to the release directory (`app/...`, `runtime/...`), and so are those in the launch check (`$Root\` + `app|runtime`). The two match because Stage 2 moves `app` and `runtime` unchanged. The **startup identity check** happens in the app: in publisher mode it refuses to start unless the process user SID equals `deploy-record.json` `pubSid`. Wiring that check into the CLI is part of S2 (not done in R1).

## 6. Rollback (owner-run, guarded, separate confirmation)

**DPAPI note:** removing the user or its profile permanently destroys every DPAPI-sealed secret in `vault\`. Before removing it, also revoke the app at Google Account → Security → Third-party access. The OAuth grant must be re-consented later.

**Dry run first:** run the guard block with `$DryRun = $true`. It prints the plan and changes nothing.

```powershell
# R.0 guards (path + SID + typed confirmation). Administrator PowerShell.
. {
$ErrorActionPreference = 'Stop'; $DryRun = $true; $Confirmed = $false
$Root = 'E:\wr-publisher'
if ($Root -ne 'E:\wr-publisher') { throw 'path guard' }
$it = Get-Item -LiteralPath $Root -Force
if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'root is a link: refuse (would delete the link target)' }
$rec = Get-Content -Raw "$Root\deploy-record.json" | ConvertFrom-Json
$u = Get-LocalUser -Name 'wr-publisher'
if ($u.SID.Value -ne $rec.pubSid) { throw 'SID guard: wr-publisher is not the deployed user' }
if (@(Get-LocalGroupMember -SID 'S-1-5-32-544' | Where-Object { $_.SID.Value -eq $rec.pubSid }).Count) { throw 'unexpected admin membership' }
"PLAN: stop P processes; remove $Root; remove user $($rec.pubSid); remove its profile (DPAPI secrets lost)"
if ($DryRun) { return }
$c = Read-Host "Type exactly: DELETE $Root $($rec.pubSid)"
if ($c -ne "DELETE $Root $($rec.pubSid)") { throw 'confirmation mismatch' }
$Confirmed = $true   # R.3 refuses to run unless this is set by THIS block
}
```

| Step | Command (after R.0 with `$DryRun = $false`) | Check | Recovery if it fails |
|---|---|---|---|
| R.1 | `Get-Process -IncludeUserName \| Where-Object UserName -like '*\wr-publisher' \| Stop-Process -Force` | none left | retry. If still running, sign out wr-publisher sessions (`quser`/`logoff <id>`) |
| R.2 (optional) | `robocopy.exe "$Root\data" "E:\wr-publisher-data-backup-<date>" /E /XJ /COPY:DT /R:0 /W:0` | exit code < 8 | the backup is optional; skip it on failure, but then data is lost in R.3 |
| R.3 | the junction-safe delete block below | `Test-Path $Root` is false | partial delete: rerun R.0 + R.3 (it is idempotent). **Never** use `Remove-Item -Recurse`, `takeown /r` or `icacls /t` on this tree: the agent can plant junctions in `inbox\`, and Windows PowerShell 5.1 `Remove-Item -Recurse` and the recursive `takeown`/`icacls` follow them into the target (data outside the boundary). Items that lock Administrators out are handled by the block's own per-directory walk (it never enters a link and never re-owns a file) |
| R.4 | `Remove-LocalUser -SID $rec.pubSid` | `Get-LocalUser wr-publisher` errors | if R.3 failed, keep the user so the ACLs stay meaningful; finish R.3 first |
| R.5 | `Get-CimInstance Win32_UserProfile \| Where-Object SID -eq $rec.pubSid \| Remove-CimInstance` | no profile listed | a leftover `C:\Users\wr-publisher*` folder may remain. It holds only P's profile; the owner removes it manually after checking |

```powershell
# R.3 junction-safe delete (after R.0 with $DryRun = $false and R.1). Administrator PowerShell.
. {
if (-not $Confirmed -or $Root -ne 'E:\wr-publisher' -or -not $rec) { throw 'run R.0 with $DryRun = $false and the typed confirmation first' }
if ((Get-Item -LiteralPath $Root -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'root is a link: refuse' }
# 1) cut the agent off (only these two objects; no /t). Explicit ACEs on the folders and the inherited copies go.
foreach ($d in "$Root\inbox","$Root\outbox") { if (Test-Path -LiteralPath $d) { icacls.exe $d /remove:g "*$($rec.agentSid)" | Out-Null; if ($LASTEXITCODE) { throw "icacls $d $LASTEXITCODE" } } }
# 2) delete. cmd 'rmdir /s' removes a junction/symlink entry WITHOUT entering it, so no link is ever followed.
cmd.exe /c "rmdir /s /q `"$Root`"" 2>$null
if (-not (Test-Path -LiteralPath $Root)) { 'R.3 OK'; return }
# 3) leftovers are items whose own DACL locks Administrators out (e.g. a folder the agent created in inbox and re-ACLed:
#    as its owner it holds WRITE_DAC). Walk the tree OURSELVES: never descend into a reparse point, take ownership of
#    ONE item at a time (no /r, no /t), grant Administrators on that item only, then retry the delete.
$stack = New-Object System.Collections.Stack; $stack.Push($Root)
while ($stack.Count) {
  $d = [string]$stack.Pop()
  takeown.exe /f $d /a | Out-Null; icacls.exe $d /grant '*S-1-5-32-544:(F)' | Out-Null
  foreach ($e in @(Get-ChildItem -LiteralPath $d -Force)) {
    if ($e.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }   # rmdir /s removes the link itself
    # directories only: full control on the PARENT gives FILE_DELETE_CHILD over any file in it, and files are never
    # re-owned (a file could be a hard link to data outside the boundary)
    if ($e.PSIsContainer) { $stack.Push($e.FullName) }
  }
}
cmd.exe /c "rmdir /s /q `"$Root`""
if (Test-Path -LiteralPath $Root) { throw 'R.3 incomplete: list what remains (dir /a /s, no /al recursion into links) and report it' }
'R.3 OK (after per-item ownership)'
}
```

Rollback never touches `E:\` itself, the repository, `.wr-data` or any media folder.

## 7. What is not done here

- **S2 is BLOCKED** (no approval). Nothing above was executed. `SECURITY_BOUNDARY_NATIVE = NOT_RUN` and `A5_SECURITY_GATE = HOLD`.
- The publisher-mode startup identity check and the bounded inbox reader are specified above but not wired into the CLI. They are S2 work, together with the probes.
- The DPAPI codec binding (`SealedFileKeychain` with a `dpapi-current-user` codec) is tested only with a sentinel codec. Native DPAPI is NOT_RUN.
- Residual risks accepted for R1, and recorded for the owner:
  - Stage 1 runs as the agent user. A compromised agent that controls both builds can make them agree, so the digest proves the release is unchanged since the build, not that the build is trustworthy.
  - Local administrators, UAC bypass, OS compromise and malicious code inside an approved release are out of scope. The boundary holds only while the agent stays non-elevated.
  - The publisher reads `inbox\`. The bounded inbox reader (size limit, no paths, no executable content) is specified but not implemented; until it is, the publisher must not read inbox at all.
- Re-review findings fixed in this document:
  - the launch and the probe build an explicit environment, so nothing from the agent's HKCU reaches the publisher;
  - rollback no longer lists links with `dir /s`, which descends into junctions;
  - the agent can no longer delete or replace `inbox\` itself;
  - R.3 needs R.0's typed confirmation;
  - 2.2 refuses a planted reparse point;
  - 2.7 checks the rights in each ACE, not only who holds it;
  - the launch refuses `E:\node_modules` and `E:\package.json`.
