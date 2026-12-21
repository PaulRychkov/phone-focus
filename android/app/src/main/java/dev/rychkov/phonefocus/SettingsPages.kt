package dev.rychkov.phonefocus

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import focus.Focus
import org.json.JSONArray
import org.json.JSONObject

object SettingsPages {
    private const val OPENED = "opened_pages"
    private const val LISTED_MOST = 80
    private val owners = listOf(
        "com.oplus.battery",
        "com.coloros.oppoguardelf",
        "com.oplus.safecenter",
        "com.coloros.safecenter",
        "com.oneplus.security",
        "com.android.settings",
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
        Focus.log("info", "perm", "открыта страница настроек для «$id»: $page")
    }

    fun opened(context: Context): JSONObject =
        runCatching { JSONObject(prefs(context).getString(OPENED, "{}") ?: "{}") }.getOrDefault(JSONObject())
}
