import {
  createElement,
  createRootContext,
  mount,
  type ChildValue,
  type Component,
  type Context,
} from "../src/index";

export interface RenderOptions {
  /** Existing DOM element to mount into. When omitted, a `<div>` is created and appended to `baseElement`. */
  container?: Element;
  /** Parent element where an auto-created container is appended. Defaults to `document.body`. */
  baseElement?: Element;
  /** Optional hook executed with the wrapper `Context` before rendering `ui` (e.g. to call `provide(ctx, ...)`). */
  setup?: (ctx: Context) => void;
}

export interface RenderResult {
  readonly container: Element;
  readonly baseElement: Element;
  /** Unmounts the rendered tree and removes the auto-created container (if any). Idempotent. */
  unmount: () => void;
}

export interface RenderHookResult<T> {
  readonly result: T;
  readonly ctx: Context;
  /** Disposes the hook's `Context`. Idempotent. */
  unmount: () => void;
}

const activeCleanups = new Set<() => void>();

/**
 * Mounts an underreact component or JSX element into the DOM for testing.
 * Zero runtime dependencies; works directly with native DOM queries or
 * `@testing-library/dom`'s `within(container)` / `screen`.
 */
export function render(
  ui: Component<Record<string, never>> | Exclude<ChildValue, () => ChildValue>,
  options: RenderOptions = {},
): RenderResult {
  const baseElement = options.baseElement ?? document.body;
  const ownContainer = options.container === undefined;
  const container = options.container ?? document.createElement("div");

  if (ownContainer && container.parentNode === null) {
    baseElement.appendChild(container);
  }

  let unmountRaw: () => void;
  try {
    if (options.setup) {
      const setup = options.setup;
      const TestWrapper: Component<Record<string, never>> = (_props, ctx) => {
        setup(ctx);
        return typeof ui === "function" ? createElement(ui, null) : ui;
      };
      unmountRaw = mount(container, TestWrapper);
    } else {
      unmountRaw = mount(container, ui);
    }
  } catch (err) {
    if (ownContainer && container.parentNode !== null) {
      container.parentNode.removeChild(container);
    }
    throw err;
  }

  let disposed = false;
  const unmount = () => {
    if (disposed) return;
    disposed = true;
    activeCleanups.delete(unmount);
    try {
      unmountRaw();
    } finally {
      if (ownContainer && container.parentNode !== null) {
        container.parentNode.removeChild(container);
      }
    }
  };

  activeCleanups.add(unmount);
  return { container, baseElement, unmount };
}

/**
 * Runs a setup function with an isolated root `Context` and registers it with
 * `cleanup()`. Useful for testing watchers, resources, and `fromExternal()`.
 */
export function renderHook<T>(fn: (ctx: Context) => T): RenderHookResult<T> {
  const ctx = createRootContext();
  let result: T;
  try {
    result = fn(ctx);
  } catch (err) {
    ctx.dispose();
    throw err;
  }

  let disposed = false;
  const unmount = () => {
    if (disposed) return;
    disposed = true;
    activeCleanups.delete(unmount);
    ctx.dispose();
  };

  activeCleanups.add(unmount);
  return { result, ctx, unmount };
}

/**
 * Unmounts all trees and hooks created by `render()` / `renderHook()` in LIFO order.
 * Call this in `afterEach(cleanup)`.
 */
export function cleanup(): void {
  const snapshot = Array.from(activeCleanups).reverse();
  for (let i = 0; i < snapshot.length; i += 1) {
    snapshot[i]();
  }
}
