# Do two versions of the live-words helper read the same thing?
# Runs $liveReader from -Old and -New side by side against the real VS Code
# window for -Seconds (as if Claude were working), then stops both at the same
# moment and compares the last messages each one read, field by field.
# Run it while Claude is working in VS Code. Exit code 0 = the same.
param([string]$Old, [string]$New = (Join-Path (Split-Path $PSScriptRoot) 'mini_player.ps1'), [int]$Seconds = 8, [string]$Leaf = 'Claude Mini Player')
function ReaderOf($file) {
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($file, [ref]$null, [ref]$null)
    $a = $ast.Find({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and "$($n.Left)" -eq '$liveReader' }, $true)
    $a.Right.Expression.ScriptBlock.EndBlock.Extent.Text
}
function Start-Reader($code) {
    $shared = [hashtable]::Synchronized(@{ want = $true; leaf = $Leaf; items = @(); version = 0; stop = $false; beat = $null; finds = 0; findMs = 0; found = $false; gen = 1 })
    $space = [runspacefactory]::CreateRunspace(); $space.Open(); $space.SessionStateProxy.SetVariable('shared', $shared)
    $ps = [powershell]::Create(); $ps.Runspace = $space; [void]$ps.AddScript($code)
    @{ shared = $shared; ps = $ps; space = $space; handle = $ps.BeginInvoke() }
}
function Show($items) { @($items) | ForEach-Object { "$($_.label) | $($_.state) | link=$($_.link) | parts=$(@($_.parts) -join '~') | $($_.text)" } }
$a = Start-Reader (ReaderOf $Old); $b = Start-Reader (ReaderOf $New)
Start-Sleep -Seconds $Seconds
# Both read again from now on; the pair taken is the first moment both
# finished a read after the same instant, so the panel is the same for both.
$tries = 0; $same = $false
while ($tries -lt 20 -and -not $same) {
    $tries++
    Start-Sleep -Milliseconds 400
    $sa = (Show $a.shared.items) -join "`n"; $sb = (Show $b.shared.items) -join "`n"
    $same = ($sa -eq $sb -and $sa)
}
$a.shared.stop = $true; $b.shared.stop = $true
[void]$a.handle.AsyncWaitHandle.WaitOne(5000); [void]$b.handle.AsyncWaitHandle.WaitOne(5000)
"old reader: $(@($a.shared.items).Count) messages, $($a.shared.version) changes, found=$($a.shared.found), errors=$($a.ps.Streams.Error.Count)"
"new reader: $(@($b.shared.items).Count) messages, $($b.shared.version) changes, found=$($b.shared.found), errors=$($b.ps.Streams.Error.Count)"
if ($b.ps.Streams.Error.Count) { $b.ps.Streams.Error | Select-Object -First 3 | ForEach-Object { "  new error: $_" } }
'--- what the new reader read ---'; Show $b.shared.items | ForEach-Object { $_.Substring(0, [Math]::Min(110, $_.Length)) -replace '\s+', ' ' }
if ($same) { "SAME after $tries look(s)"; $code = 0 }
else {
    'DIFFERENT:'
    $la = @(Show $a.shared.items); $lb = @(Show $b.shared.items)
    for ($i = 0; $i -lt [Math]::Max($la.Count, $lb.Count); $i++) {
        $x = "$($la[$i])"; $y = "$($lb[$i])"
        if ($x -eq $y) { continue }
        $at = 0; while ($at -lt $x.Length -and $at -lt $y.Length -and $x[$at] -eq $y[$at]) { $at++ }
        $from = [Math]::Max(0, $at - 60)
        "  message $i differs at letter $at (old $($x.Length) letters, new $($y.Length)):"
        "    old: ...$($x.Substring($from, [Math]::Min(140, $x.Length - $from)))"
        "    new: ...$($y.Substring($from, [Math]::Min(140, $y.Length - $from)))"
    }
    $code = 1
}
foreach ($r in $a, $b) { $r.ps.Dispose(); $r.space.Dispose() }
exit $code
