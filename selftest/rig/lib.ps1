# Helpers shared by the tests of the TEST copy of Mirror for Claude.
$script:rigRoot = $PSScriptRoot
# Everything the tests make (the test copy, its made-up record, the corpus) goes to a temporary folder.
$script:rigWork = Join-Path $env:TEMP 'mini_player_rig'
$script:rigHome = Join-Path $script:rigWork 'player'
$script:rigRecord = Join-Path $script:rigWork 'projects\test-project\rig-session.jsonl'
$script:utf8 = New-Object System.Text.UTF8Encoding $false
$script:checks = 0; $script:fails = 0; $script:failList = New-Object System.Collections.ArrayList

# Runs a piece of PowerShell inside the test player (on its window thread)
# and returns what it printed.
function Rig([string]$code, [int]$timeoutMs = 20000) {
    $cmd = Join-Path $script:rigHome 'rig_cmd.ps1'; $out = Join-Path $script:rigHome 'rig_out.txt'
    if (Test-Path $out) { [System.IO.File]::Delete($out) }
    # A command an earlier, timed-out call left behind would block this one.
    if (Test-Path $cmd) { try { [System.IO.File]::Delete($cmd) } catch { } }
    [System.IO.File]::WriteAllText("$cmd.tmp", $code, $script:utf8)
    [System.IO.File]::Move("$cmd.tmp", $cmd)
    $until = (Get-Date).AddMilliseconds($timeoutMs)
    while ((Get-Date) -lt $until) {
        if (Test-Path $out) {
            for ($t = 0; $t -lt 20; $t++) { try { $text = [System.IO.File]::ReadAllText($out); [System.IO.File]::Delete($out); return $text } catch { Start-Sleep -Milliseconds 15 } }
        }
        Start-Sleep -Milliseconds 15
    }
    throw "the test player did not answer within $timeoutMs ms"
}
function RigJson([string]$code, [int]$timeoutMs = 20000) { (Rig $code $timeoutMs) | ConvertFrom-Json }

function Check($name, $ok, $detail) {
    $script:checks++
    if (-not $ok) { $script:fails++; [void]$script:failList.Add("$name -> $detail"); "FAIL  $name   -> $detail" }
    elseif ($script:showPass) { "PASS  $name" }
}
function Summary($title) { "$title : $($script:checks) checks, $($script:fails) failed" }

# Adds entries to the made-up conversation record, as Claude would.
function Add-Record([string[]]$lines) {
    $stream = [System.IO.File]::Open($script:rigRecord, 'Append', 'Write', 'ReadWrite')
    try { $bytes = $script:utf8.GetBytes((($lines -join "`n") + "`n")); $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
}
function Reset-Record { [System.IO.File]::WriteAllText($script:rigRecord, '') }
$script:rigStampTime = [datetime]::UtcNow
function Stamp { $script:rigStampTime = $script:rigStampTime.AddSeconds(2); $script:rigStampTime.ToString('o') }
function J($o) { $o | ConvertTo-Json -Depth 12 -Compress }
function UserLine($text) { J @{ type = 'user'; timestamp = (Stamp); sessionId = 'rig'; cwd = 'C:\rig'; permissionMode = 'auto'; message = @{ role = 'user'; content = $text } } }
function UserBlocks($blocks) { J @{ type = 'user'; timestamp = (Stamp); sessionId = 'rig'; message = @{ role = 'user'; content = @($blocks) } } }
function SayLine($text, $stop = 'end_turn') { J @{ type = 'assistant'; timestamp = (Stamp); sessionId = 'rig'; message = @{ id = "msg_$([guid]::NewGuid().ToString('N'))"; model = 'claude-opus-5-5'; stop_reason = $stop; content = @(@{ type = 'text'; text = $text }); usage = @{ input_tokens = 10; output_tokens = 50; cache_read_input_tokens = 1000; cache_creation_input_tokens = 0 } } } }
function ThinkLine { J @{ type = 'assistant'; timestamp = (Stamp); sessionId = 'rig'; message = @{ id = "msg_$([guid]::NewGuid().ToString('N'))"; model = 'claude-opus-5-5'; stop_reason = $null; content = @(@{ type = 'thinking'; thinking = '' }) } } }
function ToolLine($id, $name, $in) { J @{ type = 'assistant'; timestamp = (Stamp); sessionId = 'rig'; message = @{ id = "msg_$([guid]::NewGuid().ToString('N'))"; model = 'claude-opus-5-5'; stop_reason = 'tool_use'; content = @(@{ type = 'tool_use'; id = $id; name = $name; input = $in }) } } }
function ResultLine($id, $text, [switch]$Failed) { $b = @{ type = 'tool_result'; tool_use_id = $id; content = $text }; if ($Failed) { $b.is_error = $true }; J @{ type = 'user'; timestamp = (Stamp); sessionId = 'rig'; message = @{ role = 'user'; content = @($b) } } }
# Waits until a condition inside the player is true.
function Wait-Rig([string]$condition, [int]$ms = 6000) {
    $until = (Get-Date).AddMilliseconds($ms)
    while ((Get-Date) -lt $until) { if ((Rig "[bool]($condition)").Trim() -eq 'True') { return $true }; Start-Sleep -Milliseconds 60 }
    return $false
}
