package dev.rychkov.phonefocus

import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import focus.Focus

object Recents {
    private const val BY_CLEANUP = "stopped_by_cleanup"
    private const val LOCKED = "recents_locked_ms"
    private const val LOOK_BACK_MS = 2L * 60 * 1000

    private fun prefs(context: Context) = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    fun stoppedByCleanup(context: Context): Boolean = prefs(context).getBoolean(BY_CLEANUP, false)

    fun lockedAt(context: Context): Long = prefs(context).getLong(LOCKED, 0L)

    fun noteLocked(context: Context) {
        prefs(context).edit().putLong(LOCKED, System.currentTimeMillis()).apply()
        Focus.log("info", "perm", "карточка Focus закреплена в недавних приложениях, со слов владельца телефона")
    }

    fun noteStop(context: Context, at: Long, swiped: Boolean) {
        val cleaned = swiped || runCatching { launcherWasInFront(context, at) }.getOrDefault(false)
        prefs(context).edit().putBoolean(BY_CLEANUP, cleaned).apply()
    }

    private fun launcherWasInFront(context: Context, at: Long): Boolean {
        val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val launcher = context.packageManager.resolveActivity(home, 0)?.activityInfo?.packageName ?: return false
        val events = context.getSystemService(UsageStatsManager::class.java).queryEvents(at - LOOK_BACK_MS, at)
        val event = UsageEvents.Event()
        var front = ""
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            when (event.eventType) {
                UsageEvents.Event.ACTIVITY_RESUMED -> front = event.packageName
                UsageEvents.Event.SCREEN_NON_INTERACTIVE -> front = ""
            }
        }
        return front == launcher
    }
}
