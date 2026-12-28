import {
  createRootContext,
  dispatchContextError,
  flushChildMounts,
  isContextDisposed,
  flushContextMounts,
  type Context,
} from "./context";
import { effect, isSignal, untrack, type ReadonlySignal } from "./signal";

export const SVG_NS = "http://www.w3.org/2000/svg";
export const ELEMENT_SYMBOL = Symbol.for("underreact.element");
export const FRAGMENT_SYMBOL = Symbol.for("underreact.fragment");

let currentIsSvg = false;
const selectValueGetters = new WeakMap<HTMLSelectElement, () => unknown>();

/** @internal Returns whether the runtime is currently materializing inside an SVG subtree. */
export function isInSvgContext(): boolean {
  return currentIsSvg;
}

/** @internal Returns whether children appended to `parent` should use the SVG namespace. */
export function isSvgParent(parent: Node | null, fallback: boolean): boolean {
  if (parent?.nodeType === Node.ELEMENT_NODE) {
    const element = parent as Element;
    return element.namespaceURI === SVG_NS && element.localName !== "foreignObject";
  }
  return fallback;
}

/** @internal Re-syncs a controlled `<select value={...}>` after dynamic child updates. */
export function syncControlledSelect(parent: Node | null): void {
  if (parent instanceof HTMLOptionElement) parent = parent.parentNode;
  if (parent instanceof HTMLOptGroupElement) parent = parent.parentNode;
  if (parent instanceof HTMLSelectElement) {
    const getter = selectValueGetters.get(parent);
    if (getter !== undefined) {
      applyProp(parent, "value", getter(), false);
    }
  }
}

export type Component<P = Record<string, never>> = (
  props: P,
  ctx: Context,
) => ChildValue;

export interface JSXElement {
  readonly $$typeof: typeof ELEMENT_SYMBOL;
  readonly type: string | typeof FRAGMENT_SYMBOL | Component<any>;
  readonly props: Record<string, unknown>;
}

export type ChildValue =
  | JSXElement
  | Node
  | DocumentFragment
  | string
  | number
  | boolean
  | null
  | undefined
  | ReadonlySignal<unknown>
  | (() => ChildValue)
  | ChildValue[];

export function isJSXElement(value: unknown): value is JSXElement {
  return (
    value !== null &&
    typeof value === "object" &&
    (value as { $$typeof?: unknown }).$$typeof === ELEMENT_SYMBOL
  );
}

const BOOLEAN_ATTRS = new Set([
  "disabled",
  "checked",
  "readonly",
  "readOnly",
  "hidden",
  "inert",
  "selected",
  "multiple",
  "open",
  "required",
  "autofocus",
  "autoFocus",
  "novalidate",
  "noValidate",
  "formnovalidate",
  "formNoValidate",
  "autoplay",
  "autoPlay",
  "controls",
  "loop",
  "muted",
  "playsinline",
  "playsInline",
  "allowfullscreen",
  "allowFullScreen",
  "default",
  "reversed",
  "async",
  "defer",
  "nomodule",
  "noModule",
  "ismap",
  "isMap",
  "itemscope",
  "itemScope",
]);

const ENUMERATED_BOOL_ATTRS = new Set([
  "draggable",
  "spellcheck",
  "spellCheck",
  "contenteditable",
  "contentEditable",
  "writingsuggestions",
  "writingSuggestions",
]);

interface StyleState {
  prevKeys: Set<string>;
  wasString: boolean;
}

function clearStyleProp(htmlEl: HTMLElement, prop: string): void {
  if (prop.startsWith("--")) {
    htmlEl.style.removeProperty(prop);
  } else {
    (htmlEl.style as unknown as Record<string, string>)[prop] = "";
  }
}

function applyStyle(el: Element, value: unknown, styleState?: StyleState): void {
  const htmlEl = el as HTMLElement;
  if (value == null || value === false) {
    if (styleState) {
      styleState.prevKeys.clear();
      styleState.wasString = false;
    }
    el.removeAttribute("style");
    return;
  }
  if (typeof value === "string") {
    if (styleState) {
      styleState.prevKeys.clear();
      styleState.wasString = true;
    }
    el.setAttribute("style", value);
    return;
  }
  if (typeof value === "object") {
    if (styleState?.wasString) {
      el.removeAttribute("style");
      styleState.wasString = false;
    }
    const styleObj = value as Record<string, string | number | null | undefined>;
    const entries = Object.entries(styleObj);
    const nextKeys = new Set<string>();
    for (let i = 0; i < entries.length; i += 1) {
      const [prop, val] = entries[i];
      if (val != null) {
        nextKeys.add(prop);
      }
    }
    // Clear removed keys BEFORE applying new keys so shorthand -> longhand
    // transitions (e.g. margin -> marginTop) do not wipe the new longhand.
    if (styleState) {
      for (const oldProp of styleState.prevKeys) {
        if (!nextKeys.has(oldProp)) {
          clearStyleProp(htmlEl, oldProp);
        }
      }
    }
    for (let i = 0; i < entries.length; i += 1) {
      const [prop, val] = entries[i];
      if (val == null) {
        clearStyleProp(htmlEl, prop);
      } else if (prop.startsWith("--")) {
        htmlEl.style.setProperty(prop, String(val));
      } else {
        (htmlEl.style as unknown as Record<string, string>)[prop] = String(val);
      }
    }
    if (styleState) {
      styleState.prevKeys.clear();
      for (const k of nextKeys) {
        styleState.prevKeys.add(k);
      }
    }
  }
}

function applyProp(
  el: Element,
  key: string,
  value: unknown,
  isSvg: boolean,
  styleState?: StyleState,
): void {
  if (key === "class" || key === "className") {
    const classStr = value == null || value === false ? "" : String(value);
    if (isSvg) {
      if (classStr) {
        el.setAttribute("class", classStr);
      } else {
        el.removeAttribute("class");
      }
    } else {
      (el as HTMLElement).className = classStr;
    }
    return;
  }

  if (key === "style") {
    applyStyle(el, value, styleState);
    return;
  }

  if (key === "innerHTML") {
    const html = value == null ? "" : String(value);
    if (el.innerHTML !== html) {
      el.innerHTML = html;
    }
    return;
  }

  // Cursor-safe controlled input / textarea / select value binding
  if (
    !isSvg &&
    key === "value" &&
    (el instanceof HTMLInputElement ||
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement)
  ) {
    const nextVal = value == null ? "" : String(value);
    if (el.value !== nextVal) {
      el.value = nextVal;
    }
    return;
  }

  if (!isSvg && key === "checked" && el instanceof HTMLInputElement) {
    const nextChecked = Boolean(value);
    if (el.checked !== nextChecked) {
      el.checked = nextChecked;
    }
    return;
  }

  if (key === "value" && el instanceof HTMLOptionElement) {
    if (value == null) el.removeAttribute("value");
    else el.value = String(value);
    // Reused rows update their option values after For commits its order.
    syncControlledSelect(el.parentNode);
    return;
  }

  if (BOOLEAN_ATTRS.has(key)) {
    const attrName = key.toLowerCase();
    if (attrName === "hidden" && typeof value === "string") {
      el.setAttribute("hidden", value);
      return;
    }
    const truthy = Boolean(value);
    if (truthy) {
      el.setAttribute(attrName, "");
    } else {
      el.removeAttribute(attrName);
    }
    if (!isSvg && key in el) {
      (el as unknown as Record<string, unknown>)[key] = truthy;
    }
    return;
  }

  const attrName = !isSvg && key === "htmlFor" ? "for" : key;

  if (
    typeof value === "boolean" &&
    (attrName.startsWith("aria-") || ENUMERATED_BOOL_ATTRS.has(key))
  ) {
    el.setAttribute(attrName.toLowerCase(), value ? "true" : "false");
    return;
  }

  if (value == null || value === false) {
    el.removeAttribute(attrName);
    return;
  }

  if (value === true) {
    el.setAttribute(attrName, "");
    return;
  }

  el.setAttribute(attrName, String(value));
}

function bindProps(
  el: Element,
  props: Record<string, unknown>,
  ctx: Context,
  isSvg: boolean,
): ((node: Element) => void) | null {
  let refCallback: ((node: Element) => void) | null = null;
  let onError: ((err: unknown) => boolean) | null = null;
  const getOnError = () => {
    if (onError === null) {
      onError = (err: unknown) => dispatchContextError(ctx, err);
    }
    return onError;
  };

  const entries = Object.entries(props);
  // Native range inputs clamp on assignment using the current type/min/max/step.
  if (el instanceof HTMLInputElement && "value" in props) {
    const index = entries.findIndex(([key]) => key === "value");
    if (index >= 0) entries.push(...entries.splice(index, 1));
  }
  let lastClassIdx = -1;
  for (let i = 0; i < entries.length; i += 1) {
    const k = entries[i][0];
    if (k === "class" || k === "className") {
      lastClassIdx = i;
    }
  }

  for (let i = 0; i < entries.length; i += 1) {
    const [key, rawValue] = entries[i];
    if (key === "children" || key === "key" || key === "__self" || key === "__source") {
      continue;
    }
    if ((key === "class" || key === "className") && i !== lastClassIdx) {
      continue;
    }
    if (key === "ref") {
      if (typeof rawValue === "function") {
        refCallback = rawValue as (node: Element) => void;
      }
      continue;
    }
    const isEventProp =
      key.length > 2 &&
      key.startsWith("on") &&
      key.charCodeAt(2) >= 65 &&
      key.charCodeAt(2) <= 90;
    if (isEventProp) {
      const eventName = key.slice(2).toLowerCase();
      if (typeof rawValue === "function") {
        const listener = rawValue as EventListener;
        el.addEventListener(eventName, listener);
        ctx.defer(() => {
          el.removeEventListener(eventName, listener);
        });
      } else if (isSignal(rawValue)) {
        let activeListener: EventListener | null = null;
        const dispose = effect(() => {
          const next = rawValue.get();
          if (activeListener !== null) {
            el.removeEventListener(eventName, activeListener);
            activeListener = null;
          }
          if (typeof next === "function") {
            activeListener = next as EventListener;
            el.addEventListener(eventName, activeListener);
          }
        }, getOnError());
        ctx.defer(() => {
          dispose();
          if (activeListener !== null) {
            el.removeEventListener(eventName, activeListener);
            activeListener = null;
          }
        });
      }
      continue;
    }

    if (isSignal(rawValue)) {
      const styleState: StyleState | undefined =
        key === "style" ? { prevKeys: new Set(), wasString: false } : undefined;
      const dispose = effect(() => {
        applyProp(el, key, rawValue.get(), isSvg, styleState);
      }, getOnError());
      ctx.defer(dispose);
      continue;
    }

    if (typeof rawValue === "function") {
      const getter = rawValue as () => unknown;
      const styleState: StyleState | undefined =
        key === "style" ? { prevKeys: new Set(), wasString: false } : undefined;
      const dispose = effect(() => {
        applyProp(el, key, getter(), isSvg, styleState);
      }, getOnError());
      ctx.defer(dispose);
      continue;
    }

    applyProp(el, key, rawValue, isSvg);
  }

  return refCallback;
}

export function removeNodes(nodes: Node[]): void {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i];
    if (node.parentNode !== null) {
      node.parentNode.removeChild(node);
    }
  }
}

export function insertNodesBefore(
  parent: Node,
  nodes: Node[],
  anchor: Node | null,
): void {
  for (let i = 0; i < nodes.length; i += 1) {
    parent.insertBefore(nodes[i], anchor);
  }
}

// An iframe has its own Node constructor. Use the native brand check for
// cross-realm values, including nodes from documents without a defaultView.
function isForeignNode(value: unknown): value is Node {
  if (typeof value !== "object" || value === null || !("nodeType" in value)) return false;
  try {
    return Node.prototype.isSameNode.call(value, value as Node);
  } catch {
    return false;
  }
}

function appendChildInto(
  parent: Node,
  child: ChildValue,
  ctx: Context,
  isSvg: boolean,
): void {
  if (child == null || typeof child === "boolean") {
    return;
  }
  if (Array.isArray(child)) {
    for (let i = 0; i < child.length; i += 1) {
      appendChildInto(parent, child[i], ctx, isSvg);
    }
    return;
  }
  if (isJSXElement(child) && child.type === FRAGMENT_SYMBOL) {
    appendChildInto(parent, child.props.children as ChildValue, ctx, isSvg);
    return;
  }
  const nodes = materializeChild(child, ctx, isSvg);
  for (let i = 0; i < nodes.length; i += 1) {
    parent.appendChild(nodes[i]);
  }
}

/**
 * Materializes any JSX child into an array of concrete DOM nodes,
 * binding all reactive updates and child component lifecycles to `ctx`.
 */
export function materializeChild(
  child: ChildValue,
  ctx: Context,
  isSvg: boolean,
): Node[] {
  const prevIsSvg = currentIsSvg;
  currentIsSvg = isSvg;
  try {
    if (child == null || typeof child === "boolean") {
      return [];
    }

    if (typeof child === "string" || typeof child === "number") {
      return [document.createTextNode(String(child))];
    }

    if (Array.isArray(child)) {
      const frag = document.createDocumentFragment();
      appendChildInto(frag, child, ctx, isSvg);
      return Array.from(frag.childNodes);
    }

    if (isSignal(child)) {
      return materializeReactive(() => child.get() as ChildValue, ctx, isSvg);
    }

    if (typeof child === "function") {
      return materializeReactive(child as () => ChildValue, ctx, isSvg);
    }

    if (isJSXElement(child)) {
      return materializeElement(child, ctx, isSvg);
    }

    if (child instanceof Node || isForeignNode(child)) {
      return child.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? Array.from(child.childNodes) : [child];
    }

    return [document.createTextNode(String(child))];
  } finally {
    currentIsSvg = prevIsSvg;
  }
}

function materializeElement(
  element: JSXElement,
  ctx: Context,
  isSvg: boolean,
): Node[] {
  const { type, props } = element;

  if (type === FRAGMENT_SYMBOL) {
    const frag = document.createDocumentFragment();
    appendChildInto(frag, props.children as ChildValue, ctx, isSvg);
    return Array.from(frag.childNodes);
  }

  if (typeof type === "function") {
    const childCtx = ctx.derive();
    try {
      const rendered = untrack(() => type(props, childCtx));
      return materializeChild(rendered, childCtx, isSvg);
    } catch (err) {
      childCtx.dispose();
      throw err;
    }
  }

  if (props.innerHTML !== undefined && props.children !== undefined) {
    throw new Error(
      "underreact: cannot set both innerHTML and children on the same element",
    );
  }

  const nextIsSvg = isSvg || type === "svg";
  const el = nextIsSvg
    ? document.createElementNS(SVG_NS, type)
    : document.createElement(type);

  const refCallback = bindProps(el, props, ctx, nextIsSvg);

  if (props.children !== undefined) {
    const childIsSvg = type === "foreignObject" ? false : nextIsSvg;
    // Append each child immediately so subsequent sibling refs that mutate
    // signals see live anchor parentNodes on earlier reactive siblings.
    appendChildInto(el, props.children as ChildValue, ctx, childIsSvg);
  }

  // Re-sync <select value> after its <option> children have been appended,
  // and remember how to re-sync when dynamic <option> children update later.
  if (!nextIsSvg && el instanceof HTMLSelectElement && "value" in props) {
    const rawVal = props.value;
    const getVal = isSignal(rawVal)
      ? () => rawVal.peek()
      : typeof rawVal === "function"
        ? () => untrack(rawVal as () => unknown)
        : () => rawVal;
    selectValueGetters.set(el, getVal);
    applyProp(el, "value", getVal(), false);
  }

  if (refCallback !== null) {
    untrack(() => refCallback(el));
  }

  return [el];
}

function materializeReactive(
  getter: () => ChildValue,
  ctx: Context,
  isSvg: boolean,
): Node[] {
  const anchor = document.createComment("");
  let currentNodes: Node[] = [];
  let currentBranchCtx: Context | null = null;
  let initialized = false;

  const disposeBranch = (): void => {
    if (currentBranchCtx !== null) {
      currentBranchCtx.dispose();
      currentBranchCtx = null;
    }
  };

  const onError = (err: unknown) => {
    if (!initialized) {
      return false;
    }
    return dispatchContextError(ctx, err);
  };

  const disposeEffect = effect(() => {
    if (isContextDisposed(ctx)) return;
    const value = getter();

    // Fast path: in-place text update when previous and next values are primitive text.
    if (
      currentBranchCtx === null &&
      currentNodes.length === 1 &&
      currentNodes[0].nodeType === Node.TEXT_NODE &&
      (typeof value === "string" || typeof value === "number")
    ) {
      const nextText = String(value);
      if ((currentNodes[0] as Text).data !== nextText) {
        (currentNodes[0] as Text).data = nextText;
        if (anchor.parentNode instanceof HTMLOptionElement) {
          syncControlledSelect(anchor.parentNode);
        }
      }
      return;
    }

    // Dispose old branch BEFORE mounting new branch.
    untrack(() => {
      disposeBranch();
      removeNodes(currentNodes);
    });
    currentNodes = [];

    if (value == null || typeof value === "boolean") {
      // Nothing to render.
    } else if (typeof value === "string" || typeof value === "number") {
      currentNodes = [document.createTextNode(String(value))];
    } else {
      const branchCtx = ctx.derive();
      try {
        currentNodes = untrack(() => materializeChild(value, branchCtx, isSvg));
        currentBranchCtx = branchCtx;
      } catch (err) {
        untrack(() => branchCtx.dispose());
        throw err;
      }
    }

    if (initialized && anchor.parentNode !== null) {
      if (currentNodes.length > 0) {
        insertNodesBefore(anchor.parentNode, currentNodes, anchor);
      }
      syncControlledSelect(anchor.parentNode);
      if (currentBranchCtx !== null) {
        untrack(() => flushChildMounts(currentBranchCtx!));
      }
    }
  }, onError);

  initialized = true;

  ctx.defer(() => {
    disposeEffect();
    disposeBranch();
    removeNodes(currentNodes);
    currentNodes = [];
    if (anchor.parentNode !== null) {
      anchor.parentNode.removeChild(anchor);
    }
  });

  return [...currentNodes, anchor];
}

export function mount(
  container: Element,
  root: Component<Record<string, never>> | Exclude<ChildValue, () => ChildValue>,
  parentCtx?: Context,
): () => void {
  const rootCtx = parentCtx ? parentCtx.derive() : createRootContext();
  if (isContextDisposed(rootCtx)) return () => {};
  const isSvg = isSvgParent(container, false);
  let nodes: Node[] = [];
  // Register before materialization so LIFO teardown runs all defers before detaching DOM.
  rootCtx.defer(() => removeNodes(nodes));

  try {
    if (typeof root === "function") {
      const appCtx = rootCtx.derive();
      const rendered = untrack(() =>
        (root as Component<Record<string, never>>)({}, appCtx),
      );
      nodes = materializeChild(rendered, appCtx, isSvg);
    } else {
      nodes = materializeChild(root as ChildValue, rootCtx, isSvg);
    }

    for (let i = 0; i < nodes.length && !isContextDisposed(rootCtx); i += 1) {
      container.appendChild(nodes[i]);
    }
    flushContextMounts(rootCtx);
  } catch (err) {
    rootCtx.dispose();
    throw err;
  }

  return () => rootCtx.dispose();
}
