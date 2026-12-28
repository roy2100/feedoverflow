# underreact — Core Agent Guide

`underreact` is a Go-style, zero-magic, zero-VDOM TSX framework. Components run **once** on mount; all reactivity is explicit via `Signal<T>` and all lifecycle cleanup is explicit via `ctx: Context`.

## Core API

- **State (`signal.ts`)**:
  - `const count = signal(0)` -> `count.get()`, `count.peek()`, `count.set(1)`, `count.update(n => n + 1)`.
  - `const doubled = computed(() => count.get() * 2)` -> lazy, cached, glitch-free `ReadonlySignal<T>`.
  - `batch(() => { a.set(1); b.set(2); })` -> coalesces synchronous writes.
  - `untrack(() => sig.get())` -> reads signals without establishing reactive dependencies.
  - `MaybeReactive<T>` & `read(val)` -> accept plain values, `ReadonlySignal<T>`, or thunks `() => T` in reusable component props without rewriting unwrap helpers.
- **Lifecycle & Async (`context.ts`)**:
  - Every component has signature `(props: P, ctx: Context) => ChildValue`.
  - `ctx.defer(fn)` -> runs cleanup in LIFO order when component/branch unmounts.
  - `ctx.onMount(fn)` -> runs once after the component's DOM nodes are attached to the document (use for `focus()` / layout measurement). Errors dispatch to the nearest ancestor `<ErrorBoundary>` when present.
  - `ctx.signal` -> `AbortSignal`, automatically aborted on dispose.
  - `ctx.derive()` / `ctx.dispose()` -> child context cascaded with parent.
  - `const stop = ctx.watch(source, (val, onCleanup) => { ... }, { immediate?: boolean })` -> explicit watcher returning an idempotent `stop()` disposer; `onCleanup` runs untracked before re-execution, on error rollback, and on dispose.
  - `const res = ctx.resource(sourceOrNull, (val, abortSignal) => fetch(...))` -> exposes `res.loading`, `res.data`, `res.err`, `res.reload()`. Auto-aborts previous in-flight request on source change or dispose.
- **DOM, List & Routing (`dom.ts`, `for.ts`, `error-boundary.ts`, `router.ts`)**:
  - `mount(container, App)` or `mount(container, <App />)` -> returns `unmount()`.
  - `<For each={items} key={(it) => it.id}>{(item, itemCtx) => <Row item={item} />}</For>` -> `item` is a `ReadonlySignal<T>` updated in place when the same key changes; DOM nodes are reused, removed `itemCtx` is disposed, and duplicate keys throw explicitly.
  - `<ErrorBoundary fallback={(err, reset) => ...}>{children}</ErrorBoundary>` -> isolates synchronous render/update/`onMount` crashes per panel, disposes partial `ctx`, forwards fallback errors to outer boundaries, and recovers via `reset()`.
  - `<Router routes={[{ path: "/notes/:id", component: NoteView }]} fallback={NotFound} />`, `navigate("/notes/1", { replace?: boolean })`, `currentRoute`, or isolated `createRouter({ mode: "hash" | "history" | "memory" })` -> exposes `currentRoute`, `pathname`, and `search` signals (`Router` subscribes to `pathname` only, so query/hash updates do not remount active routes; default router is lazily initialized for tree-shaking).

## Reactive Binding Rules (CRITICAL)

1. **Direct Signal**: `<div>{count}</div>`, `<input value={query} />` -> fine-grained reactive update.
2. **Thunk**: `<div>{() => count.get() * 2}</div>`, `{() => show.get() ? <A /> : <B />}` -> reactive; switching branches disposes old `ctx` before mounting new branch.
3. **Plain value**: `<div>{label}</div>` -> static, written once.

## Anti-Patterns (DO NOT DO)

- **NEVER call `.get()` or `read()` directly at top level of JSX**:
  - Bad: `<div>{count.get()}</div>` or `<div>{read(label)}</div>` (evaluates once, never updates!)
  - Good: `<div>{count}</div>` or `<div>{() => count.get() * 2}</div>` or `<div>{() => read(label)}</div>`
- **NEVER combine `innerHTML` and `children` on the same element** (throws explicitly to prevent lost anchors and leaked subscriptions).
- **NEVER use React hooks or implicit cleanup** (`useState`, `useEffect`, `onCleanup`). Use `signal()` and `ctx.watch()` / `ctx.defer()`.
- **NEVER forget `ctx.defer`** when attaching `window` / `document` listeners or `setInterval`.
- **NEVER rely on `Proxy` or mutating objects in place**: always call `sig.set(next)` / `sig.update(...)` with a new reference.
- **NEVER read an object/array signal directly inside a JSX branch thunk that returns elements** (`{() => { const s = objSig.get(); return <span>{s.label}</span>; }}`): every new object reference will tear down and remount the branch (replaying CSS animations and losing local state). Derive primitive `computed()` guards (`string` / `boolean` / `number`) so `Object.is` deduplication keeps the branch mounted.
- **NEVER assume React DOM quirks**:
  - Use `onInput` for text `<input>` / `<textarea>` live updates (`onChange` is for checkboxes / `<select>`).
  - JSX `on*` event names are lowercased (`onClick` -> `click`); for case-sensitive custom events or listener options (`passive`, `capture`), bind via `ref` + `addEventListener` + `ctx.defer`.
  - Use standard kebab-case SVG attributes (`stroke-width`, `stroke-linecap`), not React camelCase (`strokeWidth`).
  - Always include explicit CSS units in `style` objects (`{ marginTop: "2px" }`, never `{ marginTop: 2 }`).

> If your project also vendored `check-underreact.ts`, run it (e.g. `pnpm run check:jsx`) after editing `.tsx` files to catch bare `.get()` reads, React prop leftovers, numeric style units, and SVG/input mistakes statically.
