import "reflect-metadata";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RequestMethod } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { PUBLIC_KEY, ROLES_KEY } from "../../src/auth/auth.decorators";
import { LendingModule } from "../../src/lending.module";

/**
 * Every read the post-deploy smoke check sends (scripts/deploy/smoke.mjs) is a GET handler of the
 * lending module that the reading account's role may call, read from Nest's own route and role
 * metadata. A renamed route, a narrowed role list or a new read in the script that is not listed
 * here fails this test rather than the smoke run on deploy day. The reads that write (report CSV
 * downloads, the data access file) must stay out of the default run.
 */
const ROOT = resolve(__dirname, "../../../..");
const script = readFileSync(resolve(ROOT, "scripts/deploy/smoke.mjs"), "utf8");

const accounts = [
  ...script.matchAll(/\{ username: "([a-z]+)", role: "([A-Z_]+)", read: "([^"]+)" \}/g),
].map((m) => ({ username: m[1] as string, role: m[2] as string, read: m[3] as string }));
const roleOf = new Map(accounts.map((a) => [a.username, a.role]));

const features = [
  ...script.matchAll(/\{ label: "([^"]+)", as: "([a-z]+)", path: "([^"]+)" \}/g),
].map((m) => ({ label: m[1] as string, as: m[2] as string, path: m[3] as string }));

/** The script's other fixed reads, and the account each is sent as. */
const FIXED: { path: string; as: string }[] = [
  ...accounts.map((a) => ({ path: "/auth/me", as: a.username })),
  { path: "/simulation/services", as: "leo" },
  { path: "/audit/verify", as: "diane" },
];

/** Every read the script sends, with the role it is sent as. */
const reads = [
  ...accounts.map((a) => ({ path: a.read.split("?")[0] as string, role: a.role })),
  ...features.map((f) => ({ path: f.path, role: roleOf.get(f.as) ?? `unknown account ${f.as}` })),
  ...FIXED.map((f) => ({ path: f.path, role: roleOf.get(f.as) ?? `unknown account ${f.as}` })),
];

type Ctor = new (...args: never[]) => unknown;
/** Every GET route of the lending module: its full path and the roles allowed ("public" for any). */
function getRoutes(): Map<string, string[] | "public"> {
  const controllers = LendingModule.register({ jwtSecret: "x".repeat(32), cookieSecure: false })
    .controllers as Ctor[];
  const routes = new Map<string, string[] | "public">();
  for (const c of controllers) {
    const base = String(Reflect.getMetadata(PATH_METADATA, c) ?? "");
    const classRoles = Reflect.getMetadata(ROLES_KEY, c) as string[] | undefined;
    const proto = c.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const handler = proto[name];
      if (typeof handler !== "function" || name === "constructor") continue;
      if (Reflect.getMetadata(METHOD_METADATA, handler) !== RequestMethod.GET) continue;
      const sub = String(Reflect.getMetadata(PATH_METADATA, handler) ?? "");
      const path = `/${[base, sub].filter((p) => p && p !== "/").join("/")}`.replace(/\/+/g, "/");
      const roles = Reflect.getMetadata(PUBLIC_KEY, handler)
        ? "public"
        : ((Reflect.getMetadata(ROLES_KEY, handler) as string[] | undefined) ?? classRoles ?? []);
      routes.set(path, roles);
    }
  }
  return routes;
}

describe("the smoke check's reads exist and its accounts may make them", () => {
  const routes = getRoutes();

  it("reads the script's lists whole: every account, and every entry of FEATURE_READS", () => {
    expect(accounts).toHaveLength(11);
    // The parsed entries must be all the array holds: an entry written in another shape (and so
    // missed by the pattern above) would make the counts differ.
    const block = /const FEATURE_READS = \[([\s\S]*?)\n\];/.exec(script)?.[1] ?? "";
    expect(block).not.toBe("");
    expect(features).toHaveLength((block.match(/\blabel:/g) ?? []).length);
    expect(features.length).toBeGreaterThanOrEqual(16);
    expect(new Set(features.map((f) => f.path)).size).toBe(features.length);
  });

  it.each(reads.map((r) => [r.path, r.role]))(
    "GET %s is a lending-module handler that %s may call",
    (path, role) => {
      const allowed = routes.get(path);
      expect(allowed).toBeDefined();
      if (allowed !== "public") expect(allowed).toContain(role);
    },
  );

  it("every literal read in the script is one listed here", () => {
    const literal = [...script.matchAll(/\bget\("(\/[^"]+)"/g)].map(
      (m) => (m[1] as string).split("?")[0],
    );
    const covered = new Set(reads.map((r) => r.path));
    expect(literal.filter((p) => !covered.has(p as string))).toEqual([]);
  });

  it("no read that writes is in the default run: no CSV download, no data access file", () => {
    expect(reads.filter((r) => /\.csv$|data-access/.test(r.path))).toEqual([]);
  });
});
