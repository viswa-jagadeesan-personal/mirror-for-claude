# Real phone test: every kind of phone button, pressed ON the phone (USB, adb),
# through the real ntfy service and the real hooks, with times.
#   powershell -File selftest\phone_real_test.ps1
# Needs: the phone on USB with USB debugging, the ntfy app subscribed to the
# topic in settings.json with Instant delivery on, the phone unlocked. Each
# case sends one clearly marked "PHONE TEST" request; nothing reaches Claude
# (the hooks get a separate test bridge). Only ntfy's own notifications are
# read from the phone; other apps' notifications are never printed.
param([string]$Adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe", [int]$Only = 0)
$ErrorActionPreference = 'Continue'
$root = Split-Path $PSScriptRoot
$cfg = Get-Content (Join-Path $root 'settings.json') -Raw | ConvertFrom-Json
if (-not $cfg.ntfy -or -not $cfg.phoneAnswers) { 'Phone answers are off in settings.json (ntfy topic and phoneAnswers).'; exit 1 }
if (-not ((& $Adb devices) -match "`tdevice")) { 'No phone found on USB.'; exit 1 }
$work = Join-Path $env:TEMP "phone_real_$PID"; New-Item -ItemType Directory -Force $work | Out-Null
$checks = 0; $fails = 0; $rows = @()

function PhoneNodes {
    & $Adb shell uiautomator dump /sdcard/mirror_ui.xml 2>&1 | Out-Null
    $x = (& $Adb shell cat /sdcard/mirror_ui.xml) -join ''
    foreach ($m in [regex]::Matches($x, '<node [^>]*>')) {
        $n = $m.Value
        $t = [System.Net.WebUtility]::HtmlDecode(([regex]::Match($n, ' text="([^"]*)"')).Groups[1].Value)
        $d = ([regex]::Match($n, 'content-desc="([^"]*)"')).Groups[1].Value
        $b = [regex]::Match($n, 'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"')
        if (($t -or $d) -and $b.Success) { [pscustomobject]@{ t = $t; d = $d; x = ([int]$b.Groups[1].Value + [int]$b.Groups[3].Value) / 2; y = ([int]$b.Groups[2].Value + [int]$b.Groups[4].Value) / 2 } }
    }
}
# Clears ntfy's notifications for the topic through the app's own menu
# (More options, Clear all notifications), then goes back to the home screen.
function ClearNtfy {
    & $Adb shell am start -a android.intent.action.VIEW -d "ntfy://ntfy.sh/$($cfg.ntfy)" 2>&1 | Out-Null; Start-Sleep -Milliseconds 1500
    $more = @(PhoneNodes) | Where-Object { $_.d -eq 'More options' } | Sort-Object y | Select-Object -First 1
    if ($more) {
        & $Adb shell input tap ([int]$more.x) ([int]$more.y) | Out-Null; Start-Sleep -Milliseconds 900
        $clear = @(PhoneNodes) | Where-Object { $_.t -eq 'Clear all notifications' } | Select-Object -First 1
        if ($clear) { & $Adb shell input tap ([int]$clear.x) ([int]$clear.y) | Out-Null; Start-Sleep -Milliseconds 900 } else { & $Adb shell input keyevent KEYCODE_BACK | Out-Null }
        # The app may ask to confirm.
        $ok = @(PhoneNodes) | Where-Object { $_.t -match '^(OK|Clear|DELETE|Delete|PERMANENTLY DELETE)$' } | Select-Object -First 1
        if ($ok) { & $Adb shell input tap ([int]$ok.x) ([int]$ok.y) | Out-Null; Start-Sleep -Milliseconds 600 }
    }
    & $Adb shell input keyevent KEYCODE_HOME | Out-Null; Start-Sleep -Milliseconds 500
}
function OnPhone([string]$mark) {
    $d = (& $Adb shell dumpsys notification --noredact) -join "`n"
    [bool](($d -split '(?=NotificationRecord\()') | Where-Object { $_ -match 'pkg=io\.heckel\.ntfy' -and $_.Contains($mark) })
}

$cases = @(
    @{ name = 'Allow (risky step)'; hook = 'permission_hook.js'; button = 'Allow'; expect = '"behavior":"allow"'; call = @{ tool_name = 'Bash'; tool_input = @{ command = 'rm -rf build'; description = 'MARK delete build' }; session_id = 'phone'; cwd = 'C:/t'; hook_event_name = 'PermissionRequest' } },
    @{ name = 'Always allow'; hook = 'permission_hook.js'; button = 'Always allow'; expect = 'updatedPermissions'; call = @{ tool_name = 'Bash'; tool_input = @{ command = 'npm test'; description = 'MARK run tests' }; session_id = 'phone'; cwd = 'C:/t'; hook_event_name = 'PermissionRequest'; permission_suggestions = @(@{ type = 'addRules'; rules = @(@{ toolName = 'Bash'; ruleContent = 'npm test' }); behavior = 'allow'; destination = 'session' }) } },
    @{ name = 'Deny'; hook = 'permission_hook.js'; button = 'Deny'; expect = '"behavior":"deny"'; call = @{ tool_name = 'Write'; tool_input = @{ file_path = 'C:/t/MARK.txt'; content = 'x' }; session_id = 'phone'; cwd = 'C:/t'; hook_event_name = 'PermissionRequest' } },
    @{ name = 'Question: 2nd choice'; hook = 'question_hook.js'; button = 'Orange'; expect = '":"Orange"'; call = @{ tool_name = 'AskUserQuestion'; tool_use_id = 'q-phone-1'; hook_event_name = 'PermissionRequest'; tool_input = @{ questions = @(@{ question = 'MARK which colour?'; header = 'Colour'; multiSelect = $false; options = @(@{ label = 'Blue' }, @{ label = 'Orange' }, @{ label = 'Green' }) }) } } },
    @{ name = 'Question: 3rd choice'; hook = 'question_hook.js'; button = 'Green'; expect = '":"Green"'; call = @{ tool_name = 'AskUserQuestion'; tool_use_id = 'q-phone-2'; hook_event_name = 'PermissionRequest'; tool_input = @{ questions = @(@{ question = 'MARK which colour?'; header = 'Colour'; multiSelect = $false; options = @(@{ label = 'Blue' }, @{ label = 'Orange' }, @{ label = 'Green' }) }) } } }
)
& $Adb shell input keyevent KEYCODE_HOME | Out-Null
$n = 0
foreach ($c in $cases) {
    $n++
    if ($Only -and $n -ne $Only) { continue }
    $mark = "PHONE TEST $n-$(Get-Random -Maximum 9999)"
    ClearNtfy
    $json = ($c.call | ConvertTo-Json -Depth 10 -Compress).Replace('MARK', $mark)
    $bridge = Join-Path $work "b$n"; New-Item -ItemType Directory -Force $bridge | Out-Null
    $in = Join-Path $work "in$n.json"; $out = Join-Path $work "out$n.txt"
    [System.IO.File]::WriteAllText($in, $json)
    $sent = Get-Date
    $p = Start-Process cmd.exe -ArgumentList "/c set MINI_PLAYER_BRIDGE=$bridge&& set MINI_PLAYER_WAIT_MS=90000&& node `"$(Join-Path $root $c.hook)`" < `"$in`" > `"$out`"" -WindowStyle Hidden -PassThru
    # 1. Arrives on the phone.
    $arrived = $null
    for ($i = 0; $i -lt 150 -and -not $arrived; $i++) { if (OnPhone $mark) { $arrived = Get-Date } else { Start-Sleep -Milliseconds 200 } }
    $checks++
    if (-not $arrived) { $fails++; "FAIL  $($c.name): not on the phone within 30 s"; "      hook log: " + ((Get-Content (Join-Path $bridge 'log.txt') -ErrorAction SilentlyContinue) -join ' / '); "      input: " + (Get-Content $in -Raw); try { $p.Kill() } catch { }; continue }
    # 2. Press the button in the phone's notification. MIUI folds ntfy's
    #    notifications into a stack: press "Expand" by ours until its buttons show.
    & $Adb shell cmd statusbar expand-notifications | Out-Null; Start-Sleep -Milliseconds 900
    $btn = $null
    for ($try = 0; $try -lt 4 -and -not $btn; $try++) {
        $nodes = @(PhoneNodes)
        $title = $nodes | Where-Object { $_.t.Contains($mark) } | Select-Object -First 1
        if (-not $title) { break }
        $btn = $nodes | Where-Object { $_.t -eq $c.button -and $_.y -gt $title.y -and $_.y - $title.y -lt 600 } | Sort-Object { $_.y - $title.y } | Select-Object -First 1
        if (-not $btn) {
            $exp = $nodes | Where-Object { $_.d -eq 'Expand' -and $_.y -gt 0 } | Sort-Object { [Math]::Abs($_.y - $title.y) } | Select-Object -First 1
            if (-not $exp) { break }
            & $Adb shell input tap ([int]$exp.x) ([int]$exp.y) | Out-Null; Start-Sleep -Milliseconds 800
        }
    }
    $checks++
    if (-not $btn) { $fails++; "FAIL  $($c.name): button '$($c.button)' not found under the notification"; & $Adb shell cmd statusbar collapse | Out-Null; try { $p.Kill() } catch { }; continue }
    $tapped = Get-Date
    & $Adb shell input tap ([int]$btn.x) ([int]$btn.y) | Out-Null
    # 3. Claude gets the answer.
    $done = $null
    for ($i = 0; $i -lt 150 -and -not $done; $i++) { if ($p.HasExited) { $done = Get-Date } else { Start-Sleep -Milliseconds 100 } }
    & $Adb shell cmd statusbar collapse | Out-Null
    $answer = if (Test-Path $out) { Get-Content $out -Raw } else { '' }
    $checks++
    $ok = $done -and $answer -match [regex]::Escape($c.expect)
    if (-not $ok) { $fails++; "FAIL  $($c.name): Claude got: $answer" }
    $rows += [pscustomobject]@{ tapped = $tapped.ToString('HH:mm:ss.fff'); done = $(if ($done) { $done.ToString('HH:mm:ss.fff') } else { '' }); case = $c.name; 'to phone (s)' = [Math]::Round(($arrived - $sent).TotalSeconds, 1); 'tap to Claude (s)' = $(if ($done) { [Math]::Round(($done - $tapped).TotalSeconds, 2) } else { '-' }); result = $(if ($ok) { 'OK' } else { 'FAIL' }) }
    Start-Sleep -Seconds 3
}
$rows | Format-Table -AutoSize | Out-String
Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
"phone : $checks checks, $fails failed"
