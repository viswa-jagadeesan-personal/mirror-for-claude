# Clicking the Mirror button must open the player and nothing else:
# no PowerShell or terminal window may flash up (asked 2026-11-07).
# Does what the VS Code add-on does on a click, the same way (node, same
# program, same options), while flash_watch.ps1 notes every new window:
#   1 player open:   leaves show.signal only
#   2 player closed: starts start.ps1 -Show hidden, which starts the player
# Ends the real player for case 2 (it comes back by itself).
$dir = Split-Path $PSScriptRoot
$out = Join-Path $env:TEMP "button_flash_$PID.txt"
$checks = 0; $failed = 0
function Check($ok, $what) { $script:checks++; if ($ok) { "ok    $what" } else { $script:failed++; "FAIL  $what" } }
function PlayerIds { @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'mini_player\\mini_player\.ps1' -and $_.CommandLine -notmatch 'mini_player_rig' } | ForEach-Object { $_.ProcessId }) }
function Watch($seconds, $action) {
    Remove-Item $out, "$out.ready" -ErrorAction SilentlyContinue
    Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$(Join-Path $PSScriptRoot 'flash_watch.ps1')`"", '-Seconds', $seconds, '-Out', "`"$out`""
    # Programs already running before the click that are not a terminal, console or script
    # host cannot be its flash (2026-11-13: another project's Playwright Chrome opened two
    # windows at that moment). Terminals stay counted: an open Windows Terminal shows a new tab.
    $script:before = @{}; foreach ($p in Get-Process) { if ($p.ProcessName -notmatch '^(WindowsTerminal|OpenConsole|conhost|powershell|pwsh|cmd|node|wscript|cscript)$') { $script:before[[int]$p.Id] = $true } }
    $w = [System.Diagnostics.Stopwatch]::StartNew()
    while (-not (Test-Path "$out.ready") -and $w.Elapsed.TotalSeconds -lt 30) { Start-Sleep -Milliseconds 100 }
    & $action
    while ((Test-Path "$out.ready") -and $w.Elapsed.TotalSeconds -lt 120) { Start-Sleep -Milliseconds 200 }
    # The player's own windows are expected; everything else counts.
    @(Get-Content $out | Where-Object { $_ -ne 'no new windows' -and $_ -notmatch 'title=Mirror for Claude' -and $_ -notmatch 'class=(Xaml_WindowedPopupClass|tooltips_class32)' -and -not ($_ -match '\((\d+)\)' -and $script:before[[int]$Matches[1]]) })
}
$nodeClick = @"
const { spawn } = require('child_process');
const c = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', process.argv[1], '-Show'], { stdio: 'ignore', windowsHide: true });
c.on('exit', () => process.exit(0));
"@

# 1 player open
if (-not (PlayerIds)) { & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dir 'start.ps1') -Show; Start-Sleep -Seconds 12 }
$extra = Watch 6 { Set-Content -Path (Join-Path $dir 'show.signal') -Value 'show' -Encoding ascii }
Check ($extra.Count -eq 0) "player open: nothing else appears ($($extra.Count)$(if ($extra.Count) { ': ' + ($extra | Select-Object -First 2) -join ' / ' }))"

# 2 player closed
foreach ($id in PlayerIds) { Stop-Process -Id $id -Force -Confirm:$false }
Start-Sleep -Seconds 2
$extra = Watch 25 { & node -e $nodeClick (Join-Path $dir 'start.ps1') }
Check ($extra.Count -eq 0) "player closed: only the player appears ($($extra.Count)$(if ($extra.Count) { ': ' + ($extra | Select-Object -First 3) -join ' / ' }))"
Check ((PlayerIds).Count -eq 1) 'the player is running again (one copy)'
Remove-Item $out -ErrorAction SilentlyContinue
"button opens only the player: $checks checks, $failed failed"
