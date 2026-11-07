package com.mirrorforclaude.remote;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** After the phone restarts (or the app is updated) the alerts listen again by themselves. */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        if (Store.valid(Store.link(c))) AlertService.start(c);
    }
}
