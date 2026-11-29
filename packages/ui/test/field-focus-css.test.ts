/**
 * The R7 field focus and Select styles live partly in the backoffice's globals.css, outside
 * any component: the global `:focus-visible` outline is unlayered CSS, so fields opt out of it
 * through `[data-field]:focus-visible`, and the Select's open list is styled through the
 * customizable select (`appearance: base-select`) keyed on `select[data-select]`. jsdom does
 * not apply CSS, so these tests read the files: the rules exist, and `data-field` (which the
 * outline opt-out keys on) is carried only by Input, Select and Textarea.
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

describe("globals.css: field focus and the customizable select (R7)", () => {
  it("turns the global offset outline off for fields ([data-field]:focus-visible)", () => {
    expect(block(CSS, "[data-field]:focus-visible")).toMatch(/outline: none/);
    // The global ring it overrides is still there for every other control.
    expect(block(CSS, ":focus-visible {")).toMatch(/outline: 2px solid var\(--color-gold-700\)/);
  });

  it("styles select[data-select] through appearance: base-select behind @supports", () => {
    const supports = block(CSS, "@supports (appearance: base-select)");
    expect(supports).not.toBeNull();
    const body = supports ?? "";
    expect(body).toMatch(
      /select\[data-select\], select\[data-select\]::picker\(select\) \{ appearance: base-select; \}/,
    );
    // The picker is a panel drawn from tokens.
    const picker = block(body, "select[data-select]::picker(select) { margin");
    expect(picker).toMatch(/var\(--radius-card\)/);
    expect(picker).toMatch(/var\(--shadow-card\)/);
    expect(picker).toMatch(/var\(--color-surface\)/);
    expect(picker).toMatch(/var\(--color-line-soft\)/);
    // R7b: the closed select's text is centred like an Input's.
    expect(block(body, "select[data-select] { align-items")).toMatch(/align-items: center/);
    expect(body).toMatch(/select\[data-select\] option::checkmark/);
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

/** The tag names of the JSX elements in a file that carry the attribute. */
function tagsWith(file: string, attribute: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const tags: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const has = node.attributes.properties.some(
        (p) => ts.isJsxAttribute(p) && p.name.getText(source) === attribute,
      );
      if (has) tags.push(node.tagName.getText(source));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return tags;
}

describe("data-field marks only Input, Select and Textarea", () => {
  it("field.tsx puts data-field on exactly the input, select and textarea elements", () => {
    const tags = tagsWith(join(SRC, "components", "field.tsx"), "data-field");
    expect(tags.sort()).toEqual(["input", "select", "textarea"]);
  });

  it("no other packages/ui source carries data-field (the Checkbox keeps the offset ring)", () => {
    const others = sources(SRC)
      .filter((f) => !f.endsWith(join("components", "field.tsx")))
      .filter((f) => tagsWith(f, "data-field").length > 0);
    expect(others).toEqual([]);
  });

  it("the Checkbox's input carries no data-field", () => {
    const text = readFileSync(join(SRC, "components", "field.tsx"), "utf8");
    const checkbox = text.slice(text.indexOf("export function Checkbox"));
    expect(checkbox).not.toContain("data-field");
  });
});
