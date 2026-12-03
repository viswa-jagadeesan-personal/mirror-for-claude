# Every button and setting of the shared list (catalog.json) in the Windows
# player, the same as the browser / phone player and the terminal player
# (2026-11-08). Dot-sourced by features.ps1 after phone.ps1, before lang.ps1;
# plain ASCII, no BOM.
#  - Settings window drawn from the list (element names = "win" of each entry);
#    Save goes through catalog.js, the same checks the other players use.
#  - Smart menu from the list; new: review the last task's changes, what did it
#    change, open VS Code, next view, screen-share, push / install (in the
#    browser player), log out phones (new key), Tools.
#  - Message box: memory ring (Compact now), Send later.
#  - Steps: Show the whole step.  Theme "System".
# $catalogAct holds what each catalog button does (selftest\rig\tests_parity.ps1 checks all).

$parCatalogPath = Join-Path $dir 'catalog.json'
$parCatalogJs = Join-Path $dir 'catalog.js'
$script:parCatalog = $null
try { $script:parCatalog = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText($parCatalogPath)) } catch { & $featNote "parity: catalog.json could not be read: $_" }

# Settings this window did not know before are kept and loaded too.
if ($script:parCatalog) {
    foreach ($s in $script:parCatalog.settings) { if (-not $featDefaults.Contains("$($s.key)")) { $featDefaults["$($s.key)"] = $s.default } }
    & $featLoad
}

# Runs catalog.js and gives back its answer (a dictionary), waiting at most $ms.
$parNode = {
    param([string[]]$words, [int]$ms = 20000)
    if (-not $script:smartNode) { return @{ ok = $false; error = 'Node.js is not installed'; out = 'Node.js is not installed' } }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $script:smartNode
    $quote = { param($t) '"' + ("$t" -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"' }
    $psi.Arguments = (@($parCatalogJs) + @($words) | ForEach-Object { & $quote $_ }) -join ' '
    $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
    $psi.EnvironmentVariables['MINI_PLAYER_SETTINGS'] = $featSettingsPath
    $p = [System.Diagnostics.Process]::Start($psi)
    $out = $p.StandardOutput.ReadToEndAsync()
    if (-not $p.WaitForExit($ms)) { try { $p.Kill() } catch { }; return @{ ok = $false; error = 'took too long'; out = 'took too long' } }
    try { $jsonReader.DeserializeObject($out.Result.Trim()) } catch { @{ ok = $false; error = "$($out.Result)"; out = "$($out.Result)" } }
}

# ---------------------------------------------------------------- theme "System"
# Follows Windows' own app colour (Settings > Personalisation > Colours).
$parSystemTheme = {
    try { if ((Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize' -ErrorAction Stop).AppsUseLightTheme -eq 1) { 'light' } else { 'dark' } } catch { 'dark' }
}
$parThemePlain = $featApplyTheme
$featApplyTheme = {
    if ("$($script:featCfg.theme)" -ne 'system') { & $parThemePlain; return }
    $script:featCfg.theme = & $parSystemTheme
    # The parts that paint themselves (chat list, settings, library ...) look up $featThemes[<theme>]:
    # under 'system' they found nothing and stayed dark in a light Windows.
    $featThemes['system'] = $featThemes["$($script:featCfg.theme)"]
    try { & $parThemePlain } finally { $script:featCfg.theme = 'system' }
}

# ---------------------------------------------------------------- settings window (from the list)
$parWrap = [Windows.Markup.XamlReader]::Parse('<DataTemplate xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"><TextBlock Text="{Binding}" TextWrapping="Wrap"/></DataTemplate>')
$parBox = {
    param($multi)
    $t = New-Object System.Windows.Controls.TextBox
    $t.Background = & $featBrush '#FF3C3C3C'; $t.Foreground = & $featBrush '#FFCCCCCC'; $t.BorderBrush = & $featBrush '#FF474747'; $t.Padding = '4,3'
    if ($multi) { $t.AcceptsReturn = $true; $t.Height = 96; $t.VerticalScrollBarVisibility = 'Auto'; $t.TextWrapping = 'NoWrap' }
    $t
}
$parCheck = {
    param($text)
    $c = New-Object System.Windows.Controls.CheckBox
    $c.Content = Tr "$text"; $c.ContentTemplate = $parWrap; $c.Foreground = & $featBrush '#FFCCCCCC'; $c.Margin = '0,3,0,3'; $c.FontSize = 12.5
    $c
}
$parLabel = { param($text, [switch]$Dim) $t = & $featText (Tr "$text") $(if ($Dim) { 11.5 } else { 12.5 }) $(if ($Dim) { '#FFA1A1A1' } else { '#FFCCCCCC' }); $t.Margin = '0,6,0,3'; $t }
$parRow = {
    param($label, $control, $extra)
    $g = New-Object System.Windows.Controls.Grid; $g.Margin = '0,4,0,0'
    foreach ($w in @('Auto', '*', 'Auto')) { $cd = New-Object System.Windows.Controls.ColumnDefinition; $cd.Width = [System.Windows.GridLength]$(if ($w -eq '*') { New-Object System.Windows.GridLength 1, 'Star' } else { [System.Windows.GridLength]::Auto }); [void]$g.ColumnDefinitions.Add($cd) }
    $l = & $featText (Tr "$label") 12.5 '#FFCCCCCC'; $l.VerticalAlignment = 'Center'; $l.Margin = '0,0,8,0'; $l.MaxWidth = 230
    [void]$g.Children.Add($l)
    [System.Windows.Controls.Grid]::SetColumn($control, 1); [void]$g.Children.Add($control)
    if ($extra) { $extra.Margin = '6,0,0,0'; [System.Windows.Controls.Grid]::SetColumn($extra, 2); [void]$g.Children.Add($extra) }
    $g
}
$parTestButton = {
    param($what)
    $b = New-Object System.Windows.Controls.Button; $b.Content = Tr 'Test'; $b.Padding = '10,2'; $b.Tag = $what
    $b.Add_Click({
            param($s, $e)
            switch ("$($s.Tag)") {
                'testSound' { $pick = & $featChoiceKey $script:featSetWin.FindName('SoundKind'); if ($pick -eq 'asterisk') { [System.Media.SystemSounds]::Asterisk.Play() } else { [System.Media.SystemSounds]::Hand.Play() } }
                'testNtfy' {
                    $old = $script:featCfg; $script:featCfg = @{} + $old
                    foreach ($k in 'sound', 'toast', 'flash', 'nudge', 'speak') { $script:featCfg[$k] = $false }
                    $script:featCfg.ntfy = $script:featSetWin.FindName('Ntfy').Text
                    & $featAlert 'Mirror for Claude test' 'This is a test alert from Mirror for Claude.' -Test
                    $script:featCfg = $old
                }
            }
        })
    $b
}
# Speed: the window is built once (~50 controls) and only refilled on later opens;
# closing hides it. (Rebuilding it plus a Node call each time took ~600 ms, the limit is 150.)
$parSecretShown = { param($s) $v = "$($script:featCfg["$($s.key)"])"; if ($v) { [string][char]0x2022 * 4 + ' set' } else { '' } }
$parShowAdvanced = {
    param([bool]$on)
    $w = $script:featSetWin; if (-not $w) { return }
    $w.FindName('SetMore').Visibility = $(if ($on) { 'Visible' } else { 'Collapsed' })
    $n = @($script:parCatalog.settings | Where-Object { -not $_.inline -and -not $_.basic }).Count
    $w.FindName('SetAdv').Content = $(if ($on) { Tr 'Show fewer settings' } else { (Tr 'Show all settings ({n} more)').Replace('{n}', "$n") })
}
# Find box: words of the label, help and choices (English and the shown language); hides empty groups.
$parFind = {
    param([string]$q)
    $w = $script:featSetWin; $q = $q.Trim().ToLower(); $words = @($q -split '\s+' | Where-Object { $_ })
    $any = $false
    foreach ($gp in @($w.FindName('SetBasic')) + @($w.FindName('SetMore').Children)) {
        $shown = $false
        foreach ($cell in $gp.Children) {
            if (-not ($cell -is [System.Windows.Controls.StackPanel])) { continue }
            $hit = $true; foreach ($x in $words) { if (-not "$($cell.Tag)".Contains($x)) { $hit = $false; break } }
            $cell.Visibility = $(if ($hit) { 'Visible' } else { 'Collapsed' }); if ($hit) { $shown = $true }
        }
        $gp.Visibility = $(if ($shown -or -not $q) { 'Visible' } else { 'Collapsed' }); if ($shown) { $any = $true }
    }
    if ($q) { $w.FindName('SetMore').Visibility = 'Visible'; $w.FindName('SetAdv').Visibility = 'Collapsed' }
    else { $w.FindName('SetAdv').Visibility = 'Visible'; & $parShowAdvanced ([bool]$script:parAdvOpen) }
    $w.FindName('SetNone').Visibility = $(if ($q -and -not $any) { 'Visible' } else { 'Collapsed' })
    if ($q -and -not $any -and $helpFriction) { $script:parFrictionQ = $q; if (-not $script:parFrictionT) { $script:parFrictionT = New-Object System.Windows.Threading.DispatcherTimer; $script:parFrictionT.Interval = [TimeSpan]::FromMilliseconds(1500); $script:parFrictionT.Add_Tick({ param($s2, $e2) $s2.Stop(); & $helpFriction 'settingNoMatch' $script:parFrictionQ }) }; $script:parFrictionT.Stop(); $script:parFrictionT.Start() } elseif ($script:parFrictionT) { $script:parFrictionT.Stop() }
}
$parFill = {
    param($w, [switch]$Defaults)
    foreach ($s in $script:parCatalog.settings) {
        $el = $w.FindName("$($s.win)"); if (-not $el) { continue }
        # Reset keeps your own texts (topics, addresses, prompts).
        if ($Defaults -and "$($s.type)" -in 'text', 'lines') { continue }
        $k = "$($s.key)"; $v = if (-not $Defaults -and $script:featCfg.ContainsKey($k)) { $script:featCfg[$k] } else { $s.default }
        if ($s.secret) { $v = & $parSecretShown $s }
        switch ("$($s.type)") {
            'bool' { $el.IsChecked = [bool]$v }
            'flag' { $el.IsChecked = ("$v" -eq "$($s.on)") }
            { $_ -in 'choice', 'language' } { $want = if ($s.type -eq 'language' -and -not $v) { 'auto' } else { "$v" }; foreach ($it in $el.Items) { if ("$($it.Tag)" -eq $want) { $el.SelectedItem = $it } } }
            'multi' { foreach ($c in $el.Children) { $c.IsChecked = @($v) -contains "$($c.Tag)" } }
            'lines' { $el.Text = (@($v) -join "`r`n") }
            'fraction' { $el.Text = "$([int]([double]$v * 100))" }
            'percent' { $el.Text = if ([double]$v -le 0) { '' } else { "$v" } }
            default { $el.Text = "$v" }
        }
    }
    $m = $w.FindName('SetMsg'); if ($m) { $m.Text = '' }
}
$featOpenSettings = {
    if ($script:featSetWin -and $script:featSetWin.IsVisible) { [void]$script:featSetWin.Activate(); return }
    # The saver starts now (hidden), so the first Save is fast too.
    [void](& $parServeStart)
    if ($script:featSetWin) {
        & $parFill $script:featSetWin; & $parModesPaint
        $script:featSetWin.FindName('SetFind').Text = ''
        if ($featThemes["$($script:featCfg.theme)"]) { & $featPaint $script:featSetWin $featThemes["$($script:featCfg.theme)"] }
        $script:featSetWin.Show(); [void]$script:featSetWin.Activate(); return
    }
    # What the player uses now (not re-read from the file: a choice made a moment ago may not be saved yet).
    $cat = $script:parCatalog
    if (-not $cat) { & $say 'The settings list (catalog.json) is missing.'; return }
    $w = New-Object System.Windows.Window
    $w.Title = Tr 'Mirror for Claude settings'; $w.Width = 480; $w.Height = 760; $w.Topmost = $true; $w.Background = & $featBrush '#FF252526'
    $w.FontFamily = 'Segoe UI'; $w.WindowStartupLocation = 'CenterScreen'
    [System.Windows.NameScope]::SetNameScope($w, (New-Object System.Windows.NameScope))
    $script:featSetWin = $w
    $dock = New-Object System.Windows.Controls.DockPanel
    $foot = New-Object System.Windows.Controls.DockPanel; $foot.Margin = '16,8,16,12'; $foot.LastChildFill = $false
    [System.Windows.Controls.DockPanel]::SetDock($foot, 'Bottom'); [void]$dock.Children.Add($foot)
    $sv = New-Object System.Windows.Controls.ScrollViewer; $sv.VerticalScrollBarVisibility = 'Auto'
    $panel = New-Object System.Windows.Controls.StackPanel; $panel.Margin = '16,12,16,6'
    $sv.Content = $panel; [void]$dock.Children.Add($sv)
    $w.Content = $dock
    $reg = { param($name, $el) $el.Name = $name; $w.RegisterName($name, $el) }
    $valueOf = { param($s) $k = "$($s.key)"; if ($script:featCfg.ContainsKey($k)) { $script:featCfg[$k] } else { $s.default } }
    # Simpler Settings (Phase 3): find box, the 8 basic ones (catalog "basic"), the rest behind
    # "Show all settings"; each setting sits in its own cell (Tag = words to find it by).
    $find = & $parBox $false; & $reg 'SetFind' $find; $find.Margin = '0,8,0,2'; $find.ToolTip = Tr 'Find a setting'
    $hint = & $featText (Tr 'Find a setting') 12 '#FF8C8C8C'; $hint.IsHitTestVisible = $false; $hint.Margin = '7,13,0,0'; $hint.VerticalAlignment = 'Top'
    $findGrid = New-Object System.Windows.Controls.Grid; [void]$findGrid.Children.Add($find); [void]$findGrid.Children.Add($hint)
    [void]$panel.Children.Add($findGrid)
    # One-click modes: each changes a few settings at once and saves at once (the one in use is ticked).
    if (@($cat.modes).Count) {
        $hm = & $featText (Tr 'One-click modes') 13 '#FFCCCCCC' $true; $hm.Margin = '0,14,0,4'; [void]$panel.Children.Add($hm)
        $modes = New-Object System.Windows.Controls.WrapPanel; & $reg 'SetModes' $modes
        foreach ($m in $cat.modes) {
            $mb = & $featButton (Tr "$($m.label)") '#FF3C3C3C' { param($s, $e) & $parUseMode "$($s.Tag)" }
            $mb.Tag = "$($m.id)"; $mb.Name = "Mode_$($m.id)"; $mb.ToolTip = Tr "$($m.help)"; $mb.BorderThickness = 1; $mb.Margin = '0,0,6,4'
            [void]$modes.Children.Add($mb)
        }
        [void]$panel.Children.Add($modes)
        $mh = & $parLabel '' -Dim; $mh.Margin = '0,0,0,2'; & $reg 'SetModesHelp' $mh; [void]$panel.Children.Add($mh)
    }
    $basicPanel =New-Object System.Windows.Controls.StackPanel; & $reg 'SetBasic' $basicPanel
    $hb = & $featText (Tr 'The basics') 13 '#FFCCCCCC' $true; $hb.Margin = '0,14,0,4'; [void]$basicPanel.Children.Add($hb)
    [void]$panel.Children.Add($basicPanel)
    $adv = & $featButton '' '#FF3C3C3C' { & $parShowAdvanced ($script:featSetWin.FindName('SetMore').Visibility -ne 'Visible'); $script:parAdvOpen = $script:featSetWin.FindName('SetMore').Visibility -eq 'Visible' }
    & $reg 'SetAdv' $adv; $adv.HorizontalAlignment = 'Left'; $adv.Margin = '0,10,0,0'
    [void]$panel.Children.Add($adv)
    $morePanel = New-Object System.Windows.Controls.StackPanel; & $reg 'SetMore' $morePanel
    [void]$panel.Children.Add($morePanel)
    $none = & $featText (Tr 'No setting matches') 12 '#FFA1A1A1'; $none.Margin = '0,10,0,0'; $none.Visibility = 'Collapsed'; & $reg 'SetNone' $none
    [void]$panel.Children.Add($none)
    $groupsOf = @(@{ id = '_basic'; label = 'The basics'; holder = $basicPanel; basic = $true }) + @($cat.groups | ForEach-Object { @{ id = "$($_.id)"; label = "$($_.label)"; basic = $false } })
    foreach ($g in $groupsOf) {
        $mine = @($cat.settings | Where-Object { -not $_.inline -and $(if ($g.basic) { [bool]$_.basic } else { "$($_.group)" -eq $g.id -and -not $_.basic }) })
        if (-not $mine.Count) { continue }
        if ($g.basic) { $gp = $basicPanel }
        else {
            $gp = New-Object System.Windows.Controls.StackPanel
            $h = & $featText (Tr "$($g.label)") 13 '#FFCCCCCC' $true; $h.Margin = '0,14,0,4'
            [void]$gp.Children.Add($h); [void]$morePanel.Children.Add($gp)
        }
        foreach ($s in $mine) {
            $panel = New-Object System.Windows.Controls.StackPanel
            $panel.Tag = ((@($s.label, $s.help) + @($s.choices | ForEach-Object { $_.label }) | Where-Object { $_ } | ForEach-Object { "$_ $(Tr "$_")" }) -join ' ').ToLower()
            [void]$gp.Children.Add($panel)
            $v = & $valueOf $s
            if ($s.secret) { $v = & $parSecretShown $s }
            if ($s.help) { [void]$panel.Children.Add((& $parLabel $s.help -Dim)) }
            switch ("$($s.type)") {
                { $_ -in 'bool', 'flag' } {
                    $c = & $parCheck $s.label; & $reg "$($s.win)" $c
                    $c.IsChecked = if ($s.type -eq 'flag') { "$v" -eq "$($s.on)" } else { [bool]$v }
                    $inl = @($cat.settings | Where-Object { "$($_.inline)" -eq "$($s.key)" })
                    if ($inl.Count) {
                        $box = New-Object System.Windows.Controls.ComboBox; & $reg "$($inl[0].win)" $box
                        $names = [ordered]@{}; foreach ($ch in $inl[0].choices) { $names["$($ch.v)"] = "$($ch.label)" }
                        & $featFillChoice $box $names "$(& $valueOf $inl[0])"
                        $grid = & $parRow '' $box $(if ($inl[0].test) { & $parTestButton "$($inl[0].test)" })
                        $grid.Children.RemoveAt(0); $c.VerticalAlignment = 'Center'; $c.Margin = '0,0,8,0'; [void]$grid.Children.Insert(0, $c)
                        [void]$panel.Children.Add($grid)
                    }
                    else { [void]$panel.Children.Add($c) }
                }
                { $_ -in 'choice', 'language' } {
                    $box = New-Object System.Windows.Controls.ComboBox; & $reg "$($s.win)" $box
                    if ($s.type -eq 'language') {
                        $langChoices = [ordered]@{}
                        foreach ($k in $script:langNames.Keys) { $langChoices[$k] = if ($k -eq 'auto') { "$(Tr 'Automatic') ($($script:langNames[$(if ($script:langNow) { $script:langNow } else { 'en' })]))" } else { $script:langNames[$k] } }
                        & $featFillChoice $box $langChoices "$(if ($v) { $v } else { 'auto' })" -Raw
                    }
                    else { $names = [ordered]@{}; foreach ($ch in $s.choices) { $names["$($ch.v)"] = "$($ch.label)" }; & $featFillChoice $box $names "$v" }
                    [void]$panel.Children.Add((& $parRow $s.label $box $(if ($s.test) { & $parTestButton "$($s.test)" })))
                }
                'multi' {
                    [void]$panel.Children.Add((& $parLabel $s.label))
                    $holder = New-Object System.Windows.Controls.StackPanel; & $reg "$($s.win)" $holder; $holder.Margin = '14,0,0,0'
                    foreach ($ch in $s.choices) { $c = & $parCheck $ch.label; $c.Tag = "$($ch.v)"; $c.IsChecked = @($v) -contains "$($ch.v)"; [void]$holder.Children.Add($c) }
                    [void]$panel.Children.Add($holder)
                }
                'lines' {
                    [void]$panel.Children.Add((& $parLabel $s.label))
                    $t = & $parBox $true; & $reg "$($s.win)" $t; $t.Text = (@($v) -join "`r`n")
                    [void]$panel.Children.Add($t)
                }
                default {
                    $t = & $parBox $false; & $reg "$($s.win)" $t
                    $t.Text = if ($s.type -eq 'fraction') { "$([int]([double]$v * 100))" } elseif ($s.type -eq 'percent' -and [double]$v -le 0) { '' } else { "$v" }
                    if ("$($s.type)" -in 'percent', 'number', 'fraction', 'time') { $t.Width = 80; $t.HorizontalAlignment = 'Left' }
                    if ($s.localOnly -and "$($s.type)" -eq 'text' -and "$($s.label)".Length -gt 40) {
                        [void]$panel.Children.Add((& $parLabel $s.label -Dim))
                        $g2 = & $parRow '' $t $(if ($s.test) { & $parTestButton "$($s.test)" }); $g2.Children.RemoveAt(0)
                        [void]$panel.Children.Add($g2)
                    }
                    else { [void]$panel.Children.Add((& $parRow $s.label $t $(if ($s.test) { & $parTestButton "$($s.test)" }))) }
                }
            }
        }
    }
    $panel = $sv.Content
    $find.Add_TextChanged({ param($s, $e) $script:featSetWin.FindName('SetFind').Parent.Children[1].Visibility = $(if ($s.Text) { 'Collapsed' } else { 'Visible' }); & $parFind "$($s.Text)" })
    & $parShowAdvanced ([bool]$script:parAdvOpen)
    & $parModesPaint
    $msg =& $featText '' 12 '#FFF48771'; $msg.Margin = '0,10,0,0'; & $reg 'SetMsg' $msg
    [void]$panel.Children.Add($msg)
    $plugins = & $featButton (Tr 'Open plugins folder') '#FF3C3C3C' { if (-not (Test-Path $featPluginDir)) { New-Item -ItemType Directory $featPluginDir | Out-Null }; & $launch 'explorer.exe' "`"$featPluginDir`"" }
    & $reg 'Plugins' $plugins; [System.Windows.Controls.DockPanel]::SetDock($plugins, 'Left'); [void]$foot.Children.Add($plugins)
    # Log out, easy to find: every phone at once (a new key), as in the browser player's Settings.
    $logout = & $featButton (Tr 'Phones: log them all out (New key)') '#FF5A1D1D' { & $parNewPhoneKey }; & $reg 'Logout' $logout
    $logout.HorizontalAlignment = 'Left'; $logout.Margin = '0,4,0,0'
    $panel.Children.Insert(0, $logout)
    $reset = & $featButton (Tr 'Reset to defaults') '#FF3C3C3C' { & $parFill $script:featSetWin -Defaults; $script:featSetWin.FindName('SetMsg').Text = Tr 'Defaults filled in (your own texts, such as topics and prompts, are kept). Press Save to keep them.' }
    & $reg 'SetReset' $reset; $reset.Margin = '8,0,0,0'; [System.Windows.Controls.DockPanel]::SetDock($reset, 'Left'); [void]$foot.Children.Add($reset)
    $cancel = & $featButton (Tr 'Cancel') '#FF3C3C3C' { $script:featSetWin.Close() }; & $reg 'Cancel' $cancel
    $save = & $featButton (Tr 'Save') '#FF0E639C' { & $parSaveSettings }; & $reg 'Save' $save; $save.IsDefault = $true
    foreach ($b in @($cancel, $save)) { [System.Windows.Controls.DockPanel]::SetDock($b, 'Right'); [void]$foot.Children.Add($b) }
    if ($featThemes["$($script:featCfg.theme)"]) { & $featPaint $w $featThemes["$($script:featCfg.theme)"] }
    # Closing hides it: the next open only refills the values (fast).
    $w.Add_Closing({ param($s, $e) $e.Cancel = $true; $s.Hide() })
    $w.Show(); [void]$w.Activate()
}
# What the window holds now, as a settings patch.
$parReadWindow = {
    param($w)
    $patch = @{}
    foreach ($s in $script:parCatalog.settings) {
        $el = $w.FindName("$($s.win)"); if (-not $el) { continue }
        $k = "$($s.key)"
        switch ("$($s.type)") {
            'bool' { $patch[$k] = [bool]$el.IsChecked }
            'flag' { $patch[$k] = if ($el.IsChecked) { "$($s.on)" } else { "$($s.off)" } }
            { $_ -in 'choice', 'language' } { $key = & $featChoiceKey $el; if ($key) { $c = @($s.choices | Where-Object { "$($_.v)" -eq $key }); $patch[$k] = if ($c.Count) { $c[0].v } else { $key } } }
            'multi' { $patch[$k] = @($el.Children | Where-Object { $_.IsChecked } | ForEach-Object { "$($_.Tag)" }) }
            'lines' { $patch[$k] = @("$($el.Text)" -split "`r?`n") }
            default { $patch[$k] = "$($el.Text)" }
        }
    }
    $patch
}
# A kept-running `node catalog.js serve` (hidden, ends with the player's input): Save in a
# few ms instead of starting Node each time (~120 ms). Any trouble: a fresh one, then the old way.
$parServeStart = {
    if ($script:parServe -and -not $script:parServe.HasExited) { return $script:parServe }
    $script:parServe = $null
    if (-not $script:smartNode) { return $null }
    try {
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $script:smartNode
        $psi.Arguments = '"' + $parCatalogJs + '" serve'
        $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
        $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
        $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
        $psi.EnvironmentVariables['MINI_PLAYER_SETTINGS'] = $featSettingsPath
        $p = [System.Diagnostics.Process]::Start($psi)
        $p.StandardInput.AutoFlush = $true
        $script:parServe = $p
        $p
    }
    catch { & $featNote "settings saver: $_"; $null }
}
# One request to the kept-running saver; $null when it cannot answer (callers then use the old way).
# $sent ([ref], optional): set to $true when the request reached the helper and may have been
# done although no answer came (a slow answer). Such a request is not sent again, and a caller
# whose request must not run twice (deleting a chat) must not do it the old way then either.
$parServeAsk = {
    param($request, $sent)
    $line = $jsonReader.Serialize($request)
    $reached = $false
    for ($try = 0; $try -lt 2 -and -not $reached; $try++) {
        $p = & $parServeStart; if (-not $p) { break }
        try {
            # Plain ASCII on the pipe (the player's input encoding is not UTF-8): \u escapes.
            $p.StandardInput.WriteLine(([regex]::Replace($line, '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })))
            $reached = $true
            $read = $p.StandardOutput.ReadLineAsync()
            if (-not $read.Wait(5000) -or $null -eq $read.Result) { throw 'no answer' }
            $r = $jsonReader.DeserializeObject($read.Result.Trim())
            # "restart": its code changed; it ended without doing the request.
            if ($r -and $r.restart) { $script:parServe = $null; $reached = $false; continue }
            return $r
        }
        catch { try { $p.Kill() } catch { }; $script:parServe = $null; & $featNote "settings saver: $_" }
    }
    if ($sent -is [ref]) { $sent.Value = $reached }
    $null
}
$parSavePatch = {
    param($patch)
    $r = & $parServeAsk @{ patch = $patch }
    if ($r) { return $r }
    $tmp = Join-Path $env:TEMP "mini_player_settings_$PID.json"
    [System.IO.File]::WriteAllText($tmp, $jsonReader.Serialize($patch), (New-Object System.Text.UTF8Encoding $false))
    $r = & $parNode @('save', $tmp)
    Remove-Item $tmp -ErrorAction SilentlyContinue
    $r
}
$parSaveSettings = {
    $sw = $script:featSetWin
    $patch = & $parReadWindow $sw
    $r = & $parSavePatch $patch
    if (-not $r -or -not $r.ok) { $sw.FindName('SetMsg').Text = "$(if ($r) { $r.error } else { 'Could not save.' })"; return }
    & $parApplySaved
    $sw.Close()
    & $say 'Settings saved.'
}
# After settings.json changed: the player uses the new values at once.
$parApplySaved = {
    $hotBefore = $script:featCfg.hotkeys
    & $featLoad
    if ($hotBefore -ne $script:featCfg.hotkeys) { & $featHotkeysSetup }
    & $featApplyView; & $featApplyTheme
    try { & $featApplyLabels; if ($chatsRender) { & $chatsRender }; if ($usageApply) { & $usageApply }; if ($accessApply) { & $accessApply } } catch { & $featNote "labels / chat list: $_" }
    # Languages: read again only when the language or Simple English changed (~110 ms otherwise wasted).
    $langKey = "$($script:featCfg.language)|$([bool]$script:featCfg.simpleEnglish)"
    if ($langLoad -and $langKey -ne $script:parLangKey) { try { & $langLoad; $script:parLangKey = $langKey } catch { & $featNote "languages: $_" } }
}
# ---------------------------------------------------------------- one-click modes (catalog "modes", same rules as catalog.js modePatch)
$parModePatch = {
    param($m)
    $p = @{}
    if ($m.set -is [string]) { foreach ($x in @($script:parCatalog.modes)) { if ($x.set -isnot [string]) { foreach ($k in $x.set.Keys) { $p[$k] = @($script:parCatalog.settings | Where-Object { $_.key -eq $k })[0].default } } } }
    else { foreach ($k in $m.set.Keys) { $p[$k] = $m.set[$k] } }
    $p
}
$parValueText = {
    param($v)
    if ($null -eq $v) { return '' }
    if ($v -is [System.Collections.IEnumerable] -and $v -isnot [string]) { return '[' + ((@($v) | ForEach-Object { "$_" } | Sort-Object) -join '|') + ']' }
    if ($v -is [bool]) { return $(if ($v) { 'true' } else { 'false' }) }
    "$v"
}
$parModeOn = {
    param($m)
    $p = & $parModePatch $m
    foreach ($k in $p.Keys) {
        $now = if ($script:featCfg.ContainsKey($k)) { $script:featCfg[$k] } else { @($script:parCatalog.settings | Where-Object { $_.key -eq $k })[0].default }
        # Compared as plain text, lists without their order (saving puts them in the list's own order).
        # (Serialize on a sorted PowerShell list failed: its items are wrapped objects.)
        if (-not ((& $parValueText $now) -ceq (& $parValueText $p[$k]))) { return $false }
    }
    $true
}
$parModesPaint = {
    $w = $script:featSetWin; if (-not $w) { return }
    $holder = $w.FindName('SetModes'); if (-not $holder) { return }
    $help = @()
    foreach ($b in $holder.Children) {
        $m = @($script:parCatalog.modes | Where-Object { $_.id -eq "$($b.Tag)" })[0]
        $on = & $parModeOn $m
        $b.Content = "$(if ($on) { [string][char]0x2713 + ' ' })$(Tr "$($m.label)")"
        $b.BorderBrush = & $featBrush $(if ($on) { '#FF0E639C' } else { '#FF474747' })
        if ($on) { $help += Tr "$($m.help)" }
    }
    $w.FindName('SetModesHelp').Text = $help -join ('  ' + [char]0x00B7 + '  ')
}
$parUseMode = {
    param([string]$id)
    $m = @($script:parCatalog.modes | Where-Object { $_.id -eq $id })[0]; if (-not $m) { return }
    # Through the kept-running saver (a Node start per click took ~150 ms and more); the old way if it cannot answer.
    $r = & $parServeAsk @{ patch = (& $parModePatch $m) }
    if (-not $r) { $r = & $parNode @('mode', $id) }
    if (-not $r -or -not $r.ok) { $msg = "$(if ($r) { $r.error } else { 'Could not save.' })"; if ($script:featSetWin) { $script:featSetWin.FindName('SetMsg').Text = $msg }; & $say $msg; return }
    & $parApplySaved
    if ($script:featSetWin) { & $parFill $script:featSetWin; & $parModesPaint }
    & $say ((Tr 'Mode on: {x}').Replace('{x}', (Tr "$($m.label)")))
}

# ---------------------------------------------------------------- Show the whole step
$stepWhole = {
    param($item)
    $file = "$($live.path)"; $id = "$($item.toolId)"
    $text = $null
    try {
        $fs = [System.IO.File]::Open($file, 'Open', 'Read', 'ReadWrite')
        try {
            $from = [Math]::Max(0, $fs.Length - 8MB); [void]$fs.Seek($from, 'Begin')
            $buf = New-Object byte[] ($fs.Length - $from); [void]$fs.Read($buf, 0, $buf.Length)
        }
        finally { $fs.Dispose() }
        foreach ($line in ([System.Text.Encoding]::UTF8.GetString($buf) -split "`n")) {
            if (-not $line.Contains($id) -or -not $line.Contains('tool_result')) { continue }
            $e = $null; try { $e = $jsonReader.DeserializeObject($line) } catch { continue }
            foreach ($b in @($e.message.content)) {
                if ($b -is [System.Collections.IDictionary] -and "$($b.type)" -eq 'tool_result' -and "$($b.tool_use_id)" -eq $id) {
                    $text = if ($b.content -is [string]) { $b.content } else { (@($b.content) | Where-Object { $_ -is [System.Collections.IDictionary] -and $_.type -eq 'text' } | ForEach-Object { $_.text }) -join "`n" }
                }
            }
        }
    }
    catch { & $featNote "whole step: $_" }
    if ($null -eq $text) { & $say 'That step is no longer in the chat.'; return }
    if ($text.Length -gt 200000) { $text = $text.Substring(0, 200000) }
    $w = & $smartWindow "$($item.name)  $($item.text)" 640 520
    $t = New-Object System.Windows.Controls.TextBox
    $t.Text = $text; $t.IsReadOnly = $true; $t.FontFamily = 'Consolas'; $t.FontSize = 12; $t.TextWrapping = 'NoWrap'
    $t.HorizontalScrollBarVisibility = 'Auto'; $t.VerticalScrollBarVisibility = 'Auto'
    $t.Background = & $featBrush '#FF161616'; $t.Foreground = & $featBrush '#FFCCCCCC'; $t.BorderThickness = 0; $t.Padding = '8'
    $w.Content = $t; $w.Show(); [void]$w.Activate()
    $script:parWholeWin = $w
}

# ---------------------------------------------------------------- the last task: changes, summary
$script:parChangesId = ''
$parOpenChanges = {
    $cwd = "$script:featCwd"
    if (-not $cwd) { & $say 'No project folder is known for this chat yet.'; return }
    & $say 'Looking for the last task...'
    & $smartRun @('snapshots', $cwd) {
        param($out)
        $list = @(& $smartParse $out) | Where-Object { $_ -is [System.Collections.IDictionary] -and $_.id }
        if (-not @($list).Count) { & $say 'No snapshot yet for this project. One is saved each time you send Claude a message in a git project.'; return }
        $script:parChangesId = "$(@($list)[0].id)"
        & $parShowChanges
    }
}
$parShowChanges = {
    & $smartRun @('changes', $script:parChangesId) {
        param($out)
        $c = & $smartParse $out
        if (-not $c -or $c.error) { & $say "$(if ($c) { $c.error } else { 'Could not read the changes.' })"; return }
        if ($script:parChangesWin) { try { $script:parChangesWin.Close() } catch { } }
        $w = & $smartWindow 'Changes of the last task' 600 560
        $script:parChangesWin = $w
        $sv = New-Object System.Windows.Controls.ScrollViewer; $sv.VerticalScrollBarVisibility = 'Auto'
        $st = New-Object System.Windows.Controls.StackPanel; $st.Margin = '12'
        $files = @($c.files)
        $head = if ($files.Count) { "$($files.Count) file(s). Put back one file at a time; how things are now is saved first, so it can be undone." } else { 'Nothing changed since then.' }
        [void]$st.Children.Add((& $featText "$($c.label)  $([char]0x00B7)  $head" 12 '#FFA1A1A1'))
        foreach ($f in $files) {
            $ex = New-Object System.Windows.Controls.Expander
            $ex.Header = "$(@{ added = 'new'; changed = 'changed'; deleted = 'deleted' }["$($f.status)"])  $($f.file)   +$($f.plus) -$($f.minus)"
            $ex.Foreground = & $featBrush $(if ($f.kept) { '#FF8A8A8A' } else { '#FFCCCCCC' }); $ex.Margin = '0,8,0,0'
            $inner = New-Object System.Windows.Controls.StackPanel
            $diff = New-Object System.Windows.Controls.TextBox; $diff.IsReadOnly = $true; $diff.FontFamily = 'Consolas'; $diff.FontSize = 11.5
            $diff.Text = if ($f.binary) { 'A binary file (no text to show).' } else { "$($f.diff)" }
            $diff.Background = & $featBrush '#FF1E1E1E'; $diff.Foreground = & $featBrush '#FFCCCCCC'; $diff.MaxHeight = 260; $diff.VerticalScrollBarVisibility = 'Auto'; $diff.HorizontalScrollBarVisibility = 'Auto'
            [void]$inner.Children.Add($diff)
            $row = New-Object System.Windows.Controls.StackPanel; $row.Orientation = 'Horizontal'; $row.Margin = '0,4,0,0'
            $keep = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $keep.Content = if ($f.kept) { Tr 'Kept' } else { Tr 'Keep' }; $keep.IsEnabled = -not $f.kept; $keep.Tag = "$($f.file)"
            $keep.Add_Click({ param($s, $e) & $smartRun @('keep', $script:parChangesId, "$($s.Tag)") { & $parShowChanges } })
            $back = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $back.Content = if ($f.status -eq 'added') { Tr 'Remove (put back)' } else { Tr 'Put back' }; $back.Tag = "$($f.file)"
            $back.Add_Click({
                    param($s, $e)
                    # No Yes / No box: it happens after 5 s unless Undo is pressed (help.ps1, Phase 4).
                    $data = @{ id = $script:parChangesId; file = "$($s.Tag)"; btn = $s }; $s.IsEnabled = $false
                    $doIt = { param($d) & $smartRun @('putback', $d.id, $d.file) { param($o) $r = & $smartParse $o; & $say $(if ($r -and -not $r.error) { "Put back $($r.file)" } else { "$($r.error)" }); & $parShowChanges } }
                    if ($helpUndoBar) { & $helpUndoBar ((Tr 'Putting back {x} as it was before the task').Replace('{x}', $data.file)) $doIt $script:parChangesWin 5 { param($d) $d.btn.IsEnabled = $true } $data }
                    else { & $doIt $data }
                })
            [void]$row.Children.Add($keep); [void]$row.Children.Add($back)
            [void]$inner.Children.Add($row)
            $ex.Content = $inner
            [void]$st.Children.Add($ex)
        }
        $sv.Content = $st; $w.Content = $sv; $w.Show(); [void]$w.Activate()
    }
}
$parSummary = {
    $s = $script:smartLastSummary
    if ($s) { & $smartConfirmInfo "$(Tr "Last task ($($s.minutes) min):")`n$((@($s.lines) | ForEach-Object { Tr "$_" }) -join "`n")"; return }
    if (-not $live.path) { & $say 'No task has finished in this chat yet.'; return }
    & $say 'Looking at the last task...'   # at once, so the click visibly did something
    & $smartRun @('summary', "$($live.path)") {
        param($out)
        $r = & $smartParse $out
        if (-not $r -or $r.error -or -not $r.lines) { & $say 'No task has finished in this chat yet.'; return }
        & $smartConfirmInfo "$(Tr "Last task ($($r.minutes) min):")`n$((@($r.lines) | ForEach-Object { Tr "$_" }) -join "`n")"
    }
}
$smartConfirmInfo = { param($text) [void][System.Windows.MessageBox]::Show("$text", (Tr 'What did the last task change?'), 'OK', 'Information') }

# ---------------------------------------------------------------- the browser player's own sheets, Phones: new key
# Push notifications and Install as an app are browser things: they open in the
# browser player on this computer, on that sheet.
$parOpenBrowserSheet = {
    param($sheetName)
    $found = $false; try { $found = [bool](& $phoneFindServer) } catch { }
    if ($found -and $script:phone.base) { Start-Process "$($script:phone.base)/?t=$($script:phone.token)#sheet=$sheetName"; return }
    # Not running: $phoneFindServer has just started it; the sheet opens BY ITSELF
    # once it answers (no "press it again"), or a plain message after 12 s.
    & $say 'Opening the browser player...'
    $script:parSheetWanted = $sheetName; $script:parSheetUntil = (Get-Date).AddSeconds(12)
    if (-not $script:parSheetTimer) {
        $script:parSheetTimer = New-Object System.Windows.Threading.DispatcherTimer
        $script:parSheetTimer.Interval = [TimeSpan]::FromMilliseconds(400)
        $script:parSheetTimer.Add_Tick({
            $ok = $false; try { $ok = [bool](& $phoneFindServer) } catch { }
            if ($ok -and $script:phone.base) { $script:parSheetTimer.Stop(); Start-Process "$($script:phone.base)/?t=$($script:phone.token)#sheet=$($script:parSheetWanted)"; return }
            if ((Get-Date) -gt $script:parSheetUntil) { $script:parSheetTimer.Stop(); & $say 'The browser player did not start. Try Tools: Check the installation.' }
        })
    }
    $script:parSheetTimer.Start()
}
$parNewPhoneKey = {
    if (-not (& $smartConfirm 'Make a new key? Links and QR codes shown before stop working.' 'Phones')) { return }
    try { & $phoneChange '/lan' @{ newKey = $true } 'new key'; & $phoneChange '/remote' @{ newKey = $true } 'new key' } catch { & $featNote "new key: $_" }
}

# ---------------------------------------------------------------- Tools window (the terminal-only commands)
$parOpenTools = {
    if ($script:parToolsWin -and $script:parToolsWin.IsVisible) { [void]$script:parToolsWin.Activate(); return }
    $w = & $smartWindow (Tr 'Tools...').TrimEnd('.') 560 620
    $script:parToolsWin = $w
    $sv = New-Object System.Windows.Controls.ScrollViewer; $sv.VerticalScrollBarVisibility = 'Auto'
    $st = New-Object System.Windows.Controls.StackPanel; $st.Margin = '12'
    $script:parToolsOut = New-Object System.Windows.Controls.TextBox
    $script:parToolsArgs = @{}
    $o = $script:parToolsOut; $o.IsReadOnly = $true; $o.FontFamily = 'Consolas'; $o.FontSize = 11.5; $o.MinHeight = 120; $o.MaxHeight = 260
    $o.VerticalScrollBarVisibility = 'Auto'; $o.HorizontalScrollBarVisibility = 'Auto'; $o.Background = & $featBrush '#FF161616'; $o.Foreground = & $featBrush '#FFCCCCCC'
    [void]$st.Children.Add($o)
    $sv.Content = $st; $w.Content = $sv; $w.Show(); [void]$w.Activate()
    # The window shows at once; its rows right after it is drawn (about 20 styled buttons took
    # 100-200 ms), then why a tool cannot run here: one answer for all rows from the kept-running
    # helper (a Node start per row made this window take 1.5 s).
    $toolsFill = {
        param($st)
        $buttons = @{}; $i = 0
        foreach ($a in @($script:parCatalog.actions | Where-Object { "$($_.place)" -eq 'tools' })) {
            $row = New-Object System.Windows.Controls.DockPanel; $row.Margin = '0,0,0,6'
            $b = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $b.Content = Tr "$($a.label)"; $b.Tag = "$($a.id)"; $b.Name = "Tool_$($a.id)"; $b.HorizontalContentAlignment = 'Left'
            $buttons["$($a.id)"] = $b
            $b.Add_Click({ param($s, $e) & $parRunTool "$($s.Tag)" })
            [System.Windows.Controls.DockPanel]::SetDock($b, 'Left'); [void]$row.Children.Add($b)
            if ("$($a.id)" -in 'dangerCheck', 'shot') {
                $t = & $parBox $false; $t.Text = ''; $t.ToolTip = if ($a.id -eq 'shot') { 'https://example.com' } else { 'git push --force' }
                $script:parToolsArgs["$($a.id)"] = $t; [void]$row.Children.Add($t)
            }
            $st.Children.Insert($i, $row); $i++
        }
        $whyAll = & $parServeAsk @{ whyAll = $true }
        $whys = if ($whyAll -and $whyAll.whys) { $whyAll.whys } else { $null }
        foreach ($id in @($buttons.Keys)) {
            $why = if ($whys) { @{ why = "$($whys[$id])" } } else { & $parNode @('why', $id) 8000 }
            if ($why -and "$($why.why)") { $buttons[$id].IsEnabled = $false; $buttons[$id].ToolTip = Tr "$($why.why)" }
        }
    }
    if ($featAfterShow) { & $featAfterShow $toolsFill $st } else { & $toolsFill $st }
}
$parRunTool = {
    param([string]$id)
    $a = @($script:parCatalog.actions | Where-Object { "$($_.id)" -eq $id })[0]
    if ($a.confirm -and -not (& $smartConfirm "$((Tr "$($a.label)").TrimEnd('.'))?" 'Tools')) { return }
    $arg = if ($script:parToolsArgs[$id]) { "$($script:parToolsArgs[$id].Text)" } else { '' }
    if ($script:parToolsOut) { $script:parToolsOut.Text = Tr 'Working...' }
    & $featRun {
        param($x)
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $x.node
        $quote = { param($t) '"' + ("$t" -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"' }
        $psi.Arguments = (@($x.js, 'tool', $x.id, $x.arg) | ForEach-Object { & $quote $_ }) -join ' '
        $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
        $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
        $p = [System.Diagnostics.Process]::Start($psi)
        $out = $p.StandardOutput.ReadToEnd(); $p.WaitForExit()
        $out
    } @{ node = $script:smartNode; js = $parCatalogJs; id = $id; arg = $arg } {
        param($out)
        $r = & $smartParse $out
        $text = if ($r) { "$(if ($r.ok) { [char]0x2713 } else { [char]0x2717 }) $($r.out)$($r.error)" } else { "$out" }
        if ($script:parToolsOut) { $script:parToolsOut.Text = $text } else { & $say $text }
    } 1900   # catalog.js gives the tests 30 min and the phone app build 10 (the usual 2 min said TIMEOUT)
}

# ---------------------------------------------------------------- message box: memory ring, Send later
$parClick = { param($el) if ($el -is [System.Windows.Controls.Primitives.ButtonBase]) { $el.RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent))) } }
$parMemory = $null; $parLater = $null
try {
    $row = $ui.BottomRow
    $at = $row.Children.IndexOf($ui.ModelChip) + 1
    $parMemory = & $featIconButton ([char]0x25D4) 'Chat memory' { param($s, $e)
        $m = New-Object System.Windows.Controls.ContextMenu
        $info = New-Object System.Windows.Controls.MenuItem; $info.IsEnabled = $false; $info.Header = "$($s.ToolTip)"
        [void]$m.Items.Add($info)
        [void]$m.Items.Add((& $smartItem (Tr 'Compact now (sends /compact)') { & $smartCompact }))
        $m.PlacementTarget = $s; $m.Placement = 'Top'; $m.IsOpen = $true
    }
    $parMemory.Name = 'MemoryButton'; [System.Windows.Controls.DockPanel]::SetDock($parMemory, 'Left'); $parMemory.Margin = '2,0,0,0'
    $row.Children.Insert($at, $parMemory)
    $parMemory.Visibility = 'Collapsed'
}
catch { & $featNote "parity buttons: $_" }

# The bars as in the design (Figma "Mini player everywhere", section 5), the same
# in every player: top bar = chat list, Smart menu, settings, tiny, close; the
# message box has no extra buttons. Dashboard, quick prompts, snip and phone are
# at the top of the Smart menu (their Ctrl+Alt shortcuts still work).
try {
    $bar = $ui.CloseButton.Parent
    foreach ($b in @($bar.Children)) {
        if ($b -is [System.Windows.Controls.Button] -and ("$($b.ToolTip)" -like 'Dashboard:*' -or "$($b.ToolTip)" -like 'Phone:*')) { $b.Visibility = 'Collapsed'; $b.Tag = 'in Smart menu' }
    }
    if ($script:smartMenuButton) { $script:smartMenuButton.Content = [string][char]0x2630 }
    foreach ($b in @($quick, $snip)) { if ($b) { $b.Visibility = 'Collapsed'; $b.Tag = 'in Smart menu' } }
}
catch { & $featNote "parity bar: $_" }
# The ring's look and words follow the chat's memory (smart status).
$parMemoryTick = {
    if (-not $parMemory) { return }
    $c = if ($script:smartStatus) { $script:smartStatus.context } else { $null }
    $p = if ($c -and $c.window) { [int]([double]$c.share * 100) } else { -1 }
    $glyph = if ($p -lt 0) { [char]0x25CB } elseif ($p -lt 25) { [char]0x25CB } elseif ($p -lt 50) { [char]0x25D4 } elseif ($p -lt 75) { [char]0x25D1 } elseif ($p -lt 90) { [char]0x25D5 } else { [char]0x25CF }
    $text = if ($p -ge 50) { "$glyph $p%" } else { "$glyph" }
    if ("$($parMemory.Content)" -ne $text) { $parMemory.Content = $text }
    # Words only while it shows (built each tick, so they follow a language switch).
    $tip = if ($p -lt 50) { $null } else { "$(Tr 'Chat memory'): $p% $(Tr 'of') $([int]($c.window / 1000))K. $(Tr 'Click to compact it now.')" }
    if ("$($parMemory.ToolTip)" -ne "$tip") { $parMemory.ToolTip = $tip }
    $parMemory.Foreground = & $featBrush $(if ($p -ge 85) { '#FFF48771' } elseif ($p -ge 70) { '#FFCCA700' } else { '#FFCCCCCC' })
    # Shown from half full, as in the browser player; Compact now is also in the Smart menu.
    $vis = if ($p -ge 50) { 'Visible' } else { 'Collapsed' }
    if ("$($parMemory.Visibility)" -ne $vis) { $parMemory.Visibility = $vis }
}

# ---------------------------------------------------------------- what each catalog button does
$catalogAct = [ordered]@{
    newChat = { & $chatsNewChat }; pastChats = { & $chatsPastOpen }; chats = { & $parClick $chatsListBtn }; dashboard = { & $featOpenDash }; prompts = { & $featOpenPrompts $script:smartMenuButton }; snip = { & $featSnip }
    smart = { & $smartOpenMenu $script:smartMenuButton }; phone = { & $phoneOpen }; settings = { & $featOpenSettings }; tiny = { & $tinyShrink }; close = { & $parClick $ui.CloseButton }
    attachFiles = { & $parClick $ui.MenuUpload }
    # Nothing copied: say so (as the browser player does), instead of doing nothing.
    attachCopied = { & $parAttachCopied }; mention = { & $parClick $ui.MenuContext }; webSearch = { & $parClick $ui.MenuWeb }
    slash = { & $parClick $ui.SlashButton }; mode = { & $stopClaude 'mode' }; model = {
        # As the model chip: keep what was typed, and VS Code stays in front for its model list.
        if ($script:pending) { return }
        $script:draft = $ui.MessageInput.Text; $script:stayNext = $true; $ui.MessageInput.Text = '/model'; & $sendMessage
        if (-not $script:pending) { $ui.MessageInput.Text = $script:draft; $script:draft = ''; $script:stayNext = $false }
    }; mic = { & $parClick $ui.MicButton }
    send = { & $sendMessage }; stop = { & $stopClaude }
    details = { $w = @($ui.ChatPanel.Children | ForEach-Object { $_ } ) | Out-Null; & $say 'Press "Show the whole step" under a step.' }
    queueFinish = { & $smartQueue 'finish' }; queueTime = { & $smartQueue 'time' }; compact = { & $smartCompact }; undo = { & $smartOpenUndo }
    changes = { & $parOpenChanges }; summary = { & $parSummary }; handoff = { & $smartHandoff }; search = { & $smartOpenSearch }
    pdf = { & $smartExport 'pdf' }; md = { & $smartExport 'md' }; story = { & $smartExport 'story' }; weekly = { & $smartWeekly }; room = { & $smartOpenRoom }; preview = { & $smartOpenPreview }; voice = { & $smartVoiceToggle }
    openVSCode = { & $openVsCode }; nextView = { & $featNextView }; shareMode = { & $accessToggleShare }
    push = { & $parOpenBrowserSheet 'push' }; installApp = { & $parOpenBrowserSheet 'installApp' }; phoneWidget = { & $parOpenBrowserSheet 'phoneWidget' }; logout = { & $parNewPhoneKey }; tools = { & $parOpenTools }
}
foreach ($a in @($script:parCatalog.actions | Where-Object { "$($_.place)" -eq 'tools' })) { $catalogAct["$($a.id)"] = [scriptblock]::Create("& `$parRunTool '$($a.id)'") }
# A Smart menu button that runs a tool (catalog "tool", e.g. Open the browser player).
foreach ($a in @($script:parCatalog.actions | Where-Object { "$($_.tool)" -match '^\w+$' })) { $catalogAct["$($a.id)"] = [scriptblock]::Create("& `$parRunTool '$($a.tool)'") }
# "Paste what you copied" always answers: nothing copied says so, and a paste names what it attached
# (2026-12-04: files copied that were already attached, or a picture the clipboard could not give,
# changed nothing on screen and said nothing).
$parAttachCopied = {
    $has = $false; try { $has = (& $clipHasPicture) -or [System.Windows.Clipboard]::ContainsFileDropList() } catch { }
    if (-not $has) { & $say 'No picture is copied. Copy one first (files: press Ctrl+V in the box).'; return }
    $before = @($script:attachments); $status = "$($ui.MessageStatus.Text)"
    $ok = $false; try { $ok = [bool](& $pasteAttachment) } catch { }
    if (-not $ok) { & $say 'No picture is copied. Copy one first (files: press Ctrl+V in the box).'; return }
    if ("$($ui.MessageStatus.Text)" -ne $status -and "$($ui.MessageStatus.Text)") { return }   # it said why (not found, over 10, unreadable)
    $new = @($script:attachments | Where-Object { $before -notcontains $_ })
    $names = if ($new.Count) { $new } else { try { @([System.Windows.Clipboard]::GetFileDropList()) } catch { @() } }
    $names = @($names | ForEach-Object { Split-Path -Leaf "$_" })
    & $say ((Tr 'Attached: {x}') -replace '\{x\}', (($names -join ', ').Replace('$', '$$')))
}
# The kept-running helper starts while the player is idle after its start (the first Tools,
# Past chats or Save then need not wait for Node to start).
if ($null -ne $script:featWarm) { [void]$script:featWarm.Add({ [void](& $parServeStart) }) }

# The Smart menu: every catalog entry of the menu, in its order; then text sizes; then the last task.
$smartOpenMenu = {
    param($target)
    $smartMenu.Items.Clear()
    foreach ($a in @($script:parCatalog.actions | Where-Object { "$($_.place)" -eq 'smart' })) {
        $label = if ("$($a.only)" -eq 'phoneApp') { "$($a.elsewhere)" } else { "$($a.label)" }
        $on = ("$($a.id)" -eq 'voice' -and [bool]$script:smartVoice) -or ("$($a.id)" -eq 'shareMode' -and [bool]$script:featCfg.shareMode)
        $act = $catalogAct["$($a.id)"]
        $i = & $smartItem $label $act -Check:($a.id -in 'voice', 'shareMode') $on
        $i.Name = "Smart_$($a.id)"
        [void]$smartMenu.Items.Add($i)
    }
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
