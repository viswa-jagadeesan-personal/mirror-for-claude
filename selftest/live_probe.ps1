# Probe: how many Claude conversations does VS Code's window hold, and which
# one is the one on screen?
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
$vs = Get-Process Code | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like '*Visual Studio Code*' } | Select-Object -First 1
$root = $A::FromHandle($vs.MainWindowHandle)
$all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants,
    (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, 'Claude Code conversation')))
"conversations found: $($all.Count)"
$n = 0
foreach ($c in $all) {
    $n++
    $r = $c.Current.BoundingRectangle
    $kids = 0; $k = $walker.GetFirstChild($c); while ($k) { $kids++; $k = $walker.GetNextSibling($k) }
    $labels = @(); $k = $walker.GetLastChild($c); $i = 0
    while ($k -and $i -lt 4) { $labels += "'$($k.Current.Name)'"; $k = $walker.GetPreviousSibling($k); $i++ }
    "conversation $n`: offscreen=$($c.Current.IsOffscreen) empty-rect=$($r.IsEmpty) rect=$([int]$r.X),$([int]$r.Y) $([int]$r.Width)x$([int]$r.Height) children=$kids last: $($labels -join ', ')"
    # Its webview ancestors: is one of them hidden?
    $p = $walker.GetParent($c); $depth = 0; $trail = @()
    while ($p -and $depth -lt 12) { if ("$($p.Current.ClassName)" -match 'webview|overlay') { $pr = $p.Current.BoundingRectangle; $trail += "$($p.Current.ClassName -replace '\s+',' ') [offscreen=$($p.Current.IsOffscreen) $([int]$pr.Width)x$([int]$pr.Height)]" }; $p = $walker.GetParent($p); $depth++ }
    "     ancestors: $($trail -join '  <  ')"
}
