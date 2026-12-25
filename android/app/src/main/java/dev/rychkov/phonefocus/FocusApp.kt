package dev.rychkov.phonefocus

import android.app.Application
import android.app.NotificationManager
import android.os.Build
import focus.Focus

class FocusApp : Application() {
    override fun onCreate() {
        super.onCreate()
        SamplerService.configure(this)
        logCrashes()
        dropOldChannels()
        Exits.note(this)
        Diagnostics.note(this)
        Lifecycle.keepRunning(this)
    }

    private fun dropOldChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        runCatching { getSystemService(NotificationManager::class.java).deleteNotificationChannel(SELF_CHECK_CHANNEL) }
    }

    private fun logCrashes() {
        val system = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            runCatching { Focus.log("error", "crash", "${thread.name}: ${error.stackTraceToString().take(CRASH_TEXT)}") }
            system?.uncaughtException(thread, error)
        }
    }

    private companion object {
        const val CRASH_TEXT = 1200
        const val SELF_CHECK_CHANNEL = "checks"
    }
}
