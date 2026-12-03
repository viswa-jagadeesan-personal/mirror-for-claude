# Languages for the Windows window (dot-sourced by features.ps1 after the
# other extras; plain ASCII: every non-English word comes from web_i18n.json,
# the same word list as the browser page and the terminal player).
#
# - Tr 'English text' gives the chosen language's words. A key with {name}
#   parts (for example 'Text size {n}%') also matches built sentences such as
#   'Text size 115%'; the filled-in parts are translated too when they are
#   known words.
# - The walker (C#, MiniPlayerLang.Words.Apply) goes through a window and
#   swaps exact English labels: TextBlock text, button / check box / menu
#   words, tooltips, window titles, screen-reader names. It remembers each
#   original, so switching language (or back to English) works at once.
#   It NEVER enters the conversation, the message box, chat titles or
#   Claude's question (names in Words.Skip, elements named 'LangSkip', and
#   every text box), so Claude's and the user's own words are never changed.
# - Windows (settings, dashboard, ...) are walked when they load, menus when
#   they open, and every open window about once a second while a language
#   other than English is chosen.
# Setting: featCfg.language = 'auto' (Windows' display language) or a code.

Add-TypeCached lang -ReferencedAssemblies PresentationFramework, PresentationCore, WindowsBase, System.Xaml @'
using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Data;
using System.Windows.Media;

namespace MiniPlayerLang {
    public static class Words {
        public static string Lang = "en";
        static readonly Dictionary<string, string> exact = new Dictionary<string, string>(StringComparer.Ordinal);
        // Item3 = "short": little fixed text ('Using {x}', 'Read {x}'), so it is used only where the
        // code calls Tr on purpose; the walker would otherwise half-translate Claude's own words.
        static readonly List<Tuple<Regex, string, bool>> patterns = new List<Tuple<Regex, string, bool>>();
        static readonly Dictionary<string, string> seenWalk = new Dictionary<string, string>(StringComparer.Ordinal);
        static readonly Dictionary<string, string> seen = new Dictionary<string, string>(StringComparer.Ordinal);
        public static readonly HashSet<string> Skip = new HashSet<string>(StringComparer.Ordinal);
        static readonly ConditionalWeakTable<DependencyObject, Dictionary<string, string[]>> mem = new ConditionalWeakTable<DependencyObject, Dictionary<string, string[]>>();
        static readonly List<WeakReference> windows = new List<WeakReference>();
        static bool hooked;
        public static int Changed;      // labels changed by the last Apply (tests)
        public static int Visited;      // elements looked at by the last Apply (tests)
        // English labels seen on screen with no translation (tests list them; never filled in English).
        public static readonly HashSet<string> Missing = new HashSet<string>(StringComparer.Ordinal);

        static readonly HashSet<string> values = new HashSet<string>(StringComparer.Ordinal);
        // Every translation made so far, in any language -> its English. Lets the walker turn text the
        // code translated before a language switch (a tooltip set once) back into English first.
        static readonly Dictionary<string, string> back = new Dictionary<string, string>(StringComparer.Ordinal);
        static void Remember(string tr, string en) { if (tr == en || string.IsNullOrEmpty(tr)) return; if (back.Count > 20000) back.Clear(); back[tr] = en; }
        public static void Clear() { exact.Clear(); patterns.Clear(); seen.Clear(); seenWalk.Clear(); values.Clear(); Missing.Clear(); }
        public static int Count { get { return exact.Count; } }
        public static void Add(string en, string tr) {
            if (string.IsNullOrEmpty(en) || string.IsNullOrEmpty(tr)) return;
            exact[en] = tr; values.Add(tr); Remember(tr, en);
            if (en.IndexOf('{') < 0) return;
            string esc = Regex.Escape(en);
            string pat = Regex.Replace(esc, @"\\\{(\w+)}", m => "(?<" + m.Groups[1].Value + ">.+?)");
            int letters = Regex.Replace(en, @"\{\w+}", "").Length - Regex.Replace(en, @"\{\w+}|[A-Za-z]", "").Length;
            if (pat != esc) patterns.Add(Tuple.Create(new Regex("^" + pat + "$", RegexOptions.Singleline | RegexOptions.CultureInvariant), tr, letters < 12));
        }
        public static string T(string s) { return T(s, false); }
        public static string T(string s, bool walker) {
            if (string.IsNullOrEmpty(s) || Lang == "en") return s;
            string r;
            if (exact.TryGetValue(s, out r)) return r;
            var cache = walker ? seenWalk : seen;
            if (cache.TryGetValue(s, out r)) return r;
            r = Find(s, walker);
            if (cache.Count > 5000) cache.Clear();
            cache[s] = r;
            Remember(r, s);
            return r;
        }
        static string Find(string s, bool walker) {
            string core = s.Trim();
            string r;
            if (core.Length != s.Length && core.Length > 0 && exact.TryGetValue(core, out r)) {
                int lead = s.IndexOf(core, StringComparison.Ordinal);
                return s.Substring(0, lead) + r + s.Substring(lead + core.Length);
            }
            // A tooltip or message of several lines: each line on its own.
            if (s.IndexOf((char)10) >= 0) {
                var parts = s.Split((char)10); bool any = false;
                for (int i = 0; i < parts.Length; i++) { string line = parts[i].TrimEnd((char)13); string one = T(line, walker); if (one != line) { parts[i] = one; any = true; } }
                if (any) return string.Join(((char)10).ToString(), parts);
            }
            foreach (var p in patterns) {
                if (walker && p.Item3) continue;
                var m = p.Item1.Match(s);
                if (!m.Success) continue;
                return Regex.Replace(p.Item2, @"\{(\w+)}", mm => {
                    var g = m.Groups[mm.Groups[1].Value];
                    if (!g.Success) return mm.Value;
                    string v = g.Value, vr;
                    return exact.TryGetValue(v, out vr) ? vr : v;
                });
            }
            return s;
        }

        // What a property should show now; null = leave it.
        static string Fix(DependencyObject el, string prop, string now) {
            if (now == null) return null;
            Dictionary<string, string[]> h; string[] pair = null;
            if (mem.TryGetValue(el, out h)) h.TryGetValue(prop, out pair);
            string en = (pair != null && pair[1] == now) ? pair[0] : now;
            // Text the code translated on purpose (Tr) is recognised and re-translated with the
            // full rules; only fresh English uses the walker's careful rules (no short {name} keys).
            string old; bool known = false;
            if (en == now && back.TryGetValue(now, out old)) { en = old; known = true; }
            string want = Lang == "en" ? en : T(en, !known);
            if (want == en && Lang != "en" && Regex.IsMatch(en, "[A-Za-z]{2}") && !values.Contains(en) && Missing.Count < 2000) Missing.Add(en);
            if (pair == null && want == now) return null;
            if (h == null) { h = new Dictionary<string, string[]>(StringComparer.Ordinal); mem.Add(el, h); }
            h[prop] = new[] { en, want };
            return want == now ? null : want;
        }
        static bool Bound(DependencyObject d, DependencyProperty p) { return BindingOperations.IsDataBound(d, p); }

        public static int Apply(DependencyObject root) {
            Changed = 0; Visited = 0;
            if (root == null) return 0;
            var stack = new Stack<DependencyObject>();
            var done = new HashSet<DependencyObject>();
            stack.Push(root);
            while (stack.Count > 0) {
                var d = stack.Pop();
                if (d == null || !done.Add(d)) continue;
                Visited++;
                var fe = d as FrameworkElement;
                // Never translated; a single label marked LangSkip (a chat title) still gets its reading direction.
                if (fe != null && fe.Name == "LangSkip" && d is TextBlock) { Direction((TextBlock)d); continue; }
                if (fe != null && !string.IsNullOrEmpty(fe.Name) && (fe.Name == "LangSkip" || Skip.Contains(fe.Name))) continue;
                if (d is TextBoxBase || d is PasswordBox) continue;
                One(d);
                if (fe != null && fe.ContextMenu != null) stack.Push(fe.ContextMenu);
                if (fe != null && fe.ToolTip is DependencyObject) stack.Push((DependencyObject)fe.ToolTip);
                if (d is Visual || d is System.Windows.Media.Media3D.Visual3D) {
                    int n = VisualTreeHelper.GetChildrenCount(d);
                    for (int i = 0; i < n; i++) stack.Push(VisualTreeHelper.GetChild(d, i));
                }
                foreach (object c in LogicalTreeHelper.GetChildren(d)) { var cd = c as DependencyObject; if (cd != null) stack.Push(cd); }
            }
            return Changed;
        }
        static readonly ConditionalWeakTable<TextBlock, object> turned = new ConditionalWeakTable<TextBlock, object>();
        static readonly Regex arabic = new Regex("[\u0600-\u06FF\u0750-\u077F]", RegexOptions.Compiled);
        // Arabic labels read right to left (only labels the walker turned are turned back).
        static void Direction(TextBlock tb) {
            object x;
            bool rtl = Lang == "ar" && !string.IsNullOrEmpty(tb.Text) && arabic.IsMatch(tb.Text);
            if (rtl && tb.FlowDirection != FlowDirection.RightToLeft) { tb.FlowDirection = FlowDirection.RightToLeft; turned.Remove(tb); turned.Add(tb, true); }
            else if (!rtl && tb.FlowDirection == FlowDirection.RightToLeft && turned.TryGetValue(tb, out x)) { tb.FlowDirection = FlowDirection.LeftToRight; turned.Remove(tb); }
        }
        static void One(DependencyObject d) {
            string v;
            var tb = d as TextBlock;
            if (tb != null && tb.Inlines.Count <= 1 && !Bound(tb, TextBlock.TextProperty)) { v = Fix(tb, "Text", tb.Text); if (v != null) { tb.Text = v; Changed++; } }
            if (tb != null) Direction(tb);
            var hi = d as HeaderedItemsControl;
            if (hi != null && hi.Header is string) { v = Fix(hi, "Header", (string)hi.Header); if (v != null) { hi.Header = v; Changed++; } }
            var hc = d as HeaderedContentControl;
            if (hc != null && hc.Header is string) { v = Fix(hc, "Header", (string)hc.Header); if (v != null) { hc.Header = v; Changed++; } }
            var cc = d as ContentControl;
            if (cc != null && cc.Content is string && !(d is Window) && !Bound(cc, ContentControl.ContentProperty)) { v = Fix(cc, "Content", (string)cc.Content); if (v != null) { cc.Content = v; Changed++; } }
            var w = d as Window;
            if (w != null) { v = Fix(w, "Title", w.Title); if (v != null) { w.Title = v; Changed++; } }
            var fe = d as FrameworkElement;
            if (fe != null && fe.ToolTip is string) { v = Fix(fe, "ToolTip", (string)fe.ToolTip); if (v != null) { fe.ToolTip = v; Changed++; } }
            if (fe != null) {
                string an = AutomationProperties.GetName(fe);
                if (!string.IsNullOrEmpty(an)) { v = Fix(fe, "AName", an); if (v != null) { AutomationProperties.SetName(fe, v); Changed++; } }
            }
        }

        // Walks windows when they load and menus when they open; Tick() walks
        // every open window again (texts set later by the player's code).
        public static void Hook() {
            if (hooked) return; hooked = true;
            EventManager.RegisterClassHandler(typeof(Window), FrameworkElement.LoadedEvent, new RoutedEventHandler((s, e) => {
                var w = s as Window; if (w == null) return;
                Track(w); if (Lang != "en") Apply(w);
            }), true);
            EventManager.RegisterClassHandler(typeof(ContextMenu), ContextMenu.OpenedEvent, new RoutedEventHandler((s, e) => { if (Lang != "en") Apply(s as DependencyObject); }), true);
            EventManager.RegisterClassHandler(typeof(ToolTip), ToolTip.OpenedEvent, new RoutedEventHandler((s, e) => { if (Lang != "en") Apply(s as DependencyObject); }), true);
        }
        public static void Track(Window w) {
            windows.RemoveAll(r => !r.IsAlive);
            foreach (var r in windows) if (r.Target == w) return;
            windows.Add(new WeakReference(w));
            w.Closed += (s, e) => windows.RemoveAll(r => !r.IsAlive || r.Target == s);
        }
        public static int Tick(bool force) {
            if (Lang == "en" && !force) return 0;
            int all = 0;
            windows.RemoveAll(r => !r.IsAlive);
            foreach (var r in windows.ToArray()) {
                var w = r.Target as Window;
                if (w == null) continue;
                if (!w.IsLoaded && !force) continue;
                all += Apply(w);
            }
            return all;
        }
    }
}
'@

$script:langFile = Join-Path $dir 'web_i18n.json'
$script:langNames = [ordered]@{ auto = 'Automatic'; en = 'English'; es = 'Espanol'; pt = 'Portugues'; fr = 'Francais'; de = 'Deutsch'; ja = 'Japanese'; zh = 'Chinese'; hi = 'Hindi'; ar = 'Arabic' }
# The languages' own names (non-ASCII, so built from code points).
$langOwn = @{ es = 'Espa' + [char]0xF1 + 'ol'; pt = 'Portugu' + [char]0xEA + 's'; fr = 'Fran' + [char]0xE7 + 'ais'; ja = -join ([char[]](0x65E5, 0x672C, 0x8A9E)); zh = -join ([char[]](0x4E2D, 0x6587)); hi = -join ([char[]](0x939, 0x93F, 0x928, 0x94D, 0x926, 0x940)); ar = -join ([char[]](0x627, 0x644, 0x639, 0x631, 0x628, 0x64A, 0x629)) }
foreach ($k in $langOwn.Keys) { $script:langNames[$k] = $langOwn[$k] }

function Tr([string]$s) { [MiniPlayerLang.Words]::T($s) }

# Loads the chosen language (setting 'language'; auto = Windows' display language).
$langLoad = {
    $want = "$($script:featCfg.language)"
    if (-not $want -or $want -eq 'auto') { $want = [System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName }
    $table = $null
    # .NET's reader, not ConvertFrom-Json: that one ignores letter case and refuses the
    # whole file when two keys differ only in case ('dark' for the page, 'Dark' here).
    try {
        Add-Type -AssemblyName System.Web.Extensions
        $reader = New-Object System.Web.Script.Serialization.JavaScriptSerializer
        $reader.MaxJsonLength = [int]::MaxValue
        $table = $reader.DeserializeObject([System.IO.File]::ReadAllText($script:langFile, [System.Text.Encoding]::UTF8))
    }
    catch { & $featNote "languages: web_i18n.json not read: $_" }
    # "harvest" (tests): nothing translated, every English label seen is listed in bridge\lang_missing.txt.
    if ($want -ne 'harvest' -and (-not $table -or -not $table.ContainsKey($want))) { $want = 'en' }
    [MiniPlayerLang.Words]::Clear()
    if ($want -ne 'en' -and $want -ne 'harvest') { foreach ($p in $table[$want].GetEnumerator()) { [MiniPlayerLang.Words]::Add($p.Key, "$($p.Value)") } }
    [MiniPlayerLang.Words]::Lang = $want
    # Simple English (Phase 7, setting simpleEnglish): English with the plainer labels of simple_en.json.
    if ($want -eq 'en' -and $script:featCfg.simpleEnglish) {
        try {
            $simple = $reader.DeserializeObject([System.IO.File]::ReadAllText((Join-Path $dir 'simple_en.json'), [System.Text.Encoding]::UTF8)).words
            foreach ($k in $simple.Keys) { [MiniPlayerLang.Words]::Add($k, "$($simple[$k])") }
            [MiniPlayerLang.Words]::Lang = 'en-simple'
        }
        catch { & $featNote "simple English: $_" }
    }
    $script:langNow = $want
    # Settings saves skip this reload while these two stay the same (parity.ps1 $parApplySaved).
    $script:parLangKey = "$($script:featCfg.language)|$([bool]$script:featCfg.simpleEnglish)"
    # A status message from before the switch would stay in the old language: cleared.
    try { & $langSayEnglish '' } catch { }
    # Parts that build their own words draw again (button names, chat list, weekly bar, info line).
    try { if ($featApplyLabels) { & $featApplyLabels }; if ($chatsRender) { & $chatsRender }; if ($usageApply) { $script:usageKey = ''; & $usageApply }; if ($phaseRender) { $script:phaseShown = $null; & $phaseRender }; if ($smartShow) { & $smartShow }; if ($sendRefresh) { & $sendRefresh }; if ($script:chatsPastWin -and $script:chatsPastWin.IsVisible -and $script:chatsPastFill) { & $script:chatsPastFill $script:chatsPastWin.FindName('PastFind').Text } } catch { & $featNote "languages: redraw: $_" }
    # Arabic: the window keeps its layout; each Arabic label runs right to left by itself.
    [void][MiniPlayerLang.Words]::Tick($true)
}
foreach ($n in 'ChatPanel', 'ClaudeScroll', 'QuestionPanel', 'QuestionScroll', 'MessageInput', 'RecentText', 'RecentScroll', 'UserText', 'ProjectText', 'TitleText', 'StepText', 'QueuePanel', 'AttachText', 'ModelText', 'PinnedPrompt') { [void][MiniPlayerLang.Words]::Skip.Add($n) }
# Every status line message ($say) and alert in the chosen language.
$langSayEnglish = $say
$say = { param($text) & $langSayEnglish (Tr "$text") }
[MiniPlayerLang.Words]::Hook()
[MiniPlayerLang.Words]::Track($window)
& $langLoad
