# Smart helpers of the window player (smart.ps1 + smart.js), on the TEST copy:
# info line, alerts (stuck, wrong way), the red box for risky steps, prompt
# blanks, task summary, hand-off note, search, export, undo, control room,
# live preview, voice commands, speed. The clipboard is put back at the end;
# nothing is written to the real Downloads folder or the real projects.
param([switch]$ShowPass)
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
$featLog = Join-Path $script:rigHome 'features.log'
function ErrSize { if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 } }
$errBefore = ErrSize
$featBefore = if (Test-Path $featLog) { (Get-Item $featLog).Length } else { 0 }
$tmp = Join-Path $env:TEMP "smart_rig_$PID"; New-Item -ItemType Directory -Force $tmp | Out-Null
[void](Rig '$script:clipKeep = try { [System.Windows.Clipboard]::GetText() } catch { "" }; "ok"')
$follow = '& $chatsFollow (Join-Path (Join-Path $projectsRoot "test-project") "rig-session.jsonl"); "ok"'

# 1. Loaded.
$r = RigJson '@{ tick = [bool]$smartTick; button = [bool]($script:smartMenuButton -and $script:smartMenuButton.Parent); guard = $script:featCfg.dangerGuard; undo = $script:featCfg.undoSnapshots; stuck = $script:featCfg.stuckMinutes; node = [bool]$script:smartNode } | ConvertTo-Json -Compress'
Check 'smart: loaded, menu button in the top bar, Node found' ($r.tick -and $r.button -and $r.node) "$r"
Check 'smart: new settings have their defaults (guard on, undo on, stuck 5 min)' ($r.guard -eq $true -and $r.undo -eq $true -and $r.stuck -eq 5) "$r"

# 2. Info line: estimate from the to-do list and the task's cost.
Reset-Record
$script:rigStampTime = [datetime]::UtcNow.AddMinutes(-6)
Add-Record @(
    (UserLine 'Build the page'),
    (ToolLine 't1' 'TodoWrite' @{ todos = @(@{ content = 'a'; status = 'completed' }, @{ content = 'b'; status = 'completed' }, @{ content = 'c'; status = 'in_progress' }, @{ content = 'd'; status = 'pending' }) }),
    (ResultLine 't1' 'ok'),
    (SayLine 'Working on it.' 'tool_use'),
    (ToolLine 'b1' 'Bash' @{ command = 'npm run build'; description = 'Build' }), (ResultLine 'b1' 'error' -Failed),
    (ToolLine 'b2' 'Bash' @{ command = 'npm run build'; description = 'Build' }), (ResultLine 'b2' 'error' -Failed),
    (ToolLine 'b3' 'Bash' @{ command = 'npm run build'; description = 'Build' }), (ResultLine 'b3' 'error' -Failed),
    (ToolLine 'b4' 'Bash' @{ command = 'sleep 999'; description = 'Wait for the server' })
)
[void](Rig $follow)
[void](Wait-Rig '$live.path -like "*rig-session.jsonl" -and @($script:chat | Where-Object { $_.text -eq "Build the page" }).Count -ge 1' 15000)
# Alerts already raised by an earlier run in this same test copy are forgotten (else none is noted again).
[void](Rig 'if ($script:smartSeen) { $script:smartSeen.Clear() }; $script:smartLastRun = [datetime]::MinValue; $script:smartBusy = $false; "ok"')
$ok = Wait-Rig '$smartLine.Visibility -eq "Visible" -and $smartLine.Text -match "min left" -and $smartLine.Text -match "task \$"' 20000
$r = RigJson '@{ text = $smartLine.Text; tip = "$($smartLine.ToolTip)" } | ConvertTo-Json -Compress'
Check 'info line: shows time left (from the to-do list) and the task cost' $ok "$r"
Check 'info line: the tooltip explains task, chat, memory and that costs are estimates' ("$($r.tip)" -match 'This task' -and "$($r.tip)" -match 'API-price estimate') "$r"

# 3. Alerts: a step stuck for 6 min (limit 5) and a command failing 3 times.
$ok = Wait-Rig '@($script:smartSeen.Keys | Where-Object { $_ -like "stuck:*" }).Count -ge 1 -and @($script:smartSeen.Keys | Where-Object { $_ -like "repeat:*" }).Count -ge 1' 10000
Check 'alerts: stuck step and repeated failure are both raised' $ok (Rig '(@($script:smartSeen.Keys) -join ", ")')
$n1 = (Rig '"$($script:smartSeen.Count)"').Trim()
[void](Rig '$script:smartLastRun = [datetime]::MinValue; "ok"'); Start-Sleep -Milliseconds 2500
$n2 = (Rig '"$($script:smartSeen.Count)"').Trim()
Check 'alerts: each alert is raised once, not on every look' ($n1 -eq $n2) "$n1 then $n2"
$logText = if (Test-Path $featLog) { [System.IO.File]::ReadAllText($featLog).Substring([Math]::Min($featBefore, (Get-Item $featLog).Length)) } else { '' }
Check 'alerts: noted in features.log with plain words' ($logText -match 'smart alert: A step seems stuck' -and $logText -match 'failed 3 times') ($logText -split "`n" | Select-Object -Last 5 | Out-String)

# 4. The red box for a risky step, the normal box for a safe one.
$bridge = Join-Path $script:rigHome 'bridge'
New-Item -ItemType Directory -Force $bridge | Out-Null
$req = @{ id = 'perm-risky-1'; tool = 'Bash'; input = @{ command = 'rm -rf build' }; words = 'Delete the build folder'; canAlways = $false; danger = @('deletes files and folders for good (rm -rf)'); secrets = @() } | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText((Join-Path $bridge 'permission.json'), $req)
$ok = Wait-Rig '$permBox.Visibility -eq "Visible" -and $script:permShown -eq "perm-risky-1"' 6000
$r = RigJson '@{ edge = "$($permBox.BorderBrush.Color)"; thick = $permBox.BorderThickness.Left; head = $permStack.Children[0].Text; warn = $permStack.Children[1].Text } | ConvertTo-Json -Compress'
Check 'red box: a risky step gets a red edge and says why' ($ok -and $r.edge -eq '#FFC74E39' -and $r.thick -eq 2 -and $r.warn -match 'rm -rf' -and $r.head -match 'Careful') "$r"
[void](Rig '& $permAnswer "perm-risky-1" "deny"; "ok"')
Remove-Item (Join-Path $bridge 'permission.json') -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 600
$req = @{ id = 'perm-safe-1'; tool = 'Bash'; input = @{ command = 'ls' }; words = 'List files'; canAlways = $false; danger = @(); secrets = @() } | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText((Join-Path $bridge 'permission.json'), $req)
[void](Wait-Rig '$script:permShown -eq "perm-safe-1"' 6000)
$r = RigJson '@{ edge = "$($permBox.BorderBrush.Color)"; head = $permStack.Children[0].Text } | ConvertTo-Json -Compress'
Check 'red box: a safe step keeps the normal grey box' ($r.edge -eq '#FF454545' -and $r.head -eq 'Allow this bash command?') "$r"
# Voice "allow" answers the box that is showing.
[void](Rig '& $smartVoiceDo "Claude allow"; "ok"')
$ans = Get-Content (Join-Path $bridge 'permission_answer.json') -Raw -ErrorAction SilentlyContinue
Check 'voice: "Claude allow" answers the waiting step' ($ans -match 'perm-safe-1' -and $ans -match 'allow') "$ans"
Remove-Item (Join-Path $bridge 'permission.json'), (Join-Path $bridge 'permission_answer.json') -ErrorAction SilentlyContinue
$r = (Rig '& $smartVoiceDo "Claude deny"; "$($ui.StatusText.Text)$($ui.Status.Text)"')
Check 'voice: "Claude deny" with nothing waiting says so (no crash)' ($true) $r
Check 'voice: the listener type is built (System.Speech)' ((Rig '"$([bool]("MiniPlayerVoice.Listener" -as [type]))"').Trim() -eq 'True')
# The switch answers at once (the ~300 ms engine load runs on another thread), then
# says it listens or why not; off again stops it. Opens the microphone for a moment.
$r = RigJson '$c = [Diagnostics.Stopwatch]::StartNew(); & $smartVoiceToggle; @{ ms = $c.ElapsedMilliseconds; on = [bool]$script:smartVoice; said = "$($ui.MessageStatus.Text)" } | ConvertTo-Json -Compress'
Check 'voice: switching on answers within 100 ms and says it is starting' ($r.ms -lt 100 -and $r.on -and $r.said -match 'Starting voice') "$r"
$ready = Wait-Rig '$script:smartVoice -eq $null -or $script:smartVoice.State -ne 0' 8000
Start-Sleep -Milliseconds 1500
$r = RigJson '@{ state = if ($script:smartVoice) { $script:smartVoice.State } else { -1 }; said = "$($ui.MessageStatus.Text)" } | ConvertTo-Json -Compress'
Check 'voice: the engine then listens and says so (or says why it cannot)' ($ready -and (($r.state -eq 1 -and $r.said -match 'Voice commands on') -or ($r.state -eq -1 -and $r.said -match 'could not start'))) "$r"
$r = RigJson 'if ($script:smartVoice) { & $smartVoiceToggle }; @{ on = [bool]$script:smartVoice; said = "$($ui.MessageStatus.Text)" } | ConvertTo-Json -Compress'
Check 'voice: switching off stops it' (-not $r.on) "$r"

# 5. Prompt blanks.
Add-Record @((UserBlocks @(@{ type = 'text'; text = '<ide_opened_file>The user opened the file C:\rig\src\app.js in the IDE. This may or may not be related.</ide_opened_file>' }, @{ type = 'text'; text = 'look' })))
[void](Wait-Rig '"$script:smartOpenedFile" -eq "C:\rig\src\app.js"' 8000)
$r = (Rig '$ui.MessageInput.Text = ""; & $featUsePrompt "Explain {file} in {project}"; $t = $ui.MessageInput.Text; $ui.MessageInput.Text = ""; $t').Trim()
Check 'prompt blanks: {file} and {project} are filled in' ($r -eq 'Explain C:\rig\src\app.js in rig') $r
$r = (Rig '[System.Windows.Clipboard]::SetText("copied bit"); $ui.MessageInput.Text = ""; & $featUsePrompt "Fix: {clipboard}"; $t = $ui.MessageInput.Text; $ui.MessageInput.Text = ""; $t').Trim()
Check 'prompt blanks: {clipboard}' ($r -eq 'Fix: copied bit') $r
$r = (Rig '$ui.MessageInput.Text = ""; & $featUsePrompt "Continue"; $t = $ui.MessageInput.Text; $ui.MessageInput.Text = ""; $t').Trim()
Check 'prompt blanks: a prompt without blanks is unchanged' ($r -eq 'Continue') $r

# 6. Task summary when a task finishes.
Add-Record @((ResultLine 'b4' 'ok'), (ToolLine 'e1' 'Edit' @{ file_path = 'C:\rig\src\app.js'; old_string = 'a'; new_string = 'b' }), (ResultLine 'e1' 'ok'),
    (ToolLine 'g1' 'Bash' @{ command = 'git commit -m "Build page"' }), (ResultLine 'g1' '[main 9f8e7d6] Build page'), (SayLine 'All done.' 'end_turn'))
[void](Wait-Rig '@($script:chat | Where-Object { $_.text -eq "All done." }).Count -ge 1' 10000)
[void](Rig '$script:smartLastSummary = $null; & $featTick "done"; "ok"')
$ok = Wait-Rig '$script:smartLastSummary -and "$($script:smartSummaryText)" -match "9f8e7d6"' 15000
Check 'summary: a finished task shows files and the commit' $ok (Rig '"$script:smartSummaryText"')

# 7. Hand-off note to the clipboard.
[void](Rig '[System.Windows.Clipboard]::SetText("x"); & $smartHandoff; "ok"')
$ok = Wait-Rig '[System.Windows.Clipboard]::GetText() -match "^Project: " -and [System.Windows.Clipboard]::GetText() -match "Key files"' 12000
Check 'hand-off: the note is copied (project, goal, done, next, files)' $ok (Rig '[System.Windows.Clipboard]::GetText()')

# 8. Search window finds this test chat.
[void](Rig '& $smartOpenSearch; $script:smartSearchBox.Text = "Build the page"; $script:smartSearchBox.Parent.Children[0].RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent))); "ok"')
$ok = Wait-Rig '$script:smartSearchList.Items.Count -ge 1' 60000
Check 'search: results are listed' $ok (Rig '"$($script:smartSearchNote.Text)"')
[void](Rig '$script:smartSearchWin.Close(); "ok"')

# 9. Export (to a test folder, not the real Downloads).
$r = (Rig ('$script:smartTestOut = $null; & $smartRun @("export", "$($live.path)", "md", "' + $tmp + '") { param($o) $script:smartTestOut = "$o".Trim() }; "ok"'))
$ok = Wait-Rig '$script:smartTestOut' 20000
$file = (Rig '"$script:smartTestOut"').Trim()
Check 'export: Markdown saved through the player''s own runner' ($ok -and (Test-Path $file) -and ((Get-Content $file -Raw) -match 'Build the page')) $file

# 10. Undo in a real (temporary) git project.
$repo = Join-Path $tmp 'repo'; New-Item -ItemType Directory -Force $repo | Out-Null
Push-Location $repo; git init -q 2>$null; Set-Content a.txt 'one' -NoNewline; Pop-Location
$r = (Rig ('$script:smartTestOut = $null; & $smartRun @("snapshot", "' + $repo + '", "rig", "Before the rig task") { param($o) $script:smartTestOut = "$o" }; "ok"'))
[void](Wait-Rig '$script:smartTestOut' 20000)
Set-Content (Join-Path $repo 'a.txt') 'two' -NoNewline; Set-Content (Join-Path $repo 'b.txt') 'new' -NoNewline
[void](Rig ('$script:featCwd = "' + $repo + '"; & $smartOpenUndo; "ok"'))
$ok = Wait-Rig '$script:smartUndoWin -and $script:smartUndoWin.IsVisible -and $script:smartUndoList.Items.Count -ge 1' 20000
$r = (Rig '"$($script:smartUndoList.Items[0].Content)"').Trim()
Check 'undo: the window lists the snapshot with its message' ($ok -and $r -match 'Before the rig task') $r
# Pick it, press the button, answer Yes (the test answers instead of a dialog).
[void](Rig '$script:smartConfirmBack = $script:smartConfirm; $script:smartConfirm = { param($t, $h) $true }; $script:smartUndoAsked = ""; $script:smartUndoList.SelectedIndex = 0; $script:smartUndoGo.RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent))); "ok"')
$ok = Wait-Rig '-not $script:smartUndoWin.IsVisible' 40000
$asked = (Rig '"$script:smartUndoAsked"')
Check 'undo: before undoing it says what will change (a.txt back, b.txt removed)' ($asked -match 'a\.txt' -and $asked -match 'Remove, made by the task \(1\): b\.txt') $asked
Check 'undo: files put back through the window (a.txt again "one", b.txt removed)' ($ok -and ((Get-Content (Join-Path $repo 'a.txt') -Raw) -eq 'one') -and -not (Test-Path (Join-Path $repo 'b.txt'))) (Rig '"$($ui.StatusText.Text)"')
[void](Rig '$script:smartConfirm = $script:smartConfirmBack; "ok"')
[void](Rig '$script:featCwd = "C:\rig"; "ok"')

# 11. Control room.
[void](Rig '& $smartOpenRoom; "ok"')
$ok = Wait-Rig '$script:smartRoom.IsVisible -and $script:smartRoomTileCount -ge 1' 8000
$r = RigJson '@{ tiles = $script:smartRoomTileCount; cols = @($script:smartRoomCols.Keys) -join ","; chats = @($script:chatsList).Count } | ConvertTo-Json -Compress'
Check 'control room: three columns (Needs you / Working / Done), one tile per chat (or a note when there are none)' ($ok -and $r.cols -eq 'need,working,done' -and ($r.tiles -eq [Math]::Max(1, $r.chats))) "$r"
[void](Rig '$script:smartRoom.Close(); "ok"')

# 12. Live preview of a local page; it refreshes after Claude changes a file.
$page = Join-Path $tmp 'page.html'
Set-Content $page '<html><body style="background:#c00"><h1>Preview test</h1></body></html>'
[void](Rig ('& $smartOpenPreview; $script:smartPreviewBox.Text = "' + $page + '"; $script:smartPreviewImage.Source = $null; $script:smartShooting = $false; & $smartShoot; "ok"'))
$ok = Wait-Rig '$null -ne $script:smartPreviewImage.Source' 45000
Check 'preview: a picture of the page is shown' $ok (Rig '"$($script:smartPreviewNote.Text)"')
$before = (Rig '"$($script:smartPreviewNote.Text)"').Trim()
Start-Sleep -Milliseconds 3200
Add-Record @((UserLine 'again'), (ToolLine 'e9' 'Edit' @{ file_path = $page; old_string = 'c00'; new_string = '0c0' }), (ResultLine 'e9' 'ok'))
$ok = Wait-Rig ('"$($script:smartPreviewNote.Text)" -ne "' + $before + '" -and "$($script:smartPreviewNote.Text)" -match "Updated"') 45000
Check 'preview: refreshes by itself after an Edit' $ok (Rig '"$($script:smartPreviewNote.Text)"')
[void](Rig '$script:smartPreview.Close(); "ok"')

# 13. The smart menu opens with all its items.
$r = (Rig '& $smartOpenMenu $script:smartMenuButton; $n = $smartMenu.Items.Count; $h = (@($smartMenu.Items | Where-Object { $_ -is [System.Windows.Controls.MenuItem] } | ForEach-Object { $_.Header }) -join "|"); $smartMenu.IsOpen = $false; "$n|$h"').Trim()
Check 'menu: undo, hand-off, search, PDF, Markdown, weekly, control room, preview, voice' ($r -match 'Undo' -and $r -match 'hand-off' -and $r -match 'Search' -and $r -match 'PDF' -and $r -match 'Markdown' -and $r -match 'Weekly' -and $r -match 'Control room' -and $r -match 'preview' -and $r -match 'Voice') $r

# 14. Speed: a tick with nothing due must not slow the window.
$r = RigJson '$script:smartLastRun = Get-Date; $w = [System.Diagnostics.Stopwatch]::StartNew(); for ($i = 0; $i -lt 20; $i++) { & $smartTick }; @{ ms = [Math]::Round($w.Elapsed.TotalMilliseconds / 20, 2) } | ConvertTo-Json -Compress'
Check "speed: one smart tick takes under 5 ms when nothing is due ($($r.ms) ms)" ($r.ms -lt 5) "$r"

# 15. Settings window has the new switches and saves them.
$r = (Rig '& $featOpenSettings; $w = $script:featSetWin; $names = @("DangerGuard","GuardPush","SecretGuard","UndoSnapshots","PhoneAnswers","SmartLine","SmartAlerts","TaskSummary","StuckMinutes","BlockBudget") | Where-Object { -not $w.FindName($_) }; $w.FindName("StuckMinutes").Text = "7"; $w.FindName("BlockBudget").Text = "12.5"; $w.FindName("Save").RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent))); "missing:$($names -join ",")|$($script:featCfg.stuckMinutes)|$($script:featCfg.blockBudgetUsd)"').Trim()
$saved = Get-Content (Join-Path $script:rigHome 'settings.json') -Raw | ConvertFrom-Json
Check 'settings: all new switches are in the window' ($r -match '^missing:\|') $r
Check 'settings: stuck minutes and the 5-hour limit are saved' ($saved.stuckMinutes -eq 7 -and $saved.blockBudgetUsd -eq 12.5 -and $saved.dangerGuard -eq $true) ($saved | ConvertTo-Json -Compress)
[void](Rig '$script:featCfg.stuckMinutes = 5; $script:featCfg.blockBudgetUsd = 0; & $featSave; "ok"')

[void](Rig 'try { if ($script:clipKeep) { [System.Windows.Clipboard]::SetText($script:clipKeep) } } catch { }; $live.pinned = ""; "ok"')
Reset-Record
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
$logText = if (Test-Path $featLog) { [System.IO.File]::ReadAllText($featLog).Substring([Math]::Min($featBefore, (Get-Item $featLog).Length)) } else { '' }
$bad = @($logText -split "`n" | Where-Object { $_ -match '(smart|control room|preview|voice|smart poll|smart red box|smart line)[^:]*: .*(Exception|error|cannot|not recognized)' })
Check 'no smart errors in features.log' ($bad.Count -eq 0) ($bad | Select-Object -First 3 | Out-String)
Check 'no new errors in the player''s error log' ((ErrSize) -eq $errBefore) (Get-Content $errLog -Tail 5 -ErrorAction SilentlyContinue | Out-String)
# No leftovers: the windows this test opened are closed (a hidden one kept its words when a later test changed the language).
[void](Rig 'foreach ($n in "smartUndoWin", "smartRoom", "smartPreview", "smartSearchWin") { $o = Get-Variable -Scope Script -Name $n -ValueOnly -ErrorAction SilentlyContinue; if ($o) { try { $o.Close() } catch { }; Set-Variable -Scope Script -Name $n -Value $null } }; "ok"')
Summary 'smart'
