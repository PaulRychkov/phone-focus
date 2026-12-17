package dev.rychkov.phonefocus

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import focus.Focus

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        if (!Lifecycle.on(app)) return
        val what = if (intent?.action == Intent.ACTION_MY_PACKAGE_REPLACED) "приложение обновлено" else "телефон включён или приложение снова разрешено"
        runCatching { Focus.log("info", "boot", "$what, сбор идёт") }
        Lifecycle.keepRunning(app)
    }
}
