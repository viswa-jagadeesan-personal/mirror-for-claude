# Help in the Windows window (Phase 3): F1 = the keyboard shortcuts of this player,
# from the shared list (catalog.json "shortcuts", the same list the browser and
# terminal players show). Dot-sourced by features.ps1 after palette.ps1.
# Plain ASCII, no BOM (Windows PowerShell reads it as ANSI).

$script:helpWin = $null
$helpShortcuts = {
    if ($script:helpWin -and $script:helpWin.IsVisible) { $script:helpWin.Close(); return }
    $list = @($script:parCatalog.shortcuts | Where-Object { @($_.in) -contains 'win' })
    $w = & $smartWindow (Tr 'Keyboard shortcuts') 460 520
    $w.Name = 'Shortcuts'
    $sv = New-Object System.Windows.Controls.ScrollViewer; $sv.VerticalScrollBarVisibility = 'Auto'
    $grid = New-Object System.Windows.Controls.Grid; $grid.Margin = '16,12,16,12'
    foreach ($cw in 'Auto', '*') { $cd = New-Object System.Windows.Controls.ColumnDefinition; $cd.Width = $(if ($cw -eq '*') { New-Object System.Windows.GridLength 1, 'Star' } else { [System.Windows.GridLength]::Auto }); [void]$grid.ColumnDefinitions.Add($cd) }
    $row = 0
    foreach ($s in $list) {
        $rd = New-Object System.Windows.Controls.RowDefinition; $rd.Height = [System.Windows.GridLength]::Auto; [void]$grid.RowDefinitions.Add($rd)
        $k = New-Object System.Windows.Controls.Border; $k.Background = & $featBrush '#FF3C3C3C'; $k.BorderBrush = & $featBrush '#FF474747'; $k.BorderThickness = 1; $k.CornerRadius = 3; $k.Padding = '6,1,6,2'; $k.Margin = '0,3,12,3'; $k.HorizontalAlignment = 'Left'; $k.VerticalAlignment = 'Center'
        $kt = & $featText "$($s.keys)" 12 '#FFCCCCCC'; $kt.FontFamily = 'Consolas'; $k.Child = $kt
        $l = & $featText (Tr "$($s.label)") 12.5 '#FFCCCCCC'; $l.VerticalAlignment = 'Center'; $l.TextWrapping = 'Wrap'
        [System.Windows.Controls.Grid]::SetRow($k, $row); [System.Windows.Controls.Grid]::SetRow($l, $row); [System.Windows.Controls.Grid]::SetColumn($l, 1)
        [void]$grid.Children.Add($k); [void]$grid.Children.Add($l); $row++
    }
    $sv.Content = $grid; $w.Content = $sv
    $w.Add_PreviewKeyDown({ param($s, $e) if ("$($e.Key)" -in 'Escape', 'F1') { $e.Handled = $true; $s.Close() } })
    if ($featThemes -and $featThemes["$($script:featCfg.theme)"]) { & $featPaint $w $featThemes["$($script:featCfg.theme)"] }
    $script:helpWin = $w
    $w.Show(); [void]$w.Activate()
}
if ($catalogAct) { $catalogAct['shortcuts'] = { & $helpShortcuts } }

# Undo bar (Phase 4): instead of a Yes / No box, the step runs after 5 s unless Undo is pressed.
# $over: the window it sits on (bottom middle). Another bar while one waits: the first goes ahead.
$script:helpUndo = $null
$helpUndoBar = {
    param([string]$text, [scriptblock]$doIt, $over = $window, [int]$seconds = 5, [scriptblock]$onUndo = $null, $data = $null)
    if ($script:helpUndo) { $p = $script:helpUndo; $script:helpUndo = $null; $p.timer.Stop(); try { $p.win.Close() } catch { }; & $p.doIt $p.data }
    $w = New-Object System.Windows.Window
    $w.Name = 'UndoBar'; $w.WindowStyle = 'None'; $w.ResizeMode = 'NoResize'; $w.ShowInTaskbar = $false; $w.Topmost = $true; $w.SizeToContent = 'WidthAndHeight'
    $w.Background = & $featBrush '#FF3C3C3C'; $w.BorderBrush = & $featBrush '#FF474747'; $w.BorderThickness = 1; $w.FontFamily = 'Segoe UI'; $w.ShowActivated = $false
    $row = New-Object System.Windows.Controls.StackPanel; $row.Orientation = 'Horizontal'; $row.Margin = '12,6,6,6'
    $label = & $featText '' 12.5 '#FFCCCCCC'; $label.VerticalAlignment = 'Center'; $label.Margin = '0,0,10,0'; $label.MaxWidth = 360; $label.TextWrapping = 'Wrap'
    $undo = & $featButton (Tr 'Undo') '#FF0E639C' { if (-not $script:helpUndo) { return }; $p = $script:helpUndo; $script:helpUndo = $null; $p.timer.Stop(); try { $p.win.Close() } catch { }; & $say 'Not done.'; if ($p.onUndo) { & $p.onUndo $p.data } }
    $undo.Name = 'UndoButton'
    [void]$row.Children.Add($label); [void]$row.Children.Add($undo); $w.Content = $row
    $state = @{ win = $w; undo = $undo; doIt = $doIt; onUndo = $onUndo; data = $data; left = $seconds; label = $label; text = (Tr $text); timer = (New-Object System.Windows.Threading.DispatcherTimer) }
    $label.Text = "$($state.text)  ($($state.left) s)"
    $state.timer.Interval = [TimeSpan]::FromSeconds(1)
    $state.timer.Add_Tick({
            param($s, $e)
            $p = $script:helpUndo; if (-not $p -or $p.timer -ne $s) { $s.Stop(); return }
            $p.left--
            if ($p.left -gt 0) { $p.label.Text = "$($p.text)  ($($p.left) s)"; return }
            $s.Stop(); $script:helpUndo = $null; try { $p.win.Close() } catch { }
            try { & $p.doIt $p.data } catch { & $featNote "undo bar: $_" }
        })
    if ($featThemes -and $featThemes["$($script:featCfg.theme)"]) { & $featPaint $w $featThemes["$($script:featCfg.theme)"] }
    $script:helpUndo = $state
    $w.Show()
    try { if ($over -and $over.IsVisible) { $w.Left = $over.Left + ($over.ActualWidth - $w.ActualWidth) / 2; $w.Top = $over.Top + $over.ActualHeight - $w.ActualHeight - 14 } } catch { }
    $state.timer.Start()
}

# Away from the computer (Phase 6): every 5 s bridge\idle.json says how long there was no
# keyboard or mouse and whether the computer is locked; permission_hook.js then sends a
# waiting OK to the phone (settings awayToPhone, ringAfterWait).
try {
    if (-not ('MiniPlayerIdle.Input' -as [type])) {
        Add-TypeCached -Tag 'idle' -TypeDefinition @'
using System; using System.Runtime.InteropServices;
namespace MiniPlayerIdle {
    public static class Input {
        [StructLayout(LayoutKind.Sequential)] struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
        [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO p);
        public static double Seconds() { var i = new LASTINPUTINFO(); i.cbSize = (uint)Marshal.SizeOf(i); if (!GetLastInputInfo(ref i)) return 0; return ((uint)Environment.TickCount - i.dwTime) / 1000.0; }
    }
}
'@
    }
    $helpIdleTimer = New-Object System.Windows.Threading.DispatcherTimer
    $helpIdleTimer.Interval = [TimeSpan]::FromSeconds(5)
    $helpIdleTimer.Add_Tick({
            try {
                $idle = [Math]::Round([MiniPlayerIdle.Input]::Seconds())
                $locked = [System.Diagnostics.Process]::GetProcessesByName('LogonUI').Count -gt 0
                $f = Join-Path (Join-Path $dir 'bridge') 'idle.json'
                [System.IO.File]::WriteAllText("$f.tmp", "{`"idle`":$idle,`"locked`":$("$locked".ToLower()),`"time`":`"$((Get-Date).ToUniversalTime().ToString('o'))`"}")
                [System.IO.File]::Copy("$f.tmp", $f, $true); [System.IO.File]::Delete("$f.tmp")
            }
            catch { }
        })
    $helpIdleTimer.Start()
}
catch { & $featNote "away check: $_" }

# "What's new" once per version (same rules as whats_new.js: a first start only remembers the version).
$helpWhatsNew = {
    param([switch]$Force)
    $info = $null; try { $info = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText((Join-Path $dir 'whats_new.json'))) } catch { return }
    $seenFile = Join-Path (Join-Path $dir 'bridge') 'whats_new_seen.txt'
    $seen = ''; try { $seen = ([System.IO.File]::ReadAllText($seenFile)).Trim() } catch { }
    $ver = "$($info.version)"
    if ($seen -ne $ver) { try { [System.IO.File]::WriteAllText($seenFile, $ver) } catch { } }
    if (-not $Force -and (-not $seen -or $seen -eq $ver)) { return }
    $w = & $smartWindow (Tr "What's new") 420 230
    $w.Name = 'WhatsNew'; $w.SizeToContent = 'Height'
    $p = New-Object System.Windows.Controls.StackPanel; $p.Margin = '16,12,16,12'
    $h = & $featText "$(Tr "What's new") $ver" 14 '#FFCCCCCC' $true; $h.Margin = '0,0,0,8'; [void]$p.Children.Add($h)
    foreach ($l in @($info.lines) | Select-Object -First 3) { $t = & $featText ([string][char]0x2022 + ' ' + (Tr "$l")) 12.5 '#FFCCCCCC'; $t.TextWrapping = 'Wrap'; $t.Margin = '0,2,0,2'; [void]$p.Children.Add($t) }
    $ok = & $featButton (Tr 'OK') '#FF0E639C' { param($s, $e) [System.Windows.Window]::GetWindow($s).Close() }; $ok.HorizontalAlignment = 'Right'; $ok.Margin = '0,10,0,0'; $ok.IsDefault = $true
    [void]$p.Children.Add($ok)
    $w.Content = $p
    if ($featThemes -and $featThemes["$($script:featCfg.theme)"]) { & $featPaint $w $featThemes["$($script:featCfg.theme)"] }
    $script:helpNewWin = $w
    $w.Show()
}
if ($catalogAct) { $catalogAct['whatsNew'] = { & $helpWhatsNew -Force } }
$helpNewTimer = New-Object System.Windows.Threading.DispatcherTimer
$helpNewTimer.Interval = [TimeSpan]::FromSeconds(4)
$helpNewTimer.Add_Tick({ param($s, $e) $s.Stop(); try { & $helpWhatsNew } catch { & $featNote "what's new: $_" } })
$helpNewTimer.Start()
$window.Add_PreviewKeyDown({
        param($s, $e)
        if ("$($e.Key)" -eq 'F1') { $e.Handled = $true; & $helpShortcuts }
    })
