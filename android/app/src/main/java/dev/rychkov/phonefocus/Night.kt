package dev.rychkov.phonefocus

import android.content.Context
import focus.Focus
import java.util.Calendar

object Night {
    private const val WATCH = "night_watch_ms"
    private const val SPOILED = "night_spoiled"
    private const val PASSED = "night_passed_ms"
    private const val FAILED = "night_failed_ms"
    private const val FROM_HOUR = 1
    private const val UNTIL_HOUR = 5
    private const val MORNING_HOUR = 9
    private const val WATCHED_LEAST_MS = 3L * 60 * 60 * 1000

    private fun prefs(context: Context) = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    fun passedAt(context: Context): Long = prefs(context).getLong(PASSED, 0L)

    fun failedAt(context: Context): Long = prefs(context).getLong(FAILED, 0L)

    fun isNight(ms: Long): Boolean = hour(ms) in 0 until UNTIL_HOUR + 2

    fun note(context: Context, now: Long, gap: Long) {
        val saved = prefs(context)
        val watch = saved.getLong(WATCH, 0L)
        val hour = hour(now)
        when {
            hour in FROM_HOUR until UNTIL_HOUR -> when {
                watch == 0L -> saved.edit().putLong(WATCH, now).putBoolean(SPOILED, false).apply()
                gap < 0L || gap >= Exits.FROZEN_GAP_MS -> saved.edit().putBoolean(SPOILED, true).apply()
            }
            watch != 0L && hour in UNTIL_HOUR until MORNING_HOUR -> {
                val spoiled = saved.getBoolean(SPOILED, false) || gap < 0L || gap >= Exits.FROZEN_GAP_MS
                val edit = saved.edit().putLong(WATCH, 0L).putBoolean(SPOILED, false)
                if (!spoiled && now - watch >= WATCHED_LEAST_MS) {
                    edit.putLong(PASSED, now)
                    Focus.log("info", "exit", "ночь прошла без остановок: замеры шли с 01:00 до 05:00")
                }
                edit.apply()
            }
            watch != 0L -> saved.edit().putLong(WATCH, 0L).putBoolean(SPOILED, false).apply()
        }
    }

    fun noteStop(context: Context, at: Long) {
        if (!isNight(at)) return
        prefs(context).edit().putLong(FAILED, at).apply()
    }

    private fun hour(ms: Long): Int = Calendar.getInstance().apply { timeInMillis = ms }.get(Calendar.HOUR_OF_DAY)
}
