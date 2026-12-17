package dev.rychkov.phonefocus

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import focus.Focus
import kotlin.concurrent.thread

class Watchdog : JobService() {

    override fun onStartJob(params: JobParameters?): Boolean {
        val app = applicationContext
        thread {
            try {
                Lifecycle.keepRunning(app)
                SamplerService.sampleIfLate(app, "watchdog")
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
