<#
  WR-01.A5.R1 Stage 1 (NON-ELEVATED). Builds a sealed, link-free publisher release from ONE git commit and prints its
  manifest digest. See docs/wr-01/a5-r1/NATIVE_BOUNDARY_PROPOSAL_R1.md section 3. Changes nothing outside -Out.

    powershell -NoProfile -ExecutionPolicy Bypass -File scripts\native-boundary\r1\build-release.ps1 -Commit <40-hex> [-Out <dir>]

  Refuses to run elevated (CR-A5-01). Verifies node.exe against the official SHASUMS256 line and its Authenticode
  signature (CR-A5-02). Installs production dependencies OFFLINE from the frozen lockfile with lifecycle scripts
  disabled and files COPIED (no store hardlinks), then replaces every remaining link with a real copy and fails if any
  reparse point is left. Every native exit code is checked (CR-A5-04). Output: <Out>\<commit>\{app,runtime}, manifest.tsv,
  release-digest.txt. The owner compares the printed digest before Stage 2.

  Residual risk (documented, accepted for R1): Stage 1 runs as the agent user, so the agent could tamper with the build
  before the digest is printed. The owner mitigates by building twice on the same commit (digests must match) and by
  Stage 2 re-hashing the staged copy; a compromised agent that controls both builds is NOT detected by this script.
#>
param(
  [Parameter(Mandatory = $true)][ValidatePattern('^[0-9a-f]{40}$')][string]$Commit,
  [string]$Out = ''
)
$ErrorActionPreference = 'Stop'
if (-not $Out) { $Out = Join-Path (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path '.tmp\wr-release' }  # not a param default: $PSScriptRoot is empty there in PS 5.1 -File
Set-StrictMode -Version 3
if (-not [IO.Path]::IsPathRooted($Out)) { $Out = Join-Path (Get-Location).Path $Out }
$Out = [IO.Path]::GetFullPath($Out)
# Official https://nodejs.org/dist/v24.15.0/SHASUMS256.txt line for win-x64/node.exe (read 2026-12-04).
$NodeVersion = 'v24.15.0'
$NodeSha256 = '3331e1ffe19874215472217c5e94f5a0c6d8e18c4ac7111d3937aa0ad5e9b4a5'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path

function Fail([string]$m) { Write-Host "STAGE1 FAIL: $m"; exit 1 }
function Run([string]$exe, [string[]]$a) {
  & $exe @a
  if ($LASTEXITCODE -ne 0) { Fail "$([IO.Path]::GetFileName($exe)) exited $LASTEXITCODE" }
}

# 1.0 identity: never elevated
$me = [Security.Principal.WindowsIdentity]::GetCurrent()
if ((New-Object Security.Principal.WindowsPrincipal($me)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Fail 'elevated session: Stage 1 must run as the normal (agent) user' }
Write-Host "agent user SID (type this into Stage 2): $($me.User.Value)"

# 1.1 Node provenance
$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$nodeReal = [string]((Get-Item -LiteralPath $node).Target | Select-Object -First 1)
if (-not $nodeReal) { $nodeReal = $node }
if ((& $nodeReal -v) -ne $NodeVersion) { Fail "node version is not $NodeVersion" }
$h = (Get-FileHash -LiteralPath $nodeReal -Algorithm SHA256).Hash.ToLowerInvariant()
if ($h -ne $NodeSha256) { Fail "node.exe sha256 $h does not match the official SHASUMS256 entry" }
$sig = Get-AuthenticodeSignature -LiteralPath $nodeReal
if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'O=OpenJS Foundation') { Fail "node.exe signature is not a valid OpenJS Foundation signature ($($sig.Status))" }
Write-Host "node.exe OK: $h (Authenticode Valid, OpenJS Foundation)"

# 1.2 sanitized environment for every child process (CR-A5-01)
foreach ($v in @('NODE_OPTIONS', 'NODE_PATH', 'NODE_EXTRA_CA_CERTS', 'NODE_TLS_REJECT_UNAUTHORIZED', 'NODE_REPL_EXTERNAL_MODULE', 'NODE_V8_COVERAGE', 'npm_config_ignore_scripts', 'PNPM_HOME', 'COREPACK_ENABLE_STRICT')) { Remove-Item "Env:$v" -ErrorAction SilentlyContinue }
Get-ChildItem Env: | Where-Object { $_.Name -like 'npm_config_*' -or $_.Name -like 'PNPM_*' } | ForEach-Object { Remove-Item "Env:$($_.Name)" }
$git = (Get-Command git.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $git) { Fail 'git.exe not found' }
$pnpm = (Get-Command pnpm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (-not $pnpm) { Fail 'pnpm.cmd not found' }
$env:PATH = "$([IO.Path]::GetDirectoryName($nodeReal));$([IO.Path]::GetDirectoryName($pnpm));$env:SystemRoot\System32;$env:SystemRoot"

# 1.3 fresh output directory, not a link
$dst = Join-Path $Out $Commit
if (Test-Path -LiteralPath $dst) { Fail "$dst exists: refuse to reuse a previous build" }
New-Item -ItemType Directory -Force -Path $Out | Out-Null
foreach ($p in @($Out, $dst)) { if ((Test-Path -LiteralPath $p) -and ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { Fail "$p is a reparse point" } }
$app = Join-Path $dst 'app'
New-Item -ItemType Directory -Path $app | Out-Null

# 1.4 exact commit content (no working-tree files)
$tar = Join-Path $dst 'src.tar'
Run $git @('-C', $Repo, 'archive', '--format=tar', '-o', $tar, $Commit)
Run "$env:SystemRoot\System32\tar.exe" @('-xf', $tar, '-C', $app)
Remove-Item -LiteralPath $tar

# 1.5 offline, frozen, production-only, scripts disabled, copied files, hoisted (no virtual store links)
Push-Location $app
try {
  Run $pnpm @('install', '--prod', '--frozen-lockfile', '--offline', '--ignore-scripts', '--ignore-pnpmfile', '--config.verify-store-integrity=true', '--config.package-import-method=copy', '--config.node-linker=hoisted', '--config.side-effects-cache=false', '--reporter=append-only')
} finally { Pop-Location }

# 1.6 materialize every remaining link (workspace packages) as a real copy; links to outside the release are refused.
#     `dir /s /al` DOES descend into junctions (found on the first A0 run), so one link is also listed under alias paths
#     that pass through other links. Only the real location is processed: an entry with a link among its ancestors
#     (inside the release) is skipped, and so is an entry that is no longer a link. Every listed target is still checked.
#     A link whose target still contains links is materialized in a later pass, after its nested links became copies,
#     and copies use robocopy /XJ, so a nested link can never pull outside content into the release.
function Get-Links([string]$dir) { @(cmd.exe /d /c "dir /s /b /al `"$dir`" 2>nul" | Where-Object { $_ }) }
function Test-IsLink([string]$p) { [bool]((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) }
function Test-UnderLink([string]$p) {
  $d = Split-Path $p -Parent
  while ($d.Length -gt $app.Length) { if (Test-IsLink $d) { return $true }; $d = Split-Path $d -Parent }
  return $false
}
for ($pass = 0; $pass -lt 10; $pass++) {
  $links = @(Get-Links $app)
  if (@($links).Count -eq 0) { break }
  foreach ($lp in $links) {
    if (-not (Test-Path -LiteralPath $lp)) { continue }
    if (-not (Test-IsLink $lp)) { continue }  # already materialized via its real location
    $l = Get-Item -LiteralPath $lp -Force
    $target = [string]($l.Target | Select-Object -First 1)
    if (-not $target) { Fail "cannot resolve link $($l.FullName)" }
    if (-not [IO.Path]::IsPathRooted($target)) { $target = Join-Path (Split-Path $l.FullName -Parent) $target }
    $full = [IO.Path]::GetFullPath($target)
    if (-not $full.StartsWith($app + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { Fail "link $($l.FullName) points outside the release: $full" }
    if (-not $l.PSIsContainer) { Fail "file symlink in the release: $($l.FullName)" }
    if (Test-UnderLink $lp) { continue }  # alias path through another link
    if (@(Get-Links $full).Count -gt 0) { continue }  # nested links first
    $tmp = $l.FullName + '.materialize'
    robocopy.exe $full $tmp /E /XJ /COPY:DT /DCOPY:T /R:0 /W:0 /NP /NFL /NDL /NJH /NJS | Out-Null
    if ($LASTEXITCODE -ge 8) { Fail "robocopy $full exited $LASTEXITCODE" }
    [IO.Directory]::Delete($l.FullName)  # removes the junction/symlink itself, never its target
    Rename-Item -LiteralPath $tmp -NewName $l.Name
  }
}
if (@(Get-Links $dst).Count -ne 0) { Fail 'reparse points remain in the release' }

# 1.7 runtime: the verified node.exe
$rt = Join-Path $dst 'runtime\node'
New-Item -ItemType Directory -Force -Path $rt | Out-Null
Copy-Item -LiteralPath $nodeReal -Destination (Join-Path $rt 'node.exe')

# 1.8 manifest (relative path, bytes, sha256; ordinal sort) and digest = sha256(manifest.tsv)
# only the two ROOT-level outputs are excluded (a file of that name deeper in the tree is hashed like any other)
$rows = Get-ChildItem -LiteralPath $dst -Recurse -File -Force | Where-Object { $_.DirectoryName -ne $dst -or $_.Name -notin @('manifest.tsv', 'release-digest.txt') } | ForEach-Object {
  $rel = $_.FullName.Substring($dst.Length + 1).Replace('\', '/')
  "{0}`t{1}`t{2}" -f $rel, $_.Length, (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
}
$sorted = [string[]]$rows
[Array]::Sort($sorted, [StringComparer]::Ordinal)
$mf = Join-Path $dst 'manifest.tsv'
[IO.File]::WriteAllText($mf, (($sorted -join "`n") + "`n"), (New-Object Text.UTF8Encoding($false)))
$digest = (Get-FileHash -LiteralPath $mf -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText((Join-Path $dst 'release-digest.txt'), "$digest`n")
# provenance for RELEASE TRUST (not only integrity): the exact source the bytes came from
$tree = (& $git -C $Repo rev-parse "$Commit^{tree}"); if ($LASTEXITCODE -ne 0) { Fail 'git rev-parse tree' }
$lock = (Get-FileHash -LiteralPath (Join-Path $app 'pnpm-lock.yaml') -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText((Join-Path $Out "$Commit.provenance.txt"),  # beside, not inside, the release (the digest covers app+runtime only)
 "commit $Commit`ntree $tree`nlockfile-sha256 $lock`nnode-sha256 $h`nbuilt-by-sid $($me.User.Value)`n")
Write-Host "commit $Commit tree $tree lockfile-sha256 $lock"
Write-Host "files: $($sorted.Count)"
Write-Host "RELEASE DIGEST (owner reviews, then types it into Stage 2): $digest"
Write-Host "release dir: $dst"
exit 0
