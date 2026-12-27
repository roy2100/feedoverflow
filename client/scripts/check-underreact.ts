import fs from "node:fs";
import path from "node:path";
import ts from "typescript-api";

export type RuleId =
  | "bare-signal-read-in-jsx"
  | "state-in-reactive-thunk"
  | "write-in-computed"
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

function isIntrinsicTagName(tagName: string): boolean {
  return /^[a-z]/.test(tagName);
}

function getNonZeroNumericLiteral(expr: ts.Expression): string | null {
  const unwrapped = unwrapParens(expr);
  if (ts.isNumericLiteral(unwrapped)) {
    return Number(unwrapped.text) === 0 ? null : unwrapped.text;
  }
  if (
    ts.isPrefixUnaryExpression(unwrapped) &&
    (unwrapped.operator === ts.SyntaxKind.MinusToken ||
      unwrapped.operator === ts.SyntaxKind.PlusToken) &&
    ts.isNumericLiteral(unwrapped.operand)
  ) {
    return Number(unwrapped.operand.text) === 0
      ? null
      : `${unwrapped.operator === ts.SyntaxKind.MinusToken ? "-" : "+"}${unwrapped.operand.text}`;
  }
  return null;
}

function getPropertyNameText(name: ts.PropertyName, sourceFile: ts.SourceFile): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  if (ts.isComputedPropertyName(name)) return null;
  return name.getText(sourceFile);
}

export interface Diagnostic {
  rule: RuleId;
  file: string;
  line: number;
  column: number;
  snippet: string;
  message: string;
}

type BindingKind = "snapshot" | "normal";

function isFunctionBoundary(node: ts.Node): boolean {
  return (
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node)
  );
}

function isJsxBoundary(node: ts.Node): boolean {
  return (
    ts.isJsxElement(node) ||
    ts.isJsxSelfClosingElement(node) ||
    ts.isJsxFragment(node)
  );
}

function unwrapParens(node: ts.Expression): ts.Expression {
  let cur = node;
  while (ts.isParenthesizedExpression(cur)) {
    cur = cur.expression;
  }
  return cur;
}

function isBareSignalReadCall(node: ts.Node): "get" | "read" | null {
  if (!ts.isCallExpression(node)) return null;
  if (
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "get" &&
    node.arguments.length === 0
  ) {
    return "get";
  }
  if (
    ts.isIdentifier(node.expression) &&
    node.expression.text === "read" &&
    node.arguments.length === 1
  ) {
    return "read";
  }
  return null;
}

function exprContainsEagerSignalRead(node: ts.Node): boolean {
  if (isJsxBoundary(node)) return false;

  if (ts.isCallExpression(node)) {
    const callee = unwrapParens(node.expression);
    if (ts.isArrowFunction(callee) || ts.isFunctionExpression(callee)) {
      if (exprContainsEagerSignalRead(callee.body)) return true;
      return node.arguments.some((arg) => exprContainsEagerSignalRead(arg));
    }
  }

  if (isFunctionBoundary(node)) return false;
  if (isBareSignalReadCall(node) !== null) return true;

  let found = false;
  ts.forEachChild(node, (child) => {
    if (!found && exprContainsEagerSignalRead(child)) {
      found = true;
    }
  });
  return found;
}

function isValueReferenceIdentifier(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (!parent) return true;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false;
  if (ts.isVariableDeclaration(parent) && parent.name === node) return false;
  if (ts.isParameter(parent) && parent.name === node) return false;
  if (ts.isBindingElement(parent) && parent.name === node) return false;
  if (ts.isTypeNode(parent) || ts.isTypeReferenceNode(parent)) return false;
  if (
    (ts.isJsxOpeningElement(parent) ||
      ts.isJsxSelfClosingElement(parent) ||
      ts.isJsxClosingElement(parent)) &&
    parent.tagName === node
  ) {
    return false;
  }
  if (ts.isJsxAttribute(parent) && parent.name === node) return false;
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

function collectBindingNames(name: ts.BindingName, out: string[]): void {
  if (ts.isIdentifier(name)) {
    out.push(name.text);
    return;
  }
  for (const el of name.elements) {
    if (ts.isBindingElement(el)) {
      collectBindingNames(el.name, out);
    }
  }
}

export function checkSource(src: string, file = "<memory>.tsx"): Diagnostic[] {
  const scriptKind = file.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.TSX;
  const sourceFile = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, scriptKind);
  const lines = src.split(/\r?\n/);
  const diagnostics: Diagnostic[] = [];
  const scopes: Array<Map<string, BindingKind>> = [new Map()];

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

  function report(rule: RuleId, node: ts.Node, snippet: string, message: string): void {
    const pos = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    const line = pos.line + 1;
    if (isSuppressed(lines, line, rule)) return;
    diagnostics.push({
      rule,
      file,
      line,
      column: pos.character + 1,
      snippet,
      message,
    });
  }

  function scanTopLevelExpr(node: ts.Node, exprText: string): void {
    if (isJsxBoundary(node)) return;

    // Immediately-invoked function expressions (IIFEs) execute eagerly on mount,
    // so scan inside their body instead of treating them as deferred thunks.
    if (ts.isCallExpression(node)) {
      const callee = unwrapParens(node.expression);
      if (ts.isArrowFunction(callee) || ts.isFunctionExpression(callee)) {
        scanTopLevelExpr(callee.body, exprText);
        for (const arg of node.arguments) {
          scanTopLevelExpr(arg, exprText);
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
      ts.isIdentifier(node) &&
      isValueReferenceIdentifier(node) &&
      lookupBinding(node.text) === "snapshot"
    ) {
      report(
        "bare-signal-read-in-jsx",
        node,
        `{${exprText}}`,
        `\`${node.text}\` was snapshotted from a signal outside a reactive thunk and will not update in JSX. Read the signal inside \`{() => ...}\` or pass the signal directly.`,
      );
      return;
    }

    ts.forEachChild(node, (child) => scanTopLevelExpr(child, exprText));
  }

  function scanWriteInComputed(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const callee = unwrapParens(node.expression);
      if (ts.isArrowFunction(callee) || ts.isFunctionExpression(callee)) {
        scanWriteInComputed(callee.body);
        for (const arg of node.arguments) {
          scanWriteInComputed(arg);
        }
        return;
      }
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        (node.expression.name.text === "set" || node.expression.name.text === "update") &&
        node.arguments.length === 1
      ) {
        report(
          "write-in-computed",
          node,
          node.getText(sourceFile).trim(),
          `Writing to a signal with \`.${node.expression.name.text}()\` inside \`computed()\` is forbidden. Keep \`computed()\` pure and perform writes in \`ctx.watch()\` or event handlers.`,
        );
        return;
      }
    }

    if (isFunctionBoundary(node)) return;
    ts.forEachChild(node, scanWriteInComputed);
  }

  function registerParams(fn: ts.FunctionLikeDeclarationBase): void {
    for (const param of fn.parameters) {
      const names: string[] = [];
      collectBindingNames(param.name, names);
      for (const n of names) {
        setBinding(n, "normal");
      }
    }
  }

  function visit(node: ts.Node, inReactiveThunk: boolean): void {
    // Track lexical variable declarations so we can detect snapshot reads
    // (`const v = sig.get(); return <div>{v}</div>`) and shadowing.
    if (ts.isVariableDeclaration(node)) {
      if (node.initializer) {
        visit(node.initializer, inReactiveThunk);
      }
      const names: string[] = [];
      collectBindingNames(node.name, names);
      const isSnapshot =
        !inReactiveThunk &&
        node.initializer !== undefined &&
        exprContainsEagerSignalRead(node.initializer);
      for (const n of names) {
        setBinding(n, isSnapshot ? "snapshot" : "normal");
      }
      return;
    }

    // Rule: state-in-reactive-thunk (`signal()` / `computed()` inside `{() => ...}`)
    if (
      inReactiveThunk &&
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      (node.expression.text === "signal" || node.expression.text === "computed") &&
      lookupBinding(node.expression.text) === undefined
    ) {
      report(
        "state-in-reactive-thunk",
        node,
        node.getText(sourceFile).trim(),
        `Creating \`${node.expression.text}()\` inside a reactive JSX thunk recreates state on every update. Move it to component setup scope.`,
      );
    }

    // Rule: write-in-computed (`.set(x)` / `.update(fn)` inside `computed(() => ...)`)
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "computed" &&
      node.arguments.length >= 1 &&
      lookupBinding("computed") === undefined
    ) {
      const arg0 = unwrapParens(node.arguments[0]);
      if (ts.isArrowFunction(arg0) || ts.isFunctionExpression(arg0)) {
        scanWriteInComputed(arg0.body);
      }
    }

    function visitJsxChildExpr(expr: ts.Expression): boolean {
      const unwrapped = unwrapParens(expr);
      if (
        (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)) &&
        unwrapped.parameters.length === 0
      ) {
        pushScope();
        visit(unwrapped.body, true);
        popScope();
        return true;
      }
      if (ts.isConditionalExpression(unwrapped)) {
        visit(unwrapped.condition, inReactiveThunk);
        if (!visitJsxChildExpr(unwrapped.whenTrue)) {
          visit(unwrapped.whenTrue, inReactiveThunk);
        }
        if (!visitJsxChildExpr(unwrapped.whenFalse)) {
          visit(unwrapped.whenFalse, inReactiveThunk);
        }
        return true;
      }
      if (
        ts.isBinaryExpression(unwrapped) &&
        (unwrapped.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
          unwrapped.operatorToken.kind === ts.SyntaxKind.BarBarToken ||
          unwrapped.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken)
      ) {
        visit(unwrapped.left, inReactiveThunk);
        if (!visitJsxChildExpr(unwrapped.right)) {
          visit(unwrapped.right, inReactiveThunk);
        }
        return true;
      }
      return false;
    }

    function scanStyleValueForNumericUnit(propName: string, valueExpr: ts.Expression): void {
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
      if (ts.isConditionalExpression(unwrapped)) {
        scanStyleValueForNumericUnit(propName, unwrapped.whenTrue);
        scanStyleValueForNumericUnit(propName, unwrapped.whenFalse);
      }
    }

    function scanStyleObjectLiteral(obj: ts.ObjectLiteralExpression): void {
      for (const prop of obj.properties) {
        if (!ts.isPropertyAssignment(prop)) continue;
        const propName = getPropertyNameText(prop.name, sourceFile);
        if (!propName || propName.startsWith("--") || UNITLESS_CSS_PROPS.has(propName)) {
          continue;
        }
        scanStyleValueForNumericUnit(propName, prop.initializer);
      }
    }

    function scanStyleExpr(expr: ts.Expression): void {
      const unwrapped = unwrapParens(expr);
      if (ts.isObjectLiteralExpression(unwrapped)) {
        scanStyleObjectLiteral(unwrapped);
        return;
      }
      if (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)) {
        if (!ts.isBlock(unwrapped.body)) {
          scanStyleExpr(unwrapped.body);
        }
        return;
      }
      if (ts.isConditionalExpression(unwrapped)) {
        scanStyleExpr(unwrapped.whenTrue);
        scanStyleExpr(unwrapped.whenFalse);
      }
    }

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tagName = node.tagName.getText(sourceFile);
      if (isIntrinsicTagName(tagName)) {
        const isSvgTag = SVG_TAGS.has(tagName);
        let inputType: string | "dynamic" | null = null;
        if (tagName === "input") {
          for (const prop of node.attributes.properties) {
            if (!ts.isJsxAttribute(prop) || prop.name.getText(sourceFile) !== "type") {
              continue;
            }
            if (!prop.initializer) {
              inputType = null;
            } else if (ts.isStringLiteral(prop.initializer)) {
              inputType = prop.initializer.text.toLowerCase();
            } else if (
              ts.isJsxExpression(prop.initializer) &&
              prop.initializer.expression &&
              ts.isStringLiteral(unwrapParens(prop.initializer.expression))
            ) {
              inputType = (unwrapParens(prop.initializer.expression) as ts.StringLiteral).text.toLowerCase();
            } else {
              inputType = "dynamic";
            }
          }
        }

        for (const prop of node.attributes.properties) {
          if (!ts.isJsxAttribute(prop)) continue;
          const attrName = prop.name.getText(sourceFile);

          const leftoverMsg = REACT_LEFTOVER_PROPS.get(attrName);
          if (leftoverMsg) {
            report(
              "react-leftover-prop",
              prop.name,
              prop.getText(sourceFile).trim(),
              leftoverMsg,
            );
          }

          if (isSvgTag) {
            const kebab = SVG_CAMELCASE_ATTRS.get(attrName);
            if (kebab) {
              report(
                "svg-camelcase-attr",
                prop.name,
                prop.getText(sourceFile).trim(),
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
                prop.name,
                prop.getText(sourceFile).trim(),
                `Use \`onInput\` instead of \`onChange\` for live text updates on \`<${tagName}>\` (\`onChange\` only fires on blur).`,
              );
            }
          }

          if (
            attrName === "style" &&
            prop.initializer &&
            ts.isJsxExpression(prop.initializer) &&
            prop.initializer.expression
          ) {
            scanStyleExpr(prop.initializer.expression);
          }
        }
      }
    }

    if (ts.isJsxExpression(node) && node.expression) {
      const expr = node.expression;
      const parentAttr = ts.isJsxAttribute(node.parent) ? node.parent : null;
      const attrName = parentAttr ? parentAttr.name.getText(sourceFile) : "";
      const isEventOrRef =
        attrName === "ref" || (attrName.startsWith("on") && attrName.length > 2);

      if (!inReactiveThunk) {
        scanTopLevelExpr(expr, expr.getText(sourceFile).trim());
      }

      if (!isEventOrRef && visitJsxChildExpr(expr)) {
        return;
      }
    }

    if (ts.isJsxSpreadAttribute(node)) {
      if (!inReactiveThunk) {
        scanTopLevelExpr(node.expression, node.expression.getText(sourceFile).trim());
      }
    }

    if (ts.isReturnStatement(node) && node.expression) {
      const unwrapped = unwrapParens(node.expression);
      if (
        (ts.isArrowFunction(unwrapped) || ts.isFunctionExpression(unwrapped)) &&
        unwrapped.parameters.length === 0
      ) {
        pushScope();
        visit(unwrapped.body, true);
        popScope();
        return;
      }
    }

    // Any nested non-IIFE function boundary creates a new lexical scope and
    // resets inReactiveThunk unless entered as a zero-arg JSX reactive thunk above.
    if (isFunctionBoundary(node)) {
      pushScope();
      registerParams(node as ts.FunctionLikeDeclarationBase);
      if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) {
        const unwrappedBody = unwrapParens(node.body);
        if (
          (ts.isArrowFunction(unwrappedBody) || ts.isFunctionExpression(unwrappedBody)) &&
          unwrappedBody.parameters.length === 0
        ) {
          pushScope();
          visit(unwrappedBody.body, true);
          popScope();
          popScope();
          return;
        }
      }
      ts.forEachChild(node, (child) => visit(child, false));
      popScope();
      return;
    }

    if (ts.isBlock(node)) {
      pushScope();
      ts.forEachChild(node, (child) => visit(child, inReactiveThunk));
      popScope();
      return;
    }

    ts.forEachChild(node, (child) => visit(child, inReactiveThunk));
  }

  visit(sourceFile, false);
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
