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
            Store.setLink(this, got[0]);
            if (got[1] != null && got[1].matches("[A-Za-z0-9_-]{1,64}")) Store.setTopic(this, got[1]);
            return true;
        }
        return false;
    }

    private void start() {
        String link = Store.link(this);
        if (!Store.valid(link)) { setup(); return; }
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
        if (web.getParent() == null) setContentView(web);
        shown = link;
        web.loadUrl(link);
    }

    private void offline() {
        web.loadDataWithBaseURL(null, "<!doctype html><meta name=viewport content='width=device-width'><body style='background:#252526;color:#ccc;font:15px sans-serif;padding:24px'>"
            + "<h3>Claude Mini Player is not reachable</h3><p>The computer may be off or asleep, or Phone anywhere is turned off. This page opens again by itself when the player is back.</p>"
            + "<p><button onclick='location.href=\"" + shown.replace("\"", "") + "\"' style='padding:10px 18px'>Try again</button> "
            + "<button onclick='ClaudeRemoteApp.setup()' style='padding:10px 18px'>Change link</button></p></body>", "text/html", "utf-8", null);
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
        @JavascriptInterface public String version() { return "1.0"; }
        @JavascriptInterface public void setup() { runOnUiThread(MainActivity.this::setup); }
        @JavascriptInterface public boolean alertsOn() { return AlertService.running; }
    }

    // ------------------------------------------------------------ first run / change link
    private void setup() {
        int pad = dp(20);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad * 2, pad, pad);
        box.setBackgroundColor(Color.rgb(0x25, 0x25, 0x26));
        TextView h = text("Claude Remote", 22, 0xFFCCCCCC); box.addView(h);
        box.addView(text("On the computer: open the browser player, Settings > Phone anywhere (mobile data), Turn on. Scan its QR code with this phone's camera and choose Claude Remote, or paste the link here.", 15, 0xFF9A9A9A));
        final EditText link = edit("https://….trycloudflare.com/?t=…", Store.link(this));
        box.addView(link);
        box.addView(text("ntfy topic (optional): the app finds the player's new address through it after the computer restarts.", 13, 0xFF9A9A9A));
        final EditText topic = edit("ntfy topic", Store.topic(this));
        box.addView(topic);
        Button go = new Button(this);
        go.setText("Connect");
        go.setOnClickListener(v -> {
            String l = link.getText().toString().trim();
            if (!Store.valid(l)) { Toast.makeText(this, "That is not a player link (it must end with ?t=<key>).", Toast.LENGTH_LONG).show(); return; }
            String t = topic.getText().toString().trim();
            if (!t.isEmpty() && !t.matches("[A-Za-z0-9_-]{1,64}")) { Toast.makeText(this, "The ntfy topic may hold only letters, digits, - and _.", Toast.LENGTH_LONG).show(); return; }
            Store.setLink(this, l); Store.setTopic(this, t);
            AlertService.restart(this);
            start();
        });
        box.addView(go);
        ScrollView sv = new ScrollView(this);
        sv.setBackgroundColor(Color.rgb(0x25, 0x25, 0x26));
        sv.addView(box);
        if (web != null && web.getParent() != null) ((ViewGroup) web.getParent()).removeView(web);
        setContentView(sv);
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
    }

    @Override protected void onDestroy() {
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }
}
