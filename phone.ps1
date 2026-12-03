# Phone window for the Windows player (dot-sourced by features.ps1 after
# access.ps1, before lang.ps1; plain ASCII, no BOM). The same two options as the
# browser player's menu: Phone over Wi-Fi and Phone anywhere (mobile data), with
# their QR codes. It talks to mirror_web.js (the browser player's server; it is
# started hidden when it is not running) through its local address and key in
# bridge\mirror_web.json. Every request runs in the background (HttpClient
# tasks checked by a timer), so the window never stops answering.
# $phoneOpen opens it; the top bar has a phone button for it.

Add-Type -AssemblyName System.Net.Http
$script:phone = @{ win = $null; base = ''; token = ''; client = $null; jobs = New-Object System.Collections.ArrayList; lanQr = ''; remQr = ''; lan = $null; rem = $null; busy = $false; startedAt = [datetime]::MinValue; error = '' }
$phoneInstance = Join-Path $dir 'bridge\mirror_web.json'
$phoneServerScript = Join-Path $dir 'mirror_web.js'

# The running server's address and key, or start it (hidden, no window).
$phoneFindServer = {
    try {
        if (Test-Path $phoneInstance) {
            $n = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText($phoneInstance))
            $alive = $false; try { $alive = [bool](Get-Process -Id ([int]$n.pid) -ErrorAction Stop) } catch { }
            if ($alive -and "$($n.url)" -match '^(http://127\.0\.0\.1:\d+)/\?t=([0-9a-f]+)$') {
                if ($script:phone.base -ne $Matches[1]) {
                    $script:phone.base = $Matches[1]; $script:phone.token = $Matches[2]
                    if ($script:phone.client) { $script:phone.client.Dispose() }
                    $c = New-Object System.Net.Http.HttpClient
                    $c.Timeout = [TimeSpan]::FromSeconds(120)   # a cloudflared download can take a while
                    [void]$c.DefaultRequestHeaders.Add('X-Mirror-Key', $script:phone.token)
                    $script:phone.client = $c
                }
                return $true
            }
        }
    } catch { }
    $script:phone.base = ''
    if (((Get-Date) - $script:phone.startedAt).TotalSeconds -lt 15) { return $false }
    $script:phone.startedAt = Get-Date
    try {
        $node = (Get-Command node -ErrorAction Stop).Source
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $node
        $psi.Arguments = "`"$phoneServerScript`" --no-open"
        $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
        [void][System.Diagnostics.Process]::Start($psi)
        & $featNote 'phone: started the phone server (mirror_web.js)'
    } catch { $script:phone.error = 'Node.js was not found, so the phone options cannot start.'; & $featNote "phone: server could not start: $_" }
    return $false
}

# Phone always connects (2026-11-09, user: "continuous sync"): while this player is
# open and Phone over Wi-Fi or Phone anywhere is on, the phone server is kept
# running, so a phone finds the computer also after a restart of it (no clicks).
# Checked every 20 s; $phoneFindServer starts it hidden when it is not running.
# Never in the TEST copy (its server would outlive the tests).
$phoneKeepTimer = New-Object System.Windows.Threading.DispatcherTimer
$phoneKeepTimer.Interval = [TimeSpan]::FromSeconds(20)
$phoneKeepTimer.Add_Tick({
    try {
        if ("$($window.Title)" -match 'TEST') { $phoneKeepTimer.Stop(); return }
        if (-not (Test-Path $featSettingsPath)) { return }
        $cfg = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText($featSettingsPath))
        if ($cfg -and ($cfg['lan'] -eq $true -or $cfg['remote'] -eq $true)) {
            $had = [bool]$script:phone.base
            [void](& $phoneFindServer)
            if (-not $had -and -not $script:phone.base) { & $featNote 'phone: kept the phone server running (Wi-Fi or anywhere is on)' }
        }
    } catch { }
})
$phoneKeepTimer.Start()

# A request in the background; $done gets the parsed answer (or $null) on the window's thread.
$phoneAsk = {
    param([string]$path, $body, [scriptblock]$done, [switch]$Bytes)
    if (-not $script:phone.base) { return }
    $uri = "$($script:phone.base)$path$(if ($path -match '\?') { '&' } else { '?' })t=$($script:phone.token)"
    try {
        if ($Bytes) { $task = $script:phone.client.GetByteArrayAsync($uri) }
        elseif ($null -ne $body) {
            $json = $jsonReader.Serialize($body)
            $content = New-Object System.Net.Http.StringContent($json, [System.Text.Encoding]::UTF8, 'application/json')
            $task = $script:phone.client.PostAsync($uri, $content)
        }
        else { $task = $script:phone.client.GetStringAsync($uri) }
        [void]$script:phone.jobs.Add(@{ task = $task; done = $done; post = ($null -ne $body -and -not $Bytes); bytes = [bool]$Bytes })
    } catch { & $featNote "phone: request $path failed: $_" }
}
$phoneFinishJobs = {
    foreach ($j in @($script:phone.jobs)) {
        if (-not $j.task.IsCompleted) { continue }
        [void]$script:phone.jobs.Remove($j)
        $value = $null
        try {
            if ($j.task.IsFaulted -or $j.task.IsCanceled) { $value = $null }
            elseif ($j.bytes) { $value = $j.task.Result }
            elseif ($j.post) { $value = $jsonReader.DeserializeObject($j.task.Result.Content.ReadAsStringAsync().Result) }
            else { $value = $jsonReader.DeserializeObject($j.task.Result) }
        } catch { $value = $null }
        try { & $j.done $value } catch { & $featNote "phone: answer handling failed: $_" }
    }
}

$phoneXaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Phone" Width="400" Height="700" Topmost="True" Background="#FF252526" WindowStartupLocation="Manual"
        FontFamily="Segoe UI" FontSize="13" ShowInTaskbar="True">
  <ScrollViewer VerticalScrollBarVisibility="Auto">
    <StackPanel Margin="16,12,16,16">
      <TextBlock x:Name="Problem" Foreground="#FFF48771" TextWrapping="Wrap" Margin="0,0,0,8" Visibility="Collapsed"/>

      <TextBlock Text="Phone over Wi-Fi" Foreground="#FFCCCCCC" FontSize="16" FontWeight="SemiBold"/>
      <TextBlock x:Name="LanDesc" Foreground="#FF9A9A9A" TextWrapping="Wrap" Margin="0,4,0,8"
                 Text="Open this player on your phone: scan the QR code with its camera once. The phone must be on the same Wi-Fi as this computer. The link keeps working after the player or the computer restarts, until you press New key."/>
      <Border x:Name="LanQrBox" Background="White" HorizontalAlignment="Left" Padding="0" Visibility="Collapsed" Margin="0,0,0,8">
        <Image x:Name="LanQr" Width="190" Height="190" RenderOptions.BitmapScalingMode="NearestNeighbor"/>
      </Border>
      <DockPanel x:Name="LanLinkRow" Visibility="Collapsed" Margin="0,0,0,8">
        <Button x:Name="LanCopy" DockPanel.Dock="Right" Content="Copy link" Padding="10,3" Margin="6,0,0,0"/>
        <TextBox x:Name="LanLink" IsReadOnly="True" FontFamily="Consolas" FontSize="11.5" Background="#FF1E1E1E" Foreground="#FFCCCCCC" BorderBrush="#FF474747" VerticalContentAlignment="Center"/>
      </DockPanel>
      <TextBlock x:Name="LanState" Foreground="#FFCCCCCC" TextWrapping="Wrap" Margin="0,0,0,8"/>
      <CheckBox x:Name="LanLogin" Content="Start when this computer starts (hidden, no window)" Foreground="#FFCCCCCC" Margin="0,0,0,8"/>
      <WrapPanel>
        <Button x:Name="LanSwitch" Content="Turn on" Padding="14,4" Margin="0,0,6,0"/>
        <Button x:Name="LanKey" Content="New key" Padding="14,4" Visibility="Collapsed"/>
      </WrapPanel>

      <Border Height="1" Background="#FF474747" Margin="0,18,0,14"/>

      <TextBlock Text="Phone anywhere (mobile data)" Foreground="#FFCCCCCC" FontSize="16" FontWeight="SemiBold"/>
      <TextBlock x:Name="RemDesc" Foreground="#FF9A9A9A" TextWrapping="Wrap" Margin="0,4,0,8"
                 Text="Use this player on your phone from anywhere: mobile data or any Wi-Fi. A secure https address is made through Cloudflare, with a long secret key in it; only someone with the link or QR code can open it."/>
      <Border x:Name="RemQrBox" Background="White" HorizontalAlignment="Left" Visibility="Collapsed" Margin="0,0,0,8">
        <Image x:Name="RemQr" Width="190" Height="190" RenderOptions.BitmapScalingMode="NearestNeighbor"/>
      </Border>
      <DockPanel x:Name="RemLinkRow" Visibility="Collapsed" Margin="0,0,0,8">
        <Button x:Name="RemCopy" DockPanel.Dock="Right" Content="Copy link" Padding="10,3" Margin="6,0,0,0"/>
        <TextBox x:Name="RemLink" IsReadOnly="True" FontFamily="Consolas" FontSize="11.5" Background="#FF1E1E1E" Foreground="#FFCCCCCC" BorderBrush="#FF474747" VerticalContentAlignment="Center"/>
      </DockPanel>
      <TextBlock x:Name="RemState" Foreground="#FFCCCCCC" TextWrapping="Wrap" Margin="0,0,0,8"/>
      <CheckBox x:Name="RemKeep" Content="Keep it on (also after the player restarts)" Foreground="#FFCCCCCC" Margin="0,0,0,4"/>
      <CheckBox x:Name="RemLogin" Content="Start when this computer starts (hidden, no window)" Foreground="#FFCCCCCC" Margin="0,0,0,8"/>
      <WrapPanel>
        <Button x:Name="RemSwitch" Content="Turn on" Padding="14,4" Margin="0,0,6,0"/>
        <Button x:Name="RemKey" Content="New key" Padding="14,4" Visibility="Collapsed"/>
      </WrapPanel>
    </StackPanel>
  </ScrollViewer>
</Window>
'@

$phoneImage = {
    param([byte[]]$bytes)
    $bmp = New-Object System.Windows.Media.Imaging.BitmapImage
    $ms = New-Object System.IO.MemoryStream(, $bytes)
    $bmp.BeginInit(); $bmp.CacheOption = 'OnLoad'; $bmp.StreamSource = $ms; $bmp.EndInit(); $bmp.Freeze()
    $ms.Dispose()
    $bmp
}

# Plain words, the same as the browser player's.
$phoneLanWords = {
    param($r)
    $lines = @()
    $fw = @{ checking = "Checking Windows' firewall..."; allowed = "Windows' firewall lets the phone in on this network."; off = "Windows' firewall is off for this network."
        ask = 'Windows may ask now whether Node.js may use the network: tick this network type and press Allow.'
        blocked = "Windows' firewall blocks Node.js on this network, so the phone cannot connect. To fix it: Start > `"Allow an app through Windows Firewall`" > Change settings > tick Node.js (node.exe) for this network type." }
    if ($r.firewall -and $fw["$($r.firewall.verdict)"]) { $lines += $fw["$($r.firewall.verdict)"] + $(if ($r.firewall.category) { "`nNetwork type: $($r.firewall.category)" } else { '' }) }
    $phones = @($r.phones)
    $lines += $(if ($phones.Count) { "Phone connected: $($phones -join ', ')" } else { 'No phone has connected yet.' })
    $lines += 'Stays on, also after the player or the computer restarts, until you turn it off. A phone that scanned once needs no new scan.'
    $lines -join "`n`n"
}
$phoneRemWords = {
    param($r)
    $lines = @()
    if ("$($r.state)" -eq 'reconnecting') { $lines += 'The connection dropped; connecting again...' }
    elseif (-not $r.url) { $lines += $(if ($r.downloading) { 'Downloading cloudflared...' } else { 'Connecting to Cloudflare...' }) }
    elseif ("$($r.reach)" -eq 'no') { $lines += "The address does not answer from the internet yet. Check this computer's internet connection." }
    elseif ("$($r.reach)" -ne 'yes') { $lines += 'Checking that the address works from the internet...' }
    else { $lines += 'Works from the internet.' + $(if ($r.fixed) { '' } else { ' The address changes when the player restarts. The Mirror for Claude app finds the new one by itself through Wi-Fi at home.' }) }
    if ($r.error) { $lines += "$($r.error)" }
    $phones = @($r.phones)
    $lines += $(if ($phones.Count) { "Phone connected: $($phones -join ', ')" } else { 'No phone has connected yet.' })
    if ($r.blocked) { $lines += "Blocked after wrong keys: $($r.blocked)" }
    $lines -join "`n`n"
}

$phoneMainBtn = { param($b, [bool]$main, [bool]$danger) $b.Background = & $featBrush $(if ($danger) { '#FF5A1D1D' } elseif ($main) { '#FF0E639C' } else { '#FF3C3C3C' }); $b.Foreground = & $featBrush '#FFFFFFFF'; $b.BorderBrush = & $featBrush '#FF5A5A5A' }

$phoneDraw = {
    $ui2 = $script:phone.ui
    $prob = $script:phone.error
    if (-not $script:phone.base -and -not $prob) { $prob = 'Starting the phone server...' }
    $ui2.Problem.Text = $prob; $ui2.Problem.Visibility = $(if ($prob) { 'Visible' } else { 'Collapsed' })
    $busy = $script:phone.busy
    $l = $script:phone.lan
    if ($l) {
        $on = [bool]$l.on
        $ui2.LanSwitch.Content = $(if ($on) { 'Turn off' } else { 'Turn on' }); & $phoneMainBtn $ui2.LanSwitch (-not $on) $on
        $ui2.LanKey.Visibility = $(if ($on) { 'Visible' } else { 'Collapsed' }); & $phoneMainBtn $ui2.LanKey $false $false
        $url = $(if ($on -and @($l.urls).Count) { "$(@($l.urls)[0])" } else { '' })
        $ui2.LanLinkRow.Visibility = $(if ($url) { 'Visible' } else { 'Collapsed' }); if ($ui2.LanLink.Text -ne $url) { $ui2.LanLink.Text = $url }
        $ui2.LanState.Text = $(if ($on) { & $phoneLanWords $l } else { '' })
        $ui2.LanLogin.IsChecked = [bool]$l.atLogin
        if (-not $url) { $ui2.LanQrBox.Visibility = 'Collapsed'; $ui2.LanQr.Source = $null; $script:phone.lanQr = '' }
        elseif ($script:phone.lanQr -ne $url) {
            $script:phone.lanQr = $url
            & $phoneAsk '/qr.png?for=lan&scale=5' $null { param($bytes) if ($bytes) { $script:phone.ui.LanQr.Source = & $phoneImage $bytes; $script:phone.ui.LanQrBox.Visibility = 'Visible' } } -Bytes
        }
    }
    $r = $script:phone.rem
    if ($r) {
        $on = [bool]$r.on
        $ui2.RemSwitch.Content = $(if ($r.downloading) { 'Downloading...' } elseif ($on) { 'Turn off' } else { 'Turn on' }); & $phoneMainBtn $ui2.RemSwitch (-not $on) $on
        $ui2.RemKey.Visibility = $(if ($on) { 'Visible' } else { 'Collapsed' }); & $phoneMainBtn $ui2.RemKey $false $false
        $ready = $on -and $r.url -and "$($r.reach)" -eq 'yes'
        $url = $(if ($ready) { "$($r.url)" } else { '' })
        $ui2.RemLinkRow.Visibility = $(if ($url) { 'Visible' } else { 'Collapsed' }); if ($ui2.RemLink.Text -ne $url) { $ui2.RemLink.Text = $url }
        $ui2.RemState.Text = $(if ($on -or $r.downloading) { & $phoneRemWords $r } elseif (-not $r.installed) { "This needs cloudflared, a free program from Cloudflare (about 40 MB). It is downloaded once from Cloudflare's GitHub page when you turn this on." } else { '' })
        $ui2.RemKeep.IsChecked = [bool]$r.keep; $ui2.RemLogin.IsChecked = [bool]$r.atLogin
        if (-not $url) { $ui2.RemQrBox.Visibility = 'Collapsed'; $ui2.RemQr.Source = $null; $script:phone.remQr = '' }
        elseif ($script:phone.remQr -ne $url) {
            $script:phone.remQr = $url
            & $phoneAsk '/qr.png?for=remote&scale=5' $null { param($bytes) if ($bytes) { $script:phone.ui.RemQr.Source = & $phoneImage $bytes; $script:phone.ui.RemQrBox.Visibility = 'Visible' } } -Bytes
        }
        $ui2.RemSwitch.IsEnabled = -not $busy -and -not $r.downloading
    }
    foreach ($n in @('LanSwitch', 'LanKey', 'LanLogin', 'RemKey', 'RemKeep', 'RemLogin')) { $ui2[$n].IsEnabled = -not $busy -and [bool]$script:phone.base }
}

$phoneRefresh = {
    if (-not (& $phoneFindServer)) { & $phoneDraw; return }
    $script:phone.error = ''
    & $phoneAsk '/lan' $null { param($v) if ($v) { $script:phone.lan = $v; & $phoneDraw } }
    & $phoneAsk '/remote' $null { param($v) if ($v) { $script:phone.rem = $v; & $phoneDraw } }
}

# A change: buttons wait until the answer, then the window shows the new state.
$phoneChange = {
    param([string]$path, $body, [string]$okWords)
    $script:phone.busy = $true; $script:phone.okWords = $okWords; & $phoneDraw
    & $phoneAsk $path $body $phoneChanged
}
$phoneChanged = {
    param($v)
    $script:phone.busy = $false
    if ($v -and "$($v.need)" -eq 'download') {
        $a = [System.Windows.MessageBox]::Show($script:phone.win, (Tr 'cloudflared is not installed. Download it now from Cloudflare (about 40 MB)?'), 'Phone anywhere', 'YesNo', 'Question')
        if ("$a" -eq 'Yes') { & $phoneChange '/remote' @{ on = $true; download = $true } 'anywhere on (downloaded cloudflared)'; return }
    }
    elseif (-not $v -or -not $v.ok) { $script:phone.error = $(if ($v -and $v.error) { "$($v.error)" } else { 'Could not change it.' }) }
    else { & $featNote "phone: $($script:phone.okWords)" }
    & $phoneRefresh
}

# The window (made once; also while the player is idle after its start, so the first press
# only shows it).
$phoneBuild = {
    if (-not $script:phone.win) {
        $w = [Windows.Markup.XamlReader]::Parse($phoneXaml)
        $u = @{}
        foreach ($n in @('Problem', 'LanQrBox', 'LanQr', 'LanLinkRow', 'LanLink', 'LanCopy', 'LanState', 'LanLogin', 'LanSwitch', 'LanKey', 'RemQrBox', 'RemQr', 'RemLinkRow', 'RemLink', 'RemCopy', 'RemState', 'RemKeep', 'RemLogin', 'RemSwitch', 'RemKey')) { $u[$n] = $w.FindName($n) }
        foreach ($n in @('LanCopy', 'RemCopy')) { & $phoneMainBtn $u[$n] $false $false }
        $script:phone.win = $w; $script:phone.ui = $u
        $u.LanSwitch.Add_Click({ $on = $script:phone.lan -and $script:phone.lan.on; & $phoneChange '/lan' @{ on = (-not $on) } $(if ($on) { 'Wi-Fi off' } else { 'Wi-Fi on' }) })
        $u.RemSwitch.Add_Click({ $on = $script:phone.rem -and $script:phone.rem.on; & $phoneChange '/remote' @{ on = (-not $on) } $(if ($on) { 'anywhere off' } else { 'anywhere on' }) })
        $u.LanKey.Add_Click({ if ([System.Windows.MessageBox]::Show($script:phone.win, (Tr 'Make a new key? Links and QR codes shown before stop working, and every phone must scan again.'), 'Phone over Wi-Fi', 'YesNo', 'Question') -eq 'Yes') { & $phoneChange '/lan' @{ newKey = $true } 'Wi-Fi new key' } })
        $u.RemKey.Add_Click({ if ([System.Windows.MessageBox]::Show($script:phone.win, (Tr 'Make a new key? Links and QR codes shown before stop working, and every phone must scan again.'), 'Phone anywhere', 'YesNo', 'Question') -eq 'Yes') { & $phoneChange '/remote' @{ newKey = $true } 'anywhere new key' } })
        $u.LanLogin.Add_Click({ & $phoneChange '/lan' @{ atLogin = [bool]$script:phone.ui.LanLogin.IsChecked } 'Wi-Fi start with the computer changed' })
        $u.RemLogin.Add_Click({ & $phoneChange '/remote' @{ atLogin = [bool]$script:phone.ui.RemLogin.IsChecked } 'anywhere start with the computer changed' })
        $u.RemKeep.Add_Click({ & $phoneChange '/remote' @{ keep = [bool]$script:phone.ui.RemKeep.IsChecked } 'anywhere keep on changed' })
        $u.LanCopy.Add_Click({ try { [System.Windows.Clipboard]::SetText($script:phone.ui.LanLink.Text); $script:phone.ui.LanCopy.Content = 'Copied' } catch { } })
        $u.RemCopy.Add_Click({ try { [System.Windows.Clipboard]::SetText($script:phone.ui.RemLink.Text); $script:phone.ui.RemCopy.Content = 'Copied' } catch { } })
        $w.Add_Closing({ param($s, $e) $e.Cancel = $true; $s.Hide(); $script:phone.timer.Stop() })
        $w.Add_KeyDown({ param($s, $e) if ($e.Key -eq 'Escape') { $s.Hide(); $script:phone.timer.Stop() } })
        # Answers are taken every 100 ms; the state is asked every 1.5 s while open
        # (this also keeps the phone server running while the window is open).
        $t = New-Object System.Windows.Threading.DispatcherTimer
        $t.Interval = [TimeSpan]::FromMilliseconds(100)
        $script:phone.tick = 0
        $t.Add_Tick({
            try {
                & $phoneFinishJobs
                $script:phone.tick++
                if ($script:phone.tick % 15 -eq 0 -and -not $script:phone.jobs.Count) { & $phoneRefresh }
            } catch { & $featNote "phone: $_" }
        })
        $script:phone.timer = $t
    }
}
$phoneOpen = {
    & $phoneBuild
    $w = $script:phone.win
    if ($w.IsVisible) { $w.Hide(); $script:phone.timer.Stop(); return }
    $script:phone.ui.LanCopy.Content = 'Copy link'; $script:phone.ui.RemCopy.Content = 'Copy link'
    $w.Left = [Math]::Max(0, $window.Left - $w.Width - 8); $w.Top = [Math]::Max(0, $window.Top + $window.ActualHeight - $w.Height)
    $w.Show(); [void]$w.Activate()
    if ($featThemes["$($script:featCfg.theme)"]) { & $featPaint $w $featThemes["$($script:featCfg.theme)"] }
    $script:phone.error = ''
    # Shown at once; asked for its state right after it is drawn.
    if ($featAfterShow) { & $featAfterShow { & $phoneRefresh } $null } else { & $phoneRefresh }
    $script:phone.timer.Start()
}
if ($null -ne $script:featWarm) { [void]$script:featWarm.Add({ & $phoneBuild }) }

try {
    $phoneBtn = & $featIconButton ([char]::ConvertFromUtf32(0x1F4F1)) 'Phone: open this player on your phone (Wi-Fi or anywhere)' { & $phoneOpen }
    $phoneBar = $ui.CloseButton.Parent
    $phoneBar.Children.Insert($phoneBar.Children.IndexOf($ui.CloseButton), $phoneBtn)
} catch { & $featNote "phone button: $_" }
