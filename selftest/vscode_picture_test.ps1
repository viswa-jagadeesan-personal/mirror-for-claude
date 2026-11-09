# Speed test for a picture pasted into VS Code's own Claude box: how soon
# does Mirror for Claude show that message?
# A made-up picture is put on the clipboard, VS Code is brought forward, the
# add-on puts the cursor in Claude's box, then Ctrl+V and Enter are pressed.
# The window that was in front and the clipboard are put back afterwards.
# NOTE: this sends a real message (a sample picture) to Claude.
param([int]$Width = 1920, [int]$Height = 1080)
Add-Type -AssemblyName PresentationCore, WindowsBase, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class VP {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
    [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
    public static void Front(IntPtr h) {
        if (IsIconic(h)) ShowWindow(h, 9);
        keybd_event(0x12, 0, 0, UIntPtr.Zero); SetForegroundWindow(h); keybd_event(0x12, 0, 2, UIntPtr.Zero);
    }
    public static void Key(byte k) { keybd_event(k, 0, 0, UIntPtr.Zero); keybd_event(k, 0, 2, UIntPtr.Zero); }
    public static void CtrlV() { keybd_event(0x11, 0, 0, UIntPtr.Zero); keybd_event(0x56, 0, 0, UIntPtr.Zero); keybd_event(0x56, 0, 2, UIntPtr.Zero); keybd_event(0x11, 0, 2, UIntPtr.Zero); }
}
'@
$dir = Split-Path $PSScriptRoot -Parent
$bridge = Join-Path $dir 'bridge'
$vs = Get-Process Code | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like '*Visual Studio Code*' } | Select-Object -First 1
if (-not $vs) { 'No VS Code window found'; exit 1 }

$beforeText = $null; $beforeImage = $null
try {
    if ([System.Windows.Clipboard]::ContainsImage()) { $beforeImage = [System.Windows.Media.Imaging.BitmapFrame]::Create([System.Windows.Clipboard]::GetImage()) }
    elseif ([System.Windows.Clipboard]::ContainsText()) { $beforeText = [System.Windows.Clipboard]::GetText() }
} catch { }

$bitmap = New-Object System.Drawing.Bitmap $Width, $Height
$g = [System.Drawing.Graphics]::FromImage($bitmap)
$g.Clear([System.Drawing.Color]::FromArgb(30, 30, 30))
$font = New-Object System.Drawing.Font 'Segoe UI', 14
for ($row = 0; $row * 30 -lt $Height; $row++) {
    $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(40 + ($row * 5 % 200), 90, 60 + ($row * 4 % 180)))
    $g.FillRectangle($brush, 0, $row * 30, 300 + ($row * 37 % 900), 6)
    $g.DrawString("Sample line $row of the speed test picture. It holds no real information.", $font, [System.Drawing.Brushes]::Gainsboro, 20, $row * 30 + 6)
    $brush.Dispose()
}
$g.Dispose()
$memory = New-Object System.IO.MemoryStream
$bitmap.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png); $bitmap.Dispose()
$memory.Position = 0
[System.Windows.Clipboard]::SetImage([System.Windows.Media.Imaging.BitmapFrame]::Create($memory, 'None', 'OnLoad'))

$was = [VP]::GetForegroundWindow()
[VP]::Front($vs.MainWindowHandle); Start-Sleep -Milliseconds 500
if ([VP]::GetForegroundWindow() -ne $vs.MainWindowHandle) { 'VS Code did not come to the front; nothing was sent'; exit 1 }

# The add-on puts the cursor in Claude's box (a request without text).
$id = [guid]::NewGuid().ToString()
foreach ($old in 'request.json', 'ack.json') { Remove-Item (Join-Path $bridge $old) -Force -Confirm:$false -ErrorAction SilentlyContinue }
[System.IO.File]::WriteAllText((Join-Path $bridge 'request.json'), (@{ id = $id; text = ''; focusDelayMs = 150 } | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding $false))
$wait = [System.Diagnostics.Stopwatch]::StartNew()
while (-not (Test-Path (Join-Path $bridge 'ack.json')) -and $wait.ElapsedMilliseconds -lt 4000) { Start-Sleep -Milliseconds 30 }
if (-not (Test-Path (Join-Path $bridge 'ack.json'))) { 'The add-on did not answer; nothing was sent'; exit 1 }
Remove-Item (Join-Path $bridge 'ack.json') -Force -Confirm:$false -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 200
if ([VP]::GetForegroundWindow() -ne $vs.MainWindowHandle) { 'VS Code lost the front; nothing was sent'; exit 1 }

[VP]::CtrlV()
Start-Sleep -Milliseconds 1800          # Claude's box needs a moment to take the picture
if ([VP]::GetForegroundWindow() -ne $vs.MainWindowHandle) { 'VS Code lost the front after the paste; Enter was not pressed'; exit 1 }
$enterAt = [datetime]::UtcNow
[VP]::Key(0x0D)
Start-Sleep -Milliseconds 600
if ($was -ne $vs.MainWindowHandle -and $was -ne [IntPtr]::Zero) { [VP]::Front($was) }

Start-Sleep -Milliseconds 2500
try {
    if ($beforeImage) { [System.Windows.Clipboard]::SetImage($beforeImage) }
    elseif ($null -ne $beforeText -and $beforeText -ne '') { [System.Windows.Clipboard]::SetText($beforeText) }
    else { [System.Windows.Clipboard]::Clear() }
} catch { }

"Enter pressed in VS Code at $($enterAt.ToLocalTime().ToString('HH:mm:ss.fff'))"
"what the player read from Claude's record in the next 4 seconds (time, how old the line was, kind):"
foreach ($line in (Get-Content (Join-Path $dir 'lag.log') -Tail 60)) {
    $parts = $line.Trim() -split '\s+'
    try { $read = [datetime]::ParseExact($parts[0], 'HH:mm:ss.fff', $null) } catch { continue }
    $after = ($read - $enterAt.ToLocalTime()).TotalMilliseconds
    if ($after -ge -50 -and $after -le 4000) { "   $line    -> $([int]$after) ms after Enter" }
}
"slow moments noted by the player since then:"
Get-Content (Join-Path $dir 'slow.log') -Tail 6 | Where-Object { try { [datetime]::ParseExact(($_ -split '\s+')[0], 'yyyy-MM-ddTHH:mm:ss', $null) -ge $enterAt.ToLocalTime().AddSeconds(-1) } catch { $false } }
