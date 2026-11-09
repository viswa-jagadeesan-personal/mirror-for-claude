# Behaviour tests, part B: sending, questions, switching chats, links, text
# formatting, selection, speed and memory. Run against the TEST copy.
param([switch]$ShowPass, [switch]$SkipSlow)
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
function ErrSize { if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 } }
$bridge = Join-Path $script:rigHome 'bridge'
$requestFile = Join-Path $bridge 'request.json'; $ackFile = Join-Path $bridge 'ack.json'; $aliveFile = Join-Path $bridge 'alive.1.json'

function Reset-Rig {
    Reset-Record
    [void](Rig @'
$script:chat.Clear(); $script:tools.Clear(); $script:queued.Clear(); $script:queuedCommands.Clear(); $script:waitingInRecord = 0; & $renderQueue
$script:typingItem = $null; $script:forceFull = $true; $script:chatDirty = $true; $script:dirtyRows.Clear()
$live.state = 'waiting'; $live.activity = ''; $live.toolPending = $false; $live.asking = $false; $live.prevStamp = $null
$live.offset = 0; $live.seenLength = [long]-1; $live.skipFirst = $false; $live.title = ''; $live.customTitle = ''; $live.lastChange = Get-Date; $live.newSession = $null
$script:loadingHistory = $false; $script:question = $null; $script:hookId = $null; $script:stick = $true; $script:pending = $null; $script:keyLog.Clear()
$script:selUntil = [datetime]::MinValue; $script:selDragging = $false; $script:lastState = ''; $script:sounds = 0; $script:attachments.Clear(); & $showAttachments; $ui.MessageInput.Text = ''
$script:browseWeb = $false; $script:fakeFront = $false; $script:queueIdleAt = $null
& $say ''; 'ok'
'@)
    Remove-Item $requestFile, $ackFile -ErrorAction SilentlyContinue -Confirm:$false
    Start-Sleep -Milliseconds 250
}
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
    think = "$($ui.ThinkRow.Visibility)"; work = "$($ui.WorkRow.Visibility)"; asking = [bool]$live.asking
    offset = [int]$ui.ClaudeScroll.VerticalOffset; scrollable = [int]$ui.ClaudeScroll.ScrollableHeight; stick = [bool]$script:stick
    status = "$($ui.MessageStatus.Text)"; queue = $ui.QueuePanel.Children.Count; queueTexts = @($ui.QueuePanel.Children | ForEach-Object { "$($_.Child.Text)" })
    sounds = [int]$script:sounds; box = "$($ui.MessageInput.Text)"; pending = [bool]$script:pending; keys = @($script:keyLog | ForEach-Object { "$_" })
    question = ($ui.QuestionScroll.Visibility -eq 'Visible' -and $ui.QuestionPanel.Children.Count -gt 0); attach = $script:attachments.Count
    early = @($script:chat | Where-Object { $_.early }).Count; path = "$($live.path)"; mode = "$($ui.ModeText.Text)"
} | ConvertTo-Json -Compress -Depth 4
'@
}
function AtEnd($s) { $s.offset -ge $s.scrollable - 2 }
# The add-on's side of sending: it says it is running, takes the request and answers.
function Alive { [System.IO.File]::WriteAllText($aliveFile, '{"version":"test"}') }
function Take-Request([int]$ms = 3000) {
    $until = (Get-Date).AddMilliseconds($ms)
    while ((Get-Date) -lt $until) {
        if (Test-Path $requestFile) { try { $r = [System.IO.File]::ReadAllText($requestFile) | ConvertFrom-Json; [System.IO.File]::Delete($requestFile); return $r } catch { } }
        Start-Sleep -Milliseconds 30
    }
    $null
}
function Answer($id, $ok = $true, $problem = '') { [System.IO.File]::WriteAllText($ackFile, (J @{ id = $id; ok = $ok; error = $problem })) }
function Type-And-Send($text) { [void](Rig "`$ui.MessageInput.Text = @'`n$text`n'@; & `$sendMessage; 'ok'") }
$err0 = ErrSize

'=== B1. Sending a message ==='
Reset-Rig
Remove-Item (Join-Path $bridge 'alive.*.json') -ErrorAction SilentlyContinue -Confirm:$false
Type-And-Send 'hello there'
$s = Snap
Check 'with VS Code closed, sending explains why it cannot' ($s.status -like 'VS Code is closed*' -and $s.box -eq 'hello there' -and -not $s.pending) "status='$($s.status)' box='$($s.box)'"
Check 'and your text stays in the box' ($s.items -eq 0) "items=$($s.items)"
Alive
[void](Rig '$script:fakeFront = $true; "ok"')
Type-And-Send 'hello there'
$req = Take-Request
$s = Snap
Check 'the message is handed to VS Code' ($req -and $req.text -eq 'hello there') "request text='$($req.text)'"
Check 'it shows in the conversation at once, before VS Code answers' ($s.items -eq 1 -and $s.kinds[0] -eq 'user' -and $s.texts[0] -eq 'hello there' -and $s.early -eq 1) "items=$($s.items) early=$($s.early)"
Check 'the box is emptied and the player shows working' ($s.box -eq '' -and $s.state -eq 'working') "box='$($s.box)' state=$($s.state)"
Type-And-Send 'second one too soon'
$s = Snap
Check 'a second Enter while the first is still on its way says so' ($s.status -like 'Still sending*' -and $s.box -eq 'second one too soon') "status='$($s.status)'"
Answer $req.id
[void](Wait-Rig '-not $script:pending' 3000)
$s = Snap
Check 'when VS Code has the text, Enter is pressed there' (($s.keys -join ';') -match '0x0D') "keys: $($s.keys -join ';')"
Check 'and the status line is cleared' ($s.status -eq '' -and -not $s.pending) "status='$($s.status)'"
[void](Rig '$ui.MessageInput.Text = ""; "ok"')
Feed @((UserLine 'hello there'))
$s = Snap
Check 'the same message arriving from the record is not shown twice' ($s.items -eq 1 -and $s.early -eq 0) "items=$($s.items) early=$($s.early)"
Feed @((SayLine 'Hi!'))
Alive; Type-And-Send 'hello there'
$req = Take-Request; Answer $req.id; [void](Wait-Rig '-not $script:pending' 3000)
Feed @((UserLine 'hello there'))
$s = Snap
Check 'sending the same words again later is a new message' ($s.items -eq 3 -and $s.kinds[2] -eq 'user') "items=$($s.items): $($s.kinds -join ',')"
Feed @((SayLine 'Hi again!'))
# What is already in Claude's box gets glued in front of the text in VS Code's copy.
Alive; Type-And-Send 'the tail of it'
$req = Take-Request; Answer $req.id; [void](Wait-Rig '-not $script:pending' 3000)
Feed @((UserLine 'some earlier words the tail of it'))
$s = Snap
Check 'a message that gained words in VS Code replaces the early copy' ($s.items -eq 5 -and $s.texts[4] -eq 'some earlier words the tail of it') "items=$($s.items) last='$($s.texts[-1])'"
Feed @((SayLine 'OK.'))

'=== B2. Sending that fails ==='
Reset-Rig; Alive
[void](Rig '$script:fakeFront = $false; "ok"')
Type-And-Send 'will not get through'
$req = Take-Request; Answer $req.id
[void](Wait-Rig '-not $script:pending' 4000)
$s = Snap
Check 'if another window takes the keyboard, nothing is sent and it says so' ($s.status -like 'Could not send*' -and ($s.keys -join ';') -notmatch '0x0D') "status='$($s.status)' keys=$($s.keys -join ';')"
Check 'your text is put back in the box' ($s.box -eq 'will not get through') "box='$($s.box)'"
Check 'the message is taken off the conversation again and the player is not "working"' ($s.items -eq 0 -and $s.state -eq 'waiting') "items=$($s.items) state=$($s.state)"
[void](Rig '$script:fakeFront = $true; $ui.MessageInput.Text = ""; "ok"')
Alive; Type-And-Send 'add-on reports a problem'
$req = Take-Request; Answer $req.id $false 'command not found'
[void](Wait-Rig '-not $script:pending' 4000)
$s = Snap
Check 'a problem reported by VS Code is shown and the text is kept' ($s.status -like '*command not found*' -and $s.box -eq 'add-on reports a problem' -and $s.items -eq 0) "status='$($s.status)' box='$($s.box)'"
[void](Rig '$ui.MessageInput.Text = ""; "ok"')
Alive; Type-And-Send '   '
Check 'an empty message is not sent' (-not (Snap).pending -and -not (Test-Path $requestFile)) "pending=$((Snap).pending)"
# An answer for some other message must be ignored.
Alive; Type-And-Send 'real one'
$req = Take-Request; Answer 'some-other-id'
Start-Sleep -Milliseconds 500
Check 'an answer meant for another message is ignored' ((Snap).pending) "pending=$((Snap).pending)"
Answer $req.id; [void](Wait-Rig '-not $script:pending' 3000)
Check 'and the right answer completes it' (-not (Snap).pending -and ((Snap).keys -join ';') -match '0x0D') "pending=$((Snap).pending)"
if (-not $SkipSlow) {
    Reset-Rig; Alive
    Type-And-Send 'nobody answers'
    [void](Take-Request)
    1..13 | ForEach-Object { Alive; Start-Sleep -Seconds 1 }
    $s = Snap
    Check 'if VS Code never answers, it gives up after 12 seconds and says so' (-not $s.pending -and $s.status -like 'VS Code did not answer*' -and $s.box -eq 'nobody answers') "pending=$($s.pending) status='$($s.status)'"
}

'=== B3. Messages while Claude is working ==='
Reset-Rig; Alive
[void](Rig '$script:fakeFront = $true; "ok"')
Feed @((UserLine 'start a long task'), (ToolLine 'q1' 'Bash' @{ command = 'sleep'; description = 'Long step' }))
Type-And-Send 'do this next'
$req = Take-Request; Answer $req.id; [void](Wait-Rig '-not $script:pending' 3000)
$s = Snap
Check 'a message sent while Claude works waits under the conversation' ($s.queue -eq 1 -and $s.queueTexts[0] -eq 'do this next' -and $s.items -eq 2) "queue=$($s.queue) items=$($s.items)"
Check 'and the end of the conversation stays in view' (AtEnd $s) "offset=$($s.offset) of $($s.scrollable)"
Feed @((J @{ type = 'queue-operation'; operation = 'enqueue' }))
Check 'the record noting it does not show it a second time' ((Snap).queue -eq 1) "queue=$((Snap).queue)"
Feed @((ResultLine 'q1' 'done'), (J @{ type = 'queue-operation'; operation = 'dequeue' }), (J @{ type = 'attachment'; timestamp = (Stamp); attachment = @{ type = 'queued_command'; prompt = @(@{ type = 'text'; text = 'do this next' }) } }))
$s = Snap
Check 'when Claude takes it, it moves into the conversation' ($s.queue -eq 0 -and $s.kinds[-1] -eq 'user' -and $s.texts[-1] -eq 'do this next') "queue=$($s.queue) last=$($s.texts[-1])"
# A slash command while working is named, not shown as "typed in VS Code".
Alive; Type-And-Send '/compact'
$req = Take-Request; Answer $req.id; [void](Wait-Rig '-not $script:pending' 3000)
Feed @((J @{ type = 'queue-operation'; operation = 'enqueue' }))
$s = Snap
Check 'a slash command sent while working is shown by its name' ($s.queue -eq 1 -and $s.queueTexts[0] -eq '/compact') "queue=$($s.queue) text='$($s.queueTexts[0])'"
Feed @((SayLine 'Finished the task.'))
$s = Snap
Check 'at the end of the turn nothing is left waiting' ($s.queue -eq 0) "queue=$($s.queue)"
# The stop square.
Feed @((UserLine 'another task'), (ToolLine 'q2' 'Bash' @{ command = 'sleep'; description = 'Long step' }))
Alive
[void](Rig '$script:keyLog.Clear(); $ui.MessageInput.Text = ""; & $stopClaude; "ok"')
$req = Take-Request; Answer $req.id; Start-Sleep -Milliseconds 500
$s = Snap
Check 'the stop square presses Esc in Claude''s box' (($s.keys -join ';') -match '0x1B' -and $s.status -eq 'Asked Claude to stop.') "keys=$($s.keys -join ';') status='$($s.status)'"
Check 'stopping sends no text' ($req.text -eq '') "text='$($req.text)'"
Feed @((UserLine '[Request interrupted by user for tool use]'))
# The mode switch.
[void](Rig '$live.mode = "Manual"; $ui.ModeText.Text = "Manual"; $script:keyLog.Clear(); & $stopClaude "mode"; "ok"'); Alive
$req = Take-Request; Answer $req.id; Start-Sleep -Milliseconds 500
$s = Snap
Check 'clicking the mode presses Shift+Tab in Claude''s box' (($s.keys -join ';') -match '0x10.*0x09') "keys=$($s.keys -join ';')"
Check 'and shows the next mode' ($s.mode -eq 'Edit automatically') "mode=$($s.mode)"
if (-not $SkipSlow) {
    # A waiting message that never arrives does not stay for ever.
    Reset-Rig; Alive
    [void](Rig '$script:fakeFront = $true; "ok"')
    Feed @((UserLine 'task'), (ToolLine 'q3' 'Bash' @{ command = 'x'; description = 'Step' }))
    Type-And-Send 'taken back in VS Code'
    $req = Take-Request; Answer $req.id; [void](Wait-Rig '-not $script:pending' 3000)
    Feed @((ResultLine 'q3' 'ok'), (SayLine 'Done.'))
    Check 'a waiting message is still there right after the turn ends' ((Snap).queue -eq 1) "queue=$((Snap).queue)"
    Start-Sleep -Seconds 14
    Check 'if Claude never takes it, it leaves the waiting area after a moment' ((Snap).queue -eq 0) "queue=$((Snap).queue)"
}

'=== B4. Attachments and the box ==='
Reset-Rig; Alive
[void](Rig '$script:fakeFront = $true; "ok"')
$f1 = Join-Path $script:rigRoot 'build.ps1'; $f2 = Join-Path $script:rigRoot 'lib.ps1'
[void](Rig "& `$addFiles @('$f1', '$f2', '$f1', 'C:\nope\missing.txt'); 'ok'")
$s = Snap
Check 'files are attached once each, missing ones left out' ($s.attach -eq 2) "attached=$($s.attach)"
Type-And-Send 'look at these'
$req = Take-Request; Answer $req.id; [void](Wait-Rig '-not $script:pending' 3000)
Check 'the message lists the attached files for Claude' ($req.text -like "look at these*Attached from Mirror for Claude*- $f1*- $f2*") "text=$($req.text -replace "`n", ' / ')"
Check 'and the attachments are cleared after sending' ((Snap).attach -eq 0) "attached=$((Snap).attach)"
Feed @((SayLine 'Seen.'))
[void](Rig "& `$addFiles @('$f1'); 'ok'")
Alive; Type-And-Send ''
$req = Take-Request; Answer $req.id; [void](Wait-Rig '-not $script:pending' 3000)
Check 'a file with no words still sends, with a short request' ($req.text -like 'Please look at the attached file(s).*') "text=$($req.text -replace "`n", ' / ')"
Feed @((SayLine 'Seen again.'))
[void](Rig '$script:browseWeb = $true; "ok"')
Alive; Type-And-Send 'what is new in Flutter'
$req = Take-Request; Answer $req.id; [void](Wait-Rig '-not $script:pending' 3000)
Check '"Browse the web" adds the request and switches itself off' ($req.text -like '*Please browse the web for this.' -and (Rig '"$($script:browseWeb)"').Trim() -eq 'False') "text=$($req.text -replace "`n", ' / ')"
# Shift+Enter.
$k = RigJson @'
$ui.MessageInput.Text = 'one two three'; $ui.MessageInput.Select(4, 3)
[void][System.Windows.Input.Keyboard]::Focus($ui.MessageInput)
$position = $ui.MessageInput.SelectionStart; $ui.MessageInput.SelectedText = "`n"; $ui.MessageInput.SelectionLength = 0; $ui.MessageInput.CaretIndex = $position + 1
@{ text = $ui.MessageInput.Text -replace "`n", '/'; caret = $ui.MessageInput.CaretIndex; undo = [bool]$ui.MessageInput.CanUndo } | ConvertTo-Json -Compress
'@
Check 'a new line in the box replaces the selected words and can be undone' ($k.text -eq 'one / three' -and $k.caret -eq 5 -and $k.undo) "text='$($k.text)' caret=$($k.caret) undo=$($k.undo)"
[void](Rig '$ui.MessageInput.Text = ""; "ok"')
$h = RigJson '$a = "$($ui.MessageHint.Visibility)"; $ui.MessageInput.Text = "x"; $b = "$($ui.MessageHint.Visibility)"; $ui.MessageInput.Text = ""; @{ empty = $a; typed = $b } | ConvertTo-Json -Compress'
Check 'the grey hint hides while you type and comes back when the box is empty' ($h.empty -eq 'Visible' -and $h.typed -eq 'Collapsed') "empty=$($h.empty) typed=$($h.typed)"

'=== B5. A question from Claude ==='
Reset-Rig
Feed (1..10 | ForEach-Object { ToolLine "kk$_" 'Bash' @{ command = "echo $_"; description = "Earlier step $_" }; ResultLine "kk$_" "r$_" })
Feed @((UserLine 'ask me'), (ToolLine 'k1' 'AskUserQuestion' @{ questions = @(@{ question = 'Which colour?'; header = 'Colour'; multiSelect = $false; options = @(@{ label = 'Red'; description = 'Warm' }, @{ label = 'Blue'; description = 'Cool' }) }, @{ question = 'Which sizes?'; header = 'Sizes'; multiSelect = $true; options = @(@{ label = 'Small'; description = 's' }, @{ label = 'Large'; description = 'l' }) }) }))
Start-Sleep -Milliseconds 900
$s = Snap
Check 'a question from the record opens the question box' ($s.question -and $s.asking -and $s.state -eq 'waiting') "question=$($s.question) asking=$($s.asking) state=$($s.state)"
$room = RigJson '$ui.ClaudeScroll.UpdateLayout(); @{ bottom = [int]$ui.ChatPanel.Parent.Margin.Bottom; box = [int]$ui.QuestionScroll.ActualHeight; view = [int]$ui.ClaudeScroll.ViewportHeight; max = [int]$ui.ClaudeBox.ActualHeight } | ConvertTo-Json -Compress'
Check 'room is left under the conversation for the question box' ($room.bottom -ge $room.box + 10) "bottom=$($room.bottom) box=$($room.box)"
Check 'the question box never grows taller than the conversation area' ($room.box -le $room.max) "box=$($room.box) area=$($room.max)"
$q = RigJson '& $pickChoice 1; $a = $script:qState.index; & $pickChoice 0; & $pickChoice 1; @{ part = $a; first = @($script:qState.picks[0]); second = @(@($script:qState.picks[1]) | Sort-Object); ready = [bool](& $allAnswered) } | ConvertTo-Json -Compress'
Check 'choosing an answer goes on to the next part, and both parts can be answered' ($q.part -eq 1 -and $q.first[0] -eq 1 -and ($q.second -join ',') -eq '0,1' -and $q.ready) "part=$($q.part) first=$($q.first) second=$($q.second -join ',') ready=$($q.ready)"
# The wheel over the question box.
$w = RigJson @'
$ui.ClaudeScroll.UpdateLayout(); $ui.QuestionScroll.UpdateLayout()
$ui.ClaudeScroll.ScrollToEnd(); $ui.ClaudeScroll.UpdateLayout(); $ui.QuestionScroll.ScrollToTop(); $ui.QuestionScroll.UpdateLayout()
$c0 = $ui.ClaudeScroll.VerticalOffset; $q0 = $ui.QuestionScroll.VerticalOffset; $can = $ui.QuestionScroll.ScrollableHeight
$down = [System.Windows.Input.MouseWheelEventArgs]::new([System.Windows.Input.Mouse]::PrimaryDevice, 0, -120); $down.RoutedEvent = [System.Windows.UIElement]::PreviewMouseWheelEvent
$ui.QuestionScroll.RaiseEvent($down); $ui.QuestionScroll.UpdateLayout(); $ui.ClaudeScroll.UpdateLayout()
$q1 = $ui.QuestionScroll.VerticalOffset
$up = [System.Windows.Input.MouseWheelEventArgs]::new([System.Windows.Input.Mouse]::PrimaryDevice, 0, 120); $up.RoutedEvent = [System.Windows.UIElement]::PreviewMouseWheelEvent
$ui.QuestionScroll.RaiseEvent($up); $ui.QuestionScroll.UpdateLayout()
$up2 = [System.Windows.Input.MouseWheelEventArgs]::new([System.Windows.Input.Mouse]::PrimaryDevice, 0, 120); $up2.RoutedEvent = [System.Windows.UIElement]::PreviewMouseWheelEvent
$ui.QuestionScroll.RaiseEvent($up2); $ui.ClaudeScroll.UpdateLayout()
@{ can = [int]$can; q0 = [int]$q0; q1 = [int]$q1; q2 = [int]$ui.QuestionScroll.VerticalOffset; c0 = [int]$c0; c2 = [int]$ui.ClaudeScroll.VerticalOffset } | ConvertTo-Json -Compress
'@
if ($w.can -gt 0) { Check 'the wheel over a tall question scrolls the question' ($w.q1 -gt $w.q0 -and $w.q2 -eq 0) "question $($w.q0) -> $($w.q1) -> $($w.q2) of $($w.can)" }
Check 'at the top of the question, the wheel moves the conversation behind it' ($w.c2 -lt $w.c0) "conversation $($w.c0) -> $($w.c2) (question can scroll $($w.can))"
Feed @((ResultLine 'k1' 'User has answered your questions: "Which colour?"="Blue".'))
Start-Sleep -Milliseconds 900
$s = Snap
$room = (Rig '[int]$ui.ChatPanel.Parent.Margin.Bottom').Trim()
Check 'when the question is answered in VS Code the box goes away' (-not $s.question -and -not $s.asking -and $s.state -eq 'working') "question=$($s.question) state=$($s.state)"
Check 'and the room under the conversation is given back' ($room -eq '10') "bottom=$room"
Check 'the conversation is at its end again' (AtEnd (Snap)) "offset=$((Snap).offset) of $((Snap).scrollable)"
# A question cut short by an interruption or by a new message must not linger.
Feed @((ToolLine 'k2' 'AskUserQuestion' @{ questions = @(@{ question = 'Go on?'; header = 'Go'; multiSelect = $false; options = @(@{ label = 'Yes'; description = 'y' }, @{ label = 'No'; description = 'n' }) }) }))
Start-Sleep -Milliseconds 800
Feed @((UserLine '[Request interrupted by user]'))
Start-Sleep -Milliseconds 800
Check 'an interrupted question leaves the screen' (-not (Snap).question -and -not (Snap).asking) "question=$((Snap).question) asking=$((Snap).asking)"
Feed @((ToolLine 'k3' 'AskUserQuestion' @{ questions = @(@{ question = 'Again?'; header = 'Go'; multiSelect = $false; options = @(@{ label = 'Yes'; description = 'y' }, @{ label = 'No'; description = 'n' }) }) }))
Start-Sleep -Milliseconds 800
Feed @((UserLine 'never mind, do something else'))
Start-Sleep -Milliseconds 800
Check 'a question followed by a new message of yours leaves the screen' (-not (Snap).question -and (Snap).state -eq 'working') "question=$((Snap).question) state=$((Snap).state)"

'=== B6. Switching between chats ==='
Reset-Rig
$other = Join-Path $script:rigWork 'projects\other-project'; New-Item -ItemType Directory -Force $other | Out-Null
$second = Join-Path $other 'second.jsonl'
Feed @((UserLine 'first chat'), (SayLine 'Reply in the first chat.'))
$sounds = (Snap).sounds
$utf = $script:utf8
[System.IO.File]::WriteAllText($second, ((UserLine 'second chat message') + "`n" + (ToolLine 'z1' 'Bash' @{ command = 'x'; description = 'Busy in the second chat' }) + "`n"), $utf)
$switched = Wait-Rig "`$live.path -eq '$second'" 9000
[void](Settle)
$s = Snap
Check 'with the shown chat idle, a chat that becomes active is shown within seconds' ($switched -and $s.texts[0] -eq 'second chat message') "switched=$switched first='$($s.texts[0])'"
Check 'it shows that chat''s own state (working), and its rows' ($s.state -eq 'working' -and $s.items -eq 2 -and $s.rows -eq 2) "state=$($s.state) items=$($s.items)"
Check 'changing chats makes no "finished" sound' ($s.sounds -eq $sounds) "sounds $sounds -> $($s.sounds)"
# The second chat stays busy; the first one writes too. The player must not jump back.
$jumped = $false
for ($i = 0; $i -lt 8; $i++) {
    [System.IO.File]::AppendAllText($second, ((ToolLine "zz$i" 'Bash' @{ command = 'x'; description = "Still busy $i" }) + "`n"), $utf)
    Start-Sleep -Milliseconds 450
    Add-Record @((ThinkLine))
    Start-Sleep -Milliseconds 450
    if ((Rig '"$($live.path)"').Trim() -ne $second) { $jumped = $true }
}
Check 'while Claude is busy in the shown chat, another chat writing does not pull the player away' (-not $jumped) "jumped=$jumped"
[System.IO.File]::AppendAllText($second, ((SayLine 'Second chat finished.') + "`n"), $utf)
Start-Sleep -Milliseconds 800
Add-Record @((UserLine 'back in the first chat'))
$back = Wait-Rig "`$live.path -eq '$($script:rigRecord)'" 9000
[void](Settle)
$s = Snap
Check 'once that chat is idle, the newly active chat is shown' ($back -and $s.texts[-1] -eq 'back in the first chat' -and $s.state -eq 'working') "back=$back last='$($s.texts[-1])' state=$($s.state)"
Check 'rows match items after switching back' ($s.rows -eq $s.items -and $s.items -gt 2) "rows=$($s.rows) items=$($s.items)"
Remove-Item $other -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue
Check 'the chat that is no longer shown is let go of (its file can be removed)' (-not (Test-Path $second)) 'the file is still held open'
# A brand new chat has no record file yet; the session note shows it at once.
$fresh = Join-Path (Split-Path $script:rigRecord) 'fresh-session.jsonl'
Remove-Item $fresh -ErrorAction SilentlyContinue -Confirm:$false
Feed @((SayLine 'First chat is idle now.'))
[System.IO.File]::WriteAllText((Join-Path $bridge 'session.json'), (J @{ session = 'fresh'; transcript = $fresh; cwd = 'C:\rig'; source = 'startup' }), $utf)
$shown = Wait-Rig "`$live.path -eq '$fresh'" 3000
Start-Sleep -Milliseconds 600
$s = Snap
Check 'a newly opened chat is shown empty at once' ($shown -and $s.items -eq 0 -and $s.rows -eq 0 -and $s.state -eq 'waiting') "shown=$shown items=$($s.items) rows=$($s.rows) state=$($s.state)"
Start-Sleep -Seconds 6
Check 'and stays in view (the earlier chat does not come back by itself)' ((Rig '"$($live.path)"').Trim() -eq $fresh) "path=$((Rig '"$($live.path)"').Trim())"
[System.IO.File]::WriteAllText($fresh, ((UserLine 'first message of the new chat') + "`n"), $utf)
$got = Wait-Rig '$script:chat.Count -eq 1' 4000
Check 'its first message appears when it is sent' ($got -and (Snap).texts[0] -eq 'first message of the new chat') "items=$((Snap).items)"
# The record being followed is deleted (a chat removed in VS Code).
[System.IO.File]::AppendAllText($fresh, ((SayLine 'Reply.') + "`n"), $utf); Start-Sleep -Milliseconds 600
$removed = $true; try { [System.IO.File]::Delete($fresh) } catch { $removed = $false }
Check 'the record being followed can be deleted (the player does not lock it)' ($removed) 'delete failed'
Add-Record @((UserLine 'after the other chat was deleted'))
$back = Wait-Rig "`$live.path -eq '$($script:rigRecord)'" 9000
[void](Settle)
Check 'after its record is deleted the player moves to the chat that is active' ($back -and (Snap).texts[-1] -eq 'after the other chat was deleted') "back=$back last='$((Snap).texts[-1])'"
Check 'nothing was written to the error log' ((ErrSize) -eq $err0) "error log: $(if (Test-Path $errLog) { Get-Content $errLog -Tail 2 })"
# A chat closed in the middle of a task.
Reset-Rig
Feed @((UserLine 'task that will be abandoned'), (ThinkLine))
Check 'a task with no step running shows as working' ((Snap).working) "working=$((Snap).working)"
[void](Rig '$live.lastChange = (Get-Date).AddMinutes(-16); "ok"'); Start-Sleep -Milliseconds 900
$s = Snap
Check 'after a quarter of an hour of silence it no longer shows as working' (-not $s.working -and $s.work -eq 'Collapsed') "working=$($s.working)"
Check 'and that makes no "finished" sound' ($s.sounds -eq 0) "sounds=$($s.sounds)"
Feed @((ToolLine 'ab1' 'Agent' @{ description = 'Long helper'; prompt = 'x' }))
[void](Rig '$live.lastChange = (Get-Date).AddMinutes(-40); "ok"'); Start-Sleep -Milliseconds 900
Check 'a long-running step (a helper agent) still shows as working after 40 quiet minutes' ((Snap).working) "working=$((Snap).working)"

'=== B7. Links ==='
Reset-Rig
[void](Rig "`$live.cwd = '$($script:rigWork)'; 'ok'"); Start-Sleep -Milliseconds 600
$open = { param($address) (Rig "`$script:keyLog.Clear(); & `$say ''; & `$openLink ([pscustomobject]@{ Tag = '$address' }) `$null; ((`$script:keyLog | ForEach-Object { `"`$_`" }) -join ';') + '##' + `$ui.MessageStatus.Text").Trim() }
$r = & $open 'https://example.com/docs?a=1'
Check 'a web link opens that address' ($r -like 'launch|https://example.com/docs?a=1|*') $r
$r = & $open 'player/mini_player.ps1#L3'
Check 'a file link opens the file at its line' ($r -match 'launch\|.*(code\.cmd\|-g ".*\\player\\mini_player\.ps1:3"|explorer\.exe)') $r
$r = & $open 'player/mini_player.ps1:17'
Check 'the "file:line" form works too' ($r -match '(mini_player\.ps1:17"|explorer\.exe)') $r
$r = & $open 'player/question_hook.js'
Check 'a link with forward slashes and no line opens the file' ($r -match '(\\player\\question_hook\.js"|explorer\.exe)') $r
$r = & $open 'projects'
Check 'a link to a folder opens the folder' ($r -match 'explorer\.exe\|".*\\mini_player_rig\\projects"') $r
$r = & $open 'no/such/file.dart#L9'
Check 'a link to a file that is not there says so and opens nothing' ($r -like '##That file was not found*') $r
$r = & $open 'name%20with%20space.txt'
Check 'a link with %20 in it is read as a space' ($r -like '*name with space.txt*') $r

'=== B8. Text formatting ==='
[void](Rig @'
$script:rigDescribe = {
    param($text)
    $panel = [System.Windows.Controls.StackPanel]::new()
    & $fillMarkdown $panel $text
    $doc = $panel.Children[0].Document
    $inl = { param($inlines) (@(foreach ($x in $inlines) {
                if ($x -is [System.Windows.Documents.Hyperlink]) { "L<$(([System.Windows.Documents.TextRange]::new($x.ContentStart, $x.ContentEnd)).Text)>($($x.Tag))" }
                elseif ($x -is [System.Windows.Documents.LineBreak]) { 'BR' }
                else { $f = ''; if ("$($x.FontWeight)" -eq 'Bold') { $f += 'b' }; if ("$($x.FontStyle)" -eq 'Italic') { $f += 'i' }; if ($x.TextDecorations -and $x.TextDecorations.Count) { $f += 's' }; if ($x.FontFamily.Source -eq 'Consolas') { $f += 'c' }; "$f[$($x.Text)]" }
            }) -join '') }
    $blk = { param($b)
        if ($b -is [System.Windows.Documents.Paragraph]) { 'P:' + (& $inl $b.Inlines) }
        elseif ($b -is [System.Windows.Documents.List]) { "LIST($($b.MarkerStyle),$($b.StartIndex)){" + (@(foreach ($li in $b.ListItems) { 'ITEM{' + (@(foreach ($c in $li.Blocks) { & $blk $c }) -join ';') + '}' }) -join '') + '}' }
        elseif ($b -is [System.Windows.Documents.Section]) { 'SEC{' + (@(foreach ($c in $b.Blocks) { & $blk $c }) -join ';') + '}' }
        elseif ($b -is [System.Windows.Documents.Table]) { "TABLE($($b.Columns.Count)x$($b.RowGroups[0].Rows.Count)){" + (@(foreach ($r in $b.RowGroups[0].Rows) { (@(foreach ($c in $r.Cells) { & $inl $c.Blocks.FirstBlock.Inlines }) -join '|') }) -join '/') + '}' }
        else { $b.GetType().Name }
    }
    ((@(foreach ($b in $doc.Blocks) { & $blk $b }) -join '~') -replace [string][char]0x00A0, '_')
}
'ok'
'@)
$mdFile = Join-Path $script:rigWork 'data\md_in.txt'
function Show-Format($text) { [System.IO.File]::WriteAllText($mdFile, $text, $script:utf8); (Rig "& `$script:rigDescribe ([System.IO.File]::ReadAllText('$mdFile'))").Trim() }
$cases = @(
    @('plain text stays plain', 'plain text', 'P:[plain text]'),
    @('bold, italic and crossed out', '**bold** and *italic* and ~~gone~~', 'P:b[bold][ and ]i[italic][ and ]s[gone]'),
    @('a code word inside bold', '**bold with `code` inside**', 'P:b[bold with ]bc[_code_]b[ inside]'),
    @('a link inside bold', '**see [the file](lib/a.dart) now**', 'P:b[see ]L<the file>(lib/a.dart)b[ now]'),
    @('a file link with a line', 'see [main.dart](lib/main.dart#L12) now', 'P:[see ]L<main.dart>(lib/main.dart#L12)[ now]'),
    @('a link whose words are a code word', 'open [`main.dart`](lib/main.dart)', 'P:[open ]L<main.dart>(lib/main.dart)'),
    @('a bare web address, full stop left out', 'visit https://example.com/a?b=1. Then go', 'P:[visit ]L<https://example.com/a?b=1>(https://example.com/a?b=1)[.][ Then go]'),
    @('a web address in brackets', '(https://example.com)', 'P:[(]L<https://example.com>(https://example.com)[)]'),
    @('stars that are not italics', '2 * 3 * 4 and *.dart files and a*b*c', 'P:[2 * 3 * 4 and *.dart files and a*b*c]'),
    @('bold and italic together', '***both***', 'P:bi[both]'),
    @('bold that is never closed', '**never closed', 'P:[**never closed]'),
    @('a star inside a code word', 'a `code * star` b', 'P:[a ]c[_code * star_][ b]'),
    @('a heading', '# Title', 'P:b[Title]'),
    @('a heading with a code word', '## Fix `main`', 'P:b[Fix ]bc[_main_]'),
    @('a bullet list with a list inside', "- one`n- two`n  - nested`n- three", 'LIST(Disc,1){ITEM{P:[one]}ITEM{P:[two];LIST(Circle,1){ITEM{P:[nested]}}}ITEM{P:[three]}}'),
    @('a numbered list that starts at 5', "5. five`n6. six", 'LIST(Decimal,5){ITEM{P:[five]}ITEM{P:[six]}}'),
    @('a list item that runs on to the next line', "- first line`n  goes on`n- second", 'LIST(Disc,1){ITEM{P:[first line goes on]}ITEM{P:[second]}}'),
    @('a list right after a paragraph', "Intro:`n- item", 'P:[Intro:]~LIST(Disc,1){ITEM{P:[item]}}'),
    @('a table', "| A | B |`n|---|---|`n| 1 | **2** |", 'SEC{TABLE(2x2){b[A]|b[B]/[1]|b[2]}}'),
    @('a table with a short row', "| A | B | C |`n|---|---|---|`n| 1 |", 'SEC{TABLE(3x2){b[A]|b[B]|b[C]/[1]||}}'),
    @('a code block', "``````dart`nline1`n  line2`n``````", 'P:c[line1]BRc[  line2]'),
    @('a code block that is never closed', "```````nabc", 'P:c[abc]'),
    @('formatting is not applied inside a code block', "```````n**not bold** *x*`n``````", 'P:c[**not bold** *x*]'),
    @('a rule between paragraphs', "above`n`n---`n`nbelow", 'P:[above]~P:~P:[below]'),
    @('a quote', '> quoted **text**', 'P:[quoted ]b[text]'),
    @('two paragraphs', "one`n`ntwo", 'P:[one]~P:[two]'),
    @('lines of one paragraph are joined', "one`ntwo", 'P:[one two]'),
    @('Windows line endings', "one`r`n`r`n- two`r`n", 'P:[one]~LIST(Disc,1){ITEM{P:[two]}}'),
    @('nothing at all', '', ''),
    @('only spaces and empty lines', "   `n`n  ", ''),
    @('angle brackets and ampersands', 'if a < b && c > d then <tag>', 'P:[if a < b && c > d then <tag>]'),
    @('a Windows path is not a link', 'C:\Users\HP\file.txt and C:/x/y', 'P:[C:\Users\HP\file.txt and C:/x/y]')
)
foreach ($case in $cases) { $got = Show-Format $case[1]; Check "formatting: $($case[0])" ($got -eq $case[2]) "got  $got   wanted  $($case[2])" }
$got = Show-Format "- [ ] to do`n- [x] done"
Check 'formatting: tick boxes in a list' ($got -eq ('LIST(Disc,1){ITEM{P:[' + [char]0x2610 + ' to do]}ITEM{P:[' + [char]0x2611 + ' done]}}')) "got $got"
# A storm of odd text: nothing may fail, and nothing may take long.
$fuzz = RigJson @'
$rand = New-Object System.Random 42; $bits = '*', '**', '***', '`', '```', '[', ']', '(', ')', '|', '-', '#', '>', '~~', "`n", "`n`n", ' ', '  ', 'word', 'https://a.b/c', '1.', '- ', '| a | b |', '|---|', '\', '<', '&', [string][char]0x20B9, [string][char]0xD83D + [string][char]0xDE00, '_', '!', '[x](y)', '[ ]', "`t", '0'
$fails = 0; $worst = 0.0; $panel = [System.Windows.Controls.StackPanel]::new(); $w = New-Object System.Diagnostics.Stopwatch; $firstFail = ''
for ($n = 0; $n -lt 600; $n++) {
    $sb = New-Object System.Text.StringBuilder; $len = $rand.Next(1, 120)
    for ($k = 0; $k -lt $len; $k++) { [void]$sb.Append($bits[$rand.Next($bits.Count)]) }
    $w.Restart()
    try { & $fillMarkdown $panel $sb.ToString() } catch { $fails++; if (-not $firstFail) { $firstFail = "$($_.Exception.Message) for: $($sb.ToString() -replace "`n", '\n')" } }
    if ($w.Elapsed.TotalMilliseconds -gt $worst) { $worst = $w.Elapsed.TotalMilliseconds }
}
@{ fails = $fails; worst = [int]$worst; first = $firstFail } | ConvertTo-Json -Compress
'@ 120000
Check 'formatting: 600 pieces of random odd text, none fails' ($fuzz.fails -eq 0) "$($fuzz.fails) failed, first: $($fuzz.first)"
Check 'formatting: none of them takes longer than a quarter of a second' ($fuzz.worst -lt 250) "slowest $($fuzz.worst) ms"

'=== B9. Selecting and copying ==='
Reset-Rig
Feed @((UserLine 'select me'), (ToolLine 'm1' 'Bash' @{ command = 'echo hello'; description = 'Say hello' }), (ResultLine 'm1' 'hello'), (SayLine 'A reply to copy.' 'tool_use'), (ToolLine 'm2' 'Bash' @{ command = 'echo two'; description = 'Second' }))
[void](Rig '$script:rigRows = @($ui.ChatPanel.Children); "ok"')
# A selection is on screen (as after dragging over text): the display is held for a few seconds.
[void](Rig '$b = (& $chatBoxes); $b[0].Select(0, 6); $script:selShown = $true; $script:selUntil = (Get-Date).AddSeconds(4); "ok"')
Add-Record @((ResultLine 'm2' 'two'), (ToolLine 'm3' 'Read' @{ file_path = 'C:\p\n.dart' }), (SayLine 'Added while you held a selection.' 'tool_use'))
Start-Sleep -Milliseconds 1500
$h = RigJson @'
$now = @($ui.ChatPanel.Children)
$newest = $now[$now.Count - 1].Children[2]; $box = $newest.Children[$newest.Children.Count - 1].Children[0]
@{ rows = $now.Count; items = $script:chat.Count; sel = "$((& $chatBoxes)[0].SelectedText)"; same = [object]::ReferenceEquals($now[3], $script:rigRows[3]); done = [bool]$script:chat[3].done; dot = "$($now[3].Children[1].Fill.Color)"
   reply = ([System.Windows.Documents.TextRange]::new($box.Document.ContentStart, $box.Document.ContentEnd)).Text.Trim() } | ConvertTo-Json -Compress
'@
Check 'while a selection waits to be copied, new steps still appear under it' ($h.rows -eq 6 -and $h.items -eq 6) "rows=$($h.rows) items=$($h.items)"
Check 'a reply that arrives meanwhile is written out, not left blank' ($h.reply -eq 'Added while you held a selection.') "reply='$($h.reply)'"
Check 'the selection itself is left alone' ($h.sel -eq 'select') "selected='$($h.sel)'"
Check 'a row that would have to be drawn again waits' ($h.same -and $h.done -and $h.dot -eq '#FF9A9A9A') "same=$($h.same) done=$($h.done) dot=$($h.dot)"
$copy = (Rig '((& $selectedText) -join "|")').Trim()
Check 'the selected words are what gets copied' ($copy -eq 'select') "copy='$copy'"
Start-Sleep -Milliseconds 3600
[void](Settle)
$h = RigJson '$now = @($ui.ChatPanel.Children); @{ sel = "$((& $chatBoxes)[0].SelectedText)"; dot = "$($now[3].Children[1].Fill.Color)"; rows = $now.Count } | ConvertTo-Json -Compress'
Check 'after a few seconds the selection is taken off and the waiting row is drawn' ($h.sel -eq '' -and $h.dot -eq '#FF74C991' -and $h.rows -eq 6) "sel='$($h.sel)' dot=$($h.dot)"
# The right-click menu.
$menu = RigJson @'
$box = (& $chatBoxes)[1]; $box.Focus() | Out-Null
$click = [System.Windows.Input.MouseButtonEventArgs]::new([System.Windows.Input.Mouse]::PrimaryDevice, 0, [System.Windows.Input.MouseButton]::Right)
$click.RoutedEvent = [System.Windows.Input.Mouse]::PreviewMouseUpEvent
$box.RaiseEvent($click)
$heads = @($script:chatMenu.Items | ForEach-Object { "$($_.Header)" }); $tags = @($script:chatMenu.Items | ForEach-Object { "$($_.Tag)" })
$script:chatMenu.IsOpen = $false
@{ heads = $heads; tags = $tags; handled = [bool]$click.Handled } | ConvertTo-Json -Compress
'@
Check 'right-click on a step offers to copy the step, its command, its output and the conversation' (($menu.heads -join ',') -eq 'Copy this step,Copy command,Copy output,Copy whole conversation' -and $menu.handled) ($menu.heads -join ',')
Check 'the entries hold the right text' ($menu.tags[0] -eq 'Bash  Say hello' -and $menu.tags[1] -eq 'echo hello' -and $menu.tags[2] -eq 'hello' -and $menu.tags[3] -like 'You: select me*Claude: A reply to copy.*') ($menu.tags[0..2] -join ' | ')
$menu = RigJson @'
$b = (& $chatBoxes); $b[0].Select(0, 6)
$click = [System.Windows.Input.MouseButtonEventArgs]::new([System.Windows.Input.Mouse]::PrimaryDevice, 0, [System.Windows.Input.MouseButton]::Right)
$click.RoutedEvent = [System.Windows.Input.Mouse]::PreviewMouseUpEvent
$b[0].RaiseEvent($click)
$heads = @($script:chatMenu.Items | ForEach-Object { "$($_.Header)" }); $first = "$($script:chatMenu.Items[0].Tag)"
$script:chatMenu.IsOpen = $false; $b[0].Select(0, 0)
@{ heads = $heads; first = $first } | ConvertTo-Json -Compress
'@
Check 'with words selected, right-click offers to copy them first' ($menu.heads[0] -eq 'Copy selected text' -and $menu.first -eq 'select' -and $menu.heads[1] -eq 'Copy this message') ($menu.heads -join ',')
Check 'nothing was written to the error log' ((ErrSize) -eq $err0) "error log: $(if (Test-Path $errLog) { Get-Content $errLog -Tail 2 })"

'=== B10. Speed ==='
Reset-Rig
$lines = New-Object System.Collections.Generic.List[string]
for ($i = 0; $i -lt 10; $i++) {
    $lines.Add((UserLine "Message $i with a few words in it."))
    $lines.Add((ThinkLine))
    $lines.Add((ToolLine "p$i-a" 'PowerShell' @{ command = "Get-ChildItem C:\project\lib -Recurse | Where-Object Name -like '*.dart'`nGet-Content file"; description = "List the Dart files of the project, round $i" }))
    $lines.Add((ResultLine "p$i-a" "main.dart`nhome_page.dart`nstory_page.dart`nshare_page.dart`nsettings.dart"))
    $lines.Add((ToolLine "p$i-b" 'Edit' @{ file_path = 'C:\project\lib\home_page.dart'; old_string = "  final double radius = 12;`n  final Color tint = Colors.white;`n  return Container();"; new_string = "  final double radius = 16;`n  final Color tint = Colors.white;`n  final double blur = 24;`n  return Container();" }))
    $lines.Add((ResultLine "p$i-b" 'The file has been updated.'))
    $lines.Add((SayLine "The **home page** now uses a radius of ``16`` and a blur of ``24``.`n`n- First point about the change`n- Second point about the change`n`nSee [home_page.dart](lib/home_page.dart#L40)." 'tool_use'))
}
Feed $lines.ToArray()
$perf = RigJson @'
$w = New-Object System.Diagnostics.Stopwatch
$full = @(); $layout = @()
for ($n = 0; $n -lt 5; $n++) {
    $script:forceFull = $true
    $w.Restart(); & $renderChat; $full += $w.Elapsed.TotalMilliseconds
    $w.Restart(); $ui.ClaudeScroll.UpdateLayout(); $layout += $w.Elapsed.TotalMilliseconds
}
$one = @()
for ($n = 0; $n -lt 20; $n++) { $i = 2 + ($n % 5) * 7; & $touchRow $i; $w.Restart(); & $renderChat; $ui.ClaudeScroll.UpdateLayout(); $one += $w.Elapsed.TotalMilliseconds }
$script:chatDirty = $false
$refreshMs = @(); for ($n = 0; $n -lt 20; $n++) { $w.Restart(); & $refresh; $refreshMs += $w.Elapsed.TotalMilliseconds }
$readMs = @(); for ($n = 0; $n -lt 200; $n++) { $w.Restart(); & $readLive; $readMs += $w.Elapsed.TotalMilliseconds }
$avg = { param($v) [Math]::Round(($v | Measure-Object -Average).Average, 1) }
@{ items = $script:chat.Count; full = (& $avg $full); layout = (& $avg $layout); one = (& $avg $one); oneMax = [Math]::Round(($one | Measure-Object -Maximum).Maximum, 1); refresh = (& $avg $refreshMs); refreshMax = [Math]::Round(($refreshMs | Measure-Object -Maximum).Maximum, 1); read = [Math]::Round(($readMs | Measure-Object -Average).Average, 3); readMax = [Math]::Round(($readMs | Measure-Object -Maximum).Maximum, 1) } | ConvertTo-Json -Compress
'@ 120000
"      drawing all $($perf.items) items: $($perf.full) ms + $($perf.layout) ms to lay out; one changed step: $($perf.one) ms (slowest $($perf.oneMax)); a window refresh: $($perf.refresh) ms (slowest $($perf.refreshMax)); a look at the record with nothing new: $($perf.read) ms (slowest $($perf.readMax))"
Check "drawing the whole conversation ($($perf.items) items) takes under 0.6 s" (($perf.full + $perf.layout) -lt 600) "$($perf.full) + $($perf.layout) ms"
Check 'drawing one changed step takes under 40 ms' ($perf.one -lt 40) "$($perf.one) ms"
Check 'a refresh of the window takes under 25 ms' ($perf.refresh -lt 25) "$($perf.refresh) ms"
Check 'a look at the record when nothing is new takes under 1 ms' ($perf.read -lt 1) "$($perf.read) ms"
# A click on text must answer quickly even in a long conversation.
$click = RigJson @'
$w = New-Object System.Diagnostics.Stopwatch; $ms = @()
$box = (& $chatBoxes)[5]
for ($n = 0; $n -lt 10; $n++) {
    $press = [System.Windows.Input.MouseButtonEventArgs]::new([System.Windows.Input.Mouse]::PrimaryDevice, 0, [System.Windows.Input.MouseButton]::Left)
    $press.RoutedEvent = [System.Windows.Input.Mouse]::PreviewMouseDownEvent
    $w.Restart(); $box.RaiseEvent($press); $ms += $w.Elapsed.TotalMilliseconds
}
$script:selDragging = $false; $script:selShown = $false; $script:selUntil = [datetime]::MinValue
@{ avg = [Math]::Round(($ms | Measure-Object -Average).Average, 1); max = [Math]::Round(($ms | Measure-Object -Maximum).Maximum, 1) } | ConvertTo-Json -Compress
'@
"      a click on text in a $($perf.items)-item conversation: $($click.avg) ms (slowest $($click.max))"
Check 'a click on text is handled in under 15 ms' ($click.avg -lt 15) "$($click.avg) ms"

'=== B11. Memory ==='
# Measured the way it happens in use: redraws with idle time between them.
$gcCode = '[System.GC]::Collect(); [System.GC]::WaitForPendingFinalizers(); [System.GC]::Collect(); "$([Math]::Round([System.GC]::GetTotalMemory($true) / 1MB, 1))|$([int]([System.Diagnostics.Process]::GetCurrentProcess().WorkingSet64 / 1MB))"'
foreach ($n in 1..10) { [void](Rig '$script:forceFull = $true; $script:chatDirty = $true; "ok"'); Start-Sleep -Milliseconds 400 }
# One reading swings by up to 30 MB (WPF lets go of drawn rows later, in
# its own time: 55 to 89 MB in one run of 2026-11-07, falling overall), so
# the lowest of three readings is compared; a real leak raises that too.
$low = {
    $best = $null
    foreach ($k in 1..3) { Start-Sleep -Seconds 1; $r = (Rig $gcCode).Trim() -split '\|'; if ($null -eq $best -or [double]$r[0] -lt [double]$best[0]) { $best = $r } }
    $best
}
Start-Sleep -Seconds 2
$m0 = & $low
foreach ($n in 1..30) { [void](Rig '$script:forceFull = $true; $script:chatDirty = $true; "ok"'); Start-Sleep -Milliseconds 400 }
Start-Sleep -Seconds 2
$m1 = & $low
$mem = [pscustomobject]@{ before = [double]$m0[0]; after = [double]$m1[0]; grew = [Math]::Round([double]$m1[0] - [double]$m0[0], 1); working = [int]$m1[1] }
"      memory in use before $($mem.before) MB, after drawing the conversation 30 more times ($($perf.items * 30) rows) $($mem.after) MB; the whole program holds $($mem.working) MB"
Check 'drawing the conversation again and again does not keep eating memory' ($mem.grew -lt 12) "grew by $($mem.grew) MB over 30 full redraws"
Check 'nothing was written to the error log in part B' ((ErrSize) -eq $err0) "error log: $(if (Test-Path $errLog) { Get-Content $errLog -Tail 3 })"
Reset-Rig
Summary 'part B'
$script:failList | ForEach-Object { "   FAILED: $_" }
