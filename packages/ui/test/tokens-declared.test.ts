/**
 * Every theme-drawn class the shared parts use is declared in the backoffice's @theme
 * (UX-1). Tailwind silently drops a class whose token does not exist, so a typo such as
 * `bg-canvass` or `rounded-crad` renders unstyled with no error anywhere else. This reads the
 * string literals of packages/ui/src (through the TypeScript parser, so comments never count)
 * and checks each colour, radius, shadow and text-size class against globals.css; Tailwind's
 * own non-theme utilities (`text-right`, `border-b`, `ring-inset`, `rounded-full`…) are
 * whitelisted below.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const ROOT = join(__dirname, "..", "..", "..");
const CSS = readFileSync(join(ROOT, "apps", "backoffice", "src", "app", "globals.css"), "utf8");
const SRC = join(ROOT, "packages", "ui", "src");

/** Token names declared in @theme, by namespace: --color-ink-800 → color: ink-800. */
function declared(namespace: string): Set<string> {
  const names = new Set<string>();
  for (const m of CSS.matchAll(new RegExp(`--${namespace}-([a-z0-9-]+)\\s*:`, "g"))) {
    const name = m[1] ?? "";
    if (!name.includes("--")) names.add(name.replace(/--.*$/, ""));
  }
  return names;
}
const COLOURS = declared("color");
const RADII = declared("radius");
const SHADOWS = declared("shadow");
const TEXT_SIZES = declared("text");

/** Tailwind utilities on these prefixes that are not drawn from a theme token. */
const BUILT_IN: Record<string, RegExp> = {
  bg: /^(none|clip-.*|origin-.*|fixed|local|scroll|repeat.*|no-repeat|cover|contain|center|top|bottom|left|right)$/,
  text: /^(left|right|center|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|inherit)$/,
  border:
    /^(\d+|[trblxyse]|[trblxyse]-\d+|solid|dashed|dotted|double|hidden|none|collapse|separate|inherit)$/,
  ring: /^(\d+|inset|offset-\d+|inherit)$/,
  outline: /^(\d+|offset-\d+|none|hidden|dashed|dotted|double|solid|inherit)$/,
  fill: /^(none|inherit)$/,
  stroke: /^(\d+|none|inherit)$/,
  accent: /^(auto|inherit)$/,
  divide: /^([xy]|[xy]-\d+|solid|dashed|dotted|double|none|[xy]-reverse)$/,
  // After any side prefix (`t-`, `tl-`) is removed: Tailwind's own radius scale.
  rounded: /^(xs|sm|md|lg|xl|2xl|3xl|full|none)$/,
  shadow: /^(xs|sm|md|lg|xl|2xl|none|inner)$/,
};

const PREFIXES = Object.keys(BUILT_IN);

/** Every string piece in a source file (literals and template parts), comments excluded. */
function strings(file: string): string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const out: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      out.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? tsxFiles(join(dir, e.name))
      : e.name.endsWith(".tsx")
        ? [join(dir, e.name)]
        : [],
  );
}

/** A class without its variants (`hover:`, `aria-[invalid=true]:`), important mark or sign. */
function bare(cls: string): string {
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < cls.length; i++) {
    const c = cls[i];
    if (c === "[") depth++;
    else if (c === "]") depth--;
    else if (c === ":" && depth === 0) cut = i + 1;
  }
  return cls.slice(cut).replace(/^[!-]/, "");
}

/** Why a class is not backed by a declared token, or null when it is fine. */
function undeclared(cls: string): string | null {
  const b = bare(cls);
  if (b.includes("[")) return null; // arbitrary values are house/no-raw-colour's concern
  const prefix = PREFIXES.find((p) => b === p || b.startsWith(`${p}-`));
  if (!prefix) return null;
  if (b === prefix) return null; // `rounded`, `border`, `shadow`, `ring`, `outline`
  const rest = b.slice(prefix.length + 1).replace(/\/\d+$/, ""); // drop an opacity suffix
  if (prefix === "rounded") {
    // `rounded-t`, `rounded-tl` alone are side-only defaults; otherwise drop the side prefix.
    if (/^[trblse]{1,2}$/.test(rest)) return null;
    const name = rest.replace(/^[trblse]{1,2}-/, "");
    if (BUILT_IN.rounded?.test(name)) return null;
    return RADII.has(name) ? null : `--radius-${name}`;
  }
  if (BUILT_IN[prefix]?.test(rest)) return null;
  if (prefix === "shadow") return SHADOWS.has(rest) ? null : `--shadow-${rest}`;
  if (prefix === "text" && TEXT_SIZES.has(rest)) return null;
  if (prefix === "border" || prefix === "divide") {
    const name = rest.replace(/^[trblxyse]-/, "");
    return COLOURS.has(name) ? null : `--color-${name}`;
  }
  return COLOURS.has(rest) ? null : `--color-${rest}`;
}

const CLASS_LIKE = /^[!a-z-][a-z0-9:[\]=/.'_!-]*$/i;

describe("theme tokens used by packages/ui are declared in globals.css", () => {
  it("reads the theme", () => {
    for (const name of ["ink-800", "canvas", "surface", "line-soft", "gold-600"]) {
      expect(COLOURS.has(name)).toBe(true);
    }
    expect(RADII.has("card")).toBe(true);
    expect(SHADOWS.has("card")).toBe(true);
    expect(TEXT_SIZES.has("2xs")).toBe(true);
  });

  it("catches a typo and leaves Tailwind's own utilities alone", () => {
    expect(undeclared("bg-canvass")).toBe("--color-canvass");
    expect(undeclared("hover:rounded-crad")).toBe("--radius-crad");
    expect(undeclared("shadow-cards")).toBe("--shadow-cards");
    expect(undeclared("aria-[invalid=true]:border-bad-550")).toBe("--color-bad-550");
    expect(undeclared("text-mist-650")).toBe("--color-mist-650");
    for (const ok of [
      "text-right",
      "text-2xs",
      "border-b",
      "border-t-0",
      "border-dashed",
      "ring-1",
      "ring-inset",
      "outline-offset-2",
      "rounded-full",
      "rounded-t-card",
      "bg-ink-900/40",
      "focus:outline-gold-700",
      "fill-ink-800",
      "stroke-mist-200",
      "bg-current",
      "border-transparent",
    ]) {
      expect(undeclared(ok)).toBeNull();
    }
  });

  it("every colour, radius, shadow and text-size class in packages/ui/src is declared", () => {
    const missing: string[] = [];
    const themed = new Set<string>();
    for (const file of tsxFiles(SRC)) {
      for (const text of strings(file)) {
        for (const cls of text.split(/\s+/)) {
          if (!cls || !CLASS_LIKE.test(cls)) continue;
          if (/^(bg|fill|stroke|rounded|shadow)-/.test(bare(cls))) themed.add(bare(cls));
          const token = undeclared(cls);
          if (token) missing.push(`${file.slice(ROOT.length + 1)}: ${cls} (no ${token})`);
        }
      }
    }
    // Not vacuous: the scan really saw the parts' classes.
    for (const seen of ["bg-surface", "bg-canvas", "rounded-card", "shadow-card", "fill-ink-800"]) {
      expect(themed).toContain(seen);
    }
    expect(missing).toEqual([]);
  });
});
