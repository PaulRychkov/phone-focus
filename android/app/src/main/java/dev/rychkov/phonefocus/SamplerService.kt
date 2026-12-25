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
import android.os.SystemClock
import focus.Focus
import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.concurrent.atomic.AtomicLong
import java.util.TimeZone
import kotlin.concurrent.thread

class SamplerService : Service() {

    private var started = false
    private var quiet = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        running = true
        runCatching { BandSync.watch(this) }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val first = !started
        started = true
        val action = intent?.action
        val coldStart = first && SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime() < COLD_START_MS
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
        if (action == ACTION_RESUME) {
            Exits.opened(this)
            if (coldStart) Exits.wokenBy(this, "включили нажатием на виджет")
            Lifecycle.turnOn(applicationContext, "включаю сбор по нажатию на виджет")
        }
        if (!Lifecycle.on(this)) {
            quiet = first && action == ACTION_ENSURE
            stopSelf()
            return START_NOT_STICKY
        }
        quiet = false
        if (action == ACTION_ENSURE && coldStart) Exits.wokenBy(this, "разбудило соседнее приложение")
        if (intent == null) Focus.log("warn", "service", "служба перезапущена системой после остановки")
        val trigger = when {
            intent == null -> "restart"
            action == ACTION_ENSURE -> "neighbour"
            action == ACTION_RESUME -> "widget"
            else -> "service"
        }
        val age = if (action == ACTION_ENSURE && !first) INTERVAL_MS - DUE_SLACK_MS else START_GAP_MS
        sampleIfOlder(applicationContext, trigger, age)
        resumeSchedule(applicationContext)
        Watchdog.ensure(applicationContext)
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        if (Lifecycle.on(this)) {
            Exits.closed(this)
            Focus.log("info", "service", "окно закрыто, сбор идёт дальше")
            scheduleNext(applicationContext, RESUME_MS)
        }
        super.onTaskRemoved(rootIntent)
    }

    override fun onDestroy() {
        running = false
        BandSync.unwatch(this)
        if (Lifecycle.on(this)) {
            Focus.log("warn", "service", "служба остановлена при включённом сборе, запускаю снова")
            scheduleNext(applicationContext, RESUME_MS)
        } else if (!quiet) {
            Focus.log("info", "service", "служба остановлена")
        }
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
        private const val START_GAP_MS = 60L * 1000
        private const val LATE_MS = INTERVAL_MS + 5L * 60 * 1000
        private const val JOURNAL_LINES = 40L
        const val WINDOW_MS = 10L * 60 * 1000
        const val BACKFILL_MS = 7L * 24 * 60 * 60 * 1000
        const val OPT_EVENTS = "collect_events"
        const val OPT_MEDIA = "collect_media"
        const val ACTION_SAMPLE = "dev.rychkov.phonefocus.SAMPLE"
        const val ACTION_ENSURE = "dev.rychkov.phonefocus.ENSURE"
        const val ACTION_RESUME = "dev.rychkov.phonefocus.RESUME"
        const val TRIGGER_SEND = "send"
        const val COLD_START_MS = 30L * 1000
        const val LAST_CYCLE = "last_cycle_ms"
        const val LAST_TRIGGER = "last_cycle_trigger"
        private const val NOTIFICATION_ID = 1001
        private const val CHANNEL = "sampling"
        private const val LAST_SAMPLE = "last_sample_ms"
        private const val NEXT_SAMPLE = "next_sample_ms"
        private const val DUE_SLACK_MS = 60L * 1000
        private const val BUSY_WAIT_MS = 12L * 1000
        private const val BUSY_POLL_MS = 100L
        private const val STUCK_MS = 5L * 60 * 1000
        private const val FIRST_CYCLE_MS = 60L * 1000

        @Volatile
        var running = false

        @Volatile
        var onCycleEnd: (() -> Unit)? = null

        @Volatile
        var onDelivered: (() -> Unit)? = null

        private val busySince = AtomicLong(0L)

        fun justResumed(): Boolean =
            running && (busySince.get() != 0L || SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime() < FIRST_CYCLE_MS)

        fun cycleAsync(context: Context, trigger: String) {
            val app = context.applicationContext
            thread { runCycle(app, trigger) }
        }

        fun sampleIfDue(context: Context, trigger: String = "notification") {
            val app = context.applicationContext
            if (!Lifecycle.on(app)) return
            if (!running) Lifecycle.keepRunning(app)
            sampleIfOlder(app, trigger, INTERVAL_MS - DUE_SLACK_MS)
        }

        fun runIfDue(context: Context, trigger: String) {
            if (sinceLastSample(context) < INTERVAL_MS - DUE_SLACK_MS) return
            scheduleNext(context)
            runCycle(context, trigger)
        }

        fun sampleIfLate(context: Context, trigger: String) {
            if (!Lifecycle.on(context) || sinceLastSample(context) < LATE_MS) return
            Focus.log("warn", "watchdog", "замер опоздал, запускаю сбор")
            scheduleNext(context)
            runCycle(context, trigger)
        }

        private fun sampleIfOlder(context: Context, trigger: String, age: Long) {
            if (sinceLastSample(context) < age) return
            thread {
                scheduleNext(context)
                runCycle(context, trigger)
            }
        }

        private fun sinceLastSample(context: Context): Long {
            val last = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(LAST_SAMPLE, 0L)
            val passed = System.currentTimeMillis() - last
            return if (passed < 0) Long.MAX_VALUE else passed
        }

        private fun takeTurn(now: Long): Boolean {
            val since = busySince.get()
            if (since != 0L && now - since in 0..STUCK_MS) return false
            if (!busySince.compareAndSet(since, now)) return false
            if (since != 0L) Focus.log("error", "cycle", "прошлый замер завис, начинаю новый")
            return true
        }

        fun runCycle(context: Context, trigger: String) {
            val started = System.currentTimeMillis()
            if (!takeTurn(started)) return
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            var announced = false
            try {
                configure(context)
                Exits.noteSteady(context, started, prefs.getLong(LAST_SAMPLE, 0L))
                Night.note(context, started, Exits.noteGap(context, started))
                prefs.edit().putLong(LAST_SAMPLE, started).apply()
                Exits.noteSurvival(context, started)
                val checks = Checks.all(context)
                val lost = Checks.noteChanges(context, checks)
                val usage = SamplerService.hasAccess(context)
                var health = -1
                if (HealthSync.enabled(context)) {
                    health = runCatching { HealthSync.collect(context, started) }.getOrElse {
                        Focus.log("error", "health", "Health Connect не прочитан: ${it.javaClass.simpleName}: ${it.message ?: ""}")
                        -1
                    }
                    runCatching { BandSync.consider(context, "cycle") }.onFailure {
                        Focus.log("error", "band", "браслет не опрошен: ${it.javaClass.simpleName}: ${it.message ?: ""}")
                    }
                    runCatching { BandNudge.update(context, started) }
                }
                val events = collectStream(context, started, usage)
                var sendError = ""
                if (usage) {
                    val dayStart = startOfDay(started)
                    val raw = readEvents(context, dayStart, started)
                    runCatching {
                        Focus.queue(raw, appInfoJson(context, raw), WINDOW_MS / 1000, started)
                        FocusWidget.remember(context, Focus.lastSnapshot())
                    }.onFailure { sendError = it.message ?: it.javaClass.simpleName }
                }
                prefs.edit().putLong(LAST_CYCLE, System.currentTimeMillis()).putString(LAST_TRIGGER, trigger).apply()
                busySince.compareAndSet(started, 0L)
                Diagnostics.note(context)
                FocusWidget.refresh(context)
                if (trigger != TRIGGER_SEND) {
                    announced = true
                    runCatching { onCycleEnd?.invoke() }
                }
                runCatching { if (usage) Focus.sendQueued() else Focus.flush() }
                    .onFailure { sendError = it.message ?: it.javaClass.simpleName }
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
                busySince.compareAndSet(started, 0L)
                runCatching { if (announced) onDelivered?.invoke() else onCycleEnd?.invoke() }
            }
        }

        fun heartbeatJson(context: Context, trigger: String, checks: List<Checks.Check>, cycleStarted: Long): JSONObject {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val info = runCatching { context.packageManager.getPackageInfo(context.packageName, 0) }.getOrNull()
            @Suppress("DEPRECATION")
            val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info?.longVersionCode ?: 0L else info?.versionCode?.toLong() ?: 0L
            return JSONObject()
                .put("app_version", info?.versionName ?: "")
                .put("version_code", code)
                .put("trigger", trigger)
                .put("enabled", Lifecycle.on(context))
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
                .put("exits", Exits.json(context))
                .put("settings_pages", runCatching { SettingsPages.listed(context) }.getOrDefault(JSONArray()))
                .put("opened_pages", SettingsPages.opened(context))
                .put("diagnostics", runCatching { Diagnostics.json(context, Diagnostics::iso) }.getOrDefault(JSONObject()))
                .put("journal", JSONArray(runCatching { Focus.logTail(JOURNAL_LINES, "warn") }.getOrDefault("[]").ifEmpty { "[]" }))
        }

        private fun collectStream(context: Context, now: Long, usage: Boolean): Long {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val events = prefs.getBoolean(OPT_EVENTS, true) && usage
            val raw = if (events) {
                val since = runCatching { Focus.eventsSince(now) }.getOrDefault(now - BACKFILL_MS)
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
                val zone = TimeZone.getDefault()
                Focus.setTimeZone(zone.id, zone.getOffset(System.currentTimeMillis()) / 1000L)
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

        fun scheduleNext(context: Context, delayMs: Long = INTERVAL_MS) =
            scheduleAt(context, System.currentTimeMillis() + delayMs)

        fun resumeSchedule(context: Context) {
            val now = System.currentTimeMillis()
            val planned = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getLong(NEXT_SAMPLE, 0L)
            scheduleAt(context, if (planned in now..now + INTERVAL_MS) planned else now + RESUME_MS)
        }

        private fun scheduleAt(context: Context, at: Long) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putLong(NEXT_SAMPLE, at).commit()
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

        fun start(context: Context) {
            runCatching { context.startForegroundService(Intent(context, SamplerService::class.java)) }
                .onFailure { Focus.log("warn", "service", "служба не запущена: ${it.javaClass.simpleName}: ${it.message ?: ""}") }
        }

        fun stopService(context: Context) {
            context.stopService(Intent(context, SamplerService::class.java))
        }

        fun finalCycle(context: Context) {
            val deadline = System.currentTimeMillis() + BUSY_WAIT_MS
            while (busySince.get() != 0L && System.currentTimeMillis() < deadline) Thread.sleep(BUSY_POLL_MS)
            runCycle(context, "stopping")
        }

        fun sayStopped(context: Context) {
            val now = System.currentTimeMillis()
            runCatching { Focus.heartbeat(heartbeatJson(context, "stopped", Checks.all(context), now).toString(), now) }
        }
    }
}
