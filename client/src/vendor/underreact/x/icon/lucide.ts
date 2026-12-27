import { isSignal, read, type Context, type MaybeReactive } from "underreact";
import { jsx, type JSX } from "underreact/jsx-runtime";

/**
 * Structural icon definition compatible with `lucide` icon exports
 * (e.g. `import { Search } from "lucide"`), requiring zero runtime dependency.
 */
export type IconNode = readonly (readonly [
  tag: string,
  attrs: Readonly<Record<string, string | number | undefined>>,
])[];

export interface IconProps {
  icon: MaybeReactive<IconNode>;
  size?: MaybeReactive<number | string | undefined>;
  strokeWidth?: MaybeReactive<number | string | undefined>;
  color?: MaybeReactive<string | undefined>;
  class?: MaybeReactive<string | undefined>;
  className?: MaybeReactive<string | undefined>;
  style?: MaybeReactive<
    string | Record<string, string | number | null | undefined> | undefined
  >;
  "aria-label"?: MaybeReactive<string | undefined>;
  "aria-hidden"?: MaybeReactive<boolean | "true" | "false" | undefined>;
}

function isReactive(value: unknown): boolean {
  return isSignal(value) || typeof value === "function";
}

function withDefault<T>(
  value: MaybeReactive<T | undefined>,
  fallback: T,
): MaybeReactive<T> {
  if (value === undefined) return fallback;
  if (isSignal(value) || typeof value === "function") {
    return () => read(value) ?? fallback;
  }
  return value;
}

function renderIconChildren(node: IconNode): JSX.Element[] {
  return node.map(([tag, attrs]) => jsx(tag, { ...attrs }));
}

export function Icon(props: IconProps, _ctx: Context): JSX.Element {
  const size = withDefault(props.size, 24);
  const strokeWidth = withDefault(props.strokeWidth, 2);
  const color = withDefault(props.color, "currentColor");
  const ariaHidden =
    props["aria-hidden"] !== undefined
      ? props["aria-hidden"]
      : props["aria-label"] !== undefined
        ? isReactive(props["aria-label"])
          ? () => (read(props["aria-label"]) ? undefined : "true")
          : undefined
        : "true";

  const children = isReactive(props.icon)
    ? () => renderIconChildren(read(props.icon))
    : renderIconChildren(props.icon as IconNode);

  return jsx("svg", {
    xmlns: "http://www.w3.org/2000/svg",
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: color,
    "stroke-width": strokeWidth,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    class: props.class ?? props.className,
    style: props.style,
    "aria-label": props["aria-label"],
    "aria-hidden": ariaHidden,
    children,
  });
}
