# Paste into the TEST player's message box with REAL Ctrl+V key presses:
# text (plain, many lines / scripts / emoji, from a web page, from Excel,
# very long, over a selection), documents (one, several, odd names, a folder,
# more than ten, the same twice, a file deleted after copying), pictures
# (a screenshot, a 4K picture, a picture copied as PNG only, Ctrl+V held
# down), the + menu's "Paste what you copied", a busy clipboard, and the
# message that would be sent (caught in the test copy's own bridge, never sent).
# The user's clipboard and the window in front are put back at the end.
#   powershell -STA -File tests_paste.ps1 [-ShowPass]
param([switch]$ShowPass)
. (Join-Path $PSScriptRoot 'lib.ps1')
$script:showPass = [bool]$ShowPass
Add-Type -AssemblyName PresentationCore, WindowsBase, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class RigKeys {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [DllImport("user32.dll")] public static extern bool OpenClipboard(IntPtr owner);
    [DllImport("user32.dll")] public static extern bool CloseClipboard();
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int data, UIntPtr extra);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
}
'@
[void][RigKeys]::SetProcessDPIAware()
$errLog = Join-Path $script:rigHome 'mini_player_error.log'
$errBefore = if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 }
$work = Join-Path $env:TEMP "rig-paste-$PID"; New-Item -ItemType Directory -Force $work | Out-Null

# ---------------------------------------------------------------- the user's clipboard, kept
$saved = New-Object System.Windows.DataObject
try {
    $now = [System.Windows.Clipboard]::GetDataObject()
    foreach ($f in $now.GetFormats($false)) { try { $d = $now.GetData($f); if ($null -ne $d) { $saved.SetData($f, $d) } } catch { } }
} catch { }
$front = [RigKeys]::GetForegroundWindow()

$attachDir = Join-Path $script:rigHome 'attachments'
# Sending goes nowhere real: a stand-in add-on heartbeat in the TEST copy's own bridge
# (the real add-on never reads that folder), the message lands in its bridge\request.json,
# and the followed chat is marked as a VS Code chat in the same step (no terminal route).
$aliveFile = Join-Path $script:rigHome 'bridge\alive.pastetest.json'
$safeSend = '$script:chatsList = @(@{ path = "$($live.path)"; entrypoint = "claude-vscode"; state = "waiting"; title = "paste test" }); & $sendMessage; "ok"'

# Which keys reach the message box (for the handshake in Front).
[void](Rig '$script:pasteKeys = New-Object System.Collections.ArrayList; if (-not $script:pasteKeyHook) { $ui.MessageInput.Add_PreviewKeyDown({ param($s, $e) if ($script:pasteKeys) { [void]$script:pasteKeys.Add("$($e.Key)") } }); $script:pasteKeyHook = $true }; "ok"')
function Reset-Box { [void](Rig '$ui.MessageInput.Text = ""; $script:attachments.Clear(); & $showAttachments; $ui.MessageStatus.Text = ""; $script:pending = $null; "ok"') }
function Front {
    [void](Rig '$window.Activate(); [void]$ui.MessageInput.Focus(); [System.Windows.Input.Keyboard]::Focus($ui.MessageInput) | Out-Null; $ui.MessageInput.CaretIndex = $ui.MessageInput.Text.Length; "ok"')
    $h = [IntPtr][long](Rig '(New-Object System.Windows.Interop.WindowInteropHelper $window).Handle.ToInt64()')
    # SAFETY: keys are pressed only once the TEST window is really in front. (The first
    # version pressed Ctrl+V too early and pasted into the user's own window, 2026-11-07.)
    for ($i = 0; $i -lt 40 -and [RigKeys]::GetForegroundWindow() -ne $h; $i++) {
        [RigKeys]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [void][RigKeys]::SetForegroundWindow($h); [RigKeys]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 50
    }
    Start-Sleep -Milliseconds 120
    # ... and the keyboard really in the message box.
    for ($i = 0; $i -lt 20 -and "$(Rig '[System.Windows.Input.Keyboard]::FocusedElement -eq $ui.MessageInput')".Trim() -ne 'True'; $i++) { [void](Rig '[void]$ui.MessageInput.Focus(); "ok"'); Start-Sleep -Milliseconds 50 }
    # Handshake: right after a window switch made by a program, Windows may still hand the
    # next keys elsewhere (a real click in the box works every time: 3 of 3, 2026-11-07).
    # A harmless key (Shift, nothing in a text box) is tapped until the player reports it.
    for ($i = 0; $i -lt 15; $i++) {
        [void](Rig '$script:pasteKeys.Clear(); "ok"')
        [RigKeys]::keybd_event(0xA0, 0, 0, [UIntPtr]::Zero); [RigKeys]::keybd_event(0xA0, 0, 2, [UIntPtr]::Zero); Start-Sleep -Milliseconds 80
        if ("$(Rig '$script:pasteKeys -contains "LeftShift"')".Trim() -eq 'True') { break }
        [RigKeys]::keybd_event(0x87, 0, 0, [UIntPtr]::Zero); [void][RigKeys]::SetForegroundWindow($h); [RigKeys]::keybd_event(0x87, 0, 2, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60
    }
    $script:frontOk = ([RigKeys]::GetForegroundWindow() -eq $h)
    $script:testHandle = $h
}
# A real Ctrl+V (vk 0x11 Ctrl, 0x56 V). -Hold: V stays down for several repeats.
# Never pressed unless the test window is in front (checked again right before).
function CtrlV([int]$Hold = 0) {
    Front
    if (-not $script:frontOk -or [RigKeys]::GetForegroundWindow() -ne $script:testHandle) { Check 'the test window could be brought to the front (keys NOT pressed)' $false 'skipped'; return }
    $script:pasteWatch = [Diagnostics.Stopwatch]::StartNew()
    [RigKeys]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
    [RigKeys]::keybd_event(0x56, 0, 0, [UIntPtr]::Zero)
    for ($i = 0; $i -lt $Hold; $i++) { Start-Sleep -Milliseconds 40; [RigKeys]::keybd_event(0x56, 0, 0, [UIntPtr]::Zero) }
    [RigKeys]::keybd_event(0x56, 0, 2, [UIntPtr]::Zero)
    [RigKeys]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 450
}
function Box { RigJson '@{ text = $ui.MessageInput.Text; files = @($script:attachments); thumbs = $ui.AttachThumbs.Children.Count; row = "$($ui.AttachRow.Visibility)"; label = $ui.AttachText.Text; status = $ui.MessageStatus.Text } | ConvertTo-Json -Compress -Depth 4' }
# The clipboard can be busy for a moment (another program reading it): a few tries.
function Set-Clip([scriptblock]$fill) {
    $o = New-Object System.Windows.DataObject; & $fill $o
    for ($i = 0; $i -lt 20; $i++) { try { [System.Windows.Clipboard]::SetDataObject($o, $true); break } catch { Start-Sleep -Milliseconds 100 } }
    Start-Sleep -Milliseconds 120
}
function Sample-Picture([int]$w, [int]$h) {
    $b = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($b); $g.Clear([System.Drawing.Color]::FromArgb(30, 60, 90))
    $g.FillEllipse([System.Drawing.Brushes]::Orange, [int]($w / 4), [int]($h / 4), [int]($w / 2), [int]($h / 2)); $g.Dispose()
    $m = New-Object System.IO.MemoryStream; $b.Save($m, [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose(); $m.Position = 0
    $m
}
function Files([string[]]$paths) { $c = New-Object System.Collections.Specialized.StringCollection; foreach ($p in $paths) { [void]$c.Add($p) }; $c }

try {
    # One real click in the message box first, as a user does: a window that was only
    # brought forward by a program gets no keys at all until then (seen 2026-11-07).
    # Clicked only when that spot really belongs to the TEST window; the pointer goes back.
    # The test copy goes on top for the test (the real player, also on top, may cover it).
    [void](Rig '$window.Topmost = $true; "ok"')
    $clicked = $false
    for ($try = 0; $try -lt 5 -and -not $clicked; $try++) {
        Front
        $spot = ("$(Rig '$p = $ui.MessageInput.PointToScreen((New-Object System.Windows.Point ($ui.MessageInput.ActualWidth / 2), ($ui.MessageInput.ActualHeight / 2))); "$([int]$p.X)|$([int]$p.Y)"')".Trim()) -split '\|'
        $pt = New-Object RigKeys+POINT; $pt.X = [int]$spot[0]; $pt.Y = [int]$spot[1]
        if ([RigKeys]::GetAncestor([RigKeys]::WindowFromPoint($pt), 2) -ne $script:testHandle) { Start-Sleep -Milliseconds 300; continue }
        $old = New-Object RigKeys+POINT; [void][RigKeys]::GetCursorPos([ref]$old)
        [void][RigKeys]::SetCursorPos($pt.X, $pt.Y); Start-Sleep -Milliseconds 100
        [RigKeys]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [RigKeys]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 150; [void][RigKeys]::SetCursorPos($old.X, $old.Y)
        $clicked = $true
    }
    Check 'start: one real click reached the test copy''s message box' $clicked 'another window covers it; nothing was clicked or typed'
    if (-not $clicked) { throw 'stopped: the test copy could not be clicked' }

    # ================================================================ TEXT
    Reset-Box
    Set-Clip { param($o) $o.SetText('Hello from the paste test') }
    CtrlV; $b = Box
    Check 'text: plain text is pasted into the message box, nothing attached' ($b.text -eq 'Hello from the paste test' -and @($b.files).Count -eq 0 -and $b.row -eq 'Collapsed') "$($b | ConvertTo-Json -Compress) keys=$(Rig '$script:pasteKeys -join ","') clip=$(Rig '[System.Windows.Clipboard]::GetText()')"

    Reset-Box
    $multi = 'Line one' + "`r`n" + ('' + [char]0x0916 + [char]0x093E + [char]0x0928 + [char]0x093E + ' ' + [char]0x65E5 + [char]0x672C + [char]0x8A9E + ' ' + [char]0x0627 + [char]0x0644 + [char]0x0639 + [char]0x0631 + [char]0x0628 + [char]0x064A + [char]0x0629 + ' ' + [char]::ConvertFromUtf32(0x1F600) + ' ' + [char]0x00FC) + "`r`n`t" + 'Tabbed line three'
    Set-Clip { param($o) $o.SetText($multi) }
    CtrlV; $b = Box
    Check 'text: several lines, Hindi / Japanese / Arabic / emoji and a TAB come through exactly (tabs used to turn into spaces)' (($b.text -replace "`r`n", "`n") -eq ($multi -replace "`r`n", "`n")) "$($b.text)"

    Reset-Box
    Set-Clip { param($o) $o.SetText('Bold words from a page'); $o.SetData([System.Windows.DataFormats]::Html, "Version:0.9`r`nStartHTML:0`r`n<html><body><!--StartFragment--><b>Bold words</b> from a page<!--EndFragment--></body></html>") }
    CtrlV; $b = Box
    Check 'text: copied from a web page (HTML + text) is pasted as plain text' ($b.text -eq 'Bold words from a page' -and @($b.files).Count -eq 0) "$($b | ConvertTo-Json -Compress)"

    Reset-Box
    $cells = (Sample-Picture 200 60)
    Set-Clip { param($o) $o.SetText("A1`tB1`r`nA2`tB2"); $o.SetImage([System.Windows.Media.Imaging.BitmapFrame]::Create($cells, 'None', 'OnLoad')) }
    CtrlV; $b = Box
    Check 'text: Excel cells (text AND a picture of them) paste as text with their tabs, no picture' (($b.text -replace "`r`n", "`n") -eq "A1`tB1`nA2`tB2" -and @($b.files).Count -eq 0) "$($b | ConvertTo-Json -Compress)"

    Reset-Box
    $long = (1..2000 | ForEach-Object { "Line $_ of a long paste with some words to make it longer." }) -join "`r`n"
    Set-Clip { param($o) $o.SetText($long) }
    $sw = [Diagnostics.Stopwatch]::StartNew(); CtrlV; $ms = $script:pasteWatch.ElapsedMilliseconds - 450
    $n = [int](Rig '$ui.MessageInput.Text.Length')
    $st = Rig '$ui.MessageStatus.Text'
    Check "text: a text longer than the box holds ($($long.Length) letters) fills it to 100,000 and the player says why" ($n -eq 100000 -and "$st" -match '100000') "$n letters, status '$st'"
    Reset-Box
    $mid = (1..800 | ForEach-Object { "Line $_ of a long paste with some words." }) -join "`r`n"
    Set-Clip { param($o) $o.SetText($mid) }
    CtrlV; $n = [int](Rig '$ui.MessageInput.Text.Length')
    Check "text: 800 lines ($($mid.Length) letters) pasted whole" ($n -eq $mid.Length) "$n of $($mid.Length)"


    Reset-Box
    [void](Rig '$ui.MessageInput.Text = "abcdef"; "ok"')
    Set-Clip { param($o) $o.SetText('XYZ') }
    Front; [void](Rig '$ui.MessageInput.Select(2, 2); "ok"')
    if ($script:frontOk -and [RigKeys]::GetForegroundWindow() -eq $script:testHandle) {
        [RigKeys]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero); [RigKeys]::keybd_event(0x56, 0, 0, [UIntPtr]::Zero); [RigKeys]::keybd_event(0x56, 0, 2, [UIntPtr]::Zero); [RigKeys]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero); Start-Sleep -Milliseconds 400
    } else { Check 'the test window could be brought to the front (keys NOT pressed)' $false 'skipped' }
    $b = Box
    Check 'text: pasted over a selection replaces it (abcdef -> abXYZef)' ($b.text -eq 'abXYZef') $b.text

    # ================================================================ DOCUMENTS
    $doc = Join-Path $work 'Report Q3.pdf'; [System.IO.File]::WriteAllBytes($doc, [byte[]](37, 80, 68, 70, 45, 49, 46, 52))
    $docx = Join-Path $work 'notes.docx'; [System.IO.File]::WriteAllText($docx, 'not a real docx')
    $odd = Join-Path $work ('my doc ' + [char]0x00FC + ' ' + [char]0x65E5 + [char]0x672C + ' (1).txt'); [System.IO.File]::WriteAllText($odd, 'odd name')
    $pic = Join-Path $work 'photo.png'; $ps = Sample-Picture 320 200; [System.IO.File]::WriteAllBytes($pic, $ps.ToArray())
    $folder = Join-Path $work 'a folder'; New-Item -ItemType Directory -Force $folder | Out-Null

    Reset-Box
    [void](Rig '$ui.MessageInput.Text = "Please read this"; "ok"')
    Set-Clip { param($o) $o.SetFileDropList((Files @($doc))) }
    CtrlV; $b = Box
    Check 'document: one copied file becomes an attachment, the typed words stay' (@($b.files).Count -eq 1 -and $b.files[0] -eq $doc -and $b.text -eq 'Please read this' -and $b.row -eq 'Visible') "$($b | ConvertTo-Json -Compress)"

    Reset-Box
    Set-Clip { param($o) $o.SetFileDropList((Files @($doc, $docx, $pic, $odd))) }
    CtrlV; $b = Box
    Check 'documents: four files (PDF, Word, picture, odd name) all attached, in order' ((@($b.files) -join '|') -eq (@($doc, $docx, $pic, $odd) -join '|')) "$(@($b.files) -join ' | ')"
    Check 'documents: the picture among them gets a small preview, the others not' ($b.thumbs -eq 1) "$($b.thumbs) previews"
    Check 'documents: the label names every attached file' ($b.label -match 'Report Q3\.pdf' -and $b.label -match 'notes\.docx' -and $b.label -match 'photo\.png') $b.label

    Set-Clip { param($o) $o.SetFileDropList((Files @($doc))) }
    CtrlV; $b = Box
    Check 'documents: the same file pasted again is not added twice' (@($b.files).Count -eq 4) "$(@($b.files).Count)"

    Reset-Box
    Set-Clip { param($o) $o.SetFileDropList((Files @($folder))) }
    CtrlV; $b = Box
    Check 'documents: a copied folder is attached as a folder (Claude can look inside)' (@($b.files).Count -eq 1 -and $b.files[0] -eq $folder) "$($b | ConvertTo-Json -Compress)"

    Reset-Box
    $many = 1..12 | ForEach-Object { $f = Join-Path $work "file$_.txt"; [System.IO.File]::WriteAllText($f, "$_"); $f }
    Set-Clip { param($o) $o.SetFileDropList((Files $many)) }
    CtrlV; $b = Box
    Check 'documents: twelve files -> ten attached (the limit), and the player says so' (@($b.files).Count -eq 10 -and $b.status -match '10') "$(@($b.files).Count) attached, status '$($b.status)'"

    Reset-Box
    $gone = Join-Path $work 'deleted after copying.txt'; [System.IO.File]::WriteAllText($gone, 'x')
    Set-Clip { param($o) $o.SetFileDropList((Files @($gone, $docx))) }
    Remove-Item $gone
    CtrlV; $b = Box
    Check 'documents: a file deleted after copying is skipped and the player says so; the other is attached' (@($b.files).Count -eq 1 -and $b.files[0] -eq $docx -and $b.status -match 'deleted after copying') "$($b | ConvertTo-Json -Compress)"

    # ================================================================ PICTURES
    Reset-Box
    $shot = Sample-Picture 1920 1080
    Set-Clip { param($o) $o.SetImage([System.Windows.Media.Imaging.BitmapFrame]::Create($shot, 'None', 'OnLoad')) }
    $sw = [Diagnostics.Stopwatch]::StartNew(); CtrlV; $ms = $script:pasteWatch.ElapsedMilliseconds - 450
    $b = Box
    $ok = @($b.files).Count -eq 1 -and $b.files[0] -like "$attachDir\pasted-*.png" -and (Test-Path $b.files[0])
    Check 'picture: a copied screenshot becomes a PNG attachment with a preview, text box untouched' ($ok -and $b.thumbs -eq 1 -and $b.text -eq '') "$($b | ConvertTo-Json -Compress)"
    if ($ok) { $img = [System.Drawing.Image]::FromFile($b.files[0]); Check 'picture: the saved file is the full 1920 x 1080 picture' ($img.Width -eq 1920 -and $img.Height -eq 1080) "$($img.Width) x $($img.Height)"; $img.Dispose() }
    $pl = "$((@(Get-Content (Join-Path $script:rigHome 'bridge\log.txt') | Select-String 'pasted picture') | Select-Object -Last 1))"; "      screenshot, the player's own log: $($pl -replace '^.*\[player\] ', '')"

    Reset-Box
    $big = Sample-Picture 3840 2160
    Set-Clip { param($o) $o.SetImage([System.Windows.Media.Imaging.BitmapFrame]::Create($big, 'None', 'OnLoad')) }
    $sw = [Diagnostics.Stopwatch]::StartNew(); CtrlV; $ms = $script:pasteWatch.ElapsedMilliseconds - 450
    $b = Box
    $pl = "$((@(Get-Content (Join-Path $script:rigHome 'bridge\log.txt') | Select-String 'pasted picture') | Select-Object -Last 1))"; $ms = if ($pl -match 'shown after (\d+) ms') { [int]$Matches[1] } else { 99999 }
    Check "picture: a 4K picture is attached (the player took $ms ms: read, saved as PNG, shown)" (@($b.files).Count -eq 1 -and $pl -match '3840 x 2160' -and $ms -lt 2500) "$pl"

    Reset-Box
    $pngOnly = Sample-Picture 300 180
    Set-Clip { param($o) $o.SetData('PNG', $pngOnly) }
    CtrlV; $b = Box
    $ok = @($b.files).Count -eq 1 -and (Test-Path "$($b.files[0])")
    Check 'picture: copied as "PNG" only (as some apps and browsers do) is attached too' $ok "$($b | ConvertTo-Json -Compress)"
    if ($ok) { $img = [System.Drawing.Image]::FromFile($b.files[0]); Check 'picture: the PNG-only picture keeps its size (300 x 180)' ($img.Width -eq 300 -and $img.Height -eq 180) "$($img.Width) x $($img.Height)"; $img.Dispose() }

    Reset-Box
    $hold = Sample-Picture 400 300
    Set-Clip { param($o) $o.SetImage([System.Windows.Media.Imaging.BitmapFrame]::Create($hold, 'None', 'OnLoad')) }
    CtrlV -Hold 6; $b = Box
    Check 'picture: Ctrl+V held down attaches the picture once, not once per repeat' (@($b.files).Count -eq 1) "$(@($b.files).Count) attached"

    # The + menu: "Paste what you copied" only when a picture or files are copied.
    Reset-Box
    $m = RigJson '$ui.AttachButton.RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Button]::ClickEvent))); $v = "$($ui.MenuPaste.Visibility)"; $ui.AttachMenu.IsOpen = $false; @{ v = $v } | ConvertTo-Json -Compress'
    Check '+ menu: "Paste what you copied" shows while a picture is copied' ($m.v -eq 'Visible') $m.v
    $m = RigJson '$ui.MenuPaste.RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Button]::ClickEvent))); @{ n = $script:attachments.Count } | ConvertTo-Json -Compress'
    Check '+ menu: choosing it attaches the picture' ($m.n -eq 1) "$($m.n)"
    Set-Clip { param($o) $o.SetText('only words') }
    $m = RigJson '$ui.AttachButton.RaiseEvent((New-Object System.Windows.RoutedEventArgs([System.Windows.Controls.Button]::ClickEvent))); $v = "$($ui.MenuPaste.Visibility)"; $ui.AttachMenu.IsOpen = $false; @{ v = $v } | ConvertTo-Json -Compress'
    Check '+ menu: hidden while only text is copied' ($m.v -eq 'Collapsed') $m.v

    # ================================================================ A BUSY CLIPBOARD
    Reset-Box
    Set-Clip { param($o) $o.SetImage([System.Windows.Media.Imaging.BitmapFrame]::Create((Sample-Picture 100 100), 'None', 'OnLoad')) }
    $held = [RigKeys]::OpenClipboard([IntPtr]::Zero)
    try { CtrlV; Start-Sleep -Milliseconds 800; $b = Box } finally { if ($held) { [void][RigKeys]::CloseClipboard() } }
    Check 'busy clipboard (another program holds it): no crash, the player says to copy again' ($held -and @($b.files).Count -eq 0 -and $b.status -match 'clipboard') "held=$held $($b | ConvertTo-Json -Compress)"
    $alive = Rig '"alive"'
    Check 'busy clipboard: the player still answers afterwards' ("$alive".Trim() -eq 'alive') $alive
    CtrlV; $b = Box
    Check 'busy clipboard: once free, Ctrl+V works again' (@($b.files).Count -eq 1) "$(@($b.files).Count)"

    # ================================================================ WHAT IS SENT
    Reset-Box
    $req = Join-Path $script:rigHome 'bridge\request.json'; Remove-Item $req -ErrorAction SilentlyContinue
    Set-Clip { param($o) $o.SetFileDropList((Files @($odd, $pic))) }
    CtrlV
    [System.IO.File]::WriteAllText($aliveFile, '{}')
    [void](Rig ('$ui.MessageInput.Text = "Look at these"; ' + $safeSend))
    Start-Sleep -Milliseconds 400
    $sent = if (Test-Path $req) { ([System.IO.File]::ReadAllText($req, [System.Text.Encoding]::UTF8) | ConvertFrom-Json).text } else { '' }
    Check 'send: the message keeps the typed words and lists every attached file by its full path' ($sent -match '^Look at these' -and $sent.Contains($odd) -and $sent.Contains($pic) -and $sent -match 'Attached from Mirror for Claude') $sent
    Check 'send: the box and the attachments are cleared after sending' ((Box).files.Count -eq 0) "$((Box) | ConvertTo-Json -Compress)"
    Reset-Box
    Set-Clip { param($o) $o.SetImage([System.Windows.Media.Imaging.BitmapFrame]::Create((Sample-Picture 64 64), 'None', 'OnLoad')) }
    CtrlV; Remove-Item $req -ErrorAction SilentlyContinue
    [System.IO.File]::WriteAllText($aliveFile, '{}'); [void](Rig $safeSend); Start-Sleep -Milliseconds 400
    $sent = if (Test-Path $req) { ([System.IO.File]::ReadAllText($req, [System.Text.Encoding]::UTF8) | ConvertFrom-Json).text } else { '' }
    Check 'send: a picture alone goes with "Please look at the attached file(s)." and its saved file' ($sent -match '^Please look at the attached file' -and $sent -match 'pasted-.*\.png') $sent
}
finally {
    Remove-Item $aliveFile -ErrorAction SilentlyContinue
    [void](Rig '$window.Topmost = $false; $ui.MessageInput.Text = ""; $script:attachments.Clear(); & $showAttachments; $script:pending = $null; "ok"')
    try { [System.Windows.Clipboard]::SetDataObject($saved, $true) } catch { }
    if ($front -ne [IntPtr]::Zero) { [RigKeys]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [void][RigKeys]::SetForegroundWindow($front); [RigKeys]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero) }
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
$errAfter = if (Test-Path $errLog) { (Get-Item $errLog).Length } else { 0 }
Check 'no new errors in the test copy''s error log' ($errAfter -eq $errBefore) $(if ($errAfter -gt $errBefore) { (Get-Content $errLog -Tail 5) -join ' | ' })
Summary 'paste'
