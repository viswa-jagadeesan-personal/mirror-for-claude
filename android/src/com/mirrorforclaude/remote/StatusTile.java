package com.mirrorforclaude.remote;

import android.annotation.TargetApi;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** Quick-settings tile "Claude": lit while Claude works or needs you, its
 *  second line says what (Android 10+), tap opens the app. */
@TargetApi(24)
public class StatusTile extends TileService {
    @Override public void onStartListening() { draw(); }
    @Override public void onTileAdded() { draw(); }

    private void draw() {
        Tile t = getQsTile(); if (t == null) return;
        String st = Status.state(this);
        boolean linked = Store.valid(Store.link(this)) && !Store.loggedOut(this);
        t.setIcon(Icon.createWithResource(this, R.drawable.ic_stat));
        t.setLabel("Claude");
        String sub = !linked ? "Not connected" : short_(st);
        if (Build.VERSION.SDK_INT >= 29) t.setSubtitle(sub);
        t.setContentDescription("Mirror for Claude: " + (linked ? Status.head(this) : "not connected"));
        t.setState(!linked ? Tile.STATE_UNAVAILABLE
            : (Status.NEEDS.equals(st) || Status.QUESTION.equals(st) || Status.WORKING.equals(st) || Status.FAILED.equals(st)) ? Tile.STATE_ACTIVE : Tile.STATE_INACTIVE);
        t.updateTile();
    }

    static String short_(String st) {
        switch (st) {
            case Status.NEEDS: return "Needs your OK";
            case Status.QUESTION: return "Has a question";
            case Status.FAILED: return "Stopped";
            case Status.WORKING: return "Working";
            case Status.DONE: return "Finished";
            case Status.WAITING: return "Waiting for you";
            case Status.NONE: return "No chats";
            default: return "Offline";
        }
    }

    @Override public void onClick() {
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 11, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        else startActivityAndCollapse(open);
    }
}
