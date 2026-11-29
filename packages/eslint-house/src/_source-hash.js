/**
 * A short hash of every `.js` file in this package's src/, for the plugin's `meta.version`.
 *
 * ESLint's `--cache` keys its results on the config, and a plugin enters that key as
 * `name@version`. With a fixed version, changing a rule's code left every cached file
 * "unchanged", so `eslint --cache` kept reporting the old answer (lesson
 * devops-20261129-lint-cache-misses-rule-changes). Deriving the version from the sources makes
 * any rule change a new config, and ESLint re-lints.
 *
 * Not a rule: files starting with `_` are skipped by the registry check.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL(".", import.meta.url));

/**
 * Every `.js` file under `dir`, recursively, sorted so the hash does not depend on readdir
 * order. Only the code ESLint loads: an editor's swap file or a `.DS_Store` must not change the
 * version and flush every package's lint cache.
 */
function files(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? files(join(dir, e.name))
        : e.name.endsWith(".js")
          ? [join(dir, e.name)]
          : [],
    )
    .sort();
}

export function sourceHash(dir = SRC) {
  const hash = createHash("sha256");
  for (const file of files(dir)) {
    hash.update(relative(dir, file));
    hash.update("\0");
    hash.update(readFileSync(file));
    hash.update("\0");
  }
  return hash.digest("hex").slice(0, 12);
}
