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
  | "redundant-branch-signal-read"
  | "watch-new-container"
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

function unwrapExpr(node: AstNode): AstNode {
  let cur = node;
  while (
    cur.type === "ParenthesizedExpression" ||
    TS_EXPRESSION_WRAPPERS.has(cur.type)
  ) {
    cur = cur.expression as AstNode;
  }
  return cur;
}

function isZeroArgFunction(node: AstNode): boolean {
  return (
    (node.type === "ArrowFunctionExpression" || node.type === "FunctionExpression") &&
    (node.params as AstNode[]).length === 0
  );
}

function getRootIdentifierName(expr: AstNode): string | null {
  let cur = unwrapExpr(expr);
  while (cur.type === "MemberExpression" || cur.type === "ChainExpression") {
    cur =
      cur.type === "ChainExpression"
        ? unwrapExpr(cur.expression as AstNode)
        : unwrapExpr(cur.object as AstNode);
  }
  return cur.type === "Identifier" ? (cur.name as string) : null;
}

function isEventOrRefAttr(attrName: string): boolean {
  return attrName === "ref" || (attrName.startsWith("on") && attrName.length > 2);
}

function isCtxReceiver(node: AstNode): boolean {
  const cur = unwrapExpr(node);
  if (cur.type === "Identifier") {
    const name = cur.name as string;
    return name === "ctx" || name.endsWith("Ctx");
  }
  if (cur.type === "MemberExpression" && !cur.computed && cur.property?.type === "Identifier") {
    const name = cur.property.name as string;
    return name === "ctx" || name.endsWith("Ctx");
  }
  return false;
}

function isSimpleMemberChain(node: AstNode): boolean {
  const cur = unwrapExpr(node);
  if (cur.type === "Identifier") return true;
  if (cur.type === "MemberExpression") {
    return !cur.computed && isSimpleMemberChain(cur.object as AstNode);
  }
  return false;
}

function isBareWatchElement(node: AstNode): boolean {
  const cur = unwrapExpr(node);
  if (cur.type === "Literal" || isSimpleMemberChain(cur)) return true;
  if (cur.type === "CallExpression") {
    const callee = unwrapExpr(cur.callee as AstNode);
    const args = cur.arguments as AstNode[];
    if (
      callee.type === "MemberExpression" &&
      !callee.computed &&
      callee.property?.type === "Identifier" &&
      (callee.property.name === "get" || callee.property.name === "peek") &&
      args.length === 0
    ) {
      // Bare `sig.get()` or `props.sig.get()` (no intermediate call in receiver)
      return isSimpleMemberChain(callee.object as AstNode);
    }
  }
  return false;
}

function containerHasDerivedElement(container: AstNode): boolean {
  if (container.type === "ArrayExpression") {
    const elements = container.elements as Array<AstNode | null>;
    if (elements.length === 0) return false;
    for (const el of elements) {
      if (!el) continue;
      if (el.type === "SpreadElement") return true;
      if (!isBareWatchElement(el)) return true;
    }
    return false;
  }
  if (container.type === "ObjectExpression") {
    const props = container.properties as AstNode[];
    if (props.length === 0) return false;
    for (const prop of props) {
      if (prop.type === "SpreadElement") return true;
      if (prop.type === "Property" && !prop.method && prop.kind === "init") {
        if (!isBareWatchElement(prop.value as AstNode)) return true;
      }
    }
    return false;
  }
  return false;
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
  const fnScopes: Array<Map<string, AstNode | null>> = [new Map()];
  const scannedBranchFns = new Set<AstNode>();
  const reportedRedundantNodes = new Set<AstNode>();

  function getText(node: AstNode): string {
    return src.slice(node.start, node.end);
  }

  function pushScope(): void {
    scopes.push(new Map());
    fnScopes.push(new Map());
  }

  function popScope(): void {
    scopes.pop();
    fnScopes.pop();
  }

  function setBinding(name: string, kind: BindingKind): void {
    scopes[scopes.length - 1].set(name, kind);
  }

  function setZeroArgFn(name: string, fnNode: AstNode | null): void {
    fnScopes[fnScopes.length - 1].set(name, fnNode);
  }

  function lookupZeroArgFn(name: string): AstNode | null {
    for (let i = fnScopes.length - 1; i >= 0; i -= 1) {
      if (fnScopes[i].has(name)) {
        return fnScopes[i].get(name) ?? null;
      }
    }
    return null;
  }

  function hoistFunctionDecls(body: AstNode[] | undefined): void {
    if (!body) return;
    for (const stmt of body) {
      if (stmt.type === "FunctionDeclaration" && stmt.id?.type === "Identifier") {
        const name = stmt.id.name as string;
        if ((stmt.params as AstNode[]).length === 0) {
          setZeroArgFn(name, stmt);
        } else {
          setZeroArgFn(name, null);
        }
      }
    }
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
        setZeroArgFn(n, null);
      }
    }
  }

  interface EagerReadInfo {
    node: AstNode;
    kind: "get" | "read";
    rootId: string | null;
  }

  function extractSignalRead(
    node: AstNode,
    readShadowed: boolean,
  ): { target: string; kind: "get" | "read"; rootId: string | null } | null {
    if (node.type !== "CallExpression") return null;
    const callee = unwrapParens(node.callee as AstNode);
    const args = node.arguments as AstNode[];
    if (
      callee.type === "MemberExpression" &&
      !callee.computed &&
      callee.property?.type === "Identifier" &&
      callee.property.name === "get" &&
      args.length === 0
    ) {
      const obj = unwrapExpr(callee.object as AstNode);
      const target = getText(obj).trim();
      return target ? { target, kind: "get", rootId: getRootIdentifierName(obj) } : null;
    }
    if (
      !readShadowed &&
      callee.type === "Identifier" &&
      callee.name === "read" &&
      args.length === 1
    ) {
      const arg = unwrapExpr(args[0]);
      const target = getText(arg).trim();
      return target ? { target, kind: "read", rootId: getRootIdentifierName(arg) } : null;
    }
    return null;
  }

  function collectScopeBindings(node: AstNode, out: Set<string>): void {
    if (node.type === "VariableDeclarator") {
      const names: string[] = [];
      collectBindingNames(node.id as AstNode, names);
      for (const n of names) out.add(n);
    } else if (node.type === "FunctionDeclaration" && node.id?.type === "Identifier") {
      out.add(node.id.name as string);
    }
  }

  function collectOuterEagerReads(
    thunkBody: AstNode,
    initialReadShadowed: boolean,
  ): {
    eagerReads: Map<string, EagerReadInfo>;
    snapshotAliases: Map<string, string>;
  } {
    const eagerReads = new Map<string, EagerReadInfo>();
    const snapshotAliases = new Map<string, string>();

    function walk(node: AstNode, localShadowed: Set<string>): void {
      if (isPureTsTypeNode(node)) return;
      const readShadowed = initialReadShadowed || localShadowed.has("read");

      if (node.type === "CallExpression") {
        const callee = unwrapParens(node.callee as AstNode);
        if (callee.type === "ArrowFunctionExpression" || callee.type === "FunctionExpression") {
          const iifeShadowed = new Set(localShadowed);
          for (const p of callee.params as AstNode[]) {
            const names: string[] = [];
            collectBindingNames(p, names);
            for (const n of names) iifeShadowed.add(n);
          }
          walk(callee.body as AstNode, iifeShadowed);
          for (const arg of node.arguments as AstNode[]) walk(arg, localShadowed);
          return;
        }
        const sigRead = extractSignalRead(node, readShadowed);
        if (sigRead && (!sigRead.rootId || !localShadowed.has(sigRead.rootId))) {
          if (!eagerReads.has(sigRead.target)) {
            eagerReads.set(sigRead.target, {
              node,
              kind: sigRead.kind,
              rootId: sigRead.rootId,
            });
          }
        }
      }

      if (isFunctionBoundary(node)) return;

      if (node.type === "VariableDeclarator" && node.init) {
        walk(node.init as AstNode, localShadowed);
        const init = unwrapExpr(node.init as AstNode);
        const sigRead = extractSignalRead(init, readShadowed);
        if (
          node.id?.type === "Identifier" &&
          sigRead &&
          (!sigRead.rootId || !localShadowed.has(sigRead.rootId))
        ) {
          snapshotAliases.set(node.id.name as string, sigRead.target);
        }
        collectScopeBindings(node, localShadowed);
        return;
      }

      if (node.type === "BlockStatement") {
        const blockShadowed = new Set(localShadowed);
        for (const stmt of node.body as AstNode[]) {
          if (stmt.type === "FunctionDeclaration" && stmt.id?.type === "Identifier") {
            blockShadowed.add(stmt.id.name as string);
          }
        }
        for (const stmt of node.body as AstNode[]) {
          walk(stmt, blockShadowed);
        }
        return;
      }

      forEachChild(node, (child) => walk(child, localShadowed));
    }

    walk(thunkBody, new Set());
    return { eagerReads, snapshotAliases };
  }

  function scanForInSignalThunk(thunkBody: AstNode): void {
    const initialReadShadowed = lookupBinding("read") !== undefined;
    const { eagerReads, snapshotAliases } = collectOuterEagerReads(thunkBody, initialReadShadowed);
    if (eagerReads.size === 0) return;

    const forEachAttrs: Array<{ attr: AstNode; expr: AstNode; shadowed: Set<string> }> = [];

    function collectForAttrs(
      node: AstNode,
      parent: AstNode | null,
      shadowed: Set<string>,
      isNestedScope: boolean,
    ): void {
      if (isPureTsTypeNode(node)) return;

      if (node.type === "JSXOpeningElement" && getText(node.name as AstNode) === "For") {
        for (const prop of node.attributes as AstNode[]) {
          if (
            prop.type === "JSXAttribute" &&
            getText(prop.name as AstNode) === "each" &&
            prop.value?.type === "JSXExpressionContainer" &&
            prop.value.expression &&
            prop.value.expression.type !== "JSXEmptyExpression"
          ) {
            forEachAttrs.push({
              attr: prop,
              expr: prop.value.expression as AstNode,
              shadowed: new Set(shadowed),
            });
          }
        }
        return;
      }

      // Skip JSX attribute expressions (on*, ref, prop thunks) — only traverse JSX children.
      if (node.type === "JSXAttribute") return;

      // Traverse into nested zero-arg JSX child thunks while respecting shadowing.
      if (
        node.type === "JSXExpressionContainer" &&
        (parent?.type === "JSXElement" || parent?.type === "JSXFragment") &&
        node.expression &&
        node.expression.type !== "JSXEmptyExpression"
      ) {
        function walkChildExpr(expr: AstNode, curShadowed: Set<string>): void {
          const unwrapped = unwrapExpr(expr);
          if (isZeroArgFunction(unwrapped)) {
            collectForAttrs(unwrapped.body as AstNode, unwrapped, new Set(curShadowed), true);
            return;
          }
          if (unwrapped.type === "ConditionalExpression") {
            walkChildExpr(unwrapped.consequent as AstNode, curShadowed);
            walkChildExpr(unwrapped.alternate as AstNode, curShadowed);
            return;
          }
          if (
            unwrapped.type === "LogicalExpression" &&
            (unwrapped.operator === "&&" ||
              unwrapped.operator === "||" ||
              unwrapped.operator === "??")
          ) {
            walkChildExpr(unwrapped.right as AstNode, curShadowed);
            return;
          }
          collectForAttrs(unwrapped, node, curShadowed, isNestedScope);
        }
        walkChildExpr(node.expression as AstNode, shadowed);
        return;
      }

      if (node.type === "CallExpression") {
        const callee = unwrapParens(node.callee as AstNode);
        if (callee.type === "ArrowFunctionExpression" || callee.type === "FunctionExpression") {
          const iifeShadowed = new Set(shadowed);
          for (const p of callee.params as AstNode[]) {
            const names: string[] = [];
            collectBindingNames(p, names);
            for (const n of names) iifeShadowed.add(n);
          }
          collectForAttrs(callee.body as AstNode, callee, iifeShadowed, true);
          return;
        }
      }

      if (isFunctionBoundary(node)) return;

      if (node.type === "BlockStatement") {
        const trackDecls = isNestedScope || node !== thunkBody;
        const blockShadowed = new Set(shadowed);
        if (trackDecls) {
          for (const stmt of node.body as AstNode[]) {
            if (stmt.type === "FunctionDeclaration" && stmt.id?.type === "Identifier") {
              blockShadowed.add(stmt.id.name as string);
            }
          }
        }
        for (const stmt of node.body as AstNode[]) {
          collectForAttrs(stmt, node, blockShadowed, trackDecls);
          if (trackDecls && stmt.type === "VariableDeclaration") {
            for (const decl of stmt.declarations as AstNode[]) {
              collectScopeBindings(decl, blockShadowed);
            }
          }
        }
        return;
      }

      forEachChild(node, (child) => collectForAttrs(child, node, shadowed, isNestedScope));
    }

    collectForAttrs(thunkBody, null, new Set(), false);
    if (forEachAttrs.length === 0) return;

    function isShadowedTarget(target: string, shadowed: Set<string>): boolean {
      const info = eagerReads.get(target);
      return Boolean(info?.rootId && shadowed.has(info.rootId));
    }

    function findReferencedSignal(expr: AstNode, baseShadowed: Set<string>): string | null {
      const unwrapped = unwrapExpr(expr);
      const exprText = getText(unwrapped).trim();
      if (eagerReads.has(exprText) && !isShadowedTarget(exprText, baseShadowed)) {
        return exprText;
      }
      if (
        unwrapped.type === "Identifier" &&
        !baseShadowed.has(unwrapped.name as string) &&
        snapshotAliases.has(unwrapped.name as string)
      ) {
        const aliased = snapshotAliases.get(unwrapped.name as string)!;
        if (!isShadowedTarget(aliased, baseShadowed)) return aliased;
      }
      let matched: string | null = null;
      function walkExpr(n: AstNode, curShadowed: Set<string>): void {
        if (matched || isPureTsTypeNode(n)) return;
        const readShadowed = initialReadShadowed || curShadowed.has("read");
        const sigRead = extractSignalRead(n, readShadowed);
        if (sigRead && eagerReads.has(sigRead.target) && !isShadowedTarget(sigRead.target, curShadowed)) {
          matched = sigRead.target;
          return;
        }
        if (isFunctionBoundary(n)) {
          const fnShadowed = new Set(curShadowed);
          for (const p of (n.params as AstNode[]) ?? []) {
            const names: string[] = [];
            collectBindingNames(p, names);
            for (const name of names) fnShadowed.add(name);
          }
          if (n.body) walkExpr(n.body as AstNode, fnShadowed);
          return;
        }
        forEachChild(n, (child) => walkExpr(child, curShadowed));
      }
      walkExpr(unwrapped, baseShadowed);
      return matched;
    }

    for (const { attr, expr, shadowed } of forEachAttrs) {
      const matchedSignal = findReferencedSignal(expr, shadowed);
      if (matchedSignal) {
        const info = eagerReads.get(matchedSignal)!;
        const readSyntax = info.kind === "read" ? `read(${matchedSignal})` : `${matchedSignal}.get()`;
        report(
          "for-in-signal-thunk",
          attr,
          getText(attr).trim(),
          `Outer JSX thunk reads \`${readSyntax}\` while rendering \`<For ${getText(attr).trim()}>\`, which tears down and remounts every row on every update. Derive a primitive \`computed()\` guard (e.g. \`computed(() => ${readSyntax}.length > 0)\`) for the outer branch instead.`,
        );
      }
    }
  }

  function scanRedundantBranchSignalRead(thunkBody: AstNode): void {
    const initialReadShadowed = lookupBinding("read") !== undefined;
    const { eagerReads } = collectOuterEagerReads(thunkBody, initialReadShadowed);
    if (eagerReads.size === 0) return;

    function isShadowedTarget(target: string, shadowed: Set<string>): boolean {
      const info = eagerReads.get(target);
      return Boolean(info?.rootId && shadowed.has(info.rootId));
    }

    function findFirstRedundantRead(
      innerBody: AstNode,
      baseShadowed: Set<string>,
    ): { node: AstNode; target: string; kind: "get" | "read" } | null {
      let found: { node: AstNode; target: string; kind: "get" | "read" } | null = null;

      function walkInner(n: AstNode, parent: AstNode | null, shadowed: Set<string>): void {
        if (found || isPureTsTypeNode(n)) return;
        const readShadowed = initialReadShadowed || shadowed.has("read");

        if (n.type === "CallExpression") {
          const callee = unwrapParens(n.callee as AstNode);
          if (callee.type === "ArrowFunctionExpression" || callee.type === "FunctionExpression") {
            const iifeShadowed = new Set(shadowed);
            for (const p of callee.params as AstNode[]) {
              const names: string[] = [];
              collectBindingNames(p, names);
              for (const name of names) iifeShadowed.add(name);
            }
            walkInner(callee.body as AstNode, callee, iifeShadowed);
            for (const arg of n.arguments as AstNode[]) walkInner(arg, n, shadowed);
            return;
          }
          const sigRead = extractSignalRead(n, readShadowed);
          if (sigRead && eagerReads.has(sigRead.target) && !isShadowedTarget(sigRead.target, shadowed)) {
            found = { node: n, target: sigRead.target, kind: sigRead.kind };
            return;
          }
        }

        // Skip event handlers / ref attributes inside nested JSX
        if (n.type === "JSXAttribute") {
          const attrName = getText(n.name as AstNode);
          if (isEventOrRefAttr(attrName)) return;
        }

        // Do not cross non-IIFE function boundaries inside an inner thunk
        if (isFunctionBoundary(n)) return;

        if (n.type === "BlockStatement") {
          const blockShadowed = new Set(shadowed);
          for (const stmt of n.body as AstNode[]) {
            if (stmt.type === "FunctionDeclaration" && stmt.id?.type === "Identifier") {
              blockShadowed.add(stmt.id.name as string);
            }
          }
          for (const stmt of n.body as AstNode[]) {
            walkInner(stmt, n, blockShadowed);
            if (found) return;
            if (stmt.type === "VariableDeclaration") {
              for (const decl of stmt.declarations as AstNode[]) {
                collectScopeBindings(decl, blockShadowed);
              }
            }
          }
          return;
        }

        void parent;
        forEachChild(n, (child) => walkInner(child, n, shadowed));
      }

      walkInner(innerBody, null, baseShadowed);
      return found;
    }

    function walkJsx(node: AstNode, parent: AstNode | null, inJsx: boolean, shadowed: Set<string>): void {
      if (isPureTsTypeNode(node)) return;

      if (inJsx && node.type === "JSXAttribute") {
        const attrName = getText(node.name as AstNode);
        if (isEventOrRefAttr(attrName)) return;
        // Skip <For each={...}> since for-in-signal-thunk already reports it more specifically.
        if (
          attrName === "each" &&
          parent?.type === "JSXOpeningElement" &&
          getText(parent.name as AstNode) === "For"
        ) {
          return;
        }
        if (
          node.value?.type === "JSXExpressionContainer" &&
          node.value.expression &&
          node.value.expression.type !== "JSXEmptyExpression"
        ) {
          const unwrapped = unwrapExpr(node.value.expression as AstNode);
          if (isZeroArgFunction(unwrapped)) {
            const match = findFirstRedundantRead(unwrapped.body as AstNode, shadowed);
            if (match && !reportedRedundantNodes.has(match.node)) {
              reportedRedundantNodes.add(match.node);
              const outerInfo = eagerReads.get(match.target)!;
              const outerRead =
                outerInfo.kind === "read" ? `read(${match.target})` : `${match.target}.get()`;
              report(
                "redundant-branch-signal-read",
                match.node,
                getText(node).trim(),
                `Outer JSX branch thunk already reads \`${outerRead}\`, so this subtree remounts on every change to \`${match.target}\` and the inner reactive thunk on \`${attrName}\` is redundant. Derive a primitive \`computed()\` guard for the outer branch (e.g. \`computed(() => Boolean(${outerRead}))\`) if you want fine-grained updates.`,
              );
            }
          }
        }
        return;
      }

      if (
        inJsx &&
        node.type === "JSXExpressionContainer" &&
        (parent?.type === "JSXElement" || parent?.type === "JSXFragment") &&
        node.expression &&
        node.expression.type !== "JSXEmptyExpression"
      ) {
        function checkNestedChildExpr(expr: AstNode): void {
          const unwrapped = unwrapExpr(expr);
          if (isZeroArgFunction(unwrapped)) {
            const match = findFirstRedundantRead(unwrapped.body as AstNode, shadowed);
            if (match && !reportedRedundantNodes.has(match.node)) {
              reportedRedundantNodes.add(match.node);
              const outerInfo = eagerReads.get(match.target)!;
              const outerRead =
                outerInfo.kind === "read" ? `read(${match.target})` : `${match.target}.get()`;
              report(
                "redundant-branch-signal-read",
                match.node,
                getText(node).trim(),
                `Outer JSX branch thunk already reads \`${outerRead}\`, so this subtree remounts on every change to \`${match.target}\` and this nested reactive thunk is redundant. Derive a primitive \`computed()\` guard for the outer branch if you want fine-grained updates.`,
              );
            }
            // Still traverse JSX inside nested thunk for deeper prop/child thunks
            walkJsx(unwrapped.body as AstNode, unwrapped, true, new Set(shadowed));
            return;
          }
          if (unwrapped.type === "ConditionalExpression") {
            checkNestedChildExpr(unwrapped.consequent as AstNode);
            checkNestedChildExpr(unwrapped.alternate as AstNode);
            return;
          }
          if (
            unwrapped.type === "LogicalExpression" &&
            (unwrapped.operator === "&&" ||
              unwrapped.operator === "||" ||
              unwrapped.operator === "??")
          ) {
            checkNestedChildExpr(unwrapped.right as AstNode);
            return;
          }
          walkJsx(unwrapped, node, true, shadowed);
        }
        checkNestedChildExpr(node.expression as AstNode);
        return;
      }

      if (node.type === "CallExpression") {
        const callee = unwrapParens(node.callee as AstNode);
        if (callee.type === "ArrowFunctionExpression" || callee.type === "FunctionExpression") {
          const iifeShadowed = new Set(shadowed);
          for (const p of callee.params as AstNode[]) {
            const names: string[] = [];
            collectBindingNames(p, names);
            for (const name of names) iifeShadowed.add(name);
          }
          walkJsx(callee.body as AstNode, callee, inJsx, iifeShadowed);
          return;
        }
      }

      if (isFunctionBoundary(node)) return;

      if (node.type === "BlockStatement") {
        const blockShadowed = new Set(shadowed);
        for (const stmt of node.body as AstNode[]) {
          if (stmt.type === "FunctionDeclaration" && stmt.id?.type === "Identifier") {
            blockShadowed.add(stmt.id.name as string);
          }
        }
        for (const stmt of node.body as AstNode[]) {
          walkJsx(stmt, node, inJsx, blockShadowed);
          if (stmt.type === "VariableDeclaration") {
            for (const decl of stmt.declarations as AstNode[]) {
              collectScopeBindings(decl, blockShadowed);
            }
          }
        }
        return;
      }

      const nextInJsx = inJsx || isJsxBoundary(node);
      forEachChild(node, (child) => walkJsx(child, node, nextInJsx, shadowed));
    }

    walkJsx(thunkBody, null, false, new Set());
  }

  function scanWatchNewContainer(node: AstNode): void {
    if (node.type !== "CallExpression") return;
    const callee = unwrapParens(node.callee as AstNode);
    if (
      callee.type !== "MemberExpression" ||
      callee.computed ||
      callee.property?.type !== "Identifier" ||
      callee.property.name !== "watch" ||
      !isCtxReceiver(callee.object as AstNode)
    ) {
      return;
    }

    const args = node.arguments as AstNode[];
    if (args.length < 2) return;

    // Check 3rd options argument: skip if opaque variable or has `equals` or spread
    if (args.length >= 3) {
      const optArg = unwrapExpr(args[2]);
      if (optArg.type !== "ObjectExpression") {
        return;
      }
      for (const prop of optArg.properties as AstNode[]) {
        if (prop.type === "SpreadElement") return;
        if (prop.type === "Property" && getPropertyNameText(prop, src) === "equals") {
          return;
        }
      }
    }

    const sourceArg = unwrapExpr(args[0]);
    if (!isZeroArgFunction(sourceArg)) return;

    const returnedExprs: AstNode[] = [];
    if (sourceArg.body?.type === "BlockStatement") {
      function collectReturns(n: AstNode): void {
        if (isPureTsTypeNode(n) || isFunctionBoundary(n)) return;
        if (n.type === "ReturnStatement" && n.argument) {
          returnedExprs.push(unwrapExpr(n.argument as AstNode));
          return;
        }
        forEachChild(n, collectReturns);
      }
      forEachChild(sourceArg.body as AstNode, collectReturns);
    } else if (sourceArg.body) {
      returnedExprs.push(unwrapExpr(sourceArg.body as AstNode));
    }

    for (const ret of returnedExprs) {
      if (
        (ret.type === "ArrayExpression" || ret.type === "ObjectExpression") &&
        containerHasDerivedElement(ret)
      ) {
        report(
          "watch-new-container",
          sourceArg,
          getText(sourceArg).trim(),
          `\`ctx.watch\` source returns a fresh ${ret.type === "ArrayExpression" ? "array" : "object"} containing derived values without \`{ equals: shallowEqual }\`. \`Object.is\` always sees a new container as changed and re-runs the callback even when elements stay equal.`,
        );
        return;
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
    // (`const v = sig.get(); return <div>{v}</div>`), zero-arg helper functions,
    // and shadowing.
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
      const unwrappedInit = node.init ? unwrapExpr(node.init as AstNode) : null;
      const zeroArgInit =
        node.id?.type === "Identifier" && unwrappedInit && isZeroArgFunction(unwrappedInit)
          ? unwrappedInit
          : null;
      for (const n of names) {
        setBinding(n, isSnapshot ? "snapshot" : "normal");
        setZeroArgFn(n, zeroArgInit);
      }
      return;
    }

    // Rule: watch-new-container
    if (node.type === "CallExpression") {
      scanWatchNewContainer(node);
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

    function visitJsxChildExpr(expr: AstNode, exprParent: AstNode, isChildPos: boolean): boolean {
      const unwrapped = unwrapParens(expr);
      if (
        (unwrapped.type === "ArrowFunctionExpression" || unwrapped.type === "FunctionExpression") &&
        (unwrapped.params as AstNode[]).length === 0
      ) {
        scanForInSignalThunk(unwrapped.body as AstNode);
        scanRedundantBranchSignalRead(unwrapped.body as AstNode);
        pushScope();
        visit(unwrapped.body as AstNode, unwrapped, true);
        popScope();
        return true;
      }
      if (isChildPos && unwrapped.type === "Identifier") {
        const helperFn = lookupZeroArgFn(unwrapped.name as string);
        if (helperFn && !scannedBranchFns.has(helperFn)) {
          scannedBranchFns.add(helperFn);
          scanForInSignalThunk(helperFn.body as AstNode);
          scanRedundantBranchSignalRead(helperFn.body as AstNode);
        }
        return false;
      }
      if (unwrapped.type === "ConditionalExpression") {
        visit(unwrapped.test as AstNode, unwrapped, inReactiveThunk);
        if (!visitJsxChildExpr(unwrapped.consequent as AstNode, unwrapped, isChildPos)) {
          visit(unwrapped.consequent as AstNode, unwrapped, inReactiveThunk);
        }
        if (!visitJsxChildExpr(unwrapped.alternate as AstNode, unwrapped, isChildPos)) {
          visit(unwrapped.alternate as AstNode, unwrapped, inReactiveThunk);
        }
        return true;
      }
      if (
        unwrapped.type === "LogicalExpression" &&
        (unwrapped.operator === "&&" || unwrapped.operator === "||" || unwrapped.operator === "??")
      ) {
        visit(unwrapped.left as AstNode, unwrapped, inReactiveThunk);
        if (!visitJsxChildExpr(unwrapped.right as AstNode, unwrapped, isChildPos)) {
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
      const isEventOrRef = isEventOrRefAttr(attrName);
      const isChildPos = parent?.type === "JSXElement" || parent?.type === "JSXFragment";

      if (!inReactiveThunk) {
        scanTopLevelExpr(expr, node, getText(expr).trim());
      }

      if (!isEventOrRef && visitJsxChildExpr(expr, node, isChildPos)) {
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
      hoistFunctionDecls(node.body as AstNode[]);
      forEachChild(node, (child) => visit(child, node, inReactiveThunk));
      popScope();
      return;
    }

    forEachChild(node, (child) => visit(child, node, inReactiveThunk));
  }

  hoistFunctionDecls(program.body as AstNode[]);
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
