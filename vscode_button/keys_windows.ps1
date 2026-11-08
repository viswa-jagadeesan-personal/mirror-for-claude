# Used by the VS Code add-on on Windows when a message comes from the window
# player (mirror_web.js), whose own window is in front at that moment.
#   -Raise <title part> -Exe <program name>   bring that VS Code window forward
#   -Enter                                     press Enter in the window in front
#   -Serve                                     stay running, take orders on stdin (fast path)
#   -Key escape | shift+tab                    press that key (Stop / next mode)
param([string]$Raise = '', [string]$Exe = 'Code', [switch]$Enter, [switch]$Serve, [string]$Key = '')
# Compiled once into a small file: compiling takes about 2 s, loading 0.1 s.
$dll = Join-Path $env:TEMP 'mirror_keys_v2.dll'
if (-not (Test-Path $dll)) {
    Add-Type -OutputAssembly $dll -OutputType Library -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
namespace MirrorKeys {
public static class Native {
    public delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    public static IntPtr Find(HashSet<uint> pids, string part) {
        IntPtr found = IntPtr.Zero;
        EnumWindows((h, l) => {
            if (!IsWindowVisible(h)) return true;
            uint pid; GetWindowThreadProcessId(h, out pid);
            if (!pids.Contains(pid)) return true;
            var sb = new StringBuilder(512); GetWindowText(h, sb, 512);
            if (sb.ToString().ToLowerInvariant().Contains(part)) { found = h; return false; }
            return true;
        }, IntPtr.Zero);
        return found;
    }
}
}
'@
}
Add-Type -Path $dll
function Do-Raise([string]$part, [string]$exe) {
    $pids = New-Object 'System.Collections.Generic.HashSet[uint32]'
    foreach ($p in @(Get-Process -Name $exe -ErrorAction SilentlyContinue)) { [void]$pids.Add([uint32]$p.Id) }
    $h = [MirrorKeys.Native]::Find($pids, $part.ToLowerInvariant())
    if ($h -eq [IntPtr]::Zero) { return 'not found' }
    if ([MirrorKeys.Native]::IsIconic($h)) { [void][MirrorKeys.Native]::ShowWindow($h, 9) }
    # Windows lets a background program take the front only right after a key
    # press; a lone Alt press is the usual way (as in chats.ps1).
    [MirrorKeys.Native]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
    $ok = [MirrorKeys.Native]::SetForegroundWindow($h)
    [MirrorKeys.Native]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
    return ("raised " + $ok)
}
function Do-Enter {
    [MirrorKeys.Native]::keybd_event(0x0D, 0, 0, [UIntPtr]::Zero)
    [MirrorKeys.Native]::keybd_event(0x0D, 0, 2, [UIntPtr]::Zero)
    return 'enter'
}
# Escape stops Claude; Shift+Tab switches its mode (as in Claude's own box).
function Do-Key([string]$name) {
    switch ($name) {
        'escape' { [MirrorKeys.Native]::keybd_event(0x1B, 0, 0, [UIntPtr]::Zero); [MirrorKeys.Native]::keybd_event(0x1B, 0, 2, [UIntPtr]::Zero); return 'escape' }
        'shift+tab' {
            [MirrorKeys.Native]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero)
            [MirrorKeys.Native]::keybd_event(0x09, 0, 0, [UIntPtr]::Zero); [MirrorKeys.Native]::keybd_event(0x09, 0, 2, [UIntPtr]::Zero)
            [MirrorKeys.Native]::keybd_event(0x10, 0, 2, [UIntPtr]::Zero)
            return 'shift+tab'
        }
        default { return 'unknown' }
    }
}
# -Serve: stays running for the add-on and takes one order a line
# ("enter", or "raise<TAB>title part<TAB>program"), answering one line each.
# Starting PowerShell for every message cost 0.46 to 0.84 s here; an order
# to this helper takes a few ms.
if ($Serve) {
    [Console]::Out.WriteLine('ready'); [Console]::Out.Flush()
    while ($null -ne ($line = [Console]::In.ReadLine())) {
        $f = $line.Split("`t")
        $reply = switch ($f[0]) { 'enter' { Do-Enter } 'raise' { Do-Raise $f[1] $f[2] } 'key' { Do-Key $f[1] } 'ping' { 'pong' } default { 'unknown' } }
        [Console]::Out.WriteLine($reply); [Console]::Out.Flush()
    }
    exit 0
}
if ($Raise) {
    $r = Do-Raise $Raise $Exe
    Write-Output $r
    if ($r -eq 'not found') { exit 2 }
}
if ($Enter) { Write-Output (Do-Enter) }
if ($Key) { Write-Output (Do-Key $Key) }
# (Plain exit: [Environment]::Exit takes about 2.5 s here.)
exit 0
