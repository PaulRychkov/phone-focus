package dev.rychkov.phonefocus

import android.content.Context
import focus.Focus
import kotlin.concurrent.thread

enum class RunMode { ON, COLLECT, OFF }

object Lifecycle {
    private const val MODE = "mode"
    private const val SELF_RESTORE = "self_restore"
    private const val ENABLED_BEFORE_MODES = "enabled"

    private fun prefs(context: Context) = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    fun mode(context: Context): RunMode {
        val saved = prefs(context).getString(MODE, null)
            ?: return if (prefs(context).getBoolean(ENABLED_BEFORE_MODES, false)) RunMode.ON else RunMode.OFF
        return RunMode.entries.firstOrNull { it.name == saved } ?: RunMode.ON
    }

    fun collecting(context: Context): Boolean = mode(context) != RunMode.OFF

    fun selfRestore(context: Context): Boolean = prefs(context).getBoolean(SELF_RESTORE, true)

    fun setSelfRestore(context: Context, on: Boolean) {
        prefs(context).edit().putBoolean(SELF_RESTORE, on).commit()
        if (on) CloseQuestion.hide(context)
    }

    fun turnOn(context: Context) {
        val before = mode(context)
        setMode(context, RunMode.ON)
        SamplerService.configure(context)
        if (before != RunMode.ON) runCatching { Focus.log("info", "service", "приложение открыто — включаю сбор") }
        SamplerService.scheduleNext(context)
        SamplerService.start(context)
        MediaWatcher.connect(context)
    }

    fun turnOff(context: Context) {
        setMode(context, RunMode.COLLECT)
        SamplerService.configure(context)
        runCatching { Focus.log("info", "service", "приложение выключено, данные собираются без постоянной службы") }
        SamplerService.stopService(context)
        SamplerService.scheduleNext(context)
        Watchdog.ensure(context)
        SamplerService.cycleAsync(context, "collect")
    }

    fun exit(context: Context, then: () -> Unit) {
        setMode(context, RunMode.OFF)
        SamplerService.configure(context)
        runCatching { Focus.log("info", "service", "приложение выключено полностью") }
        SamplerService.stop(context)
        MediaWatcher.disconnect()
        thread {
            SamplerService.sayStopped(context)
            then()
        }
    }

    private fun setMode(context: Context, mode: RunMode) {
        prefs(context).edit().putString(MODE, mode.name).commit()
        CloseQuestion.hide(context)
    }
}
