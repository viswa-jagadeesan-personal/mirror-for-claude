# The command palette (Ctrl+K, or Smart menu > Find any button, setting or chat)
# for the Windows window. Dot-sourced by features.ps1 right after parity.ps1
# (it needs $catalogAct and $script:parCatalog). Plain ASCII, no BOM.
#
# The finding rules are the SAME as palette.js (browser and terminal players);
# selftest\palette_test.js runs both on the same words and fails when the order
# differs. Keep the two in step:
# - text to match = shown (translated) words + English words + id, lower case,
#   accents removed, spaces squeezed;
# - every typed word must be found: text starts with it 30, a word of the text
#   starts with it 20, inside the text 10, its letters in order inside one word
#   that starts with the same letter 2; else the entry is left out;
# - used lately +5 (newest) down to +1; higher first; same score keeps the order.

$palPlace = @{ top = 'Bar'; message = 'Message box'; smart = 'Smart menu'; tools = 'Tools' }
# Only the player's own Tr function (lang.ps1): a plain "Get-Command Tr" also finds Git's tr.exe on the
# PATH and started it once per label (wrong words, and hundreds of programs; 2026-11-15).
# Looked up until found, then remembered (one Get-Command per label made the palette take ~300 ms).
$script:palHasTr = $false
$palTr = { param($s) if (-not $script:palHasTr) { $script:palHasTr = [bool](Get-Command Tr -CommandType Function -ErrorAction SilentlyContinue) }; if ($script:palHasTr) { Tr $s } else { $s } }

# \p{Mn} = the NonSpacingMark letters (accents after FormD), removed in one pass.
$palNorm = {
    param($s)
    $d = "$s".ToLowerInvariant().Normalize([System.Text.NormalizationForm]::FormD)
    ([regex]::Replace([regex]::Replace($d, '\p{Mn}', ''), '\s+', ' ')).Trim()
}
# The same word score in C# (a script call per entry and word made each key press cost ~50 ms).
# $palWordScore below stays the reference; $palRank uses this when it compiled.
$palCs = @'
namespace MiniPlayerPalette {
    public static class Score {
        public static int Word(string w, string text) {
            if (text.StartsWith(w, System.StringComparison.Ordinal)) return 30;
            if ((" " + text).Contains(" " + w)) return 20;
            if (text.Contains(w)) return 10;
            foreach (string tw in text.Split(' ')) {
                if (tw.Length == 0 || tw[0] != w[0]) continue;
                int i = 0;
                foreach (char ch in tw) { if (ch == w[i]) i++; if (i == w.Length) return 2; }
            }
            return -1;
        }
        // Every word must be found; -1 when one is missing, else the sum.
        public static int All(string[] words, string text) {
            int total = 0;
            foreach (string w in words) { int s = Word(w, text); if (s < 0) return -1; total += s; }
            return total;
        }
    }
}
'@
$script:palFast = $false
try {
    if (-not ('MiniPlayerPalette.Score' -as [type])) {
        if (Get-Command Add-TypeCached -CommandType Function -ErrorAction SilentlyContinue) { Add-TypeCached 'palette' -TypeDefinition $palCs } else { Add-Type -TypeDefinition $palCs }
    }
    $script:palFast = [bool]('MiniPlayerPalette.Score' -as [type])
}
catch { $script:palFast = $false }
$palWordScore = {
    param([string]$w, [string]$text)
    if ($text.StartsWith($w, [StringComparison]::Ordinal)) { return 30 }
    if ((' ' + $text).Contains(' ' + $w)) { return 20 }
    if ($text.Contains($w)) { return 10 }
    foreach ($tw in $text.Split(' ')) {
        if (-not $tw -or $tw[0] -ne $w[0]) { continue }
        $i = 0
        foreach ($ch in $tw.ToCharArray()) { if ($ch -eq $w[$i]) { $i++ }; if ($i -eq $w.Length) { return 2 } }
    }
    -1
}
$palScore = {
    param($query, $hay)
    $total = 0
    foreach ($w in ((& $palNorm $query) -split ' ' | Where-Object { $_ })) {
        $s = & $palWordScore $w $hay
        if ($s -lt 0) { return -1 }
        $total += $s
    }
    $total
}

# Every entry: buttons of the shared list, every setting, every chat.
$palEntries = {
    param($cat, $values, $chats)
    $out = New-Object System.Collections.Generic.List[object]
    $add = { param($e, $english) $e.hay = & $palNorm ("$($e.label) $english $($e.id)"); $out.Add([pscustomobject]$e) }
    foreach ($a in @($cat.actions)) {
        $place = "$($a.place)"
        if (-not $palPlace.ContainsKey($place) -or "$($a.id)" -eq 'palette') { continue }
        if ($a.os -and "$($a.os)" -ne 'win32') { continue }
        $en = if ("$($a.only)" -eq 'phoneApp') { "$($a.elsewhere)" } else { "$($a.label)" }
        & $add @{ kind = 'action'; id = "$($a.id)"; label = (& $palTr $en); hint = (& $palTr $palPlace[$place]); type = ''; state = $null } $en
    }
    foreach ($s in @($cat.settings)) {
        $en = ("$(if ($s.label) { $s.label } else { $s.key })") -replace ':\s*$', ''
        $state = $null
        if ("$($s.type)" -eq 'bool') { $k = "$($s.key)"; $state = if ($values -and $values.Contains($k)) { [bool]$values[$k] } else { [bool]$s.default } }
        $ch = (@($s.choices) | Where-Object { $_ } | ForEach-Object { if ($_.label) { "$(& $palTr "$($_.label)") $($_.label)" } else { "$($_.v)" } }) -join ' '
        & $add @{ kind = 'setting'; id = "$($s.key)"; label = (& $palTr $en); hint = (& $palTr 'Setting'); type = "$($s.type)"; state = $state } "$en setting $ch"
    }
    foreach ($c in @($chats)) {
        if (-not $c) { continue }
        $title = if ($c.title) { "$($c.title)" } elseif ($c.project) { "$($c.project)" } else { "$($c.path)" }
        & $add @{ kind = 'chat'; id = "$($c.path)"; label = ((& $palTr 'Go to chat: {x}') -replace '\{x\}', $title.Replace('$', '$$')); hint = (& $palTr 'Chat'); type = ''; state = $null } "Go to chat $title"
    }
    $out
}
$palRank = {
    param($list, $query, $recent)
    $recent = @($recent | Select-Object -First 5)
    $q = & $palNorm $query
    $rows = New-Object System.Collections.Generic.List[object]
    $i = 0
    # The typed words, normalised once (same rule as $palScore).
    $words = [string[]]@($q -split ' ' | Where-Object { $_ })
    foreach ($e in $list) {
        $s = 0
        if ($script:palFast) { $s = [MiniPlayerPalette.Score]::All($words, "$($e.hay)") }
        else { foreach ($w in $words) { $ws = & $palWordScore $w $e.hay; if ($ws -lt 0) { $s = -1; break }; $s += $ws } }
        if ($s -ge 0) {
            $r = [array]::IndexOf([object[]]$recent, "$($e.kind):$($e.id)")
            if ($r -ge 0) { $s += 5 - $r }
            $rows.Add([pscustomobject]@{ e = $e; s = $s; i = $i })
        }
        $i++
    }
    @($rows | Sort-Object -Property @{ Expression = 's'; Descending = $true }, @{ Expression = 'i'; Ascending = $true } | ForEach-Object { $_.e })
}
$palUsed = { param($recent, $e) $k = "$($e.kind):$($e.id)"; @(@($k) + @($recent | Where-Object { $_ -ne $k }) | Select-Object -First 5) }

# ---------------------------------------------------------------- the box
$script:palRecent = @()
$script:palWin = $null
# Built again only when what it shows changed (language, on/off states, chats), not per key press.
$script:palCache = $null; $script:palCacheKey = ''
$palAll = {
    $chats = if ($script:chatsList) { @($script:chatsList) } else { @() }
    $cfg = $script:featCfg
    $key = "$($script:langNow)|" + ((@($script:parCatalog.settings | Where-Object { "$($_.type)" -eq 'bool' }) | ForEach-Object { if ($cfg -and $cfg.Contains("$($_.key)")) { [int][bool]$cfg["$($_.key)"] } else { 'd' } }) -join '') + '|' + ((@($chats) | Where-Object { $_ } | ForEach-Object { "$($_.path)>$($_.title)>$($_.project)" }) -join '<')
    if ($script:palCache -and $key -eq $script:palCacheKey) { return $script:palCache }
    $script:palCache = & $palEntries $script:parCatalog $cfg $chats
    $script:palCacheKey = $key
    $script:palCache
}
$palRun = {
    param($e)
    $script:palRecent = @(& $palUsed $script:palRecent $e)
    if ($script:palWin) { $script:palWin.Hide() }
    switch ("$($e.kind)") {
        'action' { $act = $catalogAct["$($e.id)"]; if ($act) { & $act } }
        'chat' { if ($chatsFollow) { & $chatsFollow "$($e.id)" } }
        'setting' {
            $s = @($script:parCatalog.settings | Where-Object { "$($_.key)" -eq "$($e.id)" })[0]
            if (-not $s -or "$($s.type)" -ne 'bool') { & $featOpenSettings; return }
            $v = -not [bool]$e.state
            $r = & $parSavePatch @{ "$($s.key)" = $v }
            if (-not $r -or -not $r.ok) { & $say "$(if ($r) { $r.error } else { 'Could not save.' })"; return }
            & $featLoad
            try { & $featApplyView; & $featApplyTheme; & $featApplyLabels } catch { & $featNote "palette apply: $_" }
            $word = if ($v) { & $palTr 'Turned on: {x}' } else { & $palTr 'Turned off: {x}' }
            & $say ($word -replace '\{x\}', "$($e.label)".Replace('$', '$$'))
        }
    }
}
$palDraw = {
    $w = $script:palWin; if (-not $w) { return }
    $list = $w.Tag.list; $box = $w.Tag.box
    $found = @(& $palRank (& $palAll) $box.Text $script:palRecent | Select-Object -First 60)
    $w.Tag.found = $found
    $list.Items.Clear()
    # The rows you see come at once; the rest just after (a newer key press drops them).
    $script:palGen = 1 + [int]$script:palGen
    if (-not $script:palDim) { $script:palDim = & $featBrush '#FF9A9A9A'; $script:palText = & $featBrush '#FFCCCCCC' }
    & $palRows $list $found 0 15
    if ($found.Count -gt 15) {
        # The draw's number goes in as an argument (GetNewClosure would lose the player's variables).
        [void]$w.Dispatcher.BeginInvoke([System.Windows.Threading.DispatcherPriority]::Background, [Action[int]] { param($g) if ($script:palGen -eq $g -and $script:palWin) { & $palRows $script:palWin.Tag.list @($script:palWin.Tag.found) 15 60 } }, $script:palGen)
    }
    if (-not $found.Count) { $n = New-Object System.Windows.Controls.ListBoxItem; $n.Content = (& $palTr 'No match'); $n.Foreground = & $featBrush '#FF9A9A9A'; $n.IsEnabled = $false; [void]$list.Items.Add($n) }
    else { $list.SelectedIndex = 0 }
}
$palRows = {
    param($list, $found, [int]$from, [int]$to)
    for ($k = $from; $k -lt [Math]::Min($to, $found.Count); $k++) {
        $e = $found[$k]
        $row = New-Object System.Windows.Controls.DockPanel; $row.LastChildFill = $true
        $h = New-Object System.Windows.Controls.TextBlock; $h.Text = "$($e.hint)"; $h.Foreground = $script:palDim; $h.FontSize = 11; $h.Margin = '8,0,0,0'; $h.VerticalAlignment = 'Center'
        [System.Windows.Controls.DockPanel]::SetDock($h, 'Right'); [void]$row.Children.Add($h)
        if ("$($e.kind)" -eq 'setting' -and "$($e.type)" -eq 'bool') {
            $st = New-Object System.Windows.Controls.TextBlock; $st.Text = (& $palTr $(if ($e.state) { 'on' } else { 'off' })); $st.Foreground = $script:palDim; $st.FontSize = 11; $st.Margin = '8,0,0,0'; $st.VerticalAlignment = 'Center'
            [System.Windows.Controls.DockPanel]::SetDock($st, 'Right'); [void]$row.Children.Add($st)
        }
        $l = New-Object System.Windows.Controls.TextBlock; $l.Text = "$($e.label)"; $l.TextTrimming = 'CharacterEllipsis'; $l.Foreground = $script:palText; $l.VerticalAlignment = 'Center'
        [void]$row.Children.Add($l)
        $it = New-Object System.Windows.Controls.ListBoxItem; $it.Content = $row; $it.Padding = '6,4,6,4'
        [System.Windows.Automation.AutomationProperties]::SetName($it, "$($e.label), $($e.hint)")
        [void]$list.Items.Add($it)
    }
}
# The box itself (made once; also while the player is idle after its start, so the first
# Ctrl+K is as fast as later ones).
$palBuild = {
    if (-not $script:palWin) {
        $w = New-Object System.Windows.Window
        $w.Name = 'Palette'; $w.Title = & $palTr 'Find any button, setting or chat (Ctrl+K)'
        $w.WindowStyle = 'None'; $w.ResizeMode = 'NoResize'; $w.ShowInTaskbar = $false; $w.Topmost = $true
        $w.Width = 440; $w.SizeToContent = 'Height'; $w.FontFamily = 'Segoe UI'; $w.FontSize = 13
        $w.Background = & $featBrush '#FF3C3C3C'; $w.BorderBrush = & $featBrush '#FF474747'; $w.BorderThickness = 1
        try { $w.Owner = $window } catch { }
        $dock = New-Object System.Windows.Controls.DockPanel
        $box = New-Object System.Windows.Controls.TextBox; $box.Name = 'PaletteBox'; $box.Margin = '8'; $box.Padding = '4,3,4,3'
        $box.Background = & $featBrush '#FF252526'; $box.Foreground = & $featBrush '#FFCCCCCC'; $box.BorderBrush = & $featBrush '#FF0E639C'; $box.CaretBrush = & $featBrush '#FFCCCCCC'
        [System.Windows.Automation.AutomationProperties]::SetName($box, (& $palTr 'Type to find a button, setting or chat'))
        [System.Windows.Controls.DockPanel]::SetDock($box, 'Top'); [void]$dock.Children.Add($box)
        $keys = New-Object System.Windows.Controls.TextBlock; $keys.Name = 'PaletteKeys'; $keys.Text = & $palTr 'Enter: run   Up/Down: choose   Esc: close'
        $keys.Foreground = & $featBrush '#FF8C8C8C'; $keys.FontSize = 11; $keys.Margin = '10,4,10,6'
        [System.Windows.Controls.DockPanel]::SetDock($keys, 'Bottom'); [void]$dock.Children.Add($keys)
        $list = New-Object System.Windows.Controls.ListBox; $list.Name = 'LangSkip'; $list.MaxHeight = 360; $list.Margin = '4,0,4,0'
        $list.Background = & $featBrush '#FF3C3C3C'; $list.BorderThickness = 0; $list.Foreground = & $featBrush '#FFCCCCCC'
        [System.Windows.Controls.ScrollViewer]::SetHorizontalScrollBarVisibility($list, 'Disabled')
        [void]$dock.Children.Add($list)
        $w.Content = $dock
        $w.Tag = @{ box = $box; list = $list; found = @() }
        $box.Add_TextChanged({ & $palDraw })
        $w.Add_PreviewKeyDown({
                param($s, $e)
                $l = $s.Tag.list; $n = @($s.Tag.found).Count
                switch ("$($e.Key)") {
                    'Escape' { $e.Handled = $true; $s.Hide() }
                    'Down' { $e.Handled = $true; if ($n) { $l.SelectedIndex = ($l.SelectedIndex + 1) % $n; $l.ScrollIntoView($l.SelectedItem) } }
                    'Up' { $e.Handled = $true; if ($n) { $l.SelectedIndex = ($l.SelectedIndex - 1 + $n) % $n; $l.ScrollIntoView($l.SelectedItem) } }
                    'Return' { $e.Handled = $true; $i = $l.SelectedIndex; if ($i -ge 0 -and $i -lt $n) { & $palRun @($s.Tag.found)[$i] } }
                    'K' { if ([System.Windows.Input.Keyboard]::Modifiers -eq 'Control') { $e.Handled = $true; $s.Hide() } }
                }
            })
        $list.Add_MouseUp({ param($s, $e) $w = $script:palWin; $i = $s.SelectedIndex; if ($i -ge 0 -and $i -lt @($w.Tag.found).Count) { & $palRun @($w.Tag.found)[$i] } })
        # A click elsewhere closes it; not in the first 0.4 s (Windows may move the focus once while it opens).
        $w.Add_Deactivated({ param($s, $e) try { if (([datetime]::Now - $s.Tag.at).TotalMilliseconds -gt 400) { $s.Hide() } } catch { } })
        # What was hard to find (friction.js rules; help.ps1): closed with words that found nothing.
        $w.Add_IsVisibleChanged({ param($s, $e) try { if (-not $s.IsVisible -and "$($s.Tag.box.Text)".Trim() -and -not @($s.Tag.found).Count -and $helpFriction) { & $helpFriction 'noMatch' "$($s.Tag.box.Text)" } } catch { } })
        $script:palWin = $w
    }
}
$palOpen = {
    if ($script:palWin -and $script:palWin.IsVisible) { $script:palWin.Hide(); return }
    & $palBuild
    $w = $script:palWin
    if ($featThemes -and $featThemes["$($script:featCfg.theme)"] -and $featPaint) { try { & $featPaint $w $featThemes["$($script:featCfg.theme)"] } catch { } }
    $w.Tag.box.Text = ''
    # The box shows at once; its list right after (the first look builds it: ~0.1-0.7 s).
    if ($featAfterShow) { $w.Tag.list.Items.Clear(); & $featAfterShow { & $palDraw } $null } else { & $palDraw }
    # Over the player, on the screen.
    try {
        $wa = [System.Windows.SystemParameters]::WorkArea
        $w.Left = [Math]::Max($wa.Left, [Math]::Min($window.Left + ($window.ActualWidth - $w.Width) / 2, $wa.Right - $w.Width))
        $w.Top = [Math]::Max($wa.Top, [Math]::Min($window.Top + 40, $wa.Bottom - 460))
    }
    catch { }
    $w.Tag.at = [datetime]::Now
    $w.Show(); [void]$w.Activate(); [void]$w.Tag.box.Focus()
}

if ($catalogAct) { $catalogAct['palette'] = { & $palOpen } }
if ($null -ne $script:featWarm) { [void]$script:featWarm.Add({ [void](& $palAll); & $palBuild }) }
$window.Add_PreviewKeyDown({
        param($s, $e)
        if ("$($e.Key)" -eq 'K' -and [System.Windows.Input.Keyboard]::Modifiers -eq 'Control') { $e.Handled = $true; & $palOpen }
    })
