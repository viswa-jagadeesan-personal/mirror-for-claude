# Probe: what can be read from VS Code's window has stopped following the
# conversation. Which request makes VS Code bring it up to date again?
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class Kids {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder t, int c);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("oleacc.dll")] public static extern int AccessibleObjectFromWindow(IntPtr h, uint id, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out object acc);
  public static List<string> List(IntPtr parent) {
    var r = new List<string>();
    EnumChildWindows(parent, (h, l) => { var sb = new StringBuilder(100); GetClassName(h, sb, 100); r.Add(h.ToInt64() + "|" + sb); return true; }, IntPtr.Zero);
    return r;
  }
  public static int Touch(IntPtr h) { Guid iid = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71"); object acc; return AccessibleObjectFromWindow(h, 0xFFFFFFFC, ref iid, out acc); }
}
'@
$A = [System.Windows.Automation.AutomationElement]
$walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
$scope = [System.Windows.Automation.TreeScope]
$vs = Get-Process Code | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like '*Visual Studio Code*' } | Select-Object -First 1
$isText = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Text)
function Tail($note) {
    $c = $A::FromHandle($vs.MainWindowHandle).FindFirst($scope::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, 'Claude Code conversation')))
    if (-not $c) { Write-Host "$note`: conversation not found"; return }
    $k = $walker.GetPreviousSibling($walker.GetLastChild($c))
    $words = ((@($k.FindAll($scope::Subtree, $isText)) | Select-Object -First 5 | ForEach-Object { $_.Current.Name }) -join ' ') -replace '\s+', ' '
    if ($words.Length -gt 80) { $words = $words.Substring(0, 80) }
    Write-Host "$note`: newest = '$($k.Current.Name)'  $words"
}
Tail 'before'
$children = [Kids]::List($vs.MainWindowHandle)
Write-Host "child windows: $(($children | ForEach-Object { ($_ -split '\|')[1] } | Group-Object | ForEach-Object { "$($_.Name) x$($_.Count)" }) -join ', ')"
foreach ($child in $children) {
    $h = [IntPtr][long]($child -split '\|')[0]
    [void][Kids]::Touch($h)                                   # the old accessibility request
    try { $e = $A::FromHandle($h); [void]$walker.GetFirstChild($e) } catch { }   # the newer one
}
Start-Sleep -Milliseconds 1500
Tail 'after asking every child window'
Start-Sleep -Seconds 3
Tail 'three seconds later'
