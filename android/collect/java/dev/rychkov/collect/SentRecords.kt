package dev.rychkov.collect

import android.content.SharedPreferences
import org.json.JSONObject

object SentRecords {
    class Outcome(val queued: Int, val rejected: Int)

    fun passNew(prefs: SharedPreferences, key: String, lines: List<HealthReader.Line>, record: (String) -> Unit): Outcome {
        val sent = runCatching { JSONObject(prefs.getString(key, "{}") ?: "{}") }.getOrDefault(JSONObject())
        val keep = JSONObject()
        var queued = 0
        var rejected = 0
        for (line in lines) {
            val content = line.json.hashCode().toString()
            if (sent.optString(line.id) == content) {
                keep.put(line.id, content)
                continue
            }
            if (runCatching { record(line.json) }.isSuccess) {
                keep.put(line.id, content)
                queued++
            } else {
                rejected++
            }
        }
        prefs.edit().putString(key, keep.toString()).apply()
        return Outcome(queued, rejected)
    }
}
