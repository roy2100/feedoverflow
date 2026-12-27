import { signal, type Context, type ReadonlySignal } from "../src/index";

/**
 * Typed key for passing values down a `Context` tree via `provide()` / `inject()`.
 */
export interface ContextKey<T> {
  readonly symbol: symbol;
  readonly name: string;
  readonly hasDefault: boolean;
  readonly defaultValue: T | undefined;
}

const contextValues = new WeakMap<Context, Map<symbol, unknown>>();

/**
 * Creates a typed `ContextKey` without a default value.
 * Calling `inject(ctx, key)` without an ancestor `provide()` will throw.
 */
export function createContextKey<T>(name?: string): ContextKey<T>;
/**
 * Creates a typed `ContextKey` with a fallback default value.
 */
export function createContextKey<T>(name: string, defaultValue: T): ContextKey<T>;
export function createContextKey<T>(
  name = "anonymous",
  defaultValue?: T,
): ContextKey<T> {
  const hasDefault = arguments.length >= 2;
  return {
    symbol: Symbol(name),
    name,
    hasDefault,
    defaultValue,
  };
}

/**
 * Binds `value` to `key` on `ctx` so `ctx` and all of its descendants can read it
 * via `inject(childCtx, key)`. Values are stored in a `WeakMap` keyed by `ctx`
 * and garbage-collected automatically when `ctx` is released.
 */
export function provide<T>(ctx: Context, key: ContextKey<T>, value: T): void {
  let map = contextValues.get(ctx);
  if (!map) {
    map = new Map<symbol, unknown>();
    contextValues.set(ctx, map);
  }
  map.set(key.symbol, value);
}

/**
 * Looks up `key` starting from `ctx` and walking up `ctx.parent`.
 * Returns `key.defaultValue` if provided on the key; otherwise throws.
 */
export function inject<T>(ctx: Context, key: ContextKey<T>): T {
  let cur: Context | null = ctx;
  while (cur !== null) {
    const map = contextValues.get(cur);
    if (map && map.has(key.symbol)) {
      return map.get(key.symbol) as T;
    }
    cur = cur.parent;
  }
  if (key.hasDefault) {
    return key.defaultValue as T;
  }
  throw new Error(
    `underreact/x/context: missing value for ContextKey("${key.name}"). Call provide(ctx, key, value) on this context or an ancestor.`,
  );
}

/**
 * Looks up `key` starting from `ctx` and walking up `ctx.parent`.
 * Returns `key.defaultValue` (or `undefined`) if no ancestor provided a value.
 */
export function injectOptional<T>(ctx: Context, key: ContextKey<T>): T | undefined {
  let cur: Context | null = ctx;
  while (cur !== null) {
    const map = contextValues.get(cur);
    if (map && map.has(key.symbol)) {
      return map.get(key.symbol) as T;
    }
    cur = cur.parent;
  }
  return key.hasDefault ? (key.defaultValue as T) : undefined;
}

/**
 * Bridges an external subscribe/getSnapshot store (e.g. audio engine, media query,
 * browser API, or legacy store) into a `ReadonlySignal<T>` whose subscription is
 * automatically cleaned up when `ctx` is disposed.
 */
export function fromExternal<T>(
  ctx: Context,
  subscribe: (onChange: () => void) => () => void,
  getSnapshot: () => T,
): ReadonlySignal<T> {
  const state = signal<T>(getSnapshot());
  if (ctx.signal.aborted) {
    return state;
  }
  const unsubscribe = subscribe(() => {
    if (!ctx.signal.aborted) {
      state.set(getSnapshot());
    }
  });
  ctx.defer(unsubscribe);
  return state;
}
