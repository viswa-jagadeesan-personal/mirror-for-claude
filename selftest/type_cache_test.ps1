# Checks the compiled-code cache (Add-TypeCached in mini_player.ps1) with
# the player's real C# parts, each round in a fresh PowerShell, in a
# throwaway cache folder:
#   1 empty cache: every part is compiled, saved, and its types work
#   2 kept cache: every part is loaded (no compiling), much faster
#   3 changed code: a new file is made, the old one removed
#   4 damaged file: falls back to compiling, removes the damaged file,
#     and the next start makes a good one again
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File type_cache_test.ps1
$dir = Split-Path $PSScriptRoot
$work = Join-Path $env:TEMP "type_cache_test_$PID"
New-Item -ItemType Directory -Force $work | Out-Null
$checks = 0; $failed = 0
function Check($ok, $what) { $script:checks++; if ($ok) { "ok    $what" } else { $script:failed++; "FAIL  $what" } }

# The function, taken word for word out of the player.
$ast = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $dir 'mini_player.ps1'), [ref]$null, [ref]$null)
$fn = $ast.Find({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $n.Name -eq 'Add-TypeCached' }, $true).Extent.Text
# Every Add-TypeCached call of the player's start files, with the type it makes.
$calls = foreach ($f in 'mini_player.ps1', 'features.ps1', 'chats.ps1', 'smart.ps1') {
    $a = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $dir $f), [ref]$null, [ref]$null)
    $a.FindAll({ param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq 'Add-TypeCached' }, $true) | ForEach-Object { $_.Extent.Text }
}
Check ($calls.Count -eq 6) "six C# parts found in the start files (found $($calls.Count))"
$types = 'MiniPlayer.Native', 'MiniPlayer.Finder', 'MiniPlayerChats.Windows'

$round = {
    param($extra)
    $script = Join-Path $work 'round.ps1'
    $body = @"
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Web.Extensions, System.Windows.Forms, System.Speech
`$PSScriptRoot2 = '$work'
$($fn.Replace('$PSScriptRoot', '$PSScriptRoot2'))
`$script:typeCache = '$work\cache'
$extra
`$w = [System.Diagnostics.Stopwatch]::StartNew()
$($calls -join "`r`n")
`$ms = `$w.ElapsedMilliseconds
`$missing = @('$($types -join "','")' | Where-Object { -not (`$_ -as [type]) })
"ms=`$ms missing=`$(`$missing -join ',') files=`$((Get-ChildItem '$work\cache' -Filter *.dll).Count)"
"@
    Set-Content -Path $script -Value $body -Encoding ascii
    (& powershell -NoProfile -ExecutionPolicy Bypass -File $script) -join ' '
}
$num = { param($text, $name) if ($text -match "$name=(\d+)") { [int]$Matches[1] } else { -1 } }

$r1 = & $round ''
"round 1: $r1"
Check ($r1 -match 'missing= ') 'empty cache: all types work'
Check ((& $num $r1 'files') -eq 6) 'empty cache: six files saved'
$r2 = & $round ''
"round 2: $r2"
Check ($r2 -match 'missing= ') 'kept cache: all types work'
Check ((& $num $r2 'ms') -lt (& $num $r1 'ms') / 3) "kept cache is at least 3x faster ($(& $num $r2 'ms') ms vs $(& $num $r1 'ms') ms)"
Check (-not (Test-Path (Join-Path $work 'mini_player_error.log'))) 'no cache problems noted'

# Changed code: a part with one more comment line.
$before = (Get-ChildItem "$work\cache" -Filter 'smart-*.dll').Name
$calls = $calls | ForEach-Object { if ($_ -like 'Add-TypeCached smart*') { $_.Replace("using System;", "using System; // changed") } else { $_ } }
$r3 = & $round ''
"round 3: $r3"
$after = @((Get-ChildItem "$work\cache" -Filter 'smart-*.dll').Name)
Check ($after.Count -eq 1 -and $after[0] -ne $before) 'changed code: new file, old one removed'
Check ($r3 -match 'missing= ') 'changed code: all types work'

# Damaged file.
$victim = (Get-ChildItem "$work\cache" -Filter 'finder-*.dll').FullName
[System.IO.File]::WriteAllText($victim, 'not a real program file')
$r4 = & $round ''
"round 4: $r4"
Check ($r4 -match 'missing= ') 'damaged file: all types still work'
Check ((Test-Path (Join-Path $work 'mini_player_error.log')) -and (Get-Content (Join-Path $work 'mini_player_error.log') -Raw) -match 'finder') 'damaged file: noted in the error log'
Check (-not (Test-Path $victim)) 'damaged file: removed'
$r5 = & $round ''
"round 5: $r5"
Check ((Test-Path $victim) -and (Get-Item $victim).Length -gt 1000) 'next start: good file made again'
Check ($r5 -match 'missing= ') 'next start: all types work'

Remove-Item $work -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue
"type cache: $checks checks, $failed failed"
