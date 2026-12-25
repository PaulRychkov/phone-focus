package dev.rychkov.phonefocus

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Process
import android.os.SystemClock
import kotlin.concurrent.thread

class CollectorReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        if (!Lifecycle.on(app)) return
        if (SystemClock.elapsedRealtime() - Process.getStartElapsedRealtime() < SamplerService.COLD_START_MS) {
            Exits.wokenBy(app, "разбудило соседнее приложение")
        }
        val pending = goAsync()
        val work = thread {
            Lifecycle.keepRunning(app)
            SamplerService.runIfDue(app, "neighbour")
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
