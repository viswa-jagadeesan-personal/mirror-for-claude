# Speed of every button and the colours of every theme, on the TEST copy.
#   Speed: each button is pressed (its real click event) and the time until
#   its result is on screen is measured inside the player, layout and drawing
#   included. Limit 150 ms per button (a click feels instant below ~100 ms).
#   Colours: for each theme the chat list, the phase tag and the window are
#   drawn into a picture and their pixels are read, so a part left in dark
#   colours in the light theme (or the other way) is caught.
param([switch]$ShowPass, [int]$Rounds = 5, [int]$LimitMs = 150)
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
function ErrSize { if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 } }
$errBefore = ErrSize
$rp = Join-Path $script:rigWork 'projects\test-project'
$now = (Get-Date).ToUniversalTime().ToString('o')
function W($name, $lines) { $f = Join-Path $rp "$name.jsonl"; [System.IO.File]::WriteAllText($f, (($lines -join "`n") + "`n"), $script:utf8); $f }
function U2($t) { J @{ type = 'user'; timestamp = $now; cwd = 'C:\work\shop'; message = @{ role = 'user'; content = $t } } }
function A2($stop, $b) { J @{ type = 'assistant'; timestamp = $now; message = @{ model = 'claude-opus-5-5'; stop_reason = $stop; content = @($b) } } }
Reset-Record
Add-Record @((UserLine 'Speed test chat'), (SayLine 'Ready.'))
$extra = @(
    (W 'int-busy' @((U2 'Busy'), (A2 'tool_use' @{ type = 'tool_use'; id = 'i1'; name = 'Bash'; input = @{ command = 'x'; description = 'Working' } }))),
    (W 'int-done' @((U2 'Done one'), (A2 'end_turn' @{ type = 'text'; text = 'ok' })))
)
[void](Rig '& $chatsFollow (Join-Path (Join-Path $projectsRoot "test-project") "rig-session.jsonl"); "ok"')
[void](Wait-Rig '@($script:chatsList).Count -ge 3' 10000)

# ---------------------------------------------------------------- speed of every button
# Inside the player: press, let WPF lay out and draw, read the clock.
$timer = @'
$sw = [System.Diagnostics.Stopwatch]::StartNew()
PRESS
$fr = New-Object System.Windows.Threading.DispatcherFrame; [void]$window.Dispatcher.BeginInvoke([System.Windows.Threading.DispatcherPriority]::Render, [System.Windows.Threading.DispatcherOperationCallback]{ param($o) $o.Continue = $false; $null }, $fr); [System.Windows.Threading.Dispatcher]::PushFrame($fr)
$ok = [bool](DONE)
$ms = $sw.Elapsed.TotalMilliseconds
UNDO
$fr = New-Object System.Windows.Threading.DispatcherFrame; [void]$window.Dispatcher.BeginInvoke([System.Windows.Threading.DispatcherPriority]::Render, [System.Windows.Threading.DispatcherOperationCallback]{ param($o) $o.Continue = $false; $null }, $fr); [System.Windows.Threading.Dispatcher]::PushFrame($fr)
@{ ms = $ms; ok = $ok } | ConvertTo-Json -Compress
'@
$click = '$BTN.RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Button]::ClickEvent)))'
$up = '$a = New-Object System.Windows.Input.MouseButtonEventArgs([System.Windows.Input.Mouse]::PrimaryDevice, 0, [System.Windows.Input.MouseButton]::Left); $a.RoutedEvent = [System.Windows.UIElement]::MouseLeftButtonUpEvent; $EL.RaiseEvent($a)'
$topBtn = { param($tip) "@(`$ui.CloseButton.Parent.Children | Where-Object { `"`$(`$_.ToolTip)`" -like '$tip*' })[0]" }
$buttons = [ordered]@{
    '+ (attach menu)'          = @{ press = $click.Replace('$BTN', '$ui.AttachButton'); done = '$ui.AttachMenu.IsOpen'; undo = '$ui.AttachMenu.IsOpen = $false' }
    '/ (slash commands)'       = @{ press = $click.Replace('$BTN', '$ui.SlashButton'); done = '$ui.SlashMenu.IsOpen'; undo = '$ui.SlashMenu.IsOpen = $false' }
    'quick prompts'            = @{ press = $click.Replace('$BTN', ('@($ui.BottomRow.Children | Where-Object { "$($_.ToolTip)" -like "Quick prompts*" })[0]')); done = '$featPromptsMenu.IsOpen'; undo = '$featPromptsMenu.IsOpen = $false' }
    'chat list (all chats)'    = @{ press = $click.Replace('$BTN', (& $topBtn 'All chats')); done = '$script:chatsOpen -and $chatsBox.Visibility -eq "Visible"'; undo = '$script:chatsOpen = $false; & $chatsRender' }
    'shrink to tiny bar'       = @{ press = $click.Replace('$BTN', (& $topBtn 'Shrink')); done = '$tinyWin.IsVisible -and -not $window.IsVisible'; undo = '& $tinyOpen $false; $script:tinyOn = $false; $tinyWin.Hide(); & $featShowPlayer' }
    'tiny bar click (open)'    = @{ press = '& $tinyShrink; $fr = New-Object System.Windows.Threading.DispatcherFrame; [void]$window.Dispatcher.BeginInvoke([System.Windows.Threading.DispatcherPriority]::Render, [System.Windows.Threading.DispatcherOperationCallback]{ param($o) $o.Continue = $false; $null }, $fr); [System.Windows.Threading.Dispatcher]::PushFrame($fr); $sw.Restart(); ' + $up.Replace('$EL', '$tinyBorder'); done = '$window.IsVisible -and -not $tinyWin.IsVisible'; undo = '$script:tinyOn = $false; $tinyWin.Hide()' }
    'chat row (follow a chat)' = @{ press = $up.Replace('$EL', '@($chatsStack.Children | Where-Object { $_ -is [System.Windows.Controls.Grid] -and "$($_.Tag)" -like "*int-done.jsonl" })[0]'); done = '$live.pinned -like "*int-done.jsonl"'; undo = '& $chatsFollow (Join-Path (Join-Path $projectsRoot "test-project") "rig-session.jsonl")' }
    'settings window'          = @{ press = $click.Replace('$BTN', (& $topBtn 'Settings')); done = '$script:featSetWin -and $script:featSetWin.IsVisible'; undo = '$script:featSetWin.Close()' }
    'dashboard window'         = @{ press = $click.Replace('$BTN', (& $topBtn 'Dashboard')); done = '$script:featDash -and $script:featDash.win.IsVisible'; undo = '$script:featDash.win.Hide()' }
}
# The list needs to be open for the row test; "always" keeps it in view.
[void](Rig '$script:featCfg.chatList = "always"; & $chatsRender; "ok"')
foreach ($name in $buttons.Keys) {
    $b = $buttons[$name]
    $code = $timer.Replace('PRESS', $b.press).Replace('DONE', $b.done).Replace('UNDO', $b.undo)
    $times = @(); $allOk = $true; $why = ''
    for ($i = 0; $i -lt $Rounds; $i++) {
        try { $r = RigJson $code 15000; $times += [double]$r.ms; if (-not $r.ok) { $allOk = $false } } catch { $allOk = $false; $why = "$_" }
        Start-Sleep -Milliseconds 150
    }
    $sorted = @($times | Sort-Object)
    $median = if ($sorted.Count) { $sorted[[int][Math]::Floor($sorted.Count / 2)] } else { 9999 }
    $worst = if ($sorted.Count) { $sorted[-1] } else { 9999 }
    Check ("speed: {0} works and shows in under {1} ms" -f $name, $LimitMs) ($allOk -and $median -lt $LimitMs) ("median {0:N1} ms, slowest {1:N1} ms, all worked: {2} {3}" -f $median, $worst, $allOk, $why)
    ("   {0,-28} median {1,6:N1} ms   slowest {2,6:N1} ms" -f $name, $median, $worst)
}
[void](Rig '$script:featCfg.chatList = "auto"; & $chatsRender; "ok"')

# ---------------------------------------------------------------- animation: Claude's spinner
[void](Rig '$script:featCfg.chatList = "always"; & $chatsRender; "ok"')
$r = RigJson @'
$s = @($script:chatsSpinners | Where-Object { $_.IsVisible })[0]
$seen = New-Object System.Collections.ArrayList
$sw = [System.Diagnostics.Stopwatch]::StartNew()
$changes = 0; $last = $s.Text
while ($sw.ElapsedMilliseconds -lt 1500) {
    $fr = New-Object System.Windows.Threading.DispatcherFrame; [void]$window.Dispatcher.BeginInvoke([System.Windows.Threading.DispatcherPriority]::ContextIdle, [System.Windows.Threading.DispatcherOperationCallback]{ param($o) $o.Continue = $false; $null }, $fr); [System.Windows.Threading.Dispatcher]::PushFrame($fr)
    if ($s.Text -ne $last) { $changes++; $last = $s.Text; [void]$seen.Add([int][char]$s.Text) }
    Start-Sleep -Milliseconds 10
}
@{ found = [bool]$s; changes = $changes; shapes = @($seen | Select-Object -Unique); font = "$($s.FontFamily)"; color = "$($s.Foreground.Color)" } | ConvertTo-Json -Compress
'@ 20000
$claudeShapes = 0x00B7, 0x2722, 0x002A, 0x2736, 0x273B, 0x273D
Check 'animation: a working chat has Claude''s spinner' $r.found "$r"
Check 'animation: about 8 shapes a second, as in Claude''s panel (120 ms each)' ($r.changes -ge 9 -and $r.changes -le 14) "$($r.changes) changes in 1.5 s"
Check 'animation: only Claude''s own six shapes are used' (@($r.shapes | Where-Object { $claudeShapes -notcontains $_ }).Count -eq 0 -and @($r.shapes).Count -ge 5) "$($r.shapes -join ',')"
Check 'animation: Claude''s orange (#DA7B67), same font as the working line' ($r.color -eq '#FFDA7B67' -and $r.font -eq 'Segoe UI Symbol') "$r"
# The working line: three dots in a wave, as Claude's panel in VS Code 2.1.335
# (the chat list keeps the star shapes of Claude's tab icon).
$r = RigJson @'
$sizes = New-Object System.Collections.ArrayList
foreach ($step in 0, 3, 6) { & $drawSpin $step; [void]$sizes.Add((@($ui.SpinDot0, $ui.SpinDot1, $ui.SpinDot2) | ForEach-Object { [Math]::Round($_.Width, 2) }) -join ' ') }
$live.mode = 'Manual'; & $spinColor; $orange = "$($ui.SpinDot0.Fill.Color)"
$live.mode = 'Plan'; & $spinColor; $plan = "$($ui.SpinDot2.Fill.Color)"
$live.mode = 'Auto'; & $spinColor; $auto = "$($ui.SpinDot1.Fill.Color)"
@{ kind = $ui.Spinner.GetType().Name; dots = $ui.Spinner.Children.Count; sizes = @($sizes); orange = $orange; plan = $plan; auto = $auto; words = $words.Count } | ConvertTo-Json -Compress
'@
Check 'animation: the working line has Claude''s three dots' ($r.kind -eq 'Canvas' -and $r.dots -eq 3) "$($r.kind) $($r.dots)"
Check 'animation: the dots grow and shrink in turn (radius 1.35 + 0.45 cos)' ($r.sizes[0] -eq '3.84 2.88 1.92' -and $r.sizes[1] -eq '2.88 3.84 2.88' -and $r.sizes[2] -eq '1.92 2.88 3.84') "$($r.sizes -join ' | ')"
Check 'animation: dot colour follows the mode as in the panel' ($r.orange -eq '#FFD97757' -and $r.plan -eq '#FF0E639C' -and $r.auto -eq '#FFF48771') "$r"
Check 'animation: Claude''s own 82 words' ($r.words -eq 82) "$($r.words)"
# No spinner on screen: the timer stops (no processor used for nothing).
[void](Rig '$script:featCfg.chatList = "off"; & $chatsRender; "ok"')
$stopped = Wait-Rig '-not $chatsSpinTimer.IsEnabled' 5000
Check 'animation: the spinner timer stops when nothing spins' $stopped (Rig '"$($chatsSpinTimer.IsEnabled) $($script:chatsSpinners.Count)"')
[void](Rig '$script:featCfg.chatList = "always"; & $chatsRender; "ok"')
$woke = Wait-Rig '$chatsSpinTimer.IsEnabled' 4000
Check 'animation: it starts again when a spinner shows' $woke (Rig '"$($chatsSpinTimer.IsEnabled)"')
[void](Rig '$script:featCfg.chatList = "auto"; & $chatsRender; "ok"')

# ---------------------------------------------------------------- colours of every theme
# Draws a part into a picture and reads the colour of one pixel.
$pixel = @'
$el = PART
$el.UpdateLayout()
$w = [Math]::Max(1, [int]$el.ActualWidth); $h = [Math]::Max(1, [int]$el.ActualHeight)
$bmp = New-Object System.Windows.Media.Imaging.RenderTargetBitmap($w, $h, 96, 96, [System.Windows.Media.PixelFormats]::Pbgra32)
$bmp.Render($el)
$px = New-Object byte[] 4
$bmp.CopyPixels((New-Object System.Windows.Int32Rect([int](__X__), [int](__Y__), 1, 1)), $px, 4, 0)
"#{0:X2}{1:X2}{2:X2}" -f $px[2], $px[1], $px[0]
'@
function Pixel($part, $x, $y) { (Rig ($pixel.Replace('PART', $part).Replace('__X__', "$x").Replace('__Y__', "$y"))).Trim() }
function Lum($hex) { $c = [System.Drawing.ColorTranslator]::FromHtml($hex); (0.299 * $c.R + 0.587 * $c.G + 0.114 * $c.B) }
Add-Type -AssemblyName System.Drawing
[void](Rig '$script:featCfg.chatList = "always"; & $chatsRender; "ok"')
$expect = @{ dark = @{ list = '#2A2A2B'; win = '#252526' }; light = @{ list = '#EBEBEB'; win = '#F3F3F3' }; contrast = @{ list = '#000000'; win = '#000000' } }
foreach ($theme in 'dark', 'light', 'contrast') {
    [void](Rig "`$script:featCfg.theme = '$theme'; & `$featApplyTheme; & `$chatsRender; & `$featApplyTheme; `$script:phaseShown = ''; & `$phaseRender; 'ok'")
    Start-Sleep -Milliseconds 400
    $list = Pixel '$chatsBox' 3 3
    $win = Pixel '$ui.ClaudeBox.Parent.Parent' 60 ('$el.ActualHeight - 5')
    Check "theme $theme`: chat list background is $($expect[$theme].list)" ($list -eq $expect[$theme].list) "got $list"
    Check "theme $theme`: window background is $($expect[$theme].win)" ($win -eq $expect[$theme].win) "got $win"
    # Every row title must stand out from the list (no dark-on-dark).
    $titleColor = (Rig '$row = @($chatsStack.Children | Where-Object { $_ -is [System.Windows.Controls.Grid] })[0]; "$($row.Children[1].Children[0].Foreground.Color)"').Trim()
    $diff = [Math]::Abs((Lum ('#' + $titleColor.Substring(3))) - (Lum $list))
    Check "theme $theme`: chat titles are readable on the list (brightness gap $([int]$diff) > 90)" ($diff -gt 90) "title $titleColor on $list"
    # (A narrow window shows the tag as a dot: then its fill is the colour.)
    $tagColor = (Rig '$c = $phaseHolder.Content.Child; if ($c -is [System.Windows.Shapes.Shape]) { "$($c.Fill.Color)" } else { "$($c.Foreground.Color)" }').Trim()
    $tagGap = if ($tagColor.Length -ge 9) { [Math]::Abs((Lum ('#' + $tagColor.Substring(3))) - (Lum $win)) } else { 0 }
    Check "theme $theme`: the phase tag is readable on the top bar (gap $([int]$tagGap) > 60)" ($tagGap -gt 60) "tag $tagColor on $win"
    & (Join-Path $PSScriptRoot 'shot.ps1') -Out (Join-Path $script:rigWork "data\theme_$theme.png") | Out-Null
}
[void](Rig '$script:featCfg.theme = "dark"; & $featApplyTheme; $script:featCfg.chatList = "auto"; & $chatsRender; "ok"')
$list = Pixel '$chatsBox' 3 3
Check 'theme back to dark: the list is dark again' ($list -eq '#2A2A2B' -or (Rig '"$($chatsBox.Visibility)"').Trim() -eq 'Collapsed') "got $list"

# ---------------------------------------------------------------- the tiny bar's pixels
[void](Rig '& $tinyShrink; "ok"')
Start-Sleep -Milliseconds 600
$bar = Pixel '$tinyBorder' ('$el.ActualWidth - 7') 13
$barLum = Lum $bar
Check 'tiny bar: it is a black bar' ($barLum -lt 40) "centre-left pixel $bar"
[void](Rig '$script:tinyOn = $false; $tinyWin.Hide(); & $featShowPlayer; "ok"')

foreach ($f in $extra) { Remove-Item $f -ErrorAction SilentlyContinue -Confirm:$false }
[void](Rig '$live.pinned = ""; "ok"')
Reset-Record
Check 'no new errors in the player''s error log' ((ErrSize) -eq $errBefore) (Get-Content $errLog -Tail 5 -ErrorAction SilentlyContinue | Out-String)
Summary 'intense'
