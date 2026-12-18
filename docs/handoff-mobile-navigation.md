# Handoff: mobile back navigation (iOS JS swipe + Android History API)

Read `CLAUDE.md` first (constraints), then `docs/plan-mobile-back-navigation.md`
for the prior iOS history-coupling analysis.

## How it works now

Three mounted panels: 订阅源 (`feeds`, depth 0) → 列表 (`list`, 1) → 文章 (`article`, 2).
Navigation splits by platform (`IS_IOS_WEBKIT` in `client/src/lib/mobileHistory.ts`,
evaluated once at import time):

- **iOS WebKit (`IS_IOS_WEBKIT === true`)**
  - Plain React state (`mobilePage`) — **no** `pushState`, **no** `history.go`, **no**
    `popstate` listener. Because there is no back history entry, WebKit's native
    swipe-back never fires (no static snapshot, no highlight flash, no lock-out
    between consecutive swipes).
  - `client/src/hooks/useSwipeBack.ts` attaches touch listeners to `.mobile-panels`:
    - Left-edge trigger zone: `40px` (`touchstart` stays `passive: true` so tapping `←` is never blocked).
    - Axis lock at `8px` (vertical scroll wins if `|dy| > |dx| * 1.1`).
    - Skips touches starting inside a horizontally scrolled ancestor (`scrollLeft > 0`).
    - Drives `data-back-gesturing="1"`, `--back-travel: 100%`, and `--back-progress`
      directly on the DOM (zero React re-renders during drag).
    - Commits on `touchend` if `progress >= 0.35` or flick `velocity >= 0.45 px/ms`
      with `dx >= 24px`. Uses `flushSync` when calling `onBack()` so `data-rel`
      updates in the same style recalc as clearing `data-back-gesturing` (no 1-frame
      snap-back).
    - Immediately interruptible: swiping again while the previous panel is still
      gliding out works right away.
- **Android PWA & WebView APK (`IS_IOS_WEBKIT === false`)**
  - Mirrored into browser history (`pushState` / `history.go(-steps)`) carrying
    `{ fo, path }` so system back walks the panels.
  - Double-tap guard via `pendingPopTargetRef`; backward changes commit only in `popstate`.
  - `PopStateEvent.hasUAVisualTransition` skips the CSS slide when Chrome already
    played a native predictive-back transition.
  - Android APK Predictive Back continues driving `data-back-gesturing="1"` and
    `--back-progress` (with default `--back-travel: 85%`).
  - Deep link inserts `list` beneath `article` when arriving from `feeds`.

## Why not `window.navigation` or iOS `History API`?

- `window.navigation` (`NavigateEvent.intercept()` on a same-document `traverse`):
  on iOS 26.2+/27 standalone PWA, WebKit kept the swipe-back snapshot frozen for ~3s
  (swallowing taps) before revealing the panel underneath without animation.
- `History API` on iOS (`pushState` + `PopStateEvent.hasUAVisualTransition`):
  eliminated the 3s freeze, but WebKit's `ViewGestureController` still locks out
  consecutive swipe-back gestures until the snapshot is removed (seen as waiting for
  the selected article row to highlight before swiping back to 订阅源).

## Invariants

1. **No `will-change` on `.mobile-panel`.** Pinned GPU layers cause stale hit-test
   regions on iOS (`issue-ios-swipe-back-scroll-stuck.md`).
2. **Never call `e.preventDefault()` on `touchstart` in `useSwipeBack`.** Only call
   it in `touchmove` after locking horizontally, otherwise tapping `←` breaks.
3. **Keep `visibleMobilePage` clamp.** `article` with no `selectedArticle` renders as `list`.
4. **Don't null `history.state` when stripping `?article=`.** Pass `window.history.state`.

## Verification checklist (real devices)

- **iPhone PWA (standalone):**
  1. 订阅源 → 列表 → 文章: forward taps slide smoothly.
  2. Drag from left edge (`x <= 40px`): panel tracks finger 1:1 with live parallax and
     dim (row already highlighted underneath, no flash).
  3. Release below 35% slowly: smoothly snaps back.
  4. Quick flick or drag >= 35%: glides out smoothly.
  5. **Consecutive swipe-back**: drag `文章 → 列表`, immediately drag `列表 → 订阅源`
     without waiting — works right away, even mid-animation.
  6. Tap `←` button at top-left: works on first tap, slides smoothly.
  7. Vertical scroll near left edge & horizontal scroll of a scrolled `<pre>`/`<table>`:
     not hijacked.
  8. Push deep link (cold start): opens article; swipe-back / `←` lands on 列表.
- **Android PWA / APK:**
  - System back walks `文章 → 列表 → 订阅源` and exits at `订阅源`; APK predictive
    back still tracks at 85% and clears on cancel/commit.
