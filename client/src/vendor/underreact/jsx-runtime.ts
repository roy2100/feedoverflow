import {
  ELEMENT_SYMBOL,
  FRAGMENT_SYMBOL,
  type Component,
  type JSXElement,
} from "./dom";

export const Fragment: typeof FRAGMENT_SYMBOL = FRAGMENT_SYMBOL;

export function jsx(
  type: string | typeof FRAGMENT_SYMBOL | Component<any>,
  props: Record<string, unknown> | null,
  key?: unknown,
): JSXElement {
  const normalizedProps = props ? { ...props } : {};
  if (key !== undefined) {
    normalizedProps.key = key;
  }
  return {
    $$typeof: ELEMENT_SYMBOL,
    type,
    props: normalizedProps,
  };
}

export const jsxs = jsx;

export function createElement(
  type: string | typeof FRAGMENT_SYMBOL | Component<any>,
  props: Record<string, unknown> | null,
  ...children: unknown[]
): JSXElement {
  const normalizedProps: Record<string, unknown> = {};
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (k === "__self" || k === "__source") {
        continue;
      }
      normalizedProps[k] = v;
    }
  }
  if (children.length === 1) {
    normalizedProps.children = children[0];
  } else if (children.length > 1) {
    normalizedProps.children = children;
  }
  return {
    $$typeof: ELEMENT_SYMBOL,
    type,
    props: normalizedProps,
  };
}

export * from "./jsx-types";
