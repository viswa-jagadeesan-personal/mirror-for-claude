# Tests of the extras in features.ps1 (alerts, permission box, dashboard,
# settings, views, themes, quick prompts, snip, plugins), on the TEST copy.
# The permission check runs the real permission_hook.js against the test
# copy's own bridge folder, so nothing reaches Claude.
param([switch]$ShowPass)
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
$featLog = Join-Path $script:rigHome 'features.log'
function ErrSize { if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 } }
$errBefore = ErrSize
$bridge = Join-Path $script:rigHome 'bridge'
Add-Type -AssemblyName PresentationFramework

# Loaded, with its buttons in place.
$r = RigJson '@{ loaded = [bool]$featTimer.IsEnabled; bar = $ui.CloseButton.Parent.Children.Count; bottom = $ui.BottomRow.Children.Count; perm = "$($permBox.Parent.GetType().Name)" } | ConvertTo-Json -Compress'
Check 'features are loaded' $r.loaded "$r"
Check 'dashboard and settings buttons in the top bar' ($r.bar -ge 3) "$r"
Check 'permission box sits in the main grid' ($r.perm -eq 'Grid') "$r"

# Record entries: files and tasks are collected for the dashboard.
Reset-Record
[void](Rig '& $featReset; "ok"')
Add-Record @(
    (J @{ type = 'user'; cwd = 'C:\Users\HP\.claude\mini_player'; timestamp = (Stamp); message = @{ role = 'user'; content = 'hello' } }),
    (J @{ type = 'assistant'; timestamp = (Stamp); message = @{ content = @(
                @{ type = 'tool_use'; id = 'f1'; name = 'Read'; input = @{ file_path = 'C:\x\a.txt' } },
                @{ type = 'tool_use'; id = 'f2'; name = 'Edit'; input = @{ file_path = 'C:\x\b.txt'; old_string = 'a'; new_string = 'b' } },
                @{ type = 'tool_use'; id = 'f3'; name = 'TodoWrite'; input = @{ todos = @(@{ content = 'one'; status = 'completed' }, @{ content = 'two'; status = 'in_progress' }) } })
        } }))
$ok = Wait-Rig '$script:featFiles.Count -ge 2 -and $script:featTasks.Count -ge 2' 6000
$r = RigJson '@{ files = @($script:featFiles.Keys); changed = $script:featFiles["C:\x\b.txt"].changed; tasks = $script:featTasks.Count; cwd = $script:featCwd } | ConvertTo-Json -Compress'
Check 'files read and changed are collected' ($ok -and $r.changed -eq 1 -and @($r.files).Count -eq 2) "$r"
Check 'task list is collected' ($r.tasks -eq 2) "$r"
Check 'project folder is known' ($r.cwd -eq 'C:\Users\HP\.claude\mini_player') "$r"

# Permission box, end to end with the real hook.
Remove-Item (Join-Path $bridge 'permission*.json') -ErrorAction SilentlyContinue -Confirm:$false
$hookOut = Join-Path $script:rigWork 'data\perm_hook_out.txt'
Remove-Item $hookOut -ErrorAction SilentlyContinue -Confirm:$false
$call = J @{ session_id = 'rig'; cwd = 'C:\x'; tool_name = 'Bash'; tool_input = @{ command = 'echo hi'; description = 'Say hi in the test' }; permission_suggestions = @(@{ type = 'addRules' }) }
$callFile = Join-Path $script:rigWork 'data\perm_call.json'
[System.IO.File]::WriteAllText($callFile, $call)
$hook = Start-Process cmd.exe -ArgumentList "/c set MINI_PLAYER_BRIDGE=$bridge&& set MINI_PLAYER_SETTINGS=$bridge\no-settings.json&& node `"$(Join-Path $PSScriptRoot '..\..\permission_hook.js')`" < `"$callFile`" > `"$hookOut`"" -WindowStyle Hidden -PassThru
$shown = Wait-Rig '$permBox.Visibility -eq "Visible"' 8000
$r = RigJson '@{ words = "$($permStack.Children[1].Text)"; buttons = $permStack.Children[$permStack.Children.Count - 1].Children.Count } | ConvertTo-Json -Compress'
Check 'permission box shows the request' ($shown -and $r.words -eq 'Say hi in the test') "$r"
Check 'permission box has Allow, Always allow, Deny' ($r.buttons -ge 3) "$r"
[void](Rig '$b = $permStack.Children[$permStack.Children.Count - 1].Children[0]; $b.RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Button]::ClickEvent))); "ok"')
[void]$hook.WaitForExit(8000)
$answer = if (Test-Path $hookOut) { Get-Content $hookOut -Raw } else { '' }
Check 'Allow in the player reaches the hook' ($answer -match '"behavior":"allow"') "hook said: $answer"
$gone = Wait-Rig '$permBox.Visibility -ne "Visible"' 3000
Check 'permission box closes after the answer' $gone 'still visible'
Check 'request file is cleaned up' (-not (Test-Path (Join-Path $bridge 'permission.json'))) 'left behind'

# A request answered elsewhere (the file goes away) leaves the screen.
[System.IO.File]::WriteAllText((Join-Path $bridge 'permission.json'), (J @{ id = 'rig-gone'; tool = 'Write'; words = 'Create x'; input = @{ file_path = 'C:\x\c.txt' }; canAlways = $false }))
$shown = Wait-Rig '$permBox.Visibility -eq "Visible"' 4000
Remove-Item (Join-Path $bridge 'permission.json') -Confirm:$false
$gone = Wait-Rig '$permBox.Visibility -ne "Visible"' 3000
Check 'request answered in VS Code leaves the player' ($shown -and $gone) "shown=$shown gone=$gone"

# Views.
$r = RigJson '$h = $window.Height; $script:featCfg.view = "compact"; & $featApplyView; $c = "$($ui.ClaudeBox.Visibility)"; $script:featCfg.view = "normal"; & $featApplyView; @{ compact = $c; back = "$($ui.ClaudeBox.Visibility)"; same = ($window.Height -eq $h) } | ConvertTo-Json -Compress'
Check 'compact view hides the conversation' ($r.compact -eq 'Collapsed') "$r"
Check 'normal view brings it back at the old height' ($r.back -eq 'Visible' -and $r.same) "$r"

# Themes.
$r = RigJson '$root = $window.Content; $script:featCfg.theme = "light"; & $featApplyTheme; $l = "$($root.Background.Color)"; $script:featCfg.theme = "dark"; & $featApplyTheme; @{ light = $l; dark = "$($root.Background.Color)" } | ConvertTo-Json -Compress'
Check 'light theme repaints the window' ($r.light -eq '#FFF3F3F3') "$r"
Check 'dark theme puts the old colours back' ($r.dark -eq '#FF252526') "$r"

# Quick prompts.
$r = Rig '$ui.MessageInput.Text = ""; & $featUsePrompt "Run the tests"; $t = $ui.MessageInput.Text; $ui.MessageInput.Text = ""; & $say ""; $t'
Check 'quick prompt goes into the message box' ($r.Trim() -eq 'Run the tests') "got: $r"
$r = Rig '& $featOpenPrompts $ui.MessageInput; $n = $featPromptsMenu.Items.Count; $featPromptsMenu.IsOpen = $false; $n'
Check 'quick prompt menu lists the prompts' ([int]$r.Trim() -ge 3) "items: $r"

# Snip starts Windows' own snipping (the test copy only notes it).
$r = Rig '$script:keyLog.Clear(); & $featSnip; $l = ($script:keyLog -join ";"); $script:featSnipUntil = $null; & $say ""; $l'
Check 'snip opens the screen snipping tool' ($r -match 'launch\|ms-screenclip:') "got: $r"

# Plugins and the finished alert.
$r = Rig '$script:plugHits = 0; [void]$featPlugins.done.Add({ param($t, $x) $script:plugHits++ }); & $featTick "done"; $featPlugins.done.Clear(); $script:plugHits'
Check 'finished alert runs plugins' ($r.Trim() -eq '1') "hits: $r"

# Dashboard: opens, shows files, git and usage.
[void](Rig '$env:MINI_PLAYER_PROJECTS = (Join-Path (Split-Path $dir) "projects"); $env:MINI_PLAYER_USAGE_CACHE = (Join-Path $dir "usage_cache.json"); "ok"')
[void](Rig 'if ($script:featDash) { $script:featDash.win.Hide() }; & $featOpenDash; "ok"')
[void](Wait-Rig '$script:featDash.win.IsVisible' 3000)
$r = RigJson '$script:featDashTab = "files"; & $featRenderDash; @{ open = $script:featDash.win.IsVisible; rows = $script:featDash.body.Children.Count } | ConvertTo-Json -Compress'
Check 'dashboard opens with the files' ($r.open -and $r.rows -ge 3) "$r"
[void](Rig '$script:featDashTab = "project"; $script:featDashDirty = $true; "ok"')
$ok = Wait-Rig '$script:featGit -and $script:featGitFor -eq $script:featCwd' 15000
$r = RigJson '& $featRenderDash; @{ inside = $script:featGit.inside; branch = "$($script:featGit.branch)"; rows = $script:featDash.body.Children.Count } | ConvertTo-Json -Compress'
Check 'project tab reads git' ($ok -and $r.inside -and $r.branch) "$r"
[void](Rig '$script:featDashTab = "usage"; $script:featUsageAt = [datetime]::MinValue; $script:featDashDirty = $true; "ok"')
$ok = Wait-Rig '$script:featUsage -ne $null' 30000
$r = RigJson '& $featRenderDash; @{ rows = $script:featDash.body.Children.Count; today = "$($script:featUsage.today)" } | ConvertTo-Json -Compress'
Check 'usage tab counts tokens' ($ok -and $r.today -and $r.rows -ge 5) "$r"
[void](Rig '$script:featDash.win.Hide(); "ok"')

# Settings window opens and saves.
$r = Rig '& $featOpenSettings; $w = $script:featSetWin; $w.FindName("Prompts").Text = "a`r`nb"; $w.FindName("Save").RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Button]::ClickEvent))); "$(@($script:featCfg.prompts) -join "|")|$($w.IsVisible)"'
Check 'settings save the prompts and close' ($r.Trim() -eq 'a|b|False') "got: $r"
$saved = Get-Content (Join-Path $script:rigHome 'settings.json') -Raw | ConvertFrom-Json
Check 'settings are written to settings.json' (@($saved.prompts).Count -eq 2 -and $saved.hotkeys -eq $false) "$($saved | ConvertTo-Json -Compress)"

# Nothing went wrong on the way.
Start-Sleep -Milliseconds 500
$bad = if (Test-Path $featLog) { @(Get-Content $featLog | Where-Object { $_ -notmatch 'features loaded|plugin loaded|chats loaded|chat list: scanner started|tiny bar: on|chat list: brought forward|copy buttons loaded|sent to the window of|smart helpers loaded|task summary: |smart alert: |undo: \{|hands-free loaded|hands: (send |meeting started|meeting ended|question heard|microphone (listening|off)|computer sound (listening|off))|voice: heard ' }) } else { @() }
Check 'features.log has no problems' ($bad.Count -eq 0) ($bad -join ' / ')
# The brand: logo in the top bar (16 px, drawn), as the window's icon, and on any window opened later (settings).
$r = RigJson '$m = $window.FindName("LogoMark"); @{ src = [bool]$m.Source; w = $m.ActualWidth; h = $m.ActualHeight; pw = $(if ($m.Source) { $m.Source.PixelWidth } else { 0 }); icon = [bool]$window.Icon; title = $window.Title } | ConvertTo-Json -Compress'
Check 'brand: logo in the top bar, 16 x 16, from the 64 px picture' ($r.src -and $r.w -eq 16 -and $r.h -eq 16 -and $r.pw -eq 64) "$r"
Check 'brand: logo is the window icon (taskbar, Alt+Tab)' ($r.icon) "$r"
Check 'brand: window title is the product name' ($r.title -match '^Mirror for Claude') "$r"
$r = RigJson '$w = New-Object System.Windows.Window; $w.Width = 120; $w.Height = 80; $w.ShowActivated = $false; $w.Left = -2000; $w.Show(); $w.Dispatcher.Invoke([Action]{ }, [System.Windows.Threading.DispatcherPriority]::ApplicationIdle); $ok = [bool]$w.Icon; $w.Close(); @{ icon = $ok } | ConvertTo-Json -Compress'
Check 'brand: any window opened later gets the logo icon too' ($r.icon) "$r"
$r = RigJson '$p = & $trayDraw "#3794FF"; $b = $p.icon.ToBitmap(); $c = $b.GetPixel(8, 8); $d = $b.GetPixel(24, 24); $b.Dispose(); @{ logo = "$($c.R),$($c.G),$($c.B)"; dot = "$($d.R),$($d.G),$($d.B)" } | ConvertTo-Json -Compress'
Check 'brand: tray icon is the logo with the state dot' ($r.logo -eq '217,119,87' -and $r.dot -eq '55,148,255') "$r"
Check 'no new errors in the error log' ((ErrSize) -eq $errBefore) "error log grew: $(if (Test-Path $errLog) { Get-Content $errLog -Tail 5 })"
# Welcome tour and sample chat (welcome.ps1).
$r = RigJson '$keep = $welcomeFindReal; $welcomeFindReal = { "" }; $p = & $findRecord; $on = $script:sampleOn; $welcomeFindReal = $keep; $p2 = & $findRecord; @{ p = "$p"; on = $on; back = "$p2"; off = $script:sampleOn } | ConvertTo-Json -Compress'
Check 'sample chat: followed when there is no chat at all' ($r.p -like '*sample\sample_chat.jsonl' -and $r.on) "$r"
Check 'sample chat: gone again once a real chat exists' ($r.back -and $r.back -notlike '*sample_chat*' -and -not $r.off) "$r"
$r = RigJson '$req = Join-Path $dir "bridge\request.json"; Remove-Item $req -ErrorAction SilentlyContinue; $script:sampleOn = $true; & $sendMessage; $said = "$($ui.MessageStatus.Text)"; $script:sampleOn = $false; @{ said = $said; sent = (Test-Path $req) } | ConvertTo-Json -Compress'
Check 'sample chat: sending is refused, with the reason' ($r.said -like '*sample chat*' -and -not $r.sent) "$r"
$r = RigJson '$f = Join-Path $dir "bridge\welcome.json"; Remove-Item $f -ErrorAction SilentlyContinue; & $welcomeOpen; $w = $script:tourWin; $titles = @(); $click = { param($n) $w.FindName($n).RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent))) }; for ($i = 0; $i -lt 5; $i++) { $titles += $w.FindName("TourTitle").Text; if ($i -eq 3) { $extra = $w.FindName("TourExtra").Children.Count }; if ($i -lt 4) { & $click "TourNext" } }; $logo = [bool]$w.FindName("TourLogo").Source; $btns = @($w.FindName("TourExtra").Children | Where-Object { $_ -is [System.Windows.Controls.WrapPanel] } | ForEach-Object { $_.Children } ); $btns[0].RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent))); $done = $w.FindName("TourDone").Text; & $click "TourBack"; $back = $w.FindName("TourTitle").Text; $box = @{ l = $w.Left; t = $w.Top; w = $w.ActualWidth; h = $w.ActualHeight }; $start = $w.FindName("TourNext").Content; & $welcomeClose; @{ titles = $titles; extra = $extra; logo = $logo; done = $done; back = $back; box = $box; closed = ($script:tourWin -eq $null); saved = [bool]((Get-Content $f -Raw | ConvertFrom-Json).windows) } | ConvertTo-Json -Compress -Depth 4'
Check 'tour: five cards in order (welcome, answer, control, basics, try it)' (($r.titles -join '|') -eq 'Welcome to Mirror for Claude|Answer from here|You stay in control|The basics|Try it') "$($r.titles -join '|')"
Check 'tour: basics card has theme, sound and phone rows' ($r.extra -eq 6) "$($r.extra)"
Check 'tour: pretend Allow answers in plain words, nothing sent' ($r.done -like '*Allowed*' -and -not (Test-Path (Join-Path $bridge 'request.json'))) "$($r.done)"
Check 'tour: Back goes one card back' ($r.back -eq 'The basics') "$($r.back)"
Check 'tour: logo on the first card' ($r.logo) "$r"
Check 'tour: on the screen' ($r.box.w -gt 300 -and $r.box.h -gt 150 -and $r.box.l -ge [System.Windows.SystemParameters]::VirtualScreenLeft -and ($r.box.t + $r.box.h) -le ([System.Windows.SystemParameters]::VirtualScreenTop + [System.Windows.SystemParameters]::VirtualScreenHeight)) "$($r.box | ConvertTo-Json -Compress)"
Check 'tour: closing remembers it (welcome.json windows=true)' ($r.closed -and $r.saved) "$r"
# New users only (2026-11-13): seen in the terminal or the browser / phone counts here too.
$r = RigJson '$f = Join-Path $dir "bridge\welcome.json"; $keep = if (Test-Path $f) { Get-Content $f -Raw } else { $null }; $out = @{}; foreach ($w in "terminal", "web", "none") { if ($w -eq "none") { Remove-Item $f -ErrorAction SilentlyContinue } else { [System.IO.File]::WriteAllText($f, "{""$w"":true}") }; $out[$w] = [bool](& $welcomeSeen) }; if ($keep) { [System.IO.File]::WriteAllText($f, $keep) } else { Remove-Item $f -ErrorAction SilentlyContinue }; $out | ConvertTo-Json -Compress'
Check 'tour: seen in the terminal or the browser counts as seen here (new users only)' ($r.terminal -and $r.web -and -not $r.none) "$r"
$r = RigJson '$t0 = "$($script:featCfg.theme)"; & $welcomeOpen; $script:tourStep = 3; & $welcomeDraw; $b = @($script:tourWin.FindName("TourExtra").Children | Where-Object { $_ -is [System.Windows.Controls.WrapPanel] })[0].Children[1]; $b.RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent))); $t1 = "$($script:featCfg.theme)"; $script:featCfg.theme = $t0; & $featSave; & $featApplyTheme; & $welcomeClose; @{ was = $t0; now = $t1 } | ConvertTo-Json -Compress'
Check 'tour: the Light button really switches the theme (put back after)' ($r.now -eq 'light') "$r"
$r = RigJson '& $trayRender; @{ items = @($trayMenu.Items | ForEach-Object { $_.Text }) } | ConvertTo-Json -Compress'
Check 'tray: "Welcome tour" in its menu' (@($r.items) -contains 'Welcome tour') "$($r.items -join ' | ')"
# Plain words (plain.ps1): status line, friendly steps, finished bar, money, forecast.
$r = RigJson '$keep = $script:chatsList; $p = "$($live.path)"; $out = @{}; foreach ($st in "working", "approval", "failed", "done", "waiting") { $script:chatsList = @(@{ path = $p; state = $st; activity = "x"; error = "Usage limit reached" }); $script:plainShown = ""; & $plainRender; $out[$st] = @{ words = $plainBarWords.Text; icon = $plainBarIcon.Text; vis = "$($plainBar.Visibility)"; kind = $script:plainKind } }; $script:chatsList = $keep; $script:plainShown = ""; & $plainRender; $out | ConvertTo-Json -Compress -Depth 4'
Check 'status line: working says what (minutes once there are any)' ($r.working.vis -eq 'Visible' -and $r.working.words -match '.+' -and $r.working.words -notmatch '^Working: ') "$($r.working | ConvertTo-Json -Compress)"
Check 'status line: Claude needs you (approval)' ($r.approval.words -eq 'Claude needs you' -and $r.approval.kind -eq 'needs') "$($r.approval | ConvertTo-Json -Compress)"
Check 'status line: Failed says why' ($r.failed.words -eq 'Failed: Usage limit reached') "$($r.failed | ConvertTo-Json -Compress)"
Check 'status line: done and your turn' ($r.done.words -like 'Done*' -and $r.waiting.words -eq 'Your turn') "$($r.done.words) / $($r.waiting.words)"
$r = RigJson '$a = & $plainLabel @{ name = "Read"; input = "C:\x\app.js"; text = "" }; $b = & $plainLabel @{ name = "Bash"; input = "npm test"; text = "Run the tests" }; $c = & $plainLabel @{ name = "Bash"; input = "curl https://x.dev"; text = "" }; $d = & $plainLabel @{ name = "Edit"; input = "C:\x\b.txt"; text = "" }; $e = & $plainLabel @{ name = "WebFetch"; input = "https://www.example.com/a"; text = "" }; @{ a = $a.text; ai = [int][char]$a.icon[0]; b = $b.text; c = $c.tip; d = $d.tip; e = $e.text } | ConvertTo-Json -Compress'
Check 'steps: friendly words (Reading app.js, Running: Run the tests, web page)' ($r.a -eq 'Reading app.js' -and $r.b -eq 'Running: Run the tests' -and $r.e -eq 'Reading the web page example.com') "$r"
Check 'steps: impact with one sentence of why (internet, change)' ($r.c -like 'Internet:*internet*' -and $r.d -like 'Changes files: Changes b.txt*Undo*') "$r"
$r = RigJson '$keep = $script:smartStatus; $script:smartStatus = [pscustomobject]@{ plain = [pscustomobject]@{ expert = $true } }; $x = & $plainLabel @{ name = "Read"; input = "a.js" }; $script:smartStatus = $keep; @{ expert = ($x -eq $null) } | ConvertTo-Json -Compress'
Check 'steps: expert view shows the tool names' ($r.expert) "$r"
$r = RigJson '$keep = $script:smartStatus; $kc = $script:chatsList; $script:chatsList = @(@{ path = "$($live.path)"; state = "done" }); $script:smartStatus = ("{""working"":false,""task"":{""minutes"":4,""cost"":1.5},""plain"":{""money"":{""currency"":""INR"",""rate"":83.2},""finished"":{""bits"":[{""key"":""Done"",""vars"":{}},{""key"":""{n} files changed"",""vars"":{""n"":3}}],""files"":3,""actions"":[""changes"",""undo"",""copy""]},""forecast"":{""key"":""At this pace you will reach the weekly limit {day} {part}."",""vars"":{""day"":""Thursday"",""part"":""afternoon""}}}}" | ConvertFrom-Json); & $plainRender; $fin = $plainFinText.Text; $btn = @($plainFinButtons.Keys | Where-Object { $plainFinButtons[$_].Visibility -eq "Visible" }).Count; $money = & $smartMoney 1.68; $was = $script:featCfg.smartLine; $script:featCfg.smartLine = $true; $uv = $usageHolder.Visibility; $usageHolder.Visibility = "Visible"; & $smartShow; $line = $plainForecast.Text + " | " + $plainForecast.Visibility; $usageHolder.Visibility = $uv; $script:featCfg.smartLine = $was; $script:smartStatus = $keep; $script:chatsList = $kc; & $plainRender; & $smartShow; @{ fin = $fin; vis = "$($plainFin.Visibility)"; btn = $btn; money = $money; line = $line } | ConvertTo-Json -Compress'
Check 'finished bar: Done . 3 files changed with See changes / Undo all / Copy reply' ($r.fin -like '*Done*3 files changed' -and $r.btn -eq 3) "$r"
Check 'money: in the chosen currency with US$ in small print' ($r.money -match '^\S*140(\.\d\d)? \(US\$1\.68\)$') "$($r.money)"
Check 'weekly forecast in plain words, under the weekly bar' ($r.line -eq 'At this pace you will reach the weekly limit Thursday afternoon. | Visible') "$($r.line)"
Check 'tour: never opens by itself in the TEST copy' ((Rig '"$($script:tourWin -eq $null)"').Trim() -eq 'True') ''
Summary 'features'
