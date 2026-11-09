# Phase 2 "understand at a glance" for the Windows window (dot-sourced by
# mini_player.ps1 after welcome.ps1). Plain ASCII, no BOM; symbols are
# [char] / ConvertFromUtf32 codes. Same words and keys as plain.js (the
# browser and the terminal), translated with Tr:
# - a plain status line above the conversation ("Claude needs you" pulses and
#   brings the question box into view; "Failed" says why);
# - friendly step names with an impact sign (setting expertView = tool names);
# - the finished bar: Done . 3 files changed . [See changes] [Undo all] [Copy reply];
# - money in the chosen currency and the weekly forecast in the smart line
#   (smart.js status brings both, as `plain`).

$plainIcon = @{
    read = [char]::ConvertFromUtf32(0x1F441); change = [string][char]0x270F; command = [string][char]0x25B6
    internet = [char]::ConvertFromUtf32(0x1F310); risky = [string][char]0x26A0
    working = [string][char]0x23F3; needs = [string][char]0x2753; failed = [string][char]0x26A0; done = [string][char]0x2705; waiting = [char]::ConvertFromUtf32(0x1F4AC)
}
$plainLeaf = { param($p) $s = "$p".Trim() -replace '[\\/]+$', ''; if (-not $s) { return '' }; ($s -split '[\\/]')[-1] }
$plainShort = { param($s, $n) $s = ("$s" -replace '\s+', ' ').Trim(); if ($s.Length -gt $n) { $s.Substring(0, $n - 1) + [char]0x2026 } else { $s } }
# Fill-ins stay as they are (file names, Claude's words); only a day name and a time of day are words to translate.
$plainFill = { param($key, $vars) $out = Tr $key; foreach ($k in $vars.Keys) { $v = "$($vars[$k])"; if ($k -in 'day', 'part') { $v = Tr $v }; $out = $out.Replace('{' + $k + '}', $v) }; $out }
$plainHost = { param($u) try { ([Uri]"$u").Host -replace '^www\.', '' } catch { & $plainShort $u 40 } }

# A step in plain words (the same keys as plain.js stepWords).
$plainStep = {
    param($item)
    $n = "$($item.name)"; $f = & $plainLeaf $item.input
    switch -regex ($n) {
        '^(Read|NotebookRead)$' { return & $plainFill 'Reading {file}' @{ file = $f } }
        '^(Edit|MultiEdit|NotebookEdit)$' { return & $plainFill 'Changing {file}' @{ file = $f } }
        '^Write$' { return & $plainFill 'Writing {file}' @{ file = $f } }
        '^(Bash|PowerShell)$' { if ("$($item.text)") { return & $plainFill 'Running: {what}' @{ what = (& $plainShort $item.text 80) } } else { return (Tr 'Running a command') } }
        '^Grep$' { return & $plainFill 'Searching the files for "{what}"' @{ what = (& $plainShort $item.input 40) } }
        '^(Glob|LS)$' { return & $plainFill 'Looking for files: {what}' @{ what = (& $plainShort $item.input 40) } }
        '^WebFetch$' { return & $plainFill 'Reading the web page {site}' @{ site = (& $plainHost $item.input) } }
        '^WebSearch$' { return & $plainFill 'Searching the web for "{what}"' @{ what = (& $plainShort $item.input 50) } }
        '^TodoWrite$' { return (Tr 'Updating its to-do list') }
        '^AskUserQuestion$' { return (Tr 'Asking you a question') }
        '^(Task|Agent)$' { return & $plainFill 'Starting a helper: {what}' @{ what = (& $plainShort $item.text 50) } }
        '^ExitPlanMode$' { return (Tr 'Showing you its plan') }
        default { return & $plainFill 'Using {x}' @{ x = $n } }
    }
}
# What the step does (risky steps are also warned about by guard_hook.js as they come).
$plainNetCmd = '\b(curl|wget|Invoke-WebRequest|iwr|Invoke-RestMethod|irm|npm\s+(i|install|publish)|pip\s+install|git\s+(push|pull|fetch|clone)|ssh|scp)\b'
$plainImpact = {
    param($item)
    $n = "$($item.name)"
    if ($n -in 'WebFetch', 'WebSearch') { return @{ kind = 'internet'; label = 'Internet'; why = (& $plainFill 'Reaches the internet ({site}). Nothing on your computer changes.' @{ site = $(if ($n -eq 'WebFetch') { & $plainHost $item.input } else { 'web search' }) }) } }
    if ($n -in 'Bash', 'PowerShell') {
        if ("$($item.input)" -match $plainNetCmd) { return @{ kind = 'internet'; label = 'Internet'; why = (Tr 'Runs a command that reaches the internet.') } }
        return @{ kind = 'command'; label = 'Command'; why = (Tr 'Runs a command on your computer.') }
    }
    if ($n -in 'Edit', 'MultiEdit', 'NotebookEdit', 'Write') { return @{ kind = 'change'; label = 'Changes files'; why = (& $plainFill 'Changes {file} on your computer. Undo can put it back.' @{ file = (& $plainLeaf $item.input) }) } }
    if ($n -in 'Read', 'NotebookRead', 'Grep', 'Glob', 'LS') { return @{ kind = 'read'; label = 'Reading'; why = (Tr 'Only looks; nothing is changed.') } }
    $null
}
$plainExpert = { [bool]($script:smartStatus -and $script:smartStatus.plain -and $script:smartStatus.plain.expert) }
# Used by the conversation drawing (mini_player.ps1): the row's label, or $null for the tool name.
$plainLabel = {
    param($item)
    if (& $plainExpert) { return $null }
    $im = & $plainImpact $item
    @{ text = (& $plainStep $item); icon = $(if ($im) { $plainIcon[$im.kind] } else { '' }); tip = $(if ($im) { (Tr $im.label) + ': ' + $im.why } else { '' }) }
}

# ---------------------------------------------------------------- the status line
$plainBar = New-Object System.Windows.Controls.Border
$plainBar.Background = & $featBrush '#FF2A2A2B'; $plainBar.BorderBrush = & $featBrush '#FF3A3A3A'; $plainBar.BorderThickness = '0,0,0,1'
$plainBar.Padding = '12,5,12,5'; $plainBar.Visibility = 'Collapsed'; $plainBar.Name = 'LangSkip'
$plainBarText = New-Object System.Windows.Controls.TextBlock
$plainBarText.FontSize = 12; $plainBarText.TextTrimming = 'CharacterEllipsis'; $plainBarText.Name = 'LangSkip'
$plainBarIcon = New-Object System.Windows.Documents.Run; $plainBarIcon.FontFamily = 'Segoe UI Emoji'
$plainBarWords = New-Object System.Windows.Documents.Run
[void]$plainBarText.Inlines.Add($plainBarIcon); [void]$plainBarText.Inlines.Add(' '); [void]$plainBarText.Inlines.Add($plainBarWords)
$plainBar.Child = $plainBarText
[System.Windows.Automation.AutomationProperties]::SetLiveSetting($plainBarText, 'Polite')
$plainPulse = New-Object System.Windows.Media.Animation.DoubleAnimation(1.0, 0.55, [TimeSpan]::FromMilliseconds(600))
$plainPulse.AutoReverse = $true; $plainPulse.RepeatBehavior = [System.Windows.Media.Animation.RepeatBehavior]::Forever
$plainBar.Add_MouseLeftButtonUp({
        if ($script:plainKind -eq 'needs') { try { if ($permBox -and $permBox.Visibility -eq 'Visible') { $permBox.BringIntoView() } elseif ($ui.QuestionScroll.Visibility -eq 'Visible') { $ui.QuestionScroll.BringIntoView() } } catch { } }
        elseif ($script:plainKind -eq 'failed') { & $say $plainBarWords.Text }
    })

# ---------------------------------------------------------------- the finished bar
$plainFin = New-Object System.Windows.Controls.Border
$plainFin.Background = & $featBrush '#FF2A2A2B'; $plainFin.BorderBrush = & $featBrush '#FF3A3A3A'; $plainFin.BorderThickness = '0,0,0,1'
$plainFin.Padding = '12,6,8,6'; $plainFin.Visibility = 'Collapsed'
$plainFinPanel = New-Object System.Windows.Controls.WrapPanel
$plainFinText = New-Object System.Windows.Controls.TextBlock; $plainFinText.Foreground = & $featBrush '#FF8FD9A8'; $plainFinText.FontSize = 12; $plainFinText.VerticalAlignment = 'Center'; $plainFinText.Margin = '0,0,10,0'; $plainFinText.Name = 'LangSkip'
[void]$plainFinPanel.Children.Add($plainFinText)
$plainFinButtons = @{}
foreach ($a in @(@('changes', 'See changes'), @('undo', 'Undo all'), @('copy', 'Copy reply'))) {
    $b = New-Object System.Windows.Controls.Button
    $b.Content = $a[1]; $b.Tag = $a[0]; $b.Margin = '0,2,6,2'; $b.Padding = '9,2'; $b.FontSize = 12; $b.Cursor = 'Hand'
    $b.Background = & $featBrush '#FF3C3C3C'; $b.Foreground = & $featBrush '#FFCCCCCC'; $b.BorderBrush = & $featBrush '#FF474747'
    $b.Add_Click({
            param($sender, $e)
            switch ("$($sender.Tag)") {
                'changes' { try { & $parOpenChanges } catch { & $say "$_" } }
                'undo' { try { & $smartOpenUndo } catch { & $say "$_" } }
                'copy' {
                    $last = @($script:chat | Where-Object { $_.kind -eq 'claude' }) | Select-Object -Last 1
                    if ($last) { try { [System.Windows.Clipboard]::SetText("$($last.text)"); & $say (Tr 'Reply copied') } catch { & $say (Tr 'Could not copy') } }
                }
            }
        })
    $plainFinButtons[$a[0]] = $b
    [void]$plainFinPanel.Children.Add($b)
}
$plainFin.Child = $plainFinPanel
try { [void]$chatsHolder.Children.Add($plainBar); [void]$chatsHolder.Children.Add($plainFin) } catch { & $featNote "plain bars could not be placed: $_" }

$script:plainKind = ''; $script:plainShown = ''
$plainRender = {
    $chat = @($script:chatsList | Where-Object { "$($_.path)" -eq "$($live.path)" }) | Select-Object -First 1
    $state = if ($chat) { "$($chat.state)" } else { '' }
    $asking = ($permBox -and $permBox.Visibility -eq 'Visible') -or ($script:question -and -not $script:answered)
    if ($asking) { $state = 'approval' }
    if ($script:sampleOn) { $state = '' }
    $s = $script:smartStatus
    $min = if ($s -and $s.task) { [int]$s.task.minutes } else { 0 }
    $lastTool = @($script:chat | Where-Object { $_.kind -eq 'tool' }) | Select-Object -Last 1
    $what = if ($lastTool) { & $plainStep $lastTool } elseif ($chat) { "$($chat.activity)" } else { '' }
    $kind = ''; $words = ''
    switch ($state) {
        'working' { $kind = 'working'; $words = if ($what) { if ($min -gt 0) { & $plainFill ('Working: {what} ' + [char]0x00B7 + ' {n} min') @{ what = (& $plainShort $what 60); n = $min } } else { & $plainFill 'Working: {what}' @{ what = (& $plainShort $what 60) } } } elseif ($min -gt 0) { & $plainFill ('Working ' + [char]0x00B7 + ' {n} min') @{ n = $min } } else { Tr 'Working' } }
        'compacting' { $kind = 'working'; $words = Tr "Tidying up the chat's memory" }
        'approval' { $kind = 'needs'; $words = Tr 'Claude needs you' }
        'failed' { $kind = 'failed'; $words = & $plainFill 'Failed: {why}' @{ why = (& $plainShort $(if ("$($chat.error)") { $chat.error } else { 'see why' }) 70) } }
        'done' { $kind = 'done'; $words = if ($min) { & $plainFill 'Done in {n} min' @{ n = $min } } else { Tr 'Done' } }
        'waiting' { $kind = 'waiting'; $words = Tr 'Your turn' }
    }
    $key = "$kind|$words"
    if ($key -ne $script:plainShown) {
        $script:plainShown = $key; $script:plainKind = $kind
        if (-not $kind) { $plainBar.Visibility = 'Collapsed' }
        else {
            $plainBarIcon.Text = $plainIcon[$kind]; $plainBarWords.Text = $words
            $plainBarText.Foreground = & $featBrush $(switch ($kind) { 'needs' { '#FFF2C14E' } 'failed' { '#FFF48771' } 'done' { '#FF8FD9A8' } default { '#FFCCCCCC' } })
            $plainBarText.FontWeight = $(if ($kind -eq 'needs') { 'SemiBold' } else { 'Normal' })
            $plainBar.Cursor = $(if ($kind -in 'needs', 'failed') { 'Hand' } else { $null })
            $plainBar.ToolTip = $(if ($kind -eq 'needs') { Tr 'Click to go to the question' } elseif ($kind -eq 'failed') { Tr 'Click to see why' } else { $null })
            $reduced = -not [System.Windows.SystemParameters]::ClientAreaAnimation
            if ($kind -eq 'needs' -and -not $reduced) { $plainBarText.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $plainPulse) }
            else { $plainBarText.BeginAnimation([System.Windows.UIElement]::OpacityProperty, $null); $plainBarText.Opacity = 1 }
            $plainBar.Visibility = 'Visible'
        }
    }
    # The finished bar (smart.js status: plain.finished), only while the chat is not working.
    $f = if ($s -and $s.plain -and $state -ne 'working' -and -not $script:sampleOn) { $s.plain.finished } else { $null }
    if ($f) {
        $plainFinText.Text = $plainIcon.done + ' ' + ((@($f.bits) | ForEach-Object { $v = @{}; if ($_.vars) { foreach ($p in $_.vars.PSObject.Properties) { $v[$p.Name] = $p.Value } }; & $plainFill $_.key $v }) -join " $([char]0x00B7) ")
        foreach ($k in $plainFinButtons.Keys) { $plainFinButtons[$k].Visibility = $(if (@($f.actions) -contains $k) { 'Visible' } else { 'Collapsed' }); $plainFinButtons[$k].Content = Tr $(switch ($k) { 'changes' { 'See changes' } 'undo' { 'Undo all' } 'copy' { 'Copy reply' } }) }
        $plainFin.Visibility = 'Visible'
    } else { $plainFin.Visibility = 'Collapsed' }
}
$plainTimer = New-Object System.Windows.Threading.DispatcherTimer
$plainTimer.Interval = [TimeSpan]::FromMilliseconds(500)
$plainTimer.Add_Tick({ try { & $plainRender } catch { & $featNote "plain line: $_" } })
$plainTimer.Start()

# ---------------------------------------------------------------- money and the forecast
$plainMoneyReal = $smartMoney
$smartMoney = {
    param($n)
    $m = if ($script:smartStatus -and $script:smartStatus.plain) { $script:smartStatus.plain.money } else { $null }
    $usd = [double]$n
    $us = 'US$' + $usd.ToString('0.00', [System.Globalization.CultureInfo]::InvariantCulture)
    if (-not $m -or "$($m.currency)" -eq 'USD' -or -not [double]$m.rate) { return '$' + $usd.ToString('0.00', [System.Globalization.CultureInfo]::InvariantCulture) }
    $v = $usd * [double]$m.rate
    if (-not $script:plainCurCulture) { $script:plainCurCulture = @{} }
    try {
        $ri = $script:plainCurCulture["$($m.currency)"]
        if (-not $ri) { $ri = [System.Globalization.CultureInfo]::GetCultures([System.Globalization.CultureTypes]::SpecificCultures) | Where-Object { try { (New-Object System.Globalization.RegionInfo($_.Name)).ISOCurrencySymbol -eq "$($m.currency)" } catch { $false } } | Select-Object -First 1; $script:plainCurCulture["$($m.currency)"] = $ri }
        $sym = (New-Object System.Globalization.RegionInfo($ri.Name)).CurrencySymbol
        $txt = $sym + $v.ToString($(if ($v -ge 100 -or "$($m.currency)" -eq 'JPY') { '#,0' } else { '#,0.00' }), $ri)
    } catch { $txt = "$($m.currency) " + $v.ToString('0.00') }
    "$txt ($us)"
}
# The weekly forecast, under the weekly bar (usage.ps1), only when there is something to warn about.
$plainForecast = New-Object System.Windows.Controls.TextBlock
$plainForecast.FontSize = 11; $plainForecast.TextWrapping = 'Wrap'; $plainForecast.Margin = '12,0,12,6'; $plainForecast.Visibility = 'Collapsed'; $plainForecast.Name = 'LangSkip'
try { if ($usageHolder) { [void]$usageHolder.Children.Add($plainForecast) } } catch { & $featNote "forecast line: $_" }
$plainShowForecast = {
    $s = $script:smartStatus
    $fc = if ($s -and $s.plain) { $s.plain.forecast } else { $null }
    if (-not $fc -or "$($fc.level)" -eq 'ok' -or ($usageHolder -and $usageHolder.Visibility -ne 'Visible')) { $plainForecast.Visibility = 'Collapsed'; return }
    $v = @{}; if ($fc.vars) { foreach ($p in $fc.vars.PSObject.Properties) { $v[$p.Name] = $p.Value } }
    $plainForecast.Text = & $plainFill $fc.key $v
    $plainForecast.Foreground = & $featBrush $(if ("$($fc.level)" -in 'soon', 'over') { '#FFF2C14E' } else { '#FF9A9A9A' })
    $plainForecast.Visibility = 'Visible'
}
$plainShowReal = $smartShow
$smartShow = { & $plainShowReal; & $plainShowForecast }
