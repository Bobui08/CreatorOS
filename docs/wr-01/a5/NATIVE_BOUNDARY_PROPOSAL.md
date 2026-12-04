# WR-01.A5: Native Security Boundary proposal (`wr-publisher`), for the owner to approve

**Status: PROPOSED. NOT EXECUTED.** Nothing in this document has been run on the machine. `SECURITY_BOUNDARY_NATIVE = NOT_RUN`
and `A5_SECURITY_GATE = HOLD` until the owner runs (or approves running) the commands below and the adversarial
test in §6 passes.

The owner agreed in principle (2026-12-04) to:
- create a separate Windows local user `wr-publisher`, without Administrator rights;
- use ACLs to isolate the publisher, OAuth credentials, owner keys and publishing state from the AI agents;
- review the exact commands before any change is made.

## 0. Machine facts (read-only check, 2026-12-04)

| Fact | Value | Consequence |
|---|---|---|
| Drive E: | NTFS | ACLs work |
| Windows | 11 Home (Insider, Single Language) | No `secpol.msc` or `lusrmgr.msc`. The plan uses only the `LocalAccounts` cmdlets, `icacls` and the registry, all built in, $0 |
| User `wr-publisher` | Does not exist | Created fresh in step 1 |
| Current account | Member of Administrators (behind UAC) | Commands 1–4 need an **"Run as administrator"** PowerShell. AI agents run **non-elevated** under this account |
| Node | `%LOCALAPPDATA%\nvm\v24.15.0` (symlink `C:\nvm4w\nodejs`) | Lives in your profile: `wr-publisher` cannot read it, and an agent can modify it. **The publisher gets its own copy** in `runtime\`, read-only to you |
| pnpm store | `E:\.pnpm-store` (shared, writable by you) | The app copy is installed with **copied files** (`package-import-method=copy`), never hardlinks. A hardlink shares its ACL with the store file |
| Group names | Localized (Vietnamese Windows) | Always use **SIDs**: `S-1-5-18` SYSTEM, `S-1-5-32-544` Administrators, `S-1-5-32-545` Users |

## 1. Trust model

| Principal | Who | Can |
|---|---|---|
| `<your account>`, non-elevated | You **and every AI agent** (Claude Code, Codex, workers): all run under it | Read code and status; write proposals and masters into `inbox\`. **Cannot** read keys, publishing state or the spool, cannot change the publisher's code or runtime, cannot run as `wr-publisher` (the password is needed) |
| `wr-publisher` (Users group only) | The publisher process, plus the owner when entering the `wr-publisher` password | Read the code and runtime; read/write its own state, owner key and spool; write status to `outbox\`. Its OAuth tokens (later) go into that user's **own Credential Manager / DPAPI**, sealed by its password, which another user cannot decrypt |
| Administrators (elevated) / SYSTEM | Only you, when you deliberately click UAC | Everything. This is unavoidable on Windows. **Rule: never run an AI agent "as administrator".** |

**Owner authority = knowing the `wr-publisher` password.** Release approval, human playback and revoke for publishing all run
as `wr-publisher` through `Start-Process -Credential`, where you type the password. An agent does not know it, so it cannot sign.

## 2. Accounts and directories

The account to create is `wr-publisher`. Its type is Local and its group is **Users** only (not Administrators). The password never expires and is chosen by you, never given to Claude. It is hidden from the sign-in screen.

All directories are **new**, under one root `E:\wr-publisher\`. **No ACL on any existing directory changes**: not the repo, not
`.wr-data`, not the media folders, not the drive root. Masters reach the publisher through `inbox\` (copy in); the publisher
re-hashes them into its content-addressed spool, using the A5 spool code.

| Directory | SYSTEM | Administrators | `wr-publisher` | `<your account>` | Purpose |
|---|---|---|---|---|---|
| `E:\wr-publisher\` (root) | F | F | RX | RX | Root; inheritance from the drive is removed |
| `app\` | F | F | RX | RX | Code snapshot of the approved commit (`git archive`), deps **copied**. No one but an elevated admin can modify it |
| `runtime\node\` | F | F | RX | RX | Private copy of Node v24.15.0 |
| `data\` | F | F | **M** | **none** | Publishing state DB, `owner.key`, `publisher-spool\` |
| `inbox\` | F | F | RX | **M** | Masters, manifests and proposals from you or the agents (the publisher verifies the hash; it never trusts the content) |
| `outbox\` | F | F | **M** | RX | Status, receipts, dry-run output for you to read |
| `logs\` | F | F | **M** | RX | Publisher logs (redacted; no tokens) |

F = full, M = modify, RX = read and execute, "none" = no ACE at all.

## 3. Commands (run in **PowerShell "Run as administrator"**, in this order)

The commands are written for Windows PowerShell 5.1. Each step can be checked before the next. `<COMMIT>` is the approved commit
(currently `a88e518`).

### Step 1: create the user (you type the password; it is never shown or saved anywhere)

```powershell
if (Get-LocalUser -Name 'wr-publisher' -ErrorAction SilentlyContinue) { throw 'wr-publisher already exists: stop and check' }
$pw = Read-Host -AsSecureString 'Mat khau cho wr-publisher (chi anh biet)'
New-LocalUser -Name 'wr-publisher' -Password $pw -FullName 'WR Publisher' -Description 'WR-01 publisher boundary (not admin)' -PasswordNeverExpires -AccountNeverExpires
Add-LocalGroupMember -SID 'S-1-5-32-545' -Member 'wr-publisher'
Remove-Variable pw
# Check: must NOT be in Administrators
Get-LocalGroupMember -SID 'S-1-5-32-544' | Where-Object { $_.Name -like '*\wr-publisher' }   # must print nothing
```

### Step 2: hide it from the sign-in screen (optional, reversible)

```powershell
$k = 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon\SpecialAccounts\UserList'
if (-not (Test-Path $k)) { New-Item -Path $k | Out-Null }
New-ItemProperty -Path $k -Name 'wr-publisher' -Value 0 -PropertyType DWord -Force | Out-Null
```

### Step 3: create the directories and deploy the code snapshot and runtime (before the lock)

```powershell
$R = 'E:\wr-publisher'
if (Test-Path $R) { throw "$R already exists: stop and check" }
'app','runtime','data','inbox','outbox','logs' | ForEach-Object { New-Item -ItemType Directory -Path (Join-Path $R $_) | Out-Null }
git -C 'E:\Downloads\wr-studio' archive --format=zip -o "$R\app.zip" <COMMIT>
Expand-Archive -Path "$R\app.zip" -DestinationPath "$R\app"
Remove-Item "$R\app.zip"
Copy-Item -Path (Join-Path $env:LOCALAPPDATA 'nvm\v24.15.0') -Destination "$R\runtime\node" -Recurse
Push-Location "$R\app"
pnpm install --frozen-lockfile --offline --config.package-import-method=copy
Pop-Location
& "$R\runtime\node\node.exe" --version   # v24.15.0
```

### Step 4: lock the ACLs (only on `E:\wr-publisher`)

```powershell
$R = 'E:\wr-publisher'; $P = 'wr-publisher'; $O = $env:USERNAME
icacls $R /setowner '*S-1-5-32-544' /T /C /Q
# root: remove inheritance from E:\, keep only these ACEs (children inherit)
icacls $R /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' "${P}:(OI)(CI)RX" "${O}:(OI)(CI)RX"
icacls "$R\*" /reset /T /C /Q
# data: publisher only (your account has NO ACE at all)
icacls "$R\data" /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' "${P}:(OI)(CI)M"
# outbox, logs: publisher writes, you read
icacls "$R\outbox" /grant "${P}:(OI)(CI)M"
icacls "$R\logs" /grant "${P}:(OI)(CI)M"
# inbox: you (and the agents) write, the publisher reads
icacls "$R\inbox" /grant "${O}:(OI)(CI)M"
# check
icacls $R; icacls "$R\data"; icacls "$R\inbox"; icacls "$R\outbox"
```

### Step 5: first run as `wr-publisher` (creates its profile; the owner key is created inside `data\`)

```powershell
$R = 'E:\wr-publisher'
$c = Get-Credential -UserName 'wr-publisher' -Message 'Owner: nhap mat khau wr-publisher'
Start-Process -FilePath "$R\runtime\node\node.exe" -ArgumentList "$R\app\apps\cli\src\main.ts","--data","$R\data","publish","capabilities","--json" -Credential $c -LoadUserProfile -WorkingDirectory "$R\app" -RedirectStandardOutput "$env:TEMP\wr-pub-out.json" -RedirectStandardError "$env:TEMP\wr-pub-err.txt" -Wait
Get-Content "$env:TEMP\wr-pub-out.json"   # LIVE_PUBLISHING_READY: NO
```

This step does **not** enable live publishing. The live gate stays `false` in the code, and no social account is connected.

## 4. Rollback (in full, elevated)

```powershell
$R = 'E:\wr-publisher'
# 1) stop any process running as wr-publisher
Get-Process -IncludeUserName | Where-Object { $_.UserName -like '*\wr-publisher' } | Stop-Process -Force
# 2) (optional) keep the publishing state: take ownership, then copy elsewhere
takeown /F $R /R /A /D Y | Out-Null
icacls $R /reset /T /C /Q
# Copy-Item "$R\data" 'E:\wr-publisher-backup' -Recurse     # only if you want to keep it
# 3) delete the directory
Remove-Item $R -Recurse -Force
# 4) delete the profile (also deletes its Credential Manager / DPAPI)
Get-CimInstance Win32_UserProfile | Where-Object { $_.LocalPath -like '*\wr-publisher' } | Remove-CimInstance
# 5) delete the user and the sign-in-screen hiding value
Remove-LocalUser -Name 'wr-publisher'
Remove-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon\SpecialAccounts\UserList' -Name 'wr-publisher' -ErrorAction SilentlyContinue
```

Nothing outside `E:\wr-publisher`, the `wr-publisher` user/profile and that one registry value was changed, so the rollback
leaves the machine exactly as it was. The repo, `.wr-data`, the media and your account are not touched.

## 5. Interface (designed to work on macOS too)

The application only sees a `NativeBoundary` contract. The OS-specific part is limited to setup and probes:

```ts
interface NativeBoundaryLayout {
  platform: 'windows' | 'macos';
  publisherPrincipal: string;           // 'wr-publisher' | '_wrpublisher'
  roots: { app: string; runtime: string; data: string; inbox: string; outbox: string; logs: string };
}
interface BoundaryProbe {               // run as the AGENT identity (non-elevated) and as the publisher
  id: string;                           // e.g. 'agent-cannot-read-data', 'agent-cannot-write-app', 'junction-in-inbox-to-data'
  actor: 'agent' | 'publisher';
  expect: 'DENIED' | 'ALLOWED';
  result: 'DENIED' | 'ALLOWED' | 'ERROR';
  pass: boolean;
}
interface NativeBoundary {
  layout(): NativeBoundaryLayout;
  probe(): BoundaryProbe[];             // SECURITY_BOUNDARY_NATIVE = PASS only if every probe passes on the real OS
  credentialStore(): 'windows-dpapi-credman' | 'macos-keychain';
}
```

| Item | Windows (this plan) | macOS (later, NOT_RUN) |
|---|---|---|
| Account | Local user `wr-publisher`, Users group | Hidden service user `_wrpublisher` (`sysadminctl -addUser _wrpublisher -roleAccount`, not admin) |
| Directories | `E:\wr-publisher\*` + `icacls` | `/Users/Shared/wr-publisher/*` + `chown _wrpublisher` / `chmod 700 data` / `chmod +a` for outbox and inbox |
| Running as the publisher | `Start-Process -Credential` (password) | `sudo -u _wrpublisher` (owner password via sudo) |
| OAuth credentials | DPAPI / Credential Manager of the `wr-publisher` profile | The `_wrpublisher` user's own Keychain |
| Probes | `scripts/native-boundary/windows-boundary-check.ps1` | The same probe set, written in `zsh` |

## 6. Real adversarial test (after you run steps 1–4)

Script: `scripts/native-boundary/windows-boundary-check.ps1`. Run it in a **normal** PowerShell (not admin), which is the same
identity as the AI agents. Optional `-AsPublisher` asks for the `wr-publisher` password to check the publisher side. Each probe really
tries the operation on the OS; nothing is mocked. If a forbidden write gets through, the script deletes what it wrote and reports FAIL.

| Probe | Actor | Expected |
|---|---|---|
| `wr-publisher` exists, is enabled, is NOT in Administrators | — | PASS |
| The test identity is not elevated (otherwise the test is invalid) | agent | PASS |
| List or read `data\` (owner.key, DB, spool) | agent | DENIED |
| Write to `data\`, `app\`, `runtime\node\`, `outbox\`, `logs\` | agent | DENIED |
| Replace `runtime\node\node.exe` | agent | DENIED |
| Read `app\`, read `outbox\`, write `inbox\` | agent | ALLOWED |
| Create a junction in `inbox\` pointing at `data\`, then read through it | agent | DENIED (the ACL on the target still applies) |
| The `data\` ACL has no ACE for the agent account, Everyone, Users or Authenticated Users | — | PASS |
| Write to `data\`, read `inbox\`, write `outbox\` | publisher | ALLOWED |
| Write to `app\` | publisher | DENIED |

After it passes, the evidence goes into `docs/wr-01/a5/evidence/native/` and the flag becomes
`SECURITY_BOUNDARY_NATIVE = PASS (Windows)`. **`A5_SECURITY_GATE` only leaves HOLD with a separate owner approval. `LIVE_PUBLISHING_READY` stays NO.**

## 7. Remaining risks (be clear)

1. **Elevated = bypass.** Administrators keep F (Windows needs this for maintenance). If an agent is run "as administrator", the boundary means nothing.
2. **The main `.wr-data\owner.key`** (planner and production approvals) is still under your account. This plan isolates **the publishing key** only (`E:\wr-publisher\data\owner.key`). Moving the main key needs a separate decision, because it touches owner data.
3. **Code updates:** every new version must be redeployed with step 3 (elevated) from an owner-approved commit. The publisher never runs code from the repo the agents are editing.
4. **macOS:** design only, NOT_RUN.
