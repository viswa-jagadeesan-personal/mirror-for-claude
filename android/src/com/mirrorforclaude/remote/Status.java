package com.mirrorforclaude.remote;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/** The short picture the home-screen widget and the quick-settings tile show:
 *  one headline (Claude needs your OK / has a question / stopped / is working /
 *  finished / waiting), the chat it is about, its state for the colour, and
 *  whether the app is connected. AlertService writes it from the /alerts stream;
 *  it is kept, so the widget still shows the last state after a phone restart. */
final class Status {
    private Status() {}

    static final String NEEDS = "approval", QUESTION = "question", FAILED = "failed", WORKING = "working",
        DONE = "done", WAITING = "waiting", NONE = "none", OFFLINE = "offline";

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("claude_status", Context.MODE_PRIVATE); }

    static String state(Context c) { return prefs(c).getString("state", OFFLINE); }
    static String head(Context c) { return prefs(c).getString("head", "Mirror for Claude"); }
    static String line(Context c) { return prefs(c).getString("line", "Not connected: tap to open"); }
    static long when(Context c) { return prefs(c).getLong("when", 0); }
    static boolean connected(Context c) { return prefs(c).getBoolean("connected", false); }

    /** Works out the headline from one /alerts message (pure, so a test can call it). */
    static String[] summary(JSONObject s) {
        JSONObject p = s.optJSONObject("permission"), q = s.optJSONObject("question");
        JSONArray chats = s.optJSONArray("chats");
        int working = 0, done = 0, total = 0;
        JSONObject firstFailed = null, firstWorking = null, firstDone = null, firstAny = null;
        if (chats != null) for (int i = 0; i < chats.length(); i++) {
            JSONObject c = chats.optJSONObject(i); if (c == null) continue;
            String st = c.optString("state");
            if ("idle".equals(st)) continue;
            total++;
            if (firstAny == null) firstAny = c;
            if ("failed".equals(st) && firstFailed == null) firstFailed = c;
            if ("working".equals(st) || "compacting".equals(st)) { working++; if (firstWorking == null) firstWorking = c; }
            if ("done".equals(st)) { done++; if (firstDone == null) firstDone = c; }
        }
        if (p != null) return new String[] { NEEDS, "Claude needs your OK", (p.optString("tool") + ": " + p.optString("words")).trim() };
        if (q != null) return new String[] { QUESTION, "Claude has a question", q.optString("text") };
        if (firstFailed != null) return new String[] { FAILED, "Claude stopped", title(firstFailed) + ": " + firstFailed.optString("activity", "an error") };
        if (working > 0) return new String[] { WORKING, working == 1 ? "Claude is working" : "Claude is working in " + working + " chats", line(firstWorking) };
        if (done > 0) return new String[] { DONE, "Claude finished", title(firstDone) };
        if (total > 0) return new String[] { WAITING, "Claude is waiting for you", title(firstAny) };
        return new String[] { NONE, "No chats right now", "Start one in your editor" };
    }

    private static String title(JSONObject c) { String t = c.optString("title", "").trim(); return t.isEmpty() ? "A chat" : t; }
    private static String line(JSONObject c) { String a = c.optString("activity", "").trim(); return a.isEmpty() ? title(c) : title(c) + ": " + a; }

    /** From the stream: saved and shown only when it changed. */
    static void fromStream(Context c, JSONObject s) {
        String[] v = summary(s);
        put(c, v[0], v[1], v[2], true);
    }

    /** The connection dropped or the app logged out: the last words stay, marked as old. */
    static void offline(Context c, String why) {
        put(c, OFFLINE, "Mirror for Claude", why, false);
    }

    private static void put(Context c, String state, String head, String line, boolean connected) {
        SharedPreferences p = prefs(c);
        if (state.equals(p.getString("state", "")) && head.equals(p.getString("head", "")) && line.equals(p.getString("line", "")) && connected == p.getBoolean("connected", !connected)) return;
        p.edit().putString("state", state).putString("head", head).putString("line", line).putBoolean("connected", connected).putLong("when", System.currentTimeMillis()).apply();
        refresh(c);
    }

    /** Redraws every widget and asks the tile to look again. */
    static void refresh(Context c) {
        try { StatusWidget.updateAll(c); } catch (Exception ignored) {}
        if (Build.VERSION.SDK_INT >= 24) {
            try { android.service.quicksettings.TileService.requestListeningState(c, new ComponentName(c, StatusTile.class)); } catch (Exception ignored) {}
        }
    }

    /** The state's colour, the same as the player's chat tags. */
    static int colour(String state) {
        switch (state) {
            case NEEDS: case QUESTION: return 0xFFF2C14E;
            case FAILED: return 0xFFF48771;
            case WORKING: return 0xFFE8957D;
            case DONE: return 0xFF8FD9A8;
            case WAITING: return 0xFF9CC8F0;
            default: return 0xFF9A9A9A;
        }
    }
}
