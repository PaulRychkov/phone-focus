package dev.rychkov.phonefocus

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.widget.FrameLayout
import focus.Focus
import org.json.JSONObject
import kotlin.concurrent.thread

class MainActivity : Activity() {

    private lateinit var web: WebView

    companion object {
        private const val REQUEST_HEALTH = 2
        private const val SHARE_LIMIT = 200_000
        private const val ASKED_NOTIFICATIONS = "asked_notifications"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SamplerService.configure(applicationContext)
        if (prefs().getBoolean("enabled", false)) {
            Watchdog.ensure(applicationContext)
            if (!SamplerService.running) SamplerService.start(applicationContext)
        }

        val html = assets.open("index.html").bufferedReader().use { it.readText() }
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.textZoom = 100
            webChromeClient = WebChromeClient()
            addJavascriptInterface(Bridge(), "Bridge")
            loadDataWithBaseURL("file:///android_asset/", html, "text/html", "utf-8", null)
        }
        val root = FrameLayout(this).apply { fitsSystemWindows = true }
        root.addView(
            web,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )
        setContentView(root)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
        }
    }

    override fun onResume() {
        super.onResume()
        HealthSync.collectAsync(applicationContext)
        val app = applicationContext
        thread {
            runCatching { Checks.noteChanges(app, Checks.all(app)) }
            runOnUiThread { refreshPage() }
        }
        refreshPage()
    }

    @Deprecated("Activity result of the Health Connect permission screen")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_HEALTH) {
            if (!HealthSync.complete(this)) openFirst(HealthSync.settingsIntents(this))
            HealthSync.collectAsync(applicationContext)
            refreshPage()
        }
    }

    private fun refreshPage() {
        if (this::web.isInitialized) {
            web.evaluateJavascript("window.refresh && window.refresh()", null)
        }
    }

    private fun prefs() = getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    private fun open(intent: Intent) {
        runCatching { startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    private fun openFirst(intents: List<Intent>) {
        for (intent in intents) {
            if (runCatching { startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) return
        }
    }

    private fun requestHealth() {
        runOnUiThread {
            if (HealthSync.state(this) == "available") {
                val settings = HealthSync.settingsIntents(this)
                if (HealthSync.dataGranted(HealthSync.granted(this))) {
                    openFirst(settings)
                } else {
                    runCatching {
                        @Suppress("DEPRECATION")
                        startActivityForResult(HealthSync.permissionIntent(this), REQUEST_HEALTH)
                    }.onFailure { openFirst(settings) }
                }
            } else {
                open(HealthSync.installIntent())
            }
        }
    }

    private inner class Bridge {

        @JavascriptInterface
        fun status(): String {
            val power = getSystemService(Context.POWER_SERVICE) as PowerManager
            val saved = prefs()
            val version = runCatching {
                packageManager.getPackageInfo(packageName, 0).versionName
            }.getOrNull() ?: "?"
            val healthGranted = HealthSync.granted(this@MainActivity)
            return JSONObject()
                .put("version", version)
                .put("usageAccess", SamplerService.hasAccess(this@MainActivity))
                .put("batteryFree", power.isIgnoringBatteryOptimizations(packageName))
                .put("enabled", saved.getBoolean("enabled", false))
                .put("url", saved.getString("url", ""))
                .put("token", saved.getString("token", ""))
                .put("chat", saved.getString("chat", ""))
                .put("notificationAccess", MediaWatcher.granted(this@MainActivity))
                .put("collectEvents", saved.getBoolean(SamplerService.OPT_EVENTS, true))
                .put("collectMedia", saved.getBoolean(SamplerService.OPT_MEDIA, true))
                .put("collectHealth", saved.getBoolean(HealthSync.OPTION, true))
                .put("healthState", HealthSync.state(this@MainActivity))
                .put("healthGranted", HealthSync.dataGranted(healthGranted))
                .put("healthBackground", HealthSync.backgroundGranted(this@MainActivity, healthGranted))
                .put("eventsCursor", runCatching { Focus.activityCursor() }.getOrDefault(0L))
                .put("summary", Focus.summary())
                .put("pending", Focus.pending())
                .toString()
        }

        @JavascriptInterface
        fun snapshot(): String = Focus.lastSnapshot()

        /** Every permission and access the app needs, with its live state. */
        @JavascriptInterface
        fun checks(): String = Checks.json(Checks.all(this@MainActivity)).toString()

        @JavascriptInterface
        fun delivery(): String = Focus.deliveryStatus()

        @JavascriptInterface
        fun log(limit: Int, minLevel: String): String =
            runCatching { Focus.logTail(limit.toLong(), minLevel) }.getOrDefault("[]")

        @JavascriptInterface
        fun shareLog() {
            val text = Focus.logText()
            val body = if (text.length > SHARE_LIMIT) "…\n" + text.takeLast(SHARE_LIMIT) else text
            val send = Intent(Intent.ACTION_SEND)
                .setType("text/plain")
                .putExtra(Intent.EXTRA_SUBJECT, "Журнал Фокуса")
                .putExtra(Intent.EXTRA_TEXT, if (body.isEmpty()) "журнал пуст" else body)
            runOnUiThread { open(Intent.createChooser(send, "Журнал работы")) }
        }

        @JavascriptInterface
        fun openCheck(id: String) {
            val app = applicationContext
            when (id) {
                "service" -> {
                    if (prefs().getBoolean("enabled", false)) {
                        Focus.log("info", "service", "перезапуск сбора с экрана приложения")
                        SamplerService.stop(app)
                        prefs().edit().putBoolean("enabled", true).apply()
                    } else {
                        prefs().edit().putBoolean("enabled", true).apply()
                        Focus.log("info", "service", "сбор включён с экрана приложения")
                    }
                    SamplerService.configure(app)
                    SamplerService.scheduleNext(app)
                    SamplerService.start(app)
                }
                "server" -> SamplerService.cycleAsync(app, "manual")
                "health", "health_sleep", "health_exercise", "health_steps", "health_heart", "health_background" -> requestHealth()
                "health_sleep_data" -> runOnUiThread { open(HealthSync.homeIntent()) }
                "health_data", "health_workout_data" -> runOnUiThread {
                    val band = packageManager.getLaunchIntentForPackage("com.xiaomi.wearable")
                    if (band != null) open(band) else openFirst(HealthSync.settingsIntents(this@MainActivity))
                }
                "notifications" -> runOnUiThread {
                    val ask = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                        checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                        !prefs().getBoolean(ASKED_NOTIFICATIONS, false)
                    if (ask) {
                        prefs().edit().putBoolean(ASKED_NOTIFICATIONS, true).apply()
                        requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
                    } else {
                        openFirst(Checks.intents(this@MainActivity, id))
                    }
                }
                else -> runOnUiThread { openFirst(Checks.intents(this@MainActivity, id)) }
            }
        }

        @JavascriptInterface
        fun sampleNow() {
            SamplerService.configure(applicationContext)
            SamplerService.cycleAsync(applicationContext, "manual")
        }

        @JavascriptInterface
        fun save(url: String, token: String, chat: String) {
            prefs().edit()
                .putString("url", url.trim())
                .putString("token", token.trim())
                .putString("chat", chat.trim())
                .putBoolean("enabled", true)
                .apply()
            SamplerService.configure(applicationContext)
            SamplerService.scheduleNext(applicationContext)
            SamplerService.start(applicationContext)
        }

        @JavascriptInterface
        fun stop() {
            prefs().edit().putBoolean("enabled", false).apply()
            Focus.log("info", "service", "сбор выключен с экрана приложения")
            SamplerService.stop(applicationContext)
            val app = applicationContext
            thread {
                runCatching {
                    Focus.heartbeat(
                        SamplerService.heartbeatJson(app, "stopped", Checks.all(app), System.currentTimeMillis()).toString(),
                        System.currentTimeMillis(),
                    )
                }
            }
        }

        @JavascriptInterface
        fun setOption(name: String, value: Boolean) {
            val key = when (name) {
                "events" -> SamplerService.OPT_EVENTS
                "media" -> SamplerService.OPT_MEDIA
                "health" -> HealthSync.OPTION
                else -> return
            }
            prefs().edit().putBoolean(key, value).apply()
        }

        @JavascriptInterface
        fun requestHealth() = this@MainActivity.requestHealth()

        @JavascriptInterface
        fun openUsageAccess() = open(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))

        @JavascriptInterface
        fun openNotificationAccess() = open(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))

        @JavascriptInterface
        fun openAppDetails() = open(
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).setData(Uri.parse("package:$packageName"))
        )

        @JavascriptInterface
        fun openBattery() = open(
            Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS)
                .setData(Uri.parse("package:$packageName"))
        )
    }
}
