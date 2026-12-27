import {
  mount,
  read,
  type ChildValue,
  type Context,
  type MaybeReactive,
} from "underreact";
import { Fragment, jsx } from "underreact/jsx-runtime";

let scrollLockCount = 0;
let savedBodyOverflow = "";

/**
 * Reference-counted body scroll lock safe for nested overlays/modals.
 * Returns an idempotent unlock function.
 */
export function lockBodyScroll(): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }
  if (scrollLockCount === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  scrollLockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    scrollLockCount = Math.max(0, scrollLockCount - 1);
    if (scrollLockCount === 0 && typeof document !== "undefined") {
      document.body.style.overflow = savedBodyOverflow;
    }
  };
}

const escapeStack: Array<() => void> = [];

function handleGlobalEscape(e: KeyboardEvent): void {
  if (e.key !== "Escape" || escapeStack.length === 0) return;
  const top = escapeStack[escapeStack.length - 1];
  e.preventDefault();
  e.stopPropagation();
  top();
}

/**
 * Registers a LIFO Escape key handler so nested overlays close top-down
 * one at a time. Returns an idempotent unregister function.
 */
export function pushEscapeHandler(handler: () => void): () => void {
  if (typeof document === "undefined") {
    return () => {};
  }
  if (escapeStack.length === 0) {
    document.addEventListener("keydown", handleGlobalEscape);
  }
  escapeStack.push(handler);

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const idx = escapeStack.lastIndexOf(handler);
    if (idx !== -1) {
      escapeStack.splice(idx, 1);
    }
    if (escapeStack.length === 0 && typeof document !== "undefined") {
      document.removeEventListener("keydown", handleGlobalEscape);
    }
  };
}

export interface PortalOptions {
  container?: HTMLElement;
  lockScroll?: boolean;
  restoreFocus?: boolean;
  onEscape?: () => void;
}

/**
 * Mounts reactive portal content into `document.body` (or `options.container`)
 * while `open` is truthy, with automatic cleanup, LIFO Escape handling,
 * reference-counted scroll lock, and focus restoration.
 */
export function bindPortal(
  ctx: Context,
  open: MaybeReactive<boolean>,
  render: (portalCtx: Context) => ChildValue,
  options?: PortalOptions,
): void {
  ctx.watch(
    () => Boolean(read(open)),
    (isOpen, onCleanup) => {
      if (!isOpen || typeof document === "undefined") return;

      const prevFocused =
        options?.restoreFocus && document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;

      const unlockScroll = options?.lockScroll ? lockBodyScroll() : null;
      const popEscape = options?.onEscape
        ? pushEscapeHandler(options.onEscape)
        : null;

      const host = document.createElement("div");
      host.setAttribute("data-underreact-portal", "");
      (options?.container ?? document.body).appendChild(host);

      let cleaned = false;
      let unmountPortal: (() => void) | null = null;
      const cleanup = (): void => {
        if (cleaned) return;
        cleaned = true;
        popEscape?.();
        unmountPortal?.();
        host.remove();
        unlockScroll?.();
        if (prevFocused && prevFocused.isConnected) {
          prevFocused.focus();
        }
      };

      try {
        unmountPortal = mount(host, (_props, portalCtx) =>
          jsx(Fragment, { children: render(portalCtx) }),
        );
      } catch (err) {
        cleanup();
        throw err;
      }

      onCleanup(cleanup);
    },
    { immediate: true },
  );
}

export interface PortalProps extends PortalOptions {
  open: MaybeReactive<boolean>;
  render?: (portalCtx: Context) => ChildValue;
  children?: ChildValue | ((portalCtx: Context) => ChildValue);
}

export function Portal(props: PortalProps, ctx: Context): null {
  bindPortal(
    ctx,
    props.open,
    (portalCtx) => {
      if (props.render) {
        return props.render(portalCtx);
      }
      if (typeof props.children === "function" && props.children.length > 0) {
        return (props.children as (ctx: Context) => ChildValue)(portalCtx);
      }
      return (props.children as ChildValue) ?? null;
    },
    {
      container: props.container,
      lockScroll: props.lockScroll,
      restoreFocus: props.restoreFocus,
      onEscape: props.onEscape,
    },
  );
  return null;
}
