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
        getWindow().setStatusBarColor(Color.rgb(0x25, 0x25, 0x26));
        getWindow().setNavigationBarColor(Color.rgb(0x25, 0x25, 0x26));
        take(getIntent());
        start();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (take(intent)) start();
    }

    @Override protected void onResume() {
        super.onResume();
        IntentFilter f = new IntentFilter(LINK_CHANGED);
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(linkChanged, f, Context.RECEIVER_NOT_EXPORTED); else registerReceiver(linkChanged, f);
    }

    @Override protected void onPause() {
        super.onPause();
        try { unregisterReceiver(linkChanged); } catch (Exception ignored) {}
    }

    /** A link from the QR code, a tapped notification or clauderemote://open?u=..&n=.. */
    private boolean take(Intent intent) {
        if (intent == null) return false;
        String[] got = Store.fromIntent(intent.getData());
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
        open(link);
    }

    // ------------------------------------------------------------ the player page
    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void open(String link) {
        if (web == null) {
            web = new WebView(this);
            web.setBackgroundColor(Color.rgb(0x25, 0x25, 0x26));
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
            String other = Store.firstWorking(this, 4000);
            runOnUiThread(() -> {
                tryingOthers = false;
                if (isFinishing() || web == null || onSetup) return;
                if (other != null && !other.equals(failed)) { Store.setLink(this, other); AlertService.restart(this); open(other); }
                else offlinePage();
            });
        }, "claude-remote-others").start();
    }

    private void offlinePage() {
        web.loadDataWithBaseURL(null, "<!doctype html><meta name=viewport content='width=device-width'><body style='background:#252526;color:#ccc;font:15px sans-serif;padding:24px'>"
            + "<h3>Claude Mini Player is not reachable</h3><p>The computer may be off or asleep, or Phone anywhere is turned off. This page opens again by itself when the player is back.</p>"
            + "<p><button onclick='location.href=\"" + shown.replace("\"", "") + "\"' style='padding:10px 18px'>Try again</button> "
            + "<button onclick='ClaudeRemoteApp.setup()' style='padding:10px 18px'>Change link</button> "
            + "<button onclick='ClaudeRemoteApp.logout()' style='padding:10px 18px'>Log out</button></p></body>", "text/html", "utf-8", null);
        web.postDelayed(() -> { if (web != null && !isFinishing()) { String l = Store.link(this); if (Store.valid(l)) open(l); } }, 15000);
    }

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
        @JavascriptInterface public String version() { return "1.1"; }
        @JavascriptInterface public void setup() { runOnUiThread(MainActivity.this::setup); }
        @JavascriptInterface public boolean alertsOn() { return AlertService.running; }
        @JavascriptInterface public void logout() { runOnUiThread(MainActivity.this::logOut); }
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
            String ok = Store.firstWorking(this, 6000);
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
        int pad = dp(20);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad * 2, pad, pad);
        box.setBackgroundColor(Color.rgb(0x25, 0x25, 0x26));
        box.addView(text("Claude Remote", 24, 0xFFCCCCCC));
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
            if (frame.getPaddingBottom() != hidden) frame.setPadding(0, 0, 0, hidden);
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
        if (isXiaomi() && !Store.asked(this, "autostart")) {
            Store.setAsked(this, "autostart");
            new android.app.AlertDialog.Builder(this)
                .setTitle("One more switch on this phone")
                .setMessage("Xiaomi phones stop apps from starting by themselves. Turn on Autostart for Claude Remote, so alerts keep coming after the phone restarts.")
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
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }
}
