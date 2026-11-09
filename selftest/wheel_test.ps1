# Turns the mouse wheel over Mirror for Claude's conversation and saves a
# picture of the player window after each step, to see whether scrolling
# works. The mouse pointer is put back where it was afterwards.
param([string]$OutDir)
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class W {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int data, UIntPtr extra);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
}
'@
[void][W]::SetProcessDPIAware()
$p = Get-Process powershell -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -eq 'Mirror for Claude' } | Select-Object -First 1
if (-not $p) { 'Player window not found'; exit 1 }
$h = $p.MainWindowHandle
$r = New-Object W+RECT; [void][W]::GetWindowRect($h, [ref]$r)
function Shot($name) {
    $bmp = New-Object System.Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
    $g = [System.Drawing.Graphics]::FromImage($bmp); $dc = $g.GetHdc(); [void][W]::PrintWindow($h, $dc, 2); $g.ReleaseHdc($dc); $g.Dispose()
    $bmp.Save((Join-Path $OutDir "$name.png"), [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
}
$old = New-Object W+POINT; [void][W]::GetCursorPos([ref]$old)
$x = [int](($r.L + $r.R) / 2); $y = [int]($r.T + ($r.B - $r.T) * 0.45)
Shot 'wheel_0_start'
[void][W]::SetCursorPos($x, $y); Start-Sleep -Milliseconds 300
for ($i = 0; $i -lt 6; $i++) { [W]::mouse_event(0x0800, 0, 0, 120, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60 }
Start-Sleep -Milliseconds 700; Shot 'wheel_1_after_up'
for ($i = 0; $i -lt 3; $i++) { [W]::mouse_event(0x0800, 0, 0, -120, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60 }
Start-Sleep -Milliseconds 700; Shot 'wheel_2_after_down'
Start-Sleep -Seconds 4; Shot 'wheel_3_four_seconds_later'
for ($i = 0; $i -lt 12; $i++) { [W]::mouse_event(0x0800, 0, 0, -120, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60 }
Start-Sleep -Milliseconds 700; Shot 'wheel_4_after_down_to_end'
[void][W]::SetCursorPos($old.X, $old.Y)
'done'
