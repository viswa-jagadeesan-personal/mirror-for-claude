# Hands-free talking, the "Hey Claude" wake word and meeting listening.
# Dot-sourced by features.ps1 after smart.ps1 (plain ASCII, no BOM).
#  - Hands-free talking (Smart menu): every sentence said into the microphone
#    goes into the message box and is sent when you pause (1.6 s).
#  - Wake word (setting wakeWord): always listening while the player runs, but
#    acts only on "Hey Claude" / "OK Claude"; the words after it (same breath,
#    or said within 8 s) are sent. "Hey Claude stop / allow / deny" work too.
#  - Meeting (Smart menu, Ctrl+Alt+L): the computer's sound (WASAPI loopback)
#    and the microphone become captions (Them / You) in a Meeting window;
#    questions heard in the computer's sound go to Claude for a short answer
#    (setting meetingAnswers); "note ..." said into the microphone is kept as a
#    note; then summary, action items, follow-up email, transcript to Downloads.
#  - Setting speakAnswers reads Claude's answer to a spoken message aloud;
#    everything heard while the player speaks is dropped (it would hear itself).
# Speech engine: Windows' own (System.Speech), offline, nothing downloaded.
Add-TypeCached hands -ReferencedAssemblies System.Speech -TypeDefinition @'
using System;
using System.IO;
using System.Threading;
using System.Diagnostics;
using System.Collections.Generic;
using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using System.Speech.Recognition;
using System.Speech.AudioFormat;
namespace MiniPlayerHands {
    // A stream the speech engine reads from: Read waits until sound arrives.
    public class FeedStream : Stream {
        readonly Queue<byte[]> parts = new Queue<byte[]>(); byte[] cur; int at; bool closed;
        public void Push(byte[] b) { lock (parts) { if (closed) return; parts.Enqueue(b); Monitor.PulseAll(parts); } }
        public void Finish() { lock (parts) { closed = true; Monitor.PulseAll(parts); } }
        public override int Read(byte[] buf, int off, int count) {
            int n = 0;
            lock (parts) {
                while (n < count) {
                    if (cur == null || at >= cur.Length) {
                        while (parts.Count == 0 && !closed) Monitor.Wait(parts);
                        if (parts.Count == 0) break;
                        cur = parts.Dequeue(); at = 0;
                    }
                    int k = Math.Min(count - n, cur.Length - at);
                    Buffer.BlockCopy(cur, at, buf, off + n, k); at += k; n += k;
                }
            }
            return n;
        }
        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return false; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return -1; } }
        public override long Position { get { return 0; } set { } }
        public override void Flush() { }
        public override long Seek(long o, SeekOrigin s) { return 0; }
        public override void SetLength(long v) { }
        public override void Write(byte[] b, int o, int c) { }
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator {
        [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
    }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient {
        [PreserveSig] int Initialize(int share, int flags, long duration, long period, IntPtr format, IntPtr session);
        [PreserveSig] int GetBufferSize(out uint frames);
        [PreserveSig] int GetStreamLatency(out long latency);
        [PreserveSig] int GetCurrentPadding(out uint padding);
        [PreserveSig] int IsFormatSupported(int share, IntPtr format, out IntPtr closest);
        [PreserveSig] int GetMixFormat(out IntPtr format);
        [PreserveSig] int GetDevicePeriod(out long def, out long min);
        [PreserveSig] int Start();
        [PreserveSig] int Stop();
        [PreserveSig] int Reset();
        [PreserveSig] int SetEventHandle(IntPtr h);
        [PreserveSig] int GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    }
    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient {
        [PreserveSig] int GetBuffer(out IntPtr data, out uint frames, out uint flags, out long pos, out long qpc);
        [PreserveSig] int ReleaseBuffer(uint frames);
        [PreserveSig] int GetNextPacketSize(out uint frames);
    }

    public class Biquad {
        double b0, b1, b2, a1, a2, x1, x2, y1, y2;
        public Biquad(double fs, double fc, double q) {
            double w = 2 * Math.PI * fc / fs, c = Math.Cos(w), al = Math.Sin(w) / (2 * q), a0 = 1 + al;
            b0 = (1 - c) / 2 / a0; b1 = (1 - c) / a0; b2 = b0; a1 = -2 * c / a0; a2 = (1 - al) / a0;
        }
        public double Run(double x) { double y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; }
    }
    // Any sound format -> 16 kHz 16-bit mono: channels averaged, low-pass at
    // 7 kHz (two Butterworth stages; without it the engine heard nonsense),
    // then samples picked by linear interpolation.
    public class Downmix {
        int ch, bits, align; bool isFloat; double step, pos, prev; Biquad lp1, lp2;
        public double Sq; public int SqN;
        public Downmix(int rate, int ch, int bits, bool isFloat, int align) {
            this.ch = ch; this.bits = bits; this.isFloat = isFloat; this.align = align;
            step = rate / 16000.0; lp1 = new Biquad(rate, 7000, 0.5412); lp2 = new Biquad(rate, 7000, 1.3066);
        }
        public void Feed(byte[] raw, int frames, bool silent, List<byte> outp) {
            for (int f = 0; f < frames; f++) {
                double m = 0;
                if (!silent) {
                    for (int c = 0; c < ch; c++) {
                        int at = f * align + c * (bits / 8);
                        if (isFloat && bits == 32) m += BitConverter.ToSingle(raw, at);
                        else if (bits == 16) m += BitConverter.ToInt16(raw, at) / 32768.0;
                        else if (bits == 32) m += BitConverter.ToInt32(raw, at) / 2147483648.0;
                        else if (bits == 24) m += ((raw[at] << 8 | raw[at + 1] << 16 | raw[at + 2] << 24) >> 8) / 8388608.0;
                    }
                    m /= ch;
                }
                m = lp2.Run(lp1.Run(m));
                pos += 1;
                while (pos >= step) {
                    pos -= step;
                    double v = prev + (m - prev) * (1 - pos);   // the output sample falls between prev and m
                    if (v > 1) v = 1; if (v < -1) v = -1;
                    short s = (short)(v * 32767);
                    outp.Add((byte)(s & 0xFF)); outp.Add((byte)((s >> 8) & 0xFF));
                    Sq += v * v; SqN++;
                }
                prev = m;
            }
        }
        // A whole recording (tests): raw bytes in, 16 kHz mono bytes out.
        public static byte[] Convert(byte[] raw, int rate, int ch, int bits, bool isFloat) {
            int align = ch * bits / 8; var o = new List<byte>(); var d = new Downmix(rate, ch, bits, isFloat, align);
            d.Feed(raw, raw.Length / align, false, o); return o.ToArray();
        }
    }
    // What the speakers play, as 16 kHz 16-bit mono for the speech engine.
    // Loopback sends nothing while nothing plays, so silence is filled in to
    // keep the engine's clock running (it ends a sentence on silence).
    public class Loopback {
        public FeedStream Out = new FeedStream();
        public volatile string Problem = "";
        public volatile float Level;
        public long Samples;
        public volatile string Format = "";
        volatile bool stop; Thread th;
        public void Start() { th = new Thread(Run); th.IsBackground = true; th.Name = "loopback"; th.Start(); }
        public void Stop() { stop = true; Out.Finish(); }
        static void Check(int hr, string what) { if (hr < 0) throw new Exception(what + " (0x" + hr.ToString("X8") + ")"); }
        void Run() {
            IAudioClient ac = null; IntPtr fmt = IntPtr.Zero;
            try {
                var en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
                IMMDevice dev; Check(en.GetDefaultAudioEndpoint(0, 0, out dev), "No speakers or headphones found");
                Guid iac = typeof(IAudioClient).GUID; object o;
                Check(dev.Activate(ref iac, 23, IntPtr.Zero, out o), "The speakers could not be opened");
                ac = (IAudioClient)o;
                Check(ac.GetMixFormat(out fmt), "The sound format could not be read");
                int tag = Marshal.ReadInt16(fmt, 0) & 0xFFFF, ch = Marshal.ReadInt16(fmt, 2), rate = Marshal.ReadInt32(fmt, 4);
                int align = Marshal.ReadInt16(fmt, 12), bits = Marshal.ReadInt16(fmt, 14);
                bool isFloat = tag == 3 || (tag == 0xFFFE && Marshal.ReadInt32(fmt, 24) == 3);
                Format = rate + " Hz, " + ch + " channels, " + bits + " bit" + (isFloat ? " float" : "");
                Check(ac.Initialize(0, 0x00020000, 2000000, 0, fmt, IntPtr.Zero), "Listening to the speakers could not start");
                Guid icc = typeof(IAudioCaptureClient).GUID;
                Check(ac.GetService(ref icc, out o), "Listening to the speakers could not start");
                var cc = (IAudioCaptureClient)o;
                Check(ac.Start(), "Listening to the speakers could not start");
                var clock = Stopwatch.StartNew();
                var mix = new Downmix(rate, ch, bits, isFloat, align);
                long lastSound = -1000;
                byte[] raw = new byte[0];
                while (!stop) {
                    var outp = new List<byte>(4096);
                    uint size; mix.Sq = 0; mix.SqN = 0;
                    while (!stop && cc.GetNextPacketSize(out size) >= 0 && size > 0) {
                        IntPtr data; uint frames, flags; long p1, p2;
                        if (cc.GetBuffer(out data, out frames, out flags, out p1, out p2) < 0) break;
                        int bytes = (int)frames * align;
                        if (raw.Length < bytes) raw = new byte[bytes];
                        bool silent = (flags & 2) != 0;
                        if (!silent) Marshal.Copy(data, raw, 0, bytes);
                        cc.ReleaseBuffer(frames);
                        mix.Feed(raw, (int)frames, silent, outp);
                    }
                    double sq = mix.Sq; int sqN = mix.SqN;
                    // Silence only when the speakers have sent nothing for 150 ms (filling
                    // in while sound merely came late put gaps into words).
                    if (outp.Count > 0) lastSound = clock.ElapsedMilliseconds;
                    else if (clock.ElapsedMilliseconds - lastSound > 150) {
                        long due = (long)(clock.Elapsed.TotalSeconds * 16000) - 800;
                        if (Samples < due) { long add = Math.Min(due - Samples, 16000); for (long i = 0; i < add; i++) { outp.Add(0); outp.Add(0); } }
                    }
                    if (outp.Count > 0) { Samples += outp.Count / 2; Out.Push(outp.ToArray()); }
                    Level = sqN > 0 ? (float)Math.Sqrt(sq / sqN) : 0;
                    Thread.Sleep(15);
                }
            } catch (Exception ex) { Problem = ex.Message; }
            finally {
                try { if (ac != null) ac.Stop(); } catch { }
                if (fmt != IntPtr.Zero) Marshal.FreeCoTaskMem(fmt);
                Out.Finish();
            }
        }
    }

    // One listener: the microphone (with the wake words) or the computer's sound.
    // Heard holds "grammar|text" lines: wake, wakeSend or dictation.
    public class Ear : IDisposable {
        SpeechRecognitionEngine engine; Loopback loop;
        public ConcurrentQueue<string> Heard = new ConcurrentQueue<string>();
        public volatile string Partial = "";
        string problem = "";
        public string Problem { get { return loop != null && loop.Problem != "" ? loop.Problem : problem; } }
        public float Level { get { return loop == null ? 0 : loop.Level; } }
        public long Samples { get { return loop == null ? 0 : loop.Samples; } }
        public static float MinDictation = 0.1f, MinWake = 0.5f;
        public static string[] WakeWords = new string[] { "hey claude", "okay claude", "ok claude" };
        static void Load(SpeechRecognitionEngine e, bool wake) {
            e.LoadGrammar(new DictationGrammar() { Name = "dictation" });
            if (!wake) return;
            var w = new Choices(WakeWords);
            e.LoadGrammar(new Grammar(new GrammarBuilder(w)) { Name = "wake", Priority = 127 });
            var ws = new GrammarBuilder(w); ws.AppendDictation();
            e.LoadGrammar(new Grammar(ws) { Name = "wakeSend", Priority = 126 });
        }
        // Each kept sentence's own sound, for the accurate words (speech.js: Parakeet, 2026-11-13).
        // "Hey Claude, run the tests" in one breath: only the words after the wake phrase are kept
        // (by the engine's own word positions), so the better words never start with a misheard
        // "Hey Claude". Old files are removed as new ones come.
        public static string AudioDir = Path.Combine(Path.GetTempPath(), "mirror_voice");
        static int saved = 0;
        static string Save(RecognitionResult r) {
            try {
                if (r == null || r.Audio == null) return "";
                Directory.CreateDirectory(AudioDir);
                if (Interlocked.Increment(ref saved) % 20 == 1) {
                    foreach (var old in Directory.GetFiles(AudioDir, "*.wav")) { try { if (File.GetLastWriteTimeUtc(old) < DateTime.UtcNow.AddMinutes(-10)) File.Delete(old); } catch { } }
                }
                RecognizedAudio a = r.Audio;
                string g = r.Grammar == null ? "" : r.Grammar.Name;
                if (g == "wakeSend" && r.Words.Count > 2) a = r.GetAudioForWordRange(r.Words[2], r.Words[r.Words.Count - 1]);
                string f = Path.Combine(AudioDir, DateTime.UtcNow.Ticks + "_" + saved + ".wav");
                using (var fs = new FileStream(f, FileMode.Create)) a.WriteToWaveStream(fs);
                return f;
            } catch { return ""; }
        }
        static bool Keep(RecognitionResult r) {
            if (r == null || r.Text == null || r.Text.Trim() == "") return false;
            string g = r.Grammar == null ? "" : r.Grammar.Name;
            return r.Confidence >= (g == "dictation" ? MinDictation : MinWake);
        }
        public bool Start(bool computerSound) {
            try {
                engine = new SpeechRecognitionEngine();
                Load(engine, !computerSound);
                if (computerSound) {
                    loop = new Loopback(); loop.Start();
                    engine.SetInputToAudioStream(loop.Out, new SpeechAudioFormatInfo(16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
                } else engine.SetInputToDefaultAudioDevice();
                engine.SpeechHypothesized += (s, e) => { Partial = e.Result == null ? "" : e.Result.Text; };
                engine.SpeechRecognized += (s, e) => { Partial = ""; if (Keep(e.Result)) Heard.Enqueue(e.Result.Grammar.Name + "|" + e.Result.Text + "|" + Save(e.Result)); };
                engine.SpeechRecognitionRejected += (s, e) => { Partial = ""; };
                engine.RecognizeAsync(RecognizeMode.Multiple);
                return true;
            } catch (Exception ex) { problem = ex.Message; Dispose(); return false; }
        }
        // Tests: the live listener (same events, same saved sound) fed from a sound file instead of
        // the microphone, as if it was said into it.
        public bool StartFile(string wav, bool wake) {
            try {
                engine = new SpeechRecognitionEngine();
                Load(engine, wake);
                engine.SetInputToWaveFile(wav);
                engine.SpeechHypothesized += (s, e) => { Partial = e.Result == null ? "" : e.Result.Text; };
                engine.SpeechRecognized += (s, e) => { Partial = ""; if (Keep(e.Result)) Heard.Enqueue(e.Result.Grammar.Name + "|" + e.Result.Text + "|" + Save(e.Result)); };
                engine.SpeechRecognitionRejected += (s, e) => { Partial = ""; };
                engine.RecognizeCompleted += (s, e) => { Partial = ""; };
                engine.RecognizeAsync(RecognizeMode.Multiple);
                return true;
            } catch (Exception ex) { problem = ex.Message; Dispose(); return false; }
        }
        // The same listening, from a sound file (tests): every sentence, "grammar|text" per line.
        public static string HearFile(string wav, bool wake) {
            var all = new List<string>();
            using (var e = new SpeechRecognitionEngine()) {
                Load(e, wake); e.SetInputToWaveFile(wav);
                RecognitionResult r;
                while (true) {
                    try { r = e.Recognize(); } catch (InvalidOperationException) { break; }   // end of the file
                    if (r == null) break;
                    if (Keep(r)) all.Add(r.Grammar.Name + "|" + r.Text);
                }
            }
            return string.Join("\n", all.ToArray());
        }
        // Sound already turned into 16 kHz mono (tests of Downmix).
        public static string HearPcm(byte[] pcm) {
            var all = new List<string>();
            using (var e = new SpeechRecognitionEngine()) {
                Load(e, false);
                e.SetInputToAudioStream(new MemoryStream(pcm), new SpeechAudioFormatInfo(16000, AudioBitsPerSample.Sixteen, AudioChannel.Mono));
                RecognitionResult r;
                while (true) {
                    try { r = e.Recognize(); } catch (InvalidOperationException) { break; }
                    if (r == null) break;
                    if (Keep(r)) all.Add(r.Grammar.Name + "|" + r.Text);
                }
            }
            return string.Join("\n", all.ToArray());
        }
        public static string Engines() {
            var names = new List<string>();
            foreach (var i in SpeechRecognitionEngine.InstalledRecognizers()) names.Add(i.Culture.Name);
            return string.Join(",", names.ToArray());
        }
        public void Dispose() {
            try { if (loop != null) loop.Stop(); } catch { }
            try { if (engine != null) { engine.RecognizeAsyncCancel(); engine.Dispose(); } } catch { }
            engine = null;
        }
    }
}
'@ -ErrorAction SilentlyContinue

# ---------------------------------------------------------------- words
# Pure helpers (tests call them directly).
$handsWakeRx = '^\W*(hey|hi|ok|okay|o\.k\.)[\s,]+(claude|cloud|clyde|claud|clod)\b[\s,.!?]*'
$handsCmdRx = '^(claude\s+|cloud\s+)?(stop|allow|deny|read the reply|open|hide)[.!]?$'
$handsIsQuestion = {
    param([string]$text)
    $t = " $($text.ToLowerInvariant().Trim()) "
    if (($t -split '\s+' | Where-Object { $_ }).Count -lt 3) { return $false }
    if ($t -match '\?') { return $true }
    $lead = '^\s*((so|and|okay|ok|now|well|alright|right|then|next)[\s,]+)*(what|why|how|when|where|who|whom|which|whose|can|could|would|will|should|do|does|did|is|are|was|were|have|has|tell me|explain|describe|walk me|give me|share|talk me)\b'
    if ($t -match $lead) { return $true }
    return $t -match '\b(tell me about|can you|could you|would you|what is|what are|what was|how do|how would|how did|why did|why do|walk me through|explain|describe)\b'
}
# One spoken message from the microphone: a command, "cancel", or text to send.
$handsReadSpoken = {
    param([string]$text)
    $t = ("$text" -replace $handsWakeRx, '').Trim()
    if (-not $t) { return @{ kind = 'empty' } }
    if ($t -match $handsCmdRx) { return @{ kind = 'command'; text = "Claude $($Matches[2].ToLowerInvariant())" } }
    if ($t -match '^(cancel|never mind|nevermind|clear that|scratch that)[.!]?$') { return @{ kind = 'cancel' } }
    return @{ kind = 'send'; text = ($t -replace '[.]$', '') }
}
$handsNoteOf = { param([string]$text) if ("$text" -match '^\W*(take a note|make a note|note that|notes?)\b[\s:,.-]*(.+)$') { $Matches[2].Trim() } else { '' } }
$handsQuestionPrompt = { param([string]$q) "Question heard in my meeting: `"$q`"`nGive me a short, clear answer I can say out loud (2 to 4 sentences, plain words, no tools)." }
if ($HandsTypesOnly) { return }

# ---------------------------------------------------------------- state
$script:handsMic = $null; $script:handsSys = $null
$script:handsFreeOn = $false
$script:handsBuf = ''; $script:handsAt = [datetime]::MinValue; $script:handsArmed = [datetime]::MinValue
$script:handsSysBuf = ''; $script:handsSysAt = [datetime]::MinValue
$script:handsQueue = New-Object System.Collections.Generic.List[string]
$script:handsAwaitSpeak = $false; $script:handsMuteUntil = [datetime]::MinValue
$script:handsVoice = $null; $script:handsShown = ''
$script:meet = $null   # @{ win; ui; file; start; you; them; paused }
$handsPause = 1.6; $handsSysPause = 1.3; $handsWakeWait = 8
$handsDownloads = if ($env:MIRROR_DOWNLOADS) { $env:MIRROR_DOWNLOADS } else { Join-Path $env:USERPROFILE 'Downloads' }
$handsMeetDir = if ($env:MIRROR_MEETINGS) { $env:MIRROR_MEETINGS } else { Join-Path $dir 'meetings' }

# Start or stop the two listeners to match what is switched on.
$handsSync = {
    $wantMic = $script:handsFreeOn -or [bool]$script:featCfg.wakeWord -or ($script:meet -and -not $script:meet.paused)
    $wantSys = [bool]($script:meet -and -not $script:meet.paused)
    if ($wantMic -and -not $script:handsMic) {
        $e = New-Object MiniPlayerHands.Ear
        if ($e.Start($false)) { $script:handsMic = $e; & $featNote 'hands: microphone listening' }
        else { & $featNote "hands: microphone could not start: $($e.Problem)"; & $say "The microphone could not start: $($e.Problem)" }
    }
    elseif (-not $wantMic -and $script:handsMic) { $script:handsMic.Dispose(); $script:handsMic = $null; $script:handsBuf = ''; $script:handsJobs.mic.Clear(); $script:handsJobs.you.Clear(); & $featNote 'hands: microphone off' }
    if ($wantSys -and -not $script:handsSys) {
        $e = New-Object MiniPlayerHands.Ear
        if ($e.Start($true)) { $script:handsSys = $e; & $featNote 'hands: computer sound listening' }
        else { & $featNote "hands: computer sound could not start: $($e.Problem)"; & $say "Listening to the computer's sound could not start: $($e.Problem)" }
    }
    elseif (-not $wantSys -and $script:handsSys) { $script:handsSys.Dispose(); $script:handsSys = $null; $script:handsSysBuf = ''; $script:handsJobs.sys.Clear(); & $featNote 'hands: computer sound off' }
    try { & $handsShowState } catch { }
}

# ---------------------------------------------------------------- the two buttons beside the microphone
# Hands-free (sound bars) and Meeting (two people), left of the microphone in
# the message box. Grey = off; red = on; orange bars = only waiting for "Hey Claude".
$handsIcon = {
    param([string]$name, [string]$tip, [string]$data, [scriptblock]$click)
    $b = New-Object System.Windows.Controls.Button
    try { $b.Style = $window.FindResource('IconButton') } catch { }
    $b.Name = $name; $b.ToolTip = $tip; $b.Margin = '0,6,2,0'; $b.VerticalAlignment = 'Top'
    $p = New-Object System.Windows.Shapes.Path
    $p.Data = [System.Windows.Media.Geometry]::Parse($data); $p.StrokeThickness = 1.8
    $p.StrokeStartLineCap = 'Round'; $p.StrokeEndLineCap = 'Round'
    $p.Stroke = [System.Windows.Media.BrushConverter]::new().ConvertFrom('#FF989898')
    $c = New-Object System.Windows.Controls.Canvas; $c.Width = 24; $c.Height = 24; [void]$c.Children.Add($p)
    $v = New-Object System.Windows.Controls.Viewbox; $v.Width = 14; $v.Height = 14; $v.Child = $c
    $b.Content = $v; $b.Tag = $p
    $b.Add_Click($click)
    $b
}
$handsShowState = {
    if (-not $script:handsButton) { return }
    $conv = [System.Windows.Media.BrushConverter]::new()
    $grey = '#FF989898'; $red = '#FFC74E39'; $orange = '#FFD97757'
    # Like "Hey Google" (2026-11-13): orange = waiting for "Hey Claude" (nothing else is used),
    # red = taking your message after it (sent when you pause), grey = off.
    $taking = (Get-Date) -lt $script:handsArmed -or [bool]$script:handsBuf
    $waiting = $script:handsMic -and ($script:handsFreeOn -or $script:featCfg.wakeWord) -and -not $script:meet
    $hb = if ($waiting -and $taking) { $red } elseif ($waiting) { $orange } else { $grey }
    $script:handsButton.Tag.Stroke = $conv.ConvertFrom($hb)
    $script:handsButton.ToolTip = $(if ($hb -eq $red) { 'Listening to your message: it is sent when you pause (say "cancel" to drop it)' } elseif ($hb -eq $orange) { 'Waiting for "Hey Claude", then your message (click to turn off)' } else { 'Hands-free: say "Hey Claude", then your message' })
    $script:handsTakingShown = $taking
    $script:meetButton.Tag.Stroke = $conv.ConvertFrom($(if ($script:meet) { $red } else { $grey }))
    $script:meetButton.ToolTip = $(if ($script:meet) { 'Meeting is on: captions and answers (click to end, Ctrl+Alt+L)' } else { 'Meeting: captions, answers to questions, summary (Ctrl+Alt+L)' })
}
try {
    $row = $ui.MicButton.Parent
    foreach ($i in 1, 2) { $cd = New-Object System.Windows.Controls.ColumnDefinition; $cd.Width = 'Auto'; [void]$row.ColumnDefinitions.Add($cd) }
    [System.Windows.Controls.Grid]::SetColumn($ui.MicButton, 3)
    $script:handsButton = & $handsIcon 'HandsButton' 'Hands-free talking: just talk, sent when you pause' 'M4,10 V14 M8,7 V17 M12,4 V20 M16,7 V17 M20,10 V14' { & $handsToggle }
    $script:meetButton = & $handsIcon 'MeetButton' 'Meeting: captions, answers to questions, summary (Ctrl+Alt+L)' 'M9,11 A3,3 0 1 0 9,5 A3,3 0 1 0 9,11 Z M3,20 A6,6 0 0 1 15,20 M16,11 A2.5,2.5 0 1 0 16,6 M16.5,14 A5,5 0 0 1 21,20' { & $handsMeetingToggle }
    [System.Windows.Controls.Grid]::SetColumn($script:handsButton, 1); [System.Windows.Controls.Grid]::SetColumn($script:meetButton, 2)
    [void]$row.Children.Add($script:handsButton); [void]$row.Children.Add($script:meetButton)
}
catch { & $featNote "hands buttons: $_" }

$handsToggle = {
    $script:handsFreeOn = -not $script:handsFreeOn
    & $handsSync
    if ($script:handsFreeOn -and $script:handsMic) { & $say 'Hands-free on: say "Hey Claude", then your message. It is sent when you pause. Say "cancel" to drop it, "Claude stop" to stop Claude.' }
    elseif (-not $script:handsFreeOn) { & $say $(if ($script:featCfg.wakeWord) { 'Hands-free off. Still listening for "Hey Claude".' } else { 'Hands-free off.' }) }
}

# ---------------------------------------------------------------- the accurate words (2026-11-13)
# Windows' engine finds where a sentence starts and ends and hears "Hey Claude"; the words
# themselves come from speech.js (Parakeet v3: 7.7% word errors in noise against Windows' and
# Whisper base's much higher, measured on this laptop), ~1.3 s a sentence, in the background.
# Jobs per source: 'mic' (your message), 'you' and 'sys' (meeting captions).
$script:handsJobs = @{ mic = New-Object System.Collections.ArrayList; you = New-Object System.Collections.ArrayList; sys = New-Object System.Collections.ArrayList }
$handsJobStart = {
    param([string]$src, [string]$roughText, [string]$wav, [bool]$translate, [bool]$wake)
    $job = @{ rough = $roughText; best = $null; done = $false; at = Get-Date; proc = $null; wake = $wake }
    if ($wav -and (Test-Path $wav) -and $script:smartNode -and -not $env:MIRROR_NO_SPEECH) {
        try {
            $psi = New-Object System.Diagnostics.ProcessStartInfo
            $psi.FileName = $script:smartNode
            $psi.Arguments = '"' + (Join-Path $dir 'speech.js') + '" "' + $wav + '" --json' + $(if ($translate) { ' --translate' } else { '' })
            $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true; $psi.RedirectStandardOutput = $true
            $job.proc = [System.Diagnostics.Process]::Start($psi)
        } catch { $job.best = $roughText; $job.done = $true }
    } else { $job.best = $roughText; $job.done = $true }
    [void]$script:handsJobs[$src].Add($job)
}
$handsJobPoll = {
    foreach ($src in 'mic', 'you', 'sys') {
        foreach ($j in $script:handsJobs[$src]) {
            if ($j.done) { continue }
            if ($j.proc.HasExited) {
                $r = $null; try { $r = $j.proc.StandardOutput.ReadToEnd() | ConvertFrom-Json } catch { }
                $t = if ($r -and $r.ok -and "$($r.text)".Trim()) { "$($r.text)".Trim() } else { $j.rough }
                if ($j.wake) { $t = ($t -replace $handsWakeRx, '').Trim() }
                $j.best = $t; $j.done = $true; $j.ms = if ($r) { $r.ms } else { 0 }
            }
            elseif (((Get-Date) - $j.at).TotalSeconds -gt 15) { try { $j.proc.Kill() } catch { }; $j.best = $j.rough; $j.done = $true }
        }
    }
}
$handsJobText = { param([string]$src) ((@($script:handsJobs[$src]) | ForEach-Object { if ($_.done) { $_.best } else { $_.rough } }) -join ' ').Trim() }
$handsJobsDone = { param([string]$src) -not (@($script:handsJobs[$src]) | Where-Object { -not $_.done }) }

# A spoken message is ready: run the command, or queue the text to send.
$handsSendSpoken = {
    param([string]$text)
    $m = & $handsReadSpoken $text
    # The words were shown in the box while they were heard; a command or "cancel" takes them away.
    if ($m.kind -ne 'send' -and $ui.MessageInput.Text.Trim() -eq "$text".Trim()) { $ui.MessageInput.Text = '' }
    switch ($m.kind) {
        'command' { & $smartVoiceDo $m.text }
        'cancel' { $ui.MessageInput.Text = ''; & $say 'Dropped.' }
        'send' { & $featNote "hands: send '$($m.text)'"; $script:handsQueue.Add($m.text) }
    }
}

# ---------------------------------------------------------------- meeting window
$handsMeetXaml = @'
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Meeting - Mirror for Claude" Width="430" Height="540" MinWidth="320" MinHeight="300" Topmost="True" Background="#252526" FontFamily="Segoe UI" FontSize="13">
  <Window.Resources>
    <Style TargetType="Button"><Setter Property="Background" Value="#3C3C3C"/><Setter Property="Foreground" Value="#CCCCCC"/><Setter Property="BorderBrush" Value="#474747"/><Setter Property="Padding" Value="10,4"/><Setter Property="Margin" Value="0,0,6,6"/></Style>
  </Window.Resources>
  <Grid Margin="12">
    <Grid.RowDefinitions><RowDefinition Height="Auto"/><RowDefinition Height="Auto"/><RowDefinition Height="*"/><RowDefinition Height="Auto"/><RowDefinition Height="Auto"/><RowDefinition Height="Auto"/></Grid.RowDefinitions>
    <StackPanel Orientation="Horizontal">
      <Ellipse x:Name="Dot" Width="9" Height="9" Fill="#C74E39" Margin="0,0,8,0" VerticalAlignment="Center"/>
      <TextBlock x:Name="State" Text="Listening" Foreground="#CCCCCC"/>
      <TextBlock x:Name="Clock" Text="00:00" Foreground="#9A9A9A" Margin="10,0,0,0"/>
      <TextBlock x:Name="Meter" Foreground="#9A9A9A" Margin="10,0,0,0"/>
    </StackPanel>
    <TextBlock Grid.Row="1" x:Name="Hint" TextWrapping="Wrap" Foreground="#9A9A9A" FontSize="12" Margin="0,6,0,8"
               Text="Tell the others you are taking a transcript. Say &quot;note ...&quot; to keep a note. Questions heard in the computer's sound are answered in the player."/>
    <TextBox Grid.Row="2" x:Name="Captions" IsReadOnly="True" TextWrapping="Wrap" VerticalScrollBarVisibility="Auto" Background="#1E1E1E" Foreground="#CCCCCC" BorderBrush="#474747" Padding="6"/>
    <TextBlock Grid.Row="3" x:Name="Partial" Foreground="#9A9A9A" FontStyle="Italic" TextTrimming="CharacterEllipsis" Margin="0,6,0,0" FontSize="12"/>
    <CheckBox Grid.Row="4" x:Name="Answers" Content="Answer questions heard in the computer's sound" Foreground="#CCCCCC" Margin="0,8,0,0"/>
    <WrapPanel Grid.Row="5" Margin="0,8,0,0">
      <Button x:Name="Summary" Content="Summary"/>
      <Button x:Name="Actions" Content="Action items"/>
      <Button x:Name="Email" Content="Follow-up email"/>
      <Button x:Name="Save" Content="Save transcript"/>
      <Button x:Name="Pause" Content="Pause"/>
      <Button x:Name="StopIt" Content="Stop"/>
    </WrapPanel>
  </Grid>
</Window>
'@
$handsCaption = {
    param([string]$who, [string]$text)
    if (-not $script:meet) { return }
    $line = "[$((Get-Date).ToString('HH:mm:ss'))] ${who}: $text"
    $n = @($text -split '\s+' | Where-Object { $_ }).Count
    if ($who -eq 'You') { $script:meet.you += $n } elseif ($who -eq 'Them') { $script:meet.them += $n }
    try { Add-Content -LiteralPath $script:meet.file -Value $line -Encoding UTF8 } catch { & $featNote "meeting file: $_" }
    $box = $script:meet.ui.Captions
    $box.AppendText($(if ($box.Text) { "`r`n$line" } else { $line })); $box.ScrollToEnd()
}
$handsAsk = {
    param([string]$prompt)
    $script:handsQueue.Add($prompt)
}
$handsMeetOpen = {
    if ($script:meet) { try { $script:meet.win.Activate() } catch { }; return }
    try { New-Item -ItemType Directory -Force $handsMeetDir | Out-Null } catch { }
    $file = Join-Path $handsMeetDir ("meeting-" + (Get-Date).ToString('yyyyMMdd-HHmmss') + '.md')
    Set-Content -LiteralPath $file -Value "# Meeting $((Get-Date).ToString('yyyy-MM-dd HH:mm'))`r`n" -Encoding UTF8
    $w = [Windows.Markup.XamlReader]::Parse($handsMeetXaml)
    $u = @{}; foreach ($n in 'Dot', 'State', 'Clock', 'Meter', 'Hint', 'Captions', 'Partial', 'Answers', 'Summary', 'Actions', 'Email', 'Save', 'Pause', 'StopIt') { $u[$n] = $w.FindName($n) }
    $script:meet = @{ win = $w; ui = $u; file = $file; start = Get-Date; you = 0; them = 0; paused = $false }
    $u.Answers.IsChecked = [bool]$script:featCfg.meetingAnswers
    $u.Answers.Add_Click({ $script:featCfg.meetingAnswers = [bool]$script:meet.ui.Answers.IsChecked; try { & $featSave } catch { } })
    $u.Summary.Add_Click({ & $handsAsk "Read the meeting transcript at $($script:meet.file) and write a short summary: key points, decisions made, open questions." })
    $u.Actions.Add_Click({ & $handsAsk "Read the meeting transcript at $($script:meet.file) and list the action items as a checklist: who does what, by when (say 'not said' when unknown)." })
    $u.Email.Add_Click({ & $handsAsk "Read the meeting transcript at $($script:meet.file) and draft a short follow-up email to the other people in the meeting: thanks, what was agreed, action items, next step." })
    $u.Save.Add_Click({
            try {
                New-Item -ItemType Directory -Force $handsDownloads | Out-Null
                $to = Join-Path $handsDownloads ("Meeting " + $script:meet.start.ToString('yyyy-MM-dd HHmm') + '.md')
                Copy-Item -LiteralPath $script:meet.file -Destination $to -Force
                $script:meet.ui.Hint.Text = "Saved: $to"
            }
            catch { $script:meet.ui.Hint.Text = "Could not save: $_" }
        })
    $u.Pause.Add_Click({
            $script:meet.paused = -not $script:meet.paused
            $script:meet.ui.Pause.Content = $(if ($script:meet.paused) { 'Resume' } else { 'Pause' })
            & $handsSync
        })
    $u.StopIt.Add_Click({ $script:meet.win.Close() })
    $w.Add_Closed({ $script:meet = $null; $script:handsSysBuf = ''; $script:handsJobs.sys.Clear(); $script:handsJobs.you.Clear(); & $handsSync; & $featNote 'hands: meeting ended' })
    try { $w.Left = [Math]::Max(0, $window.Left - $w.Width - 8); $w.Top = $window.Top } catch { }
    $w.Show()
    & $handsSync
    & $featNote "hands: meeting started, transcript $file"
    if (-not $script:handsSys) { $u.Hint.Text = "The computer's sound could not be heard. Captions come from the microphone only." }
}
$handsMeetingToggle = { if ($script:meet) { $script:meet.win.Close() } else { & $handsMeetOpen } }

# ---------------------------------------------------------------- reading answers aloud
$handsSpeak = {
    param([string]$text)
    try {
        if (-not $script:handsVoice) { Add-Type -AssemblyName System.Speech; $script:handsVoice = New-Object System.Speech.Synthesis.SpeechSynthesizer }
        $script:handsVoice.SpeakAsyncCancelAll()
        $plain = ("$text" -replace '```[\s\S]*?```', ' (code) ' -replace '[*_#`>|]', '' -replace '\s+', ' ').Trim()
        if ($plain.Length -gt 1500) { $plain = $plain.Substring(0, 1500) }
        if ($plain) { [void]$script:handsVoice.SpeakAsync($plain); $script:handsMuteUntil = (Get-Date).AddSeconds(1) }
    }
    catch { & $featNote "hands speak: $_" }
}
$handsBaseTick = $featTick
$featTick = {
    param($what)
    & $handsBaseTick $what
    if ($script:handsAwaitSpeak -and $script:featCfg.speakAnswers) { & $handsSpeak "$($live.claude)" }
    $script:handsAwaitSpeak = $false
}

# ---------------------------------------------------------------- the tick (every 200 ms)
$handsTick = {
    # Nothing on: one cheap look and back (it runs 5 times a second).
    if (-not $script:handsMic -and -not $script:handsSys -and -not $script:meet -and -not $script:handsQueue.Count -and -not $script:handsAwaitSpeak -and
        [bool]$script:featCfg.wakeWord -eq $script:handsWakeWas) { return }
    $now = Get-Date
    # The wake word setting changed (Settings window): start or stop the microphone.
    if ([bool]$script:featCfg.wakeWord -ne $script:handsWakeWas) { $script:handsWakeWas = [bool]$script:featCfg.wakeWord; if (-not $env:MIRROR_NO_LISTEN) { & $handsSync } }
    $speaking = $false
    try { $speaking = $script:handsVoice -and "$($script:handsVoice.State)" -eq 'Speaking' } catch { }
    if ($speaking) { $script:handsMuteUntil = $now.AddMilliseconds(700) }
    $muted = $now -lt $script:handsMuteUntil
    $h = ''
    # Microphone.
    while ($script:handsMic -and $script:handsMic.Heard.TryDequeue([ref]$h)) {
        if ($muted) { continue }
        $g, $text, $wav = $h -split '\|', 3
        $wake = $g -in 'wake', 'wakeSend' -or $text -match $handsWakeRx
        $rest = ($text -replace $handsWakeRx, '').Trim()
        $armed = $now -lt $script:handsArmed
        # Like "Hey Google": only "Hey Claude ..." and what follows within a few seconds is used,
        # in hands-free and with the wake word setting alike; nothing else you say goes anywhere.
        # (In one breath the saved sound already starts after the wake words.)
        if ($wake -and $rest) { & $handsJobStart 'mic' $rest $wav $false ($g -ne 'wakeSend'); $script:handsAt = $now; $script:handsArmed = $now.AddSeconds($handsWakeWait) }
        elseif ($wake) { $script:handsArmed = $now.AddSeconds($handsWakeWait); [System.Media.SystemSounds]::Asterisk.Play(); & $say 'Listening... say your message.' }
        elseif ($armed) { & $handsJobStart 'mic' $text $wav $false $false; $script:handsAt = $now; $script:handsArmed = $now.AddSeconds($handsWakeWait) }
        elseif ($script:meet) { & $handsJobStart 'you' $text $wav $false $false }
    }
    # Computer's sound (meeting): the words of the other side, translated into English when asked.
    while ($script:handsSys -and $script:handsSys.Heard.TryDequeue([ref]$h)) {
        if ($muted) { continue }
        $g, $text, $wav = $h -split '\|', 3
        & $handsJobStart 'sys' $text $wav ([bool]$script:featCfg.meetingTranslate) $false; $script:handsSysAt = $now
    }
    & $handsJobPoll
    $script:handsBuf = & $handsJobText 'mic'
    if ($script:handsBuf -and $ui.MessageInput.Text -ne $script:handsBuf) { $ui.MessageInput.Text = $script:handsBuf; $ui.MessageInput.CaretIndex = $ui.MessageInput.Text.Length }
    if ([bool]((Get-Date) -lt $script:handsArmed -or $script:handsBuf) -ne [bool]$script:handsTakingShown) { & $handsShowState }
    $micPartial = if ($script:handsMic) { "$($script:handsMic.Partial)" } else { '' }
    $sysPartial = if ($script:handsSys) { "$($script:handsSys.Partial)" } else { '' }
    # Your own words in a meeting: a caption each, as soon as their accurate words are there.
    while ($script:handsJobs.you.Count -and $script:handsJobs.you[0].done) {
        $t = "$($script:handsJobs.you[0].best)"; $script:handsJobs.you.RemoveAt(0)
        if ($t) { $note = & $handsNoteOf $t; if ($note) { & $handsCaption 'NOTE' $note } else { & $handsCaption 'You' $t } }
    }
    # A pause ends the spoken message (once its accurate words are in, or 6 s later at most).
    $micDone = & $handsJobsDone 'mic'
    if ($script:handsBuf -and -not $micPartial -and ($now - $script:handsAt).TotalSeconds -ge $handsPause -and ($micDone -or ($now - $script:handsAt).TotalSeconds -ge $handsPause + 6)) {
        $text = $script:handsBuf; $script:handsBuf = ''; $script:handsJobs.mic.Clear(); $script:handsArmed = [datetime]::MinValue
        & $handsShowState
        & $handsSendSpoken $text
    }
    $sysBuf = & $handsJobText 'sys'
    if ($sysBuf -and -not $sysPartial -and ($now - $script:handsSysAt).TotalSeconds -ge $handsSysPause -and ((& $handsJobsDone 'sys') -or ($now - $script:handsSysAt).TotalSeconds -ge $handsSysPause + 12)) {
        $text = $sysBuf; $script:handsJobs.sys.Clear()
        & $handsCaption 'Them' $text
        if ($script:meet -and $script:featCfg.meetingAnswers -and (& $handsIsQuestion $text)) { & $featNote "hands: question heard '$text'"; & $handsAsk (& $handsQuestionPrompt $text) }
    }
    # What is being heard right now.
    if ($script:meet) {
        $u = $script:meet.ui
        $p = if ($sysPartial) { "Them: $sysPartial ..." } elseif ($micPartial) { "You: $micPartial ..." } else { '' }
        if ($u.Partial.Text -ne $p) { $u.Partial.Text = $p }
        $span = $now - $script:meet.start
        $u.Clock.Text = '{0:00}:{1:00}' -f [Math]::Floor($span.TotalMinutes), $span.Seconds
        $all = $script:meet.you + $script:meet.them
        if ($all) { $u.Meter.Text = "You $([Math]::Round(100 * $script:meet.you / $all))% / Them $([Math]::Round(100 * $script:meet.them / $all))%" }
        $u.State.Text = $(if ($script:meet.paused) { 'Paused' } else { 'Listening' })
        $u.Dot.Opacity = $(if ($script:meet.paused) { 0.3 } elseif ($script:handsSys -and $script:handsSys.Level -gt 0.01) { 1 } else { 0.6 })
    }
    elseif ($script:handsFreeOn -and $micPartial -and $script:handsShown -ne $micPartial) {
        $script:handsShown = $micPartial; & $say "Hearing: $micPartial ..."
    }
    # Send what is waiting, one at a time.
    if ($script:handsQueue.Count -and -not $script:pending) {
        $next = $script:handsQueue[0]; $script:handsQueue.RemoveAt(0)
        $ui.MessageInput.Text = $next
        & $sendMessage
        $script:handsAwaitSpeak = $true
    }
}
$script:handsTimer = New-Object System.Windows.Threading.DispatcherTimer
$script:handsTimer.Interval = [TimeSpan]::FromMilliseconds(200)
$script:handsTimer.Add_Tick({ try { & $handsTick } catch { & $featNote "hands tick: $_" } })
$script:handsTimer.Start()
$window.Add_Closed({ try { $script:handsTimer.Stop(); if ($script:handsMic) { $script:handsMic.Dispose() }; if ($script:handsSys) { $script:handsSys.Dispose() }; if ($script:meet) { $script:meet.win.Close() } } catch { } })
# Wake word on at start when the setting says so.
$script:handsWakeWas = [bool]$script:featCfg.wakeWord
if ($script:featCfg.wakeWord -and -not $env:MIRROR_NO_LISTEN) { try { & $handsSync } catch { & $featNote "hands start: $_" } }
& $featNote 'hands-free loaded'
