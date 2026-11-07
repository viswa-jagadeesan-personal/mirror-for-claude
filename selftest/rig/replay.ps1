# Replays real conversation records through the test player's own reading
# code, entry by entry, and compares what it would show with the answer sheet.
# Also times every entry.
param([int]$PerFile = 300, [int]$Samples = 6, [switch]$Rebuild)
. (Join-Path $PSScriptRoot 'lib.ps1')
$data = Join-Path $script:rigWork 'data'
New-Item -ItemType Directory -Force $data | Out-Null
if ($Rebuild -or -not (Test-Path (Join-Path $data 'sheet.json'))) {
    # The test player may still hold the old corpus open.
    try { [void](Rig 'if ($script:rigReader) { $script:rigReader.Dispose(); $script:rigReader = $null }; "ok"' 5000) } catch { }
    node (Join-Path $PSScriptRoot 'corpus.js') $PerFile $data
    if ($LASTEXITCODE -ne 0) { 'THE CORPUS COULD NOT BE BUILT'; return }
}
# .NET's own reader: ConvertFrom-Json took many minutes on the 12 MB sheet
# of 2026-11-07 (606 records, 172,000 entries).
Add-Type -AssemblyName System.Web.Extensions
$reader = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$reader.MaxJsonLength = [int]::MaxValue
$sheet = $reader.DeserializeObject([System.IO.File]::ReadAllText((Join-Path $data 'sheet.json')))
$corpus = (Join-Path $data 'corpus.jsonl')

[void](Rig @"
if (`$script:rigReader) { `$script:rigReader.Dispose() }
`$script:rigReader = New-Object System.IO.StreamReader('$corpus', [System.Text.Encoding]::UTF8)
`$script:loadingHistory = `$true
'ok'
"@)

$batchCode = @'
$sb = New-Object System.Text.StringBuilder
$n = 0; $w = New-Object System.Diagnostics.Stopwatch
$errAt = if (Test-Path $errorLog) { (New-Object System.IO.FileInfo $errorLog).Length } else { 0 }
while ($n -lt 120) {
    $line = $script:rigReader.ReadLine()
    if ($line -eq $null) { [void]$sb.AppendLine('END'); break }
    $n++
    if ($line -eq '{"type":"rig-reset"}') {
        $script:chat.Clear(); $script:tools.Clear(); $live.state = 'waiting'; $live.asking = $false; $live.toolPending = $false; $live.prevStamp = $null
        $script:question = $null; $script:hookId = $null; $script:loadingHistory = $true
        [void]$sb.AppendLine('R'); continue
    }
    $err = ''
    $w.Restart()
    try { & $processLine $line } catch { $err = "$($_.Exception.Message)" -replace '[\t\r\n]', ' ' }
    $ms = $w.Elapsed.TotalMilliseconds
    $items = foreach ($it in $script:chat) {
        $t = if ($it.full) { $it.full } else { $it.text }
        $t = ("$t" -replace '\s+', ' ').Trim()
        $k = "$($t.Length):$($t.Substring(0, [Math]::Min(60, $t.Length)))" -replace '[|~\t\r\n]', ' '
        if ($it.kind -eq 'tool') { "tool~$($it.done)~$($it.failed)" } elseif ($it.kind -in 'user', 'claude') { "$($it.kind)~$k~$([int]$it.pictures)" } else { "$($it.kind)" }
    }
    $script:chat.Clear()
    [void]$sb.AppendLine("$([Math]::Round($ms, 1))`t$($live.state)`t$err`t$(@($items) -join '|')")
}
$errNow = if (Test-Path $errorLog) { (New-Object System.IO.FileInfo $errorLog).Length } else { 0 }
[void]$sb.AppendLine("ERRLOG`t$($errNow - $errAt)")
$sb.ToString()
'@

$i = 0; $times = New-Object System.Collections.Generic.List[double]
# Growable lists: "+=" on an array copies it every time, which never ended
# with 172,000 entries.
$byLen = @{}; foreach ($k in 'small', 'mid', 'big', 'huge') { $byLen[$k] = New-Object System.Collections.Generic.List[double] }
$bad = @{}; $badSample = @{}; $errGrowth = 0; $file = ''; $slowOnes = New-Object System.Collections.ArrayList
$note = {
    param($kind, $detail)
    $bad[$kind] = [int]$bad[$kind] + 1
    if (-not $badSample[$kind]) { $badSample[$kind] = New-Object System.Collections.ArrayList }
    if ($badSample[$kind].Count -lt $Samples) { [void]$badSample[$kind].Add($detail) }
}
$clock = [System.Diagnostics.Stopwatch]::StartNew(); $done = $false
while (-not $done) {
    $out = Rig $batchCode 600000
    if ($out.StartsWith('RIG-ERROR')) { "the replay stopped: $out"; break }
    foreach ($row in ($out -split "`r?`n")) {
        if (-not $row) { continue }
        if ($row -eq 'END') { $done = $true; continue }
        if ($row.StartsWith('ERRLOG')) { $errGrowth += [int]($row -split "`t")[1]; continue }
        $want = $sheet[$i]; $i++
        if ($row -eq 'R') { $file = $want.file; continue }
        $parts = $row -split "`t"
        $ms = [double]$parts[0]; $state = $parts[1]; $err = $parts[2]; $got = @(if ($parts[3]) { $parts[3] -split '\|' })
        $times.Add($ms)
        if ($ms -ge 40) { [void]$slowOnes.Add("$ms ms: $file entry $i ($($want.type), $($want.len) chars) -> $($parts[3])") }
        $class = if ($want.len -lt 1000) { 'small' } elseif ($want.len -lt 30000) { 'mid' } elseif ($want.len -lt 400000) { 'big' } else { 'huge' }
        $byLen[$class].Add($ms)
        $script:checks++
        if ($err) { $script:fails++; & $note 'an entry made the reading code fail' "$file entry ${i}: $err"; continue }
        $wants = @($want.want)
        $where = "$file entry $i ($($want.type), $($want.len) chars)"
        if ($got.Count -ne $wants.Count) {
            $script:fails++
            $w1 = ($wants | ForEach-Object { "$($_.k) $($_.t)" }) -join ' + '
            & $note "wrong number of things shown" "${where}:should show [$w1] but shows [$($got -join ' + ')]"
            continue
        }
        $same = $true
        for ($k = 0; $k -lt $wants.Count; $k++) {
            $g = $got[$k] -split '~'
            if ($g[0] -ne $wants[$k].k) { $same = $false; & $note 'wrong kind of line shown' "${where}:should be $($wants[$k].k) but is $($g[0])"; break }
            if ($wants[$k].k -in 'user', 'claude') {
                $wantKey = "$($wants[$k].t)" -replace '[|~\t\r\n]', ' '
                if ($g[1] -ne $wantKey) { $same = $false; & $note "wrong text for a $($wants[$k].k) line" "${where}:should be [$wantKey] but is [$($g[1])]"; break }
                if ($wants[$k].k -eq 'user' -and [int]$wants[$k].p -ne [int]$g[2]) { $same = $false; & $note 'pictures in a message not counted' "${where}:$($wants[$k].p) picture(s), player says $($g[2])"; break }
            }
        }
        if (-not $same) { $script:fails++; continue }
        if ($want.state -and $want.state -ne $state) { $script:fails++; & $note "wrong working/waiting state" "${where}:should be $($want.state) but is $state" }
    }
}
$all = $times.ToArray() | Sort-Object
$sum = ($all | Measure-Object -Sum).Sum
''
"entries replayed: $($all.Count) in $([int]$clock.Elapsed.TotalSeconds) s"
"time inside the reading code: total $([int]$sum) ms, average $([Math]::Round($sum / [Math]::Max(1, $all.Count), 2)) ms, middle $($all[[int]($all.Count / 2)]) ms, 95% under $($all[[int]($all.Count * 0.95)]) ms, 99% under $($all[[int]($all.Count * 0.99)]) ms, slowest $($all[-1]) ms"
foreach ($class in 'small', 'mid', 'big', 'huge') {
    $v = @($byLen[$class]); if (-not $v.Count) { continue }
    $s = $v | Sort-Object
    "  $class entries ($($v.Count)): average $([Math]::Round(($v | Measure-Object -Average).Average, 1)) ms, slowest $($s[-1]) ms"
}
"entries that take 100 ms or more (a visible stutter): $(@($all | Where-Object { $_ -ge 100 }).Count)"
"error log grew by $errGrowth bytes"
$slowOnes | Select-Object -First 8 | ForEach-Object { "   slow: $_" }
''
foreach ($kind in ($bad.Keys | Sort-Object)) {
    "PROBLEM: $kind  x $($bad[$kind])"
    foreach ($s in $badSample[$kind]) { "     $s" }
}
Summary 'replay of real records'
