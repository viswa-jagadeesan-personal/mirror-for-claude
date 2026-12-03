# Smart helpers for the window player (dot-sourced by features.ps1 after
# copy.ps1). The thinking is done by smart.js (plain Node, shared with the
# browser and terminal players); this file only shows it:
#   info line      time left, cost of the task, 5-hour window, under the conversation
#   alerts         stuck step, silent Claude, wrong way, memory nearly full, usage limit
#   red box        a risky step (danger guard / secret alarm) in the permission box
#   summary        what a finished task changed, on the status line
#   smart menu     Undo, hand-off note, search, export, weekly report,
#                  control room, live preview, voice commands
#   prompt blanks  {file} {folder} {project} {clipboard} {selection} in quick prompts
# Plain ASCII, no BOM. Nothing here may stop the player: all is wrapped.

$smartJs = Join-Path $dir 'smart.js'
$script:smartNode = $null
try { $script:smartNode = (Get-Command node -ErrorAction Stop).Source } catch { & $featNote 'smart: Node was not found; the smart helpers are off' }
foreach ($k in 'dangerGuard', 'secretGuard', 'guardPush', 'undoSnapshots', 'smartLine', 'smartAlerts', 'taskSummary') { if ($null -eq $script:featCfg[$k]) { $script:featCfg[$k] = $true } }

# Runs "node smart.js ..." on its own thread; $done gets the printed text.
$smartRun = {
    param([string[]]$words, [scriptblock]$done)
    if (-not $script:smartNode) { if ($done) { & $done '{"error":"Node.js is not installed"}' }; return }
    $a = @{ node = $script:smartNode; js = $smartJs; words = $words; projects = "$projectsRoot"; bridge = (Join-Path $dir 'bridge'); settings = (Join-Path $dir 'settings.json') }
    & $featRun {
        param($a)
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $a.node
        $quote = { param($t) '"' + ("$t" -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"' }
        $psi.Arguments = (@($a.js) + @($a.words) | ForEach-Object { & $quote $_ }) -join ' '
        $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
        $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
        $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
        if ($a.projects) { $psi.EnvironmentVariables['MINI_PLAYER_PROJECTS'] = $a.projects }
        $psi.EnvironmentVariables['MINI_PLAYER_BRIDGE'] = $a.bridge
        $psi.EnvironmentVariables['MINI_PLAYER_SETTINGS'] = $a.settings
        $p = [System.Diagnostics.Process]::Start($psi)
        $out = $p.StandardOutput.ReadToEnd(); [void]$p.StandardError.ReadToEnd()
        [void]$p.WaitForExit(110000)
        $out
    } $a $done
}
$smartParse = { param($text) try { $jsonReader.DeserializeObject("$text".Trim()) } catch { $null } }
$smartMoney = { param($n) '$' + ([double]$n).ToString('0.00', [System.Globalization.CultureInfo]::InvariantCulture) }
$smartClock = { param($iso) try { ([datetime]::Parse("$iso")).ToLocalTime().ToString('h:mm tt') } catch { '' } }

# ---------------------------------------------------------------- info line
$smartLine = New-Object System.Windows.Controls.TextBlock
$smartLine.FontSize = 11; $smartLine.Foreground = & $featBrush '#FF8A8A8A'; $smartLine.TextTrimming = 'CharacterEllipsis'
$smartLine.Margin = '6,4,6,0'; $smartLine.Visibility = 'Collapsed'; $smartLine.Cursor = 'Hand'
# Built from translated pieces plus the person's own words (file names, commit messages): the walker leaves it alone.
$smartLine.Name = 'LangSkip'
$smartLine.Add_MouseLeftButtonUp({ & $smartOpenMenu $smartLine })
try { $at = $ui.InputBorder.Parent; $at.Children.Insert($at.Children.IndexOf($ui.InputBorder), $smartLine) } catch { & $featNote "smart line: $_" }
$script:smartStatus = $null
$script:smartSeen = @{}
$script:smartPath = ''
$script:smartLastRun = [datetime]::MinValue
$script:smartBusy = $false
$script:smartSummaryText = ''; $script:smartSummaryAt = [datetime]::MinValue

$smartAlertTitles = @{ stuck = 'A step seems stuck'; silent = 'Claude has gone quiet'; wrongway = 'Claude may be going the wrong way'; context = 'Chat memory nearly full'; limit = 'Usage limit close' }
$smartShow = {
    $s = $script:smartStatus
    if (-not $script:featCfg.smartLine -or -not $s) { $smartLine.Visibility = 'Collapsed'; return }
    $bits = New-Object System.Collections.ArrayList
    $dot = " $([char]0x00B7) "
    if ($s.working -and $s.estimate) {
        if ($s.estimate.minutes) { [void]$bits.Add("about $($s.estimate.minutes) min left") }
        elseif ($s.estimate.how) { [void]$bits.Add("$($s.estimate.how)") }
    }
    if ($s.task -and [double]$s.task.cost -gt 0) { [void]$bits.Add("task $(& $smartMoney $s.task.cost)") }
    # Chat memory gauge (Compact now is in the smart menu).
    if ($s.context -and $s.context.window) { [void]$bits.Add("memory $([int]([double]$s.context.share * 100))%") }
    # The real 5-hour number from Claude (limits.js via usage.ps1) beats the
    # API-price estimate; the estimate stays for API-key use (no real number).
    $real5 = $null
    try { if ($usageRead) { $u = & $usageRead; if ($u -and $u.five_hour -and $null -ne $u.five_hour.used) { $real5 = $u.five_hour } } } catch { }
    if ($real5) {
        $w = "5-h window $([int]$real5.used)% used"
        if ($real5.resets_at -and $usageWhen) { $w += ", resets $((& $usageWhen $real5.resets_at) -replace '^today ', '')" }
        [void]$bits.Add($w)
    }
    elseif ($s.block -and $s.block.active) {
        $w = "5-h window $(& $smartMoney $s.block.cost)"
        if ($s.block.share) { $w += " ($([int]([double]$s.block.share * 100))%)" }
        [void]$bits.Add("$w, resets $(& $smartClock $s.block.end)")
    }
    # Built again each time from the summary, so it follows a language switch.
    if ($script:smartSummaryText -and $script:smartLastSummary) { $script:smartSummaryText = (Tr 'Done in {m} min:').Replace('{m}', "$($script:smartLastSummary.minutes)") + ' ' + ((@($script:smartLastSummary.lines) | ForEach-Object { Tr "$_" }) -join ' | ') }
    if ($script:smartSummaryText -and ((Get-Date) - $script:smartSummaryAt).TotalMinutes -lt 10 -and -not $s.working) { $bits.Insert(0, $script:smartSummaryText) }
    # Each piece in the chosen language (keys such as 'about {n} min left').
    $smartLine.Text = (($bits | ForEach-Object { Tr "$_" }) -join $dot)
    $tip = @()
    if ($s.task) { $tip += "This task: $($s.task.minutes) min, $($s.task.steps) steps, $([int]$s.task.tokens) tokens, $(& $smartMoney $s.task.cost)" }
    $tip += "This chat: $(& $smartMoney $s.chatCost)"
    if ($s.context) { $tip += "Chat memory: $([int]([double]$s.context.share * 100))% of $([int]($s.context.window / 1000))K" }
    if ($s.block -and $s.block.active) { $tip += "5-hour window: $(& $smartMoney $s.block.cost), $([int]$s.block.messages) replies, $($s.block.minutesLeft) min left" }
    if ($real5) { $tip += "5-hour window: $([int]$real5.used)% of your plan's limit used (Claude's own number)" }
    $tip += 'Costs are API-price estimates. Click for the smart menu.'
    $smartLine.ToolTip = ($tip -join "`n")
    $smartLine.Visibility = if ($smartLine.Text) { 'Visible' } else { 'Collapsed' }
}
$smartPoll = {
    if (-not $script:smartNode -or $script:smartBusy) { return }
    $path = "$($live.path)"
    if (-not $path -or -not (Test-Path $path)) { return }
    if ($path -ne $script:smartPath) { $script:smartPath = $path; $script:smartSeen = @{}; $script:smartStatus = $null; $script:smartSummaryText = '' }
    $every = if ($live.state -eq 'working' -or ($script:smartStatus -and $script:smartStatus.working)) { 4 } else { 20 }
    if (((Get-Date) - $script:smartLastRun).TotalSeconds -lt $every) { return }
    $script:smartLastRun = Get-Date; $script:smartBusy = $true
    & $smartRun @('status', $path) {
        param($out)
        $script:smartBusy = $false
        $s = & $smartParse $out
        if (-not ($s -is [System.Collections.IDictionary]) -or $s.error) { return }
        if ("$($s.file)" -ne "$($live.path)" -and ("$($s.file)" -replace '/', '\') -ne ("$($live.path)" -replace '/', '\')) { return }
        $script:smartStatus = $s
        & $smartShow
        if (-not $script:featCfg.smartAlerts) { return }
        foreach ($al in @($s.alerts)) {
            $key = "$($al.key)"
            if (-not $key -or $script:smartSeen.ContainsKey($key)) { continue }
            $script:smartSeen[$key] = Get-Date
            $title = $smartAlertTitles["$($al.kind)"]; if (-not $title) { $title = 'Claude' }
            & $featNote "smart alert: $title - $($al.text)"
            & $say "$($al.text)"
            & $featAlert $title "$($al.text)"
        }
    }
}

# ---------------------------------------------------------------- red box for risky steps
$smartBaseRender = $permRender
$permRender = {
    param($req)
    & $smartBaseRender $req
    try {
        $why = @(@($req.danger) + @($req.secrets) | Where-Object { "$_" })
        if ($why.Count) {
            $permBox.BorderBrush = & $featBrush '#FFC74E39'; $permBox.BorderThickness = 2
            $warn = & $featText ("Risky: this step " + ($why -join '; ') + '.') 12 '#FFF48771' $true
            $warn.TextWrapping = 'Wrap'; $warn.Margin = '0,0,0,6'
            $permStack.Children.Insert(1, $warn)
            $permStack.Children[0].Text = 'Careful - allow this?'
        }
        else { $permBox.BorderBrush = & $featBrush '#FF454545'; $permBox.BorderThickness = 1 }
    }
    catch { & $featNote "smart red box: $_" }
}

# ---------------------------------------------------------------- prompt blanks
$script:smartOpenedFile = ''
$smartBaseEntry = $featOnEntry
$featOnEntry = {
    param($e)
    & $smartBaseEntry $e
    try {
        if ("$($e.type)" -eq 'user' -and $e.message -is [System.Collections.IDictionary]) {
            $c = $e.message.content
            $text = if ($c -is [string]) { $c } elseif ($c -is [System.Array]) { (@($c | Where-Object { $_ -is [System.Collections.IDictionary] -and "$($_.type)" -eq 'text' } | ForEach-Object { "$($_.text)" }) -join ' ') } else { '' }
            $m = [regex]::Match($text, 'opened the file (.+?) in the IDE')
            if (-not $m.Success) { $m = [regex]::Match($text, 'from (\S+?):\d+') }
            if ($m.Success) { $script:smartOpenedFile = $m.Groups[1].Value.Trim() }
        }
    }
    catch { }
}
$smartFill = {
    param([string]$text)
    if ($text -notmatch '\{(file|folder|project|clipboard|selection|lastfile)\}') { return $text }
    $file = "$script:smartOpenedFile"
    $last = ''
    if ($script:featFiles.Count) { $last = @($script:featFiles.Keys)[$script:featFiles.Count - 1] }
    if (-not $file) { $file = $last }
    $folder = "$script:featCwd"
    $clip = ''; try { if ([System.Windows.Clipboard]::ContainsText()) { $clip = [System.Windows.Clipboard]::GetText() } } catch { }
    $sel = "$($ui.MessageInput.SelectedText)"
    $text = $text.Replace('{file}', $(if ($file) { $file } else { 'the open file' })).Replace('{lastfile}', $(if ($last) { $last } else { 'the last file' }))
    $text = $text.Replace('{folder}', $folder).Replace('{project}', $(if ($folder) { Split-Path $folder -Leaf } else { 'this project' }))
    $text.Replace('{clipboard}', $clip).Replace('{selection}', $sel)
}
$smartBaseUse = $featUsePrompt
$featUsePrompt = { param($text) & $smartBaseUse (& $smartFill "$text") }

# ---------------------------------------------------------------- task summary
$smartBaseTick = $featTick
$featTick = {
    param($what)
    & $smartBaseTick $what
    if (-not $script:featCfg.taskSummary -or -not "$($live.path)") { return }
    & $smartRun @('summary', "$($live.path)") {
        param($out)
        $s = & $smartParse $out
        if (-not ($s -is [System.Collections.IDictionary]) -or -not $s.lines) { return }
        # Each piece in the chosen language (smart.js writes English; keys such as 'Steps: {n}, commands: {c}').
        $script:smartSummaryText = (Tr 'Done in {m} min:').Replace('{m}', "$($s.minutes)") + ' ' + ((@($s.lines) | ForEach-Object { Tr "$_" }) -join ' | ')
        $script:smartSummaryAt = Get-Date
        $script:smartLastSummary = $s
        & $featNote "task summary: $script:smartSummaryText"
        & $say $script:smartSummaryText
        $script:smartLastRun = [datetime]::MinValue
    }
}

# ---------------------------------------------------------------- small windows
$smartWindow = {
    param([string]$title, [double]$width, [double]$height)
    $w = New-Object System.Windows.Window
    $w.Title = $title; $w.Width = $width; $w.Height = $height; $w.Topmost = $true
    $w.Background = & $featBrush '#FF252526'; $w.FontFamily = 'Segoe UI'; $w.WindowStartupLocation = 'CenterScreen'
    $w
}
$smartButtonStyle = { param($b) $b.Padding = '10,3'; $b.Margin = '0,0,6,0'; $b.Background = & $featBrush '#FF3C3C3C'; $b.Foreground = & $featBrush '#FFCCCCCC'; $b.BorderBrush = & $featBrush '#FF474747'; $b }

# ---------- undo
# Asks Yes / No (a test may put its own answer here).
# Each line in the chosen language (lines such as 'Put back as before (3): a, b' match a {name} key).
$smartConfirm = { param($text, $title) [System.Windows.MessageBox]::Show((("$text" -split "`n" | ForEach-Object { Tr $_ }) -join "`n"), (Tr "$title"), 'YesNo', 'Warning') -eq 'Yes' }
$smartOpenUndo = {
    $cwd = "$script:featCwd"
    if (-not $cwd) { & $say 'Undo: no project folder is known for this chat yet.'; return }
    & $say 'Looking for snapshots...'
    $script:smartUndoCwd = $cwd
    & $smartRun @('snapshots', $cwd) {
        param($out)
        $list = @(& $smartParse $out)
        if ($list.Count -eq 1 -and $list[0] -is [System.Collections.IDictionary] -and $list[0].error) { $list = @() }
        $list = @($list | Where-Object { $_ -is [System.Collections.IDictionary] })
        if (-not $list.Count) { & $say 'No snapshots yet for this project. One is saved each time you send Claude a message in a git project.'; return }
        $w = & $smartWindow 'Undo a task' 520 420
        $script:smartUndoWin = $w
        $dock = New-Object System.Windows.Controls.DockPanel; $dock.Margin = '12'
        $head = & $featText "Put the files of $(Split-Path $script:smartUndoCwd -Leaf) back as they were before a task. Your choice is saved first, so an undo can be undone too. Ignored files (.env and the like), commits and the staging area are not touched." 12 '#FFCCCCCC'
        $head.TextWrapping = 'Wrap'; $head.Margin = '0,0,0,8'
        [System.Windows.Controls.DockPanel]::SetDock($head, 'Top'); [void]$dock.Children.Add($head)
        $row = New-Object System.Windows.Controls.StackPanel; $row.Orientation = 'Horizontal'; $row.Margin = '0,8,0,0'
        [System.Windows.Controls.DockPanel]::SetDock($row, 'Bottom')
        $go = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $go.Content = 'Undo to before this task...'; $go.IsEnabled = $false
        $cancel = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $cancel.Content = 'Close'
        [void]$row.Children.Add($go); [void]$row.Children.Add($cancel); [void]$dock.Children.Add($row)
        $lb = New-Object System.Windows.Controls.ListBox
        $lb.Background = & $featBrush '#FF1E1E1E'; $lb.Foreground = & $featBrush '#FFCCCCCC'; $lb.BorderBrush = & $featBrush '#FF474747'
        foreach ($s in $list) {
            $item = New-Object System.Windows.Controls.ListBoxItem
            $item.Content = "$(& $smartClock $s.time)  $(([datetime]::Parse($s.time)).ToLocalTime().ToString('d MMM'))   $($s.label)"
            $item.Tag = "$($s.id)"; $item.DataContext = "$($s.time)"; [void]$lb.Items.Add($item)
        }
        # Opened from the timeline at one of your messages: the snapshot of that moment (within a minute) is chosen.
        if ($script:smartUndoWant) {
            $at = [datetime]::MinValue; [void][datetime]::TryParse("$script:smartUndoWant", [ref]$at); $script:smartUndoWant = ''
            $best = $null; $gap = 60.0
            foreach ($it in $lb.Items) { $t = [datetime]::MinValue; if ([datetime]::TryParse("$($it.DataContext)", [ref]$t)) { $d = [Math]::Abs(($t.ToUniversalTime() - $at.ToUniversalTime()).TotalSeconds); if ($d -le $gap) { $gap = $d; $best = $it } } }
            if ($best) { $lb.SelectedItem = $best; $go.IsEnabled = $true } else { & $say 'No snapshot was saved at that moment (only git projects get them).' }
        }
        [void]$dock.Children.Add($lb)
        $w.Content = $dock
        $script:smartUndoList = $lb; $script:smartUndoGo = $go
        $lb.Add_SelectionChanged({ $script:smartUndoGo.IsEnabled = $null -ne $script:smartUndoList.SelectedItem })
        $cancel.Add_Click({ $script:smartUndoWin.Close() })
        $go.Add_Click({
                $id = "$($script:smartUndoList.SelectedItem.Tag)"
                $script:smartUndoGo.IsEnabled = $false; $script:smartUndoGo.Content = 'Checking...'
                & $smartRun @('undo-preview', $id) {
                    param($out)
                    $p = & $smartParse $out
                    if (-not ($p -is [System.Collections.IDictionary]) -or $p.error) { & $say "Undo: $($p.error)"; return }
                    if ($p.same) { & $say 'Nothing to undo: the files are already as they were then.'; try { $script:smartUndoWin.Close() } catch { }; return }
                    $lines = @()
                    if (@($p.willRestore).Count) { $lines += "Put back as before ($(@($p.willRestore).Count)): $((@($p.willRestore) | Select-Object -First 8) -join ', ')" }
                    if (@($p.willRecreate).Count) { $lines += "Bring back ($(@($p.willRecreate).Count)): $((@($p.willRecreate) | Select-Object -First 8) -join ', ')" }
                    if (@($p.willRemove).Count) { $lines += "Remove, made by the task ($(@($p.willRemove).Count)): $((@($p.willRemove) | Select-Object -First 8) -join ', ')" }
                    $script:smartUndoAsked = ($lines -join "`n`n")
                    if (-not (& $smartConfirm "$script:smartUndoAsked`n`nDo this now?" 'Undo a task')) { & $say 'Undo cancelled.'; return }
                    & $smartRun @('undo', "$($p.id)") {
                        param($out2)
                        $r = & $smartParse $out2
                        if ($r -is [System.Collections.IDictionary] -and $r.ok) { & $say "Undone: $($r.restored) files put back, $($r.removed) removed. (Undo saved your files first: open Undo again to go back.)"; & $featNote "undo: $out2" }
                        else { & $say "Undo failed: $($r.error)" }
                        try { $script:smartUndoWin.Close() } catch { }
                    }
                }
            })
        $w.Show(); [void]$w.Activate()
    }
}

# ---------- hand-off note, export, weekly report
$smartHandoff = {
    if (-not "$($live.path)") { & $say 'No chat to write a hand-off note for.'; return }
    & $say 'Writing the hand-off note...'   # at once, so the click visibly did something
    & $smartRun @('handoff', "$($live.path)") {
        param($out)
        $t = "$out".Trim()
        if (-not $t -or $t.StartsWith('{"error')) { & $say "Hand-off note failed: $t"; return }
        try { [System.Windows.Clipboard]::SetText($t); & $say 'Hand-off note copied. Paste it into a new chat.' } catch { & $say 'The clipboard is busy; try again.' }
    }
}
$smartExport = {
    param($kind)
    if (-not "$($live.path)") { & $say 'No chat to save.'; return }
    & $say "Saving the chat as $kind in Downloads..."
    & $smartRun @('export', "$($live.path)", $kind) {
        param($out)
        $file = "$out".Trim()
        if (-not $file -or -not (Test-Path $file)) { & $say "Saving failed: $file"; return }
        & $say "Saved: $(Split-Path $file -Leaf)"
        & $launch 'explorer.exe' "/select,`"$file`""
    }
}
$smartWeekly = {
    & $say 'Making the weekly report...'
    & $smartRun @('weekly') {
        param($out)
        $file = "$out".Trim()
        if (-not $file -or -not (Test-Path $file)) { & $say "The report failed: $file"; return }
        & $say 'Weekly report opened in your browser.'
        try { Start-Process $file } catch { & $say "Report saved: $file" }
    }
}

# ---------- search
$smartOpenSearch = {
    $w = & $smartWindow 'Search all chats' 640 520
    $script:smartSearchWin = $w
    $dock = New-Object System.Windows.Controls.DockPanel; $dock.Margin = '12'
    $top = New-Object System.Windows.Controls.DockPanel; $top.Margin = '0,0,0,8'
    [System.Windows.Controls.DockPanel]::SetDock($top, 'Top')
    $go = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $go.Content = 'Search'; $go.IsDefault = $true; $go.Margin = '6,0,0,0'
    [System.Windows.Controls.DockPanel]::SetDock($go, 'Right'); [void]$top.Children.Add($go)
    $box = New-Object System.Windows.Controls.TextBox; $box.Background = & $featBrush '#FF3C3C3C'; $box.Foreground = & $featBrush '#FFCCCCCC'; $box.Padding = '4,3'; $box.FontSize = 13
    [void]$top.Children.Add($box); [void]$dock.Children.Add($top)
    $note = & $featText 'Type words from a message, a reply, a command or a file name. Double-click a result to follow that chat.' 11 '#FF8A8A8A'
    $note.TextWrapping = 'Wrap'; $note.Margin = '0,0,0,6'
    [System.Windows.Controls.DockPanel]::SetDock($note, 'Top'); [void]$dock.Children.Add($note)
    $lb = New-Object System.Windows.Controls.ListBox
    $lb.Background = & $featBrush '#FF1E1E1E'; $lb.Foreground = & $featBrush '#FFCCCCCC'; $lb.BorderBrush = & $featBrush '#FF474747'
    [System.Windows.Controls.ScrollViewer]::SetHorizontalScrollBarVisibility($lb, 'Disabled')
    [void]$dock.Children.Add($lb)
    $w.Content = $dock
    $script:smartSearchList = $lb; $script:smartSearchNote = $note; $script:smartSearchBox = $box
    $go.Add_Click({
            $q = $script:smartSearchBox.Text.Trim()
            if (-not $q) { return }
            $script:smartSearchNote.Text = 'Searching...'; $script:smartSearchList.Items.Clear()
            & $smartRun @('search', $q, '80') {
                param($out)
                $hits = @(& $smartParse $out) | Where-Object { $_ -is [System.Collections.IDictionary] }
                $script:smartSearchList.Items.Clear()
                foreach ($h in $hits) {
                    $tb = New-Object System.Windows.Controls.TextBlock; $tb.TextWrapping = 'Wrap'; $tb.Margin = '2,3,2,3'
                    $when = try { ([datetime]::Parse("$($h.time)")).ToLocalTime().ToString('d MMM h:mm tt') } catch { '' }
                    $r1 = New-Object System.Windows.Documents.Run("$(Split-Path "$($h.project)" -Leaf)  $when  $($h.who)`n"); $r1.Foreground = & $featBrush '#FF8A8A8A'; $r1.FontSize = 11
                    [void]$tb.Inlines.Add($r1); [void]$tb.Inlines.Add((New-Object System.Windows.Documents.Run("$($h.text)")))
                    $item = New-Object System.Windows.Controls.ListBoxItem; $item.Content = $tb; $item.Tag = "$($h.file)"
                    [void]$script:smartSearchList.Items.Add($item)
                }
                $script:smartSearchNote.Text = if ($hits.Count) { "$($hits.Count) found (newest first). Double-click one to follow that chat." } else { 'Nothing found.' }
            }
        })
    $lb.Add_MouseDoubleClick({
            $file = "$($script:smartSearchList.SelectedItem.Tag)"
            if ($file -and $chatsFollow) { & $chatsFollow $file; & $say "Following the chat in $(Split-Path (Split-Path $file -Parent) -Leaf)" }
        })
    $w.Show(); [void]$w.Activate(); [void]$box.Focus()
}

# ---------- control room: every chat as a tile, with Stop and a reply box
$smartRoomAct = {
    param($path, [string]$what, [string]$text)
    # Follow that chat first; the action runs once the player shows it.
    if ("$($live.path)" -ne $path -and $chatsFollow) { & $chatsFollow $path }
    $script:smartRoomTodo = @{ path = $path; what = $what; text = $text; at = Get-Date }
}
$smartRoomTick = {
    $t = $script:smartRoomTodo
    if (-not $t) { return }
    if (((Get-Date) - $t.at).TotalSeconds -gt 8) { $script:smartRoomTodo = $null; & $say 'That chat could not be reached.'; return }
    if ("$($live.path)" -ne $t.path) { return }
    $script:smartRoomTodo = $null
    if ($t.what -eq 'stop') { & $stopClaude }
    elseif ($t.what -eq 'send') { $ui.MessageInput.Text = $t.text; & $sendMessage }
}
$smartRoomDraw = {
    $w = $script:smartRoom
    if (-not $w -or -not $w.IsVisible) { return }
    $panel = $script:smartRoomPanel
    $sig = (@($script:chatsList) | ForEach-Object { "$($_.path)|$($_.state)|$($_.activity)" }) -join "`n"
    if ($sig -eq $script:smartRoomSig) { return }
    $script:smartRoomSig = $sig
    # Mission control (Phase 5): three columns, Needs you / Working / Done, each with its count.
    $cols = $script:smartRoomCols
    foreach ($k in $cols.Keys) { $cols[$k].Children.Clear() }
    $script:smartRoomTileCount = 0
    $colOf = { param($st) if ("$st" -in 'approval', 'failed', 'question') { 'need' } elseif ("$st" -in 'working', 'compacting') { 'working' } else { 'done' } }
    $counts = @{ need = 0; working = 0; done = 0 }; foreach ($c in @($script:chatsList)) { $counts[(& $colOf $c.state)]++ }
    foreach ($k in 'need', 'working', 'done') {
        $name = @{ need = 'Needs you'; working = 'Working'; done = 'Done' }[$k]
        $h = & $featText "$(Tr $name) ($($counts[$k]))" 13 $(if ($k -eq 'need' -and $counts[$k]) { '#FFCCA700' } else { '#FFCCCCCC' }) $true; $h.Margin = '0,0,0,8'
        [void]$cols[$k].Children.Add($h)
    }
    if (-not @($script:chatsList).Count) { [void]$cols.done.Children.Add((& $featText (Tr 'No chats in the last day.') 12 '#FF8A8A8A')); $script:smartRoomTileCount = 1; return }
    foreach ($c in @($script:chatsList)) {
        $tile = New-Object System.Windows.Controls.Border
        $tile.Margin = '0,0,8,8'; $tile.Padding = '10,8,10,8'; $tile.CornerRadius = 6
        $tile.Background = & $featBrush '#FF2D2D2D'
        $tile.BorderBrush = & $featBrush $(switch ("$($c.state)") { 'approval' { '#FFCCA700' } 'working' { '#FFD97757' } 'done' { '#FF89D185' } default { '#FF474747' } })
        $tile.BorderThickness = 1
        $st = New-Object System.Windows.Controls.StackPanel
        $title = & $featText "$($c.title)" 13 '#FFCCCCCC' $true; $title.TextTrimming = 'CharacterEllipsis'
        $sub = & $featText "$($c.project)  $([char]0x00B7)  $($c.tag)" 11 '#FF8A8A8A'
        $act = & $featText "$($c.activity)" 11.5 '#FFA1A1A1'; $act.TextWrapping = 'Wrap'; $act.MaxHeight = 34; $act.Margin = '0,4,0,6'
        [void]$st.Children.Add($title); [void]$st.Children.Add($sub); [void]$st.Children.Add($act)
        $row = New-Object System.Windows.Controls.DockPanel
        $path = "$($c.path)"
        $follow = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $follow.Content = 'Follow'; $follow.Tag = $path
        $follow.Add_Click({ param($s, $e) if ($chatsFollow) { & $chatsFollow "$($s.Tag)" } })
        $stop = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $stop.Content = 'Stop'; $stop.Tag = $path
        $stop.IsEnabled = "$($c.state)" -eq 'working'
        $stop.Add_Click({ param($s, $e) & $smartRoomAct "$($s.Tag)" 'stop' '' })
        [System.Windows.Controls.DockPanel]::SetDock($follow, 'Left'); [System.Windows.Controls.DockPanel]::SetDock($stop, 'Left')
        [void]$row.Children.Add($follow); [void]$row.Children.Add($stop)
        $reply = New-Object System.Windows.Controls.TextBox; $reply.Tag = $path
        $reply.Background = & $featBrush '#FF3C3C3C'; $reply.Foreground = & $featBrush '#FFCCCCCC'; $reply.Padding = '4,2'; $reply.ToolTip = 'Type a reply and press Enter'
        $reply.Add_KeyDown({ param($s, $e) if ($e.Key -eq 'Return' -and $s.Text.Trim()) { & $smartRoomAct "$($s.Tag)" 'send' $s.Text.Trim(); $s.Text = ''; $e.Handled = $true } })
        [void]$row.Children.Add($reply)
        [void]$st.Children.Add($row)
        $tile.Child = $st
        [void]$cols[(& $colOf $c.state)].Children.Add($tile); $script:smartRoomTileCount++
    }
}
$smartOpenRoom = {
    if ($script:smartRoom -and $script:smartRoom.IsVisible) { [void]$script:smartRoom.Activate(); return }
    $w = & $smartWindow 'Control room - every chat' 900 560
    $sv = New-Object System.Windows.Controls.ScrollViewer; $sv.VerticalScrollBarVisibility = 'Auto'; $sv.Padding = '10'
    $panel = New-Object System.Windows.Controls.Grid
    $script:smartRoomCols = [ordered]@{}
    $i = 0
    foreach ($k in 'need', 'working', 'done') {
        $cd = New-Object System.Windows.Controls.ColumnDefinition; $cd.Width = New-Object System.Windows.GridLength 1, 'Star'; [void]$panel.ColumnDefinitions.Add($cd)
        $col = New-Object System.Windows.Controls.StackPanel; $col.Name = "RoomCol_$k"; [System.Windows.Controls.Grid]::SetColumn($col, $i); $i++
        [void]$panel.Children.Add($col); $script:smartRoomCols[$k] = $col
    }
    $sv.Content = $panel; $w.Content = $sv
    $script:smartRoom = $w; $script:smartRoomPanel = $panel; $script:smartRoomSig = ''
    $w.Show(); [void]$w.Activate()
    & $smartRoomDraw
}

# ---------- live preview of the page Claude is building
$script:smartPreviewUrl = ''
$script:smartPreviewFiles = -1
$smartGuessUrl = {
    # The newest local address in the conversation, else the newest HTML file Claude changed.
    for ($i = $script:chat.Count - 1; $i -ge 0 -and $i -ge $script:chat.Count - 300; $i--) {
        $it = $script:chat[$i]
        $m = [regex]::Match("$($it.input) $($it.output) $($it.text)", 'https?://(localhost|127\.0\.0\.1)(:\d+)?(/[^\s"''<>)]*)?')
        if ($m.Success) { return $m.Value.TrimEnd('.', ',') }
    }
    foreach ($f in @($script:featFiles.Keys) | Sort-Object { $script:featFiles[$_].at } -Descending) { if ($f -match '\.html?$' -and (Test-Path $f)) { return $f } }
    ''
}
$smartShoot = {
    if (-not $script:smartPreview -or -not $script:smartPreview.IsVisible -or $script:smartShooting) { return }
    $url = "$($script:smartPreviewBox.Text)".Trim()
    if (-not $url) { $script:smartPreviewNote.Text = 'No page found yet. Type an address or a file and press Refresh.'; return }
    $script:smartShooting = $true; $script:smartPreviewNote.Text = 'Taking a picture...'
    $out = Join-Path $env:TEMP "mirror_preview_$PID.png"
    & $smartRun @('shot', $url, $out, '1280', '800') {
        param($r)
        $script:smartShooting = $false
        $file = "$r".Trim()
        if (-not (Test-Path $file)) { $script:smartPreviewNote.Text = Tr "No picture: $file"; return }
        try {
            $bmp = New-Object System.Windows.Media.Imaging.BitmapImage
            $bmp.BeginInit(); $bmp.CacheOption = 'OnLoad'; $bmp.CreateOptions = 'IgnoreImageCache'; $bmp.UriSource = New-Object System.Uri $file; $bmp.EndInit(); $bmp.Freeze()
            $script:smartPreviewImage.Source = $bmp
            $script:smartPreviewNote.Text = Tr "Updated $(Get-Date -Format 'h:mm:ss tt'). Click the picture to open the page."
        }
        catch { $script:smartPreviewNote.Text = Tr "Picture could not be shown: $_" }
    }
}
$smartOpenPreview = {
    if ($script:smartPreview -and $script:smartPreview.IsVisible) { [void]$script:smartPreview.Activate(); return }
    $w = & $smartWindow 'Live preview' 560 440
    $dock = New-Object System.Windows.Controls.DockPanel; $dock.Margin = '10'
    $top = New-Object System.Windows.Controls.DockPanel; $top.Margin = '0,0,0,6'; [System.Windows.Controls.DockPanel]::SetDock($top, 'Top')
    $go = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $go.Content = 'Refresh'; $go.Margin = '6,0,0,0'; $go.IsDefault = $true
    [System.Windows.Controls.DockPanel]::SetDock($go, 'Right'); [void]$top.Children.Add($go)
    $box = New-Object System.Windows.Controls.TextBox; $box.Background = & $featBrush '#FF3C3C3C'; $box.Foreground = & $featBrush '#FFCCCCCC'; $box.Padding = '4,2'
    $box.Text = & $smartGuessUrl
    [void]$top.Children.Add($box); [void]$dock.Children.Add($top)
    $note = & $featText 'Refreshes by itself each time Claude changes a file.' 11 '#FF8A8A8A'; $note.Margin = '0,6,0,0'
    [System.Windows.Controls.DockPanel]::SetDock($note, 'Bottom'); [void]$dock.Children.Add($note)
    $img = New-Object System.Windows.Controls.Image; $img.Stretch = 'Uniform'; $img.Cursor = 'Hand'
    [void]$dock.Children.Add($img)
    $w.Content = $dock
    $script:smartPreview = $w; $script:smartPreviewBox = $box; $script:smartPreviewImage = $img; $script:smartPreviewNote = $note
    $go.Add_Click({ & $smartShoot })
    $img.Add_MouseLeftButtonUp({ $u = "$($script:smartPreviewBox.Text)".Trim(); if ($u) { try { Start-Process $u } catch { } } })
    $script:smartPreviewFiles = -1
    $w.Show(); [void]$w.Activate()
    & $smartShoot
}
$smartPreviewTick = {
    if (-not $script:smartPreview -or -not $script:smartPreview.IsVisible) { return }
    # A file Claude changed: take a new picture (at most every 3 s).
    $n = 0; foreach ($f in $script:featFiles.Values) { $n += [int]$f.changed }
    if ($n -ne $script:smartPreviewFiles) {
        if ($script:smartPreviewFiles -ge 0 -and ((Get-Date) - $script:smartPreviewAt).TotalSeconds -ge 3) {
            if (-not "$($script:smartPreviewBox.Text)".Trim()) { $script:smartPreviewBox.Text = & $smartGuessUrl }
            $script:smartPreviewFiles = $n; $script:smartPreviewAt = Get-Date; & $smartShoot
        }
        elseif ($script:smartPreviewFiles -lt 0) { $script:smartPreviewFiles = $n; $script:smartPreviewAt = Get-Date }
    }
}
$script:smartPreviewAt = Get-Date

# ---------- voice commands ("Claude stop", "Claude allow", "Claude send ...")
Add-TypeCached smart -ReferencedAssemblies System.Speech -TypeDefinition @'
using System;
using System.Collections.Concurrent;
using System.Speech.Recognition;
namespace MiniPlayerVoice {
    public class Listener : IDisposable {
        SpeechRecognitionEngine engine;
        public ConcurrentQueue<string> Heard = new ConcurrentQueue<string>();
        public string Problem = "";
        static void Load(SpeechRecognitionEngine e) {
            var words = new Choices("stop", "allow", "deny", "read the reply", "open", "hide");
            var cmd = new GrammarBuilder("Claude"); cmd.Append(words);
            e.LoadGrammar(new Grammar(cmd) { Name = "command" });
            var send = new GrammarBuilder("Claude send"); send.AppendDictation();
            e.LoadGrammar(new Grammar(send) { Name = "send" });
        }
        // The same words, heard from a sound file (for tests without a microphone).
        public static string HearFile(string wav) {
            using (var e = new SpeechRecognitionEngine()) {
                Load(e); e.SetInputToWaveFile(wav);
                var r = e.Recognize();
                return r == null ? "" : r.Text + "|" + r.Confidence.ToString("0.00", System.Globalization.CultureInfo.InvariantCulture);
            }
        }
        public bool Start() {
            try {
                engine = new SpeechRecognitionEngine();
                Load(engine);
                engine.SetInputToDefaultAudioDevice();
                engine.SpeechRecognized += (s, e) => { if (e.Result.Confidence >= 0.55f) Heard.Enqueue(e.Result.Text); };
                engine.RecognizeAsync(RecognizeMode.Multiple);
                return true;
            } catch (Exception ex) { Problem = ex.Message; return false; }
        }
        // Loading the speech engine takes ~300 ms: it starts on another thread so the
        // button answers at once. State: 0 starting, 1 listening, 2 failed (Problem says why).
        public volatile int State;
        volatile bool closed;
        readonly object gate = new object();
        public void BeginStart() {
            System.Threading.Tasks.Task.Run(() => {
                bool ok = Start();
                lock (gate) { if (closed) { Stop(); return; } State = ok ? 1 : 2; }
            });
        }
        void Stop() { try { if (engine != null) { engine.RecognizeAsyncCancel(); engine.Dispose(); } } catch { } engine = null; }
        public void Dispose() { lock (gate) { closed = true; Stop(); } }
    }
}
'@ -ErrorAction SilentlyContinue
$script:smartVoice = $null
$smartVoiceToggle = {
    if ($script:smartVoice) { $script:smartVoice.Dispose(); $script:smartVoice = $null; & $say 'Voice commands off.'; return }
    try {
        $v = New-Object MiniPlayerVoice.Listener
        $script:smartVoice = $v; $script:smartVoiceSaid = 0
        $v.BeginStart()
        & $say 'Starting voice commands...'
    }
    catch { $script:smartVoice = $null; & $say "Voice commands could not start: $_" }
}
# Called by the feature timer: says once when the engine is listening, or why it could not start.
$smartVoiceReady = {
    $v = $script:smartVoice
    if (-not $v -or $v.State -eq $script:smartVoiceSaid) { return }
    $script:smartVoiceSaid = $v.State
    if ($v.State -eq 1) { & $say 'Voice commands on: say "Claude stop", "Claude allow", "Claude deny", "Claude read the reply" or "Claude send" and your message.' }
    elseif ($v.State -eq 2) { $script:smartVoice = $null; $v.Dispose(); & $say "Voice commands could not start: $($v.Problem)" }
}
$smartVoiceDo = {
    param([string]$heard)
    & $featNote "voice: heard '$heard'"
    $t = $heard.Trim()
    if ($t -match '^Claude send\s+(.+)$') { & $featShowPlayer; $ui.MessageInput.Text = $Matches[1]; & $sendMessage; return }
    switch -Regex ($t) {
        'stop$' { if ($script:working) { & $stopClaude } else { & $say 'Heard "stop", but Claude is not working.' } }
        'allow$' { if ($permBox.Visibility -eq 'Visible' -and $script:permId) { & $permAnswer $script:permId 'allow' } else { & $say 'Heard "allow", but nothing is waiting for your OK.' } }
        'deny$' { if ($permBox.Visibility -eq 'Visible' -and $script:permId) { & $permAnswer $script:permId 'deny' } else { & $say 'Heard "deny", but nothing is waiting for your OK.' } }
        'read the reply$' {
            try { if (-not $script:featVoice) { Add-Type -AssemblyName System.Speech; $script:featVoice = New-Object System.Speech.Synthesis.SpeechSynthesizer }; $script:featVoice.SpeakAsyncCancelAll(); [void]$script:featVoice.SpeakAsync((& $featShort "$($live.claude)" 1500)) } catch { }
        }
        'open$' { & $featShowPlayer }
        'hide$' { $window.Hide() }
    }
}

# ---------------------------------------------------------------- compact now, send later
# Compact: Claude Code's own /compact command, sent like a typed message.
$smartCompact = { $ui.MessageInput.Text = '/compact'; & $sendMessage }
# Send later (outbox.js reads bridge\outbox.json and sends through the add-on):
# the text in the message box goes to the chat in view, when it finishes or
# at a time.
$smartQueue = {
    param($when)
    $text = $ui.MessageInput.Text.Trim()
    if (-not $text) { & $say 'Write the message first, then choose when to send it.'; return }
    $mine = @($script:chatsList | Where-Object { & $chatsIsMine $_ }) | Select-Object -First 1
    if (-not $mine) { & $say 'No chat in view to send it to.'; return }
    if ("$($mine.entrypoint)" -notmatch 'vscode') { & $say 'Only VS Code chats can get messages sent later.'; return }
    $at = ''
    if ($when -eq 'time') {
        Add-Type -AssemblyName Microsoft.VisualBasic
        $t = [Microsoft.VisualBasic.Interaction]::InputBox((Tr 'Send at what time? (for example 02:05 or 14:30)'), (Tr 'Send later'), '')
        if (-not $t) { return }
        if ($t.Trim() -notmatch '^([01]?\d|2[0-3]):([0-5]\d)$') { & $say 'Write the time as 02:05 or 14:30.'; return }
        $d = (Get-Date).Date.AddHours([int]$Matches[1]).AddMinutes([int]$Matches[2])
        if ($d -le (Get-Date)) { $d = $d.AddDays(1) }
        $at = $d.ToUniversalTime().ToString('o')
    }
    $file = Join-Path $dir 'bridge\outbox.json'
    $items = New-Object System.Collections.ArrayList
    try { if (Test-Path $file) { foreach ($i in @($jsonReader.DeserializeObject([System.IO.File]::ReadAllText($file)))) { if ($i) { [void]$items.Add($i) } } } } catch { }
    [void]$items.Add(@{ id = [guid]::NewGuid().ToString('N').Substring(0, 12); text = $text; chat = "$($mine.path)"; chatId = "$($mine.id)"; cwd = "$($mine.cwd)"; title = "$($mine.title)"; when = $when; at = $at; created = (Get-Date).ToUniversalTime().ToString('o'); state = 'waiting' })
    [System.IO.File]::WriteAllText("$file.tmp", $jsonReader.Serialize(@($items)), (New-Object System.Text.UTF8Encoding $false))
    Move-Item -Force "$file.tmp" $file
    $ui.MessageInput.Text = ''
    & $say $(if ($when -eq 'time') { "Will be sent at $(([datetime]::Parse($at)).ToLocalTime().ToString('t'))" } else { 'Will be sent when this chat finishes' })
}

# ---------------------------------------------------------------- the smart menu
$smartMenu = New-Object System.Windows.Controls.ContextMenu
$smartItem = {
    param($header, [scriptblock]$click, [switch]$Check, [bool]$checked)
    $i = New-Object System.Windows.Controls.MenuItem
    $i.Header = $header
    if ($Check) { $i.IsCheckable = $true; $i.IsChecked = $checked }
    $i.Add_Click($click)
    $i
}
$smartOpenMenu = {
    param($target)
    $smartMenu.Items.Clear()
    foreach ($i in @(
            (& $smartItem 'Send the message box text when this chat finishes' { & $smartQueue 'finish' }),
            (& $smartItem 'Send the message box text at a time...' { & $smartQueue 'time' }),
            (& $smartItem 'Free up chat memory now (compact the chat)' { & $smartCompact }),
            (& $smartItem 'Undo a task (put files back)...' { & $smartOpenUndo }),
            (& $smartItem 'Copy a hand-off note for a new chat' { & $smartHandoff }),
            (& $smartItem 'Search all chats...' { & $smartOpenSearch }),
            (& $smartItem 'Save this chat as PDF (Downloads)' { & $smartExport 'pdf' }),
            (& $smartItem 'Save this chat as Markdown (Downloads)' { & $smartExport 'md' }),
            (& $smartItem 'Weekly report' { & $smartWeekly }),
            (& $smartItem 'Control room (every chat)' { & $smartOpenRoom }),
            (& $smartItem 'Live preview of the page' { & $smartOpenPreview }),
            (& $smartItem 'Voice commands' { & $smartVoiceToggle } -Check ([bool]$script:smartVoice))
        )) { [void]$smartMenu.Items.Add($i) }
    if ($accessMenuItems) {
        [void]$smartMenu.Items.Add((New-Object System.Windows.Controls.Separator))
        foreach ($i in (& $accessMenuItems)) { [void]$smartMenu.Items.Add($i) }
    }
    if ($script:smartLastSummary) {
        [void]$smartMenu.Items.Add((New-Object System.Windows.Controls.Separator))
        $s = $script:smartLastSummary
        $info = New-Object System.Windows.Controls.MenuItem; $info.IsEnabled = $false
        $info.Header = (Tr "Last task ($($s.minutes) min):") + ' ' + ((@($s.lines) | ForEach-Object { Tr "$_" }) -join ' | ')
        [void]$smartMenu.Items.Add($info)
    }
    $smartMenu.PlacementTarget = $target; $smartMenu.Placement = 'Bottom'; $smartMenu.IsOpen = $true
}
try {
    $bar = $ui.CloseButton.Parent
    $at = $bar.Children.IndexOf($ui.CloseButton)
    $script:smartMenuButton = & $featIconButton ([char]0x2726) 'Smart menu: undo, hand-off note, search, export, weekly report, control room, preview, voice' { param($s, $e) & $smartOpenMenu $s }
    $bar.Children.Insert($at - 2, $script:smartMenuButton)
}
catch { & $featNote "smart menu button: $_" }

# ---------------------------------------------------------------- one tick (called by the feature timer)
$smartTick = {
    try { & $smartPoll } catch { & $featNote "smart poll: $_" }
    try { & $smartRoomTick; & $smartRoomDraw } catch { & $featNote "control room: $_" }
    try { & $smartPreviewTick } catch { & $featNote "preview: $_" }
    try {
        & $smartVoiceReady
        $h = ''
        while ($script:smartVoice -and $script:smartVoice.Heard.TryDequeue([ref]$h)) { & $smartVoiceDo $h }
    }
    catch { & $featNote "voice: $_" }
}
$window.Add_Closed({ try { if ($script:smartVoice) { $script:smartVoice.Dispose() } } catch { } })
& $featNote 'smart helpers loaded'
