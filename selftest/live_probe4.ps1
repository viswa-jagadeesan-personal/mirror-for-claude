# Probe: every piece (of any kind, not only plain text) inside the newest
# file steps (Read, Edit, Write, Grep, Glob) as VS Code's window gives them,
# to see whether the file name can be read there.
param([int]$Messages = 14)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
$scope = [System.Windows.Automation.TreeScope]
$vs = Get-Process Code | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like '*Visual Studio Code*' } | Select-Object -First 1
$c = $A::FromHandle($vs.MainWindowHandle).FindFirst($scope::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, 'Claude Code conversation')))
if (-not $c) { 'conversation not found'; exit 1 }
$k = $walker.GetLastChild($c); $i = 0; $shown = @{}
while ($k -and $i -lt $Messages) {
    $label = "$($k.Current.Name)"
    if ($label -match '^Claude, (Read|Edit|Write|Grep|Glob)$' -and -not $shown[$label]) {
        $shown[$label] = $true
        "== $label  (class: $($k.Current.ClassName))"
        $n = 0
        foreach ($piece in @($k.FindAll($scope::Descendants, [System.Windows.Automation.Condition]::TrueCondition))) {
            $name = "$($piece.Current.Name)" -replace '\s+', ' '
            if ($name.Length -gt 90) { $name = $name.Substring(0, 90) }
            "   {0,-12} {1}" -f $piece.Current.ControlType.ProgrammaticName.Replace('ControlType.', ''), $name
            if (++$n -ge 14) { break }
        }
    }
    $k = $walker.GetPreviousSibling($k); $i++
}
