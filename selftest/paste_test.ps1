# Speed test for a PASTED picture in Mirror for Claude:
#   - how long the player takes to take a copied picture as an attachment,
#   - how long sending takes while that picture is still on the clipboard,
#   - and (last round) sending plain text while a picture is merely copied.
# A made-up picture (coloured bands and sample words, 1920 x 1080, the size
# of a full screenshot) is put on the clipboard; what was there before
# (text or a picture) is put back at the end.
# NOTE: these are real messages to Claude; they say that they are a test.
param([int]$Rounds = 5)
Add-Type -AssemblyName PresentationCore, WindowsBase, System.Drawing
$dir = Split-Path $PSScriptRoot -Parent
$log = Join-Path $dir 'bridge\log.txt'
$run = -join ((97..122) | Get-Random -Count 4 | ForEach-Object { [char]$_ })

$beforeText = $null; $beforeImage = $null
try {
    if ([System.Windows.Clipboard]::ContainsImage()) { $beforeImage = [System.Windows.Media.Imaging.BitmapFrame]::Create([System.Windows.Clipboard]::GetImage()) }
    elseif ([System.Windows.Clipboard]::ContainsText()) { $beforeText = [System.Windows.Clipboard]::GetText() }
} catch { }

# The sample picture.
$bitmap = New-Object System.Drawing.Bitmap 1920, 1080
$g = [System.Drawing.Graphics]::FromImage($bitmap)
$g.Clear([System.Drawing.Color]::FromArgb(30, 30, 30))
$font = New-Object System.Drawing.Font 'Segoe UI', 14
for ($row = 0; $row -lt 36; $row++) {
    $brush = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(40 + $row * 5, 90, 200 - $row * 4))
    $g.FillRectangle($brush, 0, $row * 30, 300 + ($row * 37 % 900), 6)
    $g.DrawString("Sample line $row of the speed test picture. It holds no real information.", $font, [System.Drawing.Brushes]::Gainsboro, 20, $row * 30 + 6)
    $brush.Dispose()
}
$g.Dispose()
$memory = New-Object System.IO.MemoryStream
$bitmap.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png); $bitmap.Dispose()
$memory.Position = 0
$sample = [System.Windows.Media.Imaging.BitmapFrame]::Create($memory, 'None', 'OnLoad')

$linesBefore = @(Get-Content $log).Count
for ($round = 1; $round -le $Rounds + 1; $round++) {
    [System.Windows.Clipboard]::SetImage($sample)
    Start-Sleep -Milliseconds 400
    $pasted = $round -le $Rounds
    $what = if ($pasted) { 'pasted picture' } else { 'text, with a picture only copied' }
    $request = @{ text = "Speed test $run-$round ($what, round $round). Only a timing test from Mirror for Claude; no reply needed."; pasteClipboard = $pasted } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText((Join-Path $dir 'send_test.json'), $request, (New-Object System.Text.UTF8Encoding $false))
    Start-Sleep -Milliseconds 3200
}

try {
    if ($beforeImage) { [System.Windows.Clipboard]::SetImage($beforeImage) }
    elseif ($null -ne $beforeText -and $beforeText -ne '') { [System.Windows.Clipboard]::SetText($beforeText) }
    else { [System.Windows.Clipboard]::Clear() }
} catch { }

"run: $run"
$fresh = @(Get-Content $log | Select-Object -Skip $linesBefore)
$handed = $null; $number = 0
foreach ($line in $fresh) {
    $at = [datetime]::Parse(($line -split ' ')[0]).ToUniversalTime()
    if ($line -match 'pasted picture (.*)$') { "   taking the picture: $($Matches[1])" }
    elseif ($line -match 'handed to VS Code \((\d+) ms after send was pressed; clipboard looked at in (\d+) ms\)') { $handed = $at; $before = [int]$Matches[1]; $clip = [int]$Matches[2] }
    elseif ($line -match 'Enter pressed' -and $handed) {
        $number++
        "send $number`: $before ms before handing over (clipboard part $clip ms) + $([int]($at - $handed).TotalMilliseconds) ms to Enter = $($before + [int]($at - $handed).TotalMilliseconds) ms in all"
        $handed = $null
    }
    elseif ($line -match 'could not press Enter|FAILED') { $line }
}
