/**
 * @fileoverview Colours come from the design tokens, never literals in components.
 *
 * The backoffice look is defined by the @theme tokens in globals.css (the WhiteBank palette on
 * the ADR 0024 layout). A restyle stays a one-file change only if no component hard-codes a
 * colour. A hex, rgb(), hsl() or oklch() literal — or a Tailwind arbitrary colour like
 * `bg-[#D88728]` or `fill-[red]` — in a .tsx is a colour the restyle will miss. So is a CSS
 * named colour on an SVG paint attribute (`fill="red"`, `stroke="white"`, `stopColor="gold"`)
 * or in a style object (`{ fill: "navy" }`), also as one branch of a choice
 * (`fill={ok ? "red" : x}`, `fill={x || "red"}`): charts are coloured with token classes
 * (`fill-ink-800`, `stroke-white`) instead. `color` counts on any element, a component's prop
 * included, since a component forwarding it would paint the literal. A computed key
 * (`{ [k]: "red" }`) cannot be named and is ignored. `none`, `currentColor`, `transparent`, `inherit`
 * and `url(#…)` are not colours and stay allowed.
 *
 * Scope: .tsx under apps/backoffice/src and packages/ui/src. CSS files hold the tokens and
 * are not linted by ESLint.
 */
import { filenameOf, isWebCode, repoRelative } from "../_app-path.js";

const RAW = /(#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\()/;

/** The CSS named colours (CSS Color Module Level 4), lower-cased. */
const NAMED = new Set(
  (
    "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue " +
    "blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk " +
    "crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki " +
    "darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen " +
    "darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue " +
    "dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite " +
    "gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki " +
    "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan " +
    "lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen " +
    "lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen " +
    "magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen " +
    "mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream " +
    "mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid " +
    "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum " +
    "powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown " +
    "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen " +
    "steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen"
  ).split(" "),
);

/** SVG and CSS paint properties, as JSX attributes or style-object keys. */
const PAINT = new Set([
  "fill",
  "stroke",
  "stopColor",
  "stop-color",
  "floodColor",
  "flood-color",
  "lightingColor",
  "lighting-color",
  "color",
  "backgroundColor",
  "borderColor",
  "outlineColor",
]);

/** A Tailwind arbitrary value holding a named colour: `fill-[red]`, `bg-[white]`. */
const ARBITRARY_NAMED = /\[([a-zA-Z]+)\]/g;

function textOf(node) {
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateElement") return node.value.cooked ?? node.value.raw;
  return null;
}

/** The paint property a string literal is the value of, if any. */
function paintPropertyOf(literal) {
  // Climb out of a choice between values: fill={ok ? "red" : "blue"}, fill={x || "red"},
  // { fill: ok ? "red" : x }. The test of a conditional is not a paint value.
  let node = literal;
  while (
    (node.parent?.type === "ConditionalExpression" && node.parent.test !== node) ||
    node.parent?.type === "LogicalExpression"
  ) {
    node = node.parent;
  }
  const parent = node.parent;
  if (!parent) return null;
  // fill="red"
  if (parent.type === "JSXAttribute" && parent.value === node) {
    return parent.name.type === "JSXIdentifier" ? parent.name.name : null;
  }
  // fill={"red"}
  if (
    parent.type === "JSXExpressionContainer" &&
    parent.parent?.type === "JSXAttribute" &&
    parent.parent.name.type === "JSXIdentifier"
  ) {
    return parent.parent.name.name;
  }
  // { fill: "red" } / { "stop-color": "red" }
  if (parent.type === "Property" && parent.value === node && !parent.computed) {
    if (parent.key.type === "Identifier") return parent.key.name;
    if (parent.key.type === "Literal" && typeof parent.key.value === "string") {
      return parent.key.value;
    }
  }
  return null;
}

export default {
  meta: {
    type: "suggestion",
    docs: {
      description: "Disallow raw colour literals in components; use theme tokens.",
      owner: "ui-ux",
    },
    schema: [],
    messages: {
      raw:
        "Raw colour `{{value}}`. Use a theme token class (bg-gold-500, text-ink-900, " +
        "fill-ink-800, stroke-white, …) or `var(--color-…)`; add a token to globals.css if " +
        "none fits.",
    },
  },
  create(context) {
    const rel = repoRelative(filenameOf(context));
    if (!isWebCode(rel) || !rel.endsWith(".tsx")) return {};
    const check = (node) => {
      const text = textOf(node);
      if (!text) return;
      const m = RAW.exec(text);
      if (m) {
        // An in-page anchor like href="#main-content" is not a colour.
        if (/^#[A-Za-z][\w-]*$/.test(text.trim()) && /[g-zG-Z_-]/.test(text)) return;
        context.report({ node, messageId: "raw", data: { value: m[1] } });
        return;
      }
      // A named colour as a paint value: fill="red", { stroke: "white" }.
      const prop = node.type === "Literal" ? paintPropertyOf(node) : null;
      if (prop && PAINT.has(prop) && NAMED.has(text.trim().toLowerCase())) {
        context.report({ node, messageId: "raw", data: { value: text.trim() } });
        return;
      }
      // A named colour inside a Tailwind arbitrary value: fill-[red].
      for (const [, word] of text.matchAll(ARBITRARY_NAMED)) {
        if (NAMED.has(word.toLowerCase())) {
          context.report({ node, messageId: "raw", data: { value: `[${word}]` } });
          return;
        }
      }
    };
    return { Literal: check, TemplateElement: check };
  },
};
