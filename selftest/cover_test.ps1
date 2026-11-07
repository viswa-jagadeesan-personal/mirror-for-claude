# The player brings itself in front of an "always on top" window of another
# program that covers it, and does not fight another player (overlap_watch).
# Puts a made-up always-on-top window (titled "selftest cover") over the real
# player for 3 s and checks the player is in front again within a second.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File cover_test.ps1 [-Title 'Claude Mini Player']
param([string]$Title = 'Claude Mini Player')
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class CoverTest {
    [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Rt, B; }
    [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
    // true when a is in front of b
    public static bool InFront(IntPtr a, IntPtr b) { for (IntPtr h = GetWindow(b, 3); h != IntPtr.Zero; h = GetWindow(h, 3)) if (h == a) return true; return false; }
}
'@
[void][CoverTest]::SetThreadDpiAwarenessContext([IntPtr](-4))
$player = [CoverTest]::FindWindow([NullString]::Value, $Title)
if ($player -eq [IntPtr]::Zero) { "no window titled '$Title'"; return }
$r = New-Object CoverTest+R; [void][CoverTest]::GetWindowRect($player, [ref]$r)
$f = New-Object System.Windows.Forms.Form
$f.Text = 'selftest cover'; $f.TopMost = $true; $f.ShowInTaskbar = $false; $f.FormBorderStyle = 'None'
$f.StartPosition = 'Manual'; $f.BackColor = [System.Drawing.Color]::FromArgb(40, 90, 40)
$f.Left = $r.L + 40; $f.Top = $r.T + 40; $f.Width = 200; $f.Height = 120
$f.Show(); [System.Windows.Forms.Application]::DoEvents()
$coverInFront = [CoverTest]::InFront($f.Handle, $player)
$clock = [System.Diagnostics.Stopwatch]::StartNew(); $back = $null
while ($clock.ElapsedMilliseconds -lt 3000) {
    [System.Windows.Forms.Application]::DoEvents()
    if ($back -eq $null -and [CoverTest]::InFront($player, $f.Handle)) { $back = $clock.ElapsedMilliseconds }
    Start-Sleep -Milliseconds 10
}
$f.Close()
"cover was in front at first: $coverInFront"
if ($back -ne $null -and $back -le 1000) { "ok    the player came back in front after $back ms" } else { "FAIL  the player did not come back in front within 1 s ($back)" }
