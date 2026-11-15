package com.mirrorforclaude.remote;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

/** The app's few saved values: the player's link in use (with its key), every
 *  address of that computer, logged out or not, and the ntfy topic. */
final class Store {
    private Store() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("claude_remote", Context.MODE_PRIVATE);
    }

    static String link(Context c) { return prefs(c).getString("link", ""); }
    static String topic(Context c) { return prefs(c).getString("topic", ""); }
    static boolean asked(Context c, String what) { return prefs(c).getBoolean("asked_" + what, false); }
    static void setAsked(Context c, String what) { prefs(c).edit().putBoolean("asked_" + what, true).apply(); }

    static void setLink(Context c, String link) {
        String l = link == null ? "" : link.trim();
        prefs(c).edit().putString("link", l).commit();
        if (valid(l)) addLinks(c, new String[] { l });
    }
    static void setTopic(Context c, String topic) { prefs(c).edit().putString("topic", topic == null ? "" : topic.trim()).apply(); }

    // ------------------------------------------------------------ every address of the computer
    // The player tells the app all its addresses (Wi-Fi and anywhere). They are kept
    // (commit(), so a phone restart right after cannot lose them) and tried in turn
    // when the current one stops answering: no new scan after a restart.
    static final int MAX_LINKS = 8;

    static String[] links(Context c) {
        java.util.ArrayList<String> out = new java.util.ArrayList<>();
        try {
            org.json.JSONArray a = new org.json.JSONArray(prefs(c).getString("links", "[]"));
            for (int i = 0; i < a.length(); i++) { String l = a.optString(i, ""); if (valid(l)) out.add(l); }
        } catch (Exception ignored) {}
        return out.toArray(new String[0]);
    }

    /** Adds addresses; one per origin (a newer key for the same address replaces the old). Newest first. */
    static void addLinks(Context c, String[] add) {
        java.util.LinkedHashMap<String, String> byOrigin = new java.util.LinkedHashMap<>();
        for (String l : add) if (valid(l)) byOrigin.put(origin(l.trim()), l.trim());
        for (String l : links(c)) if (!byOrigin.containsKey(origin(l))) byOrigin.put(origin(l), l);
        org.json.JSONArray a = new org.json.JSONArray();
        int n = 0;
        for (String l : byOrigin.values()) { if (n++ >= MAX_LINKS) break; a.put(l); }
        prefs(c).edit().putString("links", a.toString()).commit();
    }

    /** The full list the player sent: it replaces the kept list (old quick-tunnel addresses go). */
    static void setAllLinks(Context c, String[] all) {
        org.json.JSONArray a = new org.json.JSONArray();
        java.util.HashSet<String> seen = new java.util.HashSet<>();
        String cur = link(c);
        for (String l : all) if (valid(l) && seen.add(origin(l)) && a.length() < MAX_LINKS) a.put(l.trim());
        if (valid(cur) && !seen.contains(origin(cur)) && a.length() < MAX_LINKS) a.put(cur);   // keep the one in use
        prefs(c).edit().putString("links", a.toString()).commit();
    }

    /** A QR code of another computer: only its address is kept. */
    static void replaceLinks(Context c, String link) {
        prefs(c).edit().putString("links", new org.json.JSONArray().put(link.trim()).toString()).putString("link", link.trim()).commit();
    }

    // ------------------------------------------------------------ My computers (the page's list, app-wide)
    // A page's own storage belongs to one computer's address; the app keeps the list
    // for all of them. Only entries with a valid player link are kept (12 at most).
    static String computers(Context c) { return prefs(c).getString("computers", "[]"); }

    static void saveComputers(Context c, String json) {
        org.json.JSONArray out = new org.json.JSONArray();
        try {
            org.json.JSONArray a = new org.json.JSONArray(json);
            for (int i = 0; i < a.length() && out.length() < 12; i++) {
                org.json.JSONObject o = a.optJSONObject(i);
                if (o == null || !valid(o.optString("url"))) continue;
                out.put(new org.json.JSONObject().put("url", o.optString("url")).put("name", o.optString("name", "").substring(0, Math.min(80, o.optString("name", "").length())))
                    .put("last", o.optLong("last", 0)));
            }
        } catch (Exception e) { return; }
        prefs(c).edit().putString("computers", out.toString()).apply();
    }

    // ------------------------------------------------------------ log out / log in again
    static boolean loggedOut(Context c) { return prefs(c).getBoolean("logged_out", false); }

    /** Logs out: no link in use, but the addresses stay for "Log in again" (no scan). */
    static void logOut(Context c) { prefs(c).edit().putString("link", "").putBoolean("logged_out", true).commit(); }

    static void loggedIn(Context c) { prefs(c).edit().putBoolean("logged_out", false).commit(); }

    /** Forget this computer completely (the next connection needs a QR code). */
    static void forget(Context c) { prefs(c).edit().putString("link", "").putString("links", "[]").putBoolean("logged_out", false).commit(); }

    /** True when the player answers /ping with this link's key (8 s at most). */
    static int ping(String link, int timeoutMs) {
        java.net.HttpURLConnection h = null;
        try {
            h = (java.net.HttpURLConnection) new java.net.URL(origin(link) + "/ping?t=" + key(link)).openConnection();
            h.setConnectTimeout(timeoutMs); h.setReadTimeout(timeoutMs);
            return h.getResponseCode();
        } catch (Exception e) { return -1; }
        finally { if (h != null) h.disconnect(); }
    }

    /** Every kept address, the one in use first. */
    static java.util.ArrayList<String> order(Context c) {
        String cur = link(c);
        java.util.ArrayList<String> order = new java.util.ArrayList<>();
        if (valid(cur)) order.add(cur);
        for (String l : links(c)) if (!order.contains(l)) order.add(l);
        return order;
    }

    // Asked side by side (2026-11-15): one by one, every address that was gone (an old Wi-Fi
    // address, a closed tunnel; Windows' firewall drops such calls, so each waits its full time)
    // held up the one that answers; reconnecting took several taps and seconds.
    private static final java.util.concurrent.ExecutorService POOL = java.util.concurrent.Executors.newCachedThreadPool();

    /** The kept address that answers first, or null after timeoutMs. All asked at once. Not on the main thread. */
    static String firstWorking(Context c, int timeoutMs) {
        java.util.ArrayList<String> order = order(c);
        if (!order.isEmpty()) {
            java.util.concurrent.CompletionService<String> cs = new java.util.concurrent.ExecutorCompletionService<>(POOL);
            for (String l : order) cs.submit(() -> ping(l, timeoutMs) == 200 ? l : null);
            long end = System.currentTimeMillis() + timeoutMs + 300;
            try {
                for (int i = 0; i < order.size(); i++) {
                    java.util.concurrent.Future<String> f = cs.poll(Math.max(1, end - System.currentTimeMillis()), java.util.concurrent.TimeUnit.MILLISECONDS);
                    if (f == null) break;
                    String r = f.get();
                    if (r != null) return r;
                }
            } catch (Exception ignored) {}
        }
        // The computer's Wi-Fi address may have changed (the router gave it a new one): look for
        // the same player (same door, same key) on this Wi-Fi. Kept, so no new QR scan is needed.
        String found = findOnWifi(c, 700);
        if (found != null) { setLink(c, found); return found; }
        return null;
    }

    interface Go { boolean go(); }

    /** Waits for the computer: every address asked again every 0.4 s, the calls overlapping (one
     *  waiting for its time-out holds nothing up). The first that answers, or null once go() is false. */
    static String waitWorking(Context c, Go go) {
        final java.util.concurrent.atomic.AtomicReference<String> found = new java.util.concurrent.atomic.AtomicReference<>();
        long wifi = 0;
        // Every 0.15 s (2026-11-15; was 0.4 s): the computer is noticed ~125 ms sooner on average.
        // At most 4 calls in flight per address, so a silent one (its 1.5 s time-out) cannot pile up.
        final java.util.concurrent.ConcurrentHashMap<String, java.util.concurrent.atomic.AtomicInteger> busy = new java.util.concurrent.ConcurrentHashMap<>();
        while (go.go() && found.get() == null) {
            for (String l : order(c)) {
                final java.util.concurrent.atomic.AtomicInteger n = busy.computeIfAbsent(l, k -> new java.util.concurrent.atomic.AtomicInteger());
                if (n.get() >= 4) continue;
                n.incrementAndGet();
                POOL.execute(() -> { try { if (found.get() == null && ping(l, 1500) == 200) found.compareAndSet(null, l); } finally { n.decrementAndGet(); } });
            }
            if (System.currentTimeMillis() - wifi > 15000) {
                wifi = System.currentTimeMillis();
                POOL.execute(() -> { String w = findOnWifi(c, 700); if (w != null) { setLink(c, w); found.compareAndSet(null, w); } });
            }
            for (int i = 0; i < 3 && found.get() == null && go.go(); i++) { try { Thread.sleep(50); } catch (InterruptedException e) { return found.get(); } }
        }
        return found.get();
    }

    private static final java.util.regex.Pattern PRIVATE = java.util.regex.Pattern.compile("^(10\\.\\d+|172\\.(1[6-9]|2\\d|3[01])|192\\.168)\\.\\d+\\.\\d+$");
    private static volatile long lastWifiLook = 0;

    /** The player on this Wi-Fi under a new address, or null. At most once a minute; a few seconds. */
    static String findOnWifi(Context c, int perHostMs) {
        if (System.currentTimeMillis() - lastWifiLook < 60000) return null;
        lastWifiLook = System.currentTimeMillis();
        // What to look for: a kept Wi-Fi link (private address): its door and key.
        String old = null;
        java.util.ArrayList<String> all = new java.util.ArrayList<>();
        if (valid(link(c))) all.add(link(c));
        for (String l : links(c)) all.add(l);
        for (String l : all) { Uri u = Uri.parse(l); if ("http".equals(u.getScheme()) && u.getHost() != null && PRIVATE.matcher(u.getHost()).matches() && u.getPort() > 0) { old = l; break; } }
        if (old == null) return null;
        Uri ou = Uri.parse(old);
        final int port = ou.getPort(); final String key = key(old); final String oldHost = ou.getHost();
        // Where: this phone's own Wi-Fi network first, then the old address's network.
        java.util.LinkedHashSet<String> nets = new java.util.LinkedHashSet<>();
        try {
            for (java.net.NetworkInterface ni : java.util.Collections.list(java.net.NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (java.net.InetAddress a : java.util.Collections.list(ni.getInetAddresses())) {
                    String ip = a.getHostAddress();
                    if (a instanceof java.net.Inet4Address && ip != null && PRIVATE.matcher(ip).matches()) nets.add(ip.substring(0, ip.lastIndexOf('.')));
                }
            }
        } catch (Exception ignored) {}
        nets.add(oldHost.substring(0, oldHost.lastIndexOf('.')));
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(48);
        final java.util.concurrent.atomic.AtomicReference<String> hit = new java.util.concurrent.atomic.AtomicReference<>();
        try {
            for (String net : nets) {
                java.util.ArrayList<java.util.concurrent.Future<?>> jobs = new java.util.ArrayList<>();
                for (int i = 1; i < 255; i++) {
                    final String host = net + "." + i;
                    if (host.equals(oldHost)) continue;
                    jobs.add(pool.submit(() -> {
                        if (hit.get() != null) return;
                        String l = "http://" + host + ":" + port + "/?t=" + key;
                        if (ping(l, perHostMs) == 200) hit.compareAndSet(null, l);
                    }));
                }
                for (java.util.concurrent.Future<?> f : jobs) { try { f.get(); } catch (Exception ignored) {} if (hit.get() != null) break; }
                if (hit.get() != null) break;
            }
        } finally { pool.shutdownNow(); }
        return hit.get();
    }

    /** A player link: http(s)://host[:port]/?t=<key>. Anything else is refused. */
    static boolean valid(String link) {
        if (link == null) return false;
        try {
            Uri u = Uri.parse(link.trim());
            String s = u.getScheme();
            String t = u.getQueryParameter("t");
            return ("https".equals(s) || "http".equals(s)) && u.getHost() != null && t != null && t.matches("[0-9a-fA-F]{32,128}");
        } catch (Exception e) { return false; }
    }

    static String origin(String link) {
        Uri u = Uri.parse(link);
        return u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "");
    }

    static String key(String link) { return Uri.parse(link).getQueryParameter("t"); }

    /** clauderemote://open?u=<link>&n=<topic>  or a plain player link. */
    static String[] fromIntent(Uri data) {
        if (data == null) return null;
        if ("clauderemote".equals(data.getScheme())) return new String[] { data.getQueryParameter("u"), data.getQueryParameter("n") };
        return new String[] { data.toString(), null };
    }
}
