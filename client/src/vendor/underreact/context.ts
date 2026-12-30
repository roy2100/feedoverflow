import {
  batch,
  computed,
  effect,
  isSignal,
  signal,
  untrack,
  type ReadonlySignal,
} from "./signal";

export interface Resource<T> {
  readonly loading: ReadonlySignal<boolean>;
  readonly data: ReadonlySignal<T | undefined>;
  readonly err: ReadonlySignal<Error | undefined>;
  reload(): void;
}

export interface WatchOptions<T = unknown> {
  immediate?: boolean;
  flush?: "sync" | "post";
  equals?: (prev: T, next: T) => boolean;
}

/**
 * Shallow equality helper for `ctx.watch(..., { equals: shallowEqual })`.
 * Compares primitives/references via `Object.is`, arrays element-by-element,
 * and plain objects by own enumerable keys. Non-plain objects (`Date`, `Map`,
 * `Set`, class instances) are only equal when `Object.is(a, b)` is true.
 */
export function shallowEqual<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i += 1) {
      if (!Object.is(a[i], b[i])) return false;
    }
    return true;
  }
  const protoA = Object.getPrototypeOf(a);
  const protoB = Object.getPrototypeOf(b);
  if (
    (protoA !== Object.prototype && protoA !== null) ||
    (protoB !== Object.prototype && protoB !== null)
  ) {
    return false;
  }
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    const key = keysA[i];
    if (
      !Object.prototype.hasOwnProperty.call(b, key) ||
      !Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
    ) {
      return false;
    }
  }
  return true;
}

export interface Context {
  readonly parent: Context | null;
  readonly signal: AbortSignal;
  defer(fn: () => void): void;
  onMount(fn: () => void): void;
  derive(): Context;
  dispose(): void;
  watch<T>(
    source: ReadonlySignal<T> | (() => T),
    callback: (value: T, onCleanup: (fn: () => void) => void) => void,
    options?: WatchOptions<T>,
  ): () => void;
  resource<T, S = void>(
    source: ReadonlySignal<S> | (() => S) | null,
    fetcher: (sourceVal: S, abortSignal: AbortSignal) => Promise<T>,
  ): Resource<T>;
}

type ErrorHandler = (err: unknown) => boolean;

function runSafely(fn: () => void, label: string): void {
  try {
    fn();
  } catch (err) {
    console.error(`[underreact] ${label}:`, err);
  }
}

class ContextImpl implements Context {
  private controller?: AbortController;
  readonly parent: ContextImpl | null;
  private children: Set<ContextImpl> | null = null;
  private defers: Array<() => void> | null = null;
  private mountCallbacks: Array<() => void> | null = null;
  private errorHandler: ErrorHandler | null = null;
  mounted = false;
  disposed = false;

  constructor(parent: ContextImpl | null = null) {
    this.parent = parent;
    if (parent !== null) {
      if (parent.disposed) {
        this.disposed = true;
      } else {
        if (parent.children === null) {
          parent.children = new Set();
        }
        parent.children.add(this);
      }
    }
  }

  get signal(): AbortSignal {
    if (!this.controller) {
      this.controller = new AbortController();
      if (this.disposed) {
        this.controller.abort();
      }
    }
    return this.controller.signal;
  }

  defer(fn: () => void): void {
    if (this.disposed) {
      runSafely(fn, "error in deferred cleanup on disposed context");
      return;
    }
    if (this.defers === null) {
      this.defers = [fn];
    } else {
      this.defers.push(fn);
    }
  }

  onMount(fn: () => void): void {
    if (this.disposed) {
      console.warn("[underreact] ctx.onMount() called on an already-disposed Context (ignored).");
      return;
    }
    if (this.mounted) {
      try {
        fn();
      } catch (err) {
        if (!this._handleError(err)) {
          console.error("[underreact] error in ctx.onMount callback:", err);
        }
      }
      return;
    }
    if (this.mountCallbacks === null) {
      this.mountCallbacks = [fn];
    } else {
      this.mountCallbacks.push(fn);
    }
  }

  /** @internal Registers an error boundary handler on this context. */
  _setErrorHandler(handler: ErrorHandler): void {
    this.errorHandler = handler;
  }

  /** @internal Dispatches an error to the nearest ancestor error boundary. */
  _handleError(err: unknown): boolean {
    let cur: ContextImpl | null = this;
    while (cur !== null) {
      if (cur.errorHandler !== null && !cur.disposed) {
        return cur.errorHandler(err);
      }
      cur = cur.parent;
    }
    return false;
  }

  /** @internal Called by DOM runtime right after nodes are attached to the live DOM. */
  _flushMounts(): void {
    if (this.disposed || this.mounted) {
      return;
    }
    this.mounted = true;
    const fns = this.mountCallbacks;
    this.mountCallbacks = null;
    if (fns === null && this.children === null) {
      return;
    }
    untrack(() => {
      if (fns !== null) {
        for (let i = 0; i < fns.length; i += 1) {
          if (this.disposed) {
            return;
          }
          try {
            fns[i]();
          } catch (err) {
            if (!this._handleError(err)) {
              console.error("[underreact] error in ctx.onMount callback:", err);
            }
          }
        }
      }
      if (this.children !== null && this.children.size > 0) {
        for (const child of Array.from(this.children)) {
          child._flushMounts();
        }
      }
    });
  }

  derive(): Context {
    return new ContextImpl(this);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    if (this.parent !== null) {
      this.parent.children?.delete(this);
    }

    this.controller?.abort();

    // Cascade dispose to children in LIFO order of creation.
    if (this.children !== null) {
      const childrenSnapshot = Array.from(this.children);
      this.children = null;
      for (let i = childrenSnapshot.length - 1; i >= 0; i -= 1) {
        childrenSnapshot[i].dispose();
      }
    }

    // Run registered defer callbacks in LIFO order, isolating errors and tracking.
    this.mountCallbacks = null;
    this.errorHandler = null;
    if (this.defers !== null) {
      const defersSnapshot = this.defers;
      this.defers = null;
      untrack(() => {
        for (let i = defersSnapshot.length - 1; i >= 0; i -= 1) {
          runSafely(defersSnapshot[i], "error in ctx.defer callback");
        }
      });
    }
  }

  watch<T>(
    source: ReadonlySignal<T> | (() => T),
    callback: (value: T, onCleanup: (fn: () => void) => void) => void,
    options?: WatchOptions<T>,
  ): () => void {
    if (this.disposed) {
      console.warn("[underreact] ctx.watch() called on an already-disposed Context (ignored).");
      return () => {};
    }

    const derived: ReadonlySignal<T> = isSignal(source) ? source : computed(source);
    let initialized = false;
    let prevValue: T;
    let activeRunCleanups: Array<() => void> = [];
    let runToken = 0;
    let stopped = false;

    const flushCleanups = (): void => {
      const fns = activeRunCleanups;
      activeRunCleanups = [];
      untrack(() => {
        for (let i = fns.length - 1; i >= 0; i -= 1) {
          runSafely(fns[i], "error in watch onCleanup callback");
        }
      });
    };

    const invoke = (value: T): void => {
      if (this.disposed || stopped) {
        return;
      }
      flushCleanups();
      if (this.disposed || stopped) {
        return;
      }
      const myToken = ++runToken;
      const onCleanup = (fn: () => void): void => {
        if (this.disposed || stopped || myToken !== runToken) {
          runSafely(fn, "error in late watch onCleanup callback");
          return;
        }
        activeRunCleanups.push(fn);
      };
      try {
        untrack(() => callback(value, onCleanup));
      } catch (err) {
        runToken += 1;
        flushCleanups();
        throw err;
      }
    };

    const equals = options?.equals;
    let starting = true;
    const disposeEffect = effect(
      () => {
        if (this.disposed || stopped) {
          return;
        }
        const nextValue = derived.get();
        if (!initialized) {
          initialized = true;
          prevValue = nextValue;
          if (options?.immediate) {
            invoke(nextValue);
          }
          return;
        }
        if (equals ? untrack(() => equals(prevValue, nextValue)) : Object.is(prevValue, nextValue)) {
          return;
        }
        prevValue = nextValue;
        invoke(nextValue);
      },
      err => !starting && this._handleError(err),
      options?.flush === "post" ? { post: true } : undefined,
    );
    // Startup failures propagate to the caller for synchronous rollback.
    starting = false;

    const stop = (): void => {
      if (stopped) {
        return;
      }
      stopped = true;
      runToken += 1;
      disposeEffect();
      flushCleanups();
    };

    this.defer(stop);
    return stop;
  }

  resource<T, S = void>(
    source: ReadonlySignal<S> | (() => S) | null,
    fetcher: (sourceVal: S, abortSignal: AbortSignal) => Promise<T>,
  ): Resource<T> {
    const loading = signal(false);
    const data = signal<T | undefined>(undefined);
    const err = signal<Error | undefined>(undefined);

    let requestId = 0;
    let activeController: AbortController | null = null;

    const abortInFlight = (): void => {
      if (activeController !== null) {
        const previous = activeController;
        activeController = null;
        previous.abort();
      }
    };

    this.defer(abortInFlight);

    const runFetch = (sourceVal: S): void => {
      if (this.disposed) {
        return;
      }
      const id = ++requestId;
      abortInFlight();
      // Abort listeners may dispose the owner or start a newer request.
      if (this.disposed || id !== requestId) return;
      const controller = new AbortController();
      activeController = controller;

      batch(() => {
        loading.set(true);
        err.set(undefined);
      });

      const isCurrent = () =>
        !this.disposed && id === requestId && !controller.signal.aborted;
      if (!isCurrent()) return;

      const reject = (reason: unknown): void => {
        if (!isCurrent()) return;
        activeController = null;
        const error = reason instanceof Error ? reason : new Error(String(reason));
        batch(() => {
          err.set(error);
          loading.set(false);
        });
      };
      let promise: Promise<T>;
      try {
        promise = fetcher(sourceVal, controller.signal);
      } catch (thrown) {
        reject(thrown);
        return;
      }
      promise.then(result => {
        if (!isCurrent()) return;
        activeController = null;
        batch(() => {
          data.set(result);
          err.set(undefined);
          loading.set(false);
        });
      }, reject);
    };

    if (source === null) {
      if (!this.disposed) {
        runFetch(undefined as S);
      }
      return {
        loading,
        data,
        err,
        reload() {
          runFetch(undefined as S);
        },
      };
    }

    const derived: ReadonlySignal<S> = isSignal(source) ? source : computed(source);
    this.watch(
      derived,
      (val) => {
        runFetch(val);
      },
      { immediate: true },
    );

    return {
      loading,
      data,
      err,
      reload() {
        runFetch(untrack(() => derived.peek()));
      },
    };
  }
}

/** @internal Avoid allocating an AbortController just to check a render owner. */
export function isContextDisposed(ctx: Context): boolean {
  return ctx instanceof ContextImpl ? ctx.disposed : ctx.signal.aborted;
}

/** @internal A staged subtree is flushed by its parent after insertion. */
export function flushChildMounts(ctx: Context): void {
  if (ctx instanceof ContextImpl && ctx.parent?.mounted) {
    ctx._flushMounts();
  }
}

export function createRootContext(): Context {
  return new ContextImpl(null);
}

/** @internal */
export function flushContextMounts(ctx: Context): void {
  if (ctx instanceof ContextImpl) {
    ctx._flushMounts();
  }
}

/** @internal */
export function setContextErrorHandler(ctx: Context, handler: ErrorHandler): void {
  if (ctx instanceof ContextImpl) {
    ctx._setErrorHandler(handler);
  }
}

/** @internal */
export function dispatchContextError(ctx: Context, err: unknown): boolean {
  if (ctx instanceof ContextImpl) {
    return ctx._handleError(err);
  }
  return false;
}
