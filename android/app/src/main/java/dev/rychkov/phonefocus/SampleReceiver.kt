package dev.rychkov.phonefocus

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlin.concurrent.thread

class SampleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        when (intent?.action) {
            ACTION_TURN_OFF -> Lifecycle.turnOff(app)
            ACTION_EXIT -> {
                val pending = goAsync()
                Lifecycle.exit(app) { pending.finish() }
            }
            ACTION_KEEP -> CloseQuestion.hide(app)
            else -> sample(app)
        }
    }

    private fun sample(app: Context) {
        if (!Lifecycle.collecting(app)) return
        val pending = goAsync()
        val work = thread {
            SamplerService.scheduleNext(app)
            if (Lifecycle.mode(app) == RunMode.ON && !SamplerService.running) SamplerService.start(app)
            SamplerService.runCycle(app, "alarm")
        }
        thread {
            work.join(RECEIVER_LIMIT_MS)
            pending.finish()
        }
    }

    companion object {
        private const val RECEIVER_LIMIT_MS = 50L * 1000
        const val ACTION_TURN_OFF = "dev.rychkov.phonefocus.TURN_OFF"
        const val ACTION_EXIT = "dev.rychkov.phonefocus.EXIT"
        const val ACTION_KEEP = "dev.rychkov.phonefocus.KEEP"
    }
}
