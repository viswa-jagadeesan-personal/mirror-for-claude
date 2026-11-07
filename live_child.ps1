# The live-words reader in a process of its own (2026-11-07).
# Reading VS Code's window through UI Automation makes a process grow by 2
# to 4 MB a minute while Claude works, and that memory is only given back
# when the process ends (the player ran out of memory after 11.6 hours).
# So the reading happens here, and the player's relay replaces this process
# when it has grown (see $liveRelay in mini_player.ps1).
#
# It runs the player's own $liveReader code, taken word for word out of the
# player file that started it (-Script), so there is one reader, not two.
# Talks to the relay through its input and output, one line each:
#   in:  want=1|leaf=<project folder name>     stop
#   out: {"t":"beat","finds":..,"findMs":..,"found":..,"mb":..}
#        {"t":"items","items":[{"label":..,"text":..,"parts":[..],"state":..,"link":..}, ...]}
# Ends by itself when the player (-Parent) is gone.
# Keep this file plain ASCII with no BOM.
# (-Folder, not the player file's full name: start.ps1 and the tests find
# the player by "mini_player.ps1" in a command line, and must not take this
# process for it.)
param([string]$Folder, [int]$Parent = 0)
$Script = Join-Path $Folder 'mini_player.ps1'
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false
$out = New-Object System.IO.StreamWriter ([Console]::OpenStandardOutput()), $utf8
$out.AutoFlush = $true
$in = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), $utf8
try {
    $ast = [System.Management.Automation.Language.Parser]::ParseFile($Script, [ref]$null, [ref]$null)
    $assign = $ast.Find({ param($n) $n -is [System.Management.Automation.Language.AssignmentStatementAst] -and "$($n.Left)" -eq '$liveReader' }, $true)
    $code = $assign.Right.Expression.ScriptBlock.EndBlock.Extent.Text
}
catch { $out.WriteLine('{"t":"error","text":"reader code not found"}'); exit 1 }
# The parsed player file is large (about 120 MB); only the code is kept.
$ast = $null; $assign = $null
[System.Runtime.GCSettings]::LargeObjectHeapCompactionMode = 'CompactOnce'
[System.GC]::Collect(); [System.GC]::WaitForPendingFinalizers(); [System.GC]::Collect()
Add-Type -AssemblyName System.Web.Extensions
$json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$json.MaxJsonLength = [int]::MaxValue

$shared = [hashtable]::Synchronized(@{ want = $false; leaf = ''; items = @(); version = 0; stop = $false; beat = $null; finds = 0; findMs = 0; found = $false; gen = 1 })
$space = [runspacefactory]::CreateRunspace(); $space.Open()
$space.SessionStateProxy.SetVariable('shared', $shared)
$ps = [powershell]::Create(); $ps.Runspace = $space
[void]$ps.AddScript($code)
$handle = $ps.BeginInvoke()

$me = Get-Process -Id $PID
$sentVersion = -1; $beatAt = 0; $parentAt = 0
$line = $in.ReadLineAsync()
# (Kept cheap: it runs 50 times a second. A plain tick count instead of
# Get-Date; the clock is read only for the beat.)
while ($true) {
    $tick = [Environment]::TickCount
    # Orders from the relay.
    while ($line.IsCompleted) {
        $text = $line.Result
        if ($null -eq $text -or $text -eq 'stop') { $shared.stop = $true; break }
        foreach ($pair in $text.Split('|')) {
            $k, $v = $pair.Split('=', 2)
            if ($k -eq 'want') { $shared.want = ($v -eq '1') }
            elseif ($k -eq 'leaf') { $shared.leaf = "$v" }
        }
        $line = $in.ReadLineAsync()
    }
    if ($shared.stop) { break }
    if ($tick - $parentAt -ge 2000) {
        $parentAt = $tick
        if ($Parent -and -not (Get-Process -Id $Parent -ErrorAction SilentlyContinue)) { break }
    }
    try {
        if ($shared.version -ne $sentVersion) {
            $sentVersion = $shared.version
            $list = foreach ($i in @($shared.items)) { @{ label = "$($i['label'])"; text = "$($i['text'])"; parts = @($i['parts'] | ForEach-Object { "$_" }); state = "$($i['state'])"; link = "$($i['link'])" } }
            $out.WriteLine($json.Serialize(@{ t = 'items'; items = @($list) }))
        }
        if ($tick - $beatAt -ge 1000) {
            $beatAt = $tick; $me.Refresh()
            $out.WriteLine($json.Serialize(@{ t = 'beat'; finds = [int]$shared.finds; findMs = [int]$shared.findMs; found = [bool]$shared.found; mb = [int]($me.PrivateMemorySize64 / 1MB); alive = [bool]($shared.beat -and ((Get-Date) - $shared.beat).TotalSeconds -lt 10) }))
        }
    }
    catch { break }   # the relay has gone (its end of the pipe is closed)
    [System.Threading.Thread]::Sleep(20)
}
$shared.stop = $true
[void]$handle.AsyncWaitHandle.WaitOne(3000)
