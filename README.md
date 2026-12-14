# phone-focus — Android activity logger for the activization ecosystem

phone-focus records how the phone is actually used and ships it to the motivation-bot backend, so the bot can react to distractions and write an objective day report. It reads the system `UsageStatsManager` journal (the same source as Android Digital Wellbeing) and the active media sessions, so no vendor app or Google services are required. The core is Go compiled with `gomobile bind`, the UI is React + Vite rendered in a WebView, and Kotlin is used only where Android demands Java classes. Target device is a OnePlus 13T (ColorOS 16 / Android 16); any Android 7.0+ works.

## Features

- Full event feed: every app resume/pause/stop, screen on/off, lock/unlock, shutdown/startup with millisecond timestamps, sent as `phone.activity.events` CloudEvents.
- Backfill: the first run sends the last 7 days still kept by Android; afterwards a persisted cursor sends only new events, so periods when the app was killed are recovered on the next run.
- Media sessions: what is playing in YouTube or any player (title, channel/artist, play/pause/stop, duration, position) through a notification listener.
- Band sleep and workouts: sleep sessions with stages and exercise sessions from Health Connect, where Mi Fitness writes the Mi Band data. The last 7 days are read on every collection; a record is sent again only when the band app changes it.
- Body figures from Health Connect with their date and time: weight, height, body fat, lean, water and bone mass, basal metabolic rate, resting heart rate. 29 days back, or a year back when access to the history is granted. The permissions are optional.
- Usage snapshots every 10 minutes (`phone.usage.snapshot`): per-app time for the last window and for today, launches, unlocks, current app, distracting time.
- Both collectors are switchable in the app and enabled by default.
- Offline-safe disk outbox with ordered resend; the server de-duplicates repeated events.
- Three modes. By default the app always restores itself: closing it, swiping it away or killing it does not stop the collection. With "Do not restore" switched on, closing asks for confirmation; after it there is no service and no notification, while the collection goes on from alarms and the system job. "Turn off completely" stops everything. Opening the app turns it on again.
- Foreground service with exact alarms, restarts after reboot and app update, plus a 15-minute JobScheduler watchdog that reruns a missed collection and restarts the service.
- Permissions screen: every permission and setting the app depends on, with its live state and a button that opens the right settings page. The list is rechecked on every app open and every collection; a lost permission is written to the work log and reported to the bot.
- Work log (`worklog.jsonl`, rotated at 512 KB into one `.1` file): each collection run, what was read and sent, HTTP errors, rejected payloads, permission changes, service restarts. Viewable in the app with an "only problems" filter and exportable through the share sheet.
- Heartbeat (`phone.app.heartbeat`) after every collection: app version, trigger, service state, all permission checks, last collection and last delivery per data type, queue size and last error. The bot uses it to warn when the app goes silent or loses a permission.

## Structure

```
mobile/            Go API for Kotlin: Configure, Collect, RecordMedia, Push, Summary
internal/stream/   Go: usage journal and media lines to activity events, batching, cursor
internal/usage/    Go: sessions, categories, 10-minute and daily snapshot
internal/publish/  Go: CloudEvents envelope, HTTPS sender, disk outbox
internal/state/    Go: snapshot sequence, last signature, activity cursor, delivery and collection times
internal/worklog/  Go: rotating JSON-lines work log
frontend/          React 18 + TypeScript + Vite + Tailwind UI
android/app/       Kotlin: sampler service, watchdog job, permission checks, media watcher, Health Connect reader, boot receiver, WebView activity
deploy/            build script, legacy relay
```

## Getting started

Build steps and the local toolchain (JDK 21, Android SDK 36, NDK, Gradle 8.11, gomobile) are in [BUILD.md](BUILD.md). In short: `deploy/build-android.ps1` builds the UI, binds the Go core into `focus.aar`, assembles and signs the release APK. `infra/windows/send-apk.ps1` of the ecosystem meta repository sends a build to the owner through the Telegram bot.

After installing: grant usage access, disable battery optimization, grant notification access (on Android 13+ sideloaded apps first need "Allow restricted settings" in App info), fill in server URL, token and `chat_id`, press "Save". On ColorOS also allow autostart, lock the app in recents and turn off the night battery optimization (Settings → Battery → Advanced): it closes background apps while the phone sleeps. For the band: in Mi Fitness open Profile → Third-party data → Health Connect and connect it, then press "Allow" on the band row of phone-focus and grant sleep, exercise, steps, heart rate, weight, height, body composition, access to past data and background reading. Steps and heart rate are only counted, to see whether the band app writes to Health Connect at all. When something is still missing, "Allow" opens the app's page in Health Connect, because Android ignores repeated permission requests after a denial. Health Connect needs Android 9 or newer (it is built into Android 14+).

## Configuration

| Setting | Default | Meaning |
|---|---|---|
| Server URL | empty | Base URL of the bot ingest, events are queued until it is set |
| Token | empty | Bearer token for `POST /ingest/v1/phone-usage` |
| chat_id | empty | Telegram chat the data belongs to |
| All phone events | on | Send the full event feed with 7-day backfill |
| What is playing | on | Record media sessions (needs notification access) |
| Sleep, workouts and body figures | on | Read band sleep, exercise sessions and body figures from Health Connect (needs its permissions) |

## API

All data goes to `POST {url}/ingest/v1/phone-usage` as CloudEvents 1.0 with `source: phone` and `subject: <device id>`.

`phone.usage.snapshot` carries the 10-minute window and today's totals. Its `health` object is the Health Connect state from the last collection: `state`, the `sleep`, `exercise` and `background` permissions, the permitted `body` figures, `sleep_read`, `workouts_read`, `body_read`, `queued` and the last `error`; when the app is opened it also counts step and heart-rate records of the last two days (`steps_2d`, `heart_rate_2d`), lists the apps that wrote them (`origins`) and the Mi Fitness version (`band_app`), so the server can tell why no band data arrives.

`phone.activity.events` carries up to 500 events:

```json
{"device_id":"PKX110","chat_id":100000000,"timezone":"Asia/Qyzylorda","from":"2026-12-09T01:00:00.000Z","to":"2026-12-09T01:20:00.000Z","events":[
 {"t":"2026-12-09T01:00:00.000Z","kind":"app_resumed","package":"com.google.android.youtube","label":"YouTube","category":"video","class":"WatchWhileActivity"},
 {"t":"2026-12-09T01:00:02.000Z","kind":"media","package":"com.google.android.youtube","label":"YouTube","category":"video","state":"playing","title":"Video title","artist":"Channel","duration_ms":613000}
]}
```

Kinds: `app_resumed`, `app_paused`, `app_stopped`, `screen_on`, `screen_off`, `locked`, `unlocked`, `shutdown`, `startup`, `media`, `sleep`, `workout`, `body`.

Band records carry the session start in `t`, its `end`, the Health Connect `record_id` and `modified_ms`, sleep `stages` and the workout `exercise`:

```json
{"t":"2026-12-08T18:40:00.000Z","kind":"sleep","package":"com.mi.health","label":"Mi Fitness","end":"2026-12-09T01:35:00.000Z","record_id":"8c1…","modified_ms":1796700000000,"stages":[{"start":"2026-12-08T18:40:00.000Z","end":"2026-12-08T20:00:00.000Z","stage":"deep"}]}
{"t":"2026-12-09T02:15:00.000Z","kind":"workout","package":"com.mi.health","label":"Mi Fitness","end":"2026-12-09T03:25:00.000Z","record_id":"4f0…","modified_ms":1796710000000,"exercise":"strength_training"}
{"t":"2026-12-09T03:01:00.000Z","kind":"body","package":"com.mi.health","label":"Mi Fitness","title":"weight","value":70.2,"record_id":"9ab…","modified_ms":1796710000000}
```

A body figure names its measure in `title`: `weight`, `lean`, `water`, `bone` (kg), `height` (cm), `fat` (%), `bmr` (kcal a day), `resting_hr` (beats a minute).

Stages are `awake`, `awake_in_bed`, `light`, `deep`, `rem`, `sleeping`, `out_of_bed`. The server replaces a stored record when the same `record_id` arrives again.

`phone.app.heartbeat` is sent directly after each collection, bypassing the queue:

```json
{"device_id":"PKX110","chat_id":100000000,"sent_at":"2026-12-12T10:00:05Z","app_version":"1.0.12","version_code":12,"trigger":"alarm",
 "enabled":true,"mode":"on","service_running":true,"android_sdk":36,"manufacturer":"OnePlus","model":"PKX110","interval_minutes":10,
 "options":{"events":true,"media":true,"health":true},
 "checks":[{"id":"usage","title":"Доступ к истории использования","state":"ok","detail":"выдан","action":"Выдать","required":true}],
 "collected":{"usage":"2026-12-12T10:00:01Z","sleep":"2026-12-12T07:30:00Z"},
 "delivered":{"phone.usage.snapshot":"2026-12-12T10:00:04Z","phone.activity.events":"2026-12-12T10:00:03Z"},
 "pending":0,"last_error":"","last_error_at":"","health":{"state":"available"}}
```

Check states are `ok`, `missing`, `warn` (works but degraded) and `unknown` (Android gives no way to read it, e.g. vendor autostart). Check ids: `usage`, `notifications`, `listener`, `health`, `health_sleep`, `health_exercise`, `health_steps`, `health_heart`, `health_background`, `health_data`, `health_sleep_data`, `health_workout_data`, `battery`, `background`, `data`, `alarms`, `unused`, `autostart`, `night`, `service`, `server`. The `trigger` is `alarm`, `watchdog`, `service`, `restart`, `media`, `manual` or `stopped` (the last heartbeat before the user turns collection off). A payload the server rejects with 400, 413 or 422 is dropped from the queue and logged, so one bad batch can no longer block all later data; any other error keeps it for resend.

## What can still stop collection

The app cannot override these, so the permissions screen shows them and the bot warns when heartbeats stop:

- Force stop in App info: Android delivers no alarms, jobs or boot events until the app is opened again.
- ColorOS/OxygenOS autostart off, or the app swiped away while "lock in recents" is off: the vendor kills the process and may drop its alarms. Android has no API to read this, so the autostart row is always "unknown" and opens the vendor screen.
- Battery mode "Restricted" or ColorOS "deep optimization": background work and alarms are throttled. Shown as the `background` and `battery` checks.
- Data saver: no network in the background (`data` check).
- Exact alarms denied (default for new installs on Android 14+): collection falls back to inexact alarms and the watchdog, so runs may be up to ~15 minutes late (`alarms` check).
- "Pause app activity if unused": Android revokes permissions after months without opening the app (`unused` check).
- Health Connect background reading not granted: band data is read only while the app is open.

## Tests

```
go test ./...
```

Covers the work log rotation, delivery and heartbeat to a test server (including dropping a rejected payload), event parsing, batching and cursor handling, media and band lines, the collect-and-queue path of the mobile API (band records are queued once), the Health Connect state in snapshots, sessions and snapshots.
