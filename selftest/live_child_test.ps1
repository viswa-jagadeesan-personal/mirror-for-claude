# The live-words reader process (live_child.ps1), started the way the
# player's relay starts it (hidden, input and output redirected). Checks:
# it sends beats, finds Claude's panel, sends the panel's newest messages,
# stops on "stop", and stops by itself when its parent is gone.
# Run it while Claude works in VS Code. Usage: powershell -File live_child_test.ps1
param([int]$Seconds = 15)
$dir = Split-Path $PSScriptRoot
$checks = 0; $failed = 0
function Check($ok, $what) { $script:checks++; if ($ok) { "ok    $what" } else { $script:failed++; "FAIL  $what" } }
Add-Type -AssemblyName System.Web.Extensions
$json = New-Object System.Web.Script.Serialization.JavaScriptSerializer; $json.MaxJsonLength = [int]::MaxValue
$utf8 = New-Object System.Text.UTF8Encoding $false
function Start-Child($parent) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = Join-Path $PSHOME 'powershell.exe'
    $psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$(Join-Path $dir 'live_child.ps1')`" -Folder `"$dir`" -Parent $parent"
    $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.StandardOutputEncoding = $utf8
    $p = [System.Diagnostics.Process]::Start($psi)
    $w = New-Object System.IO.StreamWriter $p.StandardInput.BaseStream, $utf8; $w.AutoFlush = $true
    @{ p = $p; w = $w }
}
$c = Start-Child $PID
$c.w.WriteLine('want=1|leaf=Claude Mini Player')
$beats = 0; $itemsMsgs = 0; $found = $false; $newest = ''; $mb = 0; $first = $null
$clock = [System.Diagnostics.Stopwatch]::StartNew()
$pending = $c.p.StandardOutput.ReadLineAsync()
while ($clock.Elapsed.TotalSeconds -lt $Seconds) {
    if ($pending.Wait(100)) {
        $text = $pending.Result; if ($null -eq $text) { break }
        $m = $json.DeserializeObject($text)
        if ($m['t'] -eq 'beat') { $beats++; if ($m['found']) { $found = $true }; $mb = $m['mb'] }
        elseif ($m['t'] -eq 'items') { $itemsMsgs++; if ($null -eq $first) { $first = $clock.ElapsedMilliseconds }; $it = @($m['items']); if ($it.Count) { $newest = "$($it[0]['label']): $("$($it[0]['text'])".Substring(0, [Math]::Min(50, "$($it[0]['text'])".Length)))" } }
        $pending = $c.p.StandardOutput.ReadLineAsync()
    }
}
"beats $beats, item messages $itemsMsgs (first after $first ms), memory $mb MB, newest: $newest"
Check ($beats -ge $Seconds - 5) 'it sends a beat every second'
Check $found "it finds Claude's panel"
Check ($itemsMsgs -ge 1 -and $newest) "it sends the panel's messages"
$c.w.WriteLine('stop')
Check ($c.p.WaitForExit(5000)) 'it ends on "stop"'

# Parent gone: a stand-in parent that ends after 3 s.
$stand = Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile', '-Command', 'Start-Sleep 3' -PassThru
$c2 = Start-Child $stand.Id
$c2.w.WriteLine('want=0|leaf=x')
Check ($c2.p.WaitForExit(15000)) 'it ends by itself when the player is gone'
try { if (-not $c2.p.HasExited) { $c2.p.Kill() } } catch { }
"live reader process: $checks checks, $failed failed"
