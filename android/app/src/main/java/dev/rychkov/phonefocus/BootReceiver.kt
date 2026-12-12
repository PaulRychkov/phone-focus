package dev.rychkov.phonefocus

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import focus.Focus

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        val prefs = app.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)
        if (!prefs.getBoolean("enabled", false)) return
        SamplerService.configure(app)
        val what = when (intent?.action) {
            Intent.ACTION_MY_PACKAGE_REPLACED -> "приложение обновлено"
            Intent.ACTION_LOCKED_BOOT_COMPLETED, Intent.ACTION_BOOT_COMPLETED -> "телефон включён"
            else -> intent?.action ?: "запуск"
        }
        runCatching { Focus.log("info", "boot", "$what — запускаю сбор") }
        SamplerService.scheduleNext(app)
        SamplerService.start(app)
    }
}
