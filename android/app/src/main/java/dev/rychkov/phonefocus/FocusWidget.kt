package dev.rychkov.phonefocus

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class FocusWidget : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val app = context.applicationContext
        Lifecycle.keepRunning(app)
        draw(app, manager, ids)
    }

    companion object {
        private const val SCREEN_SECONDS = "widget_screen_seconds"
        private const val TOP_APP = "widget_top_app"
        private const val TOP_SECONDS = "widget_top_seconds"
        private const val DAY = "widget_day"
        private const val TAP_RESUME = 1
        private const val TAP_OPEN = 2

        private fun prefs(context: Context) = context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)

        private fun component(context: Context) = ComponentName(context, FocusWidget::class.java)

        fun placed(context: Context): Boolean =
            runCatching { AppWidgetManager.getInstance(context).getAppWidgetIds(component(context)).isNotEmpty() }.getOrDefault(false)

        fun pin(context: Context): Boolean = runCatching {
            val manager = AppWidgetManager.getInstance(context)
            manager.isRequestPinAppWidgetSupported && manager.requestPinAppWidget(component(context), null, null)
        }.getOrDefault(false)

        fun remember(context: Context, snapshot: String) {
            runCatching {
                val today = JSONObject(snapshot).getJSONObject("today")
                val apps = today.optJSONArray("apps")
                val top = (0 until (apps?.length() ?: 0))
                    .map { apps!!.getJSONObject(it) }
                    .maxByOrNull { it.optLong("foreground_seconds") }
                prefs(context).edit()
                    .putString(DAY, day(System.currentTimeMillis()))
                    .putLong(SCREEN_SECONDS, today.optLong("total_foreground_seconds"))
                    .putString(TOP_APP, top?.optString("label")?.ifEmpty { top.optString("package") } ?: "")
                    .putLong(TOP_SECONDS, top?.optLong("foreground_seconds") ?: 0L)
                    .apply()
            }
        }

        fun refresh(context: Context) {
            runCatching {
                val manager = AppWidgetManager.getInstance(context)
                val ids = manager.getAppWidgetIds(component(context))
                if (ids.isNotEmpty()) draw(context, manager, ids)
            }
        }

        private fun draw(context: Context, manager: AppWidgetManager, ids: IntArray) {
            val saved = prefs(context)
            val now = System.currentTimeMillis()
            val on = Lifecycle.on(context)
            val last = saved.getLong(SamplerService.LAST_CYCLE, 0L)
            val working = on && now - last in 0 until Exits.FROZEN_GAP_MS
            val access = SamplerService.hasAccess(context)
            val fresh = access && saved.getString(DAY, "") == day(now)
            val top = saved.getString(TOP_APP, "") ?: ""

            val views = RemoteViews(context.packageName, R.layout.focus_widget)
            views.setTextViewText(R.id.widget_screen, if (fresh) duration(saved.getLong(SCREEN_SECONDS, 0L)) else "—")
            views.setTextViewText(
                R.id.widget_app,
                when {
                    !access -> context.getString(R.string.widget_no_access)
                    fresh && top.isNotEmpty() ->
                        context.getString(R.string.widget_top, top, duration(saved.getLong(TOP_SECONDS, 0L)))
                    else -> context.getString(R.string.widget_no_data)
                },
            )
            views.setTextViewText(
                R.id.widget_state,
                when {
                    working -> context.getString(R.string.widget_working, moment(last, now))
                    !on -> context.getString(R.string.widget_off)
                    last == 0L -> context.getString(R.string.widget_never)
                    else -> context.getString(R.string.widget_stalled, moment(last, now))
                },
            )
            views.setTextColor(R.id.widget_dot, context.getColor(if (working) R.color.widget_success else R.color.widget_danger))
            views.setOnClickPendingIntent(R.id.widget_root, if (working) open(context) else resume(context))
            manager.updateAppWidget(ids, views)
        }

        private fun resume(context: Context): PendingIntent = PendingIntent.getForegroundService(
            context, TAP_RESUME,
            Intent(context, SamplerService::class.java).setAction(SamplerService.ACTION_RESUME),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        private fun open(context: Context): PendingIntent = PendingIntent.getActivity(
            context, TAP_OPEN,
            context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent(context, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        private fun day(ms: Long): String = SimpleDateFormat("yyyyMMdd", Locale.US).format(Date(ms))

        private fun moment(ms: Long, now: Long): String =
            SimpleDateFormat(if (day(ms) == day(now)) "HH:mm" else "d MMMM, HH:mm", Locale("ru")).format(Date(ms))

        private fun duration(seconds: Long): String {
            val minutes = seconds / 60
            return if (minutes < 60) "$minutes мин" else "${minutes / 60} ч ${minutes % 60} мин"
        }
    }
}
