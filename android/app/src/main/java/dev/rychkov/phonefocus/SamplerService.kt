package dev.rychkov.phonefocus

import android.app.AlarmManager
import android.app.AppOpsManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.Process
import focus.Focus
import org.json.JSONObject
import java.util.Calendar
import java.util.concurrent.atomic.AtomicBoolean
import java.util.TimeZone
import kotlin.concurrent.thread

class SamplerService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        running = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        configure(applicationContext)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(NOTIFICATION_ID, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
            } else {
                startForeground(NOTIFICATION_ID, notification())
            }
        } catch (e: Exception) {
            Focus.log("error", "service", "служба не стала основной: ${e.javaClass.simpleName}: ${e.message ?: ""}")
        }
        if (intent == null) Focus.log("warn", "service", "служба перезапущена системой после остановки")
        cycleAsync(applicationContext, if (intent == null) "restart" else "service")
        scheduleNext(applicationContext)
        Watchdog.ensure(applicationContext)
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        Focus.log("info", "service", "приложение убрано из недавних")
        if (Lifecycle.mode(this) == RunMode.ON) {
            scheduleNext(applicationContext, RESUME_MS)
            if (!Lifecycle.selfRestore(this)) CloseQuestion.show(this)
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        running = false
        val wanted = Lifecycle.mode(this) == RunMode.ON
        Focus.log(if (wanted) "warn" else "info", "service", if (wanted) "служба остановлена при включённом сборе" else "служба остановлена")
        super.onDestroy()
    }

    private fun notification(): Notification {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL) == null) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, getString(R.string.channel_name), NotificationManager.IMPORTANCE_LOW)
            )
        }
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this).setPriority(Notification.PRIORITY_LOW)
        }
        return builder
            .setContentTitle(getString(R.string.notif_title))
            .setContentText(getString(R.string.notif_text))
            .setSmallIcon(R.drawable.ic_stat)
            .setOngoing(true)
            .setContentIntent(open)
            .build()
    }

    companion object {
        const val PREFS = "phone_focus"
        const val INTERVAL_MS = 10L * 60 * 1000
        private const val RESUME_MS = 1500L
        const val WINDOW_MS = 10L * 60 * 1000
        const val BACKFILL_MS = 7L * 24 * 60 * 60 * 1000
        const val OPT_EVENTS = "collect_events"
        const val OPT_MEDIA = "collect_media"
        const val ACTION_SAMPLE = "dev.rychkov.phonefocus.SAMPLE"
        const val LAST_CYCLE = "last_cycle_ms"
        const val LAST_TRIGGER = "last_cycle_trigger"
        private const val NOTIFICATION_ID = 1001
        private const val CHANNEL = "sampling"
        private const val LAST_SAMPLE = "last_sample_ms"
        private const val DUE_SLACK_MS = 60L * 1000

        /** Whether the foreground service lives in this process now. */
        @Volatile
        var running = false

        private val busy = AtomicBoolean(false)

        fun cycleAsync(context: Context, trigger: String) {
            val app = context.applicationContext
            thread { runCycle(app, trigger) }
        }

        /** Kept for callers that only want a fresh sample: runs a full cycle. */
        fun sampleAsync(context: Context) = cycleAsync(context, "manual")

        /** Runs a cycle when the last one is older than the interval (minus a minute of slack). */
        fun sampleIfDue(context: Context, trigger: String = "notification") {
            val app = context.applicationContext
            val prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            if (!Lifecycle.collecting(app)) return
            if (System.currentTimeMillis() - prefs.getLong(LAST_SAMPLE, 0L) < INTERVAL_MS - DUE_SLACK_MS) return
            thread {
                runCycle(app, trigger)
                scheduleNext(app)
            }
        }

        /**
         * One collection cycle: checks the permissions (logging what changed), reads Health Connect,
         * queues the phone events and the usage snapshot, sends the queue and then the heartbeat.
         * Every step is written to the work log. Only one cycle runs at a time.
         */
        fun runCycle(context: Context, trigger: String) {
            if (!busy.compareAndSet(false, true)) return
            val started = System.currentTimeMillis()
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            try {
                configure(context)
                prefs.edit().putLong(LAST_SAMPLE, started).apply()
                val checks = Checks.all(context)
                val lost = Checks.noteChanges(context, checks)
                val usage = SamplerService.hasAccess(context)
                var health = -1
                if (HealthSync.enabled(context)) {
                    health = runCatching { HealthSync.collect(context, started) }.getOrElse {
                        Focus.log("error", "health", "Health Connect не прочитан: ${it.javaClass.simpleName}: ${it.message ?: ""}")
                        -1
                    }
                }
                val events = collectStream(context, started, usage)
                var sendError = ""
                if (usage) {
                    val dayStart = startOfDay(started)
                    val raw = readEvents(context, dayStart, started)
                    runCatching { Focus.push(raw, appInfoJson(context, raw), WINDOW_MS / 1000, started) }
                        .onFailure { sendError = it.message ?: it.javaClass.simpleName }
                } else {
                    runCatching { Focus.flush() }.onFailure { sendError = it.message ?: it.javaClass.simpleName }
                }
                prefs.edit().putLong(LAST_CYCLE, System.currentTimeMillis()).putString(LAST_TRIGGER, trigger).apply()
                val beat = runCatching { Focus.heartbeat(heartbeatJson(context, trigger, Checks.all(context), started).toString(), System.currentTimeMillis()) }
                val parts = arrayListOf<String>()
                parts += if (usage) "событий $events" else "без доступа к истории использования"
                if (health >= 0) parts += "из Health Connect новых $health"
                if (sendError.isNotEmpty()) parts += "отправка: $sendError"
                if (beat.isFailure) parts += "сигнал не ушёл"
                if (lost.isNotEmpty()) parts += "пропало: " + lost.joinToString(", ")
                val level = if (sendError.isNotEmpty() || beat.isFailure || lost.isNotEmpty() || !usage) "warn" else "info"
                Focus.log(level, "cycle", "замер ($trigger) за ${System.currentTimeMillis() - started} мс: " + parts.joinToString("; "))
            } catch (t: Throwable) {
                runCatching { Focus.log("error", "cycle", "замер ($trigger) сорвался: ${t.javaClass.simpleName}: ${t.message ?: ""}") }
            } finally {
                busy.set(false)
            }
        }

        /** Kept for older callers. */
        fun sampleNow(context: Context) = runCycle(context.applicationContext, "manual")

        fun heartbeatJson(context: Context, trigger: String, checks: List<Checks.Check>, cycleStarted: Long): JSONObject {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val info = runCatching { context.packageManager.getPackageInfo(context.packageName, 0) }.getOrNull()
            @Suppress("DEPRECATION")
            val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info?.longVersionCode ?: 0L else info?.versionCode?.toLong() ?: 0L
            return JSONObject()
                .put("app_version", info?.versionName ?: "")
                .put("version_code", code)
                .put("trigger", trigger)
                .put("enabled", Lifecycle.collecting(context))
                .put("mode", Lifecycle.mode(context).name.lowercase())
                .put("service_running", running)
                .put("android_sdk", Build.VERSION.SDK_INT)
                .put("manufacturer", Build.MANUFACTURER ?: "")
                .put("model", Build.MODEL ?: "")
                .put("interval_minutes", INTERVAL_MS / 60000)
                .put("cycle_started_at", java.time.Instant.ofEpochMilli(cycleStarted).toString())
                .put(
                    "options", JSONObject()
                        .put("events", prefs.getBoolean(OPT_EVENTS, true))
                        .put("media", prefs.getBoolean(OPT_MEDIA, true))
                        .put("health", HealthSync.enabled(context))
                )
                .put("checks", Checks.json(checks))
        }

        /** Queues the phone events since the cursor plus the media and Health Connect journals. */
        private fun collectStream(context: Context, now: Long, usage: Boolean): Long {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val events = prefs.getBoolean(OPT_EVENTS, true) && usage
            val raw = if (events) {
                val since = maxOf(runCatching { Focus.activityCursor() }.getOrDefault(0L), now - BACKFILL_MS)
                readEvents(context, since, now)
            } else {
                ""
            }
            return runCatching { Focus.collect(raw, appInfoJson(context, raw), TimeZone.getDefault().id, now) }
                .getOrElse {
                    Focus.log("error", "collect", "лента не собрана: ${it.message ?: it.javaClass.simpleName}")
                    0L
                }
        }

        private fun startOfDay(now: Long): Long {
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

        private fun appInfoJson(context: Context, raw: String): String {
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

        fun configure(context: Context) {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            runCatching {
                Focus.configure(
                    prefs.getString("url", "") ?: "",
                    prefs.getString("token", "") ?: "",
                    Build.MODEL ?: "phone",
                    prefs.getString("chat", "")?.toLongOrNull() ?: 0L,
                    context.filesDir.absolutePath
                )
            }
        }

        private fun alarmPending(context: Context): PendingIntent {
            val intent = Intent(context, SampleReceiver::class.java).setAction(ACTION_SAMPLE)
            return PendingIntent.getBroadcast(
                context, 0, intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        /** Next cycle in [INTERVAL_MS]: an exact alarm when allowed (it also lets the receiver start the service), otherwise an inexact one. */
        fun scheduleNext(context: Context, delayMs: Long = INTERVAL_MS) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val at = System.currentTimeMillis() + delayMs
            try {
                val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
                if (exact) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmPending(context))
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarmPending(context))
                }
            } catch (e: Exception) {
                runCatching { Focus.log("error", "alarm", "будильник не поставлен: ${e.javaClass.simpleName}: ${e.message ?: ""}") }
            }
        }

        fun cancel(context: Context) {
            (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(alarmPending(context))
        }

        /** Starts the foreground service; returns false (and logs why) when the system refuses. */
        fun start(context: Context): Boolean {
            val intent = Intent(context, SamplerService::class.java)
            Watchdog.ensure(context)
            return try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
                true
            } catch (e: Exception) {
                runCatching { Focus.log("warn", "service", "служба не запущена: ${e.javaClass.simpleName}: ${e.message ?: ""}") }
                false
            }
        }

        fun stop(context: Context) {
            cancel(context)
            Watchdog.cancel(context)
            stopService(context)
        }

        fun stopService(context: Context) {
            context.stopService(Intent(context, SamplerService::class.java))
        }

        fun sayStopped(context: Context) {
            val now = System.currentTimeMillis()
            runCatching { Focus.heartbeat(heartbeatJson(context, "stopped", Checks.all(context), now).toString(), now) }
        }
    }
}
