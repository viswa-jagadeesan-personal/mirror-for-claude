# Opens Mirror for Claude if it is not already open, then returns at once.
# With -Show, a player that is already open is brought back into view.
# With -Background (VS Code opening, user's choice 2026-11-15): a closed player is started
# HIDDEN, so the first Mirror click only has to show it (milliseconds); an open one is left alone.
param([switch]$Show, [switch]$Background)

$player = Join-Path $PSScriptRoot 'mini_player.ps1'
$log = Join-Path $PSScriptRoot 'start_log.txt'
function Note($text) {
    try {
        if ((Test-Path $log) -and (Get-Item $log).Length -gt 100000) { Remove-Item $log -Force -Confirm:$false }
        Add-Content -Path $log -Value "$(Get-Date -Format s)  $text" -Encoding ascii
    }
    catch { }
}

# When Claude runs this as a session starts, it passes the session's details.
# They are noted for the player, which then shows the new conversation at
# once (a new session has no record file until its first message).
# (Not with -Show: that comes from the VS Code button, which passes nothing
# in but leaves the input open, so reading it would wait for ever.)
try {
    if (-not $Show -and -not $Background -and [Console]::IsInputRedirected) {
        # PowerShell hands what was passed in to the script as $input.
        $given = @($input) -join "`n"
        if ($given.Trim()) {
            $start = $given | ConvertFrom-Json
            if ("$($start.hook_event_name)" -eq 'SessionStart' -and "$($start.transcript_path)") {
                $bridge = Join-Path $PSScriptRoot 'bridge'
                if (-not (Test-Path $bridge)) { [void](New-Item -ItemType Directory -Path $bridge) }
                $note = @{ session = "$($start.session_id)"; transcript = "$($start.transcript_path)"; cwd = "$($start.cwd)"; source = "$($start.source)" } | ConvertTo-Json -Compress
                [System.IO.File]::WriteAllText((Join-Path $bridge 'session.json'), $note, (New-Object System.Text.UTF8Encoding $false))
                Note "session start: source=$($start.source) session=$($start.session_id) record exists=$(Test-Path "$($start.transcript_path)")"
            }
        }
    }
}
catch { Note "session note FAILED: $($_ | Out-String)" }

try {
    # (The separate test copy the self-tests run, in "mini_player_rig", does
    # not count as the player being open.)
    $running = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
        Where-Object { $_.CommandLine -match 'mini_player\.ps1' -and $_.CommandLine -notmatch 'mini_player_rig' }
    if (-not $running) {
        # Stays hidden after starting (the player takes this file at its start); a click in the
        # meantime leaves show.signal, which wins.
        if ($Background -and -not (Test-Path (Join-Path $PSScriptRoot 'show.signal'))) { Set-Content -Path (Join-Path $PSScriptRoot 'start_hidden.signal') -Value 'hidden' -Encoding ascii }
        # Started through Windows itself, so the player stays open even when
        # the program that asked for it (VS Code, a hook) goes away.
        $command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$player`""
        # ShowWindow = 0 starts it with its window hidden from the first
        # moment. Without it a black PowerShell window flashed up before the
        # player hid it.
        $hidden = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
        $result = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $command; ProcessStartupInformation = $hidden }
        if ($result.ReturnValue -ne 0) {
            Start-Process powershell -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass',
                '-WindowStyle', 'Hidden', '-File', "`"$player`""
        }
        Note "show=$Show  player was closed, started it (result $($result.ReturnValue))"
    }
    elseif ($Background) { Note 'background: player already open, nothing to do' }
    elseif ($Show) {
        # The player checks for this file once a second.
        Set-Content -Path (Join-Path $PSScriptRoot 'show.signal') -Value 'show' -Encoding ascii
        Note "show=$Show  player already open, asked it to come forward"
    }
    else {
        # A player hidden with its cross comes back for the new session.
        Set-Content -Path (Join-Path $PSScriptRoot 'unhide.signal') -Value 'show' -Encoding ascii
        Note "show=$Show  player already open, nothing to do"
    }
}
catch { Note "FAILED: $($_ | Out-String)" }

# Leave at once. When the caller keeps the input open (the VS Code button
# does), PowerShell would otherwise sit waiting on it after the script ends.
[Environment]::Exit(0)
