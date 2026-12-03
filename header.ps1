# The right side of the header of Claude's panel in VS Code (extension 2.1.335,
# measured 2026-12-03 under Visual Studio Dark), and the two buttons that came
# with it, in the Windows player:
#   - "+1.5k -343": lines added / removed in the followed chat by Claude's file
#     tools (diff_stats.js, read by the chat scanner into sessions.json; shell
#     command changes left out, as VS Code says). Click: the Changes view.
#     Consolas at .85 of 13 px, #81B88B / #C98074, 3 px apart, padding 2 8.
#   - Bookmarks (the panel's Bookmarks list: the chat's bookmarked replies, the
#     same file VS Code keeps, bookmarks.js), Session history (Past chats) and
#     New session (+ New chat, now with the panel's icon): 20 px icons in 28 px
#     ghost buttons, 4 px apart, #9A9A9A, hover #5A5D5E at 31 %.
#   - Under Claude's last reply of a turn, beside Copy response: Bookmark
#     response (14 px icon in a 20 px button; filled when bookmarked).
#   - At the top right of a message of yours: the round arrow (20 px circle,
#     .5 px #9A9A9A edge on #1E1E1E, .7 while the message is hovered) with
#     its menu (Fork session from here, Rewind code to here, Fork session and
#     rewind code) works with Claude Code's own checkpoints (checkpoints.js);
#     a rewind shows what changes and asks first.
# As VS Code: the counter hides at 360 px and narrower; Bookmarks and Session
# history need more than 400 px here (Bookmarks is then in the Smart menu,
# Past chats already is).
# features.ps1 dot-sources this file. Plain ASCII, no BOM.

$hdrLook = @{ icon = '#FF9A9A9A'; iconHover = '#FFCCCCCC'; hover = '#505A5D5E'; add = '#FF81B88B'; del = '#FFC98074'; edge = '#FF9A9A9A'; circle = '#FF1E1E1E' }
$hdrBookData = 'M17.593 3.322c1.1.128 1.907 1.077 1.907 2.185V21L12 17.25 4.5 21V5.507c0-1.108.806-2.057 1.907-2.185a48.507 48.507 0 0 1 11.186 0Z'
$hdrBookedData = 'M6.32 2.577a49.255 49.255 0 0 1 11.36 0c1.497.174 2.57 1.46 2.57 2.93V21a.75.75 0 0 1-1.085.67L12 18.089l-7.165 3.583A.75.75 0 0 1 3.75 21V5.507c0-1.47 1.073-2.756 2.57-2.93Z'
$hdrClockData = 'M10 2.5C14.1421 2.5 17.5 5.85786 17.5 10C17.5 14.1421 14.1421 17.5 10 17.5C5.85786 17.5 2.5 14.1421 2.5 10C2.5 5.85786 5.85786 2.5 10 2.5ZM10 3.5C6.41015 3.5 3.5 6.41015 3.5 10C3.5 13.5899 6.41015 16.5 10 16.5C13.5899 16.5 16.5 13.5899 16.5 10C16.5 6.41015 13.5899 3.5 10 3.5ZM10 5C10.2761 5 10.5 5.22386 10.5 5.5V9.66895L13.6973 11.04L13.7852 11.0898C13.9763 11.2224 14.0552 11.4751 13.96 11.6973C13.8647 11.9193 13.6272 12.0372 13.3994 11.9902L13.3027 11.96L9.80273 10.46C9.61896 10.3811 9.5 10.2 9.5 10V5.5C9.5 5.22386 9.72386 5 10 5Z'
$hdrChatAddData = 'M10 2.5C14.1421 2.5 17.5 5.85786 17.5 10C17.5 14.1421 14.1421 17.5 10 17.5H3C2.79779 17.5 2.61549 17.3782 2.53809 17.1914C2.4607 17.0046 2.50349 16.7895 2.64648 16.6465L4.35547 14.9365C3.20124 13.6175 2.5 11.8906 2.5 10C2.5 5.85786 5.85786 2.5 10 2.5ZM10 3.5C6.41015 3.5 3.5 6.41015 3.5 10C3.5 11.7952 4.22659 13.4199 5.40332 14.5967L5.46582 14.6729C5.52017 14.7544 5.5498 14.8508 5.5498 14.9502C5.5498 15.0828 5.49709 15.2099 5.40332 15.3037L4.20703 16.5H10C13.5899 16.5 16.5 13.5899 16.5 10C16.5 6.41015 13.5899 3.5 10 3.5ZM10 7C10.2761 7 10.5 7.22386 10.5 7.5V9.5H12.5C12.7761 9.5 13 9.72386 13 10C13 10.2761 12.7761 10.5 12.5 10.5H10.5V12.5C10.5 12.7761 10.2761 13 10 13C9.72386 13 9.5 12.7761 9.5 12.5V10.5H7.5C7.22386 10.5 7 10.2761 7 10C7 9.72386 7.22386 9.5 7.5 9.5H9.5V7.5C9.5 7.22386 9.72386 7 10 7Z'
$hdrArrowData = 'M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3'

# One of Claude's icons, drawn on its own grid (20 or 24) and scaled to $size: never stretched.
$hdrIcon = {
    param([string]$data, [double]$grid, [double]$size, [switch]$Line, [double]$width = 1.5)
    $p = New-Object System.Windows.Shapes.Path
    $p.Data = [System.Windows.Media.Geometry]::Parse($(if ($Line) { $data } else { "F1 $data" }))
    $p.Stretch = 'None'; $p.Width = $grid; $p.Height = $grid
    if ($Line) { $p.Stroke = & $featBrush $hdrLook.icon; $p.StrokeThickness = $width; $p.StrokeStartLineCap = 'Round'; $p.StrokeEndLineCap = 'Round'; $p.StrokeLineJoin = 'Round' }
    else { $p.Fill = & $featBrush $hdrLook.icon }
    $box = New-Object System.Windows.Controls.Viewbox
    $box.Width = $size; $box.Height = $size; $box.Stretch = 'Uniform'; $box.Child = $p
    $box
}
$hdrPaint = {
    param($button, [bool]$hover)
    $fg = & $featBrush $(if ($hover) { $hdrLook.iconHover } else { $hdrLook.icon })
    $path = $null; try { $path = $button.Content.Child } catch { }
    if ($path -is [System.Windows.Shapes.Path]) { if ($path.Stroke) { $path.Stroke = $fg } else { $path.Fill = $fg } }
}
# A ghost button of the panel's header: 28 px, 4 px around a 20 px icon, 4 px corners.
$hdrGhost = {
    param($name, $tip, $content, [scriptblock]$click)
    $b = New-Object System.Windows.Controls.Button
    $b.Name = $name; $b.ToolTip = $tip; $b.Content = $content; $b.Cursor = 'Hand'
    $b.Width = 28; $b.Height = 28; $b.Margin = '0,-2,4,-2'; $b.Padding = '4'; $b.Focusable = $true
    $b.Template = [System.Windows.Markup.XamlReader]::Parse('<ControlTemplate xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" TargetType="Button"><Border x:Name="Bg" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" CornerRadius="4" Background="Transparent" Padding="{TemplateBinding Padding}"><ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/></Border><ControlTemplate.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter TargetName="Bg" Property="Background" Value="#505A5D5E"/></Trigger></ControlTemplate.Triggers></ControlTemplate>')
    $b.Add_MouseEnter({ param($s) & $hdrPaint $s $true })
    $b.Add_MouseLeave({ param($s) & $hdrPaint $s $false })
    $b.Add_Click($click)
    $b
}

# ---------------------------------------------------------------- the top bar
$hdrDiffIns = New-Object System.Windows.Controls.TextBlock
$hdrDiffDel = New-Object System.Windows.Controls.TextBlock
$hdrDiffFiles = New-Object System.Windows.Controls.TextBlock
$hdrDiffRow = New-Object System.Windows.Controls.StackPanel
$hdrDiffRow.Orientation = 'Horizontal'; $hdrDiffRow.Name = 'LangSkip'
foreach ($tb in @($hdrDiffIns, $hdrDiffDel, $hdrDiffFiles)) {
    $tb.FontFamily = 'Consolas'; $tb.FontSize = 11.05; $tb.VerticalAlignment = 'Center'
    [void]$hdrDiffRow.Children.Add($tb)
}
$hdrDiffIns.Foreground = & $featBrush $hdrLook.add; $hdrDiffDel.Foreground = & $featBrush $hdrLook.del; $hdrDiffFiles.Foreground = & $featBrush '#FFCCCCCC'
$hdrDiffDel.Margin = '3,0,0,0'
$hdrDiff = & $hdrGhost 'DiffButton' '' $hdrDiffRow { try { & $parOpenChanges } catch { & $featNote "changes: $_" } }
$hdrDiff.Width = [double]::NaN; $hdrDiff.Padding = '8,2,8,2'; $hdrDiff.Visibility = 'Collapsed'
$hdrBook = & $hdrGhost 'BookmarksButton' 'Bookmarks' (& $hdrIcon $hdrBookData 24 20 -Line) { & $hdrOpenBookmarks }
$hdrHist = & $hdrGhost 'HistoryButton' 'Session history' (& $hdrIcon $hdrClockData 20 20) { try { & $chatsPastOpen } catch { & $featNote "past chats: $_" } }
try {
    $hdrBar = $ui.CloseButton.Parent
    $at = $hdrBar.Children.IndexOf($chatsNewBtn)
    if ($at -lt 0) { $at = 0 }
    foreach ($b in @($hdrHist, $hdrBook, $hdrDiff)) { $hdrBar.Children.Insert($at, $b) }
    # + New chat: the panel's New session icon (a speech bubble with a plus).
    $chatsNewBtn.Content = & $hdrIcon $hdrChatAddData 20 20
    $chatsNewBtn.Name = 'NewChatButton'; $chatsNewBtn.Width = 28; $chatsNewBtn.Height = 28; $chatsNewBtn.Margin = '0,-2,0,-2'
    $chatsNewBtn.Add_MouseEnter({ param($s) & $hdrPaint $s $true }); $chatsNewBtn.Add_MouseLeave({ param($s) & $hdrPaint $s $false })
}
catch { & $featNote "header buttons: $_" }

$hdrShort = { param([double]$n) if ($n -ge 1000) { $v = [Math]::Round($n / 1000, $(if ($n -lt 10000) { 1 } else { 0 }), [MidpointRounding]::AwayFromZero); "$($v.ToString([System.Globalization.CultureInfo]::InvariantCulture))k" } else { "$([int]$n)" } }
$hdrPlural = { param([double]$n, [string]$word) $key = if ($n -eq 1) { "{n} $word" } else { "{n} $($word)s" }; (Tr $key) -replace '\{n\}', ([int]$n).ToString('N0', [System.Globalization.CultureInfo]::InvariantCulture) }
$script:hdrDiffShown = ''
$hdrDrawDiff = {
    $c = @($script:chatsList) | Where-Object { "$($_.path)" -eq "$($live.path)" } | Select-Object -First 1
    $d = if ($c) { $c.diff } else { $null }
    $files = 0; $added = 0; $removed = 0
    if ($d -is [System.Collections.IDictionary]) { $files = [int]$d.files; $added = [int]$d.added; $removed = [int]$d.removed }
    $script:hdrFiles = $files
    # The active language (a switch in Settings or by the language menu), not only the saved setting.
    $lg = try { [MiniPlayerLang.Words]::Lang } catch { "$($script:featCfg.language)" }
    $key = "$files|$added|$removed|$lg"
    if ($key -eq $script:hdrDiffShown) { return }
    $script:hdrDiffShown = $key
    $hdrDiffIns.Text = if ($added -gt 0) { '+' + (& $hdrShort $added) } else { '' }
    $hdrDiffDel.Text = if ($removed -gt 0) { '-' + (& $hdrShort $removed) } else { '' }
    $hdrDiffDel.Margin = if ($added -gt 0) { '3,0,0,0' } else { '0' }
    $hdrDiffFiles.Text = if (-not $added -and -not $removed -and $files) { & $hdrPlural $files 'file' } else { '' }
    $parts = @((Tr 'Review changes') + ': ' + (& $hdrPlural $files 'file'))
    $n = [System.Globalization.CultureInfo]::InvariantCulture
    if ($added -gt 0) { $parts += ((Tr $(if ($added -eq 1) { '{n} line added' } else { '{n} lines added' })) -replace '\{n\}', $added.ToString('N0', $n)) }
    if ($removed -gt 0) { $parts += ((Tr $(if ($removed -eq 1) { '{n} line removed' } else { '{n} lines removed' })) -replace '\{n\}', $removed.ToString('N0', $n)) }
    # No files changed: the counter is hidden, and so is its tooltip.
    $hdrDiff.ToolTip = if ($files) { ($parts -join ', ') + '. ' + (Tr 'Leaves out files changed only by shell commands, and may miss others.') } else { $null }
}
$script:hdrFiles = 0
$hdrProbe = New-Object System.Windows.Controls.TextBlock
$hdrShow = { param($b, [bool]$on) $v = if ($on) { 'Visible' } else { 'Collapsed' }; if ("$($b.Visibility)" -ne $v) { $b.Visibility = $v } }
# Which header icons fit. By width as in VS Code (counter above 360 px, Bookmarks and Session
# history above 400 px), and they give way before + New chat and the heading: chats.ps1 first
# hides the BETA tag and makes the phase tag a dot, then hides + when the heading would be
# narrower than 120 px with it; so Bookmarks / Session history go, then the counter, while the
# heading (as if BETA hidden and the tag a dot) would get less than that.
$hdrRoom = {
    $w = $window.ActualWidth
    $diffOn = $script:hdrFiles -gt 0 -and $w -gt 360
    $bookOn = $w -gt 400
    if ($diffOn -or $bookOn) {
        # Room as if none of these icons were shown, so the answer does not depend on the last one
        # (deciding from the bar as it is made them blink in and out).
        $inf = New-Object System.Windows.Size ([double]::PositiveInfinity), ([double]::PositiveInfinity)
        $title = $ui.TitleText
        $have = $title.ActualWidth
        foreach ($b in @($hdrDiff, $hdrBook, $hdrHist)) { if ("$($b.Visibility)" -eq 'Visible') { $have += $b.ActualWidth + $b.Margin.Left + $b.Margin.Right } }
        if ("$($chatsNewBtn.Visibility)" -ne 'Visible') { $have -= 28 }
        if ($script:phaseDot -and $phaseHolder.Content -and -not [object]::ReferenceEquals($phaseHolder.Content, $script:phaseDot)) { $script:phaseDot.Measure($inf); $have += $phaseHolder.ActualWidth - $script:phaseDot.DesiredSize.Width }
        if (-not $script:betaTag) { $script:betaTag = $window.FindName('BetaTag') }
        if ($script:betaTag -and "$($script:betaTag.Visibility)" -eq 'Visible') { $have += $script:betaTag.ActualWidth + $script:betaTag.Margin.Left }
        $hdrProbe.FontFamily = $title.FontFamily; $hdrProbe.FontSize = $title.FontSize; $hdrProbe.Text = $title.Text; $hdrProbe.Measure($inf)
        $need = [Math]::Max([Math]::Min($hdrProbe.DesiredSize.Width + $title.Margin.Left + $title.Margin.Right, 110), 92)
        $hdrDiff.Measure($inf); $diffW = $hdrDiff.DesiredSize.Width + 4
        if ($diffOn -and $have - $diffW -lt $need) { $diffOn = $false; $bookOn = $false }
        if ($diffOn) { $have -= $diffW }
        if ($bookOn -and $have - 64 -lt $need) { $bookOn = $false }
    }
    $was = "$($hdrDiff.Visibility)$($hdrBook.Visibility)"
    & $hdrShow $hdrDiff $diffOn; & $hdrShow $hdrBook $bookOn; & $hdrShow $hdrHist $bookOn
    if ("$($hdrDiff.Visibility)$($hdrBook.Visibility)" -ne $was) { $window.UpdateLayout() }
}
$hdrFit = { & $hdrDrawDiff; & $hdrRoom }
$hdrPlainPhaseFit = $phaseFit
$phaseFit = { & $hdrRoom; & $hdrPlainPhaseFit }
$window.Add_SizeChanged({ try { & $hdrFit } catch { } })
$hdrTimer = New-Object System.Windows.Threading.DispatcherTimer
$hdrTimer.Interval = [TimeSpan]::FromSeconds(1)
$hdrTimer.Add_Tick({ try { & $hdrFit; & $hdrReadMarks } catch { & $featNote "header: $_" } })

# ---------------------------------------------------------------- bookmarks (VS Code's own file)
$hdrMarksDir = if ($env:MIRROR_BOOKMARKS_DIR) { $env:MIRROR_BOOKMARKS_DIR } else { Join-Path $env:APPDATA 'Code\User\globalStorage\anthropic.claude-code\session-bookmarks' }
$script:hdrMarks = @{}; $script:hdrMarksKey = ''
$hdrChatId = { if ("$($live.path)") { [System.IO.Path]::GetFileNameWithoutExtension("$($live.path)") } else { '' } }
$hdrReadMarks = {
    $id = & $hdrChatId
    $f = Join-Path $hdrMarksDir "$id.json"
    $stamp = "$id|" + $(if ($id -and (Test-Path $f)) { [System.IO.File]::GetLastWriteTimeUtc($f).Ticks } else { 0 })
    if ($stamp -eq $script:hdrMarksKey) { return }
    $script:hdrMarksKey = $stamp
    $m = @{}
    if ($id -and (Test-Path $f)) {
        try { $j = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText($f)); foreach ($b in @($j.bookmarks)) { if ($b -is [System.Collections.IDictionary] -and "$($b.uuid)") { $m["$($b.uuid)"] = $b } } } catch { }
    }
    $script:hdrMarks = $m
    # A bookmark names one line of the record; the reply it belongs to (message id) is found by bookmarks.js.
    if (-not $m.Count) { $script:hdrMarkMids = @{}; return }
    & $hdrRun 'bookmarks.js' @('marks', $id, "$($live.path)") {
        param($out)
        $r = $null; try { $r = $jsonReader.DeserializeObject("$out".Trim()) } catch { }
        $mids = @{}
        if ($r -is [System.Collections.IDictionary]) { foreach ($k in @($r.Keys)) { $mids["$($r[$k])"] = "$k" } }
        $script:hdrMarkMids = $mids
        if ($script:hdrBmkItem) { & $hdrBmkLook $script:hdrBmkItem ([bool]$hdrBmk.IsMouseOver) }
    }
}
$script:hdrMarkMids = @{}
# The bookmark that covers this item (its own line, or another line of the same reply), or ''.
$hdrMarkOf = {
    param($item)
    $u = "$($item.uuid)"; $mid = "$($item.mid)"
    if ($u -and $script:hdrMarks.ContainsKey($u)) { return $u }
    if ($mid -and $script:hdrMarkMids.ContainsKey($mid)) { return "$($script:hdrMarkMids[$mid])" }
    ''
}
$hdrIsMarked = { param($item) [bool](& $hdrMarkOf $item) }

# node <file>.js ... on its own thread; $done gets the printed text.
$hdrRun = {
    param([string]$js, [string[]]$words, [scriptblock]$done)
    if (-not $script:smartNode) { if ($done) { & $done '{"error":"Node.js is not installed"}' }; return }
    $a = @{ node = $script:smartNode; js = (Join-Path $dir $js); words = $words; marks = "$env:MIRROR_BOOKMARKS_DIR" }
    & $featRun {
        param($a)
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $a.node
        $quote = { param($t) '"' + ("$t" -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"' }
        $psi.Arguments = (@($a.js) + @($a.words) | ForEach-Object { & $quote $_ }) -join ' '
        $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
        $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
        $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
        if ($a.marks) { $psi.EnvironmentVariables['MIRROR_BOOKMARKS_DIR'] = $a.marks }
        $p = [System.Diagnostics.Process]::Start($psi)
        $out = $p.StandardOutput.ReadToEnd(); [void]$p.StandardError.ReadToEnd()
        [void]$p.WaitForExit(60000)
        $out
    } $a $done
}
$hdrIso = { param($item) $v = $item.iso; if ($v -is [datetime]) { $v.ToUniversalTime().ToString('o') } else { "$v" } }

$hdrToggleMark = {
    param($item)
    $id = & $hdrChatId
    if (-not $id -or -not "$($item.uuid)") { return }
    $had = & $hdrMarkOf $item
    $on = -not $had
    $u = if ($had) { $had } else { "$($item.uuid)" }
    # Shown at once; the file is written by bookmarks.js (the same format VS Code reads).
    if ($on) { $script:hdrMarks[$u] = @{ uuid = $u } }
    else { $script:hdrMarks.Remove($u); foreach ($k in @($script:hdrMarkMids.Keys)) { if ("$($script:hdrMarkMids[$k])" -eq $u) { $script:hdrMarkMids.Remove($k) } } }
    if ($script:hdrBmkItem -and [object]::ReferenceEquals($script:hdrBmkItem, $item)) { & $hdrBmkLook $item $true }
    & $hdrRun 'bookmarks.js' @('set', $id, $u, $(if ($on) { 'on' } else { 'off' }), (& $hdrIso $item), "$($live.path)") {
        param($out)
        if ("$out" -match '"error"') { & $say (Tr 'Could not do it'); & $featNote "bookmark: $out" }
        $script:hdrMarksKey = ''; & $hdrReadMarks
        if ($script:hdrBookWin) { & $hdrOpenBookmarks }
    }
}

$script:hdrBookWin = $null; $script:hdrBookPick = ''
$hdrOpenBookmarks = {
    $id = & $hdrChatId
    if (-not $id) { & $say (Tr 'No chat.'); return }
    $script:hdrMarksKey = ''; & $hdrReadMarks
    $script:hdrBookList = @($script:hdrMarks.Values | Sort-Object { $w = $_.writtenAt; if ($w) { [double]$w } else { [double]$_.addedAt } })
    $uuids = @($script:hdrBookList | ForEach-Object { "$($_.uuid)" })
    $show = {
        param($texts)
        $w = $script:hdrBookWin
        if (-not $w) {
            $w = New-Object System.Windows.Window
            $w.Title = Tr 'Bookmarks'; $w.Width = 380; $w.Height = 440; $w.WindowStartupLocation = 'CenterOwner'
            try { $w.Owner = $window } catch { }
            $w.Background = & $featBrush '#FF252526'; $w.Foreground = & $featBrush '#FFCCCCCC'; $w.FontFamily = 'Segoe UI'; $w.FontSize = 13
            $w.Add_Closed({ $script:hdrBookWin = $null })
            $script:hdrBookWin = $w
        }
        $stack = New-Object System.Windows.Controls.DockPanel; $stack.Margin = '12'
        $title = & $featText (Tr 'Bookmarks') 13 '#FFCCCCCC'; $title.FontWeight = 'SemiBold'; $title.Margin = '0,0,0,8'
        [System.Windows.Controls.DockPanel]::SetDock($title, 'Top'); [void]$stack.Children.Add($title)
        if (-not $script:hdrBookList.Count) {
            $e = & $featText (Tr 'Bookmark a response with the bookmark button under it to keep it here.') 13 '#FF9A9A9A'; $e.TextWrapping = 'Wrap'
            [System.Windows.Controls.DockPanel]::SetDock($e, 'Top'); [void]$stack.Children.Add($e)
        }
        else {
            $rows = New-Object System.Windows.Controls.StackPanel; $rows.Name = 'LangSkip'
            [System.Windows.Controls.DockPanel]::SetDock($rows, 'Top')
            $sel = $null
            foreach ($b in $script:hdrBookList) {
                $u = "$($b.uuid)"; $tx = $texts[$u]
                $first = if ($tx -is [System.Collections.IDictionary]) { "$($tx.first)" } else { Tr "Response can't be shown" }
                $at = $b.writtenAt; if (-not $at) { $at = $b.addedAt }
                $when = try { ([DateTimeOffset]::FromUnixTimeMilliseconds([long]$at)).LocalDateTime.ToString('h:mm tt') } catch { '' }
                $row = New-Object System.Windows.Controls.Button; $row.Tag = $u; $row.Cursor = 'Hand'; $row.HorizontalContentAlignment = 'Stretch'
                $row.Template = [System.Windows.Markup.XamlReader]::Parse('<ControlTemplate xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" TargetType="Button"><Border x:Name="Bg" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" CornerRadius="4" Background="{TemplateBinding Background}" Padding="8,6,8,6"><ContentPresenter/></Border><ControlTemplate.Triggers><Trigger Property="IsMouseOver" Value="True"><Setter TargetName="Bg" Property="Background" Value="#FF37373D"/></Trigger></ControlTemplate.Triggers></ControlTemplate>')
                $row.Background = if ($u -eq $script:hdrBookPick) { & $featBrush '#FF37373D' } else { [System.Windows.Media.Brushes]::Transparent }
                $g = New-Object System.Windows.Controls.DockPanel
                $tm = & $featText $when 11 '#FF9A9A9A'; $tm.Margin = '8,0,0,0'; [System.Windows.Controls.DockPanel]::SetDock($tm, 'Right'); [void]$g.Children.Add($tm)
                $ft = & $featText $first 13 '#FFCCCCCC'; $ft.TextTrimming = 'CharacterEllipsis'; [void]$g.Children.Add($ft)
                $row.Content = $g
                $row.Add_Click({ param($s) $script:hdrBookPick = "$($s.Tag)"; & $hdrOpenBookmarks })
                [void]$rows.Children.Add($row)
                if ($u -eq $script:hdrBookPick) { $sel = @{ uuid = $u; text = $tx } }
            }
            [void]$stack.Children.Add($rows)
            if ($sel) {
                $line = New-Object System.Windows.Controls.Border; $line.BorderBrush = & $featBrush '#FF474747'; $line.BorderThickness = '0,1,0,0'; $line.Margin = '0,8,0,8'
                [System.Windows.Controls.DockPanel]::SetDock($line, 'Top'); [void]$stack.Children.Add($line)
                $acts = New-Object System.Windows.Controls.DockPanel; [System.Windows.Controls.DockPanel]::SetDock($acts, 'Top')
                $off = & $hdrGhost 'BookmarkOff' (Tr 'Remove bookmark') (& $hdrIcon $hdrBookedData 24 14) { & $hdrToggleMark @{ uuid = $script:hdrBookPick }; $script:hdrBookPick = '' }
                $off.Width = 20; $off.Height = 20; $off.Padding = '3'; $off.Margin = '0'
                [System.Windows.Controls.DockPanel]::SetDock($off, 'Right'); [void]$acts.Children.Add($off)
                $where = $null
                $selMid = @($script:hdrMarkMids.Keys | Where-Object { "$($script:hdrMarkMids[$_])" -eq $sel.uuid }) | Select-Object -First 1
                for ($i = 0; $i -lt $script:chat.Count; $i++) { if ("$($script:chat[$i].uuid)" -eq $sel.uuid -or ($selMid -and "$($script:chat[$i].mid)" -eq "$selMid")) { $where = $i } }
                if ($null -ne $where) {
                    $go = & $featText (Tr 'Show in session') 13 '#FF3794FF'; $go.Cursor = 'Hand'; $go.Tag = $where
                    $go.Add_MouseLeftButtonUp({ param($s) try { $ui.ChatPanel.Children[[int]$s.Tag].BringIntoView() } catch { }; try { $script:hdrBookWin.Close() } catch { } })
                    [void]$acts.Children.Add($go)
                }
                else { [void]$acts.Children.Add((& $featText (Tr 'No longer shown in the session') 13 '#FF9A9A9A')) }
                [void]$stack.Children.Add($acts)
                $body = New-Object System.Windows.Controls.TextBox
                $body.IsReadOnly = $true; $body.TextWrapping = 'Wrap'; $body.VerticalScrollBarVisibility = 'Auto'; $body.BorderThickness = 0; $body.Name = 'LangSkip'
                $body.Background = [System.Windows.Media.Brushes]::Transparent; $body.Foreground = & $featBrush '#FFCCCCCC'; $body.Margin = '0,6,0,0'
                $body.Text = if ($sel.text -is [System.Collections.IDictionary]) { "$($sel.text.text)" } else { Tr "This response can't be shown because its session history can't be found or read." }
                [void]$stack.Children.Add($body)
            }
            else {
                $hint = & $featText (Tr 'Click a bookmark to show it here.') 13 '#FF9A9A9A'; $hint.Margin = '0,8,0,0'
                [System.Windows.Controls.DockPanel]::SetDock($hint, 'Top'); [void]$stack.Children.Add($hint)
            }
        }
        $w.Content = $stack
        if (-not $w.IsVisible) { $w.Show() }
    }
    if (-not $uuids.Count) { & $show @{}; return }
    $script:hdrBookShow = $show
    & $hdrRun 'bookmarks.js' (@('texts', "$($live.path)") + $uuids) {
        param($out)
        $t = @{}; try { $t = $jsonReader.DeserializeObject("$out".Trim()) } catch { }
        if (-not ($t -is [System.Collections.IDictionary])) { $t = @{} }
        & $script:hdrBookShow $t
    }
}

# ---------------------------------------------------------------- rewind / fork at a message of yours
# Claude Code's own checkpoints (checkpoints.js), as the round arrow's menu in Claude's panel:
# Fork session from here, Rewind code to here, Fork session and rewind code. A rewind first
# shows what changes (lines, files, the warning) and asks; a fork opens in VS Code through the
# add-on (Claude's "Open in New Tab" with that chat). The job waits in $script:hdrRwJob because
# the answers come back later on a timer (a scriptblock does not keep the caller's variables).
$hdrNoWord = { param($key, $err) (Tr $key) -replace '\{error\}', (Tr "$err") }
$hdrBusy = {
    $c = @($script:chatsList) | Where-Object { "$($_.path)" -eq "$($live.path)" } | Select-Object -First 1
    $c -and ("$($c.state)" -eq 'working' -or "$($c.state)" -eq 'compacting')
}
$hdrRewind = {
    param($item, [bool]$withFork)
    $rec = "$($live.path)"; $uuid = "$($item.uuid)"
    if (-not $rec -or -not $uuid) { & $say (& $hdrNoWord "Couldn$([char]0x2019)t rewind code: {error}" 'No file checkpoint found for this message.'); return }
    if (& $hdrBusy) { & $say (Tr $(if ($withFork) { 'Claude is still working. Fork the session once it has finished.' } else { 'Claude is still working. Rewind once it has finished.' })); return }
    $script:hdrRwJob = @{ rec = $rec; uuid = $uuid; fork = $withFork; text = "$($item.text)" }
    & $say (Tr "Checking code changes$([char]0x2026)")
    & $hdrRun 'checkpoints.js' @('rewind-preview', $rec, $uuid) {
        param($out)
        $job = $script:hdrRwJob; if (-not $job) { return }
        $p = & $smartParse $out
        if (-not ($p -is [System.Collections.IDictionary]) -or -not $p.ok) { & $say (& $hdrNoWord "Couldn$([char]0x2019)t rewind code: {error}" $(if ($p -is [System.Collections.IDictionary] -and $p.error) { $p.error } else { 'No file checkpoint found for this message.' })); return }
        $title = Tr $(if ($job.fork) { 'Fork and rewind' } else { 'Rewind code' })
        $same = $p.same -or -not @($p.files).Count
        if ($same -and -not $job.fork) { & $say (Tr 'The code has not changed, so no code will be restored.'); return }
        if ($same) { $ask = Tr 'The code has not changed, so no code will be restored.' }
        else {
            $sum = (Tr '{del} will be removed and {add} will be added across {files}:') -replace '\{del\}', (& $hdrPlural $p.removed 'line') -replace '\{add\}', (& $hdrPlural $p.added 'line') -replace '\{files\}', (& $hdrPlural @($p.files).Count 'file')
            $files = (@($p.files) | Select-Object -First 12 | ForEach-Object { "  $_" }) -join "`n"
            if (@($p.files).Count -gt 12) { $files += "`n  ..." }
            $ask = "$sum`n$files`n`n" + (Tr 'Restored files go back whole, losing later changes by anyone. Bash changes to other files are not undone.')
        }
        if ([System.Windows.MessageBox]::Show($ask, $title, 'OKCancel', 'Warning') -ne 'OK') { $script:hdrRwJob = $null; return }
        $job.id = if ($same) { '' } else { "$($p.id)" }
        if (-not $job.id) { & $hdrForkNow; return }
        & $hdrRun 'checkpoints.js' @('rewind', $job.rec, $job.uuid, $job.id) {
            param($out2)
            $job = $script:hdrRwJob; if (-not $job) { return }
            $r = & $smartParse $out2
            if (-not ($r -is [System.Collections.IDictionary] -and $r.ok)) { & $say ((Tr "Couldn$([char]0x2019)t rewind code") + $(if ($r -is [System.Collections.IDictionary] -and $r.error) { ': ' + (Tr "$($r.error)") } else { '' })); $script:hdrRwJob = $null; return }
            & $featNote "rewind: $out2"
            if ($job.fork) { & $hdrForkNow } else { & $say (Tr 'Code rewind successful'); $script:hdrRwJob = $null }
        }
    }
}
# "Fork session from here": the fork is written by checkpoints.js, then VS Code opens it.
$hdrFork = {
    param($item)
    $rec = "$($live.path)"; $uuid = "$($item.uuid)"
    if (-not $rec -or -not $uuid) { & $say (Tr "Couldn$([char]0x2019)t fork the session"); return }
    if (& $hdrBusy) { & $say (Tr 'Claude is still working. Fork the session once it has finished.'); return }
    $script:hdrRwJob = @{ rec = $rec; uuid = $uuid; fork = $true }
    & $hdrForkNow
}
$hdrForkNow = {
    $job = $script:hdrRwJob; if (-not $job) { return }
    & $hdrRun 'checkpoints.js' @('fork', $job.rec, $job.uuid) {
        param($out)
        $script:hdrRwJob = $null
        $f = & $smartParse $out
        if (-not ($f -is [System.Collections.IDictionary] -and $f.ok)) { & $say ((Tr "Couldn$([char]0x2019)t fork the session") + $(if ($f -is [System.Collections.IDictionary] -and $f.error) { ': ' + "$($f.error)" } else { '' })); return }
        & $featNote "fork: $out"
        $c = @($script:chatsList) | Where-Object { "$($_.path)" -eq "$($live.path)" } | Select-Object -First 1
        $cwd = if ("$($f.cwd)") { "$($f.cwd)" } elseif ($c) { "$($c.cwd)" } else { '' }
        $fields = if ($f.fresh) { @{ text = "$($f.text)"; newChat = $true; draft = $true } } else { @{ text = "$($f.text)"; openSession = "$($f.sessionId)" } }
        & $hdrAskAddon $fields $cwd
    }
}
# One request to the add-on in the chat's own VS Code window; its answer is read by a timer.
$hdrAskAddon = {
    param([hashtable]$fields, [string]$cwd)
    $id = "win-fork-$([DateTime]::UtcNow.Ticks)"
    $fields.id = $id; $fields.cwd = $cwd; if (-not $fields.ContainsKey('text')) { $fields.text = '' }
    # Written only once no other request waits to be taken (chats.ps1): a message just sent is never replaced.
    $script:hdrAddonWait = @{ id = $id; at = Get-Date; json = ($fields | ConvertTo-Json -Compress); written = $false }
    if (& $chatsRequestFree) {
        if (-not (& $chatsRequestWrite $script:hdrAddonWait.json)) { $script:hdrAddonWait = $null; & $say (Tr "The fork was made, but VS Code could not open it. Open it from Session history in Claude's panel."); return }
        $script:hdrAddonWait.written = $true
    }
    if (-not $script:hdrAddonTimer) {
        $script:hdrAddonTimer = New-Object System.Windows.Threading.DispatcherTimer
        $script:hdrAddonTimer.Interval = [TimeSpan]::FromMilliseconds(25)
        $script:hdrAddonTimer.Add_Tick({
                $w = $script:hdrAddonWait; if (-not $w) { $script:hdrAddonTimer.Stop(); return }
                if (-not $w.written) {
                    if ((& $chatsRequestFree) -and (& $chatsRequestWrite $w.json)) { $w.written = $true; $w.at = Get-Date }
                    elseif (((Get-Date) - $w.at).TotalSeconds -gt 5) { $script:hdrAddonWait = $null; $script:hdrAddonTimer.Stop(); & $say (Tr "The fork was made, but VS Code could not open it. Open it from Session history in Claude's panel.") }
                    return
                }
                $ack = $null; try { $ack = Get-Content (Join-Path $dir 'bridge\ack.json') -Raw -ErrorAction Stop | ConvertFrom-Json } catch { }
                if ($ack -and "$($ack.id)" -eq $w.id) {
                    $script:hdrAddonWait = $null; $script:hdrAddonTimer.Stop()
                    if ($ack.ok) { & $say (Tr 'Session forked') } else { & $say ((Tr 'Session forked. VS Code did not open it: {error}') -replace '\{error\}', "$($ack.error)") }
                }
                elseif (((Get-Date) - $w.at).TotalSeconds -gt 10) {
                    $script:hdrAddonWait = $null; $script:hdrAddonTimer.Stop()
                    & $chatsRequestTakeBack $w.id
                    & $say (Tr "The fork was made, but VS Code could not open it. Open it from Session history in Claude's panel.")
                }
            })
    }
    $script:hdrAddonTimer.Start()
}

# ---------------------------------------------------------------- hover buttons over the conversation
$hdrLayer = New-Object System.Windows.Controls.Canvas
$hdrLayer.ClipToBounds = $true
[System.Windows.Controls.Grid]::SetRow($hdrLayer, 3)
[System.Windows.Controls.Panel]::SetZIndex($hdrLayer, 5)
try { [void]$ui.ClaudeBox.Parent.Children.Add($hdrLayer) } catch { & $featNote "header layer: $_" }
# Bookmark response: 20 px, 2 px around a 14 px icon, beside Copy response.
$hdrBmk = New-Object System.Windows.Controls.Border
$hdrBmk.Width = 20; $hdrBmk.Height = 20; $hdrBmk.Padding = '3'; $hdrBmk.CornerRadius = 4; $hdrBmk.Cursor = 'Hand'; $hdrBmk.Visibility = 'Collapsed'
$hdrBmk.Background = [System.Windows.Media.Brushes]::Transparent
[void]$hdrLayer.Children.Add($hdrBmk)
# Message actions: a 20 px circle, .5 px edge, 3 px inside, the arrow at .9.
$hdrRw = New-Object System.Windows.Controls.Border
$hdrRw.Width = 20; $hdrRw.Height = 20; $hdrRw.Padding = '3'; $hdrRw.CornerRadius = 14; $hdrRw.Cursor = 'Hand'; $hdrRw.Visibility = 'Collapsed'
$hdrRw.BorderThickness = '0.5'; $hdrRw.BorderBrush = & $featBrush $hdrLook.edge; $hdrRw.Background = & $featBrush $hdrLook.circle
$hdrRwIcon = & $hdrIcon $hdrArrowData 24 13 -Line -width 3
$hdrRwIcon.RenderTransformOrigin = '0.5,0.5'; $hdrRwIcon.RenderTransform = New-Object System.Windows.Media.ScaleTransform(0.9, 0.9)
$hdrRw.Child = $hdrRwIcon; $hdrRw.Opacity = 0.7
[void]$hdrLayer.Children.Add($hdrRw)
$script:hdrBmkItem = $null; $script:hdrRwItem = $null

$hdrBmkLook = {
    param($item, [bool]$hover)
    $on = & $hdrIsMarked $item
    $hdrBmk.Child = & $hdrIcon $(if ($on) { $hdrBookedData } else { $hdrBookData }) 24 14 -Line:(-not $on)
    $tip = if ($on) { 'Remove bookmark' } else { 'Bookmark response' }
    $hdrBmk.ToolTip = Tr $tip
    $hdrBmk.Background = if ($hover) { & $featBrush $copyLook.back } else { [System.Windows.Media.Brushes]::Transparent }
    & $hdrPaint ([pscustomobject]@{ Content = $hdrBmk.Child }) $hover
}
$hdrFind = {
    param($e)
    $node = $e.OriginalSource; $row = $null
    while ($node -and -not [object]::ReferenceEquals($node, $ui.ChatPanel)) {
        $row = $node
        $node = if ($node -is [System.Windows.Media.Visual]) { [System.Windows.Media.VisualTreeHelper]::GetParent($node) } else { [System.Windows.LogicalTreeHelper]::GetParent($node) }
    }
    if (-not $node -or -not ($row -is [System.Windows.UIElement])) { return $null }
    $index = $ui.ChatPanel.Children.IndexOf($row)
    if ($index -lt 0 -or $index -ge $script:chat.Count) { return $null }
    @{ index = $index; row = $row; item = $script:chat[$index] }
}
$script:hdrLastMove = [datetime]::MinValue
$ui.ClaudeBox.Add_PreviewMouseMove({
        param($s, $e)
        try {
            if ($hdrBmk.IsMouseOver -or $hdrRw.IsMouseOver) { return }
            if (((Get-Date) - $script:hdrLastMove).TotalMilliseconds -lt 25) { return }
            $script:hdrLastMove = Get-Date
            $f = & $hdrFind $e
            # Beside Copy response (copy.ps1 puts it 21 px in, 6 px above the row's end).
            if ($f -and $f.item.kind -eq 'claude' -and "$($f.item.uuid)" -and (& $copyIsLastOfTurn $f.index)) {
                $p = $f.row.TranslatePoint((New-Object System.Windows.Point(43, ($f.row.ActualHeight - 6))), $hdrLayer)
                [System.Windows.Controls.Canvas]::SetLeft($hdrBmk, $p.X); [System.Windows.Controls.Canvas]::SetTop($hdrBmk, $p.Y)
                if (-not [object]::ReferenceEquals($script:hdrBmkItem, $f.item)) { $script:hdrBmkItem = $f.item; & $hdrBmkLook $f.item $false }
                $hdrBmk.Visibility = 'Visible'
            }
            else { $hdrBmk.Visibility = 'Collapsed'; $script:hdrBmkItem = $null }
            # The round arrow: top right of a message of yours, 10 px above it, kept inside the row.
            if ($f -and $f.item.kind -eq 'user' -and "$($f.item.uuid)") {
                $box = @($f.row.Children | Where-Object { $_ -is [System.Windows.Controls.Border] }) | Select-Object -Last 1
                if ($box) {
                    $p = $box.TranslatePoint((New-Object System.Windows.Point(0, -10)), $hdrLayer)
                    $r = $f.row.TranslatePoint((New-Object System.Windows.Point(($f.row.ActualWidth - 20), 0)), $hdrLayer)
                    [System.Windows.Controls.Canvas]::SetLeft($hdrRw, $r.X); [System.Windows.Controls.Canvas]::SetTop($hdrRw, $p.Y)
                    $script:hdrRwItem = $f.item; $hdrRw.ToolTip = Tr 'Message actions'; $hdrRw.Opacity = 0.7; $hdrRw.Visibility = 'Visible'
                }
            }
            elseif (-not $hdrRw.ContextMenu -or -not $hdrRw.ContextMenu.IsOpen) { $hdrRw.Visibility = 'Collapsed'; $script:hdrRwItem = $null }
        }
        catch { & $featNote "header hover: $_" }
    })
$ui.ClaudeBox.Add_MouseLeave({
        if (-not $hdrBmk.IsMouseOver) { $hdrBmk.Visibility = 'Collapsed' }
        if (-not $hdrRw.IsMouseOver -and -not ($hdrRw.ContextMenu -and $hdrRw.ContextMenu.IsOpen)) { $hdrRw.Visibility = 'Collapsed' }
    })
$ui.ClaudeScroll.Add_ScrollChanged({ param($s, $e) if ($e.VerticalChange) { $hdrBmk.Visibility = 'Collapsed'; if (-not ($hdrRw.ContextMenu -and $hdrRw.ContextMenu.IsOpen)) { $hdrRw.Visibility = 'Collapsed' } } })
$hdrBmk.Add_MouseEnter({ if ($script:hdrBmkItem) { & $hdrBmkLook $script:hdrBmkItem $true } })
$hdrBmk.Add_MouseLeave({ if ($script:hdrBmkItem) { & $hdrBmkLook $script:hdrBmkItem $false } })
$hdrBmk.Add_MouseLeftButtonUp({ param($s, $e) $e.Handled = $true; if ($script:hdrBmkItem) { & $hdrToggleMark $script:hdrBmkItem } })
$hdrRw.Add_MouseEnter({ $hdrRw.Opacity = 1; & $hdrPaint ([pscustomobject]@{ Content = $hdrRwIcon }) $true })
$hdrRw.Add_MouseLeave({ $hdrRw.Opacity = 0.7; & $hdrPaint ([pscustomobject]@{ Content = $hdrRwIcon }) $false })
$hdrRw.Add_MouseLeftButtonUp({
        param($s, $e)
        $e.Handled = $true
        $item = $script:hdrRwItem; if (-not $item) { return }
        $m = New-Object System.Windows.Controls.ContextMenu
        foreach ($pair in @(@('Fork session from here', 'fork'), @('Rewind code to here', 'rewind'), @('Fork session and rewind code', 'both'))) {
            $i = New-Object System.Windows.Controls.MenuItem; $i.Header = Tr $pair[0]; $i.Tag = @{ item = $item; act = $pair[1] }
            $i.Add_Click({ param($s2) $t2 = $s2.Tag; switch ($t2.act) { 'fork' { & $hdrFork $t2.item } 'rewind' { & $hdrRewind $t2.item $false } default { & $hdrRewind $t2.item $true } } })
            [void]$m.Items.Add($i)
        }
        $hdrRw.ContextMenu = $m; $m.PlacementTarget = $hdrRw; $m.Placement = 'Bottom'; $m.IsOpen = $true
    })

# ---------------------------------------------------------------- Smart menu: Bookmarks when the bar has no room
$hdrPlainSmart = $smartOpenMenu
$smartOpenMenu = {
    param($target)
    & $hdrPlainSmart $target
    if ("$($hdrBook.Visibility)" -eq 'Visible') { return }
    $i = & $smartItem (Tr 'Bookmarks') { & $hdrOpenBookmarks }
    $i.Name = 'Smart_bookmarks'
    $at = -1; for ($k = 0; $k -lt $smartMenu.Items.Count; $k++) { if ("$($smartMenu.Items[$k].Name)" -eq 'Smart_pastChats') { $at = $k + 1 } }
    if ($at -ge 0) { $smartMenu.Items.Insert($at, $i) } else { [void]$smartMenu.Items.Add($i) }
}

$hdrTimer.Start()
try { & $hdrFit } catch { }
& $featNote 'header loaded'
