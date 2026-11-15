# Copy buttons (copy.ps1), as in Claude's panel: on a code block, on a
# command's IN box (the whole command) and "Copy response" under Claude's
# last reply. The mouse is not moved: the finder is handed what would be
# under it, exactly as a real mouse move hands it. The clipboard is put back.
param([switch]$ShowPass)
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
function ErrSize { if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 } }
$errBefore = ErrSize
[void](Rig '$script:clipKeep = try { [System.Windows.Clipboard]::GetText() } catch { "" }; "ok"')

Reset-Record
$cmd = "Get-ChildItem C:\project -Recurse`nWhere-Object Length -gt 1MB`nSort-Object Length`nSelect-Object -First 10`nFormat-Table Name, Length`nOut-String"
Add-Record @(
    (UserLine 'Show me the code'),
    (ToolLine 'c1' 'PowerShell' @{ command = $cmd; description = 'List the biggest files' }),
    (ResultLine 'c1' 'a.bin 5 MB'),
    (SayLine "Here it is:`n`n``````powershell`n`$x = 1`nWrite-Output `$x`n```````n`nThat prints one." 'end_turn')
)
# Earlier tests may leave the player on another chat for a few seconds:
# follow this test's own record and wait until its words are on screen.
[void](Rig '& $chatsFollow (Join-Path (Join-Path $projectsRoot "test-project") "rig-session.jsonl"); "ok"')
$ok = Wait-Rig '$live.path -like "*rig-session.jsonl" -and @($script:chat | Where-Object { $_.text -eq "Show me the code" }).Count -ge 1 -and @($script:chat | Where-Object { $_.kind -eq "tool" }).Count -ge 1 -and $ui.ChatPanel.Children.Count -ge 3' 15000
Start-Sleep -Milliseconds 800
Check 'copy: the test conversation is drawn' $ok (Rig '"$($script:chat.Count)"')

# A fake mouse event: what is under the pointer, and where.
$fake = @'
$ev = [pscustomobject]@{ OriginalSource = SOURCE }
$ev | Add-Member -MemberType ScriptMethod -Name GetPosition -Value { param($rel) POINT }
$found = & $copyFind $ev
if ($found) { & $copyShow $found.target $found.x $found.y }
$window.UpdateLayout()
'@
$press = '$a = New-Object System.Windows.Input.MouseButtonEventArgs([System.Windows.Input.Mouse]::PrimaryDevice, 0, [System.Windows.Input.MouseButton]::Left); $a.RoutedEvent = [System.Windows.UIElement]::MouseLeftButtonUpEvent; $copyBtn.RaiseEvent($a)'
$rowOf = { param($kind) "@(for (`$i = 0; `$i -lt `$script:chat.Count; `$i++) { if (`$script:chat[`$i].kind -eq '$kind') { `$ui.ChatPanel.Children[`$i] } })[-1]" }

# 1. The command's IN box: the button copies the whole command (6 lines).
$src = "`$g = @(& { `$todo = New-Object System.Collections.Stack; `$todo.Push((ROW)); while (`$todo.Count) { `$n = `$todo.Pop(); if (`$n -is [System.Windows.Controls.Grid] -and `$n.Children.Count -ge 2 -and `$n.Children[0] -is [System.Windows.Controls.TextBlock] -and `$n.Children[0].Text -eq 'IN') { `$n; break }; for (`$c = 0; `$c -lt [System.Windows.Media.VisualTreeHelper]::GetChildrenCount(`$n); `$c++) { `$todo.Push([System.Windows.Media.VisualTreeHelper]::GetChild(`$n, `$c)) } } })[0]; `$g.Children[1]".Replace('ROW', (& $rowOf 'tool'))
$r = RigJson ($fake.Replace('SOURCE', "`$(& { $src })").Replace('POINT', 'New-Object System.Windows.Point(5, 5)') + "`n@{ kind = `"`$(`$script:copyTarget.kind)`"; vis = `"`$(`$copyBtn.Visibility)`"; w = `$copyBtn.Width; tip = `"`$(`$copyBtn.ToolTip)`"; edge = `"`$(`$copyBtn.BorderBrush.Color)`"; back = `"`$(`$copyBtn.Background.Color)`"; r = `$copyBtn.CornerRadius.TopLeft } | ConvertTo-Json -Compress")
Check 'copy: hovering a command shows the copy button' ($r.kind -eq 'command' -and $r.vis -eq 'Visible') "$r"
Check 'copy: command button looks like VS Code (24 px, 4 px corners, editor back, input edge)' ($r.w -eq 24 -and $r.r -eq 4 -and $r.back -eq '#FF1E1E1E' -and $r.edge -eq '#FF474747' -and $r.tip -eq 'Copy command') "$r"
$clip = (Rig ($press + '; Start-Sleep -Milliseconds 100; [System.Windows.Clipboard]::GetText()'))
$why = @(Get-Content (Join-Path $script:rigHome 'features.log') -ErrorAction SilentlyContinue | Where-Object { $_ -match 'copy: ' } | Select-Object -Last 1) -join ''
Check 'copy: the WHOLE command is copied (all 6 lines, not the 4 shown)' ($clip.Trim() -eq $cmd.Trim() -or ($clip -replace "`r", '').Trim() -eq $cmd.Trim()) "got: $($clip.Substring(0, [Math]::Min(80, $clip.Length))) | player's note: $why"
$tick = (Rig '"$([object]::ReferenceEquals($copyIcon.Data, $tickGeo))"').Trim()
Check 'copy: the icon turns into Claude''s tick after copying' ($tick -eq 'True') $tick
Start-Sleep -Milliseconds 2300
$back = (Rig '"$([object]::ReferenceEquals($copyIcon.Data, $copyGeo))"').Trim()
Check 'copy: and back to the copy icon after 2 seconds' ($back -eq 'True') $back

# 2. A code block in the reply: copies just the code.
$codeSrc = "`$rb = @(& { `$todo = New-Object System.Collections.Stack; `$todo.Push((ROW)); while (`$todo.Count) { `$n = `$todo.Pop(); if (`$n -is [System.Windows.Controls.RichTextBox]) { `$n; break }; for (`$c = 0; `$c -lt [System.Windows.Media.VisualTreeHelper]::GetChildrenCount(`$n); `$c++) { `$todo.Push([System.Windows.Media.VisualTreeHelper]::GetChild(`$n, `$c)) } } })[0]; `$cp = @(`$rb.Document.Blocks | Where-Object { `$_.Background -and `"`$(`$_.FontFamily)`" -eq `"`$codeFont`" })[0]; `$cp.Inlines.FirstInline".Replace('ROW', (& $rowOf 'claude'))
$r = RigJson ($fake.Replace('SOURCE', "`$(& { $codeSrc })").Replace('POINT', 'New-Object System.Windows.Point(5, 5)') + "`n@{ kind = `"`$(`$script:copyTarget.kind)`"; text = `"`$(`$script:copyTarget.text)`"; tip = `"`$(`$copyBtn.ToolTip)`"; x = [System.Windows.Controls.Canvas]::GetLeft(`$copyBtn); lw = `$copyLayer.ActualWidth } | ConvertTo-Json -Compress")
Check 'copy: hovering a code block shows "Copy code"' ($r.kind -eq 'code' -and $r.tip -eq 'Copy code') "$r"
Check 'copy: it copies only the code' (($r.text -replace "`r", '') -eq "`$x = 1`nWrite-Output `$x") "$r"
Check 'copy: the button sits at the right edge of the block' ($r.x -gt ($r.lw * 0.6) -and $r.x -lt $r.lw) "$r"
$clip = (Rig ($press + '; Start-Sleep -Milliseconds 100; [System.Windows.Clipboard]::GetText()'))
Check 'copy: clicking it puts the code on the clipboard' (($clip -replace "`r", '').Trim() -eq "`$x = 1`nWrite-Output `$x") "got: $clip"

# 3. Claude's last reply of the turn: "Copy response" (the whole reply).
$respSrc = (& $rowOf 'claude')
$r = RigJson ($fake.Replace('SOURCE', "`$(& { $respSrc })").Replace('POINT', 'New-Object System.Windows.Point(5, 5)') + "`n@{ kind = `"`$(`$script:copyTarget.kind)`"; tip = `"`$(`$copyBtn.ToolTip)`"; w = `$copyBtn.Width; edge = `$copyBtn.BorderThickness.Left } | ConvertTo-Json -Compress")
Check 'copy: under Claude''s last reply: "Copy response" (20 px, no edge)' ($r.kind -eq 'response' -and $r.tip -eq 'Copy response' -and $r.w -eq 20 -and $r.edge -eq 0) "$r"
$clip = (Rig ($press + '; Start-Sleep -Milliseconds 100; [System.Windows.Clipboard]::GetText()'))
Check 'copy: "Copy response" copies the whole reply' ($clip -match 'Here it is' -and $clip -match 'That prints one') "got: $($clip.Substring(0, [Math]::Min(60, $clip.Length)))"
# Not on a reply that is followed by a step (not the last of its turn).
Add-Record @((UserLine 'Next'), (SayLine 'Looking.' 'tool_use'), (ToolLine 'c2' 'Read' @{ file_path = 'C:\a.txt' }), (ResultLine 'c2' 'x'), (SayLine 'Done.' 'end_turn'))
[void](Wait-Rig '$script:chat.Count -ge 7' 8000); Start-Sleep -Milliseconds 600
$mid = "@(for (`$i = 0; `$i -lt `$script:chat.Count; `$i++) { if (`$script:chat[`$i].kind -eq 'claude' -and `$script:chat[`$i].text -eq 'Looking.') { `$ui.ChatPanel.Children[`$i] } })[0]"
$r = RigJson ('& $copyHide; ' + $fake.Replace('SOURCE', "`$(& { $mid })").Replace('POINT', 'New-Object System.Windows.Point(5, 5)') + "`n@{ vis = `"`$(`$copyBtn.Visibility)`"; kind = `"`$(`$script:copyTarget.kind)`" } | ConvertTo-Json -Compress")
Check 'copy: no "Copy response" on a reply in the middle of a turn (as in VS Code)' ($r.vis -ne 'Visible' -or $r.kind -ne 'response') "$r"
# Leaving the conversation hides it; scrolling hides it.
[void](Rig '& $copyHide; "ok"')
$r = (Rig '"$($copyBtn.Visibility)"').Trim()
Check 'copy: the button goes when the mouse leaves' ($r -eq 'Collapsed') $r
# Speed: finding what is under the mouse must not slow the window.
$r = RigJson ("`$w = [System.Diagnostics.Stopwatch]::StartNew(); for (`$n = 0; `$n -lt 50; `$n++) { " + $fake.Replace('SOURCE', "`$(& { $codeSrc })").Replace('POINT', 'New-Object System.Windows.Point(5, 5)').Replace('$window.UpdateLayout()', '') + " }; @{ ms = [Math]::Round(`$w.Elapsed.TotalMilliseconds / 50, 2) } | ConvertTo-Json -Compress")
Check "copy: finding the target under the mouse takes under 5 ms ($($r.ms) ms)" ($r.ms -lt 5) "$r"

# Ctrl+C on selected text and pasting into the message box still work.
$r = RigJson '$b = (& $chatBoxes)[0]; $b.Focus() | Out-Null; $b.SelectAll(); [System.Windows.Input.ApplicationCommands]::Copy.Execute($null, $b); Start-Sleep -Milliseconds 80; $t = [System.Windows.Clipboard]::GetText(); $b.Select(0, 0); @{ t = $t } | ConvertTo-Json -Compress'
Check 'copy: Ctrl+C copies selected conversation text' ("$($r.t)".Length -gt 0) "$r"
$r = RigJson '[System.Windows.Clipboard]::SetText("pasted words"); $ui.MessageInput.Text = ""; [void]$ui.MessageInput.Focus(); [System.Windows.Input.ApplicationCommands]::Paste.Execute($null, $ui.MessageInput); $t = $ui.MessageInput.Text; $ui.MessageInput.Text = ""; @{ t = $t } | ConvertTo-Json -Compress'
Check 'paste: Ctrl+V puts copied text into the message box' ($r.t -eq 'pasted words') "$r"

[void](Rig 'try { if ($script:clipKeep) { [System.Windows.Clipboard]::SetText($script:clipKeep) } } catch { }; $live.pinned = ""; "ok"')
Reset-Record
Check 'no new errors in the player''s error log' ((ErrSize) -eq $errBefore) (Get-Content $errLog -Tail 5 -ErrorAction SilentlyContinue | Out-String)
Summary 'copy'
