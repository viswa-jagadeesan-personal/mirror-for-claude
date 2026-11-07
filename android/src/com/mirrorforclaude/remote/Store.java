package com.mirrorforclaude.remote;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

/** The app's few saved values: the player's link (with its key) and the ntfy topic. */
final class Store {
    private Store() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("claude_remote", Context.MODE_PRIVATE);
    }

    static String link(Context c) { return prefs(c).getString("link", ""); }
    static String topic(Context c) { return prefs(c).getString("topic", ""); }
    static boolean asked(Context c, String what) { return prefs(c).getBoolean("asked_" + what, false); }
    static void setAsked(Context c, String what) { prefs(c).edit().putBoolean("asked_" + what, true).apply(); }

    static void setLink(Context c, String link) { prefs(c).edit().putString("link", link == null ? "" : link.trim()).apply(); }
    static void setTopic(Context c, String topic) { prefs(c).edit().putString("topic", topic == null ? "" : topic.trim()).apply(); }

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
