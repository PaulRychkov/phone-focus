package dev.rychkov.collect

import android.app.KeyguardManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.media.AudioManager
import android.os.Build
import android.os.PowerManager
import org.json.JSONArray
import org.json.JSONObject

object BandApp {
    private const val ATTEMPTS = "band_attempts"
    private const val KEPT = 10
    private const val SEEN_LOOKBACK_MS = 2L * 60 * 60 * 1000

    private val PACKAGES = listOf("com.xiaomi.wearable", "com.mi.health")

    fun isOne(name: String) = name in PACKAGES

    fun find(context: Context): String? =
        PACKAGES.firstOrNull { context.packageManager.getLaunchIntentForPackage(it) != null }

    fun launch(context: Context, name: String): Intent? =
        context.packageManager.getLaunchIntentForPackage(name)
            ?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)

    fun facts(context: Context, prefs: SharedPreferences, now: Long, trigger: String): JSONObject {
        val name = find(context)
        val audio = context.getSystemService(AudioManager::class.java)
        val power = context.getSystemService(PowerManager::class.java)
        return JSONObject()
            .put("now", now)
            .put("trigger", trigger)
            .put("seen", name?.let { lastSeen(context, it, now - SEEN_LOOKBACK_MS) } ?: 0L)
            .put("attempts", attempts(prefs))
            .put("present", name != null)
            .put("in_use", inUse(context))
            .put("call", audio.mode != AudioManager.MODE_NORMAL)
            .put("saving", power.isPowerSaveMode)
    }

    fun inUse(context: Context): Boolean {
        val power = context.getSystemService(PowerManager::class.java)
        val keyguard = context.getSystemService(KeyguardManager::class.java)
        return power.isInteractive && !keyguard.isKeyguardLocked
    }

    fun goHome(context: Context) {
        val home = Intent(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_HOME)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(home) }
    }

    fun lastSeen(context: Context, name: String, from: Long): Long {
        val event = UsageEvents.Event()
        val events = events(context, from) ?: return 0L
        var seen = 0L
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            if (event.packageName != name) continue
            if (event.eventType == UsageEvents.Event.ACTIVITY_RESUMED ||
                event.eventType == UsageEvents.Event.ACTIVITY_PAUSED ||
                event.eventType == UsageEvents.Event.ACTIVITY_STOPPED
            ) {
                seen = event.timeStamp
            }
        }
        return seen
    }

    fun unlockedSince(context: Context, from: Long): Long {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return 0L
        val event = UsageEvents.Event()
        val events = events(context, from) ?: return 0L
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            if (event.eventType == UsageEvents.Event.KEYGUARD_HIDDEN) return event.timeStamp
        }
        return 0L
    }

    private fun events(context: Context, from: Long): UsageEvents? {
        val usage = context.getSystemService(UsageStatsManager::class.java) ?: return null
        return runCatching { usage.queryEvents(from, System.currentTimeMillis()) }.getOrNull()
    }

    fun attempts(prefs: SharedPreferences): JSONArray =
        runCatching { JSONArray(prefs.getString(ATTEMPTS, "[]") ?: "[]") }.getOrDefault(JSONArray())

    fun keep(prefs: SharedPreferences, list: JSONArray?) {
        if (list == null) return
        val kept = JSONArray()
        for (i in maxOf(0, list.length() - KEPT) until list.length()) kept.put(list.get(i))
        prefs.edit().putString(ATTEMPTS, kept.toString()).apply()
    }
}
