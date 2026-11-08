# Shortcuts anywhere for the browser player (started hidden by mirror_web.js
# while a page on this computer has them on; plain ASCII, no BOM).
# Holds Ctrl+Alt + M D S P Q V like the Windows player (features.ps1) and
# prints "key <letter>" for each press. A key another program holds (the
# Windows player, when it is open) is reported once as "taken: ..." and skipped.
# Ends by itself when its parent (mirror_web.js) is gone.
param([int]$Parent = 0)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System; using System.Runtime.InteropServices; using System.Windows.Forms;
namespace MirrorHot {
public class Keys : NativeWindow, IDisposable {
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
    static readonly char[] Letters = { 'M', 'D', 'S', 'P', 'Q', 'V' };
    public Keys() { CreateHandle(new CreateParams()); }
    public string Take() {
        string taken = "";
        for (int i = 0; i < Letters.Length; i++)
            if (!RegisterHotKey(Handle, 100 + i, 0x3 | 0x4000, (uint)Letters[i])) taken += Letters[i];   // Ctrl+Alt, no repeat
        return taken;
    }
    protected override void WndProc(ref Message m) {
        if (m.Msg == 0x0312) { int i = m.WParam.ToInt32() - 100; if (i >= 0 && i < Letters.Length) { Console.Out.WriteLine("key " + Letters[i]); Console.Out.Flush(); } }
        base.WndProc(ref m);
    }
    public void Dispose() { for (int i = 0; i < Letters.Length; i++) UnregisterHotKey(Handle, 100 + i); DestroyHandle(); }
}
}
'@
$k = New-Object MirrorHot.Keys
$taken = $k.Take()
if ($taken) { [Console]::Out.WriteLine("taken: Ctrl+Alt+$(($taken.ToCharArray()) -join ', Ctrl+Alt+') (another program has them)"); [Console]::Out.Flush() }
[Console]::Out.WriteLine('ready'); [Console]::Out.Flush()
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.Add_Tick({ if ($Parent -and -not (Get-Process -Id $Parent -ErrorAction SilentlyContinue)) { $k.Dispose(); [System.Windows.Forms.Application]::Exit() } })
$timer.Start()
[System.Windows.Forms.Application]::Run()
exit 0
