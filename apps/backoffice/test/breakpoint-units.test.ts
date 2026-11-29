import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/**
 * Tailwind v4 sorts breakpoint variants by unit: the named ones (`sm:` … `2xl:`) are rem, an
 * arbitrary `min-[1100px]:` is px, and mixing the two on one element can put the smaller
 * breakpoint later in the CSS, where it wins. The Dashboard's KPI grid rendered two columns at
 * 1440px for exactly this (`sm:grid-cols-2 min-[1100px]:grid-cols-4`). A class string uses one
 * unit: px-only breakpoints (`min-[521px]:`), as the queue does (U-7), or named ones only.
 */
const ROOT = join(__dirname, "..", "..", "..");
const DIRS = [join(ROOT, "apps/backoffice/src"), join(ROOT, "packages/ui/src")];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|css)$/.test(name) ? [path] : [];
  });
}

const NAMED = /(^|\s)!?(sm|md|lg|xl|2xl):/;
const ARBITRARY = /(^|\s)!?(min|max)-\[/;
/** Every quoted or template string literal (single line). */
const STRINGS = /"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`/g;

/** The class strings in a source that mix named and arbitrary breakpoints. */
function mixedBreakpoints(source: string): string[] {
  const found: string[] = [];
  for (const m of source.matchAll(STRINGS)) {
    const text = m[1] ?? m[2] ?? m[3] ?? "";
    if (NAMED.test(text) && ARBITRARY.test(text)) found.push(text);
  }
  return found;
}

describe("no class string mixes rem and px breakpoints", () => {
  it("finds the mix it guards against", () => {
    expect(
      mixedBreakpoints(`<div className="grid sm:grid-cols-2 min-[1100px]:grid-cols-4">`),
    ).toEqual(["grid sm:grid-cols-2 min-[1100px]:grid-cols-4"]);
    expect(
      mixedBreakpoints(`<div className="grid min-[521px]:grid-cols-2 min-[1100px]:grid-cols-4">`),
    ).toEqual([]);
    expect(mixedBreakpoints(`<div className="grid sm:grid-cols-2 lg:grid-cols-4">`)).toEqual([]);
  });

  it("holds in apps/backoffice/src and packages/ui/src", () => {
    const sources = DIRS.flatMap(files);
    // A wrong path would find nothing and pass vacuously.
    expect(sources.length).toBeGreaterThan(50);
    // The Dashboard grid that bit us is among them.
    expect(sources).toContain(join(ROOT, "apps/backoffice/src/components/dashboard/dashboard.tsx"));
    const offenders = sources.flatMap((path) =>
      mixedBreakpoints(readFileSync(path, "utf8")).map((s) => `${relative(ROOT, path)}: "${s}"`),
    );
    expect(offenders).toEqual([]);
  });
});
