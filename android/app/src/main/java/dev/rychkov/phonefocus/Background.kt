package dev.rychkov.phonefocus

import android.content.Context
import focus.Focus
import org.json.JSONObject

object Background {
    class Verdict(val state: String, val detail: String, val waiting: Boolean, val cause: String)

    class Report(val steady: Verdict, val night: Verdict)

    fun judge(context: Context): Report {
        val answer = runCatching { JSONObject(Focus.judgeBackground(facts(context).toString())) }.getOrDefault(JSONObject())
        return Report(verdict(answer.optJSONObject("steady")), verdict(answer.optJSONObject("night")))
    }

    private fun verdict(raw: JSONObject?): Verdict = Verdict(
        raw?.optString("state")?.ifEmpty { null } ?: Checks.UNKNOWN,
        raw?.optString("detail") ?: "",
        raw?.optBoolean("waiting") ?: false,
        raw?.optString("cause") ?: "",
    )

    private fun facts(context: Context): JSONObject = JSONObject()
        .put("now", System.currentTimeMillis())
        .put("updated_at", updatedAt(context))
        .put("settings_seen_at", SettingsPages.seenAt(context))
        .put("locked_at", Recents.lockedAt(context))
        .put("stopped_at", Exits.forceStoppedAt(context))
        .put("stopped_until", Exits.forceStoppedUntil(context))
        .put("stopped_by_cleanup", Recents.stoppedByCleanup(context))
        .put("frozen_at", Exits.frozenAt(context))
        .put("frozen_until", Exits.frozenUntil(context))
        .put("returned_at", Exits.survivedAt(context))
        .put("steady_from", Exits.steadyFrom(context))
        .put("night_passed_at", Night.passedAt(context))
        .put("night_stopped_at", Night.failedAt(context))

    fun updatedAt(context: Context): Long =
        runCatching { context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime }.getOrDefault(0L)
}
