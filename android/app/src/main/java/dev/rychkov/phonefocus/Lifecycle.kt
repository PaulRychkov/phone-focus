package dev.rychkov.phonefocus

import android.content.Context
import focus.Focus
import kotlin.concurrent.thread

object Lifecycle {
    private const val MODE = "mode"
    private const val MODE_ON = "ON"
    private const val MODE_OFF = "OFF"
    private const val ENABLED_BEFORE_MODES = "enabled"
    private const val GOODBYE_LIMIT_MS = 25L * 1000

    private fun prefs(context: Context) = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    fun on(context: Context): Boolean {
        val saved = prefs(context).getString(MODE, null)
            ?: return prefs(context).getBoolean(ENABLED_BEFORE_MODES, false)
        return saved != MODE_OFF
    }

    fun turnOn(context: Context, reason: String = "приложение открыто, включаю сбор") {
        val before = on(context)
        save(context, MODE_ON)
        if (!before) runCatching { Focus.log("info", "service", reason) }
        keepRunning(context)
        FocusWidget.refresh(context)
    }

    fun keepRunning(context: Context) {
        if (!on(context)) return
        SamplerService.resumeSchedule(context)
        Watchdog.ensure(context)
        if (!SamplerService.running) SamplerService.start(context)
        MediaWatcher.connect(context)
    }

    fun turnOff(context: Context, then: () -> Unit) {
        save(context, MODE_OFF)
        runCatching { Focus.log("info", "service", "сбор выключен кнопкой в приложении") }
        FocusWidget.refresh(context)
        SamplerService.cancel(context)
        Watchdog.cancel(context)
        MediaWatcher.disconnect()
        thread {
            val goodbye = thread {
                SamplerService.finalCycle(context)
                if (on(context)) return@thread
                SamplerService.stopService(context)
                SamplerService.sayStopped(context)
            }
            goodbye.join(GOODBYE_LIMIT_MS)
            if (!on(context)) then()
        }
    }

    private fun save(context: Context, mode: String) {
        prefs(context).edit().putString(MODE, mode).commit()
    }
}
