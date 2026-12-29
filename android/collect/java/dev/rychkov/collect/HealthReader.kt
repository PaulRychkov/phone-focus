package dev.rychkov.collect

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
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
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.Instant
import kotlin.math.roundToInt
import kotlin.reflect.KClass

object HealthReader {
    const val LOOKBACK_DAYS = 7
    private const val BODY_LOOKBACK_DAYS = 29L
    private const val BODY_HISTORY_DAYS = 365L
    private const val PAGE = 500
    private val AROUND_SESSION = Duration.ofHours(2)
    private const val MOSTLY_INSIDE = 0.5

    val sleep = HealthPermission.getReadPermission(SleepSessionRecord::class)
    val exercise = HealthPermission.getReadPermission(ExerciseSessionRecord::class)
    val steps = HealthPermission.getReadPermission(StepsRecord::class)
    val heartRate = HealthPermission.getReadPermission(HeartRateRecord::class)
    val totalCalories = HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class)
    val activeCalories = HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class)
    val background = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

    class Figure(val time: Instant, val value: Double, val metadata: Metadata)

    class Measure<T : Record>(
        val name: String,
        val title: String,
        val unit: String,
        private val type: KClass<T>,
        private val read: (T) -> Figure,
    ) {
        val permission = HealthPermission.getReadPermission(type)

        suspend fun found(c: HealthConnectClient, range: TimeRangeFilter): List<Figure> = readAll(c, type, range).map(read)
    }

    val body: List<Measure<out Record>> = listOf(
        Measure("weight", "вес", "кг", WeightRecord::class) { Figure(it.time, it.weight.inKilograms, it.metadata) },
        Measure("height", "рост", "см", HeightRecord::class) { Figure(it.time, it.height.inMeters * 100, it.metadata) },
        Measure("fat", "жир", "%", BodyFatRecord::class) { Figure(it.time, it.percentage.value, it.metadata) },
        Measure("lean", "сухая масса", "кг", LeanBodyMassRecord::class) { Figure(it.time, it.mass.inKilograms, it.metadata) },
        Measure("water", "вода", "кг", BodyWaterMassRecord::class) { Figure(it.time, it.mass.inKilograms, it.metadata) },
        Measure("bone", "кости", "кг", BoneMassRecord::class) { Figure(it.time, it.mass.inKilograms, it.metadata) },
        Measure("bmr", "основной обмен", "ккал", BasalMetabolicRateRecord::class) { Figure(it.time, it.basalMetabolicRate.inKilocaloriesPerDay, it.metadata) },
        Measure("resting_hr", "пульс покоя", "уд/мин", RestingHeartRateRecord::class) { Figure(it.time, it.beatsPerMinute.toDouble(), it.metadata) },
    )
    val bodyPermissions = body.map { it.permission }.toSet()

    class Line(val id: String, val json: String)

    class Found {
        var sleeps = emptyList<SleepSessionRecord>()
        var workouts = emptyList<ExerciseSessionRecord>()
        val figures = LinkedHashMap<Measure<*>, List<Figure>>()
        val problems = ArrayList<String>()
        val bodyRead get() = figures.values.sumOf { it.size }
        fun writers(): Sequence<Metadata> =
            sleeps.asSequence().map { it.metadata } + workouts.asSequence().map { it.metadata } + figures.values.asSequence().flatten().map { it.metadata }
    }

    fun readsAnything(granted: Set<String>) = sleep in granted || exercise in granted || bodyPermissions.any { it in granted }

    suspend fun read(c: HealthConnectClient, granted: Set<String>, now: Long, into: Found) {
        val until = Instant.ofEpochMilli(now)
        val range = TimeRangeFilter.between(until.minus(Duration.ofDays(LOOKBACK_DAYS.toLong())), until)
        if (sleep in granted) into.sleeps = readAll(c, SleepSessionRecord::class, range)
        if (exercise in granted) into.workouts = readAll(c, ExerciseSessionRecord::class, range)
        val bodyDays = if (HealthPermission.PERMISSION_READ_HEALTH_DATA_HISTORY in granted) BODY_HISTORY_DAYS else BODY_LOOKBACK_DAYS
        val bodyRange = TimeRangeFilter.between(until.minus(Duration.ofDays(bodyDays)), until)
        for (m in body) if (m.permission in granted) {
            runCatching { m.found(c, bodyRange) }
                .onSuccess { into.figures[m] = it }
                .onFailure { into.problems += "${m.name}: ${it.javaClass.simpleName}: ${it.message ?: ""}" }
        }
    }

    suspend fun lines(context: Context, c: HealthConnectClient, granted: Set<String>, found: Found): List<Line> {
        val workouts = found.workouts.map { workoutLine(context, it, measured(c, granted, it)) }
        return found.sleeps.map { sleepLine(context, it) } + workouts +
            found.figures.flatMap { (m, figures) -> figures.map { bodyLine(context, m, it) } }
    }

    suspend fun <T : Record> readAll(c: HealthConnectClient, type: KClass<T>, range: TimeRangeFilter): List<T> {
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

    private class Span(val pkg: String, val start: Instant, val end: Instant, val kcal: Double)

    private suspend fun measured(c: HealthConnectClient, granted: Set<String>, session: ExerciseSessionRecord): JSONObject {
        val out = JSONObject()
        val around = TimeRangeFilter.between(session.startTime.minus(AROUND_SESSION), session.endTime.plus(AROUND_SESSION))
        val writer = session.metadata.dataOrigin.packageName
        if (heartRate in granted) runCatching {
            val byWriter = readAll(c, HeartRateRecord::class, around).groupBy({ it.metadata.dataOrigin.packageName }) { record ->
                record.samples.filter { it.time >= session.startTime && it.time <= session.endTime }.map { it.beatsPerMinute }
            }.mapValues { (_, lists) -> lists.flatten() }.filterValues { it.isNotEmpty() }
            val beats = byWriter[writer] ?: byWriter.values.maxByOrNull { it.size }
            if (beats != null) {
                out.put("hr_avg", beats.average().roundToInt()).put("hr_min", beats.min()).put("hr_max", beats.max())
            }
        }
        if (totalCalories in granted) runCatching {
            val spans = readAll(c, TotalCaloriesBurnedRecord::class, around)
                .map { Span(it.metadata.dataOrigin.packageName, it.startTime, it.endTime, it.energy.inKilocalories) }
            burned(spans, session, writer)?.let { out.put("kcal", it) }
        }
        if (activeCalories in granted) runCatching {
            val spans = readAll(c, ActiveCaloriesBurnedRecord::class, around)
                .map { Span(it.metadata.dataOrigin.packageName, it.startTime, it.endTime, it.energy.inKilocalories) }
            burned(spans, session, writer)?.let { out.put("active_kcal", it) }
        }
        return out
    }

    private fun burned(spans: List<Span>, session: ExerciseSessionRecord, writer: String): Int? {
        val byWriter = spans.groupBy { it.pkg }.mapValues { (_, own) ->
            own.sumOf { span ->
                val length = Duration.between(span.start, span.end).toMillis()
                val inside = Duration.between(maxOf(span.start, session.startTime), minOf(span.end, session.endTime)).toMillis()
                val share = if (length > 0 && inside > 0) inside.toDouble() / length else 0.0
                if (share >= MOSTLY_INSIDE) span.kcal * share else 0.0
            }
        }.filterValues { it > 0 }
        return (byWriter[writer] ?: byWriter.values.maxOrNull())?.roundToInt()?.takeIf { it > 0 }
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
        return Line(r.metadata.id, json.toString())
    }

    private fun workoutLine(context: Context, r: ExerciseSessionRecord, measured: JSONObject): Line {
        val json = base(context, "workout", r.metadata, r.startTime, r.endTime, r.title)
            .put("exercise", exerciseName(r.exerciseType))
        for (key in measured.keys()) json.put(key, measured.get(key))
        return Line(r.metadata.id, json.toString())
    }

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
        return Line(f.metadata.id, json.toString())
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
