# Feeds real entries into the made-up record at live speed, the way Claude
# writes them, and reports how long the test player's window was busy.
param([int]$Count = 250, [int]$GapMs = 90, [int]$Skip = 0, [string]$Match = 'ab04466c')
. (Join-Path $PSScriptRoot 'lib.ps1')
$sheet = [System.IO.File]::ReadAllText((Join-Path $script:rigWork 'data\sheet.json')) | ConvertFrom-Json
# The entries of one real chat from the corpus.
$reader = New-Object System.IO.StreamReader((Join-Path $script:rigWork 'data\corpus.jsonl'), [System.Text.Encoding]::UTF8)
$lines = New-Object System.Collections.Generic.List[string]; $i = 0; $in = $false
while (($line = $reader.ReadLine()) -ne $null) {
    $row = $sheet[$i]; $i++
    if ($row.reset) { if ($in) { break }; $in = ($row.file -like "*$Match*"); continue }
    if ($in) { $lines.Add($line) }
}
$reader.Dispose()
"chat $Match has $($lines.Count) entries in the corpus; feeding $Count from number $Skip"
[void](Rig 'if ($script:rigReader) { $script:rigReader.Dispose(); $script:rigReader = $null }; $script:loadingHistory = $false; $script:chat.Clear(); $script:forceFull = $true; $script:chatDirty = $true; "ok"')
$slow = Join-Path $script:rigHome 'slow.log'
$before = if (Test-Path $slow) { @(Get-Content $slow).Count } else { 0 }
$memBefore = [int](Rig '[int]([System.Diagnostics.Process]::GetCurrentProcess().WorkingSet64 / 1MB)')
$clock = [System.Diagnostics.Stopwatch]::StartNew()
# A watcher inside the player: how long the window thread goes without
# being able to run a 15 ms timer. That is what a person feels as a freeze.
[void](Rig @'
$script:beatGaps = New-Object System.Collections.Generic.List[double]; $script:beatLast = [System.Diagnostics.Stopwatch]::StartNew()
if (-not $script:beatTimer) {
    $script:beatTimer = New-Object System.Windows.Threading.DispatcherTimer ([System.Windows.Threading.DispatcherPriority]::Input)
    $script:beatTimer.Interval = [TimeSpan]::FromMilliseconds(15)
    $script:beatTimer.Add_Tick({ $script:beatGaps.Add($script:beatLast.Elapsed.TotalMilliseconds); $script:beatLast.Restart() })
    $script:beatTimer.Start()
}
'ok'
'@)
foreach ($line in ($lines | Select-Object -Skip $Skip -First $Count)) { Add-Record @($line); Start-Sleep -Milliseconds $GapMs }
Start-Sleep -Milliseconds 2500
$fed = $clock.Elapsed.TotalSeconds
# The watcher is stopped here: left on, its 66 ticks a second were counted
# as the player's own by the processor test that runs next (idle 13.8% -> 8.9%).
$g = RigJson '$script:beatTimer.Stop(); $script:beatTimer = $null; $g = $script:beatGaps.ToArray() | Sort-Object; @{ n = $g.Count; worst = [int]$g[-1]; over100 = @($g | Where-Object { $_ -ge 100 }).Count; over250 = @($g | Where-Object { $_ -ge 250 }).Count; over1000 = @($g | Where-Object { $_ -ge 1000 }).Count; frozen = [int](($g | Where-Object { $_ -ge 100 } | Measure-Object -Sum).Sum); items = $script:chat.Count; rows = $ui.ChatPanel.Children.Count; state = $live.state; mem = [int]([System.Diagnostics.Process]::GetCurrentProcess().WorkingSet64 / 1MB) } | ConvertTo-Json -Compress'
"fed for $([int]$fed) s. Window freezes: longest $($g.worst) ms; over 0.1 s: $($g.over100); over 0.25 s: $($g.over250); over 1 s: $($g.over1000); total time frozen: $($g.frozen) ms ($([int](100 * $g.frozen / ($fed * 1000)))% of the time)"
"conversation items $($g.items), rows on screen $($g.rows), state $($g.state), memory $memBefore -> $($g.mem) MB"
'--- the player''s own slowness log for this run ---'
if (Test-Path $slow) { $new = @(Get-Content $slow | Select-Object -Skip $before); "($($new.Count) lines)"; $new | Group-Object { ($_ -split '\s+ms\s+')[1] -replace '\(.*', '' } | ForEach-Object { $ms = $_.Group | ForEach-Object { [int](($_ -split '\s+')[1]) }; "{0,-34} x{1,-4} average {2,5:N0} ms  slowest {3,5:N0} ms" -f $_.Name.Trim(), $_.Count, ($ms | Measure-Object -Average).Average, ($ms | Measure-Object -Maximum).Maximum } }
if (Test-Path (Join-Path $script:rigHome 'mini_player_error.log')) { '--- error log ---'; Get-Content (Join-Path $script:rigHome 'mini_player_error.log') -Tail 12 }
