import {
  read,
  signal,
  type ChildValue,
  type Context,
  type MaybeReactive,
} from "underreact";
import { jsx, type JSX } from "underreact/jsx-runtime";
import { bindPortal } from "./portal";

export interface SelectOption<V extends string = string> {
  value: V;
  label: ChildValue;
  disabled?: boolean;
}

export interface SelectProps<V extends string = string> {
  value: MaybeReactive<V | "" | null | undefined>;
  onValueChange: (value: V) => void;
  options: MaybeReactive<readonly SelectOption<V>[]>;
  placeholder?: string;
  disabled?: MaybeReactive<boolean | undefined>;
  class?: MaybeReactive<string | undefined>;
  className?: MaybeReactive<string | undefined>;
  contentClass?: MaybeReactive<string | undefined>;
  optionClass?: MaybeReactive<string | undefined>;
  style?: MaybeReactive<
    string | Record<string, string | number | null | undefined> | undefined
  >;
  renderIcon?: () => ChildValue;
  renderIndicator?: () => ChildValue;
  "aria-label"?: MaybeReactive<string | undefined>;
}

function findNextEnabled<V extends string>(
  opts: readonly SelectOption<V>[],
  fromIdx: number,
  step: 1 | -1,
): number {
  const len = opts.length;
  if (len === 0) return -1;
  let idx = fromIdx;
  for (let i = 0; i < len; i += 1) {
    idx = (idx + step + len) % len;
    if (!opts[idx].disabled) return idx;
  }
  return -1;
}

// Keyboard navigation between triggers does not fire an outside mousedown.
const activeMenus = new WeakMap<Document, () => void>();

export function Select<V extends string>(
  props: SelectProps<V>,
  ctx: Context,
): JSX.Element {
  const open = signal(false);
  const highlighted = signal(-1);
  let triggerEl: HTMLButtonElement | null = null;
  let menuEl: HTMLDivElement | null = null;

  const close = () => {
    open.set(false);
    highlighted.set(-1);
  };

  const selectIndex = (idx: number) => {
    if (!open.peek() || read(props.disabled)) return;
    const opts = read(props.options);
    if (idx < 0 || idx >= opts.length) return;
    const opt = opts[idx];
    if (opt.disabled) return;
    props.onValueChange(opt.value);
    close();
  };

  const openMenu = () => {
    if (props.disabled && read(props.disabled)) return;
    const opts = read(props.options);
    const cur = read(props.value) ?? "";
    const curIdx = opts.findIndex((o) => o.value === cur && !o.disabled);
    highlighted.set(curIdx >= 0 ? curIdx : opts.findIndex((o) => !o.disabled));
    open.set(true);
  };

  const toggle = () => {
    if (open.get()) {
      close();
    } else {
      openMenu();
    }
  };

  const positionMenu = () => {
    if (!triggerEl || !menuEl || typeof window === "undefined") return;
    const rect = triggerEl.getBoundingClientRect();
    const menuRect = menuEl.getBoundingClientRect();
    const menuHeight = menuRect.height || 200;
    const menuWidth = Math.max(rect.width, menuRect.width || 120);
    const margin = 8;
    const gap = 4;

    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const top =
      spaceBelow >= menuHeight || spaceBelow >= spaceAbove
        ? Math.min(rect.bottom + gap, Math.max(margin, window.innerHeight - menuHeight - margin))
        : Math.max(margin, rect.top - menuHeight - gap);

    const left = Math.max(
      margin,
      Math.min(rect.left, window.innerWidth - menuWidth - margin),
    );

    menuEl.style.top = `${top}px`;
    menuEl.style.left = `${left}px`;
    menuEl.style.minWidth = `${Math.max(rect.width, 120)}px`;
  };

  bindPortal(
    ctx,
    open,
    (portalCtx) => {
      const previous = activeMenus.get(document);
      activeMenus.set(document, close);
      portalCtx.defer(() => {
        if (activeMenus.get(document) === close) activeMenus.delete(document);
      });
      previous?.();
      portalCtx.watch(() => !!read(props.disabled), disabled => {
        if (disabled) close();
      }, { immediate: true });

      const onDocDown = (e: MouseEvent) => {
        const target = e.target as Node | null;
        if (triggerEl?.contains(target) || menuEl?.contains(target)) return;
        close();
      };

      const onKeyDown = (e: KeyboardEvent) => {
        if (activeMenus.get(document) !== close || !open.peek()) return;
        const opts = read(props.options);
        if (e.key === "ArrowDown") {
          e.preventDefault();
          highlighted.update((i) => findNextEnabled(opts, i, 1));
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          highlighted.update((i) =>
            findNextEnabled(opts, i < 0 ? 0 : i, -1),
          );
        } else if (e.key === "Home") {
          e.preventDefault();
          highlighted.set(opts.findIndex((o) => !o.disabled));
        } else if (e.key === "End") {
          e.preventDefault();
          let last = -1;
          for (let i = opts.length - 1; i >= 0; i -= 1) {
            if (!opts[i].disabled) {
              last = i;
              break;
            }
          }
          highlighted.set(last);
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectIndex(highlighted.get());
        }
      };

      const onScrollOrResize = (e: Event) => {
        if (menuEl && e.target instanceof Node && menuEl.contains(e.target)) {
          return;
        }
        if (!triggerEl) {
          close();
          return;
        }
        const rect = triggerEl.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) {
          close();
          return;
        }
        positionMenu();
      };

      document.addEventListener("mousedown", onDocDown);
      document.addEventListener("keydown", onKeyDown);
      window.addEventListener("resize", onScrollOrResize);
      window.addEventListener("scroll", onScrollOrResize, true);
      portalCtx.defer(() => {
        document.removeEventListener("mousedown", onDocDown);
        document.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("resize", onScrollOrResize);
        window.removeEventListener("scroll", onScrollOrResize, true);
        menuEl = null;
      });

      portalCtx.onMount(() => {
        positionMenu();
      });

      portalCtx.watch(
        () => read(props.options),
        (opts) => {
          const curIdx = highlighted.peek();
          if (curIdx < 0 || curIdx >= opts.length || opts[curIdx]?.disabled) {
            const cur = read(props.value) ?? "";
            const selectedIdx = opts.findIndex((o) => o.value === cur && !o.disabled);
            highlighted.set(
              selectedIdx >= 0 ? selectedIdx : opts.findIndex((o) => !o.disabled),
            );
          }
          positionMenu();
        },
      );

      return jsx("div", {
        ref: (el: Element) => {
          menuEl = el as HTMLDivElement;
        },
        role: "listbox",
        "data-state": "open",
        "data-select-content": "",
        class: props.contentClass,
        style: {
          position: "fixed",
          top: "0px",
          left: "0px",
          minWidth: "120px",
          zIndex: "200",
        },
        children: () => {
          const opts = read(props.options);
          return opts.map((opt, idx) =>
            jsx("div", {
              role: "option",
              "aria-selected": () => (read(props.value) ?? "") === opt.value,
              "aria-disabled": opt.disabled ? "true" : undefined,
              "data-state": () =>
                (read(props.value) ?? "") === opt.value ? "checked" : "unchecked",
              "data-disabled": opt.disabled ? "" : undefined,
              "data-highlighted": () =>
                highlighted.get() === idx ? "" : undefined,
              class: props.optionClass,
              onMouseEnter: () => {
                if (!opt.disabled) highlighted.set(idx);
              },
              onMouseDown: (e: MouseEvent) => {
                e.preventDefault();
                selectIndex(idx);
              },
              children: [
                jsx("span", { children: opt.label }),
                props.renderIndicator
                  ? () =>
                      (read(props.value) ?? "") === opt.value
                        ? props.renderIndicator!()
                        : null
                  : null,
              ],
            }),
          );
        },
      });
    },
    {
      restoreFocus: true,
      onEscape: close,
    },
  );

  return jsx("button", {
    ref: (el: Element) => {
      triggerEl = el as HTMLButtonElement;
    },
    type: "button",
    role: "combobox",
    disabled: props.disabled,
    "aria-expanded": open,
    "aria-haspopup": "listbox",
    "aria-label": props["aria-label"],
    "data-state": () => (open.get() ? "open" : "closed"),
    "data-placeholder": () => {
      const cur = read(props.value) ?? "";
      const found = read(props.options).find((o) => o.value === cur);
      return found ? undefined : "";
    },
    class: props.class ?? props.className,
    style: props.style,
    onClick: toggle,
    onKeyDown: (e: KeyboardEvent) => {
      if (!open.get() && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        e.stopPropagation();
        openMenu();
      }
    },
    children: [
      jsx("span", {
        children: () => {
          const cur = read(props.value) ?? "";
          const found = read(props.options).find((o) => o.value === cur);
          return found ? found.label : (props.placeholder ?? "");
        },
      }),
      props.renderIcon ? props.renderIcon() : null,
    ],
  });
}
