# Does the live-words helper alone leak memory? Runs the helper's code
# ($liveReader, taken out of mini_player.ps1 like live_cost.ps1 does)
# against the real VS Code window in a process of its own for -Seconds, as
# if Claude were working, and notes that process's memory every 15 s.
# Run it while Claude works in VS Code, so the panel changes.
# -Recycle N: end the helper and start a fresh one every N seconds (to see
# whether its memory comes back when its thread ends).
param([int]$Seconds = 180, [string]$Script = '', [int]$Recycle = 0)
if (-not $Script) { $Script = Join-Path (Split-Path $PSScriptRoot) 'mini_player.ps1' }
$ast = [System.Management.Automation.Language.Parser]::ParseFile($Script, [ref]$null, [ref]$null)
$assign = $ast.Find({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and "$($n.Left)" -eq '$liveReader' }, $true)
$code = $assign.Right.Expression.ScriptBlock.EndBlock.Extent.Text
$shared = [hashtable]::Synchronized(@{ want = $true; leaf = 'Claude Mini Player'; items = @(); version = 0; stop = $false; beat = $null; finds = 0; findMs = 0; found = $false; gen = 1 })
$space = [runspacefactory]::CreateRunspace(); $space.Open()
$space.SessionStateProxy.SetVariable('shared', $shared)
$ps = [powershell]::Create(); $ps.Runspace = $space
[void]$ps.AddScript($code)
$me = Get-Process -Id $PID
$handle = $ps.BeginInvoke()
$ready = [System.Diagnostics.Stopwatch]::StartNew()
while (-not ($shared.found -and $shared.beat) -and $ready.Elapsed.TotalSeconds -lt 20) { Start-Sleep -Milliseconds 50 }
$clock = [System.Diagnostics.Stopwatch]::StartNew()
$first = $null; $lastRecycle = 0
while ($clock.Elapsed.TotalSeconds -lt $Seconds) {
    if ($Recycle -and $clock.Elapsed.TotalSeconds - $lastRecycle -ge $Recycle) {
        $lastRecycle = $clock.Elapsed.TotalSeconds
        $shared.gen = [int]$shared.gen + 1
        [void]$handle.AsyncWaitHandle.WaitOne(5000)
        $ps.Dispose(); $space.Dispose()
        $space = [runspacefactory]::CreateRunspace(); $space.Open()
        $space.SessionStateProxy.SetVariable('shared', $shared)
        $ps = [powershell]::Create(); $ps.Runspace = $space
        [void]$ps.AddScript($code); $handle = $ps.BeginInvoke()
        '       (fresh helper started)'
    }
    $me.Refresh(); [GC]::Collect(); [GC]::WaitForPendingFinalizers()
    $mb = [int]($me.PrivateMemorySize64 / 1MB); $managed = [int]([GC]::GetTotalMemory($false) / 1MB)
    if ($first -eq $null) { $first = $mb }
    '{0,4} s  private {1} MB  managed {2} MB  handles {3}  changes {4}  errors {5}' -f [int]$clock.Elapsed.TotalSeconds, $mb, $managed, $me.HandleCount, $shared.version, $ps.Streams.Error.Count
    Start-Sleep -Seconds 15
}
$shared.stop = $true
[void]$handle.AsyncWaitHandle.WaitOne(5000)
$me.Refresh()
"growth: $([int]($me.PrivateMemorySize64 / 1MB) - $first) MB in $Seconds s"
$ps.Dispose(); $space.Dispose()
