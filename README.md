# phone-focus — Android activity logger for the activization ecosystem

phone-focus records how the phone is actually used and ships it to the motivation-bot backend, so the bot can react to distractions and write an objective day report. It reads the system `UsageStatsManager` journal (the same source as Android Digital Wellbeing) and the active media sessions, so no vendor app or Google services are required. The core is Go compiled with `gomobile bind`, the UI is React + Vite rendered in a WebView, and Kotlin is used only where Android demands Java classes. Target device is a OnePlus 13T (ColorOS 16 / Android 16); any Android 7.0+ works.

## Features

- Full event feed: every app resume/pause/stop, screen on/off, lock/unlock, shutdown/startup with millisecond timestamps, sent as `phone.activity.events` CloudEvents.
- Backfill: the first run sends the last 7 days still kept by Android; afterwards a persisted cursor sends only new events, so periods when the app was killed are recovered on the next run.
- Media sessions: what is playing in YouTube or any player (title, channel/artist, play/pause/stop, duration, position) through a notification listener.
- Band sleep and workouts: sleep sessions with stages and exercise sessions (with heart rate and calories when the band app writes them) from Health Connect, where Mi Fitness writes the Mi Band data. The last 7 days are read on every collection; a record is sent again only when the band app changes it.
- Fetching from the band: Mi Fitness passes data to Health Connect only while it is open, so phone-focus opens it for 90 seconds while the screen is off and returns to the home screen. It tries in the two hours after waking up and between 21:00 and 22:00 before the evening report (at most twice in each, 45 minutes apart), and through the rest of the day once nothing new has arrived for two hours, no more often than every two hours. Twelve attempts a day at most, and never while the phone is in use, during a call or in power saving mode. The result of every attempt is kept and sent with the diagnostics.
- Body figures from Health Connect with their date and time: weight, height, body fat, lean, water and bone mass, basal metabolic rate, resting heart rate. 29 days back, or a year back when access to the history is granted. The permissions are optional.
- Usage snapshots every 10 minutes (`phone.usage.snapshot`): per-app time for the last window and for today, launches, unlocks, current app, distracting time.
- Both collectors are switchable in the app and enabled by default.
- Offline-safe disk outbox with ordered resend; the server de-duplicates repeated events. A request may take 20 s to connect and 60 s to be answered (2 minutes overall). A failed send is repeated by itself after 30 s, 1, 2, 4 and then every 8 minutes, one sender at a time, and one run sends for at most 3 minutes before it yields to the next. Queue files are written atomically; when more than 6000 pile up, old usage snapshots are dropped before any activity events.
- Home screen widget: today's screen time, the most used application and whether the collection runs, with the time of the last measurement. A tap turns a stopped or stalled collection back on, otherwise opens the app. The permissions screen offers to pin it; on ColorOS applications with a widget are closed less often when recents are cleared.
- Woken by the neighbours: the other applications of the same owner (tasks, pomodoro, chat) ask the sampler service to run when they are opened and from their own background wake-ups, at most once in 5 minutes. The service is exported only to packages that hold the signature permission `dev.rychkov.permission.START_COLLECTOR`, which all four manifests declare. When Android does not let a neighbour start a service from the background, it sends the same request as a broadcast to a receiver guarded by that permission, and phone-focus, which is excluded from battery optimization, starts its own service. A request never turns on a collection the user has turned off.
- Exact alarms are granted at install (`USE_EXACT_ALARM`; `SCHEDULE_EXACT_ALARM` only up to Android 12L).
- Works in the background all the time. The window is only a view: back, home, a swipe from recents and "close all" hide it and never touch the collection, and nothing is asked. The only way to stop is the separate "Turn off Focus" button: after a question it collects and sends what has accumulated, then stops everything; the screen shows a calm progress dialog for up to 25 seconds and ignores taps and back meanwhile. Opening the app turns it on again.
- The collection lives in a foreground service. Whatever brings the process up (an alarm, the 15-minute system job, the notification listener, a reboot, an app update) puts back the service, the next alarm and the job. A WebView page unloaded by the system is recreated when the window is opened and never takes the service down.
- Why the process ended is read from Android (`ApplicationExitInfo`), written to the work log and sent with the heartbeat. ColorOS descriptions such as `o-kill(40)` are decoded (`internal/exits`): code 40 is a swipe from recents, other codes are reported as "the phone closed the app" with the number.
- Diagnostics on the application page and in the heartbeat: the last stop and its meaning, when the battery exemption disappeared, the app standby bucket, when the app was updated and the phone booted. Android does not tell applications whether vendor autostart is on, so the "works without stops" and "works at night" checks are judged by what happened (`internal/background`): a stop counts only if it is later than the last visit to the battery and startup settings and later than the last update; an older one is mentioned as outdated and the check waits for an answer instead of showing a problem. A pause shorter than an hour is not a stop either: a phone that lies idle wakes applications rarely, and nothing is lost. Six hours without stops (a day after a counted stop) or a stop that the collection survived make the check fine. When the launcher was in front at the moment of the stop, the probable cause is clearing the recent apps, and the advice is to lock the card of the app, not to open the settings.
- One main screen: one state in large type with a single line under it, the last 24 hours as a strip (filled while collection ran, empty while it was stopped; the list of stops and their causes opens on tap), one button with at most two short steps when the owner has to do something, three short facts (collection, data at the bot, background work) explained only when something is wrong, then today's summary (screen time, unlocks, top applications, last sleep and workout when Health Connect has them) and "Measure now". Sub-pages open through rows: permissions, delivery, work log, statistics and the application page. System back closes a dialog, then a sub-page, and only then leaves the application. Texts are Russian, including dates and decimal commas, whatever the language of the phone.
- Permissions page: every permission and setting the app depends on, with its state in words (needs fixing, check by hand, fine) and a button that opens the right settings page. The list is rechecked on every app open and every collection; a lost permission is written to the work log and reported to the bot.
- Delivery page: queue size, last error in plain Russian, per-type delivery and collection times, the address form (the token is hidden until "Show") and "Send now".
- Work log (`worklog.jsonl`, rotated at 512 KB into one `.1` file): each collection run, what was read and sent, HTTP errors, rejected payloads, permission changes, service restarts. Shown in the app with day headers and times, technical error text translated, an "only problems" filter, and exportable through the share sheet.
- Interface: Inter bundled locally, a palette limited to the ecosystem colours, no cards for static facts, 48 dp touch targets, text size follows the system font scale, and the bridge is polled every 20 seconds while the page is visible and immediately when the application returns to the foreground. The page never waits on the phone side: every read is a question answered later on a background thread, a question left unanswered for 15 seconds keeps the last data on screen with a notice, and "Measure now" stays busy until the measurement really ends.
- Heartbeat (`phone.app.heartbeat`) after every collection: app version, trigger, service state, all permission checks, last collection and last delivery per data type, queue size, last error, the latest process exits with their reasons and the latest warnings of the work log. The bot uses it to warn when the app goes silent or loses a permission.

## Structure

```
mobile/            Go API for Kotlin: Configure, Collect, RecordMedia, Push, Summary
internal/stream/   Go: usage journal and media lines to activity events, batching, cursor
internal/usage/    Go: sessions, categories, 10-minute and daily snapshot
internal/publish/  Go: CloudEvents envelope, HTTPS sender, disk outbox
internal/exits/    Go: meaning of vendor process exit descriptions
internal/uptime/   Go: hours worked in the last day and the cause of every stop, from the work log
internal/state/    Go: snapshot sequence, last signature, activity cursor, delivery and collection times
internal/worklog/  Go: rotating JSON-lines work log
frontend/          React 18 + TypeScript + Vite + Tailwind UI, built into a single HTML file for the WebView
frontend/src/ui/       primitives: Button, Row, Section, Page, Dialog, Notice, Empty, Skeleton, Field, Switch, Segmented
frontend/src/screens/  main screen, permissions, delivery, work log, statistics, application page, turn-off dialog
frontend/src/hooks/    one data hook over the Kotlin bridge, navigation stack with system back
frontend/src/fonts/    Inter variable (latin and cyrillic) with its OFL licence
uitest/            Playwright UI tests: a fake bridge is injected into the built page
android/collect/   Kotlin: Health Connect and usage stats readers, shared with the chat app of motivation-bot
android/app/       Kotlin: application start, sampler service, exit history, diagnostics, home screen widget, band fetching, watchdog job, permission checks, media watcher, Health Connect reader, boot receiver, WebView activity
deploy/            build script, legacy relay
```

## Getting started

Build steps and the local toolchain (JDK 21, Android SDK 36, NDK, Gradle 8.11, gomobile) are in [BUILD.md](BUILD.md). In short: `deploy/build-android.ps1` builds the UI, binds the Go core into `focus.aar`, assembles and signs the release APK. `infra/windows/send-apk.ps1` of the ecosystem meta repository sends a build into the owner's dialog with the bot as a download link.

After installing: grant usage access, disable battery optimization, grant notification access (on Android 13+ sideloaded apps first need "Allow restricted settings" in App info), fill in server URL, token and `chat_id`, press "Save". On ColorOS also allow autostart, lock the app in recents and turn off the night battery optimization (Settings → Battery → Advanced): it closes background apps while the phone sleeps. For the band: in Mi Fitness open Profile → Third-party data → Health Connect and connect it, then press "Allow" on the band row of phone-focus and grant sleep, exercise, steps, heart rate, weight, height, body composition, access to past data and background reading. To let phone-focus open Mi Fitness itself, allow "Display over other apps" on its permissions screen. Steps and heart rate are only counted, to see whether the band app writes to Health Connect at all. When something is still missing, "Allow" opens the app's page in Health Connect, because Android ignores repeated permission requests after a denial. Health Connect needs Android 9 or newer (it is built into Android 14+).

## Configuration

| Setting | Default | Meaning |
|---|---|---|
| Server URL | empty | Base URL of the bot ingest, events are queued until it is set |
| Token | empty | Bearer token for `POST /ingest/v1/phone-usage` |
| chat_id | empty | Telegram chat the data belongs to |
| All phone events | on | Send the full event feed with 7-day backfill |
| What is playing | on | Record media sessions (needs notification access) |
| Sleep, workouts and body figures | on | Read band sleep, exercise sessions and body figures from Health Connect (needs its permissions) |
| Fetch from the band | on | Open Mi Fitness while the screen is off so that it passes the band data on (needs "Display over other apps") |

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

Band records carry the session start in `t`, its `end`, the Health Connect `record_id` and `modified_ms`, sleep `stages` and the workout `exercise`, `hr_avg`, `hr_min`, `hr_max`, `kcal`, `active_kcal`:

```json
{"t":"2026-12-08T18:40:00.000Z","kind":"sleep","package":"com.mi.health","label":"Mi Fitness","end":"2026-12-09T01:35:00.000Z","record_id":"8c1…","modified_ms":1796700000000,"stages":[{"start":"2026-12-08T18:40:00.000Z","end":"2026-12-08T20:00:00.000Z","stage":"deep"}]}
{"t":"2026-12-09T02:15:00.000Z","kind":"workout","package":"com.mi.health","label":"Mi Fitness","end":"2026-12-09T03:25:00.000Z","record_id":"4f0…","modified_ms":1796710000000,"exercise":"strength_training"}
{"t":"2026-12-09T03:01:00.000Z","kind":"body","package":"com.mi.health","label":"Mi Fitness","title":"weight","value":70.2,"record_id":"9ab…","modified_ms":1796710000000}
```

A body figure names its measure in `title`: `weight`, `lean`, `water`, `bone` (kg), `height` (cm), `fat` (%), `bmr` (kcal a day), `resting_hr` (beats a minute).

Stages are `awake`, `awake_in_bed`, `light`, `deep`, `rem`, `sleeping`, `out_of_bed`. The server replaces a stored record when the same `record_id` arrives again.

`phone.chat.sync` is sent by the chat app after it has collected the same data itself: `app_version`, `health` and `usage` (`ok`, `ask`, `unavailable` or `failed`) and the last `error`.

`phone.app.heartbeat` is sent directly after each collection, bypassing the queue:

```json
{"device_id":"PKX110","chat_id":100000000,"sent_at":"2026-12-12T10:00:05Z","app_version":"1.0.12","version_code":12,"trigger":"alarm",
 "enabled":true,"service_running":true,"android_sdk":36,"manufacturer":"OnePlus","model":"PKX110","interval_minutes":10,
 "options":{"events":true,"media":true,"health":true},
 "checks":[{"id":"usage","title":"Доступ к истории использования","state":"ok","detail":"выдан","action":"Выдать","required":true}],
 "collected":{"usage":"2026-12-12T10:00:01Z","sleep":"2026-12-12T07:30:00Z"},
 "delivered":{"phone.usage.snapshot":"2026-12-12T10:00:04Z","phone.activity.events":"2026-12-12T10:00:03Z"},
 "pending":0,"last_error":"","last_error_at":"","health":{"state":"available"},
 "exits":[{"at":"2026-12-12T08:12:40.120Z","reason":"остановлено системой","text":"остановлено системой: смахнули из недавних, o-kill(40)","importance":125,"kind":"o-kill","code":40}],
 "diagnostics":{"battery_exempt":true,"battery_exempt_lost_at":"","standby_bucket":"active","app_updated_at":"2026-12-10T16:00:00Z","booted_at":"2026-12-09T03:00:00Z",
  "battery_history":[{"at":"2026-12-09T03:01:00Z","battery_exempt":true,"seen_exempt_at":"","standby_bucket":"active","app_updated_at":"2026-12-08T16:00:00Z","booted_at":"2026-12-09T03:00:00Z"}],
  "last_exit":{"at":"2026-12-12T08:12:40.120Z","kind":"o-kill","code":40,"meaning":"смахнули из недавних","text":"остановлено системой: смахнули из недавних, o-kill(40)"}},
 "journal":[{"t":"2026-12-12T08:12:52Z","level":"warn","area":"service","msg":"служба перезапущена системой после остановки"}]}
```

Check states are `ok`, `missing`, `warn` (works but degraded) and `unknown` (Android gives no way to read it and nothing has shown it yet, e.g. vendor autostart; `waiting: true` means the app is watching and nothing has to be fixed; `cause: cleanup` marks a stop by clearing the recent apps). Check ids: `usage`, `notifications`, `listener`, `health`, `health_sleep`, `health_exercise`, `health_steps`, `health_heart`, `health_background`, `health_data`, `health_sleep_data`, `health_workout_data`, `battery`, `background`, `data`, `alarms`, `unused`, `autostart`, `night`, `service`, `server`, `widget` (never required). The `trigger` is `alarm`, `watchdog`, `service`, `restart`, `notification`, `manual`, `send` (the "Send now" button), `neighbour` (another app of the owner asked), `widget` (a tap on the widget), `stopping` or `stopped` (the last heartbeat before the user turns collection off). A payload the server rejects with 400, 413 or 422 is dropped from the queue and logged, so one bad batch can no longer block all later data; any other error keeps it for resend.

## What can still stop collection

The app cannot override these, so the permissions screen shows them and the bot warns when heartbeats stop:

- Force stop: Android delivers no alarms, jobs or boot events until the app is opened again, or until one of the neighbouring apps asks for the collection; the usage journal keeps 7 days, so the gap is read and sent on the next run. ColorOS/OxygenOS does the same on a swipe from recents when autostart and background activity are off for the app. At its next start the app sees that it was stopped: the "works without stops" row says when it happened and for how long nothing was collected. If the stop came from clearing the recent apps, the row tells how to lock the card and "The card is locked" makes the old stop outdated; otherwise its button opens the battery settings of the app.
- Battery mode "Restricted" or ColorOS "deep optimization": background work and alarms are throttled. Shown as the `background` and `battery` checks.
- Data saver: no network in the background (`data` check).
- Exact alarms denied (possible only on Android 12 and 12L, newer versions grant them at install): collection falls back to inexact alarms and the watchdog, so runs may be up to ~15 minutes late (`alarms` check).
- "Pause app activity if unused": Android revokes permissions after months without opening the app (`unused` check).
- Health Connect background reading not granted: band data is read only while the app is open.

## Tests

```
go test ./...
```

Covers the work log rotation, delivery and heartbeat to a test server (including dropping a rejected payload, a server that answers after 22 s, retries, and a week-long stop arriving once and completely), decoding of exit descriptions, event parsing, batching and cursor handling, media and band lines, the collect-and-queue path of the mobile API (band records are queued once), the Health Connect state in snapshots, sessions and snapshots.

UI tests build on a fake bridge injected into the page, so no phone is needed:

```
cd frontend && npm install && npm run build
cd ../uitest && npm install && npx playwright test
```

The tests open the built page at 360, 390 and 412 px with scenarios for a healthy state, missing permissions, a delivery error with a queue, an empty day and very long application names. They check the status sentence and the rows of problems, every sub-page, system back (page, dialog, then leaving), polling intervals, touch targets of at least 48 by 48, no horizontal overflow, 130% text, the palette and type scale, the bundled font, and that technical English never reaches the screen. Set `UITEST_SHOTS` to a folder to save screenshots and `UITEST_CHROMIUM` to use an installed browser instead of the Playwright one.
