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
  - `const stop = ctx.watch(source, (val, onCleanup) => { ... }, { immediate?: boolean, flush?: "sync" | "post", equals?: (prev, next) => boolean })` -> explicit watcher returning an idempotent `stop()` disposer; `onCleanup` runs untracked before re-execution, on error rollback, and on dispose. Use `flush: "post"` when reactive updates need to read updated DOM (e.g. `scrollHeight`, `focus()`, `scrollIntoView()`) synchronously after DOM bindings flush; pair with `ctx.onMount` if initial mounted DOM also needs to be read. Returning a fresh array/object over derived expressions breaks default `Object.is` deduplication — pass `{ equals: shallowEqual }` (exported from `underreact`) or watch primitive values.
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

## Lazy-Loading Heavy Modules

`underreact` intentionally has no `lazy()` or `<Suspense>` API. For heavy optional dependencies (Three.js, Monaco, PDF viewers), compose dynamic `import()` with `ctx.resource()` so loading and error states stay explicit:

```tsx
function HeavyPanel(props: { id: string }, ctx: Context) {
  const mod = ctx.resource(null, () => import("./HeavyView"));
  return (
    <div>
      {() => {
        if (mod.err.get()) return <button onClick={mod.reload}>Failed to load — Retry</button>;
        const View = mod.data.get()?.default;
        return View ? <View id={props.id} /> : <span>Loading…</span>;
      }}
    </div>
  );
}
```

## Anti-Patterns (DO NOT DO)

- **NEVER call `.get()` or `read()` directly at top level of JSX**:
  - Bad: `<div>{count.get()}</div>` or `<div>{read(label)}</div>` (evaluates once, never updates!)
  - Good: `<div>{count}</div>` or `<div>{() => count.get() * 2}</div>` or `<div>{() => read(label)}</div>`
- **NEVER combine `innerHTML` and `children` on the same element** (throws explicitly to prevent lost anchors and leaked subscriptions).
- **NEVER use React hooks or implicit cleanup** (`useState`, `useEffect`, `onCleanup`). Use `signal()` and `ctx.watch()` / `ctx.defer()`.
- **NEVER forget `ctx.defer`** when attaching `window` / `document` listeners or `setInterval`. After `await` / `.then()`, check `if (ctx.signal.aborted) return` before creating new timers or follow-up effects (`ctx.defer()` already ran at unmount and will not clean up late timers).
- **NEVER rely on `Proxy` or mutating objects in place**: always call `sig.set(next)` / `sig.update(...)` with a new reference.
- **NEVER read an object/array signal directly inside a JSX branch thunk that returns elements** (`{() => { const s = objSig.get(); return <span>{s.label}</span>; }}`): every new object reference tears down and remounts the branch (replaying CSS animations, losing local state, destroying `<input>` focus when `.map()`-ing form rows, or remounting open editors when a list signal read inside the branch getter updates). Derive primitive `computed()` guards (`string` / `boolean` / `number`) and use keyed `<For>` with per-field signals so branches stay mounted (`dom.ts` already untracks component setup and branch materialization, so the hazard is specifically inside the branch getter body). Also avoid building `JSXElement` arrays inside `computed()`: `jsx()` returns plain descriptor objects, so unrelated dependency updates produce fresh descriptors and trigger unnecessary consumer-side rematerialization.
- **NEVER bind a parent `ctx.onMount` observer to a `ref` inside a conditional JSX branch**: `ref` fires **once on mount** with `T` (never with `null` on unmount), so when a conditional branch swaps nodes, a parent `ResizeObserver` / `IntersectionObserver` stays stuck on the detached element. Bind it in the branch child's `ctx.onMount`, or store the node in a signal and use `ctx.watch(elSig, (el, onCleanup) => ...)`.
- **NEVER lazy-load every route by default**: `underreact` apps are small enough (~100–200 KB gzip) that per-route splitting mostly creates tiny shared-icon chunks and route-switch loading flashes (and yields zero bandwidth savings in desktop WebViews or SW-precached PWAs). Reserve dynamic `import()` for genuinely heavy optional dependencies (e.g. `three`, `monaco-editor`, PDF/Shiki).
- **NEVER assume React DOM quirks**:
  - Use `onInput` for text `<input>` / `<textarea>` live updates (`onChange` is for checkboxes / `<select>`).
  - JSX `on*` event names are lowercased (`onClick` -> `click`); for case-sensitive custom events or listener options (`passive`, `capture`), bind via `ref` + `addEventListener` + `ctx.defer`.
  - Use standard kebab-case SVG attributes (`stroke-width`, `stroke-linecap`), not React camelCase (`strokeWidth`).
  - Always include explicit CSS units in `style` objects (`{ marginTop: "2px" }`, never `{ marginTop: 2 }`).

> If your project also vendored `check-underreact.ts`, run it (e.g. `pnpm run check:jsx`) after editing `.tsx` files to catch bare `.get()` reads, React prop leftovers, numeric style units, and SVG/input mistakes statically.
