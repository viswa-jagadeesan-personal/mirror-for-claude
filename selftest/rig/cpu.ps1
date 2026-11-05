# How much processor the test player uses, idle and while Claude works.
# The rig's own command timer is slowed down for the measurement, so the
# numbers are the player's own.
. (Join-Path $PSScriptRoot 'lib.ps1')
function Cpu($id, $seconds) { $p = Get-Process -Id $id; $a = $p.TotalProcessorTime.TotalMilliseconds; Start-Sleep -Seconds $seconds; $p.Refresh(); [Math]::Round(($p.TotalProcessorTime.TotalMilliseconds - $a) / ($seconds * 10), 1) }
$rigId = (Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'mini_player_rig\\player\\mini_player\.ps1' }).ProcessId
Reset-Record
[void](Rig '$script:chat.Clear(); $script:forceFull = $true; $script:chatDirty = $true; $live.state = "waiting"; $live.toolPending = $false; $live.offset = 0; $live.seenLength = [long]-1; "ok"')
[void](Rig '$rigTimer.Interval = [TimeSpan]::FromMilliseconds(1500); "ok"')
Start-Sleep -Seconds 4
"idle, waiting for you:        $(Cpu $rigId 10) % of one processor thread"
Add-Record @((UserLine 'work'), (ToolLine 'cpu1' 'Bash' @{ command = 'sleep 60'; description = 'A long step' }))
Start-Sleep -Seconds 3
"while a step is running:      $(Cpu $rigId 10) %"
Add-Record @((ResultLine 'cpu1' 'ok'))
Start-Sleep -Seconds 3
"while 'Thinking...' shows:    $(Cpu $rigId 10) %"
Add-Record @((SayLine 'done'))
Start-Sleep -Seconds 6
"idle again after the turn:    $(Cpu $rigId 10) %"
[void](Rig '$rigTimer.Interval = [TimeSpan]::FromMilliseconds(25); "ok"' 8000)
