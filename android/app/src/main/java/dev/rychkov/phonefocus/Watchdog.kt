package dev.rychkov.phonefocus

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import focus.Focus
import kotlin.concurrent.thread

/**
 * A periodic system job (every 15 minutes, kept across reboots) next to the alarm chain: when the
 * vendor kills the service and drops its alarms, the job still runs a due cycle and starts the
 * service again.
 */
class Watchdog : JobService() {

    override fun onStartJob(params: JobParameters?): Boolean {
        val app = applicationContext
        thread {
            try {
                val prefs = app.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)
                if (Lifecycle.collecting(app)) {
                    SamplerService.configure(app)
                    val last = prefs.getLong(SamplerService.LAST_CYCLE, 0L)
                    val late = System.currentTimeMillis() - last > SamplerService.INTERVAL_MS + LATE_SLACK_MS
                    if (late) {
                        Focus.log("warn", "watchdog", "замеров не было с ${if (last == 0L) "запуска" else java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date(last))} — запускаю сбор")
                        SamplerService.runCycle(app, "watchdog")
                        SamplerService.scheduleNext(app)
                    }
                    if (Lifecycle.mode(app) == RunMode.ON && !SamplerService.running) SamplerService.start(app)
                }
            } finally {
                jobFinished(params, false)
            }
        }
        return true
    }

    override fun onStopJob(params: JobParameters?): Boolean = true

    companion object {
        private const val JOB_ID = 4242
        private const val PERIOD_MS = 15L * 60 * 1000
        private const val LATE_SLACK_MS = 5L * 60 * 1000

        fun ensure(context: Context) {
            val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
            if (scheduler.getPendingJob(JOB_ID) != null) return
            val job = JobInfo.Builder(JOB_ID, ComponentName(context, Watchdog::class.java))
                .setPeriodic(PERIOD_MS)
                .setPersisted(true)
                .build()
            val result = runCatching { scheduler.schedule(job) }.getOrDefault(JobScheduler.RESULT_FAILURE)
            if (result != JobScheduler.RESULT_SUCCESS) {
                runCatching { Focus.log("warn", "watchdog", "системная задача-страховка не поставлена") }
            }
        }

        fun cancel(context: Context) {
            context.getSystemService(JobScheduler::class.java)?.cancel(JOB_ID)
        }
    }
}
