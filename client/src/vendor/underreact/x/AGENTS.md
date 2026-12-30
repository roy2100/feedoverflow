# underreact/x — Official Extensions Agent Guide

Zero-runtime-dependency opt-in modules modeled after Go's `x/` packages. Each module can be vendored independently and follows the core reactivity and `ctx: Context` lifecycle rules in `../AGENTS.md`.

## Modules

- **`underreact/x/context`** (`context.ts`):
  - `createContextKey<T>(name, defaultValue?)`, `provide(ctx, key, val)`, `inject(ctx, key)`, `injectOptional(ctx, key)` -> Go-style dependency passing along `ctx.parent` (backed by `WeakMap`, zero Provider wrappers).
  - `fromExternal(ctx, subscribe, getSnapshot)` -> bridges external subscribe/snapshot stores into a `ReadonlySignal<T>` with automatic `ctx.defer` cleanup.
- **`underreact/x/testing`** (`testing.ts`):
  - `render(ui, { container?, baseElement?, setup? })`, `renderHook(fn)`, and `cleanup()` -> zero-dependency test harness compatible with native DOM queries or `@testing-library/dom`.
- **`underreact/x/icon`** (`icon/lucide.ts`):
  - `<Icon icon={Search} size={18} strokeWidth={2} />` -> structural `IconNode` adapter compatible with `lucide` icon exports (zero dependency on `lucide`; supports reactive `MaybeReactive` props).
- **`underreact/x/ui/*`** (headless, unstyled primitives using `data-state` & WAI-ARIA):
  - `underreact/x/ui/portal` (`ui/portal.ts`): `Portal`, `bindPortal`, reference-counted `lockBodyScroll()`, and LIFO `pushEscapeHandler()` for nested overlays. Supports reactive zero-arg thunk `children` or explicit `render={(portalCtx) => ...}`.
  - `underreact/x/ui/dialog` (`ui/dialog.ts`): `Dialog`, `AlertDialog`, and promise-based `createConfirm<T>()` (auto-settles superseded prompts with `false`). Supports reactive zero-arg thunk `children` or explicit `render={({ close }, ctx) => ...}`, plus optional `onEscape` (invoked on Escape when `closeOnEscape !== false`, defaulting to `onClose`, for unwinding multi-step sub-views while backdrop click calls `onClose`).
  - `underreact/x/ui/tabs` (`ui/tabs.ts`): `Tabs` with horizontal/vertical arrow keys, `Home`/`End`, disabled skipping, and roving DOM focus.
  - `underreact/x/ui/select` (`ui/select.ts`): `Select` with viewport-aware flip positioning, keyboard navigation, LIFO Escape, and `renderIcon`/`renderIndicator` slots.
  - `underreact/x/ui/popover` (`ui/popover.ts`): `Popover` with controlled/uncontrolled state, viewport-aware flip & align positioning, custom `renderTrigger` or built-in button trigger, outside-click dismissal, and LIFO Escape.

## Usage Notes

- **Styling**: `x/ui/*` primitives ship with zero CSS. Style open/closed/active states via `data-state` attributes and your own class names.
- **Explicit lifetimes**: `provide`, `fromExternal`, and all `x/ui/*` overlays/listeners bind cleanup to the passed `ctx: Context` — always pass the current component or branch `ctx`.
- **`fromExternal` granularity**: Slice the smallest primitive value in `getSnapshot` (e.g. `() => engine.getSnapshot().isPlaying`), never an entire high-frequency snapshot object that would trigger unrelated updates on every tick.
- **Vendoring**: Adjacent `*.test.tsx` files are tests for this repo and can be omitted when copying `x/` into a host project.
