# Two real mouse clicks on the TEST player: a left click on a link in a
# reply, and a right click on text. The pointer and the window that was in
# front are put back afterwards.
. (Join-Path $PSScriptRoot 'lib.ps1')
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class RigMouse {
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int data, UIntPtr extra);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
}
'@
[void][RigMouse]::SetProcessDPIAware()
Reset-Record
[void](Rig '$script:chat.Clear(); $script:forceFull = $true; $script:chatDirty = $true; $live.state = "waiting"; $live.offset = 0; $live.seenLength = [long]-1; $script:keyLog.Clear(); $script:selUntil = [datetime]::MinValue; "ok"')
Add-Record @((SayLine 'Open [the site](https://example.com/clicked) please. Some more words here to click on with the right button.'))
Start-Sleep -Milliseconds 1800
$spots = (Rig @'
$ui.ClaudeScroll.UpdateLayout()
$row = $ui.ChatPanel.Children[$ui.ChatPanel.Children.Count - 1]; $stack = $row.Children[2]; $holder = $stack.Children[$stack.Children.Count - 1].Children[0]
$link = $null; foreach ($x in $holder.Document.Blocks.FirstBlock.Inlines) { if ($x -is [System.Windows.Documents.Hyperlink]) { $link = $x } }
$r = $link.ContentStart.GetCharacterRect('Forward')
$a = $holder.PointToScreen([System.Windows.Point]::new($r.X + 10, $r.Y + $r.Height / 2))
$r2 = $holder.Document.ContentStart.GetInsertionPosition('Forward').GetCharacterRect('Forward')
$b = $holder.PointToScreen([System.Windows.Point]::new($r2.X + 8, $r2.Y + $r2.Height / 2))
"$([int]$a.X)|$([int]$a.Y)|$([int]$b.X)|$([int]$b.Y)|$($holder.IsDocumentEnabled)"
'@).Trim() -split '\|'
$old = New-Object RigMouse+POINT; [void][RigMouse]::GetCursorPos([ref]$old)
$front = [RigMouse]::GetForegroundWindow()
try {
    [void][RigMouse]::SetCursorPos([int]$spots[0], [int]$spots[1]); Start-Sleep -Milliseconds 250
    [RigMouse]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [RigMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 500
    $keys = (Rig '($script:keyLog | ForEach-Object { "$_" }) -join ";"').Trim()
    Check 'a real click on a link in a reply opens it' ($keys -like '*launch|https://example.com/clicked|*') "what was opened: '$keys' (links enabled in the reply box: $($spots[4]))"
    [void](Rig '$script:selUntil = [datetime]::MinValue; $script:selDragging = $false; "ok"')
    [void][RigMouse]::SetCursorPos([int]$spots[2], [int]$spots[3]); Start-Sleep -Milliseconds 250
    [RigMouse]::mouse_event(0x0008, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [RigMouse]::mouse_event(0x0010, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 600
    $menu = (Rig 'if ($script:chatMenu) { "$($script:chatMenu.IsOpen)|" + (($script:chatMenu.Items | ForEach-Object { "$($_.Header)" }) -join ","); $script:chatMenu.IsOpen = $false } else { "no menu" }').Trim()
    Check 'a real right-click on a reply opens the copy menu' ($menu -eq 'True|Copy this reply,Copy whole conversation') $menu
}
finally {
    [void][RigMouse]::SetCursorPos($old.X, $old.Y)
    if ($front -ne [IntPtr]::Zero) {
        [RigMouse]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [void][RigMouse]::SetForegroundWindow($front); [RigMouse]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
    }
}
# A real drag with the mouse from your message, across a step, into Claude's
# reply: one selection over several pieces of text.
Reset-Record
[void](Rig '$script:chat.Clear(); $script:forceFull = $true; $script:chatDirty = $true; $live.state = "waiting"; $live.offset = 0; $live.seenLength = [long]-1; $script:keyLog.Clear(); $script:selUntil = [datetime]::MinValue; $script:selShown = $false; "ok"')
Add-Record @((UserLine 'FIRST message to select from'), (ToolLine 'drag1' 'Bash' @{ command = 'echo MIDDLE'; description = 'A step in between' }), (ResultLine 'drag1' 'MIDDLE'), (SayLine 'LAST reply to select into, with enough words.'))
Start-Sleep -Milliseconds 2200
$drag = (Rig @'
$ui.ClaudeScroll.UpdateLayout()
$boxes = & $chatBoxes
$first = $boxes[0]; $last = $boxes[$boxes.Count - 1]
$a = $first.PointToScreen([System.Windows.Point]::new(40, $first.ActualHeight / 2))
$b = $last.PointToScreen([System.Windows.Point]::new(150, $last.ActualHeight / 2))
"$([int]$a.X)|$([int]$a.Y)|$([int]$b.X)|$([int]$b.Y)|$($boxes.Count)"
'@).Trim() -split '\|'
$old = New-Object RigMouse+POINT; [void][RigMouse]::GetCursorPos([ref]$old)
$front = [RigMouse]::GetForegroundWindow()
try {
    [void][RigMouse]::SetCursorPos([int]$drag[0], [int]$drag[1]); Start-Sleep -Milliseconds 250
    [RigMouse]::mouse_event(0x0002, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 120
    for ($step = 1; $step -le 12; $step++) {
        $x = [int]([int]$drag[0] + ([int]$drag[2] - [int]$drag[0]) * $step / 12); $y = [int]([int]$drag[1] + ([int]$drag[3] - [int]$drag[1]) * $step / 12)
        [void][RigMouse]::SetCursorPos($x, $y); [RigMouse]::mouse_event(0x0001, 0, 0, 0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 45
    }
    Start-Sleep -Milliseconds 250
    $during = (Rig '"$([bool]$script:selDragging)|$([bool]$script:selLeft)|$($script:selMarks.Count)"').Trim()
    [RigMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 500
    $sel = RigJson '$p = & $selectedText; @{ parts = $p.Count; text = ($p -join " ## "); marks = $script:selMarks.Count; dragging = [bool]$script:selDragging; held = ((Get-Date) -lt $script:selUntil); cursor = "$([System.Windows.Input.Mouse]::OverrideCursor)" } | ConvertTo-Json -Compress'
    Check 'dragging from your message into Claude''s reply selects across all the pieces in between' ($sel.parts -ge 4 -and $sel.text -like '*message to select from*' -and $sel.text -like '*echo MIDDLE*' -and $sel.text -like '*LAST reply*') "pieces=$($sel.parts) text='$($sel.text)' (while dragging: $during)"
    Check 'the pieces the mouse passed over are highlighted' ($sel.marks -ge 3) "highlighted pieces=$($sel.marks)"
    Check 'letting go ends the drag, keeps the selection for copying and gives the normal pointer back' (-not $sel.dragging -and $sel.held -and $sel.cursor -eq '') "dragging=$($sel.dragging) held=$($sel.held) cursor='$($sel.cursor)'"
    # Ctrl+C copies all of it, in order.
    $copied = RigJson @'
$before = ''; try { if ([System.Windows.Clipboard]::ContainsText()) { $before = [System.Windows.Clipboard]::GetText() } } catch { }
$key = [System.Windows.Input.KeyEventArgs]::new([System.Windows.Input.Keyboard]::PrimaryDevice, [System.Windows.PresentationSource]::FromVisual($window), 0, [System.Windows.Input.Key]::C)
$key.RoutedEvent = [System.Windows.Input.Keyboard]::PreviewKeyDownEvent
$script:rigCtrl = $true
$parts = & $selectedText; $joined = ($parts -join "`r`n")
@{ joined = $joined; count = $parts.Count } | ConvertTo-Json -Compress
'@
    Check 'what would be copied is the pieces in order, one per line' (($copied.joined -split "`r`n").Count -eq $copied.count -and $copied.joined.IndexOf('message to select') -lt $copied.joined.IndexOf('echo MIDDLE') -and $copied.joined.IndexOf('echo MIDDLE') -lt $copied.joined.IndexOf('LAST reply')) "copied='$($copied.joined -replace "`r`n", ' / ')'"
    Start-Sleep -Seconds 8
    $after = RigJson '$p = & $selectedText; @{ parts = $p.Count; marks = $script:selMarks.Count } | ConvertTo-Json -Compress'
    Check 'a few seconds later the selection and its highlight are taken off' ($after.parts -eq 0 -and $after.marks -eq 0) "pieces=$($after.parts) highlights=$($after.marks)"
}
finally {
    [RigMouse]::mouse_event(0x0004, 0, 0, 0, [UIntPtr]::Zero)
    [void][RigMouse]::SetCursorPos($old.X, $old.Y)
    if ($front -ne [IntPtr]::Zero) {
        [RigMouse]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero); [void][RigMouse]::SetForegroundWindow($front); [RigMouse]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
    }
}
$script:showPass = $true
Summary 'real mouse'
$script:failList | ForEach-Object { "   FAILED: $_" }
