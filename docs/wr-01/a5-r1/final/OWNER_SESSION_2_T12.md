# A5.FINAL: owner session 2 (T12 option A: verify wr-admin, then demote the owner account)

Decision recorded: owner chose option A and revised C5 (exact words in `A5_FINAL_LEDGER.md`). Profile, files, repos, tools and other accounts are not changed. Only membership of the owner/agent account in Administrators changes.

## 1. A2: prove wr-admin works (read-only)

1. Start → your account picture → **Switch user** → sign in as `wr-admin` (first sign-in creates its profile, about 1–2 minutes).
2. In wr-admin's session: Win+R → `C:\Windows\System32\cmd.exe /d` → **Ctrl+Shift+Enter** → Yes. Paste the same cmd block as session 1 step 3 (`set` lines, then powershell.exe).
3. Run:

```powershell
$b=[IO.File]::ReadAllBytes('E:\Downloads\wr-studio\docs\wr-01\a5-r1\final\T12_A2_VERIFY.ps1.txt'); $h=-join([Security.Cryptography.SHA256]::Create().ComputeHash($b)|ForEach-Object{$_.ToString('x2')}); "a2=$h"; if ($h -eq 'ec52e698f2fd350d32776582b065dd104cc49062eea0d7ca69d3dafce59d657e') { . ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b))) } else { 'HASH MISMATCH - DUNG LAI' }
```

Expected: `T12.A2 OK …`. Anything else: stop here; nothing has changed, the owner account is still an administrator.

## 2. A3: remove the owner account from Administrators (same wr-admin window, only after A2 OK)

```powershell
$b=[IO.File]::ReadAllBytes('E:\Downloads\wr-studio\docs\wr-01\a5-r1\final\T12_A3_DEMOTE.ps1.txt'); $h=-join([Security.Cryptography.SHA256]::Create().ComputeHash($b)|ForEach-Object{$_.ToString('x2')}); "a3=$h"; if ($h -eq 'ed1c75d2adfb2c42aef38baec058d21485c644ad45986c302d4da15d70fb251f') { . ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b))) } else { 'HASH MISMATCH - DUNG LAI' }
```

It prints the target account name and asks you to type it exactly. Expected: `T12.A3 OK <name> is no longer an administrator; wr-admin still is.`

## 3. Finish

1. Sign out of wr-admin. Sign in to your own account (sign out and in again, so the new token applies).
2. Reopen Claude and write `XONG PHIÊN 2`. The agent then checks natively that its identity has no enabled Administrators group (T12 closure).

## Rollback (any time, from a wr-admin elevated window with the same cmd block)

```powershell
$b=[IO.File]::ReadAllBytes('E:\Downloads\wr-studio\docs\wr-01\a5-r1\final\T12_A3_ROLLBACK.ps1.txt'); $h=-join([Security.Cryptography.SHA256]::Create().ComputeHash($b)|ForEach-Object{$_.ToString('x2')}); "rb=$h"; if ($h -eq '059399a986a0398440f64dc2f56f71f7a295768d86957a3b87b9d0454b103320') { . ([scriptblock]::Create([Text.Encoding]::UTF8.GetString($b))) } else { 'HASH MISMATCH - DUNG LAI' }
```

Expected: `T12 ROLLBACK OK <name> is an administrator again.` Then sign out and in. To also remove wr-admin afterwards (from your own account, elevated): `Microsoft.PowerShell.LocalAccounts\Remove-LocalUser -Name wr-admin`, then delete its profile in Settings → Accounts → Other users.

## After T12: how to open an elevated window

Win+R → `C:\Windows\System32\cmd.exe /d` → Ctrl+Shift+Enter → UAC asks for the **wr-admin** password → paste the same `set` block. Every later owner block (S7 updates, rollback) runs this way.

Day-to-day effects: installers and admin tools ask for the wr-admin password. `nvm use` (nvm-windows switches a symlink under C:\nvm4w) needs an elevated window. Everything else (Claude, LumReels, repos, Python venvs, Git) works as before.
