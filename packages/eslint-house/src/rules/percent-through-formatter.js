/**
 * @fileoverview Percentages on screen go through the shared formatters, never `${n}%`.
 *
 * The report screens had their own `percent()` ("60%") while the Dashboard used
 * formatRatioPercent ("60.0%"), and model governance and the bureau facts built "35.0%" and
 * "85%" by hand with toFixed: one rate read three ways (R3 ui-ux review). A percentage is shown
 * through formatRatioPercent (the API's ratio strings, "0.4300" → "43.0%") or formatPercent
 * (a plain percentage number, 85 → "85.0%"), both from @loan/ui.
 *
 * Flags, under apps/backoffice/src (tests aside): a template literal with "%" after an
 * interpolation, straight or after spaces (`${rate.toFixed(1)}%`, `${n} %`, `${n}% of approved`),
 * string concatenation onto a "%" (`n + "%"`), and JSX text or a string expression starting with
 * "%" right after an expression (`{n}%`, `{n}{"%"}`). CSS is left alone: a value inside a `style`,
 * `className` or `class` attribute (`width: \`${w}%\``), or under a style-shaped property of an
 * object built anywhere (`{ width: \`${w}%\` }`, `left`, `inset*`, `flexBasis`, `maxWidth`…).
 *
 * Opt out where a percent sign is not a figure shown to a person:
 *   // eslint-disable-next-line house/percent-through-formatter -- <why>
 */
import { filenameOf, isTestFile, repoRelative } from "../_app-path.js";

/** Object properties whose value is a CSS length: a style object built outside JSX. */
const STYLE_KEYS = new Set([
  "width",
  "height",
  "left",
  "right",
  "top",
  "bottom",
  "flexBasis",
  "maxWidth",
  "minWidth",
  "maxHeight",
  "minHeight",
]);

function isStyleKey(property) {
  if (property.computed) return false;
  const key = property.key;
  const name =
    key?.type === "Identifier" ? key.name : key?.type === "Literal" ? String(key.value) : "";
  return STYLE_KEYS.has(name) || name.startsWith("inset");
}

/**
 * Whether the node is CSS, not a figure: inside a `style`, `className` or `class` JSX attribute,
 * or the value of a style-shaped object property (`width`, `left`, `inset*`, …).
 */
function inCssContext(ancestors) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (a.type === "Property" && isStyleKey(a)) return true;
    if (a.type === "JSXAttribute") {
      const name = a.name?.type === "JSXIdentifier" ? a.name.name : "";
      return name === "style" || name === "className" || name === "class";
    }
    if (a.type === "JSXElement" || a.type === "Program") return false;
  }
  return false;
}

/** Whether a JSX child comes straight after an expression container (`{n}` then this). */
function afterExpression(node) {
  const siblings = node.parent?.children ?? [];
  const before = siblings[siblings.indexOf(node) - 1];
  return before?.type === "JSXExpressionContainer";
}

export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Show percentages through formatRatioPercent or formatPercent from @loan/ui, never a hand-built 'n%'.",
      owner: "ui-ux",
    },
    schema: [],
    messages: {
      handMade:
        "A percentage built by hand reads differently from every other rate on screen. Use " +
        'formatRatioPercent(ratio) for the API\'s ratio strings ("0.4300" → "43.0%") or ' +
        'formatPercent(n, places?) for a plain percentage number (85 → "85.0%"), both from ' +
        "@loan/ui.",
    },
  },
  create(context) {
    const rel = repoRelative(filenameOf(context));
    if (!rel.startsWith("apps/backoffice/src/") || isTestFile(rel)) return {};
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const isCss = (node) => inCssContext(sourceCode.getAncestors(node));

    return {
      TemplateLiteral(node) {
        // A quasi after an interpolation that opens with "%", or spaces then "%": `${n}%…`, `${n} %`.
        const hit = node.quasis.some(
          (q, i) => i > 0 && /^\s*%/.test(q.value.cooked ?? q.value.raw ?? ""),
        );
        if (hit && !isCss(node)) context.report({ node, messageId: "handMade" });
      },
      BinaryExpression(node) {
        if (node.operator !== "+") return;
        const right = node.right;
        const isPercentString =
          (right.type === "Literal" &&
            typeof right.value === "string" &&
            right.value.startsWith("%")) ||
          (right.type === "TemplateLiteral" &&
            right.expressions.length === 0 &&
            (right.quasis[0]?.value.cooked ?? "").startsWith("%"));
        if (isPercentString && !isCss(node)) context.report({ node, messageId: "handMade" });
      },
      JSXText(node) {
        if (!node.value.startsWith("%")) return;
        if (afterExpression(node)) context.report({ node, messageId: "handMade" });
      },
      JSXExpressionContainer(node) {
        // `{n}{"%"}`: a "%" string straight after another expression.
        const e = node.expression;
        const text =
          e.type === "Literal" && typeof e.value === "string"
            ? e.value
            : e.type === "TemplateLiteral" && e.expressions.length === 0
              ? (e.quasis[0]?.value.cooked ?? "")
              : null;
        if (text?.startsWith("%") && afterExpression(node)) {
          context.report({ node, messageId: "handMade" });
        }
      },
    };
  },
};
