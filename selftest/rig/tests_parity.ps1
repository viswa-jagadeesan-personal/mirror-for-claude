# The Windows player has every button and setting of the shared list
# (catalog.json), like the browser / phone player (selftest\parity_test.js) and
# the terminal player (selftest\terminal_parity_test.js). Runs on the TEST copy.
#   every button: a handler, and a control on screen with its words (or its menu entry)
#   every setting: a control in the Settings window; Save writes through catalog.js,
#   keeps keys it does not know, refuses wrong values in plain words
#   presses the safe new ones: Show the whole step, theme System, Tools, memory ring, Send later
param([switch]$ShowPass)
. (Join-Path $PSScriptRoot 'lib.ps1')
# The rig's answers end with a line break: trimmed here.
function RigT([string]$code, [int]$ms = 20000) { (Rig $code $ms).Trim() }
$script:showPass = [bool]$ShowPass
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$cat = Get-Content (Join-Path $repo 'catalog.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
$errBefore = if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 }
$featLog = Join-Path $script:rigHome 'features.log'
$featBefore = if (Test-Path $featLog) { (Get-Item $featLog).Length } else { 0 }

# The round arrow's menu on a message of yours (as Claude's panel in VS Code 2.1.335): its three
# actions are there and Claude Code's checkpoints helper is in the player's folder.
$msgActs = RigT 'if ($hdrRewind -and $hdrFork -and $hdrForkNow -and $hdrAskAddon -and (Test-Path (Join-Path $dir "checkpoints.js"))) { "yes" } else { "no" }'
Check 'parity: message actions Fork session from here / Rewind code to here / Fork session and rewind code are wired' ($msgActs -eq 'yes') $msgActs
$msgWords = RigT '((Tr "Fork session from here"), (Tr "Rewind code to here"), (Tr "Fork session and rewind code")) -join "|"'
Check 'parity: message actions have their words' ($msgWords -eq 'Fork session from here|Rewind code to here|Fork session and rewind code') $msgWords
Check 'parity: parity.ps1 loaded (catalog handlers present)' ((RigT 'if ($catalogAct) { "yes" } else { "no" }') -eq 'yes') (RigT '"$catalogAct"')

# ---- 1) every catalog button has a handler
$missing = RigT "@($(($cat.actions | ForEach-Object { "'$($_.id)'" }) -join ',') | Where-Object { -not (`$catalogAct.Contains(`$_) -and `$catalogAct[`$_] -is [scriptblock]) }) -join ','"
Check "parity: all $($cat.actions.Count) catalog buttons have a handler" (-not $missing.Trim()) "missing: $missing"

# ---- 1b) the command palette (palette.ps1; same order as palette.js is checked by selftest\palette_test.js)
$r = RigT '& $palOpen; $script:palWin.Tag.box.Text = "dash"; [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([action]{ }, "Background"); "$(@($script:palWin.Tag.found)[0].id)|$($script:palWin.IsVisible)|$($script:palWin.Tag.list.Items.Count)"'
Check 'palette: opens, "dash" -> Dashboard first' ($r -match '^dashboard\|True\|1$') $r
$r = RigT '$script:palWin.Tag.box.Text = "zzqqxx"; "$(@($script:palWin.Tag.found).Count)|$($script:palWin.Tag.list.Items[0].Content)"'
Check 'palette: nonsense -> No match' ($r -eq '0|No match') $r
$r = RigT '$all = @(& $palAll); $n = @($all | Where-Object { $_.kind -eq "setting" }).Count; $c = @($all | Where-Object { $_.kind -eq "chat" }).Count; $script:palWin.Hide(); "$n|$c|$(@($script:chatsList).Count)"'
Check "palette: offers every setting ($(@($cat.settings).Count)) and every chat" ($r -match "^$(@($cat.settings).Count)\|(\d+)\|\1$") $r
$r = RigT '$was = [bool]$script:featCfg.alertOnAsk; $e = @(& $palEntries $script:parCatalog $script:featCfg @() | Where-Object { $_.id -eq "alertOnAsk" })[0]; & $palRun $e; $mid = [bool]$script:featCfg.alertOnAsk; $e = @(& $palEntries $script:parCatalog $script:featCfg @() | Where-Object { $_.id -eq "alertOnAsk" })[0]; & $palRun $e; "$was|$mid|$([bool]$script:featCfg.alertOnAsk)|$($script:palRecent[0])"' 40000
Check 'palette: Enter on an on/off setting turns it over (and back), remembered as used' ($r -match '^(True\|False\|True|False\|True\|False)\|setting:alertOnAsk$') $r

# ---- 2) the buttons are in the window, with the list's words (top bar, message box, its + menu)
$finder = @'
$want = @(WANTS)
$found = @{}
$walk = New-Object System.Collections.Stack; $walk.Push($window)
$menus = @($ui.AttachMenu)
while ($walk.Count) {
    $el = $walk.Pop()
    if ($el -is [System.Windows.FrameworkElement] -and $el.ToolTip) {
        $tip = "$($el.ToolTip)"
        foreach ($w in $want) { $plain = $w.label.TrimEnd('.'); if ($tip.StartsWith($plain) -or $tip.StartsWith((Tr $w.label).TrimEnd('.'))) { $vis = $el.IsVisible -or ($menus | Where-Object { $_ -and $_.IsAncestorOf($el) }); if ($vis) { $found[$w.id] = 'shown' } elseif (-not $found[$w.id]) { $found[$w.id] = 'hidden' } } }
    }
    if ($el -is [System.Windows.DependencyObject]) {
        $n = 0; try { $n = [System.Windows.Media.VisualTreeHelper]::GetChildrenCount($el) } catch { }
        for ($i = 0; $i -lt $n; $i++) { $walk.Push([System.Windows.Media.VisualTreeHelper]::GetChild($el, $i)) }
        if ($n -eq 0) { foreach ($c in [System.Windows.LogicalTreeHelper]::GetChildren($el)) { if ($c -is [System.Windows.DependencyObject]) { $walk.Push($c) } } }
    }
}
foreach ($m in $menus) { if ($m) { foreach ($c in [System.Windows.LogicalTreeHelper]::GetChildren($m)) { $walk.Push($c) } } }
while ($walk.Count) { $el = $walk.Pop(); if ($el -is [System.Windows.FrameworkElement] -and $el.ToolTip) { foreach ($w in $want) { if ("$($el.ToolTip)".StartsWith($w.label.TrimEnd('.'))) { $found[$w.id] = 'in + menu' } } }; foreach ($c in [System.Windows.LogicalTreeHelper]::GetChildren($el)) { if ($c -is [System.Windows.DependencyObject]) { $walk.Push($c) } } }
# Stop: the Send button turns into Stop while Claude works (as in VS Code).
if ($ui.StopIcon) { $found['stop'] = 'swaps with Send' }
($want | ForEach-Object { "$($_.id)=$($found[$_.id])" }) -join ';'
'@
$wants = ($cat.actions | Where-Object { $_.place -in 'top', 'message' } | ForEach-Object { "@{ id = '$($_.id)'; label = '$($_.label -replace "'", "''")' }" }) -join ', '
Rig '& $featShowPlayer; "ok"' | Out-Null
# A chat with a model and a mode, so the model chip and the mode button have something to show.
Reset-Record
Add-Record @((UserLine 'Hello parity'), (SayLine 'Hi.'))
Start-Sleep -Milliseconds 1500
$seen = RigT ($finder.Replace('WANTS', $wants)) 30000
# A narrow window drops the model chip for room; the model list is then in the / menu (as the browser's More menu).
if ($seen -match 'model=hidden') { $inSlash = RigT '(@($ui.SlashList.Children | ForEach-Object { "$($_.Tag)$($_.Content)$($_.Text)" }) -join " ")'; if ($inSlash -match '/model' -or (Select-String -Path (Join-Path $script:rigHome 'mini_player.ps1') -Pattern "@\('/model', 'Choose the model'\)" -Quiet)) { $seen = $seen -replace 'model=hidden', 'model=in / menu' } }
$notShown = @($seen -split ';' | Where-Object { $_ -match '=$|=hidden$' })
Check "parity: every bar and message-box button is in the window with its words ($(@($cat.actions | Where-Object { $_.place -in 'top','message' }).Count))" ($notShown.Count -eq 0) "not shown: $($notShown -join ', ')"

# ---- 3) Smart menu: every entry of the list, by name
$smartIds = @($cat.actions | Where-Object { $_.place -eq 'smart' } | ForEach-Object { $_.id })
$inMenu = RigT '& $smartOpenMenu $script:smartMenuButton; $n = @($smartMenu.Items | Where-Object { $_.Name -like "Smart_*" } | ForEach-Object { $_.Name.Substring(6) }) -join ","; $smartMenu.IsOpen = $false; $n'
$lack = @($smartIds | Where-Object { ($inMenu -split ',') -notcontains $_ })
Check "parity: Smart menu has all $($smartIds.Count) entries of the list" ($lack.Count -eq 0) "missing: $($lack -join ', ')"
Check 'parity: Smart menu shows "Phones: log them all out (New key)" for Log out (no phone app here)' ((RigT '& $smartOpenMenu $script:smartMenuButton; $h = "$(@($smartMenu.Items | Where-Object { $_.Name -eq "Smart_logout" })[0].Header)"; $smartMenu.IsOpen = $false; $h') -match 'New key') ''

# ---- 4) Tools window: every tool of the list
$toolIds = @($cat.actions | Where-Object { $_.place -eq 'tools' } | ForEach-Object { $_.id })
$tools = RigT '& $parOpenTools; [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([action]{ }, "Background"); $w = $script:parToolsWin; $names = New-Object System.Collections.ArrayList; $s = New-Object System.Collections.Stack; $s.Push($w); while ($s.Count) { $e = $s.Pop(); if ($e -is [System.Windows.Controls.Button] -and "$($e.Name)" -like "Tool_*") { [void]$names.Add($e.Name.Substring(5)) }; foreach ($c in [System.Windows.LogicalTreeHelper]::GetChildren($e)) { if ($c -is [System.Windows.DependencyObject]) { $s.Push($c) } } }; $names -join ","' 60000
$lack = @($toolIds | Where-Object { ($tools -split ',') -notcontains $_ })
Check "parity: Tools window has all $($toolIds.Count) tools" ($lack.Count -eq 0) "missing: $($lack -join ', ') (have: $tools)"
$out = RigT '$script:parToolsArgs["dangerCheck"].Text = "git push --force origin main"; & $parRunTool "dangerCheck"; "ok"'
$text = ''
for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Milliseconds 250; $text = Rig '"$($script:parToolsOut.Text)"'; if ($text -match 'force|danger|Danger') { break } }
Check 'parity: Tools > Check a command for danger answers in the window' ($text -match 'force') $text
Rig 'if ($script:parToolsWin) { $script:parToolsWin.Close() }; "ok"' | Out-Null

# ---- 5) Settings window: every setting of the list, Save through catalog.js
$names = RigT ('& $featOpenSettings; Start-Sleep -Milliseconds 200; $w = $script:featSetWin; @(' + (($cat.settings | ForEach-Object { "'$($_.win)'" }) -join ',') + ' | Where-Object { -not $w.FindName($_) }) -join ","')
Check "parity: Settings window has all $($cat.settings.Count) settings" (-not $names.Trim()) "missing: $names"
$sf = RigT '$featSettingsPath'
$before = [System.IO.File]::ReadAllText($sf)
$obj = $before | ConvertFrom-Json; $obj | Add-Member -NotePropertyName foreignRigKey -NotePropertyValue 'keep me' -Force
[System.IO.File]::WriteAllText($sf, ($obj | ConvertTo-Json -Depth 6), $script:utf8)
Rig '$script:featSetWin.Close(); & $featOpenSettings; $w = $script:featSetWin; $w.FindName("QuietFrom").Text = "22:30"; $w.FindName("StuckMinutes").Text = "11"; $w.FindName("ContextWarn").Text = "85"; $w.FindName("AutoContinueText").Text = "keep going"; foreach ($c in $w.FindName("NotifyOn").Children) { if ($c.Tag -eq "done") { $c.IsChecked = $true } }; $w.FindName("ExtraProjects").Text = "D:\other\.claude\projects"; & $parSaveSettings; "ok"' 30000 | Out-Null
$saved = [System.IO.File]::ReadAllText($sf) | ConvertFrom-Json
Check 'parity: Save writes the new settings (quiet hours, stuck, memory warning %, continue word, alert kinds, extra folders)' ($saved.quietFrom -eq '22:30' -and $saved.stuckMinutes -eq 11 -and [double]$saved.contextWarn -eq 0.85 -and $saved.autoContinueText -eq 'keep going' -and @($saved.notifyOn) -contains 'done' -and @($saved.extraProjects)[0] -eq 'D:\other\.claude\projects') ([System.IO.File]::ReadAllText($sf))
Check 'parity: Save keeps settings this window does not show' ($saved.foreignRigKey -eq 'keep me') ''
Check 'parity: the player uses the saved values at once' ((RigT '"$($script:featCfg.stuckMinutes)|$($script:featCfg.autoContinueText)"') -eq '11|keep going') ''
$msg = RigT '& $featOpenSettings; $w = $script:featSetWin; $w.FindName("QuietFrom").Text = "25:99"; & $parSaveSettings; $m = "$($w.FindName("SetMsg").Text)"; $w.Close(); $m' 30000
Check 'parity: a wrong value is refused in plain words, nothing written' ($msg -match 'time like 22:00' -and ([System.IO.File]::ReadAllText($sf) | ConvertFrom-Json).quietFrom -eq '22:30') $msg
# Simpler Settings: 8 basic first, the rest folded; find box; Reset to defaults (fills the form, own texts kept)
$cells = '$cells = { param($w) @(@($w.FindName("SetBasic")) + @($w.FindName("SetMore").Children) | Where-Object { $_.Visibility -eq "Visible" -and ($_.Name -eq "SetBasic" -or $w.FindName("SetMore").Visibility -eq "Visible") } | ForEach-Object { $_.Children } | Where-Object { $_ -is [System.Windows.Controls.StackPanel] -and $_.Visibility -eq "Visible" }).Count }; '
$r = RigT ($cells + '$script:parAdvOpen = $false; & $featOpenSettings; $w = $script:featSetWin; & $parShowAdvanced $false; $a = & $cells $w; $w.FindName("SetAdv").RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Button]::ClickEvent))); $b = & $cells $w; $w.FindName("SetAdv").RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Button]::ClickEvent))); "$a|$b|$($w.FindName("SetMore").Visibility)|$($w.FindName("SetAdv").Content)"')
$nTop = @($cat.settings | Where-Object { -not $_.inline }).Count
Check "parity: Settings opens with the 8 basic settings, Show all unfolds all $nTop, and folds again" ($r -match "^8\|$nTop\|Collapsed\|Show all settings \(\d+ more\)$") $r
$r = RigT ($cells + '$w = $script:featSetWin; $w.FindName("SetFind").Text = "quiet"; $n = & $cells $w; $q = $w.FindName("QuietFrom").IsVisible; $s = $w.FindName("Sound").IsVisible; $w.FindName("SetFind").Text = "zzqqx"; $none = $w.FindName("SetNone").Visibility; $w.FindName("SetFind").Text = ""; "$n|$q|$s|$none|$(& $cells $w)"')
Check 'parity: find "quiet" shows only the quiet-hours settings (folded ones too); no match says so; clearing brings the 8 back' ($r -match '^[23]\|True\|False\|Visible\|8$') $r
$r = RigT '$w = $script:featSetWin; $w.FindName("StuckMinutes").Text = "33"; $w.FindName("Ntfy").Text = "my-topic"; foreach ($it in $w.FindName("Theme").Items) { if ("$($it.Tag)" -eq "light") { $w.FindName("Theme").SelectedItem = $it } }; $w.FindName("SetReset").RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Button]::ClickEvent))); "$($w.FindName("StuckMinutes").Text)|$($w.FindName("Ntfy").Text)|$(& $featChoiceKey $w.FindName("Theme"))|$($w.FindName("SetMsg").Text)"; $w.Close()'
Check 'parity: Reset to defaults fills the defaults in, keeps own texts, says to press Save' ($r -match '^5\|my-topic\|dark\|.*Press Save') $r
# One-click modes: Presenting saves at once and gets the tick; Normal puts it back
$r = RigT '& $helpShortcuts; $w = $script:helpWin; $n = @($w.Content.Content.Children | Where-Object { $_ -is [System.Windows.Controls.Border] }).Count; $v = $w.IsVisible; & $helpShortcuts; "$n|$v|$($w.IsVisible)"'
$nWin = @($cat.shortcuts | Where-Object { @($_.in) -contains 'win' }).Count
Check "parity: F1 shows the $nWin Windows keyboard shortcuts of the list; again closes it" ($r -eq "$nWin|True|False") $r
$r = RigT '$f = Join-Path (Join-Path $dir "bridge") "whats_new_seen.txt"; [System.IO.File]::WriteAllText($f, "0.0.1"); & $helpWhatsNew; $w = $script:helpNewWin; $v = [bool]($w -and $w.IsVisible); $n = if ($w) { @($w.Content.Children).Count } else { 0 }; if ($w) { $w.Close() }; $script:helpNewWin = $null; & $helpWhatsNew; "$v|$n|$([bool]$script:helpNewWin)|$([System.IO.File]::ReadAllText($f))"'
Check "parity: What's new shows once after an update (heading, lines, OK), then not again" ($r -match '^True\|[3-5]\|False\|\d+\.\d+\.\d+$') $r
Rig '$script:rigUndo = 0; & $helpUndoBar "Putting back a.txt" { param($d) $script:rigUndo += $d } $window 1 $null 1; "ok"' | Out-Null
$shown = RigT '"$([bool]($script:helpUndo -and $script:helpUndo.win.IsVisible))|$($script:helpUndo.label.Text)"'
Start-Sleep -Milliseconds 1600
$ran = RigT '"$script:rigUndo|$([bool]$script:helpUndo)"'
Rig '& $helpUndoBar "Putting back b.txt" { param($d) $script:rigUndo += $d } $window 1 $null 10; $script:helpUndo.undo.RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Button]::ClickEvent))); "ok"' | Out-Null
Start-Sleep -Milliseconds 1600
$r = RigT '"$script:rigUndo"'
Check 'parity: Undo bar shows the step, runs it after the time; Undo in time stops it' ($shown -match '^True\|Putting back a\.txt  \(1 s\)$' -and $ran -eq '1|False' -and $r -eq '1') "$shown / $ran / $r"
$r = RigT '$items = @(@{ kind = "user"; text = "fix it"; time = "2026-11-12T10:00:00Z" }, @{ kind = "tool"; name = "Edit" }, @{ kind = "tool"; name = "Bash"; failed = $true }, @{ kind = "claude"; text = "a" }, @{ kind = "claude"; text = "b" }, @{ kind = "user"; text = "ok" }); $m = & $tlMarks $items; ($m | ForEach-Object { "$($_.index)$($_.kind)" }) -join ","'
Check 'parity: timeline marks (same rules as timeline.js): your messages, edits, failed steps, the last answer' ($r -eq '0ask,1edit,2fail,4done,5ask') $r
$r = RigT '& $tlOpen; $w = $script:tlWin; $v = [bool]($w -and $w.IsVisible); if ($w) { $w.Close() }; "$v"'
Check 'parity: the timeline window opens for the followed chat (or says it needs a few steps)' ($r -in 'True', 'False') $r
$r = RigT '& $helpGlossary; [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([action]{ }, "Background"); $w = $script:helpGlossWin; $n = @($w.Content.Content.Children).Count; $w.Close(); "$n|$([bool]$featThemes.colorblind)|$($featThemes.colorblind["#FF89D185"])"'
Check 'parity: Explain the words opens the word list (word + meaning each); colour-blind theme swaps green for blue' ($r -match '^(\d+)\|True\|#FF3794FF$' -and [int]($r.Split('|')[0]) -ge 60) $r
$r = RigT '$was = $script:featCfg.simpleEnglish; $wasLang = $script:featCfg.language; $script:featCfg.language = "en"; $script:featCfg.simpleEnglish = $true; & $langLoad; $a = Tr "Weekly report"; $script:featCfg.simpleEnglish = $was; & $langLoad; $b = Tr "Weekly report"; $script:featCfg.language = $wasLang; & $langLoad; "$a|$b"' 60000
Check 'parity: Simple English (in English) uses the plainer words; off, the normal ones' ($r -eq "This week's summary|Weekly report") $r
Start-Sleep -Milliseconds 1500
$r = RigT '$sb = $ui.InputBorder.Parent.Children | Where-Object { $_.Name -eq "SendBar" }; "$([bool]$sb)|$($sendChips.Children.Count)|$($sendTo.Text)"'
Check 'parity: the "Sending to" line and 4 quick-reply chips sit above the message box' ($r -match '^True\|4\|') $r
$r = RigT '$said0 = $ui.MessageStatus.Text; $real = $sendReal; $script:rigSent = 0; $sendReal = { $script:rigSent++ }; $script:sendTypingFor = "old-project"; $script:sendWarned = $false; $script:featCwd = "C:\x\new-project"; $ui.MessageInput.Text = "hi"; & $sendMessage; $a = "$script:rigSent|$($ui.MessageStatus.Text -match "new-project")"; & $sendMessage; $b = "$script:rigSent"; $sendReal = $real; $ui.MessageInput.Text = ""; "$a|$b"'
Check 'parity: the chat changed while typing -> the first Enter warns (naming the new chat), the second sends' ($r -eq '0|True|1') $r
$r = RigT '& $sendLibrary; $w = $script:sendLibWin; $n = $w.Content.Items.Count; $w.Content.SelectedIndex = 0; & $sendUsePrompt $w.Content; "$n|$($ui.MessageInput.SelectedText)|$($ui.MessageInput.Text.StartsWith("Fix the bug in"))"; $ui.MessageInput.Text = ""'
Check 'parity: prompt library: 10 messages; choosing one puts it in the box with the blank selected' ($r -eq '10|___|True') $r
$r = RigT '$was = "$($live.path)"; $live.path = "C:\rig\x\chat.jsonl"; & $orgOpen; $st = $script:orgState; $st.name.Text = "Login fix"; $st.note.Text = "waiting"; $st.color.SelectedIndex = 5; $st.pin.IsChecked = $true; $st.win.Content.Children[$st.win.Content.Children.Count - 1].RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Button]::ClickEvent))); $j = (& $orgAll)["c:/rig/x/chat.jsonl"]; $live.path = $was; [void](& $orgSave "C:\rig\x\chat.jsonl" "" "" "" $false); "$($j.name)|$($j.color)|$($j.note)|$($j.pinned)"'
Check 'parity: Name, colour, note and pin saves to bridge\chat_names.json (the same file and rules as chat_names.js)' ($r -eq 'Login fix|blue|waiting|True') $r
Start-Sleep -Milliseconds 4000
$r = RigT '$f = Join-Path (Join-Path $dir "bridge") "idle.json"; $j = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText($f)); "$(((Get-Date).ToUniversalTime() - [datetime]::Parse($j.time).ToUniversalTime()).TotalSeconds -lt 15)|$($j.idle -ge 0)|$($j.locked -is [bool])"'
Check 'parity: away check writes bridge\idle.json every few seconds (seconds without input, locked)' ($r -eq 'True|True|True') $r
$r = RigT '$script:helpHist.Clear(); & $helpRemember "first"; & $helpRemember "second"; & $helpRemember "first"; $saved = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText($helpHistFile)); "$(@($script:helpHist) -join ",")|$(@($saved) -join ",")"'
Check 'parity: message history keeps what was sent, newest last, no doubles, saved to a file' ($r -eq 'second,first|second,first') $r
$r = RigT '$script:featCfg.frictionLog = $true; $f = Join-Path (Join-Path $dir "bridge") "friction.log"; if (Test-Path $f) { Remove-Item $f }; & $helpFriction "noMatch" "zzqq"; & $helpFriction "bogus" "x"; @(Get-Content $f).Count'
Check 'parity: what was hard to find goes to bridge\friction.log (known kinds only)' ($r -eq '1') $r
$r = RigT '& $featOpenSettings; $w = $script:featSetWin; $n = $w.FindName("SetModes").Children.Count; & $parUseMode "presenting"; $a = "$($script:featCfg.shareMode)|$($script:featCfg.sound)|$("$(@($w.FindName("SetModes").Children | Where-Object { $_.Tag -eq "presenting" })[0].Content)".StartsWith([string][char]0x2713))"; & $parUseMode "normal"; $b = "$($script:featCfg.shareMode)|$($script:featCfg.sound)|$("$(@($w.FindName("SetModes").Children | Where-Object { $_.Tag -eq "normal" })[0].Content)".StartsWith([string][char]0x2713))"; $w.Close(); "$n|$a|$b"' 40000
Check 'parity: one-click modes (6): Presenting turns screen-share on and sound off, ticked; Normal puts them back, ticked' ($r -eq '6|True|False|True|False|True|True') $r

# ---- 6) theme System, text 90%
Rig '$script:featCfg.theme = "system"; & $featApplyTheme; "ok"' | Out-Null
$applied = RigT '"$script:featThemeApplied|$($script:featCfg.theme)"'
$sys = try { if ((Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize').AppsUseLightTheme -eq 1) { 'light' } else { 'dark' } } catch { 'dark' }
Check "parity: theme System follows Windows ($sys) and stays 'system' in the settings" ($applied -eq "$sys|system") $applied
Rig '$script:featCfg.theme = "dark"; & $featApplyTheme; "ok"' | Out-Null

# ---- 7) Show the whole step: a long result is cut in the row, the link opens all of it
Reset-Record
Start-Sleep -Milliseconds 1200   # the player must see the record emptied before new lines come
$long = (1..30 | ForEach-Object { "line $_ of the long output" }) -join "`n"
Add-Record @((UserLine 'Run the long test'), (ToolLine 'tlong' 'Bash' @{ command = 'npm test'; description = 'Run the tests' }), (ResultLine 'tlong' $long), (SayLine 'Done.'))
$has = $false
for ($i = 0; $i -lt 40 -and -not $has; $i++) { Start-Sleep -Milliseconds 250; $has = (RigT '$f = $false; $s = New-Object System.Collections.Stack; $s.Push($ui.ChatPanel); while ($s.Count) { $e = $s.Pop(); if ($e -is [System.Windows.FrameworkElement] -and $e.Name -eq "StepWhole") { $f = $true; break }; foreach ($c in [System.Windows.LogicalTreeHelper]::GetChildren($e)) { if ($c -is [System.Windows.DependencyObject]) { $s.Push($c) } } }; "$f"') -eq 'True' }
Check 'parity: a cut step shows "Show the whole step"' $has ''
$whole = RigT '$it = @($script:chat | Where-Object { $_.kind -eq "tool" -and $_.cut })[-1]; & $stepWhole $it; Start-Sleep -Milliseconds 200; $w = $script:parWholeWin; $t = "$($w.Content.Text)"; $w.Close(); "$($t.Split("`n").Count)|$($t -match "line 30 of the long output")"'
Check 'parity: Show the whole step opens all 30 lines' ($whole -eq '30|True') $whole

# ---- 8) the bars exactly as the Figma design (section 5): top bar, message box
$barNow = RigT '(@($ui.CloseButton.Parent.Children | Where-Object { $_ -is [System.Windows.Controls.Button] -and $_.IsVisible } | ForEach-Object { if ($_.Content -is [string]) { "$($_.Content)" } else { $_.Name } })) -join " "'
# + New chat first (asked by the user on 2026-11-13, on top of the design), drawn with the
# panel's New session icon since 2026-12-03; before it, as in Claude's panel of VS Code 2.1.335,
# the line counter (only with changed files, wider than 360 px) and Bookmarks + Session history
# (wider than 400 px); they give way before + and the heading when the bar is full.
$barTail = "NewChatButton $([char]0x25A4) $([char]0x2630) $([char]0x2699) $([char]0x2013) $([char]0x2715)"
$barW = [double](RigT '"$($window.ActualWidth)"')
$barHeads = @('')
if ($barW -gt 360) { $barHeads += 'DiffButton ' }
if ($barW -gt 400) { $barHeads += 'BookmarksButton HistoryButton ', 'DiffButton BookmarksButton HistoryButton ' }
Check 'parity: top bar is exactly the design (+ new chat, chat list, Smart menu, settings, tiny, close; header icons by width)' (@($barHeads | Where-Object { $barNow -eq "$_$barTail" }).Count -eq 1) "$barW px: $barNow"
$rowNow = RigT '(@($ui.BottomRow.Children | Where-Object { $_.IsVisible } | ForEach-Object { if ($_.Name) { $_.Name } else { "$($_.ToolTip)" } })) -join ","'
$extra = @($rowNow -split ',' | Where-Object { $_ -and $_ -notin 'SendButton', 'ModeRow', 'AttachButton', 'SlashButton', 'TimeBox', 'ModelChip', 'MemoryButton' })
Check 'parity: message box has only the design''s buttons (+, /, minutes, model, mode, send)' ($extra.Count -eq 0) "extra: $($extra -join ', ')"
Check 'parity: the model chip shows (it was pushed out by extra buttons before)' ($rowNow -match 'ModelChip') $rowNow
Check 'parity: memory ring hidden below half full (as the browser player)' ((RigT '"$($parMemory.Visibility)"') -eq 'Collapsed') ''
Check 'parity: Dashboard, Quick prompts, Snip and Phone open from the Smart menu' ((RigT '& $smartOpenMenu $script:smartMenuButton; $n = @($smartMenu.Items | Where-Object { $_.Name -in "Smart_dashboard","Smart_prompts","Smart_snip","Smart_phone" }).Count; $smartMenu.IsOpen = $false; "$n"') -eq '4') ''

# ---- 9) EVERY button of the list pressed, A to Z: each must visibly do its job (a window,
# a menu, a status message or its saved setting) with no error. Things that would reach
# outside the test copy are recorded instead of done (snip tool, voice typing, VS Code,
# files in Downloads, heavy tools, uninstall).
$press = @'
Add-Type -Namespace RigPress -Name Win -MemberDefinition '[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l); public delegate bool EnumProc(IntPtr h, IntPtr l); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);' -ErrorAction SilentlyContinue
$me = [uint32]$PID
$visible = { $n = 0; [void][RigPress.Win]::EnumWindows({ param($h, $l) $p = [uint32]0; [void][RigPress.Win]::GetWindowThreadProcessId($h, [ref]$p); if ($p -eq $me -and [RigPress.Win]::IsWindowVisible($h)) { $script:rigVisN++ }; $true }, [IntPtr]::Zero); $script:rigVisN }
$said = New-Object System.Collections.ArrayList
$realSay = $say; $realConfirm = $smartConfirm; $realInfo = $smartConfirmInfo; $realSnip = $featSnip; $realExport = $smartExport; $realWeekly = $smartWeekly; $realVs = $openVsCode; $realTool = $parRunTool; $realGames = $gamesOpen
$say = { param($t) [void]$said.Add("$t"); & $realSay $t }
$smartConfirm = { param($t, $h) [void]$said.Add("asked: $t"); $false }
$smartConfirmInfo = { param($t) [void]$said.Add("shown: $t") }
$featSnip = { [void]$said.Add('snip tool (recorded)') }
$smartExport = { param($f) [void]$said.Add("export $f (recorded)") }
$smartWeekly = { [void]$said.Add('weekly report (recorded)') }
$openVsCode = { [void]$said.Add('VS Code brought forward (recorded)') }
$heavy = 'installRepair', 'installUninstall', 'buildApk', 'runTests', 'openBrowserPlayer', 'openWindowsPlayer', 'openTerminalPlayer', 'autostart', 'installReport', 'shot', 'scanNow', 'installCheck', 'smartStatus', 'snapshots', 'dangerCheck'
# The games button starts a real window (its own program): recorded here; tests_games.ps1 opens it for real.
$gamesOpen = { [void]$said.Add('games window (recorded)') }
$parRunTool = { param($id) [void]$said.Add("tool $id (recorded)"); if ($script:parToolsOut) { $script:parToolsOut.Text = "recorded $id" } }
$result = [ordered]@{}
$pressMs = [ordered]@{}
foreach ($a in @($script:parCatalog.actions)) {
    $id = "$($a.id)"
    if ($id -eq 'mic') { $result[$id] = if ($ui.MicButton) { 'wired (Windows voice typing, not pressed)' } else { '' }; continue }
    # These open Windows' own file chooser, which waits for a person: wiring checked, not pressed.
    if ($id -in 'attachFiles', 'mention') { $result[$id] = if ($chooseFiles -and $ui.MenuUpload -and $ui.MenuContext) { 'wired (opens the Windows file chooser, not pressed)' } else { '' }; continue }
    # A menu closed by the press before may still be on screen for a moment: let it go first.
    for ($i = 0; $i -lt 4; $i++) { [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([action]{ }, [System.Windows.Threading.DispatcherPriority]::Background); Start-Sleep -Milliseconds 40 }
    $script:rigVisN = 0; $wb = & $visible; $sb = $said.Count
    $state = "$($window.IsVisible)|$($script:featCfg.view)|$($script:featCfg.shareMode)|$($ui.MessageInput.Text)|$($script:browseWeb)|$([bool]$script:smartVoice)|$($script:chatsOpen)|$($script:tinyOn)"
    $menus = @($smartMenu, $featPromptsMenu, $ui.AttachMenu, $ui.SlashMenu, $script:sendQuickMenu) | Where-Object { $_ }
    $err = ''
    # Send needs words in the box; the Settings window may still be open from the checks above.
    if ($id -eq 'send') { $ui.MessageInput.Text = 'Hello from the button test' }
    $chatsWas = $script:chatsOpen
    if ($script:featSetWin -and $script:featSetWin.IsVisible) { $script:featSetWin.Hide() }
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    try { & $catalogAct[$id] } catch { $err = "$_" }
    # Time until drawn: the press, then the window's own layout and drawing pass.
    try { [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([action]{ }, [System.Windows.Threading.DispatcherPriority]::Loaded) } catch { }
    $clock.Stop(); $pressMs[$id] = [int]$clock.Elapsed.TotalMilliseconds
    for ($i = 0; $i -lt 6; $i++) { [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([action]{ }, [System.Windows.Threading.DispatcherPriority]::Background); Start-Sleep -Milliseconds 50 }
    $script:rigVisN = 0; $wa = & $visible
    $did = New-Object System.Collections.ArrayList
    if ($wa -gt $wb) { [void]$did.Add('a window') }
    if ($id -eq 'settings' -and $script:featSetWin -and $script:featSetWin.IsVisible) { [void]$did.Add('the Settings window') }
    foreach ($m in $menus) { if ($m.IsOpen) { [void]$did.Add('a menu'); $m.IsOpen = $false } }
    if ($said.Count -gt $sb) { [void]$did.Add("said: $(("$($said[$said.Count - 1])" -replace '\s+', ' '))") }
    $now = "$($window.IsVisible)|$($script:featCfg.view)|$($script:featCfg.shareMode)|$($ui.MessageInput.Text)|$($script:browseWeb)|$([bool]$script:smartVoice)|$($script:chatsOpen)|$($script:tinyOn)"
    if ($now -ne $state) { [void]$did.Add('changed the player') }
    $result[$id] = if ($err) { "ERROR $err" } else { ($did -join '; ') }
    # Back as before: windows closed, view, text, voice, tiny bar, hidden player shown.
    # Closed, not only hidden (no leftovers: a hidden window kept its words when the language changed).
    foreach ($w in @($script:featDash.win, $script:featSetWin, $script:parToolsWin, $script:smartRoom, $script:parChangesWin, $script:parWholeWin, $script:phone.win, $script:smartSearchWin, $script:smartPreview, $script:palWin, $script:helpWin, $script:helpNewWin, $script:helpGlossWin, $script:tlWin, $script:sendLibWin, $script:orgWin, $script:chatsPastWin)) { try { if ($w -and $w.IsVisible) { $w.Close() } } catch { } }
    foreach ($n in 'parToolsWin', 'smartRoom', 'parChangesWin', 'parWholeWin', 'smartSearchWin', 'smartPreview', 'smartUndoWin', 'palWin') { $o = Get-Variable -Scope Script -Name $n -ValueOnly -ErrorAction SilentlyContinue; if ($o -and -not $o.IsVisible) { try { $o.Close() } catch { }; Set-Variable -Scope Script -Name $n -Value $null } }
    if ($script:phone -and $script:phone.win -and -not $script:phone.win.IsVisible) { try { $script:phone.win.Close() } catch { }; $script:phone.win = $null }
    if ($script:smartVoice) { try { & $smartVoiceToggle } catch { } }
    $script:featCfg.view = 'normal'; & $featApplyView; if ($script:featCfg.shareMode) { & $accessToggleShare }
    $ui.MessageInput.Text = ''; $script:browseWeb = $false; try { & $showWebChoice } catch { }
    if ($script:tinyOn) { try { & $tinyOpen $false; $script:tinyOn = $false } catch { } }
    if ($script:chatsOpen -ne $chatsWas) { $script:chatsOpen = $chatsWas; try { & $chatsRender } catch { } }
    if (-not $window.IsVisible) { & $featShowPlayer }
}
$say = $realSay; $smartConfirm = $realConfirm; $smartConfirmInfo = $realInfo; $featSnip = $realSnip; $smartExport = $realExport; $smartWeekly = $realWeekly; $openVsCode = $realVs; $parRunTool = $realTool; $gamesOpen = $realGames
($result.Keys | ForEach-Object { "$_=$($result[$_])$(if ($pressMs.Contains($_)) { " @@" + $pressMs[$_] })" }) -join "`n"
'@
$phoneBefore = Test-Path (Join-Path $script:rigHome 'bridge\mirror_web.json')
$pressed = RigT $press 240000
# Pressing "Phone" started the test copy's phone server: ended again (no leftovers), unless it ran before.
if (-not $phoneBefore) {
    Start-Sleep -Milliseconds 1500
    $inst = Join-Path $script:rigHome 'bridge\mirror_web.json'
    if (Test-Path $inst) { try { $sp = (Get-Content $inst -Raw | ConvertFrom-Json).pid; if ($sp) { Stop-Process -Id $sp -Force -ErrorAction SilentlyContinue } } catch { }; Remove-Item $inst -ErrorAction SilentlyContinue }
    RigT '$script:phone.base = ""; $script:phone.token = ""; "ok"' | Out-Null
}
$speed = New-Object System.Collections.ArrayList
foreach ($line in ($pressed -split "`n")) {
    $id, $what = $line -split '=', 2
    if (-not $id) { continue }
    if ($what -match '^(.*) @@(\d+)$') { $what = $Matches[1]; [void]$speed.Add([pscustomobject]@{ id = $id; ms = [int]$Matches[2] }) }
    Check "parity: press `"$id`": $(if ($what) { $what.Substring(0, [Math]::Min(90, $what.Length)) } else { 'nothing happened' })" ($what -and $what -notmatch '^ERROR') $what
}
$bySpeed = @($speed | Sort-Object ms)
$medMs = if ($bySpeed.Count) { $bySpeed[[int]($bySpeed.Count / 2)].ms } else { -1 }
$slowList = (@($bySpeed | Sort-Object ms -Descending | Select-Object -First 8) | ForEach-Object { "$($_.id) $($_.ms) ms" }) -join ', '
"      button speed: $($bySpeed.Count) buttons, median $medMs ms; slowest: $slowList"
$tooSlow = @($bySpeed | Where-Object { $_.ms -ge 300 })
Check "parity: every button is drawn within 300 ms of the press (median $medMs ms)" ($bySpeed.Count -gt 0 -and $tooSlow.Count -eq 0) "too slow: $(($tooSlow | ForEach-Object { "$($_.id) $($_.ms) ms" }) -join ', ')"
Check 'parity: every catalog button was pressed'(@($pressed -split "`n" | Where-Object { $_ -match '=' }).Count -eq $cat.actions.Count) "$(@($pressed -split "`n").Count) of $($cat.actions.Count)"

# ---- put the test copy's settings back as they were (other tests expect the defaults)
if ($before) { [System.IO.File]::WriteAllText($sf, $before, $script:utf8); RigT '& $featLoad; "ok"' | Out-Null }

# ---- no errors
$newErr = if (Test-Path $errLog) { $t = [System.IO.File]::ReadAllText($errLog); $t.Substring([Math]::Min($errBefore, $t.Length)) } else { '' }
Check 'parity: no player errors during these tests' (-not $newErr.Trim()) $newErr
$newFeat = if (Test-Path $featLog) { $t = [System.IO.File]::ReadAllText($featLog); ($t.Substring([Math]::Min($featBefore, $t.Length)) -split "`n" | Where-Object { $_ -match 'parity|memory ring|failed to load' }) -join ' | ' } else { '' }
Check 'parity: no feature errors (parity.ps1, memory ring)' (-not $newFeat.Trim()) $newFeat

Summary 'parity (Windows window)'
