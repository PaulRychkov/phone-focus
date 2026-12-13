package dev.rychkov.phonefocus

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import focus.Focus

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        if (!Lifecycle.collecting(app)) return
        SamplerService.configure(app)
        val what = when (intent?.action) {
            Intent.ACTION_MY_PACKAGE_REPLACED -> "приложение обновлено"
            Intent.ACTION_LOCKED_BOOT_COMPLETED, Intent.ACTION_BOOT_COMPLETED -> "телефон включён"
            else -> intent?.action ?: "запуск"
        }
        runCatching { Focus.log("info", "boot", "$what — запускаю сбор") }
        SamplerService.scheduleNext(app)
        if (Lifecycle.mode(app) == RunMode.ON) SamplerService.start(app) else SamplerService.cycleAsync(app, "boot")
        Watchdog.ensure(app)
    }
}
