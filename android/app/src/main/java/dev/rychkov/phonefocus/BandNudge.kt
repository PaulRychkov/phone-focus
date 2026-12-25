package dev.rychkov.phonefocus

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.os.Build
import android.os.PowerManager
import focus.Focus
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object BandNudge {
    private const val CHANNEL = "band"
    private const val NOTIFICATION_ID = 1002
    private const val NUDGED = "band_nudged_ms"
    private const val EVERY_MS = 6L * 60 * 60 * 1000

    fun update(context: Context, now: Long) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val prefs = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)
        if (!HealthSync.bandStale(context, now)) {
            if (prefs.getLong(NUDGED, 0L) != 0L) {
                manager.cancel(NOTIFICATION_ID)
                prefs.edit().putLong(NUDGED, 0L).apply()
            }
            return
        }
        if (now - prefs.getLong(NUDGED, 0L) < EVERY_MS || !inUse(context) || !BandSync.nudgeDue(context)) return
        val open = context.packageManager.getLaunchIntentForPackage(BandSync.bandPackage(context) ?: HealthSync.BAND_APP) ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager.getNotificationChannel(CHANNEL) == null) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, context.getString(R.string.band_channel_name), NotificationManager.IMPORTANCE_DEFAULT)
            )
        }
        val since = SimpleDateFormat("d MMMM, HH:mm", Locale.getDefault()).format(Date(HealthSync.bandWrittenAt(context)))
        val text = context.getString(R.string.band_nudge_text, since)
        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, CHANNEL)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }
        val notification = builder
            .setContentTitle(context.getString(R.string.band_nudge_title))
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setSmallIcon(R.drawable.ic_stat)
            .setAutoCancel(true)
            .setContentIntent(
                PendingIntent.getActivity(
                    context, NOTIFICATION_ID, open,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            )
            .build()
        runCatching { manager.notify(NOTIFICATION_ID, notification) }
            .onSuccess {
                prefs.edit().putLong(NUDGED, now).apply()
                Focus.log("warn", "health", "напомнил открыть Mi Fitness: данные браслета не приходили с $since")
            }
            .onFailure { Focus.log("warn", "health", "напоминание про Mi Fitness не показано: ${it.javaClass.simpleName}: ${it.message ?: ""}") }
    }

    private fun inUse(context: Context): Boolean {
        val power = context.getSystemService(PowerManager::class.java) ?: return false
        val keyguard = context.getSystemService(KeyguardManager::class.java) ?: return false
        return power.isInteractive && !keyguard.isKeyguardLocked
    }
}
