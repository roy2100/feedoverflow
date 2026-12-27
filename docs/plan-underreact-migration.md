# FeedOverflow → underreact Migration Plan

## Goal

Migrate `client/` from React 18 + Zustand + `lucide-react` to `underreact` (zero-VDOM, explicit `Signal<T>` & `Context` lifecycle) + `lucide` (via `underreact/x/icon`), keeping 100% behavioral parity across desktop, mobile PWA (iOS/Android gestures), native bridge, audio playback, and the existing test suite.

## Key Design Decisions & Trade-offs

1. **Vendor `underreact` into `client/src/vendor/underreact/`**
   - Copies `src/` and `x/` (`context`, `testing`, `icon`, `ui/*`) from `/Users/lielienan/Project/underreact` plus `scripts/check-underreact.ts`.
   - Removes runtime dependencies: `react`, `react-dom`, `zustand`, `lucide-react`, `@vitejs/plugin-react`, `@testing-library/react`, `@types/react`, `@types/react-dom`. Adds `lucide` (pure SVG data, zero React dependency).
   - `tsconfig.json` sets `"jsxImportSource": "underreact"` and `paths`; `vite.config.js` drops `@vitejs/plugin-react` and adds subpath aliases (longest subpath first).

2. **State Management (`src/store.ts`)**
   - Replace Zustand store with module-level fine-grained `Signal<T>` fields + action functions, plus a thin `useStore` compatibility facade (`getState()`, `setState()` for test resets) so non-UI tests (`store.test.ts`, etc.) migrate with minimal churn.
   - Components read store signals directly inside JSX or reactive thunks, eliminating whole-tree re-renders in `App.tsx`.

3. **Dependency Injection & External Subscriptions (`underreact/x/context`)**
   - Replace `src/AudioContext.ts` (`React.createContext`) with `createContextKey<AudioCtxValue>("AudioContext")`, `provide`, and `inject`.
   - Replace all 8 `useSyncExternalStore` calls (`audioEngine`, `playbackProgress`) with `fromExternal(ctx, subscribe, getSnapshot)`.

4. **Hooks → Explicit `Context` Helpers**
   - `useIsMobile(ctx)` -> `ReadonlySignal<boolean>` backed by `window.resize` + `ctx.defer`.
   - `useSwipeBack(ctx, options)` -> accepts reactive getters/signals and drops `flushSync` (underreact signal updates are synchronous).
   - `useMediaSession(ctx, options)` -> uses `ctx.watch` + `ctx.defer`.

5. **Component & JSX Rules**
   - Components run once: `(props, ctx) => ChildValue`. Dynamic props use `ReadonlySignal<T>` or `MaybeReactive<T>` + `read()`.
   - `style={{ ... }}` numeric lengths converted to explicit CSS strings (`"4px"`), verified via `check-underreact.ts` (`numeric-style-unit`).
   - Text `<input>` / `<textarea>` `onChange` -> `onInput`; `<svg>` camelCase attrs -> kebab-case; `dangerouslySetInnerHTML` -> `innerHTML`; `ModalOverlay` -> `underreact/x/ui/portal`; `ErrorBoundary` -> built-in `underreact` `<ErrorBoundary>`.
   - `useLayoutEffect` -> `ctx.onMount` (for mount-only) or `ctx.onMount(() => ctx.watch(...))` (for post-DOM-update reactive effects).

6. **Testing Strategy**
   - Replace `@testing-library/react` with `underreact/x/testing` (`render`, `cleanup`) + `@testing-library/dom` (`within`, `screen`, `fireEvent`, `waitFor`).
   - Update `src/__tests__/styleAudit.ts` if needed to support reactive style thunks `style={() => ({ ... })}` while preserving all design-token guarantees.

## Steps

1. **Foundation**: Vendor `underreact`, install `lucide`, update `package.json`, `tsconfig.json`, `vite.config.js`, and add `npm run check:jsx`.
2. **State & Hooks**: Migrate `src/store.ts`, `src/AudioContext.ts`, `src/hooks/useIsMobile.ts`, `src/hooks/useSwipeBack.ts`, `src/hooks/useMediaSession.ts`.
3. **Leaf & Medium Components**: Migrate `DemoBanner`, `ArchivedBanner`, `ErrorBoundary`, `Segmented`, `ModalOverlay`, `LoginForm`, `ManageModal`, `TrendChart`, `CollectionsPanel`, `PodcastPlayer`, `ArticleList`, `SettingsModal`, `AddFeedPanel`, `FeedSidebar`.
4. **Large Components & Entry**: Migrate `FeedsPanel`, `ArticleReader`, `pages/*`, `App.tsx`, `main.tsx`.
5. **Tests & Audit**: Migrate the 15 component test files to `underreact/x/testing` + `@testing-library/dom` and adapt `styleAudit.ts` if needed.
6. **Verification**: Run `npm run typecheck`, `npm test`, `npm run check:jsx`, and `npm run build` (including Service Worker build).

## Real Risks

- **Reactive prop leakage**: Passing plain values instead of signals/thunks to child components causes silent stale UI. Mitigated by `check-underreact.ts` and full test suite.
- **Mobile gesture & scroll timing**: iOS swipe-back and `ArticleList` scroll-top reset rely on synchronous DOM order; carefully mirror `ctx.onMount` + `ctx.watch` ordering.
- **`styleAudit.ts` AST assumptions**: Switching some `style={{ ... }}` to `style={() => ({ ... })}` must not bypass or break the existing style audit test.

## Outcome

- **Shipped on branch `feat/migrate-underreact`**:
  - Vendored `underreact` (`src/` + `x/`) into `client/src/vendor/underreact/` and `scripts/check-underreact.ts` into `client/scripts/check-underreact.ts`.
  - Removed `react`, `react-dom`, `zustand`, `lucide-react`, `@vitejs/plugin-react`, `@testing-library/react`, `@types/react`, and `@types/react-dom`; added `lucide`.
  - Migrated `store.ts` (signal-based store + `useStore` test facade), `AudioContext.ts` (`underreact/x/context`), all hooks (`useIsMobile`, `useSwipeBack` without `flushSync`, `useMediaSession`), all 16 UI components, all 3 mobile pages, `App.tsx`, `main.tsx`, and all 15 component test files (`underreact/x/testing` + `@testing-library/dom`).
- **Verification**:
  - `npm run typecheck`: PASS (`tsc --noEmit` + `tsc -p tsconfig.sw.json`).
  - `npm run check:jsx`: PASS (0 diagnostics across all components, pages, hooks, `App.tsx`, `main.tsx`).
  - `npm test`: PASS (**26/26 files, 331/331 tests**, including `styleScale.test.ts` design-token & color baseline audit).
  - `npm run build`: PASS in 440ms (`dist/assets/index-*.js` 167.82 kB / gzip 46.61 kB, `dist/sw.js` 27.51 kB / gzip 9.29 kB).
- **Deviations & Follow-up**:
  - Added 5 standard HTML attribute/event types (`lang`, `dateTime`, `enterKeyHint`, `onCompositionStart`, `onCompositionEnd`) to vendored `jsx-runtime.ts` — worth backporting to upstream `underreact`.
  - Worth doing a quick live smoke test on desktop + iOS/Android PWA (edge swipe-back, podcast playback, and article scroll-top reset) before merging `feat/migrate-underreact` into `main`.
