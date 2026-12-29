package dev.rychkov.phonefocus

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.Metadata
import dev.rychkov.collect.HealthReader
import dev.rychkov.collect.SentRecords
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

object HealthSync {
    const val OPTION = "collect_health"
    private const val PROVIDER = "com.google.android.apps.healthdata"
    private const val SENT = "health_sent"
    private const val SEEN = "health_seen"
    private const val MANAGE_PERMISSIONS = "android.health.connect.action.MANAGE_HEALTH_PERMISSIONS"
    private const val PROBE_MS = 2L * 24 * 60 * 60 * 1000
    const val BAND_APP = "com.xiaomi.wearable"
    private const val BAND_WRITTEN = "band_written_ms"
    private const val BAND_STALE_MS = 12L * 60 * 60 * 1000

    private val sleep = HealthReader.sleep
    private val exercise = HealthReader.exercise
    private val steps = HealthReader.steps
    private val heartRate = HealthReader.heartRate
    private val data = setOf(sleep, exercise, steps, heartRate)
    private val calories = setOf(HealthReader.totalCalories, HealthReader.activeCalories)
    private val body = HealthReader.body
    private val bodyPermissions = HealthReader.bodyPermissions

    @Volatile
    private var lastProbe = JSONObject()

    @Volatile
    private var lastProbeMs = 0L
    private const val PROBE_EVERY_MS = 6L * 60 * 60 * 1000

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
        val out = (data + calories + bodyPermissions).toMutableSet()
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
            perm("health_heart", "Health Connect: пульс", heartRate, false, "у тренировок не будет пульса"),
            caloriesPermission(granted),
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

    private fun caloriesPermission(granted: Set<String>): Checks.Check {
        val ok = granted.containsAll(calories)
        return Checks.Check(
            "health_calories", "Health Connect: калории тренировок", if (ok) Checks.OK else Checks.WARN,
            if (ok) "разрешено" else "нет разрешения: у тренировок не будет калорий",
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
            "за ${HealthReader.LOOKBACK_DAYS} дней ни одной записи: $cause. Проверь, что сон есть в самом Mi Fitness, а в Health Connect у Mi Fitness разрешена запись сна",
            "Открыть", false,
        )
    }

    private fun workoutData(seen: JSONObject): Checks.Check =
        if (seen.optInt("workouts") > 0) {
            Checks.Check("health_workout_data", "Тренировки с браслета", Checks.OK, "последняя: ${span(seen, "workout")}", "", false)
        } else {
            Checks.Check("health_workout_data", "Тренировки с браслета", Checks.WARN, "за ${HealthReader.LOOKBACK_DAYS} дней ни одной записи", "Открыть", false)
        }

    private fun span(seen: JSONObject, kind: String): String {
        val locale = Locale.getDefault()
        val start = SimpleDateFormat("dd.MM HH:mm", locale).format(Date(seen.optLong("${kind}_start")))
        return start + "–" + SimpleDateFormat("HH:mm", locale).format(Date(seen.optLong("${kind}_end")))
    }

    private fun seen(context: Context): JSONObject? =
        context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE).getString(SEEN, null)
            ?.let { raw -> runCatching { JSONObject(raw) }.getOrNull() }

    private fun latest(figures: Map<HealthReader.Measure<*>, List<HealthReader.Figure>>): String =
        figures.mapNotNull { (m, found) -> found.maxByOrNull { it.time }?.let { m to it } }.joinToString(", ") { (m, f) ->
            val value = String.format(Locale.getDefault(), "%.1f", f.value).removeSuffix(",0").removeSuffix(".0")
            "${m.title} $value ${m.unit} (${SimpleDateFormat("dd.MM", Locale.getDefault()).format(Date(f.time.toEpochMilli()))})"
        }

    private fun remember(context: Context, found: HealthReader.Found) {
        val seen = JSONObject().put("sleeps", found.sleeps.size).put("workouts", found.workouts.size).put("body", latest(found.figures))
        found.sleeps.maxByOrNull { it.endTime }?.let {
            seen.put("sleep_start", it.startTime.toEpochMilli()).put("sleep_end", it.endTime.toEpochMilli())
        }
        found.workouts.maxByOrNull { it.endTime }?.let {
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
        if (!HealthReader.readsAnything(granted)) {
            report(context, granted, 0, 0, 0, 0, "")
            return 0
        }
        val c = client(context)
        val found = HealthReader.Found()
        var lines = emptyList<HealthReader.Line>()
        val failure = runCatching {
            runBlocking {
                HealthReader.read(c, granted, now, found)
                lines = HealthReader.lines(context, c, granted, found)
            }
        }.exceptionOrNull()
        if (failure == null) {
            remember(context, found)
            noteBandWrites(context, found.writers())
        }
        if (withProbe || now - lastProbeMs > PROBE_EVERY_MS || bandStale(context, now)) {
            lastProbe = probe(context, c, granted, now)
            lastProbeMs = now
        }
        val prefs = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)
        val passed = SentRecords.passNew(prefs, SENT, lines) { Focus.recordHealth(it) }
        val error = failure?.let { "${it.javaClass.simpleName}: ${it.message ?: ""}" }
            ?: if (passed.rejected > 0) "rejected ${passed.rejected} records" else found.problems.joinToString("; ")
        val queued = passed.queued
        report(context, granted, found.sleeps.size, found.workouts.size, found.bodyRead, queued, error)
        val read = "Health Connect: прочитано снов ${found.sleeps.size}, тренировок ${found.workouts.size}, показателей тела ${found.bodyRead}, новых $queued"
        when {
            error.isNotEmpty() -> Focus.log("error", "health", "$read; ошибка: $error")
            queued > 0 -> Focus.log("info", "health", read)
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
                    val found = HealthReader.readAll(c, StepsRecord::class, range)
                    stepRecords = found.size
                    found.forEach { origins += it.metadata.dataOrigin.packageName }
                    noteBandWrites(context, found.asSequence().map { it.metadata })
                }
                if (heartRate in granted) {
                    val found = HealthReader.readAll(c, HeartRateRecord::class, range)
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
}
