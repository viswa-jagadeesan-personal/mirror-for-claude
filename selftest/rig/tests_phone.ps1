# Tests of the Windows player's Phone window (phone.ps1) on the TEST copy of
# the player, against a real phone server (mirror_web.js) with a test bridge:
# the home network is 127.0.0.2 and "the internet" is the stand-in cloudflared
# (selftest\tunnel_standin.js), so nothing leaves this computer. "Start with the
# computer" writes only the TEST Run value (MIRROR_AUTOSTART_NAME), removed at the end.
#   -Shots <folder>   also save pictures of the window
param([switch]$ShowPass, [string]$Shots = '')
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
$errBefore = if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 }
$featLog = Join-Path $script:rigHome 'features.log'
$featBefore = if (Test-Path $featLog) { (Get-Item $featLog).Length } else { 0 }
if ($Shots) { New-Item -ItemType Directory -Force $Shots | Out-Null }

$work = Join-Path $env:TEMP "phone_rig_$PID"
New-Item -ItemType Directory -Force (Join-Path $work 'projects\C--demo') | Out-Null
[System.IO.File]::WriteAllText((Join-Path $work 'projects\C--demo\one.jsonl'), '{"type":"user","timestamp":"' + (Get-Date).ToUniversalTime().ToString('o') + '","cwd":"C:\\demo","message":{"role":"user","content":"Hello phone"}}' + "`n")
$settingsFile = Join-Path $work 'settings.json'
[System.IO.File]::WriteAllText($settingsFile, '{}')
$bridge = Join-Path $script:rigHome 'bridge'
Remove-Item (Join-Path $bridge 'mirror_web.json'), (Join-Path $bridge 'lan.json'), (Join-Path $bridge 'remote.json') -ErrorAction SilentlyContinue
$autoName = 'MirrorForClaudeRemoteTEST'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
function RunValue { try { (Get-ItemProperty -Path $runKey -Name $autoName -ErrorAction Stop).$autoName } catch { $null } }

function FreePort { $l = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0); $l.Start(); $p = $l.LocalEndpoint.Port; $l.Stop(); $p }
$door = FreePort
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = (Get-Command node).Source
$psi.Arguments = "`"$repo\mirror_web.js`" --no-open --stay --bridge `"$bridge`" --projects `"$work\projects`""
$psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
foreach ($kv in @{ MINI_PLAYER_NO_LIMITS = '1'; MINI_PLAYER_SETTINGS = $settingsFile; MIRROR_LAN_ADDRESSES = '127.0.0.2'; MIRROR_CLOUDFLARED = "$repo\selftest\tunnel_standin.js"
        STANDIN_PROXY_PORT = "$door"; MIRROR_REMOTE_REACH_BASE = "http://127.0.0.1:$door"; MIRROR_REMOTE_REACH_MS = '250'; MIRROR_TUNNEL_RETRY_MS = '300'
        MIRROR_AUTOSTART_NAME = $autoName; MIRROR_TOOLS_DIR = "$work\tools"; MIRROR_DOWNLOADS = "$work\dl"; MIRROR_SEARCH_INDEX = "$work\index" }.GetEnumerator()) { $psi.EnvironmentVariables[$kv.Key] = $kv.Value }
$server = [System.Diagnostics.Process]::Start($psi)
$inst = $null
for ($i = 0; $i -lt 100 -and -not $inst; $i++) { Start-Sleep -Milliseconds 100; try { $inst = Get-Content (Join-Path $bridge 'mirror_web.json') -Raw -ErrorAction Stop | ConvertFrom-Json } catch { } }
Check 'phone: the test phone server started' ([bool]$inst) ''
$base = ''; $key = ''
if ($inst -and "$($inst.url)" -match '^(http://127\.0\.0\.1:\d+)/\?t=(\w+)$') { $base = $Matches[1]; $key = $Matches[2] }
function Srv($path) { try { Invoke-RestMethod -Uri "$base$path$(if ($path -match '\?') { '&' } else { '?' })t=$key" -TimeoutSec 5 } catch { $null } }

function Click($name) { Rig "`$b = `$script:phone.ui.$name; if (`$b -is [System.Windows.Controls.CheckBox]) { `$b.IsChecked = -not `$b.IsChecked }; `$b.RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Primitives.ButtonBase]::ClickEvent))); 'ok'" | Out-Null }
function UiState { RigJson '$u = $script:phone.ui; [pscustomobject]@{ vis = [bool]$script:phone.win.IsVisible; busy = [bool]$script:phone.busy; problem = "$($u.Problem.Text)"; lanSwitch = "$($u.LanSwitch.Content)"; lanKey = "$($u.LanKey.Visibility)"; lanLink = "$($u.LanLink.Text)"; lanQr = "$($u.LanQrBox.Visibility)"; lanQrW = $(if ($u.LanQr.Source) { $u.LanQr.Source.PixelWidth } else { 0 }); lanState = "$($u.LanState.Text)"; lanLogin = [bool]$u.LanLogin.IsChecked; remSwitch = "$($u.RemSwitch.Content)"; remLink = "$($u.RemLink.Text)"; remQr = "$($u.RemQrBox.Visibility)"; remQrW = $(if ($u.RemQr.Source) { $u.RemQr.Source.PixelWidth } else { 0 }); remState = "$($u.RemState.Text)"; remKeep = [bool]$u.RemKeep.IsChecked; remKey = "$($u.RemKey.Visibility)"; enabled = [bool]$u.LanSwitch.IsEnabled } | ConvertTo-Json -Compress' }
function WaitUi([scriptblock]$ok, [int]$ms = 8000) { $t0 = Get-Date; do { $s = UiState; if (& $ok $s) { return $s }; Start-Sleep -Milliseconds 150 } while (((Get-Date) - $t0).TotalMilliseconds -lt $ms); $s }
function Shot($name) { if ($Shots) { Start-Sleep -Milliseconds 300; Rig "`$w = `$script:phone.win; `$w.UpdateLayout(); `$r = New-Object System.Windows.Media.Imaging.RenderTargetBitmap ([int]`$w.ActualWidth), ([int]`$w.ActualHeight), 96, 96, 'Pbgra32'; `$bg = New-Object System.Windows.Shapes.Rectangle; `$bg.Width = `$w.ActualWidth; `$bg.Height = `$w.ActualHeight; `$bg.Fill = `$w.Background; `$bg.Measure((New-Object System.Windows.Size `$w.ActualWidth, `$w.ActualHeight)); `$bg.Arrange((New-Object System.Windows.Rect 0, 0, `$w.ActualWidth, `$w.ActualHeight)); `$r.Render(`$bg); `$r.Render(`$w.Content); `$e = New-Object System.Windows.Media.Imaging.PngBitmapEncoder; `$e.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create(`$r)); `$f = [System.IO.File]::Create('$(Join-Path $Shots "$name.png")'); `$e.Save(`$f); `$f.Close(); 'ok'" | Out-Null } }

try {
    # ---------------------------------------------------------------- the button and the window
    $btn = RigJson '$b = @($ui.CloseButton.Parent.Children | Where-Object { "$($_.ToolTip)" -match "^Phone:" }); [pscustomobject]@{ n = $b.Count; glyph = $(if ($b.Count) { [int][char]"$($b[0].Content)"[0] } else { 0 }) } | ConvertTo-Json -Compress'
    Check 'phone: one phone button in the top bar' ($btn.n -eq 1) "$($btn.n)"
    Rig '& $phoneOpen; "ok"' | Out-Null
    $s = WaitUi { param($s) $s.lanSwitch -eq 'Turn on' -and $s.remSwitch -eq 'Turn on' }
    Check 'phone: the window opens and shows both options, both off' ($s.vis -and $s.lanSwitch -eq 'Turn on' -and $s.remSwitch -eq 'Turn on') ($s | ConvertTo-Json -Compress)
    Check 'phone: no problem line when the server runs' ($s.problem -eq '') $s.problem
    Check 'phone: no QR or New key while off' ($s.lanQr -eq 'Collapsed' -and $s.lanKey -eq 'Collapsed' -and $s.remQr -eq 'Collapsed') ''
    Shot 'phone_1_off'

    # ---------------------------------------------------------------- Wi-Fi on
    $t0 = Get-Date
    Click 'LanSwitch'
    $s = WaitUi { param($s) $s.lanSwitch -eq 'Turn off' -and $s.lanQr -eq 'Visible' -and -not $s.busy }
    $ms = [int]((Get-Date) - $t0).TotalMilliseconds
    Check 'phone: Turn on switches Phone over Wi-Fi on' ($s.lanSwitch -eq 'Turn off') $s.lanSwitch
    Check "phone: the address shows (home network, 48-letter key) [$ms ms to QR]" ($s.lanLink -match '^http://127\.0\.0\.2:\d+/\?t=[0-9a-f]{48}$') $s.lanLink
    $srvLan = Srv '/lan'
    Check 'phone: it is the server''s own address' ($srvLan.on -and $srvLan.urls[0] -eq $s.lanLink) "$($srvLan.urls[0])"
    Check 'phone: the QR picture shows' ($s.lanQr -eq 'Visible' -and $s.lanQrW -gt 100) "$($s.lanQr) $($s.lanQrW)"
    Check 'phone: New key button shows while on' ($s.lanKey -eq 'Visible') $s.lanKey
    Check 'phone: plain words: stays on, scan once' ($s.lanState -match 'Stays on' -and $s.lanState -match 'No phone has connected yet') $s.lanState
    Check 'phone: turning it on is remembered (settings lan = true)' ((Get-Content $settingsFile -Raw | ConvertFrom-Json).lan -eq $true) (Get-Content $settingsFile -Raw)
    Check 'phone: the window never stopped answering (buttons back)' (-not $s.busy -and $s.enabled) ''
    # A phone connects: the window lists it within a few seconds.
    $lanKey = ([uri]$s.lanLink).Query -replace '^\?t=', ''
    $lanUri = [uri]$s.lanLink
    try { Invoke-RestMethod -Uri "http://127.0.0.2:$($lanUri.Port)/state?t=$lanKey" -TimeoutSec 5 | Out-Null } catch { }
    $s = WaitUi { param($s) $s.lanState -match 'Phone connected: 127\.0\.0\.1' }
    Check 'phone: a connected phone is listed' ($s.lanState -match 'Phone connected: 127\.0\.0\.1') $s.lanState
    Shot 'phone_2_wifi_on'

    # ---------------------------------------------------------------- New key (MessageBox skipped: asked through the same change path)
    Rig '& $phoneChange "/lan" @{ newKey = $true } "test new key"; "ok"' | Out-Null
    $s = WaitUi { param($s) $s.lanLink -and $s.lanLink -notmatch $lanKey -and $s.lanQr -eq 'Visible' -and -not $s.busy }
    Check 'phone: New key gives a new link and QR in the window' ($s.lanLink -notmatch $lanKey -and $s.lanLink -match '[0-9a-f]{48}$') $s.lanLink
    $old = $null; try { Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.2:$($lanUri.Port)/state?t=$lanKey" -TimeoutSec 5 | Out-Null; $old = 200 } catch { $old = [int]$_.Exception.Response.StatusCode }
    Check 'phone: the old key is refused after New key' ($old -eq 403) "$old"

    # ---------------------------------------------------------------- start with the computer (TEST Run value only)
    $before = RunValue
    Click 'LanLogin'
    $s = WaitUi { param($s) $s.lanLogin -and -not $s.busy }
    $v = RunValue
    Check 'phone: Start with the computer writes the (test) Run value' ($null -eq $before -and $v -match 'wscript' -and $v -match "$autoName\.vbs") "$v"
    $vbs = Get-Content (Join-Path $bridge "$autoName.vbs") -Raw -ErrorAction SilentlyContinue
    Check 'phone: the hidden start no longer forces Phone anywhere on (no --remote)' ($vbs -match '--no-open --stay' -and $vbs -notmatch '--remote') "$vbs"
    Click 'LanLogin'
    $s = WaitUi { param($s) -not $s.lanLogin -and -not $s.busy }
    Check 'phone: unticking removes the Run value again' ($null -eq (RunValue)) "$(RunValue)"

    # ---------------------------------------------------------------- Phone anywhere (stand-in tunnel)
    $t0 = Get-Date
    Click 'RemSwitch'
    $s = WaitUi { param($s) $s.remQr -eq 'Visible' -and -not $s.busy } 20000
    $ms = [int]((Get-Date) - $t0).TotalMilliseconds
    Check "phone: Phone anywhere turns on and shows its https address and QR [$ms ms]" ($s.remSwitch -eq 'Turn off' -and $s.remLink -match '^https://[0-9a-f]{8}-test-words\.trycloudflare\.com/\?t=[0-9a-f]{64}$' -and $s.remQr -eq 'Visible') ($s | ConvertTo-Json -Compress)
    Check 'phone: plain words: works from the internet' ($s.remState -match 'Works from the internet') $s.remState
    $links = Srv '/links'
    Check 'phone: the app gets both addresses, Wi-Fi first' (@($links.links).Count -eq 2 -and $links.links[0] -match '^http://127\.0\.0\.2' -and $links.links[1] -eq $s.remLink) ($links | ConvertTo-Json -Compress)
    Click 'RemKeep'
    $s = WaitUi { param($s) $s.remKeep -and -not $s.busy }
    Check 'phone: Keep it on is saved' ((Get-Content $settingsFile -Raw | ConvertFrom-Json).remote -eq $true) (Get-Content $settingsFile -Raw)
    Shot 'phone_3_both_on'
    Click 'RemSwitch'
    $s = WaitUi { param($s) $s.remSwitch -eq 'Turn on' -and -not $s.busy }
    Check 'phone: Phone anywhere turns off, its QR goes' ($s.remSwitch -eq 'Turn on' -and $s.remQr -eq 'Collapsed') ($s | ConvertTo-Json -Compress)

    # ---------------------------------------------------------------- server gone: the window says so, then finds it again
    $lanLinkBefore = $s.lanLink
    $server.Kill(); $server.WaitForExit(5000) | Out-Null
    Remove-Item (Join-Path $bridge 'mirror_web.json') -ErrorAction SilentlyContinue
    $s = WaitUi { param($s) $s.problem -ne '' } 6000
    Check 'phone: a stopped server is shown in plain words, nothing frozen' ($s.problem -ne '' -and $s.vis) $s.problem
    $server = [System.Diagnostics.Process]::Start($psi)
    $s = WaitUi { param($s) $s.problem -eq '' -and $s.lanSwitch -eq 'Turn off' -and $s.lanLink } 15000
    Check 'phone: after the server restarts, Wi-Fi is on again with the SAME link (phones need no new scan)' ($s.lanSwitch -eq 'Turn off' -and $s.lanLink -eq $lanLinkBefore) "$($s.lanLink) vs $lanLinkBefore"
    Check 'phone: Phone anywhere turned off stays off after the restart (even though Keep it on was ticked)' ($s.remSwitch -eq 'Turn on' -and -not $s.remKeep) "$($s.remSwitch) keep=$($s.remKeep)"

    # ---------------------------------------------------------------- Wi-Fi off, close
    Click 'LanSwitch'
    $s = WaitUi { param($s) $s.lanSwitch -eq 'Turn on' -and -not $s.busy }
    Check 'phone: Turn off switches Wi-Fi off and clears the QR' ($s.lanSwitch -eq 'Turn on' -and $s.lanQr -eq 'Collapsed' -and $s.lanLink -eq '') ($s | ConvertTo-Json -Compress)
    Check 'phone: off is remembered' ((Get-Content $settingsFile -Raw | ConvertFrom-Json).lan -eq $false) ''
    Rig '& $phoneOpen; "ok"' | Out-Null
    $vis = Rig '"$([bool]$script:phone.win.IsVisible) $($script:phone.timer.IsEnabled)"'
    Check 'phone: the button again hides the window and stops its timer' ("$vis".Trim() -eq 'False False') "$vis"
}
catch { Check 'phone: ran to the end' $false "$_" }
finally {
    try { Rig 'if ($script:phone.win) { $script:phone.win.Hide(); $script:phone.timer.Stop() }; "ok"' | Out-Null } catch { }
    try { if (-not $server.HasExited) { $server.Kill() } } catch { }
    try { Remove-ItemProperty -Path $runKey -Name $autoName -ErrorAction SilentlyContinue } catch { }
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
$errNew = if ((Test-Path $errLog) -and (Get-Item $errLog).Length -gt $errBefore) { (Get-Content $errLog -Raw).Substring($errBefore) } else { '' }
Check 'phone: no new player errors' ($errNew -eq '') $errNew
$featNew = if ((Test-Path $featLog) -and (Get-Item $featLog).Length -gt $featBefore) { (Get-Content $featLog -Raw).Substring($featBefore) } else { '' }
Check 'phone: no failures in features.log' ($featNew -notmatch 'phone.*(failed|error)|phone\.ps1') $featNew
Summary 'phone window'
