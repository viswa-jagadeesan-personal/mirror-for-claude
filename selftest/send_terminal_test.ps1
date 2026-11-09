# Real test of sending from the player into a terminal (chats.ps1, $chatsPress):
# opens a console window titled "claude sendtest-N" that writes each line it
# receives to a file, runs the player's own paste routine against it, checks
# the text arrived and the clipboard came back, then closes the window.
# Takes the keyboard for about a second. Run with:  powershell -STA -File send_terminal_test.ps1
param([int]$Rounds = 3)
Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase
# The real clipboard is kept and put back at the end.
$realClip = try { if ([System.Windows.Clipboard]::ContainsText()) { [System.Windows.Clipboard]::GetText() } else { $null } } catch { $null }
$mp = Split-Path $PSScriptRoot
$checks = 0; $fails = 0
function Check($name, $ok, $detail) { $script:checks++; if (-not $ok) { $script:fails++; "FAIL  $name   -> $detail" } else { "PASS  $name" } }

# The player's own Windows helpers and its paste routine, taken from its files.
$main = [IO.File]::ReadAllText((Join-Path $mp 'mini_player.ps1'))
# (The player compiles through Add-TypeCached since 2026-11-07; here plain
# Add-Type does the same.)
function Add-TypeCached {
    param([string]$Tag, [string]$TypeDefinition, [string]$Namespace, [string]$Name, [string]$MemberDefinition, [string[]]$ReferencedAssemblies)
    [void]$PSBoundParameters.Remove('Tag'); Add-Type @PSBoundParameters
}
foreach ($m in [regex]::Matches($main, "(?s)Add-Type(?:Cached \w+)? (-Namespace MiniPlayer -Name Native -MemberDefinition @'.*?'@|@'\r?\nusing System;\r?\nusing System.Text;.*?'@)")) { Invoke-Expression $m.Value }
$chats = [IO.File]::ReadAllText((Join-Path $mp 'chats.ps1'))
Invoke-Expression ([regex]::Match($chats, "(?s)if \(-not \('MiniPlayerChats\.Windows' -as \[type\]\)\) \{.*?\r?\n'@\r?\n\}").Value)
Invoke-Expression ([regex]::Match($chats, "(?s)\`$chatsSendTargets = @\(.*?\)\r?\n").Value)
Invoke-Expression ([regex]::Match($chats, "(?s)\`$chatsPress = \{.*?\r?\n\}\r?\n").Value)
Check 'the player''s paste routine was loaded' ([bool]$chatsPress -and ('MiniPlayerChats.Windows' -as [type])) 'not found in chats.ps1'

$tag = "sendtest-$(Get-Random -Maximum 99999)"
$got = Join-Path $env:TEMP "$tag.txt"
$script = "`$host.UI.RawUI.WindowTitle = 'claude $tag'; while (`$true) { `$l = Read-Host; Add-Content -Path '$got' -Value `$l -Encoding utf8 }"
$proc = Start-Process powershell -ArgumentList '-NoProfile', '-Command', $script -PassThru
$h = [IntPtr]::Zero
for ($i = 0; $i -lt 40 -and $h -eq [IntPtr]::Zero; $i++) { Start-Sleep -Milliseconds 250; $h = [MiniPlayerChats.Windows]::Find($tag, '') }
Check 'the test terminal window is found by its title' ($h -ne [IntPtr]::Zero) 'not found'
$prog = try { (Get-Process -Id ([MiniPlayerChats.Windows]::Pid($h))).ProcessName } catch { '' }
Check "its program ($prog) is on the list of terminals the player may type into" ($chatsSendTargets -contains $prog) $prog
Start-Sleep -Milliseconds 800
[System.Windows.Clipboard]::SetText('the user''s own clipboard')
for ($n = 1; $n -le $Rounds; $n++) {
    $msg = "Hello from Mirror for Claude, round $n - with symbols: {}[]()<>|&%`$#@!"
    $sw = [Diagnostics.Stopwatch]::StartNew()
    $ok = & $chatsPress $h $msg
    $ms = $sw.ElapsedMilliseconds
    $arrived = $false
    for ($i = 0; $i -lt 20 -and -not $arrived; $i++) { Start-Sleep -Milliseconds 100; if (Test-Path $got) { $arrived = @(Get-Content $got -Encoding utf8) -contains $msg } }
    Check "round $n`: the message arrived in the terminal word for word ($ms ms)" ($ok -and $arrived) "ok=$ok; file: $(if (Test-Path $got) { (Get-Content $got -Raw) })"
    Check "round $n`: the user's clipboard is back" ([System.Windows.Clipboard]::GetText() -eq 'the user''s own clipboard') ([System.Windows.Clipboard]::GetText())
}
try { Stop-Process -Id $proc.Id -Force -Confirm:$false } catch { }
Get-Process | Where-Object { $_.MainWindowTitle -like "*$tag*" } | ForEach-Object { try { $_.CloseMainWindow() | Out-Null } catch { } }
if (Test-Path $got) { [IO.File]::Delete($got) }
if ($null -ne $realClip) { try { [System.Windows.Clipboard]::SetText($realClip) } catch { } }
"send to terminal : $checks checks, $fails failed"
