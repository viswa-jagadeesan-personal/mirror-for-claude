# Extras for Mirror for Claude: alerts, the permission box, the dashboard,
# settings, views, themes, hotkeys, snip, quick prompts and plugins.
#
# mini_player.ps1 dot-sources this file just before the window is shown, so
# everything here can use the player's own names ($window, $ui, $dir, $live,
# $launch, $say, $pasteAttachment, $jsonReader, $errorLog). It fills three
# names the player calls (they start as $null there):
#   $featTick     Claude has just finished a task
#   $featOnEntry  one entry of Claude's record was read (a dictionary)
#   $featReset    the player changed to another chat
# Keep this file plain ASCII with no BOM (Windows PowerShell reads it as ANSI).
# Nothing here may stop the player: every outside call is wrapped.

$featLogPath = Join-Path $dir 'features.log'
$featNote = {
    param($text)
    try {
        if ((Test-Path $featLogPath) -and (Get-Item $featLogPath).Length -gt 300KB) { Move-Item $featLogPath "$featLogPath.old" -Force -Confirm:$false }
        Add-Content -Path $featLogPath -Value "$(Get-Date -Format s)  $text" -Encoding ascii
    }
    catch { }
}

Add-TypeCached features -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Collections.Concurrent;
namespace MiniPlayerFeat {
    public class HotKeys : System.Windows.Forms.NativeWindow {
        [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mods, uint vk);
        [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
        public ConcurrentQueue<int> Hits = new ConcurrentQueue<int>();
        System.Collections.Generic.List<int> ids = new System.Collections.Generic.List<int>();
        public HotKeys() { CreateHandle(new System.Windows.Forms.CreateParams()); }
        public bool Add(int id, uint mods, uint vk) { bool ok = RegisterHotKey(Handle, id, mods | 0x4000, vk); if (ok) ids.Add(id); return ok; }
        public void Clear() { foreach (int id in ids) UnregisterHotKey(Handle, id); ids.Clear(); }
        protected override void WndProc(ref System.Windows.Forms.Message m) { if (m.Msg == 0x0312) Hits.Enqueue(m.WParam.ToInt32()); base.WndProc(ref m); }
    }
    public static class Flash {
        [StructLayout(LayoutKind.Sequential)] struct INFO { public uint size; public IntPtr hwnd; public uint flags; public uint count; public uint timeout; }
        [DllImport("user32.dll")] static extern bool FlashWindowEx(ref INFO info);
        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        public static bool IsFront(IntPtr h) { return GetForegroundWindow() == h; }
        public static void Start(IntPtr h) { INFO i = new INFO(); i.size = (uint)Marshal.SizeOf(i); i.hwnd = h; i.flags = 3 | 12; i.count = 0; i.timeout = 0; FlashWindowEx(ref i); }
    }
}
'@

# ---------------------------------------------------------------- settings
$featSettingsPath = Join-Path $dir 'settings.json'
$featDefaults = [ordered]@{
    sound = $true; toast = $false; flash = $true; nudge = $false; speak = $false; ntfy = ''
    alertOnAsk = $true; permissionBox = $true; hotkeys = $true; theme = 'dark'; view = 'normal'; chatList = 'auto'; buttonLabels = $false; soundKind = 'claude'
    # Weekly usage bar under the top bar (usage.ps1) and the minimized chat list.
    usageBar = $true; chatsFolded = $false; repliesFolded = $false; failAlerts = $true; autoContinue = $false; autoContinueText = 'continue'; trayIcon = $true
    # The "is out" line's x (update.ps1): the version hidden until the next one (the terminal player writes it too).
    updateDismissed = ''
    # Quiet hours and chat-app alerts (notify.js uses the same settings).
    quietFrom = ''; quietTo = ''; quietAllowApproval = $true; webhookUrl = ''; notifyOn = @('failed', 'approval', 'cap')
    # Spending caps in percent of the plan's limits (caps.js; 0 = off), and what happens at a cap.
    capWeekly = 0; capFiveHour = 0; capDaily = 0; capAction = 'ask'
    # Screen-share mode (blur) and text size (access.ps1).
    shareMode = $false; textScale = 1
    # Language of the window (lang.ps1): auto = Windows' display language, or en / es / pt / fr / de / ja / zh / hi / ar.
    language = 'auto'
    # Smart helpers (smart.ps1 / smart.js and the guard, snapshot and phone hooks).
    dangerGuard = $true; secretGuard = $true; guardPush = $true; undoSnapshots = $true; phoneAnswers = $false
    smartLine = $true; smartAlerts = $true; taskSummary = $true; stuckMinutes = 5; contextWarn = 0.8; blockBudgetUsd = 0
    prompts = @('Continue', 'Run the tests and fix what fails', 'Explain what you just did in simple words', 'Commit this work')
}
$script:featCfg = @{}
$featLoad = {
    $script:featCfg = @{}
    foreach ($k in $featDefaults.Keys) { $script:featCfg[$k] = $featDefaults[$k] }
    if (Test-Path $featSettingsPath) {
        try {
            $saved = [System.IO.File]::ReadAllText($featSettingsPath) | ConvertFrom-Json
            foreach ($p in $saved.PSObject.Properties) { if ($featDefaults.Contains($p.Name)) { $script:featCfg[$p.Name] = $p.Value } }
            $script:featCfg.prompts = @($script:featCfg.prompts | Where-Object { "$_".Trim() } | ForEach-Object { "$_" })
        }
        catch { & $featNote "settings.json could not be read, defaults used: $_" }
    }
}
# Words in the chosen language: lang.ps1 replaces this plain stand-in.
function Tr([string]$s) { $s }
$featSave = {
    try {
        # Keep every setting this window does not know (the browser player's and the
        # scanner's: remote, pushEvents, extraProjects, remoteTunnelToken ...): read the
        # file as it is now and lay this window's values over it. Before 2026-11-08 a
        # Save here wrote only $featDefaults' keys and erased all the others.
        $all = [ordered]@{}
        if (Test-Path $featSettingsPath) {
            try {
                $old = [System.IO.File]::ReadAllText($featSettingsPath) | ConvertFrom-Json
                foreach ($p in $old.PSObject.Properties) { $all[$p.Name] = $p.Value }
            }
            catch { & $featNote "settings.json could not be read before saving, only known settings kept: $_" }
        }
        foreach ($k in $script:featCfg.Keys) { $all[$k] = $script:featCfg[$k] }
        $text = [pscustomobject]$all | ConvertTo-Json -Depth 6
        [System.IO.File]::WriteAllText($featSettingsPath, $text, (New-Object System.Text.UTF8Encoding $false))
    }
    catch { & $featNote "settings could not be saved: $_" }
}
& $featLoad

# ---------------------------------------------------------------- helpers
# Work that may take long (git, node, the web) runs on its own thread; the
# feature timer hands its result back on the window's thread.
$script:featJobs = New-Object System.Collections.ArrayList
$featRun = {
    param([string]$code, $argument, [scriptblock]$done, [int]$seconds = 120)
    $ps = [powershell]::Create()
    [void]$ps.AddScript($code).AddArgument($argument)
    [void]$script:featJobs.Add(@{ ps = $ps; handle = $ps.BeginInvoke(); done = $done; started = Get-Date; seconds = $seconds })
}
$featCollect = {
    for ($i = $script:featJobs.Count - 1; $i -ge 0; $i--) {
        $job = $script:featJobs[$i]
        # A job given up on: let go once its thread has really ended (Stop / Dispose wait for
        # a running .NET call such as ReadToEnd, which froze the window until Node ended).
        if ($job.stopping) { if ($job.handle.IsCompleted) { $script:featJobs.RemoveAt($i); try { $job.ps.Dispose() } catch { } }; continue }
        $late = ((Get-Date) - $job.started).TotalSeconds -gt $job.seconds
        if (-not $job.handle.IsCompleted -and -not $late) { continue }
        $out = ''
        if ($late) { $job.stopping = $true; try { [void]$job.ps.BeginStop($null, $null) } catch { }; if ($job.done) { try { & $job.done 'TIMEOUT' } catch { & $featNote "job result: $_" } }; continue }
        $script:featJobs.RemoveAt($i)
        try { $out = ($job.ps.EndInvoke($job.handle) | Out-String).Trim() } catch { $out = "ERROR: $_" }
        try { $job.ps.Dispose() } catch { }
        if ($job.done) { try { & $job.done $out } catch { & $featNote "job result: $_" } }
    }
}
# A window shows at once and fills a moment later: $fill runs just after the window's first
# layout and drawing (Background priority is below both), so a press shows its window within
# a few ms even when filling it takes longer (Node's answer, many rows, a busy laptop).
# The data goes in as an argument (GetNewClosure would lose the player's variables).
$featAfterShow = {
    param([scriptblock]$fill, $arg)
    [void]$window.Dispatcher.BeginInvoke([System.Windows.Threading.DispatcherPriority]::Background, [Action[object]] { param($x) try { & $x.fill $x.arg } catch { & $featNote "after show: $_" } }, @{ fill = $fill; arg = $arg })
}
# Work done once while the player is idle after it starts, so first presses are as fast as later
# ones (pieces add themselves: palette list, phone window, the kept-running helper).
$script:featWarm = New-Object System.Collections.ArrayList
$featBrush = { param($hex) $b = New-Object System.Windows.Media.SolidColorBrush ([System.Windows.Media.ColorConverter]::ConvertFromString($hex)); $b.Freeze(); $b }
$featText = {
    param($text, $size = 12, $color = '#FFCCCCCC', $bold = $false)
    $t = New-Object System.Windows.Controls.TextBlock
    $t.Text = "$text"; $t.FontSize = $size; $t.Foreground = & $featBrush $color; $t.TextWrapping = 'Wrap'
    if ($bold) { $t.FontWeight = 'SemiBold' }
    $t
}
$featButton = {
    param($label, $back = '#FF3C3C3C', [scriptblock]$click)
    $b = New-Object System.Windows.Controls.Button
    $b.Content = "$label"; $b.Padding = '10,3,10,4'; $b.Margin = '0,0,6,0'; $b.FontSize = 12
    $b.Background = & $featBrush $back; $b.Foreground = & $featBrush '#FFFFFFFF'; $b.BorderBrush = & $featBrush '#FF5A5A5A'; $b.Cursor = 'Hand'
    if ($click) { $b.Add_Click($click) }
    $b
}
$featShort = { param($text, $max) $t = ("$text" -replace '\s+', ' ').Trim(); if ($t.Length -gt $max) { $t.Substring(0, $max - 3) + '...' } else { $t } }
$featHandle = { (New-Object System.Windows.Interop.WindowInteropHelper $window).Handle }
$featShowPlayer = { $window.Show(); if ($window.WindowState -eq 'Minimized') { $window.WindowState = 'Normal' }; try { [void]$window.Activate() } catch { } }

# ---------------------------------------------------------------- plugins
# Each plugins\*.ps1 is dot-sourced once at start. A plugin adds script
# blocks to these lists (see plugins\example.ps1.txt):
#   $featPlugins.done   { param($title, $text) }   Claude finished
#   $featPlugins.entry  { param($entry) }          a record entry was read
#   $featPlugins.tick   { }                         about twice a second
$featPlugins = @{ done = New-Object System.Collections.ArrayList; entry = New-Object System.Collections.ArrayList; tick = New-Object System.Collections.ArrayList }
$featPluginDir = Join-Path $dir 'plugins'
$featCallPlugins = {
    param($list, $a, $b)
    foreach ($p in @($featPlugins[$list])) { try { & $p $a $b } catch { & $featNote "plugin ($list): $_" } }
}
if (Test-Path $featPluginDir) {
    foreach ($pf in @(Get-ChildItem $featPluginDir -Filter '*.ps1' -File -ErrorAction SilentlyContinue)) {
        try { . $pf.FullName; & $featNote "plugin loaded: $($pf.Name)" } catch { & $featNote "plugin $($pf.Name) failed to load: $_" }
    }
}

# ---------------------------------------------------------------- alerts
# Inside the quiet hours (settings quietFrom / quietTo, "22:00" / "07:00";
# a range over midnight works)? Same rule as notify.js.
$featQuiet = {
    $f = "$($script:featCfg.quietFrom)".Trim(); $t = "$($script:featCfg.quietTo)".Trim()
    if ($f -notmatch '^(\d{1,2}):(\d{2})$') { return $false }; $a = [int]$Matches[1] * 60 + [int]$Matches[2]
    if ($t -notmatch '^(\d{1,2}):(\d{2})$') { return $false }; $b = [int]$Matches[1] * 60 + [int]$Matches[2]
    if ($a -ge 1440 -or $b -ge 1440 -or $a -eq $b) { return $false }
    $n = (Get-Date).Hour * 60 + (Get-Date).Minute
    if ($a -lt $b) { return ($n -ge $a -and $n -lt $b) }
    return ($n -ge $a -or $n -lt $b)
}
$script:featTray = $null
$script:featVoice = $null
$featAlert = {
    param($title, $text, [switch]$Test, [switch]$NoPhone)
    $cfg = $script:featCfg
    # Quiet hours: nothing (no flash, sound, voice or phone), except "Claude
    # needs you" when quietAllowApproval is on (the default).
    if (-not $Test -and (& $featQuiet) -and -not ($cfg.quietAllowApproval -ne $false -and "$title" -match 'question|needs you|Allow|allow')) { return }
    # Shown and spoken in the chosen language (checked above in English).
    $title = Tr "$title"; $text = Tr "$text"
    $front = $false
    try { $front = $window.IsVisible -and [MiniPlayerFeat.Flash]::IsFront((& $featHandle)) } catch { }
    if ($cfg.flash -and -not $front) { try { [MiniPlayerFeat.Flash]::Start((& $featHandle)) } catch { } }
    if ($cfg.toast) {
        try {
            if (-not $script:featTray) {
                Add-Type -AssemblyName System.Windows.Forms, System.Drawing
                $script:featTray = New-Object System.Windows.Forms.NotifyIcon
                $script:featTray.Icon = $(try { New-Object System.Drawing.Icon (Join-Path $dir 'web_assets\logo.ico'), 32, 32 } catch { [System.Drawing.SystemIcons]::Information })
                $script:featTray.Text = 'Mirror for Claude'
                $script:featTray.Add_BalloonTipClicked({ & $featShowPlayer })
                $script:featTray.Add_Click({ & $featShowPlayer })
            }
            $script:featTray.Visible = $true
            $script:featTray.ShowBalloonTip(5000, "$title", (& $featShort $text 200), 'Info')
        }
        catch { & $featNote "toast: $_" }
    }
    if ($cfg.speak) {
        try {
            if (-not $script:featVoice) { Add-Type -AssemblyName System.Speech; $script:featVoice = New-Object System.Speech.Synthesis.SpeechSynthesizer }
            $script:featVoice.SpeakAsyncCancelAll(); [void]$script:featVoice.SpeakAsync("$title")
        }
        catch { & $featNote "speak: $_" }
    }
    if ($cfg.nudge -and $window.IsVisible) {
        $script:featNudge = 0; $script:featNudgeLeft = $window.Left
        $nt = New-Object System.Windows.Threading.DispatcherTimer
        $nt.Interval = [TimeSpan]::FromMilliseconds(40)
        $nt.Add_Tick({
                param($s, $e)
                $script:featNudge++
                if ($script:featNudge -ge 8) { $window.Left = $script:featNudgeLeft; $s.Stop(); return }
                $window.Left = $script:featNudgeLeft + $(if ($script:featNudge % 2) { 6 } else { -6 })
            })
        $nt.Start()
    }
    $topic = "$($cfg.ntfy)".Trim()
    $script:featNtfyTest = [bool]$Test
    if ($topic -and -not $NoPhone) {
        & $featRun {
            param($a)
            try {
                $web = New-Object System.Net.WebClient
                $web.Headers.Add('Title', $a.title)
                $web.Encoding = [System.Text.Encoding]::UTF8
                [void]$web.UploadString("https://ntfy.sh/$($a.topic)", $a.text)
                'sent'
            }
            catch { "failed: $_" }
        } @{ topic = $topic; title = (& $featShort $title 80); text = (& $featShort $text 300) } {
            param($r)
            if ($r -ne 'sent') { & $featNote "ntfy: $r" }
            if ($script:featNtfyTest) { & $say $(if ($r -eq 'sent') { 'Test sent to your phone.' } else { "Phone alert failed: $r" }) }
        }
    }
}
$featTick = {
    param($what)
    $title = if ("$($live.customTitle)") { "$($live.customTitle)" } elseif ("$($live.title)") { "$($live.title)" } else { 'Claude' }
    $text = "$($live.claude)"
    if (-not $text) { $text = 'Claude has finished.' }
    & $featAlert 'Claude has finished' "$title`n$text"
    & $featCallPlugins 'done' $title $text
}

# ---------------------------------------------------------------- record entries
$script:featCwd = ''
$script:featFiles = [ordered]@{}
$script:featTasks = New-Object System.Collections.ArrayList
$featOnEntry = {
    param($e)
    if ($e.cwd) { $script:featCwd = "$($e.cwd)" }
    if ($featPlugins.entry.Count) { & $featCallPlugins 'entry' $e }
    if ("$($e.type)" -ne 'assistant' -or -not ($e.message -is [System.Collections.IDictionary])) { return }
    $content = $e.message.content
    if (-not ($content -is [System.Array])) { return }
    foreach ($b in $content) {
        if (-not ($b -is [System.Collections.IDictionary]) -or "$($b.type)" -ne 'tool_use') { continue }
        $in = $b.input
        if (-not ($in -is [System.Collections.IDictionary])) { continue }
        $name = "$($b.name)"
        $file = "$($in.file_path)$($in.notebook_path)"
        if ($file -and $name -in 'Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit') {
            $f = $script:featFiles[$file]
            if (-not $f) { $f = @{ read = 0; changed = 0 }; $script:featFiles[$file] = $f }
            if ($name -eq 'Read') { $f.read++ } else { $f.changed++ }
            $f.at = Get-Date
            if ($script:featFiles.Count -gt 400) { $script:featFiles.RemoveAt(0) }
        }
        elseif ($name -eq 'TodoWrite' -and $in.todos -is [System.Array]) {
            $script:featTasks.Clear()
            foreach ($t in $in.todos) { [void]$script:featTasks.Add(@{ id = "$($script:featTasks.Count + 1)"; text = "$($t.content)"; status = "$($t.status)" }) }
        }
        elseif ($name -eq 'TaskCreate') {
            [void]$script:featTasks.Add(@{ id = "$($script:featTasks.Count + 1)"; text = "$($in.subject)$(if (-not $in.subject) { $in.description })"; status = 'pending' })
        }
        elseif ($name -eq 'TaskUpdate') {
            foreach ($t in $script:featTasks) { if ($t.id -eq "$($in.taskId)" -and "$($in.status)") { $t.status = "$($in.status)" } }
        }
    }
    $script:featDashDirty = $true
}
$featReset = {
    $script:featFiles.Clear(); $script:featTasks.Clear(); $script:featCwd = ''; $script:featDashDirty = $true
}

# ---------------------------------------------------------------- permission box
$permFile = Join-Path $dir 'bridge\permission.json'
$permAnswerFile = Join-Path $dir 'bridge\permission_answer.json'
$script:permShown = ''; $script:permAnswered = ''
$permBox = New-Object System.Windows.Controls.Border
# As Claude's .permissionRequestContainer: #3C3C3C, 1 px #454545, radius 8, padding 8.
$permBox.Background = & $featBrush '#FF3C3C3C'; $permBox.BorderBrush = & $featBrush '#FF454545'; $permBox.BorderThickness = 1
$permBox.CornerRadius = 8; $permBox.Padding = '8'; $permBox.Margin = '8,0,8,4'
$permBox.VerticalAlignment = 'Bottom'; $permBox.Visibility = 'Collapsed'
[System.Windows.Controls.Panel]::SetZIndex($permBox, 6)
[System.Windows.Controls.Grid]::SetRow($permBox, 3)
$permStack = New-Object System.Windows.Controls.StackPanel
$permBox.Child = $permStack
try { [void]$ui.QuestionScroll.Parent.Children.Add($permBox) } catch { & $featNote "permission box could not be placed: $_" }

$permAnswer = {
    param($id, $action)
    $permBox.Visibility = 'Collapsed'; $script:permAnswered = $id; $script:permShown = ''
    try {
        $tmp = "$permAnswerFile.tmp"
        [System.IO.File]::WriteAllText($tmp, (@{ id = $id; action = $action } | ConvertTo-Json -Compress), (New-Object System.Text.UTF8Encoding $false))
        if (Test-Path $permAnswerFile) { [System.IO.File]::Delete($permAnswerFile) }
        [System.IO.File]::Move($tmp, $permAnswerFile)
        & $say $(switch ($action) { 'allow' { 'Allowed.' } 'always' { 'Allowed, and Claude will not ask again for this.' } default { 'Denied.' } })
    }
    catch { & $featNote "permission answer: $_"; & $say 'The answer could not be passed on. Please answer in VS Code.' }
}
$permDetail = {
    param($tool, $in)
    if (-not ($in -is [System.Collections.IDictionary])) { return '' }
    switch -Regex ($tool) {
        '^(Bash|PowerShell)$' { return "$($in.command)" }
        '^(Edit|MultiEdit)$' { return "$($in.file_path)`n- $(& $featShort $in.old_string 160)`n+ $(& $featShort $in.new_string 160)" }
        '^(Write|Read|NotebookEdit)$' { return "$($in.file_path)$($in.notebook_path)" }
        '^WebFetch$' { return "$($in.url)" }
    }
    try { return (& $featShort ($jsonReader.Serialize($in)) 500) } catch { return '' }
}
# The title as Claude's panel words it for that tool (bold, 1.1em).
$permTitle = {
    param($tool, $in)
    $file = ''
    if ($in -is [System.Collections.IDictionary] -and "$($in.file_path)$($in.notebook_path)") { $file = Split-Path -Leaf "$($in.file_path)$($in.notebook_path)" }
    switch -Regex ($tool) {
        '^Bash$' { return (Tr ('Allow this {x} command?'.Replace('{x}', 'bash'))) }
        '^PowerShell$' { return (Tr ('Allow this {x} command?'.Replace('{x}', 'PowerShell'))) }
        '^(Edit|MultiEdit|NotebookEdit)$' { if ($file) { return (Tr ('Make this edit to {x}?'.Replace('{x}', $file))) } }
        '^Write$' { if ($file) { return (Tr ('Allow write to {x}?'.Replace('{x}', $file))) } }
        '^Read$' { if ($file) { return (Tr ('Allow reading from {x}?'.Replace('{x}', $file))) } }
        '^WebFetch$' { return Tr 'Allow fetching this URL?' }
    }
    Tr 'Allow this?'
}
# One answer as the panel's .button: full width, left aligned, padding 6 8,
# radius 4, weight 500, its number at 0.6; the first one blue and bold.
$permButtonLook = [Windows.Markup.XamlReader]::Parse(@'
<ControlTemplate xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml" TargetType="Button">
  <Grid>
    <Border CornerRadius="4" Background="{TemplateBinding Background}" BorderBrush="{TemplateBinding BorderBrush}"
            BorderThickness="{TemplateBinding BorderThickness}" Padding="{TemplateBinding Padding}">
      <ContentPresenter HorizontalAlignment="Stretch" VerticalAlignment="Center"/>
    </Border>
    <Border x:Name="Lit" CornerRadius="4" Background="#1AFFFFFF" Visibility="Collapsed" IsHitTestVisible="False"/>
  </Grid>
  <ControlTemplate.Triggers>
    <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="Lit" Property="Visibility" Value="Visible"/></Trigger>
  </ControlTemplate.Triggers>
</ControlTemplate>
'@)
$permOption = {
    param($number, $label, $first, [scriptblock]$click)
    $b = New-Object System.Windows.Controls.Button
    $b.Template = $permButtonLook; $b.Padding = '8,6,8,6'; $b.Cursor = 'Hand'; $b.HorizontalAlignment = 'Stretch'
    $b.FontSize = 13; $b.FontWeight = $(if ($first) { 'Bold' } else { 'Medium' })
    $b.Background = & $featBrush $(if ($first) { '#FF0E639C' } else { '#00000000' })
    $b.Foreground = & $featBrush $(if ($first) { '#FFFFFFFF' } else { '#FFCCCCCC' })
    $b.BorderBrush = & $featBrush '#1AFFFFFF'; $b.BorderThickness = $(if ($first) { 0 } else { 1 })
    $grid = New-Object System.Windows.Controls.Grid
    foreach ($w in 'Auto', '*') { $c = New-Object System.Windows.Controls.ColumnDefinition; $c.Width = [System.Windows.GridLengthConverter]::new().ConvertFromString($w); [void]$grid.ColumnDefinitions.Add($c) }
    $num = New-Object System.Windows.Controls.TextBlock
    $num.Text = "$number"; $num.Opacity = 0.6; $num.Margin = '0,0,4,0'
    $words = New-Object System.Windows.Controls.TextBlock
    $words.Text = Tr $label; $words.TextWrapping = 'Wrap'
    [System.Windows.Controls.Grid]::SetColumn($words, 1)
    [void]$grid.Children.Add($num); [void]$grid.Children.Add($words)
    $b.Content = $grid
    if ($click) { $b.Add_Click($click) }
    $b
}
# Esc says No, and 1 / 2 / 3 pick an answer (outside a text box), as in the panel.
$window.Add_PreviewKeyDown({
        param($s, $e)
        if ($permBox.Visibility -ne 'Visible' -or $script:questionDrawn -or -not $script:permButtons) { return }
        if ([System.Windows.Input.Keyboard]::Modifiers -ne [System.Windows.Input.ModifierKeys]::None) { return }
        $key = "$($e.Key)"
        $focused = [System.Windows.Input.Keyboard]::FocusedElement
        $inBox = $focused -is [System.Windows.Controls.Primitives.TextBoxBase]
        # (Not while words are being typed somewhere: Esc there is theirs.)
        if ($key -eq 'Escape') { if (-not ($inBox -and "$($focused.Text)")) { $e.Handled = $true; & $permAnswer $script:permId 'deny' }; return }
        if ($inBox) { return }
        $at = @{ D1 = 0; NumPad1 = 0; D2 = 1; NumPad2 = 1; D3 = 2; NumPad3 = 2 }[$key]
        if ($null -ne $at -and $at -lt $script:permButtons.Children.Count) {
            $e.Handled = $true
            $script:permButtons.Children[$at].RaiseEvent((New-Object System.Windows.RoutedEventArgs ([System.Windows.Controls.Button]::ClickEvent)))
        }
    })
$permRender = {
    param($req)
    $permStack.Children.Clear()
    $id = "$($req.id)"
    $script:featPermWords = "$($req.words)"
    $head = & $featText (& $permTitle "$($req.tool)" $req.input) 14.3 '#FFCCCCCC'
    $head.FontWeight = 'Bold'; $head.Margin = '0,0,0,4'
    [void]$permStack.Children.Add($head)
    # The hook's own wording (Edit, Write, Read, web ...) in the chosen language; a command's
    # description is Claude's own words and stays as written (LangSkip keeps the walker off).
    $shownWords = if ("$($req.tool)" -in 'Bash', 'PowerShell') { "$($req.words)" } else { Tr "$($req.words)" }
    $words = & $featText $shownWords 13 '#FFCCCCCC' $true
    $words.Name = 'LangSkip'
    $words.Margin = '0,2,0,6'
    [void]$permStack.Children.Add($words)
    $detail = & $permDetail "$($req.tool)" $req.input
    if ($detail) {
        $box = New-Object System.Windows.Controls.TextBox
        $box.Text = $detail; $box.IsReadOnly = $true; $box.TextWrapping = 'Wrap'; $box.MaxHeight = 110
        $box.VerticalScrollBarVisibility = 'Auto'; $box.FontFamily = 'Consolas'; $box.FontSize = 11.5
        $box.Background = & $featBrush '#FF161616'; $box.Foreground = & $featBrush '#FFCCCCCC'; $box.BorderThickness = 0; $box.Padding = '6,4,6,4'
        $box.Margin = '0,0,0,8'
        [void]$permStack.Children.Add($box)
    }
    # The answers in a column, 8 apart (Claude's .buttonContainer), as the panel words them.
    $row = New-Object System.Windows.Controls.StackPanel
    $row.Margin = '0,8,0,0'
    $script:permId = $id; $script:permButtons = $row
    $n = 1
    [void]$row.Children.Add((& $permOption ($n++) 'Yes' $true { & $permAnswer $script:permId 'allow' }))
    if ($req.canAlways) { $b = & $permOption ($n++) "Yes, and don't ask again" $false { & $permAnswer $script:permId 'always' }; $b.Margin = '0,8,0,0'; [void]$row.Children.Add($b) }
    $b = & $permOption ($n++) 'No' $false { & $permAnswer $script:permId 'deny' }; $b.Margin = '0,8,0,0'; [void]$row.Children.Add($b)
    [void]$permStack.Children.Add($row)
    # The hint under the answers (0.85em, #A1A1A1); the chat's folder and tool at the right.
    $hints = New-Object System.Windows.Controls.DockPanel
    $hints.Margin = '0,8,0,0'
    $folder = if ("$($req.cwd)") { Split-Path -Leaf "$($req.cwd)" } else { '' }
    $where = & $featText "$folder  ($($req.tool))".Trim() 11 '#FF777777'
    $where.Name = 'LangSkip'; [System.Windows.Controls.DockPanel]::SetDock($where, 'Right')
    [void]$hints.Children.Add($where)
    [void]$hints.Children.Add((& $featText (Tr 'Esc to cancel') 11.05 '#FFA1A1A1'))
    [void]$permStack.Children.Add($hints)
    $permBox.Visibility = 'Visible'
}
$permCheck = {
    if (-not (Test-Path $permFile)) {
        if ($permBox.Visibility -eq 'Visible') { $permBox.Visibility = 'Collapsed'; $script:permShown = '' }
        return
    }
    if (-not $script:featCfg.permissionBox) { return }
    $req = $null
    try { $req = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText($permFile)) } catch { return }
    if (-not ($req -is [System.Collections.IDictionary])) { return }
    $id = "$($req.id)"
    if (-not $id -or $id -eq $script:permShown -or $id -eq $script:permAnswered) { return }
    $script:permShown = $id
    & $permRender $req
    if ($script:featCfg.alertOnAsk) { & $featAlert 'Claude needs your OK' "$($req.words)" }
}

# ---------------------------------------------------------------- views
$script:featViewApplied = ''
$featApplyView = {
    $view = "$($script:featCfg.view)"
    if ($view -eq $script:featViewApplied) { return }
    if ($script:featViewApplied -eq 'compact' -and $script:featTallHeight) { $window.Height = $script:featTallHeight }
    switch ($view) {
        'compact' {
            $ui.PictureBox.Visibility = 'Collapsed'; $ui.ClaudeBox.Visibility = 'Collapsed'
            $script:featTallHeight = $window.Height; $window.Height = [Math]::Max($window.MinHeight, 170)
        }
        'chat' { $ui.PictureBox.Visibility = 'Collapsed'; $ui.ClaudeBox.Visibility = 'Visible' }
        default { $ui.ClaudeBox.Visibility = 'Visible' }
    }
    $script:featViewApplied = $view
}
$featNextView = {
    $order = @('normal', 'chat', 'compact')
    $i = [Array]::IndexOf($order, "$($script:featCfg.view)")
    $script:featCfg.view = $order[($i + 1) % $order.Count]
    & $featApplyView; & $featSave
    & $say ((Tr 'View: {x}').Replace('{x}', (Tr "$($featViewNames["$($script:featCfg.view)"])")))
}

# ---------------------------------------------------------------- themes
# The player's colours are fixed in its layout, so a theme swaps known
# colours for others wherever they appear. What was swapped is remembered
# so going back to the dark theme puts the old colours back.
$featThemes = @{
    light    = @{
        '#FF252526' = '#FFF3F3F3'; '#FF303031' = '#FFE4E4E4'; '#FF3C3C3C' = '#FFFFFFFF'; '#FF474747' = '#FFC4C4C4'; '#FF414141' = '#FFC4C4C4'
        '#FFCCCCCC' = '#FF1F1F1F'; '#FFBABABA' = '#FF333333'; '#FF9A9A9A' = '#FF5F5F5F'; '#FF828282' = '#FF616161'; '#FF777777' = '#FF6A6A6A'
        '#FF989898' = '#FF616161'; '#FFA1A1A1' = '#FF5F5F5F'; '#FF161616' = '#FFEAEAEA'; '#FF1A1A1B' = '#FFEDEDED'; '#FF3B3B3C' = '#FFDDDDDD'
        '#FF4A4A4A' = '#FFDADADA'; '#FF383838' = '#FFDADADA'; '#FF181818' = '#FFE0E0E0'; '#FF1E2A22' = '#FFE3F2E7'; '#FF5B5B5B' = '#FF8A8A8A'
        # chat list (chats.ps1): strip, edge, chosen row, small text, tag words
        '#FF2A2A2B' = '#FFEBEBEB'; '#FF3A3A3A' = '#FFC4C4C4'; '#FF37373D' = '#FFD4D4DA'; '#FF8A8A8A' = '#FF5F5F5F'; '#FF4FA3E0' = '#FF0E639C'
        '#FFF2C14E' = '#FF8A5D00'; '#FFE8957D' = '#FFA8401F'; '#FFC9A7E8' = '#FF6E3FA8'; '#FF8FD9A8' = '#FF23753F'; '#FF9CC8F0' = '#FF135F9E'
    }
    contrast = @{
        '#FF252526' = '#FF000000'; '#FF303031' = '#FF000000'; '#FF3C3C3C' = '#FF0A0A0A'; '#FF474747' = '#FF6FC3DF'; '#FF414141' = '#FF6FC3DF'
        '#FFCCCCCC' = '#FFFFFFFF'; '#FFBABABA' = '#FFFFFFFF'; '#FF9A9A9A' = '#FFE0E0E0'; '#FF828282' = '#FFE0E0E0'; '#FF777777' = '#FFD0D0D0'
        '#FF989898' = '#FFE0E0E0'; '#FFA1A1A1' = '#FFE0E0E0'; '#FF161616' = '#FF000000'; '#FF1A1A1B' = '#FF000000'; '#FF3B3B3C' = '#FF1A1A1A'
        '#FF4A4A4A' = '#FF1A1A1A'; '#FF383838' = '#FF1A1A1A'; '#FF181818' = '#FF000000'
        '#FF2A2A2B' = '#FF000000'; '#FF3A3A3A' = '#FF6FC3DF'; '#FF37373D' = '#FF1A1A1A'; '#FF8A8A8A' = '#FFE0E0E0'
    }
}
# Colour-blind safe (Phase 7): the dark theme with blue for done and orange for failed
# (never green against red); every state also has its word and sign.
$featThemes['colorblind'] = @{
    '#FF89D185' = '#FF3794FF'; '#FF8FD9A8' = '#FF6CB6FF'; '#FF23753F' = '#FF0E639C'
    '#FFF14C4C' = '#FFFF9F1C'; '#FFC74E39' = '#FFE8890C'; '#FFF48771' = '#FFFFB347'; '#FFA1260D' = '#FFB86E00'
}
# The readable grey of side notes and IN / OUT labels (mini_player.ps1 #8C8C8D).
$featThemes.light['#FF8C8C8D'] = '#FF666666'
$featThemes.contrast['#FF8C8C8D'] = '#FFD0D0D0'
# Claude's panel 2.1.335 values: input edge (message box, your message, Allow box),
# day line, effort word.
$featThemes.light['#FF454545'] = '#FFC4C4C4'; $featThemes.contrast['#FF454545'] = '#FF6FC3DF'
$featThemes.light['#FF797979'] = '#FF6A6A6A'; $featThemes.contrast['#FF797979'] = '#FFD0D0D0'
$featThemes.light['#FFA5A5A5'] = '#FF5F5F5F'; $featThemes.contrast['#FFA5A5A5'] = '#FFE0E0E0'
$script:featSwapped = New-Object System.Collections.ArrayList
$featBrushProps = @('Background', 'Foreground', 'BorderBrush', 'Fill', 'Stroke')
$featPaint = {
    param($root, $map)
    if (-not $root) { return }
    $todo = New-Object System.Collections.Stack
    $todo.Push($root)
    while ($todo.Count) {
        $el = $todo.Pop()
        foreach ($prop in $featBrushProps) {
            $p = $null
            try { $p = $el.GetType().GetProperty($prop) } catch { }
            if (-not $p -or -not $p.CanWrite) { continue }
            $brush = $null
            try { $brush = $p.GetValue($el) } catch { continue }
            if (-not ($brush -is [System.Windows.Media.SolidColorBrush])) { continue }
            $new = $map["$($brush.Color)"]
            if (-not $new) { continue }
            try { $p.SetValue($el, (& $featBrush $new)); [void]$script:featSwapped.Add(@((New-Object System.WeakReference $el), $p, $brush)) } catch { }
        }
        if ($el -is [System.Windows.Media.Visual]) {
            $n = [System.Windows.Media.VisualTreeHelper]::GetChildrenCount($el)
            for ($i = 0; $i -lt $n; $i++) { $todo.Push([System.Windows.Media.VisualTreeHelper]::GetChild($el, $i)) }
        }
    }
    if ($script:featSwapped.Count -gt 20000) {
        $alive = @($script:featSwapped | Where-Object { $_[0].IsAlive })
        $script:featSwapped.Clear(); foreach ($a in $alive) { [void]$script:featSwapped.Add($a) }
    }
}
$script:featThemeApplied = 'dark'
$featApplyTheme = {
    $theme = "$($script:featCfg.theme)"
    if ($theme -ne $script:featThemeApplied) {
        foreach ($s in $script:featSwapped) { $el = $s[0].Target; if ($el) { try { $s[1].SetValue($el, $s[2]) } catch { } } }
        $script:featSwapped.Clear()
        $script:featThemeApplied = $theme
        $script:featChatFirst = $null
        if ($featThemes[$theme]) { & $featPaint $window $featThemes[$theme] }
        return
    }
    $map = $featThemes[$theme]
    if (-not $map) { return }
    # Afterwards only what the player draws anew is painted: the newest rows
    # of the conversation, the question box and the bottom area. The whole
    # window is painted again when the conversation was redrawn from the top.
    $first = if ($ui.ChatPanel.Children.Count) { $ui.ChatPanel.Children[0] } else { $null }
    if (-not [object]::ReferenceEquals($first, $script:featChatFirst)) { $script:featChatFirst = $first; & $featPaint $window $map; return }
    $kids = $ui.ChatPanel.Children
    for ($i = [Math]::Max(0, $kids.Count - 3); $i -lt $kids.Count; $i++) { & $featPaint $kids[$i] $map }
    foreach ($part in @($ui.QuestionPanel, $ui.QueuePanel, $ui.ThinkRow, $ui.WorkRow, $ui.BottomRow, $ui.AttachRow)) { & $featPaint $part $map }
}

# ---------------------------------------------------------------- quick prompts
$featPromptsMenu = New-Object System.Windows.Controls.ContextMenu
$featUsePrompt = {
    param($text)
    & $featShowPlayer
    $box = $ui.MessageInput
    if ("$($box.Text)".Trim()) { $box.Text = "$($box.Text.TrimEnd()) $text" } else { $box.Text = "$text" }
    $box.CaretIndex = $box.Text.Length
    [void]$box.Focus()
    & $say 'Press Enter to send.'
}
$featOpenPrompts = {
    param($target)
    $featPromptsMenu.Items.Clear()
    $n = 0
    foreach ($p in @($script:featCfg.prompts)) {
        $n++
        $item = New-Object System.Windows.Controls.MenuItem
        $item.Header = $(if ($n -le 9) { "$n   $p" } else { "$p" })
        $item.Tag = "$p"
        $item.Add_Click({ param($s, $e) & $featUsePrompt $s.Tag })
        [void]$featPromptsMenu.Items.Add($item)
    }
    [void]$featPromptsMenu.Items.Add((New-Object System.Windows.Controls.Separator))
    $edit = New-Object System.Windows.Controls.MenuItem
    $edit.Header = 'Change these...'
    $edit.Add_Click({ & $featOpenSettings })
    [void]$featPromptsMenu.Items.Add($edit)
    $featPromptsMenu.PlacementTarget = $target
    $featPromptsMenu.Placement = 'Top'
    $featPromptsMenu.IsOpen = $true
}

# ---------------------------------------------------------------- snip
$script:featSnipUntil = $null
$featSnip = {
    $script:featSnipSeq = [MiniPlayer.Native]::GetClipboardSequenceNumber()
    $script:featSnipUntil = (Get-Date).AddSeconds(90)
    try { & $launch 'ms-screenclip:' $null } catch { & $featNote "snip: $_"; $script:featSnipUntil = $null; return }
    & $say 'Draw a box around what you want. It is added to your message.'
}
$featSnipCheck = {
    if (-not $script:featSnipUntil) { return }
    if ((Get-Date) -gt $script:featSnipUntil) { $script:featSnipUntil = $null; & $say ''; return }
    if ([MiniPlayer.Native]::GetClipboardSequenceNumber() -eq $script:featSnipSeq) { return }
    $script:featSnipSeq = [MiniPlayer.Native]::GetClipboardSequenceNumber()
    $has = $false
    try { $has = [System.Windows.Clipboard]::ContainsImage() } catch { }
    if (-not $has) { return }
    $script:featSnipUntil = $null
    & $featShowPlayer
    [void](& $pasteAttachment)
    [void]$ui.MessageInput.Focus()
    & $say 'Picture added. Type your message and press Enter.'
}

# ---------------------------------------------------------------- dashboard
$featDashXaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Claude Dashboard" Width="520" Height="600" Topmost="True" Background="#FF252526" WindowStartupLocation="Manual"
        FontFamily="Segoe UI" ShowInTaskbar="True">
  <Grid>
    <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="*"/><RowDefinition Height="Auto"/></Grid.RowDefinitions>
    <WrapPanel x:Name="Tabs" Grid.Row="0" Margin="10,10,10,4"/>
    <ScrollViewer Grid.Row="1" VerticalScrollBarVisibility="Auto" Margin="10,4,4,4">
      <StackPanel x:Name="Body" Margin="0,0,8,0"/>
    </ScrollViewer>
    <TextBlock x:Name="Foot" Grid.Row="2" Margin="12,4,12,8" Foreground="#FF828282" FontSize="11" TextWrapping="Wrap"/>
  </Grid>
</Window>
'@
$script:featDash = $null; $script:featDashTab = 'files'
$script:featUsage = $null; $script:featUsageAt = [datetime]::MinValue; $script:featUsageBusy = $false
$script:featGit = $null; $script:featGitAt = [datetime]::MinValue; $script:featGitBusy = $false; $script:featGitFor = ''
$featNum = { param($n) $n = [double]$n; if ($n -ge 1e6) { '{0:0.0}M' -f ($n / 1e6) } elseif ($n -ge 1e3) { '{0:0.0}k' -f ($n / 1e3) } else { "$n" } }
$featUsageRefresh = {
    if ($script:featUsageBusy) { return }
    $script:featUsageBusy = $true
    & $featRun {
        param($a)
        $out = & node $a.script scan $a.out 2>&1
        if ($LASTEXITCODE) { "ERROR: $out" } else { 'ok' }
    } @{ script = (Join-Path $dir 'usage_scan.js'); out = (Join-Path $dir 'usage.json') } {
        param($r)
        $script:featUsageBusy = $false; $script:featUsageAt = Get-Date
        if ($r -ne 'ok') { & $featNote "usage scan: $r"; return }
        try { $script:featUsage = $jsonReader.DeserializeObject([System.IO.File]::ReadAllText((Join-Path $dir 'usage.json'))) } catch { }
        $script:featDashDirty = $true
    }
}
$featGitRefresh = {
    $cwd = $script:featCwd
    if (-not $cwd -or $script:featGitBusy) { return }
    $script:featGitBusy = $true; $script:featGitFor = $cwd
    & $featRun {
        param($cwd)
        $r = @{}
        $r.inside = ((& git -C $cwd rev-parse --is-inside-work-tree 2>$null) -eq 'true')
        if ($r.inside) {
            $r.branch = "$(& git -C $cwd rev-parse --abbrev-ref HEAD 2>$null)"
            $r.remote = "$(& git -C $cwd remote get-url origin 2>$null)"
            $r.changed = @(& git -C $cwd status --porcelain 2>$null).Count
            $ahead = & git -C $cwd rev-list --count '@{u}..HEAD' 2>$null
            $r.upstream = ($LASTEXITCODE -eq 0)
            $r.ahead = if ($r.upstream) { [int]"$ahead" } else { [int]"$(& git -C $cwd rev-list --count HEAD 2>$null)" }
            $r.log = @(& git -C $cwd log -8 '--pretty=format:%h  %s  (%cr)' 2>$null)
        }
        $r | ConvertTo-Json -Compress -Depth 3
    } $cwd {
        param($r)
        $script:featGitBusy = $false; $script:featGitAt = Get-Date
        try { $script:featGit = $r | ConvertFrom-Json } catch { $script:featGit = $null; & $featNote "git status: $r" }
        $script:featDashDirty = $true
    }
}
$featPush = {
    $g = $script:featGit; $cwd = $script:featGitFor
    if (-not $g -or -not $cwd) { return }
    $ask = [System.Windows.MessageBox]::Show((Tr "Push $($g.ahead) commit(s) of $(Split-Path -Leaf $cwd) ($($g.branch)) to GitHub now?"), (Tr 'Push to GitHub'), 'YesNo', 'Question')
    if ("$ask" -ne 'Yes') { return }
    $script:featPushNote = 'Pushing...'; $script:featDashDirty = $true
    & $featRun {
        param($cwd)
        $out = & git -C $cwd push 2>&1 | Out-String
        "$LASTEXITCODE|$out"
    } $cwd {
        param($r)
        $code, $out = $r -split '\|', 2
        $script:featPushNote = if ($code -eq '0') { "Pushed to GitHub." } else { "Push to GitHub failed: $(& $featShort $out 300)" }
        & $featNote "push $cwd -> $code $(& $featShort $out 300)"
        $script:featGitAt = [datetime]::MinValue; $script:featDashDirty = $true
    }
}
$featDashRow = {
    param($text, $sub, $color = '#FFCCCCCC', [scriptblock]$click, $tag)
    $b = New-Object System.Windows.Controls.Border
    $b.Padding = '6,4,6,4'; $b.Margin = '0,0,0,2'; $b.CornerRadius = 4; $b.Background = & $featBrush '#FF2D2D2E'
    $s = New-Object System.Windows.Controls.StackPanel
    # Fixed words in the chosen language here (Tr allows the short {name} keys); the walker stays off.
    $one = & $featText (Tr "$text") 12.5 $color; $one.Name = 'LangSkip'; [void]$s.Children.Add($one)
    if ($sub) { $two = & $featText (Tr "$sub") 11 '#FF828282'; $two.Name = 'LangSkip'; [void]$s.Children.Add($two) }
    $b.Child = $s
    if ($click) { $b.Cursor = 'Hand'; $b.Tag = $tag; $b.Add_MouseLeftButtonUp($click) }
    $b
}
$featDashHeading = { param($text) $t = & $featText (Tr "$text") 13 '#FFCCCCCC' $true; $t.Name = 'LangSkip'; $t.Margin = '0,10,0,4'; $t }
$featRenderDash = {
    $d = $script:featDash
    if (-not $d -or -not $d.win.IsVisible) { return }
    $script:featDashDirty = $false
    foreach ($t in $d.tabs.Children) { $t.Background = & $featBrush $(if ($t.Tag -eq $script:featDashTab) { '#FF0E639C' } else { '#FF3C3C3C' }) }
    $body = $d.body; $body.Children.Clear()
    $add = { param($el) [void]$body.Children.Add($el) }
    switch ($script:featDashTab) {
        'files' {
            if (-not $script:featFiles.Count) { & $add (& $featText 'No files read or changed in this chat yet.' 12 '#FF828282'); break }
            $changed = @($script:featFiles.Keys | Where-Object { $script:featFiles[$_].changed })
            $read = @($script:featFiles.Keys | Where-Object { -not $script:featFiles[$_].changed })
            foreach ($group in @(@('Changed', $changed), @('Only read', $read))) {
                if (-not $group[1].Count) { continue }
                & $add (& $featDashHeading "$($group[0]) ($($group[1].Count))")
                foreach ($f in ($group[1] | Sort-Object { $script:featFiles[$_].at } -Descending)) {
                    $i = $script:featFiles[$f]
                    $sub = "$f  -  $(if ($i.changed) { "changed $($i.changed)x" })$(if ($i.changed -and $i.read) { ', ' })$(if ($i.read) { "read $($i.read)x" })"
                    & $add (& $featDashRow (Split-Path -Leaf $f) $sub '#FFCCCCCC' { param($s, $e) try { & $launch 'code' "-g `"$($s.Tag)`"" } catch { } } $f)
                }
            }
            $d.foot.Text = 'Click a file to open it in VS Code.'
        }
        'tasks' {
            if (-not $script:featTasks.Count) { & $add (& $featText 'Claude has not made a task list in this chat.' 12 '#FF828282'); break }
            $doneCount = @($script:featTasks | Where-Object { $_.status -eq 'completed' }).Count
            & $add (& $featDashHeading "$doneCount of $($script:featTasks.Count) done")
            foreach ($t in $script:featTasks) {
                $mark = switch ($t.status) { 'completed' { [char]0x2714 } 'in_progress' { [char]0x25B6 } default { [char]0x25CB } }
                $color = switch ($t.status) { 'completed' { '#FF74C991' } 'in_progress' { '#FFE2C08D' } default { '#FFCCCCCC' } }
                & $add (& $featDashRow "$mark  $($t.text)" '' $color)
            }
            $d.foot.Text = ''
        }
        'usage' {
            $u = $script:featUsage
            if (-not $u) { & $add (& $featText 'Counting tokens from your records...' 12 '#FF828282'); break }
            $tot = $u.todayUsage.total
            & $add (& $featDashHeading "Today ($($u.today))")
            & $add (& $featDashRow "$(& $featNum ($tot.input + $tot.output + $tot.cacheRead + $tot.cacheWrite)) tokens in all" "written by Claude $(& $featNum $tot.output)  -  read fresh $(& $featNum $tot.input)  -  from cache $(& $featNum $tot.cacheRead)  -  to cache $(& $featNum $tot.cacheWrite)  -  $($tot.messages) replies")
            foreach ($k in @($u.todayUsage.byModel.Keys)) { $m = $u.todayUsage.byModel[$k]; & $add (& $featDashRow "  $k" "$(& $featNum ($m.input + $m.output + $m.cacheRead + $m.cacheWrite)) tokens, $($m.messages) replies" '#FFBABABA') }
            $mt = $u.monthUsage.total
            & $add (& $featDashHeading "This month ($($u.month))")
            & $add (& $featDashRow "$(& $featNum ($mt.input + $mt.output + $mt.cacheRead + $mt.cacheWrite)) tokens in all" "written by Claude $(& $featNum $mt.output)  -  $($mt.messages) replies")
            & $add (& $featDashHeading 'Last 14 days')
            $max = 1; foreach ($day in $u.last14) { if ($day.tokens -gt $max) { $max = $day.tokens } }
            foreach ($day in $u.last14) {
                $g = New-Object System.Windows.Controls.Grid
                $c1 = New-Object System.Windows.Controls.ColumnDefinition; $c1.Width = 80
                $c2 = New-Object System.Windows.Controls.ColumnDefinition
                $c3 = New-Object System.Windows.Controls.ColumnDefinition; $c3.Width = 60
                $g.ColumnDefinitions.Add($c1); $g.ColumnDefinitions.Add($c2); $g.ColumnDefinitions.Add($c3)
                $l = & $featText ("$($day.day)".Substring(5)) 11 '#FF9A9A9A'
                $bar = New-Object System.Windows.Shapes.Rectangle
                $bar.Height = 9; $bar.RadiusX = 2; $bar.RadiusY = 2; $bar.HorizontalAlignment = 'Left'; $bar.Fill = & $featBrush '#FFD97757'
                $bar.Width = [Math]::Max(1, 300 * $day.tokens / $max)
                $n = & $featText (& $featNum $day.tokens) 11 '#FF9A9A9A'
                [System.Windows.Controls.Grid]::SetColumn($bar, 1); [System.Windows.Controls.Grid]::SetColumn($n, 2)
                [void]$g.Children.Add($l); [void]$g.Children.Add($bar); [void]$g.Children.Add($n); $g.Margin = '0,1,0,1'
                & $add $g
            }
            $btn = & $featButton 'Make a report of today' '#FF0E639C' {
                & $say 'Making the day report...'
                & $featRun { param($s) & node $s report 2>&1 | Out-String } (Join-Path $dir 'usage_scan.js') {
                    param($r)
                    $file = "$r".Trim()
                    if (Test-Path $file) { & $launch $file $null; & $say "Report saved: $file" } else { & $say 'The report could not be made.'; & $featNote "report: $r" }
                }
            }
            $btn.Margin = '0,12,0,0'; $btn.HorizontalAlignment = 'Left'
            & $add $btn
            $d.foot.Text = Tr "Counted $(([datetime]$script:featUsageAt).ToString('HH:mm:ss')). Tokens are counted from your own Claude records on this laptop."
        }
        'sessions' {
            $u = $script:featUsage
            if (-not $u) { & $add (& $featText 'Reading your chats...' 12 '#FF828282'); break }
            foreach ($s in @($u.sessions | Select-Object -First 40)) {
                $when = try { ([datetime]$s.modified).ToLocalTime().ToString('dd MMM HH:mm') } catch { '' }
                $t = $s.tokens
                $sub = "$(Split-Path -Leaf "$($s.cwd)")  -  $when  -  $($s.userMessages) messages  -  $(& $featNum ($t.input + $t.output + $t.cacheRead + $t.cacheWrite)) tokens"
                $title = if ("$($s.title)") { "$($s.title)" } else { 'Untitled chat' }
                & $add (& $featDashRow $title $sub '#FFCCCCCC' {
                        param($src, $e)
                        try { [System.Windows.Clipboard]::SetText("claude --resume $($src.Tag)"); $script:featDash.foot.Text = Tr "Copied: claude --resume $($src.Tag)  (paste it in a terminal to go back to that chat)" } catch { }
                    } "$($s.id)")
            }
            $d.foot.Text = 'Click a chat to copy the command that reopens it.'
        }
        'project' {
            $cwd = $script:featCwd
            if (-not $cwd) { & $add (& $featText 'No project yet: Claude has not worked in a folder in this chat.' 12 '#FF828282'); break }
            & $add (& $featDashHeading (Split-Path -Leaf $cwd))
            $row = & $featText $cwd 11 '#FF828282'; $row.Name = 'LangSkip'; & $add $row
            $g = $script:featGit
            if ($script:featGitFor -ne $cwd -or -not $g) { & $add (& $featText 'Checking git...' 12 '#FF828282'); break }
            if (-not $g.inside) { & $add (& $featText 'This folder is not a git repository.' 12 '#FF828282'); break }
            $pushLine = Tr $(if (-not $g.remote) { 'No GitHub link (remote) set yet.' } elseif (-not $g.upstream) { "Branch $($g.branch) has never been pushed." } elseif ($g.ahead -gt 0) { "$($g.ahead) commit(s) not pushed yet." } else { 'Everything is pushed.' })
            & $add (& $featDashRow "Branch $($g.branch)" "$pushLine  -  $($g.changed) file(s) changed and not committed" $(if ($g.ahead -gt 0 -or -not $g.upstream) { '#FFE2C08D' } else { '#FF74C991' }))
            if ($g.remote) { $row = & $featText "$($g.remote)" 11 '#FF828282'; $row.Name = 'LangSkip'; & $add $row }
            if ($g.remote -and ($g.ahead -gt 0 -or -not $g.upstream)) {
                $pb = & $featButton 'Push to GitHub' '#FF0E639C' { & $featPush }
                $pb.Margin = '0,8,0,0'; $pb.HorizontalAlignment = 'Left'
                & $add $pb
            }
            if ($script:featPushNote) { & $add (& $featText $script:featPushNote 12 '#FFE2C08D') }
            & $add (& $featDashHeading 'Latest commits')
            foreach ($c in @($g.log)) { $row = & $featText $c 11.5 '#FFBABABA'; $row.Name = 'LangSkip'; & $add $row }   # commit messages: the person's own words
            $d.foot.Text = Tr "Checked $(([datetime]$script:featGitAt).ToString('HH:mm:ss'))."
        }
    }
}
$featDashTick = {
    $d = $script:featDash
    if (-not $d -or -not $d.win.IsVisible) { return }
    $now = Get-Date
    if ($script:featDashTab -in 'usage', 'sessions' -and ($now - $script:featUsageAt).TotalSeconds -gt 60) { & $featUsageRefresh }
    if ($script:featDashTab -eq 'project' -and (($now - $script:featGitAt).TotalSeconds -gt 20 -or $script:featGitFor -ne $script:featCwd)) { & $featGitRefresh }
    if ($script:featDashDirty) { & $featRenderDash }
}
$featOpenDash = {
    if (-not $script:featDash) {
        $w = [Windows.Markup.XamlReader]::Parse($featDashXaml)
        $script:featDash = @{ win = $w; tabs = $w.FindName('Tabs'); body = $w.FindName('Body'); foot = $w.FindName('Foot') }
        foreach ($tab in @(@('files', 'Files'), @('tasks', 'Tasks'), @('usage', 'Usage'), @('sessions', 'Chats'), @('project', 'Project'))) {
            $b = & $featButton $tab[1] '#FF3C3C3C' { param($s, $e) $script:featDashTab = $s.Tag; $script:featDashDirty = $true; & $featDashTick }
            $b.Tag = $tab[0]; $b.Margin = '0,0,4,4'
            [void]$script:featDash.tabs.Children.Add($b)
        }
        $w.Add_Closing({ param($s, $e) $e.Cancel = $true; $s.Hide() })
        $w.Add_KeyDown({ param($s, $e) if ($e.Key -eq 'Escape') { $s.Hide() } })
    }
    $w = $script:featDash.win
    if ($w.IsVisible) { $w.Hide(); return }
    $w.Left = [Math]::Max(0, $window.Left - $w.Width - 8); $w.Top = [Math]::Max(0, $window.Top + $window.ActualHeight - $w.Height)
    $w.Show(); [void]$w.Activate()
    if ($featThemes["$($script:featCfg.theme)"]) { & $featPaint $w $featThemes["$($script:featCfg.theme)"] }
    $script:featDashDirty = $true; $script:featUsageAt = [datetime]::MinValue; $script:featGitAt = [datetime]::MinValue
    & $featDashTick
}

# ---------------------------------------------------------------- settings window
$featSetXaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Mirror for Claude settings" Width="440" SizeToContent="Height" Topmost="True" Background="#FF252526" FontFamily="Segoe UI"
        ResizeMode="NoResize" WindowStartupLocation="CenterScreen" MaxHeight="820">
  <Window.Resources>
    <!-- Words wrap (German, French ... are longer than English); the walker translates Content, the template shows it. -->
    <Style TargetType="CheckBox"><Setter Property="Foreground" Value="#FFCCCCCC"/><Setter Property="Margin" Value="0,3,0,3"/><Setter Property="FontSize" Value="12.5"/>
      <Setter Property="ContentTemplate"><Setter.Value><DataTemplate><TextBlock Text="{Binding}" TextWrapping="Wrap"/></DataTemplate></Setter.Value></Setter></Style>
    <Style TargetType="TextBlock"><Setter Property="Foreground" Value="#FFCCCCCC"/><Setter Property="FontSize" Value="12.5"/></Style>
    <Style TargetType="TextBox"><Setter Property="Background" Value="#FF3C3C3C"/><Setter Property="Foreground" Value="#FFCCCCCC"/><Setter Property="BorderBrush" Value="#FF474747"/><Setter Property="Padding" Value="4,3"/></Style>
  </Window.Resources>
  <ScrollViewer VerticalScrollBarVisibility="Auto"><StackPanel Margin="16,12,16,14">
    <TextBlock Text="When Claude finishes or needs you" FontWeight="SemiBold" Margin="0,0,0,4"/>
    <Grid><Grid.ColumnDefinitions><ColumnDefinition Width="Auto"/><ColumnDefinition/><ColumnDefinition Width="Auto"/></Grid.ColumnDefinitions>
      <CheckBox x:Name="Sound" Content="Play a sound:" VerticalAlignment="Center"/>
      <ComboBox x:Name="SoundKind" Grid.Column="1" Margin="8,0,0,0"/>
      <Button x:Name="SoundTest" Grid.Column="2" Content="Test" Margin="6,0,0,0" Padding="10,2"/></Grid>
    <CheckBox x:Name="Toast" Content="Show a Windows notification"/>
    <CheckBox x:Name="Flash" Content="Flash the player in the taskbar (when it is not in front)"/>
    <CheckBox x:Name="Nudge" Content="Give the player a little shake"/>
    <CheckBox x:Name="Speak" Content="Say it out loud"/>
    <CheckBox x:Name="AlertOnAsk" Content="Also alert when Claude asks to allow a step"/>
    <TextBlock Text="Phone alerts through the free ntfy app: your private topic name (empty = off)" Margin="0,8,0,3" TextWrapping="Wrap" Foreground="#FFA1A1A1" FontSize="11.5"/>
    <Grid><Grid.ColumnDefinitions><ColumnDefinition/><ColumnDefinition Width="Auto"/></Grid.ColumnDefinitions>
      <TextBox x:Name="Ntfy"/><Button x:Name="NtfyTest" Grid.Column="1" Content="Test" Margin="6,0,0,0" Padding="10,2"/></Grid>
    <CheckBox x:Name="PhoneAnswers" Content="Answer Allow / Deny and Claude's questions from the phone (buttons in ntfy)"/>
    <TextBlock Text="Slack, Discord or Teams: the channel's incoming web hook address (empty = off)" Margin="0,8,0,3" TextWrapping="Wrap" Foreground="#FFA1A1A1" FontSize="11.5"/>
    <TextBox x:Name="WebhookUrl"/>
    <Grid Margin="0,8,0,0"><Grid.ColumnDefinitions><ColumnDefinition Width="Auto"/><ColumnDefinition Width="60"/><ColumnDefinition Width="Auto"/><ColumnDefinition Width="60"/><ColumnDefinition/></Grid.ColumnDefinitions>
      <TextBlock Text="Quiet hours from" VerticalAlignment="Center" Margin="0,0,6,0"/><TextBox x:Name="QuietFrom" Grid.Column="1"/>
      <TextBlock Text="to" Grid.Column="2" VerticalAlignment="Center" Margin="6,0"/><TextBox x:Name="QuietTo" Grid.Column="3"/>
      <TextBlock TextWrapping="Wrap" Text="(22:00 and 07:00; empty = off)" Grid.Column="4" VerticalAlignment="Center" Margin="6,0,0,0" Foreground="#FFA1A1A1" FontSize="11.5"/></Grid>
    <CheckBox x:Name="QuietAllowApproval" Content="In quiet hours, still alert me when Claude needs my OK or answer"/>
    <TextBlock Text="Spending caps, in % of your plan's limits (empty or 0 = off). At 80% of a cap you are warned; at the cap Claude must ask before each step." Margin="0,8,0,3" TextWrapping="Wrap" Foreground="#FFA1A1A1" FontSize="11.5"/>
    <Grid><Grid.ColumnDefinitions><ColumnDefinition Width="Auto"/><ColumnDefinition Width="44"/><ColumnDefinition Width="Auto"/><ColumnDefinition Width="44"/><ColumnDefinition Width="Auto"/><ColumnDefinition Width="44"/></Grid.ColumnDefinitions>
      <TextBlock Text="Week" VerticalAlignment="Center" Margin="0,0,6,0"/><TextBox x:Name="CapWeekly" Grid.Column="1"/>
      <TextBlock Text="5 hours" Grid.Column="2" VerticalAlignment="Center" Margin="10,0,6,0"/><TextBox x:Name="CapFiveHour" Grid.Column="3"/>
      <TextBlock Text="One day" Grid.Column="4" VerticalAlignment="Center" Margin="10,0,6,0"/><TextBox x:Name="CapDaily" Grid.Column="5"/></Grid>
    <CheckBox x:Name="CapStop" Content="At a cap, stop Claude's steps instead of asking me"/>
    <TextBlock Text="Safety and smart helpers" FontWeight="SemiBold" Margin="0,14,0,4"/>
    <CheckBox x:Name="DangerGuard" Content="Danger guard: ask me before risky steps (deleting many files, overwriting git history ...)"/>
    <CheckBox x:Name="GuardPush" Content="Ask me before every git push too"/>
    <CheckBox x:Name="SecretGuard" Content="Secret alarm: ask me before a password or key is written or committed"/>
    <CheckBox x:Name="UndoSnapshots" Content="Save the files before each task (git projects), for Undo"/>
    <CheckBox x:Name="SmartLine" Content="Show time left, task cost and the 5-hour window under the chat"/>
    <CheckBox x:Name="SmartAlerts" Content="Alert me when a step is stuck, Claude goes the wrong way or memory is nearly full"/>
    <CheckBox x:Name="TaskSummary" Content="Show what a finished task changed (files, commits, tests)"/>
    <Grid Margin="0,6,0,0"><Grid.ColumnDefinitions><ColumnDefinition Width="Auto"/><ColumnDefinition Width="50"/><ColumnDefinition Width="*"/><ColumnDefinition Width="60"/></Grid.ColumnDefinitions>
      <TextBlock Text="Stuck after (minutes)" VerticalAlignment="Center"/><TextBox x:Name="StuckMinutes" Grid.Column="1" Margin="6,0,0,0"/>
      <TextBlock Text="5-hour limit in $ (0 = none)" Grid.Column="2" VerticalAlignment="Center" Margin="14,0,0,0" TextWrapping="Wrap"/><TextBox x:Name="BlockBudget" Grid.Column="3" Margin="6,0,0,0"/></Grid>
    <TextBlock Text="Player" FontWeight="SemiBold" Margin="0,14,0,4"/>
    <CheckBox x:Name="PermissionBox" Content="Show Allow / Deny for Claude's steps in the player"/>
    <CheckBox x:Name="Hotkeys" Content="Keyboard shortcuts anywhere (Ctrl+Alt+M, D, S, P, Q, V)"/>
    <Grid Margin="0,6,0,0"><Grid.ColumnDefinitions><ColumnDefinition Width="Auto" MinWidth="60"/><ColumnDefinition/><ColumnDefinition Width="Auto" MinWidth="50"/><ColumnDefinition/></Grid.ColumnDefinitions>
      <TextBlock Text="Theme" VerticalAlignment="Center" Margin="0,0,8,0" TextTrimming="CharacterEllipsis"/><ComboBox x:Name="Theme" Grid.Column="1"/>
      <TextBlock Text="View" Grid.Column="2" VerticalAlignment="Center" Margin="12,0,0,0" TextTrimming="CharacterEllipsis"/><ComboBox x:Name="View" Grid.Column="3"/></Grid>
    <Grid Margin="0,6,0,0"><Grid.ColumnDefinitions><ColumnDefinition Width="Auto" MinWidth="60"/><ColumnDefinition/></Grid.ColumnDefinitions>
      <TextBlock Text="Chat list" VerticalAlignment="Center" Margin="0,0,8,0"/><ComboBox x:Name="ChatList" Grid.Column="1"/></Grid>
    <Grid Margin="0,6,0,0"><Grid.ColumnDefinitions><ColumnDefinition Width="Auto" MinWidth="60"/><ColumnDefinition/></Grid.ColumnDefinitions>
      <TextBlock Text="Language" VerticalAlignment="Center" Margin="0,0,8,0"/><ComboBox x:Name="Language" Grid.Column="1"/></Grid>
    <CheckBox x:Name="ButtonLabels" Content="Show names under the buttons of the message box"/>
    <CheckBox x:Name="UsageBar" Content="Show the weekly usage bar under the top bar"/>
    <CheckBox x:Name="TrayIcon" Content="Coloured dot in the notification area (red: needs you, blue: working, green: done)"/>
    <CheckBox x:Name="AutoContinue" Content="Continue by itself when a usage limit resets (sends &quot;continue&quot; to that VS Code chat)"/>
    <CheckBox x:Name="FailAlerts" Content="Phone alert when Claude stops on an error (usage limit, login expired ...)"/>
    <TextBlock Text="Quick prompts (one per line; Ctrl+1 to Ctrl+9 in the player)" FontWeight="SemiBold" Margin="0,14,0,4"/>
    <TextBox x:Name="Prompts" AcceptsReturn="True" Height="96" VerticalScrollBarVisibility="Auto" TextWrapping="NoWrap"/>
    <DockPanel Margin="0,14,0,0" LastChildFill="False">
      <Button x:Name="Plugins" Content="Open plugins folder" Padding="10,3" DockPanel.Dock="Left"/>
      <Button x:Name="Cancel" Content="Cancel" Padding="14,3" DockPanel.Dock="Right" Margin="6,0,0,0"/>
      <Button x:Name="Save" Content="Save" Padding="16,3" DockPanel.Dock="Right" IsDefault="True"/>
    </DockPanel>
  </StackPanel></ScrollViewer>
</Window>
'@
$featChecks = @{ Sound = 'sound'; Toast = 'toast'; Flash = 'flash'; Nudge = 'nudge'; Speak = 'speak'; AlertOnAsk = 'alertOnAsk'; PermissionBox = 'permissionBox'; Hotkeys = 'hotkeys'; ButtonLabels = 'buttonLabels'; UsageBar = 'usageBar'; FailAlerts = 'failAlerts'; AutoContinue = 'autoContinue'; TrayIcon = 'trayIcon'; QuietAllowApproval = 'quietAllowApproval'
    PhoneAnswers = 'phoneAnswers'; DangerGuard = 'dangerGuard'; GuardPush = 'guardPush'; SecretGuard = 'secretGuard'; UndoSnapshots = 'undoSnapshots'; SmartLine = 'smartLine'; SmartAlerts = 'smartAlerts'; TaskSummary = 'taskSummary' }
$featSoundNames = [ordered]@{ claude = "Claude Code's bell (as in its terminal)"; asterisk = 'Soft chime (Windows asterisk)' }
$featChatListNames = [ordered]@{ auto = 'Show when another chat needs you'; always = 'Always show'; off = 'Never show (the list button still opens it)' }
$featThemeNames = [ordered]@{ dark = 'Dark'; light = 'Light'; contrast = 'High contrast' }
$featViewNames = [ordered]@{ normal = 'Normal'; chat = 'Chat only'; compact = 'Compact' }
$featTrimTemplate = [Windows.Markup.XamlReader]::Parse('<DataTemplate xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"><TextBlock Text="{Binding}" TextTrimming="CharacterEllipsis"/></DataTemplate>')
# A drop-down whose items show translated words and carry the setting's key in Tag.
$featFillChoice = {
    param($box, $names, $current, [switch]$Raw)
    $box.Items.Clear()
    foreach ($k in $names.Keys) {
        $item = New-Object System.Windows.Controls.ComboBoxItem
        $item.Content = if ($Raw) { "$($names[$k])" } else { Tr "$($names[$k])" }; $item.Tag = $k
        # Long words (Spanish, German ...) end in "..." in the closed box; the tooltip has them whole.
        $item.ContentTemplate = $featTrimTemplate; $item.ToolTip = $item.Content
        if ($Raw) { $item.Name = 'LangSkip' }
        [void]$box.Items.Add($item)
        if ($k -eq $current) { $box.SelectedItem = $item }
    }
    if (-not $box.SelectedItem) { $box.SelectedIndex = 0 }
}
$featChoiceKey = { param($box) if ($box.SelectedItem) { "$($box.SelectedItem.Tag)" } else { '' } }
$featOpenSettings = {
    $w = [Windows.Markup.XamlReader]::Parse($featSetXaml)
    $script:featSetWin = $w
    foreach ($k in $featChecks.Keys) { $w.FindName($k).IsChecked = [bool]$script:featCfg[$featChecks[$k]] }
    $w.FindName('Ntfy').Text = "$($script:featCfg.ntfy)"
    $w.FindName('WebhookUrl').Text = "$($script:featCfg.webhookUrl)"
    $w.FindName('QuietFrom').Text = "$($script:featCfg.quietFrom)"; $w.FindName('QuietTo').Text = "$($script:featCfg.quietTo)"
    foreach ($c in 'CapWeekly', 'CapFiveHour', 'CapDaily') { $v = $script:featCfg[$c.Substring(0, 1).ToLower() + $c.Substring(1)]; $w.FindName($c).Text = if ([double]$v -gt 0) { "$v" } else { '' } }
    $w.FindName('CapStop').IsChecked = ("$($script:featCfg.capAction)" -eq 'stop')
    $w.FindName('StuckMinutes').Text = "$($script:featCfg.stuckMinutes)"
    $w.FindName('BlockBudget').Text = "$($script:featCfg.blockBudgetUsd)"
    # Drop-downs show words in the chosen language; the setting keeps its English key.
    & $featFillChoice $w.FindName('Theme') $featThemeNames "$($script:featCfg.theme)"
    & $featFillChoice $w.FindName('View') $featViewNames "$($script:featCfg.view)"
    & $featFillChoice $w.FindName('SoundKind') $featSoundNames "$($script:featCfg.soundKind)"
    $w.FindName('SoundTest').Add_Click({
            $pick = & $featChoiceKey $script:featSetWin.FindName('SoundKind')
            if ($pick -eq 'asterisk') { [System.Media.SystemSounds]::Asterisk.Play() } else { [System.Media.SystemSounds]::Hand.Play() }
        })
    & $featFillChoice $w.FindName('ChatList') $featChatListNames "$($script:featCfg.chatList)"
    $langChoices = [ordered]@{}
    foreach ($k in $script:langNames.Keys) { $langChoices[$k] = if ($k -eq 'auto') { "$(Tr 'Automatic') ($($script:langNames[$(if ($script:langNow) { $script:langNow } else { 'en' })]))" } else { $script:langNames[$k] } }
    & $featFillChoice $w.FindName('Language') $langChoices "$(if ($script:featCfg.language) { $script:featCfg.language } else { 'auto' })" -Raw
    $w.FindName('Prompts').Text = (@($script:featCfg.prompts) -join "`r`n")
    $w.FindName('Cancel').Add_Click({ $script:featSetWin.Close() })
    $w.FindName('Plugins').Add_Click({
            if (-not (Test-Path $featPluginDir)) { New-Item -ItemType Directory $featPluginDir | Out-Null }
            & $launch 'explorer.exe' "`"$featPluginDir`""
        })
    $w.FindName('NtfyTest').Add_Click({
            $old = $script:featCfg
            $script:featCfg = @{} + $old
            foreach ($k in 'sound', 'toast', 'flash', 'nudge', 'speak') { $script:featCfg[$k] = $false }
            $script:featCfg.ntfy = $script:featSetWin.FindName('Ntfy').Text
            & $featAlert 'Mirror for Claude test' 'This is a test alert from Mirror for Claude.' -Test
            $script:featCfg = $old
        })
    $w.FindName('Save').Add_Click({
            $sw = $script:featSetWin
            $hotBefore = $script:featCfg.hotkeys
            foreach ($k in $featChecks.Keys) { $script:featCfg[$featChecks[$k]] = [bool]$sw.FindName($k).IsChecked }
            $script:featCfg.ntfy = ($sw.FindName('Ntfy').Text -replace '[^A-Za-z0-9_\-]', '')
            $hook = $sw.FindName('WebhookUrl').Text.Trim(); $script:featCfg.webhookUrl = if ($hook -match '^https?://\S+$') { $hook } else { '' }
            $v = $sw.FindName('QuietFrom').Text.Trim(); $script:featCfg.quietFrom = if ($v -match '^([01]?\d|2[0-3]):[0-5]\d$') { $v } else { '' }
            $v = $sw.FindName('QuietTo').Text.Trim(); $script:featCfg.quietTo = if ($v -match '^([01]?\d|2[0-3]):[0-5]\d$') { $v } else { '' }
            foreach ($c in 'CapWeekly', 'CapFiveHour', 'CapDaily') { $n = 0; $t = $sw.FindName($c).Text.Trim().TrimEnd('%'); $script:featCfg[$c.Substring(0, 1).ToLower() + $c.Substring(1)] = if ([int]::TryParse($t, [ref]$n) -and $n -gt 0 -and $n -le 100) { $n } else { 0 } }
            $script:featCfg.capAction = if ($sw.FindName('CapStop').IsChecked) { 'stop' } else { 'ask' }
            $n = 0; if ([int]::TryParse($sw.FindName('StuckMinutes').Text.Trim(), [ref]$n) -and $n -ge 1) { $script:featCfg.stuckMinutes = $n }
            $d = 0.0; if ([double]::TryParse($sw.FindName('BlockBudget').Text.Trim().TrimStart('$'), [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$d) -and $d -ge 0) { $script:featCfg.blockBudgetUsd = $d }
            foreach ($pair in @(@('Theme', 'theme'), @('View', 'view'), @('SoundKind', 'soundKind'), @('ChatList', 'chatList'), @('Language', 'language'))) {
                $k = & $featChoiceKey $sw.FindName($pair[0]); if ($k) { $script:featCfg[$pair[1]] = $k }
            }
            $langBefore = $script:langNow
            $script:featCfg.prompts = @($sw.FindName('Prompts').Text -split "`r?`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ })
            & $featSave
            if ($hotBefore -ne $script:featCfg.hotkeys) { & $featHotkeysSetup }
            & $featApplyView; & $featApplyTheme
            try { & $featApplyLabels; if ($chatsRender) { & $chatsRender }; if ($usageApply) { & $usageApply } } catch { & $featNote "labels / chat list: $_" }
            if ($langLoad) { try { & $langLoad } catch { & $featNote "languages: $_" } }
            $sw.Close()
            & $say 'Settings saved.'
        })
    $w.Show(); [void]$w.Activate()
}

# ---------------------------------------------------------------- hotkeys
# Anywhere in Windows (Ctrl+Alt + key):
#   M show or hide the player   D dashboard   S snip a picture
#   P type a message            Q quick prompts   V next view
$script:featKeys = $null
$featHotkeyMap = @{ 1 = 0x4D; 2 = 0x44; 3 = 0x53; 4 = 0x50; 5 = 0x51; 6 = 0x56 }
$featHotkeysSetup = {
    try {
        if (-not $script:featKeys) { $script:featKeys = New-Object MiniPlayerFeat.HotKeys }
        $script:featKeys.Clear()
        if (-not $script:featCfg.hotkeys) { return }
        $failed = @()
        foreach ($id in $featHotkeyMap.Keys) { if (-not $script:featKeys.Add($id, 0x3, $featHotkeyMap[$id])) { $failed += [char]$featHotkeyMap[$id] } }
        if ($failed.Count) { & $featNote "hotkeys taken by another program: Ctrl+Alt+$($failed -join ', Ctrl+Alt+')" }
    }
    catch { & $featNote "hotkeys: $_" }
}
$featHotkeyHit = {
    param($id)
    switch ($id) {
        1 { if ($window.IsVisible -and [MiniPlayerFeat.Flash]::IsFront((& $featHandle))) { $window.Hide() } else { & $featShowPlayer } }
        2 { & $featOpenDash }
        3 { & $featSnip }
        4 { & $featShowPlayer; [void]$ui.MessageInput.Focus() }
        5 { & $featShowPlayer; & $featOpenPrompts $ui.MessageInput }
        6 { & $featShowPlayer; & $featNextView }
    }
}
& $featHotkeysSetup

# Inside the player: Ctrl+1 to Ctrl+9 put that quick prompt in the box.
$window.Add_PreviewKeyDown({
        param($s, $e)
        if ([System.Windows.Input.Keyboard]::Modifiers -ne 'Control') { return }
        $k = "$($e.Key)"
        if ($k -match '^D([1-9])$' -or $k -match '^NumPad([1-9])$') {
            $n = [int]$Matches[1]
            $list = @($script:featCfg.prompts)
            if ($n -le $list.Count) { & $featUsePrompt $list[$n - 1]; $e.Handled = $true }
        }
    })

# ---------------------------------------------------------------- buttons
$featIconButton = {
    param($glyph, $tip, [scriptblock]$click)
    $b = New-Object System.Windows.Controls.Button
    try { $b.Style = $window.FindResource('IconButton') } catch { }
    $b.Content = [string]$glyph; $b.ToolTip = $tip; $b.FontFamily = 'Segoe UI Symbol'; $b.FontSize = 13
    $b.Foreground = & $featBrush '#FFCCCCCC'
    $b.Add_Click($click)
    $b
}
try {
    $bar = $ui.CloseButton.Parent
    $at = $bar.Children.IndexOf($ui.CloseButton)
    $bar.Children.Insert($at, (& $featIconButton ([char]0x2699) 'Settings' { & $featOpenSettings }))
    $bar.Children.Insert($at, (& $featIconButton ([char]0x2630) 'Dashboard: files, tasks, tokens, chats, git (Ctrl+Alt+D)' { & $featOpenDash }))
    $row = $ui.BottomRow
    $after = $row.Children.IndexOf($ui.SlashButton) + 1
    $quick = & $featIconButton ([char]0x26A1) 'Quick prompts (Ctrl+1 to Ctrl+9)' { param($s, $e) & $featOpenPrompts $s }
    $snip = & $featIconButton ([char]0x2702) 'Snip part of the screen and add it (Ctrl+Alt+S)' { & $featSnip }
    foreach ($b in @($quick, $snip)) { [System.Windows.Controls.DockPanel]::SetDock($b, 'Left'); $b.Margin = '2,0,0,0' }
    $row.Children.Insert($after, $snip)
    $row.Children.Insert($after, $quick)
}
catch { & $featNote "buttons: $_" }

# Names for the message box's buttons, for people new to the player
# (setting "Show names under the buttons"; off by default, like VS Code).
$featLabels = New-Object System.Windows.Controls.TextBlock
$featLabels.FontSize = 10.5; $featLabels.Foreground = & $featBrush '#FF8A8A8A'; $featLabels.TextWrapping = 'Wrap'
$featLabels.Margin = '4,5,4,0'; $featLabels.Visibility = 'Collapsed'
$featDot = "  $([char]0x00B7)  "
# Built again when the language changes (lang.ps1 calls $featApplyLabels).
$featLabels.Name = 'LangSkip'   # built in the chosen language below
$featLabelsBuild = { $featLabels.Text = @(('+ ' + (Tr 'add a file or picture')), ('/ ' + (Tr 'commands')), ("$([char]0x26A1) " + (Tr 'quick prompts')), ("$([char]0x2702) " + (Tr 'snip the screen')), (Tr 'clock: minutes of saved context left'), ("$([char]0x26A1) " + (Tr "on the right: Claude's mode (click to change)"))) -join $featDot }
& $featLabelsBuild
try { $featLabelsAt = $ui.InputBorder.Parent; $featLabelsAt.Children.Insert($featLabelsAt.Children.IndexOf($ui.InputBorder) + 1, $featLabels) } catch { & $featNote "button names: $_" }
$featApplyLabels = { & $featLabelsBuild; $featLabels.Visibility = if ($script:featCfg.buttonLabels) { 'Visible' } else { 'Collapsed' } }
& $featApplyLabels

# ---------------------------------------------------------------- chats, phase tag, tiny bar
$chatsTick = $null
try { . (Join-Path $dir 'chats.ps1') } catch { & $featNote "chats.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Copy buttons on code blocks, commands and Claude's reply, as in VS Code.
try { . (Join-Path $dir 'copy.ps1') } catch { & $featNote "copy.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Smart helpers: info line, alerts, red risky box, undo, search, export, control room, preview, voice.
$smartTick = $null
try { . (Join-Path $dir 'smart.ps1') } catch { & $featNote "smart.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Weekly usage bar under the top bar (limits.js writes bridgelimits.json).
$usageApply = $null
try { . (Join-Path $dir 'usage.ps1') } catch { & $featNote "usage.ps1 failed to load: $_" }
# "Mirror for Claude <v> is out" + Update, under the top bar (update.ps1).
try { . (Join-Path $dir 'update.ps1') } catch { & $featNote "update.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Tray dot with the most urgent state (tray.ps1).
try { . (Join-Path $dir 'tray.ps1') } catch { & $featNote "tray.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Screen-share mode and text size (access.ps1).
$accessMenuItems = $null
try { . (Join-Path $dir 'access.ps1') } catch { & $featNote "access.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Phone over Wi-Fi / Phone anywhere window (phone.ps1).
try { . (Join-Path $dir 'phone.ps1') } catch { & $featNote "phone.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Every button and setting of the shared list (parity.ps1, catalog.json).
$stepWhole = $null; $catalogAct = $null; $parMemoryTick = $null
try { . (Join-Path $dir 'parity.ps1') } catch { & $featNote "parity.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Ctrl+K: find any button, setting or chat (palette.ps1; same rules as palette.js).
try { . (Join-Path $dir 'palette.ps1') } catch { & $featNote "palette.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# F1: keyboard shortcuts (help.ps1; the same list as the browser and terminal players).
try { . (Join-Path $dir 'help.ps1') } catch { & $featNote "help.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Timeline: jump to any moment, put files back to one of your messages (timeline.ps1).
try { . (Join-Path $dir 'timeline.ps1') } catch { & $featNote "timeline.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Sending to the right place: 'Sending to' line, quick replies, prompt library (send.ps1).
try { . (Join-Path $dir 'send.ps1') } catch { & $featNote "send.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Your own names, colours, notes and pins for chats (organise.ps1).
try { . (Join-Path $dir 'organise.ps1') } catch { & $featNote "organise.ps1 failed to load: $_" }
# The header of Claude's panel: line counter, Bookmarks, Session history, New session; rewind and bookmark buttons (header.ps1).
try { . (Join-Path $dir 'header.ps1') } catch { & $featNote "header.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Mini games in a window docked to the player's side (games.ps1, games.html).
try { . (Join-Path $dir 'games.ps1') } catch { & $featNote "games.ps1 failed to load: $_" }
if ($startPump) { & $startPump }
# Languages (lang.ps1): loaded last, so it can walk everything the parts above built.
$langLoad = $null
try { . (Join-Path $dir 'lang.ps1') } catch { & $featNote "lang.ps1 failed to load: $_"; $langLoad = $null }
if ($startPump) { & $startPump }

# ---------------------------------------------------------------- the feature timer
$script:featLastQuestion = $null
$featTimer = New-Object System.Windows.Threading.DispatcherTimer
$featTimer.Interval = [TimeSpan]::FromMilliseconds(400)
$script:featTickN = 0
$featTimer.Add_Tick({
        $script:featTickN++
        try { & $permCheck } catch { & $featNote "permission box: $_" }
        # Labels the player's code set since the last look, in the chosen language (lang.ps1; nothing in English).
        if ($script:featTickN % 3 -eq 0 -and $langLoad) { try { [void][MiniPlayerLang.Words]::Tick($false) } catch { & $featNote "languages: $_" } }
        if ($script:featTickN % 25 -eq 0 -and $script:langNow -eq 'harvest') { try { [System.IO.File]::WriteAllLines((Join-Path $dir 'bridge\lang_missing.txt'), [string[]]@([MiniPlayerLang.Words]::Missing), (New-Object System.Text.UTF8Encoding $false)) } catch { } }
        try {
            $hit = 0
            while ($script:featKeys -and $script:featKeys.Hits.TryDequeue([ref]$hit)) { & $featHotkeyHit $hit }
        }
        catch { & $featNote "hotkey: $_" }
        try { & $featSnipCheck } catch { & $featNote "snip check: $_" }
        try { if ($script:featJobs.Count) { & $featCollect } } catch { }
        try { & $featDashTick } catch { & $featNote "dashboard: $_" }
        try { if ($chatsTick) { & $chatsTick } } catch { & $featNote "chats: $_" }
        try { if ($smartTick) { & $smartTick } } catch { & $featNote "smart: $_" }
        try { if ($parMemoryTick) { & $parMemoryTick } } catch { & $featNote "memory ring: $_" }
        if ($script:featTickN % 2 -eq 0) {
            try { if ($script:featCfg.theme -ne 'dark' -or $script:featThemeApplied -ne 'dark') { & $featApplyTheme } } catch { & $featNote "theme: $_" }
            # A new question from Claude is an alert too.
            try {
                $q = $script:question
                if ($q -and -not [object]::ReferenceEquals($q, $script:featLastQuestion) -and $script:featCfg.alertOnAsk -and -not $q.test) {
                    & $featAlert 'Claude has a question' 'Claude is waiting for your answer.'
                }
                $script:featLastQuestion = $q
            }
            catch { }
            if ($featPlugins.tick.Count) { & $featCallPlugins 'tick' }
        }
    })
$featTimer.Start()
& $featApplyView
$window.Add_Closed({
        try { $featTimer.Stop() } catch { }
        try { if ($script:featKeys) { $script:featKeys.Clear(); $script:featKeys.DestroyHandle() } } catch { }
        try { if ($script:featTray) { $script:featTray.Visible = $false; $script:featTray.Dispose() } } catch { }
        try { if ($script:featDash) { $script:featDash.win.Close() } } catch { }
    })
# The warm-up: 3 s after the start, one piece per idle moment of the window (a press in between
# goes first). Each piece is a scriptblock added to $script:featWarm by the extras above.
$script:featWarmTimer = New-Object System.Windows.Threading.DispatcherTimer
$script:featWarmTimer.Interval = [TimeSpan]::FromSeconds(3)
$script:featWarmTimer.Add_Tick({
        $script:featWarmTimer.Stop()
        foreach ($piece in @($script:featWarm)) {
            [void]$window.Dispatcher.BeginInvoke([System.Windows.Threading.DispatcherPriority]::ApplicationIdle, [Action[object]] { param($p) try { & $p } catch { & $featNote "warm-up: $_" } }, $piece)
        }
    })
$script:featWarmTimer.Start()
& $featNote 'features loaded'
