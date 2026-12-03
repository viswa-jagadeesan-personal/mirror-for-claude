# Tests of the weekly usage bar (usage.ps1) and the minimized chat list
# (chats.ps1) on the TEST copy of the player. Made-up numbers only: the test
# copy's limits.js never asks Claude's servers (build.ps1).
#   -Shots <folder>   also save pictures of each state there
param([switch]$ShowPass, [string]$Shots = '')
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
$errBefore = if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 }
$featLog = Join-Path $script:rigHome 'features.log'
$featBefore = if (Test-Path $featLog) { (Get-Item $featLog).Length } else { 0 }
$limitsFile = Join-Path $script:rigHome 'bridge\limits.json'
if ($Shots) { New-Item -ItemType Directory -Force $Shots | Out-Null }
function Shot($name) { if ($Shots) { Start-Sleep -Milliseconds 350; & (Join-Path $PSScriptRoot 'shot.ps1') -Out (Join-Path $Shots "$name.png") | Out-Null } }
function Limits($used, [double]$hoursAgo = 0, [string]$resets = '', $five = $null) {
    $o = @{ time = (Get-Date).ToUniversalTime().AddHours(-$hoursAgo).ToString('o'); seven_day = $null; five_hour = $null }
    if ($null -ne $used) { $o.seven_day = @{ used = $used; resets_at = $(if ($resets) { $resets } else { (Get-Date).ToUniversalTime().AddDays(2).ToString('o') }) } }
    if ($null -ne $five) { $o.five_hour = @{ used = $five; resets_at = (Get-Date).ToUniversalTime().AddHours(3).ToString('o') } }
    [System.IO.File]::WriteAllText("$limitsFile.tmp", (J $o), $script:utf8)
    Move-Item -Force "$limitsFile.tmp" $limitsFile
}
function State { RigJson '[pscustomobject]@{ vis = "$($usageStrip.Visibility)"; pct = $usagePct.Text; track = $usageTrack.ActualWidth; fill = $usageFill.ActualWidth; tip = "$($usageStrip.ToolTip)"; top = $usageStrip.TranslatePoint((New-Object System.Windows.Point 0, 0), $window).Y; barBottom = $usageTop.TranslatePoint((New-Object System.Windows.Point 0, $usageTop.ActualHeight), $window).Y; label = "$($usageLabel.Foreground)"; pctColor = "$($usagePct.Foreground)"; trackColor = "$($usageTrack.Background)"; fillColor = "$($usageFill.Background)"; winW = $window.ActualWidth } | ConvertTo-Json -Compress' }
function Apply { Rig '& $usageApply; $window.UpdateLayout(); "ok"' | Out-Null }

# ---------------------------------------------------------------- shows the numbers
Rig '$script:featCfg.usageBar = $true; $script:featCfg.chatsFolded = $false; $script:featCfg.chatList = "always"; $script:featCfg.theme = "dark"; & $featApplyTheme; "ok"' | Out-Null
Limits 93 0 '' 12
Apply
$s = State
Check 'usage: the bar shows when there are numbers' ($s.vis -eq 'Visible') $s.vis
Check 'usage: the percent reads 93%' ($s.pct -eq '93%') $s.pct
Check 'usage: 93% fills 93% of the track' ([Math]::Abs($s.fill - [Math]::Round($s.track * 0.93)) -le 1) "fill $($s.fill) of $($s.track)"
Check 'usage: it sits right under the top bar (2 px gap as in Figma)' ([Math]::Abs($s.top - $s.barBottom - 2) -le 0.5) "strip top $($s.top), bar bottom $($s.barBottom)"
Check 'usage: 12 px from each side (track = window - 24 - 2 edge)' ([Math]::Abs($s.track - ($s.winW - 26)) -le 1) "track $($s.track), window $($s.winW)"
Check 'usage: dark colours as in Figma (label #9A9A9A, % #CCCCCC, track #3C3C3D, fill #D97758)' ($s.label -eq '#FF9A9A9A' -and $s.pctColor -eq '#FFCCCCCC' -and $s.trackColor -eq '#FF3C3C3D' -and $s.fillColor -eq '#FFD97758') "$($s.label) $($s.pctColor) $($s.trackColor) $($s.fillColor)"
Check 'usage: the tooltip says used, left, reset and the 5-hour window' ($s.tip -match '93% used, 7% left' -and $s.tip -match 'Resets' -and $s.tip -match '5-hour window: 12% used') $s.tip
Shot 'usage_dark_93'

# ---------------------------------------------------------------- fills from the left, any level
foreach ($p in 1, 8, 50, 100, 0) {
    Limits $p; Apply; $s = State
    $want = if ($p -eq 0) { 0 } else { [Math]::Max(3, [Math]::Round($s.track * $p / 100)) }
    Check "usage: $p% fills $want px of $($s.track)" ([Math]::Abs($s.fill - $want) -le 1 -and $s.pct -eq "$p%") "fill $($s.fill), text $($s.pct)"
    if ($p -in 1, 50, 100) { Shot "usage_dark_$p" }
}
# The fill follows the window's width.
Limits 50; Apply
$w0 = (State).winW
Rig '$window.Width = $window.ActualWidth + 80; $window.UpdateLayout(); "ok"' | Out-Null
Start-Sleep -Milliseconds 300
$s = State
Check 'usage: a wider window keeps 50% at the middle' ([Math]::Abs($s.fill - [Math]::Round($s.track / 2)) -le 1) "fill $($s.fill) of $($s.track)"
Rig ('$window.Width = ' + $w0 + '; $window.UpdateLayout(); "ok"') | Out-Null

# ---------------------------------------------------------------- nothing to show = no bar
Limits 93 7; Apply
Check 'usage: numbers older than 6 hours are not shown' ((State).vis -eq 'Collapsed') ''
Limits 93 0 ((Get-Date).ToUniversalTime().AddMinutes(-1).ToString('o')); Apply
Check 'usage: a limit that has reset is not shown with old numbers' ((State).vis -eq 'Collapsed') ''
Limits $null; Apply
Check 'usage: no weekly limit (API key) = no bar' ((State).vis -eq 'Collapsed') ''
[System.IO.File]::WriteAllText($limitsFile, '{broken', $script:utf8); Apply
Check 'usage: a damaged file = no bar, no error box' ((State).vis -eq 'Collapsed') ''
Remove-Item $limitsFile -ErrorAction SilentlyContinue; Apply
Check 'usage: no file = no bar' ((State).vis -eq 'Collapsed') ''
Limits 93; Apply
Rig '$script:featCfg.usageBar = $false; & $usageApply; "ok"' | Out-Null
Check 'usage: the setting turns it off' ((State).vis -eq 'Collapsed') ''
Rig '$script:featCfg.usageBar = $true; & $usageApply; "ok"' | Out-Null
Check 'usage: and on again' ((State).vis -eq 'Visible') ''
# The timer picks a new file up by itself (no call from the test).
Limits 64
Start-Sleep -Milliseconds 3600
Check 'usage: a new file is shown within 3.5 s by itself' ((State).pct -eq '64%') (State).pct
Limits 93; Apply

# ---------------------------------------------------------------- themes
foreach ($t in 'light', 'contrast') {
    Rig ('$script:featCfg.theme = "' + $t + '"; & $featApplyTheme; $window.UpdateLayout(); "ok"') | Out-Null
    $s = State
    $want = @{ light = @('#FF5F5F5F', '#FF1F1F1F', '#FFDDDDDD', '#FFD97758'); contrast = @('#FFE0E0E0', '#FFFFFFFF', '#FF6F6F6F', '#FFF38518') }[$t]
    Check "usage: $t theme colours (label, %, track, fill)" ($s.label -eq $want[0] -and $s.pctColor -eq $want[1] -and $s.trackColor -eq $want[2] -and $s.fillColor -eq $want[3]) "$($s.label) $($s.pctColor) $($s.trackColor) $($s.fillColor)"
    Shot "usage_$t"
}
Rig '$script:featCfg.theme = "dark"; & $featApplyTheme; "ok"' | Out-Null
$s = State
Check 'usage: back to dark puts the dark colours back' ($s.trackColor -eq '#FF3C3C3D' -and $s.fillColor -eq '#FFD97758' -and $s.label -eq '#FF9A9A9A') "$($s.trackColor) $($s.fillColor)"

# ---------------------------------------------------------------- minimize the chats
$chatInfo = 'function F { $a = $null; foreach ($c in $chatsStack.Children) { if ($c -is [System.Windows.Controls.DockPanel]) { foreach ($b in $c.Children) { if ($b -is [System.Windows.Controls.Border] -and $b.Child -is [System.Windows.Shapes.Path]) { $a = $b } } } }; $a }; $f = F; [pscustomobject]@{ rows = $chatsStack.Children.Count; box = "$($chatsBox.Visibility)"; arrow = [bool]$f; tip = "$($f.ToolTip)"; data = "$($f.Child.Data)"; saved = [bool]$script:featCfg.chatsFolded } | ConvertTo-Json -Compress'
# Made-up chats in the test copy's own sessions.json (its scanner only
# rewrites the file when what it finds changes).
$sessionsFile = Join-Path $script:rigHome 'bridge\sessions.json'
$sessionsBefore = if (Test-Path $sessionsFile) { [System.IO.File]::ReadAllText($sessionsFile) } else { $null }
$fakeList = @(1..3 | ForEach-Object { @{ path = "C:\demo\c$_.jsonl"; id = "c$_"; title = "Made-up chat $_"; project = 'demo'; cwd = 'C:\demo'; state = @('working', 'done', 'waiting')[$_ - 1]; tag = @('Processing', 'Done', 'Waiting')[$_ - 1]; activity = "Doing step $_"; rank = $_; changed = (Get-Date).ToUniversalTime().ToString('o') } })
[System.IO.File]::WriteAllText((Join-Path $script:rigHome 'bridge\sessions.json'), (J @{ time = (Get-Date).ToUniversalTime().ToString('o'); chats = $fakeList }), $script:utf8)
Rig '[void](& $chatsRead); & $chatsRender; "ok"' | Out-Null
$c = RigJson $chatInfo
Check 'chats: the list has a minimize arrow next to All' ($c.arrow -and $c.tip -eq 'Minimize the chats') "$($c.arrow) $($c.tip)"
$rowsOpen = $c.rows
Shot 'chats_open'
# A real click on the arrow (raised as the mouse would).
Rig 'function F { foreach ($c in $chatsStack.Children) { if ($c -is [System.Windows.Controls.DockPanel]) { foreach ($b in $c.Children) { if ($b -is [System.Windows.Controls.Border] -and $b.Child -is [System.Windows.Shapes.Path]) { return $b } } } } }; $b = F; $e = New-Object System.Windows.Input.MouseButtonEventArgs ([System.Windows.Input.Mouse]::PrimaryDevice), 0, ([System.Windows.Input.MouseButton]::Left); $e.RoutedEvent = [System.Windows.UIElement]::MouseLeftButtonUpEvent; $b.RaiseEvent($e); "ok"' | Out-Null
$c = RigJson $chatInfo
Check 'chats: clicking the arrow leaves only the heading' ($c.rows -eq 1 -and $c.box -eq 'Visible') "rows $($c.rows) (were $rowsOpen), box $($c.box)"
Check 'chats: the arrow now points down and says Show' ($c.tip -eq 'Show the chats' -and $c.saved) "$($c.tip) saved=$($c.saved)"
$saved = Get-Content (Join-Path $script:rigHome 'settings.json') -Raw | ConvertFrom-Json
Check 'chats: minimized is saved for the next start' ([bool]$saved.chatsFolded) ''
Shot 'chats_folded'
Rig 'function F { foreach ($c in $chatsStack.Children) { if ($c -is [System.Windows.Controls.DockPanel]) { foreach ($b in $c.Children) { if ($b -is [System.Windows.Controls.Border] -and $b.Child -is [System.Windows.Shapes.Path]) { return $b } } } } }; $b = F; $e = New-Object System.Windows.Input.MouseButtonEventArgs ([System.Windows.Input.Mouse]::PrimaryDevice), 0, ([System.Windows.Input.MouseButton]::Left); $e.RoutedEvent = [System.Windows.UIElement]::MouseLeftButtonUpEvent; $b.RaiseEvent($e); "ok"' | Out-Null
$c = RigJson $chatInfo
Check 'chats: clicking again shows them all again' ($c.rows -eq $rowsOpen -and -not $c.saved) "rows $($c.rows) of $rowsOpen"
# Put the real list back: later tests follow the test copy's real chat (the
# scanner only rewrites the file when what it finds changes, so it would not).
if ($null -ne $sessionsBefore) { [System.IO.File]::WriteAllText($sessionsFile, $sessionsBefore, $script:utf8) } else { Remove-Item $sessionsFile -ErrorAction SilentlyContinue }
Rig '$script:chatsStamp = [datetime]::MinValue; $script:chatsRaw = ""; $script:chatsList = @(); [void](& $chatsRead); & $chatsRender; "ok"' | Out-Null

# ---------------------------------------------------------------- tiny bar
Limits 93; Apply
$t = RigJson '$script:tinyKey = ""; & $tinyRender; $tinyRow.Measure((New-Object System.Windows.Size 2000, 100)); $txt = @($tinyRow.Children | Where-Object { $_ -is [System.Windows.Controls.TextBlock] } | ForEach-Object { $_.Text }); $bars = @($tinyRow.Children | Where-Object { $_ -is [System.Windows.Controls.Border] }); [pscustomobject]@{ text = ($txt -join "|"); bar = $bars.Count; fill = $(if ($bars.Count) { $bars[0].Child.Width } else { 0 }) } | ConvertTo-Json -Compress'
Check 'tiny bar: shows 93% and a small bar filled 22 of 24 px' ($t.text -match '93%' -and $t.bar -eq 1 -and $t.fill -eq 22) "$($t.text) bars $($t.bar) fill $($t.fill)"
Limits $null; Apply
$t = RigJson '& $tinyRender; [pscustomobject]@{ text = (@($tinyRow.Children | Where-Object { $_ -is [System.Windows.Controls.TextBlock] } | ForEach-Object { $_.Text }) -join "|") } | ConvertTo-Json -Compress'
Check 'tiny bar: no numbers = no percent' ($t.text -notmatch '%') $t.text
Limits 93; Apply

# ---------------------------------------------------------------- tray dot
$tray = { RigJson '$script:trayKey = ""; & $trayRender; [pscustomobject]@{ on = [bool]($script:featTray -and $script:featTray.Visible); text = "$($script:featTray.Text)"; items = @($trayMenu.Items | ForEach-Object { "$($_.Text)" }); key = $script:trayKey } | ConvertTo-Json -Compress' }
[System.IO.File]::WriteAllText($sessionsFile, (J @{ time = (Get-Date).ToUniversalTime().ToString('o'); chats = @(@{ path = 'C:\demo\w.jsonl'; id = 'w'; title = 'Working chat'; project = 'demo'; state = 'working'; tag = 'Processing'; activity = 'Run the tests'; rank = 1; changed = (Get-Date).ToUniversalTime().ToString('o') }) }), $script:utf8)
Rig '[void](& $chatsRead); "ok"' | Out-Null
$t = & $tray
Check 'tray: a dot shows, blue while a chat works, the tooltip says so' ($t.on -and $t.key -like 'blue|*' -and $t.text -match '1 working') "$($t.key) / $($t.text)"
[System.IO.File]::WriteAllText($sessionsFile, (J @{ time = (Get-Date).ToUniversalTime().ToString('o'); chats = @(@{ path = 'C:\demo\f.jsonl'; id = 'f'; title = 'Failed chat'; project = 'demo'; state = 'failed'; tag = 'Failed'; activity = 'Usage limit reached'; rank = 0; changed = (Get-Date).ToUniversalTime().ToString('o') }) }), $script:utf8)
Rig '[void](& $chatsRead); "ok"' | Out-Null
$t = & $tray
Check 'tray: red when a chat stopped on an error, with that chat in the right-click menu' ($t.key -like 'red|*' -and $t.text -match '1 needs you' -and ($t.items -join '|') -match 'Failed chat - Usage limit reached') "$($t.key) / $($t.items -join ' | ')"
Rig '$script:featCfg.trayIcon = $false; & $trayRender; "ok"' | Out-Null
$t = & $tray
Check 'tray: the setting hides the dot' (-not $t.on) ''
Rig '$script:featCfg.trayIcon = $true; & $trayRender; "ok"' | Out-Null
$leak = RigJson '$p = [System.Diagnostics.Process]::GetCurrentProcess(); $p.Refresh(); $h0 = $p.HandleCount; for ($i = 0; $i -lt 60; $i++) { $script:trayKey = "x$i"; & $trayRender }; $p.Refresh(); [pscustomobject]@{ before = $h0; after = $p.HandleCount } | ConvertTo-Json -Compress'
Check 'tray: 60 redraws do not leak handles (old icons freed)' (($leak.after - $leak.before) -lt 40) "handles $($leak.before) -> $($leak.after)"
if ($null -ne $sessionsBefore) { [System.IO.File]::WriteAllText($sessionsFile, $sessionsBefore, $script:utf8) } else { Remove-Item $sessionsFile -ErrorAction SilentlyContinue }
Rig '$script:chatsStamp = [datetime]::MinValue; $script:chatsRaw = ""; $script:chatsList = @(); [void](& $chatsRead); & $chatsRender; "ok"' | Out-Null

# ---------------------------------------------------------------- screen-share mode and text size
$a = RigJson '$script:featCfg.shareMode = $false; & $accessToggleShare; $on = [pscustomobject]@{ conv = "$($ui.ClaudeBox.Effect)"; list = "$($chatsBox.Effect)"; title = "$($ui.TitleText.Effect)"; usage = "$($usageStrip.Effect)" }; & $accessToggleShare; [pscustomobject]@{ on = $on; offConv = "$($ui.ClaudeBox.Effect)" } | ConvertTo-Json -Compress -Depth 4'
Check 'screen-share: blurs the conversation, the chat list and the title; the usage bar stays sharp' ($a.on.conv -match 'Blur' -and $a.on.list -match 'Blur' -and $a.on.title -match 'Blur' -and -not $a.on.usage) "$($a.on | ConvertTo-Json -Compress)"
Check 'screen-share: off again removes the blur' (-not $a.offConv) $a.offConv
Shot 'access_normal'
$a = RigJson '& $accessSetScale 1.3; $window.UpdateLayout(); $t = $window.Content.LayoutTransform; $big = [pscustomobject]@{ sx = $t.ScaleX; saved = $script:featCfg.textScale }; & $accessSetScale 1; [pscustomobject]@{ big = $big; back = "$($window.Content.LayoutTransform)" } | ConvertTo-Json -Compress -Depth 4'
Check 'text size: 130% scales the whole window content and is saved' ($a.big.sx -eq 1.3 -and $a.big.saved -eq 1.3) ($a | ConvertTo-Json -Compress)
Check 'text size: back to 100%' ($a.back -match 'Identity|MatrixTransform|^$' ) $a.back
$names = RigJson '& $accessNames; $n = 0; $all = 0; $todo = New-Object System.Collections.Stack; $todo.Push($window); while ($todo.Count) { $el = $todo.Pop(); if ($el -is [System.Windows.Controls.Button] -and $el.IsVisible) { $all++; if ([System.Windows.Automation.AutomationProperties]::GetName($el) -or ($el.Content -is [string] -and "$($el.Content)".Trim().Length -gt 1)) { $n++ } }; if ($el -is [System.Windows.Media.Visual]) { for ($i = 0; $i -lt [System.Windows.Media.VisualTreeHelper]::GetChildrenCount($el); $i++) { $todo.Push([System.Windows.Media.VisualTreeHelper]::GetChild($el, $i)) } } }; [pscustomobject]@{ named = $n; all = $all } | ConvertTo-Json -Compress'
Check 'screen readers: the visible buttons have names' ($names.all -gt 3 -and $names.named -ge ($names.all - 1)) "$($names.named) of $($names.all)"

# ---------------------------------------------------------------- "Mirror for Claude <v> is out" (update.ps1)
# Made-up bridge\update.json; Update runs a stand-in update.js in the test copy (never a real update).
$updFile = Join-Path $script:rigHome 'bridge\update.json'
$updJs = Join-Path $script:rigHome 'update.js'
$rigSettings = Join-Path $script:rigHome 'settings.json'
$settingsBefore = [System.IO.File]::ReadAllText($rigSettings)
function UpdNotice($kind = 'npm', $command = '') { [System.IO.File]::WriteAllText($updFile, (J @{ current = '1.5.1'; latest = '9.9.9'; newer = $true; kind = $kind; how = 'x'; command = $command; at = 1 }), $script:utf8) }
function UpdStandIn($answer, [int]$ms = 700) { [System.IO.File]::WriteAllText($updJs, "setTimeout(() => console.log(JSON.stringify($answer)), $ms);`n", $script:utf8) }
function UpdState { RigJson '$script:updStamps = ""; & $updApply; $window.UpdateLayout(); [pscustomobject]@{ vis = "$($updStrip.Visibility)"; text = $updLabel.Text; btn = $(if ($updBtn.IsVisible) { "$($updBtn.Content)" } else { "" }); x = $updX.IsVisible; top = $updStrip.TranslatePoint((New-Object System.Windows.Point 0, 0), $window).Y; bottom = $updStrip.TranslatePoint((New-Object System.Windows.Point 0, $updStrip.ActualHeight), $window).Y; barBottom = $usageTop.TranslatePoint((New-Object System.Windows.Point 0, $usageTop.ActualHeight), $window).Y; usageTop = $usageStrip.TranslatePoint((New-Object System.Windows.Point 0, 0), $window).Y; labelColor = "$($updLabel.Foreground)"; btnColor = "$($updBtn.Foreground)"; h = $updStrip.ActualHeight; state = $script:updState; btnW = $updBtn.ActualWidth; btnNeed = $(if ($updBtn.IsVisible) { $f = New-Object System.Windows.Media.FormattedText ("$($updBtn.Content)", [Globalization.CultureInfo]::CurrentCulture, "LeftToRight", (New-Object System.Windows.Media.Typeface $updBtn.FontFamily), $updBtn.FontSize, [System.Windows.Media.Brushes]::Black); $f.Width } else { 0 }) } | ConvertTo-Json -Compress' }
Rig '$script:featCfg.theme = "dark"; & $featApplyTheme; $script:updState = ""; "ok"' | Out-Null
Limits 40 0 '' 12; Apply
UpdNotice
$u = UpdState
Check 'update line: shows "Mirror for Claude 9.9.9 is out" with Update and x' ($u.vis -eq 'Visible' -and $u.text -eq 'Mirror for Claude 9.9.9 is out' -and $u.btn -eq 'Update' -and $u.x) ($u | ConvertTo-Json -Compress)
Check 'update line: right under the top bar, above the weekly usage bar' ($u.top -ge $u.barBottom - 0.5 -and $u.top - $u.barBottom -le 3 -and $u.usageTop -ge $u.bottom - 0.5) "top $($u.top) bar $($u.barBottom) bottom $($u.bottom) usage $($u.usageTop)"
Check 'update line: slim (one line of small text)' ($u.h -le 26) "height $($u.h)"
Check 'update line: the Update word is not cut off' ($u.btnW -ge $u.btnNeed) "button $($u.btnW) px, word $($u.btnNeed) px"
Check 'update line: dark colours (label #9A9A9A as the usage label, link blue)' ($u.labelColor -eq '#FF9A9A9A' -and $u.btnColor -eq '#FF3795FF') "$($u.labelColor) $($u.btnColor)"
Shot 'update_dark'
Rig '$script:featCfg.theme = "light"; & $featApplyTheme; "ok"' | Out-Null
$u = UpdState
Check 'update line: light theme swaps its colours' ($u.labelColor -eq '#FF5F5F5F' -and $u.btnColor -eq '#FF0B6BB5') "$($u.labelColor) $($u.btnColor)"
Shot 'update_light'
Rig '$script:featCfg.theme = "dark"; & $featApplyTheme; "ok"' | Out-Null
# x: hidden until the next version (settings.json updateDismissed, other settings kept)
Rig '& $parClick $updX; "ok"' | Out-Null
$u = UpdState
$saved = [System.IO.File]::ReadAllText($rigSettings) | ConvertFrom-Json
Check 'update line: x hides it and remembers the version' ($u.vis -eq 'Collapsed' -and "$($saved.updateDismissed)" -eq '9.9.9' -and $saved.hotkeys -eq $false) "vis $($u.vis) saved $($saved.updateDismissed)"
[System.IO.File]::WriteAllText($updFile, (J @{ current = '1.5.1'; latest = '9.9.10'; newer = $true; kind = 'npm'; how = 'x'; command = ''; at = 2 }), $script:utf8)
$u = UpdState
Check 'update line: the next version shows again' ($u.vis -eq 'Visible' -and $u.text -match '9\.9\.10') $u.text
[System.IO.File]::WriteAllText($rigSettings, $settingsBefore, $script:utf8)
# Plugin copy: Update only shows the command to type
UpdNotice 'plugin' '/plugin marketplace update mirror-for-claude'
[void](UpdState)
Rig '& $parClick $updBtn; "ok"' | Out-Null
$u = UpdState
Check 'update line: a plugin copy shows the Claude Code command, runs nothing' ($u.text -eq 'Type this in Claude Code: /plugin marketplace update mirror-for-claude' -and -not $u.btn -and $u.state -eq 'cmd') ($u | ConvertTo-Json -Compress)
Rig '& $parClick $updX; "ok"' | Out-Null
[System.IO.File]::WriteAllText($rigSettings, $settingsBefore, $script:utf8)
# Update (stand-in update.js): Updating... then Updated to <v> + Restart; Restart is recorded, not done
UpdNotice
UpdStandIn '{ ok: true, kind: "npm", words: "Updated.", version: "9.9.9" }'
[void](UpdState)
Rig '$script:updRestarted = 0; $script:updRestart = { $script:updRestarted++ }; & $parClick $updBtn; "ok"' | Out-Null
$u = UpdState
Check 'update line: Update shows "Updating..." at once (no x, no button) and the window stays usable' ($u.text -eq 'Updating...' -and -not $u.btn -and -not $u.x) ($u | ConvertTo-Json -Compress)
$done = Wait-Rig '$script:updState -eq "done"' 15000
$u = UpdState
Check 'update line: done -> "Updated to 9.9.9. Restart the player to use it." with Restart' ($done -and $u.text -eq 'Updated to 9.9.9. Restart the player to use it.' -and $u.btn -eq 'Restart') ($u | ConvertTo-Json -Compress)
Check 'update line: the Restart word is not cut off' ($u.btnW -ge $u.btnNeed) "button $($u.btnW) px, word $($u.btnNeed) px"
Shot 'update_done'
Rig '& $parClick $updBtn; "ok"' | Out-Null
$r = RigJson '[pscustomobject]@{ n = $script:updRestarted; state = $script:updState } | ConvertTo-Json -Compress'
Check 'update line: Restart starts the player again (recorded here)' ($r.n -eq 1 -and $r.state -eq 'restarting') ($r | ConvertTo-Json -Compress)
# An error in plain words
Rig '$script:updState = ""; "ok"' | Out-Null
UpdStandIn '{ ok: false, kind: "git", words: "This copy has changes of its own, so it was not updated. Save or undo them, then try again." }' 200
[void](UpdState)
Rig '& $parClick $updBtn; "ok"' | Out-Null
[void](Wait-Rig '$script:updState -eq "error"' 15000)
$u = UpdState
Check 'update line: an error in plain words, red, with x' ($u.state -eq 'error' -and $u.text -match '^This copy has changes of its own' -and $u.labelColor -eq '#FFF48772' -and $u.x) ($u | ConvertTo-Json -Compress)
Rig '& $parClick $updX; "ok"' | Out-Null
$u = UpdState
Check 'update line: x after an error goes back to the line' ($u.state -eq '' -and $u.text -eq 'Mirror for Claude 9.9.9 is out') ($u | ConvertTo-Json -Compress)
# Not shown: nothing newer, or a file about another version than the one on disk
[System.IO.File]::WriteAllText($updFile, (J @{ current = '1.5.1'; latest = '1.5.1'; newer = $false; kind = 'npm'; how = 'x'; command = ''; at = 3 }), $script:utf8)
$u = UpdState
Check 'update line: hidden when nothing newer is out' ($u.vis -eq 'Collapsed') $u.vis
[System.IO.File]::WriteAllText((Join-Path $script:rigHome 'package.json'), '{"version":"1.6.0"}', $script:utf8)
UpdNotice
$u = UpdState
Check 'update line: hidden when the file speaks of another version than the one on disk (updated meanwhile)' ($u.vis -eq 'Collapsed') $u.vis
Remove-Item (Join-Path $script:rigHome 'package.json'), $updFile, $updJs -ErrorAction SilentlyContinue
[System.IO.File]::WriteAllText($rigSettings, $settingsBefore, $script:utf8)
Rig '$script:updState = ""; $script:updStamps = ""; & $updApply; "ok"' | Out-Null

# ---------------------------------------------------------------- no errors
$errAfter = if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 }
Check 'usage: no new errors in mini_player_error.log' ($errAfter -eq $errBefore) $(if ($errAfter -ne $errBefore) { (Get-Content $errLog -Tail 5) -join ' | ' })
$featNew = if (Test-Path $featLog) { $all = [System.IO.File]::ReadAllText($featLog); $all.Substring([Math]::Min($featBefore, $all.Length)) } else { '' }
Check 'usage: no usage or chat problems in features.log' (($featNew -replace '(?m)^.*usage: Invalid object.*$', '') -notmatch 'usage|chat list|chats:') (($featNew -split "`n" | Where-Object { $_ -match 'usage|chat' }) -join ' | ')
Summary 'usage bar'
