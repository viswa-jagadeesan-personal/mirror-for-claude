# Does the C# live-words reader read every kind of message exactly as the
# old PowerShell reader did? Goes through ALL messages in Claude's panel in
# VS Code (not just the newest), reads each one the old way (piece by piece,
# FindAll, as until 2026-11-06) and the new way (one cached request, C#), and
# compares label, state, link, parts and text. Replies are compared both as
# "the newest reply" (full text) and as an older message (first words).
# Exit code 0 = all the same.
param([string]$Leaf = 'Claude Mini Player', [int]$Max = 400)
$file = Join-Path (Split-Path $PSScriptRoot) 'mini_player.ps1'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$ast = [System.Management.Automation.Language.Parser]::ParseFile($file, [ref]$null, [ref]$null)
$src = $ast.Find({ param($n) $n -is [System.Management.Automation.Language.StringConstantExpressionAst] -and $n.Value -like '*namespace MiniPlayerLive*' }, $true).Value
if (-not ('MiniPlayerLive.Reader' -as [type])) { Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition $src }
$element = [System.Windows.Automation.AutomationElement]
$walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
$scope = [System.Windows.Automation.TreeScope]
$isText = New-Object System.Windows.Automation.PropertyCondition($element::ControlTypeProperty, [System.Windows.Automation.ControlType]::Text)
$isLink = New-Object System.Windows.Automation.PropertyCondition($element::ControlTypeProperty, [System.Windows.Automation.ControlType]::Hyperlink)
$isConversation = New-Object System.Windows.Automation.PropertyCondition($element::NameProperty, 'Claude Code conversation')
$windows = @(Get-Process Code -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like '*Visual Studio Code*' })
$window = $windows | Where-Object { $_.MainWindowTitle -like "*$Leaf*" } | Select-Object -First 1
if (-not $window) { $window = $windows | Select-Object -First 1 }
if (-not $window) { 'no VS Code window'; exit 2 }
# Every Claude panel open in the window (each chat tab), not only the first.
$containers = @($element::FromHandle($window.MainWindowHandle).FindAll($scope::Descendants, $isConversation))
if (-not $containers.Count) { 'Claude''s panel not found'; exit 2 }
"$($containers.Count) Claude panel(s) found"
$req = New-Object System.Windows.Automation.CacheRequest
foreach ($p in 'NameProperty', 'ClassNameProperty', 'ControlTypeProperty', 'RuntimeIdProperty', 'IsControlElementProperty') { $req.Add($element::$p) }
$req.TreeScope = $scope::Element -bor $scope::Descendants
$req.TreeFilter = [System.Windows.Automation.Automation]::RawViewCondition

# The old reading of one message (copied from mini_player.ps1 before 2026-11-06).
function OldItem($message, $label, $fullReply) {
    $text = ''; $parts = @()
    if ($fullReply) {
        $blocks = New-Object System.Collections.ArrayList
        $part = $walker.GetFirstChild($message)
        while ($part) {
            if ($part.Current.ControlType -eq [System.Windows.Automation.ControlType]::Group -and "$($part.Current.ClassName)" -notlike 'line*') {
                $block = $walker.GetFirstChild($part)
                while ($block) {
                    $words = (@($block.FindAll($scope::Subtree, $isText)) | ForEach-Object { $_.Current.Name }) -join ''
                    if ($words.Trim()) { [void]$blocks.Add($words.Trim()) }
                    $block = $walker.GetNextSibling($block)
                }
            }
            $part = $walker.GetNextSibling($part)
        }
        $text = $blocks -join "`n`n"
    }
    else {
        $pieces = @($message.FindAll($scope::Subtree, $isText))
        $some = New-Object System.Collections.ArrayList
        for ($n = 0; $n -lt $pieces.Count -and $n -lt 8; $n++) { [void]$some.Add($pieces[$n].Current.Name) }
        $text = $some -join ' '
        $parts = $some.ToArray()
    }
    $class = "$($message.Current.ClassName)"
    $state = if ($class -like '*dotFailure*') { 'failed' } elseif ($class -like '*dotSuccess*') { 'done' } elseif ($class -like '*dotProgress*') { 'running' } else { '' }
    $link = ''
    if ($label -in 'Claude, Read', 'Claude, Edit', 'Claude, Write') {
        $found = $message.FindFirst($scope::Descendants, $isLink)
        if ($found) { $link = "$($found.Current.Name)" }
    }
    @{ label = $label; text = "$text"; parts = $parts; state = $state; link = $link }
}
function Key($i) { "label=$($i.label)`nstate=$($i.state)`nlink=$($i.link)`nparts=$(@($i.parts | ForEach-Object { "[$_]" }) -join '')`ntext=$($i.text)" }

$kinds = @{}; $checked = 0; $bad = 0; $skipped = 0
foreach ($container in $containers) {
$message = $walker.GetLastChild($container); $here = 0
while ($message -and $here -lt $Max) {
    $here++
    $label = "$($message.Current.Name)"
    if ($label) {
        $ways = if ($label -eq 'Claude') { $true, $false } else { , $false }
        foreach ($full in $ways) {
            $cached = $message.GetUpdatedCache($req)
            $new = [MiniPlayerLive.Reader]::Item($cached, $label, $full)
            $old = OldItem $message $label $full
            $a = Key $old; $b = Key $new
            if ($a -ne $b) {
                # The panel may have changed between the two reads: try once more.
                Start-Sleep -Milliseconds 300
                $new = [MiniPlayerLive.Reader]::Item($message.GetUpdatedCache($req), $label, $full); $old = OldItem $message $label $full
                $a = Key $old; $b = Key $new
            }
            $kind = if ($label -eq 'Claude') { if ($full) { 'reply (full)' } else { 'reply (first words)' } } else { $label -replace '^Claude, ', '' }
            if (-not $kinds[$kind]) { $kinds[$kind] = @{ same = 0; diff = 0 } }
            $checked++
            if ($a -eq $b) { $kinds[$kind].same++ }
            else {
                $kinds[$kind].diff++; $bad++
                if ($bad -le 3) {
                    $at = 0; while ($at -lt $a.Length -and $at -lt $b.Length -and $a[$at] -eq $b[$at]) { $at++ }
                    $from = [Math]::Max(0, $at - 50)
                    "DIFFERENT ($kind) at letter ${at}:"
                    "  old: ...$($a.Substring($from, [Math]::Min(150, $a.Length - $from)) -replace '\s+', ' ')"
                    "  new: ...$($b.Substring($from, [Math]::Min(150, $b.Length - $from)) -replace '\s+', ' ')"
                }
            }
        }
    }
    else { $skipped++ }
    $message = $walker.GetPreviousSibling($message)
}
}
"checked $checked readings of messages ($skipped without a name skipped):"
$kinds.GetEnumerator() | Sort-Object Name | ForEach-Object { "  {0,-22} same {1,4}   different {2}" -f $_.Name, $_.Value.same, $_.Value.diff }
if ($bad) { "FAILED: $bad different"; exit 1 } else { 'ALL THE SAME'; exit 0 }
