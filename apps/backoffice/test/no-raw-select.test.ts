import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

/**
 * UX-12 (R8a): every select in the backoffice is the shared custom Select from packages/ui, so
 * it looks and works the same in every browser (Safari draws a native <select>'s menu itself).
 * No screen, and no shared part, renders a raw <select>.
 */
const ROOT = join(__dirname, "..", "..", "..");
const DIRS = [join(ROOT, "apps/backoffice/src"), join(ROOT, "packages/ui/src")];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx$/.test(name) ? [path] : [];
  });
}

/** `name:line` for every raw <select> JSX element in a source text. */
function rawSelects(name: string, text: string): string[] {
  const source = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(source) === "select"
    ) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      found.push(`${name}:${line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe("UX-12: no raw <select> in the backoffice or packages/ui", () => {
  it("the detector finds a raw select and passes the shared Select", () => {
    expect(rawSelects("probe.tsx", "const a = <select><option /></select>;")).toEqual([
      "probe.tsx:1",
    ]);
    expect(rawSelects("probe.tsx", "const b = <><select name='x' /></>;")).toHaveLength(1);
    expect(rawSelects("probe.tsx", "const c = <Select><option /></Select>;")).toEqual([]);
  });

  it("every select is the shared Select (a custom combobox)", () => {
    const found = DIRS.flatMap(files).flatMap((f) =>
      rawSelects(relative(ROOT, f), readFileSync(f, "utf8")),
    );
    expect(found).toEqual([]);
  });
});
