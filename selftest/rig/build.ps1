# Builds a separate TEST copy of Mirror for Claude and starts it.
# The copy lives in its own folder, follows a made-up conversation record
# (never Claude's real ones), cannot press keys, cannot bring VS Code forward
# and makes no sound. A small timer inside it runs commands the tests leave
# in a file, so the tests can look at and drive the real window from inside.
param([string]$Source = (Join-Path $PSScriptRoot '..\..\mini_player.ps1'), [switch]$NoStart, [switch]$Activated, [string]$Language = 'en')

$rig = $PSScriptRoot
$work = Join-Path $env:TEMP 'mini_player_rig'
$home2 = Join-Path $work 'player'
$projects = Join-Path $work 'projects'

# Close an earlier test copy.
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'mini_player_rig\\player\\mini_player\.ps1' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 400
Remove-Item $home2, $projects -Recurse -Force -Confirm:$false -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force (Join-Path $home2 'bridge'), (Join-Path $projects 'test-project'), (Join-Path $work 'data') | Out-Null

$code = [System.IO.File]::ReadAllText($Source)
$swap = {
    param($from, $to, [switch]$Regex, [switch]$Optional)
    $before = $script:code
    if ($Regex) { $script:code = [regex]::Replace($script:code, $from, $to) } else { $script:code = $script:code.Replace($from, $to) }
    if ($before -eq $script:code -and -not $Optional) { throw "build: nothing to replace for: $from" }
}
$script:code = $code
& $swap "'ClaudeMiniPlayer'" "'ClaudeMiniPlayerRig'"
& $swap 'Title="Mirror for Claude"' 'Title="Mirror for Claude TEST"'
& $swap "`$projectsRoot = Join-Path `$env:USERPROFILE '.claude\projects'" "`$projectsRoot = '$projects'"
# No key presses: they are written to a list instead.
& $swap '\[MiniPlayer\.Native\]::keybd_event\(([^\r\n]*?), \[UIntPtr\]::Zero\)' '[void]$script:keyLog.Add("$1")' -Regex
# VS Code is never brought forward; whether it "is in front" is set by the test.
& $swap '$openVsCode = {' "`$openVsCode = {`r`n        [void]`$script:keyLog.Add('openVsCode'); return"
& $swap '$frontVsCode = {' "`$frontVsCode = {`r`n        return `$script:fakeFront"
& $swap "[MiniPlayer.Finder]::FrontTitleContains('Visual Studio Code')" '$script:fakeFront'
& $swap '$script:lastOther = $front' '$script:lastOther = [IntPtr]::Zero'
& $swap '[void][MiniPlayer.Finder]::ForceFront($vsWindow)' '[void]$script:keyLog.Add("forceFront")'
& $swap '{ & $playDoneSound }' '{ $script:sounds++ }'
# Links are not really opened; what would be opened is written to the list.
& $swap '$launch = { param($file, $arguments)' '$launch = { param($file, $arguments) [void]$script:keyLog.Add("launch|$file|$arguments"); return;' -Optional
& $swap '[void]$window.Activate()' '$null = 0' -Optional
& $swap 'try { [void]$window.Activate() } catch { }' '$null = 0' -Optional

$inject = @'
    $script:keyLog = New-Object System.Collections.ArrayList
    $script:fakeFront = $false; $script:sounds = 0
    $window.ShowActivated = $false
    $rigTimer = New-Object System.Windows.Threading.DispatcherTimer
    $rigTimer.Interval = [TimeSpan]::FromMilliseconds(25)
    $rigTimer.Add_Tick({
            $cmdFile = Join-Path $dir 'rig_cmd.ps1'
            if (-not (Test-Path $cmdFile)) { return }
            $rigCode = $null
            try { $rigCode = [System.IO.File]::ReadAllText($cmdFile); [System.IO.File]::Delete($cmdFile) } catch { return }
            $rigResult = ''
            try { $rigResult = (Invoke-Expression $rigCode | Out-String -Width 100000) } catch { $rigResult = "RIG-ERROR: $($_.Exception.Message) at line $($_.InvocationInfo.ScriptLineNumber): $($_.InvocationInfo.Line)" }
            try {
                [System.IO.File]::WriteAllText((Join-Path $dir 'rig_out.tmp'), "$rigResult", (New-Object System.Text.UTF8Encoding $false))
                [System.IO.File]::Move((Join-Path $dir 'rig_out.tmp'), (Join-Path $dir 'rig_out.txt'))
            } catch { }
        })
    $rigTimer.Start()

'@
# -Activated: the window opens as the real player does (taking the keyboard).
if ($Activated) { $inject = $inject.Replace('$window.ShowActivated = $false', '$window.ShowActivated = $true') }
# (Since 2026-10-12 the player starts with Show() and Dispatcher.Run(), so its
# cross can hide it; older copies used ShowDialog().)
$start = [regex]::Match($script:code, '(?m)^    \$window\.Show\(\)\r?\n    \[System\.Windows\.Threading\.Dispatcher\]::Run\(\)|^    \[void\]\$window\.ShowDialog\(\)')
if ($start.Success) { $script:code = $script:code.Insert($start.Index, $inject) }
else {
    # Since 2026-11-15 the window shows BEFORE the extras load (and may start hidden):
    # whether it takes the keyboard is set before that first Show, the command timer
    # starts after the extras, just before the message loop.
    $first = [regex]::Match($script:code, '(?m)^    if \(-not \$window\.IsVisible -and -not \$script:startHidden\) \{ \$window\.Show\(\) \}')
    $loop = [regex]::Match($script:code, '(?m)^    \[System\.Windows\.Threading\.Dispatcher\]::Run\(\)')
    if (-not $first.Success -or -not $loop.Success -or $loop.Index -lt $first.Index) { throw 'build: the place where the window starts was not found' }
    $activate = [regex]::Match($inject, '(?m)^    \$window\.ShowActivated = \$(true|false)\r?\n').Value
    $script:code = $script:code.Insert($loop.Index, $inject.Replace($activate, ''))
    $script:code = $script:code.Insert($first.Index, $activate)
}

[System.IO.File]::WriteAllText((Join-Path $home2 'mini_player.ps1'), $script:code, (New-Object System.Text.UTF8Encoding $true))
# Top-left of the screen, away from the real player.
Set-Content -Path (Join-Path $home2 'window_position.txt') -Value '30,60,330,560' -Encoding ascii
Copy-Item (Join-Path $PSScriptRoot '..\..\question_hook.js') (Join-Path $home2 'question_hook.js') -ErrorAction SilentlyContinue
# The question hook needs phone.js (answers from the phone; off in the test copy's settings).
Copy-Item (Join-Path $PSScriptRoot '..\..\phone.js') (Join-Path $home2 'phone.js') -ErrorAction SilentlyContinue
# The extras, from next to the player's file; quiet settings (no flashing,
# no shortcuts taken from the real player, no phone alerts).
Copy-Item (Join-Path (Split-Path $Source) 'features.ps1') (Join-Path $home2 'features.ps1') -ErrorAction SilentlyContinue
Copy-Item (Join-Path (Split-Path $Source) 'usage_scan.js') (Join-Path $home2 'usage_scan.js') -ErrorAction SilentlyContinue
# The chat list, phase tag and tiny bar (chats.ps1) and their scanner.
Copy-Item (Join-Path (Split-Path $Source) 'chats.ps1') (Join-Path $home2 'chats.ps1') -ErrorAction SilentlyContinue
Copy-Item (Join-Path (Split-Path $Source) 'live_child.ps1') (Join-Path $home2 'live_child.ps1') -ErrorAction SilentlyContinue
Copy-Item (Join-Path (Split-Path $Source) 'sessions_scan.js') (Join-Path $home2 'sessions_scan.js') -ErrorAction SilentlyContinue
Copy-Item (Join-Path (Split-Path $Source) 'copy.ps1') (Join-Path $home2 'copy.ps1') -ErrorAction SilentlyContinue
# The weekly usage bar (usage.ps1). The test copy never asks Claude's servers:
# its limits.js is the real one with tick() doing nothing, so the tests write
# made-up numbers to its bridge\limits.json themselves.
Copy-Item (Join-Path (Split-Path $Source) 'usage.ps1') (Join-Path $home2 'usage.ps1') -ErrorAction SilentlyContinue
# Tray dot, and the scanner's own helpers (Codex chats, auto-continue).
foreach ($f in 'tray.ps1', 'access.ps1', 'phone.ps1', 'parity.ps1', 'games.ps1', 'catalog.json', 'catalog.js', 'dashboard.js', 'record_view.js', 'lang.ps1', 'web_i18n.json', 'agents_codex.js', 'autocontinue.js', 'qr.js', 'notify.js', 'outbox.js', 'caps.js', 'chat_delete.js', 'chat_names.js', 'past_chats.js', 'speech.js', 'which.js') { Copy-Item (Join-Path (Split-Path $Source) $f) (Join-Path $home2 $f) -ErrorAction SilentlyContinue }
foreach ($f in 'welcome.ps1', 'plain.ps1', 'palette.ps1', 'help.ps1', 'update.ps1', 'timeline.ps1', 'send.ps1', 'organise.ps1', 'header.ps1', 'diff_stats.js', 'bookmarks.js', 'checkpoints.js', 'whats_new.json', 'glossary.json', 'simple_en.json', 'prompts_library.json', 'sample') { Copy-Item (Join-Path (Split-Path $Source) $f) (Join-Path $home2 $f) -Recurse -Force -ErrorAction SilentlyContinue }
Copy-Item (Join-Path (Split-Path $Source) 'web_assets') (Join-Path $home2 'web_assets') -Recurse -Force -ErrorAction SilentlyContinue   # the logo (top bar, window icon, tray)
$realLimits = (Join-Path (Split-Path $Source) 'limits.js') -replace '\\', '/'
[System.IO.File]::WriteAllText((Join-Path $home2 'limits.js'), "const real = require('$realLimits');`nmodule.exports = { ...real, tick: () => Promise.resolve(false) };`n", (New-Object System.Text.UTF8Encoding $false))
# The smart helpers (smart.ps1) and the engine they use.
Copy-Item (Join-Path (Split-Path $Source) 'smart.ps1') (Join-Path $home2 'smart.ps1') -ErrorAction SilentlyContinue
Copy-Item (Join-Path (Split-Path $Source) 'smart.js') (Join-Path $home2 'smart.js') -ErrorAction SilentlyContinue
Set-Content -Path (Join-Path $home2 'settings.json') -Encoding ascii -Value ('{"sound":true,"toast":false,"flash":false,"nudge":false,"speak":false,"ntfy":"","hotkeys":false,"language":"' + $Language + '"}')
# An empty conversation record for it to follow.
[System.IO.File]::WriteAllText((Join-Path $projects 'test-project\rig-session.jsonl'), '')

if (-not $NoStart) {
    $command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$(Join-Path $home2 'mini_player.ps1')`""
    # Started hidden from the first moment, like start.ps1 does. Without it
    # Windows gave the test copy's console to Windows Terminal, which showed
    # a "powershell.exe" window for the whole test run (2026-11-07).
    $hidden = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
    [void](Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $command; ProcessStartupInformation = $hidden })
    # Ready when it answers a command.
    . (Join-Path $rig 'lib.ps1')
    $ok = $false
    for ($i = 0; $i -lt 40 -and -not $ok; $i++) { Start-Sleep -Milliseconds 500; try { $ok = ((Rig '"ready"' 1500).Trim() -eq 'ready') } catch { } }
    if ($ok) { 'test player is running' } else { 'TEST PLAYER DID NOT START'; if (Test-Path (Join-Path $home2 'mini_player_error.log')) { Get-Content (Join-Path $home2 'mini_player_error.log') } }
}
