package dev.rychkov.collect

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import org.json.JSONObject
import java.util.Calendar

object UsageReader {
    const val WINDOW_MS = 10L * 60 * 1000
    const val BACKFILL_MS = 7L * 24 * 60 * 60 * 1000

    fun hasAccess(context: Context): Boolean {
        val ops = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        } else {
            @Suppress("DEPRECATION")
            ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
        }
        if (mode == AppOpsManager.MODE_DEFAULT) {
            return context.checkCallingOrSelfPermission(
                android.Manifest.permission.PACKAGE_USAGE_STATS
            ) == PackageManager.PERMISSION_GRANTED
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    fun startOfDay(now: Long): Long {
        val cal = Calendar.getInstance()
        cal.timeInMillis = now
        cal.set(Calendar.HOUR_OF_DAY, 0)
        cal.set(Calendar.MINUTE, 0)
        cal.set(Calendar.SECOND, 0)
        cal.set(Calendar.MILLISECOND, 0)
        return cal.timeInMillis
    }

    fun readEvents(context: Context, since: Long, until: Long): String {
        val manager = context.getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val builder = StringBuilder()
        val stream = manager.queryEvents(since, until)
        val event = UsageEvents.Event()
        while (stream.hasNextEvent()) {
            stream.getNextEvent(event)
            builder.append(event.timeStamp).append('\t')
                .append(event.eventType).append('\t')
                .append(event.packageName ?: "").append('\t')
                .append(event.className ?: "").append('\n')
        }
        return builder.toString()
    }

    fun appInfoJson(context: Context, raw: String): String {
        val pm = context.packageManager
        val packages = raw.lineSequence()
            .mapNotNull { it.split('\t').getOrNull(2)?.trim() }
            .filter { it.isNotEmpty() }
            .toSet()
        val root = JSONObject()
        for (pkg in packages) {
            try {
                val info = pm.getApplicationInfo(pkg, 0)
                val entry = JSONObject()
                    .put("label", pm.getApplicationLabel(info).toString())
                    .put("category", categoryId(info))
                root.put(pkg, entry)
            } catch (e: PackageManager.NameNotFoundException) {
            }
        }
        return root.toString()
    }

    private fun categoryId(info: ApplicationInfo): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return ""
        return when (info.category) {
            ApplicationInfo.CATEGORY_GAME -> "games"
            ApplicationInfo.CATEGORY_SOCIAL -> "social"
            ApplicationInfo.CATEGORY_VIDEO -> "video"
            ApplicationInfo.CATEGORY_NEWS -> "reading"
            ApplicationInfo.CATEGORY_PRODUCTIVITY -> "productivity"
            else -> ""
        }
    }
}
