# Hands-free talking, the "Hey Claude" wake word and meetings (handsfree.ps1), on
# the TEST copy. The real microphone and speakers are never opened here: two
# stand-in listeners take the place of the microphone and the computer's sound,
# and "heard" sentences are put into them. Sending is replaced by a list, so
# nothing reaches Claude. Transcripts go to the test copy's folder, the saved
# copy to a temporary "Downloads".
# (selftest\hands_test.ps1 checks the real speech engine and the speakers.)
param([switch]$ShowPass)
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
$featLog = Join-Path $script:rigHome 'features.log'
function ErrSize { if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 } }
$errBefore = ErrSize
$featBefore = if (Test-Path $featLog) { (Get-Item $featLog).Length } else { 0 }
$tmp = Join-Path $env:TEMP "hands_rig_$PID"; New-Item -ItemType Directory -Force $tmp | Out-Null
$playerRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
# The test copy has no speech models of its own: speech.js is pointed at the real ones (read only).
[void](Rig ('$env:MIRROR_SPEECH_DIR = "' + (Join-Path $playerRoot 'tools\whisper') + '"; "ok"'))

# 1. Loaded, nothing listening by default.
$r = RigJson '@{ toggle = [bool]$handsToggle; meet = [bool]$handsMeetingToggle; timer = [bool]($script:handsTimer -and $script:handsTimer.IsEnabled); mic = [bool]$script:handsMic; sys = [bool]$script:handsSys; wake = $script:featCfg.wakeWord; speak = $script:featCfg.speakAnswers; answers = $script:featCfg.meetingAnswers; key7 = $featHotkeyMap[7] } | ConvertTo-Json -Compress'
Check 'hands: loaded, its timer runs' ($r.toggle -and $r.meet -and $r.timer) "$r"
Check 'hands: nothing listens by default (wake word off, no microphone, no computer sound)' (-not $r.mic -and -not $r.sys -and $r.wake -eq $false) "$r"
Check 'hands: defaults: answers aloud off, meeting answers on' ($r.speak -eq $false -and $r.answers -eq $true) "$r"
Check 'hands: Ctrl+Alt+L is the meeting shortcut' ($r.key7 -eq 0x4C) "$r"

# 1b. The two buttons beside the microphone.
$r = RigJson '@{ hands = [bool]($script:handsButton -and $script:handsButton.Parent -eq $ui.MicButton.Parent); meet = [bool]($script:meetButton -and $script:meetButton.Parent -eq $ui.MicButton.Parent); vis = ($script:handsButton.IsVisible -and $script:meetButton.IsVisible); cols = @([System.Windows.Controls.Grid]::GetColumn($script:handsButton), [System.Windows.Controls.Grid]::GetColumn($script:meetButton), [System.Windows.Controls.Grid]::GetColumn($ui.MicButton)) -join ","; colour = "$($script:handsButton.Tag.Stroke)" } | ConvertTo-Json -Compress'
Check 'buttons: Hands-free and Meeting sit beside the microphone, in that order' ($r.hands -and $r.meet -and $r.vis -and $r.cols -eq '1,2,3') "$r"
Check 'buttons: grey while off' ($r.colour -eq '#FF989898') "$r"

# Stand-ins: listeners, sending, speaking, Downloads.
$setup = @'
$fake = { $o = [pscustomobject]@{ Heard = (New-Object 'System.Collections.Concurrent.ConcurrentQueue[string]'); Partial = ''; Level = 0.2; Problem = ''; Gone = $false }; $o | Add-Member ScriptMethod Dispose { $this.Gone = $true }; $o }
$script:rigMic = & $fake; $script:rigSys = & $fake
$script:handsMic = $script:rigMic
$script:rigSent = New-Object System.Collections.ArrayList
$script:rigRealSend = $script:sendMessage
$script:sendMessage = { [void]$script:rigSent.Add($ui.MessageInput.Text); $ui.MessageInput.Text = '' }
$script:rigRealSpeak = $script:handsSpeak; $script:rigSpoke = ''
$script:handsSpeak = { param($t) $script:rigSpoke = "$t" }
$script:handsDownloads = '__DL__'
$script:handsWakeWas = [bool]$script:featCfg.wakeWord
"ok"
'@.Replace('__DL__', (Join-Path $tmp 'Downloads'))
[void](Rig $setup)
function Hear($who, $line) { [void](Rig "`$script:rig$who.Heard.Enqueue(@'`n$line`n'@); 'ok'") }
function Sent { @(RigJson 'ConvertTo-Json -Compress -InputObject @($script:rigSent)') }
function ClearSent { [void](Rig '$script:rigSent.Clear(); $ui.MessageInput.Text = ""; "ok"') }

# 2. Hands-free (2026-11-13, user: "like Hey Google"): it waits for "Hey Claude"; only that and
#    what follows is used, sent after the pause; anything else said is ignored.
[void](Rig '$script:handsFreeOn = $true; & $handsShowState; "ok"')
$c = (Rig '"$($script:handsButton.Tag.Stroke)|$($script:handsButton.ToolTip)"').Trim()
Check 'buttons: Hands-free on and waiting: orange, says it waits for Hey Claude' ($c -match '^#FFD97757' -and $c -match 'Hey Claude') $c
Hear 'Mic' 'dictation|run the tests and fix what fails'
Start-Sleep -Milliseconds 2300
Check 'hands-free: talk WITHOUT "Hey Claude" is ignored (nothing in the box, nothing sent)' ((Sent).Count -eq 0 -and -not (Rig '$ui.MessageInput.Text').Trim()) ((Sent) -join ' | ')
Hear 'Mic' 'wakeSend|hey claude run the tests and fix what fails'
Start-Sleep -Milliseconds 400
$r = RigJson '@{ box = $ui.MessageInput.Text; sent = $script:rigSent.Count; colour = "$($script:handsButton.Tag.Stroke)" } | ConvertTo-Json -Compress'
Check 'hands-free: "Hey Claude ..." shows the message in the box at once, not sent yet' ($r.box -eq 'run the tests and fix what fails' -and $r.sent -eq 0) "$r"
Check 'buttons: red while it takes your message' ($r.colour -eq '#FFC74E39') "$r"
$ok = Wait-Rig '$script:rigSent.Count -ge 1' 4000
$s = Sent
Check 'hands-free: sent by itself after the pause' ($ok -and $s[0] -eq 'run the tests and fix what fails') ($s -join ' | ')
$c = (Rig '& $handsShowState; "$($script:handsButton.Tag.Stroke)"').Trim()
Check 'buttons: back to orange (waiting) after sending' ($c -eq '#FFD97757') $c
ClearSent
Hear 'Mic' 'wake|hey claude'
Start-Sleep -Milliseconds 300
Hear 'Mic' 'dictation|open the readme'
Start-Sleep -Milliseconds 700
Hear 'Mic' 'dictation|and explain the setup part'
[void](Wait-Rig '$script:rigSent.Count -ge 1' 4000)
$s = Sent
Check 'hands-free: "Hey Claude", then two sentences with a short gap are one message' ($s.Count -eq 1 -and $s[0] -eq 'open the readme and explain the setup part') ($s -join ' | ')
ClearSent
Hear 'Mic' 'wakeSend|hey claude cancel'
Start-Sleep -Milliseconds 2300
$r = RigJson '@{ sent = $script:rigSent.Count; status = $ui.MessageStatus.Text } | ConvertTo-Json -Compress'
Check 'hands-free: "Hey Claude, cancel" sends nothing' ($r.sent -eq 0 -and $r.status -eq 'Dropped.') "$r"
Hear 'Mic' 'wakeSend|hey claude stop'
Start-Sleep -Milliseconds 2300
$r = RigJson '@{ sent = $script:rigSent.Count; status = $ui.MessageStatus.Text } | ConvertTo-Json -Compress'
Check 'hands-free: "Hey Claude, stop" is a command, not a message' ($r.sent -eq 0 -and $r.status -match 'stop|VS Code is closed') "$r"
[void](Rig '$script:handsMuteUntil = (Get-Date).AddSeconds(3); "ok"')
Hear 'Mic' 'wakeSend|hey claude this is the player speaking'
Start-Sleep -Milliseconds 2300
Check 'hands-free: words heard while the player speaks are dropped' ((Sent).Count -eq 0) ((Sent) -join ' | ')
[void](Rig '$script:handsMuteUntil = [datetime]::MinValue; $script:handsFreeOn = $false; "ok"')

# 2b. The accurate words, end to end: spoken sentences (Windows' voice into a sound file) go
#     through the REAL listener (same events, same saved sound) and speech.js (Parakeet); the
#     message is Parakeet's words, without the wake phrase. Skipped without the speech model.
$speechOk = (& node (Join-Path $playerRoot 'speech.js') '--nothing' --json 2>$null) -ne $null -and (Test-Path (Join-Path $playerRoot 'tools\whisper\ggml-parakeet-tdt-0.6b-v3-q8_0.bin'))
if ($speechOk) {
    Add-Type -AssemblyName System.Speech
    $mk = { param($text, $f) $sy = New-Object System.Speech.Synthesis.SpeechSynthesizer; $sy.Rate = 0; $fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 16000, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Mono); $sy.SetOutputToWaveFile($f, $fmt); $sy.Speak($text); $sy.Dispose() }
    $w1 = Join-Path $tmp 'say_wake_in_one_breath.wav'; & $mk 'Hey Claude, please refactor the authentication middleware and run the tests again.' $w1
    $w2 = Join-Path $tmp 'say_no_wake.wav'; & $mk 'We should probably refactor the authentication middleware later.' $w2
    $real = @'
$script:rigEar = New-Object MiniPlayerHands.Ear
$script:rigEarOk = $script:rigEar.StartFile('__W__', $true)
$script:handsMic = $script:rigEar; $script:handsFreeOn = $true; $script:rigT0 = Get-Date
"$($script:rigEarOk)"
'@
    $r = (Rig ($real.Replace('__W__', $w2))).Trim()
    Start-Sleep -Seconds 9
    Check 'real words: a real sentence WITHOUT "Hey Claude" through the real listener: nothing sent' ($r -eq 'True' -and (Sent).Count -eq 0 -and -not (Rig '$ui.MessageInput.Text').Trim()) "start $r; sent $((Sent) -join ' | ')"
    [void](Rig '$script:rigEar.Dispose(); $script:handsMic = $script:rigMic; "ok"')
    ClearSent
    $r = (Rig ($real.Replace('__W__', $w1))).Trim()
    $ok = Wait-Rig '$script:rigSent.Count -ge 1' 25000
    $s = Sent
    $ms = [int](Rig '[int]((Get-Date) - $script:rigT0).TotalMilliseconds').Trim()
    $words = ("$($s[0])".ToLower() -replace '[^a-z ]', '' -split '\s+' | Where-Object { $_ })
    $want = 'please refactor the authentication middleware and run the tests again' -split ' '
    $hit = @($want | Where-Object { $words -contains $_ }).Count
    Check 'real words: "Hey Claude, please refactor ..." -> the message is the accurate words, wake phrase removed' ($ok -and $s.Count -eq 1 -and $hit -ge ($want.Count - 1) -and "$($s[0])" -notmatch '(?i)hey|claude') "sent: $($s -join ' | ') ($hit of $($want.Count) words)"
    Check "real words: from the start of speaking to sent in $ms ms (speech + pause + Parakeet; under 12000)" ($ms -lt 12000) $ms
    [void](Rig '$script:rigEar.Dispose(); $script:handsMic = $script:rigMic; $script:handsFreeOn = $false; "ok"')
    ClearSent
} else { 'SKIP  real words: no speech model in tools\whisper' }

# 3. Wake word: only "Hey Claude ..." acts.
[void](Rig '$script:featCfg.wakeWord = $true; $script:handsWakeWas = $true; "ok"')
Hear 'Mic' 'dictation|we should run the build later'
Start-Sleep -Milliseconds 2300
Check 'wake word: talk without "Hey Claude" is ignored' ((Sent).Count -eq 0 -and -not (Rig '$ui.MessageInput.Text').Trim()) ((Sent) -join ' | ')
Hear 'Mic' 'wakeSend|hey claude run the build'
[void](Wait-Rig '$script:rigSent.Count -ge 1' 4000)
$s = Sent
Check 'wake word: "Hey Claude run the build" sends "run the build"' ($s.Count -eq 1 -and $s[0] -eq 'run the build') ($s -join ' | ')
ClearSent
Hear 'Mic' 'wake|hey claude'
Start-Sleep -Milliseconds 500
$st = (Rig '$ui.MessageStatus.Text').Trim()
Check 'wake word alone: the player says it is listening' ($st -match 'Listening') $st
Hear 'Mic' 'dictation|open the readme'
[void](Wait-Rig '$script:rigSent.Count -ge 1' 4000)
$s = Sent
Check 'wake word, then the message in the next breath: sent' ($s.Count -eq 1 -and $s[0] -eq 'open the readme') ($s -join ' | ')
ClearSent
Hear 'Mic' 'dictation|okay cloud allow'
Start-Sleep -Milliseconds 2300
$r = RigJson '@{ sent = $script:rigSent.Count; status = $ui.MessageStatus.Text } | ConvertTo-Json -Compress'
Check 'wake word misheard as "okay cloud" still works (allow = command)' ($r.sent -eq 0 -and $r.status -match 'allow') "$r"
[void](Rig '& $handsSync; "ok"')
$tip = (Rig '"$($script:handsButton.ToolTip)|$($script:handsButton.Tag.Stroke)"').Trim()
Check 'wake word: the Hands-free button turns orange and says it listens for Hey Claude' ($tip -match 'Hey Claude' -and $tip -match '#FFD97757') $tip
[void](Rig '$script:featCfg.wakeWord = $false; $script:handsWakeWas = $false; "ok"')

# 4. Meeting.
[void](Rig '$script:handsSys = $script:rigSys; & $handsMeetOpen; "ok"')
$r = RigJson '@{ open = [bool]$script:meet; vis = [bool]($script:meet -and $script:meet.win.IsVisible); file = "$($script:meet.file)"; answers = [bool]$script:meet.ui.Answers.IsChecked; hint = $script:meet.ui.Hint.Text; mic = [bool]$script:handsMic; sys = [bool]$script:handsSys } | ConvertTo-Json -Compress'
Check 'meeting: window opens with a transcript file' ($r.open -and $r.vis -and $r.file -like '*meetings*meeting-*.md') "$r"
$c = (Rig '"$($script:meetButton.Tag.Stroke)"').Trim()
Check 'buttons: Meeting turns red while a meeting runs' ($c -eq '#FFC74E39') $c
Check 'meeting: tells you to let the others know' ($r.hint -match 'Tell the others') "$r"
Check 'meeting: both listeners on, answers ticked' ($r.mic -and $r.sys -and $r.answers) "$r"
Hear 'Sys' 'dictation|Thanks everyone for joining today'
Start-Sleep -Milliseconds 1900
Hear 'Sys' 'dictation|Can you tell me about a project you are proud of'
[void](Wait-Rig '$script:rigSent.Count -ge 1' 5000)
$s = Sent
Check 'meeting: a question from the computer''s sound goes to Claude for a short answer' ($s.Count -eq 1 -and $s[0] -match 'Question heard in my meeting: "Can you tell me about a project you are proud of"' -and $s[0] -match '2 to 4 sentences') ($s -join ' | ')
Hear 'Mic' 'dictation|I built the payments system'
Hear 'Mic' 'dictation|note send the price list by Friday'
Start-Sleep -Milliseconds 700
$cap = (Rig '$script:meet.ui.Captions.Text').Trim()
Check 'meeting: captions show Them and You' ($cap -match 'Them: Thanks everyone for joining today' -and $cap -match 'Them: Can you tell me about' -and $cap -match 'You: I built the payments system') $cap
Check 'meeting: "note ..." is kept as a note' ($cap -match 'NOTE: send the price list by Friday') $cap
Check 'meeting: plain talk is not sent to Claude' ((Sent).Count -eq 1) ((Sent) -join ' | ')
$r = RigJson '@{ meter = $script:meet.ui.Meter.Text; clock = $script:meet.ui.Clock.Text; file = [System.IO.File]::ReadAllText($script:meet.file) } | ConvertTo-Json -Compress'
Check 'meeting: talk meter (You / Them)' ($r.meter -match '^You \d+% / Them \d+%$') "$($r.meter)"
Check 'meeting: timer runs' ($r.clock -match '^\d\d:\d\d$') "$($r.clock)"
Check 'meeting: transcript file has every line' ($r.file -match 'Them: Thanks everyone' -and $r.file -match 'You: I built' -and $r.file -match 'NOTE: send the price list') $r.file
ClearSent
[void](Rig '$script:meet.ui.Answers.IsChecked = $false; $script:featCfg.meetingAnswers = $false; "ok"')
Hear 'Sys' 'dictation|Why did you leave your last job'
Start-Sleep -Milliseconds 2200
Check 'meeting: with answers unticked, questions are only captioned' ((Sent).Count -eq 0 -and (Rig '$script:meet.ui.Captions.Text') -match 'Them: Why did you leave') ((Sent) -join ' | ')
[void](Rig '$script:featCfg.meetingAnswers = $true; "ok"')
$click = { param($n) [void](Rig "`$script:meet.ui.$n.RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent))); 'ok'") }
& $click 'Summary'; [void](Wait-Rig '$script:rigSent.Count -ge 1' 3000)
& $click 'Actions'; [void](Wait-Rig '$script:rigSent.Count -ge 2' 3000)
& $click 'Email'; [void](Wait-Rig '$script:rigSent.Count -ge 3' 3000)
$s = Sent
Check 'meeting: Summary, Action items, Follow-up email each ask Claude about the transcript' ($s.Count -eq 3 -and $s[0] -match 'summary' -and $s[1] -match 'action items' -and $s[2] -match 'follow-up email' -and @($s | Where-Object { $_ -match 'meeting-\d{8}-\d{6}\.md' }).Count -eq 3) ($s -join ' | ')
& $click 'Save'
$saved = @(Get-ChildItem (Join-Path $tmp 'Downloads') -Filter 'Meeting *.md' -ErrorAction SilentlyContinue)
Check 'meeting: Save transcript puts a copy in Downloads' ($saved.Count -eq 1 -and (Get-Content $saved[0].FullName -Raw) -match 'NOTE: send the price list') "$($saved.FullName)"
& $click 'Pause'
$r = RigJson '@{ paused = $script:meet.paused; label = "$($script:meet.ui.Pause.Content)"; sys = [bool]$script:handsSys; gone = $script:rigSys.Gone } | ConvertTo-Json -Compress'
Check 'meeting: Pause stops listening to the computer''s sound' ($r.paused -and $r.label -eq 'Resume' -and -not $r.sys -and $r.gone) "$r"
[void](Rig '$script:meet.win.Close(); "ok"')
$r = RigJson '@{ open = [bool]$script:meet; sys = [bool]$script:handsSys; mic = [bool]$script:handsMic } | ConvertTo-Json -Compress'
Check 'meeting: closing the window ends it and the microphone stops' (-not $r.open -and -not $r.sys -and -not $r.mic) "$r"

# 5. Reading the answer aloud (setting speakAnswers).
[void](Rig '$script:featCfg.speakAnswers = $false; $script:handsAwaitSpeak = $true; $script:rigSpoke = ""; & $featTick "done"; "ok"')
Check 'answers aloud off: nothing is read' (-not (Rig '$script:rigSpoke').Trim()) ''
[void](Rig '$script:featCfg.speakAnswers = $true; $script:handsAwaitSpeak = $true; $live.claude = "Here is the short answer."; & $featTick "done"; "ok"')
Check 'answers aloud on: Claude''s answer to a spoken message is read' ((Rig '$script:rigSpoke').Trim() -eq 'Here is the short answer.') (Rig '$script:rigSpoke')
[void](Rig '$script:rigSpoke = ""; & $featTick "done"; "ok"')
Check 'answers aloud: only after a spoken message, not every reply' (-not (Rig '$script:rigSpoke').Trim()) ''
[void](Rig '$script:featCfg.speakAnswers = $false; "ok"')

# 6. Smart menu and the setting list.
$r = RigJson '& $smartOpenMenu $script:smartMenuButton; $n = @($smartMenu.Items | ForEach-Object { "$($_.Name)" }); $smartMenu.IsOpen = $false; ConvertTo-Json -Compress -InputObject $n'
Check 'Smart menu has "Hands-free talking" and "Meeting"' ((@($r) -contains 'Smart_handsFree') -and (@($r) -contains 'Smart_meeting')) ($r -join ' ')
[void](Rig '$script:handsMic = $null; $script:rigMic = $null; & $catalogAct.handsFree; "ok"')
$r = RigJson '@{ on = $script:handsFreeOn; mic = [bool]$script:handsMic } | ConvertTo-Json -Compress'
[void](Rig 'if ($script:handsFreeOn) { & $handsToggle }; "ok"')
$r2 = RigJson '@{ on = $script:handsFreeOn; mic = [bool]$script:handsMic } | ConvertTo-Json -Compress'
Check 'Smart menu button turns hands-free on and off (real microphone opened and closed again)' ($r.on -and -not $r2.on -and -not $r2.mic) "on: $r  off: $r2"

# Put everything back.
[void](Rig '$script:sendMessage = $script:rigRealSend; $script:handsSpeak = $script:rigRealSpeak; $script:handsFreeOn = $false; $script:featCfg.wakeWord = $false; $script:handsWakeWas = $false; if ($script:handsMic) { $script:handsMic.Dispose(); $script:handsMic = $null }; if ($script:handsSys) { $script:handsSys.Dispose(); $script:handsSys = $null }; $ui.MessageInput.Text = ""; & $say ""; & $handsSync; "ok"')
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
[void](Rig 'Remove-Item (Join-Path $dir "meetings") -Recurse -Force -ErrorAction SilentlyContinue; "ok"')
$logText = if (Test-Path $featLog) { [System.IO.File]::ReadAllText($featLog).Substring([Math]::Min($featBefore, (Get-Item $featLog).Length)) } else { '' }
$bad = @($logText -split "`n" | Where-Object { $_ -match 'hands[^:]*: .*(Exception|error|cannot|not recognized|could not)' })
Check 'no hands-free errors in features.log' ($bad.Count -eq 0) ($bad | Select-Object -First 3 | Out-String)
Check 'no new errors in the player''s error log' ((ErrSize) -eq $errBefore) (Get-Content $errLog -Tail 5 -ErrorAction SilentlyContinue | Out-String)
Summary 'hands'
