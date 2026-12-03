# Many chats at once, phase tags and the tiny closed bar.
#
# features.ps1 dot-sources this file, so it can use the player's names
# ($window, $ui, $dir, $live, $switchRecord, $projectsRoot, $jsonReader) and
# the helpers of features.ps1 ($featNote, $featBrush, $featText, $featCfg ...).
#
#   Chat list    every recent Claude chat with a dot or spinner and a tag
#                (Approval, Processing, Compacting, Done, Waiting, Idle),
#                most urgent first. Click a chat to follow it in the player;
#                its >_ button brings that chat's VS Code or terminal window
#                forward. The list comes from sessions_scan.js (plain Node),
#                which writes bridge\sessions.json.
#   Phase tag    the coloured label in the top bar for the chat in view.
#   Tiny bar     the "-" button in the top bar shrinks the player to a small
#                black bar with one signal: green dot (your turn), orange
#                spinner (working), amber "!" (Claude needs you, the bar grows
#                with the reason) or green tick (done). Hover opens the player
#                while the mouse is over it; a click opens it for good.
# Keep this file plain ASCII with no BOM (Windows PowerShell reads it as ANSI).

$chatsFile = Join-Path $dir 'bridge\sessions.json'
$chatsBeat = Join-Path $dir 'bridge\sessions_alive.txt'
$chatsScript = Join-Path $dir 'sessions_scan.js'
$script:chatsList = @()
$script:chatsRaw = ''
$script:chatsStamp = [datetime]::MinValue
$script:chatsOpen = $false          # the full list (all chats) is open
$script:chatsLastStart = [datetime]::MinValue
$script:chatsStates = @{}        # chat id -> its last state (an alert when one turns Failed)

# colours for each state: tag text, tag back, signal
$chatsLook = @{
    approval   = @{ fg = '#FFF2C14E'; bg = '#33F2C14E'; sig = '#FFF2C14E' }
    failed     = @{ fg = '#FFF48771'; bg = '#33F14C4C'; sig = '#FFF14C4C' }
    working    = @{ fg = '#FFE8957D'; bg = '#33DA7B67'; sig = '#FFDA7B67' }
    compacting = @{ fg = '#FFC9A7E8'; bg = '#33A97BD9'; sig = '#FFA97BD9' }
    done       = @{ fg = '#FF8FD9A8'; bg = '#3374C991'; sig = '#FF74C991' }
    waiting    = @{ fg = '#FF9CC8F0'; bg = '#334FA3E0'; sig = '#FF74C991' }
    idle       = @{ fg = '#FF9A9A9A'; bg = '#22FFFFFF'; sig = '#FF5B5B5B' }
}

# The Failed tag's red reads too light on the light theme: a darker red there.
$featThemes.light['#FFF48771'] = '#FFA1260D'

# ---------------------------------------------------------------- the scanner
$chatsStartScanner = {
    if (-not (Test-Path $chatsScript)) { return }
    $fresh = $false
    try { $fresh = (Test-Path $chatsBeat) -and ((Get-Date) - (Get-Item $chatsBeat).LastWriteTime).TotalSeconds -lt 15 } catch { }
    if ($fresh -or ((Get-Date) - $script:chatsLastStart).TotalSeconds -lt 20) { return }
    $script:chatsLastStart = Get-Date
    try {
        $node = (Get-Command node -ErrorAction Stop).Source
        $psi = New-Object System.Diagnostics.ProcessStartInfo
        $psi.FileName = $node
        $psi.Arguments = "`"$chatsScript`" --bridge `"$(Join-Path $dir 'bridge')`" --projects `"$projectsRoot`""
        $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
        [void][System.Diagnostics.Process]::Start($psi)
        & $featNote 'chat list: scanner started'
        # Fixes itself quietly, with one line saying so (Phase 4); not at the first start.
        $script:chatsStarts = 1 + [int]$script:chatsStarts
        if ($script:chatsStarts -gt 1) { & $say 'Chat list started again (its helper had stopped).' }
    }
    catch { & $featNote "chat list: the scanner could not start (is Node installed?): $_" }
}

$chatsRead = {
    if (-not (Test-Path $chatsFile)) { return $false }
    $stamp = [System.IO.File]::GetLastWriteTimeUtc($chatsFile)
    if ($stamp -eq $script:chatsStamp) { return $false }
    $script:chatsStamp = $stamp
    $raw = ''
    try { $raw = [System.IO.File]::ReadAllText($chatsFile) } catch { return $false }
    if ($raw -eq $script:chatsRaw) { return $false }
    try { $data = $jsonReader.DeserializeObject($raw) } catch { return $false }
    $script:chatsRaw = $raw
    $script:chatsList = @($data.chats)
    return $true
}

# ---------------------------------------------------------------- jump to a chat's window
# The window a chat runs in: its project's VS Code window, else a terminal
# whose title shows the folder or "claude", else any VS Code window.
if (-not ('MiniPlayerChats.Windows' -as [type])) {
    Add-TypeCached chats @'
using System;
using System.Text;
using System.Runtime.InteropServices;
namespace MiniPlayerChats {
    public static class Windows {
        delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr lParam);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
        static readonly System.Text.RegularExpressions.Regex PlayerTitle = new System.Text.RegularExpressions.Regex(
            "^(\\(!\\) |\\u273B )?(Mirror for Claude|Claude Mini Player)( TEST)?( \\(bar\\)| settings)?$");
        // First visible window (not one of this program's own) whose title
        // has both pieces of text, ignoring case.
        public static IntPtr Find(string a, string b) {
            IntPtr found = IntPtr.Zero;
            uint me = (uint)System.Diagnostics.Process.GetCurrentProcess().Id;
            EnumWindows(delegate(IntPtr h, IntPtr l) {
                if (!IsWindowVisible(h)) return true;
                uint owner; GetWindowThreadProcessId(h, out owner);
                if (owner == me) return true;
                StringBuilder t = new StringBuilder(512); GetWindowText(h, t, 512);
                string s = t.ToString();
                // Another copy of the player (its exact window titles, also the browser
                // player's "(!) " / star forms). Not "Mirror for Claude notes - ... - Visual
                // Studio Code": an editor tab may start with the product's name (2026-11-09).
                if (s.Length == 0 || PlayerTitle.IsMatch(s)) return true;
                if (s.IndexOf(a, StringComparison.OrdinalIgnoreCase) >= 0 && (b.Length == 0 || s.IndexOf(b, StringComparison.OrdinalIgnoreCase) >= 0)) { found = h; return false; }
                return true;
            }, IntPtr.Zero);
            return found;
        }
        public static string Title(IntPtr h) { StringBuilder t = new StringBuilder(512); GetWindowText(h, t, 512); return t.ToString(); }
        public static int Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return (int)p; }
    }
}
'@
}
$chatsFindWindow = {
    param($chat)
    $cwd = "$($chat.cwd)"
    $leaf = if ($cwd) { Split-Path $cwd -Leaf } else { "$($chat.project)" }
    $isCli = "$($chat.entrypoint)" -match '^(cli|sdk)'
    if (-not $isCli) {
        # A VS Code chat: its folder's VS Code window, else any VS Code window - never a
        # terminal or browser search (a Chrome tab "Claude weekly report" was picked, 2026-11-08).
        if ($leaf) { $h = [MiniPlayerChats.Windows]::Find('Visual Studio Code', $leaf); if ($h -ne [IntPtr]::Zero) { return $h } }
        return [MiniPlayerChats.Windows]::Find('Visual Studio Code', '')
    }
    # A terminal shows the folder or "claude" in its title; web browsers are never taken.
    $browsers = 'chrome', 'msedge', 'firefox', 'brave', 'opera', 'iexplore', 'vivaldi'
    foreach ($t in @($leaf, 'claude')) {
        if (-not $t) { continue }
        $h = [MiniPlayerChats.Windows]::Find($t, '')
        if ($h -eq [IntPtr]::Zero) { continue }
        $prog = ''; try { $prog = (Get-Process -Id ([MiniPlayerChats.Windows]::Pid($h)) -ErrorAction Stop).ProcessName } catch { }
        if ($prog -notin $browsers) { return $h }
    }
    [MiniPlayerChats.Windows]::Find('Visual Studio Code', '')
}
$chatsJump = {
    param($chat)
    $cwd = "$($chat.cwd)"
    $leaf = if ($cwd) { Split-Path $cwd -Leaf } else { "$($chat.project)" }
    $handle = & $chatsFindWindow $chat
    if ($handle -eq [IntPtr]::Zero) {
        $code = Get-Command code.cmd -ErrorAction SilentlyContinue
        if ($code -and $cwd -and (Test-Path $cwd)) { Start-Process -FilePath $code.Source -ArgumentList "`"$cwd`"" -WindowStyle Hidden; & $say "Opening $leaf in VS Code" }
        else { & $say 'That chat window was not found.' }
        return
    }
    if ([MiniPlayer.Native]::IsIconic($handle)) { [void][MiniPlayer.Native]::ShowWindow($handle, 9) }
    [MiniPlayer.Native]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
    $ok = [MiniPlayer.Native]::SetForegroundWindow($handle)
    [MiniPlayer.Native]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
    if (-not $ok) { [void][MiniPlayer.Finder]::ForceFront($handle) }
    & $featNote "chat list: brought forward the window of $leaf"
}

# ---------------------------------------------------------------- sending to a terminal or another editor
# VS Code chats go through the Mirror for Claude add-on (mini_player.ps1). A chat
# running in a terminal (entrypoint "cli"), or in an editor without that
# add-on (JetBrains, Cursor, ...), gets the message pasted into its own
# window: forward, paste, Enter; your clipboard and window are put back.
$chatsSendTargets = @('WindowsTerminal', 'OpenConsole', 'conhost', 'cmd', 'powershell', 'pwsh', 'wezterm-gui', 'alacritty', 'mintty', 'Hyper', 'Tabby', 'WaveTerm', 'Warp',
    'idea64', 'pycharm64', 'webstorm64', 'goland64', 'rider64', 'clion64', 'phpstorm64', 'rubymine64', 'datagrip64', 'studio64', 'Cursor', 'Windsurf', 'Zed', 'Trae', 'Kiro')
$chatsSendRoute = {
    param($chat)
    if (-not $chat) { return 'vscode' }
    $ep = "$($chat.entrypoint)"
    if (-not $ep -or $ep -match 'vscode' -or $ep -match '^sdk') { return 'vscode' }
    'window'
}
$chatsPress = {
    param([IntPtr]$handle, [string]$text)
    $keep = $null
    try { if ([System.Windows.Clipboard]::ContainsText()) { $keep = [System.Windows.Clipboard]::GetText() } } catch { }
    $put = $false
    for ($n = 0; $n -lt 5 -and -not $put; $n++) { try { [System.Windows.Clipboard]::SetText($text); $put = $true } catch { Start-Sleep -Milliseconds 30 } }
    if (-not $put) { return $false }
    $back = [MiniPlayer.Finder]::FrontOther()
    if ([MiniPlayer.Native]::IsIconic($handle)) { [void][MiniPlayer.Native]::ShowWindow($handle, 9) }
    [MiniPlayer.Native]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
    $ok = [MiniPlayer.Native]::SetForegroundWindow($handle)
    [MiniPlayer.Native]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
    if (-not $ok) { $ok = [MiniPlayer.Finder]::ForceFront($handle) }
    Start-Sleep -Milliseconds 120
    if (-not $ok) { return $false }
    # Ctrl+V, then Enter (terminals and editors paste with Ctrl+V).
    [MiniPlayer.Native]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero); [MiniPlayer.Native]::keybd_event(0x56, 0, 0, [UIntPtr]::Zero)
    [MiniPlayer.Native]::keybd_event(0x56, 0, 2, [UIntPtr]::Zero); [MiniPlayer.Native]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 150
    [MiniPlayer.Native]::keybd_event(0x0D, 0, 0, [UIntPtr]::Zero); [MiniPlayer.Native]::keybd_event(0x0D, 0, 2, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 120
    if ($null -ne $keep) { try { [System.Windows.Clipboard]::SetText($keep) } catch { } }
    if ($back -ne [IntPtr]::Zero) { [void][MiniPlayer.Finder]::ForceFront($back) }
    $true
}
$sendElsewhere = {
    param($text)
    $mine = @($script:chatsList | Where-Object { & $chatsIsMine $_ }) | Select-Object -First 1
    if ((& $chatsSendRoute $mine) -ne 'window') { return $false }
    $handle = & $chatsFindWindow $mine
    if ($handle -eq [IntPtr]::Zero -or [MiniPlayerChats.Windows]::Title($handle) -match 'Visual Studio Code') {
        # (Any VS Code window is the last fallback of the finder; a terminal
        # chat must not be typed into VS Code.)
        & $say "The window of this chat ($($mine.project)) was not found. Bring it up and send again."
        return $true
    }
    # Only into a terminal or an editor, never a browser or another app whose
    # title happens to show the folder name.
    $prog = ''
    try { $prog = (Get-Process -Id ([MiniPlayerChats.Windows]::Pid($handle)) -ErrorAction Stop).ProcessName } catch { }
    if ($chatsSendTargets -notcontains $prog) {
        & $say "The chat's window looks like $prog, not a terminal or editor; nothing was typed. Send it there yourself."
        & $featNote "send elsewhere: refused $prog ($([MiniPlayerChats.Windows]::Title($handle)))"
        return $true
    }
    $sent = & $chatsPress $handle $text
    & $featNote "sent to the window of $($mine.project): $sent"
    & $say $(if ($sent) { "Sent to $([MiniPlayerChats.Windows]::Title($handle))" } else { 'Windows did not let the player bring that window forward. Click it once and send again.' })
    $true
}

# ---------------------------------------------------------------- follow a chat
$chatsFollow = {
    param($path)
    if (-not $path) {
        $live.pinned = ''; $live.lastScan = [datetime]::MinValue
        & $say 'Following the newest chat'
    }
    else {
        $live.pinned = "$path"
        if ($live.path -ne "$path") { & $switchRecord "$path" }
        & $say 'Following this chat (click it again to follow the newest)'
    }
    $script:chatsRaw = ''; $script:chatsStamp = [datetime]::MinValue
    & $chatsRender
}

# ---------------------------------------------------------------- drawing pieces
# Claude's own spinner, as in its VS Code panel and the player's working
# line: the same twelve shapes (dot, small cross, asterisk, two stars,
# flower and back), a new one every 120 ms, in Claude's orange. One timer
# turns every spinner on screen and stops when none is left.
$chatsFrames = 0x00B7, 0x2722, 0x002A, 0x2736, 0x273B, 0x273D, 0x273D, 0x273B, 0x2736, 0x002A, 0x2722, 0x00B7 | ForEach-Object { [string][char]$_ }
$script:chatsSpinners = New-Object System.Collections.ArrayList
$script:chatsFrame = 0
$chatsSpinTimer = New-Object System.Windows.Threading.DispatcherTimer
$chatsSpinTimer.Interval = [TimeSpan]::FromMilliseconds(120)
$chatsSpinTimer.Add_Tick({
        $script:chatsFrame++
        $shape = $chatsFrames[$script:chatsFrame % $chatsFrames.Count]
        $shown = 0
        for ($i = $script:chatsSpinners.Count - 1; $i -ge 0; $i--) {
            $s = $script:chatsSpinners[$i]
            # Gone for good (the list was drawn anew): let it go.
            if (-not $s.IsLoaded -and ((Get-Date) - [datetime]$s.Tag).TotalSeconds -gt 2) { $script:chatsSpinners.RemoveAt($i); continue }
            # Only spinners on screen turn (not on a hidden bar or window).
            if ($s.IsVisible) { $s.Text = $shape; $shown++ }
        }
        # Nothing spinning on screen: the timer rests until one shows again.
        if (-not $shown -and ((Get-Date) - $script:chatsSpinStart).TotalSeconds -gt 2) { $chatsSpinTimer.Stop() }
    })
$script:chatsSpinStart = Get-Date
$chatsSpinWake = {
    if ($chatsSpinTimer.IsEnabled) { return }
    foreach ($s in $script:chatsSpinners) { if ($s.IsVisible) { $script:chatsSpinStart = Get-Date; $chatsSpinTimer.Start(); return } }
}
$chatsSpinner = {
    param($color, $size = 10)
    $t = New-Object System.Windows.Controls.TextBlock
    $t.Text = $chatsFrames[$script:chatsFrame % $chatsFrames.Count]
    $t.FontFamily = 'Segoe UI Symbol'; $t.FontSize = $size + 4; $t.Foreground = & $featBrush '#FFDA7B67'
    $t.Width = $size + 6; $t.TextAlignment = 'Center'; $t.Margin = '0,-3,0,0'; $t.Tag = Get-Date
    [void]$script:chatsSpinners.Add($t)
    if (-not $chatsSpinTimer.IsEnabled) { $script:chatsSpinStart = Get-Date; $chatsSpinTimer.Start() }
    $t
}
$chatsSignal = {
    param($state, $size = 9)
    $look = $chatsLook[$state]; if (-not $look) { $look = $chatsLook.idle }
    switch ($state) {
        { $_ -in 'working', 'compacting' } { return (& $chatsSpinner $look.sig ($size + 1)) }
        'approval' {
            $t = & $featText '!' ($size + 3) $look.sig $true
            $t.FontWeight = 'Bold'; $t.Width = $size + 2; $t.TextAlignment = 'Center'; $t.Margin = '0,-3,0,0'
            return $t
        }
        'failed' {
            $t = & $featText ([string][char]0x2715) ($size + 2) $look.sig $true
            $t.FontFamily = 'Segoe UI Symbol'; $t.Width = $size + 2; $t.TextAlignment = 'Center'; $t.Margin = '0,-2,0,0'
            return $t
        }
        'done' {
            $t = & $featText ([string][char]0x2713) ($size + 3) $look.sig $true
            $t.FontFamily = 'Segoe UI Symbol'; $t.Width = $size + 2; $t.TextAlignment = 'Center'; $t.Margin = '0,-3,0,0'
            return $t
        }
        default {
            $e = New-Object System.Windows.Shapes.Ellipse
            $e.Width = $size - 2; $e.Height = $size - 2; $e.Fill = & $featBrush $look.sig; $e.Margin = '1,0,1,0'
            return $e
        }
    }
}
$chatsTag = {
    param($state, $text)
    $look = $chatsLook[$state]; if (-not $look) { $look = $chatsLook.idle }
    $b = New-Object System.Windows.Controls.Border
    $b.CornerRadius = 3; $b.Padding = '5,0,5,1'; $b.Background = & $featBrush $look.bg; $b.VerticalAlignment = 'Center'
    $t = & $featText "$text" 10.5 $look.fg $true
    $t.TextWrapping = 'NoWrap'
    $b.Child = $t
    $b
}

# ---------------------------------------------------------------- the chat list
$chatsBox = New-Object System.Windows.Controls.Border
$chatsBox.Background = & $featBrush '#FF2A2A2B'; $chatsBox.BorderBrush = & $featBrush '#FF3A3A3A'; $chatsBox.BorderThickness = '0,0,0,1'
$chatsBox.Padding = '6,4,6,4'; $chatsBox.Visibility = 'Collapsed'
$chatsStack = New-Object System.Windows.Controls.StackPanel
$chatsScroll = New-Object System.Windows.Controls.ScrollViewer
$chatsScroll.VerticalScrollBarVisibility = 'Auto'; $chatsScroll.HorizontalScrollBarVisibility = 'Disabled'; $chatsScroll.MaxHeight = 150
$chatsScroll.Content = $chatsStack
$chatsBox.Child = $chatsScroll
try {
    # The list sits under the top bar, together with the finished banner.
    $chatsRootGrid = $ui.DoneBanner.Parent
    $chatsHolder = New-Object System.Windows.Controls.StackPanel
    [System.Windows.Controls.Grid]::SetRow($chatsHolder, 2)
    $chatsRootGrid.Children.Remove($ui.DoneBanner)
    [void]$chatsHolder.Children.Add($chatsBox)
    [void]$chatsHolder.Children.Add($ui.DoneBanner)
    [void]$chatsRootGrid.Children.Add($chatsHolder)
}
catch { & $featNote "chat list could not be placed: $_" }

$chatsIsMine = { param($chat) $live.path -and ("$($chat.path)" -eq "$($live.path)") }

$chatsRow = {
    param($chat, $mine)
    $g = New-Object System.Windows.Controls.Grid
    $g.Margin = '0,1,0,1'; $g.Background = & $featBrush $(if ($mine) { '#FF37373D' } else { '#00000000' })
    $g.Cursor = 'Hand'; $g.Tag = "$($chat.path)"
    foreach ($w in @('18', '*', 'Auto', 'Auto', 'Auto')) { $c = New-Object System.Windows.Controls.ColumnDefinition; $c.Width = $w; [void]$g.ColumnDefinitions.Add($c) }
    $sig = & $chatsSignal "$($chat.state)"
    $sig.HorizontalAlignment = 'Center'; $sig.VerticalAlignment = 'Center'
    [System.Windows.Controls.Grid]::SetColumn($sig, 0); [void]$g.Children.Add($sig)
    $words = New-Object System.Windows.Controls.StackPanel
    $words.Margin = '2,2,6,2'
    $title = & $featText "$($chat.title)" 12 '#FFCCCCCC' $mine
    $title.TextWrapping = 'NoWrap'; $title.TextTrimming = 'CharacterEllipsis'; $title.Name = 'LangSkip'
    [void]$words.Children.Add($title)
    $sub = "$($chat.project)"
    if ("$($chat.agent)" -eq 'codex') { $sub += ' (Codex)' }
    if ("$($chat.activity)") { $sub = "$sub  -  $(Tr "$($chat.activity)")" }
    $subText = & $featText $sub 10.5 '#FF8A8A8A'
    $subText.TextWrapping = 'NoWrap'; $subText.TextTrimming = 'CharacterEllipsis'; $subText.Name = 'LangSkip'
    [void]$words.Children.Add($subText)
    [System.Windows.Controls.Grid]::SetColumn($words, 1); [void]$g.Children.Add($words)
    $tag = & $chatsTag "$($chat.state)" "$($chat.tag)"
    if ($mine -and $live.pinned) { $tag.ToolTip = 'Followed by choice. Click the chat again to follow the newest.' }
    [System.Windows.Controls.Grid]::SetColumn($tag, 2); [void]$g.Children.Add($tag)
    $jump = New-Object System.Windows.Controls.Button
    try { $jump.Style = $window.FindResource('IconButton') } catch { }
    $jump.Content = '>_'; $jump.FontFamily = 'Consolas'; $jump.FontSize = 11; $jump.Foreground = & $featBrush '#FFCCCCCC'
    $jump.Margin = '4,0,0,0'; $jump.Padding = '3,0,3,0'; $jump.Tag = $chat
    $jump.ToolTip = Tr "Bring this chat's window to the front ($($chat.project))"
    $jump.Add_Click({ param($s, $e) $e.Handled = $true; try { & $chatsJump $s.Tag } catch { & $featNote "jump: $_" } })
    [System.Windows.Controls.Grid]::SetColumn($jump, 3); [void]$g.Children.Add($jump)
    # Delete this chat for good (2026-11-13): asked first; not while Claude works in it.
    if ("$($chat.state)" -notmatch '^(working|approval|compacting)$' -and -not $chat.sample) {
        $del = New-Object System.Windows.Controls.Button
        try { $del.Style = $window.FindResource('IconButton') } catch { }
        $del.Content = [string][char]0xE74D; $del.FontFamily = 'Segoe MDL2 Assets'; $del.FontSize = 10; $del.Foreground = & $featBrush '#FF9A9A9A'
        $del.Margin = '2,0,0,0'; $del.Padding = '3,0,3,0'; $del.Tag = $chat; $del.Name = 'ChatDelete'
        $del.ToolTip = Tr 'Delete this chat for good'
        $del.Add_Click({ param($s, $e) $e.Handled = $true; try { & $chatsDelete $s.Tag } catch { & $featNote "delete: $_" } })
        [System.Windows.Controls.Grid]::SetColumn($del, 4); [void]$g.Children.Add($del)
    }
    $g.ToolTip = "$($chat.title)`n$($chat.cwd)`n$(Tr "$($chat.tag)"): $(Tr "$($chat.activity)")"
    # Helper agents and background commands still running: counted on the
    # line, named in the tooltip.
    $helpers = @($chat.helpers | Where-Object { $_ })
    if ($helpers.Count) {
        $subText.Text = "$($subText.Text)  -  " + (Tr "$($helpers.Count) helper$(if ($helpers.Count -gt 1) { 's' }) running")
        $g.ToolTip = "$($g.ToolTip)`n" + (($helpers | ForEach-Object { "  -> $(if ($_.kind -eq 'agent') { Tr 'Agent' } else { Tr 'Background' }): $($_.text)" }) -join "`n")
    }
    $g.Add_MouseLeftButtonUp({
            param($s, $e)
            $path = "$($s.Tag)"
            # Codex chats are listed; the window player reads only Claude's records
            # (the browser and terminal players follow Codex chats too).
            if ($path -match '[\/].codex[\/]') { & $say 'A Codex chat: open the browser player (or mirror.js) to follow it.'; return }
            if ($live.pinned -and $live.pinned -eq $path) { & $chatsFollow '' } else { & $chatsFollow $path }
        })
    $g
}

# A row is reused while nothing it shows has changed: building one costs ~30 ms of PowerShell
# work, so opening the list or following a chat rebuilt every row (150-300 ms, 2026-11-13).
$script:chatsRowCache = @{}
$chatsRowCached = {
    param($chat, $mine)
    $helpers = (@($chat.helpers | Where-Object { $_ }) | ForEach-Object { "$($_.kind):$($_.text)" }) -join ';'
    $key = "$($chat.path)|$($chat.title)|$($chat.project)|$($chat.agent)|$($chat.activity)|$($chat.state)|$($chat.tag)|$($chat.cwd)|$([bool]$mine)|$([bool]$live.pinned)|$([bool]$chat.sample)|$($script:featCfg.language)|$helpers"
    $row = $script:chatsRowCache[$key]
    if ($row) {
        if ($row.Parent) { try { $row.Parent.Children.Remove($row) } catch { } }
        # Its spinner was let go by the timer while the list was hidden (2026-11-14: a reused row's spinner stood still): signed up again.
        $stack = New-Object System.Collections.Stack; $stack.Push($row)
        while ($stack.Count) {
            $n = $stack.Pop()
            if ($n -is [System.Windows.Controls.TextBlock] -and $n.Tag -is [datetime] -and "$($n.FontFamily)" -eq 'Segoe UI Symbol') { $n.Tag = Get-Date; if (-not $script:chatsSpinners.Contains($n)) { [void]$script:chatsSpinners.Add($n) }; if (-not $chatsSpinTimer.IsEnabled) { $script:chatsSpinStart = Get-Date; $chatsSpinTimer.Start() } }
            foreach ($c in [System.Windows.LogicalTreeHelper]::GetChildren($n)) { if ($c -is [System.Windows.DependencyObject]) { $stack.Push($c) } }
        }
        return $row
    }
    $row = & $chatsRow $chat $mine
    if ($script:chatsRowCache.Count -gt 200) { $script:chatsRowCache.Clear() }
    $script:chatsRowCache[$key] = $row
    $row
}

$chatsHeader = {
    param($text, $buttons)
    $d = New-Object System.Windows.Controls.DockPanel
    $d.Margin = '2,0,0,2'; $d.LastChildFill = $true
    foreach ($b in $buttons) { [System.Windows.Controls.DockPanel]::SetDock($b, 'Right'); [void]$d.Children.Add($b) }
    $t = & $featText $text 10.5 '#FF8A8A8A' $true
    $t.VerticalAlignment = 'Center'
    [void]$d.Children.Add($t)
    $d
}
$chatsFoldButton = {
    param([bool]$folded)
    $b = New-Object System.Windows.Controls.Border
    $b.Width = 18; $b.Height = 15; $b.CornerRadius = 3; $b.Margin = '2,0,0,0'; $b.Cursor = 'Hand'
    $b.Background = & $featBrush '#00000000'; $b.VerticalAlignment = 'Center'
    $p = New-Object System.Windows.Shapes.Path
    $p.Data = [System.Windows.Media.Geometry]::Parse($(if ($folded) { 'M0,0 L4,4 L8,0' } else { 'M0,4 L4,0 L8,4' }))
    $p.Stroke = & $featBrush '#FF9A9A9A'; $p.StrokeThickness = 1.4
    $p.StrokeStartLineCap = 'Round'; $p.StrokeEndLineCap = 'Round'; $p.StrokeLineJoin = 'Round'
    $p.HorizontalAlignment = 'Center'; $p.VerticalAlignment = 'Center'
    $b.Child = $p
    $b.ToolTip = if ($folded) { 'Show the chats' } else { 'Minimize the chats' }
    $b.Add_MouseEnter({ param($s, $e) $s.Background = & $featBrush '#40808080' })
    $b.Add_MouseLeave({ param($s, $e) $s.Background = & $featBrush '#00000000' })
    $b.Add_MouseLeftButtonUp({
            param($s, $e)
            $e.Handled = $true
            $script:featCfg.chatsFolded = -not [bool]$script:featCfg.chatsFolded
            & $featSave
            & $chatsRender
        })
    $b
}
$chatsLink = {
    param($text, [scriptblock]$click)
    $t = & $featText $text 10.5 '#FF4FA3E0'
    $t.Cursor = 'Hand'; $t.Margin = '8,0,2,0'; $t.TextWrapping = 'NoWrap'
    $t.Add_MouseLeftButtonUp($click)
    $t
}

# Which chats the list shows. Closed list: only when another chat needs a
# look (Claude asks, works, compacts or just finished there); then those and
# the chat in view. Open list: all of them.
$chatsWanted = {
    $all = @($script:chatsList)
    if ($script:chatsOpen) { return $all }
    $mode = "$($script:featCfg.chatList)"
    if ($mode -eq 'off') { return @() }
    $others = @($all | Where-Object { -not (& $chatsIsMine $_) -and [int]$_.rank -le 2 })
    if ($mode -ne 'always' -and -not $others.Count) { return @() }
    @($all | Where-Object { (& $chatsIsMine $_) -or [int]$_.rank -le 2 })
}

$chatsRender = {
    $chatsStack.Children.Clear()
    $show = @(& $chatsWanted)
    if (-not $script:chatsOpen -and -not $show.Count) { $chatsBox.Visibility = 'Collapsed'; return }
    $busy = @($script:chatsList | Where-Object { [int]$_.rank -le 1 }).Count
    $head = Tr $(if ($script:chatsOpen) { "ALL CHATS ($(@($script:chatsList).Count))" } else { "CHATS - $busy busy" })
    $btns = @()
    # Minimize / show the chats: the arrow right of "All" (Figma section 5).
    $folded = [bool]$script:featCfg.chatsFolded
    $btns += (& $chatsFoldButton $folded)
    if ($live.pinned) { $btns += (& $chatsLink 'Follow newest' { & $chatsFollow '' }) }
    $btns += (& $chatsLink $(if ($script:chatsOpen) { 'Close' } else { 'All' }) { $script:chatsOpen = -not $script:chatsOpen; & $chatsRender })
    [void]$chatsStack.Children.Add((& $chatsHeader $head $btns))
    if ($folded) {
        $chatsBox.Visibility = 'Visible'
        & $chatsPaintTheme $chatsBox
        return
    }
    if (-not @($script:chatsList).Count) {
        $empty = & $featText 'No sessions  -  Run claude in a terminal or in VS Code' 12 '#FF8A8A8A'
        $empty.Margin = '20,4,0,6'
        [void]$chatsStack.Children.Add($empty)
    }
    # Grouped: each project's chats together (as chat_names.js group() in the browser and the
    # terminal): pinned first, then projects in the order of their most urgent chat.
    if ($script:featCfg.chatGroups -and @($show).Count -gt 1) {
        $pinKey = [string][char]1
        $rank = @{}
        foreach ($c in @($show)) { $g = if ($c.pinned) { $pinKey } else { "$($c.project)" }; if (-not $rank.ContainsKey($g)) { $rank[$g] = if ($g -eq $pinKey) { -1 } else { $rank.Count } } }
        $i = 0
        $show = @(@($show) | ForEach-Object { $g = if ($_.pinned) { $pinKey } else { "$($_.project)" }; [pscustomobject]@{ c = $_; r = $rank[$g]; i = $i } ; $i++ } | Sort-Object r, i | ForEach-Object { $_.c })
    }
    $n = 0; $lastGroup = $null
    foreach ($c in $show) {
        $n++
        if (-not $script:chatsOpen -and $n -gt 5) {
            [void]$chatsStack.Children.Add((& $chatsLink "+ $($show.Count - 5) more" { $script:chatsOpen = $true; & $chatsRender }))
            break
        }
        # Grouped by project (Phase 9, setting chatGroups): a small heading before each project; pinned ones first.
        if ($script:featCfg.chatGroups) {
            $g = if ($c.pinned) { Tr 'Pinned' } else { "$($c.project)" }
            if ($g -ne $lastGroup) { $gh = & $featText "$g".ToUpper() 10.5 '#FF777777'; $gh.Margin = '20,6,0,1'; [void]$chatsStack.Children.Add($gh); $lastGroup = $g }
        }
        [void]$chatsStack.Children.Add((& $chatsRowCached $c (& $chatsIsMine $c)))
        # Your colour mark, note and pin (chat_names.js, Phase 9).
        if ($c.note -or $c.colorHex -or $c.pinned) {
            $ln = New-Object System.Windows.Controls.StackPanel; $ln.Orientation = 'Horizontal'; $ln.Margin = '20,0,0,3'
            if ($c.colorHex) { $sq = New-Object System.Windows.Shapes.Rectangle; $sq.Width = 8; $sq.Height = 8; $sq.RadiusX = 2; $sq.RadiusY = 2; $sq.Fill = & $featBrush ('#FF' + "$($c.colorHex)".TrimStart('#')); $sq.Margin = '0,0,6,0'; $sq.VerticalAlignment = 'Center'; [void]$ln.Children.Add($sq) }
            if ($c.pinned) { [void]$ln.Children.Add((& $featText ((Tr 'Pinned') + '  ') 11 '#FF8A8A8A')) }
            if ($c.note) { $nt = & $featText "$($c.note)" 11 '#FF8A8A8A'; $nt.TextTrimming = 'CharacterEllipsis'; $nt.Name = 'LangSkip'; [void]$ln.Children.Add($nt) }
            [void]$chatsStack.Children.Add($ln)
        }
    }
    # Room for about five chats in a tall window, fewer in a short one.
    $chatsScroll.MaxHeight = [Math]::Max(110, [Math]::Min(250, $window.ActualHeight * 0.36))
    $chatsBox.Visibility = 'Visible'
    # Rows are drawn anew each time: give them the theme's colours too.
    & $chatsPaintTheme $chatsBox
}
$chatsPaintTheme = {
    param($part)
    $map = $featThemes["$($script:featCfg.theme)"]
    if ($map -and $part) { try { & $featPaint $part $map } catch { & $featNote "chat list theme: $_" } }
}

# ---------------------------------------------------------------- phase tag of the chat in view
$phaseHolder = New-Object System.Windows.Controls.ContentControl
$phaseHolder.VerticalAlignment = 'Center'; $phaseHolder.Margin = '0,0,4,0'; $phaseHolder.Focusable = $false
$script:phaseShown = ''
$phaseNow = {
    # The player's own reading of the chat is quicker than the scanner, so
    # it wins where they differ; the scanner adds Compacting and Done.
    $mine = @($script:chatsList | Where-Object { & $chatsIsMine $_ }) | Select-Object -First 1
    $state = if ($mine) { "$($mine.state)" } else { '' }
    $askingHere = ($permBox.Visibility -eq 'Visible') -or ($script:question -and -not $script:answered) -or $live.asking
    if ($askingHere) { return 'approval' }
    if ($state -eq 'failed') { return 'failed' }
    if ($state -eq 'compacting') { return 'compacting' }
    if ($live.state -eq 'working') { return 'working' }
    if ($state -in 'done', 'waiting', 'idle') { return $state }
    if ($live.path) { return 'waiting' }
    ''
}
# In a narrow window the full tag left the chat's heading no room at all
# (2026-11-07: at 313 px only the tag and the buttons showed). When the tag
# would leave the heading less than it needs (at most 110 px), it shrinks to
# a dot of the same colours; its tooltip still names the phase.
$script:phaseCompact = $false; $script:phaseFull = $null; $script:phaseDot = $null
$phaseProbe = New-Object System.Windows.Controls.TextBlock
$phaseFit = {
    if (-not $script:phaseFull -or -not $phaseHolder.Content) {
        # No tag: nothing to make room for, so the + and BETA come back (a narrow window may have hidden them).
        if ($chatsNewBtn -and "$($chatsNewBtn.Visibility)" -ne 'Visible') { $chatsNewBtn.Visibility = 'Visible' }
        if ($script:betaTag -and "$($script:betaTag.Visibility)" -ne 'Visible') { $script:betaTag.Visibility = 'Visible' }
        return
    }
    $inf = New-Object System.Windows.Size ([double]::PositiveInfinity), ([double]::PositiveInfinity)
    $script:phaseFull.Measure($inf); $fullW = $script:phaseFull.DesiredSize.Width
    $title = $ui.TitleText
    # Room the heading would have next to the full tag.
    $room = $title.ActualWidth + $phaseHolder.ActualWidth - $fullW
    # Measured as if the BETA tag were shown, so hiding it does not flip the choice back.
    if (-not $script:betaTag) { $script:betaTag = $window.FindName('BetaTag') }
    if ($script:betaTag -and "$($script:betaTag.Visibility)" -ne 'Visible') { $script:betaTag.Measure($inf); $room -= $script:betaTag.DesiredSize.Width + $script:betaTag.Margin.Left }
    $phaseProbe.FontFamily = $title.FontFamily; $phaseProbe.FontSize = $title.FontSize; $phaseProbe.Text = $title.Text
    $phaseProbe.Measure($inf)
    $need = [Math]::Min($phaseProbe.DesiredSize.Width + $title.Margin.Left + $title.Margin.Right, 110)
    $compact = $room -lt $need
    if ($compact -ne $script:phaseCompact) {
        $script:phaseCompact = $compact
        $phaseHolder.Content = if ($compact) { $script:phaseDot } else { $script:phaseFull }
    }
    # A narrow window: the BETA tag gives way first, then the + (new chat), so the heading keeps its 90 px.
    if ($script:betaTag) {
        $betaWant = if ($compact) { 'Collapsed' } else { 'Visible' }
        if ("$($script:betaTag.Visibility)" -ne $betaWant) { $script:betaTag.Visibility = $betaWant; $window.UpdateLayout() }
    }
    if ($chatsNewBtn) {
        $plusW = if ($chatsNewBtn.Visibility -eq 'Visible') { $chatsNewBtn.ActualWidth } else { 0 }
        $hide = $compact -and (($title.ActualWidth + $plusW) -lt 120)
        $want = if ($hide) { 'Collapsed' } else { 'Visible' }
        if ("$($chatsNewBtn.Visibility)" -ne $want) { $chatsNewBtn.Visibility = $want }
    }
}
$phaseRender = {
    $state = & $phaseNow
    if ($state -eq $script:phaseShown) { & $phaseFit; return }
    $script:phaseShown = $state
    if (-not $state) { $phaseHolder.Content = $null; $script:phaseFull = $null; return }
    $names = @{ approval = 'Approval'; failed = 'Failed'; working = 'Processing'; compacting = 'Compacting'; done = 'Done'; waiting = 'Waiting'; idle = 'Idle' }
    $script:phaseFull = & $chatsTag $state $names[$state]
    # The small form: the same pill with a dot in the tag's colour.
    $look = $chatsLook[$state]; if (-not $look) { $look = $chatsLook.idle }
    $dot = New-Object System.Windows.Shapes.Ellipse
    $dot.Width = 7; $dot.Height = 7; $dot.Fill = & $featBrush $look.fg
    $script:phaseDot = New-Object System.Windows.Controls.Border
    $script:phaseDot.CornerRadius = 3; $script:phaseDot.Padding = '5,5,5,5'; $script:phaseDot.Background = & $featBrush $look.bg
    $script:phaseDot.VerticalAlignment = 'Center'; $script:phaseDot.Child = $dot
    $phaseHolder.Content = if ($script:phaseCompact) { $script:phaseDot } else { $script:phaseFull }
    & $chatsPaintTheme $script:phaseFull
    & $chatsPaintTheme $script:phaseDot
    $phaseHolder.ToolTip = "$(Tr "$($names[$state])"): " + (Tr $(switch ($state) {
        'approval' { 'Claude needs your OK or your answer' }
        'failed' { 'Claude stopped on an error (see the chat list for why)' }
        'working' { 'Claude is working' }
        'compacting' { 'Claude is shrinking its memory of this chat' }
        'done' { 'Claude finished. Your turn.' }
        default { 'Your turn' }
    }))
}

# ---------------------------------------------------------------- the tiny closed bar
$script:tinyOn = $false; $script:tinyGlance = $false; $script:tinyLeftAt = $null
$tinyWin = New-Object System.Windows.Window
$tinyWin.WindowStyle = 'None'; $tinyWin.AllowsTransparency = $true; $tinyWin.Background = [System.Windows.Media.Brushes]::Transparent
$tinyWin.Topmost = $true; $tinyWin.ShowInTaskbar = $false; $tinyWin.ResizeMode = 'NoResize'; $tinyWin.SizeToContent = 'WidthAndHeight'
$tinyWin.ShowActivated = $false; $tinyWin.Title = 'Mirror for Claude (bar)'
$tinyBorder = New-Object System.Windows.Controls.Border
$tinyBorder.Background = & $featBrush '#F0141414'; $tinyBorder.BorderBrush = & $featBrush '#FF3A3A3A'; $tinyBorder.BorderThickness = 1
$tinyBorder.CornerRadius = 13; $tinyBorder.Height = 26; $tinyBorder.MinWidth = 44; $tinyBorder.Padding = '11,0,11,0'; $tinyBorder.Cursor = 'Hand'
# Windows gives every window a smallest size (about 38 px high here), larger
# than the bar. The rest of the window is see-through and lets clicks pass;
# the bar itself sits in its bottom right corner.
$tinyBorder.HorizontalAlignment = 'Right'; $tinyBorder.VerticalAlignment = 'Bottom'
$tinyRow = New-Object System.Windows.Controls.StackPanel
$tinyRow.Orientation = 'Horizontal'; $tinyRow.VerticalAlignment = 'Center'; $tinyRow.HorizontalAlignment = 'Center'
$tinyBorder.Child = $tinyRow
$tinyWin.Content = $tinyBorder
$script:tinyKey = ''

# The one signal: the most urgent state over all chats.
$tinySignal = {
    $phase = & $phaseNow
    $top = @($script:chatsList) | Select-Object -First 1
    $state = if ($phase -eq 'approval' -or ($top -and "$($top.state)" -eq 'approval')) { 'approval' }
    elseif ($phase -eq 'failed' -or ($top -and "$($top.state)" -eq 'failed')) { 'failed' }
    elseif ($phase -in 'working', 'compacting') { $phase }
    elseif ($top -and "$($top.state)" -in 'working', 'compacting') { "$($top.state)" }
    elseif ($phase -eq 'done' -or ($top -and "$($top.state)" -eq 'done')) { 'done' }
    else { 'waiting' }
    $words = ''
    if ($state -eq 'approval') {
        if ($permBox.Visibility -eq 'Visible' -and $script:featPermWords) { $words = "Allow? $($script:featPermWords)" }
        elseif ($top -and "$($top.state)" -eq 'approval') { $words = "$($top.activity)" }
        else { $words = 'Claude asks you a question' }
        $words = & $featShort $words 46
    }
    if ($state -eq 'failed') {
        $f = @($script:chatsList | Where-Object { "$($_.state)" -eq 'failed' }) | Select-Object -First 1
        $words = & $featShort ((Tr 'Stopped: {x}').Replace('{x}', $(if ($f) { Tr "$($f.activity)" } else { Tr 'an error' }))) 46
    }
    $busy = @($script:chatsList | Where-Object { "$($_.state)" -in 'working', 'compacting' }).Count
    @{ state = $state; words = $words; busy = $busy }
}
$tinyPlace = {
    # Right edge and bottom of the bar sit where the player's are.
    $right = $window.Left + $window.ActualWidth
    $bottom = $window.Top + $window.ActualHeight
    if ($window.ActualWidth -le 0) { $right = $window.Left + $window.Width; $bottom = $window.Top + $window.Height }
    $tinyWin.Left = $right - $tinyWin.ActualWidth
    $tinyWin.Top = $bottom - $tinyWin.ActualHeight
}
$tinyWin.Add_SizeChanged({ try { & $tinyPlace } catch { } })
$tinyRender = {
    $s = & $tinySignal
    $key = "$($s.state)|$($s.words)|$($s.busy)|$($script:usageTiny)"
    if ($key -eq $script:tinyKey) { return }
    $script:tinyKey = $key
    $tinyRow.Children.Clear()
    $sig = & $chatsSignal $s.state 11
    $sig.VerticalAlignment = 'Center'
    [void]$tinyRow.Children.Add($sig)
    if ($s.words) {
        $wordsColour = if ($s.state -eq 'failed') { '#FFF48771' } else { '#FFF2C14E' }
        $t = & $featText $s.words 12 $wordsColour $true
        $t.TextWrapping = 'NoWrap'; $t.Margin = '7,0,0,1'; $t.VerticalAlignment = 'Center'
        [void]$tinyRow.Children.Add($t)
        $tinyBorder.BorderBrush = & $featBrush $(if ($s.state -eq 'failed') { '#FFF14C4C' } else { '#FFF2C14E' })
    }
    else {
        $tinyBorder.BorderBrush = & $featBrush '#FF3A3A3A'
        if ($s.busy -gt 1) {
            $t = & $featText "$($s.busy)" 11 '#FFBABABA' $true
            $t.Margin = '6,0,0,1'; $t.VerticalAlignment = 'Center'
            [void]$tinyRow.Children.Add($t)
        }
        # The weekly usage (usage.ps1): "93%" and a small bar, as the terminal's tiny line.
        if ($null -ne $script:usageTiny) {
            $u = & $featText "$($script:usageTiny)%" 11 '#FF9A9A9A'
            $u.Margin = '9,0,5,1'; $u.VerticalAlignment = 'Center'
            [void]$tinyRow.Children.Add($u)
            $tr = New-Object System.Windows.Controls.Border
            $tr.Width = 24; $tr.Height = 3; $tr.CornerRadius = 1.5; $tr.Background = & $featBrush '#FF4A4A4B'; $tr.VerticalAlignment = 'Center'
            $fi = New-Object System.Windows.Controls.Border
            $fi.Height = 3; $fi.CornerRadius = 1.5; $fi.Background = & $featBrush '#FFD97758'; $fi.HorizontalAlignment = 'Left'
            $fi.Width = if ($script:usageTiny -le 0) { 0 } else { [Math]::Max(2, [Math]::Round(24 * $script:usageTiny / 100)) }
            $tr.Child = $fi
            [void]$tinyRow.Children.Add($tr)
        }
    }
    $tinyWin.ToolTip = Tr $(switch ($s.state) {
        'approval' { 'Claude needs you. Click or hover to open.' }
        'failed' { 'Claude stopped on an error. Click to open.' }
        'working' { 'Claude is working. Hover to glance, click to open.' }
        'compacting' { 'Claude is compacting the chat.' }
        'done' { 'Claude finished. Hover to glance, click to open.' }
        default { 'Your turn. Hover to glance, click to open.' }
    })
}
$tinyOpen = {
    param([bool]$glance)
    $script:tinyGlance = $glance; $script:tinyLeftAt = $null
    $tinyWin.Hide()
    if ($glance) {
        # A glance does not take the keyboard from the window you work in.
        $was = $window.ShowActivated
        $window.ShowActivated = $false
        $window.Show()
        $window.ShowActivated = $was
    }
    else { & $featShowPlayer }
}
$tinyShrink = {
    $script:tinyOn = $true; $script:tinyGlance = $false; $script:tinyKey = ''
    & $tinyRender
    $window.Hide()
    $tinyWin.Show()
    & $tinyPlace
    & $featNote 'tiny bar: on'
}
$script:tinyHoverAt = $null
$tinyBorder.Add_MouseEnter({ $script:tinyHoverAt = Get-Date })
$tinyBorder.Add_MouseLeave({ $script:tinyHoverAt = $null })
$tinyBorder.Add_MouseLeftButtonUp({ & $tinyOpen $false })
# Any click or key inside the player makes a glance stay open.
$window.Add_PreviewMouseDown({ if ($script:tinyGlance) { $script:tinyGlance = $false } })
$window.Add_PreviewKeyDown({ if ($script:tinyGlance) { $script:tinyGlance = $false } })
# The cross ends the tiny mode too: it means "away", not "small".
try { $ui.CloseButton.Add_Click({ $script:tinyOn = $false; $script:tinyGlance = $false; $tinyWin.Hide() }) } catch { }

$tinyTick = {
    if (-not $script:tinyOn) { if ($tinyWin.IsVisible) { $tinyWin.Hide() }; return }
    if ($window.IsVisible) {
        if ($tinyWin.IsVisible) { $tinyWin.Hide() }
        if ($script:tinyGlance) {
            # A glance closes again a moment after the mouse leaves, unless
            # something there needs you or you started typing.
            # (A click or a key inside ends the glance: see PreviewMouseDown.)
            $keep = $window.IsMouseOver -or $ui.MessageInput.Text.Length -gt 0 -or
            $permBox.Visibility -eq 'Visible' -or ($script:question -and -not $script:answered)
            if ($keep) { $script:tinyLeftAt = $null }
            elseif (-not $script:tinyLeftAt) { $script:tinyLeftAt = Get-Date }
            elseif (((Get-Date) - $script:tinyLeftAt).TotalMilliseconds -gt 900) { $script:tinyGlance = $false; $script:tinyLeftAt = $null; $script:tinyKey = ''; & $tinyRender; $window.Hide(); $tinyWin.Show(); & $tinyPlace }
        }
        return
    }
    if (-not $tinyWin.IsVisible) { $script:tinyKey = ''; & $tinyRender; $tinyWin.Show(); & $tinyPlace }
    & $tinyRender
    if ($script:tinyHoverAt -and ((Get-Date) - $script:tinyHoverAt).TotalMilliseconds -gt 350) { $script:tinyHoverAt = $null; & $tinyOpen $true }
}

# ---------------------------------------------------------------- delete a chat for good (2026-11-13)
# Through chat_delete.js (shared with the browser and the terminal): only a record in
# Claude's projects folder, never while Claude works in it; asked first.
$chatsDelete = {
    param($chat)
    if (-not $chat) { return }
    $text = "$(Tr 'Delete this chat for good?')`n`n""$($chat.title)""`n`n$(Tr 'Its whole conversation is removed from this computer. This cannot be undone.')"
    if (-not (& $smartConfirm $text 'Delete chat')) { return }
    if (-not $script:smartNode) { & $say 'Node.js was not found.'; return }
    # The chat's state NOW (read after the question): Past chats passed 'idle' and a row keeps the
    # state it was drawn with, so a chat Claude works in could be deleted (chat_delete.js trusts it).
    $k = "$($chat.path)".Replace('/', '\').ToLower()
    $now = @($script:chatsList | Where-Object { "$($_.path)".Replace('/', '\').ToLower() -eq $k }) | Select-Object -First 1
    $state = if ($now) { "$($now.state)" } else { "$($chat.state)" }
    if ("$($live.path)".Replace('/', '\').ToLower() -eq $k -and "$($live.state)" -eq 'working') { $state = 'working' }
    # The kept-running helper first (a few ms; a new Node took ~150 ms), else the old way, but
    # only when the helper never got the request: one that got it and answered late may have
    # deleted the chat already, and deleting again would say "not found" over a done delete.
    $r = $null; $sent = $false
    if ($parServeAsk) { try { $r = & $parServeAsk @{ deleteChat = @{ path = "$($chat.path)"; projects = "$projectsRoot"; bridge = "$(Join-Path $dir 'bridge')"; state = "$state" } } ([ref]$sent) } catch { $r = $null }; if ($r -and -not $r.ContainsKey('ok')) { $r = $null } }
    if (-not $r -and $sent) { $r = if (Test-Path -LiteralPath "$($chat.path)") { @{ ok = $false; error = (Tr 'Could not do it') } } else { @{ ok = $true } } }
    if (-not $r) {
        $out = & $script:smartNode (Join-Path $dir 'chat_delete.js') "$($chat.path)" --projects $projectsRoot --bridge (Join-Path $dir 'bridge') --state $state 2>$null
        try { $r = "$out" | ConvertFrom-Json } catch { }
    }
    if ($r -and $r.ok) {
        & $say 'Chat deleted'
        if ("$($live.pinned)" -eq "$($chat.path)") { $live.pinned = $null }
        $script:chatsList = @($script:chatsList | Where-Object { "$($_.path)" -ne "$($chat.path)" }); & $chatsRender
    }
    else { & $say $(if ($r) { "$($r.error)" } else { 'Could not do it' }) }
}

# ---------------------------------------------------------------- Past chats (2026-11-13)
# Every chat on this computer (past_chats.js keeps an index, so a look takes milliseconds):
# a search box, newest first; double-click or Enter opens it here; right-click deletes it.
$chatsPastQuery = {
    param($q)
    if (-not $script:smartNode) { return $null }
    # Through the kept-running helper (parity.ps1, `node catalog.js serve`): a few ms instead of a
    # new Node per look (2026-12-03: ~150 ms of a frozen window at each search key). Its answer is
    # a dictionary; the rows are read the same way ($it.title). Any trouble: the old way.
    if ($parServeAsk) {
        $r = $null; try { $r = & $parServeAsk @{ past = @{ projects = "$projectsRoot"; bridge = "$(Join-Path $dir 'bridge')"; q = "$q"; limit = 200 } } } catch { }
        if ($r -and $r.ContainsKey('items')) { return $r }
    }
    $out = & $script:smartNode (Join-Path $dir 'past_chats.js') "$q" --projects $projectsRoot --bridge (Join-Path $dir 'bridge') --limit 200 2>$null
    try { return ("$out" | ConvertFrom-Json) } catch { return $null }
}
$chatsPastOpen = {
    if ($script:chatsPastWin -and $script:chatsPastWin.IsVisible) { [void]$script:chatsPastWin.Activate(); return }
    [xml]$px = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Past chats - Mirror for Claude" Width="460" Height="560" Background="#FF252526" WindowStartupLocation="CenterScreen" ShowInTaskbar="True">
  <Grid Margin="12">
    <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="Auto"/><RowDefinition Height="*"/></Grid.RowDefinitions>
    <TextBox x:Name="PastFind" Grid.Row="0" Height="28" Padding="6,4" FontSize="13" Background="#FF3C3C3C" Foreground="#FFCCCCCC" BorderBrush="#FF474747" CaretBrush="#FFCCCCCC"/>
    <TextBlock x:Name="PastInfo" Grid.Row="1" Margin="2,6,0,6" FontSize="11" Foreground="#FF9A9A9A"/>
    <ListBox x:Name="PastList" Grid.Row="2" Background="#FF252526" BorderThickness="0" Foreground="#FFCCCCCC" ScrollViewer.HorizontalScrollBarVisibility="Disabled"/>
  </Grid>
</Window>
'@
    $w = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $px))
    $script:chatsPastWin = $w
    $find = $w.FindName('PastFind'); $info = $w.FindName('PastInfo'); $list = $w.FindName('PastList')
    $fill = {
        param($q)
        $r = & $chatsPastQuery $q
        # Looked up from the window each time: handlers run later in another scope (2026-11-13: the
        # window's own $list / $info did not exist there, so search and Enter failed).
        $pw = $script:chatsPastWin; if (-not $pw) { return }
        $list = $pw.FindName('PastList'); $info = $pw.FindName('PastInfo')
        $list.Items.Clear()
        if (-not $r) { $info.Text = Tr 'Could not do it'; return }
        foreach ($it in @($r.items)) {
            $row = New-Object System.Windows.Controls.ListBoxItem
            $sp = New-Object System.Windows.Controls.StackPanel; $sp.Margin = '2,3,2,3'
            $tt = New-Object System.Windows.Controls.TextBlock; $tt.Text = "$($it.title)"; $tt.FontSize = 13; $tt.Foreground = & $featBrush '#FFCCCCCC'; $tt.TextTrimming = 'CharacterEllipsis'; $tt.Name = 'LangSkip'
            $when = ''; try { $when = ([datetime]$it.changed).ToLocalTime().ToString('d MMM yyyy HH:mm') } catch { }
            $st = New-Object System.Windows.Controls.TextBlock; $st.Text = "$($it.project)  -  $when"; $st.FontSize = 11; $st.Foreground = & $featBrush '#FF8A8A8A'; $st.Name = 'LangSkip'
            [void]$sp.Children.Add($tt); [void]$sp.Children.Add($st)
            $row.Content = $sp; $row.Tag = $it; $tip = New-Object System.Windows.Controls.TextBlock; $tip.Text = "$($it.first)"; $tip.Name = 'LangSkip'; $row.ToolTip = $tip   # the chat's own words (tooltip too) are never translated
            $menu = New-Object System.Windows.Controls.ContextMenu
            $mi = New-Object System.Windows.Controls.MenuItem; $mi.Header = Tr 'Delete this chat for good'; $mi.Tag = $it
            $mi.Add_Click({ param($s, $e) $c = $s.Tag; & $chatsDelete ([pscustomobject]@{ path = "$($c.path)"; title = "$($c.title)"; state = 'idle' }); & $script:chatsPastFill $script:chatsPastWin.FindName('PastFind').Text })
            [void]$menu.Items.Add($mi); $row.ContextMenu = $menu
            [void]$list.Items.Add($row)
        }
        $info.Text = ((Tr '{n} of {all} chats') -replace '\{n\}', "$($r.found)" -replace '\{all\}', "$($r.total)")
    }
    $script:chatsPastFill = $fill
    $script:chatsPastOpenSel = {   # what Enter and a double-click do (tests call it too)
        $pw = $script:chatsPastWin; if (-not $pw) { return }
        $sel = $pw.FindName('PastList').SelectedItem
        if ($sel -and $sel.Tag) { & $chatsFollow "$($sel.Tag.path)"; $pw.Close() }
    }
    $list.Add_MouseDoubleClick({ & $script:chatsPastOpenSel })
    $list.Add_KeyDown({ param($s, $e) if ($e.Key -eq 'Return') { & $script:chatsPastOpenSel; $e.Handled = $true } })
    $find.Add_KeyDown({ param($s, $e) $l = $script:chatsPastWin.FindName('PastList'); if ($e.Key -eq 'Down' -and $l.Items.Count) { $l.SelectedIndex = 0; [void]$l.Focus(); $e.Handled = $true } elseif ($e.Key -eq 'Return' -and $l.Items.Count) { $l.SelectedIndex = 0; & $script:chatsPastOpenSel; $e.Handled = $true } })
    $script:chatsPastTimer = New-Object System.Windows.Threading.DispatcherTimer
    $script:chatsPastTimer.Interval = [TimeSpan]::FromMilliseconds(150)
    $script:chatsPastTimer.Add_Tick({ $script:chatsPastTimer.Stop(); & $script:chatsPastFill $script:chatsPastWin.FindName('PastFind').Text })
    $find.Add_TextChanged({ $script:chatsPastTimer.Stop(); $script:chatsPastTimer.Start() })
    $w.Add_Closed({ $script:chatsPastWin = $null })
    # The window shows at once; the list right after it is drawn (the first look can wait for Node).
    $w.Show(); [void]$find.Focus()
    if ($featAfterShow) { & $featAfterShow { if ($script:chatsPastWin) { & $script:chatsPastFill $script:chatsPastWin.FindName('PastFind').Text } } $null } else { & $fill '' }
}

# ---------------------------------------------------------------- requests to the add-on
# bridge\request.json holds one request; the add-on takes it by renaming it and answers in
# ack.json. A request not taken yet (a message just sent from this window or from another
# player) is never written over: the next one waits until it is taken (2026-12-04: opening a
# fork could replace a message sent a moment before, and it was lost). A request left by a
# program that ended (older than 15 s) does not block. Only our own request is taken back.
$chatsRequestFile = Join-Path $dir 'bridge\request.json'
$chatsRequestFree = {
    if ($script:pending) { return $false }
    try { $fi = New-Object System.IO.FileInfo $chatsRequestFile; if (-not $fi.Exists) { return $true }; return ((Get-Date) - $fi.LastWriteTime).TotalSeconds -gt 15 } catch { return $true }
}
$chatsRequestWrite = {
    param([string]$json)
    try { [System.IO.File]::WriteAllText("$chatsRequestFile.tmp", $json); Move-Item "$chatsRequestFile.tmp" $chatsRequestFile -Force; return $true } catch { return $false }
}
$chatsRequestTakeBack = {
    param([string]$id)
    try { $j = [System.IO.File]::ReadAllText($chatsRequestFile) | ConvertFrom-Json; if ("$($j.id)" -eq $id) { [System.IO.File]::Delete($chatsRequestFile) } } catch { }
}

# ---------------------------------------------------------------- + New chat (2026-11-13)
# A fresh Claude chat in a new tab of the followed chat's project window: the add-on runs
# Claude's own "Open in New Tab" there (only that window, by the chat's folder). The answer
# is read by a timer, so the window never waits.
$chatsNewChat = {
    $c = @($script:chatsList) | Where-Object { "$($_.path)" -eq "$($live.path)" } | Select-Object -First 1
    if (-not $c -or -not "$($c.cwd)") { & $say (Tr 'No project to open it in: pick a chat in the chat list first.'); return }
    $id = "win-new-$([DateTime]::UtcNow.Ticks)"
    $json = @{ id = $id; text = ''; newChat = $true; cwd = "$($c.cwd)" } | ConvertTo-Json -Compress
    $script:chatsNewWait = @{ id = $id; at = Get-Date; project = "$($c.project)"; json = $json; written = $false }
    if (& $chatsRequestFree) { if (-not (& $chatsRequestWrite $json)) { $script:chatsNewWait = $null; & $say (Tr 'Could not do it'); return }; $script:chatsNewWait.written = $true }
    & $say 'Opening a new chat in VS Code...'   # at once; VS Code's answer replaces it
    if (-not $script:chatsNewTimer) {
        $script:chatsNewTimer = New-Object System.Windows.Threading.DispatcherTimer
        $script:chatsNewTimer.Interval = [TimeSpan]::FromMilliseconds(25)
        $script:chatsNewTimer.Add_Tick({
            $w = $script:chatsNewWait; if (-not $w) { $script:chatsNewTimer.Stop(); return }
            if (-not $w.written) {
                if (& $chatsRequestFree) { if (& $chatsRequestWrite $w.json) { $w.written = $true; $w.at = Get-Date } else { $script:chatsNewWait = $null; $script:chatsNewTimer.Stop(); & $say (Tr 'Could not do it') } }
                elseif (((Get-Date) - $w.at).TotalSeconds -gt 5) { $script:chatsNewWait = $null; $script:chatsNewTimer.Stop(); & $say (Tr 'VS Code is still busy with the last request. Try again in a moment.') }
                return
            }
            $ack = $null; try { $ack = Get-Content (Join-Path $dir 'bridge\ack.json') -Raw -ErrorAction Stop | ConvertFrom-Json } catch { }
            if ($ack -and "$($ack.id)" -eq $w.id) {
                $script:chatsNewWait = $null; $script:chatsNewTimer.Stop()
                if ($ack.ok) { & $say ((Tr 'New chat opened in VS Code ({x})') -replace '\{x\}', $w.project) } else { & $say "$($ack.error)" }
            }
            elseif (((Get-Date) - $w.at).TotalSeconds -gt 8) {
                $script:chatsNewWait = $null; $script:chatsNewTimer.Stop()
                & $chatsRequestTakeBack $w.id
                & $say (Tr 'VS Code did not answer in time.')
            }
        })
    }
    $script:chatsNewTimer.Start()
}

# ---------------------------------------------------------------- top bar buttons
try {
    $chatsBar = $ui.CloseButton.Parent
    $chatsAt = $chatsBar.Children.IndexOf($ui.CloseButton)
    $chatsBar.Children.Insert($chatsAt, (& $featIconButton ([char]0x2013) 'Shrink to a small bar (hover it to glance, click it to open)' { & $tinyShrink }))
    $chatsListBtn = & $featIconButton ([char]0x25A4) 'All chats: what each Claude chat is doing' { $script:chatsOpen = -not $script:chatsOpen; & $chatsRender }
    $chatsBar.Children.Insert(0, $chatsListBtn)
    $chatsNewBtn = & $featIconButton '+' 'New chat in this project' { & $chatsNewChat }
    $chatsBar.Children.Insert(0, $chatsNewBtn)
    $chatsBar.Children.Insert(0, $phaseHolder)
}
catch { & $featNote "chat buttons: $_" }

# ---------------------------------------------------------------- the tick (called from the feature timer)
$script:chatsTickN = 0
$chatsTick = {
    $script:chatsTickN++
    if ($script:chatsTickN % 25 -eq 1) { & $chatsStartScanner }
    $changed = & $chatsRead
    if ($changed) {
        foreach ($c in @($script:chatsList)) {
            $was = $script:chatsStates["$($c.id)"]
            if ("$($c.state)" -eq 'failed' -and $was -and $was -ne 'failed') {
                try { & $featAlert 'Claude stopped on an error' "$($c.activity) - $($c.title)" -NoPhone } catch { & $featNote "failed alert: $_" }
            }
            $script:chatsStates["$($c.id)"] = "$($c.state)"
        }
    }
    $pathNow = "$($live.path)|$($live.pinned)"
    if ($changed -or $pathNow -ne $script:chatsPathShown) { $script:chatsPathShown = $pathNow; & $chatsRender }
    & $phaseRender
    & $tinyTick
    & $chatsSpinWake
}
$window.Add_Closed({ try { $tinyWin.Close() } catch { } })
& $featNote 'chats loaded'
