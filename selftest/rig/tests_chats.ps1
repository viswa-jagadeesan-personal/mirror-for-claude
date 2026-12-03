# Tests of the chat list, phase tags and tiny bar (chats.ps1) and of their
# scanner (sessions_scan.js). Part 1 runs the scanner on made-up chats with a
# fixed clock; part 2 drives the TEST copy of the player. Nothing here reads
# or changes Claude's real chats.
param([switch]$ShowPass)
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$playerRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$scan = Join-Path $playerRoot 'sessions_scan.js'
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
function ErrSize { if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 } }
$errBefore = ErrSize

# ---------------------------------------------------------------- part 1: the scanner
$t0 = [datetime]::Parse('2026-11-06T10:00:00Z').ToUniversalTime()
$fake = Join-Path $script:rigWork 'chats_fake'
Remove-Item $fake -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue
$fp = Join-Path $fake 'projects'; $fb = Join-Path $fake 'bridge'
New-Item -ItemType Directory -Force (Join-Path $fp 'C--work-alpha'), (Join-Path $fp 'C--work-beta'), (Join-Path $fb 'compacting') | Out-Null
function At($minutesAgo) { $t0.AddMinutes(-$minutesAgo).ToString('o') }
function U($text, $ago, $extra = @{}) { $o = @{ type = 'user'; timestamp = (At $ago); cwd = 'C:\work\alpha'; entrypoint = 'claude-vscode'; message = @{ role = 'user'; content = $text } }; foreach ($k in $extra.Keys) { $o[$k] = $extra[$k] }; J $o }
function A($ago, $stop, $blocks) { J @{ type = 'assistant'; timestamp = (At $ago); message = @{ model = 'claude-opus-5-5'; stop_reason = $stop; content = @($blocks) } } }
function ResLine($id, $ago) { J @{ type = 'user'; timestamp = (At $ago); message = @{ role = 'user'; content = @(@{ type = 'tool_result'; tool_use_id = $id; content = 'ok' }) } } }
function Chat($folder, $name, $lines, $mtimeAgo) {
    $f = Join-Path (Join-Path $fp $folder) "$name.jsonl"
    [System.IO.File]::WriteAllText($f, (($lines -join "`n") + "`n"), $script:utf8)
    (Get-Item $f).LastWriteTimeUtc = $t0.AddMinutes(-$mtimeAgo)
}
$text = { param($t) @{ type = 'text'; text = $t } }
$tool = { param($id, $name, $in) @{ type = 'tool_use'; id = $id; name = $name; input = $in } }

Chat 'C--work-alpha' 'working' @((U 'Build the page' 3), (A 2 'tool_use' (& $tool 't1' 'Bash' @{ command = 'npm test'; description = 'Run the tests' }))) 1
Chat 'C--work-alpha' 'done' @((U 'Fix the bug' 8), (A 5 'end_turn' (& $text 'Fixed it.'))) 5
Chat 'C--work-alpha' 'waiting' @((U 'Old work' 50), (A 45 'end_turn' (& $text 'Done long ago.'))) 45
Chat 'C--work-alpha' 'idle' @((U 'Ancient' 300), (A 299 'end_turn' (& $text 'x'))) 299
Chat 'C--work-beta' 'asking' @((U 'Pick one' 2), (A 1 'tool_use' (& $tool 'q1' 'AskUserQuestion' @{ questions = @(@{ question = 'Which?' }) }))) 1
Chat 'C--work-beta' 'perm' @((U 'Delete the build' 2), (A 1 'tool_use' (& $tool 'p1' 'Bash' @{ command = 'rm -rf build'; description = 'Delete the build folder' }))) 1
Chat 'C--work-beta' 'compact' @((U 'Long chat' 30), (A 29 'end_turn' (& $text 'ok'))) 1
Chat 'C--work-beta' 'stale' @((U 'Run it' 40), (A 39 'tool_use' (& $tool 's1' 'Bash' @{ command = 'x'; description = 'Something long' }))) 39
Chat 'C--work-beta' 'interrupted' @((U 'Go' 6), (U '[Request interrupted by user]' 4)) 4
Chat 'C--work-beta' 'titled' @((U '<ide_opened_file>a.txt</ide_opened_file> Please rename things' 7), (J @{ type = 'ai-title'; aiTitle = 'Renaming things' }), (J @{ type = 'custom-title'; customTitle = 'My own name' }), (A 6 'end_turn' (& $text 'Renamed.'))) 6
Chat 'C--work-beta' 'result' @((U 'Read it' 3), (A 2 'tool_use' (& $tool 'r1' 'Read' @{ file_path = 'C:\a\b.txt' })), (ResLine 'r1' 1)) 1
Chat 'C--work-beta' 'compacted' @((U 'Was compacted' 9), (J @{ type = 'system'; subtype = 'compact_boundary'; timestamp = (At 2) }), (A 1 'end_turn' (& $text 'back'))) 1
Chat 'C--work-beta' 'old2days' @((U 'Way old' 3000), (A 2999 'end_turn' (& $text 'x'))) 2999
[System.IO.File]::WriteAllText((Join-Path (Join-Path $fp 'C--work-beta') 'empty.jsonl'), '')
[System.IO.File]::WriteAllText((Join-Path $fp 'C--work-beta\broken.jsonl'), "not json at all`n{also broken`n")
(Get-Item (Join-Path $fp 'C--work-beta\broken.jsonl')).LastWriteTimeUtc = $t0.AddMinutes(-3)
[System.IO.File]::WriteAllText((Join-Path $fb 'permission.json'), (J @{ id = 'perm-1'; session = 'perm'; tool = 'Bash'; words = 'Delete the build folder' }))
[System.IO.File]::WriteAllText((Join-Path $fb 'compacting\compact.json'), (J @{ session = 'compact'; time = (At 0.5) }))
[System.IO.File]::WriteAllText((Join-Path $fb 'compacting\compacted.json'), (J @{ session = 'compacted'; time = (At 3) }))

$sw = [Diagnostics.Stopwatch]::StartNew()
$outText = node $scan --once --projects $fp --bridge $fb --now $t0.ToString('o')
$ms = $sw.ElapsedMilliseconds
$out = $outText | ConvertFrom-Json
$by = @{}; foreach ($c in $out.chats) { $by[$c.id] = $c }
function StateOf($id) { if ($by.ContainsKey($id)) { $by[$id].state } else { '(missing)' } }
Check 'scanner: runs once and prints a list' ($out.chats.Count -ge 10) "chats: $($out.chats.Count)"
Check 'scanner: a chat running a step is Processing' ((StateOf 'working') -eq 'working' -and $by.working.tag -eq 'Processing') (StateOf 'working')
Check 'scanner: the step is described in plain words' ($by.working.activity -eq 'Run the tests') "$($by.working.activity)"
Check 'scanner: finished 5 minutes ago is Done' ((StateOf 'done') -eq 'done') (StateOf 'done')
Check 'scanner: finished 45 minutes ago is Waiting' ((StateOf 'waiting') -eq 'waiting') (StateOf 'waiting')
Check 'scanner: nothing for 5 hours is Idle' ((StateOf 'idle') -eq 'idle') (StateOf 'idle')
Check 'scanner: a question waiting is Approval' ((StateOf 'asking') -eq 'approval') (StateOf 'asking')
Check 'scanner: a permission request is Approval with its words' ((StateOf 'perm') -eq 'approval' -and $by.perm.activity -match 'Delete the build folder') "$(StateOf 'perm') / $($by.perm.activity)"
Check 'scanner: a compaction under way is Compacting' ((StateOf 'compact') -eq 'compacting' -and $by.compact.tag -eq 'Compacting') (StateOf 'compact')
Check 'scanner: a finished compaction is no longer Compacting' ((StateOf 'compacted') -ne 'compacting') (StateOf 'compacted')
Check 'scanner: working with no writes for 39 minutes counts as stopped' ((StateOf 'stale') -eq 'waiting' -and $by.stale.activity -match 'Stopped') "$(StateOf 'stale') / $($by.stale.activity)"
Check 'scanner: an interrupted chat is Waiting, not Done' ((StateOf 'interrupted') -eq 'waiting') (StateOf 'interrupted')
Check 'scanner: the name you gave a chat wins' ($by.titled.title -eq 'My own name') "$($by.titled.title)"
Check 'scanner: a tool result means Claude is working' ((StateOf 'result') -eq 'working') (StateOf 'result')
Check 'scanner: chats older than a day are left out' (-not $by.ContainsKey('old2days')) 'listed'
Check 'scanner: empty records are left out' (-not $by.ContainsKey('empty')) 'listed'
Check 'scanner: a broken record does not stop the scan' ($out.chats.Count -ge 10) 'scan failed'
Check 'scanner: project name from the working folder' ($by.working.project -eq 'alpha') "$($by.working.project)"
Check 'scanner: knows where the chat runs (VS Code)' ($by.working.entrypoint -eq 'claude-vscode') "$($by.working.entrypoint)"
$order = @($out.chats | ForEach-Object { [int]$_.rank })
$sorted = $true; for ($i = 1; $i -lt $order.Count; $i++) { if ($order[$i] -lt $order[$i - 1]) { $sorted = $false } }
Check 'scanner: most urgent first (approval, working, done, waiting, idle)' ($sorted -and $out.chats[0].state -eq 'approval') "$($out.chats | ForEach-Object { $_.state })"
Check 'scanner: one look takes under 1.5 s (Node start included)' ($ms -lt 1500) "$ms ms"
# Without the first message in a chat, the title falls back to the folder.
Chat 'C--work-alpha' 'notitle' @((A 2 'end_turn' (& $text 'hi'))) 2
$out2 = node $scan --once --projects $fp --bridge $fb --now $t0.ToString('o') | ConvertFrom-Json
$nt = @($out2.chats | Where-Object id -eq 'notitle')[0]
Check 'scanner: a chat with no message of yours gets the folder name' ($nt -and $nt.title -eq 'alpha') "$($nt.title)"
# No chats at all: an empty list, no error.
$none = Join-Path $fake 'none'; New-Item -ItemType Directory -Force $none | Out-Null
$out3 = node $scan --once --projects $none --bridge $fb | ConvertFrom-Json
Check 'scanner: no chats gives an empty list' ($out3 -and @($out3.chats).Count -eq 0) "$out3"
$out4 = node $scan --once --projects (Join-Path $fake 'missing') --bridge $fb | ConvertFrom-Json
Check 'scanner: a missing projects folder gives an empty list' ($out4 -and @($out4.chats).Count -eq 0) "$out4"
# A big record (5 MB): only its end is read, so it stays quick.
$big = Join-Path $fp 'C--work-alpha\big.jsonl'
$sb = New-Object System.Text.StringBuilder
$filler = 'x' * 900
for ($i = 0; $i -lt 5500; $i++) { [void]$sb.Append((U "line $i $filler" 20)).Append("`n") }
[void]$sb.Append((A 1 'end_turn' (& $text 'big done'))).Append("`n")
[System.IO.File]::WriteAllText($big, $sb.ToString(), $script:utf8)
(Get-Item $big).LastWriteTimeUtc = $t0.AddMinutes(-1)
$sw.Restart()
$out5 = node $scan --once --projects $fp --bridge $fb --now $t0.ToString('o') | ConvertFrom-Json
$ms5 = $sw.ElapsedMilliseconds
$bg = @($out5.chats | Where-Object id -eq 'big')[0]
Check 'scanner: a 5 MB record is read from its end (Done, under 1.5 s)' ($bg -and $bg.state -eq 'done' -and $ms5 -lt 1500) "$($bg.state) $ms5 ms"

# The compact hook leaves its note where the scanner looks.
$hookBridge = Join-Path $fake 'hookbridge'
$callFile = Join-Path $fake 'compact_call.json'
[System.IO.File]::WriteAllText($callFile, (J @{ session_id = 'abc-123'; transcript_path = 'C:\x.jsonl'; trigger = 'auto'; hook_event_name = 'PreCompact' }))
$p = Start-Process cmd.exe -ArgumentList "/c set MINI_PLAYER_BRIDGE=$hookBridge&& node `"$playerRoot\compact_hook.js`" < `"$callFile`"" -WindowStyle Hidden -PassThru
[void]$p.WaitForExit(8000)
$note = Join-Path $hookBridge 'compacting\abc-123.json'
$noteOk = (Test-Path $note) -and ((Get-Content $note -Raw | ConvertFrom-Json).trigger -eq 'auto')
Check 'compact hook: leaves a note for the chat' $noteOk "$note"
[System.IO.File]::WriteAllText($callFile, 'not json')
$p = Start-Process cmd.exe -ArgumentList "/c set MINI_PLAYER_BRIDGE=$hookBridge&& node `"$playerRoot\compact_hook.js`" < `"$callFile`"" -WindowStyle Hidden -PassThru
[void]$p.WaitForExit(8000)
Check 'compact hook: bad input is ignored quietly' ($p.ExitCode -eq 0) "exit $($p.ExitCode)"

# ---------------------------------------------------------------- part 2: the window
$rp = Join-Path $script:rigWork 'projects'
$rb = Join-Path $script:rigHome 'bridge'
Remove-Item (Join-Path $rb 'permission*.json') -ErrorAction SilentlyContinue -Confirm:$false
$r = RigJson '@{ loaded = [bool]$chatsTick; box = "$($chatsBox.Parent.GetType().Name)"; tiny = [bool]$tinyWin } | ConvertTo-Json -Compress'
Check 'window: chats.ps1 is loaded' ($r.loaded -and $r.tiny) "$r"
Check 'window: chat list sits under the top bar' ($r.box -eq 'StackPanel') "$r"
$beat = Wait-Rig '(Test-Path (Join-Path $dir "bridge\sessions_alive.txt"))' 12000
Check 'window: the player starts its scanner by itself' $beat 'no sign of life from the scanner'

# The test player follows rig-session.jsonl. Two more chats: one working, one asking.
$now = (Get-Date).ToUniversalTime()
function Live($name, $lines) { $f = Join-Path $rp "test-project\$name.jsonl"; [System.IO.File]::WriteAllText($f, (($lines -join "`n") + "`n"), $script:utf8); $f }
function LU($text) { J @{ type = 'user'; timestamp = $now.ToString('o'); cwd = 'C:\rig\other'; message = @{ role = 'user'; content = $text } } }
function ResLineNow($id) { J @{ type = 'user'; timestamp = $now.ToString('o'); message = @{ role = 'user'; content = @(@{ type = 'tool_result'; tool_use_id = $id; content = 'B' }) } } }
function LA($stop, $blocks) { J @{ type = 'assistant'; timestamp = $now.ToString('o'); message = @{ model = 'claude-opus-5-5'; stop_reason = $stop; content = @($blocks) } } }
Reset-Record
Add-Record @((UserLine 'rig chat here'), (SayLine 'hello from rig'))
$busyFile = Live 'rig-busy' @((LU 'Busy chat'), (LA 'tool_use' (& $tool 'b1' 'Bash' @{ command = 'sleep'; description = 'Working hard' })))
$askFile = Live 'rig-ask' @((LU 'Asking chat'), (LA 'tool_use' (& $tool 'a1' 'AskUserQuestion' @{ questions = @(@{ question = 'Which one?' }) })))
# The player sticks to the chat in view (it is the newest at first).
[void](Rig '& $chatsFollow (Join-Path (Join-Path $projectsRoot "test-project") "rig-session.jsonl"); "ok"')
$listed = Wait-Rig '@($script:chatsList).Count -ge 3' 25000
Check 'window: the list knows all three chats' $listed (Rig '"$(@($script:chatsList).Count)"')
$shown = Wait-Rig '$chatsBox.Visibility -eq "Visible"' 5000
Check 'window: list shows by itself when another chat needs you' $shown (Rig '"$($chatsBox.Visibility)"')
$r = RigJson '$rows = @($chatsStack.Children | Where-Object { $_ -is [System.Windows.Controls.Grid] }); @{ rows = $rows.Count; first = "$($rows[0].Tag)"; tags = @($rows | ForEach-Object { $_.Children[2].Child.Text }) } | ConvertTo-Json -Compress'
Check 'window: one row per chat' ($r.rows -ge 3) "$r"
Check 'window: the asking chat is at the top' ($r.first -like '*rig-ask.jsonl') "$r"
Check 'window: rows carry phase tags' (@($r.tags) -contains 'Approval' -and @($r.tags) -contains 'Processing') "$r"
# Each row has its jump button.
$r = RigJson '$row = @($chatsStack.Children | Where-Object { $_ -is [System.Windows.Controls.Grid] })[0]; @{ jump = "$($row.Children[3].Content)"; tip = "$($row.Children[3].ToolTip)" } | ConvertTo-Json -Compress'
Check 'window: each chat has a >_ button' ($r.jump -eq '>_' -and $r.tip -match 'front') "$r"
$r = RigJson ('$h = & $chatsFindWindow @{ cwd = "' + $playerRoot + '"; entrypoint = "claude-vscode"; project = "mini_player" }; @{ found = ($h -ne [IntPtr]::Zero); title = [MiniPlayerChats.Windows]::Title($h) } | ConvertTo-Json -Compress')
Check 'window: >_ finds a VS Code window to bring forward' ($r.found -and $r.title -match 'Visual Studio Code') "$r"
$r = RigJson '$h = & $chatsFindWindow @{ cwd = "C:\nowhere\zz-no-such-folder"; entrypoint = "cli"; project = "zz" }; @{ title = [MiniPlayerChats.Windows]::Title($h) } | ConvertTo-Json -Compress'
Check 'window: >_ never picks the player itself' ($r.title -notmatch '^(\(!\) |. )?(Mirror for Claude|Claude Mini Player)( TEST)?( \(bar\)| settings)?$') "$r"
# An editor tab may start with the product's name ("Mirror for Claude notes - ... - Visual Studio Code"): still found.
$r = RigJson '@{ m = [bool]([MiniPlayerChats.Windows].GetField("PlayerTitle", [Reflection.BindingFlags]"NonPublic,Static").GetValue($null).IsMatch("Mirror for Claude notes - x - Visual Studio Code")); p = [bool]([MiniPlayerChats.Windows].GetField("PlayerTitle", [Reflection.BindingFlags]"NonPublic,Static").GetValue($null).IsMatch("Mirror for Claude (bar)")); o = [bool]([MiniPlayerChats.Windows].GetField("PlayerTitle", [Reflection.BindingFlags]"NonPublic,Static").GetValue($null).IsMatch("Claude Mini Player")) } | ConvertTo-Json -Compress'
Check 'window: a VS Code tab named after the product is not taken for the player; old and new player titles are' (-not $r.m -and $r.p -and $r.o) "$r"

# Clicking a row follows that chat; clicking it again goes back to the newest.
$click = '$row = @($chatsStack.Children | Where-Object { $_ -is [System.Windows.Controls.Grid] -and "$($_.Tag)" -like "*FILE" })[0]; $a = New-Object System.Windows.Input.MouseButtonEventArgs([System.Windows.Input.Mouse]::PrimaryDevice, 0, [System.Windows.Input.MouseButton]::Left); $a.RoutedEvent = [System.Windows.UIElement]::MouseLeftButtonUpEvent; $row.RaiseEvent($a); "ok"'
[void](Rig ($click.Replace('FILE', 'rig-busy.jsonl')))
$followed = Wait-Rig '$live.path -like "*rig-busy.jsonl" -and $live.pinned -like "*rig-busy.jsonl"' 5000
Check 'window: clicking a chat follows it' $followed (Rig '"$($live.path) | $($live.pinned)"')
Start-Sleep -Milliseconds 6000
$r = (Rig '"$($live.path)"').Trim()
Check 'window: the chosen chat stays in view (not swapped for the newest)' ($r -like '*rig-busy.jsonl') $r
$r = RigJson '@{ phase = $script:phaseShown } | ConvertTo-Json -Compress'
Check 'window: phase tag shows Processing for a working chat' ($r.phase -eq 'working') "$r"
[void](Rig ($click.Replace('FILE', 'rig-busy.jsonl')))
$back = Wait-Rig '-not $live.pinned' 3000
Check 'window: clicking it again follows the newest chat' $back (Rig '"$($live.pinned)"')
[void](Rig ('& $chatsFollow (Join-Path (Join-Path $projectsRoot "test-project") "rig-ask.jsonl"); "ok"'))
$asked = Wait-Rig '$script:phaseShown -eq "approval"' 6000
Check 'window: phase tag shows Approval while Claude asks' $asked (Rig '"$($script:phaseShown)"')

# Narrow window: the tag shrinks to a dot so the chat's heading keeps room
# (at 313 px the heading had vanished, 2026-11-07); wide: the full word.
$widthBefore = (Rig '"$($window.Width)"').Trim()
$titleBefore = (Rig '"$($live.customTitle)"').Trim()
[void](Rig '$window.Width = 300; $live.customTitle = "A fairly long chat heading for the test"; & $refresh; "ok"')
$small = Wait-Rig '$($window.UpdateLayout(); & $phaseFit; $window.UpdateLayout(); $script:phaseCompact)' 4000
$r = RigJson '@{ compact = $script:phaseCompact; title = [int]$ui.TitleText.ActualWidth; dot = ($phaseHolder.Content -eq $script:phaseDot) } | ConvertTo-Json -Compress'
Check 'window: narrow window shows the tag as a dot' ($small -and $r.dot) "$r"
Check 'window: narrow window keeps 90 px or more for the heading' ($r.title -ge 90) "$r"
[void](Rig '$window.Width = 560; "ok"')
$wide = Wait-Rig '$($window.UpdateLayout(); & $phaseFit; $window.UpdateLayout(); -not $script:phaseCompact)' 4000
$r = RigJson '@{ compact = $script:phaseCompact; full = ($phaseHolder.Content -eq $script:phaseFull); tip = "$($phaseHolder.ToolTip)" } | ConvertTo-Json -Compress'
Check 'window: wide window shows the full word again' ($wide -and $r.full) "$r"
Check 'window: the tooltip names the phase' ($r.tip -like 'Approval: *') "$r"
$widthBack = if ($widthBefore -match '^[\d.]+$') { $widthBefore } else { '[double]::NaN' }
[void](Rig "`$window.Width = $widthBack; `$live.customTitle = '$titleBefore'; 'ok'")

# The open list shows every chat; with none, the empty note.
[void](Rig '$script:chatsOpen = $true; & $chatsRender; "ok"')
$r = RigJson '@{ head = "$($chatsStack.Children[0].Children[$chatsStack.Children[0].Children.Count - 1].Text)" } | ConvertTo-Json -Compress'
Check 'window: the full list has its heading' ($r.head -match '^ALL CHATS') "$r"
$emptyText = Rig '$keep = $script:chatsList; $script:chatsList = @(); & $chatsRender; $t = @($chatsStack.Children | Where-Object { $_ -is [System.Windows.Controls.TextBlock] } | ForEach-Object Text) -join "|"; $script:chatsList = $keep; $script:chatsRaw = ""; $script:chatsStamp = [datetime]::MinValue; $t'
Check 'window: with no chats it says how to start one' ($emptyText -match 'No sessions') "$emptyText"
[void](Rig '$script:chatsOpen = $false; & $chatsRender; "ok"')
# Setting "off" hides the list.
[void](Rig '$script:featCfg.chatList = "off"; & $chatsRender; "ok"')
$r = (Rig '"$($chatsBox.Visibility)"').Trim()
Check 'window: setting chatList=off hides the list' ($r -eq 'Collapsed') $r
[void](Rig '$script:featCfg.chatList = "auto"; & $chatsRender; "ok"')

# Tiny bar. First the asking chat gets its answer, so nothing needs you.
$st = [System.IO.File]::Open($askFile, 'Append', 'Write', 'ReadWrite'); try { $by2 = $script:utf8.GetBytes(((ResLineNow 'a1'), (LA 'end_turn' (& $text 'Thanks.')) -join "`n") + "`n"); $st.Write($by2, 0, $by2.Length) } finally { $st.Dispose() }
[void](Wait-Rig '-not (@($script:chatsList) | Where-Object { $_.state -eq "approval" })' 8000)
[void](Rig '& $chatsFollow ""; & $tinyShrink; "ok"')
$tiny = Wait-Rig '$tinyWin.IsVisible -and -not $window.IsVisible' 3000
Check 'tiny: the player shrinks to the bar' $tiny (Rig '"$($tinyWin.IsVisible) $($window.IsVisible)"')
$r = RigJson '@{ w = $tinyBorder.ActualWidth; h = $tinyBorder.ActualHeight; right = [int]($tinyWin.Left + $tinyWin.ActualWidth); pr = [int]($window.Left + $window.ActualWidth); signal = "$($tinyRow.Children[0].GetType().Name)" } | ConvertTo-Json -Compress'
Check 'tiny: the bar is small' ($r.w -lt 260 -and $r.h -le 30) "$r"
Check 'tiny: the bar sits at the player''s right edge' ([Math]::Abs($r.right - $r.pr) -le 2) "$r"
$smallW = $r.w
# A permission request in another chat makes it grow, with the reason.
[System.IO.File]::WriteAllText((Join-Path $rb 'permission.json'), (J @{ id = 'rig-tiny'; session = 'rig-ask'; tool = 'Bash'; words = 'Delete the whole build folder'; input = @{ command = 'rm -rf build' }; canAlways = $false }))
$grew = Wait-Rig '$tinyBorder.ActualWidth -gt 120' 5000
$r = RigJson '@{ w = $tinyBorder.ActualWidth; words = "$(@($tinyRow.Children | Where-Object { $_ -is [System.Windows.Controls.TextBlock] } | ForEach-Object Text) -join "|")"; right = [int]($tinyWin.Left + $tinyWin.ActualWidth); pr = [int]($window.Left + $window.ActualWidth) } | ConvertTo-Json -Compress'
Check 'tiny: the bar grows when Claude needs you' ($grew -and $r.w -gt $smallW) "$r (was $smallW)"
Check 'tiny: the grown bar says why' ($r.words -match 'Delete the whole build folder') "$r"
Check 'tiny: it grows to the left (right edge stays put)' ([Math]::Abs($r.right - $r.pr) -le 2) "$r"
Remove-Item (Join-Path $rb 'permission.json') -ErrorAction SilentlyContinue -Confirm:$false
$shrank = Wait-Rig '$tinyBorder.ActualWidth -lt 120' 5000
Check 'tiny: it shrinks again once answered' $shrank (Rig '"$($tinyBorder.ActualWidth)"')
# Hover opens a glance; it closes again when the mouse is elsewhere.
[void](Rig '$script:tinyHoverAt = (Get-Date).AddSeconds(-1); "ok"')
$glance = Wait-Rig '$window.IsVisible -and -not $tinyWin.IsVisible -and $script:tinyGlance' 3000
Check 'tiny: hovering the bar opens the player' $glance (Rig '"$($window.IsVisible) $($script:tinyGlance)"')
[void](Rig '[void]$ui.MessageInput.Focus(); "ok"')
# (The real pointer may happen to rest over the test window: then the glance
# must stay, which is right; the mouse is not moved by these tests.)
if ((Rig '"$($window.IsMouseOver)"').Trim() -eq 'True') {
    Start-Sleep -Milliseconds 1500
    $stays = (Rig '"$($window.IsVisible)"').Trim() -eq 'True'
    Check 'tiny: the glance stays open while the mouse is over it' $stays 'it closed under the mouse'
    [void](Rig '$script:tinyGlance = $false; $window.Hide(); "ok"')
}
else {
    $closed = Wait-Rig '-not $window.IsVisible -and $tinyWin.IsVisible' 5000
    Check 'tiny: the glance closes when the mouse is not over it' $closed (Rig '"$($window.IsVisible) $($tinyWin.IsVisible)"')
}
# A click opens it for good.
[void](Rig '$a = New-Object System.Windows.Input.MouseButtonEventArgs([System.Windows.Input.Mouse]::PrimaryDevice, 0, [System.Windows.Input.MouseButton]::Left); $a.RoutedEvent = [System.Windows.UIElement]::MouseLeftButtonUpEvent; $tinyBorder.RaiseEvent($a); "ok"')
$open = Wait-Rig '$window.IsVisible -and -not $tinyWin.IsVisible' 3000
Start-Sleep -Milliseconds 2000
$r = (Rig '"$($window.IsVisible) $($tinyWin.IsVisible)"').Trim()
Check 'tiny: a click opens the player and it stays open' ($open -and $r -eq 'True False') $r
# Hiding (as the cross does) brings the bar back while tiny mode is on.
[void](Rig '$window.Hide(); "ok"')
$back = Wait-Rig '$tinyWin.IsVisible' 3000
Check 'tiny: the bar comes back when the player is hidden' $back (Rig '"$($tinyWin.IsVisible)"')
# The cross ends tiny mode.
[void](Rig '& $featShowPlayer; $ui.CloseButton.RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Button]::ClickEvent))); "ok"')
$gone = Wait-Rig '-not $window.IsVisible -and -not $tinyWin.IsVisible -and -not $script:tinyOn' 3000
Check 'tiny: the cross closes both the player and the bar' $gone (Rig '"$($window.IsVisible) $($tinyWin.IsVisible) $($script:tinyOn)"')
[void](Rig '& $featShowPlayer; "ok"')

# Sending: VS Code chats go through the add-on; terminal chats are pasted
# into their own window, and only into a terminal or an editor.
$r = RigJson '@{ vs = (& $chatsSendRoute @{ entrypoint = "claude-vscode" }); cli = (& $chatsSendRoute @{ entrypoint = "cli" }); none = (& $chatsSendRoute $null); sdk = (& $chatsSendRoute @{ entrypoint = "sdk-ts" }); jet = (& $chatsSendRoute @{ entrypoint = "claude-jetbrains" }) } | ConvertTo-Json -Compress'
Check 'send: a VS Code chat goes through the VS Code add-on' ($r.vs -eq 'vscode' -and $r.none -eq 'vscode' -and $r.sdk -eq 'vscode') "$r"
Check 'send: a terminal or JetBrains chat is pasted into its own window' ($r.cli -eq 'window' -and $r.jet -eq 'window') "$r"
Check 'send: the list of windows it may type into has terminals and editors, not browsers' ((RigJson '@{ wt = ($chatsSendTargets -contains "WindowsTerminal"); idea = ($chatsSendTargets -contains "idea64"); chrome = ($chatsSendTargets -contains "chrome"); edge = ($chatsSendTargets -contains "msedge") } | ConvertTo-Json -Compress') | ForEach-Object { $_.wt -and $_.idea -and -not $_.chrome -and -not $_.edge }) 'list wrong'
$r = RigJson '$keep = $script:chatsList; $script:chatsList = @(@{ path = $live.path; entrypoint = "cli"; cwd = "C:\nowhere\zz-no-window-$(Get-Random)"; project = "zz-no-window" }); $pressed = $false; $oldPress = $chatsPress; $chatsPress = { $script:rigPressed = $true; $true }; $script:rigPressed = $false; $h = & $sendElsewhere "hello"; $chatsPress = $oldPress; $script:chatsList = $keep; @{ handled = $h; pressed = $script:rigPressed } | ConvertTo-Json -Compress'
Check 'send: a terminal chat whose window is missing types nothing anywhere' ($r.handled -and -not $r.pressed) "$r"

# Grouped by project (setting chatGroups): each project's chats together under one heading,
# pinned first, projects in the order of their most urgent chat (as in the browser and the terminal).
$r = RigJson '$keep = $script:chatsList; $keepOpen = $script:chatsOpen; $keepG = $script:featCfg.chatGroups; $mk = { param($n, $p, $pin) [pscustomobject]@{ path = "C:\rig-group\$n.jsonl"; id = $n; title = "Chat $n"; project = $p; state = "waiting"; rank = 3; cwd = "C:\$p"; entrypoint = "claude-vscode"; changed = (Get-Date).ToString("o"); pinned = $pin; activity = "" } }; $script:chatsList = @((& $mk "s1" "shop" $false), (& $mk "b1" "blog" $false), (& $mk "s2" "shop" $false), (& $mk "p1" "blog" $true)); $script:chatsOpen = $true; $script:featCfg.chatGroups = $true; & $chatsRender; $seq = @($chatsStack.Children | ForEach-Object { if ($_ -is [System.Windows.Controls.Grid] -and "$($_.Tag)" -like "*rig-group*") { "row:" + [IO.Path]::GetFileNameWithoutExtension("$($_.Tag)") } elseif ($_ -is [System.Windows.Controls.TextBlock] -and $_.Text -cmatch "^(SHOP|BLOG|PINNED)$") { "head:" + $_.Text } }); $script:featCfg.chatGroups = $false; & $chatsRender; $flat = @($chatsStack.Children | ForEach-Object { if ($_ -is [System.Windows.Controls.TextBlock] -and $_.Text -cmatch "^(SHOP|BLOG|PINNED)$") { $_.Text } }).Count; $script:chatsList = $keep; $script:chatsOpen = $keepOpen; $script:featCfg.chatGroups = $keepG; & $chatsRender; @{ seq = ($seq -join " "); flat = $flat } | ConvertTo-Json -Compress'
Check 'groups: pinned first, then each project once with all its chats (shop, shop, blog)' ($r.seq -eq 'head:PINNED row:p1 head:SHOP row:s1 row:s2 head:BLOG row:b1') "$r"
Check 'groups: no project headings when the setting is off' ($r.flat -eq 0) "$r"

# Delete a chat for good (2026-11-13): a small button on idle rows only; asked first; No keeps it, Yes deletes it.
$r = RigJson '$keep = $script:chatsList; $keepOpen = $script:chatsOpen; $mk = { param($n, $st) [pscustomobject]@{ path = "C:\rig-del\$n.jsonl"; id = $n; title = "Chat $n"; project = "p"; state = $st; rank = 3; cwd = "C:\p"; entrypoint = "claude-vscode"; changed = (Get-Date).ToString("o"); activity = "" } }; $script:chatsList = @((& $mk "idle" "done"), (& $mk "busy" "working"), (& $mk "ask" "approval")); $script:chatsOpen = $true; & $chatsRender; $has = @{}; foreach ($g in @($chatsStack.Children | Where-Object { $_ -is [System.Windows.Controls.Grid] -and "$($_.Tag)" -like "*rig-del*" })) { $has[[IO.Path]::GetFileNameWithoutExtension("$($g.Tag)")] = [bool](@($g.Children | Where-Object { $_.Name -eq "ChatDelete" }).Count) }; $script:chatsList = $keep; $script:chatsOpen = $keepOpen; & $chatsRender; $has | ConvertTo-Json -Compress'
Check 'delete: a small delete button on an idle chat only (not while working or asking)' ($r.idle -and -not $r.busy -and -not $r.ask) "$r"
$r = RigJson '$d = Join-Path $projectsRoot "C--rig-delete"; [void][IO.Directory]::CreateDirectory($d); $f = Join-Path $d "victim.jsonl"; [IO.File]::WriteAllText($f, "{}"); $c = [pscustomobject]@{ path = $f; title = "Victim"; state = "done" }; $realConfirm = $smartConfirm; $smartConfirm = { param($t, $h) $false }; & $chatsDelete $c; $kept = Test-Path $f; $smartConfirm = { param($t, $h) $true }; $t0 = Get-Date; & $chatsDelete $c; $ms = [int]((Get-Date) - $t0).TotalMilliseconds; $gone = -not (Test-Path $f); $smartConfirm = $realConfirm; Remove-Item $d -Recurse -Force -ErrorAction SilentlyContinue; @{ kept = $kept; gone = $gone; ms = $ms; said = "$($ui.MessageStatus.Text)" } | ConvertTo-Json -Compress'
Check 'delete: No keeps the chat' ($r.kept) "$r"
Check 'delete: Yes deletes it and says so' ($r.gone -and $r.said -match 'deleted') "$r"
Check "delete: done in $($r.ms) ms (one Node start included; under 1500)" ($r.ms -lt 1500) "$r"

# Past chats (2026-11-13): every chat on the computer; search; Enter opens it here.
$r = RigJson '$d = Join-Path $projectsRoot "C--rig-past"; [void][IO.Directory]::CreateDirectory($d); foreach ($i in 1..30) { $f = Join-Path $d ("old{0:00}.jsonl" -f $i); [IO.File]::WriteAllText($f, ("{""type"":""user"",""timestamp"":""2025-01-01T00:00:00Z"",""cwd"":""C:\\rig\\past"",""message"":{""role"":""user"",""content"":""Old rig task $i""}}" + "`n")); (Get-Item $f).LastWriteTime = (Get-Date).AddDays(-30 - $i) }; $t0 = Get-Date; & $chatsPastOpen; [System.Windows.Threading.Dispatcher]::CurrentDispatcher.Invoke([action]{ }, "Background"); $w = $script:chatsPastWin; $ms = [int]((Get-Date) - $t0).TotalMilliseconds; $list = $w.FindName("PastList"); $n = $list.Items.Count; & $script:chatsPastFill "rig task 17"; $one = $list.Items.Count; $title = "$($list.Items[0].Content.Children[0].Text)"; $list.SelectedIndex = 0; $path = "$($list.Items[0].Tag.path)"; & $script:chatsPastOpenSel; $pinned = "$($live.pinned)"; $closed = -not $w.IsVisible; $live.pinned = ""; Remove-Item $d -Recurse -Force -ErrorAction SilentlyContinue; @{ n = $n; one = $one; title = $title; path = $path; pinned = $pinned; closed = $closed; ms = $ms } | ConvertTo-Json -Compress'
Check 'past chats: the window lists the old chats (30 made-up ones at least)' ($r.n -ge 30) "$r"
Check 'past chats: search finds exactly the one asked for' ($r.one -eq 1 -and $r.title -eq 'Old rig task 17') "$r"
Check 'past chats: Enter opens it here (followed) and closes the window' ($r.pinned -eq $r.path -and $r.closed) "$r"
Check "past chats: the window opens with its list in $($r.ms) ms (one Node start; under 1500)" ($r.ms -lt 1500) "$r"

# Names under the message box's buttons (off by default, as in VS Code).
$r = (Rig '"$($featLabels.Visibility)"').Trim()
Check 'labels: button names are hidden by default' ($r -eq 'Collapsed') $r
$r = RigJson '$script:featCfg.buttonLabels = $true; & $featApplyLabels; @{ v = "$($featLabels.Visibility)"; t = $featLabels.Text } | ConvertTo-Json -Compress'
Check 'labels: the setting shows a name for each button' ($r.v -eq 'Visible' -and $r.t -match 'add a file' -and $r.t -match 'commands' -and $r.t -match 'snip' -and $r.t -match 'mode') "$r"
[void](Rig '$script:featCfg.buttonLabels = $false; & $featApplyLabels; "ok"')
# The settings window offers the chat list choice and the labels box.
$r = RigJson '& $featOpenSettings; $w = $script:featSetWin; $o = @{ list = @($w.FindName("ChatList").Items).Count; pick = "$($w.FindName("ChatList").SelectedItem)"; labels = [bool]$w.FindName("ButtonLabels") }; $w.Close(); $o | ConvertTo-Json -Compress'
Check 'settings: chat list choice (3 options, current one picked)' ($r.list -eq 3 -and $r.pick -match 'another chat needs you') "$r"
Check 'settings: button names box is there' $r.labels "$r"

# Tidy up: the extra chats go, the record is reset.
Remove-Item $busyFile, $askFile -ErrorAction SilentlyContinue -Confirm:$false
[void](Rig '$live.pinned = ""; "ok"')
Reset-Record
Check 'no new errors in the player''s error log' ((ErrSize) -eq $errBefore) (Get-Content $errLog -Tail 5 -ErrorAction SilentlyContinue | Out-String)
Summary 'chats'
