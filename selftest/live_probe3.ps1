# Probe: the last 14 messages of the conversation as VS Code's window gives
# them, with the first words of each, to compare with what really happened.
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]
$walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
$scope = [System.Windows.Automation.TreeScope]
$vs = Get-Process Code | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like '*Visual Studio Code*' } | Select-Object -First 1
$c = $A::FromHandle($vs.MainWindowHandle).FindFirst($scope::Descendants, (New-Object System.Windows.Automation.PropertyCondition($A::NameProperty, 'Claude Code conversation')))
$isText = New-Object System.Windows.Automation.PropertyCondition($A::ControlTypeProperty, [System.Windows.Automation.ControlType]::Text)
$k = $walker.GetLastChild($c); $i = 0
while ($k -and $i -lt 14) {
    $words = ((@($k.FindAll($scope::Subtree, $isText)) | Select-Object -First 6 | ForEach-Object { $_.Current.Name }) -join ' ') -replace '\s+', ' '
    if ($words.Length -gt 95) { $words = $words.Substring(0, 95) }
    $r = $k.Current.BoundingRectangle
    "{0,2}. {1,-22} y={2,6} h={3,4}  {4}" -f $i, "'$($k.Current.Name)'", [int]$r.Y, [int]$r.Height, $words
    $k = $walker.GetPreviousSibling($k); $i++
}
