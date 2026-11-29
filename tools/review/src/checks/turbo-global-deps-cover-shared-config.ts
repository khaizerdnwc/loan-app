/**
 * Config that packages read but no package owns is listed in turbo.json `globalDependencies`.
 *
 * Turbo hashes a task from its own package's files. A file outside every package — the shared
 * Jest transform, the base tsconfig, the root ESLint config, the house rules' sources — is not
 * in that hash unless `globalDependencies` names it, so a change to it replays cached results
 * and `--affected` counts no package. It happened twice: the Jest transform
 * (devops-20261127-shared-config-in-turbo-global-deps) and the lint config, where `pnpm lint`
 * stayed cached and green after a rule severity change.
 *
 * What it requires to be covered by a globalDependencies glob:
 * - every `../../<path>` a package's jest, vitest or tsconfig file refers to;
 * - `eslint.config.js`, when a package lints with ESLint and has no config of its own;
 * - `packages/<name>/src/**` for each workspace package the root ESLint config imports
 *   (the house rules).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type HouseCheck, lineOf, rel } from "./_registry";

const PACKAGE_DIRS = ["apps", "packages", "tools"];
const CONFIG_FILE = /^(jest[\w.-]*\.(c?js|ts)|vitest\.config\.[cm]?[jt]s|tsconfig[\w.-]*\.json)$/;

/** A turbo glob as a regex over repo-relative paths (`**` any depth, `*` one segment). */
function globToRegex(glob: string): RegExp {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] as string;
    if (c === "*" && glob[i + 1] === "*") {
      out += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (c === "*") out += "[^/]*";
    else out += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

function workspacePackages(repoRoot: string): { dir: string; name: string }[] {
  return PACKAGE_DIRS.flatMap((top) => {
    const base = join(repoRoot, top);
    if (!existsSync(base)) return [];
    return readdirSync(base, { withFileTypes: true })
      .filter((e) => e.isDirectory() && existsSync(join(base, e.name, "package.json")))
      .map((e) => {
        const dir = `${top}/${e.name}`;
        const manifest = JSON.parse(readFileSync(join(repoRoot, dir, "package.json"), "utf8")) as {
          name?: string;
        };
        return { dir, name: manifest.name ?? dir };
      });
  });
}

const check: HouseCheck = {
  id: "turbo-global-deps-cover-shared-config",
  description: "config shared by packages but owned by none is in turbo.json globalDependencies",
  lesson: "devops-20261127-shared-config-in-turbo-global-deps",
  devOnly: true,
  run(ctx) {
    const turboPath = join(ctx.repoRoot, "turbo.json");
    if (!existsSync(turboPath)) return [];
    const turboText = readFileSync(turboPath, "utf8");
    const globs = (
      (JSON.parse(turboText) as { globalDependencies?: string[] }).globalDependencies ?? []
    ).map(globToRegex);
    const covered = (path: string) => globs.some((g) => g.test(path));
    const line = lineOf(turboText, Math.max(0, turboText.indexOf('"globalDependencies"')));
    /** Required path → why (the file that reads it). */
    const required = new Map<string, string>();
    const packages = workspacePackages(ctx.repoRoot);

    for (const pkg of packages) {
      const abs = join(ctx.repoRoot, pkg.dir);
      for (const file of readdirSync(abs).filter((f) => CONFIG_FILE.test(f))) {
        const text = readFileSync(join(abs, file), "utf8");
        for (const m of text.matchAll(/["'`]\.\.\/\.\.\/([\w@./-]+)["'`]/g)) {
          const target = m[1] as string;
          if (existsSync(join(ctx.repoRoot, target))) required.set(target, `${pkg.dir}/${file}`);
        }
      }
      const manifest = JSON.parse(readFileSync(join(abs, "package.json"), "utf8")) as {
        scripts?: Record<string, string>;
      };
      const lintsWithEslint = /\beslint\b/.test(manifest.scripts?.lint ?? "");
      const ownConfig = readdirSync(abs).some((f) => /^eslint\.config\.[cm]?[jt]s$/.test(f));
      if (lintsWithEslint && !ownConfig && existsSync(join(ctx.repoRoot, "eslint.config.js"))) {
        required.set("eslint.config.js", `${pkg.dir}/package.json (lint)`);
      }
    }

    const eslintConfig = join(ctx.repoRoot, "eslint.config.js");
    if (existsSync(eslintConfig)) {
      const text = readFileSync(eslintConfig, "utf8");
      for (const pkg of packages) {
        const imported = new RegExp(`from\\s+["']${pkg.name.replace(/[/.]/g, "\\$&")}["']`).test(
          text,
        );
        if (imported) required.set(`${pkg.dir}/src/index.js`, "eslint.config.js (imports it)");
      }
    }

    return [...required]
      .filter(([path]) => !covered(path))
      .map(([path, why]) => ({
        file: rel(ctx, turboPath),
        line,
        message: `${path} is read by ${why} but no globalDependencies glob covers it: a change to it would replay cached task results; add it (or its folder's glob) to turbo.json globalDependencies`,
      }));
  },
};

export default check;
