package dev.rychkov.phonefocus

import android.app.AlarmManager
import android.app.KeyguardManager
import android.app.PendingIntent
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import focus.Focus
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import kotlin.concurrent.thread

object BandSync {
    const val OPTION = "collect_band"
    const val CHECK_ID = "band_fetch"

    private const val ATTEMPTS = "band_attempts"
    private const val WOKE = "band_woke_ms"
    private const val KEPT = 10
    private const val SETTLE_MS = 3L * 1000
    private const val SCREEN_LIMIT_MS = 8L * 1000
    private const val FINISH_AFTER_MS = 90L * 1000
    private const val EARLY_MS = 5L * 1000
    private const val HOME_WITHIN_MS = 10L * 60 * 1000
    private const val SEEN_LOOKBACK_MS = 2L * 60 * 60 * 1000
    private const val WAKE_HOUR = 5
    private const val AREA = "band"
    private const val SCREEN_OFF = "screen_off"
    private const val CYCLE = "cycle"

    private val PACKAGES = listOf("com.xiaomi.wearable", "com.mi.health")

    private val handler = Handler(Looper.getMainLooper())
    private var screen: BroadcastReceiver? = null

    private fun prefs(context: Context) = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    fun isBandApp(name: String) = name in PACKAGES

    fun bandPackage(context: Context): String? =
        PACKAGES.firstOrNull { context.packageManager.getLaunchIntentForPackage(it) != null }

    fun allowed(context: Context): Boolean = Settings.canDrawOverlays(context)

    fun option(context: Context): Boolean = prefs(context).getBoolean(OPTION, true)

    fun watch(context: Context) {
        if (screen != null) return
        val app = context.applicationContext
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(from: Context, intent: Intent?) {
                when (intent?.action) {
                    Intent.ACTION_USER_PRESENT -> noteWoke(app)
                    Intent.ACTION_SCREEN_OFF -> {
                        val pending = goAsync()
                        val work = thread {
                            runCatching {
                                Thread.sleep(SETTLE_MS)
                                consider(app, SCREEN_OFF)
                            }
                        }
                        thread {
                            work.join(SCREEN_LIMIT_MS)
                            pending.finish()
                        }
                    }
                }
            }
        }
        val filter = IntentFilter(Intent.ACTION_SCREEN_OFF)
        filter.addAction(Intent.ACTION_USER_PRESENT)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            app.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            app.registerReceiver(receiver, filter)
        }
        screen = receiver
    }

    fun unwatch(context: Context) {
        val receiver = screen ?: return
        screen = null
        runCatching { context.applicationContext.unregisterReceiver(receiver) }
    }

    private fun noteWoke(context: Context) {
        val now = Calendar.getInstance()
        if (now.get(Calendar.HOUR_OF_DAY) < WAKE_HOUR) return
        val saved = Calendar.getInstance().apply { timeInMillis = prefs(context).getLong(WOKE, 0L) }
        val today = saved.get(Calendar.YEAR) == now.get(Calendar.YEAR) && saved.get(Calendar.DAY_OF_YEAR) == now.get(Calendar.DAY_OF_YEAR)
        if (today && saved.get(Calendar.HOUR_OF_DAY) >= WAKE_HOUR) return
        prefs(context).edit().putLong(WOKE, now.timeInMillis).apply()
    }

    @Synchronized
    fun consider(context: Context, trigger: String) {
        if (!HealthSync.enabled(context)) return
        finish(context)
        val facts = facts(context, trigger)
        val verdict = verdict(facts) ?: return
        keep(context, verdict.optJSONArray("attempts"))
        if (verdict.optBoolean("try")) attempt(context, verdict.optString("window"), facts.optLong("written"))
    }

    fun nudgeDue(context: Context): Boolean =
        verdict(facts(context, CYCLE))?.optBoolean("nudge", true) ?: true

    private fun verdict(facts: JSONObject): JSONObject? =
        runCatching { JSONObject(Focus.judgeBandSync(facts.toString())) }.getOrNull()

    private fun facts(context: Context, trigger: String): JSONObject {
        val now = System.currentTimeMillis()
        val name = bandPackage(context)
        val audio = context.getSystemService(AudioManager::class.java)
        val power = context.getSystemService(PowerManager::class.java)
        return JSONObject()
            .put("now", now)
            .put("trigger", trigger)
            .put("woke", prefs(context).getLong(WOKE, 0L))
            .put("written", HealthSync.bandWrittenAt(context))
            .put("seen", name?.let { lastSeen(context, it, now - SEEN_LOOKBACK_MS) } ?: 0L)
            .put("attempts", attempts(context))
            .put("running", Lifecycle.on(context))
            .put("option", option(context))
            .put("allowed", allowed(context))
            .put("present", name != null)
            .put("in_use", inUse(context))
            .put("call", audio.mode != AudioManager.MODE_NORMAL)
            .put("saving", power.isPowerSaveMode)
    }

    private fun attempt(context: Context, window: String, before: Long) {
        val name = bandPackage(context) ?: return
        val launch = context.packageManager.getLaunchIntentForPackage(name) ?: return
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
        val list = attempts(context)
        list.put(
            JSONObject()
                .put("at", System.currentTimeMillis())
                .put("window", window)
                .put("result", "")
                .put("before", before),
        )
        keep(context, list)
        runCatching { context.startActivity(launch) }
            .onFailure {
                list.getJSONObject(list.length() - 1).put("refused", true)
                keep(context, list)
            }
            .onSuccess { Focus.log("info", AREA, "открываю Mi Fitness, пока экран не нужен (окно ${windowWord(window)})") }
            .onFailure { Focus.log("warn", AREA, "Mi Fitness не открылся: ${it.javaClass.simpleName}: ${it.message ?: ""}") }
        scheduleFinish(context.applicationContext)
    }

    private fun scheduleFinish(context: Context) {
        handler.postDelayed({ thread { runCatching { finish(context) } } }, FINISH_AFTER_MS)
        val alarms = context.getSystemService(AlarmManager::class.java) ?: return
        val wake = PendingIntent.getBroadcast(
            context, 0, Intent(context, BandReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val at = SystemClock.elapsedRealtime() + FINISH_AFTER_MS
        runCatching { alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, wake) }
            .onFailure { alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, wake) }
    }

    @Synchronized
    fun finish(context: Context) {
        val list = attempts(context)
        if (list.length() == 0) return
        val last = list.getJSONObject(list.length() - 1)
        if (last.optString("result").isNotEmpty()) return
        val at = last.optLong("at")
        val age = System.currentTimeMillis() - at
        if (age < FINISH_AFTER_MS - EARLY_MS) return
        if (age < HOME_WITHIN_MS && !inUse(context)) goHome(context)
        runCatching { HealthSync.collect(context, System.currentTimeMillis(), true) }
        val seen = bandPackage(context)?.let { lastSeen(context, it, at) > 0L } ?: false
        val result = Focus.bandOutcome(last.optLong("before"), HealthSync.bandWrittenAt(context), seen, last.optBoolean("refused"))
        last.put("result", result)
        keep(context, list)
        Focus.log(if (result == "delivered") "info" else "warn", AREA, "Mi Fitness после открытия: ${word(result)}")
    }

    private fun windowWord(window: String) = when (window) {
        "wake" -> "после подъёма"
        "training" -> "после тренировки"
        else -> "перед вечерним отчётом"
    }

    private fun word(result: String) = when (result) {
        "delivered" -> "данные пришли"
        "empty" -> "открылся, данных нет"
        "blocked" -> "Android не дал открыть"
        else -> "данные не пришли"
    }

    private fun goHome(context: Context) {
        val home = Intent(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_HOME)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(home) }
    }

    private fun inUse(context: Context): Boolean {
        val power = context.getSystemService(PowerManager::class.java)
        val keyguard = context.getSystemService(KeyguardManager::class.java)
        return power.isInteractive && !keyguard.isKeyguardLocked
    }

    private fun lastSeen(context: Context, name: String, from: Long): Long {
        val usage = context.getSystemService(UsageStatsManager::class.java) ?: return 0L
        val events = runCatching { usage.queryEvents(from, System.currentTimeMillis()) }.getOrNull() ?: return 0L
        val event = UsageEvents.Event()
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

    private fun attempts(context: Context): JSONArray =
        runCatching { JSONArray(prefs(context).getString(ATTEMPTS, "[]") ?: "[]") }.getOrDefault(JSONArray())

    private fun keep(context: Context, list: JSONArray?) {
        if (list == null) return
        val kept = JSONArray()
        for (i in maxOf(0, list.length() - KEPT) until list.length()) kept.put(list.get(i))
        prefs(context).edit().putString(ATTEMPTS, kept.toString()).apply()
    }

    fun report(context: Context, time: (Long) -> Any): JSONObject {
        val name = bandPackage(context)
        val list = attempts(context)
        val history = JSONArray()
        for (i in 0 until list.length()) {
            val one = list.getJSONObject(i)
            history.put(
                JSONObject()
                    .put("at", time(one.optLong("at")))
                    .put("window", one.optString("window"))
                    .put("result", one.optString("result")),
            )
        }
        return JSONObject()
            .put("app", name ?: "")
            .put("option", option(context))
            .put("overlay_allowed", allowed(context))
            .put("written_at", time(HealthSync.bandWrittenAt(context)))
            .put("app_seen_at", time(name?.let { lastSeen(context, it, System.currentTimeMillis() - SEEN_LOOKBACK_MS) } ?: 0L))
            .put("attempts", history)
    }

    fun check(context: Context): Checks.Check? {
        if (bandPackage(context) == null) return null
        val allowed = allowed(context)
        val option = option(context)
        val cause = when {
            !allowed -> "permission"
            !option -> "off"
            else -> ""
        }
        val detail = when (cause) {
            "permission" -> "разрешите «Поверх других приложений»: Focus будет открывать Mi Fitness, пока экран выключен, и сон с тренировками придут сами"
            "off" -> "выключено в настройках приложения"
            else -> verdict(facts(context, CYCLE))?.optString("last") ?: ""
        }
        return Checks.Check(
            CHECK_ID, "Забирать данные с браслета самому",
            when (cause) {
                "" -> Checks.OK
                "permission" -> Checks.WARN
                else -> Checks.UNKNOWN
            },
            detail, if (cause == "permission") "Разрешить" else "", false, cause = cause,
        )
    }
}

class BandReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        val pending = goAsync()
        val work = thread { runCatching { BandSync.finish(app) } }
        thread {
            work.join(LIMIT_MS)
            pending.finish()
        }
    }

    private companion object {
        const val LIMIT_MS = 50L * 1000
    }
}
