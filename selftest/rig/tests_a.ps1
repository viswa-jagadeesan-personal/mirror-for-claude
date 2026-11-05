# Behaviour tests, part A: reading Claude's record, working/waiting state,
# drawing, and scrolling. Run against the TEST copy of the player.
param([switch]$ShowPass)
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
function ErrSize { if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 } }

function Reset-Rig {
    Reset-Record
    [void](Rig @'
$script:chat.Clear(); $script:tools.Clear(); $script:queued.Clear(); $script:queuedCommands.Clear(); $script:waitingInRecord = 0; & $renderQueue
$script:typingItem = $null; $script:forceFull = $true; $script:chatDirty = $true; $script:dirtyRows.Clear()
$live.state = 'waiting'; $live.activity = ''; $live.toolPending = $false; $live.asking = $false; $live.prevStamp = $null
$live.offset = 0; $live.seenLength = [long]-1; $live.skipFirst = $false; $live.title = ''; $live.customTitle = ''; $live.lastChange = Get-Date; $live.newSession = $null
$script:loadingHistory = $false; $script:question = $null; $script:hookId = $null; $script:stick = $true; $script:pending = $null; $script:keyLog.Clear()
$script:selUntil = [datetime]::MinValue; $script:selDragging = $false; $script:lastState = ''; $script:sounds = 0; $script:attachments.Clear(); & $showAttachments; $ui.MessageInput.Text = ''
& $say ''; 'ok'
'@)
    Start-Sleep -Milliseconds 250
}
# Waits until the player has read everything in the record and drawn it.
function Settle([int]$ms = 8000) {
    $len = (Get-Item $script:rigRecord).Length
    $ok = Wait-Rig "(`$live.offset -ge $len) -and (-not `$script:chatDirty) -and (-not `$script:typingItem) -and (`$ui.ChatPanel.Children.Count -eq `$script:chat.Count)" $ms
    Start-Sleep -Milliseconds 120
    $ok
}
function Feed([string[]]$lines) { Add-Record $lines; [void](Settle) }
function Snap {
    RigJson @'
$ui.ClaudeScroll.UpdateLayout()
[ordered]@{
    kinds = @($script:chat | ForEach-Object { "$($_.kind)" }); texts = @($script:chat | ForEach-Object { "$($_.text)" })
    rows = $ui.ChatPanel.Children.Count; items = $script:chat.Count; state = "$($live.state)"; working = [bool]$script:working
    think = "$($ui.ThinkRow.Visibility)"; work = "$($ui.WorkRow.Visibility)"; pendingTool = [bool]$live.toolPending; asking = [bool]$live.asking
    offset = [int]$ui.ClaudeScroll.VerticalOffset; scrollable = [int]$ui.ClaudeScroll.ScrollableHeight; stick = [bool]$script:stick
    status = "$($ui.MessageStatus.Text)"; queue = $ui.QueuePanel.Children.Count; title = "$($ui.TitleText.Text)"; sounds = [int]$script:sounds
    broken = @($ui.ChatPanel.Children | Where-Object { $_ -is [System.Windows.Controls.TextBlock] -and $_.Text -like '(this step could not*' }).Count
    question = ($ui.QuestionScroll.Visibility -eq 'Visible' -and $ui.QuestionPanel.Children.Count -gt 0)
    stop = "$($ui.StopIcon.Visibility)"; hint = "$($ui.MessageHint.Text)"; tokens = "$($ui.ThinkText.Text)"
} | ConvertTo-Json -Compress -Depth 4
'@
}
function AtEnd($s) { $s.offset -ge $s.scrollable - 2 }
$err0 = ErrSize

'=== A1. Messages, steps and working/waiting ==='
Reset-Rig
Feed @((UserBlocks @(@{ type = 'text'; text = '<ide_opened_file>The user opened the file main.dart in the IDE. This may or may not be related to the current task.</ide_opened_file>' }, @{ type = 'text'; text = 'please fix the home page' })))
$s = Snap
Check 'a message sent while a file is open in the editor is shown' ($s.items -eq 1 -and $s.kinds[0] -eq 'user' -and $s.texts[0] -eq 'please fix the home page') "items=$($s.items) text='$($s.texts[0])'"
Check 'that message starts "working"' ($s.state -eq 'working' -and $s.work -eq 'Visible') "state=$($s.state) work=$($s.work)"
Check '"Thinking..." shows while no step runs' ($s.think -eq 'Visible') "think=$($s.think)"
Check 'the send button is a stop square while Claude works and the box is empty' ($s.stop -eq 'Visible') "stop=$($s.stop)"
Check 'the hint says a message can be queued' ($s.hint -like 'Queue another message*') "hint=$($s.hint)"
Feed @((UserBlocks @(@{ type = 'text'; text = '<ide_selection>The user selected the lines 1 to 2 from main.dart: void main() {}</ide_selection>' }, @{ type = 'text'; text = 'and this function too' })))
$s = Snap
Check 'a message sent with lines selected in the editor is shown' ($s.items -eq 2 -and $s.texts[1] -eq 'and this function too') "texts=$($s.texts -join '|')"
Feed @((ThinkLine))
$s = Snap
Check 'a thought becomes a "Thought for" line' ($s.kinds[2] -eq 'thought' -and $s.texts[2] -like 'Thought for *s') "kind=$($s.kinds[2]) text=$($s.texts[2])"
Feed @((ToolLine 'a1' 'PowerShell' @{ command = 'flutter analyze'; description = 'Check the code' }))
$s = Snap
Check 'a step appears with its plain description' ($s.kinds[3] -eq 'tool' -and $s.texts[3] -eq 'Check the code') "text=$($s.texts[3])"
Check 'while a step runs "Thinking..." is hidden and the state is working' ($s.think -eq 'Collapsed' -and $s.state -eq 'working' -and $s.pendingTool) "think=$($s.think) state=$($s.state)"
$t = RigJson '$i = $script:chat[3]; $dot = $ui.ChatPanel.Children[3].Children[1]; @{ done = [bool]$i.done; dot = "$($dot.Fill.Color)"; input = "$($i.input)" } | ConvertTo-Json -Compress'
Check 'a running step has a grey dot and shows its command' ($t.dot -eq '#FF9A9A9A' -and $t.input -eq 'flutter analyze' -and -not $t.done) "dot=$($t.dot) in=$($t.input)"
Feed @((ResultLine 'a1' "Analyzing...`n`nNo issues found!`nline 3`nline 4`nline 5`nline 6`nline 7"))
$t = RigJson '$i = $script:chat[3]; $dot = $ui.ChatPanel.Children[3].Children[1]; @{ done = [bool]$i.done; dot = "$($dot.Fill.Color)"; out = "$($i.output)" } | ConvertTo-Json -Compress'
Check 'a finished step turns green' ($t.done -and $t.dot -eq '#FF74C991') "dot=$($t.dot)"
Check 'its result shows the first five lines that are not empty' (($t.out -split "`n").Count -eq 5 -and $t.out -like 'Analyzing...*' -and $t.out -notlike '*line 6*') "out=$($t.out -replace "`n", '/')"
$s = Snap
Check 'after a result "Thinking..." is back' ($s.think -eq 'Visible' -and $s.state -eq 'working') "think=$($s.think)"
Feed @((ToolLine 'a2' 'Write' @{ file_path = 'C:\p\x.dart'; content = "a`nb`nc" }), (ResultLine 'a2' '<tool_use_error>File has not been read yet.</tool_use_error>' -Failed))
$t = RigJson '$i = $script:chat[4]; $dot = $ui.ChatPanel.Children[4].Children[1]; @{ failed = [bool]$i.failed; dot = "$($dot.Fill.Color)"; out = "$($i.output)"; note = "$($i.note)" } | ConvertTo-Json -Compress'
Check 'a failed step gets a red dot' ($t.failed -and $t.dot -eq '#FFC74E39') "dot=$($t.dot) failed=$($t.failed)"
Check 'its error is shown without the wrapping tags' ($t.out -eq 'File has not been read yet.') "out=$($t.out)"
Check 'a written file shows how many lines it has' ($t.note -eq '3 lines') "note=$($t.note)"
$sounds = (Snap).sounds
Feed @((SayLine 'All done. **Home page** fixed.'))
$s = Snap
Check 'the end of a turn switches to waiting' ($s.state -eq 'waiting' -and $s.work -eq 'Collapsed' -and $s.think -eq 'Collapsed') "state=$($s.state) work=$($s.work)"
Check 'the send button is an arrow again' ($s.stop -eq 'Collapsed') "stop=$($s.stop)"
Check 'one sound when Claude finishes' ($s.sounds -eq $sounds + 1) "sounds $sounds -> $($s.sounds)"
Check 'rows on screen match the items' ($s.rows -eq $s.items -and $s.items -eq 6 -and $s.broken -eq 0) "rows=$($s.rows) items=$($s.items) broken=$($s.broken)"
Feed @((UserLine 'next thing'), (ToolLine 'a3' 'Bash' @{ command = 'sleep 100'; description = 'Wait' }), (UserLine '[Request interrupted by user for tool use]'))
$s = Snap
Check 'an interruption shows "Interrupted" and stops "working"' ($s.kinds[-1] -eq 'interrupted' -and $s.state -eq 'waiting') "last=$($s.kinds[-1]) state=$($s.state)"
Feed @((UserLine '<task-notification><task-id>x</task-id></task-notification>'), (UserLine '<command-name>/compact</command-name>'), (UserLine '<local-command-stdout>ok</local-command-stdout>'))
$s2 = Snap
Check 'notes from Claude Code itself are not shown as your messages' ($s2.items -eq $s.items) "items $($s.items) -> $($s2.items)"
Feed @((J @{ type = 'user'; isMeta = $true; message = @{ role = 'user'; content = 'a skill text' } }), (J @{ type = 'user'; isCompactSummary = $true; message = @{ role = 'user'; content = 'summary' } }), (J @{ type = 'assistant'; isSidechain = $true; message = @{ content = @(@{ type = 'text'; text = 'helper talk' }) } }))
$s3 = Snap
Check 'internal entries (skill text, summaries, helper agents) are not shown' ($s3.items -eq $s.items) "items $($s.items) -> $($s3.items)"

'=== A2. Pictures, long entries, titles, notes ==='
Reset-Rig
$big = 'A' * 1500000
$clock = [System.Diagnostics.Stopwatch]::StartNew()
Feed @((UserBlocks @(@{ type = 'image'; source = @{ type = 'base64'; media_type = 'image/png'; data = $big } }, @{ type = 'text'; text = 'look at this screenshot' })))
$s = Snap
$p = RigJson '@{ pictures = [int]$script:chat[0].pictures; label = "$($ui.ChatPanel.Children[0].Children[$ui.ChatPanel.Children[0].Children.Count - 1].Child.Children[0].Text)" } | ConvertTo-Json -Compress'
Check 'a message with a pasted picture (1.5 MB entry) is shown' ($s.items -eq 1 -and $s.texts[0] -eq 'look at this screenshot' -and $s.state -eq 'working') "items=$($s.items) state=$($s.state)"
Check 'and marked as having a picture' ($p.pictures -eq 1 -and $p.label -eq '[Picture]') "pictures=$($p.pictures) label=$($p.label)"
Feed @((UserBlocks @(@{ type = 'image'; source = @{ type = 'base64'; media_type = 'image/png'; data = ('B' * 5000) } }, @{ type = 'image'; source = @{ type = 'base64'; media_type = 'image/png'; data = ('C' * 5000) } })))
$p = RigJson '@{ pictures = [int]$script:chat[1].pictures; text = "$($script:chat[1].text)"; label = "$($ui.ChatPanel.Children[1].Children[$ui.ChatPanel.Children[1].Children.Count - 1].Child.Children[0].Text)" } | ConvertTo-Json -Compress'
Check 'two pictures with no words still show as a message' ($p.pictures -eq 2 -and $p.label -eq '[2 pictures]') "pictures=$($p.pictures) label=$($p.label)"
$long = (1..4000 | ForEach-Object { "output line number $_ of a very long command result" }) -join "`n"
Feed @((ToolLine 'b1' 'Bash' @{ command = 'cat big.txt'; description = 'Print a big file' }), (ResultLine 'b1' $long))
$t = RigJson '$i = $script:chat[2]; @{ done = [bool]$i.done; out = "$($i.output)" } | ConvertTo-Json -Compress'
Check 'a very long result (200 KB) shows its first lines, not a placeholder' ($t.done -and $t.out -like 'output line number 1 of*' -and ($t.out -split "`n").Count -eq 5) "out=$($t.out.Substring(0, [Math]::Min(60, $t.out.Length)))"
Feed @((ToolLine 'b2' 'Read' @{ file_path = 'C:\p\shot.png' }), (J @{ type = 'user'; timestamp = (Stamp); message = @{ role = 'user'; content = @(@{ type = 'tool_result'; tool_use_id = 'b2'; content = @(@{ type = 'image'; source = @{ type = 'base64'; media_type = 'image/png'; data = ('D' * 900000) } }) }) } }))
$t = RigJson '$i = $script:chat[3]; @{ done = [bool]$i.done; out = "$($i.output)" } | ConvertTo-Json -Compress'
Check 'a picture that Claude read (900 KB result) finishes its step' ($t.done -and $t.out -eq '(picture)') "done=$($t.done) out=$($t.out)"
Feed @((J @{ type = 'ai-title'; aiTitle = 'Automatic title' }))
Start-Sleep -Milliseconds 500
Check 'the automatic title is shown at the top' ((Snap).title -eq 'Automatic title') "title=$((Snap).title)"
Feed @((J @{ type = 'custom-title'; customTitle = 'My own name' }))
Start-Sleep -Milliseconds 500
Check 'a name you gave the chat yourself wins' ((Snap).title -eq 'My own name') "title=$((Snap).title)"
$before = (Snap).items
$apiError = J @{ type = 'system'; subtype = 'api_error'; level = 'error'; error = @{ message = 'Connection error.'; formatted = "Can't reach the API server" } }
Feed @($apiError, $apiError, $apiError)
$s = Snap
Check 'a connection problem is shown once as a grey note' ($s.items -eq $before + 1 -and $s.texts[-1] -eq "Can't reach the API server") "items $before -> $($s.items)"
Feed @((J @{ type = 'attachment'; timestamp = (Stamp); attachment = @{ type = 'queued_command'; prompt = @(@{ type = 'text'; text = 'a message sent while busy' }) } }))
$s = Snap
Check 'a message sent while Claude was busy shows when Claude takes it' ($s.kinds[-1] -eq 'user' -and $s.texts[-1] -eq 'a message sent while busy') "last=$($s.texts[-1])"
$n = $s.items
Feed @((J @{ type = 'attachment'; timestamp = (Stamp); attachment = @{ type = 'queued_command'; prompt = '<task-notification><task-id>b1</task-id><status>completed</status></task-notification>' } }))
Check 'a finished background task is not shown as a message of yours' ((Snap).items -eq $n) "items $n -> $((Snap).items)"
Feed @((J @{ type = 'queue-operation'; operation = 'enqueue' }))
Check 'a message typed in VS Code while Claude works shows as waiting' ((Snap).queue -eq 1) "queue=$((Snap).queue)"
Feed @((J @{ type = 'queue-operation'; operation = 'dequeue' }))
Check 'and leaves the waiting area when Claude takes it' ((Snap).queue -eq 0) "queue=$((Snap).queue)"
Feed @((J @{ type = 'assistant'; timestamp = (Stamp); message = @{ model = 'claude-fable-5-1'; stop_reason = 'tool_use'; content = @(@{ type = 'tool_use'; id = 'b3'; name = 'mcp__claude_ai_Figma__get_screenshot'; input = @{ nodeId = '1:2' } }) } }))
$t = RigJson '$i = $script:chat[$script:chat.Count - 1]; @{ name = "$($i.name)"; text = "$($i.text)"; model = "$($live.model)" } | ConvertTo-Json -Compress'
Check 'a connector tool is named plainly' ($t.name -eq 'Figma' -and $t.text -eq 'Figma: get screenshot') "name=$($t.name) text=$($t.text)"
Check 'the model name is read from the record' ($t.model -eq 'Fable 5.1') "model=$($t.model)"
Check 'nothing was written to the error log' ((ErrSize) -eq $err0) "error log grew by $((ErrSize) - $err0) bytes"

'=== A3. Entries that arrive in pieces ==='
Reset-Rig
$line = SayLine 'A reply that arrives in two pieces.' 'tool_use'
$bytes = $script:utf8.GetBytes($line)
$stream = [System.IO.File]::Open($script:rigRecord, 'Append', 'Write', 'ReadWrite'); $stream.Write($bytes, 0, 40); $stream.Dispose()
Start-Sleep -Milliseconds 500
Check 'half an entry shows nothing yet' ((Snap).items -eq 0) "items=$((Snap).items)"
$stream = [System.IO.File]::Open($script:rigRecord, 'Append', 'Write', 'ReadWrite'); $stream.Write($bytes, 40, $bytes.Length - 40); $stream.Dispose()
Start-Sleep -Milliseconds 700
$s = Snap
Check 'a whole entry with no line break after it is shown at once' ($s.items -eq 1 -and $s.texts[0] -eq 'A reply that arrives in two pieces.') "items=$($s.items)"
$stream = [System.IO.File]::Open($script:rigRecord, 'Append', 'Write', 'ReadWrite'); $stream.WriteByte(10); $stream.Dispose()
Feed @((SayLine 'Second reply.' 'tool_use'))
$s = Snap
Check 'and is not shown twice when its line break arrives' ($s.items -eq 2 -and $s.texts[1] -eq 'Second reply.') "items=$($s.items): $($s.texts -join ' | ')"
# A letter that takes three bytes, cut in the middle by two separate writes.
$odd = SayLine ('Price ' + [char]0x20B9 + '500 and a dash ' + [char]0x2014 + ' done ' + [char]0x2713) 'tool_use'
$bytes = $script:utf8.GetBytes($odd + "`n")
$cutAt = [Array]::IndexOf($bytes, [byte]0xE2) + 1
$stream = [System.IO.File]::Open($script:rigRecord, 'Append', 'Write', 'ReadWrite'); $stream.Write($bytes, 0, $cutAt); $stream.Dispose()
Start-Sleep -Milliseconds 400
$stream = [System.IO.File]::Open($script:rigRecord, 'Append', 'Write', 'ReadWrite'); $stream.Write($bytes, $cutAt, $bytes.Length - $cutAt); $stream.Dispose()
[void](Settle)
$got = (Rig '$t = $script:chat[$script:chat.Count - 1].text; ($t.ToCharArray() | ForEach-Object { [int]$_ }) -join ","').Trim()
$want = (('Price ' + [char]0x20B9 + '500 and a dash ' + [char]0x2014 + ' done ' + [char]0x2713).ToCharArray() | ForEach-Object { [int]$_ }) -join ','
Check 'a special letter split across two writes arrives whole' ($got -eq $want) "got $got"
# Many entries written in one go.
$burst = 1..40 | ForEach-Object { ToolLine "c$_" 'Read' @{ file_path = "C:\p\file$_.dart" } }
Feed $burst
$s = Snap
Check 'forty entries written at once are all shown, in order' ($s.items -eq 43 -and $s.rows -eq 43) "items=$($s.items) rows=$($s.rows)"
Add-Record @('this is not json at all', '{"type":"assistant","message":{"content":[{"type":"text","text":"broken', '{}', '[]', 'null', '12345', '""')
Feed @((SayLine 'Still alive after nonsense.'))
$s = Snap
Check 'nonsense lines are skipped and the next entry still shows' ($s.texts[-1] -eq 'Still alive after nonsense.' -and $s.items -eq 44) "items=$($s.items) last=$($s.texts[-1])"
Check 'nothing was written to the error log' ((ErrSize) -eq $err0) "error log grew by $((ErrSize) - $err0) bytes: $(if (Test-Path $errLog) { Get-Content $errLog -Tail 2 })"

'=== A4. Following the newest line ==='
Reset-Rig
Feed @((UserLine 'start'))
Feed (1..14 | ForEach-Object { ToolLine "d$_" 'Bash' @{ command = "echo $_"; description = "Step number $_" }; ResultLine "d$_" "result $_" })
$s = Snap
Check 'the conversation is long enough to scroll' ($s.scrollable -gt 300) "scrollable=$($s.scrollable)"
Check 'it sits at the newest line' (AtEnd $s) "offset=$($s.offset) of $($s.scrollable)"
Feed @((ToolLine 'd20' 'Bash' @{ command = 'echo new'; description = 'One more step' }))
$s = Snap
Check 'a new step keeps the newest line in view' (AtEnd $s) "offset=$($s.offset) of $($s.scrollable)"
Feed @((ResultLine 'd20' "many`nlines`nof`nresult"))
$s = Snap
Check 'a result that makes a step taller keeps the end in view' (AtEnd $s) "offset=$($s.offset) of $($s.scrollable)"
Feed @((SayLine ("A long reply. " * 60) 'tool_use'))
$s = Snap
Check 'a reply being written out keeps the end in view' (AtEnd $s) "offset=$($s.offset) of $($s.scrollable)"
# Scroll up to read.
[void](Rig '$ui.ClaudeScroll.ScrollToVerticalOffset(120); $ui.ClaudeScroll.UpdateLayout(); "ok"'); Start-Sleep -Milliseconds 300
$s = Snap
Check 'scrolling up stops the following' ($s.offset -eq 120 -and -not $s.stick) "offset=$($s.offset) stick=$($s.stick)"
Feed @((ToolLine 'd21' 'Bash' @{ command = 'echo x'; description = 'A step while you read' }), (ResultLine 'd21' 'x'))
$s = Snap
Check 'new steps do not move the view while you read further up' ($s.offset -eq 120) "offset=$($s.offset)"
Feed @((SayLine 'A reply while you read.' 'tool_use'))
Check 'a new reply does not move it either' ((Snap).offset -eq 120) "offset=$((Snap).offset)"
Start-Sleep -Milliseconds 1500
Check 'it still has not moved a moment later' ((Snap).offset -eq 120) "offset=$((Snap).offset)"
# The wheel.
$wheel = @'
$e = [System.Windows.Input.MouseWheelEventArgs]::new([System.Windows.Input.Mouse]::PrimaryDevice, 0, {0})
$e.RoutedEvent = [System.Windows.UIElement]::PreviewMouseWheelEvent
{1}.RaiseEvent($e); $ui.ClaudeScroll.UpdateLayout(); "$([bool]$e.Handled)"
'@
[void](Rig ($wheel -f -120, '$ui.ClaudeScroll'))
Check 'one notch of the wheel down scrolls 48' ((Snap).offset -eq 168) "offset=$((Snap).offset)"
[void](Rig ($wheel -f 240, '$ui.ClaudeScroll'))
Check 'two notches up scroll back 96' ((Snap).offset -eq 72) "offset=$((Snap).offset)"
# The wheel over a text box inside the conversation (these used to swallow it).
$handled = (Rig ($wheel -f -120, '(& $chatBoxes)[3]')).Trim()
Check 'the wheel works with the pointer on a piece of text' ((Snap).offset -eq 120 -and $handled -eq 'True') "offset=$((Snap).offset) handled=$handled"
[void](Rig '$ui.ClaudeScroll.ScrollToEnd(); $ui.ClaudeScroll.UpdateLayout(); "ok"'); Start-Sleep -Milliseconds 300
Check 'scrolling back to the end turns following on again' ((Snap).stick) "stick=$((Snap).stick)"
Feed @((ToolLine 'd22' 'Bash' @{ command = 'echo y'; description = 'Back at the end' }))
$s = Snap
Check 'and the next step is followed' (AtEnd $s) "offset=$($s.offset) of $($s.scrollable)"
# Nearly at the end (the last line still in view) also follows.
[void](Rig '$ui.ClaudeScroll.ScrollToVerticalOffset($ui.ClaudeScroll.ScrollableHeight - 25); $ui.ClaudeScroll.UpdateLayout(); "ok"'); Start-Sleep -Milliseconds 300
Feed @((ResultLine 'd22' 'y'))
$s = Snap
Check 'with the last line still in view it keeps following' (AtEnd $s) "offset=$($s.offset) of $($s.scrollable)"
Feed @((UserLine 'thinking should appear'))
$s = Snap
Check '"Thinking..." appearing under the last line stays in view' ((AtEnd $s) -and $s.think -eq 'Visible') "offset=$($s.offset) of $($s.scrollable) think=$($s.think)"
Feed @((J @{ type = 'queue-operation'; operation = 'enqueue' }))
$s = Snap
Check 'a waiting message appearing stays in view' ((AtEnd $s) -and $s.queue -eq 1) "offset=$($s.offset) of $($s.scrollable)"
# Making the window smaller or larger keeps the end in view.
$size = (Rig '"$($window.Width)|$($window.Height)"').Trim() -split '\|'
[void](Rig '$window.Height = $window.Height + 90; $ui.ClaudeScroll.UpdateLayout(); "ok"'); Start-Sleep -Milliseconds 700
$s = Snap
Check 'a taller window still shows the end' (AtEnd $s) "offset=$($s.offset) of $($s.scrollable)"
[void](Rig "`$window.Height = $($size[1]); `$ui.ClaudeScroll.UpdateLayout(); 'ok'"); Start-Sleep -Milliseconds 700
$s = Snap
Check 'back to the smaller window still shows the end' (AtEnd $s) "offset=$($s.offset) of $($s.scrollable)"

'=== A5. Drawing only what changed ==='
Reset-Rig
Feed @((UserLine 'go'), (ThinkLine), (ToolLine 'e1' 'Bash' @{ command = 'one'; description = 'First' }), (ResultLine 'e1' 'r1'), (ToolLine 'e2' 'Bash' @{ command = 'two'; description = 'Second' }))
# Remember the rows that are on screen; unchanged rows must stay the very same objects.
[void](Rig '$script:rigRows = @($ui.ChatPanel.Children); "ok"')
Feed @((ResultLine 'e2' 'r2'), (ToolLine 'e3' 'Read' @{ file_path = 'C:\p\a.dart' }))
$same = RigJson '$now = @($ui.ChatPanel.Children); @{ r0 = [object]::ReferenceEquals($now[0], $script:rigRows[0]); r1 = [object]::ReferenceEquals($now[1], $script:rigRows[1]); r2 = [object]::ReferenceEquals($now[2], $script:rigRows[2]); r3 = [object]::ReferenceEquals($now[3], $script:rigRows[3]); count = $now.Count; all = [bool]$script:drewAll } | ConvertTo-Json -Compress'
Check 'earlier rows are left alone when a step finishes' ($same.r0 -and $same.r1 -and $same.r2) "kept: $($same.r0) $($same.r1) $($same.r2)"
Check 'only the step that finished is drawn again' (-not $same.r3 -and $same.count -eq 5 -and -not $same.all) "row3 same=$($same.r3) count=$($same.count) all=$($same.all)"
# The grey line of the timeline.
$lines = RigJson '$o = for ($i = 0; $i -lt $ui.ChatPanel.Children.Count; $i++) { $r = $ui.ChatPanel.Children[$i]; if ($r -is [System.Windows.Controls.Grid]) { $l = $r.Children[0]; "$i|$($l.Margin.Top)|$($l.VerticalAlignment)|$($l.Height)" } else { "$i|none" } }; ConvertTo-Json @($o) -Compress'
Check 'the timeline line starts under the first dot' ($lines[1] -eq '1|20|Stretch|NaN') $lines[1]
Check 'runs through the rows in between' ($lines[2] -eq '2|0|Stretch|NaN' -and $lines[3] -eq '3|0|Stretch|NaN') "$($lines[2]) $($lines[3])"
Check 'and stops at the last dot while a step runs' ($lines[4] -eq '4|0|Top|18') $lines[4]
Check 'your own message has no timeline line' ($lines[0] -eq '0|none') $lines[0]
Feed @((ResultLine 'e3' 'file text'))
Start-Sleep -Milliseconds 600
$last = (Rig '$l = $ui.ChatPanel.Children[4].Children[0]; "$($l.VerticalAlignment)|$($l.Height)|$($ui.ThinkRow.Visibility)"').Trim()
Check 'while "Thinking..." shows, the line carries on down to it' ($last -eq 'Stretch|NaN|Visible') $last
Feed @((SayLine 'Done.'))
Start-Sleep -Milliseconds 600
$last = RigJson '$o = foreach ($i in 4, 5) { $l = $ui.ChatPanel.Children[$i].Children[0]; "$($l.Margin.Top)|$($l.VerticalAlignment)|$($l.Height)" }; ConvertTo-Json @($o) -Compress'
Check 'when a reply follows, the earlier line runs on and the reply ends it' ($last[0] -eq '0|Stretch|NaN' -and $last[1] -eq '0|Top|24') "$($last -join '  ')"
# A long message of yours: folded, and opened in place.
$longText = ('This is a long message of mine that goes on and on. ' * 12).Trim()
Feed @((UserLine $longText))
[void](Rig '$script:rigRows = @($ui.ChatPanel.Children); "ok"')
$m = RigJson '$row = $ui.ChatPanel.Children[$ui.ChatPanel.Children.Count - 1]; $box = $row.Children[$row.Children.Count - 1]; $block = $box.Child.Children[0]; @{ max = "$($block.MaxHeight)"; fade = [bool]$block.OpacityMask; cursor = "$($box.Cursor)" } | ConvertTo-Json -Compress'
Check 'a long message of yours is folded to three lines with a fade' ($m.max -eq '57' -and $m.fade -and $m.cursor -eq 'Hand') "max=$($m.max) fade=$($m.fade) cursor=$($m.cursor)"
$m = RigJson @'
$row = $ui.ChatPanel.Children[$ui.ChatPanel.Children.Count - 1]; $box = $row.Children[$row.Children.Count - 1]; $block = $box.Child.Children[0]
$press = [System.Windows.Input.MouseButtonEventArgs]::new([System.Windows.Input.Mouse]::PrimaryDevice, 0, [System.Windows.Input.MouseButton]::Left)
$press.RoutedEvent = [System.Windows.UIElement]::PreviewMouseLeftButtonDownEvent
$box.RaiseEvent($press)
$now = @($ui.ChatPanel.Children); $kept = $true; for ($i = 0; $i -lt $now.Count; $i++) { if (-not [object]::ReferenceEquals($now[$i], $script:rigRows[$i])) { $kept = $false } }
@{ max = "$($block.MaxHeight)"; fade = [bool]$block.OpacityMask; kept = $kept; dirty = [bool]$script:chatDirty; open = [bool]$script:chat[$script:chat.Count - 1].open } | ConvertTo-Json -Compress
'@
Check 'a click opens it fully' ($m.max -eq 'Infinity' -and -not $m.fade -and $m.open) "max=$($m.max) fade=$($m.fade)"
Check 'without drawing anything else again' ($m.kept -and -not $m.dirty) "rows kept=$($m.kept) redraw asked=$($m.dirty)"
# Resizing.
Feed @((SayLine "A table:`n`n| A | B |`n|---|---|`n| 1 | 2 |" 'tool_use'), (SayLine 'No table here.' 'tool_use'))
[void](Rig '$script:rigRows = @($ui.ChatPanel.Children); "ok"')
[void](Rig '$window.Width = $window.Width + 40; "ok"'); Start-Sleep -Milliseconds 1100
$r = RigJson '$now = @($ui.ChatPanel.Children); $n = $now.Count; $kept = 0; for ($i = 0; $i -lt $n; $i++) { if ([object]::ReferenceEquals($now[$i], $script:rigRows[$i])) { $kept++ } }; @{ n = $n; kept = $kept; tableRowSame = [object]::ReferenceEquals($now[$n - 2], $script:rigRows[$n - 2]); all = [bool]$script:drewAll; hasTable = [bool]$script:chat[$n - 2].hasTable } | ConvertTo-Json -Compress'
Check 'after a resize only the reply with a table is drawn again' ($r.kept -eq $r.n - 1 -and -not $r.tableRowSame -and -not $r.all -and $r.hasTable) "kept $($r.kept) of $($r.n), table row same=$($r.tableRowSame), all=$($r.all)"
[void](Rig "`$window.Width = $($size[0]); 'ok'"); Start-Sleep -Milliseconds 900
# The reply being written out, and a second reply arriving in the middle of it.
Reset-Rig
$first = 'First reply. ' * 400
Add-Record @((SayLine $first 'tool_use')); Start-Sleep -Milliseconds 90
Add-Record @((SayLine 'Second reply, short.' 'tool_use'))
[void](Settle)
$t = RigJson @'
$read = { param($row) $box = $row.Children[2].Children[$row.Children[2].Children.Count - 1].Children[0]; (New-Object System.Windows.Documents.TextRange($box.Document.ContentStart, $box.Document.ContentEnd)).Text.Trim() }
@{ a = (& $read $ui.ChatPanel.Children[0]).Length; b = (& $read $ui.ChatPanel.Children[1]); typing = [bool]$script:typingItem } | ConvertTo-Json -Compress
'@
Check 'a reply still being written is shown in full when the next one arrives' ($t.a -eq $first.Trim().Length) "shown $($t.a) of $($first.Trim().Length) letters"
Check 'and the newer reply is written out to its end' ($t.b -eq 'Second reply, short.' -and -not $t.typing) "b='$($t.b)' typing=$($t.typing)"
Check 'nothing was written to the error log' ((ErrSize) -eq $err0) "error log grew by $((ErrSize) - $err0) bytes: $(if (Test-Path $errLog) { Get-Content $errLog -Tail 2 })"

'=== A6. Random storm: 400 entries in random order ==='
Reset-Rig
$rand = New-Object System.Random 20261010
$open = New-Object System.Collections.Generic.List[string]; $n = 0; $expectItems = 0
$kinds = 'tool', 'tool', 'tool', 'result', 'result', 'result', 'say', 'think', 'user', 'queue', 'interrupt', 'junk', 'title', 'ask'
for ($round = 0; $round -lt 40; $round++) {
    $batch = New-Object System.Collections.Generic.List[string]
    for ($k = 0; $k -lt 10; $k++) {
        $n++
        switch ($kinds[$rand.Next($kinds.Count)]) {
            'tool' { $id = "s$n"; $open.Add($id); $name = ('Bash', 'PowerShell', 'Read', 'Edit', 'Write', 'Grep', 'Glob', 'Agent', 'WebFetch')[$rand.Next(9)]; $batch.Add((ToolLine $id $name @{ command = "cmd $n`nsecond line"; description = "Step $n"; file_path = "C:\p\f$n.dart"; old_string = "old $n`nsame"; new_string = "new $n`nsame`nmore"; content = "w1`nw2`nw3`nw4`nw5"; pattern = 'abc' })) }
            'result' { if ($open.Count) { $at = $rand.Next($open.Count); $id = $open[$at]; $open.RemoveAt($at); if ($rand.Next(4) -eq 0) { $batch.Add((ResultLine $id "failed $n" -Failed)) } else { $batch.Add((ResultLine $id ("line`n" * $rand.Next(1, 9)))) } } else { $batch.Add((ThinkLine)) } }
            'say' { $batch.Add((SayLine ("Reply $n with **bold** and ``code``. " * $rand.Next(1, 30)) $(if ($rand.Next(3) -eq 0) { 'end_turn' } else { 'tool_use' }))) }
            'think' { $batch.Add((ThinkLine)) }
            'user' { $batch.Add((UserLine ("Message $n " * $rand.Next(1, 40)))) }
            'queue' { $batch.Add((J @{ type = 'queue-operation'; operation = $(if ($rand.Next(2)) { 'enqueue' } else { 'dequeue' }) })) }
            'interrupt' { $batch.Add((UserLine '[Request interrupted by user]')) }
            'junk' { $batch.Add(('{"type":"assistant","message":{"content":[{"type":"text","te', 'garbage', '{"type":"user"}', '{"type":"assistant","message":null}', '{"type":"user","message":{"content":null}}', '{"type":"assistant","message":{"content":[null,{"type":"tool_use"}]}}')[$rand.Next(6)]) }
            'title' { $batch.Add((J @{ type = 'ai-title'; aiTitle = "Title $n" })) }
            'ask' { $id = "s$n"; $open.Add($id); $batch.Add((ToolLine $id 'AskUserQuestion' @{ questions = @(@{ question = "Question $n?"; header = 'Q'; multiSelect = $false; options = @(@{ label = 'Yes'; description = 'y' }, @{ label = 'No'; description = 'n' }) }) })) }
        }
    }
    Add-Record $batch.ToArray()
    Start-Sleep -Milliseconds ($rand.Next(20, 160))
    if ($round % 4 -eq 3) {
        [void](Settle 15000)
        $s = Snap
        Check "storm round $($round + 1): rows match items" ($s.rows -eq $s.items) "rows=$($s.rows) items=$($s.items)"
        Check "storm round $($round + 1): every row could be drawn" ($s.broken -eq 0) "broken=$($s.broken)"
        Check "storm round $($round + 1): never more than 110 items kept" ($s.items -le 110) "items=$($s.items)"
        Check "storm round $($round + 1): still at the newest line" (AtEnd $s) "offset=$($s.offset) of $($s.scrollable)"
        Check "storm round $($round + 1): no error logged" ((ErrSize) -eq $err0) "error log: $(if (Test-Path $errLog) { Get-Content $errLog -Tail 1 })"
    }
}
# Close whatever is still open and end the turn: the player must end up waiting.
Feed @($open | ForEach-Object { ResultLine $_ 'closing' })
Feed @((SayLine 'Storm over.'))
Start-Sleep -Milliseconds 700
$s = Snap
Check 'after the storm the last reply is the last row and the player is waiting' ($s.texts[-1] -eq 'Storm over.' -and $s.state -eq 'waiting' -and $s.rows -eq $s.items) "last=$($s.texts[-1]) state=$($s.state)"
Check 'and no question box is left on screen' (-not $s.question) "question=$($s.question)"
# Every row's dot colour must agree with its item, and every row must be the right kind of thing.
$agree = RigJson @'
$bad = 0; $n = $script:chat.Count
for ($i = 0; $i -lt $n; $i++) {
    $it = $script:chat[$i]; $row = $ui.ChatPanel.Children[$i]
    if ($it.kind -eq 'user') { if (-not ($row -is [System.Windows.Controls.StackPanel])) { $bad++ } }
    elseif ($it.kind -eq 'interrupted') { if (-not ($row -is [System.Windows.Controls.TextBlock])) { $bad++ } }
    else {
        if (-not ($row -is [System.Windows.Controls.Grid])) { $bad++; continue }
        $want = if ($it.kind -eq 'tool' -and $it.failed) { '#FFC74E39' } elseif ($it.kind -eq 'tool' -and $it.done) { '#FF74C991' } else { '#FF9A9A9A' }
        if ("$($row.Children[1].Fill.Color)" -ne $want) { $bad++ }
    }
}
@{ bad = $bad; n = $n } | ConvertTo-Json -Compress
'@
Check "after the storm all $($agree.n) rows are the right kind with the right dot colour" ($agree.bad -eq 0) "$($agree.bad) rows wrong"
Summary 'part A'
$script:failList | ForEach-Object { "   FAILED: $_" }
