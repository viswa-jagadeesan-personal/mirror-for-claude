# Tests of the mini games beside the Windows player (games.ps1) on the TEST copy:
#   - games.ps1 loads, the Smart menu's "Mini games" is its own (docks the window)
#   - a REAL games window (Chrome app window of mirror_web.js --games, run from a
#     temporary folder, never the real chats) is found and docked: right of the
#     player, same top, same height; it follows the player when it moves, goes to
#     the left when there is no room on the right, hides with the player (cross,
#     tiny bar) and comes back with it, stays on top, and is let go when closed
#   - the "No internet" strip: shows when Claude's servers cannot be reached (a
#     closed port here), its Play button and its cross, and goes away by itself
#   - the docking costs little processor time
# Nothing is left behind: the server and its Chrome are ended, the folder deleted.
#   -Build   build and start the test copy first (when run on its own)
#   -Shots <folder>   pictures of each state
param([switch]$ShowPass, [switch]$Build, [string]$Shots = '')
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
if ($Build) { & (Join-Path $PSScriptRoot 'build.ps1') -Activated | Out-Null }
$real = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$featLog = Join-Path $script:rigHome 'features.log'
$featBefore = if (Test-Path $featLog) { (Get-Item $featLog).Length } else { 0 }
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
$errBefore = if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 }
if ($Shots) { New-Item -ItemType Directory -Force $Shots | Out-Null }
function Shot($name) { if ($Shots) { Start-Sleep -Milliseconds 350; & (Join-Path $PSScriptRoot 'shot.ps1') -Out (Join-Path $Shots "$name.png") | Out-Null } }
function WaitFor([scriptblock]$cond, [int]$ms = 5000) { $end = (Get-Date).AddMilliseconds($ms); while ((Get-Date) -lt $end) { try { if (& $cond) { return $true } } catch { }; Start-Sleep -Milliseconds 100 }; return $false }
function GamesWhere { RigJson '$p = (New-Object System.Windows.Interop.WindowInteropHelper $window).Handle; $g = $script:gamesWin; [pscustomobject]@{ p = [MirrorGames.Dock]::Bounds($p); g = $(if ($g -ne [IntPtr]::Zero) { [MirrorGames.Dock]::Bounds($g) } else { $null }); gv = $(if ($g -ne [IntPtr]::Zero) { [MirrorGames.Dock]::IsWindowVisible($g) } else { $false }); side = $script:gamesSide; hidden = $script:gamesHidden; on = $gamesTimer.IsEnabled } | ConvertTo-Json -Compress' }
function Docked($w, $side) {
    if (-not $w.g) { return $false }
    $px = $w.p; $gx = $w.g
    $top = [Math]::Abs($gx[1] - $px[1]) -le 2
    $tall = [Math]::Abs($gx[3] - $px[3]) -le 2 -or $gx[3] -ge 400
    $beside = if ($side -eq 'left') { [Math]::Abs(($gx[0] + $gx[2]) - $px[0]) -le 2 } else { [Math]::Abs($gx[0] - ($px[0] + $px[2])) -le 2 }
    return $top -and $tall -and $beside
}

# ---------------------------------------------------------------- loaded
Check 'games: games.ps1 loaded in the test copy' ((Rig '[bool]$gamesOpen -and [bool]$gamesTick') -match 'True') ''
Check 'games: Mini games in the Smart menu docks the window (its own action)' ((Rig '"$($catalogAct["games"])"') -match 'gamesOpen') (Rig '"$($catalogAct["games"])"')
Check 'games: the Smart menu lists Mini games' ((Rig '& $smartOpenMenu $script:smartMenuButton; $n = @($smartMenu.Items | Where-Object { "$($_.Name)" -eq "Smart_games" }).Count; $smartMenu.IsOpen = $false; $n') -match '^1') ''

# ---------------------------------------------------------------- a real games window, docked
$tmp = Join-Path $env:TEMP ("games-rig-" + [guid]::NewGuid().ToString('n').Substring(0, 8))
New-Item -ItemType Directory -Force (Join-Path $tmp 'bridge'), (Join-Path $tmp 'projects') | Out-Null
$node = (Get-Command node -ErrorAction Stop).Source
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $node
$psi.Arguments = "`"$real\mirror_web.js`" --games --size 420,700 --stay --bridge `"$tmp\bridge`" --projects `"$tmp\projects`" --query theme=dark"
$psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
$psi.EnvironmentVariables['MINI_PLAYER_NO_LIMITS'] = '1'
$psi.EnvironmentVariables['MINI_PLAYER_SETTINGS'] = (Join-Path $tmp 'settings.json')
$psi.EnvironmentVariables['MIRROR_TEST_QUIET'] = '1'
$server = [System.Diagnostics.Process]::Start($psi)
try {
    Rig '$window.Left = 200; $window.Top = 120; $window.UpdateLayout(); $script:gamesWin = [IntPtr]::Zero; $script:gamesStartedAt = Get-Date; $gamesTimer.Start(); "ok"' | Out-Null
    $found = WaitFor { (GamesWhere).g } 20000
    Check 'games: the real games window is found' $found ''
    Start-Sleep -Milliseconds 400
    $w = GamesWhere
    Check 'games: docked right of the player, same top and height' (Docked $w 'right') ($w | ConvertTo-Json -Compress)
    Check 'games: about 420 px wide (in screen pixels at this scaling)' ($w.g[2] -ge 380 -and $w.g[2] -le 720) $w.g[2]
    Check 'games: the window shows' $w.gv ''
    $top = Rig '$g = $script:gamesWin; Add-Type -Namespace T -Name W -MemberDefinition ''[DllImport("user32.dll")] public static extern int GetWindowLong(System.IntPtr h, int i);'' -ErrorAction SilentlyContinue; ([T.W]::GetWindowLong($g, -20) -band 8) -ne 0'
    Check 'games: stays on top, like the player' ($top -match 'True') $top
    Check 'games: the player does not see it as covering (no fight for the front)' ((Rig '[MiniPlayer.Finder]::CoveredByOther((New-Object System.Windows.Interop.WindowInteropHelper $window).Handle, "Mirror for Claude")') -match 'False') ''
    Shot 'games_docked_right'

    # Follows the player.
    Rig '$window.Left = $window.Left + 90; $window.Top = $window.Top + 40; "ok"' | Out-Null
    Check 'games: follows the player when it moves' (WaitFor { Docked (GamesWhere) 'right' } 1500) ((GamesWhere) | ConvertTo-Json -Compress)
    # No room on the right: goes to the left.
    Rig '$wa = [System.Windows.SystemParameters]::WorkArea; $window.Left = $wa.Right - $window.ActualWidth - 4; "ok"' | Out-Null
    Check 'games: no room on the right = docked on the left' (WaitFor { Docked (GamesWhere) 'left' } 1500) ((GamesWhere) | ConvertTo-Json -Compress)
    Shot 'games_docked_left'
    Rig '$window.Left = 200; "ok"' | Out-Null
    Check 'games: back on the right when there is room again' (WaitFor { Docked (GamesWhere) 'right' } 1500) ''

    # Hides and shows with the player.
    Rig '$window.Hide(); "ok"' | Out-Null
    Check 'games: hides when the player hides (its cross)' (WaitFor { -not (GamesWhere).gv } 1500) ''
    Rig '$window.Show(); "ok"' | Out-Null
    Check 'games: comes back with the player' (WaitFor { $x = GamesWhere; $x.gv -and (Docked $x 'right') } 2000) ''
    Rig '$script:tinyOn = $true; "ok"' | Out-Null
    Check 'games: hides while the player is the tiny bar' (WaitFor { -not (GamesWhere).gv } 1500) ''
    Rig '$script:tinyOn = $false; "ok"' | Out-Null
    Check 'games: back when the tiny bar opens the player again' (WaitFor { (GamesWhere).gv } 1500) ''
    # Pressing Mini games again with the window open brings it back, no second window.
    Rig '& $catalogAct["games"]; "ok"' | Out-Null
    Start-Sleep -Milliseconds 800
    $wins = Rig '$n = 0; foreach ($i in 1..3) { if ([MirrorGames.Dock]::Find("Mirror for Claude " + [char]0x2014 + " Mini games") -ne [IntPtr]::Zero) { $n = 1 } }; $n'
    Check 'games: pressing Mini games again keeps the one window' ((GamesWhere).gv -and $wins -match '1') ''

    # Processor time of the docking: one step timed inside the player (it runs 10 times a second).
    $per = [double](Rig '$sw = [System.Diagnostics.Stopwatch]::StartNew(); for ($i = 0; $i -lt 100; $i++) { & $gamesTick }; [Math]::Round($sw.Elapsed.TotalMilliseconds / 100, 3)')
    $share = [Math]::Round($per * 10 / 10, 2)   # ms per step x 10 steps a second = ms per second; / 10 = % of one core
    Check "games: docking costs little processor ($per ms a step = $share% of one core)" ($share -lt 3) $per
    # And the whole player, docking on and off (for the record; the test player's other work swings).
    $pp = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'mini_player_rig\\player\\mini_player\.ps1' } | Select-Object -First 1
    if ($pp) {
        $cpu = { $p = Get-Process -Id $pp.ProcessId; $a = $p.TotalProcessorTime.TotalMilliseconds; Start-Sleep -Seconds 4; $p.Refresh(); [Math]::Round(($p.TotalProcessorTime.TotalMilliseconds - $a) / 4000 * 100, 1) }
        # One 4 s reading each swung (24.2% vs 10.5% once: the "on" reading came straight after the
        # presses above and counted the player catching up). Settle first, then take turns 3 times
        # each and compare the middle readings.
        Start-Sleep -Seconds 3
        $ons = @(); $offs = @()
        foreach ($k in 1..3) { $ons += & $cpu; Rig '$gamesTimer.Stop(); "ok"' | Out-Null; $offs += & $cpu; Rig '$gamesTimer.Start(); "ok"' | Out-Null }
        $on = @($ons | Sort-Object)[1]; $off = @($offs | Sort-Object)[1]
        "      readings with docking: $($ons -join ', ')   without: $($offs -join ', ')"
        "      whole test player: $on% of one core with docking, $off% without"
        Check "games: docking adds little to the whole player ($on% vs $off%)" (($on - $off) -lt 8) "$on vs $off"
    }

    # Closed by the person: the player lets it go and stops looking.
    Rig '[MirrorGames.Dock]::Close($script:gamesWin); "ok"' | Out-Null
    Check 'games: closing the games window is noticed, the dock timer stops' (WaitFor { $x = GamesWhere; -not $x.g -and -not $x.on } 4000) ((GamesWhere) | ConvertTo-Json -Compress)
}
finally {
    try { & taskkill /PID $server.Id /T /F 2>$null | Out-Null } catch { }
    Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($tmp) -and $_.Name -notin 'powershell.exe', 'bash.exe' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch { } }
    foreach ($i in 1..20) { try { Remove-Item -Recurse -Force $tmp -ErrorAction Stop; break } catch { Start-Sleep -Milliseconds 300 } }
}
Check 'games: nothing left behind (folder deleted)' (-not (Test-Path $tmp)) $tmp

# ---------------------------------------------------------------- no internet: the strip
$open = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback), 0
$open.Start(); $openPort = $open.LocalEndpoint.Port
$closedPort = & { $l = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback), 0; $l.Start(); $p = $l.LocalEndpoint.Port; $l.Stop(); $p }
try {
    Rig ('$script:gamesNetHost = "127.0.0.1"; $script:gamesNetPort = ' + $closedPort + '; $script:gamesNetHidden = $false; $script:gamesNetAt = [datetime]::MinValue; "ok"') | Out-Null
    Check 'offline: the strip shows when Claude''s servers cannot be reached' (WaitFor { (Rig '"$($gamesStrip.Visibility)"') -match 'Visible' } 8000) (Rig '"$($gamesStrip.Visibility) ok=$($script:gamesNetOk)"')
    $s = RigJson '[pscustomobject]@{ title = $gamesStripTitle.Text; body = $gamesStripBody.Text; play = "$($gamesStripPlay.Content)"; top = $gamesStrip.TranslatePoint((New-Object System.Windows.Point 0,0), $window).Y; h = $gamesStrip.ActualHeight; w = $gamesStrip.ActualWidth; win = $window.ActualWidth } | ConvertTo-Json -Compress'
    Check 'offline: it says there is no internet and why Claude stops' ($s.title -match 'internet' -and $s.body -match 'Claude') ($s | ConvertTo-Json -Compress)
    Check 'offline: it has "Play Cursor Run"' ($s.play -match 'Cursor Run') $s.play
    Check 'offline: it sits near the top and fits the window' ($s.top -lt 140 -and $s.w -le $s.win -and $s.h -gt 30) ($s | ConvertTo-Json -Compress)
    Shot 'offline_strip'
    Rig '$gamesStripHide.RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent))); "ok"' | Out-Null
    Check 'offline: its cross hides it' ((Rig '"$($gamesStrip.Visibility)"') -match 'Collapsed') ''
    Start-Sleep -Seconds 6
    Check 'offline: hidden stays hidden while still offline' ((Rig '"$($gamesStrip.Visibility)"') -match 'Collapsed') ''
    Rig ('$script:gamesNetPort = ' + $openPort + '; $script:gamesNetAt = [datetime]::MinValue; "ok"') | Out-Null
    Check 'offline: back online is noticed' (WaitFor { (Rig '"$($script:gamesNetOk)"') -match 'True' } 8000) ''
    Rig ('$script:gamesNetPort = ' + $closedPort + '; $script:gamesNetAt = [datetime]::MinValue; "ok"') | Out-Null
    Check 'offline: a new outage shows the strip again' (WaitFor { (Rig '"$($gamesStrip.Visibility)"') -match 'Visible' } 8000) ''
    Rig ('$script:gamesNetPort = ' + $openPort + '; $script:gamesNetAt = [datetime]::MinValue; "ok"') | Out-Null
    Check 'offline: the strip goes away by itself when the internet is back' (WaitFor { (Rig '"$($gamesStrip.Visibility)"') -match 'Collapsed' } 8000) ''
}
finally {
    $open.Stop()
    Rig '$script:gamesNetHost = "api.anthropic.com"; $script:gamesNetPort = 443; $script:gamesNetAt = [datetime]::MinValue; "ok"' | Out-Null
}

# ---------------------------------------------------------------- no errors
$featNew = if (Test-Path $featLog) { $t = [System.IO.File]::ReadAllText($featLog); $t.Substring([Math]::Min($featBefore, $t.Length)) } else { '' }
Check 'games: no problems noted by the extras' (-not ($featNew -match 'games\.ps1 failed|games: dock:|internet check:')) (($featNew -split "`n" | Where-Object { $_ -match 'games' }) -join ' | ')
$errNew = if (Test-Path $errLog) { $t = [System.IO.File]::ReadAllText($errLog); $t.Substring([Math]::Min($errBefore, $t.Length)) } else { '' }
Check 'games: no errors in the player''s error log' (-not $errNew.Trim()) $errNew
Summary 'games (Windows)'
