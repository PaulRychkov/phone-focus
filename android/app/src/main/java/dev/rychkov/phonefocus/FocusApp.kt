package dev.rychkov.phonefocus

import android.app.Application
import focus.Focus

class FocusApp : Application() {
    override fun onCreate() {
        super.onCreate()
        SamplerService.configure(this)
        logCrashes()
        Exits.note(this)
        SelfStart.noteStart(this)
        Lifecycle.keepRunning(this)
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
    }
}
