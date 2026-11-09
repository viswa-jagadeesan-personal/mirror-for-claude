# Full self-check of Mirror for Claude's question box and its answer helper.
# It only ever uses SAMPLE questions and questions with a "selftest-" id that
# this script creates itself; it cannot answer a question Claude really asks.
#
# Run it (Mirror for Claude must be open):
#   powershell -NoProfile -ExecutionPolicy Bypass -File "<player folder>\selftest\run_selftest.ps1"
# It prints one line per check and a count of failures at the end.
param([switch]$Pictures)

$dir = Split-Path $PSScriptRoot -Parent
$bridge = Join-Path $dir 'bridge'
$sample = Join-Path $dir 'test_question.json'
$stepFile = Join-Path $bridge 'selftest_steps.json'
$resultFile = Join-Path $bridge 'selftest_result.json'
$questionFile = Join-Path $bridge 'question.json'
$answerFile = Join-Path $bridge 'answer.json'
$hook = Join-Path $dir 'question_hook.js'
$work = Join-Path $env:TEMP 'mini_player_selftest'
# The hooks started below must not use the real settings: with phone answers
# on, every test question would go to the user's phone.
$env:MINI_PLAYER_SETTINGS = Join-Path $work 'no-settings.json'
New-Item -ItemType Directory -Force $work | Out-Null
$utf8 = New-Object System.Text.UTF8Encoding $false
$script:fails = 0; $script:checks = 0; $script:slowest = 0

function Check($name, $ok, $detail) {
    $script:checks++
    if ($ok) { "PASS  $name" } else { $script:fails++; "FAIL  $name   -> $detail" }
}
function Wait-For($test, $ms) {
    $until = (Get-Date).AddMilliseconds($ms)
    while ((Get-Date) -lt $until) { if (& $test) { return $true }; Start-Sleep -Milliseconds 60 }
    return $false
}
function Clear-Sample {
    Remove-Item $sample, $stepFile, $resultFile -ErrorAction SilentlyContinue -Confirm:$false
    Start-Sleep -Milliseconds 1300
}
function Show-Sample($questions) {
    Clear-Sample
    [System.IO.File]::WriteAllText($sample, (@{ questions = $questions } | ConvertTo-Json -Depth 8 -Compress), $utf8)
    Start-Sleep -Milliseconds 1500
}
# Sends steps to the player and returns what it reports afterwards.
function Do-Steps($name, $steps) {
    Remove-Item $resultFile -ErrorAction SilentlyContinue -Confirm:$false
    [System.IO.File]::WriteAllText($stepFile, (@{ name = $name; steps = @($steps) } | ConvertTo-Json -Depth 6 -Compress), $utf8)
    if (-not (Wait-For { Test-Path $resultFile } 5000)) { return $null }
    Start-Sleep -Milliseconds 80
    $r = [System.IO.File]::ReadAllText($resultFile) | ConvertFrom-Json
    if ($r.slowestStepMs -gt $script:slowest) { $script:slowest = $r.slowestStepMs }
    return $r
}
function Picks($r, $part) { if (-not $r) { return 'no report' }; (@(@($r.picks)[$part]) -join ',') }
function Q($text, $header, $multi, $labels) {
    @{ question = $text; header = $header; multiSelect = $multi; options = @($labels | ForEach-Object { @{ label = $_; description = "About $_." } }) }
}
function Click($row) { @{ do = 'click'; row = $row } }
function Key($k) { @{ do = 'key'; key = $k } }

"=== 1. The player is open ==="
$alive = Join-Path $bridge 'player_alive.txt'
Check 'player signals that it is open' ((Test-Path $alive) -and ((Get-Date) - (Get-Item $alive).LastWriteTime).TotalSeconds -lt 10) 'player_alive.txt is missing or old'

"=== 2. One answer allowed ==="
Show-Sample @((Q 'Sample only (automatic check).' 'Sample' $false @('Tea', 'Coffee', 'Milk')))
$r = Do-Steps 'start' @()
Check 'box is on screen' ($r -and $r.boxVisible) 'not visible'
Check 'Submit starts grey and not ready' ($r -and -not $r.submitReady -and -not $r.submitBlue) "ready=$($r.submitReady) blue=$($r.submitBlue)"
$r = Do-Steps 'submit when nothing chosen' @(@{ do = 'submit' })
Check 'Submit with nothing chosen sends nothing and says why' ($r -and $r.status -match 'Choose an answer') "status='$($r.status)'"
$r = Do-Steps 'click Tea' @((Click 0))
Check 'click picks that row' ((Picks $r 0) -eq '0') (Picks $r 0)
Check 'Submit turns blue when ready' ($r.submitReady -and $r.submitBlue) "ready=$($r.submitReady) blue=$($r.submitBlue)"
$r = Do-Steps 'click Milk' @((Click 2))
Check 'second click replaces the first (only one allowed)' ((Picks $r 0) -eq '2') (Picks $r 0)
$r = Do-Steps 'click Milk again' @((Click 2))
Check 'clicking the picked row keeps it picked' ((Picks $r 0) -eq '2') (Picks $r 0)
$r = Do-Steps 'click Other' @((Click 3))
Check 'Other shows a text box' ($r.otherBoxShown) 'no text box'
Check 'Other with no text counts as an answer, as in VS Code (Submit blue)' ($r.submitReady -and $r.submitBlue) "ready=$($r.submitReady)"
$r = Do-Steps 'type under Other' @(@{ do = 'type'; text = 'mango juice' })
Check 'typed text is kept' (@($r.other)[0] -eq 'mango juice') "other='$(@($r.other)[0])'"
Check 'Other with text is ready, Submit blue' ($r.submitReady -and $r.submitBlue) "ready=$($r.submitReady)"
$r = Do-Steps 'blank text' @(@{ do = 'type'; text = '   ' })
Check 'Other with only spaces still counts as an answer' ($r.submitReady) "ready=$($r.submitReady)"
$r = Do-Steps 'back to Tea' @((Click 0))
Check 'leaving Other hides its text box' (-not $r.otherBoxShown -and (Picks $r 0) -eq '0') "box=$($r.otherBoxShown) picks=$(Picks $r 0)"
$r = Do-Steps 'submit sample' @(@{ do = 'submit' })
Check 'Submit on a sample sends nothing' ($r.status -match 'nothing was sent' -and $r.questionOnScreen) "status='$($r.status)'"

"=== 3. Several answers allowed ==="
Show-Sample @((Q 'Sample only (automatic check).' 'Sample' $true @('Tea', 'Coffee', 'Milk')))
$r = Do-Steps 'tick two' @((Click 0), (Click 2))
Check 'two ticks are both kept' ((Picks $r 0) -eq '0,2') (Picks $r 0)
$r = Do-Steps 'tick third' @((Click 1))
Check 'a third tick is added' ((Picks $r 0) -eq '0,1,2') (Picks $r 0)
$r = Do-Steps 'untick' @((Click 0))
Check 'clicking a ticked row unticks it' ((Picks $r 0) -eq '1,2') (Picks $r 0)
$r = Do-Steps 'untick all' @((Click 1), (Click 2))
Check 'with every tick removed Submit is grey again' ((Picks $r 0) -eq '' -and -not $r.submitReady -and -not $r.submitBlue) "picks=$(Picks $r 0) ready=$($r.submitReady)"
$r = Do-Steps 'Other plus a tick' @((Click 0), (Click 3), @{ do = 'type'; text = 'water' })
Check 'Other can be ticked together with a choice' ((Picks $r 0) -eq '0,3' -and $r.submitReady) "picks=$(Picks $r 0) ready=$($r.submitReady)"

"=== 4. Two parts, tabs, fold, cross ==="
Show-Sample @((Q 'Sample part 1.' 'One' $false @('Red', 'Blue')), (Q 'Sample part 2.' 'Two' $true @('Small', 'Large')))
$r = Do-Steps 'pick in part 1' @((Click 1))
Check 'a single choice moves on to the next part' ($r.part -eq 1 -and (Picks $r 0) -eq '1') "part=$($r.part)"
Check 'Submit stays grey until every part is answered' (-not $r.submitReady) "ready=$($r.submitReady)"
$r = Do-Steps 'tab back' @(@{ do = 'tab'; index = 0 })
Check 'clicking a tab shows that part, answers kept' ($r.part -eq 0 -and (Picks $r 0) -eq '1') "part=$($r.part) picks=$(Picks $r 0)"
$r = Do-Steps 'tab forward and tick' @(@{ do = 'tab'; index = 1 }, (Click 0), (Click 1))
Check 'ticks in part 2 are kept, Submit ready' ($r.part -eq 1 -and (Picks $r 1) -eq '0,1' -and $r.submitReady -and $r.submitBlue) "part=$($r.part) picks=$(Picks $r 1)"
$r = Do-Steps 'clear part 1, submit' @(@{ do = 'tab'; index = 1 }, (Click 0), (Click 1), @{ do = 'clearstatus' }, @{ do = 'submit' })
Check 'Submit with a part unanswered goes to that part and names it' ($r.part -eq 1 -and $r.status -match 'Two') "part=$($r.part) status='$($r.status)'"
$r = Do-Steps 'answer it again' @((Click 0), (Click 1))
$r = Do-Steps 'fold' @(@{ do = 'fold' })
Check 'fold arrow folds the box' ($r.folded) "folded=$($r.folded)"
$r = Do-Steps 'key while folded' @((Key 'Down'))
Check 'keys do nothing while folded' (-not $r.keyUsed) "keyUsed=$($r.keyUsed)"
$r = Do-Steps 'unfold' @(@{ do = 'fold' })
Check 'fold arrow unfolds, answers kept' (-not $r.folded -and (Picks $r 1) -eq '0,1') "folded=$($r.folded)"
$r = Do-Steps 'cross on sample' @(@{ do = 'cross' })
Check 'cross on a sample sends nothing' ($r.status -match 'nothing was sent') "status='$($r.status)'"

"=== 5. Keys (as in VS Code) ==="
Show-Sample @((Q 'Sample part 1.' 'One' $false @('Red', 'Blue', 'Green')), (Q 'Sample part 2.' 'Two' $true @('Small', 'Large')))
$r = Do-Steps 'Down' @((Key 'Down'))
Check 'Down moves the highlight down' ($r.highlight -eq 1 -and $r.keyUsed) "highlight=$($r.highlight)"
$r = Do-Steps 'Up twice wraps' @((Key 'Up'), (Key 'Up'))
Check 'Up from the first row wraps to Other' ($r.highlight -eq 3) "highlight=$($r.highlight)"
$r = Do-Steps 'Down wraps' @((Key 'Down'))
Check 'Down from Other wraps to the first row' ($r.highlight -eq 0) "highlight=$($r.highlight)"
$r = Do-Steps 'Right' @((Key 'Right'))
Check 'Right shows the next part' ($r.part -eq 1) "part=$($r.part)"
$r = Do-Steps 'Right at end' @((Key 'Right'))
Check 'Right on the last part stays there' ($r.part -eq 1) "part=$($r.part)"
$r = Do-Steps 'Left' @((Key 'Left'))
Check 'Left shows the previous part' ($r.part -eq 0) "part=$($r.part)"
$r = Do-Steps 'Space picks' @((Key 'Down'), (Key 'Space'))
Check 'Space picks the highlighted row and moves on' ((Picks $r 0) -eq '1' -and $r.part -eq 1) "picks=$(Picks $r 0) part=$($r.part)"
$r = Do-Steps 'Enter picks' @((Key 'Return'))
Check 'Enter picks the highlighted row' ((Picks $r 1) -eq '0') "picks=$(Picks $r 1)"
$r = Do-Steps '1 submits' @((Key 'D1'))
Check 'the 1 key presses Submit (sample: nothing sent)' ($r.status -match 'nothing was sent') "status='$($r.status)'"
$r = Do-Steps 'Esc' @((Key 'Escape'))
Check 'Esc cancels (sample: nothing sent)' ($r.keyUsed -and $r.status -match 'nothing was sent') "status='$($r.status)'"
$r = Do-Steps 'Enter under Other goes on' @(@{ do = 'tab'; index = 0 }, (Click 3), @{ do = 'type'; text = 'purple' }, @{ do = 'enter' })
Check 'Enter in the Other box goes to the next part' ($r.part -eq 1 -and @($r.other)[0] -eq 'purple') "part=$($r.part) other='$(@($r.other)[0])'"

"=== 6. Awkward content ==="
$long = 'Sample only: ' + ('a very long question that has to wrap over several lines without being cut off ' * 3)
Show-Sample @(@{ question = $long; header = 'Long header!'; multiSelect = $false; options = @(1..6 | ForEach-Object { @{ label = "Choice number $_ with a long name that wraps"; description = ('A long description that should wrap neatly. ' * 2) } }) })
$r = Do-Steps 'last of many' @((Click 5))
Check 'six long choices: the last one can be picked' ((Picks $r 0) -eq '5' -and $r.boxVisible) (Picks $r 0)
Show-Sample @(@{ question = 'Sample: no descriptions, symbols < > & " '' and emoji.'; header = 'Odd'; multiSelect = $false; options = @(@{ label = 'Yes & no <ok>' }, @{ label = 'It''s "fine"' }) })
$r = Do-Steps 'odd characters' @((Click 1))
Check 'choices without descriptions and with symbols work' ((Picks $r 0) -eq '1') (Picks $r 0)

"=== 5b. Real key presses, from each place the cursor can be ==="
function Press($key, $where) { @{ do = 'realkey'; key = $key; focus = $where } }
$clear = @{ do = 'clearstatus' }
Show-Sample @((Q 'Sample only (automatic check).' 'Sample' $false @('Tea', 'Coffee', 'Milk')))
$r = Do-Steps 'Enter, nothing chosen, cursor in message box' @($clear, (Press 'Return' 'message'))
Check 'cursor really is in the message box for this check' ($r.cursorIn -eq 'TextBox') "cursor in $($r.cursorIn)"
Check 'Enter with nothing chosen does not send, and says what is missing' ($r.status -match 'Choose an answer' -and $r.questionOnScreen) "status='$($r.status)' used=$($r.keyUsed)"
$r = Do-Steps 'Enter after a choice, cursor in message box' @((Click 1), $clear, (Press 'Return' 'message'))
Check 'Enter in the empty message box sends the answers' ($r.keyUsed -and $r.status -match 'nothing was sent') "status='$($r.status)' used=$($r.keyUsed)"
$r = Do-Steps 'Enter with a typed message waiting' @(@{ do = 'message'; text = 'a message I am typing' }, $clear, (Press 'Return' 'message'), @{ do = 'message'; text = '' })
Check 'Enter while a message is typed leaves the question alone' (-not $r.keyUsed -and $r.status -eq '') "status='$($r.status)' used=$($r.keyUsed)"
$r = Do-Steps 'Enter, cursor on the question box' @($clear, (Press 'Return' 'card'))
Check 'Enter on the question box sends the answers when ready' ($r.keyUsed -and $r.status -match 'nothing was sent') "status='$($r.status)' cursor in $($r.cursorIn)"
$r = Do-Steps 'arrow then Enter picks another row first' @($clear, (Press 'Down' 'card'), (Press 'Return' 'card'))
Check 'Down then Enter picks the new row instead of sending' ((Picks $r 0) -eq '2' -and $r.status -eq '') "picks=$(Picks $r 0) status='$($r.status)'"
$r = Do-Steps '1 key on the question box' @($clear, (Press 'D1' 'card'))
Check 'the 1 key on the question box sends the answers' ($r.status -match 'nothing was sent') "status='$($r.status)'"
$r = Do-Steps '1 key while cursor in message box' @($clear, (Press 'D1' 'message'))
Check 'the 1 key in the message box is left for typing' (-not $r.keyUsed -and $r.status -eq '') "status='$($r.status)' used=$($r.keyUsed)"
$r = Do-Steps 'Space on the question box' @((Press 'Up' 'card'), (Press 'Space' 'card'))
Check 'Up then Space picks that row' ((Picks $r 0) -eq '1') "picks=$(Picks $r 0)"
$r = Do-Steps 'Esc on the question box' @($clear, (Press 'Escape' 'card'))
Check 'Esc on the question box cancels' ($r.keyUsed -and $r.status -match 'nothing was sent') "status='$($r.status)'"
$r = Do-Steps 'Other, type, Enter on the only part' @((Click 3), @{ do = 'type'; text = 'my answer' }, $clear, @{ do = 'enter' })
Check 'Enter in the Other box on the last part sends the answers' ($r.status -match 'nothing was sent') "status='$($r.status)'"
$r = Do-Steps 'Other empty, Enter' @(@{ do = 'type'; text = '' }, $clear, @{ do = 'enter' })
Check 'Enter in an empty Other box sends too (the word Other)' ($r.status -match 'nothing was sent') "status='$($r.status)'"
$r = Do-Steps 'Esc in the Other box' @($clear, (Press 'Escape' 'other'))
Check 'Esc while typing under Other cancels' ($r.keyUsed -and $r.status -match 'nothing was sent') "status='$($r.status)' cursor in $($r.cursorIn)"
$r = Do-Steps 'arrow keys while typing under Other' @((Press 'Down' 'other'))
Check 'arrow keys while typing under Other are left for the text' (-not $r.keyUsed) "used=$($r.keyUsed)"

"=== 6b. The box stays where it is when a choice is clicked ==="
$tall = @{ question = 'Sample only: a tall question, so the box has to scroll.'; header = 'Tall'; multiSelect = $false; options = @(1..7 | ForEach-Object { @{ label = "Choice number $_"; description = ('A description long enough to take two lines in the narrow box. ' * 2) } }) }
Show-Sample @($tall)
$r = Do-Steps 'click at top' @((Click 0))
Check 'the sample is tall enough to scroll' ($r.canScroll -gt 60) "can scroll $($r.canScroll)"
Check 'clicking the first choice does not move the box' ($r.scrolledTo -eq 0) "scrolled to $($r.scrolledTo)"
$r = Do-Steps 'click second at top' @((Click 1))
Check 'clicking another choice at the top does not move the box' ($r.scrolledTo -eq 0) "scrolled to $($r.scrolledTo)"
$r = Do-Steps 'scroll then click' @(@{ do = 'scroll'; to = 70 }, (Click 4))
Check 'after scrolling down, a click keeps that place' ([Math]::Abs($r.scrolledTo - 70) -le 2) "scrolled to $($r.scrolledTo)"
$r = Do-Steps 'click again there' @((Click 5), (Click 6))
Check 'more clicks still keep that place' ([Math]::Abs($r.scrolledTo - 70) -le 2) "scrolled to $($r.scrolledTo)"
$tallMulti = @{ question = 'Sample only: a tall tick-box question.'; header = 'Tall'; multiSelect = $true; options = $tall.options }
Show-Sample @($tallMulti)
$r = Do-Steps 'scroll then tick' @(@{ do = 'scroll'; to = 50 }, (Click 3), (Click 4))
Check 'ticking boxes after scrolling keeps that place' ([Math]::Abs($r.scrolledTo - 50) -le 2 -and (Picks $r 0) -eq '3,4') "scrolled to $($r.scrolledTo), picks $(Picks $r 0)"
Show-Sample @((Q 'Sample part 1.' 'One' $false @('Red', 'Blue')), $tall)
$r = Do-Steps 'next part starts at top' @((Click 0))
Check 'a new part starts at its top' ($r.part -eq 1 -and $r.scrolledTo -eq 0) "part $($r.part), scrolled to $($r.scrolledTo)"
Clear-Sample

"=== 7. The whole way through the helper (a made-up question, not Claude's) ==="
function Run-Helper($id, $questions, $steps, $waitMs) {
    Remove-Item $questionFile, $answerFile -ErrorAction SilentlyContinue -Confirm:$false
    $in = Join-Path $work "$id.in.json"; $out = Join-Path $work "$id.out.json"
    Remove-Item $out -ErrorAction SilentlyContinue -Confirm:$false
    [System.IO.File]::WriteAllText($in, (@{ session_id = 'selftest'; tool_name = 'AskUserQuestion'; tool_use_id = $id; tool_input = @{ questions = @($questions) } } | ConvertTo-Json -Depth 8 -Compress), $utf8)
    $p = Start-Process cmd -ArgumentList '/c', "node `"$hook`" < `"$in`" > `"$out`"" -WindowStyle Hidden -PassThru
    $shown = Wait-For { Test-Path $questionFile } 4000
    Start-Sleep -Milliseconds 900
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    $r = if ($steps) { Do-Steps $id $steps } else { $null }
    $ended = $p.WaitForExit($waitMs)
    $took = $clock.ElapsedMilliseconds
    if (-not $ended) { try { $p.Kill() } catch { } }
    $text = if (Test-Path $out) { [System.IO.File]::ReadAllText($out) } else { '' }
    $reply = $null; if ($text.Trim()) { try { $reply = $text | ConvertFrom-Json } catch { } }
    [pscustomobject]@{ shown = $shown; ended = $ended; ms = $took; report = $r; reply = $reply; raw = $text }
}
$q1 = (Q 'Self-test: which fruit?' 'Fruit' $false @('Apple', 'Banana', 'Cherry'))
$h = Run-Helper 'selftest-single' @($q1) @((Click 1), @{ do = 'submit' }) 6000
$a = $h.reply.hookSpecificOutput
Check 'helper: question reaches the player' ($h.shown) 'question file never appeared'
Check 'helper: one choice arrives as picked' ($a.permissionDecision -eq 'allow' -and $a.updatedInput.answers.'Self-test: which fruit?' -eq 'Banana') "reply=$($h.raw)"
Check 'helper: box closes at once after Submit' ($h.report -and -not $h.report.boxVisible -and $h.report.answered) "visible=$($h.report.boxVisible)"
Check 'helper: Submit to answer delivered in under a second' ($h.ended -and $h.ms -lt 1000) "$($h.ms) ms"
"      (Submit to delivered: $($h.ms) ms)"

$q2 = (Q 'Self-test: which drinks?' 'Drinks' $true @('Tea', 'Coffee', 'Milk'))
$h = Run-Helper 'selftest-multi' @($q1, $q2) @((Click 2), (Click 0), (Click 2), @{ do = 'submit' }) 6000
$a = $h.reply.hookSpecificOutput.updatedInput.answers
Check 'helper: two parts both arrive' ($a.'Self-test: which fruit?' -eq 'Cherry' -and $a.'Self-test: which drinks?' -eq 'Tea, Milk') "reply=$($h.raw)"

$h = Run-Helper 'selftest-other' @($q1, $q2) @((Click 3), @{ do = 'type'; text = '  dragon fruit "sweet" & ripe  ' }, @{ do = 'enter' }, (Click 1), (Click 3), @{ do = 'type'; text = 'lassi' }, @{ do = 'submit' }) 6000
$a = $h.reply.hookSpecificOutput.updatedInput.answers
Check 'helper: typed Other text arrives, trimmed, symbols intact' ($a.'Self-test: which fruit?' -eq 'dragon fruit "sweet" & ripe') "got '$($a.'Self-test: which fruit?')'"
Check 'helper: a tick plus Other arrive together' ($a.'Self-test: which drinks?' -eq 'Coffee, lassi') "got '$($a.'Self-test: which drinks?')'"
Check 'helper: the question list is passed back unchanged' (@($h.reply.hookSpecificOutput.updatedInput.questions).Count -eq 2) "count=$(@($h.reply.hookSpecificOutput.updatedInput.questions).Count)"

$h = Run-Helper 'selftest-cancel' @($q1) @(@{ do = 'cross' }) 6000
Check 'helper: the cross cancels the question' ($h.reply.hookSpecificOutput.permissionDecision -eq 'deny') "reply=$($h.raw)"
$h = Run-Helper 'selftest-esc' @($q1) @((Key 'Escape')) 6000
Check 'helper: Esc cancels the question' ($h.reply.hookSpecificOutput.permissionDecision -eq 'deny') "reply=$($h.raw)"
$h = Run-Helper 'selftest-key1' @($q1) @((Key 'Down'), (Key 'Down'), (Key 'Space'), (Key 'D1')) 6000
Check 'helper: arrows, Space and the 1 key answer without the mouse' ($h.reply.hookSpecificOutput.updatedInput.answers.'Self-test: which fruit?' -eq 'Cherry') "reply=$($h.raw)"
$h = Run-Helper 'selftest-enter' @($q1) @((Click 0), @{ do = 'realkey'; key = 'Return'; focus = 'message' }) 6000
Check 'helper: click a choice, then Enter, answers without touching Submit' ($h.reply.hookSpecificOutput.updatedInput.answers.'Self-test: which fruit?' -eq 'Apple') "reply=$($h.raw)"
$h = Run-Helper 'selftest-other-enter' @($q1) @((Click 3), @{ do = 'type'; text = 'kiwi' }, @{ do = 'enter' }) 6000
Check 'helper: Other, type, Enter answers with the typed text' ($h.reply.hookSpecificOutput.updatedInput.answers.'Self-test: which fruit?' -eq 'kiwi') "reply=$($h.raw)"
$h = Run-Helper 'selftest-other-empty' @($q1, $q2) @((Click 0), (Click 1), (Click 3), @{ do = 'submit' }) 6000
$a = $h.reply.hookSpecificOutput.updatedInput.answers
Check 'helper: Other ticked with nothing typed sends the word Other, as VS Code does' ($a.'Self-test: which drinks?' -eq 'Coffee, Other') "got '$($a.'Self-test: which drinks?')'"
Check 'helper: files are tidied up afterwards' (-not (Test-Path $questionFile) -and -not (Test-Path $answerFile)) 'question.json or answer.json left behind'

"=== 7b. Question on screen in VS Code as well ==="
# The helper run at the moment VS Code shows its own question box.
function Start-Helper($id, $event) {
    Remove-Item $questionFile, $answerFile -ErrorAction SilentlyContinue -Confirm:$false
    $in = Join-Path $work "$id.in.json"; $out = Join-Path $work "$id.out.json"
    Remove-Item $out -ErrorAction SilentlyContinue -Confirm:$false
    [System.IO.File]::WriteAllText($in, (@{ hook_event_name = $event; tool_name = 'AskUserQuestion'; tool_use_id = $id; tool_input = @{ questions = @($q1) } } | ConvertTo-Json -Depth 8 -Compress), $utf8)
    $p = Start-Process cmd -ArgumentList '/c', "node `"$hook`" < `"$in`" > `"$out`"" -WindowStyle Hidden -PassThru
    [void](Wait-For { Test-Path $questionFile } 4000)
    Start-Sleep -Milliseconds 900
    @{ process = $p; out = $out }
}
$h = Start-Helper 'selftest-both' 'PermissionRequest'
[void](Do-Steps 'both' @((Click 0), @{ do = 'submit' }))
[void]$h.process.WaitForExit(5000)
$text = if (Test-Path $h.out) { [System.IO.File]::ReadAllText($h.out) } else { '' }
$d = $null; if ($text.Trim()) { $d = ($text | ConvertFrom-Json).hookSpecificOutput }
Check 'answer from the player is accepted while VS Code shows its box' ($d.hookEventName -eq 'PermissionRequest' -and $d.decision.behavior -eq 'allow' -and $d.decision.updatedInput.answers.'Self-test: which fruit?' -eq 'Apple') "reply=$text"
$h = Start-Helper 'selftest-both-cancel' 'PermissionRequest'
[void](Do-Steps 'both cancel' @(@{ do = 'cross' }))
[void]$h.process.WaitForExit(5000)
$text = if (Test-Path $h.out) { [System.IO.File]::ReadAllText($h.out) } else { '' }
Check 'cancel from the player is accepted while VS Code shows its box' ($text -match '"behavior":"deny"') "reply=$text"
# Answered in VS Code instead: the player tells the helper to stand down.
$h = Start-Helper 'selftest-vscode-first' 'PermissionRequest'
[System.IO.File]::WriteAllText($answerFile, '{"id":"selftest-vscode-first","action":"vscode"}', $utf8)
$ended = $h.process.WaitForExit(4000)
$text = if (Test-Path $h.out) { [System.IO.File]::ReadAllText($h.out) } else { '' }
Check 'when VS Code answers first, the helper stands down and says nothing' ($ended -and -not $text.Trim()) "ended=$ended reply='$text'"
Check 'and its question file is removed, so the box in the player closes' (Wait-For { -not (Test-Path $questionFile) } 2000) 'question.json still there'
if (-not $h.process.HasExited) { try { $h.process.Kill() } catch { } }

"=== 8. Two chats asking at once ==="
$in1 = Join-Path $work 'two1.in.json'; $out1 = Join-Path $work 'two1.out.json'; $in2 = Join-Path $work 'two2.in.json'; $out2 = Join-Path $work 'two2.out.json'
Remove-Item $out1, $out2 -ErrorAction SilentlyContinue -Confirm:$false
[System.IO.File]::WriteAllText($in1, (@{ tool_use_id = 'selftest-two-a'; tool_input = @{ questions = @($q1) } } | ConvertTo-Json -Depth 8 -Compress), $utf8)
[System.IO.File]::WriteAllText($in2, (@{ tool_use_id = 'selftest-two-b'; tool_input = @{ questions = @($q1) } } | ConvertTo-Json -Depth 8 -Compress), $utf8)
$p1 = Start-Process cmd -ArgumentList '/c', "node `"$hook`" < `"$in1`" > `"$out1`"" -WindowStyle Hidden -PassThru
Start-Sleep -Milliseconds 700
$p2 = Start-Process cmd -ArgumentList '/c', "node `"$hook`" < `"$in2`" > `"$out2`"" -WindowStyle Hidden -PassThru
Start-Sleep -Milliseconds 1300
[void](Do-Steps 'two-a' @((Click 0), @{ do = 'submit' }))
[void]$p1.WaitForExit(5000)
$second = Wait-For { (Test-Path $questionFile) -and ([System.IO.File]::ReadAllText($questionFile) -match 'selftest-two-b') } 5000
Start-Sleep -Milliseconds 900
[void](Do-Steps 'two-b' @((Click 2), @{ do = 'submit' }))
[void]$p2.WaitForExit(5000)
$r1 = if (Test-Path $out1) { [System.IO.File]::ReadAllText($out1) } else { '' }; $r2 = if (Test-Path $out2) { [System.IO.File]::ReadAllText($out2) } else { '' }
Check 'first chat gets its own answer' ($r1 -match '"Apple"') "reply=$r1"
Check 'second chat waits its turn, is shown next and gets its own answer' ($second -and $r2 -match '"Cherry"') "shown=$second reply=$r2"
foreach ($p in $p1, $p2) { if (-not $p.HasExited) { try { $p.Kill() } catch { } } }

"=== 9. Player closed: VS Code keeps the question ==="
$stale = Join-Path $work 'closed.in.json'
[System.IO.File]::WriteAllText($stale, (@{ tool_use_id = 'selftest-closed'; tool_input = @{ questions = @($q1) } } | ConvertTo-Json -Depth 8 -Compress), $utf8)
$fakeBridge = Join-Path $work 'no_player'
Remove-Item $fakeBridge -Recurse -Force -ErrorAction SilentlyContinue -Confirm:$false
New-Item -ItemType Directory -Force (Join-Path $fakeBridge 'bridge') | Out-Null
Copy-Item $hook (Join-Path $fakeBridge 'question_hook.js')
$clock = [System.Diagnostics.Stopwatch]::StartNew()
$none = cmd /c "node `"$(Join-Path $fakeBridge 'question_hook.js')`" < `"$stale`""
Check 'with no player open the helper stays silent, quickly' (-not "$none".Trim() -and $clock.ElapsedMilliseconds -lt 1500) "output='$none' in $($clock.ElapsedMilliseconds) ms"
$bad = cmd /c "echo not json | node `"$hook`""
Check 'nonsense input does not break the helper' (-not "$bad".Trim()) "output='$bad'"

Clear-Sample
Remove-Item $questionFile, $answerFile, $stepFile, $resultFile -ErrorAction SilentlyContinue -Confirm:$false
""
"Slowest single click or key inside the player: $($script:slowest) ms"
"Checks: $($script:checks)   Failed: $($script:fails)"
