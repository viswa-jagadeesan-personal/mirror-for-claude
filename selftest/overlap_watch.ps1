# Two players on top of each other must not flicker (2026-11-07: they did).
# Finds every visible player window (title starts with "Claude Mini Player",
# the bar of the tiny mode left out), then for -Seconds checks every 10 ms
# which one is in front, and counts how often the order changes, and how
# often a window loses or regains "always on top". 0 changes = no flicker.
param([int]$Seconds = 10)
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class OverlapWatch {
    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
    public static List<IntPtr> Players() {
        var list = new List<IntPtr>();
        EnumWindows((h, l) => {
            if (!IsWindowVisible(h)) return true;
            var t = new StringBuilder(256); GetWindowText(h, t, 256);
            string s = t.ToString();
            if (s.StartsWith("Claude Mini Player") && !s.Contains("(bar)")) list.Add(h);
            return true;
        }, IntPtr.Zero);
        return list;
    }
    // EnumWindows lists windows from the front to the back.
    public static string Order(List<IntPtr> want) {
        var seen = new List<string>();
        EnumWindows((h, l) => { if (want.Contains(h)) seen.Add(h.ToInt64().ToString() + ((GetWindowLong(h, -20) & 8) != 0 ? "T" : "n")); return true; }, IntPtr.Zero);
        return string.Join(">", seen);
    }
    public static string Title(IntPtr h) { var t = new StringBuilder(256); GetWindowText(h, t, 256); return t.ToString(); }
}
'@
$players = [OverlapWatch]::Players()
"players on screen: $($players.Count)"
foreach ($h in $players) { "  $h  $([OverlapWatch]::Title($h))" }
if ($players.Count -lt 2) { 'need two players on screen'; return }
$last = $null; $changes = 0; $samples = 0; $kinds = @{}
$clock = [System.Diagnostics.Stopwatch]::StartNew()
while ($clock.Elapsed.TotalSeconds -lt $Seconds) {
    $now = [OverlapWatch]::Order($players)
    $samples++
    if ($last -ne $null -and $now -ne $last) { $changes++; $k = "$last  ->  $now"; $kinds[$k] = [int]$kinds[$k] + 1 }
    $last = $now
    Start-Sleep -Milliseconds 10
}
"samples: $samples   order changes: $changes ($([Math]::Round($changes / $Seconds, 1)) a second)"
$kinds.GetEnumerator() | Sort-Object Value -Descending | Select-Object -First 6 | ForEach-Object { "  $($_.Value)x  $($_.Key)" }
"(T = always on top, n = not; first = in front)"
