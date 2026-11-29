/**
 * @fileoverview Percentages on screen go through the shared formatters, never `${n}%`.
 *
 * The report screens had their own `percent()` ("60%") while the Dashboard used
 * formatRatioPercent ("60.0%"), and model governance and the bureau facts built "35.0%" and
 * "85%" by hand with toFixed: one rate read three ways (R3 ui-ux review). A percentage is shown
 * through formatRatioPercent (the API's ratio strings, "0.4300" → "43.0%") or formatPercent
 * (a plain percentage number, 85 → "85.0%"), both from @loan/ui.
 *
 * Flags, under apps/backoffice/src (tests aside): a template literal with "%" straight after an
 * interpolation (`${rate.toFixed(1)}%`, `${n}% of approved`), string concatenation onto a "%"
 * (`n + "%"`), and JSX text starting with "%" right after an expression (`{n}%`). CSS is left
 * alone: a value inside a `style` or `className` attribute (`width: \`${w}%\``).
 *
 * Opt out where a percent sign is not a figure shown to a person:
 *   // eslint-disable-next-line house/percent-through-formatter -- <why>
 */
import { filenameOf, isTestFile, repoRelative } from "../_app-path.js";

/** Whether the node sits inside a `style` or `className` JSX attribute (CSS, not a figure). */
function inCssContext(ancestors) {
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const a = ancestors[i];
    if (a.type === "JSXAttribute") {
      const name = a.name?.type === "JSXIdentifier" ? a.name.name : "";
      return name === "style" || name === "className" || name === "class";
    }
    if (a.type === "JSXElement" || a.type === "Program") return false;
  }
  return false;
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
        // A quasi after an interpolation that opens with "%": `${n}%…`.
        const hit = node.quasis.some(
          (q, i) => i > 0 && (q.value.cooked ?? q.value.raw ?? "").startsWith("%"),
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
        const siblings = node.parent?.children ?? [];
        const before = siblings[siblings.indexOf(node) - 1];
        if (before?.type === "JSXExpressionContainer") {
          context.report({ node, messageId: "handMade" });
        }
      },
    };
  },
};
