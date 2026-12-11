package dev.rychkov.phonefocus

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import focus.Focus
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import kotlin.concurrent.thread
import kotlin.reflect.KClass

object HealthSync {
    const val OPTION = "collect_health"
    private const val PROVIDER = "com.google.android.apps.healthdata"
    private const val SENT = "health_sent"
    private const val LOOKBACK_MS = 7L * 24 * 60 * 60 * 1000
    private const val PAGE = 500

    private val sleep = HealthPermission.getReadPermission(SleepSessionRecord::class)
    private val exercise = HealthPermission.getReadPermission(ExerciseSessionRecord::class)
    private val data = setOf(sleep, exercise)

    private class Line(val id: String, val version: Long, val json: String)

    fun state(context: Context): String = when (HealthConnectClient.getSdkStatus(context)) {
        HealthConnectClient.SDK_AVAILABLE -> "available"
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> "update"
        else -> "unavailable"
    }

    private fun available(context: Context) = state(context) == "available"

    private fun client(context: Context) = HealthConnectClient.getOrCreate(context)

    private fun backgroundSupported(context: Context): Boolean = runCatching {
        client(context).features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
            HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
    }.getOrDefault(false)

    fun wanted(context: Context): Set<String> =
        if (available(context) && backgroundSupported(context)) {
            data + HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND
        } else {
            data
        }

    fun granted(context: Context): Set<String> {
        if (!available(context)) return emptySet()
        return runCatching {
            runBlocking { client(context).permissionController.getGrantedPermissions() }
        }.getOrDefault(emptySet())
    }

    fun dataGranted(granted: Set<String>) = granted.containsAll(data)

    fun backgroundGranted(context: Context, granted: Set<String>) =
        !backgroundSupported(context) || HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND in granted

    fun permissionIntent(context: Context): Intent =
        PermissionController.createRequestPermissionResultContract().createIntent(context, wanted(context))

    fun installIntent(): Intent =
        Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$PROVIDER&url=healthconnect%3A%2F%2Fonboarding"))

    fun enabled(context: Context) =
        context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE).getBoolean(OPTION, true)

    fun collectAsync(context: Context) {
        val app = context.applicationContext
        thread { runCatching { collect(app, System.currentTimeMillis()) } }
    }

    @Synchronized
    fun collect(context: Context, now: Long): Int {
        if (!enabled(context) || !available(context)) return 0
        val granted = granted(context)
        if (sleep !in granted && exercise !in granted) return 0
        val c = client(context)
        val range = TimeRangeFilter.between(Instant.ofEpochMilli(now - LOOKBACK_MS), Instant.ofEpochMilli(now))
        val lines = ArrayList<Line>()
        runBlocking {
            if (sleep in granted) {
                readAll(c, SleepSessionRecord::class, range).forEach { lines += sleepLine(context, it) }
            }
            if (exercise in granted) {
                readAll(c, ExerciseSessionRecord::class, range).forEach { lines += workoutLine(context, it) }
            }
        }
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
            }
        }
        prefs.edit().putString(SENT, keep.toString()).apply()
        return queued
    }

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
