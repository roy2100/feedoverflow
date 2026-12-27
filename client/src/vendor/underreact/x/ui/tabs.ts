import {
  read,
  type ChildValue,
  type Context,
  type MaybeReactive,
} from "underreact";
import { jsx, type JSX } from "underreact/jsx-runtime";

export interface TabOption<V extends string = string> {
  value: V;
  label: ChildValue;
  disabled?: boolean;
}

export interface TabsProps<V extends string = string> {
  value: MaybeReactive<V>;
  onValueChange: (value: V) => void;
  options: MaybeReactive<readonly TabOption<V>[]>;
  orientation?: "horizontal" | "vertical";
  loop?: boolean;
  class?: MaybeReactive<string | undefined>;
  className?: MaybeReactive<string | undefined>;
  tabClass?: MaybeReactive<string | undefined>;
  style?: MaybeReactive<
    string | Record<string, string | number | null | undefined> | undefined
  >;
  "aria-label"?: MaybeReactive<string | undefined>;
}

function findNextEnabled<V extends string>(
  opts: readonly TabOption<V>[],
  fromIdx: number,
  step: 1 | -1,
  loop: boolean,
): number {
  const len = opts.length;
  if (len === 0) return -1;
  let idx = fromIdx;
  for (let i = 0; i < len; i += 1) {
    idx += step;
    if (idx >= len) {
      if (!loop) return -1;
      idx = 0;
    } else if (idx < 0) {
      if (!loop) return -1;
      idx = len - 1;
    }
    if (!opts[idx].disabled) {
      return idx;
    }
  }
  return -1;
}

export function Tabs<V extends string>(
  props: TabsProps<V>,
  _ctx: Context,
): JSX.Element {
  const orientation = props.orientation ?? "horizontal";
  const loop = props.loop ?? true;
  let listEl: HTMLDivElement | null = null;

  const focusTabAt = (index: number) => {
    const buttons = listEl?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    buttons?.[index]?.focus();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const opts = read(props.options);
    if (opts.length === 0) return;

    const cur = read(props.value);
    const curIdx = opts.findIndex((o) => o.value === cur);

    const nextKey = orientation === "vertical" ? "ArrowDown" : "ArrowRight";
    const prevKey = orientation === "vertical" ? "ArrowUp" : "ArrowLeft";

    let targetIdx = -1;
    if (e.key === nextKey) {
      targetIdx = findNextEnabled(opts, curIdx, 1, loop);
    } else if (e.key === prevKey) {
      targetIdx = findNextEnabled(opts, curIdx, -1, loop);
    } else if (e.key === "Home") {
      targetIdx = opts.findIndex((o) => !o.disabled);
    } else if (e.key === "End") {
      for (let i = opts.length - 1; i >= 0; i -= 1) {
        if (!opts[i].disabled) {
          targetIdx = i;
          break;
        }
      }
    } else {
      return;
    }

    e.preventDefault();
    if (targetIdx !== -1 && targetIdx !== curIdx) {
      props.onValueChange(opts[targetIdx].value);
      focusTabAt(targetIdx);
    } else if (targetIdx !== -1) {
      focusTabAt(targetIdx);
    }
  };

  return jsx("div", {
    ref: (el: Element) => {
      listEl = el as HTMLDivElement;
    },
    role: "tablist",
    "aria-orientation": orientation,
    "aria-label": props["aria-label"],
    class: props.class ?? props.className,
    style: props.style,
    onKeyDown,
    children: () => {
      const opts = read(props.options);
      return opts.map((opt) =>
        jsx("button", {
          type: "button",
          role: "tab",
          disabled: opt.disabled,
          class: props.tabClass,
          "data-state": () =>
            read(props.value) === opt.value ? "active" : "inactive",
          "data-disabled": opt.disabled ? "" : undefined,
          "aria-selected": () => read(props.value) === opt.value,
          tabIndex: () => (read(props.value) === opt.value ? 0 : -1),
          onClick: () => {
            if (!opt.disabled && read(props.value) !== opt.value) {
              props.onValueChange(opt.value);
            }
          },
          children: opt.label,
        }),
      );
    },
  });
}
