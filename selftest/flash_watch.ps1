# Notes every window that appears on the screen for -Seconds, checking every
# 5 ms, so even a window that flashes for a moment is caught (the black
# console window a hidden program makes when it starts git, for example).
# Writes one line per new window: time, process, class, title.
# Usage: start it in the background, do the thing, read -Out.
param([int]$Seconds = 15, [string]$Out = "$env:TEMP\flash_watch.txt")
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class FlashWatch {
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    public static List<string> Visible() {
        var list = new List<string>();
        EnumWindows((h, l) => {
            if (IsWindowVisible(h)) {
                var t = new StringBuilder(256); GetWindowText(h, t, 256);
                var c = new StringBuilder(256); GetClassName(h, c, 256);
                uint pid; GetWindowThreadProcessId(h, out pid);
                list.Add(h.ToInt64() + "|" + pid + "|" + c + "|" + t);
            }
            return true;
        }, IntPtr.Zero);
        return list;
    }
}
'@
$seen = @{}
foreach ($w in [FlashWatch]::Visible()) { $seen[$w.Split('|')[0]] = $true }
$lines = New-Object System.Collections.Generic.List[string]
$names = @{}
$clock = [System.Diagnostics.Stopwatch]::StartNew()
"ready" | Set-Content -Path "$Out.ready" -Encoding ascii
while ($clock.Elapsed.TotalSeconds -lt $Seconds) {
    foreach ($w in [FlashWatch]::Visible()) {
        $p = $w.Split('|', 4)
        if (-not $seen[$p[0]]) {
            $seen[$p[0]] = $true
            $pid2 = [int]$p[1]
            if (-not $names[$pid2]) { $names[$pid2] = try { (Get-Process -Id $pid2 -ErrorAction Stop).Name } catch { 'gone' } }
            $lines.Add("$(Get-Date -Format HH:mm:ss.fff)  $($names[$pid2]) ($pid2)  class=$($p[2])  title=$($p[3])")
        }
    }
    Start-Sleep -Milliseconds 5
}
$text = if ($lines.Count) { $lines -join "`r`n" } else { 'no new windows' }
Set-Content -Path $Out -Value $text -Encoding ascii
Remove-Item "$Out.ready" -ErrorAction SilentlyContinue
