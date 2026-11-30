/**
 * The R7 field focus style lives partly in the backoffice's globals.css, outside any
 * component: the global `:focus-visible` outline is unlayered CSS, so fields opt out of it
 * through `[data-field]:focus-visible`. jsdom does not apply CSS, so these tests read the
 * files: the rule exists, `data-field` (which the outline opt-out keys on) is carried only by
 * Input, Textarea and the Select's trigger, and all three draw their focus edge from the one
 * CONTROL class string (control.ts). R8a replaced the native select and its customizable-select
 * rules (`appearance: base-select`, `::picker(select)`) with a custom combobox; none remain.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const ROOT = join(__dirname, "..", "..", "..");
const SRC = join(ROOT, "packages", "ui", "src");
/** globals.css with its comments removed, so a rule only counts when it is real CSS. */
const CSS = readFileSync(join(ROOT, "apps", "backoffice", "src", "app", "globals.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/\s+/g, " ");

/** The body of the block opened by `opener` (brace-matched), or null when it is absent. */
function block(css: string, opener: string): string | null {
  const at = css.indexOf(opener);
  if (at < 0) return null;
  const open = css.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    if (css[i] === "}") depth--;
    if (depth === 0) return css.slice(open + 1, i);
  }
  return null;
}

describe("globals.css: field focus (R7) and the Select panel (R8a)", () => {
  it("turns the global offset outline off for fields ([data-field]:focus-visible)", () => {
    expect(block(CSS, "[data-field]:focus-visible")).toMatch(/outline: none/);
    // The global ring it overrides is still there for every other control.
    expect(block(CSS, ":focus-visible {")).toMatch(/outline: 2px solid var\(--color-gold-700\)/);
  });

  it("keeps no customizable-select rules now that nothing renders a native select", () => {
    expect(CSS).not.toMatch(/base-select/);
    expect(CSS).not.toMatch(/::picker/);
    expect(CSS).not.toMatch(/select\[data-select\]/);
  });

  it("animates the Select panel only when reduced motion is not asked for", () => {
    const motion = block(CSS, "@media (prefers-reduced-motion: no-preference)");
    expect(motion).toMatch(/\[data-select-panel\]/);
    // The animation is declared nowhere else.
    const outside = CSS.replace(
      `@media (prefers-reduced-motion: no-preference) {${motion ?? ""}}`,
      "",
    );
    expect(outside).not.toMatch(/animation: select-panel-in/);
  });
});

/** Every packages/ui source file. */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : /\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

interface Tagged {
  tag: string;
  attributes: Map<string, string>;
}

/** The JSX elements in a file that carry the attribute, with their literal attributes. */
function tagsWith(file: string, attribute: string): Tagged[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const tags: Tagged[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attributes = new Map<string, string>();
      for (const p of node.attributes.properties) {
        if (!ts.isJsxAttribute(p)) continue;
        const init = p.initializer;
        const text = !init
          ? ""
          : ts.isStringLiteral(init)
            ? init.text
            : ts.isJsxExpression(init) && init.expression
              ? init.expression.getText(source)
              : "";
        attributes.set(p.name.getText(source), text);
      }
      if (attributes.has(attribute)) tags.push({ tag: node.tagName.getText(source), attributes });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return tags;
}

const FIELD = join(SRC, "components", "field.tsx");
const SELECT = join(SRC, "components", "select.tsx");

describe("data-field marks only Input, Textarea and the Select's trigger", () => {
  it("field.tsx puts data-field on exactly the input and textarea elements", () => {
    expect(
      tagsWith(FIELD, "data-field")
        .map((t) => t.tag)
        .sort(),
    ).toEqual(["input", "textarea"]);
  });

  it("select.tsx puts data-field on exactly one element: the combobox trigger", () => {
    const tagged = tagsWith(SELECT, "data-field");
    expect(tagged).toHaveLength(1);
    expect(tagged[0]?.attributes.get("role")).toBe("combobox");
    // The hidden form input and the options carry no data-field.
    expect(tagsWith(SELECT, "type").every((t) => !t.attributes.has("data-field"))).toBe(true);
  });

  it("no other packages/ui source carries data-field (the Checkbox keeps the offset ring)", () => {
    const others = sources(SRC)
      .filter((f) => f !== FIELD && f !== SELECT)
      .filter((f) => tagsWith(f, "data-field").length > 0);
    expect(others).toEqual([]);
  });

  it("the Checkbox's input carries no data-field", () => {
    const text = readFileSync(FIELD, "utf8");
    const checkbox = text.slice(text.indexOf("export function Checkbox"));
    expect(checkbox).not.toContain("data-field");
  });

  it("Input, Textarea and the Select trigger all build on the one CONTROL focus edge", () => {
    const field = readFileSync(FIELD, "utf8");
    const select = readFileSync(SELECT, "utf8");
    expect(field).toMatch(/const INPUT = cn\(CONTROL,/);
    expect(field).toMatch(/const TEXTAREA = cn\(CONTROL,/);
    expect(select).toMatch(/const TRIGGER = cn\(\s*CONTROL,/);
    // The trigger element uses that class string and nothing else.
    const trigger = tagsWith(SELECT, "data-field")[0];
    expect(trigger?.attributes.get("className")).toBe("TRIGGER");
    // And no file but control.ts spells the focus edge itself.
    const spelled = sources(SRC).filter((f) =>
      readFileSync(f, "utf8").includes("focus:ring-inset focus:ring-gold-700"),
    );
    expect(spelled).toEqual([join(SRC, "components", "control.ts")]);
  });
});
