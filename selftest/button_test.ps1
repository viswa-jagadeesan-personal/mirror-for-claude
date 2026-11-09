# Clicks the real "Mirror for Claude" button in VS Code's status bar with the mouse
# and times how long the player takes to be on screen. It also counts whether
# a click started any extra program.
#
# The mouse pointer moves and clicks for a few seconds; it is put back after.
# Nothing is clicked unless the spot under the pointer belongs to VS Code.
param([int]$Rounds = 5)

$dir = Split-Path $PSScriptRoot -Parent
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public static class Clicker {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  public struct RECT { public int L, T, R, B; }
  public struct POINT { public int X, Y; }
  // True when the process has a visible window larger than 200 x 200.
  public static bool Shown(uint wanted) {
    bool shown = false;
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == wanted && IsWindowVisible(h)) { RECT r; GetWindowRect(h, out r); if (r.R - r.L > 200 && r.B - r.T > 200) shown = true; }
      return true; }, IntPtr.Zero);
    return shown;
  }
  // The process that owns whatever is on screen at this point.
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  // PowerShell counts screen positions in "scaled" pixels (1536 x 864 on this
  // laptop's 1920 x 1080 screen at 125%), but the button's place is given in
  // real pixels. This makes the calls below count in real pixels too. Without
  // it the click lands in the wrong place (it went to the screen's corner).
  public static void RealPixels() { SetThreadDpiAwarenessContext((IntPtr)(-4)); }
  public static void MoveTo(int x, int y) { RealPixels(); SetCursorPos(x, y); }
  public static uint OwnerAt(int x, int y) {
    RealPixels();
    POINT p; p.X = x; p.Y = y;
    IntPtr h = GetAncestor(WindowFromPoint(p), 2);
    uint pid; GetWindowThreadProcessId(h, out pid); return pid;
  }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  public static IntPtr Front() { return GetForegroundWindow(); }
  // A tap of the Alt key lets one program bring another to the front.
  public static void BringForward(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);
    keybd_event(0x12, 0, 0, UIntPtr.Zero); SetForegroundWindow(h); keybd_event(0x12, 0, 2, UIntPtr.Zero);
  }
  public static void Click() { mouse_event(2, 0, 0, 0, UIntPtr.Zero); mouse_event(4, 0, 0, 0, UIntPtr.Zero); }
}
'@

function PlayerProcess {
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
        Where-Object { $_.CommandLine -match 'mini_player\.ps1' -and $_.CommandLine -notmatch 'mini_player_rig' }
}
function WaitFor([bool]$wanted, [uint32]$id, [int]$limit = 8000) {
    $w = [System.Diagnostics.Stopwatch]::StartNew()
    while ($w.ElapsedMilliseconds -lt $limit) {
        if ([Clicker]::Shown($id) -eq $wanted) { return $w.ElapsedMilliseconds }
        Start-Sleep -Milliseconds 5
    }
    return -1
}

$player = PlayerProcess | Select-Object -First 1
if (-not $player) { 'The player is not running. Start it first.'; return }
$playerId = [uint32]$player.ProcessId

# Find the button. VS Code only describes its buttons to other programs once
# it has been asked, so the first tries can come back empty.
$vs = Get-Process Code | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like '*Visual Studio Code*' } | Select-Object -First 1
if (-not $vs) { 'No VS Code window found.'; return }
$vsIds = @(Get-Process Code | ForEach-Object { [uint32]$_.Id })
$root = [System.Windows.Automation.AutomationElement]::FromHandle($vs.MainWindowHandle)
$button = $null
foreach ($try in 1..12) {
    $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    foreach ($element in $all) {
        $name = "$($element.Current.Name)"
        if ($name -like '*Mirror for Claude*' -and $name -notlike '*Float*' -and -not $element.Current.BoundingRectangle.IsEmpty -and $element.Current.BoundingRectangle.Height -lt 40) { $button = $element; break }
    }
    if ($button) { break }
    Start-Sleep -Milliseconds 700
}
if (-not $button) { 'Could not find the Mirror button in VS Code''s status bar.'; return }
$box = $button.Current.BoundingRectangle
$x = [int]($box.X + $box.Width / 2); $y = [int]($box.Y + $box.Height / 2)
"button found at $x, $y (size $([int]$box.Width) x $([int]$box.Height))"
# (Only on the status bar's own row: the words also appear in the chat.)
$float = $false
foreach ($element in $all) {
    $place = $element.Current.BoundingRectangle
    if ("$($element.Current.Name)" -like '*Float Claude*' -and -not $place.IsEmpty -and [Math]::Abs($place.Y - $box.Y) -lt 8 -and $place.Height -lt 40) { $float = $true }
}
"Float Claude button still in the status bar: $float"

[Clicker]::RealPixels()
$startAt = New-Object Clicker+POINT
[void][Clicker]::GetCursorPos([ref]$startAt)
# VS Code has to be in front for its button to be clicked. The window that
# was in front is put back at the end.
$wasInFront = [Clicker]::Front()
[Clicker]::BringForward($vs.MainWindowHandle)
Start-Sleep -Milliseconds 600
$results = @()
try {
    foreach ($round in 1..$Rounds) {
        # Odd rounds start with the player hidden, even rounds with it showing.
        $startHidden = ($round % 2 -eq 1)
        if ($startHidden) { [System.IO.File]::WriteAllText("$dir\hide.signal", 'x'); [void](WaitFor $false $playerId) }
        Start-Sleep -Milliseconds 700
        $owner = [Clicker]::OwnerAt($x, $y)
        if ($vsIds -notcontains $owner) {
            $who = (Get-Process -Id $owner -ErrorAction SilentlyContinue).Name
            $results += "round ${round}: SKIPPED, the button is covered by '$who' (process $owner$(if ($owner -eq $playerId) { ', the player itself' }))"
            continue
        }
        $before = @(Get-Process powershell -ErrorAction SilentlyContinue).Count
        [Clicker]::MoveTo($x - 6, $y - 3); Start-Sleep -Milliseconds 60
        [Clicker]::MoveTo($x, $y); Start-Sleep -Milliseconds 120
        $watch = [System.Diagnostics.Stopwatch]::StartNew()
        [Clicker]::Click()
        $shown = if ($startHidden) { WaitFor $true $playerId 6000 } else { 0 }
        $took = $watch.ElapsedMilliseconds
        # Did the click start another PowerShell? Watch for a second and a half.
        $extra = 0
        while ($watch.ElapsedMilliseconds -lt 1500) { $extra = [Math]::Max($extra, @(Get-Process powershell -ErrorAction SilentlyContinue).Count - $before); Start-Sleep -Milliseconds 40 }
        $results += "round ${round}: started $(if ($startHidden) { 'hidden' } else { 'showing' }); " +
            $(if (-not $startHidden) { "still showing: $([Clicker]::Shown($playerId))" } elseif ($shown -ge 0) { "on screen $took ms after ONE click" } else { 'NOT on screen after 6 s' }) +
            "; extra programs started: $extra; players running: $(@(PlayerProcess).Count)"
    }
}
finally {
    [Clicker]::MoveTo($startAt.X, $startAt.Y)
    # Never leave the player hidden behind.
    [System.IO.File]::WriteAllText("$dir\unhide.signal", 'x')
    if ($wasInFront -ne [IntPtr]::Zero -and $wasInFront -ne $vs.MainWindowHandle) { [Clicker]::BringForward($wasInFront) }
}
$results
'--- what the add-on and the player noted ---'
Get-Content "$dir\bridge\log.txt" -Tail ($Rounds * 2 + 2) | Where-Object { $_ -match 'open:|show:' } | ForEach-Object { ($_ -split ' ', 2)[1] }
