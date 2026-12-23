package dev.rychkov.phonefocus

import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import focus.Focus
import org.json.JSONArray
import org.json.JSONObject

object SettingsPages {
    private const val OPENED = "opened_pages"
    private const val LISTED_MOST = 80
    private const val SEEN = "settings_seen_ms"
    private const val SCANNED = "settings_scanned_ms"
    private const val SCAN_BACK_MS = 7L * 24 * 60 * 60 * 1000
    private const val SCAN_OVERLAP_MS = 60L * 1000
    private const val SETTINGS_APP = "com.android.settings"
    private val backgroundChecks = setOf("autostart", "background", "battery", "night")
    private val settingsAppPages = listOf("fuelgauge", "battery", "powerusage", "installedappdetails", "appinfo", "background", "subsettings", "sleep", "standby")
    private val owners = listOf(
        "com.oplus.battery",
        "com.coloros.oppoguardelf",
        "com.oplus.safecenter",
        "com.coloros.safecenter",
        "com.oneplus.security",
        SETTINGS_APP,
    )
    private val words = listOf("startup", "autostart", "autolaunch", "auto_launch", "chainlaunch", "bgsetting", "background", "powercontrol", "powerusage", "appbattery", "sleep", "standby", "optimiz")

    private fun prefs(context: Context) = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    fun listed(context: Context): JSONArray {
        val out = JSONArray()
        for (owner in owners) {
            val activities = runCatching {
                context.packageManager.getPackageInfo(owner, PackageManager.GET_ACTIVITIES).activities
            }.getOrNull() ?: continue
            for (activity in activities) {
                if (out.length() >= LISTED_MOST) return out
                val name = activity.name.lowercase()
                if (activity.exported && words.any { name.contains(it) }) out.put("$owner/${activity.name}")
            }
        }
        return out
    }

    fun noteOpened(context: Context, id: String, intent: Intent) {
        if (id.isEmpty()) return
        val page = intent.resolveActivity(context.packageManager)?.flattenToShortString() ?: intent.action ?: "?"
        val saved = runCatching { JSONObject(prefs(context).getString(OPENED, "{}") ?: "{}") }.getOrDefault(JSONObject())
        prefs(context).edit().putString(OPENED, saved.put(id, page).toString()).apply()
        if (id in backgroundChecks) noteSeen(context, System.currentTimeMillis())
        Focus.log("info", "perm", "открыта страница настроек для «$id»: $page")
    }

    @Synchronized
    fun seenAt(context: Context): Long {
        val saved = prefs(context)
        val now = System.currentTimeMillis()
        if (SamplerService.hasAccess(context)) {
            val since = maxOf(saved.getLong(SCANNED, 0L) - SCAN_OVERLAP_MS, now - SCAN_BACK_MS)
            runCatching { lastVisit(context, since, now) }.onSuccess {
                noteSeen(context, it)
                saved.edit().putLong(SCANNED, now).apply()
            }
        }
        return saved.getLong(SEEN, 0L)
    }

    private fun noteSeen(context: Context, at: Long) {
        val saved = prefs(context)
        if (at > saved.getLong(SEEN, 0L)) saved.edit().putLong(SEEN, at).apply()
    }

    private fun lastVisit(context: Context, since: Long, until: Long): Long {
        val events = context.getSystemService(UsageStatsManager::class.java).queryEvents(since, until)
        val event = UsageEvents.Event()
        var last = 0L
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            if (leadsToBackgroundSettings(event)) last = maxOf(last, event.timeStamp)
        }
        return last
    }

    private fun leadsToBackgroundSettings(event: UsageEvents.Event): Boolean {
        if (event.eventType != UsageEvents.Event.ACTIVITY_RESUMED && event.eventType != UsageEvents.Event.ACTIVITY_PAUSED) return false
        if (event.packageName !in owners) return false
        val page = event.className?.lowercase() ?: return false
        return event.packageName != SETTINGS_APP || settingsAppPages.any { page.contains(it) }
    }

    fun opened(context: Context): JSONObject =
        runCatching { JSONObject(prefs(context).getString(OPENED, "{}") ?: "{}") }.getOrDefault(JSONObject())
}
