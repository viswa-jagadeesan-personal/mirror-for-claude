# Organise many projects (Phase 9) in the Windows window: your own name, a colour,
# a short note and a pin for the followed chat, in bridge\chat_names.json - the same
# file and rules as chat_names.js (browser and terminal), so every player shows them.
# Dot-sourced by features.ps1 after send.ps1. Plain ASCII, no BOM.

$orgColors = [ordered]@{ '' = 'No colour'; red = 'Red'; orange = 'Orange'; yellow = 'Yellow'; green = 'Green'; blue = 'Blue'; purple = 'Purple'; grey = 'Grey' }
$orgFile = Join-Path (Join-Path $dir 'bridge') 'chat_names.json'
$orgKey = { param($p) "$p".Replace('\', '/').ToLower() }
$orgAll = { try { $j = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText($orgFile)); if ($j -is [System.Collections.IDictionary]) { $j } else { @{} } } catch { @{} } }
$orgSave = {
    param([string]$path, [string]$name, [string]$color, [string]$note, [bool]$pinned)
    $name = ($name -replace '\s+', ' ').Trim(); $note = ($note -replace '\s+', ' ').Trim()
    if ($name.Length -gt 60) { return 'The name is too long (at most 60 letters).' }
    if ($note.Length -gt 140) { return 'The note is too long (at most 140 letters).' }
    if (-not $orgColors.Contains($color)) { return 'Unknown colour.' }
    $all = & $orgAll; $k = & $orgKey $path
    $h = @{}; foreach ($x in $all.Keys) { $h[$x] = $all[$x] }
    if (-not $name -and -not $note -and -not $color -and -not $pinned) { [void]$h.Remove($k) } else { $h[$k] = @{ name = $name; note = $note; color = $color; pinned = $pinned } }
    try { [System.IO.File]::WriteAllText("$orgFile.tmp", $jsonReader.Serialize($h)); [System.IO.File]::Copy("$orgFile.tmp", $orgFile, $true); [System.IO.File]::Delete("$orgFile.tmp") } catch { return "$_" }
    ''
}
$orgOpen = {
    $path = "$($live.path)"
    if (-not $path) { & $say 'No chat to name yet.'; return }
    $cur = (& $orgAll)[(& $orgKey $path)]
    $w = & $smartWindow (Tr 'Name, colour, note and pin') 420 330
    $w.Name = 'ChatLabel'; $w.SizeToContent = 'Height'
    $p = New-Object System.Windows.Controls.StackPanel; $p.Margin = '16,12,16,12'
    $box = { param($label, $text) [void]$p.Children.Add((& $featText (Tr $label) 12 '#FFCCCCCC')); $t = New-Object System.Windows.Controls.TextBox; $t.Text = "$text"; $t.Margin = '0,2,0,8'; $t.Padding = '4,2'; $t.Background = & $featBrush '#FF3C3C3C'; $t.Foreground = & $featBrush '#FFCCCCCC'; $t.BorderBrush = & $featBrush '#FF474747'; [void]$p.Children.Add($t); $t }
    $nameBox = & $box 'Name' $(if ($cur) { $cur.name } else { '' }); $nameBox.Name = 'ChatName'
    [void]$p.Children.Add((& $featText (Tr 'Colour') 12 '#FFCCCCCC'))
    $cb = New-Object System.Windows.Controls.ComboBox; $cb.Name = 'ChatColor'; $cb.Margin = '0,2,0,8'
    foreach ($k in $orgColors.Keys) { $it = New-Object System.Windows.Controls.ComboBoxItem; $it.Content = Tr $orgColors[$k]; $it.Tag = $k; [void]$cb.Items.Add($it); if ($cur -and "$($cur.color)" -eq $k) { $cb.SelectedItem = $it } }
    if (-not $cb.SelectedItem) { $cb.SelectedIndex = 0 }
    [void]$p.Children.Add($cb)
    $noteBox = & $box 'Note' $(if ($cur) { $cur.note } else { '' }); $noteBox.Name = 'ChatNote'
    $pin = New-Object System.Windows.Controls.CheckBox; $pin.Content = Tr 'Pin it to the top of the chat list'; $pin.Foreground = & $featBrush '#FFCCCCCC'; $pin.IsChecked = [bool]($cur -and $cur.pinned); $pin.Margin = '0,0,0,8'; $pin.Name = 'ChatPin'
    [void]$p.Children.Add($pin)
    $msg = & $featText '' 12 '#FFF48771'; [void]$p.Children.Add($msg)
    $save = & $featButton (Tr 'Save') '#FF0E639C' { param($s, $e) $st = $script:orgState; $err = & $orgSave $st.path $st.name.Text "$($st.color.SelectedItem.Tag)" $st.note.Text ([bool]$st.pin.IsChecked); if ($err) { $st.msg.Text = Tr $err; return }; $st.win.Close(); & $say 'Saved' }
    $save.HorizontalAlignment = 'Right'; $save.IsDefault = $true; [void]$p.Children.Add($save)
    $w.Content = $p
    $script:orgState = @{ path = $path; name = $nameBox; color = $cb; note = $noteBox; pin = $pin; msg = $msg; win = $w }
    if ($featThemes -and $featThemes["$($script:featCfg.theme)"]) { & $featPaint $w $featThemes["$($script:featCfg.theme)"] }
    $script:orgWin = $w
    $w.Show(); [void]$w.Activate(); [void]$nameBox.Focus()
}
if ($catalogAct) {
    $catalogAct['renameChat'] = { & $orgOpen }
    # My computers (Phase 10) lives on the phone; here it opens the Phone window with its code to scan.
    $catalogAct['computers'] = { & $say 'Open this player on your phone: scan the code shown in the Phone window.'; if ($phoneOpen) { & $phoneOpen } }
}
