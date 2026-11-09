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
Summary 'features'
