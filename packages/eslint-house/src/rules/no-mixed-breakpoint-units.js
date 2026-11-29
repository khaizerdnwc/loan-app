/**
 * @fileoverview One element's classes use one breakpoint unit: rem (`sm:` … `2xl:`) or px
 * (`min-[…px]:`), never both.
 *
 * Tailwind v4 sorts the named breakpoints (rem) apart from the arbitrary ones (px), so on an
 * element carrying both the smaller breakpoint can land later in the CSS and win. The
 * Dashboard's KPI grid showed two columns at 1440px for exactly this
 * (`sm:grid-cols-2 min-[1100px]:grid-cols-4`, R3b). `test/breakpoint-units.test.ts` guards a
 * single string; this rule also reads `cn(…)` arguments, conditionals and template parts, so a
 * mix split across strings is caught too (ADR 0024, ui-ux-conventions).
 *
 * Flags, under apps/backoffice/src and packages/ui/src (tests aside): a `className` or `class`
 * attribute whose strings, taken together, carry a named breakpoint variant and an arbitrary
 * `min-[…]:` / `max-[…]:` one; and a bare `cn(…)` call (outside such an attribute) doing the same.
 * Named means `sm:` … `2xl:` with an optional `min-` or `max-` (`max-sm:`, `min-md:`).
 *
 * Not covered: container variants (`@md:`, `@min-[…]:`), which sort on their own; and a class
 * string held in a variable or constant away from the element, which only the string check in
 * `apps/backoffice/test/breakpoint-units.test.ts` sees.
 *
 * Opt out where the two genuinely never meet on one element:
 *   // eslint-disable-next-line house/no-mixed-breakpoint-units -- <why>
 */
import { filenameOf, isTestFile, isWebCode, repoRelative } from "../_app-path.js";

const NAMED = /^(min-|max-)?(sm|md|lg|xl|2xl)$/;
const ARBITRARY = /^(min|max)-\[/;

/** Every string literal and template part under `node`, through calls, conditionals and all. */
function collectText(node, visitorKeys, out) {
  if (!node || typeof node.type !== "string") return out;
  if (node.type === "Literal" && typeof node.value === "string") {
    out.push(node.value);
    return out;
  }
  if (node.type === "TemplateElement") {
    out.push(node.value.cooked ?? node.value.raw ?? "");
    return out;
  }
  for (const key of visitorKeys[node.type] ?? []) {
    const child = node[key];
    if (Array.isArray(child)) for (const c of child) collectText(c, visitorKeys, out);
    else collectText(child, visitorKeys, out);
  }
  return out;
}

/** "sm:hover:grid-cols-2" → ["sm", "hover"]: the parts before the utility, split at depth 0. */
function variantsOf(token) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (ch === "[" || ch === "(") depth++;
    else if (ch === "]" || ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === ":" && depth === 0) {
      parts.push(token.slice(start, i));
      start = i + 1;
    }
  }
  return parts;
}

/** The first named and the first arbitrary breakpoint token in `texts`, or null. */
function findMix(texts) {
  let named = null;
  let arbitrary = null;
  for (const token of texts.join(" ").split(/\s+/)) {
    if (!token) continue;
    const variants = variantsOf(token);
    if (!named && variants.some((v) => NAMED.test(v))) named = token;
    if (!arbitrary && variants.some((v) => ARBITRARY.test(v))) arbitrary = token;
    if (named && arbitrary) return { named, arbitrary };
  }
  return null;
}

const isClassAttribute = (node) =>
  node.type === "JSXAttribute" &&
  node.name?.type === "JSXIdentifier" &&
  (node.name.name === "className" || node.name.name === "class");

const isCnCall = (node) =>
  node.type === "CallExpression" && node.callee.type === "Identifier" && node.callee.name === "cn";

export default {
  meta: {
    type: "problem",
    docs: {
      description:
        "Use one breakpoint unit per element: px-only (min-[…px]:) or named-only (sm: … 2xl:).",
      owner: "ui-ux",
    },
    schema: [],
    messages: {
      mixed:
        "`{{named}}` (a rem breakpoint) and `{{arbitrary}}` (a px breakpoint) on one element: " +
        "Tailwind v4 sorts the two units apart, so the smaller breakpoint can win. Use px-only " +
        "breakpoints, e.g. `min-[521px]:grid-cols-2 min-[1100px]:grid-cols-4`, or named-only ones.",
    },
  },
  create(context) {
    const rel = repoRelative(filenameOf(context));
    if (!isWebCode(rel) || isTestFile(rel)) return {};
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    const visitorKeys = sourceCode.visitorKeys;

    const check = (node, value) => {
      const mix = findMix(collectText(value, visitorKeys, []));
      if (mix) context.report({ node, messageId: "mixed", data: mix });
    };

    return {
      JSXAttribute(node) {
        if (isClassAttribute(node) && node.value) check(node, node.value);
      },
      CallExpression(node) {
        if (!isCnCall(node)) return;
        // Inside a className attribute or an outer cn(): that one reports for it.
        const enclosed = sourceCode
          .getAncestors(node)
          .some((a) => isClassAttribute(a) || isCnCall(a));
        if (!enclosed) check(node, node);
      },
    };
  },
};
