package dev.rychkov.phonefocus

import android.annotation.TargetApi
import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.app.ApplicationStartInfo
import android.content.Context
import android.os.Build
import android.os.Process
import android.os.SystemClock
import android.provider.Settings
import focus.Focus
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.time.Instant
import java.util.Date
import java.util.Locale

object Exits {
    private const val SEEN = "exit_seen_ms"
    private const val FORCED = "force_stopped_ms"
    private const val FORCED_UNTIL = "force_stopped_until_ms"
    private const val STEADY = "steady_from_ms"
    private const val CLOSED = "task_closed_ms"
    private const val OPENED = "opened_ms"
    private const val SURVIVED = "close_survived_ms"
    private const val KEPT = 8
    private const val TEXT_LIMIT = 200
    private const val SURVIVAL_MS = 30L * 60 * 1000
    private const val FROZEN = "frozen_from_ms"
    private const val FROZEN_UNTIL = "frozen_until_ms"
    const val FROZEN_GAP_MS = 60L * 60 * 1000
    private const val LAST_CYCLE_ELAPSED = "last_cycle_elapsed_ms"
    private const val HELD_DOWN_MS = 20L * 60 * 1000

    private const val SWIPED = 40
    private const val BOOT_SEEN = "boot_count_seen"

    private enum class Comeback { NOT_STOPPED, BY_ITSELF, OPENED }

    class Stop(val at: Long, val kind: String, val code: Int, val meaning: String, val text: String)

    private class Meaning(val kind: String, val code: Int, val text: String)

    private class Judged(val at: Long, val swiped: Boolean, val survivedBefore: Long)

    @Volatile
    private var broughtBack: Judged? = null

    @TargetApi(Build.VERSION_CODES.VANILLA_ICE_CREAM)
    private val openedByPerson = setOf(
        ApplicationStartInfo.START_REASON_LAUNCHER,
        ApplicationStartInfo.START_REASON_LAUNCHER_RECENTS,
        ApplicationStartInfo.START_REASON_START_ACTIVITY,
    )

    private fun prefs(context: Context) = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    fun note(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
        runCatching {
            val saved = prefs(context)
            val seen = saved.getLong(SEEN, 0L)
            val fresh = records(context).filter { it.timestamp > seen }.sortedBy { it.timestamp }
            for (exit in fresh) Focus.log("warn", "exit", "${moment(exit.timestamp)} приложение остановлено: ${text(exit)}")
            val last = fresh.lastOrNull() ?: return
            val edit = saved.edit().putLong(SEEN, last.timestamp)
            when (comeback(context, last)) {
                Comeback.BY_ITSELF -> {
                    broughtBack = Judged(last.timestamp, swiped(last), saved.getLong(SURVIVED, 0L))
                    edit.putLong(SURVIVED, last.timestamp)
                    Focus.log("warn", "exit", "${moment(last.timestamp)} телефон остановил приложение, оно снова запустилось")
                }
                Comeback.OPENED -> {
                    val until = System.currentTimeMillis()
                    edit.putLong(FORCED, last.timestamp).putLong(FORCED_UNTIL, until).putLong(STEADY, until)
                    Recents.noteStop(context, last.timestamp, swiped(last))
                    if (!Recents.stoppedByCleanup(context)) Night.noteStop(context, last.timestamp)
                    Focus.log(
                        "error", "exit",
                        "${moment(last.timestamp)} телефон остановил приложение${if (Recents.stoppedByCleanup(context)) ", похоже, при очистке недавних приложений," else ""} и не давал ему запуститься ${downtime(System.currentTimeMillis() - last.timestamp)}, пока его не открыли",
                    )
                }
                Comeback.NOT_STOPPED -> Unit
            }
            edit.apply()
        }
    }

    fun wokenBy(context: Context, how: String) {
        val judged = broughtBack ?: return
        broughtBack = null
        runCatching {
            val now = System.currentTimeMillis()
            val edit = prefs(context).edit().putLong(SURVIVED, judged.survivedBefore)
            val rebooted = prefs(context).getInt(BOOT_SEEN, -1).let { it >= 0 && it != bootCount(context) }
            if (rebooted) {
                Focus.log("info", "exit", "после перезагрузки телефона сбор $how")
            } else if (now - judged.at > HELD_DOWN_MS) {
                edit.putLong(FORCED, judged.at).putLong(FORCED_UNTIL, now).putLong(STEADY, now)
                Recents.noteStop(context, judged.at, judged.swiped)
                if (!Recents.stoppedByCleanup(context)) Night.noteStop(context, judged.at)
                Focus.log("error", "exit", "${moment(judged.at)} телефон остановил приложение, и оно стояло ${downtime(now - judged.at)}, пока его не $how")
            } else {
                Focus.log("warn", "exit", "${moment(judged.at)} телефон остановил приложение, ${after(now - judged.at)} его $how")
            }
            edit.apply()
        }
    }

    fun lastStop(context: Context): Stop? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null
        return runCatching {
            records(context).firstOrNull()?.let { exit ->
                val found = meaning(exit.description)
                Stop(exit.timestamp, found?.kind ?: "", found?.code ?: 0, found?.text ?: reason(exit.reason), text(exit))
            }
        }.getOrNull()
    }

    fun opened(context: Context) {
        prefs(context).edit().putLong(OPENED, System.currentTimeMillis()).apply()
    }

    fun closed(context: Context) {
        prefs(context).edit().putLong(CLOSED, System.currentTimeMillis()).commit()
    }

    fun noteSurvival(context: Context, now: Long) {
        val saved = prefs(context)
        val closed = saved.getLong(CLOSED, 0L)
        if (closed == 0L || saved.getLong(SURVIVED, 0L) >= closed) return
        if (now - closed < SURVIVAL_MS || saved.getLong(OPENED, 0L) >= closed || saved.getLong(FROZEN, 0L) >= closed) return
        saved.edit().putLong(SURVIVED, closed).apply()
        Focus.log("info", "exit", "закрытие ${moment(closed)} сбор не остановило")
    }

    fun noteGap(context: Context, now: Long): Long {
        val saved = prefs(context)
        val elapsed = SystemClock.elapsedRealtime()
        val previous = saved.getLong(LAST_CYCLE_ELAPSED, -1L)
        saved.edit().putLong(LAST_CYCLE_ELAPSED, elapsed).apply()
        if (previous < 0L || previous > elapsed || Process.getStartElapsedRealtime() > previous || !Lifecycle.on(context)) return -1L
        val gap = elapsed - previous
        if (gap < FROZEN_GAP_MS) return gap
        val from = now - gap
        saved.edit().putLong(FROZEN, from).putLong(FROZEN_UNTIL, now).apply()
        Night.noteStop(context, from)
        Focus.log("error", "exit", "замеры стояли с ${moment(from)} до ${moment(now)}: приложение было запущено, но телефон не давал ему работать в фоне")
        return gap
    }

    fun noteSteady(context: Context, now: Long, previousSample: Long) {
        val steady = now - previousSample in 0 until FROZEN_GAP_MS && steadyFrom(context) in 1..now
        val edit = prefs(context).edit().putInt(BOOT_SEEN, bootCount(context))
        if (!steady) edit.putLong(STEADY, now)
        edit.apply()
    }

    private fun bootCount(context: Context): Int =
        Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, 0)

    fun steadyFrom(context: Context): Long = prefs(context).getLong(STEADY, 0L)

    fun frozenAt(context: Context): Long = prefs(context).getLong(FROZEN, 0L)

    fun frozenUntil(context: Context): Long = prefs(context).getLong(FROZEN_UNTIL, 0L)

    fun forceStoppedAt(context: Context): Long = prefs(context).getLong(FORCED, 0L)

    fun forceStoppedUntil(context: Context): Long = prefs(context).getLong(FORCED_UNTIL, 0L)

    fun survivedAt(context: Context): Long = prefs(context).getLong(SURVIVED, 0L)

    fun json(context: Context): JSONArray {
        val out = JSONArray()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return out
        runCatching {
            for (exit in records(context).take(KEPT)) {
                val entry = JSONObject()
                    .put("at", Instant.ofEpochMilli(exit.timestamp).toString())
                    .put("reason", reason(exit.reason))
                    .put("text", text(exit))
                    .put("importance", exit.importance)
                meaning(exit.description)?.let { entry.put("kind", it.kind).put("code", it.code) }
                out.put(entry)
            }
        }
        return out
    }

    @TargetApi(Build.VERSION_CODES.R)
    private fun records(context: Context): List<ApplicationExitInfo> =
        context.getSystemService(ActivityManager::class.java)
            .getHistoricalProcessExitReasons(context.packageName, 0, 0)
            .filter { it.processName == context.packageName }

    private fun comeback(context: Context, exit: ApplicationExitInfo): Comeback {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return Comeback.NOT_STOPPED
        val start = context.getSystemService(ActivityManager::class.java)
            .getHistoricalProcessStartReasons(1)
            .firstOrNull() ?: return Comeback.NOT_STOPPED
        val byItself = start.reason !in openedByPerson && Background.updatedAt(context) < exit.timestamp
        if (start.wasForceStopped()) return if (byItself) Comeback.BY_ITSELF else Comeback.OPENED
        if (!Lifecycle.on(context) || !stoppedBySystem(exit)) return Comeback.NOT_STOPPED
        return when {
            byItself -> Comeback.BY_ITSELF
            System.currentTimeMillis() - exit.timestamp > HELD_DOWN_MS -> Comeback.OPENED
            else -> Comeback.NOT_STOPPED
        }
    }

    @TargetApi(Build.VERSION_CODES.R)
    private fun stoppedBySystem(exit: ApplicationExitInfo): Boolean = when (exit.reason) {
        ApplicationExitInfo.REASON_OTHER,
        ApplicationExitInfo.REASON_LOW_MEMORY,
        ApplicationExitInfo.REASON_FREEZER,
        ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> true
        ApplicationExitInfo.REASON_SIGNALED -> !(exit.description ?: "").startsWith("exit_self")
        else -> false
    }

    private fun downtime(ms: Long): String {
        val minutes = ms / 60000
        return if (minutes < 60) "$minutes мин" else "${minutes / 60} ч ${minutes % 60} мин"
    }

    private fun after(ms: Long): String = if (ms < 60000) "сразу" else "через ${downtime(ms)}"

    private fun meaning(description: String?): Meaning? {
        if (description.isNullOrBlank()) return null
        return runCatching {
            val found = JSONObject(Focus.exitMeaning(description))
            Meaning(found.getString("kind"), found.getInt("code"), found.getString("text"))
        }.getOrNull()
    }

    @TargetApi(Build.VERSION_CODES.R)
    private fun swiped(exit: ApplicationExitInfo): Boolean = meaning(exit.description)?.code == SWIPED

    @TargetApi(Build.VERSION_CODES.R)
    private fun text(exit: ApplicationExitInfo): String {
        val description = exit.description?.trim().orEmpty()
        val found = meaning(description)
        val head = if (found == null) reason(exit.reason) else "${reason(exit.reason)}: ${found.text}"
        return listOf(head, description)
            .filter { it.isNotEmpty() }
            .joinToString(", ")
            .take(TEXT_LIMIT)
    }

    private fun reason(code: Int): String = when (code) {
        ApplicationExitInfo.REASON_EXIT_SELF -> "вышло само"
        ApplicationExitInfo.REASON_SIGNALED -> "убито сигналом"
        ApplicationExitInfo.REASON_LOW_MEMORY -> "нехватка памяти"
        ApplicationExitInfo.REASON_CRASH -> "сбой"
        ApplicationExitInfo.REASON_CRASH_NATIVE -> "сбой в нативном коде"
        ApplicationExitInfo.REASON_ANR -> "не отвечало"
        ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "не запустилось"
        ApplicationExitInfo.REASON_PERMISSION_CHANGE -> "изменились разрешения"
        ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "слишком много ресурсов"
        ApplicationExitInfo.REASON_USER_REQUESTED -> "остановлено по команде"
        ApplicationExitInfo.REASON_USER_STOPPED -> "остановлен пользователь устройства"
        ApplicationExitInfo.REASON_DEPENDENCY_DIED -> "завершилась зависимость"
        ApplicationExitInfo.REASON_OTHER -> "остановлено системой"
        ApplicationExitInfo.REASON_FREEZER -> "заморозка"
        ApplicationExitInfo.REASON_PACKAGE_STATE_CHANGE -> "изменилось состояние приложения"
        ApplicationExitInfo.REASON_PACKAGE_UPDATED -> "приложение обновлено"
        else -> "причина $code"
    }

    private fun moment(ms: Long): String = SimpleDateFormat("dd.MM HH:mm:ss", Locale.getDefault()).format(Date(ms))
}
