# Plan: restore mobile back navigation on iOS (history-backed panels, no iOS slide)

Status: **implemented, pending iPhone device check**. Reverses the decision in
`plan-drop-mobile-history.md`.

## Goal

On the iPhone PWA, the left-edge swipe and the in-app `←` step 文章 → 列表 → 订阅源
without a frozen, overlapping, or empty panel, and without the first touch after a
swipe being dead. Android PWA and the Android APK are not regressed.

## Why revisit

`plan-drop-mobile-history.md` removed the history stack because iOS's native swipe
and the app's CSS slide animated the same navigation and could not be kept in sync.
Its cost was that the edge-swipe stopped going back at all. The coupling is the
problem, not the history: the CSS slide is what ran on top of the native gesture.
So the fix keeps history, and turns the CSS slide off on iOS only.

Android keeps the slide. Its predictive-back gesture is finished by that transition,
and the APK already works.

## Key decisions

1. **History carries the panel path.** `client/src/lib/mobileHistory.ts`. Each entry
   is `{ fo, path }`: `fo` is the panel it shows, `path` is every panel from the root.
   Storing the path in the entry (not in a side array or a ref) means a `popstate`
   into an entry from an earlier load still knows where it is.
2. **`navigateMobile` reads the current entry from `history.state`, not from React
   state.** Callbacks captured in earlier renders (for example `openArticleById`'s
   `useCallback`) therefore never act on a stale panel.
   - deeper → `pushState(pathTo(path, page))`, then `setMobilePage(page)`;
   - shallower → `history.go(-steps)`; the panel changes in `popstate`.
   The arrow, the iOS swipe, and Android back all go through `popstate`, so there is
   one route to change the panel.
3. **`popstate` sets the panel from `e.state.fo`** (`readMobilePage`; anything
   unknown falls back to 订阅源). It also clears any predictive-back gesture state.
4. **Mount normalizes the current entry** to `{ fo: 'feeds', path: ['feeds'] }`, so a
   reload that lands on a deep entry starts at 订阅源.
5. **No app-driven panel motion on iOS.** `ANIMATE_PANELS = !isIosWebKit(navigator)`,
   evaluated once at import. It gates the `transition` on the panel and its dim
   overlay. The native swipe is the only motion there. Android keeps the slide.
   UA sniffing is used here for one thing only: removing an animation the native
   gesture already provides.
6. **Deep link inserts 列表 beneath the article.** `openArticleById` pushes `list`
   first when the current entry is the root, then `article`. ← therefore returns to
   the list that was loaded, as it did on Android before this change. Without the
   inserted entry the stack would be `[feeds, article]` and ← would skip to 订阅源.
7. **Native shell contract is unchanged.** `setCanGoBack` still reports
   `mobilePage !== 'feeds' || …`. `window.__foNative.onBack` calls the same
   `navigateMobile`, so the WebView callback and history cannot disagree.

## Scope — in

- `client/src/lib/mobileHistory.ts` (new): path state, `pathTo`, `stepsBackTo`,
  `readMobilePage`, `isIosWebKit`, `ANIMATE_PANELS`, `PANEL_DEPTH`.
- `client/src/App.tsx`: history-backed `navigateMobile`; `popstate` listener and
  mount normalization; `?article=` cleanup keeps the history state (it used to pass
  `null`, which orphaned the path); deep link inserts 列表; the transition gate.
- `client/src/__tests__/mobileHistory.test.ts` (new): path/step arithmetic and the
  iOS UA matrix (iPhone, iPadOS desktop-mode, Android, desktop Mac).
- `client/src/__tests__/pushDeepLink.test.tsx`: the ← arrow now waits for the
  popstate it produces.

## Scope — out

- No JS swipe gesture; no layout or visual change; no desktop change; no server
  change; no history entries for modals (Android back at a modal still dispatches
  Escape).
- No forward slide on iOS. If the iOS forward step feels abrupt on device, the
  follow-up is a forward-only transition (a forward tap never competes with a
  native gesture). Not in this change.
- `issue-ios-pwa-list-scroll.md` is not touched here; retest it on device.

## Risks

- **The old iOS bugs could return.** Each has a reason it should not:
  double animation (`01eea19`) — no app transition on iOS; deep-link stack burial
  (`42d979f`) — the deep link is a plain push; empty 文章 pane (`3039192`) — the
  `visiblePage` clamp is kept; dead first touch after a swipe (`e0081a9`) — no
  `will-change` on the panels. Each is a hypothesis until it passes on a device.
- **Native swipe with no CSS motion.** Unknown how the iOS swipe preview looks when
  the DOM swaps without a transition. If it looks wrong, the fallback is decision 5's
  follow-up, not reinstating the slide on pop.
- **Leftover entries from earlier builds.** An entry with no `fo` reads as 订阅源,
  so a swipe onto it shows the root. Cosmetic and self-clearing.
- **Rapid double navigation.** `history.go` is asynchronous. Two shallower moves in
  one tick read the same entry and can both step. Not reachable by a finger; noted.

## Verification

- `cd client && npm run typecheck && npx vitest run` — 326 pass. Root
  `npm run lint` and `npm run fmt:check` pass.
- iPhone PWA: 订阅源 → 列表 → 文章, then edge-swipe from each panel: one panel per
  swipe, no overlap, first scroll touch works. ← does the same.
- Push deep link (app closed or open) → article; ← returns to the list.
- Android PWA: system back at 列表 and 文章 returns one panel; at 订阅源 it exits.
- Android APK: predictive back still tracks the finger; cancel restores the panel.

## Complexity

Moderate. The history logic is about 40 lines in `mobileHistory.ts` plus one
listener and one navigate function in `App.tsx`. The iOS device check is the real gate.

## Outcome

Shipped in code, not yet verified on a device (no iPhone in this environment).

- Deviation from the draft: the draft had the panel path living in the state
  only; it now lives on each history entry, so a `popstate` into an old entry still
  resolves. The draft also used `history.back()`; it is `history.go(-n)`, because
  the target can be more than one panel up.
- Deviation: the draft's decision 7 (deep link → 订阅源 directly) is replaced by
  inserting 列表 beneath the article, to keep Android's previous behaviour.
- Deviation: the iOS transition gate was not in the draft; it is what makes iOS
  safe with history enabled.
