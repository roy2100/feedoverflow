# Plan: Android Thin Client

## Goal

Build a thin Android app that embeds FeedOverflow's live mobile web UI inside an AndroidX `WebView`, while replacing the two capabilities mobile browsers break — **background podcast playback** and **system back gestures** — with native Android implementations, plus essential native-shell polish (edge-to-edge bars, Chrome Custom Tabs for external links, share integration, and resilient session/network handling).

No UI rewrite: the web app stays the single source of truth for layout, typography, state, and business logic, and deploying the server updates the Android app immediately.

## Key Design Decisions & Trade-offs

### 1. Placement: `android/` inside this monorepo (recommended default)

- **Why:** The web client (`client/`) and Android shell share a small JS↔Kotlin bridge contract (`window.FeedOverflowNative`). Keeping `android/` in the same repository lets bridge changes, protocol types, and web adapters land in one atomic commit — matching how `client/` and `server-go/` already evolve together.
- **Alternative:** A separate repository if you prefer isolated Android git history or CI; the bridge contract below works identically either way.

### 2. Stack: Pure Kotlin + AndroidX WebView + Jetpack Media3 (not TWA / Capacitor / Flutter)

- **Why not TWA (Trusted Web Activity)?** TWA cannot run a native `MediaSessionService` controlled by the page, cannot intercept system back gestures against React state (we deliberately deleted `history.pushState` in `docs/plan-drop-mobile-history.md`), and still suffers from browser-tab background audio suspension on OEM Android ROMs.
- **Why not Capacitor / React Native?** FeedOverflow already serves its UI live from `https://rss.royl.uk:8443`. Bundling static assets into an APK adds release friction and plugin churn for zero gain.
- **Chosen stack:** Minimal Kotlin project (`minSdk 26`, `targetSdk 35`), XML/View-based single `MainActivity` (no Compose overhead needed for one WebView + error overlay + tiny server-URL dialog), `androidx.media3` (`ExoPlayer` + `MediaSessionService`), `androidx.browser` (Chrome Custom Tabs), `OkHttp` (for background progress sync from the audio service).

### 3. Podcast Playback: Native `Media3` Service Behind a Web `AudioEngine` Adapter

WebView `<audio>` fails on Android as soon as the screen locks or the Activity backgrounds: no foreground service, broken `navigator.mediaSession`, no reliable Bluetooth/headphone controls, and a frozen JS event loop that stops syncing `/api/podcast-progress`.

- **Web side (`client/`):**
  - Introduce a thin `AudioEngine` abstraction (`client/src/lib/audioEngine.ts`) used by `App.tsx` and `PodcastPlayer.tsx`, replacing direct reads/writes of `audioRef.current` in `PodcastPlayer`.
  - `HtmlAudioEngine`: default implementation (desktop, iOS PWA, standard browsers) — preserves current `<audio>` + `useMediaSession` behavior verbatim.
  - `NativeAudioEngine`: activates only when `window.FeedOverflowNative?.audio` is injected. Forwards commands (`playEpisode`, `play`, `pause`, `seek`, `setSpeed`, `stop`) to Kotlin, subscribes to pushed state snapshots (`window.__foNative.onAudioState`), suppresses Web `useMediaSession` (avoids duplicate OS media controls), and mirrors native position ticks into `playbackProgress`'s in-memory map so "继续" badges stay fresh.
  - **Keep the `PodcastPlayer` mini-bar UI in Web** for Phase 1: zero duplicated styling, exact match with FeedOverflow's warm paper tokens, and chapter-timestamp clicks (`ArticleReader` → `onPlay(article, seconds)`) work automatically.
- **Android side (`android/`):**
  - `PodcastPlaybackService : MediaSessionService` with `foregroundServiceType="mediaPlayback"` and `ExoPlayer`.
  - Configured with:
    - `AudioAttributes` (`USAGE_MEDIA`, `CONTENT_TYPE_SPEECH`) + `handleAudioFocus = true` (auto-pause on calls, duck on navigation) + `setHandleAudioBecomingNoisy(true)` (auto-pause when Bluetooth/headphones disconnect).
    - `seekBackIncrementMs = 15_000`, `seekForwardIncrementMs = 15_000`, custom `-15s` / `+15s` notification buttons, lock-screen scrubber, Bluetooth AVRCP play/pause/skip.
    - Cross-protocol redirect support (`http` ↔ `https`) via `OkHttpDataSource` — fixes podcast enclosures whose tracking URLs (Podtrac/Megaphone) use `http://` and get blocked as mixed content in WebView.
    - **Native background progress sync:** While playing (especially when the Activity/WebView is backgrounded or killed), `PodcastPlaybackService` itself reports position to `POST /api/podcast-progress` every 15s and on pause/stop, and `DELETE /api/podcast-progress/:id` when within 20s of the end or on completion (matching `MIN_RESUME_SECONDS = 15` / `END_MARGIN_SECONDS = 20` in `client/src/lib/playbackProgress.ts`). It attaches the session cookie read from `CookieManager.getInstance().getCookie(serverOrigin)`.
    - **Re-hydration on Activity resume / cold reopen:** `MainActivity` connects a `MediaController` to `PodcastPlaybackService`. Once the WebView finishes booting, Kotlin pushes the active episode + playback state into `window.__foNative.onAudioState(...)` so the mini-player immediately reappears in sync.
    - **Notification tap:** Brings `MainActivity` to front (`singleTop`) and calls `window.__foNative.openArticle(episodeId)` — opens the episode's show notes in place without reloading the WebView.

### 4. Back Gesture: Push Navigation Depth to `OnBackPressedCallback` (No `history.pushState`)

Unlike iOS WebKit's history swipe-back, Android's system back gesture delivers a native Activity callback with zero browser-history coupling — preserving the `docs/plan-drop-mobile-history.md` invariant completely.

- **Synchronous gating (required for Android 14+ Predictive Back):** Android must know *before* a gesture starts whether the app will consume back or hand it to the launcher. Pulling asynchronously from JS inside `handleOnBackPressed` breaks Predictive Back.
- **Push model:**
  - Web computes `canGoBack = mobilePage !== 'feeds' || manage !== null || showSettingsModal || hasOpenOverlay` and pushes `window.FeedOverflowNative?.setCanGoBack(canGoBack)` inside a `useEffect`.
  - Kotlin keeps `onBackPressedCallback.isEnabled = canGoBack`.
  - When `canGoBack == true`: back gesture triggers `window.__foNative.onBack()`, which:
    1. If a modal is open (`ModalOverlay`), dispatches the same unwind logic as `Escape` (unwinds `ManageModal` sub-views before closing the modal).
    2. Else steps `article → list → feeds` via `navigateMobile(...)`, playing the existing 0.28s CSS slide + parallax animation cleanly.
  - When `canGoBack == false` (root `feeds` panel, no modal): Android natively handles the gesture (Predictive Back animation to home screen; background audio service keeps running untouched).
- **Phase 2 enhancement (optional):** On Android 14+, `OnBackPressedCallback.handleOnBackProgressed(BackEventCompat)` exposes live gesture progress (`0..1`) and cancellation — unlike iOS WebKit — which can drive interactive panel follow-through via a CSS custom property without history hacks.

### 5. Native Shell Polish (What Makes a WebView Feel Like an App)

| Area | Behavior | Why it matters |
|------|----------|----------------|
| **Edge-to-edge & insets** | `enableEdgeToEdge()`, light status/nav bar icons matching `--bg: #f5f2ee` (`#eeeae4` bottom when player visible), native root padding from `WindowInsetsCompat.Type.systemBars() \| ime()`. | Prevents status bar overlap on headers and gesture-bar overlap on `PodcastPlayer`; avoids CSS safe-area churn in `client/`. |
| **External links** | Same-origin stays in WebView; external `http/https` (including `target="_blank"` via `onCreateWindow`) opens in **Chrome Custom Tabs** tinted `#f5f2ee`; non-HTTP schemes delegate to `ACTION_VIEW`. | Prevents external blogs/YouTube from trapping the user inside WebView; shares Chrome login/cookies and returns cleanly on swipe-back. |
| **No `SwipeRefreshLayout`** | Deliberately omitted. | `FeedSidebar`, `ArticleList`, and `ArticleReader` use inner scroll containers, not `window.scrollY`, and already have explicit refresh buttons. Native pull-to-refresh fights inner scrolling. |
| **Native share (out & in)** | Outgoing: bridge `share(title, url)` (optional button or `navigator.share` fallback). Incoming: `ACTION_SEND` (`text/plain`) intent filter extracts a shared URL and invokes `window.__foNative.openAddFeed(url)` → opens `ManageModal` (`add-feed`) pre-filled. | One-tap subscribing from Chrome / X / Bilibili directly into FeedOverflow. |
| **OPML import / export** | Implement `WebChromeClient.onShowFileChooser` (for `<input type="file">`) + `DownloadListener` / bridge `saveFile(filename, mime, content)` for blob downloads. | Default WebView silently breaks OPML import and export in `ManageModal`. |
| **Auth & persistence** | `CookieManager.setAcceptCookie(true)`, `domStorageEnabled = true`, explicit `CookieManager.flush()` in `onPause()` and after page transitions. | Ensures the 30-day `HttpOnly; Secure; SameSite=Lax` `session` cookie survives abrupt process termination. |
| **Lifecycle & recovery** | `android:configChanges="orientation\|screenSize\|screenLayout\|keyboardHidden"` + `launchMode="singleTop"`; override `onRenderProcessGone` to recreate WebView without crashing the audio service; native offline/error screen with **Retry** + **Server URL** dialog (defaults to `https://rss.royl.uk:8443`). | Rotating/split-screen won't reload the page; subway disconnects show a clean retry screen instead of Chromium's error page. |
| **App icon** | Adaptive launcher icon generated from `client/public/pwa-maskable-512x512.png` / `favicon.svg`. | Visual continuity with the PWA. |

### 6. Honest Boundary on Push Notifications (Deferred to Phase 2)

Android `WebView` does **not** expose `PushManager` / Web Push (`pushBlocker()` returns `'unsupported'`). Unlike iOS home-screen PWAs or Android Chrome, WebView has no push daemon.

- **Phase 1:** Accepted as-is (`FeedsPanel` already handles `'unsupported'` gracefully). No fake or flaky polling baked in yet.
- **Phase 2 options (when desired):**
  - **Without Google Play Services (China-friendly):** Lightweight `WorkManager` periodic check (15–30 min) against a small `/api/notifications/since` endpoint, or UnifiedPush/ntfy integration.
  - **With GMS:** FCM token table + backend sender alongside VAPID.
  - Either way, notification taps will reuse the exact same `window.__foNative.openArticle(id)` bridge built in Phase 1.

## Bridge Contract (`window.FeedOverflowNative` & `window.__foNative`)

Keep the surface minimal, versioned (`bridgeVersion = 1`), and JSON-serialized so Kotlin `@JavascriptInterface` stays immune to type coercion quirks.

### Web → Android (`window.FeedOverflowNative`)

```ts
interface FeedOverflowNativeBridge {
  readonly version: number; // 1
  // Navigation
  setCanGoBack(canGoBack: boolean): void;
  // Audio (Media3)
  audioPlayEpisode(payloadJson: string): void; // { id, title, feedName, audioUrl, audioDuration, startAt, speed }
  audioPlay(): void;
  audioPause(): void;
  audioSeek(seconds: number): void;
  audioSetSpeed(speed: number): void;
  audioStop(): void;
  audioRequestState(): void; // called once web mounts, to re-attach an already-running playback service
  // Shell utilities
  share(title: string, url: string): void;
  saveTextFile(filename: string, mimeType: string, content: string): void;
  openServerSettings(): void;
}
```

### Android → Web (`window.__foNative`)

```ts
interface FeedOverflowNativeCallbacks {
  onBack(): void;
  onAudioState(state: {
    episode: { id: string; title: string; feedName: string; audioUrl: string; audioDuration: string } | null;
    isPlaying: boolean;
    isBuffering: boolean;
    position: number;
    duration: number;
    speed: number;
  }): void;
  openArticle(articleId: string): void;
  openAddFeed(url: string): void;
}
```

## Implementation Phases

### Phase 0: Local Android Toolchain Setup (Prerequisite)
- Currently this Mac has no JDK, Android SDK, `gradle`, or `adb` installed.
- Install JDK 17 (e.g. `brew install openjdk@17`), Android command-line tools (`brew install --cask android-commandlinetools` or Android Studio), SDK Platform 35 + Build-Tools + `platform-tools` (`adb`), and verify `adb devices` / `./gradlew assembleDebug`.

### Phase 1: Web Bridge & `AudioEngine` Refactor (`client/`)
1. Create `client/src/lib/nativeBridge.ts`: TypeScript types for `window.FeedOverflowNative`, safe feature detection (`isNativeAndroid()`), and registration helper for `window.__foNative`.
2. Create `client/src/lib/audioEngine.ts`: `AudioEngine` interface + `HtmlAudioEngine` (wrapping current `<audio>` logic) + `NativeAudioEngine` (delegating to `FeedOverflowNative`, pushing position updates to `playbackProgress` cache without duplicate network writes while native handles sync).
3. Update `client/src/App.tsx` and `client/src/components/PodcastPlayer.tsx` to talk to `AudioEngine` instead of raw `audioRef.current`:
   - Suppress `useMediaSession` when using `NativeAudioEngine`.
   - Call `audioRequestState()` once authed so a running background service re-hydrates `PodcastPlayer`.
   - Wire `setCanGoBack(...)` + `onBack()` (dispatches `Escape` when a modal is active, else steps `article → list → feeds`).
   - Wire `openArticle(id)` (reusing the existing push deep-link `open(id)` helper) and `openAddFeed(url)` (opens `ManageModal` with pre-filled URL).
4. Add unit tests (`client/src/__tests__/audioEngine.test.ts` + back-handler tests) and verify `npm test`, `npm run typecheck`, `npm run lint`, `npm run fmt:check` stay clean with zero regressions on desktop/iOS PWA.

### Phase 2: Android Thin Shell (`android/`)
1. Scaffold Gradle Kotlin DSL project at `android/` (`com.feedoverflow.app`, `minSdk 26`, `targetSdk 35`, ProGuard rules for `@JavascriptInterface`).
2. Implement `MainActivity` + `WebView` host:
   - Edge-to-edge `WindowInsets` handling matching `#f5f2ee` / `#eeeae4`.
   - `WebViewClient` (same-origin routing, Chrome Custom Tabs for external links, custom offline/error view + server URL preferences dialog, `onRenderProcessGone` recovery).
   - `WebChromeClient` (`onCreateWindow` → Custom Tabs, `onShowFileChooser` for OPML import).
   - `CookieManager` persistence + `flush()` lifecycle hooks.
   - `OnBackPressedCallback` wired to `setCanGoBack` / `onBack()`.
   - `ACTION_SEND` intent handling → `openAddFeed(url)`.
   - Adaptive launcher icon generated from `client/public/pwa-maskable-512x512.png`.

### Phase 3: Native Background Podcast Service (`android/`)
1. Implement `PodcastPlaybackService : MediaSessionService` with `ExoPlayer` + `OkHttpDataSource` (handles redirects and cleartext podcast enclosures safely).
2. Configure `MediaSession` metadata, `-15s` / `+15s` custom actions, audio focus, becoming-noisy listener, and notification tap `PendingIntent` → `MainActivity` (`EXTRA_ARTICLE_ID`).
3. Implement `ProgressReporter` inside the service: reads the session cookie for `serverOrigin` from `CookieManager`, posts `/api/podcast-progress` every 15s + on pause/stop, deletes on finish (within 20s of duration).
4. Connect `MainActivity` via `MediaController` to bridge `audio*` JS calls and push 500ms UI ticks (only while Activity is in foreground!) to `window.__foNative.onAudioState`.
5. Request `POST_NOTIFICATIONS` runtime permission on Android 13+ on first podcast play so the media notification and foreground service are visible.

### Phase 4: Verification & Release Packaging
1. **Functional test on physical Android device:**
   - Login persists across force-stop and reopen.
   - 3-panel navigation (`订阅源 → 列表 → 文章`) + modal sub-views unwind step-by-step on system edge-swipe back; root swipe exits to home screen.
   - Start podcast → lock screen → walk 5+ minutes → skip/pause via lock screen and Bluetooth earbuds → swipe app from recents (or let Activity be killed) → reopen app → `PodcastPlayer` re-syncs and SQLite `play_position` matches on desktop browser.
   - Tap a chapter timestamp in show notes → seeks native `ExoPlayer` immediately.
   - Tap an external article link → opens Chrome Custom Tab → swipe back returns to exact reader scroll position.
   - Share a URL from Chrome into FeedOverflow → opens `添加订阅源` pre-filled.
   - Import and export OPML cleanly.
2. Add signed release APK build instructions (`scripts/build-android.sh` or Gradle signing config via local `keystore.properties`, gitignored).

## Risks & Gotchas

- **Duplicate progress writes:** Both Web (`App.tsx`) and Android (`PodcastPlaybackService`) know how to call `/api/podcast-progress`. When `NativeAudioEngine` is active, **only Android** sends HTTP progress updates; Web only updates its local `positions` map from native ticks so "继续" labels stay accurate without double-posting.
- **Session expiry in background service:** If the 30-day session expires mid-episode, `ProgressReporter` receives `401`; treat silently as best-effort (never crash or stop playback — matching `playbackProgress.ts`'s philosophy).
- **Chinese OEM background killers (HyperOS / ColorOS / OriginOS):** Even a proper `FOREGROUND_SERVICE_MEDIA_PLAYBACK` can be aggressively killed if battery optimization is on. Surface a one-time hint or settings shortcut (`ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` / app info) only if needed, without nagging.
- **HTTP podcast enclosures on HTTPS app:** Android 9+ blocks cleartext HTTP globally by default. Configure `network_security_config.xml` carefully (allow cleartext for external audio hosts or general cleartext only if required by podcast feeds, while keeping the FeedOverflow server origin HTTPS in release builds).
- **WebView `evaluateJavascript` thread safety:** `@JavascriptInterface` runs on a background Binder thread; every `MediaController`, `WebView`, and `OnBackPressedCallback` mutation must hop back to the main looper (`runOnUiThread`).
- **Pre-existing `client/` style & lint rules:** Any small additions in `client/` must pass `styleScale.test.ts`, `oxlint`, `oxfmt`, and `tsc --noEmit`.

## Outcome

Implemented Phases 0–3 end-to-end and verified live on an Apple Silicon Android 15 emulator (`feedoverflow_pixel`, Pixel 7, `arm64-v8a`).

### What Shipped

- **Web Bridge & Audio Refactor (`client/`):**
  - `client/src/lib/nativeBridge.ts` — typed `window.FeedOverflowNative` / `window.__foNative` contract (`getVersion`, `webReady`, `setCanGoBack`, `audio*`, `share`, `saveTextFile`, `openServerSettings` and native callbacks `onBack`, `onAudioState`, `openArticle`, `openAddFeed`).
  - `client/src/lib/audioEngine.ts` — `AudioEngine` abstraction with `HtmlAudioEngine` (unchanged behavior for desktop/iOS PWA) and `NativeAudioEngine` (delegates to Android Media3, updates local progress cache without duplicate HTTP writes).
  - `client/src/lib/playbackProgress.ts` — added local-only `syncProgressLocally` / `clearProgressLocally` helpers.
  - `client/src/App.tsx`, `client/src/components/PodcastPlayer.tsx`, `client/src/hooks/useMediaSession.ts` — wired `AudioEngine`, suppressed Web MediaSession when native audio is active, synced `setCanGoBack` depth, handled `onBack` (modal Escape unwind + 3-panel back), `openArticle`, `openAddFeed`, and `audioRequestState` on boot.
  - `client/src/components/ManageModal.tsx`, `client/src/components/AddFeedPanel.tsx`, `client/src/components/FeedsPanel.tsx` — pre-filled URL support for incoming share intents and native OPML export via `saveTextFile`.
  - Unit tests: `client/src/__tests__/audioEngine.test.ts`, `client/src/__tests__/nativeBridge.test.tsx`, updated `mediaSession.test.tsx`.
- **Android Thin Client (`android/`):**
  - Minimal Kotlin + Gradle 8.10.2 project (`com.feedoverflow.app`, `minSdk 26`, `targetSdk 35`, AGP 8.7.3, Media3 1.5.1, OkHttp 4.12.0, AndroidX Browser).
  - `MainActivity.kt` & `NativeBridge.kt` — edge-to-edge `WindowInsets` (`systemBars | displayCutout | ime`), Chrome Custom Tabs for external & `target="_blank"` links, `OnBackPressedCallback` synced with Web navigation depth, `onShowFileChooser` + `ACTION_CREATE_DOCUMENT` for OPML import/export, `ACTION_SEND` share receiver, `onRenderProcessGone` recovery, Cookie persistence, and offline error overlay + Server URL dialog.
  - `PodcastPlaybackService.kt`, `EpisodeMeta.kt`, `ProgressReporter.kt` — `MediaSessionService` + `ExoPlayer` (`OkHttpDataSource` with cross-protocol redirects, speech audio focus, becoming-noisy auto-pause, `-15s`/`+15s` notification buttons, `EXTRA_ARTICLE_ID` deep link, and background `/api/podcast-progress` sync using WebView `CookieManager` cookies).
  - Adaptive launcher icon + notification/skip vector drawables derived from FeedOverflow's assets.
  - Unit tests: `ServerPrefsTest.kt`, `ProgressReporterTest.kt`.

### Deviations from Plan

- Exposed all `window.FeedOverflowNative` members as methods (`getVersion()` instead of a readonly property) because Android `@JavascriptInterface` reliably bridges methods rather than Kotlin fields.
- Added `webReady()` to the bridge so cold-start `ACTION_SEND` / notification `EXTRA_ARTICLE_ID` intents and initial audio-state sync flush deterministically after Web mounts and authenticates.
- Added `WindowInsetsCompat.Type.displayCutout()` alongside `systemBars() | ime()` after visual verification on the Pixel 7 emulator.

### Verification

- **Client:** `npm run fmt:check`, `npm run lint`, `cd client && npm test` (307/307 passed), `npm run typecheck`, `npm run build` — all clean.
- **Android unit tests & APK:** `cd android && ./gradlew testDebugUnitTest assembleDebug` — all tests passed, `android/app/build/outputs/apk/debug/app-debug.apk` (7.2 MB) built cleanly.
- **Live Emulator E2E (`feedoverflow_pixel`, Android 15):**
  - Offline error overlay & native Server URL settings dialog rendered cleanly.
  - Chapter timestamp tap (`00:25`) launched `PodcastPlaybackService` and sought ExoPlayer to `25000ms`; `PodcastPlayer` mini-bar ticked in sync.
  - System Back stepped cleanly `Reader → List → Feeds` without disturbing audio playback.
  - Backgrounded app via Home: Media3 notification card rendered (`-15s`, Pause, `+15s`, scrubber) with `PlaybackState = PLAYING`; pausing via media key synced `{"progress":{"ep-001":44}}` straight to `/api/podcast-progress`.
  - Incoming `ACTION_SEND` share intent opened `添加订阅源` pre-filled with the shared URL.

### Follow-up Ideas

- **Interactive Android 14+ Predictive Back follow-through:** feed `BackEventCompat.progress` into a CSS custom property for finger-tracking panel slide-out.
- **Native push notifications (Phase 2):** periodic `WorkManager` check or UnifiedPush/FCM reusing the existing `window.__foNative.openArticle(id)` bridge.
- **Release signing script:** add `scripts/build-android.sh` and local `android/keystore.properties` when ready to install a release APK on a physical phone.

