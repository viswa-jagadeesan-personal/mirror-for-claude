# Hands-free engine check (handsfree.ps1): the C# parts compile, Windows' speech
# engine hears made-up spoken sentences (wake word, questions, plain dictation),
# the word helpers decide right, and listening to the computer's sound works for
# real: a short made-up sentence is played through the speakers (audible, ~3 s)
# and must come back as words. -NoSpeakers skips that last part.
param([switch]$NoSpeakers)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$pass = 0; $fail = 0
function Check($name, $ok, $info) { if ($ok) { $script:pass++; "PASS  $name" } else { $script:fail++; "FAIL  $name  -- $info" } }
function Add-TypeCached {
    param([string]$Tag, [string]$TypeDefinition, [string]$Namespace, [string]$Name, [string]$MemberDefinition, [string[]]$ReferencedAssemblies)
    [void]$PSBoundParameters.Remove('Tag'); Add-Type @PSBoundParameters
}
$tmp = Join-Path $env:TEMP "hands_test_$PID"; New-Item -ItemType Directory -Force $tmp | Out-Null
try {
    $HandsTypesOnly = $true; $dir = $root
    . (Join-Path $root 'handsfree.ps1')
    Check 'C# parts compile (Ear, Loopback, FeedStream)' ([bool]('MiniPlayerHands.Ear' -as [type])) ''
    $engines = [MiniPlayerHands.Ear]::Engines()
    Check "a speech engine is installed ($engines)" ([bool]$engines) 'Windows Settings > Time & language > Speech'

    Add-Type -AssemblyName System.Speech
    function Say-ToWav([string]$text, [string]$file) {
        $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
        $fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 16000, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Mono)
        $s.SetOutputToWaveFile($file, $fmt); $s.Rate = -1; $s.Speak($text); $s.SetOutputToNull(); $s.Dispose()
    }
    function Words($s) { (("$s".ToLowerInvariant()) -replace '[^a-z ]', ' ' -split '\s+' | Where-Object { $_ }) }
    function Overlap($said, $heard) { $a = Words $said; $b = Words $heard; if (-not $a) { return 0 }; [double](@($a | Where-Object { $b -contains $_ }).Count) / $a.Count }

    # 1. Wake word from a sound file.
    $w1 = Join-Path $tmp 'wake.wav'; Say-ToWav 'Hey Claude, run the tests and fix what fails.' $w1
    $r1 = [MiniPlayerHands.Ear]::HearFile($w1, $true)
    Check "wake word heard as wake word ($($r1 -replace "`n", ' / '))" ($r1 -match '(?m)^wake(Send)?\|hey claude') $r1
    $w2 = Join-Path $tmp 'wakeonly.wav'; Say-ToWav 'Hey Claude.' $w2
    $r2 = [MiniPlayerHands.Ear]::HearFile($w2, $true)
    Check "wake word alone ($r2)" ($r2 -match '(?m)^wake(Send)?\|hey claude') $r2
    # 2. Dictation (the computer's sound has no wake words).
    $q = 'Can you tell me about a project you are proud of and why it mattered?'
    $w3 = Join-Path $tmp 'question.wav'; Say-ToWav $q $w3
    $r3 = [MiniPlayerHands.Ear]::HearFile($w3, $false)
    $text3 = (($r3 -split "`n") | ForEach-Object { ($_ -split '\|', 2)[1] }) -join ' '
    $ov = Overlap $q $text3
    Check "question heard as words ($([Math]::Round($ov * 100))% of words: '$text3')" ($ov -ge 0.6) $r3
    Check 'heard question counts as a question' (& $handsIsQuestion $text3) $text3

    # 3. Word helpers.
    foreach ($t in 'Can you tell me about yourself', 'So what would you do differently next time', 'Tell me about a time you failed', 'Walk me through your last project', 'how does the cache work', 'Why did you leave your last job?') { Check "question: '$t'" (& $handsIsQuestion $t) '' }
    foreach ($t in 'Thanks everyone for joining', 'I think that is fine', 'Okay', 'Let us start with the agenda') { Check "not a question: '$t'" (-not (& $handsIsQuestion $t)) '' }
    $m = & $handsReadSpoken 'Hey Claude stop'; Check 'Hey Claude stop = command' ($m.kind -eq 'command' -and $m.text -eq 'Claude stop') "$($m.kind) $($m.text)"
    $m = & $handsReadSpoken 'okay cloud, allow.'; Check 'okay cloud allow (misheard name) = command' ($m.kind -eq 'command' -and $m.text -eq 'Claude allow') "$($m.kind) $($m.text)"
    $m = & $handsReadSpoken 'Hey Claude, run the tests and fix what fails.'; Check 'wake + message = send without the wake words' ($m.kind -eq 'send' -and $m.text -eq 'run the tests and fix what fails') "$($m.kind) '$($m.text)'"
    $m = & $handsReadSpoken 'stop the server when the build ends'; Check 'a sentence starting with "stop" is sent, not a command' ($m.kind -eq 'send') "$($m.kind)"
    $m = & $handsReadSpoken 'cancel'; Check 'cancel drops the words' ($m.kind -eq 'cancel') "$($m.kind)"
    $m = & $handsReadSpoken 'Hey Claude'; Check 'wake words alone = nothing to send' ($m.kind -eq 'empty') "$($m.kind)"
    Check 'note: "note send the price list by Friday"' ((& $handsNoteOf 'note send the price list by Friday') -eq 'send the price list by Friday') ''
    Check 'note: "take a note: call Ravi"' ((& $handsNoteOf 'take a note: call Ravi') -eq 'call Ravi') ''
    Check 'not a note: "notably the price went up"' (-not (& $handsNoteOf 'notably the price went up')) ''
    Check 'question prompt asks for a short answer' ((& $handsQuestionPrompt 'Why Rust?') -match 'Why Rust\?' -and (& $handsQuestionPrompt 'x') -match '2 to 4 sentences') ''

    # 4. Turning the speakers' format (48 kHz stereo, 16 bit and 32 bit float) into what the engine hears.
    $said = 'What is the difference between a process and a thread?'
    $w48 = Join-Path $tmp 'stereo48.wav'
    $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $s.SetOutputToWaveFile($w48, (New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 48000, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Stereo)))
    $s.Rate = -1; $s.Speak($said); $s.SetOutputToNull(); $s.Dispose()
    $all = [IO.File]::ReadAllBytes($w48)
    $at = 12; while ($at -lt $all.Length - 8 -and [Text.Encoding]::ASCII.GetString($all, $at, 4) -ne 'data') { $at += 8 + [BitConverter]::ToInt32($all, $at + 4) }
    $len = [BitConverter]::ToInt32($all, $at + 4); $pcm = New-Object byte[] $len; [Array]::Copy($all, $at + 8, $pcm, 0, $len)
    $h16 = [MiniPlayerHands.Ear]::HearPcm([MiniPlayerHands.Downmix]::Convert($pcm, 48000, 2, 16, $false))
    $t16 = (($h16 -split "`n") | ForEach-Object { ($_ -split '\|', 2)[1] }) -join ' '
    $ov = Overlap $said $t16
    Check "48 kHz 16-bit stereo -> engine ($([Math]::Round($ov * 100))%: '$t16')" ($ov -ge 0.7) $h16
    $fl = New-Object byte[] ($len * 2)
    for ($i = 0; $i -lt $len; $i += 2) { [Array]::Copy([BitConverter]::GetBytes([single]([BitConverter]::ToInt16($pcm, $i) / 32768.0)), 0, $fl, $i * 2, 4) }
    $hf = [MiniPlayerHands.Ear]::HearPcm([MiniPlayerHands.Downmix]::Convert($fl, 48000, 2, 32, $true))
    $tf = (($hf -split "`n") | ForEach-Object { ($_ -split '\|', 2)[1] }) -join ' '
    $ov = Overlap $said $tf
    Check "48 kHz float stereo (Windows' usual speaker format) -> engine ($([Math]::Round($ov * 100))%: '$tf')" ($ov -ge 0.7) $hf

    # 5. The computer's sound, for real (only judged on words when nothing else is playing).
    if (-not $NoSpeakers) {
        $w4 = Join-Path $tmp 'speakers.wav'; Say-ToWav $said $w4
        $quiet = New-Object MiniPlayerHands.Loopback; $quiet.Start(); $peak = 0; $until = (Get-Date).AddSeconds(2)
        while ((Get-Date) -lt $until) { Start-Sleep -Milliseconds 50; if ($quiet.Level -gt $peak) { $peak = $quiet.Level } }
        $fmtSeen = $quiet.Format; $quiet.Stop()
        Check "speakers opened for listening ($fmtSeen)" ([bool]$fmtSeen) $quiet.Problem
        $busy = $peak -gt 0.02
        if ($busy) { "NOTE  other sound is playing on this computer (level $([Math]::Round($peak, 3))): the played sentence is mixed with it, so its words are only shown, not judged" }
        $ear = New-Object MiniPlayerHands.Ear
        $started = $ear.Start($true)
        Check "listening to the computer's sound starts ($($ear.Problem))" $started $ear.Problem
        if ($started) {
            Start-Sleep -Milliseconds 600
            $player = New-Object System.Media.SoundPlayer $w4; $player.PlaySync(); $player.Dispose()
            $heard = @(); $until = (Get-Date).AddSeconds(10); $h = ''
            while ((Get-Date) -lt $until) {
                while ($ear.Heard.TryDequeue([ref]$h)) { $heard += ($h -split '\|', 2)[1] }
                if ($heard.Count -and -not $ear.Partial) { Start-Sleep -Milliseconds 800; while ($ear.Heard.TryDequeue([ref]$h)) { $heard += ($h -split '\|', 2)[1] }; break }
                Start-Sleep -Milliseconds 100
            }
            $samples = $ear.Samples; $problem = $ear.Problem
            $ear.Dispose()
            Check "sound keeps flowing to the engine ($samples samples, about $([Math]::Round($samples / 16000, 1)) s)" ($samples -gt 16000 * 3) $problem
            $txt = $heard -join ' '; $ov = Overlap $said $txt
            if ($busy) { "INFO  heard from the speakers with other sound playing: '$txt' ($([Math]::Round($ov * 100))%)" }
            else {
                Check "played sentence heard back from the speakers ($([Math]::Round($ov * 100))%: '$txt')" ($ov -ge 0.5) "problem: $problem"
                Check 'heard sentence counts as a question' (& $handsIsQuestion $txt) $txt
            }
        }
    }
}
catch { $fail++; "FAIL  crashed: $_ $($_.ScriptStackTrace)" }
finally { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
"hands: $pass passed, $fail failed"
if ($fail) { exit 1 }
