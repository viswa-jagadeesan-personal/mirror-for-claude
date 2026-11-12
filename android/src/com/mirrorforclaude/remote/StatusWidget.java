package com.mirrorforclaude.remote;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/** Home-screen widget: the logo, what Claude is doing now (Status) in the
 *  player's tag colour, the chat it is about, and when that was. Tap = open the app. */
public class StatusWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) m.updateAppWidget(id, views(c));
        AlertService.start(c);   // a widget placed while the app was idle wakes the connection
    }

    static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, StatusWidget.class));
        if (ids == null || ids.length == 0) return;
        RemoteViews v = views(c);
        for (int id : ids) m.updateAppWidget(id, v);
    }

    static RemoteViews views(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_status);
        String state = Status.state(c);
        v.setTextViewText(R.id.w_head, Status.head(c));
        v.setTextColor(R.id.w_head, Status.colour(state));
        v.setTextViewText(R.id.w_line, Status.line(c));
        v.setInt(R.id.w_dot, "setColorFilter", Status.colour(state));
        long w = Status.when(c);
        v.setTextViewText(R.id.w_when, w == 0 ? "" : (Status.connected(c) ? "" : "as of ") + android.text.format.DateFormat.getTimeFormat(c).format(new java.util.Date(w)));
        Intent open = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        v.setOnClickPendingIntent(R.id.w_root, PendingIntent.getActivity(c, 10, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        v.setContentDescription(R.id.w_root, "Mirror for Claude: " + Status.head(c) + ". " + Status.line(c));
        return v;
    }
}
