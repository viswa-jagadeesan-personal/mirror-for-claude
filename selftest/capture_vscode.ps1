# Takes a picture of the VS Code window only (to compare Claude's panel with
# Mirror for Claude). VS Code is brought to the front for a moment and the
# window that was in front is put back afterwards.
# With -ScrollToEnd the conversation in Claude's panel (at the right of the
# window) is first scrolled to its newest line with the mouse wheel; the
# pointer is put back afterwards.
param([string]$Out, [switch]$ScrollToEnd)
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class V {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
    [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int data, UIntPtr extra);
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    public static void Front(IntPtr h) {
        if (IsIconic(h)) ShowWindow(h, 9);
        keybd_event(0x12, 0, 0, UIntPtr.Zero); SetForegroundWindow(h); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    }
}
'@
[void][V]::SetProcessDPIAware()
$vs = Get-Process Code | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like '*Visual Studio Code*' } | Select-Object -First 1
if (-not $vs) { 'No VS Code window found'; exit 1 }
$was = [V]::GetForegroundWindow()
[V]::Front($vs.MainWindowHandle); Start-Sleep -Milliseconds 900
if ([V]::GetForegroundWindow() -ne $vs.MainWindowHandle) { 'VS Code did not come to the front; no picture taken'; exit 1 }
$r = New-Object V+RECT; [void][V]::GetWindowRect($vs.MainWindowHandle, [ref]$r)
if ($ScrollToEnd) {
    $old = New-Object V+POINT; [void][V]::GetCursorPos([ref]$old)
    [void][V]::SetCursorPos($r.R - 380, $r.T + 400); Start-Sleep -Milliseconds 200
    for ($i = 0; $i -lt 90; $i++) { [V]::mouse_event(0x0800, 0, 0, -120, [UIntPtr]::Zero); Start-Sleep -Milliseconds 8 }
    Start-Sleep -Milliseconds 500
    [void][V]::SetCursorPos($old.X, $old.Y); Start-Sleep -Milliseconds 150
}
$left = [Math]::Max(0, $r.L); $top = [Math]::Max(0, $r.T)
$width = [Math]::Min($r.R, [System.Windows.Forms.SystemInformation]::VirtualScreen.Right) - $left
$height = $r.B - $top
$bmp = New-Object System.Drawing.Bitmap $width, $height
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($left, $top, 0, 0, $bmp.Size); $g.Dispose()
$bmp.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
if ($was -ne $vs.MainWindowHandle -and $was -ne [IntPtr]::Zero) { [V]::Front($was) }
"Saved $width x $height"
