package dev.rychkov.phonefocus

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.BasalMetabolicRateRecord
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.BodyWaterMassRecord
import androidx.health.connect.client.records.BoneMassRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeightRecord
import androidx.health.connect.client.records.LeanBodyMassRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import focus.Focus
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.time.Duration
import java.time.Instant
import java.util.Date
import java.util.Locale
import kotlin.concurrent.thread
import kotlin.reflect.KClass

object HealthSync {
    const val OPTION = "collect_health"
    private const val PROVIDER = "com.google.android.apps.healthdata"
    private const val SENT = "health_sent"
    private const val SEEN = "health_seen"
    private const val LOOKBACK_DAYS = 7
    private const val LOOKBACK_MS = 7L * 24 * 60 * 60 * 1000
    private const val BODY_LOOKBACK_DAYS = 29L
    private const val BODY_HISTORY_DAYS = 365L
    private const val PAGE = 500
    private const val MANAGE_PERMISSIONS = "android.health.connect.action.MANAGE_HEALTH_PERMISSIONS"
    private const val PROBE_MS = 2L * 24 * 60 * 60 * 1000
    const val BAND_APP = "com.xiaomi.wearable"
    private const val BAND_WRITTEN = "band_written_ms"
    private const val BAND_STALE_MS = 12L * 60 * 60 * 1000

    private val sleep = HealthPermission.getReadPermission(SleepSessionRecord::class)
    private val exercise = HealthPermission.getReadPermission(ExerciseSessionRecord::class)
    private val steps = HealthPermission.getReadPermission(StepsRecord::class)
    private val heartRate = HealthPermission.getReadPermission(HeartRateRecord::class)
    private val data = setOf(sleep, exercise, steps, heartRate)

    private class Figure(val time: Instant, val value: Double, val metadata: Metadata)

    private class Measure<T : Record>(
        val name: String,
        val title: String,
        val unit: String,
        private val type: KClass<T>,
        private val read: (T) -> Figure,
    ) {
        val permission = HealthPermission.getReadPermission(type)

        suspend fun found(c: HealthConnectClient, range: TimeRangeFilter): List<Figure> = readAll(c, type, range).map(read)
    }

    private val body = listOf(
        Measure("weight", "вес", "кг", WeightRecord::class) { Figure(it.time, it.weight.inKilograms, it.metadata) },
        Measure("height", "рост", "см", HeightRecord::class) { Figure(it.time, it.height.inMeters * 100, it.metadata) },
        Measure("fat", "жир", "%", BodyFatRecord::class) { Figure(it.time, it.percentage.value, it.metadata) },
        Measure("lean", "сухая масса", "кг", LeanBodyMassRecord::class) { Figure(it.time, it.mass.inKilograms, it.metadata) },
        Measure("water", "вода", "кг", BodyWaterMassRecord::class) { Figure(it.time, it.mass.inKilograms, it.metadata) },
        Measure("bone", "кости", "кг", BoneMassRecord::class) { Figure(it.time, it.mass.inKilograms, it.metadata) },
        Measure("bmr", "основной обмен", "ккал", BasalMetabolicRateRecord::class) { Figure(it.time, it.basalMetabolicRate.inKilocaloriesPerDay, it.metadata) },
        Measure("resting_hr", "пульс покоя", "уд/мин", RestingHeartRateRecord::class) { Figure(it.time, it.beatsPerMinute.toDouble(), it.metadata) },
    )
    private val bodyPermissions = body.map { it.permission }.toSet()

    @Volatile
    private var lastProbe = JSONObject()

    @Volatile
    private var lastProbeMs = 0L
    private const val PROBE_EVERY_MS = 6L * 60 * 60 * 1000

    private class Line(val id: String, val version: Long, val json: String)

    fun state(context: Context): String = when (HealthConnectClient.getSdkStatus(context)) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update"
        else -> "unavailable"
    }

    private fun available(context: Context) = state(context) == "available"

    private fun client(context: Context) = HealthConnectClient.getOrCreate(context)

    private fun supported(context: Context, feature: Int): Boolean = runCatching {
        client(context).features.getFeatureStatus(feature) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
    }.getOrDefault(false)

    private fun backgroundSupported(context: Context) =
        supported(context, HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND)

    fun wanted(context: Context): Set<String> {
        val out = (data + bodyPermissions).toMutableSet()
        if (available(context)) {
            if (backgroundSupported(context)) out += HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
            if (supported(context, HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_HISTORY)) {
                out += HealthPermission.PERMISSION_READ_HEALTH_DATA_HISTORY
            }
        }
        return out
    }

    fun granted(context: Context): Set<String> {
        if (!available(context)) return emptySet()
        return runCatching {
            runBlocking { client(context).permissionController.getGrantedPermissions() }
        }.getOrDefault(emptySet())
    }

    fun dataGranted(granted: Set<String>) = granted.containsAll(data)

    fun missing(context: Context): Set<String> = wanted(context) - granted(context)

    fun everythingAsked(context: Context): Boolean = missing(context).isEmpty()

    fun backgroundGranted(context: Context, granted: Set<String>) =
        !backgroundSupported(context) || HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted

    fun permissionIntent(context: Context): Intent =
        PermissionController.createRequestPermissionResultContract().createIntent(context, wanted(context))

    fun settingsIntents(context: Context): List<Intent> {
        val home = Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return listOf(home)
        return listOf(Intent(MANAGE_PERMISSIONS).putExtra(Intent.EXTRA_PACKAGE_NAME, context.packageName), home)
    }

    fun complete(context: Context): Boolean {
        val granted = granted(context)
        return dataGranted(granted) && backgroundGranted(context, granted)
    }

    fun checks(context: Context): List<Checks.Check> {
        val st = state(context)
        if (st != "available") {
            return listOf(
                Checks.Check(
                    "health", "Health Connect", Checks.MISSING,
                    if (st == "update") "нужно установить или обновить Health Connect" else "на телефоне нет Health Connect",
                    "Установить", true,
                )
            )
        }
        val granted = granted(context)
        fun perm(id: String, title: String, permission: String, required: Boolean, why: String) = Checks.Check(
            id, title,
            when {
                permission in granted -> Checks.OK
                required -> Checks.MISSING
                else -> Checks.WARN
            },
            if (permission in granted) "разрешено" else "нет разрешения: $why",
            "Разрешить", required,
        )
        val out = arrayListOf(
            Checks.Check("health", "Health Connect", Checks.OK, "установлен", "", true),
            perm("health_sleep", "Health Connect: сон", sleep, true, "сна в отчёте не будет"),
            perm("health_exercise", "Health Connect: тренировки", exercise, true, "тренировок в отчёте не будет"),
            perm("health_steps", "Health Connect: шаги", steps, false, "не проверить, пишет ли браслет"),
            perm("health_heart", "Health Connect: пульс", heartRate, false, "не проверить, пишет ли браслет"),
            bodyPermission(granted),
        )
        out += if (backgroundSupported(context)) {
            perm(
                "health_background", "Health Connect: чтение в фоне",
                HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND, true,
                "сон и тренировки читаются только при открытом приложении",
            )
        } else {
            Checks.Check("health_background", "Health Connect: чтение в фоне", Checks.OK, "не требуется на этой версии", "", true)
        }
        val probe = lastProbe
        val steps2d = probe.optInt("steps_2d", -1)
        val heart2d = probe.optInt("heart_rate_2d", -1)
        if (steps2d == 0 && heart2d <= 0 || heart2d == 0 && steps2d <= 0) {
            out += Checks.Check(
                "health_data", "Данные браслета", Checks.WARN,
                "за 2 дня в Health Connect нет ни шагов, ни пульса — Mi Fitness не пишет туда: «Профиль» → «Сторонние данные» → Health Connect",
                "Открыть", false,
            )
        }
        val seen = seen(context)
        if (seen != null && sleep in granted) out += sleepData(seen, steps2d > 0 || heart2d > 0)
        if (seen != null && exercise in granted) out += workoutData(seen)
        if (seen != null && seen.has("body") && bodyPermissions.any { it in granted }) out += bodyData(seen)
        bandSync(context, System.currentTimeMillis())?.let { out += it }
        return out
    }

    fun bandWrittenAt(context: Context): Long =
        context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE).getLong(BAND_WRITTEN, 0L)

    fun bandStale(context: Context, now: Long): Boolean {
        val written = bandWrittenAt(context)
        return written > 0L && now - written > BAND_STALE_MS && bandVersion(context).isNotEmpty()
    }

    private fun bandSync(context: Context, now: Long): Checks.Check? {
        val written = bandWrittenAt(context)
        if (written == 0L || bandVersion(context).isEmpty()) return null
        if (!bandStale(context, now)) {
            return Checks.Check("band_sync", "Передача с браслета", Checks.OK, "Mi Fitness передал данные ${moment(written)}", "", false)
        }
        return Checks.Check(
            "band_sync", "Передача с браслета", Checks.WARN,
            "Mi Fitness не передавал данные браслета с ${moment(written)}: он передаёт их, только пока открыт, и сон с тренировками после этого ещё на браслете. " +
                "Открой Mi Fitness, а чтобы он передавал сам, разреши ему в настройках батареи работу в фоне и автозапуск",
            "Открыть", false,
        )
    }

    private fun noteBandWrites(context: Context, written: Sequence<Metadata>) {
        val latest = written.filter { BandSync.isBandApp(it.dataOrigin.packageName) }.maxOfOrNull { it.lastModifiedTime.toEpochMilli() } ?: return
        val prefs = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)
        if (latest > prefs.getLong(BAND_WRITTEN, 0L)) prefs.edit().putLong(BAND_WRITTEN, latest).apply()
    }

    private fun moment(ms: Long): String = SimpleDateFormat("dd.MM HH:mm", Locale.getDefault()).format(Date(ms))

    private fun bodyPermission(granted: Set<String>): Checks.Check {
        val missing = body.filter { it.permission !in granted }
        return Checks.Check(
            "health_body", "Health Connect: вес, рост, состав тела",
            if (missing.isEmpty()) Checks.OK else Checks.WARN,
            if (missing.isEmpty()) "разрешено"
            else "нет разрешения: ${missing.joinToString(", ") { it.title }} — питание и спорт считаются без этих данных",
            "Разрешить", false,
        )
    }

    private fun bodyData(seen: JSONObject): Checks.Check {
        val found = seen.optString("body")
        return if (found.isNotEmpty()) {
            Checks.Check("health_body_data", "Показатели тела", Checks.OK, "последние: $found", "", false)
        } else {
            Checks.Check(
                "health_body_data", "Показатели тела", Checks.WARN,
                "в Health Connect нет ни веса, ни роста: внеси вес в Mi Fitness или напиши его боту", "Открыть", false,
            )
        }
    }

    private fun sleepData(seen: JSONObject, bandWrites: Boolean): Checks.Check {
        if (seen.optInt("sleeps") > 0) {
            return Checks.Check("health_sleep_data", "Сон с браслета", Checks.OK, "последний: ${span(seen, "sleep")}", "", false)
        }
        val cause = if (bandWrites) "шаги и пульс приходят, а сон Mi Fitness не передаёт" else "Mi Fitness ничего не передаёт"
        return Checks.Check(
            "health_sleep_data", "Сон с браслета", Checks.WARN,
            "за $LOOKBACK_DAYS дней ни одной записи: $cause. Проверь, что сон есть в самом Mi Fitness, а в Health Connect у Mi Fitness разрешена запись сна",
            "Открыть", false,
        )
    }

    private fun workoutData(seen: JSONObject): Checks.Check =
        if (seen.optInt("workouts") > 0) {
            Checks.Check("health_workout_data", "Тренировки с браслета", Checks.OK, "последняя: ${span(seen, "workout")}", "", false)
        } else {
            Checks.Check("health_workout_data", "Тренировки с браслета", Checks.WARN, "за $LOOKBACK_DAYS дней ни одной записи", "Открыть", false)
        }

    private fun span(seen: JSONObject, kind: String): String {
        val locale = Locale.getDefault()
        val start = SimpleDateFormat("dd.MM HH:mm", locale).format(Date(seen.optLong("${kind}_start")))
        return start + "–" + SimpleDateFormat("HH:mm", locale).format(Date(seen.optLong("${kind}_end")))
    }

    private fun seen(context: Context): JSONObject? =
        context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE).getString(SEEN, null)
            ?.let { raw -> runCatching { JSONObject(raw) }.getOrNull() }

    private fun latest(figures: Map<Measure<*>, List<Figure>>): String =
        figures.mapNotNull { (m, found) -> found.maxByOrNull { it.time }?.let { m to it } }.joinToString(", ") { (m, f) ->
            val value = String.format(Locale.getDefault(), "%.1f", f.value).removeSuffix(",0").removeSuffix(".0")
            "${m.title} $value ${m.unit} (${SimpleDateFormat("dd.MM", Locale.getDefault()).format(Date(f.time.toEpochMilli()))})"
        }

    private fun remember(context: Context, sleeps: List<SleepSessionRecord>, workouts: List<ExerciseSessionRecord>, figures: Map<Measure<*>, List<Figure>>) {
        val seen = JSONObject().put("sleeps", sleeps.size).put("workouts", workouts.size).put("body", latest(figures))
        sleeps.maxByOrNull { it.endTime }?.let {
            seen.put("sleep_start", it.startTime.toEpochMilli()).put("sleep_end", it.endTime.toEpochMilli())
        }
        workouts.maxByOrNull { it.endTime }?.let {
            seen.put("workout_start", it.startTime.toEpochMilli()).put("workout_end", it.endTime.toEpochMilli())
        }
        context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE).edit().putString(SEEN, seen.toString()).apply()
    }

    fun homeIntent(): Intent = Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)

    fun installIntent(): Intent =
        Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$PROVIDER&url=healthconnect%3A%2F%2Fonboarding"))

    fun enabled(context: Context) =
        context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE).getBoolean(OPTION, true)

    fun collectAsync(context: Context) {
        val app = context.applicationContext
        thread { runCatching { collect(app, System.currentTimeMillis(), true) } }
    }

    @Synchronized
    fun collect(context: Context, now: Long, withProbe: Boolean = false): Int {
        if (!enabled(context) || !available(context)) {
            report(context, emptySet(), 0, 0, 0, 0, "")
            return 0
        }
        val granted = granted(context)
        val measures = body.filter { it.permission in granted }
        if (sleep !in granted && exercise !in granted && measures.isEmpty()) {
            report(context, granted, 0, 0, 0, 0, "")
            return 0
        }
        val c = client(context)
        val range = TimeRangeFilter.between(Instant.ofEpochMilli(now - LOOKBACK_MS), Instant.ofEpochMilli(now))
        var sleeps = emptyList<SleepSessionRecord>()
        var workouts = emptyList<ExerciseSessionRecord>()
        val figures = LinkedHashMap<Measure<*>, List<Figure>>()
        val failure = runCatching {
            runBlocking {
                if (sleep in granted) sleeps = readAll(c, SleepSessionRecord::class, range)
                if (exercise in granted) workouts = readAll(c, ExerciseSessionRecord::class, range)
                val since = Instant.ofEpochMilli(now).minus(Duration.ofDays(bodyDays(granted)))
                for (m in measures) figures[m] = m.found(c, TimeRangeFilter.between(since, Instant.ofEpochMilli(now)))
            }
        }.exceptionOrNull()
        if (failure == null) {
            remember(context, sleeps, workouts, figures)
            noteBandWrites(context, sleeps.asSequence().map { it.metadata } + workouts.asSequence().map { it.metadata } + figures.values.asSequence().flatten().map { it.metadata })
        }
        if (withProbe || now - lastProbeMs > PROBE_EVERY_MS || bandStale(context, now)) {
            lastProbe = probe(context, c, granted, now)
            lastProbeMs = now
        }
        val lines = sleeps.map { sleepLine(context, it) } + workouts.map { workoutLine(context, it) } +
            figures.flatMap { (m, found) -> found.map { bodyLine(context, m, it) } }
        val bodyRead = figures.values.sumOf { it.size }
        var rejected = 0
        val prefs = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)
        val sent = runCatching { JSONObject(prefs.getString(SENT, "{}") ?: "{}") }.getOrDefault(JSONObject())
        val keep = JSONObject()
        var queued = 0
        for (line in lines) {
            if (sent.optLong(line.id, -1L) == line.version) {
                keep.put(line.id, line.version)
                continue
            }
            if (runCatching { Focus.recordHealth(line.json) }.isSuccess) {
                keep.put(line.id, line.version)
                queued++
            } else {
                rejected++
            }
        }
        prefs.edit().putString(SENT, keep.toString()).apply()
        val error = failure?.let { "${it.javaClass.simpleName}: ${it.message ?: ""}" }
            ?: if (rejected > 0) "rejected $rejected records" else ""
        report(context, granted, sleeps.size, workouts.size, bodyRead, queued, error)
        when {
            error.isNotEmpty() -> Focus.log(
                "error", "health",
                "Health Connect: прочитано снов ${sleeps.size}, тренировок ${workouts.size}, показателей тела $bodyRead, новых $queued; ошибка: $error",
            )
            queued > 0 -> Focus.log(
                "info", "health",
                "Health Connect: прочитано снов ${sleeps.size}, тренировок ${workouts.size}, показателей тела $bodyRead, новых $queued",
            )
        }
        return queued
    }

    private fun report(context: Context, granted: Set<String>, sleepRead: Int, workoutsRead: Int, bodyRead: Int, queued: Int, error: String) {
        val status = JSONObject()
            .put("enabled", enabled(context))
            .put("state", state(context))
            .put("sleep", sleep in granted)
            .put("exercise", exercise in granted)
            .put("body", JSONArray(body.filter { it.permission in granted }.map { it.name }))
            .put("background", granted.isNotEmpty() && backgroundGranted(context, granted))
            .put("sleep_read", sleepRead)
            .put("workouts_read", workoutsRead)
            .put("body_read", bodyRead)
            .put("queued", queued)
            .put("error", error.take(300))
            .put("checked_at", Instant.now().toString())
        val probe = lastProbe
        for (key in probe.keys()) status.put(key, probe.get(key))
        runCatching { Focus.setHealthStatus(status.toString()) }
    }

    private fun probe(context: Context, c: HealthConnectClient, granted: Set<String>, now: Long): JSONObject {
        val range = TimeRangeFilter.between(Instant.ofEpochMilli(now - PROBE_MS), Instant.ofEpochMilli(now))
        val origins = sortedSetOf<String>()
        var stepRecords = -1
        var heartRecords = -1
        val failure = runCatching {
            runBlocking {
                if (steps in granted) {
                    val found = readAll(c, StepsRecord::class, range)
                    stepRecords = found.size
                    found.forEach { origins += it.metadata.dataOrigin.packageName }
                    noteBandWrites(context, found.asSequence().map { it.metadata })
                }
                if (heartRate in granted) {
                    val found = readAll(c, HeartRateRecord::class, range)
                    heartRecords = found.size
                    found.forEach { origins += it.metadata.dataOrigin.packageName }
                    noteBandWrites(context, found.asSequence().map { it.metadata })
                }
            }
        }.exceptionOrNull()
        return JSONObject()
            .put("steps_2d", stepRecords)
            .put("heart_rate_2d", heartRecords)
            .put("origins", JSONArray(origins.toList()))
            .put("band_app", bandVersion(context))
            .put("probe_error", failure?.let { "${it.javaClass.simpleName}: ${it.message ?: ""}".take(300) } ?: "")
            .put("probed_at", Instant.now().toString())
    }

    private fun bandVersion(context: Context): String = runCatching {
        context.packageManager.getPackageInfo(BandSync.bandPackage(context) ?: BAND_APP, 0).versionName ?: ""
    }.getOrDefault("")

    private suspend fun <T : Record> readAll(c: HealthConnectClient, type: KClass<T>, range: TimeRangeFilter): List<T> {
        val out = ArrayList<T>()
        var token: String? = null
        do {
            val page = c.readRecords(
                ReadRecordsRequest(recordType = type, timeRangeFilter = range, pageSize = PAGE, pageToken = token)
            )
            out += page.records
            token = page.pageToken
        } while (token != null)
        return out
    }

    private fun sleepLine(context: Context, r: SleepSessionRecord): Line {
        val json = base(context, "sleep", r.metadata, r.startTime, r.endTime, r.title)
        val stages = JSONArray()
        for (s in r.stages) {
            stages.put(
                JSONObject()
                    .put("start_ms", s.startTime.toEpochMilli())
                    .put("end_ms", s.endTime.toEpochMilli())
                    .put("stage", stageName(s.stage))
            )
        }
        json.put("stages", stages)
        return Line(r.metadata.id, r.metadata.lastModifiedTime.toEpochMilli(), json.toString())
    }

    private fun workoutLine(context: Context, r: ExerciseSessionRecord): Line {
        val json = base(context, "workout", r.metadata, r.startTime, r.endTime, r.title)
            .put("exercise", exerciseName(r.exerciseType))
        return Line(r.metadata.id, r.metadata.lastModifiedTime.toEpochMilli(), json.toString())
    }

    private fun bodyDays(granted: Set<String>) =
        if (HealthPermission.PERMISSION_READ_HEALTH_DATA_HISTORY in granted) BODY_HISTORY_DAYS else BODY_LOOKBACK_DAYS

    private fun bodyLine(context: Context, m: Measure<*>, f: Figure): Line {
        val json = JSONObject()
            .put("kind", "body")
            .put("id", f.metadata.id)
            .put("start_ms", f.time.toEpochMilli())
            .put("modified_ms", f.metadata.lastModifiedTime.toEpochMilli())
            .put("package", f.metadata.dataOrigin.packageName)
            .put("label", appLabel(context, f.metadata.dataOrigin.packageName))
            .put("measure", m.name)
            .put("value", Math.round(f.value * 100) / 100.0)
        return Line(f.metadata.id, f.metadata.lastModifiedTime.toEpochMilli(), json.toString())
    }

    private fun base(context: Context, kind: String, metadata: Metadata, start: Instant, end: Instant, title: String?): JSONObject {
        val pkg = metadata.dataOrigin.packageName
        return JSONObject()
            .put("kind", kind)
            .put("id", metadata.id)
            .put("start_ms", start.toEpochMilli())
            .put("end_ms", end.toEpochMilli())
            .put("modified_ms", metadata.lastModifiedTime.toEpochMilli())
            .put("package", pkg)
            .put("label", appLabel(context, pkg))
            .put("title", title ?: "")
    }

    private fun appLabel(context: Context, pkg: String): String = runCatching {
        val pm = context.packageManager
        pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
    }.getOrDefault("")

    private fun stageName(stage: Int) = when (stage) {
        SleepSessionRecord.STAGE_TYPE_AWAKE -> "awake"
        SleepSessionRecord.STAGE_TYPE_SLEEPING -> "sleeping"
        SleepSessionRecord.STAGE_TYPE_OUT_OF_BED -> "out_of_bed"
        SleepSessionRecord.STAGE_TYPE_LIGHT -> "light"
        SleepSessionRecord.STAGE_TYPE_DEEP -> "deep"
        SleepSessionRecord.STAGE_TYPE_REM -> "rem"
        SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED -> "awake_in_bed"
        else -> "unknown"
    }

    private fun exerciseName(type: Int) = when (type) {
        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING -> "strength_training"
        ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING -> "weightlifting"
        ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS -> "calisthenics"
        ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING -> "hiit"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING -> "running"
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL -> "treadmill"
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING -> "walking"
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING -> "hiking"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING -> "biking"
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY -> "stationary_bike"
        ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL -> "elliptical"
        ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE -> "rowing_machine"
        ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING -> "stair_climbing"
        ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE -> "stair_machine"
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL -> "swimming_pool"
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER -> "swimming_open_water"
        ExerciseSessionRecord.EXERCISE_TYPE_YOGA -> "yoga"
        ExerciseSessionRecord.EXERCISE_TYPE_PILATES -> "pilates"
        ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING -> "stretching"
        ExerciseSessionRecord.EXERCISE_TYPE_BOXING -> "boxing"
        ExerciseSessionRecord.EXERCISE_TYPE_MARTIAL_ARTS -> "martial_arts"
        ExerciseSessionRecord.EXERCISE_TYPE_DANCING -> "dancing"
        ExerciseSessionRecord.EXERCISE_TYPE_EXERCISE_CLASS -> "exercise_class"
        ExerciseSessionRecord.EXERCISE_TYPE_BOOT_CAMP -> "boot_camp"
        ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT -> "other"
        else -> "type_$type"
    }
}
