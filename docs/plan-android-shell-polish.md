# Plan: Android Shell Native Polish (Predictive Back, Image Viewer, Shortcuts/Schemes, Release Script)

## Goal

Elevate the Android thin client (`android/`) from "functional WebView shell" to native-feeling daily driver across four focused areas, without rewriting any web UI or adding heavy dependencies:

1. **Android 14+ Predictive Back Follow-through:** live gesture progress drives the mobile 3-panel slide and parent parallax in real time.
2. **Native Image Viewer & Long-Press Actions:** tap article images for a native pinch-to-zoom viewer; long-press any WebView image for Save / Share / View Fullscreen.
3. **App Shortcuts & `rss://` / `feed://` / `pcast://` Scheme Handling:** launcher long-press shortcuts into Today / Podcast / Starred / Search, plus feed-protocol intent interception into Add Feed.
4. **Release Signing Build Script (`scripts/build-android.sh`):** turnkey JDK 17 detection, optional keystore bootstrap, unit-test gate, signed release APK build, and optional `adb install -r`.

## Key Design Decisions & Trade-offs

### 1. Predictive Back Follow-through (CSS Custom Property, Zero React Re-renders)

- **Android (`MainActivity.kt`):** Override `handleOnBackStarted`, `handleOnBackProgressed`, and `handleOnBackCancelled` on `OnBackPressedCallback`. Throttle progress pushes to `window.__foNative?.onBackProgress?.(p)` (3 decimal places, skip unchanged values) and call `onBackCancel?.()` on cancel.
- **Web (`App.tsx` + `client/src/index.css`):**
  - Keep resting inline `transform` values unchanged (`translateX(0)`, `translateX(-25%)`, `translateX(100%)`) so existing behavior and tests remain identical.
  - Only when `isMobile && depth > 0 && manage === null && !showSettingsModal`, `onBackProgress(p)` sets `data-back-gesturing="1"` and `--back-progress` directly on the `.mobile-panels` container ref (zero React state updates per frame).
  - Scoped CSS rules disable `transition` while `[data-back-gesturing='1']` and translate the active panel (`rel=0`) right by `calc(var(--back-progress, 0) * 85%)`, pull the parent panel (`rel=-1`) from `-25%` toward `0%`, and fade its dim scrim proportionally.
  - On `onBackCancel` or `onBack`, clear `data-back-gesturing` and `--back-progress` so CSS transitions smoothly animate either the snap-back or the remainder of the pop.

### 2. Native Image Viewer & Long-Press Actions (Zero Third-Party Image Libs)

- **Long-press in WebView:** `WebView.setOnLongClickListener` inspects `hitTestResult` for `IMAGE_TYPE` / `SRC_IMAGE_ANCHOR_TYPE` and shows a native `AlertDialog` with: View Fullscreen, Save to Gallery, Share Image.
- **Tap in `ArticleReader.tsx`:** In `handleBodyClick`, if running in Android shell with `openImageViewer` bridge support and clicking an `<img>` that is not inside an anchor link (or whose anchor href is the image itself), invoke `bridge.openImageViewer(src, alt)`.
- **Fullscreen `ImageViewerActivity.kt` + `ZoomableImageView.kt`:**
  - Dedicated dark fullscreen activity (system back closes it natively without touching WebView navigation state).
  - Lightweight custom `ZoomableImageView` supporting pinch zoom (`1x..5x`), double-tap zoom (`1x ↔ 2.5x`), pan with matrix bounds clamping, single-tap toolbar toggle, and pull-down-to-dismiss at `1x`.
  - Top overlay bar (inset-aware) with Back, Save, and Share buttons.
- **Image I/O (`ImageMediaHelper.kt`):**
  - Downloads raw bytes via `OkHttpClient` (forwarding WebView session cookies for same-origin URLs) or decodes `data:image/*;base64,...` URIs.
  - Display decoding uses `BitmapFactory.Options.inSampleSize` capped to display dimensions to avoid OOM on huge images, while Save and Share preserve original bytes (PNG/JPEG/WebP/GIF).
  - Save uses `MediaStore.Images` (`Pictures/FeedOverflow`) on API 29+ (no runtime storage permission needed) and falls back to `ACTION_CREATE_DOCUMENT` on API 26–28.
  - Share writes to `cacheDir/shared_images/` and shares via `androidx.core.content.FileProvider` (`res/xml/file_paths.xml`).

### 3. App Shortcuts & Feed Protocol Schemes

- **App Shortcuts (`res/xml/shortcuts.xml`):** 4 static launcher shortcuts (`today`, `podcast`, `starred`, `search`) launching `MainActivity` with `ACTION_OPEN_VIEW` + `EXTRA_VIEW`.
- **Web routing (`App.tsx`):** `window.__foNative.openView(view)` closes open modals and navigates directly to `today` / `podcast` / `starred` (switching mobile panel to `list`) or `search` (switching to `feeds` on mobile and focusing `input[type="search"]`).
- **Feed schemes (`AndroidManifest.xml` + `ServerPrefs.normalizeFeedSchemeUrl`):** Intercept `ACTION_VIEW` for `rss://`, `feed://`, and `pcast://` URIs, normalize both `feed://host/path` and `feed:https://host/path` forms into canonical `http(s)://` URLs, and dispatch straight into `openAddFeed(url)`.

### 4. Release Signing Build Script (`scripts/build-android.sh`)

- Auto-locates JDK 17 (Homebrew `openjdk@17`, `$JAVA_HOME`, or `/usr/libexec/java_home`).
- Supports `--init-keystore` (generates gitignored `android/release.keystore` + `android/keystore.properties` with `chmod 600`), default signed release build (`assembleRelease`), `--debug`, `--skip-tests`, and `--install` (`adb install -r`).
- Fails fast with actionable instructions if release build is requested without `android/keystore.properties`.

## Concrete Steps

1. **Predictive Back:**
   - Extend `FeedOverflowNativeCallbacks` in `client/src/lib/nativeBridge.ts` with `onBackProgress`, `onBackCancel`, `openView`, and `openImageViewer` on `FeedOverflowNativeBridge`.
   - Wire CSS follow-through rules in `client/src/index.css` and ref-based progress updates in `client/src/App.tsx`.
   - Override `handleOnBackStarted` / `handleOnBackProgressed` / `handleOnBackCancelled` in `MainActivity.kt`.
2. **Image Viewer & Long-Press:**
   - Add `FileProvider` + `res/xml/file_paths.xml`, `ImageMediaHelper.kt`, `ZoomableImageView.kt`, `ImageViewerActivity.kt`, and layout/drawable/string resources.
   - Wire `openImageViewer` in `NativeBridge.kt`, `MainActivity.kt` (plus WebView long-press `HitTestResult`), and `ArticleReader.tsx`.
3. **App Shortcuts & Feed Schemes:**
   - Add `res/xml/shortcuts.xml`, shortcut vector icons, and manifest entries for shortcuts + `rss`/`feed`/`pcast` schemes.
   - Add `ServerPrefs.normalizeFeedSchemeUrl` + unit tests, `EXTRA_VIEW` handling in `MainActivity.kt`, and `openView` in `App.tsx`.
4. **Release Build Script:**
   - Add `scripts/build-android.sh` (`chmod +x`) and verify `--help` / `--debug` invocation.
5. **Verification:**
   - `npm run fmt && npm run lint:fix && npm run fmt:check && npm run lint`
   - `cd client && npm run typecheck && npm test && npm run build`
   - `cd android && ./gradlew testDebugUnitTest assembleDebug`

## Risks & Gotchas

- **Test compatibility for mobile panel transforms:** `nativeBridge.test.tsx` asserts exact inline `el.style.transform === 'translateX(0)'`. Keeping resting inline styles untouched and overriding via `[data-back-gesturing='1']` CSS rules avoids breaking resting DOM semantics.
- **`styleScale.test.ts` CSS parsing:** `styleScale.test.ts` parses both TS and CSS files. All new rules in `client/src/index.css` must avoid disallowed font sizes/radii/raw colors (transforms and opacity rules only).
- **Large image OOM & WebView long-press interference:** Decode bitmaps with `inJustDecodeBounds` + power-of-two `inSampleSize`; only consume `OnLongClickListener` when `hitTestResult.type` is `IMAGE_TYPE` or `SRC_IMAGE_ANCHOR_TYPE` so text selection inside articles still works normally!

## Outcome

### What Shipped

- **Android 14+ Predictive Back Follow-through:**
  - `MainActivity.kt` overrides `handleOnBackStarted`, `handleOnBackProgressed` (quantized to 0.005 steps to avoid JS bridge spam), and `handleOnBackCancelled` on `OnBackPressedCallback`.
  - `client/src/App.tsx` + `client/src/index.css` drive `--back-progress` and `data-back-gesturing="1"` directly on `.mobile-panels` with zero React re-renders, translating the active panel right (`* 85%`) while sliding the parent panel (`-25% → 0%`) and fading its dim scrim. Resting inline styles stay untouched.
- **Native Image Viewer & Long-Press Actions:**
  - `ZoomableImageView.kt` — dependency-free pinch zoom (`1x..5x`), double-tap toggle (`1x ↔ 2.5x`), bounded panning, single-tap toolbar toggle, and pull-down-to-dismiss at `1x`.
  - `ImageMediaHelper.kt` — OkHttp image fetcher (same-origin cookie forwarding, 30 MB cap), `data:image/*;base64,...` decoding, header/magic-byte/path MIME resolution, `inSampleSize` safe bitmap decoding, `MediaStore.Images` gallery save (API 29+) with SAF `ACTION_CREATE_DOCUMENT` fallback (API 26–28), and `FileProvider` sharing (`res/xml/file_paths.xml`).
  - `ImageViewerActivity.kt` + `res/layout/activity_image_viewer.xml` — dark edge-to-edge fullscreen viewer with Close / Save / Share actions.
  - `MainActivity.kt` — `WebView.setOnLongClickListener` inspecting `IMAGE_TYPE` / `SRC_IMAGE_ANCHOR_TYPE` for a native menu (查看大图 / 保存到相册 / 分享图片), plus `openImageViewer(url, alt)` bridge handler.
  - `ArticleReader.tsx` — tapping non-link article images (or direct image links, skipping ≤32×32 icons) opens the native fullscreen viewer when `openImageViewer` is available.
- **App Shortcuts & Feed Protocol Schemes:**
  - `res/xml/shortcuts.xml` + 4 vector icons — launcher long-press shortcuts for 今日 (`today`), 播客 (`podcast`), 星标 (`starred`), and 搜索 (`search`), wired via `ACTION_OPEN_VIEW` → `window.__foNative.openView(view)` in `App.tsx` (focusing the search box for `search`).
  - `AndroidManifest.xml` + `ServerPrefs.normalizeFeedSchemeUrl` — intercepts `rss://`, `feed://`, and `pcast://` (including `feed:https://...` forms) via `ACTION_VIEW` and opens Add Feed pre-filled.
- **Release Signing Build Script:**
  - `scripts/build-android.sh` — auto-detects JDK 17, provides `--init-keystore` for creating gitignored `android/release.keystore` + `android/keystore.properties`, runs unit tests before `assembleRelease` (default) or `--debug`, verifies signatures via `apksigner`, and supports `--install` (`adb install -r`).

### Deviations from Plan

- None.

### Verification

- **Android:** `./scripts/build-android.sh --debug` — `bash -n` clean, 20/20 Gradle JVM unit tests passed (including `ServerPrefsTest` feed schemes and `ImageMediaHelperTest`), `app-debug.apk` (8.2 MB) built and signature-verified via `apksigner`.
- **Client:** `npm run fmt:check`, `npm run lint`, `cd client && npm run typecheck`, `npm test` (23 files, 313/313 tests passed including `styleScale.test.ts` and new Predictive Back / `openView` / image-tap tests), `npm run build` — passed.

### High-Leverage Follow-up Ideas

- **Create your release keystore once** via `./scripts/build-android.sh --init-keystore` and install a signed release APK (`./scripts/build-android.sh --install`) so R8 minification kicks in and future updates keep WebView cookies intact.
- **Wire existing `share()` and `openServerSettings()` bridges** into `ArticleReader` and `SettingsModal` for one-tap native article sharing and in-app server URL switching.

