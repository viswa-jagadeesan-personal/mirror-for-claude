# The timeline in the Windows window (Phase 5, "a player you can rewind"): every
# moment that matters in the followed chat - what you asked, steps that changed
# files, failed steps, finished answers - in a small window; click one to jump to
# it in the conversation; at one of your messages "Put files back to how they were
# here" opens Undo with the snapshot of that moment chosen (it shows what would
# change first). Same rules as timeline.js (browser and terminal).
# Dot-sourced by features.ps1 after help.ps1. Plain ASCII, no BOM.

$tlEdits = @('Edit', 'MultiEdit', 'Write', 'NotebookEdit')
$tlLabel = @{ ask = 'You asked'; edit = 'Files changed'; fail = 'A step failed'; done = 'Claude answered' }
$tlColor = @{ ask = '#FF3794FF'; edit = '#FFD97757'; fail = '#FFF14C4C'; done = '#FF89D185' }
$tlMarks = {
    param($items)
    $list = @($items); $out = New-Object System.Collections.ArrayList
    for ($i = 0; $i -lt $list.Count; $i++) {
        $it = $list[$i]; $k = "$($it.kind)"
        if ($k -eq 'user') { [void]$out.Add(@{ index = $i; kind = 'ask' }) }
        elseif ($k -eq 'tool' -and $it.failed) { [void]$out.Add(@{ index = $i; kind = 'fail' }) }
        elseif ($k -eq 'tool' -and $tlEdits -contains "$($it.name)") { [void]$out.Add(@{ index = $i; kind = 'edit' }) }
        elseif ($k -eq 'claude') {
            $next = $null; for ($j = $i + 1; $j -lt $list.Count; $j++) { if ("$($list[$j].kind)" -ne 'thought') { $next = $list[$j]; break } }
            if (-not $next -or "$($next.kind)" -eq 'user') { [void]$out.Add(@{ index = $i; kind = 'done' }) }
        }
    }
    , $out
}
$tlJump = {
    param([int]$index)
    if ($index -lt 0 -or $index -ge $ui.ChatPanel.Children.Count) { return }
    $script:stick = $false
    $row = $ui.ChatPanel.Children[$index]
    try { $row.BringIntoView() } catch { }
}
$script:tlWin = $null
$tlOpen = {
    if ($script:tlWin -and $script:tlWin.IsVisible) { $script:tlWin.Close(); return }
    $marks = & $tlMarks $script:chat
    if ($marks.Count -lt 1) { & $say 'The timeline shows once a chat has a few steps.'; return }
    $w = & $smartWindow (Tr 'Timeline') 420 520
    $w.Name = 'Timeline'
    $dock = New-Object System.Windows.Controls.DockPanel; $dock.Margin = '12'
    $head = & $featText (Tr 'Click a moment to jump to it. At one of your messages you can put the files back to how they were then.') 12 '#FFA1A1A1'; $head.TextWrapping = 'Wrap'; $head.Margin = '0,0,0,8'
    [System.Windows.Controls.DockPanel]::SetDock($head, 'Top'); [void]$dock.Children.Add($head)
    $foot = New-Object System.Windows.Controls.StackPanel; $foot.Orientation = 'Horizontal'; $foot.Margin = '0,8,0,0'
    [System.Windows.Controls.DockPanel]::SetDock($foot, 'Bottom')
    $back = & $featButton (Tr 'Put files back to how they were here') '#FF3C3C3C' { $m = $script:tlPicked; if (-not $m) { return }; $script:smartUndoWant = "$($script:chat[$m.index].time)"; & $smartOpenUndo }
    $back.Name = 'TimelineBack'; $back.IsEnabled = $false
    $now = & $featButton (Tr 'Back to now') '#FF3C3C3C' { $script:stick = $true; try { $ui.ClaudeScroll.ScrollToEnd() } catch { }; $script:tlWin.Close() }
    [void]$foot.Children.Add($back); [void]$foot.Children.Add($now); [void]$dock.Children.Add($foot)
    $lb = New-Object System.Windows.Controls.ListBox; $lb.Name = 'TimelineList'
    $lb.Background = & $featBrush '#FF1E1E1E'; $lb.Foreground = & $featBrush '#FFCCCCCC'; $lb.BorderBrush = & $featBrush '#FF474747'
    # The first rows come with the window, the rest right after it is drawn (a long chat has hundreds).
    & $tlRows @{ lb = $lb; marks = $marks; from = 0; to = 25 }
    $lb.Add_SelectionChanged({
            param($s, $e)
            $li = $s.SelectedItem; if (-not $li) { return }
            $m = $li.Tag; $script:tlPicked = $m
            & $tlJump $m.index
            $b = $script:tlWin.Content.Children | Where-Object { $_ -is [System.Windows.Controls.StackPanel] } | Select-Object -First 1
            if ($b) { $b.Children[0].IsEnabled = ($m.kind -eq 'ask' -and "$($script:chat[$m.index].time)") }
        })
    [void]$dock.Children.Add($lb)
    $w.Content = $dock
    if ($featThemes -and $featThemes["$($script:featCfg.theme)"]) { & $featPaint $w $featThemes["$($script:featCfg.theme)"] }
    $script:tlWin = $w; $script:tlPicked = $null
    $w.Show(); [void]$w.Activate()
    if ($marks.Count -gt 25) {
        $rest = @{ lb = $lb; marks = $marks; from = 25; to = $marks.Count; w = $w }
        if ($featAfterShow) { & $featAfterShow { param($x) & $tlRows $x; if ($featThemes -and $featThemes["$($script:featCfg.theme)"]) { & $featPaint $x.w $featThemes["$($script:featCfg.theme)"] } } $rest } else { & $tlRows $rest }
    }
}
# Rows $x.from .. $x.to - 1 of the timeline's list.
$tlRows = {
    param($x)
    for ($k = $x.from; $k -lt [Math]::Min($x.to, $x.marks.Count); $k++) {
        $m = $x.marks[$k]
        $it = $script:chat[$m.index]
        $row = New-Object System.Windows.Controls.StackPanel; $row.Orientation = 'Horizontal'
        $dot = New-Object System.Windows.Shapes.Rectangle; $dot.Width = 4; $dot.Height = 12; $dot.Fill = & $featBrush $tlColor[$m.kind]; $dot.Margin = '0,0,8,0'; $dot.VerticalAlignment = 'Center'
        $when = ''; $t = [datetime]::MinValue; if ($it.time -and [datetime]::TryParse("$($it.time)", [ref]$t)) { $when = "$(& $smartClock $it.time)  " }
        $words = "$($it.text)" -replace '\s+', ' '; if ($words.Length -gt 60) { $words = $words.Substring(0, 57) + '...' }
        $label = & $featText "$when$(Tr $tlLabel[$m.kind])$(if ($words) { ': ' + $words })" 12 '#FFCCCCCC'
        [void]$row.Children.Add($dot); [void]$row.Children.Add($label)
        $li = New-Object System.Windows.Controls.ListBoxItem; $li.Content = $row; $li.Tag = $m
        [void]$x.lb.Items.Add($li)
    }
}
if ($catalogAct) { $catalogAct['timeline'] = { & $tlOpen } }
