# Getting sleep and workouts from a Xiaomi Smart Band 11 without daily actions

Target: Smart Band 11 (M2616B1), Mi Fitness (`com.xiaomi.wearable`), OnePlus phone on ColorOS 16, Android 16, app targetSdk 36. Researched 2026-12-25. Nothing here was tried on the phone or the band.

Confidence marks:

- `[SRC]` read in the primary source (code, tracker, official page).
- `[SNIP]` seen only as a search-result excerpt; the page itself was not read.
- `[OWN]` observed in this project.
- `[GUESS]` inference.

## Bottom line

- **Recommended:** keep Mi Fitness as the reader of the band and Health Connect as the transport, and remove the human from the loop: give Mi Fitness its background rights once, then let the phone app start Mi Fitness itself while the screen is off, and verify every attempt by the Health Connect write time. It is the only path where delivery has been seen on this phone, it loses nothing, and it works with today's band firmware.
- **Backup:** Gadgetbridge connected to the band directly, with the phone app triggering the sync by intent. Not usable yet: no released or nightly Gadgetbridge parses Band 11 sleep.
- **Optional probe, not a base:** reading the Xiaomi cloud from the server. It helps only if Mi Fitness uploads in the background while not writing to Health Connect. Nobody has shown that either way.
- **Not useful:** Strava, Health Sync, Google Health, OHealth. None of them talks to this band for sleep.

The open question behind every Mi Fitness path: does Mi Fitness pass band data on without being opened once it is allowed to run? `[OWN]` So far Health Connect write times coincide with Mi Fitness being opened, on a phone where its background rights were not confirmed.

## 1. Direct connection to the band

### Gadgetbridge support

- Initial Smart Band 11 support is in release 2026.11.0 (2026-11-03); the latest release is 2026.11.1 (2026-11-07). `[SRC]` [releases](https://codeberg.org/Freeyourgadget/Gadgetbridge/releases)
- Added by [PR #7054](https://codeberg.org/Freeyourgadget/Gadgetbridge/pulls/7054) (merged 2026-10-15): the Band 10 coordinator with another name pattern. Xiaomi protobuf family, Bluetooth Classic (SPP), Xiaomi auth key, marked experimental. `[SRC]` [device page](https://gadgetbridge.org/gadgets/wearables/xiaomi/)

### Sleep is not parsed

- Current Band 11 firmware (4.100.179, 4.200.055, 4.200.086) sends sleep files in format version 6. `SleepDetailsParser` on `master` (checked 2026-12-25) handles versions 1 to 5 and returns "Unknown sleep details version 6". `[SRC]`
- Reports: [#7375](https://codeberg.org/Freeyourgadget/Gadgetbridge/issues/7375) (open, 2026-11-19), [#7680](https://codeberg.org/Freeyourgadget/Gadgetbridge/issues/7680) (open, 2026-12-19). `[SRC]`
- Fixes in review: [#7272](https://codeberg.org/Freeyourgadget/Gadgetbridge/pulls/7272) (open, updated 2026-12-19; a Band 11 tester reported on 2026-12-15 that stage minutes equal the band's own totals) and [#7523](https://codeberg.org/Freeyourgadget/Gadgetbridge/pulls/7523) (open). Neither is merged, so no nightly has it. `[SRC]`
- Raw files are kept and Gadgetbridge can reprocess them later, so nights fetched before the fix are recoverable. `[SRC]` changelog 2026.11.0, `[GUESS]` for Band 11 v6 specifically

### Workouts and the rest

- Freestyle workouts arrive as summary version 12 and were stored with zero duration; fixed by [#7647](https://codeberg.org/Freeyourgadget/Gadgetbridge/pulls/7647) (merged 2026-12-18), nightly only until the next release. `[SRC]`
- Steps and heart rate sync. A China NFC unit shows zero per-minute steps ([#7450](https://codeberg.org/Freeyourgadget/Gadgetbridge/issues/7450)), another unit does not. `[SRC]`

### Auth key without root

- Pair with Mi Fitness first, then take the key. Options: [Xiaomi-cloud-tokens-extractor](https://github.com/PiotrMachowski/Xiaomi-cloud-tokens-extractor) (password or QR login to the Xiaomi account), or the Mi Fitness log files under `Android/data/<package>/files/log/`. The Zepp watchface method does not apply to this band. `[SRC]` [pairing page](https://gadgetbridge.org/basics/pairing/huami-xiaomi-server/), [#7524](https://codeberg.org/Freeyourgadget/Gadgetbridge/issues/7524)
- Unpairing in Mi Fitness or resetting the band invalidates the key. `[SRC]`

### What is lost in Mi Fitness

- Gadgetbridge asks to remove every permission of the vendor app or uninstall it, because both compete for one connection. `[SRC]`
- With it go Mi Fitness history updates and cloud backup, firmware updates, its watch face store, its third-party sync and NFC features. `[GUESS]`

### Getting the data into our app

- Health Connect export: sleep sessions, exercise sessions, heart rate and more. "Sync after device sync" is off by default. `[SRC]` [Health Connect page](https://gadgetbridge.org/basics/integrations/health-connect/)
- Automatic fetch runs only on screen unlock, with a screen lock set and a minimum interval. `[SRC]` [sync page](https://gadgetbridge.org/basics/features/sync), `GBAutoFetchReceiver.java`
- Intent API: `nodomain.freeyourgadget.gadgetbridge.command.ACTIVITY_SYNC` starts a fetch with no window; `...action.ACTIVITY_SYNC_FINISH` is broadcast when enabled; `...command.TRIGGER_DATABASE_EXPORT` exports the database. Each needs its own switch under Developer options, Intent API. The finish broadcast is implicit, so it needs a receiver registered at run time. `[SRC]` [intents](https://gadgetbridge.org/internals/automations/intents), `IntentApiReceiver.java`, `GB.java`
- Reliability on ColorOS 16: a foreground service of type `connectedDevice`; the vendor guide asks for autostart, companion pairing and no battery optimisation. ColorOS still needs "Allow auto launch" (see `07-coloros16-survival.md`). `[SRC]` [background service](https://gadgetbridge.org/basics/topics/background-service/), `[GUESS]` for ColorOS

### Our own client

Possible, not worth it. It needs SPP framing, the key handshake, activity file transfer and a parser per file version, and follows every firmware change. Gadgetbridge code is AGPL-3.0, so reusing it changes this repository's licence. `[GUESS]` for the effort

### Another direct client

Notify for Xiaomi (closed source, ads and purchases, updated 2026-12-24) lists Band 11 and offers Health Connect sync (real time, hourly or daily). Its compatibility page says the official app must be uninstalled. Sleep quality on Band 11 is unverified. `[SRC]` [store listing](https://play.google.com/store/apps/details?id=com.mc.xiaomi1&hl=en), [compatibility](https://mibandnotify.com/xiaomi-mi-band/), [features](https://mibandnotify.com/features/)

## 2. Mi Fitness cloud

- There is no public API. `[SRC]`
- [mifit](https://github.com/Jenwein/mifit) 0.4.1 (PyPI, 2026-12-17): reads sleep with stage timeline, workouts, heart rate, steps and more. Login by QR code, no password. `[SRC]`
- [Mi-Fitness-Sync](https://github.com/kevinkwee/Mi-Fitness-Sync): workouts only; password login with captcha and e-mail or SMS 2FA. `[SRC]`
- [mi-fitness](https://github.com/MistEO/MiSDK) 0.2.0 (2026-03-21): reads sleep of accounts shared as "relatives". A second account on the server would then see only shared data. Workouts are not listed. `[SRC]`
- A protocol write-up names the regional hosts (`<region>.hlth.io.mi.com`), RC4-signed requests and file downloads for detailed night data. [habr](https://habr.com/en/articles/1057044/) `[SRC]`
- Token lifetime: the service token lives at least 22 hours (measured by mifit), "a few months" per the write-up. mifit renews it with the account `passToken`, lifetime unknown. A security confirmation may force a new login. `[SRC]`
- Risk: unofficial and against the spirit of the terms; the account can be rate limited or restricted. The stored `passToken` opens the whole Xiaomi account, not only health data. `[SRC]` mifit disclaimer
- Regions other than China are untested in mifit; the write-up covers only RU. Reachability from our server is not checked. `[SRC]`
- Whether Mi Fitness uploads to the cloud without being opened: no source found. Xiaomi's FAQ says that after the system removes the app, reopening it reconnects and syncs. `[SNIP]`

## 3. Making Mi Fitness deliver by itself

### Phone side

- Xiaomi asks to keep Mi Fitness running in the background and to allow autostart. `[SNIP]` [Band 10 FAQ](https://www.mi.com/my/support/faq/details/KA-592819/)
- ColorOS refuses to start a dead app without "Allow auto launch", including by alarm, broadcast, provider or service bind (`07-coloros16-survival.md`). `[SRC]` there
- Notification access, if granted to Mi Fitness, lets Android keep its listener bound and rebind it, which helps the process stay alive. `[GUESS]`
- "Pause app activity if unused" must be off: an app that now is never opened would be hibernated. `[GUESS]`
- Exact alarms or physical activity permission: nothing shows they affect band sync. `[GUESS]`

### Starting Mi Fitness from our app on Android 16

- Allowed from the background: a visible window, a system-sent PendingIntent such as a notification tap, or the user grant "Display over other apps" (`SYSTEM_ALERT_WINDOW`). A companion device association is not in the list. `[SRC]` [background starts](https://developer.android.com/guide/components/activities/background-starts)
- Full-screen intent: granted by default only to calling and alarm apps, launches only on a locked or dark screen. Not suited. `[SRC]` [limits](https://source.android.com/docs/core/permissions/fsi-limits)
- Companion device association: background run and foreground service starts, not activity starts. `[SRC]` [pairing](https://developer.android.com/develop/connectivity/bluetooth/companion-device-pairing)
- Accessibility service: ColorOS switches it off (`05-accessibility-alt.md`). Not suited.
- A blocked launch is silent: no exception, only a system log line. `[SRC]`
- ColorOS may add its own gate (background pop-up or associated-launch confirmation). Unknown. `[GUESS]`
- Whether an activity started behind the lock screen is enough for Mi Fitness to sync: unknown. `[GUESS]` A visible start is known to deliver. `[OWN]`

## 4. Other sources

- Strava: Mi Fitness can send workouts to it, workouts without GPS arrive without distance ([help page](https://support.strava.com/hc/en-us/articles/26507445436301-Mi-Fitness-and-Strava), 2026-09-18). No sleep. API access needs a paid subscription since June 2026 ([announcement](https://communityhub.strava.com/insider-journal-9/an-update-to-our-developer-program-13428)). Still depends on Mi Fitness syncing. `[SRC]`
- Health Sync: does not list Mi Fitness as a source ([site](https://healthsync.app/)). At best it relays what Mi Fitness already wrote. `[SRC]`
- Google Health or Fit: no direct connection to Xiaomi devices; they read what Mi Fitness wrote. `[SNIP]`
- OHealth: companion of OPPO and OnePlus wearables; no sign of Xiaomi band support. `[SNIP]`

## 5. Design that can be built without further input

Writing and emulator testing need nobody. Reaching the phone needs one APK install, and the silent launch needs one permission grant.

### Measurement first, no build needed

The server already receives Mi Fitness foreground intervals (usage events) and the modification time of every sleep and workout record; the heartbeat check `band_sync` carries the last band write. After the background settings are granted, any write outside a Mi Fitness foreground interval proves background delivery. Two days of data answer it.

### New object `BandSync`

Windows (configurable): after wake-up, after the planned workout, before the evening report. A window is satisfied when Mi Fitness wrote to Health Connect after the window opened.

Moments:

- `ACTION_SCREEN_OFF`, received by a receiver that `SamplerService` registers at run time.
- The last collection cycle of a window that is still unsatisfied, if the screen is off or locked.

Attempt:

- `startActivity` of the Mi Fitness launch intent with `NEW_TASK` and `NO_ANIMATION`.
- 90 seconds later (exact alarm, no wake lock): start the home screen only if the phone is still locked, then run `HealthSync.collect` with the steps and heart rate probe.
- Result is one of: delivered (band write time advanced), opened without data (an activity event of the band app, no write), no trace (neither: the start was blocked, or the activity was never resumed).

Limits: nothing is tried once new band data has arrived inside the current window. In the two hours after waking and from 21:00 to 22:00: at most two attempts, 45 minutes apart. Through the rest of the day after waking: once nothing new has arrived for two hours, and no more often than every two hours. Twelve attempts a day at most. No attempt when the permission is missing, the option is off, Mi Fitness is absent or was in front during the last 30 minutes, a call is active, or power saving is on. Never while the phone is unlocked.

Visible fallback, off by default and switched on only by the owner: after two silent failures in one window, on `ACTION_USER_PRESENT` show a notice, open Mi Fitness, and after 30 seconds return to the home screen if Mi Fitness is still in front.

The existing nudge (`BandNudge`) stays for the case where every attempt of a day failed.

Texts (to be written in the app's language): a permission row "Fetch band data by itself", with the missing state "Allow 'Display over other apps': Focus will open Mi Fitness while the screen is off so sleep and workouts arrive on their own"; the states "Opened at HH:MM, data arrived", "Opened at HH:MM, no data", "Mi Fitness did not open".

### Diagnostics to add to the health status

Band app package (`com.xiaomi.wearable` or the China build `com.mi.health`), last band write, last time Mi Fitness was in front, whether it holds an ongoing notification (seen by `MediaWatcher`), the last twenty-four attempts with window, mode and result.

### Files and size

- `android/app/src/main/java/dev/rychkov/phonefocus/BandSync.kt`, new, about 180 lines.
- `HealthSync.kt`: expose write and record times, accept both package names, diagnostics, about 30 lines.
- `SamplerService.kt`: screen receiver and cycle hook, about 25 lines.
- `Checks.kt`, `MainActivity.kt`: overlay permission row and its button, about 30 lines.
- `MediaWatcher.kt`: ongoing notification of the band app, about 10 lines.
- `AndroidManifest.xml`: `SYSTEM_ALERT_WINDOW`; `res/values/strings.xml`: about 8 strings.
- `frontend/src`: option switch, about 20 lines.

Emulator cases with a stand-in band app: no permission means no launch; screen off means one launch, a record written, home restored; never a launch while unlocked; limits hold. The emulator proves neither ColorOS behaviour nor real Mi Fitness sync.

### Gadgetbridge variant, when version 6 sleep is merged

Same windows. Replace the launch with a package-targeted `ACTIVITY_SYNC` broadcast, listen for `ACTIVITY_SYNC_FINISH`, and accept Gadgetbridge as a data origin. No overlay permission, nothing on screen. About 60 lines.

## 6. One-time steps for the person

Menu names differ between ColorOS builds and were not checked on the phone.

Recommended path:

1. Install the new build of the app.
2. Settings, Apps, Mi Fitness, Battery usage: allow auto launch and background activity.
3. Same page: turn off "Pause app activity if unused"; keep "Nearby devices" and the Health Connect write permissions for sleep, exercise, steps and heart rate.
4. In Mi Fitness: Health Connect on under third-party data; follow its own "background running" page on the device screen.
5. Recent apps: lock the Mi Fitness card and the app's card.
6. Optional: give Mi Fitness notification access.
7. In the app's permission screen, allow "Display over other apps". If the switch is greyed out: App info, menu, "Allow restricted settings".
8. Optional: turn off "Sleep standby optimisation" in battery settings.

Backup path, only when it is switched on: approve one QR login to read the auth key; install Gadgetbridge and add the band with the key; remove Mi Fitness without unpairing; enable Health Connect export with "sync after device sync" and the Intent API sync switches; give Gadgetbridge the same background rights.

Cloud probe: approve one QR login.

## Open questions, to be answered on the phone

- Does Mi Fitness write to Health Connect on its own with background rights?
- Does ColorOS let the overlay grant start Mi Fitness, and does a start behind the lock screen sync?
- Which Mi Fitness package is installed, and which Android version does the heartbeat report?
