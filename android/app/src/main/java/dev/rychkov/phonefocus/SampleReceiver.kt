package dev.rychkov.phonefocus

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import kotlin.concurrent.thread

class SampleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        if (!Lifecycle.on(app)) return
        val pending = goAsync()
        val work = thread {
            SamplerService.scheduleNext(app)
            Lifecycle.keepRunning(app)
            SamplerService.runCycle(app, "alarm")
        }
        thread {
            work.join(RECEIVER_LIMIT_MS)
            pending.finish()
        }
    }

    private companion object {
        const val RECEIVER_LIMIT_MS = 50L * 1000
    }
}
