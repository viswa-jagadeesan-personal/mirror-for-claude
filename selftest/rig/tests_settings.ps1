# Every setting of the Settings window, one by one, on the TEST copy:
#   change its control to a value that is not the default, press Save, then
#   settings.json has the new value, the player uses it at once, the window
#   shows it again when opened afresh, and a secret is shown only as "set";
#   settings you can see change the window (theme, view, text size, font,
#   screen-share blur, button names, usage bar);
#   then Reset to defaults + Save puts every non-text setting back.
# -Rounds N repeats the whole pass.
param([switch]$ShowPass, [int]$Rounds = 1)
. (Join-Path $PSScriptRoot 'lib.ps1')
function RigT([string]$code, [int]$ms = 30000) { (Rig $code $ms).Trim() }
$script:showPass = [bool]$ShowPass
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$cat = Get-Content (Join-Path $repo 'catalog.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
$errBefore = if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 }
$featLog = Join-Path $script:rigHome 'features.log'
$featBefore = if (Test-Path $featLog) { (Get-Item $featLog).Length } else { 0 }
$sf = RigT '$featSettingsPath'
$before = if (Test-Path $sf) { [System.IO.File]::ReadAllText($sf) } else { '' }

# A test value that is not the default, as PowerShell text, and the value expected in settings.json.
$special = @{
    ntfy = "'rig-test-topic'"; webhookUrl = "'https://example.invalid/rig-hook'"; autoContinueText = "'keep going (rig)'"
    remoteHostname = "'rig.example.invalid'"; remoteTunnelToken = "'rigtoken1234567890'"
    quietFrom = "'21:15'"; quietTo = "'06:45'"; capWeekly = "'70'"; capFiveHour = "'55'"; capDaily = "'40'"
    stuckMinutes = "'17'"; blockBudgetUsd = "'25'"; remotePort = "'47999'"; contextWarn = "'90'"
    theme = "'light'"; view = "'compact'"; textScale = "'1.5'"; language = "'de'"; speechModel = "'device'"; browser = "'system'"; currency = "'EUR'"; chatList = "'off'"
    extraProjects = "@('D:\rig\projects')"
}
$expect = @{ capWeekly = '70'; capFiveHour = '55'; capDaily = '40'; stuckMinutes = '17'; blockBudgetUsd = '25'; remotePort = '47999'; contextWarn = '0.9'; textScale = '1.5' }
# Changing these would start or stop things outside the test copy (global keys): kept as they are, still saved and read back.
$keepAsIs = @('hotkeys')
function Norm($v) {
    if ($null -eq $v) { return '' }
    if ($v -is [bool]) { return $(if ($v) { 'true' } else { 'false' }) }
    if ($v -is [System.Array] -or ($v -is [System.Collections.IEnumerable] -and $v -isnot [string])) { return '[' + ((@($v) | ForEach-Object { "$_" } | Sort-Object) -join '|') + ']' }
    "$v"
}
function TestValue($s) {
    $k = "$($s.key)"
    if ($special.ContainsKey($k)) { return $special[$k] }
    switch ("$($s.type)") {
        'bool' { if ($s.default) { return '$false' } else { return '$true' } }
        'flag' { return "'$($s.on)'" }
        'choice' { $c = @($s.choices | Where-Object { "$($_.v)" -ne "$($s.default)" })[0]; return "'$($c.v)'" }
        'multi' { $all = @($s.choices | ForEach-Object { "$($_.v)" }); $d = @($s.default); $pick = if ($d.Count -lt $all.Count) { $all } else { @($all[0]) }; return '@(' + (($pick | ForEach-Object { "'$_'" }) -join ',') + ')' }
        'lines' { return "@('rig line one ($k)','rig line two')" }
        default { return "'rig-$k'" }
    }
}
function Expected($s, $psValue) {
    $k = "$($s.key)"
    if ($expect.ContainsKey($k)) { return $expect[$k] }
    $x = Invoke-Expression $psValue
    if ("$($s.type)" -in 'multi', 'lines') { return '[' + ((@($x) | ForEach-Object { "$_" } | Sort-Object) -join '|') + ']' }
    Norm $x
}

# Sets one control the way a person would (same rules as the window's own fill).
$setCtl = '$setCtl = { param($w, $s, $v) $el = $w.FindName("$($s.win)"); switch ("$($s.type)") { "bool" { $el.IsChecked = [bool]$v } "flag" { $el.IsChecked = ("$v" -eq "$($s.on)") } { $_ -in "choice", "language" } { $hit = $false; foreach ($it in $el.Items) { if ("$($it.Tag)" -eq "$v") { $el.SelectedItem = $it; $hit = $true } }; if (-not $hit) { throw "no choice $v" } } "multi" { foreach ($c in $el.Children) { $c.IsChecked = @($v) -contains "$($c.Tag)" } } "lines" { $el.Text = (@($v) -join "`r`n") } default { $el.Text = "$v" } } }; '
# What a look of the window is now (for the settings you can see).
$look = '"$($window.Content.Background)|$($ui.ClaudeBox.Visibility)|$(if ($window.Content.LayoutTransform -is [System.Windows.Media.ScaleTransform]) { $window.Content.LayoutTransform.ScaleX } else { 1 })|$($window.FontFamily)|$(@(& $accessParts | Where-Object { $_.Effect }).Count)|$($featLabels.Visibility)|$($usageStrip.Visibility)"'

for ($round = 1; $round -le $Rounds; $round++) {
    $pre = if ($Rounds -gt 1) { "round $round, " } else { '' }
    # Start from the defaults.
    [System.IO.File]::WriteAllText($sf, '{}', $script:utf8); RigT '& $featLoad; & $parApplySaved; "ok"' | Out-Null
    $base = (RigT $look) -split '\|'
    $bad = New-Object System.Collections.ArrayList
    $times = New-Object System.Collections.ArrayList; $slow = New-Object System.Collections.ArrayList
    foreach ($s in $cat.settings) {
        $k = "$($s.key)"
        $v = if ($keepAsIs -contains $k) { if ($s.default) { '$true' } else { '$false' } } else { TestValue $s }
        $want = Expected $s $v
        $sw = [System.Diagnostics.Stopwatch]::StartNew()
        $r = RigT ($setCtl + '$s = @($script:parCatalog.settings | Where-Object { $_.key -eq "' + $k + '" })[0]; if ($script:featSetWin) { $script:featSetWin.Close() }; & $featOpenSettings; $w = $script:featSetWin; & $setCtl $w $s (' + $v + '); $t = [System.Diagnostics.Stopwatch]::StartNew(); & $parSaveSettings; $t.Stop(); $m = "$($w.FindName("SetMsg").Text)"; if ($w.IsVisible) { "NOT SAVED: $m" } else { "saved|$($t.ElapsedMilliseconds)" }')
        $sw.Stop(); $ms = if ($r -match '^saved\|(\d+)$') { [int]$Matches[1]; $r = "saved" } else { $sw.ElapsedMilliseconds }; [void]$times.Add($ms); [void]$slow.Add("$k=$ms")
        if ($r -ne 'saved') { [void]$bad.Add("$k save -> $r"); continue }
        $file = [System.IO.File]::ReadAllText($sf) | ConvertFrom-Json
        $got = Norm $file.$k
        if ($got -ne $want) { [void]$bad.Add("$k in settings.json: '$got', expected '$want'") }
        $live = RigT ('$x = $script:featCfg["' + $k + '"]; if ($x -is [bool]) { if ($x) { "true" } else { "false" } } elseif ($x -is [System.Collections.IEnumerable] -and $x -isnot [string]) { "[" + ((@($x) | ForEach-Object { "$_" } | Sort-Object) -join "|") + "]" } else { "$x" }')
        if ($live -ne $want) { [void]$bad.Add("$k in the player: '$live', expected '$want'") }
        # Opened afresh, the window shows the saved value (a secret only as "set").
        $shown = RigT ('$s = @($script:parCatalog.settings | Where-Object { $_.key -eq "' + $k + '" })[0]; & $featOpenSettings; $p = & $parReadWindow $script:featSetWin; $script:featSetWin.Close(); $x = $p["' + $k + '"]; if ($x -is [bool]) { if ($x) { "true" } else { "false" } } elseif ($x -is [System.Collections.IEnumerable] -and $x -isnot [string]) { "[" + ((@($x) | ForEach-Object { "$_" } | Sort-Object) -join "|") + "]" } else { "$x" }')
        $shownWant = if ($s.secret) { [string][char]0x2022 * 4 + ' set' } elseif ("$($s.type)" -eq 'fraction') { '90' } elseif ("$($s.type)" -eq 'flag') { $want } else { $want }
        if ($shown -ne $shownWant) { [void]$bad.Add("$k shown again: '$shown', expected '$shownWant'") }
        # Saving again with the masked secret keeps the real one.
        if ($s.secret) {
            RigT '& $featOpenSettings; & $parSaveSettings; "ok"' | Out-Null
            $again = Norm (([System.IO.File]::ReadAllText($sf) | ConvertFrom-Json).$k)
            if ($again -ne $want) { [void]$bad.Add("$k after saving the masked value: '$again'") }
        }
    }
    Check "settings: ${pre}all $($cat.settings.Count) settings save, apply at once and show again" ($bad.Count -eq 0) ($bad -join ' ;; ')
    $sorted = @($times | Sort-Object); $med = $sorted[[int]($sorted.Count / 2)]; $max = $sorted[-1]
    $noLang = @($slow | Where-Object { $_ -notmatch '^(language|simpleEnglish)=' } | ForEach-Object { [int]($_ -split '=')[1] } | Sort-Object)
    Check "settings: ${pre}Save takes median $med ms (limit 80), slowest $($noLang[-1]) ms without a language change (limit 300), $max ms with one (limit 800)" ($med -lt 80 -and $noLang[-1] -lt 300 -and $max -lt 800) "median $med, max $max; slowest: $((@($slow | Sort-Object { [int]($_ -split '=')[1] } -Descending) | Select-Object -First 6) -join ', ')"

    # The settings you can see changed the window.
    $now = (RigT $look) -split '\|'
    Check "settings: ${pre}theme light changes the window background" ($now[0] -ne $base[0]) "$($base[0]) -> $($now[0])"
    Check "settings: ${pre}view compact hides the conversation" ($now[1] -eq 'Collapsed' -and $base[1] -eq 'Visible') "$($base[1]) -> $($now[1])"
    Check "settings: ${pre}text size 150% scales the window" ($now[2] -eq '1.5' -and $base[2] -eq '1') "$($base[2]) -> $($now[2])"
    Check "settings: ${pre}readable letters use Verdana" ($now[3] -eq 'Verdana' -and $base[3] -ne 'Verdana') "$($base[3]) -> $($now[3])"
    Check "settings: ${pre}screen-share mode blurs the chats and conversation" ([int]$now[4] -gt 0 -and [int]$base[4] -eq 0) "$($base[4]) -> $($now[4])"
    Check "settings: ${pre}button names show under the message box" ($now[5] -eq 'Visible' -and $base[5] -ne 'Visible') "$($base[5]) -> $($now[5])"
    Check "settings: ${pre}usage bar off hides it" ($now[6] -eq 'Collapsed') "$($base[6]) -> $($now[6])"

    # Reset to defaults + Save: every non-text setting back to its default, the window looks as before.
    $r = RigT '& $featOpenSettings; $w = $script:featSetWin; & $parFill $w -Defaults; & $parSaveSettings; if ($w.IsVisible) { "NOT SAVED: $($w.FindName("SetMsg").Text)" } else { "saved" }'
    $file = [System.IO.File]::ReadAllText($sf) | ConvertFrom-Json
    $off = @($cat.settings | Where-Object { "$($_.type)" -notin 'text', 'lines' -and -not $_.secret } | Where-Object { (Norm $file.($_.key)) -ne (Norm $_.default) -and -not ("$($_.type)" -eq 'language' -and (Norm $file.($_.key)) -in '', 'auto') } | ForEach-Object { "$($_.key)=$(Norm $file.($_.key))" })
    Check "settings: ${pre}Reset to defaults + Save puts every choice back" ($r -eq 'saved' -and $off.Count -eq 0) "$r ; $($off -join ', ')"
    $back = (RigT $look) -split '\|'
    Check "settings: ${pre}after Reset the window looks as at the start" (($back[1..6] -join '|') -eq ($base[1..6] -join '|')) "$($base -join '|') -> $($back -join '|')"
}

# ---- put the test copy's settings back as they were (other tests expect them)
[System.IO.File]::WriteAllText($sf, $(if ($before) { $before } else { '{}' }), $script:utf8); RigT '& $featLoad; & $parApplySaved; "ok"' | Out-Null

# One hidden saver at most, started by the player, with no window.
$rigPid = [int](RigT '$PID')
$savers = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ParentProcessId -eq $rigPid -and $_.CommandLine -match 'catalog\.js" serve' })
Check 'settings: one hidden settings saver runs (not one per Save)' ($savers.Count -le 1) "$($savers.Count) running"
# It ends by itself when the player's input closes (as when the player ends).
$ended = RigT 'if ($script:parServe -and -not $script:parServe.HasExited) { $script:parServe.StandardInput.Close(); $e = $script:parServe.WaitForExit(3000); $script:parServe = $null; "$e" } else { "none" }'
Check 'settings: the saver ends at once when the player lets go of it' ($ended -eq 'True') $ended
$r = RigT '$x = & $parSavePatch @{ sound = $true }; "$($x.ok)"'
Check 'settings: a new saver starts by itself on the next Save' ($r -eq 'True') $r

$newErr = if (Test-Path $errLog) { $t = [System.IO.File]::ReadAllText($errLog); $t.Substring([Math]::Min($errBefore, $t.Length)) } else { '' }
Check 'settings: no player errors during these tests' (-not $newErr.Trim()) $newErr
$newFeat = if (Test-Path $featLog) { $t = [System.IO.File]::ReadAllText($featLog); $t.Substring([Math]::Min($featBefore, $t.Length)).Trim() } else { '' }
Check 'settings: no feature errors' (-not $newFeat) $newFeat
Summary 'settings (Windows window)'
