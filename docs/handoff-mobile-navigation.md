# Handoff: mobile back navigation (`window.navigation`)

Audience: an agent picking this up to keep optimizing mobile navigation.
Read `CLAUDE.md` first (constraints) and `docs/plan-mobile-back-navigation.md`
(background on prior iOS bugs), then this file for the current state.

## Browser compatibility target

- **Safari / iOS 26.2+** (`window.navigation` + `NavigateEvent.hasUAVisualTransition`)
- **Chrome / Edge 118+** (Android PWA & WebView)
- **No iOS < 26.2 or legacy `History API` fallback.**

## How it works now

Three panels: 订阅源 (`feeds`, depth 0) → 列表 (`list`, 1) → 文章 (`article`, 2).

- **Navigation API entries carry `{ fo: MobilePage }`.** No `path` array is stored:
  `navigation.entries()` already gives the full ordered same-origin stack with `key`,
  `index`, and `getState()`. Helpers in `client/src/lib/mobileHistory.ts`:
  `PANEL_DEPTH`, `readMobilePage`, `findBackEntryKey`, `ignoreAbort` (plus minimal
  global TS declarations because TS 5.9 `lib.dom.d.ts` does not bundle them yet).
- **`navigateMobile(page)`** (`App.tsx`) reads `navigation.currentEntry.getState()`,
  not React state, so callbacks from earlier renders are safe.
  - same panel → no-op
  - deeper → `navigation.navigate(window.location.href, { state: { fo: page }, history: 'push' })`
  - shallower → `findBackEntryKey(nav.entries(), currentEntry.index, page)` → `navigation.traverseTo(key)` (idempotent on rapid double-tap)
  - `ignoreAbort(...)` suppresses expected `AbortError` rejections when a newer
    navigation supersedes an in-flight one.
- **Single `navigate` listener** (`App.tsx`): intercepts same-pathname, non-reload,
  non-hash, non-download, non-form navigations with `focusReset: 'manual'` and
  `scroll: 'manual'`. Inside `handler()`:
  - clears Android predictive-back gesture attributes
  - sets `instantPanel = e.hasUAVisualTransition` (no UA sniffing, no pending-pop ref)
  - calls `setMobilePage(next)`
- **Mount** calls `navigation.updateCurrentEntry({ state: { fo: 'feeds' } })`.
- **Deep link** (`openArticleById`): if current entry is `feeds`, pushes `list` first,
  then `article`. Query-param cleanup (`?article=`) uses
  `navigation.navigate(cleanUrl, { state: currentState, history: 'replace' })`.
- **Easing**: `0.32s cubic-bezier(0.32, 0.72, 0, 1)` on transform (and `0.32s ease`
  on dim), skipped whenever `instantPanel` is `true`.
- **Native shell** (`window.__foNative.onBack`, `setCanGoBack`) is unchanged; it calls
  the same `navigateMobile`.

## Invariants

1. **One route changes the panel: `navigate` + `event.intercept()`.** Do not call
   `setMobilePage` directly inside `navigateMobile`.
2. **Respect `event.hasUAVisualTransition`.** Whenever the browser already animated
   the transition (iOS edge-swipe, Chrome predictive back), set `instantPanel = true`.
3. **No `will-change` on `.mobile-panel`.** Pinned GPU layers leave stale hit-test
   regions after an iOS swipe-back (`issue-ios-swipe-back-scroll-stuck.md`).
4. **`visiblePage` clamp stays.** `article` with no `selectedArticle` renders as `list`.

## Testing notes

- `jsdom` 29 does not implement `window.navigation` yet.
  `client/src/__tests__/setup.ts` installs a minimal spec-shaped mock before every
  test (including `__simulateUATraverse(key)` to exercise `hasUAVisualTransition: true`).
- `mobileHistory.test.ts` covers `readMobilePage` and `findBackEntryKey`.
- `mobileNavigation.test.tsx` verifies forward, in-app `←`, and UA-animated traverse.

## Verification checklist (real devices)

- **iPhone PWA (iOS 26.2+):**
  1. 订阅源 → 列表 → 文章: each forward tap slides in smoothly.
  2. In-app `←`: each back tap slides out smoothly (`hasUAVisualTransition === false`).
  3. Left-edge swipe: single clean transition, no double animation or overlap (`hasUAVisualTransition === true`).
  4. First scroll touch after swipe-back works immediately.
  5. Push deep link (cold start): opens article; `←` and swipe-back return to 列表.
- **Android PWA (Chrome 118+):**
  - System back / edge-swipe steps back one panel at 列表/文章, exits at 订阅源.
  - If Chrome plays a native predictive-back snapshot transition, `hasUAVisualTransition` suppresses the CSS slide automatically.
