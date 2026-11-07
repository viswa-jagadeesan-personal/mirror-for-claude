# Part B's memory check on its own, to compare versions of the player:
# builds the test copy from -Source, gives it the same 70-entry
# conversation as part B, redraws it 10 times to settle, then -Rounds more
# times, and reports how much managed memory stayed (after full clean-ups).
#   powershell -File redraw_memory.ps1 [-Source <mini_player.ps1>] [-Rounds 30]
param([string]$Source = (Join-Path $PSScriptRoot '..\..\mini_player.ps1'), [int]$Rounds = 30)
& (Join-Path $PSScriptRoot 'build.ps1') -Source $Source | Out-Null
. (Join-Path $PSScriptRoot 'lib.ps1')
function Settle([int]$ms = 8000) {
    $len = (Get-Item $script:rigRecord).Length
    [void](Wait-Rig "(`$live.offset -ge $len) -and (-not `$script:chatDirty) -and (`$ui.ChatPanel.Children.Count -eq `$script:chat.Count)" $ms)
    Start-Sleep -Milliseconds 120
}
function Feed([string[]]$lines) { Add-Record $lines; Settle }
Reset-Record
[void](Rig '$script:chat.Clear(); $script:tools.Clear(); $script:forceFull = $true; $script:chatDirty = $true; $live.state = "waiting"; $live.offset = 0; $live.seenLength = [long]-1; $script:loadingHistory = $false; "ok"')
$lines = New-Object System.Collections.Generic.List[string]
for ($i = 0; $i -lt 10; $i++) {
    $lines.Add((UserLine "Message $i with a few words in it."))
    $lines.Add((ThinkLine))
    $lines.Add((ToolLine "p$i-a" 'PowerShell' @{ command = "Get-ChildItem C:\project\lib -Recurse | Where-Object Name -like '*.dart'`nGet-Content file"; description = "List the Dart files of the project, round $i" }))
    $lines.Add((ResultLine "p$i-a" "main.dart`nhome_page.dart`nstory_page.dart`nshare_page.dart`nsettings.dart"))
    $lines.Add((ToolLine "p$i-b" 'Edit' @{ file_path = 'C:\project\lib\home_page.dart'; old_string = "  final double radius = 12;`n  return Container();"; new_string = "  final double radius = 16;`n  final double blur = 24;`n  return Container();" }))
    $lines.Add((ResultLine "p$i-b" 'The file has been updated.'))
    $lines.Add((SayLine "The **home page** now uses a radius of ``16``.`n`n- First point`n- Second point" 'tool_use'))
}
Feed $lines.ToArray()
Start-Sleep -Seconds 2
$gcCode = '[System.GC]::Collect(); [System.GC]::WaitForPendingFinalizers(); [System.GC]::Collect(); "$([Math]::Round([System.GC]::GetTotalMemory($true) / 1MB, 1))|$($script:chat.Count)"'
foreach ($n in 1..10) { [void](Rig '$script:forceFull = $true; $script:chatDirty = $true; "ok"'); Start-Sleep -Milliseconds 400 }
Start-Sleep -Seconds 2
$m0 = (Rig $gcCode).Trim() -split '\|'
$steps = @()
foreach ($n in 1..$Rounds) {
    [void](Rig '$script:forceFull = $true; $script:chatDirty = $true; "ok"'); Start-Sleep -Milliseconds 400
    if ($n % 10 -eq 0) { Start-Sleep -Seconds 1; $steps += ((Rig $gcCode).Trim() -split '\|')[0] }
}
Start-Sleep -Seconds 2
$m1 = (Rig $gcCode).Trim() -split '\|'
"items $($m0[1]); managed memory before $($m0[0]) MB, after every 10 redraws: $($steps -join ', ') MB, end $($m1[0]) MB; grew $([Math]::Round([double]$m1[0] - [double]$m0[0], 1)) MB over $Rounds redraws"
