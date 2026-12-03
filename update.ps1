# "Mirror for Claude <v> is out": one slim line under the top bar (above the
# weekly usage bar), with Update and a small x. Dot-sourced by features.ps1
# after usage.ps1. Plain ASCII, no BOM.
#
# The chat scanner (sessions_scan.js -> update.js tick) asks at most every 6 h
# and writes bridge\update.json; this line reads it every 3 s. It shows only
# while that file speaks of the version on disk (package.json) and its version
# is not the one hidden with x (setting updateDismissed, shared with the
# terminal player). Update runs `node update.js --run` off the window's thread;
# then "Updated to <v>. Restart the player to use it." and Restart, which
# starts the player again (start.ps1 -Show) once this one has ended. A plugin
# copy only shows the command to type in Claude Code.

# Own colours, so a theme swaps only them: the link blue and the error red.
$updLinkHex = '#FF3795FF'; $updErrHex = '#FFF48772'
$featThemes.light[$updLinkHex] = '#FF0B6BB5'; $featThemes.light[$updErrHex] = '#FFA1260D'
$featThemes.contrast[$updLinkHex] = '#FF6FC3DF'; $featThemes.contrast[$updErrHex] = '#FFFF8A80'

$updStrip = New-Object System.Windows.Controls.DockPanel
$updStrip.Name = 'UpdateLine'; $updStrip.LastChildFill = $true
$updStrip.Margin = '12,2,12,6'; $updStrip.Visibility = 'Collapsed'; $updStrip.Background = & $featBrush '#00000000'
$updX = New-Object System.Windows.Controls.Button
try { $updX.Style = $window.FindResource('IconButton') } catch { }
$updX.Name = 'UpdateHide'; $updX.Width = 20; $updX.Height = 20; $updX.Content = [string][char]0x00D7; $updX.FontSize = 13; $updX.Padding = '2,0,2,0'; $updX.Margin = '6,0,0,0'
$updX.Foreground = & $featBrush '#FF9A9A9A'; $updX.ToolTip = 'Hide until the next version'; $updX.VerticalAlignment = 'Center'
[System.Windows.Controls.DockPanel]::SetDock($updX, 'Right')
[void]$updStrip.Children.Add($updX)
$updBtn = New-Object System.Windows.Controls.Button
try { $updBtn.Style = $window.FindResource('IconButton') } catch { }
$updBtn.Name = 'UpdateButton'; $updBtn.Width = [double]::NaN; $updBtn.MinWidth = 0; $updBtn.Height = 20; $updBtn.FontSize = 11; $updBtn.Padding = '4,0,4,0'; $updBtn.Margin = '8,0,0,0'; $updBtn.Cursor = 'Hand'
$updBtn.Foreground = & $featBrush $updLinkHex; $updBtn.VerticalAlignment = 'Center'
[System.Windows.Controls.DockPanel]::SetDock($updBtn, 'Right')
[void]$updStrip.Children.Add($updBtn)
$updLabel = & $featText '' 11 '#FF9A9A9A'
$updLabel.Name = 'UpdateText'; $updLabel.TextWrapping = 'NoWrap'; $updLabel.TextTrimming = 'CharacterEllipsis'; $updLabel.VerticalAlignment = 'Center'
[void]$updStrip.Children.Add($updLabel)

# Under the top bar, above the usage bar (usage.ps1 made the holder).
try {
    if ($usageHolder) { $usageHolder.Children.Insert(1, $updStrip) } else { & $featNote 'update line: no place under the top bar' }
}
catch { & $featNote "update line could not be placed: $_" }

$script:updState = ''; $script:updWords = ''; $script:updVersion = ''; $script:updNotice = $null
$updFile = Join-Path $dir 'bridge\update.json'
$updPkg = Join-Path $dir 'package.json'
$script:updStamps = ''; $script:updRead = $null
# The notice to show (or $null): read again only when one of its files changed.
$updLook = {
    $stamp = ''
    foreach ($f in $updFile, $updPkg, $featSettingsPath) { try { $stamp += "$([System.IO.File]::GetLastWriteTimeUtc($f).Ticks)|" } catch { $stamp += '0|' } }
    if ($stamp -eq $script:updStamps) { return $script:updRead }
    $script:updStamps = $stamp; $script:updRead = $null
    $d = $null; try { if (Test-Path $updFile) { $d = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText($updFile)) } } catch { & $featNote "update line: $_" }
    if (-not $d -or -not $d['newer'] -or -not "$($d['latest'])") { return $null }
    # Only while it speaks of the version on disk (an update since makes it old).
    $disk = ''; try { if (Test-Path $updPkg) { $disk = "$(($jsonReader.DeserializeObject([System.IO.File]::ReadAllText($updPkg)))['version'])" } } catch { }
    if ($disk -and "$($d['current'])" -ne $disk) { return $null }
    # Hidden with x (the terminal player writes the same setting).
    $gone = ''; try { if (Test-Path $featSettingsPath) { $s = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText($featSettingsPath)); if ($s -is [System.Collections.IDictionary] -and $s.ContainsKey('updateDismissed')) { $gone = "$($s['updateDismissed'])" } } } catch { }
    $script:featCfg.updateDismissed = $gone
    if ($gone -eq "$($d['latest'])") { return $null }
    $script:updRead = $d
    $d
}
# A colour as the current theme shows it (the theme paints the whole window only when it
# changes, so a colour set later must be the theme's own already).
$updPaint = {
    param($el, $hex)
    $m = $featThemes["$($script:featCfg.theme)"]
    if ($m -and $m[$hex]) { $hex = $m[$hex] }
    if ("$($el.Foreground)" -ne $hex) { $el.Foreground = & $featBrush $hex }
}
$updApply = {
    $d = & $updLook
    $script:updNotice = $d
    $text = ''; $btn = ''; $x = $true; $err = $false
    switch ($script:updState) {
        'busy' { $text = Tr 'Updating...'; $x = $false }
        'restarting' { $text = Tr 'Restarting...'; $x = $false }
        'done' { $text = (Tr ('Updated to {v}. Restart the player to use it.'.Replace('{v}', $script:updVersion))); $btn = 'Restart' }
        'error' { $text = $script:updWords; $err = $true }
        'cmd' { $text = $script:updWords }
        default { if ($d) { $text = (Tr ('Mirror for Claude {v} is out'.Replace('{v}', "$($d['latest'])"))); $btn = 'Update' } }
    }
    if (-not $text) { if ($updStrip.Visibility -ne 'Collapsed') { $updStrip.Visibility = 'Collapsed' }; return }
    if ($updLabel.Text -ne $text) { $updLabel.Text = $text; $updLabel.ToolTip = $text }
    & $updPaint $updLabel $(if ($err) { $updErrHex } else { '#FF9A9A9A' })
    & $updPaint $updBtn $updLinkHex; & $updPaint $updX '#FF9A9A9A'
    $updBtn.Tag = $btn
    if ($btn) { $updBtn.Content = Tr $btn; $updBtn.Visibility = 'Visible' } else { $updBtn.Visibility = 'Collapsed' }
    $updX.Visibility = if ($x) { 'Visible' } else { 'Collapsed' }
    if ($updStrip.Visibility -ne 'Visible') { $updStrip.Visibility = 'Visible' }
}
# Starts the player again once this one has ended (tests replace this).
$updRestart = {
    $me = $PID
    $start = (Join-Path $dir 'start.ps1').Replace("'", "''")
    $code = "Wait-Process -Id $me -Timeout 20 -ErrorAction SilentlyContinue; Stop-Process -Id $me -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 300; & '$start' -Show"
    $command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command `"$code`""
    # Hidden from the first moment (no console window flashes up).
    $hidden = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
    $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $command; ProcessStartupInformation = $hidden }
    if ($r.ReturnValue -ne 0) { throw "the restart helper did not start ($($r.ReturnValue))" }
    & $featNote 'update: restarting the player'
    $window.Close()
}
$updRunUpdate = {
    $d = $script:updNotice
    if (-not $d) { return }
    # Claude Code updates its plugins itself: the command to type, nothing is run.
    if ("$($d['kind'])" -eq 'plugin') {
        $cmd = if ("$($d['command'])") { "$($d['command'])" } else { "$($d['how'])" }
        $script:updState = 'cmd'; $script:updWords = (Tr ('Type this in Claude Code: {x}'.Replace('{x}', $cmd))); & $updApply; return
    }
    if (-not $script:smartNode) { $script:updState = 'error'; $script:updWords = Tr 'Node.js was not found, so it cannot update.'; & $updApply; return }
    $script:updState = 'busy'; & $updApply
    $script:updLatest = "$($d['latest'])"
    & $featRun {
        param($x)
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $x.node
        $psi.Arguments = '"' + $x.js + '" --run'
        $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
        $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
        $psi.EnvironmentVariables['MINI_PLAYER_BRIDGE'] = $x.bridge
        $p = [System.Diagnostics.Process]::Start($psi)
        $err = $p.StandardError.ReadToEndAsync()
        $out = $p.StandardOutput.ReadToEnd(); $p.WaitForExit()
        $out
    } @{ node = $script:smartNode; js = (Join-Path $dir 'update.js'); bridge = (Join-Path $dir 'bridge') } {
        param($out)
        $r = $null
        if ("$out" -ne 'TIMEOUT') { $last = @("$out" -split "`n" | Where-Object { "$_".Trim() }) | Select-Object -Last 1; $r = & $smartParse $last }
        if ($r -and $r['ok']) {
            $script:updState = 'done'
            $script:updVersion = if ("$($r['version'])") { "$($r['version'])" } else { $script:updLatest }
        }
        else {
            $script:updState = 'error'
            $script:updWords = if ($r -and "$($r['words'])") { Tr "$($r['words'])" } elseif ("$out" -eq 'TIMEOUT') { Tr 'The update took too long and was stopped.' } else { Tr 'Could not do it' }
        }
        if ($script:updState -eq 'error') { & $featNote "update: not done: $($script:updWords)" }
        & $updApply
    } 900
}
$updBtn.Add_Click({
        try {
            if ("$($updBtn.Tag)" -eq 'Update') { & $updRunUpdate }
            elseif ("$($updBtn.Tag)" -eq 'Restart') { $script:updState = 'restarting'; & $updApply; & $updRestart }
        }
        catch { $script:updState = 'error'; $script:updWords = "$_"; & $featNote "update: $_"; & $updApply }
    })
$updX.Add_Click({
        try {
            if (-not $script:updState -and $script:updNotice) {
                $script:featCfg.updateDismissed = "$($script:updNotice['latest'])"; & $featSave
            }
            $script:updState = ''; $script:updWords = ''; $script:updStamps = ''
            & $updApply
        }
        catch { & $featNote "update: $_" }
    })
$updTimer = New-Object System.Windows.Threading.DispatcherTimer
$updTimer.Interval = [TimeSpan]::FromSeconds(3)
$updTimer.Add_Tick({ try { & $updApply } catch { & $featNote "update line: $_" } })
$updTimer.Start()
$window.Add_Closed({ try { $updTimer.Stop() } catch { } })
try { & $updApply } catch { & $featNote "update line: $_" }
