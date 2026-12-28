/**
 * Static AST checker for underreact TSX/TS code (single-file vendorable).
 * Requires Node 22.6+ (or Bun) and `oxc-parser` (decoupled from TypeScript version).
 * Usage: node scripts/check-underreact.ts <dir-or-file> [...]
 */
import fs from "node:fs";
import path from "node:path";
import { parseSync, visitorKeys } from "oxc-parser";

export type RuleId =
  | "bare-signal-read-in-jsx"
  | "state-in-reactive-thunk"
  | "write-in-computed"
  | "for-in-signal-thunk"
  | "numeric-style-unit"
  | "text-input-onchange"
  | "svg-camelcase-attr"
  | "react-leftover-prop";

const UNITLESS_CSS_PROPS = new Set([
  "animationIterationCount",
  "aspectRatio",
  "borderImageOutset",
  "borderImageSlice",
  "borderImageWidth",
  "boxFlex",
  "boxFlexGroup",
  "boxOrdinalGroup",
  "columnCount",
  "columns",
  "flex",
  "flexGrow",
  "flexPositive",
  "flexShrink",
  "flexNegative",
  "flexOrder",
  "gridArea",
  "gridRow",
  "gridRowEnd",
  "gridRowSpan",
  "gridRowStart",
  "gridColumn",
  "gridColumnEnd",
  "gridColumnSpan",
  "gridColumnStart",
  "fontWeight",
  "lineClamp",
  "lineHeight",
  "opacity",
  "order",
  "orphans",
  "scale",
  "tabSize",
  "widows",
  "zIndex",
  "zoom",
  "fillOpacity",
  "floodOpacity",
  "stopOpacity",
  "strokeDasharray",
  "strokeDashoffset",
  "strokeMiterlimit",
  "strokeOpacity",
  "strokeWidth",
]);

const TEXT_INPUT_TYPES = new Set([
  "text",
  "search",
  "email",
  "password",
  "url",
  "tel",
  "number",
]);

const SVG_TAGS = new Set([
  "svg",
  "path",
  "circle",
  "rect",
  "line",
  "polyline",
  "polygon",
  "ellipse",
  "g",
  "text",
  "tspan",
  "defs",
  "use",
  "clipPath",
  "mask",
  "linearGradient",
  "radialGradient",
  "stop",
  "pattern",
  "marker",
  "symbol",
  "foreignObject",
  "image",
  "filter",
]);

const SVG_CAMELCASE_ATTRS = new Map<string, string>([
  ["strokeWidth", "stroke-width"],
  ["strokeLinecap", "stroke-linecap"],
  ["strokeLinejoin", "stroke-linejoin"],
  ["strokeDasharray", "stroke-dasharray"],
  ["strokeDashoffset", "stroke-dashoffset"],
  ["strokeMiterlimit", "stroke-miterlimit"],
  ["strokeOpacity", "stroke-opacity"],
  ["fillOpacity", "fill-opacity"],
  ["fillRule", "fill-rule"],
  ["clipRule", "clip-rule"],
  ["clipPath", "clip-path"],
  ["textAnchor", "text-anchor"],
  ["dominantBaseline", "dominant-baseline"],
  ["alignmentBaseline", "alignment-baseline"],
  ["fontFamily", "font-family"],
  ["fontSize", "font-size"],
  ["fontWeight", "font-weight"],
  ["letterSpacing", "letter-spacing"],
  ["stopColor", "stop-color"],
  ["stopOpacity", "stop-opacity"],
  ["vectorEffect", "vector-effect"],
  ["shapeRendering", "shape-rendering"],
  ["pointerEvents", "pointer-events"],
  ["markerStart", "marker-start"],
  ["markerMid", "marker-mid"],
  ["markerEnd", "marker-end"],
]);

const REACT_LEFTOVER_PROPS = new Map<string, string>([
  ["dangerouslySetInnerHTML", "Use `innerHTML` instead of React's `dangerouslySetInnerHTML`."],
  ["defaultValue", "Use `value` instead of React's `defaultValue`."],
  ["defaultChecked", "Use `checked` instead of React's `defaultChecked`."],
]);

const TS_EXPRESSION_WRAPPERS = new Set([
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
  "TSTypeAssertion",
  "TSInstantiationExpression",
]);

export interface Diagnostic {
  rule: RuleId;
  file: string;
  line: number;
  column: number;
  snippet: string;
  message: string;
}

type BindingKind = "snapshot" | "normal";

interface AstNode {
  type: string;
  start: number;
  end: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

function isAstNode(val: unknown): val is AstNode {
  return val !== null && typeof val === "object" && typeof (val as AstNode).type === "string";
}

function forEachChild(node: AstNode, cb: (child: AstNode) => void): void {
  const keys = visitorKeys[node.type];
  if (!keys) return;
  for (const key of keys) {
    const val = node[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (isAstNode(item)) cb(item);
      }
    } else if (isAstNode(val)) {
      cb(val);
    }
  }
}

function isPureTsTypeNode(node: AstNode): boolean {
  return node.type.startsWith("TS") && !TS_EXPRESSION_WRAPPERS.has(node.type);
}

function isIntrinsicTagName(tagName: string): boolean {
  return /^[a-z]/.test(tagName);
}

function isFunctionBoundary(node: AstNode): boolean {
  return (
    node.type === "ArrowFunctionExpression" ||
    node.type === "FunctionExpression" ||
    node.type === "FunctionDeclaration"
  );
}

function isJsxBoundary(node: AstNode): boolean {
  return node.type === "JSXElement" || node.type === "JSXFragment";
}

function unwrapParens(node: AstNode): AstNode {
  let cur = node;
  while (cur.type === "ParenthesizedExpression") {
    cur = cur.expression as AstNode;
  }
  return cur;
}

function getNonZeroNumericLiteral(expr: AstNode): string | null {
  const unwrapped = unwrapParens(expr);
  if (unwrapped.type === "Literal" && typeof unwrapped.value === "number") {
    return unwrapped.value === 0 ? null : String(unwrapped.raw ?? unwrapped.value);
  }
  if (
    unwrapped.type === "UnaryExpression" &&
    (unwrapped.operator === "-" || unwrapped.operator === "+") &&
    unwrapped.argument?.type === "Literal" &&
    typeof unwrapped.argument.value === "number"
  ) {
    return unwrapped.argument.value === 0
      ? null
      : `${unwrapped.operator}${String(unwrapped.argument.raw ?? unwrapped.argument.value)}`;
  }
  return null;
}

function getPropertyNameText(prop: AstNode, src: string): string | null {
  if (prop.computed) return null;
  const key = prop.key as AstNode;
  if (key.type === "Identifier") return key.name as string;
  if (key.type === "Literal") return String(key.value);
  return src.slice(key.start, key.end);
}

function isBareSignalReadCall(node: AstNode): "get" | "read" | null {
  if (node.type !== "CallExpression") return null;
  const callee = node.callee as AstNode;
  const args = node.arguments as AstNode[];
  if (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.property?.type === "Identifier" &&
    callee.property.name === "get" &&
    args.length === 0
  ) {
    return "get";
  }
  if (callee.type === "Identifier" && callee.name === "read" && args.length === 1) {
    return "read";
  }
  return null;
}

function exprContainsEagerSignalRead(node: AstNode): boolean {
  if (isJsxBoundary(node) || isPureTsTypeNode(node)) return false;

  if (node.type === "CallExpression") {
    const callee = unwrapParens(node.callee as AstNode);
    if (callee.type === "ArrowFunctionExpression" || callee.type === "FunctionExpression") {
      if (exprContainsEagerSignalRead(callee.body as AstNode)) return true;
      return (node.arguments as AstNode[]).some((arg) => exprContainsEagerSignalRead(arg));
    }
  }

  if (isFunctionBoundary(node)) return false;
  if (isBareSignalReadCall(node) !== null) return true;

  let found = false;
  forEachChild(node, (child) => {
    if (!found && exprContainsEagerSignalRead(child)) {
      found = true;
    }
  });
  return found;
}

function isValueReferenceIdentifier(node: AstNode, parent: AstNode | null): boolean {
  if (!parent) return true;
  if (parent.type === "MemberExpression" && !parent.computed && parent.property === node) {
    return false;
  }
  if (parent.type === "Property" && !parent.computed && parent.key === node) {
    return false;
  }
  if (parent.type === "VariableDeclarator" && parent.id === node) return false;
  if (
    (parent.type === "FunctionDeclaration" || parent.type === "FunctionExpression") &&
    parent.id === node
  ) {
    return false;
  }
  if (parent.type === "LabeledStatement" && parent.label === node) return false;
  if (parent.type === "BreakStatement" || parent.type === "ContinueStatement") return false;
  if (isPureTsTypeNode(parent)) return false;
  return true;
}

function extractIgnoredRules(lineText: string): Set<string> | "all" | null {
  const match = lineText.match(
    /(?:\/\/|\/\*)\s*underreact-ignore(?:\s+([a-z0-9-]+(?:\s*,\s*[a-z0-9-]+)*))?/i,
  );
  if (!match) return null;
  if (!match[1]) return "all";
  return new Set(
    match[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

function isCommentOnlyLine(lineText: string): boolean {
  const trimmed = lineText.trim();
  return trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("{/*");
}

function isSuppressed(lines: string[], lineNumber: number, rule: RuleId): boolean {
  const currentLine = lines[lineNumber - 1];
  if (currentLine) {
    const ignored = extractIgnoredRules(currentLine);
    if (ignored === "all" || (ignored && ignored.has(rule))) return true;
  }
  const prevLine = lines[lineNumber - 2];
  if (prevLine && isCommentOnlyLine(prevLine)) {
    const ignored = extractIgnoredRules(prevLine);
    if (ignored === "all" || (ignored && ignored.has(rule))) return true;
  }
  return false;
}

function collectBindingNames(pattern: AstNode | null | undefined, out: string[]): void {
  if (!pattern) return;
  switch (pattern.type) {
    case "Identifier":
      out.push(pattern.name as string);
      return;
    case "AssignmentPattern":
      collectBindingNames(pattern.left as AstNode, out);
      return;
    case "RestElement":
      collectBindingNames(pattern.argument as AstNode, out);
      return;
    case "ObjectPattern":
      for (const prop of pattern.properties as AstNode[]) {
        if (prop.type === "RestElement") {
          collectBindingNames(prop.argument as AstNode, out);
        } else if (prop.type === "Property") {
          collectBindingNames(prop.value as AstNode, out);
        }
      }
      return;
    case "ArrayPattern":
      for (const el of pattern.elements as Array<AstNode | null>) {
        if (el) collectBindingNames(el, out);
      }
      return;
  }
}

function buildLineStarts(src: string): number[] {
  const starts = [0];
  for (let i = 0; i < src.length; i += 1) {
    if (src.charCodeAt(i) === 10) {
      starts.push(i + 1);
    }
  }
  return starts;
}

function getLineAndColumn(lineStarts: number[], offset: number): { line: number; column: number } {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lineStarts[mid] <= offset) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const lineIdx = Math.max(0, hi);
  return {
    line: lineIdx + 1,
    column: offset - lineStarts[lineIdx] + 1,
  };
}

export function checkSource(src: string, file = "<memory>.tsx"): Diagnostic[] {
  const lang = file.endsWith(".ts") ? "ts" : "tsx";
  const parsed = parseSync(file, src, { lang, preserveParens: true });
  const program = parsed.program as unknown as AstNode;
  const lines = src.split(/\r?\n/);
  const lineStarts = buildLineStarts(src);
  const diagnostics: Diagnostic[] = [];
  const scopes: Array<Map<string, BindingKind>> = [new Map()];

  function getText(node: AstNode): string {
    return src.slice(node.start, node.end);
  }

  function pushScope(): void {
    scopes.push(new Map());
  }

  function popScope(): void {
    scopes.pop();
  }

  function setBinding(name: string, kind: BindingKind): void {
    scopes[scopes.length - 1].set(name, kind);
  }

  function lookupBinding(name: string): BindingKind | undefined {
    for (let i = scopes.length - 1; i >= 0; i -= 1) {
      const found = scopes[i].get(name);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  function report(rule: RuleId, node: AstNode, snippet: string, message: string): void {
    const { line, column } = getLineAndColumn(lineStarts, node.start);
    if (isSuppressed(lines, line, rule)) return;
    diagnostics.push({
      rule,
      file,
      line,
      column,
      snippet,
      message,
    });
  }

  function scanTopLevelExpr(node: AstNode, parent: AstNode | null, exprText: string): void {
    if (isJsxBoundary(node) || isPureTsTypeNode(node)) return;

    // Immediately-invoked function expressions (IIFEs) execute eagerly on mount,
    // so scan inside their body instead of treating them as deferred thunks.
    if (node.type === "CallExpression") {
      const callee = unwrapParens(node.callee as AstNode);
      if (callee.type === "ArrowFunctionExpression" || callee.type === "FunctionExpression") {
        scanTopLevelExpr(callee.body as AstNode, callee, exprText);
        for (const arg of node.arguments as AstNode[]) {
          scanTopLevelExpr(arg, node, exprText);
        }
        return;
      }
    }

    if (isFunctionBoundary(node)) return;

    const bareRead = isBareSignalReadCall(node);
    if (bareRead === "get") {
      report(
        "bare-signal-read-in-jsx",
        node,
        `{${exprText}}`,
        "Bare `.get()` in JSX will not update. Use `{sig}` or `{() => ...}`.",
      );
      return;
    }
    if (bareRead === "read") {
      report(
        "bare-signal-read-in-jsx",
        node,
        `{${exprText}}`,
        "Bare `read()` in JSX will not update. Use `{sig}` or `{() => read(...)}`.",
      );
      return;
    }

    if (
      node.type === "Identifier" &&
      isValueReferenceIdentifier(node, parent) &&
      lookupBinding(node.name as string) === "snapshot"
    ) {
      report(
        "bare-signal-read-in-jsx",
        node,
        `{${exprText}}`,
        `\`${node.name}\` was snapshotted from a signal outside a reactive thunk and will not update in JSX. Read the signal inside \`{() => ...}\` or pass the signal directly.`,
      );
      return;
    }

    forEachChild(node, (child) => scanTopLevelExpr(child, node, exprText));
  }

  function scanWriteInComputed(node: AstNode): void {
    if (isPureTsTypeNode(node)) return;
    if (node.type === "CallExpression") {
      const callee = unwrapParens(node.callee as AstNode);
      if (callee.type === "ArrowFunctionExpression" || callee.type === "FunctionExpression") {
        scanWriteInComputed(callee.body as AstNode);
        for (const arg of node.arguments as AstNode[]) {
          scanWriteInComputed(arg);
        }
        return;
      }
      if (
        callee.type === "MemberExpression" &&
        !callee.computed &&
        callee.property?.type === "Identifier" &&
        (callee.property.name === "set" || callee.property.name === "update") &&
        (node.arguments as AstNode[]).length === 1
      ) {
        report(
          "write-in-computed",
          node,
          getText(node).trim(),
          `Writing to a signal with \`.${callee.property.name}()\` inside \`computed()\` is forbidden. Keep \`computed()\` pure and perform writes in \`ctx.watch()\` or event handlers.`,
        );
        return;
      }
    }

    if (isFunctionBoundary(node)) return;
    forEachChild(node, scanWriteInComputed);
  }

  function registerParams(fn: AstNode): void {
    const params = fn.params as AstNode[] | undefined;
    if (!params) return;
    for (const param of params) {
      const names: string[] = [];
      collectBindingNames(param, names);
      for (const n of names) {
        setBinding(n, "normal");
      }
    }
  }

  function scanForInSignalThunk(thunkBody: AstNode): void {
    const eagerGets = new Map<string, AstNode>();
    const snapshotAliases = new Map<string, string>();
    const forEachAttrs: Array<{ attr: AstNode; expr: AstNode }> = [];

    function collect(node: AstNode): void {
      if (isPureTsTypeNode(node)) return;

      if (node.type === "CallExpression") {
        const callee = unwrapParens(node.callee as AstNode);
        if (callee.type === "ArrowFunctionExpression" || callee.type === "FunctionExpression") {
          collect(callee.body as AstNode);
          for (const arg of node.arguments as AstNode[]) collect(arg);
          return;
        }
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.property?.type === "Identifier" &&
          callee.property.name === "get" &&
          (node.arguments as AstNode[]).length === 0
        ) {
          const receiver = getText(callee.object as AstNode).trim();
          if (receiver && !eagerGets.has(receiver)) {
            eagerGets.set(receiver, node);
          }
        }
      }

      if (isFunctionBoundary(node)) return;

      if (node.type === "VariableDeclarator" && node.init) {
        const init = unwrapParens(node.init as AstNode);
        if (
          node.id?.type === "Identifier" &&
          init.type === "CallExpression" &&
          init.callee?.type === "MemberExpression" &&
          !init.callee.computed &&
          init.callee.property?.type === "Identifier" &&
          init.callee.property.name === "get" &&
          (init.arguments as AstNode[]).length === 0
        ) {
          const receiver = getText(init.callee.object as AstNode).trim();
          if (receiver) {
            snapshotAliases.set(node.id.name as string, receiver);
          }
        }
      }

      if (node.type === "JSXOpeningElement" && getText(node.name as AstNode) === "For") {
        for (const prop of node.attributes as AstNode[]) {
          if (
            prop.type === "JSXAttribute" &&
            getText(prop.name as AstNode) === "each" &&
            prop.value?.type === "JSXExpressionContainer" &&
            prop.value.expression &&
            prop.value.expression.type !== "JSXEmptyExpression"
          ) {
            forEachAttrs.push({ attr: prop, expr: prop.value.expression as AstNode });
          }
        }
      }

      forEachChild(node, collect);
    }

    collect(thunkBody);
    if (eagerGets.size === 0 || forEachAttrs.length === 0) return;

    function findReferencedSignal(expr: AstNode): string | null {
      const unwrapped = unwrapParens(expr);
      const exprText = getText(unwrapped).trim();
      if (eagerGets.has(exprText)) return exprText;
      if (unwrapped.type === "Identifier" && snapshotAliases.has(unwrapped.name as string)) {
        return snapshotAliases.get(unwrapped.name as string)!;
      }
      let matched: string | null = null;
      function walkExpr(n: AstNode): void {
        if (matched || isPureTsTypeNode(n)) return;
        if (
          n.type === "CallExpression" &&
          n.callee?.type === "MemberExpression" &&
          !n.callee.computed &&
          n.callee.property?.type === "Identifier" &&
          n.callee.property.name === "get" &&
          (n.arguments as AstNode[]).length === 0
        ) {
          const recv = getText(n.callee.object as AstNode).trim();
          if (eagerGets.has(recv)) {
            matched = recv;
            return;
          }
        }
        forEachChild(n, walkExpr);
      }
      walkExpr(unwrapped);
      return matched;
    }

    for (const { attr, expr } of forEachAttrs) {
      const matchedSignal = findReferencedSignal(expr);
      if (matchedSignal) {
        report(
          "for-in-signal-thunk",
          attr,
          getText(attr).trim(),
          `Outer JSX thunk reads \`${matchedSignal}.get()\` while rendering \`<For ${getText(attr).trim()}>\`, which tears down and remounts every row on every update. Derive a primitive \`computed()\` guard (e.g. \`computed(() => ${matchedSignal}.get().length > 0)\`) for the outer branch instead.`,
        );
      }
    }
  }

  function scanStyleValueForNumericUnit(propName: string, valueExpr: AstNode): void {
    const unwrapped = unwrapParens(valueExpr);
    const literal = getNonZeroNumericLiteral(unwrapped);
    if (literal !== null) {
      report(
        "numeric-style-unit",
        unwrapped,
        `${propName}: ${literal}`,
        `Numeric style value \`${propName}: ${literal}\` has no implicit \`px\` unit in underreact. Use a string with explicit units (e.g. \`"${literal}px"\`).`,
      );
      return;
    }
    if (unwrapped.type === "ConditionalExpression") {
      scanStyleValueForNumericUnit(propName, unwrapped.consequent as AstNode);
      scanStyleValueForNumericUnit(propName, unwrapped.alternate as AstNode);
    }
  }

  function scanStyleObjectLiteral(obj: AstNode): void {
    for (const prop of obj.properties as AstNode[]) {
      if (prop.type !== "Property" || prop.kind !== "init" || prop.method) continue;
      const propName = getPropertyNameText(prop, src);
      if (!propName || propName.startsWith("--") || UNITLESS_CSS_PROPS.has(propName)) {
        continue;
      }
      scanStyleValueForNumericUnit(propName, prop.value as AstNode);
    }
  }

  function scanStyleExpr(expr: AstNode): void {
    const unwrapped = unwrapParens(expr);
    if (unwrapped.type === "ObjectExpression") {
      scanStyleObjectLiteral(unwrapped);
      return;
    }
    if (unwrapped.type === "ArrowFunctionExpression" || unwrapped.type === "FunctionExpression") {
      if (unwrapped.body?.type !== "BlockStatement") {
        scanStyleExpr(unwrapped.body as AstNode);
      }
      return;
    }
    if (unwrapped.type === "ConditionalExpression") {
      scanStyleExpr(unwrapped.consequent as AstNode);
      scanStyleExpr(unwrapped.alternate as AstNode);
    }
  }

  function visit(node: AstNode, parent: AstNode | null, inReactiveThunk: boolean): void {
    if (isPureTsTypeNode(node)) return;

    // Track lexical variable declarations so we can detect snapshot reads
    // (`const v = sig.get(); return <div>{v}</div>`) and shadowing.
    if (node.type === "VariableDeclarator") {
      if (node.init) {
        visit(node.init as AstNode, node, inReactiveThunk);
      }
      const names: string[] = [];
      collectBindingNames(node.id as AstNode, names);
      const isSnapshot =
        !inReactiveThunk &&
        node.init != null &&
        exprContainsEagerSignalRead(node.init as AstNode);
      for (const n of names) {
        setBinding(n, isSnapshot ? "snapshot" : "normal");
      }
      return;
    }

    // Rule: state-in-reactive-thunk (`signal()` / `computed()` inside `{() => ...}`)
    if (
      inReactiveThunk &&
      node.type === "CallExpression" &&
      node.callee?.type === "Identifier" &&
      (node.callee.name === "signal" || node.callee.name === "computed") &&
      lookupBinding(node.callee.name as string) === undefined
    ) {
      report(
        "state-in-reactive-thunk",
        node,
        getText(node).trim(),
        `Creating \`${node.callee.name}()\` inside a reactive JSX thunk recreates state on every update. Move it to component setup scope.`,
      );
    }

    // Rule: write-in-computed (`.set(x)` / `.update(fn)` inside `computed(() => ...)`)
    if (
      node.type === "CallExpression" &&
      node.callee?.type === "Identifier" &&
      node.callee.name === "computed" &&
      (node.arguments as AstNode[]).length >= 1 &&
      lookupBinding("computed") === undefined
    ) {
      const arg0 = unwrapParens((node.arguments as AstNode[])[0]);
      if (arg0.type === "ArrowFunctionExpression" || arg0.type === "FunctionExpression") {
        scanWriteInComputed(arg0.body as AstNode);
      }
    }

    function visitJsxChildExpr(expr: AstNode, exprParent: AstNode): boolean {
      const unwrapped = unwrapParens(expr);
      if (
        (unwrapped.type === "ArrowFunctionExpression" || unwrapped.type === "FunctionExpression") &&
        (unwrapped.params as AstNode[]).length === 0
      ) {
        scanForInSignalThunk(unwrapped.body as AstNode);
        pushScope();
        visit(unwrapped.body as AstNode, unwrapped, true);
        popScope();
        return true;
      }
      if (unwrapped.type === "ConditionalExpression") {
        visit(unwrapped.test as AstNode, unwrapped, inReactiveThunk);
        if (!visitJsxChildExpr(unwrapped.consequent as AstNode, unwrapped)) {
          visit(unwrapped.consequent as AstNode, unwrapped, inReactiveThunk);
        }
        if (!visitJsxChildExpr(unwrapped.alternate as AstNode, unwrapped)) {
          visit(unwrapped.alternate as AstNode, unwrapped, inReactiveThunk);
        }
        return true;
      }
      if (
        unwrapped.type === "LogicalExpression" &&
        (unwrapped.operator === "&&" || unwrapped.operator === "||" || unwrapped.operator === "??")
      ) {
        visit(unwrapped.left as AstNode, unwrapped, inReactiveThunk);
        if (!visitJsxChildExpr(unwrapped.right as AstNode, unwrapped)) {
          visit(unwrapped.right as AstNode, unwrapped, inReactiveThunk);
        }
        return true;
      }
      void exprParent;
      return false;
    }

    if (node.type === "JSXOpeningElement") {
      const tagName = getText(node.name as AstNode);
      if (isIntrinsicTagName(tagName)) {
        const isSvgTag = SVG_TAGS.has(tagName);
        const attributes = node.attributes as AstNode[];
        let inputType: string | "dynamic" | null = null;
        if (tagName === "input") {
          for (const prop of attributes) {
            if (prop.type !== "JSXAttribute" || getText(prop.name as AstNode) !== "type") {
              continue;
            }
            if (!prop.value) {
              inputType = null;
            } else if (prop.value.type === "Literal" && typeof prop.value.value === "string") {
              inputType = prop.value.value.toLowerCase();
            } else if (
              prop.value.type === "JSXExpressionContainer" &&
              prop.value.expression?.type !== "JSXEmptyExpression"
            ) {
              const inner = unwrapParens(prop.value.expression as AstNode);
              if (inner.type === "Literal" && typeof inner.value === "string") {
                inputType = inner.value.toLowerCase();
              } else {
                inputType = "dynamic";
              }
            } else {
              inputType = "dynamic";
            }
          }
        }

        for (const prop of attributes) {
          if (prop.type !== "JSXAttribute") continue;
          const attrName = getText(prop.name as AstNode);

          const leftoverMsg = REACT_LEFTOVER_PROPS.get(attrName);
          if (leftoverMsg) {
            report("react-leftover-prop", prop.name as AstNode, getText(prop).trim(), leftoverMsg);
          }

          if (isSvgTag) {
            const kebab = SVG_CAMELCASE_ATTRS.get(attrName);
            if (kebab) {
              report(
                "svg-camelcase-attr",
                prop.name as AstNode,
                getText(prop).trim(),
                `SVG attribute \`${attrName}\` is React camelCase and will be ignored by the DOM. Use \`${kebab}\` instead.`,
              );
            }
          }

          if (attrName === "onChange") {
            if (
              tagName === "textarea" ||
              (tagName === "input" &&
                inputType !== "dynamic" &&
                (inputType === null || TEXT_INPUT_TYPES.has(inputType)))
            ) {
              report(
                "text-input-onchange",
                prop.name as AstNode,
                getText(prop).trim(),
                `Use \`onInput\` instead of \`onChange\` for live text updates on \`<${tagName}>\` (\`onChange\` only fires on blur).`,
              );
            }
          }

          if (
            attrName === "style" &&
            prop.value?.type === "JSXExpressionContainer" &&
            prop.value.expression?.type !== "JSXEmptyExpression"
          ) {
            scanStyleExpr(prop.value.expression as AstNode);
          }
        }
      }
    }

    if (
      node.type === "JSXExpressionContainer" &&
      node.expression &&
      node.expression.type !== "JSXEmptyExpression"
    ) {
      const expr = node.expression as AstNode;
      const attrName = parent?.type === "JSXAttribute" ? getText(parent.name as AstNode) : "";
      const isEventOrRef =
        attrName === "ref" || (attrName.startsWith("on") && attrName.length > 2);

      if (!inReactiveThunk) {
        scanTopLevelExpr(expr, node, getText(expr).trim());
      }

      if (!isEventOrRef && visitJsxChildExpr(expr, node)) {
        return;
      }
    }

    if (node.type === "JSXSpreadAttribute" && node.argument) {
      if (!inReactiveThunk) {
        scanTopLevelExpr(node.argument as AstNode, node, getText(node.argument as AstNode).trim());
      }
    }

    if (node.type === "ReturnStatement" && node.argument) {
      const unwrapped = unwrapParens(node.argument as AstNode);
      if (
        (unwrapped.type === "ArrowFunctionExpression" || unwrapped.type === "FunctionExpression") &&
        (unwrapped.params as AstNode[]).length === 0
      ) {
        pushScope();
        visit(unwrapped.body as AstNode, unwrapped, true);
        popScope();
        return;
      }
    }

    // Any nested non-IIFE function boundary creates a new lexical scope and
    // resets inReactiveThunk unless entered as a zero-arg JSX reactive thunk above.
    if (isFunctionBoundary(node)) {
      pushScope();
      registerParams(node);
      if (node.type === "ArrowFunctionExpression" && node.body?.type !== "BlockStatement") {
        const unwrappedBody = unwrapParens(node.body as AstNode);
        if (
          (unwrappedBody.type === "ArrowFunctionExpression" ||
            unwrappedBody.type === "FunctionExpression") &&
          (unwrappedBody.params as AstNode[]).length === 0
        ) {
          pushScope();
          visit(unwrappedBody.body as AstNode, unwrappedBody, true);
          popScope();
          popScope();
          return;
        }
      }
      forEachChild(node, (child) => visit(child, node, false));
      popScope();
      return;
    }

    if (node.type === "BlockStatement") {
      pushScope();
      forEachChild(node, (child) => visit(child, node, inReactiveThunk));
      popScope();
      return;
    }

    forEachChild(node, (child) => visit(child, node, inReactiveThunk));
  }

  visit(program, null, false);
  return diagnostics;
}

function collectTsx(target: string, out: string[]): void {
  const st = fs.statSync(target);
  if (st.isFile() && (target.endsWith(".tsx") || target.endsWith(".ts"))) out.push(target);
  else if (st.isDirectory()) {
    for (const e of fs.readdirSync(target)) {
      if (e !== "node_modules" && e !== "dist") collectTsx(path.join(target, e), out);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files: string[] = [];
  const targets = process.argv.slice(2).length ? process.argv.slice(2) : ["src", "examples"];
  for (const t of targets) if (fs.existsSync(t)) collectTsx(t, files);
  const all = files.flatMap((f) => checkSource(fs.readFileSync(f, "utf8"), f));
  for (const d of all) {
    console.error(`${d.file}:${d.line}:${d.column} [${d.rule}] - ${d.message}\n  ${d.snippet}`);
  }
  process.exit(all.length > 0 ? 1 : 0);
}
