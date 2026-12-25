package dev.rychkov.phonefocus

import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import focus.Focus
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.time.Instant
import java.util.Date
import java.util.Locale

object Diagnostics {
    private const val TRAIL = "battery_trail"
    private const val LAST_FREE = "battery_free_seen_ms"
    private const val KEPT = 10

    private fun prefs(context: Context) = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    @Synchronized
    fun note(context: Context) {
        runCatching {
            val saved = prefs(context)
            val free = batteryFree(context)
            val trail = trail(context)
            val last = trail.lastOrNull()
            val now = System.currentTimeMillis()
            val edit = saved.edit()
            if (last == null || last.optBoolean("free") != free) {
                val step = JSONObject()
                    .put("at", now)
                    .put("free", free)
                    .put("free_seen_at", saved.getLong(LAST_FREE, 0L))
                    .put("standby_bucket", standbyBucket(context))
                    .put("app_updated_at", Background.updatedAt(context))
                    .put("booted_at", bootedAt())
                edit.putString(TRAIL, JSONArray((trail + step).takeLast(KEPT)).toString())
                if (last != null) tell(step)
            }
            if (free) edit.putLong(LAST_FREE, now)
            edit.apply()
        }
    }

    private fun tell(step: JSONObject) {
        val free = step.getBoolean("free")
        val seen = step.getLong("free_seen_at")
        val facts = "режим приложения ${step.getString("standby_bucket")}, " +
            "приложение обновлено ${moment(step.getLong("app_updated_at"))}, телефон включён ${moment(step.getLong("booted_at"))}"
        if (free) {
            Focus.log("info", "battery", "исключение из оптимизации батареи снова есть; $facts")
        } else {
            val before = if (seen > 0) "ещё было ${moment(seen)}, " else ""
            Focus.log("warn", "battery", "исключение из оптимизации батареи пропало: ${before}замечено ${moment(step.getLong("at"))}; $facts")
        }
    }

    fun json(context: Context, time: (Long) -> Any): JSONObject {
        val trail = trail(context)
        val lost = trail.zipWithNext().lastOrNull { (before, after) -> before.optBoolean("free") && !after.optBoolean("free") }?.second
        val history = JSONArray()
        for (step in trail) {
            history.put(
                JSONObject()
                    .put("at", time(step.optLong("at")))
                    .put("battery_exempt", step.optBoolean("free"))
                    .put("seen_exempt_at", time(step.optLong("free_seen_at")))
                    .put("standby_bucket", step.optString("standby_bucket"))
                    .put("app_updated_at", time(step.optLong("app_updated_at")))
                    .put("booted_at", time(step.optLong("booted_at"))),
            )
        }
        val out = JSONObject()
            .put("battery_exempt", batteryFree(context))
            .put("battery_exempt_lost_at", time(lost?.optLong("at") ?: 0L))
            .put("battery_history", history)
            .put("standby_bucket", standbyBucket(context))
            .put("app_updated_at", time(Background.updatedAt(context)))
            .put("booted_at", time(bootedAt()))
        runCatching { out.put("band", BandSync.report(context, time)) }
        Exits.lastStop(context)?.let { stop ->
            out.put(
                "last_exit",
                JSONObject()
                    .put("at", time(stop.at))
                    .put("kind", stop.kind)
                    .put("code", stop.code)
                    .put("meaning", stop.meaning)
                    .put("text", stop.text),
            )
        }
        return out
    }

    fun iso(ms: Long): Any = if (ms > 0) Instant.ofEpochMilli(ms).toString() else ""

    private fun trail(context: Context): List<JSONObject> = runCatching {
        val saved = JSONArray(prefs(context).getString(TRAIL, "[]") ?: "[]")
        (0 until saved.length()).map { saved.getJSONObject(it) }
    }.getOrDefault(emptyList())

    private fun batteryFree(context: Context): Boolean =
        context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)

    private fun bootedAt(): Long = System.currentTimeMillis() - SystemClock.elapsedRealtime()

    private fun standbyBucket(context: Context): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return ""
        val bucket = runCatching { context.getSystemService(UsageStatsManager::class.java).appStandbyBucket }.getOrNull() ?: return ""
        return when (bucket) {
            5 -> "exempted"
            10 -> "active"
            20 -> "working_set"
            30 -> "frequent"
            40 -> "rare"
            45 -> "restricted"
            50 -> "never"
            else -> bucket.toString()
        }
    }

    private fun moment(ms: Long): String = SimpleDateFormat("dd.MM HH:mm", Locale.getDefault()).format(Date(ms))
}
