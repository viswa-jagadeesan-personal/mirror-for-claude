# No window may flash up while Claude works (2026-11-07: every message the
# user sent made Windows Terminal windows flash, from git started by the
# undo-snapshot process without windowsHide). Runs the player's hooks the way
# Claude Code runs them from VS Code, against a throwaway git folder, bridge
# and settings, while flash_watch.ps1 notes every new window on the screen.
#   message hook (undo snapshot) x3, step guard with a "git commit" step x3
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File flash_test.ps1
$dir = Split-Path $PSScriptRoot
$work = Join-Path $env:TEMP "flash_test_$PID"
$repo = Join-Path $work 'repo'
New-Item -ItemType Directory -Force $repo, (Join-Path $work 'bridge') | Out-Null
Set-Content -Path (Join-Path $work 'settings.json') -Value '{}' -Encoding ascii
$env:MINI_PLAYER_SETTINGS = Join-Path $work 'settings.json'
$env:MINI_PLAYER_BRIDGE = Join-Path $work 'bridge'
& git -C $repo init -q 2>$null
Set-Content -Path (Join-Path $repo 'a.txt') -Value 'one' -Encoding ascii
& git -C $repo -c user.name=t -c user.email=t@t.t add a.txt 2>$null
& git -C $repo -c user.name=t -c user.email=t@t.t commit -q -m init 2>$null
$checks = 0; $failed = 0
function Check($ok, $what) { $script:checks++; if ($ok) { "ok    $what" } else { $script:failed++; "FAIL  $what" } }
$runner = Join-Path $PSScriptRoot 'run_hook_like_claude.js'

$out = Join-Path $work 'windows.txt'
Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $PSScriptRoot 'flash_watch.ps1')`"", '-Seconds', '20', '-Out', "`"$out`""
$wait = [System.Diagnostics.Stopwatch]::StartNew()
while (-not (Test-Path "$out.ready") -and $wait.Elapsed.TotalSeconds -lt 30) { Start-Sleep -Milliseconds 100 }
for ($i = 1; $i -le 3; $i++) {
    Add-Content -Path (Join-Path $repo 'a.txt') -Value "change $i" -Encoding ascii
    & node $runner (Join-Path $dir 'snapshot_hook.js') $repo $env:MINI_PLAYER_SETTINGS | Out-Null
    # A made-up .env staged, so the guard's git calls find something to flag.
    Set-Content -Path (Join-Path $repo '.env') -Value "TEST_ONLY_PASSWORD=not-a-real-one-$i" -Encoding ascii
    & git -C $repo add a.txt .env 2>$null
    $call = Join-Path $work 'call.json'
    Set-Content -Path $call -Encoding ascii -Value '{"hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"git commit -m test","description":"Save the work"}}'
    & node $runner (Join-Path $dir 'guard_hook.js') $repo $env:MINI_PLAYER_SETTINGS $call | Out-Null
    Start-Sleep -Seconds 2
}
while ((Test-Path "$out.ready") -and $wait.Elapsed.TotalSeconds -lt 60) { Start-Sleep -Milliseconds 200 }
$seen = if (Test-Path $out) { @(Get-Content $out) } else { @('the watcher wrote nothing') }
# Only windows of console hosts and of the programs the hooks start count
# (a taskbar tooltip of Explorer at the same moment is not ours).
# A flash is a CONSOLE window (console host, Windows Terminal, a console class); a normal
# window of another program that happens to run in PowerShell (2026-11-12: the user's own
# "Battery Alarm" app, class WindowsForms10...) is not one.
$ours = @($seen | Where-Object { $_ -match '^\S+\s+(WindowsTerminal|conhost|OpenConsole) ' -or $_ -match 'class=(ConsoleWindowClass|CASCADIA_HOSTING_WINDOW_CLASS|PseudoConsoleWindow)' })
Check ($seen.Count -gt 0) 'the window watcher ran'
Check ($ours.Count -eq 0) "no console window flashed up ($($ours.Count) seen$(if ($ours.Count) { ': ' + ($ours | Select-Object -First 3) -join ' / ' }))"
$snaps = @(& git -C $repo for-each-ref refs/mirror 2>$null).Count
Check ($snaps -ge 3) "the undo snapshots were still saved ($snaps)"
Check (Test-Path (Join-Path $work 'bridge\guard.json')) 'the step guard still ran git and flagged the staged .env'
Remove-Item Env:MINI_PLAYER_SETTINGS, Env:MINI_PLAYER_BRIDGE -ErrorAction SilentlyContinue
Remove-Item $work -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue
"no flashing windows: $checks checks, $failed failed"
