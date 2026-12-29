package dev.rychkov.phonefocus

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.os.SystemClock
import android.os.Process
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import android.window.OnBackInvokedDispatcher
import focus.Focus
import org.json.JSONObject
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.concurrent.thread

class MainActivity : Activity() {

    private lateinit var root: FrameLayout
    private var web: WebView? = null
    private var visible = false
    private var healthBefore = 0
    private val answers: ExecutorService = Executors.newSingleThreadExecutor()

    companion object {
        private const val REQUEST_HEALTH = 2
        private const val SHARE_LIMIT = 200_000
        private const val ASKED_NOTIFICATIONS = "asked_notifications"
        private const val MIN_TEXT_ZOOM = 85
        private const val MAX_TEXT_ZOOM = 200
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this).apply { fitsSystemWindows = true }
        setContentView(root)
        showPage()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 1)
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { goBack() }
        }
    }

    override fun onStart() {
        super.onStart()
        visible = true
        if (web == null) showPage()
        SamplerService.onCycleEnd = { runOnUiThread { web?.evaluateJavascript("window.cycleDone && window.cycleDone()", null) } }
        SamplerService.onDelivered = { runOnUiThread { refreshPage() } }
        val app = applicationContext
        thread {
            Exits.opened(app)
            Lifecycle.turnOn(app)
        }
    }

    override fun onStop() {
        visible = false
        SamplerService.onCycleEnd = null
        SamplerService.onDelivered = null
        super.onStop()
    }

    override fun onDestroy() {
        answers.shutdownNow()
        web?.destroy()
        web = null
        super.onDestroy()
    }

    private fun showPage() {
        val html = assets.open("index.html").bufferedReader().use { it.readText() }
        val page = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.textZoom = systemTextZoom()
            setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true)
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    pageLost(view, detail.didCrash())
                    return true
                }
            }
            addJavascriptInterface(Bridge(), "Bridge")
            loadDataWithBaseURL("file:///android_asset/", html, "text/html", "utf-8", null)
        }
        root.removeAllViews()
        root.addView(
            page,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )
        web = page
    }

    private fun pageLost(page: WebView, crashed: Boolean) {
        Focus.log("warn", "window", if (crashed) "страница сломалась, открываю заново" else "система выгрузила страницу, сбор идёт дальше")
        root.removeView(page)
        page.destroy()
        if (web === page) web = null
        if (visible && web == null) showPage()
    }

    @Deprecated("Android до 13 сообщает о кнопке «Назад» только так")
    override fun onBackPressed() = goBack()

    private fun systemTextZoom(): Int =
        (resources.configuration.fontScale * 100).toInt().coerceIn(MIN_TEXT_ZOOM, MAX_TEXT_ZOOM)

    private fun goBack() {
        val page = web
        if (page == null) {
            moveTaskToBack(true)
            return
        }
        page.evaluateJavascript("window.handleBack ? window.handleBack() : false") { consumed ->
            if (consumed != "true") moveTaskToBack(true)
        }
    }

    override fun onResume() {
        super.onResume()
        HealthSync.collectAsync(applicationContext)
        val app = applicationContext
        thread {
            runCatching { Checks.noteChanges(app, Checks.all(app)) }
            Diagnostics.note(app)
            FocusWidget.refresh(app)
            runOnUiThread { refreshPage() }
        }
        refreshPage()
    }

    @Deprecated("Activity result of the Health Connect permission screen")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQUEST_HEALTH) healthAnswered()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_HEALTH) healthAnswered()
    }

    private fun healthAnswered() {
        val nothingNew = HealthSync.granted(this).size == healthBefore && !HealthSync.everythingAsked(this)
        if (nothingNew || !HealthSync.complete(this)) openFirst(HealthSync.settingsIntents(this))
        HealthSync.collectAsync(applicationContext)
        refreshPage()
    }

    private fun refreshPage() {
        web?.evaluateJavascript("window.refresh && window.refresh()", null)
    }

    private fun prefs() = getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    private fun open(intent: Intent) {
        runCatching { startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    private fun openFirst(intents: List<Intent>, id: String = "") {
        for (intent in intents) {
            if (runCatching { startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }.isSuccess) {
                runCatching { SettingsPages.noteOpened(this, id, intent) }
                return
            }
        }
    }

    private fun requestHealth() {
        runOnUiThread {
            if (HealthSync.state(this) == "available") {
                val settings = HealthSync.settingsIntents(this)
                if (HealthSync.everythingAsked(this)) {
                    openFirst(settings)
                } else {
                    healthBefore = HealthSync.granted(this).size
                    runCatching { askHealth() }.onFailure { openFirst(settings) }
                }
            } else {
                open(HealthSync.installIntent())
            }
        }
    }

    private fun askHealth() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            requestPermissions(HealthSync.missing(this).toTypedArray(), REQUEST_HEALTH)
        } else {
            @Suppress("DEPRECATION")
            startActivityForResult(HealthSync.permissionIntent(this), REQUEST_HEALTH)
        }
    }

    private fun answer(id: Int, raw: String) {
        runOnUiThread { web?.evaluateJavascript("window.bridgeAnswer && window.bridgeAnswer($id, ${JSONObject.quote(raw)})", null) }
    }

    private inner class Bridge {

        @JavascriptInterface
        fun ask(id: Int, what: String, limit: Int, minLevel: String) {
            runCatching {
                answers.execute {
                    val raw = runCatching {
                        when (what) {
                            "status" -> status()
                            "snapshot" -> Focus.lastSnapshot()
                            "checks" -> Checks.json(Checks.all(this@MainActivity)).toString()
                            "delivery" -> Focus.deliveryStatus()
                            "log" -> Focus.logTail(limit.toLong(), minLevel)
                            else -> ""
                        }
                    }.getOrElse {
                        Focus.log("error", "window", "экран не получил данные ($what): ${it.javaClass.simpleName}: ${it.message ?: ""}")
                        if (what == "log") "[]" else ""
                    }
                    answer(id, raw)
                }
            }
        }

        private fun lastDay(): JSONObject = runCatching {
            val now = System.currentTimeMillis()
            val boot = now - SystemClock.elapsedRealtime()
            JSONObject(Focus.lastDay(now, boot, Exits.json(this@MainActivity).toString()))
        }.getOrDefault(JSONObject())

        private fun status(): String {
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
                .put("on", Lifecycle.on(this@MainActivity))
                .put("url", saved.getString("url", ""))
                .put("token", saved.getString("token", ""))
                .put("chat", saved.getString("chat", ""))
                .put("notificationAccess", MediaWatcher.granted(this@MainActivity))
                .put("collectEvents", saved.getBoolean(SamplerService.OPT_EVENTS, true))
                .put("collectMedia", saved.getBoolean(SamplerService.OPT_MEDIA, true))
                .put("collectHealth", saved.getBoolean(HealthSync.OPTION, true))
                .put("collectBand", saved.getBoolean(BandSync.OPTION, true))
                .put("healthState", HealthSync.state(this@MainActivity))
                .put("healthGranted", HealthSync.dataGranted(healthGranted))
                .put("healthBackground", HealthSync.backgroundGranted(this@MainActivity, healthGranted))
                .put("eventsCursor", runCatching { Focus.activityCursor() }.getOrDefault(0L))
                .put("summary", Focus.summary())
                .put("pending", Focus.pending())
                .put("diagnostics", Diagnostics.json(this@MainActivity) { it })
                .put("lastDay", lastDay())
                .toString()
        }

        @JavascriptInterface
        fun shareLog() {
            thread {
                val text = Focus.logText()
                val body = if (text.length > SHARE_LIMIT) "…\n" + text.takeLast(SHARE_LIMIT) else text
                val send = Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, "Журнал Фокуса")
                    .putExtra(Intent.EXTRA_TEXT, if (body.isEmpty()) "журнал пуст" else body)
                runOnUiThread { open(Intent.createChooser(send, "Журнал работы")) }
            }
        }

        @JavascriptInterface
        fun openCheck(id: String) {
            val app = applicationContext
            when (id) {
                "service" -> thread {
                    Focus.log("info", "service", "перезапуск сбора с экрана приложения")
                    Lifecycle.turnOn(app)
                    SamplerService.cycleAsync(app, "manual")
                }
                "server" -> SamplerService.cycleAsync(app, SamplerService.TRIGGER_SEND)
                "widget" -> runOnUiThread {
                    if (!FocusWidget.pin(this@MainActivity)) {
                        Toast.makeText(app, R.string.widget_add_by_hand, Toast.LENGTH_LONG).show()
                    }
                }
                "recents_lock" -> Recents.noteLocked(app)
                "health", "health_sleep", "health_exercise", "health_steps", "health_heart", "health_body", "health_background" -> requestHealth()
                "health_sleep_data" -> runOnUiThread { open(HealthSync.homeIntent()) }
                "health_data", "health_workout_data", "health_body_data", "band_sync" -> runOnUiThread {
                    val band = packageManager.getLaunchIntentForPackage(BandSync.bandPackage(this@MainActivity) ?: HealthSync.BAND_APP)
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
                        openFirst(Checks.intents(this@MainActivity, id), id)
                    }
                }
                else -> runOnUiThread { openFirst(Checks.intents(this@MainActivity, id), id) }
            }
        }

        @JavascriptInterface
        fun sampleNow() = SamplerService.cycleAsync(applicationContext, "manual")

        @JavascriptInterface
        fun save(url: String, token: String, chat: String) {
            prefs().edit()
                .putString("url", url.trim())
                .putString("token", token.trim())
                .putString("chat", chat.trim())
                .commit()
            val app = applicationContext
            thread { Lifecycle.turnOn(app) }
        }

        @JavascriptInterface
        fun turnOff() {
            Lifecycle.turnOff(applicationContext) { Process.killProcess(Process.myPid()) }
            runOnUiThread {
                runCatching { getSystemService(ActivityManager::class.java).appTasks.forEach { it.finishAndRemoveTask() } }
                if (!isFinishing) finishAndRemoveTask()
            }
        }

        @JavascriptInterface
        fun setOption(name: String, value: Boolean) {
            val key = when (name) {
                "events" -> SamplerService.OPT_EVENTS
                "media" -> SamplerService.OPT_MEDIA
                "health" -> HealthSync.OPTION
                "band" -> BandSync.OPTION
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
