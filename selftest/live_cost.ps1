# How much the live-words helper costs while Claude works.
# Takes the helper's code ($liveReader) straight out of mini_player.ps1 (or
# -Script <file>), runs it against the real VS Code window for -Seconds as if
# Claude were working, and reports reads, processor use and what it read.
# Run it while Claude is working in VS Code, so the panel changes.
param([int]$Seconds = 20, [string]$Script = '')
if (-not $Script) { $Script = Join-Path (Split-Path $PSScriptRoot) 'mini_player.ps1' }
$ast = [System.Management.Automation.Language.Parser]::ParseFile($Script, [ref]$null, [ref]$null)
$assign = $ast.Find({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and "$($n.Left)" -eq '$liveReader' }, $true)
if (-not $assign) { throw "no `$liveReader in $Script" }
$code = $assign.Right.Expression.ScriptBlock.EndBlock.Extent.Text
$shared = [hashtable]::Synchronized(@{ want = $true; leaf = 'Claude Mini Player'; items = @(); version = 0; stop = $false; beat = $null; finds = 0; findMs = 0; found = $false; gen = 1 })
$space = [runspacefactory]::CreateRunspace(); $space.Open()
$space.SessionStateProxy.SetVariable('shared', $shared)
$ps = [powershell]::Create(); $ps.Runspace = $space
[void]$ps.AddScript($code)
$me = Get-Process -Id $PID
$handle = $ps.BeginInvoke()
# Starting (compiling, finding Claude's panel) is not counted: the count
# begins once the helper has read the panel the first time.
$ready = [System.Diagnostics.Stopwatch]::StartNew()
while (-not ($shared.found -and $shared.beat) -and $ready.Elapsed.TotalSeconds -lt 20) { Start-Sleep -Milliseconds 20 }
Start-Sleep -Milliseconds 300
"starting took $([int]$ready.Elapsed.TotalMilliseconds) ms"
$me.Refresh(); $cpu0 = $me.TotalProcessorTime.TotalMilliseconds
$codeCpu0 = (Get-Process Code | ForEach-Object { $_.TotalProcessorTime.TotalMilliseconds } | Measure-Object -Sum).Sum
# Count passes by the heartbeat changing.
$beats = 0; $last = $null; $clock = [System.Diagnostics.Stopwatch]::StartNew()
while ($clock.Elapsed.TotalSeconds -lt $Seconds) {
    if ($shared.beat -ne $last) { $beats++; $last = $shared.beat }
    Start-Sleep -Milliseconds 5
}
$shared.stop = $true
[void]$handle.AsyncWaitHandle.WaitOne(5000)
$me.Refresh()
$cpu = $me.TotalProcessorTime.TotalMilliseconds - $cpu0
$codeCpu = (Get-Process Code | ForEach-Object { $_.TotalProcessorTime.TotalMilliseconds } | Measure-Object -Sum).Sum - $codeCpu0
# The counting loop itself costs a little; measure it alone for the same time.
$c1 = $me.TotalProcessorTime.TotalMilliseconds; $w = [System.Diagnostics.Stopwatch]::StartNew()
while ($w.Elapsed.TotalSeconds -lt 3) { if ($shared.beat -ne $last) { $last = $shared.beat }; Start-Sleep -Milliseconds 5 }
$me.Refresh(); $loop = ($me.TotalProcessorTime.TotalMilliseconds - $c1) / 3 * $Seconds
$helper = [Math]::Max(0, $cpu - $loop)
$passMs = if ($beats) { $Seconds * 1000 / $beats } else { 0 }
[pscustomobject]@{
    passes = $beats
    msPerPass = [Math]::Round($passMs, 1)
    workMsPerPass = [Math]::Round([Math]::Max(0, $passMs - 40), 1)
    helperCpuPct = [Math]::Round($helper / ($Seconds * 10), 1)
    vscodeCpuPct = [Math]::Round($codeCpu / ($Seconds * 10), 1)
    changes = $shared.version
    found = $shared.found
    newest = (@($shared.items) | Select-Object -First 3 | ForEach-Object { "$($_.label) [$($_.state)] $("$($_.text)".Substring(0, [Math]::Min(50, "$($_.text)".Length)))" }) -join ' || '
    errors = @($ps.Streams.Error | Select-Object -First 3 | ForEach-Object { "$_" }) -join '; '
} | Format-List
$ps.Dispose(); $space.Dispose()
