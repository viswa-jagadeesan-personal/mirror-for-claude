# The Windows window in every language (lang.ps1), on the TEST copy of the player.
# For each language: the main window, settings, dashboard (every tab), the smart
# menu, the attach menu, an Allow box, the chat list and the tiny bar are shown;
# then: no English label left (bridge\lang_missing.txt, checked by
# selftest\i18n_coverage.js), no clipped text, Claude's and the user's own words
# untouched, every label back exactly after switching to English, and the cost
# of the walker. Made-up chats only.   -Shots <folder>: pictures of each language.
param([switch]$ShowPass, [string]$Shots = '', [string[]]$Languages = @('es', 'pt', 'fr', 'de', 'ja', 'zh', 'hi', 'ar'))
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
$errBefore = if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 }
$bridge = Join-Path $script:rigHome 'bridge'
$missingFile = Join-Path $bridge 'lang_missing.txt'
$coverage = Join-Path $PSScriptRoot '..\i18n_coverage.js'
if ($Shots) { New-Item -ItemType Directory -Force $Shots | Out-Null }
# .NET's reader: ConvertFrom-Json refuses keys that differ only in case ('dark' / 'Dark').
Add-Type -AssemblyName System.Web.Extensions
$jr = New-Object System.Web.Script.Serialization.JavaScriptSerializer; $jr.MaxJsonLength = [int]::MaxValue
function Plain($x) { "$x" -replace "[\u202A-\u202E]", "" }
$words = $jr.DeserializeObject([System.IO.File]::ReadAllText((Join-Path $PSScriptRoot '..\..\web_i18n.json'), [System.Text.Encoding]::UTF8))

# Pictures drawn by WPF itself (no screen capture, nothing else on the screen in them).
Rig @'
$script:langShot = {
    param($w, $file)
    $w.UpdateLayout()
    $width = [int][Math]::Max(1, $w.ActualWidth); $height = [int][Math]::Max(1, $w.ActualHeight)
    $bmp = New-Object System.Windows.Media.Imaging.RenderTargetBitmap($width, $height, 96, 96, [System.Windows.Media.PixelFormats]::Pbgra32)
    $bmp.Render($w)
    $enc = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
    $enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($bmp))
    $fs = [System.IO.File]::Create($file); try { $enc.Save($fs) } finally { $fs.Close() }
}
# Text that does not fit: wider than its own box with no "...", or running past the
# right edge of the window or of the scroll area it sits in (the German settings window).
$script:langClipped = {
    param($root)
    $out = New-Object System.Collections.ArrayList
    $stack = New-Object System.Collections.Stack; $stack.Push($root)
    while ($stack.Count) {
        $d = $stack.Pop()
        if ($d -is [System.Windows.UIElement] -and -not $d.IsVisible) { continue }
        if ($d -is [System.Windows.Controls.TextBlock] -and $d.Text -and $d.ActualWidth -gt 0) {
            $f = New-Object System.Windows.Media.FormattedText($d.Text, [System.Globalization.CultureInfo]::CurrentUICulture, $d.FlowDirection, (New-Object System.Windows.Media.Typeface($d.FontFamily, $d.FontStyle, $d.FontWeight, $d.FontStretch)), $d.FontSize, [System.Windows.Media.Brushes]::Black, 1.0)
            $need = if ($d.TextWrapping -eq 'NoWrap') { $f.WidthIncludingTrailingWhitespace } else { [Math]::Min($f.WidthIncludingTrailingWhitespace, $d.ActualWidth) }
            $why = ''
            if ($d.TextWrapping -eq 'NoWrap' -and $d.TextTrimming -eq 'None' -and $need -gt $d.ActualWidth + 1.5) { $why = "box $([int]$d.ActualWidth)" }
            else {
                # The edge: the nearest scroll area's visible width, else the window's.
                $edge = $root.ActualWidth; $edgeOf = $root; $p = [System.Windows.Media.VisualTreeHelper]::GetParent($d)
                while ($p) { if ($p -is [System.Windows.Controls.ScrollContentPresenter]) { $edge = $p.ActualWidth; $edgeOf = $p; break }; $p = [System.Windows.Media.VisualTreeHelper]::GetParent($p) }
                try {
                    # The real box on screen (a right-to-left label's point 0 is on its RIGHT side).
                    $left = $d.TransformToAncestor($edgeOf).TransformBounds((New-Object System.Windows.Rect 0, 0, $d.ActualWidth, $d.ActualHeight)).Left
                    $shown = if ($d.TextTrimming -ne 'None') { [Math]::Min($need, $d.ActualWidth) } else { $need }
                    if ($left + $shown -gt $edge + 1.5) { $why = "right edge $([int]($left + $shown)) > $([int]$edge)" }
                } catch { }
            }
            if ($why) { [void]$out.Add("$($d.Text) [$why]") }
        }
        if ($d -is [System.Windows.Media.Visual]) { $n = [System.Windows.Media.VisualTreeHelper]::GetChildrenCount($d); for ($i = 0; $i -lt $n; $i++) { $stack.Push([System.Windows.Media.VisualTreeHelper]::GetChild($d, $i)) } }
    }
    @($out)
}
# Every label of a window, for comparing English before and after.
$script:langLabels = {
    param($root)
    $out = New-Object System.Collections.ArrayList
    $stack = New-Object System.Collections.Stack; $stack.Push($root)
    while ($stack.Count) {
        $d = $stack.Pop()
        if ($d -is [System.Windows.Controls.TextBlock] -and $d.Inlines.Count -le 1) { [void]$out.Add("T:$($d.Text)") }
        if ($d -is [System.Windows.Controls.TextBox]) { [void]$out.Add("B:$($d.Text)") }
        if ($d -is [System.Windows.Controls.RichTextBox]) { [void]$out.Add("R:$((New-Object System.Windows.Documents.TextRange($d.Document.ContentStart, $d.Document.ContentEnd)).Text)") }
        if ($d -is [System.Windows.Controls.ContentControl] -and $d.Content -is [string]) { [void]$out.Add("C:$($d.Content)") }
        if ($d -is [System.Windows.FrameworkElement] -and $d.ToolTip -is [string]) { [void]$out.Add("P:$($d.ToolTip)") }
        if ($d -is [System.Windows.Media.Visual]) { $n = [System.Windows.Media.VisualTreeHelper]::GetChildrenCount($d); for ($i = 0; $i -lt $n; $i++) { $stack.Push([System.Windows.Media.VisualTreeHelper]::GetChild($d, $i)) } }
        foreach ($c in [System.Windows.LogicalTreeHelper]::GetChildren($d)) { if ($c -is [System.Windows.DependencyObject] -and -not ($c -is [System.Windows.Media.Visual])) { $stack.Push($c) } }
    }
    (@($out) | Sort-Object) -join "`n"
}
"ok"
'@ | Out-Null

# ---------------------------------------------------------------- a chat with words that ARE keys
# The user's and Claude's own words must never be translated, even when they
# are exactly a label ("Cancel", "Done", "Allow this?").
Reset-Record
[void](Rig '& $featReset; "ok"')
Add-Record @((UserLine 'Cancel'), (SayLine 'Done'), (UserLine 'Allow this?'), (SayLine 'Settings saved.'))
[void](Wait-Rig '$ui.ChatPanel.Children.Count -ge 4' 6000)

# English labels before, to compare after the round trip.
[void](Rig '$script:featCfg.language = "en"; & $langLoad; $script:featCfg.chatList = "always"; & $chatsRender; & $featOpenSettings; $script:featSetWin.UpdateLayout(); "ok"')
$englishMain = Rig '& $script:langLabels $window'
$englishSet = Rig '& $script:langLabels $script:featSetWin'
[void](Rig '$script:featSetWin.Close(); "ok"')

foreach ($lang in $Languages) {
    $tab = $words.$lang
    [void](Rig "`$script:featCfg.language = '$lang'; & `$langLoad; [MiniPlayerLang.Words]::Missing.Clear(); `$script:featCfg.chatList = 'always'; & `$chatsRender; [void][MiniPlayerLang.Words]::Tick(`$true); 'ok'")
    $r = RigJson '@{ lang = [MiniPlayerLang.Words]::Lang; keys = [MiniPlayerLang.Words]::Count } | ConvertTo-Json -Compress'
    Check "${lang}: the language loads with its words" ($r.lang -eq $lang -and $r.keys -gt 400) "$r"
    # The main window, its Close tooltip and the message hint.
    $m = RigJson '[void][MiniPlayerLang.Words]::Tick($true); @{ close = "$($ui.CloseButton.ToolTip)"; hint = $ui.MessageHint.Text; send = "$($ui.SendButton.ToolTip)" } | ConvertTo-Json -Compress'
    Check "${lang}: main window labels translated (Close, Send, message hint)" ((Plain $m.close) -eq $tab.'Close' -and (Plain $m.send) -eq $tab.'Send to Claude in VS Code (Enter)' -and $m.hint -ne 'ctrl esc to focus or unfocus Claude') "$($m | ConvertTo-Json -Compress)"
    # The chat stays as the people wrote it.
    $chat = Rig '(@($ui.ChatPanel.Children) | ForEach-Object { & $script:langLabels $_ }) -join "|"'
    Check "${lang}: the user's and Claude's words are NOT translated (Cancel, Done, Allow this?, Settings saved.)" ($chat -match '(T|B|R):Cancel' -and $chat -match 'Done' -and $chat -match 'Allow this\?' -and $chat -match 'Settings saved\.' -and $chat -notmatch [regex]::Escape($tab.'Cancel')) $chat.Substring(0, [Math]::Min(300, $chat.Length))
    # Status line through $say, with a {name} key.
    $s = Rig '$script:featCfg.view = "compact"; & $say ((Tr "View: {x}").Replace("{x}", (Tr $featViewNames["compact"]))); $ui.MessageStatus.Text'
    Check "${lang}: a status message with a filled-in part is translated, the part too" ((Plain "$s").Trim() -eq $tab['View: {x}'].Replace('{x}', $tab['Compact'])) $s
    [void](Rig '$script:featCfg.view = "normal"; "ok"')
    # Settings: every label translated, the drop-downs show translated names and keep their keys.
    $set = RigJson '& $featOpenSettings; $w = $script:featSetWin; $w.UpdateLayout(); [void][MiniPlayerLang.Words]::Tick($true); $w.UpdateLayout(); @{ title = $w.Title; theme = "$($w.FindName("Theme").SelectedItem.Content)"; themeKey = "$($w.FindName("Theme").SelectedItem.Tag)"; lang = "$($w.FindName("Language").SelectedItem.Tag)"; save = "$($w.FindName("Save").Content)"; clipped = @(& $script:langClipped $w) } | ConvertTo-Json -Compress'
    Check "${lang}: settings window title and Save button translated" ((Plain $set.title) -eq $tab.'Mirror for Claude settings' -and (Plain $set.save) -eq $tab.'Save') "$($set.title) / $($set.save)"
    Check "${lang}: theme list shows translated names, keeps its key" ((Plain $set.theme) -eq $tab.'Dark' -and $set.themeKey -eq 'dark') "$($set.theme) / $($set.themeKey)"
    Check "${lang}: the Language choice shows the chosen language" ($set.lang -eq $lang) $set.lang
    Check "${lang}: no clipped text in the settings window" (@($set.clipped).Count -eq 0) (@($set.clipped) -join ' | ')
    if ($Shots) { [void](Rig "& `$script:langShot `$script:featSetWin '$(Join-Path $Shots "settings_$lang.png")'; 'ok'") }
    [void](Rig '$script:featSetWin.Close(); "ok"')
    # Dashboard, every tab.
    [void](Rig 'if ($script:featDash) { $script:featDash.win.Hide() }; & $featOpenDash; "ok"')
    [void](Wait-Rig '$script:featDash.win.IsVisible' 3000)
    foreach ($t in 'files', 'tasks', 'usage', 'sessions', 'project') {
        $d = RigJson "`$script:featDashTab = '$t'; & `$featRenderDash; `$script:featDash.win.UpdateLayout(); [void][MiniPlayerLang.Words]::Tick(`$true); `$script:featDash.win.UpdateLayout(); @{ title = `$script:featDash.win.Title; clipped = @(& `$script:langClipped `$script:featDash.win) } | ConvertTo-Json -Compress"
        if ($t -eq 'files') { Check "${lang}: dashboard title translated" ((Plain $d.title) -eq $tab.'Claude Dashboard') $d.title }
        Check "${lang}: dashboard tab $t has no clipped text" (@($d.clipped).Count -eq 0) (@($d.clipped) -join ' | ')
        if ($Shots -and $t -in 'files', 'usage') { [void](Rig "& `$script:langShot `$script:featDash.win '$(Join-Path $Shots "dash_${t}_$lang.png")'; 'ok'") }
    }
    [void](Rig '$script:featDash.win.Hide(); "ok"')
    # The smart menu (a context menu: walked when it opens).
    $menu = Rig '& $smartOpenMenu $script:smartMenuButton; $smartMenu.UpdateLayout(); $h = @($smartMenu.Items | Where-Object { $_ -is [System.Windows.Controls.MenuItem] } | ForEach-Object { "$($_.Header)" }); $smartMenu.IsOpen = $false; $h -join "|"'
    Check "${lang}: smart menu items translated" ((Plain $menu) -match [regex]::Escape($tab.'Weekly report') -and $menu -notmatch 'Weekly report') $menu.Substring(0, [Math]::Min(300, $menu.Length))
    # An Allow box: the hook's own words translated, a command's description kept.
    [System.IO.File]::WriteAllText((Join-Path $bridge 'permission.json'), (J @{ id = "lang-$lang"; tool = 'Write'; words = 'Create or replace notes.txt'; input = @{ file_path = 'C:\rig\notes.txt'; content = 'x' }; canAlways = $true }))
    $p = RigJson '$ok = $false; for ($i = 0; $i -lt 40 -and -not $ok; $i++) { & $permCheck; $ok = $permBox -and $permBox.Visibility -eq "Visible"; if (-not $ok) { Start-Sleep -Milliseconds 100 } }; [void][MiniPlayerLang.Words]::Tick($true); @{ shown = $ok; text = (& $script:langLabels $permBox) } | ConvertTo-Json -Compress'
    Check "${lang}: Allow box shows, with 'Create or replace notes.txt' in the language" ($p.shown -and (Plain $p.text) -match [regex]::Escape($tab.'Create or replace {x}'.Replace('{x}', 'notes.txt'))) "$($p.text)".Substring(0, [Math]::Min(300, "$($p.text)".Length))
    if ($Shots) { [void](Rig "& `$script:langShot `$window '$(Join-Path $Shots "main_$lang.png")'; 'ok'") }
    Remove-Item (Join-Path $bridge 'permission.json') -ErrorAction SilentlyContinue
    [void](Rig 'for ($i = 0; $i -lt 20; $i++) { & $permCheck; Start-Sleep -Milliseconds 50 }; "ok"')
    $clip = Rig '$window.UpdateLayout(); (@(& $script:langClipped $window)) -join " | "'
    Check "${lang}: no clipped text in the main window" (-not "$clip".Trim()) $clip
    # The tiny bar (its own window) and back.
    $tiny = RigJson '& $tinyShrink; Start-Sleep -Milliseconds 300; $tinyWin.UpdateLayout(); [void][MiniPlayerLang.Words]::Tick($true); $o = @{ shown = $tinyWin.IsVisible; tip = "$($tinyWin.ToolTip)" }; & $tinyOpen; $o | ConvertTo-Json -Compress'
    Check "${lang}: tiny bar shows and its tooltip is translated" ($tiny.shown -and $tiny.tip -and $tiny.tip -notmatch '^(Claude finished|Your turn|Claude is working)') "$($tiny | ConvertTo-Json -Compress)"
    # The walker's cost in this language.
    $cost = Rig '$sw = [Diagnostics.Stopwatch]::StartNew(); for ($i = 0; $i -lt 50; $i++) { [void][MiniPlayerLang.Words]::Tick($false) }; [Math]::Round($sw.Elapsed.TotalMilliseconds / 50, 2)'
    Check "${lang}: one walk over the open windows takes under 5 ms" ([double]$cost -lt 5) "$cost ms"
    # No English label left anywhere shown.
    [void](Rig '[System.IO.File]::WriteAllLines((Join-Path $dir "bridge\lang_missing.txt"), [string[]]@([MiniPlayerLang.Words]::Missing), (New-Object System.Text.UTF8Encoding $false)); "ok"')
    $left = & node $coverage $missingFile --lang $lang 2>&1
    Check "${lang}: no English label left on screen" ($LASTEXITCODE -eq 0) (($left | Select-Object -Last 12) -join ' | ')
}

# ---------------------------------------------------------------- back to English: exactly as before
[void](Rig '$script:featCfg.language = "en"; & $langLoad; "ok"')
$backMain = Rig '[void][MiniPlayerLang.Words]::Tick($true); & $script:langLabels $window'
# Nothing in any other language is left anywhere (labels that came and went since are fine).
$foreign = New-Object System.Collections.Generic.HashSet[string]
foreach ($l in $Languages) { foreach ($p in $words[$l].GetEnumerator()) { if ("$($p.Value)" -cne "$($p.Key)" -and "$($p.Value)".Length -ge 4) { [void]$foreign.Add("$($p.Value)") } } }
$stay = @($backMain -split "`n" | Where-Object { $_.Length -gt 2 } | ForEach-Object { $_.Substring(2) } | Where-Object { $foreign.Contains($_) }) | Select-Object -First 8
Check 'back to English: no word of any other language is left in the main window' (-not $stay) ($stay -join ' | ')
$diff = Compare-Object ($englishMain -split "`n") ($backMain -split "`n") | Where-Object { $_.SideIndicator -eq '<=' -and $_.InputObject -notmatch '^T:$|Thinking|PM$|AM$|^T:\d+m$|\$\d' } | ForEach-Object { $_.InputObject } | Select-Object -First 8
# (The chat's state moves on during the test, so labels that depend on it may differ; the settings window below is compared exactly.)
if ($diff) { "      changed since the start (state moved on): $($diff -join ' | ')" }
$backSet = Rig '$script:featCfg.chatList = "always"; & $featOpenSettings; $script:featSetWin.UpdateLayout(); $x = & $script:langLabels $script:featSetWin; $script:featSetWin.Close(); $x'
$diff = Compare-Object ($englishSet -split "`n") ($backSet -split "`n") | ForEach-Object { "$($_.SideIndicator) $($_.InputObject)" } | Select-Object -First 8
Check 'back to English: the settings window is exactly as before' (-not $diff) ($diff -join ' | ')
$cost = Rig '$sw = [Diagnostics.Stopwatch]::StartNew(); for ($i = 0; $i -lt 50; $i++) { [void][MiniPlayerLang.Words]::Tick($false) }; [Math]::Round($sw.Elapsed.TotalMilliseconds / 50, 3)'
Check 'English: the walker does nothing (under 0.05 ms a tick)' ([double]$cost -lt 0.05) "$cost ms"

# ---------------------------------------------------------------- the Language choice in Settings
$r = RigJson '& $featOpenSettings; $w = $script:featSetWin; $box = $w.FindName("Language"); $box.SelectedItem = @($box.Items | Where-Object { $_.Tag -eq "ja" })[0]; $w.FindName("Save").RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Button]::ClickEvent))); Start-Sleep -Milliseconds 200; @{ saved = $script:featCfg.language; now = [MiniPlayerLang.Words]::Lang; close = "$($ui.CloseButton.ToolTip)"; file = (Get-Content (Join-Path $dir "settings.json") -Raw) } | ConvertTo-Json -Compress'
Check 'settings: choosing Japanese and Save switches at once and is saved' ($r.saved -eq 'ja' -and $r.now -eq 'ja' -and (Plain $r.close) -eq $words.ja.'Close' -and $r.file -match '"language":\s*"ja"') "$($r.saved) $($r.now) $($r.close)"
$r = RigJson '& $featOpenSettings; $w = $script:featSetWin; $box = $w.FindName("Language"); $box.SelectedItem = @($box.Items | Where-Object { $_.Tag -eq "auto" })[0]; $w.FindName("Save").RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Button]::ClickEvent))); Start-Sleep -Milliseconds 200; @{ saved = $script:featCfg.language; now = [MiniPlayerLang.Words]::Lang; win = [System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName } | ConvertTo-Json -Compress'
Check 'settings: Automatic follows Windows'' display language' ($r.saved -eq 'auto' -and ($r.now -eq $r.win -or ($r.now -eq 'en' -and -not $words.($r.win)))) "$($r.saved) $($r.now) windows=$($r.win)"
[void](Rig '$script:featCfg.language = "en"; & $langLoad; & $featSave; "ok"')

$errAfter = if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 }
Check 'no new errors in the test copy''s error log' ($errAfter -eq $errBefore) $(if ($errAfter -gt $errBefore) { (Get-Content $errLog -Tail 5) -join ' | ' })
Summary 'languages'
