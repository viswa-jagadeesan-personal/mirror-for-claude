# Welcome tour and sample chat for the Windows window (dot-sourced by
# mini_player.ps1 right after features.ps1). Plain ASCII, no BOM.
# - Sample chat: while there is no chat record at all, the player follows
#   sample\sample_chat.jsonl (the same made-up story as the browser and the
#   terminal players), says so under the conversation, and sends nothing.
# - Tour: once per computer for this window (bridge\welcome.json windows=true),
#   3 cards, the basics (theme, sound, phone), a pretend Allow and question.
#   The tray menu ("Welcome tour") shows it again. Nothing is sent to Claude.
# Off for tests: MIRROR_TEST_QUIET=1; the rig's TEST copy never shows the tour.

$welcomeQuiet = $env:MIRROR_TEST_QUIET -eq '1'
$welcomeSample = Join-Path $dir 'sample\sample_chat.jsonl'
$script:sampleOn = $false

# ---------------------------------------------------------------- sample chat
$welcomeFindReal = $findRecord
$findRecord = {
    $r = & $welcomeFindReal
    if (-not $r -and -not $welcomeQuiet -and [System.IO.File]::Exists($welcomeSample)) { $script:sampleOn = $true; return $welcomeSample }
    $script:sampleOn = $false
    $r
}
$welcomeSendReal = $sendMessage
$sendMessage = {
    if ($script:sampleOn) { & $say (Tr 'This is a sample chat. Start a chat with Claude Code to see yours.'); return }
    & $welcomeSendReal
}
# The note under the conversation, kept while the sample shows.
$welcomeNote = New-Object System.Windows.Threading.DispatcherTimer
$welcomeNote.Interval = [TimeSpan]::FromMilliseconds(700)
$script:sampleNoteShown = $false
$welcomeNote.Add_Tick({
        $want = Tr "This is how Claude's work shows here. Start a chat with Claude Code to see yours."
        if ($script:sampleOn) {
            if (-not "$($ui.MessageStatus.Text)" -or $script:sampleNoteShown) { & $say ((Tr 'Sample chat') + ': ' + $want); $script:sampleNoteShown = $true }
        } elseif ($script:sampleNoteShown) { & $say ''; $script:sampleNoteShown = $false }
    })
$welcomeNote.Start()

# ---------------------------------------------------------------- tour
$welcomeFile = Join-Path $dir 'bridge\welcome.json'
# Shown to new users only: seen in ANY player (terminal, this window, browser / phone) counts (2026-11-13).
$welcomeSeen = { try { $o = Get-Content $welcomeFile -Raw -ErrorAction Stop | ConvertFrom-Json; [bool]($o.windows -or $o.terminal -or $o.web) } catch { $false } }
$welcomeRemember = {
    try {
        $s = @{}; try { $o = Get-Content $welcomeFile -Raw -ErrorAction Stop | ConvertFrom-Json; foreach ($p in $o.PSObject.Properties) { $s[$p.Name] = $p.Value } } catch { }
        $s.windows = $true
        [void][System.IO.Directory]::CreateDirectory((Split-Path $welcomeFile))
        [System.IO.File]::WriteAllText($welcomeFile, ($s | ConvertTo-Json -Compress))
    } catch { }
}
$welcomeXaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Welcome to Mirror for Claude" Width="360" SizeToContent="Height" WindowStyle="None" AllowsTransparency="True"
        Background="Transparent" Topmost="True" ResizeMode="NoResize" ShowInTaskbar="False" FontFamily="Segoe UI" FontSize="13">
  <Window.Resources>
    <Style TargetType="Button">
      <Setter Property="Foreground" Value="#FFCCCCCC"/><Setter Property="Background" Value="#FF3C3C3C"/><Setter Property="BorderBrush" Value="#FF474747"/>
      <Setter Property="Padding" Value="12,5"/><Setter Property="Margin" Value="0,0,8,0"/><Setter Property="MinWidth" Value="56"/><Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template"><Setter.Value><ControlTemplate TargetType="Button">
        <Border x:Name="B" Background="{TemplateBinding Background}" BorderBrush="{TemplateBinding BorderBrush}" BorderThickness="1" CornerRadius="4" Padding="{TemplateBinding Padding}">
          <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/></Border>
        <ControlTemplate.Triggers>
          <Trigger Property="IsMouseOver" Value="True"><Setter TargetName="B" Property="Opacity" Value="0.85"/></Trigger>
          <Trigger Property="IsKeyboardFocused" Value="True"><Setter TargetName="B" Property="BorderBrush" Value="#FF3794FF"/></Trigger>
        </ControlTemplate.Triggers></ControlTemplate></Setter.Value></Setter>
    </Style>
  </Window.Resources>
  <Border Background="#FF252526" BorderBrush="#FF474747" BorderThickness="1" CornerRadius="8" Padding="16">
    <StackPanel>
      <Image x:Name="TourLogo" Width="56" Height="56" Margin="0,4,0,8" RenderOptions.BitmapScalingMode="HighQuality"/>
      <TextBlock x:Name="TourTitle" Foreground="#FFCCCCCC" FontSize="15" FontWeight="SemiBold" TextWrapping="Wrap" Margin="0,0,0,8"/>
      <TextBlock x:Name="TourText" Foreground="#FF9A9A9A" TextWrapping="Wrap" LineHeight="19"/>
      <StackPanel x:Name="TourExtra" Margin="0,8,0,0"/>
      <TextBlock x:Name="TourDone" Foreground="#FF89D185" TextWrapping="Wrap" Margin="0,8,0,0"/>
      <StackPanel x:Name="TourDots" Orientation="Horizontal" HorizontalAlignment="Center" Margin="0,12,0,10"/>
      <DockPanel LastChildFill="False">
        <Button x:Name="TourSkip" DockPanel.Dock="Left" Background="Transparent" BorderBrush="Transparent" Foreground="#FF9A9A9A" Padding="2,5" MinWidth="0"/>
        <Button x:Name="TourNext" DockPanel.Dock="Right" Background="#FF0E639C" BorderBrush="#FF0E639C" Foreground="White" Margin="0"/>
        <Button x:Name="TourBack" DockPanel.Dock="Right"/>
      </DockPanel>
    </StackPanel>
  </Border>
</Window>
'@
$script:tourWin = $null; $script:tourStep = 0
$welcomeBtn = {
    param($text, $pressed, $onClick)
    $b = New-Object System.Windows.Controls.Button
    $b.Content = $text; $b.Style = $script:tourWin.Resources[[System.Windows.Controls.Button]]
    if ($pressed) { $b.Background = & $featBrush '#FF0E639C'; $b.BorderBrush = & $featBrush '#FF0E639C'; $b.Foreground = [System.Windows.Media.Brushes]::White }
    $b.Add_Click($onClick)
    $b
}
$welcomeRow = {
    param($label, [object[]]$buttons)
    $l = New-Object System.Windows.Controls.TextBlock; $l.Text = $label; $l.Foreground = & $featBrush '#FFCCCCCC'; $l.Margin = '0,6,0,4'
    [void]$script:tourWin.FindName('TourExtra').Children.Add($l)
    $row = New-Object System.Windows.Controls.WrapPanel
    foreach ($b in $buttons) { [void]$row.Children.Add($b) }
    [void]$script:tourWin.FindName('TourExtra').Children.Add($row)
}
# One handler for the theme buttons (the key is in the button's Tag).
$welcomeTheme = { param($sender, $e) $script:featCfg.theme = "$($sender.Tag)"; & $featSave; & $featApplyTheme; & $welcomeDraw }
$welcomeDraw = {
    $w = $script:tourWin; $s = $script:tourStep; $last = 4
    $w.FindName('TourLogo').Visibility = $(if ($s -eq 0) { 'Visible' } else { 'Collapsed' })
    $w.FindName('TourExtra').Children.Clear(); $w.FindName('TourDone').Text = ''; $w.FindName('TourDone').Visibility = $(if ($s -eq $last) { 'Visible' } else { 'Collapsed' })
    $titles = 'Welcome to Mirror for Claude', 'Answer from here', 'You stay in control', 'The basics', 'Try it'
    $texts = 'See what Claude is doing in every chat, without switching windows.',
        'When Claude asks a question or wants to run something, answer right here, or from your phone.',
        'Stop Claude, see what changed and put files back. Nothing leaves this computer unless you turn it on.',
        'Change these any time in Settings.', 'A pretend request and question. Nothing is sent to Claude.'
    $w.FindName('TourTitle').Text = Tr $titles[$s]; $w.FindName('TourText').Text = Tr $texts[$s]
    if ($s -eq 3) {
        $now = "$($script:featCfg.theme)"; if (-not $now) { $now = 'dark' }
        & $welcomeRow (Tr 'Theme') @(foreach ($k in 'dark', 'light', 'contrast') { $b = & $welcomeBtn (Tr $featThemeNames[$k]) ($now -eq $k) $welcomeTheme; $b.Tag = $k; $b })
        $snd = [bool]$script:featCfg.sound
        & $welcomeRow (Tr 'Sound') @((& $welcomeBtn (Tr 'On') $snd { $script:featCfg.sound = $true; & $featSave; & $playDoneSound; & $welcomeDraw }), (& $welcomeBtn (Tr 'Off') (-not $snd) { $script:featCfg.sound = $false; & $featSave; & $welcomeDraw }))
        & $welcomeRow (Tr 'Phone alerts') @((& $welcomeBtn (Tr ('Set up my phone' + [char]0x2026)) $false { & $welcomeClose; try { & $phoneOpen } catch { & $say (Tr 'Open the Smart menu and choose Phone.') } }))
    }
    if ($s -eq 4) {
        $done = $w.FindName('TourDone')
        & $welcomeRow ((Tr 'Claude wants to run:') + ' npm test') @((& $welcomeBtn (Tr 'Allow') $true { $script:tourWin.FindName('TourDone').Text = [char]0x2713 + ' ' + (Tr 'Allowed. A real request looks just like this, here and on your phone.') }), (& $welcomeBtn (Tr 'Deny') $false { $script:tourWin.FindName('TourDone').Text = [char]0x2713 + ' ' + (Tr 'Denied. Claude is told no and tries another way.') }))
        $ans = { $script:tourWin.FindName('TourDone').Text = [char]0x2713 + ' ' + (Tr 'Answered. Claude gets your choice and carries on.') }
        & $welcomeRow (Tr 'Which colour for the new button?') @((& $welcomeBtn (Tr 'Blue') $false $ans), (& $welcomeBtn (Tr 'Green') $false $ans))
    }
    $dots = $w.FindName('TourDots'); $dots.Children.Clear()
    for ($i = 0; $i -le $last; $i++) { $e = New-Object System.Windows.Shapes.Ellipse; $e.Width = 6; $e.Height = 6; $e.Margin = '3,0'; $e.Fill = & $featBrush $(if ($i -eq $s) { '#FF0E639C' } else { '#FF474747' }); [void]$dots.Children.Add($e) }
    $w.FindName('TourSkip').Content = Tr $(if ($s -eq $last) { 'Close' } else { 'Skip' })
    $w.FindName('TourNext').Content = Tr $(if ($s -eq $last) { 'Start' } else { 'Next' })
    $w.FindName('TourBack').Content = Tr 'Back'
    $w.FindName('TourBack').Visibility = $(if ($s -gt 0) { 'Visible' } else { 'Collapsed' })
    [void]$w.FindName('TourNext').Focus()
}
$welcomeClose = { if ($script:tourWin) { $script:tourWin.Close(); $script:tourWin = $null }; & $welcomeRemember }
$welcomeOpen = {
    if ($script:tourWin) { [void]$script:tourWin.Activate(); return }
    $w = [Windows.Markup.XamlReader]::Parse($welcomeXaml)
    $script:tourWin = $w; $script:tourStep = 0
    try { $pic = New-Object System.Windows.Media.Imaging.BitmapImage; $pic.BeginInit(); $pic.UriSource = [Uri](Join-Path $dir 'web_assets\logo-256.png'); $pic.CacheOption = 'OnLoad'; $pic.EndInit(); $w.FindName('TourLogo').Source = $pic } catch { }
    $w.Title = Tr 'Welcome to Mirror for Claude'
    $w.FindName('TourNext').Add_Click({ if ($script:tourStep -ge 4) { & $welcomeClose } else { $script:tourStep++; & $welcomeDraw } })
    $w.FindName('TourBack').Add_Click({ $script:tourStep = [Math]::Max(0, $script:tourStep - 1); & $welcomeDraw })
    $w.FindName('TourSkip').Add_Click({ & $welcomeClose })
    $w.Add_KeyDown({ param($s, $e) if ($e.Key -eq 'Escape') { $e.Handled = $true; & $welcomeClose } })
    $w.Add_MouseLeftButtonDown({ param($s, $e) try { $s.DragMove() } catch { } })
    # Over the player, centred on it.
    $w.Left = $window.Left + [Math]::Max(0, ($window.ActualWidth - 360) / 2); $w.Top = $window.Top + 60
    # Kept on the screen: a player low in the corner used to push the card under the taskbar
    # (each card has its own height, so this runs whenever the size changes).
    $w.Add_SizeChanged({ param($s, $e)
        $area = [System.Windows.SystemParameters]::WorkArea
        if ($s.Top + $s.ActualHeight -gt $area.Bottom) { $s.Top = [Math]::Max($area.Top, $area.Bottom - $s.ActualHeight - 8) }
        if ($s.Left + $s.ActualWidth -gt $area.Right) { $s.Left = [Math]::Max($area.Left, $area.Right - $s.ActualWidth - 8) }
        if ($s.Left -lt $area.Left) { $s.Left = $area.Left }
    })
    if ($featThemes -and $featThemes["$($script:featCfg.theme)"]) { try { & $featPaint $w $featThemes["$($script:featCfg.theme)"] } catch { } }
    & $welcomeDraw
    $w.Show()
}
# First start: shortly after the window shows (never in the rig's TEST copy or tests).
if (-not $welcomeQuiet -and $window.Title -notlike '*TEST*' -and -not (& $welcomeSeen)) {
    $welcomeFirst = New-Object System.Windows.Threading.DispatcherTimer
    $welcomeFirst.Interval = [TimeSpan]::FromSeconds(1.5)
    $welcomeFirst.Add_Tick({ $welcomeFirst.Stop(); if ($window.IsVisible -and -not (& $welcomeSeen)) { & $welcomeOpen } })
    $welcomeFirst.Start()
}
