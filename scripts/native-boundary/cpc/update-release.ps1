# WR-01.A5.R1.CP-C S2/S7: safe publisher release update and rollback with a recovery journal.
# Native use: ONLY by the owner, in the H.0-hardened elevated cmd /d shell, after the hash of THIS file was checked
# against the approved value (same verifier pattern as A3/A4). It never touches data\, vault\, logs\, inbox\, outbox\.
# Fixture use (agent, NOT elevated): -Fixture with -FixtureOwnerSid = the agent SID; skips user/process/ACL steps.
#   -Mode Update   : stage + verify the new release, swap app/runtime (old kept as *.prev), grant P RX, rewrite record.
#   -Mode Rollback : swap *.prev back after verifying it against record.previousDigest.
#   -Mode Resume   : finish or undo an interrupted Update, or finish an interrupted Rollback, from update-journal.json
#                    (always ends on a verified release; idempotent: safe to run again after a crash inside Resume).
#   -Mode Retire   : A6 CR-A6-06: delete the kept previous release (app.prev/runtime.prev) before the next update, journaled:
#                    the live release must verify first; both *.prev move into .retired (so a half-deleted tree can never
#                    look like a rollback target), .retired is deleted, then the record drops previousDigest (kept as
#                    retiredPreviousDigest). A crash or a locked file at any point leaves the RETIRING journal; Update and
#                    Rollback refuse until -Mode Resume finishes the retire (the live release is never touched).
param(
  [Parameter(Mandatory)][string]$Root,
  [ValidateSet('Update','Rollback','Resume','Retire')][string]$Mode = 'Update',
  [string]$Rel = '',
  [string]$Digest = '',
  [switch]$DryRun,
  [switch]$Fixture,
  [string]$FixtureOwnerSid = '',
  [string]$FailAt = ''   # fixture only: inject a failure after the named step (rehearsal of partial/interrupted updates)
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2
function Fail([string]$m) { throw "UPDATE FAIL: $m" }
function Inject([string]$s) { if ($Fixture -and $FailAt -eq $s) { throw "INJECTED FAILURE AFTER $s" } }
$BA = 'S-1-5-32-544'
$JournalPath = Join-Path $Root 'update-journal.json'

function Test-Link([string]$p) { (Test-Path -LiteralPath $p) -and ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) }
function Assert-Owner([string]$p) {
  $o = (Get-Acl -LiteralPath $p).GetOwner([Security.Principal.SecurityIdentifier]).Value
  $want = if ($Fixture) { $FixtureOwnerSid } else { $BA }
  if ($o -ne $want) { Fail "unexpected owner on $p" }
}
function Get-Digest([string]$base) {
  if (@(Get-ChildItem -LiteralPath "$base\app","$base\runtime" -Recurse -Force -Attributes ReparsePoint -ErrorAction Stop).Count) { Fail "link inside $base" }
  $rows = Get-ChildItem -LiteralPath "$base\app","$base\runtime" -Recurse -File -Force | ForEach-Object { "{0}`t{1}`t{2}" -f $_.FullName.Substring($base.Length + 1).Replace('\','/'), $_.Length, (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
  $sorted = [string[]]$rows; [Array]::Sort($sorted, [StringComparer]::Ordinal)
  -join ([Security.Cryptography.SHA256]::Create().ComputeHash((New-Object Text.UTF8Encoding($false)).GetBytes(($sorted -join "`n") + "`n")) | ForEach-Object { $_.ToString('x2') })
}
function Get-Snapshot {   # names/sizes/times of the publisher's own state: must be identical before and after
  $ds = foreach ($d in 'data','vault','logs','inbox','outbox') { if (Test-Path -LiteralPath "$Root\$d") { Get-ChildItem -LiteralPath "$Root\$d" -Recurse -Force -Attributes !ReparsePoint | ForEach-Object { "{0}|{1}|{2}" -f $_.FullName, $(if ($_.PSIsContainer) { 'd' } else { $_.Length }), $_.LastWriteTimeUtc.Ticks } } }
  ($ds | Sort-Object) -join "`n"
}
function Save-Journal($o) { $t = "$JournalPath.tmp"; ($o | ConvertTo-Json -Compress) | Set-Content -LiteralPath $t -Encoding UTF8; Move-Item -LiteralPath $t -Destination $JournalPath -Force }
# the replaced file is a NEW file: re-grant wr-publisher read (A3 2.7 granted it on the original), or every publisher
# start fails reading the record. No publisher process runs during an update (checked above).
function Save-Record($rec) {
  $f = Join-Path $Root 'deploy-record.json'; $t = "$f.tmp"
  ($rec | ConvertTo-Json -Compress) | Set-Content -LiteralPath $t -Encoding UTF8; Move-Item -LiteralPath $t -Destination $f -Force
  if (-not $Fixture) { icacls.exe $f /grant "*$($rec.pubSid):(R)" | Out-Null; if ($LASTEXITCODE) { Fail "icacls deploy-record $LASTEXITCODE" } }
}
# A6 S0 (S7 review P2): rmdir's own stderr is discarded INSIDE cmd (2>nul) and the call runs under Continue, so a locked
# item can never surface as a PowerShell NativeCommandError under Stop; the Test-Path after it is the only verdict.
function Remove-Tree([string]$p) {
  if (-not (Test-Path -LiteralPath $p)) { return }
  $old = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { cmd.exe /d /c "rmdir /s /q `"$p`" 2>nul" | Out-Null } finally { $ErrorActionPreference = $old }
  if (Test-Path -LiteralPath $p) { Fail "could not remove $p (locked or admin-locked item); stop and inspect" }
}
# A6 S0 (S7 review P2): a failed staging leaves nothing behind (no .staging, no STAGING journal), so the next approved
# update can run; nothing outside .staging was touched yet at this point.
function Stop-Staging([string]$m) { Remove-Tree "$Root\.staging"; if (Test-Path -LiteralPath $JournalPath) { Remove-Item -LiteralPath $JournalPath -Force }; Fail $m }
function Move-Checked([string]$a, [string]$b) { if (Test-Link $a) { Fail "link at $a" }; [IO.Directory]::Move($a, $b) }
# Idempotent restore (review P2-5/P2-6): for each part whose <part>.prev exists, the part in place (if any) is set aside
# as <part>.failed, then <part>.prev is moved back. The FILESYSTEM, not a step counter, is the source of truth, so a
# crash anywhere (also inside this function, or between a move and a journal write) is finished by running it again.
function Restore-Prev {
  foreach ($d in 'app','runtime') {
    $p = "$Root\$d.prev"; $c = "$Root\$d"; $f = "$Root\$d.failed"
    if (-not (Test-Path -LiteralPath $p)) { continue }
    if (Test-Link $p) { Fail "link at $p" }
    if (Test-Path -LiteralPath $c) { Remove-Tree $f; Move-Checked $c $f }
    Move-Checked $p $c
    Inject "restore-$d"
  }
}
function Clear-Failed { foreach ($d in 'app','runtime') { Remove-Tree "$Root\$d.failed" } }
# P read+execute on the live release; re-applied on every forward completion, including Resume (review P3-2)
function Grant-Pub { if (-not $Fixture) { foreach ($d in 'app','runtime') { icacls.exe "$Root\$d" /grant "*$($rec.pubSid):(OI)(CI)(RX)" | Out-Null; if ($LASTEXITCODE) { Fail "icacls $d $LASTEXITCODE" } } } }
function Complete-RetireRecord {
  if ($rec.PSObject.Properties['previousDigest']) {
    $rec | Add-Member -NotePropertyName retiredPreviousDigest -NotePropertyValue ([string]$rec.previousDigest) -Force
    $rec.PSObject.Properties.Remove('previousDigest'); Save-Record $rec
  }
}
# moves every remaining *.prev into .retired, then deletes .retired; never touches app/runtime
function Invoke-RetireMoves([int]$step) {
  if (-not (Test-Path -LiteralPath "$Root\.retired")) { New-Item -ItemType Directory -Path "$Root\.retired" | Out-Null }
  elseif (Test-Link "$Root\.retired") { Fail "link at $Root\.retired" }
  foreach ($d in 'app','runtime') {
    if (-not (Test-Path -LiteralPath "$Root\$d.prev")) { continue }
    if (Test-Path -LiteralPath "$Root\.retired\$d") { Fail "both $d.prev and .retired\$d exist: stop and inspect" }
    try { Move-Checked "$Root\$d.prev" "$Root\.retired\$d" } catch { Fail "could not move $d.prev into .retired (locked item?): journal kept, close it and run -Mode Resume. $($_.Exception.Message)" }
    $step++; Save-Journal @{ state = 'RETIRING'; step = $step; from = [string]$rec.digest; to = [string]$rec.digest }
    Inject "retire-$d"
  }
  Inject 'retire-moved'
  Remove-Tree "$Root\.retired"
}
function Set-RecordDigest([string]$to, [string]$from) { $rec | Add-Member -NotePropertyName previousDigest -NotePropertyValue $from -Force; $rec.digest = $to; Save-Record $rec }

# ---------- common guards ----------
if (-not $Fixture) {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  if (-not (New-Object Security.Principal.WindowsPrincipal($id)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Fail 'not elevated' }
  if ($FailAt) { Fail '-FailAt is fixture-only' }
} elseif ($FixtureOwnerSid -notmatch '^S-1-5-21-[0-9-]+$') { Fail 'fixture owner sid' }
if (Test-Link $Root) { Fail 'root is a link' }
Assert-Owner $Root
foreach ($p in "$Root\deploy-record.json") { if (Test-Link $p) { Fail "link: $p" }; Assert-Owner $p }
$rec = Get-Content -Raw -LiteralPath "$Root\deploy-record.json" | ConvertFrom-Json
if (-not $Fixture) {
  if ((Microsoft.PowerShell.LocalAccounts\Get-LocalUser -Name 'wr-publisher').SID.Value -ne $rec.pubSid) { Fail 'wr-publisher SID changed' }
  if (@(Get-Process -IncludeUserName | Where-Object UserName -like '*\wr-publisher').Count) { Fail 'publisher processes are running: stop them first (R.1)' }
}
$snap0 = Get-Snapshot

# ---------- Resume: always end on one verified release ----------
if ($Mode -eq 'Resume') {
  if (-not (Test-Path -LiteralPath $JournalPath)) { 'RESUME nothing to do'; return }
  $jr = Get-Content -Raw -LiteralPath $JournalPath | ConvertFrom-Json
  "RESUME journal state=$($jr.state) step=$($jr.step)"
  if ($DryRun) { return }
  if ($jr.state -eq 'STAGING') { Remove-Tree "$Root\.staging" }
  elseif ($jr.state -eq 'SWAPPING') {
    # undo whatever part of the swap happened (step counter only informative): put every *.prev back
    Restore-Prev
    Remove-Tree "$Root\.staging"
  } elseif ($jr.state -eq 'SWAPPED') {
    # swap finished but grants/record not: complete forward only if the new release verifies, else undo
    if ((Get-Digest $Root) -eq $jr.to) { Grant-Pub; Set-RecordDigest $jr.to $jr.from }
    else { Restore-Prev }
  } elseif ($jr.state -eq 'RETIRING') {
    # finish the retire forward, but only while the live release still verifies (it is the only release left)
    if ((Get-Digest $Root) -ne $jr.to) { Fail 'live release does not verify: retire NOT finished, *.prev and .retired kept; stop and inspect' }
    Invoke-RetireMoves ([int]$jr.step)
    Complete-RetireRecord
  } elseif ($jr.state -eq 'ROLLBACK') {
    # finish an interrupted rollback forward; the record moves only after the restored release verifies
    Restore-Prev
    if ((Get-Digest $Root) -eq $jr.to) { Set-RecordDigest $jr.to $jr.from }
  } else { Fail "unknown journal state $($jr.state)" }
  $got = Get-Digest $Root
  $cur = (Get-Content -Raw -LiteralPath "$Root\deploy-record.json" | ConvertFrom-Json).digest
  if ($got -ne $cur -and $jr.state -eq 'ROLLBACK') {
    # the restored previous release does not verify: undo the rollback, i.e. put the set-aside current release
    # (*.failed, the one the record still names) back in place and the unverified one back to *.prev (re-review P1)
    foreach ($d in 'app','runtime') {
      if (Test-Path -LiteralPath "$Root\$d.failed") {
        if (Test-Path -LiteralPath "$Root\$d.prev") { Fail "both $d.prev and $d.failed exist: stop and inspect" }
        if (Test-Path -LiteralPath "$Root\$d") { Move-Checked "$Root\$d" "$Root\$d.prev" }
        Move-Checked "$Root\$d.failed" "$Root\$d"
      }
    }
    $got = Get-Digest $Root
    if ($got -eq $cur) { 'RESUME rollback reverted: the previous release did not verify; the current release is unchanged' }
  }
  # *.failed is deleted ONLY once the live release matches the record: never delete the last verified release
  if ($got -ne $cur) { Fail "after resume the release does not match the record ($got); journal and *.failed kept: stop and inspect" }
  Clear-Failed
  Remove-Item -LiteralPath $JournalPath -Force
  if ((Get-Snapshot) -ne $snap0) { Fail 'publisher state changed during resume' }
  "RESUME OK digest=$got"; return
}
if (Test-Path -LiteralPath $JournalPath) { Fail 'update-journal.json exists: run -Mode Resume first' }

# ---------- Retire (CR-A6-06) ----------
if ($Mode -eq 'Retire') {
  if (Test-Path -LiteralPath "$Root\.retired") { Fail '.retired exists without a journal: stop and inspect' }
  $parts = @('app','runtime' | Where-Object { Test-Path -LiteralPath "$Root\$_.prev" })
  if (-not $parts.Count) { 'RETIRE nothing to do'; return }
  foreach ($d in $parts) { if (Test-Link "$Root\$d.prev") { Fail "link at $Root\$d.prev" }; Assert-Owner "$Root\$d.prev" }
  if ((Get-Digest $Root) -ne $rec.digest) { Fail 'installed release does not match the record: retire refused (the kept previous release may be the only good one)' }
  "PLAN retire previous release $($rec.previousDigest) ($($parts -join ', ')); live $($rec.digest) verified"
  if ($DryRun) { return }
  Save-Journal @{ state = 'RETIRING'; step = 0; from = [string]$rec.digest; to = [string]$rec.digest }
  Invoke-RetireMoves 0
  Complete-RetireRecord
  if ((Get-Digest $Root) -ne $rec.digest) { Fail 'live release changed during retire: journal kept; stop and inspect' }
  Remove-Item -LiteralPath $JournalPath -Force
  if ((Get-Snapshot) -ne $snap0) { Fail 'publisher state changed during retire' }
  "RETIRE OK digest=$($rec.digest) (rollback no longer available)"; return
}

# ---------- Rollback ----------
if ($Mode -eq 'Rollback') {
  foreach ($p in "$Root\app.prev","$Root\runtime.prev") { if (-not (Test-Path -LiteralPath $p) -or (Test-Link $p)) { Fail "missing or link: $p" }; Assert-Owner $p }
  if (-not $rec.previousDigest) { Fail 'record has no previousDigest' }
  $tmpRoot = "$Root\.rbcheck"; if (Test-Path -LiteralPath $tmpRoot) { Fail '.rbcheck exists' }
  New-Item -ItemType Directory -Path $tmpRoot | Out-Null
  try { Move-Checked "$Root\app.prev" "$tmpRoot\app"; Move-Checked "$Root\runtime.prev" "$tmpRoot\runtime"; $pd = Get-Digest $tmpRoot }
  finally { if (Test-Path -LiteralPath "$tmpRoot\app") { Move-Checked "$tmpRoot\app" "$Root\app.prev" }; if (Test-Path -LiteralPath "$tmpRoot\runtime") { Move-Checked "$tmpRoot\runtime" "$Root\runtime.prev" }; Remove-Tree $tmpRoot }
  if ($pd -ne $rec.previousDigest) { Fail "previous release does not verify ($pd)" }
  "PLAN rollback $($rec.digest) -> $($rec.previousDigest)"
  if ($DryRun) { return }
  # journaled like Update (review P2-6): a crash at any point is finished by -Mode Resume
  $from = [string]$rec.digest; $to = [string]$rec.previousDigest
  Save-Journal @{ state = 'ROLLBACK'; step = 0; from = $from; to = $to }
  Restore-Prev
  if ((Get-Digest $Root) -ne $to) { Fail 'rolled-back release does not verify: stop; the journal is kept, inspect before -Mode Resume' }
  Set-RecordDigest $to $from   # only after verification
  Remove-Item -LiteralPath $JournalPath -Force
  Clear-Failed
  if ((Get-Snapshot) -ne $snap0) { Fail 'publisher state changed during rollback' }
  "ROLLBACK OK digest=$to"; return
}

# ---------- Update ----------
if ($Digest -notmatch '^[0-9a-f]{64}$') { Fail 'digest format' }
if ($Digest -eq $rec.digest) { Fail 'same digest: nothing to update' }
if (-not (Test-Path -LiteralPath $Rel) -or (Test-Link $Rel)) { Fail 'release dir missing or a link' }
# a release must contain no reparse point at all (Stage 1 materializes links); refuse before copying anything
if (@(Get-ChildItem -LiteralPath $Rel -Recurse -Force -Attributes ReparsePoint -ErrorAction Stop).Count) { Fail 'link inside the release: refuse' }
foreach ($p in "$Root\.staging","$Root\.retired") { if (Test-Path -LiteralPath $p) { Fail "$p exists: stop and inspect" } }
foreach ($p in "$Root\app.prev","$Root\runtime.prev") { if (Test-Path -LiteralPath $p) { Fail "$p exists: run -Mode Retire first" } }
if ((Get-Digest $Root) -ne $rec.digest) { Fail 'installed release does not match the record: investigate before updating' }
"PLAN update $($rec.digest) -> $Digest"
if ($DryRun) { return }
Save-Journal @{ state = 'STAGING'; step = 0; from = $rec.digest; to = $Digest }
New-Item -ItemType Directory -Path "$Root\.staging" | Out-Null
foreach ($d in 'app','runtime') {
  # A6 S0 (S7 review P2): $Rel is agent-writable; re-check the source root right before copying (robocopy follows a
  # junction at the SOURCE ROOT even with /XJ). The staged digest below is still the authority over the bytes.
  if (-not (Test-Path -LiteralPath "$Rel\$d" -PathType Container) -or (Test-Link "$Rel\$d") -or (Test-Link $Rel)) { Stop-Staging "release $d missing or a link at copy time" }
  robocopy.exe "$Rel\$d" "$Root\.staging\$d" /E /XJ /COPY:DT /DCOPY:T /R:0 /W:0 /NP /NFL /NDL /NJH /NJS | Out-Null
  if ($LASTEXITCODE -ge 8) { Stop-Staging "robocopy $d exit $LASTEXITCODE" }
}
Inject 'stage'
$sd = try { Get-Digest "$Root\.staging" } catch { Stop-Staging "staged copy unreadable: $($_.Exception.Message)" }
if ($sd -ne $Digest) { Stop-Staging 'staged bytes do not match the approved digest' }
Save-Journal @{ state = 'SWAPPING'; step = 0; from = $rec.digest; to = $Digest }
$steps = @(@("$Root\app","$Root\app.prev"), @("$Root\runtime","$Root\runtime.prev"), @("$Root\.staging\app","$Root\app"), @("$Root\.staging\runtime","$Root\runtime"))
for ($i = 0; $i -lt 4; $i++) {
  try { Move-Checked $steps[$i][0] $steps[$i][1] } catch { "swap step $($i+1) failed: $($_.Exception.Message)"; & $PSCommandPath -Root $Root -Mode Resume -Fixture:$Fixture -FixtureOwnerSid $FixtureOwnerSid; Fail "update aborted at swap step $($i+1); previous release restored" }
  Save-Journal @{ state = 'SWAPPING'; step = $i + 1; from = $rec.digest; to = $Digest }
  Inject "swap$($i+1)"
}
Remove-Tree "$Root\.staging"
Save-Journal @{ state = 'SWAPPED'; step = 4; from = $rec.digest; to = $Digest }
Inject 'swapped'
Grant-Pub
if ((Get-Digest $Root) -ne $Digest) { Fail 'deployed release does not verify' }
Set-RecordDigest $Digest ([string]$rec.digest)
Remove-Item -LiteralPath $JournalPath -Force
if ((Get-Snapshot) -ne $snap0) { Fail 'publisher state changed during update' }
"UPDATE OK digest=$Digest (previous kept as app.prev/runtime.prev)"
