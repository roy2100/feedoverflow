# Handoff: mobile back navigation (iOS-first)

Audience: an agent picking this up to keep optimizing mobile navigation.
Read `CLAUDE.md` first (constraints), then `docs/plan-mobile-back-navigation.md`
(design + decisions), then this file for the state of play.

## Status at handoff

- **Implemented, not committed.** Working tree on `main` (commit base `73ebf47`).
- **Not verified on a real iPhone.** Everything below that says "device" is a
  hypothesis until someone runs the checklist. No device was available here.
- Client checks green: `cd client && npm run typecheck && npx vitest run` (326 pass);
  root `npm run lint` and `npm run fmt:check` pass.

Uncommitted files:

| file | change |
|------|--------|
| `client/src/lib/mobileHistory.ts` | new — path state, step arithmetic, iOS detection |
| `client/src/App.tsx` | history-backed `navigateMobile`, `popstate` listener, transition gate, deep link |
| `client/src/__tests__/mobileHistory.test.ts` | new — helper + UA tests |
| `client/src/__tests__/pushDeepLink.test.tsx` | ← arrow now awaits the popstate |
| `CLAUDE.md` | mobile paragraph rewritten (was "don't reintroduce pushState") |
| `docs/plan-mobile-back-navigation.md` | new — plan + Outcome |
| `docs/plan-drop-mobile-history.md` | marked superseded |

## How it works now

Three panels: 订阅源 (`feeds`, depth 0) → 列表 (`list`, 1) → 文章 (`article`, 2).

- **History entries carry the path.** `pushState({ fo, path }, '')`. `fo` is the shown
  panel; `path` is every panel from root. Helpers in `mobileHistory.ts`:
  `readMobilePath`, `readMobilePage`, `pathTo`, `stepsBackTo`.
- **`navigateMobile(page)`** (`App.tsx` ~line 61) reads the current entry from
  `window.history.state`, not React state, so callbacks from earlier renders are safe.
  - same panel → no-op
  - deeper → `pushState` + `setMobilePage`
  - shallower → `history.go(-steps)`; the panel changes in `popstate`
- **`popstate` listener** (~line 104) → `setMobilePage(readMobilePage(e.state))` and
  clears the predictive-back gesture attribute.
- **Mount** replaces the current entry with `{fo:'feeds', path:['feeds']}`.
- **`IS_IOS_WEBKIT`** = `typeof navigator !== 'undefined' && isIosWebKit(navigator)`,
  evaluated at module import. On iOS, only an unsolicited `popstate` (native
  edge-swipe) sets `instantPanel = true` (`transition: none`). Forward pushes and
  in-app ← taps (matched via `pendingPopTargetRef` before `history.go(-steps)`) still
  animate with the iOS deceleration curve (`0.32s cubic-bezier(0.32, 0.72, 0, 1)`).
  Android always animates (`0.28s cubic-bezier(0.4, 0, 0.2, 1)`).
- **Deep link** (`openArticleById`, ~line 223): if current entry is root, push 列表
  first, then 文章. Keeps ← → 列表 (Android's prior behaviour).
- **Native shell** (`window.__foNative.onBack`, `setCanGoBack`) is unchanged in
  contract; it calls the same `navigateMobile`.

## Invariants — do not break without re-reading the plan

1. **One route changes the panel: `popstate`.** Do not add a `setMobilePage` call on a
   backward path. A second route is how the iOS overlap/double-animation bugs came back
   last time.
2. **No app-driven slide on iOS native edge-swipe.** An unsolicited `popstate` on iOS
   must set `instantPanel = true`, or the native swipe fights it
   (`docs/issue-ios-swipe-back-scroll-stuck.md`). Forward pushes and in-app ← taps
   (`history.go`) are safe to animate because WebKit runs no gesture animation for them.
3. **No `will-change` on `.mobile-panel`.** It pinned GPU layers and left stale
   hit-test regions (`e0081a9`, `issue-ios-pwa-list-scroll.md`).
4. **`visiblePage` clamp stays.** `article` with no `selectedArticle` renders as
   `list`; the store clears `selectedArticle` on every `loadArticles`.
5. **Don't null `history.state` anywhere.** The `?article=` cleanup passes
   `window.history.state` on purpose; `null` orphans the path.

## Known risks and open questions

- **Device check is the real gate.** Specifically: iOS swipe preview when the DOM
  swaps with no CSS motion; first-touch scroll after a swipe; leftover entries from
  the previous build (they read as 订阅源 — cosmetic).
- **Rapid double navigation.** `history.go` is async; two shallower moves in one tick
  read the same entry. Not reachable by a finger, but unguarded.
- **Deep-link ← lands on 列表 (the currently loaded one)**, not the article's feed.
  Intentional; revisit only if the owner wants it.
- **Android PWA** also gets system back via history now (side effect, untested on device).
- **`ANIMATE_PANELS` uses UA sniffing.** Acceptable because it only removes motion the
  native gesture already provides. A false positive on desktop Safari would just drop
  the slide there, which is harmless. Desktop never calls `navigateMobile`.

## Verification checklist (iPhone PWA, installed)

1. 订阅源 → 列表 → 文章. Each step appears with no animation (expected on iOS).
2. Left-edge swipe from 文章: returns to 列表, no overlap. Repeat from 列表 → 订阅源.
3. ← arrow does the same as the swipe.
4. Scroll 列表, open an article, swipe back: first scroll touch works immediately.
5. Push notification, app closed: article opens; ← goes to 列表.
6. Push notification, app open on some list: article opens; ← returns to that list.
7. Pull-to-refresh while reading: panel falls back to 列表, not an empty pane.
8. Retest `issue-ios-pwa-list-scroll.md` (panels no longer promoted at rest).

Android (for regression): PWA system back at 列表/文章 returns one panel, exits at 订阅源;
APK predictive back still tracks the finger and cancel restores the panel.

## Test coverage

- `mobileHistory.test.ts` — path/step arithmetic, `readMobilePage` fallbacks, iOS UA matrix.
- `nativeBridge.test.tsx` — Android back unwinding (passes; uses the deep-link
  `openArticle` path, so it guards invariant from decision 6).
- `pushDeepLink.test.tsx` — ← arrow after deep link.
- `playbackResume.test.tsx` stubs `navigator` with `Object.create(navigator)`. That is
  why `ANIMATE_PANELS` is a module constant, not read in render. Keep it that way.
- **Gap:** no test exercises `navigateMobile` + `popstate` end-to-end in jsdom for the
  forward/back sequence (feeds→list→article→list). Add one before changing the logic.

## Optimization ideas (not started, ordered by expected value)

1. **Get the device verdict first.** Everything else is guesswork until checklist 2 and 4 pass.
2. **Forward-only transition on iOS.** A forward tap never competes with a native
   gesture, so a short slide is safe there. Gate it so only `push` animates, never `popstate`.
3. **Guard `navigateMobile` against overlapping `history.go`.** Track a pending-traversal
   flag, or coalesce to the last requested target.
4. **Add the end-to-end jsdom test** described above (history mocked or real jsdom traversal).
5. **Consider a JS edge-swipe** only if arrow-only back grates. Scope is large
   (touch tracking, thresholds, conflicts with horizontal scrollers in article HTML);
   `plan-drop-mobile-history.md` argued against it.
6. **Simplify `readMobilePath`.** The `path` array is only needed for `stepsBackTo`.
   If future changes never need multi-level jumps, `fo` alone may suffice — but
   keep the path while the deep-link stack logic depends on it.

## Commands

```bash
cd client && npm run typecheck && npx vitest run
cd client && npx vitest run src/__tests__/mobileHistory.test.ts
cd .. && npm run lint && npm run fmt:check   # from repo root
npm run dev                                  # Go server 3002 + client 3000
```

Commit convention (CLAUDE.md): Conventional Commits, English, direct on `main`.
Nothing has been committed yet; ask the owner before committing.
