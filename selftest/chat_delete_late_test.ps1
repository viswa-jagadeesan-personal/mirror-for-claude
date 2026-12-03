# Deleting a chat through the kept-running helper (catalog.js serve) when it answers late: the
# request is not done a second time the old way, and no false error is shown (2026-12-04).
# Uses the real $parServeAsk (parity.ps1) and $chatsDelete (chats.ps1) with stand-ins; temp data only.
#   powershell -NoProfile -ExecutionPolicy Bypass -File selftest/chat_delete_late_test.ps1
param([string]$Repo = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Web.Extensions
$jsonReader = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$work = Join-Path ([IO.Path]::GetTempPath()) ("deltest-" + [guid]::NewGuid().ToString('n').Substring(0, 8))
New-Item -ItemType Directory -Path $work | Out-Null
$fails = 0
function Check($name, $ok, $detail) { if ($ok) { "ok    $name" } else { $script:fails++; "FAIL  $name -> $detail" } }
function Grab($file, $name) {
    $src = [IO.File]::ReadAllText((Join-Path $Repo $file))
    $at = $src.IndexOf("`n$name = {"); if ($at -lt 0) { throw "$name not found" }
    $i = $src.IndexOf('{', $at); $d = 0
    for (; $i -lt $src.Length; $i++) { if ($src[$i] -eq '{') { $d++ } elseif ($src[$i] -eq '}') { $d--; if ($d -eq 0) { break } } }
    $src.Substring($at + 1, $i - $at)
}
try {
    $node = (Get-Command node).Source
    $dir = $work
    # Stand-in helper: takes the request, deletes the record, answers after 6 s (the player waits 5 s).
    $helper = Join-Path $work 'slow_helper.js'
    [IO.File]::WriteAllText($helper, "const rl=require('readline').createInterface({input:process.stdin});rl.on('line',(l)=>{const q=JSON.parse(l.replace(/^[^{]*/,''));require('fs').appendFileSync(process.argv[2],'helper\n');try{require('fs').unlinkSync(q.deleteChat.path)}catch{};setTimeout(()=>console.log(JSON.stringify({ok:true})),6000)});")
    # Stand-in for the old way: counts its runs, says "not found" when the record is gone.
    [IO.File]::WriteAllText((Join-Path $work 'chat_delete.js'), "require('fs').appendFileSync(process.argv[2]+'.runs','x');console.log(JSON.stringify(require('fs').existsSync(process.argv[2])?{ok:true}:{ok:false,error:'not found'}))")
    $log = Join-Path $work 'helper.log'
    $script:smartNode = $node; $projectsRoot = $work; $featSettingsPath = Join-Path $work 's.json'
    $script:said = @(); $say = { param($t) $script:said += "$t" }
    function Tr($t) { $t }
    $smartConfirm = { $true }; $featNote = { param($t) }; $chatsRender = { }
    $live = @{ path = ''; state = ''; pinned = $null }
    $parServeStart = {
        if ($script:parServe -and -not $script:parServe.HasExited) { return $script:parServe }
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $node; $psi.Arguments = '"' + $helper + '" "' + $log + '"'
        $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
        $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
        $p = [System.Diagnostics.Process]::Start($psi); $p.StandardInput.AutoFlush = $true; $script:parServe = $p; $p
    }
    $x = Grab 'parity.ps1' '$parServeAsk'; $x = $x.Substring($x.IndexOf('{') + 1); $parServeAsk = [scriptblock]::Create($x.Substring(0, $x.Length - 1))
    $x = Grab 'chats.ps1' '$chatsDelete'; $x = $x.Substring($x.IndexOf('{') + 1); $chatsDelete = [scriptblock]::Create($x.Substring(0, $x.Length - 1))
    $rec = Join-Path $work 'chat1.jsonl'; [IO.File]::WriteAllText($rec, '{}')
    $script:chatsList = @(@{ path = $rec; state = 'idle'; title = 'A chat' })
    & $chatsDelete @{ path = $rec; state = 'idle'; title = 'A chat' }
    $runs = Join-Path $work 'chat1.jsonl.runs'
    Check 'a slow helper that got the request: the old way is NOT run again' (-not (Test-Path $runs)) "runs file exists"
    Check 'the chat is gone and the player says so (no false error)' ((-not (Test-Path $rec)) -and ($script:said -contains 'Chat deleted')) ($script:said -join ' | ')
    Check 'the helper got the request once' (((Get-Content $log) | Measure-Object).Count -eq 1) ((Get-Content $log) -join ',')
    # A helper that cannot start: the old way is used.
    $parServeStart = { $null }; $script:said = @()
    $rec2 = Join-Path $work 'chat2.jsonl'; [IO.File]::WriteAllText($rec2, '{}')
    & $chatsDelete @{ path = $rec2; state = 'idle'; title = 'B' }
    Check 'no helper at all: the old way deletes' ((Test-Path "$rec2.runs") -and ($script:said -contains 'Chat deleted')) ($script:said -join ' | ')
}
finally {
    if ($script:parServe) { try { $script:parServe.Kill() } catch { } }
    Start-Sleep -Milliseconds 300
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
"chat delete (late helper): $fails failed"
if ($fails) { exit 1 }
