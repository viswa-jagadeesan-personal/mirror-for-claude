# Tray icon with a coloured dot (Windows notification area), so the player can
# stay closed while you still see the state. Dot-sourced by features.ps1 after
# usage.ps1. Plain ASCII, no BOM.
#   red     Claude needs you (Allow / a question) or stopped on an error
#   blue    working (or compacting)
#   green   finished in the last 10 minutes
#   grey    nothing going on
# Click: show the player. Right click: open the player, follow a chat that
# needs you, turn the dot off. Setting: trayIcon (on by default).
# Shares the NotifyIcon of the pop-up notices ($script:featTray).

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
if (-not ('MiniPlayerTray.Native' -as [type])) {
    Add-Type -Namespace MiniPlayerTray -Name Native -MemberDefinition '[DllImport("user32.dll")] public static extern bool DestroyIcon(System.IntPtr h);'
}
$trayColours = @{ red = '#F14C4C'; blue = '#3794FF'; green = '#74C991'; grey = '#8A8A8A' }
$script:trayKey = ''; $script:trayIconHandle = [IntPtr]::Zero
$trayEnsure = {
    if (-not $script:featTray) {
        $script:featTray = New-Object System.Windows.Forms.NotifyIcon
        $script:featTray.Text = 'Mirror for Claude'
        $script:featTray.Add_BalloonTipClicked({ & $featShowPlayer })
        $script:featTray.Add_Click({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { & $featShowPlayer } })
    }
    $script:featTray
}
# A 32 px picture: Claude's orange star mark is too fine at 16 px, so a dot
# with a thin dark ring (visible on light and dark task bars).
$trayDraw = {
    param($hex)
    $bmp = New-Object System.Drawing.Bitmap 32, 32
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'; $g.Clear([System.Drawing.Color]::Transparent)
    $g.InterpolationMode = 'HighQualityBicubic'
    $c = [System.Drawing.ColorTranslator]::FromHtml($hex)
    # The Mirror for Claude logo, with the state as a dot in its corner.
    $logoFile = Join-Path $dir 'web_assets\logo-64.png'
    if (Test-Path $logoFile) {
        $logo = [System.Drawing.Image]::FromFile($logoFile)
        $g.DrawImage($logo, 0, 0, 32, 32); $logo.Dispose()
        $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(230, 30, 30, 30))), 16, 16, 16, 16)
        $g.FillEllipse((New-Object System.Drawing.SolidBrush $c), 18, 18, 12, 12)
    } else {
        $g.FillEllipse((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(150, 0, 0, 0))), 3, 3, 26, 26)
        $g.FillEllipse((New-Object System.Drawing.SolidBrush $c), 5, 5, 22, 22)
    }
    $g.Dispose()
    $h = $bmp.GetHicon(); $bmp.Dispose()
    $icon = [System.Drawing.Icon]::FromHandle($h)
    @{ icon = $icon; handle = $h }
}
$trayState = {
    $list = @($script:chatsList)
    $need = @($list | Where-Object { "$($_.state)" -in 'approval', 'failed' })
    $busy = @($list | Where-Object { "$($_.state)" -in 'working', 'compacting' })
    $done = @($list | Where-Object { "$($_.state)" -eq 'done' })
    $asking = ($permBox -and $permBox.Visibility -eq 'Visible') -or ($script:question -and -not $script:answered)
    $colour = if ($need.Count -or $asking) { 'red' } elseif ($busy.Count) { 'blue' } elseif ($done.Count) { 'green' } else { 'grey' }
    $words = @()
    if ($need.Count -or $asking) { $nNeed = [Math]::Max($need.Count, [int]$asking); $words += (Tr $(if ($nNeed -le 1) { '{n} needs you' } else { '{n} need you' })).Replace('{n}', "$nNeed") }
    if ($busy.Count) { $words += (Tr '{n} working').Replace('{n}', "$($busy.Count)") }
    if ($done.Count) { $words += (Tr '{n} just finished').Replace('{n}', "$($done.Count)") }
    if ($script:usageTiny -ne $null) { $words += (Tr 'week {n}%').Replace('{n}', "$($script:usageTiny)") }
    $text = 'Claude: ' + $(if ($words.Count) { $words -join ', ' } else { Tr 'nothing going on' })
    @{ colour = $colour; text = $text; need = $need }
}
$trayMenu = New-Object System.Windows.Forms.ContextMenuStrip
$trayRender = {
    if (-not $script:featCfg.trayIcon) {
        if ($script:featTray -and -not $script:featCfg.toast) { $script:featTray.Visible = $false }
        $script:trayKey = ''; return
    }
    $s = & $trayState
    $tray = & $trayEnsure
    $key = "$($s.colour)|$($s.text)|$(@($s.need | ForEach-Object { $_.id }) -join ',')"
    if ($key -eq $script:trayKey -and $tray.Visible) { return }
    $script:trayKey = $key
    $pic = & $trayDraw $trayColours[$s.colour]
    $tray.Icon = $pic.icon
    # The old picture's handle is freed (GetHicon makes a new one each time).
    if ($script:trayIconHandle -ne [IntPtr]::Zero) { [void][MiniPlayerTray.Native]::DestroyIcon($script:trayIconHandle) }
    $script:trayIconHandle = $pic.handle
    # A tray tooltip holds at most 63 characters.
    $tray.Text = if ($s.text.Length -gt 63) { $s.text.Substring(0, 60) + '...' } else { $s.text }
    $trayMenu.Items.Clear()
    [void]$trayMenu.Items.Add((Tr 'Open the player'), $null, { & $featShowPlayer })
    if ($welcomeOpen) { [void]$trayMenu.Items.Add((Tr 'Welcome tour'), $null, { & $featShowPlayer; & $welcomeOpen }) }
    foreach ($c in @($s.need | Select-Object -First 5)) {
        $item = $trayMenu.Items.Add("$(& $featShort "$($c.title)" 40) - $(& $featShort (Tr "$($c.activity)") 30)", $null, { param($sender, $e) & $featShowPlayer; & $chatsFollow "$($sender.Tag)" })
        $item.Tag = "$($c.path)"
    }
    [void]$trayMenu.Items.Add('-')
    [void]$trayMenu.Items.Add((Tr 'Hide this dot (Settings turns it on again)'), $null, { $script:featCfg.trayIcon = $false; & $featSave; & $trayRender })
    $tray.ContextMenuStrip = $trayMenu
    $tray.Visible = $true
}
$trayTimer = New-Object System.Windows.Threading.DispatcherTimer
$trayTimer.Interval = [TimeSpan]::FromMilliseconds(1000)
$trayTimer.Add_Tick({ try { & $trayRender } catch { & $featNote "tray: $_" } })
$trayTimer.Start()
$window.Add_Closed({
        try { $trayTimer.Stop() } catch { }
        try { if ($script:trayIconHandle -ne [IntPtr]::Zero) { [void][MiniPlayerTray.Native]::DestroyIcon($script:trayIconHandle) } } catch { }
    })
