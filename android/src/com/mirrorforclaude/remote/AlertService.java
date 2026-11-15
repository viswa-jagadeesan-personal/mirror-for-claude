package com.mirrorforclaude.remote;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Stays connected to the player's light alert stream (/alerts) like a messaging
 * app, and rings with the app's own notifications: Claude needs your OK, has a
 * question, stopped on an error, finished. No Google services: the connection
 * itself carries the alerts (as ntfy's "instant delivery" does). When the
 * player's quick-tunnel address changes, the newest one comes in the stream,
 * or from the ntfy topic after a restart of the computer.
 */
public class AlertService extends Service {
    static volatile boolean running = false;
    // "alerts_chime" plays the app's own chime (res/raw/claude_chime.wav). The old
    // "alerts" channel used the phone's default tone, which is silent when that
    // tone is set to None; a channel's sound cannot be changed once made, so it
    // is a new channel and the old one is removed.
    private static final String CH_ALERT = "alerts_chime";
    private static final String CH_ALERT_OLD = "alerts";
    private static final String CH_QUIET = "quiet";
    private static final String CH_SERVICE = "listening";
    private static final int ID_SERVICE = 1, ID_APPROVAL = 2;
    // Back within seconds when the computer returns (was up to 60 s); still gentle on the battery later on.
    private static final int[] WAITS = { 500, 1000, 1500, 2000, 3000, 5000 };   // at most 5 s (was 20 s): the computer back = alerts and widget live within seconds
    private volatile boolean stop = false;
    private volatile HttpURLConnection conn;
    private Thread worker;
    private final Map<String, String> before = new HashMap<>();
    private boolean first = true;
    private volatile boolean refused = false;
    private String need = "";

    static void start(Context c) {
        // Logged out (or never connected): no listening, also not after a phone restart.
        if (Store.loggedOut(c) || !Store.valid(Store.link(c))) return;
        Intent i = new Intent(c, AlertService.class);
        if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i); else c.startService(i);
    }

    static void restart(Context c) {
        c.stopService(new Intent(c, AlertService.class));
        start(c);
    }

    static void stop(Context c) {
        c.stopService(new Intent(c, AlertService.class));
        Status.offline(c, "Not connected: tap to open");
        NotificationManager nm = (NotificationManager) c.getSystemService(NOTIFICATION_SERVICE);
        if (nm != null) nm.cancelAll();
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        channels();
        Notification n = base(CH_SERVICE).setContentTitle("Mirror for Claude is listening").setContentText("Alerts from Mirror for Claude").setOngoing(true).build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(ID_SERVICE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING);
        else startForeground(ID_SERVICE, n);
        running = true;
        worker = new Thread(this::loop, "claude-remote-alerts");
        worker.start();
        // Back the moment a network is: Android says so, the wait between tries is cut short
        // (2026-11-13: after 20 s without Wi-Fi it took 22 s to come back; the tries were 20 s apart).
        try {
            android.net.ConnectivityManager cm = getSystemService(android.net.ConnectivityManager.class);
            netCb = new android.net.ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(android.net.Network n) { netBack = true; Thread w = worker; if (w != null && conn == null) w.interrupt(); }
            };
            if (cm != null && Build.VERSION.SDK_INT >= 24) cm.registerDefaultNetworkCallback(netCb);
        } catch (Exception ignored) {}
    }
    private android.net.ConnectivityManager.NetworkCallback netCb;
    private volatile boolean netBack = false;

    @Override public int onStartCommand(Intent i, int flags, int id) { return START_STICKY; }

    @Override public void onDestroy() {
        stop = true; running = false;
        try { android.net.ConnectivityManager cm = getSystemService(android.net.ConnectivityManager.class); if (cm != null && netCb != null) cm.unregisterNetworkCallback(netCb); } catch (Exception ignored) {}
        HttpURLConnection c = conn; if (c != null) c.disconnect();
        if (worker != null) worker.interrupt();
        super.onDestroy();
    }

    // ------------------------------------------------------------ the connection
    private void loop() {
        int fails = 0;
        while (!stop) {
            String link = Store.link(this);
            if (!Store.valid(link)) { sleep(5000); continue; }
            try {
                URL u = new URL(Store.origin(link) + "/alerts?t=" + Store.key(link));
                HttpURLConnection c = (HttpURLConnection) u.openConnection();
                conn = c;
                c.setConnectTimeout(15000);
                c.setReadTimeout(10000);   // the player sends a ping every 4 s: 10 s of silence = the link is gone
                c.setRequestProperty("Accept", "text/event-stream");
                c.setRequestProperty("Cache-Control", "no-cache");
                if (c.getResponseCode() == 403) { refused = true; throw new IllegalStateException("key refused"); }
                refused = false;
                if (c.getResponseCode() != 200) throw new IllegalStateException("answer " + c.getResponseCode());
                status("Connected to Mirror for Claude");
                fails = 0;
                BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
                String line;
                while (!stop && (line = r.readLine()) != null) {
                    if (line.startsWith("data: ")) { try { handle(new JSONObject(line.substring(6))); } catch (Exception ignored) {} }
                }
                // The player closed the link (stopped): say so at once, not "Connected" until the next try fails.
                if (!stop) status("Connecting to Mirror for Claude…");
            } catch (Exception e) {
                if (stop) break;
                fails++;
                // Said at once (2026-11-15): the search below takes up to ~12 s (other addresses, then
                // the whole Wi-Fi) and the notification kept saying "Connected" all that time.
                if (!refused && fails < 3) status("Connecting to Mirror for Claude…");
                // Another kept address of the same computer (Wi-Fi at home, anywhere
                // outside, a new quick-tunnel address): switch to it, no new scan.
                String other = Store.firstWorking(this, 4000);
                if (!stop && other != null && !other.equals(Store.link(this))) { follow(other); fails = 0; refused = false; continue; }
                status(refused ? "The link's key is old: tap here, then scan the new QR code from the computer"
                    : fails < 3 ? "Connecting to Mirror for Claude…" : "Mirror for Claude is not reachable (the computer may be off)");
                if (refused || fails >= 3) Status.offline(this, refused ? "The link's key is old: tap to scan again" : "The computer is not reachable");
                if (fails >= 2) newerLink();
            } finally {
                HttpURLConnection c = conn; if (c != null) c.disconnect(); conn = null;
            }
            sleep(WAITS[Math.min(Math.max(fails - 1, 0), WAITS.length - 1)]);
            if (netBack) { netBack = false; fails = 0; }   // a network came back: start again quickly
        }
    }

    /** The newest player link from the ntfy topic (the player sends it there when its address changes). */
    private void newerLink() {
        String topic = Store.topic(this);
        if (topic.isEmpty()) return;
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL("https://ntfy.sh/" + Uri.encode(topic) + "/json?poll=1&since=48h").openConnection();
            c.setConnectTimeout(10000); c.setReadTimeout(15000);
            BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8));
            String line, newest = "";
            while ((line = r.readLine()) != null) {
                try { JSONObject m = new JSONObject(line); String click = m.optString("click", ""); if (Store.valid(click) && m.optString("title", "").contains("Mirror for Claude")) newest = click; } catch (Exception ignored) {}
            }
            if (!newest.isEmpty() && !newest.equals(Store.link(this))) follow(newest);
        } catch (Exception ignored) {
        } finally { if (c != null) c.disconnect(); }
    }

    private void follow(String link) {
        Store.setLink(this, link);
        sendBroadcast(new Intent(MainActivity.LINK_CHANGED).setPackage(getPackageName()));
    }

    // ------------------------------------------------------------ what rings
    private void handle(JSONObject s) {
        Status.fromStream(this, s);   // the widget and the tile
        JSONArray all = s.optJSONArray("links");
        if (all != null) {
            // Every address the player has now: keep them; move only if the one in
            // use is no longer among them (a quick tunnel's address changed, a new key).
            String[] list = new String[all.length()];
            for (int i = 0; i < list.length; i++) list[i] = all.optString(i, "");
            Store.setAllLinks(this, list);
            String cur = Store.link(this);
            boolean still = false;
            for (String l : list) if (l.equals(cur)) still = true;
            if (!still && list.length > 0 && Store.valid(list[0])) follow(list[0]);
        } else {
            // An older player sends only its anywhere address.
            String link = s.optString("link", "");
            if (Store.valid(link) && !link.equals(Store.link(this))) follow(link);
        }
        JSONObject quiet = s.optJSONObject("quiet");
        boolean quietNow = quiet != null && quiet.optBoolean("now", false);
        boolean quietApproval = quiet == null || quiet.optBoolean("approval", true);
        JSONArray chats = s.optJSONArray("chats");
        if (chats != null) {
            for (int i = 0; i < chats.length(); i++) {
                JSONObject c = chats.optJSONObject(i); if (c == null) continue;
                String id = c.optString("id"), st = c.optString("state"), was = before.get(id);
                if (!first && was != null && !was.equals(st)) {
                    if ("failed".equals(st)) ring("Claude stopped", c.optString("title") + ": " + c.optString("activity", "an error"), id.hashCode() + 1000, quietNow, false);
                    // From any active state: also right after you answered its question or Allow box
                    // (it was "approval" then, and finishing straight away did not ring; test found it).
                    else if (("working".equals(was) || "compacting".equals(was) || "approval".equals(was)) && ("done".equals(st) || "waiting".equals(st))) ring("Claude finished", c.optString("title"), id.hashCode() + 2000, quietNow, false);
                }
                before.put(id, st);
            }
        }
        JSONObject p = s.optJSONObject("permission"), q = s.optJSONObject("question");
        String now = p != null ? "p:" + p.optString("id") : q != null ? "q:" + q.optString("id") : "";
        if (!now.equals(need)) {
            if (now.isEmpty()) cancel(ID_APPROVAL);
            else {   // also one already waiting when the app connects
                boolean silent = quietNow && !quietApproval;
                if (p != null) ring("Claude needs your OK", (p.optString("tool") + ": " + p.optString("words")).trim(), ID_APPROVAL, silent, true);
                else ring("Claude has a question", q.optString("text"), ID_APPROVAL, silent, true);
            }
            need = now;
        }
        first = false;
    }

    private void ring(String title, String text, int id, boolean quiet, boolean approval) {
        Notification.Builder b = base(quiet ? CH_QUIET : CH_ALERT)
            .setContentTitle(title).setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setCategory(approval ? Notification.CATEGORY_MESSAGE : Notification.CATEGORY_STATUS);
        if (Build.VERSION.SDK_INT < 26) {
            b.setPriority(quiet ? Notification.PRIORITY_LOW : Notification.PRIORITY_HIGH).setDefaults(quiet ? 0 : Notification.DEFAULT_VIBRATE | Notification.DEFAULT_LIGHTS);
            if (!quiet) b.setSound(chime());
        }
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(id, b.build());
    }

    private void cancel(int id) { NotificationManager nm = getSystemService(NotificationManager.class); if (nm != null) nm.cancel(id); }

    private void status(String text) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) nm.notify(ID_SERVICE, base(CH_SERVICE).setContentTitle("Mirror for Claude").setContentText(text).setOngoing(true).build());
    }

    private Notification.Builder base(String channel) {
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, channel) : new Notification.Builder(this);
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return b.setSmallIcon(R.drawable.ic_stat).setContentIntent(pi).setColor(0xFFD97758).setShowWhen(true);
    }

    private void channels() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        try { nm.deleteNotificationChannel(CH_ALERT_OLD); } catch (Exception ignored) {}
        NotificationChannel a = new NotificationChannel(CH_ALERT, "Claude needs you, stopped, finished", NotificationManager.IMPORTANCE_HIGH);
        a.setSound(chime(), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        a.enableVibration(true); a.setVibrationPattern(new long[] { 0, 300, 120, 300 });
        a.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        nm.createNotificationChannel(a);
        NotificationChannel q = new NotificationChannel(CH_QUIET, "During quiet hours", NotificationManager.IMPORTANCE_LOW);
        nm.createNotificationChannel(q);
        NotificationChannel s = new NotificationChannel(CH_SERVICE, "Listening (keeps the connection)", NotificationManager.IMPORTANCE_MIN);
        s.setShowBadge(false);
        nm.createNotificationChannel(s);
    }

    private Uri chime() { return Uri.parse("android.resource://" + getPackageName() + "/" + R.raw.claude_chime); }

    private void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) {} }
}
