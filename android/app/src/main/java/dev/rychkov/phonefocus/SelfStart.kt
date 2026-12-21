package dev.rychkov.phonefocus

import android.app.Activity
import android.app.ActivityManager
import android.app.ApplicationStartInfo
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import focus.Focus
import kotlin.system.exitProcess

object SelfStart {
    private const val TESTED = "autostart_test_ms"
    private const val PASSED = "autostart_passed_ms"
    private const val FAILED = "autostart_failed_ms"
    private const val COMEBACK_MS = 20_000L
    private const val EXIT_DELAY_MS = 700L
    private const val WAIT_MS = 5L * 60 * 1000
    private const val CHANNEL = "checks"
    private const val NOTIFICATION_ID = 1003

    private fun prefs(context: Context) = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

    fun testedAt(context: Context): Long = prefs(context).getLong(TESTED, 0L)

    fun passedAt(context: Context): Long = prefs(context).getLong(PASSED, 0L)

    fun failedAt(context: Context): Long = prefs(context).getLong(FAILED, 0L)

    fun run(activity: Activity) {
        val app = activity.applicationContext
        prefs(app).edit().putLong(TESTED, System.currentTimeMillis()).commit()
        Focus.log("info", "exit", "проверка автозапуска: Focus закрывается и должен сам запуститься через ${COMEBACK_MS / 1000} с")
        SamplerService.scheduleNext(app, COMEBACK_MS)
        activity.finishAndRemoveTask()
        Handler(Looper.getMainLooper()).postDelayed({ exitProcess(0) }, EXIT_DELAY_MS)
    }

    fun noteStart(context: Context) {
        val saved = prefs(context)
        val tested = saved.getLong(TESTED, 0L)
        if (tested == 0L || saved.getLong(PASSED, 0L) >= tested || saved.getLong(FAILED, 0L) >= tested) return
        val now = System.currentTimeMillis()
        val byPerson = startedByPerson(context)
        val seconds = (now - tested) / 1000
        if (byPerson != true && now - tested <= WAIT_MS) {
            saved.edit().putLong(PASSED, now).apply()
            Focus.log("info", "exit", "автозапуск работает: Focus закрылся для проверки и через $seconds с запустился сам")
            notifyPassed(context, seconds)
            return
        }
        saved.edit().putLong(FAILED, now).apply()
        Focus.log("error", "exit", "автозапуск не работает: Focus закрылся для проверки и сам не запустился, его открыли через ${seconds / 60} мин")
    }

    private fun startedByPerson(context: Context): Boolean? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return null
        val start = context.getSystemService(ActivityManager::class.java)
            .getHistoricalProcessStartReasons(1)
            .firstOrNull() ?: return null
        return start.reason in setOf(
            ApplicationStartInfo.START_REASON_LAUNCHER,
            ApplicationStartInfo.START_REASON_LAUNCHER_RECENTS,
            ApplicationStartInfo.START_REASON_START_ACTIVITY,
        )
    }

    private fun notifyPassed(context: Context, seconds: Long) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL) == null) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, context.getString(R.string.checks_channel_name), NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, CHANNEL)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }
        val text = context.getString(R.string.autostart_passed_text, seconds)
        val open = Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val notification = builder
            .setContentTitle(context.getString(R.string.autostart_passed_title))
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setSmallIcon(R.drawable.ic_stat)
            .setAutoCancel(true)
            .setContentIntent(PendingIntent.getActivity(context, NOTIFICATION_ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            .build()
        runCatching { manager.notify(NOTIFICATION_ID, notification) }
    }
}
