import {
  signal,
  type ChildValue,
  type Context,
  type MaybeReactive,
  type ReadonlySignal,
} from "underreact";
import { Fragment, jsx } from "underreact/jsx-runtime";
import { bindPortal } from "./portal";

export interface DialogProps {
  open: MaybeReactive<boolean>;
  onClose: () => void;
  /**
   * Optional handler invoked when Escape is pressed while `closeOnEscape !== false`.
   * Defaults to `onClose`. Ignored when `closeOnEscape === false` (Escape is still
   * consumed to shield lower overlay layers).
   */
  onEscape?: () => void;
  role?: "dialog" | "alertdialog";
  closeOnOverlayClick?: boolean;
  closeOnEscape?: boolean;
  lockScroll?: boolean;
  restoreFocus?: boolean;
  container?: HTMLElement;
  overlayClass?: MaybeReactive<string | undefined>;
  contentClass?: MaybeReactive<string | undefined>;
  contentStyle?: MaybeReactive<
    string | Record<string, string | number | null | undefined> | undefined
  >;
  "aria-label"?: MaybeReactive<string | undefined>;
  "aria-labelledby"?: MaybeReactive<string | undefined>;
  "aria-describedby"?: MaybeReactive<string | undefined>;
  render?: (api: { close: () => void }, ctx: Context) => ChildValue;
  children?: ChildValue | ((api: { close: () => void }, ctx: Context) => ChildValue);
}

export function Dialog(props: DialogProps, ctx: Context): null {
  const role = props.role ?? "dialog";
  const closeOnOverlayClick =
    props.closeOnOverlayClick ?? role !== "alertdialog";
  const closeOnEscape = props.closeOnEscape ?? true;
  const lockScroll = props.lockScroll ?? true;
  const restoreFocus = props.restoreFocus ?? true;

  bindPortal(
    ctx,
    props.open,
    (portalCtx) => {
      const content = props.render
        ? props.render({ close: props.onClose }, portalCtx)
        : typeof props.children === "function" && props.children.length > 0
          ? (
              props.children as (
                api: { close: () => void },
                ctx: Context,
              ) => ChildValue
            )({ close: props.onClose }, portalCtx)
          : ((props.children as ChildValue) ?? null);

      return jsx(Fragment, {
        children: [
          jsx("div", {
            class: props.overlayClass,
            "data-state": "open",
            "data-dialog-overlay": "",
            onClick: closeOnOverlayClick ? () => props.onClose() : undefined,
          }),
          jsx("div", {
            role,
            "aria-modal": "true",
            "aria-label": props["aria-label"],
            "aria-labelledby": props["aria-labelledby"],
            "aria-describedby": props["aria-describedby"],
            "data-state": "open",
            "data-dialog-content": "",
            class: props.contentClass,
            style: props.contentStyle,
            children: content,
          }),
        ],
      });
    },
    {
      container: props.container,
      lockScroll,
      restoreFocus,
      // A non-dismissible modal still shields lower layers from Escape.
      onEscape: () => {
        if (!closeOnEscape) return;
        (props.onEscape ?? props.onClose)();
      },
    },
  );

  return null;
}

export type AlertDialogProps = Omit<DialogProps, "role">;

export function AlertDialog(props: AlertDialogProps, ctx: Context): null {
  return Dialog(
    {
      ...props,
      role: "alertdialog",
      closeOnOverlayClick: props.closeOnOverlayClick ?? false,
    },
    ctx,
  );
}

export interface ConfirmController<T> {
  readonly current: ReadonlySignal<T | null>;
  confirm(payload: T): Promise<boolean>;
  resolve(value: boolean): void;
}

/**
 * Headless promise-based confirm controller.
 * If `confirm()` is called while a previous prompt is pending, the previous
 * promise is settled with `false` so callers never hang.
 */
export function createConfirm<T>(): ConfirmController<T> {
  const current = signal<T | null>(null);
  let activeResolver: ((value: boolean) => void) | null = null;

  function resolve(value: boolean): void {
    const fn = activeResolver;
    activeResolver = null;
    fn?.(value);
    current.set(null);
  }

  function confirm(payload: T): Promise<boolean> {
    if (activeResolver !== null) {
      const prev = activeResolver;
      activeResolver = null;
      prev(false);
    }
    let resolver!: (value: boolean) => void;
    const promise = new Promise<boolean>((res) => {
      resolver = res;
    });
    activeResolver = resolver;
    current.set(payload);
    return promise;
  }

  return {
    current,
    confirm,
    resolve,
  };
}
