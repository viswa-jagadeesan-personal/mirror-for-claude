# Compares the colours of the player with Claude's panel in VS Code, by
# pixels, not by eye. Takes a picture of VS Code (capture_vscode.ps1) and of
# a player window (the TEST copy by default), counts the colours of each, and
# checks that every colour covering more than 0.5% of the player is also
# used by Claude's panel (within 4 steps per channel). Colours of parts VS
# Code does not have (the chat list, phase tags) are named and kept apart.
#   powershell -File compare_vscode.ps1 -OutDir <folder> [-PlayerTitle 'Claude Mini Player']
param([string]$OutDir = "$env:TEMP\mini_player_rig\data", [string]$PlayerTitle = 'Claude Mini Player TEST', [switch]$NoCapture)
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
$here = $PSScriptRoot
New-Item -ItemType Directory -Force $OutDir | Out-Null
$vsPic = Join-Path $OutDir 'compare_vscode.png'; $plPic = Join-Path $OutDir 'compare_player.png'
if (-not $NoCapture) {
    & (Join-Path $here 'capture_vscode.ps1') -Out $vsPic | Out-Null
    & (Join-Path $here 'rig\shot.ps1') -Out $plPic -Title $PlayerTitle | Out-Null
}
if (-not (Test-Path $vsPic) -or -not (Test-Path $plPic)) { 'COMPARE: a picture is missing'; exit 1 }

function Colours($file, [double]$fromX = 0) {
    $bmp = [System.Drawing.Bitmap]::FromFile($file)
    $counts = @{}; $total = 0
    try {
        $x0 = [int]($bmp.Width * $fromX)
        for ($y = 0; $y -lt $bmp.Height; $y += 2) {
            for ($x = $x0; $x -lt $bmp.Width; $x += 2) {
                $c = $bmp.GetPixel($x, $y); $k = ([int]$c.R -shl 16) -bor ([int]$c.G -shl 8) -bor [int]$c.B
                $counts[$k] = 1 + [int]$counts[$k]; $total++
            }
        }
    }
    finally { $bmp.Dispose() }
    @{ counts = $counts; total = $total }
}
function Hex($k) { '#{0:X6}' -f $k }
function Near($a, $b, $tol) { [Math]::Abs((($a -shr 16) -band 255) - (($b -shr 16) -band 255)) -le $tol -and [Math]::Abs((($a -shr 8) -band 255) - (($b -shr 8) -band 255)) -le $tol -and [Math]::Abs(($a -band 255) - ($b -band 255)) -le $tol }

# Claude's panel is the right part of the VS Code window (the side bar).
$vs = Colours $vsPic 0.55
$pl = Colours $plPic 0
$vsKeys = @($vs.counts.Keys | Where-Object { $vs.counts[$_] -ge 3 })
# Parts of the player that VS Code has no counterpart for (by design).
$playerOnly = @{
    0x2A2A2B = 'chat list strip'; 0x37373D = 'chosen chat row'; 0x3A3A3A = 'chat list edge'
    0xD97757 = 'Claude star (title)'; 0xDA7B67 = 'spinner'; 0x74C991 = 'done colour'; 0x303031 = 'top bar (like a VS Code tab)'
}
$report = @(); $fails = 0
foreach ($k in ($pl.counts.Keys | Sort-Object { - $pl.counts[$_] })) {
    $share = 100.0 * $pl.counts[$k] / $pl.total
    if ($share -lt 0.5) { break }
    $match = @($vsKeys | Where-Object { Near $k $_ 4 } | Sort-Object { - $vs.counts[$_] } | Select-Object -First 1)
    $why = ''
    foreach ($o in $playerOnly.Keys) { if (Near $k $o 6) { $why = $playerOnly[$o] } }
    if ($match.Count) { $report += ('   same   {0}  {1,5:N1}% of the player   VS Code {2}' -f (Hex $k), $share, (Hex $match[0])) }
    elseif ($why) { $report += ('   own    {0}  {1,5:N1}% of the player   ({2}; VS Code has no such part)' -f (Hex $k), $share, $why) }
    else { $fails++; $report += ('   DIFF   {0}  {1,5:N1}% of the player   not used by Claude''s panel' -f (Hex $k), $share) }
}
'Colours covering more than 0.5% of the player, compared with Claude''s panel in VS Code:'
$report
"COMPARE: $fails colour(s) of the player not found in Claude's panel"
