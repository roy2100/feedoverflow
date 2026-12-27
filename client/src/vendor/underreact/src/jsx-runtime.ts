import { type Context } from "./context";
import {
  ELEMENT_SYMBOL,
  FRAGMENT_SYMBOL,
  type ChildValue,
  type Component,
  type JSXElement,
} from "./dom";
import { type ReadonlySignal } from "./signal";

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

type Reactive<T> = T | ReadonlySignal<T> | (() => T);
type StyleValue = string | Partial<CSSStyleDeclaration> | Record<string, string | number | null | undefined>;
export type EventHandler<T extends Element, E extends Event> = (
  event: E & { currentTarget: T },
) => void;

export interface DOMAttributes<T extends Element = Element> {
  children?: ChildValue;
  ref?: (el: T) => void;
  class?: Reactive<string | false | null | undefined>;
  className?: Reactive<string | false | null | undefined>;
  style?: Reactive<StyleValue | false | null | undefined>;
  id?: Reactive<string | undefined>;
  lang?: Reactive<string | undefined>;
  dateTime?: Reactive<string | undefined>;
  title?: Reactive<string | undefined>;
  role?: Reactive<string | undefined>;
  tabIndex?: Reactive<number | string | undefined>;
  tabindex?: Reactive<number | string | undefined>;
  hidden?: Reactive<boolean | undefined>;
  draggable?: Reactive<boolean | "true" | "false" | undefined>;
  innerHTML?: Reactive<string | undefined>;
  // Common DOM events
  onClick?: EventHandler<T, MouseEvent>;
  onDblClick?: EventHandler<T, MouseEvent>;
  onContextMenu?: EventHandler<T, MouseEvent>;
  onMouseDown?: EventHandler<T, MouseEvent>;
  onMouseUp?: EventHandler<T, MouseEvent>;
  onMouseMove?: EventHandler<T, MouseEvent>;
  onMouseOver?: EventHandler<T, MouseEvent>;
  onMouseOut?: EventHandler<T, MouseEvent>;
  onMouseEnter?: EventHandler<T, MouseEvent>;
  onMouseLeave?: EventHandler<T, MouseEvent>;
  onWheel?: EventHandler<T, WheelEvent>;
  onPointerDown?: EventHandler<T, PointerEvent>;
  onPointerMove?: EventHandler<T, PointerEvent>;
  onPointerUp?: EventHandler<T, PointerEvent>;
  onPointerCancel?: EventHandler<T, PointerEvent>;
  onPointerEnter?: EventHandler<T, PointerEvent>;
  onPointerLeave?: EventHandler<T, PointerEvent>;
  onTouchStart?: EventHandler<T, TouchEvent>;
  onTouchMove?: EventHandler<T, TouchEvent>;
  onTouchEnd?: EventHandler<T, TouchEvent>;
  onTouchCancel?: EventHandler<T, TouchEvent>;
  onInput?: EventHandler<T, Event>;
  onChange?: EventHandler<T, Event>;
  onSubmit?: EventHandler<T, SubmitEvent>;
  onFocus?: EventHandler<T, FocusEvent>;
  onBlur?: EventHandler<T, FocusEvent>;
  onKeyDown?: EventHandler<T, KeyboardEvent>;
  onKeyUp?: EventHandler<T, KeyboardEvent>;
  onKeyPress?: EventHandler<T, KeyboardEvent>;
  onCompositionStart?: EventHandler<T, CompositionEvent>;
  onCompositionEnd?: EventHandler<T, CompositionEvent>;
  onCopy?: EventHandler<T, ClipboardEvent>;
  onCut?: EventHandler<T, ClipboardEvent>;
  onPaste?: EventHandler<T, ClipboardEvent>;
  onDrag?: EventHandler<T, DragEvent>;
  onDragStart?: EventHandler<T, DragEvent>;
  onDragEnd?: EventHandler<T, DragEvent>;
  onDragEnter?: EventHandler<T, DragEvent>;
  onDragLeave?: EventHandler<T, DragEvent>;
  onDragOver?: EventHandler<T, DragEvent>;
  onDrop?: EventHandler<T, DragEvent>;
  onScroll?: EventHandler<T, Event>;
  onAnimationEnd?: EventHandler<T, AnimationEvent>;
  onTransitionEnd?: EventHandler<T, TransitionEvent>;
  // Data / ARIA / SVG / custom attributes
  [attr: `data-${string}`]: Reactive<string | number | boolean | undefined>;
  [attr: `aria-${string}`]: Reactive<string | number | boolean | undefined>;
}

export interface HTMLInputAttributes extends DOMAttributes<HTMLInputElement> {
  type?: Reactive<string | undefined>;
  value?: Reactive<string | number | undefined>;
  checked?: Reactive<boolean | undefined>;
  placeholder?: Reactive<string | undefined>;
  disabled?: Reactive<boolean | undefined>;
  readonly?: Reactive<boolean | undefined>;
  readOnly?: Reactive<boolean | undefined>;
  required?: Reactive<boolean | undefined>;
  name?: Reactive<string | undefined>;
  min?: Reactive<string | number | undefined>;
  max?: Reactive<string | number | undefined>;
  step?: Reactive<string | number | undefined>;
  autocomplete?: Reactive<string | undefined>;
  autocapitalize?: Reactive<string | undefined>;
  enterKeyHint?: Reactive<string | undefined>;
  autocorrect?: Reactive<string | undefined>;
  spellcheck?: Reactive<boolean | "true" | "false" | undefined>;
  autofocus?: Reactive<boolean | undefined>;
  autoFocus?: Reactive<boolean | undefined>;
  accept?: Reactive<string | undefined>;
}

export interface HTMLTextAreaAttributes extends DOMAttributes<HTMLTextAreaElement> {
  value?: Reactive<string | undefined>;
  placeholder?: Reactive<string | undefined>;
  disabled?: Reactive<boolean | undefined>;
  readonly?: Reactive<boolean | undefined>;
  readOnly?: Reactive<boolean | undefined>;
  required?: Reactive<boolean | undefined>;
  rows?: Reactive<number | string | undefined>;
  cols?: Reactive<number | string | undefined>;
  name?: Reactive<string | undefined>;
}

export interface HTMLButtonAttributes extends DOMAttributes<HTMLButtonElement> {
  type?: Reactive<"button" | "submit" | "reset" | undefined>;
  disabled?: Reactive<boolean | undefined>;
  name?: Reactive<string | undefined>;
  value?: Reactive<string | undefined>;
}

export interface HTMLAnchorAttributes extends DOMAttributes<HTMLAnchorElement> {
  href?: Reactive<string | undefined>;
  target?: Reactive<string | undefined>;
  rel?: Reactive<string | undefined>;
  download?: Reactive<string | boolean | undefined>;
}

export interface HTMLSelectAttributes extends DOMAttributes<HTMLSelectElement> {
  value?: Reactive<string | undefined>;
  disabled?: Reactive<boolean | undefined>;
  multiple?: Reactive<boolean | undefined>;
  name?: Reactive<string | undefined>;
}

export interface HTMLOptionAttributes extends DOMAttributes<HTMLOptionElement> {
  value?: Reactive<string | undefined>;
  selected?: Reactive<boolean | undefined>;
  disabled?: Reactive<boolean | undefined>;
}

export interface HTMLFormAttributes extends DOMAttributes<HTMLFormElement> {
  action?: Reactive<string | undefined>;
  method?: Reactive<string | undefined>;
  novalidate?: Reactive<boolean | undefined>;
  noValidate?: Reactive<boolean | undefined>;
}

export interface HTMLLabelAttributes extends DOMAttributes<HTMLLabelElement> {
  for?: Reactive<string | undefined>;
  htmlFor?: Reactive<string | undefined>;
}

export interface HTMLImageAttributes extends DOMAttributes<HTMLImageElement> {
  src?: Reactive<string | undefined>;
  alt?: Reactive<string | undefined>;
  width?: Reactive<number | string | undefined>;
  height?: Reactive<number | string | undefined>;
  loading?: Reactive<"eager" | "lazy" | undefined>;
  onLoad?: EventHandler<HTMLImageElement, Event>;
  onError?: EventHandler<HTMLImageElement, Event>;
}

export interface HTMLTableCellAttributes extends DOMAttributes<HTMLTableCellElement> {
  colspan?: Reactive<number | string | undefined>;
  rowspan?: Reactive<number | string | undefined>;
}

export interface SVGAttributes<T extends SVGElement = SVGElement> extends DOMAttributes<T> {
  xmlns?: string;
  viewBox?: Reactive<string | undefined>;
  width?: Reactive<number | string | undefined>;
  height?: Reactive<number | string | undefined>;
  fill?: Reactive<string | undefined>;
  stroke?: Reactive<string | undefined>;
  "stroke-width"?: Reactive<number | string | undefined>;
  "stroke-linecap"?: Reactive<string | undefined>;
  "stroke-linejoin"?: Reactive<string | undefined>;
  "stroke-opacity"?: Reactive<number | string | undefined>;
  "stroke-dasharray"?: Reactive<string | undefined>;
  "text-anchor"?: Reactive<string | undefined>;
  "font-size"?: Reactive<number | string | undefined>;
  "pointer-events"?: Reactive<string | undefined>;
  "stop-color"?: Reactive<string | undefined>;
  "stop-opacity"?: Reactive<number | string | undefined>;
  offset?: Reactive<number | string | undefined>;
  d?: Reactive<string | undefined>;
  cx?: Reactive<number | string | undefined>;
  cy?: Reactive<number | string | undefined>;
  r?: Reactive<number | string | undefined>;
  x?: Reactive<number | string | undefined>;
  y?: Reactive<number | string | undefined>;
  x1?: Reactive<number | string | undefined>;
  y1?: Reactive<number | string | undefined>;
  x2?: Reactive<number | string | undefined>;
  y2?: Reactive<number | string | undefined>;
  rx?: Reactive<number | string | undefined>;
  ry?: Reactive<number | string | undefined>;
  points?: Reactive<string | undefined>;
  transform?: Reactive<string | undefined>;
  opacity?: Reactive<number | string | undefined>;
  gradientUnits?: Reactive<string | undefined>;
}

export namespace JSX {
  export type Element = JSXElement | Node | DocumentFragment | null | undefined;

  export type ElementType =
    | keyof IntrinsicElements
    | ((props: any, ctx: Context) => ChildValue);

  export interface ElementChildrenAttribute {
    children: {};
  }

  export interface IntrinsicAttributes {}

  export interface IntrinsicElements {
    // Common HTML elements
    div: DOMAttributes<HTMLDivElement>;
    span: DOMAttributes<HTMLSpanElement>;
    p: DOMAttributes<HTMLParagraphElement>;
    h1: DOMAttributes<HTMLHeadingElement>;
    h2: DOMAttributes<HTMLHeadingElement>;
    h3: DOMAttributes<HTMLHeadingElement>;
    h4: DOMAttributes<HTMLHeadingElement>;
    h5: DOMAttributes<HTMLHeadingElement>;
    h6: DOMAttributes<HTMLHeadingElement>;
    header: DOMAttributes<HTMLElement>;
    footer: DOMAttributes<HTMLElement>;
    main: DOMAttributes<HTMLElement>;
    aside: DOMAttributes<HTMLElement>;
    nav: DOMAttributes<HTMLElement>;
    section: DOMAttributes<HTMLElement>;
    article: DOMAttributes<HTMLElement>;
    ul: DOMAttributes<HTMLUListElement>;
    ol: DOMAttributes<HTMLOListElement>;
    li: DOMAttributes<HTMLLIElement>;
    table: DOMAttributes<HTMLTableElement>;
    thead: DOMAttributes<HTMLTableSectionElement>;
    tbody: DOMAttributes<HTMLTableSectionElement>;
    tr: DOMAttributes<HTMLTableRowElement>;
    th: HTMLTableCellAttributes;
    td: HTMLTableCellAttributes;
    a: HTMLAnchorAttributes;
    button: HTMLButtonAttributes;
    input: HTMLInputAttributes;
    textarea: HTMLTextAreaAttributes;
    select: HTMLSelectAttributes;
    option: HTMLOptionAttributes;
    form: HTMLFormAttributes;
    label: HTMLLabelAttributes;
    img: HTMLImageAttributes;
    pre: DOMAttributes<HTMLPreElement>;
    code: DOMAttributes<HTMLElement>;
    strong: DOMAttributes<HTMLElement>;
    em: DOMAttributes<HTMLElement>;
    small: DOMAttributes<HTMLElement>;
    hr: DOMAttributes<HTMLHRElement>;
    br: DOMAttributes<HTMLBRElement>;
    dialog: DOMAttributes<HTMLDialogElement> & { open?: Reactive<boolean | undefined> };
    // SVG elements
    svg: SVGAttributes<SVGSVGElement>;
    g: SVGAttributes<SVGGElement>;
    path: SVGAttributes<SVGPathElement>;
    circle: SVGAttributes<SVGCircleElement>;
    ellipse: SVGAttributes<SVGEllipseElement>;
    rect: SVGAttributes<SVGRectElement>;
    line: SVGAttributes<SVGLineElement>;
    polyline: SVGAttributes<SVGPolylineElement>;
    polygon: SVGAttributes<SVGPolygonElement>;
    text: SVGAttributes<SVGTextElement>;
    defs: SVGAttributes<SVGDefsElement>;
    linearGradient: SVGAttributes<SVGLinearGradientElement>;
    stop: SVGAttributes<SVGStopElement>;
    use: SVGAttributes<SVGUseElement>;
    // Fallback for less common HTML/SVG tags
    [tagName: string]: DOMAttributes<any>;
  }
}
