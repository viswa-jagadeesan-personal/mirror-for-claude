# Notes the real player's memory every -Every seconds for -Minutes, to see
# whether it grows over time (the player ran out of memory twice on
# 2026-11-07, after 11.6 and 5.7 hours). One line per sample:
# time, minutes since the player started, private MB, working set MB,
# handles, threads.
param([int]$Minutes = 60, [int]$Every = 30, [string]$Out = (Join-Path (Split-Path $PSScriptRoot) 'memory_watch.log'))
$end = (Get-Date).AddMinutes($Minutes)
while ((Get-Date) -lt $end) {
    $x = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'mini_player\\mini_player\.ps1' -and $_.CommandLine -notmatch 'mini_player_rig' } | Select-Object -First 1
    if ($x) {
        $p = Get-Process -Id $x.ProcessId
        $line = '{0}  pid {1}  up {2:n1} min  private {3} MB  working {4} MB  handles {5}  threads {6}' -f (Get-Date -Format s), $p.Id, ((Get-Date) - $p.StartTime).TotalMinutes, [int]($p.PrivateMemorySize64 / 1MB), [int]($p.WorkingSet64 / 1MB), $p.HandleCount, $p.Threads.Count
        Add-Content -Path $Out -Value $line -Encoding ascii
    }
    Start-Sleep -Seconds $Every
}
