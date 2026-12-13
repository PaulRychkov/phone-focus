package dev.rychkov.phonefocus

import android.content.ComponentName
import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSession
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import focus.Focus
import org.json.JSONObject
import java.util.concurrent.Executors

class MediaWatcher : NotificationListenerService() {

    private val tracked = HashMap<MediaSession.Token, Pair<MediaController, MediaController.Callback>>()
    private val writer = Executors.newSingleThreadExecutor()
    private var manager: MediaSessionManager? = null
    private val sessionsChanged = MediaSessionManager.OnActiveSessionsChangedListener { list ->
        track(list ?: emptyList())
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        if (!Lifecycle.collecting(this)) {
            requestUnbind()
            return
        }
        connected = this
        SamplerService.configure(applicationContext)
        runCatching { Focus.log("info", "media", "доступ к уведомлениям подключён") }
        val sessions = getSystemService(MediaSessionManager::class.java) ?: return
        manager = sessions
        val component = ComponentName(this, MediaWatcher::class.java)
        runCatching {
            sessions.addOnActiveSessionsChangedListener(sessionsChanged, component)
            track(sessions.getActiveSessions(component))
        }
        SamplerService.sampleIfDue(applicationContext)
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        SamplerService.sampleIfDue(applicationContext)
    }

    override fun onListenerDisconnected() {
        connected = null
        release()
        if (Lifecycle.collecting(this)) {
            runCatching { Focus.log("warn", "media", "доступ к уведомлениям отключён системой, прошу переподключить") }
            connect(this)
        }
        super.onListenerDisconnected()
    }

    override fun onDestroy() {
        connected = null
        release()
        writer.shutdown()
        super.onDestroy()
    }

    private fun release() {
        runCatching { manager?.removeOnActiveSessionsChangedListener(sessionsChanged) }
        for ((controller, callback) in tracked.values) {
            runCatching { controller.unregisterCallback(callback) }
        }
        tracked.clear()
    }

    private fun track(controllers: List<MediaController>) {
        val active = controllers.map { it.sessionToken }.toSet()
        for (token in tracked.keys.filter { it !in active }) {
            tracked.remove(token)?.let { (controller, callback) ->
                runCatching { controller.unregisterCallback(callback) }
                record(controller, STATE_STOPPED)
            }
        }
        for (controller in controllers) {
            if (tracked.containsKey(controller.sessionToken)) continue
            val callback = object : MediaController.Callback() {
                override fun onPlaybackStateChanged(state: PlaybackState?) = record(controller, null)
                override fun onMetadataChanged(metadata: MediaMetadata?) = record(controller, null)
                override fun onSessionDestroyed() = record(controller, STATE_STOPPED)
            }
            runCatching { controller.registerCallback(callback) }
            tracked[controller.sessionToken] = controller to callback
            record(controller, null)
        }
    }

    private fun record(controller: MediaController, forcedState: String?) {
        if (!enabled(this)) return
        val pkg = controller.packageName ?: return
        val playback = controller.playbackState
        val state = forcedState ?: stateName(playback?.state)
        val meta = controller.metadata
        val title = text(meta, MediaMetadata.METADATA_KEY_TITLE, MediaMetadata.METADATA_KEY_DISPLAY_TITLE)
        val artist = text(meta, MediaMetadata.METADATA_KEY_ARTIST, MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE)
        val album = text(meta, MediaMetadata.METADATA_KEY_ALBUM, MediaMetadata.METADATA_KEY_ALBUM)
        if (title.isEmpty() && artist.isEmpty()) return
        val key = "$state|$title|$artist"
        synchronized(lastKey) {
            if (lastKey[pkg] == key) return
            lastKey[pkg] = key
        }
        val line = JSONObject()
            .put("t_ms", System.currentTimeMillis())
            .put("package", pkg)
            .put("label", appLabel(pkg))
            .put("state", state)
            .put("title", title)
            .put("artist", artist)
            .put("album", album)
            .put("duration_ms", meta?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0L)
            .put("position_ms", playback?.position ?: 0L)
            .toString()
        writer.execute { runCatching { Focus.recordMedia(line) } }
    }

    private fun appLabel(pkg: String): String = runCatching {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    }.getOrDefault("")

    private fun text(meta: MediaMetadata?, primary: String, fallback: String): String {
        if (meta == null) return ""
        val value = meta.getString(primary) ?: meta.getString(fallback)
        return value?.trim() ?: ""
    }

    companion object {
        private const val STATE_STOPPED = "stopped"
        private val lastKey = HashMap<String, String>()

        @Volatile
        private var connected: MediaWatcher? = null

        fun connect(context: Context) {
            if (connected == null && granted(context)) {
                runCatching { requestRebind(ComponentName(context, MediaWatcher::class.java)) }
            }
        }

        fun disconnect() {
            runCatching { connected?.requestUnbind() }
        }

        fun stateName(state: Int?): String = when (state) {
            PlaybackState.STATE_PLAYING -> "playing"
            PlaybackState.STATE_PAUSED -> "paused"
            PlaybackState.STATE_BUFFERING, PlaybackState.STATE_CONNECTING -> "buffering"
            PlaybackState.STATE_FAST_FORWARDING, PlaybackState.STATE_REWINDING -> "seeking"
            null, PlaybackState.STATE_NONE, PlaybackState.STATE_STOPPED, PlaybackState.STATE_ERROR -> STATE_STOPPED
            else -> "other"
        }

        fun enabled(context: Context): Boolean =
            context.getSharedPreferences(SamplerService.PREFS, Context.MODE_PRIVATE)
                .getBoolean(SamplerService.OPT_MEDIA, true)

        fun granted(context: Context): Boolean {
            val flat = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: return false
            val me = ComponentName(context, MediaWatcher::class.java)
            return flat.split(':').any { ComponentName.unflattenFromString(it) == me }
        }
    }
}
