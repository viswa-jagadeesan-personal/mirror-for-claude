# Does the player itself keep growing while Claude works for a long time?
# Feeds the test copy a steady stream of entries (a step, its result, a
# reply, about one every 1.5 s) for -Minutes, keeps the conversation the
# size the player trims it to, and every minute forces a full clean-up and
# notes managed memory, the whole process and its handles. Whatever still
# rises after forced clean-ups, minute after minute, is a real leak.
#   powershell -File soak.ps1 [-Minutes 10]
param([int]$Minutes = 10)
. (Join-Path $PSScriptRoot 'lib.ps1')
Reset-Record
[void](Rig '$script:chat.Clear(); $script:tools.Clear(); $script:forceFull = $true; $script:chatDirty = $true; $live.state = "waiting"; $live.offset = 0; $live.seenLength = [long]-1; $script:loadingHistory = $false; "ok"')
$probe = '[System.GC]::Collect(); [System.GC]::WaitForPendingFinalizers(); [System.GC]::Collect(); $p = [System.Diagnostics.Process]::GetCurrentProcess(); "$([Math]::Round([System.GC]::GetTotalMemory($true) / 1MB, 1))|$([int]($p.PrivateMemorySize64 / 1MB))|$($p.HandleCount)|$($script:chat.Count)|$($p.Threads.Count)"; $p.Dispose()'
$rows = New-Object System.Collections.Generic.List[string]
$clock = [System.Diagnostics.Stopwatch]::StartNew(); $n = 0; $nextProbe = 0
while ($clock.Elapsed.TotalMinutes -lt $Minutes) {
    $n++
    Add-Record @((UserLine "Soak message $n"), (ToolLine "s$n" 'Bash' @{ command = "echo step $n"; description = "Soak step $n" }))
    Start-Sleep -Milliseconds 700
    Add-Record @((ResultLine "s$n" "step $n done`nline two`nline three"), (SayLine "Reply $n with **bold** and ``code`` in it." 'tool_use'))
    Start-Sleep -Milliseconds 700
    if ($clock.Elapsed.TotalSeconds -ge $nextProbe) {
        $nextProbe += 60
        $r = (Rig $probe 30000).Trim() -split '\|'
        $line = '{0,4:n1} min  entries {1,5}  managed {2,6} MB  process {3,5} MB  handles {4,5}  items {5,4}  threads {6}' -f $clock.Elapsed.TotalMinutes, ($n * 4), $r[0], $r[1], $r[2], $r[3], $r[4]
        $rows.Add($line); $line
    }
}
"--- first and last after clean-ups:"
$rows[1]; $rows[$rows.Count - 1]
