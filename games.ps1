# Mini games beside the player (games.ps1, dot-sourced by features.ps1 after parity.ps1).
# Plain ASCII, no BOM (Windows PowerShell reads this file as ANSI).
#
# Smart menu > "Mini games while Claude works" opens games.html (served by
# mirror_web.js --games) in a window of its own and keeps it docked to the
# player's side: right of it when there is room, else left; same top, same
# height; it moves, hides and shows with the player and closes with it. The
# player itself does no game work, so its steps never lag. The page pauses by
# itself when Claude asks, needs an OK or stops (the browser player's live stream).
#
# The window's title starts with "Mirror for Claude", so the player's
# stay-in-front check (Finder.CoveredByOther) never fights with it.

Add-TypeCached gamesdock @'
using System;
using System.Runtime.InteropServices;
using System.Text;
namespace MirrorGames {
    public static class Dock {
        public struct RECT { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
        delegate bool EnumProc(IntPtr h, IntPtr l);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
        [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, uint f);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
        [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
        [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO i);
        [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);

        // The games window: a Chromium app window whose title starts with the given words.
        public static IntPtr Find(string title) {
            IntPtr found = IntPtr.Zero;
            EnumWindows(delegate (IntPtr h, IntPtr l) {
                var t = new StringBuilder(256); GetWindowText(h, t, 256);
                if (!t.ToString().StartsWith(title)) return true;
                var c = new StringBuilder(64); GetClassName(h, c, 64);
                if (!c.ToString().StartsWith("Chrome_WidgetWin")) return true;
                found = h; return false;
            }, IntPtr.Zero);
            return found;
        }
        // What is seen of a window (without the invisible resize edges of Windows 10 / 11).
        static RECT Seen(IntPtr h, RECT r) { RECT v; return DwmGetWindowAttribute(h, 9, out v, 16) == 0 ? v : r; }
        public static double Scale(IntPtr h) { try { uint d = GetDpiForWindow(h); return d > 0 ? d / 96.0 : 1.0; } catch { return 1.0; } }
        // Docks g beside p: "right", "left", or "" when a window is gone. Moves g only when it is not in place.
        public static string Place(IntPtr p, IntPtr g, int widthDip, int minHeightDip) {
            RECT pr, gr;
            if (!GetWindowRect(p, out pr) || !GetWindowRect(g, out gr)) return "";
            RECT pv = Seen(p, pr), gv = Seen(g, gr);
            int bl = gv.Left - gr.Left, bt = gv.Top - gr.Top, br = gr.Right - gv.Right, bb = gr.Bottom - gv.Bottom;
            var mi = new MONITORINFO(); mi.cbSize = Marshal.SizeOf(mi);
            GetMonitorInfo(MonitorFromWindow(p, 2), ref mi);
            RECT w = mi.rcWork;
            double s = Scale(p);
            int width = (int)Math.Round(widthDip * s);
            int h = Math.Max(pv.Bottom - pv.Top, (int)Math.Round(minHeightDip * s));
            h = Math.Min(h, w.Bottom - w.Top);
            int top = Math.Max(w.Top, Math.Min(pv.Top, w.Bottom - h));
            string side; int x;
            if (pv.Right + width <= w.Right) { side = "right"; x = pv.Right; }
            else if (pv.Left - width >= w.Left) { side = "left"; x = pv.Left - width; }
            else if (w.Right - pv.Right >= pv.Left - w.Left) { side = "right"; x = w.Right - width; }
            else { side = "left"; x = w.Left; }
            int nx = x - bl, ny = top - bt, nw = width + bl + br, nh = h + bt + bb;
            bool there = gr.Left == nx && gr.Top == ny && gr.Right - gr.Left == nw && gr.Bottom - gr.Top == nh;
            // -1 = always on top, like the player; 0x10 = do not take the focus; 0x40 = show.
            if (!there) SetWindowPos(g, (IntPtr)(-1), nx, ny, nw, nh, 0x10 | 0x40);
            return side;
        }
        public static int[] Bounds(IntPtr h) { RECT r; if (!GetWindowRect(h, out r)) return null; RECT v = Seen(h, r); return new int[] { v.Left, v.Top, v.Right - v.Left, v.Bottom - v.Top }; }
        public static void Close(IntPtr h) { if (IsWindow(h)) PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); }
    }
}
'@

$gamesTitle = "Mirror for Claude $([char]0x2014) Mini games"
$script:gamesWin = [IntPtr]::Zero
$script:gamesStartedAt = $null
$script:gamesHidden = $false
$script:gamesSide = ''
$gamesWidth = 420; $gamesMinHeight = 460
$gamesNote = { param($m) try { & $featNote "games: $m" } catch { } }

# Opens the games (or brings the open window back beside the player).
$gamesOpen = {
    if ($script:gamesWin -ne [IntPtr]::Zero -and [MirrorGames.Dock]::IsWindow($script:gamesWin)) {
        $script:gamesHidden = $false
        [void][MirrorGames.Dock]::ShowWindow($script:gamesWin, 5)
        & $gamesTick
        return
    }
    if (-not $script:smartNode) { & $say 'Node.js was not found, so the games cannot start.'; return }
    $q = @()
    $th = "$($script:featCfg.theme)"; if ($th -match '^(dark|light|contrast|system)$') { $q += "theme=$th" }
    $lg = "$($script:langNow)"; if ($lg -match '^[a-z]{2}$') { $q += "lang=$lg" }
    $sc = 1.0; try { $sc = [double]$script:featCfg.textScale } catch { }; if ($sc -gt 0 -and $sc -ne 1) { $q += "scale=$sc" }
    if ($script:gamesWantGame) { $q += "game=$($script:gamesWantGame)"; $script:gamesWantGame = '' }
    $h = 700; try { $h = [int][Math]::Max($gamesMinHeight, $window.ActualHeight) } catch { }
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $script:smartNode
    $psi.Arguments = '"' + (Join-Path $dir 'mirror_web.js') + '" --games --size ' + "$gamesWidth,$h" + $(if ($q.Count) { ' --query ' + ($q -join '&') } else { '' })
    $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $psi.WorkingDirectory = $dir
    try { [void][System.Diagnostics.Process]::Start($psi); & $gamesNote "opening ($($psi.Arguments))" }
    catch { & $gamesNote "could not start: $_"; & $say 'The games could not start.'; return }
    $script:gamesStartedAt = Get-Date
    $gamesTimer.Start()
}

# Every 100 ms while games are open: find the window, keep it beside the player,
# hide it with the player (cross, tiny bar, minimized) and show it again with it.
$gamesTick = {
    $g = $script:gamesWin
    if ($g -eq [IntPtr]::Zero -or -not [MirrorGames.Dock]::IsWindow($g)) {
        if ($g -ne [IntPtr]::Zero) { & $gamesNote 'window closed'; $script:gamesWin = [IntPtr]::Zero; $script:gamesStartedAt = $null }
        if (-not $script:gamesStartedAt) { $gamesTimer.Stop(); return }
        $g = [MirrorGames.Dock]::Find($gamesTitle)
        if ($g -eq [IntPtr]::Zero) {
            if (((Get-Date) - $script:gamesStartedAt).TotalSeconds -gt 25) { & $gamesNote 'the window did not appear in 25 s'; $script:gamesStartedAt = $null; $gamesTimer.Stop() }
            return
        }
        $script:gamesWin = $g; $script:gamesHidden = $false
        & $gamesNote "window found after $([int]((Get-Date) - $script:gamesStartedAt).TotalMilliseconds) ms"
    }
    $p = (New-Object System.Windows.Interop.WindowInteropHelper $window).Handle
    $playerShown = $window.IsVisible -and "$($window.WindowState)" -ne 'Minimized' -and -not $script:tinyOn
    if (-not $playerShown) {
        if (-not $script:gamesHidden) { [void][MirrorGames.Dock]::ShowWindow($g, 0); $script:gamesHidden = $true }
        return
    }
    if ($script:gamesHidden) { [void][MirrorGames.Dock]::ShowWindow($g, 8); $script:gamesHidden = $false }
    $side = [MirrorGames.Dock]::Place($p, $g, $gamesWidth, $gamesMinHeight)
    if ($side -and $side -ne $script:gamesSide) { $script:gamesSide = $side; & $gamesNote "docked on the $side" }
}
$gamesTimer = New-Object System.Windows.Threading.DispatcherTimer
$gamesTimer.Interval = [TimeSpan]::FromMilliseconds(100)
$gamesTimer.Add_Tick({ try { & $gamesTick } catch { & $gamesNote "dock: $_" } })

if ($catalogAct) { $catalogAct['games'] = { & $gamesOpen } }

# ---------------------------------------------------------------- no internet: a note with a game
# Claude cannot work without the internet. Every 15 s (5 s while it is down) a short
# connection to Claude's servers runs in the background (never blocking the window);
# when it fails, a strip under the top bar says so with "Play Cursor Run", which opens
# the games docked beside the player. The games themselves need no internet.
# MIRROR_NET_HOST / MIRROR_NET_PORT point the check elsewhere (tests).
$script:gamesNetOk = $true; $script:gamesNetTask = $null; $script:gamesNetClient = $null; $script:gamesNetAt = [datetime]::MinValue; $script:gamesNetHidden = $false
$script:gamesNetHost = if ($env:MIRROR_NET_HOST) { $env:MIRROR_NET_HOST } else { 'api.anthropic.com' }
$script:gamesNetPort = if ($env:MIRROR_NET_PORT) { [int]$env:MIRROR_NET_PORT } else { 443 }
$gamesStrip = New-Object System.Windows.Controls.Border
$gamesStrip.Name = 'OfflineStrip'; $gamesStrip.Visibility = 'Collapsed'
$gamesStrip.Background = & $featBrush '#FF3C3C3C'; $gamesStrip.BorderBrush = & $featBrush '#FF9A9A9A'; $gamesStrip.BorderThickness = '0,2,0,0'; $gamesStrip.Padding = '12,8,10,8'
$gamesStripRow = New-Object System.Windows.Controls.DockPanel; $gamesStripRow.LastChildFill = $true
$gamesStripHide = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $gamesStripHide.Content = [string][char]0x2715; $gamesStripHide.Name = 'OfflineHide'; $gamesStripHide.ToolTip = 'Hide'; $gamesStripHide.Margin = '6,0,0,0'
$gamesStripHide.Add_Click({ $script:gamesNetHidden = $true; $gamesStrip.Visibility = 'Collapsed' })
$gamesStripPlay = & $smartButtonStyle (New-Object System.Windows.Controls.Button); $gamesStripPlay.Content = 'Play Cursor Run'; $gamesStripPlay.Name = 'OfflinePlay'; $gamesStripPlay.Margin = '8,0,0,0'
$gamesStripPlay.Background = & $featBrush '#FF0E639C'; $gamesStripPlay.Foreground = & $featBrush '#FFFFFFFF'
$gamesStripPlay.Add_Click({ $script:gamesWantGame = 'run'; & $gamesOpen })
foreach ($b in $gamesStripHide, $gamesStripPlay) { [System.Windows.Controls.DockPanel]::SetDock($b, 'Right'); $b.VerticalAlignment = 'Center'; [void]$gamesStripRow.Children.Add($b) }
$gamesStripWords = New-Object System.Windows.Controls.StackPanel
$gamesStripTitle = & $featText 'No internet connection' 12 '#FFE7E7E7'; $gamesStripTitle.FontWeight = 'SemiBold'
$gamesStripBody = & $featText 'Claude can''t work until it is back. The games work offline.' 11 '#FF9A9A9A'; $gamesStripBody.TextWrapping = 'Wrap'
[void]$gamesStripWords.Children.Add($gamesStripTitle); [void]$gamesStripWords.Children.Add($gamesStripBody)
[void]$gamesStripRow.Children.Add($gamesStripWords)
$gamesStrip.Child = $gamesStripRow
try { if ($usageHolder) { [void]$usageHolder.Children.Add($gamesStrip) } else { & $gamesNote 'offline strip: no place for it (usage bar missing)' } } catch { & $gamesNote "offline strip: $_" }

$gamesNetTick = {
    $t = $script:gamesNetTask
    if ($t) {
        $age = ((Get-Date) - $script:gamesNetAt).TotalSeconds
        if (-not $t.IsCompleted -and $age -lt 5) { return }
        $ok = $t.IsCompleted -and -not $t.IsFaulted -and -not $t.IsCanceled -and $script:gamesNetClient.Connected
        try { $script:gamesNetClient.Close() } catch { }
        $script:gamesNetTask = $null; $script:gamesNetClient = $null
        # "No internet" only after two failed looks in a row: one slow answer on a busy laptop
        # showed the strip for 16 s while the internet was fine (2026-11-13).
        if ($ok) { $script:gamesNetFails = 0 } else { $script:gamesNetFails = [int]$script:gamesNetFails + 1; if ($script:gamesNetOk -and $script:gamesNetFails -lt 2) { return } }
        if ($ok -ne $script:gamesNetOk) {
            $script:gamesNetOk = $ok
            & $gamesNote $(if ($ok) { 'internet: back' } else { 'internet: none (Claude cannot work)' })
            if ($ok) { $script:gamesNetHidden = $false }
        }
        $show = if (-not $script:gamesNetOk -and -not $script:gamesNetHidden) { 'Visible' } else { 'Collapsed' }
        if ("$($gamesStrip.Visibility)" -ne $show) { $gamesStrip.Visibility = $show }
        return
    }
    # After one failed look the second comes 2 s later (two in a row mean no internet).
    $every = if ($script:gamesNetOk -and [int]$script:gamesNetFails -eq 0) { 15 } elseif ($script:gamesNetOk) { 2 } else { 5 }
    if (((Get-Date) - $script:gamesNetAt).TotalSeconds -lt $every) { return }
    $script:gamesNetAt = Get-Date
    if (-not [System.Net.NetworkInformation.NetworkInterface]::GetIsNetworkAvailable()) {
        # No network at all: no need to try (a finished, failed check).
        $script:gamesNetClient = New-Object System.Net.Sockets.TcpClient
        $script:gamesNetTask = [System.Threading.Tasks.Task]::FromResult($false); return
    }
    $script:gamesNetClient = New-Object System.Net.Sockets.TcpClient
    try { $script:gamesNetTask = $script:gamesNetClient.ConnectAsync($script:gamesNetHost, $script:gamesNetPort) }
    catch { $script:gamesNetTask = [System.Threading.Tasks.Task]::FromResult($false) }
}
$gamesNetTimer = New-Object System.Windows.Threading.DispatcherTimer
$gamesNetTimer.Interval = [TimeSpan]::FromMilliseconds(500)
$gamesNetTimer.Add_Tick({ try { & $gamesNetTick } catch { & $gamesNote "internet check: $_" } })
$gamesNetTimer.Start()
$window.Add_Closed({ try { $gamesTimer.Stop(); $gamesNetTimer.Stop(); if ($script:gamesWin -ne [IntPtr]::Zero) { [MirrorGames.Dock]::Close($script:gamesWin) } } catch { } })
