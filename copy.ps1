# Copy buttons, as in Claude's panel in VS Code (read from its code and
# style sheet on 2026-11-06):
#   - a code block in a reply: a 24 px square at its top right (4 px in),
#     editor background, input border, 4 px corners; shows on hover
#   - the IN box of a command step: the same button; copies the WHOLE
#     command, not only the four lines shown
#   - "Copy response" under Claude's last reply of a turn: 20 px, no
#     background until hovered
# The icon is Claude's own (a 20x20 clipboard); after a click it shows
# Claude's tick for 2 seconds. Fades in over 0.15 s, as there.
# features.ps1 dot-sources this file. Keep it plain ASCII with no BOM.

$copyIconData = 'M15.988 3.012A2.25 2.25 0 0 1 18 5.25v6.5A2.25 2.25 0 0 1 15.75 14H13.5v-3.379a3 3 0 0 0-.879-2.121l-3.12-3.121a3 3 0 0 0-1.402-.791 2.252 2.252 0 0 1 1.913-1.576A2.25 2.25 0 0 1 12.25 1h1.5a2.25 2.25 0 0 1 2.238 2.012ZM11.5 3.25a.75.75 0 0 1 .75-.75h1.5a.75.75 0 0 1 .75.75v.25h-3v-.25Z M3.5 6A1.5 1.5 0 0 0 2 7.5v9A1.5 1.5 0 0 0 3.5 18h7a1.5 1.5 0 0 0 1.5-1.5v-5.879a1.5 1.5 0 0 0-.44-1.06L8.44 6.439A1.5 1.5 0 0 0 7.378 6H3.5Z'
$copyTickData = 'M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z'
$copyGeo = [System.Windows.Media.Geometry]::Parse("F1 $copyIconData"); $copyGeo.Freeze()
$tickGeo = [System.Windows.Media.Geometry]::Parse("F1 $copyTickData"); $tickGeo.Freeze()
# Visual Studio Dark: editor background, input border, description text,
# toolbar hover (#5A5D5E at 31% over the editor background).
$copyLook = @{ back = '#FF1E1E1E'; edge = '#FF474747'; icon = '#FFA1A1A1'; iconHover = '#FFCCCCCC'; hover = '#FF313233' }

$copyLayer = New-Object System.Windows.Controls.Canvas
$copyLayer.ClipToBounds = $true
[System.Windows.Controls.Grid]::SetRow($copyLayer, 3)
[System.Windows.Controls.Panel]::SetZIndex($copyLayer, 4)
try { [void]$ui.ClaudeBox.Parent.Children.Add($copyLayer) } catch { & $featNote "copy buttons could not be placed: $_" }

$copyBtn = New-Object System.Windows.Controls.Border
$copyBtn.CornerRadius = 4; $copyBtn.Cursor = 'Hand'; $copyBtn.Visibility = 'Collapsed'; $copyBtn.Opacity = 0
$copyIcon = New-Object System.Windows.Shapes.Path
# Claude's icons are drawn on a 20 x 20 grid: scaled, not stretched, so
# they keep their exact shape (0.7 = 14 px, 0.8 = 16 px).
$copyScale = New-Object System.Windows.Media.ScaleTransform(0.7, 0.7)
$copyIcon.Width = 14; $copyIcon.Height = 14; $copyIcon.Stretch = 'None'; $copyIcon.RenderTransform = $copyScale; $copyIcon.Data = $copyGeo
$copyBtn.Child = $copyIcon
[void]$copyLayer.Children.Add($copyBtn)
$script:copyTarget = $null; $script:copyKey = ''; $script:copyDoneUntil = [datetime]::MinValue

$copyStyle = {
    param($kind, $hover)
    if ($kind -eq 'response') {
        # 20 px, no edge; the background only while the mouse is on it.
        $copyBtn.Width = 20; $copyBtn.Height = 20; $copyBtn.Padding = '2'; $copyBtn.BorderThickness = 0
        $copyBtn.Background = if ($hover) { & $featBrush $copyLook.back } else { [System.Windows.Media.Brushes]::Transparent }
        $copyIcon.Width = 16; $copyIcon.Height = 16; $copyScale.ScaleX = 0.8; $copyScale.ScaleY = 0.8
    }
    else {
        $copyBtn.Width = 24; $copyBtn.Height = 24; $copyBtn.Padding = '4'; $copyBtn.BorderThickness = 1
        $copyBtn.Background = & $featBrush $(if ($hover) { $copyLook.hover } else { $copyLook.back })
        $copyBtn.BorderBrush = & $featBrush $copyLook.edge
        $copyIcon.Width = 14; $copyIcon.Height = 14; $copyScale.ScaleX = 0.7; $copyScale.ScaleY = 0.7
    }
    $copyIcon.Fill = & $featBrush $(if ($hover) { $copyLook.iconHover } else { $copyLook.icon })
    $copyBtn.ToolTip = switch ($kind) { 'response' { 'Copy response' } 'command' { 'Copy command' } default { 'Copy code' } }
    $map = $featThemes["$($script:featCfg.theme)"]
    if ($map) { & $featPaint $copyBtn $map }
}

$copyFade = {
    param([double]$to)
    $a = New-Object System.Windows.Media.Animation.DoubleAnimation($to, [TimeSpan]::FromMilliseconds(150))
    $copyBtn.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $a)
}
$copyHide = {
    if ($copyBtn.Visibility -ne 'Visible') { return }
    $script:copyTarget = $null; $script:copyKey = ''
    $copyBtn.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $null); $copyBtn.Opacity = 0; $copyBtn.Visibility = 'Collapsed'
}
$copyShow = {
    param($target, [double]$x, [double]$y)
    $key = "$($target.kind)|$([int]$x)|$([int]$y)|$($target.text.Length)"
    [System.Windows.Controls.Canvas]::SetLeft($copyBtn, $x); [System.Windows.Controls.Canvas]::SetTop($copyBtn, $y)
    $script:copyTarget = $target
    if ($key -eq $script:copyKey) { return }
    $script:copyKey = $key
    if ((Get-Date) -gt $script:copyDoneUntil) { $copyIcon.Data = $copyGeo }
    & $copyStyle $target.kind $false
    $copyBtn.Visibility = 'Visible'
    & $copyFade 1
}

# Whether a reply is Claude's last of its turn (VS Code puts "Copy
# response" only there): nothing but notes until your next message.
$copyIsLastOfTurn = {
    param($index)
    for ($j = $index + 1; $j -lt $script:chat.Count; $j++) {
        $k = $script:chat[$j].kind
        if ($k -eq 'user') { return $true }
        if ($k -in 'claude', 'tool') { return $false }
    }
    -not $script:working
}

# What is under the mouse: a code block, a command's IN box, or a reply.
$copyFind = {
    param($e)
    $src = $e.OriginalSource
    if (-not $src) { return $null }
    # Walk up to the row of the conversation, noting the parts passed.
    $node = $src; $row = $null; $inGrid = $null; $rich = $null; $para = $null
    while ($node -and -not [object]::ReferenceEquals($node, $ui.ChatPanel)) {
        if (-not $para -and $node -is [System.Windows.Documents.Paragraph]) { $para = $node }
        if (-not $rich -and $node -is [System.Windows.Controls.RichTextBox]) { $rich = $node }
        if (-not $inGrid -and $node -is [System.Windows.Controls.Grid] -and $node.Children.Count -ge 2 -and
            $node.Children[0] -is [System.Windows.Controls.TextBlock] -and $node.Children[0].Text -eq 'IN') { $inGrid = $node }
        $row = $node
        $node = if ($node -is [System.Windows.Media.Visual]) { [System.Windows.Media.VisualTreeHelper]::GetParent($node) } else { [System.Windows.LogicalTreeHelper]::GetParent($node) }
    }
    if (-not $node) { return $null }
    $index = if ($row -is [System.Windows.UIElement]) { $ui.ChatPanel.Children.IndexOf($row) } else { -1 }
    if ($index -lt 0 -or $index -ge $script:chat.Count) { return $null }
    $item = $script:chat[$index]
    if ($inGrid -and $item.kind -eq 'tool') {
        $text = if ($item.fullInput) { "$($item.fullInput)" } else { "$($item.input)" }
        $p = $inGrid.TranslatePoint((New-Object System.Windows.Point(($inGrid.ActualWidth - 28), 4)), $copyLayer)
        return @{ target = @{ kind = 'command'; text = $text }; x = $p.X; y = $p.Y }
    }
    if ($rich) {
        if (-not $para) {
            $tp = $rich.GetPositionFromPoint($e.GetPosition($rich), $true)
            if ($tp) { $para = $tp.Paragraph }
        }
        if ($para -and $para.Background -and "$($para.FontFamily)" -eq "$codeFont") {
            $top = $para.ContentStart.GetCharacterRect('Forward').Top - $para.Padding.Top
            $p = $rich.TranslatePoint((New-Object System.Windows.Point(($rich.ActualWidth - $rich.Padding.Right - 28), ($top + 4))), $copyLayer)
            $code = (New-Object System.Windows.Documents.TextRange($para.ContentStart, $para.ContentEnd)).Text
            return @{ target = @{ kind = 'code'; text = $code.TrimEnd("`r", "`n") }; x = $p.X; y = $p.Y }
        }
    }
    if ($item.kind -eq 'claude' -and (& $copyIsLastOfTurn $index)) {
        # Below the reply, where its text starts (after the dot column).
        $p = $row.TranslatePoint((New-Object System.Windows.Point(21, ($row.ActualHeight - 6))), $copyLayer)
        return @{ target = @{ kind = 'response'; text = $(if ($item.full) { "$($item.full)" } else { "$($item.text)" }) }; x = $p.X; y = $p.Y }
    }
    $null
}

$script:copyLastMove = [datetime]::MinValue
$ui.ClaudeBox.Add_PreviewMouseMove({
        param($s, $e)
        try {
            if ($copyBtn.IsMouseOver) { & $copyStyle $script:copyTarget.kind $true; return }
            if (((Get-Date) - $script:copyLastMove).TotalMilliseconds -lt 25) { return }
            $script:copyLastMove = Get-Date
            $found = & $copyFind $e
            if ($found) { & $copyShow $found.target $found.x $found.y } else { & $copyHide }
        }
        catch { & $featNote "copy button: $_" }
    })
$ui.ClaudeBox.Add_MouseLeave({ if (-not $copyBtn.IsMouseOver) { & $copyHide } })
$copyBtn.Add_MouseLeave({ if ($script:copyTarget) { & $copyStyle $script:copyTarget.kind $false }; if (-not $ui.ClaudeBox.IsMouseOver) { & $copyHide } })
$ui.ClaudeScroll.Add_ScrollChanged({ param($s, $e) if ($e.VerticalChange) { & $copyHide } })

$copyDo = {
    param($text)
    $why = ''
    for ($n = 0; $n -lt 5; $n++) {
        try { [System.Windows.Clipboard]::SetText("$text"); return $true } catch { $why = "$_"; Start-Sleep -Milliseconds 30 }
    }
    & $featNote "copy: the clipboard refused 5 times: $why"
    $false
}
$copyBtn.Add_MouseLeftButtonUp({
        param($s, $e)
        $e.Handled = $true
        $t = $script:copyTarget
        if (-not $t) { return }
        if (& $copyDo $t.text) {
            # Claude's tick for 2 seconds, then the copy icon again.
            $copyIcon.Data = $tickGeo; $script:copyDoneUntil = (Get-Date).AddSeconds(2)
            $copyTick = New-Object System.Windows.Threading.DispatcherTimer
            $copyTick.Interval = [TimeSpan]::FromSeconds(2)
            # A second copy within the 2 s keeps its own full 2 s of tick.
            $copyTick.Add_Tick({ param($tm) $tm.Stop(); if ((Get-Date) -ge $script:copyDoneUntil.AddMilliseconds(-100)) { $copyIcon.Data = $copyGeo } })
            $copyTick.Start()
        }
        else { & $say 'Could not copy: the clipboard is busy.' }
    })
$copyBtn.Add_PreviewMouseLeftButtonDown({ param($s, $e) $e.Handled = $true; $copyBtn.Opacity = 0.7 })
$copyBtn.Add_PreviewMouseLeftButtonUp({ $copyBtn.Opacity = 1 })
& $featNote 'copy buttons loaded'
