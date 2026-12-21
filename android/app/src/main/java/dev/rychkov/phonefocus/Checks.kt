package dev.rychkov.phonefocus

import android.Manifest
import android.app.ActivityManager
import android.app.AlarmManager
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import focus.Focus
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object Checks {
    const val OK = "ok"
    const val MISSING = "missing"
    const val WARN = "warn"
    const val UNKNOWN = "unknown"

    private const val STATES = "check_states"
    private const val SILENT_AFTER_MS = 25L * 60 * 1000

    private val runtimeIds = setOf("service", "server")

    class Check(
        val id: String,
        val title: String,
        val state: String,
        val detail: String,
        val action: String,
        val required: Boolean,
    ) {
        fun json(): JSONObject = JSONObject()
            .put("id", id)
            .put("title", title)
            .put("state", state)
            .put("detail", detail)
            .put("action", action)
            .put("required", required)
    }

    fun all(context: Context): List<Check> {
        val prefs = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)
        val out = ArrayList<Check>()
        out += usage(context)
        out += notifications(context)
        if (prefs.getBoolean(SamplerService.OPT_MEDIA, true)) out += listener(context)
        if (HealthSync.enabled(context)) out += HealthSync.checks(context)
        out += battery(context)
        out += backgroundRestriction(context)
        out += dataSaver(context)
        out += exactAlarms(context)
        out += unusedApp(context)
        out += autostart(context)
        if (colorOs()) out += nightOptimization(context)
        out += service(context)
        out += server()
        return out
    }

    fun json(list: List<Check>): JSONArray = JSONArray().apply { list.forEach { put(it.json()) } }

    private fun usage(context: Context): Check {
        val ok = SamplerService.hasAccess(context)
        return Check(
            "usage", "Доступ к истории использования", if (ok) OK else MISSING,
            if (ok) "выдан" else "без него нет экрана, разблокировок и приложений", "Выдать", true,
        )
    }

    private fun notifications(context: Context): Check {
        val manager = context.getSystemService(NotificationManager::class.java)
        val granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        val ok = granted && manager.areNotificationsEnabled()
        return Check(
            "notifications", "Показ уведомлений", if (ok) OK else WARN,
            if (ok) "включён" else "значок фонового сбора не виден, систему проще убедить выгрузить сбор",
            "Включить", false,
        )
    }

    private fun listener(context: Context): Check {
        val ok = MediaWatcher.granted(context)
        return Check(
            "listener", "Доступ к уведомлениям", if (ok) OK else MISSING,
            if (ok) "выдан: видно, что играет, и сбор просыпается от уведомлений"
            else "не видно, что играет; если Android пишет «Ограниченная настройка» — сведения о приложении → ⋮ → «Разрешить ограниченные настройки»",
            "Выдать", true,
        )
    }

    private fun battery(context: Context): Check {
        val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val ok = power.isIgnoringBatteryOptimizations(context.packageName)
        return Check(
            "battery", "Без оптимизации батареи", if (ok) OK else MISSING,
            if (ok) "приложение не оптимизируется" else "система будет усыплять и выгружать сбор",
            "Отключить", true,
        )
    }

    private fun backgroundRestriction(context: Context): Check {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            return Check("background", "Работа в фоне", OK, "не ограничивается на этой версии Android", "", true)
        }
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val restricted = am.isBackgroundRestricted
        return Check(
            "background", "Работа в фоне", if (restricted) MISSING else OK,
            if (restricted) "батарея приложения в режиме «Ограничено» — фон запрещён" else "не ограничена",
            "Открыть", true,
        )
    }

    private fun dataSaver(context: Context): Check {
        val cm = context.getSystemService(ConnectivityManager::class.java)
        val restricted = cm.restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED
        return Check(
            "data", "Передача данных в фоне", if (restricted) MISSING else OK,
            if (restricted) "включена экономия трафика: в фоне ничего не уходит в бот" else "разрешена",
            "Разрешить", true,
        )
    }

    private fun exactAlarms(context: Context): Check {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return Check("alarms", "Точные будильники", OK, "разрешены", "", false)
        }
        val ok = (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms()
        return Check(
            "alarms", "Точные будильники", if (ok) OK else WARN,
            if (ok) "замер раз в 10 минут по точному будильнику" else "замеры будут сдвигаться, ночью — реже",
            "Разрешить", false,
        )
    }

    private fun unusedApp(context: Context): Check {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            return Check("unused", "Не отзывать разрешения", OK, "на этой версии Android не отзываются", "", false)
        }
        val exempt = runCatching { context.packageManager.isAutoRevokeWhitelisted }.getOrDefault(false)
        return Check(
            "unused", "Не отзывать разрешения", if (exempt) OK else WARN,
            if (exempt) "система не заберёт разрешения у неоткрываемого приложения"
            else "если долго не открывать приложение, Android сам заберёт разрешения и остановит его",
            "Отключить", false,
        )
    }

    private fun autostart(context: Context): Check {
        val stopped = Exits.forceStoppedAt(context)
        val frozen = Exits.frozenAt(context)
        val survived = Exits.survivedAt(context)
        val passed = SelfStart.passedAt(context)
        val failed = SelfStart.failedAt(context)
        val good = maxOf(survived, passed)
        val bad = maxOf(stopped, frozen, failed)
        val (state, detail) = when {
            good > bad && good == passed -> OK to "работает: проверено ${time(passed)} — Focus закрылся и сам запустился снова"
            good > bad -> OK to "работает: ${time(survived)} телефон остановил Focus, и он сам продолжил сбор"
            bad > 0L && bad == failed -> MISSING to "не работает: проверка ${time(SelfStart.testedAt(context))} — Focus закрылся и сам не запустился. Включи «Автозапуск» в настройках приложения и проверь снова"
            bad > 0L && bad == frozen -> MISSING to "не работает: с ${time(frozen)} до ${time(Exits.frozenUntil(context))} телефон не давал Focus работать в фоне, сбор стоял. Включи «Автозапуск» и «Разрешить фоновую активность» и нажми «Проверить»"
            bad > 0L -> MISSING to "не работает: ${time(stopped)} телефон остановил Focus и не давал ему запуститься, пока его не открыли. Включи «Автозапуск» и нажми «Проверить»"
            else -> UNKNOWN to "не проверен: Android не сообщает эту настройку. Включи «Автозапуск» и нажми «Проверить» — Focus закроется и должен сам запуститься через полминуты"
        }
        return Check("autostart", "Автозапуск", state, detail, "Открыть", true)
    }

    private fun colorOs(): Boolean =
        listOf("oneplus", "oppo", "realme").any { it == (Build.MANUFACTURER ?: "").lowercase(Locale.ROOT) }

    private fun nightOptimization(context: Context): Check {
        val passed = Night.passedAt(context)
        val failed = Night.failedAt(context)
        val (state, detail) = when {
            passed > failed -> OK to "работает: ночь до ${time(passed)} прошла без остановок сбора"
            failed > 0L -> MISSING to "не работает: ночью ${time(failed)} телефон остановил сбор. Выключи «Оптимизация в режиме сна» в дополнительных настройках батареи"
            else -> UNKNOWN to "не проверена: Android не сообщает эту настройку, Focus проверит её сам этой ночью"
        }
        return Check("night", "Ночная оптимизация батареи", state, detail, "Открыть", true)
    }

    private fun service(context: Context): Check {
        val prefs = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)
        val on = Lifecycle.on(context)
        val last = prefs.getLong(SamplerService.LAST_CYCLE, 0L)
        val ago = System.currentTimeMillis() - last
        val (state, detail) = when {
            !on -> MISSING to "сбор выключен"
            last == 0L -> MISSING to "замеров ещё не было"
            ago > SILENT_AFTER_MS -> MISSING to "последний замер ${time(last)} — фоновый сбор остановлен системой"
            else -> OK to "последний замер ${time(last)} (${prefs.getString(SamplerService.LAST_TRIGGER, "") ?: ""})" +
                if (SamplerService.running) "" else ", служба не запущена"
        }
        return Check("service", "Фоновый сбор", state, detail, if (on) "Перезапустить" else "Включить", true)
    }

    private fun server(): Check {
        val status = runCatching { JSONObject(Focus.deliveryStatus()) }.getOrDefault(JSONObject())
        val configured = status.optBoolean("configured", false)
        val beat = status.optLong("last_heartbeat_at", 0L)
        val error = status.optString("last_error", "")
        val beatError = status.optString("last_heartbeat_error", "")
        val pending = status.optInt("pending", 0)
        val (state, detail) = when {
            !configured -> MISSING to "не заданы адрес бота или chat_id — данные копятся на телефоне"
            error.isNotEmpty() -> MISSING to "ошибка отправки: $error; в очереди $pending"
            beatError.isNotEmpty() -> WARN to "сигнал не доходит: $beatError"
            beat == 0L -> WARN to "бот ещё не получал сигнала от приложения"
            else -> OK to "бот на связи, последний сигнал ${time(beat)}; в очереди $pending"
        }
        return Check("server", "Связь с ботом", state, detail, "Проверить", true)
    }

    private fun time(ms: Long): String =
        SimpleDateFormat("dd.MM HH:mm", Locale.getDefault()).format(Date(ms))

    fun noteChanges(context: Context, list: List<Check>): List<String> {
        val prefs = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(STATES, null)
        val previous = runCatching { JSONObject(raw ?: "{}") }.getOrDefault(JSONObject())
        val now = JSONObject()
        val lost = ArrayList<String>()
        for (c in list) {
            if (c.id in runtimeIds) continue
            now.put(c.id, c.state)
            val before = previous.optString(c.id, "")
            if (raw == null || before == c.state) continue
            when {
                c.state == OK -> Focus.log("info", "perm", "выдано: ${c.title}")
                before == OK && c.state != UNKNOWN -> {
                    Focus.log(if (c.required) "error" else "warn", "perm", "пропало: ${c.title} — ${c.detail}")
                    if (c.required) lost += c.title
                }
                before.isEmpty() && c.state != OK && c.state != UNKNOWN ->
                    Focus.log("warn", "perm", "нет: ${c.title} — ${c.detail}")
            }
        }
        if (raw == null) {
            val missing = list.filter { it.id !in runtimeIds && (it.state == MISSING || it.state == WARN) }
            Focus.log(
                if (missing.any { it.required }) "warn" else "info", "perm",
                if (missing.isEmpty()) "все разрешения выданы"
                else "не выдано: " + missing.joinToString(", ") { it.title },
            )
        }
        prefs.edit().putString(STATES, now.toString()).apply()
        return lost
    }

    fun intents(context: Context, id: String): List<Intent> {
        val pkg = context.packageName
        val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).setData(Uri.parse("package:$pkg"))
        return when (id) {
            "usage" -> listOf(
                Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).setData(Uri.parse("package:$pkg")),
                Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS),
            )
            "notifications" -> listOf(
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, pkg),
                details,
            )
            "listener" -> buildList {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    add(
                        Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(
                            Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                            ComponentName(context, MediaWatcher::class.java).flattenToString(),
                        )
                    )
                }
                add(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
            }
            "battery" -> listOf(
                Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).setData(Uri.parse("package:$pkg")),
                Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
            )
            "background" -> appBatteryPages(pkg) + batteryPages(context) + listOf(details)
            "data" -> listOf(
                Intent(Settings.ACTION_IGNORE_BACKGROUND_DATA_RESTRICTIONS_SETTINGS).setData(Uri.parse("package:$pkg")),
                details,
            )
            "alarms" -> buildList {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    add(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).setData(Uri.parse("package:$pkg")))
                }
                add(details)
            }
            "unused" -> buildList {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    add(Intent(Intent.ACTION_AUTO_REVOKE_PERMISSIONS).setData(Uri.parse("package:$pkg")))
                }
                add(details)
            }
            "autostart" -> startupLists(context) + autostartIntents() + listOf(details)
            "night" -> listOf(Intent(Intent.ACTION_POWER_USAGE_SUMMARY), details)
            else -> listOf(details)
        }
    }

    private fun batteryPages(context: Context): List<Intent> = listOf(
        "com.oplus.battery" to "com.oplus.powermanager.fuelgaue.PowerControlActivity",
        "com.coloros.oppoguardelf" to "com.coloros.powermanager.fuelgaue.PowerControlActivity",
    ).map { (pkg, cls) ->
        Intent().setComponent(ComponentName(pkg, cls))
            .putExtra("title", context.getString(R.string.app_name))
            .putExtra("pkgName", context.packageName)
    }

    private fun appBatteryPages(pkg: String): List<Intent> = listOf(
        "android.settings.VIEW_ADVANCED_POWER_USAGE_DETAIL" to "com.android.settings.fuelgauge.AdvancedPowerUsageDetailActivity",
        "android.settings.APP_BATTERY_SETTINGS" to "com.android.settings.Settings\$AppBatteryUsageActivity",
    ).map { (action, cls) ->
        Intent(action).setComponent(ComponentName("com.android.settings", cls)).setData(Uri.parse("package:$pkg"))
    }

    private fun startupLists(context: Context): List<Intent> {
        val pages = runCatching { SettingsPages.listed(context) }.getOrNull() ?: return emptyList()
        return (0 until pages.length()).map { pages.getString(it) }
            .filter { page -> startupListWords.any { page.lowercase().contains(it) } }
            .mapNotNull { ComponentName.unflattenFromString(it) }
            .map { Intent().setComponent(it) }
    }

    private val startupListWords = listOf("startupapplist", "chainlaunchapplist", "autostartmanagement", "bgstartupmanager")

    private fun autostartIntents(): List<Intent> = listOf(
        "com.coloros.safecenter" to "com.coloros.safecenter.permission.startup.StartupAppListActivity",
        "com.coloros.safecenter" to "com.coloros.safecenter.startupapp.StartupAppListActivity",
        "com.oplus.safecenter" to "com.oplus.safecenter.permission.startup.StartupAppListActivity",
        "com.oppo.safe" to "com.oppo.safe.permission.startup.StartupAppListActivity",
        "com.oneplus.security" to "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity",
        "com.miui.securitycenter" to "com.miui.permcenter.autostart.AutoStartManagementActivity",
        "com.huawei.systemmanager" to "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity",
        "com.vivo.permissionmanager" to "com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
    ).map { (pkg, cls) -> Intent().setComponent(ComponentName(pkg, cls)) }
}
