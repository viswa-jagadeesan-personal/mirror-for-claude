package com.mirrorforclaude.remote;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * The player's own page, full screen (the same design and buttons as in the
 * browser), plus a first-run screen to paste the "Phone anywhere" link. The
 * alerts come from AlertService, which stays connected in the background.
 */
public class MainActivity extends Activity {
    static final String LINK_CHANGED = "com.mirrorforclaude.remote.LINK_CHANGED";
    private static final int FILES = 7;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private String shown = "";

    private final BroadcastReceiver linkChanged = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) {
            // A quick tunnel got a new address: follow it (the service found it).
            String link = Store.link(MainActivity.this);
            if (web != null && Store.valid(link) && !link.equals(shown)) open(link);
        }
    };

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // Light or dark like the phone until the page says its own colours (bars()).
        paintBars(phoneIsLight() ? Color.rgb(0xF3, 0xF3, 0xF3) : Color.rgb(0x25, 0x25, 0x26), phoneIsLight());
        take(getIntent());
        start();
        Status.refresh(this);   // the widget and tile match the app's own state (also after its data was cleared)
    }

    private boolean phoneIsLight() {
        return (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) != android.content.res.Configuration.UI_MODE_NIGHT_YES;
    }

    @SuppressWarnings("deprecation")
    private void paintBars(int color, boolean light) {
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        android.view.View d = getWindow().getDecorView();
        int f = d.getSystemUiVisibility();
        int bits = android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (Build.VERSION.SDK_INT >= 26 ? android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
        d.setSystemUiVisibility(light ? (f | bits) : (f & ~bits));
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (take(intent)) start();
    }

    @Override protected void onResume() {
        super.onResume();
        IntentFilter f = new IntentFilter(LINK_CHANGED);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(linkChanged, f, Context.RECEIVER_NOT_EXPORTED); else registerReceiver(linkChanged, f);
        // Back in front: in sync at once. The player page opens its live link again if
        // it went quiet (window.mirrorWake); the waiting screen checks the computer now.
        if (web != null && !onSetup && Store.valid(shown)) {
            String url = web.getUrl();
            if (url != null && url.startsWith("http")) web.evaluateJavascript("window.mirrorWake&&mirrorWake()", null);
            else if (!waiting) offlinePage();
        }
    }

    @Override protected void onPause() {
        super.onPause();
        try { unregisterReceiver(linkChanged); } catch (Exception ignored) {}
    }

    /** A link from the QR code, a tapped notification or clauderemote://open?u=..&n=.. */
    private boolean take(Intent intent) {
        if (intent == null) return false;
        Uri d = intent.getData();
        if (d != null && "clauderemote".equals(d.getScheme()) && "add-widget".equals(d.getHost())) { addWidget(); return false; }
        String[] got = Store.fromIntent(d);
        if (got == null) return false;
        if (Store.valid(got[0])) {
            boolean changed = !got[0].trim().equals(Store.link(this));
            keep(got[0]);
            if (got[1] != null && got[1].matches("[A-Za-z0-9_-]{1,64}")) Store.setTopic(this, got[1]);
            // A new QR code while the alerts listen: they move to the new address at once.
            if (changed && AlertService.running) AlertService.restart(this);
            return true;
        }
        return false;
    }

    /** Keeps a link the person gave (QR code, paste). Same computer (a kept address has
     *  the same key) = added to its addresses; another computer or a new key = only it. */
    private void keep(String link) {
        String k = Store.key(link);
        boolean known = false;
        for (String l : Store.links(this)) if (k != null && k.equals(Store.key(l))) known = true;
        if (known) Store.setLink(this, link); else Store.replaceLinks(this, link);
        Store.loggedIn(this);
    }

    private void start() {
        String link = Store.link(this);
        if (Store.loggedOut(this) || !Store.valid(link)) { setup(); return; }
        onSetup = false;
        askOnce();
        AlertService.start(this);
        connectFirst();
    }

    // Opening the app: first a quick "are you there?" to the kept addresses (2.5 s at
    // most; ~50 ms on Wi-Fi when the player runs), then the player page. Loading the
    // page straight away showed a BLANK screen for ~30 s when the computer was away:
    // Windows' firewall drops calls to a port nobody listens on, so the page load
    // only gave up after the network's own time-out (seen 2026-11-08).
    private void connectFirst() {
        open(null);   // the page's view only, nothing loaded; the check below decides what it shows
        web.loadDataWithBaseURL(null, "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><style>body{background:#252526;color:#a6a6a6}@media(prefers-color-scheme:light){body{background:#F3F3F3;color:#616161}}</style><body style='font:15px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:90vh'>Connecting to your computer…</body>", "text/html", "utf-8", null);
        new Thread(() -> {
            String ok = Store.firstWorking(this, 2500);
            runOnUiThread(() -> {
                if (isFinishing() || onSetup) return;
                if (ok != null) { if (!ok.equals(Store.link(this))) Store.setLink(this, ok); open(ok); }
                else { shown = Store.link(this); offlinePage(); }
            });
        }, "claude-remote-connect").start();
    }

    // ------------------------------------------------------------ the player page
    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void open(String link) {
        inGames = false;
        if (web == null) {
            web = new WebView(this);
            web.setBackgroundColor(phoneIsLight() ? Color.rgb(0xF3, 0xF3, 0xF3) : Color.rgb(0x25, 0x25, 0x26));
            WebSettings s = web.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setMediaPlaybackRequiresUserGesture(false);
            s.setUserAgentString(s.getUserAgentString() + " ClaudeRemote/1.0");
            // The design's own sizes, as in Chrome and VS Code: Android's WebView would
            // otherwise shrink or grow the page's text with the phone's font size.
            s.setTextZoom(100);
            web.addJavascriptInterface(new Bridge(), "ClaudeRemoteApp");
            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                    Uri u = r.getUrl();
                    if (Store.origin(u.toString()).equals(Store.origin(shown))) return false;
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException ignored) {}
                    return true;   // other links open in the browser
                }
                @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                    if (r.isForMainFrame()) offline();
                }
                // The computer answered but refused the link (New key pressed there, or
                // too many wrong keys): plain words and the setup screen, never the
                // server's raw error text (seen 2026-11-08 as Chrome's "Pretty print" page).
                @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, android.webkit.WebResourceResponse e) {
                    if (!r.isForMainFrame()) return;
                    int code = e.getStatusCode();
                    if (code != 403 && code != 429) return;
                    runOnUiThread(() -> {
                        if (isFinishing() || onSetup) return;
                        if (web != null) { web.loadUrl("about:blank"); shown = ""; }
                        setup();
                        say(code == 429 ? "The computer stopped this phone for a while after too many wrong keys. Wait 15 minutes, or scan the QR code again."
                            : "The computer answered, but this link's key is old (New key was pressed there). Show the QR code on the computer again and scan the new one.");
                    });
                }
            });
            web.setWebChromeClient(new WebChromeClient() {
                @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                    if (fileCallback != null) fileCallback.onReceiveValue(null);
                    fileCallback = cb;
                    try { startActivityForResult(p.createIntent(), FILES); } catch (ActivityNotFoundException e) { fileCallback = null; return false; }
                    return true;
                }
            });
        }
        if (web.getParent() == null) show(web);
        if (link == null) return;   // only the view (connectFirst shows "Connecting" in it first)
        // Chrome's inspector may look into the page only while it is a player on this
        // phone's USB cable (adb reverse to 127.0.0.1): for the design tests. Never on a real link.
        WebView.setWebContentsDebuggingEnabled("127.0.0.1".equals(Uri.parse(link).getHost()));
        shown = link;
        web.loadUrl(link);
    }

    private boolean tryingOthers = false;

    /** The page did not load: first another kept address of the computer (no scan), then the offline page. */
    private void offline() {
        if (tryingOthers) { offlinePage(); return; }
        tryingOthers = true;
        final String failed = shown;
        new Thread(() -> {
            String other = Store.firstWorking(this, 1500);
            runOnUiThread(() -> {
                tryingOthers = false;
                if (isFinishing() || web == null || onSetup) return;
                if (other != null && !other.equals(failed)) { Store.setLink(this, other); AlertService.restart(this); open(other); }
                else offlinePage();
            });
        }, "claude-remote-others").start();
    }

    // Waiting for the computer: a calm screen, and the player opens BY ITSELF the
    // moment the computer answers (checked every 2 s in the background, no page
    // reloads in between). Before 2026-11-08 it retried every 15 s.
    private volatile boolean waiting = false;
    // The mini games (games.html) the player page handed over (Bridge.keepGames): they need no
    // computer and no internet, so the waiting screen offers them, like a browser's offline game.
    private volatile boolean inGames = false;
    private File gamesFile() { return new File(getFilesDir(), "games.html"); }
    private void playGames() {
        String html = null;
        try (FileInputStream in = new FileInputStream(gamesFile())) {
            ByteArrayOutputStream b = new ByteArrayOutputStream(); byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) b.write(buf, 0, n);
            html = new String(b.toByteArray(), StandardCharsets.UTF_8);
        } catch (Exception e) { return; }
        if (web == null || shown == null || shown.isEmpty()) return;
        // The computer's own address as the base: same best scores (its storage), and the games
        // open the player again by themselves once the computer answers (they keep checking).
        waiting = false; inGames = true;
        web.loadDataWithBaseURL(shown, html, "text/html", "utf-8", null);
    }
    private void offlinePage() {
        inGames = false;
        String host = Uri.parse(shown).getHost();
        boolean games = gamesFile().length() > 1000;
        web.loadDataWithBaseURL(null, "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
            + "<style>body{background:#252526;color:#ccc;font:15px/1.45 system-ui,sans-serif;margin:0;padding:28px 22px}h3{color:#e7e7e7;font-size:19px;margin:0 0 10px}"
            + ".dot{display:inline-block;width:10px;height:10px;border-radius:50%;background:#d97757;margin-right:8px;animation:p 1.2s infinite}@keyframes p{50%{opacity:.25}}"
            + "p{color:#a6a6a6}button{font:inherit;padding:11px 18px;border-radius:6px;border:1px solid #474747;background:#303031;color:#ccc;margin:6px 8px 0 0}button.main{background:#0e639c;border-color:#0e639c;color:#fff}"
            + "@media(prefers-color-scheme:light){body{background:#F3F3F3;color:#333}h3{color:#1f1f1f}p{color:#616161}button{background:#fff;border-color:#d4d4d4;color:#333}}</style>"
            + "<body><h3><span class=dot></span>Waiting for your computer…</h3>"
            + "<p>The player opens here by itself as soon as your computer answers (" + (host == null ? "" : host.replace("<", "")) + ").</p>"
            + "<p>If it does not: wake the computer, check this phone is on the same Wi-Fi, and keep the player running there. Tip: in the player's phone window tick <b>Start when this computer starts</b>, then it is always ready.</p>"
            + (games ? "<button class=main id=games onclick='ClaudeRemoteApp.games()'>Play a game while you wait</button><br>" : "")
            + "<button" + (games ? "" : " class=main") + " id=trynow onclick='this.textContent=\"Checking…\";ClaudeRemoteApp.tryNow()'>Try now</button>"
            + "<button onclick='ClaudeRemoteApp.setup()'>Change link</button>"
            + "<button onclick='ClaudeRemoteApp.logout()'>Log out</button></body>", "text/html", "utf-8", null);
        if (waiting) return;
        waiting = true;
        // Checked every 0.4 s, every address at once (2026-11-15; was one by one every ~4.5 s).
        new Thread(() -> {
            final String link = Store.waitWorking(this, () -> waiting && !isFinishing());
            runOnUiThread(() -> {
                waiting = false;
                // Playing: the game itself offers the way back (no jump out of a round).
                if (link == null || isFinishing() || web == null || onSetup || inGames) return;
                if (!link.equals(Store.link(this))) Store.setLink(this, link);
                AlertService.restart(this);
                open(link);
            });
        }, "claude-remote-wait").start();
    }

    private static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) {} }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        if (req == FILES && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(res, data));
            fileCallback = null;
            return;
        }
        super.onActivityResult(req, res, data);
    }

    @Override public void onBackPressed() {
        if (web != null && web.getParent() != null && web.canGoBack()) web.goBack(); else moveTaskToBack(true);
    }

    /** What the page may ask the app (window.ClaudeRemoteApp). */
    final class Bridge {
        @JavascriptInterface public boolean isApp() { return true; }
        @JavascriptInterface public String version() { return "1.4"; }
        @JavascriptInterface public void setup() { runOnUiThread(MainActivity.this::setup); }
        @JavascriptInterface public boolean alertsOn() { return AlertService.running; }
        @JavascriptInterface public void addWidget() { runOnUiThread(MainActivity.this::addWidget); }
        /** My computers: one list for every computer the app opened (the page's own storage is per computer). */
        @JavascriptInterface public String computers() { return Store.computers(MainActivity.this); }
        @JavascriptInterface public void saveComputers(String json) { Store.saveComputers(MainActivity.this, json); }
        /** Switch to another computer as its QR code would: its link, its alerts. */
        @JavascriptInterface public void openComputer(String link) {
            if (!Store.valid(link)) return;
            runOnUiThread(() -> {
                boolean changed = !link.trim().equals(Store.link(MainActivity.this));
                keep(link);
                if (changed && AlertService.running) AlertService.restart(MainActivity.this);
                start();
            });
        }
        @JavascriptInterface public void logout() { runOnUiThread(MainActivity.this::logOut); }
        /** The player page hands over its copy of the mini games (for the waiting screen). */
        @JavascriptInterface public void keepGames(String html) {
            if (html == null || html.length() > 3_000_000 || !html.contains("MirrorGames")) return;
            new Thread(() -> {
                File f = gamesFile(), tmp = new File(getFilesDir(), "games.html.tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(html.getBytes(StandardCharsets.UTF_8)); }
                catch (Exception e) { return; }
                if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f); }
            }, "claude-remote-games").start();
        }
        /** "Try now" on the waiting screen: one quick look at every address; opens the player the
         *  moment one answers (before, it reloaded the page, which waited for the network's time-out). */
        @JavascriptInterface public void tryNow() {
            new Thread(() -> {
                String ok = Store.firstWorking(MainActivity.this, 1500);
                runOnUiThread(() -> {
                    if (isFinishing() || web == null || onSetup) return;
                    if (ok != null) { waiting = false; if (!ok.equals(Store.link(MainActivity.this))) Store.setLink(MainActivity.this, ok); AlertService.restart(MainActivity.this); open(ok); }
                    else { web.evaluateJavascript("(function(b){if(b)b.textContent='Try now'})(document.getElementById('trynow'))", null); Toast.makeText(MainActivity.this, "Your computer is not answering yet. This opens by itself the moment it does.", Toast.LENGTH_SHORT).show(); }
                });
            }, "claude-remote-try").start();
        }
        @JavascriptInterface public boolean hasGames() { return gamesFile().length() > 1000; }
        @JavascriptInterface public void games() { runOnUiThread(MainActivity.this::playGames); }
        /** The page's background colour: the phone's status and button bars take it (light icons on dark, dark icons on light). */
        @JavascriptInterface public void bars(String color, boolean light) {
            final int c; try { c = Color.parseColor(color); } catch (Exception e) { return; }
            runOnUiThread(() -> paintBars(c, light));
        }
    }

    /** Asks the home screen to place the status widget (Android shows its own "Add" box).
     *  Opened by clauderemote://add-widget or the page (ClaudeRemoteApp.addWidget()). */
    private void addWidget() {
        if (Build.VERSION.SDK_INT < 26) { say("Long-press the home screen, tap Widgets and pick Mirror for Claude."); return; }
        // MIUI refuses silently while its own "Home screen shortcuts" permission (op 10017) is off.
        if (isXiaomi() && !miuiShortcutsAllowed()) {
            new android.app.AlertDialog.Builder(this)
                .setTitle("One switch first")
                .setMessage("Xiaomi phones need \"Home screen shortcuts\" allowed before an app can add a widget. Tap Open, then Other permissions, allow Home screen shortcuts, then come back and add the widget again.")
                .setPositiveButton("Open", (d, w) -> openMiuiPermissions())
                .setNegativeButton("Cancel", null).show();
            return;
        }
        android.appwidget.AppWidgetManager m = getSystemService(android.appwidget.AppWidgetManager.class);
        boolean ok = false;
        try { ok = m != null && m.isRequestPinAppWidgetSupported() && m.requestPinAppWidget(new android.content.ComponentName(this, StatusWidget.class), null, null); } catch (Exception ignored) {}
        if (!ok) say("Long-press the home screen, tap Widgets and pick Mirror for Claude.");
    }

    /** A MIUI switch (op 10017 Home screen shortcuts, 10008 Autostart): its mode, or null when it cannot be read. */
    private Integer miuiOp(int op) {
        try {
            android.app.AppOpsManager ops = (android.app.AppOpsManager) getSystemService(APP_OPS_SERVICE);
            java.lang.reflect.Method m = android.app.AppOpsManager.class.getMethod("checkOpNoThrow", int.class, int.class, String.class);
            return (Integer) m.invoke(ops, op, android.os.Process.myUid(), getPackageName());
        } catch (Exception e) { return null; }
    }

    /** True when allowed, or when it cannot be read (not MIUI-like). */
    private boolean miuiShortcutsAllowed() { Integer v = miuiOp(10017); return v == null || v == android.app.AppOpsManager.MODE_ALLOWED; }

    private String appVersion() { try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return ""; } }

    private void openMiuiPermissions() {
        try {
            startActivity(new Intent("miui.intent.action.APP_PERM_EDITOR").setClassName("com.miui.securitycenter", "com.miui.permcenter.permissions.PermissionsEditorActivity").putExtra("extra_pkgname", getPackageName()));
        } catch (Exception e) {
            try { startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) {}
        }
    }

    /** Log out: page and alerts stop; the computer's addresses stay for "Log in again". */
    private void logOut() {
        Store.logOut(this);
        AlertService.stop(this);
        if (web != null) { web.loadUrl("about:blank"); shown = ""; }
        setup();
        say("Logged out. Tap Log in again to connect without a QR code.");
    }

    /** Log in again with the kept addresses: the first that answers, no scan. */
    private void logInAgain() {
        say(null);
        if (again != null) { again.setEnabled(false); again.setText("Connecting…"); }
        new Thread(() -> {
            String ok = Store.firstWorking(this, 3000);
            runOnUiThread(() -> {
                if (again != null) { again.setEnabled(true); again.setText(againLabel()); }
                if (ok == null) {
                    say("Cannot reach the computer. Check that it is on, the player is open there, and Phone over Wi-Fi or Phone anywhere is on. Then tap Log in again.");
                    return;
                }
                Store.setLink(this, ok);
                Store.loggedIn(this);
                onSetup = false;
                AlertService.restart(this);
                start();
            });
        }, "claude-remote-login").start();
    }

    private String againLabel() {
        String[] l = Store.links(this);
        return "Log in again" + (l.length > 0 ? " (" + Uri.parse(l[0]).getHost() + ")" : "");
    }

    // ------------------------------------------------------------ first run / change link
    private boolean onSetup = false;
    private TextView found, problem;
    private Button useFound, go, again;
    private EditText linkBox, topicBox;

    private void setup() {
        onSetup = true;
        waiting = false;   // no more waiting for the computer in the background
        int pad = dp(20);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad * 2, pad, pad);
        box.setBackgroundColor(Color.rgb(0x25, 0x25, 0x26));
        // The brand: logo and name side by side.
        LinearLayout brand = new LinearLayout(this);
        brand.setOrientation(LinearLayout.HORIZONTAL);
        brand.setGravity(android.view.Gravity.CENTER_VERTICAL);
        android.widget.ImageView logo = new android.widget.ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher);
        logo.setContentDescription("Mirror for Claude logo");
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(36), dp(36));
        lp.rightMargin = dp(12);
        brand.addView(logo, lp);
        brand.addView(text("Mirror for Claude", 24, 0xFFCCCCCC));
        box.addView(brand);
        // Connected before (logged out, or the computer was away): one tap, no QR code.
        again = null;
        if (Store.links(this).length > 0) {
            box.addView(text("This phone remembers your computer.", 15, 0xFFCCCCCC));
            again = button(againLabel(), true);
            again.setContentDescription("Log in again");
            again.setOnClickListener(v -> logInAgain());
            box.addView(again);
            problem = text("", 14, 0xFFF48771);
            problem.setVisibility(android.view.View.GONE);
            box.addView(problem);
            Button forget = button("Forget this computer", false);
            forget.setOnClickListener(v -> new android.app.AlertDialog.Builder(this)
                .setTitle("Forget this computer?")
                .setMessage("The next connection needs the QR code from the computer again.")
                .setPositiveButton("Forget", (d, w) -> { Store.forget(this); AlertService.stop(this); setup(); })
                .setNegativeButton("Cancel", null).show());
            box.addView(forget);
            box.addView(text("Or connect to a computer with a QR code:", 15, 0xFF9A9A9A));
        } else box.addView(text("See and answer Claude from this phone. Two steps:", 15, 0xFFCCCCCC));
        box.addView(text("1.  On the computer, open the player's menu (the three dots) and choose Phone anywhere (any network) or Phone over Wi-Fi, then Turn on.", 15, 0xFF9A9A9A));
        box.addView(text("2.  Scan the QR code with this phone's camera, or copy the link and tap Paste below.", 15, 0xFF9A9A9A));

        // A player link already copied on this phone: one tap.
        found = text("", 14, 0xFFCCCCCC);
        found.setBackgroundColor(0xFF333336); found.setPadding(dp(12), dp(10), dp(12), dp(10));
        found.setVisibility(android.view.View.GONE);
        box.addView(found);
        useFound = button("Connect with the copied link", true);
        useFound.setVisibility(android.view.View.GONE);
        useFound.setOnClickListener(v -> check(String.valueOf(useFound.getTag()), topicBox.getText().toString().trim()));
        box.addView(useFound);

        Button paste = button("Paste copied link", true);
        paste.setOnClickListener(v -> {
            String c = clip();
            if (c == null || c.isEmpty()) { say("Nothing is copied yet. On the computer, press Copy link under the QR code, send it to this phone, copy it here, then tap Paste."); return; }
            linkBox.setText(c);
            if (Store.valid(c)) check(c, topicBox.getText().toString().trim());
            else say("What is copied is not a player link. A player link ends with ?t= and a long key.");
        });
        box.addView(paste);

        box.addView(text("Or type the link:", 13, 0xFF9A9A9A));
        linkBox = edit("https://….trycloudflare.com/?t=…", Store.link(this));
        box.addView(linkBox);
        go = button("Connect", false);
        go.setOnClickListener(v -> {
            String l = linkBox.getText().toString().trim();
            if (!Store.valid(l)) { say("That is not a player link. It starts with http and ends with ?t= and a long key; the easiest way is to scan the QR code."); return; }
            check(l, topicBox.getText().toString().trim());
        });
        box.addView(go);
        if (again == null) {
            problem = text("", 14, 0xFFF48771);
            problem.setVisibility(android.view.View.GONE);
            box.addView(problem);
        }

        box.addView(text("ntfy topic (optional): the app finds the player's new address through it after the computer restarts.", 13, 0xFF777777));
        topicBox = edit("ntfy topic", Store.topic(this));
        box.addView(topicBox);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(Color.rgb(0x25, 0x25, 0x26));
        sv.addView(box);
        if (web != null && web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
        show(sv);
        offerClip();
    }

    /**
     * Shows a view inside the visible part of the screen only: below the status bar,
     * above the navigation bar (and the keyboard). Measured on a Redmi 9 Power: without
     * this the page ran 120 px under the navigation bar and hid the message box's buttons.
     */
    private void show(android.view.View v) {
        android.widget.FrameLayout frame = new android.widget.FrameLayout(this);
        frame.setFitsSystemWindows(true);
        frame.setBackgroundColor(Color.rgb(0x25, 0x25, 0x26));
        frame.addView(v, new android.widget.FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        // MIUI does not report its navigation bar as an inset (the page still ran
        // under it), so what is really visible is measured and the rest left empty.
        frame.getViewTreeObserver().addOnGlobalLayoutListener(() -> {
            android.graphics.Rect seen = new android.graphics.Rect();
            frame.getWindowVisibleDisplayFrame(seen);
            int[] at = new int[2];
            frame.getLocationOnScreen(at);
            int hidden = Math.max(0, at[1] + frame.getHeight() - seen.bottom);
            // Sideways: the camera hole's strip and a side navigation bar too (2026-11-13: the page
            // ran 78 px into the camera strip, Chrome kept clear of it).
            int left = Math.max(0, seen.left - at[0]), right = Math.max(0, at[0] + frame.getWidth() - seen.right);
            if (Build.VERSION.SDK_INT >= 28) {
                try {
                    android.view.WindowInsets wi = frame.getRootWindowInsets();
                    android.view.DisplayCutout dc = wi == null ? null : wi.getDisplayCutout();
                    if (dc != null) { left = Math.max(left, dc.getSafeInsetLeft()); right = Math.max(right, dc.getSafeInsetRight()); }
                } catch (Exception ignored) {}
            }
            if (frame.getPaddingBottom() != hidden || frame.getPaddingLeft() != left || frame.getPaddingRight() != right) frame.setPadding(left, 0, right, hidden);
        });
        setContentView(frame);
    }

    /** Android lets an app read the clipboard only while it has the focus. */
    @Override public void onWindowFocusChanged(boolean has) {
        super.onWindowFocusChanged(has);
        if (has && onSetup) offerClip();
    }

    private void offerClip() {
        if (found == null) return;
        String c = clip();
        boolean ok = c != null && Store.valid(c);
        found.setVisibility(ok ? android.view.View.VISIBLE : android.view.View.GONE);
        useFound.setVisibility(ok ? android.view.View.VISIBLE : android.view.View.GONE);
        if (ok) { found.setText("A player link is copied on this phone:\n" + Uri.parse(c).getHost()); useFound.setTag(c); }
    }

    private String clip() {
        try {
            android.content.ClipboardManager cm = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
            if (cm == null || !cm.hasPrimaryClip() || cm.getPrimaryClip().getItemCount() == 0) return null;
            CharSequence s = cm.getPrimaryClip().getItemAt(0).coerceToText(this);
            return s == null ? null : s.toString().trim();
        } catch (Exception e) { return null; }
    }

    /** Tries the link before keeping it, and says in plain words what is wrong. */
    private void check(String link, String topic) {
        if (!topic.isEmpty() && !topic.matches("[A-Za-z0-9_-]{1,64}")) { say("The ntfy topic may hold only letters, digits, - and _."); return; }
        say(null);
        setBusy(true);
        new Thread(() -> {
            String why = null;
            java.net.HttpURLConnection c = null;
            try {
                c = (java.net.HttpURLConnection) new java.net.URL(Store.origin(link) + "/ping?t=" + Store.key(link)).openConnection();
                c.setConnectTimeout(8000); c.setReadTimeout(8000);
                int code = c.getResponseCode();
                if (code == 403 || code == 429) why = "The computer answered, but this link's key is old or wrong. Show the QR code on the computer again and scan the new one.";
                else if (code != 200) why = "The computer answered with an error (" + code + "). Try again in a moment.";
            } catch (Exception e) {
                String host = Uri.parse(link).getHost();
                why = "Cannot reach the computer (" + host + "). Check that the player is open there and Phone anywhere or Phone over Wi-Fi is on."
                    + (host != null && host.matches("(10|172|192)\\..*") ? " For a Wi-Fi link this phone must be on the same Wi-Fi as the computer." : "");
            } finally { if (c != null) c.disconnect(); }
            final String problemText = why;
            runOnUiThread(() -> {
                setBusy(false);
                if (problemText != null) { say(problemText); return; }
                keep(link); Store.setTopic(this, topic);
                onSetup = false;
                AlertService.restart(this);
                start();
            });
        }, "claude-remote-check").start();
    }

    private void setBusy(boolean busy) {
        if (go == null) return;
        go.setEnabled(!busy); useFound.setEnabled(!busy);
        go.setText(busy ? "Checking the link…" : "Connect");
    }

    private void say(String s) {
        if (problem == null) { if (s != null) Toast.makeText(this, s, Toast.LENGTH_LONG).show(); return; }
        problem.setText(s == null ? "" : s);
        problem.setVisibility(s == null ? android.view.View.GONE : android.view.View.VISIBLE);
    }

    private Button button(String label, boolean main) {
        Button b = new Button(this);
        b.setText(label); b.setAllCaps(false); b.setTextSize(16);
        b.setTextColor(main ? 0xFFFFFFFF : 0xFFCCCCCC);
        b.setBackgroundColor(main ? 0xFFD97757 : 0xFF3C3C3C);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52));
        lp.setMargins(0, dp(8), 0, dp(8));
        b.setLayoutParams(lp);
        return b;
    }

    private TextView text(String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(sp); t.setTextColor(color); t.setPadding(0, dp(6), 0, dp(10));
        return t;
    }

    private EditText edit(String hint, String value) {
        EditText e = new EditText(this);
        e.setHint(hint); e.setText(value); e.setSingleLine(true);
        e.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        e.setTextColor(0xFFCCCCCC); e.setHintTextColor(0xFF777777);
        e.setGravity(Gravity.START);
        return e;
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    /** Notifications allowed (Android 13+), and no battery saver cutting the connection. Asked once each. */
    private void askOnce() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && !Store.asked(this, "notify")) {
            Store.setAsked(this, "notify");
            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, 1);
        }
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        if (pm != null && !pm.isIgnoringBatteryOptimizations(getPackageName()) && !Store.asked(this, "battery")) {
            Store.setAsked(this, "battery");
            try {
                startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
            } catch (Exception ignored) {}
        }
        // Xiaomi / Redmi / POCO: MIUI's own "Autostart" switch is off for new apps and
        // blocks starting again after a phone restart or an update (seen on a Redmi 9 Power).
        // It can be off again later (a phone reset, MIUI cleaning; an update resets only Home screen
        // shortcuts, measured 2026-11-13), so the real
        // switch is read: asked again once per app version while it is off. Unreadable: asked once.
        Integer auto = isXiaomi() ? miuiOp(10008) : null;
        String askKey = auto == null ? "autostart" : "autostart_" + appVersion();
        boolean off = auto == null || auto != android.app.AppOpsManager.MODE_ALLOWED;
        if (isXiaomi() && off && !Store.asked(this, askKey)) {
            Store.setAsked(this, askKey);
            new android.app.AlertDialog.Builder(this)
                .setTitle("One more switch on this phone")
                .setMessage("Xiaomi phones stop apps from starting by themselves. Turn on Autostart for Mirror for Claude, so alerts keep coming after the phone restarts.")
                .setPositiveButton("Open the switch", (d, w) -> openAutostart())
                .setNegativeButton("Later", null)
                .show();
        }
    }

    static boolean isXiaomi() { String m = (Build.MANUFACTURER + " " + Build.BRAND).toLowerCase(); return m.contains("xiaomi") || m.contains("redmi") || m.contains("poco"); }

    private void openAutostart() {
        Intent[] tries = {
            new Intent().setClassName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"),
            new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())),
        };
        for (Intent i : tries) { try { startActivity(i); return; } catch (Exception ignored) {} }
    }

    @Override protected void onDestroy() {
        waiting = false;
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }
}
