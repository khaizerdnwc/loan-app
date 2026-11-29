import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { sourceHash } from "../src/_source-hash.js";
import house from "../src/index.js";

/**
 * The plugin's `meta.version` carries a hash of its sources, so ESLint's `--cache` (which keys
 * on `name@version`) re-lints after a rule change instead of replaying the old answer.
 */
let dir: string | undefined;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("the house plugin's version follows its sources", () => {
  it("is 0.1.0 plus the hash of src/", () => {
    expect(house.meta.version).toBe(`0.1.0+${sourceHash()}`);
    expect(house.meta.version).toMatch(/^0\.1\.0\+[0-9a-f]{12}$/);
  });

  it("changes when a rule's code changes, a rule is added, or a file is renamed; not otherwise", () => {
    dir = mkdtempSync(join(tmpdir(), "house-src-"));
    mkdirSync(join(dir, "rules"));
    writeFileSync(join(dir, "index.js"), "export default {};");
    writeFileSync(join(dir, "rules", "a.js"), "export default { create() { return {}; } };");
    const first = sourceHash(dir);
    expect(sourceHash(dir)).toBe(first);

    writeFileSync(
      join(dir, "rules", "a.js"),
      "export default { create() { return { X() {} }; } };",
    );
    const edited = sourceHash(dir);
    expect(edited).not.toBe(first);

    writeFileSync(join(dir, "rules", "b.js"), "export default {};");
    const added = sourceHash(dir);
    expect(added).not.toBe(edited);

    rmSync(join(dir, "rules", "b.js"));
    writeFileSync(join(dir, "rules", "c.js"), "export default {};");
    expect(sourceHash(dir)).not.toBe(added);
  });

  it("ignores files that are not .js (editor droppings, notes)", () => {
    dir = mkdtempSync(join(tmpdir(), "house-src-"));
    mkdirSync(join(dir, "rules"));
    writeFileSync(join(dir, "index.js"), "export default {};");
    const before = sourceHash(dir);
    writeFileSync(join(dir, ".DS_Store"), "binary");
    writeFileSync(join(dir, "rules", "notes.md"), "# notes");
    writeFileSync(join(dir, "rules", "a.js.swp"), "swap");
    expect(sourceHash(dir)).toBe(before);
  });
});
