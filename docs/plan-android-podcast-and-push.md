# Plan: Android Podcast Suite & Lightweight Native Push

## Goal

Add two high-value native capabilities to the Android thin client (`android/`) while keeping the web client (`client/`) as the UI source of truth and adding minimal backend surface (`server-go/`):

1. **Podcast Suite (Media3):** transparent streaming disk cache, ExoPlayer skip-silence, and service-owned sleep timer with fade-out.
2. **Lightweight Native Push Notifications:** stateless read-only server endpoint (`GET /api/notifications/since`) + Android `WorkManager` periodic poll (15 min) + native notifications deep-linking into `MainActivity` (`openArticle`), wired directly into the existing `FeedsPanel` per-device toggle.

## Key Design Decisions & Trade-offs

### 1. Podcast Audio Cache (`SimpleCache` + `CacheDataSource`)

- **Why transparent write-through cache instead of a download manager:** No new UI, no storage-management screen, and it solves 80% of commute pain (subway/tunnel dropouts and repeated chapter seeks hitting local disk).
- **Implementation:** Process-wide singleton `PodcastCache` wrapping Media3 `SimpleCache` at `<cacheDir>/podcast_audio` with `LeastRecentlyUsedCacheEvictor(300 MB)` and `StandaloneDatabaseProvider`. Wrap `OkHttpDataSource.Factory` in `CacheDataSource.Factory` with `FLAG_IGNORE_CACHE_ON_ERROR` so disk pressure or cache corruption silently falls back to direct streaming without breaking playback.

### 2. Skip Silence & Sleep Timer (Service-Owned State via `MediaSession` Extras)

- **Skip silence:** Native `exoPlayer.skipSilenceEnabled`, persisted in `SharedPreferences` (`PodcastPrefs`) and restored in `PodcastPlaybackService.onCreate()`.
- **Sleep timer:** Owned inside `PodcastPlaybackService` (never JS `setTimeout`, which freezes when the screen locks). Modes: `off`, `duration` (15 / 30 / 60 min), `end_of_episode`. Uses `SystemClock.elapsedRealtime()` (immune to wall-clock adjustments); during the final 3 seconds of a timed countdown, linearly fades volume down to `0.05f`, pauses playback, restores volume to `1.0f`, and resets mode to `off`. Pausing, stopping, or resuming always guarantees `exoPlayer.volume = 1.0f`.
- **State sync (`Service → MainActivity → Web`):** Publish `skipSilence`, `sleepTimerMode`, and `sleepTimerEndElapsedMs` via `MediaSession.setSessionExtras(...)`, observed in `MainActivity` through `MediaController.Listener.onExtrasChanged` and included in `onAudioState` snapshots (computing `sleepTimerRemainingSec` on each push). Survives Activity recreation and cold re-attach.
- **Web UI (`PodcastPlayer.tsx`):** Render a compact native-only control strip (only when `engine.isNative === true`) with a Skip Silence toggle and a single-tap Sleep Timer cycler (`关闭 → 15分 → 30分 → 60分 → 本集结束 → 关闭`). Desktop and iOS PWA UI stay completely untouched.

### 3. Lightweight Native Push (`GET /api/notifications/since` + `WorkManager`)

- **Why stateless server + client watermark:** Avoids GMS/FCM dependencies (critical on Chinese OEM ROMs), adds zero database tables/migrations, and does not interfere with `feeds.last_notified_ts` (which belongs to the server's Web Push poller).
- **Backend endpoint (`GET /api/notifications/since?after=<unix_ms>`):**
  - Mounted on `mountAPIRoutes` (session-cookie gated on public router, open on loopback).
  - Read-only query over active, push-enabled feeds (`push_enabled = 1 AND COALESCE(archived, 0) = 0`), selecting up to `push.MaxPerFeed` (3) articles per feed with `pub_ts > effectiveAfter AND pub_ts <= now` (same future-timestamp bound as Web Push).
  - Clamps `effectiveAfter` to at least `now - 24h` so a device returning after days offline never gets flooded with stale articles. Missing/invalid/non-positive/`> now` `after` returns empty `items` + `serverTime` so clients can seed their initial watermark cleanly without replaying history.
  - Returns `{ items: [{ id, feedId, feedName, title, titleZh, pubTs }], serverTime }` ordered oldest-first (capped at 15 total per response so enabling many busy feeds at once stays calm). Prefers `titleZh` on display when present.
- **Android worker (`NotificationPollWorker`):**
  - Scheduled via `WorkManager` `PeriodicWorkRequest` (15-minute interval, `NetworkType.CONNECTED`).
  - Uses WebView's `CookieManager` session cookie (same pattern as `ProgressReporter`).
  - **Overlap window + local dedup:** Queries `after = max(enabledAtMs, watermarkMs - 30min)` and filters out a bounded ring of the last 200 notified `articleId`s stored in `SharedPreferences`. This prevents late-polled articles from one feed from being missed when another feed's newer article advances the global watermark, while guaranteeing no duplicate notifications.
  - **Watermark advancement:** Advances `watermarkMs` only from the max `pubTs` of returned items (never raw wall clock on empty polls).
  - **Foreground suppression:** Tracks `MainActivity` foreground state; if a poll fires while the user is actively reading in the app, records seen IDs and advances watermark silently without popping redundant banners.
  - **Notification style:** One independent notification per article (no summary/unread count), channel `"订阅更新"`, tapping launches `MainActivity` with `EXTRA_ARTICLE_ID` (unique `requestCode = id.hashCode()` per article so PendingIntents do not overwrite each other).
- **Web integration (`FeedsPanel.tsx` & `client/src/lib/push.ts`):**
  - Extend `FeedOverflowNativeBridge` with optional methods `getNativePushEnabled()`, `setNativePushEnabled(enabled)` and callback `window.__foNative.onNativePushState(enabled, error?)`.
  - When the native push bridge is present, `push.ts` treats push as supported and routes `currentSubscription` / `ensureSubscribed` / `unsubscribeDevice` through the bridge (awaiting Android 13+ `POST_NOTIFICATIONS` permission resolution asynchronously via `onNativePushState`).
  - Users toggle this device's native notifications and per-feed bells in the exact same `FeedsPanel` UI as Web Push.

## Concrete Steps

1. **Backend (`server-go/`):**
   - Add `store.PushArticle` and `store.PushArticlesSince(...)` in `internal/store/push.go` + unit tests in `internal/store/push_test.go`.
   - Add `GET /api/notifications/since` in `internal/httpapi/push.go` + route registration in `internal/httpapi/httpapi.go` + handler tests in `internal/httpapi/push_test.go`.
2. **Android (`android/`):**
   - Add `androidx-media3-database` and `androidx-work-runtime-ktx` to `gradle/libs.versions.toml` and `app/build.gradle.kts`.
   - Add `PodcastCache.kt`, `PodcastPrefs.kt`, `SleepTimerState.kt`, and integrate cache, skip-silence, sleep timer (with fade-out + session extras) into `PodcastPlaybackService.kt`.
   - Add `NativePushPrefs.kt`, `NotificationPollLogic.kt`, `NotificationPollWorker.kt`, `NotificationScheduler.kt`.
   - Wire new bridge methods, `MediaController.Listener.onExtrasChanged`, permission callback for native push, foreground tracking, and schedule self-healing in `NativeBridge.kt` and `MainActivity.kt`.
   - Add JVM unit tests (`SleepTimerStateTest.kt`, `NotificationPollLogicTest.kt`).
3. **Web (`client/`):**
   - Update `client/src/lib/nativeBridge.ts` and `client/src/lib/audioEngine.ts` with `skipSilence` / `sleepTimer` and native push methods/callbacks (optional-chained for backward compatibility with older APKs).
   - Update `client/src/components/PodcastPlayer.tsx` with the native-only Skip Silence and Sleep Timer controls (adhering strictly to `styleScale.test.ts` tokens/spacing).
   - Update `client/src/lib/push.ts`, `client/src/components/FeedsPanel.tsx`, and `client/src/App.tsx` so Android native push integrates seamlessly into the device bar and feed bells.
   - Add/update client unit tests (`audioEngine.test.ts`, `nativeBridge.test.tsx`, `push` tests).
4. **Verification:**
   - `cd server-go && make check`
   - `npm run fmt && npm run lint:fix && npm run fmt:check && npm run lint`
   - `cd client && npm run typecheck && npm test && npm run build`
   - `cd android && ./gradlew testDebugUnitTest assembleDebug`

## Risks & Gotchas

- **`SimpleCache` single-instance rule:** Opening a second `SimpleCache` on the same directory throws immediately; `PodcastCache` must be an application-scoped singleton never released on `Service.onDestroy()` (the process may restart the service).
- **Sleep timer volume reset:** Fade-out mutates `exoPlayer.volume`; every pause, seek/play, episode switch, stop, or timer cancel must cancel the fade runnable and restore `volume = 1.0f`.
- **Android `PendingIntent` collision:** Using a fixed `requestCode` for article update notifications causes all stacked notifications to open the last article; use `articleId.hashCode()` as both notification ID and `PendingIntent` request code.
- **Backward compatibility:** Web client deploys immediately to `https://rss.royl.uk:8443` while an older APK might still be installed on a phone; all new bridge calls in `client/` must feature-detect (`typeof bridge.audioSetSkipSilence === 'function'`, `typeof bridge.getNativePushEnabled === 'function'`).
- **OEM WorkManager throttling:** Android's minimum `PeriodicWorkRequest` interval is 15 minutes and OEMs may defer jobs during Doze; this is accepted as the explicit trade-off for a zero-GMS, zero-daemon lightweight implementation.

## Outcome

### What Shipped

- **Backend (`server-go/`):**
  - `server-go/internal/store/push.go` — `NotificationItem` and `PushArticlesSince` (windowed per-feed cap of 3, total cap of 15, future-timestamp guard `pub_ts <= now`, active push-enabled feeds only, oldest-first ordering, no `content` column selected).
  - `server-go/internal/httpapi/push.go` & `httpapi.go` — read-only `GET /api/notifications/since?after=<ms>` with 24h max lookback clamp and empty-list seed behavior when `after` is absent/invalid/ahead of server time.
  - Unit tests in `server-go/internal/store/push_test.go` and `server-go/internal/httpapi/push_test.go`.
- **Android Thin Client (`android/`):**
  - **Podcast Suite:**
    - `PodcastCache.kt` — process-scoped 300 MB LRU `SimpleCache` (`StandaloneDatabaseProvider`) wrapped in `CacheDataSource.Factory` with `FLAG_IGNORE_CACHE_ON_ERROR`.
    - `PodcastPrefs.kt` — persists `skipSilence` across restarts.
    - `SleepTimerState.kt` — monotonic `elapsedRealtime` timer state machine (`off`, `duration`, `end_of_episode`) with 3-second linear volume fade-out.
    - `PodcastPlaybackService.kt` — integrates caching data source, `exoPlayer.skipSilenceEnabled`, sleep timer tick + fade-out + guaranteed volume reset, and broadcasts state via `MediaSession.setSessionExtras`.
  - **Lightweight Native Push:**
    - `NativePushPrefs.kt` — stores enabled state, `enabledAtMs`, `watermarkMs`, and a 200-item `seenIds` ring in `SharedPreferences`.
    - `NotificationPollLogic.kt` — pure JVM poll reconciliation (30-minute overlap window, dedup, monotonic watermark, `titleZh`-first display).
    - `NotificationPollWorker.kt` & `NotificationScheduler.kt` — 15-minute `WorkManager` periodic job (`NetworkType.CONNECTED`), cookie-authenticated pull, foreground suppression (`AppVisibility`), per-article notifications with unique `PendingIntent` request codes opening `MainActivity` (`EXTRA_ARTICLE_ID`).
  - **Bridge & Activity (`NativeBridge.kt`, `MainActivity.kt`):**
    - Added `audioSetSkipSilence`, `audioSetSleepTimer`, `getNativePushEnabled`, `setNativePushEnabled`, `MediaController.Listener.onExtrasChanged`, Android 13+ `POST_NOTIFICATIONS` callback via `window.__foNative.onNativePushState`, foreground tracking, and startup WorkManager self-healing.
  - JVM unit tests: `SleepTimerStateTest.kt`, `NotificationPollLogicTest.kt` (added `org.json:json` test-only dependency so `JSONObject` executes cleanly outside Robolectric).
- **Web Client (`client/`):**
  - `client/src/lib/nativeBridge.ts` & `client/src/lib/audioEngine.ts` — feature-detected optional bridge methods (`supportsSkipSilence`, `supportsSleepTimer`, `hasNativePushBridge`) for backward compatibility with older APKs.
  - `client/src/components/PodcastPlayer.tsx` — compact native-only Skip Silence toggle and Sleep Timer cycler (`关闭 → 15分 → 30分 → 60分 → 本集结束 → 关闭`).
  - `client/src/lib/push.ts` & `client/src/App.tsx` — transparently routes `FeedsPanel`'s per-device push toggle and per-feed bell opt-in through the Android native bridge when running inside the shell.
  - Unit tests updated/added in `audioEngine.test.ts`, `nativeBridge.test.tsx`, `push.test.ts`.

### Deviations from Plan

- Added `testImplementation(libs.org.json)` in `android/app/build.gradle.kts` so `NotificationPollLogicTest` exercises real `org.json.JSONObject` parsing on pure JVM without pulling in Robolectric.
- `FeedsPanel.tsx` needed zero component changes: adapting `client/src/lib/push.ts` behind its existing 5-function API enabled both the device banner and per-feed bell toggles cleanly without breaking existing component tests.

### Verification

- **Server:** `cd server-go && make check` (`gofmt`, `go vet`, `staticcheck`, `go test ./...`) — passed.
- **Client:** `npm run fmt:check`, `npm run lint`, `cd client && npm run typecheck`, `npm test` (23 files, 310/310 tests passed, including `styleScale.test.ts`), `npm run build` — passed.
- **Android:** `cd android && ./gradlew testDebugUnitTest assembleDebug` (18/18 unit tests passed, `android/app/build/outputs/apk/debug/app-debug.apk` built cleanly).

### High-Leverage Follow-up Ideas

- **Release signing & install script:** add `scripts/build-android.sh` for signed release APKs so upgrades preserve cookies and WebView storage.
- **Wire existing `share()` and `openServerSettings()` bridges:** expose article native share in `ArticleReader` and server URL switcher in `SettingsModal` when `isNativeAndroid()`.
- **Battery optimization shortcut (OEM ROMs):** add a one-tap link in settings to exempt background podcast playback / `WorkManager` polling on HyperOS / OriginOS / ColorOS.

