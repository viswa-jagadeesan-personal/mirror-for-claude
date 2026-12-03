# Talking to the right place (Phase 8) in the Windows window:
#   - "Sending to: <project>" above the message box; when the followed chat changed
#     while you were typing, the first Enter only warns (the second sends);
#   - quick replies as chips above the box (setting quickReplies; click = send);
#   - the prompt library (prompts_library.json): a message with a blank (___) to fill,
#     put in the box with the blank selected.
# Same rules as the browser (mirror_web_send.js) and the terminal (mirror_menu.js).
# Dot-sourced by features.ps1 after timeline.ps1. Plain ASCII, no BOM.

$sendProject = { $c = "$script:featCwd"; if ($c) { Split-Path $c -Leaf } else { '' } }
$sendBar = New-Object System.Windows.Controls.StackPanel; $sendBar.Name = 'SendBar'; $sendBar.Margin = '2,0,0,4'
$sendTo = & $featText '' 11 '#FF9A9A9A'; $sendTo.Name = 'LangSkip'; $sendTo.TextTrimming = 'CharacterEllipsis'
$sendChips = New-Object System.Windows.Controls.WrapPanel; $sendChips.Name = 'QuickReplies'; $sendChips.Margin = '0,2,0,0'
# Minimize / show the quick replies: an arrow at the right end of the
# "Sending to" line, drawn like the chat list's (setting repliesFolded).
$sendFold = New-Object System.Windows.Controls.Border; $sendFold.Name = 'RepliesFold'
$sendFold.Width = 18; $sendFold.Height = 15; $sendFold.CornerRadius = 3; $sendFold.Margin = '4,0,2,0'; $sendFold.Cursor = 'Hand'
$sendFold.Background = & $featBrush '#00000000'; $sendFold.VerticalAlignment = 'Center'
$sendFoldArrow = New-Object System.Windows.Shapes.Path
$sendFoldArrow.Stroke = & $featBrush '#FF9A9A9A'; $sendFoldArrow.StrokeThickness = 1.4
$sendFoldArrow.StrokeStartLineCap = 'Round'; $sendFoldArrow.StrokeEndLineCap = 'Round'; $sendFoldArrow.StrokeLineJoin = 'Round'
$sendFoldArrow.HorizontalAlignment = 'Center'; $sendFoldArrow.VerticalAlignment = 'Center'
$sendFold.Child = $sendFoldArrow
$sendFold.Add_MouseEnter({ param($s, $e) $s.Background = & $featBrush '#40808080' })
$sendFold.Add_MouseLeave({ param($s, $e) $s.Background = & $featBrush '#00000000' })
$sendShowFold = {
    $folded = [bool]$script:featCfg.repliesFolded
    $sendFoldArrow.Data = [System.Windows.Media.Geometry]::Parse($(if ($folded) { 'M0,0 L4,4 L8,0' } else { 'M0,4 L4,0 L8,4' }))
    $sendFold.ToolTip = Tr $(if ($folded) { 'Show the quick replies' } else { 'Minimize the quick replies' })
    $sendChips.Visibility = $(if (-not $folded -and $sendChips.Children.Count) { 'Visible' } else { 'Collapsed' })
    $sendFold.Visibility = $(if ($sendChips.Children.Count) { 'Visible' } else { 'Collapsed' })
}
$sendFold.Add_MouseLeftButtonUp({
        param($s, $e)
        $e.Handled = $true
        $script:featCfg.repliesFolded = -not [bool]$script:featCfg.repliesFolded
        & $featSave
        & $sendShowFold
    })
$sendHead = New-Object System.Windows.Controls.DockPanel; $sendHead.LastChildFill = $true
[System.Windows.Controls.DockPanel]::SetDock($sendFold, 'Right')
[void]$sendHead.Children.Add($sendFold); [void]$sendHead.Children.Add($sendTo)
[void]$sendBar.Children.Add($sendHead); [void]$sendBar.Children.Add($sendChips)
try {
    $holder = $ui.InputBorder.Parent
    $at = $holder.Children.IndexOf($ui.InputBorder)
    $holder.Children.Insert($at, $sendBar)
}
catch { & $featNote "send bar: $_" }

$script:sendChipsKey = ''
$sendDrawChips = {
    $list = @($script:featCfg.quickReplies); if (-not $script:featCfg.ContainsKey('quickReplies')) { $list = @('Yes, continue', 'Explain more', 'Stop and summarise', 'Run the tests') }
    $key = ($list -join '|') + "|$script:langNow"
    if ($key -eq $script:sendChipsKey) { return }
    $script:sendChipsKey = $key
    $sendChips.Children.Clear()
    foreach ($q in $list | Select-Object -First 8) {
        if (-not "$q".Trim()) { continue }
        $b = New-Object System.Windows.Controls.Button; $b.Content = Tr "$q"; $b.Tag = "$q"
        $b.Padding = '8,1,8,2'; $b.Margin = '0,0,4,2'; $b.FontSize = 11; $b.Cursor = 'Hand'
        $b.Background = & $featBrush '#FF303031'; $b.Foreground = & $featBrush '#FFCCCCCC'; $b.BorderBrush = & $featBrush '#FF474747'
        $b.ToolTip = (Tr 'Send this to Claude now')
        $b.Add_Click({ param($s, $e) $ui.MessageInput.Text = "$($s.Tag)"; & $sendMessage })
        [void]$sendChips.Children.Add($b)
    }
    & $sendShowFold
}
# The line and chips follow the chat and the settings (once a second, only when something changed).
$script:sendToShown = $null
$sendTick = New-Object System.Windows.Threading.DispatcherTimer
$sendTick.Interval = [TimeSpan]::FromSeconds(1)
# Redrawn at once after a language switch too (lang.ps1 calls $sendRefresh).
$sendRefresh = { $script:sendToShown = $null; $script:sendChipsKey = ''; $p = & $sendProject; $text = if ($p) { (Tr ('Sending to: {x}'.Replace('{x}', $p))) } else { '' }; $script:sendToShown = $text; $sendTo.Text = $text; $sendTo.Visibility = $(if ($text) { 'Visible' } else { 'Collapsed' }); & $sendDrawChips }
$sendTick.Add_Tick({
        try {
            $p = & $sendProject
            $text = if ($p) { (Tr ('Sending to: {x}'.Replace('{x}', $p))) } else { '' }
            if ($text -ne $script:sendToShown) { $script:sendToShown = $text; $sendTo.Text = $text; $sendTo.Visibility = $(if ($text) { 'Visible' } else { 'Collapsed' }) }
            # Typing started: remember for which chat.
            if ("$($ui.MessageInput.Text)".Trim()) { if (-not $script:sendTypingFor) { $script:sendTypingFor = $p } } else { $script:sendTypingFor = ''; $script:sendWarned = $false }
            & $sendDrawChips
        }
        catch { }
    })
$sendTick.Start()

# The chat changed while you were typing: the first Enter warns, the second sends.
$sendReal = $sendMessage
$sendMessage = {
    $p = & $sendProject
    if ($script:sendTypingFor -and $p -and $script:sendTypingFor -ne $p -and -not $script:sendWarned -and "$($ui.MessageInput.Text)".Trim()) {
        $script:sendWarned = $true
        & $say ((Tr 'The chat changed while you were typing: this now goes to {x}. Press Enter again to send.').Replace('{x}', $p))
        return
    }
    $script:sendTypingFor = ''; $script:sendWarned = $false
    & $sendReal
}

# Prompt library: choose one, it lands in the box with the blank selected.
$sendLibrary = {
    $lib = $null; try { $lib = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText((Join-Path $dir 'prompts_library.json'))).prompts } catch { & $say 'The prompt library (prompts_library.json) is missing.'; return }
    $w = & $smartWindow (Tr 'Prompt library') 460 480
    $w.Name = 'PromptLibrary'
    $lb = New-Object System.Windows.Controls.ListBox; $lb.Margin = '12'
    $lb.Background = & $featBrush '#FF1E1E1E'; $lb.Foreground = & $featBrush '#FFCCCCCC'; $lb.BorderBrush = & $featBrush '#FF474747'
    foreach ($p in @($lib)) {
        $st = New-Object System.Windows.Controls.StackPanel; $st.Margin = '2,3,2,3'
        [void]$st.Children.Add((& $featText (Tr "$($p.title)") 12.5 '#FFCCCCCC' $true))
        $d = & $featText "$($p.text)" 11.5 '#FFA1A1A1'; $d.TextWrapping = 'Wrap'; $d.Name = 'LangSkip'; [void]$st.Children.Add($d)
        $li = New-Object System.Windows.Controls.ListBoxItem; $li.Content = $st; $li.Tag = "$($p.text)"; [void]$lb.Items.Add($li)
    }
    $lb.Add_KeyDown({ param($s, $e) if ("$($e.Key)" -eq 'Return') { & $sendUsePrompt $s } })
    $lb.Add_SelectionChanged({ param($s, $e) if ([System.Windows.Input.Mouse]::LeftButton -eq 'Pressed') { & $sendUsePrompt $s } })
    $w.Content = $lb
    if ($featThemes -and $featThemes["$($script:featCfg.theme)"]) { & $featPaint $w $featThemes["$($script:featCfg.theme)"] }
    $script:sendLibWin = $w
    $w.Show(); [void]$w.Activate()
}
$sendUsePrompt = {
    param($lb)
    $li = $lb.SelectedItem; if (-not $li) { return }
    $text = "$($li.Tag)"
    try { $script:sendLibWin.Close() } catch { }
    & $featShowPlayer
    $ui.MessageInput.Text = $text
    $i = $text.IndexOf('___')
    [void]$ui.MessageInput.Focus()
    if ($i -ge 0) { $ui.MessageInput.Select($i, 3) } else { $ui.MessageInput.CaretIndex = $text.Length }
}
if ($catalogAct) {
    $catalogAct['library'] = { & $sendLibrary }
    # Quick replies from the Smart menu too (the same as the chips).
    $catalogAct['quickReplies'] = {
        $list = @($script:featCfg.quickReplies | Where-Object { "$_".Trim() }); if (-not $list.Count) { & $say 'No quick replies set (Settings).'; return }
        $cm = New-Object System.Windows.Controls.ContextMenu
        foreach ($q in $list) { $mi = New-Object System.Windows.Controls.MenuItem; $mi.Header = Tr "$q"; $mi.Tag = "$q"; $mi.Add_Click({ param($s, $e) $ui.MessageInput.Text = "$($s.Tag)"; & $sendMessage }); [void]$cm.Items.Add($mi) }
        $cm.PlacementTarget = $ui.MessageInput; $cm.IsOpen = $true; $script:sendQuickMenu = $cm
    }
}
