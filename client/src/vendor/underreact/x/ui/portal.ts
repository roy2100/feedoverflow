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
  // Each registration needs its own identity even for a shared callback.
  const entry = () => handler();
  escapeStack.push(entry);

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const idx = escapeStack.indexOf(entry);
    if (idx !== -1) {
      escapeStack.splice(idx, 1);
    }
    if (escapeStack.length === 0 && typeof document !== "undefined") {
      document.removeEventListener("keydown", handleGlobalEscape);
    }
  };
}

interface FocusEntry {
  host: HTMLElement;
  target: HTMLElement | null;
  owner?: FocusEntry;
}

const focusStack: FocusEntry[] = [];

function trackFocus(host: HTMLElement, restore: boolean): () => void {
  const target = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const entry: FocusEntry = {
    host,
    target,
    owner: focusStack.slice().reverse().find(frame => frame.host.contains(target)),
  };
  focusStack.push(entry);
  return () => {
    const index = focusStack.indexOf(entry);
    focusStack.splice(index, 1);
    // If a lower layer goes away first, pass its return target on to
    // any overlay that would otherwise restore focus into a detached host.
    for (let i = index; i < focusStack.length; i++) {
      const frame = focusStack[i];
      if (frame.owner === entry) {
        frame.owner = entry.owner;
        frame.target = entry.target;
      }
    }
    if (restore && index === focusStack.length && entry.target?.isConnected) {
      entry.target.focus();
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

      const host = document.createElement("div");
      host.setAttribute("data-underreact-portal", "");
      (options?.container ?? document.body).appendChild(host);
      const releaseFocus = trackFocus(host, !!options?.restoreFocus);
      const unlockScroll = options?.lockScroll ? lockBodyScroll() : null;
      const popEscape = options?.onEscape
        ? pushEscapeHandler(options.onEscape)
        : null;

      let cleaned = false;
      let unmountPortal: (() => void) | null = null;
      const cleanup = (): void => {
        if (cleaned) return;
        cleaned = true;
        popEscape?.();
        unmountPortal?.();
        host.remove();
        unlockScroll?.();
        releaseFocus();
      };

      try {
        unmountPortal = mount(
          host,
          (_props, portalCtx) =>
            jsx(Fragment, { children: render(portalCtx) }),
          ctx,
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
