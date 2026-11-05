# Waits for a real question from Claude to reach the player, takes a picture
# of it in the player and in VS Code, then answers it with its first choice
# so nobody has to click. Used to compare how the question box looks.
param([string]$OutDir)
$dir = Split-Path $PSScriptRoot -Parent
$question = Join-Path $dir 'bridge\question.json'
$watch = [System.Diagnostics.Stopwatch]::StartNew()
while (-not (Test-Path $question) -and $watch.ElapsedMilliseconds -lt 90000) { Start-Sleep -Milliseconds 100 }
if (-not (Test-Path $question)) { 'no question arrived' | Set-Content (Join-Path $OutDir 'result.txt'); exit 1 }
Start-Sleep -Milliseconds 3500
$held = Get-Content $question -Raw -Encoding UTF8 | ConvertFrom-Json
& powershell -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\capture_player.ps1" -Out (Join-Path $OutDir 'q_player.png') | Out-Null
[System.IO.File]::WriteAllText("$dir\hide.signal", 'x'); Start-Sleep -Milliseconds 500
& powershell -NoProfile -ExecutionPolicy Bypass -Command "Add-Type -AssemblyName System.Windows.Forms; & '$PSScriptRoot\capture_vscode.ps1' -Out '$(Join-Path $OutDir 'q_vs.png')' -ScrollToEnd" | Out-Null
[System.IO.File]::WriteAllText("$dir\unhide.signal", 'x'); Start-Sleep -Milliseconds 400
$first = $held.input.questions[0]
$answers = @{ "$($first.question)" = "$($first.options[0].label)" }
$reply = @{ id = "$($held.id)"; action = 'answer'; answers = $answers } | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText((Join-Path $dir 'bridge\answer.json'), $reply, (New-Object System.Text.UTF8Encoding $false))
"answered question $($held.id) after $($watch.ElapsedMilliseconds) ms" | Set-Content (Join-Path $OutDir 'result.txt')
