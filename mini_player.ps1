# Mirror for Claude
# A small always-on-top window that shows what Claude is working on, in any project.
# Drag it anywhere. The arrow button at the top hides or shows the picture.
# It follows Claude's session record once a second; status.json (in this
# folder) only adds an optional title and picture.

# How long each part of the start takes, noted in start_times.log once the
# window has drawn (ms since the script began; "powershell" = PowerShell's
# own start before that).
$script:startClock = [System.Diagnostics.Stopwatch]::StartNew()
$script:startMarks = New-Object System.Collections.Generic.List[string]
try { $script:startMarks.Add("powershell=$([int]((Get-Date) - (Get-Process -Id $PID).StartTime).TotalMilliseconds)") } catch { }
$startMark = { param($what) $script:startMarks.Add("$what=$($script:startClock.ElapsedMilliseconds)") }

# The C# parts are compiled once and kept in cache\ as small DLLs named by a
# fingerprint of their code. Compiling starts Windows' C# compiler (0.3 to
# 1 s each, much more on a busy laptop: six of them made up seconds of every
# start); loading a kept one takes about 20 ms. Changed code = new
# fingerprint = compiled afresh. Any trouble with the cache falls back to
# plain Add-Type. Same arguments as Add-Type, plus a short name first.
$script:typeCache = Join-Path $PSScriptRoot 'cache'
# Words in the chosen language: lang.ps1 (loaded with the extras) replaces this plain stand-in.
function Tr([string]$s) { $s }
function Add-TypeCached {
    param([string]$Tag, [string]$TypeDefinition, [string]$Namespace, [string]$Name, [string]$MemberDefinition, [string[]]$ReferencedAssemblies)
    $spec = @{}
    foreach ($k in 'TypeDefinition', 'Namespace', 'Name', 'MemberDefinition', 'ReferencedAssemblies') { if ($PSBoundParameters.ContainsKey($k)) { $spec[$k] = $PSBoundParameters[$k] } }
    try {
        $key = "$($PSVersionTable.PSVersion)|$([Environment]::Version)|" + (($spec.Keys | Sort-Object | ForEach-Object { "$_=$($spec[$_] -join ',')" }) -join '|')
        $sha = [System.Security.Cryptography.SHA1]::Create()
        $hash = -join ($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($key))[0..7] | ForEach-Object { $_.ToString('x2') })
        $dll = Join-Path $script:typeCache "$Tag-$hash.dll"
        if (-not [System.IO.File]::Exists($dll)) {
            [void][System.IO.Directory]::CreateDirectory($script:typeCache)
            # Written under a name of its own first, so two players starting
            # together never load a half-written file.
            $tmp = Join-Path $script:typeCache "$Tag-$hash.$PID.tmp.dll"
            Add-Type @spec -OutputAssembly $tmp -OutputType Library -ErrorAction Stop
            try { [System.IO.File]::Move($tmp, $dll) } catch { $dll = $tmp }
            # Older copies of this part (from before its code changed) go;
            # one still in use by another player stays until next time.
            foreach ($old in [System.IO.Directory]::GetFiles($script:typeCache, "$Tag-*.dll")) {
                if ($old -ne $dll) { try { [System.IO.File]::Delete($old) } catch { } }
            }
        }
        try { [void][System.Reflection.Assembly]::LoadFrom($dll) }
        catch {
            # A damaged copy is removed, so the next start compiles it afresh.
            try { [System.IO.File]::Delete($dll) } catch { }
            throw
        }
        return
    }
    catch { try { Add-Content -Path (Join-Path $PSScriptRoot 'mini_player_error.log') -Value "$(Get-Date -Format s)  compiled-code cache for $Tag not used: $($_.Exception.Message)" -Encoding ascii } catch { } }
    Add-Type @spec
}

Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase, System.Web.Extensions
Add-TypeCached native -Namespace MiniPlayer -Name Native -MemberDefinition @'
[DllImport("user32.dll")]
public static extern short GetAsyncKeyState(int vKey);
[DllImport("user32.dll")]
public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
[DllImport("user32.dll")]
public static extern bool SetForegroundWindow(IntPtr hWnd);
[DllImport("user32.dll")]
public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
[DllImport("user32.dll")]
public static extern bool IsIconic(IntPtr hWnd);
[DllImport("user32.dll")]
public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
[DllImport("user32.dll")]
public static extern uint GetClipboardSequenceNumber();
'@

Add-TypeCached finder @'
using System;
using System.Text;
using System.Runtime.InteropServices;
namespace MiniPlayer {
    public static class Finder {
        delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr lParam);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);

        // Is any window in front of this one, and over part of it, that is
        // not another player? Only then does the player need to bring itself
        // forward. (Two players used to take turns in front of each other
        // about five times a second when they overlapped: flicker.)
        [StructLayout(LayoutKind.Sequential)] struct CoverRect { public int Left, Top, Right, Bottom; }
        [DllImport("user32.dll", EntryPoint = "GetWindow")] static extern IntPtr CoverNext(IntPtr hWnd, uint cmd);
        [DllImport("user32.dll", EntryPoint = "GetWindowRect")] static extern bool CoverRectOf(IntPtr hWnd, out CoverRect r);
        [DllImport("user32.dll", EntryPoint = "IsIconic")] static extern bool CoverMinimized(IntPtr hWnd);
        [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out int value, int size);
        public static bool CoveredByOther(IntPtr me, string playerTitle) {
            CoverRect mine;
            if (!CoverRectOf(me, out mine)) return true;
            uint myPid; GetWindowThreadProcessId(me, out myPid);
            int n = 0;
            // GW_HWNDPREV (3): the next window in front of this one.
            for (IntPtr h = CoverNext(me, 3); h != IntPtr.Zero && n < 500; h = CoverNext(h, 3), n++) {
                if (!IsWindowVisible(h) || CoverMinimized(h)) continue;
                int cloaked = 0;
                if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) continue;
                CoverRect r;
                if (!CoverRectOf(h, out r)) continue;
                if (r.Right <= mine.Left || r.Left >= mine.Right || r.Bottom <= mine.Top || r.Top >= mine.Bottom) continue;
                var t = new StringBuilder(256); GetWindowText(h, t, 256);
                if (t.ToString().StartsWith(playerTitle)) continue;
                // The player's own windows (settings, dashboard) may stay in front of it.
                uint pid; GetWindowThreadProcessId(h, out pid);
                if (pid == myPid) continue;
                return true;
            }
            return false;
        }

        [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
        [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
        [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hWnd, int index);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr none);
        [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
        [DllImport("user32.dll")] static extern bool AttachThreadInput(uint from, uint to, bool attach);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);

        // Brings a window forward by joining this program to the keyboard
        // queue of the window that is in front now. Windows allows that even
        // when it refuses a plain request.
        public static bool ForceFront(IntPtr hWnd) {
            IntPtr front = GetForegroundWindow();
            uint frontThread = GetWindowThreadProcessId(front, IntPtr.Zero);
            uint mine = GetCurrentThreadId();
            bool joined = frontThread != 0 && frontThread != mine && AttachThreadInput(mine, frontThread, true);
            BringWindowToTop(hWnd);
            bool ok = SetForegroundWindow(hWnd);
            if (joined) AttachThreadInput(mine, frontThread, false);
            return ok;
        }

        // True when the window is set to stay above ordinary windows.
        public static bool IsTopmost(IntPtr hWnd) { return (GetWindowLong(hWnd, -20) & 0x8) != 0; }

        // The window in front, or zero when it belongs to the player itself.
        public static IntPtr FrontOther() {
            IntPtr front = GetForegroundWindow();
            uint owner;
            GetWindowThreadProcessId(front, out owner);
            return owner == (uint)System.Diagnostics.Process.GetCurrentProcess().Id ? IntPtr.Zero : front;
        }

        // Title of the window in front.
        public static string FrontTitle() {
            StringBuilder text = new StringBuilder(512);
            GetWindowText(GetForegroundWindow(), text, 512);
            return text.ToString();
        }

        // True when the window in front has this text in its title.
        public static bool FrontTitleContains(string part) {
            StringBuilder text = new StringBuilder(512);
            GetWindowText(GetForegroundWindow(), text, 512);
            return text.ToString().Contains(part);
        }

        // First visible window whose title contains both pieces of text.
        public static IntPtr Find(string first, string second) {
            IntPtr found = IntPtr.Zero;
            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
                if (!IsWindowVisible(hWnd)) return true;
                StringBuilder text = new StringBuilder(512);
                GetWindowText(hWnd, text, 512);
                string title = text.ToString();
                if (title.Contains(first) && (second.Length == 0 || title.Contains(second))) { found = hWnd; return false; }
                return true;
            }, IntPtr.Zero);
            return found;
        }
    }
}
'@
# Draws blue strips over parts of a text box: the player's own highlight for
# a selection that runs across several boxes (see "One selection across
# several pieces of text" further down).
Add-TypeCached wpf -ReferencedAssemblies PresentationFramework, PresentationCore, WindowsBase, System.Xaml @'
using System.Collections.Generic;
using System.Windows;
using System.Windows.Documents;
using System.Windows.Media;
namespace MiniPlayer {
    public class RangeAdorner : Adorner {
        public List<Rect> Rects = new List<Rect>();
        static readonly Brush Fill = MakeFill();
        static Brush MakeFill() { var b = new SolidColorBrush(Color.FromArgb(0x70, 0x3A, 0x6E, 0xA5)); b.Freeze(); return b; }
        public RangeAdorner(UIElement element) : base(element) { IsHitTestVisible = false; }
        protected override void OnRender(DrawingContext dc) { foreach (var r in Rects) dc.DrawRectangle(Fill, null, r); }
    }
    // The Mirror for Claude logo as the icon of every window the player opens
    // (settings, dashboard, phone, tools ...). Not on Loaded: WPF sends Loaded
    // only to windows with a handler of their own; SizeChanged reaches every
    // window when it is first laid out (2026-11-09).
    public static class Brand {
        static ImageSource icon;
        public static void UseIcon(ImageSource i) {
            bool first = icon == null; icon = i;
            if (first) EventManager.RegisterClassHandler(typeof(Window), FrameworkElement.SizeChangedEvent, new SizeChangedEventHandler(OnSized), true);
        }
        static void OnSized(object s, SizeChangedEventArgs e) { var w = s as Window; if (w != null && w.Icon == null && icon != null) w.Icon = icon; }
    }
}
'@

& $startMark 'compiled'
$dir = $PSScriptRoot
$statusPath = Join-Path $dir 'status.json'
$positionPath = Join-Path $dir 'window_position.txt'
$errorLog = Join-Path $dir 'mini_player_error.log'
# Anything that keeps the window busy for longer than a blink is noted here,
# so slowness can be traced to its cause.
$slowLog = Join-Path $dir 'slow.log'
$lagLog = Join-Path $dir 'lag.log'
$noteSlow = {
    param($what, $ms)
    if ($ms -ge 120) { try { [System.IO.File]::AppendAllText($slowLog, "$(Get-Date -Format yyyy-MM-ddTHH:mm:ss)  $ms ms  $what" + "`r`n", [System.Text.Encoding]::ASCII) } catch { } }
}
# Every log the player (and the add-on and question hook) write grows only
# so far: past its limit it becomes "<name>.old" (the one before is dropped)
# and starts again. Done at the start and once a minute, not at each line
# (that cost two looks at the disk for every line of Claude's record).
# (slow.log had no limit and reached 571 KB by 2026-11-05.)
$trimLogs = {
    $limits = @{ 'slow.log' = 200000; 'lag.log' = 200000; 'live.log' = 200000; 'side_by_side.log' = 200000; 'sel_debug.log' = 200000; 'mini_player_error.log' = 200000; 'bridge\log.txt' = 500000 }
    foreach ($name in $limits.Keys) {
        try {
            $path = Join-Path $dir $name
            $info = New-Object System.IO.FileInfo $path
            if ($info.Exists -and $info.Length -gt $limits[$name]) {
                $old = "$path.old"
                if ([System.IO.File]::Exists($old)) { [System.IO.File]::Delete($old) }
                [System.IO.File]::Move($path, $old)
            }
        }
        catch { }
    }
}
& $trimLogs
$script:logsTrimmedAt = Get-Date
# Fewer long "stop everything" memory clean-ups while the window is in use.
try { [System.Runtime.GCSettings]::LatencyMode = [System.Runtime.GCLatencyMode]::SustainedLowLatency } catch { }

# Only one player window at a time.
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'ClaudeMiniPlayer', [ref]$created)
if (-not $created) { exit }

try {
    [xml]$xaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Mirror for Claude" Width="330" Height="560" MinWidth="250" MinHeight="300"
        WindowStyle="None" AllowsTransparency="True" Background="Transparent"
        Topmost="True" ShowInTaskbar="True" ResizeMode="CanResizeWithGrip" AllowDrop="True">
  <Window.Resources>
    <!-- Thin dark scroll bar, like the one in VS Code -->
    <Style TargetType="ScrollBar">
      <Setter Property="Width" Value="8"/>
      <Setter Property="MinWidth" Value="8"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="ScrollBar">
            <Grid Background="Transparent">
              <Track x:Name="PART_Track" IsDirectionReversed="True">
                <Track.Thumb>
                  <Thumb>
                    <Thumb.Template>
                      <ControlTemplate TargetType="Thumb">
                        <Border CornerRadius="4" Background="#FF505050" Margin="1,0,1,0"/>
                      </ControlTemplate>
                    </Thumb.Template>
                  </Thumb>
                </Track.Thumb>
              </Track>
            </Grid>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="ChipButton" TargetType="Button">
      <Setter Property="Height" Value="22"/>
      <Setter Property="Foreground" Value="#FFCCCCCC"/>
      <Setter Property="FontSize" Value="10.5"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="Bg" CornerRadius="11" Background="#FF383838" Padding="9,0,9,1">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="Bg" Property="Background" Value="#FF4A4A4A"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="SendSquare" TargetType="Button">
      <Setter Property="Width" Value="26"/>
      <Setter Property="Height" Value="26"/>
      <Setter Property="Foreground" Value="#FF1F1F1F"/>
      <Setter Property="FontSize" Value="14"/>
      <Setter Property="FontWeight" Value="Bold"/>
      <Setter Property="Cursor" Value="Hand"/>
      <!-- Colour by permission mode, set by $sendLook (Claude's .sendButton) -->
      <Setter Property="Background" Value="#FFC6613F"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Grid>
              <Border x:Name="Bg" CornerRadius="5" Background="{TemplateBinding Background}"/>
              <Border x:Name="Lit" CornerRadius="5" Background="#1AFFFFFF" Visibility="Collapsed"/>
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Grid>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="Lit" Property="Visibility" Value="Visible"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="IconButton" TargetType="Button">
      <Setter Property="Width" Value="24"/>
      <Setter Property="Height" Value="24"/>
      <Setter Property="Foreground" Value="#FFCCCCCC"/>
      <Setter Property="FontSize" Value="13"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="Bg" CornerRadius="5" Background="Transparent">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="Bg" Property="Background" Value="#33FFFFFF"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="TextButton" TargetType="Button">
      <Setter Property="Height" Value="28"/>
      <Setter Property="Foreground" Value="White"/>
      <Setter Property="FontSize" Value="11.5"/>
      <Setter Property="FontWeight" Value="SemiBold"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="Bg" CornerRadius="14" Background="#1FFFFFFF" BorderBrush="#33FFFFFF" BorderThickness="1">
              <ContentPresenter HorizontalAlignment="Center" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="Bg" Property="Background" Value="#3DFFFFFF"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
    <Style x:Key="MenuRow" TargetType="Button">
      <Setter Property="Height" Value="32"/>
      <Setter Property="Foreground" Value="#E6FFFFFF"/>
      <Setter Property="FontSize" Value="12"/>
      <Setter Property="Cursor" Value="Hand"/>
      <Setter Property="HorizontalContentAlignment" Value="Left"/>
      <Setter Property="Template">
        <Setter.Value>
          <ControlTemplate TargetType="Button">
            <Border x:Name="Bg" CornerRadius="7" Background="Transparent" Padding="9,0,12,0">
              <ContentPresenter HorizontalAlignment="Left" VerticalAlignment="Center"/>
            </Border>
            <ControlTemplate.Triggers>
              <Trigger Property="IsMouseOver" Value="True">
                <Setter TargetName="Bg" Property="Background" Value="#26FFFFFF"/>
              </Trigger>
            </ControlTemplate.Triggers>
          </ControlTemplate>
        </Setter.Value>
      </Setter>
    </Style>
  </Window.Resources>
  <Border CornerRadius="8" Background="#FF252526" BorderBrush="#FF414141" BorderThickness="1">
    <Grid>
      <Grid.RowDefinitions>
        <RowDefinition Height="Auto"/>
        <RowDefinition Height="Auto"/>
        <RowDefinition Height="Auto"/>
        <RowDefinition Height="*"/>
        <RowDefinition Height="Auto"/>
      </Grid.RowDefinitions>

      <!-- Top bar, like the tab of Claude's panel: star, session title, buttons -->
      <Border Grid.Row="0" Background="#FF303031" CornerRadius="7,7,0,0" BorderBrush="#FF252526" BorderThickness="0,0,0,1">
        <Grid Margin="10,5,4,5">
          <Grid.ColumnDefinitions>
            <ColumnDefinition Width="Auto"/>
            <ColumnDefinition Width="*"/>
            <ColumnDefinition Width="Auto"/>
          </Grid.ColumnDefinitions>
          <StackPanel Grid.Column="0" Orientation="Horizontal" VerticalAlignment="Center">
            <Image x:Name="LogoMark" Width="16" Height="16" VerticalAlignment="Center" RenderOptions.BitmapScalingMode="HighQuality" ToolTip="Mirror for Claude"/>
            <Border x:Name="BetaTag" Background="#FFD97757" CornerRadius="3" Padding="4,0,4,1" Margin="6,0,0,0" VerticalAlignment="Center" ToolTip="Beta: please report problems on GitHub">
              <TextBlock x:Name="LangSkip" Text="BETA" Foreground="#FF252526" FontSize="9" FontWeight="SemiBold"/>
            </Border>
          </StackPanel>
          <TextBlock x:Name="TitleText" Grid.Column="1" Text="Waiting for Claude" Foreground="#FFCCCCCC" FontSize="13"
                     TextTrimming="CharacterEllipsis" VerticalAlignment="Center" Margin="8,0,6,0"/>
          <StackPanel Grid.Column="2" Orientation="Horizontal">
            <Button x:Name="ExpandButton" Visibility="Collapsed"/>
            <Button x:Name="ToggleButton" Visibility="Collapsed"/>
            <Button x:Name="CloseButton" Style="{StaticResource IconButton}" Content="&#x2715;" ToolTip="Close"/>
          </StackPanel>
        </Grid>
      </Border>

      <!-- Picture of the page being worked on -->
      <Border x:Name="PictureBox" Grid.Row="1" Height="200" Background="#FF181818">
        <Grid>
          <Image x:Name="Picture" Stretch="Uniform"/>
          <TextBlock x:Name="NoPicture" Text="No preview yet" Foreground="#FF7F7F7F" FontSize="12"
                     HorizontalAlignment="Center" VerticalAlignment="Center"/>
        </Grid>
      </Border>

      <!-- Finished notice -->
      <Border x:Name="DoneBanner" Grid.Row="2" Background="#FF1E2A22" BorderBrush="#FF74C991" BorderThickness="0,0,0,1"
              Padding="12,5" Visibility="Collapsed">
        <TextBlock x:Name="DoneText" Text="Task finished" Foreground="#FF74C991" FontSize="12" TextWrapping="Wrap"/>
      </Border>

      <!-- The conversation, drawn like Claude's panel in VS Code -->
      <Border x:Name="ClaudeBox" Grid.Row="3" Background="Transparent">
        <ScrollViewer x:Name="ClaudeScroll" VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Disabled">
          <StackPanel Margin="14,4,12,10">
            <StackPanel x:Name="ChatPanel"/>
            <!-- "Thinking..." as the last line of the timeline, with its grey dot -->
            <Grid x:Name="ThinkRow" Visibility="Collapsed">
              <Grid.ColumnDefinitions>
                <ColumnDefinition Width="30"/>
                <ColumnDefinition Width="*"/>
              </Grid.ColumnDefinitions>
              <Rectangle x:Name="ThinkLine" Width="1" Height="18" Fill="#FF474747" HorizontalAlignment="Left" VerticalAlignment="Top" Margin="12,0,0,0"/>
              <Ellipse Width="7" Height="7" Fill="#FF9A9A9A" HorizontalAlignment="Left" VerticalAlignment="Top" Margin="9,16,0,0"/>
              <TextBlock x:Name="ThinkText" Grid.Column="1" Text="Thinking..." Foreground="#FF828282" FontSize="13"
                         Margin="0,11,0,11" TextWrapping="Wrap"/>
            </Grid>
            <!-- Claude's loading animation, as its panel in VS Code (2.1.335): three
                 dots in a wave in a 24 px box (its 1.5em icon at 16 px), then the word -->
            <StackPanel x:Name="WorkRow" Orientation="Horizontal" Margin="0,12,0,6" Visibility="Collapsed">
              <Canvas x:Name="Spinner" Width="24" Height="18" Margin="0.5,0,5.5,0" VerticalAlignment="Center">
                <Ellipse x:Name="SpinDot0" Fill="#FFD97757"/>
                <Ellipse x:Name="SpinDot1" Fill="#FFD97757"/>
                <Ellipse x:Name="SpinDot2" Fill="#FFD97757"/>
              </Canvas>
              <TextBlock x:Name="StateText" Text="" Foreground="#FFCCCCCC" FontSize="13" FontWeight="Medium"/>
              <!-- Tokens used so far in this task, while a step is running -->
              <TextBlock x:Name="TokenText" Text="" Foreground="#FF828282" FontSize="13" Margin="6,0,0,0" Visibility="Collapsed"/>
            </StackPanel>
            <!-- Messages sent while Claude works wait here until it picks them up -->
            <StackPanel x:Name="QueuePanel"/>
          </StackPanel>
        </ScrollViewer>
      </Border>
      <!-- Your message of the turn being read stays at the top once its own box
           has scrolled away (Claude's pinPrompt: at most 40% high, 12 px fade) -->
      <Border x:Name="PinnedPrompt" Grid.Row="3" VerticalAlignment="Top" Panel.ZIndex="3" Margin="14,0,12,0" Padding="0,4,0,6"
              Background="#FF252526" Visibility="Collapsed" Cursor="Hand">
        <Border x:Name="PinnedBox" HorizontalAlignment="Left" Background="#FF3C3C3C" BorderBrush="#FF454545" BorderThickness="1"
                CornerRadius="6" Padding="6,4,6,4" ClipToBounds="True">
          <TextBlock x:Name="PinnedText" Foreground="#FFCCCCCC" FontSize="13" TextWrapping="Wrap" LineHeight="19" LineStackingStrategy="BlockLineHeight"/>
        </Border>
      </Border>
      <!-- A question Claude is asking, with its choices, as in VS Code: it
           sits over the end of the conversation, just above the message box -->
      <ScrollViewer x:Name="QuestionScroll" Grid.Row="3" VerticalAlignment="Bottom" Panel.ZIndex="5" Margin="8,0,8,4"
                    VerticalScrollBarVisibility="Auto" HorizontalScrollBarVisibility="Disabled"
                    MaxHeight="{Binding ActualHeight, ElementName=ClaudeBox}">
        <StackPanel x:Name="QuestionPanel"/>
      </ScrollViewer>

      <!-- Message box, like Claude's -->
      <StackPanel Grid.Row="4" Margin="12,2,12,12">
        <Ellipse x:Name="StateDot" Visibility="Collapsed"/>
        <ProgressBar x:Name="Progress" Visibility="Collapsed"/>
        <TextBlock x:Name="StepText" Visibility="Collapsed"/>
        <TextBlock x:Name="ProjectText" Visibility="Collapsed"/>
        <TextBlock x:Name="UserText" Visibility="Collapsed"/>
        <ScrollViewer x:Name="RecentScroll" Visibility="Collapsed">
          <TextBlock x:Name="RecentText"/>
        </ScrollViewer>
        <Button x:Name="DetailsButton" Visibility="Collapsed"/>
        <Button x:Name="VsCodeButton" Visibility="Collapsed"/>
        <TextBlock x:Name="MessageStatus" Text="" Foreground="#FF989898" FontSize="11" Margin="2,0,0,6"
                   TextWrapping="Wrap" Visibility="Collapsed"/>
        <!-- The outer 3 px ring shows only while the box has the cursor (Claude's
             :focus-within ring, 12% of the mode colour); InputEdge is the box itself -->
        <Border x:Name="InputBorder" CornerRadius="11" BorderThickness="3" Margin="-3">
        <Border x:Name="InputEdge" CornerRadius="8" Background="#FF3C3C3C" BorderBrush="#FF454545" BorderThickness="1">
          <Grid>
            <Grid.RowDefinitions>
              <RowDefinition Height="Auto"/>
              <RowDefinition Height="Auto"/>
              <RowDefinition Height="Auto"/>
            </Grid.RowDefinitions>
            <!-- Attached pictures and files appear as a chip inside the box -->
            <Border x:Name="AttachRow" Grid.Row="0" Margin="8,8,8,0" HorizontalAlignment="Left" CornerRadius="5"
                    Background="#FF4B4B4B" BorderBrush="#FF656565" BorderThickness="1" Padding="5,3,2,3" Visibility="Collapsed">
              <StackPanel Orientation="Horizontal">
                <WrapPanel x:Name="AttachThumbs" VerticalAlignment="Center"/>
                <TextBlock x:Name="AttachText" Text="" Foreground="#FFCCCCCC" FontSize="11.5" FontWeight="SemiBold"
                           VerticalAlignment="Center" Margin="2,0,2,0" MaxWidth="190" TextTrimming="CharacterEllipsis"/>
                <Button x:Name="AttachClear" Style="{StaticResource IconButton}" Content="&#x2715;" FontSize="10" Width="20" Height="20"
                        ToolTip="Remove the attached pictures and files"/>
              </StackPanel>
            </Border>
            <!-- The text, with the microphone at the right -->
            <Grid Grid.Row="1">
              <Grid.ColumnDefinitions>
                <ColumnDefinition Width="*"/>
                <ColumnDefinition Width="Auto"/>
              </Grid.ColumnDefinitions>
              <TextBlock x:Name="MessageHint" Grid.Column="0" Text="Alt+Y to focus or unfocus Claude" Foreground="#FF989898"
                         FontSize="13" Margin="13,11,4,10" IsHitTestVisible="False" TextTrimming="CharacterEllipsis"/>
              <TextBox x:Name="MessageInput" Grid.Column="0" Background="Transparent" BorderThickness="0"
                       Foreground="#FFCCCCCC" CaretBrush="#FFCCCCCC" FontSize="13" Padding="10,10,2,9"
                       TextWrapping="Wrap" MaxHeight="130" VerticalScrollBarVisibility="Auto" AcceptsReturn="True" MaxLength="100000"/>
              <Button x:Name="MicButton" Grid.Column="1" Style="{StaticResource IconButton}" Margin="0,6,8,0"
                      VerticalAlignment="Top" ToolTip="Speak your message (Windows voice typing)">
                <Viewbox Width="14" Height="14">
                  <Canvas Width="24" Height="24">
                    <Path Stroke="#FF989898" StrokeThickness="1.8" Data="M12,15 A3,3 0 0 0 15,12 V6 A3,3 0 0 0 9,6 V12 A3,3 0 0 0 12,15 Z"/>
                    <Path Stroke="#FF989898" StrokeThickness="1.8" Data="M6,11 V12 A6,6 0 0 0 18,12 V11 M12,18 V22 M8,22 H16"/>
                  </Canvas>
                </Viewbox>
              </Button>
            </Grid>
            <!-- Bottom row: plus, slash, clock, model ... mode, send -->
            <Border Grid.Row="2" BorderBrush="#FF454545" BorderThickness="0,0.5,0,0" Padding="6,5,5,5">
              <!-- A dock panel gives room to its first children first: the send
                   button, then the mode, then the rest from the left. In a
                   narrow window it is the less important parts that run out
                   of room, never the send button. -->
              <DockPanel x:Name="BottomRow" LastChildFill="False">
                <Button x:Name="SendButton" DockPanel.Dock="Right" Style="{StaticResource SendSquare}"
                        ToolTip="Send to Claude in VS Code (Enter)">
                  <Grid>
                    <Path x:Name="SendIcon" Stroke="#FFFAF9F5" StrokeThickness="1" StrokeStartLineCap="Round" StrokeEndLineCap="Round" StrokeLineJoin="Round"
                          Data="M10,16.5 V3.5 M5,8.5 L10,3.5 L15,8.5" Width="20" Height="20"/>
                    <Rectangle x:Name="StopIcon" Width="10" Height="10" RadiusX="1.5" RadiusY="1.5" Fill="#FFFAF9F5" Visibility="Collapsed"/>
                  </Grid>
                </Button>
                <StackPanel x:Name="ModeRow" DockPanel.Dock="Right" Orientation="Horizontal" VerticalAlignment="Center" Margin="0,0,10,0"
                            Background="Transparent" Cursor="Hand" ToolTip="Click to switch to the next mode (same as Shift+Tab in Claude's box)"
                            Visibility="Collapsed">
                  <Path Stroke="#FFCCCCCC" StrokeThickness="1.2" StrokeLineJoin="Round" Data="M7.5,0.8 L2.6,8 H6.2 L5.2,13.2 L10.4,5.8 H6.8 Z"
                        Width="13" Height="14" Margin="0,0,5,0"/>
                  <TextBlock x:Name="ModeText" Text="" Foreground="#FFCCCCCC" FontSize="11.05" VerticalAlignment="Center"/>
                </StackPanel>
                <Button x:Name="AttachButton" DockPanel.Dock="Left" Style="{StaticResource IconButton}" Foreground="#FFCCCCCC"
                        ToolTip="Add a picture, a file or web browsing to your message">
                  <Path Stroke="#FFCCCCCC" StrokeThickness="1.3" Data="M7,0 V14 M0,7 H14" Width="14" Height="14"/>
                </Button>
                <Button x:Name="SlashButton" DockPanel.Dock="Left" Style="{StaticResource IconButton}" Margin="2,0,0,0"
                        ToolTip="Start a slash command">
                  <Grid Width="14" Height="14">
                    <Border BorderBrush="#FFCCCCCC" BorderThickness="1.2" CornerRadius="2.5"/>
                    <Path Stroke="#FFCCCCCC" StrokeThickness="1.2" Data="M8.6,3.6 L5.4,10.4"/>
                  </Grid>
                </Button>
                <StackPanel x:Name="TimeBox" DockPanel.Dock="Left" Orientation="Horizontal" VerticalAlignment="Center" Margin="8,0,0,0"
                            ToolTip="Minutes left before Claude's saved context expires (it lasts about an hour after Claude's last activity)">
                  <Grid x:Name="RingBox" Width="15" Height="15" Margin="1,0,11,0" Visibility="Collapsed">
                    <Ellipse Stroke="#FF5A5A5A" StrokeThickness="2"/>
                    <Path x:Name="RingArc" Stroke="#FFD4673F" StrokeThickness="2"/>
                  </Grid>
                  <Grid Width="13" Height="13" Margin="0,1,5,0">
                    <Ellipse Stroke="#FFCCCCCC" StrokeThickness="1.2"/>
                    <Path Stroke="#FFCCCCCC" StrokeThickness="1.2" Data="M6.5,3.4 V6.7 L8.6,8"/>
                  </Grid>
                  <TextBlock x:Name="TimeText" Text="" Foreground="#FFCCCCCC" FontSize="11.05" VerticalAlignment="Center"/>
                </StackPanel>
                <Border x:Name="ModelChip" DockPanel.Dock="Left" Background="#FF4A4A4A" CornerRadius="9" Height="18" Padding="8,0,8,0"
                        Cursor="Hand" ToolTip="Choose the model (opens Claude's model list in VS Code)"
                        Margin="10,0,0,0" VerticalAlignment="Center" Visibility="Collapsed">
                  <TextBlock x:Name="ModelText" Text="" Foreground="#FFCCCCCC" FontSize="11.05" VerticalAlignment="Center"/>
                </Border>
              </DockPanel>
            </Border>
            <!-- Menu of the + button, same choices as Claude's own + in VS Code -->
            <Popup x:Name="AttachMenu" PlacementTarget="{Binding ElementName=AttachButton}" Placement="Top"
                   HorizontalOffset="-4" VerticalOffset="-8" StaysOpen="False" AllowsTransparency="True">
              <Border Background="#FF252526" BorderBrush="#FF454545" BorderThickness="1" CornerRadius="8" Padding="5">
                <StackPanel>
                  <Button x:Name="MenuPaste" Style="{StaticResource MenuRow}" ToolTip="Adds the picture or files you copied">
                    <StackPanel Orientation="Horizontal">
                      <TextBlock FontFamily="Segoe MDL2 Assets" Text="&#xE77F;" FontSize="14" Width="26" VerticalAlignment="Center"/>
                      <TextBlock Text="Paste what you copied" VerticalAlignment="Center"/>
                    </StackPanel>
                  </Button>
                  <Button x:Name="MenuUpload" Style="{StaticResource MenuRow}" ToolTip="Choose pictures or documents from this computer">
                    <StackPanel Orientation="Horizontal">
                      <TextBlock FontFamily="Segoe MDL2 Assets" Text="&#xE898;" FontSize="14" Width="26" VerticalAlignment="Center"/>
                      <TextBlock Text="Upload from computer" VerticalAlignment="Center"/>
                    </StackPanel>
                  </Button>
                  <Button x:Name="MenuContext" Style="{StaticResource MenuRow}" ToolTip="Choose files from the project for Claude to read">
                    <StackPanel Orientation="Horizontal">
                      <TextBlock FontFamily="Segoe MDL2 Assets" Text="&#xE8A5;" FontSize="14" Width="26" VerticalAlignment="Center"/>
                      <TextBlock Text="Add context" VerticalAlignment="Center"/>
                    </StackPanel>
                  </Button>
                  <Button x:Name="MenuWeb" Style="{StaticResource MenuRow}" ToolTip="Ask Claude to search the web for this message">
                    <StackPanel Orientation="Horizontal">
                      <TextBlock FontFamily="Segoe MDL2 Assets" Text="&#xE774;" FontSize="14" Width="26" VerticalAlignment="Center"/>
                      <TextBlock x:Name="MenuWebText" Text="Browse the web" VerticalAlignment="Center"/>
                    </StackPanel>
                  </Button>
                </StackPanel>
              </Border>
            </Popup>
            <!-- Menu of the / button: slash commands -->
            <Popup x:Name="SlashMenu" PlacementTarget="{Binding ElementName=SlashButton}" Placement="Top"
                   HorizontalOffset="-30" VerticalOffset="-8" StaysOpen="False" AllowsTransparency="True">
              <Border Background="#FF252526" BorderBrush="#FF454545" BorderThickness="1" CornerRadius="8" Padding="5">
                <StackPanel x:Name="SlashList"/>
              </Border>
            </Popup>
          </Grid>
        </Border>
        </Border>
      </StackPanel>
    </Grid>
  </Border>
</Window>
'@

    $window = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))
    & $startMark 'window'
    $script:lastUnhandled = ''; $script:lastUnhandledAt = [datetime]::MinValue
    # An error inside a timer or a click would otherwise end the whole player.
    # It is written to the error log and the player carries on.
    $window.Dispatcher.Add_UnhandledException({
            param($source, $e)
            # The same error again and again (a timer runs 25 times a second) is
            # written once every ten seconds, not every time.
            $what = "$($e.Exception.Message)"
            if ($what -ne $script:lastUnhandled -or ((Get-Date) - $script:lastUnhandledAt).TotalSeconds -gt 10) {
                $script:lastUnhandled = $what; $script:lastUnhandledAt = Get-Date
                try { "$(Get-Date -Format s)  unhandled: $what`n$($e.Exception.StackTrace)" | Add-Content -Path $errorLog } catch { }
            }
            $e.Handled = $true
        })
    # If the player closes in the middle of sending, the window it was
    # holding in front is let go again.
    $window.Add_Closed({
            if ($script:held -and $script:held -ne [IntPtr]::Zero -and [MiniPlayer.Finder]::IsWindow($script:held)) {
                [void][MiniPlayer.Native]::SetWindowPos($script:held, [IntPtr](-2), 0, 0, 0, 0, 0x13)
            }
            [System.Windows.Input.Mouse]::OverrideCursor = $null
        })
    # Filled by features.ps1 (loaded just before the window shows).
    $featTick = $null; $featOnEntry = $null; $featReset = $null; $sendElsewhere = $null
    # The finished sound. Claude Code itself rings the terminal bell, which
    # Windows plays as its "Critical Stop" sound (SystemHand; Windows
    # Terminal and the console both use it). Setting soundKind = 'asterisk'
    # gives the player's old, softer sound.
    $playDoneSound = {
        if ($script:featCfg -and "$($script:featCfg.soundKind)" -eq 'asterisk') { [System.Media.SystemSounds]::Asterisk.Play() }
        else { [System.Media.SystemSounds]::Hand.Play() }
    }
    $ui = @{}
    foreach ($name in 'StateDot', 'Spinner', 'StateText', 'ExpandButton', 'ToggleButton', 'CloseButton', 'PictureBox',
        'Picture', 'NoPicture', 'DoneBanner', 'DoneText', 'ProjectText', 'TitleText', 'StepText', 'Progress',
        'UserText', 'ClaudeBox', 'ClaudeScroll', 'ChatPanel','RecentText', 'TimeText', 'DetailsButton', 'VsCodeButton', 'MessageHint', 'MessageInput', 'MicButton',
        'SendButton', 'MessageStatus', 'AttachRow', 'AttachText', 'AttachThumbs', 'AttachClear', 'AttachButton',
        'AttachMenu', 'MenuPaste', 'MenuUpload', 'MenuContext', 'MenuWeb', 'MenuWebText',
        'WorkRow', 'ThinkRow', 'ThinkText', 'TokenText', 'TimeBox','InputBorder', 'InputEdge', 'SlashButton', 'ModelChip', 'ModelText', 'ModeRow', 'ModeText',
        'SpinDot0', 'SpinDot1', 'SpinDot2', 'SlashMenu', 'SlashList', 'ThinkLine', 'SendIcon', 'StopIcon', 'RingBox', 'RingArc', 'QueuePanel', 'QuestionPanel', 'QuestionScroll', 'BottomRow') {
        $ui[$name] = $window.FindName($name)
    }
    # The Mirror for Claude logo (app_icon.js draws it into web_assets): in the
    # top bar, and as the taskbar / title icon of this and every later window.
    try {
        $script:logoIcon = [System.Windows.Media.Imaging.BitmapFrame]::Create([Uri](Join-Path $dir 'web_assets\logo.ico'))
        $logoPic = New-Object System.Windows.Media.Imaging.BitmapImage
        $logoPic.BeginInit(); $logoPic.UriSource = [Uri](Join-Path $dir 'web_assets\logo-64.png'); $logoPic.CacheOption = 'OnLoad'; $logoPic.EndInit(); $logoPic.Freeze()
        $window.FindName('LogoMark').Source = $logoPic
        $window.Icon = $script:logoIcon
        $script:logoIcon.Freeze()
        [MiniPlayer.Brand]::UseIcon($script:logoIcon)
    } catch { try { "$(Get-Date -Format s)  logo not loaded: $($_.Exception.Message)" | Add-Content -Path $errorLog } catch { } }

    # Start in the bottom-right corner, or wherever it was last left.
    $area = [System.Windows.SystemParameters]::WorkArea
    # The size you gave it by dragging its corner is remembered too.
    $window.Left = $area.Right - 350
    $window.Top = $area.Bottom - 580
    # A saved place that cannot be read (an empty or damaged file) is ignored;
    # it must not stop the player from starting.
    # One place per monitor set-up (Phase 6): a line "<screens>|left,top,width,height" for each;
    # a plain old line counts for any set-up. A place on any monitor is fine.
    $script:screensKey = "$([System.Windows.SystemParameters]::VirtualScreenLeft)x$([System.Windows.SystemParameters]::VirtualScreenTop)x$([System.Windows.SystemParameters]::VirtualScreenWidth)x$([System.Windows.SystemParameters]::VirtualScreenHeight)"
    $vLeft = [System.Windows.SystemParameters]::VirtualScreenLeft; $vTop = [System.Windows.SystemParameters]::VirtualScreenTop
    $vRight = $vLeft + [System.Windows.SystemParameters]::VirtualScreenWidth; $vBottom = $vTop + [System.Windows.SystemParameters]::VirtualScreenHeight
    if (Test-Path $positionPath) { try {
        $lines = @((Get-Content $positionPath) | Where-Object { "$_".Trim() })
        $mine = @($lines | Where-Object { "$_".StartsWith("$script:screensKey|") }) | Select-Object -Last 1
        $plain = @($lines | Where-Object { -not "$_".Contains('|') }) | Select-Object -Last 1
        $use = if ($mine) { "$mine".Split('|')[1] } else { "$plain" }
        $parts = "$use".Trim() -split ','
        if ($parts.Count -ge 2) {
            $left = [double]$parts[0]; $top = [double]$parts[1]
            if ($left -ge $vLeft -and $left -le $vRight - 60 -and $top -ge $vTop -and $top -le $vBottom - 40) {
                $window.Left = $left; $window.Top = $top
            }
        }
        if ($parts.Count -ge 4) {
            $window.Width = [Math]::Max(250, [Math]::Min([double]$parts[2], $area.Width))
            $window.Height = [Math]::Max(300, [Math]::Min([double]$parts[3], $area.Height))
        }
        # Never start hanging over the edge of the screens: the send button
        # and the mode would be out of reach.
        $window.Left = [Math]::Max($vLeft, [Math]::Min($window.Left, $vRight - $window.Width))
        $window.Top = [Math]::Max($vTop, [Math]::Min($window.Top, $vBottom - $window.Height))
    } catch { } }
    $savePlace = {
        $keep = @(); try { $keep = @((Get-Content $positionPath -ErrorAction Stop) | Where-Object { "$_".Contains('|') -and -not "$_".StartsWith("$script:screensKey|") } | Select-Object -Last 5) } catch { }
        $place = "$($window.Left),$($window.Top),$($window.Width),$($window.Height)"
        Set-Content -Path $positionPath -Value (@($place) + $keep + @("$script:screensKey|$place")) -Encoding ascii
    }

    $script:projectPath = ''
    $script:details = $false
    $script:shownImage = ''
    $script:shownImageTime = [datetime]::MinValue
    $script:recent = New-Object System.Collections.Generic.List[string]
    $script:lastStep = ''
    $script:lastStepTime = ''
    $historyPath = Join-Path $dir 'history.json'
    if (Test-Path $historyPath) {
        try {
            $saved = Get-Content $historyPath -Raw -Encoding UTF8 | ConvertFrom-Json
            $script:lastStep = "$($saved.lastStep)"
            $script:lastStepTime = "$($saved.lastStepTime)"
            foreach ($line in @($saved.recent)) { if ($line) { $script:recent.Add("$line") } }
        }
        catch { }
    }
    $script:lastState = ''

    $togglePicture = {
        if ($ui.PictureBox.Visibility -eq 'Visible') {
            $ui.PictureBox.Visibility = 'Collapsed'; $ui.ToggleButton.Content = [string][char]0x25BE
        }
        else {
            $ui.PictureBox.Visibility = 'Visible'; $ui.ToggleButton.Content = [string][char]0x25B4
        }
    }

    # "Expand": go back to the full view, which is the project in VS Code.
    # One click is enough: the VS Code window comes forward at once, and
    # further clicks are ignored for two seconds.
    $script:lastOpen = [datetime]::MinValue
    $openVsCode = {
        if (((Get-Date) - $script:lastOpen).TotalSeconds -lt 2) { return }
        $script:lastOpen = Get-Date

        # Fast path: the project's VS Code window is already open.
        $leaf = if ($script:projectPath) { Split-Path $script:projectPath -Leaf } else { '' }
        $handle = [IntPtr]::Zero
        if ($leaf) { $handle = [MiniPlayer.Finder]::Find('Visual Studio Code', $leaf) }
        if ($handle -eq [IntPtr]::Zero) { $handle = [MiniPlayer.Finder]::Find('Visual Studio Code', '') }
        if ($handle -ne [IntPtr]::Zero) {
            if ([MiniPlayer.Native]::IsIconic($handle)) { [void][MiniPlayer.Native]::ShowWindow($handle, 9) }
            # Windows often refuses to let one program push another to the
            # front. A tap of the Alt key lifts that block for this call.
            [MiniPlayer.Native]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
            $ok = [MiniPlayer.Native]::SetForegroundWindow($handle)
            [MiniPlayer.Native]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
            if (-not $ok) { $ok = [MiniPlayer.Finder]::ForceFront($handle) }
            if (-not $ok) {
                # Last resort: VS Code's own launcher focuses the window.
                $code = Get-Command code.cmd -ErrorAction SilentlyContinue
                if ($code -and $script:projectPath) {
                    Start-Process -FilePath $code.Source -ArgumentList "`"$($script:projectPath)`"" -WindowStyle Hidden
                }
            }
            return
        }

        # VS Code is closed: start it on the project folder.
        $code = Get-Command code.cmd -ErrorAction SilentlyContinue
        if ($code) {
            $ui.VsCodeButton.Content = 'Opening...'
            if ($script:projectPath -and (Test-Path $script:projectPath)) {
                Start-Process -FilePath $code.Source -ArgumentList "`"$($script:projectPath)`"" -WindowStyle Hidden
            }
            else { Start-Process -FilePath $code.Source -WindowStyle Hidden }
        }
    }

    $showRecent = {
        # The list of finished steps is shown only after pressing Details.
        $count = if ($script:details) { 12 } else { 0 }
        $lines = $script:recent | Select-Object -First $count | ForEach-Object { [string][char]0x2713 + " $_" }
        $ui.RecentText.Text = if ($lines) { $lines -join "`n" }
        elseif ($script:details) { Tr 'No earlier steps yet. Finished steps will be listed here.' } else { '' }
    }

    $window.Add_MouseLeftButtonDown({
            param($source, $e)
            try { $window.DragMove() } catch { }
            & $savePlace
        })
    # Drag the bottom-right corner to make the player bigger or smaller.
    # The chat takes all the room that is left, and the size is remembered.
    # In a narrow window the bottom row drops its less important parts one
    # by one, so the send button is never pushed out of view.
    # The parts are measured, not guessed: everything is shown, and while the
    # row is wider than the room it has, the next less important part goes.
    $fitBottom = {
        $ui.ModeText.Visibility = 'Visible'
        $ui.TimeBox.Visibility = 'Visible'
        $ui.ModelChip.Visibility = if ($script:shownModel) { 'Visible' } else { 'Collapsed' }
        # Before the window is drawn its width is not known yet: show everything.
        if ($ui.BottomRow.ActualWidth -le 0) { return }
        $needed = {
            $total = 0.0
            foreach ($part in $ui.BottomRow.Children) {
                $part.Measure([System.Windows.Size]::new([double]::PositiveInfinity, [double]::PositiveInfinity))
                $total += $part.DesiredSize.Width
            }
            $total
        }
        foreach ($part in @($ui.ModeText, $ui.ModelChip, $ui.TimeBox)) {
            if ((& $needed) -le $ui.BottomRow.ActualWidth) { break }
            $part.Visibility = 'Collapsed'
        }
    }
    # While the corner is being dragged the size changes many times a second.
    # The bottom row is fitted at once (that is quick); the conversation is
    # drawn again only once, when the dragging has stopped for a moment.
    $script:resizedAt = $null
    $window.Add_SizeChanged({ if ($window.IsLoaded) { & $fitBottom; $script:resizedAt = Get-Date; & $wake } })
    $script:homeTop = $window.Top
    # Claude's text appears the way it does in VS Code: the words are written
    # out bit by bit and the view follows the newest line. While the mouse is
    # on the text the view stays put, so it can be scrolled by hand.
    #
    # The chat shows the conversation in order, as the VS Code panel does:
    # your messages, Claude's replies and each step Claude takes.
    $script:chat = New-Object System.Collections.ArrayList   # items: @{ kind = user|claude|step; text }
    $script:chatDirty = $false
    $script:typingItem = $null    # the reply being written out
    $script:typingBlock = $null
    $script:shown = 0
    $script:loadingHistory = $false

    $script:queued = New-Object System.Collections.Generic.List[string]
    # How many messages Claude's own record says are waiting. More than the
    # player sent itself means some were typed in VS Code.
    $script:waitingInRecord = 0
    # Slash commands (/compact ...) the player sent while Claude was busy.
    # Claude's record counts them as waiting too, so they are shown by name
    # instead of as "typed in VS Code".
    $script:queuedCommands = New-Object System.Collections.Generic.List[string]
    $renderQueue = {
        $ui.QueuePanel.Children.Clear()
        $shownWaiting = @($script:queued)
        for ($extra = $script:queued.Count; $extra -lt $script:waitingInRecord; $extra++) {
            $command = $extra - $script:queued.Count
            if ($command -lt $script:queuedCommands.Count) { $shownWaiting += $script:queuedCommands[$command] }
            else { $shownWaiting += 'A message typed in VS Code is waiting for Claude' + [char]0x2026 }
        }
        foreach ($waiting in $shownWaiting) {
            $block = New-Object System.Windows.Controls.TextBlock
            $block.TextWrapping = 'Wrap'; $block.Text = $waiting; $block.Foreground = '#FFCCCCCC'; $block.FontSize = 13
            $block.LineHeight = 19; $block.LineStackingStrategy = 'BlockLineHeight'; $block.MaxHeight = 57
            $box = New-Object System.Windows.Controls.Border
            $box.Background = '#FF3C3C3C'; $box.BorderBrush = '#FF595959'; $box.BorderThickness = New-Object System.Windows.Thickness(1)
            $box.CornerRadius = New-Object System.Windows.CornerRadius(5)
            $box.Padding = New-Object System.Windows.Thickness(7, 4, 7, 4); $box.Margin = New-Object System.Windows.Thickness(0, 8, 0, 0)
            $box.Child = $block
            [void]$ui.QueuePanel.Children.Add($box)
        }
    }

    # The question Claude is asking right now, drawn like the question box
    # in VS Code: a tab per question, round choices, "Other" with a text
    # box, and "Submit answers". The answer is passed on to VS Code's own
    # box with key presses, because that box is the only way to answer.
    # Notes about the question box go to the bridge log, so a question that
    # did not show or an answer that did not arrive can be traced.
    $noteQuestion = { param($text) try { Add-Content -Path (Join-Path (Join-Path $dir 'bridge') 'log.txt') -Value "$((Get-Date).ToUniversalTime().ToString('o')) [player] question box: $text" } catch { } }
    $script:question = $null
    $script:questionDrawn = $false
    # Files shared with question_hook.js: it writes the question it is
    # holding, the player writes the answer, and "alive" tells it the player
    # is open (otherwise it leaves the question to VS Code).
    $hookQuestionFile = Join-Path (Join-Path $dir 'bridge') 'question.json'
    $hookAnswerFile = Join-Path (Join-Path $dir 'bridge') 'answer.json'
    $hookAliveFile = Join-Path (Join-Path $dir 'bridge') 'player_alive.txt'
    $windowAliveFile = Join-Path (Join-Path $dir 'bridge') 'window_alive.txt'
    $script:hookId = $null; $script:hookStamp = 0; $script:answered = $false; $script:aliveAt = $null
    # Claude's record shows a result for the question the helper is holding:
    # it was answered (or cancelled) in VS Code. The helper is told to stand
    # down and the box here closes.
    $releaseHeld = {
        param($toolId)
        if (-not $script:hookId -or $script:answered) { return }
        # The helper's question is the one just answered when the ids match,
        # or (the helper is not always given the id) when the result is for
        # the question Claude's record was waiting on and the words match.
        $sameId = ("$toolId" -eq "$script:hookId")
        $sameQuestion = ($script:askId -and "$toolId" -eq "$script:askId" -and $script:askText -and "$script:hookText" -eq "$script:askText")
        if (-not $sameId -and -not $sameQuestion) { return }
        try {
            $reply = [ordered]@{ id = $script:hookId; action = 'vscode' } | ConvertTo-Json -Compress
            [System.IO.File]::WriteAllText($hookAnswerFile, $reply, (New-Object System.Text.UTF8Encoding $false))
            & $noteQuestion "question $toolId was answered in VS Code; the box here is closed"
        } catch { }
        $script:answered = $true; $script:answerSentAt = $null
        $ui.QuestionScroll.Visibility = 'Collapsed'
    }
    # Which question is showing, what is picked for each, and what was typed
    # under "Other".
    $script:qState = $null
    $script:answerSentAt = $null
    $questionList = { if ($script:question) { @($script:question.questions) } else { @() } }
    $questionAnswered = {
        param($i)
        $picked = $script:qState.picks[$i]
        if (-not $picked -or $picked.Count -eq 0) { return $false }
        $count = @((@(& $questionList))[$i].options).Count
        # "Other" with nothing typed still counts as an answer, as in VS Code:
        # the word "Other" itself is then sent.
        return $true
    }
    $allAnswered = {
        $list = @(& $questionList)
        for ($i = 0; $i -lt $list.Count; $i++) { if (-not (& $questionAnswered $i)) { return $false } }
        return ($list.Count -gt 0)
    }
    $paintSubmit = {
        if (-not $script:qSubmit) { return }
        $ready = & $allAnswered
        # As in VS Code's style sheet: once every question has an answer the
        # button turns blue with bold white text; until then it is an
        # outlined box at half strength.
        $script:qSubmit.Background = if ($ready) { '#FF0E639C' } else { '#00000000' }
        $script:qSubmit.BorderBrush = if ($ready) { '#FF0E639C' } else { '#FF555555' }
        $script:qSubmit.Opacity = if ($ready) { 1 } else { 0.5 }
        $script:qSubmit.Cursor = if ($ready) { 'Hand' } else { 'Arrow' }
        $script:qSubmitNum.Foreground = if ($ready) { '#99FFFFFF' } else { '#99CCCCCC' }
        $script:qSubmitText.Foreground = if ($ready) { '#FFFFFFFF' } else { '#FFCCCCCC' }
        $script:qSubmitNum.FontWeight = if ($ready) { 'Bold' } else { 'SemiBold' }
        $script:qSubmitText.FontWeight = if ($ready) { 'Bold' } else { 'SemiBold' }
    }
    # Picks (or, when several are allowed, un-picks) a choice of the question
    # that is showing. Used by the mouse and by the keyboard.
    $pickChoice = {
        param($choice)
        $st = $script:qState
        if (-not $st) { return }
        $all = @(& $questionList)
        $mine = $st.picks[$st.index]
        $otherAt = @($all[$st.index].options).Count
        if ($choice -lt 0 -or $choice -gt $otherAt) { return }
        $st.hi = $choice; $st.keepKeys = $true
        if ($all[$st.index].multiSelect) {
            if ($mine.Contains($choice)) { [void]$mine.Remove($choice) } else { [void]$mine.Add($choice) }
        }
        else { $mine.Clear(); [void]$mine.Add($choice) }
        $st.focusOther = ($choice -eq $otherAt -and $mine.Contains($choice))
        # Like VS Code: after a single choice, on to the next question.
        if (-not $all[$st.index].multiSelect -and $choice -ne $otherAt -and $st.index -lt $all.Count - 1) { $st.index++; $st.hi = 0 }
        & $renderQuestion
    }
    # The same keys as VS Code's question box: Up and Down move between the
    # choices, Space or Enter picks, Left and Right change question, 1 is
    # "Submit answers" and Esc cancels. Returns true when the key was used.
    $questionKey = {
        param($key, $inTextBox)
        $st = $script:qState
        if (-not $script:question -or -not $st -or -not $script:questionDrawn) { return $false }
        if ($key -eq 'Escape') { & $cancelQuestion; return $true }
        if ($inTextBox -or $st.folded) { return $false }
        $all = @(& $questionList)
        $otherAt = @($all[$st.index].options).Count
        $st.keepKeys = $true
        if ($key -eq 'Down') { $st.hi = if ($st.hi -ge $otherAt) { 0 } else { $st.hi + 1 }; $st.showHighlight = $true; & $renderQuestion; return $true }
        if ($key -eq 'Up') { $st.hi = if ($st.hi -le 0) { $otherAt } else { $st.hi - 1 }; $st.showHighlight = $true; & $renderQuestion; return $true }
        if ($key -eq 'Right' -and $st.index -lt $all.Count - 1) { $st.index++; $st.hi = 0; & $renderQuestion; return $true }
        if ($key -eq 'Left' -and $st.index -gt 0) { $st.index--; $st.hi = 0; & $renderQuestion; return $true }
        if ($key -eq 'Space') { & $pickChoice $st.hi; return $true }
        if ($key -eq 'Return') {
            # Enter on a row that is not picked yet picks it. Enter when
            # everything is answered and the row is already picked sends the
            # answers, as VS Code does.
            if ((& $allAnswered) -and $st.picks[$st.index].Contains([int]$st.hi)) { & $submitQuestion } else { & $pickChoice $st.hi }
            return $true
        }
        if ($key -eq 'D1' -or $key -eq 'NumPad1') { & $submitQuestion; return $true }
        return $false
    }
    $renderQuestion = {
        # Where the box was scrolled to, so a click does not make it jump.
        $scrolledTo = $ui.QuestionScroll.VerticalOffset
        $ui.QuestionPanel.Children.Clear()
        $ui.QuestionScroll.Visibility = 'Visible'
        $script:questionDrawn = $false; $script:qSubmit = $null; $script:qOtherBox = $null
        if (-not $script:question) { $script:qState = $null; return }
        $list = @(& $questionList)
        if (-not $list.Count) { return }
        if (-not $script:qState) {
            $script:qState = @{ index = 0; folded = $false; picks = @(); other = @(); focusOther = $false; hi = 0 }
            try { & $say '' } catch { }
            foreach ($one in $list) {
                $script:qState.picks += , (New-Object 'System.Collections.Generic.HashSet[int]')
                $script:qState.other += ''
            }
        }
        $state = $script:qState
        if ($state.index -ge $list.Count) { $state.index = 0 }
        $asked = $list[$state.index]
        $pad = { param($l, $t, $r, $b) New-Object System.Windows.Thickness($l, $t, $r, $b) }

        $card = New-Object System.Windows.Controls.Border
        $card.Background = '#FF3C3C3C'; $card.BorderBrush = '#FF474747'; $card.BorderThickness = & $pad 1 1 1 1
        $card.CornerRadius = New-Object System.Windows.CornerRadius(6)
        $card.Padding = & $pad 8 4 8 8; $card.Margin = & $pad 0 0 0 0
        # Able to hold the keyboard, so the arrow keys work after a click.
        $card.Focusable = $true; $card.FocusVisualStyle = $null; $script:qCard = $card
        $card.Add_MouseLeftButtonDown({ param($s, $e) if (-not ($e.OriginalSource -is [System.Windows.Controls.TextBox])) { [void]$s.Focus() } })
        # Giving the box the keyboard must not scroll it.
        $card.Add_RequestBringIntoView({ param($s, $e) if ([object]::ReferenceEquals($e.OriginalSource, $s)) { $e.Handled = $true } })
        $body = New-Object System.Windows.Controls.StackPanel
        $card.Child = $body

        # Top row: one tab per question, then the fold arrow and the cross.
        $top = New-Object System.Windows.Controls.DockPanel
        $top.LastChildFill = $false
        $cross = New-Object System.Windows.Controls.TextBlock
        $cross.Text = [string][char]0x2715; $cross.FontSize = 13; $cross.Foreground = '#FFA1A1A1'; $cross.Cursor = 'Hand'
        $cross.Padding = & $pad 8 4 2 4; $cross.VerticalAlignment = 'Center'; $cross.ToolTip = Tr 'Cancel the question'
        $cross.Add_MouseLeftButtonUp({ & $cancelQuestion })
        $script:qCross = $cross
        [System.Windows.Controls.DockPanel]::SetDock($cross, 'Right')
        [void]$top.Children.Add($cross)
        $fold = New-Object System.Windows.Shapes.Path
        $fold.Data = [System.Windows.Media.Geometry]::Parse($(if ($state.folded) { 'M1,6 L6,1 L11,6' } else { 'M1,1 L6,6 L11,1' }))
        $fold.Stroke = '#FFA1A1A1'; $fold.StrokeThickness = 1.4; $fold.VerticalAlignment = 'Center'
        $foldBox = New-Object System.Windows.Controls.Border
        $foldBox.Background = '#00000000'; $foldBox.Padding = & $pad 8 6 8 6; $foldBox.Cursor = 'Hand'; $foldBox.Child = $fold
        $foldBox.Add_MouseLeftButtonUp({ $script:qState.folded = -not $script:qState.folded; & $renderQuestion })
        $script:qFoldBox = $foldBox; $script:qTabs = New-Object System.Collections.ArrayList
        [System.Windows.Controls.DockPanel]::SetDock($foldBox, 'Right')
        [void]$top.Children.Add($foldBox)
        for ($i = 0; $i -lt $list.Count; $i++) {
            $tabText = New-Object System.Windows.Controls.TextBlock
            # As in VS Code's style sheet: a part that already has an answer is
            # grey and lighter; one still waiting for an answer is bright.
            $hasAnswer = [bool](& $questionAnswered $i)
            $tabText.Text = "$($list[$i].header)"; $tabText.FontSize = 11.05
            $tabText.FontWeight = if ($hasAnswer) { 'Normal' } else { 'SemiBold' }
            $tabText.Foreground = if ($hasAnswer) { '#FFA1A1A1' } else { '#FFCCCCCC' }
            $tab = New-Object System.Windows.Controls.Border
            $tab.Background = '#00000000'; $tab.Padding = & $pad 2 4 2 5; $tab.Margin = & $pad 0 0 14 0; $tab.Cursor = 'Hand'
            $tab.BorderThickness = & $pad 0 0 0 2
            $tab.BorderBrush = if ($i -eq $state.index) { '#FF0E639C' } else { '#00000000' }
            $tab.Child = $tabText; $tab.Tag = $i; [void]$script:qTabs.Add($tab)
            $tab.Add_MouseLeftButtonUp({ param($s, $e) $script:qState.index = [int]$s.Tag; $script:qState.folded = $false; & $renderQuestion })
            [System.Windows.Controls.DockPanel]::SetDock($tab, 'Left')
            [void]$top.Children.Add($tab)
        }
        [void]$body.Children.Add($top)

        if (-not $state.folded) {
            $title = New-Object System.Windows.Controls.TextBlock
            $title.TextWrapping = 'Wrap'; $title.Text = "$($asked.question)"; $title.Foreground = '#FFCCCCCC'
            $title.FontSize = 12.35; $title.FontWeight = 'SemiBold'; $title.Margin = & $pad 4 10 0 8
            [void]$body.Children.Add($title)

            $options = @($asked.options)
            $picked = $state.picks[$state.index]
            for ($k = 0; $k -le $options.Count; $k++) {
                $isOther = ($k -eq $options.Count)
                $on = $picked.Contains($k)
                # The round (or, for several answers, square) mark.
                $mark = New-Object System.Windows.Controls.Grid
                $mark.Width = 16; $mark.Height = 16; $mark.VerticalAlignment = 'Center'; $mark.Margin = & $pad 0 2 10 0
                if ($asked.multiSelect) {
                    $square = New-Object System.Windows.Controls.Border
                    $square.Width = 16; $square.Height = 16; $square.CornerRadius = New-Object System.Windows.CornerRadius(3)
                    $square.BorderThickness = & $pad 1.5 1.5 1.5 1.5
                    $square.BorderBrush = if ($on) { '#FF0E639C' } else { '#FFA1A1A1' }
                    $square.Background = if ($on) { '#FF0E639C' } else { '#00000000' }
                    if ($on) {
                        $tick = New-Object System.Windows.Shapes.Path
                        $tick.Data = [System.Windows.Media.Geometry]::Parse('M2,6 L5,9 L10,3')
                        $tick.Stroke = '#FFFFFFFF'; $tick.StrokeThickness = 2; $tick.HorizontalAlignment = 'Center'; $tick.VerticalAlignment = 'Center'
                        $square.Child = $tick
                    }
                    [void]$mark.Children.Add($square)
                }
                else {
                    $ring = New-Object System.Windows.Shapes.Ellipse
                    $ring.Width = 16; $ring.Height = 16; $ring.StrokeThickness = 1.5
                    $ring.Stroke = if ($on) { '#FF0E639C' } else { '#FFA1A1A1' }
                    [void]$mark.Children.Add($ring)
                    if ($on) {
                        $dot = New-Object System.Windows.Shapes.Ellipse
                        $dot.Width = 8; $dot.Height = 8; $dot.Fill = '#FF0E639C'
                        [void]$mark.Children.Add($dot)
                    }
                }
                $words = New-Object System.Windows.Controls.StackPanel
                $name = New-Object System.Windows.Controls.TextBlock
                $name.TextWrapping = 'Wrap'; $name.FontSize = 11.7; $name.FontWeight = 'SemiBold'; $name.Foreground = '#FFCCCCCC'
                $name.Text = if ($isOther) { Tr 'Other' } else { "$($options[$k].label)" }
                [void]$words.Children.Add($name)
                if (-not $isOther -and "$($options[$k].description)") {
                    $about = New-Object System.Windows.Controls.TextBlock
                    $about.TextWrapping = 'Wrap'; $about.Text = "$($options[$k].description)"
                    $about.Foreground = '#FFA1A1A1'; $about.FontSize = 11.05; $about.LineHeight = 15.5; $about.LineStackingStrategy = 'BlockLineHeight'
                    [void]$words.Children.Add($about)
                }
                if ($isOther -and $on) {
                    $typed = New-Object System.Windows.Controls.TextBox
                    $typed.Text = "$($state.other[$state.index])"; $typed.FontSize = 11.7; $typed.AcceptsReturn = $false; $typed.TextWrapping = 'Wrap'
                    $typed.Background = '#FF2B2B2B'; $typed.Foreground = '#FFCCCCCC'; $typed.BorderBrush = '#FF5A5A5A'
                    $typed.CaretBrush = '#FFCCCCCC'; $typed.Padding = & $pad 6 5 6 5; $typed.Margin = & $pad 0 6 0 2
                    $typed.ToolTip = Tr 'Type your answer'
                    $typed.Add_TextChanged({ param($s, $e) $script:qState.other[$script:qState.index] = $s.Text; & $paintSubmit })
                    $typed.Add_KeyDown({
                            param($s, $e)
                            if ($e.Key -ne 'Return') { return }
                            $e.Handled = $true
                            # Enter goes on to the next question; on the last
                            # one, with everything answered, it sends the answers.
                            if ($script:qState.index -lt (@(& $questionList)).Count - 1) { $script:qState.index++; $script:qState.hi = 0; & $renderQuestion }
                            elseif (& $allAnswered) { & $submitQuestion }
                        })
                    [void]$words.Children.Add($typed)
                    $script:qOtherBox = $typed
                }
                $line = New-Object System.Windows.Controls.DockPanel
                [System.Windows.Controls.DockPanel]::SetDock($mark, 'Left')
                [void]$line.Children.Add($mark); [void]$line.Children.Add($words)
                $row = New-Object System.Windows.Controls.Border
                $row.Background = '#00000000'; $row.CornerRadius = New-Object System.Windows.CornerRadius(4)
                $row.Padding = & $pad 4 4 4 4; $row.Margin = & $pad 0 1 0 1; $row.Cursor = 'Hand'; $row.Child = $line; $row.Tag = $k
                if ($k -eq $state.hi) { $row.Background = '#FF484B4C' }
                $row.Add_MouseEnter({ param($s, $e) $s.Background = '#FF484B4C' })
                $row.Add_MouseLeave({ param($s, $e) $s.Background = $(if ([int]$s.Tag -eq $script:qState.hi) { '#FF484B4C' } else { '#00000000' }) })
                $row.Add_MouseLeftButtonUp({
                        param($s, $e)
                        if ($e.OriginalSource -is [System.Windows.Controls.TextBox]) { return }
                        & $pickChoice ([int]$s.Tag)
                    })
                [void]$body.Children.Add($row)
            }

            $submit = New-Object System.Windows.Controls.Border
            $submit.BorderThickness = & $pad 1 1 1 1; $submit.CornerRadius = New-Object System.Windows.CornerRadius(4)
            $submit.Padding = & $pad 8 6 8 6; $submit.Margin = & $pad 0 14 0 0
            $submitLine = New-Object System.Windows.Controls.TextBlock
            $submitLine.FontSize = 13; $submitLine.FontWeight = 'SemiBold'
            $num = New-Object System.Windows.Documents.Run('1')
            $label = New-Object System.Windows.Documents.Run("  $(Tr 'Submit answers')")
            [void]$submitLine.Inlines.Add($num); [void]$submitLine.Inlines.Add($label)
            $submit.Child = $submitLine
            $submit.Add_MouseLeftButtonUp({ & $submitQuestion })
            $script:qSubmit = $submit; $script:qSubmitNum = $num; $script:qSubmitText = $label
            & $paintSubmit
            [void]$body.Children.Add($submit)

            $hint = New-Object System.Windows.Controls.TextBlock
            $hint.Text = Tr 'Esc to cancel'; $hint.Foreground = '#FFA1A1A1'; $hint.FontSize = 11.05; $hint.Margin = & $pad 1 8 0 0
            [void]$body.Children.Add($hint)
        }
        [void]$ui.QuestionPanel.Children.Add($card)
        $script:questionDrawn = $true
        # The same part of the same question stays where it was scrolled to;
        # a new question or another part starts at the top.
        $showing = "$script:hookId|$($list[0].question)|$($state.index)"
        $ui.QuestionScroll.UpdateLayout()
        if ($showing -eq $script:qShowing) { $ui.QuestionScroll.ScrollToVerticalOffset($scrolledTo) } else { $ui.QuestionScroll.ScrollToTop() }
        $script:qShowing = $showing
        if ($state.keepKeys -and -not $state.focusOther) { [void]$card.Focus() }
        # After an arrow key, the highlighted row is brought into view.
        if ($state.showHighlight) {
            $state.showHighlight = $false
            foreach ($child in $body.Children) {
                if ($child -is [System.Windows.Controls.Border] -and $child.Tag -is [int] -and $child.Tag -eq $state.hi) { $child.BringIntoView() }
            }
        }
        if ($state.focusOther -and $script:qOtherBox) {
            $state.focusOther = $false
            [void]$script:qOtherBox.Focus(); $script:qOtherBox.CaretIndex = $script:qOtherBox.Text.Length
        }
    }

    # Brings VS Code to the front so key presses reach its question box.
    $frontVsCode = {
        $leaf = if ($script:projectPath) { Split-Path $script:projectPath -Leaf } else { '' }
        $vsWindow = [IntPtr]::Zero
        if ($leaf) { $vsWindow = [MiniPlayer.Finder]::Find('Visual Studio Code', $leaf) }
        if ($vsWindow -eq [IntPtr]::Zero) { $vsWindow = [MiniPlayer.Finder]::Find('Visual Studio Code', '') }
        if ($vsWindow -eq [IntPtr]::Zero) { return $false }
        if ([MiniPlayer.Native]::IsIconic($vsWindow)) { [void][MiniPlayer.Native]::ShowWindow($vsWindow, 9) }
        # Checked every few hundredths of a second, so no time is lost waiting
        # longer than Windows needs.
        for ($try = 0; $try -lt 2; $try++) {
            [void][MiniPlayer.Finder]::ForceFront($vsWindow)
            for ($wait = 0; $wait -lt 14; $wait++) {
                Start-Sleep -Milliseconds 25
                if ([MiniPlayer.Finder]::FrontTitleContains('Visual Studio Code')) { Start-Sleep -Milliseconds 60; return $true }
            }
        }
        return $false
    }
    # One key press. Arrow keys are "extended" keys; without that mark
    # Windows can read them as number-pad digits.
    $pressKey = {
        param($key, $extended)
        $down = if ($extended) { 1 } else { 0 }
        [MiniPlayer.Native]::keybd_event([byte]$key, 0, [uint32]$down, [UIntPtr]::Zero)
        [MiniPlayer.Native]::keybd_event([byte]$key, 0, [uint32]($down -bor 2), [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 35
    }

    # Passes the chosen answers to VS Code's question box. In that box the
    # arrow keys move between the choices, Space picks one, and the 1 key is
    # "Submit answers". VS Code puts the cursor on the first choice of each
    # question, so Up (to the last choice) and then Down the right number of
    # times always lands on the wanted one.
    $submitQuestion = {
        if (-not $script:question -or -not $script:qState) { return }
        & $noteQuestion "Submit clicked (all answered: $(& $allAnswered))"
        if (-not (& $allAnswered)) {
            # Not every part has an answer yet: go to the first one that has
            # none, so it is clear what is missing, and say so.
            $parts = @(& $questionList)
            for ($i = 0; $i -lt $parts.Count; $i++) {
                if (-not (& $questionAnswered $i)) {
                    $script:qState.index = $i; $script:qState.hi = 0; $script:qState.folded = $false
                    & $renderQuestion
                    & $say "Choose an answer for `"$($parts[$i].header)`" first, then Submit."
                    break
                }
            }
            return
        }
        if ($script:question.test) { & $say 'Test question: nothing was sent.'; return }
        $list = @(& $questionList)
        $state = $script:qState
        # The quick way: the helper that runs before every question
        # (question_hook.js) is waiting for the answer in a file and gives it
        # to Claude itself. VS Code is not touched and nothing is typed.
        if ($script:hookId -and (Test-Path $hookQuestionFile)) {
            $answers = [ordered]@{}
            for ($i = 0; $i -lt $list.Count; $i++) {
                $count = @($list[$i].options).Count
                $names = foreach ($one in (@($state.picks[$i]) | Sort-Object)) {
                    if ($one -eq $count) { if ("$($state.other[$i])".Trim()) { "$($state.other[$i])".Trim() } else { 'Other' } } else { "$(@($list[$i].options)[$one].label)" }
                }
                # Several answers are joined with ", ", as VS Code does.
                $answers["$($list[$i].question)"] = (@($names) -join ', ')
            }
            $reply = [ordered]@{ id = $script:hookId; action = 'answer'; answers = $answers } | ConvertTo-Json -Depth 6 -Compress
            try {
                [System.IO.File]::WriteAllText($hookAnswerFile, $reply, (New-Object System.Text.UTF8Encoding $false))
                & $noteQuestion "answer given to the helper: $reply"
                # Straight to the normal "working" view.
                $script:answered = $true; $script:answerSentAt = Get-Date
                $live.state = 'working'; $live.activity = 'Sending your answer'
                $ui.QuestionScroll.Visibility = 'Collapsed'; & $say ''
                return
            }
            catch { & $noteQuestion "could not write the answer file: $($_.Exception.Message)" }
        }
        # The box goes away the moment Submit is pressed, before the keys are
        # sent, so the press is seen at once. It comes back if the answer
        # does not arrive.
        $ui.QuestionScroll.Visibility = 'Collapsed'
        try { $window.Dispatcher.Invoke([Action] { }, [System.Windows.Threading.DispatcherPriority]::Render) } catch { }
        $oldClip = $null
        $usesOther = $false
        for ($i = 0; $i -lt $list.Count; $i++) { if ($state.picks[$i].Contains(@($list[$i].options).Count)) { $usesOther = $true } }
        if ($usesOther) { try { if ([System.Windows.Clipboard]::ContainsText()) { $oldClip = [System.Windows.Clipboard]::GetText() } } catch { } }
        if (-not (& $frontVsCode)) { $ui.QuestionScroll.Visibility = 'Visible'; & $noteQuestion 'could not bring VS Code to the front'; & $say 'Could not bring VS Code to the front. Please answer there.'; return }
        & $noteQuestion "VS Code is in front ($([MiniPlayer.Finder]::FrontTitle())); sending keys"
        for ($i = 0; $i -lt $list.Count; $i++) {
            $count = @($list[$i].options).Count          # "Other" is choice number $count
            $wanted = @($state.picks[$i]) | Sort-Object
            & $pressKey 0x26 $true                        # Up: to the last choice
            $at = $count
            & $noteQuestion "question ${i}: $count choices + Other, wanted $($wanted -join ',')"
            $typedOther = $false
            foreach ($target in $wanted) {
                $steps = ($target - $at + $count + 1) % ($count + 1)
                for ($n = 0; $n -lt $steps; $n++) { & $pressKey 0x28 $true }   # Down
                $at = $target
                & $pressKey 0x20 $false                   # Space: pick it
                if ($target -eq $count) {
                    # "Other": VS Code moves the cursor into its text box.
                    Start-Sleep -Milliseconds 150
                    # (Nothing typed under "Other": nothing to paste; VS Code
                    # then sends the word "Other" itself.)
                    if ("$($state.other[$i])".Trim()) {
                        try { [System.Windows.Clipboard]::SetText("$($state.other[$i])".Trim()) } catch { }
                        [MiniPlayer.Native]::keybd_event(0x11, 0, 0, [UIntPtr]::Zero)
                        & $pressKey 0x56 $false               # Ctrl+V
                        [MiniPlayer.Native]::keybd_event(0x11, 0, 2, [UIntPtr]::Zero)
                    }
                    Start-Sleep -Milliseconds 120
                    $typedOther = $true
                }
            }
            $last = ($i -eq $list.Count - 1)
            if (-not $last) {
                if ($typedOther) { & $pressKey 0x0D $false }                   # Enter in the text box: next question
                elseif ($list[$i].multiSelect) { & $pressKey 0x27 $true }      # Right: next question
                Start-Sleep -Milliseconds 430                                  # a single choice moves on by itself
            }
            elseif ($typedOther) {
                # Out of the text box (Shift+Tab), so the 1 key is not typed into it.
                [MiniPlayer.Native]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero)
                & $pressKey 0x09 $false
                [MiniPlayer.Native]::keybd_event(0x10, 0, 2, [UIntPtr]::Zero)
                Start-Sleep -Milliseconds 90
            }
        }
        Start-Sleep -Milliseconds 130
        & $pressKey 0x31 $false                           # 1: Submit answers
        try {
            $sent = for ($i = 0; $i -lt $list.Count; $i++) {
                $names = foreach ($one in (@($state.picks[$i]) | Sort-Object)) { if ($one -eq @($list[$i].options).Count) { "Other: $($state.other[$i])" } else { "$($list[$i].options[$one].label)" } }
                "[$($list[$i].header)] " + ($names -join ' + ')
            }
            Add-Content -Path (Join-Path $bridgeDir 'log.txt') -Value "$((Get-Date).ToUniversalTime().ToString('o')) [player] question answered in the player: $($sent -join ' | ')"
        } catch { }
        if ($oldClip -ne $null) { try { [System.Windows.Clipboard]::SetText($oldClip) } catch { } }
        $script:answerSentAt = Get-Date
        # Straight to the normal "working" view, without waiting for Claude's
        # record to catch up (it does a moment later). If the answer turns
        # out not to have arrived, the box comes back after a few seconds.
        $script:answered = $true
        $live.state = 'working'; $live.activity = 'Sending your answer'
        & $say ''
        try { [void]$window.Activate() } catch { }
    }

    # The cross: the same as pressing Esc on the question in VS Code.
    $cancelQuestion = {
        if (-not $script:question) { return }
        if ($script:question.test) { & $say 'Test question: nothing was sent.'; return }
        if ($script:hookId -and (Test-Path $hookQuestionFile)) {
            try {
                $reply = [ordered]@{ id = $script:hookId; action = 'cancel' } | ConvertTo-Json -Compress
                [System.IO.File]::WriteAllText($hookAnswerFile, $reply, (New-Object System.Text.UTF8Encoding $false))
                & $noteQuestion 'question cancelled through the helper'
                $script:answered = $true; $ui.QuestionScroll.Visibility = 'Collapsed'
                return
            }
            catch { }
        }
        if (-not (& $frontVsCode)) { & $say 'Could not bring VS Code to the front. Please cancel there.'; return }
        & $pressKey 0x26 $true
        & $pressKey 0x1B $false
        $script:answerSentAt = Get-Date
        try { [void]$window.Activate() } catch { }
    }

    # Which rows of the conversation have to be drawn again. Rows and items
    # are one to one: row N on the screen is item N of $script:chat. Only the
    # rows that changed are drawn again, and new items are added at the end.
    # (Drawing a whole stretch again for every new step kept the window
    # frozen for most of the time while Claude worked.)
    $script:forceFull = $true
    $script:dirtyRows = New-Object 'System.Collections.Generic.HashSet[int]'
    $touchRow = {
        param($index)
        if ($index -ge 0) { [void]$script:dirtyRows.Add([int]$index) }
        $script:chatDirty = $true
        & $wake
    }
    # The drawing timer ticks 25 times a second only while there is
    # something to draw, write out or select, and a few times a second
    # otherwise. (All the player's timers together used to run about 120
    # times a second even when nothing was happening, which kept a tenth of
    # a processor busy for an idle window.)
    $script:quietTicks = 0
    $wake = {
        $script:quietTicks = 0
        if ($scrollTimer -and $scrollTimer.Interval.TotalMilliseconds -gt 50) { $scrollTimer.Interval = [TimeSpan]::FromMilliseconds(40) }
    }
    # Old rows are dropped thirty at a time, so the list is rarely renumbered.
    # The thirty oldest rows are taken off the screen with them. If rows and
    # items ever stop matching, everything is drawn again.
    $trimChat = {
        if ($script:chat.Count -gt 110) {
            $script:chat.RemoveRange(0, 30)
            if (-not $script:forceFull -and $ui.ChatPanel.Children.Count -ge 30) {
                $ui.ChatPanel.Children.RemoveRange(0, 30)
                $moved = New-Object 'System.Collections.Generic.HashSet[int]'
                foreach ($row in $script:dirtyRows) { if ($row -ge 30) { [void]$moved.Add($row - 30) } }
                $script:dirtyRows = $moved
            }
            else { $script:forceFull = $true }
            $script:chatDirty = $true
        }
    }

    $addChat = {
        param($kind, $text, $time, $pictures, $at)
        if (-not "$text".Trim() -and -not $pictures) { return }
        if ($kind -eq 'user' -and $script:queued.Count) {
            # Claude has picked up a waiting message: it leaves the waiting
            # area (the wording can have gained text that was already in
            # Claude's box).
            $arrived = ("$text" -replace '\s+', ' ').Trim()
            for ($q = $script:queued.Count - 1; $q -ge 0; $q--) {
                $was = ($script:queued[$q] -replace '\s+', ' ').Trim()
                if ($arrived -eq $was -or $arrived.EndsWith($was)) { $script:queued.RemoveAt($q) }
            }
            & $renderQueue
        }
        if ($script:chat.Count) {
            $last = $script:chat[$script:chat.Count - 1]
            if ($last.kind -eq $kind -and $last.text -eq $text -and -not $last.early) { return }
        }
        if ($kind -eq 'user') {
            # A message typed in the player is shown at once; the same
            # message arriving from Claude's record must not appear twice.
            $same = ("$text" -replace '\s+', ' ').Trim()
            for ($i = $script:chat.Count - 1; $i -ge [Math]::Max(0, $script:chat.Count - 12); $i--) {
                $old = $script:chat[$i]
                # ".full" is the whole text of a message that is shown shortened.
                $oldText = ("$(if ($old.full) { $old.full } else { $old.text })" -replace '\s+', ' ').Trim()
                if ($old.kind -eq 'user' -and $old.early -and $oldText -ne $same -and $same.EndsWith($oldText)) { $script:chat.RemoveAt($i); $script:forceFull = $true }
            }
            # Only the copy the player itself showed counts, and only once:
            # sending the same words again ("yes", "continue") is a new
            # message and must appear.
            for ($i = $script:chat.Count - 1; $i -ge [Math]::Max(0, $script:chat.Count - 12); $i--) {
                $old = $script:chat[$i]
                $oldText = ("$(if ($old.full) { $old.full } else { $old.text })" -replace '\s+', ' ').Trim()
                if ($old.kind -eq 'user' -and $old.early -and $oldText -eq $same) { $old.early = $false; if ($script:entryMeta) { foreach ($k in @($script:entryMeta.Keys)) { $old[$k] = $script:entryMeta[$k] } }; return }
            }
        }
        $item = @{ kind = $kind; text = "$text"; time = "$time" }
        if ($pictures) { $item.pictures = [int]$pictures }
        # The record line's id and time (header.ps1: bookmarks under a reply, rewind beside a message of yours).
        if ($script:entryMeta) { foreach ($k in @($script:entryMeta.Keys)) { $item[$k] = $script:entryMeta[$k] } }
        # The day of a message of yours, for the day line above it.
        if ($at -is [datetime]) { $item.day = $at.Date }
        # A very long message of yours is shown shortened; the whole text is
        # kept for the comparisons above.
        if ($kind -eq 'user' -and "$text".Length -gt 1500) { $item.full = "$text"; $item.text = "$text".Substring(0, 1500) + '...' }
        [void]$script:chat.Add($item)
        & $trimChat
        if ($kind -eq 'claude' -and -not $script:loadingHistory) {
            # A reply that was still being written out is shown in full at once.
            if ($script:typingItem) { & $touchRow $script:chat.IndexOf($script:typingItem) }
            $script:typingItem = $item; $script:shown = 0
        }
        & $touchRow ($script:chat.Count - 1)
    }

    # A tool call (Bash, Read, Edit...) is one line of the timeline, with the
    # command underneath. Its result is added when it arrives.
    $script:tools = @{}
    $script:runningTool = $null
    $addTool = {
        param($id, $name, $description, $in, $note, $preview)
        $item = @{ kind = 'tool'; text = "$description"; name = "$name"; input = "$in"; output = ''; done = $false; note = "$note"; preview = "$preview" }
        [void]$script:chat.Add($item)
        & $trimChat
        # Old steps are forgotten before the new one is noted, so the new
        # one's result is still matched to it.
        if ($script:tools.Count -gt 300) { $script:tools.Clear() }
        if ("$id") { $script:tools["$id"] = $item; if (-not $script:loadingHistory) { & $confirmEarly $name $in } }
        # Only commands started while the player is watching are timed.
        if (-not $script:loadingHistory -and $name -in 'Bash', 'PowerShell') { $item.started = Get-Date; $script:runningTool = $item }
        & $touchRow ($script:chat.Count - 1)
    }
    # A command step drawn early, from what VS Code's window shows (see "Live
    # words"), is taken away the moment the record brings that step: the
    # record then adds it again in its proper place, after the thinking and
    # words that came before it. Both happen in the same instant, so nothing
    # is seen to move.
    # Several steps started together are confirmed one by one, sometimes half
    # a second apart. So all early rows at the end are set aside, the record's
    # row is added, and the early rows it did not confirm are put back after
    # it ($restoreEarly, right after each look at the record).
    $script:earlyAside = New-Object System.Collections.ArrayList
    $dropEarly = {
        param($forGood)
        while ($script:chat.Count) {
            $last = $script:chat.Count - 1
            $gone = $script:chat[$last]
            if ($gone.kind -ne 'tool' -or -not $gone.early) { break }
            if ($ui.ChatPanel.Children.Count -eq $script:chat.Count) { $ui.ChatPanel.Children.RemoveAt($last) } else { $script:forceFull = $true }
            $script:chat.RemoveAt($last)
            if ($script:dirtyRows) { [void]$script:dirtyRows.Remove($last) }
            if ([object]::ReferenceEquals($script:runningTool, $gone)) { $script:runningTool = $null }
            if (-not $forGood) { $script:earlyAside.Insert(0, $gone) }
            $script:chatDirty = $true
        }
    }
    # The record brought a command step: its early row is no longer needed.
    $confirmEarly = {
        param($name, $in)
        if (-not $script:earlyAside.Count) { return }
        $key = ("$in" -replace '[^\p{L}\p{Nd}]', '').ToLowerInvariant(); if ($key.Length -gt 24) { $key = $key.Substring(0, 24) }
        $found = $null
        foreach ($row in $script:earlyAside) {
            if ($row.name -ne "$name") { continue }
            $have = ("$($row.input)" -replace '[^\p{L}\p{Nd}]', '').ToLowerInvariant()
            if ($key -and $have.StartsWith($key)) { $found = $row; break }
        }
        # (Not found by its command: the oldest early row of that kind.)
        if (-not $found) { foreach ($row in $script:earlyAside) { if ($row.name -eq "$name") { $found = $row; break } } }
        if ($found) { $script:earlyAside.Remove($found) }
    }
    $restoreEarly = {
        if (-not $script:earlyAside.Count) { return }
        foreach ($row in @($script:earlyAside)) { [void]$script:chat.Add($row); & $touchRow ($script:chat.Count - 1) }
        $script:earlyAside.Clear()
    }
    $finishTool = {
        param($id, $out, $failed)
        $item = $script:tools["$id"]
        if (-not $item) { return }
        if (-not $script:loadingHistory) { try { Add-Content -Path (Join-Path $dir 'side_by_side.log') -Value "$(Get-Date -Format HH:mm:ss.fff)  result of $($item.name): the record brought it (already shown early: $([bool]$item.done))" -Encoding ascii } catch { } }
        $item.done = $true
        # A step that failed (or that you refused) gets a red dot, as in VS Code.
        if ($failed) { $item.failed = $true }
        # Only the start of a long result is looked at: its first lines are all that is shown.
        $head = "$out" -replace '</?tool_use_error>', ''
        if ($head.Length -gt 4000) { $head = $head.Substring(0, 4000) }
        $kept = @($head -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -First 5 | ForEach-Object {
                if ($_.Length -gt 160) { $_.Substring(0, 160) + '...' } else { $_ } })
        $item.output = $kept -join "`n"
        # Cut short: "Show the whole step" (parity.ps1) reads the rest from the record by this id.
        $item.toolId = "$id"
        $item.cut = ("$out".Length -gt 4000) -or (@($head -split "`r?`n" | Where-Object { $_.Trim() }).Count -gt 5)
        $at = $script:chat.IndexOf($item)
        if ($at -ge 0) { & $touchRow $at }
    }

    # Colours measured from Claude's panel in VS Code (dark theme). They are
    # made once and shared: turning a colour's name into a colour for every
    # piece of every row was a good part of the drawing time.
    $brushOf = { param($hex) $made = [System.Windows.Media.BrushConverter]::new().ConvertFromString($hex); $made.Freeze(); $made }
    $look = @{
        # Measured from Claude's panel in VS Code (theme "Visual Studio Dark",
        # panel in the side bar, background #252526) on 2026-10-12. The greys
        # are see-through there, so they depend on that background.
        # note and codeLabel were #777777 / #5B5B5B (VS Code's): too faint to read
        # (3.4:1 and 2.5:1); now the readable grey the browser player uses
        # (#8C8C8D: 4.6:1), with its own light / contrast values (features.ps1).
        text = '#FFCCCCCC'; link = '#FF3794FF'; thought = '#FF828282'; note = '#FF8C8C8D'; time = '#FF9A9A9A'
        line = '#FF474747'; dotDone = '#FF74C991'; dotGrey = '#FF9A9A9A'; dotFailed = '#FFC74E39'
        box = '#FF3C3C3C'; boxEdge = '#FF595959'; userEdge = '#FF454545'; dayText = '#FF797979'; codeBox = '#FF1E1E1E'; codeLabel = '#FF8C8C8D'
        clear = '#00000000'; select = '#FF3A6EA5'; heading = '#FFCCCCCC'; sand = '#FFD7BA7D'; codePatch = '#FF3B3B3C'
        darkBox = '#FF1A1A1B'; outStrip = '#FF161616'; codeText = '#FFD4D4D4'; removed = '#FF6F1313'; added = '#FF4B5A2A'; marker = '#FF9E9E9E'
    }
    foreach ($name in @($look.Keys)) { $look[$name] = & $brushOf $look[$name] }
    $codeFont = [System.Windows.Media.FontFamily]::new('Consolas')
    $textFont = [System.Windows.Media.FontFamily]::new('Segoe UI')
    $noEdge = [System.Windows.Thickness]::new(0)
    $oneEdge = [System.Windows.Thickness]::new(1)
    $thick = { param($l, $t, $r, $b) [System.Windows.Thickness]::new($l, $t, $r, $b) }
    # The fade at the bottom of a piece of text that is cut short.
    $fadeOf = {
        param($solidUntil, $endAlpha)
        $fade = [System.Windows.Media.LinearGradientBrush]::new()
        $fade.StartPoint = [System.Windows.Point]::new(0, 0); $fade.EndPoint = [System.Windows.Point]::new(0, 1)
        [void]$fade.GradientStops.Add([System.Windows.Media.GradientStop]::new([System.Windows.Media.Colors]::Black, $solidUntil))
        [void]$fade.GradientStops.Add([System.Windows.Media.GradientStop]::new([System.Windows.Media.Color]::FromArgb($endAlpha, 0, 0, 0), 1))
        $fade.Freeze()
        $fade
    }
    $fadeMessage = & $fadeOf 0.45 40
    $fadePreview = & $fadeOf 0.78 50
    # A command box's IN and OUT are cut at 60 px, solid to 50 px, then gone
    # (Claude's .toolBodyRowContent mask).
    $fadeOutput = & $fadeOf 0.833 0
    $fadeCommand = $fadeOutput

    # A link in Claude's words: a web address opens in the browser, a file
    # opens in VS Code at its line, as it does in Claude's panel.
    $launch = { param($file, $arguments) if ($arguments) { Start-Process -FilePath $file -ArgumentList $arguments -WindowStyle Hidden } else { Start-Process -FilePath $file } }
    $openLink = {
        param($source, $e)
        try {
            $address = "$($source.Tag)".Trim()
            if (-not $address) { return }
            if ($address -match '^(https?|mailto):') { & $launch $address $null; return }
            # "src/app.dart#L42" or "src/app.dart:42": the file and the line.
            $lineNumber = 0
            if ($address -match '^(.*?)#L(\d+)') { $address = $Matches[1]; $lineNumber = [int]$Matches[2] }
            elseif ($address -match '^(.*?):(\d+)(:\d+)?$' -and $Matches[1].Length -gt 2) { $address = $Matches[1]; $lineNumber = [int]$Matches[2] }
            $address = [System.Uri]::UnescapeDataString(($address -replace '^file:///?', '')) -replace '/', '\'
            if (-not [System.IO.Path]::IsPathRooted($address) -and $script:projectPath) { $address = Join-Path ("$script:projectPath" -replace '/', '\') $address }
            if (-not (Test-Path -LiteralPath $address)) { & $say "That file was not found: $address"; return }
            $code = Get-Command code.cmd -ErrorAction SilentlyContinue
            if (-not $code -or (Test-Path -LiteralPath $address -PathType Container)) { & $launch 'explorer.exe' "`"$address`""; return }
            $target = if ($lineNumber) { "`"${address}:$lineNumber`"" } else { "`"$address`"" }
            & $launch $code.Source "-g $target"
        }
        catch { try { Add-Content -Path $errorLog -Value "$(Get-Date -Format s)  opening a link: $($_.Exception.Message)" } catch { } }
    }
    $addLink = {
        param($target, $text, $address, $bold, $heading)
        $link = [System.Windows.Documents.Hyperlink]::new([System.Windows.Documents.Run]::new("$text"))
        $link.Foreground = $look.link; $link.TextDecorations = $null; $link.Cursor = [System.Windows.Input.Cursors]::Hand
        $link.Tag = "$address"; $link.ToolTip = "$address"
        if ($bold -or $heading) { $link.FontWeight = 'Bold' }
        if ($heading) { $link.FontSize = $(if ($heading -is [int]) { @(0, 26, 19.5, 15.2, 13, 10.8, 8.7)[[Math]::Min(6, $heading)] } else { 19 }) }
        $link.Add_Click($openLink)
        [void]$target.Inlines.Add($link)
    }

    $newRun = {
        param($text, $bold, $italic, $heading)
        $run = [System.Windows.Documents.Run]::new("$text")
        if ($bold -or $heading) { $run.FontWeight = 'Bold' }
        if ($italic) { $run.FontStyle = 'Italic' }
        if ($heading) { $run.FontSize = $(if ($heading -is [int]) { @(0, 26, 19.5, 15.2, 13, 10.8, 8.7)[[Math]::Min(6, $heading)] } else { 19 }); $run.Foreground = $look.heading }
        $run
    }

    # Puts one line of text into a paragraph, with bold, italic and crossed-out
    # words, code words, links and web addresses. Bold may hold code words and
    # links inside it.
    $inlineRx = New-Object regex ('(?<code>`[^`\n]+`)' +
        '|(?<link>\[(?<lt>[^\]\n]+)\]\((?<lu>[^)\s]+)\))' +
        '|(?<bold>\*\*(?=\S)(?<bt>.+?)(?<=\S)\*\*(?!\*))' +
        '|(?<ital>(?<![\*\w])\*(?=[^\s*])(?<it>[^*\n]+?)(?<=[^\s*])\*(?![\*\w]))' +
        '|(?<strike>~~(?=\S)(?<st>[^~\n]+?)(?<=\S)~~)' +
        '|(?<url>https?://[^\s<>"`]+)'), 'Compiled'
    $inlineInto = {
        param($target, $line, $heading, $bold, $italic)
        $line = "$line"; $at = 0
        foreach ($m in $inlineRx.Matches($line)) {
            if ($m.Index -gt $at) { [void]$target.Inlines.Add((& $newRun $line.Substring($at, $m.Index - $at) $bold $italic $heading)) }
            $at = $m.Index + $m.Length
            if ($m.Groups['code'].Success) {
                # A code word: sand-coloured letters on a lighter patch, as in VS Code.
                $run = [System.Windows.Documents.Run]::new([string][char]0x00A0 + $m.Value.Substring(1, $m.Length - 2) + [string][char]0x00A0)
                $run.FontFamily = $codeFont; $run.FontSize = 12; $run.Foreground = $look.sand; $run.Background = $look.codePatch
                if ($bold -or $heading) { $run.FontWeight = 'Bold' }
                [void]$target.Inlines.Add($run)
            }
            elseif ($m.Groups['link'].Success) { & $addLink $target ($m.Groups['lt'].Value -replace '`', '') $m.Groups['lu'].Value $bold $heading }
            elseif ($m.Groups['bold'].Success) { & $inlineInto $target $m.Groups['bt'].Value $heading $true $italic }
            elseif ($m.Groups['ital'].Success) { & $inlineInto $target $m.Groups['it'].Value $heading $bold $true }
            elseif ($m.Groups['strike'].Success) {
                $run = & $newRun $m.Groups['st'].Value $bold $italic $heading
                $run.TextDecorations = [System.Windows.TextDecorations]::Strikethrough
                [void]$target.Inlines.Add($run)
            }
            else {
                # A web address: a full stop or bracket right after it is not part of it.
                $address = $m.Value; $after = ''
                while ($address.Length -gt 9 -and '.,;:!?)]}''"'.IndexOf($address[$address.Length - 1]) -ge 0) { $after = $address[$address.Length - 1] + $after; $address = $address.Substring(0, $address.Length - 1) }
                & $addLink $target $address $address $bold $heading
                if ($after) { [void]$target.Inlines.Add((& $newRun $after $bold $italic $heading)) }
            }
        }
        if ($at -lt $line.Length) { [void]$target.Inlines.Add((& $newRun $line.Substring($at) $bold $italic $heading)) }
    }

    # Plain text that can be selected and copied: a read-only box made to
    # look like ordinary text.
    $plainPad = [System.Windows.Thickness]::new(-2, 0, -2, 0)
    $richPad = [System.Windows.Thickness]::new(-5, 0, -5, 0)
    $plainBox = {
        $box = [System.Windows.Controls.TextBox]::new()
        $box.IsReadOnly = $true; $box.IsTabStop = $false; $box.AcceptsReturn = $true; $box.IsUndoEnabled = $false
        $box.BorderThickness = $noEdge; $box.Background = $look.clear
        $box.Padding = $plainPad
        $box.SelectionBrush = $look.select; $box.FocusVisualStyle = $null
        $box.HorizontalScrollBarVisibility = 'Hidden'; $box.VerticalScrollBarVisibility = 'Disabled'
        $box
    }
    $lineHeight = {
        param($element, $height)
        [System.Windows.Controls.TextBlock]::SetLineHeight($element, $height)
        [System.Windows.Controls.TextBlock]::SetLineStackingStrategy($element, 'BlockLineHeight')
    }

    # Formatted text (bold, code words, links) that can be selected and
    # copied. Its one paragraph is $box.Document.Blocks.FirstBlock.
    $richLine = {
        param($bottom)
        $para = [System.Windows.Documents.Paragraph]::new()
        $para.Margin = $noEdge; $para.LineHeight = 20; $para.LineStackingStrategy = 'BlockLineHeight'
        $document = [System.Windows.Documents.FlowDocument]::new($para)
        $document.PagePadding = $noEdge
        $box = [System.Windows.Controls.RichTextBox]::new($document)
        $box.IsReadOnly = $true; $box.IsTabStop = $false; $box.IsUndoEnabled = $false
        $box.BorderThickness = $noEdge; $box.Background = $look.clear
        $box.Padding = $richPad
        $box.Foreground = $look.text; $box.FontSize = 13; $box.FontFamily = $textFont
        $box.SelectionBrush = $look.select; $box.FocusVisualStyle = $null
        if ($bottom) { $box.Margin = [System.Windows.Thickness]::new(0, 0, 0, $bottom) }
        $box
    }

    # Draws one reply of Claude's as a single piece of selectable text, the
    # way VS Code does: headings, paragraphs, bullet and numbered lists with
    # their indent, real tables, quotes, rules and code blocks. Because it is
    # one piece, a selection can run across paragraphs, lists and tables.
    # $panel is a StackPanel; it holds the one text box for the reply.
    # $script:mdHadTable says afterwards whether the reply has a table (a
    # table is fitted to the window's width, so it is drawn again on a resize).
    $ruleRx = New-Object regex '^\s*([-*_])(\s*\1){2,}\s*$', 'Compiled'
    $listRx = New-Object regex '^(\s*)([-*+]|\d+[.)])\s+(.*)$', 'Compiled'
    $blockStartRx = New-Object regex '^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|\||```|>)', 'Compiled'
    $fillMarkdown = {
        param($panel, $text)
        $gap = 13
        $script:mdHadTable = $false
        $document = [System.Windows.Documents.FlowDocument]::new()
        $document.PagePadding = $noEdge
        $newParagraph = {
            param($bottom)
            $p = [System.Windows.Documents.Paragraph]::new()
            $p.Margin = [System.Windows.Thickness]::new(0, 0, 0, $bottom)
            $p.LineHeight = 20; $p.LineStackingStrategy = 'BlockLineHeight'
            $p
        }

        $lines = @("$text" -split "`r?`n")
        $i = 0
        while ($i -lt $lines.Count) {
            $line = $lines[$i]
            if (-not $line.Trim()) { $i++; continue }

            # Code block: a dark box.
            if ($line.TrimStart().StartsWith('```')) {
                $code = @(); $i++
                while ($i -lt $lines.Count -and -not $lines[$i].TrimStart().StartsWith('```')) { $code += $lines[$i]; $i++ }
                $i++
                $p = & $newParagraph $gap
                $p.FontFamily = $codeFont; $p.FontSize = 12; $p.LineHeight = 19
                $p.Background = $look.darkBox; $p.Padding = [System.Windows.Thickness]::new(8)
                for ($c = 0; $c -lt $code.Count; $c++) {
                    if ($c -gt 0) { [void]$p.Inlines.Add([System.Windows.Documents.LineBreak]::new()) }
                    [void]$p.Inlines.Add([System.Windows.Documents.Run]::new($code[$c]))
                }
                [void]$document.Blocks.Add($p)
                continue
            }

            # Heading
            if ($line -match '^\s*(#{1,6})\s+(.*)$') {
                $level = $Matches[1].Length; $words = $Matches[2]
                $p = & $newParagraph 9
                $p.LineHeight = @(0, 35, 26, 21, 18, 15, 13)[$level]
                $p.Margin = [System.Windows.Thickness]::new(0, 6, 0, 9)
                & $inlineInto $p $words $level $false $false
                [void]$document.Blocks.Add($p)
                $i++; continue
            }

            # A rule (---): a thin line across.
            if ($ruleRx.IsMatch($line)) {
                $p = & $newParagraph $gap
                $p.LineHeight = 1; $p.FontSize = 1; $p.BorderBrush = $look.line; $p.BorderThickness = [System.Windows.Thickness]::new(0, 1, 0, 0)
                $p.Margin = [System.Windows.Thickness]::new(0, 4, 0, $gap)
                [void]$document.Blocks.Add($p)
                $i++; continue
            }

            # Table with borders; each column is as wide as its longest text.
            if ($line.Trim().StartsWith('|')) {
                $rows = @()
                while ($i -lt $lines.Count -and $lines[$i].Trim().StartsWith('|')) {
                    $raw = $lines[$i].Trim()
                    if ($raw -notmatch '^\|?[\s:|-]*-{2,}[\s:|-]*$') {
                        $rows += , @($raw.Trim('|') -split '\|' | ForEach-Object { $_.Trim() })
                    }
                    $i++
                }
                if (-not $rows.Count) { continue }
                $script:mdHadTable = $true
                $columns = ($rows | ForEach-Object { $_.Count } | Measure-Object -Maximum).Maximum
                $table = [System.Windows.Documents.Table]::new()
                $table.CellSpacing = 0; $table.Margin = [System.Windows.Thickness]::new(0, 0, 0, 9)
                $table.BorderBrush = $look.line; $table.BorderThickness = [System.Windows.Thickness]::new(1, 1, 0, 0)
                $room = [Math]::Max(160, $ui.ClaudeScroll.ActualWidth - 64)
                $widths = @()
                for ($c = 0; $c -lt $columns; $c++) {
                    $longest = ($rows | ForEach-Object { if ($c -lt $_.Count) { ($_[$c] -replace '\*\*|`', '').Length } else { 0 } } | Measure-Object -Maximum).Maximum
                    $widths += [Math]::Min(240, [Math]::Max(30, $longest * 6.9 + 14))
                }
                # Too wide for the player: shrink the columns to fit, and the text wraps.
                $total = ($widths | Measure-Object -Sum).Sum
                if ($total -gt $room) { $widths = @($widths | ForEach-Object { $_ * $room / $total }) }
                foreach ($width in $widths) {
                    $column = [System.Windows.Documents.TableColumn]::new()
                    $column.Width = [System.Windows.GridLength]::new($width)
                    [void]$table.Columns.Add($column)
                }
                $group = [System.Windows.Documents.TableRowGroup]::new()
                $cellEdge = [System.Windows.Thickness]::new(0, 0, 1, 1); $cellPad = [System.Windows.Thickness]::new(4, 2, 4, 3)
                for ($r = 0; $r -lt $rows.Count; $r++) {
                    $tableRow = [System.Windows.Documents.TableRow]::new()
                    for ($c = 0; $c -lt $columns; $c++) {
                        $p = & $newParagraph 0
                        if ($r -eq 0) { $p.FontWeight = 'Bold'; $p.TextAlignment = 'Center' }
                        $content = if ($c -lt $rows[$r].Count) { $rows[$r][$c] } else { '' }
                        & $inlineInto $p $content $false $false $false
                        $cell = [System.Windows.Documents.TableCell]::new($p)
                        $cell.BorderBrush = $look.line; $cell.BorderThickness = $cellEdge
                        $cell.Padding = $cellPad
                        [void]$tableRow.Cells.Add($cell)
                    }
                    [void]$group.Rows.Add($tableRow)
                }
                [void]$table.RowGroups.Add($group)
                # The table is only as wide as its columns, not the whole reply.
                $section = [System.Windows.Documents.Section]::new()
                $section.Margin = [System.Windows.Thickness]::new(0, 0, [Math]::Max(0, $room - ($widths | Measure-Object -Sum).Sum - 2), 0)
                [void]$section.Blocks.Add($table)
                [void]$document.Blocks.Add($section)
                continue
            }

            # A quote (> words): grey, with a line down its left side.
            if ($line -match '^\s*>\s?(.*)$') {
                $words = $Matches[1]; $i++
                while ($i -lt $lines.Count -and $lines[$i] -match '^\s*>\s?(.*)$') { $words += ' ' + $Matches[1]; $i++ }
                $p = & $newParagraph $gap
                $p.Foreground = $look.time; $p.BorderBrush = $look.boxEdge; $p.BorderThickness = [System.Windows.Thickness]::new(2, 0, 0, 0)
                $p.Padding = [System.Windows.Thickness]::new(9, 0, 0, 0)
                & $inlineInto $p $words $false $false $false
                [void]$document.Blocks.Add($p)
                continue
            }

            # Bullet or numbered list, with lists inside lists.
            $listed = $listRx.Match($line)
            if ($listed.Success) {
                $open = New-Object System.Collections.ArrayList     # one list per indent level
                $top = $null
                while ($i -lt $lines.Count) {
                    $listed = $listRx.Match($lines[$i])
                    if (-not $listed.Success -or $ruleRx.IsMatch($lines[$i])) { break }
                    $level = [int][Math]::Floor($listed.Groups[1].Length / 2)
                    $words = $listed.Groups[3].Value; $mark = $listed.Groups[2].Value
                    $numbered = $mark -match '^\d'
                    # "- [ ] to do" and "- [x] done": a box in front of the words.
                    if ($words -match '^\[( |x|X)\]\s+(.*)$') { $words = $(if ($Matches[1] -eq ' ') { [string][char]0x2610 } else { [string][char]0x2611 }) + ' ' + $Matches[2] }
                    $i++
                    while ($i -lt $lines.Count -and $lines[$i].Trim() -and $lines[$i] -match '^\s{2,}\S' -and -not $listRx.IsMatch($lines[$i]) -and -not $lines[$i].TrimStart().StartsWith('```')) {
                        $words += ' ' + $lines[$i].Trim(); $i++
                    }
                    $level = [Math]::Min($level, $open.Count)
                    while ($open.Count -gt $level + 1) { $open.RemoveAt($open.Count - 1) }
                    if ($open.Count -le $level) {
                        $list = [System.Windows.Documents.List]::new()
                        $list.MarkerStyle = if ($numbered) { 'Decimal' } elseif ($level -eq 0) { 'Disc' } else { 'Circle' }
                        $list.Padding = [System.Windows.Thickness]::new(25.6, 0, 0, 0); $list.MarkerOffset = 8
                        $list.Margin = $noEdge
                        # A list that starts at 5 keeps counting from 5.
                        if ($numbered) { $startAt = 0; if ([int]::TryParse(($mark -replace '\D', ''), [ref]$startAt) -and $startAt -gt 1) { $list.StartIndex = $startAt } }
                        if ($open.Count -eq 0) { $top = $list }
                        else {
                            $parentList = $open[$open.Count - 1]
                            $parentItem = $parentList.ListItems.LastListItem
                            if ($parentItem) { [void]$parentItem.Blocks.Add($list) }
                        }
                        [void]$open.Add($list)
                    }
                    $p = & $newParagraph 0
                    & $inlineInto $p $words $false $false $false
                    [void]$open[$level].ListItems.Add([System.Windows.Documents.ListItem]::new($p))
                }
                if ($top) { $top.Margin = [System.Windows.Thickness]::new(0, 0, 0, $gap); [void]$document.Blocks.Add($top) }
                continue
            }

            # Paragraph: lines up to the next empty line or other block.
            $words = $line.Trim(); $i++
            while ($i -lt $lines.Count -and $lines[$i].Trim() -and -not $blockStartRx.IsMatch($lines[$i]) -and -not $ruleRx.IsMatch($lines[$i])) {
                $words += ' ' + $lines[$i].Trim(); $i++
            }
            $p = & $newParagraph $gap
            & $inlineInto $p $words $false $false $false
            [void]$document.Blocks.Add($p)
        }
        # No extra space under the last block.
        $lastBlock = $document.Blocks.LastBlock
        if ($lastBlock) { $lastBlock.Margin = [System.Windows.Thickness]::new($lastBlock.Margin.Left, $lastBlock.Margin.Top, $lastBlock.Margin.Right, 0) }
        if ($panel.Children.Count -eq 0) {
            $holder = [System.Windows.Controls.RichTextBox]::new($document)
            $holder.IsReadOnly = $true; $holder.IsTabStop = $false; $holder.IsUndoEnabled = $false
            # Links inside can be clicked.
            $holder.IsDocumentEnabled = $true
            $holder.BorderThickness = $noEdge; $holder.Background = $look.clear
            $holder.Padding = $richPad
            $holder.Foreground = $look.text; $holder.FontSize = 13; $holder.FontFamily = $textFont
            $holder.SelectionBrush = $look.select; $holder.FocusVisualStyle = $null
            [void]$panel.Children.Add($holder)
        }
        else { $panel.Children[0].Document = $document }
    }

    # One line of the timeline: a dot on a vertical line at the left, and the
    # content beside it, as in Claude's panel. The grey line runs from the
    # first dot of a run of lines to its last dot; $fixLine sets that.
    # Placed as Claude's .timelineMessage: dot at 9 px, line at 12 px, text at
    # 30 px from the left edge of your message's box.
    $railWidth = [System.Windows.GridLength]::new(30)
    $dotPlain = [System.Windows.Thickness]::new(9, 16, 0, 0)
    $dotTimed = [System.Windows.Thickness]::new(9, 22, 0, 0)
    $timelineRow = {
        param($content, $dotColor, $timed)
        $row = [System.Windows.Controls.Grid]::new()
        $c0 = [System.Windows.Controls.ColumnDefinition]::new(); $c0.Width = $railWidth
        [void]$row.ColumnDefinitions.Add($c0); [void]$row.ColumnDefinitions.Add([System.Windows.Controls.ColumnDefinition]::new())
        $line = [System.Windows.Shapes.Rectangle]::new()
        $line.Width = 1; $line.Fill = $look.line; $line.HorizontalAlignment = 'Left'
        [void]$row.Children.Add($line)
        $dot = [System.Windows.Shapes.Ellipse]::new()
        $dot.Width = 7; $dot.Height = 7; $dot.Fill = $dotColor
        $dot.HorizontalAlignment = 'Left'; $dot.VerticalAlignment = 'Top'
        # Beside words with a time above them, the dot sits lower.
        $dot.Margin = if ($timed) { $dotTimed } else { $dotPlain }
        [void]$row.Children.Add($dot)
        [System.Windows.Controls.Grid]::SetColumn($content, 1)
        [void]$row.Children.Add($content)
        $row
    }
    $onTimeline = { param($i) $i -ge 0 -and $i -lt $script:chat.Count -and $script:chat[$i].kind -in 'thought', 'tool', 'claude' }
    # Sets the grey line of row $index: it starts at the first dot of a run
    # and stops at the last one. While "Thinking..." shows under the
    # timeline, the last line carries on down to its dot. Only the line is
    # touched; nothing is drawn again.
    $fixLine = {
        param($index)
        if ($index -lt 0 -or $index -ge $script:chat.Count -or $index -ge $ui.ChatPanel.Children.Count) { return }
        $row = $ui.ChatPanel.Children[$index]
        if (-not ($row -is [System.Windows.Controls.Grid]) -or $row.Children.Count -lt 2) { return }
        $line = $row.Children[0]
        if (-not ($line -is [System.Windows.Shapes.Rectangle])) { return }
        $item = $script:chat[$index]
        $first = -not (& $onTimeline ($index - 1))
        $last = -not (& $onTimeline ($index + 1))
        $timed = ($item.kind -eq 'claude' -and $item.time)
        $line.Margin = [System.Windows.Thickness]::new(12, $(if (-not $first) { 0 } elseif ($timed) { 26 } else { 20 }), 0, 0)
        $toThinking = ($index -eq $script:chat.Count - 1 -and $ui.ThinkRow.Visibility -eq 'Visible')
        if ($last -and -not $toThinking) {
            $line.VerticalAlignment = 'Top'; $line.Height = $(if ($first) { 0 } elseif ($timed) { 24 } else { 18 })
        }
        else { $line.VerticalAlignment = 'Stretch'; $line.Height = [double]::NaN }
    }
    $joinLine = { & $fixLine ($script:chat.Count - 1) }

    $timeMargin = [System.Windows.Thickness]::new(0, 0, 1, 5)
    $timeLabel = {
        param($text)
        $time = [System.Windows.Controls.TextBlock]::new()
        $time.Text = $text; $time.Foreground = $look.time; $time.FontSize = 11
        $time.HorizontalAlignment = 'Right'; $time.Margin = $timeMargin
        $time
    }

    # A long message of yours shows its first lines and fades out; a click
    # shows all of it. (Only that message changes; nothing else is drawn again.)
    $openLong = {
        param($source, $e)
        $held = $source.Tag
        if (-not $held -or $held.item.open) { return }
        $e.Handled = $true
        $held.item.open = $true
        $held.block.MaxHeight = [double]::PositiveInfinity; $held.block.OpacityMask = $null
        $source.Cursor = [System.Windows.Input.Cursors]::Arrow
    }

    # The day line above a message of yours sent on another day than the one
    # before it (Claude's .divider: "Wed, Dec 3", the year when it is not this
    # year, #797979 at 0.9em, padding 8 0, a 14 x 7 wave each side, gap 10).
    # The first message shows it only when it is not from today.
    $waveData = [System.Text.StringBuilder]::new('M0,3.5 Q3.5,0 7,3.5')
    for ($waveX = 14; $waveX -le 2800; $waveX += 7) { [void]$waveData.Append(" T$waveX,3.5") }
    $waveShape = [System.Windows.Media.Geometry]::Parse($waveData.ToString()); $waveShape.Freeze()
    $dayLineFor = {
        param($index)
        $item = $script:chat[$index]
        if (-not ($item.day -is [datetime])) { return $null }
        $before = $null
        for ($i = $index - 1; $i -ge 0; $i--) { if ($script:chat[$i].day -is [datetime]) { $before = $script:chat[$i].day; break } }
        if ($before) { if ($before -eq $item.day) { return $null } }
        elseif ($item.day -eq [datetime]::Today) { return $null }
        $format = if ($item.day.Year -eq [datetime]::Today.Year) { 'ddd, MMM d' } else { 'ddd, MMM d, yyyy' }
        $line = [System.Windows.Controls.Grid]::new()
        $line.Margin = [System.Windows.Thickness]::new(0, 8, 0, 8)
        foreach ($w in '*', 'Auto', '*') { $col = [System.Windows.Controls.ColumnDefinition]::new(); $col.Width = [System.Windows.GridLengthConverter]::new().ConvertFromString($w); [void]$line.ColumnDefinitions.Add($col) }
        foreach ($side in 0, 2) {
            # (A canvas asks for no width, so the long wave is only cut to its column.)
            $wave = [System.Windows.Shapes.Path]::new()
            $wave.Data = $waveShape; $wave.Stroke = $look.dayText; $wave.StrokeThickness = 1
            $holder = [System.Windows.Controls.Canvas]::new()
            $holder.Height = 7; $holder.MinWidth = 32; $holder.ClipToBounds = $true; $holder.VerticalAlignment = 'Center'
            [void]$holder.Children.Add($wave)
            [System.Windows.Controls.Grid]::SetColumn($holder, $side)
            [void]$line.Children.Add($holder)
        }
        $label = [System.Windows.Controls.TextBlock]::new()
        $label.Text = $item.day.ToString($format, [System.Globalization.CultureInfo]::InvariantCulture)
        $label.Foreground = $look.dayText; $label.FontSize = 11.7; $label.Margin = [System.Windows.Thickness]::new(10, 0, 10, 0)
        [System.Windows.Controls.Grid]::SetColumn($label, 1)
        [void]$line.Children.Add($label)
        $line
    }
    $corner4 = [System.Windows.CornerRadius]::new(4); $corner5 = [System.Windows.CornerRadius]::new(5); $corner6 = [System.Windows.CornerRadius]::new(6)
    $boxAbove = [System.Windows.Thickness]::new(0, 9, 0, 0)
    $rowMargin = [System.Windows.Thickness]::new(0, 10, 0, 10)
    $labelWidth = [System.Windows.GridLength]::new(33)
    # Builds the row for one item of the conversation and leaves it in
    # $script:builtRow.
    $buildRow = {
        param($index)
        $item = $script:chat[$index]
        if ($item.kind -eq 'user') {
            # Your message: the time at the right, then a box that hugs the
            # words, left aligned (Claude's .userMessage: inline-block, 1 px
            # #454545, radius 6, padding 4 6, at most the full width).
            $stack = [System.Windows.Controls.StackPanel]::new()
            $stack.Margin = [System.Windows.Thickness]::new(0, 12, 0, 10)
            $dayLine = & $dayLineFor $index
            if ($dayLine) { [void]$stack.Children.Add($dayLine) }
            if ($item.time) { [void]$stack.Children.Add((& $timeLabel $item.time)) }
            $box = [System.Windows.Controls.Border]::new()
            $box.Background = $look.box; $box.BorderBrush = $look.userEdge; $box.BorderThickness = $oneEdge
            $box.CornerRadius = $corner6; $box.HorizontalAlignment = 'Left'
            $box.Padding = [System.Windows.Thickness]::new(6, 4, 6, 4)
            $inside = [System.Windows.Controls.StackPanel]::new()
            if ($item.pictures) {
                # A picture pasted with the message (the picture itself is shown in VS Code).
                $picture = [System.Windows.Controls.TextBlock]::new()
                $picture.Text = if ($item.pictures -eq 1) { '[Picture]' } else { "[$($item.pictures) pictures]" }
                $picture.Foreground = $look.time; $picture.FontSize = 12
                $picture.Margin = [System.Windows.Thickness]::new(0, 1, 0, $(if ($item.text) { 2 } else { 1 }))
                [void]$inside.Children.Add($picture)
            }
            if ($item.text) {
                $block = & $plainBox
                $block.TextWrapping = 'Wrap'; $block.Text = $item.text; $block.Foreground = $look.text; $block.FontSize = 13
                [System.Windows.Controls.TextBlock]::SetLineHeight($block, 19)
                [System.Windows.Controls.TextBlock]::SetLineStackingStrategy($block, 'BlockLineHeight')
                $long = $item.text.Length -gt 160 -or @($item.text -split "`n").Count -gt 3
                if ($long -and -not $item.open) {
                    $block.MaxHeight = 57; $block.OpacityMask = $fadeMessage
                    $box.Cursor = [System.Windows.Input.Cursors]::Hand; $box.Tag = @{ item = $item; block = $block }
                    $box.Add_PreviewMouseLeftButtonDown($openLong)
                }
                [void]$inside.Children.Add($block)
            }
            $box.Child = $inside
            [void]$stack.Children.Add($box)
            $script:builtRow = $stack
            return
        }
        if ($item.kind -eq 'interrupted') {
            $block = [System.Windows.Controls.TextBlock]::new()
            $block.Text = Tr $(if ($item.text -eq 'Tool interrupted') { 'Tool interrupted' } else { 'Interrupted' }); $block.FontStyle = 'Italic'; $block.Foreground = $look.time; $block.FontSize = 13
            $block.Margin = [System.Windows.Thickness]::new(0, 10, 0, 6)
            $script:builtRow = $block
            return
        }
        if ($item.kind -eq 'thought') {
            $block = [System.Windows.Controls.TextBlock]::new()
            $block.Text = $item.text; $block.Foreground = $look.thought; $block.FontSize = 13; $block.TextWrapping = 'Wrap'
            $block.Margin = $rowMargin
            $script:builtRow = & $timelineRow $block $look.dotGrey $false
            return
        }
        if ($item.kind -eq 'tool') {
            $stack = [System.Windows.Controls.StackPanel]::new()
            $stack.Margin = $rowMargin
            $head = & $richLine 0
            $para = $head.Document.Blocks.FirstBlock
            $para.LineHeight = 19
            # Friendly words and an impact sign (plain.ps1), unless the expert view is on.
            $plainL = $null; if ($plainLabel) { try { $plainL = & $plainLabel $item } catch { } }
            if ($plainL -and $plainL.icon) { $sign = [System.Windows.Documents.Run]::new($plainL.icon + ' '); $sign.FontFamily = 'Segoe UI Emoji'; $sign.FontSize = 11; $sign.Foreground = $look.time; [void]$para.Inlines.Add($sign); $head.ToolTip = $plainL.tip }
            $name = [System.Windows.Documents.Run]::new($(if ($plainL) { $plainL.text } else { $item.name }))
            $name.FontWeight = 'Bold'; $name.Foreground = $look.text
            [void]$para.Inlines.Add($name)
            $isFile = $item.name -in 'Read', 'Edit', 'Write'
            if ($isFile -and $item.input) {
                # Read / Edit / Write: the file location in blue, as a link.
                $path = [System.Windows.Documents.Run]::new('  ' + $item.input)
                $path.Foreground = $look.link; $path.FontFamily = $codeFont; $path.FontSize = 12
                [void]$para.Inlines.Add($path)
            }
            elseif ($item.text -and -not $plainL) {
                $what = [System.Windows.Documents.Run]::new('  ' + $item.text)
                $what.Foreground = $look.time
                [void]$para.Inlines.Add($what)
            }
            [void]$stack.Children.Add($head)
            if ($isFile -and $item.note) {
                # A text box, so a selection can pass through it.
                $note = & $plainBox
                $note.Text = $item.note; $note.Foreground = $look.note; $note.FontSize = 11.5; $note.Margin = [System.Windows.Thickness]::new(0, 4, 0, 0)
                [void]$stack.Children.Add($note)
            }
            if ($item.oldLines -or $item.newLines) {
                $box = [System.Windows.Controls.Border]::new()
                $box.BorderBrush = $look.line; $box.BorderThickness = $oneEdge
                $box.CornerRadius = $corner4
                $box.Margin = $boxAbove; $box.ClipToBounds = $true; $box.MaxHeight = 150
                $sides = [System.Windows.Controls.Grid]::new()
                # Side by side only when wider than 900 px, as Claude's panel;
                # narrower, one column: the removed lines above the new ones.
                $wide = $ui.ClaudeBox.ActualWidth -gt 900
                if ($wide) {
                    [void]$sides.ColumnDefinitions.Add([System.Windows.Controls.ColumnDefinition]::new())
                    [void]$sides.ColumnDefinitions.Add([System.Windows.Controls.ColumnDefinition]::new())
                }
                else {
                    foreach ($n in 1, 2) { $rowDef = [System.Windows.Controls.RowDefinition]::new(); $rowDef.Height = [System.Windows.GridLength]::Auto; [void]$sides.RowDefinitions.Add($rowDef) }
                }
                $column = 0
                $oldShown = if ($wide) { $item.oldLines } else { @(@($item.oldLines) | Where-Object { @($item.newLines) -cnotcontains $_ }) }
                foreach ($side in @(@($oldShown, $item.newLines, $look.removed), @($item.newLines, $item.oldLines, $look.added))) {
                    if (-not $wide -and -not @($side[0]).Count) { $column++; continue }
                    # One text box holds all the lines of a side, with the
                    # coloured strips drawn behind it. Lines are 16 high and
                    # do not wrap, so each strip sits exactly behind its line.
                    $sideGrid = [System.Windows.Controls.Grid]::new()
                    $strips = [System.Windows.Controls.StackPanel]::new()
                    foreach ($codeLine in @($side[0])) {
                        # A line that is the same on both sides is not coloured.
                        $lineRow = [System.Windows.Controls.Border]::new()
                        $lineRow.Height = 16
                        if (@($side[1]) -cnotcontains $codeLine) {
                            $lineRow.Background = $side[2]
                            $markerBox = [System.Windows.Shapes.Rectangle]::new()
                            $markerBox.Width = 4.5; $markerBox.Height = 4.5; $markerBox.Stroke = $look.marker; $markerBox.StrokeThickness = 1
                            $markerBox.HorizontalAlignment = 'Left'; $markerBox.VerticalAlignment = 'Top'; $markerBox.Margin = [System.Windows.Thickness]::new(9, 6, 0, 0)
                            $lineRow.Child = $markerBox
                        }
                        [void]$strips.Children.Add($lineRow)
                    }
                    [void]$sideGrid.Children.Add($strips)
                    $codeText = & $plainBox
                    $codeText.Text = (@($side[0]) | ForEach-Object { if ("$_") { "$_" } else { ' ' } }) -join "`n"
                    $codeText.FontFamily = $codeFont; $codeText.FontSize = 12
                    [System.Windows.Controls.TextBlock]::SetLineHeight($codeText, 16)
                    [System.Windows.Controls.TextBlock]::SetLineStackingStrategy($codeText, 'BlockLineHeight')
                    $codeText.Foreground = $look.codeText; $codeText.TextWrapping = 'NoWrap'; $codeText.Margin = [System.Windows.Thickness]::new(22, 0, 4, 0)
                    $codeText.VerticalAlignment = 'Top'
                    [void]$sideGrid.Children.Add($codeText)
                    if ($wide) { [System.Windows.Controls.Grid]::SetColumn($sideGrid, $column) } else { [System.Windows.Controls.Grid]::SetRow($sideGrid, $column) }
                    [void]$sides.Children.Add($sideGrid)
                    $column++
                }
                $box.Child = $sides
                [void]$stack.Children.Add($box)
            }
            if ($item.preview) {
                # Write: the first lines of the file, fading out at the bottom.
                $box = [System.Windows.Controls.Border]::new()
                $box.Background = $look.codeBox; $box.BorderBrush = $look.line; $box.BorderThickness = $oneEdge
                $box.CornerRadius = $corner4
                $box.Padding = [System.Windows.Thickness]::new(5, 7, 5, 3); $box.Margin = $boxAbove; $box.ClipToBounds = $true
                $code = & $plainBox
                $code.Text = $item.preview; $code.FontFamily = $codeFont; $code.FontSize = 12
                [System.Windows.Controls.TextBlock]::SetLineHeight($code, 17)
                [System.Windows.Controls.TextBlock]::SetLineStackingStrategy($code, 'BlockLineHeight')
                $code.Foreground = $look.text; $code.TextWrapping = 'NoWrap'; $code.MaxHeight = 60
                if (@($item.preview -split "`n").Count -gt 3) { $code.OpacityMask = $fadePreview }
                $box.Child = $code
                [void]$stack.Children.Add($box)
            }
            if (-not $isFile -and ($item.input -or $item.output)) {
                # Other tools: a box with the command (IN) and the first
                # lines of the result (OUT).
                $box = [System.Windows.Controls.Border]::new()
                $box.Background = $look.codeBox; $box.BorderBrush = $look.line; $box.BorderThickness = $oneEdge
                $box.CornerRadius = $corner5
                $box.Margin = $boxAbove; $box.ClipToBounds = $true
                $inner = [System.Windows.Controls.StackPanel]::new()
                $firstRow = $true
                foreach ($pair in @(@('IN', $item.input), @('OUT', $item.output))) {
                    if (-not $pair[1]) { continue }
                    # One row: the label in its own narrow column, the text beside it.
                    $rowGrid = [System.Windows.Controls.Grid]::new()
                    $g0 = [System.Windows.Controls.ColumnDefinition]::new(); $g0.Width = $labelWidth
                    [void]$rowGrid.ColumnDefinitions.Add($g0); [void]$rowGrid.ColumnDefinitions.Add([System.Windows.Controls.ColumnDefinition]::new())
                    $label = [System.Windows.Controls.TextBlock]::new()
                    $label.Text = $pair[0]; $label.FontFamily = $codeFont; $label.FontSize = 10.5
                    $label.Foreground = $look.codeLabel; $label.Margin = [System.Windows.Thickness]::new(9, 10, 0, 0); $label.VerticalAlignment = 'Top'
                    [void]$rowGrid.Children.Add($label)
                    $value = & $plainBox
                    $value.Text = $pair[1]; $value.FontFamily = $codeFont; $value.FontSize = 11
                    [System.Windows.Controls.TextBlock]::SetLineHeight($value, 17)
                    [System.Windows.Controls.TextBlock]::SetLineStackingStrategy($value, 'BlockLineHeight')
                    $value.Foreground = $look.text; $value.TextWrapping = 'NoWrap'
                    $manyLines = @($pair[1] -split "`n").Count -gt 3
                    if ($pair[0] -eq 'OUT') {
                        # The result sits on a slightly darker strip.
                        $strip = [System.Windows.Controls.Border]::new()
                        $strip.Background = $look.outStrip; $strip.Padding = [System.Windows.Thickness]::new(0, 1, 6, 1); $strip.Margin = [System.Windows.Thickness]::new(0, 7, 0, 8)
                        # Three lines, then a fade if there is more.
                        $value.MaxHeight = 60
                        if ($manyLines) { $value.OpacityMask = $fadeOutput }
                        $strip.Child = $value
                        [System.Windows.Controls.Grid]::SetColumn($strip, 1)
                        [void]$rowGrid.Children.Add($strip)
                    }
                    else {
                        $value.MaxHeight = 60
                        if ($manyLines) { $value.OpacityMask = $fadeCommand }
                        $value.Margin = [System.Windows.Thickness]::new(0, 8, 8, 8)
                        [System.Windows.Controls.Grid]::SetColumn($value, 1)
                        [void]$rowGrid.Children.Add($value)
                    }
                    if (-not $firstRow) {
                        # The line between IN and OUT.
                        $rule = [System.Windows.Controls.Border]::new()
                        $rule.Height = 1; $rule.Background = $look.line
                        [void]$inner.Children.Add($rule)
                    }
                    $firstRow = $false
                    [void]$inner.Children.Add($rowGrid)
                }
                $box.Child = $inner
                [void]$stack.Children.Add($box)
                if ($item.cut -and $item.toolId -and $stepWhole) {
                    # The result was cut to its first lines: the whole of it in a window (parity.ps1).
                    $whole = [System.Windows.Controls.TextBlock]::new()
                    $whole.Text = Tr 'Show the whole step'; $whole.Name = 'StepWhole'; $whole.Tag = $item
                    $whole.Foreground = $look.note; $whole.FontSize = 11.5
                    $whole.Margin = [System.Windows.Thickness]::new(0, 4, 0, 0); $whole.Cursor = [System.Windows.Input.Cursors]::Hand; $whole.HorizontalAlignment = 'Left'
                    $whole.Add_PreviewMouseLeftButtonDown({ param($source, $e) $e.Handled = $true; & $stepWhole $source.Tag })
                    [void]$stack.Children.Add($whole)
                }
            }
            if ($item.slow -and -not $item.done) {
                # In VS Code this moves the command to the background; from
                # the player it takes you to Claude's panel to press it there.
                $link = [System.Windows.Controls.TextBlock]::new()
                $link.Text = Tr 'Run in background'; $link.Foreground = $look.note; $link.FontSize = 11.5
                $link.Margin = [System.Windows.Thickness]::new(0, 8, 0, 0); $link.Cursor = [System.Windows.Input.Cursors]::Hand; $link.HorizontalAlignment = 'Left'
                $link.Add_PreviewMouseLeftButtonDown({ param($source, $e) $e.Handled = $true; & $focusClaude })
                [void]$stack.Children.Add($link)
            }
            $stack.Background = $look.clear
            $color = if ($item.failed) { $look.dotFailed } elseif ($item.done) { $look.dotDone } else { $look.dotGrey }
            $script:builtRow = & $timelineRow $stack $color $false
            # The dot of a step that is still running blinks once a second,
            # as in Claude's panel in VS Code (fully shown, gone, shown).
            if (-not $item.done -and -not $item.failed) {
                $blink = [System.Windows.Media.Animation.DoubleAnimation]::new(1, 0, [System.Windows.Duration]::new([TimeSpan]::FromMilliseconds(500)))
                $blink.AutoReverse = $true; $blink.RepeatBehavior = [System.Windows.Media.Animation.RepeatBehavior]::Forever
                # Ten steps a second are plenty for a 7-pixel dot. Left at the
                # usual sixty, the whole window was drawn again sixty times a
                # second and the player's processor use more than doubled.
                [System.Windows.Media.Animation.Timeline]::SetDesiredFrameRate($blink, 10)
                $script:builtRow.Children[1].BeginAnimation([System.Windows.UIElement]::OpacityProperty, $blink)
            }
            return
        }
        # Claude's words, with the time at the right above them.
        $stack = [System.Windows.Controls.StackPanel]::new()
        $stack.Margin = [System.Windows.Thickness]::new(0, $(if ($item.time) { -4 } else { 11 }), 0, 11)
        if ($item.time) { [void]$stack.Children.Add((& $timeLabel $item.time)) }
        $block = [System.Windows.Controls.StackPanel]::new()
        if ([object]::ReferenceEquals($item, $script:typingItem)) {
            $script:typingBlock = $block
            & $fillMarkdown $block $item.text.Substring(0, [Math]::Min($script:shown, $item.text.Length))
        }
        else { & $fillMarkdown $block $item.text }
        $item.hasTable = [bool]$script:mdHadTable
        [void]$stack.Children.Add($block)
        $stack.Background = $look.clear
        $script:builtRow = & $timelineRow $stack $look.dotGrey ([bool]$item.time)
    }
    # The finished row for an item. One item that cannot be drawn must not
    # stop the rest from showing.
    $script:rowProfile = @{}
    $drawRow = {
        param($index)
        $script:builtRow = $null
        $clock = [System.Diagnostics.Stopwatch]::StartNew()
        try { $null = & $buildRow $index }
        catch {
            $script:builtRow = $null
            try { Add-Content -Path $errorLog -Value "$(Get-Date -Format s) could not draw conversation item $index ($($script:chat[$index].kind) $($script:chat[$index].name)): $($_.Exception.Message) at $($_.InvocationInfo.ScriptLineNumber)" } catch { }
        }
        if (-not $script:builtRow) {
            $broken = [System.Windows.Controls.TextBlock]::new()
            $broken.Text = Tr '(this step could not be shown here; see VS Code)'; $broken.Foreground = $look.thought; $broken.FontSize = 12; $broken.TextWrapping = 'Wrap'
            $broken.Margin = [System.Windows.Thickness]::new(30, 8, 0, 8)
            $script:builtRow = $broken
        }
        # Time spent per kind of item, for the slowness log.
        $kind = "$($script:chat[$index].kind)$(if ($script:chat[$index].kind -eq 'tool') { ":$($script:chat[$index].name)" })"
        $script:rowProfile[$kind] = [int]$script:rowProfile[$kind] + [int]$clock.ElapsedMilliseconds
        $script:builtRow
    }
    # Adds the rows for items that have none yet (the newest ones).
    $appendRows = {
        $rows = $ui.ChatPanel.Children
        $had = $rows.Count
        for ($index = $had; $index -lt $script:chat.Count; $index++) { [void]$rows.Add((& $drawRow $index)) }
        # The row that was last before is no longer the end of its run of lines.
        if ($rows.Count -gt $had) { & $fixLine ($had - 1); for ($index = $had; $index -lt $rows.Count; $index++) { & $fixLine $index } }
    }
    $renderChat = {
        $rows = $ui.ChatPanel.Children
        $script:rowProfile = @{}
        $script:drewAll = $false
        if ($script:forceFull -or $rows.Count -gt $script:chat.Count) {
            $rows.Clear(); $script:typingBlock = $null; $script:dirtyRows.Clear(); $script:drewAll = $true
        }
        $script:forceFull = $false
        if ($script:dirtyRows.Count) {
            foreach ($index in @($script:dirtyRows)) {
                # A row that is not on the screen yet is added below.
                if ($index -ge $rows.Count -or $index -ge $script:chat.Count) { continue }
                $row = & $drawRow $index
                $rows.RemoveAt($index); $rows.Insert($index, $row)
                & $fixLine $index
            }
            $script:dirtyRows.Clear()
        }
        & $appendRows
        # After old rows were dropped, the first row may now start its run of lines.
        & $fixLine 0
        & $joinLine
        $script:lastProfile = (@($script:rowProfile.GetEnumerator() | Sort-Object Value -Descending | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ' ')
    }

    # Right-click on a message, a reply or a step: copy the selected text,
    # that item, a step's command or result, or the whole conversation. The
    # menu is made when it is asked for. (Making one for every row in advance
    # took longer than drawing the row itself.)
    $selectedText = {
        $parts = New-Object System.Collections.Generic.List[string]
        foreach ($box in (& $chatBoxes)) {
            $piece = if ($box -is [System.Windows.Controls.TextBox]) { $box.SelectedText } else { $box.Selection.Text }
            if ("$piece".Trim()) { $parts.Add("$piece".TrimEnd("`r", "`n")) }
        }
        , $parts
    }
    $copyNow = { param($source, $e) try { [System.Windows.Clipboard]::SetText("$($source.Tag)") } catch { } }
    $ui.ChatPanel.Add_PreviewMouseRightButtonUp({
            param($source, $e)
            try {
                # Which row was clicked: walk up from what is under the mouse.
                $node = $e.OriginalSource; $row = $null
                while ($node -and -not [object]::ReferenceEquals($node, $ui.ChatPanel)) {
                    $row = $node
                    $node = if ($node -is [System.Windows.Media.Visual]) { [System.Windows.Media.VisualTreeHelper]::GetParent($node) } else { [System.Windows.LogicalTreeHelper]::GetParent($node) }
                }
                $index = if ($row -is [System.Windows.UIElement]) { $ui.ChatPanel.Children.IndexOf($row) } else { -1 }
                $pairs = New-Object System.Collections.ArrayList
                $chosen = (& $selectedText) -join "`r`n"
                if ($chosen) { [void]$pairs.Add(@('Copy selected text', $chosen)) }
                if ($index -ge 0 -and $index -lt $script:chat.Count) {
                    $item = $script:chat[$index]
                    if ($item.kind -eq 'tool') {
                        $isFile = $item.name -in 'Read', 'Edit', 'Write'
                        [void]$pairs.Add(@('Copy this step', "$($item.name)  $(if ($isFile) { $item.input } else { $item.text })"))
                        if (-not $isFile) { [void]$pairs.Add(@('Copy command', $item.input)) }
                        [void]$pairs.Add(@('Copy output', $item.output))
                    }
                    elseif ($item.kind -in 'user', 'claude') { [void]$pairs.Add(@($(if ($item.kind -eq 'user') { 'Copy this message' } else { 'Copy this reply' }), $(if ($item.full) { $item.full } else { $item.text }))) }
                }
                $whole = foreach ($shown in $script:chat) {
                    if (-not "$($shown.text)".Trim()) { continue }
                    if ($shown.kind -eq 'user') { "You: $(if ($shown.full) { $shown.full } else { $shown.text })" }
                    elseif ($shown.kind -eq 'claude') { "Claude: $($shown.text)" }
                    elseif ($shown.kind -eq 'tool') { "[$($shown.name)] $($shown.text)" }
                    else { "$($shown.text)" }
                }
                [void]$pairs.Add(@('Copy whole conversation', (@($whole) -join "`r`n`r`n")))
                $menu = [System.Windows.Controls.ContextMenu]::new()
                foreach ($pair in $pairs) {
                    if (-not "$($pair[1])") { continue }
                    $entry = [System.Windows.Controls.MenuItem]::new()
                    $entry.Header = $pair[0]; $entry.Tag = "$($pair[1])"
                    $entry.Add_Click($copyNow)
                    [void]$menu.Items.Add($entry)
                }
                if (-not $menu.Items.Count) { return }
                $e.Handled = $true
                $script:chatMenu = $menu
                $menu.PlacementTarget = $ui.ChatPanel; $menu.Placement = 'MousePoint'; $menu.IsOpen = $true
            }
            catch { try { Add-Content -Path $errorLog -Value "$(Get-Date -Format s)  right-click menu: $($_.Exception.Message)" } catch { } }
        })

    # One selection across several pieces of text. Every message, step title
    # and result is its own text box, and a text box only selects inside
    # itself. So when a drag leaves the box it started in, the player takes
    # over: it selects from the starting point to the mouse across all the
    # boxes in between, and Ctrl+C copies all of it in order.
    #
    # Windows does not draw a selection in a box that does not hold the
    # cursor, so in those boxes the player draws the blue highlight itself,
    # line by line, exactly over the selected text (MiniPlayer.RangeAdorner).
    #
    # Every text box in the conversation, from top to bottom.
    $selLog = { param($text) try { Add-Content -Path (Join-Path $dir 'sel_debug.log') -Value "$(Get-Date -Format HH:mm:ss.fff)  $text" -Encoding ascii } catch { } }
    $chatBoxes = {
        $found = New-Object System.Collections.Generic.List[object]
        $todo = New-Object System.Collections.Stack
        $todo.Push($ui.ChatPanel)
        while ($todo.Count) {
            $node = $todo.Pop()
            if ($node -is [System.Windows.Controls.Primitives.TextBoxBase]) { $found.Add($node); continue }
            for ($c = [System.Windows.Media.VisualTreeHelper]::GetChildrenCount($node) - 1; $c -ge 0; $c--) {
                $todo.Push([System.Windows.Media.VisualTreeHelper]::GetChild($node, $c))
            }
        }
        , $found
    }
    # The text box under a point of the conversation, or nothing.
    $boxAt = {
        param($point)
        $hit = [System.Windows.Media.VisualTreeHelper]::HitTest($ui.ChatPanel, $point)
        $node = if ($hit) { $hit.VisualHit } else { $null }
        while ($node -and -not ($node -is [System.Windows.Controls.Primitives.TextBoxBase])) {
            if ([object]::ReferenceEquals($node, $ui.ChatPanel)) { return $null }
            $node = [System.Windows.Media.VisualTreeHelper]::GetParent($node)
        }
        $node
    }
    $clearBox = {
        param($box)
        if ($box -is [System.Windows.Controls.TextBox]) { if ($box.SelectionLength) { $box.SelectionLength = 0 } }
        elseif (-not $box.Selection.IsEmpty) { $box.Selection.Select($box.Document.ContentStart, $box.Document.ContentStart) }
    }
    # The place in a box's text nearest to a point of that box: the gap
    # between two letters. A number for a plain box, a text position for a
    # formatted one.
    $caretAt = {
        param($box, $at)
        if ($box -is [System.Windows.Controls.TextBox]) {
            $index = $box.GetCharacterIndexFromPoint($at, $true)
            if ($index -lt 0) { return 0 }
            if ($index -lt $box.Text.Length) {
                $lead = $box.GetRectFromCharacterIndex($index)
                $trail = $box.GetRectFromCharacterIndex($index, $true)
                if ($at.X -gt ($lead.X + $trail.X) / 2) { $index++ }
            }
            return $index
        }
        $spot = $box.GetPositionFromPoint($at, $true)
        if ($spot) { $spot } else { $box.Document.ContentStart }
    }
    # The strips of screen covered by the letters $from to $to of a plain
    # box, one strip per line.
    $plainRects = {
        param($box, $from, $to)
        $rects = New-Object 'System.Collections.Generic.List[System.Windows.Rect]'
        if ($to -le $from) { return , $rects }
        $firstLine = $box.GetLineIndexFromCharacterIndex($from); $lastLine = $box.GetLineIndexFromCharacterIndex($to - 1)
        if ($firstLine -lt 0 -or $lastLine -lt 0) { return , $rects }
        for ($line = $firstLine; $line -le $lastLine; $line++) {
            $lineStart = $box.GetCharacterIndexFromLineIndex($line)
            $a1 = [Math]::Max($from, $lineStart); $a2 = [Math]::Min($to, $lineStart + $box.GetLineLength($line))
            while ($a2 -gt $a1 -and ($box.Text[$a2 - 1] -eq "`r" -or $box.Text[$a2 - 1] -eq "`n")) { $a2-- }
            if ($a2 -le $a1) { continue }
            $r1 = $box.GetRectFromCharacterIndex($a1); $r2 = $box.GetRectFromCharacterIndex($a2 - 1, $true)
            if ($r1.IsEmpty -or $r2.IsEmpty -or $r2.X -le $r1.X) { continue }
            $rects.Add([System.Windows.Rect]::new($r1.X, $r1.Y, $r2.X - $r1.X, $r1.Height))
        }
        , $rects
    }
    # The same for a formatted box, between two text positions.
    $richRects = {
        param($box, $from, $to)
        $rects = New-Object 'System.Collections.Generic.List[System.Windows.Rect]'
        $spot = $from.GetInsertionPosition('Forward'); $to = $to.GetInsertionPosition('Backward'); $guard = 0
        while ($spot -and $spot.CompareTo($to) -lt 0 -and $guard -lt 400) {
            $guard++
            $next = $spot.GetLineStartPosition(1)
            $stop = if ($next -and $next.CompareTo($to) -lt 0) { $next } else { $to }
            $r1 = $spot.GetCharacterRect('Forward'); $r2 = $stop.GetCharacterRect('Backward')
            # When the end is already on the next line, the strip runs to
            # the right edge of the box.
            $right = if ([Math]::Abs($r2.Y - $r1.Y) -lt 2) { $r2.X } else { $box.ActualWidth }
            if ($right -gt $r1.X) { $rects.Add([System.Windows.Rect]::new($r1.X, $r1.Y, $right - $r1.X, $r1.Height)) }
            if (-not $next -or $next.CompareTo($to) -ge 0) { break }
            $spot = $next
        }
        , $rects
    }
    # Draws the highlight strips on a box, or takes them off again.
    $script:selMarks = New-Object 'System.Collections.Generic.Dictionary[object,object]'
    $script:selState = @{}
    $markBox = {
        param($box, $rects)
        $mark = $null
        if (-not $script:selMarks.TryGetValue($box, [ref]$mark)) {
            $layer = [System.Windows.Documents.AdornerLayer]::GetAdornerLayer($box)
            if (-not $layer) { return }
            $mark = New-Object MiniPlayer.RangeAdorner $box
            # Kept inside its box: lines hidden by the box are not painted
            # over whatever is below or beside it.
            $mark.ClipToBounds = $true
            $layer.Add($mark)
            $script:selMarks[$box] = $mark
        }
        $mark.Rects.Clear()
        foreach ($rect in $rects) { $mark.Rects.Add($rect) }
        $mark.InvalidateVisual()
    }
    $unmarkBox = {
        param($box)
        $mark = $null
        if ($script:selMarks.TryGetValue($box, [ref]$mark)) {
            $layer = [System.Windows.Documents.AdornerLayer]::GetAdornerLayer($box)
            if ($layer) { $layer.Remove($mark) }
            [void]$script:selMarks.Remove($box)
        }
    }

    # $selAnchor: the box the drag started in, and $selAnchorAt the place in
    # its text. $selLeft: the drag has left that box, so the player is doing
    # the selecting. $selDragging: the mouse button went down on text and is
    # still held. $selUntil: until when a finished selection stays on screen.
    # $selShown: a selection may still be on screen.
    $script:selAnchor = $null; $script:selAnchorAt = $null; $script:selBoxes = $null
    $script:selLow = -1; $script:selHigh = -1; $script:selLeft = $false; $script:selLastKey = ''
    $script:selDragging = $false; $script:selUntil = [datetime]::MinValue; $script:selShown = $false; $script:selMovedAt = Get-Date
    $anySelected = {
        foreach ($box in (& $chatBoxes)) {
            if ($box -is [System.Windows.Controls.TextBox]) { if ($box.SelectionLength) { return $true } }
            elseif (-not $box.Selection.IsEmpty) { return $true }
        }
        $false
    }
    # Takes every selection and every highlight off the conversation.
    $clearSelection = {
        [System.Windows.Input.Mouse]::OverrideCursor = $null
        foreach ($box in @($script:selMarks.Keys)) { & $unmarkBox $box }
        foreach ($box in (& $chatBoxes)) { & $clearBox $box }
        $script:selAnchor = $null; $script:selLow = -1; $script:selHigh = -1; $script:selLeft = $false; $script:selState = @{}
    }
    $ui.ChatPanel.Add_PreviewMouseLeftButtonDown({
            param($source, $e)
            try {
                # Only the boxes that can still hold the last selection are
                # cleared, and the list of all boxes is made when a drag
                # really leaves its box. (Looking through every box of the
                # conversation at each click made clicks slow to respond.)
                $before = New-Object System.Collections.Generic.List[object]
                foreach ($box in @($script:selMarks.Keys)) { $before.Add($box); & $unmarkBox $box }
                foreach ($box in @($script:selState.Keys)) { $before.Add($box) }
                if ($script:selAnchor) { $before.Add($script:selAnchor) }
                $script:selBoxes = $null
                $script:selAnchor = & $boxAt ($e.GetPosition($ui.ChatPanel))
                foreach ($box in $before) {
                    if (-not [object]::ReferenceEquals($box, $script:selAnchor)) { try { & $clearBox $box } catch { } }
                }
                $script:selAnchorAt = if ($script:selAnchor) { & $caretAt $script:selAnchor ($e.GetPosition($script:selAnchor)) } else { $null }
                $script:selLow = -1; $script:selHigh = -1
                $script:selLeft = $false; $script:selLastKey = ''; $script:selState = @{}; $script:selMovedAt = Get-Date
                # Only a press on text starts a selection; a press on empty
                # space moves the player and must not hold the display.
                $script:selDragging = [bool]$script:selAnchor
                & $wake
                $script:selShown = $true; $script:selUntil = [datetime]::MinValue
            }
            catch { & $selLog "mouse down failed: $_"; $script:selAnchor = $null; $script:selDragging = $false }
        })
    # Brings the selection up to where the mouse is now. Called when the
    # mouse moves and, while the button is held, on every tick of the timer
    # (the conversation may be scrolling under a mouse that is held still).
    $updateSelection = {
        if (-not $script:selAnchor) { return }
        try {
            # The mouse may be above or below the visible part: the point is
            # kept just inside it, so it always lands on a line that shows.
            $inView = [System.Windows.Input.Mouse]::GetPosition($ui.ClaudeScroll)
            $key = "$([int]$inView.X)|$([int]$inView.Y)|$([int]$ui.ClaudeScroll.VerticalOffset)"
            if ($key -eq $script:selLastKey) { return }
            $script:selLastKey = $key; $script:selMovedAt = Get-Date
            $y = [Math]::Max(1, [Math]::Min($ui.ClaudeScroll.ViewportHeight - 2, $inView.Y))
            $x = [Math]::Max(1, [Math]::Min($ui.ClaudeScroll.ViewportWidth - 2, $inView.X))
            $point = $ui.ClaudeScroll.TranslatePoint([System.Windows.Point]::new($x, $y), $ui.ChatPanel)
            $current = & $boxAt $point
            # Still inside the box the drag started in: that box selects by itself.
            if ($current -and -not $script:selLeft -and [object]::ReferenceEquals($current, $script:selAnchor)) { return }
            if (-not $script:selBoxes) {
                $script:selBoxes = & $chatBoxes
                $script:selLow = $script:selBoxes.IndexOf($script:selAnchor); $script:selHigh = $script:selLow
            }
            if (-not $current) {
                # Off the text (the margin, the dot column, a gap between two
                # parts): the part nearest in height is taken, so the
                # selection keeps following the mouse.
                $best = [double]::MaxValue
                foreach ($candidate in $script:selBoxes) {
                    $top = $candidate.TranslatePoint([System.Windows.Point]::new(0, 0), $ui.ChatPanel).Y
                    $gap = if ($point.Y -lt $top) { $top - $point.Y } elseif ($point.Y -gt $top + $candidate.ActualHeight) { $point.Y - ($top + $candidate.ActualHeight) } else { 0 }
                    if ($gap -lt $best) { $best = $gap; $current = $candidate }
                }
                if (-not $current) { return }
            }
            $boxes = $script:selBoxes
            $a = $boxes.IndexOf($script:selAnchor); $b = $boxes.IndexOf($current)
            if ($a -lt 0 -or $b -lt 0) { return }
            # Inside the starting box the box selects by itself, as usual.
            if ($b -eq $a -and -not $script:selLeft) { return }
            if (-not $script:selLeft) {
                # From here on the player selects. Taking the mouse makes the
                # starting box stop its own selecting.
                $script:selLeft = $true
                [void]$ui.ChatPanel.CaptureMouse()
                # The text cursor (the I shape) stays while the player selects;
                # without this it turns into the arrow as soon as the drag
                # leaves the box it started in.
                [System.Windows.Input.Mouse]::OverrideCursor = [System.Windows.Input.Cursors]::IBeam
            }
            $low = [Math]::Min($a, $b); $high = [Math]::Max($a, $b)
            # Only the boxes whose state can have changed are touched.
            $from = if ($script:selLow -ge 0) { [Math]::Min($low, $script:selLow) } else { $low }
            $to = [Math]::Max($high, $script:selHigh)
            for ($i = $from; $i -le $to; $i++) {
                $box = $boxes[$i]
                $plain = $box -is [System.Windows.Controls.TextBox]
                # $want is a short note of what the box should show. A box that
                # already shows it is left alone: selecting and measuring text
                # again on every small mouse movement made dragging sluggish.
                if ($i -eq $a) {
                    # The starting box holds the cursor, so it draws its own
                    # highlight: from the starting point towards the mouse.
                    $start = $script:selAnchorAt
                    if ($plain) {
                        $end = if ($b -gt $a) { $box.Text.Length } elseif ($b -lt $a) { 0 } else { & $caretAt $box ($ui.ChatPanel.TranslatePoint($point, $box)) }
                        $want = "start $end"
                        if ($script:selState[$box] -eq $want) { continue }
                        $box.Select([Math]::Min($start, $end), [Math]::Abs($end - $start))
                    }
                    else {
                        $end = if ($b -gt $a) { $box.Document.ContentEnd } elseif ($b -lt $a) { $box.Document.ContentStart } else { & $caretAt $box ($ui.ChatPanel.TranslatePoint($point, $box)) }
                        $want = "start $($box.Document.ContentStart.GetOffsetToPosition($end))"
                        if ($script:selState[$box] -eq $want) { continue }
                        if ($start.CompareTo($end) -le 0) { $box.Selection.Select($start, $end) } else { $box.Selection.Select($end, $start) }
                    }
                }
                elseif ($i -gt $low -and $i -lt $high) {
                    # A box in between: all of it.
                    $want = 'all'
                    if ($script:selState[$box] -eq $want) { continue }
                    $box.SelectAll()
                    if ($plain) { & $markBox $box (& $plainRects $box 0 $box.Text.Length) }
                    else { & $markBox $box (& $richRects $box $box.Document.ContentStart $box.Document.ContentEnd) }
                }
                elseif ($i -eq $b) {
                    # The box under the mouse: from its near edge to the mouse.
                    $spot = & $caretAt $box ($ui.ChatPanel.TranslatePoint($point, $box))
                    $down = $b -gt $a
                    if ($plain) {
                        $want = "part $down $spot"
                        if ($script:selState[$box] -eq $want) { continue }
                        if ($down) { $box.Select(0, $spot); & $markBox $box (& $plainRects $box 0 $spot) }
                        else { $length = $box.Text.Length; $box.Select($spot, $length - $spot); & $markBox $box (& $plainRects $box $spot $length) }
                    }
                    else {
                        $want = "part $down $($box.Document.ContentStart.GetOffsetToPosition($spot))"
                        if ($script:selState[$box] -eq $want) { continue }
                        if ($down) { $box.Selection.Select($box.Document.ContentStart, $spot); & $markBox $box (& $richRects $box $box.Document.ContentStart $spot) }
                        else { $box.Selection.Select($spot, $box.Document.ContentEnd); & $markBox $box (& $richRects $box $spot $box.Document.ContentEnd) }
                    }
                }
                else {
                    $want = 'none'
                    if ($script:selState[$box] -eq $want) { continue }
                    & $clearBox $box; & $unmarkBox $box
                }
                $script:selState[$box] = $want
            }
            $script:selLow = $low; $script:selHigh = $high
        }
        catch { & $selLog "update failed at line $($_.InvocationInfo.ScriptLineNumber): $_" }
    }
    $ui.ChatPanel.Add_PreviewMouseMove({
            param($source, $e)
            if ($e.LeftButton -eq 'Pressed' -and $script:selDragging) { & $updateSelection }
        })
    # (On the whole window: the button may be let go over the top bar or the
    # question box after a drag that went past the conversation.)
    $window.Add_PreviewMouseLeftButtonUp({
            param($source, $e)
            # The drag ends here at once, up to where the button was let go.
            # Before, only the 40 ms timer noticed it; that timer waits behind
            # everything else, so on a busy laptop the drag "went on" for
            # half a second or more and its last piece could be missed.
            if ($script:selDragging) {
                try { & $updateSelection } catch { }
                $script:selDragging = $false
                $script:selUntil = if (& $anySelected) { (Get-Date).AddSeconds(7) } else { [datetime]::MinValue }
            }
            if ($ui.ChatPanel.IsMouseCaptured) { $ui.ChatPanel.ReleaseMouseCapture() }
            [System.Windows.Input.Mouse]::OverrideCursor = $null
        })
    # Keys for the question box, as in VS Code. They are left alone while
    # you type in a text box (except Esc in the box under "Other").
    $window.Add_PreviewKeyDown({
            param($source, $e)
            if (-not $script:questionDrawn) { return }
            if ([System.Windows.Input.Keyboard]::Modifiers -ne [System.Windows.Input.ModifierKeys]::None) { return }
            $focused = [System.Windows.Input.Keyboard]::FocusedElement
            $inBox = $focused -is [System.Windows.Controls.Primitives.TextBoxBase]
            $inOther = $inBox -and $script:qOtherBox -and [object]::ReferenceEquals($focused, $script:qOtherBox)
            # The cursor normally sits in the message box. While that box is
            # empty, Enter there sends the answers once every question has one.
            $inEmptyMessage = [object]::ReferenceEquals($focused, $ui.MessageInput) -and -not "$($ui.MessageInput.Text)"
            if ($inEmptyMessage) {
                # (If a part still has no answer, Submit goes to that part and says so.)
                if ($e.Key -eq 'Return' -and $script:qState -and -not $script:qState.folded) { $e.Handled = $true; & $submitQuestion }
                return
            }
            if ($inBox -and -not ($inOther -and $e.Key -eq 'Escape')) { return }
            if (& $questionKey "$($e.Key)" $false) { $e.Handled = $true }
        })
    $window.Add_PreviewKeyDown({
            param($source, $e)
            if ($e.Key -ne 'C' -or -not ([System.Windows.Input.Keyboard]::Modifiers -band [System.Windows.Input.ModifierKeys]::Control)) { return }
            if ($ui.MessageInput.IsKeyboardFocusWithin) { return }
            try {
                $parts = & $selectedText
                # One box copies by itself as usual; several are joined here.
                if ($parts.Count -gt 1 -or ($parts.Count -eq 1 -and $script:selMarks.Count -gt 0)) {
                    [System.Windows.Clipboard]::SetText(($parts -join "`r`n"))
                    $e.Handled = $true
                }
                # Copied: the selection only needs to stay a moment longer.
                if ($parts.Count -and $script:selUntil -gt (Get-Date).AddSeconds(1.5)) { $script:selUntil = (Get-Date).AddSeconds(1.5) }
            }
            catch { }
        })

    # The mouse wheel always scrolls the conversation. Every message and
    # command in it is a text box (so its words can be selected), and a text
    # box takes the wheel for itself even when it has nothing to scroll: the
    # wheel then did nothing unless the pointer was over an empty spot. The
    # wheel is taken here first, before any box inside sees it.
    $ui.ClaudeScroll.Add_PreviewMouseWheel({
            param($source, $e)
            $e.Handled = $true
            # 48 per notch, the same distance Windows scrolls a list.
            $target = $ui.ClaudeScroll.VerticalOffset - ($e.Delta / 120.0) * 48
            # Whether the view goes on following the newest line is decided
            # here, by where the wheel is taking it, and not only afterwards
            # in ScrollChanged: when the conversation grew in the very same
            # moment, that handler saw "still following" and jumped back to
            # the end, undoing the scroll (seen twice on 2026-10-12).
            $script:stick = ($e.Delta -lt 0 -and $target -ge $ui.ClaudeScroll.ScrollableHeight - 40)
            $ui.ClaudeScroll.ScrollToVerticalOffset($target)
        })
    # Over the question box the wheel scrolls the question while it has more
    # to show in that direction, and the conversation behind it otherwise.
    # (Before, the wheel did nothing at all over a question that fits.)
    $ui.QuestionScroll.Add_PreviewMouseWheel({
            param($source, $e)
            $e.Handled = $true
            $box = $ui.QuestionScroll
            $step = ($e.Delta / 120.0) * 48
            $atLimit = ($box.ScrollableHeight -le 0.5) -or ($e.Delta -gt 0 -and $box.VerticalOffset -le 0.5) -or ($e.Delta -lt 0 -and $box.VerticalOffset -ge $box.ScrollableHeight - 0.5)
            if ($atLimit) {
                $target = $ui.ClaudeScroll.VerticalOffset - $step
                $script:stick = ($e.Delta -lt 0 -and $target -ge $ui.ClaudeScroll.ScrollableHeight - 40)
                $ui.ClaudeScroll.ScrollToVerticalOffset($target)
            }
            else { $box.ScrollToVerticalOffset($box.VerticalOffset - $step) }
        })

    # Following the newest line, as VS Code does. While the end of the
    # conversation is in view, anything that makes it longer (a new step, a
    # reply being written, "Thinking...", a waiting message) keeps the end in
    # view, wherever the mouse is. Once you scroll up to read, it stays where
    # you put it until you scroll back down to the end.
    $script:stick = $true
    $ui.ClaudeScroll.Add_ScrollChanged({
            param($source, $e)
            # The text boxes inside the conversation report their own scrolling here too.
            if (-not [object]::ReferenceEquals($e.OriginalSource, $ui.ClaudeScroll)) { return }
            if ($e.ExtentHeightChange -ne 0 -or $e.ViewportHeightChange -ne 0) {
                if ($script:stick -and -not $script:selDragging) { $ui.ClaudeScroll.ScrollToEnd() }
            }
            else { $script:stick = ($ui.ClaudeScroll.VerticalOffset -ge $ui.ClaudeScroll.ScrollableHeight - 40) }
            & $pinPrompt
        })
    # The pinned prompt: the newest message of yours whose box starts above the
    # top of the view; shown at the top while its own box is out of sight.
    $pinnedText = $window.FindName('PinnedText'); $pinnedPrompt = $window.FindName('PinnedPrompt')
    $script:pinnedIndex = -1; $script:pinnedKey = ''
    $pinPrompt = {
        $at = -1
        if ($ui.ClaudeBox.Visibility -eq 'Visible' -and $ui.ClaudeScroll.VerticalOffset -gt 0) {
            $rows = $ui.ChatPanel.Children
            for ($i = [Math]::Min($script:chat.Count, $rows.Count) - 1; $i -ge 0; $i--) {
                if ($script:chat[$i].kind -ne 'user') { continue }
                $row = $rows[$i]
                if (-not $row.IsVisible) { continue }
                $top = $row.TranslatePoint([System.Windows.Point]::new(0, 0), $ui.ClaudeScroll).Y
                if ($top -gt 0) { continue }
                # Its box is still (partly) in view: nothing to pin.
                if ($top + $row.ActualHeight -gt 0) { break }
                if ($script:chat[$i].text) { $at = $i }
                break
            }
        }
        $high = [Math]::Floor($ui.ClaudeBox.ActualHeight * 0.4)
        $key = if ($at -ge 0) { "$at|$high|$($script:chat[$at].text.Length)" } else { '' }
        if ($key -eq $script:pinnedKey) { return }
        $script:pinnedKey = $key; $script:pinnedIndex = $at
        if ($at -lt 0) { $pinnedPrompt.Visibility = 'Collapsed'; return }
        $pinnedText.Text = $script:chat[$at].text
        $pinnedText.OpacityMask = $null; $pinnedText.ClearValue([System.Windows.FrameworkElement]::MaxHeightProperty)
        $pinnedText.Measure([System.Windows.Size]::new([Math]::Max(50, $ui.ClaudeBox.ActualWidth - 40), [double]::PositiveInfinity))
        # At most 40% of the conversation's height (less the box's edges);
        # cut short, its last 12 px fade out.
        $limit = [Math]::Max(19, $high - 20)
        $pinnedText.MaxHeight = $limit
        if ($pinnedText.DesiredSize.Height -gt $limit + 1) { $pinnedText.OpacityMask = & $fadeOf ([Math]::Max(0, ($limit - 12) / $limit)) 0 }
        $pinnedPrompt.Visibility = 'Visible'
    }
    $pinnedPrompt.Add_PreviewMouseLeftButtonDown({
            param($source, $e)
            $e.Handled = $true
            $at = $script:pinnedIndex
            if ($at -ge 0 -and $at -lt $ui.ChatPanel.Children.Count) { $ui.ChatPanel.Children[$at].BringIntoView() }
        })
    # A question sits over the end of the conversation. Room is left under
    # the last line for it, so the newest lines can still be read above it.
    $script:questionRoom = 0
    $fitQuestion = {
        $room = 0
        if ($ui.QuestionScroll.Visibility -eq 'Visible' -and $ui.QuestionPanel.Children.Count) { $room = [Math]::Ceiling($ui.QuestionScroll.ActualHeight) + 8 }
        if ($room -ne $script:questionRoom) {
            $script:questionRoom = $room
            $ui.ChatPanel.Parent.Margin = [System.Windows.Thickness]::new(14, 4, 12, 10 + $room)
        }
    }
    $ui.QuestionScroll.Add_SizeChanged({ & $fitQuestion })
    $ui.QuestionScroll.Add_IsVisibleChanged({ & $fitQuestion })

    # The newest reply is written out bit by bit, a step at each tick.
    $typeStep = {
        if (-not $script:typingItem -or -not $script:typingBlock) { return }
        $full = $script:typingItem.text
        if ($script:shown -lt $full.Length) {
            # The whole reply is shown at once. It used to be written out a
            # piece at each step; Claude's text already reaches the record
            # late (see lag.log), so any more waiting only made it feel slow.
            $script:shown = $full.Length
            & $fillMarkdown $script:typingBlock $full.Substring(0, $script:shown)
            $script:typingItem.hasTable = [bool]$script:mdHadTable
        }
        else { $script:typingItem = $null }
    }
    $scrollTimer = New-Object System.Windows.Threading.DispatcherTimer
    $scrollTimer.Interval = [TimeSpan]::FromMilliseconds(40)
    $chatTick = {
            # While you are selecting text, nothing is redrawn or scrolled, so
            # the selection is not lost half-way: that is while the mouse
            # button is held after pressing it on the conversation, and then
            # for a few seconds so there is time to press Ctrl+C. After that
            # the selection is taken off and what Claude did meanwhile appears.
            # The wait after letting go is short and has an end ($script:selUntil),
            # so a forgotten selection can never leave the player standing still.
            # Windows itself is asked whether the button is still down: the
            # window's own idea of it can stay "pressed" after the player has
            # taken over a selection, which would leave the display standing still.
            # A drag that has not moved for fifteen seconds is taken as finished, in
            # case Windows keeps reporting the button as held.
            if ($script:selDragging -and ([MiniPlayer.Native]::GetAsyncKeyState(1) -band 0x8000) -and ((Get-Date) - $script:selMovedAt).TotalSeconds -lt 15) {
                # Held at the top or bottom edge (or beyond it), the
                # conversation scrolls so the selection can go on; the
                # further past the edge, the faster.
                $mouseY = [System.Windows.Input.Mouse]::GetPosition($ui.ClaudeScroll).Y
                $past = if ($mouseY -lt 18) { $mouseY - 18 } elseif ($mouseY -gt $ui.ClaudeScroll.ViewportHeight - 18) { $mouseY - ($ui.ClaudeScroll.ViewportHeight - 18) } else { 0 }
                if ($past -ne 0) {
                    $step = [Math]::Sign($past) * [Math]::Min(60, 6 + [Math]::Abs($past) / 2)
                    $ui.ClaudeScroll.ScrollToVerticalOffset($ui.ClaudeScroll.VerticalOffset + $step)
                    $ui.ClaudeScroll.UpdateLayout()
                }
                & $updateSelection
                return
            }
            if ($script:selDragging -or $script:selShown -or (Get-Date) -lt $script:selUntil) { $script:quietTicks = 0 }
            if ($script:selDragging) {
                # The button was let go (possibly outside the player).
                if ($ui.ChatPanel.IsMouseCaptured) { $ui.ChatPanel.ReleaseMouseCapture() }
                [System.Windows.Input.Mouse]::OverrideCursor = $null
                $script:selDragging = $false
                $script:selUntil = if (& $anySelected) { (Get-Date).AddSeconds(7) } else { [datetime]::MinValue }
            }
            if ((Get-Date) -lt $script:selUntil) {
                # A selection is on screen, waiting to be copied. New steps
                # are still added under it (that does not disturb it); only
                # rows that would have to be drawn again wait until it is gone.
                if ($script:chatDirty -and -not $script:forceFull -and $ui.ChatPanel.Children.Count -lt $script:chat.Count -and $ui.ChatPanel.Children.Count -gt 0) {
                    try { & $appendRows } catch { }
                }
                # A reply that arrived meanwhile is written out as usual.
                try { & $typeStep } catch { }
                return
            }
            if ($script:resizedAt -and ((Get-Date) - $script:resizedAt).TotalMilliseconds -gt 350) {
                # Only a reply with a table depends on the window's width, so
                # only those are drawn again. (Drawing the whole conversation
                # again after every resize froze the window for seconds.)
                $script:resizedAt = $null; & $savePlace
                for ($row = 0; $row -lt $script:chat.Count; $row++) { if ($script:chat[$row].hasTable) { & $touchRow $row } }
            }
            if ($script:selShown) { $script:selShown = $false; & $clearSelection }
            if ($script:chatDirty) {
                $script:chatDirty = $false
                $watch = [System.Diagnostics.Stopwatch]::StartNew()
                & $renderChat
                & $noteSlow "drawing the conversation ($($script:chat.Count) items, $(if ($script:drewAll) { 'all' } else { 'changed only' })): $($script:lastProfile)" $watch.ElapsedMilliseconds
            }
            & $typeStep
            # (The view follows the newest line by itself: see "Following the newest line".)
            # With nothing left to do for a second, the timer slows down
            # until something wakes it again.
            if ($script:chatDirty -or $script:typingItem -or $script:resizedAt) { $script:quietTicks = 0 }
            elseif (++$script:quietTicks -gt 25 -and $scrollTimer.Interval.TotalMilliseconds -lt 50) { $scrollTimer.Interval = [TimeSpan]::FromMilliseconds(250) }
        }
    $scrollTimer.Add_Tick($chatTick)
    $scrollTimer.Start()

    # The picture stays hidden until its button is pressed.
    & $togglePicture
    $ui.ToggleButton.Add_Click({ & $togglePicture })
    # The cross only hides the player; it keeps running out of sight. Loading
    # it afresh takes about five seconds, and hidden it comes back the
    # instant the Mirror button in VS Code is clicked.
    $ui.CloseButton.Add_Click({ $window.Hide() })
    $ui.ExpandButton.Add_Click({ & $openVsCode })
    $ui.VsCodeButton.Add_Click({ & $openVsCode })
    $ui.DetailsButton.Add_Click({ $script:details = -not $script:details; & $showRecent })

    $script:session = ''
    # Attachments: a copied picture is saved as a file, and copied or
    # dropped files are added by their location. They are sent to Claude as
    # file locations, which Claude can open and look at.
    $attachDir = Join-Path $dir 'attachments'
    if (-not (Test-Path $attachDir)) { [void](New-Item -ItemType Directory -Path $attachDir) }
    Get-ChildItem $attachDir -File -ErrorAction SilentlyContinue |
        Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-7) } |
        ForEach-Object { [System.IO.File]::Delete($_.FullName) }
    $script:attachments = New-Object System.Collections.Generic.List[string]
    $showAttachments = {
        $ui.AttachThumbs.Children.Clear()
        if ($script:attachments.Count) {
            $names = $script:attachments | ForEach-Object { Split-Path $_ -Leaf }
            # Shown as a chip inside the message box: "image.png 520x370".
            $label = $names -join ', '
            if ($script:attachments.Count -eq 1 -and $script:attachments[0] -match '\.(png|jpg|jpeg|gif|bmp|webp)$') {
                try {
                    $frame = [System.Windows.Media.Imaging.BitmapFrame]::Create((New-Object System.Uri($script:attachments[0])), 'DelayCreation', 'None')
                    $label += "  $($frame.PixelWidth)" + [char]0x00D7 + "$($frame.PixelHeight)"
                }
                catch { }
            }
            $ui.AttachText.Text = $label
            # Small previews of the attached pictures.
            foreach ($path in $script:attachments) {
                if ($path -notmatch '\.(png|jpg|jpeg|gif|bmp|webp)$') { continue }
                try {
                    $bitmap = New-Object System.Windows.Media.Imaging.BitmapImage
                    $bitmap.BeginInit()
                    $bitmap.CacheOption = 'OnLoad'
                    $bitmap.DecodePixelHeight = 96
                    $bitmap.UriSource = New-Object System.Uri($path)
                    $bitmap.EndInit()
                    $bitmap.Freeze()
                    $thumb = New-Object System.Windows.Controls.Image
                    $thumb.Source = $bitmap; $thumb.Height = 16; $thumb.MaxWidth = 26
                    $thumb.Margin = New-Object System.Windows.Thickness(0, 0, 5, 0)
                    [void]$ui.AttachThumbs.Children.Add($thumb)
                }
                catch { }
            }
            $ui.AttachRow.Visibility = 'Visible'
        }
        else { $ui.AttachText.Text = ''; $ui.AttachRow.Visibility = 'Collapsed' }
    }
    $addFiles = {
        param($paths)
        # Files left out are named, not dropped in silence: over the limit of
        # ten, or gone since they were copied (moved or deleted).
        $gone = @(); $over = 0
        foreach ($path in $paths) {
            if (-not "$path" -or $script:attachments.Contains("$path")) { continue }
            if (-not (Test-Path -LiteralPath "$path")) { $gone += (Split-Path -Leaf "$path"); continue }
            if ($script:attachments.Count -ge 10) { $over++; continue }
            $script:attachments.Add("$path")
        }
        & $showAttachments
        if ($gone.Count) { & $say ((Tr '{x} was not found (moved or deleted after copying).').Replace('{x}', ($gone -join ', '))) }
        elseif ($over) { & $say ((Tr 'Up to 10 files can be attached; {n} were left out.').Replace('{n}', "$over")) }
    }
    # A picture on the clipboard in PNG form ('PNG' or 'image/png'), or $null.
    $readClipPng = {
        foreach ($kind in 'PNG', 'image/png') {
            try {
                if (-not [System.Windows.Clipboard]::ContainsData($kind)) { continue }
                $d = [System.Windows.Clipboard]::GetData($kind)
                $m = New-Object System.IO.MemoryStream
                if ($d -is [System.IO.Stream]) { $d.CopyTo($m) } elseif ($d -is [byte[]]) { $m.Write($d, 0, $d.Length) } else { continue }
                $m.Position = 0
                return [System.Windows.Media.Imaging.BitmapFrame]::Create($m, 'None', 'OnLoad')
            }
            catch { }
        }
        $null
    }
    $clipHasPicture = { [System.Windows.Clipboard]::ContainsImage() -or [System.Windows.Clipboard]::ContainsData('PNG') -or [System.Windows.Clipboard]::ContainsData('image/png') }
    # Returns $true when the clipboard held a picture or files (not text).
    $pasteAttachment = {
        try {
            if ([System.Windows.Clipboard]::ContainsFileDropList()) {
                & $addFiles @([System.Windows.Clipboard]::GetFileDropList())
                return $true
            }
            # A picture copied as PNG (browsers, design and chat apps; keeps transparency)
            # is read as PNG first; otherwise Windows' own bitmap.
            $pasteWatch = [System.Diagnostics.Stopwatch]::StartNew()
            $pngFrame = & $readClipPng
            if ($pngFrame -or [System.Windows.Clipboard]::ContainsImage()) {
                $file = Join-Path $attachDir ("pasted-" + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.png')
                $frame = if ($pngFrame) { $pngFrame } else { [System.Windows.Media.Imaging.BitmapFrame]::Create([System.Windows.Clipboard]::GetImage()) }
                $readMs = $pasteWatch.ElapsedMilliseconds
                $encoder = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
                $encoder.Frames.Add($frame)
                $out = [System.IO.File]::Create($file)
                try { $encoder.Save($out) } finally { $out.Dispose() }
                $savedMs = $pasteWatch.ElapsedMilliseconds
                # Kept for sending: while the clipboard still holds this very
                # picture, it need not be read from there a second time.
                $script:pastedClip = @{ number = [MiniPlayer.Native]::GetClipboardSequenceNumber(); image = $frame }
                & $addFiles @($file)
                try { Add-Content -Path (Join-Path $bridgeDir 'log.txt') -Value "$((Get-Date).ToUniversalTime().ToString('o')) [player] pasted picture $($frame.PixelWidth) x $($frame.PixelHeight): read in $readMs ms, saved as a file in $($savedMs - $readMs) ms, shown after $($pasteWatch.ElapsedMilliseconds) ms" } catch { }
                return $true
            }
        }
        catch {
            $ui.MessageStatus.Text = 'Could not read the clipboard. Try copying again.'
            $ui.MessageStatus.Visibility = 'Visible'
            return $true
        }
        return $false
    }
    $ui.AttachClear.Add_Click({ $script:attachments.Clear(); & $showAttachments })
    # The + button opens a small menu, like Claude's own + in VS Code.
    $script:browseWeb = $false
    $showWebChoice = {
        $ui.MenuWebText.Text = if ($script:browseWeb) { 'Browse the web  (on)' } else { 'Browse the web' }
        $ui.AttachButton.Foreground = if ($script:browseWeb) { '#C15BEB' } else { '#CCFFFFFF' }
    }
    $chooseFiles = {
        param($title, $folder)
        try {
            $dialog = New-Object Microsoft.Win32.OpenFileDialog
            $dialog.Multiselect = $true
            $dialog.Title = $title
            if ($folder -and (Test-Path $folder)) { $dialog.InitialDirectory = $folder }
            if ($dialog.ShowDialog($window)) { & $addFiles @($dialog.FileNames) }
        }
        catch {
            "$(Get-Date -Format s)  file chooser: $($_ | Out-String)" | Add-Content -Path $errorLog
            & $say 'The file chooser could not open. Copy the file and use "Paste what you copied" instead.'
        }
    }
    $ui.AttachButton.Add_Click({
            # "Paste what you copied" only appears when a picture or files are copied.
            $copied = $false
            try { $copied = (& $clipHasPicture) -or [System.Windows.Clipboard]::ContainsFileDropList() } catch { }
            $ui.MenuPaste.Visibility = if ($copied) { 'Visible' } else { 'Collapsed' }
            & $showWebChoice
            $ui.AttachMenu.IsOpen = $true
        })
    $ui.MenuPaste.Add_Click({ $ui.AttachMenu.IsOpen = $false; [void](& $pasteAttachment) })
    $ui.MenuUpload.Add_Click({
            $ui.AttachMenu.IsOpen = $false
            & $chooseFiles 'Choose pictures or documents for Claude' ''
        })
    $ui.MenuContext.Add_Click({
            $ui.AttachMenu.IsOpen = $false
            & $chooseFiles 'Choose project files for Claude to read' ("$script:projectPath" -replace '/', '\')
        })
    $ui.MenuWeb.Add_Click({
            $ui.AttachMenu.IsOpen = $false
            $script:browseWeb = -not $script:browseWeb
            & $showWebChoice
            if ($script:browseWeb) { & $say 'Claude will be asked to browse the web for your next message.' }
            else { & $say 'Web browsing is off for your next message.' }
        })
    $window.Add_DragOver({
            param($source, $e)
            $e.Effects = if ($e.Data.GetDataPresent([System.Windows.DataFormats]::FileDrop)) { 'Copy' } else { 'None' }
            $e.Handled = $true
        })
    $window.Add_Drop({
            param($source, $e)
            if ($e.Data.GetDataPresent([System.Windows.DataFormats]::FileDrop)) {
                & $addFiles @($e.Data.GetData([System.Windows.DataFormats]::FileDrop))
            }
            $e.Handled = $true
        })

    # Sending. A message cannot be pushed into an open Claude chat from
    # outside, so the player works with its small VS Code add-on:
    #   1. the player brings VS Code forward and leaves a request file,
    #   2. the add-on puts the cursor in Claude's box and pastes the text,
    #   3. the add-on answers, and the player presses Enter.
    $bridgeDir = Join-Path $dir 'bridge'
    if (-not (Test-Path $bridgeDir)) { [void](New-Item -ItemType Directory -Path $bridgeDir) }
    $requestFile = Join-Path $bridgeDir 'request.json'
    $ackFile = Join-Path $bridgeDir 'ack.json'
    $script:pending = $null

    $say = { param($text) $ui.MessageStatus.Text = "$text"; $ui.MessageStatus.Visibility = $(if ("$text") { 'Visible' } else { 'Collapsed' }) }

    # The window held above VS Code while a message is sent. A hold that was
    # never taken off left that window "always on top": it then jumped over
    # the player at every click on it, and the player jumped back (flicker).
    # That happened when two sends or mode clicks came close together (the
    # second forgot the first one's hold), and when the player was closed
    # by force. So: a second send keeps or releases the earlier hold, and
    # the held window is written to a file and released at the next start.
    $holdFile = Join-Path $dir 'held.txt'
    $script:held = [IntPtr]::Zero
    # Every window that was ever held, so a hold that slips through all of the
    # above is still found and taken off (see the safety net in $refresh).
    $script:everHeld = New-Object 'System.Collections.Generic.HashSet[long]'
    $noteHold = {
        [void]$script:everHeld.Add($script:held.ToInt64())
        try { Set-Content -Path $holdFile -Value $script:held.ToInt64() -Encoding ascii } catch { }
    }
    $dropHold = {
        if ($script:held -ne [IntPtr]::Zero -and [MiniPlayer.Finder]::IsWindow($script:held)) {
            [void][MiniPlayer.Native]::SetWindowPos($script:held, [IntPtr](-2), 0, 0, 0, 0, 0x13)
        }
        $script:held = [IntPtr]::Zero
        try { if (Test-Path $holdFile) { [System.IO.File]::Delete($holdFile) } } catch { }
    }
    $dropHoldUnless = { param($keep) if ($script:held -ne [IntPtr]::Zero -and $script:held -ne $keep) { & $dropHold } }
    try {
        if (Test-Path $holdFile) {
            $left = [IntPtr][long]((Get-Content $holdFile -Raw).Trim())
            if ([MiniPlayer.Finder]::IsWindow($left)) { [void][MiniPlayer.Native]::SetWindowPos($left, [IntPtr](-2), 0, 0, 0, 0, 0x13) }
            [System.IO.File]::Delete($holdFile)
        }
    }
    catch { }

    $addOnAlive = {
        $alive = $false
        foreach ($file in [System.IO.Directory]::GetFiles($bridgeDir, 'alive.*.json')) {
            if (((Get-Date) - [System.IO.File]::GetLastWriteTime($file)).TotalSeconds -lt 8) { $alive = $true }
            elseif (((Get-Date) - [System.IO.File]::GetLastWriteTime($file)).TotalMinutes -gt 5) {
                try { [System.IO.File]::Delete($file) } catch { }
            }
        }
        $alive
    }

    # The slower half of sending: bring VS Code's keyboard focus forward and
    # hand the message to the add-on. It runs a moment after the screen has
    # already reacted.
    $deliverNow = {
            if (-not $script:pending -or $script:pending.handed) { return }
            # Another part of the player (a new chat, a fork, a quick reply, send later) may have
            # a request VS Code has not taken yet: wait for it (the send timer tries again every
            # 10 ms) instead of overwriting it, at most 5 s; an older file is a leftover.
            if ([System.IO.File]::Exists($requestFile)) {
                $age = ((Get-Date) - [System.IO.File]::GetLastWriteTime($requestFile)).TotalMilliseconds
                if (-not $script:pending.waitFrom) { $script:pending.waitFrom = Get-Date }
                if ($age -lt 15000 -and ((Get-Date) - $script:pending.waitFrom).TotalMilliseconds -lt 5000) { return }
            }
            $script:pending.handed = $true
            foreach ($old in $requestFile, $ackFile) { if (Test-Path $old) { try { [System.IO.File]::Delete($old) } catch { } } }

            # Sending pastes the text through the clipboard, which would throw
            # away a picture or files you had copied. Remember them here; they
            # are put back once the message is sent.
            $script:savedClip = $null
            $clipWatch = [System.Diagnostics.Stopwatch]::StartNew()
            try {
                if ($script:pastedClip -and $script:pastedClip.number -eq [MiniPlayer.Native]::GetClipboardSequenceNumber()) {
                    $script:savedClip = @{ image = $script:pastedClip.image }
                }
                elseif (($pngCopy = & $readClipPng)) {
                    # A picture copied only as PNG is kept too (it came back empty before).
                    $script:savedClip = @{ image = $pngCopy }
                }
                elseif ([System.Windows.Clipboard]::ContainsImage()) {
                    $script:savedClip = @{ image = [System.Windows.Media.Imaging.BitmapFrame]::Create([System.Windows.Clipboard]::GetImage()) }
                }
                elseif ([System.Windows.Clipboard]::ContainsFileDropList()) {
                    $script:savedClip = @{ files = [System.Windows.Clipboard]::GetFileDropList() }
                }
            }
            catch { }

            $clipMs = $clipWatch.ElapsedMilliseconds

            # Claude's box only takes text that is typed or pasted into it, so
            # VS Code has to come to the front for a moment. Remember where you
            # were, to go straight back there once the message is sent.
            $leaf = if ($script:projectPath) { Split-Path $script:projectPath -Leaf } else { '' }
            $vs = [IntPtr]::Zero
            if ($leaf) { $vs = [MiniPlayer.Finder]::Find('Visual Studio Code', $leaf) }
            if ($vs -eq [IntPtr]::Zero) { $vs = [MiniPlayer.Finder]::Find('Visual Studio Code', '') }
            $script:goBack = @{
                to = $script:lastOther; vs = $vs
                minimized = ($vs -ne [IntPtr]::Zero -and [MiniPlayer.Native]::IsIconic($vs))
            }
            if ($script:stayNext) { $script:goBack = $null; $script:stayNext = $false }
            # Hold the window you are using above VS Code for this moment. VS Code
            # then receives the text and Enter while it stays behind, so nothing
            # jumps in front of you. The hold is taken off again right after.
            & $dropHoldUnless $(if ($script:goBack) { $script:goBack.to } else { [IntPtr]::Zero })
            if ($script:goBack -and $script:goBack.to -ne [IntPtr]::Zero -and $script:goBack.to -ne $vs -and
                [MiniPlayer.Finder]::IsWindow($script:goBack.to) -and -not [MiniPlayer.Finder]::IsTopmost($script:goBack.to)) {
                [void][MiniPlayer.Native]::SetWindowPos($script:goBack.to, (New-Object System.Windows.Interop.WindowInteropHelper $window).Handle, 0, 0, 0, 0, 0x13); & $keepOnTop
                $script:held = $script:goBack.to; & $noteHold
            }
            $script:lastOpen = [datetime]::MinValue
            & $openVsCode

            $json = @{ id = $script:pending.id; text = $script:pending.text; focusDelayMs = $script:focusDelay; pasteDelayMs = $script:pasteDelay } | ConvertTo-Json -Compress
            [System.IO.File]::WriteAllText($requestFile, $json, (New-Object System.Text.UTF8Encoding $false))
            $sincePress = [int]((Get-Date) - $script:pending.started).TotalMilliseconds
            $script:pending.started = Get-Date
            try { Add-Content -Path (Join-Path $bridgeDir 'log.txt') -Value "$((Get-Date).ToUniversalTime().ToString('o')) [player] request $($script:pending.id): handed to VS Code ($sincePress ms after send was pressed; clipboard looked at in $clipMs ms)" } catch { }
        }

    # How long VS Code waits after putting the cursor in Claude's box, and
    # after pasting, before going on (milliseconds). Both protect against
    # Enter arriving before the text; see the speed notes before lowering.
    # (Focus wait: 60 until 2026-10-12. Tested that day: 15 sends at 60 took
    # 199 ms on average, 5 sends at 20 took 154 ms; all arrived. 30 keeps a
    # margin for a box that is slow to take the cursor.)
    $script:focusDelay = 30
    # (Paste wait: 60 until 2026-10-12. With 30, 15 of 15 test sends arrived,
    # 136 ms a send on average. The player needs about 17 ms more to read
    # VS Code's answer, so Enter comes about 47 ms after the paste.)
    $script:pasteDelay = 30
    $sendMessage = {
        # One message at a time. (Pressing Enter again while the last one was
        # still on its way used to do nothing, with no word of why.)
        if ($script:pending) { if ($script:pending.typed -ne $null) { & $say 'Still sending your last message. Press Enter again in a moment.' }; return }

        $text = $ui.MessageInput.Text.Trim()
        if (-not $text -and -not $script:attachments.Count) { return }
        if ($script:browseWeb -and $text) { $text += "`n`nPlease browse the web for this." }
        if ($script:attachments.Count) {
            if (-not $text) { $text = 'Please look at the attached file(s).' }
            $text += "`n`nAttached from Mirror for Claude (open these files to see them):"
            foreach ($path in $script:attachments) { $text += "`n- $path" }
        }
        # A chat that runs in a terminal (or an editor without the VS Code
        # add-on) gets the message pasted into its own window (chats.ps1).
        if ($sendElsewhere) {
            $handled = $false
            try { $handled = & $sendElsewhere $text } catch { try { Add-Content -Path $errorLog -Value "$(Get-Date -Format s) send elsewhere: $_" } catch { } }
            if ($handled) {
                $ui.MessageInput.Text = ''; $script:attachments.Clear(); & $showAttachments
                $script:browseWeb = $false; & $showWebChoice
                return
            }
        }
        if (-not (& $addOnAlive)) {
            & $say 'VS Code is closed, or its Mirror for Claude add-on is not running yet. Open VS Code, press Ctrl+Shift+P, choose "Reload Window", then send again.'
            return
        }
        $id = [guid]::NewGuid().ToString()
        $script:pending = @{
            id = $id; started = Get-Date; text = $text
            typed = $ui.MessageInput.Text; files = @($script:attachments); web = $script:browseWeb
            shown = ''; madeBusy = $false
        }
        # Sending takes you back to the newest line, as in VS Code, even if
        # you had scrolled up to read.
        $script:stick = $true; $ui.ClaudeScroll.ScrollToEnd()
        # Hand the message to VS Code first (a few milliseconds), then update
        # the screen; drawing is the slower of the two.
        $sendTimer.Start()
        & $deliverNow
        & $say ''
        if ($text -ne '/model') {
            # A slash command (/clear, /compact ...) is not a message: Claude's
            # record never shows it as one, so it would wait or "work" forever.
            $isCommand = $text.StartsWith('/')
            if ($script:working) {
                if ($isCommand) { $script:queuedCommands.Add($text); & $renderQueue }
                else { $script:queued.Add($text); & $renderQueue; $script:pending.shown = 'queued' }
            }
            elseif (-not $isCommand) {
                & $addChat 'user' $text (Get-Date).ToString('h:mm tt') $null (Get-Date)
                # Marked only if it really is the message just added (not,
                # say, Claude's reply when nothing was added).
                $newest = if ($script:chat.Count) { $script:chat[$script:chat.Count - 1] } else { $null }
                if ($newest -and $newest.kind -eq 'user') { $newest.early = $true; $script:pending.item = $newest }
                $script:pending.shown = 'chat'
                $live.state = 'working'; $live.activity = Tr 'Reading your message'; $live.toolPending = $false
                $script:pending.madeBusy = $true
            }
            $live.turnTokens = @{}; $live.lastTokens = 0
        }
        $ui.MessageInput.Text = "$script:draft"; $script:draft = ''
        $script:attachments.Clear(); & $showAttachments
        $script:browseWeb = $false; & $showWebChoice

    }

    $script:draft = ''
    $script:stayNext = $false
    # Brings VS Code forward with the cursor in Claude's box; sends nothing.
    $focusClaude = {
        if ($script:pending) { return }
        if (-not (& $addOnAlive)) {
            & $say 'VS Code is closed, or its Mirror for Claude add-on is not running yet. Open VS Code, press Ctrl+Shift+P, choose "Reload Window".'
            return
        }
        foreach ($old in $requestFile, $ackFile) { if (Test-Path $old) { try { [System.IO.File]::Delete($old) } catch { } } }
        $script:lastOpen = [datetime]::MinValue
        & $openVsCode
        $id = [guid]::NewGuid().ToString()
        $json = @{ id = $id; text = ''; focusDelayMs = 60 } | ConvertTo-Json -Compress
        [System.IO.File]::WriteAllText($requestFile, $json, (New-Object System.Text.UTF8Encoding $false))
        $script:pending = @{ id = $id; started = Get-Date; text = ''; focusOnly = $true; handed = $true }
        $sendTimer.Start()
        & $say "Change the mode in Claude's box in VS Code (click the mode there, or press Shift+Tab)."
    }

    $stopClaude = {
        param($what)
        if ($script:pending) { return }
        if (-not (& $addOnAlive)) { & $say 'VS Code is closed, or its Mirror for Claude add-on is not running yet.'; return }
        foreach ($old in $requestFile, $ackFile) { if (Test-Path $old) { try { [System.IO.File]::Delete($old) } catch { } } }
        $leaf = if ($script:projectPath) { Split-Path $script:projectPath -Leaf } else { '' }
        $vs = [IntPtr]::Zero
        if ($leaf) { $vs = [MiniPlayer.Finder]::Find('Visual Studio Code', $leaf) }
        if ($vs -eq [IntPtr]::Zero) { $vs = [MiniPlayer.Finder]::Find('Visual Studio Code', '') }
        $script:goBack = @{ to = $script:lastOther; vs = $vs; minimized = ($vs -ne [IntPtr]::Zero -and [MiniPlayer.Native]::IsIconic($vs)) }
        & $dropHoldUnless $script:goBack.to
        if ($script:goBack.to -ne [IntPtr]::Zero -and $script:goBack.to -ne $vs -and [MiniPlayer.Finder]::IsWindow($script:goBack.to) -and
            -not [MiniPlayer.Finder]::IsTopmost($script:goBack.to)) {
            [void][MiniPlayer.Native]::SetWindowPos($script:goBack.to, (New-Object System.Windows.Interop.WindowInteropHelper $window).Handle, 0, 0, 0, 0, 0x13); & $keepOnTop
            $script:held = $script:goBack.to; & $noteHold
        }
        $script:lastOpen = [datetime]::MinValue
        & $openVsCode
        $id = [guid]::NewGuid().ToString()
        $json = @{ id = $id; text = ''; focusDelayMs = 60 } | ConvertTo-Json -Compress
        [System.IO.File]::WriteAllText($requestFile, $json, (New-Object System.Text.UTF8Encoding $false))
        if ($what -eq 'mode') { $script:pending = @{ id = $id; started = Get-Date; text = ''; modeKey = $true; handed = $true } }
        else { $script:pending = @{ id = $id; started = Get-Date; text = ''; stop = $true; handed = $true }; & $say 'Stopping Claude...' }
        $sendTimer.Start()
    }

    $finishSend = {
        param($ok, $text)
        if (-not $ok -and $script:pending -and $script:pending.typed -ne $null) {
            # The message did not go through: take it off the screen again
            # and put your text, attachments and choices back.
            $undo = $script:pending
            if ($undo.shown -eq 'queued') { [void]$script:queued.Remove("$($undo.text)"); & $renderQueue }
            elseif ($undo.shown -eq 'chat' -and $undo.item) { $script:chat.Remove($undo.item); $script:chatDirty = $true; $script:forceFull = $true; & $wake }
            if ($undo.madeBusy) { $live.state = 'waiting'; $live.activity = '' }
            if (-not $ui.MessageInput.Text) { $ui.MessageInput.Text = "$($undo.typed)" }
            foreach ($path in @($undo.files)) { if (-not $script:attachments.Contains("$path")) { $script:attachments.Add("$path") } }
            & $showAttachments
            $script:browseWeb = [bool]$undo.web; & $showWebChoice
        }
        $ui.MessageInput.IsEnabled = $true
        $script:pending = $null
        & $say $text
        if ($script:savedClip) { $clipTimer.Stop(); $clipTimer.Start() }
        if ($script:held -ne [IntPtr]::Zero) { $backTimer.Stop(); $backTimer.Start() }
    }

    # Puts a copied picture or copied files back on the clipboard a moment
    # after sending, unless something new was copied in the meantime.
    $script:savedClip = $null
    $clipTimer = New-Object System.Windows.Threading.DispatcherTimer
    $clipTimer.Interval = [TimeSpan]::FromMilliseconds(900)
    $clipTimer.Add_Tick({
            $clipTimer.Stop()
            $saved = $script:savedClip; $script:savedClip = $null
            if (-not $saved) { return }
            try {
                if ((& $clipHasPicture) -or [System.Windows.Clipboard]::ContainsFileDropList()) { return }
                if ([System.Windows.Clipboard]::ContainsText() -and [System.Windows.Clipboard]::GetText()) { return }
                if ($saved.image) { [System.Windows.Clipboard]::SetImage($saved.image) }
                elseif ($saved.files) { [System.Windows.Clipboard]::SetFileDropList($saved.files) }
            }
            catch { }
        })

    # After sending: back to the window you were using before, with the
    # cursor in the player's message box again. If you were already in
    # VS Code, it simply stays in front.
    $script:lastOther = [IntPtr]::Zero
    $script:goBack = $null
    $backTimer = New-Object System.Windows.Threading.DispatcherTimer
    $backTimer.Interval = [TimeSpan]::FromMilliseconds(70)
    $script:held = [IntPtr]::Zero
    $backTimer.Add_Tick({
            $backTimer.Stop()
            $back = $script:goBack; $script:goBack = $null
            $can = $back -and $back.to -ne [IntPtr]::Zero -and $back.to -ne $back.vs -and [MiniPlayer.Finder]::IsWindow($back.to)
            # Take the hold off the window you were using first. While it is
            # held it counts as "always on top", and bringing it forward in
            # that state put it over the player: the player vanished for a
            # moment after every message. Let go, it still stays above VS Code.
            & $dropHold
            if ($can) {
                if ($back.minimized) { [void][MiniPlayer.Native]::ShowWindow($back.vs, 6) }
                [MiniPlayer.Native]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
                [void][MiniPlayer.Native]::SetForegroundWindow($back.to)
                & $keepOnTop
                [MiniPlayer.Native]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
                [void]$window.Activate()
                [void]$ui.MessageInput.Focus()
                $script:lastOther = $back.to
            }
            & $keepOnTop
        })

    # Ahead of the drawing and following timers: on 2026-10-12 Enter was
    # pressed 186 ms after VS Code's answer, because this timer waited
    # its turn behind them.
    $sendTimer = New-Object System.Windows.Threading.DispatcherTimer([System.Windows.Threading.DispatcherPriority]::Send)
    $sendTimer.Interval = [TimeSpan]::FromMilliseconds(10)
    $sendTimer.Add_Tick({
            # This timer runs only while a message is on its way.
            if (-not $script:pending) { $sendTimer.Stop(); return }
            if (-not $script:pending.handed) { & $deliverNow; return }
            if ([System.IO.File]::Exists($ackFile)) {
                $ack = $null
                try { $ack = [System.IO.File]::ReadAllText($ackFile) | ConvertFrom-Json } catch { return }
                if ("$($ack.id)" -ne $script:pending.id) { return }
                try { [System.IO.File]::Delete($ackFile) } catch { }
                # (Noted after Enter is pressed: writing a note takes a few
                # milliseconds, more when another program is reading the file.)
                $answerAt = (Get-Date).ToUniversalTime().ToString('o')
                if ($script:pending.stop) {
                    # The cursor is in Claude's box: Esc interrupts the task.
                    if ([MiniPlayer.Finder]::FrontTitleContains('Visual Studio Code')) {
                        [MiniPlayer.Native]::keybd_event(0x1B, 0, 0, [UIntPtr]::Zero)
                        [MiniPlayer.Native]::keybd_event(0x1B, 0, 2, [UIntPtr]::Zero)
                        & $say 'Asked Claude to stop.'
                    }
                    else { & $say 'Could not reach VS Code to stop Claude. Press Esc in Claude''s box.' }
                    $script:pending = $null
                    $backTimer.Stop(); $backTimer.Start()
                    return
                }
                if ($script:pending.modeKey) {
                    # The cursor is in Claude's box: Shift+Tab moves to the
                    # next mode there, in the same order VS Code uses.
                    if ([MiniPlayer.Finder]::FrontTitleContains('Visual Studio Code')) {
                        [MiniPlayer.Native]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero)
                        [MiniPlayer.Native]::keybd_event(0x09, 0, 0, [UIntPtr]::Zero)
                        [MiniPlayer.Native]::keybd_event(0x09, 0, 2, [UIntPtr]::Zero)
                        [MiniPlayer.Native]::keybd_event(0x10, 0, 2, [UIntPtr]::Zero)
                        $order = @('Manual', 'Accept edits', 'Plan', 'Auto')
                        $at = [Array]::IndexOf($order, "$($live.mode)")
                        if ($at -ge 0) { $live.mode = $order[($at + 1) % $order.Count]; $ui.ModeText.Text = Tr $live.mode }
                        try { Add-Content -Path (Join-Path $bridgeDir 'log.txt') -Value "$((Get-Date).ToUniversalTime().ToString('o')) [player] mode key pressed, now showing $($live.mode)" } catch { }
                        & $say ''
                    }
                    else { & $say 'Could not reach VS Code to change the mode. Press Shift+Tab in Claude''s box.' }
                    $script:pending = $null
                    $backTimer.Stop(); $backTimer.Start()
                    return
                }
                if ($script:pending.focusOnly) {
                    # Nothing to send: the cursor is now in Claude's box.
                    $script:pending = $null; $script:goBack = $null
                    return
                }
                if (-not $ack.ok) {
                    & $finishSend $false "VS Code could not place the message: $($ack.error)"
                    return
                }
                # The text is in Claude's box and the cursor is there. Press
                # Enter, but only while VS Code is still the window in front.
                # Windows sometimes refuses the first request to bring VS Code
                # forward, so ask once more before giving up.
                if (-not [MiniPlayer.Finder]::FrontTitleContains('Visual Studio Code')) {
                    $leaf = if ($script:projectPath) { Split-Path $script:projectPath -Leaf } else { '' }
                    $vsWindow = [IntPtr]::Zero
                    if ($leaf) { $vsWindow = [MiniPlayer.Finder]::Find('Visual Studio Code', $leaf) }
                    if ($vsWindow -eq [IntPtr]::Zero) { $vsWindow = [MiniPlayer.Finder]::Find('Visual Studio Code', '') }
                    if ($vsWindow -ne [IntPtr]::Zero) { [void][MiniPlayer.Finder]::ForceFront($vsWindow) }
                    Start-Sleep -Milliseconds 300
                }
                if ([MiniPlayer.Finder]::FrontTitleContains('Visual Studio Code')) {
                    [MiniPlayer.Native]::keybd_event(0x0D, 0, 0, [UIntPtr]::Zero)
                    [MiniPlayer.Native]::keybd_event(0x0D, 0, 2, [UIntPtr]::Zero)
                    $enterAt = (Get-Date).ToUniversalTime().ToString('o')
                    try { Add-Content -Path (Join-Path $bridgeDir 'log.txt') -Value "$answerAt [player] request $($script:pending.id): VS Code's answer read`r`n$enterAt [player] request $($script:pending.id): Enter pressed" } catch { }
                    & $finishSend $true ''
                    $backTimer.Stop(); $backTimer.Start()
                }
                else {
                    # Not sent. The text stays in the player's box, so pressing
                    # send again retries it (the add-on replaces what is in
                    # Claude's box, so nothing is doubled).
                    try {
                        $front = [MiniPlayer.Finder]::FrontTitle()
                        Add-Content -Path (Join-Path $bridgeDir 'log.txt') -Value "$((Get-Date).ToUniversalTime().ToString('o')) [player] could not press Enter: the window in front was '$front'"
                    }
                    catch { }
                    & $finishSend $false 'Could not send: another window took the keyboard. Press send again.'
                }
                return
            }
            if (((Get-Date) - $script:pending.started).TotalSeconds -gt 12) {
                if (Test-Path $requestFile) { try { [System.IO.File]::Delete($requestFile) } catch { } }
                & $finishSend $false 'VS Code did not answer. Press Ctrl+Shift+P in VS Code, choose "Reload Window", then send again.'
            }
        })
    # (Started by whatever puts a message on its way: see $script:pending.)

    # While Claude works and the box is empty, the button is a stop square:
    # it presses Esc in Claude's box, which interrupts the task.
    $ui.SendButton.Add_Click({
            if ($script:working -and -not $ui.MessageInput.Text.Trim() -and -not $script:attachments.Count) { & $stopClaude }
            else { & $sendMessage }
        })
    $ui.MessageInput.Add_TextChanged({
            $ui.MessageHint.Visibility = if ($ui.MessageInput.Text) { 'Collapsed' } else { 'Visible' }
            if (-not $script:working -and -not $script:attachments.Count) { $ui.SendButton.Opacity = if ($ui.MessageInput.Text.Trim()) { 1 } else { 0.4 } }
        })
    # Pasted text keeps its tabs (a WPF text box that does not take the Tab key
    # turns them into spaces; code and spreadsheet cells need them), and a text
    # longer than the box holds is cut with a word of why, not silently
    # (both found by selftest\rig\tests_paste.ps1, 2026-11-07).
    [System.Windows.DataObject]::AddPastingHandler($ui.MessageInput, [System.Windows.DataObjectPastingEventHandler]{
            param($source, $e)
            try {
                if (-not $e.DataObject.GetDataPresent([System.Windows.DataFormats]::UnicodeText)) { return }
                $text = "$($e.DataObject.GetData([System.Windows.DataFormats]::UnicodeText))"
                $box = $ui.MessageInput
                $room = $box.MaxLength - ($box.Text.Length - $box.SelectionLength)
                $cut = $text.Length -gt $room
                if (-not $text.Contains("`t") -and -not $cut) { return }
                $e.CancelCommand()
                if ($cut) { $text = $text.Substring(0, [Math]::Max(0, $room)) }
                $at = $box.SelectionStart
                $box.SelectedText = $text
                $box.SelectionLength = 0; $box.CaretIndex = $at + $text.Length
                if ($cut) { & $say ((Tr 'The message box holds {n} letters; the rest was not pasted. For a longer text, save it as a file and paste the file.').Replace('{n}', "$($box.MaxLength)")) }
            }
            catch { }
        })
    $ui.MessageInput.Add_PreviewKeyDown({
            param($source, $e)
            # Ctrl+V: a copied picture or copied files become attachments;
            # copied text and links are pasted as usual.
            if ($e.Key -eq 'V' -and ([System.Windows.Input.Keyboard]::Modifiers -band [System.Windows.Input.ModifierKeys]::Control)) {
                $hasText = $false
                try { $hasText = [System.Windows.Clipboard]::ContainsText() -and -not [System.Windows.Clipboard]::ContainsFileDropList() } catch { }
                # Holding the keys down repeats the paste; a picture is
                # attached once, not once for every repeat.
                if (-not $hasText -and $e.IsRepeat) { $e.Handled = $true; return }
                if (-not $hasText -and (& $pasteAttachment)) { $e.Handled = $true }
                return
            }
            # Enter sends; Shift+Enter makes a new line.
            if ($e.Key -eq 'Return') {
                if ([System.Windows.Input.Keyboard]::Modifiers -band [System.Windows.Input.ModifierKeys]::Shift) {
                    # The new line takes the place of whatever is selected,
                    # and Ctrl+Z still works afterwards.
                    $position = $ui.MessageInput.SelectionStart
                    $ui.MessageInput.SelectedText = "`n"
                    $ui.MessageInput.SelectionLength = 0
                    $ui.MessageInput.CaretIndex = $position + 1
                }
                else { & $sendMessage }
                $e.Handled = $true
            }
        })
    # Claude's panel colours by permission mode (dark theme): the send button
    # and its icon (.sendButton), the message box edge while it has the cursor
    # (.inputContainer:focus-within) and the 3 px ring around it (12% of the edge).
    $modeLook = {
        switch ("$($live.mode)") {
            'Accept edits' { return @{ send = '#FFCCCCCC'; icon = '#FF1E1E1E'; edge = '#FFCCCCCC'; ring = '#1FCCCCCC' } }
            'Plan' { return @{ send = '#FF0E639C'; icon = '#FFFFFFFF'; edge = '#FF007FD4'; ring = '#1F007FD4' } }
            'Auto' { return @{ send = '#FFF48771'; icon = '#FF1E1E1E'; edge = '#FFF48771'; ring = '#1FF48771' } }
            'Bypass permissions' { return @{ send = '#FFF48771'; icon = '#FF1E1E1E'; edge = '#FFF48771'; ring = '#1FF48771' } }
        }
        @{ send = '#FFC6613F'; icon = '#FFFAF9F5'; edge = '#FFD97757'; ring = '#1FD97757' }
    }
    # Painted only when the mode or the cursor changed (a new brush at every
    # refresh makes Windows paint the window again).
    $script:inputPainted = ''
    $paintInput = {
        $focused = $ui.MessageInput.IsKeyboardFocusWithin
        $key = "$($live.mode)|$focused"
        if ($key -eq $script:inputPainted) { return }
        $script:inputPainted = $key
        $m = & $modeLook
        $ui.InputEdge.BorderBrush = & $brushOf $(if ($focused) { $m.edge } else { '#FF454545' })
        $ui.InputBorder.BorderBrush = if ($focused) { & $brushOf $m.ring } else { $null }
        $ui.SendButton.Background = & $brushOf $m.send
        $iconBrush = & $brushOf $m.icon
        $ui.SendIcon.Stroke = $iconBrush; $ui.StopIcon.Fill = $iconBrush
    }
    $ui.MessageInput.Add_GotKeyboardFocus({ & $paintInput })
    $ui.MessageInput.Add_LostKeyboardFocus({ & $paintInput })
    # The slash button starts a slash command in the box.
    # It opens a list of commands; choosing one puts it in the box, and
    # Enter sends it to Claude like any message.
    $commands = @(
        @('/compact', 'Shorten the conversation to free up space'),
        @('/clear', 'Start a new conversation'),
        @('/model', 'Choose the model'),
        @('/init', 'Write the project instructions file'),
        @('/code-review', 'Review the current changes'),
        @('/security-review', 'Check the changes for security problems'),
        @('/simplify', 'Clean up the changed code')
    )
    foreach ($command in $commands) {
        $row = New-Object System.Windows.Controls.Button
        $row.Style = $window.FindResource('MenuRow')
        $row.Tag = $command[0]
        $text = New-Object System.Windows.Controls.TextBlock
        $name = New-Object System.Windows.Documents.Run($command[0]); $name.FontWeight = 'SemiBold'
        $about = New-Object System.Windows.Documents.Run('   ' + $command[1]); $about.Foreground = '#FF989898'
        [void]$text.Inlines.Add($name); [void]$text.Inlines.Add($about)
        $row.Content = $text
        $row.Add_Click({
                param($source, $e)
                $ui.SlashMenu.IsOpen = $false
                $ui.MessageInput.Text = "$($source.Tag) "
                [void]$window.Activate(); [void]$ui.MessageInput.Focus()
                $ui.MessageInput.CaretIndex = $ui.MessageInput.Text.Length
            })
        [void]$ui.SlashList.Children.Add($row)
    }
    $ui.SlashButton.Add_Click({ $ui.SlashMenu.IsOpen = $true })

    # The model chip opens Claude's own model list. That list lives in
    # VS Code, so VS Code comes forward and stays there for you to choose.
    $ui.ModelChip.Add_PreviewMouseLeftButtonDown({
            param($source, $e)
            $e.Handled = $true
            if ($script:pending) { return }
            $script:draft = $ui.MessageInput.Text
            $script:stayNext = $true
            $ui.MessageInput.Text = '/model'
            try { & $sendMessage } catch { "$(Get-Date -Format s)  model click: $($_ | Out-String)" | Add-Content -Path $errorLog }
            if (-not $script:pending) { $ui.MessageInput.Text = $script:draft; $script:draft = ''; $script:stayNext = $false }
        })
    # The mode switch ("Auto") can only be changed inside Claude's box, so
    # this takes you there with the cursor in the box.
    $ui.ModeRow.Add_PreviewMouseLeftButtonDown({
            param($source, $e)
            $e.Handled = $true
            try { & $stopClaude 'mode' } catch { "$(Get-Date -Format s)  mode click: $($_ | Out-String)" | Add-Content -Path $errorLog }
        })
    # Microphone: starts Windows voice typing (Win+H) in the message box.
    $ui.MicButton.Add_Click({
            [void]$window.Activate()
            [void]$ui.MessageInput.Focus()
            [MiniPlayer.Native]::keybd_event(0x5B, 0, 0, [UIntPtr]::Zero)   # Windows key down
            [MiniPlayer.Native]::keybd_event(0x48, 0, 0, [UIntPtr]::Zero)   # H down
            [MiniPlayer.Native]::keybd_event(0x48, 0, 2, [UIntPtr]::Zero)   # H up
            [MiniPlayer.Native]::keybd_event(0x5B, 0, 2, [UIntPtr]::Zero)   # Windows key up
            $ui.MessageStatus.Text = 'Speak now. Your words appear in the box; press Enter to send.'
            $ui.MessageStatus.Visibility = 'Visible'
        })

    $colors = @{ working = '#C15BEB'; waiting = '#FFB020'; done = '#2CC069' }
    $labels = @{ working = (Tr 'Claude is working'); waiting = (Tr 'Waiting for you'); done = (Tr 'Done') }

    # Put the player back above every other window, including other
    # "always on top" windows, without taking the keyboard away from you.
    $keepOnTop = {
        param([switch]$Always)
        $handle = (New-Object System.Windows.Interop.WindowInteropHelper $window).Handle
        # The regular refresh brings it forward only when something that is
        # not another player covers it (two players took turns, see Finder).
        if ($handle -ne [IntPtr]::Zero -and -not $Always) {
            $covered = $true
            try { $covered = [MiniPlayer.Finder]::CoveredByOther($handle, 'Mirror for Claude') } catch { }
            if (-not $covered) { return }
        }
        if ($handle -ne [IntPtr]::Zero) {
            # -1 = topmost; 0x13 = keep size, keep position, do not activate
            [void][MiniPlayer.Native]::SetWindowPos($handle, [IntPtr](-1), 0, 0, 0, 0, 0x13)
        }
    }

    # ---- Live sync -------------------------------------------------------
    # Claude writes everything it does (messages, tool calls, results) to a
    # record file as it happens. The player follows the newest record file
    # once a second, so it shows the same thing as the chat in VS Code.
    $projectsRoot = Join-Path $env:USERPROFILE '.claude\projects'
    $live = @{
        path = ''; offset = [long]0; remainder = ''; lastScan = [datetime]::MinValue
        state = 'waiting'; activity = ''; lastChange = Get-Date; toolPending = $false; asking = $false
        claude = ''; user = ''; title = ''; cwd = ''; session = ''
    }

    $findRecord = {
        # A chat picked in the chat list (features: chats.ps1) is followed
        # until another is picked or "Follow newest" is chosen.
        if ($live.pinned) { if ([System.IO.File]::Exists($live.pinned)) { return $live.pinned } else { $live.pinned = '' } }
        $best = ''; $bestTime = [datetime]::MinValue
        if (Test-Path $projectsRoot) {
            foreach ($folder in [System.IO.Directory]::GetDirectories($projectsRoot)) {
                foreach ($file in [System.IO.Directory]::GetFiles($folder, '*.jsonl')) {
                    $time = [System.IO.File]::GetLastWriteTimeUtc($file)
                    if ($time -gt $bestTime) { $best = $file; $bestTime = $time }
                }
            }
        }
        $best
    }

    $leafOf = { param($path) if ("$path") { Split-Path "$path" -Leaf } else { 'a file' } }
    $shorten = { param($text, $max) $t = "$text" -replace '\s+', ' '; if ($t.Length -gt $max) { $t.Substring(0, $max) + '...' } else { $t } }

    # Turns a tool call into a short plain sentence.
    $describeTool = {
        param($name, $in)
        if ($name -eq 'Bash' -or $name -eq 'PowerShell') {
            if ("$($in.description)") { return "$($in.description)" } else { return (Tr 'Running a command') }
        }
        if ($name -eq 'Read') { return 'Reading ' + (& $leafOf $in.file_path) }
        if ($name -eq 'Edit') { return 'Editing ' + (& $leafOf $in.file_path) }
        if ($name -eq 'Write') { return 'Writing ' + (& $leafOf $in.file_path) }
        if ($name -eq 'Grep') { return 'Searching the code for "' + (& $shorten $in.pattern 40) + '"' }
        if ($name -eq 'Glob') { return (Tr 'Looking for files') }
        if ($name -eq 'Agent') { return (Tr 'Helper agent:') + ' ' + (& $shorten $in.description 60) }
        if ($name -eq 'AskUserQuestion') { return (Tr 'Asking you a question in VS Code') }
        if ($name -eq 'ToolSearch') { return (Tr 'Loading a tool') }
        if ($name -eq 'Skill') { return (Tr 'Using the skill {x}').Replace('{x}', "$($in.skill)") }
        if ($name -like 'mcp__*') {
            $parts = $name -split '__'
            $server = ($parts[1] -replace '^claude_ai_', '') -replace '_', ' '
            $what = if ("$($in.description)") { & $shorten $in.description 70 } else { $parts[2] -replace '_', ' ' }
            return "${server}: $what"
        }
        return (Tr 'Using {x}').Replace('{x}', "$name")
    }

    $addStep = {
        param($text, $when)
        if (-not $text -or $text -eq $script:lastStep) { return }
        if ($script:lastStep) { $script:recent.Insert(0, "$($script:lastStepTime)  $($script:lastStep)") }
        while ($script:recent.Count -gt 12) { $script:recent.RemoveAt(12) }
        $script:lastStep = $text
        $script:lastStepTime = $when
    }

    $cleanText = {
        param($text)
        $t = "$text" -replace '\*\*', '' -replace '`', '' -replace '\[([^\]]+)\]\([^)]+\)', '$1' -replace '(?m)^#+\s*', ''
        if ($t.Length -gt 4000) { $t = $t.Substring(0, 4000) + '...' }
        $t.Trim()
    }

    # Reads one entry of the record. This reader is many times quicker than
    # PowerShell's own, so entries of any size are read properly: long
    # results show their first lines, and a message with a pasted picture is
    # no longer skipped. A picture inside an entry is a very long run of
    # letters the player has no use for; it is taken out before reading.
    $jsonReader = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $jsonReader.MaxJsonLength = [int]::MaxValue; $jsonReader.RecursionLimit = 400
    $pictureData = New-Object regex '"(data|signature)":"[A-Za-z0-9+/=_-]{400,}"', 'Compiled'
    $readEntry = {
        param($line)
        if ($line.Length -gt 20000) { $line = $pictureData.Replace($line, '"$1":""') }
        , $jsonReader.DeserializeObject($line)
    }
    # What you typed, without the notes Claude Code adds around it (which
    # file is open in the editor, what is selected there, reminders).
    $wrapperRx = New-Object regex '<(ide_opened_file|ide_selection|system-reminder)>[\s\S]*?</\1>', 'Compiled'
    $typedText = { param($text) [regex]::Replace($wrapperRx.Replace("$text", ''), '</?pasted_content[^>]*>', '') }

    $processLine = {
        param($line)
        if ($line.Length -gt 12000000) {
            # An entry this large is only ever a result with several pictures.
            if ($line.Contains('"tool_result"')) {
                $live.state = 'working'; $live.activity = Tr 'Thinking about the result'; $live.toolPending = $false; $live.asking = $false
                # Its step is finished all the same (the dot turns green).
                foreach ($m in [regex]::Matches($line.Substring(0, 4000), '"tool_use_id":"([^"]+)"')) { & $finishTool $m.Groups[1].Value '(large result, shown in VS Code)'; & $releaseHeld $m.Groups[1].Value }
            }
            return
        }
        try { $entry = & $readEntry $line } catch { return }
        if (-not ($entry -is [System.Collections.IDictionary])) { return }
        if ($featOnEntry) { try { & $featOnEntry $entry } catch { } }
        if (-not $script:loadingHistory -and "$($entry.type)" -eq 'assistant') { & $dropEarly }
        # How long after Claude wrote this line the player read it, noted in
        # lag.log, to show where a delay comes from when the player seems to
        # run behind VS Code.
        if (-not $script:loadingHistory -and "$($entry.timestamp)") {
            try {
                $written = [datetime]::Parse("$($entry.timestamp)", [cultureinfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::AdjustToUniversal)
                $late = [int]([datetime]::UtcNow - $written).TotalMilliseconds
                [System.IO.File]::AppendAllText($lagLog, "$(Get-Date -Format HH:mm:ss.fff)  $late ms  $($entry.type)" + "`r`n", [System.Text.Encoding]::ASCII)
            } catch { }
        }
        if ("$($entry.cwd)") { $live.cwd = "$($entry.cwd)" }
        if ("$($entry.sessionId)") { $live.session = "$($entry.sessionId)" }
        if ("$($entry.permissionMode)") {
            $modes = @{ auto = 'Auto'; default = 'Manual'; acceptEdits = 'Accept edits'; plan = 'Plan'; bypassPermissions = 'Bypass permissions' }
            $live.mode = if ($modes.ContainsKey("$($entry.permissionMode)")) { $modes["$($entry.permissionMode)"] } else { "$($entry.permissionMode)" }
        }
        if ("$($entry.message.model)" -match '^claude-([a-z]+)-(\d+)-(\d+)') {
            $live.model = $Matches[1].Substring(0, 1).ToUpper() + $Matches[1].Substring(1) + " $($Matches[2]).$($Matches[3])"
        }
        if ("$($entry.effort)") { $live.effort = "$($entry.effort)".Substring(0, 1).ToUpper() + "$($entry.effort)".Substring(1) }
        # Words Claude has produced in this turn, counted in tokens.
        # How full the conversation space is: everything Claude had to read
        # for its latest piece of work.
        $usage = $entry.message.usage
        if ($usage -and $usage.input_tokens -ne $null) {
            $live.context = [long]$usage.input_tokens + [long]$usage.cache_read_input_tokens + [long]$usage.cache_creation_input_tokens
        }
        $used = $entry.message.usage.output_tokens
        if ($used -and "$($entry.message.id)") {
            if (-not $live.turnTokens) { $live.turnTokens = @{} }
            $live.turnTokens["$($entry.message.id)"] = [int]$used
            $live.lastTokens = [int]$used
        }
        if ($entry.type -eq 'ai-title') { $live.title = "$($entry.aiTitle)"; return }
        # A name you gave the chat yourself comes before the automatic one.
        if ($entry.type -eq 'custom-title') { $live.customTitle = "$($entry.customTitle)"; return }
        if ($entry.type -eq 'system') {
            # "Can't reach the API server": shown as a grey note, as in VS
            # Code, so a pause has a visible reason. Repeats are shown once.
            if ("$($entry.subtype)" -eq 'api_error' -and "$($entry.error.formatted)") {
                $trouble = "$($entry.error.formatted)"
                $newest = if ($script:chat.Count) { $script:chat[$script:chat.Count - 1] } else { $null }
                if (-not $newest -or $newest.text -ne $trouble) { [void]$script:chat.Add(@{ kind = 'thought'; text = $trouble }); & $trimChat; & $touchRow ($script:chat.Count - 1) }
            }
            return
        }
        if ($entry.type -eq 'queue-operation') {
            # Claude's record notes a waiting message the moment it is sent,
            # but without its words. Counting these lets the player show that
            # a message typed in VS Code is waiting, before Claude reads it.
            if (-not $script:loadingHistory) {
                if ("$($entry.operation)" -eq 'enqueue') { $script:waitingInRecord++ }
                else {
                    $script:waitingInRecord = [Math]::Max(0, $script:waitingInRecord - 1)
                    # Never more commands remembered than messages waiting.
                    while ($script:queuedCommands.Count -gt $script:waitingInRecord) { $script:queuedCommands.RemoveAt(0) }
                }
                & $renderQueue
            }
            return
        }
        if ($entry.isSidechain) { return }
        # Entries Claude Code writes for itself in your name (the note that
        # goes with a picture it read, a skill's text, the summary after
        # /compact) are not messages you typed and do not start a new turn.
        if ($entry.isMeta -or $entry.isCompactSummary) { return }
        if ($entry.attachment -and "$($entry.attachment.type)" -eq 'queued_command') {
            # A message you sent while Claude was busy.
            $queued = ''; $pictures = 0
            foreach ($block in @($entry.attachment.prompt)) {
                if ($block -is [string]) { $queued += "$block " } elseif ($block.type -eq 'text') { $queued += "$($block.text) " } elseif ($block.type -eq 'image') { $pictures++ }
            }
            # A message sent with an attachment arrives wrapped in a tag; the
            # words inside are yours. Without this the message would not be
            # recognised as the one waiting below, and would stay there.
            $queued = & $typedText $queued
            # (A note from Claude Code itself, such as a finished background
            # task, starts with a tag and is not a message of yours.)
            if (($queued.Trim() -and -not $queued.TrimStart().StartsWith('<')) -or (-not $queued.Trim() -and $pictures)) {
                $live.user = & $shorten $queued 300
                $sentAt = ''; $sentDay = $null
                if ("$($entry.timestamp)") { try { $sentDay = ([datetime]$entry.timestamp).ToLocalTime(); $sentAt = $sentDay.ToString('h:mm tt') } catch { } }
                & $addChat 'user' $queued.Trim() $sentAt $pictures $sentDay
                $live.turnTokens = @{}; $live.lastTokens = 0
            }
            return
        }
        $when = ''; $clock = ''; $stamp = $null
        $before = $live.prevStamp
        if ("$($entry.timestamp)") {
            try { $stamp = ([datetime]$entry.timestamp).ToLocalTime(); $when = $stamp.ToString('HH:mm'); $clock = $stamp.ToString('h:mm tt') } catch { }
        }

        if ($stamp -and $entry.type -in 'user', 'assistant') { $live.prevStamp = $stamp }
        if ($entry.type -eq 'assistant') {
            foreach ($block in @($entry.message.content)) {
                if ($block.type -eq 'thinking') {
                    $live.activity = 'Thinking'; $live.toolPending = $false
                    # "Thought for 4s", as Claude's panel: the record's own
                    # thinkingDurationMs (older records: the time since the
                    # entry before it). One reply's thinking pieces (an empty
                    # one holding the time, then the summary) make ONE row.
                    $ms = 0.0
                    if ($null -ne $entry.thinkingDurationMs) { $ms = [double]$entry.thinkingDurationMs }
                    elseif ($before -and $stamp) { $ms = ($stamp - $before).TotalMilliseconds }
                    $msgId = "$($entry.message.id)"
                    $last = if ($script:chat.Count) { $script:chat[$script:chat.Count - 1] } else { $null }
                    $same = $last -and $last.kind -eq 'thought' -and $msgId -and $last.msg -eq $msgId
                    if ($same) { $ms += [double]$last.ms }
                    $took = [int][Math]::Round($ms / 1000)
                    $label = if ($took -lt 3600) { (Tr 'Thought for {n}s').Replace('{n}', "$([Math]::Max(1, $took))") } else { Tr 'Thought' }
                    if ($same) { $last.ms = $ms; $last.text = $label; & $touchRow ($script:chat.Count - 1) }
                    else { [void]$script:chat.Add(@{ kind = 'thought'; text = $label; ms = $ms; msg = $msgId }); & $trimChat; & $touchRow ($script:chat.Count - 1) }
                }
                elseif ($block.type -eq 'tool_use') {
                    $live.activity = & $describeTool "$($block.name)" $block.input
                    $live.toolPending = $true
                    $live.asking = ($block.name -eq 'AskUserQuestion')
                    # Which question Claude's record is waiting on, to know later
                    # that it was answered (here or in VS Code).
                    if ($live.asking) { $script:askId = "$($block.id)"; $script:askText = "$(@($block.input.questions)[0].question)" }
                    # (When the helper already handed over this question, its copy is kept.)
                    if ($live.asking -and -not $script:hookId) { $script:question = $block.input; $script:questionDrawn = $false; $script:qState = $null; $script:answerSentAt = $null; $script:answered = $false }
                    & $addStep $live.activity $when
                    # Name, plain description and the command or file, as in VS Code.
                    $in = $block.input
                    $toolName = "$($block.name)"
                    $shownIn = ''
                    if ("$($in.command)") { $shownIn = "$($in.command)" }
                    elseif ("$($in.file_path)") { $shownIn = "$($in.file_path)" }
                    elseif ("$($in.pattern)") { $shownIn = "$($in.pattern)" }
                    elseif ("$($in.query)") { $shownIn = "$($in.query)" }
                    $shownIn = (@($shownIn -split "`r?`n" | Select-Object -First 4 | ForEach-Object { if ($_.Length -gt 220) { $_.Substring(0, 220) } else { $_ } })) -join "`n"
                    $about = $live.activity
                    if ($toolName -like 'mcp__*') { $toolName = (($toolName -split '__')[1] -replace '^claude_ai_', '') -replace '_', ' ' }
                    $note = ''
                    if ($toolName -eq 'Edit') {
                        $change = @("$($in.new_string)" -split "`n").Count - @("$($in.old_string)" -split "`n").Count
                        $note = if ($change -gt 0) { "Added $change line$(if ($change -ne 1) { 's' })" }
                        elseif ($change -lt 0) { "Removed $(-$change) line$(if ($change -ne -1) { 's' })" } else { 'Modified' }
                    }
                    $preview = ''
                    if ($toolName -eq 'Write') {
                        $count = @("$($in.content)" -split "`n").Count; $note = "$count line$(if ($count -ne 1) { 's' })"
                        $preview = (@("$($in.content)" -split "`r?`n" | Select-Object -First 4 | ForEach-Object { if ($_.Length -gt 220) { $_.Substring(0, 220) } else { $_ } })) -join "`n"
                    }
                    & $addTool "$($block.id)" $toolName $about $shownIn $note $preview
                    # The whole command, for the copy button on its IN box (as
                    # in VS Code, which copies all of it, not the 4 lines shown).
                    if ("$($in.command)") { $made = $script:tools["$($block.id)"]; if ($made) { $made.fullInput = "$($in.command)" } }
                    if ($toolName -eq 'Edit') {
                        $cut = { param($text) , @("$text" -split "`r?`n" | Select-Object -First 9 | ForEach-Object { if ($_.Length -gt 200) { $_.Substring(0, 200) } else { $_ } }) }
                        $edited = $script:chat[$script:chat.Count - 1]
                        $edited.oldLines = & $cut $in.old_string
                        $edited.newLines = & $cut $in.new_string
                    }
                }
                elseif ($block.type -eq 'text' -and "$($block.text)".Trim()) {
                    $live.claude = & $cleanText $block.text
                    $words = "$($block.text)".Trim()
                    if ($words.Length -gt 8000) { $words = $words.Substring(0, 8000) + '...' }
                    $script:entryMeta = @{ uuid = "$($entry.uuid)"; mid = "$($entry.message.id)"; iso = "$($entry.timestamp)" }
                    & $addChat 'claude' $words $clock
                    $script:entryMeta = $null
                    $live.toolPending = $false
                }
            }
            # A turn also ends with an entry Claude Code writes itself (an
            # error message, "No response requested."): those carry the model
            # name "<synthetic>" and the stop reason "stop_sequence". Without
            # them the player kept showing "working" with nothing running.
            if ($entry.message.stop_reason -in 'end_turn', 'stop_sequence' -or "$($entry.message.model)" -eq '<synthetic>') {
                $live.state = 'waiting'; $live.activity = Tr 'Finished. Your turn.'; $live.asking = $false
                # Nothing can still be waiting in Claude's record once the turn
                # is over: a waiting message starts the next turn at once.
                if ($script:waitingInRecord) { $script:waitingInRecord = 0; & $renderQueue }
                $script:queuedCommands.Clear()
            }
            elseif ($live.asking) { $live.state = 'waiting' }
            else { $live.state = 'working' }
        }
        elseif ($entry.type -eq 'user') {
            $content = $entry.message.content
            $text = ''; $hasResult = $false; $pictures = 0
            if ($content -is [string]) { $text = $content }
            else {
                foreach ($block in @($content)) {
                    if ($block.type -eq 'text') { $text += "$($block.text) " }
                    elseif ($block.type -eq 'image') { $pictures++ }
                    elseif ($block.type -eq 'tool_result') {
                        $hasResult = $true
                        & $releaseHeld "$($block.tool_use_id)"
                        # First lines of the result, for the OUT line of the step.
                        $result = ''
                        if ($block.content -is [string]) { $result = $block.content }
                        else { foreach ($piece in @($block.content)) { if ($piece.type -eq 'text') { $result += "$($piece.text)`n" } elseif ($piece.type -eq 'image') { $result += "(picture)`n" } } }
                        & $finishTool "$($block.tool_use_id)" $result ([bool]$block.is_error)
                    }
                }
            }
            # What you typed, without the notes Claude Code adds around it.
            # (A message sent while a file was open in the editor starts with
            # such a note; it used to hide the whole message.)
            $text = & $typedText $text
            if ($hasResult) {
                $live.state = 'working'; $live.activity = Tr 'Thinking about the result'; $live.toolPending = $false; $live.asking = $false
            }
            elseif ($text.Trim() -match '^\[Request interrupted') {
                # Claude's panel (Cp map): "... by user for tool use]" is "Tool interrupted".
                $cut = if ($text.Trim() -match 'for tool use\]') { 'Tool interrupted' } else { 'Interrupted' }
                [void]$script:chat.Add(@{ kind = 'interrupted'; text = $cut }); & $trimChat; & $touchRow ($script:chat.Count - 1)
                $live.state = 'waiting'; $live.activity = Tr 'Interrupted. Your turn.'; $live.toolPending = $false; $live.asking = $false
            }
            elseif (($text.Trim() -and -not $text.TrimStart().StartsWith('<')) -or (-not $text.Trim() -and $pictures)) {
                $live.user = & $shorten $text 300
                # The whole text goes in: it is compared with the copy the
                # player showed when you sent it, and shortened after that.
                $script:entryMeta = @{ uuid = "$($entry.uuid)"; iso = "$($entry.timestamp)" }
                & $addChat 'user' $text.Trim() $clock $pictures $stamp
                $script:entryMeta = $null
                $live.turnTokens = @{}; $live.lastTokens = 0
                $live.state = 'working'; $live.activity = Tr 'Reading your message'; $live.toolPending = $false; $live.asking = $false
            }
        }
    }

    # Shows another conversation in place of the one in view.
    # The record being followed is opened once and kept open. (Opening it
    # again for every look, several times a second, could be held up by
    # Windows for almost half a second each time while Claude was writing
    # to it: the main reason the player felt slow.)
    $closeRecord = { if ($live.stream) { try { $live.stream.Dispose() } catch { }; $live.stream = $null } }
    $switchRecord = {
        param($path)
        & $closeRecord
        $live.path = $path; $live.seenLength = [long]-1; $live.title = ''; $live.customTitle = ''; $live.claude = ''; $live.user = ''
        # Nothing is carried over from the chat shown before; the new one's
        # own entries say whether Claude is working in it.
        $live.state = 'waiting'; $live.activity = ''; $live.toolPending = $false; $live.asking = $false; $live.prevStamp = $null
        $live.model = $null; $live.effort = $null; $live.context = 0; $live.turnTokens = @{}; $live.lastTokens = 0
        # Changing to another chat is not "Claude has finished": no sound.
        $script:lastState = ''
        if ($featReset) { try { & $featReset } catch { } }
        $script:recent.Clear(); $script:lastStep = ''; $script:lastStepTime = ''
        # The earlier conversation appears at once, not written out.
        $script:chat.Clear(); $script:tools.Clear(); $script:typingItem = $null; $script:chatDirty = $true; $script:forceFull = $true; & $wake
        $script:queued.Clear(); $script:queuedCommands.Clear(); $script:waitingInRecord = 0; & $renderQueue
        $script:loadingHistory = $true
        # Start a little before the end to pick up the recent history.
        $length = if (Test-Path $path) { (New-Object System.IO.FileInfo $path).Length } else { [long]0 }
        $live.offset = [Math]::Max([long]0, $length - 600000)
        $live.skipFirst = ($live.offset -gt 0)
    }

    # A session that was just opened has no record file until its first
    # message. start.ps1 (run by Claude when a session starts) notes it in
    # bridge\session.json, so the player can show the empty new conversation
    # straight away instead of staying on the earlier one.
    $sessionSignal = Join-Path $dir 'bridge\session.json'
    $hasContent = { param($path) (Test-Path $path) -and (New-Object System.IO.FileInfo $path).Length -gt 0 }
    $checkNewSession = {
        $stamp = [System.IO.File]::GetLastWriteTimeUtc($sessionSignal)
        if ($stamp -eq $live.signalStamp) { return }
        $live.signalStamp = $stamp
        # A chat picked in the chat list stays in view.
        if ($live.pinned) { return }
        # An old note (the player was closed when it was written) is ignored.
        if (((Get-Date).ToUniversalTime() - $stamp).TotalSeconds -gt 60) { return }
        try { $signal = Get-Content $sessionSignal -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return }
        $path = "$($signal.transcript)"
        # A session that already has a conversation (resumed, compacted) is
        # followed the usual way, by its record file.
        if (-not $path -or $path -eq $live.path -or (& $hasContent $path)) { return }
        $live.newSession = @{ path = $path; time = $stamp; before = $live.path; beforeBusy = ($live.state -eq 'working') }
        & $switchRecord $path
        $script:loadingHistory = $false
        $live.state = 'waiting'; $live.activity = ''; $live.toolPending = $false; $live.asking = $false
        $live.context = 0; $live.turnTokens = @{}; $live.lastTokens = 0; $live.lastChange = Get-Date
        $live.session = "$($signal.session)"
        if ("$($signal.cwd)") { $live.cwd = "$($signal.cwd)" }
    }

    $script:liveLooks = 0
    $readLive = {
        # (A newly opened chat is looked for at every fourth look: about
        # three times a second.)
        if (($script:liveLooks++ % 4) -eq 0) { & $checkNewSession }
        # Every 5 seconds, check which session is the active one.
        if (([datetime]::Now - $live.lastScan).TotalSeconds -ge 5) {
            $live.lastScan = [datetime]::Now
            $newest = & $findRecord
            $new = $live.newSession
            if ($new) {
                if (& $hasContent $new.path) { $live.newSession = $null }
                else {
                    # The empty new conversation stays in view until another
                    # session is used after it was opened. The session shown
                    # before, if Claude was still working in it, does not
                    # count for ten minutes: it writes without being used.
                    $used = $newest -and [System.IO.File]::GetLastWriteTimeUtc($newest) -gt $new.time.AddSeconds(3)
                    $age = ((Get-Date).ToUniversalTime() - $new.time).TotalMinutes
                    if ($used -and $newest -eq $new.before -and $new.beforeBusy -and $age -lt 10) { $used = $false }
                    if ($used) { $live.newSession = $null } else { $newest = '' }
                }
            }
            if ($newest -and $newest -ne $live.path) {
                # A chat Claude is busy in right now is not left for another
                # one that also happens to be writing. (With two chats active
                # the player used to jump between them every five seconds,
                # drawing everything again each time.)
                $busyHere = $live.path -and $live.state -eq 'working' -and ((Get-Date) - $live.lastChange).TotalSeconds -lt 20 -and -not $live.pinned
                if (-not $busyHere) { & $switchRecord $newest }
            }
            # The record was deleted or replaced: let go of it and look again.
            if ($live.stream) {
                $onDisk = [long]-1
                try { if ([System.IO.File]::Exists($live.path)) { $onDisk = (New-Object System.IO.FileInfo $live.path).Length } } catch { }
                if ($onDisk -lt 0 -or $onDisk -lt $live.offset) { & $closeRecord; $live.offset = 0; $live.seenLength = [long]-1; $live.skipFirst = $false }
            }
        }
        if (-not $live.path) { return }
        if (-not $live.stream) {
            if (-not [System.IO.File]::Exists($live.path)) { return }
            $live.stream = New-Object System.IO.FileStream($live.path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, ([System.IO.FileShare]'ReadWrite, Delete'), 4096)
        }
        $length = $live.stream.Length
        if ($length -lt $live.offset) { $live.offset = 0; $live.skipFirst = $false; $live.seenLength = [long]-1 }
        # Nothing new since the last look.
        if ($length -eq $live.seenLength) { return }
        $live.seenLength = $length
        $want = [int]($length - $live.offset)
        if ($want -le 0) { return }
        $buffer = [byte[]]::new($want)
        $live.stream.Position = $live.offset
        $read = 0
        while ($read -lt $want) { $got = $live.stream.Read($buffer, $read, $want - $read); if ($got -le 0) { break }; $read += $got }
        # Whole lines only. The last piece may be an entry Claude is still
        # writing; it stays in the file and is read again when it is finished.
        # (Cut by bytes, not letters, so a letter that takes several bytes is
        # never split in two.)
        $cut = if ($read -gt 0) { [Array]::LastIndexOf($buffer, [byte]10, $read - 1) } else { -1 }
        $before = $script:lastStep
        if ($cut -ge 0) {
            $lines = [System.Text.Encoding]::UTF8.GetString($buffer, 0, $cut + 1).Split([char]10)
            $live.offset += $cut + 1
            $first = 0
            if ($live.skipFirst) { $first = 1; $live.skipFirst = $false }
            for ($i = $first; $i -lt $lines.Count; $i++) {
                # One entry that cannot be handled must not take the rest of the
                # batch with it (the place in the file has already moved on).
                if ($lines[$i].Trim()) {
                    try { & $processLine $lines[$i] }
                    catch { try { "$(Get-Date -Format s)  reading an entry: $_" | Add-Content -Path $errorLog } catch { } }
                }
            }
        }
        # The newest entry may have no line break after it yet. If it is
        # already complete, use it now instead of one step late.
        $rest = $read - ($cut + 1)
        if ($rest -gt 1 -and $rest -le 30000 -and -not $live.skipFirst -and $buffer[$read - 1] -eq 125) {
            $tail = [System.Text.Encoding]::UTF8.GetString($buffer, $cut + 1, $rest)
            $complete = $true
            try { [void](& $readEntry $tail) } catch { $complete = $false }
            if ($complete) {
                $live.offset += $rest
                try { & $processLine $tail } catch { }
            }
        }
        # The first read after starting brings in the recent history. Only the
        # last forty steps of it are kept: drawing more made the player take
        # two seconds and more to appear.
        if ($script:loadingHistory -and $script:chat.Count -gt 40) {
            $script:chat.RemoveRange(0, $script:chat.Count - 40); $script:chatDirty = $true; $script:forceFull = $true
        }
        $script:loadingHistory = $false
        $live.lastChange = [System.IO.File]::GetLastWriteTime($live.path)
        if ($script:lastStep -ne $before) {
            # Saved to a file so the list survives closing the player.
            @{ lastStep = $script:lastStep; lastStepTime = $script:lastStepTime; recent = @($script:recent) } |
                ConvertTo-Json | Set-Content -Path $historyPath -Encoding UTF8
        }
    }

    # ---- Live words --------------------------------------------------------
    # Claude Code saves a reply to its record only when the whole step is
    # finished, seconds after VS Code began showing it (see lag.log). To show
    # it sooner, a helper running beside the player reads the last few
    # messages straight from VS Code's window, through the route Windows
    # offers screen readers (about 15 ms a read).
    #
    # That view is not always up to date: on 2026-10-12 it stayed frozen on
    # an old line for ten minutes. So nothing from it is shown unless it is
    # proved current: the newest step the record holds must be found in it,
    # and only what comes after that step is used. A stale view never holds
    # the newest step, so it is never shown; the player then behaves exactly
    # as it does without the helper.
    $liveWords = [hashtable]::Synchronized(@{ want = $false; leaf = ''; items = @(); version = 0; stop = $false; beat = $null; finds = 0; findMs = 0; found = $false; gen = 0 })
    # Helpers that were replaced, kept until they have ended so their
    # memory and thread can be given back.
    $script:oldHelpers = New-Object System.Collections.ArrayList
    $liveReader = {
        # The helper's work is done in C#, compiled once per player (about
        # 1 s, here on the helper's own thread, not the window's). Written in
        # PowerShell it cost 7.6 ms of processor every 40 ms (17.6% of a core
        # while Claude worked, 2026-11-06), most of it PowerShell going
        # through the pieces; the rules below are the same as they were.
        Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
        if (-not ('MiniPlayerLive.Reader' -as [type])) {
            Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase -TypeDefinition @'
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Threading;
using System.Windows.Automation;

namespace MiniPlayerLive {
    public static class Reader {
        static bool Same(string a, string b) { return string.Equals(a, b, StringComparison.OrdinalIgnoreCase); }
        static bool Has(string a, string part) { return (a ?? "").IndexOf(part, StringComparison.OrdinalIgnoreCase) >= 0; }
        static int Int(object o) { try { return Convert.ToInt32(o); } catch { return 0; } }
        static bool Flag(object o) { try { return Convert.ToBoolean(o); } catch { return false; } }
        static string Str(object o) { return o == null ? "" : o.ToString(); }
        // A piece the old search (FindAll, FindFirst) saw: it looks in the
        // "control" view, which leaves out, for example, the words inside a
        // file step's link. Those words must stay out: the early rows match
        // a step by these pieces.
        static bool Seen(AutomationElement e, ControlType type) {
            if (e.Cached.ControlType != type) return false;
            try { return (bool)e.GetCachedPropertyValue(AutomationElement.IsControlElementProperty); } catch { return true; }
        }

        // The pieces under a fetched element in reading order (the order
        // FindAll gives), the element itself first when self.
        static List<AutomationElement> InOrder(AutomationElement top, bool self) {
            var all = new List<AutomationElement>();
            var stack = new Stack<AutomationElement>();
            if (self) stack.Push(top); else PushKids(stack, top);
            while (stack.Count > 0) { var e = stack.Pop(); all.Add(e); PushKids(stack, e); }
            return all;
        }
        static void PushKids(Stack<AutomationElement> stack, AutomationElement e) {
            AutomationElementCollection kids = null;
            try { kids = e.CachedChildren; } catch { }
            if (kids == null) return;
            for (int k = kids.Count - 1; k >= 0; k--) if (kids[k] != null) stack.Push(kids[k]);
        }
        static List<AutomationElement> Kids(AutomationElement e) {
            var list = new List<AutomationElement>();
            AutomationElementCollection kids = null;
            try { kids = e.CachedChildren; } catch { }
            if (kids != null) foreach (AutomationElement k in kids) if (k != null) list.Add(k);
            return list;
        }

        // One message of the view, as the player uses it.
        public static Hashtable Item(AutomationElement message, string label, bool fullReply) {
            string text = ""; string[] parts = new string[0];
            if (fullReply) {
                // The newest reply, in full. Its words sit in the group that
                // is not the time stamp line; each child of that group is
                // one paragraph, list, table or code block.
                var blocks = new List<string>();
                foreach (var part in Kids(message)) {
                    if (part.Cached.ControlType == ControlType.Group && !(part.Cached.ClassName ?? "").StartsWith("line", StringComparison.OrdinalIgnoreCase)) {
                        foreach (var block in Kids(part)) {
                            var words = new StringBuilder();
                            foreach (var piece in InOrder(block, true)) if (Seen(piece, ControlType.Text)) words.Append(piece.Cached.Name);
                            string w = words.ToString().Trim();
                            if (w.Length > 0) blocks.Add(w);
                        }
                    }
                }
                text = string.Join("\n\n", blocks.ToArray());
            } else {
                // Any other message: its first words, enough to recognise it.
                var some = new List<string>();
                foreach (var piece in InOrder(message, true)) {
                    if (Seen(piece, ControlType.Text)) { some.Add(piece.Cached.Name); if (some.Count >= 8) break; }
                }
                text = string.Join(" ", some.ToArray());
                parts = some.ToArray();
            }
            string cls = message.Cached.ClassName ?? "";
            string state = Has(cls, "dotFailure") ? "failed" : Has(cls, "dotSuccess") ? "done" : Has(cls, "dotProgress") ? "running" : "";
            // A file step names its file in a link, not in plain text.
            string link = "";
            if (Same(label, "Claude, Read") || Same(label, "Claude, Edit") || Same(label, "Claude, Write")) {
                foreach (var piece in InOrder(message, false)) if (Seen(piece, ControlType.Hyperlink)) { link = piece.Cached.Name ?? ""; break; }
            }
            var item = new Hashtable(StringComparer.OrdinalIgnoreCase);
            item["label"] = label; item["text"] = text; item["parts"] = parts; item["state"] = state; item["link"] = link;
            return item;
        }

        public static void Run(Hashtable shared) {
            var walker = TreeWalker.RawViewWalker;
            var isConversation = new PropertyCondition(AutomationElement.NameProperty, "Claude Code conversation");
            // What one request brings: a message and everything inside it
            // (the raw tree, as the walker and FindAll see it). Each request
            // costs about 1.5 ms however much it brings, and nearly always
            // only the newest message changes. So every 40 ms only the newest
            // message is read; the ones before it are read again only when a
            // new message has come, or every 250 ms (an earlier step that
            // finishes; the record brings that 0.1 to 0.3 s after it anyway).
            var whole = new CacheRequest();
            whole.Add(AutomationElement.NameProperty); whole.Add(AutomationElement.ClassNameProperty);
            whole.Add(AutomationElement.ControlTypeProperty); whole.Add(AutomationElement.RuntimeIdProperty);
            whole.Add(AutomationElement.IsControlElementProperty);
            whole.TreeScope = TreeScope.Element | TreeScope.Descendants;
            whole.TreeFilter = Automation.RawViewCondition;
            AutomationElement container = null;
            DateTime lookedAt = DateTime.MinValue, foundAt = DateTime.MinValue, wholeAt = DateTime.MinValue;
            string lastSeen = ""; int empty = 0;
            List<Hashtable> rest = null; string restAfter = null;
            // A helper that was replaced (it got stuck) ends as soon as it is
            // free again, instead of reading VS Code next to its replacement.
            int myGen = Int(shared["gen"]);
            while (!Flag(shared["stop"]) && Int(shared["gen"]) == myGen) {
                bool busy = Flag(shared["want"]);
                shared["beat"] = DateTime.Now;
                try {
                    // After "Reload Window" the old panel can stay readable but
                    // frozen, or empty (2026-10-12: nothing came through for
                    // minutes). So the panel is looked up afresh every 15 s
                    // while Claude works, and at once when it reads as empty.
                    if (container != null && busy && ((DateTime.Now - foundAt).TotalSeconds > 15 || empty >= 10)) { container = null; lookedAt = DateTime.MinValue; empty = 0; }
                    // Still there? (The panel may have been closed or reloaded.)
                    if (container != null) { try { GC.KeepAlive(container.Current.Name); } catch { container = null; } }
                    if (container == null && (DateTime.Now - lookedAt).TotalSeconds > 4) {
                        lookedAt = DateTime.Now;
                        string leaf = Str(shared["leaf"]);
                        IntPtr pick = IntPtr.Zero, first = IntPtr.Zero;
                        foreach (var p in Process.GetProcessesByName("Code")) {
                            try {
                                if (p.MainWindowHandle == IntPtr.Zero || !Has(p.MainWindowTitle, "Visual Studio Code")) continue;
                                if (first == IntPtr.Zero) first = p.MainWindowHandle;
                                if (leaf.Length > 0 && pick == IntPtr.Zero && Has(p.MainWindowTitle, leaf)) pick = p.MainWindowHandle;
                            } catch { } finally { p.Dispose(); }
                        }
                        if (pick == IntPtr.Zero) pick = first;
                        if (pick != IntPtr.Zero) container = AutomationElement.FromHandle(pick).FindFirst(TreeScope.Descendants, isConversation);
                        foundAt = DateTime.Now; rest = null;
                        shared["finds"] = Int(shared["finds"]) + 1;
                        shared["findMs"] = (int)(DateTime.Now - lookedAt).TotalMilliseconds;
                        shared["found"] = container != null;
                    }
                    if (container != null && !busy) {
                        // Claude is idle: one light touch, which keeps VS Code
                        // answering these requests (it stops when nobody asks).
                        walker.GetLastChild(container);
                    } else if (container != null) {
                        var items = new List<Hashtable>();
                        bool readAll = rest == null || (DateTime.Now - wholeAt).TotalMilliseconds >= 250;
                        bool replyRead = false; string newestId = null; int looked = 0;
                        var message = walker.GetLastChild(container, whole);
                        while (message != null && items.Count < 4 && looked < 6) {
                            looked++;
                            string label = message.Cached.Name ?? "";
                            if (label.Length > 0) {
                                bool fullReply = Same(label, "Claude") && !replyRead;
                                if (fullReply) replyRead = true;
                                items.Add(Item(message, label, fullReply));
                                if (items.Count == 1) {
                                    object id = message.GetCachedPropertyValue(AutomationElement.RuntimeIdProperty);
                                    newestId = id is int[] ? string.Join(".", Array.ConvertAll((int[])id, x => x.ToString())) : Str(id);
                                    if (!readAll) {
                                        // The newest message is the one read last time,
                                        // so the ones before it are as they were then.
                                        if (newestId == restAfter) { foreach (var old in rest) if (items.Count < 4) items.Add(old); break; }
                                        readAll = true;
                                    }
                                }
                            }
                            message = walker.GetPreviousSibling(message, whole);
                        }
                        if (readAll) {
                            wholeAt = DateTime.Now; restAfter = newestId;
                            rest = items.Count > 0 ? items.GetRange(1, items.Count - 1) : null;
                        }
                        if (items.Count > 0) empty = 0; else empty++;
                        var seen = new StringBuilder();
                        foreach (var one in items) seen.Append(one["label"]).Append('|').Append(one["state"]).Append('|').Append(one["text"]).Append('|').Append(one["link"]).Append('\n');
                        string now = seen.ToString();
                        if (now != lastSeen && Int(shared["gen"]) == myGen) {
                            lastSeen = now;
                            shared["items"] = items.ToArray();
                            shared["version"] = Int(shared["version"]) + 1;
                        }
                    }
                } catch { container = null; }
                // (150 ms until 2026-10-12: a new step then showed up to 0.15 s
                // after VS Code, however fast the rest was.)
                int wait = busy ? 40 : 4000;
                // A long wait is cut short when the player asks for words again
                // or wants the helper to end.
                for (int slept = 0; slept < wait && !Flag(shared["stop"]) && Int(shared["gen"]) == myGen; slept += 40) {
                    Thread.Sleep(Math.Min(40, wait - slept));
                    if (!busy && Flag(shared["want"])) break;
                }
            }
        }
    }
}
'@
        }
        [MiniPlayerLive.Reader]::Run($shared)
    }

    # The helper thread does not read VS Code itself any more: reading it
    # through UI Automation made the player grow by 2 to 4 MB a minute while
    # Claude worked, memory Windows gives back only when the process ends
    # (the player ran out of memory twice on 2026-11-07, after 11.6 and 5.7
    # hours). $liveReader now runs in live_child.ps1, a hidden process of
    # its own, and this relay passes orders to it and its words back here.
    # It replaces that process once it has grown (at a quiet moment when it
    # can), and starts it again if it ends. Same $shared fields as before.
    $liveRelay = {
        Add-Type -AssemblyName System.Web.Extensions
        $json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        $json.MaxJsonLength = [int]::MaxValue
        $utf8 = New-Object System.Text.UTF8Encoding $false
        $myGen = [int]$shared.gen
        $note = { param($t) try { [System.IO.File]::AppendAllText($logFile, "$(Get-Date -Format HH:mm:ss.fff)  helper  $t`r`n", [System.Text.Encoding]::ASCII) } catch { } }
        $child = $null; $writer = $null; $pending = $null; $sent = ''; $mb = 0; $nextStart = [datetime]::MinValue; $why = ''
        while (-not $shared.stop -and [int]$shared.gen -eq $myGen) {
            $shared.beat = Get-Date
            if ($child -and ($child.HasExited -or $why)) {
                if ($why) { & $note "reader process replaced: $why" } else { & $note "reader process ended by itself; starting a new one" }
                try { if (-not $child.HasExited) { $writer.WriteLine('stop'); if (-not $child.WaitForExit(2000)) { $child.Kill() } } } catch { }
                try { $child.Dispose() } catch { }
                $child = $null; $why = ''; $mb = 0
            }
            if (-not $child -and (Get-Date) -ge $nextStart) {
                try {
                    $psi = New-Object System.Diagnostics.ProcessStartInfo
                    $psi.FileName = Join-Path $PSHOME 'powershell.exe'
                    $psi.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$childScript`" -Folder `"$(Split-Path $playerScript)`" -Parent $playerPid"
                    $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
                    $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true
                    $psi.StandardOutputEncoding = $utf8
                    $child = [System.Diagnostics.Process]::Start($psi)
                    $writer = New-Object System.IO.StreamWriter $child.StandardInput.BaseStream, $utf8
                    $writer.AutoFlush = $true
                    $pending = $child.StandardOutput.ReadLineAsync(); $sent = ''
                }
                catch { & $note "reader process could not start: $_"; $child = $null; $nextStart = (Get-Date).AddSeconds(10) }
            }
            if (-not $child) { Start-Sleep -Milliseconds 200; continue }
            $order = "want=$(if ($shared.want) { 1 } else { 0 })|leaf=$($shared.leaf)"
            if ($order -ne $sent) { try { $writer.WriteLine($order); $sent = $order } catch { } }
            try {
                if ($pending.Wait(40)) {
                    while ($pending.IsCompleted) {
                        $text = $pending.Result
                        if ($null -eq $text) { break }
                        $msg = $json.DeserializeObject($text)
                        if ($msg['t'] -eq 'items') {
                            $items = foreach ($i in @($msg['items'])) {
                                $h = New-Object System.Collections.Hashtable ([System.StringComparer]::OrdinalIgnoreCase)
                                $h['label'] = "$($i['label'])"; $h['text'] = "$($i['text'])"; $h['state'] = "$($i['state'])"; $h['link'] = "$($i['link'])"
                                $h['parts'] = [string[]]@($i['parts'] | ForEach-Object { "$_" })
                                $h
                            }
                            if ([int]$shared.gen -eq $myGen) { $shared.items = [object[]]@($items); $shared.version = [int]$shared.version + 1 }
                        }
                        elseif ($msg['t'] -eq 'beat') {
                            $shared.finds = [int]$msg['finds']; $shared.findMs = [int]$msg['findMs']; $shared.found = [bool]$msg['found']; $mb = [int]$msg['mb']
                        }
                        $pending = $child.StandardOutput.ReadLineAsync()
                    }
                }
            }
            catch { $why = "its words could not be read ($($_.Exception.Message))" }
            # Grown: replaced while Claude is idle, or at once when it is large.
            if ($mb -gt 450) { $why = "it had grown to $mb MB" }
            elseif ($mb -gt 250 -and -not $shared.want) { $why = "it had grown to $mb MB (Claude idle)" }
        }
        if ($child) { try { if (-not $child.HasExited) { $writer.WriteLine('stop'); if (-not $child.WaitForExit(2000)) { $child.Kill() } } } catch { } }
    }
    $startLiveHelper = {
        try {
            if ($script:liveShell) { [void]$script:oldHelpers.Add($script:liveShell) }
            $liveWords.gen = [int]$liveWords.gen + 1
            $liveWords.beat = Get-Date
            $liveSpace = [runspacefactory]::CreateRunspace()
            $liveSpace.Open()
            $liveSpace.SessionStateProxy.SetVariable('shared', $liveWords)
            $script:liveShell = [powershell]::Create(); $script:liveShell.Runspace = $liveSpace
            $liveSpace.SessionStateProxy.SetVariable('childScript', (Join-Path $dir 'live_child.ps1'))
            $liveSpace.SessionStateProxy.SetVariable('playerScript', (Join-Path $dir 'mini_player.ps1'))
            $liveSpace.SessionStateProxy.SetVariable('playerPid', $PID)
            $liveSpace.SessionStateProxy.SetVariable('logFile', (Join-Path $dir 'live.log'))
            [void]$script:liveShell.AddScript($liveRelay.ToString())
            [void]$script:liveShell.BeginInvoke()
        }
        catch { try { "$(Get-Date -Format s)  live words helper: $_" | Add-Content -Path $errorLog } catch { } }
    }
    & $startLiveHelper
    # A helper that has not come round for 10 s while Claude works is stuck
    # in a request VS Code never answered: a new one is started. The stuck
    # one ends by itself when VS Code lets it go (its number is no longer
    # the newest), and is then cleared away below.
    $script:helperNoted = ''
    $watchLiveHelper = {
        if ($script:working -and $liveWords.beat -and ((Get-Date) - $liveWords.beat).TotalSeconds -gt 10) {
            try { Add-Content -Path (Join-Path $dir 'live.log') -Value "$(Get-Date -Format HH:mm:ss.fff)  helper  stuck since $($liveWords.beat.ToString('HH:mm:ss')); started a new one" -Encoding ascii } catch { }
            & $startLiveHelper
        }
        # Replaced helpers that have ended: their thread and memory go back.
        for ($n = $script:oldHelpers.Count - 1; $n -ge 0; $n--) {
            $old = $script:oldHelpers[$n]
            if ("$($old.InvocationStateInfo.State)" -in 'Completed', 'Stopped', 'Failed') {
                try { $space = $old.Runspace; $old.Dispose(); if ($space) { $space.Dispose() } } catch { }
                $script:oldHelpers.RemoveAt($n)
            }
        }
        $note = "finds=$($liveWords.finds) found=$($liveWords.found)"
        if ($note -ne $script:helperNoted) {
            $script:helperNoted = $note
            try { Add-Content -Path (Join-Path $dir 'live.log') -Value "$(Get-Date -Format HH:mm:ss.fff)  helper  looked for Claude's panel (time number $($liveWords.finds)): found=$($liveWords.found), took $($liveWords.findMs) ms" -Encoding ascii } catch { }
        }
    }

    # Letters and digits only, to compare what VS Code shows with what the
    # record holds (the record has the reply's formatting marks, VS Code's
    # window has not).
    $bare = { param($text, $most) $kept = ("$text" -replace '[^\p{L}\p{Nd}]', '').ToLowerInvariant(); if ($kept.Length -gt $most) { $kept.Substring(0, $most) } else { $kept } }
    # What one message of VS Code's view is known by. A step is known by its
    # name, description, command and file, not by its output (which comes
    # later and would make a finished step look like a new one).
    $markOf = {
        param($shown)
        if ("$($shown.label)" -like 'Claude, *' -and $shown.label -ne 'Claude, thinking') {
            $pieces = @($shown.parts)
            $outAt = [Array]::IndexOf($pieces, 'OUT')
            if ($outAt -gt 0) { $pieces = $pieces[0..($outAt - 1)] }
            return "$($shown.label)|$(& $bare "$($pieces -join ' ') $($shown.link)" 160)"
        }
        "$($shown.label)|$(& $bare $shown.text 48)"
    }
    $script:liveSeen = -1
    $script:liveShown = $null
    $script:vsFirst = @{}
    $script:earlyMade = New-Object 'System.Collections.Generic.HashSet[string]'
    $showLiveWords = {
        $text = ''; $grey = $false
        if ($script:working) {
            $items = @($liveWords.items)     # newest first
            # Side by side: the moment VS Code first showed each message.
            foreach ($shown in $items) {
                $mark = & $markOf $shown
                if (-not $script:vsFirst.ContainsKey($mark)) { $script:vsFirst[$mark] = Get-Date }
            }
            if ($script:vsFirst.Count -gt 300) { $script:vsFirst.Clear() }
            # The newest thing the record has given the player.
            $newest = $null
            for ($i = $script:chat.Count - 1; $i -ge 0; $i--) { if ($script:chat[$i].kind -in 'tool', 'claude', 'user') { $newest = $script:chat[$i]; break } }
            # Where is it in VS Code's view? Not there: the view is stale (or
            # something unknown is on screen), and nothing from it is used.
            $anchor = -1
            if ($newest) {
                $want = & $bare $newest.text 24
                # (A step without a description is known by its command.)
                if (-not $want -and $newest.kind -eq 'tool') { $want = & $bare $newest.input 24 }
                # A file step is known by its file (the end of its location),
                # a search by what is searched for: VS Code words these steps
                # differently from the player, so the description never matches.
                $wantIn = ''
                if ($newest.kind -eq 'tool' -and "$($newest.input)") {
                    if ($newest.name -in 'Read', 'Edit', 'Write') { $whole = & $bare $newest.input 600; $wantIn = if ($whole.Length -gt 30) { $whole.Substring($whole.Length - 30) } else { $whole } }
                    elseif ($newest.name -in 'Grep', 'Glob') { $wantIn = & $bare $newest.input 24 }
                }
                for ($j = 0; $j -lt $items.Count; $j++) {
                    $seen = & $bare $items[$j].text 600
                    $same = switch ($newest.kind) {
                        'tool' { $items[$j].label -eq "Claude, $($newest.name)" -and (($want -and $seen.Contains($want)) -or ($wantIn -and (& $bare "$($items[$j].text) $($items[$j].link)" 900).Contains($wantIn))) }
                        'user' { $want -and $items[$j].label -eq 'You' -and $seen.Contains($want) }
                        default { $items[$j].label -eq 'Claude' -and $want -and ($seen.StartsWith($want) -or $want.StartsWith($seen)) }
                    }
                    if ($same) { $anchor = $j; break }
                }
            }
            if ($anchor -ge 0 -and -not $newest.sideNoted) {
                $newest.sideNoted = $true
                $first = $script:vsFirst[(& $markOf $items[$anchor])]
                if ($first) {
                    try {
                        $sideLog = Join-Path $dir 'side_by_side.log'
                        $what = if ($newest.kind -eq 'tool') { "step $($newest.name)" } elseif ($newest.kind -eq 'user') { 'your message' } else { "reply ($($newest.text.Length) letters)" }
                        Add-Content -Path $sideLog -Value "$(Get-Date -Format HH:mm:ss.fff)  $what`: VS Code showed it at $($first.ToString('HH:mm:ss.fff')), the player's own row came $([int]((Get-Date) - $first).TotalMilliseconds) ms later (early line shown meanwhile: $([bool]$newest.early -or $script:liveShown -match '^False\|.'))" -Encoding ascii
                    } catch { }
                }
            }
            # A step VS Code already shows as finished, whose result the
            # record has not brought yet: its dot and its output now. (The
            # record's result follows a moment later and is the last word.)
            # Steps started together finish one by one, so the steps just
            # before the newest one are looked at too, as long as each is
            # found in VS Code's view in the same order.
            if ($anchor -ge 0 -and $newest.kind -eq 'tool') {
                $at = $script:chat.IndexOf($newest)
                for ($back = 0; $back -lt 6 -and $at - $back -ge 0 -and $anchor + $back -lt $items.Count; $back++) {
                    $row = $script:chat[$at - $back]; $view = $items[$anchor + $back]
                    if ($row.kind -ne 'tool' -or $view.label -ne "Claude, $($row.name)") { break }
                    if ($back -gt 0 -and -not (& $bare $view.text 600).Contains((& $bare $row.text 24))) { break }
                    if ($row.done -or $view.state -notin 'done', 'failed') { continue }
                    $pieces = @($view.parts)
                    $outAt = [Array]::IndexOf($pieces, 'OUT')
                    $out = if ($outAt -ge 0 -and $outAt + 1 -lt $pieces.Count) { "$($pieces[$outAt + 1])" } else { '' }
                    $row.done = $true
                    if ($view.state -eq 'failed') { $row.failed = $true }
                    if ($out) {
                        $row.output = (@($out -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -First 5 | ForEach-Object { if ($_.Length -gt 160) { $_.Substring(0, 160) + '...' } else { $_ } })) -join "`n"
                    }
                    & $touchRow ($at - $back)
                    try { Add-Content -Path (Join-Path $dir 'side_by_side.log') -Value "$(Get-Date -Format HH:mm:ss.fff)  result of $($row.name): shown early from VS Code's window" -Encoding ascii } catch { }
                }
            }
            # Only what VS Code shows after that point is new.
            # Every new command step gets its real row straight away, oldest
            # first: name, what it is for, and the command after the "IN" label.
            for ($j = $anchor - 1; $j -ge 0; $j--) {
                if ($items[$j].label -notin 'Claude, Bash', 'Claude, PowerShell', 'Claude, Read', 'Claude, Edit', 'Claude, Write', 'Claude, Grep') { continue }
                $tool = $items[$j].label.Substring(8)
                $pieces = @($items[$j].parts)
                $mark = & $markOf $items[$j]
                if ($script:earlyMade.Contains($mark)) { continue }
                if ($tool -in 'Read', 'Edit', 'Write', 'Grep') {
                    # A file step: its real row from the file link (a search:
                    # from the words between the quotation marks).
                    $about = ''; $shownIn = ''; $note = ''
                    if ($tool -eq 'Grep') {
                        $quoteAt = [Array]::IndexOf($pieces, '"')
                        if ($quoteAt -lt 0 -or $quoteAt + 2 -ge $pieces.Count -or $pieces[$quoteAt + 2] -ne '"') { continue }
                        $shownIn = "$($pieces[$quoteAt + 1])"
                        $about = 'Searching the code for "' + (& $shorten $shownIn 40) + '"'
                    }
                    else {
                        $shownIn = "$($items[$j].link)"
                        if (-not $shownIn) { continue }
                        $about = @{ Read = 'Reading '; Edit = 'Editing '; Write = 'Writing ' }[$tool] + (& $leafOf $shownIn)
                        foreach ($piece in $pieces) {
                            if (($tool -eq 'Edit' -and "$piece" -match '^(Added|Removed) \d+ lines?$|^Modified$') -or ($tool -eq 'Write' -and "$piece" -match '^\d+ lines?$')) { $note = "$piece"; break }
                        }
                        # (The note arrives with the file; without it the step is still being written.)
                        if ($tool -ne 'Read' -and -not $note) { continue }
                    }
                    [void]$script:earlyMade.Add($mark)
                    if ($script:earlyMade.Count -gt 200) { $script:earlyMade.Clear() }
                    & $addTool '' $tool $about $shownIn $note ''
                    $script:chat[$script:chat.Count - 1].early = $true
                    $script:chat[$script:chat.Count - 1].earlyAt = Get-Date
                    try { Add-Content -Path (Join-Path $dir 'side_by_side.log') -Value "$(Get-Date -Format HH:mm:ss.fff)  step $tool`: its row was drawn early, $([int]((Get-Date) - $script:vsFirst[$mark]).TotalMilliseconds) ms after VS Code showed it ($(& $leafOf $shownIn))" -Encoding ascii } catch { }
                    continue
                }
                if ($pieces.Count -lt 2) { continue }
                $inAt = [Array]::IndexOf($pieces, 'IN')
                # The command is needed too: the row is known by it later.
                if ($inAt -lt 1 -or $inAt + 1 -ge $pieces.Count) { continue }
                $about = ''
                for ($n = 1; $n -lt $inAt; $n++) { if ("$($pieces[$n])".Trim()) { $about = "$($pieces[$n])".Trim(); break } }
                $command = (@("$($pieces[$inAt + 1])" -split "`r?`n" | Select-Object -First 4 | ForEach-Object { if ($_.Length -gt 220) { $_.Substring(0, 220) } else { $_ } })) -join "`n"
                [void]$script:earlyMade.Add($mark)
                if ($script:earlyMade.Count -gt 200) { $script:earlyMade.Clear() }
                & $addTool '' $tool $about $command '' ''
                $script:chat[$script:chat.Count - 1].early = $true
                $script:chat[$script:chat.Count - 1].earlyAt = Get-Date
                try { Add-Content -Path (Join-Path $dir 'side_by_side.log') -Value "$(Get-Date -Format HH:mm:ss.fff)  step $tool`: its row was drawn early, $([int]((Get-Date) - $script:vsFirst[$mark]).TotalMilliseconds) ms after VS Code showed it ($($about.Length) letters of description)" -Encoding ascii } catch { }
            }
            for ($j = 0; $j -lt $anchor; $j++) {
                if ($items[$j].label -eq 'Claude' -and "$($items[$j].text)".Trim()) { $text = "$($items[$j].text)"; break }
                if ($items[$j].label -eq 'Claude, thinking' -and "$($items[$j].text)" -like 'Thinking*') { $text = "$($items[$j].text)"; $grey = $true; break }
                if ($items[$j].label -like 'Claude, *' -and $items[$j].label -ne 'Claude, thinking') {
                    # A new step: "PowerShell  what it is for", until its own row arrives.
                    $tool = $items[$j].label.Substring(8)
                    $pieces = @($items[$j].parts)
                    $mark = & $markOf $items[$j]
                    if ($script:earlyMade.Contains($mark)) { $text = ''; break }
                    $about = "$($items[$j].text)".Trim()
                    if ($about.StartsWith($tool)) { $about = $about.Substring($tool.Length).Trim() }
                    $cut = $about.IndexOf(' IN '); if ($cut -ge 0) { $about = $about.Substring(0, $cut) }
                    if ($about.Length -gt 160) { $about = $about.Substring(0, 160) }
                    $text = "$tool  $about".Trim(); break
                }
            }
            # Nothing live to show: the plain line, as before.
            $lastItem = if ($script:chat.Count) { $script:chat[$script:chat.Count - 1] } else { $null }
            $earlyShown = [bool]($lastItem -and $lastItem.kind -eq 'tool' -and $lastItem.early)
            # An early row the record never confirmed (a step that was
            # refused, say) does not stay for ever.
            if ($earlyShown -and ((Get-Date) - $lastItem.earlyAt).TotalSeconds -gt 90) { & $dropEarly $true; $earlyShown = $false }
            if (-not $text -and -not $live.toolPending -and -not $earlyShown) { $text = 'Thinking...'; $grey = $true }
        }
        $key = "$grey|$text"
        if ($key -ne $script:liveShown) {
            $script:liveShown = $key
            $ui.ThinkText.Text = $text
            $ui.ThinkText.Foreground = if ($grey) { $look.thought } else { $look.text }
            # A note of each change, to check the live words against lag.log.
            try {
                $liveLog = Join-Path $dir 'live.log'
                $start = ($text -replace '\s+', ' '); if ($start.Length -gt 60) { $start = $start.Substring(0, 60) }
                [System.IO.File]::AppendAllText($liveLog, "$(Get-Date -Format HH:mm:ss.fff)  $(if ($grey -or -not $text) { 'plain' } else { 'LIVE ' })  $($text.Length) letters: $start" + "`r`n", [System.Text.Encoding]::ASCII)
            } catch { }
        }
        $wanted = if ($text) { 'Visible' } else { 'Collapsed' }
        if ($ui.ThinkRow.Visibility -ne $wanted) { $ui.ThinkRow.Visibility = $wanted; & $joinLine }
    }

    $refresh = {
        # Where the time of a slow refresh went (noted in slow.log by the timer).
        $script:refreshWatch = [System.Diagnostics.Stopwatch]::StartNew(); $script:refreshMarks = @()
        & $keepOnTop
        # Safety net: when no message is on its way, no window the player
        # once held may still be "always on top". On 2026-10-12 Chrome was
        # left that way: it jumped over the player at every click (flicker)
        # and covered VS Code, so "Open VS Code" seemed to do nothing.
        if (-not $script:pending -and -not $backTimer.IsEnabled -and $script:everHeld.Count) {
            foreach ($number in @($script:everHeld)) {
                $kept = [IntPtr]$number
                if (-not [MiniPlayer.Finder]::IsWindow($kept)) { [void]$script:everHeld.Remove($number); continue }
                if ([MiniPlayer.Finder]::IsTopmost($kept)) {
                    [void][MiniPlayer.Native]::SetWindowPos($kept, [IntPtr](-2), 0, 0, 0, 0, 0x13)
                    if ($script:held -eq $kept) { $script:held = [IntPtr]::Zero }
                    try { Add-Content -Path (Join-Path $bridgeDir 'log.txt') -Value "$((Get-Date).ToUniversalTime().ToString('o')) [player] safety net: took a left-over hold off window $number" } catch { }
                    & $say 'Fixed a window that was stuck on top of the others.'
                }
            }
        }
        $script:refreshMarks += "top=$($script:refreshWatch.ElapsedMilliseconds)"
        # Remember which other window you are using (see "After sending").
        $front = [MiniPlayer.Finder]::FrontOther()
        if ($front -ne [IntPtr]::Zero -and -not $script:pending) { $script:lastOther = $front }
        # A new Claude session brings a hidden player back, where it was.
        # ("hide.signal" hides it, the same as its cross; the checks use it.)
        if (((Get-Date) - $script:logsTrimmedAt).TotalSeconds -ge 60) { $script:logsTrimmedAt = Get-Date; & $trimLogs }
        # A signal file may still be held open by whoever is writing it (seen
        # 2026-10-13: "being used by another process" ended the refresh). Then
        # it is simply taken at the next refresh, a moment later.
        $takeSignal = { param($path) if (-not [System.IO.File]::Exists($path)) { return $false }; try { [System.IO.File]::Delete($path); $true } catch { $false } }
        $unhide = Join-Path $dir 'unhide.signal'
        if (& $takeSignal $unhide) {
            if (-not $window.IsVisible) { $window.Show() }
        }
        $hide = Join-Path $dir 'hide.signal'
        if (& $takeSignal $hide) { $window.Hide() }
        # The Mirror button in VS Code asks an open player to show itself.
        $signal = Join-Path $dir 'show.signal'
        $asked = $null
        if ([System.IO.File]::Exists($signal)) { try { $asked = [System.IO.File]::GetLastWriteTimeUtc($signal) } catch { } }
        if ($asked -and (& $takeSignal $signal)) {
            $script:shownByClick = $true
            $wasHidden = -not $window.IsVisible
            if ($wasHidden) { $window.Show() }
            try { Add-Content -Path (Join-Path $bridgeDir 'log.txt') -Value "$((Get-Date).ToUniversalTime().ToString('o')) [player] show: on screen $([int]([datetime]::UtcNow - $asked).TotalMilliseconds) ms after it was asked for (was hidden: $wasHidden)" } catch { }
            if ($window.WindowState -eq 'Minimized') { $window.WindowState = 'Normal' }
            $screen = [System.Windows.SystemParameters]::WorkArea
            $window.Left = $screen.Right - $window.ActualWidth - 20
            $window.Top = [Math]::Max($screen.Top + 10, $screen.Bottom - $window.ActualHeight - 20)
            $script:homeTop = $window.Top
            [void]$window.Activate()
            & $savePlace
        }
        if (((Get-Date) - $script:lastOpen).TotalSeconds -ge 4) { $ui.VsCodeButton.Content = 'Open VS Code' }
        # (Claude's record is read by its own timer, many times a second.)

        # status.json is optional extra information written by Claude:
        # a title, a preview picture and a message for the finished banner.
        # It is looked at every two seconds, not at every refresh.
        if (-not $script:statusAt -or ((Get-Date) - $script:statusAt).TotalSeconds -ge 2) {
            $script:statusAt = Get-Date
            $script:statusNow = $null; $script:statusFresh = $false
            try {
                if ([System.IO.File]::Exists($statusPath)) {
                    $script:statusNow = [System.IO.File]::ReadAllText($statusPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
                    $a = ("$($script:statusNow.project)" -replace '\\', '/').TrimEnd('/').ToLower()
                    $b = ("$($live.cwd)" -replace '\\', '/').TrimEnd('/').ToLower()
                    # Claude may be working in a sub-folder of the project.
                    $sameProject = (-not $a) -or (-not $b) -or $a.StartsWith($b) -or $b.StartsWith($a)
                    $script:statusFresh = $sameProject -and (((Get-Date) - [System.IO.File]::GetLastWriteTime($statusPath)).TotalHours -lt 6)
                }
            }
            catch { $script:statusNow = $null }
        }
        $status = $script:statusNow; $statusFresh = $script:statusFresh

        $state = if ($live.path) { $live.state } elseif ($status) { "$($status.state)".ToLower() } else { 'waiting' }
        if (-not $colors.ContainsKey($state)) { $state = 'working' }
        $quiet = ((Get-Date) - $live.lastChange).TotalSeconds
        # A chat that was closed in the middle of a task leaves "working" as
        # the last word in its record. With no step running and nothing
        # written for a quarter of an hour, it is not working any more.
        $gaveUp = ($state -eq 'working' -and $live.path -and -not $live.toolPending -and $quiet -gt 900)
        if ($gaveUp) { $state = 'waiting' }
        # A message that waited for Claude and never showed up in its record
        # (it was taken back in VS Code) does not wait on screen for ever.
        if ($script:queued.Count -and $state -ne 'working' -and -not $script:pending) {
            if (-not $script:queueIdleAt) { $script:queueIdleAt = Get-Date }
            elseif (((Get-Date) - $script:queueIdleAt).TotalSeconds -gt 12) { $script:queued.Clear(); $script:queueIdleAt = $null; & $renderQueue }
        }
        else { $script:queueIdleAt = $null }
        $script:refreshMarks += "status=$($script:refreshWatch.ElapsedMilliseconds)"
        $script:working = ($state -eq 'working')
        # While Claude works: "Thinking..." as the last timeline line (when no
        # tool is running) and the loading animation under it. The spinner
        # timer below draws the star and the word.
        $ui.WorkRow.Visibility = if ($script:working) { 'Visible' } else { 'Collapsed' }
        # The helper reads VS Code's window quickly only while Claude works.
        $liveWords.want = [bool]$script:working
        try { & $watchLiveHelper } catch { }
        $script:refreshMarks += "helper=$($script:refreshWatch.ElapsedMilliseconds)"
        $liveWords.leaf = if ($script:projectPath) { Split-Path $script:projectPath -Leaf } else { '' }
        & $showLiveWords
        $script:refreshMarks += "live=$($script:refreshWatch.ElapsedMilliseconds)"
        $script:toolRunning = [bool]$live.toolPending
        & $joinLine
        # As in Claude's panel: a different hint and a stop square while it works.
        # (As the panel: a waiting request first, then busy; idle on Windows
        # it says "Alt+Y to focus or unfocus Claude".)
        $ui.MessageHint.Text = if ($permBox -and $permBox.Visibility -eq 'Visible') { Tr ('Waiting for permission' + [char]0x2026) }
        elseif ($script:question -and -not $script:answered) { Tr ('Waiting for your answer' + [char]0x2026) }
        elseif ($script:working) { (Tr 'Queue another message') + [char]0x2026 } else { Tr 'Alt+Y to focus or unfocus Claude' }
        # (The same two colours each time, not new ones: a new colour makes
        # Windows paint the window again at every refresh.)
        if (-not $script:hintBusy) { $script:hintBusy = & $brushOf '#FFA6A6A6' }
        $hintColour = if ($script:working) { $script:hintBusy } else { $look.time }
        if (-not [object]::ReferenceEquals($ui.MessageHint.Foreground, $hintColour)) { $ui.MessageHint.Foreground = $hintColour }
        # The loading animation's timer runs only while Claude works.
        if ($script:working) { if (-not $spinTimer.IsEnabled) { $spinTimer.Start() } } elseif ($spinTimer.IsEnabled) { $spinTimer.Stop() }
        $showStop = $script:working -and -not $ui.MessageInput.Text.Trim() -and -not $script:attachments.Count
        $ui.StopIcon.Visibility = if ($showStop) { 'Visible' } else { 'Collapsed' }
        $ui.SendIcon.Visibility = if ($showStop) { 'Collapsed' } else { 'Visible' }
        # Colours by mode; dimmed to 0.4 as the panel's disabled button while
        # there is nothing to send and nothing to stop.
        & $paintInput
        $sendDim = -not $script:working -and -not $ui.MessageInput.Text.Trim() -and -not $script:attachments.Count
        $ui.SendButton.Opacity = if ($sendDim) { 0.4 } else { 1 }

        # Bottom row of the message box: the model and the permission mode.
        if ($live.model -and $script:shownModel -ne "$($live.model)|$($live.effort)") {
            $script:shownModel = "$($live.model)|$($live.effort)"
            $ui.ModelText.Inlines.Clear()
            [void]$ui.ModelText.Inlines.Add((New-Object System.Windows.Documents.Run($live.model)))
            if ($live.effort) {
                $effort = New-Object System.Windows.Documents.Run(" $($live.effort)")
                $effort.Foreground = '#FFA5A5A5'
                [void]$ui.ModelText.Inlines.Add($effort)
            }
            & $fitBottom
        }
        # The ring fills as the conversation space fills up. Claude's panel
        # shows it once a good part is used.
        $window1m = 1000000
        $share = if ($live.context) { [Math]::Min(0.999, $live.context / $(if ($live.context -gt 200000) { $window1m } else { 200000 })) } else { 0 }
        if ($share -ge 0.4) {
            if ([Math]::Abs($share - $script:shownShare) -gt 0.004) {
                $script:shownShare = $share
                $angle = $share * 2 * [Math]::PI
                $x = (7.5 + 6.5 * [Math]::Sin($angle)).ToString('0.###', [System.Globalization.CultureInfo]::InvariantCulture)
                $y = (7.5 - 6.5 * [Math]::Cos($angle)).ToString('0.###', [System.Globalization.CultureInfo]::InvariantCulture)
                $large = if ($share -gt 0.5) { 1 } else { 0 }
                $ui.RingArc.Data = [System.Windows.Media.Geometry]::Parse("M7.5,1 A6.5,6.5 0 $large 1 $x,$y")
                $ui.RingBox.ToolTip = "About $([int]($share * 100))% of the conversation space is used"
            }
            $ui.RingBox.Visibility = 'Visible'
        }
        else { $ui.RingBox.Visibility = 'Collapsed' }
        # A command that has been running for a while gets "Run in background".
        $running = $script:runningTool
        if ($running -and -not $running.done -and -not $running.slow -and $running.started -and ((Get-Date) - $running.started).TotalSeconds -gt 6) {
            # Drawn again from that step on, not the whole conversation.
            $running.slow = $true; & $touchRow $script:chat.IndexOf($running)
        }
        # "Thinking... (dot) 288 tokens": tokens Claude has written this turn.
        # All of Claude's pieces of work in this task are added up, so the
        # number keeps growing until the task is finished.
        $tokens = 0
        if ($live.turnTokens) { foreach ($part in @($live.turnTokens.Values)) { $tokens += [int]$part } }
        if (-not $tokens -and $live.lastTokens) { $tokens = $live.lastTokens }
        # Worded as in VS Code, which shows "Thinking... (dot) 50 tokens" on this
        # line while Claude thinks. (VS Code counts the thinking only; the
        # record gives the tokens of the whole task, so the number is larger.)
        # so only the word is shown. (The number looked nothing like VS Code's.)
        # (The line's words are set by $showLiveWords.)
        # VS Code shows no token count beside the loading word, so neither
        # does the player (taken out on 2026-10-12).
        $ui.TokenText.Visibility = 'Collapsed'
        $script:refreshMarks += "work-row=$($script:refreshWatch.ElapsedMilliseconds)"
        if (-not $live.mode -and -not $script:modeLoaded) { $script:modeLoaded = $true; try { $live.mode = (Get-Content (Join-Path $dir 'last_mode.txt') -Raw -ErrorAction Stop).Trim() -replace '^Edit automatically$', 'Accept edits' } catch { } }
        if ($live.mode) {
            if ($script:savedMode -ne $live.mode) { $script:savedMode = $live.mode; try { Set-Content -Path (Join-Path $dir 'last_mode.txt') -Value $live.mode -Encoding ascii } catch { } }
            $ui.ModeText.Text = Tr $live.mode; $ui.ModeRow.Visibility = 'Visible'
        }
        # The bottom row is fitted again whenever something in it changed
        # size: the mode's name, the time, or the ring appearing.
        $rowNow = "$($live.mode)|$($ui.RingBox.Visibility)|$($ui.TimeText.Text.Length)|$($script:shownModel)"
        if ($rowNow -ne $script:fittedRow) { $script:fittedRow = $rowNow; & $fitBottom }
        $ui.TitleText.Text = if ($live.customTitle) { $live.customTitle } elseif ($live.title) { $live.title } else { 'Claude Code' }

        $script:session = if ($live.session) { $live.session } elseif ($status) { "$($status.session)" } else { '' }
        $script:projectPath = if ($live.cwd) { $live.cwd } elseif ($status) { "$($status.project)" } else { '' }
        $ui.ProjectText.Text = if ($script:projectPath) { Split-Path $script:projectPath -Leaf } else { '' }

        # The conversation is drawn by the chat timer; here only its size.

        # When Claude stops working, a sound tells you. Claude's panel has no
        # banner, so the player shows one only when Claude asks a question.
        # A file named test_question.json in the player's folder shows its
        # question without Claude asking, for trying out the question box.
        $testFile = Join-Path $dir 'test_question.json'
        $testing = (-not $live.asking) -and [System.IO.File]::Exists($testFile)
        if ($testing -and -not ($script:question -and $script:question.test)) {
            try { $trial = Get-Content $testFile -Raw | ConvertFrom-Json; $trial | Add-Member -NotePropertyName test -NotePropertyValue $true; $script:question = $trial; $script:qState = $null } catch { }
        }
        # Tell the helper the player is open.
        # (Every second: the VS Code button starts a new player when this
        # file looks old, so it must never look old while the player runs.)
        if (-not $script:aliveAt -or ((Get-Date) - $script:aliveAt).TotalSeconds -gt 1) {
            $script:aliveAt = Get-Date
            try { [System.IO.File]::WriteAllText($hookAliveFile, "$PID") } catch { }
            # The window player's own heartbeat (2026-11-15): player_alive.txt is also written by the
            # browser and terminal players, and the VS Code button took one of them for this window
            # (15 clicks, nothing opened). The button trusts only this file.
            try { [System.IO.File]::WriteAllText($windowAliveFile, "$PID") } catch { }
        }
        # A question the helper is holding for the player.
        $hookWaiting = [System.IO.File]::Exists($hookQuestionFile)
        if ($hookWaiting) {
            try {
                if (((Get-Date).ToUniversalTime() - (Get-Item $hookQuestionFile).LastWriteTimeUtc).TotalSeconds -gt 25) {
                    Remove-Item $hookQuestionFile -Force -Confirm:$false; $hookWaiting = $false
                    & $noteQuestion 'removed a question file left behind by a chat that is gone'
                }
            } catch { }
        }
        if ($hookWaiting) {
            try {
                $stamp = (Get-Item $hookQuestionFile).LastWriteTimeUtc.Ticks
                if ($stamp -ne $script:hookStamp) {
                    $held = [System.IO.File]::ReadAllText($hookQuestionFile, [System.Text.Encoding]::UTF8) | ConvertFrom-Json
                    $script:hookStamp = $stamp
                    if ("$($held.id)" -ne "$script:hookId") {
                        $script:hookId = "$($held.id)"; $script:question = $held.input
                        $script:hookText = "$(@($held.input.questions)[0].question)"
                        $script:questionDrawn = $false; $script:qState = $null; $script:answerSentAt = $null; $script:answered = $false
                        & $noteQuestion "the helper is holding question $($held.id)"
                    }
                }
            }
            catch { }
        }
        else { $script:hookId = $null; $script:hookStamp = 0 }
        $trace = "state=$state asking=$($live.asking) helper=$hookWaiting question=$([bool]$script:question) drawn=$script:questionDrawn answered=$script:answered"
        if (($live.asking -or $script:question -or $hookWaiting) -and $trace -ne $script:lastTrace) { $script:lastTrace = $trace; & $noteQuestion $trace }
        # Self-check of the question box. It runs only on a SAMPLE question
        # (from test_question.json) or on one whose id starts with
        # "selftest-", which only a test script can create; a question Claude
        # really asks has an id starting with "toolu_" and is never touched.
        # A file lists steps (click a row, a tab, the fold arrow, the cross,
        # Submit, press a key, type under "Other"); each is done through the
        # same events the mouse and keyboard give, and the outcome is written
        # to a file for the test script to compare.
        $stepFile = Join-Path (Join-Path $dir 'bridge') 'selftest_steps.json'
        $selfTestAllowed = $script:question -and ($script:question.test -or "$script:hookId".StartsWith('selftest-'))
        if ($selfTestAllowed -and $script:questionDrawn -and [System.IO.File]::Exists($stepFile)) {
            $report = [ordered]@{ error = '' }
            try {
                $plan = [System.IO.File]::ReadAllText($stepFile) | ConvertFrom-Json
                Remove-Item $stepFile -Force -Confirm:$false
                $report.name = "$($plan.name)"
                $mouseUp = {
                    param($element)
                    if (-not $element) { throw 'that button is not on screen' }
                    $press = New-Object System.Windows.Input.MouseButtonEventArgs([System.Windows.Input.Mouse]::PrimaryDevice, 0, [System.Windows.Input.MouseButton]::Left)
                    $press.RoutedEvent = [System.Windows.UIElement]::MouseLeftButtonUpEvent
                    $element.RaiseEvent($press)
                }
                $slowest = 0
                foreach ($step in @($plan.steps)) {
                    $clock = [System.Diagnostics.Stopwatch]::StartNew()
                    switch ("$($step.do)") {
                        'click' {
                            $target = $null
                            foreach ($child in $script:qCard.Child.Children) {
                                if ($child -is [System.Windows.Controls.Border] -and $child.Tag -is [int] -and $child.Tag -eq [int]$step.row) { $target = $child }
                            }
                            & $mouseUp $target
                        }
                        'tab' { & $mouseUp $script:qTabs[[int]$step.index] }
                        'fold' { & $mouseUp $script:qFoldBox }
                        'scroll' { $ui.QuestionScroll.UpdateLayout(); $ui.QuestionScroll.ScrollToVerticalOffset([double]$step.to); $ui.QuestionScroll.UpdateLayout() }
                        'cross' { & $mouseUp $script:qCross }
                        'submit' { & $mouseUp $script:qSubmit }
                        'key' { $report.keyUsed = [bool](& $questionKey "$($step.key)" $false) }
                        'clearstatus' { & $say '' }
                        'message' { $ui.MessageInput.Text = "$($step.text)" }
                        'realkey' {
                            # A real key press arriving at the window, with
                            # the cursor in the named place: the message box,
                            # the question box, or the text box under Other.
                            # A hidden player cannot take the keyboard (the cursor was
                            # "nowhere" in a night run): for this step it is shown fully
                            # see-through, with no taskbar button, then hidden again and the
                            # keyboard given back to the window that had it.
                            if (-not $window.IsVisible -and -not $script:selftestShown) {
                                $script:selftestShown = @{ o = $window.Opacity; t = $window.ShowInTaskbar; front = [MiniPlayer.Finder]::FrontOther() }
                                $window.Opacity = 0; $window.ShowInTaskbar = $false; $window.Show()
                                $window.Dispatcher.Invoke([action] { }, [System.Windows.Threading.DispatcherPriority]::Loaded)
                            }
                            [void]$window.Activate()
                            if (-not $window.IsActive) { [void][MiniPlayer.Finder]::ForceFront((New-Object System.Windows.Interop.WindowInteropHelper $window).Handle) }
                            switch ("$($step.focus)") {
                                'message' { [void]$ui.MessageInput.Focus(); [void][System.Windows.Input.Keyboard]::Focus($ui.MessageInput) }
                                'other' { if (-not $script:qOtherBox) { throw 'the text box under Other is not on screen' }; [void][System.Windows.Input.Keyboard]::Focus($script:qOtherBox) }
                                default { [void]$script:qCard.Focus(); [void][System.Windows.Input.Keyboard]::Focus($script:qCard) }
                            }
                            $report.cursorIn = if ([System.Windows.Input.Keyboard]::FocusedElement) { [System.Windows.Input.Keyboard]::FocusedElement.GetType().Name } else { 'nowhere' }
                            $source = [System.Windows.PresentationSource]::FromVisual($window)
                            $pressed = New-Object System.Windows.Input.KeyEventArgs([System.Windows.Input.Keyboard]::PrimaryDevice, $source, 0, [System.Windows.Input.Key]"$($step.key)")
                            $pressed.RoutedEvent = [System.Windows.Input.Keyboard]::PreviewKeyDownEvent
                            $window.RaiseEvent($pressed)
                            $report.keyUsed = [bool]$pressed.Handled
                        }
                        'type' { if (-not $script:qOtherBox) { throw 'the text box under Other is not on screen' }; $script:qOtherBox.Text = "$($step.text)" }
                        'enter' {
                            if (-not $script:qOtherBox) { throw 'the text box under Other is not on screen' }
                            $source = [System.Windows.PresentationSource]::FromVisual($script:qOtherBox)
                            $enter = New-Object System.Windows.Input.KeyEventArgs([System.Windows.Input.Keyboard]::PrimaryDevice, $source, 0, [System.Windows.Input.Key]::Return)
                            $enter.RoutedEvent = [System.Windows.Input.Keyboard]::KeyDownEvent
                            $script:qOtherBox.RaiseEvent($enter)
                        }
                        default { throw "unknown step $($step.do)" }
                    }
                    $slowest = [Math]::Max($slowest, $clock.ElapsedMilliseconds)
                }
                $report.slowestStepMs = $slowest
            }
            catch { $report.error = "$($_.Exception.Message)" }
            try {
                $st = $script:qState
                $report.questionOnScreen = [bool]$script:question
                $report.boxVisible = ($ui.QuestionScroll.Visibility -eq 'Visible' -and $ui.QuestionPanel.Children.Count -gt 0)
                $report.answered = [bool]$script:answered
                $report.status = "$($ui.MessageStatus.Text)"
                $ui.QuestionScroll.UpdateLayout()
                $report.scrolledTo = [int]$ui.QuestionScroll.VerticalOffset
                $report.canScroll = [int]$ui.QuestionScroll.ScrollableHeight
                if ($st) {
                    $report.part = $st.index; $report.folded = [bool]$st.folded; $report.highlight = $st.hi
                    $report.picks = @(for ($i = 0; $i -lt $st.picks.Count; $i++) { , @(@($st.picks[$i]) | Sort-Object) })
                    $report.other = @($st.other)
                    $report.submitReady = [bool](& $allAnswered)
                    $report.submitBlue = ($script:qSubmit -and "$($script:qSubmit.Background)" -eq '#FF0E639C')
                    $report.otherBoxShown = [bool]$script:qOtherBox
                }
                [System.IO.File]::WriteAllText((Join-Path (Join-Path $dir 'bridge') 'selftest_result.json'), ($report | ConvertTo-Json -Depth 6 -Compress))
            }
            catch { & $noteQuestion "self-check report failed: $($_.Exception.Message)" }
            if ($script:selftestShown) {
                $was = $script:selftestShown; $script:selftestShown = $null
                try { $window.Hide(); $window.Opacity = $was.o; $window.ShowInTaskbar = $was.t; if ($was.front -ne [IntPtr]::Zero) { [void][MiniPlayer.Finder]::ForceFront($was.front) } } catch { }
            }
        }
        # An answer was sent but Claude's record still shows the question
        # after a few seconds: it did not arrive, so the box comes back.
        if ($script:answered -and ($live.asking -or $hookWaiting) -and $script:answerSentAt -and ((Get-Date) - $script:answerSentAt).TotalSeconds -gt 6) {
            $script:answered = $false; $script:answerSentAt = $null; $script:questionDrawn = $false
            $live.state = 'waiting'; $state = 'waiting'
            $ui.QuestionScroll.Visibility = 'Visible'
            & $say 'The answer did not go through. Please choose it again.'
        }
        $script:refreshMarks += "question-prep=$($script:refreshWatch.ElapsedMilliseconds)"
        if ((($state -ne 'working' -and $live.asking) -or $hookWaiting) -and -not $script:answered) {
            # (The green "Claude has a question for you" banner was taken out
            # on 2026-10-12 at the user's request: VS Code shows no such line.)
            $ui.DoneBanner.Visibility = 'Collapsed'
            if (-not $script:questionDrawn) { try { $ErrorActionPreference = 'Stop'; & $renderQuestion } catch { try { Add-Content -Path $errorLog -Value "$(Get-Date -Format s) question box: $($_ | Out-String) $($_.ScriptStackTrace)" } catch { } } finally { $ErrorActionPreference = 'Continue' } }
            if ($script:answerSentAt -and ((Get-Date) - $script:answerSentAt).TotalSeconds -gt 6) {
                $script:answerSentAt = $null
                $ui.QuestionScroll.Visibility = 'Visible'
                & $say 'The answer did not reach VS Code. Please choose it there.'
            }
        }
        elseif ($testing) {
            $ui.DoneBanner.Visibility = 'Collapsed'
            if (-not $script:questionDrawn) { try { $ErrorActionPreference = 'Stop'; & $renderQuestion } catch { try { Add-Content -Path $errorLog -Value "$(Get-Date -Format s) question box: $($_ | Out-String) $($_.ScriptStackTrace)" } catch { } } finally { $ErrorActionPreference = 'Continue' } }
        }
        else {
            $ui.DoneBanner.Visibility = 'Collapsed'
            # Answered (or no longer asked): the question leaves the screen.
            if (-not $live.asking -and -not $hookWaiting) {
                $script:answered = $false
                if ($script:question -or $ui.QuestionPanel.Children.Count) {
                    $script:question = $null; $script:qState = $null; $script:answerSentAt = $null; & $renderQuestion
                }
            }
        }
        if ($state -ne 'working' -and $script:lastState -eq 'working' -and -not $gaveUp) {
            # The sound can be turned off in the settings; the other alerts are in features.ps1.
            if ((-not $script:featCfg -or $script:featCfg.sound) -and -not ($featQuiet -and (& $featQuiet))) { & $playDoneSound }
            if ($featTick) { try { & $featTick 'done' } catch { try { "$(Get-Date -Format s)  features: $_" | Add-Content -Path $errorLog } catch { } } }
        }
        # A few seconds after Claude has finished, the memory the task used
        # up is given back to Windows (in a quiet moment, so it is not felt).
        if ($state -ne 'working' -and $script:lastState -eq 'working') { $script:tidyAt = (Get-Date).AddSeconds(4) }
        if ($script:tidyAt -and $state -ne 'working' -and (Get-Date) -gt $script:tidyAt) {
            $script:tidyAt = $null
            try {
                [System.Runtime.GCSettings]::LargeObjectHeapCompactionMode = 'CompactOnce'
                [System.GC]::Collect()
                # (Until 2026-11-05 the working set was also handed back to
                # Windows here, which pushed the player's own pages out: the
                # next task then stalled the window for seconds while they
                # were read back in. The collection alone frees the memory.)
            }
            catch { }
        }
        $script:lastState = $state

        $script:refreshMarks += "question=$($script:refreshWatch.ElapsedMilliseconds)"
        if ($script:details) { & $showRecent }

        # Next to the clock: how long ago Claude last did something.
        $left = 3600 - $quiet
        $ui.TimeText.Text = if (-not $live.path) { '-' }
        elseif ($left -le 0) { '0m' }
        elseif ($left -lt 60) { "$([int]$left)s" }
        else { "$([int][Math]::Round($left / 60))m" }
        # The panel's error colour once Claude's saved context has gone cold.
        $cold = [bool]($live.path -and $left -le 0)
        if ($cold -ne $script:timeCold) { $script:timeCold = $cold; $ui.TimeText.Foreground = & $brushOf $(if ($cold) { '#FFF48771' } else { '#FFCCCCCC' }) }

        # Reload the picture only when it changes. An empty "image" keeps the last one.
        $image = if ($statusFresh) { "$($status.image)" } else { '' }
        # (Only while the picture area is showing; it is hidden otherwise.)
        if ($image -and $ui.PictureBox.Visibility -eq 'Visible' -and (Test-Path $image)) {
            $time = (Get-Item $image).LastWriteTime
            if ($image -ne $script:shownImage -or $time -ne $script:shownImageTime) {
                try {
                    $bitmap = New-Object System.Windows.Media.Imaging.BitmapImage
                    $bitmap.BeginInit()
                    $bitmap.CacheOption = 'OnLoad'          # do not keep the file locked
                    $bitmap.CreateOptions = 'IgnoreImageCache'
                    $bitmap.DecodePixelHeight = 700
                    $bitmap.UriSource = New-Object System.Uri((Resolve-Path $image).Path)
                    $bitmap.EndInit()
                    $bitmap.Freeze()
                    $ui.Picture.Source = $bitmap
                    $ui.NoPicture.Visibility = 'Collapsed'
                    $script:shownImage = $image
                    $script:shownImageTime = $time
                }
                catch { }
            }
        }
    }

    # Loading animation, as Claude's panel in VS Code (read from its code,
    # Claude Code 2.1.335, 2026-12-03): three dots in a wave. Twelve steps of
    # 120 ms; dot t has the radius 1.35 + 0.45 * cos((step - 3t) / 12 * 2 pi)
    # in a 12-unit box drawn 12.8 px wide (0.8em at 16 px), so each dot grows
    # and shrinks in turn. (Until 2.1.3xx it was twelve star shapes.)
    $spinScale = 12.8 / 12
    $spinDots = @($ui.SpinDot0, $ui.SpinDot1, $ui.SpinDot2)
    $drawSpin = {
        param($step)
        for ($t = 0; $t -lt 3; $t++) {
            $r = (1.35 + 0.45 * [Math]::Cos(($step - $t * 3) / 12 * 2 * [Math]::PI)) * $spinScale
            $d = $spinDots[$t]
            $d.Width = 2 * $r; $d.Height = 2 * $r
            [System.Windows.Controls.Canvas]::SetLeft($d, 5.6 + (2 + 4 * $t) * $spinScale - $r)
            [System.Windows.Controls.Canvas]::SetTop($d, 9 - $r)
        }
    }
    & $drawSpin 0
    # The dots' colour follows the permission mode, as there (dark theme):
    # Claude's orange; the text colour in Accept edits; the button blue
    # in Plan; the error red in Auto and Bypass permissions.
    $script:spinColorOf = ''
    $spinColor = {
        $want = switch ("$($live.mode)") {
            'Accept edits' { '#FFCCCCCC' } 'Plan' { '#FF0E639C' }
            'Auto' { '#FFF48771' } 'Bypass permissions' { '#FFF48771' } default { '#FFD97757' }
        }
        if ($want -ne $script:spinColorOf) { $script:spinColorOf = $want; $b = & $brushOf $want; foreach ($d in $spinDots) { $d.Fill = $b } }
    }
    # Claude's own words (the same 82, kept in English as there); a new one,
    # picked at random, after 2 seconds, then 3 more, then every 5 seconds.
    $words = 'Accomplishing', 'Actioning', 'Actualizing', 'Baking', 'Booping', 'Brewing', 'Calculating', 'Cerebrating',
    'Channeling', 'Churning', 'Clauding', 'Coalescing', 'Cogitating', 'Computing', 'Combobulating', 'Concocting',
    'Considering', 'Contemplating', 'Cooking', 'Crafting', 'Creating', 'Crunching', 'Deciphering', 'Deliberating',
    'Determining', 'Discombobulating', 'Doing', 'Effecting', 'Elucidating', 'Enchanting', 'Envisioning', 'Finagling',
    'Flibbertigibbeting', 'Forging', 'Forming', 'Frolicking', 'Generating', 'Germinating', 'Hatching', 'Herding',
    'Honking', 'Ideating', 'Imagining', 'Incubating', 'Inferring', 'Manifesting', 'Marinating', 'Meandering',
    'Moseying', 'Mulling', 'Mustering', 'Noodling', 'Percolating', 'Perusing', 'Philosophizing', 'Pontificating',
    'Pondering', 'Processing', 'Puttering', 'Puzzling', 'Reticulating', 'Ruminating', 'Schlepping', 'Shimmying',
    'Simmering', 'Smooshing', 'Spelunking', 'Spinning', 'Stewing', 'Sussing', 'Synthesizing', 'Thinking',
    'Tinkering', 'Transmuting', 'Unfurling', 'Unraveling', 'Vibing', 'Wandering', 'Whirring', 'Wibbling',
    'Working', 'Wrangling'
    $script:working = $false
    $script:toolRunning = $false
    $script:shownShare = -1
    $script:shownWord = ''; $script:sweep = 0; $script:wordSlot = -1
    $script:frame = 0
    $spinTimer = New-Object System.Windows.Threading.DispatcherTimer
    $spinTimer.Interval = [TimeSpan]::FromMilliseconds(120)
    $spinTimer.Add_Tick({
            if (-not $script:working) { return }
            $script:frame++
            & $drawSpin ($script:frame % 12)
            & $spinColor
            $seconds = $script:frame * 0.12
            $slot = if ($seconds -lt 2) { 0 } elseif ($seconds -lt 5) { 1 } else { 2 + [int][math]::Floor(($seconds - 5) / 5) }
            if ($slot -eq $script:wordSlot) { return }
            $script:wordSlot = $slot
            $word = $words[$sweepRandom.Next($words.Count)] + '...'
            if ($word -ne $script:shownWord) {
                # The new word is written over the old one by the sweep timer.
                $old = "$($ui.StateText.Text)"
                $script:shownWord = $word; $script:sweep = 0
                $script:sweepChars = $old.PadRight([Math]::Max($old.Length, $word.Length)).ToCharArray()
                if (-not $sweepTimer.IsEnabled) { $sweepTimer.Start() }
            }
        })
    # Writing a new word over the old one, the way Claude's panel does it:
    # every 40 ms one more letter is settled; a block cursor leads, and the
    # two places behind it flicker between a dot, an underscore and the
    # letter that is coming.
    $script:sweepChars = [char[]]@()
    $sweepRandom = New-Object System.Random
    $sweepCursor = [char]0x258C
    $sweepTimer = New-Object System.Windows.Threading.DispatcherTimer
    $sweepTimer.Interval = [TimeSpan]::FromMilliseconds(40)
    $sweepTimer.Add_Tick({
            $target = "$script:shownWord"
            $at = $script:sweep
            if (-not $script:working -or $at - 3 -ge $script:sweepChars.Length) {
                $sweepTimer.Stop()
                if ($ui.StateText.Text -ne $target) { $ui.StateText.Text = $target }
                return
            }
            $script:sweep++
            for ($back = 0; $back -le 3; $back++) {
                $place = $at - $back
                if ($place -lt 0 -or $place -ge $script:sweepChars.Length) { continue }
                # Past the end of the new word, what is left of the old one is wiped.
                $letter = if ($place -lt $target.Length) { $target[$place] } else { [char]' ' }
                $script:sweepChars[$place] = if ($letter -eq [char]' ' -or $back -eq 3) { $letter }
                elseif ($back -eq 0) { $sweepCursor }
                else { ([char]'.', [char]'_', $letter)[$sweepRandom.Next(3)] }
            }
            $ui.StateText.Text = (-join $script:sweepChars).TrimEnd()
        })
    # (Claude's panel 2.1.335: the word in the text colour, weight 500.)
    $ui.StateText.Foreground = & $brushOf '#FFCCCCCC'
    # (The animation's timer runs only while Claude works; the refresh starts and stops it.)

    $timer = New-Object System.Windows.Threading.DispatcherTimer
    $timer.Interval = [TimeSpan]::FromMilliseconds(350)
    # (gc2 = full memory clean-ups during the refresh: a long refresh with
    # gc2=0 was the player's own work, not memory.)
    $timer.Add_Tick({ $gcBefore = [System.GC]::CollectionCount(2); $watch = [System.Diagnostics.Stopwatch]::StartNew(); & $refresh; & $noteSlow "refreshing the window ($($script:refreshMarks -join ' ') end=$($watch.ElapsedMilliseconds) gc2=$([System.GC]::CollectionCount(2) - $gcBefore))" $watch.ElapsedMilliseconds })
    $timer.Start()

    # One timer follows Claude: it reads what is new in the record, and
    # looks whether the helper's question file came or went (a question
    # should appear and go away at once, not at the next slow refresh).
    # It looks 16 times a second while Claude works or a message is on its
    # way, and 8 times a second while nothing is happening.
    $script:heldSeen = $false
    $script:seenState = ''
    $liveTimer = New-Object System.Windows.Threading.DispatcherTimer
    $liveTimer.Interval = [TimeSpan]::FromMilliseconds(60)
    $liveTimer.Add_Tick({
            $held = [System.IO.File]::Exists($hookQuestionFile)
            if ($held -ne $script:heldSeen) { $script:heldSeen = $held; & $refresh }
            # For speed tests (selftest\send_test.ps1): a message left in
            # send_test.json is sent exactly as if it had been typed here,
            # with its files attached.
            $sendTest = Join-Path $dir 'send_test.json'
            if (-not $script:pending -and [System.IO.File]::Exists($sendTest)) {
                try {
                    $wanted = [System.IO.File]::ReadAllText($sendTest) | ConvertFrom-Json
                    [System.IO.File]::Delete($sendTest)
                    if ($wanted.focusDelayMs) { $script:focusDelay = [int]$wanted.focusDelayMs }
                    if ($wanted.pasteDelayMs) { $script:pasteDelay = [int]$wanted.pasteDelayMs }
                    if ("$($wanted.text)") {
                        $ui.MessageInput.Text = "$($wanted.text)"
                        $script:attachments.Clear()
                        foreach ($path in @($wanted.files)) { if ("$path" -and (Test-Path -LiteralPath "$path")) { $script:attachments.Add("$path") } }
                        & $showAttachments
                        if ($wanted.pasteClipboard) { [void](& $pasteAttachment) }
                        & $sendMessage
                    }
                }
                catch { try { "$(Get-Date -Format s)  send test: $_" | Add-Content -Path $errorLog } catch { } }
            }
            # The Mirror button in VS Code: come forward at once, not at
            # the next slower refresh.
            foreach ($ask in 'show.signal', 'unhide.signal', 'hide.signal') {
                if ([System.IO.File]::Exists((Join-Path $dir $ask))) { & $refresh; break }
            }
            # How often Claude's record is looked at. Looking more often (25 ms
            # was tried on 2026-10-12) made no measurable difference: Claude
            # Code itself writes each line 0.1 to 0.2 s after the event, and
            # its reply lines seconds later, so that wait is not here.
            # (30 ms while Claude works is for the words read from VS Code's
            # window, which do arrive that fast.)
            $pace = if ($live.state -eq 'working' -or $script:pending -or $held) { 30 } else { 140 }
            if ($liveTimer.Interval.TotalMilliseconds -ne $pace) { $liveTimer.Interval = [TimeSpan]::FromMilliseconds($pace) }
            $steady = if ($live.state -eq 'working' -or $held) { 350 } else { 600 }
            if ($timer.Interval.TotalMilliseconds -ne $steady) { $timer.Interval = [TimeSpan]::FromMilliseconds($steady) }
            $watch = [System.Diagnostics.Stopwatch]::StartNew()
            try { & $readLive }
            catch {
                # The record could not be read (it may have been moved): let
                # go of it, so the next look opens it afresh.
                try { & $closeRecord } catch { }
                if ("$_" -ne $script:lastLiveError) {
                    $script:lastLiveError = "$_"
                    try { "$(Get-Date -Format s)  live sync: $_" | Add-Content -Path $errorLog } catch { }
                }
            }
            # Early rows the record has not confirmed yet go back to the end.
            try { & $restoreEarly } catch { }
            if ($watch.ElapsedMilliseconds -ge 120) { & $noteSlow "reading Claude's record" $watch.ElapsedMilliseconds }
            $now = "$($live.state)|$($live.activity)|$($live.toolPending)|$($live.lastTokens)|$($live.path)"
            if ($now -ne $script:seenState) { $script:seenState = $now; & $refresh }
            # What was just read is drawn straight away, not at the drawing timer's next tick.
            $grew = [bool]$script:chatDirty
            if ($script:chatDirty) { & $chatTick }
            # New words from VS Code's window, or a reply that has just
            # arrived through the record and takes their place.
            if ($grew -or $script:liveSeen -ne $liveWords.version) {
                $script:liveSeen = $liveWords.version
                try { & $showLiveWords }
                catch { try { Add-Content -Path (Join-Path $dir 'live.log') -Value "$(Get-Date -Format HH:mm:ss.fff)  PROBLEM  $_ (line $($_.InvocationInfo.ScriptLineNumber))" -Encoding ascii } catch { } }
            }
        })
    $liveTimer.Start()
    & $startMark 'setup'
    # ContentRendered = the window's first picture is on the screen.
    $script:startNoted = $false; $script:extrasDone = $false
    $writeStartLog = {
        try {
            $cpu = try { "$((Get-CimInstance Win32_Processor -ErrorAction Stop | Measure-Object LoadPercentage -Average).Average)%" } catch { '?' }
            Add-Content -Path (Join-Path $dir 'start_times.log') -Value "$(Get-Date -Format s)  $($script:startMarks -join ' ')  (laptop busy $cpu)" -Encoding ascii
        }
        catch { }
    }
    $window.Add_ContentRendered({
            if ($script:startNoted) { return }
            $script:startNoted = $true
            & $startMark 'drawn'
            if ($script:extrasDone) { & $writeStartLog }
        })
    $window.Add_Closed({ [System.Windows.Threading.Dispatcher]::CurrentDispatcher.InvokeShutdown() })
    & $refresh
    & $startMark 'first-read'

    # Shown as an ordinary window with its own message loop, not as a dialog:
    # hiding a dialog ends it, and the cross now hides the player.
    # On screen BEFORE the extras load (2026-11-15, user: "it should open in milliseconds"):
    # the extras took 5 to 9 s on a busy laptop and the window used to wait for all of them,
    # so the VS Code button seemed dead. $startPump lets the window draw and answer between
    # the extras' files.
    # Started in the background by VS Code (start.ps1 -Background): stays hidden until the Mirror
    # button asks (show.signal, taken by the refresh above, already showed it if it came first).
    $hiddenSignal = Join-Path $dir 'start_hidden.signal'
    $script:startHidden = $false
    if ([System.IO.File]::Exists($hiddenSignal)) { $script:startHidden = $true; try { [System.IO.File]::Delete($hiddenSignal) } catch { } }
    if (-not $window.IsVisible -and -not $script:startHidden) { $window.Show() }
    $startPump = { try { $window.Dispatcher.Invoke([action] { }, [System.Windows.Threading.DispatcherPriority]::Background) } catch { } }
    & $startPump
    & $startMark 'shown'
    # Extras (alerts, permission box, dashboard, settings, themes, hotkeys...).
    $featFile = Join-Path $dir 'features.ps1'
    if (Test-Path $featFile) { try { . $featFile } catch { "$(Get-Date -Format s)  features.ps1 failed: $($_ | Out-String)" | Add-Content -Path $errorLog } }
    # Welcome tour and sample chat (welcome.ps1).
    $welcomeFileP = Join-Path $dir 'welcome.ps1'
    # Plain words: status line, friendly steps, finished bar, money (plain.ps1).
    $plainFileP = Join-Path $dir 'plain.ps1'
    if (Test-Path $plainFileP) { try { . $plainFileP } catch { "$(Get-Date -Format s)  plain.ps1 failed: $($_ | Out-String)" | Add-Content -Path $errorLog } }
    if (Test-Path $welcomeFileP) { try { . $welcomeFileP } catch { "$(Get-Date -Format s)  welcome.ps1 failed: $($_ | Out-String)" | Add-Content -Path $errorLog } }
    & $startMark 'extras'
    $script:extrasDone = $true
    if ($script:startNoted) { & $writeStartLog }
    if (-not $window.IsVisible -and -not $script:tinyOn -and -not $script:startHidden) { $window.Show() }
    # Started hidden: drawn once, invisible (opacity 0, not in the taskbar, not activated), then
    # hidden again. A window that was never shown took 1.2 to 2.8 s to appear at the first click
    # (Windows builds and draws it then); one already drawn comes back in milliseconds.
    if ($script:startHidden -and -not $window.IsVisible) {
        $was = @{ o = $window.Opacity; a = $window.ShowActivated; t = $window.ShowInTaskbar }
        try {
            $script:shownByClick = $false
            $window.Opacity = 0; $window.ShowActivated = $false; $window.ShowInTaskbar = $false
            $window.Show()
            $window.Dispatcher.Invoke([action] { }, [System.Windows.Threading.DispatcherPriority]::ContextIdle)
            if (-not $script:shownByClick) { $window.Hide() }
        }
        catch { }
        finally { $window.Opacity = $was.o; $window.ShowActivated = $was.a; $window.ShowInTaskbar = $was.t }
        & $startMark 'warmed'
    }
    [System.Windows.Threading.Dispatcher]::Run()
}
catch {
    "$(Get-Date -Format s)  $($_ | Out-String)" | Add-Content -Path $errorLog
}
finally {
    $mutex.ReleaseMutex()
}
