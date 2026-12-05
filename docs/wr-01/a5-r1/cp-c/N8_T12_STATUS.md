# CP-C S1: N8 and T12 status and proposals

**N8 = OPEN, waiting for owner approval of N8.1. T12 = OPEN, waiting for an owner decision on option A, B or C.** Both stay blockers before real OAuth (checkpoint D). Nothing on Windows was changed.

## N8: module resolution

### Findings (read-only, 2026-12-05)

| Path Node can load from | Who can write it | Result |
|---|---|---|
| `E:\wr-publisher\app\**\node_modules`, `app\node_modules` | Administrators only (sealed, digest-checked) | trusted |
| `E:\wr-publisher\node_modules` | Administrators only (the agent has no access to the root) | trusted (absent) |
| **`E:\node_modules`** | **anyone authenticated** (`E:\` grants Authenticated Users Modify, inherited) | **untrusted, absent: the agent can create it at any time** |
| `Module.globalPaths`: `%USERPROFILE%\.node_modules`, `.node_libraries`, `<node>\..\lib\node` | the launch clears the environment, so there is no `USERPROFILE`/`HOME`; `<node>` is `runtime\node` (admin-only) | trusted |
| `NODE_PATH`, `NODE_OPTIONS` (`--require`/`--import`/`--loader`) | the launch passes only `SystemRoot`, `PATH`, `TEMP`, `TMP` | refused by the startup check (`ENV_NOT_ALLOWED`) |
| Current working directory | `app\` (admin-only) | trusted |
| `E:\package.json` (package scope) | anyone | not consulted for files under `app\`: the nearest `package.json` is `app\package.json` (sealed) |
| Junctions, symlinks, hard links in the release | Stage 1 materializes links; 2.3 refuses reparse points; the startup digest walk refuses links | trusted |
| Native addons (`.node`) | the release has none (0 packages with `requiresBuild`) | the resolve guard refuses any `.node` |
| Dynamic imports | only fixed specifiers in code. Inbox requests are data only, and the kind→schema map is frozen | no request-controlled loading |

The risk is real. The fixture test without the guard loads a planted `node_modules\evil` from an ancestor folder and a module from `NODE_PATH` (`cpc-security.test.ts`, C03).

### Implemented (FIXTURE_VERIFIED)

1. **Resolve guard** (`packages/publishing/src/a5/native/resolve-guard.ts`). `apps/cli/src/publisher-entry.ts` installs it before any workspace import, and the executor worker installs it too. Every ESM import and CJS require is refused unless it is a `node:` builtin or a non-`.node` file inside `app\`. The test refuses six vectors: ancestor ESM, ancestor CJS, `NODE_PATH`, an absolute path outside, an addon, and a `data:` URL. This is defense in depth only: code already inside the app could still call `process.dlopen` or spawn.
   - The guard also maps each exact `@wr/<name>` to the sealed source `app\packages|apps\<name>\src\index.ts` and refuses unknown names. Reason (review P1-1): Node refuses type stripping under `node_modules`, so the materialized copies under `app\node_modules\@wr\*` could not load. A planted `node_modules\@wr\x` is never consulted.
2. **Fail-closed startup check** (`startup.ts`, `n8Problems`). Every ancestor `node_modules` of the root must be:
   - present;
   - not a link;
   - owned by Administrators or SYSTEM;
   - protected (no inheritance);
   - free of any write-capable ACE for anyone else and of any ACE for the agent SID;
   - empty.

   If not, publishing is DISABLED. An absent `E:\node_modules` is itself a problem (`N8_PLACEHOLDER_MISSING`), because the agent could create it at any moment.
3. The entry refuses to run from anywhere but `<Root>\app` (`ENTRY_NOT_IN_SEALED_APP`; checked natively from the repository).

### N8.1: proposed OS change (owner, H.0-hardened elevated `cmd /d` shell; needs exact approval)

This creates one new empty folder. No existing ACL is modified.

```powershell
. {
$p = 'E:\node_modules'
if (Test-Path -LiteralPath $p) { throw "$p already exists: stop and investigate; do not modify it" }
$ds = New-Object Security.AccessControl.DirectorySecurity
$ds.SetSecurityDescriptorSddlForm('O:BAG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;AU)')
[IO.Directory]::CreateDirectory($p, $ds) | Out-Null
# CreateDirectory returns an EXISTING folder silently, so verify that this process created it (agent race)
$it = Get-Item -LiteralPath $p -Force; $a = Get-Acl -LiteralPath $p
if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'link' }
if ($a.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne 'S-1-5-32-544') { throw 'owner is not Administrators: someone else created it; stop' }
if (-not $a.AreAccessRulesProtected) { throw 'DACL not protected' }
if (@(Get-ChildItem -LiteralPath $p -Force).Count) { throw 'not empty' }
"N8.1 OK $($a.Sddl)"
}
```

- **Expected output:** `N8.1 OK O:BAG:SYD:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;AU)`. Windows may expand the ACEs or reorder them, but the meaning must stay the same.
- **Then, agent side** (normal shell): `powershell -NoProfile -ExecutionPolicy Bypass -File E:\Downloads\wr-studio\scripts\native-boundary\cpc\n8-probe-agent.ps1`. Expected: `N8 PROBE PASS (10/10)`. It tries to create inside, rename, delete, write the DACL and take ownership; every attempt must be DENIED.
- **Then, publisher side:** after the release update (S7), the `status` command run as wr-publisher must show no `N8_` problem.
- **Rollback:** in the elevated shell, `cmd /d /c rmdir E:\node_modules`. This removes only the empty folder.
- **Why Authenticated Users get read-only:** wr-publisher must be able to read the DACL (`READ_CONTROL`) for the startup check. Read access to an empty, non-writable folder gives nothing.
- **E:\ itself is not changed.** The agent cannot delete or rename the placeholder: it has no `DELETE` on it and no `FILE_DELETE_CHILD` on `E:\` (CP-A finding).

## T12: administrator isolation

### Current state

| Account | Role | Problem |
|---|---|---|
| Owner's Windows account (= the agent's account; Claude Code runs as it) | member of Administrators behind UAC, medium integrity | every elevated shell the owner opens runs **as the same user**: same HKCU, profile, modules and PATH. H.0 closes the known vectors (PSReadLine, profile, AutoRun, PSModulePath), but not every HKCU-based hijack (per-user COM, console settings). UAC is not a security boundary for same-user admins (known auto-elevation bypasses) |
| `wr-publisher` | standard user | OK (CP-A) |

**Creating `wr-admin` alone does not resolve T12.** While the agent's account remains an administrator, code running as the agent can try UAC bypasses or trigger a consent prompt the owner might accept. T12 is resolved only when the account the agent runs under is **not** an administrator.

### Options (owner decision; each needs its own exact approval before anything runs)

| Option | What changes | T12 result | Note |
|---|---|---|---|
| **A** | Create `wr-admin` (local admin, password typed by the owner only). Use it for every elevated step, then **remove the owner/agent account from Administrators**. UAC then asks for wr-admin credentials on the secure desktop | **Resolved** within the threat model | Conflicts with C5 ("do not demote the current account"), so the owner would have to revise C5 |
| **B** | Create `wr-admin` and use it for elevated steps (separate HKCU/profile). The agent account stays an admin | **Partial: stays OPEN** (UAC bypass and consent-prompt residual) | Complies with C5 |
| **C** (recommended) | Keep the owner account as it is. Create a **standard** user `wr-agent` and run Claude Code/MCP only under it. Re-target the CP-A grants from the owner SID to the `wr-agent` SID | **Resolved**: the agent identity has no admin path | Complies with C5. More work: repository and tool ownership for `wr-agent`, and a CP-A ACL re-grant (separate proposal and redeploy probes) |

### Option A/B commands (owner, elevated shell; for review only, not approved)

```powershell
# A/B.1 create wr-admin (the password is typed into this elevated window only; never in chat or a file)
$pw = Read-Host -AsSecureString 'new wr-admin password'
Microsoft.PowerShell.LocalAccounts\New-LocalUser -Name 'wr-admin' -Password $pw -Description 'WR admin (owner only)' -AccountNeverExpires
Microsoft.PowerShell.LocalAccounts\Add-LocalGroupMember -SID 'S-1-5-32-544' -Member 'wr-admin'
Remove-Variable pw
```

```powershell
# A/B.2 verify BEFORE any demotion: sign in once as wr-admin (creates its profile), open an elevated PowerShell AS wr-admin, run:
whoami /groups | findstr /c:"S-1-5-32-544" /c:"S-1-16-12288"
# expected: the Administrators line shows "Enabled group" and the High Mandatory Level line is present
```

```powershell
# A.3 (option A only, from the wr-admin elevated session, after A/B.2 passed): demote the owner/agent account
Microsoft.PowerShell.LocalAccounts\Remove-LocalGroupMember -SID 'S-1-5-32-544' -Member '<owner account name>'
```

- **Recovery and rollback:**
  - A.3 rollback: from wr-admin, `Add-LocalGroupMember -SID 'S-1-5-32-544' -Member '<owner account name>'`.
  - A/B.1 rollback: from the owner account, `Remove-LocalUser -Name wr-admin`, then remove its profile.
- **Never** run A.3 before A/B.2 proves wr-admin can elevate, or no usable administrator remains.
- **The agent never sees credentials.** The password is typed only into the elevated window or the UAC secure desktop. The agent's medium-integrity processes cannot read either.
- **Trusted deployment process after T12:**
  - Every H.0/A3/A4/§5/§6/S7 block runs in a wr-admin elevated session (option A/B) or the owner session (option C).
  - It never runs from an agent shell.
  - Scripts are verified by SHA-256 before running (unchanged A3/A4 pattern).

**T12 stays OPEN** until the chosen option is applied and verified natively. That means: the agent identity is not in Administrators (`whoami /groups` run by the agent shows no enabled `S-1-5-32-544`), and the elevated sessions run under an identity whose profile the agent cannot write.
