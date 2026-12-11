package dev.rychkov.phonefocus

import android.app.Activity
import android.content.Context
import android.content.Intent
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

class MainActivity : Activity() {

    private lateinit var web: WebView

    companion object {
        private const val REQUEST_HEALTH = 2
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SamplerService.configure(applicationContext)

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

        @JavascriptInterface
        fun sampleNow() {
            SamplerService.configure(applicationContext)
            SamplerService.sampleAsync(applicationContext)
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
            SamplerService.start(applicationContext)
        }

        @JavascriptInterface
        fun stop() {
            prefs().edit().putBoolean("enabled", false).apply()
            SamplerService.stop(applicationContext)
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
        fun requestHealth() {
            runOnUiThread {
                if (HealthSync.state(this@MainActivity) == "available") {
                    val settings = HealthSync.settingsIntents(this@MainActivity)
                    if (HealthSync.dataGranted(HealthSync.granted(this@MainActivity))) {
                        openFirst(settings)
                    } else {
                        runCatching {
                            @Suppress("DEPRECATION")
                            startActivityForResult(HealthSync.permissionIntent(this@MainActivity), REQUEST_HEALTH)
                        }.onFailure { openFirst(settings) }
                    }
                } else {
                    open(HealthSync.installIntent())
                }
            }
        }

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
