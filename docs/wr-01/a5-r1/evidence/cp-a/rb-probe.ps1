$b = Join-Path $PSScriptRoot ('rbp-' + [guid]::NewGuid().ToString('N').Substring(0,6))
function Setup { param($n) $F="$b\$n\root"; $S="$b\$n\out"; New-Item -ItemType Directory -Force "$S","$F\inbox","$b\$n\empty" | Out-Null; 'k' | Set-Content "$S\keep.txt"; cmd /d /c mklink /J "$F\inbox\j1" "$S" | Out-Null; return @($F,$S,"$b\$n\empty") }
foreach ($opt in @('/MIR /XJ','/MIR /XJD /XJF','/PURGE /E /XJ','/MIR /SL /XJ')) {
  $F,$S,$E = Setup ($opt -replace '[ /]','')
  $a = @($E,$F) + ($opt -split ' ') + @('/R:0','/W:0','/NP','/NFL','/NDL','/NJH','/NJS')
  robocopy.exe @a | Out-Null
  "robocopy $opt -> exit $LASTEXITCODE sentinel=$(Test-Path "$S\keep.txt") junction=$(Test-Path "$F\inbox\j1")"
}
$F,$S,$E = Setup 'rmdironly'
cmd /d /c "rmdir /s /q `"$F`""
"rmdir /s only -> sentinel=$(Test-Path "$S\keep.txt") root=$(Test-Path $F)"
cmd /d /c rmdir /s /q "$b" | Out-Null
