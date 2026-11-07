# Weekly usage bar (design: Figma "Mini player everywhere", section 5).
# Dot-sourced by features.ps1 after smart.ps1. Plain ASCII, no BOM.
#
# Right under the top bar: "Weekly (7 day)" on the left, the percent on the
# right, and a 4 px bar whose orange part is the used share of the plan's
# 7-day limit, filling from left to right (1% = a sliver, 50% = the middle,
# 100% = full). The numbers come from limits.js (started inside
# sessions_scan.js), which writes bridge\limits.json at most every 5 minutes.
# No numbers (API key users, no login, offline for hours) = no bar.
#
# The tiny bar shows the same as "93%" and a small bar inside its pill.
# Setting: usageBar (settings window, "Show the weekly usage bar").

# Own colours, one step away from the player's usual ones, so a theme can
# swap them without touching anything else: the track (#3C3C3D, the message
# box's #3C3C3C turns white in the light theme) and the orange (#D97758, the
# star's #D97757 stays orange in high contrast).
$usageTrackHex = '#FF3C3C3D'; $usageFillHex = '#FFD97758'
$featThemes.light[$usageTrackHex] = '#FFDDDDDD'
$featThemes.contrast[$usageTrackHex] = '#FF6F6F6F'
$featThemes.contrast[$usageFillHex] = '#FFF38518'

$usageStrip = New-Object System.Windows.Controls.StackPanel
$usageStrip.Margin = '12,2,12,8'; $usageStrip.Visibility = 'Collapsed'; $usageStrip.Background = & $featBrush '#00000000'
$usageRow = New-Object System.Windows.Controls.DockPanel
$usageRow.LastChildFill = $true; $usageRow.Margin = '0,0,0,5'
$usagePct = & $featText '' 11 '#FFCCCCCC'
$usagePct.TextWrapping = 'NoWrap'; $usagePct.Margin = '8,0,0,0'
[System.Windows.Controls.DockPanel]::SetDock($usagePct, 'Right')
[void]$usageRow.Children.Add($usagePct)
$usageLabel = & $featText 'Weekly (7 day)' 11 '#FF9A9A9A'
$usageLabel.TextWrapping = 'NoWrap'; $usageLabel.TextTrimming = 'CharacterEllipsis'
[void]$usageRow.Children.Add($usageLabel)
[void]$usageStrip.Children.Add($usageRow)
$usageTrack = New-Object System.Windows.Controls.Border
$usageTrack.Height = 4; $usageTrack.CornerRadius = 2; $usageTrack.Background = & $featBrush $usageTrackHex
$usageFill = New-Object System.Windows.Controls.Border
$usageFill.Height = 4; $usageFill.CornerRadius = 2; $usageFill.Background = & $featBrush $usageFillHex
$usageFill.HorizontalAlignment = 'Left'; $usageFill.Width = 0
$usageTrack.Child = $usageFill
[void]$usageStrip.Children.Add($usageTrack)

$script:usageUsed = -1
$usageSize = {
    if ($script:usageUsed -lt 0) { return }
    $w = $usageTrack.ActualWidth
    if ($w -le 0) { return }
    # 0% = empty; anything above stays visible as a 3 px sliver.
    $usageFill.Width = if ($script:usageUsed -le 0) { 0 } else { [Math]::Max(3, [Math]::Round($w * $script:usageUsed / 100)) }
}
$usageTrack.Add_SizeChanged({ try { & $usageSize } catch { } })

# Put it right under the top bar: the bar and the strip share row 0.
try {
    $usageTop = $ui.TitleText.Parent.Parent      # TitleText -> Grid -> top bar Border
    $usageRoot = $usageTop.Parent
    $usageAt = $usageRoot.Children.IndexOf($usageTop)
    $usageRoot.Children.Remove($usageTop)
    $usageHolder = New-Object System.Windows.Controls.StackPanel
    [System.Windows.Controls.Grid]::SetRow($usageHolder, 0)
    [void]$usageHolder.Children.Add($usageTop)
    [void]$usageHolder.Children.Add($usageStrip)
    $usageRoot.Children.Insert($usageAt, $usageHolder)
}
catch { & $featNote "usage bar could not be placed: $_" }

# "today 13:30" / "Mon 09:00" in the computer's own clock style.
$usageWhen = {
    param($iso)
    try { $d = ([datetime]::Parse("$iso", [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind)).ToLocalTime() } catch { return '' }
    $t = $d.ToString([Globalization.CultureInfo]::CurrentCulture.DateTimeFormat.ShortTimePattern)
    if ($d.Date -eq (Get-Date).Date) { "today $t" } else { "$($d.ToString('ddd')) $t" }
}
$usageFile = Join-Path $dir 'bridge\limits.json'
$script:usageStamp = [datetime]::MinValue; $script:usageData = $null
$usageRead = {
    # Read only when the file changed; decide "too old" and "has reset" each time.
    $stamp = [datetime]::MinValue
    try { if (Test-Path $usageFile) { $stamp = [System.IO.File]::GetLastWriteTimeUtc($usageFile) } } catch { }
    if ($stamp -ne $script:usageStamp) {
        $script:usageStamp = $stamp
        $script:usageData = $null
        try { if ($stamp -ne [datetime]::MinValue) { $script:usageData = [System.IO.File]::ReadAllText($usageFile) | ConvertFrom-Json } } catch { & $featNote "usage: $_" }
    }
    $d = $script:usageData
    if (-not $d -or -not $d.time -or -not $d.seven_day) { return $null }
    $now = [datetime]::UtcNow
    try { if (($now - [datetime]::Parse("$($d.time)", [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind).ToUniversalTime()).TotalHours -gt 6) { return $null } } catch { return $null }
    $w = $d.seven_day
    if ($w.resets_at) { try { if ([datetime]::Parse("$($w.resets_at)", [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind).ToUniversalTime() -lt $now) { return $null } } catch { } }
    $d
}
$script:usageKey = ''
$usageApply = {
    $d = if ($script:featCfg.usageBar) { & $usageRead } else { $null }
    if (-not $d) {
        if ($usageStrip.Visibility -ne 'Collapsed') { $usageStrip.Visibility = 'Collapsed' }
        $script:usageUsed = -1; $script:usageTiny = $null; return
    }
    $p = [Math]::Max(0, [Math]::Min(100, [int][Math]::Round([double]$d.seven_day.used)))
    $script:usageTiny = $p
    $capStamp = ''; try { $capStamp = [System.IO.File]::GetLastWriteTimeUtc((Join-Path $dir 'bridge\caps.json')).Ticks } catch { }
    $key = "$p|$($d.seven_day.resets_at)|$($d.time)|$(if ($d.five_hour) { $d.five_hour.used })|$capStamp"
    if ($usageStrip.Visibility -ne 'Visible') { $usageStrip.Visibility = 'Visible' }
    if ($key -eq $script:usageKey) { return }
    $script:usageKey = $key
    $script:usageUsed = $p
    $usagePct.Text = "$p%"
    & $usageSize
    $tip = "Weekly limit (7 days): $p% used, $(100 - $p)% left"
    if ($d.seven_day.resets_at) { $tip += "`n" + (Tr 'Resets {t}').Replace('{t}', "$(& $usageWhen $d.seven_day.resets_at)") }
    if ($d.five_hour) { $tip += "`n5-hour window: $($d.five_hour.used)% used"; if ($d.five_hour.resets_at) { $tip += ", resets $(& $usageWhen $d.five_hour.resets_at)" } }
    # Spending caps (caps.js via the scanner's bridge\caps.json): amber near a
    # cap, red at it, the reason in the tooltip.
    $cap = $null; try { $cf = Join-Path $dir 'bridge\caps.json'; if (Test-Path $cf) { $cap = [System.IO.File]::ReadAllText($cf) | ConvertFrom-Json } } catch { }
    $over = @($cap.over | Where-Object { $_ }); $warn = @($cap.warn | Where-Object { $_ })
    $usageFill.Background = & $featBrush $(if ($over.Count) { '#FFF14C4D' } elseif ($warn.Count) { '#FFCCA701' } else { $usageFillHex })
    $usageLabel.Text = if ($over.Count) { 'Weekly (7 day) - cap reached' } else { 'Weekly (7 day)' }
    if ($cap -and $null -ne $cap.today) { $tip += "`nUsed today: $($cap.today)% of the week" }
    if ($over.Count) { $tip += "`nCap reached: $($over -join '; ')$(if ($cap.action -eq 'stop') { ' - steps are stopped' } else { ' - Claude asks before each step' })" }
    elseif ($warn.Count) { $tip += "`nNear a cap: $($warn -join '; ')" }
    $tip += "`nUpdated $((& $usageWhen $d.time) -replace '^today ', '')"
    $usageStrip.ToolTip = $tip
    $script:tinyKey = ''     # the tiny bar shows the new percent too
}
$usageTimer = New-Object System.Windows.Threading.DispatcherTimer
$usageTimer.Interval = [TimeSpan]::FromSeconds(3)
$usageTimer.Add_Tick({ try { & $usageApply } catch { & $featNote "usage: $_" } })
$usageTimer.Start()
$window.Add_Closed({ try { $usageTimer.Stop() } catch { } })
try { & $usageApply } catch { & $featNote "usage: $_" }
