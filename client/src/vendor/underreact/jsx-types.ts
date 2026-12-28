import { type Context } from "./context";
import { type ChildValue, type JSXElement } from "./dom";
import { type ReadonlySignal } from "./signal";

export type Reactive<T> = T | ReadonlySignal<T> | (() => T);
export type Booleanish = boolean | "true" | "false";
export type StyleValue =
  | string
  | Partial<CSSStyleDeclaration>
  | Record<string, string | number | null | undefined>;

export type EventHandler<T extends Element, E extends Event> = (
  event: E & { currentTarget: T },
) => void;

export type CrossOrigin = "anonymous" | "use-credentials" | "" | undefined;

export type ReferrerPolicy =
  | ""
  | "no-referrer"
  | "no-referrer-when-downgrade"
  | "origin"
  | "origin-when-cross-origin"
  | "same-origin"
  | "strict-origin"
  | "strict-origin-when-cross-origin"
  | "unsafe-url"
  | (string & {});

export type HTMLInputTypeAttribute =
  | "button"
  | "checkbox"
  | "color"
  | "date"
  | "datetime-local"
  | "email"
  | "file"
  | "hidden"
  | "image"
  | "month"
  | "number"
  | "password"
  | "radio"
  | "range"
  | "reset"
  | "search"
  | "submit"
  | "tel"
  | "text"
  | "time"
  | "url"
  | "week"
  | (string & {});

export type AriaRole =
  | "alert"
  | "alertdialog"
  | "application"
  | "article"
  | "banner"
  | "button"
  | "cell"
  | "checkbox"
  | "columnheader"
  | "combobox"
  | "complementary"
  | "contentinfo"
  | "definition"
  | "dialog"
  | "directory"
  | "document"
  | "feed"
  | "figure"
  | "form"
  | "grid"
  | "gridcell"
  | "group"
  | "heading"
  | "img"
  | "link"
  | "list"
  | "listbox"
  | "listitem"
  | "log"
  | "main"
  | "marquee"
  | "math"
  | "menu"
  | "menubar"
  | "menuitem"
  | "menuitemcheckbox"
  | "menuitemradio"
  | "navigation"
  | "none"
  | "note"
  | "option"
  | "presentation"
  | "progressbar"
  | "radio"
  | "radiogroup"
  | "region"
  | "row"
  | "rowgroup"
  | "rowheader"
  | "scrollbar"
  | "search"
  | "searchbox"
  | "separator"
  | "slider"
  | "spinbutton"
  | "status"
  | "switch"
  | "tab"
  | "table"
  | "tablist"
  | "tabpanel"
  | "term"
  | "textbox"
  | "timer"
  | "toolbar"
  | "tooltip"
  | "tree"
  | "treegrid"
  | "treeitem"
  | (string & {});

/**
 * Native DOM event handlers supported by underreact's `on*` prop binding
 * (`el.addEventListener(key.slice(2).toLowerCase(), listener)`).
 *
 * Intentionally excludes React-only synthetic names (`onDoubleClick`,
 * `on*Capture`) that do not map to real DOM event types.
 */
export interface DOMEventHandlers<T extends Element = Element> {
  // Clipboard
  onCopy?: EventHandler<T, ClipboardEvent>;
  onCut?: EventHandler<T, ClipboardEvent>;
  onPaste?: EventHandler<T, ClipboardEvent>;

  // Composition (IME)
  onCompositionStart?: EventHandler<T, CompositionEvent>;
  onCompositionUpdate?: EventHandler<T, CompositionEvent>;
  onCompositionEnd?: EventHandler<T, CompositionEvent>;

  // Focus
  onFocus?: EventHandler<T, FocusEvent>;
  onBlur?: EventHandler<T, FocusEvent>;
  onFocusIn?: EventHandler<T, FocusEvent>;
  onFocusOut?: EventHandler<T, FocusEvent>;

  // Form / Input
  onBeforeInput?: EventHandler<T, InputEvent>;
  onInput?: EventHandler<T, Event>;
  onChange?: EventHandler<T, Event>;
  onSubmit?: EventHandler<T, SubmitEvent>;
  onReset?: EventHandler<T, Event>;
  onInvalid?: EventHandler<T, Event>;
  onFormData?: EventHandler<T, FormDataEvent>;
  onSelect?: EventHandler<T, Event>;
  onSelectStart?: EventHandler<T, Event>;
  onSelectionChange?: EventHandler<T, Event>;

  // Keyboard
  onKeyDown?: EventHandler<T, KeyboardEvent>;
  onKeyUp?: EventHandler<T, KeyboardEvent>;
  onKeyPress?: EventHandler<T, KeyboardEvent>;

  // Mouse
  onClick?: EventHandler<T, MouseEvent>;
  onDblClick?: EventHandler<T, MouseEvent>;
  onAuxClick?: EventHandler<T, MouseEvent>;
  onContextMenu?: EventHandler<T, MouseEvent>;
  onMouseDown?: EventHandler<T, MouseEvent>;
  onMouseUp?: EventHandler<T, MouseEvent>;
  onMouseMove?: EventHandler<T, MouseEvent>;
  onMouseOver?: EventHandler<T, MouseEvent>;
  onMouseOut?: EventHandler<T, MouseEvent>;
  onMouseEnter?: EventHandler<T, MouseEvent>;
  onMouseLeave?: EventHandler<T, MouseEvent>;
  onWheel?: EventHandler<T, WheelEvent>;

  // Pointer
  onPointerDown?: EventHandler<T, PointerEvent>;
  onPointerMove?: EventHandler<T, PointerEvent>;
  onPointerRawUpdate?: EventHandler<T, PointerEvent>;
  onPointerUp?: EventHandler<T, PointerEvent>;
  onPointerCancel?: EventHandler<T, PointerEvent>;
  onPointerEnter?: EventHandler<T, PointerEvent>;
  onPointerLeave?: EventHandler<T, PointerEvent>;
  onPointerOver?: EventHandler<T, PointerEvent>;
  onPointerOut?: EventHandler<T, PointerEvent>;
  onGotPointerCapture?: EventHandler<T, PointerEvent>;
  onLostPointerCapture?: EventHandler<T, PointerEvent>;

  // Touch
  onTouchStart?: EventHandler<T, TouchEvent>;
  onTouchMove?: EventHandler<T, TouchEvent>;
  onTouchEnd?: EventHandler<T, TouchEvent>;
  onTouchCancel?: EventHandler<T, TouchEvent>;

  // Drag & Drop
  onDrag?: EventHandler<T, DragEvent>;
  onDragStart?: EventHandler<T, DragEvent>;
  onDragEnd?: EventHandler<T, DragEvent>;
  onDragEnter?: EventHandler<T, DragEvent>;
  onDragLeave?: EventHandler<T, DragEvent>;
  onDragOver?: EventHandler<T, DragEvent>;
  onDrop?: EventHandler<T, DragEvent>;

  // Media
  onAbort?: EventHandler<T, Event>;
  onCanPlay?: EventHandler<T, Event>;
  onCanPlayThrough?: EventHandler<T, Event>;
  onDurationChange?: EventHandler<T, Event>;
  onEmptied?: EventHandler<T, Event>;
  onEncrypted?: EventHandler<T, MediaEncryptedEvent>;
  onEnded?: EventHandler<T, Event>;
  onLoadedData?: EventHandler<T, Event>;
  onLoadedMetadata?: EventHandler<T, Event>;
  onLoadStart?: EventHandler<T, Event>;
  onPause?: EventHandler<T, Event>;
  onPlay?: EventHandler<T, Event>;
  onPlaying?: EventHandler<T, Event>;
  onProgress?: EventHandler<T, ProgressEvent>;
  onRateChange?: EventHandler<T, Event>;
  onSeeked?: EventHandler<T, Event>;
  onSeeking?: EventHandler<T, Event>;
  onStalled?: EventHandler<T, Event>;
  onSuspend?: EventHandler<T, Event>;
  onTimeUpdate?: EventHandler<T, Event>;
  onVolumeChange?: EventHandler<T, Event>;
  onWaiting?: EventHandler<T, Event>;
  onWaitingForKey?: EventHandler<T, Event>;

  // Resource / Load / Error
  onLoad?: EventHandler<T, Event>;
  onError?: EventHandler<T, Event>;
  onSecurityPolicyViolation?: EventHandler<T, SecurityPolicyViolationEvent>;

  // UI / Scroll / Toggle / Dialog / Popover / Fullscreen
  onScroll?: EventHandler<T, Event>;
  onScrollEnd?: EventHandler<T, Event>;
  onResize?: EventHandler<T, UIEvent>;
  onToggle?: EventHandler<T, ToggleEvent>;
  onBeforeToggle?: EventHandler<T, ToggleEvent>;
  onBeforeMatch?: EventHandler<T, Event>;
  onContextLost?: EventHandler<T, Event>;
  onContextRestored?: EventHandler<T, Event>;
  onCancel?: EventHandler<T, Event>;
  onClose?: EventHandler<T, Event>;
  onCueChange?: EventHandler<T, Event>;
  onFullscreenChange?: EventHandler<T, Event>;
  onFullscreenError?: EventHandler<T, Event>;
  onSlotChange?: EventHandler<T, Event>;

  // Animation
  onAnimationStart?: EventHandler<T, AnimationEvent>;
  onAnimationEnd?: EventHandler<T, AnimationEvent>;
  onAnimationIteration?: EventHandler<T, AnimationEvent>;
  onAnimationCancel?: EventHandler<T, AnimationEvent>;

  // Transition
  onTransitionRun?: EventHandler<T, TransitionEvent>;
  onTransitionStart?: EventHandler<T, TransitionEvent>;
  onTransitionEnd?: EventHandler<T, TransitionEvent>;
  onTransitionCancel?: EventHandler<T, TransitionEvent>;
}

/** WAI-ARIA 1.2 attributes with index-signature fallback for newer/custom `aria-*` attributes. */
export interface AriaAttributes {
  "aria-activedescendant"?: Reactive<string | undefined>;
  "aria-atomic"?: Reactive<Booleanish | undefined>;
  "aria-autocomplete"?: Reactive<"none" | "inline" | "list" | "both" | undefined>;
  "aria-braillelabel"?: Reactive<string | undefined>;
  "aria-brailleroledescription"?: Reactive<string | undefined>;
  "aria-busy"?: Reactive<Booleanish | undefined>;
  "aria-checked"?: Reactive<Booleanish | "mixed" | undefined>;
  "aria-colcount"?: Reactive<number | string | undefined>;
  "aria-colindex"?: Reactive<number | string | undefined>;
  "aria-colindextext"?: Reactive<string | undefined>;
  "aria-colspan"?: Reactive<number | string | undefined>;
  "aria-controls"?: Reactive<string | undefined>;
  "aria-current"?: Reactive<
    Booleanish | "page" | "step" | "location" | "date" | "time" | undefined
  >;
  "aria-describedby"?: Reactive<string | undefined>;
  "aria-description"?: Reactive<string | undefined>;
  "aria-details"?: Reactive<string | undefined>;
  "aria-disabled"?: Reactive<Booleanish | undefined>;
  "aria-errormessage"?: Reactive<string | undefined>;
  "aria-expanded"?: Reactive<Booleanish | undefined>;
  "aria-flowto"?: Reactive<string | undefined>;
  "aria-haspopup"?: Reactive<
    Booleanish | "menu" | "listbox" | "tree" | "grid" | "dialog" | undefined
  >;
  "aria-hidden"?: Reactive<Booleanish | undefined>;
  "aria-invalid"?: Reactive<Booleanish | "grammar" | "spelling" | undefined>;
  "aria-keyshortcuts"?: Reactive<string | undefined>;
  "aria-label"?: Reactive<string | undefined>;
  "aria-labelledby"?: Reactive<string | undefined>;
  "aria-level"?: Reactive<number | string | undefined>;
  "aria-live"?: Reactive<"off" | "assertive" | "polite" | undefined>;
  "aria-modal"?: Reactive<Booleanish | undefined>;
  "aria-multiline"?: Reactive<Booleanish | undefined>;
  "aria-multiselectable"?: Reactive<Booleanish | undefined>;
  "aria-orientation"?: Reactive<"horizontal" | "vertical" | undefined>;
  "aria-owns"?: Reactive<string | undefined>;
  "aria-placeholder"?: Reactive<string | undefined>;
  "aria-posinset"?: Reactive<number | string | undefined>;
  "aria-pressed"?: Reactive<Booleanish | "mixed" | undefined>;
  "aria-readonly"?: Reactive<Booleanish | undefined>;
  "aria-relevant"?: Reactive<
    | "additions"
    | "additions removals"
    | "additions text"
    | "all"
    | "removals"
    | "removals additions"
    | "removals text"
    | "text"
    | "text additions"
    | "text removals"
    | undefined
  >;
  "aria-required"?: Reactive<Booleanish | undefined>;
  "aria-roledescription"?: Reactive<string | undefined>;
  "aria-rowcount"?: Reactive<number | string | undefined>;
  "aria-rowindex"?: Reactive<number | string | undefined>;
  "aria-rowindextext"?: Reactive<string | undefined>;
  "aria-rowspan"?: Reactive<number | string | undefined>;
  "aria-selected"?: Reactive<Booleanish | undefined>;
  "aria-setsize"?: Reactive<number | string | undefined>;
  "aria-sort"?: Reactive<"none" | "ascending" | "descending" | "other" | undefined>;
  "aria-valuemax"?: Reactive<number | string | undefined>;
  "aria-valuemin"?: Reactive<number | string | undefined>;
  "aria-valuenow"?: Reactive<number | string | undefined>;
  "aria-valuetext"?: Reactive<string | undefined>;
  [attr: `aria-${string}`]: Reactive<string | number | boolean | null | undefined>;
}

/** Standard HTML global attributes + underreact bindings + native DOM events. */
export interface DOMAttributes<T extends Element = Element>
  extends DOMEventHandlers<T>,
    AriaAttributes {
  children?: ChildValue;
  ref?: (el: T) => void;
  class?: Reactive<string | false | null | undefined>;
  className?: Reactive<string | false | null | undefined>;
  style?: Reactive<StyleValue | false | null | undefined>;
  innerHTML?: Reactive<string | undefined>;

  // Standard HTML Global Attributes (both lowercase and camelCase work via HTML setAttribute)
  id?: Reactive<string | undefined>;
  title?: Reactive<string | undefined>;
  lang?: Reactive<string | undefined>;
  dir?: Reactive<"ltr" | "rtl" | "auto" | (string & {}) | undefined>;
  translate?: Reactive<"yes" | "no" | "" | undefined>;
  role?: Reactive<AriaRole | undefined>;
  slot?: Reactive<string | undefined>;
  part?: Reactive<string | undefined>;
  exportparts?: Reactive<string | undefined>;
  exportParts?: Reactive<string | undefined>;
  is?: Reactive<string | undefined>;
  nonce?: Reactive<string | undefined>;
  hidden?: Reactive<boolean | "hidden" | "until-found" | "" | undefined>;
  inert?: Reactive<boolean | undefined>;
  tabindex?: Reactive<number | string | undefined>;
  tabIndex?: Reactive<number | string | undefined>;
  accesskey?: Reactive<string | undefined>;
  accessKey?: Reactive<string | undefined>;
  draggable?: Reactive<Booleanish | undefined>;
  spellcheck?: Reactive<Booleanish | undefined>;
  spellCheck?: Reactive<Booleanish | undefined>;
  contenteditable?: Reactive<Booleanish | "inherit" | "plaintext-only" | undefined>;
  contentEditable?: Reactive<Booleanish | "inherit" | "plaintext-only" | undefined>;
  autocapitalize?: Reactive<
    "off" | "none" | "on" | "sentences" | "words" | "characters" | (string & {}) | undefined
  >;
  autoCapitalize?: Reactive<
    "off" | "none" | "on" | "sentences" | "words" | "characters" | (string & {}) | undefined
  >;
  autocorrect?: Reactive<"on" | "off" | (string & {}) | undefined>;
  autoCorrect?: Reactive<"on" | "off" | (string & {}) | undefined>;
  autofocus?: Reactive<boolean | undefined>;
  autoFocus?: Reactive<boolean | undefined>;
  inputmode?: Reactive<
    "none" | "text" | "tel" | "url" | "email" | "numeric" | "decimal" | "search" | (string & {}) | undefined
  >;
  inputMode?: Reactive<
    "none" | "text" | "tel" | "url" | "email" | "numeric" | "decimal" | "search" | (string & {}) | undefined
  >;
  enterkeyhint?: Reactive<
    "enter" | "done" | "go" | "next" | "previous" | "search" | "send" | (string & {}) | undefined
  >;
  enterKeyHint?: Reactive<
    "enter" | "done" | "go" | "next" | "previous" | "search" | "send" | (string & {}) | undefined
  >;
  popover?: Reactive<"" | "auto" | "manual" | "hint" | boolean | undefined>;
  writingsuggestions?: Reactive<Booleanish | undefined>;
  writingSuggestions?: Reactive<Booleanish | undefined>;
  virtualkeyboardpolicy?: Reactive<"auto" | "manual" | "" | undefined>;
  virtualKeyboardPolicy?: Reactive<"auto" | "manual" | "" | undefined>;

  // Microdata / RDFa
  itemprop?: Reactive<string | undefined>;
  itemProp?: Reactive<string | undefined>;
  itemscope?: Reactive<boolean | undefined>;
  itemScope?: Reactive<boolean | undefined>;
  itemtype?: Reactive<string | undefined>;
  itemType?: Reactive<string | undefined>;
  itemid?: Reactive<string | undefined>;
  itemID?: Reactive<string | undefined>;
  itemref?: Reactive<string | undefined>;
  itemRef?: Reactive<string | undefined>;
  about?: Reactive<string | undefined>;
  datatype?: Reactive<string | undefined>;
  inlist?: Reactive<unknown>;
  prefix?: Reactive<string | undefined>;
  property?: Reactive<string | undefined>;
  rel?: Reactive<string | undefined>;
  resource?: Reactive<string | undefined>;
  rev?: Reactive<string | undefined>;
  typeof?: Reactive<string | undefined>;
  vocab?: Reactive<string | undefined>;

  // Custom data-* attributes
  [attr: `data-${string}`]: Reactive<string | number | boolean | null | undefined>;
}

export type HTMLAttributes<T extends HTMLElement = HTMLElement> = DOMAttributes<T>;

// ---------------------------------------------------------------------------
// Element-Specific HTML Attributes
// ---------------------------------------------------------------------------

export interface HTMLAnchorAttributes extends DOMAttributes<HTMLAnchorElement> {
  download?: Reactive<string | boolean | undefined>;
  href?: Reactive<string | undefined>;
  hreflang?: Reactive<string | undefined>;
  hrefLang?: Reactive<string | undefined>;
  media?: Reactive<string | undefined>;
  ping?: Reactive<string | undefined>;
  referrerpolicy?: Reactive<ReferrerPolicy | undefined>;
  referrerPolicy?: Reactive<ReferrerPolicy | undefined>;
  rel?: Reactive<string | undefined>;
  target?: Reactive<"_self" | "_blank" | "_parent" | "_top" | (string & {}) | undefined>;
  type?: Reactive<string | undefined>;
}

export interface HTMLAreaAttributes extends DOMAttributes<HTMLAreaElement> {
  alt?: Reactive<string | undefined>;
  coords?: Reactive<string | undefined>;
  download?: Reactive<string | boolean | undefined>;
  href?: Reactive<string | undefined>;
  hreflang?: Reactive<string | undefined>;
  hrefLang?: Reactive<string | undefined>;
  media?: Reactive<string | undefined>;
  ping?: Reactive<string | undefined>;
  referrerpolicy?: Reactive<ReferrerPolicy | undefined>;
  referrerPolicy?: Reactive<ReferrerPolicy | undefined>;
  rel?: Reactive<string | undefined>;
  shape?: Reactive<string | undefined>;
  target?: Reactive<string | undefined>;
}

export interface HTMLMediaAttributes<T extends HTMLMediaElement = HTMLMediaElement>
  extends DOMAttributes<T> {
  autoplay?: Reactive<boolean | undefined>;
  autoPlay?: Reactive<boolean | undefined>;
  controls?: Reactive<boolean | undefined>;
  controlslist?: Reactive<string | undefined>;
  controlsList?: Reactive<string | undefined>;
  crossorigin?: Reactive<CrossOrigin>;
  crossOrigin?: Reactive<CrossOrigin>;
  loop?: Reactive<boolean | undefined>;
  mediagroup?: Reactive<string | undefined>;
  mediaGroup?: Reactive<string | undefined>;
  muted?: Reactive<boolean | undefined>;
  playsinline?: Reactive<boolean | undefined>;
  playsInline?: Reactive<boolean | undefined>;
  preload?: Reactive<"none" | "metadata" | "auto" | "" | undefined>;
  src?: Reactive<string | undefined>;
}

export interface HTMLAudioAttributes extends HTMLMediaAttributes<HTMLAudioElement> {}

export interface HTMLBaseAttributes extends DOMAttributes<HTMLBaseElement> {
  href?: Reactive<string | undefined>;
  target?: Reactive<string | undefined>;
}

export interface HTMLBlockquoteAttributes extends DOMAttributes<HTMLQuoteElement> {
  cite?: Reactive<string | undefined>;
}

export interface HTMLButtonAttributes extends DOMAttributes<HTMLButtonElement> {
  disabled?: Reactive<boolean | undefined>;
  form?: Reactive<string | undefined>;
  formaction?: Reactive<string | undefined>;
  formAction?: Reactive<string | undefined>;
  formenctype?: Reactive<string | undefined>;
  formEncType?: Reactive<string | undefined>;
  formmethod?: Reactive<string | undefined>;
  formMethod?: Reactive<string | undefined>;
  formnovalidate?: Reactive<boolean | undefined>;
  formNoValidate?: Reactive<boolean | undefined>;
  formtarget?: Reactive<string | undefined>;
  formTarget?: Reactive<string | undefined>;
  name?: Reactive<string | undefined>;
  popovertarget?: Reactive<string | undefined>;
  popoverTarget?: Reactive<string | undefined>;
  popovertargetaction?: Reactive<"hide" | "show" | "toggle" | undefined>;
  popoverTargetAction?: Reactive<"hide" | "show" | "toggle" | undefined>;
  type?: Reactive<"button" | "submit" | "reset" | undefined>;
  value?: Reactive<string | number | undefined>;
}

export interface HTMLCanvasAttributes extends DOMAttributes<HTMLCanvasElement> {
  height?: Reactive<number | string | undefined>;
  width?: Reactive<number | string | undefined>;
}

export interface HTMLColAttributes extends DOMAttributes<HTMLTableColElement> {
  span?: Reactive<number | string | undefined>;
  width?: Reactive<number | string | undefined>;
}

export interface HTMLColgroupAttributes extends DOMAttributes<HTMLTableColElement> {
  span?: Reactive<number | string | undefined>;
}

export interface HTMLDataAttributes extends DOMAttributes<HTMLDataElement> {
  value?: Reactive<string | number | undefined>;
}

export interface HTMLDelAttributes extends DOMAttributes<HTMLModElement> {
  cite?: Reactive<string | undefined>;
  datetime?: Reactive<string | undefined>;
  dateTime?: Reactive<string | undefined>;
}

export interface HTMLDetailsAttributes extends DOMAttributes<HTMLDetailsElement> {
  name?: Reactive<string | undefined>;
  open?: Reactive<boolean | undefined>;
}

export interface HTMLDialogAttributes extends DOMAttributes<HTMLDialogElement> {
  open?: Reactive<boolean | undefined>;
}

export interface HTMLEmbedAttributes extends DOMAttributes<HTMLEmbedElement> {
  height?: Reactive<number | string | undefined>;
  src?: Reactive<string | undefined>;
  type?: Reactive<string | undefined>;
  width?: Reactive<number | string | undefined>;
}

export interface HTMLFieldsetAttributes extends DOMAttributes<HTMLFieldSetElement> {
  disabled?: Reactive<boolean | undefined>;
  form?: Reactive<string | undefined>;
  name?: Reactive<string | undefined>;
}

export interface HTMLFormAttributes extends DOMAttributes<HTMLFormElement> {
  "accept-charset"?: Reactive<string | undefined>;
  acceptCharset?: Reactive<string | undefined>;
  action?: Reactive<string | undefined>;
  autocomplete?: Reactive<string | undefined>;
  autoComplete?: Reactive<string | undefined>;
  enctype?: Reactive<string | undefined>;
  encType?: Reactive<string | undefined>;
  method?: Reactive<string | undefined>;
  name?: Reactive<string | undefined>;
  novalidate?: Reactive<boolean | undefined>;
  noValidate?: Reactive<boolean | undefined>;
  rel?: Reactive<string | undefined>;
  target?: Reactive<string | undefined>;
}

export interface HTMLHtmlAttributes extends DOMAttributes<HTMLHtmlElement> {
  manifest?: Reactive<string | undefined>;
}

export interface HTMLIframeAttributes extends DOMAttributes<HTMLIFrameElement> {
  allow?: Reactive<string | undefined>;
  allowfullscreen?: Reactive<boolean | undefined>;
  allowFullScreen?: Reactive<boolean | undefined>;
  allowtransparency?: Reactive<boolean | undefined>;
  allowTransparency?: Reactive<boolean | undefined>;
  credentialless?: Reactive<boolean | undefined>;
  height?: Reactive<number | string | undefined>;
  loading?: Reactive<"eager" | "lazy" | undefined>;
  name?: Reactive<string | undefined>;
  referrerpolicy?: Reactive<ReferrerPolicy | undefined>;
  referrerPolicy?: Reactive<ReferrerPolicy | undefined>;
  sandbox?: Reactive<string | undefined>;
  src?: Reactive<string | undefined>;
  srcdoc?: Reactive<string | undefined>;
  srcDoc?: Reactive<string | undefined>;
  width?: Reactive<number | string | undefined>;
}

export interface HTMLImageAttributes extends DOMAttributes<HTMLImageElement> {
  alt?: Reactive<string | undefined>;
  crossorigin?: Reactive<CrossOrigin>;
  crossOrigin?: Reactive<CrossOrigin>;
  decoding?: Reactive<"async" | "auto" | "sync" | undefined>;
  fetchpriority?: Reactive<"high" | "low" | "auto" | undefined>;
  fetchPriority?: Reactive<"high" | "low" | "auto" | undefined>;
  height?: Reactive<number | string | undefined>;
  ismap?: Reactive<boolean | undefined>;
  isMap?: Reactive<boolean | undefined>;
  loading?: Reactive<"eager" | "lazy" | undefined>;
  referrerpolicy?: Reactive<ReferrerPolicy | undefined>;
  referrerPolicy?: Reactive<ReferrerPolicy | undefined>;
  sizes?: Reactive<string | undefined>;
  src?: Reactive<string | undefined>;
  srcset?: Reactive<string | undefined>;
  srcSet?: Reactive<string | undefined>;
  usemap?: Reactive<string | undefined>;
  useMap?: Reactive<string | undefined>;
  width?: Reactive<number | string | undefined>;
}

export interface HTMLInputAttributes extends DOMAttributes<HTMLInputElement> {
  accept?: Reactive<string | undefined>;
  alt?: Reactive<string | undefined>;
  autocomplete?: Reactive<string | undefined>;
  autoComplete?: Reactive<string | undefined>;
  capture?: Reactive<boolean | "user" | "environment" | undefined>;
  checked?: Reactive<boolean | undefined>;
  dirname?: Reactive<string | undefined>;
  dirName?: Reactive<string | undefined>;
  disabled?: Reactive<boolean | undefined>;
  form?: Reactive<string | undefined>;
  formaction?: Reactive<string | undefined>;
  formAction?: Reactive<string | undefined>;
  formenctype?: Reactive<string | undefined>;
  formEncType?: Reactive<string | undefined>;
  formmethod?: Reactive<string | undefined>;
  formMethod?: Reactive<string | undefined>;
  formnovalidate?: Reactive<boolean | undefined>;
  formNoValidate?: Reactive<boolean | undefined>;
  formtarget?: Reactive<string | undefined>;
  formTarget?: Reactive<string | undefined>;
  height?: Reactive<number | string | undefined>;
  list?: Reactive<string | undefined>;
  max?: Reactive<number | string | undefined>;
  maxlength?: Reactive<number | string | undefined>;
  maxLength?: Reactive<number | string | undefined>;
  min?: Reactive<number | string | undefined>;
  minlength?: Reactive<number | string | undefined>;
  minLength?: Reactive<number | string | undefined>;
  multiple?: Reactive<boolean | undefined>;
  name?: Reactive<string | undefined>;
  pattern?: Reactive<string | undefined>;
  placeholder?: Reactive<string | undefined>;
  popovertarget?: Reactive<string | undefined>;
  popoverTarget?: Reactive<string | undefined>;
  popovertargetaction?: Reactive<"hide" | "show" | "toggle" | undefined>;
  popoverTargetAction?: Reactive<"hide" | "show" | "toggle" | undefined>;
  readonly?: Reactive<boolean | undefined>;
  readOnly?: Reactive<boolean | undefined>;
  required?: Reactive<boolean | undefined>;
  size?: Reactive<number | string | undefined>;
  src?: Reactive<string | undefined>;
  step?: Reactive<number | string | undefined>;
  type?: Reactive<HTMLInputTypeAttribute | undefined>;
  value?: Reactive<string | number | undefined>;
  width?: Reactive<number | string | undefined>;
}

export interface HTMLInsAttributes extends DOMAttributes<HTMLModElement> {
  cite?: Reactive<string | undefined>;
  datetime?: Reactive<string | undefined>;
  dateTime?: Reactive<string | undefined>;
}

export interface HTMLLabelAttributes extends DOMAttributes<HTMLLabelElement> {
  for?: Reactive<string | undefined>;
  htmlFor?: Reactive<string | undefined>;
  form?: Reactive<string | undefined>;
}

export interface HTMLLiAttributes extends DOMAttributes<HTMLLIElement> {
  value?: Reactive<number | string | undefined>;
}

export interface HTMLLinkAttributes extends DOMAttributes<HTMLLinkElement> {
  as?: Reactive<string | undefined>;
  blocking?: Reactive<string | undefined>;
  crossorigin?: Reactive<CrossOrigin>;
  crossOrigin?: Reactive<CrossOrigin>;
  disabled?: Reactive<boolean | undefined>;
  fetchpriority?: Reactive<"high" | "low" | "auto" | undefined>;
  fetchPriority?: Reactive<"high" | "low" | "auto" | undefined>;
  href?: Reactive<string | undefined>;
  hreflang?: Reactive<string | undefined>;
  hrefLang?: Reactive<string | undefined>;
  imagesizes?: Reactive<string | undefined>;
  imageSizes?: Reactive<string | undefined>;
  imagesrcset?: Reactive<string | undefined>;
  imageSrcSet?: Reactive<string | undefined>;
  integrity?: Reactive<string | undefined>;
  media?: Reactive<string | undefined>;
  referrerpolicy?: Reactive<ReferrerPolicy | undefined>;
  referrerPolicy?: Reactive<ReferrerPolicy | undefined>;
  rel?: Reactive<string | undefined>;
  sizes?: Reactive<string | undefined>;
  type?: Reactive<string | undefined>;
}

export interface HTMLMapAttributes extends DOMAttributes<HTMLMapElement> {
  name?: Reactive<string | undefined>;
}

export interface HTMLMetaAttributes extends DOMAttributes<HTMLMetaElement> {
  charset?: Reactive<string | undefined>;
  charSet?: Reactive<string | undefined>;
  content?: Reactive<string | undefined>;
  "http-equiv"?: Reactive<string | undefined>;
  httpEquiv?: Reactive<string | undefined>;
  media?: Reactive<string | undefined>;
  name?: Reactive<string | undefined>;
}

export interface HTMLMeterAttributes extends DOMAttributes<HTMLMeterElement> {
  form?: Reactive<string | undefined>;
  high?: Reactive<number | string | undefined>;
  low?: Reactive<number | string | undefined>;
  max?: Reactive<number | string | undefined>;
  min?: Reactive<number | string | undefined>;
  optimum?: Reactive<number | string | undefined>;
  value?: Reactive<number | string | undefined>;
}

export interface HTMLObjectAttributes extends DOMAttributes<HTMLObjectElement> {
  data?: Reactive<string | undefined>;
  form?: Reactive<string | undefined>;
  height?: Reactive<number | string | undefined>;
  name?: Reactive<string | undefined>;
  type?: Reactive<string | undefined>;
  usemap?: Reactive<string | undefined>;
  useMap?: Reactive<string | undefined>;
  width?: Reactive<number | string | undefined>;
}

export interface HTMLOlAttributes extends DOMAttributes<HTMLOListElement> {
  reversed?: Reactive<boolean | undefined>;
  start?: Reactive<number | string | undefined>;
  type?: Reactive<"1" | "a" | "A" | "i" | "I" | undefined>;
}

export interface HTMLOptgroupAttributes extends DOMAttributes<HTMLOptGroupElement> {
  disabled?: Reactive<boolean | undefined>;
  label?: Reactive<string | undefined>;
}

export interface HTMLOptionAttributes extends DOMAttributes<HTMLOptionElement> {
  disabled?: Reactive<boolean | undefined>;
  label?: Reactive<string | undefined>;
  selected?: Reactive<boolean | undefined>;
  value?: Reactive<string | number | undefined>;
}

export interface HTMLOutputAttributes extends DOMAttributes<HTMLOutputElement> {
  for?: Reactive<string | undefined>;
  htmlFor?: Reactive<string | undefined>;
  form?: Reactive<string | undefined>;
  name?: Reactive<string | undefined>;
}

export interface HTMLProgressAttributes extends DOMAttributes<HTMLProgressElement> {
  max?: Reactive<number | string | undefined>;
  value?: Reactive<number | string | undefined>;
}

export interface HTMLQuoteAttributes extends DOMAttributes<HTMLQuoteElement> {
  cite?: Reactive<string | undefined>;
}

export interface HTMLScriptAttributes extends DOMAttributes<HTMLScriptElement> {
  async?: Reactive<boolean | undefined>;
  blocking?: Reactive<string | undefined>;
  crossorigin?: Reactive<CrossOrigin>;
  crossOrigin?: Reactive<CrossOrigin>;
  defer?: Reactive<boolean | undefined>;
  fetchpriority?: Reactive<"high" | "low" | "auto" | undefined>;
  fetchPriority?: Reactive<"high" | "low" | "auto" | undefined>;
  integrity?: Reactive<string | undefined>;
  nomodule?: Reactive<boolean | undefined>;
  noModule?: Reactive<boolean | undefined>;
  referrerpolicy?: Reactive<ReferrerPolicy | undefined>;
  referrerPolicy?: Reactive<ReferrerPolicy | undefined>;
  src?: Reactive<string | undefined>;
  type?: Reactive<string | undefined>;
}

export interface HTMLSelectAttributes extends DOMAttributes<HTMLSelectElement> {
  autocomplete?: Reactive<string | undefined>;
  autoComplete?: Reactive<string | undefined>;
  disabled?: Reactive<boolean | undefined>;
  form?: Reactive<string | undefined>;
  multiple?: Reactive<boolean | undefined>;
  name?: Reactive<string | undefined>;
  required?: Reactive<boolean | undefined>;
  size?: Reactive<number | string | undefined>;
  value?: Reactive<string | number | undefined>;
}

export interface HTMLSlotAttributes extends DOMAttributes<HTMLSlotElement> {
  name?: Reactive<string | undefined>;
}

export interface HTMLSourceAttributes extends DOMAttributes<HTMLSourceElement> {
  height?: Reactive<number | string | undefined>;
  media?: Reactive<string | undefined>;
  sizes?: Reactive<string | undefined>;
  src?: Reactive<string | undefined>;
  srcset?: Reactive<string | undefined>;
  srcSet?: Reactive<string | undefined>;
  type?: Reactive<string | undefined>;
  width?: Reactive<number | string | undefined>;
}

export interface HTMLStyleAttributes extends DOMAttributes<HTMLStyleElement> {
  blocking?: Reactive<string | undefined>;
  media?: Reactive<string | undefined>;
}

export interface HTMLTableAttributes extends DOMAttributes<HTMLTableElement> {
  cellpadding?: Reactive<number | string | undefined>;
  cellPadding?: Reactive<number | string | undefined>;
  cellspacing?: Reactive<number | string | undefined>;
  cellSpacing?: Reactive<number | string | undefined>;
  width?: Reactive<number | string | undefined>;
}

export interface HTMLTableCellAttributes extends DOMAttributes<HTMLTableCellElement> {
  abbr?: Reactive<string | undefined>;
  colspan?: Reactive<number | string | undefined>;
  colSpan?: Reactive<number | string | undefined>;
  headers?: Reactive<string | undefined>;
  rowspan?: Reactive<number | string | undefined>;
  rowSpan?: Reactive<number | string | undefined>;
  scope?: Reactive<"row" | "col" | "rowgroup" | "colgroup" | (string & {}) | undefined>;
  width?: Reactive<number | string | undefined>;
  height?: Reactive<number | string | undefined>;
}

export interface HTMLTextAreaAttributes extends DOMAttributes<HTMLTextAreaElement> {
  autocomplete?: Reactive<string | undefined>;
  autoComplete?: Reactive<string | undefined>;
  cols?: Reactive<number | string | undefined>;
  dirname?: Reactive<string | undefined>;
  dirName?: Reactive<string | undefined>;
  disabled?: Reactive<boolean | undefined>;
  form?: Reactive<string | undefined>;
  maxlength?: Reactive<number | string | undefined>;
  maxLength?: Reactive<number | string | undefined>;
  minlength?: Reactive<number | string | undefined>;
  minLength?: Reactive<number | string | undefined>;
  name?: Reactive<string | undefined>;
  placeholder?: Reactive<string | undefined>;
  readonly?: Reactive<boolean | undefined>;
  readOnly?: Reactive<boolean | undefined>;
  required?: Reactive<boolean | undefined>;
  rows?: Reactive<number | string | undefined>;
  value?: Reactive<string | undefined>;
  wrap?: Reactive<"hard" | "soft" | "off" | (string & {}) | undefined>;
}

export interface HTMLTimeAttributes extends DOMAttributes<HTMLTimeElement> {
  datetime?: Reactive<string | undefined>;
  dateTime?: Reactive<string | undefined>;
}

export interface HTMLTrackAttributes extends DOMAttributes<HTMLTrackElement> {
  default?: Reactive<boolean | undefined>;
  kind?: Reactive<"subtitles" | "captions" | "descriptions" | "chapters" | "metadata" | undefined>;
  label?: Reactive<string | undefined>;
  src?: Reactive<string | undefined>;
  srclang?: Reactive<string | undefined>;
  srcLang?: Reactive<string | undefined>;
}

export interface HTMLVideoAttributes extends HTMLMediaAttributes<HTMLVideoElement> {
  disablepictureinpicture?: Reactive<boolean | undefined>;
  disablePictureInPicture?: Reactive<boolean | undefined>;
  disableremoteplayback?: Reactive<boolean | undefined>;
  disableRemotePlayback?: Reactive<boolean | undefined>;
  height?: Reactive<number | string | undefined>;
  poster?: Reactive<string | undefined>;
  width?: Reactive<number | string | undefined>;
}

// ---------------------------------------------------------------------------
// SVG Attributes (standard SVG 2 attribute casing: kebab-case for presentation
// attributes, native camelCase for case-sensitive SVG attributes like viewBox)
// ---------------------------------------------------------------------------

export interface SVGAttributes<T extends SVGElement = SVGElement> extends DOMAttributes<T> {
  // Core & Document
  xmlns?: string;
  "xmlns:xlink"?: string;
  version?: Reactive<string | number | undefined>;
  viewBox?: Reactive<string | undefined>;
  preserveAspectRatio?: Reactive<string | undefined>;
  href?: Reactive<string | undefined>;
  "xlink:href"?: Reactive<string | undefined>;
  "xml:space"?: Reactive<"default" | "preserve" | undefined>;
  "xml:lang"?: Reactive<string | undefined>;
  crossorigin?: Reactive<CrossOrigin>;

  // Geometry & Positioning
  width?: Reactive<number | string | undefined>;
  height?: Reactive<number | string | undefined>;
  x?: Reactive<number | string | undefined>;
  y?: Reactive<number | string | undefined>;
  x1?: Reactive<number | string | undefined>;
  y1?: Reactive<number | string | undefined>;
  x2?: Reactive<number | string | undefined>;
  y2?: Reactive<number | string | undefined>;
  cx?: Reactive<number | string | undefined>;
  cy?: Reactive<number | string | undefined>;
  r?: Reactive<number | string | undefined>;
  rx?: Reactive<number | string | undefined>;
  ry?: Reactive<number | string | undefined>;
  fx?: Reactive<number | string | undefined>;
  fy?: Reactive<number | string | undefined>;
  fr?: Reactive<number | string | undefined>;
  dx?: Reactive<number | string | undefined>;
  dy?: Reactive<number | string | undefined>;
  d?: Reactive<string | undefined>;
  points?: Reactive<string | undefined>;
  pathLength?: Reactive<number | string | undefined>;
  transform?: Reactive<string | undefined>;
  "transform-origin"?: Reactive<string | undefined>;
  rotate?: Reactive<number | string | undefined>;

  // Presentation (standard SVG kebab-case)
  fill?: Reactive<string | undefined>;
  "fill-opacity"?: Reactive<number | string | undefined>;
  "fill-rule"?: Reactive<"nonzero" | "evenodd" | "inherit" | undefined>;
  stroke?: Reactive<string | undefined>;
  "stroke-width"?: Reactive<number | string | undefined>;
  "stroke-linecap"?: Reactive<"butt" | "round" | "square" | "inherit" | undefined>;
  "stroke-linejoin"?: Reactive<"miter" | "round" | "bevel" | "inherit" | undefined>;
  "stroke-miterlimit"?: Reactive<number | string | undefined>;
  "stroke-dasharray"?: Reactive<string | number | undefined>;
  "stroke-dashoffset"?: Reactive<string | number | undefined>;
  "stroke-opacity"?: Reactive<number | string | undefined>;
  opacity?: Reactive<number | string | undefined>;
  color?: Reactive<string | undefined>;
  "color-interpolation"?: Reactive<string | undefined>;
  "color-interpolation-filters"?: Reactive<string | undefined>;
  "color-rendering"?: Reactive<string | undefined>;
  display?: Reactive<string | undefined>;
  visibility?: Reactive<string | undefined>;
  overflow?: Reactive<string | undefined>;
  cursor?: Reactive<string | undefined>;
  "pointer-events"?: Reactive<string | undefined>;
  "paint-order"?: Reactive<string | undefined>;
  "vector-effect"?: Reactive<string | undefined>;
  "shape-rendering"?: Reactive<string | undefined>;
  "text-rendering"?: Reactive<string | undefined>;
  "image-rendering"?: Reactive<string | undefined>;
  "clip-path"?: Reactive<string | undefined>;
  "clip-rule"?: Reactive<"nonzero" | "evenodd" | "inherit" | undefined>;
  mask?: Reactive<string | undefined>;
  filter?: Reactive<string | undefined>;

  // Typography
  "font-family"?: Reactive<string | undefined>;
  "font-size"?: Reactive<number | string | undefined>;
  "font-size-adjust"?: Reactive<number | string | undefined>;
  "font-stretch"?: Reactive<number | string | undefined>;
  "font-style"?: Reactive<string | undefined>;
  "font-variant"?: Reactive<string | undefined>;
  "font-weight"?: Reactive<number | string | undefined>;
  "letter-spacing"?: Reactive<number | string | undefined>;
  "word-spacing"?: Reactive<number | string | undefined>;
  "text-anchor"?: Reactive<"start" | "middle" | "end" | "inherit" | undefined>;
  "text-decoration"?: Reactive<string | undefined>;
  "dominant-baseline"?: Reactive<string | undefined>;
  "alignment-baseline"?: Reactive<string | undefined>;
  "baseline-shift"?: Reactive<number | string | undefined>;
  direction?: Reactive<string | undefined>;
  "writing-mode"?: Reactive<string | undefined>;
  "unicode-bidi"?: Reactive<string | undefined>;
  textLength?: Reactive<number | string | undefined>;
  lengthAdjust?: Reactive<"spacing" | "spacingAndGlyphs" | undefined>;
  startOffset?: Reactive<number | string | undefined>;
  method?: Reactive<"align" | "stretch" | undefined>;
  spacing?: Reactive<"auto" | "exact" | undefined>;
  side?: Reactive<"left" | "right" | undefined>;

  // Gradients, Patterns, Masks, ClipPaths, Markers
  offset?: Reactive<number | string | undefined>;
  "stop-color"?: Reactive<string | undefined>;
  "stop-opacity"?: Reactive<number | string | undefined>;
  gradientUnits?: Reactive<"userSpaceOnUse" | "objectBoundingBox" | undefined>;
  gradientTransform?: Reactive<string | undefined>;
  spreadMethod?: Reactive<"pad" | "reflect" | "repeat" | undefined>;
  patternUnits?: Reactive<"userSpaceOnUse" | "objectBoundingBox" | undefined>;
  patternContentUnits?: Reactive<"userSpaceOnUse" | "objectBoundingBox" | undefined>;
  patternTransform?: Reactive<string | undefined>;
  clipPathUnits?: Reactive<"userSpaceOnUse" | "objectBoundingBox" | undefined>;
  maskUnits?: Reactive<"userSpaceOnUse" | "objectBoundingBox" | undefined>;
  maskContentUnits?: Reactive<"userSpaceOnUse" | "objectBoundingBox" | undefined>;
  "mask-type"?: Reactive<"luminance" | "alpha" | undefined>;
  "marker-start"?: Reactive<string | undefined>;
  "marker-mid"?: Reactive<string | undefined>;
  "marker-end"?: Reactive<string | undefined>;
  markerWidth?: Reactive<number | string | undefined>;
  markerHeight?: Reactive<number | string | undefined>;
  markerUnits?: Reactive<"strokeWidth" | "userSpaceOnUse" | undefined>;
  refX?: Reactive<number | string | undefined>;
  refY?: Reactive<number | string | undefined>;
  orient?: Reactive<number | string | undefined>;

  // Filters
  filterUnits?: Reactive<"userSpaceOnUse" | "objectBoundingBox" | undefined>;
  primitiveUnits?: Reactive<"userSpaceOnUse" | "objectBoundingBox" | undefined>;
  in?: Reactive<string | undefined>;
  in2?: Reactive<string | undefined>;
  result?: Reactive<string | undefined>;
  stdDeviation?: Reactive<number | string | undefined>;
  edgeMode?: Reactive<"duplicate" | "wrap" | "none" | undefined>;
  mode?: Reactive<string | undefined>;
  operator?: Reactive<string | undefined>;
  type?: Reactive<string | undefined>;
  values?: Reactive<string | undefined>;
  k1?: Reactive<number | string | undefined>;
  k2?: Reactive<number | string | undefined>;
  k3?: Reactive<number | string | undefined>;
  k4?: Reactive<number | string | undefined>;
  scale?: Reactive<number | string | undefined>;
  xChannelSelector?: Reactive<"R" | "G" | "B" | "A" | undefined>;
  yChannelSelector?: Reactive<"R" | "G" | "B" | "A" | undefined>;
  "flood-color"?: Reactive<string | undefined>;
  "flood-opacity"?: Reactive<number | string | undefined>;
  "lighting-color"?: Reactive<string | undefined>;
  surfaceScale?: Reactive<number | string | undefined>;
  specularConstant?: Reactive<number | string | undefined>;
  specularExponent?: Reactive<number | string | undefined>;
  diffuseConstant?: Reactive<number | string | undefined>;
  azimuth?: Reactive<number | string | undefined>;
  elevation?: Reactive<number | string | undefined>;
  pointsAtX?: Reactive<number | string | undefined>;
  pointsAtY?: Reactive<number | string | undefined>;
  pointsAtZ?: Reactive<number | string | undefined>;
  limitingConeAngle?: Reactive<number | string | undefined>;
  z?: Reactive<number | string | undefined>;
  baseFrequency?: Reactive<number | string | undefined>;
  numOctaves?: Reactive<number | string | undefined>;
  seed?: Reactive<number | string | undefined>;
  stitchTiles?: Reactive<"noStitch" | "stitch" | undefined>;
  radius?: Reactive<number | string | undefined>;
  order?: Reactive<number | string | undefined>;
  kernelMatrix?: Reactive<string | undefined>;
  divisor?: Reactive<number | string | undefined>;
  bias?: Reactive<number | string | undefined>;
  targetX?: Reactive<number | string | undefined>;
  targetY?: Reactive<number | string | undefined>;
  kernelUnitLength?: Reactive<number | string | undefined>;
  preserveAlpha?: Reactive<Booleanish | undefined>;
  tableValues?: Reactive<string | undefined>;
  slope?: Reactive<number | string | undefined>;
  intercept?: Reactive<number | string | undefined>;
  amplitude?: Reactive<number | string | undefined>;
  exponent?: Reactive<number | string | undefined>;

  // Animation (SMIL)
  attributeName?: Reactive<string | undefined>;
  attributeType?: Reactive<string | undefined>;
  begin?: Reactive<number | string | undefined>;
  dur?: Reactive<number | string | undefined>;
  end?: Reactive<number | string | undefined>;
  min?: Reactive<number | string | undefined>;
  max?: Reactive<number | string | undefined>;
  restart?: Reactive<"always" | "whenNotActive" | "never" | undefined>;
  repeatCount?: Reactive<number | string | undefined>;
  repeatDur?: Reactive<number | string | undefined>;
  calcMode?: Reactive<"discrete" | "linear" | "paced" | "spline" | undefined>;
  keyTimes?: Reactive<string | undefined>;
  keySplines?: Reactive<string | undefined>;
  keyPoints?: Reactive<string | undefined>;
  from?: Reactive<number | string | undefined>;
  to?: Reactive<number | string | undefined>;
  by?: Reactive<number | string | undefined>;
  additive?: Reactive<"replace" | "sum" | undefined>;
  accumulate?: Reactive<"none" | "sum" | undefined>;
  path?: Reactive<string | undefined>;
}

// ---------------------------------------------------------------------------
// JSX Namespace
// ---------------------------------------------------------------------------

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
    // HTML Elements (full WHATWG HTML standard coverage)
    a: HTMLAnchorAttributes;
    abbr: DOMAttributes<HTMLElement>;
    address: DOMAttributes<HTMLElement>;
    area: HTMLAreaAttributes;
    article: DOMAttributes<HTMLElement>;
    aside: DOMAttributes<HTMLElement>;
    audio: HTMLAudioAttributes;
    b: DOMAttributes<HTMLElement>;
    base: HTMLBaseAttributes;
    bdi: DOMAttributes<HTMLElement>;
    bdo: DOMAttributes<HTMLElement>;
    blockquote: HTMLBlockquoteAttributes;
    body: DOMAttributes<HTMLBodyElement>;
    br: DOMAttributes<HTMLBRElement>;
    button: HTMLButtonAttributes;
    canvas: HTMLCanvasAttributes;
    caption: DOMAttributes<HTMLTableCaptionElement>;
    cite: DOMAttributes<HTMLElement>;
    code: DOMAttributes<HTMLElement>;
    col: HTMLColAttributes;
    colgroup: HTMLColgroupAttributes;
    data: HTMLDataAttributes;
    datalist: DOMAttributes<HTMLDataListElement>;
    dd: DOMAttributes<HTMLElement>;
    del: HTMLDelAttributes;
    details: HTMLDetailsAttributes;
    dfn: DOMAttributes<HTMLElement>;
    dialog: HTMLDialogAttributes;
    div: DOMAttributes<HTMLDivElement>;
    dl: DOMAttributes<HTMLDListElement>;
    dt: DOMAttributes<HTMLElement>;
    em: DOMAttributes<HTMLElement>;
    embed: HTMLEmbedAttributes;
    fieldset: HTMLFieldsetAttributes;
    figcaption: DOMAttributes<HTMLElement>;
    figure: DOMAttributes<HTMLElement>;
    footer: DOMAttributes<HTMLElement>;
    form: HTMLFormAttributes;
    h1: DOMAttributes<HTMLHeadingElement>;
    h2: DOMAttributes<HTMLHeadingElement>;
    h3: DOMAttributes<HTMLHeadingElement>;
    h4: DOMAttributes<HTMLHeadingElement>;
    h5: DOMAttributes<HTMLHeadingElement>;
    h6: DOMAttributes<HTMLHeadingElement>;
    head: DOMAttributes<HTMLHeadElement>;
    header: DOMAttributes<HTMLElement>;
    hgroup: DOMAttributes<HTMLElement>;
    hr: DOMAttributes<HTMLHRElement>;
    html: HTMLHtmlAttributes;
    i: DOMAttributes<HTMLElement>;
    iframe: HTMLIframeAttributes;
    img: HTMLImageAttributes;
    input: HTMLInputAttributes;
    ins: HTMLInsAttributes;
    kbd: DOMAttributes<HTMLElement>;
    label: HTMLLabelAttributes;
    legend: DOMAttributes<HTMLLegendElement>;
    li: HTMLLiAttributes;
    link: HTMLLinkAttributes;
    main: DOMAttributes<HTMLElement>;
    map: HTMLMapAttributes;
    mark: DOMAttributes<HTMLElement>;
    menu: DOMAttributes<HTMLMenuElement>;
    meta: HTMLMetaAttributes;
    meter: HTMLMeterAttributes;
    nav: DOMAttributes<HTMLElement>;
    noscript: DOMAttributes<HTMLElement>;
    object: HTMLObjectAttributes;
    ol: HTMLOlAttributes;
    optgroup: HTMLOptgroupAttributes;
    option: HTMLOptionAttributes;
    output: HTMLOutputAttributes;
    p: DOMAttributes<HTMLParagraphElement>;
    picture: DOMAttributes<HTMLPictureElement>;
    pre: DOMAttributes<HTMLPreElement>;
    progress: HTMLProgressAttributes;
    q: HTMLQuoteAttributes;
    rp: DOMAttributes<HTMLElement>;
    rt: DOMAttributes<HTMLElement>;
    ruby: DOMAttributes<HTMLElement>;
    s: DOMAttributes<HTMLElement>;
    samp: DOMAttributes<HTMLElement>;
    script: HTMLScriptAttributes;
    search: DOMAttributes<HTMLElement>;
    section: DOMAttributes<HTMLElement>;
    select: HTMLSelectAttributes;
    slot: HTMLSlotAttributes;
    small: DOMAttributes<HTMLElement>;
    source: HTMLSourceAttributes;
    span: DOMAttributes<HTMLSpanElement>;
    strong: DOMAttributes<HTMLElement>;
    style: HTMLStyleAttributes;
    sub: DOMAttributes<HTMLElement>;
    summary: DOMAttributes<HTMLElement>;
    sup: DOMAttributes<HTMLElement>;
    table: HTMLTableAttributes;
    tbody: DOMAttributes<HTMLTableSectionElement>;
    td: HTMLTableCellAttributes;
    template: DOMAttributes<HTMLTemplateElement>;
    textarea: HTMLTextAreaAttributes;
    tfoot: DOMAttributes<HTMLTableSectionElement>;
    th: HTMLTableCellAttributes;
    thead: DOMAttributes<HTMLTableSectionElement>;
    time: HTMLTimeAttributes;
    title: DOMAttributes<HTMLTitleElement>;
    tr: DOMAttributes<HTMLTableRowElement>;
    track: HTMLTrackAttributes;
    u: DOMAttributes<HTMLElement>;
    ul: DOMAttributes<HTMLUListElement>;
    var: DOMAttributes<HTMLElement>;
    video: HTMLVideoAttributes;
    wbr: DOMAttributes<HTMLElement>;

    // SVG Elements (full SVG 2 standard coverage)
    svg: SVGAttributes<SVGSVGElement>;
    animate: SVGAttributes<SVGAnimateElement>;
    animateMotion: SVGAttributes<SVGAnimateMotionElement>;
    animateTransform: SVGAttributes<SVGAnimateTransformElement>;
    circle: SVGAttributes<SVGCircleElement>;
    clipPath: SVGAttributes<SVGClipPathElement>;
    defs: SVGAttributes<SVGDefsElement>;
    desc: SVGAttributes<SVGDescElement>;
    ellipse: SVGAttributes<SVGEllipseElement>;
    feBlend: SVGAttributes<SVGFEBlendElement>;
    feColorMatrix: SVGAttributes<SVGFEColorMatrixElement>;
    feComponentTransfer: SVGAttributes<SVGFEComponentTransferElement>;
    feComposite: SVGAttributes<SVGFECompositeElement>;
    feConvolveMatrix: SVGAttributes<SVGFEConvolveMatrixElement>;
    feDiffuseLighting: SVGAttributes<SVGFEDiffuseLightingElement>;
    feDisplacementMap: SVGAttributes<SVGFEDisplacementMapElement>;
    feDistantLight: SVGAttributes<SVGFEDistantLightElement>;
    feDropShadow: SVGAttributes<SVGFEDropShadowElement>;
    feFlood: SVGAttributes<SVGFEFloodElement>;
    feFuncA: SVGAttributes<SVGFEFuncAElement>;
    feFuncB: SVGAttributes<SVGFEFuncBElement>;
    feFuncG: SVGAttributes<SVGFEFuncGElement>;
    feFuncR: SVGAttributes<SVGFEFuncRElement>;
    feGaussianBlur: SVGAttributes<SVGFEGaussianBlurElement>;
    feImage: SVGAttributes<SVGFEImageElement>;
    feMerge: SVGAttributes<SVGFEMergeElement>;
    feMergeNode: SVGAttributes<SVGFEMergeNodeElement>;
    feMorphology: SVGAttributes<SVGFEMorphologyElement>;
    feOffset: SVGAttributes<SVGFEOffsetElement>;
    fePointLight: SVGAttributes<SVGFEPointLightElement>;
    feSpecularLighting: SVGAttributes<SVGFESpecularLightingElement>;
    feSpotLight: SVGAttributes<SVGFESpotLightElement>;
    feTile: SVGAttributes<SVGFETileElement>;
    feTurbulence: SVGAttributes<SVGFETurbulenceElement>;
    filter: SVGAttributes<SVGFilterElement>;
    foreignObject: SVGAttributes<SVGForeignObjectElement>;
    g: SVGAttributes<SVGGElement>;
    image: SVGAttributes<SVGImageElement>;
    line: SVGAttributes<SVGLineElement>;
    linearGradient: SVGAttributes<SVGLinearGradientElement>;
    marker: SVGAttributes<SVGMarkerElement>;
    mask: SVGAttributes<SVGMaskElement>;
    metadata: SVGAttributes<SVGMetadataElement>;
    mpath: SVGAttributes<SVGMPathElement>;
    path: SVGAttributes<SVGPathElement>;
    pattern: SVGAttributes<SVGPatternElement>;
    polygon: SVGAttributes<SVGPolygonElement>;
    polyline: SVGAttributes<SVGPolylineElement>;
    radialGradient: SVGAttributes<SVGRadialGradientElement>;
    rect: SVGAttributes<SVGRectElement>;
    set: SVGAttributes<SVGSetElement>;
    stop: SVGAttributes<SVGStopElement>;
    switch: SVGAttributes<SVGSwitchElement>;
    symbol: SVGAttributes<SVGSymbolElement>;
    text: SVGAttributes<SVGTextElement>;
    textPath: SVGAttributes<SVGTextPathElement>;
    tspan: SVGAttributes<SVGTSpanElement>;
    use: SVGAttributes<SVGUseElement>;
    view: SVGAttributes<SVGViewElement>;

    // Custom elements / Web Components fallback
    [tagName: string]: DOMAttributes<any>;
  }
}
