# Runs every test of Mirror for Claude, on a separate TEST copy of it.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File "<player folder>\selftest\rig\run_all.ps1"
#
# The test copy is built from the real player's file (or from -Source), in a
# temporary folder. It follows a made-up conversation record, cannot press
# keys, cannot bring VS Code forward and makes no sound, so nothing is sent
# to Claude. Its window ("Mirror for Claude TEST") shows at the top-left of
# the screen while the tests run and is closed at the end.
#
#   replay   real entries from your own conversation records are read by the
#            test copy and compared, entry by entry, with what should be shown
#   part A   reading, working/waiting, drawing, scrolling, a random storm
#   part B   sending, questions, switching chats, links, formatting, speed, memory
#   mouse    real clicks and a real drag on the test window (the pointer
#            moves by itself for about fifteen seconds; -NoMouse skips this)
#   live     entries fed at the speed Claude writes them: how long the window freezes
#   cpu      how much processor the player uses, idle and while Claude works
#
# Takes about ten minutes. -Quick leaves out the slowest checks.
param([string]$Source = (Join-Path $PSScriptRoot '..\..\mini_player.ps1'), [int]$PerFile = 1200, [switch]$NoMouse, [switch]$NoKeys, [switch]$Quick, [switch]$KeepOpen, [string]$Language = 'en')
$here = $PSScriptRoot
$work = Join-Path $env:TEMP 'mini_player_rig'
New-Item -ItemType Directory -Force (Join-Path $work 'data') | Out-Null
$show = { param($file, $pattern) Get-Content $file | Where-Object { $_ -match $pattern } | ForEach-Object { if ($_.Length -gt 400) { $_.Substring(0, 400) } else { $_ } } }
$totals = New-Object System.Collections.ArrayList
$count = { param($file) $line = Get-Content $file | Where-Object { $_ -match ': (\d+) checks, (\d+) failed' } | Select-Object -Last 1; if ($line -match ': (\d+) checks, (\d+) failed') { [void]$totals.Add(@([int]$Matches[1], [int]$Matches[2])) } else { [void]$totals.Add(@(0, 1)); "   (this part did not finish: see $file)" } }

'=== the file itself ==='
& "$here\lint.ps1" -File $Source
& "$here\build.ps1" -Source $Source -Activated -Language $Language

'=== replay of real records ==='
& "$here\replay.ps1" -PerFile $PerFile -Rebuild *> "$work\data\replay.log"
& $show "$work\data\replay.log" '^(corpus|entries|time inside|entries that|PROBLEM|     |replay)'
& $count "$work\data\replay.log"

'=== part A ==='
& "$here\tests_a.ps1" *> "$work\data\tests_a.log"
& $show "$work\data\tests_a.log" '^(FAIL|part A)|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_a.log"

'=== part B ==='
if ($Quick) { & "$here\tests_b.ps1" -SkipSlow *> "$work\data\tests_b.log" } else { & "$here\tests_b.ps1" *> "$work\data\tests_b.log" }
& $show "$work\data\tests_b.log" '^(FAIL|part B|      )|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_b.log"

'=== features (alerts, permission box, dashboard, settings, themes) ==='
& "$here\tests_features.ps1" *> "$work\data\tests_features.log"
& $show "$work\data\tests_features.log" '^(FAIL|features)|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_features.log"

'=== chats (chat list, phase tags, tiny bar, scanner, compact hook) ==='
& "$here\tests_chats.ps1" *> "$work\data\tests_chats.log"
& $show "$work\data\tests_chats.log" '^(FAIL|chats)|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_chats.log"

'=== copy buttons and paste (as in Claude''s panel) ==='
& "$here\tests_copy.ps1" *> "$work\data\tests_copy.log"
& $show "$work\data\tests_copy.log" '^(FAIL|copy)|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_copy.log"

'=== weekly usage bar and minimized chats ==='
& "$here\tests_usage.ps1" *> "$work\data\tests_usage.log"
& $show "$work\data\tests_usage.log" '^(FAIL|usage bar)|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_usage.log"

'=== mini games docked beside the player, and the no-internet strip ==='
& "$here\tests_games.ps1" *> "$work\data\tests_games.log"
& $show "$work\data\tests_games.log" '^(FAIL|games \(Windows\))|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_games.log"

'=== phone window (Wi-Fi and anywhere switches, QR, restart keeps the link) ==='
& "$here\tests_phone.ps1" *> "$work\data\tests_phone.log"
& $show "$work\data\tests_phone.log" '^(FAIL|phone window)|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_phone.log"

'=== same buttons and settings as the other players (catalog.json, Figma bars) ==='
& "$here\tests_parity.ps1" *> "$work\data\tests_parity.log"
& $show "$work\data\tests_parity.log" '^(FAIL|parity)|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_parity.log"

'=== every setting: save, apply at once, show again, visible effect, Reset, speed ==='
& "$here\tests_settings.ps1" *> "$work\data\tests_settings.log"
& $show "$work\data\tests_settings.log" '^(FAIL|settings \()|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_settings.log"

'=== languages (all 9 in the window: words, clipped text, right to left, back to English) ==='
& "$here\tests_lang.ps1" *> "$work\data\tests_lang.log"
& $show "$work\data\tests_lang.log" '^(FAIL|languages)|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_lang.log"

'=== smart helpers (info line, alerts, red box, undo, search, control room, preview, voice) ==='
& "$here\tests_smart.ps1" *> "$work\data\tests_smart.log"
& $show "$work\data\tests_smart.log" '^(FAIL|smart)|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_smart.log"

'=== plain Node parts, the same on Windows, Mac and Linux (terminal player, hooks, usage) ==='
foreach ($nodeTest in 'mirror_test.js', 'permission_hook_test.js', 'usage_scan_test.js') {
    $log = "$work\data\$($nodeTest -replace '\.js$', '.log')"
    & node (Join-Path (Split-Path $here) $nodeTest) *> $log
    & $show $log '^(FAIL|mirror :|permission hook:|usage scan:)'
    $line = Get-Content $log | Where-Object { $_ -match ': (\d+) checks, (\d+) failed' } | Select-Object -Last 1
    if ($line -match ': (\d+) checks, (\d+) failed') { [void]$totals.Add(@([int]$Matches[1], [int]$Matches[2])) } else { [void]$totals.Add(@(0, 1)); "   ($nodeTest did not finish: see $log)" }
}

'=== no windows flash up when a message is sent or a commit step runs ==='
$log = "$work\data\flash_test.log"
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path (Split-Path $here) 'flash_test.ps1') *> $log
& $show $log '^(FAIL|no flashing)'
& $count $log

'=== compiled-code cache (start speed) ==='
$log = "$work\data\type_cache_test.log"
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path (Split-Path $here) 'type_cache_test.ps1') *> $log
& $show $log '^(FAIL|type cache)'
& $count $log

if (-not $NoKeys) {
    '=== sending into a real terminal window (takes the keyboard for about a second; -NoKeys skips) ==='
    $log = "$work\data\send_terminal.log"
    & powershell -NoProfile -STA -ExecutionPolicy Bypass -File (Join-Path (Split-Path $here) 'send_terminal_test.ps1') *> $log
    & $show $log '^(FAIL|send to terminal)'
    & $count $log
}

'=== intense (speed of every button, Claude''s spinner, colours of every theme) ==='
& "$here\tests_intense.ps1" *> "$work\data\tests_intense.log"
& $show "$work\data\tests_intense.log" '^(FAIL|intense|   \S)|RIG-ERROR|did not answer|Exception'
& $count "$work\data\tests_intense.log"

if (-not $NoMouse) {
    '=== real mouse ==='
    & "$here\tests_mouse.ps1" *> "$work\data\tests_mouse.log"
    & $show "$work\data\tests_mouse.log" '^(FAIL|real mouse)|RIG-ERROR|did not answer|Exception'
    & $count "$work\data\tests_mouse.log"
    '=== paste: text, documents, pictures with real Ctrl+V (your clipboard is put back) ==='
    powershell -STA -NoProfile -ExecutionPolicy Bypass -File "$here\tests_paste.ps1" *> "$work\data\tests_paste.log"
    & $show "$work\data\tests_paste.log" '^(FAIL|paste :)|RIG-ERROR|did not answer|Exception|stopped'
    & $count "$work\data\tests_paste.log"
}

'=== entries at live speed ==='
& "$here\live.ps1" -Count 250 -GapMs 90 | Where-Object { $_ -match 'Window freezes|conversation items|lines\)|average' }

'=== processor use ==='
& "$here\cpu.ps1"

$errorLog = Join-Path $work 'player\mini_player_error.log'
'=== the test copy''s error log ==='
if (Test-Path $errorLog) { Get-Content $errorLog -Tail 12 } else { 'empty' }

$checks = ($totals | ForEach-Object { $_[0] } | Measure-Object -Sum).Sum; $failed = ($totals | ForEach-Object { $_[1] } | Measure-Object -Sum).Sum
''
"ALL TESTS: $checks checks, $failed failed"
if (-not $KeepOpen) {
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'mini_player_rig\\player\\mini_player\.ps1' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false -ErrorAction SilentlyContinue }
}
