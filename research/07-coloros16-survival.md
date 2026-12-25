# Surviving in the background on ColorOS 16

Target: OnePlus 13T (PKX110), ColorOS 16 China, Android 16, targetSdk 36. Researched 2026-12-24.
Nothing here was tried on the phone. `$PKG` is the applicationId of the app.

Confidence marks:

- `[AOSP]` read in the `android16-release` source. ColorOS may behave differently.
- `[DEX]` read by third parties in decompiled ColorOS code. Not re-checked here.
- `[FIELD]` reported from devices by two or more unrelated people.
- `[GUESS]` inference, or a single unconfirmed report.

## Bottom line

- No setting available without root is shown to make a third-party app unkillable. One field report was killed with every switch on. `[GUESS]`
- The reachable goal is rare kills, revival within about 15 minutes and no lost data.
- Revival depends on the vendor "Auto launch" switch. Without it the ColorOS startup manager refuses to start the dead process. `[DEX]` `[FIELD]`
- A lost battery exemption and "shifting" exact alarms are one event, not two. `[AOSP]`
- A kill does not lose journal data: events are backfilled for 7 days. Media sessions and live reactions are lost while the process is dead.

## What `o-kill(N)` and `o-stop(N)` mean

- The killer is Athena (`com.oplus.athena`, system uid, persistent). `[DEX]`
- `o-kill` is a plain process kill. `o-stop` is a force stop, which puts the package into the stopped state. Both arrive as `REASON_OTHER` with subreason `2000 + N`. `[DEX]`, subreason 2040 also seen in one field report.
- `N` is the clear type, one per caller. `40` is a swipe from recents (`com.oplus.recents`, `SwipeUpClearAction`, config `swipeup_forcestop_clear`). `[DEX]`
- `N = 2`: meaning not found. Other codes seen in public telemetry without any explanation: 35, 72, 2006, 4008, 4010, 4012, 4014.
- `o-kill(2)` shortly after a game was launched points to a memory or game related clear. `[GUESS]`
- The number is already in `ApplicationExitInfo.getDescription()`, so the app can parse it.

## Which clears spare an app

Swipe from recents:

- A locked card is not cleared, although the card still disappears. ColorOS 15 and 16 (Athena 5.3.0, 6.0.1) `[DEX]`
- On ColorOS 17 the same lock, Auto launch or "Allow background activity" turns a force stop into a plain kill. `[DEX]`
- A foreground service does not protect. `[DEX]`
- An app with a home screen widget, a live wallpaper or an input method is skipped (`cc_skip_widget=true`). Single analysis of ColorOS 17.0.1 China, not tested on a device. `[DEX]`
- Since the observed swipe ended in `o-kill` and not `o-stop`, one of the softening conditions was probably already on. `[GUESS]`

Memory and battery clears (ColorOS 17 analysis, `[DEX]`):

- Most memory clears skip apps with a widget, VPN, Bluetooth or audio.
- `abnormal_memory*` and excessive memory clears skip nothing.
- Only `ai_battery_adaptive_clear` skips foreground service apps.
- After an Athena memory release, restarts of that app are refused for 5 minutes.
- Osense memory kills treat a third-party foreground service without audio, GPS, recording or traffic as killable.

Other mechanisms:

- OGuard can force-stop an app that holds a wake lock for long. A foreground service is no excuse. The app takes no wake lock of its own. `[DEX]`
- The Hans freezer on China builds gives a foreground service no protection. "Allow background activity" keeps the app unfrozen in normal scenes but not in the night deep-doze scene (00:00-06:00 in the bundled config). An alarm thaws a frozen app. `[DEX]`

## Why nothing restarts the app

- `OplusAppStartupManager` gates cold starts. Without Auto launch a dead third-party app is not started by `BOOT_COMPLETED`, `MY_PACKAGE_REPLACED`, alarm broadcasts, `START_STICKY` or a notification listener rebind. `[DEX]`
- Field logs show it refusing starts by broadcast, content provider and service bind (`prevent start ...`). `[FIELD]`
- After `o-stop`, AOSP also cancels pending intents and withholds boot broadcasts until the user brings the app back. `[AOSP docs]`
- A persisted 15 minute job did restore a process after `o-kill` in one report that had Auto launch on. `[GUESS]`
- The observed hours of silence after `o-kill` (no stopped state expected) suggest Auto launch was not in effect then. `[GUESS]` Check with `adb logcat | grep OplusAppStartupManager`.

## Why the battery exemption can disappear

- `canScheduleExactAlarms()` is true for every app on the device idle allowlist. Leaving the list removes the exemption and the exact alarms together. `[AOSP]` `AlarmManagerService.isExemptFromExactAlarmPermissionNoLock`
- Without an exact alarm the delivery also carries no permission to start a foreground service from the background (`mOptsWithoutFgs`), so revival paths fail one after another. `[AOSP]`
- AOSP drops the entry by itself only on full uninstall, not on update or force stop. Any component with `DEVICE_POWER` can remove it. `[AOSP]` `DeviceIdleController`
- `com.oplus.battery` has its own per-app mode: Allow adds the app to the Doze list, Prohibit removes it, Intelligent (default) restores the default list. Sideloaded apps default to Prohibit. The AOSP "ignore battery optimizations" dialog does not change the vendor lists. ColorOS 17 analysis, the last point inferred by its author. `[DEX]` `[GUESS]`
- OnePlus reverting the setting on its own is a long-standing community report. `[FIELD]`
- Which of these happened on this phone is unknown.

A trap for later: a companion device association makes `CompanionExemptionProcessor` call `removeFromPermanentAllowList` whenever the device goes away or the package is updated. That is the same list the user grant lives in. `[AOSP]`

## System bindings as a way back

- `NotificationListenerService` (already used): AOSP rebinds it even after a force stop. ColorOS needs Auto launch. Keep it, do not count on it. `[AOSP]` `[DEX]`
- `CompanionDeviceService` with the wrist band: AOSP binds while the device is present and rebinds 10 s after death. The allowlist entry requires `REQUEST_COMPANION_RUN_IN_BACKGROUND` and presence, and is removed on absence (see the trap). ColorOS behaviour unknown. `[AOSP]` `[GUESS]`
- Home screen widget: `APPWIDGET_ENABLED` passes the startup manager, `APPWIDGET_UPDATE` does not. Its value is sparing the app from clears, and a tap as a user action that may start the service. `[DEX]`
- Another app of the same owner (all signed with one certificate): in AOSP a service start, bind or provider access removes the stopped state. A broadcast does not reach a stopped app. On ColorOS 16 the cold start of a provider asked for by an ordinary app is refused unless the target is on the vendor protect list or the pair is on the "associated launch" list; service starts and binds are expected to be gated the same way. `[AOSP]` `[DEX]` `[GUESS]`
- Device owner: AOSP ignores force stop requests for packages set with `setUserControlDisabledPackages`. Provisioning needs a phone with no accounts. Whether Athena goes through the guarded path, and whether the startup manager cares, is unknown. `[AOSP]` `[GUESS]`
- Quick settings tile: bound while the panel is visible, so it is at most a manual button. Not verified. `[GUESS]`
- VPN service: one VPN slot per phone, conflicts with any VPN in use. Not verified as a reviver. `[GUESS]`
- `setAlarmClock`, geofences: delivered as pending intents, expected to meet the same startup gate. Not verified. `[GUESS]`
- FCM needs reachable Google services (see `02-oneplus-coloros.md`). OPPO push needs vendor registration and was not studied. Sync adapters were not studied.

## One-time actions from a computer

- `adb shell dumpsys deviceidle whitelist +$PKG` works on ColorOS 17 `[GUESS]`. AOSP keeps it across reboot and update `[AOSP]`. The vendor battery mode may rewrite it `[GUESS]`.
- `adb shell am set-standby-bucket $PKG active` is accepted but reverted by a reboot on ColorOS 16.0.5 `[GUESS]`. Allowlisted apps do not need it.
- `adb shell appops set $PKG RUN_ANY_IN_BACKGROUND allow` fails on ColorOS 16 and 17: uid 2000 lacks `MANAGE_APP_OPS_MODES` `[FIELD]`. A developer option "Disable permission monitoring" is said to lift this `[GUESS]`.
- Auto launch and background activity cannot be set from adb: their providers need signature permissions. `[GUESS]` (one device test)
- `adb shell cmd companiondevice associate 0 $PKG <MAC>` exists in AOSP `[AOSP]`. Read the trap above first.
- `adb shell dpm set-device-owner $PKG/<AdminReceiver>` needs an admin receiver in the app and no accounts on the phone. `[AOSP]`
- `adb shell pm disable-user --user 0 com.oplus.athena` succeeded on one ColorOS 15 phone and stopped kills on an older one. It removes memory management for the whole phone, may break battery handling, may be protected on ColorOS 16 and may be undone by an update. Not recommended. Undo: `adb shell pm enable com.oplus.athena`. `[GUESS]`
- No `settings put` key that stops the kills was found.

## Recommendations for the app, by value

1. Declare `android.permission.USE_EXACT_ALARM` (granted at install), keep `SCHEDULE_EXACT_ALARM` with `android:maxSdkVersion="32"`. Exact alarms and the foreground service start that comes with them no longer depend on the allowlist. `[AOSP]`
2. Add a home screen widget: an `AppWidgetProvider`, its `appwidget-provider` XML, a manifest receiver, a refresh on every cycle, a tap that restarts collection, `requestPinAppWidget` from the permissions screen and a check through `getAppWidgetIds`. Verify on the phone that a swipe leaves no exit record before relying on it. `[DEX]`
3. Let the owner's other apps start the collector while they are on screen: export the service behind a `signature` permission and call `startForegroundService` from their `onResume`. A visible caller may start it. ColorOS may refuse it unless "associated launch" is allowed, so test before relying on it. `[AOSP]` `[GUESS]`
4. Diagnostics: parse `o-kill`/`o-stop` and `N`, and send with the heartbeat `UsageStatsManager.getAppStandbyBucket()`, `PackageInfo.lastUpdateTime`, boot time and the moment the exemption flipped. This is the only way to learn what removes it.
5. Keep what exists: foreground service, 10 minute exact alarm, persisted 15 minute job, boot and package replaced receiver, notification listener.
6. Experiments only, each with a real cost: companion association, device owner.

## Actions only the person can do

Menu names differ between builds and were taken from third-party guides, not from this phone.

1. Settings > Apps > App management > Focus > Battery usage: "Allow auto launch" (on some builds the list is Settings > Apps > Auto launch).
2. Same page: "Allow background activity". Prefer this vendor switch to the AOSP dialog.
3. Recent apps: open the menu above the Focus card (or pull the card down) and lock it.
4. Once the widget exists, place it on a home screen.
5. If the page has "associated launch", allow it. Needed for recommendation 3.
6. App info: turn off "Pause app activity if unused".
7. Optional, affects night upload only: Settings > Battery > More settings > "Sleep standby optimization" off. It cuts the network at night, it does not kill apps. `[DEX]`

## Not worth doing

- Changing the foreground service type or adding a second notification.
- Silent audio or location keep-alive: battery cost, watched by OGuard.
- More alarms or WorkManager: they meet the same startup gate.
- The AOSP battery dialog alone.
- VPN, accessibility service (rejected in `05-accessibility-alt.md`), FCM, a live wallpaper or keyboard.

## How to verify on the phone

- `adb shell dumpsys activity exit-info $PKG`
- `adb logcat -v time | grep -E "OplusAppStartupManager|OplusClearSystemService|am_kill"`
- `adb shell dumpsys package $PKG | grep stopped=`
- `adb shell dumpsys deviceidle whitelist | grep $PKG`
- `adb shell am get-standby-bucket $PKG`

Test one change at a time: swipe the card, use a heavy game for some minutes, then read the exit record.

## Not found or not verified

- Meaning of clear type 2 and any game mode rule.
- Any official OPPO or OnePlus document on these rules.
- Widget protection and battery modes on ColorOS 16 (only the ColorOS 17 analysis).
- The exact China menu strings.
- Whether the startup manager gates `JobScheduler` jobs.

## Sources

ColorOS internals and field reports:

- https://github.com/mygodccl/coloros-swipe-clean-os15 (docs/references.md, docs/decisions.md)
- https://github.com/swiftycode256/fcmheartbeat (AGENTS.md, ColorOS 17 findings)
- https://github.com/SecretLUL/termux-coloros-watchdog
- https://github.com/said-byte/PhoneDoctor
- https://github.com/beebom-team/android-debloat-prompt/blob/main/docs/TESTED.md
- https://github.com/LokmenoWer/nufe-kebiao/pull/17
- https://github.com/AYssu/ZakoCoder/issues/50
- https://github.com/botiverse/mobile/pull/6690
- https://github.com/botiverse/hands/pull/1174
- https://github.com/byteharbor-k2/Secure-3C-Device/blob/main/docs/03-app-management/Chapter_1/1_debloat-main-system.md
- https://forum.aidlux.com/t/topic/71959
- https://dontkillmyapp.com/oneplus and https://dontkillmyapp.com/oppo
- https://llcloud.app/guides/stop-oppo-realme-killing-apps/
- https://adguard.com/kb/adguard-for-android/solving-problems/background-work/

Android:

- https://developer.android.com/about/versions/15/behavior-changes-all
- https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start
- https://developer.android.com/develop/connectivity/bluetooth/companion-device-pairing

AOSP, all under https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android16-release/

- apex/jobscheduler/service/java/com/android/server/alarm/AlarmManagerService.java
- apex/jobscheduler/service/java/com/android/server/DeviceIdleController.java
- services/companion/java/com/android/server/companion/CompanionExemptionProcessor.java
- services/companion/java/com/android/server/companion/CompanionDeviceManagerService.java
- services/companion/java/com/android/server/companion/CompanionDeviceShellCommand.java
- services/companion/java/com/android/server/companion/devicepresence/CompanionAppBinder.java
- services/core/java/com/android/server/am/ActiveServices.java
- services/core/java/com/android/server/am/ContentProviderHelper.java
- services/core/java/com/android/server/am/ActivityManagerService.java
- services/core/java/com/android/server/notification/NotificationManagerService.java
- services/devicepolicy/java/com/android/server/devicepolicy/DevicePolicyManagerService.java
- core/res/AndroidManifest.xml
